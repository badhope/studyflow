'use strict';
// v1.4.0 题库纯函数模块：题型常量、校验、规范化与自动判分（不依赖数据库/HTTP）
const { CODE_LANGUAGES, CODE_LIMITS } = require('./code-sandbox');

// ---- v0.0.10 随堂测验 2.0：多题型 / 题库 / 选项乱序 / 多次作答取最高分 ----
const QUIZ_TYPES = new Set(['single', 'multiple', 'judge', 'fill', 'calc']);
const WRONGBOOK_TYPES = new Set(['single', 'multiple', 'judge']);
const WRONGBOOK_TEXT_TYPES = new Set(['fill', 'calc', 'code']);
const WRONGBOOK_ALL_TYPES = new Set(['single', 'multiple', 'judge', 'fill', 'calc', 'code']);
// v0.0.24 正式考试与班级题库新增：填空 / 计算（本地自动判分）、编程（教师人工阅卷）
const QUESTION_TYPES = new Set(['single', 'multiple', 'judge', 'fill', 'calc', 'code']);
const QUESTION_TYPE_LABEL = { single: '单选题', multiple: '多选题', judge: '判断题', fill: '填空题', calc: '计算题', code: '编程题', subjective: '简答题' };
const EXAM_SK_TYPES = new Set(['single', 'multiple', 'judge']);
const EXAM_LOCAL_AUTO_TYPES = new Set(['fill', 'calc']);
const EXAM_MANUAL_TYPES = new Set(['subjective']);
const CALC_DEFAULT_TOLERANCE = 0.01;
// v0.0.30 题库难度：easy / medium / hard（旧题默认 medium）
const DIFFICULTY_VALUES = ['easy', 'medium', 'hard'];
const DIFFICULTY_LABELS = { easy: '简单', medium: '中等', hard: '困难' };
function normalizeDifficulty(raw, fallback = 'medium') {
  if (raw == null || raw === '') return fallback;
  const s = String(raw).trim().toLowerCase();
  const map = {
    easy: 'easy', basic: 'easy', '简单': 'easy',
    medium: 'medium', normal: 'medium', '中等': 'medium',
    hard: 'hard', difficult: 'hard', '困难': 'hard',
  };
  return map[s] || null;
}
// v0.0.28 编程题代码沙箱自动评测：带测试用例的编程题交卷即按组评测，否则仍由教师人工阅卷
const CODE_DEFAULT_LANGUAGE = 'python';
const CODE_DEFAULT_TIME_MS = CODE_LIMITS.timeDefault;
const CODE_DEFAULT_MEMORY_MB = CODE_LIMITS.memoryDefault;

function normalizeTextAnswer(v) {
  return String(v == null ? '' : v).trim().replace(/\s+/g, ' ').toLowerCase();
}
function normalizeAcceptedAnswers(raw) {
  let arr;
  if (Array.isArray(raw)) arr = raw;
  else if (raw == null) arr = [];
  else arr = String(raw).split(/[|｜]/);
  return [...new Set(arr.map((x) => String(x == null ? '' : x).trim()).filter(Boolean))];
}
function validateFillAnswers(raw, label) {
  const acceptedAnswers = normalizeAcceptedAnswers(raw);
  if (!acceptedAnswers.length) return { error: `${label}至少填写 1 个可接受答案` };
  if (acceptedAnswers.length > 5) return { error: `${label}最多填写 5 个可接受答案` };
  if (acceptedAnswers.some((x) => x.length > 120)) return { error: `${label}单个可接受答案最多 120 字` };
  return { acceptedAnswers };
}
function validateCalcSpec(src, label) {
  const rawAns = String(src.answer == null ? '' : src.answer).trim();
  const answer = Number(rawAns);
  if (rawAns === '' || !Number.isFinite(answer)) return { error: `${label}请填写正确的数值答案` };
  const rawTol = src.tolerance == null || src.tolerance === '' ? CALC_DEFAULT_TOLERANCE : Number(src.tolerance);
  if (!Number.isFinite(rawTol) || rawTol < 0 || rawTol > 1000000) return { error: `${label}允许误差需为 0–1000000 的数值` };
  return { answer, tolerance: Math.round(rawTol * 1e6) / 1e6 };
}
function codeReferenceOf(src, maxLen = 2000) {
  return String(src.referenceAnswer || src.answerText || '').trim().slice(0, maxLen);
}

// v0.0.28 编程题：语言 / 测试用例 / 时间与内存限制。带测试用例 => 代码沙箱自动评测；否则教师人工阅卷
function isAutoCodeQuestion(qq) {
  return !!(qq && qq.type === 'code' && Array.isArray(qq.testCases) && qq.testCases.length > 0);
}
function isManualExamQuestion(qq) {
  if (!qq) return false;
  if (EXAM_MANUAL_TYPES.has(qq.type)) return true;
  return qq.type === 'code' && !isAutoCodeQuestion(qq);
}
function codeLanguageLabel(language) {
  return (CODE_LANGUAGES[language] || CODE_LANGUAGES[CODE_DEFAULT_LANGUAGE]).label;
}
function sanitizeCodeConfig(src) {
  const x = src && typeof src === 'object' ? src : {};
  const langRaw = String(x.language || '').trim();
  const language = CODE_LANGUAGES[langRaw] ? langRaw : CODE_DEFAULT_LANGUAGE;
  const rawCases = Array.isArray(x.testCases) ? x.testCases : [];
  const testCases = [];
  for (const item of rawCases.slice(0, CODE_LIMITS.testMax)) {
    if (!item || typeof item !== 'object') continue;
    const input = String(item.input == null ? '' : item.input).replace(/\r\n?/g, '\n').slice(0, CODE_LIMITS.ioMax);
    const expectedOutput = String(item.expectedOutput != null ? item.expectedOutput : (item.output != null ? item.output : '')).replace(/\r\n?/g, '\n').slice(0, CODE_LIMITS.ioMax);
    if (!expectedOutput.trim()) continue;
    testCases.push({ input, expectedOutput });
  }
  const rawTime = Number(x.timeLimitMs);
  const timeLimitMs = Number.isInteger(rawTime) && rawTime >= CODE_LIMITS.timeMin && rawTime <= CODE_LIMITS.timeMax ? rawTime : CODE_DEFAULT_TIME_MS;
  const rawMem = Number(x.memoryLimitMb);
  const memoryLimitMb = Number.isInteger(rawMem) && rawMem >= CODE_LIMITS.memoryMin && rawMem <= CODE_LIMITS.memoryMax ? rawMem : CODE_DEFAULT_MEMORY_MB;
  return { language, referenceAnswer: codeReferenceOf(x, 2000), testCases, timeLimitMs, memoryLimitMb };
}
function validateCodeConfig(src, label = '题目') {
  const x = src && typeof src === 'object' ? src : {};
  const language = String(x.language || CODE_DEFAULT_LANGUAGE).trim();
  if (!CODE_LANGUAGES[language]) return { error: `${label}请选择支持的编程语言（Python 3 / JavaScript / C / C++）` };
  const rawCases = x.testCases == null ? [] : x.testCases;
  if (!Array.isArray(rawCases)) return { error: `${label}测试用例格式不正确` };
  if (rawCases.length > CODE_LIMITS.testMax) return { error: `${label}最多添加 ${CODE_LIMITS.testMax} 组测试用例` };
  const testCases = [];
  let caseNo = 0;
  for (const item of rawCases) {
    const c = item && typeof item === 'object' ? item : {};
    const input = String(c.input == null ? '' : c.input).replace(/\r\n?/g, '\n');
    const expectedOutput = String(c.expectedOutput != null ? c.expectedOutput : (c.output == null ? '' : c.output)).replace(/\r\n?/g, '\n');
    if (!input.trim() && !expectedOutput.trim()) continue;
    caseNo += 1;
    if (input.length > CODE_LIMITS.ioMax) return { error: `${label}第 ${caseNo} 组测试用例输入最多 ${CODE_LIMITS.ioMax} 字` };
    if (expectedOutput.length > CODE_LIMITS.ioMax) return { error: `${label}第 ${caseNo} 组测试用例期望输出最多 ${CODE_LIMITS.ioMax} 字` };
    if (!expectedOutput.trim()) return { error: `${label}第 ${caseNo} 组测试用例缺少期望输出` };
    testCases.push({ input, expectedOutput });
  }
  const rawTime = x.timeLimitMs == null || x.timeLimitMs === '' ? CODE_LIMITS.timeDefault : Number(x.timeLimitMs);
  if (!Number.isInteger(rawTime) || rawTime < CODE_LIMITS.timeMin || rawTime > CODE_LIMITS.timeMax) {
    return { error: `${label}时间限制需为 ${CODE_LIMITS.timeMin}–${CODE_LIMITS.timeMax} 的整数毫秒` };
  }
  const rawMem = x.memoryLimitMb == null || x.memoryLimitMb === '' ? CODE_LIMITS.memoryDefault : Number(x.memoryLimitMb);
  if (!Number.isInteger(rawMem) || rawMem < CODE_LIMITS.memoryMin || rawMem > CODE_LIMITS.memoryMax) {
    return { error: `${label}内存限制需为 ${CODE_LIMITS.memoryMin}–${CODE_LIMITS.memoryMax} 的整数 MB` };
  }
  return {
    config: {
      language,
      referenceAnswer: codeReferenceOf(x, 2000),
      testCases,
      timeLimitMs: rawTime,
      memoryLimitMb: rawMem,
    },
  };
}

function examLocalAutoCorrect(qq, raw) {
  if (qq.type === 'fill') {
    const mine = normalizeTextAnswer(raw);
    if (!mine) return false;
    const accepted = normalizeAcceptedAnswers(qq.acceptedAnswers && qq.acceptedAnswers.length ? qq.acceptedAnswers : qq.answer);
    return accepted.some((a) => normalizeTextAnswer(a) === mine);
  }
  if (qq.type === 'calc') {
    const text = String(raw == null ? '' : raw).trim();
    if (!text || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(text)) return false;
    const mine = Number(text);
    const ansRaw = qq.answer && typeof qq.answer === 'object' ? qq.answer.value : qq.answer;
    const ans = Number(ansRaw);
    const tolRaw = qq.tolerance != null ? qq.tolerance : (qq.answer && typeof qq.answer === 'object' ? qq.answer.tolerance : undefined);
    const tol = Math.max(0, Number(tolRaw == null ? CALC_DEFAULT_TOLERANCE : tolRaw));
    return Number.isFinite(mine) && Number.isFinite(ans) && Math.abs(mine - ans) <= tol + 1e-9;
  }
  return false;
}
function examReferenceText(qq) {
  if (qq.type === 'fill') return (qq.acceptedAnswers && qq.acceptedAnswers.length ? qq.acceptedAnswers : normalizeAcceptedAnswers(qq.answer)).join(' / ');
  if (qq.type === 'calc') {
    const ansObj = qq.answer && typeof qq.answer === 'object' ? qq.answer : null;
    const value = ansObj ? ansObj.value : qq.answer;
    const tol = qq.tolerance != null ? qq.tolerance : (ansObj && ansObj.tolerance != null ? ansObj.tolerance : CALC_DEFAULT_TOLERANCE);
    return `${value == null ? '' : value}（允许误差 ±${tol}）`;
  }
  return qq.referenceAnswer || '';
}

function normalizeStoredQuestion(raw) {
  const q = raw && typeof raw === 'object' ? raw : {};
  const type = QUESTION_TYPES.has(q.type) ? q.type : 'single';
  let options = Array.isArray(q.options) ? q.options.map((o) => String(o == null ? '' : o)) : [];
  let answer = q.answer;
  let acceptedAnswers = [];
  let tolerance = CALC_DEFAULT_TOLERANCE;
  let referenceAnswer = String(q.referenceAnswer || q.answerText || (type === 'code' && typeof answer === 'string' ? answer : ''));
  let codeConfig = null;
  if (type === 'code') {
    const ansObj = answer && typeof answer === 'object' && !Array.isArray(answer) ? answer : {};
    codeConfig = sanitizeCodeConfig({
      ...q,
      ...ansObj,
      referenceAnswer: q.referenceAnswer || q.answerText || ansObj.referenceAnswer || (typeof answer === 'string' ? answer : ''),
    });
    referenceAnswer = codeConfig.referenceAnswer;
  }
  if (type === 'judge') {
    options = ['正确', '错误'];
    const rawAns = Array.isArray(answer) ? answer[0] : answer;
    if (typeof rawAns === 'boolean') answer = rawAns ? 0 : 1;
    else if (['正确', '对', 'true', 't', '是', 'A'].includes(String(rawAns).trim())) answer = 0;
    else if (['错误', '错', 'false', 'f', '否', 'B'].includes(String(rawAns).trim())) answer = 1;
    else {
      const n = Number(rawAns);
      answer = n === 1 ? 1 : 0;
    }
  } else if (type === 'multiple') {
    const arr = Array.isArray(answer) ? answer : (answer == null ? [] : [answer]);
    answer = [...new Set(arr.map(Number).filter((n) => Number.isInteger(n)))].sort((a, b) => a - b);
  } else if (type === 'fill') {
    options = [];
    acceptedAnswers = normalizeAcceptedAnswers(q.acceptedAnswers && q.acceptedAnswers.length ? q.acceptedAnswers : answer);
    answer = acceptedAnswers[0] || '';
  } else if (type === 'calc') {
    options = [];
    const obj = answer && typeof answer === 'object' && !Array.isArray(answer) ? answer : null;
    const n = Number(obj ? obj.value : answer);
    answer = Number.isFinite(n) ? n : 0;
    const rawT = q.tolerance != null ? q.tolerance : (obj ? obj.tolerance : undefined);
    const t = Number(rawT == null ? CALC_DEFAULT_TOLERANCE : rawT);
    tolerance = Number.isFinite(t) && t >= 0 ? t : CALC_DEFAULT_TOLERANCE;
  } else if (type === 'code') {
    options = [];
    answer = null;
  } else {
    answer = Number(answer);
  }
  return {
    ...q, type, stem: String(q.stem || ''), options, answer, acceptedAnswers, tolerance, referenceAnswer,
    ...(codeConfig ? {
      language: codeConfig.language, testCases: codeConfig.testCases,
      timeLimitMs: codeConfig.timeLimitMs, memoryLimitMb: codeConfig.memoryLimitMb,
    } : {}),
    analysis: String(q.analysis || ''),
    knowledgePoint: String(q.knowledgePoint || '').trim().slice(0, 40),
    difficulty: normalizeDifficulty(q.difficulty) || 'medium',
  };
}

function normalizeQuestionItem(it, label = '题目', defaultDifficulty = 'medium') {
  const src = it && typeof it === 'object' ? it : {};
  const type = String(src.type || 'single').trim();
  if (!QUESTION_TYPES.has(type)) return { error: `${label}题型不支持` };
  const stem = String(src.stem || '').trim().slice(0, 300);
  if (!stem) return { error: `${label}缺少题干` };
  const analysis = String(src.analysis || '').trim().slice(0, 500);
  const knowledgePoint = String(src.knowledgePoint || '').trim().slice(0, 40);
  const difficulty = normalizeDifficulty(src.difficulty == null || src.difficulty === '' ? defaultDifficulty : src.difficulty);
  if (!difficulty) return { error: `${label}难度只能为简单 / 中等 / 困难` };
  if (type === 'fill') {
    const v = validateFillAnswers(src.acceptedAnswers && src.acceptedAnswers.length ? src.acceptedAnswers : src.answer, label);
    if (v.error) return v;
    return { question: { type, stem, options: [], answer: v.acceptedAnswers, acceptedAnswers: v.acceptedAnswers, tolerance: CALC_DEFAULT_TOLERANCE, referenceAnswer: v.acceptedAnswers[0], analysis, knowledgePoint, difficulty } };
  }
  if (type === 'calc') {
    const v = validateCalcSpec(src, label);
    if (v.error) return v;
    return { question: { type, stem, options: [], answer: { value: v.answer, tolerance: v.tolerance }, acceptedAnswers: [], tolerance: v.tolerance, referenceAnswer: '', analysis, knowledgePoint, difficulty } };
  }
  if (type === 'code') {
    const v = validateCodeConfig(src, label);
    if (v.error) return v;
    const cfg = v.config;
    return {
      question: {
        type, stem, options: [], answer: cfg, acceptedAnswers: [], tolerance: CALC_DEFAULT_TOLERANCE,
        referenceAnswer: cfg.referenceAnswer, language: cfg.language, testCases: cfg.testCases,
        timeLimitMs: cfg.timeLimitMs, memoryLimitMb: cfg.memoryLimitMb, analysis, knowledgePoint, difficulty,
      },
    };
  }
  if (type === 'judge') {
    let answer;
    const raw = src.answer;
    if (raw == null || raw === '') return { error: `${label}未选择正确答案` };
    if (typeof raw === 'boolean') answer = raw ? 0 : 1;
    else if (['正确', '对', 'true', 'A'].includes(String(raw))) answer = 0;
    else if (['错误', '错', 'false', 'B'].includes(String(raw))) answer = 1;
    else answer = Number(raw);
    if (answer !== 0 && answer !== 1) return { error: `${label}未选择正确答案` };
    return { question: { type, stem, options: ['正确', '错误'], answer, analysis, knowledgePoint, difficulty } };
  }
  const options = Array.isArray(src.options) ? src.options.map((o) => String(o == null ? '' : o).trim().slice(0, 160)) : [];
  while (options.length && !options[options.length - 1]) options.pop();
  if (options.length > 6) return { error: `${label}最多 6 个选项` };
  if (type === 'multiple') {
    if (options.length < 3 || options.some((o) => !o)) return { error: `${label}多选题至少填写 3 个非空选项` };
    const rawAns = (Array.isArray(src.answer) ? src.answer : (src.answer == null ? [] : [src.answer]))
      .filter((v) => v != null && String(v).trim() !== '');
    const answers = [...new Set(rawAns.map(Number).filter((n) => Number.isInteger(n)))].sort((a, b) => a - b);
    if (answers.some((n) => n < 0 || n >= options.length)) return { error: `${label}答案选项不存在` };
    if (answers.length < 2) return { error: `${label}多选题至少选择 2 个正确答案` };
    if (answers.length >= options.length) return { error: `${label}多选题至少保留 1 个错误选项` };
    return { question: { type, stem, options, answer: answers, analysis, knowledgePoint, difficulty } };
  }
  if (options.length < 2 || options.some((o) => !o)) return { error: `${label}至少填写 2 个非空选项` };
  if (src.answer == null || String(src.answer).trim() === '') return { error: `${label}未选择正确答案` };
  const answer = Number(src.answer);
  if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) return { error: `${label}未选择正确答案` };
  return { question: { type: 'single', stem, options, answer, analysis, knowledgePoint, difficulty } };
}

function questionTypeCounts(questions) {
  const out = { single: 0, multiple: 0, judge: 0, fill: 0, calc: 0, code: 0 };
  for (const q of questions || []) out[QUESTION_TYPES.has(q.type) ? q.type : 'single'] += 1;
  return out;
}

function quizTypeBreakdown(counts) {
  const c = counts || {};
  return [['single', '单选'], ['multiple', '多选'], ['judge', '判断'], ['fill', '填空'], ['calc', '计算'], ['code', '编程']]
    .filter(([k]) => c[k]).map(([k, label]) => `${label} ${c[k]}`).join(' / ') || '无题目';
}

module.exports = {
  CODE_DEFAULT_LANGUAGE, CODE_DEFAULT_TIME_MS, CODE_DEFAULT_MEMORY_MB,
  QUIZ_TYPES,
  WRONGBOOK_TYPES,
  WRONGBOOK_TEXT_TYPES,
  WRONGBOOK_ALL_TYPES,
  QUESTION_TYPES,
  QUESTION_TYPE_LABEL,
  EXAM_SK_TYPES,
  EXAM_LOCAL_AUTO_TYPES,
  EXAM_MANUAL_TYPES,
  CALC_DEFAULT_TOLERANCE,
  DIFFICULTY_VALUES,
  DIFFICULTY_LABELS,
  normalizeDifficulty,
  normalizeTextAnswer,
  normalizeAcceptedAnswers,
  validateFillAnswers,
  validateCalcSpec,
  codeReferenceOf,
  isAutoCodeQuestion,
  isManualExamQuestion,
  codeLanguageLabel,
  sanitizeCodeConfig,
  validateCodeConfig,
  examLocalAutoCorrect,
  examReferenceText,
  normalizeStoredQuestion,
  normalizeQuestionItem,
  questionTypeCounts,
  quizTypeBreakdown,
};
