'use strict';
/**
 * v1.2 文件存取模块：教师视频 / 拍照签到 / 私信附件统一走 S3（优先）或本地 uploads/v12/<sub>，支持 Range 流式播放/下载。
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const contentDisposition = require('content-disposition');
const mime = require('mime-types');

function createV12Files({ UPLOAD_DIR, storageConfig, putFileObject, getFileObject }) {
    // ---------------- 文件存取小工具（v12 独立目录，S3 优先，本地兜底） ----------------
    const v12Dir = (sub) => { const d = path.join(UPLOAD_DIR, 'v12', sub); fs.mkdirSync(d, { recursive: true }); return d; };
    async function saveV12File(sub, ext, buffer, mimeType) {
      const storageName = `v12-${Date.now().toString(36)}-${crypto.randomBytes(5).toString('hex')}${ext || ''}`;
      if (storageConfig().driver === 's3') {
        const put = await putFileObject(storageName, buffer, mimeType || 'application/octet-stream');
        return { driver: 's3', key: put.key, storageName };
      }
      await fs.promises.writeFile(path.join(v12Dir(sub), storageName), buffer, { flag: 'wx' });
      return { driver: 'local', key: null, storageName };
    }
    function v12LocalPath(sub, storageName) { return path.join(v12Dir(sub), path.basename(String(storageName || ''))); }
    async function readV12File(sub, driver, key, storageName) {
      if (driver === 's3' && key) {
        const obj = await getFileObject(storageName, key);
        if (!obj || !obj.Body) throw new Error('对象不存在');
        return Buffer.from(await obj.Body.transformToByteArray());
      }
      return fs.promises.readFile(v12LocalPath(sub, storageName));
    }
    async function streamV12File(req, res, { sub, driver, key, storageName, name, type, inline = false }) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', contentDisposition(name || 'file', { type: inline ? 'inline' : 'attachment' }));
      res.setHeader('Content-Type', type || mime.contentType(name || '') || 'application/octet-stream');
      if (driver === 's3' && key) {
        try {
          const range = req.headers.range ? String(req.headers.range) : undefined;
          const obj = await getFileObject(storageName, key, range ? { range } : {});
          if (!obj || !obj.Body) { res.status(404).end(); return false; }
          res.setHeader('Accept-Ranges', 'bytes');
          if (obj.ContentRange) { res.status(206); res.setHeader('Content-Range', obj.ContentRange); }
          if (obj.ContentLength) res.setHeader('Content-Length', String(obj.ContentLength));
          if (obj.ContentType) res.setHeader('Content-Type', obj.ContentType);
          const body = (obj.Body && typeof obj.Body.pipe === 'function') ? obj.Body : Readable.fromWeb(obj.Body);
          body.on('error', () => { try { res.destroy(); } catch { /* */ } }).pipe(res);
          return true;
        } catch (e) { res.status(404).end(); return false; }
      }
      const fp = v12LocalPath(sub, storageName);
      let st; try { st = await fs.promises.stat(fp); } catch { res.status(404).end(); return false; }
      if (!st.isFile()) { res.status(404).end(); return false; }
      const range = req.headers.range ? String(req.headers.range) : '';
      const m = range.match(/^bytes=(\d*)-(\d*)$/);
      if (m) {
        let start = m[1] === '' ? Math.max(0, st.size - Number(m[2] || 0)) : Number(m[1]);
        let end = m[1] === '' || m[2] === '' ? st.size - 1 : Math.min(st.size - 1, Number(m[2]));
        if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= st.size) { res.status(416); res.setHeader('Content-Range', `bytes */${st.size}`); return res.end(); }
        res.status(206); res.setHeader('Content-Range', `bytes ${start}-${end}/${st.size}`); res.setHeader('Content-Length', String(end - start + 1)); res.setHeader('Accept-Ranges', 'bytes');
        fs.createReadStream(fp, { start, end }).pipe(res); return true;
      }
      res.setHeader('Content-Length', String(st.size)); res.setHeader('Accept-Ranges', 'bytes');
      fs.createReadStream(fp).pipe(res); return true;
    }

  return { saveV12File, readV12File, streamV12File, v12LocalPath };
}

module.exports = { createV12Files };
