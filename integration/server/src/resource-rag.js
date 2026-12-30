/**
 * v0.28.0 课程资料 RAG：把教师上传的课程资料抽取成文本、切段并用 MiniSearch 检索。
 * 解析优先复用成熟库：pdfjs-dist（Apache-2.0）解析 PDF、mammoth（BSD-2-Clause）解析 DOCX；
 * 纯文本 / Markdown / CSV 直接读取。扫描版 PDF 无文本层时返回可读提示，不编造内容。
 */
const path = require('path');
const MiniSearch = require('minisearch');
const { tokenizeCjk } = require('./course-search');

const MAX_TEXT_CHARS = 200000;
const MAX_CHUNK_CHARS = 900;

function extOf(originalName, mimeType) {
  const ext = path.extname(String(originalName || '')).toLowerCase();
  if (ext) return ext;
  const m = String(mimeType || '').toLowerCase();
  if (m.includes('pdf')) return '.pdf';
  if (m.includes('word') || m.includes('officedocument.wordprocessingml')) return '.docx';
  if (m.includes('markdown')) return '.md';
  if (m.includes('html')) return '.html';
  if (m.includes('csv')) return '.csv';
  if (m.includes('text')) return '.txt';
  return '';
}

function normalizeExtractedText(s) {
  return String(s || '')
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_TEXT_CHARS);
}

async function extractPdfText(buffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, disableFontFace: true, isEvalSupported: false }).promise;
  const pages = [];
  const total = Math.min(doc.numPages, 120);
  for (let p = 1; p <= total; p += 1) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const text = (content.items || []).map((it) => (it && typeof it.str === 'string' ? it.str : '')).join(' ').replace(/\s+/g, ' ').trim();
    if (text) pages.push(text);
  }
  try { await doc.destroy(); } catch { /* ignore */ }
  return pages.join('\n\n');
}

async function extractResourceText(buffer, { originalName = '', mimeType = '' } = {}) {
  const ext = extOf(originalName, mimeType);
  try {
    if (['.txt', '.md', '.markdown', '.csv', '.json', '.log'].includes(ext)) {
      return { ok: true, text: normalizeExtractedText(Buffer.from(buffer).toString('utf8')), engine: 'text' };
    }
    if (['.html', '.htm'].includes(ext)) {
      const raw = Buffer.from(buffer).toString('utf8').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ');
      return { ok: true, text: normalizeExtractedText(raw.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')), engine: 'html' };
    }
    if (ext === '.pdf' || String(mimeType).toLowerCase().includes('pdf')) {
      const text = normalizeExtractedText(await extractPdfText(buffer));
      if (!text) return { ok: false, text: '', engine: 'pdfjs', error: '这份 PDF 没有可抽取的文字层（可能是扫描版图片），暂不能用于检索；可上传文字版或先做 OCR。' };
      return { ok: true, text, engine: 'pdfjs' };
    }
    if (ext === '.docx' || String(mimeType).toLowerCase().includes('wordprocessingml')) {
      const mammoth = require('mammoth');
      const out = await mammoth.extractRawText({ buffer: Buffer.from(buffer) });
      const text = normalizeExtractedText(out && out.value);
      if (!text) return { ok: false, text: '', engine: 'mammoth', error: '没有从 DOCX 中抽取到文字内容。' };
      return { ok: true, text, engine: 'mammoth' };
    }
    return { ok: false, text: '', engine: '', error: '这种资料类型暂不支持自动建立检索索引（支持 PDF / DOCX / TXT / MD / CSV / HTML）。' };
  } catch (e) {
    return { ok: false, text: '', engine: '', error: `解析失败：${String(e && e.message || e).slice(0, 160)}` };
  }
}

function chunkResourceText(text, { maxChars = MAX_CHUNK_CHARS } = {}) {
  const paragraphs = String(text || '').split(/\n{2,}|\n(?=\s*(?:第|课|章|节|\d+[.、]))/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const chunks = [];
  let buf = '';
  const push = () => { if (buf.trim()) chunks.push(buf.trim()); buf = ''; };
  for (const p of paragraphs) {
    if (p.length > maxChars) {
      push();
      for (let i = 0; i < p.length; i += maxChars) chunks.push(p.slice(i, i + maxChars).trim());
    } else if ((buf + '\n' + p).length > maxChars) {
      push(); buf = p;
    } else {
      buf = buf ? `${buf}\n${p}` : p;
    }
    if (chunks.length >= 300) break;
  }
  push();
  return chunks.filter(Boolean).slice(0, 300);
}

/** resources: [{ resourceId, classId, title, originalName, text }] → [{ id, kind:'resource', resourceId, classId, resourceTitle, heading, preview, text }] */
function searchResourceChunks(resources, query, { limit = 2, maxContextChars = 1200 } = {}) {
  const cleanQuery = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!cleanQuery || !Array.isArray(resources) || !resources.length) return { refs: [], block: '', matched: false };
  const chunks = [];
  for (const r of resources) {
    const parts = chunkResourceText(r.text || '');
    parts.forEach((text, idx) => chunks.push({
      id: `r${r.resourceId}-c${idx}`, resourceId: Number(r.resourceId), classId: Number(r.classId),
      resourceTitle: r.title || r.originalName || '课程资料', heading: `资料片段 ${idx + 1}`,
      preview: text.slice(0, 110), text,
    }));
  }
  if (!chunks.length) return { refs: [], block: '', matched: false };
  const idx = new MiniSearch({
    fields: ['resourceTitle', 'text', 'preview'], storeFields: ['id'],
    tokenize: (s) => tokenizeCjk(s),
  });
  idx.addAll(chunks);
  let hits = [];
  try { hits = idx.search(cleanQuery, { prefix: (term) => /^[a-z0-9]/.test(term) && term.length >= 2, fuzzy: false }); } catch { hits = []; }
  const chosen = [];
  const seen = new Set();
  for (const h of hits) {
    if (!h || !h.id || seen.has(h.id)) continue;
    const ch = chunks.find((c) => c.id === h.id);
    if (!ch) continue;
    seen.add(h.id);
    chosen.push(ch);
    if (chosen.length >= limit) break;
  }
  if (!chosen.length) return { refs: [], block: '', matched: false };
  const refs = chosen.map((c) => ({
    id: `res-${c.id}`, kind: 'resource', courseId: '', lesson: 0, lessonTitle: c.resourceTitle,
    resourceId: c.resourceId, classId: c.classId, resourceTitle: c.resourceTitle,
    heading: c.heading, anchor: '', preview: c.preview,
  }));
  const lines = ['## 课程资料检索（来自教师上传的班级资料，按问题相关度返回）'];
  lines.push('下列片段来自教师上传的课程资料；回答时优先据此解释，引用时说明资料标题，不要编造资料中没有的内容。');
  let used = 0;
  chosen.forEach((c, i) => {
    const line = `[${i + 1}] 课程资料《${c.resourceTitle}》· ${c.heading}\n${c.text.slice(0, 420)}`;
    if (used + line.length > maxContextChars) return;
    used += line.length + 2;
    lines.push(line);
  });
  return { refs, block: lines.join('\n'), matched: true };
}

module.exports = { extractResourceText, chunkResourceText, searchResourceChunks, extOf, normalizeExtractedText };