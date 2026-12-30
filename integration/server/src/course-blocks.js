/**
 * v0.24.0 教师课程块（参考 LearnHouse 的 block 数据结构，原创实现）
 * 支持：heading / paragraph / bullets / tip / code / quiz 六类块；限制长度与数量，保存前统一规范化。
 * 纯函数模块，便于单测；数据库与版本快照在 index.js 中处理。
 */

const BLOCK_TYPES = ['heading', 'paragraph', 'bullets', 'tip', 'code', 'quiz', 'image', 'link'];
const MAX_BLOCKS = 30;

function cleanText(v, max) {
  return String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/\u0000/g, '').trim().slice(0, max);
}

function safeUrl(v) {
  const url = cleanText(v, 600);
  if (!url) return '';
  if (/^https?:\/\//i.test(url) || /^\/(?!\/)[^\s]*$/.test(url)) return url;
  return '';
}

function normalizeCourseBlock(raw, idx = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const type = BLOCK_TYPES.includes(raw.type) ? raw.type : 'paragraph';
  if (type === 'heading') {
    const text = cleanText(raw.text, 120);
    return text ? { type, text, id: cleanText(raw.id, 32) || `b${idx + 1}` } : null;
  }
  if (type === 'paragraph') {
    const text = cleanText(raw.text, 1200);
    return text ? { type, text, id: cleanText(raw.id, 32) || `b${idx + 1}` } : null;
  }
  if (type === 'tip') {
    const text = cleanText(raw.text, 500);
    return text ? { type, text, id: cleanText(raw.id, 32) || `b${idx + 1}` } : null;
  }
  if (type === 'bullets') {
    let items = raw.items;
    if (typeof items === 'string') items = items.split(/\r?\n/);
    if (!Array.isArray(items)) items = [];
    const cleaned = items.map((x) => cleanText(x, 200)).filter(Boolean).slice(0, 10);
    return cleaned.length ? { type, items: cleaned, id: cleanText(raw.id, 32) || `b${idx + 1}` } : null;
  }
  if (type === 'code') {
    const code = cleanText(raw.code, 5000);
    if (!code) return null;
    const lang = ['python', 'javascript', 'c', 'cpp', 'bash'].includes(raw.lang) ? raw.lang : 'python';
    return { type, code, lang, label: cleanText(raw.label, 80) || '示例代码', id: cleanText(raw.id, 32) || `b${idx + 1}` };
  }
  if (type === 'image') {
    const url = safeUrl(raw.url);
    if (!url) return null;
    return { type, url, alt: cleanText(raw.alt, 120) || '课程补充图片', caption: cleanText(raw.caption, 200), id: cleanText(raw.id, 32) || `b${idx + 1}` };
  }
  if (type === 'link') {
    const url = safeUrl(raw.url);
    if (!url) return null;
    return { type, url, label: cleanText(raw.label, 120) || '课程资料链接', desc: cleanText(raw.desc, 300), id: cleanText(raw.id, 32) || `b${idx + 1}` };
  }
  if (type === 'quiz') {
    const question = cleanText(raw.question != null ? raw.question : raw.text, 400);
    let options = raw.options;
    if (typeof options === 'string') options = options.split(/\r?\n/);
    if (!Array.isArray(options)) options = [];
    options = options.map((x) => cleanText(x, 160)).filter(Boolean).slice(0, 6);
    if (!question || options.length < 2) return null;
    const ans = Number(raw.answer);
    const answer = Number.isInteger(ans) && ans >= 0 && ans < options.length ? ans : 0;
    const explain = cleanText(raw.explain, 500);
    return { type, question, options, answer, explain, id: cleanText(raw.id, 32) || `b${idx + 1}` };
  }
  return null;
}

function normalizeCourseBlocks(raw) {
  if (!Array.isArray(raw)) return { error: '课程块必须是数组', blocks: [] };
  if (raw.length > MAX_BLOCKS) return { error: `课程块最多 ${MAX_BLOCKS} 个`, blocks: [] };
  const blocks = [];
  for (let i = 0; i < raw.length; i++) {
    const b = normalizeCourseBlock(raw[i], i);
    if (b) blocks.push(b);
  }
  return { error: '', blocks };
}

module.exports = { BLOCK_TYPES, MAX_BLOCKS, normalizeCourseBlock, normalizeCourseBlocks };
