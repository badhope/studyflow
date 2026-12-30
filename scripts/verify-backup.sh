#!/usr/bin/env bash
# 学习不通 · 备份校验脚本（v1.0.0）
# 用法：BACKUP_PASSPHRASE='口令' bash scripts/verify-backup.sh <backup.tar.gz.enc>
# 校验：sha256 校验文件（若存在）→ 解密 → 读取 manifest → 检查 SQL 含核心表（integration_class / users / integration_homework 等）→ 可选统计上传附件
set -euo pipefail
F="${1:-}"
if [ -z "$F" ] || [ ! -f "$F" ]; then echo "用法：BACKUP_PASSPHRASE='口令' bash scripts/verify-backup.sh <backup.tar.gz.enc>" >&2; exit 1; fi
if [ -f "$F.sha256" ]; then
  ( cd "$(dirname "$F")" && sha256sum -c "$(basename "$F").sha256" ) || { echo "sha256 校验失败" >&2; exit 1; }
  echo "OK sha256"
else
  echo "WARN 未找到 $F.sha256，跳过完整性校验"
fi
if [ -z "${BACKUP_PASSPHRASE:-}" ]; then echo "缺少 BACKUP_PASSPHRASE" >&2; exit 1; fi
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in "$F" | tar -xzf - -C "$TMP"
echo "--- manifest ---"; cat "$TMP/manifest.txt" 2>/dev/null || { echo "缺少 manifest.txt" >&2; exit 1; }
SQL="$TMP/db/playedu.sql"; [ -s "$SQL" ] || { echo "缺少 playedu.sql 或为空" >&2; exit 1; }
for t in users integration_class integration_class_member integration_homework integration_exam; do
  if grep -q "CREATE TABLE \`$t\`" "$SQL"; then echo "OK table $t"; else echo "FAIL 缺少表 $t" >&2; exit 1; fi
done
echo "uploads files: $(find "$TMP/uploads" -type f 2>/dev/null | wc -l | tr -d ' ')"
echo "备份校验通过"
