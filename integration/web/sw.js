/* 学习不通 StudyFlow · PWA Service Worker（v1.3.0）
   仅缓存同源静态资源；/api/ 一律直连网络，不缓存登录态与学情数据。 */
const CACHE = 'studyflow-v1.3.0-1';
const PRECACHE = [
  '/index.html', '/app.css', '/v12.css', '/app.js', '/v12.js', '/utils.js', '/ai-render.js', '/rand.js', '/builtin-courses.js', '/dl-viz.js', '/dl-extra-labs.js', '/glossary.js', '/dl-attention.js',
  '/tutor-3d.js', '/tutor-3d-models.js', '/dl-toolbox.js', '/arch-estimator.js', '/ml-labs.js', '/dl-cnn.js', '/charts.js', '/notebook-lab.js', '/notebook-format.js', '/classroom-extras.js', '/manifest.webmanifest',
  '/vendor/marked.umd.js', '/vendor/purify.min.js', '/vendor/dayjs.min.js', '/vendor/flv.min.js',
  '/vendor/dayjs.utc.js', '/vendor/hls.min.js', '/vendor/three.module.min.js',
  '/vendor/three-orbit-controls.js', '/vendor/seedrandom.min.js', '/vendor/escape-html.esm.js',
  '/vendor/tf.min.js', '/vendor/highlight.min.js', '/vendor/echarts.min.js', '/vendor/codemirror.bundle.js',
  '/vendor/katex/katex.min.js', '/vendor/katex/katex.min.css',
  '/vendor/katex/fonts/KaTeX_AMS-Regular.woff2',
  '/vendor/katex/fonts/KaTeX_Caligraphic-Bold.woff2',
  '/vendor/katex/fonts/KaTeX_Caligraphic-Regular.woff2',
  '/vendor/katex/fonts/KaTeX_Fraktur-Bold.woff2',
  '/vendor/katex/fonts/KaTeX_Fraktur-Regular.woff2',
  '/vendor/katex/fonts/KaTeX_Main-Bold.woff2',
  '/vendor/katex/fonts/KaTeX_Main-BoldItalic.woff2',
  '/vendor/katex/fonts/KaTeX_Main-Italic.woff2',
  '/vendor/katex/fonts/KaTeX_Main-Regular.woff2',
  '/vendor/katex/fonts/KaTeX_Math-BoldItalic.woff2',
  '/vendor/katex/fonts/KaTeX_Math-Italic.woff2',
  '/vendor/katex/fonts/KaTeX_SansSerif-Bold.woff2',
  '/vendor/katex/fonts/KaTeX_SansSerif-Italic.woff2',
  '/vendor/katex/fonts/KaTeX_SansSerif-Regular.woff2',
  '/vendor/katex/fonts/KaTeX_Script-Regular.woff2',
  '/vendor/katex/fonts/KaTeX_Size1-Regular.woff2',
  '/vendor/katex/fonts/KaTeX_Size2-Regular.woff2',
  '/vendor/katex/fonts/KaTeX_Size3-Regular.woff2',
  '/vendor/katex/fonts/KaTeX_Size4-Regular.woff2',
  '/vendor/katex/fonts/KaTeX_Typewriter-Regular.woff2',
  '/sf-postfx.js', '/vendor/three-addons/LICENSE',
  '/vendor/three-addons/postprocessing/EffectComposer.js', '/vendor/three-addons/postprocessing/RenderPass.js',
  '/vendor/three-addons/postprocessing/ShaderPass.js', '/vendor/three-addons/postprocessing/UnrealBloomPass.js',
  '/vendor/three-addons/postprocessing/MaskPass.js', '/vendor/three-addons/postprocessing/Pass.js',
  '/vendor/three-addons/postprocessing/OutputPass.js',
  '/vendor/three-addons/shaders/CopyShader.js', '/vendor/three-addons/shaders/LuminosityHighPassShader.js',
  '/vendor/three-addons/shaders/OutputShader.js',
  '/assets/nebula-bg.webp', '/assets/nebula-light.webp',
  '/icons/icon-192.png', '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: '学习不通', body: event.data ? String(event.data.text()).slice(0, 180) : '' }; }
  const title = data.title || '学习不通';
  const url = data.url || '#/';
  const options = {
    body: data.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: data.tag || 'sf-notify',
    renotify: true,
    data: { url },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = event.notification.data && event.notification.data.url ? event.notification.data.url : '#/';
  const targetUrl = new URL(target, self.location.origin).href;
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      if (c.url && new URL(c.url).origin === self.location.origin && 'focus' in c) {
        if ('navigate' in c) { return c.navigate(targetUrl).then(() => c.focus()).catch(() => c.focus()); }
        return c.focus();
      }
    }
    return clients.openWindow(targetUrl);
  }));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/download/')) return;
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then((res) => {
        if (res && res.ok) caches.open(CACHE).then((c) => c.put('/index.html', res.clone())).catch(() => {});
        return res;
      }).catch(() => caches.match('/index.html').then((r) => r || caches.match('/')))
    );
    return;
  }
  event.respondWith(
    fetch(req).then((res) => {
      if (res && res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone())).catch(() => {});
      return res;
    }).catch(() => caches.match(req))
  );
});
