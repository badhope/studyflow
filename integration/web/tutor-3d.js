/* 学习不通 StudyFlow · v0.12.0 AI 学习导师 3D 知识星盘
   - 本地 Three.js r160（vendor/three.module.min.js），无外部网络依赖
   - 读取真实知识图谱节点 / 先修边 / 掌握三态；3D 螺旋晶体星盘、环境反射、发光弧线、
     轨道环、星尘粒子、真实 Raycaster 点击、拖动旋转、滚轮 / 双指缩放、焦点标签与 HTML 兜底 */
import { seededRandom } from './rand.js';
import { attachBloom } from './sf-postfx.js';

import escapeHtml from './vendor/escape-html.esm.js';
import { buildNodeArchetype, CHAPTER_COLORS, CHAPTER_NAMES } from './tutor-3d-models.js';

const STATUS_LABEL = { mastered: '已掌握', learning: '学习中', todo: '未开始' };
const STATUS_COLOR = { mastered: 0x0d9478, learning: 0xdb8312, todo: 0x607fa6 };
const STATUS_EDGE = { mastered: 0x2f8d7f, learning: 0x7a6a52, todo: 0x6e849b };

let threePromise = null;
let orbitControlsPromise = null;
let glowTexCache = null;
const activeInstances = new Set();

function loadThree() {
  if (!threePromise) {
    threePromise = import('./vendor/three.module.min.js').catch((e) => { threePromise = null; throw e; });
  }
  return threePromise;
}

function loadOrbitControls() {
  if (!orbitControlsPromise) {
    orbitControlsPromise = import('./vendor/three-orbit-controls.js')
      .then((m) => m.OrbitControls)
      .catch((e) => { orbitControlsPromise = null; throw e; });
  }
  return orbitControlsPromise;
}

export function disposeTutor3d() {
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

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

function makeGlowTexture(THREE) {
  if (glowTexCache) return glowTexCache;
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 128;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.16, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.36, 'rgba(255,255,255,0.34)');
  g.addColorStop(0.65, 'rgba(255,255,255,0.09)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  glowTexCache = tex;
  return tex;
}

/* 生成柔和的晨光环境贴图供 PBR 晶体反射（暖白天空、青绿与琥珀色柔光） */
function makeEnvTexture(THREE) {
  const cv = document.createElement('canvas');
  cv.width = 1024; cv.height = 512;
  const ctx = cv.getContext('2d');
  const sky = ctx.createLinearGradient(0, 0, 0, 512);
  sky.addColorStop(0, '#fffaf0');
  sky.addColorStop(0.42, '#eaf4ee');
  sky.addColorStop(0.72, '#d9ede7');
  sky.addColorStop(1, '#c6e2da');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, 1024, 512);
  const blob = (x, y, r, color) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  };
  blob(250, 150, 250, 'rgba(84,212,182,0.72)');
  blob(760, 300, 280, 'rgba(242,179,92,0.62)');
  blob(520, 8, 230, 'rgba(255,255,255,0.95)');
  blob(880, 90, 200, 'rgba(142,167,216,0.45)');
  const tex = new THREE.CanvasTexture(cv);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function statusLabel(st) { return STATUS_LABEL[st] || '未开始'; }

export async function mountTutorConstellation(container, opts = {}) {
  if (!container || !container.isConnected) return { ok: false, dispose() {} };
  if (container.dataset.tutor3dMounted === '1') return { ok: true, dispose() {} };
  container.dataset.tutor3dMounted = '1';
  const nodes = Array.isArray(opts.nodes) ? opts.nodes.filter((n) => n && n.id) : [];
  const edges = Array.isArray(opts.edges) ? opts.edges.filter((e) => Array.isArray(e) && e.length >= 2) : [];
  if (!nodes.length) { container.dataset.tutor3dMounted = ''; return { ok: false, dispose() {} }; }
  if (!webglAvailable()) { container.dataset.tutor3dMounted = ''; return { ok: false, dispose() {} }; }

  let THREE, OrbitControls;
  try {
    [THREE, OrbitControls] = await Promise.all([loadThree(), loadOrbitControls()]);
  } catch { container.dataset.tutor3dMounted = ''; return { ok: false, dispose() {} }; }
  if (!container.isConnected || container.dataset.tutor3dMounted !== '1') return { ok: false, dispose() {} };

  container.replaceChildren();
  container.classList.remove('tutor-3d-failed');

  const canvas = document.createElement('canvas');
  canvas.className = 'tutor-3d-canvas';
  canvas.setAttribute('aria-label', opts.ariaLabel || '3D 知识星盘，可拖动旋转、滚轮或双指缩放、点击知识点聚焦');
  const label = document.createElement('div');
  label.className = 'tutor-3d-label';
  label.hidden = true;
  const tip = document.createElement('div');
  tip.className = 'tutor-3d-tip';
  tip.hidden = true;
  const hint = document.createElement('div');
  hint.className = 'tutor-3d-hint';
  hint.textContent = (window.matchMedia && window.matchMedia('(max-width: 640px)').matches) ? '单指旋转 · 双指缩放 · 可开启拖动节点' : '拖动旋转 · 滚轮 / 双指缩放 · 点节点聚焦 · 可开启「拖动节点」';
  const controls = document.createElement('div');
  controls.className = 'tutor-3d-controls';
  controls.innerHTML = `
    <button type="button" data-t3d-act="zoom-in" aria-label="放大星盘">＋</button>
    <button type="button" data-t3d-act="zoom-out" aria-label="缩小星盘">－</button>
    <button type="button" data-t3d-act="reset" aria-label="重置视角">↺</button>
    <button type="button" data-t3d-act="auto" class="auto-on" aria-label="暂停或继续自动旋转" title="自动旋转">⟳</button>`;
  const showChrome = opts.showChrome !== false;
  if (showChrome) container.append(canvas, label, tip, hint, controls);
  else container.append(canvas, label, tip);

  let renderer, scene, camera, root, raycaster, envMap, pmrem, envTex, postfx = null, postfxPending = false;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x0a2426, 13, 27);
    camera = new THREE.PerspectiveCamera(38, 1, 0.1, 70);
    raycaster = new THREE.Raycaster();
    root = new THREE.Group();
    scene.add(root);
    envTex = makeEnvTexture(THREE);
    pmrem = new THREE.PMREMGenerator(renderer);
    envMap = pmrem.fromEquirectangular(envTex).texture;
    scene.environment = envMap;
  } catch {
    try { renderer?.dispose(); } catch { /* ignore */ }
    container.replaceChildren();
    container.dataset.tutor3dMounted = '';
    container.classList.add('tutor-3d-failed');
    return { ok: false, dispose() {} };
  }

  const glowTex = makeGlowTexture(THREE);
  const reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  let disposed = false;
  let rafId = 0;
  let onScreen = true;
  let screenObserver = null;
  let width = 0, height = 0;
  const START_YAW = -0.34, START_PITCH = 0.10;
  const MIN_ZOOM = 0.72, MAX_ZOOM = 1.9;
  let orbitTarget = new THREE.Vector3(0, 0, 0);
  let dragMode = false;
  let dragState = null;
  let baseDistance = 10.4;
  let autoRotate = !reducedMotion;
  let orbit = null;
  let selectedId = opts.selectedId || nodes.find((n) => n.id === opts.selectedId)?.id || nodes.find((n) => n.state === 'learning')?.id || nodes[0].id;
  let hoveredId = null;
  let pointerDown = null;
  let lastTime = performance.now();
  const tmpWorld = new THREE.Vector3();
  const tmpVec = new THREE.Vector3();

  // lights
  scene.add(new THREE.HemisphereLight(0xd8f5ed, 0x092b28, 0.9));
  const keyLight = new THREE.DirectionalLight(0xfff6e6, 1.55);
  keyLight.position.set(5, 8, 8); scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0x76c5e8, 0.95);
  rimLight.position.set(-7, -2, -5); scene.add(rimLight);
  const coreLight = new THREE.PointLight(0x38d2b1, 1.6, 19, 2);
  coreLight.position.set(0, 0.3, 1.2); scene.add(coreLight);
  const amberLight = new THREE.PointLight(0xf0a234, 1.1, 16, 2);
  amberLight.position.set(-4.5, 2.6, 2.8); scene.add(amberLight);

  // ---------- 3D 螺旋晶体星盘布局：按课次向上盘旋，行列错开角度，真正有前后层次 ----------
  const maxLesson = Math.max(...nodes.map((n) => Number(n.lesson) || 0), 1);
  const ordered = [...nodes].sort((a, b) => (Number(a.lesson) - Number(b.lesson)) || (Number(a.row) - Number(b.row)) || (hashId(a.id) - hashId(b.id)));
  const posMap = new Map();
  ordered.forEach((n, idx) => {
    const lesson = Number(n.lesson) || 0;
    const row = Number(n.row) || 0;
    const angle = lesson * 0.78 + row * 1.46 + 0.32;
    const radius = 2.32 + 0.42 * Math.sin(idx * 1.37 + 0.4) + (lesson % 2 ? 0.2 : 0);
    const h = hashId(n.id);
    const x = Math.cos(angle) * radius + (((h % 11) - 5) * 0.022);
    const z = Math.sin(angle) * radius + ((((h >> 4) % 11) - 5) * 0.022);
    const y = (lesson - maxLesson / 2) * 0.74 + (row - 0.45) * 0.3 + ((((h >> 7) % 100) / 100) - 0.5) * 0.2;
    posMap.set(n.id, new THREE.Vector3(x, y, z));
  });

  // degree for node sizing
  const degree = {};
  for (const [a, b] of edges) { degree[a] = (degree[a] || 0) + 1; degree[b] = (degree[b] || 0) + 1; }

  const nodeVisuals = [];
  const nodeMap = new Map();
  const pickMeshes = [];
  for (const node of ordered) {
    const state = node.state || 'todo';
    const colorHex = STATUS_COLOR[state] || STATUS_COLOR.todo;
    const lesson = Number(node.lesson) || 0;
    const r = 0.235 + Math.min(0.07, (degree[node.id] || 1) * 0.012) + (state === 'mastered' ? 0.04 : state === 'learning' ? 0.028 : 0);
    const basePos = posMap.get(node.id);
    const model = buildNodeArchetype(THREE, node, {
      r, state, stateColor: colorHex,
      chapterColor: CHAPTER_COLORS[lesson % CHAPTER_COLORS.length],
      glowTex, hash: hashId(node.id),
    });
    const group = model.group;
    group.position.copy(basePos);
    root.add(group);
    const core = model.core;

    // 光晕（章节模型的外饰已承担主要辨识，光晕收敛一些避免糊成一团）
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: colorHex, transparent: true,
      opacity: state === 'todo' ? 0.2 : state === 'learning' ? 0.46 : 0.34,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    halo.scale.setScalar(r * (state === 'todo' ? 3.4 : 4.2));
    halo.position.copy(basePos);
    root.add(halo);

    // 轨道细环
    const chapterHex = CHAPTER_COLORS[lesson % CHAPTER_COLORS.length];
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(r * 1.92, 0.014, 5, 56),
      new THREE.MeshBasicMaterial({ color: chapterHex, transparent: true, opacity: state === 'mastered' ? 0.84 : state === 'learning' ? 0.76 : 0.38, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    ring.rotation.x = Math.PI / 2.2;
    ring.rotation.y = ((hashId(node.id) % 360) / 180) * Math.PI;
    ring.position.copy(basePos);
    root.add(ring);

    const vis = { node, mesh: core, group, core, coreInner: model.inner, halo, ring, basePos, starPos: basePos.clone(), r, state, phase: (hashId(node.id) % 628) / 100, baseEmissive: core.material.emissiveIntensity, model, pick: model.pick, shapeLabel: model.label };
    nodeVisuals.push(vis);
    nodeMap.set(node.id, vis);
    pickMeshes.push(model.pick);
  }

  // ---------- 先修连线：发光弧线 + 流动光脉 ----------
  const edgeVisuals = [];
  edges.forEach(([a, b], idx) => {
    const pa = posMap.get(a), pb = posMap.get(b);
    if (!pa || !pb) return;
    const dir = pb.clone().sub(pa);
    const mid = pa.clone().add(pb).multiplyScalar(0.5);
    const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    if (side.lengthSq() < 0.01) side.set(0, 1, 0);
    mid.add(side.multiplyScalar(0.42 * Math.sin(idx * 1.9 + 0.5)));
    mid.y += 0.16 * Math.cos(idx * 1.3 + 0.4);
    const curve = new THREE.QuadraticBezierCurve3(pa.clone(), mid, pb.clone());
    const mat = new THREE.MeshBasicMaterial({ color: 0x46c8b2, transparent: true, opacity: 0.48, depthWrite: false, blending: THREE.AdditiveBlending });
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 30, 0.016, 5, false), mat);
    root.add(tube);
    const pulse = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x83f0da, transparent: true, opacity: 0.88, depthWrite: false, blending: THREE.AdditiveBlending }));
    pulse.scale.setScalar(0.18 + (idx % 3) * 0.028);
    root.add(pulse);
    edgeVisuals.push({ a, b, curve, tube, mat, pulse, seed: (idx * 0.37) % 1, speed: 0.055 + (idx % 5) * 0.016, baseColor: 0x46c8b2 });
  });

  // ---------- 星盘轨道环（虚线观测仪器感） ----------
  const orbits = new THREE.Group();
  [[3.6, 0.5, -0.35], [4.45, 0.38, 0.55], [5.3, 0.28, -0.12]].forEach(([radius, opacity, tilt], oi) => {
    const pts = [];
    for (let i = 0; i < 128; i++) {
      const a = (i / 128) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius * 0.28, Math.sin(a) * radius * 0.38));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineDashedMaterial({ color: 0x55cbb8, transparent: true, opacity, dashSize: 0.11, gapSize: 0.085, depthWrite: false, blending: THREE.AdditiveBlending });
    const line = new THREE.Line(geo, mat);
    line.computeLineDistances();
    line.rotation.z = tilt * 0.3;
    line.rotation.x = -0.15 + oi * 0.1;
    orbits.add(line);
  });
  scene.add(orbits);

  // ---------- 星尘粒子 ----------
  const mkParticles = (count, rMin, rMax, size, opacity) => {
    const rnd = seededRandom('studyflow-tutor-stars');
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const palette = [new THREE.Color(0x68e2cb), new THREE.Color(0x79c3e8), new THREE.Color(0xf5bd66), new THREE.Color(0x9cb6e6), new THREE.Color(0xffffff)];
    for (let i = 0; i < count; i++) {
      const u = rnd() * 2 - 1;
      const th = rnd() * Math.PI * 2;
      const rad = rMin + rnd() * (rMax - rMin);
      const sp = Math.sqrt(Math.max(0, 1 - u * u));
      positions[i * 3] = Math.cos(th) * sp * rad;
      positions[i * 3 + 1] = u * sp * rad * 0.7;
      positions[i * 3 + 2] = Math.sin(th) * sp * rad;
      const c = palette[Math.floor(rnd() * palette.length)];
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size, map: glowTex, vertexColors: true, transparent: true, opacity,
      depthWrite: false, sizeAttenuation: true, blending: THREE.AdditiveBlending,
    });
    return new THREE.Points(geo, mat);
  };
  const farStars = mkParticles(320, 6.5, 13, 0.115, 0.78);
  const nearDust = mkParticles(100, 2.5, 6, 0.07, 0.62);
  scene.add(farStars, nearDust);
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x2bb89e, transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending }));
  aura.scale.setScalar(6.2);
  aura.position.set(0, 0, -2.2);
  scene.add(aura);

  // ---------- 选中双环 + 焦点光晕 ----------
  const selectionRing = new THREE.Group();
  const selOuter = new THREE.Mesh(new THREE.TorusGeometry(1, 0.024, 6, 80), new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending }));
  const selInner = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.015, 6, 80), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
  selectionRing.add(selOuter, selInner);
  selectionRing.visible = false;
  scene.add(selectionRing);

  let labelHtmlCache = '';
  function updateLabel() {
    if (!selectedId || !nodeMap.has(selectedId)) { label.hidden = true; return; }
    const vis = nodeMap.get(selectedId);
    const n = vis.node;
    vis.mesh.getWorldPosition(tmpWorld);
    tmpVec.copy(tmpWorld).project(camera);
    const x = (tmpVec.x * 0.5 + 0.5) * width;
    const y = (-tmpVec.y * 0.5 + 0.5) * height;
    if (tmpVec.z > 1 || x < -40 || x > width + 40 || y < -40 || y > height + 40) { label.hidden = true; return; }
    label.hidden = false;
    const html = `<b>${escapeHtml(n.name)}</b><span>第 ${Number(n.lesson) + 1} 课 · ${statusLabel(n.state)} · ${escapeHtml(vis.shapeLabel || '知识点')}</span>`;
    if (html !== labelHtmlCache) { label.innerHTML = html; labelHtmlCache = html; }
    const side = Math.min(width < 420 ? 112 : 100, width * 0.38);
    label.style.left = `${clamp(x, side, Math.max(side, width - side))}px`;
    label.style.top = `${clamp(y - 16, 68, height - 8)}px`;
  }

  function refreshStyles() {
    for (const vis of nodeVisuals) {
      const isSel = vis.node.id === selectedId;
      const isHover = vis.node.id === hoveredId;
      const mat = vis.mesh.material;
      mat.emissiveIntensity = isSel ? 0.95 : isHover ? 0.82 : vis.baseEmissive;
      vis.halo.material.opacity = isSel ? 0.78 : isHover ? 0.64 : vis.state === 'todo' ? 0.2 : vis.state === 'learning' ? 0.46 : 0.34;
      vis.ring.material.opacity = isSel ? 1 : vis.state === 'mastered' ? 0.84 : vis.state === 'learning' ? 0.76 : 0.38;
      vis.group.scale.setScalar(isSel ? 1.16 : isHover ? 1.08 : 1);
    }
    const selVis = selectedId ? nodeMap.get(selectedId) : null;
    selectionRing.visible = !!selVis;
    if (selVis) {
      selectionRing.scale.setScalar(selVis.r * 2.55);
      selectionRing.quaternion.copy(camera.quaternion);
    }
    for (const ev of edgeVisuals) {
      const active = selectedId && (ev.a === selectedId || ev.b === selectedId);
      ev.mat.color.setHex(active ? 0xf2a22e : 0x46c8b2);
      ev.mat.opacity = active ? 0.95 : 0.48;
      ev.pulse.material.color.setHex(active ? 0xffc15e : 0x83f0da);
      ev.pulse.material.opacity = active ? 1 : 0.88;
    }
    updateLabel();
  }

  function select(id) {
    if (!id || !nodeMap.has(id)) return;
    selectedId = id;
    refreshStyles();
  }

  function orbitState() {
    const dist = camera.position.distanceTo(orbitTarget);
    return {
      yaw: -orbit.getAzimuthalAngle(),
      pitch: Math.PI / 2 - orbit.getPolarAngle(),
      zoom: baseDistance / Math.max(0.001, dist),
      autoRotate,
    };
  }
  function setOrbitView(yaw, pitch, zoom = 1) {
    const r = baseDistance / clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    const phi = clamp(Math.PI / 2 - pitch, Math.PI / 2 - 0.85, Math.PI / 2 + 0.85);
    const theta = -yaw;
    camera.position.set(
      r * Math.sin(phi) * Math.sin(theta),
      r * Math.cos(phi),
      r * Math.sin(phi) * Math.cos(theta),
    );
    camera.lookAt(orbitTarget);
  }
  function syncOrbitLimits() {
    orbit.minDistance = baseDistance / MAX_ZOOM;
    orbit.maxDistance = baseDistance / MIN_ZOOM;
    orbit.target.copy(orbitTarget);
    orbit.update();
  }
  function withoutDamping(fn) {
    if (!orbit) return fn();
    orbit.enableDamping = false;
    try { return fn(); } finally { orbit.enableDamping = true; }
  }
  function resetView() {
    if (!orbit) return;
    orbitTarget.set(0, 0, 0);
    orbit.target.copy(orbitTarget);
    withoutDamping(() => { setOrbitView(START_YAW, START_PITCH, 1); orbit.update(); });
  }
  // v0.23.0：星盘 / 力导向布局切换与节点聚焦（参考 3d-force-graph 的 force layout / focus）
  let layoutMode = 'spiral';
  function rebuildEdges() {
    edgeVisuals.forEach((ev, idx) => {
      const va = nodeMap.get(ev.a), vb = nodeMap.get(ev.b);
      if (!va || !vb) return;
      const pa = va.basePos, pb = vb.basePos;
      const dir = pb.clone().sub(pa);
      const mid = pa.clone().add(pb).multiplyScalar(0.5);
      const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
      if (side.lengthSq() < 0.01) side.set(0, 1, 0);
      mid.add(side.multiplyScalar(0.42 * Math.sin(idx * 1.9 + 0.5)));
      mid.y += 0.16 * Math.cos(idx * 1.3 + 0.4);
      const curve = new THREE.QuadraticBezierCurve3(pa.clone(), mid, pb.clone());
      ev.curve = curve;
      try { ev.tube.geometry.dispose(); ev.tube.geometry = new THREE.TubeGeometry(curve, 24, 0.016, 5, false); } catch { /* ignore */ }
    });
  }
  function computeForcePositions() {
    const ids = nodeVisuals.map((v) => v.node.id);
    const N = ids.length;
    const idx = new Map(ids.map((id, i) => [id, i]));
    const P = ids.map((id, i) => {
      const base = nodeVisuals[i].starPos;
      const rnd = seededRandom(`force-${hashId(id)}`);
      return new THREE.Vector3(base.x * 0.55 + (rnd() - 0.5) * 0.8, base.y * 0.45 + (rnd() - 0.5) * 0.6, base.z * 0.55 + (rnd() - 0.5) * 0.8);
    });
    const edgePairs = edgeVisuals.map((e) => [idx.get(e.a), idx.get(e.b)]).filter(([a, b]) => a != null && b != null);
    for (let iter = 0; iter < 220; iter++) {
      const F = P.map(() => new THREE.Vector3());
      for (let i = 0; i < N; i++) {
        for (let j = i + 1; j < N; j++) {
          const d = P[i].clone().sub(P[j]);
          const dist2 = Math.max(0.12, d.lengthSq());
          const rep = 0.62 / dist2;
          d.normalize().multiplyScalar(rep);
          F[i].add(d); F[j].sub(d);
        }
      }
      for (const [a, b] of edgePairs) {
        const d = P[b].clone().sub(P[a]);
        const dist = Math.max(0.05, d.length());
        const spring = 0.065 * (dist - 1.75);
        d.normalize().multiplyScalar(spring);
        F[a].add(d); F[b].sub(d);
      }
      for (let i = 0; i < N; i++) {
        F[i].addScaledVector(P[i], -0.018);
        F[i].y += -P[i].y * 0.025;
        if (F[i].length() > 0.35) F[i].setLength(0.35);
        P[i].add(F[i]);
        P[i].x = clamp(P[i].x, -3.8, 3.8);
        P[i].y = clamp(P[i].y, -2.8, 2.8);
        P[i].z = clamp(P[i].z, -3.8, 3.8);
      }
    }
    const out = new Map();
    ids.forEach((id, i) => out.set(id, P[i]));
    return out;
  }
  function applyNodeBasePos(vis) {
    if (!vis) return;
    vis.group.position.copy(vis.basePos);
    vis.halo.position.copy(vis.basePos);
    vis.ring.position.copy(vis.basePos);
  }
  function setDragMode(on) {
    dragMode = !!on;
    if (!dragMode) {
      dragState = null;
      if (pointerDown && pointerDown.dragging) pointerDown = null;
      if (orbit) orbit.enabled = true;
    }
    canvas.style.cursor = dragMode ? 'grab' : 'grab';
    return dragMode;
  }
  function toggleDrag() {
    return setDragMode(!dragMode);
  }
  function setLayout(mode) {
    const next = mode === 'force' ? 'force' : 'spiral';
    if (next === layoutMode) return layoutMode;
    const forced = next === 'force' ? computeForcePositions() : null;
    for (const vis of nodeVisuals) {
      const p = next === 'force' ? forced.get(vis.node.id) : vis.starPos;
      if (p) { vis.basePos.copy(p); applyNodeBasePos(vis); }
    }
    rebuildEdges();
    layoutMode = next;
    if (typeof opts.onLayout === 'function') { try { opts.onLayout(layoutMode); } catch { /* ignore */ } }
    return layoutMode;
  }
  function focusNode(id) {
    if (!id || !nodeMap.has(id) || !orbit) return false;
    select(id);
    if (typeof opts.onSelect === 'function') { try { opts.onSelect(id); } catch { /* ignore */ } }
    const vis = nodeMap.get(id);
    const target = vis ? vis.basePos : orbitTarget;
    orbitTarget = (target && target.isVector3) ? target.clone() : new THREE.Vector3(0, 0, 0);
    orbit.target.copy(orbitTarget);
    withoutDamping(() => {
      const st = orbitState();
      const r = 6.0;
      const phi = clamp(Math.PI / 2 - 0.24, Math.PI / 2 - 0.85, Math.PI / 2 + 0.85);
      const theta = -st.yaw;
      camera.position.set(orbitTarget.x + r * Math.sin(phi) * Math.sin(theta), orbitTarget.y + r * Math.cos(phi), orbitTarget.z + r * Math.sin(phi) * Math.cos(theta));
      camera.lookAt(orbitTarget);
      orbit.update();
    });
    return true;
  }
  function zoomBy(f) {
    if (!orbit) return;
    const st = orbitState();
    withoutDamping(() => { setOrbitView(st.yaw, st.pitch, clamp(st.zoom * f, MIN_ZOOM, MAX_ZOOM)); orbit.update(); });
  }
  function toggleAutoRotate() {
    autoRotate = !autoRotate;
    if (orbit) orbit.autoRotate = autoRotate;
    const btn = controls.querySelector('[data-t3d-act="auto"]');
    if (btn) btn.classList.toggle('auto-on', autoRotate);
    return autoRotate;
  }

  // ---------- 尺寸 ----------
  function resize() {
    if (disposed) return;
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    if (w === width && h === height) return;
    width = w; height = h;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    if (postfx) postfx.resize(width, height);
    camera.aspect = Math.max(0.3, width / height);
    camera.updateProjectionMatrix();
    const prevBase = baseDistance;
    const asp = width / Math.max(1, height);
    baseDistance = asp >= 1.9 ? 10.1 : asp >= 1.35 ? 10.6 : 11.5;
    if (orbit && prevBase !== baseDistance) {
      const st = orbitState();
      syncOrbitLimits();
      withoutDamping(() => { setOrbitView(st.yaw, st.pitch, st.zoom); orbit.update(); });
    }
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(container);
  if (typeof IntersectionObserver !== 'undefined') {
    screenObserver = new IntersectionObserver((entries) => {
      const was = onScreen;
      onScreen = entries.some((e) => e.isIntersecting);
      if (onScreen && !was) lastTime = performance.now();
    }, { threshold: 0.01 });
    screenObserver.observe(container);
  }
  window.addEventListener('resize', resize);
  resize();
  function attachPostFx() {
    if (postfx || postfxPending || disposed) return;
    postfxPending = true;
    attachBloom({ THREE, renderer, scene, camera, strength: 0.32, radius: 0.5, threshold: 0.58 }).then((ctrl) => {
      postfxPending = false;
      if (!ctrl) return;
      if (disposed || !container.isConnected) { ctrl.dispose(); return; }
      postfx = ctrl;
      postfx.resize(width, height);
    }).catch(() => { postfxPending = false; });
  }
  attachPostFx();

  // ---------- 交互：Three.js 官方 OrbitControls + 节点拾取 / 点击 ----------
  orbit = new OrbitControls(camera, canvas);
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.09;
  orbit.enablePan = false;
  orbit.rotateSpeed = 0.7;
  orbit.zoomSpeed = 0.8;
  orbit.autoRotate = autoRotate;
  orbit.autoRotateSpeed = 0.085 / (2 * Math.PI / 60);
  orbit.minPolarAngle = Math.PI / 2 - 0.85;
  orbit.maxPolarAngle = Math.PI / 2 + 0.85;
  orbit.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE };
  setOrbitView(START_YAW, START_PITCH, 1);
  syncOrbitLimits();
  orbit.saveState();

  function nodeAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((clientY - rect.top) / rect.height) * 2 - 1);
    raycaster.setFromCamera({ x: nx, y: ny }, camera);
    const hits = raycaster.intersectObjects(pickMeshes, false);
    return hits.length ? hits[0].object.userData.nodeId : null;
  }
  function onPointerDown(ev) {
    if (ev.button != null && ev.button !== 0) return;
    if (dragMode) {
      const hitId = nodeAt(ev.clientX, ev.clientY);
      if (hitId && nodeMap.has(hitId)) {
        const vis = nodeMap.get(hitId);
        const rect = canvas.getBoundingClientRect();
        const nx = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -(((ev.clientY - rect.top) / rect.height) * 2 - 1);
        raycaster.setFromCamera({ x: nx, y: ny }, camera);
        const normal = new THREE.Vector3();
        camera.getWorldDirection(normal);
        const worldPos = new THREE.Vector3();
        vis.mesh.getWorldPosition(worldPos);
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, worldPos);
        const hit = new THREE.Vector3();
        if (raycaster.ray.intersectPlane(plane, hit)) {
          const offset = worldPos.clone().sub(hit);
          dragState = { id: hitId, pointerId: ev.pointerId, plane, offset };
          pointerDown = { x: ev.clientX, y: ev.clientY, id: ev.pointerId, moved: 0, dragging: true };
          if (orbit) orbit.enabled = false;
          try { canvas.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
          canvas.style.cursor = 'grabbing';
          tip.hidden = true;
          select(hitId);
          if (typeof opts.onSelect === 'function') { try { opts.onSelect(hitId); } catch { /* ignore */ } }
          return;
        }
      }
    }
    pointerDown = { x: ev.clientX, y: ev.clientY, id: ev.pointerId, moved: 0 };
    canvas.style.cursor = 'grabbing';
  }
  function onPointerMove(ev) {
    if (dragState && ev.pointerId === dragState.pointerId) {
      ev.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const nx = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -(((ev.clientY - rect.top) / rect.height) * 2 - 1);
      raycaster.setFromCamera({ x: nx, y: ny }, camera);
      const hit = new THREE.Vector3();
      if (raycaster.ray.intersectPlane(dragState.plane, hit)) {
        hit.add(dragState.offset);
        const local = root.worldToLocal(hit.clone());
        local.x = clamp(local.x, -5.8, 5.8);
        local.y = clamp(local.y, -3.2, 3.2);
        local.z = clamp(local.z, -4.2, 4.2);
        const vis = nodeMap.get(dragState.id);
        if (vis) { vis.basePos.copy(local); applyNodeBasePos(vis); rebuildEdges(); }
      }
      if (pointerDown) pointerDown.moved = Math.max(pointerDown.moved, Math.hypot(ev.clientX - pointerDown.x, ev.clientY - pointerDown.y));
      tip.hidden = true;
      return;
    }
    if (pointerDown && ev.pointerId === pointerDown.id) {
      pointerDown.moved = Math.max(pointerDown.moved, Math.hypot(ev.clientX - pointerDown.x, ev.clientY - pointerDown.y));
      tip.hidden = true;
      return;
    }
    if (ev.buttons !== 0) { tip.hidden = true; return; }
    const id = nodeAt(ev.clientX, ev.clientY);
    if (id !== hoveredId) { hoveredId = id; canvas.style.cursor = id ? (dragMode ? 'move' : 'pointer') : 'grab'; refreshStyles(); }
    if (id && nodeMap.has(id)) {
      const rect = container.getBoundingClientRect();
      const n = nodeMap.get(id).node;
      tip.hidden = false;
      const shape = nodeMap.get(id)?.shapeLabel || '';
      tip.innerHTML = `<b>${escapeHtml(n.name)}</b><span>${statusLabel(n.state)} · 第 ${Number(n.lesson) + 1} 课${shape ? ` · ${escapeHtml(shape)}` : ''}</span>`;
      tip.style.left = `${clamp(ev.clientX - rect.left + 14, 8, Math.max(8, width - 160))}px`;
      tip.style.top = `${clamp(ev.clientY - rect.top - 12, 8, Math.max(8, height - 52))}px`;
    } else tip.hidden = true;
  }
  function onPointerUp(ev) {
    canvas.style.cursor = 'grab';
    tip.hidden = true;
    if (dragState && ev.pointerId === dragState.pointerId) {
      dragState = null;
      pointerDown = null;
      if (orbit) orbit.enabled = true;
      return;
    }
    if (!pointerDown || ev.pointerId !== pointerDown.id) return;
    const moved = pointerDown.moved;
    pointerDown = null;
    if (moved < 6 && ev.type === 'pointerup') {
      const id = nodeAt(ev.clientX, ev.clientY);
      if (id) {
        select(id);
        if (typeof opts.onSelect === 'function') opts.onSelect(id);
      }
    }
  }
  function onLeave() { hoveredId = null; tip.hidden = true; refreshStyles(); }
  const onControlClick = (ev) => {
    const btn = ev.target.closest('[data-t3d-act]');
    if (!btn) return;
    const act = btn.dataset.t3dAct;
    if (act === 'zoom-in') zoomBy(1.16);
    else if (act === 'zoom-out') zoomBy(0.86);
    else if (act === 'reset') resetView();
    else if (act === 'auto') toggleAutoRotate();
  };
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('pointerleave', onLeave);
  controls.addEventListener('click', onControlClick);

  // ---------- 渲染循环 ----------
  function animate(now) {
    if (disposed) return;
    rafId = requestAnimationFrame(animate);
    if (document.hidden || !onScreen) { lastTime = now; return; }
    const dt = Math.max(0, Math.min(0.05, (now - lastTime) / 1000 || 0.016));
    lastTime = now;
    const t = now / 1000;
    orbit.update(dt);
    orbits.rotation.y += dt * 0.028;
    farStars.rotation.y -= dt * 0.005;
    nearDust.rotation.y += dt * 0.012;

    for (const vis of nodeVisuals) {
      const bob = Math.sin(t * 0.9 + vis.phase) * 0.032;
      vis.group.position.copy(vis.basePos); vis.group.position.y += bob;
      vis.halo.position.copy(vis.group.position);
      vis.ring.position.copy(vis.group.position);
      vis.ring.rotation.z += dt * (vis.node.id === selectedId ? 0.55 : 0.12);
      vis.coreInner.material.opacity = (vis.node.id === selectedId ? 0.84 : vis.state === 'todo' ? 0.36 : 0.58) + 0.06 * Math.sin(t * 2 + vis.phase);
      vis.model.tick(t, vis.node.id === selectedId, vis.node.id === hoveredId);
    }
    for (const ev of edgeVisuals) {
      const p = ev.curve.getPointAt((ev.seed + t * ev.speed) % 1);
      ev.pulse.position.copy(p);
    }
    if (selectionRing.visible && selectedId && nodeMap.has(selectedId)) {
      const sv = nodeMap.get(selectedId);
      sv.mesh.getWorldPosition(tmpWorld);
      selectionRing.position.copy(tmpWorld);
      selectionRing.quaternion.copy(camera.quaternion);
      selectionRing.rotateZ(t * 0.45);
      selInner.rotation.z = -t * 0.7;
      selOuter.rotation.z = t * 0.3;
    }
    updateLabel();
    if (postfx) postfx.render(); else renderer.render(scene, camera);
  }

  refreshStyles();
  rafId = requestAnimationFrame(animate);
  const inst = {
    ok: true,
    select,
    selectSilent: select,
    getAutoRotate: () => autoRotate,
    getSelected: () => selectedId,
    getViewState: () => orbitState(),
    getNodeScreenPos: (id) => {
      const vis = nodeMap.get(id);
      if (!vis) return null;
      vis.mesh.getWorldPosition(tmpWorld);
      tmpVec.copy(tmpWorld).project(camera);
      return { x: (tmpVec.x * 0.5 + 0.5) * width, y: (-tmpVec.y * 0.5 + 0.5) * height, visible: tmpVec.z < 1 && Math.abs(tmpVec.x) <= 1.1 && Math.abs(tmpVec.y) <= 1.1 };
    },
    zoomBy, resetView, toggleAutoRotate,
    setLayout, getLayout: () => layoutMode, focusNode,
    toggleDrag, setDragMode, getDragMode: () => dragMode,
    getNodePosition: (id) => {
      const vis = nodeMap.get(id);
      return vis ? { x: vis.basePos.x, y: vis.basePos.y, z: vis.basePos.z } : null;
    },
    searchNodes: (query) => {
      const q = String(query || '').trim().toLowerCase();
      if (!q) return [];
      return nodes.filter((n) => String(n.name || '').toLowerCase().includes(q) || String(n.id || '').toLowerCase() === q).map((n) => ({ id: n.id, name: n.name }));
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);
      activeInstances.delete(inst);
      try { ro?.disconnect(); } catch { /* ignore */ }
      try { screenObserver?.disconnect(); } catch { /* ignore */ }
      window.removeEventListener('resize', resize);
      orbit?.dispose();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('pointerleave', onLeave);
      controls.removeEventListener('click', onControlClick);
      scene.traverse((obj) => {
        if (obj.geometry) { try { obj.geometry.dispose(); } catch { /* ignore */ } }
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => { try { m.dispose(); } catch { /* ignore */ } });
        }
      });
      try { postfx?.dispose(); } catch { /* ignore */ }
      postfx = null;
      try { envMap?.dispose(); } catch { /* ignore */ }
      try { envTex?.dispose(); } catch { /* ignore */ }
      try { pmrem?.dispose(); } catch { /* ignore */ }
      try { renderer.dispose(); } catch { /* ignore */ }
      try { renderer.forceContextLoss(); } catch { /* ignore */ }
      container.replaceChildren();
      delete container.dataset.tutor3dMounted;
      try { delete container._tutorCtrl; } catch { container._tutorCtrl = null; }
    },
  };
  activeInstances.add(inst);
  container._tutorCtrl = inst;
  if (opts.autoRotate === false) toggleAutoRotate();
  return inst;
}

