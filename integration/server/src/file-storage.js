'use strict';
/**
 * StudyFlow 文件存储抽象（v1.1.0，F1）
 * - 默认在配置了 S3_ENDPOINT + S3_ACCESS_KEY + S3_SECRET_KEY 时使用 S3 兼容对象存储（RustFS），
 *   否则回退本地 UPLOAD_DIR；可用 FILE_STORAGE_DRIVER=local|s3 强制指定。
 * - 复用成熟生态：@aws-sdk/client-s3（Apache-2.0）+ @aws-sdk/lib-storage（自动分片 multipart 上传）。
 * - 附件键：studyflow/files/<storage_name>；数据库 integration_file 保存 storage_driver / storage_key，
 *   迁移脚本保留本地副本以便回滚。
 */
const fs = require('fs');
const path = require('path');
const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand } = require('@aws-sdk/client-s3');
const { Upload } = require('@aws-sdk/lib-storage');

function storageConfig() {
  const endpoint = String(process.env.S3_ENDPOINT || process.env.S3_PUBLIC_ENDPOINT || '').replace(/\/+$/, '');
  const bucket = process.env.S3_BUCKET || 'playedu';
  const accessKeyId = process.env.S3_ACCESS_KEY || '';
  const secretAccessKey = process.env.S3_SECRET_KEY || '';
  const region = process.env.S3_REGION || 'us-east-1';
  const want = String(process.env.FILE_STORAGE_DRIVER || '').toLowerCase();
  const canS3 = !!(endpoint && accessKeyId && secretAccessKey);
  const driver = want === 'local' ? 'local' : want === 's3' ? 's3' : (canS3 ? 's3' : 'local');
  const prefix = String(process.env.S3_FILE_PREFIX || 'studyflow/files').replace(/^\/+|\/+$/g, '');
  return {
    driver, bucket, endpoint, accessKeyId, secretAccessKey, region, prefix,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== '0',
    canS3,
  };
}

function storageInfo() {
  const c = storageConfig();
  return {
    driver: c.driver,
    s3Configured: c.canS3,
    bucket: c.bucket,
    endpoint: c.endpoint,
    prefix: c.prefix,
    localFallback: true,
    note: c.driver === 's3' ? '附件写入 S3 兼容对象存储（RustFS），下载与预览通过鉴权接口流式读取' : '附件写入本地挂载卷 UPLOAD_DIR（未配置 S3 凭据或强制 local）',
  };
}

let cachedClient = null;
let cachedKey = '';
function getClient() {
  const c = storageConfig();
  if (!c.canS3) throw new Error('S3 对象存储未配置（需要 S3_ENDPOINT / S3_ACCESS_KEY / S3_SECRET_KEY）');
  const key = `${c.endpoint}|${c.region}|${c.accessKeyId}|${c.forcePathStyle}`;
  if (!cachedClient || cachedKey !== key) {
    cachedClient = new S3Client({
      region: c.region,
      endpoint: c.endpoint,
      forcePathStyle: c.forcePathStyle,
      credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey },
      maxAttempts: 3,
    });
    cachedKey = key;
  }
  return cachedClient;
}

function fileKey(storageName) {
  const c = storageConfig();
  const clean = path.basename(String(storageName || ''));
  return `${c.prefix}/${clean}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function putFileObject(storageName, buffer, mimeType = 'application/octet-stream', { retries = 3 } = {}) {
  const c = storageConfig();
  if (c.driver !== 's3') throw new Error('当前存储驱动不是 s3');
  const bucket = c.bucket;
  const key = fileKey(storageName);
  const client = getClient();
  let lastErr = null;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      if (buffer.length > 5 * 1024 * 1024) {
        // 大文件自动分片（5MB part），失败由 Upload 内部重试，这里外层再兜底重试
        const up = new Upload({
          client,
          params: { Bucket: bucket, Key: key, Body: buffer, ContentType: mimeType },
          partSize: 5 * 1024 * 1024,
          queueSize: 2,
          leavePartsOnError: false,
        });
        await up.done();
      } else {
        await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: buffer, ContentType: mimeType }));
      }
      return { driver: 's3', key, bucket };
    } catch (e) {
      lastErr = e;
      if (attempt < retries) await sleep(200 * attempt);
    }
  }
  const err = new Error(`对象存储写入失败：${String(lastErr && lastErr.message || lastErr).slice(0, 180)}`);
  err.cause = lastErr;
  throw err;
}

async function getFileObject(storageName, storageKey = null, opts = {}) {
  const c = storageConfig();
  if (c.driver !== 's3') throw new Error('当前存储驱动不是 s3');
  const key = storageKey || fileKey(storageName);
  try {
    const params = { Bucket: c.bucket, Key: key };
    if (opts && opts.range) params.Range = opts.range;
    const out = await getClient().send(new GetObjectCommand(params));
    return out;
  } catch (e) {
    const status = Number(e && e.$metadata && e.$metadata.httpStatusCode) || 0;
    if (status === 404 || (e && (e.name === 'NoSuchKey' || e.name === 'NotFound'))) return null;
    throw e;
  }
}

async function deleteFileObject(storageName, storageKey = null) {
  const c = storageConfig();
  if (c.driver !== 's3') return false;
  const key = storageKey || fileKey(storageName);
  await getClient().send(new DeleteObjectCommand({ Bucket: c.bucket, Key: key }));
  return true;
}

async function headFileObject(storageName, storageKey = null) {
  const c = storageConfig();
  if (c.driver !== 's3') return null;
  const key = storageKey || fileKey(storageName);
  try {
    return await getClient().send(new HeadObjectCommand({ Bucket: c.bucket, Key: key }));
  } catch (e) {
    const status = Number(e && e.$metadata && e.$metadata.httpStatusCode) || 0;
    if (status === 404 || (e && e.name === 'NotFound')) return null;
    throw e;
  }
}

async function uploadLocalFileToS3(storageName, localPath, mimeType = 'application/octet-stream') {
  const buf = await fs.promises.readFile(localPath);
  return putFileObject(storageName, buf, mimeType);
}

module.exports = {
  storageConfig,
  storageInfo,
  fileKey,
  putFileObject,
  getFileObject,
  deleteFileObject,
  headFileObject,
  uploadLocalFileToS3,
};
