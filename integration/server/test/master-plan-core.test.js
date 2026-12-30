const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const web = (f) => pathToFileURL(path.join(__dirname, '../../web', f)).href;

test('A1 RNN/LSTM/GRU：前向迹、门控与长序列梯度流', async () => {
  const { rnnTrace, rnnGradient, RNN_TOKENS } = await import(web('dl-extra-labs.js'));
  for (const cell of ['rnn', 'lstm', 'gru']) {
    const tr = rnnTrace({ cell, steps: 5 });
    assert.equal(tr.steps, 5);
    assert.equal(tr.trace.length, 5);
    assert.ok(tr.trace.every((s) => Number.isFinite(s.h) && Number.isFinite(s.x)));
    if (cell === 'lstm') assert.ok(tr.trace.every((s) => s.gates && s.gates.f > 0 && s.gates.i > 0 && s.gates.o > 0));
    if (cell === 'gru') assert.ok(tr.trace.every((s) => s.gates.z > 0 && s.gates.r > 0));
  }
  assert.ok(RNN_TOKENS.includes('垫子'));
  const g5 = rnnGradient({ cell: 'rnn', steps: 5 });
  const g20 = rnnGradient({ cell: 'rnn', steps: 20 });
  assert.ok(g20.grad < g5.grad, 'RNN 长序列梯度应衰减');
  assert.ok(rnnGradient({ cell: 'lstm', steps: 20, forgetBias: 2 }).grad > 0);
});

test('A2 过拟合与正则化：真实训练给出曲线、网格与 L2 影响', async () => {
  const { trainRegularizationDemo, polyFeatures, regularizationDataset } = await import(web('dl-extra-labs.js'));
  const pts = regularizationDataset(0.18);
  assert.ok(pts.length >= 24);
  assert.equal(polyFeatures(1, 2, 2).length, 6);
  const d1 = trainRegularizationDemo({ degree: 1, lambda: 0, noise: 0.18, steps: 80 });
  const d5 = trainRegularizationDemo({ degree: 5, lambda: 0, noise: 0.18, steps: 80 });
  assert.equal(d1.grid.length, 24);
  assert.equal(d1.grid[0].length, 32);
  assert.ok(d1.curves.length >= 10);
  assert.ok(d5.curves[d5.curves.length - 1].trainLoss <= d1.curves[d1.curves.length - 1].trainLoss + 0.5);
  const reg = trainRegularizationDemo({ degree: 5, lambda: 0.4, noise: 0.18, steps: 80 });
  assert.ok(Number.isFinite(reg.last.valLoss));
});

test('A3 Embedding 与位置编码：形状正确、位置波形区分', async () => {
  const { embeddingLab, positionalEncoding } = await import(web('dl-extra-labs.js'));
  const pos = positionalEncoding(5, 8);
  assert.equal(pos.length, 5);
  assert.equal(pos[0].length, 8);
  assert.equal(pos[0][0], 0);
  assert.ok(Math.abs(pos[1][0] - Math.sin(1)) < 1e-9, 'pos1 dim0 = sin(1)');
  const lab = embeddingLab({ len: 5, d: 8 });
  assert.equal(lab.sum.length, 5);
  assert.equal(lab.tokens[2], '垫子');
  assert.ok(lab.sum[1][0] !== lab.emb[1][0]);
});

test('A4 内置课程全部自测题带误解反馈与渐进提示', async () => {
  const { BUILTIN_COURSES } = await import(web('builtin-courses.js'));
  let total = 0;
  for (const c of BUILTIN_COURSES) for (const l of c.lessons) for (const q of (l.quiz || [])) {
    total += 1;
    assert.ok(Array.isArray(q.optionFeedback) && q.optionFeedback.length === q.options.length, `${c.id} 缺 optionFeedback`);
    assert.ok(Array.isArray(q.hints) && q.hints.length >= 1, `${c.id} 缺 hints`);
    assert.equal(q.optionFeedback[q.answer], '', '正确选项的误解反馈应为空');
  }
  assert.ok(total >= 34);
});

test('A6 术语表不少于 60 条且可搜索', async () => {
  const { GLOSSARY, searchGlossary } = await import(web('glossary.js'));
  assert.ok(GLOSSARY.length >= 60, `术语条数 ${GLOSSARY.length}`);
  assert.ok(searchGlossary('过拟合').some(([n]) => n.includes('过拟合')));
  assert.ok(searchGlossary('softmax').some(([n]) => /Softmax/i.test(n)));
  assert.equal(searchGlossary('__不存在的词__').length, 0);
});
