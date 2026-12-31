'use strict';
/** v1.2.0 题库导入导出纯函数：JSON / CSV / Excel 行 / Word 文本 → 标准题目。 */
const TYPE_ALIASES = { single: 'single', '单选': 'single', '单选题': 'single', multiple: 'multiple', '多选': 'multiple', '多选题': 'multiple', judge: 'judge', '判断': 'judge', '判断题': 'judge', fill: 'fill', '填空': 'fill', '填空题': 'fill', calc: 'calc', '计算': 'calc', '计算题': 'calc', code: 'code', '编程': 'code', '编程题': 'code' };
const DIFFS = new Set(['easy', 'medium', 'hard']);
function normType(v) { const k = String(v == null ? '' : v).trim(); return TYPE_ALIASES[k] || TYPE_ALIASES[k.toLowerCase()] || ''; }
function splitOptions(v) {
  if (Array.isArray(v)) return v.map((x) => String(x == null ? '' : x).trim()).filter(Boolean).slice(0, 8);
  return String(v == null ? '' : v).split(/\s*[|｜]\s*|\n|\t/).map((x) => x.trim()).filter(Boolean).slice(0, 8);
}
function rawEmpty(v) { return v == null || String(v).trim() === ''; }
function escapeRegExp(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function parseAnswer(q) {
  const t = q.type;
  if (t === 'multiple') {
    const raw = Array.isArray(q.answer) ? q.answer : String(q.answer == null ? '' : q.answer).split(/[,，\s]+/);
    return [...new Set(raw.map((x) => {
      const s = String(x == null ? '' : x).trim().toUpperCase();
      if (!s) return -1;
      if (/^[A-H]$/.test(s)) return s.charCodeAt(0) - 65;
      const n = Number(s); return Number.isInteger(n) && n >= 0 && n < 8 ? n : -1;
    }).filter((n) => n >= 0))].sort((a, b) => a - b);
  }
  if (t === 'single' || t === 'judge') {
    if (t === 'judge') { const s = String(q.answer == null ? '' : q.answer).trim().toLowerCase(); if (['true', '对', '正确', 't', '1', '是', 'a'].includes(s)) return [0]; if (['false', '错', '错误', 'f', '0', '否', 'b'].includes(s)) return [1]; }
    const s = String(Array.isArray(q.answer) ? q.answer[0] : q.answer == null ? '' : q.answer).trim().toUpperCase();
    if (!s) return [];
    if (/^[A-H]$/.test(s)) return [s.charCodeAt(0) - 65];
    const n = Number(s); return Number.isInteger(n) && n >= 0 && n < 8 ? [n] : [];
  }
  if (t === 'fill') {
    const arr = Array.isArray(q.answer) ? q.answer : String(q.answer == null ? '' : q.answer).split(/\s*[|｜]\s*/);
    return [...new Set(arr.map((x) => String(x).trim()).filter(Boolean))];
  }
  if (t === 'calc') {
    let obj = q.answer && typeof q.answer === 'object' ? q.answer : { value: q.answer, tolerance: q.tolerance };
    // 兼容导出格式「数值|允许误差」：questionsToRows 对计算题输出 value|tolerance
    if (!q.answer || typeof q.answer !== 'object') {
      const raw = String(obj.value == null ? '' : obj.value).trim();
      const m = raw.match(/^([^|｜]+?)\s*[|｜]\s*([^|｜]+)$/);
      if (m) obj = { value: m[1].trim(), tolerance: m[2].trim() };
    }
    const v = Number(obj.value != null ? obj.value : obj.answer); if (rawEmpty(obj.value) || !Number.isFinite(v)) return null;
    const tol = obj.tolerance == null || obj.tolerance === '' ? 0.01 : Number(obj.tolerance);
    return { value: v, tolerance: Number.isFinite(tol) && tol >= 0 ? Math.min(1e6, tol) : 0.01 };
  }
  return String(q.answer == null ? '' : q.answer).trim().slice(0, 2000);
}
function normalizeImportQuestion(raw, idx = 0) {
  const q = raw && typeof raw === 'object' ? raw : {};
  const type = normType(q.type);
  if (!type) return { ok: false, index: idx, error: '题型无法识别' };
  const stem = String(q.stem == null ? q.stemText == null ? '' : q.stemText : q.stem).trim().slice(0, 300);
  if (!stem) return { ok: false, index: idx, error: '缺少题干' };
  let options = [];
  if (type === 'single' || type === 'multiple') {
    options = splitOptions(q.options);
    if (options.length < 2) return { ok: false, index: idx, error: '选择题至少需要 2 个选项（用 | 分隔）' };
  } else if (type === 'judge') options = ['正确', '错误'];
  const answer = parseAnswer({ ...q, type });
  if (type === 'multiple') { if (answer.length < 2 || answer.some((n) => n >= options.length)) return { ok: false, index: idx, error: '多选题至少需要 2 个正确选项且不能越界' }; }
  else if (type === 'single') { if (!answer.length || answer[0] >= options.length) return { ok: false, index: idx, error: '单选题答案需为选项字母' }; }
  else if (type === 'judge') { if (!answer.length) return { ok: false, index: idx, error: '判断题答案需为 对/错' }; }
  else if (type === 'fill') { if (!answer.length) return { ok: false, index: idx, error: '填空题缺少可接受答案' }; }
  else if (type === 'calc') { if (!answer) return { ok: false, index: idx, error: '计算题答案需为数字' }; }
  else if (type === 'code') { if (!answer) return { ok: false, index: idx, error: '编程题缺少参考答案' }; }
  const difficulty = DIFFS.has(String(q.difficulty || '').toLowerCase()) ? String(q.difficulty).toLowerCase() : 'medium';
  return { ok: true, index: idx, question: { type, stem, options, answer, analysis: String(q.analysis || '').trim().slice(0, 500), knowledgePoint: String(q.knowledgePoint || q.knowledge_point || '').trim().slice(0, 40), difficulty } };
}
function parseQuestionText(text) {
  const blocks = String(text || '').split(/\n\s*\n+/).map((x) => x.trim()).filter(Boolean);
  const out = [];
  blocks.forEach((b, i) => {
    const lines = b.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    const first = lines[0] || '';
    const m = first.match(/^(?:\d+[.、)]\s*)?([^:：]+)[:：]\s*([\s\S]*)$/);
    if (!m) { out.push({ ok: false, index: i, error: '首行需为「题型：题干」' }); return; }
    const type = normType(m[1]);
    const bodyText = [m[2].trim(), ...lines.slice(1)].filter(Boolean).join('\n');
    const ansRe = /(?:^|[\s])(?:答案|正确答案)[:：]/;
    const anaRe = /(?:^|[\s])解析[:：]/;
    const am = bodyText.match(ansRe);
    const anm = bodyText.match(anaRe);
    const ansStart = am ? am.index : -1;
    const ansValueStart = am ? am.index + am[0].length : -1;
    const anaStart = anm ? anm.index : -1;
    const anaValueStart = anm ? anm.index + anm[0].length : -1;
    const beforeEnd = Math.min(...[ansStart, anaStart].filter((x) => x >= 0).concat(bodyText.length));
    const before = bodyText.slice(0, beforeEnd).trim();
    let answer = '';
    if (ansStart >= 0) {
      const aEnd = anaStart > ansStart ? anaStart : bodyText.length;
      answer = bodyText.slice(ansValueStart, aEnd).trim();
    }
    const analysis = anaStart >= 0 ? bodyText.slice(anaValueStart).trim() : '';
    // 选项标记必须位于行首/空白之后，选项内容原样截取（不把选项文本当作正则）
    const optRe = /(^|[\s])([A-H])[.、)．]\s*/g;
    const marks = [];
    let om;
    while ((om = optRe.exec(before))) {
      marks.push({ markerStart: om.index + om[1].length, contentStart: om.index + om[0].length });
    }
    const opts = [];
    for (let k = 0; k < marks.length; k++) {
      const end = k + 1 < marks.length ? marks[k + 1].markerStart : before.length;
      const textPart = before.slice(marks[k].contentStart, end).trim().replace(/\s+/g, ' ');
      if (textPart) opts.push(textPart);
    }
    const stem = marks.length ? before.slice(0, marks[0].markerStart).trim() : before;
    out.push(normalizeImportQuestion({ type, stem, options: opts, answer, analysis }, i));
  });
  return out;
}

function questionsToRows(questions) {
  return questions.map((q) => {
    let ans = '';
    if (q.type === 'single' || q.type === 'judge') ans = String.fromCharCode(65 + Number(Array.isArray(q.answer) ? q.answer[0] : q.answer));
    else if (q.type === 'multiple') ans = (Array.isArray(q.answer) ? q.answer : []).map((i) => String.fromCharCode(65 + Number(i))).join(',');
    else if (q.type === 'fill') ans = (Array.isArray(q.answer) ? q.answer : [q.answer]).join('|');
    else if (q.type === 'calc') ans = `${q.answer?.value ?? q.answer}|${q.answer?.tolerance ?? q.tolerance ?? 0.01}`;
    else ans = String(q.answer ?? '');
    return [({ single: '单选', multiple: '多选', judge: '判断', fill: '填空', calc: '计算', code: '编程' })[q.type] || q.type, q.stem, (q.options || []).join(' | '), ans, q.analysis || '', q.knowledgePoint || q.knowledge_point || '', q.difficulty || 'medium'];
  });
}
module.exports = { normalizeImportQuestion, parseQuestionText, questionsToRows, splitOptions, parseAnswer, normType };
