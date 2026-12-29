const test = require('node:test');
const assert = require('node:assert/strict');
const { composeLearnerMemory, buildLearnerMemoryPrompt } = require('../src/learner-memory');

const snapshot = {
  courseId: 'deep-learning', courseTitle: '深度学习核心课：从感知机到 Transformer',
  doneCount: 4, lessonCount: 7, quizCorrect: 9, quizTotal: 14, accuracy: 64,
  masteredCount: 9, learningCount: 2, todoCount: 4, totalNodes: 15,
  nextStep: { nodeId: 'n10', name: 'RNN / LSTM 序列建模', lesson: 4, lessonTitle: '序列建模：RNN、LSTM 与注意力', state: 'learning', reason: '这个知识点已经开始但还没掌握，最适合先补齐' },
};
const wrongBook = {
  summary: {
    pending: 2, mastered: 1, reviewedQuizCount: 2, reviewedExamCount: 1,
    knowledgePoints: [
      { name: '反向传播', total: 2, pending: 2, mastered: 0 },
      { name: '注意力机制', total: 1, pending: 0, mastered: 1 },
    ],
  },
  items: [
    { id: 'w1', stem: '反向传播的核心数学工具是？', knowledgePoint: '反向传播', occurrences: 2, mastered: false, lastWrongAt: '2026-12-29T10:00:00.000Z', latestSource: { kind: 'quiz', title: '第 2 课小测', href: '#/student/quiz/3' } },
    { id: 'w2', stem: '多分类任务最常用的损失函数是？', knowledgePoint: '损失函数', occurrences: 1, mastered: false, lastWrongAt: '2026-12-28T10:00:00.000Z', latestSource: { kind: 'exam', title: '阶段考试', href: '#/student/exam/2' } },
    { id: 'w3', stem: '注意力 Softmax 前要做什么？', knowledgePoint: '注意力机制', occurrences: 1, mastered: true, lastWrongAt: '2026-12-20T10:00:00.000Z', latestSource: { kind: 'quiz', title: '第 5 课小测', href: '#/student/quiz/5' } },
  ],
};
const knowledgePoints = [
  { name: '反向传播', total: 5, correct: 2, wrong: 3, accuracy: 40, recentAccuracy: 33, delta: -14, trend: 'down' },
  { name: '损失函数', total: 3, correct: 3, wrong: 0, accuracy: 100, recentAccuracy: 100, trend: 'flat' },
  { name: '注意力机制', total: 4, correct: 3, wrong: 1, accuracy: 75, recentAccuracy: 80, trend: 'up' },
  { name: '未分类', total: 2, correct: 0, wrong: 2, accuracy: 0 },
];

test('composeLearnerMemory 输出 L1/L2/L3 可审计分层与证据深链', () => {
  const mem = composeLearnerMemory({
    now: new Date('2026-12-30T01:00:00.000Z'),
    course: { id: 'deep-learning', title: '深度学习核心课：从感知机到 Transformer' },
    className: '2026 秋季深度学习班', classId: 2,
    snapshot, wrongBook, knowledgePoints,
    tutorConfig: { guidanceLabel: '引导式', persona: '耐心助教' },
  });
  assert.equal(mem.version, 'v0.22.0');
  assert.equal(mem.course.id, 'deep-learning');
  assert.equal(mem.counts.pendingWrong, 2);
  assert.equal(mem.counts.weakKps, 1, '只有待攻克或正确率低于 60% 的知识点进入薄弱项；未分类与满分项排除');
  assert.equal(mem.layers.l1.length >= 5, true);
  assert.equal(mem.layers.l2.find((x) => x.key === 'mastery').text.includes('已学完 4/7 节'), true);
  const weak = mem.layers.l2.find((x) => x.key === 'weak_kps');
  assert.match(weak.text, /反向传播/);
  assert.equal(weak.evidence.length, 1);
  const mistake = mem.layers.l2.find((x) => x.key === 'recent_mistakes');
  assert.match(mistake.text, /反向传播/);
  assert.match(mistake.text, /共错 2 次/);
  const nextStep = mem.layers.l2.find((x) => x.key === 'next_step');
  assert.match(nextStep.text, /RNN \/ LSTM 序列建模/);
  assert.equal(mem.layers.l1.find((x) => x.id === 'ev-kp-1').href, '#/student/wrong-book?kp=' + encodeURIComponent('反向传播'));
  assert.equal(mem.layers.l1.find((x) => x.id === 'ev-next').href, '#/learn/deep-learning/4?sec=quiz');
  assert.match(mem.layers.l3.headline, /RNN \/ LSTM 序列建模/);
  assert.ok(mem.nextActions.some((a) => a.href && a.href.includes('wrong-book?kp=')));
  assert.ok(mem.nextActions.some((a) => a.prompt && a.prompt.includes('反向传播')));
  const prompt = buildLearnerMemoryPrompt(mem);
  assert.match(prompt, /## 导师长期记忆/);
  assert.match(prompt, /薄弱知识点：反向传播/);
  assert.match(prompt, /不要编造学习历史/);
  assert.ok(prompt.length < 1600, '记忆块保持精简，避免挤占课程原文上下文');
});

test('没有班级/课程进度/错题时也能稳定降级', () => {
  const mem = composeLearnerMemory({ now: new Date('2026-12-30T01:00:00.000Z'), course: { id: 'deep-learning', title: '深度学习核心课' }, snapshot: null, wrongBook: { summary: {}, items: [] }, knowledgePoints: [] });
  assert.equal(mem.counts.pendingWrong, 0);
  assert.equal(mem.layers.l2.find((x) => x.key === 'mastery').text, '尚未开始内置课程学习。');
  assert.match(mem.layers.l3.headline, /按课程节奏继续学习/);
  assert.ok(mem.nextActions.length >= 1);
  assert.ok(buildLearnerMemoryPrompt(mem).includes('导师长期记忆'));
});

test('知识薄弱排序：待攻克优先，未分类靠后，不使用绝对化表述', () => {
  const mem = composeLearnerMemory({ now: new Date('2026-12-30T01:00:00.000Z'), course: { id: 'deep-learning', title: '深度学习核心课' }, snapshot, wrongBook, knowledgePoints });
  const text = JSON.stringify(mem);
  for (const banned of ['完全掌握', '彻底掌握', '完美掌握', '专家']) assert.equal(text.includes(banned), false, `不应出现绝对化表述：${banned}`);
  const kpNames = mem.layers.l2.find((x) => x.key === 'weak_kps').text;
  assert.match(kpNames, /反向传播/);
  assert.equal(kpNames.includes('未分类'), false);
});
