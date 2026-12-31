'use strict';
/**
 * StudyFlow Web Push 服务（v1.1.0，G2）
 * - 标准 Web Push（web-push 库，VAPID 自建密钥）；密钥优先用环境变量 VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY，
 *   否则首次启动自动生成并存到数据库 integration_push_config（不写入代码仓库）。
 * - 尊重用户通知偏好：push_enabled=0 不推送；免打扰时间段（quiet_start→quiet_end，跨午夜）内跳过。
 * - 失效订阅（404/410）自动清理。
 */
const webpush = require('web-push');

let cachedPublicKey = '';
let cachedSubject = '';

async function ensureVapid(q) {
  const envPub = String(process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = String(process.env.VAPID_SUBJECT || 'mailto:studyflow@badhope.top').trim();
  let publicKey = envPub;
  let privateKey = envPriv;
  let source = 'env';
  if (!publicKey || !privateKey) {
    source = 'database';
    const rows = await q("SELECT k, v FROM integration_push_config WHERE k IN ('vapid_public','vapid_private')");
    const map = new Map(rows.map((r) => [r.k, r.v]));
    publicKey = map.get('vapid_public') || '';
    privateKey = map.get('vapid_private') || '';
    if (!publicKey || !privateKey) {
      const keys = webpush.generateVAPIDKeys();
      publicKey = keys.publicKey; privateKey = keys.privateKey;
      await q("INSERT IGNORE INTO integration_push_config (k, v) VALUES ('vapid_public', ?), ('vapid_private', ?)", [publicKey, privateKey]);
      const again = await q("SELECT k, v FROM integration_push_config WHERE k IN ('vapid_public','vapid_private')");
      const m2 = new Map(again.map((r) => [r.k, r.v]));
      publicKey = m2.get('vapid_public') || publicKey;
      privateKey = m2.get('vapid_private') || privateKey;
    }
  }
  if (cachedPublicKey !== publicKey || cachedSubject !== subject) {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    cachedPublicKey = publicKey; cachedSubject = subject;
  }
  return { publicKey, subject, source };
}

function nowMinutesUtc8(now = new Date()) {
  return ((now.getUTCHours() * 60 + now.getUTCMinutes()) + 480) % 1440;
}

function inQuietHours(pref, now = new Date()) {
  if (!pref) return false;
  if (Number(pref.quiet_enabled == null ? 1 : pref.quiet_enabled) === 0) return false;
  const start = Number(pref.quiet_start == null ? 22 : pref.quiet_start);
  const end = Number(pref.quiet_end == null ? 8 : pref.quiet_end);
  if (start === end) return false;
  const m = nowMinutesUtc8(now);
  if (start < end) return m >= start * 60 && m < end * 60;
  return m >= start * 60 || m < end * 60;
}

async function claimDedupe(q, key) {
  try {
    const r = await q('INSERT IGNORE INTO integration_push_log (dedupe_key) VALUES (?)', [String(key).slice(0, 180)]);
    return !!(r && Number(r.affectedRows) > 0);
  } catch { return false; }
}

/**
 * 给若干用户发送 Web Push。
 * @returns {{sent:number, failed:number, removed:number, skippedQuiet:number, skippedDisabled:number, noSub:number}}
 */
async function sendPushToUsers(userIds, payload, { q, force = false, now = new Date(), role = 'student' } = {}) {
  const summary = { sent: 0, failed: 0, removed: 0, skippedQuiet: 0, skippedDisabled: 0, noSub: 0 };
  let ids = [...new Set((userIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) return summary;
  await ensureVapid(q);
  // 教师与学员分属 admin_users / users 两张表，id 可能相同：只发送给指定角色的订阅，避免串号
  const subs = await q(`SELECT * FROM integration_push_subscription WHERE role=? AND user_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, [role, ...ids]);
  if (!subs.length) { summary.noSub = ids.length; return summary; }
  const prefs = await q(`SELECT * FROM integration_notification_pref WHERE role=? AND user_id IN (${ids.map(() => '?').join(',')})`, [role, ...ids]);
  const prefMap = new Map(prefs.map((p) => [Number(p.user_id), p]));
  const subByUser = new Map();
  for (const s of subs) {
    const k = Number(s.user_id);
    if (!subByUser.has(k)) subByUser.set(k, []);
    subByUser.get(k).push(s);
  }
  const bodyText = JSON.stringify({
    title: String(payload.title || '学习不通').slice(0, 80),
    body: String(payload.body || '').slice(0, 220),
    url: String(payload.url || '#/'),
    tag: String(payload.tag || 'sf-notify').slice(0, 60),
    at: Date.now(),
  });
  for (const uid of ids) {
    const pref = prefMap.get(uid);
    if (pref && Number(pref.push_enabled) === 0) { summary.skippedDisabled += 1; continue; }
    if (!force && inQuietHours(pref, now)) { summary.skippedQuiet += 1; continue; }
    const list = subByUser.get(uid) || [];
    if (!list.length) { summary.noSub += 1; continue; }
    for (const s of list) {
      if (pref && Number(pref.push_enabled) === 0) break;
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, bodyText, { TTL: 3600 * 24, urgency: payload.urgency || 'normal' });
        summary.sent += 1;
        await q('UPDATE integration_push_subscription SET last_seen_at=NOW(3) WHERE endpoint_hash=?', [s.endpoint_hash]).catch(() => {});
      } catch (e) {
        const status = Number(e && e.statusCode) || 0;
        if (status === 404 || status === 410) {
          summary.removed += 1;
          await q('DELETE FROM integration_push_subscription WHERE endpoint_hash=?', [s.endpoint_hash]).catch(() => {});
        } else {
          summary.failed += 1;
        }
      }
    }
  }
  return summary;
}

module.exports = { ensureVapid, inQuietHours, claimDedupe, sendPushToUsers };
