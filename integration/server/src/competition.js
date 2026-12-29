/**
 * v0.24.0 课堂知识竞赛题目与作答选择（单选 / 多选 / 判断）
 * 纯函数：题目快照规范化、选项掩码编解码、判分。数据库与路由在 index.js。
 */

function uniqueSorted(nums) {
  return [...new Set(nums)].sort((a, b) => a - b);
}

/** 规范化竞赛题目：选项 2–8 个；answer 可以是下标数字或下标数组；自动识别多选。 */
function normalizeCompetitionQuestion(q) {
  if (!q || typeof q !== 'object') return null;
  const options = Array.isArray(q.options)
    ? q.options.map((x) => String(x == null ? '' : x).slice(0, 300)).filter(Boolean)
    : [];
  if (options.length < 2 || options.length > 8) return null;
  const raw = Array.isArray(q.answer) ? q.answer : (Array.isArray(q.answers) ? q.answers : [q.answer]);
  const answers = uniqueSorted(raw.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n >= 0 && n < options.length));
  if (!answers.length) return null;
  const multi = answers.length > 1 || q.type === 'multiple' || q.multi === true || q.multiple === true;
  return {
    q: String(q.q || q.stem || q.question || '未命名题目').slice(0, 600),
    options,
    answer: multi ? answers : answers[0],
    answers,
    multi,
    explain: String(q.explain || q.analysis || '').slice(0, 500),
  };
}

/** 把客户端提交的 optionIdx / optionIdxs 规范成去重排序的选项下标数组；不合法返回 error。 */
function normalizeSelection(body, optionCount, multi = false) {
  const raw = body && Array.isArray(body.optionIdxs) ? body.optionIdxs
    : (body && Array.isArray(body.optionIdx) ? body.optionIdx : [body ? body.optionIdx : undefined]);
  const picked = raw.map((x) => Number(x));
  if (!picked.length || picked.some((n) => !Number.isInteger(n) || n < 0 || n >= optionCount)) {
    return { error: '选项不正确', optionIdxs: [] };
  }
  const uniq = uniqueSorted(picked);
  if (!multi && uniq.length > 1) return { error: '这道题是单选，只能选一个选项', optionIdxs: [] };
  return { error: '', optionIdxs: uniq };
}

/** 选项下标数组 → 位掩码整数（1<<0 | 1<<2 = 5），压缩存入已有的 option_idx INT 列。 */
function selectionToMask(optionIdxs) {
  return uniqueSorted(optionIdxs).reduce((mask, i) => mask | (1 << i), 0);
}

/** 位掩码 → 选项下标数组；用于历史作答回显。 */
function maskToSelection(mask) {
  const n = Number(mask) || 0;
  const out = [];
  for (let i = 0; i < 8; i++) if (n & (1 << i)) out.push(i);
  return out;
}

/** 判分：所选项集合与正确答案集合完全一致。 */
function isSelectionCorrect(picked, answers) {
  const a = uniqueSorted((answers || []).map(Number));
  const b = uniqueSorted((picked || []).map(Number));
  return a.length > 0 && a.length === b.length && a.every((v, i) => v === b[i]);
}

module.exports = {
  normalizeCompetitionQuestion, normalizeSelection, selectionToMask, maskToSelection, isSelectionCorrect,
};
