const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeCompetitionQuestion, normalizeSelection, selectionToMask, maskToSelection, isSelectionCorrect,
} = require('../src/competition');

test('竞赛题目：单选 / 多选 / 判断题快照与答案规范化', () => {
  const single = normalizeCompetitionQuestion({ q: '1+1=?', options: ['1', '2', '3'], answer: 1 });
  assert.equal(single.multi, false);
  assert.equal(single.answer, 1);
  assert.deepEqual(single.answers, [1]);
  const multi = normalizeCompetitionQuestion({ type: 'multiple', stem: '哪些是激活函数？', options: ['ReLU', 'Sigmoid', 'MSE', 'Tanh'], answer: [0, 1, 3] });
  assert.equal(multi.multi, true);
  assert.deepEqual(multi.answers, [0, 1, 3]);
  assert.deepEqual(multi.answer, [0, 1, 3]);
  const judge = normalizeCompetitionQuestion({ options: ['对', '错'], answer: [0] });
  assert.equal(judge.multi, false);
  assert.equal(normalizeCompetitionQuestion({ options: ['唯一'], answer: 0 }), null);
  assert.equal(normalizeCompetitionQuestion({ options: ['A', 'B'], answer: 5 }), null);
});

test('竞赛作答：多选集合判分、掩码往返、单选拒绝多选', () => {
  assert.ok(isSelectionCorrect([0, 3], [3, 0]));
  assert.ok(!isSelectionCorrect([0], [0, 3]));
  assert.ok(!isSelectionCorrect([0, 1, 3], [0, 3]));
  assert.equal(selectionToMask([0, 2, 3]), 13);
  assert.deepEqual(maskToSelection(13), [0, 2, 3]);
  const s = normalizeSelection({ optionIdxs: [3, 0, 3] }, 4, true);
  assert.equal(s.error, '');
  assert.deepEqual(s.optionIdxs, [0, 3]);
  const singlePickArray = normalizeSelection({ optionIdxs: [0, 1] }, 4, false);
  assert.match(singlePickArray.error, /单选/);
  const singlePick = normalizeSelection({ optionIdx: 2 }, 4, false);
  assert.equal(singlePick.error, '');
  assert.deepEqual(singlePick.optionIdxs, [2]);
  assert.match(normalizeSelection({ optionIdx: 9 }, 4, true).error, /选项/);
  assert.match(normalizeSelection({ optionIdxs: [] }, 4, true).error, /选项/);
});
