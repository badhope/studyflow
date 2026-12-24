#!/usr/bin/env bash
# 不开 Docker 时，本地构建并启动 SurveyKing（内置 H2 文件库）
# 依赖：JDK 11+、Maven 3.9.x（默认读取 ~/.local/tools/apache-maven-3.9.9，可用 MAVEN_HOME 覆盖）
# 用法：bash scripts/run-surveyking-local.sh [端口，默认 1991]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${1:-1991}"
MAVEN_HOME="${MAVEN_HOME:-$HOME/.local/tools/apache-maven-3.9.9}"
MVN="$MAVEN_HOME/bin/mvn"
RUN_DIR="${RUN_DIR:-/tmp/surveyking-run}"
JAR="$ROOT/apps/surveyking/server/api/target/surveyking-v1.13.0.jar"
JAVA_BIN="${JAVA_HOME:+$JAVA_HOME/bin/}java"

if [ ! -x "$MVN" ]; then
  echo "未找到 Maven：$MVN（可用 MAVEN_HOME 指定）"; exit 1
fi

if [ ! -f "$JAR" ]; then
  echo ">> 构建 SurveyKing 服务端 ..."
  (cd "$ROOT/apps/surveyking/server" && "$MVN" -s "$ROOT/deploy/maven-settings.xml" \
      -DskipTests -Dmaven.test.skip=true clean package -B)
fi

mkdir -p "$RUN_DIR"
[ -f "$RUN_DIR/h2-2.1.214.jar" ] || curl -sSL -o "$RUN_DIR/h2-2.1.214.jar" \
  https://maven.aliyun.com/repository/public/com/h2database/h2/2.1.214/h2-2.1.214.jar
[ -f "$RUN_DIR/survey.mv.db" ] || {
  # 仓库自带的 apps/surveyking/scripts/database/survey.mv.db 是 H2 1.4 写格式（write format 1），
  # H2 2.1.214 直接打开会报 Unsupported database file version，这里改为用官方 init-h2.sql 在 H2 2.x 上重新初始化。
  echo ">> 初始化 H2 2.x 数据库（init-h2.sql，含默认管理员 admin / 123456）..."
  "$JAVA_BIN" -cp "$RUN_DIR/h2-2.1.214.jar" org.h2.tools.RunScript \
    -url "jdbc:h2:file:${RUN_DIR}/survey" -user sa -password "" \
    -script "$ROOT/apps/surveyking/server/rdbms/src/main/resources/scripts/init-h2.sql"
}

echo ">> 启动 SurveyKing: http://127.0.0.1:${PORT} （默认 admin / 123456）"
cd "$RUN_DIR"
exec "$JAVA_BIN" -Dloader.path="$RUN_DIR/h2-2.1.214.jar" -cp "$JAR" \
  org.springframework.boot.loader.PropertiesLauncher \
  --server.port="$PORT" --spring.profiles.active=pro \
  --spring.datasource.url="jdbc:h2:file:${RUN_DIR}/survey" \
  --spring.datasource.driver-class-name=org.h2.Driver \
  --spring.datasource.username=sa --spring.datasource.password=