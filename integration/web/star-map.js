/* 学习不通 StudyFlow · v0.8.0 真实 WebGL / Three.js 知识星图与课程主视觉
   - 不加载任何外部网络资源：Three.js 本地 vendor，星云背景为本地贴图
   - 所有节点 / 边 / 进度状态读取真实内置课程数据，点击节点联动课时详情
   - WebGL 不可用、上下文丢失、减少动态偏好时保留可访问的 HTML 兜底 */
const STATUS_LABEL = { mastered: '已掌握', learning: '学习中', todo: '未开始' };
const STATUS_COLOR = { mastered: 0x4fe3b0, learning: 0xf2b35c, todo: 0x8296b8 };

let threePromise = null;
let glowTexCache = null;
const activeInstances = new Set();

function loadThree() {
  if (!threePromise) {
    threePromise = import('./vendor/three.module.min.js').catch((e) => { threePromise = null; throw e; });
  }
  return threePromise;
}

export function disposeStarMaps() {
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
      status: { mastered: 0x0b8a72, learning: 0xbd6c12, todo: 0x5d7895 },
      blending: THREE.NormalBlending,
      emissive: (st) => (st === 'todo' ? 0.26 : 0.58),
      haloOpacity: (st) => (st === 'todo' ? 0.22 : 0.58),
      haloScale: (st) => (st === 'todo' ? 5.8 : 7.6),
      coreOpacity: (st) => (st === 'todo' ? 0.5 : 0.9),
      ringOpacity: (st) => (st === 'mastered' ? 0.72 : st === 'learning' ? 0.52 : 0.25),
      roughness: 0.34, metalness: 0.16,
      edge: 0x2f8d7f, edgeOpacity: 0.4, edgeActive: 0x0b7a66, edgeActiveOpacity: 0.82,
      pulse: 0x0e7c67, pulseOpacity: 0.9,
      orbit: 0x3c9183, orbitOpacityMul: 2.2,
      particles: [0x137d69, 0x26748c, 0x9a651b, 0x4c6b84], particleOpacityMul: 0.8,
      selOuter: 0x0b6d5b, selInner: 0x1b9a82,
      ambientColor: 0xffffff, ambient: 1.35, keyColor: 0xffffff, key: 1.35, rimColor: 0x88b9c7, rim: 0.65,
      coreLightColor: 0x38b69a, coreLight: 0.95, amberLightColor: 0xc9831c, amberLight: 0.55,
      exposure: 1.05,
      heroCore: 0x0d8871, heroCoreEmissive: 0x24a98d, heroCoreIntensity: 0.58, heroCoreRoughness: 0.3, heroCoreMetalness: 0.2,
      heroHalo: 0x2eaa90, heroHaloOpacity: 0.5,
      heroColA: 0x0f8d76, heroColB: 0xc17415, heroColC: 0x5c7fa6,
      heroEmissive: 0.52,
      heroLink: 0x2e8d80, heroLinkOpacity: 0.42, heroPulse: 0x926013, heroPulseOpacity: 0.85,
      heroRing: 0x3b9083, heroRingOpacity: 0.34,
      heroDust: 0x1a7b6b, heroDustOpacity: 0.55,
    };
  }
  return {
    light: false,
    status: { mastered: 0x4fe3b0, learning: 0xf2b35c, todo: 0x8296b8 },
    blending: THREE.AdditiveBlending,
    emissive: (st) => (st === 'todo' ? 0.56 : 1.15),
    haloOpacity: (st) => (st === 'todo' ? 0.32 : 0.86),
    haloScale: (st) => (st === 'todo' ? 6.2 : 8.2),
    coreOpacity: (st) => (st === 'todo' ? 0.45 : 0.86),
    ringOpacity: (st) => (st === 'mastered' ? 0.56 : st === 'learning' ? 0.36 : 0.16),
    roughness: 0.26, metalness: 0.22,
    edge: 0x7dd8ce, edgeOpacity: 0.28, edgeActive: 0xbdf8e8, edgeActiveOpacity: 0.72,
    pulse: 0xd8fff4, pulseOpacity: 0.72,
    orbit: 0x8ad9cf, orbitOpacityMul: 1,
    particles: [0xcffcf0, 0xffffff, 0x88b6ff, 0xffd39a], particleOpacityMul: 1,
    selOuter: 0xd9fff5, selInner: 0x7ff5d0,
    ambientColor: 0x8bb8c8, ambient: 0.72, keyColor: 0xdffff5, key: 1.55, rimColor: 0x6d8fd8, rim: 0.85,
    coreLightColor: 0x4fe3b0, coreLight: 2.4, amberLightColor: 0xf2b35c, amberLight: 1.2,
    exposure: 1.18,
    heroCore: 0x4fe3b0, heroCoreEmissive: 0x5fffd0, heroCoreIntensity: 1.02, heroCoreRoughness: 0.24, heroCoreMetalness: 0.24,
    heroHalo: 0x7cffe0, heroHaloOpacity: 0.72,
    heroColA: 0x4fe3b0, heroColB: 0xf2b35c, heroColC: 0x8ea7d8,
    heroEmissive: 1.05,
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

// ---------------------------------------------------------------------------
// 3D 知识星图：真实数据节点、状态着色、拖拽旋转 / 缩放 / 点击选择
// ---------------------------------------------------------------------------
export async function mountKnowledgeStarMap(container, opts = {}) {
  if (!container || !container.isConnected) return { ok: false, dispose() {} };
  const nodes = Array.isArray(opts.nodes) ? opts.nodes : [];
  if (!nodes.length || !webglAvailable()) {
    container.classList.add('star-fallback-on');
    return { ok: false, dispose() {} };
  }
  let THREE;
  try { THREE = await loadThree(); } catch {
    container.classList.add('star-fallback-on');
    return { ok: false, dispose() {} };
  }
  if (!container.isConnected || container.dataset.starMounted === '1') return { ok: false, dispose() {} };
  container.dataset.starMounted = '1';

  const canvas = document.createElement('canvas');
  canvas.className = 'star-map-canvas';
  canvas.setAttribute('aria-label', opts.ariaLabel || '三维知识星图，可拖动旋转、滚轮缩放、点击节点查看知识点');
  const tooltip = document.createElement('div');
  tooltip.className = 'star-map-tooltip';
  tooltip.hidden = true;
  const label = document.createElement('button');
  label.type = 'button';
  label.className = 'star-map-label';
  label.hidden = true;
  container.append(canvas, tooltip, label);

  let renderer, scene, camera, root, raycaster;
  try {
    renderer = createRenderer(THREE, canvas);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);
    raycaster = new THREE.Raycaster();
    root = new THREE.Group();
    scene.add(root);
  } catch {
    canvas.remove(); tooltip.remove(); label.remove();
    container.dataset.starMounted = '';
    container.classList.add('star-fallback-on');
    return { ok: false, dispose() {} };
  }

  const glowTex = makeGlowTexture(THREE);
  const P = themePalette(THREE);
  renderer.toneMappingExposure = P.exposure;
  const statusOf = typeof opts.statusOf === 'function' ? opts.statusOf : () => 'todo';
  const edges = Array.isArray(opts.edges) ? opts.edges.filter((e) => Array.isArray(e) && e.length >= 2) : [];
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // lights
  scene.add(new THREE.AmbientLight(P.ambientColor, P.ambient));
  const keyLight = new THREE.DirectionalLight(P.keyColor, P.key);
  keyLight.position.set(6, 8, 10); scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(P.rimColor, P.rim);
  rimLight.position.set(-8, -3, -4); scene.add(rimLight);
  const coreLight = new THREE.PointLight(P.coreLightColor, P.coreLight, 22, 2);
  coreLight.position.set(0, 0, 0.4); scene.add(coreLight);
  const amberLight = new THREE.PointLight(P.amberLightColor, P.amberLight, 16, 2);
  amberLight.position.set(-4.5, -1.4, 2.4); scene.add(amberLight);

  // 节点三维布局：章节为时间轴、行列为上下层、确定性哈希给景深，形成星云而不是平面图
  const maxLesson = Math.max(...nodes.map((n) => Number(n.lesson) || 0), 0);
  const degree = {};
  for (const [a, b] of edges) { degree[a] = (degree[a] || 0) + 1; degree[b] = (degree[b] || 0) + 1; }
  const posMap = new Map();
  // 3D 螺旋星团：按课程序排布在椭圆星云螺旋上，形成立体星座而不是平面网格
  const orderedNodes = [...nodes].sort((a, b) => (Number(a.lesson) - Number(b.lesson)) || (Number(a.row) - Number(b.row)) || (hashId(a.id) - hashId(b.id)));
  let maxAbsX = 1, maxAbsY = 1, maxAbsZ = 1;
  orderedNodes.forEach((n, idx) => {
    const total = Math.max(1, orderedNodes.length - 1);
    const t = orderedNodes.length > 1 ? idx / total : 0.5;
    const angle = 0.55 + t * Math.PI * 2.45;
    const radius = 2.25 + 0.55 * Math.sin(idx * 1.9 + 0.4);
    const h = hashId(n.id);
    const x = Math.cos(angle) * radius * 1.28 + (((h % 9) - 4) * 0.04);
    const y = Math.sin(t * Math.PI * 2.15 - 0.55) * 1.08 + ((((h >> 3) % 9) - 4) * 0.03);
    const z = Math.sin(angle) * radius * 1.02 + ((((h >> 5) % 100) - 50) * 0.01);
    maxAbsX = Math.max(maxAbsX, Math.abs(x));
    maxAbsY = Math.max(maxAbsY, Math.abs(y));
    maxAbsZ = Math.max(maxAbsZ, Math.abs(z));
    posMap.set(n.id, new THREE.Vector3(x, y, z));
  });

  const nodeMap = new Map();
  const pickables = [];
  const nodeVisuals = [];

  for (const node of nodes) {
    const status = statusOf(node) || 'todo';
    const colorHex = P.status[status] || P.status.todo;
    const deg = degree[node.id] || 1;
    const radius = 0.205 + Math.min(0.085, deg * 0.013) + (status === 'mastered' ? 0.025 : 0);
    const p = posMap.get(node.id);

    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 30, 22),
      new THREE.MeshStandardMaterial({
        color: colorHex, emissive: colorHex,
        emissiveIntensity: P.emissive(status),
        roughness: P.roughness, metalness: P.metalness,
      })
    );
    mesh.position.copy(p);
    mesh.userData = { nodeId: node.id };
    root.add(mesh);
    pickables.push(mesh);

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 0.42, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: P.coreOpacity(status), blending: P.blending, depthWrite: false })
    );
    mesh.add(core);

    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: colorHex, transparent: true,
      opacity: P.haloOpacity(status),
      blending: P.blending, depthWrite: false,
    }));
    halo.scale.setScalar(radius * P.haloScale(status));
    mesh.add(halo);

    // 轨道细环： mastered 亮一些，其余保留淡淡的“天体”轮廓
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 2.05, 0.011, 6, 48),
      new THREE.MeshBasicMaterial({
        color: colorHex, transparent: true,
        opacity: P.ringOpacity(status),
        blending: P.blending, depthWrite: false,
      })
    );
    ring.rotation.x = Math.PI / 2.25;
    ring.rotation.y = ((hashId(node.id) % 360) / 180) * Math.PI;
    mesh.add(ring);

    const vis = { node, mesh, halo, ring, core, radius, status, baseEmissive: P.emissive(status) };
    nodeVisuals.push(vis);
    nodeMap.set(node.id, vis);
  }

  // 弧形先修连线 + 沿边流动的微光脉冲
  const edgeVisuals = [];
  edges.forEach(([a, b], idx) => {
    const pa = posMap.get(a), pb = posMap.get(b);
    if (!pa || !pb) return;
    const mid = pa.clone().add(pb).multiplyScalar(0.5);
    const dir = pb.clone().sub(pa);
    const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
    mid.add(side.multiplyScalar(0.38 * Math.sin(idx * 2.1 + 0.7)));
    mid.y += 0.16 * Math.cos(idx * 1.4 + 0.3);
    const curve = new THREE.QuadraticBezierCurve3(pa.clone(), mid, pb.clone());
    const mat = new THREE.MeshBasicMaterial({
      color: P.edge, transparent: true, opacity: P.edgeOpacity,
      blending: P.blending, depthWrite: false,
    });
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.0105, 5, false), mat);
    root.add(tube);

    const pulse = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: P.pulse, transparent: true, opacity: P.pulseOpacity,
      blending: P.blending, depthWrite: false,
    }));
    pulse.scale.setScalar(0.17 + (idx % 3) * 0.03);
    root.add(pulse);
    edgeVisuals.push({ a, b, curve, mat, pulse, speed: 0.06 + (idx % 5) * 0.018, t: (idx * 0.37) % 1 });
  });

  // 星盘轨道环（背景观测仪器感）
  const orbits = new THREE.Group();
  [[4.1, 0.10, 0.30], [5.1, 0.08, -0.45], [6.0, 0.06, 0.95]].forEach(([r, op, tilt]) => {
    const ringMesh = new THREE.Mesh(
      new THREE.TorusGeometry(r, 0.006, 4, 180),
      new THREE.MeshBasicMaterial({ color: P.orbit, transparent: true, opacity: Math.min(0.85, op * P.orbitOpacityMul), blending: P.blending, depthWrite: false })
    );
    ringMesh.rotation.x = Math.PI / 2 + tilt * 0.55;
    ringMesh.rotation.z = tilt;
    orbits.add(ringMesh);
  });
  orbits.position.y = 0.02;
  scene.add(orbits);

  // 星尘粒子
  const mkParticles = (count, rMin, rMax, size, opacity) => {
    let seed = 20261227;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const palette = P.particles.map((c) => new THREE.Color(c));
    for (let i = 0; i < count; i++) {
      const u = rnd() * 2 - 1;
      const th = rnd() * Math.PI * 2;
      const rad = rMin + rnd() * (rMax - rMin);
      const sp = Math.sqrt(Math.max(0, 1 - u * u));
      positions[i * 3] = Math.cos(th) * sp * rad;
      positions[i * 3 + 1] = u * sp * rad * 0.62;
      positions[i * 3 + 2] = Math.sin(th) * sp * rad;
      const c = palette[Math.floor(rnd() * palette.length)];
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size, map: glowTex, vertexColors: true, transparent: true, opacity: opacity * P.particleOpacityMul,
      blending: P.blending, depthWrite: false, sizeAttenuation: true,
    });
    return new THREE.Points(geo, mat);
  };
  const farStars = mkParticles(300, 7.5, 15.5, 0.11, 0.78);
  const nearDust = mkParticles(90, 2.5, 7, 0.065, 0.58);
  scene.add(farStars, nearDust);

  // 选中环（双环面向相机 + 呼吸）
  const selectionRing = new THREE.Group();
  const selRingOuter = new THREE.Mesh(
    new THREE.TorusGeometry(1, 0.017, 8, 96),
    new THREE.MeshBasicMaterial({ color: P.selOuter, transparent: true, opacity: 0.85, blending: P.blending, depthWrite: false })
  );
  const selRingInner = new THREE.Mesh(
    new THREE.TorusGeometry(0.76, 0.012, 8, 96),
    new THREE.MeshBasicMaterial({ color: P.selInner, transparent: true, opacity: 0.7, blending: P.blending, depthWrite: false })
  );
  selectionRing.add(selRingOuter, selRingInner);
  selectionRing.visible = false;
  scene.add(selectionRing);

  let width = 0;
  let height = 0;
  let baseDistance = 12;
  let targetClearZoom = 1;
  let autoRotate = !reducedMotion;
  let selectedId = null;
  let spinSpeed = autoRotate ? 0.10 : 0;
  let targetYaw = 0, targetPitch = 0;
  let currentZoom = 1, targetZoom = 1;
  let dragging = false;
  let pointerMap = new Map();
  let dragOrigin = null;
  let moveAmount = 0;
  let pinchStartDist = 0, pinchStartZoom = 1;
  let hoveredId = null;
  let disposed = false;
  let rafId = 0;
  const clock = new THREE.Clock();

  function aspect() { return width / Math.max(1, height); }
  function computeBaseDistance() {
    const asp = aspect();
    const narrow = asp < 1.02;
    const scale = narrow ? 0.84 : 1;
    root.scale.setScalar(scale);
    const vFov = Math.max(0.2, camera.fov) * Math.PI / 180;
    const halfW = (maxAbsX * scale + 0.6) / Math.max(0.28, Math.tan(vFov / 2) * asp);
    const halfH = (maxAbsY * scale + 0.55) / Math.tan(vFov / 2);
    return Math.max(8.2, Math.max(halfW, halfH) + Math.max(1.5, maxAbsZ * scale * 0.86));
  }
  function resize() {
    if (disposed) return;
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    if (w === width && h === height) return;
    width = w; height = h;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    camera.aspect = Math.max(0.3, width / height);
    camera.updateProjectionMatrix();
    baseDistance = computeBaseDistance();
  }

  function statusLabelOf(node) { return STATUS_LABEL[statusOf(node)] || '未开始'; }

  function refreshHighlight() {
    for (const vis of nodeVisuals) {
      const isSel = vis.node.id === selectedId;
      const isHover = vis.node.id === hoveredId;
      const mat = vis.mesh.material;
      mat.emissiveIntensity = P.light ? (isSel ? 1.15 : isHover ? 0.95 : vis.baseEmissive) : (isSel ? 2.0 : isHover ? 1.65 : vis.baseEmissive);
      vis.halo.scale.setScalar(vis.radius * (isSel ? 10.5 : isHover ? 9.2 : vis.status === 'todo' ? 6.2 : 8.2));
      vis.halo.material.opacity = isSel ? (P.light ? 0.78 : 1) : isHover ? (P.light ? 0.68 : 0.95) : P.haloOpacity(vis.status);
      vis.mesh.scale.setScalar(isSel ? 1.14 : 1);
    }
    for (const ev of edgeVisuals) {
      const active = selectedId && (ev.a === selectedId || ev.b === selectedId);
      ev.mat.opacity = active ? P.edgeActiveOpacity : P.edgeOpacity;
      ev.mat.color.setHex(active ? P.edgeActive : P.edge);
    }
    const selVis = selectedId ? nodeMap.get(selectedId) : null;
    selectionRing.visible = !!selVis;
    if (selVis) {
      const sc = selVis.radius * 2.65;
      selectionRing.scale.setScalar(sc);
      label.hidden = false;
      label.innerHTML = `<b>${escapeHtml(selVis.node.name || '')}</b><span>第 ${Number(selVis.node.lesson) + 1} 课 · ${escapeHtml(statusLabelOf(selVis.node))}</span>`;
      label.setAttribute('aria-label', `${selVis.node.name}，${statusLabelOf(selVis.node)}，点击查看详情`);
    } else {
      label.hidden = true;
    }
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function select(id, { silent = false, userInitiated = false } = {}) {
    const vis = nodeMap.get(id);
    if (!vis) return false;
    selectedId = id;
    refreshHighlight();
    if (userInitiated) {
      targetZoom = Math.min(2.15, Math.max(targetZoom, 1.16));
    }
    if (!silent && typeof opts.onSelect === 'function') {
      try { opts.onSelect(vis.node, vis.status, { userInitiated }); } catch { /* ignore */ }
    }
    return true;
  }

  function pointerNdc(ev) {
    const rect = canvas.getBoundingClientRect();
    return new THREE.Vector2(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
  }
  function pickAt(ev) {
    raycaster.setFromCamera(pointerNdc(ev), camera);
    const hits = raycaster.intersectObjects(pickables, false);
    return hits.length ? hits[0].object.userData.nodeId : null;
  }
  function moveTooltip(ev) {
    const rect = container.getBoundingClientRect();
    const x = Math.min(rect.width - 150, Math.max(12, ev.clientX - rect.left + 14));
    const y = Math.min(rect.height - 60, Math.max(12, ev.clientY - rect.top - 12));
    tooltip.style.left = `${x}px`;
    tooltip.style.top = `${y}px`;
  }
  function showHover(ev) {
    if (pointerMap.size > 0) return;
    const id = pickAt(ev);
    if (id !== hoveredId) { hoveredId = id; refreshHighlight(); }
    if (id) {
      const vis = nodeMap.get(id);
      tooltip.innerHTML = `<b>${escapeHtml(vis.node.name)}</b><span>${STATUS_LABEL[vis.status] || '未开始'} · 第 ${Number(vis.node.lesson) + 1} 课</span>`;
      tooltip.hidden = false;
      moveTooltip(ev);
      canvas.style.cursor = 'pointer';
    } else {
      tooltip.hidden = true;
      canvas.style.cursor = 'grab';
    }
  }
  function hideTooltip() { tooltip.hidden = true; if (hoveredId) { hoveredId = null; refreshHighlight(); } }

  function onPointerDown(ev) {
    if (disposed) return;
    try { canvas.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
    pointerMap.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    hideTooltip();
    if (pointerMap.size === 1) {
      dragging = true;
      dragOrigin = { x: ev.clientX, y: ev.clientY, yaw: targetYaw, pitch: targetPitch };
      moveAmount = 0;
      canvas.style.cursor = 'grabbing';
    } else if (pointerMap.size === 2) {
      const pts = [...pointerMap.values()];
      pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchStartZoom = targetZoom;
      moveAmount = 99;
    }
  }
  function onPointerMove(ev) {
    if (disposed) return;
    if (!pointerMap.has(ev.pointerId)) { showHover(ev); return; }
    pointerMap.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pointerMap.size === 2) {
      const pts = [...pointerMap.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinchStartDist > 8) targetZoom = clamp(pinchStartZoom * (dist / pinchStartDist), 0.72, 2.4);
      return;
    }
    if (dragOrigin && pointerMap.size === 1) {
      const dx = ev.clientX - dragOrigin.x;
      const dy = ev.clientY - dragOrigin.y;
      moveAmount = Math.max(moveAmount, Math.hypot(dx, dy));
      targetYaw = dragOrigin.yaw + dx * 0.0062;
      targetPitch = clamp(dragOrigin.pitch + dy * 0.0042, -0.78, 0.78);
    }
  }
  function onPointerUp(ev) {
    if (disposed) return;
    const had = pointerMap.delete(ev.pointerId);
    if (!had) return;
    try { canvas.releasePointerCapture(ev.pointerId); } catch { /* ignore */ }
    if (pointerMap.size === 0) {
      const wasClick = dragOrigin && moveAmount < 7;
      dragging = false; dragOrigin = null;
      canvas.style.cursor = 'grab';
      if (wasClick) {
        const id = pickAt(ev);
        if (id) select(id, { userInitiated: true });
      }
    } else if (pointerMap.size === 1) {
      const only = [...pointerMap.values()][0];
      dragOrigin = { x: only.x, y: only.y, yaw: targetYaw, pitch: targetPitch };
    }
  }
  function onPointerCancel(ev) {
    pointerMap.delete(ev.pointerId);
    if (pointerMap.size === 0) { dragging = false; dragOrigin = null; canvas.style.cursor = 'grab'; }
  }
  function onWheel(ev) {
    if (disposed) return;
    ev.preventDefault();
    targetZoom = clamp(targetZoom * (ev.deltaY < 0 ? 1.11 : 0.9), 0.72, 2.4);
  }
  function onLabelClick() { if (selectedId) select(selectedId, { userInitiated: true, silent: true }); }

  canvas.style.cursor = 'grab';
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('pointerleave', hideTooltip);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  label.addEventListener('click', onLabelClick);

  const resizeObs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  if (resizeObs) resizeObs.observe(container);
  const onWindowResize = () => resize();
  window.addEventListener('resize', onWindowResize);

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // remove placeholder fallback visibility now that WebGL is ready
  container.classList.add('star-ready');
  resize();
  baseDistance = computeBaseDistance();
  camera.position.set(0, 0.75, baseDistance);
  camera.lookAt(0, 0, 0);

  const initial = opts.initialSelectedId && nodeMap.has(opts.initialSelectedId) ? opts.initialSelectedId : null;
  if (initial) select(initial, { silent: true });

  const tmpWorld = new THREE.Vector3();
  let lastTime = performance.now();
  function animate(now) {
    if (disposed) return;
    rafId = requestAnimationFrame(animate);
    if (document.hidden) return;
    const dt = Math.min(0.05, (now - lastTime) / 1000 || 0.016);
    lastTime = now;

    if (autoRotate && !dragging) targetYaw += dt * 0.085;
    root.rotation.y += (targetYaw - root.rotation.y) * Math.min(1, dt * 5.5);
    root.rotation.x += (targetPitch - root.rotation.x) * Math.min(1, dt * 5.5);
    currentZoom += (targetZoom - currentZoom) * Math.min(1, dt * 5);
    camera.position.z = baseDistance / currentZoom;
    camera.position.y = 0.72 / Math.max(0.85, currentZoom);
    camera.lookAt(0, 0, 0);
    orbits.rotation.y += dt * 0.018;
    farStars.rotation.y -= dt * 0.006;
    nearDust.rotation.y += dt * 0.012;
    selectionRing.rotation.z += dt * 0.45;

    // 节点呼吸微光 + 选中环
    const t = now / 1000;
    if (selectedId && nodeMap.has(selectedId)) {
      const sv = nodeMap.get(selectedId);
      sv.mesh.getWorldPosition(tmpWorld);
      selectionRing.position.copy(tmpWorld);
      selectionRing.quaternion.copy(camera.quaternion);
      selectionRing.scale.setScalar(sv.radius * (2.55 + 0.10 * Math.sin(t * 3.2)));
      selRingInner.rotation.z = -t * 0.3;
      selRingOuter.rotation.z = t * 0.15;
    }
    for (const vis of nodeVisuals) {
      if (vis.node.id === selectedId) continue;
      const pulse = 1 + 0.045 * Math.sin(t * 1.6 + (hashId(vis.node.id) % 20));
      vis.mesh.scale.setScalar(pulse);
    }
    for (const ev of edgeVisuals) {
      ev.t = (ev.t + dt * ev.speed) % 1;
      const pp = ev.curve.getPoint(ev.t);
      ev.pulse.position.copy(pp);
    }

    // 选中节点的悬浮标签：投影世界坐标到屏幕
    if (selectedId && nodeMap.has(selectedId)) {
      const sv = nodeMap.get(selectedId);
      sv.mesh.getWorldPosition(tmpWorld);
      const projected = tmpWorld.clone().project(camera);
      const sx = (projected.x * 0.5 + 0.5) * width;
      const sy = (-projected.y * 0.5 + 0.5) * height;
      if (projected.z < 1 && sx > -40 && sx < width + 40 && sy > -30 && sy < height + 30) {
        label.style.left = `${clamp(sx, 78, width - 78)}px`;
        label.style.top = `${clamp(sy - 22, 56, height - 10)}px`;
        label.hidden = false;
      } else {
        label.hidden = true;
      }
    }

    renderer.render(scene, camera);
  }
  rafId = requestAnimationFrame(animate);

  function onContextLost(ev) {
    ev.preventDefault();
    container.classList.remove('star-ready');
    container.classList.add('star-fallback-on');
  }
  canvas.addEventListener('webglcontextlost', onContextLost);

  const controller = {
    ok: true,
    select(id) { return select(id, { silent: false, userInitiated: true }); },
    selectSilent(id) { return select(id, { silent: true }); },
    resetView() { targetYaw = 0; targetPitch = 0; targetZoom = 1; },
    zoomBy(factor) { targetZoom = clamp(targetZoom * factor, 0.72, 2.4); },
    toggleAutoRotate() { autoRotate = !autoRotate; return autoRotate; },
    getAutoRotate() { return autoRotate; },
    getViewState() { return { yaw: root.rotation.y, pitch: root.rotation.x, zoom: currentZoom, autoRotate }; },
    getNodeScreenPos(id) {
      const vis = nodeMap.get(id);
      if (!vis) return null;
      const wp = vis.mesh.getWorldPosition(new THREE.Vector3()).project(camera);
      return { x: (wp.x * 0.5 + 0.5) * width, y: (-wp.y * 0.5 + 0.5) * height, visible: wp.z < 1 };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObs && resizeObs.disconnect();
      window.removeEventListener('resize', onWindowResize);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('pointerleave', hideTooltip);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      label.removeEventListener('click', onLabelClick);
      disposeObject(THREE, scene);
      try { renderer.dispose(); renderer.forceContextLoss(); } catch { /* ignore */ }
      canvas.remove(); tooltip.remove(); label.remove();
      try { delete container.dataset.starMounted; } catch { /* ignore */ }
      container.classList.remove('star-ready');
      activeInstances.delete(controller);
    },
  };
  activeInstances.add(controller);
  if (typeof opts.onReady === 'function') { try { opts.onReady(controller); } catch { /* ignore */ } }
  return controller;
}

// ---------------------------------------------------------------------------
// 课程中心主视觉：真实 3D 神经网络星云雕塑
// ---------------------------------------------------------------------------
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
    sp.scale.setScalar(0.13); root.add(sp); return { sp, curve, t: Math.random() };
  });
  // orbit rings
  [[2.65, 0.28], [3.25, -0.42]].forEach(([r, tilt]) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.007, 4, 140), new THREE.MeshBasicMaterial({ color: P.heroRing, transparent: true, opacity: P.heroRingOpacity, blending: P.blending, depthWrite: false }));
    ring.rotation.x = Math.PI / 2 + tilt; ring.rotation.z = tilt * 0.7; root.add(ring);
  });
  // dust
  let seed = 998123;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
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
  let px = 0, py = 0, tx = 0, ty = 0;
  function resize() {
    if (disposed) return;
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    if (w === width && h === height) return;
    width = w; height = h;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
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

  function frame(now) {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    if (document.hidden) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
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
    renderer.render(scene, camera);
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