/* 学习不通 StudyFlow · v0.13.0 深度学习核心课 3D 动态剧场
   - 每节课一个真实 WebGL 3D 动态场景：MLP 前向传播 / 反向传播 / 优化器山谷 / CNN 卷积扫描 /
     注意力光束 / 训练循环 / 混淆矩阵与阈值
   - 本地 Three.js r160，无外部依赖；拖动旋转、暂停/播放、重置视角；WebGL 不可用时由页面下方 2D 实验室兜底
   - 统一导出 mountDeepLearningScene(container, idx) / disposeDeepScenes() */
import { seededRandom } from './rand.js';
import { attachBloom } from './sf-postfx.js';
import { ATTENTION_TOKENS, attentionWeights, ATTENTION_STEPS } from './dl-attention.js';

export const DL_SCENES = [
  {
    key: 'mlp', title: '神经网络前向传播', subtitle: '三层神经元在 3D 空间里排开，信号从输入层逐层点亮到输出层。',
    aria: '3D 神经网络前向传播动态演示：输入层、隐藏层与输出层之间的信号脉冲',
    legend: [{ name: '输入层', css: '#7fd8ff' }, { name: '隐藏层激活', css: '#36e0c2' }, { name: '输出预测', css: '#ffc15e' }],
    accent: 0x36e0c2, spin: 0.045,
  },
  {
    key: 'backprop', title: '损失曲面与反向传播', subtitle: '前向脉冲把信号送到输出层，琥珀色梯度沿计算图反向回传，损失曲线同步下降。',
    aria: '3D 反向传播动态演示：前向激活穿过层片，梯度沿计算图反向流动',
    legend: [{ name: '前向激活', css: '#36e0c2' }, { name: '反向梯度', css: '#ffb347' }, { name: '损失下降', css: '#ffd27a' }],
    accent: 0xffb347, spin: 0.03,
  },
  {
    key: 'optimizer', title: '优化器山谷赛跑', subtitle: 'SGD、Momentum 与 Adam 在同一狭长损失山谷里同时出发，看谁能更稳地到达谷底。',
    aria: '3D 优化器对比动态演示：SGD、Momentum 与 Adam 在损失山谷中的轨迹',
    legend: [{ name: 'SGD', css: '#ffb347' }, { name: 'Momentum', css: '#36e0c2' }, { name: 'Adam', css: '#b694ff' }],
    accent: 0x36e0c2, spin: 0.025,
  },
  {
    key: 'cnn', title: '卷积扫描与特征图', subtitle: '3×3 卷积核在 7×7 输入网格上滑动，每一步把局部响应投射到右侧 5×5 输出特征图。',
    aria: '3D CNN 卷积动态演示：卷积核在输入网格上滑动并生成输出特征图',
    legend: [{ name: '输入 7×7', css: '#58d8ff' }, { name: '卷积核 3×3', css: '#ffc15e' }, { name: '输出特征图 5×5', css: '#36e0c2' }],
    accent: 0x58d8ff, spin: 0.02,
  },
  {
    key: 'attention', title: 'Transformer 层栈与注意力光束', subtitle: '嵌入、多头注意力、残差 LayerNorm、FFN 与下一词输出依次点亮；查询词向每个词发出真实权重光束，底部阶段时间线随 2D 实验同步。',
    aria: '3D Transformer 层栈与注意力光束动态演示：查询词向其他词发出粗细不同的注意力光束，层块与阶段时间线随实验步骤点亮',
    legend: [{ name: 'Query 查询词', css: '#ffc15e' }, { name: 'Key / Value', css: '#36e0c2' }, { name: '注意力权重', css: '#8fe8ff' }, { name: 'Transformer 层块', css: '#b694ff' }],
    accent: 0xffc15e, spin: 0.018,
  },
  {
    key: 'training', title: '训练循环流水线', subtitle: '前向、损失、反向、更新四个环节循环运转，批次数据不断流入，损失沿曲线下降。',
    aria: '3D 训练循环动态演示：四阶段循环流水线、数据批次流入与下降的损失曲线',
    legend: [{ name: '批次数据', css: '#7fd8ff' }, { name: '前向 / 损失', css: '#36e0c2' }, { name: '反向 / 更新', css: '#ffc15e' }],
    accent: 0x36e0c2, spin: 0.03,
  },
  {
    key: 'error', title: '混淆矩阵与阈值', subtitle: '决策阈值在 3D 样本云里左右扫过，TP / FP / FN / TN 四根柱子和准确率、F1 实时变化。',
    aria: '3D 混淆矩阵与阈值动态演示：阈值扫过样本云，TP、FP、FN、TN 柱子随计数变化',
    legend: [{ name: 'TP 真正例', css: '#2fe0c0' }, { name: 'FP 假正例', css: '#ff7b6b' }, { name: 'FN 假负例', css: '#ffc15e' }, { name: 'TN 真负例', css: '#6ab8ff' }],
    accent: 0xff9ac2, spin: 0.022,
  },
];

let threePromise = null;
let orbitControlsPromise = null;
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

export function disposeDeepScenes() {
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

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

function makeGlowTexture(THREE) {
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 128;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.42, 'rgba(255,255,255,0.32)');
  g.addColorStop(0.72, 'rgba(255,255,255,0.07)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export async function mountDeepLearningScene(container, idx = 0) {
  if (!container || !container.isConnected) return { ok: false, dispose() {} };
  if (container.dataset.dl3dMounted === '1') return { ok: true, dispose() {} };
  const meta = DL_SCENES[idx] || DL_SCENES[0];
  if (!webglAvailable()) {
    container.classList.add('dl-3d-failed');
    container.innerHTML = '<div class="dl-3d-fallback-msg">当前设备不支持 WebGL，3D 动态剧场已收起；下方 2D 交互实验仍可正常使用。</div>';
    return { ok: false, dispose() {} };
  }
  let THREE, OrbitControls;
  try {
    [THREE, OrbitControls] = await Promise.all([loadThree(), loadOrbitControls()]);
  } catch {
    container.classList.add('dl-3d-failed');
    container.innerHTML = '<div class="dl-3d-fallback-msg">3D 动态引擎加载失败；下方 2D 交互实验仍可正常使用。</div>';
    return { ok: false, dispose() {} };
  }
  if (!container.isConnected) return { ok: false, dispose() {} };
  container.dataset.dl3dMounted = '1';
  container.classList.remove('dl-3d-failed');
  container.replaceChildren();

  const canvas = document.createElement('canvas');
  canvas.className = 'dl-3d-canvas';
  canvas.setAttribute('aria-label', meta.aria || meta.title);
  const labelsLayer = document.createElement('div');
  labelsLayer.className = 'dl-3d-labels';
  const pill = document.createElement('div');
  pill.className = 'dl-3d-pill';
  pill.innerHTML = '<i></i>3D 实时演示';
  const caption = document.createElement('div');
  caption.className = 'dl-3d-caption';
  caption.textContent = meta.subtitle || '';
  const legend = document.createElement('div');
  legend.className = 'dl-3d-legend';
  legend.innerHTML = (meta.legend || []).map((x) => `<span><i style="--c:${x.css}"></i>${x.name}</span>`).join('');
  const controls = document.createElement('div');
  controls.className = 'dl-3d-controls';
  controls.innerHTML = `<button type="button" data-dl3d-act="play" aria-label="暂停或继续 3D 动画">暂停</button><button type="button" data-dl3d-act="reset" aria-label="重置 3D 视角">↺</button>`;
  const hint = document.createElement('div');
  hint.className = 'dl-3d-hint';
  hint.textContent = '拖动旋转';
  container.append(canvas, labelsLayer, pill, caption, legend, controls, hint);

  let renderer, scene, camera, root, glowTex, postfx = null, postfxPending = false;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.14;
    scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x04191d, 14, 27);
    camera = new THREE.PerspectiveCamera(36, 1, 0.1, 80);
    root = new THREE.Group();
    scene.add(root);
    glowTex = makeGlowTexture(THREE);
  } catch {
    container.replaceChildren();
    delete container.dataset.dl3dMounted;
    container.classList.add('dl-3d-failed');
    container.innerHTML = '<div class="dl-3d-fallback-msg">3D 上下文初始化失败；下方 2D 交互实验仍可正常使用。</div>';
    return { ok: false, dispose() {} };
  }

  // ---------- 灯光与星空 ----------
  scene.add(new THREE.HemisphereLight(0xd4fff5, 0x041a1c, 0.95));
  const key = new THREE.DirectionalLight(0xfff6e4, 1.55); key.position.set(4, 6, 8); scene.add(key);
  const rim = new THREE.DirectionalLight(0x74c7e6, 0.9); rim.position.set(-6, -1, -4); scene.add(rim);
  const point = new THREE.PointLight(meta.accent, 1.35, 22, 2); point.position.set(0, 0.6, 3.2); scene.add(point);
  {
    const rnd = seededRandom(1300 + idx * 77);
    const N = 170;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, rad = 6 + rnd() * 8;
      const sp = Math.sqrt(1 - u * u);
      pos[i * 3] = Math.cos(th) * sp * rad; pos[i * 3 + 1] = Math.abs(u) * rad * 0.65 - 1.5; pos[i * 3 + 2] = Math.sin(th) * sp * rad - 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(g, new THREE.PointsMaterial({
      size: 0.11, map: glowTex, color: 0xa6efe1, transparent: true, opacity: 0.72,
      depthWrite: false, sizeAttenuation: true, blending: THREE.AdditiveBlending,
    }));
    scene.add(stars);
  }
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color: meta.accent, transparent: true, opacity: 0.26,
    depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  aura.scale.setScalar(6.4); aura.position.set(0, 0, -2.6); scene.add(aura);

  // ---------- 通用构造工具 ----------
  let disposed = false;
  let raf = 0;
  let onScreen = true;
  let screenObserver = null;
  let width = 1, height = 1, baseDistance = 7.8;
  let lastTime = performance.now();
  let elapsed = 0;
  const reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  let playing = !reduced;
  const playBtn = controls.querySelector('[data-dl3d-act="play"]');
  if (playBtn) playBtn.textContent = playing ? '暂停' : '播放';

  const basic = (color, opacity = 0.85) => new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const solid = (color, opacity = 1) => new THREE.MeshStandardMaterial({
    color, emissive: color, emissiveIntensity: 0.38, roughness: 0.28, metalness: 0.3,
    transparent: opacity < 1, opacity,
  });
  const wire = (geo, color, opacity = 0.6) => new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const line = (points, color, opacity = 0.6, closed = false) => {
    const arr = points.concat(closed ? [points[0]] : []);
    return new THREE.Line(new THREE.BufferGeometry().setFromPoints(arr), new THREE.LineBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
  };
  const glow = (color, size, opacity = 0.8) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.scale.setScalar(size);
    return sp;
  };
  const mesh = (geo, mat) => new THREE.Mesh(geo, mat);

  function makeAnchor(text, target, cls = '') {
    const el = document.createElement('div');
    el.className = `dl3d-anchor ${cls}`.trim();
    el.textContent = text;
    labelsLayer.appendChild(el);
    let obj = target;
    if (target && target.isVector3) {
      obj = new THREE.Object3D(); obj.position.copy(target); root.add(obj);
    }
    return { el, obj, last: text };
  }
  const anchors = [];
  function addAnchor(text, target, cls = '') {
    const a = makeAnchor(text, target, cls);
    anchors.push(a);
    return a;
  }
  function setAnchor(a, text) {
    if (!a || a.last === text) return;
    a.last = text; a.el.textContent = text;
  }
  const anchorTmp = new THREE.Vector3();
  function updateAnchors() {
    for (const a of anchors) {
      if (!a.obj) { a.el.style.display = 'none'; continue; }
      a.obj.getWorldPosition(anchorTmp);
      anchorTmp.project(camera);
      if (anchorTmp.z > 1 || Math.abs(anchorTmp.x) > 1.15 || Math.abs(anchorTmp.y) > 1.15) { a.el.style.display = 'none'; continue; }
      a.el.style.display = '';
      const x = clamp((anchorTmp.x * 0.5 + 0.5) * width, 10, width - 10);
      const y = clamp((-anchorTmp.y * 0.5 + 0.5) * height, 26, height - 44);
      a.el.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  }
  let captionLast = caption.textContent;
  function setCaption(text) {
    if (text === captionLast) return;
    captionLast = text; caption.textContent = text;
  }

  // ---------- 7 个章节场景 ----------
  function buildMlp() {
    const layerSpec = [
      { n: 3, color: 0x7fd8ff, x: -2.55 },
      { n: 4, color: 0x36e0c2, x: -0.85 },
      { n: 4, color: 0x36e0c2, x: 0.85 },
      { n: 2, color: 0xffc15e, x: 2.55 },
    ];
    const layerPts = layerSpec.map((L, li) => {
      const arr = [];
      for (let i = 0; i < L.n; i++) {
        const y = (i - (L.n - 1) / 2) * 0.66;
        const z = ((i % 2) ? 1 : -1) * 0.26 + (li % 2 ? 0.1 : -0.1);
        const node = mesh(new THREE.SphereGeometry(0.18, 18, 14), solid(L.color));
        node.position.set(L.x, y, z);
        root.add(node);
        const halo = glow(L.color, 0.78, 0.5); halo.position.copy(node.position); root.add(halo);
        const marker = new THREE.Object3D(); marker.position.set(L.x, 1.64, 0); root.add(marker);
        arr.push({ node, halo, marker, base: 1 });
      }
      addAnchor(['输入层', '隐藏层 1', '隐藏层 2', '输出层'][li], arr[0].marker, 'dl3d-layer-tag');
      return arr;
    });
    // 层间连线
    const segs = [];
    for (let li = 0; li < layerPts.length - 1; li++) {
      for (const a of layerPts[li]) for (const b of layerPts[li + 1]) segs.push(a.node.position.clone(), b.node.position.clone());
    }
    root.add(line(segs, 0x45c9b6, 0.17));
    // 沿连线前向传播的信号脉冲
    const links = [];
    for (let li = 0; li < layerPts.length - 1; li++) {
      for (const a of layerPts[li]) for (const b of layerPts[li + 1]) links.push({ a: a.node.position, b: b.node.position, li });
    }
    const rnd = seededRandom(77);
    const pulses = Array.from({ length: 16 }, (_, i) => {
      const lk = links[Math.floor(rnd() * links.length)];
      const p = glow(0xa8fff0, 0.5, 0.95);
      root.add(p);
      return { p, a: lk.a, b: lk.b, phase: (i / 16 + rnd() * 0.35) % 1, speed: 0.24 + rnd() * 0.16, layer: lk.li };
    });
    // 左侧流入的数据小方块
    const cubes = [0, 1, 2].map((i) => {
      const m = mesh(new THREE.BoxGeometry(0.22, 0.22, 0.22), solid(0x8fe8ff));
      root.add(m); return { m, i, z: (i - 1) * 0.55 };
    });
    // 底部观测台圆环
    const ring = mesh(new THREE.TorusGeometry(3.15, 0.018, 5, 96), basic(0x3bd0b8, 0.28));
    ring.rotation.x = Math.PI / 2; ring.position.y = -1.55; root.add(ring);
    return {
      update(t) {
        for (const q of pulses) {
          const u = (t * q.speed + q.phase) % 1;
          q.p.position.lerpVectors(q.a, q.b, u);
          q.p.scale.setScalar(0.36 + 0.22 * Math.sin(u * Math.PI));
        }
        for (let li = 0; li < layerPts.length; li++) {
          layerPts[li].forEach((o, i) => {
            const s = 1 + 0.22 * Math.max(0, Math.sin(t * 2.3 - li * 1.05 - i * 0.35));
            o.node.scale.setScalar(s);
            o.halo.material.opacity = 0.3 + 0.34 * Math.max(0, Math.sin(t * 2.3 - li * 1.05 - i * 0.35));
          });
        }
        for (const c of cubes) {
          const u = (t * 0.32 + c.i / 3) % 1;
          c.m.position.set(-3.75 + u * 1.05, 0.42 - c.i * 0.42, c.z);
          c.m.rotation.x = t * 0.8 + c.i; c.m.rotation.y = t * 0.5 + c.i;
          c.m.scale.setScalar(u > 0.86 ? Math.max(0.05, (1 - u) / 0.14) : 1);
        }
        const layer = Math.floor((t * 0.8) % 4);
        setCaption(`第 ${layer + 1} 层激活 · 信号从输入层向前传播`);
      },
    };
  }

  function buildBackprop() {
    const xs = [-2.15, -0.72, 0.72, 2.15];
    xs.forEach((x, i) => {
      const box = new THREE.BoxGeometry(0.08, 2.15, 1.45);
      const slab = mesh(box, basic(i === 3 ? 0xffb347 : 0x36e0c2, 0.13));
      slab.position.x = x; root.add(slab);
      const edge = wire(box, i === 3 ? 0xffb347 : 0x5edac9, 0.58); edge.position.x = x; root.add(edge);
    });
    const fwdCurves = [];
    const backCurves = [];
    for (let k = 0; k < 4; k++) {
      const yy = (k - 1.5) * 0.5;
      fwdCurves.push(new THREE.CatmullRomCurve3([
        new THREE.Vector3(-2.75, yy, 0.25 * Math.sin(k)), new THREE.Vector3(-0.9, yy * 0.7, -0.25),
        new THREE.Vector3(0.9, yy * 0.7, 0.25), new THREE.Vector3(2.75, yy, 0),
      ]));
      const zz = 0.45 + (k % 2) * 0.35;
      backCurves.push(new THREE.CatmullRomCurve3([
        new THREE.Vector3(2.75, yy, zz), new THREE.Vector3(1.2, yy + 0.65, zz + 0.6),
        new THREE.Vector3(-1.2, yy + 0.65, zz + 0.6), new THREE.Vector3(-2.75, yy, zz),
      ]));
    }
    const pulses = [];
    const rnd = seededRandom(301);
    for (let i = 0; i < 12; i++) {
      const fwd = i < 7;
      const curve = (fwd ? fwdCurves : backCurves)[Math.floor(rnd() * 4)];
      const sp = glow(fwd ? 0x9ff7e4 : 0xffb347, fwd ? 0.46 : 0.6, 0.95);
      root.add(sp);
      pulses.push({ sp, curve, phase: (i / 12 + rnd() * 0.3) % 1, speed: fwd ? 0.25 : 0.2, fwd });
    }
    // 上方反向箭头
    for (let i = 0; i < 3; i++) {
      const cone = mesh(new THREE.ConeGeometry(0.18, 0.5, 8), solid(0xffb347));
      cone.position.set(1.45 - i * 1.45, 1.7, 0.3); cone.rotation.z = Math.PI / 2; root.add(cone);
    }
    // 下降的损失曲线
    const lossPts = [];
    for (let i = 0; i <= 30; i++) {
      const u = i / 30;
      lossPts.push(new THREE.Vector3(-2.55 + u * 5.1, -1.7 + 0.9 * Math.pow(1 - u, 1.8), 1.75));
    }
    root.add(line(lossPts, 0xffd27a, 0.92));
    const dot = glow(0xffd27a, 0.56, 0.95); root.add(dot);
    const dotCore = mesh(new THREE.SphereGeometry(0.1, 10, 8), solid(0xffffff)); root.add(dotCore);
    addAnchor('前向激活 x →', new THREE.Vector3(-1.85, 1.55, 0.2), 'dl3d-soft-tag');
    addAnchor('损失 L', new THREE.Vector3(2.35, 1.6, 0.2), 'dl3d-soft-tag');
    addAnchor('梯度反向回传', new THREE.Vector3(0, 2.05, 0.5), 'dl3d-amber-tag');
    return {
      update(t) {
        for (const q of pulses) {
          const u = (t * q.speed + q.phase) % 1;
          q.sp.position.copy(q.curve.getPointAt(q.fwd ? u : 1 - u));
          q.sp.scale.setScalar(0.32 + 0.2 * Math.sin(u * Math.PI));
        }
        const u = (t * 0.1) % 1;
        const p = lossPts[Math.min(lossPts.length - 1, Math.floor(u * (lossPts.length - 1)))];
        dot.position.copy(p); dotCore.position.copy(p);
        setCaption('前向激活 → 输出损失 → 梯度沿计算图反向回传');
      },
    };
  }

  function buildOptimizer() {
    const surfY = (x, z) => -0.78 + 0.055 * x * x + 0.58 * z * z - 0.25 * Math.exp(-(x * x + z * z * 1.5) * 0.55) + 0.045 * Math.sin(x * 1.8) * Math.cos(z * 1.3);
    const NX = 28, NZ = 18;
    const pos = [], idx = [];
    for (let iz = 0; iz <= NZ; iz++) for (let ix = 0; ix <= NX; ix++) {
      const x = -3.1 + (ix / NX) * 6.2, z = -1.75 + (iz / NZ) * 3.5;
      pos.push(x, surfY(x, z), z);
    }
    for (let iz = 0; iz < NZ; iz++) for (let ix = 0; ix < NX; ix++) {
      const a = iz * (NX + 1) + ix, b = a + 1, c = a + NX + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx); geo.computeVertexNormals();
    const surf = mesh(geo, new THREE.MeshStandardMaterial({
      color: 0x0c5a55, emissive: 0x0a4a45, emissiveIntensity: 0.35, transparent: true, opacity: 0.34,
      roughness: 0.72, metalness: 0.12, side: THREE.DoubleSide, flatShading: true,
    }));
    root.add(surf);
    root.add(new THREE.LineSegments(new THREE.WireframeGeometry(geo), new THREE.LineBasicMaterial({
      color: 0x5ce6d1, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending,
    })));
    const specs = [
      { name: 'SGD', color: 0xffb347, f: (u) => ({ x: -2.7 + 2.7 * u, z: 1.25 * (1 - u) + 0.34 * Math.sin(u * 14) * (1 - u) }) },
      { name: 'Momentum', color: 0x36e0c2, off: 0.26, f: (u) => ({ x: -2.7 + 2.7 * u, z: 1.25 * Math.cos(u * Math.PI * 1.5) * (1 - u * 0.72) }) },
      { name: 'Adam', color: 0xb694ff, off: 0.52, f: (u) => ({ x: -2.7 + 2.7 * (1 - Math.pow(1 - u, 1.55)), z: 1.25 * (1 - u) * (1 - u) }) },
    ];
    const orbs = specs.map((s, i) => {
      const pts = [];
      for (let j = 0; j <= 44; j++) {
        const p = s.f(j / 44); pts.push(new THREE.Vector3(p.x, surfY(p.x, p.z) + 0.11, p.z));
      }
      root.add(line(pts, s.color, 0.78));
      const orb = mesh(new THREE.SphereGeometry(0.21, 16, 12), solid(s.color));
      const halo = glow(s.color, 1.35, 0.95);
      root.add(orb, halo);
      return { ...s, pts, orb, halo, idx: i };
    });
    const flag = mesh(new THREE.TorusGeometry(0.3, 0.035, 6, 32), basic(0xffd27a, 0.95));
    flag.rotation.x = Math.PI / 2; flag.position.set(0, surfY(0, 0) + 0.14, 0); root.add(flag);
    const flagGlow = glow(0xffd27a, 1.3, 0.5); flagGlow.position.copy(flag.position); root.add(flagGlow);
    addAnchor('起点', new THREE.Vector3(-2.7, 0.35, 1.55), 'dl3d-soft-tag');
    addAnchor('谷底', new THREE.Vector3(0, surfY(0, 0) + 0.55, 0), 'dl3d-amber-tag');
    return {
      update(t) {
        let lead = null, bestU = -1;
        for (const o of orbs) {
          const u = (t * 0.085 + (o.off || 0)) % 1;
          const p = o.f(u);
          const v = new THREE.Vector3(p.x, surfY(p.x, p.z) + 0.1, p.z);
          o.orb.position.copy(v); o.halo.position.copy(v);
          o.halo.material.opacity = 0.55 + 0.3 * Math.sin(t * 3 + o.idx);
          if (u > bestU) { bestU = u; lead = o.name; }
        }
        flag.scale.setScalar(1 + 0.12 * Math.sin(t * 2.2));
        setCaption(`SGD · Momentum · Adam 同时下山 · 当前领先：${lead}`);
      },
    };
  }

  function buildCnn() {
    const rnd = seededRandom(88);
    const cell = 0.4, gap = 0.455;
    const input = [];
    const vals = [];
    for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
      const v = clamp(0.08 + 0.78 * Math.exp(-Math.pow((c - 3.2) / 1.35, 2)) + 0.18 * Math.sin(r * 1.1 + c * 0.5), 0, 1);
      vals.push(v);
      const col = new THREE.Color(0x0b3c48).lerp(new THREE.Color(0x66e9d6), v);
      const tile = mesh(new THREE.BoxGeometry(cell, cell, 0.08), solid(col.getHex()));
      tile.position.set(-1.62 + (c - 3) * gap, (r - 3) * gap, 0);
      root.add(tile); input.push(tile);
    }
    // 垂直边缘卷积核
    const K = [[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]];
    const outVals = [];
    for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) {
      let s = 0;
      for (let kr = 0; kr < 3; kr++) for (let kc = 0; kc < 3; kc++) s += vals[(r + kr) * 7 + (c + kc)] * K[kr][kc];
      outVals.push(clamp(Math.abs(s) / 4.2, 0, 1));
    }
    const outTiles = [];
    const oCell = 0.25, oGap = 0.295;
    for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) {
      const v = outVals[r * 5 + c];
      const col = new THREE.Color(0x102c46).lerp(new THREE.Color(0x52f0d1), v);
      const tile = mesh(new THREE.BoxGeometry(oCell, oCell, 0.07), solid(col.getHex()));
      tile.position.set(1.72 + (c - 2) * oGap, (r - 2) * oGap, 0);
      root.add(tile); outTiles.push(tile);
    }
    const kernel = wire(new THREE.BoxGeometry(cell * 3 + 0.06, cell * 3 + 0.06, 0.28), 0xffc15e, 0.96);
    kernel.position.set(-1.62, 0, 0.28); root.add(kernel);
    const beam = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({
      color: 0xffc15e, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    root.add(beam);
    const scanGlow = glow(0xffc15e, 0.7, 0.6); root.add(scanGlow);
    addAnchor('输入 7×7', new THREE.Vector3(-1.62, 1.9, 0), 'dl3d-soft-tag');
    addAnchor('卷积核 3×3 滑动', kernel, 'dl3d-kernel-tag');
    addAnchor('输出特征图 5×5', new THREE.Vector3(1.72, -1.55, 0), 'dl3d-soft-tag');
    let lastStep = -1;
    return {
      update(t) {
        const step = Math.floor(t * 0.95) % 25;
        const r = Math.floor(step / 5), c = step % 5;
        const tx = -1.62 + (c - 2) * gap, ty = (r - 2) * gap;
        kernel.position.x += (tx - kernel.position.x) * 0.16;
        kernel.position.y += (ty - kernel.position.y) * 0.16;
        scanGlow.position.set(kernel.position.x, kernel.position.y, 0.32);
        outTiles.forEach((tile, i) => {
          const active = i === step;
          tile.scale.setScalar(active ? 1.34 : 1);
          tile.material.emissiveIntensity = active ? 1.25 : 0.38;
        });
        const ot = outTiles[step].position;
        beam.geometry.setFromPoints([
          new THREE.Vector3(kernel.position.x, kernel.position.y, 0.35),
          new THREE.Vector3(ot.x, ot.y, 0.22),
        ]);
        if (step !== lastStep) {
          lastStep = step;
          setCaption(`卷积核位置 (${r + 1}, ${c + 1}) · 局部响应写入输出特征图`);
        }
      },
    };
  }

  function buildAttention() {
    // v0.22.0：与 2D 注意力实验室共用同一份 5 词序列与真实 softmax 权重，支持分步联动高亮
    // v0.23.0：增加 Transformer 层栈（Embedding / Multi-Head / Residual+LN / FFN / Residual+LN / Next Token）与阶段时间线
    const tokens = ATTENTION_TOKENS.slice();
    const N = tokens.length;
    const weights = tokens.map((_, q) => attentionWeights(q, false));
    let forcedQuery = null;
    let activeStep = 'free';
    let lastStep = 'free';
    let trStep = '';
    let trTopWord = '';
    let trTopProb = 0;
    const STEP_TO_PHASE = { embed: 0, input: 0, mha: 1, qkv: 1, scores: 1, softmax: 1, addnorm1: 2, ffn: 3, addnorm2: 4, next: 5, output: 5 };
    let activePhase = -1;
    const phaseEl = document.createElement('div');
    phaseEl.className = 'dl3d-phasebar';
    phaseEl.setAttribute('aria-label', 'Transformer 阶段时间线');
    const phaseNames = ['嵌入', '多头注意力', '残差+LN', 'FFN', '残差+LN', '下一词'];
    phaseEl.innerHTML = phaseNames.map((n, i) => `<span data-ph="${i}" role="button" tabindex="0" title="点击跳到 2D 实验第 ${i + 1} 步"><i>${i + 1}</i>${n}</span>`).join('');
    const onPhaseClick = (ev) => {
      const item = ev.target.closest('[data-ph]');
      if (!item) return;
      try { window.dispatchEvent(new CustomEvent('sf-transformer-jump', { detail: { stepIndex: Number(item.dataset.ph) } })); } catch { /* ignore */ }
    };
    phaseEl.addEventListener('click', onPhaseClick);
    container.appendChild(phaseEl);
    const layerColors = [0x7fd8ff, 0x36e0c2, 0xffc15e, 0xb694ff];
    const layerNames = ['嵌入', '多头注意力', '残差+LN', 'FFN', '残差+LN', '下一词'];
    const layerGroup = new THREE.Group();
    root.add(layerGroup);
    const layerBlocks = layerNames.map((name, i) => {
      const x = (i - (layerNames.length - 1) / 2) * 1.02;
      const color = layerColors[i % layerColors.length];
      const box = mesh(new THREE.BoxGeometry(0.86, 0.22, 0.1), new THREE.MeshStandardMaterial({
        color, emissive: color, emissiveIntensity: 0.22, roughness: 0.32, metalness: 0.35,
        transparent: true, opacity: 0.3, depthWrite: false,
      }));
      box.position.set(x, 1.62, -1.45);
      layerGroup.add(box);
      const frame = wire(new THREE.BoxGeometry(0.88, 0.24, 0.12), color, 0.5);
      frame.position.copy(box.position); layerGroup.add(frame);
      const marker = new THREE.Object3D(); marker.position.set(x, 1.92, -1.45); root.add(marker);
      const anchor = addAnchor(layerNames[i], marker, 'dl3d-layer-tag');
      return { box, frame, anchor, color: new THREE.Color(color), target: new THREE.Color(color), baseOpacity: 0.26 };
    });
    const onAttentionSync = (ev) => {
      const d = (ev && ev.detail) || {};
      if (d.clear) {
        forcedQuery = null; activeStep = 'free'; lastQ = -1; lastStep = ''; trStep = ''; trTopWord = ''; activePhase = -1;
        return;
      }
      if (Number.isInteger(d.queryIdx) && d.queryIdx >= 0 && d.queryIdx < N) { forcedQuery = d.queryIdx; lastQ = -1; }
      if (typeof d.step === 'string' && d.step) { activeStep = d.step; lastStep = ''; trStep = ''; activePhase = STEP_TO_PHASE[d.step] ?? -1; }
    };
    const onTransformerSync = (ev) => {
      const d = (ev && ev.detail) || {};
      if (Number.isInteger(d.queryIdx) && d.queryIdx >= 0 && d.queryIdx < N) { forcedQuery = d.queryIdx; lastQ = -1; }
      if (typeof d.step === 'string' && d.step) { trStep = d.step; activeStep = d.step; lastStep = ''; activePhase = STEP_TO_PHASE[d.step] ?? -1; }
      if (typeof d.topWord === 'string') trTopWord = d.topWord;
      if (Number.isFinite(Number(d.topProb))) trTopProb = Number(d.topProb);
    };
    window.addEventListener('sf-attention-sync', onAttentionSync);
    window.addEventListener('sf-transformer-sync', onTransformerSync);
    const pillars = tokens.map((tok, i) => {
      const x = (i - (N - 1) / 2) * 1.02;
      const z = 0.62 * Math.cos((i - (N - 1) / 2) * 0.34) - 0.6;
      const h = 0.95;
      const m = mesh(new THREE.BoxGeometry(0.2, h, 0.2), solid(0x36e0c2));
      m.position.set(x, 0, z); root.add(m);
      const top = glow(0x36e0c2, 0.6, 0.55); top.position.set(x, h * 0.58, z); root.add(top);
      const baseRing = mesh(new THREE.TorusGeometry(0.28, 0.02, 5, 28), basic(0x36e0c2, 0.5));
      baseRing.rotation.x = Math.PI / 2; baseRing.position.set(x, -h * 0.55, z); root.add(baseRing);
      const marker = new THREE.Object3D(); marker.position.set(x, h * 0.95, z); root.add(marker);
      const a = addAnchor(tok, marker, 'dl3d-token-tag');
      return { tok, x, z, h, m, top, baseRing, anchor: a, color: new THREE.Color(0x36e0c2), targetColor: new THREE.Color(0x36e0c2) };
    });
    const beamGroup = new THREE.Group(); root.add(beamGroup);
    let beams = [], lastQ = -1;
    function rebuildBeams(q) {
      for (const b of beams) {
        beamGroup.remove(b.tube, ...b.pulses);
        try { b.tube.geometry.dispose(); b.tube.material.dispose(); } catch { /* ignore */ }
        b.pulses.forEach((p) => { try { p.material.dispose(); } catch { /* ignore */ } });
      }
      beams = [];
      for (let j = 0; j < N; j++) {
        if (j === q) continue;
        const w = weights[q][j];
        const a = new THREE.Vector3(pillars[q].x, pillars[q].h * 0.55, pillars[q].z);
        const b = new THREE.Vector3(pillars[j].x, pillars[j].h * 0.55, pillars[j].z);
        const mid = a.clone().lerp(b, 0.5);
        mid.y += 0.8 + w * 0.8;
        mid.z += 0.25;
        const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
        const tube = mesh(new THREE.TubeGeometry(curve, 26, 0.012 + w * 0.055, 5, false), new THREE.MeshBasicMaterial({
          color: w >= 0.3 ? 0x8fe8ff : 0xffc15e, transparent: true, opacity: 0.17 + w * 0.72,
          depthWrite: false, blending: THREE.AdditiveBlending,
        }));
        beamGroup.add(tube);
        const pulses = [0, 1].map((k) => {
          const sp = glow(0xfff1c9, 0.28 + w * 0.45, 0.9);
          beamGroup.add(sp);
          return sp;
        });
        beams.push({ tube, curve, pulses, w, phase: (j * 0.17) % 1 });
      }
    }
    return {
      update(t) {
        const q = forcedQuery != null ? forcedQuery : Math.floor(t / 3.0) % N;
        const stepMeta = ATTENTION_STEPS.find((st) => st.key === activeStep) || null;
        const beamsVisible = !['input', 'qkv', 'embed', 'mha'].includes(activeStep);
        beamGroup.visible = beamsVisible;
        if (q !== lastQ || activeStep !== lastStep) {
          lastQ = q; lastStep = activeStep;
          rebuildBeams(q);
          pillars.forEach((p, i) => {
            const isQuery = i === q && activeStep !== 'input';
            p.targetColor.setHex(isQuery ? 0xffc15e : 0x36e0c2);
            p.anchor.el.classList.toggle('is-query', isQuery);
            p.anchor.el.classList.toggle('is-step-focus', activeStep === 'qkv');
          });
          const top = weights[q].map((w, j) => ({ j, w })).filter((x) => x.j !== q).sort((a, b) => b.w - a.w).slice(0, 3);
          const phaseLabel = activePhase >= 0 ? phaseNames[activePhase] : (stepMeta ? stepMeta.label : '自由观察');
          const prefix = `${phaseLabel} · `;
          const tail = trStep === 'next' && trTopWord ? ` → 下一词「${trTopWord}」${Math.round(trTopProb * 100)}%` : '';
          setCaption(`${prefix}Query：${tokens[q]} → ${top.map((x) => `${tokens[x.j]} ${x.w.toFixed(2)}`).join(' · ')}${tail}`);
        }
        // v0.23.0：阶段时间线与 3D 层块高亮
        if (phaseEl) {
          [...phaseEl.children].forEach((el, i) => {
            el.classList.toggle('active', i === activePhase);
            el.classList.toggle('done', activePhase >= 0 && i < activePhase);
          });
        }
        layerBlocks.forEach((b, i) => {
          const on = i === activePhase || (activePhase < 0 && i === (stepMeta && stepMeta.key === 'output' ? 5 : 1));
          b.target.setHex(on ? 0xfff4d6 : b.color.getHex());
          b.box.material.color.lerp(b.target, 0.14);
          b.box.material.emissive.copy(b.box.material.color);
          b.box.material.emissiveIntensity = 0.22 + (on ? 0.72 + 0.18 * Math.sin(t * 3.2 + i) : 0);
          b.box.material.opacity = on ? 0.86 : 0.28;
          b.frame.material.opacity = on ? 0.95 : 0.36;
          b.box.scale.setScalar(on ? 1.08 : 1);
          b.anchor.el.classList.toggle('is-active', on);
        });
        pillars.forEach((p, i) => {
          p.color.lerp(p.targetColor, 0.12);
          p.m.material.color.copy(p.color); p.m.material.emissive.copy(p.color);
          p.top.material.color.copy(p.color);
          const isQ = i === q && activeStep !== 'input';
          const focusStep = activeStep === 'qkv' || activeStep === 'output';
          p.m.scale.setScalar(isQ ? 1.18 + 0.05 * Math.sin(t * 4) : (focusStep ? 1.04 : 1));
          p.top.material.opacity = isQ ? 0.95 : (activeStep === 'input' ? 0.72 : 0.38);
          p.baseRing.scale.setScalar(isQ ? 1.28 : 1);
          p.m.rotation.y = Math.sin(t * 0.8 + i) * 0.25;
        });
        const speed = activeStep === 'output' ? 0.42 : 0.26;
        for (const b of beams) {
          b.pulses.forEach((sp, k) => {
            const u = (t * (speed + k * 0.1) + b.phase) % 1;
            sp.position.copy(b.curve.getPointAt(u));
            sp.scale.setScalar((0.22 + b.w * 0.34) * (1 + 0.25 * Math.sin(u * Math.PI)));
          });
        }
      },
      dispose() {
        window.removeEventListener('sf-attention-sync', onAttentionSync);
        window.removeEventListener('sf-transformer-sync', onTransformerSync);
        try { phaseEl.removeEventListener('click', onPhaseClick); phaseEl.remove(); } catch { /* ignore */ }
      },
    };
  }

  function buildTraining() {
    const stages = [
      { name: '前向传播', color: 0x36e0c2, angle: -Math.PI / 2 },
      { name: '计算损失', color: 0xffc15e, angle: 0 },
      { name: '反向传播', color: 0xff7b6b, angle: Math.PI / 2 },
      { name: '参数更新', color: 0xb694ff, angle: Math.PI },
    ];
    const RX = 2.08, RY = 1.18, CY = 0.06;
    stages.forEach((st) => {
      const x = Math.cos(st.angle) * RX, y = CY + Math.sin(st.angle) * RY;
      const pedestal = mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.1, 20), solid(0x143b40));
      pedestal.rotation.x = Math.PI / 2; pedestal.position.set(x, y, -0.2); root.add(pedestal);
      const orb = mesh(new THREE.IcosahedronGeometry(0.29, 0), solid(st.color));
      orb.position.set(x, y, 0.04); root.add(orb);
      const ring = wire(new THREE.TorusGeometry(0.46, 0.022, 5, 32), st.color, 0.7);
      ring.position.set(x, y, 0.04); ring.rotation.x = 0.5; ring.rotation.y = 0.3; root.add(ring);
      const marker = new THREE.Object3D();
      marker.position.set(x + Math.cos(st.angle) * 0.34, y + Math.sin(st.angle) * 0.46, 0.1); root.add(marker);
      st.pedestal = pedestal; st.orb = orb; st.ring = ring;
      st.anchor = addAnchor(st.name, marker, 'dl3d-stage-tag');
    });
    const orbit = mesh(new THREE.TorusGeometry(RX, 0.03, 6, 96), basic(0x4adbc4, 0.45));
    orbit.scale.y = RY / RX; orbit.position.set(0, CY, -0.15); root.add(orbit);
    const pulses = [0, 1, 2, 3].map(() => { const sp = glow(0xe0fff8, 0.55, 0.95); root.add(sp); return sp; });
    const core = mesh(new THREE.SphereGeometry(0.23, 16, 12), solid(0xffd27a)); core.position.set(0, CY, 0.12); root.add(core);
    const coreGlow = glow(0xffd27a, 1.55, 0.42); coreGlow.position.set(0, CY, 0.05); root.add(coreGlow);
    // 批次数据流：从左向右穿过画面底部
    const batches = [0, 1, 2, 3, 4].map((i) => {
      const m = mesh(new THREE.BoxGeometry(0.23, 0.23, 0.23), solid(0x7fd8ff));
      root.add(m); return { m, i };
    });
    // 背景损失曲线：在环形流水线后方缓慢下降
    const lossPts = [];
    for (let i = 0; i <= 26; i++) {
      const u = i / 26;
      lossPts.push(new THREE.Vector3(-2.5 + u * 5.0, -1.55 + 1.05 * Math.pow(1 - u, 1.55), -2.35));
    }
    root.add(line(lossPts, 0xffd27a, 0.45));
    const lossDot = glow(0xffd27a, 0.52, 0.95); root.add(lossDot);
    const lossCore = mesh(new THREE.SphereGeometry(0.085, 8, 6), solid(0xffffff)); root.add(lossCore);
    return {
      update(t) {
        const active = Math.floor(t * 1.25) % 4;
        stages.forEach((st, i) => {
          const isOn = i === active;
          st.orb.scale.setScalar(isOn ? 1.28 + 0.08 * Math.sin(t * 6) : 1);
          st.orb.rotation.y = t * 0.5 + i; st.orb.rotation.x = t * 0.25 + i * 0.4;
          st.ring.rotation.z = t * 0.55 + i;
          st.ring.material.opacity = isOn ? 0.98 : 0.45;
          st.orb.material.emissiveIntensity = isOn ? 0.98 : 0.36;
          st.anchor.el.classList.toggle('is-active', isOn);
        });
        pulses.forEach((sp, i) => {
          const u = t * 0.5 + i * Math.PI / 2;
          sp.position.set(Math.cos(u) * RX, CY + Math.sin(u) * RY, 0.16);
          sp.scale.setScalar(0.4 + 0.14 * Math.sin(u * 2));
        });
        core.rotation.y = t * 0.65; core.rotation.x = t * 0.35;
        coreGlow.material.opacity = 0.34 + 0.14 * Math.sin(t * 2.4);
        batches.forEach(({ m, i }) => {
          const u = (t * 0.38 + i / 5) % 1;
          m.position.set(-3.4 + u * 6.8, -1.24 + 0.15 * Math.sin(u * Math.PI * 3), 1.15 - 0.25 * u);
          m.rotation.x = t + i; m.rotation.y = t * 0.6 + i;
          m.scale.setScalar(u > 0.9 ? Math.max(0.04, (1 - u) / 0.1) : 0.82 + 0.16 * Math.sin(u * Math.PI));
        });
        const u = (t * 0.11) % 1;
        const lp = lossPts[Math.min(lossPts.length - 1, Math.floor(u * (lossPts.length - 1)))];
        lossDot.position.copy(lp); lossCore.position.copy(lp);
        setCaption(`第 ${Math.floor(t * 1.25 / 4) + 1} 轮训练 · ${stages[active].name} · 损失下降中`);
      },
    };
  }

  function buildError() {
    const rnd = seededRandom(1907);
    const samples = [];
    for (let i = 0; i < 44; i++) {
      const pos = i % 2 === 0;
      const cx = (rnd() - 0.5) * 1.7;
      const x = (pos ? -0.34 : 0.34) + cx * 0.72;
      const y = (rnd() - 0.5) * 2.1;
      const z = (rnd() - 0.5) * 0.65;
      const color = pos ? 0x2fe0c0 : 0xff7b6b;
      const m = mesh(new THREE.SphereGeometry(0.085, 10, 8), solid(color));
      m.position.set(-1.62 + x, y, z); root.add(m);
      samples.push({ m, pos, x, y, z });
    }
    // 阈值平面
    const plane = mesh(new THREE.BoxGeometry(0.045, 2.45, 1.3), basic(0xffc15e, 0.17));
    root.add(plane);
    const planeEdge = wire(new THREE.BoxGeometry(0.05, 2.45, 1.3), 0xffc15e, 0.95); root.add(planeEdge);
    const planeGlow = glow(0xffc15e, 1.1, 0.45); root.add(planeGlow);
    const planeMarker = new THREE.Object3D(); root.add(planeMarker);
    addAnchor('决策阈值', planeMarker, 'dl3d-amber-tag dl3d-threshold-tag');
    addAnchor('样本云：绿=正类 · 红=负类', new THREE.Vector3(-1.62, 1.55, 0), 'dl3d-soft-tag dl3d-cloud-tag');
    // 2×2 柱状矩阵
    const base = mesh(new THREE.BoxGeometry(1.62, 0.06, 1.1), solid(0x0f3a3f));
    base.position.set(1.8, -1.22, 0); root.add(base);
    root.add(wire(new THREE.BoxGeometry(1.62, 0.06, 1.1), 0x4fd8c4, 0.55).translateX(1.8).translateY(-1.22));
    const barDefs = [
      { key: 'TP', color: 0x2fe0c0, label: 'TP 真正例', col: 0, row: 0 },
      { key: 'FP', color: 0xff7b6b, label: 'FP 假正例', col: 1, row: 0 },
      { key: 'FN', color: 0xffc15e, label: 'FN 假负例', col: 0, row: 1 },
      { key: 'TN', color: 0x6ab8ff, label: 'TN 真负例', col: 1, row: 1 },
    ];
    const bars = barDefs.map((d) => {
      const m = mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), solid(d.color));
      const x = 1.8 + (d.col ? 0.43 : -0.43), z = d.row ? -0.34 : 0.34;
      m.position.set(x, -1.16, z);
      root.add(m);
      const gl = glow(d.color, 0.7, 0.5); root.add(gl);
      const marker = new THREE.Object3D(); marker.position.set(x, -0.6, z); root.add(marker);
      const anchor = addAnchor(d.label, marker, `dl3d-matrix-tag dl3d-${d.key.toLowerCase()}`);
      return { ...d, m, gl, marker, anchor, x, z };
    });
    let cache = '';
    return {
      update(t) {
        const th = Math.sin(t * 0.55) * 1.25;
        const planeX = -1.62 + th;
        plane.position.x = planeX; planeEdge.position.x = planeX; planeGlow.position.set(planeX, 0, 0.12);
        planeMarker.position.set(planeX, 1.36, 0);
        let tp = 0, fp = 0, fn = 0, tn = 0;
        for (const s of samples) {
          const predPos = s.x < th;
          const wrong = predPos !== s.pos;
          s.m.scale.setScalar(wrong ? 1.35 + 0.12 * Math.sin(t * 6 + s.y * 4) : 0.92);
          s.m.material.emissiveIntensity = wrong ? 0.85 : 0.32;
          if (s.pos && predPos) tp++; else if (!s.pos && predPos) fp++; else if (s.pos && !predPos) fn++; else tn++;
        }
        const counts = { TP: tp, FP: fp, FN: fn, TN: tn };
        const heights = [];
        for (const b of bars) {
          const cnt = counts[b.key];
          const h = 0.15 + cnt * 0.086;
          heights.push(h);
          b.m.scale.y = h / 0.3;
          b.m.position.y = -1.19 + h / 2;
          b.gl.position.set(b.x, b.m.position.y + h * 0.2, b.z);
          b.gl.material.opacity = 0.35 + 0.18 * Math.sin(t * 2.5 + b.col + b.row);
          b.marker.position.set(b.x, -1.19 + h + 0.2, b.z);
          setAnchor(b.anchor, `${b.label.split(' ')[0]} ${cnt}`);
        }
        const total = tp + fp + fn + tn || 1;
        const acc = (tp + tn) / total;
        const f1 = tp * 2 / Math.max(1, 2 * tp + fp + fn);
        const text = `阈值 ${th >= 0 ? '+' : ''}${th.toFixed(2)} · 准确率 ${(acc * 100).toFixed(0)}% · F1 ${f1.toFixed(2)}`;
        if (text !== cache) { cache = text; setCaption(text); }
      },
    };
  }

  const builders = [buildMlp, buildBackprop, buildOptimizer, buildCnn, buildAttention, buildTraining, buildError];
  let impl;
  try {
    impl = (builders[idx] || builders[0])();
  } catch (e) {
    try { renderer.dispose(); } catch { /* ignore */ }
    container.replaceChildren();
    delete container.dataset.dl3dMounted;
    container.classList.add('dl-3d-failed');
    return { ok: false, dispose() {} };
  }

  // ---------- 视角与交互：Three.js 官方 OrbitControls ----------
  const START_YAW = 0.12, START_PITCH = 0.12;
  const orbitTarget = new THREE.Vector3(0, -0.06, 0);
  let orbit = null;

  function orbitState() {
    if (!orbit) return { yaw: START_YAW, pitch: START_PITCH };
    return {
      yaw: -orbit.getAzimuthalAngle(),
      pitch: Math.PI / 2 - orbit.getPolarAngle(),
    };
  }
  function setOrbitView(yaw, pitch) {
    const r = baseDistance;
    const phi = clamp(Math.PI / 2 - pitch, Math.PI / 2 - 0.42, Math.PI / 2 + 0.32);
    const theta = -yaw;
    camera.position.set(
      r * Math.sin(phi) * Math.sin(theta),
      orbitTarget.y + r * Math.cos(phi),
      r * Math.sin(phi) * Math.cos(theta),
    );
    camera.lookAt(orbitTarget);
  }
  function resize() {
    if (disposed) return;
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    if (w === width && h === height) return;
    width = w; height = h;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    if (postfx) postfx.resize(w, h);
    camera.aspect = Math.max(0.3, w / h);
    camera.updateProjectionMatrix();
    const asp = w / h;
    baseDistance = asp >= 1.8 ? 7.55 : asp >= 1.3 ? 8.3 : 10.1;
    if (orbit) {
      const st = orbitState();
      const prevDamping = orbit.enableDamping;
      orbit.enableDamping = false;
      setOrbitView(st.yaw, st.pitch);
      orbit.update();
      orbit.enableDamping = prevDamping;
    }
  }
  function attachPostFx() {
    if (postfx || postfxPending || disposed) return;
    postfxPending = true;
    attachBloom({ THREE, renderer, scene, camera, strength: 0.34, radius: 0.48, threshold: 0.58 }).then((ctrl) => {
      postfxPending = false;
      if (!ctrl) return;
      if (disposed || !container.isConnected) { ctrl.dispose(); return; }
      postfx = ctrl;
      postfx.resize(width, height);
    }).catch(() => { postfxPending = false; });
  }
  resize();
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

  orbit = new OrbitControls(camera, canvas);
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.085;
  orbit.enablePan = false;
  orbit.enableZoom = false;
  orbit.rotateSpeed = 0.65;
  orbit.autoRotate = playing;
  orbit.autoRotateSpeed = (meta.spin || 0.03) / (2 * Math.PI / 60);
  orbit.minPolarAngle = Math.PI / 2 - 0.42;
  orbit.maxPolarAngle = Math.PI / 2 + 0.32;
  orbit.target.copy(orbitTarget);
  setOrbitView(START_YAW, START_PITCH);
  orbit.update();
  orbit.saveState();
  // 保留移动端页面纵向滚动：横向拖动仍由 OrbitControls 旋转，纵向手势交还浏览器
  canvas.style.touchAction = 'pan-y';

  const onControlClick = (ev) => {
    const btn = ev.target.closest('[data-dl3d-act]');
    if (!btn) return;
    const act = btn.dataset.dl3dAct;
    if (act === 'play') {
      playing = !playing;
      playBtn.textContent = playing ? '暂停' : '播放';
      playBtn.classList.toggle('is-paused', !playing);
      orbit.autoRotate = playing;
    } else if (act === 'reset') {
      orbit.enableDamping = false;
      setOrbitView(START_YAW, START_PITCH);
      orbit.update();
      orbit.enableDamping = true;
    }
  };
  controls.addEventListener('click', onControlClick);

  attachPostFx();
  // ---------- 动画循环 ----------
  function animate(now) {
    if (disposed) return;
    raf = requestAnimationFrame(animate);
    if (document.hidden || !onScreen) { lastTime = now; return; }
    const dt = Math.max(0, Math.min(0.05, (now - lastTime) / 1000 || 0.016));
    lastTime = now;
    if (playing) elapsed += dt;
    orbit.autoRotate = playing;
    orbit.update(dt);
    try { impl.update(elapsed, dt); } catch { /* keep scene alive */ }
    if (postfx) postfx.render(); else renderer.render(scene, camera);
    updateAnchors();
  }
  impl.update(0, 0);
  if (postfx) postfx.render(); else renderer.render(scene, camera);
  updateAnchors();
  lastTime = performance.now();
  raf = requestAnimationFrame(animate);

  const inst = {
    ok: true,
    canvas,
    getState: () => ({ playing, elapsed, ...orbitState(), idx }),
    play: () => { if (!playing) { playing = true; if (orbit) orbit.autoRotate = true; playBtn.textContent = '暂停'; playBtn.classList.remove('is-paused'); } },
    pause: () => { if (playing) { playing = false; if (orbit) orbit.autoRotate = false; playBtn.textContent = '播放'; playBtn.classList.add('is-paused'); } },
    dispose() {
      if (disposed) return;
      disposed = true;
      try { impl.dispose?.(); } catch { /* ignore */ }
      cancelAnimationFrame(raf);
      activeInstances.delete(inst);
      try { ro?.disconnect(); } catch { /* ignore */ }
      try { screenObserver?.disconnect(); } catch { /* ignore */ }
      window.removeEventListener('resize', resize);
      orbit?.dispose();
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
      try { glowTex?.dispose(); } catch { /* ignore */ }
      try { renderer.dispose(); } catch { /* ignore */ }
      try { renderer.forceContextLoss(); } catch { /* ignore */ }
      container.replaceChildren();
      delete container.dataset.dl3dMounted;
      try { delete container._dl3dCtrl; } catch { container._dl3dCtrl = null; }
    },
  };
  activeInstances.add(inst);
  container._dl3dCtrl = inst;
  return inst;
}