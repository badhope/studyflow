'use strict';
/** v1.2.0 外部百科引用（best-effort，2.5s 超时，不可用自动跳过，不阻塞 AI 回答）。 */
const { convert: htmlToText } = require('html-to-text');
// 使用 html-to-text 处理标签、实体、脚本/样式与空白（替代手写正则去标签）
function stripHtml(s) {
  try {
    return htmlToText(String(s || ''), {
      wordwrap: false,
      selectors: [{ selector: 'a', options: { ignoreHref: true } }, { selector: 'img', format: 'skip' }],
    }).replace(/\s+/g, ' ').trim();
  } catch {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }
}
async function searchExternal(query) {
  const q = String(query || '').trim().slice(0, 80);
  if (!q || q.length < 2) return [];
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    const url = `https://zh.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&format=json&utf8=1&srlimit=2&origin=*`;
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'StudyFlow/1.2 (educational; https://study.badhope.top)' } });
    clearTimeout(timer);
    if (!r.ok) return [];
    const j = await r.json();
    const hits = Array.isArray(j?.query?.search) ? j.query.search.slice(0, 2) : [];
    return hits.map((h) => ({
      title: String(h.title || '').slice(0, 80),
      snippet: stripHtml(h.snippet).slice(0, 180),
      url: `https://zh.wikipedia.org/wiki/${encodeURIComponent(String(h.title || '').replace(/ /g, '_'))}`,
    })).filter((x) => x.title && x.url);
  } catch { return []; }
}
module.exports = { searchExternal, stripHtml };
