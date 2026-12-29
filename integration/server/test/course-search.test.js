/**
 * v0.21.0 课程知识库检索单测：验证 MiniSearch 索引、中文二元分词、引用锚点与聚焦课时兜底。
 * 运行：cd integration/server && npm test
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { retrieveCourseContext, searchStats, tokenizeCjk } = require('../src/course-search');

test('内置课程全部建索引', () => {
  const stats = Object.fromEntries(searchStats().map((s) => [s.courseId, s]));
  assert.ok(stats['deep-learning'].lessons === 7 && stats['deep-learning'].chunks >= 50, 'deep-learning 7 课 / 50+ 片段');
  assert.ok(stats['python-start'].chunks >= 20);
  assert.ok(stats['ai-study'].chunks >= 15);
  assert.ok(stats['data-literacy'].chunks >= 15);
});

test('中文问题命中对应课时与小节，并带锚点与干净预览', () => {
  const r = retrieveCourseContext('deep-learning', '什么是反向传播？', {});
  assert.equal(r.matched, true);
  assert.ok(r.refs.length >= 1 && r.refs.length <= 3);
  assert.equal(r.refs[0].lesson, 1);
  assert.match(r.refs[0].lessonTitle, /损失函数与反向传播/);
  assert.match(r.refs[0].heading, /反向传播就是链式法则/);
  assert.equal(r.refs[0].anchor, 'sec-1');
  assert.ok(!r.refs[0].preview.includes('\\frac'), '预览不应含原始 LaTeX 命令');
  assert.ok(!r.refs[0].preview.includes('$'), '预览不应含 $ 公式定界符');
});

test('英文技术词、下划线标识符与连字符术语可检索', () => {
  const att = retrieveCourseContext('deep-learning', 'Self-Attention 公式', {});
  assert.equal(att.matched, true);
  assert.equal(att.refs[0].lesson, 4);
  assert.match(att.refs[0].heading, /注意力机制/);
  const zg = retrieveCourseContext('deep-learning', 'zero_grad 是什么', {});
  assert.equal(zg.matched, true);
  assert.ok(zg.refs.some((x) => x.lesson === 5 && /zero_grad/.test(x.preview)), '应命中第 6 课 zero_grad 内容');
});

test('没有检索结果时按聚焦知识点返回本课导语 / 要点', () => {
  const r = retrieveCourseContext('deep-learning', '先测测我现在哪里没掌握', { focusNode: 'n4' });
  assert.equal(r.matched, false);
  assert.ok(r.refs.length >= 1);
  assert.equal(r.refs[0].lesson, 1);
  assert.ok(['intro', 'keypoints'].includes(r.refs[0].kind));
  assert.ok(['intro', 'keypoints'].includes(r.refs[0].anchor));
});

test('注入 AI 的上下文块包含编号原文与引用规则，长度受控', () => {
  const r = retrieveCourseContext('deep-learning', 'Adam 的一阶矩和二阶矩是怎么更新的', {});
  assert.match(r.block, /^## 课程原文检索/m);
  assert.match(r.block, /\[1\] 第 3 课《优化器、学习率与正则化》/);
  assert.match(r.block, /优先据此解释/);
  assert.ok(r.block.length <= 1600, `上下文块应受 1600 字符上限控制，实际 ${r.block.length}`);
});

test('其他内置课程可检索且二元分词正常', () => {
  const py = retrieveCourseContext('python-start', '列表和字典有什么区别', {});
  assert.equal(py.refs[0].lesson, 2);
  const data = retrieveCourseContext('data-literacy', '方差和标准差', {});
  assert.equal(data.refs[0].lesson, 1);
  const ai = retrieveCourseContext('ai-study', '复习计划', {});
  assert.equal(ai.refs[0].lesson, 2);
  assert.ok(tokenizeCjk('什么是反向传播？').includes('反向'));
  assert.ok(tokenizeCjk('opt.zero_grad()').includes('zero'));
});

test('短追问检索不到时沿用上一轮问题继续检索', () => {
  const r = retrieveCourseContext('deep-learning', '为什么？', { previousQuery: '什么是反向传播？' });
  assert.equal(r.matched, true);
  assert.equal(r.refs[0].lesson, 1);
  assert.match(r.refs[0].heading, /反向传播/);
});
