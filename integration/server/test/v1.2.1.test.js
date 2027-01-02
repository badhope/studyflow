'use strict';
// v1.2.1 代码卫生与模块化：确认大模块已拆出、前端旧外部入口清理、PWA 缓存与版本一致
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const repo = path.resolve(__dirname, '..', '..', '..');
const read = (...p) => fs.readFileSync(path.join(repo, ...p), 'utf8');

test('v1.2.1 后端模块化：schema/session/v12-files 独立成模块', () => {
  const idx = read('integration/server/src/index.js');
  assert.ok(!idx.includes('async function ensureSchema()'), 'index.js 仍内联 ensureSchema');
  assert.ok(!idx.includes('function signSession('), 'index.js 仍内联会话签名');
  assert.ok(!idx.includes('async function saveV12File('), 'index.js/v12 仍内联文件存取');
  for (const f of ['schema.js', 'session.js', 'v12-files.js']) assert.ok(fs.existsSync(path.join(repo, 'integration/server/src', f)), `缺少模块 ${f}`);
  const schema = read('integration/server/src/schema.js');
  assert.ok(schema.includes('function createSchema') && schema.includes('integration_schema_meta') && schema.includes('SCHEMA_VERSION'));
  const session = read('integration/server/src/session.js');
  assert.ok(session.includes('function createSession') && session.includes('httpOnly: true') && session.includes('secure: true') && session.includes("algorithms: ['HS256']"));
  const files = read('integration/server/src/v12-files.js');
  assert.ok(files.includes('function createV12Files') && files.includes('Accept-Ranges') && files.includes('Readable.fromWeb'));
  assert.ok(idx.includes("require('./schema')") && idx.includes("require('./session')"));
  assert.ok(read('integration/server/src/v12-routes.js').includes("require('./v12-files')"));
});

test('v1.2.1 前端模块化：utils/ai-render 抽取并接入', () => {
  const app = read('integration/web/app.js');
  assert.ok(app.includes("from './utils.js'") && app.includes("from './ai-render.js'"));
  assert.ok(!app.includes('function renderAiMarkdown(src) {'), 'app.js 仍内联 AI Markdown 渲染');
  const utils = read('integration/web/utils.js');
  for (const name of ['esc', '$', '$$', 'pad', 'parseDate', 'fmtClock', 'fmtDateTime', 'fmtDur', 'fmtDurShort', 'greeting', 'todayText', 'initial']) assert.ok(utils.includes(`export const ${name}`), `utils.js 缺少导出 ${name}`);
  const ai = read('integration/web/ai-render.js');
  assert.ok(ai.includes('createAiMarkdownRenderer') && ai.includes('DOMPurify.sanitize') && ai.includes('SFMATH'));
  const sw = read('integration/web/sw.js');
  assert.ok(sw.includes('/utils.js') && sw.includes('/ai-render.js') && sw.includes('studyflow-v1.7.0-1'));
});

test('v1.2.1 旧外部入口与旧品牌文案清理', () => {
  const app = read('integration/web/app.js');
  const v12 = read('integration/web/v12.js');
  for (const stale of ['state.links', '学习端 ↗', '手机 H5 ↗', '考试系统 ↗', 'SurveyKing', '绑定 PlayEdu 课程', 'PC 学习端 · 看课']) assert.ok(!app.includes(stale), `app.js 仍残留旧入口/文案：${stale}`);
  assert.ok(!v12.includes('state.links'), 'v12.js 仍引用已移除的 state.links');
  const idx = read('integration/server/src/index.js');
  assert.ok(!idx.includes('const LINKS = {') && !idx.includes('links: LINKS'), '后端仍在返回旧外部入口 LINKS');
  for (const internal of ['href="#/learn"', 'href="#/admin"', 'href="#/teacher/studio"', 'href="#/resources"']) assert.ok(app.includes(internal), `缺少站内入口 ${internal}`);
});

test('v1.2.1 版本号统一 1.2.1', () => {
  assert.equal(JSON.parse(read('integration/server/package.json')).version, '1.7.0');
  assert.equal(JSON.parse(read('apps/ai-engine/package.json')).version, '1.7.0');
  assert.equal(JSON.parse(read('integration/server/package-lock.json')).version, '1.7.0');
  assert.equal(JSON.parse(read('apps/ai-engine/package-lock.json')).version, '1.7.0');
});
