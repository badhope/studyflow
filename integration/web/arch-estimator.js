/* 学习不通 StudyFlow · 网络层配置器与显存预算（v1.1.0，A5）
   - 纯前端纯函数：给定输入形状与层配置，逐层推导输出形状、参数量、FLOPs 与训练显存估算
   - 支持 Conv2d / Linear / MultiheadAttention 增删与排序；所有结果都可手算复核
   - 估算口径与深度学习工具箱「层形状」「显存估算器」一致：
     参数量 = 可训练参数个数；FLOPs 按乘加≈2 计；训练状态字节 = 权重 + 梯度 + (AMP 主权重) + 优化器状态；
     激活字节 = 各层输出激活元素（注意力额外含 heads×T×T 分数矩阵）× batch × 精度字节。 */

export const ARCH_LIMITS = Object.freeze({
  layersMax: 12,
  batchMax: 1024,
  dimMax: 32768,
  channelsMax: 4096,
  kernelMax: 31,
  headsMax: 64,
});

const clampInt = (v, lo, hi, fallback) => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
};

export const DEFAULT_ARCH_CONFIG = Object.freeze({
  input: { kind: 'image', batch: 8, channels: 3, height: 224, width: 224, seqLen: 128, hidden: 512, features: 512 },
  precision: 'fp32',
  optimizer: 'adamw',
  reservePct: 20,
  layers: [
    { type: 'conv', outChannels: 64, kernel: 3, stride: 1, padding: 1, groups: 1, bias: true },
    { type: 'conv', outChannels: 64, kernel: 3, stride: 2, padding: 1, groups: 1, bias: true },
    { type: 'linear', outFeatures: 128, bias: true },
    { type: 'linear', outFeatures: 10, bias: true },
  ],
});

export function cloneArchConfig(cfg = DEFAULT_ARCH_CONFIG) {
  return JSON.parse(JSON.stringify({
    input: { ...DEFAULT_ARCH_CONFIG.input, ...(cfg.input || {}) },
    precision: cfg.precision || 'fp32',
    optimizer: cfg.optimizer || 'adamw',
    reservePct: cfg.reservePct == null ? 20 : Number(cfg.reservePct),
    layers: Array.isArray(cfg.layers) ? cfg.layers.map((l) => ({ ...l })) : DEFAULT_ARCH_CONFIG.layers.map((l) => ({ ...l })),
  }));
}

export function buildInputShape(input = {}) {
  const kind = ['image', 'sequence', 'vector'].includes(input.kind) ? input.kind : 'image';
  const B = clampInt(input.batch, 1, ARCH_LIMITS.batchMax, 8);
  if (kind === 'sequence') return { kind, B, T: clampInt(input.seqLen, 1, ARCH_LIMITS.dimMax, 128), D: clampInt(input.hidden, 1, ARCH_LIMITS.dimMax, 512) };
  if (kind === 'vector') return { kind, B, F: clampInt(input.features, 1, ARCH_LIMITS.dimMax, 512) };
  return {
    kind, B,
    C: clampInt(input.channels, 1, ARCH_LIMITS.channelsMax, 3),
    H: clampInt(input.height, 1, ARCH_LIMITS.dimMax, 224),
    W: clampInt(input.width, 1, ARCH_LIMITS.dimMax, 224),
  };
}

export function shapeLabel(shape) {
  if (!shape) return '—';
  if (shape.kind === 'image') return `[${shape.B}, ${shape.C}, ${shape.H}, ${shape.W}]`;
  if (shape.kind === 'sequence') return `[${shape.B}, ${shape.T}, ${shape.D}]`;
  if (shape.kind === 'vector') return `[${shape.B}, ${shape.F}]`;
  return '—';
}

/** 单层估算：返回 { ok, type, label, outShape, params, flopsPerSample, activationElements, formula, hOut?, wOut?, warning? } */
export function estimateLayer(layer = {}, inputShape) {
  if (!inputShape) return { ok: false, type: layer.type || 'unknown', label: '未知层', params: 0, flopsPerSample: 0, activationElements: 0, formula: '', error: '没有可用的输入形状' };
  const type = layer.type;
  if (type === 'conv') {
    if (inputShape.kind !== 'image') return { ok: false, type, label: 'Conv2d 卷积', outShape: null, params: 0, flopsPerSample: 0, activationElements: 0, formula: '', error: '卷积层需要图像输入形状 [B, C, H, W]；当前输入是 ' + shapeLabel(inputShape) };
    const outC = clampInt(layer.outChannels, 1, ARCH_LIMITS.channelsMax, 64);
    const K = clampInt(layer.kernel, 1, ARCH_LIMITS.kernelMax, 3);
    const S = clampInt(layer.stride, 1, 64, 1);
    const P = clampInt(layer.padding, 0, 64, 1);
    const G = clampInt(layer.groups, 1, 512, 1);
    const bias = layer.bias !== false;
    if (inputShape.C % G !== 0 || outC % G !== 0) return { ok: false, type, label: 'Conv2d 卷积', outShape: null, params: 0, flopsPerSample: 0, activationElements: 0, formula: '', error: `groups=${G} 必须同时整除输入通道 ${inputShape.C} 与输出通道 ${outC}` };
    const hOut = Math.floor((inputShape.H + 2 * P - K) / S) + 1;
    const wOut = Math.floor((inputShape.W + 2 * P - K) / S) + 1;
    if (hOut < 1 || wOut < 1) return { ok: false, type, label: 'Conv2d 卷积', outShape: null, params: 0, flopsPerSample: 0, activationElements: 0, formula: '', error: `输出尺寸 ${hOut}×${wOut} 小于 1：请减小卷积核或增加 padding` };
    const core = outC * (inputShape.C / G) * K * K;
    const params = core + (bias ? outC : 0);
    const flopsPerSample = 2 * core * hOut * wOut;
    const outShape = { kind: 'image', B: inputShape.B, C: outC, H: hOut, W: wOut };
    return {
      ok: true, type, label: 'Conv2d 卷积', outShape, params, flopsPerSample,
      activationElements: outC * hOut * wOut, hOut, wOut,
      formula: `H_out=⌊(${inputShape.H}+2×${P}−${K})/${S}⌋+1=${hOut}；params=${outC}×(${inputShape.C}/${G})×${K}²+${bias ? outC : 0}=${params}；FLOPs/样本≈2×${core}×${hOut}×${wOut}=${flopsPerSample}`,
    };
  }
  if (type === 'linear') {
    const outF = clampInt(layer.outFeatures, 1, ARCH_LIMITS.dimMax, 128);
    const bias = layer.bias !== false;
    let inF = 0;
    let outShape = null;
    let activationElements = outF;
    if (inputShape.kind === 'image') {
      inF = inputShape.C * inputShape.H * inputShape.W;
      outShape = { kind: 'vector', B: inputShape.B, F: outF };
    } else if (inputShape.kind === 'sequence') {
      inF = inputShape.D;
      outShape = { kind: 'sequence', B: inputShape.B, T: inputShape.T, D: outF };
      activationElements = inputShape.T * outF;
    } else {
      inF = inputShape.F;
      outShape = { kind: 'vector', B: inputShape.B, F: outF };
    }
    const params = inF * outF + (bias ? outF : 0);
    const flopsPerSample = 2 * inF * outF;
    return {
      ok: true, type, label: 'Linear 全连接', outShape, params, flopsPerSample, activationElements,
      formula: `in_features=${inF}，out_features=${outF}；params=${inF}×${outF}+${bias ? outF : 0}=${params}；FLOPs/样本≈2×${inF}×${outF}=${flopsPerSample}${inputShape.kind === 'image' ? '；图像输入会先展平为向量' : ''}`,
    };
  }
  if (type === 'attention') {
    if (inputShape.kind !== 'sequence') return { ok: false, type, label: 'MultiheadAttention', outShape: null, params: 0, flopsPerSample: 0, activationElements: 0, formula: '', error: '注意力层需要序列输入形状 [B, T, D]；当前输入是 ' + shapeLabel(inputShape) };
    const { B, T, D } = inputShape;
    const heads = clampInt(layer.numHeads, 1, ARCH_LIMITS.headsMax, 8);
    const bias = layer.bias !== false;
    if (D % heads !== 0) return { ok: false, type, label: 'MultiheadAttention', outShape: null, params: 0, flopsPerSample: 0, activationElements: 0, formula: '', error: `embed_dim=${D} 不能被 num_heads=${heads} 整除` };
    const params = 4 * (D * D + (bias ? D : 0));
    const flopsPerSample = 2 * (4 * T * D * D + 2 * T * T * D);
    const activationElements = T * D + heads * T * T;
    return {
      ok: true, type, label: 'MultiheadAttention', outShape: { ...inputShape }, params, flopsPerSample, activationElements,
      formula: `4 个投影 params=4×(${D}²+${bias ? D : 0})=${params}；FLOPs/样本≈2×(4×${T}×${D}²+2×${T}²×${D})=${flopsPerSample}；激活=${T}×${D}+${heads}×${T}²=${activationElements}`,
    };
  }
  return { ok: false, type, label: String(type || '未知层'), outShape: null, params: 0, flopsPerSample: 0, activationElements: 0, formula: '', error: `不支持的层类型：${type}` };
}

export function estimateArchitecture(configInput = {}) {
  const cfg = cloneArchConfig(configInput);
  const inputShape = buildInputShape(cfg.input);
  const dtypeBytes = cfg.precision === 'amp' ? 2 : 4;
  const layersOut = [];
  const warnings = [];
  const errors = [];
  let shape = inputShape;
  let totalParams = 0;
  let totalFlops = 0;
  let totalActElements = 0;
  const layers = cfg.layers.slice(0, ARCH_LIMITS.layersMax);
  if (cfg.layers.length > ARCH_LIMITS.layersMax) warnings.push(`层数已截断为最多 ${ARCH_LIMITS.layersMax} 层`);
  layers.forEach((layer, index) => {
    const r = estimateLayer(layer, shape);
    if (!r.ok || !r.outShape) {
      const msg = r.error || '配置不合法';
      errors.push(`第 ${index + 1} 层（${r.label}）：${msg}`);
      layersOut.push({ index, input: shape, inputLabel: shapeLabel(shape), layer: { ...layer }, ...r, outShapeLabel: '—' });
      shape = null;
      return;
    }
    totalParams += r.params;
    totalFlops += r.flopsPerSample;
    totalActElements += r.activationElements;
    layersOut.push({ index, input: shape, inputLabel: shapeLabel(shape), layer: { ...layer }, ...r, outShapeLabel: shapeLabel(r.outShape) });
    shape = r.outShape;
    if (r.type === 'conv' && r.outShape && r.outShape.H * r.outShape.W > 224 * 224 * 4) warnings.push(`第 ${index + 1} 层特征图 ${r.outShape.H}×${r.outShape.W} 很大，激活显存会迅速膨胀`);
    if (r.type === 'attention') {
      const scoreBytes = inputShape.B * (Number(layer.numHeads) || 8) * inputShape.T * inputShape.T * dtypeBytes;
      if (scoreBytes > 512 * 1024 * 1024) warnings.push(`第 ${index + 1} 层注意力分数矩阵约 ${(scoreBytes / 1024 ** 3).toFixed(2)} GB（B×heads×T²×${dtypeBytes}B），长序列容易爆显存`);
    }
  });
  const batch = inputShape.B;
  const weightBytes = totalParams * dtypeBytes;
  const gradBytes = totalParams * dtypeBytes;
  const masterBytes = cfg.precision === 'amp' ? totalParams * 4 : 0;
  const optimizerBytes = totalParams * (cfg.optimizer === 'sgd' ? 4 : 8);
  const stateBytes = weightBytes + gradBytes + masterBytes + optimizerBytes;
  const activationBytes = totalActElements * batch * dtypeBytes;
  const activationOverhead = 0;
  const reservePct = Math.max(0, Math.min(100, Number(cfg.reservePct) || 0));
  const reserveBytes = (stateBytes + activationBytes) * (reservePct / 100);
  const totalBytes = stateBytes + activationBytes + reserveBytes;
  const totalGB = totalBytes / 1024 ** 3;
  const caps = [8, 12, 16, 24, 40, 48, 80];
  const recommendedGb = errors.length ? null : (caps.find((c) => c >= totalGB) || null);
  if (errors.length === 0) {
    if (!recommendedGb) warnings.push(`预计需要 ${totalGB.toFixed(1)} GB，超过 80 GB 常见单卡显存：考虑模型并行、分片优化器或减小 batch / 序列长度`);
    if (totalParams > 200e6) warnings.push(`参数量 ${(totalParams / 1e6).toFixed(1)} M 偏大：检查是否真的需要这么宽的全连接层`);
    if (activationBytes > stateBytes && activationBytes > 0) warnings.push(`激活缓存 ${(activationBytes / 1024 ** 3).toFixed(2)} GB 超过参数状态 ${(stateBytes / 1024 ** 3).toFixed(2)} GB：优先减小 batch / 序列长度 / 输入分辨率，或使用梯度检查点`);
  }
  const breakdown = [
    { key: 'weight', label: '模型权重', bytes: weightBytes },
    { key: 'grad', label: '梯度', bytes: gradBytes },
    { key: 'master', label: 'FP32 主权重', bytes: masterBytes },
    { key: 'optimizer', label: cfg.optimizer === 'sgd' ? 'SGD 动量' : 'AdamW 状态 (m+v)', bytes: optimizerBytes },
    { key: 'activation', label: '激活缓存', bytes: activationBytes },
    { key: 'reserve', label: `显存余量 ${reservePct}%`, bytes: reserveBytes },
  ].filter((x) => x.bytes > 0);
  const contributions = breakdown.map((x) => ({ ...x, ratio: totalBytes > 0 ? x.bytes / totalBytes : 0 })).sort((a, b) => b.bytes - a.bytes);
  const suggestions = [];
  if (errors.length === 0) {
    const top = contributions[0];
    if (top && top.key === 'activation') suggestions.push('激活缓存占比最高：先减小 batch、序列长度或输入分辨率；在 Transformer / CNN 中可开启梯度检查点（gradient checkpointing）。');
    if (totalBytes > 0 && (weightBytes + gradBytes + masterBytes + optimizerBytes) / totalBytes >= 0.5) {
      suggestions.push('参数状态占比最高：尝试 AMP 混合精度、8-bit Adam、冻结骨干层，或把优化器分片到多卡（ZeRO / FSDP）。');
    }
    if (cfg.precision !== 'amp') suggestions.push('打开 AMP 混合精度：权重/梯度/激活按 2 字节存储，通常可省下约 30%–45% 显存（是否加速取决于 GPU）。');
    if (cfg.optimizer === 'adamw') suggestions.push('AdamW 每个参数要保存 m 和 v 两个状态（8 字节）；换成 SGD + Momentum 可少花约 4 字节/参数，但收敛特性会变化。');
    if (cfg.layers.some((l) => l.type === 'conv') && !cfg.layers.some((l) => l.type === 'conv' && Number(l.stride) > 1)) suggestions.push('前几层卷积没有下采样：加 stride=2 或池化能快速减小后续卷积与全连接层的激活和计算量。');
  }
  return {
    ok: errors.length === 0,
    config: cfg,
    inputShape,
    outShape: shape,
    layers: layersOut,
    errors,
    warnings,
    params: totalParams,
    flopsPerSample: totalFlops,
    flopsPerBatch: totalFlops * batch,
    activationElementsPerSample: totalActElements,
    activationBytes,
    weightBytes,
    inferBytes: weightBytes,
    stateBytes,
    reserveBytes,
    totalBytes,
    totalGB,
    breakdown,
    contributions,
    fitCandidates: caps.map((gb) => ({ gb, fits: errors.length === 0 && totalGB <= gb })),
    recommendedGb,
    suggestions,
  };
}

export function addArchLayer(layers, type) {
  const list = Array.isArray(layers) ? layers.slice() : [];
  if (list.length >= ARCH_LIMITS.layersMax) return { ok: false, reason: `最多 ${ARCH_LIMITS.layersMax} 层`, layers: list };
  let layer = null;
  if (type === 'conv') layer = { type: 'conv', outChannels: 64, kernel: 3, stride: 1, padding: 1, groups: 1, bias: true };
  else if (type === 'linear') layer = { type: 'linear', outFeatures: 128, bias: true };
  else if (type === 'attention') layer = { type: 'attention', numHeads: 8, bias: true };
  if (!layer) return { ok: false, reason: '不支持的层类型', layers: list };
  return { ok: true, layers: [...list, layer] };
}

export function moveArchLayer(layers, index, dir) {
  const list = Array.isArray(layers) ? layers.slice() : [];
  const to = index + dir;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return list;
  [list[index], list[to]] = [list[to], list[index]];
  return list;
}

export function removeArchLayer(layers, index) {
  return (Array.isArray(layers) ? layers : []).filter((_, i) => i !== index);
}
