const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { normalizeImportQuestion, parseQuestionText, questionsToRows, normType, parseAnswer } = require('../src/question-io');
const { mailConfig } = require('../src/mail');
const { heuristicScan } = require('../src/virus-scan');

const root = path.join(__dirname, '..');
const repo = path.join(root, '..', '..');
const web = (...p) => path.join(repo, 'integration', 'web', ...p);
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');

test('v1.2.0 版本号与 PWA 缓存统一', () => {
  assert.equal(JSON.parse(read('package.json')).version, '1.6.2');
  assert.equal(JSON.parse(fs.readFileSync(path.join(repo, 'apps', 'ai-engine', 'package.json'), 'utf8')).version, '1.6.2');
  assert.equal(JSON.parse(fs.readFileSync(path.join(repo, 'apps', 'ai-engine', 'package.json'), 'utf8')).version, '1.6.2');
  const sw = fs.readFileSync(web('sw.js'), 'utf8');
  assert.ok(sw.includes('studyflow-v1.6.2-1'));
  for (const f of ['/v12.js', '/v12.css']) assert.ok(sw.includes(f), `SW 缺少 ${f}`);
  const html = fs.readFileSync(web('index.html'), 'utf8');
  assert.ok(html.includes('/v12.css'));
  assert.ok(fs.readFileSync(web('app.js'), 'utf8').includes("from './v12.js'"));
});

test('v1.2.0 数据库 schema v2 新表与补列存在', () => {
  const src = read('src', 'index.js') + read('src', 'schema.js');
  for (const t of ['integration_password_reset', 'integration_teacher_invite', 'integration_department', 'integration_audit_log', 'integration_teacher_course', 'integration_teacher_chapter', 'integration_teacher_lesson', 'integration_course_question', 'integration_course_answer', 'integration_lesson_note', 'integration_study_time', 'integration_certificate', 'integration_class_group', 'integration_class_group_member', 'integration_homework_extension', 'integration_homework_review', 'integration_live_message', 'integration_live_attendance', 'integration_live_question', 'integration_live_answer', 'integration_direct_message', 'integration_ai_usage']) {
    assert.ok(src.includes(t), `缺少表 ${t}`);
  }
  assert.equal(src.includes("SCHEMA_VERSION = '3'") || src.includes('SCHEMA_VERSION = "3"'), true);
  for (const col of ['grade_weights_json', 'qr_dynamic', 'late_policy', 'annotations_json', 'rubric_scores_json', 'email_enabled', 'storage_driver']) assert.ok(src.includes(col), `缺少补列 ${col}`);
});

test('v1.2.0 后端路由模块挂载且关键端点齐全', () => {
  const src = read('src', 'v12-routes.js');
  for (const r of ['/api/admin/overview', '/api/teacher/courses/self', '/api/student/self-courses', '/api/student/certificates', '/api/certificates/:code/verify', '/api/courses/:courseId/questions', '/api/student/obe', '/api/teacher/classes/:id/gradebook', '/api/teacher/classes/:id/questions/import', '/api/teacher/classes/:id/groups/auto', '/api/student/homeworks/:id/reviews', '/api/teacher/homeworks/:id/extensions', '/api/teacher/signins/:id/qr', '/api/teacher/signins/:id/summary', '/api/live/:id/messages', '/api/live/:id/heartbeat', '/api/teacher/live/:id/questions', '/api/messages/contacts', '/api/messages/send', '/api/messages/attachments/:id', '/api/assistant/ocr', '/api/assistant/usage', '/api/settings/email-pref', '/api/metrics']) assert.ok(src.includes(r), `缺少路由 ${r}`);
  const idx = read('src', 'index.js');
  for (const r of ['/api/auth/register', '/api/auth/forgot-password', '/api/auth/reset-password', '/api/auth/change-password', '/api/learn/quiz-event', '/api/learn/time', '/api/health/details']) assert.ok(idx.includes(r), `index.js 缺少路由 ${r}`);
  assert.ok(idx.includes('registerV12Routes(app,'));
  assert.ok(idx.includes("app.get('/api/health'") && idx.includes('schemaVersion'));
  // 公开 health 不泄露内部细节
  const healthStart = idx.indexOf("app.get('/api/health'");
  const detailsStart = idx.indexOf("app.get('/api/health/details'", healthStart);
  const healthBlock = idx.slice(healthStart, detailsStart);
  assert.ok(!healthBlock.includes('sandbox') && !healthBlock.includes('storageInfo()') && !healthBlock.includes('clamav'));
});

test('v1.2.0 账号安全与数据一致性代码路径', () => {
  const idx = fs.readdirSync(path.join(__dirname, '..', 'src')).filter((f) => f.endsWith('.js')).map((f) => read('src', f)).join('\n') + read('src', 'session.js');
  for (const marker of ['agree', 'validEmail', 'integration_password_reset', 'mergeBuiltinProgress', 'collectKpSamples', 'builtin_quiz_submit', 'integration_study_time', 'searchExternal', 'integration_ai_usage', 'qrToken', 'verifySigninQrToken', 'rubric_scores_json', 'annotations_json']) assert.ok(idx.includes(marker), `缺少 ${marker}`);
  assert.ok(idx.includes('secure: isHttps') || idx.includes('secure: true') || idx.includes('secure: isSecure'), 'Cookie 未设置 Secure');
  assert.ok(idx.includes("rateLimit") || idx.includes('loginLimiter'));
});

test('v1.2.0 题库导入导出解析内核', () => {
  assert.equal(normType('单选'), 'single'); assert.equal(normType('multiple'), 'multiple'); assert.equal(normType('判断'), 'judge'); assert.equal(normType('填空'), 'fill'); assert.equal(normType('计算'), 'calc'); assert.equal(normType('编程'), 'code');
  assert.deepEqual(parseAnswer({ type: 'multiple', answer: 'A,C' }), [0, 2]);
  assert.deepEqual(parseAnswer({ type: 'judge', answer: '对' }), [0]);
  assert.deepEqual(parseAnswer({ type: 'single', answer: 'B' }), [1]);
  const a = normalizeImportQuestion({ type: 'single', stem: '1+1=?', options: ['1', '2', '3'], answer: 'B', analysis: '基础', knowledgePoint: '加法', difficulty: 'easy' });
  assert.equal(a.ok, true); assert.equal(a.question.type, 'single'); assert.deepEqual(a.question.answer, [1]); assert.equal(a.question.options.length, 3);
  assert.equal(normalizeImportQuestion({ type: 'single', stem: 'x', options: ['a', 'b'], answer: 'C' }).ok, false);
  assert.equal(normalizeImportQuestion({ type: 'single', stem: 'x', options: ['a'], answer: 'A' }).ok, false);
  const text = '单选：Python 中列表用什么括号？\nA. 小括号\nB. 方括号\nC. 花括号\n答案：B\n解析：列表用 []\n\n填空：2 的 3 次方是多少？\n答案：8';
  const parsed = parseQuestionText(text);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].ok, true); assert.equal(parsed[0].question.type, 'single'); assert.deepEqual(parsed[0].question.answer, [1]);
  assert.equal(parsed[1].ok, true); assert.equal(parsed[1].question.type, 'fill');
  const rows = questionsToRows([a.question]);
  assert.ok(Array.isArray(rows) && rows.length === 1 && rows[0][0] === '单选');
});

test('v1.2.0 内置课程 8 门 45 节，新中阶课结构完整', async () => {
  const { BUILTIN_COURSES } = await import('file://' + web('builtin-courses.js'));
  assert.equal(BUILTIN_COURSES.length, 8);
  assert.equal(BUILTIN_COURSES.reduce((n, c) => n + c.lessons.length, 0), 45);
  for (const id of ['ml-advanced', 'dl-engineering']) {
    const c = BUILTIN_COURSES.find((x) => x.id === id); assert.ok(c, `缺少 ${id}`);
    assert.equal(c.lessons.length, 7);
    assert.ok(c.graph.nodes.length >= 7 && c.graph.edges.length >= 6);
    for (const l of c.lessons) {
      assert.ok(l.intro && l.keyPoints.length >= 3);
      assert.ok(l.sections.length >= 2);
      assert.ok(l.quiz.length >= 2);
      for (const q of l.quiz) {
        assert.equal(q.optionFeedback.length, q.options.length); assert.equal(q.optionFeedback[q.answer], '');
        q.options.forEach((_, i) => { if (i !== q.answer) assert.ok(String(q.optionFeedback[i] || '').trim().length >= 8); });
        assert.ok(q.hints.length >= 2);
      }
    }
  }
});

test('v1.2.0 前端扩展文件存在且关键入口接入', () => {
  const v12 = fs.readFileSync(web('v12.js'), 'utf8'); const app = fs.readFileSync(web('app.js'), 'utf8'); const css = fs.readFileSync(web('v12.css'), 'utf8');
  for (const m of ['reset-password', '/messages', '/admin', '/teacher/studio', '/self-course', '/my-certs', '/obe', 'certificate', 'openOcr', 'openUsage', 'afterTeacherClass', 'afterStudentHomework', 'afterLivePage', 'quizEvent', 'mountLessonExtras']) {
    assert.ok(v12.includes(m) || (m === 'quizEvent' && app.includes('quizEvent')), `v12.js 缺少 ${m}`);
  }
  for (const m of ['initV12', 'v12.route()', 'v12.enhanceTopbar()', 'v12.afterLearnLesson', 'v12.afterStudentClass', 'v12.afterStudentHome', 'v12.afterStudentHomework', 'v12.afterTeacherClass', 'v12.afterLivePage', 'v12.afterAssistant', 'v12.bindLogin', 'v12.quizEvent', 'qrToken']) assert.ok(app.includes(m), `app.js 缺少接入 ${m}`);
  assert.ok(css.includes('.v12-msg-layout') && css.includes('.topbar-inner') && css.includes('@media (max-width: 800px)'));
  assert.ok(!app.includes('由 PlayEdu、SurveyKing 与自研教学薄层拼成课堂骨架'), '登录页旧技术栈文案未清理');
  assert.ok(!app.includes('4 门原创课程 · 17 节内容'), '登录页旧课程数量未更新');
});

test('v1.2.0 邮件配置安全降级与病毒扫描', () => {
  const oldHost = process.env.SMTP_HOST;
  delete process.env.SMTP_HOST;
  const cfg = mailConfig();
  assert.equal(cfg.configured, false);
  if (oldHost) process.env.SMTP_HOST = oldHost;
  const eicar = Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');
  assert.equal(heuristicScan(eicar, 'x.txt').ok, false);
  assert.equal(heuristicScan(Buffer.from('MZ....'), 'x.exe').ok, false);
  assert.equal(heuristicScan(Buffer.from('hello world'), 'x.txt').ok, true);
});

test('v1.2.0 运维脚本与 CI 入仓', () => {
  for (const f of ['scripts/backup-studyflow.sh', 'scripts/studyflow-healthcheck.sh', 'scripts/ci-studyflow.sh', '.github/workflows/ci.yml']) assert.ok(fs.existsSync(path.join(repo, f)), `缺少 ${f}`);
});
