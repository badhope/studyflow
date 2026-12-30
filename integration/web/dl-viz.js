/* 学习不通 StudyFlow · v0.9.0 深度学习核心课交互可视化实验室
   - 7 节课各配一个可操作的可视化：前向传播 / 反向传播 / 优化器 / CNN / 注意力 / 训练循环 / 混淆矩阵
   - 纯原生 SVG / Canvas / HTML 交互，无外部依赖；数据为教学演示用的确定性模型，不冒充真实模型指标
   - 统一暴露 disposeDeepViz()，切页时释放所有计时器 / 动画帧 / 监听器 */

import { tinyCnnForward, TINY_CLASSES } from './dl-cnn.js';
import { ATTENTION_TOKENS, ATTENTION_STEPS, attentionForward, transformerForward, nextWordDistribution, TRANSFORMER_STEPS, attentionMatrix, autoregressiveSample } from './dl-attention.js';
import { EXTRA_LAB_SETUPS } from './dl-extra-labs.js';

export const DL_LAB_GROUPS = [
  [
    { key: 'neuron', title: '神经元与激活函数', short: '拖动输入 · 切换激活 · 看前向传播', hint: '拖动两个输入，切换 ReLU / Sigmoid / Tanh，观察隐藏层与输出概率如何跟着变。' },
  ],
  [
    { key: 'backprop', title: '损失函数与反向传播', short: '拖动 logit · 看损失曲线 · 走一步梯度下降', hint: '改变 logit 和真实标签，看交叉熵损失与梯度如何变化，再点一次「反向传播一步」。' },
  ],
  [
    { key: 'optimizer', title: '优化器对比实验室', short: 'SGD / Momentum / Adam 同一山谷同时跑', hint: '在狭长损失山谷里同时观察 SGD、Momentum 与 Adam 的轨迹和当前损失。' },
    { key: 'regularization', title: '过拟合与正则化实验室', short: '调阶数 / λ / 噪声 · 看决策边界与验证曲线', hint: '改变模型复杂度和 L2 正则强度，看训练与验证损失的差距如何变化；验证集变差就是过拟合信号。' },
    { key: 'realtf', title: 'TensorFlow.js 真实小模型', short: '浏览器内实时训练 2D 分类 · 看决策边界变化', hint: '这不是预置动画：用 TensorFlow.js 在浏览器里真实训练一个两层 MLP（Adam + 二元交叉熵），观察背景决策边界和 loss 随 epoch 变化。' },
  ],
  [
    { key: 'cnn', title: 'CNN 卷积实验室', short: '画输入 · 选卷积核 · 看输出特征图', hint: '在 7×7 输入网格上涂画，切换卷积核、步幅与补零，看输出特征图和卷积窗口扫描。' },
  ],
  [
    { key: 'attention', title: '注意力热力图', short: '点一个词 · 看注意力弧线 · 切因果掩码', hint: '点击句子里的词作为 query，看它把注意力分给了哪些词；打开因果掩码只看前文。' },
    { key: 'rnn', title: 'RNN / LSTM / GRU 序列建模', short: '按时间步展开 · 看门控与梯度流', hint: '切换 RNN、LSTM、GRU，点不同时间步看隐藏状态与门控；对比 5 / 10 / 20 步的梯度流，直观看梯度消失。' },
    { key: 'embedding', title: 'Embedding 与位置编码', short: '看词向量 + 位置编码如何相加', hint: '词嵌入负责「是什么」，位置编码负责「在哪里」；点不同词看相加后的输入向量如何变化。' },
  ],
  [
    { key: 'training', title: '训练循环模拟器', short: '调学习率 / 批量 · 看损失曲线 · 四步循环', hint: '调整学习率和 batch size，点「开始训练」，观察训练 / 验证损失和四步训练循环。' },
  ],
  [
    { key: 'error', title: '混淆矩阵与阈值', short: '拖阈值 · 看精确率召回率 F1 怎么变', hint: '拖动分类阈值，看假阳性与假阴性如何变化，再让系统找出最佳 F1 阈值。' },
  ],
];

// 兼容旧调用：每节课的主实验室（7 项），完整实验室见 DL_LAB_GROUPS
export const DL_LABS = DL_LAB_GROUPS.map((g) => g[0]);
export const DL_TOTAL_LABS = DL_LAB_GROUPS.reduce((n, g) => n + g.length, 0);
export function labsForLesson(lessonIdx) { return DL_LAB_GROUPS[lessonIdx] || []; }


const activeCleanups = new Set();

export function disposeDeepViz() {
  for (const fn of [...activeCleanups]) {
    try { fn(); } catch { /* ignore */ }
  }
  activeCleanups.clear();
}

function baseHelpers(root) {
  const offs = [];
  const timers = [];
  const frames = [];
  const on = (el, ev, fn, opts) => {
    if (!el) return;
    el.addEventListener(ev, fn, opts);
    offs.push(() => el.removeEventListener(ev, fn, opts));
  };
  const every = (fn, ms) => {
    const id = setInterval(fn, ms);
    timers.push(id);
    return id;
  };
  const stopEvery = (id) => {
    if (id) clearInterval(id);
    const i = timers.indexOf(id);
    if (i >= 0) timers.splice(i, 1);
  };
  const raf = (fn) => {
    const id = requestAnimationFrame(fn);
    frames.push(id);
    return id;
  };
  const cleanup = () => {
    for (const f of offs) { try { f(); } catch { /* ignore */ } }
    for (const t of timers) clearInterval(t);
    for (const r of frames) cancelAnimationFrame(r);
  };
  return { on, every, stopEvery, raf, cleanup };
}

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function shorten(n, d = 2) { return Number(n).toFixed(d); }
function prefersReducedMotion() { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
function isLightTheme() { return !!(document.body && document.body.classList.contains('theme-observatory-light')); }

function setupNeuron(root) {
  const { on, cleanup } = baseHelpers(root);
  root.innerHTML = `
    <div class="dv-lab dv-neuron">
      <div class="dv-stage">
        <svg class="dv-svg" viewBox="0 0 660 340" role="img" aria-label="多层感知机前向传播示意：两个输入经过三个隐藏神经元和一个输出神经元">
          <defs>
            <radialGradient id="dvNeuronOut" cx="50%" cy="35%" r="70%">
              <stop offset="0%" stop-color="#d9fff4" stop-opacity=".95"/>
              <stop offset="55%" stop-color="#4fe3b0" stop-opacity=".32"/>
              <stop offset="100%" stop-color="#0a3c36" stop-opacity=".05"/>
            </radialGradient>
          </defs>
          <g class="dv-neuron-edges"></g>
          <g class="dv-neuron-nodes"></g>
        </svg>
      </div>
      <div class="dv-controls">
        <div class="dv-control-block">
          <div class="dv-control-title">输入</div>
          <label class="dv-range"><span>x₁ 输入</span><output data-out="x1">0.80</output><input type="range" data-in="x1" min="-1" max="1" step="0.05" value="0.8" /></label>
          <label class="dv-range"><span>x₂ 输入</span><output data-out="x2">-0.40</output><input type="range" data-in="x2" min="-1" max="1" step="0.05" value="-0.4" /></label>
        </div>
        <div class="dv-control-block">
          <div class="dv-control-title">激活函数</div>
          <div class="dv-seg" role="group" aria-label="选择激活函数">
            <button type="button" data-act="relu" class="active">ReLU</button>
            <button type="button" data-act="sigmoid">Sigmoid</button>
            <button type="button" data-act="tanh">Tanh</button>
          </div>
          <p class="dv-formula" data-formula>a = max(0, z)</p>
        </div>
        <div class="dv-readout dv-readout-main">
          <span>输出概率 p</span>
          <b data-out="p">—</b>
          <div class="dv-meter"><i data-meter style="width:0%"></i></div>
          <small data-out="logit">logit = —</small>
        </div>
        <div class="dv-mini-actions">
          <button type="button" class="dv-btn" data-preset="zero">清零输入</button>
          <button type="button" class="dv-btn" data-preset="sym">对称输入</button>
        </div>
      </div>
    </div>`;
  const svg = root.querySelector('.dv-svg');
  const edgesG = root.querySelector('.dv-neuron-edges');
  const nodesG = root.querySelector('.dv-neuron-nodes');
  const inputs = { x1: root.querySelector('[data-in="x1"]'), x2: root.querySelector('[data-in="x2"]') };
  const outputs = {
    x1: root.querySelector('[data-out="x1"]'), x2: root.querySelector('[data-out="x2"]'),
    p: root.querySelector('[data-out="p"]'), logit: root.querySelector('[data-out="logit"]'),
    meter: root.querySelector('[data-meter]'), formula: root.querySelector('[data-formula]'),
  };
  let act = 'relu';
  const LIGHT = isLightTheme();
  const WIRE_POS = LIGHT ? '#0e8f77' : '#4fe3b0';
  const WIRE_NEG = LIGHT ? '#bd6c12' : '#f2b35c';
  const IN = [
    { id: 'x1', x: 78, y: 108 },
    { id: 'x2', x: 78, y: 230 },
  ];
  const HID = [
    { id: 'h1', x: 315, y: 72, w: [0.9, -0.65], b: 0.12 },
    { id: 'h2', x: 315, y: 168, w: [-0.55, 0.95], b: -0.08 },
    { id: 'h3', x: 315, y: 264, w: [0.45, 0.5], b: 0.18 },
  ];
  const OUT = { id: 'out', x: 556, y: 168, w: [0.78, -0.45, 0.62], b: 0.05 };
  const inputsData = { x1: 0.8, x2: -0.4 };
  const actFn = {
    relu: (z) => Math.max(0, z),
    sigmoid: (z) => 1 / (1 + Math.exp(-z)),
    tanh: (z) => Math.tanh(z),
  };
  const actLabel = { relu: 'ReLU: a = max(0, z)', sigmoid: 'Sigmoid: a = 1 / (1 + e⁻ᶻ)', tanh: 'Tanh: a = (eᶻ − e⁻ᶻ) / (eᶻ + e⁻ᶻ)' };

  function edgeMarkup() {
    const bits = [];
    const add = (x1, y1, x2, y2, weight, key) => {
      const wAbs = Math.abs(weight);
      const pos = weight >= 0;
      const stroke = pos ? WIRE_POS : WIRE_NEG;
      const sw = 1.1 + wAbs * 2.4;
      const op = 0.25 + Math.min(0.55, wAbs * 0.45);
      bits.push(`<line class="dv-wire${wAbs > 0.35 ? ' flow' : ''}" data-edge="${key}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${sw}" opacity="${op}" style="stroke-dasharray:${wAbs > 0.35 ? '7 9' : 'none'}"></line>`);
    };
    IN.forEach((n) => HID.forEach((h, hi) => add(n.x + 31, n.y, h.x - 31, h.y, hi === 0 ? (n.id === 'x1' ? 0.9 : -0.65) : hi === 1 ? (n.id === 'x1' ? -0.55 : 0.95) : (n.id === 'x1' ? 0.45 : 0.5), `${n.id}-${h.id}`)));
    HID.forEach((h, hi) => add(h.x + 31, h.y, OUT.x - 34, OUT.y, OUT.w[hi], `${h.id}-out`));
    return bits.join('');
  }
  function nodeMarkup() {
    const bits = [];
    IN.forEach((n) => {
      bits.push(`<g class="dv-node" data-node="${n.id}" transform="translate(${n.x},${n.y})">
        <circle r="31"></circle><text class="dv-node-val" data-val="${n.id}" text-anchor="middle" y="5">0</text>
        <text class="dv-node-name" text-anchor="middle" y="52">输入 ${n.id === 'x1' ? 'x₁' : 'x₂'}</text>
      </g>`);
    });
    HID.forEach((h, i) => {
      bits.push(`<g class="dv-node" data-node="${h.id}" transform="translate(${h.x},${h.y})">
        <circle r="31"></circle><text class="dv-node-val" data-val="${h.id}" text-anchor="middle" y="5">0</text>
        <text class="dv-node-name" text-anchor="middle" y="52">隐藏 h${i + 1}</text>
      </g>`);
    });
    bits.push(`<g class="dv-node dv-node-out" data-node="out" transform="translate(${OUT.x},${OUT.y})">
      <circle r="39"></circle><text class="dv-node-val" data-val="out" text-anchor="middle" y="5">0</text>
      <text class="dv-node-name" text-anchor="middle" y="61">输出 p</text>
    </g>`);
    return bits.join('');
  }
  edgesG.innerHTML = edgeMarkup();
  nodesG.innerHTML = nodeMarkup();

  function paintNode(id, value, kind = 'hidden') {
    const g = nodesG.querySelector(`[data-node="${id}"]`);
    if (!g) return;
    const circle = g.querySelector('circle');
    const val = g.querySelector(`[data-val="${id}"]`);
    const v = Number(value) || 0;
    val.textContent = kind === 'input' ? shorten(v) : kind === 'out' ? shorten(v, 3) : shorten(v, 2);
    if (kind === 'input') {
      const t = clamp((v + 1) / 2, 0, 1);
      circle.setAttribute('fill', v >= 0 ? (LIGHT ? `rgba(14,143,119,${0.1 + t * 0.34})` : `rgba(79,227,176,${0.12 + t * 0.42})`) : (LIGHT ? `rgba(189,108,18,${0.1 + t * 0.34})` : `rgba(242,179,92,${0.12 + t * 0.42})`));
      circle.setAttribute('stroke', LIGHT ? (v >= 0 ? '#0e8f77' : '#bd6c12') : (v >= 0 ? '#59e6be' : '#f3bd6c'));
    } else if (kind === 'out') {
      const t = clamp(v, 0, 1);
      circle.setAttribute('fill', LIGHT ? `rgba(14,143,119,${0.12 + t * 0.42})` : `rgba(79,227,176,${0.16 + t * 0.58})`);
      circle.setAttribute('stroke', LIGHT ? '#0b7a66' : '#7ff5d5');
    } else {
      const t = clamp(Math.abs(v) / 1.8, 0, 1);
      circle.setAttribute('fill', v >= 0 ? (LIGHT ? `rgba(14,143,119,${0.08 + t * 0.28})` : `rgba(79,227,176,${0.08 + t * 0.35})`) : (LIGHT ? `rgba(189,108,18,${0.08 + t * 0.28})` : `rgba(242,179,92,${0.08 + t * 0.35})`));
      circle.setAttribute('stroke', LIGHT ? (v >= 0 ? 'rgba(14,143,119,.62)' : 'rgba(189,108,18,.65)') : (v >= 0 ? 'rgba(108,233,201,.7)' : 'rgba(242,179,92,.75)'));
    }
  }
  function update() {
    const x1 = Number(inputs.x1.value), x2 = Number(inputs.x2.value);
    inputsData.x1 = x1; inputsData.x2 = x2;
    outputs.x1.textContent = shorten(x1); outputs.x2.textContent = shorten(x2);
    paintNode('x1', x1, 'input'); paintNode('x2', x2, 'input');
    const f = actFn[act];
    const hs = HID.map((h) => {
      const z = h.w[0] * x1 + h.w[1] * x2 + h.b;
      const a = f(z);
      paintNode(h.id, a, 'hidden');
      return a;
    });
    const logit = OUT.w[0] * hs[0] + OUT.w[1] * hs[1] + OUT.w[2] * hs[2] + OUT.b;
    const p = 1 / (1 + Math.exp(-logit));
    paintNode('out', p, 'out');
    outputs.p.textContent = `${Math.round(p * 100)}%`;
    outputs.logit.textContent = `logit = ${shorten(logit)} · p = σ(logit)`;
    outputs.meter.style.width = `${Math.round(p * 100)}%`;
    outputs.formula.textContent = actLabel[act];
    // 输入连接线粗细随输入强度微调
    edgesG.querySelectorAll('[data-edge]').forEach((line) => {
      const key = line.dataset.edge;
      const [from, to] = key.split('-');
      if (from === 'x1' || from === 'x2') {
        const base = key === 'x1-h1' ? 0.9 : key === 'x2-h1' ? 0.65 : key === 'x1-h2' ? 0.55 : key === 'x2-h2' ? 0.95 : key === 'x1-h3' ? 0.45 : 0.5;
        const inp = Math.abs(inputsData[from]);
        line.setAttribute('stroke-width', String(0.9 + base * (0.7 + inp * 0.85) * 2.1));
      }
    });
  }
  on(inputs.x1, 'input', update);
  on(inputs.x2, 'input', update);
  $$(root, '[data-act]').forEach((btn) => on(btn, 'click', () => {
    act = btn.dataset.act;
    $$(root, '[data-act]').forEach((b) => b.classList.toggle('active', b === btn));
    update();
  }));
  $$(root, '[data-preset]').forEach((btn) => on(btn, 'click', () => {
    if (btn.dataset.preset === 'zero') { inputs.x1.value = '0'; inputs.x2.value = '0'; }
    else { inputs.x1.value = '0.6'; inputs.x2.value = '0.6'; }
    update();
  }));
  function $$(r, sel) { return Array.from(r.querySelectorAll(sel)); }
  update();
  return cleanup;
}

function setupBackprop(root) {
  const { on, cleanup } = baseHelpers(root);
  root.innerHTML = `
    <div class="dv-lab dv-backprop">
      <div class="dv-stage">
        <svg class="dv-svg" viewBox="0 0 600 360" role="img" aria-label="交叉熵损失随预测概率变化的曲线与当前梯度点">
          <g class="dv-chart-grid"></g>
          <path class="dv-chart-axis" d="M 64 310 H 566 M 64 22 V 310"></path>
          <path class="dv-loss-curve" data-curve></path>
          <line class="dv-chart-guide" data-guide-x x1="0" y1="22" x2="0" y2="310"></line>
          <line class="dv-chart-guide" data-guide-y x1="64" y1="0" x2="566" y2="0"></line>
          <circle class="dv-chart-point" data-point r="8"></circle>
          <text class="dv-chart-label" x="64" y="336">p = 0</text>
          <text class="dv-chart-label" x="566" y="336" text-anchor="end">p = 1</text>
          <text class="dv-chart-label" x="18" y="34">Loss</text>
          <text class="dv-chart-label" x="566" y="34" text-anchor="end" data-curve-label>真实标签 y = 1</text>
        </svg>
      </div>
      <div class="dv-controls">
        <div class="dv-control-block">
          <div class="dv-control-title">真实标签</div>
          <div class="dv-seg" role="group" aria-label="真实标签">
            <button type="button" data-y="1" class="active">y = 1</button>
            <button type="button" data-y="0">y = 0</button>
          </div>
          <label class="dv-range"><span>模型 logit z</span><output data-out="z">-1.50</output><input type="range" data-in="z" min="-4" max="4" step="0.1" value="-1.5" /></label>
          <label class="dv-range"><span>学习率 lr</span><output data-out="lr">0.80</output><input type="range" data-in="lr" min="0.1" max="2" step="0.1" value="0.8" /></label>
        </div>
        <div class="dv-readout">
          <span>预测概率 p</span><b data-out="p">—</b>
          <span>交叉熵损失 L</span><b data-out="loss">—</b>
          <span>梯度 ∂L/∂z = p − y</span><b data-out="grad">—</b>
        </div>
        <div class="dv-flow-strip" aria-label="反向传播流程">
          <span>logit z</span><i>→</i><span>sigmoid p</span><i>→</i><span>交叉熵 L</span>
          <button type="button" class="dv-btn primary" data-step>反向传播一步 →</button>
          <button type="button" class="dv-btn" data-reset>重置</button>
        </div>
        <p class="dv-note" data-note>p 越接近错误答案，损失和梯度越大；点一次「反向传播一步」，参数会沿着梯度反方向走。</p>
      </div>
    </div>`;
  const zInput = root.querySelector('[data-in="z"]');
  const lrInput = root.querySelector('[data-in="lr"]');
  const outs = {
    z: root.querySelector('[data-out="z"]'), lr: root.querySelector('[data-out="lr"]'),
    p: root.querySelector('[data-out="p"]'), loss: root.querySelector('[data-out="loss"]'),
    grad: root.querySelector('[data-out="grad"]'), note: root.querySelector('[data-note]'),
    curve: root.querySelector('[data-curve]'), curveLabel: root.querySelector('[data-curve-label]'),
    point: root.querySelector('[data-point]'), guideX: root.querySelector('[data-guide-x]'),
    guideY: root.querySelector('[data-guide-y]'),
  };
  let y = 1;
  const W = 502, H = 288, X0 = 64, Y0 = 22, YMAX = 4;
  const px = (p) => X0 + p * W;
  const py = (loss) => { const v = Math.min(YMAX, Math.max(0, loss)); return 310 - (v / YMAX) * H; };
  // grid
  const gridG = root.querySelector('.dv-chart-grid');
  gridG.innerHTML = [0, 1, 2, 3, 4].map((v) => `<line x1="${X0}" y1="${py(v)}" x2="${X0 + W}" y2="${py(v)}"></line><text x="${X0 - 10}" y="${py(v) + 4}" text-anchor="end">${v}</text>`).join('') + [0.25, 0.5, 0.75].map((p) => `<line x1="${px(p)}" y1="${Y0}" x2="${px(p)}" y2="310"></line>`).join('');
  function curvePath() {
    const pts = [];
    for (let i = 0; i <= 120; i++) {
      const p = 0.025 + (i / 120) * 0.975;
      const loss = y === 1 ? -Math.log(p) : -Math.log(1 - p);
      pts.push(`${px(p).toFixed(1)},${py(loss).toFixed(1)}`);
    }
    return 'M ' + pts.join(' L ');
  }
  function update(flash = false) {
    const z = Number(zInput.value);
    const lr = Number(lrInput.value);
    const p = 1 / (1 + Math.exp(-z));
    const loss = y === 1 ? -Math.log(p) : -Math.log(1 - p);
    const grad = p - y;
    outs.z.textContent = shorten(z); outs.lr.textContent = shorten(lr);
    outs.p.textContent = shorten(p, 3); outs.loss.textContent = shorten(loss, 3);
    outs.grad.textContent = `${grad >= 0 ? '+' : ''}${shorten(grad, 3)}`;
    outs.curve.setAttribute('d', curvePath());
    outs.curveLabel.textContent = `真实标签 y = ${y}`;
    outs.point.setAttribute('cx', px(p)); outs.point.setAttribute('cy', py(loss));
    outs.guideX.setAttribute('x1', px(p)); outs.guideX.setAttribute('x2', px(p));
    outs.guideX.setAttribute('y1', py(loss)); outs.guideX.setAttribute('y2', 310);
    outs.guideY.setAttribute('x1', X0); outs.guideY.setAttribute('x2', px(p)); outs.guideY.setAttribute('y1', py(loss)); outs.guideY.setAttribute('y2', py(loss));
    if (flash) {
      outs.point.classList.remove('pulse'); void outs.point.getBoundingClientRect(); outs.point.classList.add('pulse');
    }
  }
  on(zInput, 'input', () => update());
  on(lrInput, 'input', () => update());
  root.querySelectorAll('[data-y]').forEach((btn) => on(btn, 'click', () => {
    y = Number(btn.dataset.y);
    root.querySelectorAll('[data-y]').forEach((b) => b.classList.toggle('active', b === btn));
    update();
  }));
  on(root.querySelector('[data-step]'), 'click', () => {
    const z = Number(zInput.value);
    const p = 1 / (1 + Math.exp(-z));
    const lr = Number(lrInput.value);
    const next = clamp(z - lr * (p - y), -4, 4);
    zInput.value = String(Math.round(next * 10) / 10);
    update(true);
    outs.note.textContent = `梯度下降一步：z ← z − lr × (p − y)，新的 z = ${shorten(Number(zInput.value))}。`;
  });
  on(root.querySelector('[data-reset]'), 'click', () => {
    zInput.value = '-1.5'; lrInput.value = '0.8'; y = 1;
    root.querySelectorAll('[data-y]').forEach((b) => b.classList.toggle('active', b.dataset.y === '1'));
    update();
    outs.note.textContent = 'p 越接近错误答案，损失和梯度越大；点一次「反向传播一步」，参数会沿着梯度反方向走。';
  });
  update();
  return cleanup;
}

function setupOptimizer(root) {
  const { on, every, stopEvery, cleanup } = baseHelpers(root);
  root.innerHTML = `
    <div class="dv-lab dv-optimizer">
      <div class="dv-stage dv-canvas-stage">
        <canvas class="dv-canvas" data-canvas aria-label="二维损失山谷中 SGD、Momentum 与 Adam 优化轨迹对比"></canvas>
      </div>
      <div class="dv-controls">
        <div class="dv-control-block">
          <div class="dv-control-title">学习率</div>
          <label class="dv-range"><span>lr</span><output data-out="lr">0.08</output><input type="range" data-in="lr" min="0.01" max="0.2" step="0.005" value="0.08" /></label>
        </div>
        <div class="dv-legend">
          <span><i style="background:#4fe3b0"></i>SGD <b data-loss="sgd">—</b></span>
          <span><i style="background:#f2b35c"></i>Momentum <b data-loss="momentum">—</b></span>
          <span><i style="background:#8ea7d8"></i>Adam <b data-loss="adam">—</b></span>
        </div>
        <div class="dv-readout-row"><span>已走步数</span><b data-out="steps">0</b><span>起点 (-2.8, 1.7)</span></div>
        <div class="dv-mini-actions">
          <button type="button" class="dv-btn primary" data-toggle>暂停</button>
          <button type="button" class="dv-btn" data-step>单步</button>
          <button type="button" class="dv-btn" data-reset>重置</button>
        </div>
        <p class="dv-note">三个优化器从同一点出发，都在最小化 <code>L = 0.5·(x² + 3.4·y²)</code>。看轨迹是否震荡、谁的步长更自适应。</p>
      </div>
    </div>`;
  const canvas = root.querySelector('[data-canvas]');
  const ctx = canvas.getContext('2d');
  const lrInput = root.querySelector('[data-in="lr"]');
  const outLr = root.querySelector('[data-out="lr"]');
  const outSteps = root.querySelector('[data-out="steps"]');
  const toggleBtn = root.querySelector('[data-toggle]');
  const lossEls = { sgd: root.querySelector('[data-loss="sgd"]'), momentum: root.querySelector('[data-loss="momentum"]'), adam: root.querySelector('[data-loss="adam"]') };
  const world = { xMin: -3.8, xMax: 2.4, yMin: -2.6, yMax: 2.6 };
  const lossFn = (x, y) => 0.5 * (x * x + 3.4 * y * y);
  const gradFn = (x, y) => [x, 3.4 * y];
  function fresh() {
    const lr = Number(lrInput.value);
    return {
      sgd: { x: -2.8, y: 1.7, hist: [], loss: lossFn(-2.8, 1.7) },
      momentum: { x: -2.8, y: 1.7, vx: 0, vy: 0, hist: [], loss: lossFn(-2.8, 1.7) },
      adam: { x: -2.8, y: 1.7, mx: 0, my: 0, vx: 0, vy: 0, t: 0, hist: [], loss: lossFn(-2.8, 1.7) },
      steps: 0,
    };
  }
  let st = fresh();
  let running = !prefersReducedMotion();
  let timer = 0;
  function stepOnce() {
    const lr = Number(lrInput.value);
    const s = st.sgd, m = st.momentum, a = st.adam;
    if (st.steps < 140) {
      // SGD
      let [gx, gy] = gradFn(s.x, s.y);
      s.x -= lr * gx; s.y -= lr * gy; s.loss = lossFn(s.x, s.y); s.hist.push([s.x, s.y]);
      // Momentum
      [gx, gy] = gradFn(m.x, m.y);
      m.vx = 0.8 * m.vx + gx; m.vy = 0.8 * m.vy + gy;
      m.x -= lr * m.vx; m.y -= lr * m.vy; m.loss = lossFn(m.x, m.y); m.hist.push([m.x, m.y]);
      // Adam
      a.t += 1;
      [gx, gy] = gradFn(a.x, a.y);
      a.mx = 0.9 * a.mx + 0.1 * gx; a.my = 0.9 * a.my + 0.1 * gy;
      a.vx = 0.999 * a.vx + 0.001 * gx * gx; a.vy = 0.999 * a.vy + 0.001 * gy * gy;
      const mxh = a.mx / (1 - Math.pow(0.9, a.t)), myh = a.my / (1 - Math.pow(0.9, a.t));
      const vxh = a.vx / (1 - Math.pow(0.999, a.t)), vyh = a.vy / (1 - Math.pow(0.999, a.t));
      a.x -= lr * 0.9 * mxh / (Math.sqrt(vxh) + 1e-8);
      a.y -= lr * 0.9 * myh / (Math.sqrt(vyh) + 1e-8);
      a.loss = lossFn(a.x, a.y); a.hist.push([a.x, a.y]);
      st.steps += 1;
    }
    if (Math.abs(s.loss) < 0.001 && Math.abs(m.loss) < 0.001 && Math.abs(a.loss) < 0.001) stop();
  }
  function sizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(320, rect.width || 560), h = Math.max(250, rect.height || 320);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    return { w, h, dpr };
  }
  function toPx(x, y, w, h) {
    const pad = 26;
    return [pad + ((x - world.xMin) / (world.xMax - world.xMin)) * (w - pad * 2), pad + ((world.yMax - y) / (world.yMax - world.yMin)) * (h - pad * 2)];
  }
  function draw() {
    const { w, h, dpr } = sizeCanvas();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    // background gradient
    const LIGHT_OPT = isLightTheme();
    const bg = ctx.createLinearGradient(0, 0, w, h);
    if (LIGHT_OPT) { bg.addColorStop(0, 'rgba(252,249,241,.94)'); bg.addColorStop(1, 'rgba(235,246,242,.94)'); }
    else { bg.addColorStop(0, 'rgba(4,26,27,.72)'); bg.addColorStop(1, 'rgba(2,13,18,.86)'); }
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    // contours
    const levels = [0.12, 0.3, 0.6, 1.0, 1.5, 2.1, 2.9, 3.8, 4.9, 6.2];
    levels.forEach((L, i) => {
      ctx.beginPath();
      const rx = Math.sqrt(2 * L), ry = Math.sqrt(2 * L / 3.4);
      for (let k = 0; k <= 72; k++) {
        const ang = (k / 72) * Math.PI * 2;
        const [px, py] = toPx(Math.cos(ang) * rx, Math.sin(ang) * ry, w, h);
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = LIGHT_OPT ? (i % 2 ? 'rgba(16,120,102,.22)' : 'rgba(16,120,102,.11)') : (i % 2 ? 'rgba(113,221,194,.16)' : 'rgba(113,221,194,.09)');
      ctx.lineWidth = 1;
      ctx.stroke();
    });
    // axes
    ctx.strokeStyle = LIGHT_OPT ? 'rgba(20,95,84,.24)' : 'rgba(160,214,204,.18)'; ctx.lineWidth = 1;
    ctx.beginPath(); const [ox, oy] = toPx(0, 0, w, h); ctx.moveTo(ox - 20, oy); ctx.lineTo(ox + 20, oy); ctx.moveTo(ox, oy - 20); ctx.lineTo(ox, oy + 20); ctx.stroke();
    // trajectories
    const colors = LIGHT_OPT ? { sgd: '#0e8f77', momentum: '#c47816', adam: '#5476ad' } : { sgd: '#4fe3b0', momentum: '#f2b35c', adam: '#8ea7d8' };
    ['sgd', 'momentum', 'adam'].forEach((key) => {
      const obj = st[key];
      if (obj.hist.length > 1) {
        ctx.beginPath();
        obj.hist.forEach(([x, y], i) => { const [px, py] = toPx(clamp(x, -10, 10), clamp(y, -10, 10), w, h); if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
        ctx.strokeStyle = colors[key]; ctx.globalAlpha = 0.75; ctx.lineWidth = 2; ctx.stroke(); ctx.globalAlpha = 1;
      }
      const [cx, cy] = toPx(clamp(obj.x, -3.7, 2.3), clamp(obj.y, -2.5, 2.5), w, h);
      ctx.beginPath(); ctx.arc(cx, cy, key === 'adam' ? 6 : 5, 0, Math.PI * 2);
      ctx.fillStyle = colors[key]; ctx.shadowColor = colors[key]; ctx.shadowBlur = 14; ctx.fill(); ctx.shadowBlur = 0;
    });
    // start marker
    const [sx, sy] = toPx(-2.8, 1.7, w, h);
    ctx.beginPath(); ctx.arc(sx, sy, 4, 0, Math.PI * 2); ctx.strokeStyle = LIGHT_OPT ? 'rgba(28,72,66,.6)' : 'rgba(255,255,255,.65)'; ctx.stroke();
    // labels
    ctx.fillStyle = LIGHT_OPT ? 'rgba(28,72,66,.72)' : 'rgba(190,229,220,.62)'; ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('三维山谷投影：越靠中心损失越小', 14, 20);
  }
  function refreshUI() {
    outLr.textContent = shorten(Number(lrInput.value), 3);
    outSteps.textContent = String(st.steps);
    for (const key of ['sgd', 'momentum', 'adam']) {
      lossEls[key].textContent = st[key].loss < 100 ? shorten(st[key].loss, 3) : '发散';
    }
    draw();
  }
  function stop() {
    running = false; stopEvery(timer); timer = 0; toggleBtn.textContent = '继续对比';
  }
  function start() {
    if (st.steps >= 140) { st = fresh(); }
    running = true; toggleBtn.textContent = '暂停';
    if (timer) stopEvery(timer);
    timer = every(() => { stepOnce(); refreshUI(); if (!running) stop(); }, 150);
  }
  on(toggleBtn, 'click', () => { if (running) stop(); else start(); });
  on(root.querySelector('[data-step]'), 'click', () => { stop(); stepOnce(); refreshUI(); });
  on(root.querySelector('[data-reset]'), 'click', () => { stop(); st = fresh(); refreshUI(); if (!prefersReducedMotion()) start(); });
  on(lrInput, 'input', () => { stopEvery(timer); timer = 0; st = fresh(); refreshUI(); if (!prefersReducedMotion()) start(); });
  const onResize = () => draw();
  window.addEventListener('resize', onResize);
  const origCleanup = cleanup;
  refreshUI();
  if (!prefersReducedMotion()) start();
  return () => { stop(); window.removeEventListener('resize', onResize); origCleanup(); };
}

function setupCNN(root) {
  const { on, every, stopEvery, cleanup } = baseHelpers(root);
  root.innerHTML = `
    <div class="dv-lab dv-cnn">
      <div class="dv-stage dv-cnn-stage">
        <div class="dv-cnn-panel">
          <div class="dv-cnn-title"><b>输入图像 7×7</b><span>点击格子涂画（亮 = 1，暗 = 0）</span></div>
          <div class="dv-cnn-grid" data-input-grid aria-label="7乘7可涂画输入网格"></div>
        </div>
        <div class="dv-cnn-arrow" aria-hidden="true">→</div>
        <div class="dv-cnn-panel">
          <div class="dv-cnn-title"><b data-out="out-title">输出特征图</b><span data-out="window-label">卷积核 3×3</span></div>
          <div class="dv-cnn-grid dv-cnn-output" data-output-grid aria-label="卷积输出特征图"></div>
        </div>
      </div>
      <div class="dv-controls">
        <div class="dv-control-block">
          <div class="dv-control-title">卷积核</div>
          <div class="dv-seg" role="group" aria-label="选择卷积核">
            <button type="button" data-kernel="vedge" class="active">竖边缘</button>
            <button type="button" data-kernel="hedge">横边缘</button>
            <button type="button" data-kernel="sharpen">锐化</button>
            <button type="button" data-kernel="blur">模糊</button>
          </div>
        </div>
        <div class="dv-control-split">
          <div class="dv-control-block"><div class="dv-control-title">步幅</div><div class="dv-seg" role="group" aria-label="选择步幅"><button type="button" data-stride="1" class="active">1</button><button type="button" data-stride="2">2</button></div></div>
          <div class="dv-control-block"><div class="dv-control-title">边界</div><div class="dv-seg" role="group" aria-label="选择补零"><button type="button" data-pad="0" class="active">不补零</button><button type="button" data-pad="1">补零</button></div></div>
        </div>
        <div class="dv-control-block">
          <div class="dv-control-title">图案与扫描</div>
          <div class="dv-mini-actions">
            <button type="button" class="dv-btn" data-pattern="edge">竖边缘图</button>
            <button type="button" class="dv-btn" data-pattern="box">方块图</button>
            <button type="button" class="dv-btn" data-pattern="clear">清空</button>
            <button type="button" class="dv-btn primary" data-scan-toggle>暂停扫描</button>
            <button type="button" class="dv-btn" data-scan-step>单步</button>
          </div>
        </div>
        <div class="dv-cnn-pipeline" aria-label="CNN 处理流程"><span>输入 7×7</span><i>→</i><span>卷积 3×3</span><i>→</i><span>ReLU</span><i>→</i><span>最大池化 2×2</span></div>
        <div class="dv-readout-row"><span data-out="scan-status">点「单步」或让卷积核自动扫描</span></div>
        <div class="dv-cnn-detail" data-cnn-detail>
          <div class="dv-cnn-detail-head"><b data-cnn-detail-title>卷积手算 · 点击任意输出像素</b><div class="dv-cnn-tabs" role="group" aria-label="CNN 细节视图"><button type="button" class="active" data-cnn-view="conv">卷积手算</button><button type="button" data-cnn-view="relu">ReLU 激活</button><button type="button" data-cnn-view="pool">2×2 最大池化</button></div></div>
          <div class="dv-cnn-detail-body" data-cnn-detail-body></div>
        </div>
        <div class="dv-cnn-tiny" data-cnn-tiny aria-label="TinyCNN 全流程分类输出"></div>
        <p class="dv-note">卷积核每滑到一处，就把覆盖的 3×3 像素与核逐项相乘再求和，结果写进右侧特征图；正值为翡翠色，负值为琥珀色。点击任意输出像素可查看逐项手算、ReLU 与最大池化；涂画后下方 TinyCNN 会实时重算整条卷积网络与 4 类概率。</p>
      </div>
    </div>`;
  const inputGridEl = root.querySelector('[data-input-grid]');
  const outputGridEl = root.querySelector('[data-output-grid]');
  const out = {
    title: root.querySelector('[data-out="out-title"]'), windowLabel: root.querySelector('[data-out="window-label"]'),
    status: root.querySelector('[data-out="scan-status"]'),
  };
  const LIGHT_CNN = isLightTheme();
  const kernels = {
    vedge: { label: '竖边缘', k: [[-1, 0, 1], [-1, 0, 1], [-1, 0, 1]] },
    hedge: { label: '横边缘', k: [[-1, -1, -1], [0, 0, 0], [1, 1, 1]] },
    sharpen: { label: '锐化', k: [[0, -1, 0], [-1, 5, -1], [0, -1, 0]] },
    blur: { label: '模糊（均值）', k: [[1 / 9, 1 / 9, 1 / 9], [1 / 9, 1 / 9, 1 / 9], [1 / 9, 1 / 9, 1 / 9]] },
  };
  const kernelsMeta = { vedge: '竖边缘', hedge: '横边缘', sharpen: '锐化', blur: '均值模糊' };
  let grid = [];
  let kernel = 'vedge';
  let stride = 1;
  let pad = 0;
  let scanIdx = 0;
  let scanning = !prefersReducedMotion();
  let scanTimer = 0;
  let painting = false;
  let paintValue = 1;
  let detailView = 'conv';
  const detailTitleEl = root.querySelector('[data-cnn-detail-title]');
  const detailBodyEl = root.querySelector('[data-cnn-detail-body]');
  const tinyEl = root.querySelector('[data-cnn-tiny]');
  function renderTiny() {
    if (!tinyEl) return;
    const r = tinyCnnForward(grid);
    const mini = (m, label) => `<div class="dv-cnn-tiny-map"><b>${label}</b><div class="dv-cnn-tiny-cells">${m.flat().map((v) => {
      const t = Math.min(1, Math.max(0, v / 3));
      const bg = LIGHT_CNN ? `rgba(10,138,114,${0.08 + t * 0.72})` : `rgba(79,227,176,${0.1 + t * 0.75})`;
      return `<span style="background:${bg}">${v.toFixed(1)}</span>`;
    }).join('')}</div></div>`;
    tinyEl.innerHTML = `<div class="dv-cnn-tiny-head"><b>TinyCNN 全流程 · 真实前向</b><span>双卷积 3×3 → ReLU → 2×2 最大池化 → 展平 18 维 → 全连接 4 类 → Softmax</span></div>
      <div class="dv-cnn-tiny-pipe"><span>卷积 3×3×2</span><i>→</i><span>ReLU</span><i>→</i><span>池化 3×3×2</span><i>→</i><span>展平 18</span><i>→</i><span>全连接 4</span><i>→</i><span>Softmax</span></div>
      <div class="dv-cnn-tiny-body">
        <div class="dv-cnn-tiny-probs">${TINY_CLASSES.map((c, i) => `<div class="dv-cnn-prob${i === r.pred ? ' top' : ''}"><span>${c}</span><i><em style="width:${(r.probs[i] * 100).toFixed(1)}%"></em></i><b data-cnn-prob="${i}">${(r.probs[i] * 100).toFixed(1)}%</b></div>`).join('')}
          <div class="dv-cnn-tiny-result">当前预测：<b data-cnn-pred>${r.label}</b>（置信度 ${(r.probs[r.pred] * 100).toFixed(1)}%）</div>
        </div>
        <div class="dv-cnn-tiny-maps">${mini(r.poolV, '池化·竖边缘通道')}${mini(r.poolH, '池化·横边缘通道')}</div>
      </div>`;
  }
  function loadPattern(name) {
    grid = Array.from({ length: 7 }, () => Array(7).fill(0));
    if (name === 'edge') {
      for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) grid[r][c] = c < 3 ? 0.15 : 0.95;
    } else if (name === 'box') {
      for (let r = 2; r <= 4; r++) for (let c = 2; c <= 4; c++) grid[r][c] = 1;
      for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) if (grid[r][c] === 0) grid[r][c] = 0.12;
    }
  }
  function computeOutputs() {
    const k = kernels[kernel].k;
    const paddedSize = 7 + pad * 2;
    const outSize = Math.floor((paddedSize - 3) / stride) + 1;
    const vals = [];
    for (let or = 0; or < outSize; or++) {
      const row = [];
      for (let oc = 0; oc < outSize; oc++) {
        let sum = 0;
        for (let kr = 0; kr < 3; kr++) {
          for (let kc = 0; kc < 3; kc++) {
            const ir = or * stride + kr - pad;
            const ic = oc * stride + kc - pad;
            const v = ir >= 0 && ir < 7 && ic >= 0 && ic < 7 ? grid[ir][ic] : 0;
            sum += v * k[kr][kc];
          }
        }
        row.push(sum);
      }
      vals.push(row);
    }
    return { vals, size: outSize };
  }
  function windowCalc(or, oc) {
    const k = kernels[kernel].k;
    const rows = [];
    let sum = 0;
    for (let kr = 0; kr < 3; kr++) {
      const cells = [];
      for (let kc = 0; kc < 3; kc++) {
        const ir = or * stride + kr - pad, ic = oc * stride + kc - pad;
        const inBounds = ir >= 0 && ir < 7 && ic >= 0 && ic < 7;
        const x = inBounds ? grid[ir][ic] : 0;
        const w = k[kr][kc];
        const prod = x * w;
        sum += prod;
        cells.push({ ir, ic, x, w, prod, inBounds });
      }
      rows.push(cells);
    }
    return { rows, sum, relu: Math.max(0, sum), kernelLabel: kernelsMeta[kernel] };
  }
  function fmtCnn(v, d = 2) { return `${v >= 0 ? '' : ''}${Number(v).toFixed(d)}`; }
  function renderDetail() {
    if (!detailBodyEl) return;
    const { vals, size } = computeOutputs();
    const total = size * size;
    if (!total) { detailBodyEl.innerHTML = '<p class="dv-note">当前配置没有输出像素。</p>'; return; }
    const cur = Math.max(0, Math.min(total - 1, scanIdx));
    const or = Math.floor(cur / size), oc = cur % size;
    const v = vals[or]?.[oc] ?? 0;
    if (detailTitleEl) detailTitleEl.textContent = `输出 (${or}, ${oc}) · 卷积手算`;
    if (detailView === 'conv') {
      const wc = windowCalc(or, oc);
      const cellsHtml = wc.rows.map((row) => `<tr>${row.map((c) => `<td class="${c.inBounds ? '' : 'out'}" title="输入 (${c.ir},${c.ic})"><span class="dv-cnn-mx">${c.inBounds ? fmtCnn(c.x, 1) : '0*'}</span><i>×</i><span class="dv-cnn-mw">${fmtCnn(c.w, 1)}</span><em>= ${fmtCnn(c.prod, 2)}</em></td>`).join('')}</tr>`).join('');
      detailBodyEl.innerHTML = `<div class="dv-cnn-math"><table class="dv-cnn-math-grid"><tbody>${cellsHtml}</tbody></table>
        <div class="dv-cnn-math-sum"><span>Σ 逐项乘积 = <b data-cnn-sum>${fmtCnn(wc.sum, 2)}</b></span><span>ReLU(${fmtCnn(wc.sum, 2)}) = <b data-cnn-relu>${fmtCnn(wc.relu, 2)}</b></span><span>卷积核：${wc.kernelLabel}${pad ? ' · 补零' : ''}${stride === 2 ? ' · 步幅 2' : ''}</span></div>
        <p class="dv-cnn-math-note">每个格子 = 输入像素 × 卷积核权重（* 表示补零位置取 0），9 项相加得到输出 ${fmtCnn(v, 2)}；负值经 ReLU 截断为 0。</p></div>`;
    } else if (detailView === 'relu') {
      let maxAbs = 0.001;
      vals.forEach((row) => row.forEach((x) => { maxAbs = Math.max(maxAbs, Math.abs(x)); }));
      detailBodyEl.innerHTML = `<div class="dv-cnn-detail-grid" style="--cols:${size}">${vals.map((row, r) => row.map((x, c) => {
        const t = Math.min(1, Math.abs(x) / maxAbs);
        const color = x > 0 ? `rgba(10,138,114,${0.12 + t * 0.68})` : 'rgba(120,130,140,0.14)';
        return `<span class="dv-cnn-detail-cell${r === or && c === oc ? ' active' : ''}" style="background:${color}" title="ReLU(${fmtCnn(x, 2)})">${x > 0 ? fmtCnn(x, 1) : '0'}</span>`;
      }).join('')).join('')}</div>
        <p class="dv-cnn-math-note">ReLU(x) = max(0, x)：负值全部归零，正值保留；当前选中的输出 (${or}, ${oc}) 激活后为 <b data-cnn-relu>${fmtCnn(Math.max(0, v), 2)}</b>。这样网络只保留被卷积核「认可」的响应。</p>`;
    } else {
      const outSize = Math.max(1, Math.floor(size / 2));
      const pooled = [];
      for (let r = 0; r < outSize; r++) {
        const row = [];
        for (let c = 0; c < outSize; c++) {
          let m = -Infinity;
          for (let dr = 0; dr < 2; dr++) for (let dc = 0; dc < 2; dc++) {
            const rr = r * 2 + dr, cc = c * 2 + dc;
            if (rr < size && cc < size) m = Math.max(m, Math.max(0, vals[rr][cc]));
          }
          row.push(m === -Infinity ? 0 : m);
        }
        pooled.push(row);
      }
      let maxAbs = 0.001;
      pooled.forEach((row) => row.forEach((x) => { maxAbs = Math.max(maxAbs, x); }));
      detailBodyEl.innerHTML = `<div class="dv-cnn-pool-row"><div><b>ReLU 特征图 ${size}×${size}</b><div class="dv-cnn-detail-grid compact" style="--cols:${size}">${vals.map((row, r) => row.map((x, c) => `<span class="dv-cnn-detail-cell${r === or && c === oc ? ' active' : ''}">${x > 0 ? fmtCnn(x, 1) : '0'}</span>`).join('')).join('')}</div></div>
        <div class="dv-cnn-pool-arrow">2×2 取最大 →</div>
        <div><b>最大池化 ${outSize}×${outSize}</b><div class="dv-cnn-detail-grid compact" style="--cols:${outSize}">${pooled.map((row, r) => row.map((x, c) => {
          const t = Math.min(1, x / maxAbs);
          return `<span class="dv-cnn-detail-cell" style="background:rgba(10,138,114,${0.12 + t * 0.68})">${x ? fmtCnn(x, 1) : '0'}</span>`;
        }).join('')).join('')}</div></div></div>
        <p class="dv-cnn-math-note">2×2 最大池化在每块 2×2 区域里取最大值（步幅 2），把 ${size}×${size} 特征图压成 ${outSize}×${outSize}，保留最强响应并减少后续计算量。</p>`;
    }
  }
  function renderInput() {
    inputGridEl.innerHTML = grid.map((row, r) => row.map((v, c) => `<button type="button" class="dv-cell" data-cell="${r},${c}" title="输入 (${r},${c}) = ${shorten(v)}" style="--v:${v}"></button>`).join('')).join('');
  }
  function renderAll({ keepScan = true } = {}) {
    renderInput();
    const { vals, size } = computeOutputs();
    let maxAbs = 0.001;
    vals.forEach((row) => row.forEach((v) => { maxAbs = Math.max(maxAbs, Math.abs(v)); }));
    outputGridEl.style.setProperty('--cols', String(size));
    outputGridEl.innerHTML = vals.map((row, r) => row.map((v, c) => {
      const t = Math.min(1, Math.abs(v) / maxAbs);
      const color = LIGHT_CNN ? (v >= 0 ? `rgba(10,138,114,${0.1 + t * 0.72})` : `rgba(190,112,18,${0.1 + t * 0.72})`) : (v >= 0 ? `rgba(79,227,176,${0.12 + t * 0.78})` : `rgba(242,179,92,${0.12 + t * 0.78})`);
      return `<button type="button" class="dv-cell dv-out-cell" data-outcell="${r},${c}" title="输出 (${r},${c}) = ${shorten(v)}" style="background:${color}">${v.toFixed(1)}</button>`;
    }).join('')).join('');
    out.title.textContent = `输出特征图 ${size}×${size}`;
    const maxScan = size * size - 1;
    if (!keepScan || scanIdx > maxScan) scanIdx = 0;
    scanIdx = clamp(scanIdx, 0, Math.max(0, maxScan));
    highlightScan();
    renderTiny();
  }
  function highlightScan() {
    const { vals, size } = computeOutputs();
    const or = Math.floor(scanIdx / size), oc = scanIdx % size;
    $$(root, '.dv-out-cell').forEach((el) => el.classList.toggle('scanning', el.dataset.outcell === `${or},${oc}`));
    $$(root, '[data-cell]').forEach((el) => el.classList.remove('kernel-hover'));
    for (let kr = 0; kr < 3; kr++) for (let kc = 0; kc < 3; kc++) {
      const ir = or * stride + kr - pad, ic = oc * stride + kc - pad;
      if (ir >= 0 && ir < 7 && ic >= 0 && ic < 7) {
        const el = root.querySelector(`[data-cell="${ir},${ic}"]`);
        if (el) el.classList.add('kernel-hover');
      }
    }
    const v = vals[or]?.[oc];
    out.windowLabel.textContent = `卷积核 ${kernelsMeta[kernel]} · 步幅 ${stride} · ${pad ? '补零' : '不补零'}`;
    out.status.textContent = `窗口 (${or}, ${oc}) → 输出 ${v != null ? shorten(v) : '—'} · 已选 ${scanIdx + 1} / ${vals.length * vals[0].length}`;
    renderDetail();
  }
  function stopScan() { scanning = false; if (scanTimer) { stopEvery(scanTimer); scanTimer = 0; } root.querySelector('[data-scan-toggle]').textContent = '开始扫描'; }
  function startScan() {
    scanning = true; root.querySelector('[data-scan-toggle]').textContent = '暂停扫描';
    if (scanTimer) stopEvery(scanTimer);
    scanTimer = every(() => {
      const { size } = computeOutputs();
      scanIdx = (scanIdx + 1) % (size * size);
      highlightScan();
    }, 620);
  }
  function setSeg(sel, attr, val) {
    $$(root, sel).forEach((b) => b.classList.toggle('active', b.dataset[attr] === String(val)));
  }
  function $$(r, sel) { return Array.from(r.querySelectorAll(sel)); }
  on(inputGridEl, 'pointerdown', (ev) => {
    const cell = ev.target.closest('[data-cell]');
    if (!cell) return;
    const [r, c] = cell.dataset.cell.split(',').map(Number);
    painting = true; paintValue = grid[r][c] > 0.5 ? 0 : 1;
    grid[r][c] = paintValue; renderAll();
    ev.preventDefault();
  });
  on(inputGridEl, 'pointerover', (ev) => {
    if (!painting) return;
    const cell = ev.target.closest('[data-cell]');
    if (!cell) return;
    const [r, c] = cell.dataset.cell.split(',').map(Number);
    if (grid[r][c] !== paintValue) { grid[r][c] = paintValue; renderAll(); }
  });
  on(window, 'pointerup', () => { painting = false; });
  on(outputGridEl, 'click', (ev) => {
    const cell = ev.target.closest('[data-outcell]');
    if (!cell) return;
    const { size } = computeOutputs();
    const [r, c] = cell.dataset.outcell.split(',').map(Number);
    scanIdx = r * size + c;
    if (scanning) { stopScan(); }
    highlightScan();
  });
  $$(root, '[data-kernel]').forEach((b) => on(b, 'click', () => { kernel = b.dataset.kernel; setSeg('[data-kernel]', 'kernel', kernel); renderAll(); }));
  $$(root, '[data-stride]').forEach((b) => on(b, 'click', () => { stride = Number(b.dataset.stride); setSeg('[data-stride]', 'stride', stride); renderAll({ keepScan: false }); }));
  $$(root, '[data-pad]').forEach((b) => on(b, 'click', () => { pad = Number(b.dataset.pad); setSeg('[data-pad]', 'pad', pad); renderAll({ keepScan: false }); }));
  $$(root, '[data-pattern]').forEach((b) => on(b, 'click', () => { loadPattern(b.dataset.pattern); renderAll({ keepScan: false }); }));
  on(root.querySelector('[data-scan-toggle]'), 'click', () => { if (scanning) stopScan(); else startScan(); });
  on(root.querySelector('[data-scan-step]'), 'click', () => {
    if (scanning) stopScan();
    const { size } = computeOutputs();
    scanIdx = (scanIdx + 1) % (size * size);
    highlightScan();
  });
  $$(root, '[data-cnn-view]').forEach((b) => on(b, 'click', () => {
    detailView = b.dataset.cnnView;
    $$(root, '[data-cnn-view]').forEach((x) => x.classList.toggle('active', x === b));
    renderDetail();
  }));
  loadPattern('edge');
  renderAll();
  if (scanning) startScan(); else { root.querySelector('[data-scan-toggle]').textContent = '开始扫描'; }
  return () => { if (scanTimer) stopEvery(scanTimer); cleanup(); };
}

function setupTransformerLab(root) {
  if (!root) return () => {};
  const { on, cleanup } = baseHelpers(root);
  const tokens = ATTENTION_TOKENS;
  let queryIdx = 2;
  let causal = true;
  let step = TRANSFORMER_STEPS.length - 1;
  let temperature = 1;
  let topK = 0;
  let topP = 1;
  let layers = 1;
  let genSeq = [];
  let genCurrentIdx = null;
  const fmt = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '—');
  const pct = (v) => Math.round((Number(v) || 0) * 100);
  const vecHtml = (vec, cls = '') => `<span class="dv-attn-vec ${cls}">${vec.map((v) => {
    const alpha = Math.min(1, Math.max(0.18, Math.abs(Number(v)) / 3.2));
    return `<i style="opacity:${(0.35 + alpha * 0.65).toFixed(2)}">${fmt(v, 2)}</i>`;
  }).join('')}</span>`;
  root.innerHTML = `
    <div class="dv-lab dv-transformer" aria-label="Transformer 全链路实验：多头注意力、残差 LayerNorm、FFN 与下一词采样">
      <div class="dv-tr-head">
        <div><span class="dv-tr-kicker">Transformer 块 · 全链路</span><b>从多头注意力到下一词概率</b></div>
        <span class="dv-tr-badge">真实小模型计算</span>
      </div>
      <div class="dv-tr-steps" role="tablist" aria-label="Transformer 前向步骤">
        ${TRANSFORMER_STEPS.map((st, i) => `<button type="button" class="dv-tr-step${i === step ? ' active' : ''}" data-tr-step="${i}" role="tab" aria-selected="${i === step}"><span>${i + 1}</span>${st.label}</button>`).join('')}
      </div>
      <div class="dv-tr-controls">
        <div class="dv-tr-tokens" role="group" aria-label="选择当前词">
          ${tokens.map((t, i) => `<button type="button" class="dv-tr-token${i === queryIdx ? ' active' : ''}" data-tr-token="${i}">${t}</button>`).join('')}
        </div>
        <div class="dv-tr-layers"><label><span>堆叠层数</span><select data-tr-layers aria-label="Transformer 堆叠层数"><option value="1" selected>1 层</option><option value="2">2 层</option><option value="3">3 层</option></select></label><label class="dv-switch"><input type="checkbox" data-tr-causal checked /><span>因果掩码</span></label></div>
      </div>
      <div class="dv-tr-panel" data-tr-panel></div>
      <div class="dv-tr-sampling">
        <div class="dv-tr-sampling-head"><b>下一词采样</b><span data-tr-sample-summary></span></div>
        <div class="dv-tr-samplers">
          <label><span>温度 T <b data-tr-out="temp">1.00</b></span><input type="range" data-tr-temp min="0.2" max="2" step="0.05" value="1" /></label>
          <label><span>top-k</span><select data-tr-topk><option value="0" selected>全部</option><option value="1">1</option><option value="2">2</option><option value="3">3</option><option value="5">5</option></select></label>
          <label><span>top-p <b data-tr-out="topp">1.00</b></span><input type="range" data-tr-topp min="0.5" max="1" step="0.05" value="1" /></label>
        </div>
        <div class="dv-tr-probs" data-tr-probs></div>
      </div>
      <div class="dv-tr-gen">
        <div class="dv-tr-gen-head"><b>自回归采样</b><span>按当前温度 / top-k / top-p 抽一个词，再把它作为下一轮输入</span></div>
        <div class="dv-tr-gen-row"><button type="button" class="dv-btn primary" data-tr-sample>＋ 采样下一个词</button><button type="button" class="dv-btn" data-tr-gen-clear>清空采样</button><div class="dv-tr-gen-seq" data-tr-gen-seq>尚未采样；点「采样下一个词」生成一段序列</div></div>
      </div>
      <div class="dv-tr-pager">
        <button type="button" class="dv-btn" data-tr-prev>← 上一步</button>
        <span class="dv-tr-indicator" data-tr-indicator></span>
        <button type="button" class="dv-btn" data-tr-next>下一步 →</button>
      </div>
      <p class="dv-note" data-tr-note></p>
    </div>`;
  const panel = root.querySelector('[data-tr-panel]');
  const probsEl = root.querySelector('[data-tr-probs]');
  const noteEl = root.querySelector('[data-tr-note]');
  const summaryEl = root.querySelector('[data-tr-sample-summary]');
  const indicatorEl = root.querySelector('[data-tr-indicator]');
  const tempEl = root.querySelector('[data-tr-temp]');
  const topkEl = root.querySelector('[data-tr-topk]');
  const toppEl = root.querySelector('[data-tr-topp]');
  const tempOut = root.querySelector('[data-tr-out="temp"]');
  const toppOut = root.querySelector('[data-tr-out="topp"]');
  const stepBtns = [...root.querySelectorAll('[data-tr-step]')];
  const tokenBtns = [...root.querySelectorAll('[data-tr-token]')];
  const prevBtn = root.querySelector('[data-tr-prev]');
  const nextBtn = root.querySelector('[data-tr-next]');
  const layersEl = root.querySelector('[data-tr-layers]');
  const genSeqEl = root.querySelector('[data-tr-gen-seq]');
  const sampleBtn = root.querySelector('[data-tr-sample]');
  const genClearBtn = root.querySelector('[data-tr-gen-clear]');

  function paintGen() {
    if (!genSeqEl) return;
    if (!genSeq.length) { genSeqEl.textContent = '尚未采样；点「采样下一个词」生成一段序列'; return; }
    genSeqEl.innerHTML = genSeq.map((idx, i) => `${i ? '<i>→</i>' : ''}<b>${tokens[idx]}</b>`).join('');
  }

  function stepHtml(f, dist, matrix) {
    const st = TRANSFORMER_STEPS[step];
    if (step === 0) {
      return `<div class="dv-tr-step-title"><b>${st.label}</b><span>${st.formula}</span></div>
        <p class="dv-tr-desc">每个词先查嵌入表变成 4 维向量；当前词「${tokens[queryIdx]}」的向量会一路经过注意力、残差和 FFN，最后用来预测下一个词。</p>
        <div class="dv-attn-embed-grid">${tokens.map((t, i) => `<div class="dv-attn-embed-row${i === queryIdx ? ' active' : ''}"><span>${t}${i === queryIdx ? ' · 当前词' : ''}</span>${vecHtml(f.embeddings[i], 'x')}</div>`).join('')}</div>`;
    }
    if (step === 1) {
      return `<div class="dv-tr-step-title"><b>${st.label}</b><span>${st.formula}</span></div>
        <p class="dv-tr-desc">两个头各自计算 Q/K/V 和注意力权重，再把两头的 context 拼接（8 维）经过输出矩阵 W_O 投回 4 维。</p>
        <div class="dv-tr-heads">${f.mha.heads.map((h) => `<div class="dv-tr-head-card"><div class="dv-tr-head-label" style="--hc:${h.color}"><i></i>${h.label}</div>
          <div class="dv-tr-bars">${tokens.map((t, i) => `<div class="${causal && i > queryIdx ? 'masked' : ''}${i === queryIdx ? ' active' : ''}"><span>${t}</span><div><i style="width:${pct(h.weights[i])}%"></i></div><b>${pct(h.weights[i])}%</b></div>`).join('')}</div>
          <div class="dv-tr-ctx"><span>context</span>${vecHtml(h.context)}</div></div>`).join('')}</div>
        <div class="dv-tr-merge"><span>concat（8 维）</span>${vecHtml(f.mha.concat, 'concat')}<span>→ W_O → 输出（4 维）</span>${vecHtml(f.mha.output, 'out')}</div>
        <div class="dv-tr-matrix-wrap"><div class="dv-tr-matrix-title">全句注意力矩阵（行 = Query，列 = Key；颜色越深权重越大）</div><div class="dv-tr-matrix" data-attn-matrix>${matrix.rows.map((row, qi) => `<div class="dv-tr-matrix-row"><span>${tokens[qi]}</span>${row.map((w, ki) => `<i class="${causal && ki > qi ? 'masked' : ''}${qi === queryIdx ? ' active' : ''}" style="opacity:${0.12 + w * 0.88}" title="${tokens[qi]} → ${tokens[ki]}：${(w * 100).toFixed(0)}%">${Math.round(w * 100)}</i>`).join('')}</div>`).join('')}</div></div>`;
    }
    if (step === 2) {
      return `<div class="dv-tr-step-title"><b>${st.label}</b><span>${st.formula}</span></div>
        <p class="dv-tr-desc">把注意力输出加回输入（残差连接），再做 LayerNorm，让数值稳定、梯度更容易传回去。</p>
        <div class="dv-tr-vectors">
          <div><span>输入 x「${tokens[queryIdx]}」</span>${vecHtml(f.embedding, 'x')}</div>
          <div><span>多头注意力输出</span>${vecHtml(f.mha.output, 'mha')}</div>
          <div><span>x + MHA(x)</span>${vecHtml(f.residual1, 'res')}</div>
          <div><span>LayerNorm → x₁</span>${vecHtml(f.norm1, 'norm')}</div>
        </div>`;
    }
    if (step === 3) {
      return `<div class="dv-tr-step-title"><b>${st.label}</b><span>${st.formula}</span></div>
        <p class="dv-tr-desc">FFN 先把 4 维升到 6 维并过 ReLU，再压回 4 维；它不混合词，只对当前词的表征做非线性加工。${f.layerCount > 1 ? `当前显示第 ${f.layerCount} 层（共 ${f.layerCount} 层堆叠）。` : ''}</p>
        <div class="dv-tr-vectors">
          <div><span>输入 x₁</span>${vecHtml(f.norm1, 'norm')}</div>
          <div><span>线性层 4→6 + ReLU</span>${vecHtml(f.ffnHidden, 'hidden')}</div>
          <div><span>线性层 6→4</span>${vecHtml(f.ffnOut, 'ffn')}</div>
        </div>`;
    }
    if (step === 4) {
      return `<div class="dv-tr-step-title"><b>${st.label}</b><span>${st.formula}</span></div>
        <p class="dv-tr-desc">FFN 输出再加回 x₁ 并过 LayerNorm，得到这个 Transformer block 的最终隐状态 h，准备送给输出头预测下一词。</p>
        <div class="dv-tr-vectors">
          <div><span>x₁</span>${vecHtml(f.norm1, 'norm')}</div>
          <div><span>FFN(x₁)</span>${vecHtml(f.ffnOut, 'ffn')}</div>
          <div><span>x₁ + FFN(x₁)</span>${vecHtml(f.residual2, 'res')}</div>
          <div><span>LayerNorm → h</span>${vecHtml(f.norm2, 'norm')}</div>
        </div>`;
    }
    const top = dist.probs.indexOf(Math.max(...dist.probs));
    return `<div class="dv-tr-step-title"><b>${st.label}</b><span>${st.formula}</span></div>
      <p class="dv-tr-desc">隐状态 h 经过输出头得到 5 个候选词的 logits；温度、top-k、top-p 只改变采样分布，不改变模型已经算出的 logits。</p>
      <div class="dv-tr-logits"><div><span>logits</span>${vecHtml(f.logits, 'logit')}</div>
        <div><span>当前采样</span><b class="dv-tr-topword">「${tokens[top]}」</b><em>${(dist.probs[top] * 100).toFixed(1)}%</em></div></div>
      <div class="dv-tr-table-scroll"><table class="dv-attn-table"><thead><tr><th>候选词</th><th>logit / T</th><th>采样概率</th><th>是否保留</th></tr></thead><tbody>
        ${tokens.map((t, i) => `<tr class="${dist.filtered[i] ? 'masked' : ''}${i === top ? ' active' : ''}"><td>${t}</td><td>${fmt(f.logits[i] / dist.temperature, 2)}</td><td><b>${(dist.probs[i] * 100).toFixed(1)}%</b></td><td>${dist.filtered[i] ? '被 top-k / top-p 过滤' : '候选'}</td></tr>`).join('')}
      </tbody></table></div>`;
  }
  function render() {
    const f = transformerForward(queryIdx, causal, layers);
    const dist = nextWordDistribution(f.logits, { temperature, topK, topP });
    const matrix = attentionMatrix(causal);
    const st = TRANSFORMER_STEPS[step];
    stepBtns.forEach((b, i) => { b.classList.toggle('active', i === step); b.setAttribute('aria-selected', i === step ? 'true' : 'false'); });
    tokenBtns.forEach((b, i) => b.classList.toggle('active', i === queryIdx));
    if (indicatorEl) indicatorEl.textContent = `步骤 ${step + 1} / ${TRANSFORMER_STEPS.length} · ${st.label}`;
    if (prevBtn) prevBtn.disabled = step === 0;
    if (nextBtn) nextBtn.disabled = step === TRANSFORMER_STEPS.length - 1;
    panel.innerHTML = stepHtml(f, dist, matrix);
    if (layersEl) layersEl.value = String(layers);
    paintGen();
    if (tempOut) tempOut.textContent = temperature.toFixed(2);
    if (toppOut) toppOut.textContent = topP.toFixed(2);
    const topIdx = dist.probs.indexOf(Math.max(...dist.probs));
    if (summaryEl) summaryEl.textContent = `T=${temperature.toFixed(2)} · top-k=${topK || '全部'} · top-p=${topP.toFixed(2)} → 最高「${tokens[topIdx]}」${(dist.probs[topIdx] * 100).toFixed(1)}%`;
    probsEl.innerHTML = tokens.map((t, i) => `<div class="dv-tr-prob-row${i === topIdx ? ' top' : ''}${dist.filtered[i] ? ' filtered' : ''}">
      <span>${t}</span><div class="dv-tr-prob-bar"><i style="width:${pct(dist.probs[i])}%"></i></div><b>${(dist.probs[i] * 100).toFixed(1)}%</b>
    </div>`).join('');
    if (step === 5) {
      noteEl.textContent = `当前「${tokens[queryIdx]}」后面最可能是「${tokens[topIdx]}」（${(dist.probs[topIdx] * 100).toFixed(1)}%）。把温度调低会让分布更尖，top-k / top-p 会直接过滤掉低概率候选。`;
    } else {
      noteEl.textContent = `正在看 Transformer block 的第 ${step + 1} 步：${st.label}。${causal ? '因果掩码已打开，未来词不会影响当前词。' : '因果掩码已关闭，当前词能看到整句。'}`;
    }
    try {
      window.dispatchEvent(new CustomEvent('sf-transformer-sync', {
        detail: { queryIdx, causal, step: st.key, temperature, topK, topP, layers, topWord: tokens[topIdx], topProb: dist.probs[topIdx] },
      }));
    } catch { /* ignore */ }
  }
  on(root, 'click', (ev) => {
    const stepBtn = ev.target.closest('[data-tr-step]');
    if (stepBtn) { step = Number(stepBtn.dataset.trStep); render(); return; }
    const tokBtn = ev.target.closest('[data-tr-token]');
    if (tokBtn) { queryIdx = Number(tokBtn.dataset.trToken); genSeq = []; genCurrentIdx = null; if (step < 1) step = 5; render(); }
  });
  on(prevBtn, 'click', () => { if (step > 0) { step -= 1; render(); } });
  on(nextBtn, 'click', () => { if (step < TRANSFORMER_STEPS.length - 1) { step += 1; render(); } });
  on(root.querySelector('[data-tr-causal]'), 'change', (ev) => { causal = ev.target.checked; render(); });
  on(tempEl, 'input', () => { temperature = Math.max(0.2, Math.min(2, Number(tempEl.value) || 1)); render(); });
  on(toppEl, 'input', () => { topP = Math.max(0.5, Math.min(1, Number(toppEl.value) || 1)); render(); });
  on(topkEl, 'change', () => { topK = Math.max(0, Number(topkEl.value) || 0); render(); });
  on(layersEl, 'change', () => {
    layers = Math.max(1, Math.min(3, Number(layersEl.value) || 1));
    genSeq = []; genCurrentIdx = null; render();
  });
  on(sampleBtn, 'click', () => {
    if (!genSeq.length) { genSeq = [queryIdx]; genCurrentIdx = queryIdx; }
    const start = genCurrentIdx == null ? queryIdx : genCurrentIdx;
    const out = autoregressiveSample(start, { steps: 1, causal, temperature, topK, topP, layers });
    const next = out.sequence[out.sequence.length - 1];
    if (genSeq.length >= 7) genSeq = genSeq.slice(-6);
    genSeq.push(next);
    genCurrentIdx = next;
    paintGen();
  });
  on(genClearBtn, 'click', () => { genSeq = []; genCurrentIdx = null; paintGen(); });
  const onJump = (ev) => {
    const idx = Number(ev && ev.detail && ev.detail.stepIndex);
    if (Number.isInteger(idx) && idx >= 0 && idx < TRANSFORMER_STEPS.length) { step = idx; render(); }
  };
  window.addEventListener('sf-transformer-jump', onJump);
  render();
  return () => { window.removeEventListener('sf-transformer-jump', onJump); cleanup(); };
}

function setupAttention(root) {
  const { on, every, stopEvery, cleanup } = baseHelpers(root);
  const tokens = ATTENTION_TOKENS;
  let queryIdx = 2;
  let causal = false;
  let step = 3;
  let autoTimer = null;
  const fmt = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '−∞');
  const pct = (v) => Math.round(v * 100);
  const vecHtml = (vec, cls = '') => `<span class="dv-attn-vec ${cls}">${vec.map((v) => {
    const alpha = Math.min(1, Math.max(0.16, Math.abs(Number(v)) / 4.5));
    return `<i style="opacity:${(0.35 + alpha * 0.65).toFixed(2)}">${fmt(v, 2)}</i>`;
  }).join('')}</span>`;
  const stepMeta = () => ATTENTION_STEPS[step] || ATTENTION_STEPS[0];
  root.innerHTML = `
    <div class="dv-lab dv-attention">
      <div class="dv-attn-stepper" role="tablist" aria-label="注意力推理分步">
        ${ATTENTION_STEPS.map((st, i) => `<button type="button" class="dv-attn-step-btn${i === step ? ' active' : ''}" data-attn-step="${i}" role="tab" aria-selected="${i === step}"><span>${i + 1}</span><b>${st.label}</b><small>${st.short}</small></button>`).join('')}
      </div>
      <div class="dv-stage dv-attn-stage">
        <svg class="dv-svg" viewBox="0 0 760 270" role="img" aria-label="注意力弧线图，点击词查看它关注的其他词">
          <g class="dv-attn-arcs"></g>
          <g class="dv-attn-tokens"></g>
        </svg>
      </div>
      <div class="dv-controls">
        <div class="dv-attn-top">
          <div><div class="dv-control-title">当前 Query 词</div><b class="dv-attn-query" data-out="query">垫子</b></div>
          <label class="dv-switch"><input type="checkbox" data-causal /><span>因果掩码（只能看前文）</span></label>
        </div>
        <div class="dv-attn-step-panel" data-step-panel></div>
        <div class="dv-attn-bars" data-bars></div>
        <div class="dv-attn-pager">
          <button type="button" class="dv-btn" data-attn-prev>← 上一步</button>
          <span class="dv-attn-step-indicator" data-step-indicator></span>
          <button type="button" class="dv-btn" data-attn-next>下一步 →</button>
          <button type="button" class="dv-btn dv-attn-auto" data-attn-auto>自动播放</button>
        </div>
        <p class="dv-note" data-note></p>
      </div>
    </div>
    <div class="dv-transformer-wrap" data-transformer-lab></div>`;
  const transformerRoot = root.querySelector('[data-transformer-lab]');
  const cleanupTransformer = transformerRoot ? setupTransformerLab(transformerRoot) : () => {};
  const arcsG = root.querySelector('.dv-attn-arcs');
  const tokensG = root.querySelector('.dv-attn-tokens');
  const barsEl = root.querySelector('[data-bars]');
  const queryEl = root.querySelector('[data-out="query"]');
  const causalEl = root.querySelector('[data-causal]');
  const noteEl = root.querySelector('[data-note]');
  const panelEl = root.querySelector('[data-step-panel]');
  const indicatorEl = root.querySelector('[data-step-indicator]');
  const prevBtn = root.querySelector('[data-attn-prev]');
  const nextBtn = root.querySelector('[data-attn-next]');
  const autoBtn = root.querySelector('[data-attn-auto]');
  const stepBtns = [...root.querySelectorAll('[data-attn-step]')];
  const W = 760, tokenW = 116, tokenH = 46, gap = 18, startX = (W - (tokens.length * tokenW + (tokens.length - 1) * gap)) / 2;
  const tokX = (i) => startX + i * (tokenW + gap) + tokenW / 2;

  function dispatchSync(clear = false) {
    try {
      window.dispatchEvent(new CustomEvent('sf-attention-sync', {
        detail: clear ? { clear: true } : { queryIdx, causal, step: stepMeta().key },
      }));
    } catch { /* ignore */ }
  }
  function stopAuto() {
    if (autoTimer) { stopEvery(autoTimer); autoTimer = null; }
    if (autoBtn) { autoBtn.textContent = '自动播放'; autoBtn.classList.remove('active'); }
  }
  function startAuto() {
    stopAuto();
    if (step >= ATTENTION_STEPS.length - 1) { step = 0; render(); }
    if (autoBtn) { autoBtn.textContent = '暂停播放'; autoBtn.classList.add('active'); }
    autoTimer = every(() => {
      if (step >= ATTENTION_STEPS.length - 1) { stopAuto(); return; }
      step += 1;
      render();
    }, 3200);
  }
  function stepPanelHtml(data) {
    const st = stepMeta();
    const q = queryIdx;
    if (st.key === 'input') {
      return `<div class="dv-attn-step-desc">${st.desc}</div>
        <div class="dv-attn-embed-grid">${tokens.map((t, i) => `<div class="dv-attn-embed-row${i === q ? ' active' : ''}"><span>${t}${i === q ? ' · query' : ''}</span>${vecHtml(data.embeddings[i])}</div>`).join('')}</div>
        <p class="dv-attn-formula">${st.formula}</p>`;
    }
    if (st.key === 'qkv') {
      return `<div class="dv-attn-step-desc">${st.desc}</div>
        <div class="dv-attn-qkv-grid">
          <div class="dv-attn-qkv-query"><b>Query「${tokens[q]}」的 Q</b>${vecHtml(data.Q[q], 'q')}</div>
          <div class="dv-attn-kv-scroll"><table class="dv-attn-table"><thead><tr><th>词</th><th>K（Key）</th><th>V（Value）</th></tr></thead><tbody>
            ${tokens.map((t, i) => `<tr class="${i === q ? 'active' : ''}${causal && i > q ? ' masked' : ''}"><td>${t}</td><td>${vecHtml(data.K[i], 'k')}</td><td>${vecHtml(data.V[i], 'v')}</td></tr>`).join('')}
          </tbody></table></div>
        </div>
        <p class="dv-attn-formula">${st.formula}</p>`;
    }
    if (st.key === 'scores') {
      return `<div class="dv-attn-step-desc">${st.desc}</div>
        <div class="dv-attn-kv-scroll"><table class="dv-attn-table dv-attn-score-table"><thead><tr><th>Key 词</th><th>q·k</th><th>÷√4 打分</th><th>掩码后面向 softmax</th></tr></thead><tbody>
          ${tokens.map((t, i) => {
            const masked = causal && i > q;
            const dot = data.rawScores[i] * data.sqrtD;
            return `<tr class="${i === q ? 'active' : ''}${masked ? ' masked' : ''}"><td>${t}</td><td>${fmt(dot, 2)}</td><td>${fmt(data.rawScores[i], 2)}</td><td>${masked ? '−∞（遮住）' : fmt(data.maskedScores[i], 2)}</td></tr>`;
          }).join('')}
        </tbody></table></div>
        <p class="dv-attn-formula">${st.formula}</p>`;
    }
    if (st.key === 'softmax') {
      return `<div class="dv-attn-step-desc">${st.desc}</div>
        <div class="dv-attn-kv-scroll"><table class="dv-attn-table"><thead><tr><th>词</th><th>exp(s − max)</th><th>权重 α</th></tr></thead><tbody>
          ${tokens.map((t, i) => {
            const masked = causal && i > q;
            const e = masked ? 0 : Math.exp(data.maskedScores[i] - data.maxScore);
            return `<tr class="${i === q ? 'active' : ''}${masked ? ' masked' : ''}"><td>${t}</td><td>${e.toFixed(3)}</td><td><b>${(data.weights[i] * 100).toFixed(0)}%</b></td></tr>`;
          }).join('')}
          <tr class="total"><td>合计</td><td>${data.denom.toFixed(3)}</td><td>100%</td></tr>
        </tbody></table></div>
        <p class="dv-attn-formula">${st.formula}</p>`;
    }
    return `<div class="dv-attn-step-desc">${st.desc}</div>
      <div class="dv-attn-context-row"><b>context「${tokens[q]}」（4 维）</b>${vecHtml(data.context, 'ctx')}</div>
      <div class="dv-attn-output-list">${tokens.map((t, i) => {
        const masked = causal && i > q;
        return `<div class="${masked ? 'masked' : ''}"><span>${t}</span><div class="dv-attn-mini-bar"><i style="width:${pct(data.weights[i])}%"></i></div><b>${(data.weights[i] * 100).toFixed(0)}%</b></div>`;
      }).join('')}</div>
      <p class="dv-attn-formula">${st.formula}</p>`;
  }
  function render() {
    const data = attentionForward(queryIdx, causal);
    const weights = data.weights;
    const st = stepMeta();
    queryEl.textContent = `「${tokens[queryIdx]}」`;
    stepBtns.forEach((btn, i) => {
      btn.classList.toggle('active', i === step);
      btn.setAttribute('aria-selected', i === step ? 'true' : 'false');
    });
    if (indicatorEl) indicatorEl.textContent = `步骤 ${step + 1} / ${ATTENTION_STEPS.length} · ${st.label}`;
    if (prevBtn) prevBtn.disabled = step === 0;
    if (nextBtn) nextBtn.disabled = step === ATTENTION_STEPS.length - 1;
    panelEl.innerHTML = stepPanelHtml(data);
    // arcs：从 Softmax 步骤开始显示真实权重弧线
    if (step >= 3) {
      let arcs = '';
      weights.forEach((w, i) => {
        if (w < 0.035) return;
        const xq = tokX(queryIdx), xi = tokX(i);
        const lift = 34 + Math.abs(xi - xq) * 0.34;
        const path = queryIdx === i
          ? `M ${xq - 18} 206 C ${xq - 55} ${206 - lift - 20}, ${xq + 55} ${206 - lift - 20}, ${xq + 18} 206`
          : `M ${xq} 204 Q ${(xq + xi) / 2} ${204 - lift} ${xi} 204`;
        const sw = 1.4 + w * 10.5;
        const op = 0.18 + w * 0.7;
        const isMax = w === Math.max(...weights);
        arcs += `<path class="dv-attn-arc${isMax ? ' max' : ''}" d="${path}" stroke-width="${sw.toFixed(1)}" opacity="${op.toFixed(2)}"></path>`;
      });
      arcsG.innerHTML = arcs;
    } else {
      arcsG.innerHTML = '';
    }
    // tokens：前两步显示词本身；打分步显示分数；softmax 后显示百分比权重
    let tks = '';
    tokens.forEach((t, i) => {
      const isQ = i === queryIdx;
      const w = weights[i];
      const masked = causal && i > queryIdx;
      let pctText = '';
      if (st.key === 'scores') pctText = masked ? '−∞' : `s=${fmt(data.maskedScores[i], 2)}`;
      else if (step >= 3) pctText = `${pct(w)}%`;
      else if (isQ) pctText = 'query';
      tks += `<g class="dv-token${isQ ? ' active' : ''}${masked ? ' dim' : ''}" data-token="${i}" tabindex="0" role="button" aria-label="${t}${isQ ? '，当前 query' : ''}${step >= 3 ? `，权重 ${pct(w)}%` : ''}" transform="translate(${tokX(i) - tokenW / 2},198)">
        <rect width="${tokenW}" height="${tokenH}" rx="13"></rect>
        <text x="${tokenW / 2}" y="${tokenH / 2 + 5}" text-anchor="middle">${t}</text>
        <text class="dv-token-pct" x="${tokenW / 2}" y="${tokenH + 17}" text-anchor="middle">${pctText}</text>
      </g>`;
    });
    tokensG.innerHTML = tks;
    // bars：softmax 之后出现
    barsEl.hidden = step < 3;
    if (step >= 3) {
      const maxW = Math.max(...weights);
      barsEl.innerHTML = tokens.map((t, i) => `<div class="dv-attn-bar-row${i === queryIdx ? ' active' : ''}${causal && i > queryIdx ? ' dim' : ''}">
        <span>${t}</span><div class="dv-attn-bar"><i style="width:${pct(weights[i])}%;${weights[i] === maxW ? 'background:linear-gradient(90deg,#279c84,#8bffe0)' : ''}"></i></div><b>${pct(weights[i])}%</b>
      </div>`).join('');
    }
    const topIdx = weights.indexOf(Math.max(...weights));
    const maskedNames = causal && queryIdx < tokens.length - 1 ? tokens.slice(queryIdx + 1).join('、') : '';
    if (st.key === 'input') noteEl.textContent = `每个词先变成 4 维向量（教学用小向量）：当前 query 是「${tokens[queryIdx]}」，点其他词切换，或进入下一步看 Q/K/V。`;
    else if (st.key === 'qkv') noteEl.textContent = `Q 来自当前 query「${tokens[queryIdx]}」，K 和 V 来自所有词；Q 负责找相关位置，V 是被汇总的内容。`;
    else if (st.key === 'scores') noteEl.textContent = causal && maskedNames ? `因果掩码把「${maskedNames}」的打分设为 −∞，softmax 后这些位置权重为 0。` : '缩放点积打分衡量 query 和每个 Key 的相关性；下一步 Softmax 会把一行打分变成概率分布。';
    else if (st.key === 'softmax') noteEl.textContent = causal && maskedNames ? `Softmax 后，第 ${queryIdx + 1} 个词「${tokens[queryIdx]}」只关注前文：最主要是「${tokens[topIdx]}」（${pct(weights[topIdx])}%），未来词「${maskedNames}」权重为 0。` : `第 ${queryIdx + 1} 个词「${tokens[queryIdx]}」把最多注意力给了「${tokens[topIdx]}」（${pct(weights[topIdx])}%）。点其他词切换 query，或切换因果掩码。`;
    else noteEl.textContent = `把每个位置的 V 按权重 α 加权求和，就得到「${tokens[queryIdx]}」的新表示 context；${data.weights[topIdx] >= 0.4 ? `「${tokens[topIdx]}」贡献了 ${pct(weights[topIdx])}%。` : '权重越分散，表示汇总了越多位置的信息。'}`;
    dispatchSync();
  }
  on(tokensG, 'click', (ev) => {
    const g = ev.target.closest('[data-token]');
    if (!g) return;
    stopAuto();
    queryIdx = Number(g.dataset.token);
    if (step < 2) step = 3;
    render();
  });
  on(tokensG, 'keydown', (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const g = ev.target.closest('[data-token]');
    if (!g) return;
    ev.preventDefault();
    stopAuto();
    queryIdx = Number(g.dataset.token);
    if (step < 2) step = 3;
    render();
  });
  stepBtns.forEach((btn) => on(btn, 'click', () => {
    stopAuto();
    step = Number(btn.dataset.attnStep);
    render();
  }));
  on(prevBtn, 'click', () => { stopAuto(); if (step > 0) { step -= 1; render(); } });
  on(nextBtn, 'click', () => { stopAuto(); if (step < ATTENTION_STEPS.length - 1) { step += 1; render(); } });
  on(autoBtn, 'click', () => { if (autoTimer) stopAuto(); else startAuto(); });
  on(causalEl, 'change', () => { causal = causalEl.checked; render(); });
  render();
  const syncTimer = setTimeout(() => dispatchSync(), 1200);
  return () => {
    stopAuto();
    clearTimeout(syncTimer);
    try { cleanupTransformer(); } catch { /* ignore */ }
    cleanup();
    dispatchSync(true);
  };
}

function setupTraining(root) {
  const { on, every, stopEvery, cleanup } = baseHelpers(root);
  root.innerHTML = `
    <div class="dv-lab dv-training">
      <div class="dv-stage dv-canvas-stage">
        <canvas class="dv-canvas" data-canvas aria-label="训练损失与验证损失随 epoch 变化的曲线"></canvas>
      </div>
      <div class="dv-controls">
        <div class="dv-control-block">
          <div class="dv-control-title">学习率</div>
          <div class="dv-seg" role="group" aria-label="选择学习率">
            <button type="button" data-lr="0.001">0.001</button>
            <button type="button" data-lr="0.01" class="active">0.01</button>
            <button type="button" data-lr="0.1">0.1</button>
          </div>
        </div>
        <div class="dv-control-split">
          <div class="dv-control-block"><div class="dv-control-title">Batch size</div><div class="dv-seg" role="group" aria-label="选择批量大小"><button type="button" data-batch="16" class="active">16</button><button type="button" data-batch="32">32</button><button type="button" data-batch="64">64</button></div></div>
          <div class="dv-control-block"><div class="dv-control-title">总 Epoch</div><label class="dv-range"><span data-out="epochs">24</span><input type="range" data-in="epochs" min="8" max="40" step="2" value="24" /></label></div>
        </div>
        <div class="dv-loop-steps" aria-label="训练循环四步">
          <span data-loop="0">1 前向传播</span><i>→</i><span data-loop="1">2 计算损失</span><i>→</i><span data-loop="2">3 反向传播</span><i>→</i><span data-loop="3">4 更新参数</span>
        </div>
        <div class="dv-readout-row">
          <span>Epoch <b data-out="epoch">0 / 24</b></span>
          <span>训练损失 <b data-out="train">—</b></span>
          <span>验证损失 <b data-out="val">—</b></span>
          <span>验证准确率 <b data-out="acc">—</b></span>
        </div>
        <div class="dv-mini-actions">
          <button type="button" class="dv-btn primary" data-toggle>开始训练</button>
          <button type="button" class="dv-btn" data-step>单步</button>
          <button type="button" class="dv-btn" data-reset>重置</button>
        </div>
        <p class="dv-note">这是确定性教学模拟：lr 太小学得慢，lr 太大容易震荡、验证损失偏高；batch size 影响梯度噪声。</p>
      </div>
    </div>`;
  const canvas = root.querySelector('[data-canvas]');
  const ctx = canvas.getContext('2d');
  const out = {
    epochs: root.querySelector('[data-out="epochs"]'), epoch: root.querySelector('[data-out="epoch"]'),
    train: root.querySelector('[data-out="train"]'), val: root.querySelector('[data-out="val"]'),
    acc: root.querySelector('[data-out="acc"]'), toggle: root.querySelector('[data-toggle]'),
  };
  const epochInput = root.querySelector('[data-in="epochs"]');
  let lr = 0.01, batch = 16, epochs = Number(epochInput.value), cur = 0, running = false, timer = 0, loopIdx = 0;
  let series = [];
  function buildSeries() {
    const total = Number(epochInput.value);
    const speed = lr === 0.1 ? 0.38 : lr === 0.01 ? 0.19 : 0.045;
    const floor = 0.15 + (batch === 16 ? 0.012 : batch === 64 ? -0.005 : 0);
    const noise = batch === 16 ? 0.028 : batch === 64 ? 0.008 : 0.016;
    series = [];
    for (let e = 1; e <= total; e++) {
      const base = floor + (1.62 - floor) * Math.exp(-speed * e);
      const trainLoss = Math.max(0.04, base + noise * Math.sin(e * 1.37 + 0.5) + (lr === 0.1 && e <= 2 ? 0.35 : 0));
      const valLoss = Math.max(0.05, floor + 0.06 + (1.66 - floor - 0.05) * Math.exp(-speed * e * 0.88) + noise * Math.sin(e * 1.07 + 1.2) + Math.max(0, e - total * 0.72) * (lr === 0.1 ? 0.024 : 0.014));
      const acc = clamp(1 - valLoss * 0.55, 0.3, 0.97);
      series.push({ e, train: trainLoss, val: valLoss, acc });
    }
  }
  function sizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(320, rect.width || 560), h = Math.max(250, rect.height || 320);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    return { w, h, dpr };
  }
  function draw() {
    const { w, h, dpr } = sizeCanvas();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const LIGHT_TR = isLightTheme();
    const TR_MAIN = LIGHT_TR ? '#0e8f77' : '#4fe3b0';
    const TR_VAL = LIGHT_TR ? '#bd6c12' : '#f2b35c';
    const bg = ctx.createLinearGradient(0, 0, w, h);
    if (LIGHT_TR) { bg.addColorStop(0, 'rgba(252,249,241,.94)'); bg.addColorStop(1, 'rgba(235,246,242,.94)'); }
    else { bg.addColorStop(0, 'rgba(4,26,27,.72)'); bg.addColorStop(1, 'rgba(2,13,18,.86)'); }
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    const padL = 52, padR = 20, padT = 24, padB = 34;
    const plotW = w - padL - padR, plotH = h - padT - padB;
    const maxLoss = Math.max(1.75, ...series.map((s) => Math.max(s.train, s.val)), 1.2);
    const px = (e) => padL + (e / Math.max(1, epochs)) * plotW;
    const py = (v) => padT + (1 - clamp(v / maxLoss, 0, 1)) * plotH;
    // grid
    ctx.strokeStyle = LIGHT_TR ? 'rgba(16,120,102,.16)' : 'rgba(130,214,194,.1)'; ctx.fillStyle = LIGHT_TR ? 'rgba(28,72,66,.72)' : 'rgba(190,229,220,.56)'; ctx.font = '11px system-ui, sans-serif'; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padT + (i / 4) * plotH;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y); ctx.stroke();
      ctx.textAlign = 'right'; ctx.fillText((maxLoss * (1 - i / 4)).toFixed(1), padL - 8, y + 4);
    }
    for (let i = 0; i <= 4; i++) {
      const e = Math.round((epochs * i) / 4);
      ctx.textAlign = 'center'; ctx.fillText(String(e), px(e), h - 12);
    }
    ctx.textAlign = 'left'; ctx.fillText('Loss', 12, 16); ctx.fillText('Epoch', padL + plotW / 2 - 14, h - 12);
    if (!series.length || cur === 0) {
      ctx.fillStyle = LIGHT_TR ? 'rgba(28,72,66,.62)' : 'rgba(190,229,220,.48)'; ctx.font = '13px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('点「开始训练」观察损失曲线', padL + plotW / 2, padT + plotH / 2); ctx.textAlign = 'left';
      return;
    }
    // full faint curves
    const line = (key, color, alpha, upto) => {
      ctx.beginPath();
      series.slice(0, upto).forEach((s, i) => { const x = px(s.e), y = py(s[key]); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
      ctx.strokeStyle = color; ctx.globalAlpha = alpha; ctx.lineWidth = 2.4; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke(); ctx.globalAlpha = 1;
    };
    line('train', TR_MAIN, 0.95, cur);
    line('val', TR_VAL, 0.95, cur);
    // current points
    const last = series[Math.min(cur, series.length) - 1];
    if (last) {
      [['train', TR_MAIN], ['val', TR_VAL]].forEach(([key, color]) => {
        ctx.beginPath(); ctx.arc(px(last.e), py(last[key]), 5, 0, Math.PI * 2);
        ctx.fillStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 12; ctx.fill(); ctx.shadowBlur = 0;
      });
    }
    // legend
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = TR_MAIN; ctx.fillRect(w - 164, 14, 10, 3); ctx.fillStyle = LIGHT_TR ? 'rgba(28,72,66,.8)' : 'rgba(224,244,237,.8)'; ctx.fillText('训练损失', w - 148, 18);
    ctx.fillStyle = TR_VAL; ctx.fillRect(w - 82, 14, 10, 3); ctx.fillStyle = LIGHT_TR ? 'rgba(28,72,66,.8)' : 'rgba(224,244,237,.8)'; ctx.fillText('验证损失', w - 66, 18);
  }
  function refreshUI() {
    out.epochs.textContent = String(epochs);
    const total = series.length || epochs;
    out.epoch.textContent = `${Math.min(cur, total)} / ${total}`;
    const last = cur > 0 ? series[Math.min(cur, total) - 1] : null;
    out.train.textContent = last ? shorten(last.train, 3) : '—';
    out.val.textContent = last ? shorten(last.val, 3) : '—';
    out.acc.textContent = last ? `${Math.round(last.acc * 100)}%` : '—';
    const steps = $$(root, '[data-loop]');
    steps.forEach((el, i) => el.classList.toggle('active', running && i === loopIdx));
    draw();
  }
  function $$(r, sel) { return Array.from(r.querySelectorAll(sel)); }
  function stop() { running = false; stopEvery(timer); timer = 0; out.toggle.textContent = cur >= epochs ? '从头训练' : '开始训练'; refreshUI(); }
  function stepEpoch() {
    if (cur === 0) buildSeries();
    if (cur >= series.length) { stop(); return; }
    cur += 1;
    loopIdx = (cur - 1) % 4;
    refreshUI();
    if (cur >= series.length) stop();
  }
  function start() {
    if (cur >= series.length || cur === 0) { cur = 0; buildSeries(); }
    running = true; out.toggle.textContent = '暂停训练';
    if (timer) stopEvery(timer);
    timer = every(() => {
      stepEpoch();
      // 每个 epoch 内四步循环视觉切换
      const steps = $$(root, '[data-loop]');
      steps.forEach((el, i) => el.classList.toggle('active', running && i === (cur - 1) % 4));
    }, 280);
  }
  on(out.toggle, 'click', () => { if (running) stop(); else start(); });
  on(root.querySelector('[data-step]'), 'click', () => { if (running) stop(); stepEpoch(); });
  on(root.querySelector('[data-reset]'), 'click', () => { stop(); cur = 0; buildSeries(); refreshUI(); });
  $$(root, '[data-lr]').forEach((b) => on(b, 'click', () => { lr = Number(b.dataset.lr); $$(root, '[data-lr]').forEach((x) => x.classList.toggle('active', x === b)); stop(); cur = 0; buildSeries(); refreshUI(); }));
  $$(root, '[data-batch]').forEach((b) => on(b, 'click', () => { batch = Number(b.dataset.batch); $$(root, '[data-batch]').forEach((x) => x.classList.toggle('active', x === b)); stop(); cur = 0; buildSeries(); refreshUI(); }));
  on(epochInput, 'input', () => { epochs = Number(epochInput.value); stop(); cur = 0; buildSeries(); refreshUI(); });
  const onRes = () => draw();
  window.addEventListener('resize', onRes);
  const origCleanup = cleanup;
  buildSeries(); refreshUI();
  let kick = 0;
  if (!prefersReducedMotion()) kick = setTimeout(() => { if (!running && cur === 0) start(); }, 600);
  return () => { if (kick) clearTimeout(kick); stop(); window.removeEventListener('resize', onRes); origCleanup(); };
}

function setupErrorLab(root) {
  const { on, cleanup } = baseHelpers(root);
  root.innerHTML = `
    <div class="dv-lab dv-error">
      <div class="dv-stage">
        <svg class="dv-svg" viewBox="0 0 560 220" role="img" aria-label="正负样本得分分布与分类阈值线">
          <line class="dv-thresh-line" data-thresh-line x1="0" y1="26" x2="0" y2="194"></line>
          <text class="dv-chart-label" data-thresh-label x="0" y="18" text-anchor="middle">阈值 0.50</text>
          <line class="dv-chart-axis" x1="48" y1="112" x2="536" y2="112"></line>
          <text class="dv-chart-label" x="48" y="214">得分 0</text>
          <text class="dv-chart-label" x="536" y="214" text-anchor="end">得分 1</text>
          <text class="dv-chart-label" x="48" y="44">正样本</text>
          <text class="dv-chart-label" x="48" y="147">负样本</text>
        </svg>
      </div>
      <div class="dv-controls">
        <div class="dv-control-block">
          <div class="dv-control-title">分类阈值</div>
          <label class="dv-range"><span>score ≥ 阈值 判为正类</span><output data-out="th">0.50</output><input type="range" data-in="th" min="0.05" max="0.95" step="0.01" value="0.5" /></label>
        </div>
        <div class="dv-confusion" aria-label="混淆矩阵">
          <div class="dv-conf-cell tp"><span>TP 真正例</span><b data-c="tp">—</b></div>
          <div class="dv-conf-cell fn"><span>FN 假负例</span><b data-c="fn">—</b></div>
          <div class="dv-conf-cell fp"><span>FP 假正例</span><b data-c="fp">—</b></div>
          <div class="dv-conf-cell tn"><span>TN 真负例</span><b data-c="tn">—</b></div>
        </div>
        <div class="dv-metrics">
          <div><span>精确率 Precision</span><b data-m="prec">—</b></div>
          <div><span>召回率 Recall</span><b data-m="rec">—</b></div>
          <div><span>F1</span><b data-m="f1">—</b></div>
        </div>
        <div class="dv-mini-actions">
          <button type="button" class="dv-btn primary" data-best>找到最佳 F1 阈值</button>
          <button type="button" class="dv-btn" data-reset>重置 0.50</button>
        </div>
        <p class="dv-note">阈值降低：更容易判正，召回率上升但假阳性也会增多；阈值升高则相反。看精确率、召回率与 F1 的取舍。</p>
      </div>
    </div>`;
  const pos = [0.92, 0.88, 0.85, 0.81, 0.76, 0.71, 0.66, 0.59, 0.52, 0.41];
  const neg = [0.58, 0.49, 0.43, 0.37, 0.31, 0.26, 0.21, 0.15, 0.10, 0.04];
  const thInput = root.querySelector('[data-in="th"]');
  const out = { th: root.querySelector('[data-out="th"]') };
  const cells = { tp: root.querySelector('[data-c="tp"]'), fn: root.querySelector('[data-c="fn"]'), fp: root.querySelector('[data-c="fp"]'), tn: root.querySelector('[data-c="tn"]') };
  const metrics = { prec: root.querySelector('[data-m="prec"]'), rec: root.querySelector('[data-m="rec"]'), f1: root.querySelector('[data-m="f1"]') };
  const lineX = (score) => 48 + score * 488;
  function calc(th) {
    const tp = pos.filter((s) => s >= th).length;
    const fn = pos.length - tp;
    const fp = neg.filter((s) => s >= th).length;
    const tn = neg.length - fp;
    const prec = tp + fp ? tp / (tp + fp) : 0;
    const rec = tp + fn ? tp / (tp + fn) : 0;
    const f1 = prec + rec ? (2 * prec * rec) / (prec + rec) : 0;
    return { tp, fn, fp, tn, prec, rec, f1 };
  }
  function renderPoints(th) {
    const svg = root.querySelector('svg');
    svg.querySelectorAll('.dv-sample-dot').forEach((n) => n.remove());
    let html = '';
    pos.forEach((s) => { const ok = s >= th; html += `<circle class="dv-sample-dot pos${ok ? ' hit' : ' miss'}" cx="${lineX(s)}" cy="${84 + (s * 37 % 13) - 6}" r="6"><title>正样本 score=${s.toFixed(2)} ${ok ? '判对' : '漏判(FN)'}</title></circle>`; });
    neg.forEach((s) => { const ok = s < th; html += `<circle class="dv-sample-dot neg${ok ? ' hit' : ' miss'}" cx="${lineX(s)}" cy="${158 + (s * 41 % 11) - 5}" r="6"><title>负样本 score=${s.toFixed(2)} ${ok ? '判对' : '误报(FP)'}</title></circle>`; });
    svg.insertAdjacentHTML('beforeend', html);
  }
  function update() {
    const th = Number(thInput.value);
    out.th.textContent = shorten(th);
    const r = calc(th);
    cells.tp.textContent = r.tp; cells.fn.textContent = r.fn; cells.fp.textContent = r.fp; cells.tn.textContent = r.tn;
    metrics.prec.textContent = `${Math.round(r.prec * 100)}%`;
    metrics.rec.textContent = `${Math.round(r.rec * 100)}%`;
    metrics.f1.textContent = `${Math.round(r.f1 * 100)}%`;
    const lx = lineX(th);
    const line = root.querySelector('[data-thresh-line]');
    line.setAttribute('x1', lx); line.setAttribute('x2', lx);
    const lab = root.querySelector('[data-thresh-label]');
    lab.setAttribute('x', lx); lab.textContent = `阈值 ${shorten(th)}`;
    renderPoints(th);
  }
  on(thInput, 'input', update);
  on(root.querySelector('[data-best]'), 'click', () => {
    let best = 0.5, bestF1 = -1;
    for (let t = 0.05; t <= 0.951; t += 0.01) {
      const r = calc(Math.round(t * 100) / 100);
      if (r.f1 > bestF1) { bestF1 = r.f1; best = Math.round(t * 100) / 100; }
    }
    thInput.value = String(best); update();
  });
  on(root.querySelector('[data-reset]'), 'click', () => { thInput.value = '0.5'; update(); });
  update();
  return cleanup;
}

const setups = {
  neuron: setupNeuron, backprop: setupBackprop, optimizer: setupOptimizer, cnn: setupCNN,
  attention: setupAttention, training: setupTraining, error: setupErrorLab, ...EXTRA_LAB_SETUPS,
};

export function mountDeepLearningViz(container, lessonIdx, labKey = null) {
  if (!container) return null;
  const group = labsForLesson(lessonIdx);
  const lab = group.find((l) => l.key === labKey) || group[0];
  const setup = lab && setups[lab.key];
  if (!setup) return null;
  container.innerHTML = '';
  container.classList.add('dv-mounted');
  let cleanup = () => {};
  try {
    cleanup = setup(container) || (() => {});
  } catch (e) {
    container.innerHTML = `<div class="dv-error-fallback">可视化加载失败：${String(e && e.message || e).replace(/[<>&]/g, '')}</div>`;
    return null;
  }
  let disposed = false;
  const once = () => { if (disposed) return; disposed = true; try { cleanup(); } catch { /* ignore */ } activeCleanups.delete(once); };
  activeCleanups.add(once);
  return { dispose: once };
}