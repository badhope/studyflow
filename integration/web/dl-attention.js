/* 学习不通 StudyFlow · v0.22.0 注意力分步实验室的确定性小模型
   - 参考 Transformer Explainer 的「Q/K/V → 缩放点积 → Softmax → 加权输出」可点击步骤
   - 纯前端、零依赖的 4 维教学玩具向量：所有数值在浏览器里真实计算，不冒充 GPT-2 权重
   - dl-viz.js（2D 注意力实验室）与 dl-scenes.js（3D 注意力光束）共用同一份 tokens 与权重，保证联动一致 */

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
