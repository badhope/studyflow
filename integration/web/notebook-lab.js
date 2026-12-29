/* 学习不通 StudyFlow · v0.23.0 多单元格 Notebook 实验（参考 JupyterLite 的 unit / 执行计数 / 输出保存）
   - 纯原生 DOM，不引第三方 notebook 运行时；代码执行走学习不通现有 /api/learn/run-code 沙箱
   - 每个单元保存语言、代码、输出、状态与执行计数到浏览器 localStorage；可增删/上下移动/运行全部/重置样例 */
import escapeHtml from './vendor/escape-html.esm.js';

const esc = (s) => escapeHtml(s == null ? '' : s);

const DEFAULT_CELLS = [
  {
    lang: 'python',
    code: `# 单元 1：检查在线沙箱环境（Python + NumPy）
import numpy as np
print('numpy', np.__version__)
x = np.array([1.0, 2.0, 3.0])
print('x mean =', x.mean())`,
  },
  {
    lang: 'python',
    code: `# 单元 2：用 NumPy 手写一轮梯度下降
import numpy as np
w, b = 0.0, 0.0
xs = np.array([1.0, 2.0, 3.0, 4.0])
ys = 2.0 * xs + 1.0
lr = 0.05
for step in range(20):
    pred = w * xs + b
    err = pred - ys
    w -= lr * 2 * (err * xs).mean()
    b -= lr * 2 * err.mean()
    if step % 5 == 0:
        print(f'step {step:02d} loss={float((err ** 2).mean()):.4f}')
print('learned w, b =', round(float(w), 3), round(float(b), 3))`,
  },
  {
    lang: 'python',
    code: `# 单元 3：误差分析小练习——统计混淆矩阵
y_true = [1, 0, 1, 1, 0, 1, 0, 0]
y_pred = [1, 0, 0, 1, 0, 1, 1, 0]
tp = sum(1 for t, p in zip(y_true, y_pred) if t == 1 and p == 1)
fp = sum(1 for t, p in zip(y_true, y_pred) if t == 0 and p == 1)
fn = sum(1 for t, p in zip(y_true, y_pred) if t == 1 and p == 0)
tn = sum(1 for t, p in zip(y_true, y_pred) if t == 0 and p == 0)
precision = tp / max(1, tp + fp)
recall = tp / max(1, tp + fn)
print('TP FP FN TN =', tp, fp, fn, tn)
print('precision = %.2f recall = %.2f' % (precision, recall))`,
  },
];

function cloneDefaultCells() {
  return DEFAULT_CELLS.map((c) => ({ ...c, output: null, count: 0 }));
}

function loadState(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.cells) && parsed.cells.length) {
      return parsed.cells.map((c) => ({
        lang: ['python', 'javascript', 'c', 'cpp'].includes(c.lang) ? c.lang : 'python',
        code: String(c.code || ''), output: c.output && typeof c.output === 'object' ? c.output : null,
        count: Number(c.count) || 0,
      }));
    }
  } catch { /* ignore */ }
  return null;
}

function saveState(storageKey, cells) {
  try { localStorage.setItem(storageKey, JSON.stringify({ savedAt: Date.now(), cells })); } catch { /* ignore */ }
}

export function mountNotebookLab(container, opts = {}) {
  if (!container) return () => {};
  const storageKey = opts.storageKey || 'studyflow.notebook.v1';
  const runCode = typeof opts.runCode === 'function' ? opts.runCode : null;
  const authed = !!opts.authed;
  const toast = typeof opts.toast === 'function' ? opts.toast : () => {};
  const langLabels = { python: 'Python', javascript: 'JavaScript', c: 'C', cpp: 'C++' };
  let cells = loadState(storageKey) || cloneDefaultCells();
  let runningAll = false;

  container.innerHTML = `
    <div class="nb-lab" data-nb-lab>
      <div class="nb-head">
        <div><div class="obs-eyebrow">Notebook · 多单元实验</div><h2>把训练流程拆成可逐格运行的 Notebook</h2>
          <p>每个单元独立运行，输出与执行计数保存在当前浏览器；运行环境是学习不通代码沙箱（Python 标准库 / NumPy、JavaScript、C / C++）。</p></div>
        <div class="nb-head-actions">
          <button type="button" class="dv-btn" data-nb-add>＋ 添加单元</button>
          <button type="button" class="dv-btn primary" data-nb-all>▶ 运行全部</button>
          <button type="button" class="dv-btn" data-nb-reset>重置样例</button>
        </div>
      </div>
      <div class="nb-status" data-nb-status role="status"></div>
      <div class="nb-cells" data-nb-cells></div>
      <p class="nb-note">提示：改动会自动保存；真实 PyTorch / GPU 训练请按沙箱提示到本地虚拟环境运行。</p>
    </div>`;

  const cellsEl = container.querySelector('[data-nb-cells]');
  const statusEl = container.querySelector('[data-nb-status]');
  const allBtn = container.querySelector('[data-nb-all]');

  function setStatus(msg, kind = '') {
    if (!statusEl) return;
    statusEl.textContent = msg || '';
    statusEl.className = `nb-status${kind ? ` is-${kind}` : ''}`;
  }
  function persist() { saveState(storageKey, cells); }
  function outputHtml(cell) {
    const o = cell.output;
    if (!o) return '<div class="nb-out-empty">尚未运行。点击本单元「▶ 运行」，或运行全部。</div>';
    if (o.state === 'running') return '<div class="nb-out-running"><i></i>正在启动代码沙箱…</div>';
    if (o.state === 'error') return `<div class="nb-out-head bad"><span>请求失败</span></div><pre class="nb-out-err">${esc(o.message || '运行失败')}</pre>`;
    const ok = o.verdict === 'accepted';
    const labels = { accepted: '运行成功', compile_error: '编译失败', runtime_error: '运行出错', timeout: '运行超时', output_limit: '输出超限', system_error: '沙箱异常', invalid_input: '输入不合法' };
    const err = o.stderr || o.message || '';
    return `<div class="nb-out-head ${ok ? 'ok' : 'bad'}"><span>${esc(labels[o.verdict] || o.verdict || '运行完成')}</span><em>${esc(langLabels[o.language] || o.language || '')} · ${Number(o.timeMs) || 0} ms</em></div>
      <div class="nb-out-label">标准输出</div><pre class="nb-out-stdout">${o.stdout ? esc(o.stdout) : '<span class="nb-muted">（没有输出）</span>'}</pre>
      ${err ? `<div class="nb-out-label">标准错误 / 提示</div><pre class="nb-out-err">${esc(err)}</pre>` : ''}`;
  }
  function cellHtml(cell, idx) {
    const countLabel = cell.count ? `[${cell.count}]` : '[ ]';
    return `<article class="nb-cell" data-nb-cell="${idx}">
      <div class="nb-cell-head">
        <span class="nb-count" title="执行计数">In ${esc(countLabel)}</span>
        <select class="nb-lang" data-nb-lang aria-label="单元 ${idx + 1} 语言">
          ${Object.keys(langLabels).map((l) => `<option value="${l}"${cell.lang === l ? ' selected' : ''}>${langLabels[l]}</option>`).join('')}
        </select>
        <span class="nb-cell-no">单元 ${idx + 1}</span>
        <div class="nb-cell-actions">
          <button type="button" class="nb-btn run" data-nb-run="${idx}">▶ 运行</button>
          <button type="button" class="nb-btn" data-nb-up="${idx}" ${idx === 0 ? 'disabled' : ''} title="上移">↑</button>
          <button type="button" class="nb-btn" data-nb-down="${idx}" ${idx === cells.length - 1 ? 'disabled' : ''} title="下移">↓</button>
          <button type="button" class="nb-btn danger" data-nb-del="${idx}" title="删除单元">删除</button>
        </div>
      </div>
      <textarea class="nb-code" data-nb-code="${idx}" spellcheck="false" aria-label="单元 ${idx + 1} 代码">${esc(cell.code)}</textarea>
      <div class="nb-output" data-nb-out="${idx}">${outputHtml(cell)}</div>
    </article>`;
  }
  function render() {
    if (!cellsEl) return;
    cellsEl.innerHTML = cells.map(cellHtml).join('');
    const totalOut = cells.filter((c) => c.output).length;
    if (!runningAll) setStatus(`共 ${cells.length} 个单元 · ${totalOut} 个已有输出 · 自动保存在当前浏览器`, '');
    if (allBtn) { allBtn.disabled = runningAll; allBtn.textContent = runningAll ? '运行中…' : '▶ 运行全部'; }
  }
  function rerenderOutput(idx) {
    const cellEl = cellsEl.querySelector(`[data-nb-cell="${idx}"]`);
    if (!cellEl) return;
    const outEl = cellEl.querySelector(`[data-nb-out="${idx}"]`);
    const countEl = cellEl.querySelector('.nb-count');
    if (outEl) outEl.innerHTML = outputHtml(cells[idx]);
    if (countEl) countEl.textContent = `In ${cells[idx].count ? `[${cells[idx].count}]` : '[ ]'}`;
  }
  async function runOne(idx, { quiet = false } = {}) {
    const cell = cells[idx];
    if (!cell) return;
    if (!authed) { toast('登录后可以运行 Notebook 单元', 'error'); return; }
    if (!runCode) { toast('代码沙箱还没准备好，请刷新页面重试', 'error'); return; }
    if (!String(cell.code || '').trim()) { toast(`单元 ${idx + 1} 还没有代码`, 'error'); return; }
    cell.output = { state: 'running' };
    rerenderOutput(idx);
    if (!quiet) setStatus(`正在运行单元 ${idx + 1}…`, '');
    try {
      const r = await runCode({ code: cell.code, language: cell.lang, stdin: '' });
      cell.count = (Number(cell.count) || 0) + 1;
      cell.output = { state: 'done', verdict: r.verdict, stdout: r.stdout || '', stderr: r.stderr || '', message: r.message || '', timeMs: r.timeMs, language: r.language || cell.lang, languageLabel: r.languageLabel || '' };
    } catch (e) {
      cell.count = (Number(cell.count) || 0) + 1;
      cell.output = { state: 'error', message: e.message || '请求失败' };
    }
    persist();
    rerenderOutput(idx);
    if (!quiet) setStatus(`单元 ${idx + 1} 运行完成，输出已保存。`, 'ok');
  }
  async function runAll() {
    if (runningAll) return;
    if (!authed) { toast('登录后可以运行 Notebook 单元', 'error'); return; }
    runningAll = true;
    render();
    setStatus(`正在依次运行 ${cells.length} 个单元…`, '');
    for (let i = 0; i < cells.length; i += 1) {
      await runOne(i, { quiet: true });
      setStatus(`已完成 ${i + 1} / ${cells.length} 个单元…`, '');
    }
    runningAll = false;
    persist();
    render();
    setStatus(`全部 ${cells.length} 个单元运行完成，输出已保存。`, 'ok');
  }

  container.addEventListener('click', (ev) => {
    const add = ev.target.closest('[data-nb-add]');
    if (add) {
      cells.push({ lang: 'python', code: '# 新单元\nprint("hello notebook")', output: null, count: 0 });
      persist(); render(); setStatus(`已添加单元 ${cells.length}，自动保存。`, 'ok');
      const tas = cellsEl.querySelectorAll('[data-nb-code]');
      if (tas.length) tas[tas.length - 1].focus();
      return;
    }
    if (ev.target.closest('[data-nb-all]')) { runAll(); return; }
    if (ev.target.closest('[data-nb-reset]')) {
      cells = cloneDefaultCells(); persist(); render(); setStatus('已恢复 3 个示例单元。', 'ok'); return;
    }
    const run = ev.target.closest('[data-nb-run]');
    if (run) { runOne(Number(run.dataset.nbRun)); return; }
    const up = ev.target.closest('[data-nb-up]');
    if (up) {
      const i = Number(up.dataset.nbUp);
      if (i > 0) { [cells[i - 1], cells[i]] = [cells[i], cells[i - 1]]; persist(); render(); }
      return;
    }
    const down = ev.target.closest('[data-nb-down]');
    if (down) {
      const i = Number(down.dataset.nbDown);
      if (i < cells.length - 1) { [cells[i + 1], cells[i]] = [cells[i], cells[i + 1]]; persist(); render(); }
      return;
    }
    const del = ev.target.closest('[data-nb-del]');
    if (del) {
      const i = Number(del.dataset.nbDel);
      if (cells.length <= 1) { toast('至少保留 1 个单元', 'error'); return; }
      cells.splice(i, 1); persist(); render(); setStatus(`已删除单元 ${i + 1}。`, 'ok');
    }
  });
  container.addEventListener('input', (ev) => {
    const ta = ev.target.closest('[data-nb-code]');
    if (ta) {
      const i = Number(ta.dataset.nbCode);
      if (cells[i]) { cells[i].code = ta.value; persist(); }
    }
  });
  container.addEventListener('change', (ev) => {
    const sel = ev.target.closest('[data-nb-lang]');
    if (!sel) return;
    const cellEl = sel.closest('[data-nb-cell]');
    const i = cellEl ? Number(cellEl.dataset.nbCell) : -1;
    if (cells[i]) {
      cells[i].lang = sel.value; cells[i].output = null; persist();
      const outEl = cellEl.querySelector(`[data-nb-out="${i}"]`);
      if (outEl) outEl.innerHTML = outputHtml(cells[i]);
    }
  });

  render();
  return () => { try { persist(); } catch { /* ignore */ } };
}
