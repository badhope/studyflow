/**
 * v0.23.0 知识追踪（参考 pyKT 的答题序列 / 掌握概率思路，落到可解释的轻量 BKT-Lite）
 *
 * - 输入：答题样本 { name, correct, ts, difficulty? }（来自随堂测验与正式考试的逐题记录）
 * - 每个知识点独立跑 Bayesian Knowledge Tracing：先验 → 观测更新（猜/失误）→ 学习转移 → 遗忘衰减
 * - 输出：预测掌握概率、预测下一题正确率、置信度、下一次复习到期日、逐题证据链、推荐下一知识点
 * - 纯函数模块，不访问数据库；没有样本的知识点由调用方传入 allKps 作为「未练习」候选
 */

const DEFAULT_PARAMS = Object.freeze({
  pInit: 0.28, // 初始已掌握先验
  pLearn: 0.18, // 每次练习后的学习转移概率
  pSlip: 0.10, // 已掌握却答错（失误）
  pGuess: 0.20, // 未掌握却答对（猜对）
  forgetTauDays: 14, // 遗忘时间常数（天）
  forgetFloor: 0.08,
});

const UNCLASSIFIED = '未分类';

function clampNum(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
function roundPct(v) { return Math.max(0, Math.min(100, Math.round(v * 100))); }
function dayMs() { return 24 * 60 * 60 * 1000; }
function toMs(v) {
  if (!v) return 0;
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : 0;
}
function cleanName(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, 40) || UNCLASSIFIED; }

/** 预测「下一次作答答对」的概率：pKnown*(1-slip) + (1-pKnown)*guess。 */
function predictNextCorrect(pKnown, params = DEFAULT_PARAMS, difficulty = 'medium') {
  const adj = difficulty === 'hard' ? -0.05 : difficulty === 'easy' ? 0.04 : 0;
  const slip = clampNum((Number(params.pSlip) || 0) + Math.max(0, adj), 0.02, 0.45);
  const guess = clampNum(Number(params.pGuess) || 0, 0.02, 0.45);
  return clampNum(pKnown * (1 - slip) + (1 - pKnown) * guess, 0, 1);
}

function bktUpdate(pKnown, correct, params = DEFAULT_PARAMS, difficulty = 'medium') {
  const slip = clampNum(Number(params.pSlip) + (difficulty === 'hard' ? 0.02 : 0), 0.02, 0.4);
  const guess = clampNum(Number(params.pGuess) + (difficulty === 'easy' ? -0.02 : difficulty === 'hard' ? 0.03 : 0), 0.02, 0.4);
  let posterior;
  if (correct) {
    const denom = pKnown * (1 - slip) + (1 - pKnown) * guess || 1e-9;
    posterior = (pKnown * (1 - slip)) / denom;
  } else {
    const denom = pKnown * slip + (1 - pKnown) * (1 - guess) || 1e-9;
    posterior = (pKnown * slip) / denom;
  }
  const learned = posterior + (1 - posterior) * (Number(params.pLearn) || 0);
  return clampNum(learned, 0.01, 0.99);
}

function applyForgetting(pKnown, days, params = DEFAULT_PARAMS) {
  const tau = Math.max(1, Number(params.forgetTauDays) || 14);
  const reverted = params.pInit + (pKnown - params.pInit) * Math.exp(-Math.max(0, days) / tau);
  return clampNum(reverted, Math.max(params.forgetFloor, 0.02), 0.98);
}

/** 对单个知识点按时间顺序跑 BKT；返回最终概率与逐题证据。 */
function traceKnowledgePoint(name, attempts, params = DEFAULT_PARAMS, nowMs = Date.now()) {
  const list = (Array.isArray(attempts) ? attempts : [])
    .map((a) => ({ correct: !!a.correct, ts: toMs(a.ts), difficulty: a.difficulty || 'medium', eventKey: a.eventKey || '' }))
    .sort((a, b) => a.ts - b.ts);
  let pKnown = clampNum(params.pInit, 0.02, 0.98);
  let prevTs = 0;
  const evidence = [];
  for (const a of list) {
    if (prevTs && a.ts > prevTs) {
      const gapDays = Math.min(60, (a.ts - prevTs) / dayMs());
      pKnown = applyForgetting(pKnown, gapDays, params);
    }
    const before = pKnown;
    pKnown = bktUpdate(pKnown, a.correct, params, a.difficulty);
    evidence.push({
      at: a.ts ? new Date(a.ts).toISOString() : '',
      correct: a.correct,
      difficulty: a.difficulty,
      pBefore: roundPct(before),
      pAfter: roundPct(pKnown),
      nextCorrect: roundPct(predictNextCorrect(pKnown, params, a.difficulty)),
    });
    prevTs = a.ts || prevTs;
  }
  const lastTs = list.length ? list[list.length - 1].ts : 0;
  if (lastTs && nowMs > lastTs) {
    pKnown = applyForgetting(pKnown, Math.min(120, (nowMs - lastTs) / dayMs()), params);
  }
  const total = list.length;
  const correct = list.filter((a) => a.correct).length;
  const accuracy = total ? Math.round((correct / total) * 100) : 0;
  const recent = list.slice(-5);
  const recentAccuracy = recent.length ? Math.round((recent.filter((a) => a.correct).length / recent.length) * 100) : null;
  const half = Math.max(1, Math.floor(total / 2));
  const firstAcc = total >= 2 ? Math.round((list.slice(0, half).filter((a) => a.correct).length / half) * 100) : null;
  const lastAcc = total >= 2 ? Math.round((list.slice(-half).filter((a) => a.correct).length / half) * 100) : null;
  const delta = firstAcc == null || lastAcc == null ? null : lastAcc - firstAcc;
  const trend = delta == null ? 'new' : delta >= 10 ? 'up' : delta <= -10 ? 'down' : 'flat';
  const confidence = total >= 5 ? 'high' : total >= 2 ? 'medium' : total === 1 ? 'low' : 'none';
  const dueDays = pKnown >= 0.8 ? 7 : pKnown >= 0.55 ? 3 : 1;
  const dueAtMs = (lastTs || nowMs) + dueDays * dayMs();
  return {
    name,
    attempts: total,
    correct,
    accuracy,
    recentAccuracy,
    delta,
    trend,
    predictedMastery: roundPct(pKnown),
    nextCorrect: roundPct(predictNextCorrect(pKnown, params)),
    confidence,
    reviewDueDays: dueDays,
    reviewDueAt: new Date(dueAtMs).toISOString(),
    overdue: dueAtMs <= nowMs,
    lastAttemptAt: lastTs ? new Date(lastTs).toISOString() : '',
    evidence: evidence.slice(-6),
  };
}

/* ---------------- v0.24.0 联合逻辑回归 KT + 时间切分评估（对齐 pyKT 的评估协议思路） ---------------- */

function sigmoid(z) {
  if (z >= 0) { const e = Math.exp(-z); return 1 / (1 + e); }
  const e = Math.exp(z);
  return e / (1 + e);
}

/** 把按时间排序的答题记录转成「只看此前历史」的特征行，避免未来信息泄漏。 */
function buildChronologicalRows(samples) {
  const sorted = (Array.isArray(samples) ? samples : [])
    .filter(Boolean)
    .map((s, i) => ({ name: cleanName(s.name), correct: !!s.correct, ts: toMs(s.ts), difficulty: s.difficulty || 'medium', order: i }))
    .sort((a, b) => a.ts - b.ts || a.order - b.order);
  const hist = new Map();
  const rows = [];
  for (const s of sorted) {
    const h = hist.get(s.name) || { count: 0, correct: 0, lastCorrect: 0.5, lastTs: 0 };
    const gapDays = h.lastTs && s.ts > h.lastTs ? Math.min(30, (s.ts - h.lastTs) / dayMs()) : 0;
    const features = [
      1,
      (h.correct + 1) / (h.count + 2),
      h.lastCorrect,
      Math.min(2.5, Math.log(1 + h.count)),
      gapDays / 30,
      s.difficulty === 'hard' ? 1 : 0,
      s.difficulty === 'easy' ? 1 : 0,
    ];
    rows.push({ features, label: s.correct ? 1 : 0, name: s.name, ts: s.ts });
    h.count += 1; h.correct += s.correct ? 1 : 0; h.lastCorrect = s.correct ? 1 : 0; h.lastTs = s.ts || h.lastTs;
    hist.set(s.name, h);
  }
  return rows;
}

/** 小样本逻辑回归（梯度下降 + 轻 L2），输出 7 维特征权重。 */
function fitLogisticRows(rows, { iterations = 180, lr = 0.25, l2 = 0.002 } = {}) {
  const dim = rows[0] ? rows[0].features.length : 7;
  const w = new Array(dim).fill(0);
  w[0] = -0.2;
  if (!rows.length) return w;
  const n = rows.length;
  for (let it = 0; it < iterations; it++) {
    const grad = new Array(dim).fill(0);
    for (const row of rows) {
      let z = 0;
      for (let d = 0; d < dim; d++) z += w[d] * row.features[d];
      const err = sigmoid(z) - row.label;
      for (let d = 0; d < dim; d++) grad[d] += err * row.features[d];
    }
    for (let d = 0; d < dim; d++) {
      grad[d] = grad[d] / n + (d === 0 ? 0 : l2 * w[d]);
      w[d] -= lr * grad[d];
    }
  }
  return w;
}

function jointPredict(features, weights) {
  let z = 0;
  for (let d = 0; d < features.length; d++) z += features[d] * (weights[d] || 0);
  return clampNum(sigmoid(z), 0, 1);
}

/** 时间切分评估：前 70% 训练、后 30% 测试；输出 AUC / 准确率 / Brier。 */
function evaluateTemporal(samples, { holdout = 0.3, iterations = 180, lr = 0.25 } = {}) {
  const rows = buildChronologicalRows(samples);
  const n = rows.length;
  const baseMeta = {
    protocol: '时间切分 70% 训练 / 30% 测试（严格只用此前历史特征）',
    model: 'Logistic-KT（7 维特征：偏置 / 知识点历史正确率 / 上次对错 / 练习次数 / 间隔天数 / 难度）',
  };
  if (n < 6) return { available: false, ...baseMeta, reason: '至少需要 6 条作答记录才能做时间切分评估', total: n, trainSize: 0, testSize: 0 };
  const cut = Math.max(1, Math.min(n - 1, Math.floor(n * (1 - holdout))));
  const trainRows = rows.slice(0, cut);
  const testRows = rows.slice(cut);
  const trainPos = trainRows.filter((r) => r.label === 1).length;
  const testPos = testRows.filter((r) => r.label === 1).length;
  const testNeg = testRows.length - testPos;
  if (!trainPos || trainPos === trainRows.length) {
    return { available: false, ...baseMeta, reason: '训练集只有单一类别，无法拟合联合模型', total: n, trainSize: trainRows.length, testSize: testRows.length };
  }
  const weights = fitLogisticRows(trainRows, { iterations, lr });
  const probs = testRows.map((r) => jointPredict(r.features, weights));
  const labels = testRows.map((r) => r.label);
  const brier = probs.reduce((sum, p, i) => sum + (p - labels[i]) ** 2, 0) / Math.max(1, probs.length);
  const accuracy = probs.reduce((sum, p, i) => sum + ((p >= 0.5 ? 1 : 0) === labels[i] ? 1 : 0), 0) / Math.max(1, probs.length);
  let auc = null;
  if (testPos && testNeg) {
    const order = probs.map((p, i) => ({ p, y: labels[i] })).sort((a, b) => a.p - b.p);
    const ranks = new Array(order.length);
    for (let i = 0; i < order.length;) {
      let j = i;
      while (j + 1 < order.length && Math.abs(order[j + 1].p - order[i].p) < 1e-12) j++;
      const rank = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) ranks[k] = rank;
      i = j + 1;
    }
    let rankSumPos = 0;
    for (let i = 0; i < order.length; i++) if (order[i].y === 1) rankSumPos += ranks[i];
    auc = (rankSumPos - (testPos * (testPos + 1)) / 2) / (testPos * testNeg);
  }
  return {
    available: true, ...baseMeta,
    total: n, trainSize: trainRows.length, testSize: testRows.length,
    auc: auc == null ? null : Math.round(auc * 1000) / 1000,
    accuracy: Math.round(accuracy * 1000) / 1000,
    brier: Math.round(brier * 1000) / 1000,
  };
}

/**
 * 组合一名学员（或一个班级）的知识追踪结果。
 * @param {object} input { samples, allKps, now, params? }
 * samples: [{ name, correct, ts, difficulty?, eventKey? }]
 * allKps: 可选的知识点名称数组（未练习也展示，预测值为先验）
 */
function composeKnowledgeTracing(input = {}) {
  const now = input.now instanceof Date ? input.now : (input.now ? new Date(input.now) : new Date());
  const nowMs = Number.isNaN(now.getTime()) ? Date.now() : now.getTime();
  const params = { ...DEFAULT_PARAMS, ...(input.params || {}) };
  const grouped = new Map();
  for (const s of (Array.isArray(input.samples) ? input.samples : [])) {
    if (!s) continue;
    const name = cleanName(s.name);
    if (!grouped.has(name)) grouped.set(name, []);
    grouped.get(name).push(s);
  }
  const names = new Set(grouped.keys());
  for (const n of (Array.isArray(input.allKps) ? input.allKps : [])) {
    const nm = cleanName(n);
    if (nm && nm !== UNCLASSIFIED) names.add(nm);
  }
  const items = [...names].map((name) => {
    const list = grouped.get(name) || [];
    if (!list.length) {
      return {
        name, attempts: 0, correct: 0, accuracy: 0, recentAccuracy: null, delta: null, trend: 'new',
        predictedMastery: roundPct(params.pInit), nextCorrect: roundPct(predictNextCorrect(params.pInit, params)),
        confidence: 'none', reviewDueDays: 1, reviewDueAt: new Date(nowMs).toISOString(), overdue: false,
        lastAttemptAt: '', evidence: [], unpracticed: true,
      };
    }
    return traceKnowledgePoint(name, list, params, nowMs);
  });
  // 弱项优先：未掌握概率高（predictedMastery 低）先排；未分类放最后
  const sortWeak = (a, b) => {
    if ((a.unpracticed ? 1 : 0) !== (b.unpracticed ? 1 : 0)) return a.unpracticed ? 1 : -1;
    if ((a.name === UNCLASSIFIED ? 1 : 0) !== (b.name === UNCLASSIFIED ? 1 : 0)) return a.name === UNCLASSIFIED ? 1 : -1;
    return a.predictedMastery - b.predictedMastery || b.attempts - a.attempts || a.name.localeCompare(b.name, 'zh-CN');
  };
  const ranked = items.slice().sort(sortWeak);
  const practiced = ranked.filter((x) => !x.unpracticed);
  const recommendations = ranked
    .filter((x) => x.name !== UNCLASSIFIED)
    .slice(0, 4)
    .map((x) => ({
      name: x.name,
      predictedMastery: x.predictedMastery,
      reason: x.unpracticed ? '还没有作答记录，建议先做一次诊断自测' : x.predictedMastery < 55 ? `预测掌握度 ${x.predictedMastery}%，建议优先补这一项` : `预测掌握度 ${x.predictedMastery}%，可用于巩固复习`,
      href: x.unpracticed ? '#/learn/deep-learning' : `#/student/wrong-book?kp=${encodeURIComponent(x.name)}`,
    }));
  const due = items.filter((x) => !x.unpracticed && x.overdue).sort((a, b) => a.predictedMastery - b.predictedMastery);
  const avgMastery = practiced.length ? Math.round(practiced.reduce((s, x) => s + x.predictedMastery, 0) / practiced.length) : 0;
  const evaluation = evaluateTemporal(input.samples);
  return {
    version: 'v0.24.0',
    model: 'BKT-Lite + Logistic-KT（贝叶斯 + 多特征联合）',
    generatedAt: now.toISOString(),
    params: { ...params },
    summary: {
      totalKps: items.length,
      practiced: practiced.length,
      unpracticed: items.length - practiced.length,
      averageMastery: avgMastery,
      dueCount: due.length,
      totalAttempts: practiced.reduce((s, x) => s + x.attempts, 0),
    },
    items: ranked,
    recommendations,
    due: due.slice(0, 5).map((x) => ({ name: x.name, predictedMastery: x.predictedMastery, reviewDueAt: x.reviewDueAt })),
    evaluation,
  };
}

module.exports = {
  composeKnowledgeTracing, traceKnowledgePoint, predictNextCorrect, bktUpdate,
  buildChronologicalRows, fitLogisticRows, jointPredict, evaluateTemporal,
  DEFAULT_PARAMS, UNCLASSIFIED,
};
