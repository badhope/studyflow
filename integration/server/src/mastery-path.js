/**
 * v0.23.0 掌握路径（参考 DeepTutor 的 mastery path：先修检查、到期复习、模块综合、证据类型）
 *
 * 输入来自现有 tutor 快照（nodes / edges / states）与知识追踪结果；
 * 输出一条按顺序推进的学习路径、模块综合检查、间隔复习队列。
 * 纯函数模块，便于单测；不访问数据库。
 */

const EVIDENCE_TYPES = {
  recall: { label: '记忆型', expect: '能准确说出定义、公式或关键差异' },
  concept: { label: '概念型', expect: '能用自己的话解释直觉，并区分相近概念' },
  procedure: { label: '流程型', expect: '能按步骤算对或写出可运行代码，并说明每步在做什么' },
  design: { label: '设计型', expect: '能在新任务里做取舍、排查问题并给出方案' },
};

function evidenceTypeFor(name) {
  const n = String(name || '');
  if (/部署|综合|调参|架构|实战|模型导出|误差分析/.test(n)) return 'design';
  if (/反向传播|训练循环|优化器|数据管道|PyTorch|梯度下降|数据管道/.test(n)) return 'procedure';
  if (/损失|注意力|Transformer|CNN|RNN|LSTM|过拟合|正则|感受野|激活/.test(n)) return 'concept';
  return 'recall';
}

function dayMs() { return 24 * 60 * 60 * 1000; }
function toMs(v) {
  if (!v) return 0;
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : 0;
}
function roundPct(v) { return Math.max(0, Math.min(100, Math.round(Number(v) || 0))); }

function matchKp(node, kpMap) {
  if (!kpMap || !kpMap.size) return null;
  if (kpMap.has(node.name)) return kpMap.get(node.name);
  for (const [name, row] of kpMap.entries()) {
    if (name === '未分类') continue;
    if (name.includes(node.name) || node.name.includes(name)) return row;
  }
  return null;
}

/**
 * @param {object} input { snapshot, knowledgePoints?, tracing?, lastAttemptAtByName?, now? }
 * snapshot 至少包含 nodes[{id,name,lesson,lessonTitle,state,prerequisites,unlocked}] 与 edges。
 */
function composeMasteryPath(input = {}) {
  const snapshot = input.snapshot || { nodes: [], edges: [] };
  const now = input.now instanceof Date ? input.now : (input.now ? new Date(input.now) : new Date());
  const nowMs = Number.isNaN(now.getTime()) ? Date.now() : now.getTime();
  const nodes = Array.isArray(snapshot.nodes) ? snapshot.nodes : [];
  const kpMap = new Map((Array.isArray(input.knowledgePoints) ? input.knowledgePoints : []).map((k) => [String(k.name || ''), k]));
  const traceMap = new Map((input.tracing && Array.isArray(input.tracing.items) ? input.tracing.items : []).map((t) => [String(t.name || ''), t]));
  const lastMap = input.lastAttemptAtByName || {};
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const stateOf = (n) => n.state || 'todo';
  const isMastered = (n, kp, tr) => {
    if (stateOf(n) === 'mastered') return true;
    // 知识追踪连续高概率（>=82%）且至少 2 次练习，也可视作已掌握（避免只依赖前端进度）
    if (tr && tr.attempts >= 2 && tr.predictedMastery >= 82) return true;
    return false;
  };
  const items = nodes.map((n, idx) => {
    const kp = matchKp(n, kpMap);
    const tr = traceMap.get(n.name) || null;
    const mastered = isMastered(n, kp, tr);
    const prereqs = (n.prerequisites || []).map((pid) => {
      const p = nodeById.get(pid);
      const pKp = p ? matchKp(p, kpMap) : null;
      const pTr = p ? traceMap.get(p.name) : null;
      return { id: pid, name: p ? p.name : pid, mastered: p ? isMastered(p, pKp, pTr) : false };
    });
    const blocked = prereqs.some((p) => !p.mastered);
    const mastery = tr ? tr.predictedMastery : (stateOf(n) === 'mastered' ? 90 : stateOf(n) === 'learning' ? 45 : 15);
    const lastAt = tr && tr.lastAttemptAt ? tr.lastAttemptAt : (lastMap[n.name] || '');
    const dueDays = mastery >= 80 ? 7 : mastery >= 55 ? 3 : 1;
    const dueMs = (toMs(lastAt) || nowMs) + dueDays * dayMs();
    const evidenceType = evidenceTypeFor(n.name);
    return {
      id: n.id, name: n.name, lesson: Number(n.lesson) || 0, lessonTitle: n.lessonTitle || '',
      state: mastered ? 'mastered' : (stateOf(n) === 'todo' ? 'todo' : 'learning'),
      mastery: roundPct(mastery), blocked, prerequisites: prereqs,
      evidenceType, evidenceLabel: EVIDENCE_TYPES[evidenceType].label, evidenceExpect: EVIDENCE_TYPES[evidenceType].expect,
      reviewDueDays: dueDays, reviewDueAt: new Date(dueMs).toISOString(), reviewDue: mastered && dueMs <= nowMs,
      order: idx,
    };
  });
  // 解锁状态：先修均掌握
  for (const it of items) it.unlocked = !it.blocked;
  // 下一步：优先「学习中且已解锁」→「首个已解锁未开始」→ 最靠前的非已掌握（兜底）
  const learning = items.filter((x) => x.state === 'learning' && x.unlocked).sort((a, b) => a.lesson - b.lesson || a.order - b.order);
  const unlockedTodo = items.filter((x) => x.state === 'todo' && x.unlocked).sort((a, b) => a.lesson - b.lesson || a.order - b.order);
  const next = learning[0] || unlockedTodo[0] || items.find((x) => x.state !== 'mastered') || null;
  // 路径：从 next 开始，按先修复制/课程顺序列出可推进的步骤（最多 5 步）
  const ordered = items.slice().sort((a, b) => a.lesson - b.lesson || a.order - b.order);
  const afterNext = next ? ordered.filter((x) => (x.lesson > next.lesson || (x.lesson === next.lesson && x.order > next.order))) : ordered;
  const steps = [];
  if (next) steps.push(next);
  for (const x of afterNext) {
    if (x.state === 'mastered') continue;
    if (steps.length >= 5) break;
    if (!steps.some((s) => s.id === x.id)) steps.push(x);
  }
  // 模块综合检查：每课全部掌握后给出「综合检查」；否则列出本课最后一个未掌握节点
  const lessonMap = new Map();
  for (const it of items) {
    if (!lessonMap.has(it.lesson)) lessonMap.set(it.lesson, []);
    lessonMap.get(it.lesson).push(it);
  }
  const moduleChecks = [...lessonMap.entries()].sort((a, b) => a[0] - b[0]).map(([lesson, list]) => {
    const left = list.filter((x) => x.state !== 'mastered');
    const title = list[0] ? (list[0].lessonTitle || `第 ${lesson + 1} 课`) : `第 ${lesson + 1} 课`;
    return {
      lesson, title, nodeCount: list.length, masteredCount: list.length - left.length,
      ready: left.length === 0,
      nextNode: left[0] ? { id: left[0].id, name: left[0].name } : null,
      description: left.length === 0 ? '本课知识点已全部点亮，可进入模块综合检查（混合题 / 复述 / 应用题）' : `还有 ${left.length} 个知识点待掌握，先补「${left[0].name}」`,
      href: `#/learn/deep-learning/${lesson}`,
    };
  });
  // 到期复习队列
  const reviews = items.filter((x) => x.state === 'mastered')
    .sort((a, b) => (a.reviewDueAt || '').localeCompare(b.reviewDueAt || ''))
    .slice(0, 6)
    .map((x) => ({ id: x.id, name: x.name, mastery: x.mastery, reviewDueAt: x.reviewDueAt, due: x.reviewDue }));

  return {
    version: 'v0.25.0',
    generatedAt: now.toISOString(),
    courseId: snapshot.courseId || 'deep-learning',
    courseTitle: snapshot.courseTitle || '深度学习核心课',
    summary: {
      totalNodes: items.length,
      mastered: items.filter((x) => x.state === 'mastered').length,
      nextName: next ? next.name : '',
      nextHref: next ? `#/learn/${snapshot.courseId || 'deep-learning'}/${next.lesson}${next.state === 'learning' ? '?sec=quiz' : ''}` : '',
      dueReviews: items.filter((x) => x.reviewDue).length,
      moduleChecksReady: moduleChecks.filter((m) => m.ready).length,
    },
    next: next ? { ...next, href: `#/learn/${snapshot.courseId || 'deep-learning'}/${next.lesson}${next.state === 'learning' ? '?sec=quiz' : ''}` } : null,
    steps: steps.map((x) => ({
      id: x.id, name: x.name, lesson: x.lesson, lessonTitle: x.lessonTitle, state: x.state, mastery: x.mastery,
      unlocked: x.unlocked, blocked: x.blocked, evidenceType: x.evidenceType, evidenceLabel: x.evidenceLabel, evidenceExpect: x.evidenceExpect,
      reviewDue: x.reviewDue, href: `#/learn/${snapshot.courseId || 'deep-learning'}/${x.lesson}${x.state === 'learning' ? '?sec=quiz' : ''}`,
    })),
    items,
    moduleChecks,
    reviews,
    evidenceTypes: EVIDENCE_TYPES,
  };
}

module.exports = { composeMasteryPath, evidenceTypeFor, EVIDENCE_TYPES };
