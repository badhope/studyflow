'use strict';
const crypto = require('crypto');

function registerWrongbookRoutes(app, ctx) {
  const { CALC_DEFAULT_TOLERANCE, CODE_DEFAULT_LANGUAGE, CODE_DEFAULT_MEMORY_MB, CODE_DEFAULT_TIME_MS, CODE_LIMITS, EXAM_SK_TYPES, SH_UTC_OFFSET_MIN, WRONGBOOK_ALL_TYPES, WRONGBOOK_TEXT_TYPES, auth, buildExamReview, builtinEventInfo, classOwnedBy, contentDisposition, csvStringify, dbTimeMs, examLocalAutoCorrect, languageAvailable, loadBuiltinQuizEvents, loadExamAttempts, loadQuizAttempts, mapExam, mapQuestionBankRow, mapQuiz, normalizeAcceptedAnswers, normalizeTextAnswer, parseDateTime, parseExamQuestions, pickBestExamAttempt, pool, q, q1, runCodeSandbox, safeJson } = ctx;
// ---- v0.0.20 教师测验逐题分析 + 学员错题本（均从现有答卷实时计算，不新增表） ----
function quizAnswerIsCorrect(qq, given) {
  if (qq.type === 'fill' || qq.type === 'calc') return examLocalAutoCorrect(qq, given);
  if (qq.type === 'multiple') {
    const mine = Array.isArray(given) ? given.map(Number).filter((n) => Number.isInteger(n)) : [];
    const right = Array.isArray(qq.answer) ? qq.answer.map(Number).filter((n) => Number.isInteger(n)) : [];
    const a = [...new Set(mine)].sort((x, y) => x - y);
    const b = [...new Set(right)].sort((x, y) => x - y);
    return a.length === b.length && a.every((v, k) => v === b[k]);
  }
  return Number(given) === Number(qq.answer);
}

function quizAnswerIndexes(qq, given, fallback = null) {
  const valid = (n) => Number.isInteger(n) && n >= 0 && n < qq.options.length;
  if (qq.type === 'multiple') {
    const arr = Array.isArray(given) ? given : (fallback == null ? [] : fallback);
    return [...new Set((Array.isArray(arr) ? arr : [arr]).map(Number).filter(valid))].sort((a, b) => a - b);
  }
  const n = Number(given);
  if (valid(n)) return [n];
  const fb = Number(fallback);
  return valid(fb) ? [fb] : [];
}

function quizCorrectIndexes(qq) {
  if (qq.type === 'multiple') {
    return (Array.isArray(qq.answer) ? qq.answer : []).map(Number).filter((n) => Number.isInteger(n)).sort((a, b) => a - b);
  }
  if (qq.type === 'single' || qq.type === 'judge') return [Number(qq.answer)];
  return [];
}

function wrongBookTime(v) {
  return dbTimeMs(v) ?? 0;
}

// ---- v0.0.21 错题本知识点归类与已掌握标记 ----
const WRONG_BOOK_UNCLASSIFIED = '未分类';
function questionKpSignature(type, stem, options) {
  return [type, String(stem || '').trim(), (Array.isArray(options) ? options : []).map((o) => String(typeof o === 'string' ? o : (o && (o.title ?? o.text)) || '')).join('\u0001')].join('\u0002');
}
function buildQuestionKpLookup(questions) {
  const map = new Map();
  for (const q of questions || []) {
    const kp = String(q.knowledgePoint || '').trim().slice(0, 40);
    if (!kp) continue;
    const key = questionKpSignature(q.type, q.stem || q.title, q.options || []);
    if (!map.has(key)) map.set(key, kp);
  }
  return map;
}
function resolveQuestionKp(qq, lookup) {
  const own = String(qq && qq.knowledgePoint || '').trim().slice(0, 40);
  if (own) return own;
  if (!lookup) return '';
  const opts = qq.options || [];
  return lookup.get(questionKpSignature(qq.type, qq.stem || qq.title, opts)) || '';
}

async function buildStudentWrongBook(uid, opts = {}) {
  const items = new Map();
  const lockedQuizzes = [];
  let lockedWrongCount = 0;
  let reviewedQuizCount = 0;
  let reviewedExamCount = 0;

  // 旧快照没有 knowledgePoint 时，按题型 + 题干 + 选项回查当前班级题库补上知识点
  const bankRows = await q(
    `SELECT qb.* FROM integration_question qb
       JOIN integration_class_member m ON m.class_id=qb.class_id AND m.user_id=?`, [uid]);
  const kpLookup = buildQuestionKpLookup(bankRows.map(mapQuestionBankRow));

  const addOccurrence = ({ type, stem, options = [], correctIndexes = [], myIndexes = [], analysis, knowledgePoint, source, wrongAt, answerText = '', myAnswerText = '', tolerance = null, meta = null }) => {
    const key = [type, stem, options.join('\u0001'), correctIndexes.join(',')].join('\u0002');
    const ts = wrongBookTime(wrongAt);
    const kp = String(knowledgePoint || '').trim().slice(0, 40);
    let entry = items.get(key);
    if (!entry) {
      entry = {
        key, type, stem, options, correctIndexes, myIndexes, analysis: analysis || '',
        knowledgePoint: kp, answerText: answerText || '', myAnswerText: myAnswerText || '',
        tolerance: tolerance == null ? null : Number(tolerance), meta: meta || null,
        occurrences: 0, sources: [], latestSource: null, lastWrongAt: wrongAt, _ts: 0,
      };
      items.set(key, entry);
    }
    entry.occurrences += 1;
    entry.sources.push(source);
    if (ts >= entry._ts) {
      entry._ts = ts;
      entry.myIndexes = myIndexes;
      entry.correctIndexes = correctIndexes;
      entry.analysis = analysis || '';
      entry.answerText = answerText || '';
      entry.myAnswerText = myAnswerText || '';
      entry.tolerance = tolerance == null ? null : Number(tolerance);
      entry.meta = meta || null;
      if (kp) entry.knowledgePoint = kp;
      entry.lastWrongAt = wrongAt;
      entry.latestSource = source;
    }
  };
  const wrongRefText = (qq) => {
    if (qq.type === 'fill') return ((Array.isArray(qq.acceptedAnswers) && qq.acceptedAnswers.length) ? qq.acceptedAnswers : normalizeAcceptedAnswers(qq.answer)).join(' / ');
    if (qq.type === 'calc') return String(qq.answer == null ? '' : qq.answer);
    return String(qq.referenceAnswer || '').slice(0, 2000);
  };

  // 随堂测验：以最近一次作答为准；仍可重答的测验只提示错题数量，不下发题干答案解析，避免提前泄题
  const classFilter = opts.classId ? Number(opts.classId) : 0;
  const quizRows = await q(
    `SELECT q.*, c.name AS class_name
       FROM integration_quiz q
       JOIN integration_class c ON c.id=q.class_id
       JOIN integration_class_member m ON m.class_id=q.class_id AND m.user_id=?
       JOIN integration_quiz_submission s ON s.quiz_id=q.id AND s.user_id=?
      ${classFilter ? 'WHERE q.class_id=?' : ''}
      ORDER BY q.id DESC`, classFilter ? [uid, uid, classFilter] : [uid, uid]);
  for (const row of quizRows) {
    const quiz = mapQuiz(row);
    const attempts = await loadQuizAttempts(quiz.id, uid);
    const latest = attempts.length ? attempts[attempts.length - 1] : null;
    if (!latest) continue;
    const answers = Array.isArray(latest.answers) ? latest.answers : [];
    const canSubmit = quiz.status === 'open' && (quiz.maxAttempts === 0 || attempts.length < quiz.maxAttempts);
    let wrongCount = 0;
    quiz.questions.forEach((qq, i) => {
      if (!WRONGBOOK_ALL_TYPES.has(qq.type)) return;
      const given = answers[i];
      if (quizAnswerIsCorrect(qq, given)) return;
      wrongCount += 1;
      if (canSubmit) return;
      const kpResolved = resolveQuestionKp(qq, kpLookup);
      const src = {
        kind: 'quiz', id: quiz.id, title: quiz.title, classId: quiz.classId, className: row.class_name || '',
        attemptNo: latest.attemptNo, score: latest.score, submittedAt: latest.submittedAt,
        href: `#/student/quiz/${quiz.id}`,
      };
      if (WRONGBOOK_TEXT_TYPES.has(qq.type)) {
        addOccurrence({
          type: qq.type, stem: qq.stem, options: [], correctIndexes: [], myIndexes: [],
          answerText: wrongRefText(qq), myAnswerText: String(given == null ? '' : given),
          tolerance: qq.type === 'calc' ? (qq.tolerance == null ? CALC_DEFAULT_TOLERANCE : Number(qq.tolerance)) : null,
          meta: qq.type === 'fill' ? { acceptedAnswers: (Array.isArray(qq.acceptedAnswers) && qq.acceptedAnswers.length) ? qq.acceptedAnswers : normalizeAcceptedAnswers(qq.answer) } : null,
          analysis: qq.analysis || '', knowledgePoint: kpResolved, source: src, wrongAt: latest.submittedAt,
        });
        return;
      }
      const myIndexes = quizAnswerIndexes(qq, given);
      const correctIndexes = quizCorrectIndexes(qq);
      if (!correctIndexes.length || correctIndexes.some((n) => n < 0 || n >= qq.options.length)) return;
      addOccurrence({
        type: qq.type, stem: qq.stem, options: qq.options.slice(),
        correctIndexes, myIndexes, analysis: qq.analysis || '',
        knowledgePoint: kpResolved, source: src, wrongAt: latest.submittedAt,
      });
    });
    if (canSubmit) {
      if (wrongCount > 0) {
        lockedWrongCount += wrongCount;
        lockedQuizzes.push({
          id: quiz.id, title: quiz.title, className: row.class_name || '', wrongCount,
          attemptsLeft: quiz.maxAttempts === 0 ? null : Math.max(0, quiz.maxAttempts - attempts.length),
          href: `#/student/quiz/${quiz.id}`,
        });
      }
    } else {
      reviewedQuizCount += 1;
    }
  }

  // 正式考试：与学员端成绩单保持一致，按最高分（或唯一待批改的最近一次）作答复盘里的客观错题统计
  const examRows = await q(
    `SELECT e.*, c.name AS class_name
       FROM integration_exam e
       JOIN integration_class c ON c.id=e.class_id
       JOIN integration_class_member m ON m.class_id=e.class_id AND m.user_id=?
      WHERE e.status <> 'draft'
        AND EXISTS (SELECT 1 FROM integration_exam_submission s WHERE s.exam_id=e.id AND s.user_id=?)
        ${classFilter ? 'AND e.class_id=?' : ''}
      ORDER BY e.id DESC`, classFilter ? [uid, uid, classFilter] : [uid, uid]);
  for (const row of examRows) {
    const exam = mapExam(row);
    const attempts = await loadExamAttempts(exam.id, uid);
    const best = pickBestExamAttempt(attempts);
    if (!best) continue;
    reviewedExamCount += 1;
    const questions = parseExamQuestions(row);
    const review = buildExamReview(questions, best);
    review.forEach((r) => {
      if (!WRONGBOOK_ALL_TYPES.has(r.type) || r.correct || r.pending) return;
      if (r.type === 'code' && !r.graded) return;
      const src = {
        kind: 'exam', id: exam.id, title: exam.title, classId: exam.classId, className: row.class_name || '',
        attemptNo: best.attemptNo, score: best.score, totalScore: best.totalScore || exam.totalScore,
        submittedAt: best.submittedAt, href: `#/student/exam/${exam.id}`,
      };
      const qqRaw = questions.find((q) => q.id === r.id) || {};
      if (WRONGBOOK_TEXT_TYPES.has(r.type)) {
        const refText = r.type === 'fill' || r.type === 'calc' ? (r.referenceAnswer || wrongRefText(qqRaw)) : (r.referenceAnswer || '');
        addOccurrence({
          type: r.type, stem: r.title, options: [], correctIndexes: [], myIndexes: [],
          answerText: refText, myAnswerText: String(r.myText == null ? '' : r.myText).slice(0, 5000),
          tolerance: r.type === 'calc' ? (qqRaw.tolerance == null ? CALC_DEFAULT_TOLERANCE : Number(qqRaw.tolerance)) : null,
          meta: r.type === 'fill'
            ? { acceptedAnswers: (Array.isArray(qqRaw.acceptedAnswers) && qqRaw.acceptedAnswers.length) ? qqRaw.acceptedAnswers : normalizeAcceptedAnswers(qqRaw.answer) }
            : (r.type === 'code' ? { language: r.codeLanguage || qqRaw.language || CODE_DEFAULT_LANGUAGE, testCases: Array.isArray(qqRaw.testCases) ? qqRaw.testCases : [] } : null),
          analysis: r.analysis || '', knowledgePoint: resolveQuestionKp({ type: r.type, stem: r.title, options: [], knowledgePoint: r.knowledgePoint || '' }, kpLookup), source: src, wrongAt: best.submittedAt,
        });
        return;
      }
      if (!EXAM_SK_TYPES.has(r.type)) return;
      const opts = Array.isArray(r.options) ? r.options : [];
      const correctIndexes = opts.map((o, i) => (o.correct ? i : -1)).filter((i) => i >= 0);
      const myIndexes = (r.myOptionIds || [])
        .map((id) => opts.findIndex((o) => o.id === id))
        .filter((i) => i >= 0)
        .sort((a, b) => a - b);
      if (!correctIndexes.length) return;
      addOccurrence({
        type: r.type, stem: r.title, options: opts.map((o) => o.title),
        correctIndexes, myIndexes, analysis: r.analysis || '',
        knowledgePoint: resolveQuestionKp({ type: r.type, stem: r.title, options: r.options.map((o) => o.title), knowledgePoint: r.knowledgePoint || '' }, kpLookup),
        source: src, wrongAt: best.submittedAt,
      });
    });
  }

  // v0.28.0 针对性练习里做错的题也纳入错题本
  const tpRows = classFilter ? [] : await q("SELECT * FROM integration_targeted_practice WHERE user_id=? AND status='submitted' ORDER BY id DESC", [uid]);
  for (const tp of tpRows) {
    const pqs = typeof tp.questions_json === 'string' ? safeJson(tp.questions_json) : tp.questions_json;
    const pans = typeof tp.answers_json === 'string' ? safeJson(tp.answers_json) : tp.answers_json;
    if (!Array.isArray(pqs)) continue;
    pqs.forEach((qq, i) => {
      const ans = Array.isArray(pans) ? pans[i] : undefined;
      if (targetedPracticeCorrect(qq, ans)) return;
      const opts = Array.isArray(qq.options) ? qq.options : [];
      const correctIdx = qq.type === 'multiple' ? (qq.answer || []).map(Number).sort((a, b) => a - b) : [Number(qq.answer)];
      const myIdx = Array.isArray(ans) ? ans.map(Number).filter((n) => Number.isInteger(n)).sort((a, b) => a - b) : (Number.isInteger(Number(ans)) ? [Number(ans)] : []);
      if (!correctIdx.length || correctIdx.some((n) => n < 0 || n >= opts.length)) return;
      addOccurrence({
        type: qq.type, stem: qq.stem, options: opts.slice(), correctIndexes: correctIdx, myIndexes: myIdx,
        analysis: qq.analysis || '', knowledgePoint: qq.knowledgePoint || tp.knowledge_point || '',
        source: { kind: 'practice', id: tp.id, title: tp.title, classId: null, className: '', submittedAt: tp.submitted_at, score: tp.score, href: `#/student/practice/${tp.id}` },
        wrongAt: tp.submitted_at,
      });
    });
  }

  // v1.2.0 内置课自测错题也进入错题本
  const builtinWrongRows = classFilter ? [] : await q("SELECT id, payload, occurred_at FROM learn_event WHERE user_id=? AND event_type='builtin_quiz_submit' ORDER BY id DESC LIMIT 300", [uid]);
  for (const ev of builtinWrongRows) {
    const info = builtinEventInfo(ev);
    if (info.correct) continue;
    const opts = Array.isArray(info.options) ? info.options : [];
    const correctIdx = Array.isArray(info.correctIndexes) ? info.correctIndexes.map(Number).filter((n) => n >= 0 && n < opts.length) : [];
    if (!opts.length || !correctIdx.length) continue;
    const myIdx = Array.isArray(info.myIndexes) ? info.myIndexes.map(Number).filter((n) => n >= 0 && n < opts.length) : [];
    addOccurrence({
      type: 'single', stem: info.stem || '内置课自测题', options: opts.slice(), correctIndexes: correctIdx, myIndexes: myIdx,
      analysis: info.analysis || '', knowledgePoint: info.knowledgePoint || '',
      source: { kind: 'builtin', id: `${info.courseId || ''}:${info.lessonIndex}:${info.questionIndex}`, title: info.lessonTitle || info.courseTitle || '内置课自测', classId: null, className: info.courseTitle || '', submittedAt: ev.occurred_at, score: null, href: `#/learn/${info.courseId || 'deep-learning'}/${Number(info.lessonIndex || 0)}` },
      wrongAt: ev.occurred_at,
    });
  }

  const masteryRows = await q(
    'SELECT question_hash, mastered, mastered_at FROM integration_wrong_mastery WHERE user_id=?', [uid]);
  const masteryMap = new Map(masteryRows.map((m) => [String(m.question_hash), m]));
  const removalRows = await q(
    'SELECT question_hash, removed_at FROM integration_wrong_removal WHERE user_id=?', [uid]);
  const removalMap = new Map(removalRows.map((m) => [String(m.question_hash), m]));

  const decorated = [...items.values()].map(({ _ts, key, ...rest }) => {
    const id = crypto.createHash('sha1').update(key).digest('hex');
    const mark = masteryMap.get(id);
    // 掌握后又在更晚的测验 / 考试里做错，会自动回到「待攻克」
    const mastered = !!(mark && Number(mark.mastered) === 1 && mark.mastered_at && wrongBookTime(mark.mastered_at) >= _ts);
    rest.sources = rest.sources.slice().sort((a, b) => wrongBookTime(b.submittedAt) - wrongBookTime(a.submittedAt));
    // 同一秒内跨测验、考试出错时，最近来源仍要排在首位，保证 sources[0] 与 latestSource 一致
    if (rest.latestSource) {
      const li = rest.sources.indexOf(rest.latestSource);
      if (li > 0) rest.sources.unshift(...rest.sources.splice(li, 1));
    }
    return {
      ...rest, id,
      knowledgePoint: rest.knowledgePoint || WRONG_BOOK_UNCLASSIFIED,
      mastered, masteredAt: mastered ? mark.mastered_at : null,
      _ts, _key: key,
    };
  });
  // v0.0.23 手动移出错题本：移除时间不早于最近出错时间时隐藏；之后再次做错会自动回到错题本
  let removedCount = 0;
  const removedDecorated = [];
  const visibleDecorated = decorated.filter((it) => {
    const rm = removalMap.get(it.id);
    if (rm && rm.removed_at && wrongBookTime(rm.removed_at) >= it._ts) { removedCount += 1; removedDecorated.push(it); return false; }
    return true;
  });
  // 待攻克排在前面，已掌握收在后面；同组内按最近出错时间倒序
  visibleDecorated.sort((a, b) => (a.mastered ? 1 : 0) - (b.mastered ? 1 : 0) || b._ts - a._ts || a._key.localeCompare(b._key));
  const itemsOut = visibleDecorated.map(({ _ts, _key, ...it }) => it);
  const quizWrong = itemsOut.filter((x) => x.latestSource && x.latestSource.kind === 'quiz').length;
  const examWrong = itemsOut.filter((x) => x.latestSource && x.latestSource.kind === 'exam').length;
  const masteredCount = itemsOut.filter((x) => x.mastered).length;
  const pending = itemsOut.length - masteredCount;
  const byType = {};
  for (const it of itemsOut) byType[it.type] = (byType[it.type] || 0) + 1;
  const kpMap = new Map();
  for (const it of itemsOut) {
    const name = it.knowledgePoint;
    if (!kpMap.has(name)) kpMap.set(name, { name, total: 0, pending: 0, mastered: 0 });
    const row = kpMap.get(name);
    row.total += 1;
    if (it.mastered) row.mastered += 1; else row.pending += 1;
  }
  const knowledgePoints = [...kpMap.values()].sort((a, b) => {
    const au = a.name === WRONG_BOOK_UNCLASSIFIED ? 1 : 0;
    const bu = b.name === WRONG_BOOK_UNCLASSIFIED ? 1 : 0;
    return au - bu || b.pending - a.pending || b.total - a.total || a.name.localeCompare(b.name, 'zh-CN');
  });
  return {
    summary: {
      totalWrong: itemsOut.length, pending, mastered: masteredCount, quizWrong, examWrong, byType,
      lockedWrongCount, lockedQuizCount: lockedQuizzes.length,
      reviewedQuizCount, reviewedExamCount, builtinWrong: itemsOut.filter((x) => x.latestSource && x.latestSource.kind === 'builtin').length, removed: removedCount, knowledgePoints,
    },
    lockedQuizzes,
    items: itemsOut,
    removedItems: removedDecorated.map(({ _ts, _key, ...it }) => it),
  };
}

app.get('/api/student/wrong-book', auth('student'), async (req, res) => {
  const cid = Number(req.query.classId || 0);
  if (cid) {
    const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [cid, req.user.uid]);
    if (!member) return res.status(403).json({ error: '你不在该班级中' });
  }
  res.json(await buildStudentWrongBook(req.user.uid, { classId: cid || null }));
});

// v0.27.0 恢复被手动移出的错题（删除 removal 记录；题目若仍满足出错条件会自动回到错题本）
app.post('/api/student/wrong-book/:id/restore', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const id = String(req.params.id || '').trim().toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(id)) return res.status(400).json({ error: '错题编号不正确' });
  await q('DELETE FROM integration_wrong_removal WHERE user_id=? AND question_hash=?', [uid, id]);
  res.json({ ok: true, ...(await buildStudentWrongBook(uid)) });
});

// v0.0.21 学员标记 / 取消「已掌握」；只允许操作自己错题本中已解锁的题，返回更新后的完整错题本
app.patch('/api/student/wrong-book/:id/mastery', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const id = String(req.params.id || '').trim().toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(id)) return res.status(400).json({ error: '错题编号不正确' });
  const mastered = req.body?.mastered;
  if (typeof mastered !== 'boolean') return res.status(400).json({ error: '请明确标记为已掌握或待攻克' });
  const before = await buildStudentWrongBook(uid);
  if (!before.items.some((x) => x.id === id)) return res.status(404).json({ error: '错题不存在或尚未解锁' });
  if (mastered) {
    await q(
      `INSERT INTO integration_wrong_mastery (user_id, question_hash, mastered, mastered_at) VALUES (?,?,1,NOW(3))
       ON DUPLICATE KEY UPDATE mastered=1, mastered_at=NOW(3)`, [uid, id]);
  } else {
    await q(
      `INSERT INTO integration_wrong_mastery (user_id, question_hash, mastered, mastered_at) VALUES (?,?,0,NULL)
       ON DUPLICATE KEY UPDATE mastered=0, mastered_at=NULL`, [uid, id]);
  }
  res.json({ ok: true, ...(await buildStudentWrongBook(uid)) });
});

// ---- v0.0.22 错题重练组卷与导出 ----
const WRONG_PRACTICE_LIMIT = 30;
const WRONG_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
function fmtCsvTime(v) {
  if (!v) return '';
  const d = parseDateTime(v);
  return d ? d.utcOffset(SH_UTC_OFFSET_MIN).format('YYYY-MM-DD HH:mm:ss') : String(v);
}
// 统一 CSV 下载响应：csv-stringify 负责转义与 BOM / CRLF，这里只处理下载响应头与中文文件名回退
function sendCsvDownload(res, asciiName, displayName, rows) {
  const csv = csvStringify(rows.map((row) => row.map((v) => (v == null ? '' : String(v)))), { bom: true, record_delimiter: 'windows' });
  const ascii = String(asciiName || 'export.csv').replace(/[^A-Za-z0-9._-]/g, '_');
  const display = String(displayName || ascii).replace(/[\\/:*?"<>|]/g, '_');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', contentDisposition(display, { fallback: ascii }));
  res.send(csv);
}
function shuffleCopy(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function wrongAnswerLabel(indexes, options) {
  const arr = Array.isArray(indexes) ? indexes.slice().sort((a, b) => a - b) : [];
  if (!arr.length) return '未作答';
  return arr.map((i) => `${WRONG_LETTERS[i] || (i + 1)}. ${options && options[i] != null ? options[i] : ''}`).join('；');
}
function wrongOptionsText(options) {
  return (options || []).map((o, i) => `${WRONG_LETTERS[i] || (i + 1)}. ${o}`).join('；');
}
function wrongTypeLabel(type) {
  return ({ single: '单选题', multiple: '多选题', judge: '判断题', fill: '填空题', calc: '计算题', code: '编程题' })[type] || '题目';
}
function mapWrongPractice(row) {
  if (!row) return null;
  return {
    id: Number(row.id), userId: Number(row.user_id), title: row.title || '',
    questionCount: Number(row.question_count || 0),
    questions: typeof row.questions_json === 'string' ? safeJson(row.questions_json) : row.questions_json,
    answers: row.answers_json == null ? null : (typeof row.answers_json === 'string' ? safeJson(row.answers_json) : row.answers_json),
    status: row.status || 'open',
    score: row.score == null ? null : Number(row.score),
    correctCount: row.correct_count == null ? null : Number(row.correct_count),
    submittedAt: row.submitted_at || null,
    createdAt: row.created_at || null,
  };
}
function wrongPracticeView(row) {
  const p = mapWrongPractice(row);
  const questions = Array.isArray(p.questions) ? p.questions : [];
  const answers = Array.isArray(p.answers) ? p.answers : [];
  const base = {
    id: p.id, title: p.title, questionCount: p.questionCount, status: p.status,
    score: p.score, correctCount: p.correctCount, submittedAt: p.submittedAt, createdAt: p.createdAt,
  };
  if (p.status !== 'submitted') {
    // 交卷前不下发正确答案、解析与上次作答
    return {
      ...base,
      questions: questions.map((qq, i) => ({
        no: i + 1, type: qq.type, stem: qq.stem, options: qq.options || [], knowledgePoint: qq.knowledgePoint || WRONG_BOOK_UNCLASSIFIED,
        textAnswer: WRONGBOOK_TEXT_TYPES.has(qq.type), language: qq.language || '', selfCheck: qq.type === 'code' && !(Array.isArray(qq.testCases) && qq.testCases.length),
      })),
    };
  }
  return {
    ...base,
    questions: questions.map((qq, i) => {
      if (WRONGBOOK_TEXT_TYPES.has(qq.type)) {
        const raw = answers[i];
        const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : { text: String(raw == null ? '' : raw), correct: false };
        return {
          no: i + 1, type: qq.type, stem: qq.stem, options: [],
          knowledgePoint: qq.knowledgePoint || WRONG_BOOK_UNCLASSIFIED,
          textAnswer: true, correctIndexes: [], myIndexes: [], submittedIndexes: [],
          submittedText: String(obj.text || ''), answerText: qq.answerText || '', selfCheck: !!obj.selfCheck,
          language: qq.language || '', correct: !!obj.correct, analysis: qq.analysis || '', wrongId: qq.wrongId || '',
        };
      }
      const submitted = Array.isArray(answers[i]) ? answers[i] : [];
      const correctIndexes = Array.isArray(qq.correctIndexes) ? qq.correctIndexes.slice().sort((a, b) => a - b) : [];
      const correct = submitted.length === correctIndexes.length && submitted.every((x, k) => x === correctIndexes[k]);
      return {
        no: i + 1, type: qq.type, stem: qq.stem, options: qq.options || [],
        knowledgePoint: qq.knowledgePoint || WRONG_BOOK_UNCLASSIFIED,
        correctIndexes, myIndexes: Array.isArray(qq.myIndexes) ? qq.myIndexes : [],
        submittedIndexes: submitted, correct, analysis: qq.analysis || '', wrongId: qq.wrongId || '',
      };
    }),
  };
}
function wrongPracticeListItem(row) {
  return {
    id: Number(row.id), title: row.title || '', questionCount: Number(row.question_count || 0),
    status: row.status || 'open', score: row.score == null ? null : Number(row.score),
    correctCount: row.correct_count == null ? null : Number(row.correct_count),
    submittedAt: row.submitted_at || null, createdAt: row.created_at || null,
  };
}

app.get('/api/student/wrong-book/export.csv', auth('student'), async (req, res) => {
  const status = String(req.query.status || 'all');
  if (!['all', 'pending', 'mastered'].includes(status)) return res.status(400).json({ error: '学习状态筛选不正确' });
  const kp = String(req.query.kp || 'all').trim();
  const typeQ = String(req.query.type || 'all').trim();
  const wb = await buildStudentWrongBook(req.user.uid);
  const items = wb.items.filter((it) => {
    if (status === 'pending' && it.mastered) return false;
    if (status === 'mastered' && !it.mastered) return false;
    if (kp && kp !== 'all' && it.knowledgePoint !== kp) return false;
    if (typeQ && typeQ !== 'all' && it.type !== typeQ) return false;
    return true;
  });
  const header = ['序号', '题型', '知识点', '题干', '选项', '正确答案', '你上次的选择', '解析', '共错次数', '最近来源', '最近出错时间', '掌握状态'];
  const rows = [header];
  items.forEach((it, i) => {
    const src = it.latestSource || {};
    const kind = src.kind === 'exam' ? '正式考试' : '随堂测验';
    const isText = WRONGBOOK_TEXT_TYPES.has(it.type);
    rows.push([
      i + 1, wrongTypeLabel(it.type),
      it.knowledgePoint || WRONG_BOOK_UNCLASSIFIED, it.stem, isText ? '（文本 / 代码作答）' : wrongOptionsText(it.options),
      isText ? (it.answerText || '') : wrongAnswerLabel(it.correctIndexes, it.options),
      isText ? (it.myAnswerText || '未作答') : wrongAnswerLabel(it.myIndexes, it.options),
      it.analysis || '', it.occurrences || 0, `${kind}「${src.title || ''}」`,
      fmtCsvTime(src.submittedAt || it.lastWrongAt), it.mastered ? '已掌握' : '待攻克',
    ]);
  });
  sendCsvDownload(res, 'wrong-book.csv', '学习不通-错题本.csv', rows);
});

app.get('/api/student/wrong-book/practices', auth('student'), async (req, res) => {
  let page = req.query.page == null || req.query.page === '' ? 1 : Number(req.query.page);
  let pageSize = req.query.pageSize == null || req.query.pageSize === '' ? 20 : Number(req.query.pageSize);
  if (!Number.isInteger(page) || page < 1) return res.status(400).json({ error: '页码不正确' });
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 20) return res.status(400).json({ error: '每页数量需在 1–20 之间' });
  const total = Number((await q1('SELECT COUNT(*) AS n FROM integration_wrong_practice WHERE user_id=?', [req.user.uid]))?.n || 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (page > totalPages) page = totalPages;
  const rows = await q(
    `SELECT id, title, question_count, status, score, correct_count, submitted_at, created_at
       FROM integration_wrong_practice WHERE user_id=? ORDER BY id DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
    [req.user.uid]);
  res.json({ practices: rows.map(wrongPracticeListItem), total, page, pageSize, totalPages });
});

// v0.0.23 删除本人一套重练记录（未交卷 / 已交卷均可删除，不影响错题本与掌握状态）
app.delete('/api/student/wrong-book/practice/:id', auth('student'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: '重练卷不存在' });
  const r = await pool.query('DELETE FROM integration_wrong_practice WHERE id=? AND user_id=?', [id, req.user.uid]);
  if (!r[0].affectedRows) return res.status(404).json({ error: '重练卷不存在' });
  res.json({ ok: true, id });
});

app.post('/api/student/wrong-book/practice', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const body = req.body || {};
  const scope = body.scope == null || body.scope === '' ? 'pending' : String(body.scope);
  if (!['pending', 'all'].includes(scope)) return res.status(400).json({ error: '重练范围不正确' });
  const kp = typeof body.knowledgePoint === 'string' ? body.knowledgePoint.trim().slice(0, 40) : '';
  let count = 0;
  if (body.count != null && body.count !== '' && body.count !== 'all' && Number(body.count) !== 0) {
    count = Number(body.count);
    if (!Number.isInteger(count) || count < 1 || count > WRONG_PRACTICE_LIMIT) {
      return res.status(400).json({ error: `题量需要在 1–${WRONG_PRACTICE_LIMIT} 道之间` });
    }
  }
  const wb = await buildStudentWrongBook(uid);
  let poolItems = wb.items.filter((it) => (scope === 'all' ? true : !it.mastered));
  if (kp && kp !== 'all') poolItems = poolItems.filter((it) => it.knowledgePoint === kp);
  if (!poolItems.length) {
    return res.status(400).json({
      error: scope === 'pending'
        ? '待攻克错题里还没有符合条件的内容，可以换个知识点，或把范围切到全部错题'
        : '当前筛选下没有可用于重练的错题',
    });
  }
  const picked = shuffleCopy(poolItems).slice(0, count === 0 ? WRONG_PRACTICE_LIMIT : count);
  const questions = picked.map((it) => {
    const src0 = it.latestSource || {};
    if (WRONGBOOK_TEXT_TYPES.has(it.type)) {
      const meta = it.meta && typeof it.meta === 'object' ? it.meta : {};
      return {
        wrongId: it.id, type: it.type, stem: it.stem, options: [], correctIndexes: [], myIndexes: [],
        answerText: it.answerText || '', myAnswerText: it.myAnswerText || '',
        tolerance: it.tolerance == null ? null : Number(it.tolerance),
        acceptedAnswers: Array.isArray(meta.acceptedAnswers) ? meta.acceptedAnswers : [],
        language: meta.language || CODE_DEFAULT_LANGUAGE,
        testCases: Array.isArray(meta.testCases) ? meta.testCases.slice(0, CODE_LIMITS.testMax) : [],
        analysis: it.analysis || '', knowledgePoint: it.knowledgePoint || WRONG_BOOK_UNCLASSIFIED,
        occurrences: it.occurrences || 0,
        latestSource: { kind: src0.kind || '', title: src0.title || '', submittedAt: src0.submittedAt || it.lastWrongAt || null },
      };
    }
    let options = it.options.slice();
    let correctIndexes = it.correctIndexes.slice();
    let myIndexes = (it.myIndexes || []).slice();
    // 单选 / 多选打乱选项顺序，让每次重练都有新鲜感；判断题保持「正确 / 错误」顺序
    if (it.type !== 'judge' && options.length > 1) {
      const order = shuffleCopy(options.map((_, i) => i));
      options = order.map((i) => it.options[i]);
      const remap = new Map(order.map((oldPos, newPos) => [oldPos, newPos]));
      correctIndexes = it.correctIndexes.map((i) => remap.get(i)).filter((i) => i != null).sort((a, b) => a - b);
      myIndexes = (it.myIndexes || []).map((i) => remap.get(i)).filter((i) => i != null).sort((a, b) => a - b);
    }
    const src = it.latestSource || {};
    return {
      wrongId: it.id, type: it.type, stem: it.stem, options, correctIndexes, myIndexes,
      analysis: it.analysis || '', knowledgePoint: it.knowledgePoint || WRONG_BOOK_UNCLASSIFIED,
      occurrences: it.occurrences || 0,
      latestSource: { kind: src.kind || '', title: src.title || '', submittedAt: src.submittedAt || it.lastWrongAt || null },
    };
  });
  const title = kp && kp !== 'all' ? `错题重练 · ${kp}` : (scope === 'all' ? '错题重练 · 全部错题' : '错题重练 · 待攻克');
  const r = await pool.query(
    `INSERT INTO integration_wrong_practice (user_id, title, question_count, questions_json, status)
     VALUES (?,?,?,?,'open')`, [uid, title.slice(0, 120), questions.length, JSON.stringify(questions)]);
  const row = await q1('SELECT * FROM integration_wrong_practice WHERE id=?', [r[0].insertId]);
  res.json({ ok: true, practice: wrongPracticeView(row) });
});

app.get('/api/student/wrong-book/practice/:id', auth('student'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: '重练卷不存在' });
  const row = await q1('SELECT * FROM integration_wrong_practice WHERE id=? AND user_id=?', [id, req.user.uid]);
  if (!row) return res.status(404).json({ error: '重练卷不存在' });
  res.json({ practice: wrongPracticeView(row) });
});

app.post('/api/student/wrong-book/practice/:id/submit', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: '重练卷不存在' });
  const row = await q1('SELECT * FROM integration_wrong_practice WHERE id=? AND user_id=?', [id, uid]);
  if (!row) return res.status(404).json({ error: '重练卷不存在' });
  const p = mapWrongPractice(row);
  if (p.status === 'submitted') return res.status(409).json({ error: '这套重练卷已经交卷了，可以直接查看结果' });
  const questions = Array.isArray(p.questions) ? p.questions : [];
  const rawAnswers = Array.isArray(req.body?.answers) ? req.body.answers : null;
  if (!rawAnswers || rawAnswers.length !== questions.length) {
    return res.status(400).json({ error: '请完成全部题目后再交卷' });
  }
  const normalized = [];
  for (let i = 0; i < questions.length; i++) {
    const qq = questions[i];
    if (WRONGBOOK_TEXT_TYPES.has(qq.type)) {
      const raw = rawAnswers[i];
      const text = String(raw == null ? '' : raw).trim();
      if (!text) return res.status(400).json({ error: `第 ${i + 1} 题还没有作答` });
      if (text.length > 5000) return res.status(400).json({ error: `第 ${i + 1} 题答案过长（最多 5000 字）` });
      normalized.push({ text, correct: false, selfCheck: false });
      continue;
    }
    const raw = Array.isArray(rawAnswers[i]) ? rawAnswers[i] : (rawAnswers[i] == null ? [] : [rawAnswers[i]]);
    const arr = [...new Set(raw.map(Number).filter((n) => Number.isInteger(n)))].sort((a, b) => a - b);
    if (!arr.length) return res.status(400).json({ error: `第 ${i + 1} 题还没有作答` });
    if (arr.some((n) => n < 0 || n >= (qq.options || []).length)) return res.status(400).json({ error: `第 ${i + 1} 题的选项不正确` });
    if (qq.type !== 'multiple' && arr.length !== 1) return res.status(400).json({ error: `第 ${i + 1} 题只能选择一个选项` });
    normalized.push(arr);
  }
  let correctCount = 0;
  for (let i = 0; i < questions.length; i += 1) {
    const qq = questions[i];
    if (WRONGBOOK_TEXT_TYPES.has(qq.type)) {
      const rec = normalized[i];
      const text = rec.text;
      let ok = false;
      if (qq.type === 'fill') {
        const accepted = Array.isArray(qq.acceptedAnswers) && qq.acceptedAnswers.length ? qq.acceptedAnswers : String(qq.answerText || '').split('/').map((x) => x.trim()).filter(Boolean);
        const norm = normalizeTextAnswer(text);
        ok = accepted.length ? accepted.some((a) => normalizeTextAnswer(a) === norm) : norm === normalizeTextAnswer(qq.answerText || '');
      } else if (qq.type === 'calc') {
        const num = Number(text);
        const ans = Number(qq.answerText);
        const tol = qq.tolerance == null ? CALC_DEFAULT_TOLERANCE : Number(qq.tolerance);
        ok = text !== '' && Number.isFinite(num) && Number.isFinite(ans) && Math.abs(num - ans) <= tol + 1e-12;
      } else if (qq.type === 'code') {
        const tests = Array.isArray(qq.testCases) ? qq.testCases : [];
        if (tests.length && languageAvailable(qq.language || CODE_DEFAULT_LANGUAGE)) {
          try {
            const cr = await runCodeSandbox({ source: text, language: qq.language || CODE_DEFAULT_LANGUAGE, testCases: tests, timeLimitMs: CODE_DEFAULT_TIME_MS, memoryLimitMb: CODE_DEFAULT_MEMORY_MB });
            const total = Number(cr.totalCount || tests.length);
            ok = total > 0 && Number(cr.passedCount || 0) >= total;
            rec.selfCheck = false;
          } catch { ok = false; }
        } else {
          // 无测试用例时按“已提交并对照参考解析自评”处理，不计入正式成绩
          ok = true; rec.selfCheck = true;
        }
      }
      rec.correct = ok;
      if (ok) correctCount += 1;
      continue;
    }
    const correctIndexes = Array.isArray(qq.correctIndexes) ? qq.correctIndexes.slice().sort((a, b) => a - b) : [];
    const mine = normalized[i];
    if (mine.length === correctIndexes.length && mine.every((x, k) => x === correctIndexes[k])) correctCount += 1;
  }
  const score = Math.round((correctCount / Math.max(1, questions.length)) * 100);
  const r = await pool.query(
    `UPDATE integration_wrong_practice
        SET answers_json=?, status='submitted', score=?, correct_count=?, submitted_at=NOW(3)
      WHERE id=? AND user_id=? AND status='open'`,
    [JSON.stringify(normalized), score, correctCount, id, uid]);
  if (!r[0].affectedRows) return res.status(409).json({ error: '这套重练卷已经交卷了，可以直接查看结果' });
  const updated = await q1('SELECT * FROM integration_wrong_practice WHERE id=?', [id]);
  res.json({ ok: true, practice: wrongPracticeView(updated) });
});

app.get('/api/student/wrong-book/practice/:id/export.csv', auth('student'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: '重练卷不存在' });
  const row = await q1('SELECT * FROM integration_wrong_practice WHERE id=? AND user_id=?', [id, req.user.uid]);
  if (!row) return res.status(404).json({ error: '重练卷不存在' });
  const p = mapWrongPractice(row);
  const questions = Array.isArray(p.questions) ? p.questions : [];
  const answers = Array.isArray(p.answers) ? p.answers : [];
  const submitted = p.status === 'submitted';
  const header = ['序号', '题型', '知识点', '题干', '选项'];
  if (submitted) header.push('正确答案', '你的答案', '是否正确', '解析');
  else header.push('作答区');
  const rows = [header];
  questions.forEach((qq, i) => {
    const typeLabel = wrongTypeLabel(qq.type);
    const isText = WRONGBOOK_TEXT_TYPES.has(qq.type);
    const rowCells = [i + 1, typeLabel, qq.knowledgePoint || WRONG_BOOK_UNCLASSIFIED, qq.stem, isText ? '（文本 / 代码作答）' : wrongOptionsText(qq.options)];
    if (submitted) {
      if (isText) {
        const raw = answers[i];
        const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : { text: String(raw == null ? '' : raw), correct: false, selfCheck: false };
        rowCells.push(qq.answerText || '', String(obj.text || ''), obj.selfCheck ? '自评' : (obj.correct ? '正确' : '错误'), qq.analysis || '');
        rows.push(rowCells);
        return;
      }
      const mine = Array.isArray(answers[i]) ? answers[i] : [];
      const correctIndexes = Array.isArray(qq.correctIndexes) ? qq.correctIndexes.slice().sort((a, b) => a - b) : [];
      const ok = mine.length === correctIndexes.length && mine.every((x, k) => x === correctIndexes[k]);
      rowCells.push(wrongAnswerLabel(correctIndexes, qq.options), wrongAnswerLabel(mine, qq.options), ok ? '正确' : '错误', qq.analysis || '');
    } else {
      const box = qq.type === 'multiple' ? '□' : '○';
      rowCells.push((qq.options || []).map((o, j) => `${box} ${WRONG_LETTERS[j] || (j + 1)}`).join('  '));
    }
    rows.push(rowCells);
  });
  const fn = `${p.title || '错题重练卷'}-${p.id}.csv`;
  sendCsvDownload(res, `wrong-practice-${p.id}.csv`, fn, rows);
});

// ---- v0.0.23 错题手动移除与薄弱知识点趋势 ----
app.delete('/api/student/wrong-book/:id', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const id = String(req.params.id || '').trim().toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(id)) return res.status(400).json({ error: '错题编号不正确' });
  const before = await buildStudentWrongBook(uid);
  if (!before.items.some((x) => x.id === id)) return res.status(404).json({ error: '错题不存在或已经移除' });
  await q(
    `INSERT INTO integration_wrong_removal (user_id, question_hash, removed_at) VALUES (?,?,NOW(3))
     ON DUPLICATE KEY UPDATE removed_at=NOW(3)`, [uid, id]);
  res.json({ ok: true, ...(await buildStudentWrongBook(uid)) });
});

function pickBestQuizAttempt(attempts) {
  if (!attempts.length) return null;
  return attempts.slice().sort((a, b) => Number(b.score) - Number(a.score) || Number(b.attemptNo) - Number(a.attemptNo))[0];
}

function targetedPracticeCorrect(qq, answer) {
  if (!qq) return false;
  if (qq.type === 'multiple') {
    const a = Array.isArray(answer) ? answer.map(Number).filter((n) => Number.isInteger(n)).sort((x, y) => x - y) : [];
    const b = Array.isArray(qq.answer) ? qq.answer.map(Number).filter((n) => Number.isInteger(n)).sort((x, y) => x - y) : [];
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }
  return Number(answer) === Number(qq.answer);
}

// 把一次答题记录拆成「知识点 × 对错」样本；随堂测验取每人最高分一次，正式考试取最高已批改一次，口径与学情一致
async function collectKpSamples({ classId = null, studentUid = null } = {}) {
  const classes = classId
    ? await q('SELECT id, name FROM integration_class WHERE id=?', [classId])
    : await q(
      `SELECT DISTINCT c.id, c.name FROM integration_class c
         JOIN integration_class_member m ON m.class_id=c.id WHERE m.user_id=? ORDER BY c.id`, [studentUid]);
  const samples = [];
  let ord = 0;
  const pushSample = ({ name, correct, ts, studentId, studentName, eventKey }) => {
    samples.push({
      name: String(name || WRONG_BOOK_UNCLASSIFIED).trim() || WRONG_BOOK_UNCLASSIFIED,
      correct: !!correct, ts: Number(ts) || 0, eventKey: String(eventKey || `ev:${ord}`),
      studentId: studentId == null ? null : Number(studentId), studentName: studentName || '', _ord: ord++,
    });
  };
  for (const cls of classes) {
    const members = studentUid
      ? [{ id: studentUid, name: '' }]
      : await q(
        `SELECT u.id, u.name FROM integration_class_member m JOIN users u ON u.id=m.user_id
          WHERE m.class_id=? ORDER BY u.id`, [cls.id]);
    const bankRows = await q('SELECT * FROM integration_question WHERE class_id=?', [cls.id]);
    const kpLookup = buildQuestionKpLookup(bankRows.map(mapQuestionBankRow));
    const quizRows = await q('SELECT * FROM integration_quiz WHERE class_id=? ORDER BY id', [cls.id]);
    const examRows = await q("SELECT * FROM integration_exam WHERE class_id=? AND status <> 'draft' ORDER BY id", [cls.id]);
    for (const m of members) {
      for (const qrow of quizRows) {
        const quiz = mapQuiz(qrow);
        const best = pickBestQuizAttempt(await loadQuizAttempts(quiz.id, m.id));
        if (!best) continue;
        const answers = Array.isArray(best.answers) ? best.answers : [];
        quiz.questions.forEach((qq, i) => {
          const kp = resolveQuestionKp(qq, kpLookup) || WRONG_BOOK_UNCLASSIFIED;
          pushSample({
            name: kp, correct: quizAnswerIsCorrect(qq, answers[i]), ts: wrongBookTime(best.submittedAt),
            studentId: m.id, studentName: m.name || '', eventKey: `quiz:${quiz.id}:${m.id}`,
          });
        });
      }
      for (const erow of examRows) {
        const best = pickBestExamAttempt(await loadExamAttempts(erow.id, m.id));
        if (!best) continue;
        const questions = parseExamQuestions(erow);
        const review = buildExamReview(questions, best);
        for (const r of review) {
          if (r.pending) continue;
          const opts = Array.isArray(r.options) ? r.options : [];
          const kp = resolveQuestionKp({
            type: r.type, stem: r.title || '', options: opts.map((o) => o.title), knowledgePoint: r.knowledgePoint || '',
          }, kpLookup) || WRONG_BOOK_UNCLASSIFIED;
          pushSample({
            name: kp, correct: !!r.correct, ts: wrongBookTime(best.submittedAt),
            studentId: m.id, studentName: m.name || '', eventKey: `exam:${erow.id}:${m.id}`,
          });
        }
      }
      const bEvs = await loadBuiltinQuizEvents(m.id, 200);
      for (const ev of bEvs) {
        const info = builtinEventInfo(ev);
        pushSample({ name: info.knowledgePoint || WRONG_BOOK_UNCLASSIFIED, correct: !!info.correct, ts: info._ts, studentId: m.id, studentName: m.name || '', eventKey: `builtin:${info.courseId || ''}:${info.lessonIndex}:${info.questionIndex}:${info._id}` });
      }
    }
  }
  if (studentUid && !classId) {
    const bEvs = await loadBuiltinQuizEvents(studentUid, 300);
    for (const ev of bEvs) {
      const info = builtinEventInfo(ev);
      pushSample({ name: info.knowledgePoint || WRONG_BOOK_UNCLASSIFIED, correct: !!info.correct, ts: info._ts, studentId: studentUid, studentName: '', eventKey: `builtin:${info.courseId || ''}:${info.lessonIndex}:${info.questionIndex}:${info._id}` });
    }
  }
  // v0.28.0 针对性练习也作为学员个人知识追踪样本（只用于学员自身掌握度，不进教师班级统计）
  if (studentUid && !classId) {
    const tpRows = await q("SELECT * FROM integration_targeted_practice WHERE user_id=? AND status='submitted' ORDER BY id", [studentUid]);
    for (const tp of tpRows) {
      const pqs = typeof tp.questions_json === 'string' ? safeJson(tp.questions_json) : tp.questions_json;
      const pans = typeof tp.answers_json === 'string' ? safeJson(tp.answers_json) : tp.answers_json;
      if (!Array.isArray(pqs)) continue;
      pqs.forEach((qq, i) => {
        const name = qq.knowledgePoint || tp.knowledge_point || WRONG_BOOK_UNCLASSIFIED;
        pushSample({ name, correct: targetedPracticeCorrect(qq, Array.isArray(pans) ? pans[i] : undefined), ts: wrongBookTime(tp.submitted_at), studentId: studentUid, studentName: '', eventKey: `practice:${tp.id}` });
      });
    }
  }
  return samples;
}

function summarizeKpSamples(samples) {
  const grouped = new Map();
  for (const smp of samples) {
    if (!grouped.has(smp.name)) grouped.set(smp.name, []);
    grouped.get(smp.name).push(smp);
  }
  const rows = [...grouped.entries()].map(([name, list]) => {
    list.sort((a, b) => a.ts - b.ts || a._ord - b._ord);
    const total = list.length;
    const correct = list.filter((x) => x.correct).length;
    // 趋势按「测评事件」而不是单道题计算：一次测验 / 考试里同一知识点的多道题合成一个事件，避免同卷题序被当成走势
    const eventMap = new Map();
    for (const x of list) {
      if (!eventMap.has(x.eventKey)) eventMap.set(x.eventKey, { ts: x.ts, ord: x._ord, correct: 0, total: 0 });
      const ev = eventMap.get(x.eventKey);
      ev.correct += x.correct ? 1 : 0;
      ev.total += 1;
    }
    const events = [...eventMap.values()].sort((a, b) => a.ts - b.ts || a.ord - b.ord);
    const eventAccs = events.map((ev) => Math.round((ev.correct / Math.max(1, ev.total)) * 100));
    const avgOf = (arr) => arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null;
    const recentAccuracy = avgOf(eventAccs.slice(-5));
    const previousAccuracy = avgOf(eventAccs.slice(-10, -5));
    const weightedAccuracy = total ? Math.round((correct / total) * 100) : 0;
    const recentEvents = events.slice(-5);
    const recentTotal = recentEvents.reduce((a, ev) => a + ev.total, 0);
    const recentCorrect = recentEvents.reduce((a, ev) => a + ev.correct, 0);
    const recentWeightedAccuracy = recentTotal ? Math.round((recentCorrect / recentTotal) * 100) : null;
    const delta = previousAccuracy == null ? null : recentAccuracy - previousAccuracy;
    const trend = previousAccuracy == null ? 'new' : (delta >= 10 ? 'up' : (delta <= -10 ? 'down' : 'flat'));
    const ids = new Set(list.map((x) => x.studentId).filter((v) => v != null));
    const wrongStudents = [...new Set(list.filter((x) => !x.correct && x.studentName).map((x) => x.studentName))];
    return {
      name, total, correct, wrong: total - correct, accuracy: total ? Math.round((correct / total) * 100) : 0,
      weightedAccuracy, recentWeightedAccuracy,
      recentAccuracy, previousAccuracy, delta, trend, assessmentCount: events.length,
      studentCount: ids.size, wrongStudents, wrongStudentCount: wrongStudents.length,
    };
  });
  // 最容易出错的排在最前；「未分类」放最后，提示优先补齐题库知识点
  rows.sort((a, b) => {
    const au = a.name === WRONG_BOOK_UNCLASSIFIED ? 1 : 0;
    const bu = b.name === WRONG_BOOK_UNCLASSIFIED ? 1 : 0;
    return au - bu || a.accuracy - b.accuracy || b.wrong - a.wrong || b.total - a.total || a.name.localeCompare(b.name, 'zh-CN');
  });
  return rows;
}

app.get('/api/student/wrong-book/weak-kps', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const cid = Number(req.query.classId || 0);
  if (cid) {
    const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [cid, uid]);
    if (!member) return res.status(403).json({ error: '你不在该班级中' });
  }
  const samples = await collectKpSamples(cid ? { classId: cid } : { studentUid: uid });
  const knowledgePoints = summarizeKpSamples(samples);
  const wb = await buildStudentWrongBook(uid, { classId: cid || null });
  const statMap = new Map((wb.summary.knowledgePoints || []).map((k) => [k.name, k]));
  for (const k of knowledgePoints) {
    const st = statMap.get(k.name);
    k.pending = st ? st.pending : 0;
    k.mastered = st ? st.mastered : 0;
  }
  // 学员视角：当前还有待攻克错题的知识点排前面，再按答对率从低到高；「未分类」放最后
  knowledgePoints.sort((a, b) => {
    const ap = a.pending > 0 ? 0 : 1;
    const bp = b.pending > 0 ? 0 : 1;
    const au = a.name === WRONG_BOOK_UNCLASSIFIED ? 1 : 0;
    const bu = b.name === WRONG_BOOK_UNCLASSIFIED ? 1 : 0;
    return ap - bp || au - bu || a.accuracy - b.accuracy || b.pending - a.pending || b.wrong - a.wrong || a.name.localeCompare(b.name, 'zh-CN');
  });
  res.json({
    summary: { sampleCount: samples.length, knowledgePointCount: knowledgePoints.length },
    knowledgePoints,
  });
});

app.get('/api/teacher/classes/:id/weak-kps', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const samples = await collectKpSamples({ classId });
  const knowledgePoints = summarizeKpSamples(samples);
  const studentCount = new Set(samples.map((x) => x.studentId).filter((v) => v != null)).size;
  res.json({
    summary: { sampleCount: samples.length, knowledgePointCount: knowledgePoints.length, studentCount },
    knowledgePoints,
  });
});

  return { WRONG_BOOK_UNCLASSIFIED, buildQuestionKpLookup, buildStudentWrongBook, collectKpSamples, quizAnswerIndexes, quizAnswerIsCorrect, quizCorrectIndexes, resolveQuestionKp, sendCsvDownload, shuffleCopy, summarizeKpSamples, targetedPracticeCorrect, wrongBookTime, wrongTypeLabel };
};

module.exports = { registerWrongbookRoutes };
