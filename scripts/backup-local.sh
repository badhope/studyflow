#!/usr/bin/env bash
# 学习不通 · 本地 / 单机部署备份脚本（v0.0.24）
# 内容：MySQL(playedu + 可选 surveyking)、SurveyKing H2 旧数据、作业附件、nginx 与部署配置、StudyFlow 引擎环境配置
# 输出：AES-256 加密的 tar.gz + sha256；默认保留最近 7 份
# 用法：BACKUP_PASSPHRASE='强口令' bash scripts/backup-local.sh
# 可选环境变量：BACKUP_DIR（默认 .local/backups）、BACKUP_KEEP（默认 7）、DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASS、UPLOAD_DIR
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_DIR="${BACKUP_DIR:-$ROOT/.local/backups}"
KEEP="${BACKUP_KEEP:-7}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"
DB_NAME="${DB_NAME:-playedu}"
DB_USER="${DB_USER:-root}"
DB_PASS="${DB_PASS:-}"
UPLOAD_DIR="${UPLOAD_DIR:-$ROOT/integration/server/uploads}"

if [ -z "${BACKUP_PASSPHRASE:-}" ]; then
  echo "错误：请设置 BACKUP_PASSPHRASE（加密口令），备份文件不会以明文保存。" >&2
  exit 1
fi
if [ "${#BACKUP_PASSPHRASE}" -lt 8 ]; then
  echo "错误：BACKUP_PASSPHRASE 至少 8 位。" >&2
  exit 1
fi

MYSQLDUMP="${MYSQLDUMP:-}"
if [ -z "$MYSQLDUMP" ]; then
  if [ -x "$HOME/.local/tools/mysql/bin/mysqldump" ]; then
    MYSQLDUMP="$HOME/.local/tools/mysql/bin/mysqldump"
    AIO_LIB="/home/user/.local/lib/libaio/root/usr/lib/x86_64-linux-gnu"
    [ -d "$AIO_LIB" ] && export LD_LIBRARY_PATH="$AIO_LIB${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
  elif [ -x "$ROOT/.local/tools/mysql/bin/mysqldump" ]; then
    MYSQLDUMP="$ROOT/.local/tools/mysql/bin/mysqldump"
    AIO_LIB="/home/user/.local/lib/libaio/root/usr/lib/x86_64-linux-gnu"
    [ -d "$AIO_LIB" ] && export LD_LIBRARY_PATH="$AIO_LIB${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
  elif command -v mysqldump >/dev/null 2>&1; then
    MYSQLDUMP="$(command -v mysqldump)"
  else
    echo "错误：未找到 mysqldump（可用 MYSQLDUMP 指定路径）。" >&2
    exit 1
  fi
fi
export MYSQL_PWD="$DB_PASS"

TMP="$(mktemp -d "${TMPDIR:-/tmp}/studyflow-backup.XXXXXX")"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT
mkdir -p "$TMP/db" "$TMP/config" "$TMP/uploads" "$BACKUP_DIR"

echo ">> 导出 MySQL 数据库 ${DB_NAME} ..."
"$MYSQLDUMP" -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" --default-character-set=utf8mb4 \
  --single-transaction --routines --triggers --no-tablespaces "$DB_NAME" > "$TMP/db/${DB_NAME}.sql"
[ -s "$TMP/db/${DB_NAME}.sql" ] || { echo "错误：数据库导出为空。" >&2; exit 1; }

# SurveyKing 若已切 MySQL，一并导出；不存在则跳过
if "$MYSQLDUMP" -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" --default-character-set=utf8mb4 \
  --single-transaction --routines --triggers --no-tablespaces surveyking > "$TMP/db/surveyking.sql" 2>/dev/null && [ -s "$TMP/db/surveyking.sql" ]; then
  echo ">> 已导出 surveyking 数据库"
else
  rm -f "$TMP/db/surveyking.sql"
  echo ">> 未发现 surveyking 数据库，跳过"
fi

if [ -d "$UPLOAD_DIR" ]; then
  cp -a "$UPLOAD_DIR/." "$TMP/uploads/" 2>/dev/null || true
  echo ">> 已收集作业附件：$(find "$TMP/uploads" -type f | wc -l | tr -d ' ') 个文件"
fi

# 配置与旧 H2 数据（若仍在用 H2，可从这里恢复调查问卷项目）
for f in "$ROOT/deploy/.env" "$ROOT/.local/surveyking-data/application.properties" \
         "$ROOT/.local/surveyking-data/survey.mv.db" "$ROOT/.local/nginx/main.conf" \
         "$ROOT/.local/nginx/gateway.conf" "$HOME/.config/studyflow/ai-pool.env"; do
  if [ -f "$f" ]; then
    dest="$TMP/config/$(basename "$f")"
    cp "$f" "$dest"
    chmod 600 "$dest" 2>/dev/null || true
  fi
done

COMMIT="$(cd "$ROOT" && git rev-parse --short HEAD 2>/dev/null || echo unknown)"
cat > "$TMP/manifest.txt" <<EOF
studyflow_backup_version=1
created_at=${STAMP}
git_commit=${COMMIT}
database=${DB_NAME}@${DB_HOST}:${DB_PORT}
database_dump_bytes=$(wc -c < "$TMP/db/${DB_NAME}.sql" | tr -d ' ')
surveyking_mysql=$([ -f "$TMP/db/surveyking.sql" ] && echo yes || echo no)
uploads_files=$(find "$TMP/uploads" -type f | wc -l | tr -d ' ')
encryption=AES-256-CBC-PBKDF2
restore_hint=openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in <backup>.tar.gz.enc | tar tzf -
EOF

OUT="$BACKUP_DIR/studyflow-backup-${STAMP}.tar.gz.enc"
echo ">> 打包并加密 ..."
tar -C "$TMP" -czf - . | openssl enc -aes-256-cbc -pbkdf2 -salt -iter 200000 -pass env:BACKUP_PASSPHRASE -out "$OUT"
chmod 600 "$OUT"
( cd "$BACKUP_DIR" && sha256sum "$(basename "$OUT")" > "$(basename "$OUT").sha256" && chmod 600 "$(basename "$OUT").sha256" )
echo ">> 备份完成：$OUT"
echo ">> 大小：$(du -h "$OUT" | cut -f1)  校验：$(cut -d' ' -f1 "$OUT.sha256")"

# 只清理本脚本前缀的旧备份，保留最近 KEEP 份
mapfile -t olds < <(ls -1t "$BACKUP_DIR"/studyflow-backup-*.tar.gz.enc 2>/dev/null | tail -n +$((KEEP + 1)) || true)
for f in "${olds[@]:-}"; do
  [ -n "$f" ] && rm -f "$f" "$f.sha256"
done
