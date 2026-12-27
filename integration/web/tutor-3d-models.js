/* 学习不通 StudyFlow · v0.13.0 知识星盘：按章节知识形态区分的 3D 节点模型
   每个知识点有独立造型（神经元 / 多层感知机 / 损失曲面 / 反向传播 / 梯度下行 / 优化器陀螺 /
   正则化笼 / 卷积网格 / CNN 金字塔 / 序列链环 / 注意力射线 / 训练循环 / 数据管道 / 混淆矩阵 / 部署舱）
   颜色：核心晶体颜色 = 掌握状态；外圈结构与饰件颜色 = 所属章节。 */

export const CHAPTER_COLORS = [0x36e0c2, 0xffc15e, 0xff8a4c, 0x6bc7ff, 0xb694ff, 0x7fa8ff, 0xff9ac2];
export const CHAPTER_NAMES = ['感知机与 MLP', '损失与反向传播', '优化器与正则化', 'CNN 卷积', '序列与注意力', '训练落地', '评估与部署'];

export const NODE_ARCHETYPE = {
  n1: { kind: 'neuron', label: '神经元' },
  n2: { kind: 'mlp', label: '多层感知机' },
  n3: { kind: 'loss', label: '损失曲面' },
  n4: { kind: 'backprop', label: '反向传播' },
  n5: { kind: 'descent', label: '梯度下降' },
  n6: { kind: 'gyro', label: '优化器陀螺' },
  n7: { kind: 'dropout', label: '正则化笼' },
  n8: { kind: 'conv', label: '卷积网格' },
  n9: { kind: 'pyramid', label: 'CNN 金字塔' },
  n10: { kind: 'sequence', label: '序列链环' },
  n11: { kind: 'attention', label: '注意力射线' },
  n12: { kind: 'loop', label: '训练循环' },
  n13: { kind: 'pipeline', label: '数据管道' },
  n14: { kind: 'matrix', label: '混淆矩阵' },
  n15: { kind: 'deploy', label: '部署舱' },
};

export function archetypeFor(node) {
  return NODE_ARCHETYPE[node.id] || { kind: `lesson-${Number(node.lesson) || 0}`, label: CHAPTER_NAMES[Number(node.lesson) || 0] || '知识点' };
}

function seeded(seed) {
  let s = (seed >>> 0) || 20261227;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function buildNodeArchetype(THREE, node, opts = {}) {
  const { r = 0.28, state = 'todo', stateColor = 0x19c79b, chapterColor = 0x36e0c2, glowTex = null, hash = 0 } = opts;
  const arch = archetypeFor(node);
  const kind = arch.kind;
  const accent = chapterColor;
  const soft = state === 'todo' ? 0.42 : state === 'learning' ? 0.84 : 0.92;
  const rnd = seeded(hash);
  const group = new THREE.Group();
  const basic = (color, opacity = 0.8, additive = true) => new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: opacity * soft, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const solid = (color, opacity = 1) => new THREE.MeshStandardMaterial({
    color, emissive: color, emissiveIntensity: state === 'todo' ? 0.12 : 0.32,
    roughness: 0.28, metalness: 0.28, transparent: true, opacity,
  });
  const wire = (geo, color, opacity = 0.6) => new THREE.LineSegments(
    new THREE.EdgesGeometry(geo),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: opacity * soft, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  const lineFrom = (points, color, opacity = 0.6, closed = false) => {
    const arr = points.concat(closed ? [points[0]] : []);
    return new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(arr),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: opacity * soft, depthWrite: false, blending: THREE.AdditiveBlending })
    );
  };
  const glow = (color, size, opacity = 0.7) => {
    if (!glowTex) return null;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity: opacity * soft, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.scale.setScalar(size);
    return sp;
  };

  // ---------- 核心晶体：不同章节采用不同几何轮廓 ----------
  let coreGeo;
  if (kind === 'dropout' || kind === 'conv' || kind === 'matrix') coreGeo = new THREE.BoxGeometry(r * 1.15, r * 1.15, r * 1.15);
  else if (kind === 'pyramid' || kind === 'gyro' || kind === 'attention') coreGeo = new THREE.OctahedronGeometry(r * 1.08, 0);
  else if (kind === 'deploy') coreGeo = new THREE.DodecahedronGeometry(r * 1.02, 0);
  else coreGeo = new THREE.IcosahedronGeometry(r, 0);
  const core = new THREE.Mesh(coreGeo, new THREE.MeshPhysicalMaterial({
    color: stateColor, emissive: stateColor,
    emissiveIntensity: state === 'todo' ? 0.28 : state === 'learning' ? 0.46 : 0.36,
    roughness: 0.17, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05,
    envMapIntensity: 1.45, flatShading: true,
  }));
  group.add(core);
  const inner = new THREE.Mesh(
    new THREE.SphereGeometry(r * 0.38, 14, 10),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: state === 'todo' ? 0.36 : 0.58, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  core.add(inner);

  let tick = () => {};

  if (kind === 'neuron') {
    // 神经元：树突射线 + 突触小珠，输入信号向胞体汇聚
    const tips = [];
    for (let i = 0; i < 7; i++) {
      const th = (i / 7) * Math.PI * 2 + 0.3;
      const el = i % 2 ? 0.45 : -0.35;
      const rr = r * (1.75 + (i % 3) * 0.16);
      const end = new THREE.Vector3(Math.cos(th) * rr, el * r * 1.25, Math.sin(th) * rr);
      const start = end.clone().normalize().multiplyScalar(r * 1.02);
      group.add(lineFrom([start, end], i % 2 ? accent : 0xffffff, 0.52));
      const bead = new THREE.Mesh(new THREE.SphereGeometry(r * 0.12, 8, 6), solid(i % 2 ? accent : 0xffffff));
      bead.position.copy(end);
      group.add(bead);
      tips.push({ bead, end, start, th });
    }
    const inputs = new THREE.Group();
    group.add(inputs);
    tick = (t) => {
      inputs.rotation.y = t * 0.35;
      for (const s of tips) {
        const a = 0.16 * Math.max(0, 1 - ((t * 0.45 + s.th) % 1) * 1.6);
        s.bead.position.lerpVectors(s.end, s.start, a);
      }
    };
  } else if (kind === 'mlp') {
    // 多层感知机：三层小圆点 + 层间连线 + 前向脉冲
    const layers = [3, 4, 2];
    const pts = [];
    const xs = [-r * 1.15, 0, r * 1.15];
    layers.forEach((count, li) => {
      const arr = [];
      for (let i = 0; i < count; i++) {
        const y = (i - (count - 1) / 2) * r * 0.55;
        const z = (i % 2 ? 1 : -1) * r * 0.14;
        const m = new THREE.Mesh(new THREE.SphereGeometry(r * 0.13, 8, 6), solid(li === 0 ? 0x8fe8ff : li === 2 ? 0xffd06a : accent));
        m.position.set(xs[li], y, z);
        group.add(m);
        arr.push(m);
      }
      pts.push(arr);
    });
    for (let li = 0; li < 2; li++) {
      const segs = [];
      pts[li].forEach((a) => pts[li + 1].forEach((b) => segs.push(a.position.clone(), b.position.clone())));
      group.add(lineFrom(segs, accent, 0.26));
    }
    const pulses = [0, 1, 2, 3, 4].map((i) => {
      const p = glow(0x9ffff0, r * 0.75, 0.8) || new THREE.Mesh(new THREE.SphereGeometry(r * 0.07, 6, 5), basic(0x9ffff0, 0.9));
      group.add(p);
      return { p, phase: i / 5 };
    });
    tick = (t) => {
      for (const q of pulses) {
        const u = (t * 0.45 + q.phase) % 1;
        const a = q.p.position;
        if (u < 0.5) {
          const k = u / 0.5;
          a.set(-r * 1.15, (Math.sin(q.phase * 31) * 0.55) * r, 0).lerp(new THREE.Vector3(0, Math.cos(q.phase * 17) * 0.75 * r, 0), k);
        } else {
          const k = (u - 0.5) / 0.5;
          a.set(0, Math.cos(q.phase * 17) * 0.75 * r, 0).lerp(new THREE.Vector3(r * 1.15, (q.phase > 0.5 ? 0.25 : -0.25) * r, 0), k);
        }
      }
      pts.forEach((arr, li) => arr.forEach((m, i) => m.scale.setScalar(1 + 0.18 * Math.sin(t * 3 + li * 0.8 + i * 0.5))));
    };
  } else if (kind === 'loss') {
    // 损失曲面：U 形损失曲线 + 沿曲线滑向谷底的光点
    const curvePts = [];
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-r * 1.55, -r * 0.15, 0),
      new THREE.Vector3(-r * 0.8, -r * 0.85, 0),
      new THREE.Vector3(0, -r * 1.25, 0),
      new THREE.Vector3(r * 0.8, -r * 0.85, 0),
      new THREE.Vector3(r * 1.55, -r * 0.15, 0),
    ]);
    for (let i = 0; i <= 28; i++) curvePts.push(curve.getPoint(i / 28));
    group.add(lineFrom(curvePts, accent, 0.72));
    const dot = new THREE.Mesh(new THREE.SphereGeometry(r * 0.16, 10, 8), solid(0xffffff));
    const spark = glow(accent, r * 1.1, 0.85);
    group.add(dot); if (spark) group.add(spark);
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(r * 0.13, r * 0.36, 8), solid(accent));
    arrow.position.set(0, -r * 0.95, 0); arrow.rotation.x = Math.PI; group.add(arrow);
    tick = (t) => {
      const u = 0.5 + 0.44 * Math.sin(t * 0.9);
      const p = curve.getPoint(u);
      dot.position.copy(p); if (spark) spark.position.copy(p);
      arrow.position.y = -r * 0.95 - r * 0.12 * Math.abs(Math.sin(t * 2.2));
    };
  } else if (kind === 'backprop') {
    // 反向传播：双层弧线箭头 + 逆向回流的梯度光珠
    const arcGeo = new THREE.TorusGeometry(r * 1.55, r * 0.035, 5, 22, Math.PI * 1.32);
    const arcA = new THREE.Mesh(arcGeo, basic(accent, 0.8));
    const arcB = new THREE.Mesh(arcGeo, basic(0xffffff, 0.55));
    arcA.rotation.set(0.55, 0.2, 0.3); arcB.rotation.set(-0.62, 1.65, -0.4);
    group.add(arcA, arcB);
    const headGeo = new THREE.ConeGeometry(r * 0.13, r * 0.34, 7);
    const h1 = new THREE.Mesh(headGeo, solid(accent));
    h1.position.set(r * 1.45, -r * 0.15, r * 0.42); h1.rotation.z = -1.3; group.add(h1);
    const h2 = new THREE.Mesh(headGeo, solid(0xffffff));
    h2.position.set(-r * 0.6, r * 1.28, -r * 0.5); h2.rotation.z = 1.8; group.add(h2);
    const beads = [0, 1, 2].map((i) => {
      const b = new THREE.Mesh(new THREE.SphereGeometry(r * 0.11, 8, 6), solid(i === 0 ? 0xffffff : accent));
      group.add(b); return { b, phase: i / 3 };
    });
    tick = (t) => {
      arcA.rotation.z = 0.3 + Math.sin(t * 0.55) * 0.15;
      arcB.rotation.z = -0.4 - Math.sin(t * 0.55) * 0.15;
      for (const q of beads) {
        const u = (t * 0.28 + q.phase) % 1;
        const ang = Math.PI * 1.3 * (1 - u) + 0.2;
        q.b.position.set(Math.cos(ang) * r * 1.55 * Math.cos(0.55), Math.sin(ang) * r * 1.55, Math.cos(ang) * r * 1.55 * Math.sin(0.55) * 0.8);
      }
    };
  } else if (kind === 'descent') {
    // 梯度下降：螺旋下行的台阶小晶体，越走越小、越靠近谷底
    const steps = [];
    for (let i = 0; i < 6; i++) {
      const ang = i * 1.05;
      const rr = r * (1.95 - i * 0.23);
      const y = r * (1.05 - i * 0.4);
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(r * (0.17 - i * 0.014), 0), solid(i % 2 ? accent : 0xffffff));
      m.position.set(Math.cos(ang) * rr, y, Math.sin(ang) * rr);
      group.add(m); steps.push({ m, base: m.position.clone(), i });
    }
    const spiral = [];
    for (let i = 0; i <= 36; i++) {
      const k = i / 36;
      spiral.push(new THREE.Vector3(Math.cos(k * 6.3) * r * (1.95 - k * 1.15), r * (1.05 - k * 2.0), Math.sin(k * 6.3) * r * (1.95 - k * 1.15)));
    }
    group.add(lineFrom(spiral, accent, 0.35));
    const runner = new THREE.Mesh(new THREE.SphereGeometry(r * 0.13, 8, 6), solid(0xffffff));
    const runnerGlow = glow(accent, r * 1.1, 0.8);
    group.add(runner); if (runnerGlow) group.add(runnerGlow);
    tick = (t) => {
      const k = (t * 0.12) % 1;
      const ang = k * 6.3; const rr = r * (1.95 - k * 1.15);
      const p = new THREE.Vector3(Math.cos(ang) * rr, r * (1.05 - k * 2.0), Math.sin(ang) * rr);
      runner.position.copy(p); if (runnerGlow) runnerGlow.position.copy(p);
      for (const s of steps) s.m.rotation.x = t * 0.3 + s.i;
    };
  } else if (kind === 'gyro') {
    // 优化器：双轴陀螺仪圆环反向旋转，动量与自适应步长
    const r1 = new THREE.Mesh(new THREE.TorusGeometry(r * 1.55, r * 0.045, 6, 48), basic(accent, 0.82));
    const r2 = new THREE.Mesh(new THREE.TorusGeometry(r * 1.86, r * 0.03, 6, 48), basic(0xffffff, 0.58));
    r1.rotation.x = Math.PI / 2.3; r2.rotation.x = 0.35; r2.rotation.y = 1.1;
    group.add(r1, r2);
    const beads = [0, 1].map((i) => {
      const b = new THREE.Mesh(new THREE.SphereGeometry(r * 0.12, 8, 6), solid(i ? 0xffffff : 0xffd27a));
      group.add(b); return b;
    });
    tick = (t) => {
      r1.rotation.z = t * 0.8; r2.rotation.z = -t * 0.55;
      beads[0].position.set(Math.cos(t * 1.1) * r * 1.55, Math.sin(t * 1.1) * r * 1.25, Math.sin(t * 1.1) * r * 0.5);
      beads[1].position.set(Math.cos(-t * 0.7 + 1.5) * r * 1.86, Math.sin(t * 0.5) * r * 0.55, Math.sin(-t * 0.7 + 1.5) * r * 1.65);
    };
  } else if (kind === 'dropout') {
    // 正则化：围住晶体的阻尼笼 + 随机被“丢弃”又恢复的小方块
    group.add(wire(new THREE.BoxGeometry(r * 2.15, r * 2.15, r * 2.15), accent, 0.55));
    const cubes = [0, 1, 2, 3].map((i) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(r * 0.26, r * 0.26, r * 0.26), solid(i % 2 ? accent : 0xffffff));
      group.add(m); return { m, i, a: i * 1.57 + 0.4 };
    });
    tick = (t) => {
      for (const c of cubes) {
        const a = c.a + t * 0.25;
        const drop = Math.sin(t * 1.8 + c.i * 1.4) > 0.45 ? 0.15 : 1;
        c.m.position.set(Math.cos(a) * r * 1.95, Math.sin(a * 1.3) * r * 1.35 - (drop < 0.5 ? r * 0.8 : 0), Math.sin(a) * r * 1.95);
        c.m.scale.setScalar(drop);
      }
    };
  } else if (kind === 'conv') {
    // 卷积：3×3 输入网格 + 滑动卷积核窗口
    const grid = new THREE.Group();
    grid.position.set(0, 0, -r * 1.05);
    const cell = r * 0.56;
    const vals = [0.15, 0.28, 0.5, 0.44, 0.6, 0.74, 0.5, 0.7, 0.92];
    vals.forEach((v, i) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(cell * 0.86, cell * 0.86, r * 0.1), solid(new THREE.Color(0x174a55).lerp(new THREE.Color(accent), v)));
      m.position.set(((i % 3) - 1) * cell, (1 - Math.floor(i / 3)) * cell, 0);
      grid.add(m);
    });
    group.add(grid);
    const kernel = wire(new THREE.BoxGeometry(cell * 1.9, cell * 1.9, r * 0.36), 0xffd27a, 0.95);
    kernel.position.z = -r * 0.95; group.add(kernel);
    const beamPts = [new THREE.Vector3(), new THREE.Vector3()];
    const beam = lineFrom(beamPts, 0xffc15e, 0.7);
    group.add(beam);
    const out = new THREE.Mesh(new THREE.PlaneGeometry(cell * 0.62, cell * 0.62), basic(0xffd27a, 0.9, false));
    out.position.set(r * 1.32, r * 0.55, r * 0.7); out.rotation.y = -0.35; group.add(out);
    tick = (t) => {
      const k = Math.floor(t * 0.85) % 4;
      const pos = [[-1, 1], [0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0]][k];
      const tx = pos[0] * cell, ty = pos[1] * cell;
      kernel.position.x += (tx - kernel.position.x) * 0.12;
      kernel.position.y += (ty - kernel.position.y) * 0.12;
      beam.geometry.setFromPoints([kernel.position.clone().setZ(-r * 0.8), out.position.clone()]);
      out.scale.setScalar(1 + 0.2 * Math.sin(t * 3.2));
    };
  } else if (kind === 'pyramid') {
    // CNN：三层逐渐缩小的特征图框架，逐层抽象
    const frames = [[r * 2.3, r * 1.65], [r * 1.55, r * 1.1], [r * 0.95, r * 0.66]].map(([w, h], i) => {
      const f = wire(new THREE.BoxGeometry(w, h, r * 0.08), i === 1 ? 0xffffff : accent, 0.8 - i * 0.12);
      f.position.z = -r * (1.35 - i * 0.62);
      group.add(f); return { f, i };
    });
    const corners = [0, 1, 2].map((i) => {
      const b = new THREE.Mesh(new THREE.SphereGeometry(r * 0.09, 7, 5), solid(i === 1 ? 0xffffff : accent));
      group.add(b); return b;
    });
    tick = (t) => {
      frames.forEach(({ f, i }, k) => {
        const s = 1 + 0.035 * Math.sin(t * 1.8 - i * 0.8);
        f.scale.setScalar(s);
        f.position.z = -r * (1.35 - i * 0.62) + r * 0.08 * Math.sin(t * 1.4 - i * 0.7);
        corners[k].position.set((k === 1 ? -1 : 1) * r * (1.05 - k * 0.3), r * (0.2 + k * 0.15) * Math.sin(t * 2 + k), f.position.z + r * 0.08);
      });
    };
  } else if (kind === 'sequence') {
    // RNN / LSTM：三枚链环 + 循环流动的隐藏状态光珠
    const centers = [0, 1, 2].map((i) => {
      const a = i * Math.PI * 2 / 3 - Math.PI / 2;
      return new THREE.Vector3(Math.cos(a) * r * 1.42, Math.sin(a) * r * 1.28, Math.sin(a * 2) * r * 0.35);
    });
    centers.forEach((c, i) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.46, r * 0.07, 6, 24), basic(i === 0 ? 0xffffff : accent, 0.74));
      ring.position.copy(c); ring.rotation.y = 0.45; group.add(ring);
    });
    group.add(lineFrom(centers, accent, 0.45, true));
    const bead = new THREE.Mesh(new THREE.SphereGeometry(r * 0.14, 8, 6), solid(0xffffff));
    const spark = glow(accent, r * 1.1, 0.8);
    group.add(bead); if (spark) group.add(spark);
    tick = (t) => {
      const u = (t * 0.22) % 1;
      const seg = Math.floor(u * 3) % 3; const k = (u * 3) % 1;
      const a = centers[seg], b = centers[(seg + 1) % 3];
      const p = a.clone().lerp(b, k);
      const dir = b.clone().sub(a).normalize();
      p.x += -dir.y * Math.sin(k * Math.PI) * r * 0.45;
      p.y += dir.x * Math.sin(k * Math.PI) * r * 0.45;
      bead.position.copy(p); if (spark) spark.position.copy(p);
    };
  } else if (kind === 'attention') {
    // 注意力：三束 Q/K/V 射线 + 脉动权重光点
    const rays = [];
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2 / 3 + 0.25;
      const end = new THREE.Vector3(Math.cos(a) * r * 2.05, Math.sin(a) * r * 1.65, Math.sin(a * 2) * r * 0.5);
      const start = end.clone().normalize().multiplyScalar(r * 1.05);
      group.add(lineFrom([start, end], i === 0 ? 0xffd27a : accent, 0.7));
      const tip = new THREE.Mesh(new THREE.SphereGeometry(r * 0.19, 9, 7), solid(i === 0 ? 0xffd27a : i === 1 ? 0xffffff : accent));
      tip.position.copy(end); group.add(tip);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(r * 0.09, 7, 5), solid(0xffffff));
      group.add(dot); rays.push({ tip, dot, start, end, i });
    }
    tick = (t) => {
      for (const q of rays) {
        const u = (t * (0.28 + q.i * 0.06) + q.i * 0.3) % 1;
        q.dot.position.copy(q.start).lerp(q.end, u);
        q.tip.scale.setScalar(1 + 0.3 * Math.sin(t * 2.8 + q.i * 1.5));
      }
    };
  } else if (kind === 'loop') {
    // 训练循环：四个阶段方块 + 环形轨道与循环光点
    const R = r * 1.72;
    const loop = new THREE.Mesh(new THREE.TorusGeometry(R, r * 0.028, 5, 60), basic(accent, 0.45));
    loop.rotation.x = Math.PI / 2.15; group.add(loop);
    const stages = [0, 1, 2, 3].map((i) => {
      const a = i * Math.PI / 2 + Math.PI / 4;
      const m = new THREE.Mesh(new THREE.BoxGeometry(r * 0.34, r * 0.34, r * 0.34), solid(i === 0 ? 0x9effea : i === 1 ? 0xffd27a : i === 2 ? accent : 0xffffff));
      m.position.set(Math.cos(a) * R, Math.sin(a) * r * 1.18, Math.sin(a) * R * 0.85);
      group.add(m); return { m, a };
    });
    const bead = new THREE.Mesh(new THREE.SphereGeometry(r * 0.15, 8, 6), solid(0xffffff));
    const spark = glow(accent, r * 1.2, 0.85);
    group.add(bead); if (spark) group.add(spark);
    tick = (t) => {
      const u = t * 0.35;
      const x = Math.cos(u) * R, y = Math.sin(u) * r * 1.18, z = Math.sin(u) * R * 0.85;
      bead.position.set(x, y, z); if (spark) spark.position.copy(bead.position);
      stages.forEach(({ m }, i) => { m.rotation.x = t * 0.25 + i; m.scale.setScalar(1 + 0.22 * Math.max(0, Math.cos(u - (i * Math.PI / 2 + Math.PI / 4)))); });
    };
  } else if (kind === 'pipeline') {
    // 数据管道：三层数据盘 + 三根指标柱
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8, r * 0.8, r * 0.17, 20), basic(i === 0 ? 0xffffff : accent, 0.45, false));
      c.position.set(-r * 0.25, -r * (1.05 + i * 0.34), r * 0.25); group.add(c);
    }
    const bars = [0, 1, 2].map((i) => {
      const h = r * (0.5 + i * 0.32);
      const m = new THREE.Mesh(new THREE.BoxGeometry(r * 0.22, h, r * 0.22), solid(i === 2 ? 0xffd27a : accent));
      m.position.set(r * (0.7 + i * 0.46), -r * 1.02 + h * 0.5, 0);
      group.add(m); return { m, h, i };
    });
    const drops = [0, 1, 2].map((i) => {
      const b = new THREE.Mesh(new THREE.SphereGeometry(r * 0.09, 7, 5), solid(0xffffff));
      group.add(b); return { b, phase: i / 3 };
    });
    tick = (t) => {
      bars.forEach(({ m, h, i }) => {
        const k = 0.62 + 0.38 * Math.abs(Math.sin(t * 1.15 + i * 0.9));
        m.scale.y = k; m.position.y = -r * 1.02 + h * k * 0.5;
      });
      for (const d of drops) {
        const u = (t * 0.45 + d.phase) % 1;
        d.b.position.set(-r * 0.25 + (rnd() - 0.5) * r * 0.4, r * 1.35 - u * r * 2.4, r * 0.25);
        d.b.scale.setScalar(u > 0.85 ? 0.2 : 1);
      }
    };
  } else if (kind === 'matrix') {
    // 混淆矩阵：2×2 象限板 + 扫描高亮
    const quads = [];
    const cols = [0x2fe0c0, 0xff7b6b, 0xffc15e, 0x6ab8ff];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(r * 0.76, r * 0.76, r * 0.08), basic(cols[i], 0.5, false));
      m.position.set((i % 2 ? 1 : -1) * r * 0.43, (i < 2 ? 1 : -1) * r * 0.43, -r * 1.1);
      group.add(m); quads.push(m);
    }
    const box = wire(new THREE.BoxGeometry(r * 1.9, r * 1.9, r * 0.14), accent, 0.7);
    box.position.z = -r * 1.1; group.add(box);
    const probe = wire(new THREE.BoxGeometry(r * 0.9, r * 0.9, r * 0.2), 0xffffff, 0.95);
    group.add(probe);
    tick = (t) => {
      const k = Math.floor(t * 1.4) % 4;
      probe.position.set((k % 2 ? 1 : -1) * r * 0.43, (k < 2 ? 1 : -1) * r * 0.43, -r * 1.02);
      quads.forEach((m, i) => { m.material.opacity = (i === k ? 0.95 : 0.38) * soft; });
    };
  } else if (kind === 'deploy') {
    // 模型部署：八面体笼 + 向上箭头 + 环绕卫星
    group.add(wire(new THREE.OctahedronGeometry(r * 1.72, 0), accent, 0.55));
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.06, r * 0.06, r * 0.55, 8), solid(0xffffff));
    shaft.position.y = r * 1.95; group.add(shaft);
    const head = new THREE.Mesh(new THREE.ConeGeometry(r * 0.2, r * 0.38, 8), solid(accent));
    head.position.y = r * 2.4; group.add(head);
    const sats = [0, 1, 2].map((i) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(r * 0.18, r * 0.18, r * 0.18), solid(i === 1 ? 0xffffff : accent));
      group.add(m); return { m, i };
    });
    tick = (t) => {
      shaft.position.y = r * 1.95 + r * 0.12 * Math.sin(t * 1.8);
      head.position.y = r * 2.4 + r * 0.12 * Math.sin(t * 1.8);
      sats.forEach(({ m, i }) => {
        const a = t * 0.4 + i * 2.1;
        m.position.set(Math.cos(a) * r * 1.85, Math.sin(a * 1.3) * r * 0.9, Math.sin(a) * r * 1.4);
        m.rotation.x = t + i;
      });
    };
  } else {
    // 其他课程：按课时颜色环绕的通用知识点
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.7, r * 0.04, 6, 40), basic(accent, 0.65));
    ring.rotation.x = 1.1; group.add(ring);
    tick = (t) => { ring.rotation.z = t * 0.5; };
  }

  // 透明拾取球：扩大点击命中区域（不绘制像素）
  const pick = new THREE.Mesh(
    new THREE.SphereGeometry(r * 1.7, 10, 8),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })
  );
  pick.userData = { nodeId: node.id };
  group.add(pick);

  const accentGlow = glow(accent, r * 3.2, state === 'todo' ? 0.18 : 0.32);
  if (accentGlow) group.add(accentGlow);

  return { group, core, inner, pick, tick, label: arch.label, kind };
}