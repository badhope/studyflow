#!/usr/bin/env bash
# StudyFlow MySQL 加密备份 + 保留 14 天。生产机 cron 每日 03:20 执行。
# 依赖环境变量（由 /opt/studyflow/repo/deploy/.env 或 /etc/studyflow-backup.env 提供）：
#   BACKUP_DIR（默认 /opt/studyflow/backups）、BACKUP_ENCRYPT_KEY（必填，丢失无法恢复）、MYSQL_CONTAINER（默认 studyflow-mysql-1）
set -euo pipefail
BACKUP_DIR="${BACKUP_DIR:-/opt/studyflow/backups}"
KEY_FILE="${BACKUP_KEY_FILE:-/etc/studyflow-backup.key}"
CONTAINER="${MYSQL_CONTAINER:-studyflow-mysql-1}"
DB_NAME="${MYSQL_DATABASE:-playedu}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
[ -f "$KEY_FILE" ] || { echo "missing key file $KEY_FILE" >&2; exit 1; }
chmod 600 "$KEY_FILE"
mkdir -p "$BACKUP_DIR"; chmod 700 "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="$BACKUP_DIR/playedu-$STAMP.sql.gz.enc"
TMP="$(mktemp)"; trap 'rm -f "$TMP"' EXIT
docker exec -e MYSQL_DATABASE="$DB_NAME" "$CONTAINER" sh -c 'exec mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --quick --routines --triggers "$MYSQL_DATABASE"' | gzip -9 > "$TMP"
gzip -t "$TMP"
openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass "file:$KEY_FILE" -in "$TMP" -out "$OUT"
chmod 600 "$OUT"
SIZE="$(stat -c %s "$OUT")"
if [ "$SIZE" -lt 1024 ]; then echo "backup too small: $SIZE" >&2; exit 1; fi
# 解密回读校验（只验证可解密、gzip 完整）
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass "file:$KEY_FILE" -in "$OUT" | gzip -dc | grep "MySQL dump" >/dev/null || { echo "backup verify failed" >&2; exit 1; }
find "$BACKUP_DIR" -name 'playedu-*.sql.gz.enc' -mtime +"$KEEP_DAYS" -delete
echo "[backup] ok $OUT ($SIZE bytes) $(date -Is)"
