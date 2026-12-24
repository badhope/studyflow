#!/usr/bin/env node
/**
 * integration-hub —— 学习通对标平台 · 自研薄层服务
 *
 * 定位：把 PlayEdu（课程/视频/进度）与 SurveyKing（考试/题库）粘成一个「学习通」。
 * 本轮落地：统一登录（复用 PlayEdu 学员/管理员账号）、班级与选课、任务点（视频课时/整课完成）、
 *          课堂数字签到、随机选人、学情事件表 learn_event。
 *
 * 本轮落地（v0.0.5）：作业（提交 / 批改 / 任务点）、课堂投票（实时结果）、主题讨论（发帖 / 回复）。
 * v0.0.4：二维码签到、随堂测验（自动判分 + 测验及格任务点）、学情预警与综合成绩。
 *
 * 独立运行：node src/index.js
 * 环境变量：PORT(9705) DB_HOST DB_PORT DB_USER DB_PASS DB_NAME(playedu) PLAYEDU_API SESSION_SECRET PUBLIC_HUB_URL
 */
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const express = require('express');
const mysql = require('mysql2/promise');
const QRCode = require('qrcode');

const PORT = Number(process.env.PORT || 9705);
const DB_NAME = process.env.DB_NAME || 'playedu';
const PLAYEDU_API = (process.env.PLAYEDU_API || 'http://127.0.0.1:9898').replace(/\/$/, '');
const S3_PUBLIC_ENDPOINT = (process.env.S3_PUBLIC_ENDPOINT || 'http://127.0.0.1:9000').replace(/\/$/, '');
const S3_BUCKET = process.env.S3_BUCKET || 'playedu';
const SESSION_SECRET = process.env.SESSION_SECRET || 'xuexitong-hub-local-secret-change-me';
const PUBLIC_HUB_URL = (process.env.PUBLIC_HUB_URL || 'http://portal.study.localhost:8088').replace(/\/$/, '');
const LINKS = {
  pc: process.env.PLAYEDU_PC_URL || 'http://study.localhost:8088',
  admin: process.env.PLAYEDU_ADMIN_URL || 'http://admin.study.localhost:8088',
  h5: process.env.PLAYEDU_H5_URL || 'http://h5.study.localhost:8088',
  exam: process.env.EXAM_URL || 'http://exam.localhost:8088',
};

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASS || 'playeduxyz',
  database: DB_NAME,
  waitForConnections: true,
  connectionLimit: 8,
  dateStrings: true,
});

const q = async (sql, params = []) => (await pool.query(sql, params))[0];
const q1 = async (sql, params = []) => (await q(sql, params))[0] || null;

// ---------------------------------------------------------------------------
// 建表（与 PlayEdu 同库不同表，表名统一 integration_ / learn_event 前缀）
// ---------------------------------------------------------------------------
async function ensureSchema() {
  const tables = [
    `CREATE TABLE IF NOT EXISTS integration_class (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(80) NOT NULL,
      term VARCHAR(32) NOT NULL DEFAULT '',
      teacher_id INT NOT NULL,
      invite_code CHAR(6) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_invite_code (invite_code),
      KEY idx_teacher (teacher_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·班级'`,
    `CREATE TABLE IF NOT EXISTS integration_class_member (
      class_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      joined_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (class_id, user_id),
      KEY idx_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·班级成员'`,
    `CREATE TABLE IF NOT EXISTS integration_class_course (
      class_id INT UNSIGNED NOT NULL,
      course_id INT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (class_id, course_id),
      KEY idx_course (course_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·班级课程'`,
    `CREATE TABLE IF NOT EXISTS integration_task_point (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      course_id INT NOT NULL,
      source VARCHAR(32) NOT NULL DEFAULT 'playedu_hour' COMMENT 'playedu_hour / playedu_course',
      source_id INT NOT NULL,
      title VARCHAR(160) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_tp (class_id, course_id, source, source_id),
      KEY idx_class (class_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·任务点规则'`,
    `CREATE TABLE IF NOT EXISTS integration_signin (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      teacher_id INT NOT NULL,
      title VARCHAR(80) NOT NULL DEFAULT '课堂签到',
      code CHAR(6) NOT NULL,
      duration_min INT NOT NULL DEFAULT 5,
      status VARCHAR(16) NOT NULL DEFAULT 'open' COMMENT 'open / closed',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME NOT NULL,
      closed_at DATETIME NULL,
      KEY idx_class (class_id),
      KEY idx_code (code)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·课堂签到'`,
    `CREATE TABLE IF NOT EXISTS integration_signin_record (
      signin_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      signed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (signin_id, user_id),
      KEY idx_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·签到记录'`,
    `CREATE TABLE IF NOT EXISTS learn_event (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      tenant_id INT NOT NULL DEFAULT 1,
      class_id INT NULL,
      course_id INT NULL,
      user_id INT NOT NULL,
      actor_role VARCHAR(16) NOT NULL DEFAULT 'student',
      event_type VARCHAR(32) NOT NULL,
      payload JSON NULL,
      occurred_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_course_user_time (course_id, user_id, occurred_at),
      KEY idx_event_type_time (event_type, occurred_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·统一学情事件表'`,
    `CREATE TABLE IF NOT EXISTS integration_quiz (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      course_id INT NOT NULL DEFAULT 0,
      teacher_id INT NOT NULL,
      title VARCHAR(120) NOT NULL,
      pass_score INT NOT NULL DEFAULT 60,
      questions JSON NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'open' COMMENT 'open / closed',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_class (class_id),
      KEY idx_course (course_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·随堂测验'`,
    `CREATE TABLE IF NOT EXISTS integration_quiz_submission (
      quiz_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      answers JSON NOT NULL,
      score INT NOT NULL DEFAULT 0,
      correct_count INT NOT NULL DEFAULT 0,
      total_count INT NOT NULL DEFAULT 0,
      submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (quiz_id, user_id),
      KEY idx_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·随堂测验答卷'`,
    `CREATE TABLE IF NOT EXISTS integration_homework (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      course_id INT NOT NULL DEFAULT 0,
      teacher_id INT NOT NULL,
      title VARCHAR(120) NOT NULL,
      content TEXT NULL,
      deadline DATETIME NULL,
      pass_score INT NOT NULL DEFAULT 60,
      status VARCHAR(16) NOT NULL DEFAULT 'open' COMMENT 'open / closed',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_class (class_id),
      KEY idx_course (course_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·作业'`,
    `CREATE TABLE IF NOT EXISTS integration_homework_submission (
      homework_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      content TEXT NOT NULL,
      submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      score INT NULL,
      comment VARCHAR(500) NULL,
      graded_at DATETIME NULL,
      PRIMARY KEY (homework_id, user_id),
      KEY idx_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·作业提交与批改'`,
    `CREATE TABLE IF NOT EXISTS integration_poll (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      teacher_id INT NOT NULL,
      question VARCHAR(200) NOT NULL,
      options JSON NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'open' COMMENT 'open / closed',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_class (class_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·课堂投票'`,
    `CREATE TABLE IF NOT EXISTS integration_poll_vote (
      poll_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      option_index INT NOT NULL,
      voted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (poll_id, user_id),
      KEY idx_option (poll_id, option_index)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·投票记录'`,
    `CREATE TABLE IF NOT EXISTS integration_discussion (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      class_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      author_role VARCHAR(16) NOT NULL DEFAULT 'student' COMMENT 'teacher / student',
      title VARCHAR(160) NOT NULL,
      content TEXT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_class (class_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·主题讨论'`,
    `CREATE TABLE IF NOT EXISTS integration_discussion_reply (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      discussion_id INT UNSIGNED NOT NULL,
      user_id INT NOT NULL,
      author_role VARCHAR(16) NOT NULL DEFAULT 'student' COMMENT 'teacher / student',
      content TEXT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_discussion (discussion_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自研薄层·讨论回复'`,
  ];
  for (const sql of tables) await pool.query(sql);
}

async function addEvent({ userId, role = 'student', classId = null, courseId = null, eventType, payload = null }) {
  try {
    await q(
      'INSERT INTO learn_event (class_id, course_id, user_id, actor_role, event_type, payload) VALUES (?,?,?,?,?,?)',
      [classId, courseId, userId, role, eventType, payload ? JSON.stringify(payload) : null]
    );
  } catch (e) {
    console.warn('[hub] addEvent failed:', e.message);
  }
}

// ---------------------------------------------------------------------------
// 会话（HMAC 签名 Cookie，独立于 PlayEdu 的 sa-token）
// ---------------------------------------------------------------------------
function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}
function signSession(user) {
  const payload = { uid: user.id, role: user.role, name: user.name, email: user.email, exp: Date.now() + 7 * 864e5 };
  const body = b64url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}
function verifySession(token) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expect = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  if (sig.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}
function setSessionCookie(res, user) {
  const token = signSession(user);
  res.setHeader('Set-Cookie', `hub_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 86400}`);
}
function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', 'hub_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}
function auth(role) {
  return (req, res, next) => {
    const s = verifySession(parseCookies(req).hub_session);
    if (!s) return res.status(401).json({ error: '未登录或登录已过期' });
    if (role && s.role !== role) return res.status(403).json({ error: '没有权限执行此操作' });
    req.user = s;
    next();
  };
}

// ---------------------------------------------------------------------------
// 业务辅助
// ---------------------------------------------------------------------------
const asyncH = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const randomCode = (n = 6) => {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  return Array.from({ length: n }, () => chars[crypto.randomInt(chars.length)]).join('');
};

async function getUserProgress(userId, courseId) {
  const r = await q1(
    'SELECT hour_count, finished_count, progress, is_finished FROM user_course_records WHERE user_id=? AND course_id=? ORDER BY id DESC LIMIT 1',
    [userId, courseId]
  );
  return {
    hourCount: r ? r.hour_count : 0,
    finishedCount: r ? r.finished_count : 0,
    percent: r ? Math.min(100, Math.round(Number(r.progress || 0) / 100)) : 0, // PlayEdu progress 以万分比存储（10000 = 100%）
    isFinished: !!(r && r.is_finished),
  };
}

async function getCourseHours(courseId, userId = null) {
  const hours = await q(
    'SELECT id, title, type, duration, rid FROM course_hour WHERE course_id=? AND deleted=0 ORDER BY chapter_id, sort, id',
    [courseId]
  );
  if (userId == null) return hours.map((h) => ({ ...h, duration: Number(h.duration || 0), finished: null }));
  const recs = await q(
    'SELECT hour_id, is_finished, finished_duration, total_duration FROM user_course_hour_records WHERE user_id=? AND course_id=?',
    [userId, courseId]
  );
  const map = new Map(recs.map((r) => [r.hour_id, r]));
  return hours.map((h) => {
    const r = map.get(h.id);
    return {
      ...h,
      duration: Number(h.duration || 0),
      finished: !!(r && r.is_finished),
      watched: r ? Number(r.finished_duration || 0) : 0,
    };
  });
}

async function isTaskPointDone(userId, tp) {
  const sourceId = tp.source_id ?? tp.sourceId;
  const courseId = tp.course_id ?? tp.courseId;
  if (tp.source === 'playedu_hour') {
    const r = await q1(
      'SELECT is_finished FROM user_course_hour_records WHERE user_id=? AND hour_id=? AND course_id=? ORDER BY id DESC LIMIT 1',
      [userId, sourceId, courseId]
    );
    return !!(r && r.is_finished);
  }
  if (tp.source === 'playedu_course') {
    const r = await q1(
      'SELECT is_finished FROM user_course_records WHERE user_id=? AND course_id=? ORDER BY id DESC LIMIT 1',
      [userId, courseId]
    );
    return !!(r && r.is_finished);
  }
  if (tp.source === 'integration_quiz') {
    const quiz = await q1('SELECT pass_score FROM integration_quiz WHERE id=?', [sourceId]);
    if (!quiz) return false;
    const sub = await q1('SELECT MAX(score) AS best FROM integration_quiz_submission WHERE quiz_id=? AND user_id=?', [sourceId, userId]);
    return !!(sub && sub.best != null && Number(sub.best) >= Number(quiz.pass_score));
  }
  if (tp.source === 'integration_homework') {
    const hw = await q1('SELECT pass_score FROM integration_homework WHERE id=?', [sourceId]);
    if (!hw) return false;
    const sub = await q1('SELECT score FROM integration_homework_submission WHERE homework_id=? AND user_id=?', [sourceId, userId]);
    return !!(sub && sub.score != null && Number(sub.score) >= Number(hw.pass_score));
  }
  return false;
}

async function qrDataUrl(text) {
  try {
    return await QRCode.toDataURL(text, { margin: 1, width: 320, color: { dark: '#1f2a28', light: '#ffffff' } });
  } catch (e) {
    console.warn('[hub] qr failed:', e.message);
    return null;
  }
}
const signinUrl = (code) => `${PUBLIC_HUB_URL}/?signin=${encodeURIComponent(code)}`;

const RISK_LABEL = { high: '重点关注', medium: '需要关注', ok: '正常' };

/**
 * 班级学情分析：任务点完成率 40% + 签到出勤率 30% + 课程平均进度 30%（按班级已有维度归一加权）。
 * 预警规则：任务点 <50% / 签到 <50%（至少 2 次签到）/ 进度 <30% 或零学习时长 → 重点关注；
 *           任务点 <80% / 签到 <70% / 进度 <60% → 需要关注。
 */
async function computeClassAnalytics(classId) {
  const members = await q(
    `SELECT u.id, u.name, u.email, m.joined_at FROM integration_class_member m JOIN users u ON u.id=m.user_id
      WHERE m.class_id=? ORDER BY m.joined_at, u.id`, [classId]);
  const courses = await q(
    `SELECT co.id FROM integration_class_course cc JOIN courses co ON co.id=cc.course_id
      WHERE cc.class_id=? AND co.deleted_at IS NULL`, [classId]);
  const tps = await listClassTaskPoints(classId, null);
  const signinTotal = Number((await q1('SELECT COUNT(*) AS n FROM integration_signin WHERE class_id=?', [classId]))?.n || 0);
  const quizzes = await q('SELECT id FROM integration_quiz WHERE class_id=?', [classId]);

  const students = [];
  for (const m of members) {
    let done = 0;
    for (const tp of tps) if (await isTaskPointDone(m.id, tp)) done += 1;
    let signinCount = 0;
    if (signinTotal) {
      signinCount = Number((await q1(
        `SELECT COUNT(*) AS n FROM integration_signin_record r JOIN integration_signin s ON s.id=r.signin_id
          WHERE s.class_id=? AND r.user_id=?`, [classId, m.id]))?.n || 0);
    }
    let progressSum = 0;
    for (const co of courses) progressSum += (await getUserProgress(m.id, co.id)).percent;
    const avgProgress = courses.length ? Math.round(progressSum / courses.length) : 0;
    const dur = await q1('SELECT COALESCE(SUM(duration),0) AS s FROM user_learn_duration_stats WHERE user_id=?', [m.id]);
    const durationSeconds = Math.round(Number(dur?.s || 0) / 1000);
    let quizPassed = 0;
    const quizCount = quizzes.length;
    for (const qz of quizzes) {
      const quiz = await q1('SELECT pass_score FROM integration_quiz WHERE id=?', [qz.id]);
      const sub = await q1('SELECT MAX(score) AS best FROM integration_quiz_submission WHERE quiz_id=? AND user_id=?', [qz.id, m.id]);
      if (sub && sub.best != null && Number(sub.best) >= Number(quiz.pass_score)) quizPassed += 1;
    }

    const taskRate = tps.length ? Math.round((done / tps.length) * 100) : null;
    const signinRate = signinTotal ? Math.round((signinCount / signinTotal) * 100) : null;
    const progressRate = courses.length ? avgProgress : null;

    let sw = 0;
    let sv = 0;
    if (taskRate != null) { sw += 40; sv += 40 * taskRate; }
    if (signinRate != null) { sw += 30; sv += 30 * signinRate; }
    if (progressRate != null) { sw += 30; sv += 30 * progressRate; }
    const score = sw ? Math.round(sv / sw) : 0;

    const reasons = [];
    let risk = 'ok';
    const raise = (lv) => { if (lv === 'high') risk = 'high'; else if (lv === 'medium' && risk !== 'high') risk = 'medium'; };
    if (taskRate != null) {
      if (taskRate < 50) { raise('high'); reasons.push(`任务点仅完成 ${done}/${tps.length}`); }
      else if (taskRate < 80) { raise('medium'); reasons.push(`任务点 ${done}/${tps.length} 未完成`); }
    }
    if (signinRate != null) {
      if (signinTotal >= 2 && signinRate < 50) { raise('high'); reasons.push(`签到 ${signinCount}/${signinTotal} 次，缺勤偏多`); }
      else if (signinRate < 70) { raise('medium'); reasons.push(`签到 ${signinCount}/${signinTotal} 次`); }
    }
    if (progressRate != null) {
      if (progressRate < 30) { raise('high'); reasons.push(`课程平均进度 ${progressRate}%`); }
      else if (progressRate < 60) { raise('medium'); reasons.push(`课程平均进度 ${progressRate}%`); }
      if (durationSeconds === 0 && progressRate === 0) { raise('high'); reasons.push('尚未产生学习时长'); }
    }
    students.push({
      id: m.id, name: m.name, email: m.email, joined_at: m.joined_at,
      doneCount: done, taskTotal: tps.length, taskRate,
      signinCount, signinTotal, signinRate,
      avgProgress: progressRate, durationSeconds,
      quizPassed, quizCount,
      score, risk, riskLabel: RISK_LABEL[risk], riskReasons: reasons,
    });
  }
  const avg = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + Number(b || 0), 0) / arr.length) : 0);
  const metrics = {
    avgScore: avg(students.map((s) => s.score)),
    avgTaskRate: tps.length ? avg(students.map((s) => s.taskRate || 0)) : null,
    avgSigninRate: signinTotal ? avg(students.map((s) => s.signinRate || 0)) : null,
    avgProgress: courses.length ? avg(students.map((s) => s.avgProgress || 0)) : null,
    riskHigh: students.filter((s) => s.risk === 'high').length,
    riskMedium: students.filter((s) => s.risk === 'medium').length,
    riskTotal: students.filter((s) => s.risk !== 'ok').length,
  };
  return { metrics, students };
}

function mapQuiz(row) {
  let questions = row.questions;
  if (typeof questions === 'string') questions = safeJson(questions) || [];
  return {
    id: row.id,
    classId: row.class_id,
    courseId: row.course_id,
    title: row.title,
    passScore: row.pass_score,
    status: row.status,
    questions,
    questionCount: (questions || []).length,
    createdAt: row.created_at,
  };
}

// ---- v0.0.5 作业 / 课堂投票 / 主题讨论 辅助 ----
const normDeadline = (raw) => {
  const s = String(raw || '').trim();
  if (!s) return null;
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2})?$/.exec(s);
  if (!m) return undefined;
  return `${m[1]} ${m[2]}:00`;
};
const mapHomework = (row) => ({
  id: row.id, classId: row.class_id, courseId: row.course_id, title: row.title, content: row.content || '',
  deadline: row.deadline || null, passScore: row.pass_score, status: row.status, createdAt: row.created_at,
});
const mapDiscussion = (d) => ({
  id: d.id, classId: d.class_id, userId: d.user_id, authorRole: d.author_role,
  authorName: d.author_name || (d.author_role === 'teacher' ? '教师' : '学员'),
  title: d.title, content: d.content || '', createdAt: d.created_at, replyCount: Number(d.reply_count || 0),
});
async function listDiscussions(classId, limit = 20) {
  const rows = await q(
    `SELECT d.*, COALESCE(u.name, au.name) AS author_name,
            (SELECT COUNT(*) FROM integration_discussion_reply r WHERE r.discussion_id=d.id) AS reply_count
       FROM integration_discussion d
       LEFT JOIN users u ON d.author_role='student' AND u.id=d.user_id
       LEFT JOIN admin_users au ON d.author_role='teacher' AND au.id=d.user_id
      WHERE d.class_id=? ORDER BY d.id DESC LIMIT ?`, [classId, Number(limit)]);
  return rows.map(mapDiscussion);
}
async function getDiscussionDetail(discussionId, role, uid) {
  const d = await q1(
    `SELECT d.*, COALESCE(u.name, au.name) AS author_name, 0 AS reply_count
       FROM integration_discussion d
       LEFT JOIN users u ON d.author_role='student' AND u.id=d.user_id
       LEFT JOIN admin_users au ON d.author_role='teacher' AND au.id=d.user_id
      WHERE d.id=?`, [discussionId]);
  if (!d) return { status: 404, msg: '讨论不存在' };
  if (role === 'teacher') {
    const own = await classOwnedBy(d.class_id, uid);
    if (!own.ok) return own;
  } else {
    const m = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [d.class_id, uid]);
    if (!m) return { status: 403, msg: '你不在该班级中' };
  }
  const replies = await q(
    `SELECT r.*, COALESCE(u.name, au.name) AS author_name FROM integration_discussion_reply r
       LEFT JOIN users u ON r.author_role='student' AND u.id=r.user_id
       LEFT JOIN admin_users au ON r.author_role='teacher' AND au.id=r.user_id
      WHERE r.discussion_id=? ORDER BY r.id`, [discussionId]);
  const disc = mapDiscussion(d);
  disc.replies = replies.map((r) => ({
    id: r.id, userId: r.user_id, authorRole: r.author_role,
    authorName: r.author_name || (r.author_role === 'teacher' ? '教师' : '学员'),
    content: r.content, createdAt: r.created_at,
  }));
  disc.replyCount = disc.replies.length;
  return { ok: true, discussion: disc };
}
async function listPollsWithResults(classId, userId = null) {
  const polls = await q('SELECT * FROM integration_poll WHERE class_id=? ORDER BY id DESC', [classId]);
  const out = [];
  for (const p of polls) {
    let options = typeof p.options === 'string' ? safeJson(p.options) : p.options;
    if (!Array.isArray(options)) options = [];
    const vrows = await q('SELECT option_index, COUNT(*) AS n FROM integration_poll_vote WHERE poll_id=? GROUP BY option_index', [p.id]);
    const counts = {};
    let total = 0;
    vrows.forEach((v) => { counts[v.option_index] = Number(v.n); total += Number(v.n); });
    let myVote = null;
    if (userId != null) {
      const mv = await q1('SELECT option_index FROM integration_poll_vote WHERE poll_id=? AND user_id=?', [p.id, userId]);
      if (mv) myVote = mv.option_index;
    }
    out.push({
      id: p.id, classId: p.class_id, question: p.question, status: p.status, createdAt: p.created_at,
      options: options.map((text, i) => ({ text, votes: counts[i] || 0, percent: total ? Math.round(((counts[i] || 0) / total) * 100) : 0 })),
      totalVotes: total, myVote,
    });
  }
  return out;
}

async function listClassTaskPoints(classId, userId = null) {
  const rows = await q('SELECT * FROM integration_task_point WHERE class_id=? ORDER BY course_id, id', [classId]);
  const out = [];
  for (const tp of rows) {
    out.push({
      id: tp.id,
      classId: tp.class_id,
      courseId: tp.course_id,
      source: tp.source,
      sourceId: tp.source_id,
      title: tp.title,
      done: userId == null ? null : await isTaskPointDone(userId, tp),
    });
  }
  return out;
}

async function classOwnedBy(classId, teacherId) {
  const c = await q1('SELECT * FROM integration_class WHERE id=?', [classId]);
  if (!c) return { status: 404, msg: '班级不存在' };
  if (c.teacher_id !== teacherId) return { status: 403, msg: '只能管理自己创建的班级' };
  return { ok: true, cls: c };
}

const mapEvent = (e) => ({
  id: e.id,
  eventType: e.event_type,
  actorRole: e.actor_role,
  userId: e.user_id,
  userName: e.user_name || null,
  classId: e.class_id,
  className: e.class_name || null,
  courseId: e.course_id,
  courseTitle: e.course_title || null,
  payload: typeof e.payload === 'string' ? safeJson(e.payload) : e.payload,
  occurredAt: e.occurred_at,
});
function safeJson(s) {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

async function recentEvents({ where = '', params = [], limit = 20 } = {}) {
  const rows = await q(
    `SELECT e.*, COALESCE(u.name, au.name) AS user_name, c.name AS class_name, co.title AS course_title
       FROM learn_event e
       LEFT JOIN users u ON e.actor_role='student' AND u.id = e.user_id
       LEFT JOIN admin_users au ON e.actor_role='teacher' AND au.id = e.user_id
       LEFT JOIN integration_class c ON c.id = e.class_id
       LEFT JOIN courses co ON co.id = e.course_id
       ${where}
      ORDER BY e.id DESC LIMIT ?`,
    [...params, Number(limit)]
  );
  return rows.map(mapEvent);
}

// ---------------------------------------------------------------------------
// Express 应用
// ---------------------------------------------------------------------------
const app = express();
app.use(express.json({ limit: '1mb' }));

// ---- 鉴权 ----
app.post('/api/auth/login', asyncH(async (req, res) => {
  const { email = '', password = '' } = req.body || {};
  if (!email.trim() || !password) return res.status(400).json({ error: '请输入邮箱和密码' });
  // 先按学员账号（PlayEdu 前台接口）验证；失败再按管理员账号（后台接口）验证
  let payload = null;
  let asAdmin = false;
  try {
    const r = await fetch(`${PLAYEDU_API}/api/v1/auth/login/password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), password }),
    });
    payload = await r.json();
    if (!payload || payload.code !== 0) {
      const r2 = await fetch(`${PLAYEDU_API}/backend/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const p2 = await r2.json();
      if (p2 && p2.code === 0) { payload = p2; asAdmin = true; }
    }
  } catch (e) {
    return res.status(502).json({ error: '无法连接 PlayEdu 认证服务' });
  }
  if (!payload || payload.code !== 0) return res.status(401).json({ error: payload?.msg || '邮箱或密码错误' });

  const admin = await q1('SELECT id, email, name FROM admin_users WHERE email=?', [email.trim()]);
  let user;
  if (asAdmin || admin) {
    if (!admin) return res.status(401).json({ error: '管理员账号不存在' });
    user = { id: Number(admin.id), role: 'teacher', name: admin.name, email: admin.email };
  } else {
    const u = await q1('SELECT id, email, name, avatar FROM users WHERE email=? AND deleted=0', [email.trim()]);
    if (!u) return res.status(401).json({ error: '账号不存在' });
    user = { id: Number(u.id), role: 'student', name: u.name || u.email.split('@')[0], email: u.email, avatar: u.avatar || 0 };
  }
  setSessionCookie(res, user);
  await addEvent({ userId: user.id, role: user.role, eventType: 'login', payload: { email: user.email } });
  res.json({ user, links: LINKS });
}));

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => {
  const s = verifySession(parseCookies(req).hub_session);
  if (!s) return res.status(401).json({ error: '未登录' });
  res.json({ user: { id: s.uid, role: s.role, name: s.name, email: s.email }, links: LINKS });
});

app.get('/api/health', asyncH(async (req, res) => {
  const r = await q1('SELECT COUNT(*) AS n FROM integration_class');
  res.json({ ok: true, service: 'integration-hub', classes: r ? r.n : 0, time: new Date().toISOString() });
}));

// 课程封面/头像等媒体代理（避免浏览器跨域直连 S3）
app.get('/api/media/:rid', asyncH(async (req, res) => {
  const r = await q1('SELECT path, extension FROM resource WHERE id=?', [req.params.rid]);
  if (!r) return res.status(404).end();
  const upstream = await fetch(`${S3_PUBLIC_ENDPOINT}/${S3_BUCKET}/${r.path}`);
  if (!upstream.ok) return res.status(404).end();
  const type = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' }[String(r.extension).toLowerCase()] || 'application/octet-stream';
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'public, max-age=3600');
  const buf = Buffer.from(await upstream.arrayBuffer());
  res.end(buf);
}));

// ---- 学员端 ----
app.get('/api/student/overview', auth('student'), asyncH(async (req, res) => {
  const uid = req.user.uid;
  const classes = await q(
    `SELECT c.id, c.name, c.term, c.invite_code, au.name AS teacher_name, c.created_at
       FROM integration_class c JOIN integration_class_member m ON m.class_id=c.id
       LEFT JOIN admin_users au ON au.id=c.teacher_id
      WHERE m.user_id=? ORDER BY c.id DESC`, [uid]);
  const courseSet = new Set();
  for (const c of classes) {
    const cs = await q('SELECT course_id FROM integration_class_course WHERE class_id=?', [c.id]);
    cs.forEach((x) => courseSet.add(x.course_id));
  }
  let taskTotal = 0;
  let taskDone = 0;
  for (const c of classes) {
    const tps = await listClassTaskPoints(c.id, uid);
    taskTotal += tps.length;
    taskDone += tps.filter((t) => t.done).length;
  }
  let progressSum = 0;
  for (const cid of courseSet) progressSum += (await getUserProgress(uid, cid)).percent;
  const dur = await q1('SELECT COALESCE(SUM(duration),0) AS s FROM user_learn_duration_stats WHERE user_id=?', [uid]);
  const signin = await q1('SELECT COUNT(*) AS n FROM integration_signin_record WHERE user_id=?', [uid]);
  const active = await q(
    `SELECT s.id, s.class_id, s.title, s.expires_at, c.name AS class_name,
            (SELECT COUNT(*) FROM integration_signin_record r WHERE r.signin_id=s.id AND r.user_id=?) AS signed
       FROM integration_signin s
       JOIN integration_class c ON c.id=s.class_id
       JOIN integration_class_member m ON m.class_id=s.class_id AND m.user_id=?
      WHERE s.status='open' AND s.expires_at > NOW()
      ORDER BY s.id DESC`, [uid, uid]);
  const pendingQuizzes = await q(
    `SELECT q.id, q.class_id, q.title, q.pass_score, c.name AS class_name
       FROM integration_quiz q
       JOIN integration_class c ON c.id=q.class_id
       JOIN integration_class_member m ON m.class_id=q.class_id AND m.user_id=?
      WHERE q.status='open'
        AND NOT EXISTS (SELECT 1 FROM integration_quiz_submission s WHERE s.quiz_id=q.id AND s.user_id=?)
      ORDER BY q.id DESC`, [uid, uid]);
  const pendingHomeworks = await q(
    `SELECT h.id, h.class_id, h.title, h.deadline, c.name AS class_name
       FROM integration_homework h
       JOIN integration_class c ON c.id=h.class_id
       JOIN integration_class_member m ON m.class_id=h.class_id AND m.user_id=?
      WHERE h.status='open' AND (h.deadline IS NULL OR h.deadline > NOW())
        AND NOT EXISTS (SELECT 1 FROM integration_homework_submission s WHERE s.homework_id=h.id AND s.user_id=?)
      ORDER BY h.id DESC`, [uid, uid]);
  res.json({
    stats: {
      classCount: classes.length,
      courseCount: courseSet.size,
      taskTotal,
      taskDone,
      avgProgress: courseSet.size ? Math.round(progressSum / courseSet.size) : 0,
      durationSeconds: Math.round(Number(dur?.s || 0) / 1000), // PlayEdu 的 user_learn_duration_stats.duration 单位是毫秒
      signinCount: Number(signin?.n || 0),
      pendingQuizCount: pendingQuizzes.length,
      pendingHomeworkCount: pendingHomeworks.length,
    },
    activeSignins: active.map((a) => ({ id: a.id, classId: a.class_id, className: a.class_name, title: a.title, expiresAt: a.expires_at, signed: !!a.signed })),
    pendingQuizzes: pendingQuizzes.map((z) => ({ id: z.id, classId: z.class_id, className: z.class_name, title: z.title, passScore: z.pass_score })),
    pendingHomeworks: pendingHomeworks.map((h) => ({ id: h.id, classId: h.class_id, className: h.class_name, title: h.title, deadline: h.deadline })),
    events: await recentEvents({ where: 'WHERE e.user_id=? AND e.actor_role="student"', params: [uid], limit: 8 }),
  });
}));

app.get('/api/student/classes', auth('student'), asyncH(async (req, res) => {
  const uid = req.user.uid;
  const classes = await q(
    `SELECT c.id, c.name, c.term, au.name AS teacher_name,
            (SELECT COUNT(*) FROM integration_class_member m2 WHERE m2.class_id=c.id) AS member_count,
            (SELECT COUNT(*) FROM integration_class_course cc WHERE cc.class_id=c.id) AS course_count
       FROM integration_class c
       JOIN integration_class_member m ON m.class_id=c.id AND m.user_id=?
       LEFT JOIN admin_users au ON au.id=c.teacher_id
      ORDER BY c.id DESC`, [uid]);
  for (const c of classes) {
    const tps = await listClassTaskPoints(c.id, uid);
    c.taskTotal = tps.length;
    c.taskDone = tps.filter((t) => t.done).length;
  }
  res.json({ classes });
}));

app.get('/api/student/classes/:id', auth('student'), asyncH(async (req, res) => {
  const uid = req.user.uid;
  const classId = Number(req.params.id);
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [classId, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  const cls = await q1(
    `SELECT c.id, c.name, c.term, au.name AS teacher_name,
            (SELECT COUNT(*) FROM integration_class_member m WHERE m.class_id=c.id) AS member_count
       FROM integration_class c LEFT JOIN admin_users au ON au.id=c.teacher_id WHERE c.id=?`, [classId]);
  const courses = await q(
    `SELECT co.id, co.title, co.short_desc, co.thumb, co.is_required, co.class_hour
       FROM integration_class_course cc JOIN courses co ON co.id=cc.course_id
      WHERE cc.class_id=? AND co.deleted_at IS NULL ORDER BY cc.created_at, co.id`, [classId]);
  const tps = await listClassTaskPoints(classId, uid);
  for (const co of courses) {
    co.progress = await getUserProgress(uid, co.id);
    co.hours = await getCourseHours(co.id, uid);
    if (!co.progress.hourCount) co.progress.hourCount = co.hours.length;
    co.taskPoints = tps.filter((t) => t.courseId === co.id);
    co.coverUrl = co.thumb ? `/api/media/${co.thumb}` : null;
    co.href = `${LINKS.pc}/course/${co.id}`;
  }
  const signins = await q(
    `SELECT s.id, s.title, s.status, s.duration_min, s.created_at, s.expires_at,
            (s.status='open' AND s.expires_at > NOW()) AS active,
            (SELECT COUNT(*) FROM integration_signin_record r WHERE r.signin_id=s.id AND r.user_id=?) AS signed
       FROM integration_signin s WHERE s.class_id=? ORDER BY s.id DESC LIMIT 10`, [uid, classId]);
  const quizRows = await q(
    `SELECT q.*, COALESCE(co.title, '') AS course_title FROM integration_quiz q
       LEFT JOIN courses co ON co.id=q.course_id
      WHERE q.class_id=? ORDER BY q.id DESC`, [classId]);
  const quizzes = [];
  for (const row of quizRows) {
    const quiz = mapQuiz(row);
    const sub = await q1('SELECT score, correct_count, total_count, submitted_at FROM integration_quiz_submission WHERE quiz_id=? AND user_id=?', [quiz.id, uid]);
    quiz.courseTitle = row.course_title || '';
    quiz.my = sub
      ? { submitted: true, score: sub.score, correctCount: sub.correct_count, totalCount: sub.total_count, submittedAt: sub.submitted_at, passed: Number(sub.score) >= Number(quiz.passScore) }
      : { submitted: false };
    delete quiz.questions;
    quizzes.push(quiz);
  }
  const hwRows = await q(
    `SELECT h.*, COALESCE(co.title, '') AS course_title FROM integration_homework h
       LEFT JOIN courses co ON co.id=h.course_id WHERE h.class_id=? ORDER BY h.id DESC`, [classId]);
  const homeworks = [];
  const nowTs = Date.now();
  for (const row of hwRows) {
    const hw = mapHomework(row);
    hw.courseTitle = row.course_title || '';
    const sub = await q1('SELECT content, submitted_at, score, comment, graded_at FROM integration_homework_submission WHERE homework_id=? AND user_id=?', [hw.id, uid]);
    hw.my = sub
      ? { submitted: true, content: sub.content, submittedAt: sub.submitted_at, score: sub.score, comment: sub.comment || '', gradedAt: sub.graded_at || null, graded: sub.score != null, passed: sub.score != null && Number(sub.score) >= Number(hw.passScore) }
      : { submitted: false };
    hw.overdue = !!(hw.deadline && new Date(hw.deadline).getTime() < nowTs);
    homeworks.push(hw);
  }
  const polls = await listPollsWithResults(classId, uid);
  const discussions = await listDiscussions(classId);
  res.json({
    cls,
    courses,
    quizzes,
    homeworks,
    polls,
    discussions,
    signins: signins.map((s) => ({ ...s, expiresAt: s.expires_at, active: !!Number(s.active), signed: !!Number(s.signed) })),
  });
}));

app.post('/api/student/signin', auth('student'), asyncH(async (req, res) => {
  const uid = req.user.uid;
  const code = String(req.body?.code || '').trim().toUpperCase();
  if (!code) return res.status(400).json({ error: '请输入签到码' });
  const s = await q1(
    `SELECT s.*, c.name AS class_name FROM integration_signin s
      JOIN integration_class c ON c.id=s.class_id
      JOIN integration_class_member m ON m.class_id=s.class_id AND m.user_id=?
     WHERE s.code=? AND s.status='open' AND s.expires_at > NOW() ORDER BY s.id DESC LIMIT 1`, [uid, code]);
  if (!s) return res.status(404).json({ error: '签到码无效或已过期' });
  const existed = await q1('SELECT signed_at FROM integration_signin_record WHERE signin_id=? AND user_id=?', [s.id, uid]);
  if (!existed) {
    await q('INSERT INTO integration_signin_record (signin_id, user_id) VALUES (?,?)', [s.id, uid]);
    await addEvent({ userId: uid, role: 'student', classId: s.class_id, eventType: 'sign_in', payload: { signinId: s.id, title: s.title } });
  }
  res.json({ ok: true, signinId: s.id, title: s.title, className: s.class_name, already: !!existed });
}));

app.post('/api/student/events', auth('student'), asyncH(async (req, res) => {
  const { eventType = 'course_click', courseId = null, classId = null, payload = null } = req.body || {};
  const allowed = new Set(['course_click', 'video_open', 'page_view']);
  if (!allowed.has(eventType)) return res.status(400).json({ error: '不支持的事件类型' });
  await addEvent({ userId: req.user.uid, role: 'student', classId, courseId, eventType, payload });
  res.json({ ok: true });
}));

app.get('/api/student/quizzes/:id', auth('student'), asyncH(async (req, res) => {
  const uid = req.user.uid;
  const row = await q1(
    `SELECT q.*, c.name AS class_name, COALESCE(co.title, '') AS course_title
       FROM integration_quiz q JOIN integration_class c ON c.id=q.class_id
       LEFT JOIN courses co ON co.id=q.course_id WHERE q.id=?`, [Number(req.params.id)]);
  if (!row) return res.status(404).json({ error: '测验不存在' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [row.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  const quiz = mapQuiz(row);
  const sub = await q1('SELECT answers, score, correct_count, total_count, submitted_at FROM integration_quiz_submission WHERE quiz_id=? AND user_id=?', [quiz.id, uid]);
  let my = null;
  if (sub) {
    const answers = typeof sub.answers === 'string' ? safeJson(sub.answers) : sub.answers;
    my = {
      submitted: true, answers: answers || [], score: sub.score, correctCount: sub.correct_count,
      totalCount: sub.total_count, submittedAt: sub.submitted_at, passed: Number(sub.score) >= Number(quiz.passScore),
    };
  }
  // 未交卷时不下发正确答案
  const questions = quiz.questions.map((qq, i) => ({ index: i, stem: qq.stem, options: qq.options, answer: my ? qq.answer : undefined }));
  res.json({
    quiz: { id: quiz.id, classId: quiz.classId, className: row.class_name, courseId: quiz.courseId, courseTitle: row.course_title || '', title: quiz.title, passScore: quiz.passScore, status: quiz.status, createdAt: quiz.createdAt },
    questions,
    my,
    canSubmit: quiz.status === 'open' && !my,
  });
}));

app.post('/api/student/quizzes/:id/submit', auth('student'), asyncH(async (req, res) => {
  const uid = req.user.uid;
  const quizId = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_quiz WHERE id=?', [quizId]);
  if (!row) return res.status(404).json({ error: '测验不存在' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [row.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  if (row.status !== 'open') return res.status(400).json({ error: '测验已结束，无法提交' });
  const existed = await q1('SELECT 1 AS x FROM integration_quiz_submission WHERE quiz_id=? AND user_id=?', [quizId, uid]);
  if (existed) return res.status(409).json({ error: '你已经提交过本次测验' });
  const quiz = mapQuiz(row);
  const raw = Array.isArray(req.body?.answers) ? req.body.answers : [];
  if (raw.length !== quiz.questions.length) return res.status(400).json({ error: '请完成全部题目后再提交' });
  const answers = [];
  for (let i = 0; i < quiz.questions.length; i++) {
    const a = Number(raw[i]);
    if (!Number.isInteger(a) || a < 0 || a >= quiz.questions[i].options.length) return res.status(400).json({ error: `第 ${i + 1} 题答案不正确` });
    answers.push(a);
  }
  let correct = 0;
  quiz.questions.forEach((qq, i) => { if (Number(qq.answer) === answers[i]) correct += 1; });
  const total = quiz.questions.length;
  const score = total ? Math.round((correct / total) * 100) : 0;
  const passed = score >= Number(quiz.passScore);
  await q(
    'INSERT INTO integration_quiz_submission (quiz_id, user_id, answers, score, correct_count, total_count) VALUES (?,?,?,?,?,?)',
    [quizId, uid, JSON.stringify(answers), score, correct, total]);
  await addEvent({ userId: uid, role: 'student', classId: row.class_id, courseId: row.course_id || null, eventType: 'quiz_submit', payload: { quizId, title: row.title, score, passed } });
  res.json({ ok: true, score, correctCount: correct, totalCount: total, passed, passScore: quiz.passScore, answers, correctAnswers: quiz.questions.map((qq) => qq.answer) });
}));

// ---- 学员端：作业 / 投票 / 主题讨论（v0.0.5） ----
app.get('/api/student/homeworks/:id', auth('student'), asyncH(async (req, res) => {
  const uid = req.user.uid;
  const hwId = Number(req.params.id);
  const row = await q1(
    `SELECT h.*, c.name AS class_name, COALESCE(co.title, '') AS course_title
       FROM integration_homework h JOIN integration_class c ON c.id=h.class_id
       LEFT JOIN courses co ON co.id=h.course_id WHERE h.id=?`, [hwId]);
  if (!row) return res.status(404).json({ error: '作业不存在' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [row.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  const hw = mapHomework(row);
  const sub = await q1('SELECT content, submitted_at, score, comment, graded_at FROM integration_homework_submission WHERE homework_id=? AND user_id=?', [hwId, uid]);
  const my = sub
    ? { submitted: true, content: sub.content, submittedAt: sub.submitted_at, score: sub.score, comment: sub.comment || '', gradedAt: sub.graded_at || null, graded: sub.score != null, passed: sub.score != null && Number(sub.score) >= Number(hw.passScore) }
    : null;
  const overdue = !!(hw.deadline && new Date(hw.deadline).getTime() < Date.now());
  res.json({
    homework: { ...hw, className: row.class_name, courseTitle: row.course_title || '', overdue },
    my,
    canSubmit: hw.status === 'open' && !overdue && !(my && my.graded),
  });
}));

app.post('/api/student/homeworks/:id/submit', auth('student'), asyncH(async (req, res) => {
  const uid = req.user.uid;
  const hwId = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_homework WHERE id=?', [hwId]);
  if (!row) return res.status(404).json({ error: '作业不存在' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [row.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  if (row.status !== 'open') return res.status(400).json({ error: '作业已结束，无法提交' });
  if (row.deadline && new Date(row.deadline).getTime() < Date.now()) return res.status(400).json({ error: '作业已截止，无法提交' });
  const content = String(req.body?.content || '').trim();
  if (!content) return res.status(400).json({ error: '请填写作业内容' });
  if (content.length > 5000) return res.status(400).json({ error: '作业内容最多 5000 字' });
  const existed = await q1('SELECT score FROM integration_homework_submission WHERE homework_id=? AND user_id=?', [hwId, uid]);
  if (existed && existed.score != null) return res.status(400).json({ error: '作业已批改，不能修改' });
  if (existed) {
    await q('UPDATE integration_homework_submission SET content=?, submitted_at=NOW(), score=NULL, comment=NULL, graded_at=NULL WHERE homework_id=? AND user_id=?', [content, hwId, uid]);
  } else {
    await q('INSERT INTO integration_homework_submission (homework_id, user_id, content) VALUES (?,?,?)', [hwId, uid, content]);
  }
  await addEvent({ userId: uid, role: 'student', classId: row.class_id, courseId: row.course_id || null, eventType: 'homework_submit', payload: { homeworkId: hwId, title: row.title, resubmit: !!existed } });
  res.json({ ok: true, resubmit: !!existed });
}));

app.post('/api/student/polls/:id/vote', auth('student'), asyncH(async (req, res) => {
  const uid = req.user.uid;
  const pollId = Number(req.params.id);
  const poll = await q1('SELECT * FROM integration_poll WHERE id=?', [pollId]);
  if (!poll) return res.status(404).json({ error: '投票不存在' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [poll.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  if (poll.status !== 'open') return res.status(400).json({ error: '投票已结束' });
  let options = typeof poll.options === 'string' ? safeJson(poll.options) : poll.options;
  if (!Array.isArray(options)) options = [];
  const idx = Number(req.body?.optionIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= options.length) return res.status(400).json({ error: '请选择一个有效选项' });
  const existed = await q1('SELECT 1 AS x FROM integration_poll_vote WHERE poll_id=? AND user_id=?', [pollId, uid]);
  if (existed) return res.status(409).json({ error: '你已经投过票了' });
  await q('INSERT INTO integration_poll_vote (poll_id, user_id, option_index) VALUES (?,?,?)', [pollId, uid, idx]);
  await addEvent({ userId: uid, role: 'student', classId: poll.class_id, eventType: 'poll_vote', payload: { pollId, question: poll.question, optionIndex: idx, optionText: options[idx] } });
  const results = (await listPollsWithResults(poll.class_id, uid)).find((x) => x.id === pollId);
  res.json({ ok: true, poll: results });
}));

app.get('/api/student/discussions/:id', auth('student'), asyncH(async (req, res) => {
  const r = await getDiscussionDetail(Number(req.params.id), 'student', req.user.uid);
  if (!r.ok) return res.status(r.status).json({ error: r.msg });
  res.json({ discussion: r.discussion });
}));

app.post('/api/student/classes/:id/discussions', auth('student'), asyncH(async (req, res) => {
  const classId = Number(req.params.id);
  const uid = req.user.uid;
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [classId, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  const title = String(req.body?.title || '').trim().slice(0, 80);
  const content = String(req.body?.content || '').trim().slice(0, 5000);
  if (!title) return res.status(400).json({ error: '请输入讨论标题' });
  const r = await q('INSERT INTO integration_discussion (class_id, user_id, author_role, title, content) VALUES (?,?,?,?,?)', [classId, uid, 'student', title, content]);
  await addEvent({ userId: uid, role: 'student', classId, eventType: 'discussion_create', payload: { discussionId: r.insertId, title } });
  res.json({ ok: true, id: r.insertId });
}));

app.post('/api/student/discussions/:id/reply', auth('student'), asyncH(async (req, res) => {
  const uid = req.user.uid;
  const discId = Number(req.params.id);
  const d = await q1('SELECT * FROM integration_discussion WHERE id=?', [discId]);
  if (!d) return res.status(404).json({ error: '讨论不存在' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [d.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  const content = String(req.body?.content || '').trim().slice(0, 2000);
  if (!content) return res.status(400).json({ error: '请输入回复内容' });
  const r = await q('INSERT INTO integration_discussion_reply (discussion_id, user_id, author_role, content) VALUES (?,?,?,?)', [discId, uid, 'student', content]);
  await addEvent({ userId: uid, role: 'student', classId: d.class_id, eventType: 'discussion_reply', payload: { discussionId: discId, title: d.title } });
  res.json({ ok: true, id: r.insertId });
}));

// ---- 教师端 ----
app.get('/api/teacher/overview', auth('teacher'), asyncH(async (req, res) => {
  const tid = req.user.uid;
  const classes = await q(
    `SELECT c.id, c.name, c.term, c.invite_code, c.created_at,
            (SELECT COUNT(*) FROM integration_class_member m WHERE m.class_id=c.id) AS member_count,
            (SELECT COUNT(*) FROM integration_class_course cc WHERE cc.class_id=c.id) AS course_count,
            (SELECT COUNT(*) FROM integration_signin s WHERE s.class_id=c.id) AS signin_count
       FROM integration_class c WHERE c.teacher_id=? ORDER BY c.id DESC`, [tid]);
  const classIds = classes.map((c) => c.id);
  let studentCount = 0;
  let courseCount = 0;
  let signinCount = 0;
  let taskDoneTotal = 0;
  let taskAssignedTotal = 0;
  let riskCount = 0;
  let scoreSum = 0;
  let scoreN = 0;
  const classMeta = {};
  for (const c of classes) {
    const m = await q1('SELECT COUNT(*) AS n FROM integration_class_member WHERE class_id=?', [c.id]);
    const cc = await q1('SELECT COUNT(*) AS n FROM integration_class_course WHERE class_id=?', [c.id]);
    const sg = await q1('SELECT COUNT(*) AS n FROM integration_signin WHERE class_id=?', [c.id]);
    studentCount += Number(m?.n || 0);
    courseCount += Number(cc?.n || 0);
    signinCount += Number(sg?.n || 0);
    const an = await computeClassAnalytics(c.id);
    classMeta[c.id] = { avgScore: an.metrics.avgScore, riskTotal: an.metrics.riskTotal, riskHigh: an.metrics.riskHigh, riskMedium: an.metrics.riskMedium };
    riskCount += an.metrics.riskTotal;
    for (const s of an.students) {
      taskDoneTotal += s.doneCount;
      taskAssignedTotal += s.taskTotal;
      scoreSum += s.score;
      scoreN += 1;
    }
  }
  const signinToday = classIds.length
    ? await q1(
        `SELECT COUNT(*) AS n FROM integration_signin_record r JOIN integration_signin s ON s.id=r.signin_id
          WHERE s.class_id IN (?) AND DATE(r.signed_at)=CURDATE()`, [classIds])
    : { n: 0 };
  res.json({
    stats: {
      classCount: classes.length,
      studentCount,
      courseCount,
      signinCount,
      signinToday: Number(signinToday?.n || 0),
      taskCompletionRate: taskAssignedTotal ? Math.round((taskDoneTotal / taskAssignedTotal) * 100) : 0,
      avgScore: scoreN ? Math.round(scoreSum / scoreN) : 0,
      riskCount,
    },
    classes: classes.map((c) => ({
      id: c.id, name: c.name, term: c.term, inviteCode: c.invite_code, invite_code: c.invite_code,
      member_count: c.member_count, course_count: c.course_count, signin_count: c.signin_count, created_at: c.created_at,
      avgScore: classMeta[c.id]?.avgScore ?? 0, riskTotal: classMeta[c.id]?.riskTotal ?? 0,
    })),
    events: await recentEvents({ limit: 12 }),
  });
}));

app.get('/api/teacher/users', auth('teacher'), asyncH(async (req, res) => {
  const kw = String(req.query.keyword || '').trim();
  const rows = await q(
    `SELECT id, name, email, avatar FROM users WHERE deleted=0
      ${kw ? 'AND (name LIKE ? OR email LIKE ?)' : ''} ORDER BY id LIMIT 100`,
    kw ? [`%${kw}%`, `%${kw}%`] : []);
  res.json({ users: rows });
}));

app.get('/api/teacher/courses', auth('teacher'), asyncH(async (req, res) => {
  const rows = await q('SELECT id, title, short_desc, thumb, class_hour, is_required FROM courses WHERE deleted_at IS NULL ORDER BY id');
  for (const c of rows) c.hours = await getCourseHours(c.id, null);
  res.json({ courses: rows });
}));

app.post('/api/teacher/classes', auth('teacher'), asyncH(async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const term = String(req.body?.term || '').trim();
  if (!name) return res.status(400).json({ error: '请输入班级名称' });
  let code;
  for (let i = 0; i < 10; i++) {
    code = randomCode(6);
    const dup = await q1('SELECT 1 AS x FROM integration_class WHERE invite_code=?', [code]);
    if (!dup) break;
  }
  const r = await q('INSERT INTO integration_class (name, term, teacher_id, invite_code) VALUES (?,?,?,?)', [name, term, req.user.uid, code]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: r.insertId, eventType: 'class_create', payload: { name, term } });
  const cls = await q1('SELECT * FROM integration_class WHERE id=?', [r.insertId]);
  res.json({ class: { id: cls.id, name: cls.name, term: cls.term, inviteCode: cls.invite_code } });
}));

app.get('/api/teacher/classes', auth('teacher'), asyncH(async (req, res) => {
  const tid = req.user.uid;
  const classes = await q(
    `SELECT c.id, c.name, c.term, c.invite_code, c.created_at,
            (SELECT COUNT(*) FROM integration_class_member m WHERE m.class_id=c.id) AS member_count,
            (SELECT COUNT(*) FROM integration_class_course cc WHERE cc.class_id=c.id) AS course_count,
            (SELECT COUNT(*) FROM integration_signin s WHERE s.class_id=c.id) AS signin_count
       FROM integration_class c WHERE c.teacher_id=? ORDER BY c.id DESC`, [tid]);
  res.json({ classes });
}));

app.get('/api/teacher/classes/:id', auth('teacher'), asyncH(async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const cls = own.cls;
  const members = await q(
    `SELECT u.id, u.name, u.email, u.avatar, m.joined_at
       FROM integration_class_member m JOIN users u ON u.id=m.user_id
      WHERE m.class_id=? ORDER BY m.joined_at, u.id`, [classId]);
  const courses = await q(
    `SELECT co.id, co.title, co.short_desc, co.thumb, co.class_hour
       FROM integration_class_course cc JOIN courses co ON co.id=cc.course_id
      WHERE cc.class_id=? AND co.deleted_at IS NULL ORDER BY cc.created_at, co.id`, [classId]);
  const tps = await listClassTaskPoints(classId, null);
  for (const co of courses) {
    co.hours = await getCourseHours(co.id, null);
    co.taskPoints = tps.filter((t) => t.courseId === co.id);
    co.coverUrl = co.thumb ? `/api/media/${co.thumb}` : null;
  }
  const analytics = await computeClassAnalytics(classId);
  const anMap = new Map(analytics.students.map((s) => [s.id, s]));
  const enrichedMembers = members.map((m) => ({ ...m, ...(anMap.get(m.id) || {}) }));

  const signins = await q('SELECT * FROM integration_signin WHERE class_id=? ORDER BY id DESC LIMIT 10', [classId]);
  for (const s of signins) {
    const recs = await q(
      `SELECT r.user_id, u.name, r.signed_at FROM integration_signin_record r
         JOIN users u ON u.id=r.user_id WHERE r.signin_id=? ORDER BY r.signed_at`, [s.id]);
    s.records = recs;
    s.active = s.status === 'open' && new Date(s.expires_at).getTime() > Date.now();
    s.signedCount = recs.length;
    if (s.active) {
      s.signinUrl = signinUrl(s.code);
      s.qrDataUrl = await qrDataUrl(s.signinUrl);
    }
  }

  const quizRows = await q(
    `SELECT q.*, COALESCE(co.title, '') AS course_title FROM integration_quiz q
       LEFT JOIN courses co ON co.id=q.course_id WHERE q.class_id=? ORDER BY q.id DESC`, [classId]);
  const quizzes = [];
  for (const row of quizRows) {
    const quiz = mapQuiz(row);
    delete quiz.questions;
    quiz.courseTitle = row.course_title || '';
    const subs = await q(
      `SELECT s.user_id, u.name, s.score, s.correct_count, s.total_count, s.submitted_at
         FROM integration_quiz_submission s JOIN users u ON u.id=s.user_id
        WHERE s.quiz_id=? ORDER BY s.score DESC, s.submitted_at`, [quiz.id]);
    quiz.submissions = subs.map((x) => ({ userId: x.user_id, name: x.name, score: x.score, correctCount: x.correct_count, totalCount: x.total_count, submittedAt: x.submitted_at, passed: Number(x.score) >= Number(quiz.passScore) }));
    quiz.submittedCount = subs.length;
    quiz.avgScore = subs.length ? Math.round(subs.reduce((a, x) => a + Number(x.score), 0) / subs.length) : null;
    quiz.passCount = subs.filter((x) => Number(x.score) >= Number(quiz.passScore)).length;
    quizzes.push(quiz);
  }
  const hwRows = await q(
    `SELECT h.*, COALESCE(co.title, '') AS course_title FROM integration_homework h
       LEFT JOIN courses co ON co.id=h.course_id WHERE h.class_id=? ORDER BY h.id DESC`, [classId]);
  const homeworks = [];
  for (const row of hwRows) {
    const hw = mapHomework(row);
    hw.courseTitle = row.course_title || '';
    const subs = await q(
      `SELECT s.user_id, u.name, s.content, s.submitted_at, s.score, s.comment, s.graded_at
         FROM integration_homework_submission s JOIN users u ON u.id=s.user_id
        WHERE s.homework_id=? ORDER BY s.submitted_at`, [hw.id]);
    hw.submissions = subs.map((x) => ({
      userId: x.user_id, name: x.name, content: x.content, submittedAt: x.submitted_at,
      score: x.score, comment: x.comment || '', gradedAt: x.graded_at || null,
      graded: x.score != null, passed: x.score != null && Number(x.score) >= Number(hw.passScore),
    }));
    hw.submittedCount = subs.length;
    const graded = hw.submissions.filter((s) => s.graded);
    hw.gradedCount = graded.length;
    hw.avgScore = graded.length ? Math.round(graded.reduce((a, s) => a + Number(s.score), 0) / graded.length) : null;
    hw.passCount = graded.filter((s) => s.passed).length;
    hw.overdue = !!(hw.deadline && new Date(hw.deadline).getTime() < Date.now());
    homeworks.push(hw);
  }
  const polls = await listPollsWithResults(classId, null);
  const discussions = await listDiscussions(classId);
  const events = await recentEvents({ where: 'WHERE e.class_id=?', params: [classId], limit: 20 });
  res.json({
    cls: { id: cls.id, name: cls.name, term: cls.term, inviteCode: cls.invite_code },
    members: enrichedMembers,
    analytics: { metrics: analytics.metrics, weights: { task: 40, signin: 30, progress: 30 } },
    courses,
    taskPoints: tps,
    quizzes,
    homeworks,
    polls,
    discussions,
    signins,
    events,
  });
}));

app.post('/api/teacher/classes/:id/members', auth('teacher'), asyncH(async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const ids = Array.isArray(req.body?.userIds) ? req.body.userIds.map(Number).filter(Boolean) : [];
  if (!ids.length) return res.status(400).json({ error: '请选择要添加的学员' });
  for (const uid of ids) await q('INSERT IGNORE INTO integration_class_member (class_id, user_id) VALUES (?,?)', [classId, uid]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId, eventType: 'member_add', payload: { userIds: ids } });
  res.json({ ok: true, added: ids.length });
}));

app.delete('/api/teacher/classes/:id/members/:uid', auth('teacher'), asyncH(async (req, res) => {
  const own = await classOwnedBy(Number(req.params.id), req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  await q('DELETE FROM integration_class_member WHERE class_id=? AND user_id=?', [Number(req.params.id), Number(req.params.uid)]);
  res.json({ ok: true });
}));

app.post('/api/teacher/classes/:id/courses', auth('teacher'), asyncH(async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const courseId = Number(req.body?.courseId);
  const course = await q1('SELECT id, title FROM courses WHERE id=? AND deleted_at IS NULL', [courseId]);
  if (!course) return res.status(404).json({ error: '课程不存在' });
  await q('INSERT IGNORE INTO integration_class_course (class_id, course_id) VALUES (?,?)', [classId, courseId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId, courseId, eventType: 'course_bind', payload: { courseId, title: course.title } });
  res.json({ ok: true });
}));

app.delete('/api/teacher/classes/:id/courses/:cid', auth('teacher'), asyncH(async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  await q('DELETE FROM integration_class_course WHERE class_id=? AND course_id=?', [classId, Number(req.params.cid)]);
  await q('DELETE FROM integration_task_point WHERE class_id=? AND course_id=?', [classId, Number(req.params.cid)]);
  res.json({ ok: true });
}));

app.post('/api/teacher/classes/:id/task-points', auth('teacher'), asyncH(async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const courseId = Number(req.body?.courseId);
  const source = String(req.body?.source || 'playedu_hour');
  const sourceId = Number(req.body?.sourceId || 0);
  if (!['playedu_hour', 'playedu_course', 'integration_quiz', 'integration_homework'].includes(source)) return res.status(400).json({ error: '不支持的任务点类型' });
  const bound = await q1('SELECT 1 AS x FROM integration_class_course WHERE class_id=? AND course_id=?', [classId, courseId]);
  if (!bound) return res.status(400).json({ error: '该课程尚未加入本班级' });
  let title;
  if (source === 'playedu_hour') {
    const h = await q1('SELECT id, title FROM course_hour WHERE id=? AND course_id=? AND deleted=0', [sourceId, courseId]);
    if (!h) return res.status(404).json({ error: '课时不存在' });
    title = `看完视频：${h.title}`;
  } else if (source === 'integration_quiz') {
    const qz = await q1('SELECT id, title FROM integration_quiz WHERE id=? AND class_id=? AND course_id=?', [sourceId, classId, courseId]);
    if (!qz) return res.status(404).json({ error: '测验不存在或未关联该课程' });
    title = `测验及格：${qz.title}`;
  } else if (source === 'integration_homework') {
    const hw = await q1('SELECT id, title FROM integration_homework WHERE id=? AND class_id=? AND course_id=?', [sourceId, classId, courseId]);
    if (!hw) return res.status(404).json({ error: '作业不存在或未关联该课程' });
    title = `作业及格：${hw.title}`;
  } else {
    const c = await q1('SELECT id, title FROM courses WHERE id=?', [courseId]);
    if (!c) return res.status(404).json({ error: '课程不存在' });
    title = `完成整门课程：${c.title}`;
  }
  const r = await q(
    'INSERT IGNORE INTO integration_task_point (class_id, course_id, source, source_id, title) VALUES (?,?,?,?,?)',
    [classId, courseId, source, sourceId, title]);
  if (r.affectedRows > 0) {
    await addEvent({ userId: req.user.uid, role: 'teacher', classId, courseId, eventType: 'task_point_create', payload: { source, sourceId, title } });
  }
  const tps = await listClassTaskPoints(classId, null);
  res.json({ ok: true, taskPoints: tps });
}));

app.delete('/api/teacher/task-points/:id', auth('teacher'), asyncH(async (req, res) => {
  const tp = await q1('SELECT * FROM integration_task_point WHERE id=?', [Number(req.params.id)]);
  if (!tp) return res.status(404).json({ error: '任务点不存在' });
  const own = await classOwnedBy(tp.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  await q('DELETE FROM integration_task_point WHERE id=?', [tp.id]);
  res.json({ ok: true });
}));

function normalizeQuestions(raw) {
  if (!Array.isArray(raw) || raw.length < 1) return { error: '至少需要 1 道题' };
  if (raw.length > 20) return { error: '一次最多 20 道题' };
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const it = raw[i] || {};
    const stem = String(it.stem || '').trim().slice(0, 300);
    if (!stem) return { error: `第 ${i + 1} 题缺少题干` };
    const options = Array.isArray(it.options) ? it.options.map((o) => String(o == null ? '' : o).trim().slice(0, 160)) : [];
    while (options.length && !options[options.length - 1]) options.pop();
    if (options.length < 2 || options.some((o) => !o)) return { error: `第 ${i + 1} 题至少填写 2 个非空选项` };
    if (options.length > 6) return { error: `第 ${i + 1} 题最多 6 个选项` };
    const answer = Number(it.answer);
    if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) return { error: `第 ${i + 1} 题未选择正确答案` };
    out.push({ stem, options, answer });
  }
  return { questions: out };
}

app.post('/api/teacher/classes/:id/quizzes', auth('teacher'), asyncH(async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const title = String(req.body?.title || '').trim().slice(0, 60);
  if (!title) return res.status(400).json({ error: '请输入测验标题' });
  const courseId = Number(req.body?.courseId || 0);
  const bound = await q1('SELECT 1 AS x FROM integration_class_course WHERE class_id=? AND course_id=?', [classId, courseId]);
  if (!bound) return res.status(400).json({ error: '请选择本班级已绑定的课程' });
  const rawPass = Number(req.body?.passScore);
  const passScore = Number.isFinite(rawPass) ? Math.min(100, Math.max(0, Math.round(rawPass))) : 60;
  const norm = normalizeQuestions(req.body?.questions);
  if (norm.error) return res.status(400).json({ error: norm.error });
  const r = await q(
    'INSERT INTO integration_quiz (class_id, course_id, teacher_id, title, pass_score, questions) VALUES (?,?,?,?,?,?)',
    [classId, courseId, req.user.uid, title, passScore, JSON.stringify(norm.questions)]);
  const quizId = r.insertId;
  await q(
    'INSERT IGNORE INTO integration_task_point (class_id, course_id, source, source_id, title) VALUES (?,?,?,?,?)',
    [classId, courseId, 'integration_quiz', quizId, `测验及格：${title}`]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId, courseId, eventType: 'quiz_create', payload: { quizId, title, questionCount: norm.questions.length, passScore } });
  const row = await q1('SELECT * FROM integration_quiz WHERE id=?', [quizId]);
  const quiz = mapQuiz(row);
  delete quiz.questions;
  res.json({ ok: true, quiz });
}));

app.post('/api/teacher/quizzes/:id/status', auth('teacher'), asyncH(async (req, res) => {
  const quizId = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_quiz WHERE id=?', [quizId]);
  if (!row) return res.status(404).json({ error: '测验不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const status = String(req.body?.status || '');
  if (!['open', 'closed'].includes(status)) return res.status(400).json({ error: '状态不正确' });
  await q('UPDATE integration_quiz SET status=? WHERE id=?', [status, quizId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: row.class_id, courseId: row.course_id || null, eventType: status === 'closed' ? 'quiz_close' : 'quiz_reopen', payload: { quizId, title: row.title } });
  res.json({ ok: true, status });
}));

app.delete('/api/teacher/quizzes/:id', auth('teacher'), asyncH(async (req, res) => {
  const quizId = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_quiz WHERE id=?', [quizId]);
  if (!row) return res.status(404).json({ error: '测验不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const n = Number((await q1('SELECT COUNT(*) AS n FROM integration_quiz_submission WHERE quiz_id=?', [quizId]))?.n || 0);
  if (n > 0) return res.status(400).json({ error: '已有学员提交本次测验，不能删除，可选择结束测验' });
  await q('DELETE FROM integration_quiz WHERE id=?', [quizId]);
  await q("DELETE FROM integration_task_point WHERE class_id=? AND source='integration_quiz' AND source_id=?", [row.class_id, quizId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: row.class_id, eventType: 'quiz_delete', payload: { quizId, title: row.title } });
  res.json({ ok: true });
}));

// ---- 教师端：作业 / 课堂投票 / 主题讨论（v0.0.5） ----
app.post('/api/teacher/classes/:id/homeworks', auth('teacher'), asyncH(async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const title = String(req.body?.title || '').trim().slice(0, 60);
  if (!title) return res.status(400).json({ error: '请输入作业标题' });
  const courseId = Number(req.body?.courseId || 0);
  const bound = await q1('SELECT 1 AS x FROM integration_class_course WHERE class_id=? AND course_id=?', [classId, courseId]);
  if (!bound) return res.status(400).json({ error: '请选择本班级已绑定的课程' });
  const rawPass = Number(req.body?.passScore);
  const passScore = Number.isFinite(rawPass) ? Math.min(100, Math.max(0, Math.round(rawPass))) : 60;
  const deadline = normDeadline(req.body?.deadline);
  if (deadline === undefined) return res.status(400).json({ error: '截止时间格式不正确' });
  const content = String(req.body?.content || '').trim().slice(0, 5000);
  const r = await q(
    'INSERT INTO integration_homework (class_id, course_id, teacher_id, title, content, deadline, pass_score) VALUES (?,?,?,?,?,?,?)',
    [classId, courseId, req.user.uid, title, content, deadline, passScore]);
  const hwId = r.insertId;
  await q(
    'INSERT IGNORE INTO integration_task_point (class_id, course_id, source, source_id, title) VALUES (?,?,?,?,?)',
    [classId, courseId, 'integration_homework', hwId, `作业及格：${title}`]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId, courseId, eventType: 'homework_create', payload: { homeworkId: hwId, title, passScore, deadline } });
  const row = await q1('SELECT * FROM integration_homework WHERE id=?', [hwId]);
  res.json({ ok: true, homework: mapHomework(row) });
}));

app.post('/api/teacher/homeworks/:id/status', auth('teacher'), asyncH(async (req, res) => {
  const hwId = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_homework WHERE id=?', [hwId]);
  if (!row) return res.status(404).json({ error: '作业不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const status = String(req.body?.status || '');
  if (!['open', 'closed'].includes(status)) return res.status(400).json({ error: '状态不正确' });
  await q('UPDATE integration_homework SET status=? WHERE id=?', [status, hwId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: row.class_id, courseId: row.course_id || null, eventType: status === 'closed' ? 'homework_close' : 'homework_reopen', payload: { homeworkId: hwId, title: row.title } });
  res.json({ ok: true, status });
}));

app.post('/api/teacher/homeworks/:id/grade', auth('teacher'), asyncH(async (req, res) => {
  const hwId = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_homework WHERE id=?', [hwId]);
  if (!row) return res.status(404).json({ error: '作业不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const userId = Number(req.body?.userId || 0);
  const score = Number(req.body?.score);
  if (!userId) return res.status(400).json({ error: '缺少学员' });
  if (!Number.isInteger(score) || score < 0 || score > 100) return res.status(400).json({ error: '分数需为 0–100 的整数' });
  const comment = String(req.body?.comment || '').trim().slice(0, 500);
  const sub = await q1('SELECT 1 AS x FROM integration_homework_submission WHERE homework_id=? AND user_id=?', [hwId, userId]);
  if (!sub) return res.status(404).json({ error: '该学员尚未提交作业' });
  await q('UPDATE integration_homework_submission SET score=?, comment=?, graded_at=NOW() WHERE homework_id=? AND user_id=?', [score, comment, hwId, userId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: row.class_id, courseId: row.course_id || null, eventType: 'homework_grade', payload: { homeworkId: hwId, title: row.title, userId, score, passed: score >= Number(row.pass_score) } });
  res.json({ ok: true, score, passed: score >= Number(row.pass_score) });
}));

app.delete('/api/teacher/homeworks/:id', auth('teacher'), asyncH(async (req, res) => {
  const hwId = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_homework WHERE id=?', [hwId]);
  if (!row) return res.status(404).json({ error: '作业不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const n = Number((await q1('SELECT COUNT(*) AS n FROM integration_homework_submission WHERE homework_id=?', [hwId]))?.n || 0);
  if (n > 0) return res.status(400).json({ error: '已有学员提交本次作业，不能删除，可选择结束作业' });
  await q('DELETE FROM integration_homework WHERE id=?', [hwId]);
  await q("DELETE FROM integration_task_point WHERE class_id=? AND source='integration_homework' AND source_id=?", [row.class_id, hwId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: row.class_id, eventType: 'homework_delete', payload: { homeworkId: hwId, title: row.title } });
  res.json({ ok: true });
}));

app.post('/api/teacher/classes/:id/polls', auth('teacher'), asyncH(async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const question = String(req.body?.question || '').trim().slice(0, 200);
  if (!question) return res.status(400).json({ error: '请输入投票问题' });
  let options = Array.isArray(req.body?.options) ? req.body.options.map((o) => String(o == null ? '' : o).trim().slice(0, 120)) : [];
  while (options.length && !options[options.length - 1]) options.pop();
  if (options.length < 2 || options.some((o) => !o)) return res.status(400).json({ error: '至少填写 2 个非空选项' });
  if (options.length > 6) return res.status(400).json({ error: '最多 6 个选项' });
  const r = await q('INSERT INTO integration_poll (class_id, teacher_id, question, options) VALUES (?,?,?,?)', [classId, req.user.uid, question, JSON.stringify(options)]);
  const pollId = r.insertId;
  await addEvent({ userId: req.user.uid, role: 'teacher', classId, eventType: 'poll_create', payload: { pollId, question, options: options.length } });
  res.json({ ok: true, poll: { id: pollId, classId, question, status: 'open', options: options.map((text) => ({ text, votes: 0, percent: 0 })), totalVotes: 0, myVote: null } });
}));

app.post('/api/teacher/polls/:id/status', auth('teacher'), asyncH(async (req, res) => {
  const pollId = Number(req.params.id);
  const poll = await q1('SELECT * FROM integration_poll WHERE id=?', [pollId]);
  if (!poll) return res.status(404).json({ error: '投票不存在' });
  const own = await classOwnedBy(poll.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const status = String(req.body?.status || '');
  if (!['open', 'closed'].includes(status)) return res.status(400).json({ error: '状态不正确' });
  await q('UPDATE integration_poll SET status=? WHERE id=?', [status, pollId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: poll.class_id, eventType: status === 'closed' ? 'poll_close' : 'poll_reopen', payload: { pollId, question: poll.question } });
  res.json({ ok: true, status });
}));

app.delete('/api/teacher/polls/:id', auth('teacher'), asyncH(async (req, res) => {
  const pollId = Number(req.params.id);
  const poll = await q1('SELECT * FROM integration_poll WHERE id=?', [pollId]);
  if (!poll) return res.status(404).json({ error: '投票不存在' });
  const own = await classOwnedBy(poll.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const n = Number((await q1('SELECT COUNT(*) AS n FROM integration_poll_vote WHERE poll_id=?', [pollId]))?.n || 0);
  if (n > 0) return res.status(400).json({ error: '已有学员参与投票，不能删除，可选择结束投票' });
  await q('DELETE FROM integration_poll WHERE id=?', [pollId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: poll.class_id, eventType: 'poll_delete', payload: { pollId, question: poll.question } });
  res.json({ ok: true });
}));

app.post('/api/teacher/classes/:id/discussions', auth('teacher'), asyncH(async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const title = String(req.body?.title || '').trim().slice(0, 80);
  const content = String(req.body?.content || '').trim().slice(0, 5000);
  if (!title) return res.status(400).json({ error: '请输入讨论标题' });
  const r = await q('INSERT INTO integration_discussion (class_id, user_id, author_role, title, content) VALUES (?,?,?,?,?)', [classId, req.user.uid, 'teacher', title, content]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId, eventType: 'discussion_create', payload: { discussionId: r.insertId, title } });
  res.json({ ok: true, id: r.insertId });
}));

app.get('/api/teacher/discussions/:id', auth('teacher'), asyncH(async (req, res) => {
  const r = await getDiscussionDetail(Number(req.params.id), 'teacher', req.user.uid);
  if (!r.ok) return res.status(r.status).json({ error: r.msg });
  res.json({ discussion: r.discussion });
}));

app.post('/api/teacher/discussions/:id/reply', auth('teacher'), asyncH(async (req, res) => {
  const discId = Number(req.params.id);
  const d = await q1('SELECT * FROM integration_discussion WHERE id=?', [discId]);
  if (!d) return res.status(404).json({ error: '讨论不存在' });
  const own = await classOwnedBy(d.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const content = String(req.body?.content || '').trim().slice(0, 2000);
  if (!content) return res.status(400).json({ error: '请输入回复内容' });
  const r = await q('INSERT INTO integration_discussion_reply (discussion_id, user_id, author_role, content) VALUES (?,?,?,?)', [discId, req.user.uid, 'teacher', content]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: d.class_id, eventType: 'discussion_reply', payload: { discussionId: discId, title: d.title } });
  res.json({ ok: true, id: r.insertId });
}));

app.delete('/api/teacher/discussions/:id', auth('teacher'), asyncH(async (req, res) => {
  const discId = Number(req.params.id);
  const d = await q1('SELECT * FROM integration_discussion WHERE id=?', [discId]);
  if (!d) return res.status(404).json({ error: '讨论不存在' });
  const own = await classOwnedBy(d.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  await q('DELETE FROM integration_discussion_reply WHERE discussion_id=?', [discId]);
  await q('DELETE FROM integration_discussion WHERE id=?', [discId]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: d.class_id, eventType: 'discussion_delete', payload: { discussionId: discId, title: d.title } });
  res.json({ ok: true });
}));

app.post('/api/teacher/classes/:id/signins', auth('teacher'), asyncH(async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const title = String(req.body?.title || '课堂签到').trim().slice(0, 60) || '课堂签到';
  const durationMin = Math.min(60, Math.max(1, Number(req.body?.durationMin || 5)));
  let code;
  for (let i = 0; i < 20; i++) {
    code = randomCode(4);
    const dup = await q1("SELECT 1 AS x FROM integration_signin WHERE code=? AND status='open' AND expires_at > NOW()", [code]);
    if (!dup) break;
  }
  const r = await q(
    'INSERT INTO integration_signin (class_id, teacher_id, title, code, duration_min, expires_at) VALUES (?,?,?,?,?, DATE_ADD(NOW(), INTERVAL ? MINUTE))',
    [classId, req.user.uid, title, code, durationMin, durationMin]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId, eventType: 'signin_start', payload: { signinId: r.insertId, title, code, durationMin } });
  const s = await q1('SELECT * FROM integration_signin WHERE id=?', [r.insertId]);
  const sUrl = signinUrl(s.code);
  res.json({ signin: { id: s.id, title: s.title, code: s.code, status: s.status, durationMin: s.duration_min, createdAt: s.created_at, expiresAt: s.expires_at, records: [], signedCount: 0, active: true, signinUrl: sUrl, qrDataUrl: await qrDataUrl(sUrl) } });
}));

app.post('/api/teacher/signins/:id/close', auth('teacher'), asyncH(async (req, res) => {
  const s = await q1('SELECT * FROM integration_signin WHERE id=?', [Number(req.params.id)]);
  if (!s) return res.status(404).json({ error: '签到不存在' });
  const own = await classOwnedBy(s.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  await q("UPDATE integration_signin SET status='closed', closed_at=NOW() WHERE id=?", [s.id]);
  await addEvent({ userId: req.user.uid, role: 'teacher', classId: s.class_id, eventType: 'signin_close', payload: { signinId: s.id, count: (await q1('SELECT COUNT(*) AS n FROM integration_signin_record WHERE signin_id=?', [s.id])).n } });
  res.json({ ok: true });
}));

app.get('/api/teacher/signins/:id', auth('teacher'), asyncH(async (req, res) => {
  const s = await q1('SELECT * FROM integration_signin WHERE id=?', [Number(req.params.id)]);
  if (!s) return res.status(404).json({ error: '签到不存在' });
  const own = await classOwnedBy(s.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const records = await q(
    `SELECT r.user_id, u.name, u.email, r.signed_at FROM integration_signin_record r
       JOIN users u ON u.id=r.user_id WHERE r.signin_id=? ORDER BY r.signed_at`, [s.id]);
  res.json({
    signin: {
      id: s.id, title: s.title, code: s.code, status: s.status, classId: s.class_id,
      durationMin: s.duration_min, createdAt: s.created_at, expiresAt: s.expires_at,
      active: s.status === 'open' && new Date(s.expires_at).getTime() > Date.now(),
      records, signedCount: records.length,
    },
  });
}));

app.post('/api/teacher/classes/:id/pick', auth('teacher'), asyncH(async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const count = Math.min(5, Math.max(1, Number(req.body?.count || 1)));
  const members = await q('SELECT u.id, u.name, u.email FROM integration_class_member m JOIN users u ON u.id=m.user_id WHERE m.class_id=?', [classId]);
  if (!members.length) return res.status(400).json({ error: '班级里还没有学员' });
  const shuffled = [...members].sort(() => Math.random() - 0.5).slice(0, Math.min(count, members.length));
  await addEvent({ userId: req.user.uid, role: 'teacher', classId, eventType: 'random_pick', payload: { picked: shuffled.map((p) => p.name) } });
  res.json({ picked: shuffled });
}));

app.get('/api/teacher/events', auth('teacher'), asyncH(async (req, res) => {
  const limit = Math.min(100, Number(req.query.limit || 30));
  res.json({ events: await recentEvents({ limit }) });
}));

// ---- 静态前端 ----
const WEB_DIR = path.join(__dirname, '..', '..', 'web');
app.use(express.static(WEB_DIR, { index: 'index.html', maxAge: 0 }));
app.get(['/', '/login', '/student', '/teacher', '/class/*'], (req, res) => res.sendFile(path.join(WEB_DIR, 'index.html')));

app.use((err, req, res, next) => {
  console.error('[hub] error:', err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: '服务器内部错误：' + (err.message || 'unknown') });
});

(async () => {
  await ensureSchema();
  http.createServer(app).listen(PORT, '0.0.0.0', () => {
    console.log(`[hub] integration service listening on :${PORT}`);
  });
})().catch((e) => {
  console.error('[hub] start failed:', e);
  process.exit(1);
});