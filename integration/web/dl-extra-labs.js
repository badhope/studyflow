import { ensureVendor } from './vendor-loader.js';
/* StudyFlow · v0.26.0 2D 交互实验室扩展：RNN/LSTM/GRU、过拟合与正则化、Embedding 与位置编码
   全部为纯原生 SVG/Canvas + 确定性教学计算，不依赖 WebGL；数学函数导出供单测。 */

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sig = (z) => 1 / (1 + Math.exp(-clamp(z, -20, 20)));
const fmt = (v, d = 2) => Number(v).toFixed(d);

/* ======================= 1. RNN / LSTM / GRU ======================= */
export const RNN_TOKENS = ['小猫', '坐在', '垫子', '上', '打呼噜'];
const RNN_X = [0.8, -0.5, 1.0, 0.25, 0.9, -0.3, 0.55, 0.7];

function rnnStep(cell, x, h, c, w = 0.9, forgetBias = 2) {
  if (cell === 'rnn') {
    const z = w * h + x - 0.15;
    return { h: Math.tanh(z), c: 0, gates: { z: Math.tanh(z) } };
  }
  if (cell === 'gru') {
    const zh = sig(x + 0.35 * h - 0.2);
    const r = sig(x + 0.35 * h + 0.4);
    const cand = Math.tanh(0.8 * (r * h) + x);
    return { h: (1 - zh) * h + zh * cand, c: 0, gates: { z: zh, r, cand } };
  }
  // LSTM
  const i = sig(x + 0.4 * h + 0.1);
  const f = sig(x + 0.4 * h + forgetBias);
  const o = sig(x + 0.4 * h - 0.1);
  const g = Math.tanh(x + 0.4 * h);
  const nc = f * c + i * g;
  const nh = o * Math.tanh(nc);
  return { h: nh, c: nc, gates: { i, f, o, g } };
}

/** 运行一段序列，返回每个时间步的隐藏状态、细胞状态与门值。 */
export function rnnTrace({ cell = 'rnn', steps = 5, forgetBias = 2 } = {}) {
  const n = clamp(Math.round(Number(steps) || 5), 1, 24);
  let h = 0, c = 0;
  const trace = [];
  for (let t = 0; t < n; t += 1) {
    const x = RNN_X[t % RNN_X.length];
    const prev = { h, c };
    const out = rnnStep(cell, x, h, c, 0.9, forgetBias);
    h = out.h; c = out.c;
    trace.push({
      t, token: RNN_TOKENS[t % RNN_TOKENS.length], x,
      h, c, prevH: prev.h, prevC: prev.c, gates: out.gates,
    });
  }
  return { cell, steps: n, forgetBias, trace, finalH: h, finalC: c };
}

/** 以中心差分估计第 steps 步隐藏状态对初始隐藏状态的梯度绝对值：展示梯度消失。 */
export function rnnGradient({ cell = 'rnn', steps = 10, forgetBias = 2, w = 0.9 } = {}) {
  const n = clamp(Math.round(Number(steps) || 10), 1, 60);
  const run = (h0) => {
    let h = h0, c = 0;
    for (let t = 0; t < n; t += 1) {
      const out = rnnStep(cell, RNN_X[t % RNN_X.length], h, c, w, forgetBias);
      h = out.h; c = out.c;
    }
    return h;
  };
  const eps = 1e-4;
  const h0 = 0.35;
  const grad = Math.abs((run(h0 + eps) - run(h0 - eps)) / (2 * eps));
  const base = Math.abs((run(eps) - run(-eps)) / (2 * eps)) || 1;
  return { steps: n, grad, relative: grad / base, finalH: run(h0) };
}

function setupRnnLab(root) {
  const offs = [];
  const on = (el, ev, fn) => { if (!el) return; el.addEventListener(ev, fn); offs.push(() => el.removeEventListener(ev, fn)); };
  let cell = 'rnn', forgetBias = 2, cursor = 0;
  const seqLens = [5, 10, 20];
  root.innerHTML = `
    <div class="dv-lab dv-rnn-lab">
      <div class="dv-stage dv-rnn-stage">
        <div class="dv-rnn-tokens" data-rnn-tokens></div>
        <svg class="dv-svg dv-rnn-svg" viewBox="0 0 720 280" role="img" aria-label="循环神经网络按时间步展开示意"></svg>
        <div class="dv-rnn-gradient" data-rnn-grad></div>
      </div>
      <div class="dv-controls">
        <div class="dv-control-block">
          <div class="dv-control-title">循环单元</div>
          <div class="dv-seg" role="group" aria-label="选择循环单元">
            <button type="button" data-rnn-cell="rnn" class="active">RNN</button>
            <button type="button" data-rnn-cell="lstm">LSTM</button>
            <button type="button" data-rnn-cell="gru">GRU</button>
          </div>
          <p class="dv-formula" data-rnn-formula>hₜ = tanh(W hₜ₋₁ + xₜ)</p>
        </div>
        <div class="dv-control-block">
          <div class="dv-control-title">时间步</div>
          <label class="dv-range"><span>查看第 <output data-rnn-step-out>1</output> 步</span><input type="range" data-rnn-step min="0" max="4" step="1" value="0" /></label>
          <label class="dv-range"><span>遗忘门偏置 b<sub>f</sub>（仅 LSTM）</span><output data-rnn-bf-out>2.0</output><input type="range" data-rnn-bf min="-2" max="4" step="0.5" value="2" /></label>
        </div>
        <div class="dv-readout dv-readout-main">
          <span>隐藏状态 h<sub>t</sub></span><b data-rnn-h>—</b>
          <span class="dv-rnn-c-label">细胞状态 c<sub>t</sub></span><b data-rnn-c>—</b>
          <div class="dv-meter"><i data-rnn-meter style="width:0%"></i></div>
          <small data-rnn-current>—</small>
        </div>
        <div class="dv-mini-actions">
          <button type="button" class="dv-btn" data-rnn-play>自动播放</button>
          <button type="button" class="dv-btn" data-rnn-reset>回到第一步</button>
        </div>
      </div>
    </div>`;
  const tokensEl = root.querySelector('[data-rnn-tokens]');
  const svg = root.querySelector('.dv-rnn-svg');
  const gradEl = root.querySelector('[data-rnn-grad]');
  const stepInput = root.querySelector('[data-rnn-step]');
  const stepOut = root.querySelector('[data-rnn-step-out]');
  const bfInput = root.querySelector('[data-rnn-bf]');
  const bfOut = root.querySelector('[data-rnn-bf-out]');
  const outH = root.querySelector('[data-rnn-h]');
  const outC = root.querySelector('[data-rnn-c]');
  const meter = root.querySelector('[data-rnn-meter]');
  const current = root.querySelector('[data-rnn-current]');
  const formula = root.querySelector('[data-rnn-formula]');
  let timer = null;
  const n = 5;
  const formulaText = () => cell === 'rnn'
    ? 'hₜ = tanh(W hₜ₋₁ + xₜ)'
    : cell === 'lstm'
      ? 'f, i, o = σ(·)，cₜ = f⊙cₜ₋₁ + i⊙g，hₜ = o⊙tanh(cₜ)'
      : 'z, r = σ(·)，h̃ = tanh(r⊙hₜ₋₁ + xₜ)，hₜ = (1−z)⊙hₜ₋₁ + z⊙h̃';
  const render = () => {
    const data = rnnTrace({ cell, steps: n, forgetBias });
    const tr = data.trace;
    cursor = clamp(cursor, 0, tr.length - 1);
    stepInput.max = String(tr.length - 1); stepInput.value = String(cursor);
    stepOut.textContent = String(cursor + 1);
    formula.textContent = formulaText();
    tokensEl.innerHTML = tr.map((s, i) => `<button type="button" class="dv-rnn-token${i === cursor ? ' active' : ''}" data-rnn-jump="${i}"><i>x${i + 1}</i><span>${s.token}</span><small>${fmt(s.x, 1)}</small></button>`).join('');
    // 展开图：隐藏状态节点 + 前一步到当前步箭头
    const xs = tr.map((_, i) => 56 + i * (608 / (tr.length - 1 || 1)));
    let edges = '';
    for (let i = 1; i < tr.length; i += 1) {
      const a = tr[i - 1].h, b = tr[i].h;
      edges += `<path d="M ${xs[i - 1]} 128 C ${xs[i - 1] + 34} 128, ${xs[i] - 34} 128, ${xs[i]} 128" class="dv-rnn-edge" stroke-width="${(1 + Math.min(4, Math.abs(b) * 3)).toFixed(2)}"/>`;
      edges += `<text x="${(xs[i - 1] + xs[i]) / 2}" y="116" class="dv-rnn-edge-label">×W</text>`;
    }
    svg.innerHTML = `
      <text x="18" y="24" class="dv-svg-note">每个时间步读入一个词，把隐藏状态 h 往后传；点上方词语查看该步状态</text>
      ${edges}
      ${tr.map((s, i) => {
        const x = xs[i];
        const active = i === cursor ? ' active' : '';
        const r = 18 + Math.min(10, Math.abs(s.h) * 16);
        return `<g class="dv-rnn-node${active}" data-rnn-node="${i}">
          <circle cx="${x}" cy="128" r="${r.toFixed(1)}"/>
          <text x="${x}" y="133" text-anchor="middle" class="dv-rnn-node-val">${fmt(s.h, 2)}</text>
          <text x="${x}" y="170" text-anchor="middle" class="dv-rnn-node-step">t=${i + 1}</text>
          <text x="${x}" y="186" text-anchor="middle" class="dv-rnn-node-token">${s.token}</text>
        </g>`;
      }).join('')}
      ${cell === 'lstm' ? `<text x="360" y="232" text-anchor="middle" class="dv-svg-note">LSTM 细胞状态 cₜ₌${cursor + 1} = ${fmt(tr[cursor].c, 2)}（保留下来的长程信息）</text>` : ''}`;
    const s = tr[cursor];
    outH.textContent = fmt(s.h, 3);
    outC.textContent = cell === 'lstm' ? fmt(s.c, 3) : '—';
    meter.style.width = `${Math.round(Math.abs(s.h) * 100)}%`;
    if (cell === 'lstm') {
      current.textContent = `f=${fmt(s.gates.f, 2)} · i=${fmt(s.gates.i, 2)} · o=${fmt(s.gates.o, 2)} · g=${fmt(s.gates.g, 2)}`;
    } else if (cell === 'gru') {
      current.textContent = `z=${fmt(s.gates.z, 2)} · r=${fmt(s.gates.r, 2)} · 候选=${fmt(s.gates.cand, 2)}`;
    } else {
      current.textContent = `x=${fmt(s.x, 2)} → tanh(z)=${fmt(s.h, 2)}`;
    }
    // 梯度消失对比条
    const grads = seqLens.map((L) => rnnGradient({ cell, steps: L, forgetBias }));
    const max = Math.max(...grads.map((g) => g.grad), 1e-6);
    gradEl.innerHTML = `<div class="dv-rnn-grad-title">长序列梯度流（∂h<sub>N</sub>/∂h<sub>0</sub> 绝对值，中心差分）</div>
      <div class="dv-rnn-grad-bars">${grads.map((g, i) => `<div class="dv-rnn-grad-row"><span>${seqLens[i]} 步</span><div class="dv-bar"><i style="width:${Math.max(2, Math.round((g.grad / max) * 100))}%"></i></div><b>${g.grad < 1e-4 ? g.grad.toExponential(1) : fmt(g.grad, 4)}</b></div>`).join('')}</div>
      <div class="dv-rnn-grad-note">${cell === 'rnn' ? 'RNN 连乘导数，序列一长梯度就容易衰减到接近 0；这就是梯度消失。' : '门控给梯度提供了一条“高速路”，但仍要配合梯度裁剪与合理初始化。'}</div>`;
    root.querySelectorAll('[data-rnn-jump]').forEach((b) => { b.onclick = () => { cursor = Number(b.dataset.rnnJump); render(); }; });
  };
  const stopPlay = () => { if (timer) { clearInterval(timer); timer = null; } const pb = root.querySelector('[data-rnn-play]'); if (pb) pb.textContent = '自动播放'; };
  root.querySelectorAll('[data-rnn-cell]').forEach((b) => on(b, 'click', () => {
    cell = b.dataset.rnnCell;
    root.querySelectorAll('[data-rnn-cell]').forEach((x) => x.classList.toggle('active', x === b));
    bfInput.disabled = cell !== 'lstm';
    cursor = 0; stopPlay(); render();
  }));
  on(stepInput, 'input', () => { cursor = Number(stepInput.value); stopPlay(); render(); });
  on(bfInput, 'input', () => { forgetBias = Number(bfInput.value); bfOut.textContent = fmt(forgetBias, 1); stopPlay(); render(); });
  on(root.querySelector('[data-rnn-play]'), 'click', (e) => {
    if (timer) { stopPlay(); return; }
    e.target.textContent = '暂停';
    timer = setInterval(() => { cursor = (cursor + 1) % n; render(); }, 900);
  });
  on(root.querySelector('[data-rnn-reset]'), 'click', () => { cursor = 0; stopPlay(); render(); });
  bfInput.disabled = true;
  render();
  return () => { stopPlay(); for (const f of offs) { try { f(); } catch { /* ignore */ } } };
}

/* ======================= 2. 过拟合与正则化 ======================= */
function lcg(seed = 7) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

export function regularizationDataset(noise = 0.18, seed = 7) {
  const rnd = lcg(seed);
  const pts = [];
  const r = () => (rnd() * 2 - 1) * noise;
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * Math.PI;
    pts.push({ x: Math.cos(a) * 0.75 + r(), y: Math.sin(a) * 0.75 + r(), label: 0, split: i % 4 === 0 ? 'val' : 'train' });
    pts.push({ x: -Math.cos(a) * 0.75 + r(), y: -Math.sin(a) * 0.75 + r(), label: 1, split: i % 4 === 0 ? 'val' : 'train' });
  }
  return pts;
}

export function polyFeatures(x, y, degree = 1) {
  const f = [1];
  for (let d = 1; d <= degree; d += 1) {
    for (let i = d; i >= 0; i -= 1) f.push((x ** i) * (y ** (d - i)));
  }
  return f;
}

/** 多项式逻辑回归 + L2：真实梯度下降训练，返回曲线与网格预测，用来演示过拟合与正则化。 */
export function trainRegularizationDemo({ degree = 1, lambda = 0, noise = 0.18, steps = 120 } = {}) {
  const deg = clamp(Math.round(Number(degree) || 1), 1, 5);
  const lam = Math.max(0, Number(lambda) || 0);
  const pts = regularizationDataset(noise);
  const train = pts.filter((p) => p.split === 'train');
  const val = pts.filter((p) => p.split === 'val');
  const dim = polyFeatures(0, 0, deg).length;
  let w = new Array(dim).fill(0);
  const lossOf = (set) => {
    let loss = 0, acc = 0;
    for (const p of set) {
      const z = polyFeatures(p.x, p.y, deg).reduce((s, v, i) => s + v * w[i], 0);
      const prob = clamp(sig(z), 1e-6, 1 - 1e-6);
      loss += -(p.label ? Math.log(prob) : Math.log(1 - prob));
      if ((prob >= 0.5 ? 1 : 0) === p.label) acc += 1;
    }
    return { loss: loss / set.length, acc: acc / set.length };
  };
  const curves = [];
  const lr = 0.55;
  for (let epoch = 0; epoch < steps; epoch += 1) {
    const grad = new Array(dim).fill(0);
    for (const p of train) {
      const f = polyFeatures(p.x, p.y, deg);
      const z = f.reduce((s, v, i) => s + v * w[i], 0);
      const err = sig(z) - p.label;
      for (let i = 0; i < dim; i += 1) grad[i] += err * f[i];
    }
    for (let i = 0; i < dim; i += 1) {
      const reg = i === 0 ? 0 : lam * w[i];
      w[i] -= lr * (grad[i] / train.length + reg);
    }
    if (epoch % 4 === 0 || epoch === steps - 1) {
      const tr = lossOf(train), va = lossOf(val);
      curves.push({ epoch, trainLoss: tr.loss, valLoss: va.loss, trainAcc: tr.acc, valAcc: va.acc });
    }
  }
  const last = curves[curves.length - 1];
  const bestIdx = curves.reduce((bi, c, i) => (c.valLoss < curves[bi].valLoss ? i : bi), 0);
  const grid = [];
  for (let gy = 0; gy < 24; gy += 1) {
    const row = [];
    for (let gx = 0; gx < 32; gx += 1) {
      const x = -1.35 + (gx / 31) * 2.7;
      const y = 1.15 - (gy / 23) * 2.3;
      const z = polyFeatures(x, y, deg).reduce((s, v, i) => s + v * w[i], 0);
      row.push(sig(z));
    }
    grid.push(row);
  }
  return { degree: deg, lambda: lam, noise, steps, weights: w, curves, last, best: curves[bestIdx], grid, trainCount: train.length, valCount: val.length };
}

function setupRegularLab(root) {
  const offs = [];
  const on = (el, ev, fn) => { if (!el) return; el.addEventListener(ev, fn); offs.push(() => el.removeEventListener(ev, fn)); };
  let degree = 2, lambda = 0.02, noise = 0.18;
  root.innerHTML = `
    <div class="dv-lab dv-reg-lab">
      <div class="dv-stage dv-reg-stage">
        <canvas class="dv-reg-canvas" width="640" height="330" role="img" aria-label="过拟合与正则化 2D 决策边界"></canvas>
        <div class="dv-reg-legend"><span><i class="dot a"></i>类别 A</span><span><i class="dot b"></i>类别 B</span><span><i class="ring"></i>验证集点</span><span>背景色 = 模型预测概率</span></div>
      </div>
      <div class="dv-controls">
        <div class="dv-control-block">
          <div class="dv-control-title">模型复杂度（多项式阶数）</div>
          <div class="dv-seg" role="group" aria-label="选择多项式阶数">
            ${[1, 2, 3, 4, 5].map((d) => `<button type="button" data-reg-deg="${d}"${d === degree ? ' class="active"' : ''}>${d}</button>`).join('')}
          </div>
          <label class="dv-range"><span>L2 正则强度 λ</span><output data-reg-lambda-out>0.02</output><input type="range" data-reg-lambda min="0" max="0.5" step="0.01" value="0.02" /></label>
          <label class="dv-range"><span>数据噪声</span><output data-reg-noise-out>0.18</output><input type="range" data-reg-noise min="0" max="0.35" step="0.03" value="0.18" /></label>
        </div>
        <div class="dv-readout dv-readout-main">
          <span>训练损失 / 验证损失</span><b data-reg-loss>—</b>
          <span class="dv-rnn-c-label">训练准确率 / 验证准确率</span><b data-reg-acc>—</b>
          <div class="dv-meter"><i data-reg-meter style="width:0%"></i></div>
          <small data-reg-hint>—</small>
        </div>
        <div class="dv-mini-actions">
          <button type="button" class="dv-btn" data-reg-auto>走一步训练（+20 轮）</button>
          <button type="button" class="dv-btn" data-reg-reset>重置到欠拟合</button>
        </div>
        <div class="dv-reg-curve" data-reg-curve></div>
      </div>
    </div>`;
  const canvas = root.querySelector('.dv-reg-canvas');
  const ctx = canvas.getContext('2d');
  const lossEl = root.querySelector('[data-reg-loss]'), accEl = root.querySelector('[data-reg-acc]'), hintEl = root.querySelector('[data-reg-hint]');
  const meter = root.querySelector('[data-reg-meter]'), curveEl = root.querySelector('[data-reg-curve]');
  const lamOut = root.querySelector('[data-reg-lambda-out]'), noiseOut = root.querySelector('[data-reg-noise-out]');
  let extraSteps = 0, timer = null;
  const stopPlay = () => { if (timer) { clearInterval(timer); timer = null; root.querySelector('[data-reg-auto]').textContent = '走一步训练（+20 轮）'; } };
  const draw = () => {
    const data = trainRegularizationDemo({ degree, lambda, noise, steps: 120 + extraSteps });
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    const cellW = W / 32, cellH = H / 24;
    for (let gy = 0; gy < 24; gy += 1) for (let gx = 0; gx < 32; gx += 1) {
      const p = data.grid[gy][gx];
      const r = Math.round(30 + p * 190), g = Math.round(120 - p * 70), b = Math.round(120 + (1 - p) * 70);
      ctx.fillStyle = `rgba(${r},${g},${b},0.38)`;
      ctx.fillRect(gx * cellW, gy * cellH, cellW + 1, cellH + 1);
    }
    for (const p of regularizationDataset(noise)) {
      const px = ((p.x + 1.35) / 2.7) * W, py = ((1.15 - p.y) / 2.3) * H;
      ctx.beginPath(); ctx.arc(px, py, p.split === 'val' ? 6 : 5, 0, Math.PI * 2);
      ctx.fillStyle = p.label ? '#e48f2a' : '#0e9d81';
      ctx.fill();
      if (p.split === 'val') { ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke(); }
    }
    const last = data.last, gap = last.valLoss - last.trainLoss;
    lossEl.textContent = `${fmt(last.trainLoss, 3)} / ${fmt(last.valLoss, 3)}`;
    accEl.textContent = `${Math.round(last.trainAcc * 100)}% / ${Math.round(last.valAcc * 100)}%`;
    meter.style.width = `${Math.round(last.valAcc * 100)}%`;
    let hint;
    if (last.trainAcc < 0.75) hint = '欠拟合：模型复杂度太低，连训练集都没学会。试试提高阶数。';
    else if (gap > 0.15 || last.trainAcc - last.valAcc > 0.2) hint = '过拟合：训练集很好，但验证集变差；提高 L2 或降低阶数、减小噪声再试。';
    else hint = '拟合较稳：训练与验证差距不大，这就是我们要找的平衡点。';
    hintEl.textContent = hint;
    // 损失曲线（SVG polyline）
    const maxLoss = Math.max(...data.curves.map((c) => Math.max(c.trainLoss, c.valLoss)), 0.1);
    const pts = (key) => data.curves.map((c, i) => `${(i / (data.curves.length - 1 || 1) * 260).toFixed(1)},${(72 - (c[key] / maxLoss) * 60).toFixed(1)}`).join(' ');
    curveEl.innerHTML = `<div class="dv-reg-curve-title"><span>损失曲线</span><span><i class="a"></i>训练 <i class="b"></i>验证</span></div>
      <svg viewBox="0 0 270 82" role="img" aria-label="训练与验证损失曲线"><line x1="0" y1="72" x2="260" y2="72" class="axis"/><polyline points="${pts('trainLoss')}" class="line train"/><polyline points="${pts('valLoss')}" class="line val"/></svg>`;
  };
  root.querySelectorAll('[data-reg-deg]').forEach((b) => on(b, 'click', () => {
    degree = Number(b.dataset.regDeg);
    root.querySelectorAll('[data-reg-deg]').forEach((x) => x.classList.toggle('active', x === b));
    stopPlay(); draw();
  }));
  on(root.querySelector('[data-reg-lambda]'), 'input', (e) => { lambda = Number(e.target.value); lamOut.textContent = fmt(lambda, 2); stopPlay(); draw(); });
  on(root.querySelector('[data-reg-noise]'), 'input', (e) => { noise = Number(e.target.value); noiseOut.textContent = fmt(noise, 2); stopPlay(); draw(); });
  on(root.querySelector('[data-reg-auto]'), 'click', (e) => {
    if (timer) { stopPlay(); return; }
    e.target.textContent = '暂停训练';
    timer = setInterval(() => { extraSteps += 20; draw(); }, 700);
  });
  on(root.querySelector('[data-reg-reset]'), 'click', () => { stopPlay(); extraSteps = 0; degree = 1; lambda = 0; noise = 0.18; root.querySelectorAll('[data-reg-deg]').forEach((x) => x.classList.toggle('active', Number(x.dataset.regDeg) === 1)); root.querySelector('[data-reg-lambda]').value = '0'; root.querySelector('[data-reg-noise]').value = '0.18'; lamOut.textContent = '0.00'; noiseOut.textContent = '0.18'; draw(); });
  draw();
  return () => { stopPlay(); for (const f of offs) { try { f(); } catch { /* ignore */ } } };
}

/* ======================= 3. Embedding 与位置编码 ======================= */
const EMB_TOKENS = ['小猫', '坐在', '垫子', '上', '打呼噜'];
function tokenEmbedding(row, d) {
  const out = [];
  for (let j = 0; j < d; j += 1) {
    out.push(Math.sin((row + 1) * (j + 1) * 1.37 + 0.4) * 0.9);
  }
  return out;
}
export function positionalEncoding(len = 5, d = 8) {
  const rows = [];
  for (let pos = 0; pos < len; pos += 1) {
    const row = [];
    for (let j = 0; j < d; j += 1) {
      const pair = Math.floor(j / 2);
      const denom = 10000 ** ((2 * pair) / d);
      row.push(j % 2 === 0 ? Math.sin(pos / denom) : Math.cos(pos / denom));
    }
    rows.push(row);
  }
  return rows;
}
export function embeddingLab({ len = 5, d = 8 } = {}) {
  const n = clamp(Math.round(Number(len) || 5), 1, 8);
  const dim = [4, 8, 12].includes(Number(d)) ? Number(d) : 8;
  const emb = Array.from({ length: n }, (_, i) => tokenEmbedding(i, dim));
  const pos = positionalEncoding(n, dim);
  const sum = emb.map((row, i) => row.map((v, j) => v + pos[i][j]));
  return { tokens: EMB_TOKENS.slice(0, n), d: dim, emb, pos, sum };
}
function heatColor(v, lo = -1, hi = 1) {
  const t = clamp((v - lo) / (hi - lo || 1), 0, 1);
  const r = Math.round(238 - t * 220), g = Math.round(247 - t * 115), b = Math.round(241 - t * 80);
  return `rgb(${r},${g},${b})`;
}
function heatTable(title, rows, tokens, colorLo, colorHi, activeRow) {
  const cell = 34;
  return `<div class="dv-emb-table"><div class="dv-emb-title">${title}</div><table><thead><tr><th></th>${rows[0].map((_, j) => `<th>d${j + 1}</th>`).join('')}</tr></thead><tbody>${rows.map((row, i) => `<tr class="${i === activeRow ? 'active' : ''}"><th>${i + 1}·${tokens[i] || ''}</th>${row.map((v) => `<td style="background:${heatColor(v, colorLo, colorHi)}" title="${fmt(v, 2)}">${fmt(v, 1)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function setupEmbeddingLab(root) {
  const offs = [];
  const on = (el, ev, fn) => { if (!el) return; el.addEventListener(ev, fn); offs.push(() => el.removeEventListener(ev, fn)); };
  let len = 5, d = 8, cursor = 2;
  root.innerHTML = `
    <div class="dv-lab dv-emb-lab">
      <div class="dv-stage dv-emb-stage" data-emb-stage></div>
      <div class="dv-controls">
        <div class="dv-control-block">
          <div class="dv-control-title">序列长度</div>
          <div class="dv-seg"><button type="button" data-emb-len="3">3 词</button><button type="button" data-emb-len="5" class="active">5 词</button></div>
          <div class="dv-control-title" style="margin-top:12px">向量维度 d_model</div>
          <div class="dv-seg"><button type="button" data-emb-d="4">4</button><button type="button" data-emb-d="8" class="active">8</button><button type="button" data-emb-d="12">12</button></div>
        </div>
        <div class="dv-readout dv-readout-main">
          <span>正在查看 token</span><b data-emb-token>—</b>
          <small data-emb-note>输入 = 词嵌入 + 位置编码；同一个词在不同位置会得到不同的输入向量。</small>
        </div>
        <div class="dv-mini-actions">
          <button type="button" class="dv-btn" data-emb-prev>← 上一个词</button>
          <button type="button" class="dv-btn" data-emb-next>下一个词 →</button>
        </div>
      </div>
    </div>`;
  const stage = root.querySelector('[data-emb-stage]');
  const tokenEl = root.querySelector('[data-emb-token]');
  const render = () => {
    const data = embeddingLab({ len, d });
    cursor = clamp(cursor, 0, data.tokens.length - 1);
    tokenEl.textContent = `第 ${cursor + 1} 个词「${data.tokens[cursor]}」`;
    stage.innerHTML = `<div class="dv-emb-formula">输入 X = Embedding(token) + PositionalEncoding(pos)：每个位置一条 d_model 维向量，位置编码用不同频率的 sin / cos 波形区分先后顺序。</div>
      <div class="dv-emb-grid">
        ${heatTable('① 词嵌入查表', data.emb, data.tokens, -1, 1, cursor)}
        <div class="dv-emb-plus">+</div>
        ${heatTable('② 位置编码 sin / cos', data.pos, data.tokens, -1, 1, cursor)}
        <div class="dv-emb-plus">=</div>
        ${heatTable('③ 相加 → 送入注意力', data.sum, data.tokens, -2, 2, cursor)}
      </div>
      <div class="dv-emb-picker">${data.tokens.map((t, i) => `<button type="button" data-emb-pick="${i}" class="${i === cursor ? 'active' : ''}">${t}</button>`).join('')}</div>`;
    stage.querySelectorAll('[data-emb-pick]').forEach((b) => { b.onclick = () => { cursor = Number(b.dataset.embPick); render(); }; });
  };
  root.querySelectorAll('[data-emb-len]').forEach((b) => on(b, 'click', () => { len = Number(b.dataset.embLen); root.querySelectorAll('[data-emb-len]').forEach((x) => x.classList.toggle('active', x === b)); render(); }));
  root.querySelectorAll('[data-emb-d]').forEach((b) => on(b, 'click', () => { d = Number(b.dataset.embD); root.querySelectorAll('[data-emb-d]').forEach((x) => x.classList.toggle('active', x === b)); render(); }));
  on(root.querySelector('[data-emb-prev]'), 'click', () => { cursor = (cursor - 1 + len) % len; render(); });
  on(root.querySelector('[data-emb-next]'), 'click', () => { cursor = (cursor + 1) % len; render(); });
  render();
  return () => { for (const f of offs) { try { f(); } catch { /* ignore */ } } };
}

// H2：TensorFlow.js 真实小模型 2D 演示（浏览器内实时训练一个两层 MLP，观察决策边界随 epoch 变化）
function setupRealTfLab(root) {
  if (!window.tf) {
    root.innerHTML = '<div class="rtf-lab"><div class="rtf-loading small muted">正在加载 TensorFlow.js 真实训练环境…</div></div>';
    let disposed = false; let inner = null;
    ensureVendor('tf').then(() => {
      if (disposed) return;
      inner = setupRealTfLab(root);
    }).catch(() => {
      if (!disposed) root.innerHTML = '<div class="dv-error-fallback">TensorFlow.js 加载失败，请检查网络后刷新重试</div>';
    });
    return () => { disposed = true; if (typeof inner === 'function') { try { inner(); } catch { /* ignore */ } } };
  }
  root.innerHTML = `
    <div class="rtf-lab">
      <div class="rtf-bar">
        <label>隐藏层宽度 <select data-rtf-width class="input small"><option value="4">4</option><option value="8" selected>8</option><option value="16">16</option></select></label>
        <label>学习率 <select data-rtf-lr class="input small"><option value="0.03">0.03</option><option value="0.1" selected>0.1</option></select></label>
        <label>数据形状 <select data-rtf-data class="input small"><option value="spiral" selected>双螺旋</option><option value="xor">异或</option></select></label>
        <button type="button" class="dv-btn primary" data-rtf-train>开始真实训练</button>
        <button type="button" class="dv-btn" data-rtf-reset>重新初始化</button>
        <span class="small muted" data-rtf-status>等待开始</span>
      </div>
      <div class="rtf-grid">
        <canvas class="rtf-canvas" data-rtf-canvas width="420" height="320" aria-label="TensorFlow.js 实时训练决策边界"></canvas>
        <div class="rtf-side">
          <div class="small muted" data-rtf-stat>TensorFlow.js 可用：${typeof window !== 'undefined' && window.tf ? '是' : '否'}</div>
          <div class="rtf-loss" data-rtf-loss>loss — · acc —</div>
          <div class="rtf-log small muted" data-rtf-log>点击「开始真实训练」，模型会在你的浏览器里用 Adam 优化器实时更新权重，右侧文字与左侧背景色同步变化。</div>
        </div>
      </div>
    </div>`;
  const $ = (sel) => root.querySelector(sel);
  const canvas = $('[data-rtf-canvas]'); const ctx = canvas ? canvas.getContext('2d') : null;
  const statusEl = $('[data-rtf-status]'); const lossEl = $('[data-rtf-loss]'); const logEl = $('[data-rtf-log]'); const statEl = $('[data-rtf-stat]');
  let model = null; let xs = null; let ys = null; let pts = []; let running = false; let disposed = false; let epoch = 0; let lastLoss = null; let lastAcc = null;
  const cleanModel = () => { if (model) { try { model.dispose(); } catch { /* ignore */ } model = null; } };
  const genData = (kind) => {
    const rnd = lcg(kind === 'xor' ? 11 : 23); pts = [];
    for (let i = 0; i < 180; i += 1) {
      let x = 0, y = 0, label = 0;
      if (kind === 'xor') {
        x = rnd() * 2 - 1; y = rnd() * 2 - 1; label = (x * y >= 0) ? 1 : 0;
        x += (rnd() - 0.5) * 0.12; y += (rnd() - 0.5) * 0.12;
      } else {
        const t = 3.2 * Math.PI * rnd(); const r = 0.15 + 0.75 * rnd(); const c = i < 90 ? 1 : -1;
        x = c * r * Math.cos(t) + (rnd() - 0.5) * 0.06; y = c * r * Math.sin(t) + (rnd() - 0.5) * 0.06; label = i < 90 ? 1 : 0;
      }
      pts.push({ x, y, label });
    }
    if (xs) xs.dispose(); if (ys) ys.dispose();
    xs = window.tf.tensor2d(pts.map((p) => [p.x, p.y]));
    ys = window.tf.tensor2d(pts.map((p) => [p.label]));
  };
  const build = () => {
    cleanModel();
    const tf = window.tf; const width = Number($('[data-rtf-width]').value || 8); const lr = Number($('[data-rtf-lr]').value || 0.1);
    model = tf.sequential();
    model.add(tf.layers.dense({ units: width, activation: 'relu', inputShape: [2] }));
    model.add(tf.layers.dense({ units: width, activation: 'relu' }));
    model.add(tf.layers.dense({ units: 1, activation: 'sigmoid' }));
    model.compile({ optimizer: tf.train.adam(lr), loss: 'binaryCrossentropy', metrics: ['accuracy'] });
  };
  const draw = () => {
    if (!ctx || !model) return;
    const w = canvas.width, h = canvas.height, n = 30;
    ctx.fillStyle = '#f7f3e8'; ctx.fillRect(0, 0, w, h);
    const grid = [];
    for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) grid.push([-1.35 + (i / (n - 1)) * 2.7, -1.1 + (j / (n - 1)) * 2.2]);
    const probs = window.tf.tidy(() => model.predict(window.tf.tensor2d(grid)).dataSync());
    const cw = w / n, ch = h / n;
    for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) {
      const p = probs[(n - 1 - j) * n + i];
      ctx.fillStyle = p >= 0.5 ? `rgba(13,148,120,${0.12 + 0.42 * p})` : `rgba(196,92,68,${0.12 + 0.42 * (1 - p)})`;
      ctx.fillRect(i * cw, j * ch, cw + 1, ch + 1);
    }
    for (const p of pts) {
      const px = ((p.x + 1.35) / 2.7) * w; const py = (1 - (p.y + 1.1) / 2.2) * h;
      ctx.beginPath(); ctx.arc(px, py, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = p.label ? '#0d9478' : '#c45c44'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1; ctx.stroke();
    }
  };
  const runTrain = async () => {
    if (!window.tf) { if (statusEl) statusEl.textContent = '当前页面未加载 TensorFlow.js，无法真实训练'; return; }
    if (running) return; running = true; epoch = 0;
    genData($('[data-rtf-data]').value); build(); draw();
    if (statusEl) statusEl.textContent = '真实训练中…';
    const total = 90;
    for (let i = 0; i < total && !disposed; i += 1) {
      const r = await model.fit(xs, ys, { epochs: 1, batchSize: 32, verbose: 0 });
      epoch += 1;
      lastLoss = Number(r.history.loss[0]); lastAcc = Number((r.history.acc || r.history.accuracy || [0])[0]);
      if (lossEl) lossEl.textContent = `epoch ${epoch}/${total} · loss ${lastLoss.toFixed(3)} · acc ${(lastAcc * 100).toFixed(1)}%`;
      if (i % 2 === 0 || i === total - 1) { draw(); await window.tf.nextFrame(); }
    }
    running = false;
    if (!disposed) {
      if (statusEl) statusEl.textContent = '训练完成';
      if (logEl) logEl.textContent = `真实训练完成：${epoch} 个 epoch，最终 loss ${lastLoss == null ? '—' : lastLoss.toFixed(3)}，训练集准确率 ${lastAcc == null ? '—' : (lastAcc * 100).toFixed(1)}%。背景颜色是模型在当前网格每个点的预测概率。`;
    }
  };
  const trainBtn = $('[data-rtf-train]'); const resetBtn = $('[data-rtf-reset]'); const dataSel = $('[data-rtf-data]');
  if (!window.tf) { if (statEl) statEl.textContent = 'TensorFlow.js 未加载：请检查网络或 /vendor/tf.min.js'; if (trainBtn) trainBtn.disabled = true; return () => {}; }
  if (statEl) statEl.textContent = `TensorFlow.js ${window.tf.version_core || ''} 已就绪`;
  genData('spiral'); build(); draw();
  const onTrain = () => runTrain();
  const onReset = () => { if (running) return; genData(dataSel.value); build(); epoch = 0; if (lossEl) lossEl.textContent = 'loss — · acc —'; draw(); };
  const onData = () => { if (running) return; genData(dataSel.value); build(); epoch = 0; draw(); };
  if (trainBtn) trainBtn.addEventListener('click', onTrain);
  if (resetBtn) resetBtn.addEventListener('click', onReset);
  if (dataSel) dataSel.addEventListener('change', onData);
  return () => { disposed = true; cleanModel(); if (xs) xs.dispose(); if (ys) ys.dispose(); };
}

export const EXTRA_LAB_SETUPS = {
  rnn: setupRnnLab,
  regularization: setupRegularLab,
  embedding: setupEmbeddingLab,
  realtf: setupRealTfLab,
};