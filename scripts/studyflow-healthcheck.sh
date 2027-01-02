#!/usr/bin/env bash
# StudyFlow 线上巡检：健康检查、版本、schema、磁盘、容器状态；异常时调用 ALERT_WEBHOOK（可选）并退出非 0。
set -uo pipefail
BASE="${STUDYFLOW_BASE:-https://study.badhope.top}"
EXPECT_VERSION="${STUDYFLOW_EXPECT_VERSION:-1.7.0}"
EXPECT_SCHEMA="${STUDYFLOW_EXPECT_SCHEMA:-3}"
FAIL=0
say() { echo "[health] $(date -Is) $*"; }
fail() { say "FAIL: $*"; FAIL=1; }
J="$(curl -fsS --max-time 10 "$BASE/api/health" 2>/dev/null)" || fail "health endpoint unreachable"
if [ -n "${J:-}" ]; then
  echo "$J" | grep -q "\"version\":\"$EXPECT_VERSION\"" || fail "version mismatch: $J"
  echo "$J" | grep -q "\"schemaVersion\":\"$EXPECT_SCHEMA\"" || fail "schema mismatch: $J"
  echo "$J" | grep -q '"ok":true' || fail "health not ok"
fi
for c in studyflow-integration-1 studyflow-mysql-1 studyflow-ai-engine-1; do
  docker inspect -f '{{.State.Running}}' "$c" 2>/dev/null | grep -q true || fail "container not running: $c"
done
USAGE="$(df -P / | awk 'NR==2{print $5}' | tr -d '%')"
[ "${USAGE:-100}" -lt 90 ] || fail "disk usage ${USAGE}% >= 90%"
LATEST="$(ls -1t /opt/studyflow/backups/playedu-*.sql.gz.enc 2>/dev/null | head -1 || true)"
if [ -n "$LATEST" ]; then
  AGE_H=$(( ( $(date +%s) - $(stat -c %Y "$LATEST") ) / 3600 ))
  [ "$AGE_H" -le 36 ] || fail "latest backup older than 36h: $LATEST"
else
  fail "no encrypted backup found"
fi
if [ "$FAIL" -ne 0 ]; then
  docker exec -e ALERT_TO="${ALERT_TO:-}" studyflow-integration-1 node -e "const {sendMail}=require('/app/server/src/mail'); const to=process.env.ALERT_TO||process.env.SMTP_USER; if(to) sendMail({to,subject:'学习不通巡检异常 · '+process.env.HOSTNAME,text:'StudyFlow 巡检异常：'+process.env.HOSTNAME+'，请查看 /var/log/studyflow-healthcheck.log'}).then(r=>console.log(JSON.stringify(r))).catch(()=>{})" >/dev/null 2>&1 || true
  if [ -n "${ALERT_WEBHOOK:-}" ]; then
    curl -fsS --max-time 8 -H 'Content-Type: application/json' -d "{\"msg_type\":\"text\",\"content\":{\"text\":\"StudyFlow 巡检异常：$(hostname)，请查看 /var/log/studyflow-healthcheck.log\"}}" "$ALERT_WEBHOOK" >/dev/null 2>&1 || true
  fi
fi
say "done fail=$FAIL disk=${USAGE}% latest_backup=${LATEST:-none}"
exit "$FAIL"
