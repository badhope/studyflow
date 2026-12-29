/* Notebook 文件格式：纯函数，负责 .ipynb（nbformat 4.5）导出 / 导入与语言标准化。 */

export const NB_LANGS = ['python', 'javascript', 'c', 'cpp'];

export function normalizeLang(lang, fallback = 'python') {
  const l = String(lang || '').toLowerCase();
  if (l === 'py' || l === 'python3' || l === 'python') return 'python';
  if (l === 'js' || l === 'javascript' || l === 'node') return 'javascript';
  if (l === 'c++' || l === 'cpp' || l === 'cxx') return 'cpp';
  if (l === 'c') return 'c';
  return NB_LANGS.includes(l) ? l : fallback;
}

/** 按行拆分并保留行尾换行，符合 nbformat 的 source 字符串数组写法。 */
export function toSourceLines(text) {
  const s = String(text == null ? '' : text);
  if (!s) return [];
  const parts = s.split('\n');
  return parts.map((line, i) => (i < parts.length - 1 ? `${line}\n` : line)).filter((line) => line.length > 0);
}

function outputToIpynb(o, lang) {
  if (!o || o.state !== 'done') return [];
  const outputs = [];
  if (o.stdout) outputs.push({ output_type: 'stream', name: 'stdout', text: toSourceLines(o.stdout) });
  if (o.stderr) outputs.push({ output_type: 'stream', name: 'stderr', text: toSourceLines(o.stderr) });
  if (o.verdict && o.verdict !== 'accepted') {
    outputs.push({
      output_type: 'error', ename: String(o.verdict), evalue: String(o.message || '运行未通过'),
      traceback: toSourceLines(o.stderr || o.message || o.verdict),
    });
  }
  return outputs;
}

/** 把内部单元编译为标准 Jupyter Notebook（nbformat 4.5）。 */
export function buildIpynb(cells, metadata = {}) {
  const list = Array.isArray(cells) ? cells : [];
  const nbCells = list.map((c) => {
    const isMd = c.type === 'markdown';
    if (isMd) {
      return { cell_type: 'markdown', metadata: {}, source: toSourceLines(c.code || '') };
    }
    const lang = normalizeLang(c.lang || 'python');
    return {
      cell_type: 'code', execution_count: Number(c.count) > 0 ? Number(c.count) : null,
      metadata: { studyflow_language: lang }, outputs: outputToIpynb(c.output, lang),
      source: toSourceLines(c.code || ''),
    };
  });
  return {
    cells: nbCells,
    metadata: {
      kernelspec: { display_name: 'StudyFlow 代码沙箱', language: 'python', name: 'studyflow' },
      language_info: { name: 'python', version: '3.x' },
      studyflow: { exportedBy: 'StudyFlow', version: 'v0.24.0', ...metadata },
    },
    nbformat: 4,
    nbformat_minor: 5,
  };
}

/** 解析 .ipynb 文本，兼容 source 为字符串或字符串数组；不执行任何代码。 */
export function parseIpynb(text) {
  let data;
  try { data = JSON.parse(String(text || '')); } catch { throw new Error('不是合法的 JSON 文件'); }
  if (!data || !Array.isArray(data.cells)) throw new Error('缺少 cells 数组，不是标准的 .ipynb 文件');
  const rawLang = data?.metadata?.kernelspec?.language || data?.metadata?.language_info?.name || 'python';
  const cells = [];
  for (const c of data.cells) {
    if (!c || !c.cell_type) continue;
    const src = Array.isArray(c.source) ? c.source.join('') : String(c.source || '');
    if (c.cell_type === 'markdown') {
      cells.push({ type: 'markdown', lang: 'python', code: src, output: null, count: 0 });
    } else if (c.cell_type === 'code') {
      const lang = normalizeLang(c.metadata?.studyflow_language || rawLang, 'python');
      let output = null;
      if (Array.isArray(c.outputs) && c.outputs.length) {
        const stdout = c.outputs.filter((o) => o.output_type === 'stream' && o.name === 'stdout').map((o) => Array.isArray(o.text) ? o.text.join('') : String(o.text || '')).join('');
        const stderr = c.outputs.filter((o) => o.output_type === 'stream' && o.name === 'stderr').map((o) => Array.isArray(o.text) ? o.text.join('') : String(o.text || '')).join('');
        const err = c.outputs.find((o) => o.output_type === 'error');
        if (stdout || stderr || err) {
          output = { state: 'done', verdict: err ? (err.ename || 'runtime_error') : 'accepted', stdout, stderr, message: err ? (err.evalue || '') : '', timeMs: 0, language: lang };
        }
      }
      cells.push({ type: 'code', lang, code: src, output, count: Number(c.execution_count) || 0 });
    }
  }
  if (!cells.length) throw new Error('文件里没有可导入的代码或 Markdown 单元');
  return { cells, metadata: data.metadata || {} };
}
