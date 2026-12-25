# deploy · 统一组合部署

| 文件 | 作用 |
|---|---|
| `docker-compose.yml` | 统一组合栈：`core`（mysql/playedu/surveyking/kkfileview）、`live`（srs/livekit）、`gateway`（nginx 8088）、`tls`（生产 HTTPS 网关 80/443） |
| `.env.example` | 全部环境变量样例，复制为 `.env` 后修改 |
| `livekit.yaml` | LiveKit 单机开发配置（端口、key、RTC） |
| `nginx/nginx.conf` | 子域名网关（本地 / 内网 HTTP 8088：study / exam / preview / livekit / srs） |
| `nginx/prod.conf.template` | 生产 HTTPS 网关模板（`${SITE_DOMAIN}` 渲染、80→443、HSTS、证书挂载到 `/etc/nginx/certs`） |
| `nginx/certs/` | 生产证书目录（只放说明，不提交证书与私钥） |
| `mysql/init/20-surveyking.sql` | MySQL 首次启动自动创建 `surveyking` 库、表结构与默认管理员 |
| `nginx/index.html` | 网关默认站点：服务导航页 |
| `maven-settings.xml` | 阿里云 Maven 镜像（构建 SurveyKing / 自研 Java 服务用） |

## 常用命令

```bash
cp .env.example .env

# 核心四件套
docker compose --profile core up -d --build

# 追加直播
docker compose --profile core --profile live up -d

# 追加网关（含服务导航页 http://localhost:8088）
docker compose --profile core --profile live --profile gateway up -d

# 查看状态 / 日志 / 停止
docker compose --profile core --profile live --profile gateway ps
docker compose --profile core --profile live --profile gateway logs -f --tail=100
docker compose --profile core --profile live --profile gateway down
```

> RAGFlow 与 ruoyi-vue-pro 不在本 compose 内，按 `docs/runbook.md` 第 4、5 节单独启动。

## 生产化（v0.0.24）

```bash
# 0. 先做静态预检（无 Docker 也可跑；有 Docker 时会追加 compose config 检查）
python3 scripts/verify-docker-deploy.py

# 1. 准备 .env：至少修改 MYSQL_ROOT_PASSWORD / SESSION_SECRET / SITE_DOMAIN，
#    把泛域名或各子域证书放到 deploy/nginx/certs/fullchain.pem 与 privkey.pem
cp .env.example .env
vi .env

# 2. 启动核心 + 生产 HTTPS 网关（MySQL、SurveyKing、网关均在 core/tls profile）
docker compose --profile core --profile tls up -d --build

# 3. 如果只需要 HTTP 网关（本地 / 内网）
docker compose --profile core --profile gateway up -d --build
```

DNS：给 `SITE_DOMAIN`（如 `study.example.com`）及其 `portal / study / h5 / admin / exam / preview / livekit / srs` 子域配置 A/AAAA 记录（或一条 `*.study.example.com` 泛解析）；HTTP 80 按访问子域跳到自身 HTTPS（未知域名 / IP 回 portal）。SurveyKing 数据存 MySQL（`surveyking` 库），由 `mysql/init/20-surveyking.sql` 首次初始化；本地用 `scripts/init-surveyking-mysql.py` 时同样幂等，重复执行不会清空已有数据（仅 `--force` 重建）。备份见 `scripts/backup-local.sh` 与 `docs/runbook.md`。
