/* 学习不通 · 内置课程学习记录与进度仓储（v1.4.0 独立模块）
   负责本地进度规范化、与服务端合并同步、课程图谱与统计口径；依赖通过 createLearnStore 注入，便于单测。 */
export function createLearnStore({
  getMe, sessionState, api, labsForLesson, labsForMlCourse, DL_LAB_GROUPS, DL_TOTAL_LABS, ML_LAB_GROUPS, countMlLabs,
}) {
  const learnStoreKey = () => `studyflow_builtin_progress_v1_${(() => { const m = getMe(); return m ? `${m.role}_${m.id}` : 'guest'; })()}`;
  function readLearnProgress() {
    try { return JSON.parse(localStorage.getItem(learnStoreKey()) || '{}') || {}; } catch { return {}; }
  }
  function writeLearnProgress(all) {
    try { localStorage.setItem(learnStoreKey(), JSON.stringify(all)); } catch { /* 隐私模式下只保留当前页状态 */ }
  }
  const learnIntList = (arr, max = 500) => [...new Set((Array.isArray(arr) ? arr : []).map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i <= max))].sort((a, b) => a - b);
  function normalizeLearnRecord(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const quiz = {};
    if (src.quiz && typeof src.quiz === 'object') {
      for (const [k, v] of Object.entries(src.quiz)) {
        const idx = Number(k);
        if (!Number.isInteger(idx) || idx < 0 || idx > 500) continue;
        if (v && typeof v === 'object') quiz[idx] = { correct: Math.max(0, Number(v.correct) || 0), total: Math.max(0, Number(v.total) || 0) };
        else quiz[idx] = { correct: Math.max(0, Number(v) || 0), total: 0 };
      }
    }
    const lastRaw = src.last;
    const last = lastRaw == null || lastRaw === '' ? NaN : Number(lastRaw);
    return { done: learnIntList(src.done), visited: learnIntList(src.visited), quiz, last: Number.isInteger(last) && last >= 0 ? last : null };
  }
  function mergeLearnRecords(a, b) {
    const ra = normalizeLearnRecord(a), rb = normalizeLearnRecord(b);
    const quiz = {};
    for (const k of new Set([...Object.keys(ra.quiz), ...Object.keys(rb.quiz)])) {
      const qa = ra.quiz[k] || { correct: 0, total: 0 }, qb = rb.quiz[k] || { correct: 0, total: 0 };
      quiz[k] = { correct: Math.max(qa.correct, qb.correct), total: Math.max(qa.total, qb.total) };
    }
    return {
      done: learnIntList([...ra.done, ...rb.done]),
      visited: learnIntList([...ra.visited, ...rb.visited]),
      quiz,
      last: rb.last != null ? rb.last : ra.last,
    };
  }
  function syncLearnCourseToServer(courseId) {
    if (!getMe()) return;
    const rec = readLearnProgress()[courseId];
    if (!rec) return;
    api('/api/learn/progress', { method: 'POST', body: { courseId, progress: rec } }).catch(() => {});
  }
  const learnHydrateInflight = new Map();
  async function hydrateLearnProgressFromServer() {
    const m = getMe();
    if (!m) return false;
    const key = `${m.role}_${m.id}`;
    if (sessionState.learnHydratedFor === key) return false;
    // 同一账号并发调用共用一次请求；失败不标记已同步，下次进入页面可重试
    if (learnHydrateInflight.has(key)) return learnHydrateInflight.get(key);
    const task = (async () => {
      try {
        const d = await api('/api/learn/progress');
        const now = getMe();
        if (!now || `${now.role}_${now.id}` !== key) return false; // 请求期间已退出或切换账号，丢弃结果
        const local = readLearnProgress();
        const remoteItems = d.items && typeof d.items === 'object' ? d.items : {};
        let changed = false;
        const toSync = [];
        // 取本地与服务端课程键的并集：本地离线新学、服务端还没有记录的课程也要参与合并与回传
        for (const cid of new Set([...Object.keys(local), ...Object.keys(remoteItems)])) {
          if (!/^[A-Za-z0-9_-]{1,64}$/.test(cid)) continue;
          const before = normalizeLearnRecord(local[cid]);
          const remoteNorm = normalizeLearnRecord(remoteItems[cid]);
          const merged = mergeLearnRecords(before, remoteNorm);
          if (JSON.stringify(merged) !== JSON.stringify(before)) { local[cid] = merged; changed = true; }
          // 本地有服务端没有的进度（如离线学习）时回传合并结果，避免只合并不落库
          if (JSON.stringify(merged) !== JSON.stringify(remoteNorm)) toSync.push([cid, merged]);
        }
        if (changed) writeLearnProgress(local);
        let syncFailed = false;
        if (toSync.length) {
          const results = await Promise.allSettled(toSync.map(([cid, rec]) => api('/api/learn/progress', { method: 'POST', body: { courseId: cid, progress: rec } })));
          syncFailed = results.some((r) => r.status === 'rejected');
        }
        if (!syncFailed) sessionState.learnHydratedFor = key;
        return changed;
      } catch { return false; }
      finally { learnHydrateInflight.delete(key); }
    })();
    learnHydrateInflight.set(key, task);
    return task;
  }
  function courseDoneIndexes(course) {
    const all = readLearnProgress();
    const raw = all[course.id] && Array.isArray(all[course.id].done) ? all[course.id].done : [];
    return learnIntList(raw).filter((i) => i < course.lessons.length);
  }
  function courseVisitedIndexes(course) {
    const all = readLearnProgress();
    const raw = all[course.id] && Array.isArray(all[course.id].visited) ? all[course.id].visited : [];
    return learnIntList(raw).filter((i) => i < course.lessons.length);
  }
  function markLessonVisited(courseId, idx) {
    const all = readLearnProgress();
    const rec = normalizeLearnRecord(all[courseId]);
    if (rec.visited.includes(Number(idx))) return;
    rec.visited = [...new Set([...rec.visited, Number(idx)])].sort((a, b) => a - b);
    if (rec.last == null) rec.last = Number(idx);
    all[courseId] = rec;
    writeLearnProgress(all);
    syncLearnCourseToServer(courseId);
  }
  function setLessonDone(courseId, idx, done = true) {
    const all = readLearnProgress();
    const rec = normalizeLearnRecord(all[courseId]);
    const set = new Set(rec.done);
    if (done) { set.add(Number(idx)); rec.visited = [...new Set([...rec.visited, Number(idx)])].sort((a, b) => a - b); }
    else set.delete(Number(idx));
    rec.done = [...set].filter((i) => Number.isInteger(i) && i >= 0).sort((a, b) => a - b);
    rec.last = Number(idx);
    all[courseId] = rec;
    writeLearnProgress(all);
    syncLearnCourseToServer(courseId);
  }
  function setLessonQuiz(courseId, idx, correct, total) {
    const all = readLearnProgress();
    const rec = normalizeLearnRecord(all[courseId]);
    const prev = rec.quiz[idx] || { correct: 0, total: 0 };
    rec.quiz[idx] = { correct: Math.max(prev.correct, Number(correct) || 0), total: Math.max(prev.total, Number(total) || 0) };
    rec.visited = [...new Set([...rec.visited, Number(idx)])].sort((a, b) => a - b);
    all[courseId] = rec;
    writeLearnProgress(all);
    syncLearnCourseToServer(courseId);
  }
  function getCourseGraph(course) {
    if (course.graph && Array.isArray(course.graph.nodes) && course.graph.nodes.length) return course.graph;
    const nodes = course.lessons.map((l, i) => ({ id: `l${i}`, name: l.title, desc: l.intro, lesson: i, row: 0 }));
    const edges = nodes.slice(1).map((n, i) => [`l${i}`, n.id]);
    return { nodes, edges };
  }
  function labsForAnyCourse(course, idx) {
    if (course.id === 'deep-learning') return labsForLesson(idx);
    return labsForMlCourse(course.id, idx);
  }
  function courseLabCards(course) {
    if (course.id === 'deep-learning') return DL_LAB_GROUPS.flatMap((group, li) => group.map((lab) => ({ ...lab, li })));
    const groups = ML_LAB_GROUPS[course.id] || {};
    return Object.entries(groups).flatMap(([li, labs]) => labs.map((lab) => ({ ...lab, li: Number(li) })));
  }
  function courseLabCount(course) {
    return course.id === 'deep-learning' ? DL_TOTAL_LABS : countMlLabs(course.id);
  }
  function lessonNodeState(course, lessonIdx, rec) {
    const lesson = course.lessons[lessonIdx];
    const r = normalizeLearnRecord(rec);
    const done = r.done.includes(lessonIdx);
    const visited = r.visited.includes(lessonIdx);
    const quiz = r.quiz[lessonIdx];
    const quizTotal = lesson && Array.isArray(lesson.quiz) ? lesson.quiz.length : 0;
    if (done && (quizTotal === 0 || (quiz && quiz.correct >= quizTotal))) return 'mastered';
    if (done || visited || (quiz && quiz.correct > 0)) return 'learning';
    return 'todo';
  }
  function courseProgressStats(course, rawRec) {
    const rec = normalizeLearnRecord(rawRec);
    const doneList = rec.done.filter((i) => i < course.lessons.length);
    const visitedList = rec.visited.filter((i) => i < course.lessons.length);
    let quizCorrect = 0, quizTotal = 0;
    const nodeStates = {};
    course.lessons.forEach((l, i) => {
      const total = Array.isArray(l.quiz) ? l.quiz.length : 0;
      quizTotal += total;
      quizCorrect += Math.min(total, rec.quiz[i]?.correct || 0);
    });
    const graph = getCourseGraph(course);
    graph.nodes.forEach((n) => { nodeStates[n.id] = lessonNodeState(course, n.lesson, rec); });
    const masteredNodes = Object.values(nodeStates).filter((x) => x === 'mastered').length;
    const learningNodes = Object.values(nodeStates).filter((x) => x === 'learning').length;
    const started = doneList.length > 0 || visitedList.length > 0 || quizCorrect > 0;
    return {
      rec, done: doneList, visited: visitedList, doneCount: doneList.length,
      totalLessons: course.lessons.length, quizCorrect, quizTotal,
      accuracy: quizTotal ? Math.round((quizCorrect / quizTotal) * 100) : 0,
      nodeStates, masteredNodes, learningNodes, totalNodes: graph.nodes.length, started,
    };
  }

  return {
    readLearnProgress, writeLearnProgress, normalizeLearnRecord, mergeLearnRecords, syncLearnCourseToServer,
    hydrateLearnProgressFromServer, courseDoneIndexes, courseVisitedIndexes, markLessonVisited, setLessonDone,
    setLessonQuiz, getCourseGraph, labsForAnyCourse, courseLabCards, courseLabCount, lessonNodeState, courseProgressStats,
  };
}
