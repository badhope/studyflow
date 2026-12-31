/* 学习不通 · 前端通用工具（无构建 ES Module）：转义/选择器/北京时间格式化/时长与问候语 */
import escapeHtml from './vendor/escape-html.esm.js';
export const SH_UTC_OFFSET_MIN = 480;

export const esc = (s) => escapeHtml(s == null ? '' : s);
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
export const pad = (n) => String(n).padStart(2, '0');

  // 数据库时间统一按北京时间（+08:00）解析与展示，交给 dayjs；兼容带时区字符串与 Date 兜底
export const parseDate = (s) => {
    if (!s) return null;
    const str = String(s).trim();
    if (!str) return null;
    const hasZone = /(?:[zZ]|[+-]\d\d:?\d\d)$/.test(str);
    let iso = str.includes('T') ? str : str.replace(' ', 'T');
    if (!hasZone && /^\d{4}-\d{2}-\d{2}$/.test(iso)) iso += 'T00:00:00';
    const input = hasZone ? iso : `${iso}+08:00`;
    if (window.dayjs) {
      const d = window.dayjs(input);
      return d.isValid() ? d : null;
    }
    const d = new Date(input);
    return Number.isFinite(d.getTime()) ? d : null;
  };
export const fmtClock = (s) => {
    const d = parseDate(s);
    if (!d) return '';
    return typeof d.format === 'function' ? d.utcOffset(SH_UTC_OFFSET_MIN).format('HH:mm') : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
export const fmtDateTime = (s) => {
    const d = parseDate(s);
    if (!d) return '';
    return typeof d.format === 'function' ? d.utcOffset(SH_UTC_OFFSET_MIN).format('M月D日 HH:mm') : `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
export const fmtDur = (sec) => {
    sec = Number(sec || 0);
    if (sec < 60) return `${sec} 秒`;
    if (sec < 3600) return `${Math.floor(sec / 60)} 分 ${sec % 60} 秒`;
    return `${(sec / 3600).toFixed(1)} 小时`;
  };
export const fmtDurShort = (sec) => {
    sec = Number(sec || 0);
    if (sec < 60) return `${sec} 秒`;
    if (sec < 3600) return `${Math.round(sec / 60)} 分钟`;
    return `${(sec / 3600).toFixed(1)} 小时`;
  };
export const greeting = () => { const h = new Date().getHours(); return h < 6 ? '夜深了' : h < 9 ? '早上好' : h < 12 ? '上午好' : h < 14 ? '中午好' : h < 18 ? '下午好' : '晚上好'; };
export const todayText = () => {
    const d = window.dayjs ? window.dayjs() : new Date();
    const w = ['日', '一', '二', '三', '四', '五', '六'];
    const dayIdx = typeof d.day === 'function' ? d.day() : d.getDay();
    const dateText = typeof d.format === 'function' ? d.format('M 月 D 日') : `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
    return `${dateText} · 星期${w[dayIdx]}`;
  };
export const initial = (name) => (name || '?').trim().slice(0, 1).toUpperCase();

// 分享当前页面/文本：优先安卓原生桥，其次 Web Share，最后复制链接
export async function shareText(opts = {}) {
  const url = opts.url || location.href;
  const title = opts.title || document.title || '学习不通';
  const text = opts.text || '';
  const bridge = window.StudyFlowAndroid;
  if (bridge && typeof bridge.share === 'function') {
    bridge.share([title, text, url].filter(Boolean).join('\n'));
    return 'android';
  }
  if (navigator.share) {
    try { await navigator.share({ title, text, url }); return 'native'; } catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    await navigator.clipboard.writeText(url);
    return 'copied';
  }
  return 'unsupported';
}
