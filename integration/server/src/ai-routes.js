'use strict';
const crypto = require('crypto');
const { sendWeChatWork } = require('./notify-channels');

function registerAiRoutes(app, ctx) {
  const { AI_ENGINE_URL, ASSISTANT_NAME, CODE_DEFAULT_LANGUAGE, CODE_DEFAULT_MEMORY_MB, CODE_DEFAULT_TIME_MS, COURSES, DEFAULT_COURSE_ID, GUIDANCE_MODES, HttpError, QUIZ_TYPES, SH_UTC_OFFSET_MIN, WRONGBOOK_TEXT_TYPES, WRONGBOOK_TYPES, WRONG_BOOK_UNCLASSIFIED, addEvent, auth, bankQuestionToExamInput, buildLearnerMemoryPrompt, buildStarterQuestions, buildStudentWrongBook, buildTutorPromptBlock, claimDedupe, classOwnedBy, codeLanguageLabel, collectKpSamples, composeKnowledgeTracing, composeLearnerMemory, composeMasteryPath, computeClassAnalytics, computeTutorSnapshot, courseOptions, createSseParser, dayjs, dbTimeMs, displayTeacher, examWindowState, getCourse, getUserProgress, inQuietHours, isAutoCodeQuestion, listClassTaskPoints, listStudentExams, mapQuestionBankRow, normalizeExamQuestions, normalizeQuestionItem, normalizeTutorConfig, parseDateTime, pool, q, q1, questionTypeCounts, quizTypeBreakdown, resolveFocus, retrieveCourseContext, retrieveResourceContextForStudent, rowToTutorConfig, safeJson, searchExternal, sendPushToUsers, shuffleCopy, skCreateExamProject, skDeleteProject, summarizeKpSamples, targetedPracticeCorrect, validateTutorConfigInput, wrongTypeLabel } = ctx;
// ---------------------------------------------------------------------------
// v0.0.13 学习不通 AI 助手（v0.0.15 对接 StudyFlow 轻量学习引擎 + 平台实时学情）
// ---------------------------------------------------------------------------
let assistantStatusCache = { at: 0, data: null };

async function getAiEngineStatus(force = false) {
  if (!force && assistantStatusCache.data && Date.now() - assistantStatusCache.at < 5000) {
    return assistantStatusCache.data;
  }
  let data = { online: false, mock: false, configured: false, model: '', mode: '', pool: null };
  try {
    const r = await fetch(`${AI_ENGINE_URL}/api/health`, { signal: AbortSignal.timeout(1800) });
    if (r.ok) {
      const h = await r.json();
      const ai = h && h.ai ? h.ai : {};
      const p = ai.pool && typeof ai.pool === 'object' ? ai.pool : null;
      data = {
        // 引擎在线且当前模式可用（演示模式、单模型或免费模型池已配置）才算可用；未配置模型时不假装在线。
        online: Boolean(h && (h.status === 'ok' || h.status === 'degraded') && (ai.mock || ai.configured)),
        mock: !!ai.mock,
        configured: !!ai.configured,
        mode: String(ai.mode || ''),
        model: String(ai.model || ''),
        pool: p ? {
          enabled: !!p.enabled,
          total: Number(p.total) || 0,
          available: Number(p.available) || 0,
          cooling: Number(p.cooling) || 0,
          activeModel: String(p.activeModel || ''),
        } : null,
      };
    }
  } catch { /* 引擎离线：前端展示离线提示 */ }
  assistantStatusCache = { at: Date.now(), data };
  return data;
}

const ctxText = (value, max = 120) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
function ctxDt(value) {
  if (!value) return '未设置';
  const d = parseDateTime(value);
  return d ? d.utcOffset(SH_UTC_OFFSET_MIN).format('M月D日 HH:mm') : String(value);
}

async function resolveAssistantClass(user, classId) {
  if (!classId) return null;
  const cid = Number(classId);
  if (!Number.isFinite(cid) || cid <= 0) return null;
  if (user.role === 'teacher') {
    const row = await q1('SELECT id, name FROM integration_class WHERE id=? AND teacher_id=?', [cid, user.uid]);
    if (!row) throw new HttpError(403, '无权访问该班级');
    return row;
  }
  const row = await q1(
    `SELECT c.id, c.name FROM integration_class c
       JOIN integration_class_member m ON m.class_id=c.id AND m.user_id=? WHERE c.id=?`, [user.uid, cid]);
  if (!row) throw new HttpError(403, '你不在该班级中');
  return row;
}

// ---- v0.0.16 AI 教师动作提案：平台只生成方案，教师二次确认后才执行 ----
const AI_ACTION_LABELS = {
  remind_students: '代发学情提醒',
  grade_homework_batch: '批量批改作业',
  create_quiz_draft: '创建随堂测验草稿',
  create_exam_draft: '创建正式考试草稿',
};
function parseAiJson(v, fallback) {
  if (v && typeof v === 'object') return v;
  if (typeof v === 'string' && v.trim()) {
    try { const x = JSON.parse(v); return x && typeof x === 'object' ? x : fallback; } catch { return fallback; }
  }
  return fallback;
}
function mapAiAction(row) {
  if (!row) return null;
  const expMs = dbTimeMs(row.expires_at) ?? 0;
  return {
    id: Number(row.id),
    type: row.action_type,
    typeLabel: AI_ACTION_LABELS[row.action_type] || row.action_type,
    status: row.status,
    classId: Number(row.class_id),
    className: row.class_name || '',
    summary: row.summary,
    details: parseAiJson(row.details_json, []),
    result: parseAiJson(row.result_json, null),
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    executedAt: row.executed_at || null,
    expiresInMs: row.status === 'pending' ? Math.max(0, expMs - Date.now()) : 0,
  };
}
async function getAiActionOut(id) {
  const row = await q1(
    `SELECT a.*, c.name AS class_name FROM integration_ai_action a
       LEFT JOIN integration_class c ON c.id=a.class_id WHERE a.id=?`, [Number(id)]);
  return mapAiAction(row);
}
async function loadAiActionRow(id) {
  return q1('SELECT * FROM integration_ai_action WHERE id=?', [Number(id)]);
}
function aiQuotedParts(text) {
  const out = [];
  const re = /《([^》]{1,120})》|「([^」]{1,120})」|“([^”]{1,120})”|"([^"]{1,120})"/g;
  let m;
  while ((m = re.exec(String(text || ''))) !== null) out.push((m[1] || m[2] || m[3] || m[4] || '').trim());
  return out.filter(Boolean);
}
function parseRemindIntent(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t.includes('提醒')) return null;
  if (/(哪些|什么|有没有|是否|提醒记录|提醒过|发过什么|看看|看一下|查一下|查询)/.test(t)) return null;
  if (/(了吗|了没|提醒记录)[?？]?\s*$/.test(t)) return null;
  const imperative = /(发|发送)[^，。,.!?？]{0,12}提醒/.test(t)
    || /^(帮我|请|麻烦|替我)?\s*提醒(一下|下)?[^，。,.!?？]{1,20}/.test(t)
    || /(帮我|请|麻烦|替我)[^，。,.!?？]{0,12}(发|发送|代发)[^，。,.!?？]{0,8}提醒/.test(t)
    || /提醒一下|提醒下/.test(t);
  return imperative ? { kind: 'remind' } : null;
}
function parseHomeworkBatchIntent(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t.includes('作业')) return null;
  if (/(哪些|什么|多少|平均分|怎么样|为什么|怎么|如何|是否|有没有|几分)/.test(t)) return null;
  if (/(了吗|了没|吗)[?？]?\s*$/.test(t)) return null;
  const scoreMatch = t.match(/(?:打|给|评为?|定为?|统一|记)\s*(\d{1,3})\s*分/) || t.match(/(\d{1,3})\s*分/);
  if (!scoreMatch) return null;
  if (!/(批改|评分|打分|统一|评语|给分|打\s*\d+\s*分)/.test(t)) return null;
  const score = Number(scoreMatch[1]);
  if (!Number.isInteger(score) || score < 0 || score > 100) return { kind: 'grade', notice: '统一分数需为 0–100 的整数，我没有生成批改方案。' };
  return { kind: 'grade', score };
}
function parseQuizIntent(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const quizWord = /(随堂测验|随堂小测|小测|测验)/.test(t);
  const examWord = /(正式考试|考试草稿|考试题|试卷)/.test(t);
  if (!quizWord && !examWord) return null;
  if (!/(拟|出|生成|组|建|做|准备|自定义)/.test(t)) return null;
  const custom = /题目\s*[：:]|自定义题目|自定义出题/.test(t);
  if (!custom) {
    // 非自定义题目：继续保留「从班级题库组随堂小测」旧行为；正式考试题库抽题请到建卷弹窗操作
    if (examWord && !quizWord) return null;
    if (!/(草稿|班级题库|题库)/.test(t)) return null;
  }
  if (custom) {
    if (/(成绩|平均分|提交|答卷)/.test(t)) return null;
  } else if (/(哪些|什么|怎么|如何|为什么|有没有|是否|成绩|平均分|提交|答卷)/.test(t)) return null;
  return { kind: 'quiz', examHint: examWord && !quizWord };
}

// v0.0.24 自定义出题：教师按行写明题型、题干、选项、答案，平台确定性解析为题目快照
// v0.0.29 扩展到编程题：支持语言 / 测试用例（输入 => 期望输出）/ 限时 / 内存 / 参考答案；含编程题时提案改为正式考试草稿
function normalizeCodeLanguageToken(raw) {
  const t = String(raw || '').trim().toLowerCase().replace(/\s+/g, '');
  if (['python', 'python3', 'py', 'py3'].includes(t)) return 'python';
  if (['javascript', 'js', 'node', 'nodejs', 'node.js'].includes(t)) return 'javascript';
  if (['c++', 'cpp', 'cxx', 'g++', 'gpp'].includes(t)) return 'cpp';
  if (['c', 'gcc'].includes(t)) return 'c';
  return null;
}
function decodeCodeTextEscapes(s) {
  return String(s == null ? '' : s).replace(/\\r/g, '').replace(/\\n/g, '\n').replace(/\\t/g, '\t');
}
function parseCustomCodeTestCases(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return { error: '测试用例不能为空' };
  const parts = text.split(/[；;]\s*/).map((x) => x.trim()).filter(Boolean);
  if (!parts.length) return { error: '测试用例不能为空' };
  const testCases = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    let m = part.match(/^(?:用例\s*\d+\s*[：:]\s*)?(?:输入\s*[：:]\s*)?([\s\S]*?)\s*(?:=>|->|→)\s*(?:输出\s*[：:]\s*)?([\s\S]*)$/);
    if (!m) m = part.match(/^(?:用例\s*\d+\s*[：:]\s*)?输入\s*[：:]\s*([\s\S]*?)\s*[，,]\s*输出\s*[：:]\s*([\s\S]*)$/);
    if (!m) {
      return { error: `第 ${i + 1} 组测试用例格式不正确，请写成「输入 => 期望输出」，例如「2 3 => 5；10 20 => 30」` };
    }
    const input = decodeCodeTextEscapes(m[1].trim());
    const expectedOutput = decodeCodeTextEscapes(m[2].trim());
    if (!expectedOutput) return { error: `第 ${i + 1} 组测试用例缺少期望输出` };
    testCases.push({ input, expectedOutput });
  }
  return { testCases };
}
function parseCustomQuizQuestions(text) {
  const raw = String(text || '').replace(/\r/g, '').replace(/\u3000/g, ' ');
  const attempted = /题目\s*[：:]|自定义题目|自定义出题/.test(raw);
  if (!attempted) return { attempted: false, questions: [] };
  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
  const candidates = lines.filter((l) => /^\d+\s*[.、)）]\s*\S/.test(l));
  if (!candidates.length) {
    return { attempted: true, questions: [], error: '没有识别到题目行。请按「1. 单选：题干 A. 选项一 B. 选项二 答案：A 解析：…」逐行书写；填空 / 计算写成「1. 填空：题干 答案：H2O | 水」「2. 计算：题干 答案：5 误差：0.01」，编程题写成「3. 编程题：题干 语言：python 测试用例：2 3 => 5；10 20 => 30 参考答案：… 解析：…」，每题以数字开头。' };
  }
  const questions = [];
  const errors = [];
  for (const line of candidates) {
    const body = line.replace(/^\d+\s*[.、)）]\s*/, '').trim();
    const head = body.match(/^(单选题?|多选题?|判断题?|填空题?|计算题?|编程题?|简答题?)[：:\s]+(.*)$/);
    if (!head) { errors.push('有一行缺少题型前缀，请写成「1. 单选：…」或「1. 编程题：…」'); continue; }
    const word = head[1];
    let rest = head[2].trim();
    const type = word.startsWith('多选') ? 'multiple' : word.startsWith('判断') ? 'judge' : word.startsWith('单选') ? 'single' : word.startsWith('填空') ? 'fill' : word.startsWith('计算') ? 'calc' : word.startsWith('编程') ? 'code' : null;
    if (!type) { errors.push(`第 ${questions.length + 1} 题：自定义出题目前支持单选、多选、判断、填空、计算、编程；简答题请在正式考试里手动出题。`); continue; }
    const analysisM = rest.match(/\s*解析\s*[：:]\s*([\s\S]+)$/);
    const analysis = analysisM ? analysisM[1].trim() : '';
    if (analysisM) rest = rest.slice(0, analysisM.index).trim();
    let item;
    if (type === 'code') {
      let referenceAnswer = '';
      const refM = rest.match(/\s*(?:参考答案|参考代码|答案)\s*[：:]\s*([\s\S]*)$/);
      if (refM) {
        referenceAnswer = refM[1].trim();
        rest = rest.slice(0, refM.index).trim();
      }
      let language = 'python';
      const langM = rest.match(/\s*(?:编程)?语言\s*[：:]\s*([^\s；;，,]+)/);
      if (langM) {
        const normLang = normalizeCodeLanguageToken(langM[1]);
        if (!normLang) {
          errors.push(`第 ${questions.length + 1} 题：不支持的编程语言「${langM[1]}」，可用 python / javascript / c / cpp`);
          continue;
        }
        language = normLang;
        rest = (rest.slice(0, langM.index) + rest.slice(langM.index + langM[0].length)).trim();
      }
      let timeLimitMs = CODE_DEFAULT_TIME_MS;
      const timeM = rest.match(/\s*限时\s*[：:]?\s*(\d+)\s*(?:ms|毫秒)?/i);
      if (timeM) {
        timeLimitMs = Number(timeM[1]);
        rest = (rest.slice(0, timeM.index) + rest.slice(timeM.index + timeM[0].length)).trim();
      }
      let memoryLimitMb = CODE_DEFAULT_MEMORY_MB;
      const memM = rest.match(/\s*内存\s*[：:]?\s*(\d+)\s*(?:mb|兆)?/i);
      if (memM) {
        memoryLimitMb = Number(memM[1]);
        rest = (rest.slice(0, memM.index) + rest.slice(memM.index + memM[0].length)).trim();
      }
      let testCases = [];
      const caseM = rest.match(/\s*(?:测试用例|测试点|用例)\s*[：:]\s*([\s\S]+)$/);
      if (caseM) {
        const parsedCases = parseCustomCodeTestCases(caseM[1].trim());
        if (parsedCases.error) { errors.push(`第 ${questions.length + 1} 题：${parsedCases.error}`); continue; }
        testCases = parsedCases.testCases;
        rest = rest.slice(0, caseM.index).trim();
      }
      item = { type, stem: rest, language, testCases, timeLimitMs, memoryLimitMb, referenceAnswer, analysis, knowledgePoint: '' };
    } else {
      let tolerance = null;
      if (type === 'calc') {
        const tolM = rest.match(/\s*(?:允许)?误差\s*[：:]\s*±?\s*([0-9]+(?:\.[0-9]+)?)(?=\s*(?:答案\s*[：:]|$))/);
        if (tolM) {
          tolerance = tolM[1];
          rest = (rest.slice(0, tolM.index) + rest.slice(tolM.index + tolM[0].length)).trim();
        }
      }
      const ansM = rest.match(/\s*答案\s*[：:]\s*(.+)$/);
      const ansRaw = ansM ? ansM[1].trim() : '';
      if (ansM) rest = rest.slice(0, ansM.index).trim();
      if (type === 'fill') {
        const accepted = ansRaw.split(/[|｜]/).map((x) => x.trim()).filter(Boolean);
        item = { type, stem: rest, acceptedAnswers: accepted, answer: accepted, analysis, knowledgePoint: '' };
      } else if (type === 'calc') {
        item = { type, stem: rest, answer: ansRaw, tolerance: tolerance == null ? '' : tolerance, analysis, knowledgePoint: '' };
      } else if (type === 'judge') {
        const ans = /^(正确|对|true|√|是)$/i.test(ansRaw) ? 0 : (/^(错误|错|false|×|否)$/i.test(ansRaw) ? 1 : -1);
        item = { type, stem: rest, answer: ans, analysis, knowledgePoint: '' };
      } else {
        const optRe = /(?:^|\s)([A-F])[.．、)]\s*/g;
        const ms = [...rest.matchAll(optRe)];
        if (!ms.length) { errors.push(`第 ${questions.length + 1} 题没有找到 A. / B. 选项，请用「A. 选项一 B. 选项二」格式书写。`); continue; }
        const stem = rest.slice(0, ms[0].index).trim();
        const options = ms.map((m, k) => rest.slice(m.index + m[0].length, k + 1 < ms.length ? ms[k + 1].index : rest.length).trim());
        const letters = [...new Set(ansRaw.toUpperCase().replace(/[^A-F]/g, '').split(''))];
        const ansIdx = letters.map((L) => L.charCodeAt(0) - 65).filter((n) => n >= 0 && n < options.length).sort((a, b) => a - b);
        if (type === 'single') item = { type, stem, options, answer: ansIdx.length === 1 ? ansIdx[0] : -1, analysis, knowledgePoint: '' };
        else item = { type, stem, options, answer: ansIdx, analysis, knowledgePoint: '' };
      }
    }
    const norm = normalizeQuestionItem(item, `第 ${questions.length + 1} 题`);
    if (norm.error) { errors.push(norm.error); continue; }
    const qq = norm.question;
    // 统一成「题干用 stem」的题库形状，便于复用 bankQuestionToExamInput 转正式考试题
    if (qq.title && !qq.stem) qq.stem = qq.title;
    questions.push(qq);
  }
  if (errors.length) return { attempted: true, questions, error: errors[0] };
  if (!questions.length) return { attempted: true, questions, error: '没有解析出有效题目，请检查题目格式。' };
  if (questions.length > 20) return { attempted: true, questions, error: '一次最多 20 道题。' };
  return { attempted: true, questions };
}

// v0.0.27 评语模板条件分段：支持 [分数>=90] / [60<=分数<90] / [及格] / [不及格] / [其他]，
// 条件段落从上到下首次命中，[其他] 作为兜底；共同文字写在第一个条件段落之前。
const COMMENT_TEMPLATE_MAX = 1200;
function normalizeCommentConditionText(raw) {
  return String(raw || '')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/＞/g, '>')
    .replace(/＜/g, '<')
    .replace(/＝/g, '=')
    .replace(/\u3000/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function commentConditionAtomValid(atom) {
  const a = normalizeCommentConditionText(atom);
  if (/^(及格|不及格)$/.test(a)) return true;
  if (/^-?\d+(?:\.\d+)?\s*(?:<=|<)\s*(?:分数|得分|score)\s*(?:<=|<)\s*-?\d+(?:\.\d+)?$/i.test(a)) return true;
  return /^(?:分数|得分|score)\s*(?:>=|<=|==|=|>|<)\s*-?\d+(?:\.\d+)?$/i.test(a);
}
function evaluateCommentConditionAtom(atom, vars) {
  const a = normalizeCommentConditionText(atom);
  const score = Number(vars && vars.score);
  if (/^及格$/.test(a)) return Number.isFinite(score) && score >= Number(vars.passScore ?? 0);
  if (/^不及格$/.test(a)) return Number.isFinite(score) && score < Number(vars.passScore ?? 0);
  const range = a.match(/^(-?\d+(?:\.\d+)?)\s*(<=|<)\s*(?:分数|得分|score)\s*(<=|<)\s*(-?\d+(?:\.\d+)?)$/i);
  if (range) {
    if (!Number.isFinite(score)) return null;
    const low = Number(range[1]);
    const high = Number(range[4]);
    const lowOk = range[2] === '<=' ? score >= low : score > low;
    const highOk = range[3] === '<=' ? score <= high : score < high;
    return lowOk && highOk;
  }
  const m = a.match(/^(?:分数|得分|score)\s*(>=|<=|==|=|>|<)\s*(-?\d+(?:\.\d+)?)$/i);
  if (!m || !Number.isFinite(score)) return null;
  const right = Number(m[2]);
  if (m[1] === '>=') return score >= right;
  if (m[1] === '<=') return score <= right;
  if (m[1] === '>') return score > right;
  if (m[1] === '<') return score < right;
  return score === right;
}
function evaluateCommentCondition(expr, vars) {
  const text = normalizeCommentConditionText(expr);
  if (/^(其他|否则|默认)$/.test(text)) return { valid: true, fallback: true, matched: false };
  if (!text) return { valid: false, fallback: false, matched: false };
  const orParts = text.split(/\s*(?:\|\||或)\s*/).filter(Boolean);
  if (!orParts.length) return { valid: false, fallback: false, matched: false };
  let matched = false;
  for (const orPart of orParts) {
    const andParts = orPart.split(/\s*(?:&&|且|并且)\s*/).filter(Boolean);
    if (!andParts.length) return { valid: false, fallback: false, matched: false };
    let all = true;
    for (const atom of andParts) {
      const ok = evaluateCommentConditionAtom(atom, vars);
      if (ok == null) return { valid: false, fallback: false, matched: false };
      if (!ok) { all = false; break; }
    }
    if (all) { matched = true; break; }
  }
  return { valid: true, fallback: false, matched };
}
function parseCommentTemplate(template) {
  const src = String(template || '').replace(/\r\n?/g, '\n').replace(/\u3000/g, ' ').trim();
  const tagRe = /[\[【]\s*([^\[\]【】\n]{1,80}?)\s*[\]】]/g;
  const tokens = [];
  let m;
  while ((m = tagRe.exec(src)) !== null) {
    const expr = m[1].trim();
    // 只把像条件的方括号当标签，避免把评语里的普通「[重点]」误判成条件
    if (/[0-9]|分数|得分|score|及格|其他|否则|默认|[=<>]/.test(expr)) {
      tokens.push({ index: m.index, end: m.index + m[0].length, rawTag: m[0], expr });
    }
  }
  if (!tokens.length) return { hasConditions: false, prefix: src, segments: [] };
  const prefix = src.slice(0, tokens[0].index).trim();
  const segments = tokens.map((t, i) => ({
    rawTag: t.rawTag,
    expr: t.expr,
    text: src.slice(t.end, i + 1 < tokens.length ? tokens[i + 1].index : src.length).trim(),
  }));
  return { hasConditions: true, prefix, segments };
}
function validateCommentTemplate(template) {
  const src = String(template || '').replace(/\r\n?/g, '\n').trim();
  if (!src) return { error: '评语模板不能为空' };
  if (src.length > COMMENT_TEMPLATE_MAX) return { error: `评语模板请控制在 ${COMMENT_TEMPLATE_MAX} 字以内` };
  const parsed = parseCommentTemplate(src);
  let fallbackCount = 0;
  for (const seg of parsed.segments) {
    const text = normalizeCommentConditionText(seg.expr);
    if (/^(其他|否则|默认)$/.test(text)) {
      fallbackCount += 1;
      if (fallbackCount > 1) return { error: '评语模板里的 [其他] 只能写一次' };
      continue;
    }
    const orParts = text.split(/\s*(?:\|\||或)\s*/).filter(Boolean);
    const valid = orParts.length > 0 && orParts.every((orPart) => {
      const andParts = orPart.split(/\s*(?:&&|且|并且)\s*/).filter(Boolean);
      return andParts.length > 0 && andParts.every(commentConditionAtomValid);
    });
    if (!valid) {
      return { error: `评语模板里的条件「${seg.rawTag}」没看懂。请写成「[分数>=90]」「[60<=分数<90]」「[及格]」「[不及格]」或「[其他]」，多个条件用「且 / 或」连接。` };
    }
  }
  return { error: '', hasConditions: parsed.hasConditions };
}
function cleanCommentTemplate(raw) {
  let s = String(raw || '').replace(/\r\n?/g, '\n').replace(/\u3000/g, ' ').trim();
  const pairs = [['「', '」'], ['“', '”'], ['"', '"'], ['『', '』']];
  for (const [a, b] of pairs) {
    if (s.length > 2 && s.startsWith(a) && s.endsWith(b)) { s = s.slice(1, -1).trim(); break; }
  }
  return s;
}
function renderCommentTemplateDetailed(template, vars) {
  const parsed = parseCommentTemplate(template);
  const map = {
    name: vars.name || '同学', score: String(vars.score ?? ''), title: vars.title || '',
    '姓名': vars.name || '同学', '分数': String(vars.score ?? ''), '作业': vars.title || '',
  };
  const fill = (s) => String(s || '').replace(/\{(name|score|title|姓名|分数|作业)\}/g, (_, k) => map[k] ?? '');
  if (!parsed.hasConditions) {
    return { text: fill(parsed.prefix).trim().slice(0, 500), hasConditions: false, matchedType: 'plain', matchedLabel: '' };
  }
  const pieces = [];
  let matchedType = 'none';
  let matchedLabel = '';
  let conditionalMatched = false;
  let fallbackText = '';
  if (parsed.prefix) pieces.push(parsed.prefix);
  for (const seg of parsed.segments) {
    const ev = evaluateCommentCondition(seg.expr, vars);
    if (ev.fallback) { if (!fallbackText) fallbackText = seg.text; continue; }
    if (!conditionalMatched && ev.matched) {
      conditionalMatched = true;
      matchedType = 'condition';
      matchedLabel = seg.rawTag;
      if (seg.text) pieces.push(seg.text);
    }
  }
  if (!conditionalMatched && fallbackText) {
    matchedType = 'fallback';
    matchedLabel = '[其他]';
    pieces.push(fallbackText);
  }
  const raw = fill(pieces.filter(Boolean).join('\n'))
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 500);
  return { text: raw, hasConditions: true, matchedType, matchedLabel };
}
function renderCommentTemplate(template, vars) {
  return renderCommentTemplateDetailed(template, vars).text;
}
function extractRemindBody(text, targetNames) {
  const quotes = aiQuotedParts(text);
  if (quotes.length) return quotes[quotes.length - 1].slice(0, 260);
  const idx = text.lastIndexOf('提醒');
  let rest = idx >= 0 ? text.slice(idx + 2) : '';
  rest = rest.replace(/^(内容是|内容为|消息是|消息为|说)[：:，,\s]*/, '');
  rest = rest.replace(/^[一下他她你您学员同学\s，,：:、-]+/, '').trim();
  for (const name of targetNames) rest = rest.split(name).join('');
  rest = rest.replace(/^(给|向|对|发|一条|一个|一条提醒)/, '').trim();
  rest = rest.replace(/^[：:，,\s]+/, '').trim();
  rest = rest.replace(/[。.!！？?]+$/, '').trim();
  if (!rest) return '';
  if (/^(预警学员|需要关注的学员|需关注的学员|高风险学员|重点关注学员|全班|全体学员|所有学员|所有同学|他们|她们|大家)$/.test(rest)) return '';
  if (/^(学员|同学)$/.test(rest)) return '';
  return rest.slice(0, 260);
}
async function resolveActionClass(user, requestedClassId, message) {
  const classes = await q('SELECT id, name FROM integration_class WHERE teacher_id=? ORDER BY id DESC', [user.uid]);
  if (requestedClassId) {
    const hit = classes.find((c) => Number(c.id) === Number(requestedClassId));
    if (hit) return hit;
  }
  if (classes.length === 1) return classes[0];
  const byName = classes.filter((c) => c.name && message.includes(c.name)).sort((a, b) => b.name.length - a.name.length)[0];
  return byName || null;
}
async function createTeacherActionProposal(user, conversationId, cls, data) {
  const r = await q(
    `INSERT INTO integration_ai_action
       (conversation_id, user_id, user_role, class_id, action_type, summary, details_json, payload_json, expires_at)
     VALUES (?,?,?,?,?,?,?,?, DATE_ADD(NOW(), INTERVAL 24 HOUR))`,
    [conversationId, user.uid, user.role, cls.id, data.type, data.summary.slice(0, 500),
      JSON.stringify(data.details || []), JSON.stringify(data.payload || {})]);
  const action = await getAiActionOut(r.insertId);
  return { action };
}
async function buildTeacherActionProposal(user, conversationId, message, builtClassId) {
  const rawMessage = String(message || '').replace(/\r\n?/g, '\n').trim();
  const text = rawMessage.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  // 评语模板可能包含多行条件段落；解析作业名、分数与范围时只看「评语模板」之前的指令，避免模板里的数字 / 字词干扰。
  const templateTail = rawMessage.match(/评语模板[：:是为]?\s*[\s\S]+$/);
  const intentRaw = templateTail ? rawMessage.slice(0, templateTail.index) : rawMessage;
  const intentText = intentRaw.replace(/\s+/g, ' ').trim();
  const plan = parseRemindIntent(intentText) || parseHomeworkBatchIntent(intentText) || parseQuizIntent(text);
  if (!plan) return null;
  const cls = await resolveActionClass(user, builtClassId, text);
  if (!cls) return { notice: '请先在上方「回答范围」里选中一个具体班级，再让我代发提醒、批量评分或生成小测草稿。' };
  if (plan.notice) return { notice: plan.notice };

  if (plan.kind === 'remind') {
    const members = await q(
      `SELECT u.id, u.name FROM integration_class_member m JOIN users u ON u.id=m.user_id
        WHERE m.class_id=? ORDER BY u.id`, [cls.id]);
    if (!members.length) return { notice: '这个班级还没有学员，无法发送学情提醒。' };
    const mentioned = [...members].filter((m) => m.name && text.includes(m.name))
      .sort((a, b) => String(b.name).length - String(a.name).length);
    const analytics = await computeClassAnalytics(cls.id);
    const anMap = new Map(analytics.students.map((x) => [Number(x.id), x]));
    let targets = [];
    if (mentioned.length) {
      targets = mentioned.map((m) => ({ id: Number(m.id), name: m.name, riskReasons: anMap.get(Number(m.id))?.riskReasons || [] }));
    } else if (/(预警|需要关注|需关注|高风险|重点关注|掉队)/.test(text)) {
      targets = analytics.students.filter((s) => s.risk && s.risk !== 'ok')
        .map((s) => ({ id: Number(s.id), name: s.name, riskReasons: s.riskReasons || [] }));
      if (!targets.length) return { notice: '当前没有触发学情预警的学员，所以没有生成提醒方案。' };
    } else if (/(全班|全体|所有学员|所有同学)/.test(text)) {
      targets = members.map((m) => ({ id: Number(m.id), name: m.name, riskReasons: [] }));
    } else {
      return { notice: '没找到要提醒的学员。请写清姓名（例如「给王五发提醒」），或说「给预警学员发提醒」。' };
    }
    const rawBody = extractRemindBody(text, targets.map((t) => t.name));
    const customMessage = rawBody ? (rawBody.startsWith('老师') ? rawBody : `老师提醒你：${rawBody}`).slice(0, 300) : '';
    const items = targets.map((t) => {
      const reasons = Array.isArray(t.riskReasons) ? t.riskReasons.filter(Boolean) : [];
      const fallback = `老师提醒你关注「${cls.name}」的学习情况：${reasons.length ? reasons.slice(0, 3).join('；') + '。' : '请及时查看并补齐未完成的课程任务。'}有困难可以随时找老师。`;
      return { userId: t.id, name: t.name, message: (customMessage || fallback).slice(0, 300) };
    });
    const names = items.map((x) => x.name).join('、');
    const summary = customMessage
      ? `给「${names}」（${items.length} 人）发送学情提醒：${customMessage}`
      : `给「${names}」（${items.length} 人）发送学情提醒（按各自学情自动生成内容）`;
    const details = [
      { label: '班级', value: cls.name },
      { label: '提醒对象', value: `${names}（${items.length} 人）` },
      { label: '提醒内容', value: items.map((x) => (items.length > 1 ? `${x.name}：${x.message}` : x.message)).join('\n') },
    ];
    return createTeacherActionProposal(user, conversationId, cls, {
      type: 'remind_students', summary, details,
      payload: { items, customMessage },
    });
  }

  if (plan.kind === 'grade') {
    // 明确写了作业名（《…》或「作业：…」）但匹配不到时，不能回退到唯一待批改的作业，否则会误改别的作业。
    const namedTitle = [
      ...[...intentText.matchAll(/《([^》]{1,120})》/g)].map((m) => m[1].trim()),
      (intentText.match(/作业\s*[「“"]([^」”"]{1,120})[」”"]/) || [])[1],
    ].filter(Boolean);
    const hws = await q('SELECT * FROM integration_homework WHERE class_id=? ORDER BY id DESC', [cls.id]);
    if (!hws.length) return { notice: '这个班级还没有发布过作业。' };
    let hw = [...hws].sort((a, b) => String(b.title).length - String(a.title).length)
      .find((h) => intentText.includes(h.title) || namedTitle.some((q) => q === h.title || q.includes(h.title) || (q.length >= 2 && h.title.includes(q))));
    if (!hw && namedTitle.length) {
      return { notice: `没找到名为「${namedTitle[0]}」的作业。请核对作业名称，例如「把作业《用循环打印九九乘法表》待批改的提交统一打 85 分」。` };
    }
    if (!hw) {
      const candidates = [];
      for (const h of hws) {
        const n = Number((await q1('SELECT COUNT(*) AS n FROM integration_homework_submission WHERE homework_id=? AND score IS NULL', [h.id]))?.n || 0);
        if (n > 0) candidates.push(h);
      }
      if (candidates.length === 1) hw = candidates[0];
    }
    if (!hw) return { notice: '没认出是哪份作业。请写清作业名称，例如「把作业《用循环打印九九乘法表》待批改的提交统一打 85 分」。' };
    const scopeAll = /(所有提交|全部提交|所有学员|全部学员|都已|包括已批改|不管是否批改)/.test(intentText);
    const subs = await q(
      `SELECT s.user_id, u.name, s.score FROM integration_homework_submission s
         JOIN users u ON u.id=s.user_id
        WHERE s.homework_id=? ${scopeAll ? '' : 'AND s.score IS NULL'} ORDER BY u.id`, [hw.id]);
    if (!subs.length) return { notice: `作业「${hw.title}」目前没有${scopeAll ? '学员提交' : '待批改的提交'}，没有生成批改方案。` };
    const templateMatch = rawMessage.match(/评语模板[：:是为]?\s*([\s\S]+)$/);
    const cm = templateMatch ? null : intentText.match(/评语[：:是为]?\s*(.+)$/);
    let comment = cm ? cm[1].trim().replace(/^[「“"']|[」”"']$/g, '') : '';
    comment = comment.slice(0, 500);
    const commentTemplate = templateMatch ? cleanCommentTemplate(templateMatch[1]) : '';
    const passScore = Number(hw.pass_score || 0);
    let templateInfo = null;
    let preview = null;
    if (commentTemplate) {
      templateInfo = validateCommentTemplate(commentTemplate);
      if (templateInfo.error) return { notice: templateInfo.error };
      const first = subs[0] || { name: '同学' };
      preview = renderCommentTemplateDetailed(commentTemplate, {
        name: first.name || '同学', score: plan.score, title: hw.title || '', passScore,
      });
      if (!preview.text) {
        return { notice: `按 ${plan.score} 分执行时，评语模板没有命中任何段落；请补一个 [其他] 兜底段落，或检查分数条件。` };
      }
    }
    const passed = plan.score >= passScore;
    const names = subs.map((s) => s.name).join('、');
    const tplLabel = templateInfo && templateInfo.hasConditions ? '条件分段评语模板' : '评语模板';
    const summary = `给作业「${hw.title}」的 ${subs.length} 份${scopeAll ? '提交' : '待批改提交'}统一打 ${plan.score} 分${commentTemplate ? `，按${tplLabel}逐人写评语「${commentTemplate}」` : (comment ? `，评语「${comment}」` : '')}`;
    const details = [
      { label: '班级', value: cls.name },
      { label: '作业', value: hw.title },
      { label: '批改对象', value: `${names}（${subs.length} 份）` },
      { label: '分数', value: `${plan.score} 分（及格线 ${hw.pass_score}，${passed ? '及格' : '未及格'}）` },
      commentTemplate
        ? { label: '评语模板', value: `${commentTemplate}\n（变量：{name} 姓名 / {score} 分数 / {title} 作业名${templateInfo.hasConditions ? '；条件段落从上到下命中第一段，[其他] 兜底' : ''}）` }
        : { label: '评语', value: comment || '不填写评语' },
      ...(preview ? [{ label: '评语预览', value: `${preview.text}\n（按 ${plan.score} 分命中「${preview.matchedLabel || '默认'}」，其余学员仅替换姓名）` }] : []),
    ];
    return createTeacherActionProposal(user, conversationId, cls, {
      type: 'grade_homework_batch', summary, details,
      payload: {
        homeworkId: Number(hw.id), title: hw.title, score: plan.score, comment, commentTemplate,
        passScore, passed, scopeAll, userIds: subs.map((s) => Number(s.user_id)),
      },
    });
  }

  if (plan.kind === 'quiz') {
    const custom = parseCustomQuizQuestions(message);
    if (custom.attempted && custom.error) return { notice: custom.error };
    let picked = [];
    let bankTotal = 0;
    let want = 0;
    if (custom.questions.length) {
      picked = custom.questions.map((it) => ({
        type: it.type, stem: it.stem || it.title || '', options: it.options, answer: it.answer,
        ...(it.type === 'fill' ? { acceptedAnswers: it.acceptedAnswers } : {}),
        ...(it.type === 'calc' ? { tolerance: it.tolerance } : {}),
        ...(it.type === 'code' ? {
          language: it.language, testCases: it.testCases, timeLimitMs: it.timeLimitMs,
          memoryLimitMb: it.memoryLimitMb, referenceAnswer: it.referenceAnswer || '',
        } : {}),
        analysis: it.analysis || '', knowledgePoint: it.knowledgePoint || '',
      }));
    } else {
      const bankRows = await q('SELECT * FROM integration_question WHERE class_id=? ORDER BY id DESC', [cls.id]);
      if (!bankRows.length) return { notice: '这个班级的题库还是空的，所以没有生成小测方案。可以先到班级页的「班级题库」添加题目，再让我组卷；也可以把题目按行写给我，让我按自定义题目生成草稿。' };
      const bank = bankRows.map(mapQuestionBankRow).filter((it) => QUIZ_TYPES.has(it.type));
      if (!bank.length) return { notice: '这个班级的题库里还没有可用于随堂测验的题目（单选 / 多选 / 判断 / 填空 / 计算）；可以在题库补充，或把题目按行写给我。' };
      bankTotal = bank.length;
      const nMatch = text.match(/(\d{1,2})\s*道/);
      want = nMatch ? Math.max(1, Math.min(20, Number(nMatch[1]))) : Math.min(5, bank.length);
      const count = Math.min(want, bank.length);
      const pool = [...bank];
      for (let i = pool.length - 1; i > 0; i--) {
        const j = crypto.randomInt(i + 1);
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      picked = pool.slice(0, count).map((it) => ({
        type: it.type, stem: it.stem, options: it.options, answer: it.answer,
        ...(it.type === 'fill' ? { acceptedAnswers: it.acceptedAnswers } : {}),
        ...(it.type === 'calc' ? { tolerance: it.tolerance } : {}),
        analysis: it.analysis || '', knowledgePoint: it.knowledgePoint || '',
      }));
    }
    const typeCounts = questionTypeCounts(picked);
    const courseRow = await q1(
      `SELECT co.id, co.title FROM integration_class_course cc JOIN courses co ON co.id=cc.course_id
        WHERE cc.class_id=? AND co.deleted_at IS NULL ORDER BY cc.created_at, co.id LIMIT 1`, [cls.id]);
    if (!courseRow) return { notice: '这个班级还没有绑定课程，先在班级页绑定课程后再让我生成小测草稿。' };
    const viaCustom = custom.questions.length > 0;
    const hasCode = picked.some((it) => it.type === 'code');
    const wantsExamDraft = viaCustom && (hasCode || !!plan.examHint);
    // 自定义题目：标题 / 作答次数 / 乱序 / 及格线都只从「题目：」之前的指令里解析，避免把题干里的文字当成标题或规则。
    const ruleText = viaCustom ? String(message || '').split(/题目\s*[：:]/)[0] : text;
    let title = '';
    const tm = ruleText.match(/标题[：:是为]?\s*[「“"《]?([^」”"》。\n]{1,120})/);
    if (tm) title = tm[1].split(/题目\s*[：:]/)[0].trim();
    if (!title) {
      const d = dayjs();
      title = wantsExamDraft ? `AI 正式考试草稿 · ${d.month() + 1}月${d.date()}日` : `AI 小测草稿 · ${d.month() + 1}月${d.date()}日`;
    }
    title = title.slice(0, wantsExamDraft ? 120 : 60);

    // v0.0.29 含编程题（或明确要求正式考试）的自定义题目：生成正式考试草稿，确认后写库但不发布
    if (wantsExamDraft) {
      const n = picked.length;
      const baseScore = Math.floor(100 / n);
      const rem = 100 - baseScore * n;
      const scores = picked.map((_, i) => baseScore + (i < rem ? 1 : 0));
      const totalScore = 100;
      let maxAttempts = 1;
      if (/不限(次数|作答)?/.test(ruleText)) maxAttempts = 0;
      else {
        const am = ruleText.match(/(\d+)\s*次/);
        if (am) maxAttempts = Math.max(0, Math.min(99, Number(am[1])));
      }
      const shuffleOptions = /(选项乱序|乱序)/.test(ruleText) && !/(不乱序|不打乱|保持原序)/.test(ruleText) ? 1 : 0;
      let passScore = 60;
      const pm = ruleText.match(/及格线\s*(\d{1,3})\s*分?/);
      if (pm) passScore = Math.max(0, Math.min(totalScore, Number(pm[1])));
      const description = `由 AI 助手按教师提供的自定义题目生成，共 ${n} 题${hasCode ? `（含编程题 ${picked.filter((it) => it.type === 'code').length} 道）` : ''}。发布前请核对题目、测试用例与分值。`;
      const codeItems = picked.filter((it) => it.type === 'code');
      const autoCount = codeItems.filter((it) => Array.isArray(it.testCases) && it.testCases.length > 0).length;
      const manualCodeCount = codeItems.length - autoCount;
      const codeSummary = codeItems.length
        ? `${codeItems.length} 道（${autoCount} 道自动评测${manualCodeCount ? ` / ${manualCodeCount} 道人工阅卷` : ''}）：${codeItems.map((it) => {
          const idx = picked.indexOf(it) + 1;
          const cases = Array.isArray(it.testCases) ? it.testCases.length : 0;
          return `第 ${idx} 题 ${codeLanguageLabel(it.language || CODE_DEFAULT_LANGUAGE)}${cases ? ` · ${cases} 组测试用例` : ' · 未配置测试用例（人工阅卷）'}`;
        }).join('；')}`
        : '无';
      const summary = `使用你提供的 ${n} 道自定义题目，生成正式考试草稿「${title}」${hasCode ? '（题目含编程题，编程题只用于正式考试）' : ''}（未发布；满分 ${totalScore} 分，及格线 ${passScore} 分）`;
      const details = [
        { label: '班级', value: cls.name },
        { label: '考试标题', value: title },
        { label: '题目', value: `${n} 道（你提供的自定义题目：${quizTypeBreakdown(typeCounts)}）；满分 ${totalScore} 分（按题均分：${scores.join(' / ')} 分）` },
        { label: '编程题评测', value: codeSummary },
        { label: '规则', value: `及格线 ${passScore} 分；${maxAttempts === 0 ? '不限次数取最高' : `${maxAttempts} 次取最高`}；选项${shuffleOptions ? '乱序' : '保持原序'}；限时与起止时间暂未设置（草稿可稍后发布前确认）` },
        { label: '关联课程', value: courseRow.title },
        { label: '生成状态', value: '正式考试草稿（未发布）。确认后出现在教师班级页「正式考试」列表，核对后点「发布考试」才会发给学员' },
      ];
      return createTeacherActionProposal(user, conversationId, cls, {
        type: 'create_exam_draft', summary, details,
        payload: {
          title, courseId: Number(courseRow.id), description, passScore, maxAttempts, shuffleOptions,
          bindTaskPoint: true, questions: picked, scores, custom: true, exam: true,
        },
      });
    }

    let maxAttempts = 3;
    if (/不限(次数)?/.test(ruleText)) maxAttempts = 0;
    else {
      const am = ruleText.match(/(\d+)\s*次/);
      if (am) maxAttempts = Math.max(0, Math.min(9, Number(am[1])));
    }
    const shuffleOptions = /(不乱序|不打乱|保持原序)/.test(ruleText) ? 0 : 1;
    let passScore = 60;
    const pm = ruleText.match(/及格线\s*(\d{1,3})\s*分?/);
    if (pm) passScore = Math.max(0, Math.min(100, Number(pm[1])));
    const hasChoice = picked.some((it) => it.type === 'single' || it.type === 'multiple');
    const shuffleNote = hasChoice ? `选项${shuffleOptions ? '乱序' : '保持原序'}` : '填空 / 计算自动判分';
    const summary = viaCustom
      ? `使用你提供的 ${picked.length} 道自定义题目，生成小测草稿「${title}」（未开放；${shuffleNote}，${maxAttempts === 0 ? '不限作答次数' : `${maxAttempts} 次取最高`}）`
      : `从「${cls.name}」题库抽取 ${picked.length} 道题，生成小测草稿「${title}」（未开放；${shuffleNote}，${maxAttempts === 0 ? '不限作答次数' : `${maxAttempts} 次取最高`}）`;
    const details = [
      { label: '班级', value: cls.name },
      { label: '小测标题', value: title },
      { label: '题目', value: viaCustom
        ? `${picked.length} 道（你提供的自定义题目：${quizTypeBreakdown(typeCounts)}）`
        : `${picked.length} 道（${quizTypeBreakdown(typeCounts)}）${want > picked.length ? `；题库共 ${bankTotal} 题，已全部抽取` : ''}` },
      { label: '规则', value: `及格线 ${passScore} 分；${shuffleNote}；${maxAttempts === 0 ? '不限次数取最高' : `${maxAttempts} 次取最高`}` },
      { label: '关联课程', value: courseRow.title },
      { label: '生成状态', value: '草稿（未开放）。确认后出现在教师班级页，点「重新开放」才会发给学员' },
    ];
    return createTeacherActionProposal(user, conversationId, cls, {
      type: 'create_quiz_draft', summary, details,
      payload: {
        title, courseId: Number(courseRow.id), passScore, maxAttempts, shuffleOptions, questions: picked, custom: viaCustom,
      },
    });
  }
  return null;
}
async function executeTeacherAiAction(row, user) {
  const payload = parseAiJson(row.payload_json, {});
  const cls = await q1('SELECT id, name FROM integration_class WHERE id=? AND teacher_id=?', [row.class_id, user.uid]);
  if (!cls) throw new HttpError(403, '该班级已不属于你，无法执行这个动作');
  if (row.action_type === 'remind_students') {
    const items = Array.isArray(payload.items) ? payload.items : [];
    if (!items.length) throw new HttpError(400, '提醒方案里没有学员');
    let sent = 0;
    const sentIds = [];
    for (const it of items) {
      const uid = Number(it.userId);
      const member = await q1('SELECT 1 AS x FROM integration_class_member WHERE class_id=? AND user_id=?', [cls.id, uid]);
      if (!member) continue;
      const msg = String(it.message || '').trim().slice(0, 300);
      if (!msg) continue;
      await q('INSERT INTO integration_reminder (class_id, student_id, teacher_id, message) VALUES (?,?,?,?)', [cls.id, uid, user.uid, msg]);
      sent += 1;
      sentIds.push(uid);
    }
    if (!sent) throw new HttpError(409, '方案里的学员都已不在这个班级，没有发送提醒');
    await addEvent({
      userId: user.uid, role: 'teacher', classId: cls.id, eventType: 'reminder_send',
      payload: { count: sent, allRisk: false, userIds: sentIds, viaAssistant: true, actionId: Number(row.id) },
    });
    const names = items.filter((x) => sentIds.includes(Number(x.userId))).map((x) => x.name).join('、');
    return { message: `已向 ${sent} 名学员发送提醒：${names}`, sent, userIds: sentIds, link: `#/teacher/class/${cls.id}` };
  }
  if (row.action_type === 'grade_homework_batch') {
    const hw = await q1('SELECT * FROM integration_homework WHERE id=? AND class_id=?', [payload.homeworkId, cls.id]);
    if (!hw) throw new HttpError(404, '这份作业已不存在，无法执行批改');
    const ids = [...new Set((payload.userIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) throw new HttpError(400, '批改方案里没有提交');
    const ph = ids.map(() => '?').join(',');
    const rows = await q(
      `SELECT s.user_id, s.score, u.name FROM integration_homework_submission s
         JOIN users u ON u.id=s.user_id
        WHERE s.homework_id=? AND s.user_id IN (${ph})`, [hw.id, ...ids]);
    const targets = rows.filter((r) => payload.scopeAll || r.score == null);
    if (!targets.length) throw new HttpError(409, '这些提交已经批改过或不存在，请重新生成批改方案');
    const tids = targets.map((r) => Number(r.user_id));
    const score = Number(payload.score);
    if (!Number.isInteger(score) || score < 0 || score > 100) throw new HttpError(400, '分数不合法');
    const comment = String(payload.comment || '').slice(0, 500);
    const commentTemplate = cleanCommentTemplate(payload.commentTemplate || '');
    if (commentTemplate) {
      const tplCheck = validateCommentTemplate(commentTemplate);
      if (tplCheck.error) throw new HttpError(400, tplCheck.error);
      const passScore = Number(hw.pass_score || 0);
      const preview = renderCommentTemplate(commentTemplate, {
        name: targets[0].name || '同学', score, title: hw.title || '', passScore,
      });
      if (!preview) throw new HttpError(400, '评语模板在当前分数下没有命中任何段落，没有写入评语');
      for (const t of targets) {
        const personal = renderCommentTemplate(commentTemplate, { name: t.name || '', score, title: hw.title || '', passScore });
        await q(
          'UPDATE integration_homework_submission SET score=?, comment=?, graded_at=NOW() WHERE homework_id=? AND user_id=?',
          [score, personal, hw.id, Number(t.user_id)]);
      }
    } else {
      const tph = tids.map(() => '?').join(',');
      await pool.query(
        `UPDATE integration_homework_submission SET score=?, comment=?, graded_at=NOW()
          WHERE homework_id=? AND user_id IN (${tph})`, [score, comment, hw.id, ...tids]);
    }
    const passed = score >= Number(hw.pass_score || 0);
    await addEvent({
      userId: user.uid, role: 'teacher', classId: cls.id, courseId: hw.course_id || null,
      eventType: 'homework_grade_batch',
      payload: { homeworkId: Number(hw.id), title: hw.title, count: tids.length, score, passed, userIds: tids, viaAssistant: true, actionId: Number(row.id) },
    });
    return {
      message: `已把「${hw.title}」的 ${tids.length} 份提交评为 ${score} 分${commentTemplate ? '，并按评语模板逐人写入评语' : (comment ? '，评语已写入' : '')}`,
      count: tids.length, score, passed, link: `#/teacher/class/${cls.id}`,
    };
  }
  if (row.action_type === 'create_exam_draft') {
    const rawQuestions = Array.isArray(payload.questions) ? payload.questions : [];
    const scores = Array.isArray(payload.scores) ? payload.scores : [];
    if (!rawQuestions.length) throw new HttpError(400, '考试方案里没有题目');
    if (rawQuestions.length > 50) throw new HttpError(400, '一次最多 50 道题');
    const title = String(payload.title || '').trim().slice(0, 120);
    if (!title) throw new HttpError(400, '考试方案缺少标题');
    const courseId = Number(payload.courseId || 0);
    const bound = await q1('SELECT 1 AS x FROM integration_class_course WHERE class_id=? AND course_id=?', [cls.id, courseId]);
    if (!bound) throw new HttpError(400, '关联课程已不在班级中，请重新生成考试方案');
    const examRaw = rawQuestions.map((it, i) => bankQuestionToExamInput(it, Number(scores[i])));
    const norm = normalizeExamQuestions(examRaw);
    if (norm.error) throw new HttpError(400, norm.error);
    const totalScore = norm.questions.reduce((a, qq) => a + qq.score, 0);
    const rawPass = Number(payload.passScore);
    const passScore = Number.isFinite(rawPass) ? Math.max(0, Math.min(totalScore, Math.round(rawPass * 100) / 100)) : Math.min(60, totalScore);
    const rawAttempts = Number(payload.maxAttempts == null ? 1 : payload.maxAttempts);
    const maxAttempts = Number.isInteger(rawAttempts) ? Math.max(0, Math.min(99, rawAttempts)) : 1;
    const shuffleOptions = payload.shuffleOptions ? 1 : 0;
    const description = String(payload.description || '').trim().slice(0, 2000);
    let projectId = null;
    try {
      projectId = await skCreateExamProject({ title, description, questions: norm.questions, publish: false });
    } catch (e) {
      throw new HttpError(502, `考试引擎（SurveyKing）创建失败：${e.message}`);
    }
    let examId;
    try {
      const r = await q(
        `INSERT INTO integration_exam
           (class_id, course_id, teacher_id, title, description, project_id, questions, question_count, total_score, pass_score, max_attempts, shuffle_options, bank_draw_count, duration_min, start_at, end_at, status)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'draft')`,
        [cls.id, courseId, user.uid, title, description, projectId, JSON.stringify(norm.questions), norm.questions.length,
          totalScore, passScore, maxAttempts, shuffleOptions, 0, 0, null, null]);
      examId = r.insertId;
    } catch (e) {
      if (projectId) { try { await skDeleteProject(projectId); } catch (e2) { console.warn('[hub] cleanup surveyking project failed:', e2.message); } }
      throw e;
    }
    if (payload.bindTaskPoint !== false) {
      await q(
        'INSERT IGNORE INTO integration_task_point (class_id, course_id, source, source_id, title) VALUES (?,?,?,?,?)',
        [cls.id, courseId, 'integration_exam', examId, `考试及格：${title}`]);
    }
    const autoCodeCount = norm.questions.filter((qq) => isAutoCodeQuestion(qq)).length;
    await addEvent({
      userId: user.uid, role: 'teacher', classId: cls.id, courseId, eventType: 'exam_create',
      payload: {
        examId, title, questionCount: norm.questions.length,
        subjectiveCount: norm.questions.filter((qq) => qq.type === 'subjective').length,
        codeCount: norm.questions.filter((qq) => qq.type === 'code').length, autoCodeCount,
        fillCount: norm.questions.filter((qq) => qq.type === 'fill').length,
        calcCount: norm.questions.filter((qq) => qq.type === 'calc').length,
        totalScore, passScore, maxAttempts, shuffleOptions: !!shuffleOptions, bankDrawCount: 0, bankDrawRules: [],
        projectId, publish: false, draft: true, viaAssistant: true, actionId: Number(row.id), customQuestions: true,
      },
    });
    return {
      message: `正式考试草稿「${title}」已创建（共 ${norm.questions.length} 题，未发布）。到班级页「正式考试」里核对后点「发布考试」即可发给学员。`,
      examId, title, questionCount: norm.questions.length, totalScore, passScore, autoCodeCount,
      link: `#/teacher/class/${cls.id}`,
    };
  }
  if (row.action_type === 'create_quiz_draft') {
    const questions = Array.isArray(payload.questions) ? payload.questions : [];
    if (!questions.length) throw new HttpError(400, '小测方案里没有题目');
    const title = String(payload.title || '').trim().slice(0, 120);
    const courseId = Number(payload.courseId || 0);
    const bound = await q1('SELECT 1 AS x FROM integration_class_course WHERE class_id=? AND course_id=?', [cls.id, courseId]);
    if (!bound) throw new HttpError(400, '关联课程已不在班级中，请重新生成小测方案');
    const passScore = Math.max(0, Math.min(100, Number(payload.passScore ?? 60)));
    const maxAttempts = Math.max(0, Math.min(9, Number(payload.maxAttempts ?? 3)));
    const shuffleOptions = payload.shuffleOptions ? 1 : 0;
    const r = await q(
      `INSERT INTO integration_quiz (class_id, course_id, teacher_id, title, pass_score, max_attempts, shuffle_options, questions, status)
       VALUES (?,?,?,?,?,?,?,?,'closed')`,
      [cls.id, courseId, user.uid, title, passScore, maxAttempts, shuffleOptions, JSON.stringify(questions)]);
    const quizId = r.insertId;
    const typeCounts = questionTypeCounts(questions);
    await addEvent({
      userId: user.uid, role: 'teacher', classId: cls.id, courseId, eventType: 'quiz_create',
      payload: { quizId, title, questionCount: questions.length, passScore, maxAttempts, shuffleOptions: !!shuffleOptions, drawnFromBank: payload.custom ? 0 : questions.length, customQuestions: !!payload.custom, typeCounts, draft: true, viaAssistant: true, actionId: Number(row.id) },
    });
    return {
      message: `小测草稿「${title}」已创建（共 ${questions.length} 题，未开放）。到班级页「随堂测验」里点「重新开放」即可发给学员。`,
      quizId, title, questionCount: questions.length, link: `#/teacher/class/${cls.id}`,
    };
  }
  throw new HttpError(400, '不支持的动作类型');
}

async function buildStudentAssistantContext(user, requestedClassId, opts = {}) {
  const uid = user.uid;
  const target = await resolveAssistantClass(user, requestedClassId);
  const classes = await q(
    `SELECT c.id, c.name, c.term, au.name AS teacher_name
       FROM integration_class c JOIN integration_class_member m ON m.class_id=c.id AND m.user_id=?
       LEFT JOIN admin_users au ON au.id=c.teacher_id ORDER BY c.id DESC`, [uid]);
  const lines = [];
  lines.push(`# 学生学情数据（${ctxText(user.name, 30) || '学员'}）`);
  lines.push(`生成时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}`);
  if (!classes.length) {
    lines.push('当前尚未加入任何班级。可提醒学员联系任课教师加入教学班。');
    const tut = await buildStudentTutorBlock(user, null, opts);
    if (tut.block) lines.push('', tut.block);
    return { context: lines.join('\n').slice(0, 15000), label: '你的学习数据', classId: null, className: '', references: tut.references || [] };
  }
  const targetId = target ? Number(target.id) : null;
  const coursesCount = new Set();
  let taskTotal = 0;
  let taskDone = 0;
  let progressSum = 0;
  let progressCount = 0;
  const classLines = [];
  for (const c of classes) {
    const courses = await q(
      `SELECT co.id, co.title FROM integration_class_course cc JOIN courses co ON co.id=cc.course_id
        WHERE cc.class_id=? AND co.deleted_at IS NULL ORDER BY cc.created_at, co.id`, [c.id]);
    const tps = await listClassTaskPoints(c.id, uid);
    const done = tps.filter((t) => t.done).length;
    taskTotal += tps.length;
    taskDone += done;
    const courseBits = [];
    let classProgress = 0;
    for (const co of courses) {
      coursesCount.add(co.id);
      const p = await getUserProgress(uid, co.id);
      classProgress += p.percent;
      progressSum += p.percent;
      progressCount += 1;
      courseBits.push(`${ctxText(co.title, 36)} ${p.percent}%`);
    }
    const avgProg = courses.length ? Math.round(classProgress / courses.length) : 0;
    classLines.push(`- ${ctxText(c.name, 40)}（${ctxText(c.term, 20) || '本学期'}，教师 ${ctxText(displayTeacher(c.teacher_name), 20) || '未设置'}）：课程 ${courses.length} 门${courseBits.length ? `（${courseBits.join('、')}）` : ''}；任务点 ${done}/${tps.length}；课程平均进度 ${avgProg}%`);
  }
  const dur = await q1('SELECT COALESCE(SUM(duration),0) AS s FROM user_learn_duration_stats WHERE user_id=?', [uid]);
  const signin = await q1('SELECT COUNT(*) AS n FROM integration_signin_record WHERE user_id=?', [uid]);
  const durationMin = Math.round(Number(dur?.s || 0) / 1000 / 60);
  lines.push(`## 学习概况`);
  lines.push(`- 在学班级 ${classes.length} 个，课程 ${coursesCount.size} 门，任务点完成 ${taskDone}/${taskTotal}，课程平均进度 ${progressCount ? Math.round(progressSum / progressCount) : 0}%，累计学习约 ${durationMin} 分钟，签到 ${Number(signin?.n || 0)} 次。`);
  lines.push(`## 我的班级`);
  lines.push(...classLines);
  if (targetId) lines.push(`（本次回答聚焦班级：${ctxText(target.name, 40)}）`);

  const scope = targetId ? 'AND h.class_id=?' : '';
  const pendingHw = await q(
    `SELECT h.id, h.title, h.deadline, c.name AS class_name FROM integration_homework h
       JOIN integration_class c ON c.id=h.class_id
       JOIN integration_class_member m ON m.class_id=h.class_id AND m.user_id=?
      WHERE h.status='open' AND (h.deadline IS NULL OR h.deadline > NOW())
        AND NOT EXISTS (SELECT 1 FROM integration_homework_submission s WHERE s.homework_id=h.id AND s.user_id=?)
        ${scope} ORDER BY (h.deadline IS NULL), h.deadline LIMIT 8`,
    [uid, uid, ...(targetId ? [targetId] : [])]);
  const pendingQuiz = await q(
    `SELECT q.id, q.title, q.pass_score, c.name AS class_name FROM integration_quiz q
       JOIN integration_class c ON c.id=q.class_id
       JOIN integration_class_member m ON m.class_id=q.class_id AND m.user_id=?
      WHERE q.status='open' AND NOT EXISTS (SELECT 1 FROM integration_quiz_submission s WHERE s.quiz_id=q.id AND s.user_id=?)
        ${targetId ? 'AND q.class_id=?' : ''} ORDER BY q.id DESC LIMIT 8`,
    [uid, uid, ...(targetId ? [targetId] : [])]);
  const examRows = await q(
    `SELECT e.*, c.name AS class_name FROM integration_exam e
       JOIN integration_class c ON c.id=e.class_id
       JOIN integration_class_member m ON m.class_id=e.class_id AND m.user_id=?
      WHERE e.status='published'
        AND NOT EXISTS (SELECT 1 FROM integration_exam_submission s WHERE s.exam_id=e.id AND s.user_id=?)
        ${targetId ? 'AND e.class_id=?' : ''} ORDER BY e.id DESC LIMIT 8`,
    [uid, uid, ...(targetId ? [targetId] : [])]);
  const activeSignins = await q(
    `SELECT s.title, s.mode, s.expires_at, c.name AS class_name,
            (SELECT COUNT(*) FROM integration_signin_record r WHERE r.signin_id=s.id AND r.user_id=?) AS signed
       FROM integration_signin s JOIN integration_class c ON c.id=s.class_id
       JOIN integration_class_member m ON m.class_id=s.class_id AND m.user_id=?
      WHERE s.status='open' AND s.expires_at > NOW() ${targetId ? 'AND s.class_id=?' : ''} ORDER BY s.id DESC LIMIT 5`,
    [uid, uid, ...(targetId ? [targetId] : [])]);
  const activeRushes = await q(
    `SELECT r.question, c.name AS class_name,
            (SELECT rr.rank_no FROM integration_rush_response rr WHERE rr.rush_id=r.id AND rr.user_id=?) AS my_rank
       FROM integration_rush r JOIN integration_class c ON c.id=r.class_id
       JOIN integration_class_member m ON m.class_id=r.class_id AND m.user_id=?
      WHERE r.status='open' ${targetId ? 'AND r.class_id=?' : ''} ORDER BY r.id DESC LIMIT 5`,
    [uid, uid, ...(targetId ? [targetId] : [])]);
  lines.push(`## 当前待办与课堂状态`);
  if (!pendingHw.length && !pendingQuiz.length && !examRows.length && !activeSignins.length && !activeRushes.length) {
    lines.push('- 当前没有未完成的作业、测验、考试或进行中的课堂活动。');
  }
  if (pendingHw.length) lines.push(`- 待交作业：${pendingHw.map((h) => `「${ctxText(h.title, 30)}」（${ctxText(h.class_name, 20)}，截止 ${ctxDt(h.deadline)}）`).join('；')}`);
  if (pendingQuiz.length) lines.push(`- 待完成随堂测验：${pendingQuiz.map((z) => `「${ctxText(z.title, 30)}」（${ctxText(z.class_name, 20)}，及格线 ${z.pass_score} 分）`).join('；')}`);
  if (examRows.length) {
    lines.push(`- 正式考试（未交卷）：${examRows.map((e) => {
      const st = examWindowState(e);
      const stateText = st === 'open' ? '进行中' : st === 'not_started' ? `未开始（${ctxDt(e.start_at)} 开始）` : '已结束';
      return `「${ctxText(e.title, 30)}」（${ctxText(e.class_name, 20)}，${stateText}${e.end_at ? `，截止 ${ctxDt(e.end_at)}` : ''}）`;
    }).join('；')}`);
  }
  if (activeSignins.length) lines.push(`- 进行中的签到：${activeSignins.map((a) => `「${ctxText(a.title, 20)}」（${ctxText(a.class_name, 20)}，${Number(a.signed) ? '已签到' : '未签到'}，截止 ${ctxDt(a.expires_at)}）`).join('；')}`);
  if (activeRushes.length) lines.push(`- 进行中的抢答：${activeRushes.map((r) => `「${ctxText(r.question, 40)}」（${ctxText(r.class_name, 20)}，${r.my_rank ? `已抢到第 ${r.my_rank} 名` : '尚未抢答'}）`).join('；')}`);

  const remRows = await q(
    `SELECT r.message, r.created_at, c.name AS class_name FROM integration_reminder r
       JOIN integration_class c ON c.id=r.class_id
      WHERE r.student_id=? AND r.read_at IS NULL ${targetId ? 'AND r.class_id=?' : ''}
      ORDER BY r.id DESC LIMIT 5`, [uid, ...(targetId ? [targetId] : [])]);
  if (remRows.length) {
    lines.push(`## 老师提醒（未读）`);
    for (const r of remRows) lines.push(`- 老师提醒（${ctxText(r.class_name, 20)}）：${ctxText(r.message, 120)}（${ctxDt(r.created_at)}）`);
  }

  const hwScores = await q(
    `SELECT h.title, c.name AS class_name, s.score, h.pass_score FROM integration_homework_submission s
       JOIN integration_homework h ON h.id=s.homework_id JOIN integration_class c ON c.id=h.class_id
      WHERE s.user_id=? AND s.score IS NOT NULL ORDER BY s.graded_at DESC, s.submitted_at DESC LIMIT 5`, [uid]);
  const quizScores = await q(
    `SELECT q.title, c.name AS class_name, s.score, q.pass_score, s.correct_count, s.total_count,
            (SELECT COUNT(*) FROM integration_quiz_attempt a WHERE a.quiz_id=q.id AND a.user_id=?) AS attempts
       FROM integration_quiz_submission s JOIN integration_quiz q ON q.id=s.quiz_id
       JOIN integration_class c ON c.id=q.class_id
      WHERE s.user_id=? ORDER BY s.submitted_at DESC LIMIT 5`, [uid, uid]);
  const examScoreRows = await q(
    `SELECT e.id AS exam_id, e.title, c.name AS class_name, s.attempt_no, s.score, s.total_score, s.passed, s.pending_grade, s.submitted_at
       FROM integration_exam_submission s JOIN integration_exam e ON e.id=s.exam_id
       JOIN integration_class c ON c.id=e.class_id
      WHERE s.user_id=? ORDER BY s.submitted_at DESC, s.id DESC LIMIT 30`, [uid]);
  const examGroups = [];
  for (const row of examScoreRows) {
    let g = examGroups.find((x) => Number(x.examId) === Number(row.exam_id));
    if (!g) {
      g = { examId: row.exam_id, title: row.title, class_name: row.class_name, attempts: [] };
      examGroups.push(g);
    }
    g.attempts.push(row);
  }
  const examScores = examGroups.slice(0, 5).map((g) => {
    const list = g.attempts.slice().sort((a, b) => Number(a.attempt_no) - Number(b.attempt_no));
    const finals = list.filter((x) => Number(x.pending_grade) !== 1);
    const best = finals.length
      ? finals.slice().sort((a, b) => Number(b.score) - Number(a.score) || Number(b.attempt_no) - Number(a.attempt_no))[0]
      : list[list.length - 1];
    return { ...g, list, best, count: list.length };
  });
  if (hwScores.length || quizScores.length || examScores.length) {
    lines.push(`## 最近成绩`);
    for (const h of hwScores) lines.push(`- 作业「${ctxText(h.title, 30)}」（${ctxText(h.class_name, 20)}）：${h.score} 分（及格线 ${h.pass_score}）`);
    for (const z of quizScores) lines.push(`- 随堂测验「${ctxText(z.title, 30)}」（${ctxText(z.class_name, 20)}）：最高 ${z.score} 分，答对 ${z.correct_count}/${z.total_count}，共作答 ${Number(z.attempts || 1)} 次，及格线 ${z.pass_score}`);
    for (const e of examScores) {
      const pendingCount = e.list.filter((x) => Number(x.pending_grade) === 1).length;
      const b = e.best;
      lines.push(`- 正式考试「${ctxText(e.title, 30)}」（${ctxText(e.class_name, 20)}）：${Number(b.pending_grade) ? `客观题 ${b.score} 分，待教师批改` : `最高 ${b.score}/${b.total_score} 分，${Number(b.passed) ? '及格' : '未及格'}`}，共作答 ${e.count} 次${pendingCount ? `（其中 ${pendingCount} 次待批改）` : ''}（${ctxDt(b.submitted_at)}）`);
    }
  }
  if (targetId) {
    lines.push(`## 聚焦班级详情：${ctxText(target.name, 40)}`);
    const courses = await q(
      `SELECT co.id, co.title FROM integration_class_course cc JOIN courses co ON co.id=cc.course_id
        WHERE cc.class_id=? AND co.deleted_at IS NULL ORDER BY cc.created_at, co.id`, [targetId]);
    if (courses.length) {
      const bits = [];
      for (const co of courses) {
        const p = await getUserProgress(uid, co.id);
        bits.push(`「${ctxText(co.title, 36)}」进度 ${p.percent}%`);
      }
      lines.push(`- 课程：${bits.join('；')}`);
    }
    const tps = await listClassTaskPoints(targetId, uid);
    const undone = tps.filter((t) => !t.done);
    lines.push(`- 任务点：${undone.length ? `还有 ${undone.length} 个未完成：${undone.slice(0, 8).map((t) => `「${ctxText(t.title, 36)}」`).join('、')}` : '全部已完成'}`);
    const hws = await q(
      `SELECT h.id, h.title, h.deadline, h.status, s.score, s.submitted_at FROM integration_homework h
         LEFT JOIN integration_homework_submission s ON s.homework_id=h.id AND s.user_id=?
        WHERE h.class_id=? ORDER BY h.id DESC LIMIT 8`, [uid, targetId]);
    if (hws.length) {
      lines.push(`- 作业状态：${hws.map((h) => {
        if (h.submitted_at && h.score != null) return `「${ctxText(h.title, 28)}」已批改 ${h.score} 分`;
        if (h.submitted_at) return `「${ctxText(h.title, 28)}」已提交待批改`;
        if (h.status !== 'open') return `「${ctxText(h.title, 28)}」已截止未提交`;
        return `「${ctxText(h.title, 28)}」未提交（截止 ${ctxDt(h.deadline)}）`;
      }).join('；')}`);
    }
    const qzs = await q(
      `SELECT q.title, q.pass_score, q.status, s.score, s.submitted_at,
              (SELECT COUNT(*) FROM integration_quiz_attempt a WHERE a.quiz_id=q.id AND a.user_id=?) AS attempts
         FROM integration_quiz q LEFT JOIN integration_quiz_submission s ON s.quiz_id=q.id AND s.user_id=?
        WHERE q.class_id=? ORDER BY q.id DESC LIMIT 8`, [uid, uid, targetId]);
    if (qzs.length) {
      lines.push(`- 随堂测验状态：${qzs.map((z) => z.submitted_at
        ? `「${ctxText(z.title, 28)}」最高 ${z.score} 分（及格线 ${z.pass_score}，作答 ${Number(z.attempts || 1)} 次）`
        : `「${ctxText(z.title, 28)}」未作答（${z.status === 'open' ? '进行中' : '已结束'}）`).join('；')}`);
    }
    const exams = await listStudentExams(targetId, uid);
    if (exams.length) {
      lines.push(`- 正式考试状态：${exams.slice(0, 6).map((e) => {
        if (!e.my) return `「${ctxText(e.title, 28)}」未交卷（${e.state === 'open' ? '进行中' : e.state === 'not_started' ? '未开始' : '已结束'}）`;
        const extra = e.my.pendingCount ? `，另有 ${e.my.pendingCount} 次待批改` : '';
        if (e.my.pendingGrade) return `「${ctxText(e.title, 28)}」已交卷，待教师批改（第 ${e.my.attemptNo} 次）`;
        return `「${ctxText(e.title, 28)}」最高 ${e.my.score}/${e.my.totalScore} 分（${e.my.passed ? '及格' : '未及格'}，共作答 ${e.my.attemptsUsed} 次${extra}）`;
      }).join('；')}`);
    }
  }
  const tut = await buildStudentTutorBlock(user, targetId, opts);
  if (tut.block) lines.push('', tut.block);
  const context = lines.join('\n').slice(0, 15000);
  return { context, label: target ? `你的学习数据 · ${ctxText(target.name, 20)}` : '你的学习数据', classId: target ? targetId : null, className: target ? target.name : '', references: tut.references || [] };
}

async function loadClassTutorConfig(classId) {
  const row = await q1('SELECT * FROM integration_ai_teaching_config WHERE class_id=?', [Number(classId)]);
  return rowToTutorConfig(row);
}

async function resolveStudentTutorScope(user, requestedClassId) {
  const classes = await q(
    `SELECT c.id, c.name, c.term FROM integration_class c
       JOIN integration_class_member m ON m.class_id=c.id AND m.user_id=? ORDER BY c.id DESC`, [user.uid]);
  let cls = null;
  if (requestedClassId) {
    cls = classes.find((c) => Number(c.id) === Number(requestedClassId));
    if (!cls) throw new HttpError(403, '你不在该班级中');
  } else {
    cls = classes[0] || null;
  }
  if (!cls) {
    const config = normalizeTutorConfig({});
    const course = getCourse(config.courseId);
    return { cls: null, config, course, snapshot: computeTutorSnapshot(course, null), progressUpdatedAt: null };
  }
  const config = await loadClassTutorConfig(cls.id);
  const course = getCourse(config.courseId);
  const row = await q1(
    'SELECT progress_json, updated_at FROM integration_builtin_progress WHERE user_id=? AND course_id=?',
    [user.uid, course.id]);
  let parsed = {};
  if (row && row.progress_json) {
    try { parsed = JSON.parse(row.progress_json) || {}; } catch { parsed = {}; }
  }
  return {
    cls, config, course,
    snapshot: computeTutorSnapshot(course, parsed),
    progressUpdatedAt: row ? row.updated_at : null,
  };
}

// v0.22.0：AI 导师长期学习记忆（参考 DeepTutor L1/L2/L3 可审计记忆；从现有学情数据实时汇总，不存敏感原文）
const learnerMemoryCache = new Map();
const LEARNER_MEMORY_TTL_MS = 15000;
function memorySnapshotPayload(memory) {
  const l2 = Array.isArray(memory?.layers?.l2) ? memory.layers.l2 : [];
  const facts = l2.map((f) => ({ label: f.label || '', text: f.text || '' }));
  const weak = [];
  for (const f of facts) if (f.label === '薄弱知识点' && f.text) weak.push(f.text);
  return {
    counts: memory?.counts || {},
    headline: memory?.layers?.l3?.headline || '',
    facts,
    weakKps: weak,
    nextName: memory?.masteryPath?.next?.name || '',
    nextHref: memory?.masteryPath?.next?.href || '',
    dueReviews: memory?.masteryPath?.summary?.dueReviews || 0,
    averageMastery: memory?.tracing?.summary?.averageMastery || 0,
    nextActions: (memory?.nextActions || []).map((a) => ({ label: a.label, detail: a.detail, href: a.href || '' })),
  };
}

async function saveMemorySnapshotIfChanged(uid, classId, memory) {
  try {
    const summary = memorySnapshotPayload(memory);
    const fingerprint = crypto.createHash('sha1').update(JSON.stringify(summary)).digest('hex');
    const cid = Number(classId || 0) || 0;
    const last = await q1('SELECT fingerprint FROM integration_memory_snapshot WHERE user_id=? AND class_id=? ORDER BY id DESC LIMIT 1', [uid, cid]);
    if (last && last.fingerprint === fingerprint) return null;
    const r = await pool.query('INSERT INTO integration_memory_snapshot (user_id, class_id, fingerprint, summary_json) VALUES (?,?,?,?)', [uid, cid, fingerprint, JSON.stringify(summary)]);
    return Number(r[0].insertId);
  } catch (e) { console.warn('[hub] memory snapshot failed:', e.message); return null; }
}

async function buildLearnerMemoryForStudent(user, requestedClassId, opts = {}) {
  const cid = requestedClassId ? Number(requestedClassId) : 0;
  const key = `${user.uid}:${Number.isFinite(cid) ? cid : 0}`;
  if (!opts.force) {
    const hit = learnerMemoryCache.get(key);
    if (hit && Date.now() - hit.at < LEARNER_MEMORY_TTL_MS) return hit.data;
  }
  const scope = await resolveStudentTutorScope(user, requestedClassId || null);
  const [wrongBook, samples] = await Promise.all([
    buildStudentWrongBook(user.uid),
    collectKpSamples({ studentUid: user.uid }),
  ]);
  const kpRows = summarizeKpSamples(samples);
  const configOut = scope.config ? tutorConfigOut(scope.config) : null;
  // v0.23.0：知识追踪（BKT-Lite）+ 掌握路径（先修检查 / 间隔复习 / 模块综合 / 证据类型）
  const allKps = scope.snapshot && Array.isArray(scope.snapshot.nodes) ? scope.snapshot.nodes.map((n) => n.name) : [];
  const tracing = composeKnowledgeTracing({ samples, allKps, now: new Date() });
  const lastAttemptAtByName = {};
  for (const smp of samples) {
    if (!smp || !smp.name || !smp.ts) continue;
    const prev = lastAttemptAtByName[smp.name] || 0;
    if (Number(smp.ts) > prev) lastAttemptAtByName[smp.name] = Number(smp.ts);
  }
  const masteryPath = composeMasteryPath({
    snapshot: scope.snapshot,
    knowledgePoints: kpRows,
    tracing,
    lastAttemptAtByName,
    now: new Date(),
  });
  const memory = composeLearnerMemory({
    course: scope.course ? { id: scope.course.id, title: scope.course.title } : { id: DEFAULT_COURSE_ID, title: '课程' },
    className: scope.cls ? scope.cls.name : '',
    classId: scope.cls ? scope.cls.id : null,
    snapshot: scope.snapshot,
    progressUpdatedAt: scope.progressUpdatedAt || null,
    wrongBook,
    knowledgePoints: kpRows,
    tutorConfig: configOut ? { guidanceLabel: configOut.guidanceLabel, persona: configOut.persona } : null,
    tracing,
    masteryPath,
  });
  await saveMemorySnapshotIfChanged(user.uid, scope.cls ? scope.cls.id : 0, memory);
  learnerMemoryCache.set(key, { at: Date.now(), data: memory });
  if (learnerMemoryCache.size > 500) {
    const oldest = [...learnerMemoryCache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 100);
    for (const [k] of oldest) learnerMemoryCache.delete(k);
  }
  return memory;
}

async function collectAiReply({ message, platformContext = '', history = [] }) {
  const st = await getAiEngineStatus();
  if (!st.online) throw new Error('AI 引擎暂不可用，请稍后再试');
  const upstream = await fetch(`${AI_ENGINE_URL}/api/chat/stream`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({ message, history, platformContext }), signal: AbortSignal.timeout(45000),
  });
  if (!upstream.ok || !upstream.body) {
    let detail = ''; try { detail = await upstream.text(); } catch { /* ignore */ }
    throw new Error(`AI 引擎返回 ${upstream.status}${detail ? `：${detail.slice(0, 120)}` : ''}`);
  }
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let text = '', model = '', err = '';
  const parser = createSseParser({
    onEvent(evt) {
      if (!evt || !evt.data || evt.data === '[DONE]') return;
      try {
        const d = JSON.parse(evt.data);
        if (typeof d.delta === 'string') text += d.delta;
        if (typeof d.model === 'string' && d.model) model = d.model;
        if (typeof d.error === 'string') err = d.error;
      } catch { /* ignore */ }
    },
  });
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    parser.feed(decoder.decode(value, { stream: true }));
  }
  parser.feed(decoder.decode());
  if (err) throw new Error(err);
  return { text: text.trim(), model };
}

function parseAiJsonArray(text) {
  const clean = String(text || '').replace(/```json/gi, '').replace(/```/g, '').trim();
  const start = clean.indexOf('[');
  const end = clean.lastIndexOf(']');
  if (start < 0 || end <= start) return [];
  try { const arr = JSON.parse(clean.slice(start, end + 1)); return Array.isArray(arr) ? arr : []; } catch { return []; }
}

function normalizeTargetedQuestion(raw, fallbackKp = '') {
  if (!raw || typeof raw !== 'object') return null;
  const type = ['single', 'multiple', 'judge'].includes(raw.type) ? raw.type : 'single';
  const stem = String(raw.stem || raw.question || raw.title || '').replace(/\s+/g, ' ').trim().slice(0, 400);
  let options = Array.isArray(raw.options) ? raw.options.map((o) => String(o == null ? '' : o).trim().slice(0, 160)).filter(Boolean).slice(0, 6) : [];
  if (type === 'judge' && options.length < 2) options = ['正确', '错误'];
  if (!stem || options.length < 2) return null;
  let answer = raw.answer;
  if (type === 'multiple') {
    if (!Array.isArray(answer)) answer = [answer];
    answer = [...new Set(answer.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < options.length))].sort((a, b) => a - b);
    if (!answer.length) return null;
  } else {
    answer = Number(answer);
    if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) return null;
  }
  return {
    type, stem, options, answer: type === 'multiple' ? answer : answer,
    analysis: String(raw.analysis || raw.explain || '').trim().slice(0, 600),
    knowledgePoint: String(raw.knowledgePoint || fallbackKp || '').trim().slice(0, 40),
  };
}

async function buildStudentTutorBlock(user, requestedClassId, opts = {}) {
  const scope = await resolveStudentTutorScope(user, requestedClassId);
  let block = scope.config.enabled
    ? buildTutorPromptBlock(scope.config, scope.snapshot, { className: scope.cls ? scope.cls.name : '', focusNode: opts.focusNode || null })
    : '## AI 学习导师\n- 任课教师暂未启用 AI 学习导师；请按普通课程问答帮助学生，不要声称已按导师模式带学。';
  // v0.21.0：从当前课程知识库检索与本次提问相关的原文片段，供 AI 导师引用并作为回答依据
  const retrieval = retrieveCourseContext(scope.course ? scope.course.id : '', opts.query || '', {
    focusNode: opts.focusNode || null,
    lesson: scope.snapshot && scope.snapshot.nextStep ? scope.snapshot.nextStep.lesson : 0,
    previousQuery: opts.previousQuery || '',
  });
  if (retrieval.block) block += `\n\n${retrieval.block}`;
  // v0.22.0：注入可审计的长期学习记忆（薄弱知识点 / 最近错题 / 下一步），与课程原文检索、本轮学情一起供导师使用
  let memory = null;
  try {
    memory = await buildLearnerMemoryForStudent(user, requestedClassId);
    const memoryBlock = buildLearnerMemoryPrompt(memory);
    if (memoryBlock) block += `\n\n${memoryBlock}`;
  } catch (e) {
    console.warn('[hub] learner memory build failed:', e.message);
  }
  // v0.28.0：教师上传的课程资料也进入 RAG（与内置课程原文并列，引用可下载资料）
  let resourceRefs = [];
  try {
    const resCtx = await retrieveResourceContextForStudent(user, requestedClassId, opts.query || '');
    if (resCtx.block) { block += `\n\n${resCtx.block}`; resourceRefs = resCtx.refs || []; }
  } catch (e) {
    console.warn('[hub] resource rag failed:', e.message);
  }
  // v1.2.0：教师自建课程的视频字幕 / 图文正文进入 AI 导师 RAG
  try {
    const tcRows = await q(
      `SELECT c.title AS course_title, l.title AS lesson_title, l.content, l.subtitle_text
         FROM integration_teacher_lesson l
         JOIN integration_teacher_course c ON c.id=l.course_id AND c.published=1
         JOIN integration_class_member m ON m.class_id=c.class_id AND m.user_id=?
        ORDER BY l.id DESC LIMIT 60`, [user.uid]);
    const qtext = String(opts.query || '').trim();
    const tokens = qtext.split(/[\s，。？！、,.?!]+/).filter((x) => x.length >= 2).slice(0, 8);
    const hits = [];
    for (const r of tcRows) {
      const text = `${r.lesson_title || ''} ${r.content || ''} ${r.subtitle_text || ''}`;
      let score = 0; if (qtext && text.includes(qtext)) score += 5; for (const t of tokens) if (text.includes(t)) score += 1;
      if (score > 0) hits.push({ r, score, text });
    }
    hits.sort((a, b) => b.score - a.score);
    if (hits.length) {
      block += '\n\n## 教师自建课程资料（视频字幕 / 图文正文检索）';
      for (const h of hits.slice(0, 2)) block += `\n### 《${ctxText(h.r.course_title, 40)}》· ${ctxText(h.r.lesson_title, 40)}\n${ctxText(h.text, 700)}`;
    }
  } catch (e) {
    console.warn('[hub] self-course rag failed:', e.message);
  }
  return { block, scope, references: [...(retrieval.refs || []), ...resourceRefs].slice(0, 6), memory };
}

async function buildTeacherAssistantContext(user, requestedClassId) {
  const tid = user.uid;
  const target = await resolveAssistantClass(user, requestedClassId);
  const classes = await q(
    'SELECT id, name, term, invite_code FROM integration_class WHERE teacher_id=? ORDER BY id DESC', [tid]);
  const lines = [];
  lines.push(`# 教师班级学情数据（${ctxText(user.name, 30) || '教师'}）`);
  lines.push(`生成时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}`);
  if (!classes.length) {
    lines.push('当前尚未创建任何教学班。');
    return { context: lines.join('\n'), label: '班级学情', classId: null, className: '' };
  }
  const targetId = target ? Number(target.id) : null;
  const scope = targetId ? classes.filter((c) => Number(c.id) === targetId) : classes;
  lines.push(`## 班级概览（${targetId ? '聚焦 1 个班级' : `共 ${classes.length} 个班级`}）`);
  let totalMembers = 0;
  let totalRisks = 0;
  for (const c of scope) {
    const m = await q1('SELECT COUNT(*) AS n FROM integration_class_member WHERE class_id=?', [c.id]);
    const cc = await q1('SELECT COUNT(*) AS n FROM integration_class_course WHERE class_id=? AND course_id IN (SELECT id FROM courses WHERE deleted_at IS NULL)', [c.id]);
    const an = await computeClassAnalytics(c.id);
    totalMembers += Number(m?.n || 0);
    totalRisks += an.metrics.riskTotal;
    lines.push(`- ${ctxText(c.name, 40)}（${ctxText(c.term, 20) || '本学期'}，班级码 ${c.invite_code}）：学员 ${Number(m?.n || 0)} 人，课程 ${Number(cc?.n || 0)} 门，综合均分 ${an.metrics.avgScore}，任务点平均完成率 ${an.metrics.avgTaskRate == null ? '—' : an.metrics.avgTaskRate + '%'}，签到率 ${an.metrics.avgSigninRate == null ? '—' : an.metrics.avgSigninRate + '%'}，课程平均进度 ${an.metrics.avgProgress == null ? '—' : an.metrics.avgProgress + '%'}，考试均分 ${an.metrics.avgExam == null ? '—' : an.metrics.avgExam}，预警 ${an.metrics.riskTotal} 人（高风险 ${an.metrics.riskHigh}、需关注 ${an.metrics.riskMedium}）。`);
    if (targetId) {
      const riskStudents = an.students.filter((s) => s.risk !== 'ok').sort((a, b) => (a.risk === 'high' ? 0 : 1) - (b.risk === 'high' ? 0 : 1) || a.score - b.score);
      if (riskStudents.length) {
        lines.push(`### 需要关注的学员（${ctxText(c.name, 40)}）`);
        for (const s of riskStudents.slice(0, 10)) {
          lines.push(`- ${ctxText(s.name, 20)}：${s.risk === 'high' ? '高风险' : '需关注'}，综合分 ${s.score}，任务点 ${s.doneCount}/${s.taskTotal}，签到 ${s.signinCount}/${s.signinTotal}，课程进度 ${s.avgProgress == null ? '—' : s.avgProgress + '%'}${s.examAvg == null ? '' : `，考试均分 ${s.examAvg}`}；原因：${s.riskReasons.join('；')}`);
        }
      } else {
        lines.push(`### 学情预警（${ctxText(c.name, 40)}）\n- 目前没有学员触发预警。`);
      }
      const pendingHw = await q(
        `SELECT h.title, u.name, s.submitted_at FROM integration_homework_submission s
           JOIN integration_homework h ON h.id=s.homework_id JOIN users u ON u.id=s.user_id
          WHERE h.class_id=? AND s.score IS NULL ORDER BY s.submitted_at LIMIT 10`, [targetId]);
      const pendingExam = await q(
        `SELECT e.title, u.name, s.submitted_at, s.attempt_no FROM integration_exam_submission s
           JOIN integration_exam e ON e.id=s.exam_id JOIN users u ON u.id=s.user_id
          WHERE e.class_id=? AND s.pending_grade=1 ORDER BY s.submitted_at LIMIT 10`, [targetId]);
      lines.push(`### 待批改（${ctxText(c.name, 40)}）`);
      if (!pendingHw.length && !pendingExam.length) {
        lines.push('- 作业与考试均已批改完毕。');
      } else {
        if (pendingHw.length) lines.push(`- 作业待批改：${pendingHw.map((x) => `${ctxText(x.name, 16)}「${ctxText(x.title, 28)}」（${ctxDt(x.submitted_at)} 提交）`).join('；')}`);
        if (pendingExam.length) lines.push(`- 考试主观题待批改：${pendingExam.map((x) => `${ctxText(x.name, 16)}「${ctxText(x.title, 28)}」第 ${Number(x.attempt_no || 1)} 次作答（${ctxDt(x.submitted_at)} 交卷）`).join('；')}`);
      }
      const quizzes = await q(
        `SELECT q.title, q.pass_score, COUNT(s.user_id) AS submitted, AVG(s.score) AS avg_score,
                SUM(CASE WHEN s.score >= q.pass_score THEN 1 ELSE 0 END) AS pass_count
           FROM integration_quiz q LEFT JOIN integration_quiz_submission s ON s.quiz_id=q.id
          WHERE q.class_id=? GROUP BY q.id ORDER BY q.id DESC LIMIT 6`, [targetId]);
      if (quizzes.length) {
        lines.push(`### 随堂测验（${ctxText(c.name, 40)}）`);
        for (const z of quizzes) {
          lines.push(`- 「${ctxText(z.title, 30)}」：${Number(z.submitted || 0)} 人提交，平均 ${z.avg_score == null ? '—' : Math.round(Number(z.avg_score))} 分，及格 ${Number(z.pass_count || 0)} 人（及格线 ${z.pass_score}）`);
        }
      }
    }
  }
  if (!targetId && classes.length > 1) {
    lines.push(`## 汇总`);
    lines.push(`- 所带班级共 ${totalMembers} 人次学员，累计学情预警 ${totalRisks} 人次。`);
  }
  const context = lines.join('\n').slice(0, 7500);
  return { context, label: target ? `班级学情 · ${ctxText(target.name, 20)}` : '全部班级学情', classId: target ? targetId : null, className: target ? target.name : '' };
}

async function buildAssistantContext(user, requestedClassId, opts = {}) {
  return user.role === 'teacher'
    ? buildTeacherAssistantContext(user, requestedClassId)
    : buildStudentAssistantContext(user, requestedClassId, opts);
}

const mapAiConversation = (row) => ({
  id: row.id,
  title: row.title,
  classId: row.class_id == null ? null : Number(row.class_id),
  className: row.class_name || '',
  messageCount: Number(row.message_count || 0),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});
async function getOwnedAiConversation(id, user) {
  const cid = Number(id);
  if (!Number.isFinite(cid)) return null;
  return q1(
    'SELECT * FROM integration_ai_conversation WHERE id=? AND user_role=? AND user_id=?',
    [cid, user.role, user.uid]);
}
async function getAiConversationOut(id, user) {
  return q1(
    `SELECT c.*, cl.name AS class_name,
            (SELECT COUNT(*) FROM integration_ai_message m WHERE m.conversation_id=c.id) AS message_count
       FROM integration_ai_conversation c LEFT JOIN integration_class cl ON cl.id=c.class_id
      WHERE c.id=? AND c.user_role=? AND c.user_id=?`, [Number(id), user.role, user.uid]);
}

app.get('/api/assistant/status', auth(), async (req, res) => {
  const st = await getAiEngineStatus(true);
  res.json({ assistant: { name: ASSISTANT_NAME, engine: 'StudyFlow', ...st } });
});

// ---- v0.11.0 AI 学习导师：教师按班级配置、学员按知识图谱与掌握情况逐步带学 ----
function tutorConfigOut(config, extra = {}) {
  const course = getCourse(config.courseId);
  return {
    ...config,
    courseTitle: course ? course.title : '',
    guidanceLabel: (GUIDANCE_MODES[config.guidanceMode] || GUIDANCE_MODES.socratic).label,
    ...extra,
  };
}

app.get('/api/assistant/tutor', auth(), async (req, res) => {
  const user = req.user;
  const focusNode = typeof req.query.node === 'string' ? req.query.node.slice(0, 32) : null;
  if (user.role === 'teacher') {
    const cid = Number(req.query.classId || 0);
    if (!cid) return res.status(400).json({ error: '请先选择一个班级' });
    const own = await classOwnedBy(cid, user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const config = await loadClassTutorConfig(cid);
    const course = getCourse(config.courseId);
    res.json({
      role: 'teacher',
      class: { id: own.cls.id, name: own.cls.name },
      config: tutorConfigOut(config),
      course: { id: course.id, title: course.title },
      snapshot: null,
      starters: buildStarterQuestions(null, config, null),
      updatedAt: null,
    });
    return;
  }
  const scope = await resolveStudentTutorScope(user, req.query.classId || null);
  const focus = resolveFocus(scope.snapshot, focusNode);
  let memory = null;
  try { memory = await buildLearnerMemoryForStudent(user, req.query.classId || null); } catch (e) { console.warn('[hub] tutor memory load failed:', e.message); }
  res.json({
    role: 'student',
    class: scope.cls ? { id: scope.cls.id, name: scope.cls.name } : null,
    config: tutorConfigOut(scope.config),
    course: { id: scope.course.id, title: scope.course.title },
    snapshot: scope.snapshot,
    memory,
    starters: buildStarterQuestions(scope.snapshot, scope.config, focus),
    updatedAt: scope.progressUpdatedAt || null,
  });
});

// v0.22.0 学员长期学习记忆（可审计 L1/L2/L3 + 下一步动作）；学员看自己，教师可按已授权班级查看学员
app.get('/api/assistant/memory', auth(), async (req, res) => {
  const refresh = req.query.refresh === '1';
  if (req.user.role === 'teacher') {
    const cid = Number(req.query.classId || 0);
    const sid = Number(req.query.studentUid || 0);
    if (!cid || !sid) return res.status(400).json({ error: '请指定班级和学员' });
    const own = await classOwnedBy(cid, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [cid, sid]);
    if (!member) return res.status(404).json({ error: '该学员不在这个班级中' });
    const stu = await q1('SELECT id, name FROM users WHERE id=?', [sid]);
    if (!stu) return res.status(404).json({ error: '学员不存在' });
    const memory = await buildLearnerMemoryForStudent({ uid: stu.id, name: stu.name, role: 'student' }, cid, { force: refresh });
    res.json({ memory });
    return;
  }
  const memory = await buildLearnerMemoryForStudent(req.user, req.query.classId || null, { force: refresh });
  res.json({ memory });
});

// v0.23.0 知识追踪（BKT-Lite）与掌握路径 API
app.get('/api/student/knowledge-tracing', auth('student'), async (req, res) => {
  const samples = await collectKpSamples({ studentUid: req.user.uid });
  const allKps = (() => {
    try {
      const c = getCourse(DEFAULT_COURSE_ID);
      const snap = computeTutorSnapshot(c, null);
      return snap ? snap.nodes.map((n) => n.name) : [];
    } catch { return []; }
  })();
  res.json({ tracing: composeKnowledgeTracing({ samples, allKps, now: new Date() }) });
});

app.get('/api/student/mastery-path', auth('student'), async (req, res) => {
  const scope = await resolveStudentTutorScope(req.user, req.query.classId || null);
  const [wrongBook, samples] = await Promise.all([
    buildStudentWrongBook(req.user.uid),
    collectKpSamples({ studentUid: req.user.uid }),
  ]);
  const kpRows = summarizeKpSamples(samples);
  const allKps = scope.snapshot && Array.isArray(scope.snapshot.nodes) ? scope.snapshot.nodes.map((n) => n.name) : [];
  const tracing = composeKnowledgeTracing({ samples, allKps, now: new Date() });
  const lastAttemptAtByName = {};
  for (const smp of samples) {
    if (!smp || !smp.name || !smp.ts) continue;
    if (Number(smp.ts) > (lastAttemptAtByName[smp.name] || 0)) lastAttemptAtByName[smp.name] = Number(smp.ts);
  }
  const masteryPath = composeMasteryPath({ snapshot: scope.snapshot, knowledgePoints: kpRows, tracing, lastAttemptAtByName, now: new Date() });
  res.json({ masteryPath, tracing, wrongBook: { pending: wrongBook.summary?.pending || 0 } });
});

// v0.27.0 今日学习计划与间隔复习队列（基于掌握路径 + 待攻克错题，真实数据可解释）
async function buildStudyPlanForStudent(user, requestedClassId, now = new Date()) {
  const scope = await resolveStudentTutorScope(user, requestedClassId || null);
  const [wrongBook, samples] = await Promise.all([
    buildStudentWrongBook(user.uid),
    collectKpSamples({ studentUid: user.uid }),
  ]);
  const kpRows = summarizeKpSamples(samples);
  const allKps = scope.snapshot && Array.isArray(scope.snapshot.nodes) ? scope.snapshot.nodes.map((n) => n.name) : [];
  const tracing = composeKnowledgeTracing({ samples, allKps, now });
  const lastAttemptAtByName = {};
  for (const smp of samples) {
    if (!smp || !smp.name || !smp.ts) continue;
    if (Number(smp.ts) > (lastAttemptAtByName[smp.name] || 0)) lastAttemptAtByName[smp.name] = Number(smp.ts);
  }
  const masteryPath = composeMasteryPath({ snapshot: scope.snapshot, knowledgePoints: kpRows, tracing, lastAttemptAtByName, now });
  const courseId = masteryPath.courseId || DEFAULT_COURSE_ID;
  const items = [];
  const nodeById = new Map((masteryPath.items || []).map((it) => [it.id, it]));
  for (const r of (masteryPath.reviews || []).filter((x) => x.due).slice(0, 4)) {
    const node = nodeById.get(r.id);
    const lesson = node ? Number(node.lesson) || 0 : 0;
    items.push({
      key: `review:${r.id}`, kind: 'review', title: `复习「${r.name}」`,
      desc: `到期复习 · 当前掌握度 ${r.mastery}% · 做完第 ${lesson + 1} 课自测巩固`,
      href: `#/learn/${courseId}/${lesson}?sec=quiz`,
      badge: '到期复习',
    });
  }
  if (masteryPath.next) {
    const nx = masteryPath.next;
    items.push({
      key: `learn:${nx.id}`, kind: 'learn', title: `学习「${nx.name}」`,
      desc: `第 ${Number(nx.lesson) + 1} 课「${nx.lessonTitle || ''}」 · ${nx.state === 'learning' ? '先完成课时自测' : '按先修顺序开始'}`,
      href: nx.href || `#/learn/${courseId}/${Number(nx.lesson) || 0}`, badge: '下一步',
    });
  }
  const pending = Number(wrongBook.summary?.pending || 0);
  if (pending > 0) {
    items.push({
      key: 'wrong:practice', kind: 'wrong', title: `重练 ${pending} 道待攻克错题`,
      desc: '错题本里仍有待攻克内容，组一套重练卷集中处理',
      href: '#/student/wrong-book?status=pending', badge: '错题重练',
    });
  }
  if (!items.length) {
    items.push({ key: 'learn:start', kind: 'learn', title: '从深度学习第 1 课开始', desc: '还没有学习记录，先读一节并完成自测', href: '#/learn/deep-learning/0', badge: '开始学习' });
  }
  const dayKey = dayjs(now).utcOffset(8).format('YYYY-MM-DD');
  const checks = await q('SELECT item_key FROM integration_study_plan_check WHERE user_id=? AND day_key=?', [user.uid, dayKey]);
  const doneSet = new Set(checks.map((x) => String(x.item_key)));
  const outItems = items.map((it) => ({ ...it, done: doneSet.has(it.key) }));
  return {
    date: dayKey,
    generatedAt: now.toISOString(),
    items: outItems,
    summary: {
      total: outItems.length,
      done: outItems.filter((x) => x.done).length,
      dueReviews: outItems.filter((x) => x.kind === 'review').length,
      pendingWrong: pending,
      nextName: masteryPath.next ? masteryPath.next.name : '',
    },
  };
}

app.get('/api/student/study-plan', auth('student'), async (req, res) => {
  const cid = Number(req.query.classId || 0) || null;
  res.json(await buildStudyPlanForStudent(req.user, cid));
});

app.post('/api/student/study-plan/check', auth('student'), async (req, res) => {
  const key = String(req.body?.key || '').trim();
  if (!/^[A-Za-z0-9_:-]{3,120}$/.test(key)) return res.status(400).json({ error: '计划项标识不正确' });
  const done = req.body?.done !== false;
  const cid = Number(req.body?.classId || 0) || null;
  const plan = await buildStudyPlanForStudent(req.user, cid);
  if (!plan.items.some((x) => x.key === key)) return res.status(404).json({ error: '该计划项今天不存在或已过期' });
  if (done) {
    await q('INSERT INTO integration_study_plan_check (user_id, item_key, day_key) VALUES (?,?,?) ON DUPLICATE KEY UPDATE done_at=NOW()', [req.user.uid, key, plan.date]);
  } else {
    await q('DELETE FROM integration_study_plan_check WHERE user_id=? AND item_key=? AND day_key=?', [req.user.uid, key, plan.date]);
  }
  res.json({ ok: true, plan: await buildStudyPlanForStudent(req.user, cid) });
});

// v1.1.0 Web Push 定时提醒：待交作业、考试开始 / 截止、间隔复习到期（每 10 分钟巡检，去重表防重复推送）
let pushSchedulerRunning = false;
async function runPushScheduler(now = new Date()) {
  if (pushSchedulerRunning) return { skipped: 'running' };
  pushSchedulerRunning = true;
  const out = { reviewSent: 0, homeworkSent: 0, examSent: 0, errors: 0 };
  try {
    const subs = await q("SELECT DISTINCT user_id FROM integration_push_subscription WHERE role='student'");
    const dayKey = dayjs(now).utcOffset(8).format('YYYY-MM-DD');
    for (const row of subs) {
      const uid = Number(row.user_id);
      try {
        const user = await q1('SELECT id AS uid, name, email FROM users WHERE id=?', [uid]);
        if (!user) continue;
        const pref = await q1("SELECT * FROM integration_notification_pref WHERE user_id=? AND role='student'", [uid]);
        if (pref && Number(pref.push_enabled) === 0) continue;
        if (inQuietHours(pref, now)) continue;
        // 1) 今日学习计划到期复习
        const plan = await buildStudyPlanForStudent({ ...user, uid }, null, now);
        if (Number(plan.summary && plan.summary.dueReviews || 0) > 0) {
          const key = `review:${uid}:${dayKey}`;
          if (await claimDedupe(q, key)) {
            const r = await sendPushToUsers([uid], { title: '间隔复习到期', body: `今天有 ${plan.summary.dueReviews} 个知识点到期复习，点开学习计划开始巩固。`, url: '#/review', tag: key }, { q });
            out.reviewSent += r.sent;
          }
        }
        // 2) 24 小时内截止的作业 / 考试（且未提交）
        const hws = await q(
          `SELECT h.id, h.title, h.deadline FROM integration_homework h
             JOIN integration_class_member m ON m.class_id=h.class_id AND m.user_id=?
            WHERE h.status='open' AND h.deadline IS NOT NULL AND h.deadline > NOW() AND h.deadline <= DATE_ADD(NOW(), INTERVAL 24 HOUR)
              AND NOT EXISTS (SELECT 1 FROM integration_homework_submission s WHERE s.homework_id=h.id AND s.user_id=?)`, [uid, uid]).catch(() => []);
        for (const h of hws) {
          const key = `hw-due:${h.id}:${uid}:${dayKey}`;
          if (!(await claimDedupe(q, key))) continue;
          const r = await sendPushToUsers([uid], { title: `作业即将截止 · ${h.title}`, body: `截止时间：${h.deadline}，还没提交的话尽快完成。`, url: `#/student/homework/${h.id}`, tag: key, urgency: 'high' }, { q });
          out.homeworkSent += r.sent;
        }
        const exams = await q(
          `SELECT e.id, e.title, e.start_at, e.end_at FROM integration_exam e
             JOIN integration_class_member m ON m.class_id=e.class_id AND m.user_id=?
            WHERE e.status='published' AND (
              (e.start_at IS NOT NULL AND e.start_at > NOW() AND e.start_at <= DATE_ADD(NOW(), INTERVAL 12 HOUR))
              OR (e.end_at IS NOT NULL AND e.end_at > NOW() AND e.end_at <= DATE_ADD(NOW(), INTERVAL 24 HOUR))
            ) AND NOT EXISTS (SELECT 1 FROM integration_exam_submission s WHERE s.exam_id=e.id AND s.user_id=?)`, [uid, uid]).catch(() => []);
        for (const e of exams) {
          const key = `exam-due:${e.id}:${uid}:${dayKey}`;
          if (!(await claimDedupe(q, key))) continue;
          const body = e.end_at && new Date(e.end_at).getTime() - now.getTime() <= 24 * 3600 * 1000 && new Date(e.end_at).getTime() > now.getTime()
            ? `截止时间：${e.end_at}，请及时参加考试。`
            : `开考时间：${e.start_at || '待定'}，可提前做好准备。`;
          const r = await sendPushToUsers([uid], { title: `考试提醒 · ${e.title}`, body, url: `#/student/exam/${e.id}`, tag: key, urgency: 'high' }, { q });
          out.examSent += r.sent;
        }
      } catch (e) { out.errors += 1; }
    }
    const totalSent = out.reviewSent + out.homeworkSent + out.examSent;
    if (totalSent > 0) {
      try {
        const wx = await sendWeChatWork({ title: '学习不通 · 定时学习提醒', body: `本轮已推送：复习 ${out.reviewSent} 条、作业截止 ${out.homeworkSent} 条、考试提醒 ${out.examSent} 条。`, url: 'https://study.badhope.top/' });
        if (!wx.skipped) out.wechat = wx.ok ? 'sent' : 'failed';
      } catch { out.wechat = 'failed'; }
    }
    return out;
  } finally { pushSchedulerRunning = false; }
}

// ================= v0.28.0 AI 导师 2.0 =================
// C1：错题本某题的苏格拉底式分步提示（级别 1 概念提示 → 2 思路 → 3 完整解析）
app.post('/api/student/wrong-book/:id/explain', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const id = String(req.params.id || '').trim().toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(id)) return res.status(400).json({ error: '错题编号不正确' });
  const level = Math.min(3, Math.max(1, Number(req.body?.level) || 1));
  const cid = Number(req.body?.classId || 0) || null;
  try {
    const wb = await buildStudentWrongBook(uid);
    const item = wb.items.find((it) => it.id === id);
    if (!item) return res.status(404).json({ error: '错题不存在或已移除' });
    const questionBlock = [
      '## 当前要讲解的错题（仅用于本轮讲解，不要透露无关内容）',
      `- 题型：${wrongTypeLabel(item.type)}`,
      `- 知识点：${item.knowledgePoint || '未分类'}`,
      `- 题干：${item.stem}`,
      WRONGBOOK_TEXT_TYPES.has(item.type) ? `- 参考/正确答案：${item.answerText || '暂无'}` : `- 选项：${(item.options || []).map((o, i) => `${String.fromCharCode(65 + i)}. ${o}`).join('；')}`,
      WRONGBOOK_TEXT_TYPES.has(item.type) ? `- 学生上次作答：${item.myAnswerText || '未作答'}` : `- 正确答案：${(item.correctIndexes || []).map((i) => String.fromCharCode(65 + i)).join('、') || '暂无'}；学生上次选择：${(item.myIndexes || []).map((i) => String.fromCharCode(65 + i)).join('、') || '未作答'}`,
      item.analysis ? `- 原解析：${item.analysis}` : '- 原解析：暂无',
    ].join('\n');
    const levelRule = level === 1
      ? '级别 1（概念提示）：只指出本题考的核心概念和容易混淆的点，最多 2 个短问题引导学生自己想；**绝对不要给出正确选项、最终答案或完整解题步骤**。'
      : level === 2
        ? '级别 2（思路提示）：给出解题思路与关键步骤，一次只列 2–3 步；**仍然不要直接说出最终答案或正确选项**，结尾用问题引导学生自己得出答案。'
        : '级别 3（完整解析）：给出完整解题过程、正确答案与为什么其他选项/常见错因不对，并指出学生上次错在哪一步；最后给一道同知识点的自测小提示。';
    const tutor = await buildStudentTutorBlock(req.user, cid, { query: `${item.knowledgePoint || ''} ${item.stem}` });
    const platformContext = `${tutor.block}\n\n${questionBlock}\n\n## 本轮回答要求\n- ${levelRule}\n- 结合平台的学习记忆与课程原文（若提供引用）；没有依据不要编造。\n- 回答用中文、分短段或编号列表，适合手机阅读。`;
    const reply = await collectAiReply({ message: `请按级别 ${level} 讲解这道错题。`, platformContext });
    res.json({ ok: true, level, text: reply.text, model: reply.model || '', references: tutor.references || [] });
  } catch (e) {
    res.status(503).json({ error: String(e && e.message || e).slice(0, 200) || 'AI 暂时不可用' });
  }
});

// C2：学员端针对性练习（班级题库优先 → 内置课程自测 → AI 生成草案兜底）
function targetedPracticeView(row, { withAnswers = false } = {}) {
  if (!row) return null;
  const questions = typeof row.questions_json === 'string' ? safeJson(row.questions_json) : row.questions_json;
  const answers = typeof row.answers_json === 'string' ? safeJson(row.answers_json) : row.answers_json;
  const base = { id: Number(row.id), knowledgePoint: row.knowledge_point || '', title: row.title || '', source: row.source || '', status: row.status, score: row.score == null ? null : Number(row.score), correctCount: row.correct_count == null ? null : Number(row.correct_count), submittedAt: row.submitted_at || null, createdAt: row.created_at || null, questionCount: Array.isArray(questions) ? questions.length : 0 };
  if (row.status !== 'submitted' || !withAnswers) {
    return { ...base, questions: (questions || []).map((qq, i) => ({ no: i + 1, type: qq.type, stem: qq.stem, options: qq.options || [], knowledgePoint: qq.knowledgePoint || row.knowledge_point || '' })) };
  }
  return { ...base, questions: (questions || []).map((qq, i) => ({ no: i + 1, type: qq.type, stem: qq.stem, options: qq.options || [], knowledgePoint: qq.knowledgePoint || row.knowledge_point || '', answer: qq.answer, analysis: qq.analysis || '', submittedAnswer: Array.isArray(answers) ? answers[i] : undefined, correct: targetedPracticeCorrect(qq, Array.isArray(answers) ? answers[i] : undefined) })) };
}

app.post('/api/student/practice/generate', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const want = Math.min(8, Math.max(3, Number(req.body?.count) || 5));
  const cid = Number(req.body?.classId || 0) || null;
  try {
    const [wb, samples] = await Promise.all([buildStudentWrongBook(uid), collectKpSamples({ studentUid: uid })]);
    const kpRows = summarizeKpSamples(samples);
    const weak = kpRows.filter((k) => k.name !== WRONG_BOOK_UNCLASSIFIED && (k.pending > 0 || k.accuracy < 80)).sort((a, b) => (b.pending > 0 ? 1 : 0) - (a.pending > 0 ? 1 : 0) || a.accuracy - b.accuracy);
    const reqKp = String(req.body?.knowledgePoint || '').trim().slice(0, 40);
    const targetKp = reqKp || (wb.summary.knowledgePoints || []).find((k) => k.name !== WRONG_BOOK_UNCLASSIFIED && k.pending > 0)?.name || weak[0]?.name || '神经元与感知机';
    const picked = [];
    const seen = new Set();
    const addQ = (q, source) => {
      const nq = normalizeTargetedQuestion(q, targetKp);
      if (!nq) return false;
      const key = `${nq.type}:${nq.stem}`;
      if (seen.has(key)) return false;
      seen.add(key); picked.push({ ...nq, source }); return true;
    };
    // 1) 班级题库（本班 / 全部班级）
    const bankRows = await q(
      `SELECT qb.* FROM integration_question qb JOIN integration_class_member m ON m.class_id=qb.class_id AND m.user_id=?
        ${cid ? 'AND qb.class_id=?' : ''} ORDER BY qb.id DESC`, cid ? [uid, cid] : [uid]);
    const bank = bankRows.map(mapQuestionBankRow).filter((it) => WRONGBOOK_TYPES.has(it.type));
    const near = bank.filter((it) => (it.knowledgePoint || '') === targetKp);
    const rest = bank.filter((it) => (it.knowledgePoint || '') !== targetKp);
    for (const it of shuffleCopy(near)) { if (picked.length >= want) break; addQ(it, 'bank'); }
    for (const it of shuffleCopy(rest)) { if (picked.length >= want) break; addQ(it, 'bank'); }
    // 2) 内置课程自测（确定性兜底）
    if (picked.length < want) {
      const fallback = [];
      for (const c of COURSES) for (const l of (c.lessons || [])) for (const q of (l.quiz || [])) {
        const text = `${l.title} ${q.q} ${q.explain || ''}`;
        const score = text.includes(targetKp) ? 2 : (c.id === 'deep-learning' ? 1 : 0);
        if (score > 0) fallback.push({ q, score, lesson: l.title });
      }
      fallback.sort((a, b) => b.score - a.score);
      for (const f of shuffleCopy(fallback.slice(0, 10))) {
        if (picked.length >= want) break;
        addQ({ type: 'single', stem: `【${f.lesson}】${f.q.q}`, options: f.q.options, answer: f.q.answer, analysis: f.q.explain || '' }, 'builtin');
      }
    }
    // 3) 不足时让 AI 生成草案（校验失败或离线则如实返回已有题）
    let aiNote = '';
    if (picked.length < want) {
      try {
        const need = want - picked.length;
        const prompt = `请为知识点「${targetKp}」生成 ${need} 道中文单项选择题，难度适合刚学完该知识点的学生。只输出 JSON 数组，不要 Markdown 代码块，每项格式：{"type":"single","stem":"题干","options":["A","B","C","D"],"answer":0,"analysis":"解析","knowledgePoint":"${targetKp}"}。答案必须是 0 开始的选项下标；解析要说明为什么选它。`;
        const reply = await collectAiReply({ message: prompt, platformContext: '你是出题助手，只输出合法 JSON 数组。' });
        const drafted = parseAiJsonArray(reply.text);
        for (const d of drafted) { if (picked.length >= want) break; addQ(d, 'ai'); }
        if (drafted.length) aiNote = `其中 ${picked.filter((x) => x.source === 'ai').length} 道由 AI 生成并校验`;
      } catch (e) { aiNote = `AI 生成不可用（${String(e && e.message || e).slice(0, 60)}）`; }
    }
    if (!picked.length) return res.status(400).json({ error: '当前题库与内置自测都不足以生成练习，请稍后再试' });
    const title = `针对性练习 · ${targetKp}`.slice(0, 160);
    const source = picked.every((x) => x.source === 'bank') ? 'bank' : (picked.some((x) => x.source === 'ai') ? 'ai' : 'bank');
    const r = await pool.query(
      "INSERT INTO integration_targeted_practice (user_id, knowledge_point, title, source, questions_json, status) VALUES (?,?,?,?,?,'open')",
      [uid, targetKp, title, source, JSON.stringify(picked)]);
    const row = await q1('SELECT * FROM integration_targeted_practice WHERE id=?', [r[0].insertId]);
    res.json({ ok: true, practice: targetedPracticeView(row), note: aiNote || `围绕「${targetKp}」组了 ${picked.length} 道题` });
  } catch (e) { res.status(500).json({ error: String(e && e.message || e).slice(0, 200) }); }
});

app.get('/api/student/practice/:id', auth('student'), async (req, res) => {
  const row = await q1('SELECT * FROM integration_targeted_practice WHERE id=? AND user_id=?', [Number(req.params.id), req.user.uid]);
  if (!row) return res.status(404).json({ error: '练习不存在' });
  res.json({ practice: targetedPracticeView(row, { withAnswers: row.status === 'submitted' }) });
});

app.post('/api/student/practice/:id/submit', auth('student'), async (req, res) => {
  const uid = req.user.uid;
  const row = await q1('SELECT * FROM integration_targeted_practice WHERE id=? AND user_id=?', [Number(req.params.id), uid]);
  if (!row) return res.status(404).json({ error: '练习不存在' });
  if (row.status === 'submitted') return res.status(409).json({ error: '这套练习已经交卷了' });
  const questions = typeof row.questions_json === 'string' ? safeJson(row.questions_json) : row.questions_json;
  const raw = Array.isArray(req.body?.answers) ? req.body.answers : null;
  if (!raw || raw.length !== questions.length) return res.status(400).json({ error: '请完成全部题目后再交卷' });
  const normalized = [];
  for (let i = 0; i < questions.length; i += 1) {
    const qq = questions[i];
    const arr = Array.isArray(raw[i]) ? raw[i] : [raw[i]];
    const nums = [...new Set(arr.map(Number).filter((n) => Number.isInteger(n)))].sort((a, b) => a - b);
    if (!nums.length) return res.status(400).json({ error: `第 ${i + 1} 题还没有作答` });
    if (nums.some((n) => n < 0 || n >= (qq.options || []).length)) return res.status(400).json({ error: `第 ${i + 1} 题选项不正确` });
    if (qq.type !== 'multiple' && nums.length !== 1) return res.status(400).json({ error: `第 ${i + 1} 题只能选择一个选项` });
    normalized.push(nums);
  }
  let correctCount = 0;
  questions.forEach((qq, i) => { if (targetedPracticeCorrect(qq, normalized[i])) correctCount += 1; });
  const score = Math.round((correctCount / Math.max(1, questions.length)) * 100);
  await pool.query("UPDATE integration_targeted_practice SET answers_json=?, status='submitted', score=?, correct_count=?, submitted_at=NOW(3) WHERE id=? AND user_id=? AND status='open'", [JSON.stringify(normalized), score, correctCount, row.id, uid]);
  await addEvent({ userId: uid, role: 'student', eventType: 'practice_submit', payload: { practiceId: row.id, knowledgePoint: row.knowledge_point, score, correctCount, total: questions.length } });
  const fresh = await q1('SELECT * FROM integration_targeted_practice WHERE id=?', [row.id]);
  res.json({ ok: true, practice: targetedPracticeView(fresh, { withAnswers: true }) });
});

// C4：AI 回答收藏笔记
app.get('/api/assistant/favorites', auth(), async (req, res) => {
  const rows = await q('SELECT id, conversation_id, message_id, title, content, created_at FROM integration_ai_favorite WHERE user_id=? ORDER BY id DESC LIMIT 50', [req.user.uid]);
  res.json({ items: rows.map((r) => ({ id: r.id, conversationId: r.conversation_id, messageId: r.message_id, title: r.title, content: r.content, createdAt: r.created_at })) });
});
app.post('/api/assistant/favorites', auth(), async (req, res) => {
  const content = String(req.body?.content || '').trim().slice(0, 8000);
  if (!content) return res.status(400).json({ error: '收藏内容不能为空' });
  const title = (String(req.body?.title || '').trim() || content.split(/\n/)[0]).slice(0, 160);
  const r = await pool.query('INSERT INTO integration_ai_favorite (user_id, conversation_id, message_id, title, content) VALUES (?,?,?,?,?)', [req.user.uid, req.body?.conversationId || null, req.body?.messageId || null, title, content]);
  res.json({ ok: true, id: Number(r[0].insertId) });
});
app.delete('/api/assistant/favorites/:id', auth(), async (req, res) => {
  await q('DELETE FROM integration_ai_favorite WHERE id=? AND user_id=?', [Number(req.params.id), req.user.uid]);
  res.json({ ok: true });
});

// v0.27.0 导师记忆变化时间线（结构化摘要，不存聊天原文）
app.get('/api/assistant/memory/history', auth(), async (req, res) => {
  const cid = Number(req.query.classId || 0) || 0;
  let uid = req.user.uid;
  if (req.user.role === 'teacher') {
    const sid = Number(req.query.studentUid || 0);
    if (!cid || !sid) return res.status(400).json({ error: '请指定班级和学员' });
    const own = await classOwnedBy(cid, req.user.uid);
    if (!own.ok) return res.status(own.status).json({ error: own.msg });
    const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [cid, sid]);
    if (!member) return res.status(404).json({ error: '该学员不在这个班级中' });
    uid = sid;
  }
  const limit = Math.min(20, Math.max(1, Number(req.query.limit || 10)));
  const rows = await q('SELECT id, class_id, fingerprint, summary_json, created_at FROM integration_memory_snapshot WHERE user_id=? AND class_id=? ORDER BY id DESC LIMIT ?', [uid, cid, limit]);
  const items = rows.map((r) => ({ id: r.id, classId: r.class_id, createdAt: r.created_at, summary: typeof r.summary_json === 'string' ? safeJson(r.summary_json) : r.summary_json }));
  res.json({ items });
});

app.get('/api/teacher/classes/:id/knowledge-tracing', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const sid = Number(req.query.studentUid || 0);
  if (sid) {
    const member = await q1('SELECT 1 AS ok FROM integration_class_member WHERE class_id=? AND user_id=?', [classId, sid]);
    if (!member) return res.status(404).json({ error: '该学员不在这个班级中' });
  }
  const samples = await collectKpSamples(sid ? { classId, studentUid: sid } : { classId });
  let allKps = [];
  try {
    const config = await loadClassTutorConfig(classId);
    const snap = computeTutorSnapshot(getCourse(config.courseId), null);
    allKps = snap ? snap.nodes.map((n) => n.name) : [];
  } catch { allKps = []; }
  res.json({ tracing: composeKnowledgeTracing({ samples, allKps, now: new Date() }), scope: { classId, studentUid: sid || null } });
});

app.get('/api/teacher/classes/:id/ai-config', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const row = await q1('SELECT * FROM integration_ai_teaching_config WHERE class_id=?', [classId]);
  const config = rowToTutorConfig(row);
  res.json({
    class: { id: own.cls.id, name: own.cls.name },
    config: tutorConfigOut(config, { isDefault: !row, updatedAt: row ? row.updated_at : null }),
    courseOptions: courseOptions(),
    guidanceModes: Object.entries(GUIDANCE_MODES).map(([id, v]) => ({ id, ...v })),
    defaults: tutorConfigOut(normalizeTutorConfig({})),
  });
});

app.put('/api/teacher/classes/:id/ai-config', auth('teacher'), async (req, res) => {
  const classId = Number(req.params.id);
  const own = await classOwnedBy(classId, req.user.uid);
  if (!own.ok) return res.status(own.status).json({ error: own.msg });
  const checked = validateTutorConfigInput(req.body || {});
  if (checked.error) return res.status(400).json({ error: checked.error });
  const c = checked.config;
  await q(
    `INSERT INTO integration_ai_teaching_config
       (class_id, enabled, course_id, guidance_mode, persona, custom_prompt, welcome_message, starter_questions_json, updated_by)
     VALUES (?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE
       enabled=VALUES(enabled), course_id=VALUES(course_id), guidance_mode=VALUES(guidance_mode),
       persona=VALUES(persona), custom_prompt=VALUES(custom_prompt), welcome_message=VALUES(welcome_message),
       starter_questions_json=VALUES(starter_questions_json), updated_by=VALUES(updated_by)`,
    [classId, c.enabled ? 1 : 0, c.courseId, c.guidanceMode, c.persona, c.customPrompt, c.welcomeMessage,
      JSON.stringify(c.starterQuestions), req.user.uid]);
  const row = await q1('SELECT * FROM integration_ai_teaching_config WHERE class_id=?', [classId]);
  const saved = rowToTutorConfig(row);
  res.json({
    ok: true,
    class: { id: own.cls.id, name: own.cls.name },
    config: tutorConfigOut(saved, { isDefault: false, updatedAt: row ? row.updated_at : null }),
    courseOptions: courseOptions(),
    guidanceModes: Object.entries(GUIDANCE_MODES).map(([id, v]) => ({ id, ...v })),
  });
});

app.get('/api/assistant/conversations', auth(), async (req, res) => {
  const rows = await q(
    `SELECT c.*, cl.name AS class_name,
            (SELECT COUNT(*) FROM integration_ai_message m WHERE m.conversation_id=c.id) AS message_count
       FROM integration_ai_conversation c LEFT JOIN integration_class cl ON cl.id=c.class_id
      WHERE c.user_role=? AND c.user_id=? ORDER BY c.updated_at DESC, c.id DESC LIMIT 30`,
    [req.user.role, req.user.uid]);
  res.json({ conversations: rows.map(mapAiConversation) });
});

app.post('/api/assistant/conversations', auth(), async (req, res) => {
  const cls = await resolveAssistantClass(req.user, req.body?.classId);
  const title = ctxText(req.body?.title, 120) || '新的对话';
  const r = await q(
    'INSERT INTO integration_ai_conversation (user_id, user_role, title, class_id) VALUES (?,?,?,?)',
    [req.user.uid, req.user.role, title, cls ? cls.id : null]);
  const out = await getAiConversationOut(r.insertId, req.user);
  res.json({ conversation: mapAiConversation(out) });
});

app.get('/api/assistant/conversations/:id', auth(), async (req, res) => {
  const out = await getAiConversationOut(req.params.id, req.user);
  if (!out) return res.status(404).json({ error: '对话不存在或已删除' });
  const messages = await q(
    'SELECT id, role, content, meta, created_at FROM integration_ai_message WHERE conversation_id=? ORDER BY id ASC', [out.id]);
  const actionRows = await q(
    `SELECT a.*, cl.name AS class_name FROM integration_ai_action a
       LEFT JOIN integration_class cl ON cl.id=a.class_id
      WHERE a.conversation_id=? AND a.user_role=? AND a.user_id=? ORDER BY a.id ASC`,
    [out.id, req.user.role, req.user.uid]);
  const actionMap = new Map(actionRows.map((a) => [Number(a.id), mapAiAction(a)]));
  res.json({
    conversation: mapAiConversation(out),
    messages: messages.map((m) => {
      const rawMeta = typeof m.meta === 'string' ? safeJson(m.meta) : m.meta;
      const meta = rawMeta && typeof rawMeta === 'object' ? { ...rawMeta } : rawMeta;
      if (meta && meta.actionId && actionMap.has(Number(meta.actionId))) {
        meta.action = actionMap.get(Number(meta.actionId));
      }
      return { id: m.id, role: m.role, content: m.content, meta, createdAt: m.created_at };
    }),
  });
});

app.patch('/api/assistant/conversations/:id', auth(), async (req, res) => {
  const conv = await getOwnedAiConversation(req.params.id, req.user);
  if (!conv) return res.status(404).json({ error: '对话不存在或已删除' });
  const title = req.body?.title !== undefined ? ctxText(req.body.title, 120) : conv.title;
  if (!title) return res.status(400).json({ error: '对话标题不能为空' });
  let classId = conv.class_id;
  if (Object.prototype.hasOwnProperty.call(req.body || {}, 'classId')) {
    const cls = await resolveAssistantClass(req.user, req.body.classId);
    classId = cls ? cls.id : null;
  }
  await q('UPDATE integration_ai_conversation SET title=?, class_id=?, updated_at=NOW() WHERE id=?', [title, classId, conv.id]);
  const out = await getAiConversationOut(conv.id, req.user);
  res.json({ conversation: mapAiConversation(out) });
});

app.delete('/api/assistant/conversations/:id', auth(), async (req, res) => {
  const conv = await getOwnedAiConversation(req.params.id, req.user);
  if (!conv) return res.status(404).json({ error: '对话不存在或已删除' });
  await q('DELETE FROM integration_ai_action WHERE conversation_id=?', [conv.id]);
  await q('DELETE FROM integration_ai_message WHERE conversation_id=?', [conv.id]);
  await q('DELETE FROM integration_ai_conversation WHERE id=?', [conv.id]);
  res.json({ ok: true });
});

// 教师动作提案：确认执行 / 取消（v0.0.16，必须二次确认）
app.post('/api/assistant/actions/:id/confirm', auth('teacher'), async (req, res) => {
  const uid = req.user.uid;
  const row = await loadAiActionRow(req.params.id);
  if (!row || row.user_role !== 'teacher' || Number(row.user_id) !== Number(uid)) {
    return res.status(404).json({ error: '动作提案不存在或已删除' });
  }
  if (row.status === 'executed') return res.status(409).json({ error: '这个动作已经执行过了，不会重复执行' });
  if (row.status === 'cancelled') return res.status(409).json({ error: '这个动作已经取消，如需执行请重新发起' });
  if (row.status !== 'pending') return res.status(409).json({ error: '这个动作正在处理中或状态已改变，请刷新后再看' });
  const expMs = dbTimeMs(row.expires_at) ?? 0;
  if (expMs && expMs <= Date.now()) {
    await q("UPDATE integration_ai_action SET status='expired' WHERE id=? AND status='pending'", [row.id]);
    return res.status(409).json({ error: '这个方案已过期（24 小时有效），请重新让我生成一份' });
  }
  const lock = await q("UPDATE integration_ai_action SET status='executing' WHERE id=? AND status='pending'", [row.id]);
  if (Number(lock.affectedRows || 0) !== 1) return res.status(409).json({ error: '这个动作正在处理中或状态已改变，请刷新后再看' });
  try {
    const result = await executeTeacherAiAction(row, req.user);
    await q(
      "UPDATE integration_ai_action SET status='executed', result_json=?, executed_at=NOW() WHERE id=?",
      [JSON.stringify(result), row.id]);
    const action = await getAiActionOut(row.id);
    res.json({ ok: true, action });
  } catch (e) {
    await q("UPDATE integration_ai_action SET status='pending' WHERE id=? AND status='executing'", [row.id]).catch(() => {});
    throw e;
  }
});

app.post('/api/assistant/actions/:id/cancel', auth('teacher'), async (req, res) => {
  const row = await loadAiActionRow(req.params.id);
  if (!row || row.user_role !== 'teacher' || Number(row.user_id) !== Number(req.user.uid)) {
    return res.status(404).json({ error: '动作提案不存在或已删除' });
  }
  if (row.status === 'executed') return res.status(409).json({ error: '这个动作已经执行过了，无法取消' });
  if (row.status === 'cancelled') {
    const action = await getAiActionOut(row.id);
    return res.json({ ok: true, action });
  }
  if (row.status !== 'pending') return res.status(409).json({ error: '这个动作正在处理中或状态已改变，请刷新后再看' });
  const r = await q("UPDATE integration_ai_action SET status='cancelled' WHERE id=? AND status='pending'", [row.id]);
  if (Number(r.affectedRows || 0) !== 1) return res.status(409).json({ error: '这个动作状态已改变，请刷新后再看' });
  const action = await getAiActionOut(row.id);
  res.json({ ok: true, action });
});

// 发送消息：SSE 流式代理到 StudyFlow 引擎，并把助手回复落库。
app.post('/api/assistant/conversations/:id/messages', auth(), async (req, res) => {
  const user = req.user;
  const conv = await getOwnedAiConversation(req.params.id, user);
  if (!conv) return res.status(404).json({ error: '对话不存在或已删除' });
  const message = String(req.body?.message || '').trim();
  if (!message) return res.status(400).json({ error: '请输入问题' });
  if (message.length > 4000) return res.status(400).json({ error: '单条提问请控制在 4000 字以内' });
  const aiStartedMs = Date.now();
  const requestedClass = Object.prototype.hasOwnProperty.call(req.body || {}, 'classId') ? req.body.classId : conv.class_id;
  const prior = await q(
    'SELECT role, content FROM integration_ai_message WHERE conversation_id=? ORDER BY id DESC LIMIT 12', [conv.id]);
  const history = prior.reverse()
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => ({ role: m.role, content: m.content }));
  const previousUserQuery = [...history].reverse().find((m) => m.role === 'user')?.content || '';
  const built = await buildAssistantContext(user, requestedClass, {
    focusNode: typeof req.body?.focusNode === 'string' ? req.body.focusNode.slice(0, 32) : null,
    query: message,
    previousQuery: previousUserQuery,
  });
  const references = Array.isArray(built.references) ? [...built.references] : [];
  if (user.role === 'student') {
    try {
      const extRefs = await searchExternal(message);
      for (const er of extRefs) {
        if (references.length >= 6) break;
        if (references.some((r) => r && r.url === er.url)) continue;
        references.push({ ...er, kind: 'external' });
      }
      if (extRefs.length) built.context += `\n\n## 外部百科参考（可能相关，请核实后引用）\n${extRefs.map((x) => `- ${x.title}：${x.snippet}`).join('\n')}`;
    } catch { /* best-effort */ }
  }
  let title = conv.title;
  if (!title || title === '新的对话') {
    const clean = message.replace(/\s+/g, ' ');
    title = clean.slice(0, 26) + (clean.length > 26 ? '…' : '');
  }
  await q('INSERT INTO integration_ai_message (conversation_id, role, content) VALUES (?,?,?)', [conv.id, 'user', message]);
  await q(
    'UPDATE integration_ai_conversation SET title=?, class_id=?, updated_at=NOW() WHERE id=?',
    [title, built.classId, conv.id]);

  const st = await getAiEngineStatus();
  let actionRow = null;
  let contextExtra = '';
  if (user.role === 'teacher' && st.online) {
    try {
      const proposal = await buildTeacherActionProposal(user, conv.id, message, built.classId);
      if (proposal && proposal.action) {
        actionRow = proposal.action;
        // 动作把范围收敛到具体班级后，会话本身也绑定到这个班；返回/刷新时「回答范围」和侧栏都保持一致。
        if (actionRow.classId && Number(actionRow.classId) !== Number(built.classId || 0)) {
          built.classId = Number(actionRow.classId);
          built.className = actionRow.className || built.className || '';
          built.label = built.className ? `班级学情 · ${ctxText(built.className, 20)}` : built.label;
          await q('UPDATE integration_ai_conversation SET class_id=?, updated_at=NOW() WHERE id=?', [built.classId, conv.id]);
        }
        const detailsText = (actionRow.details || [])
          .map((d) => `${d.label}：${String(d.value || '').replace(/\n/g, '；')}`).join('；');
        contextExtra = `\n\n## 可执行动作提案（待教师确认）\n- 提案类型：${actionRow.typeLabel}\n- 方案摘要：${actionRow.summary}\n- 方案明细：${detailsText}\n- 当前状态：待教师确认，尚未执行。平台已生成待确认卡片；只有教师点击卡片上的「确认执行」后才会真正写入数据。请用一两句话说明方案，并提醒教师核对下方卡片后确认，不要声称已经执行。`;
      } else if (proposal && proposal.notice) {
        contextExtra = `\n\n## 动作提案未生成\n- 原因：${proposal.notice}\n- 说明：平台尚未改动任何数据。请向教师说明原因并给出下一步建议，不要声称已经执行，也不要编造成功结果。`;
      }
    } catch (e) {
      console.warn('[hub] build assistant action failed:', e.message);
    }
  }
  const contextWithAction = built.context + contextExtra;
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  const send = (obj) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(obj)}\n\n`); };
  send({ meta: {
    mock: !!st.mock, model: st.model || '', online: !!st.online,
    contextLabel: built.label, className: built.className || '', classId: built.classId,
    conversationTitle: title,
    ...(references.length ? { references } : {}),
    ...(actionRow ? { action: actionRow } : {}),
  } });
  if (!st.online) {
    send({ error: 'AI 引擎暂不可用，请稍后再试' });
    res.write('data: [DONE]\n\n');
    return res.end();
  }

  const ac = new AbortController();
  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
      try { ac.abort(); } catch { /* noop */ }
    }
  });
  let fullText = '';
  let upstreamErr = '';
  let actualModel = '';
  const promptCharsForUsage = message.length + history.reduce((n, h) => n + String(h.content || '').length, 0);
  try {
    const upstream = await fetch(`${AI_ENGINE_URL}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ message, history, platformContext: contextWithAction }),
      signal: ac.signal,
    });
    if (!upstream.ok || !upstream.body) {
      let detail = '';
      try { detail = await upstream.text(); } catch { /* noop */ }
      throw new Error(`AI 引擎返回 ${upstream.status}${detail ? `：${detail.slice(0, 160)}` : ''}`);
    }
    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    // 标准 SSE 流解析交给 eventsource-parser，原样转发字节给浏览器并累计全文 / 模型 / 错误
    const sseParser = createSseParser({
      onEvent(evt) {
        if (!evt || !evt.data || evt.data === '[DONE]') return;
        try {
          const data = JSON.parse(evt.data);
          if (typeof data.model === 'string' && data.model) actualModel = data.model;
          if (typeof data.delta === 'string') fullText += data.delta;
          if (typeof data.error === 'string') upstreamErr = data.error;
        } catch { /* 非 JSON 事件忽略 */ }
      },
    });
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.writableEnded) res.write(value);
      sseParser.feed(decoder.decode(value, { stream: true }));
    }
    sseParser.feed(decoder.decode());
  } catch (e) {
    if (e && e.name !== 'AbortError') {
      upstreamErr = e.message || 'AI 引擎请求失败';
      send({ error: `AI 助手暂时没有回应：${upstreamErr}` });
      if (!res.writableEnded) res.write('data: [DONE]\n\n');
    }
  }
  if (fullText.trim()) {
    try {
      const metaOut = { mock: !!st.mock, model: actualModel || st.model || '', contextLabel: built.label, classId: built.classId, actionId: actionRow ? actionRow.id : undefined, aborted: clientClosed || undefined, error: upstreamErr || undefined };
      if (references.length) metaOut.references = references;
      await q('INSERT INTO integration_ai_message (conversation_id, role, content, meta) VALUES (?,?,?,?)',
        [conv.id, 'assistant', fullText, JSON.stringify(metaOut)]);
      await q('UPDATE integration_ai_conversation SET updated_at=NOW() WHERE id=?', [conv.id]);
      try {
        const estTokens = Math.max(1, Math.ceil((promptCharsForUsage + fullText.length) / 1.5));
        const costPer1k = Number(process.env.AI_COST_PER_1K_USD || 0.0005);
        await q('INSERT INTO integration_ai_usage (user_id, user_role, conversation_id, model, prompt_chars, completion_chars, est_tokens, est_cost_usd, latency_ms) VALUES (?,?,?,?,?,?,?,?,?)',
          [user.uid, user.role, conv.id, actualModel || st.model || '', promptCharsForUsage, fullText.length, estTokens, (estTokens / 1000) * costPer1k, Date.now() - aiStartedMs]);
      } catch (e) { console.warn('[hub] ai usage save failed:', e.message); }
    } catch (e) {
      console.warn('[hub] assistant message save failed:', e.message);
    }
  }
  if (!res.writableEnded) res.end();
});

  return { getAiEngineStatus, collectAiReply, runPushScheduler };
};

module.exports = { registerAiRoutes };
