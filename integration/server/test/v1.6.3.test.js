'use strict';
// v1.6.3 全站审计修复回归：随堂测验最高分复盘一致性 + 内置课自测知识点准确映射
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const repo = path.resolve(__dirname, '..', '..', '..');
const { getCourse, builtinQuizKnowledgePoint } = require('../src/tutor');

test('v1.6.3 随堂测验复盘答案与最高分摘要保持一致（不再错用最近一次作答）', () => {
  const recap = fs.readFileSync(path.join(repo, 'integration', 'server', 'src', 'recap-routes.js'), 'utf8');
  assert.ok(recap.includes('myAnswers: canReview && best ? best.answers : null'));
  assert.ok(!recap.includes('myAnswers: canReview && latest ? latest.answers : null'));
  const web = fs.readFileSync(path.join(repo, 'integration', 'web', 'app.js'), 'utf8');
  assert.ok(web.includes('以下为最高分答卷与解析'));
  assert.ok(!web.includes('以下为最近一次答卷与解析'));
});

test('v1.6.3 内置课自测知识点按题目映射到真实知识节点', () => {
  const dl = getCourse('deep-learning');
  assert.equal(builtinQuizKnowledgePoint(dl, 0, 0), '激活函数与 MLP');
  assert.equal(builtinQuizKnowledgePoint(dl, 0, 1), '激活函数与 MLP');
  assert.equal(builtinQuizKnowledgePoint(dl, 1, 0), '损失函数');
  assert.equal(builtinQuizKnowledgePoint(dl, 1, 1), '反向传播');
  assert.equal(builtinQuizKnowledgePoint(dl, 2, 0), '过拟合与正则化');
  assert.equal(builtinQuizKnowledgePoint(dl, 2, 1), '优化器 Momentum / Adam');
  // 无知识图谱的课程回退到课时标题，而不是笼统归到课程名
  assert.equal(builtinQuizKnowledgePoint(getCourse('python-start'), 0, 0), '变量与数据类型');
  assert.equal(builtinQuizKnowledgePoint(getCourse('data-literacy'), 2, 1), '图表会说话，也会骗人');
  // 每道自测题声明的节点都必须真实存在于对应课程图谱中
  const graphIds = new Set((dl.graph?.nodes || []).map((n) => n.id));
  for (const lesson of dl.lessons) {
    for (const id of (lesson.quizKps || [])) assert.ok(graphIds.has(id), `未知知识节点 ${id}`);
    assert.equal((lesson.quizKps || []).length, (lesson.quiz || []).length, `「${lesson.title}」quizKps 与题目数量不一致`);
  }
});

test('版本全链路：当前版本号、SW 缓存与 Android versionCode 一致', () => {
  const read = (...p) => fs.readFileSync(path.join(repo, ...p), 'utf8');
  assert.equal(JSON.parse(read('integration/server/package.json')).version, '1.7.0');
  assert.equal(JSON.parse(read('apps/ai-engine/package.json')).version, '1.7.0');
  assert.ok(read('apps/ai-engine/src/server.js').includes("ENGINE_VERSION = '1.7.0'"));
  assert.ok(read('integration/web/sw.js').includes('studyflow-v1.7.0-1'));
  assert.ok(read('scripts/studyflow-healthcheck.sh').includes('STUDYFLOW_EXPECT_VERSION:-1.7.0'));
  assert.ok(read('android/AndroidManifest.xml').includes('android:versionCode="1700"') && read('android/AndroidManifest.xml').includes('android:versionName="1.7.0"'));
});
