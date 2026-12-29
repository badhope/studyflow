const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const web = (f) => pathToFileURL(path.join(__dirname, '../../web', f)).href;

test('Transformer：注意力矩阵、1–3 层堆叠与自回归采样', async () => {
  const { transformerForward, nextWordDistribution, attentionMatrix, autoregressiveSample, sampleNextWord, attentionForward } = await import(web('dl-attention.js'));
  const f1 = transformerForward(2, true, 1);
  const f3 = transformerForward(2, true, 3);
  assert.equal(f1.layerCount, 1);
  assert.equal(f3.layerCount, 3);
  assert.equal(f3.layers.length, 3);
  assert.equal(attentionForward(2, true).weights.length, 5);
  const m = attentionMatrix(true);
  assert.equal(m.rows.length, 5);
  assert.ok(Math.abs(m.rows[2].reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.equal(m.rows[1][4], 0, '因果掩码下未来 token 权重为 0');
  const d = nextWordDistribution(f1.logits, { temperature: 1, topK: 0, topP: 1 });
  assert.ok(Math.abs(d.probs.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.equal(sampleNextWord([0.1, 0.2, 0.7], 0.5), 2);
  let k = 0.13;
  const seq = autoregressiveSample(2, { steps: 3, temperature: 1, layers: 2, random: () => { k = (k * 7 + 0.11) % 1; return k; } });
  assert.equal(seq.sequence.length, 4);
  assert.equal(seq.history.length, 3);
  assert.equal(seq.tokens[0], '垫子');
  assert.ok(seq.tokens.every((t) => typeof t === 'string' && t.length > 0));
});

test('TinyCNN：真实前向给出 4 类概率，竖/横/方块/空白可分', async () => {
  const { tinyCnnForward, TINY_CLASSES } = await import(web('dl-cnn.js'));
  const mk = (fn) => Array.from({ length: 7 }, (_, r) => Array.from({ length: 7 }, (_, c) => fn(r, c)));
  const vertical = tinyCnnForward(mk((r, c) => (c < 3 ? 0.15 : 0.95)));
  const horizontal = tinyCnnForward(mk((r, c) => (r < 3 ? 0.15 : 0.95)));
  const box = tinyCnnForward(mk((r, c) => (r >= 2 && r <= 4 && c >= 2 && c <= 4 ? 1 : 0.12)));
  const blank = tinyCnnForward(mk(() => 0));
  assert.equal(TINY_CLASSES.length, 4);
  assert.equal(vertical.flat.length, 18);
  assert.equal(vertical.poolV.length, 3);
  assert.equal(vertical.label, '竖边缘');
  assert.equal(horizontal.label, '横边缘');
  assert.equal(box.label, '方块');
  assert.equal(blank.label, '空白');
  for (const o of [vertical, horizontal, box, blank]) {
    assert.ok(Math.abs(o.probs.reduce((a, b) => a + b, 0) - 1) < 1e-9);
    assert.ok(o.probs[o.pred] > 0.5);
  }
});
