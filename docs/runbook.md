# 运行手册（Runbook）

## 0. 环境要求

- Docker Engine 24+，Docker Compose v2.20+
- 核心栈（mysql + playedu + surveyking + kkfileview）：建议 ≥ 4C / 8G 内存
- 追加 live（srs + livekit）：几乎不额外占内存，主要看带宽
- RAGFlow 单独部署：≥ 4C / 16G 内存、50G 磁盘

## 1. 一键启动核心栈

```bash
cd deploy
cp .env.example .env
# 生产环境务必修改 .env 里的 MYSQL_ROOT_PASSWORD、PLAYEDU_JWT_KEY
docker compose --profile core up -d --build
```

首次启动 PlayEdu 会自己建表（`MigrationCheck` 自动执行），MySQL 首次初始化建 `playedu` 库。

| 入口 | 地址 | 默认账号 |
|---|---|---|
| PlayEdu 管理后台 | http://localhost:9900 | `admin@playedu.xyz` / `playedu` |
| PlayEdu 学员 PC | http://localhost:9800 | 由管理后台创建学员 |
| PlayEdu H5 | http://localhost:9801 | 同上 |
| SurveyKing 卷王 | http://localhost:1991 | `admin` / `123456`（首次登录强制改强密码） |
| kkFileView | http://localhost:8012 | 无登录，REST 预览 |
| PlayEdu API | http://localhost:9700 | — |

## 2. 追加直播能力（SRS + LiveKit）

```bash
cd deploy
docker compose --profile core --profile live up -d
```

| 服务 | 地址 / 端口 | 验证 |
|---|---|---|
| SRS HTTP API | http://localhost:1985/api/v1/versions | 返回 JSON 即成功 |
| SRS 推流 | rtmp://localhost:1935/live/stream | OBS 推流测试 |
| SRS 播放 | http://localhost:8080/live/stream.m3u8 | HLS 可播放 |
| LiveKit 信令 | ws://localhost:7880 | 需要业务侧签发 JWT（key/secret 在 `deploy/livekit.yaml`） |
| LiveKit UDP | 7882/udp，TCP 7881 | 服务器部署需放行安全组 |

> LiveKit 的 `node_ip: 127.0.0.1` 只适合本机演示；服务器部署改公网 IP 或 `use_external_ip: true`，同时替换 `keys` 与关闭 `development`。

## 3. 追加统一网关

```bash
cd deploy
docker compose --profile core --profile gateway up -d
```

- 服务导航页：http://localhost:8088
- 子域名访问（本地 `*.localhost` 自动解析到 127.0.0.1）：
  - `http://study.localhost:8088` → PlayEdu PC
  - `http://h5.study.localhost:8088` → PlayEdu H5
  - `http://admin.study.localhost:8088` → PlayEdu 管理后台
  - `http://exam.localhost:8088` → SurveyKing
  - `http://preview.localhost:8088` → kkFileView
  - `http://livekit.localhost:8088` → LiveKit（需 live profile）
  - `http://srs.localhost:8088` → SRS（需 live profile）

## 4. 可选：单独启动 RAGFlow（AI 知识库）

```bash
cd apps/ragflow/docker
# 修改 .env，避开 80 / 9380 冲突：
#   SVR_WEB_HTTP_PORT=9080
#   SVR_WEB_HTTPS_PORT=9443
#   SVR_HTTP_PORT=9380
#   ADVANCED_SVR_HTTP_PORT / ADMIN_SVR_HTTP_PORT=9381（按 .env 实际键名调整）
docker compose up -d
```

- 访问 http://localhost:9080 ，按官方文档初始化账号与模型（可接 DeepSeek / 通义 / 豆包 OpenAI 兼容接口）。
- 需要 Elasticsearch / MySQL / MinIO / ClickHouse 等一整套依赖，务必给它 16G 内存或单独机器。

## 5. 可选：单独启动 ruoyi-vue-pro（后台脚手架 / 多租户）

```bash
cd apps/ruoyi-vue-pro/script/docker-compose
# 按其 README 准备 .env，然后：
docker compose up -d
```

- 它的后端默认端口 48080，前端 Nginx 默认 80；如与 RAGFlow 冲突，改它自己的 env 或只跑后端。
- 它只提供权限/租户/代码生成底座，不含任何教学业务。

## 6. 本地不开 Docker 的验证方式（SurveyKing）

本环境没有 Docker，已用「源码构建 + 内置 H2 文件库」验证过 SurveyKing 能正常启动（详见 `scripts/run-surveyking-local.sh`）：

```bash
bash scripts/run-surveyking-local.sh
# 约 20 秒后：curl -I http://127.0.0.1:1991/
```

验证记录（2026-12-24）：
- Maven 3.9.9 + OpenJDK 11 构建 `apps/surveyking/server`，`BUILD SUCCESS`
- 产物 `server/api/target/surveyking-v1.13.0.jar`（61.9 MB）
- 启动命令加了 H2 驱动（`h2-2.1.214.jar`，通过 `PropertiesLauncher` 的 `-Dloader.path` 引入），profile=pro，数据文件用仓库自带 `scripts/database/survey.mv.db` 的副本
- 日志 `Started SurveyServerApplication in 5.062 seconds`，`curl http://127.0.0.1:1991/` 返回 HTTP 200
- 说明：源码构建的 jar 未内置前端静态资源（`client/` 需另行构建后放进 `static/`），页面路由 `/` 会返回 500 提示；Docker 镜像自带完整前端。

## 7. 常见问题

| 现象 | 处理 |
|---|---|
| PlayEdu 构建慢 / 拉基础镜像失败 | 它的 Dockerfile 已用阿里云基础镜像 `registry.cn-hangzhou.aliyuncs.com/hzbs/...`，确保服务器可访问阿里云镜像仓库 |
| 8080 端口冲突 | SRS 默认 8080；与 ruoyi 前端或本机其他服务冲突时改 `.env` 的 `SRS_HTTP_PORT` |
| SurveyKing 登录后数据丢失 | Docker 镜像默认 H2 文件在容器内，升级/重建容器前备份 `/surveyking` 或按官方文档切 MySQL |
| 网关子域名打不开 | 确认 `--profile core --profile gateway` 一起启用；浏览器访问时带 8088 端口 |
| 想让 RAGFlow 走网关 | 在 `deploy/nginx/nginx.conf` 复制一个 server 块，`set $upstream http://host.docker.internal:9080;` |
| 前端上传大文件失败 | 网关已放 `client_max_body_size 500m`；PlayEdu 单文件上限 10MB（`application.yml` multipart 配置），按需在源码调整 |