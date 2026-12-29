const test = require('node:test');
const assert = require('node:assert/strict');
const { composeKnowledgeTracing, traceKnowledgePoint, predictNextCorrect, DEFAULT_PARAMS, buildChronologicalRows, evaluateTemporal } = require('../src/knowledge-tracing');
const { composeMasteryPath, evidenceTypeFor } = require('../src/mastery-path');

test('知识追踪：答对后预测掌握概率上升，答错后下降', () => {
  const now = new Date('2026-12-30T12:00:00Z');
  const good = composeKnowledgeTracing({
    now,
    samples: [
      { name: '反向传播', correct: false, ts: '2026-12-28T10:00:00Z' },
      { name: '反向传播', correct: true, ts: '2026-12-29T10:00:00Z' },
      { name: '反向传播', correct: true, ts: '2026-12-30T09:00:00Z' },
    ],
  });
  const bad = composeKnowledgeTracing({
    now,
    samples: [
      { name: '反向传播', correct: false, ts: '2026-12-29T10:00:00Z' },
      { name: '反向传播', correct: false, ts: '2026-12-30T09:00:00Z' },
    ],
  });
  const g = good.items.find((x) => x.name === '反向传播');
  const b = bad.items.find((x) => x.name === '反向传播');
  assert.ok(g.predictedMastery > b.predictedMastery);
  assert.equal(g.confidence, 'medium');
  assert.ok(g.nextCorrect > 50);
  assert.ok(g.evidence.length === 3);
});

test('知识追踪：未练习知识点保留先验，并给出推荐队列', () => {
  const out = composeKnowledgeTracing({
    now: new Date('2026-12-30T12:00:00Z'),
    samples: [{ name: '损失函数', correct: false, ts: '2026-12-30T09:00:00Z' }],
    allKps: ['损失函数', '注意力机制'],
  });
  assert.equal(out.summary.totalKps, 2);
  assert.equal(out.summary.practiced, 1);
  const unp = out.items.find((x) => x.name === '注意力机制');
  assert.equal(unp.unpracticed, true);
  assert.equal(unp.predictedMastery, Math.round(DEFAULT_PARAMS.pInit * 100));
  assert.ok(out.recommendations.length >= 2);
  assert.ok(out.recommendations.some((r) => r.name === '注意力机制'));
});

test('BKT 单步与遗忘：长时间不复习会衰减', () => {
  const p = predictNextCorrect(0.8, DEFAULT_PARAMS);
  assert.ok(p > 0.7 && p < 0.85);
  const recent = traceKnowledgePoint('注意力机制', [{ correct: true, ts: '2026-12-30T09:00:00Z' }], DEFAULT_PARAMS, new Date('2026-12-30T12:00:00Z').getTime());
  const old = traceKnowledgePoint('注意力机制', [{ correct: true, ts: '2026-11-01T09:00:00Z' }], DEFAULT_PARAMS, new Date('2026-12-30T12:00:00Z').getTime());
  assert.ok(old.predictedMastery < recent.predictedMastery);
});

test('掌握路径：先修检查、下一步、模块检查与到期复习', () => {
  const snapshot = {
    courseId: 'deep-learning', courseTitle: '深度学习核心课',
    nodes: [
      { id: 'n1', name: '神经元与感知机', lesson: 0, lessonTitle: '从感知机到 MLP', state: 'mastered', prerequisites: [], unlocked: true },
      { id: 'n2', name: '激活函数与 MLP', lesson: 0, lessonTitle: '从感知机到 MLP', state: 'learning', prerequisites: ['n1'], unlocked: true },
      { id: 'n3', name: '损失函数', lesson: 1, lessonTitle: '损失函数与反向传播', state: 'todo', prerequisites: ['n1'], unlocked: true },
      { id: 'n4', name: '反向传播', lesson: 1, lessonTitle: '损失函数与反向传播', state: 'todo', prerequisites: ['n2', 'n3'], unlocked: false },
    ],
    edges: [['n1', 'n2'], ['n1', 'n3'], ['n2', 'n4'], ['n3', 'n4']],
  };
  const out = composeMasteryPath({
    snapshot,
    now: new Date('2026-12-30T12:00:00Z'),
    knowledgePoints: [{ name: '反向传播', accuracy: 40 }],
    tracing: { items: [{ name: '反向传播', predictedMastery: 35, attempts: 3, lastAttemptAt: '2026-12-01T09:00:00Z' }] },
  });
  assert.equal(out.next.name, '激活函数与 MLP');
  assert.equal(out.items.find((x) => x.id === 'n4').blocked, true);
  assert.equal(out.steps[0].name, '激活函数与 MLP');
  assert.ok(out.moduleChecks.find((m) => m.lesson === 0).ready === false);
  assert.ok(out.reviews.length === 1);
  assert.equal(evidenceTypeFor('反向传播'), 'procedure');
  assert.equal(evidenceTypeFor('注意力与 Transformer'), 'concept');
  assert.equal(evidenceTypeFor('模型导出与部署'), 'design');
});


test('联合 KT 与评估：严格按时间切分，特征不泄漏未来，AUC 可用', () => {
  const base = Date.parse('2026-12-01T00:00:00Z');
  const samples = Array.from({ length: 30 }, (_, i) => ({
    name: 'KP-A', correct: i % 3 !== 0, ts: base + i * 86400000, difficulty: i % 5 === 0 ? 'hard' : 'medium', eventKey: `e${i}`,
  }));
  const rows = buildChronologicalRows(samples);
  assert.equal(rows.length, 30);
  assert.equal(rows[0].features[1], 0.5, '首题历史正确率应为平滑先验 0.5');
  assert.equal(rows[0].features[3], 0, '首题此前练习次数为 0');
  assert.ok(rows[1].features[4] > 0, '第二题应能看到距上一题的天数');
  const out = evaluateTemporal(samples);
  assert.equal(out.available, true);
  assert.equal(out.trainSize, 21);
  assert.equal(out.testSize, 9);
  assert.ok(out.auc > 0.6);
  assert.ok(out.accuracy >= 0.5);
  const few = evaluateTemporal(samples.slice(0, 4));
  assert.equal(few.available, false);
  assert.match(few.protocol, /时间切分/);
  assert.match(few.reason, /6 条/);
  const comp = composeKnowledgeTracing({ samples, now: new Date('2026-12-30T12:00:00Z') });
  assert.equal(comp.version, 'v0.24.0');
  assert.ok(comp.evaluation && comp.evaluation.available);
});
