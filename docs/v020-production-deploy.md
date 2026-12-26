# v0.2.0 生产部署：Docker 核心栈 + 香港 TLS 中转 + 真实域名上线

> 日期：2026-12-26。这是项目路线图最后一项「部署主机运行时实测 + 真实公网域名 HTTPS 上线」的核心栈落地记录；可选的 kkFileView / SRS / LiveKit / RAGFlow / ruoyi-vue-pro 尚未在此部署中启用。

## 1. 部署位置与拓扑

- 部署主机：一台已安装 Docker / Docker Compose v2 的 4C / 4G、约 75G 可用磁盘的服务器（与其它生产服务共享机器，但 StudyFlow 完全独立在 `/opt/studyflow`，独立 compose 项目 `studyflow`、独立卷、独立容器、独立端口）。
- 域名与 TLS：`study.badhope.top` 为工作台主入口；`pc.` / `h5.` / `admin.` / `exam.` 为子域；DNS A 记录与 `*.study` 泛解析指向香港入口机。证书为 Let's Encrypt 多 SAN 证书（`study` + `pc` + `h5` + `admin` + `exam` + `preview`），由香港入口机 Nginx 终结 HTTPS 并自动续期。
- 回源链路：用户 → HTTPS 443 香港 Nginx（TLS 终结，透传 Host 与 `X-Forwarded-Proto: https`）→ 源站主机 80（独立 vhost，仅承接 `study.badhope.top` / `*.study.badhope.top`）→ `127.0.0.1:18088` `gateway-http`（中转源站 HTTP 网关，未知 Host 返回 444）→ 容器网络内各服务。
- 隔离：源站只暴露一个 `gateway-http` 端口给本机 Nginx；MySQL、RustFS、PlayEdu、integration、SurveyKing 的宿主端口全部绑定 `127.0.0.1`（随机化高位端口）；不修改其它生产站点的 Nginx 站点或服务。

## 2. 已运行的容器（compose 服务）

`docker compose --env-file .env --profile core --profile relay up -d --no-build mysql s3-perms s3 playedu ai-engine integration surveyking gateway-http`

| 服务 | 状态 | 说明 |
|---|---|---|
| `mysql` | healthy | MySQL 8.1，初始化 `playedu` + `surveyking` 库；数据在命名卷 `studyflow_mysql-data` |
| `s3` + `s3-perms` | healthy | RustFS S3 兼容对象存储（用于 PlayEdu 媒体上传；控制台与 API 仅本机可达） |
| `playedu` | running | 使用预构建产物制作的轻量镜像 `studyflow-playedu:slim`（本地上传 `playedu-api.jar` + 三端 `dist` + nginx，`-Xmx384m`），避免在生产机重新 Maven/pnpm 构建 |
| `ai-engine` | healthy | StudyFlow 学习引擎 `0.2.0`；接 Astra 免费模型池，实测 75 / 75 可用，回答模型 `deepseek-v4.1-flash-CH` |
| `integration` | running | 自研教学薄层 `0.2.0`，`schemaVersion=1`，全新 32 张 `integration_*` 表 + `learn_event`；`UPLOAD_DIR=/data/uploads` 命名卷 |
| `surveyking` | running | 卷王 v1.13.2；**必须** `PROFILE=mysql` + `SK_DATABASE_INITIALIZED=true`（见第 4 节） |
| `gateway-http` | running | 新 profile `relay` 的源站 HTTP 网关（模板 `deploy/nginx/http-gateway.conf.template`），仅绑定 `127.0.0.1:18088` |
| `kkfileview` | 未启动 | 本次为控制内存占用未启用；compose 默认 `KK_PROHIBIT` 已禁用 CAD 预览；`preview.study.badhope.top` 证书已签发但源站未起，访问为 502 |

## 3. compose / 代码层修复（v0.2.0）

- 新增 `gateway-http` 服务（profile `relay`）与 `deploy/nginx/http-gateway.conf.template`：根域 `${SITE_DOMAIN}` 为工作台主入口（不再出现 `study.study.badhope.top`），`pc/h5/admin/exam/preview/livekit/srs` 子域按上游服务名代理；未知 Host 返回 444；SSE `/api/assistant/` 关闭缓冲；`X-Forwarded-Proto` 透传入口机 HTTPS 标记。
- 部署预检 `scripts/verify-docker-deploy.py` 增加：HTTP 网关模板检查与 nginx 渲染语法测试、根域主入口检查、`KK_PROHIBIT` CAD 禁用断言、`PROFILE=mysql` 与 `SK_DATABASE_INITIALIZED=true` 断言、`.env.example` 变量断言；有 Docker CLI 时用 `--env-file deploy/.env.example --profile core --profile live --profile tls config -q` 校验。
- 版本号 `integration/server` 与 `apps/ai-engine` 统一 `0.2.0`。

## 4. 实际部署中发现并修复的两个真实 Bug

1. **卷王镜像默认回落到内置 H2**：`surveyking/surveyking:v1.13.2` 的 ENTRYPOINT 是 `java -jar /app/surveyking.jar ... --spring.profiles.active=${PROFILE}`，而镜像内置的 profile 是 `h2` / `dev` / `mysql`（并非仓库旧文档里的 `pro`）。缺少 `PROFILE=mysql` 时卷王使用内置 H2，MySQL 库里的 21 张初始化表不会被使用，`/api/system` 只返回 `dbInitialized:false`，导致 integration 拿不到 RSA 公钥、建卷不可用。修复：compose 显式设置 `PROFILE: ${SURVEYKING_PROFILE:-mysql}`，`.env.example` 默认 `SURVEYKING_PROFILE=mysql`。
2. **`sk.database.initialized` 默认 false**：即使切到 MySQL，官方镜像 `/api/system` 仍只返回 `{dbInitialized:false}`（不暴露 `publicKey`）。修复：compose 增加 `SK_DATABASE_INITIALIZED: "true"`。复验 `/api/system` 返回 `publicKey` / `dbInitialized:true`，随后 integration 的 SurveyKing 管理员登录成功。

## 5. 安全加固

- PlayEdu 管理员默认密码 `playedu` 已在首次登录后改为 16 位强密码（大小写 + 数字 + 符号），旧密码实测登录失败；新密码仅记录在私有 `memory-hub/personal/accounts.md`。
- SurveyKing 管理员默认密码 `123456` 通过管理接口改为 16 位强密码（满足 `^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])[a-zA-Z0-9]{8,16}$`），旧密码登录失败；integration 的 `SURVEYKING_ADMIN_PASSWORD` 同步更新并重建容器。
- SurveyKing 自助注册探测：`POST /api/public/register` 返回 `code=1401 注册失败`，未开放注册。
- `SESSION_SECRET`、MySQL root 密码、PlayEdu JWT key、S3 AK/SK 均为随机生成，只存放在部署机 `/opt/studyflow/repo/deploy/.env`（600）；公开仓库只保留 `.env.example`。
- 网关未知 Host 直接 444；除 `gateway-http` 外所有服务端口仅绑定 `127.0.0.1`；HK 入口与源站 vhost 均启用安全响应头。

## 6. 线上验收（2026-12-26）

- `https://study.badhope.top/api/health` → `ok:true, version 0.2.0, schemaVersion "1"`，`codeSandbox` 四语言 available。
- PlayEdu 管理与工作台登录（新密码）→ 成功；工作台识别角色 `teacher`；创建示范班级「Python 程序设计 · 2026 秋季线上班」（id 1）；PlayEdu 创建部门「数据科学系」（id 1）。
- 真实免费模型：`POST /api/assistant/conversations` → 流式消息「请只回答两个字：收到」→ SSE 返回「收到」，模型 `deepseek-v4.1-flash-CH`，随后删除会话清理。
- Playwright 公网巡检：教师 1440×960 与 390×844 的 `#/teacher`、`#/teacher/class/1`、`#/assistant` 零 JS 报错、零 CSP 违规、零横向溢出；`pc.` / `h5.` / `admin.` / `exam.` 子域均 200，无 pageerror。
- 同机 Rubbish 主站健康检查仍 `status: ok / 1.81.88`；宿主可用内存约 1.3–1.6G、8G swap 有富余；部署后持续观察。
- `verify-docker-deploy.py` 静态预检全部通过（含 HTTP 网关 nginx -t、CAD 禁用、SurveyKing profile/初始化断言）；引擎单测 12 / 12。

## 7. 运维与回滚

- 查看状态：`cd /opt/studyflow/repo/deploy && docker compose --env-file .env --profile core --profile relay ps`
- 重启：`docker compose --env-file .env --profile core --profile relay restart`
- 配置在 `/opt/studyflow/repo/deploy/.env`；改配置后 `docker compose --env-file .env --profile core --profile relay up -d --force-recreate <service>`。
- 回滚/清理本部署：只在 `/opt/studyflow` 下 `docker compose ... down`（不加 `-v` 保留数据；确认再处理命名卷 `studyflow_*`），不触碰其它 compose 项目与站点。
- 备份：MySQL 数据卷 `studyflow_mysql-data`、附件卷 `studyflow_integration-uploads`、S3 卷 `studyflow_s3-data`；建议后续接入现有加密备份脚本（`scripts/backup-local.sh` 为本地直跑版，需按容器卷适配）。

## 8. 仍未做 / 边界

- 可选扩展组件 `kkFileView` / `SRS` / `LiveKit` / `RAGFlow` / `ruoyi-vue-pro` 未在此主机运行（内存与需求原因）；对应证书中 `preview` 已签发但服务未起。
- 未建学员（PlayEdu 新建学员要求先上传头像资源）；当前线上只有管理员账号与一个示范班级；PlayEdu 资源上传所需 S3 系统配置需在管理后台「系统设置 → S3 存储」中填入部署机 `.env` 的 S3 参数后即可使用（RustFS 已在运行）。
- 未接入自动备份定时任务与监控告警；香港 Nginx 证书续期沿用宿主现有 certbot 定时任务。
