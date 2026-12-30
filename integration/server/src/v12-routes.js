'use strict';
/**
 * 学习不通 v1.2.0 路由模块：账号治理、教师自建课程、证书、OBE、作业互评/Rubric/分组/延期、
 * 签到增强、直播互动、私信、AI OCR/用量、管理后台、成绩册、题库导入导出、指标。
 * 通过 registerV12Routes(app, ctx) 挂到主应用，所有表与字段由 index.js ensureSchema v2 维护。
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const multer = require('multer');
const ExcelJS = require('exceljs');
const mammoth = require('mammoth');
const contentDisposition = require('content-disposition');
const mime = require('mime-types');
const { normalizeImportQuestion, parseQuestionText, questionsToRows } = require('./question-io');
const { recognizeImage } = require('./ocr');


const emailRecent = new Map();
function emailEnabled(uid) {
  const now = Date.now();
  const last = emailRecent.get(Number(uid)) || 0;
  if (now - last < 60000) return false;
  emailRecent.set(Number(uid), now);
  if (emailRecent.size > 2000) { for (const [k, v] of emailRecent) if (now - v > 600000) emailRecent.delete(k); }
  return true;
}

function registerV12Routes(app, ctx) {
  const {
    q, q1, pool, auth, classOwnedBy, addEvent, uploadLimiter, prepareUploadedFiles, scanAttachment,
    sendCsvDownload, storageConfig, putFileObject, getFileObject, deleteFileObject, storageInfo,
    mailConfig, UPLOAD_DIR, PUBLIC_HUB_URL, SESSION_SECRET, signinQrToken, signinUrl, getCourse,
    sendPushToUsers, displayTeacher, sendMail,
  } = ctx;

  const md5Pw = (pw, salt) => crypto.createHash('md5').update(String(pw) + String(salt)).digest('hex');
  const randStr = (n = 8) => crypto.randomBytes(n * 2).toString('base64url').replace(/[^A-Za-z0-9]/g, 'x').slice(0, n);
  const randCode = (n = 10) => { const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; const b = crypto.randomBytes(n); let out = ''; for (let i = 0; i < n; i++) out += chars[b[i] % chars.length]; return out; };
  const safeJson = (s, f) => { if (s && typeof s === 'object') return s; try { return JSON.parse(s); } catch { return f; } };
  const isAdmin = (user) => !!user && (user.role === 'teacher') && String(process.env.ADMIN_EMAILS || 'admin@playedu.xyz').split(',').map((x) => x.trim().toLowerCase()).includes(String(user.email || '').toLowerCase());
  const requireAdmin = (req, res, next) => { if (!isAdmin(req.user)) return res.status(403).json({ error: '仅管理员可访问' }); next(); };
  const nowMs = () => Date.now();
  const dbMs = (v) => { if (!v) return null; const t = new Date(v).getTime(); return Number.isFinite(t) ? t : null; };
  const cleanName = (s, n = 60) => String(s == null ? '' : s).trim().slice(0, n);
  const maskEmail = (e) => { const [a, b] = String(e || '').split('@'); if (!b) return ''; return `${a.slice(0, 2)}***@${b}`; };

  // ---------------- 文件存取小工具（v12 独立目录，S3 优先，本地兜底） ----------------
  const v12Dir = (sub) => { const d = path.join(UPLOAD_DIR, 'v12', sub); fs.mkdirSync(d, { recursive: true }); return d; };
  async function saveV12File(sub, ext, buffer, mimeType) {
    const storageName = `v12-${Date.now().toString(36)}-${crypto.randomBytes(5).toString('hex')}${ext || ''}`;
    if (storageConfig().driver === 's3') {
      const put = await putFileObject(storageName, buffer, mimeType || 'application/octet-stream');
      return { driver: 's3', key: put.key, storageName };
    }
    await fs.promises.writeFile(path.join(v12Dir(sub), storageName), buffer, { flag: 'wx' });
    return { driver: 'local', key: null, storageName };
  }
  function v12LocalPath(sub, storageName) { return path.join(v12Dir(sub), path.basename(String(storageName || ''))); }
  async function readV12File(sub, driver, key, storageName) {
    if (driver === 's3' && key) {
      const obj = await getFileObject(storageName, key);
      if (!obj || !obj.Body) throw new Error('对象不存在');
      return Buffer.from(await obj.Body.transformToByteArray());
    }
    return fs.promises.readFile(v12LocalPath(sub, storageName));
  }
  async function streamV12File(req, res, { sub, driver, key, storageName, name, type, inline = false }) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', contentDisposition(name || 'file', { type: inline ? 'inline' : 'attachment' }));
    res.setHeader('Content-Type', type || mime.contentType(name || '') || 'application/octet-stream');
    if (driver === 's3' && key) {
      try {
        const range = req.headers.range ? String(req.headers.range) : undefined;
        const obj = await getFileObject(storageName, key, range ? { range } : {});
        if (!obj || !obj.Body) { res.status(404).end(); return false; }
        res.setHeader('Accept-Ranges', 'bytes');
        if (obj.ContentRange) { res.status(206); res.setHeader('Content-Range', obj.ContentRange); }
        if (obj.ContentLength) res.setHeader('Content-Length', String(obj.ContentLength));
        if (obj.ContentType) res.setHeader('Content-Type', obj.ContentType);
        const body = (obj.Body && typeof obj.Body.pipe === 'function') ? obj.Body : Readable.fromWeb(obj.Body);
        body.on('error', () => { try { res.destroy(); } catch { /* */ } }).pipe(res);
        return true;
      } catch (e) { res.status(404).end(); return false; }
    }
    const fp = v12LocalPath(sub, storageName);
    let st; try { st = await fs.promises.stat(fp); } catch { res.status(404).end(); return false; }
    if (!st.isFile()) { res.status(404).end(); return false; }
    const range = req.headers.range ? String(req.headers.range) : '';
    const m = range.match(/^bytes=(\d*)-(\d*)$/);
    if (m) {
      let start = m[1] === '' ? Math.max(0, st.size - Number(m[2] || 0)) : Number(m[1]);
      let end = m[1] === '' || m[2] === '' ? st.size - 1 : Math.min(st.size - 1, Number(m[2]));
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= st.size) { res.status(416); res.setHeader('Content-Range', `bytes */${st.size}`); return res.end(); }
      res.status(206); res.setHeader('Content-Range', `bytes ${start}-${end}/${st.size}`); res.setHeader('Content-Length', String(end - start + 1)); res.setHeader('Accept-Ranges', 'bytes');
      fs.createReadStream(fp, { start, end }).pipe(res); return true;
    }
    res.setHeader('Content-Length', String(st.size)); res.setHeader('Accept-Ranges', 'bytes');
    fs.createReadStream(fp).pipe(res); return true;
  }

  async function audit(actor, action, targetType, targetId, detail) {
    try {
      await q('INSERT INTO integration_audit_log (actor_id, actor_role, action, target_type, target_id, detail_json) VALUES (?,?,?,?,?,?)',
        [actor.uid, actor.role, action, targetType || '', String(targetId || ''), detail ? JSON.stringify(detail).slice(0, 4000) : null]);
    } catch (e) { console.warn('[v12] audit failed:', e.message); }
  }
  async function memberIds(classId) { return (await q('SELECT user_id FROM integration_class_member WHERE class_id=?', [classId])).map((r) => Number(r.user_id)); }
  async function userMap(ids) {
    const uniq = [...new Set(ids.map(Number).filter((n) => n > 0))];
    if (!uniq.length) return new Map();
    const rows = await q(`SELECT id, name, email FROM users WHERE id IN (${uniq.map(() => '?').join(',')})`, uniq);
    return new Map(rows.map((r) => [Number(r.id), { id: Number(r.id), name: r.name || '学员', email: r.email || '' }]));
  }

  // ======================= 1. 管理后台（仅管理员） =======================
  app.get('/api/admin/overview', auth('teacher'), requireAdmin, async (req, res) => {
    const one = async (sql, p = []) => Number((await q1(sql, p))?.n || 0);
    res.json({
      admin: true,
      stats: {
        students: await one('SELECT COUNT(*) AS n FROM users WHERE deleted=0'),
        teachers: await one('SELECT COUNT(*) AS n FROM admin_users'),
        classes: await one('SELECT COUNT(*) AS n FROM integration_class'),
        teacherCourses: await one('SELECT COUNT(*) AS n FROM integration_teacher_course'),
        homeworks: await one('SELECT COUNT(*) AS n FROM integration_homework'),
        quizzes: await one('SELECT COUNT(*) AS n FROM integration_quiz'),
        exams: await one('SELECT COUNT(*) AS n FROM integration_exam'),
        homeworksPending: await one('SELECT COUNT(*) AS n FROM integration_homework_submission WHERE score IS NULL'),
        aiMessages: await one("SELECT COUNT(*) AS n FROM integration_ai_message WHERE role='assistant'"),
        events7d: await one('SELECT COUNT(*) AS n FROM learn_event WHERE occurred_at > DATE_SUB(NOW(), INTERVAL 7 DAY)'),
      },
      mail: { configured: mailConfig().configured },
      storage: { driver: storageInfo().driver, s3Configured: storageInfo().s3Configured },
      isAdmin: true,
    });
  });

  app.get('/api/admin/users', auth('teacher'), requireAdmin, async (req, res) => {
    const role = String(req.query.role || 'all');
    const kw = `%${String(req.query.q || '').trim().slice(0, 40)}%`;
    const depts = await q('SELECT * FROM integration_department ORDER BY id');
    const deptMap = new Map(depts.map((d) => [Number(d.id), d.name]));
    let students = [], teachers = [];
    if (role === 'all' || role === 'student') {
      const rows = await q(
        `SELECT u.id, u.name, u.email, u.is_active, u.is_lock, u.created_at, m.department_id
           FROM users u LEFT JOIN integration_user_meta m ON m.role='student' AND m.user_id=u.id
          WHERE u.deleted=0 AND (u.email LIKE ? OR u.name LIKE ?) ORDER BY u.id DESC LIMIT 500`, [kw, kw]);
      students = rows.map((u) => ({ role: 'student', id: Number(u.id), name: u.name, email: u.email, active: Number(u.is_active) === 1 && Number(u.is_lock) !== 1, locked: Number(u.is_lock) === 1, departmentId: u.department_id == null ? null : Number(u.department_id), department: u.department_id ? (deptMap.get(Number(u.department_id)) || '') : '', createdAt: u.created_at }));
    }
    if (role === 'all' || role === 'teacher') {
      const rows = await q(
        `SELECT au.id, au.name, au.email, au.is_ban_login, au.login_at, au.created_at, m.department_id
           FROM admin_users au LEFT JOIN integration_user_meta m ON m.role='teacher' AND m.user_id=au.id
          WHERE (au.email LIKE ? OR au.name LIKE ?) ORDER BY au.id DESC LIMIT 200`, [kw, kw]);
      teachers = rows.map((u) => ({ role: 'teacher', id: Number(u.id), name: u.name, email: u.email, active: Number(u.is_ban_login) !== 1, locked: Number(u.is_ban_login) === 1, departmentId: u.department_id == null ? null : Number(u.department_id), department: u.department_id ? (deptMap.get(Number(u.department_id)) || '') : '', lastLoginAt: u.login_at || null, createdAt: u.created_at }));
    }
    res.json({ students, teachers, departments: depts.map((d) => ({ id: Number(d.id), name: d.name })) });
  });

  app.post('/api/admin/users', auth('teacher'), requireAdmin, async (req, res) => {
    const role = req.body?.role === 'teacher' ? 'teacher' : 'student';
    const email = String(req.body?.email || '').trim().toLowerCase();
    const name = cleanName(req.body?.name, 24);
    const password = String(req.body?.password || '');
    const departmentId = Number(req.body?.departmentId || 0) || null;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 32) return res.status(400).json({ error: '请输入有效邮箱（≤32 字符）' });
    if (!name) return res.status(400).json({ error: '请输入姓名' });
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return res.status(400).json({ error: '密码至少 8 位且包含字母和数字' });
    const ex = await q1('SELECT id FROM admin_users WHERE email=?', [email]) || await q1('SELECT id FROM users WHERE email=?', [email]);
    if (ex) return res.status(409).json({ error: '该邮箱已存在' });
    const salt = randStr(6);
    let id;
    if (role === 'teacher') {
      const r = await q('INSERT INTO admin_users (name, email, password, salt, login_ip, created_at, updated_at) VALUES (?,?,?,?,?,NOW(),NOW())', [name, email, md5Pw(password, salt), salt, String(req.ip || '').slice(0, 15)]);
      id = Number(r.insertId);
    } else {
      const r = await q(`INSERT INTO users (email, name, avatar, password, salt, id_card, credit1, create_ip, create_city, is_active, is_lock, is_verify, verify_at, is_set_password, created_at, updated_at, from_scene, deleted) VALUES (?,?,1,?,?,'',0,?,'',1,0,1,NOW(),1,NOW(),NOW(),0,0)`, [email, name, md5Pw(password, salt), salt, String(req.ip || '').replace(/^::ffff:/, '').slice(0, 15) || '0.0.0.0']);
      id = Number(r.insertId);
    }
    if (departmentId) await q('INSERT INTO integration_user_meta (role, user_id, department_id) VALUES (?,?,?) ON DUPLICATE KEY UPDATE department_id=VALUES(department_id)', [role, id, departmentId]);
    await audit(req.user, 'admin_user_create', 'user', id, { role, email, departmentId });
    res.json({ ok: true, user: { role, id, email, name } });
  });

  app.post('/api/admin/users/:role/:id/status', auth('teacher'), requireAdmin, async (req, res) => {
    const role = req.params.role === 'teacher' ? 'teacher' : 'student';
    const id = Number(req.params.id);
    const action = String(req.body?.action || '');
    if (role === 'teacher' && id === Number(req.user.uid) && ['lock', 'deactivate'].includes(action)) return res.status(400).json({ error: '不能停用当前登录的管理员账号' });
    if (role === 'student') {
      if (!['activate', 'deactivate', 'lock', 'unlock'].includes(action)) return res.status(400).json({ error: '不支持的操作' });
      const sql = action === 'activate' ? 'UPDATE users SET is_active=1, is_lock=0 WHERE id=?'
        : action === 'deactivate' ? 'UPDATE users SET is_active=0 WHERE id=?'
          : action === 'lock' ? 'UPDATE users SET is_lock=1 WHERE id=?' : 'UPDATE users SET is_lock=0 WHERE id=?';
      await q(sql, [id]);
    } else {
      if (!['activate', 'deactivate', 'lock', 'unlock'].includes(action)) return res.status(400).json({ error: '不支持的操作' });
      await q('UPDATE admin_users SET is_ban_login=?, updated_at=NOW() WHERE id=?', [['deactivate', 'lock'].includes(action) ? 1 : 0, id]);
    }
    await audit(req.user, `admin_user_${action}`, role, id, null);
    res.json({ ok: true });
  });

  app.post('/api/admin/users/:role/:id/reset-password', auth('teacher'), requireAdmin, async (req, res) => {
    const role = req.params.role === 'teacher' ? 'teacher' : 'student';
    const id = Number(req.params.id);
    let pw = String(req.body?.password || '').trim();
    if (!pw) pw = `Sf${randCode(7).toLowerCase()}`;
    if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return res.status(400).json({ error: '密码至少 8 位且包含字母和数字' });
    const salt = randStr(6);
    const table = role === 'teacher' ? 'admin_users' : 'users';
    await q(`UPDATE ${table} SET password=?, salt=?, updated_at=NOW() WHERE id=?`, [md5Pw(pw, salt), salt, id]);
    await q('UPDATE integration_password_reset SET used_at=NOW() WHERE role=? AND user_id=? AND used_at IS NULL', [role, id]);
    await audit(req.user, 'admin_user_reset_password', role, id, null);
    res.json({ ok: true, newPassword: pw });
  });

  app.post('/api/admin/users/:role/:id/department', auth('teacher'), requireAdmin, async (req, res) => {
    const role = req.params.role === 'teacher' ? 'teacher' : 'student';
    const id = Number(req.params.id);
    const dep = Number(req.body?.departmentId || 0) || null;
    if (dep) { const d = await q1('SELECT id FROM integration_department WHERE id=?', [dep]); if (!d) return res.status(400).json({ error: '院系不存在' }); }
    await q('INSERT INTO integration_user_meta (role, user_id, department_id) VALUES (?,?,?) ON DUPLICATE KEY UPDATE department_id=VALUES(department_id)', [role, id, dep]);
    await audit(req.user, 'admin_user_department', role, id, { departmentId: dep });
    res.json({ ok: true });
  });

  app.get('/api/admin/departments', auth('teacher'), requireAdmin, async (req, res) => {
    const rows = await q('SELECT d.id, d.name, d.created_at, (SELECT COUNT(*) FROM integration_user_meta m WHERE m.department_id=d.id) AS member_count FROM integration_department d ORDER BY d.id');
    res.json({ departments: rows.map((d) => ({ id: Number(d.id), name: d.name, memberCount: Number(d.member_count || 0), createdAt: d.created_at })) });
  });
  app.post('/api/admin/departments', auth('teacher'), requireAdmin, async (req, res) => {
    const name = cleanName(req.body?.name, 60);
    if (!name) return res.status(400).json({ error: '请输入院系名称' });
    try { const r = await q('INSERT INTO integration_department (name) VALUES (?)', [name]); await audit(req.user, 'department_create', 'department', r.insertId, { name }); res.json({ ok: true, id: Number(r.insertId), name }); }
    catch (e) { if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: '院系已存在' }); throw e; }
  });
  app.delete('/api/admin/departments/:id', auth('teacher'), requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const cnt = Number((await q1('SELECT COUNT(*) AS n FROM integration_user_meta WHERE department_id=?', [id]))?.n || 0);
    if (cnt > 0) return res.status(409).json({ error: `该院系下还有 ${cnt} 位成员，请先调整` });
    await q('DELETE FROM integration_department WHERE id=?', [id]);
    await audit(req.user, 'department_delete', 'department', id, null);
    res.json({ ok: true });
  });

  app.get('/api/admin/invites', auth('teacher'), requireAdmin, async (req, res) => {
    const rows = await q('SELECT i.*, u.name AS used_by_name FROM integration_teacher_invite i LEFT JOIN admin_users u ON u.id=i.used_by ORDER BY i.created_at DESC LIMIT 100');
    res.json({ invites: rows.map((i) => ({ code: i.code, note: i.note, expiresAt: i.expires_at, usedBy: i.used_by ? { id: Number(i.used_by), name: i.used_by_name || '' } : null, usedAt: i.used_at, createdAt: i.created_at, valid: !i.used_at && (!i.expires_at || (dbMs(i.expires_at) || 0) > nowMs()) })) });
  });
  app.post('/api/admin/invites', auth('teacher'), requireAdmin, async (req, res) => {
    const note = cleanName(req.body?.note, 80);
    const days = Math.max(1, Math.min(365, Number(req.body?.expiresDays || 14)));
    const code = randCode(10);
    await q('INSERT INTO integration_teacher_invite (code, created_by, note, expires_at) VALUES (?,?,?, DATE_ADD(NOW(), INTERVAL ? DAY))', [code, req.user.uid, note, days]);
    await audit(req.user, 'teacher_invite_create', 'invite', code, { days, note });
    res.json({ ok: true, invite: { code, note, expiresDays: days } });
  });
  app.delete('/api/admin/invites/:code', auth('teacher'), requireAdmin, async (req, res) => {
    await q('DELETE FROM integration_teacher_invite WHERE code=? AND used_at IS NULL', [String(req.params.code).toUpperCase()]);
    await audit(req.user, 'teacher_invite_delete', 'invite', req.params.code, null);
    res.json({ ok: true });
  });

  app.get('/api/admin/audit', auth('teacher'), requireAdmin, async (req, res) => {
    const limit = Math.max(1, Math.min(300, Number(req.query.limit || 100)));
    const action = String(req.query.action || '').trim();
    const rows = action
      ? await q('SELECT * FROM integration_audit_log WHERE action LIKE ? ORDER BY id DESC LIMIT ?', [`%${action}%`, limit])
      : await q('SELECT * FROM integration_audit_log ORDER BY id DESC LIMIT ?', [limit]);
    res.json({ logs: rows.map((r) => ({ id: Number(r.id), actorId: Number(r.actor_id), actorRole: r.actor_role, action: r.action, targetType: r.target_type, targetId: r.target_id, detail: safeJson(r.detail_json, null), createdAt: r.created_at })) });
  });

  app.get('/api/admin/users/:role/:id/export', auth('teacher'), requireAdmin, async (req, res) => {
    const role = req.params.role === 'teacher' ? 'teacher' : 'student';
    const id = Number(req.params.id);
    const table = role === 'teacher' ? 'admin_users' : 'users';
    const u = await q1(`SELECT id, name, email, created_at FROM ${table} WHERE id=?`, [id]);
    if (!u) return res.status(404).json({ error: '用户不存在' });
    const bundle = { exportedAt: new Date().toISOString(), exportedBy: req.user.email, user: { role, id, name: u.name, email: u.email, createdAt: u.created_at } };
    if (role === 'student') {
      bundle.builtinProgress = await q('SELECT course_id, progress_json, revision, updated_at FROM integration_builtin_progress WHERE user_id=?', [id]);
      bundle.studyTime = await q('SELECT course_id, lesson_idx, seconds, updated_at FROM integration_study_time WHERE user_id=?', [id]);
      bundle.notes = await q('SELECT course_id, lesson_idx, quote, note, color, created_at FROM integration_lesson_note WHERE user_id=? ORDER BY id DESC LIMIT 500', [id]);
      bundle.events = await q('SELECT event_type, class_id, course_id, payload, occurred_at FROM learn_event WHERE user_id=? ORDER BY id DESC LIMIT 500', [id]);
      bundle.homeworkSubmissions = await q('SELECT homework_id, content, score, comment, submitted_at, graded_at, late FROM integration_homework_submission WHERE user_id=?', [id]);
      bundle.quizAttempts = await q('SELECT quiz_id, attempt_no, score, correct_count, total_count, submitted_at FROM integration_quiz_attempt WHERE user_id=?', [id]);
      bundle.examSubmissions = await q('SELECT exam_id, score, total_score, submitted_at FROM integration_exam_submission WHERE user_id=?', [id]);
      bundle.certificates = await q('SELECT code, course_id, course_title, issued_at FROM integration_certificate WHERE user_id=?', [id]);
      bundle.messages = await q('SELECT from_role, to_role, content, created_at, read_at FROM integration_direct_message WHERE (from_role=? AND from_id=?) OR (to_role=? AND to_id=?) ORDER BY id DESC LIMIT 300', ['student', id, 'student', id]);
    } else {
      bundle.auditLogs = await q('SELECT action, target_type, target_id, detail_json, created_at FROM integration_audit_log WHERE actor_id=? AND actor_role=? ORDER BY id DESC LIMIT 300', [id, 'teacher']);
      bundle.events = await q('SELECT event_type, class_id, payload, occurred_at FROM learn_event WHERE user_id=? AND actor_role=? ORDER BY id DESC LIMIT 300', [id, 'teacher']);
    }
    await audit(req.user, 'admin_user_export', role, id, null);
    const body = JSON.stringify(bundle, null, 2);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', contentDisposition(`${role}-${id}-data-export.json`, { type: 'attachment' }));
    res.send(body);
  });

  app.post('/api/admin/users/:role/:id/delete', auth('teacher'), requireAdmin, async (req, res) => {
    const role = req.params.role === 'teacher' ? 'teacher' : 'student';
    const id = Number(req.params.id);
    if (role === 'teacher' && id === Number(req.user.uid)) return res.status(400).json({ error: '不能注销当前登录账号' });
    const reason = cleanName(req.body?.reason, 120);
    if (role === 'student') {
      await q("UPDATE users SET deleted=1, is_active=0, is_lock=1, email=CONCAT('deleted-', id, '@deleted.local'), name='已注销学员', updated_at=NOW() WHERE id=?", [id]);
    } else {
      await q("UPDATE admin_users SET is_ban_login=1, email=CONCAT('deleted-', id, '@deleted.local'), name='已注销教师', updated_at=NOW() WHERE id=?", [id]);
    }
    await q('UPDATE integration_direct_message SET read_at=NOW() WHERE (to_role=? AND to_id=?) AND read_at IS NULL', [role, id]).catch(() => {});
    await q('UPDATE integration_user_meta SET department_id=NULL WHERE role=? AND user_id=?', [role, id]).catch(() => {});
    await audit(req.user, 'admin_user_delete', role, id, { reason });
    res.json({ ok: true });
  });

  // ======================= 2. 指标 / 健康详情（教师/管理员） =======================
  app.get('/api/metrics', auth('teacher'), requireAdmin, async (req, res) => {
    const one = async (sql, p = []) => Number((await q1(sql, p))?.n || 0);
    const lines = [
      '# HELP studyflow_users Total users by role', '# TYPE studyflow_users gauge',
      `studyflow_users{role="student"} ${await one('SELECT COUNT(*) AS n FROM users WHERE deleted=0')}`,
      `studyflow_users{role="teacher"} ${await one('SELECT COUNT(*) AS n FROM admin_users')}`,
      '# TYPE studyflow_classes gauge', `studyflow_classes ${await one('SELECT COUNT(*) AS n FROM integration_class')}`,
      '# TYPE studyflow_events_24h gauge', `studyflow_events_24h ${await one('SELECT COUNT(*) AS n FROM learn_event WHERE occurred_at > DATE_SUB(NOW(), INTERVAL 1 DAY)')}`,
      '# TYPE studyflow_homework_pending gauge', `studyflow_homework_pending ${await one('SELECT COUNT(*) AS n FROM integration_homework_submission WHERE score IS NULL')}`,
      '# TYPE studyflow_ai_tokens_total counter', `studyflow_ai_tokens_total ${await one('SELECT COALESCE(SUM(est_tokens),0) AS n FROM integration_ai_usage')}`,
      '# TYPE studyflow_storage_bytes gauge', `studyflow_storage_bytes ${(await one('SELECT COALESCE(SUM(size),0) AS n FROM integration_class_resource'))}`,
    ];
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.send(lines.join('\n') + '\n');
  });

  // ======================= 3. 教师自建课程 =======================
  const lessonShape = (r) => ({ id: Number(r.id), chapterId: Number(r.chapter_id), courseId: Number(r.course_id), title: r.title, content: r.content || '', videoUrl: (r.video_key || r.video_url) ? `/api/courses/self/lessons/${r.id}/video` : null, subtitleUrl: r.subtitle_text ? `/api/courses/self/lessons/${r.id}/subtitle.vtt` : null, subtitleText: r.subtitle_text || '', durationMin: Number(r.duration_min || 0), sort: Number(r.sort || 0), size: r.video_size ? Number(r.video_size) : 0 });
  const courseShape = (r, extra = {}) => ({ id: Number(r.id), classId: Number(r.class_id), title: r.title, subtitle: r.subtitle || '', description: r.description || '', category: r.category || '机器学习', coverColor: r.cover_color || '#155e75', published: Number(r.published) !== 0, createdAt: r.created_at, updatedAt: r.updated_at, ...extra });
  async function ownedCourse(courseId, teacherUid) {
    const c = await q1('SELECT * FROM integration_teacher_course WHERE id=?', [Number(courseId)]);
    if (!c) return { status: 404, msg: '课程不存在' };
    const own = await classOwnedBy(c.class_id, teacherUid);
    if (!own.ok) return { status: own.status, msg: own.msg };
    return { ok: true, course: c, cls: own.cls };
  }
  async function courseAccess(courseId, user) {
    const c = await q1('SELECT * FROM integration_teacher_course WHERE id=?', [Number(courseId)]);
    if (!c) return { status: 404, msg: '课程不存在' };
    if (user.role === 'teacher') { const own = await classOwnedBy(c.class_id, user.uid); return own.ok ? { ok: true, course: c } : { status: own.status, msg: own.msg }; }
    if (user.role === 'student') { const m = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [c.class_id, user.uid]); return m ? { ok: true, course: c } : { status: 403, msg: '你不在该课程所属班级中' }; }
    return { status: 403, msg: '没有权限' };
  }

  app.get('/api/teacher/courses/self', auth('teacher'), async (req, res) => {
    const rows = await q(
      `SELECT c.*, cl.name AS class_name,
        (SELECT COUNT(*) FROM integration_teacher_lesson l WHERE l.course_id=c.id) AS lesson_count
       FROM integration_teacher_course c JOIN integration_class cl ON cl.id=c.class_id
      WHERE cl.teacher_id=? ORDER BY c.id DESC`, [req.user.uid]);
    res.json({ courses: rows.map((r) => courseShape(r, { className: r.class_name, lessonCount: Number(r.lesson_count || 0) })) });
  });

  app.post('/api/teacher/courses/self', auth('teacher'), async (req, res) => {
    const classId = Number(req.body?.classId || 0);
    const own = await classOwnedBy(classId, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const title = cleanName(req.body?.title, 80);
    if (!title) return res.status(400).json({ error: '请输入课程名称' });
    const subtitle = cleanName(req.body?.subtitle, 120);
    const description = String(req.body?.description || '').trim().slice(0, 3000);
    const category = cleanName(req.body?.category || '机器学习', 30) || '机器学习';
    const coverColor = /^#[0-9a-fA-F]{6}$/.test(String(req.body?.coverColor || '')) ? String(req.body.coverColor) : '#155e75';
    const r = await q('INSERT INTO integration_teacher_course (class_id, title, subtitle, description, category, cover_color, created_by) VALUES (?,?,?,?,?,?,?)', [classId, title, subtitle, description, category, coverColor, req.user.uid]);
    await audit(req.user, 'teacher_course_create', 'teacher_course', r.insertId, { classId, title });
    const c = await q1('SELECT * FROM integration_teacher_course WHERE id=?', [r.insertId]);
    res.json({ ok: true, course: courseShape(c, { className: own.cls.name, lessonCount: 0 }) });
  });

  app.patch('/api/teacher/courses/self/:id', auth('teacher'), async (req, res) => {
    const own = await ownedCourse(req.params.id, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const c = own.course;
    const title = req.body?.title != null ? cleanName(req.body.title, 80) : c.title;
    if (!title) return res.status(400).json({ error: '课程名称不能为空' });
    const subtitle = req.body?.subtitle != null ? cleanName(req.body.subtitle, 120) : (c.subtitle || '');
    const description = req.body?.description != null ? String(req.body.description).trim().slice(0, 3000) : (c.description || '');
    const category = req.body?.category != null ? (cleanName(req.body.category, 30) || '机器学习') : (c.category || '机器学习');
    const coverColor = req.body?.coverColor != null && /^#[0-9a-fA-F]{6}$/.test(String(req.body.coverColor)) ? String(req.body.coverColor) : (c.cover_color || '#155e75');
    const published = req.body?.published != null ? (req.body.published ? 1 : 0) : (Number(c.published) ? 1 : 0);
    await q('UPDATE integration_teacher_course SET title=?, subtitle=?, description=?, category=?, cover_color=?, published=? WHERE id=?', [title, subtitle, description, category, coverColor, published, c.id]);
    res.json({ ok: true });
  });

  app.delete('/api/teacher/courses/self/:id', auth('teacher'), async (req, res) => {
    const own = await ownedCourse(req.params.id, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const lessons = await q('SELECT * FROM integration_teacher_lesson WHERE course_id=?', [own.course.id]);
    for (const l of lessons) if (l.video_driver === 's3' && l.video_key) { try { await deleteFileObject(`video-${l.id}`, l.video_key); } catch { /* */ } }
    await q('DELETE FROM integration_teacher_lesson WHERE course_id=?', [own.course.id]);
    await q('DELETE FROM integration_teacher_chapter WHERE course_id=?', [own.course.id]);
    await q('DELETE FROM integration_teacher_course WHERE id=?', [own.course.id]);
    await audit(req.user, 'teacher_course_delete', 'teacher_course', own.course.id, { title: own.course.title });
    res.json({ ok: true });
  });

  app.post('/api/teacher/courses/self/:id/chapters', auth('teacher'), async (req, res) => {
    const own = await ownedCourse(req.params.id, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const title = cleanName(req.body?.title, 80);
    if (!title) return res.status(400).json({ error: '请输入章节名称' });
    const mx = Number((await q1('SELECT COALESCE(MAX(sort),0) AS m FROM integration_teacher_chapter WHERE course_id=?', [own.course.id]))?.m || 0);
    const r = await q('INSERT INTO integration_teacher_chapter (course_id, title, sort) VALUES (?,?,?)', [own.course.id, title, mx + 1]);
    res.json({ ok: true, chapter: { id: Number(r.insertId), title, sort: mx + 1 } });
  });
  app.patch('/api/teacher/courses/self/chapters/:cid', auth('teacher'), async (req, res) => {
    const ch = await q1('SELECT * FROM integration_teacher_chapter WHERE id=?', [Number(req.params.cid)]);
    if (!ch) return res.status(404).json({ error: '章节不存在' });
    const own = await ownedCourse(ch.course_id, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const title = cleanName(req.body?.title || ch.title, 80);
    const sort = req.body?.sort != null ? Number(req.body.sort) || 0 : Number(ch.sort || 0);
    await q('UPDATE integration_teacher_chapter SET title=?, sort=? WHERE id=?', [title, sort, ch.id]);
    res.json({ ok: true });
  });
  app.delete('/api/teacher/courses/self/chapters/:cid', auth('teacher'), async (req, res) => {
    const ch = await q1('SELECT * FROM integration_teacher_chapter WHERE id=?', [Number(req.params.cid)]);
    if (!ch) return res.status(404).json({ error: '章节不存在' });
    const own = await ownedCourse(ch.course_id, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    await q('DELETE FROM integration_teacher_lesson WHERE chapter_id=?', [ch.id]);
    await q('DELETE FROM integration_teacher_chapter WHERE id=?', [ch.id]);
    res.json({ ok: true });
  });

  app.post('/api/teacher/courses/self/:id/lessons', auth('teacher'), async (req, res) => {
    const own = await ownedCourse(req.params.id, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const chapterId = Number(req.body?.chapterId || 0);
    const ch = await q1('SELECT * FROM integration_teacher_chapter WHERE id=? AND course_id=?', [chapterId, own.course.id]);
    if (!ch) return res.status(400).json({ error: '请选择本课程的章节' });
    const title = cleanName(req.body?.title, 100);
    if (!title) return res.status(400).json({ error: '请输入课时名称' });
    const content = String(req.body?.content || '').trim().slice(0, 40000);
    const durationMin = Math.max(0, Math.min(600, Number(req.body?.durationMin) || 0));
    const mx = Number((await q1('SELECT COALESCE(MAX(sort),0) AS m FROM integration_teacher_lesson WHERE chapter_id=?', [ch.id]))?.m || 0);
    const r = await q('INSERT INTO integration_teacher_lesson (course_id, chapter_id, title, content, duration_min, sort) VALUES (?,?,?,?,?,?)', [own.course.id, ch.id, title, content, durationMin, mx + 1]);
    const row = await q1('SELECT * FROM integration_teacher_lesson WHERE id=?', [r.insertId]);
    res.json({ ok: true, lesson: lessonShape(row) });
  });
  app.patch('/api/teacher/courses/self/lessons/:lid', auth('teacher'), async (req, res) => {
    const row = await q1('SELECT * FROM integration_teacher_lesson WHERE id=?', [Number(req.params.lid)]);
    if (!row) return res.status(404).json({ error: '课时不存在' });
    const own = await ownedCourse(row.course_id, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const title = req.body?.title != null ? cleanName(req.body.title, 100) : row.title;
    if (!title) return res.status(400).json({ error: '课时名称不能为空' });
    const content = req.body?.content != null ? String(req.body.content).trim().slice(0, 40000) : (row.content || '');
    const durationMin = req.body?.durationMin != null ? Math.max(0, Math.min(600, Number(req.body.durationMin) || 0)) : Number(row.duration_min || 0);
    const chapterId = req.body?.chapterId != null ? Number(req.body.chapterId) : Number(row.chapter_id);
    if (chapterId !== Number(row.chapter_id)) { const ch = await q1('SELECT id FROM integration_teacher_chapter WHERE id=? AND course_id=?', [chapterId, own.course.id]); if (!ch) return res.status(400).json({ error: '章节不存在' }); }
    await q('UPDATE integration_teacher_lesson SET title=?, content=?, duration_min=?, chapter_id=? WHERE id=?', [title, content, durationMin, chapterId, row.id]);
    const out = await q1('SELECT * FROM integration_teacher_lesson WHERE id=?', [row.id]);
    res.json({ ok: true, lesson: lessonShape(out) });
  });
  app.delete('/api/teacher/courses/self/lessons/:lid', auth('teacher'), async (req, res) => {
    const row = await q1('SELECT * FROM integration_teacher_lesson WHERE id=?', [Number(req.params.lid)]);
    if (!row) return res.status(404).json({ error: '课时不存在' });
    const own = await ownedCourse(row.course_id, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    if (row.video_driver === 's3' && row.video_key) { try { await deleteFileObject(`video-${row.id}`, row.video_key); } catch { /* */ } }
    await q('DELETE FROM integration_teacher_lesson WHERE id=?', [row.id]);
    await q('DELETE FROM integration_teacher_lesson_progress WHERE lesson_id=?', [row.id]);
    res.json({ ok: true });
  });

  const videoMw = multer({ storage: multer.memoryStorage(), limits: { fileSize: Math.min(500, Math.max(20, Number(process.env.MAX_VIDEO_MB || 200))) * 1024 * 1024, files: 1 } }).single('file');
  app.post('/api/teacher/courses/self/lessons/:lid/video', auth('teacher'), (req, res, next) => {
    if (!req.is('multipart/form-data')) return res.status(400).json({ error: '请使用 multipart 上传视频' });
    videoMw(req, res, (err) => { if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? '视频超过大小上限' : `上传失败：${err.message}` }); next(); });
  }, async (req, res) => {
    const row = await q1('SELECT * FROM integration_teacher_lesson WHERE id=?', [Number(req.params.lid)]);
    if (!row) return res.status(404).json({ error: '课时不存在' });
    const own = await ownedCourse(row.course_id, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    if (!req.file) return res.status(400).json({ error: '请选择视频文件' });
    const ext = path.extname(req.file.originalname || '').toLowerCase();
    if (!['.mp4', '.webm', '.mov', '.m4v', '.ogg'].includes(ext) && !/^video\//.test(req.file.mimetype || '')) return res.status(400).json({ error: '仅支持 mp4 / webm / mov / m4v / ogg 视频' });
    const saved = await saveV12File('video', ext || '.mp4', req.file.buffer, req.file.mimetype || mime.lookup(ext) || 'video/mp4');
    if (row.video_driver === 's3' && row.video_key) { try { await deleteFileObject(`video-${row.id}`, row.video_key); } catch { /* */ } }
    if (row.video_driver === 'local' && row.video_key) { try { await fs.promises.unlink(v12LocalPath('video', path.basename(row.video_key))); } catch { /* */ } }
    await q('UPDATE integration_teacher_lesson SET video_driver=?, video_key=?, video_url=?, video_original=?, video_size=?, duration_min=COALESCE(NULLIF(?,0), duration_min) WHERE id=?',
      [saved.driver, saved.driver === 's3' ? saved.key : saved.storageName, `/api/courses/self/lessons/${row.id}/video`, path.basename(req.file.originalname || 'video').slice(0, 180), req.file.size, Number(req.body?.durationMin || 0), row.id]);
    await audit(req.user, 'teacher_lesson_video', 'lesson', row.id, { size: req.file.size, driver: saved.driver });
    const out = await q1('SELECT * FROM integration_teacher_lesson WHERE id=?', [row.id]);
    res.json({ ok: true, lesson: lessonShape(out) });
  });

  function normalizeSubtitle(text) {
    let s = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
    if (!s) return '';
    if (/^WEBVTT/.test(s)) return s.slice(0, 200000);
    s = s.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{1,3})/g, '$1.$2').replace(/(\d{2}:\d{2}),(\d{1,3})/g, '$1.$2');
    if (!/-->/.test(s)) throw new Error('字幕内容需包含时间轴，例如 00:00:01,000 --> 00:00:03,000');
    return `WEBVTT\n\n${s}`.slice(0, 200000);
  }
  app.post('/api/teacher/courses/self/lessons/:lid/subtitle', auth('teacher'), async (req, res) => {
    const row = await q1('SELECT * FROM integration_teacher_lesson WHERE id=?', [Number(req.params.lid)]);
    if (!row) return res.status(404).json({ error: '课时不存在' });
    const own = await ownedCourse(row.course_id, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    let vtt = '';
    try { vtt = normalizeSubtitle(req.body?.subtitleText); } catch (e) { return res.status(400).json({ error: e.message }); }
    await q('UPDATE integration_teacher_lesson SET subtitle_text=? WHERE id=?', [vtt || null, row.id]);
    res.json({ ok: true, hasSubtitle: !!vtt });
  });

  app.get('/api/teacher/courses/self/:id', auth('teacher'), async (req, res) => {
    const own = await ownedCourse(req.params.id, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const chapters = await q('SELECT * FROM integration_teacher_chapter WHERE course_id=? ORDER BY sort, id', [own.course.id]);
    const lessons = await q('SELECT * FROM integration_teacher_lesson WHERE course_id=? ORDER BY chapter_id, sort, id', [own.course.id]);
    const byCh = new Map();
    for (const l of lessons) { const k = Number(l.chapter_id); if (!byCh.has(k)) byCh.set(k, []); byCh.get(k).push(lessonShape(l)); }
    res.json({ course: courseShape(own.course, { className: own.cls.name }), chapters: chapters.map((ch) => ({ id: Number(ch.id), title: ch.title, sort: Number(ch.sort || 0), lessons: byCh.get(Number(ch.id)) || [] })) });
  });

  app.get('/api/courses/self/:id', auth(), async (req, res) => {
    const acc = await courseAccess(req.params.id, req.user);
    if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
    const c = acc.course;
    const chapters = await q('SELECT * FROM integration_teacher_chapter WHERE course_id=? ORDER BY sort, id', [c.id]);
    const lessons = await q('SELECT * FROM integration_teacher_lesson WHERE course_id=? ORDER BY chapter_id, sort, id', [c.id]);
    const progRows = req.user.role === 'student' && lessons.length
      ? await q(`SELECT lesson_id, done FROM integration_teacher_lesson_progress WHERE user_id=? AND lesson_id IN (${lessons.map(() => '?').join(',')})`, [req.user.uid, ...lessons.map((l) => l.id)])
      : [];
    const doneSet = new Set(progRows.filter((p) => Number(p.done) === 1).map((p) => Number(p.lesson_id)));
    const byCh = new Map();
    for (const l of lessons) { const k = Number(l.chapter_id); if (!byCh.has(k)) byCh.set(k, []); const sh = lessonShape(l); sh.done = doneSet.has(Number(l.id)); byCh.get(k).push(sh); }
    res.json({ course: courseShape(c), chapters: chapters.map((ch) => ({ id: Number(ch.id), title: ch.title, sort: Number(ch.sort || 0), lessons: byCh.get(Number(ch.id)) || [] })), progress: { done: doneSet.size, total: lessons.length } });
  });

  app.get('/api/courses/self/lessons/:lid/video', auth(), async (req, res) => {
    const l = await q1('SELECT * FROM integration_teacher_lesson WHERE id=?', [Number(req.params.lid)]);
    if (!l) return res.status(404).end();
    const acc = await courseAccess(l.course_id, req.user);
    if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
    if (!l.video_key && !l.video_url) return res.status(404).end();
    const ext = path.extname(String(l.video_original || '')).toLowerCase() || '.mp4';
    const type = mime.lookup(ext) || 'video/mp4';
    const ok = await streamV12File(req, res, { sub: 'video', driver: l.video_driver || 'local', key: l.video_key, storageName: l.video_key, name: l.video_original || `lesson-${l.id}${ext}`, type, inline: true });
    if (!ok && !res.headersSent) res.status(404).end();
  });

  app.get('/api/courses/self/lessons/:lid/subtitle.vtt', auth(), async (req, res) => {
    const l = await q1('SELECT * FROM integration_teacher_lesson WHERE id=?', [Number(req.params.lid)]);
    if (!l) return res.status(404).end();
    const acc = await courseAccess(l.course_id, req.user);
    if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
    if (!l.subtitle_text) return res.status(404).end();
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Cache-Control', 'private, max-age=60');
    res.send(l.subtitle_text);
  });

  async function issueCertificate(user, courseId, courseTitle) {
    const ex = await q1('SELECT * FROM integration_certificate WHERE user_id=? AND course_id=?', [user.uid, String(courseId)]);
    if (ex) return ex;
    const u = await q1('SELECT name FROM users WHERE id=?', [user.uid]);
    const code = randCode(12);
    try {
      await q('INSERT INTO integration_certificate (code, user_id, course_id, user_name, course_title) VALUES (?,?,?,?,?)', [code, user.uid, String(courseId), cleanName(u?.name || user.name || '学员', 40), cleanName(courseTitle, 120)]);
    } catch (e) { if (e.code !== 'ER_DUP_ENTRY') throw e; }
    return await q1('SELECT * FROM integration_certificate WHERE user_id=? AND course_id=?', [user.uid, String(courseId)]);
  }

  app.get('/api/student/self-courses', auth('student'), async (req, res) => {
    const rows = await q(
      `SELECT DISTINCT c.*, au.name AS teacher_name,
         (SELECT COUNT(*) FROM integration_teacher_lesson l WHERE l.course_id=c.id) AS lesson_count,
         (SELECT COUNT(*) FROM integration_teacher_lesson_progress p JOIN integration_teacher_lesson l2 ON l2.id=p.lesson_id WHERE p.user_id=? AND l2.course_id=c.id AND p.done=1) AS done_count
         FROM integration_teacher_course c
         JOIN integration_class_member m ON m.class_id=c.class_id AND m.user_id=?
         JOIN admin_users au ON au.id=c.created_by
        WHERE c.published=1 ORDER BY c.id DESC`, [req.user.uid, req.user.uid]);
    res.json({ courses: rows.map((r) => courseShape(r, { teacherName: displayTeacher(r.teacher_name), lessonCount: Number(r.lesson_count || 0), doneCount: Number(r.done_count || 0) })) });
  });

  app.post('/api/student/self-courses/:id/lessons/:lid/progress', auth('student'), async (req, res) => {
    const acc = await courseAccess(req.params.id, req.user);
    if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
    const l = await q1('SELECT * FROM integration_teacher_lesson WHERE id=? AND course_id=?', [Number(req.params.lid), acc.course.id]);
    if (!l) return res.status(404).json({ error: '课时不存在' });
    const done = req.body?.done === true || req.body?.done === 1 || req.body?.done === 'true';
    const seconds = Math.max(0, Math.min(3600, Math.round(Number(req.body?.seconds || 0))));
    if (seconds) await q('INSERT INTO integration_study_time (user_id, course_id, lesson_idx, seconds) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE seconds=seconds+VALUES(seconds), updated_at=NOW()', [req.user.uid, `tc-${acc.course.id}`, l.id, seconds]);
    if (done) await q('INSERT INTO integration_teacher_lesson_progress (user_id, lesson_id, course_id, done) VALUES (?,?,?,1) ON DUPLICATE KEY UPDATE done=1', [req.user.uid, l.id, acc.course.id]);
    let certificate = null;
    if (done) {
      const stats = await q1('SELECT (SELECT COUNT(*) FROM integration_teacher_lesson WHERE course_id=?) AS total, (SELECT COUNT(*) FROM integration_teacher_lesson_progress WHERE user_id=? AND course_id=? AND done=1) AS done', [acc.course.id, req.user.uid, acc.course.id]);
      if (Number(stats?.total || 0) > 0 && Number(stats?.done || 0) >= Number(stats.total)) certificate = certShape(await issueCertificate(req.user, `tc-${acc.course.id}`, acc.course.title));
    }
    res.json({ ok: true, done, certificate });
  });

  const certShape = (c) => c ? ({ code: c.code, userId: Number(c.user_id), courseId: c.course_id, courseTitle: c.course_title, userName: c.user_name, issuedAt: c.issued_at, verifyUrl: `/api/certificates/${c.code}/verify`, pageUrl: `#/certificate/${c.code}` }) : null;
  app.get('/api/student/certificates', auth(), async (req, res) => {
    const rows = await q('SELECT * FROM integration_certificate WHERE user_id=? ORDER BY id DESC', [req.user.uid]);
    res.json({ certificates: rows.map(certShape) });
  });
  app.post('/api/student/certificates/issue', auth('student'), async (req, res) => {
    const courseId = String(req.body?.courseId || '').trim();
    let title = '';
    if (courseId.startsWith('tc-')) {
      const acc = await courseAccess(courseId.slice(3), req.user);
      if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
      const st = await q1('SELECT (SELECT COUNT(*) FROM integration_teacher_lesson WHERE course_id=?) AS total, (SELECT COUNT(*) FROM integration_teacher_lesson_progress WHERE user_id=? AND course_id=? AND done=1) AS done', [acc.course.id, req.user.uid, acc.course.id]);
      if (!Number(st?.total || 0) || Number(st?.done || 0) < Number(st.total)) return res.status(400).json({ error: '完成全部课时后才能领取结课证书' });
      title = acc.course.title;
    } else {
      const course = getCourse(courseId);
      if (!course) return res.status(404).json({ error: '课程不存在' });
      const row = await q1('SELECT progress_json FROM integration_builtin_progress WHERE user_id=? AND course_id=?', [req.user.uid, courseId]);
      if (!row) return res.status(400).json({ error: '还没有学习进度，完成全部课时后才能领取证书' });
      const prog = safeJson(row.progress_json, {}) || {};
      const done = new Set((prog.done || []).map(Number));
      if (done.size < course.lessons.length) return res.status(400).json({ error: '完成全部课时后才能领取结课证书' });
      title = course.title;
    }
    const cert = await issueCertificate(req.user, courseId, title);
    res.json({ ok: true, certificate: certShape(cert) });
  });
  app.get('/api/certificates/:code/verify', async (req, res) => {
    const c = await q1('SELECT * FROM integration_certificate WHERE code=?', [String(req.params.code || '').trim().toUpperCase()]);
    if (!c) return res.status(404).json({ error: '证书不存在或编号错误', valid: false });
    res.json({ valid: true, certificate: certShape(c) });
  });

  // ======================= 4. 课程问答 / 笔记 / 学习时长 =======================
  async function builtinOrSelfAccess(courseId, user) {
    if (String(courseId).startsWith('tc-')) { const acc = await courseAccess(String(courseId).slice(3), user); return acc.ok ? { ok: true, title: acc.course.title } : acc; }
    const course = getCourse(courseId);
    if (!course) return { status: 404, msg: '课程不存在' };
    if (user.role === 'student') {
      const done = await q1('SELECT 1 AS x FROM integration_builtin_progress WHERE user_id=? AND course_id=?', [user.uid, courseId]);
      if (!done) {
        const any = await q1('SELECT 1 AS x FROM integration_builtin_progress WHERE user_id=? AND course_id=? LIMIT 1', [user.uid, courseId]);
        if (!any) { /* 允许未开始学员在已登录状态提问，课程为公开基础课 */ }
      }
    }
    return { ok: true, title: course.title };
  }
  app.get('/api/courses/:courseId/questions', auth(), async (req, res) => {
    const courseId = String(req.params.courseId || '').slice(0, 64);
    const lessonIdx = Number(req.query.lessonIdx);
    const params = [courseId]; let where = 'course_id=?';
    if (Number.isInteger(lessonIdx) && lessonIdx >= 0) { where += ' AND lesson_idx=?'; params.push(lessonIdx); }
    const qs = await q(`SELECT q.*, (SELECT COUNT(*) FROM integration_course_answer a WHERE a.question_id=q.id) AS answer_count FROM integration_course_question q WHERE ${where} ORDER BY q.id DESC LIMIT 80`, params);
    const ids = qs.map((x) => Number(x.id));
    const answers = ids.length ? await q(`SELECT * FROM integration_course_answer WHERE question_id IN (${ids.map(() => '?').join(',')}) ORDER BY id ASC`, ids) : [];
    const amap = new Map(); for (const a of answers) { const k = Number(a.question_id); if (!amap.has(k)) amap.set(k, []); amap.get(k).push({ id: Number(a.id), userId: Number(a.user_id), userName: a.user_name || '学员', isTeacher: Number(a.is_teacher) === 1, content: a.content, createdAt: a.created_at }); }
    res.json({ questions: qs.map((x) => ({ id: Number(x.id), courseId: x.course_id, lessonIdx: Number(x.lesson_idx || 0), userId: Number(x.user_id), userName: x.user_name || '学员', mine: Number(x.user_id) === Number(req.user.uid), content: x.content, createdAt: x.created_at, answerCount: Number(x.answer_count || 0), answers: amap.get(Number(x.id)) || [] })) });
  });
  app.post('/api/courses/:courseId/questions', auth(), async (req, res) => {
    const courseId = String(req.params.courseId || '').slice(0, 64);
    const acc = await builtinOrSelfAccess(courseId, req.user);
    if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
    const content = String(req.body?.content || '').trim().slice(0, 600);
    if (!content) return res.status(400).json({ error: '请输入问题内容' });
    const lessonIdx = Math.max(0, Math.min(500, Number(req.body?.lessonIdx) || 0));
    const r = await q('INSERT INTO integration_course_question (course_id, lesson_idx, user_id, user_name, content) VALUES (?,?,?,?,?)', [courseId, lessonIdx, req.user.uid, cleanName(req.user.name || '学员', 40), content]);
    if (req.user.role === 'student') await addEvent({ userId: req.user.uid, role: 'student', eventType: 'course_question', payload: { courseId, lessonIdx, questionId: Number(r.insertId) } });
    res.json({ ok: true, id: Number(r.insertId) });
  });
  app.post('/api/courses/questions/:qid/answers', auth(), async (req, res) => {
    const qq = await q1('SELECT * FROM integration_course_question WHERE id=?', [Number(req.params.qid)]);
    if (!qq) return res.status(404).json({ error: '问题不存在' });
    const acc = await builtinOrSelfAccess(qq.course_id, req.user);
    if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
    const content = String(req.body?.content || '').trim().slice(0, 1000);
    if (!content) return res.status(400).json({ error: '请输入回答内容' });
    const isTeacher = req.user.role === 'teacher' ? 1 : 0;
    const r = await q('INSERT INTO integration_course_answer (question_id, user_id, user_name, is_teacher, content) VALUES (?,?,?,?,?)', [qq.id, req.user.uid, cleanName(req.user.name || (isTeacher ? '老师' : '学员'), 40), isTeacher, content]);
    if (isTeacher) {
      try { await sendPushToUsers([Number(qq.user_id)], { title: '课程问答有新回复', body: `${acc.title}：${content.slice(0, 60)}`, url: String(qq.course_id).startsWith('tc-') ? `#/self-course/${encodeURIComponent(String(qq.course_id).replace(/^tc-/, ''))}?qa=${qq.id}` : `#/learn/${encodeURIComponent(qq.course_id)}/${Number(qq.lesson_idx||0)}?qa=${qq.id}`, tag: `qa-${qq.id}` }, { q }); } catch { /* */ }
    }
    res.json({ ok: true, id: Number(r.insertId) });
  });

  app.get('/api/student/notes', auth(), async (req, res) => {
    const courseId = String(req.query.courseId || '').trim();
    const rows = courseId
      ? await q('SELECT * FROM integration_lesson_note WHERE user_id=? AND course_id=? ORDER BY id DESC LIMIT 200', [req.user.uid, courseId])
      : await q('SELECT * FROM integration_lesson_note WHERE user_id=? ORDER BY id DESC LIMIT 200', [req.user.uid]);
    res.json({ notes: rows.map((n) => ({ id: Number(n.id), courseId: n.course_id, lessonIdx: Number(n.lesson_idx || 0), quote: n.quote || '', note: n.note || '', color: n.color || 'yellow', createdAt: n.created_at })) });
  });
  app.post('/api/student/notes', auth(), async (req, res) => {
    const courseId = String(req.body?.courseId || '').trim().slice(0, 64);
    if (!courseId) return res.status(400).json({ error: '缺少课程' });
    const lessonIdx = Math.max(0, Math.min(500, Number(req.body?.lessonIdx) || 0));
    const quote = String(req.body?.quote || '').trim().slice(0, 400);
    const note = String(req.body?.note || '').trim().slice(0, 800);
    const color = ['yellow', 'green', 'blue', 'pink'].includes(String(req.body?.color)) ? String(req.body.color) : 'yellow';
    if (!quote && !note) return res.status(400).json({ error: '请填写笔记内容或选中一段原文' });
    const r = await q('INSERT INTO integration_lesson_note (user_id, course_id, lesson_idx, quote, note, color) VALUES (?,?,?,?,?,?)', [req.user.uid, courseId, lessonIdx, quote, note, color]);
    res.json({ ok: true, note: { id: Number(r.insertId), courseId, lessonIdx, quote, note, color } });
  });
  app.delete('/api/student/notes/:id', auth(), async (req, res) => {
    const n = await q1('SELECT * FROM integration_lesson_note WHERE id=?', [Number(req.params.id)]);
    if (!n) return res.status(404).json({ error: '笔记不存在' });
    if (Number(n.user_id) !== Number(req.user.uid)) return res.status(403).json({ error: '只能删除自己的笔记' });
    await q('DELETE FROM integration_lesson_note WHERE id=?', [n.id]);
    res.json({ ok: true });
  });

  // ======================= 5. OBE / 学情对比 / 学习时长 / 学情报告 =======================
  function obeFromCourse(course, progRow) {
    const prog = safeJson(progRow?.progress_json, {}) || {};
    const done = new Set((prog.done || []).map(Number));
    const visited = new Set((prog.visited || []).map(Number));
    const quiz = prog.quiz && typeof prog.quiz === 'object' ? prog.quiz : {};
    const totalLessons = course.lessons.length;
    const doneCount = [...done].filter((i) => i >= 0 && i < totalLessons).length;
    const rawNodes = (course.graph?.nodes || []).filter((n) => Number.isInteger(Number(n.lesson)));
    const fallbackNodes = rawNodes.length ? rawNodes : course.lessons.map((l, li) => ({ name: l.title, lesson: li }));
    const nodes = fallbackNodes.map((n) => {
      const li = Number(n.lesson); const qz = quiz[li] || quiz[String(li)];
      const rate = qz && Number(qz.total) > 0 ? Number(qz.correct) / Number(qz.total) : null;
      const covered = done.has(li) || visited.has(li);
      return { name: n.name, lesson: li, covered, rate: rate == null ? null : Math.round(rate * 100), achieved: rate != null ? rate >= 0.6 : covered };
    });
    const rates = nodes.map((n) => n.rate).filter((x) => x != null);
    const quizRate = rates.length ? Math.round(rates.reduce((a, b) => a + b, 0) / rates.length) : null;
    return {
      courseId: course.id, title: course.title, totalLessons, doneCount,
      completion: totalLessons ? Math.round((doneCount / totalLessons) * 100) : 0,
      quizRate, nodes, achievedCount: nodes.filter((n) => n.achieved).length, totalNodes: nodes.length,
    };
  }
  app.get('/api/student/obe', auth('student'), async (req, res) => {
    const rows = await q('SELECT course_id, progress_json FROM integration_builtin_progress WHERE user_id=?', [req.user.uid]);
    const courses = [];
    for (const r of rows) {
      const c = getCourse(r.course_id); if (!c) continue;
      const obe = obeFromCourse(c, r); if (obe.doneCount > 0 || obe.quizRate != null) courses.push(obe);
    }
    courses.sort((a, b) => b.completion - a.completion);
    const avg = courses.length ? Math.round(courses.reduce((a, c) => a + c.completion, 0) / courses.length) : 0;
    const totalNodes = courses.reduce((n, c) => n + c.totalNodes, 0);
    const achievedNodes = courses.reduce((n, c) => n + c.achievedCount, 0);
    res.json({ courses, overall: { courses: courses.length, avgCompletion: avg, achievedNodes, totalNodes, achievementRate: totalNodes ? Math.round((achievedNodes / totalNodes) * 100) : 0 } });
  });

  app.get('/api/teacher/classes/:id/obe', auth('teacher'), async (req, res) => {
    const classId = Number(req.params.id);
    const own = await classOwnedBy(classId, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const members = await q('SELECT u.id, u.name FROM integration_class_member m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND u.deleted=0 ORDER BY u.id', [classId]);
    const ids = members.map((m) => Number(m.id));
    const progRows = ids.length ? await q(`SELECT user_id, course_id, progress_json FROM integration_builtin_progress WHERE user_id IN (${ids.map(() => '?').join(',')})`, ids) : [];
    const hwAvgRows = ids.length ? await q(`SELECT s.user_id, AVG(s.score) AS avg_score FROM integration_homework_submission s JOIN integration_homework h ON h.id=s.homework_id WHERE h.class_id=? AND s.score IS NOT NULL GROUP BY s.user_id`, [classId]) : [];
    const hwMap = new Map(hwAvgRows.map((x) => [Number(x.user_id), Math.round(Number(x.avg_score || 0))]));
    const quizRows = ids.length ? await q(`SELECT qa.user_id, AVG(qa.score) AS avg_score FROM integration_quiz_attempt qa JOIN integration_quiz qz ON qz.id=qa.quiz_id WHERE qz.class_id=? GROUP BY qa.user_id`, [classId]) : [];
    const quizMap = new Map(quizRows.map((x) => [Number(x.user_id), Math.round(Number(x.avg_score || 0))]));
    const byUser = new Map();
    for (const p of progRows) { const c = getCourse(p.course_id); if (!c) continue; if (!byUser.has(Number(p.user_id))) byUser.set(Number(p.user_id), []); byUser.get(Number(p.user_id)).push(obeFromCourse(c, p)); }
    const rows = members.map((m) => {
      const list = byUser.get(Number(m.id)) || [];
      const completion = list.length ? Math.round(list.reduce((a, c) => a + c.completion, 0) / list.length) : 0;
      const quizRate = list.length ? Math.round(list.reduce((a, c) => a + (c.quizRate || 0), 0) / list.length) : null;
      const hwAvg = hwMap.has(Number(m.id)) ? hwMap.get(Number(m.id)) : null;
      const quizAvg = quizMap.has(Number(m.id)) ? quizMap.get(Number(m.id)) : null;
      const scores = [completion, quizRate, hwAvg, quizAvg].filter((x) => x != null);
      const achieved = scores.length > 0 && completion >= 60 && (quizRate == null || quizRate >= 60) && (hwAvg == null || hwAvg >= 60);
      return { userId: Number(m.id), name: m.name, completion, quizRate, homeworkAvg: hwAvg, quizAvg, achieved, courses: list.map((c) => ({ courseId: c.courseId, title: c.title, completion: c.completion, quizRate: c.quizRate, achievedCount: c.achievedCount, totalNodes: c.totalNodes })) };
    });
    res.json({ class: { id: classId, name: own.cls.name }, members: rows, summary: { total: rows.length, achieved: rows.filter((r) => r.achieved).length, rate: rows.length ? Math.round((rows.filter((r) => r.achieved).length / rows.length) * 100) : 0, avgCompletion: rows.length ? Math.round(rows.reduce((a, r) => a + r.completion, 0) / rows.length) : 0 } });
  });

  app.get('/api/teacher/classes/:id/compare', auth('teacher'), async (req, res) => {
    const rawIds = String(req.query.ids || '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 6);
    if (req.params.id !== 'any' && !rawIds.includes(Number(req.params.id))) rawIds.unshift(Number(req.params.id));
    if (!rawIds.length) return res.status(400).json({ error: '请选择要对比的班级' });
    const rows = [];
    for (const cid of rawIds) {
      const own = await classOwnedBy(cid, req.user.uid); if (!own.ok) continue;
      const members = await memberIds(cid);
      const memCount = members.length;
      const ph = members.length ? members.map(() => '?').join(',') : 'NULL';
      const hwCnt = Number((await q1('SELECT COUNT(*) AS n FROM integration_homework WHERE class_id=?', [cid]))?.n || 0);
      const hwSub = Number((await q1('SELECT COUNT(*) AS n FROM integration_homework_submission s JOIN integration_homework h ON h.id=s.homework_id WHERE h.class_id=?', [cid]))?.n || 0);
      const hwAvg = Number((await q1('SELECT AVG(s.score) AS v FROM integration_homework_submission s JOIN integration_homework h ON h.id=s.homework_id WHERE h.class_id=? AND s.score IS NOT NULL', [cid]))?.v || 0);
      const quizCnt = Number((await q1('SELECT COUNT(*) AS n FROM integration_quiz WHERE class_id=?', [cid]))?.n || 0);
      const quizAvg = Number((await q1('SELECT AVG(qa.score) AS v FROM integration_quiz_attempt qa JOIN integration_quiz qz ON qz.id=qa.quiz_id WHERE qz.class_id=?', [cid]))?.v || 0);
      const examCnt = Number((await q1('SELECT COUNT(*) AS n FROM integration_exam WHERE class_id=?', [cid]))?.n || 0);
      const examAvg = Number((await q1('SELECT AVG(es.score) AS v FROM integration_exam_submission es WHERE es.class_id=?', [cid]))?.v || 0);
      const active7 = members.length ? Number((await q1(`SELECT COUNT(DISTINCT user_id) AS n FROM learn_event WHERE class_id=? AND occurred_at > DATE_SUB(NOW(), INTERVAL 7 DAY)`, [cid]))?.n || 0) : 0;
      const studySec = members.length ? Number((await q1(`SELECT COALESCE(SUM(seconds),0) AS n FROM integration_study_time WHERE user_id IN (${ph})`, members))?.n || 0) : 0;
      const progRows = members.length ? await q(`SELECT user_id, course_id, progress_json FROM integration_builtin_progress WHERE user_id IN (${ph})`, members) : [];
      let compSum = 0, compN = 0;
      for (const m of members) {
        const list = progRows.filter((p) => Number(p.user_id) === m).map((p) => { const c = getCourse(p.course_id); return c ? obeFromCourse(c, p).completion : null; }).filter((x) => x != null);
        if (list.length) { compSum += list.reduce((a, b) => a + b, 0) / list.length; compN += 1; }
      }
      const subRate = hwCnt && memCount ? Math.min(100, Math.round((hwSub / (hwCnt * memCount)) * 100)) : 0;
      rows.push({ classId: cid, name: own.cls.name, members: memCount, homeworkCount: hwCnt, homeworkSubmissionRate: subRate, homeworkAvg: Math.round(hwAvg * 10) / 10, quizCount: quizCnt, quizAvg: Math.round(quizAvg * 10) / 10, examCount: examCnt, examAvg: Math.round(examAvg * 10) / 10, active7Rate: memCount ? Math.round((active7 / memCount) * 100) : 0, studyMinutes: Math.round(studySec / 60), builtinCompletion: compN ? Math.round(compSum / compN) : 0 });
    }
    res.json({ classes: rows });
  });

  app.get('/api/teacher/classes/:id/learning-time', auth('teacher'), async (req, res) => {
    const classId = Number(req.params.id);
    const own = await classOwnedBy(classId, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const members = await q('SELECT u.id, u.name FROM integration_class_member m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND u.deleted=0 ORDER BY u.id', [classId]);
    const ids = members.map((m) => Number(m.id));
    const rows = ids.length ? await q(`SELECT user_id, course_id, lesson_idx, seconds, updated_at FROM integration_study_time WHERE user_id IN (${ids.map(() => '?').join(',')})`, ids) : [];
    const byUser = new Map();
    for (const m of members) byUser.set(Number(m.id), { userId: Number(m.id), name: m.name, totalSeconds: 0, courses: {} });
    const courseTitles = new Map();
    for (const c of [...(getCourse('deep-learning') ? [] : [])]) courseTitles.set(c.id, c.title);
    for (const r of rows) {
      const u = byUser.get(Number(r.user_id)); if (!u) continue;
      const key = r.course_id;
      if (!u.courses[key]) u.courses[key] = { courseId: key, title: courseTitles.get(key) || '', seconds: 0, lessons: 0 };
      u.courses[key].seconds += Number(r.seconds || 0);
      u.courses[key].lessons += 1;
      u.totalSeconds += Number(r.seconds || 0);
    }
    const out = [...byUser.values()].map((u) => ({ ...u, minutes: Math.round(u.totalSeconds / 60), courses: Object.values(u.courses).map((c) => ({ ...c, title: c.title || (c.courseId.startsWith('tc-') ? '教师自建课' : (getCourse(c.courseId)?.title || c.courseId)), minutes: Math.round(c.seconds / 60) })).sort((a, b) => b.seconds - a.seconds) })).sort((a, b) => b.totalSeconds - a.totalSeconds);
    res.json({ members: out, totalMinutes: Math.round(out.reduce((n, u) => n + u.totalSeconds, 0) / 60) });
  });

  app.get('/api/teacher/classes/:id/report', auth('teacher'), async (req, res) => {
    const classId = Number(req.params.id);
    const own = await classOwnedBy(classId, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const members = await q('SELECT u.id, u.name, u.email FROM integration_class_member m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND u.deleted=0 ORDER BY u.id', [classId]);
    const ids = members.map((m) => Number(m.id));
    const ph = ids.length ? ids.map(() => '?').join(',') : 'NULL';
    const hwTotal = Number((await q1('SELECT COUNT(*) AS n FROM integration_homework WHERE class_id=?', [classId]))?.n || 0);
    const hwSub = ids.length ? await q(`SELECT s.user_id, s.score FROM integration_homework_submission s JOIN integration_homework h ON h.id=s.homework_id WHERE h.class_id=? AND s.user_id IN (${ph})`, [classId, ...ids]) : [];
    const quizRows = ids.length ? await q(`SELECT qa.user_id, qa.score FROM integration_quiz_attempt qa JOIN integration_quiz qz ON qz.id=qa.quiz_id WHERE qz.class_id=? AND qa.user_id IN (${ph})`, [classId, ...ids]) : [];
    const examRows = ids.length ? await q(`SELECT es.user_id, es.score FROM integration_exam_submission es WHERE es.class_id=? AND es.user_id IN (${ph})`, [classId, ...ids]) : [];
    const timeRows = ids.length ? await q(`SELECT user_id, SUM(seconds) AS sec FROM integration_study_time WHERE user_id IN (${ph}) GROUP BY user_id`, ids) : [];
    const progRows = ids.length ? await q(`SELECT user_id, course_id, progress_json FROM integration_builtin_progress WHERE user_id IN (${ph})`, ids) : [];
    const header = ['姓名', '邮箱', `作业提交/${hwTotal}`, '作业平均分', '测验次数', '测验平均分', '考试次数', '考试平均分', '学习时长(分钟)', '内置课平均完成度(%)'];
    const rows = [header];
    for (const m of members) {
      const id = Number(m.id);
      const subs = hwSub.filter((x) => Number(x.user_id) === id);
      const graded = subs.filter((x) => x.score != null);
      const qz = quizRows.filter((x) => Number(x.user_id) === id);
      const ex = examRows.filter((x) => Number(x.user_id) === id);
      const sec = Number((timeRows.find((x) => Number(x.user_id) === id) || {}).sec || 0);
      const comps = progRows.filter((x) => Number(x.user_id) === id).map((p) => { const c = getCourse(p.course_id); return c ? obeFromCourse(c, p).completion : null; }).filter((x) => x != null);
      rows.push([m.name, m.email, `${subs.length}/${hwTotal}`, graded.length ? (graded.reduce((a, x) => a + Number(x.score), 0) / graded.length).toFixed(1) : '—', qz.length, qz.length ? (qz.reduce((a, x) => a + Number(x.score), 0) / qz.length).toFixed(1) : '—', ex.length, ex.length ? (ex.reduce((a, x) => a + Number(x.score), 0) / ex.length).toFixed(1) : '—', Math.round(sec / 60), comps.length ? Math.round(comps.reduce((a, b) => a + b, 0) / comps.length) : '']);
    }
    sendCsvDownload(res, `class-${classId}-learning-report.csv`, `${own.cls.name}-学情报告.csv`, rows);
  });

  // ======================= 6. 成绩册矩阵 =======================
  async function buildGradebook(classId) {
    const members = await q('SELECT u.id, u.name, u.email FROM integration_class_member m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND u.deleted=0 ORDER BY u.id', [classId]);
    const hws = await q('SELECT id, title FROM integration_homework WHERE class_id=? ORDER BY id', [classId]);
    const quizzes = await q('SELECT id, title FROM integration_quiz WHERE class_id=? ORDER BY id', [classId]);
    const exams = await q('SELECT id, title, total_score FROM integration_exam WHERE class_id=? ORDER BY id', [classId]);
    const hwSubs = await q('SELECT s.homework_id, s.user_id, s.score FROM integration_homework_submission s JOIN integration_homework h ON h.id=s.homework_id WHERE h.class_id=?', [classId]);
    const qzAtts = await q('SELECT qa.quiz_id, qa.user_id, MAX(qa.score) AS score FROM integration_quiz_attempt qa JOIN integration_quiz qz ON qz.id=qa.quiz_id WHERE qz.class_id=? GROUP BY qa.quiz_id, qa.user_id', [classId]);
    const exAtts = await q('SELECT es.exam_id, es.user_id, MAX(es.score) AS score FROM integration_exam_submission es WHERE es.class_id=? GROUP BY es.exam_id, es.user_id', [classId]);
    const columns = [
      ...hws.map((x) => ({ key: `hw:${x.id}`, type: 'homework', id: Number(x.id), title: x.title, max: 100 })),
      ...quizzes.map((x) => ({ key: `quiz:${x.id}`, type: 'quiz', id: Number(x.id), title: x.title, max: 100 })),
      ...exams.map((x) => { const mx = Number(x.total_score || 0); return { key: `exam:${x.id}`, type: 'exam', id: Number(x.id), title: x.title, max: mx > 0 ? mx : 100 }; }),
    ];
    const cellMap = new Map();
    for (const s of hwSubs) if (s.score != null) cellMap.set(`${s.user_id}|hw:${s.homework_id}`, Number(s.score));
    for (const s of qzAtts) if (s.score != null) cellMap.set(`${s.user_id}|quiz:${s.quiz_id}`, Number(s.score));
    for (const s of exAtts) if (s.score != null) cellMap.set(`${s.user_id}|exam:${s.exam_id}`, Number(s.score));
    const rows = members.map((m) => {
      const uid = Number(m.id); const cells = {}; const cat = { homework: [], quiz: [], exam: [] };
      for (const col of columns) {
        const sc = cellMap.get(`${uid}|${col.key}`);
        if (sc == null) { cells[col.key] = null; continue; }
        cells[col.key] = { score: Math.round(sc * 10) / 10, max: col.max };
        cat[col.type].push(Math.max(0, Math.min(100, (sc / col.max) * 100)));
      }
      const categories = {}; for (const k of Object.keys(cat)) categories[k] = cat[k].length ? Math.round(cat[k].reduce((a, b) => a + b, 0) / cat[k].length * 10) / 10 : null;
      return { userId: uid, name: m.name, email: m.email, cells, categories, total: null };
    });
    const cls = await q1('SELECT grade_weights_json FROM integration_class WHERE id=?', [classId]);
    let weights = safeJson(cls?.grade_weights_json, null) || { homework: 40, quiz: 30, exam: 30 };
    weights = { homework: Number(weights.homework) || 0, quiz: Number(weights.quiz) || 0, exam: Number(weights.exam) || 0 };
    for (const r of rows) {
      let sum = 0, wsum = 0;
      for (const k of ['homework', 'quiz', 'exam']) if (r.categories[k] != null && weights[k] > 0) { sum += r.categories[k] * weights[k]; wsum += weights[k]; }
      r.total = wsum > 0 ? Math.round((sum / wsum) * 10) / 10 : null;
    }
    return { members: rows, columns, weights };
  }
  app.get('/api/teacher/classes/:id/gradebook', auth('teacher'), async (req, res) => {
    const classId = Number(req.params.id);
    const own = await classOwnedBy(classId, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const gb = await buildGradebook(classId);
    if (String(req.query.format || '') === 'csv') {
      const header = ['姓名', '邮箱', ...gb.columns.map((c) => `${c.title}（满分${c.max}）`), '作业均分', '测验均分', '考试均分', '加权总评'];
      const csvRows = [header, ...gb.members.map((r) => [r.name, r.email, ...gb.columns.map((c) => r.cells[c.key] ? `${r.cells[c.key].score}/${r.cells[c.key].max}` : '—'), r.categories.homework ?? '—', r.categories.quiz ?? '—', r.categories.exam ?? '—', r.total ?? '—'])];
      return sendCsvDownload(res, `class-${classId}-gradebook.csv`, `${own.cls.name}-成绩册.csv`, csvRows);
    }
    res.json({ class: { id: classId, name: own.cls.name }, ...gb });
  });
  app.post('/api/teacher/classes/:id/grade-weights', auth('teacher'), async (req, res) => {
    const classId = Number(req.params.id);
    const own = await classOwnedBy(classId, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const w = req.body?.weights || {};
    const weights = { homework: Math.max(0, Number(w.homework) || 0), quiz: Math.max(0, Number(w.quiz) || 0), exam: Math.max(0, Number(w.exam) || 0) };
    const sum = weights.homework + weights.quiz + weights.exam;
    if (sum <= 0) return res.status(400).json({ error: '权重之和必须大于 0' });
    await q('UPDATE integration_class SET grade_weights_json=? WHERE id=?', [JSON.stringify(weights), classId]);
    await audit(req.user, 'grade_weights_update', 'class', classId, weights);
    res.json({ ok: true, weights });
  });

  // ======================= 7. 题库导入导出 =======================
  const qImportMw = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } }).single('file');
  function parseCsvText(text) {
    const rows = []; let row = [], cur = '', inQ = false;
    const s = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (inQ) { if (ch === '"') { if (s[i + 1] === '"') { cur += '"'; i += 1; } else inQ = false; } else cur += ch; }
      else if (ch === '"') inQ = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n') { row.push(cur); cur = ''; if (row.some((x) => x.trim() !== '')) rows.push(row); row = []; }
      else cur += ch;
    }
    row.push(cur); if (row.some((x) => x.trim() !== '')) rows.push(row);
    return rows;
  }
  function rowsObjects(rows) {
    if (!rows.length) return [];
    const norm = (h) => String(h || '').trim().toLowerCase().replace(/\s+/g, '');
    const map = { '题型': 'type', 'type': 'type', '题干': 'stem', 'stem': 'stem', '选项': 'options', 'options': 'options', '答案': 'answer', 'answer': 'answer', '解析': 'analysis', 'analysis': 'analysis', '知识点': 'knowledgePoint', 'knowledgepoint': 'knowledgePoint', '难度': 'difficulty', 'difficulty': 'difficulty' };
    const head = rows[0].map((h) => map[norm(h)] || norm(h));
    return rows.slice(1).map((r) => { const o = {}; head.forEach((k, i) => { if (k) o[k] = r[i] == null ? '' : r[i]; }); return o; });
  }
  async function questionsFromUpload(file, body) {
    if (!file) {
      if (body?.text) return parseQuestionText(body.text);
      if (Array.isArray(body?.questions)) return body.questions.map((x, i) => normalizeImportQuestion(x, i));
      throw new Error('请上传 .xlsx/.csv/.json/.docx/.txt 文件，或粘贴题库文本');
    }
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (ext === '.json') {
      const j = JSON.parse(file.buffer.toString('utf8'));
      const arr = Array.isArray(j) ? j : (Array.isArray(j.questions) ? j.questions : []);
      return arr.map((x, i) => normalizeImportQuestion(x, i));
    }
    if (ext === '.csv') {
      const rows = parseCsvText(file.buffer.toString('utf8'));
      return rowsObjects(rows).map((x, i) => normalizeImportQuestion(x, i));
    }
    if (ext === '.xlsx' || ext === '.xls') {
      const wb = new ExcelJS.Workbook(); await wb.xlsx.load(file.buffer);
      const ws = wb.worksheets[0]; if (!ws) throw new Error('Excel 中没有工作表');
      const rows = []; ws.eachRow((r) => { rows.push(r.values.slice(1).map((v) => { if (v == null) return ''; if (typeof v === 'object' && v.text) return v.text; if (Array.isArray(v.richText)) return v.richText.map((x) => x.text).join(''); return String(v); })); });
      return rowsObjects(rows).map((x, i) => normalizeImportQuestion(x, i));
    }
    if (ext === '.docx') {
      const out = await mammoth.extractRawText({ buffer: file.buffer });
      return parseQuestionText(out.value || '');
    }
    if (ext === '.txt' || ext === '.md') return parseQuestionText(file.buffer.toString('utf8'));
    throw new Error('仅支持 .xlsx/.xls/.csv/.json/.docx/.txt');
  }
  app.post('/api/teacher/classes/:id/questions/import', auth('teacher'), (req, res, next) => {
    if (req.is('multipart/form-data')) return qImportMw(req, res, (e) => { if (e) return res.status(400).json({ error: `文件解析失败：${e.message}` }); next(); });
    next();
  }, async (req, res) => {
    const classId = Number(req.params.id);
    const own = await classOwnedBy(classId, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    let results;
    try { results = await questionsFromUpload(req.file, req.body); } catch (e) { return res.status(400).json({ error: String(e.message || e).slice(0, 200) }); }
    if (!results.length) return res.status(400).json({ error: '没有识别到题目' });
    if (results.length > 500) return res.status(400).json({ error: '一次最多导入 500 题' });
    const errors = []; let imported = 0;
    for (const r of results) {
      if (!r.ok) { errors.push({ row: r.index + 2, error: r.error }); continue; }
      const qq = r.question;
      try {
        await q('INSERT INTO integration_question (class_id, teacher_id, type, stem, options, answer, analysis, knowledge_point, difficulty) VALUES (?,?,?,?,?,?,?,?,?)',
          [classId, req.user.uid, qq.type, qq.stem, JSON.stringify(qq.options), JSON.stringify(qq.answer), qq.analysis, qq.knowledgePoint, qq.difficulty]);
        imported += 1;
      } catch (e) { errors.push({ row: r.index + 2, error: '写入失败' }); }
    }
    await addEvent({ userId: req.user.uid, role: 'teacher', classId, eventType: 'question_import', payload: { imported, failed: errors.length, fileName: req.file ? req.file.originalname : 'paste' } });
    res.json({ ok: true, imported, failed: errors.length, total: results.length, errors: errors.slice(0, 50) });
  });

  app.get('/api/teacher/classes/:id/questions/export', auth('teacher'), async (req, res) => {
    const classId = Number(req.params.id);
    const own = await classOwnedBy(classId, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const rows = await q('SELECT * FROM integration_question WHERE class_id=? ORDER BY id ASC', [classId]);
    const qs = rows.map((r) => ({ type: r.type, stem: r.stem, options: safeJson(r.options, []), answer: safeJson(r.answer, ''), analysis: r.analysis || '', knowledgePoint: r.knowledge_point || '', difficulty: r.difficulty || 'medium' }));
    const fmt = String(req.query.format || 'xlsx');
    const labelMap = { single: '单选', multiple: '多选', judge: '判断', fill: '填空', calc: '计算', code: '编程' };
    const dataRows = questionsToRows(qs).map((r) => [labelMap[r[0]] || r[0], r[1], r[2], r[3], r[4], r[5], r[6]]);
    if (fmt === 'json') {
      const body = JSON.stringify({ exportedAt: new Date().toISOString(), questions: qs }, null, 2);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', contentDisposition(`${own.cls.name}-题库.json`, { type: 'attachment' }));
      return res.send(body);
    }
    if (fmt === 'csv') {
      return sendCsvDownload(res, `class-${classId}-questions.csv`, `${own.cls.name}-题库.csv`, [['题型', '题干', '选项', '答案', '解析', '知识点', '难度'], ...dataRows]);
    }
    const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('题库');
    ws.columns = [['题型', 10], ['题干', 50], ['选项', 40], ['答案', 14], ['解析', 40], ['知识点', 18], ['难度', 10]].map(([h, w]) => ({ header: h, width: w }));
    dataRows.forEach((r) => ws.addRow(r));
    ws.getRow(1).font = { bold: true };
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', contentDisposition(`${own.cls.name}-题库.xlsx`, { type: 'attachment' }));
    res.send(buf);
  });

  // ======================= 8. 分组 / 作业互评 Rubric / 延期 =======================
  app.get('/api/teacher/classes/:id/groups', auth('teacher'), async (req, res) => {
    const classId = Number(req.params.id);
    const own = await classOwnedBy(classId, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const groups = await q('SELECT * FROM integration_class_group WHERE class_id=? ORDER BY id', [classId]);
    const gids = groups.map((g) => Number(g.id));
    const mem = gids.length ? await q(`SELECT gm.group_id, u.id, u.name FROM integration_class_group_member gm JOIN users u ON u.id=gm.user_id WHERE gm.group_id IN (${gids.map(() => '?').join(',')}) ORDER BY u.id`, gids) : [];
    const m = new Map(); for (const x of mem) { const k = Number(x.group_id); if (!m.has(k)) m.set(k, []); m.get(k).push({ id: Number(x.id), name: x.name }); }
    res.json({ groups: groups.map((g) => ({ id: Number(g.id), name: g.name, members: m.get(Number(g.id)) || [] })) });
  });
  app.post('/api/teacher/classes/:id/groups', auth('teacher'), async (req, res) => {
    const classId = Number(req.params.id);
    const own = await classOwnedBy(classId, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const groups = Array.isArray(req.body?.groups) ? req.body.groups.slice(0, 60) : null;
    if (!groups) return res.status(400).json({ error: '缺少分组数据' });
    const members = new Set(await memberIds(classId));
    await q('DELETE FROM integration_class_group_member WHERE group_id IN (SELECT id FROM integration_class_group WHERE class_id=?)', [classId]);
    await q('DELETE FROM integration_class_group WHERE class_id=?', [classId]);
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i]; const name = cleanName(g.name || `第 ${i + 1} 组`, 40);
      if (!name) continue;
      let gid;
      try { const r = await q('INSERT INTO integration_class_group (class_id, name) VALUES (?,?)', [classId, name]); gid = r.insertId; } catch { continue; }
      const ids = [...new Set((Array.isArray(g.userIds) ? g.userIds : []).map(Number).filter((n) => members.has(n)))];
      for (const uid of ids) await q('INSERT IGNORE INTO integration_class_group_member (group_id, user_id) VALUES (?,?)', [gid, uid]);
    }
    await audit(req.user, 'class_groups_update', 'class', classId, { count: groups.length });
    res.json({ ok: true });
  });
  app.post('/api/teacher/classes/:id/groups/auto', auth('teacher'), async (req, res) => {
    const classId = Number(req.params.id);
    const own = await classOwnedBy(classId, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const ids = await memberIds(classId);
    if (!ids.length) return res.status(400).json({ error: '班级还没有学员' });
    const size = Math.max(2, Math.min(12, Number(req.body?.size || 3)));
    const shuffled = ids.slice(); for (let i = shuffled.length - 1; i > 0; i--) { const j = crypto.randomInt(0, i + 1); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
    const groups = []; for (let i = 0; i < shuffled.length; i += size) groups.push({ name: `第 ${groups.length + 1} 组`, userIds: shuffled.slice(i, i + size) });
    await q('DELETE FROM integration_class_group_member WHERE group_id IN (SELECT id FROM integration_class_group WHERE class_id=?)', [classId]);
    await q('DELETE FROM integration_class_group WHERE class_id=?', [classId]);
    for (const g of groups) { const r = await q('INSERT INTO integration_class_group (class_id, name) VALUES (?,?)', [classId, g.name]); for (const uid of g.userIds) await q('INSERT IGNORE INTO integration_class_group_member (group_id, user_id) VALUES (?,?)', [r.insertId, uid]); }
    res.json({ ok: true, count: groups.length });
  });

  function parseRubric(row) {
    const raw = row.rubric_json || row.rubric || '';
    const obj = safeJson(raw, null);
    let criteria = [];
    if (Array.isArray(obj)) criteria = obj;
    else if (obj && Array.isArray(obj.criteria)) criteria = obj.criteria;
    else if (obj && Array.isArray(obj.items)) criteria = obj.items;
    criteria = criteria.map((c, i) => ({ id: String(c.id || `c${i + 1}`).slice(0, 24), title: cleanName(c.title || c.name || `评分项 ${i + 1}`, 40), max: Math.max(1, Math.min(100, Number(c.max || c.maxScore || 10))), weight: Math.max(0, Math.min(100, Number(c.weight == null ? (c.max || 10) : c.weight))) })).slice(0, 12);
    if (!criteria.length) criteria = [{ id: 'content', title: '内容完整性', max: 40, weight: 40 }, { id: 'logic', title: '逻辑与表达', max: 30, weight: 30 }, { id: 'reflection', title: '创新与反思', max: 30, weight: 30 }];
    const tw = criteria.reduce((n, c) => n + c.weight, 0) || criteria.reduce((n, c) => n + c.max, 0) || 100;
    return { criteria, text: typeof raw === 'string' && !obj ? raw : (obj?.text || obj?.description || '') };
  }
  function scoreRubric(criteria, scores) {
    const s = scores && typeof scores === 'object' ? scores : {};
    let sum = 0, wsum = 0; const clean = {};
    for (const c of criteria) {
      const raw = Number(s[c.id] != null ? s[c.id] : s[c.title]);
      if (!Number.isFinite(raw)) continue;
      const val = Math.max(0, Math.min(c.max, raw)); clean[c.id] = val;
      const w = c.weight > 0 ? c.weight : c.max; sum += (val / c.max) * w; wsum += w;
    }
    return { total: wsum > 0 ? Math.round((sum / wsum) * 100) : null, scores: clean };
  }
  async function hwWithAccess(hwId, user) {
    const hw = await q1('SELECT * FROM integration_homework WHERE id=?', [Number(hwId)]);
    if (!hw) return { status: 404, msg: '作业不存在' };
    if (user.role === 'teacher') { const own = await classOwnedBy(hw.class_id, user.uid); return own.ok ? { ok: true, hw, own } : { status: own.status, msg: own.msg }; }
    const m = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [hw.class_id, user.uid]);
    return m ? { ok: true, hw } : { status: 403, msg: '你不在该班级中' };
  }
  async function hwSubmitters(hwId) {
    const rows = await q('SELECT s.user_id, s.content, s.submitted_at, s.score, u.name FROM integration_homework_submission s JOIN users u ON u.id=s.user_id WHERE s.homework_id=? ORDER BY s.submitted_at ASC, s.user_id ASC', [hwId]);
    return rows.map((r) => ({ userId: Number(r.user_id), name: r.name || '学员', content: r.content || '', submittedAt: r.submitted_at, graded: r.score != null }));
  }
  const reviewShape = (r) => r ? ({ mode: r.mode, reviewerId: Number(r.reviewer_id), scores: safeJson(r.scores_json, {}), comment: r.comment || '', totalScore: r.total_score == null ? null : Number(r.total_score), submittedAt: r.submitted_at }) : null;

  app.get('/api/student/homeworks/:id/reviews', auth('student'), async (req, res) => {
    const acc = await hwWithAccess(req.params.id, req.user);
    if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
    const hw = acc.hw; const uid = Number(req.user.uid); const rubric = parseRubric(hw);
    const subs = await hwSubmitters(hw.id);
    const myIdx = subs.findIndex((s) => s.userId === uid);
    let peerTarget = null;
    if (subs.length >= 2 && myIdx >= 0) { const t = subs[(myIdx - 1 + subs.length) % subs.length]; if (t.userId !== uid) peerTarget = t; }
    const self = await q1("SELECT * FROM integration_homework_review WHERE homework_id=? AND target_user_id=? AND reviewer_id=? AND mode='self'", [hw.id, uid, uid]);
    const peer = peerTarget ? await q1("SELECT * FROM integration_homework_review WHERE homework_id=? AND target_user_id=? AND reviewer_id=? AND mode='peer'", [hw.id, peerTarget.userId, uid]) : null;
    const received = await q('SELECT * FROM integration_homework_review WHERE homework_id=? AND target_user_id=? ORDER BY id DESC', [hw.id, uid]);
    res.json({
      homework: { id: Number(hw.id), title: hw.title, rubricText: rubric.text, criteria: rubric.criteria, groupMode: Number(hw.group_mode) === 1 },
      mySubmission: myIdx >= 0 ? subs[myIdx] : null, submitterCount: subs.length,
      selfReview: reviewShape(self), peerTarget, peerReview: reviewShape(peer),
      received: received.map((r) => ({ ...reviewShape(r), reviewerName: (subs.find((s) => s.userId === Number(r.reviewer_id)) || {}).name || (Number(r.reviewer_id) === uid ? '我' : '同学') })),
    });
  });
  app.post('/api/student/homeworks/:id/reviews', auth('student'), async (req, res) => {
    const acc = await hwWithAccess(req.params.id, req.user);
    if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
    const hw = acc.hw; const uid = Number(req.user.uid); const rubric = parseRubric(hw);
    const mode = req.body?.mode === 'self' ? 'self' : 'peer';
    const targetId = mode === 'self' ? uid : Number(req.body?.targetUserId || 0);
    const subs = await hwSubmitters(hw.id);
    if (mode === 'self' && !subs.some((s) => s.userId === uid)) return res.status(400).json({ error: '提交作业后才能自评' });
    if (mode === 'peer') {
      const myIdx = subs.findIndex((s) => s.userId === uid);
      if (subs.length < 2 || myIdx < 0) return res.status(400).json({ error: '当前没有可互评的同学作业' });
      const expected = subs[(myIdx - 1 + subs.length) % subs.length];
      if (!expected || expected.userId !== targetId || targetId === uid) return res.status(403).json({ error: '只能评价系统分配给你的互评对象' });
    }
    const { total, scores } = scoreRubric(rubric.criteria, req.body?.scores);
    if (total == null) return res.status(400).json({ error: '请至少为一项评分标准打分' });
    const comment = String(req.body?.comment || '').trim().slice(0, 800);
    await q(
      `INSERT INTO integration_homework_review (homework_id, target_user_id, reviewer_id, mode, scores_json, comment, total_score)
       VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE scores_json=VALUES(scores_json), comment=VALUES(comment), total_score=VALUES(total_score), submitted_at=NOW()`,
      [hw.id, targetId, uid, mode, JSON.stringify(scores), comment, total]);
    await addEvent({ userId: uid, role: 'student', classId: hw.class_id, eventType: 'homework_review', payload: { homeworkId: Number(hw.id), mode, targetUserId: targetId, totalScore: total } });
    res.json({ ok: true, totalScore: total, scores });
  });

  app.get('/api/teacher/homeworks/:id/reviews', auth('teacher'), async (req, res) => {
    const acc = await hwWithAccess(req.params.id, req.user);
    if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
    const hw = acc.hw; const rubric = parseRubric(hw);
    const subs = await hwSubmitters(hw.id);
    const reviews = await q('SELECT * FROM integration_homework_review WHERE homework_id=? ORDER BY id DESC', [hw.id]);
    const out = subs.map((s) => {
      const rs = reviews.filter((r) => Number(r.target_user_id) === s.userId).map((r) => ({ ...reviewShape(r), reviewerName: (subs.find((x) => x.userId === Number(r.reviewer_id)) || {}).name || '学员' }));
      const peer = rs.filter((r) => r.mode === 'peer').map((r) => r.totalScore).filter((x) => x != null);
      const self = rs.filter((r) => r.mode === 'self').map((r) => r.totalScore).filter((x) => x != null);
      return { ...s, reviews: rs, peerAvg: peer.length ? Math.round(peer.reduce((a, b) => a + b, 0) / peer.length) : null, selfAvg: self.length ? Math.round(self.reduce((a, b) => a + b, 0) / self.length) : null };
    });
    res.json({ homework: { id: Number(hw.id), title: hw.title, criteria: rubric.criteria, rubricText: rubric.text, groupMode: Number(hw.group_mode) === 1 }, submissions: out });
  });

  app.get('/api/teacher/homeworks/:id/extension', auth('teacher'), async (req, res) => {
    const acc = await hwWithAccess(req.params.id, req.user);
    if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
    const rows = await q('SELECT e.*, u.name FROM integration_homework_extension e LEFT JOIN users u ON u.id=e.user_id WHERE e.homework_id=? ORDER BY e.user_id', [acc.hw.id]);
    res.json({ extensions: rows.map((r) => ({ userId: Number(r.user_id), name: r.name || '学员', deadline: r.deadline, reason: r.reason || '' })) });
  });
  app.post('/api/teacher/homeworks/:id/extensions', auth('teacher'), async (req, res) => {
    const acc = await hwWithAccess(req.params.id, req.user);
    if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
    const userId = Number(req.body?.userId || 0);
    const member = await q1('SELECT 1 AS x FROM integration_class_member WHERE class_id=? AND user_id=?', [acc.hw.class_id, userId]);
    if (!member) return res.status(400).json({ error: '该学员不在班级中' });
    const raw = String(req.body?.deadline || '').trim();
    const d = new Date(raw.replace(' ', 'T'));
    if (!raw || !Number.isFinite(d.getTime())) return res.status(400).json({ error: '请填写有效的延期截止时间' });
    const reason = cleanName(req.body?.reason, 160);
    const pad = (n) => String(n).padStart(2, '0');
    const local = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
    await q('INSERT INTO integration_homework_extension (homework_id, user_id, deadline, reason) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE deadline=VALUES(deadline), reason=VALUES(reason)', [acc.hw.id, userId, local, reason]);
    await audit(req.user, 'homework_extension', 'homework', acc.hw.id, { userId, deadline: local });
    res.json({ ok: true });
  });
  app.delete('/api/teacher/homeworks/:id/extensions/:uid', auth('teacher'), async (req, res) => {
    const acc = await hwWithAccess(req.params.id, req.user);
    if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
    await q('DELETE FROM integration_homework_extension WHERE homework_id=? AND user_id=?', [acc.hw.id, Number(req.params.uid)]);
    res.json({ ok: true });
  });

  // ======================= 9. 签到增强（拍照 / 动态二维码 / 改状态 / 汇总） =======================
  const photoMw = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } }).single('photo');
  app.get('/api/teacher/signins/:id/qr', auth('teacher'), async (req, res) => {
    const s = await q1('SELECT * FROM integration_signin WHERE id=?', [Number(req.params.id)]);
    if (!s) return res.status(404).json({ error: '签到不存在' });
    const own = await classOwnedBy(s.class_id, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const dynamic = Number(s.qr_dynamic) === 1;
    const token = dynamic ? signinQrToken(s.id) : '';
    const sliceRemain = 10 - (Math.floor(Date.now() / 1000) % 10);
    const url = dynamic ? `${signinUrl(s.code)}&qrToken=${token}` : signinUrl(s.code);
    let qrDataUrl = null;
    try { const QRCode = require('qrcode'); qrDataUrl = await QRCode.toDataURL(url, { margin: 1, width: 320 }); } catch { /* */ }
    res.json({ qrDataUrl, url, dynamic, token, refreshInSec: dynamic ? sliceRemain : 0 });
  });

  app.post('/api/student/signins/:id/photo-checkin', auth('student'), (req, res, next) => {
    if (!req.is('multipart/form-data')) return res.status(400).json({ error: '请选择拍照签到的照片' });
    photoMw(req, res, (e) => { if (e) return res.status(400).json({ error: e.code === 'LIMIT_FILE_SIZE' ? '照片不能超过 8MB' : `照片上传失败：${e.message}` }); next(); });
  }, async (req, res) => {
    const uid = Number(req.user.uid); const signinId = Number(req.params.id);
    const raw = await q1('SELECT s.*, c.name AS class_name FROM integration_signin s JOIN integration_class c ON c.id=s.class_id WHERE s.id=?', [signinId]);
    if (!raw) return res.status(404).json({ error: '签到不存在' });
    const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [raw.class_id, uid]);
    if (!member) return res.status(403).json({ error: '你不在该班级中' });
    if (raw.status !== 'open' || (dbMs(raw.expires_at) ?? 0) <= nowMs()) return res.status(409).json({ error: '签到已结束或已过期' });
    if ((raw.mode || 'code') !== 'photo') return res.status(400).json({ error: '该签到不是拍照签到' });
    const existed = await q1('SELECT signed_at FROM integration_signin_record WHERE signin_id=? AND user_id=?', [signinId, uid]);
    if (existed) return res.json({ ok: true, signinId, already: true, method: 'photo' });
    if (!req.file) return res.status(400).json({ error: '请拍照或选择一张照片提交' });
    if (!/^image\/(jpeg|png|webp|jpg)$/i.test(req.file.mimetype || '') && !/\.(jpe?g|png|webp)$/i.test(req.file.originalname || '')) return res.status(400).json({ error: '照片格式仅支持 JPG/PNG/WebP' });
    const scan = await scanAttachment(req.file.buffer, req.file.originalname || 'photo.jpg');
    if (!scan.ok) return res.status(400).json({ error: scan.reason || '照片未通过安全扫描' });
    const ext = path.extname(req.file.originalname || '').toLowerCase() || '.jpg';
    const saved = await saveV12File('signin', ext, req.file.buffer, req.file.mimetype || 'image/jpeg');
    const storedName = saved.driver === 's3' ? saved.key : saved.storageName;
    await q("INSERT INTO integration_signin_record (signin_id, user_id, method, status, photo_driver, photo_key, source) VALUES (?,?,?,?,?,?,?)", [signinId, uid, 'photo', 'on_time', saved.driver, storedName, 'photo']);
    await addEvent({ userId: uid, role: 'student', classId: raw.class_id, eventType: 'sign_in', payload: { signinId, title: raw.title, method: 'photo' } });
    res.json({ ok: true, signinId, title: raw.title, className: raw.class_name, already: false, method: 'photo' });
  });

  app.get('/api/teacher/signins/:id/records/:uid/photo', auth('teacher'), async (req, res) => {
    const s = await q1('SELECT * FROM integration_signin WHERE id=?', [Number(req.params.id)]);
    if (!s) return res.status(404).end();
    const own = await classOwnedBy(s.class_id, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const rec = await q1('SELECT * FROM integration_signin_record WHERE signin_id=? AND user_id=?', [s.id, Number(req.params.uid)]);
    if (!rec || rec.photo_driver == null || !rec.photo_key) return res.status(404).json({ error: '该学员没有拍照签到记录' });
    const ok = await streamV12File(req, res, { sub: 'signin', driver: rec.photo_driver, key: rec.photo_driver === 's3' ? rec.photo_key : null, storageName: rec.photo_key, name: `signin-${s.id}-${req.params.uid}.jpg`, type: 'image/jpeg', inline: true });
    if (!ok && !res.headersSent) res.status(404).end();
  });

  async function signinSummary(s, req) {
    const members = await q('SELECT u.id, u.name, u.email FROM integration_class_member m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND u.deleted=0 ORDER BY u.id', [s.class_id]);
    const recs = await q('SELECT * FROM integration_signin_record WHERE signin_id=?', [s.id]);
    const rmap = new Map(recs.map((r) => [Number(r.user_id), r]));
    const records = members.map((m) => {
      const r = rmap.get(Number(m.id));
      return { userId: Number(m.id), name: m.name, email: m.email, status: r ? (r.status || 'on_time') : 'absent', signed: !!r, signedAt: r ? r.signed_at : null, method: r ? (r.method || 'manual') : '', remark: r ? (r.remark || '') : '', distanceM: r && r.distance_m != null ? Number(r.distance_m) : null, source: r ? (r.source || 'self') : '', hasPhoto: !!(r && r.photo_driver && r.photo_key), photoUrl: r && r.photo_driver && r.photo_key ? `/api/teacher/signins/${s.id}/records/${m.id}/photo?_=${Date.now()}` : null };
    });
    const stats = { total: records.length, onTime: records.filter((r) => r.status === 'on_time').length, late: records.filter((r) => r.status === 'late').length, leave: records.filter((r) => r.status === 'leave').length, early: records.filter((r) => r.status === 'early').length, absent: records.filter((r) => r.status === 'absent').length, signed: records.filter((r) => r.signed).length };
    return { records, stats };
  }
  app.get('/api/teacher/signins/:id/summary', auth('teacher'), async (req, res) => {
    const s = await q1('SELECT * FROM integration_signin WHERE id=?', [Number(req.params.id)]);
    if (!s) return res.status(404).json({ error: '签到不存在' });
    const own = await classOwnedBy(s.class_id, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const sum = await signinSummary(s, req);
    const fmt = String(req.query.format || '');
    if (fmt === 'csv') {
      const rows = [['姓名', '邮箱', '状态', '签到时间', '方式', '备注', '是否拍照']];
      const label = { on_time: '正常', late: '迟到', leave: '请假', early: '早退', absent: '缺勤' };
      for (const r of sum.records) rows.push([r.name, r.email, label[r.status] || r.status, r.signedAt ? new Date(r.signedAt).toLocaleString('zh-CN', { hour12: false }) : '', r.method || '', r.remark || '', r.hasPhoto ? '是' : '否']);
      return sendCsvDownload(res, `signin-${s.id}-summary.csv`, `${s.title}-考勤汇总.csv`, rows);
    }
    res.json({ signin: { id: Number(s.id), classId: Number(s.class_id), title: s.title, code: s.code, mode: s.mode, qrDynamic: Number(s.qr_dynamic) === 1, status: s.status, createdAt: s.created_at, expiresAt: s.expires_at, active: s.status === 'open' && (dbMs(s.expires_at) ?? 0) > nowMs() }, ...sum });
  });
  const SIGNIN_STATUSES = ['on_time', 'late', 'leave', 'early', 'absent'];
  app.patch('/api/teacher/signins/:id/records/:uid', auth('teacher'), async (req, res) => {
    const s = await q1('SELECT * FROM integration_signin WHERE id=?', [Number(req.params.id)]);
    if (!s) return res.status(404).json({ error: '签到不存在' });
    const own = await classOwnedBy(s.class_id, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const uid = Number(req.params.uid);
    const status = String(req.body?.status || '');
    if (!SIGNIN_STATUSES.includes(status)) return res.status(400).json({ error: '考勤状态不合法' });
    const remark = cleanName(req.body?.remark, 160);
    if (status === 'absent') await q('DELETE FROM integration_signin_record WHERE signin_id=? AND user_id=?', [s.id, uid]);
    else await q("INSERT INTO integration_signin_record (signin_id, user_id, method, status, remark, source) VALUES (?,?,?,?,?,'teacher') ON DUPLICATE KEY UPDATE status=VALUES(status), remark=VALUES(remark), source='teacher'", [s.id, uid, 'manual', status, remark]);
    await audit(req.user, 'signin_record_update', 'signin', s.id, { userId: uid, status, remark });
    res.json({ ok: true });
  });

  // ======================= 10. 互动直播 =======================
  async function liveAccess(roomId, user) {
    const room = await q1('SELECT * FROM integration_live_room WHERE id=?', [Number(roomId)]);
    if (!room) return { status: 404, msg: '直播不存在' };
    if (user.role === 'teacher') { const own = await classOwnedBy(room.class_id, user.uid); return own.ok ? { ok: true, room, isOwner: true } : { status: own.status, msg: own.msg }; }
    const m = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [room.class_id, user.uid]);
    return m ? { ok: true, room, isOwner: false } : { status: 403, msg: '你不在该班级中' };
  }
  const liveMsgShape = (r) => ({ id: Number(r.id), userId: Number(r.user_id), role: r.user_role, name: r.user_role === 'teacher' ? displayTeacher(r.user_name) : (r.user_name || '学员'), content: r.content, createdAt: r.created_at });
  app.get('/api/live/:id/messages', auth(), async (req, res) => {
    const acc = await liveAccess(req.params.id, req.user);
    if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
    const after = Number(req.query.after || 0);
    let rows;
    if (after > 0) rows = await q('SELECT * FROM integration_live_message WHERE room_id=? AND id > ? ORDER BY id ASC LIMIT 100', [acc.room.id, after]);
    else { rows = await q('SELECT * FROM integration_live_message WHERE room_id=? ORDER BY id DESC LIMIT 60', [acc.room.id]); rows.reverse(); }
    const online = Number((await q1('SELECT COUNT(*) AS n FROM integration_live_attendance WHERE room_id=? AND last_seen_at > DATE_SUB(NOW(), INTERVAL 45 SECOND)', [acc.room.id]))?.n || 0);
    res.json({ messages: rows.map(liveMsgShape), online, status: acc.room.status });
  });
  app.post('/api/live/:id/messages', auth(), async (req, res) => {
    const acc = await liveAccess(req.params.id, req.user);
    if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
    const content = String(req.body?.content || '').trim().slice(0, 300);
    if (!content) return res.status(400).json({ error: '消息不能为空' });
    const r = await q('INSERT INTO integration_live_message (room_id, user_id, user_role, user_name, content) VALUES (?,?,?,?,?)', [acc.room.id, req.user.uid, req.user.role, cleanName(req.user.name || (req.user.role === 'teacher' ? '老师' : '学员'), 40), content]);
    const row = await q1('SELECT * FROM integration_live_message WHERE id=?', [r.insertId]);
    res.json({ ok: true, message: liveMsgShape(row) });
  });
  app.post('/api/live/:id/heartbeat', auth(), async (req, res) => {
    const acc = await liveAccess(req.params.id, req.user);
    if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
    const seconds = Math.max(0, Math.min(60, Math.round(Number(req.body?.seconds || 15))));
    await q('INSERT INTO integration_live_attendance (room_id, user_id, user_role, seconds) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE seconds=seconds+VALUES(seconds), last_seen_at=NOW(), user_role=VALUES(user_role)', [acc.room.id, req.user.uid, req.user.role, seconds]);
    const online = Number((await q1('SELECT COUNT(*) AS n FROM integration_live_attendance WHERE room_id=? AND last_seen_at > DATE_SUB(NOW(), INTERVAL 45 SECOND)', [acc.room.id]))?.n || 0);
    const mine = await q1('SELECT seconds FROM integration_live_attendance WHERE room_id=? AND user_id=?', [acc.room.id, req.user.uid]);
    res.json({ ok: true, online, mySeconds: Number(mine?.seconds || 0), status: acc.room.status });
  });
  app.post('/api/teacher/live/:id/questions', auth('teacher'), async (req, res) => {
    const acc = await liveAccess(req.params.id, req.user);
    if (!acc.ok || !acc.isOwner) return res.status(acc.ok ? 403 : acc.status).json({ error: acc.msg || '只有授课教师可以出题' });
    const question = cleanName(req.body?.question, 200);
    const options = (Array.isArray(req.body?.options) ? req.body.options : []).map((x) => cleanName(x, 100)).filter(Boolean).slice(0, 4);
    const answerIdx = Number(req.body?.answerIdx);
    if (!question || options.length < 2) return res.status(400).json({ error: '请输入题目和至少 2 个选项' });
    if (!Number.isInteger(answerIdx) || answerIdx < 0 || answerIdx >= options.length) return res.status(400).json({ error: '请选择正确选项' });
    await q("UPDATE integration_live_question SET status='closed' WHERE room_id=? AND status='open'", [acc.room.id]);
    const r = await q('INSERT INTO integration_live_question (room_id, teacher_id, question, options_json, answer_idx) VALUES (?,?,?,?,?)', [acc.room.id, req.user.uid, question, JSON.stringify(options), answerIdx]);
    res.json({ ok: true, question: { id: Number(r.insertId), question, options, answerIdx, status: 'open' } });
  });
  async function liveQuestionOut(qRow, user, roomId) {
    const counts = await q('SELECT option_idx, COUNT(*) AS n FROM integration_live_answer WHERE question_id=? GROUP BY option_idx', [qRow.id]);
    const arr = (safeJson(qRow.options_json, []) || []).map(() => 0);
    for (const c of counts) { const i = Number(c.option_idx); if (i >= 0 && i < arr.length) arr[i] = Number(c.n || 0); }
    const mine = user.role === 'student' ? await q1('SELECT option_idx FROM integration_live_answer WHERE question_id=? AND user_id=?', [qRow.id, user.uid]) : null;
    const isOwner = user.role === 'teacher';
    const reveal = isOwner || qRow.status === 'closed' || !!mine;
    return { id: Number(qRow.id), roomId: Number(roomId), question: qRow.question, options: safeJson(qRow.options_json, []), counts: arr, total: arr.reduce((a, b) => a + b, 0), status: qRow.status, myAnswer: mine ? Number(mine.option_idx) : null, answerIdx: reveal ? Number(qRow.answer_idx) : null, createdAt: qRow.created_at };
  }
  app.get('/api/live/:id/questions', auth(), async (req, res) => {
    const acc = await liveAccess(req.params.id, req.user);
    if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
    const rows = await q('SELECT * FROM integration_live_question WHERE room_id=? ORDER BY id DESC LIMIT 10', [acc.room.id]);
    const out = []; for (const r of rows) out.push(await liveQuestionOut(r, req.user, acc.room.id));
    res.json({ questions: out, isOwner: !!acc.isOwner });
  });
  app.post('/api/live/:id/questions/:qid/answer', auth('student'), async (req, res) => {
    const acc = await liveAccess(req.params.id, req.user);
    if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
    const qr = await q1('SELECT * FROM integration_live_question WHERE id=? AND room_id=?', [Number(req.params.qid), acc.room.id]);
    if (!qr) return res.status(404).json({ error: '题目不存在' });
    if (qr.status !== 'open') return res.status(409).json({ error: '该题已关闭作答' });
    const options = safeJson(qr.options_json, []) || [];
    const idx = Number(req.body?.optionIdx);
    if (!Number.isInteger(idx) || idx < 0 || idx >= options.length) return res.status(400).json({ error: '选项不合法' });
    await q('INSERT IGNORE INTO integration_live_answer (question_id, user_id, option_idx) VALUES (?,?,?)', [qr.id, req.user.uid, idx]);
    res.json({ ok: true, question: await liveQuestionOut(qr, req.user, acc.room.id) });
  });
  app.post('/api/teacher/live/:id/questions/:qid/close', auth('teacher'), async (req, res) => {
    const acc = await liveAccess(req.params.id, req.user);
    if (!acc.ok || !acc.isOwner) return res.status(acc.ok ? 403 : acc.status).json({ error: acc.msg || '只有授课教师可以操作' });
    await q("UPDATE integration_live_question SET status='closed' WHERE id=? AND room_id=?", [Number(req.params.qid), acc.room.id]);
    res.json({ ok: true });
  });
  app.get('/api/teacher/live/:id/attendance', auth('teacher'), async (req, res) => {
    const acc = await liveAccess(req.params.id, req.user);
    if (!acc.ok) return res.status(acc.status).json({ error: acc.msg });
    const rows = await q(
      `SELECT a.user_id, a.user_role, a.first_seen_at, a.last_seen_at, a.seconds, u.name AS student_name, au.name AS teacher_name
         FROM integration_live_attendance a
         LEFT JOIN users u ON a.user_role='student' AND u.id=a.user_id
         LEFT JOIN admin_users au ON a.user_role='teacher' AND au.id=a.user_id
        WHERE a.room_id=? ORDER BY a.seconds DESC`, [acc.room.id]);
    const list = rows.map((r) => ({ userId: Number(r.user_id), role: r.user_role, name: r.user_role === 'teacher' ? displayTeacher(r.teacher_name) : (r.student_name || '学员'), seconds: Number(r.seconds || 0), minutes: Math.round(Number(r.seconds || 0) / 60), firstSeenAt: r.first_seen_at, lastSeenAt: r.last_seen_at }));
    if (String(req.query.format || '') === 'csv') {
      const csv = [['姓名', '身份', '观看时长(分钟)', '首次进入', '最后在线'], ...list.map((x) => [x.name, x.role === 'teacher' ? '教师' : '学员', x.minutes, new Date(x.firstSeenAt).toLocaleString('zh-CN', { hour12: false }), new Date(x.lastSeenAt).toLocaleString('zh-CN', { hour12: false })])];
      return sendCsvDownload(res, `live-${acc.room.id}-attendance.csv`, `${acc.room.title}-观看记录.csv`, csv);
    }
    res.json({ room: { id: Number(acc.room.id), title: acc.room.title }, attendance: list, totalMinutes: Math.round(list.reduce((n, x) => n + x.seconds, 0) / 60) });
  });

  // ======================= 11. 私信与通知 =======================
  app.get('/api/messages/contacts', auth(), async (req, res) => {
    const me = req.user;
    const unreadRows = await q('SELECT from_role, from_id, COUNT(*) AS n FROM integration_direct_message WHERE to_role=? AND to_id=? AND read_at IS NULL GROUP BY from_role, from_id', [me.role, me.uid]);
    const umap = new Map(unreadRows.map((u) => [`${u.from_role}:${u.from_id}`, Number(u.n || 0)]));
    let contacts = [];
    if (me.role === 'student') {
      const rows = await q(`SELECT DISTINCT c.teacher_id AS id, au.name FROM integration_class_member m JOIN integration_class c ON c.id=m.class_id JOIN admin_users au ON au.id=c.teacher_id WHERE m.user_id=?`, [me.uid]);
      contacts = rows.map((r) => ({ role: 'teacher', id: Number(r.id), name: displayTeacher(r.name), subtitle: '任课教师', unread: umap.get(`teacher:${r.id}`) || 0 }));
    } else {
      const rows = await q(`SELECT DISTINCT u.id, u.name FROM integration_class c JOIN integration_class_member m ON m.class_id=c.id JOIN users u ON u.id=m.user_id WHERE c.teacher_id=? AND u.deleted=0 ORDER BY u.id`, [me.uid]);
      contacts = rows.map((r) => ({ role: 'student', id: Number(r.id), name: r.name || '学员', subtitle: '班级学员', unread: umap.get(`student:${r.id}`) || 0 }));
    }
    res.json({ contacts, totalUnread: contacts.reduce((n, c) => n + c.unread, 0) });
  });
  app.get('/api/messages/unread-count', auth(), async (req, res) => {
    const n = Number((await q1('SELECT COUNT(*) AS n FROM integration_direct_message WHERE to_role=? AND to_id=? AND read_at IS NULL', [req.user.role, req.user.uid]))?.n || 0);
    res.json({ unread: n });
  });
  app.get('/api/messages/thread', auth(), async (req, res) => {
    const otherRole = String(req.query.role || '') === 'teacher' ? 'teacher' : 'student';
    const otherId = Number(req.query.id || 0);
    if (!otherId) return res.status(400).json({ error: '缺少联系人' });
    const me = req.user;
    const rows = await q(
      `SELECT * FROM (SELECT * FROM integration_direct_message
        WHERE (from_role=? AND from_id=? AND to_role=? AND to_id=?) OR (from_role=? AND from_id=? AND to_role=? AND to_id=?)
        ORDER BY id DESC LIMIT 200) t ORDER BY id ASC`,
      [me.role, me.uid, otherRole, otherId, otherRole, otherId, me.role, me.uid]);
    await q('UPDATE integration_direct_message SET read_at=NOW(3) WHERE from_role=? AND from_id=? AND to_role=? AND to_id=? AND read_at IS NULL', [otherRole, otherId, me.role, me.uid]);
    let other = null;
    if (otherRole === 'teacher') { const t = await q1('SELECT id, name FROM admin_users WHERE id=?', [otherId]); other = t ? { id: Number(t.id), name: displayTeacher(t.name), role: 'teacher' } : null; }
    else { const u = await q1('SELECT id, name FROM users WHERE id=? AND deleted=0', [otherId]); other = u ? { id: Number(u.id), name: u.name || '学员', role: 'student' } : null; }
    res.json({ other, messages: rows.map((m) => ({ id: Number(m.id), fromMe: m.from_role === me.role && Number(m.from_id) === Number(me.uid), fromRole: m.from_role, content: m.content || '', createdAt: m.created_at, read: !!m.read_at, attachment: m.attachment_name ? { name: m.attachment_name, size: Number(m.attachment_size || 0), mime: m.attachment_mime || '', url: `/api/messages/attachments/${m.id}` } : null })) });
  });
  const dmMw = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } }).single('file');
  app.post('/api/messages/send', auth(), (req, res, next) => {
    if (req.is('multipart/form-data')) return dmMw(req, res, (e) => { if (e) return res.status(400).json({ error: e.code === 'LIMIT_FILE_SIZE' ? '附件不能超过 10MB' : `上传失败：${e.message}` }); next(); });
    next();
  }, async (req, res) => {
    const me = req.user;
    const toRole = String(req.body?.toRole || '') === 'teacher' ? 'teacher' : 'student';
    const toId = Number(req.body?.toId || 0);
    if (!toId) return res.status(400).json({ error: '缺收信人' });
    const target = toRole === 'teacher' ? await q1('SELECT id FROM admin_users WHERE id=?', [toId]) : await q1('SELECT id FROM users WHERE id=? AND deleted=0', [toId]);
    if (!target) return res.status(404).json({ error: '收信人不存在' });
    const content = String(req.body?.content || '').trim().slice(0, 1500);
    let att = null;
    if (req.file) {
      if (req.file.size > 10 * 1024 * 1024) return res.status(400).json({ error: '附件不能超过 10MB' });
      const scan = await scanAttachment(req.file.buffer, req.file.originalname || 'file');
      if (!scan.ok) return res.status(400).json({ error: scan.reason || '附件未通过安全扫描' });
      const ext = path.extname(req.file.originalname || '').slice(0, 12).toLowerCase() || '.bin';
      const saved = await saveV12File('chat', ext, req.file.buffer, req.file.mimetype || 'application/octet-stream');
      att = { name: path.basename(req.file.originalname || `file${ext}`).slice(0, 180), mime: req.file.mimetype || 'application/octet-stream', size: req.file.size, driver: saved.driver, key: saved.driver === 's3' ? saved.key : saved.storageName, storageName: saved.storageName };
    }
    if (!content && !att) return res.status(400).json({ error: '请输入消息内容或上传附件' });
    const r = await q(
      `INSERT INTO integration_direct_message (from_role, from_id, to_role, to_id, content, attachment_name, attachment_mime, attachment_size, attachment_driver, attachment_key, attachment_storage_name)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [me.role, me.uid, toRole, toId, content, att?.name || null, att?.mime || null, att?.size || null, att?.driver || null, att?.key || null, att?.storageName || null]);
    if (toRole === 'student') {
      try { await sendPushToUsers([toId], { title: `新私信 · ${displayTeacher(me.name) || '学习不通'}`, body: (content || att?.name || '[附件]').slice(0, 70), url: `#/messages?role=${me.role}&id=${me.uid}`, tag: `dm-${r.insertId}` }, { q }); } catch { /* */ }
    }
    if (emailEnabled(toId)) {
      (async () => {
        try {
          const targetUser = toRole === 'teacher' ? await q1('SELECT email FROM admin_users WHERE id=?', [toId]) : await q1('SELECT email FROM users WHERE id=? AND deleted=0', [toId]);
          if (!targetUser || !targetUser.email) return;
          const prefRow = await q1('SELECT email_enabled FROM integration_notification_pref WHERE user_id=?', [toId]);
          if (!prefRow || !Number(prefRow.email_enabled)) return;
          const sent = await sendMail({ to: targetUser.email, subject: `学习不通 · ${displayTeacher(me.name) || '新'}给你发来私信`, text: `${displayTeacher(me.name) || '对方'}：${content || '[附件] ' + (att?.name || '')}\n\n登录学习不通查看并回复：${PUBLIC_HUB_URL}/#/messages?role=${me.role}&id=${me.uid}`, throttleMs: 60000, key: `dm-${me.role}-${me.uid}-${toId}` });
          if (sent && sent.ok) await q('INSERT IGNORE INTO integration_notification_pref (user_id, email_enabled) VALUES (?, 1) ON DUPLICATE KEY UPDATE updated_at=NOW()', [toId]);
        } catch { /* */ }
      })();
    }
    res.json({ ok: true, id: Number(r.insertId) });
  });
  app.get('/api/messages/attachments/:id', auth(), async (req, res) => {
    const m = await q1('SELECT * FROM integration_direct_message WHERE id=?', [Number(req.params.id)]);
    if (!m || !m.attachment_name) return res.status(404).json({ error: '附件不存在' });
    const me = req.user;
    const mine = (m.from_role === me.role && Number(m.from_id) === Number(me.uid)) || (m.to_role === me.role && Number(m.to_id) === Number(me.uid));
    if (!mine) return res.status(403).json({ error: '没有权限下载该附件' });
    const ok = await streamV12File(req, res, { sub: 'chat', driver: m.attachment_driver || 'local', key: m.attachment_driver === 's3' ? m.attachment_key : null, storageName: m.attachment_storage_name || m.attachment_key, name: m.attachment_name, type: m.attachment_mime || 'application/octet-stream', inline: false });
    if (!ok && !res.headersSent) res.status(404).end();
  });

  // ---- 邮件通知偏好（站内私信邮件提醒） ----
  app.get('/api/settings/email-pref', auth(), async (req, res) => {
    const row = await q1('SELECT email_enabled FROM integration_notification_pref WHERE user_id=?', [req.user.uid]);
    res.json({ emailEnabled: !!(row && Number(row.email_enabled)), emailConfigured: !!mailConfig().configured });
  });
  app.post('/api/settings/email-pref', auth(), async (req, res) => {
    const enabled = req.body?.enabled ? 1 : 0;
    if (enabled && !mailConfig().configured) return res.status(400).json({ error: '服务器尚未配置发信邮箱（SMTP），暂时无法开启邮件提醒' });
    await q('INSERT INTO integration_notification_pref (user_id, email_enabled) VALUES (?,?) ON DUPLICATE KEY UPDATE email_enabled=VALUES(email_enabled)', [req.user.uid, enabled]);
    res.json({ ok: true, emailEnabled: !!enabled });
  });

  // ======================= 12. AI 扩展：OCR / 用量统计 =======================
  const ocrMw = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } }).single('image');
  app.post('/api/assistant/ocr', auth(), (req, res, next) => {
    if (!req.is('multipart/form-data')) return res.status(400).json({ error: '请上传图片' });
    ocrMw(req, res, (e) => { if (e) return res.status(400).json({ error: e.code === 'LIMIT_FILE_SIZE' ? '图片不能超过 8MB' : `上传失败：${e.message}` }); next(); });
  }, async (req, res) => {
    if (!req.file) return res.status(400).json({ error: '请选择图片' });
    if (!/^image\//.test(req.file.mimetype || '')) return res.status(400).json({ error: '仅支持图片文件' });
    const scan = await scanAttachment(req.file.buffer, req.file.originalname || 'ocr.png');
    if (!scan.ok) return res.status(400).json({ error: scan.reason || '图片未通过安全扫描' });
    const out = await recognizeImage(req.file.buffer);
    res.status(out.ok ? 200 : 400).json(out);
  });
  app.get('/api/assistant/usage', auth(), async (req, res) => {
    const mine = await q("SELECT COUNT(*) AS calls, COALESCE(SUM(est_tokens),0) AS tokens, COALESCE(SUM(est_cost_usd),0) AS cost, COALESCE(SUM(prompt_chars),0) AS prompt_chars, COALESCE(SUM(completion_chars),0) AS completion_chars, COALESCE(AVG(latency_ms),0) AS avg_latency FROM integration_ai_usage WHERE user_id=? AND user_role=?", [req.user.uid, req.user.role]);
    const m = mine[0] || {};
    const recent = await q('SELECT model, est_tokens, est_cost_usd, latency_ms, created_at FROM integration_ai_usage WHERE user_id=? AND user_role=? ORDER BY id DESC LIMIT 20', [req.user.uid, req.user.role]);
    const out = { mine: { calls: Number(m.calls || 0), tokens: Number(m.tokens || 0), costUsd: Number(Number(m.cost || 0).toFixed(6)), promptChars: Number(m.prompt_chars || 0), completionChars: Number(m.completion_chars || 0), avgLatencyMs: Math.round(Number(m.avg_latency || 0)) }, recent: recent.map((r) => ({ model: r.model, tokens: Number(r.est_tokens || 0), costUsd: Number(Number(r.est_cost_usd || 0).toFixed(6)), latencyMs: Number(r.latency_ms || 0), createdAt: r.created_at })), costNote: '按字符数估算 tokens 与成本，仅供参考，以模型厂商账单为准' };
    if (isAdmin(req.user)) {
      const all = await q('SELECT user_role, COUNT(*) AS calls, COALESCE(SUM(est_tokens),0) AS tokens, COALESCE(SUM(est_cost_usd),0) AS cost FROM integration_ai_usage GROUP BY user_role');
      out.platform = all.map((r) => ({ role: r.user_role, calls: Number(r.calls || 0), tokens: Number(r.tokens || 0), costUsd: Number(Number(r.cost || 0).toFixed(6)) }));
    }
    res.json(out);
  });
}

module.exports = { registerV12Routes };
