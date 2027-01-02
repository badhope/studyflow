#!/usr/bin/env bash
# 学习不通线上稳定性巡检（默认 24 小时，每 30 秒探活一次）
# 用法：SOAK_HOURS=24 SOAK_INTERVAL=30 SF_BASE=https://study.badhope.top bash scripts/soak-studyflow.sh
# 结果追加到 $SOAK_LOG（默认 /tmp/studyflow-soak.log）；有失败时退出码非 0。
set -uo pipefail
BASE="${SF_BASE:-https://study.badhope.top}"
BASE="${BASE%/}"
EXPECT="${STUDYFLOW_EXPECT_VERSION:-1.7.0}"
HOURS="${SOAK_HOURS:-24}"
INTERVAL="${SOAK_INTERVAL:-30}"
MAX_SECONDS="${SOAK_MAX_SECONDS:-}"
if [ -z "$MAX_SECONDS" ]; then MAX_SECONDS=$((HOURS * 3600)); fi
LOG="${SOAK_LOG:-/tmp/studyflow-soak.log}"
START=$(date +%s)
FAILS=0
ROUND=0
echo "[$(date -Is)] soak start base=$BASE expect=$EXPECT seconds=$MAX_SECONDS interval=$INTERVAL log=$LOG"
while :; do
  ROUND=$((ROUND + 1))
  NOW=$(date -Is)
  BODY=$(curl -sS --max-time 10 -w '\n%{http_code} %{time_total}' "$BASE/api/health" 2>/tmp/sf_soak_err.$$ || true)
  CODE=$(printf '%s\n' "$BODY" | tail -1 | awk '{print $1}')
  TIME=$(printf '%s\n' "$BODY" | tail -1 | awk '{print $2}')
  JSON=$(printf '%s\n' "$BODY" | sed '$d')
  OK=0
  if [ "$CODE" = "200" ] && printf '%s' "$JSON" | grep -q '"version":"'"$EXPECT"'"' && printf '%s' "$JSON" | grep -q '"ok":true'; then OK=1; fi
  if [ "$OK" = "1" ]; then
    printf '%s ok code=%s time=%ss round=%s\n' "$NOW" "$CODE" "$TIME" "$ROUND" >> "$LOG"
  else
    FAILS=$((FAILS + 1))
    printf '%s FAIL code=%s time=%ss round=%s body=%s err=%s\n' "$NOW" "$CODE" "$TIME" "$ROUND" "$(printf '%s' "$JSON" | head -c 200)" "$(cat /tmp/sf_soak_err.$$ 2>/dev/null | head -c 120)" >> "$LOG"
  fi
  rm -f /tmp/sf_soak_err.$$
  ELAPSED=$(( $(date +%s) - START ))
  if [ "$ELAPSED" -ge "$MAX_SECONDS" ]; then break; fi
  sleep "$INTERVAL"
done
echo "[$(date -Is)] soak done rounds=$ROUND fails=$FAILS log=$LOG"
[ "$FAILS" -eq 0 ]
