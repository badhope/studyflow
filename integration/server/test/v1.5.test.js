'use strict';
// v1.5.0 缺陷扫描修复与成熟依赖替换回归测试
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const repo = path.resolve(__dirname, '..', '..', '..');
const read = (...p) => fs.readFileSync(path.join(repo, ...p), 'utf8');

test('v1.5.0 题库纯函数：代码题常量导出、判断题布尔/字符串口径一致、计算题对象参考答案', () => {
  const qu = require('../src/question-utils');
  assert.equal(qu.CODE_DEFAULT_LANGUAGE, 'python');
  assert.equal(typeof qu.CODE_DEFAULT_TIME_MS, 'number');
  assert.equal(typeof qu.CODE_DEFAULT_MEMORY_MB, 'number');
  assert.equal(qu.normalizeStoredQuestion({ type: 'judge', answer: true }).answer, 0);
  assert.equal(qu.normalizeStoredQuestion({ type: 'judge', answer: false }).answer, 1);
  assert.equal(qu.normalizeStoredQuestion({ type: 'judge', answer: 'true' }).answer, 0);
  assert.equal(qu.normalizeStoredQuestion({ type: 'judge', answer: 'false' }).answer, 1);
  assert.equal(qu.normalizeStoredQuestion({ type: 'judge', answer: 1 }).answer, 1);
  assert.ok(!qu.examReferenceText({ type: 'calc', answer: { value: 3.14, tolerance: 0.02 } }).includes('[object Object]'));
  // 空答案不能被 Number(null/空串)=0 静默当成 A / 正确
  assert.ok(qu.normalizeQuestionItem({ type: 'single', stem: 'x', options: ['a', 'b'], answer: null }).error);
  assert.ok(qu.normalizeQuestionItem({ type: 'single', stem: 'x', options: ['a', 'b'], answer: '' }).error);
  assert.ok(qu.normalizeQuestionItem({ type: 'judge', stem: 'x', answer: null }).error);
  assert.ok(qu.normalizeQuestionItem({ type: 'multiple', stem: 'x', options: ['a', 'b', 'c'], answer: [null, 1] }).error);
});

test('v1.5.0 题库导入导出：计算题 value|tolerance 可回读、全角分隔符、文本题内联选项与特殊字符选项', () => {
  const io = require('../src/question-io');
  const calc = io.normalizeImportQuestion({ type: 'calc', stem: '圆周率', answer: '3.14|0.02' }, 0);
  assert.equal(calc.ok, true);
  assert.deepEqual(calc.question.answer, { value: 3.14, tolerance: 0.02 });
  assert.equal(io.normalizeImportQuestion({ type: 'single', stem: 'x', options: 'a|b', answer: '' }, 0).ok, false);
  assert.equal(io.normalizeImportQuestion({ type: 'multiple', stem: 'x', options: 'a|b|c', answer: ',' }, 0).ok, false);
  assert.equal(io.normalizeImportQuestion({ type: 'multiple', stem: 'x', options: 'a|b|c', answer: 'A' }, 0).ok, false);
  const fill = io.normalizeImportQuestion({ type: 'fill', stem: '水的化学式', answer: 'H2O｜H₂O' }, 1);
  assert.deepEqual(fill.question.answer, ['H2O', 'H₂O']);
  const inline = io.parseQuestionText('单选：1+1=? A. 1 B. 2\n答案：B');
  assert.equal(inline.length, 1);
  assert.equal(inline[0].ok, true);
  assert.equal(inline[0].question.stem, '1+1=?');
  assert.deepEqual(inline[0].question.options, ['1', '2']);
  assert.deepEqual(inline[0].question.answer, [1]);
  const special = io.parseQuestionText('单选：计算 (a+b) 的值\nA. (a+b)\nB. a-b\n答案：A');
  assert.equal(special[0].ok, true);
  assert.deepEqual(special[0].question.options, ['(a+b)', 'a-b']);
  const multi = io.parseQuestionText('多选：哪些是质数\nA. 2\nB. 3\nC. 4\n答案：A,B\n解析：2 和 3');
  assert.equal(multi[0].ok, true);
  assert.deepEqual(multi[0].question.answer, [0, 1]);
  assert.equal(multi[0].question.analysis, '2 和 3');
});

test('v1.5.0 安全与一致性：课程问答 GET 鉴权、私信仅同班师生、推送/通知偏好按角色隔离', () => {
  const v12 = read('integration/server/src/v12-routes.js');
  const getQa = v12.slice(v12.indexOf("app.get('/api/courses/:courseId/questions'"), v12.indexOf("app.post('/api/courses/:courseId/questions'"));
  assert.ok(getQa.includes('builtinOrSelfAccess(courseId, req.user)'), '课程问答 GET 未校验访问权限');
  assert.ok(v12.includes('async function canMessage(me, otherRole, otherId)'));
  assert.ok(v12.includes("只能给同班级的师生发送私信") && v12.includes("只能查看同班级师生的私信"));
  assert.ok(v12.includes("emailEnabled(`${toRole}:${toId}`)"));
  assert.ok(v12.includes("require('csv-parse/sync')") && !v12.includes('let row = [], cur = \'\', inQ = false'), 'CSV 仍使用手写解析器');
  assert.ok(v12.includes("if (ext === '.xls')") && !v12.includes('暂不支持旧版 .xls'), '旧版 .xls 支持回退');
  const idx = fs.readdirSync(path.join(repo, 'integration/server/src')).filter((f) => f.endsWith('.js')).map((f) => read('integration/server/src', f)).join('\n');
  assert.ok(idx.includes("SELECT DISTINCT user_id FROM integration_push_subscription WHERE role='student'"));
  assert.ok(idx.includes('parseDateTime, dbTimeMs,'));
  const push = read('integration/server/src/push-service.js');
  assert.ok(push.includes("WHERE role=? AND user_id IN") && push.includes("integration_notification_pref WHERE role=? AND user_id IN"));
  const schema = read('integration/server/src/schema.js');
  assert.ok(schema.includes('PRIMARY KEY (user_id, role)') && schema.includes("DROP PRIMARY KEY, ADD PRIMARY KEY (user_id, role)"));
  assert.ok(schema.includes('PRIMARY KEY (user_id, role, notif_key)') && schema.includes("ADD PRIMARY KEY (user_id, role, notif_key)"));
});

test('v1.5.0 时区、外部搜索去标签与 SW 预缓存', () => {
  const v12 = read('integration/server/src/v12-routes.js');
  const webV12 = read('integration/web/v12.js');
  assert.ok(v12.includes("dt.format('YYYY-MM-DD HH:mm:ss')"), '延期时间未按北京时间解析存储');
  assert.ok(!webV12.includes('toISOString().slice(0, 19)'), '前端仍在把 datetime-local 转成 UTC');
  const { stripHtml } = require('../src/external-search');
  assert.equal(stripHtml('<p>Hello &amp; <b>world</b><script>alert(1)</script> <a href="x">链接</a></p>'), 'Hello & world 链接');
  const sw = read('integration/web/sw.js');
  assert.ok(sw.includes("studyflow-v1.7.0-1"));
  for (const p of ['/vendor/eventsource-parser/index.js', '/vendor/eventsource-parser/parse.js', '/vendor/eventsource-parser/errors.js']) assert.ok(sw.includes(`'${p}'`), `SW 预缓存缺少 ${p}`);
});

test('v1.5.0 学习进度同步：首次失败可重试、并发去重、切换账号丢弃过期响应', async () => {
  const src = read('integration/web/learn-store.js');
  const tmp = path.join(os.tmpdir(), `studyflow-learn-store-${process.pid}-${Date.now()}.mjs`);
  fs.writeFileSync(tmp, src);
  const { createLearnStore } = await import(pathToFileURL(tmp).href);
  const storeMap = new Map();
  global.localStorage = {
    getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
    setItem: (k, v) => { storeMap.set(k, String(v)); },
  };
  try {
    let me = { role: 'student', id: 1 };
    const sessionState = {};
    let calls = 0; let fail = true;
    const store = createLearnStore({
      getMe: () => me, sessionState,
      api: async () => { calls += 1; if (fail) throw new Error('offline'); return { items: { c1: { done: [1, 2], visited: [1], last: 1 } } }; },
      labsForLesson: () => [], labsForMlCourse: () => [], DL_LAB_GROUPS: [], DL_TOTAL_LABS: 0, ML_LAB_GROUPS: [], countMlLabs: () => 0,
    });
    assert.equal(store.normalizeLearnRecord({ last: null }).last, null, 'last:null 不应被 Number(null) 变成 0');
    assert.equal(store.mergeLearnRecords({ last: 5 }, { done: [1] }).last, 5, '远端无 last 时不应覆盖本地 last');
    assert.equal(await store.hydrateLearnProgressFromServer(), false);
    assert.equal(sessionState.learnHydratedFor, undefined, '首次失败不应标记已同步');
    fail = false;
    const changed = await store.hydrateLearnProgressFromServer();
    assert.equal(changed, true);
    assert.equal(calls, 2, '失败后应重试');
    assert.equal(sessionState.learnHydratedFor, 'student_1');
    assert.equal(await store.hydrateLearnProgressFromServer(), false);
    assert.equal(calls, 2, '已同步后不再重复请求');

    // 并发去重
    me = { role: 'student', id: 2 };
    let release; let inflightCalls = 0;
    const store2 = createLearnStore({
      getMe: () => me, sessionState: {},
      api: () => { inflightCalls += 1; return new Promise((resolve) => { release = () => resolve({ items: { c2: { done: [0] } } }); }); },
      labsForLesson: () => [], labsForMlCourse: () => [], DL_LAB_GROUPS: [], DL_TOTAL_LABS: 0, ML_LAB_GROUPS: [], countMlLabs: () => 0,
    });
    const p1 = store2.hydrateLearnProgressFromServer();
    const p2 = store2.hydrateLearnProgressFromServer();
    assert.equal(inflightCalls, 1, '并发调用应共用一个请求');
    release();
    await Promise.all([p1, p2]);

    // 请求期间切换账号：丢弃旧账号数据
    const session3 = {};
    let release3;
    me = { role: 'student', id: 3 };
    const store3 = createLearnStore({
      getMe: () => me, sessionState: session3,
      api: () => new Promise((resolve) => { release3 = () => resolve({ items: { c3: { done: [0] } } }); }),
      labsForLesson: () => [], labsForMlCourse: () => [], DL_LAB_GROUPS: [], DL_TOTAL_LABS: 0, ML_LAB_GROUPS: [], countMlLabs: () => 0,
    });
    const p3 = store3.hydrateLearnProgressFromServer();
    me = { role: 'teacher', id: 3 };
    release3();
    await p3;
    assert.equal(session3.learnHydratedFor, undefined);
    assert.equal(storeMap.has('studyflow_builtin_progress_v1_teacher_3'), false);
  } finally {
    delete global.localStorage;
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
});

test('v1.5.0 学习进度同步：本地离线进度（服务端无记录）回传落库', async () => {
  const src = read('integration/web/learn-store.js');
  const tmp = path.join(os.tmpdir(), `studyflow-learn-store-sync-${process.pid}-${Date.now()}.mjs`);
  fs.writeFileSync(tmp, src);
  const { createLearnStore } = await import(pathToFileURL(tmp).href);
  const storeMap = new Map([['studyflow_builtin_progress_v1_student_9', JSON.stringify({ 'deep-learning': { done: [0, 1], visited: [0], last: 1 } })]]);
  global.localStorage = {
    getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
    setItem: (k, v) => { storeMap.set(k, String(v)); },
  };
  try {
    const pushes = [];
    const sessionState = {};
    let me = { role: 'student', id: 9 };
    const store = createLearnStore({
      getMe: () => me, sessionState,
      api: async (path, opts) => { if (opts && opts.method === 'POST') { pushes.push(opts.body); return { ok: true }; } return { items: {} }; },
      labsForLesson: () => [], labsForMlCourse: () => [], DL_LAB_GROUPS: [], DL_TOTAL_LABS: 0, ML_LAB_GROUPS: [], countMlLabs: () => 0,
    });
    await store.hydrateLearnProgressFromServer();
    assert.equal(pushes.length, 1);
    assert.equal(pushes[0].courseId, 'deep-learning');
    assert.deepEqual(pushes[0].progress.done, [0, 1]);
    assert.equal(sessionState.learnHydratedFor, 'student_9');
  } finally {
    delete global.localStorage;
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
});

test('v1.5.0 前端退出清理与版本号统一', () => {
  const app = read('integration/web/app.js');
  const logoutBlock = app.slice(app.indexOf('const logout = async () => {'), app.indexOf('const logout = async () => {') + 260);
  assert.ok(logoutBlock.includes('clearTimer()') && logoutBlock.includes("state.learnHydratedFor = ''"), '教师退出未清理计时器与同步标记');
  assert.equal(JSON.parse(read('integration/server/package.json')).version, '1.7.0');
  assert.equal(JSON.parse(read('apps/ai-engine/package.json')).version, '1.7.0');
  assert.equal(JSON.parse(read('integration/server/package-lock.json')).version, '1.7.0');
  assert.ok(read('apps/ai-engine/src/server.js').includes("ENGINE_VERSION = '1.7.0'"));
  assert.ok(read('integration/server/src/index.js').includes("SCHEMA_VERSION = '3'"));
});
