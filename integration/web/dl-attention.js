/* 学习不通 StudyFlow · v0.22.0 / v0.23.0 / v0.25.0 注意力与 Transformer 全链路教学小模型
   - v0.22：参考 Transformer Explainer 的「Q/K/V → 缩放点积 → Softmax → 加权输出」可点击步骤
   - v0.23：补齐多头注意力、残差 + LayerNorm、FFN、下一词 logits 与 temperature / top-k / top-p 采样
   - 纯前端、零依赖的 4 维教学玩具向量：所有数值在浏览器里真实计算，不冒充 GPT-2 权重
   - 仅服务 dl-viz.js 的 2D 交互实验室；v0.25.0 起不再挂 3D 剧场，所有计算都在这份纯函数模块里完成 */

export const ATTENTION_TOKENS = ['小猫', '坐在', '垫子', '上', '打呼噜'];

// 每个 token 的 4 维教学嵌入（可理解为：主体性 / 位移动词 / 位置 / 状态修饰）
export const ATTENTION_EMBEDDINGS = [
  [0.95, 0.10, 0.05, 0.15], // 小猫
  [0.20, 0.55, 0.10, 0.75], // 坐在
  [0.10, 0.90, 0.15, 0.30], // 垫子
  [0.05, 0.35, 0.25, 0.80], // 上
  [0.65, 0.15, 0.85, 0.20], // 打呼噜
];

// 投影矩阵（教学用：乘一个统一的放大系数，让 4 维小向量的注意力分布更有区分度）
const PROJ_SCALE = 3.5;
export const ATTENTION_PROJ_SCALE = PROJ_SCALE;
export const WQ = [
  [0.9, 0.2, 0.1, 0.0],
  [-0.1, 0.7, 0.2, 0.1],
  [0.2, 0.1, 0.8, 0.2],
  [0.1, 0.3, 0.0, 0.7],
];
export const WK = [
  [0.8, 0.1, 0.2, 0.1],
  [0.2, 0.9, 0.0, 0.2],
  [-0.1, 0.1, 0.8, 0.3],
  [0.1, 0.2, 0.2, 0.8],
];
export const WV = [
  [0.7, 0.1, 0.1, 0.2],
  [0.1, 0.8, 0.2, 0.0],
  [0.2, 0.2, 0.2, 0.7],
  [0.0, 0.2, 0.2, 0.7],
];

export const ATTENTION_STEPS = [
  { key: 'input', label: '输入', short: 'Token 嵌入', formula: 'X = [x₁, x₂, …, xₙ]，每个 xᵢ ∈ R⁴', desc: '每个词先变成一个 4 维向量；真实模型里这来自嵌入表。' },
  { key: 'qkv', label: 'Q / K / V', short: '线性投影', formula: 'Q = XW_Q，K = XW_K，V = XW_V', desc: '查询 Q 去找相关的键 K，再把对应的值 V 加权汇总。' },
  { key: 'scores', label: '缩放点积', short: '打分 + 掩码', formula: 'sᵢⱼ = (qᵢ · kⱼ) / √d，d = 4', desc: '查询向量和每个键做点积，除以 √d 防止数值过大；因果掩码把未来位置设为 -∞。' },
  { key: 'softmax', label: 'Softmax', short: '归一化成权重', formula: 'αᵢⱼ = exp(sᵢⱼ) / Σₖ exp(sᵢₖ)', desc: '把一行打分变成总和为 1 的概率分布，权重越大表示越关注该词。' },
  { key: 'output', label: '加权输出', short: '汇总 Value', formula: 'contextᵢ = Σⱼ αᵢⱼ · vⱼ', desc: '用注意力权重对所有位置的值向量做加权求和，得到当前词的新表示。' },
];

function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function project(x, M) {
  const out = new Array(M[0].length).fill(0);
  for (let r = 0; r < x.length; r++) {
    for (let c = 0; c < out.length; c++) out[c] += x[r] * M[r][c];
  }
  return out.map((v) => v * PROJ_SCALE);
}

/** 计算某个 query 词的完整注意力前向结果（tokens 固定为 ATTENTION_TOKENS）。 */
export function attentionForward(queryIdx = 4, causal = false) {
  const qIdx = Math.max(0, Math.min(ATTENTION_TOKENS.length - 1, Number(queryIdx) || 0));
  const n = ATTENTION_EMBEDDINGS.length;
  const d = ATTENTION_EMBEDDINGS[0].length;
  const sqrtD = Math.sqrt(d);
  const Q = ATTENTION_EMBEDDINGS.map((x) => project(x, WQ));
  const K = ATTENTION_EMBEDDINGS.map((x) => project(x, WK));
  const V = ATTENTION_EMBEDDINGS.map((x) => project(x, WV));
  const q = Q[qIdx];
  const rawScores = K.map((k) => dot(q, k) / sqrtD);
  const maskedScores = rawScores.map((s, i) => ((causal && i > qIdx) ? -Infinity : s));
  let maxScore = -Infinity;
  for (const s of maskedScores) if (Number.isFinite(s) && s > maxScore) maxScore = s;
  if (!Number.isFinite(maxScore)) maxScore = 0;
  const exps = maskedScores.map((s) => (Number.isFinite(s) ? Math.exp(s - maxScore) : 0));
  const denom = exps.reduce((a, b) => a + b, 0) || 1;
  const weights = exps.map((e) => e / denom);
  const context = new Array(d).fill(0);
  for (let j = 0; j < n; j++) {
    for (let c = 0; c < d; c++) context[c] += weights[j] * V[j][c];
  }
  return {
    tokens: ATTENTION_TOKENS, queryIdx: qIdx, causal, d, sqrtD,
    embeddings: ATTENTION_EMBEDDINGS, Q, K, V,
    rawScores, maskedScores, weights, context, denom, maxScore, projScale: PROJ_SCALE,
  };
}

/** 只取某个 query 词的权重（3D 场景联动用）。 */
export function attentionWeights(queryIdx = 4, causal = false) {
  return attentionForward(queryIdx, causal).weights;
}


/* ==========================================================================
   v0.23.0：多头注意力 + 残差 / LayerNorm + FFN + 下一词概率采样
   —— 参考 Transformer Explainer 的 Attention/MLP/Linear+Softmax/Temperature 分层
   —— 仍是教学小模型（4 维向量 + 2 个头 + 5 个词），但每一步都在浏览器真实计算
   ========================================================================== */

export const ATTENTION_HEADS = [
  {
    id: 'h1', label: '头 1 · 句法与位置', color: '#0d9478',
    WQ, WK, WV,
  },
  {
    id: 'h2', label: '头 2 · 语义与状态', color: '#b56a1f',
    WQ: [
      [0.15, 0.75, 0.20, 0.05],
      [0.70, 0.10, 0.15, 0.25],
      [0.30, 0.25, 0.45, 0.40],
      [-0.10, 0.40, 0.55, 0.30],
    ],
    WK: [
      [0.55, 0.15, 0.25, 0.10],
      [0.10, 0.65, 0.20, 0.30],
      [0.25, 0.20, 0.60, 0.15],
      [0.20, 0.45, 0.15, 0.55],
    ],
    WV: [
      [0.55, 0.20, 0.15, 0.15],
      [0.15, 0.60, 0.20, 0.10],
      [0.20, 0.25, 0.55, 0.20],
      [0.10, 0.35, 0.25, 0.55],
    ],
  },
];

// 多头拼接后的输出投影（8 维 → 4 维）；数值保持温和，残差后由 LayerNorm 归一化
export const WO = [
  [0.45, 0.20, 0.15, 0.10],
  [0.15, 0.45, 0.10, 0.15],
  [0.10, 0.15, 0.45, 0.20],
  [0.20, 0.10, 0.15, 0.40],
  [0.15, 0.20, 0.10, 0.15],
  [0.05, 0.25, 0.15, 0.10],
  [0.20, 0.05, 0.30, 0.15],
  [0.10, 0.15, 0.10, 0.35],
];

// FFN：4 → 6（ReLU）→ 4，教学用的小型前馈网络
export const FFN_W1 = [
  [0.65, -0.20, 0.45, 0.15, 0.35, 0.10],
  [0.10, 0.55, 0.25, -0.15, 0.40, 0.30],
  [0.35, 0.15, 0.50, 0.45, 0.10, 0.25],
  [0.20, 0.40, 0.15, 0.35, 0.30, 0.45],
];
export const FFN_B1 = [0.05, 0.0, 0.1, 0.0, 0.05, 0.1];
export const FFN_W2 = [
  [0.50, 0.10, 0.35, 0.20],
  [0.15, 0.45, 0.10, 0.30],
  [0.30, 0.15, 0.40, 0.10],
  [0.20, 0.30, 0.15, 0.35],
  [0.15, 0.10, 0.25, 0.20],
  [0.25, 0.35, 0.10, 0.15],
];
export const FFN_B2 = [0.0, 0.05, 0.0, 0.05];

// 下一词输出头：把 4 维隐状态映射到 5 个候选 token 的 logits（教学用固定权重）
export const NEXT_TOKEN_LOGITS_BIAS = [0.25, 0.10, 0.15, 0.35, 1.0];
export const NEXT_TOKEN_OUT = [
  [0.40, 0.15, 0.20, 0.10, 0.35],
  [0.10, 0.45, 0.15, 0.95, 0.05],
  [0.30, 0.10, 0.45, 0.20, 0.30],
  [0.20, 0.35, 0.10, 0.45, 1.00],
];

export const TRANSFORMER_STEPS = [
  { key: 'embed', label: '嵌入', short: 'Token → 向量', formula: 'X ∈ R^{5×4}' },
  { key: 'mha', label: '多头注意力', short: '2 个头并行', formula: 'head₁ / head₂ → concat → W_O' },
  { key: 'addnorm1', label: '残差 + LayerNorm', short: 'x + MHA(x)', formula: 'x₁ = LN(x + MHA(x))' },
  { key: 'ffn', label: 'FFN', short: '4 → 6 → 4', formula: 'FFN(x₁) = ReLU(x₁W₁+b₁)W₂+b₂' },
  { key: 'addnorm2', label: '残差 + LayerNorm', short: 'x₁ + FFN(x₁)', formula: 'h = LN(x₁ + FFN(x₁))' },
  { key: 'next', label: '下一词概率', short: 'logits → 采样', formula: 'p = softmax(logits / T)' },
];

function addVec(a, b) { return a.map((v, i) => v + b[i]); }
function meanStd(v) {
  const mean = v.reduce((s, x) => s + x, 0) / (v.length || 1);
  const variance = v.reduce((s, x) => s + (x - mean) * (x - mean), 0) / (v.length || 1);
  return { mean, std: Math.sqrt(variance + 1e-6) };
}
export function layerNorm(v, gamma, beta) {
  const { mean, std } = meanStd(v);
  return v.map((x, i) => ((x - mean) / std) * (gamma ? gamma[i] : 1) + (beta ? beta[i] : 0));
}
function relu(v) { return v.map((x) => Math.max(0, x)); }
function linear(x, W, b) {
  const out = new Array(W[0].length).fill(0);
  for (let r = 0; r < x.length; r++) for (let c = 0; c < out.length; c++) out[c] += x[r] * W[r][c];
  if (b) for (let c = 0; c < out.length; c++) out[c] += b[c] || 0;
  return out;
}

function softmaxRow(scores, maskFuture = -1) {
  let max = -Infinity;
  for (let i = 0; i < scores.length; i++) {
    if (maskFuture >= 0 && i > maskFuture) continue;
    if (scores[i] > max) max = scores[i];
  }
  if (!Number.isFinite(max)) max = 0;
  const exps = scores.map((s, i) => ((maskFuture >= 0 && i > maskFuture) ? 0 : Math.exp(s - max)));
  const denom = exps.reduce((a, b) => a + b, 0) || 1;
  return { weights: exps.map((e) => e / denom), denom, max };
}

/** 多头注意力：对每个头独立算 Q/K/V → 缩放点积 → 因果掩码 → Softmax → 加权 Value，再拼接并投影。 */
export function multiHeadAttention(queryIdx = 2, causal = false) {
  const qIdx = Math.max(0, Math.min(ATTENTION_TOKENS.length - 1, Number(queryIdx) || 0));
  const n = ATTENTION_EMBEDDINGS.length;
  const d = ATTENTION_EMBEDDINGS[0].length;
  const sqrtD = Math.sqrt(d);
  const heads = ATTENTION_HEADS.map((spec) => {
    const Q = ATTENTION_EMBEDDINGS.map((x) => project(x, spec.WQ));
    const K = ATTENTION_EMBEDDINGS.map((x) => project(x, spec.WK));
    const V = ATTENTION_EMBEDDINGS.map((x) => project(x, spec.WV));
    const q = Q[qIdx];
    const rawScores = K.map((k) => dot(q, k) / sqrtD);
    const maskedScores = rawScores.map((s, i) => ((causal && i > qIdx) ? -Infinity : s));
    const { weights, denom, max } = softmaxRow(maskedScores);
    const context = new Array(d).fill(0);
    for (let j = 0; j < n; j++) for (let c = 0; c < d; c++) context[c] += weights[j] * V[j][c];
    return {
      id: spec.id, label: spec.label, color: spec.color, WQ: spec.WQ, WK: spec.WK, WV: spec.WV,
      Q, K, V, rawScores, maskedScores, weights, context, denom, maxScore: max,
    };
  });
  const concat = heads.flatMap((h) => h.context);
  const output = linear(concat, WO).map((v) => v * 0.35);
  return { queryIdx: qIdx, causal, heads, concat, output, d, sqrtD };
}

/** 全句注意力矩阵：每个 query 对 5 个 key 的权重（单头，用于矩阵热力图）。 */
export function attentionMatrix(causal = false) {
  const rows = ATTENTION_TOKENS.map((_, q) => attentionForward(q, causal).weights);
  return { tokens: ATTENTION_TOKENS, rows, causal };
}

/** 单个 Transformer block 的前向：多头注意力 → 残差 + LN → FFN → 残差 + LN；支持 1–3 层堆叠。 */
export function transformerForward(queryIdx = 2, causal = false, layers = 1) {
  const qIdx = Math.max(0, Math.min(ATTENTION_TOKENS.length - 1, Number(queryIdx) || 0));
  const layerCount = Math.max(1, Math.min(4, Math.round(Number(layers) || 1)));
  const embedding = ATTENTION_EMBEDDINGS[qIdx].slice();
  const mha = multiHeadAttention(qIdx, causal);
  // 教学小模型：每一层复用同一组词级注意力输出，逐层做残差 + LayerNorm + FFN；真实模型每层有自己的权重
  let x = embedding.slice();
  const layerTraces = [];
  let last = null;
  for (let li = 0; li < layerCount; li++) {
    const residual1 = addVec(x, mha.output);
    const norm1 = layerNorm(residual1);
    const hiddenPre = linear(norm1, FFN_W1, FFN_B1);
    const hidden = relu(hiddenPre);
    const ffnOut = linear(hidden, FFN_W2, FFN_B2).map((v) => v * 0.5);
    const residual2 = addVec(norm1, ffnOut);
    const norm2 = layerNorm(residual2);
    const logits = NEXT_TOKEN_OUT[0].map((_, c) => {
      let sum = NEXT_TOKEN_LOGITS_BIAS[c];
      for (let r = 0; r < norm2.length; r++) sum += norm2[r] * NEXT_TOKEN_OUT[r][c];
      return sum;
    });
    last = { residual1, norm1, ffnHiddenPre: hiddenPre, ffnHidden: hidden, ffnOut, residual2, norm2, logits };
    layerTraces.push({ layer: li + 1, input: x.slice(), ...last });
    x = norm2;
  }
  return {
    tokens: ATTENTION_TOKENS, queryIdx: qIdx, causal, embedding, embeddings: ATTENTION_EMBEDDINGS,
    layerCount, layers: layerTraces, mha,
    residual1: last.residual1, norm1: last.norm1, ffnHiddenPre: last.ffnHiddenPre, ffnHidden: last.ffnHidden,
    ffnOut: last.ffnOut, residual2: last.residual2, norm2: last.norm2, logits: last.logits,
  };
}

/**
 * 温度 / top-k / top-p 采样分布（真实计算）：
 * - temperature 缩放 logits 后再做数值稳定 Softmax；
 * - topK > 0 只保留分数最高的 K 个词；
 * - topP ∈ (0,1] 按概率从高到低保留累计质量刚达到 p 的最小集合。
 * 被过滤的词概率为 0，返回 filtered 标记，UI 可据此置灰。
 */
export function nextWordDistribution(logits, { temperature = 1, topK = 0, topP = 1 } = {}) {
  const t = Math.max(0.05, Math.min(4, Number(temperature) || 1));
  const k = Math.max(0, Math.min(logits.length, Math.round(Number(topK) || 0)));
  const p = Math.max(0.05, Math.min(1, Number(topP) || 1));
  const scaled = logits.map((v) => v / t);
  const base = softmaxRow(scaled);
  const order = base.weights.map((w, i) => ({ i, w })).sort((a, b) => b.w - a.w || a.i - b.i);
  const keep = new Set();
  if (!k && p >= 0.999) {
    for (const x of order) keep.add(x.i);
  } else {
    let cum = 0;
    for (let r = 0; r < order.length; r++) {
      if (k && r >= k) break;
      keep.add(order[r].i);
      cum += order[r].w;
      if (r + 1 >= order.length || (p < 0.999 && cum >= p)) break;
    }
  }
  // 过滤后按保留集合重新做一次温度 Softmax，保证概率和为 1
  const filteredLogits = scaled.map((v, i) => (keep.has(i) ? v : -Infinity));
  const { weights } = softmaxRow(filteredLogits.map((v) => (Number.isFinite(v) ? v : -1e9)));
  const finalWeights = weights.map((w, i) => (keep.has(i) ? w : 0));
  const denom = finalWeights.reduce((s, w) => s + w, 0) || 1;
  const probs = finalWeights.map((w) => w / denom);
  return {
    temperature: t, topK: k, topP: p, probs,
    baseProbs: base.weights,
    kept: [...keep].sort((a, b) => a - b),
    filtered: logits.map((_, i) => !keep.has(i)),
    order: order.map((x) => x.i),
  };
}


/** 从概率分布中采样一个 token（r ∈ [0,1)，默认 Math.random；测试可传固定值）。 */
export function sampleNextWord(probs, r = Math.random()) {
  const p = Array.isArray(probs) ? probs : [];
  let acc = 0;
  const u = Math.max(0, Math.min(0.999999999, Number(r) || 0));
  for (let i = 0; i < p.length; i++) {
    acc += Math.max(0, Number(p[i]) || 0);
    if (u < acc) return i;
  }
  return Math.max(0, p.length - 1);
}

/**
 * 自回归采样演示：从 startIdx 出发，重复「前向 → 温度/top-k/top-p 分布 → 采样 → 把采样词作为下一轮输入」。
 * 教学小模型：token 集合固定 5 个词，只用于展示自回归生成循环，不冒充真实 GPT 文本生成。
 */
export function autoregressiveSample(startIdx = 2, { steps = 3, causal = true, temperature = 1, topK = 0, topP = 1, layers = 1, random = Math.random } = {}) {
  let current = Math.max(0, Math.min(ATTENTION_TOKENS.length - 1, Number(startIdx) || 0));
  const sequence = [current];
  const history = [];
  for (let i = 0; i < Math.max(0, Math.min(8, Number(steps) || 0)); i++) {
    const f = transformerForward(current, causal, layers);
    const dist = nextWordDistribution(f.logits, { temperature, topK, topP });
    const next = sampleNextWord(dist.probs, typeof random === 'function' ? random() : Math.random());
    history.push({ step: i + 1, from: current, to: next, probs: dist.probs });
    sequence.push(next);
    current = next;
  }
  return { sequence, tokens: sequence.map((i) => ATTENTION_TOKENS[i]), history };
}
