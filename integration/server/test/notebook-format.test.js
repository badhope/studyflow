const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const modUrl = pathToFileURL(path.join(__dirname, '../../web/notebook-format.js')).href;

test('Notebook .ipynb：导出为标准 nbformat 4.5，再导入保持单元与语言', async () => {
  const { buildIpynb, parseIpynb, normalizeLang, toSourceLines } = await import(modUrl);
  assert.equal(normalizeLang('py'), 'python');
  assert.equal(normalizeLang('c++'), 'cpp');
  assert.deepEqual(toSourceLines('a\nb'), ['a\n', 'b']);
  const cells = [
    { type: 'markdown', code: '# 标题\n\n说明' },
    { type: 'code', lang: 'python', code: 'print(1)\n', count: 2, output: { state: 'done', verdict: 'accepted', stdout: '1\n', stderr: '' } },
    { type: 'code', lang: 'javascript', code: 'console.log(2)', count: 0, output: null },
  ];
  const nb = buildIpynb(cells);
  assert.equal(nb.nbformat, 4);
  assert.equal(nb.nbformat_minor, 5);
  assert.equal(nb.cells.length, 3);
  assert.equal(nb.cells[0].cell_type, 'markdown');
  assert.equal(nb.cells[1].execution_count, 2);
  assert.equal(nb.cells[1].outputs[0].output_type, 'stream');
  assert.equal(nb.cells[1].outputs[0].text.join(''), '1\n');
  const back = parseIpynb(JSON.stringify(nb));
  assert.equal(back.cells.length, 3);
  assert.equal(back.cells[0].type, 'markdown');
  assert.equal(back.cells[1].lang, 'python');
  assert.equal(back.cells[1].count, 2);
  assert.equal(back.cells[1].output.stdout, '1\n');
  assert.equal(back.cells[2].lang, 'javascript');
  assert.equal(back.cells[2].output, null);
  assert.throws(() => parseIpynb('not json'), /JSON/);
  assert.throws(() => parseIpynb('{}'), /cells/);
});
