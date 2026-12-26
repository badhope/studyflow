#!/usr/bin/env node
// 本地无 Docker 演示用 S3 适配层（生产环境请用 compose 里的 s3/RustFS，不需要本文件）
// 背景：PlayEdu 依赖 S3 的几项能力是 s3rver 没实现的，这里在它前面补一层：
//   1) GET /<bucket>?acl        —— PlayEdu 保存存储配置时会校验桶是否为私有
//   2) aws-chunked 流式上传体解码 —— AWS SDK v1 对 InputStream 的 putObject 默认使用 STREAMING-AWS4-HMAC-SHA256-PAYLOAD
//   3) GET /<bucket>/<key>?uploadId= —— ListParts（PlayEdu 分片合并前会列分片）
//   4) DELETE /<bucket>/<key>?uploadId= —— AbortMultipartUpload
// 用法：node scripts/local/s3-adapter.js  （环境变量：S3_PORT 默认 9000，S3_BACKEND_PORT 默认 9001，S3_DATA_DIR 默认 /tmp/studyflow-s3）
const http = require('http');
const fs = require('fs');
const path = require('path');

const LISTEN_PORT = Number(process.env.S3_PORT || 9000);
const BACKEND_PORT = Number(process.env.S3_BACKEND_PORT || 9001);
const DATA_DIR = process.env.S3_DATA_DIR || '/tmp/studyflow-s3';

const ACL_XML = `<?xml version="1.0" encoding="UTF-8"?>
<AccessControlPolicy xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
  <Owner><ID>s3rver-owner</ID><DisplayName>s3rver-owner</DisplayName></Owner>
  <AccessControlList>
    <Grant>
      <Grantee xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="CanonicalUser">
        <ID>s3rver-owner</ID><DisplayName>s3rver-owner</DisplayName>
      </Grantee>
      <Permission>FULL_CONTROL</Permission>
    </Grant>
  </AccessControlList>
</AccessControlPolicy>`;

function decodeAwsChunked(buf) {
  const out = [];
  let off = 0;
  while (off < buf.length) {
    const nl = buf.indexOf('\r\n', off);
    if (nl < 0) break;
    const header = buf.slice(off, nl).toString('ascii');
    const m = /^([0-9a-fA-F]+)/.exec(header);
    if (!m) throw new Error('bad chunk header: ' + header.slice(0, 40));
    const size = parseInt(m[1], 16);
    off = nl + 2;
    if (size === 0) break;
    out.push(buf.slice(off, off + size));
    off += size + 2;
  }
  return Buffer.concat(out);
}

const uploadDir = (bucket, uploadId) => path.join(DATA_DIR, bucket, '._S3rver_uploads', uploadId);

function handleListParts(u, res) {
  const seg = u.pathname.split('/').filter(Boolean);
  const bucket = seg[0], key = seg.slice(1).join('/'), uploadId = u.searchParams.get('uploadId');
  const dir = uploadDir(bucket, uploadId);
  if (!fs.existsSync(dir)) {
    res.writeHead(404, { 'Content-Type': 'application/xml' });
    return res.end(`<?xml version="1.0" encoding="UTF-8"?><Error><Code>NoSuchUpload</Code><Message>The specified upload does not exist.</Message><UploadId>${uploadId}</UploadId></Error>`);
  }
  const partNums = fs.readdirSync(dir).filter((f) => /^\d+$/.test(f)).map(Number).sort((a, b) => a - b);
  const partsXml = partNums.map((n) => {
    const fp = path.join(dir, String(n));
    const st = fs.statSync(fp);
    const md5 = fs.existsSync(fp + '.md5') ? fs.readFileSync(fp + '.md5', 'utf8').trim() : '';
    const lm = st.mtime.toISOString().replace(/\.\d+Z$/, '.000Z');
    return `<Part><PartNumber>${n}</PartNumber><LastModified>${lm}</LastModified><ETag>"${md5}"</ETag><Size>${st.size}</Size></Part>`;
  }).join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?><ListPartsResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Bucket>${bucket}</Bucket><Key>${key}</Key><UploadId>${uploadId}</UploadId><StorageClass>STANDARD</StorageClass><PartNumberMarker>0</PartNumberMarker><NextPartNumberMarker>${partNums.length ? partNums[partNums.length - 1] : 0}</NextPartNumberMarker><MaxParts>1000</MaxParts><IsTruncated>false</IsTruncated>${partsXml}</ListPartsResult>`;
  res.writeHead(200, { 'Content-Type': 'application/xml', 'Content-Length': Buffer.byteLength(xml) });
  res.end(xml);
}

function forward(req, res, body) {
  const headers = { ...req.headers, host: `127.0.0.1:${BACKEND_PORT}` };
  if (body) headers['content-length'] = String(body.length);
  delete headers['transfer-encoding'];
  const proxy = http.request({ host: '127.0.0.1', port: BACKEND_PORT, method: req.method, path: req.url, headers }, (pr) => {
    res.writeHead(pr.statusCode, pr.headers);
    pr.pipe(res);
  });
  proxy.on('error', (e) => { res.writeHead(502); res.end('proxy error: ' + e.message); });
  if (body) proxy.end(body); else req.pipe(proxy);
}

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const seg = u.pathname.split('/').filter(Boolean);
  if (req.method === 'GET' && u.searchParams.has('acl') && seg.length === 1) {
    res.writeHead(200, { 'Content-Type': 'application/xml', 'Content-Length': Buffer.byteLength(ACL_XML) });
    return res.end(ACL_XML);
  }
  if (req.method === 'GET' && u.searchParams.has('uploadId') && u.searchParams.get('uploadId') && !u.searchParams.has('partNumber')) {
    return handleListParts(u, res);
  }
  if (req.method === 'DELETE' && u.searchParams.has('uploadId')) {
    fs.rmSync(uploadDir(seg[0], u.searchParams.get('uploadId')), { recursive: true, force: true });
    res.writeHead(204);
    return res.end();
  }
  const sha = String(req.headers['x-amz-content-sha256'] || '');
  const enc = String(req.headers['content-encoding'] || '');
  if (sha.startsWith('STREAMING-') || enc.includes('aws-chunked')) {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const decoded = decodeAwsChunked(Buffer.concat(chunks));
        delete req.headers['content-encoding'];
        delete req.headers['x-amz-decoded-content-length'];
        req.headers['x-amz-content-sha256'] = 'UNSIGNED-PAYLOAD';
        forward(req, res, decoded);
      } catch (e) {
        res.writeHead(400);
        res.end('decode error: ' + e.message);
      }
    });
    return;
  }
  forward(req, res, null);
}).listen(LISTEN_PORT, '127.0.0.1', () => {
  console.log(`s3 adapter on 127.0.0.1:${LISTEN_PORT} -> s3rver 127.0.0.1:${BACKEND_PORT}, data=${DATA_DIR}`);
});
