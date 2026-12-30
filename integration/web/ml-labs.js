/* 学习不通 StudyFlow · v1.1.0《机器学习基础》《数据科学实战》2D 交互实验室
   - 5 个可操作 2D 实验：线性回归梯度下降、逻辑回归决策边界、K-Means 聚类、描述统计与离群值、A/B 两比例检验
   - 纯原生 Canvas / DOM，不使用 3D；数学内核导出为纯函数便于单测；离页统一 dispose */
import { seededRandom } from './rand.js';
import escapeHtml from './vendor/escape-html.esm.js';

const escH = (s) => escapeHtml(s == null ? '' : s);
const activeCleanups = new Set();
export function disposeMlViz() {
  for (const fn of [...activeCleanups]) { try { fn(); } catch { /* ignore */ } }
  activeCleanups.clear();
}

export const ML_LAB_GROUPS = {
  'ml-basics': {
    1: [{ key: 'linreg', title: '线性回归梯度下降', short: '调学习率与噪声 · 看直线一步步拟合数据', hint: '拖动学习率与噪声，点「梯度下降一步」或「自动训练」，观察 MSE 损失与 w / b 如何收敛。' }],
    2: [{ key: 'logreg', title: '逻辑回归决策边界', short: '真实梯度下降 · 看分类边界如何移动', hint: '逻辑回归用 Sigmoid 把线性得分变成概率；调节学习率与判定阈值，看二分类边界、损失和准确率。' }],
    5: [{ key: 'kmeans', title: 'K-Means 聚类实验', short: '点画布加点 · 切换 K · 单步看中心更新', hint: '点击画布添加样本点，选择 K 后单步或自动迭代，观察簇中心如何移动以及簇内平方和（inertia）如何下降。' }],
  },
  'data-science': {
    2: [{ key: 'distlab', title: '描述统计与离群值', short: '加一个极端值 · 看均值和中位数分道扬镳', hint: '拖动离群值、样本数与噪声，观察直方图、均值（会被极端值拉走）与中位数（更稳健）的差异。' }],
    4: [{ key: 'abtest', title: 'A/B 两比例检验', short: '调转化率与样本量 · 看 p 值与置信区间', hint: '输入 A/B 两组样本量与转化率，实时计算差值、95% 置信区间与双侧 p 值；p < 0.05 才达到常用显著性门槛。' }],
  },
};

export function labsForMlCourse(courseId, lessonIdx) {
  const groups = ML_LAB_GROUPS[courseId];
  return (groups && groups[lessonIdx]) || [];
}
export function countMlLabs(courseId) {
  const groups = ML_LAB_GROUPS[courseId] || {};
  return Object.values(groups).reduce((n, list) => n + list.length, 0);
}

/* ---------------- 纯函数内核 ---------------- */
export function linregMse(w, b, pts) {
  if (!pts || !pts.length) return 0;
  let s = 0;
  for (const p of pts) { const e = w * p.x + b - p.y; s += e * e; }
  return s / pts.length;
}
export function linregGradientStep(w, b, pts, lr = 0.1) {
  const n = pts.length || 1;
  let gw = 0, gb = 0;
  for (const p of pts) { const e = w * p.x + b - p.y; gw += 2 * e * p.x; gb += 2 * e; }
  gw /= n; gb /= n;
  return { w: w - lr * gw, b: b - lr * gb, gradW: gw, gradB: gb, loss: linregMse(w, b, pts) };
}

export function sigmoid(z) { return 1 / (1 + Math.exp(-Math.max(-60, Math.min(60, z)))); }
export function logregLoss(w1, w2, b, pts) {
  const n = pts.length || 1;
  let loss = 0, correct = 0;
  for (const p of pts) {
    const z = w1 * p.x + w2 * p.y + b;
    const pr = Math.min(1 - 1e-9, Math.max(1e-9, sigmoid(z)));
    loss += -(p.label * Math.log(pr) + (1 - p.label) * Math.log(1 - pr));
    if ((pr >= 0.5 ? 1 : 0) === p.label) correct += 1;
  }
  return { loss: loss / n, accuracy: correct / n };
}
export function logregGradientStep(w1, w2, b, pts, lr = 0.2) {
  const n = pts.length || 1;
  let g1 = 0, g2 = 0, gb = 0;
  for (const p of pts) {
    const e = sigmoid(w1 * p.x + w2 * p.y + b) - p.label;
    g1 += e * p.x; g2 += e * p.y; gb += e;
  }
  g1 /= n; g2 /= n; gb /= n;
  const next = { w1: w1 - lr * g1, w2: w2 - lr * g2, b: b - lr * gb };
  return { ...next, ...logregLoss(next.w1, next.w2, next.b, pts) };
}

export function kmeansStep(centers, pts) {
  const k = centers.length;
  if (!k || !pts.length) return { centers, assignments: [], inertia: 0 };
  const assignments = pts.map((p) => {
    let best = 0, bd = Infinity;
    for (let c = 0; c < k; c += 1) {
      const dx = p.x - centers[c].x, dy = p.y - centers[c].y; const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  });
  const sums = Array.from({ length: k }, () => ({ x: 0, y: 0, n: 0 }));
  pts.forEach((p, i) => { const a = assignments[i]; sums[a].x += p.x; sums[a].y += p.y; sums[a].n += 1; });
  const nextCenters = centers.map((c, i) => (sums[i].n ? { x: sums[i].x / sums[i].n, y: sums[i].y / sums[i].n } : c));
  let inertia = 0;
  pts.forEach((p, i) => { const c = nextCenters[assignments[i]]; inertia += (p.x - c.x) ** 2 + (p.y - c.y) ** 2; });
  return { centers: nextCenters, assignments, inertia };
}

export function describeDataset(values) {
  const arr = (values || []).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  if (!arr.length) return { n: 0, mean: 0, median: 0, std: 0, min: 0, max: 0, q1: 0, q3: 0 };
  const n = arr.length;
  const mean = arr.reduce((a, v) => a + v, 0) / n;
  const variance = arr.reduce((a, v) => a + (v - mean) ** 2, 0) / n;
  const medianAt = (q) => { const pos = (n - 1) * q; const lo = Math.floor(pos), hi = Math.ceil(pos); return arr[lo] + (arr[hi] - arr[lo]) * (pos - lo); };
  return { n, mean, median: medianAt(0.5), std: Math.sqrt(variance), min: arr[0], max: arr[n - 1], q1: medianAt(0.25), q3: medianAt(0.75) };
}

function erfApprox(x) {
  const sign = x < 0 ? -1 : 1; const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return sign * y;
}
export function normalCdf(z) { return 0.5 * (1 + erfApprox(z / Math.SQRT2)); }
export function twoProportionTest(nA, cA, nB, cB) {
  const NA = Math.max(1, Math.round(Number(nA) || 1)), NB = Math.max(1, Math.round(Number(nB) || 1));
  const CA = Math.max(0, Math.min(NA, Math.round(Number(cA) || 0)));
  const CB = Math.max(0, Math.min(NB, Math.round(Number(cB) || 0)));
  const pA = CA / NA, pB = CB / NB;
  const pPool = (CA + CB) / (NA + NB);
  const sePool = Math.sqrt(Math.max(0, pPool * (1 - pPool) * (1 / NA + 1 / NB)));
  const diff = pB - pA;
  const z = sePool > 0 ? diff / sePool : 0;
  const pValue = 2 * (1 - normalCdf(Math.abs(z)));
  const seDiff = Math.sqrt(Math.max(0, pA * (1 - pA) / NA + pB * (1 - pB) / NB));
  return {
    nA: NA, nB: NB, cA: CA, cB: CB, pA, pB, diff, liftPct: pA > 0 ? (diff / pA) * 100 : null,
    z, pValue: Math.max(0, Math.min(1, pValue)),
    ci95Low: diff - 1.96 * seDiff, ci95High: diff + 1.96 * seDiff,
    significant: pValue < 0.05,
  };
}

/* ---------------- 通用 Canvas 工具 ---------------- */
function fitCanvas(cv, w, h) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  cv.style.aspectRatio = `${w} / ${h}`;
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}
function bindInterval(fn, ms, cleanups) {
  const id = setInterval(fn, ms);
  cleanups.push(() => clearInterval(id));
  return id;
}
function cleanupBase(root, cleanups) {
  return () => { for (const f of cleanups) { try { f(); } catch { /* ignore */ } } cleanups.length = 0; };
}
function makeHook(cleanups) {
  return (el, ev, fn) => { if (!el) return; el.addEventListener(ev, fn); cleanups.push(() => el.removeEventListener(ev, fn)); };
}

/* ---------------- 实验 1：线性回归 ---------------- */
function linregData(noise) {
  const rnd = seededRandom(`ml-linreg-${Math.round(noise * 100)}`);
  const pts = [];
  for (let i = 0; i < 26; i += 1) {
    const x = -1 + (2 * i) / 25 + (rnd() - 0.5) * 0.06;
    pts.push({ x, y: 1.6 * x + 0.4 + (rnd() - 0.5) * 2 * noise });
  }
  return pts;
}
function setupLinreg(root) {
  root.innerHTML = `<div class="mll-lab">
    <div class="mll-controls">
      <label>学习率 <select data-linreg="lr" class="input small"><option value="0.02">0.02</option><option value="0.1" selected>0.1</option><option value="0.3">0.3</option><option value="0.8">0.8（可能震荡）</option></select></label>
      <label>数据噪声 <select data-linreg="noise" class="input small"><option value="0.05">很低 0.05</option><option value="0.2" selected>中等 0.2</option><option value="0.45">很高 0.45</option></select></label>
      <button type="button" class="dv-btn primary" data-linreg="step">梯度下降一步</button>
      <button type="button" class="dv-btn" data-linreg="auto">自动训练 40 步</button>
      <button type="button" class="dv-btn" data-linreg="reset">重置</button>
      <span class="small muted" data-linreg="status">w = -0.50 · b = 0.00 · MSE = —</span>
    </div>
    <div class="mll-canvas-wrap"><canvas class="mll-canvas" data-linreg="canvas" width="480" height="320" aria-label="线性回归散点与拟合直线"></canvas></div>
  </div>`;
  const cleanups = []; const on = makeHook(cleanups);
  const cv = root.querySelector('[data-linreg="canvas"]'); const { ctx, w, h } = fitCanvas(cv, 480, 320);
  const statusEl = root.querySelector('[data-linreg="status"]');
  let noise = 0.2, pts = linregData(noise), wgt = -0.5, bias = 0, steps = 0, timer = null;
  const lr = () => Number(root.querySelector('[data-linreg="lr"]').value);
  const draw = () => {
    ctx.fillStyle = '#f7f5ec'; ctx.fillRect(0, 0, w, h);
    const mx = (x) => ((x + 1.25) / 2.5) * w; const my = (y) => ((1.9 - y) / 3.8) * h;
    ctx.strokeStyle = 'rgba(23,60,54,.12)'; ctx.lineWidth = 1;
    for (let i = -1; i <= 1; i += 0.5) { ctx.beginPath(); ctx.moveTo(mx(i), 0); ctx.lineTo(mx(i), h); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, my(i)); ctx.lineTo(w, my(i)); ctx.stroke(); }
    ctx.strokeStyle = '#0d9478'; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(mx(-1.2), my(wgt * -1.2 + bias)); ctx.lineTo(mx(1.2), my(wgt * 1.2 + bias)); ctx.stroke();
    for (const p of pts) { ctx.beginPath(); ctx.arc(mx(p.x), my(p.y), 4.2, 0, Math.PI * 2); ctx.fillStyle = '#d97a2b'; ctx.fill(); ctx.strokeStyle = '#fffdf7'; ctx.lineWidth = 1.4; ctx.stroke(); }
    ctx.fillStyle = 'rgba(20,52,46,.55)'; ctx.font = '600 12px system-ui,sans-serif'; ctx.fillText('x', w - 24, h - 12); ctx.fillText('y', 10, 18);
    const loss = linregMse(wgt, bias, pts);
    if (statusEl) statusEl.textContent = `w = ${wgt.toFixed(2)} · b = ${bias.toFixed(2)} · MSE = ${loss.toFixed(3)} · 已更新 ${steps} 步`;
  };
  const stopAuto = () => { if (timer) { clearInterval(timer); timer = null; } };
  const step = () => { const r = linregGradientStep(wgt, bias, pts, lr()); wgt = r.w; bias = r.b; steps += 1; draw(); };
  on(root.querySelector('[data-linreg="step"]'), 'click', () => { stopAuto(); step(); });
  on(root.querySelector('[data-linreg="auto"]'), 'click', () => {
    stopAuto(); let n = 0;
    timer = bindInterval(() => { step(); n += 1; if (n >= 40) stopAuto(); }, 90, cleanups);
  });
  on(root.querySelector('[data-linreg="reset"]'), 'click', () => { stopAuto(); steps = 0; wgt = -0.5; bias = 0; draw(); });
  on(root.querySelector('[data-linreg="noise"]'), 'change', (e) => { stopAuto(); noise = Number(e.target.value); pts = linregData(noise); steps = 0; wgt = -0.5; bias = 0; draw(); });
  on(root.querySelector('[data-linreg="lr"]'), 'change', () => { stopAuto(); });
  draw();
  const cleanup = cleanupBase(root, cleanups);
  activeCleanups.add(cleanup);
  return cleanup;
}

/* ---------------- 实验 2：逻辑回归 ---------------- */
function logregData() {
  const rnd = seededRandom('ml-logreg-9'); const pts = [];
  for (let i = 0; i < 64; i += 1) {
    const label = i < 32 ? 1 : 0; const cx = label ? 0.55 : -0.55, cy = label ? 0.35 : -0.35;
    pts.push({ x: cx + (rnd() - 0.5) * 1.1, y: cy + (rnd() - 0.5) * 1.1, label });
  }
  return pts;
}
function setupLogreg(root) {
  root.innerHTML = `<div class="mll-lab">
    <div class="mll-controls">
      <label>学习率 <select data-logreg="lr" class="input small"><option value="0.1">0.1</option><option value="0.5" selected>0.5</option><option value="1.5">1.5</option></select></label>
      <label>判定阈值 <select data-logreg="th" class="input small"><option value="0.3">0.3</option><option value="0.5" selected>0.5</option><option value="0.7">0.7</option></select></label>
      <button type="button" class="dv-btn primary" data-logreg="step">训练一步</button>
      <button type="button" class="dv-btn" data-logreg="auto">自动训练</button>
      <button type="button" class="dv-btn" data-logreg="reset">重置</button>
      <span class="small muted" data-logreg="status">loss — · acc —</span>
    </div>
    <div class="mll-canvas-wrap"><canvas class="mll-canvas" data-logreg="canvas" width="480" height="320" aria-label="逻辑回归二分类决策边界"></canvas></div>
  </div>`;
  const cleanups = []; const on = makeHook(cleanups);
  const cv = root.querySelector('[data-logreg="canvas"]'); const { ctx, w, h } = fitCanvas(cv, 480, 320);
  const statusEl = root.querySelector('[data-logreg="status"]');
  const pts = logregData(); let w1 = -0.3, w2 = 0.2, b = 0, steps = 0, timer = null;
  const lr = () => Number(root.querySelector('[data-logreg="lr"]').value);
  const th = () => Number(root.querySelector('[data-logreg="th"]').value);
  const draw = () => {
    const threshold = th();
    const mx = (x) => ((x + 1.3) / 2.6) * w; const my = (y) => ((1.2 - y) / 2.4) * h;
    const cols = 32, rows = 22, cw = w / cols, ch = h / rows;
    for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) {
      const gx = -1.3 + ((c + 0.5) / cols) * 2.6; const gy = 1.2 - ((r + 0.5) / rows) * 2.4;
      const p = sigmoid(w1 * gx + w2 * gy + b);
      ctx.fillStyle = p >= threshold ? `rgba(13,148,120,${0.08 + 0.36 * p})` : `rgba(196,92,68,${0.08 + 0.36 * (1 - p)})`;
      ctx.fillRect(c * cw, r * ch, cw + 1, ch + 1);
    }
    for (const p of pts) { ctx.beginPath(); ctx.arc(mx(p.x), my(p.y), 3.8, 0, Math.PI * 2); ctx.fillStyle = p.label ? '#0d9478' : '#c45c44'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2; ctx.stroke(); }
    // 阈值等高线
    ctx.strokeStyle = 'rgba(20,52,46,.65)'; ctx.lineWidth = 1.8; ctx.beginPath();
    const logit = Math.log(threshold / (1 - threshold));
    ctx.moveTo(mx(-1.3), my((-logit - w1 * -1.3 - b) / w2)); ctx.lineTo(mx(1.3), my((-logit - w1 * 1.3 - b) / w2)); ctx.stroke();
    const st = logregLoss(w1, w2, b, pts);
    if (statusEl) statusEl.textContent = `loss ${st.loss.toFixed(3)} · acc ${(st.accuracy * 100).toFixed(1)}% · 已训练 ${steps} 步`;
  };
  const stopAuto = () => { if (timer) { clearInterval(timer); timer = null; } };
  const step = () => { const r = logregGradientStep(w1, w2, b, pts, lr()); w1 = r.w1; w2 = r.w2; b = r.b; steps += 1; draw(); };
  on(root.querySelector('[data-logreg="step"]'), 'click', () => { stopAuto(); step(); });
  on(root.querySelector('[data-logreg="auto"]'), 'click', () => { stopAuto(); timer = bindInterval(step, 90, cleanups); });
  on(root.querySelector('[data-logreg="reset"]'), 'click', () => { stopAuto(); w1 = -0.3; w2 = 0.2; b = 0; steps = 0; draw(); });
  on(root.querySelector('[data-logreg="lr"]'), 'change', () => stopAuto());
  on(root.querySelector('[data-logreg="th"]'), 'change', draw);
  draw();
  const cleanup = cleanupBase(root, cleanups);
  activeCleanups.add(cleanup);
  return cleanup;
}

/* ---------------- 实验 3：K-Means ---------------- */
function kmeansData() {
  const rnd = seededRandom('ml-kmeans-4'); const pts = [];
  const centers = [{ x: -0.55, y: -0.35 }, { x: 0.5, y: -0.3 }, { x: 0.0, y: 0.55 }];
  for (const c of centers) for (let i = 0; i < 18; i += 1) pts.push({ x: c.x + (rnd() - 0.5) * 0.55, y: c.y + (rnd() - 0.5) * 0.55 });
  return pts;
}
function setupKmeans(root) {
  root.innerHTML = `<div class="mll-lab">
    <div class="mll-controls">
      <label>簇数 K <select data-km="k" class="input small"><option value="2">2</option><option value="3" selected>3</option><option value="4">4</option></select></label>
      <button type="button" class="dv-btn primary" data-km="step">迭代一步</button>
      <button type="button" class="dv-btn" data-km="auto">自动迭代</button>
      <button type="button" class="dv-btn" data-km="reset">重置数据</button>
      <span class="small muted" data-km="status">inertia — · 迭代 0</span>
    </div>
    <div class="mll-canvas-wrap"><canvas class="mll-canvas clickable" data-km="canvas" width="480" height="320" aria-label="K-Means 聚类画布，点击可添加样本点"></canvas></div>
    <div class="small muted">点击画布任意位置可以添加样本点，再观察簇中心如何被拉过去。</div>
  </div>`;
  const cleanups = []; const on = makeHook(cleanups);
  const cv = root.querySelector('[data-km="canvas"]'); const { ctx, w, h } = fitCanvas(cv, 480, 320);
  const statusEl = root.querySelector('[data-km="status"]');
  const COLORS = ['#0d9478', '#d97a2b', '#c45c44', '#5b7db1'];
  let pts = kmeansData(), k = 3, centers = [{ x: -0.6, y: -0.5 }, { x: 0.6, y: -0.3 }, { x: 0.0, y: 0.6 }], assigns = [], inertia = 0, iter = 0, timer = null;
  const initCenters = (kk) => Array.from({ length: kk }, (_, i) => ({ x: Math.cos((i / kk) * Math.PI * 2 + 0.4) * 0.65, y: Math.sin((i / kk) * Math.PI * 2 + 0.4) * 0.55 }));
  const resetAll = () => { pts = kmeansData(); centers = initCenters(k); assigns = []; inertia = 0; iter = 0; draw(); };
  const draw = () => {
    ctx.fillStyle = '#f7f5ec'; ctx.fillRect(0, 0, w, h);
    const mx = (x) => ((x + 1.3) / 2.6) * w; const my = (y) => ((1.2 - y) / 2.4) * h;
    ctx.strokeStyle = 'rgba(23,60,54,.08)'; ctx.lineWidth = 1; for (let i = -1; i <= 1; i += 0.5) { ctx.beginPath(); ctx.moveTo(mx(i), 0); ctx.lineTo(mx(i), h); ctx.stroke(); }
    pts.forEach((p, i) => { ctx.beginPath(); ctx.arc(mx(p.x), my(p.y), 4, 0, Math.PI * 2); ctx.fillStyle = assigns.length ? COLORS[assigns[i] % COLORS.length] : '#9aa7a2'; ctx.globalAlpha = 0.82; ctx.fill(); ctx.globalAlpha = 1; });
    centers.forEach((c, i) => { ctx.beginPath(); ctx.arc(mx(c.x), my(c.y), 8, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = COLORS[i % COLORS.length]; ctx.stroke(); });
    if (statusEl) statusEl.textContent = `inertia ${inertia.toFixed(3)} · 迭代 ${iter} · 样本 ${pts.length}`;
  };
  const stopAuto = () => { if (timer) { clearInterval(timer); timer = null; } };
  const step = () => { const r = kmeansStep(centers, pts); centers = r.centers; assigns = r.assignments; inertia = r.inertia; iter += 1; draw(); };
  on(root.querySelector('[data-km="step"]'), 'click', () => { stopAuto(); step(); });
  on(root.querySelector('[data-km="auto"]'), 'click', () => { stopAuto(); timer = bindInterval(step, 420, cleanups); });
  on(root.querySelector('[data-km="reset"]'), 'click', () => { stopAuto(); resetAll(); });
  on(root.querySelector('[data-km="k"]'), 'change', (e) => { stopAuto(); k = Number(e.target.value); centers = initCenters(k); assigns = []; inertia = 0; iter = 0; draw(); });
  on(cv, 'click', (e) => {
    const rect = cv.getBoundingClientRect(); const rx = (e.clientX - rect.left) / rect.width; const ry = (e.clientY - rect.top) / rect.height;
    pts.push({ x: -1.3 + rx * 2.6, y: 1.2 - ry * 2.4 }); assigns = []; inertia = 0; draw();
  });
  draw();
  const cleanup = cleanupBase(root, cleanups);
  activeCleanups.add(cleanup);
  return cleanup;
}

/* ---------------- 实验 4：描述统计与离群值 ---------------- */
function distData(n, noise, outlier) {
  const rnd = seededRandom(`ml-dist-${n}-${noise}-${outlier}`); const arr = [];
  for (let i = 0; i < n; i += 1) arr.push(70 + (rnd() - 0.5) * 20 * noise);
  if (outlier > 0) arr.push(outlier);
  return arr;
}
function setupDistLab(root) {
  root.innerHTML = `<div class="mll-lab">
    <div class="mll-controls">
      <label>样本数 <select data-dist="n" class="input small"><option value="12">12</option><option value="24" selected>24</option><option value="48">48</option></select></label>
      <label>数据噪声 <select data-dist="noise" class="input small"><option value="0.4">小</option><option value="1" selected>中</option><option value="1.8">大</option></select></label>
      <label>离群值 <select data-dist="outlier" class="input small"><option value="0">不加</option><option value="140">140</option><option value="220" selected>220</option><option value="400">400</option></select></label>
      <span class="small muted">拖动选择看均值怎么被极端值拉走</span>
    </div>
    <div class="mll-dist-grid">
      <div class="mll-canvas-wrap"><canvas class="mll-canvas" data-dist="canvas" width="480" height="260" aria-label="数据分布直方图"></canvas></div>
      <div class="mll-stats-grid" data-dist="stats"></div>
    </div>
  </div>`;
  const cleanups = []; const on = makeHook(cleanups);
  const cv = root.querySelector('[data-dist="canvas"]'); const { ctx, w, h } = fitCanvas(cv, 480, 260);
  const statsEl = root.querySelector('[data-dist="stats"]');
  let n = 24, noise = 1, outlier = 220;
  const draw = () => {
    const arr = distData(n, noise, outlier); const d = describeDataset(arr); const lo = Math.min(...arr), hi = Math.max(...arr);
    const bins = 12; const counts = Array(bins).fill(0);
    for (const v of arr) { const idx = Math.min(bins - 1, Math.floor(((v - lo) / Math.max(1e-6, hi - lo)) * bins)); counts[idx] += 1; }
    const maxC = Math.max(1, ...counts);
    ctx.fillStyle = '#f7f5ec'; ctx.fillRect(0, 0, w, h);
    const padL = 34, padB = 26, padT = 16; const bw = (w - padL - 12) / bins; const bh = h - padT - padB;
    counts.forEach((c, i) => { const ch = (c / maxC) * bh; const x = padL + i * bw; ctx.fillStyle = outlier > 0 && i === bins - 1 ? 'rgba(196,92,68,.78)' : 'rgba(13,148,120,.72)'; ctx.fillRect(x + 2, padT + bh - ch, bw - 4, ch); });
    ctx.fillStyle = 'rgba(20,52,46,.55)'; ctx.font = '11px system-ui,sans-serif'; ctx.fillText(String(Math.round(lo)), padL, h - 8); ctx.fillText(String(Math.round(hi)), w - 44, h - 8);
    const maxV = Math.max(hi, d.mean);
    const mx = (v) => padL + ((v - lo) / Math.max(1e-6, maxV - lo)) * (w - padL - 12);
    ctx.setLineDash([5, 4]); ctx.lineWidth = 2;
    ctx.strokeStyle = '#d97a2b'; ctx.beginPath(); ctx.moveTo(mx(d.mean), padT - 4); ctx.lineTo(mx(d.mean), padT + bh); ctx.stroke();
    ctx.strokeStyle = '#2f7d6d'; ctx.beginPath(); ctx.moveTo(mx(d.median), padT - 4); ctx.lineTo(mx(d.median), padT + bh); ctx.stroke(); ctx.setLineDash([]);
    statsEl.innerHTML = `
      <div><span>均值（被离群值影响）</span><b>${d.mean.toFixed(1)}</b></div>
      <div><span>中位数（更稳健）</span><b>${d.median.toFixed(1)}</b></div>
      <div><span>标准差</span><b>${d.std.toFixed(1)}</b></div>
      <div><span>样本数</span><b>${d.n}</b></div>
      <p class="small muted">${outlier > 0 ? `加了一个 ${outlier} 的极端值后，均值比中位数高 ${Math.abs(d.mean - d.median).toFixed(1)}；报告中位数更能代表“大多数人”。` : '移除极端值后，均值和中位数重新接近。'}</p>`;
  };
  ['n', 'noise', 'outlier'].forEach((key) => on(root.querySelector(`[data-dist="${key}"]`), 'change', (e) => { const v = Number(e.target.value); if (key === 'n') n = v; else if (key === 'noise') noise = v; else outlier = v; draw(); }));
  draw();
  const cleanup = cleanupBase(root, cleanups);
  activeCleanups.add(cleanup);
  return cleanup;
}

/* ---------------- 实验 5：A/B 两比例检验 ---------------- */
function setupAbLab(root) {
  root.innerHTML = `<div class="mll-lab">
    <div class="mll-controls mll-ab-inputs">
      <label>A 组样本量 <input type="number" class="input small" data-ab="nA" value="1000" min="10" max="100000" /></label>
      <label>A 组转化率 % <input type="number" class="input small" data-ab="pa" value="10" min="0" max="100" step="0.1" /></label>
      <label>B 组样本量 <input type="number" class="input small" data-ab="nB" value="1000" min="10" max="100000" /></label>
      <label>B 组转化率 % <input type="number" class="input small" data-ab="pb" value="12" min="0" max="100" step="0.1" /></label>
    </div>
    <div class="mll-ab-result" data-ab="result"></div>
  </div>`;
  const cleanups = []; const on = makeHook(cleanups);
  const resEl = root.querySelector('[data-ab="result"]');
  const compute = () => {
    const nA = Number(root.querySelector('[data-ab="nA"]').value), nB = Number(root.querySelector('[data-ab="nB"]').value);
    const pa = Math.max(0, Math.min(100, Number(root.querySelector('[data-ab="pa"]').value))) / 100;
    const pb = Math.max(0, Math.min(100, Number(root.querySelector('[data-ab="pb"]').value))) / 100;
    const r = twoProportionTest(nA, Math.round(nA * pa), nB, Math.round(nB * pb));
    const loose = r.ci95Low <= 0 && r.ci95High >= 0;
    resEl.innerHTML = `<div class="ab-bars">
        <div class="ab-bar-row"><span>A 组</span><div class="ab-bar"><i style="width:${Math.max(2, r.pA * 100)}%;background:#8aa6a0"></i></div><b>${(r.pA * 100).toFixed(2)}%</b></div>
        <div class="ab-bar-row"><span>B 组</span><div class="ab-bar"><i style="width:${Math.max(2, r.pB * 100)}%;background:#0d9478"></i></div><b>${(r.pB * 100).toFixed(2)}%</b></div>
      </div>
      <div class="mll-stats-grid ab-stats">
        <div><span>绝对提升（B−A）</span><b>${(r.diff * 100 >= 0 ? '+' : '') + (r.diff * 100).toFixed(2)} pp</b></div>
        <div><span>相对提升</span><b>${r.liftPct == null ? '—' : `${r.liftPct >= 0 ? '+' : ''}${r.liftPct.toFixed(1)}%`}</b></div>
        <div><span>z 值</span><b>${Number.isFinite(r.z) ? r.z.toFixed(2) : '—'}</b></div>
        <div><span>双侧 p 值</span><b>${r.pValue < 0.0001 ? '<0.0001' : r.pValue.toFixed(4)}</b></div>
        <div><span>差值 95% 置信区间</span><b>${(r.ci95Low * 100).toFixed(2)} ~ ${(r.ci95High * 100).toFixed(2)} pp</b></div>
      </div>
      <p class="mll-verdict ${r.significant ? 'is-sig' : 'is-ns'}">${r.significant ? '在 α = 0.05 下差异显著：B 组与 A 组差异不太可能只由随机波动造成。' : `在 α = 0.05 下差异不显著：样本量或提升幅度不足，置信区间${loose ? '跨过 0' : '包含 0'}，不能急着下结论。`}</p>
      <p class="small muted">两比例 z 检验（合并比例计算标准误，正态近似）；实际实验还需注意随机分组、单次主指标与避免偷看数据。</p>`;
  };
  ['nA', 'pa', 'nB', 'pb'].forEach((k) => {
    const el = root.querySelector(`[data-ab="${k}"]`);
    on(el, 'input', compute); on(el, 'change', compute);
  });
  compute();
  const cleanup = cleanupBase(root, cleanups);
  activeCleanups.add(cleanup);
  return cleanup;
}

const ML_SETUPS = { linreg: setupLinreg, logreg: setupLogreg, kmeans: setupKmeans, distlab: setupDistLab, abtest: setupAbLab };

export function mountMlViz(container, courseId, lessonIdx, labKey = null) {
  if (!container) return null;
  const group = labsForMlCourse(courseId, lessonIdx);
  const lab = group.find((l) => l.key === labKey) || group[0];
  const setup = lab && ML_SETUPS[lab.key];
  if (!setup) return null;
  container.innerHTML = '';
  let cleanup = () => {};
  try { cleanup = setup(container) || (() => {}); } catch (e) {
    container.innerHTML = `<div class="dv-error-fallback">可视化加载失败：${String(e && e.message || e).replace(/[<>&]/g, '')}</div>`;
    return null;
  }
  let disposed = false;
  const once = () => { if (disposed) return; disposed = true; try { cleanup(); } catch { /* ignore */ } activeCleanups.delete(once); };
  activeCleanups.add(once);
  return { dispose: once };
}
