/* seedrandom 3.0.5 浏览器 ESM 包装：返回独立 PRNG，不污染 Math.random */
const seedrandom = Math.seedrandom;

export function seededRandom(seed) {
  if (typeof seedrandom !== 'function') throw new Error('seedrandom 未加载');
  return seedrandom(seed);
}
