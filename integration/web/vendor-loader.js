/* 学习不通 · 重型第三方库按需加载（v1.4.0）
   首屏不再同步加载 TensorFlow.js / ECharts / CodeMirror / hls.js / flv.js，只在对应页面首次用到时注入一次。 */
const LIBRARIES = {
  tf: { src: '/vendor/tf.min.js', ready: () => typeof window.tf !== 'undefined' },
  echarts: { src: '/vendor/echarts.min.js', ready: () => typeof window.echarts !== 'undefined' },
  codemirror: { src: '/vendor/codemirror.bundle.js', ready: () => !!window.StudyFlowCodeEditor },
  hls: { src: '/vendor/hls.min.js', ready: () => typeof window.Hls !== 'undefined' },
  flv: { src: '/vendor/flv.min.js', ready: () => typeof window.flvjs !== 'undefined' },
};
const pending = new Map();

export function ensureVendor(name) {
  const cfg = LIBRARIES[name];
  if (!cfg) return Promise.reject(new Error(`未知前端资源：${name}`));
  if (cfg.ready()) return Promise.resolve();
  if (pending.has(name)) return pending.get(name);
  const promise = new Promise((resolve, reject) => {
    let script = document.querySelector(`script[data-sf-vendor="${name}"]`);
    let settled = false;
    const finish = (ok, err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (ok && cfg.ready()) return resolve();
      pending.delete(name);
      if (script && script.parentNode) script.parentNode.removeChild(script);
      reject(err || new Error(`前端资源加载失败：${name}`));
    };
    const timer = setTimeout(() => finish(false, new Error(`前端资源加载超时：${name}`)), 30000);
    if (!script) {
      script = document.createElement('script');
      script.src = cfg.src;
      script.async = true;
      script.dataset.sfVendor = name;
      document.head.appendChild(script);
    }
    script.addEventListener('load', () => finish(true), { once: true });
    script.addEventListener('error', () => finish(false, new Error(`前端资源加载失败：${name}`)), { once: true });
  });
  pending.set(name, promise);
  return promise;
}
