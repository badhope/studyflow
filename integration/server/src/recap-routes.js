'use strict';

function registerRecapRoutes(app, ctx) {
  const { CALC_DEFAULT_TOLERANCE, addEvent, auth, classOwnedBy, collectAiReply, dayjs, getAiEngineStatus, loadQuizAttempts, mapQuiz, normalizeAcceptedAnswers, optionDisplayOrder, pool, q, q1, quizAnswerIsCorrect, quizQuestionDisplayOrder, sendPushToUsers } = ctx;
// ================= v0.30.0 课堂互动、直播回放与 AI 复盘 =================
// E2：生成课堂复盘（确定性统计 + 在线时 AI 润色），教师确认后可发布为班级公告
app.post('/api/teacher/classes/:id/recap', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  try {
    const members = await q('SELECT m.user_id, u.name FROM integration_class_member m JOIN users u ON u.id=m.user_id WHERE m.class_id=?', [classId]);
    const memberIds = new Set(members.map((m) => Number(m.user_id)));
    const nameOf = new Map(members.map((m) => [Number(m.user_id), m.name || '学员']));
    const signin = await q1('SELECT * FROM integration_signin WHERE class_id=? ORDER BY id DESC LIMIT 1', [classId]);
    let signinInfo = null;
    if (signin) {
      const recs = await q('SELECT user_id FROM integration_signin_record WHERE signin_id=?', [signin.id]);
      const signed = new Set(recs.map((r) => Number(r.user_id)));
      const missing = members.filter((m) => !signed.has(Number(m.user_id))).map((m) => m.name || '学员');
      signinInfo = { id: signin.id, title: signin.title || '', mode: signin.mode || 'code', signed: signed.size, total: members.length, missing: missing.slice(0, 8), missingCount: missing.length };
    }
    const quizRow = await q1("SELECT * FROM integration_quiz WHERE class_id=? AND status<>'draft' ORDER BY id DESC LIMIT 1", [classId]).catch(() => null);
    let quizInfo = null;
    if (quizRow) {
      const st = await q1('SELECT COUNT(*) AS n, AVG(score) AS avg FROM integration_quiz_submission WHERE quiz_id=?', [quizRow.id]);
      quizInfo = { id: quizRow.id, title: quizRow.title, submitted: Number(st?.n || 0), avgScore: st && st.n ? Math.round(Number(st.avg)) : null, passLine: Number(quizRow.pass_score || 60) };
    }
    const pollRow = await q1('SELECT * FROM integration_poll WHERE class_id=? ORDER BY id DESC LIMIT 1', [classId]).catch(() => null);
    let pollInfo = null;
    if (pollRow) {
      const votes = await q('SELECT option_idx, COUNT(*) AS n FROM integration_poll_vote WHERE poll_id=? GROUP BY option_idx', [pollRow.id]);
      const total = votes.reduce((a, v) => a + Number(v.n || 0), 0);
      let opts = [];
      try { opts = typeof pollRow.options === 'string' ? JSON.parse(pollRow.options) : (pollRow.options || []); } catch { opts = []; }
      const leader = votes.slice().sort((a, b) => Number(b.n) - Number(a.n))[0];
      pollInfo = { id: pollRow.id, title: pollRow.title, total, leading: leader && opts[leader.option_idx] ? `${opts[leader.option_idx]}（${leader.n} 票）` : '' };
    }
    const rushRow = await q1("SELECT * FROM integration_rush WHERE class_id=? ORDER BY id DESC LIMIT 1", [classId]).catch(() => null);
    let rushInfo = null;
    if (rushRow) {
      const n = await q1('SELECT COUNT(*) AS n FROM integration_rush_response WHERE rush_id=?', [rushRow.id]);
      rushInfo = { id: rushRow.id, question: rushRow.question || '', responded: Number(n?.n || 0) };
    }
    const discCount = await q1('SELECT COUNT(*) AS n FROM integration_discussion WHERE class_id=?', [classId]).catch(() => ({ n: 0 }));
    const homework = await q1("SELECT h.title, COUNT(s.user_id) AS submitted FROM integration_homework h LEFT JOIN integration_homework_submission s ON s.homework_id=h.id WHERE h.class_id=? GROUP BY h.id ORDER BY h.id DESC LIMIT 1", [classId]).catch(() => null);
    const recentEvents = await q('SELECT event_type, payload, created_at FROM learn_event WHERE class_id=? ORDER BY id DESC LIMIT 30', [classId]).catch(() => []);
    const stats = {
      className: own.cls.name, term: own.cls.term || '', memberCount: members.length,
      signin: signinInfo, quiz: quizInfo, poll: pollInfo, rush: rushInfo,
      discussionCount: Number(discCount?.n || 0), homework: homework ? { title: homework.title, submitted: Number(homework.submitted || 0) } : null,
      recentEventCount: recentEvents.length,
    };
    const lines = [];
    lines.push(`# 《${own.cls.name}》课堂复盘`);
    lines.push(`- 班级人数：${members.length} 人`);
    if (signinInfo) lines.push(`- 签到：${signinInfo.title || '课堂签到'}，已签 ${signinInfo.signed}/${signinInfo.total} 人${signinInfo.missingCount ? `；未签 ${signinInfo.missingCount} 人（${signinInfo.missing.join('、')}${signinInfo.missingCount > signinInfo.missing.length ? ' 等' : ''}）` : '，全员到齐'}`);
    else lines.push('- 签到：这节课还没有发起签到记录。');
    if (quizInfo) lines.push(`- 随堂测验：${quizInfo.title}，已交 ${quizInfo.submitted} 人，平均分 ${quizInfo.avgScore == null ? '—' : quizInfo.avgScore}（及格线 ${quizInfo.passLine}）`);
    if (pollInfo) lines.push(`- 投票：${pollInfo.title}，共 ${pollInfo.total} 票${pollInfo.leading ? `，最集中的选项：${pollInfo.leading}` : ''}`);
    if (rushInfo) lines.push(`- 抢答：${rushInfo.question}，${rushInfo.responded} 人参与`);
    if (homework) lines.push(`- 最近作业：${homework.title}，已提交 ${homework.submitted} 人`);
    lines.push(`- 主题讨论：共 ${Number(discCount?.n || 0)} 个话题`);
    const deterministic = lines.join('\n');
    let finalText = deterministic, source = 'stats';
    try {
      const st = await getAiEngineStatus();
      if (st.online) {
        const reply = await collectAiReply({
          message: '请根据下面的课堂真实数据，用中文生成一份简洁、可发布的课堂复盘：先列 3 条关键事实（带数字），再给 1 条下一步教学建议；不要编造数据。',
          platformContext: `## 课堂真实数据\n${deterministic}\n\n## 最近事件类型\n${recentEvents.slice(0, 12).map((e) => e.event_type).join('、') || '无'}`,
        });
        if (reply.text && reply.text.length >= 20) { finalText = reply.text; source = 'ai'; }
      }
    } catch (e) { /* 回退确定性统计 */ }
    const title = `课堂复盘 · ${own.cls.name} · ${dayjs().utcOffset(480).format('MM-DD HH:mm')}`;
    const r = await pool.query("INSERT INTO integration_class_recap (class_id, teacher_id, title, summary_json, text, status) VALUES (?,?,?,?,?,'draft')", [classId, req.user.uid, title.slice(0, 160), JSON.stringify(stats), finalText]);
    const row = await q1('SELECT * FROM integration_class_recap WHERE id=?', [r[0].insertId]);
    res.json({ ok: true, recap: { id: row.id, title: row.title, text: row.text, stats, source, status: row.status, createdAt: row.created_at } });
  } catch (e) { res.status(500).json({ error: String(e && e.message || e).slice(0, 200) }); }
});
app.get('/api/teacher/classes/:id/recaps', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const rows = await q('SELECT id, title, text, status, published_at, created_at FROM integration_class_recap WHERE class_id=? ORDER BY id DESC LIMIT 10', [classId]);
  res.json({ recaps: rows.map((r) => ({ id: r.id, title: r.title, text: r.text, status: r.status, publishedAt: r.published_at, createdAt: r.created_at })) });
});
app.post('/api/teacher/recaps/:id/publish', auth('teacher'), async (req, res) => {
  const row = await q1('SELECT * FROM integration_class_recap WHERE id=?', [Number(req.params.id)]);
  if (!row) return res.status(404).json({ error: '复盘不存在' });
  const own = await classOwnedBy(row.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  if (row.status === 'published') return res.json({ ok: true, already: true });
  await q('INSERT INTO integration_announcement (class_id, teacher_id, title, content) VALUES (?,?,?,?)', [row.class_id, req.user.uid, row.title.slice(0, 120), String(row.text || '').slice(0, 5000)]);
  await q("UPDATE integration_class_recap SET status='published', published_at=NOW() WHERE id=?", [row.id]);
  res.json({ ok: true });
});

// E4：一键提醒未签到学员（写入站内提醒，不改变签到状态）
app.post('/api/teacher/signins/:id/remind', auth('teacher'), async (req, res) => {
  const signin = await q1('SELECT * FROM integration_signin WHERE id=?', [Number(req.params.id)]);
  if (!signin) return res.status(404).json({ error: '签到不存在' });
  const own = await classOwnedBy(signin.class_id, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const members = await q('SELECT m.user_id, u.name FROM integration_class_member m JOIN users u ON u.id=m.user_id WHERE m.class_id=?', [signin.class_id]);
  const signedRows = await q('SELECT user_id FROM integration_signin_record WHERE signin_id=?', [signin.id]);
  const signed = new Set(signedRows.map((r) => Number(r.user_id)));
  const missing = members.filter((m) => !signed.has(Number(m.user_id)));
  const message = `课堂签到提醒：${signin.title || '课堂签到'}还有 ${missing.length} 位同学未签到，请在截止前完成。`.slice(0, 480);
  for (const m of missing) {
    await q('INSERT INTO integration_reminder (class_id, student_id, teacher_id, message) VALUES (?,?,?,?)', [signin.class_id, m.user_id, req.user.uid, message]);
  }
  let pushResult = null;
  try { pushResult = await sendPushToUsers(missing.map((m) => m.user_id), { title: '课堂签到提醒', body: message, url: `#/student/class/${signin.class_id}?tab=checkin`, tag: `signin-${signin.id}`, urgency: 'high' }, { q, force: true }); } catch (e) { console.warn('[hub] push signin remind failed:', e.message); }
  res.json({ ok: true, reminded: missing.length, push: pushResult });
});

app.get('/api/student/quizzes/:id', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const row = await q1(
    `SELECT q.*, c.name AS class_name, COALESCE(co.title, '') AS course_title
       FROM integration_quiz q JOIN integration_class c ON c.id=q.class_id
       LEFT JOIN courses co ON co.id=q.course_id WHERE q.id=?`, [Number(req.params.id)]);
  if (!row) return res.status(404).json({ error: '测验不存在' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [row.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  const quiz = mapQuiz(row);
  const attempts = await loadQuizAttempts(quiz.id, uid);
  const used = attempts.length;
  const latest = used ? attempts[used - 1] : null;
  const best = used ? [...attempts].sort((a, b) => b.score - a.score || a.attemptNo - b.attemptNo)[0] : null;
  const attemptsLeft = quiz.maxAttempts === 0 ? null : Math.max(0, quiz.maxAttempts - used);
  const canSubmit = quiz.status === 'open' && (quiz.maxAttempts === 0 || used < quiz.maxAttempts);
  const canReview = !canSubmit && !!latest;
  let my = null;
  if (best && latest) {
    my = {
      submitted: true, score: best.score, correctCount: best.correctCount, totalCount: best.totalCount,
      submittedAt: best.submittedAt, passed: best.score >= Number(quiz.passScore),
      attemptNo: best.attemptNo, bestAttemptNo: best.attemptNo, latestAttemptNo: latest.attemptNo,
      attemptsUsed: used, maxAttempts: quiz.maxAttempts, attemptsLeft, canRetake: canSubmit,
      attempts: attempts.map((a) => ({
        attemptNo: a.attemptNo, score: a.score, correctCount: a.correctCount, totalCount: a.totalCount,
        submittedAt: a.submittedAt, passed: a.score >= Number(quiz.passScore), isBest: a.attemptNo === best.attemptNo,
      })),
    };
  }
  // 还能作答时按（测验+学员+次数）确定性打乱题序与选项且不下发答案；停止作答后按原始顺序展示答案解析
  const attemptNo = used + 1;
  let displayPairs = quiz.questions.map((qq, i) => ({ qq, i }));
  if (canSubmit && quiz.shuffleQuestions && displayPairs.length > 1) {
    const order = quizQuestionDisplayOrder(quiz.id, uid, attemptNo, displayPairs.length);
    displayPairs = order.map((origIdx) => displayPairs[origIdx]);
  }
  const questions = displayPairs.map(({ qq, i }) => {
    let options = qq.options;
    if (canSubmit && quiz.shuffleOptions && (qq.type === 'single' || qq.type === 'multiple')) {
      options = optionDisplayOrder(quiz.id, uid, i, qq.options.length).map((idx) => qq.options[idx]);
    }
    const out = { index: i, type: qq.type, stem: qq.stem, options };
    if (qq.type === 'calc') out.tolerance = qq.tolerance == null ? CALC_DEFAULT_TOLERANCE : qq.tolerance;
    if (canReview) {
      out.answer = qq.answer;
      if (qq.type === 'fill') out.acceptedAnswers = (Array.isArray(qq.acceptedAnswers) && qq.acceptedAnswers.length) ? qq.acceptedAnswers : normalizeAcceptedAnswers(qq.answer);
      out.analysis = qq.analysis || '';
    }
    return out;
  });
  res.json({
    quiz: {
      id: quiz.id, classId: quiz.classId, className: row.class_name, courseId: quiz.courseId, courseTitle: row.course_title || '',
      title: quiz.title, passScore: quiz.passScore, maxAttempts: quiz.maxAttempts, shuffleOptions: quiz.shuffleOptions, shuffleQuestions: quiz.shuffleQuestions,
      questionCount: quiz.questionCount, status: quiz.status, createdAt: quiz.createdAt,
    },
    questions,
    my,
    myAnswers: canReview && latest ? latest.answers : null,
    canSubmit,
    review: canReview,
  });
});

app.post('/api/student/quizzes/:id/submit', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const quizId = Number(req.params.id);
  const row = await q1('SELECT * FROM integration_quiz WHERE id=?', [quizId]);
  if (!row) return res.status(404).json({ error: '测验不存在' });
  const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [row.class_id, uid]);
  if (!member) return res.status(403).json({ error: '你不在该班级中' });
  if (row.status !== 'open') return res.status(400).json({ error: '测验已结束，无法提交' });
  const quiz = mapQuiz(row);
  const attempts = await loadQuizAttempts(quizId, uid);
  const used = attempts.length;
  if (quiz.maxAttempts > 0 && used >= quiz.maxAttempts) {
    return res.status(409).json({ error: `已达到作答次数上限（最多 ${quiz.maxAttempts} 次）` });
  }
  const raw = Array.isArray(req.body?.answers) ? req.body.answers : [];
  if (raw.length !== quiz.questions.length) return res.status(400).json({ error: '请完成全部题目后再提交' });
  const answers = [];
  for (let i = 0; i < quiz.questions.length; i++) {
    const qq = quiz.questions[i];
    const given = raw[i];
    if (qq.type === 'fill' || qq.type === 'calc') {
      const base = typeof given === 'string' ? given : (typeof given === 'number' && Number.isFinite(given) ? String(given) : '');
      // 保留学员原始大小写，复盘时展示更自然；判分时由 examLocalAutoCorrect 统一规范化比较
      const text = base.trim().replace(/\s+/g, ' ');
      if (!text) return res.status(400).json({ error: `请完成第 ${i + 1} 题` });
      if (text.length > 200) return res.status(400).json({ error: `第 ${i + 1} 题答案请控制在 200 字以内` });
      answers.push(text);
      continue;
    }
    const order = (quiz.shuffleOptions && (qq.type === 'single' || qq.type === 'multiple'))
      ? optionDisplayOrder(quizId, uid, i, qq.options.length)
      : qq.options.map((_, idx) => idx);
    if (qq.type === 'multiple') {
      if (!Array.isArray(given) || !given.length) return res.status(400).json({ error: `请完成第 ${i + 1} 题（多选题至少选择 1 项）` });
      if (given.some((v) => typeof v !== 'number' || !Number.isInteger(v))) return res.status(400).json({ error: `第 ${i + 1} 题答案不正确` });
      const picked = [...new Set(given)];
      if (picked.some((n) => n < 0 || n >= qq.options.length)) return res.status(400).json({ error: `第 ${i + 1} 题答案不正确` });
      answers.push(picked.map((n) => order[n]).sort((a, b) => a - b));
    } else {
      if (typeof given !== 'number' || !Number.isInteger(given)) return res.status(400).json({ error: `第 ${i + 1} 题答案不正确` });
      if (given < 0 || given >= qq.options.length) return res.status(400).json({ error: `第 ${i + 1} 题答案不正确` });
      answers.push(order[given]);
    }
  }
  let correct = 0;
  quiz.questions.forEach((qq, i) => {
    if (quizAnswerIsCorrect(qq, answers[i])) correct += 1;
  });
  const total = quiz.questions.length;
  const score = total ? Math.round((correct / total) * 100) : 0;
  const attemptNo = used + 1;
  const prevBest = await q1('SELECT score FROM integration_quiz_submission WHERE quiz_id=? AND user_id=?', [quizId, uid]);
  const isBest = !prevBest || score > Number(prevBest.score);
  const bestScore = Math.max(score, prevBest ? Number(prevBest.score) : 0);
  await q(
    'INSERT INTO integration_quiz_attempt (quiz_id, user_id, attempt_no, answers, score, correct_count, total_count) VALUES (?,?,?,?,?,?,?)',
    [quizId, uid, attemptNo, JSON.stringify(answers), score, correct, total]);
  if (!prevBest) {
    await q(
      'INSERT INTO integration_quiz_submission (quiz_id, user_id, answers, score, correct_count, total_count) VALUES (?,?,?,?,?,?)',
      [quizId, uid, JSON.stringify(answers), score, correct, total]);
  } else if (isBest) {
    await q(
      'UPDATE integration_quiz_submission SET answers=?, score=?, correct_count=?, total_count=?, submitted_at=NOW() WHERE quiz_id=? AND user_id=?',
      [JSON.stringify(answers), score, correct, total, quizId, uid]);
  }
  const passed = bestScore >= Number(quiz.passScore);
  const canRetake = quiz.maxAttempts === 0 || attemptNo < quiz.maxAttempts;
  await addEvent({
    userId: uid, role: 'student', classId: row.class_id, courseId: row.course_id || null, eventType: 'quiz_submit',
    payload: { quizId, title: row.title, score, passed, attemptNo, isBest, bestScore },
  });
  res.json({
    ok: true, attemptNo, score, correctCount: correct, totalCount: total, passed,
    passScore: quiz.passScore, isBest, bestScore, canRetake,
    answers, correctAnswers: canRetake ? undefined : quiz.questions.map((qq) => (qq.type === 'fill' ? ((Array.isArray(qq.acceptedAnswers) && qq.acceptedAnswers.length) ? qq.acceptedAnswers : normalizeAcceptedAnswers(qq.answer)) : qq.answer)),
  });
});

};

module.exports = { registerRecapRoutes };
