const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeCourseBlocks, BLOCK_TYPES, MAX_BLOCKS } = require('../src/course-blocks');

test('课程块规范化：八类块、空块过滤、长度截断、代码默认语言', () => {
  const out = normalizeCourseBlocks([
    { type: 'heading', text: '  小节标题  ' },
    { type: 'paragraph', text: '  ' },
    { type: 'bullets', items: '第一点\n\n第二点' },
    { type: 'tip', text: '提示内容' },
    { type: 'code', code: 'print(1)', lang: 'unknown' },
    { type: 'weird', text: '未知类型按段落处理' },
  ]);
  assert.equal(out.error, '');
  assert.equal(out.blocks.length, 5);
  assert.deepEqual(out.blocks.map((b) => b.type), ['heading', 'bullets', 'tip', 'code', 'paragraph']);
  assert.equal(out.blocks[0].text, '小节标题');
  assert.deepEqual(out.blocks[1].items, ['第一点', '第二点']);
  assert.equal(out.blocks[3].lang, 'python');
  assert.equal(out.blocks[3].label, '示例代码');
  assert.equal(BLOCK_TYPES.length, 8);
});

test('课程块限制：非数组报错、超过上限报错', () => {
  assert.match(normalizeCourseBlocks(null).error, /数组/);
  const many = Array.from({ length: MAX_BLOCKS + 1 }, (_, i) => ({ type: 'paragraph', text: `p${i}` }));
  assert.match(normalizeCourseBlocks(many).error, /最多/);
});


test('课程块 quiz：题干、2–6 个选项、答案下标与解析规范化', () => {
  const out = normalizeCourseBlocks([
    { type: 'quiz', question: '  ReLU 的表达式是？ ', options: 'max(0, x)\nsigmoid(x)\ntanh(x)', answer: 0, explain: '负数截断为 0，正数保留。' },
    { type: 'quiz', question: '选项不够', options: ['唯一选项'], answer: 0 },
    { type: 'quiz', question: '答案越界回退 0', options: ['A', 'B'], answer: 9, explain: '' },
    { type: 'quiz', question: '   ', options: ['A', 'B'], answer: 1 },
  ]);
  assert.equal(out.error, '');
  assert.equal(out.blocks.length, 2);
  assert.equal(out.blocks[0].type, 'quiz');
  assert.equal(out.blocks[0].question, 'ReLU 的表达式是？');
  assert.deepEqual(out.blocks[0].options, ['max(0, x)', 'sigmoid(x)', 'tanh(x)']);
  assert.equal(out.blocks[0].answer, 0);
  assert.equal(out.blocks[0].explain, '负数截断为 0，正数保留。');
  assert.equal(out.blocks[1].answer, 0);
  assert.equal(out.blocks[1].explain, '');
});


test('课程块 image / link：URL 白名单与字段规范化', () => {
  const out = normalizeCourseBlocks([
    { type: 'image', url: '/assets/x.webp', alt: '示意图', caption: ' 图 1 ' },
    { type: 'image', url: 'javascript:alert(1)' },
    { type: 'link', url: 'https://study.badhope.top', label: '资料', desc: '说明' },
    { type: 'link', url: 'data:text/html,x' },
  ]);
  assert.equal(out.error, '');
  assert.equal(out.blocks.length, 2);
  assert.deepEqual(out.blocks.map((b) => b.type), ['image', 'link']);
  assert.equal(out.blocks[0].caption, '图 1');
  assert.equal(out.blocks[1].url, 'https://study.badhope.top');
});
