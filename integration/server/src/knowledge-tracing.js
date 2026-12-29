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
  return {
    version: 'v0.23.0',
    model: 'BKT-Lite（贝叶斯知识追踪 + 时间遗忘）',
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
  };
}

module.exports = { composeKnowledgeTracing, traceKnowledgePoint, predictNextCorrect, bktUpdate, DEFAULT_PARAMS, UNCLASSIFIED };
