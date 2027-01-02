const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const webRead = (f) => fs.readFileSync(path.join(root, '..', 'web', f), 'utf8');

test('v1.0.0 服务端：错题本/学习计划/AI 资源/考试/课堂/作业/搜索与通知路由齐全', () => {
  const src = fs.readdirSync(path.join(root, 'src')).filter((f) => f.endsWith('.js')).map((f) => read('src', f)).join('\n');
  for (const marker of [
    '/api/student/study-plan', '/api/student/wrong-book/:id/restore', '/api/student/practice/generate',
    '/api/assistant/favorites', '/api/teacher/resources/:id/index', '/api/teacher/exams/:id/similarity',
    '/api/teacher/classes/:id/recap', '/api/teacher/signins/:id/remind',
    '/api/srs/on_dvr', '/api/files/:id/preview', '/api/teacher/homeworks/:id/submissions.zip',
    '/api/teacher/homeworks/:id/ai-suggest', '/api/search', '/api/notifications', '/api/app/version',
  ]) assert.ok(src.includes(marker), `缺少路由 ${marker}`);
  assert.ok(src.includes('integration_exam_settings') && src.includes('shuffle_questions'));
  assert.ok(src.includes('integration_homework_submission_history'));
  assert.ok(src.includes('rubric_json'));
  assert.ok(src.includes('codeSandboxIsolation'));
});

test('v1.0.0 前端：2D 实验/术语表/新页面与 SW 预缓存', () => {
  const app = webRead('app.js');
  for (const marker of ['renderReviewPage', 'renderTargetedPractice', 'openSearchPalette', 'openNotifCenter', 'checkAppUpdate', 'openReplayModal']) {
    assert.ok(app.includes(marker), `缺少 ${marker}`);
  }
  const sw = webRead('sw.js');
  assert.ok(sw.includes('studyflow-v1.7.0-1'));
  for (const f of ['/dl-extra-labs.js', '/glossary.js', '/vendor-loader.js', '/arch-estimator.js', '/ml-labs.js']) assert.ok(sw.includes(f), `SW 缺少 ${f}`);
  const lab = webRead('dl-extra-labs.js');
  assert.ok(lab.includes('setupRealTfLab') && lab.includes('realtf'));
  const html = webRead('index.html');
  assert.ok(html.includes('/app.js'), '首页缺少模块入口 app.js');
});

test('v1.0.0 沙箱隔离信息如实返回', () => {
  const sb = require('../src/code-sandbox.js');
  const info = sb.sandboxIsolationInfo();
  assert.ok(['prlimit', 'basic', 'bwrap+prlimit', 'userns+pid+net+ipc+uts+prlimit'].includes(info.mode));
  assert.equal(typeof info.namespaces, 'boolean');
  assert.ok(info.note.length > 5);
});

test('v1.3.0 版本号统一为 1.3.0', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.version, '1.7.0');
  const aiPkg = JSON.parse(fs.readFileSync(path.join(root, '..', '..', 'apps', 'ai-engine', 'package.json'), 'utf8'));
  assert.equal(aiPkg.version, '1.7.0');
  assert.ok(read('src', 'index.js').includes("require('../package.json').version"));
});
