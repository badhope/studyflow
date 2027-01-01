'use strict';
/**
 * v1.6.0 微信通知通道（企业微信群机器人 Webhook）。
 * 环境变量：WECHAT_WORK_WEBHOOK_URL（企业微信「群机器人」Webhook 地址）。
 * 未配置时安全跳过，不影响站内通知与 Web Push；支持注入 fetch 便于单测。
 */
function wechatWorkConfig(env = process.env) {
  const url = String(env.WECHAT_WORK_WEBHOOK_URL || '').trim();
  const configured = /^https?:\/\//i.test(url);
  return { configured, url, provider: 'wechat-work-bot' };
}

async function sendWeChatWork({ title, body, url }, { env = process.env, fetchImpl = globalThis.fetch, timeoutMs = 8000 } = {}) {
  const cfg = wechatWorkConfig(env);
  if (!cfg.configured) return { ok: false, skipped: true, reason: 'wechat_work_not_configured' };
  const text = [
    `## ${String(title || '学习不通通知').slice(0, 80)}`,
    String(body || '').slice(0, 500),
    url ? `[查看详情](${url})` : '',
  ].filter(Boolean).join('\n');
  if (typeof fetchImpl !== 'function') return { ok: false, skipped: true, reason: 'fetch_unavailable' };
  try {
    const r = await fetchImpl(cfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ msgtype: 'markdown', markdown: { content: text } }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    let payload = null;
    try { payload = await r.json(); } catch { /* ignore */ }
    if (!r.ok) return { ok: false, status: r.status, error: String(payload && payload.errmsg || `HTTP ${r.status}`).slice(0, 200) };
    if (!payload || typeof payload !== 'object') return { ok: false, status: r.status, error: '微信接口返回格式异常' };
    const errcode = payload.errcode != null ? Number(payload.errcode) : 0;
    if (errcode !== 0) return { ok: false, status: r.status, error: String(payload && payload.errmsg || `errcode=${errcode}`).slice(0, 200) };
    return { ok: true, status: r.status };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e).slice(0, 200) };
  }
}

module.exports = { wechatWorkConfig, sendWeChatWork };
