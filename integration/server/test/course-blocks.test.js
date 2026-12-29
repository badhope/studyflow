const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeCourseBlocks, BLOCK_TYPES, MAX_BLOCKS } = require('../src/course-blocks');

test('课程块规范化：五类块、空块过滤、长度截断、代码默认语言', () => {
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
  assert.equal(BLOCK_TYPES.length, 5);
});

test('课程块限制：非数组报错、超过上限报错', () => {
  assert.match(normalizeCourseBlocks(null).error, /数组/);
  const many = Array.from({ length: MAX_BLOCKS + 1 }, (_, i) => ({ type: 'paragraph', text: `p${i}` }));
  assert.match(normalizeCourseBlocks(many).error, /最多/);
});
