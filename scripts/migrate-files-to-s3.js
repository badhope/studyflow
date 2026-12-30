#!/usr/bin/env node
'use strict';
/**
 * StudyFlow 作业附件本地卷 → S3/RustFS 迁移脚本（v1.1.0，F1）
 * - 幂等：只处理 integration_file.storage_driver <> 's3' 的行；上传成功后写 storage_key 并保留本地副本，便于回滚；
 * - --dry-run 只列出待迁移数量；--verify 检查 S3 对象是否存在；--rollback 把 storage_driver 改回 local（保留本地文件）；
 * - 用法（生产容器内）：docker exec -e ... studyflow-integration-1 node /app/server/migrate-files-to-s3.js
 */
const fs = require('fs');
const path = require('path');

function loadMod(rel, fallback) {
  try { return require(path.join(__dirname, rel)); } catch (e) {
    if (fallback) return require(fallback);
    throw e;
  }
}
const mysql = loadMod('../integration/server/node_modules/mysql2/promise', 'mysql2/promise');
const storage = loadMod('../integration/server/src/file-storage', '/app/server/src/file-storage.js');

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const ROLLBACK = args.includes('--rollback');
const VERIFY = args.includes('--verify');
const uploadDir = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '..', 'integration', 'server', 'uploads'));

async function main() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASS || '',
    database: process.env.DB_NAME || 'playedu',
  });
  const [cols] = await conn.query("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='integration_file' AND COLUMN_NAME IN ('storage_driver','storage_key')");
  if (cols.length < 2) {
    console.error('integration_file 缺少 storage_driver / storage_key 列，请先启动新版 integration 服务完成建列再迁移。');
    await conn.end(); process.exit(1);
  }
  const [rows] = await conn.query('SELECT id, storage_name, original_name, mime_type, size, storage_driver, storage_key FROM integration_file ORDER BY id');
  if (ROLLBACK) {
    const targets = rows.filter((r) => r.storage_driver === 's3');
    if (DRY) { console.log(`[rollback][dry-run] 将回退 ${targets.length} 条记录到 local（本地文件保留不删）`); await conn.end(); return; }
    const ids = targets.map((r) => r.id);
    if (ids.length) await conn.query("UPDATE integration_file SET storage_driver='local', storage_key=NULL WHERE id IN (?)", [ids]);
    console.log(`[rollback] 已回退 ${ids.length} 条记录到 local（本地文件未删除）`);
    await conn.end(); return;
  }
  if (VERIFY) {
    const s3Rows = rows.filter((r) => r.storage_driver === 's3' && r.storage_key);
    let ok = 0, missing = 0, err = 0;
    for (const r of s3Rows) {
      try {
        const h = await storage.headFileObject(r.storage_name, r.storage_key);
        if (h) ok += 1; else { missing += 1; console.warn(`MISSING id=${r.id} key=${r.storage_key}`); }
      } catch (e) { err += 1; console.warn(`ERROR id=${r.id} ${e.message}`); }
    }
    console.log(`[verify] s3=${s3Rows.length} ok=${ok} missing=${missing} error=${err} local=${rows.length - s3Rows.length}`);
    await conn.end();
    process.exit(missing || err ? 1 : 0);
    return;
  }
  const cfg = storage.storageConfig();
  if (cfg.driver !== 's3') {
    console.error(`当前存储驱动为 ${cfg.driver}，未配置 S3_ENDPOINT / S3_ACCESS_KEY / S3_SECRET_KEY 或 FILE_STORAGE_DRIVER=local，无法迁移。`);
    await conn.end(); process.exit(1);
  }
  const targets = rows.filter((r) => r.storage_driver !== 's3');
  console.log(`[migrate] 模式=${DRY ? 'dry-run' : 'migrate'} total=${rows.length} target=${targets.length} bucket=${cfg.bucket} prefix=${cfg.prefix}`);
  if (DRY) {
    for (const r of targets.slice(0, 10)) console.log(`  would migrate id=${r.id} ${r.original_name} (${r.storage_name})`);
    if (targets.length > 10) console.log(`  ... 其余 ${targets.length - 10} 条`);
    await conn.end(); return;
  }
  let migrated = 0, skipped = 0, failed = 0;
  for (const r of targets) {
    const localPath = path.join(uploadDir, path.basename(String(r.storage_name || '')));
    if (!fs.existsSync(localPath)) {
      skipped += 1; console.warn(`[skip] id=${r.id} 本地文件不存在：${localPath}`);
      continue;
    }
    try {
      const key = storage.fileKey(r.storage_name);
      const up = await storage.uploadLocalFileToS3(r.storage_name, localPath, r.mime_type || 'application/octet-stream');
      await conn.query("UPDATE integration_file SET storage_driver='s3', storage_key=? WHERE id=?", [up.key || key, r.id]);
      migrated += 1;
      console.log(`[ok] id=${r.id} ${r.original_name} -> ${up.key || key}`);
    } catch (e) {
      failed += 1; console.error(`[fail] id=${r.id} ${e.message}`);
    }
  }
  console.log(`[migrate] 完成：migrated=${migrated} skipped=${skipped} failed=${failed}；本地副本保留，可用 --rollback 回退`);
  await conn.end();
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
