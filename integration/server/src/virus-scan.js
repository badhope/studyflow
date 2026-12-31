'use strict';
/**
 * 附件病毒扫描（v1.1.0，F1）
 * - 始终执行本地启发式：EICAR 测试特征 + 可执行文件魔数（MZ / ELF）拦截；拦截 HTML/SVG 内联脚本类扩展名由上传白名单控制。
 * - 可选 ClamAV：配置 CLAMAV_HOST（默认 127.0.0.1）+ CLAMAV_PORT（默认 3310）后，
 *   通过 clamd INSTREAM 协议扫描；CLAMAV_REQUIRED=1 时 ClamAV 不可用则拒绝上传。
 */
const net = require('net');

function heuristicScan(buffer, originalName = '') {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  const probe = buf.subarray(0, 512).toString('latin1');
  if (probe.includes('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR')) {
    return { ok: false, reason: `附件「${originalName}」未通过病毒扫描（EICAR 测试特征）` };
  }
  const magic = buf.subarray(0, 4);
  const isMz = magic[0] === 0x4d && magic[1] === 0x5a;
  const isElf = magic[0] === 0x7f && magic[1] === 0x45 && magic[2] === 0x4c && magic[3] === 0x46;
  if (isMz || isElf) return { ok: false, reason: `附件「${originalName}」看起来是可执行程序，未通过安全扫描` };
  const lower = String(originalName || '').toLowerCase();
  if (/\.(html?|xhtml|svg|js|mjs|jsp|php|sh|bat|exe|dll|so|com)$/i.test(lower)) {
    return { ok: false, reason: `附件「${originalName}」类型不允许上传` };
  }
  return { ok: true, engine: 'heuristic' };
}

function clamavInfo() {
  const host = String(process.env.CLAMAV_HOST || '').trim();
  return { enabled: !!host, host: host || '', port: Number(process.env.CLAMAV_PORT || 3310), required: process.env.CLAMAV_REQUIRED === '1' };
}


// 主动 PING clamd，健康检查与运维脚本可区分“已配置”与“真可用”
function clamavHealth({ timeoutMs = 1200 } = {}) {
  const cfg = clamavInfo();
  if (!cfg.enabled) return Promise.resolve({ ...cfg, available: false, live: false, status: 'disabled' });
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: cfg.host, port: cfg.port });
    let data = ''; let done = false;
    const finish = (available, status) => {
      if (done) return; done = true;
      try { socket.destroy(); } catch { /* ignore */ }
      resolve({ ...cfg, available, live: available, status });
    };
    const timer = setTimeout(() => finish(false, 'timeout'), timeoutMs);
    socket.on('connect', () => { socket.write('zPING\0'); });
    socket.on('data', (d) => { data += d.toString('utf8'); if (/PONG/i.test(data)) { clearTimeout(timer); finish(true, 'PONG'); } });
    socket.on('error', (e) => { clearTimeout(timer); finish(false, `error:${e.code || e.message}`); });
    socket.on('close', () => { clearTimeout(timer); if (!done) finish(false, data.trim() || 'closed'); });
  });
}

function clamavScanBuffer(buffer, { timeoutMs = 15000 } = {}) {
  const cfg = clamavInfo();
  if (!cfg.enabled) return Promise.resolve({ ok: true, engine: 'skipped', reason: 'CLAMAV_HOST 未配置，仅使用本地启发式扫描' });
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: cfg.host, port: cfg.port });
    let chunks = [];
    let done = false;
    const finish = (result) => {
      if (done) return; done = true;
      try { socket.destroy(); } catch { /* ignore */ }
      resolve(result);
    };
    const timer = setTimeout(() => finish({ ok: false, engine: 'clamav', unavailable: true, reason: 'ClamAV 扫描超时' }), timeoutMs);
    socket.on('connect', () => {
      socket.write('zINSTREAM\0');
      const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
      const CHUNK = 64 * 1024;
      for (let off = 0; off < buf.length; off += CHUNK) {
        const part = buf.subarray(off, Math.min(buf.length, off + CHUNK));
        const len = Buffer.alloc(4); len.writeUInt32BE(part.length, 0);
        socket.write(len); socket.write(part);
      }
      socket.write(Buffer.from([0, 0, 0, 0]));
    });
    socket.on('data', (d) => { chunks.push(d); });
    socket.on('error', (e) => { clearTimeout(timer); finish({ ok: false, engine: 'clamav', unavailable: true, reason: `ClamAV 连接失败：${e.message}` }); });
    socket.on('close', () => {
      clearTimeout(timer);
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (/\bFOUND\b/.test(text)) return finish({ ok: false, engine: 'clamav', reason: `ClamAV 检出恶意文件：${text.slice(0, 160)}` });
      if (/\bOK\b/.test(text)) return finish({ ok: true, engine: 'clamav' });
      finish({ ok: false, engine: 'clamav', unavailable: true, reason: `ClamAV 返回异常：${text.slice(0, 120) || '空响应'}` });
    });
  });
}

async function scanAttachment(buffer, originalName) {
  const h = heuristicScan(buffer, originalName);
  if (!h.ok) return h;
  const cfg = clamavInfo();
  if (!cfg.enabled) return { ok: true, engine: 'heuristic' };
  const c = await clamavScanBuffer(buffer);
  if (c.ok) return { ok: true, engine: 'clamav+heuristic' };
  if (c.unavailable && !cfg.required) return { ok: true, engine: 'heuristic', reason: c.reason };
  return { ok: false, engine: c.engine, reason: c.reason || 'ClamAV 扫描失败' };
}

module.exports = { heuristicScan, clamavInfo, clamavHealth, clamavScanBuffer, scanAttachment };
