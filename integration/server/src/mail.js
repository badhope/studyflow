'use strict';
/** v1.2.0 邮件发送（nodemailer，环境变量 SMTP_HOST/PORT/SECURE/USER/PASS/FROM）。未配置时安全降级。 */
const nodemailer = require('nodemailer');

function mailConfig() {
  const host = String(process.env.SMTP_HOST || '').trim();
  const port = Number(process.env.SMTP_PORT || 465);
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '').trim();
  const from = String(process.env.SMTP_FROM || user || '').trim();
  const secure = String(process.env.SMTP_SECURE || (port === 465 ? '1' : '0')) !== '0';
  return { host, port, secure, user, pass, from, configured: !!(host && user && pass && from) };
}
let trans = null; let transKey = '';
function getTransport() {
  const c = mailConfig();
  if (!c.configured) return null;
  const key = [c.host, c.port, c.secure, c.user, c.pass].join('|');
  if (!trans || transKey !== key) {
    trans = nodemailer.createTransport({ host: c.host, port: c.port, secure: c.secure, auth: { user: c.user, pass: c.pass }, connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 12000 });
    transKey = key;
  }
  return trans;
}
const lastSent = new Map();
async function sendMail({ to, subject, text, html, throttleMs = 0, key = '' }) {
  const c = mailConfig();
  if (!c.configured) return { ok: false, skipped: true, reason: 'smtp_not_configured' };
  const cleanTo = String(to || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTo)) return { ok: false, skipped: true, reason: 'invalid_to' };
  const tk = `${key || 'mail'}:${cleanTo}`;
  if (throttleMs > 0) {
    const last = lastSent.get(tk) || 0;
    if (Date.now() - last < throttleMs) return { ok: false, skipped: true, reason: 'throttled' };
  }
  try {
    const t = getTransport();
    await t.sendMail({ from: c.from, to: cleanTo, subject: String(subject || '学习不通通知').slice(0, 150), text: String(text || ''), ...(html ? { html } : {}) });
    if (throttleMs > 0) lastSent.set(tk, Date.now());
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e).slice(0, 200) };
  }
}
module.exports = { mailConfig, sendMail };
