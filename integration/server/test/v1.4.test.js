'use strict';
// v1.4.0 代码体检与模块化：题库纯函数拆出、前端进度仓储与重型库按需加载、旧文案清理
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const repo = path.resolve(__dirname, '..', '..', '..');
const read = (...p) => fs.readFileSync(path.join(repo, ...p), 'utf8');

test('v1.4.0 后端题库纯函数拆为 question-utils 模块', () => {
  const idx = read('integration/server/src/index.js');
  const mod = read('integration/server/src/question-utils.js');
  assert.ok(!idx.includes('function normalizeQuestionItem('), 'index.js 仍内联 normalizeQuestionItem');
  assert.ok(!idx.includes('function examLocalAutoCorrect('), 'index.js 仍内联 examLocalAutoCorrect');
  assert.ok(!idx.includes('const QUIZ_TYPE_LABEL'), 'index.js 仍有未使用常量 QUIZ_TYPE_LABEL');
  assert.ok(idx.includes("require('./question-utils')"));
  assert.ok(mod.includes('function normalizeQuestionItem') && mod.includes('function normalizeStoredQuestion') && mod.includes('module.exports'));
  const { normalizeQuestionItem, questionTypeCounts, examLocalAutoCorrect, normalizeDifficulty } = require('../src/question-utils');
  assert.equal(normalizeDifficulty('简单'), 'easy');
  const single = normalizeQuestionItem({ type: 'single', stem: '1+1=?', options: ['1', '2'], answer: 1 });
  assert.equal(single.question.answer, 1);
  const fill = normalizeQuestionItem({ type: 'fill', stem: '2^10=?', answer: '1024|1,024' });
  assert.deepEqual(fill.question.acceptedAnswers, ['1024', '1,024']);
  assert.equal(examLocalAutoCorrect(fill.question, ' 1024 '), true);
  const calc = normalizeQuestionItem({ type: 'calc', stem: 'pi?', answer: '3.14', tolerance: '0.01' });
  assert.equal(examLocalAutoCorrect(calc.question, '3.145'), true);
  assert.equal(examLocalAutoCorrect(calc.question, '3.2'), false);
  assert.deepEqual(questionTypeCounts([single.question, fill.question, calc.question]), { single: 1, multiple: 0, judge: 0, fill: 1, calc: 1, code: 0 });
});

test('v1.4.0 前端学习进度仓储独立成 learn-store 模块', () => {
  const app = read('integration/web/app.js');
  const store = read('integration/web/learn-store.js');
  assert.ok(!app.includes('function normalizeLearnRecord('), 'app.js 仍内联 normalizeLearnRecord');
  assert.ok(!app.includes('function courseProgressStats('), 'app.js 仍内联 courseProgressStats');
  assert.ok(app.includes("from './learn-store.js'") && app.includes('createLearnStore({'));
  assert.ok(store.includes('export function createLearnStore') && store.includes('function mergeLearnRecords') && store.includes('function courseProgressStats'));
});

test('v1.4.0 重型前端库按需加载：首屏不加载 tf/echarts/codemirror/hls/flv', () => {
  const html = read('integration/web/index.html');
  const loader = read('integration/web/vendor-loader.js');
  const app = read('integration/web/app.js');
  const dl = read('integration/web/dl-extra-labs.js');
  const sw = read('integration/web/sw.js');
  for (const lib of ['tf', 'echarts', 'codemirror', 'hls', 'flv']) assert.ok(loader.includes(`${lib}: { src:`), `vendor-loader 缺少 ${lib}`);
  for (const src of ['/vendor/tf.min.js', '/vendor/echarts.min.js', '/vendor/codemirror.bundle.js', '/vendor/hls.min.js', '/vendor/flv.min.js']) {
    assert.ok(!html.includes(src), `index.html 仍首屏加载 ${src}`);
  }
  assert.ok(app.includes("from './vendor-loader.js'") && app.includes("ensureVendor('echarts')") && app.includes("ensureVendor('codemirror')") && app.includes("ensureVendor('tf')") && app.includes("ensureVendor('hls')") && app.includes("ensureVendor('flv')"));
  assert.ok(dl.includes("from './vendor-loader.js'") && dl.includes("ensureVendor('tf')"));
  assert.ok(sw.includes("'/learn-store.js'") && sw.includes("'/vendor-loader.js'"));
  for (const heavy of ['/vendor/tf.min.js', '/vendor/echarts.min.js', '/vendor/codemirror.bundle.js', '/vendor/hls.min.js', '/vendor/flv.min.js']) {
    assert.ok(!sw.includes(`'${heavy}'`), `SW 预缓存仍包含重型库 ${heavy}`);
  }
});

test('v1.4.0 清理用户可见旧品牌与静态资源缓存策略', () => {
  const app = read('integration/web/app.js');
  const css = read('integration/web/app.css');
  assert.ok(!app.includes('卷王答卷'));
  assert.ok(!css.includes('SurveyKing 引擎'));
  const idx = read('integration/server/src/index.js');
  assert.ok(idx.includes("'Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400'"));
  assert.ok(idx.includes("'Cache-Control', 'no-cache'"));
});
