/* 学习不通 StudyFlow · v0.15.0 深度学习工具箱
   - 4 个站内交互工具：MLP 二分类训练场（真实手写前向 / 反向 / 优化器）、层形状与参数量计算器、
     训练显存估算器、常用工具速查（可复制命令）
   - 纯原生 Canvas / DOM，无外部网络请求；所有数据在浏览器本地计算
   - 统一导出 mountDeepLearningToolbox(root) / disposeDeepToolbox()，离页清理 RAF 与监听 */
import { seededRandom } from './rand.js';

import escapeHtml from './vendor/escape-html.esm.js';

const activeCleanups = new Set();

export function disposeDeepToolbox() {
  for (const fn of [...activeCleanups]) {
    try { fn(); } catch { /* ignore */ }
  }
  activeCleanups.clear();
}

const escHtml = (s) => escapeHtml(s == null ? '' : s);

function clampNum(v, lo, hi, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
}
function parsePositiveInt(v, fallback) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
function fmtInt(n) {
  if (!Number.isFinite(n)) return '—';
  return Math.round(n).toLocaleString('en-US');
}
function fmtParams(n) {
  if (!Number.isFinite(n)) return '—';
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)} M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)} K`;
  return fmtInt(n);
}
function fmtGB(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

/* ---------------- 工具 01：真实前向 / 反向传播的 MLP 二分类训练场 ---------------- */
function makeDataset(kind, noise = 0) {
  const seed = kind === 'moons' ? 11 : kind === 'xor' ? 23 : kind === 'spiral' ? 41 : kind === 'gaussian' ? 53 : 37;
  const rng = seededRandom(`studyflow-toolbox-${seed}`);
  const pts = [];
  if (kind === 'spiral') {
    for (let cls = 0; cls < 2; cls++) {
      for (let i = 0; i < 60; i++) {
        const r = 0.12 + (i / 60) * 1.18;
        const angle = (i / 60) * 3.45 + cls * Math.PI + (rng() - 0.5) * 0.16;
        const x = Math.cos(angle) * r + (rng() - 0.5) * 0.07;
        const y = Math.sin(angle) * r + (rng() - 0.5) * 0.07;
        pts.push({ x, y, label: cls });
      }
    }
  } else if (kind === 'gaussian') {
    for (let cls = 0; cls < 2; cls++) {
      const cx = cls === 0 ? -0.62 : 0.62, cy = cls === 0 ? -0.42 : 0.42;
      for (let i = 0; i < 60; i++) {
        const u1 = Math.max(1e-6, rng()), u2 = rng();
        const z0 = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
        const z1 = Math.sqrt(-2 * Math.log(u1)) * Math.sin(2 * Math.PI * u2);
        pts.push({ x: Math.max(-1.45, Math.min(1.45, cx + z0 * 0.34)), y: Math.max(-1.45, Math.min(1.45, cy + z1 * 0.34)), label: cls });
      }
    }
  } else if (kind === 'moons') {
    for (let cls = 0; cls < 2; cls++) {
      for (let i = 0; i < 60; i++) {
        const t = ((i + 0.5) / 60) * Math.PI;
        let x, y;
        if (cls === 0) { x = Math.cos(t) - 0.5; y = Math.sin(t) - 0.25; }
        else { x = 0.5 - Math.cos(t); y = 0.25 - Math.sin(t); }
        x = x * 0.95 + (rng() - 0.5) * 0.12;
        y = y * 0.95 + (rng() - 0.5) * 0.12;
        pts.push({ x, y, label: cls });
      }
    }
  } else if (kind === 'xor') {
    const centers = [[-0.78, -0.78], [-0.78, 0.78], [0.78, -0.78], [0.78, 0.78]];
    centers.forEach(([cx, cy]) => {
      const label = cx * cy > 0 ? 1 : 0;
      for (let i = 0; i < 30; i++) {
        pts.push({ x: cx + (rng() - 0.5) * 0.42, y: cy + (rng() - 0.5) * 0.42, label });
      }
    });
  } else {
    for (let cls = 0; cls < 2; cls++) {
      for (let i = 0; i < 60; i++) {
        const ang = rng() * Math.PI * 2;
        const r = cls === 0 ? Math.sqrt(rng()) * 0.42 : 0.68 + Math.sqrt(rng()) * 0.62;
        pts.push({ x: Math.cos(ang) * r, y: Math.sin(ang) * r, label: cls });
      }
    }
  }
  const noiseLevel = Math.max(0, Math.min(0.5, Number(noise) || 0));
  if (noiseLevel > 0) {
    for (const p of pts) {
      const u1 = Math.max(1e-6, rng()), u2 = rng();
      const z0 = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      const z1 = Math.sqrt(-2 * Math.log(u1)) * Math.sin(2 * Math.PI * u2);
      p.x = Math.max(-1.45, Math.min(1.45, p.x + z0 * noiseLevel));
      p.y = Math.max(-1.45, Math.min(1.45, p.y + z1 * noiseLevel));
    }
  }
  const N = pts.length;
  const X = new Float64Array(N * 2);
  const y = new Float64Array(N);
  pts.forEach((p, i) => { X[i * 2] = p.x; X[i * 2 + 1] = p.y; y[i] = p.label; });
  return { X, y, N, kind, noise: noiseLevel };
}

/* TensorFlow.js 真实训练：1–3 隐藏层 MLP + Adam / Momentum / SGD */
function makeMlpModel(TF, hidden, activation, inputDim = 2, layerCount = 2) {
  const model = TF.sequential();
  const count = Math.max(1, Math.min(3, Math.round(Number(layerCount) || 2)));
  for (let li = 0; li < count; li++) {
    model.add(TF.layers.dense({
      units: hidden, activation,
      ...(li === 0 ? { inputShape: [Math.max(1, Number(inputDim) || 2)] } : {}),
      kernelInitializer: TF.initializers.glorotUniform({ seed: 7 + li * 4 }),
    }));
  }
  model.add(TF.layers.dense({
    units: 1,
    kernelInitializer: TF.initializers.glorotUniform({ seed: 13 + count * 2 }),
  }));
  return model;
}

function makeMlpOptimizer(TF, kind, lr) {
  if (kind === 'momentum') return TF.train.momentum(lr, 0.9);
  if (kind === 'sgd') return TF.train.sgd(lr);
  return TF.train.adam(lr);
}

function setupCanvas(cv, w, h) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  cv.style.aspectRatio = `${w} / ${h}`;
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function expandMlpFeatures(x, y, features) {
  const names = Array.isArray(features) && features.length ? features : ['x1', 'x2'];
  return names.map((f) => {
    if (f === 'x1sq') return x * x;
    if (f === 'x2sq') return y * y;
    if (f === 'x1x2') return x * y;
    if (f === 'x2') return y;
    return x;
  });
}
function buildMlpFeatureMatrix(rawX, N, features) {
  const dim = Array.isArray(features) && features.length ? features.length : 2;
  const out = new Float32Array(N * dim);
  for (let i = 0; i < N; i++) {
    const v = expandMlpFeatures(rawX[i * 2], rawX[i * 2 + 1], features);
    for (let d = 0; d < dim; d++) out[i * dim + d] = v[d];
  }
  return out;
}

function drawMlpStage(cv, model, data, TF, features = ['x1', 'x2']) {
  const { ctx, w, h } = setupCanvas(cv, 560, 400);
  const mapX = (x) => ((x + 1.5) / 3) * w;
  const mapY = (y) => ((1.5 - y) / 3) * h;
  const featNames = Array.isArray(features) && features.length ? features : ['x1', 'x2'];
  const featDim = featNames.length;
  ctx.fillStyle = '#f7f5ec';
  ctx.fillRect(0, 0, w, h);
  const cols = 42, rows = 30;
  const cw = w / cols, ch = h / rows;
  const base = [247, 245, 236];
  let probs = null;
  if (model && data && TF) {
    try {
      const coords = new Float32Array(cols * rows * featDim);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const idx = (r * cols + c) * featDim;
          const gx = -1.5 + ((c + 0.5) / cols) * 3;
          const gy = 1.5 - ((r + 0.5) / rows) * 3;
          const v = expandMlpFeatures(gx, gy, featNames);
          for (let d = 0; d < featDim; d++) coords[idx + d] = v[d];
        }
      }
      probs = TF.tidy(() => TF.sigmoid(model.predict(TF.tensor2d(coords, [cols * rows, featDim]))).dataSync());
    } catch { probs = null; }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let p = 0.5;
      if (probs && probs[r * cols + c] != null) p = probs[r * cols + c];
      const conf = probs ? Math.min(1, Math.abs(p - 0.5) * 2) : 0;
      const alpha = probs ? 0.04 + conf * 0.36 : 0.05;
      const fg = p >= 0.5 ? [15, 143, 122] : [217, 122, 43];
      const mix = base.map((v, i) => Math.round(v * (1 - alpha) + fg[i] * alpha));
      ctx.fillStyle = `rgb(${mix[0]}, ${mix[1]}, ${mix[2]})`;
      ctx.fillRect(c * cw, r * ch, cw + 1, ch + 1);
    }
  }
  ctx.strokeStyle = 'rgba(23, 60, 54, .12)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.stroke();
  if (data) {
    for (let i = 0; i < data.N; i++) {
      const x = data.X[i * 2], y = data.X[i * 2 + 1], label = data.y[i];
      const px = mapX(x), py = mapY(y);
      ctx.beginPath(); ctx.arc(px, py, 4.6, 0, Math.PI * 2);
      ctx.fillStyle = label === 1 ? '#0f8f7a' : '#d97a2b';
      ctx.fill();
      ctx.lineWidth = 1.6; ctx.strokeStyle = '#fffdf7'; ctx.stroke();
    }
  }
  ctx.fillStyle = 'rgba(20, 52, 46, .65)';
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillText('类别 A', 14, 20);
  ctx.fillStyle = '#d97a2b'; ctx.beginPath(); ctx.arc(64, 16, 4.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(20, 52, 46, .65)'; ctx.fillText('类别 B', 14, 40);
  ctx.fillStyle = '#0f8f7a'; ctx.beginPath(); ctx.arc(64, 36, 4.5, 0, Math.PI * 2); ctx.fill();
}

function drawMlpLoss(cv, history) {
  const { ctx, w, h } = setupCanvas(cv, 560, 140);
  ctx.fillStyle = '#f7f5ec'; ctx.fillRect(0, 0, w, h);
  const padL = 40, padR = 14, padT = 12, padB = 20;
  const pw = w - padL - padR, ph = h - padT - padB;
  ctx.strokeStyle = 'rgba(23, 60, 54, .14)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i <= 2; i++) { const y = padT + (ph * i) / 2; ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); }
  ctx.stroke();
  if (!history.length) {
    ctx.fillStyle = 'rgba(20, 52, 46, .45)';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText('点击「开始训练」，损失曲线会出现在这里', padL + 6, h / 2 + 4);
    return;
  }
  const maxLoss = Math.max(0.1, ...history.map((d) => Math.max(d.loss || 0, d.testLoss || 0)));
  const maxStep = Math.max(1, ...history.map((d) => d.step));
  ctx.fillStyle = 'rgba(20, 52, 46, .5)';
  ctx.font = '11px system-ui, sans-serif';
  ctx.fillText(maxLoss.toFixed(2), 4, padT + 9);
  ctx.fillText('0', 20, padT + ph);
  const drawLine = (key, color, width) => {
    ctx.beginPath();
    let any = false;
    history.forEach((d, i) => {
      if (!Number.isFinite(d[key])) return;
      const x = padL + (d.step / maxStep) * pw;
      const y = padT + (1 - Math.min(1, d[key] / maxLoss)) * ph;
      if (!any) { ctx.moveTo(x, y); any = true; } else ctx.lineTo(x, y);
    });
    if (!any) return;
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
  };
  drawLine('loss', '#0f8f7a', 2.4);
  drawLine('testLoss', '#d97a2b', 1.8);
  const last = history[history.length - 1];
  const lx = padL + (last.step / maxStep) * pw;
  const ly = padT + (1 - Math.min(1, last.loss / maxLoss)) * ph;
  ctx.beginPath(); ctx.arc(lx, ly, 4, 0, Math.PI * 2); ctx.fillStyle = '#0f8f7a'; ctx.fill();
  ctx.fillStyle = 'rgba(20, 52, 46, .55)';
  ctx.fillText('训练 loss', padL, 11);
  ctx.fillStyle = '#b56a1f';
  ctx.fillText('测试 loss', padL + 66, 11);
  ctx.fillStyle = 'rgba(20, 52, 46, .55)';
  ctx.fillText(`step ${last.step}`, Math.max(padL, w - padR - 66), h - 5);
}

function initMlpTool(root, on) {
  const scope = $('.dl-tool-card[data-tool="mlp"]', root);
  if (!scope) return () => {};
  const TF = window.tf;
  const stageCv = $('[data-mlp-canvas="boundary"]', scope);
  const lossCv = $('[data-mlp-canvas="loss"]', scope);
  const outStep = $('[data-mlp-out="epoch"]', scope);
  const outLoss = $('[data-mlp-out="loss"]', scope);
  const outAcc = $('[data-mlp-out="acc"]', scope);
  const outTestLoss = $('[data-mlp-out="testloss"]', scope);
  const outTestAcc = $('[data-mlp-out="testacc"]', scope);
  const outStatus = $('[data-mlp-out="status"]', scope);
  const startBtn = $('[data-mlp-action="start"]', scope);
  const resetBtn = $('[data-mlp-action="reset"]', scope);
  const config = {
    dataset: $('[data-mlp="dataset"]', scope),
    hidden: $('[data-mlp="hidden"]', scope),
    layers: $('[data-mlp="layers"]', scope),
    noise: $('[data-mlp="noise"]', scope),
    activation: $('[data-mlp="activation"]', scope),
    optimizer: $('[data-mlp="optimizer"]', scope),
    lr: $('[data-mlp="lr"]', scope),
    l2: $('[data-mlp="l2"]', scope),
    batch: $('[data-mlp="batch"]', scope),
  };
  const featureEls = $$('[data-mlp-feature]', scope);
  let featureNames = ['x1', 'x2'];
  let model = null, optimizer = null, xTrain = null, yTrain = null, xTest = null, yTest = null, data = null;
  let step = 0, targetSteps = 500, running = false, raf = 0, lastTick = 0;
  let lossHistory = [];
  let lastLoss = 0, lastAcc = 0, lastTestLoss = 0, lastTestAcc = 0;

  const readFeatures = () => {
    let names = featureEls.filter((el) => el.checked).map((el) => el.value);
    if (!names.length) {
      names = ['x1'];
      featureEls.forEach((el) => { el.checked = el.value === 'x1'; });
    }
    return names;
  };
  const disposeModel = () => {
    [optimizer, xTrain, yTrain, xTest, yTest, model].forEach((obj) => { try { obj?.dispose?.(); } catch { /* ignore */ } });
    optimizer = null; xTrain = null; yTrain = null; xTest = null; yTest = null; model = null;
  };
  const stop = () => {
    if (running && model && step > 0) { try { syncMetrics(); redraw(); } catch { /* ignore */ } }
    running = false;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (startBtn) startBtn.textContent = step >= targetSteps ? '继续训练 +300 步' : '开始训练';
  };
  const updateMetrics = () => {
    if (outStep) outStep.textContent = String(step);
    if (outLoss) outLoss.textContent = step ? lastLoss.toFixed(3) : '—';
    if (outAcc) outAcc.textContent = step ? `${Math.round(lastAcc * 100)}%` : '—';
    if (outTestLoss) outTestLoss.textContent = step ? lastTestLoss.toFixed(3) : '—';
    if (outTestAcc) outTestAcc.textContent = step ? `${Math.round(lastTestAcc * 100)}%` : '—';
  };
  const redraw = () => {
    if (stageCv) drawMlpStage(stageCv, model, data, TF, featureNames);
    if (lossCv) drawMlpLoss(lossCv, lossHistory);
  };
  const buildTensors = () => {
    const dim = featureNames.length;
    const N = data.N;
    const Xall = buildMlpFeatureMatrix(data.X, N, featureNames);
    const trIdx = [], teIdx = [];
    for (let i = 0; i < N; i++) { if (i % 4 === 3) teIdx.push(i); else trIdx.push(i); }
    const xtr = new Float32Array(trIdx.length * dim), ytr = new Float32Array(trIdx.length);
    const xte = new Float32Array(teIdx.length * dim), yte = new Float32Array(teIdx.length);
    trIdx.forEach((idx, i) => { ytr[i] = data.y[idx]; for (let d = 0; d < dim; d++) xtr[i * dim + d] = Xall[idx * dim + d]; });
    teIdx.forEach((idx, i) => { yte[i] = data.y[idx]; for (let d = 0; d < dim; d++) xte[i * dim + d] = Xall[idx * dim + d]; });
    xTrain = TF.tensor2d(xtr, [trIdx.length, dim]); yTrain = TF.tensor2d(ytr, [trIdx.length, 1]);
    xTest = TF.tensor2d(xte, [teIdx.length, dim]); yTest = TF.tensor2d(yte, [teIdx.length, 1]);
    data.trainN = trIdx.length; data.testN = teIdx.length;
  };
  const reset = () => {
    stop(); disposeModel();
    featureNames = readFeatures();
    const noise = Number(config.noise?.value) || 0;
    const layerCount = Math.max(1, Math.min(3, Number(config.layers?.value) || 2));
    data = makeDataset(config.dataset.value, noise);
    step = 0; targetSteps = 500; lossHistory = []; lastLoss = 0; lastAcc = 0; lastTestLoss = 0; lastTestAcc = 0;
    if (!TF) {
      if (outStatus) outStatus.textContent = 'TensorFlow.js 未加载，训练场暂不可用；请刷新页面重试。';
      if (startBtn) startBtn.disabled = true;
      updateMetrics(); redraw();
      return;
    }
    if (startBtn) startBtn.disabled = false;
    const hidden = Number(config.hidden.value) || 8;
    const act = config.activation.value || 'tanh';
    buildTensors();
    model = makeMlpModel(TF, hidden, act, featureNames.length, layerCount);
    optimizer = makeMlpOptimizer(TF, config.optimizer.value, Number(config.lr.value) || 0.05);
    if (outStatus) outStatus.textContent = `TensorFlow.js 已就绪：隐藏层 ${layerCount} × ${hidden}，特征 ${featureNames.join(' + ')}，噪声 ${noise || '无'}，训练 ${data.trainN} 条 / 测试 ${data.testN} 条；点击「开始训练」。`;
    if (startBtn) startBtn.textContent = '开始训练';
    updateMetrics(); redraw();
  };
  const evalSet = (xT, yT) => TF.tidy(() => {
    const logits = model.apply(xT);
    const lossVal = Number(TF.losses.sigmoidCrossEntropy(yT, logits).mean().dataSync()[0]);
    const probs = TF.sigmoid(logits).dataSync();
    const labels = yT.dataSync();
    let correct = 0;
    for (let i = 0; i < probs.length; i++) if ((probs[i] >= 0.5 ? 1 : 0) === labels[i]) correct++;
    return { lossVal, acc: correct / Math.max(1, probs.length) };
  });
  const syncMetrics = () => {
    const tr = evalSet(xTrain, yTrain);
    const te = evalSet(xTest, yTest);
    lastLoss = tr.lossVal; lastAcc = tr.acc; lastTestLoss = te.lossVal; lastTestAcc = te.acc;
    if (step === 1 || step % 5 === 0) lossHistory.push({ step, loss: lastLoss, testLoss: lastTestLoss });
    updateMetrics();
  };
  const trainOnce = () => {
    const batchSize = Number(config.batch.value) || 0;
    let xb = xTrain, yb = yTrain, xbT = null, ybT = null, idxT = null;
    if (batchSize > 0 && batchSize < data.trainN) {
      const idx = new Int32Array(batchSize);
      for (let i = 0; i < batchSize; i++) idx[i] = Math.floor(Math.random() * data.trainN);
      idxT = TF.tensor1d(idx, 'int32');
      xbT = TF.gather(xTrain, idxT); ybT = TF.gather(yTrain, idxT);
      xb = xbT; yb = ybT;
    }
    const l2 = Number(config.l2.value) || 0;
    optimizer.minimize(() => {
      const logits = model.apply(xb);
      let loss = TF.losses.sigmoidCrossEntropy(yb, logits).mean();
      if (l2 > 0) {
        let reg = TF.scalar(0);
        for (const layer of model.layers) {
          const ws = typeof layer.getWeights === 'function' ? layer.getWeights() : [];
          if (ws && ws[0]) reg = reg.add(TF.sum(ws[0].square()));
        }
        loss = loss.add(reg.mul(l2));
      }
      return loss;
    }, false);
    try { idxT?.dispose?.(); xbT?.dispose?.(); ybT?.dispose?.(); } catch { /* ignore */ }
    step += 1;
    if (step === 1 || step % 5 === 0) syncMetrics();
  };
  const tick = (ts) => {
    if (!running) return;
    raf = requestAnimationFrame(tick);
    if (ts - lastTick < 26) return;
    lastTick = ts;
    for (let k = 0; k < 3; k++) {
      if (step >= targetSteps) { finish(); return; }
      trainOnce();
    }
    if (step % 10 === 0 || step >= targetSteps) redraw();
  };
  const finish = () => {
    stop();
    if (outStatus) outStatus.textContent = `已完成 ${step} 步训练（特征 ${featureNames.join(' + ')}）。可以继续训练、换配置重置，或换数据集 / 特征观察决策边界与测试损失。`;
  };
  const start = () => {
    if (!TF) return;
    if (!model) reset();
    if (!model) return;
    if (step >= targetSteps) targetSteps += 300;
    running = true; lastTick = 0;
    if (startBtn) startBtn.textContent = '暂停训练';
    if (outStatus) outStatus.textContent = `TensorFlow.js 正在训练（batch=${Number(config.batch.value) ? Number(config.batch.value) : '全量'}，L2=${Number(config.l2.value) || 0}）：绿色为训练损失，橙色为测试损失。`;
    raf = requestAnimationFrame(tick);
  };
  on(startBtn, 'click', () => { if (running) { stop(); if (startBtn) startBtn.textContent = '继续训练'; if (outStatus) outStatus.textContent = '已暂停；点击「继续训练」接着跑。'; } else start(); });
  on(resetBtn, 'click', reset);
  Object.values(config).forEach((el) => on(el, 'change', reset));
  featureEls.forEach((el) => on(el, 'change', reset));
  reset();
  return {
    cleanup: () => { stop(); disposeModel(); },
    getState: () => ({
      step,
      loss: step ? lastLoss.toFixed(3) : '—',
      acc: step ? `${Math.round(lastAcc * 100)}%` : '—',
      testloss: step ? lastTestLoss.toFixed(3) : '—',
      testacc: step ? `${Math.round(lastTestAcc * 100)}%` : '—',
      features: featureNames.join('+'),
      l2: config.l2 ? config.l2.value : '0',
      batch: config.batch ? config.batch.value : '0',
      layers: config.layers ? config.layers.value : '2',
      noise: config.noise ? config.noise.value : '0',
      running,
      engine: 'tensorflow.js',
    }),
  };
}

/* ---------------- 工具 02：层形状与参数量计算器 ---------------- */
function initShapeTool(root, on) {
  const scope = $('.dl-tool-card[data-tool="shape"]', root);
  if (!scope) return () => {};
  const modeBtns = $$('[data-shape-mode]', scope);
  const fields = $$('[data-shape-field]', scope);
  const outShape = $('[data-shape-out="shape"]', scope);
  const outParams = $('[data-shape-out="params"]', scope);
  const outExtra = $('[data-shape-out="extra"]', scope);
  const outFormula = $('[data-shape-out="formula"]', scope);
  const outNote = $('[data-shape-out="note"]', scope);
  let mode = 'linear';

  const val = (key, fallback = 1, lo = 1, hi = 1000000) => {
    const el = $(`[data-shape="${key}"]`, scope);
    return Math.round(clampNum(el && el.value, lo, hi, fallback));
  };
  const boolVal = (key, fallback = true) => {
    const el = $(`[data-shape="${key}"]`, scope);
    return el ? !!el.checked : fallback;
  };
  const setResult = (shape, params, extra, formula, note) => {
    if (outShape) outShape.textContent = shape;
    if (outParams) outParams.textContent = typeof params === 'number' ? fmtParams(params) : params;
    if (outExtra) outExtra.textContent = extra;
    if (outFormula) outFormula.textContent = formula;
    if (outNote) outNote.textContent = note;
  };
  const compute = () => {
    if (mode === 'linear') {
      const inF = val('lin-in', 512), outF = val('lin-out', 128), bias = boolVal('lin-bias', true);
      const params = inF * outF + (bias ? outF : 0);
      setResult(`[B, ${outF}]`, params,
        `每个样本约 ${fmtInt(inF * outF)} 次乘加 ≈ ${fmtInt(2 * inF * outF)} FLOPs`,
        `params = in_features × out_features + ${bias ? 'out_features' : '0'} = ${inF} × ${outF} + ${bias ? outF : 0} = ${fmtInt(params)}\nFLOPs（乘加 ≈ 2）≈ 2 × ${fmtInt(inF * outF)} = ${fmtInt(2 * inF * outF)}`,
        '线性层只处理最后一维；输入 [B, …, in_features] 会变成 [B, …, out_features]。');
      return;
    }
    if (mode === 'conv') {
      const H = val('conv-h', 224), W = val('conv-w', 224), cin = val('conv-cin', 3), cout = val('conv-cout', 64);
      const K = val('conv-k', 3, 1, 64), S = val('conv-s', 1, 1, 64), P = val('conv-p', 1, 0, 64), G = val('conv-groups', 1, 1, 512);
      const bias = boolVal('conv-bias', true);
      if (cin % G !== 0 || cout % G !== 0) {
        setResult('—', '—', '—', 'groups 必须同时整除 in_channels 与 out_channels',
          `当前 groups=${G}，in_channels=${cin}，out_channels=${cout}，请改成能同时整除两者的值。`);
        return;
      }
      const hOut = Math.floor((H + 2 * P - K) / S) + 1;
      const wOut = Math.floor((W + 2 * P - K) / S) + 1;
      if (hOut < 1 || wOut < 1) {
        setResult('—', '—', '—', `H_out = ⌊(${H} + 2×${P} − ${K}) / ${S}⌋ + 1 = ${hOut}`,
          '输出尺寸小于 1：卷积核比输入还大，请减小 kernel_size 或增加 padding。');
        return;
      }
      const params = cout * (cin / G) * K * K + (bias ? cout : 0);
      setResult(`[B, ${cout}, ${hOut}, ${wOut}]`, params,
        `特征图元素：${cout} × ${hOut} × ${wOut} = ${fmtInt(cout * hOut * wOut)}\nFLOPs（乘加 ≈ 2）≈ ${fmtInt(2 * cout * (cin / G) * K * K * hOut * wOut)}`,
        `H_out = ⌊(H + 2P − K) / S⌋ + 1 = ⌊(${H} + 2×${P} − ${K}) / ${S}⌋ + 1 = ${hOut}\nparams = C_out × (C_in / groups) × K² + ${bias ? 'C_out' : '0'} = ${fmtInt(params)}\nFLOPs ≈ 2 × C_out × (C_in/groups) × K² × H_out × W_out = ${fmtInt(2 * cout * (cin / G) * K * K * hOut * wOut)}`,
        G > 1 ? `分组卷积把输入通道分成 ${G} 组分别卷积，参数量与计算量约为普通卷积的 1/${G}。` : '偏置 bias 每个输出通道一个；输出形状不含 batch 维的 B。');
      return;
    }
    const B = val('attn-b', 2, 1, 4096), T = val('attn-t', 128, 1, 32768), D = val('attn-d', 512, 1, 4096), heads = val('attn-heads', 8, 1, 64);
    if (D % heads !== 0) {
      setResult('—', '—', '—', '必须满足 embed_dim % num_heads === 0',
        `embed_dim=${D} 不能被 num_heads=${heads} 整除；每个头的维度必须是整数，请调整其中一个。`);
      return;
    }
    const headDim = D / heads;
    const params = 4 * (D * D + D);
    const scoreCount = B * heads * T * T;
    const attnFlops = 2 * B * (4 * T * D * D + 2 * T * T * D);
    setResult(`[${B}, ${T}, ${D}]`, params,
      `注意力矩阵 [${B}, ${heads}, ${T}, ${T}]：${fmtInt(scoreCount)} 个元素（FP32 约 ${(scoreCount * 4 / 1048576).toFixed(2)} MB）\nFLOPs（QKᵀ + AV + 4 投影）≈ ${fmtInt(attnFlops)}`,
      `四个投影（Q/K/V/Out，默认带 bias）：4 × (D² + D) = 4 × (${D}² + ${D}) = ${fmtInt(params)}\nFLOPs ≈ 2 × B × (4 T D² + 2 T² D) = ${fmtInt(attnFlops)}`,
      `每个头 ${headDim} 维；T×T 的注意力分数表随序列长度平方增长，这是长上下文显存与计算的主要来源之一。不含 LayerNorm / FFN。`);
  };
  modeBtns.forEach((b) => on(b, 'click', () => {
    mode = b.dataset.shapeMode;
    modeBtns.forEach((x) => { const active = x === b; x.classList.toggle('active', active); x.setAttribute('aria-pressed', active ? 'true' : 'false'); });
    fields.forEach((f) => { f.hidden = f.dataset.shapeField !== mode; });
    compute();
  }));
  $$('input,select', scope).forEach((el) => { on(el, 'input', compute); on(el, 'change', compute); });
  compute();
  return () => {};
}

/* ---------------- 工具 03：训练显存估算器 ---------------- */
function initVramTool(root, on) {
  const scope = $('.dl-tool-card[data-tool="vram"]', root);
  if (!scope) return () => {};
  const paramsEl = $('[data-vram="params"]', scope);
  const actEl = $('[data-vram="act"]', scope);
  const optEl = $('[data-vram="opt"]', scope);
  const precEl = $('[data-vram="prec"]', scope);
  const resEl = $('[data-vram="reserve"]', scope);
  const outTotal = $('[data-vram-out="total"]', scope);
  const outInfer = $('[data-vram-out="infer"]', scope);
  const outState = $('[data-vram-out="state"]', scope);
  const outRec = $('[data-vram-out="rec"]', scope);
  const outRows = $('[data-vram-out="rows"]', scope);
  const outFormula = $('[data-vram-out="formula"]', scope);

  const compute = () => {
    const paramsM = clampNum(paramsEl && paramsEl.value, 0.01, 10000, 25);
    const actGB = clampNum(actEl && actEl.value, 0, 512, 2);
    const opt = optEl ? optEl.value : 'adamw';
    const amp = precEl ? precEl.value === 'amp' : false;
    const reserve = clampNum(resEl && resEl.value, 0, 100, 20);
    const P = paramsM * 1e6;
    const wBytes = (amp ? 2 : 4) * P;
    const gBytes = (amp ? 2 : 4) * P;
    const masterBytes = amp ? 4 * P : 0;
    const optBytes = (opt === 'adamw' ? 8 : 4) * P;
    const stateBytes = wBytes + gBytes + masterBytes + optBytes;
    const inferBytes = (amp ? 2 : 4) * P;
    const actBytes = actGB * 1024 ** 3;
    const reserveBytes = (stateBytes + actBytes) * (reserve / 100);
    const totalBytes = stateBytes + actBytes + reserveBytes;
    const totalGB = totalBytes / 1024 ** 3;
    if (outTotal) outTotal.textContent = `≈ ${totalGB.toFixed(2)} GB`;
    if (outInfer) outInfer.textContent = fmtGB(inferBytes);
    if (outState) outState.textContent = fmtGB(stateBytes);
    const caps = [8, 12, 16, 24, 40, 48, 80];
    const cap = caps.find((c) => c >= totalGB) || 80;
    if (outRec) outRec.textContent = totalGB > 80 ? '超过 80 GB 参考线：考虑模型并行 / 分片优化器 / 减小 batch 或序列长度。'
      : `按此粗估，建议选择 ${cap} GB 及以上显存的显卡；实际可用显存会小于标称值，请以实测为准。`;
    const rows = [
      ['推理权重（不含激活）', inferBytes],
      ['训练：模型权重', wBytes],
      ['训练：梯度', gBytes],
    ];
    if (amp) rows.push(['训练：FP32 主权重', masterBytes]);
    rows.push([opt === 'adamw' ? '训练：AdamW 状态（m + v）' : '训练：SGD 动量', optBytes]);
    rows.push(['激活值与临时缓存（手填）', actBytes]);
    rows.push([`显存余量 ${reserve}%`, reserveBytes]);
    if (outRows) outRows.innerHTML = rows.map(([k, v]) => `<div><span>${escHtml(k)}</span><b>${fmtGB(v)}</b></div>`).join('');
    if (outFormula) outFormula.textContent = `参数状态约 ${fmtGB(stateBytes)}（${(stateBytes / P).toFixed(0)} 字节 / 参数）+ 激活 ${actGB.toFixed(1)} GB，再乘 ${(1 + reserve / 100).toFixed(2)} 的余量系数。`;
  };
  [paramsEl, actEl, optEl, precEl, resEl].forEach((el) => { on(el, 'input', compute); on(el, 'change', compute); });
  compute();
  return () => {};
}

/* ---------------- 工具 04：常用工具速查 ---------------- */
const TOOL_REFS = [
  {
    id: 'env', name: 'Python 虚拟环境', tag: '起步',
    desc: '每个项目一个独立环境，避免包版本互相污染；用 pip 或国内镜像安装依赖。',
    code: `python -m venv .venv\nsource .venv/bin/activate        # Windows: .venv\\Scripts\\activate\npython -m pip install -U pip\npip install numpy matplotlib jupyterlab`,
  },
  {
    id: 'torch', name: 'PyTorch 安装与设备检查', tag: '框架',
    desc: '学习阶段 CPU 版足够；有 NVIDIA 显卡时按官网选择匹配 CUDA 的命令。',
    code: `# CPU 版本（轻量学习够用）\npip install torch torchvision --index-url https://download.pytorch.org/whl/cpu\n\n# GPU 版本请按 https://pytorch.org/get-started/locally/ 选择对应命令\npython -c "import torch; print(torch.__version__, torch.cuda.is_available())"`,
  },
  {
    id: 'numpy', name: 'NumPy 张量速用', tag: '基础',
    desc: '先看清 shape / dtype，再写计算；reshape 返回视图，向量化比 for 循环快。',
    code: `import numpy as np\nx = np.random.default_rng(0).normal(size=(32, 784))\nx = x.reshape(32, 28, 28)          # 只改视图，不复制数据\nprint(x.shape, x.dtype, x.mean())`,
  },
  {
    id: 'autograd', name: 'PyTorch 张量与 autograd', tag: '框架',
    desc: 'requires_grad 打开梯度记录；对损失 backward() 后从 .grad 读取梯度。',
    code: `import torch\nx = torch.randn(2, 3, requires_grad=True)\ny = (x * x).sum()\ny.backward()\nprint(x.grad)\n\ndevice = "cuda" if torch.cuda.is_available() else "mps" if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available() else "cpu"\nt = torch.randn(4, 4, device=device)`,
  },
  {
    id: 'torchvision', name: 'torchvision 数据与预训练模型', tag: '数据 / 视觉',
    desc: '常用数据集、图像变换与预训练 CNN 都在这里；训练集加随机增强，验证集只做确定性变换。',
    code: `from torchvision import datasets, transforms, models\nfrom torch.utils.data import DataLoader\n\ntf = transforms.Compose([transforms.ToTensor(), transforms.Normalize((0.5,), (0.5,))])\ntrain_ds = datasets.FashionMNIST("data", train=True, download=True, transform=tf)\nloader = DataLoader(train_ds, batch_size=64, shuffle=True, num_workers=2)\n\nbackbone = models.resnet18(weights=models.ResNet18_Weights.DEFAULT)`,
  },
  {
    id: 'torchinfo', name: 'torchinfo 结构与形状核对', tag: '调试',
    desc: '一次打印每层输出形状与参数量，Flatten 维度算错时最先用它。',
    code: `pip install torchinfo\nfrom torchinfo import summary\nsummary(model, input_size=(1, 1, 28, 28), col_names=("output_shape", "num_params"))`,
  },
  {
    id: 'tensorboard', name: 'TensorBoard 训练可视化', tag: '观测',
    desc: '把损失、准确率、样本图像写进 runs/，在浏览器里对比多次实验。',
    code: `pip install tensorboard\nfrom torch.utils.tensorboard import SummaryWriter\nwriter = SummaryWriter("runs/fashion_cnn")\nfor epoch in range(10):\n    writer.add_scalar("loss/train", train_loss, epoch)\n    writer.add_scalar("acc/val", val_acc, epoch)\nwriter.close()\n# 终端查看：tensorboard --logdir runs`,
  },
  {
    id: 'transformers', name: 'Transformers 预训练模型', tag: 'NLP',
    desc: '加载分词器与预训练模型做推理或微调；模型文件也可先放到本地再传路径。',
    code: `pip install transformers\nfrom transformers import AutoTokenizer, AutoModelForSequenceClassification\nname = "bert-base-chinese"   # 也可从魔搭社区下载权重后填本地目录\ntok = AutoTokenizer.from_pretrained(name)\nmodel = AutoModelForSequenceClassification.from_pretrained(name, num_labels=2)\nbatch = tok(["今晚的课讲得很清楚", "这部分我还是没听懂"], padding=True, truncation=True, return_tensors="pt")\nprint(model(**batch).logits.shape)`,
  },
  {
    id: 'onnx', name: 'ONNX 导出与 ONNX Runtime', tag: '部署',
    desc: '导出跨框架推理图；上线前对比 PyTorch 与 ONNX 的输入预处理和输出 top-1。',
    code: `pip install onnx onnxruntime\nmodel.eval()\ndummy = torch.randn(1, 1, 28, 28)\ntorch.onnx.export(model, dummy, "fashion_cnn.onnx", opset_version=17)\n\nimport numpy as np, onnxruntime as ort\nsess = ort.InferenceSession("fashion_cnn.onnx", providers=["CPUExecutionProvider"])\nout = sess.run(None, {sess.get_inputs()[0].name: dummy.numpy()})\nprint(out[0].shape)`,
  },
  {
    id: 'gradio', name: 'Gradio 交互演示', tag: '交付',
    desc: '几行代码把图像 / 文本输入接到模型推理，适合课程展示和收集反馈。',
    code: `pip install gradio\nimport gradio as gr\n\ndef predict(img):\n    x = eval_tf(img.convert("L")).unsqueeze(0)   # 复用验证集预处理，不含随机增强\n    with torch.no_grad():\n        probs = torch.softmax(model(x), dim=1)[0]\n    return {str(i): float(probs[i]) for i in range(10)}\n\ndemo = gr.Interface(fn=predict, inputs=gr.Image(type="pil"), outputs=gr.Label(num_top_classes=3), title="我的图像分类器")\ndemo.launch()`,
  },
];

function toolRefsHtml() {
  return TOOL_REFS.map((t, i) => `<details class="dl-ref-card" data-tool-ref="${escHtml(t.id)}">
    <summary>
      <span class="dl-ref-no">${String(i + 1).padStart(2, '0')}</span>
      <span class="dl-ref-main"><b>${escHtml(t.name)}</b><small>${escHtml(t.desc)}</small></span>
      <em class="dl-ref-tag">${escHtml(t.tag)}</em>
      <span class="dl-ref-toggle">展开命令</span>
    </summary>
    <div class="dl-ref-body">
      <div class="dl-ref-code-head"><span>可复制片段</span><button type="button" class="dl-copy-btn" data-copy-ref="${escHtml(t.id)}">复制代码</button></div>
      <pre><code>${escHtml(t.code)}</code></pre>
    </div>
  </details>`).join('');
}

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.left = '-9999px';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    ta.remove(); return ok;
  } catch { return false; }
}

export function mountDeepLearningToolbox(root) {
  if (!root) return null;
  disposeDeepToolbox();
  root.innerHTML = `
    <div class="dl-tb-wrap">
      <section class="dl-tb-intro obs-glass">
        <div class="dl-tb-intro-head">
          <div><div class="obs-eyebrow">工具路线 · 不必一次全装</div><h2>先跑通，再观察，最后交付</h2></div>
          <span class="dl-tb-badge">本地计算 · 不上传数据</span>
        </div>
        <ol class="dl-tb-route">
          <li><b>01 · 先跑起来</b><span>Python 虚拟环境 + JupyterLab + NumPy，把张量形状与前向传播跑通。</span></li>
          <li><b>02 · 再练训练</b><span>PyTorch + torchvision + torchinfo，训练一个小 CNN 并核对每层形状。</span></li>
          <li><b>03 · 学会观察</b><span>TensorBoard 看损失曲线，混淆矩阵和错例看错误类型。</span></li>
          <li><b>04 · 最后交付</b><span>检查点 → ONNX Runtime → Gradio / API 演示，端到端复验。</span></li>
        </ol>
        <p class="dl-tb-tip">下面四个工具都在浏览器里运行，不会上传任何数据，也不调用外部接口。训练场由 TensorFlow.js 在浏览器本地完成前向、反向与优化器更新，但只是小型教学数据，不代表真实模型性能。</p>
      </section>

      <section class="dl-tool-card obs-glass" id="dl-tool-mlp" data-tool="mlp" aria-label="MLP 二分类训练场">
        <header class="dl-tool-head">
          <span class="dl-tool-no">工具 01</span>
          <div><h2>MLP 二分类训练场</h2><p>不用装环境，先在浏览器里训练一个 1–3 层隐藏层的 MLP。换数据集、噪声、宽度、激活、优化器和学习率，看决策边界与损失曲线怎么变。</p></div>
        </header>
        <div class="dl-mlp-layout">
          <div class="dl-mlp-stage">
            <div class="dl-canvas-wrap"><canvas class="dl-mlp-canvas" data-mlp-canvas="boundary" aria-label="二维二分类决策边界与数据点"></canvas></div>
            <div class="dl-mlp-metrics">
              <div><span>训练步数</span><b data-mlp-out="epoch">0</b></div>
              <div><span>训练损失</span><b data-mlp-out="loss">—</b></div>
              <div><span>训练准确率</span><b data-mlp-out="acc">—</b></div>
              <div><span>测试损失</span><b data-mlp-out="testloss">—</b></div>
              <div><span>测试准确率</span><b data-mlp-out="testacc">—</b></div>
            </div>
            <div class="dl-mlp-loss-wrap"><canvas class="dl-mlp-loss-canvas" data-mlp-canvas="loss" aria-label="训练损失曲线"></canvas></div>
          </div>
          <aside class="dl-mlp-controls">
            <label class="dl-field"><span>数据集</span><select data-mlp="dataset"><option value="moons">双月形（弯曲边界）</option><option value="circles">同心圆（环形边界）</option><option value="xor">异或棋盘（四块分布）</option><option value="spiral">双螺旋（交织螺旋）</option><option value="gaussian">双高斯团（两个簇）</option></select></label>
            <div class="dl-mlp-duo">
              <label class="dl-field"><span>隐藏层数</span><select data-mlp="layers"><option value="1">1 层</option><option value="2" selected>2 层</option><option value="3">3 层</option></select></label>
              <label class="dl-field"><span>数据噪声</span><select data-mlp="noise"><option value="0" selected>无噪声</option><option value="0.08">轻度 0.08</option><option value="0.18">中度 0.18</option><option value="0.32">重度 0.32</option></select></label>
            </div>
            <div class="dl-field"><span>输入特征（至少选 1 个）</span><div class="dl-mlp-features" role="group" aria-label="输入特征开关">
              <label><input type="checkbox" data-mlp-feature value="x1" checked /><span>x₁</span></label>
              <label><input type="checkbox" data-mlp-feature value="x2" checked /><span>x₂</span></label>
              <label><input type="checkbox" data-mlp-feature value="x1sq" /><span>x₁²</span></label>
              <label><input type="checkbox" data-mlp-feature value="x2sq" /><span>x₂²</span></label>
              <label><input type="checkbox" data-mlp-feature value="x1x2" /><span>x₁x₂</span></label>
            </div></div>
            <div class="dl-field-grid">
              <label class="dl-field"><span>隐藏层宽度</span><select data-mlp="hidden"><option value="4">4</option><option value="8" selected>8</option><option value="16">16</option></select></label>
              <label class="dl-field"><span>激活函数</span><select data-mlp="activation"><option value="relu">ReLU</option><option value="tanh" selected>Tanh</option><option value="sigmoid">Sigmoid</option></select></label>
              <label class="dl-field"><span>优化器</span><select data-mlp="optimizer"><option value="adam" selected>Adam</option><option value="momentum">SGD + Momentum</option><option value="sgd">朴素 SGD</option></select></label>
              <label class="dl-field"><span>学习率</span><select data-mlp="lr"><option value="0.001">0.001</option><option value="0.01">0.01</option><option value="0.05" selected>0.05</option><option value="0.1">0.1</option><option value="0.3">0.3</option></select></label>
              <label class="dl-field"><span>L2 正则</span><select data-mlp="l2"><option value="0" selected>关闭</option><option value="0.0001">0.0001</option><option value="0.001">0.001</option><option value="0.01">0.01</option></select></label>
              <label class="dl-field"><span>批大小 batch</span><select data-mlp="batch"><option value="0" selected>全量 120</option><option value="16">16</option><option value="32">32</option><option value="64">64</option></select></label>
            </div>
            <div class="dl-mlp-buttons">
              <button type="button" class="dl-primary-btn" data-mlp-action="start">开始训练</button>
              <button type="button" class="dl-ghost-btn" data-mlp-action="reset">重置</button>
            </div>
            <p class="dl-mlp-status" data-mlp-out="status" role="status">配置已就绪；点击「开始训练」后模型从随机权重开始学习。</p>
            <p class="dl-mlp-note">更换任意配置都会重置网络。先试 Tanh + Adam，再切到 ReLU / 朴素 SGD，或换双螺旋、加噪声、切 1 / 2 / 3 层隐藏层、打开 x₁² / x₁x₂ 特征、调大 L2 正则，观察训练与测试损失曲线（绿色 = 训练，橙色 = 测试）是否更慢、更稳或过拟合。</p>
          </aside>
        </div>
      </section>

      <section class="dl-tool-card obs-glass" id="dl-tool-shape" data-tool="shape" aria-label="层形状与参数量计算器">
        <header class="dl-tool-head">
          <span class="dl-tool-no">工具 02</span>
          <div><h2>层形状与参数量计算器</h2><p>搭网络前先把输出形状和参数量算清楚：Linear、Conv2d、MultiheadAttention 的输入改一改，右边立刻给出结果与公式。</p></div>
        </header>
        <div class="dl-seg" role="group" aria-label="选择层类型">
          <button type="button" class="dl-seg-btn active" data-shape-mode="linear" aria-pressed="true">Linear 全连接</button>
          <button type="button" class="dl-seg-btn" data-shape-mode="conv" aria-pressed="false">Conv2d 卷积</button>
          <button type="button" class="dl-seg-btn" data-shape-mode="attn" aria-pressed="false">MultiheadAttention</button>
        </div>
        <div class="dl-tool-grid">
          <div class="dl-tool-form">
            <div class="dl-field-grid" data-shape-field="linear">
              <label class="dl-field"><span>in_features 输入特征</span><input type="number" data-shape="lin-in" value="512" min="1" max="100000" inputmode="numeric"></label>
              <label class="dl-field"><span>out_features 输出特征</span><input type="number" data-shape="lin-out" value="128" min="1" max="100000" inputmode="numeric"></label>
              <label class="dl-check"><input type="checkbox" data-shape="lin-bias" checked> 带 bias 偏置</label>
            </div>
            <div class="dl-field-grid" data-shape-field="conv" hidden>
              <label class="dl-field"><span>输入高 H</span><input type="number" data-shape="conv-h" value="224" min="1" max="8192" inputmode="numeric"></label>
              <label class="dl-field"><span>输入宽 W</span><input type="number" data-shape="conv-w" value="224" min="1" max="8192" inputmode="numeric"></label>
              <label class="dl-field"><span>输入通道 C_in</span><input type="number" data-shape="conv-cin" value="3" min="1" max="4096" inputmode="numeric"></label>
              <label class="dl-field"><span>输出通道 C_out</span><input type="number" data-shape="conv-cout" value="64" min="1" max="4096" inputmode="numeric"></label>
              <label class="dl-field"><span>卷积核 K</span><input type="number" data-shape="conv-k" value="3" min="1" max="64" inputmode="numeric"></label>
              <label class="dl-field"><span>步幅 S</span><input type="number" data-shape="conv-s" value="1" min="1" max="64" inputmode="numeric"></label>
              <label class="dl-field"><span>补零 P</span><input type="number" data-shape="conv-p" value="1" min="0" max="64" inputmode="numeric"></label>
              <label class="dl-field"><span>分组 groups</span><input type="number" data-shape="conv-groups" value="1" min="1" max="512" inputmode="numeric"></label>
              <label class="dl-check"><input type="checkbox" data-shape="conv-bias" checked> 带 bias 偏置</label>
            </div>
            <div class="dl-field-grid" data-shape-field="attn" hidden>
              <label class="dl-field"><span>batch size B</span><input type="number" data-shape="attn-b" value="2" min="1" max="4096" inputmode="numeric"></label>
              <label class="dl-field"><span>序列长度 T</span><input type="number" data-shape="attn-t" value="128" min="1" max="32768" inputmode="numeric"></label>
              <label class="dl-field"><span>embed_dim D</span><input type="number" data-shape="attn-d" value="512" min="1" max="4096" inputmode="numeric"></label>
              <label class="dl-field"><span>注意力头数 num_heads</span><input type="number" data-shape="attn-heads" value="8" min="1" max="64" inputmode="numeric"></label>
            </div>
          </div>
          <div class="dl-result-box" aria-live="polite">
            <span class="dl-result-label">输出形状</span>
            <b class="dl-result-shape" data-shape-out="shape">—</b>
            <div class="dl-result-grid">
              <div><span>参数量</span><b data-shape-out="params">—</b></div>
              <div><span>补充估算</span><b data-shape-out="extra">—</b></div>
            </div>
            <p class="dl-formula" data-shape-out="formula"></p>
            <p class="dl-result-note" data-shape-out="note"></p>
          </div>
        </div>
      </section>

      <section class="dl-tool-card obs-glass" id="dl-tool-vram" data-tool="vram" aria-label="训练显存估算器">
        <header class="dl-tool-head">
          <span class="dl-tool-no">工具 03</span>
          <div><h2>训练显存估算器</h2><p>训练爆显存时，先把账算清：模型权重、梯度、优化器状态和激活缓存各占多少？换优化器与混合精度分别有什么变化？</p></div>
        </header>
        <div class="dl-tool-grid">
          <div class="dl-tool-form">
            <div class="dl-field-grid">
              <label class="dl-field"><span>模型参数量（百万 M）</span><input type="number" data-vram="params" value="25" min="0.01" max="10000" step="0.5" inputmode="decimal"></label>
              <label class="dl-field"><span>激活值与临时缓存（GB）</span><input type="number" data-vram="act" value="2" min="0" max="512" step="0.1" inputmode="decimal"></label>
              <label class="dl-field"><span>优化器</span><select data-vram="opt"><option value="adamw" selected>AdamW（m + v）</option><option value="sgd">SGD + Momentum</option></select></label>
              <label class="dl-field"><span>训练精度</span><select data-vram="prec"><option value="fp32" selected>FP32</option><option value="amp">AMP 混合精度（FP16 / BF16）</option></select></label>
              <label class="dl-field"><span>显存余量</span><select data-vram="reserve"><option value="0">0%</option><option value="10">10%</option><option value="20" selected>20%</option><option value="30">30%</option></select></label>
            </div>
            <p class="dl-mlp-note">激活缓存取决于 batch、序列长度 / 图像尺寸和网络结构，先填入你实测的 <code>torch.cuda.max_memory_allocated()</code> 量级，再看总账。</p>
          </div>
          <div class="dl-result-box dl-vram-result" aria-live="polite">
            <span class="dl-result-label">训练预计需要</span>
            <b class="dl-result-shape" data-vram-out="total">—</b>
            <div class="dl-result-grid">
              <div><span>推理权重</span><b data-vram-out="infer">—</b></div>
              <div><span>参数状态（权重+梯度+优化器）</span><b data-vram-out="state">—</b></div>
            </div>
            <div class="dl-vram-rows" data-vram-out="rows"></div>
            <p class="dl-formula" data-vram-out="formula"></p>
            <p class="dl-result-note" data-vram-out="rec"></p>
          </div>
        </div>
      </section>

      <section class="dl-tool-card obs-glass dl-ref-section" id="dl-tool-refs" aria-label="常用工具速查">
        <header class="dl-tool-head">
          <span class="dl-tool-no">工具 04</span>
          <div><h2>常用工具速查 · 10 件随手可用的工具</h2><p>按课程进度用到哪个再装哪个，点开即可复制命令。命令里没有写死版本号，安装时请以当前官方版本为准。</p></div>
        </header>
        <div class="dl-ref-list">${toolRefsHtml()}</div>
      </section>
    </div>`;

  const cleanups = [];
  const on = (el, ev, fn) => { if (el) { el.addEventListener(ev, fn); cleanups.push(() => el.removeEventListener(ev, fn)); } };
  const mlpCtl = initMlpTool(root, on);
  cleanups.push(mlpCtl.cleanup);
  initShapeTool(root, on);
  initVramTool(root, on);
  $$('[data-copy-ref]', root).forEach((btn) => {
    const fn = async () => {
      const item = TOOL_REFS.find((t) => t.id === btn.dataset.copyRef);
      if (!item) return;
      const ok = await copyToClipboard(item.code);
      const old = btn.textContent;
      btn.textContent = ok ? '已复制' : '复制失败';
      btn.classList.toggle('copied', ok);
      setTimeout(() => { if (btn.isConnected) { btn.textContent = old; btn.classList.remove('copied'); } }, 1500);
    };
    btn.addEventListener('click', fn);
    cleanups.push(() => btn.removeEventListener('click', fn));
  });
  $$('.dl-ref-card', root).forEach((d) => {
    const sync = () => {
      const label = d.querySelector('.dl-ref-toggle');
      if (label) label.textContent = d.open ? '收起命令' : '展开命令';
    };
    d.addEventListener('toggle', sync);
    cleanups.push(() => d.removeEventListener('toggle', sync));
  });

  const api = {
    getMlpState: () => {
      const sc = $('.dl-tool-card[data-tool="mlp"]', root);
      return { ...mlpCtl.getState(), canvas: !!(sc && $('[data-mlp-canvas="boundary"]', sc)) };
    },
    cleanup: () => { cleanups.splice(0).forEach((fn) => { try { fn(); } catch { /* ignore */ } }); },
  };
  root._toolboxCtrl = api;
  const cleanup = () => api.cleanup();
  activeCleanups.add(cleanup);
  return api;
}