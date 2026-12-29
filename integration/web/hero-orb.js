/* 学习不通 StudyFlow · 课程中心主视觉 3D 神经网络星云雕塑
   - Three.js 本地 vendor，无外部网络依赖
   - 原 v0.8 通用知识星图已在 v0.14 被统一星盘（tutor-3d.js）取代，v0.18 删除旧死代码与拖拽控件，仅保留主页星球 */
import { seededRandom } from './rand.js';
import { attachBloom } from './sf-postfx.js';

let threePromise = null;
let glowTexCache = null;
const activeInstances = new Set();

function loadThree() {
  if (!threePromise) {
    threePromise = import('./vendor/three.module.min.js').catch((e) => { threePromise = null; throw e; });
  }
  return threePromise;
}

export function disposeHeroOrbs() {
  for (const inst of [...activeInstances]) {
    try { inst.dispose(); } catch { /* ignore */ }
  }
  activeInstances.clear();
}

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch { return false; }
}

function hashId(str) {
  let h = 7;
  for (const ch of String(str)) h = ((h * 31) + ch.charCodeAt(0)) >>> 0;
  return h;
}

function makeGlowTexture(THREE) {
  if (glowTexCache) return glowTexCache;
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 128;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.16, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.34, 'rgba(255,255,255,0.38)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.10)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  glowTexCache = tex;
  return tex;
}

function themePalette(THREE) {
  const light = !!(document.body && document.body.classList.contains('theme-observatory-light'));
  if (light) {
    return {
      light: true,
      blending: THREE.NormalBlending,
      ambientColor: 0xffffff, ambient: 1.35, keyColor: 0xffffff, key: 1.35, rimColor: 0x88b9c7, rim: 0.65,
      coreLightColor: 0x38b69a, coreLight: 0.95, exposure: 1.05,
      heroCore: 0x0d8871, heroCoreEmissive: 0x24a98d, heroCoreIntensity: 0.58, heroCoreRoughness: 0.3, heroCoreMetalness: 0.2,
      heroHalo: 0x2eaa90, heroHaloOpacity: 0.5,
      heroColA: 0x0f8d76, heroColB: 0xc17415, heroColC: 0x5c7fa6, heroEmissive: 0.52,
      heroLink: 0x2e8d80, heroLinkOpacity: 0.42, heroPulse: 0x926013, heroPulseOpacity: 0.85,
      heroRing: 0x3b9083, heroRingOpacity: 0.34,
      heroDust: 0x1a7b6b, heroDustOpacity: 0.55,
    };
  }
  return {
    light: false,
    blending: THREE.AdditiveBlending,
    ambientColor: 0x8bb8c8, ambient: 0.72, keyColor: 0xdffff5, key: 1.55, rimColor: 0x6d8fd8, rim: 0.85,
    coreLightColor: 0x4fe3b0, coreLight: 2.4, exposure: 1.18,
    heroCore: 0x4fe3b0, heroCoreEmissive: 0x5fffd0, heroCoreIntensity: 1.02, heroCoreRoughness: 0.24, heroCoreMetalness: 0.24,
    heroHalo: 0x7cffe0, heroHaloOpacity: 0.72,
    heroColA: 0x4fe3b0, heroColB: 0xf2b35c, heroColC: 0x8ea7d8, heroEmissive: 1.05,
    heroLink: 0x73d8c5, heroLinkOpacity: 0.36, heroPulse: 0xfff2cc, heroPulseOpacity: 0.75,
    heroRing: 0x8fe9d7, heroRingOpacity: 0.24,
    heroDust: 0xcffcf0, heroDustOpacity: 0.66,
  };
}

function createRenderer(THREE, canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.setClearColor(0x000000, 0);
  return renderer;
}

function disposeObject(THREE, root) {
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m.map && m.map !== glowTexCache) m.map.dispose();
        m.dispose();
      }
    }
  });
}

export async function mountHeroOrb(container, opts = {}) {
  if (!container || !container.isConnected || !webglAvailable()) {
    if (container) container.classList.add('orb-fallback-on');
    return { ok: false, dispose() {} };
  }
  let THREE;
  try { THREE = await loadThree(); } catch {
    container.classList.add('orb-fallback-on');
    return { ok: false, dispose() {} };
  }
  if (!container.isConnected || container.dataset.orbMounted === '1') return { ok: false, dispose() {} };
  container.dataset.orbMounted = '1';
  const canvas = document.createElement('canvas');
  canvas.className = 'hero-orb-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  container.appendChild(canvas);
  let renderer;
  try { renderer = createRenderer(THREE, canvas); }
  catch {
    canvas.remove(); container.dataset.orbMounted = ''; container.classList.add('orb-fallback-on');
    return { ok: false, dispose() {} };
  }
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 80);
  camera.position.set(0, 0.35, 7.6);
  camera.lookAt(0, 0, 0);
  const root = new THREE.Group();
  scene.add(root);
  const glowTex = makeGlowTexture(THREE);
  const P = themePalette(THREE);
  renderer.toneMappingExposure = P.exposure;
  scene.add(new THREE.AmbientLight(P.ambientColor, P.ambient));
  const dl = new THREE.DirectionalLight(P.keyColor, P.key); dl.position.set(4, 6, 8); scene.add(dl);
  const dl2 = new THREE.DirectionalLight(P.rimColor, P.rim); dl2.position.set(-6, -2, -3); scene.add(dl2);
  const coreLight = new THREE.PointLight(P.coreLightColor, P.coreLight, 16, 2); scene.add(coreLight);

  // central core
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.48, 32, 24),
    new THREE.MeshStandardMaterial({ color: P.heroCore, emissive: P.heroCoreEmissive, emissiveIntensity: P.heroCoreIntensity, roughness: P.heroCoreRoughness, metalness: P.heroCoreMetalness })
  );
  root.add(core);
  const coreHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: P.heroHalo, transparent: true, opacity: P.heroHaloOpacity, blending: P.blending, depthWrite: false }));
  coreHalo.scale.setScalar(3.7); root.add(coreHalo);

  // neural lattice nodes
  const count = 16;
  const colA = new THREE.Color(P.heroColA), colB = new THREE.Color(P.heroColB), colC = new THREE.Color(P.heroColC);
  const pts = [];
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const rad = Math.sqrt(Math.max(0, 1 - y * y));
    const th = i * 2.399963 + 0.4;
    const r = 2.0 + (i % 3) * 0.26;
    pts.push(new THREE.Vector3(Math.cos(th) * rad * r, y * 1.42, Math.sin(th) * rad * r * 0.8));
  }
  const nodeMeshes = [];
  pts.forEach((p, i) => {
    const col = i % 5 === 0 ? colB : i % 3 === 0 ? colC : colA;
    const radius = i % 4 === 0 ? 0.185 : 0.14;
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 22, 16),
      new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: P.heroEmissive, roughness: 0.3, metalness: 0.2 })
    );
    m.position.copy(p); root.add(m); nodeMeshes.push(m);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: col, transparent: true, opacity: P.light ? 0.5 : 0.75, blending: P.blending, depthWrite: false }));
    halo.scale.setScalar(radius * 7.2); m.add(halo);
  });
  // fibers: center to half nodes + nearest-neighbor links
  const linkMat = new THREE.MeshBasicMaterial({ color: P.heroLink, transparent: true, opacity: P.heroLinkOpacity, blending: P.blending, depthWrite: false });
  const rnd = seededRandom('studyflow-hero-orb');
  const linkCurves = [];
  for (let i = 0; i < count; i += 2) {
    const p = pts[i];
    const mid = p.clone().multiplyScalar(0.5); mid.y += 0.25 * (i % 2 ? 1 : -1);
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), mid, p);
    root.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 22, 0.0085, 5, false), linkMat));
  }
  for (let i = 0; i < count; i++) {
    const j = (i + 5) % count;
    const p = pts[i], q = pts[j];
    const mid = p.clone().add(q).multiplyScalar(0.5); mid.y += 0.2;
    const curve = new THREE.QuadraticBezierCurve3(p.clone(), mid, q.clone());
    root.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.0065, 4, false), linkMat));
    if (i % 3 === 0) linkCurves.push({ curve, t: (i * 0.13) % 1 });
  }
  const pulses = linkCurves.map(({ curve }) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: P.heroPulse, transparent: true, opacity: P.heroPulseOpacity, blending: P.blending, depthWrite: false }));
    sp.scale.setScalar(0.13); root.add(sp); return { sp, curve, t: rnd() };
  });
  // orbit rings
  [[2.65, 0.28], [3.25, -0.42]].forEach(([r, tilt]) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.007, 4, 140), new THREE.MeshBasicMaterial({ color: P.heroRing, transparent: true, opacity: P.heroRingOpacity, blending: P.blending, depthWrite: false }));
    ring.rotation.x = Math.PI / 2 + tilt; ring.rotation.z = tilt * 0.7; root.add(ring);
  });
  // dust
  const posArr = new Float32Array(160 * 3);
  for (let i = 0; i < 160; i++) {
    const a = rnd() * Math.PI * 2, u = rnd() * 2 - 1, rr = 3.2 + rnd() * 4.2;
    const sp = Math.sqrt(1 - u * u);
    posArr[i * 3] = Math.cos(a) * sp * rr; posArr[i * 3 + 1] = u * sp * rr * 0.7; posArr[i * 3 + 2] = Math.sin(a) * sp * rr;
  }
  const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  scene.add(new THREE.Points(dustGeo, new THREE.PointsMaterial({ size: 0.075, map: glowTex, color: P.heroDust, transparent: true, opacity: P.heroDustOpacity, blending: P.blending, depthWrite: false })));

  let width = 0, height = 0;
  let disposed = false, raf = 0, last = performance.now();
  let postfx = null, postfxPending = false;
  let px = 0, py = 0, tx = 0, ty = 0;
  function resize() {
    if (disposed) return;
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    if (w === width && h === height) return;
    width = w; height = h;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    if (postfx) postfx.resize(width, height);
    camera.aspect = width / height; camera.updateProjectionMatrix();
    const narrow = width / height < 1.1;
    root.scale.setScalar(narrow ? 0.82 : 1);
  }
  const onMove = (ev) => {
    const r = container.getBoundingClientRect();
    if (!r.width) return;
    tx = ((ev.clientX - r.left) / r.width - 0.5);
    ty = ((ev.clientY - r.top) / r.height - 0.5);
  };
  container.addEventListener('pointermove', onMove);
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(container);
  const onWinResize = () => resize();
  window.addEventListener('resize', onWinResize);
  resize();
  function attachPostFx() {
    if (postfx || postfxPending || disposed) return;
    postfxPending = true;
    attachBloom({ THREE, renderer, scene, camera, strength: 0.3, radius: 0.5, threshold: 0.6 }).then((ctrl) => {
      postfxPending = false;
      if (!ctrl) return;
      if (disposed || !container.isConnected) { ctrl.dispose(); return; }
      postfx = ctrl;
      postfx.resize(width, height);
    }).catch(() => { postfxPending = false; });
  }
  attachPostFx();

  function frame(now) {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    if (document.hidden) return;
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000 || 0.016)); last = Math.max(last, now);
    const t = now / 1000;
    if (!reducedMotion) root.rotation.y += dt * 0.13;
    px += (tx - px) * Math.min(1, dt * 3);
    py += (ty - py) * Math.min(1, dt * 3);
    root.rotation.x = py * 0.28;
    root.position.x = px * 0.25;
    core.scale.setScalar(1 + 0.05 * Math.sin(t * 1.8));
    coreHalo.material.opacity = (P.light ? 0.44 : 0.66) + 0.08 * Math.sin(t * 2.1);
    for (const p of pulses) {
      p.t = (p.t + dt * 0.14) % 1;
      p.sp.position.copy(p.curve.getPoint(p.t));
    }
    coreLight.intensity = 2.5 + 0.5 * Math.sin(t * 1.5);
    if (postfx) postfx.render(); else renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(frame);
  const ctrl = {
    ok: true,
    dispose() {
      if (disposed) return;
      disposed = true; cancelAnimationFrame(raf);
      ro && ro.disconnect(); window.removeEventListener('resize', onWinResize);
      container.removeEventListener('pointermove', onMove);
      disposeObject(THREE, scene);
      try { postfx?.dispose(); } catch { /* ignore */ }
      postfx = null;
      try { renderer.dispose(); renderer.forceContextLoss(); } catch { /* ignore */ }
      canvas.remove(); try { delete container.dataset.orbMounted; } catch { /* ignore */ }
      container.classList.remove('orb-fallback-on');
      activeInstances.delete(ctrl);
    },
  };
  activeInstances.add(ctrl);
  container.classList.add('orb-ready');
  return ctrl;
}