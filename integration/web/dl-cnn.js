/* StudyFlow 深度学习第 4 课 · TinyCNN 完整前向（纯函数，可在 Node 与浏览器复用）
 * 结构：输入 7×7 → 双卷积核 3×3（竖边缘 / 横边缘，补零同尺寸）→ ReLU → 2×2 最大池化（3×3）→ 展平 18 维 → 全连接 4 类 → Softmax。
 * 这是教学用小网络：权重固定、可手算、不是训练出来的大模型。 */

export const TINY_CLASSES = ['竖边缘', '横边缘', '方块', '空白'];

export const TINY_KERNELS = {
  vedge: [[-1, 0, 1], [-1, 0, 1], [-1, 0, 1]],
  hedge: [[-1, -1, -1], [0, 0, 0], [1, 1, 1]],
};

export function conv2d(input, kernel, { pad = 1, stride = 1 } = {}) {
  const h = input.length;
  const w = input[0].length;
  const kh = kernel.length;
  const kw = kernel[0].length;
  const outH = Math.floor((h + pad * 2 - kh) / stride) + 1;
  const outW = Math.floor((w + pad * 2 - kw) / stride) + 1;
  const out = [];
  for (let or = 0; or < outH; or++) {
    const row = [];
    for (let oc = 0; oc < outW; oc++) {
      let sum = 0;
      for (let kr = 0; kr < kh; kr++) {
        for (let kc = 0; kc < kw; kc++) {
          const ir = or * stride + kr - pad;
          const ic = oc * stride + kc - pad;
          if (ir >= 0 && ir < h && ic >= 0 && ic < w) sum += input[ir][ic] * kernel[kr][kc];
        }
      }
      row.push(sum);
    }
    out.push(row);
  }
  return out;
}

export function reluMatrix(m) {
  return m.map((row) => row.map((v) => Math.max(0, v)));
}

export function maxPool2d(m, size = 2, stride = size) {
  const h = m.length;
  const w = m[0].length;
  const outH = Math.floor((h - size) / stride) + 1;
  const outW = Math.floor((w - size) / stride) + 1;
  const out = [];
  for (let r = 0; r < outH; r++) {
    const row = [];
    for (let c = 0; c < outW; c++) {
      let mx = -Infinity;
      for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) mx = Math.max(mx, m[r * stride + i][c * stride + j]);
      row.push(mx);
    }
    out.push(row);
  }
  return out;
}

export function softmax(logits) {
  const mx = Math.max(...logits);
  const exps = logits.map((v) => Math.exp(v - mx));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => e / sum);
}

// 18 维展平 → 4 类全连接权重：前 9 维来自竖边缘通道（3×3），后 9 维来自横边缘通道（3×3）
const DENSE_W = Array.from({ length: 18 }, (_, i) => {
  const isV = i < 9;
  const cell = i % 9;
  const center = cell === 4;
  const cross = cell === 1 || cell === 3 || cell === 5 || cell === 7;
  const w = [0, 0, 0, 0];
  if (isV) { w[0] = 0.62; w[1] = -0.2; w[3] = -0.42; } else { w[1] = 0.62; w[0] = -0.2; w[3] = -0.42; }
  if (center) { w[2] = 1.05; w[3] = 0.25; }
  else if (cross) { w[2] = 0.28; }
  return w;
});
const DENSE_B = [-1.35, -1.35, -2.55, 3.1];

/** 完整前向：返回每层特征图、展平向量、logits 与 4 类概率。 */
export function tinyCnnForward(grid) {
  const convV = conv2d(grid, TINY_KERNELS.vedge, { pad: 1 });
  const convH = conv2d(grid, TINY_KERNELS.hedge, { pad: 1 });
  const reluV = reluMatrix(convV);
  const reluH = reluMatrix(convH);
  const poolV = maxPool2d(reluV, 2, 2);
  const poolH = maxPool2d(reluH, 2, 2);
  const flat = [...poolV.flat(), ...poolH.flat()];
  const logits = DENSE_B.map((b, c) => flat.reduce((s, v, i) => s + v * DENSE_W[i][c], b));
  const probs = softmax(logits);
  let pred = 0;
  for (let i = 1; i < probs.length; i++) if (probs[i] > probs[pred]) pred = i;
  return { convV, convH, reluV, reluH, poolV, poolH, flat, logits, probs, pred, label: TINY_CLASSES[pred] };
}
