'use strict';
const crypto = require('crypto');
const { wechatWorkConfig, sendWeChatWork } = require('./notify-channels');

function registerNotifyRoutes(app, ctx) {
  const { HUB_VERSION, auth, displayTeacher, ensureVapid, fs, path, q, q1, sendPushToUsers } = ctx;
// ================= v0.31.0 全局搜索 / 通知中心 / 版本检测 =================
app.get('/api/search', auth(), async (req, res) => {
  const qStr = String(req.query.q || '').trim().slice(0, 60);
  if (!qStr) return res.json({ groups: [] });
  const like = `%${qStr.replace(/[%_]/g, '\\$&')}%`;
  const role = req.user.role; const uid = req.user.uid;
  let classIds = [];
  if (role === 'teacher') classIds = (await q('SELECT id FROM integration_class WHERE teacher_id=?', [uid])).map((r) => Number(r.id));
  else classIds = (await q('SELECT class_id FROM integration_class_member WHERE user_id=?', [uid])).map((r) => Number(r.class_id));
  const groups = [];
  const addGroup = (label, items) => { if (items && items.length) groups.push({ label, items: items.slice(0, 8) }); };
  const BUILTIN_SEARCH = [
    { id: 'deep-learning', title: '深度学习核心课：从感知机到 Transformer', lessons: ['从感知机到多层感知机', '损失函数与反向传播', '优化器、过拟合与 TensorFlow.js 真实小模型', '卷积神经网络 CNN', 'RNN、注意力与 Transformer', '训练循环与数据管道', '误差分析、调参与模型部署'] },
    { id: 'python-start', title: 'Python 零基础起步', lessons: ['变量与数据类型', '条件与循环', '函数与模块', '列表与字典', '文件读写与异常'] },
    { id: 'ai-study', title: '用 AI 学会学习', lessons: ['提问与提示词', '拆解学习目标', '用 AI 复盘错题', '建立学习计划'] },
    { id: 'data-literacy', title: '数据分析第一课', lessons: ['数据与指标', '描述统计', '可视化与图表', '相关性与因果'] },
  ];
  const ql = qStr.toLowerCase();
  const builtinHits = [];
  for (const bc of BUILTIN_SEARCH) {
    if (bc.title.toLowerCase().includes(ql)) builtinHits.push({ title: bc.title, sub: '内置课程', url: `#/learn/${bc.id}` });
    bc.lessons.forEach((lt, i) => { if (lt.toLowerCase().includes(ql)) builtinHits.push({ title: lt, sub: bc.title.split('：')[0], url: `#/learn/${bc.id}/${i}` }); });
  }
  addGroup('内置课程', builtinHits);
  const classRows = classIds.length ? await q(`SELECT id, name FROM integration_class WHERE id IN (${classIds.map(() => '?').join(',')}) AND name LIKE ? LIMIT 8`, [...classIds, like]) : [];
  addGroup('班级', classRows.map((c) => ({ title: c.name, sub: '进入班级', url: role === 'teacher' ? `#/teacher/class/${c.id}` : `#/student/class/${c.id}` })));
  if (classIds.length) {
    const ph = classIds.map(() => '?').join(',');
    const anns = await q(`SELECT a.id, a.class_id, a.title, a.content FROM integration_announcement a WHERE a.class_id IN (${ph}) AND a.title LIKE ? ORDER BY a.id DESC LIMIT 8`, [...classIds, like]);
    addGroup('公告', anns.map((a) => ({ title: a.title, sub: String(a.content || '').slice(0, 50), url: role === 'teacher' ? `#/teacher/class/${a.class_id}?tab=manage&sec=announce` : `#/student/class/${a.class_id}?tab=notice` })));
    const resRows = await q(`SELECT id, class_id, title, original_name FROM integration_class_resource WHERE class_id IN (${ph}) AND (title LIKE ? OR original_name LIKE ?) ORDER BY id DESC LIMIT 8`, [...classIds, like, like]);
    addGroup('资料', resRows.map((r) => ({ title: r.title, sub: r.original_name, url: role === 'teacher' ? `#/teacher/class/${r.class_id}?tab=manage&sec=resources` : `#/student/class/${r.class_id}?tab=resources` })));
    const discs = await q(`SELECT id, class_id, title FROM integration_discussion WHERE class_id IN (${ph}) AND (title LIKE ? OR content LIKE ?) ORDER BY id DESC LIMIT 8`, [...classIds, like, like]);
    addGroup('讨论', discs.map((d) => ({ title: d.title, sub: '主题讨论', url: role === 'teacher' ? `#/teacher/class/${d.class_id}?tab=interact&sec=discussions` : `#/student/class/${d.class_id}?tab=discuss` })));
    const hws = await q(`SELECT id, class_id, title FROM integration_homework WHERE class_id IN (${ph}) AND title LIKE ? ORDER BY id DESC LIMIT 8`, [...classIds, like]);
    addGroup('作业', hws.map((h) => ({ title: h.title, sub: '作业', url: role === 'teacher' ? `#/teacher/class/${h.class_id}?tab=learn&sec=homework` : `#/student/homework/${h.id}` })));
    const qzs = await q(`SELECT id, class_id, title FROM integration_quiz WHERE class_id IN (${ph}) AND title LIKE ? ORDER BY id DESC LIMIT 8`, [...classIds, like]);
    addGroup('随堂测验', qzs.map((x) => ({ title: x.title, sub: '测验', url: role === 'teacher' ? `#/teacher/class/${x.class_id}?tab=learn&sec=quiz` : `#/student/quiz/${x.id}` })));
    const exs = await q(`SELECT id, class_id, title FROM integration_exam WHERE class_id IN (${ph}) AND title LIKE ? ORDER BY id DESC LIMIT 8`, [...classIds, like]);
    addGroup('考试', exs.map((x) => ({ title: x.title, sub: '正式考试', url: role === 'teacher' ? `#/teacher/class/${x.class_id}?tab=learn&sec=exam` : `#/student/exam/${x.id}` })));
    if (role === 'teacher') {
      const qb = await q(`SELECT id, class_id, title, type FROM integration_question WHERE class_id IN (${ph}) AND title LIKE ? ORDER BY id DESC LIMIT 8`, [...classIds, like]);
      addGroup('题库', qb.map((x) => ({ title: x.title, sub: x.type || '题目', url: `#/teacher/class/${x.class_id}?tab=learn&sec=question-bank` })));
    }
  }
  const coursesRows = await q('SELECT id, title FROM courses WHERE title LIKE ? ORDER BY id DESC LIMIT 8', [like]).catch(() => []);
  addGroup('课程', coursesRows.map((c) => ({ title: c.title, sub: '课程中心', url: '#/learn' })));
  res.json({ groups });
});

async function collectNotifications(user) {
  const uid = user.uid; const role = user.role;
  const items = [];
  if (role === 'student') {
    const rem = await q('SELECT id, class_id, message, read_at, created_at FROM integration_reminder WHERE student_id=? ORDER BY id DESC LIMIT 15', [uid]).catch(() => []);
    for (const r of rem) items.push({ id: `r${r.id}`, type: '提醒', title: '学习提醒', body: r.message, time: r.created_at, read: !!r.read_at, url: r.class_id ? `#/student/class/${r.class_id}` : '#/review' });
    const classIds = (await q('SELECT class_id FROM integration_class_member WHERE user_id=?', [uid])).map((r) => Number(r.class_id));
    if (classIds.length) {
      const anns = await q(`SELECT id, class_id, title, content, created_at FROM integration_announcement WHERE class_id IN (${classIds.map(() => '?').join(',')}) ORDER BY id DESC LIMIT 8`, classIds).catch(() => []);
      for (const a of anns) items.push({ id: `a${a.id}`, type: '公告', title: a.title, body: String(a.content || '').slice(0, 90), time: a.created_at, read: false, url: `#/student/class/${a.class_id}?tab=notice` });
    }
  } else {
    const classes = await q('SELECT id, name FROM integration_class WHERE teacher_id=?', [uid]);
    if (classes.length) {
      const ph = classes.map(() => '?').join(',');
      const anns = await q(`SELECT id, class_id, title, content, created_at FROM integration_announcement WHERE class_id IN (${ph}) ORDER BY id DESC LIMIT 6`, classes.map((c) => c.id)).catch(() => []);
      for (const a of anns) items.push({ id: `a${a.id}`, type: '公告', title: a.title, body: String(a.content || '').slice(0, 90), time: a.created_at, read: false, url: `#/teacher/class/${a.class_id}?tab=manage&sec=announce` });
      const pend = await q(`SELECT h.id, h.class_id, h.title, COUNT(s.user_id) AS n FROM integration_homework h JOIN integration_homework_submission s ON s.homework_id=h.id AND s.score IS NULL WHERE h.class_id IN (${ph}) GROUP BY h.id ORDER BY h.id DESC LIMIT 6`, classes.map((c) => c.id)).catch(() => []);
      for (const p of pend) items.push({ id: `h${p.id}`, type: '待批改', title: p.title, body: `${Number(p.n || 0)} 份提交待批改`, time: new Date().toISOString(), read: false, url: `#/teacher/class/${p.class_id}?tab=manage&sec=homework` });
    }
  }
  const dms = await q('SELECT id, from_role, from_id, content, attachment_name, created_at FROM integration_direct_message WHERE to_role=? AND to_id=? AND read_at IS NULL ORDER BY id DESC LIMIT 10', [role, uid]).catch(() => []);
  for (const d of dms) {
    let sender = '有人';
    if (d.from_role === 'teacher') { const t = await q1('SELECT name FROM admin_users WHERE id=?', [d.from_id]).catch(() => null); sender = displayTeacher(t && t.name); }
    else { const u = await q1('SELECT name FROM users WHERE id=?', [d.from_id]).catch(() => null); sender = (u && u.name) || '学员'; }
    items.push({ id: `dm${d.id}`, type: '私信', title: `${sender} 发来私信`, body: String(d.content || d.attachment_name || '[附件]').slice(0, 90), time: d.created_at, read: false, url: `#/messages?role=${d.from_role}&id=${d.from_id}` });
  }
  const states = await q('SELECT notif_key FROM integration_notification_state WHERE user_id=? AND role=?', [uid, role]).catch(() => []);
  const readSet = new Set(states.map((x) => String(x.notif_key)));
  for (const it of items) if (readSet.has(it.id)) it.read = true;
  items.sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0));
  return { items: items.slice(0, 30), unread: items.filter((x) => !x.read).length };
}

app.get('/api/notifications', auth(), async (req, res) => {
  const data = await collectNotifications(req.user);
  try { const pc = await pushConfigForClient(); data.push = pc; } catch { /* ignore */ }
  res.json(data);
});
app.post('/api/notifications/read', auth(), async (req, res) => {
  const key = String(req.body?.key || '').trim().slice(0, 64);
  if (!key) return res.status(400).json({ error: '缺少通知标识' });
  await q('INSERT IGNORE INTO integration_notification_state (user_id, role, notif_key) VALUES (?,?,?)', [req.user.uid, req.user.role, key]);
  res.json({ ok: true });
});
app.post('/api/notifications/read-all', auth(), async (req, res) => {
  if (req.user.role === 'student') await q('UPDATE integration_reminder SET read_at=NOW() WHERE student_id=? AND read_at IS NULL', [req.user.uid]);
  const data = await collectNotifications(req.user);
  for (const it of data.items) await q('INSERT IGNORE INTO integration_notification_state (user_id, role, notif_key) VALUES (?,?,?)', [req.user.uid, req.user.role, it.id]);
  res.json({ ok: true });
});

// ================= v1.1.0 Web Push（web-push + VAPID 自建密钥） =================
async function pushConfigForClient() {
  const v = await ensureVapid(q);
  return { enabled: true, publicKey: v.publicKey, subject: v.subject, source: v.source };
}
app.get('/api/push/public-key', auth(), async (req, res) => {
  res.json(await pushConfigForClient());
});
app.get('/api/push/status', auth(), async (req, res) => {
  const uid = req.user.uid;
  const role = req.user.role;
  const cfg = await pushConfigForClient();
  const cnt = Number((await q1('SELECT COUNT(*) AS n FROM integration_push_subscription WHERE user_id=? AND role=?', [uid, role]))?.n || 0);
  let pref = await q1('SELECT * FROM integration_notification_pref WHERE user_id=? AND role=?', [uid, role]);
  if (!pref) {
    await q('INSERT IGNORE INTO integration_notification_pref (user_id, role) VALUES (?,?)', [uid, role]);
    pref = await q1('SELECT * FROM integration_notification_pref WHERE user_id=? AND role=?', [uid, role]);
  }
  res.json({
    enabled: cfg.enabled, publicKey: cfg.publicKey, subscribed: cnt,
    channels: { wechatWork: wechatWorkConfig().configured, wechatProvider: 'wechat-work-bot' },
    prefs: { pushEnabled: Number(pref.push_enabled) !== 0, quietEnabled: Number(pref.quiet_enabled) !== 0, quietStart: Number(pref.quiet_start), quietEnd: Number(pref.quiet_end) },
  });
});
app.post('/api/push/subscribe', auth(), async (req, res) => {
  const sub = req.body?.subscription || req.body || {};
  const endpoint = String(sub.endpoint || '').trim();
  const p256dh = String(sub.keys && sub.keys.p256dh || '').trim();
  const authKey = String(sub.keys && sub.keys.auth || '').trim();
  if (!/^https:\/\//.test(endpoint) || endpoint.length > 580 || !p256dh || !authKey) return res.status(400).json({ error: '推送订阅信息不完整' });
  const hash = crypto.createHash('sha256').update(endpoint).digest('hex');
  const ua = String(req.headers['user-agent'] || '').slice(0, 250);
  await q(
    `INSERT INTO integration_push_subscription (user_id, role, endpoint_hash, endpoint, p256dh, auth, user_agent) VALUES (?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE user_id=VALUES(user_id), role=VALUES(role), endpoint=VALUES(endpoint), p256dh=VALUES(p256dh), auth=VALUES(auth), user_agent=VALUES(user_agent), last_seen_at=NOW(3)`,
    [req.user.uid, req.user.role, hash, endpoint, p256dh, authKey, ua]);
  await q('INSERT IGNORE INTO integration_notification_pref (user_id, role) VALUES (?,?)', [req.user.uid, req.user.role]);
  const cnt = Number((await q1('SELECT COUNT(*) AS n FROM integration_push_subscription WHERE user_id=? AND role=?', [req.user.uid, req.user.role]))?.n || 0);
  res.json({ ok: true, subscribed: cnt });
});
app.post('/api/push/unsubscribe', auth(), async (req, res) => {
  const endpoint = String(req.body?.endpoint || '').trim();
  if (endpoint) {
    const hash = crypto.createHash('sha256').update(endpoint).digest('hex');
    await q('DELETE FROM integration_push_subscription WHERE user_id=? AND role=? AND endpoint_hash=?', [req.user.uid, req.user.role, hash]);
  } else {
    await q('DELETE FROM integration_push_subscription WHERE user_id=? AND role=?', [req.user.uid, req.user.role]);
  }
  const cnt = Number((await q1('SELECT COUNT(*) AS n FROM integration_push_subscription WHERE user_id=? AND role=?', [req.user.uid, req.user.role]))?.n || 0);
  res.json({ ok: true, subscribed: cnt });
});
app.post('/api/push/prefs', auth(), async (req, res) => {
  const b = req.body || {};
  const pushEnabled = b.pushEnabled === false || b.pushEnabled === 0 ? 0 : 1;
  const quietEnabled = b.quietEnabled === false || b.quietEnabled === 0 ? 0 : 1;
  const clampHour = (v, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(0, Math.min(23, n)) : d; };
  const qs = clampHour(b.quietStart, 22), qe = clampHour(b.quietEnd, 8);
  await q(
    `INSERT INTO integration_notification_pref (user_id, role, push_enabled, quiet_enabled, quiet_start, quiet_end) VALUES (?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE push_enabled=VALUES(push_enabled), quiet_enabled=VALUES(quiet_enabled), quiet_start=VALUES(quiet_start), quiet_end=VALUES(quiet_end)`,
    [req.user.uid, req.user.role, pushEnabled, quietEnabled, qs, qe]);
  res.json({ ok: true, prefs: { pushEnabled: !!pushEnabled, quietEnabled: !!quietEnabled, quietStart: qs, quietEnd: qe } });
});
app.post('/api/push/test', auth(), async (req, res) => {
  const r = await sendPushToUsers([req.user.uid], { title: '学习不通 · 测试通知', body: 'Web Push 已连接成功；点击通知会打开学习工作台。', url: req.user.role === 'teacher' ? '#/teacher' : '#/student', tag: 'sf-test' }, { q, force: true, role: req.user.role });
  const wechat = await sendWeChatWork({ title: '学习不通 · 测试通知', body: `账号 ${req.user.role === 'teacher' ? '教师' : '学员'}发起了通知通道测试。`, url: 'https://study.badhope.top/' });
  if (!r.sent && r.noSub && !wechat.ok) return res.status(400).json({ error: '当前账号还没有可用的推送订阅，请先开启浏览器通知（微信通道未配置或发送失败）', result: r, wechat });
  res.json({ ok: true, result: r, wechat });
});

app.get('/api/app/version', async (req, res) => {
  let android = { available: false, version: '', size: 0, updatedAt: null, downloadUrl: '/download/studyflow-android.apk' };
  const dlDirs = [path.join(__dirname, '..', 'download'), path.join(__dirname, '..', '..', 'web', 'download')];
  let meta = null;
  for (const d of dlDirs) {
    try {
      const st = await fs.promises.stat(path.join(d, 'studyflow-android.apk'));
      android = { available: true, version: '', size: st.size, updatedAt: st.mtime, downloadUrl: '/download/studyflow-android.apk' };
      try { meta = JSON.parse(await fs.promises.readFile(path.join(d, 'version.json'), 'utf8')); } catch { /* ignore */ }
      break;
    } catch { /* 尝试下一个目录 */ }
  }
  if (meta) android = { ...android, ...meta };
  res.json({ web: { version: HUB_VERSION }, android });
});

};

module.exports = { registerNotifyRoutes };
