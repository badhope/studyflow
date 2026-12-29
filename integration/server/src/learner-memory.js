/**
 * v0.22.0 AI 导师长期学习记忆（参考 DeepTutor 的 L1/L2/L3 可审计分层）
 *
 * - L1 证据：来自平台真实学习记录的实体（课程进度 / 知识点测评 / 错题 / 下一步），每条带深链与时间。
 * - L2 事实：对 L1 的归类摘要（掌握情况 / 薄弱知识点 / 最近错题 / 下一步），每条标注 evidence 引用。
 * - L3 综合：只做事实拼接，不做人格化或绝对化推断（参考 DeepTutor 的客观性护栏思路）。
 *
 * 本文件是纯函数模块，不访问数据库，便于单测；数据库聚合在 index.js 中完成。
 */

const UNCLASSIFIED = '未分类';
const MAX_WEAK_KPS = 4;
const MAX_MISTAKES = 3;

function clean(v, max = 120) {
  const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function clampPct(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, Math.round(v)));
}

function toIso(v) {
  if (!v) return '';
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

function sortKp(a, b) {
  const ap = (a.pending || 0) > 0 ? 0 : 1;
  const bp = (b.pending || 0) > 0 ? 0 : 1;
  const au = a.name === UNCLASSIFIED ? 1 : 0;
  const bu = b.name === UNCLASSIFIED ? 1 : 0;
  return ap - bp || au - bu || (a.accuracy || 0) - (b.accuracy || 0) || (b.wrong || 0) - (a.wrong || 0) || (b.pending || 0) - (a.pending || 0);
}

function mergeKnowledgePoints(kpRows, wrongBook) {
  const map = new Map();
  const wbKps = (wrongBook && wrongBook.summary && Array.isArray(wrongBook.summary.knowledgePoints))
    ? wrongBook.summary.knowledgePoints : [];
  const wbMap = new Map(wbKps.map((k) => [k.name, k]));
  for (const row of (Array.isArray(kpRows) ? kpRows : [])) {
    const name = clean(row.name || UNCLASSIFIED, 40) || UNCLASSIFIED;
    const wb = wbMap.get(name);
    map.set(name, {
      name,
      accuracy: clampPct(row.accuracy),
      recentAccuracy: row.recentAccuracy == null ? null : clampPct(row.recentAccuracy),
      delta: Number.isFinite(Number(row.delta)) ? Number(row.delta) : null,
      trend: row.trend || 'new',
      total: Number(row.total) || 0,
      correct: Number(row.correct) || 0,
      wrong: Number(row.wrong) || 0,
      pending: wb ? Number(wb.pending) || 0 : 0,
      mastered: wb ? Number(wb.mastered) || 0 : 0,
    });
  }
  for (const wb of wbKps) {
    if (map.has(wb.name)) continue;
    map.set(wb.name, {
      name: wb.name, accuracy: 0, recentAccuracy: null, delta: null, trend: 'new',
      total: Number(wb.total) || 0, correct: 0, wrong: Number(wb.total) || 0,
      pending: Number(wb.pending) || 0, mastered: Number(wb.mastered) || 0,
    });
  }
  return [...map.values()];
}

function isWeakKp(k) {
  return k.name !== UNCLASSIFIED && ((k.pending || 0) > 0 || (k.total > 0 && k.accuracy < 60) || (k.wrong || 0) >= 2);
}

function composeLearnerMemory(input = {}) {
  const now = input.now instanceof Date ? input.now : (input.now ? new Date(input.now) : new Date());
  const generatedAt = Number.isNaN(now.getTime()) ? new Date().toISOString() : now.toISOString();
  const course = input.course || {};
  const courseId = clean(course.id || 'deep-learning', 32);
  const courseTitle = clean(course.title || '课程', 60);
  const snapshot = input.snapshot || null;
  const wrongBook = input.wrongBook || { summary: {}, items: [] };
  const wbSummary = wrongBook.summary || {};
  const wrongItems = Array.isArray(wrongBook.items) ? wrongBook.items : [];
  const kps = mergeKnowledgePoints(input.knowledgePoints, wrongBook);
  const weakAll = kps.filter(isWeakKp).sort(sortKp);
  const weakKps = weakAll.slice(0, MAX_WEAK_KPS);
  const pendingMistakes = wrongItems
    .filter((it) => it && !it.mastered)
    .slice()
    .sort((a, b) => new Date(b.lastWrongAt || 0).getTime() - new Date(a.lastWrongAt || 0).getTime())
    .slice(0, MAX_MISTAKES);

  const l1 = [];
  const addEvidence = (ev) => {
    if (!l1.some((x) => x.id === ev.id)) l1.push(ev);
    return ev.id;
  };

  const courseHref = `#/learn/${encodeURIComponent(courseId)}`;
  const next = snapshot && snapshot.nextStep ? snapshot.nextStep : null;
  const nextLesson = next ? Number(next.lesson) || 0 : 0;
  const nextHref = next ? `${courseHref}/${nextLesson}${next.state === 'learning' ? '?sec=quiz' : ''}` : courseHref;

  const progress = {
    doneCount: Number(snapshot?.doneCount) || 0,
    lessonCount: Number(snapshot?.lessonCount) || 0,
    quizCorrect: Number(snapshot?.quizCorrect) || 0,
    quizTotal: Number(snapshot?.quizTotal) || 0,
    accuracy: clampPct(snapshot?.accuracy),
    masteredCount: Number(snapshot?.masteredCount) || 0,
    totalNodes: Number(snapshot?.totalNodes) || 0,
  };

  const courseEvidenceId = addEvidence({
    id: 'ev-course',
    kind: 'course',
    title: `课程「${courseTitle}」学习进度`,
    detail: progress.lessonCount
      ? `已学完 ${progress.doneCount}/${progress.lessonCount} 节，自测答对 ${progress.quizCorrect}/${progress.quizTotal} 题（${progress.accuracy}%），知识点掌握 ${progress.masteredCount}/${progress.totalNodes}`
      : '尚未开始内置课程',
    at: toIso(input.progressUpdatedAt || null),
    href: courseHref,
  });

  const weakEvidenceIds = [];
  weakKps.forEach((k, i) => {
    const id = `ev-kp-${i + 1}`;
    weakEvidenceIds.push(addEvidence({
      id, kind: 'knowledge-point', title: `知识点「${k.name}」测评记录`,
      detail: `累计 ${k.total} 题、答对 ${k.correct} 题（${k.accuracy}%）${k.pending ? `，错题本待攻克 ${k.pending} 题` : ''}`,
      at: '', href: `#/student/wrong-book?kp=${encodeURIComponent(k.name)}`,
    }));
  });

  const mistakeEvidenceIds = [];
  pendingMistakes.forEach((it, i) => {
    const id = `ev-mistake-${i + 1}`;
    const src = it.latestSource || {};
    mistakeEvidenceIds.push(addEvidence({
      id, kind: 'mistake', title: `错题 · ${clean(it.knowledgePoint || UNCLASSIFIED, 30)}`,
      detail: `${clean(it.stem, 70)}${src.title ? `（来自${src.kind === 'exam' ? '正式考试' : '随堂测验'}「${clean(src.title, 30)}」）` : ''}`,
      at: toIso(it.lastWrongAt || src.submittedAt || null),
      href: src.href || '#/student/wrong-book',
    }));
  });

  let nextEvidenceId = '';
  if (next) {
    nextEvidenceId = addEvidence({
      id: 'ev-next', kind: 'next-step', title: `建议下一步：${clean(next.name, 30)}`,
      detail: `第 ${nextLesson + 1} 课「${clean(next.lessonTitle || '', 40)}」· ${clean(next.reason || '', 80)}`,
      at: toIso(input.progressUpdatedAt || null), href: nextHref,
    });
  }

  const l2 = [];
  const masteryText = progress.lessonCount
    ? `课时已学完 ${progress.doneCount}/${progress.lessonCount} 节；自测答对 ${progress.quizCorrect}/${progress.quizTotal} 题${progress.quizTotal ? `（${progress.accuracy}%）` : ''}；知识点掌握 ${progress.masteredCount}/${progress.totalNodes}。`
    : '尚未开始内置课程学习。';
  const reviewBits = [];
  if (Number(wbSummary.reviewedQuizCount) > 0) reviewBits.push(`${Number(wbSummary.reviewedQuizCount)} 场随堂测验`);
  if (Number(wbSummary.reviewedExamCount) > 0) reviewBits.push(`${Number(wbSummary.reviewedExamCount)} 场正式考试`);
  const wbBits = [];
  if (Number(wbSummary.pending) > 0) wbBits.push(`错题本待攻克 ${Number(wbSummary.pending)} 题`);
  if (Number(wbSummary.mastered) > 0) wbBits.push(`已标记掌握 ${Number(wbSummary.mastered)} 题`);
  let masteryLine = masteryText;
  if (reviewBits.length) masteryLine += `已复盘 ${reviewBits.join('、')}。`;
  if (wbBits.length) masteryLine += `${wbBits.join('，')}。`;
  l2.push({ key: 'mastery', label: '课程掌握', text: masteryLine, evidence: [courseEvidenceId] });
  if (weakKps.length) {
    l2.push({
      key: 'weak_kps', label: '薄弱知识点',
      text: weakKps.map((k) => `${k.name}（正确率 ${k.accuracy}%${k.pending ? `，待攻克 ${k.pending} 题` : ''}${k.trend === 'down' ? '，近期下降' : k.trend === 'up' ? '，近期上升' : ''}）`).join('；'),
      evidence: weakEvidenceIds,
    });
  } else {
    l2.push({ key: 'weak_kps', label: '薄弱知识点', text: '当前没有待攻克的错题知识点记录。', evidence: [courseEvidenceId] });
  }
  if (pendingMistakes.length) {
    l2.push({
      key: 'recent_mistakes', label: '最近错题',
      text: pendingMistakes.map((it) => `${clean(it.knowledgePoint || UNCLASSIFIED, 24)}：${clean(it.stem, 48)}${Number(it.occurrences) > 1 ? `（共错 ${Number(it.occurrences)} 次）` : ''}`).join('；'),
      evidence: mistakeEvidenceIds,
    });
  }
  if (next) {
    l2.push({
      key: 'next_step', label: '下一步建议',
      text: `${clean(next.name, 30)}（第 ${nextLesson + 1} 课「${clean(next.lessonTitle || '', 36)}」，${next.state === 'learning' ? '学习中' : '未开始'}）：${clean(next.reason || '', 80)}`,
      evidence: [nextEvidenceId],
    });
  }

  const l3 = {
    headline: next
      ? `下一步建议先把「${clean(next.name, 30)}」补齐，再用课时自测检验。`
      : (progress.masteredCount && progress.masteredCount === progress.totalNodes ? '知识点已全部点亮，可以进入复习与综合检验。' : '按课程节奏继续学习，完成自测后更新掌握情况。'),
    profile: [
      masteryText,
      weakKps.length ? `最需要优先补的知识点：${weakKps.map((k) => k.name).join('、')}。` : '当前没有待攻克的错题知识点。',
    ],
    recent: pendingMistakes.length
      ? `最近待攻克错题 ${pendingMistakes.length} 道，集中在：${[...new Set(pendingMistakes.map((it) => it.knowledgePoint || UNCLASSIFIED))].join('、')}。`
      : '最近没有待攻克的错题记录。',
    scope: [`学习范围：${input.className ? clean(input.className, 40) : '未加入班级'} · 课程「${courseTitle}」`],
  };
  if (input.tutorConfig && input.tutorConfig.guidanceLabel) {
    l3.scope.push(`导师带学方式：${clean(input.tutorConfig.guidanceLabel, 20)}${input.tutorConfig.persona ? ` · 角色「${clean(input.tutorConfig.persona, 20)}」` : ''}`);
  }

  const nextActions = [];
  if (weakKps.length) {
    const k = weakKps[0];
    nextActions.push({
      label: `先补「${clean(k.name, 18)}」`,
      detail: k.pending ? `错题本还有 ${k.pending} 道待攻克，正确率 ${k.accuracy}%` : `正确率 ${k.accuracy}%，建议重做相关题目`,
      href: `#/student/wrong-book?kp=${encodeURIComponent(k.name)}`,
    });
  } else if (pendingMistakes.length) {
    nextActions.push({ label: '重做待攻克错题', detail: `错题本还有 ${Number(wbSummary.pending) || pendingMistakes.length} 道待攻克`, href: '#/student/wrong-book?status=pending' });
  }
  if (next) {
    nextActions.push({
      label: `回到第 ${nextLesson + 1} 课「${clean(next.lessonTitle || next.name, 18)}」`,
      detail: next.state === 'learning' ? '完成课时自测，补齐这个知识点' : clean(next.reason || '按先修顺序继续', 60),
      href: nextHref,
    });
  }
  const promptTarget = weakKps.length ? weakKps[0].name : (next ? next.name : '');
  nextActions.push({
    label: '让 AI 导师从薄弱点带我',
    detail: promptTarget ? `结合长期记忆，从「${clean(promptTarget, 20)}」开始一步一步带` : '结合长期记忆，安排下一步学习',
    prompt: promptTarget
      ? `请结合我的学习记忆，从「${promptTarget}」开始一步一步带我补齐。先简要说明我最近的情况，再一次只问一个问题或讲一小步。`
      : '请结合我的学习记忆，帮我安排下一步学习，一次只推进一小步。',
  });

  return {
    version: 'v0.24.0',
    generatedAt,
    className: input.className || '',
    classId: input.classId == null ? null : Number(input.classId),
    course: { id: courseId, title: courseTitle },
    counts: {
      weakKps: weakAll.length,
      pendingWrong: Number(wbSummary.pending) || pendingMistakes.length,
      recentMistakes: pendingMistakes.length,
      mastered: progress.masteredCount,
      totalNodes: progress.totalNodes,
      dueReviews: input.masteryPath?.summary?.dueReviews || 0,
      knowledgeTracing: input.tracing?.summary?.averageMastery || 0,
    },
    layers: { l1, l2, l3 },
    masteryPath: input.masteryPath || null,
    tracing: input.tracing || null,
    nextActions: nextActions.slice(0, 3),
  };
}

function buildLearnerMemoryPrompt(memory) {
  if (!memory || !memory.layers || !Array.isArray(memory.layers.l2)) return '';
  const l2 = memory.layers.l2;
  if (!l2.length) return '';
  const lines = [];
  lines.push('## 导师长期记忆（由平台学习记录自动汇总，可审计，不是猜测）');
  lines.push(`- 记忆生成时间：${memory.generatedAt || ''}`);
  for (const fact of l2) lines.push(`- ${fact.label}：${fact.text}`);
  const mp = memory.masteryPath;
  if (mp && mp.next) {
    const due = mp.summary && mp.summary.dueReviews ? `；到期复习 ${mp.summary.dueReviews} 项` : '';
    const checks = mp.summary && mp.summary.moduleChecksReady ? `；可做综合检查 ${mp.summary.moduleChecksReady} 个模块` : '';
    lines.push(`- 掌握路径下一步：${clean(mp.next.name, 30)}（${mp.next.evidenceLabel || '概念型'}证据：${clean(mp.next.evidenceExpect || '', 50)}）${due}${checks}`);
  }
  const tr = memory.tracing;
  if (tr && Array.isArray(tr.recommendations) && tr.recommendations.length) {
    const r0 = tr.recommendations[0];
    lines.push(`- 知识追踪预测（${tr.model || 'BKT'}）：优先补「${clean(r0.name, 24)}」，预测掌握度 ${Number(r0.predictedMastery) || 0}%；平均预测掌握度 ${tr.summary?.averageMastery || 0}%。`);
  }
  lines.push('- 使用规则：只在与本轮问题相关时自然引用其中 1 条（例如“根据你最近的错题记录…”），不要一次罗列全部记忆，不要向学生暴露内部编号或表名；记忆与当前知识图谱冲突时，以「知识图谱与当前掌握情况」和本轮课程原文为准；没有记录支撑时不要编造学习历史。');
  return lines.join('\n');
}

module.exports = { composeLearnerMemory, buildLearnerMemoryPrompt, mergeKnowledgePoints, UNCLASSIFIED };
