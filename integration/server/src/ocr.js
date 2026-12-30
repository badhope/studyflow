'use strict';
/** v1.2.0 图片 OCR（tesseract.js + 本地中英文训练数据，带并发锁与 15s 超时）。 */
const fs = require('fs'); const path = require('path'); const os = require('os');
let workerPromise = null;
function langDir() {
  const dir = path.join(os.tmpdir(), 'studyflow-ocr-lang');
  try {
    fs.mkdirSync(dir, { recursive: true });
    const pairs = [
      [require.resolve('@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz'), 'chi_sim.traineddata.gz'],
      [require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'), 'eng.traineddata.gz'],
    ];
    for (const [src, name] of pairs) {
      const dst = path.join(dir, name);
      if (!fs.existsSync(dst)) fs.copyFileSync(src, dst);
    }
    return dir;
  } catch { return null; }
}
async function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = require('tesseract.js');
      const dir = langDir();
      if (!dir) throw new Error('OCR 语言数据缺失');
      return createWorker('chi_sim+eng', 1, { langPath: dir, cacheMethod: 'none', gzip: true, logger: () => {}, errorHandler: () => {} });
    })().catch((e) => { workerPromise = null; throw e; });
  }
  return workerPromise;
}
async function recognizeImage(buffer) {
  if (!buffer || !buffer.length) return { ok: false, error: '图片为空' };
  if (buffer.length > 8 * 1024 * 1024) return { ok: false, error: '图片不能超过 8MB' };
  let timer;
  try {
    const w = await getWorker();
    const out = await Promise.race([
      w.recognize(buffer),
      new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('OCR 超时')), 15000); }),
    ]);
    clearTimeout(timer);
    const text = String(out?.data?.text || '').replace(/\n{3,}/g, '\n\n').trim();
    return { ok: true, text: text.slice(0, 4000), confidence: Math.round(Number(out?.data?.confidence || 0)) };
  } catch (e) {
    clearTimeout(timer);
    return { ok: false, error: String(e && e.message || e).slice(0, 180) };
  }
}
module.exports = { recognizeImage };
