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

> v0.2.0 生产实测：官方 `surveyking/surveyking:v1.13.2` 镜像内置 profile 为 `h2 / dev / mysql`；compose 已固定 `PROFILE=${SURVEYKING_PROFILE:-mysql}` 与 `SK_DATABASE_INITIALIZED=true`，不要改回 `pro` 或 `h2`（否则卷王回落内置 H2，`/api/system` 不返回 `publicKey`，integration 建卷失败）。中转部署使用 `gateway-http`（`--profile relay`），见 `docs/v020-production-deploy.md`。

| 入口 | 地址 | 默认账号 |
|---|---|---|
| PlayEdu 管理后台 | http://localhost:9900 | `admin@playedu.xyz` / `playedu` |
| PlayEdu 学员 PC | http://localhost:9800 | 由管理后台创建学员 |
| PlayEdu H5 | http://localhost:9801 | 同上 |
| SurveyKing 卷王 | http://localhost:1991 | `admin` / `123456`（首次登录强制改强密码） |
| kkFileView | http://localhost:8012 | 无登录，REST 预览 |
| PlayEdu API | http://localhost:9700 | — |
| 学习不通 · AI 学习工作台（含 AI 助手） | http://portal.study.localhost:8088 | 教师 `admin@playedu.xyz` / `playedu`；学员 `zhangsan@example.com` / `student123`（王五 `wangwu@example.com` 有完整待办） |
| 学习不通 AI 助手 | http://portal.study.localhost:8088/#/assistant | 登录后从顶栏「AI 助手」或首页入口进入；默认演示模式，无需模型 Key |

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

## 6. 本地不开 Docker 直跑（2026-12-24 实测通过）

本环境没有 Docker，已用「源码构建 + 本机 MySQL / nginx / Node」把核心链路完整跑通并验收：PlayEdu 三端（admin / pc / h5）+ 后端 API + SurveyKing 题库考试 + 本地 S3 存储 + 8088 统一网关。生产环境仍请用第 1 节的 compose。

### 6.1 依赖

- OpenJDK 17（PlayEdu 必须，路径 `/usr/lib/jvm/java-17-openjdk-amd64`）；SurveyKing 用 JDK 17 也可
- MySQL 8.0，建库 `playedu`，`root@127.0.0.1` 密码与 `DB_PASS` 一致（默认 `playeduxyz`）
- Node 22 + pnpm 11；Maven 3.9.9（配合 `deploy/maven-settings.xml` 阿里云镜像）
- nginx（8088 网关 + 9800 / 9801 / 9900 三端静态托管与 `/api/` 反代）
- 本地 S3：`s3rver`（npm 包）+ 适配层 `scripts/local/s3-adapter.js`

### 6.2 构建命令

```bash
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64 PATH=$JAVA_HOME/bin:$PATH
MVN=~/.local/tools/apache-maven-3.9.9/bin/mvn

# PlayEdu 后端（约 1 分钟，产物 playedu-api/playedu-api/target/playedu-api.jar）
(cd apps/playedu/playedu-api && $MVN -s ../../../deploy/maven-settings.xml -B -Dmaven.test.skip=true package)

# PlayEdu 三个前端（VITE_APP_URL=/api/；三端均带 pnpm-workspace.yaml 的 allowBuilds，pnpm 11 才不会拦截 esbuild/swc 构建脚本）
(cd apps/playedu/playedu-admin && pnpm install --registry=https://registry.npmmirror.com --no-frozen-lockfile && VITE_APP_URL=/api/ pnpm run build)
(cd apps/playedu/playedu-pc   && pnpm install --registry=https://registry.npmmirror.com --no-frozen-lockfile && VITE_APP_URL=/api/ pnpm exec vite build --config vite.local.config.ts)
(cd apps/playedu/playedu-h5   && pnpm install --registry=https://registry.npmmirror.com --no-frozen-lockfile && VITE_APP_URL=/api/ pnpm run build)

# SurveyKing 服务端（产物 server/api/target/surveyking-v1.13.0.jar，内含完整前端静态资源）
(cd apps/surveyking/server && $MVN -s ../../../deploy/maven-settings.xml -B -DskipTests -Dmaven.test.skip=true package)
```

> PC 端 `tsc` 会因依赖版本漂移报 `TS2739`（@ant-design/icons 5.3 与 @types/react 18.3 的类型不匹配），本地预览用仓库内的 `vite.local.config.ts`（仅 react + gzip，跳过 legacy 包与类型检查）执行 `vite build`，不影响运行。

### 6.3 启动步骤

1）MySQL（`sudo service mysql start`）后确保库与账号可用：
```sql
CREATE DATABASE IF NOT EXISTS playedu CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- 为 root@127.0.0.1 设置密码 playeduxyz（或启动 API 时用 DB_PASS 覆盖）
```

2）本地 S3（`s3rver` 监听 9001，适配层监听 9000 对外）：
```bash
mkdir -p .local/s3-data
printf '%s\n' '<CORSConfiguration><CORSRule><AllowedOrigin>*</AllowedOrigin><AllowedMethod>GET</AllowedMethod><AllowedMethod>PUT</AllowedMethod><AllowedMethod>POST</AllowedMethod><AllowedMethod>DELETE</AllowedMethod><AllowedMethod>HEAD</AllowedMethod><AllowedHeader>*</AllowedHeader><ExposeHeader>ETag</ExposeHeader></CORSRule></CORSConfiguration>' > .local/s3-cors.xml
.local/tools/s3rver/node_modules/.bin/s3rver -d .local/s3-data -a 127.0.0.1 -p 9001 --no-vhost-buckets --configure-bucket playedu .local/s3-cors.xml &
S3_PORT=9000 S3_BACKEND_PORT=9001 S3_DATA_DIR=.local/s3-data node scripts/local/s3-adapter.js &
```

3）PlayEdu API（9898，首次启动自动建表）：
```bash
DB_HOST=127.0.0.1 DB_PORT=3306 DB_NAME=playedu DB_USER=root DB_PASS=playeduxyz SERVER_PORT=9898 SA_TOKEN_JWT_SECRET_KEY=studyflow-local-demo-key \
  $JAVA_HOME/bin/java -jar apps/playedu/playedu-api/playedu-api/target/playedu-api.jar &
```
启动后在管理后台「系统设置 → S3存储」或 `PUT /backend/v1/app-config` 写入：
`s3.access_key=S3RVER`、`s3.secret_key=S3RVER`、`s3.bucket=playedu`、`s3.region=us-east-1`、`s3.endpoint=http://127.0.0.1:9000`；可按需设置 `system.name`、`system.pc_url`、`system.h5_url`。

4）SurveyKing（1991）：
```bash
RUN_DIR=$PWD/.local/surveyking-data bash scripts/run-surveyking-local.sh 1991 &
```

5）nginx：把 `deploy/nginx/nginx.conf` 的 `resolver 127.0.0.11` 换成 `127.0.0.1`、`listen 80` 换成 `8088`、上游 `playedu / surveyking / kkfileview / livekit / srs` 换成 `127.0.0.1`，导航页 root 换成 `deploy/nginx`；再按 `apps/playedu/docker/nginx/conf/nginx.conf` 起 9800 / 9801 / 9900 三个静态站（root 指向三个 dist，`/api/` 反代 `127.0.0.1:9898`）。

访问入口：
- 网关导航 `http://127.0.0.1:8088/`
- 学员端 PC `http://study.localhost:8088/`（`zhangsan@example.com / student123`）
- 学员端 H5 `http://h5.study.localhost:8088/`（桌面 UA 会被 H5 按设计跳到 PC 端，需手机 UA）
- 管理后台 `http://admin.study.localhost:8088/`（`admin@playedu.xyz / playedu`）
- SurveyKing `http://exam.localhost:8088/`（`admin / 123456`）

### 6.4 本轮实测结论与修复记录

- **SurveyKing 登录报“错误的用户名和密码” → 已修**：仓库自带 `apps/surveyking/scripts/database/survey.mv.db` 是 H2 1.4 写格式（write format 1），H2 2.1.214 打不开（`Unsupported database file version`），登录 SQL 直接异常并被页面吞成“密码错误”。`scripts/run-surveyking-local.sh` 已改为首次用官方 `server/rdbms/src/main/resources/scripts/init-h2.sql` 在 H2 2.x 上建库（含默认管理员 admin / 123456）。修复后登录成功，首页 / 我的项目 / 题库中心等页面正常，`/` 也不再 500（此前 500 由同一个数据库异常引起）。
- **PlayEdu 无法上传视频 / 图片 → 已补 S3 存储**：PlayEdu 的资源上传只走 S3 协议；compose 原先没有对象存储，且 `minio/minio` 镜像已从 Docker Hub 下架。已在 compose 的 core profile 新增 `s3`（RustFS 1.1.0，Apache-2.0）与 `s3-perms`，并在 `.env.example` 补 `S3_*` 配置。无 Docker 本地用 s3rver + `scripts/local/s3-adapter.js`（补桶 ACL、aws-chunked 解码、ListParts、AbortMultipartUpload）实测跑通：图片上传、15 秒视频分片上传合并、课程挂载、PC / H5 播放全部成功。
- **pnpm 11 构建被拦截 / PC 端 tsc 报错 → 已处理**：三个前端目录新增 `pnpm-workspace.yaml`（`allowBuilds: esbuild / @swc/core / @parcel/watcher / core-js`）；PC 端 `tsc` 报 TS2739 属依赖版本漂移，本地预览改 `vite build`。
- **联调验收（实测）**：管理端新建部门 / 分类 / 学员、上传封面与视频、创建 2 门带章节课程；学员端登录、进入课程、播放视频 15 秒走完后进度回传（`/record`、`/ping`），课程进度变为 100%「已学完」；管理端首页统计、学员列表、课程列表、视频列表均显示真实数据；H5 端「我的」显示学习统计与 1/2 完成；SurveyKing 通过 `exam.localhost:8088` 登录成功。
- **未在本地无 Docker 跑的组件**：kkFileView（需 JDK 21 + LibreOffice，体积大；v0.1.4 默认禁用 CAD 预览以规避 aspose-cad 商用授权）、SRS、LiveKit、RAGFlow、ruoyi-vue-pro（按 compose 对应 profile 在 Docker 环境启动）；RustFS 未在 Docker 环境实测（本机 registry 不可达），本地实测的 S3 能力由 s3rver + 适配层等价验证。

## 7. 常见问题

| 现象 | 处理 |
|---|---|
| PlayEdu 构建慢 / 拉基础镜像失败 | 它的 Dockerfile 已用阿里云基础镜像 `registry.cn-hangzhou.aliyuncs.com/hzbs/...`，确保服务器可访问阿里云镜像仓库 |
| 8080 端口冲突 | SRS 默认 8080；与 ruoyi 前端或本机其他服务冲突时改 `.env` 的 `SRS_HTTP_PORT` |
| SurveyKing 登录后数据丢失 | Docker 镜像默认 H2 文件在容器内，升级/重建容器前备份 `/surveyking` 或按官方文档切 MySQL |
| 网关子域名打不开 | 确认 `--profile core --profile gateway` 一起启用；浏览器访问时带 8088 端口 |
| 想让 RAGFlow 走网关 | 在 `deploy/nginx/nginx.conf` 复制一个 server 块，`set $upstream http://host.docker.internal:9080;` |
| pnpm 11 报 ERR_PNPM_IGNORED_BUILDS | 三端已带 `pnpm-workspace.yaml` 的 allowBuilds；新增依赖需在对应目录补 allowBuilds 后重装 |
| PlayEdu 上传提示“存储配置有问题或存储无法正常访问” | 检查 S3 配置与桶权限：Docker 用 core 的 s3(RustFS)，无 Docker 本地用 s3rver + `scripts/local/s3-adapter.js`，endpoint 在本地填 `http://127.0.0.1:9000` |
| SurveyKing 登录报“错误的用户名和密码” | 删除旧 `survey.mv.db`（H2 1.4 格式）后用 `scripts/run-surveyking-local.sh` 重新初始化（init-h2.sql） |
| 工作台 `portal.study.localhost` 502 / 打不开 | 确认 integration 服务在 9705 运行（`curl http://127.0.0.1:9705/api/health`）；compose 需 `--profile core`（含 `integration`）与 `--profile gateway` 同时启用 |
| AI 助手显示「演示模式」 | 当前引擎以 `AI_MOCK=1` 运行（未接入真实模型）。在 `deploy/.env` 或本地启动环境中设置 `AI_MOCK=0`，再选单模型 `AI_BASE_URL / AI_API_KEY / AI_MODEL`，或免费模型池 `AI_FREE_POOL=1 + AI_BASE_URL / AI_API_KEY`；重启 `ai-engine` 后刷新助手页，状态徽标应变为「免费模型池在线 · 模型名」或「StudyFlow 引擎在线 · 模型名」；可用 `curl -s http://127.0.0.1:3001/api/health` 核对 `ai.mode / ai.mock / ai.configured / ai.pool` |
| 编程题交卷返回 503 或编译异常 | 检查 `GET /api/health` 的 `codeSandbox` 是否四种语言为 `available: true`；本地需安装 `python3 / node / gcc / g++`，Docker 使用 v0.0.28 之后的 `integration` 镜像（已预装 python3 / g++）；若只是代码本身编译错误，学员复盘会显示编译器提示与 `compile_error`，不是服务故障 |
| AI 助手提示「AI 引擎离线」 | 确认 StudyFlow 引擎在 3001 运行（本地 `curl http://127.0.0.1:3001/api/health`，Docker 看 `ai-engine` 容器）；若返回 `status: degraded` 或 `ai.configured: false`，说明真实模式缺少 Key / 模型，补环境变量或改回 `AI_MOCK=1`；确认 integration 的 `AI_ENGINE_URL` 可达（本地 `http://127.0.0.1:3001`，compose 为 `http://ai-engine:3001`）；页面可点「重新检测」。离线时助手不会假装回答，发问会明确提示引擎不可用 |
| AI 助手看不到别的班 / 别的同学数据 | 设计使然：助手只读取当前登录账号权限内的实时学情——学员仅自己的课程 / 任务点 / 作业 / 测验 / 考试 / 成绩，教师仅自己创建班级的概览、预警学员与待批改；会话按 `(角色, 用户 ID)` 归属，跨账号或跨角色访问返回 404，越权指定班级返回 403 |
| AI 助手回答缺少数据 / 像模板 | 演示模式只按平台实时事实做汇总，不替代真实模型讲解；接入真实模型后会结合同一份学情上下文生成更完整的建议。若数据刚更新，助手会实时读取数据库，无需额外同步；请确认提问时选择了正确的「回答范围」班级 |
| 工作台课程封面不显示 | 检查 S3（本地 9000 / compose 的 `s3`）是否正常；工作台通过 `/api/media/:rid` 代理读取封面 |
| 学员扫码后没有自动签到 | 确认学员扫到的链接主机名是手机可访问的地址（`PUBLIC_HUB_URL` 不能是 `127.0.0.1`）；确认该签到仍在有效期内、学员属于该班级；未登录学员需先登录，登录后会自动完成签到 |
| 工作台学员签到提示“签到码无效或已过期” | 签到码区分有效期（默认 5 分钟）且状态须为进行中；教师端「课堂签到」面板可看到剩余时间，过期后重新发起 |
| 手势签到提示“手势不正确，请重新绘制” | 手势由教师在 3×3 九宫格上依次点出 4–9 个不重复点，学员须在班级页按完全相同的顺序点击并提交；接口不会把手势答案下发给学员，请让学员对照投屏或教师端画面绘制；失败后会自动清空，重新按顺序点击即可；同一班级同时只保留一场进行中签到 |
| 定位签到提示超范围 / 无法获取位置 | 学员需允许浏览器获取位置（生产环境须 HTTPS，`localhost` 例外）；范围按教师填写的中心坐标与半径（20–5000 米）用 Haversine 计算，超出时会提示实际距离；前端每次点击都取新坐标（`maximumAge: 0`），若仍漂移可到开阔处重试，或让教师核对坐标 / 放宽半径后重新发起；定位结果可被模拟位置绕过，仅作课堂考勤参考 |
| 投屏端看不到手势 / 定位卡片 | 投屏端 `#/screen/<班级 id>?key=<班级码>` 会根据当前签到 `mode` 自动切换为手势九宫格或定位地点 + 半径，不展示定位中心坐标；若仍显示旧版签到码布局，请确认 integration 服务已更新到 v0.0.10 并刷新投屏页 |
| 学员端看不到「我的分组」 | 需要教师先在班级页「随机分组」卡片按组数或每组人数生成一次分组；学员须在分组后处于班级成员中；学员端只展示最新一次分组并高亮自己所在组，历史记录与删除入口在教师端（最近 5 次） |
| 工作台创建 / 发布考试提示 502（SurveyKing 调用失败） | 确认 SurveyKing 已在 1991（或 compose 的 surveyking 服务）正常运行（`curl http://127.0.0.1:1991/api/system`）；确认 integration 的 `SURVEYKING_URL` 可达、`SURVEYKING_ADMIN_USER/PASSWORD` 与卷王实际管理员密码一致 |
| 学员考试提交提示 502 / 无法判分 | SurveyKing 中对应项目（`integration_exam.project_id`）被删除或服务不可达；可在工作台删除该考试后重建（已有提交时需先清理），并检查 SurveyKing 服务状态 |
| 课堂投屏页提示「投屏口令错误」/ 打不开 | 投屏地址为教师班级页「课堂投屏 ↗」生成的 `/#/screen/<班级 id>?key=<班级码>`，`key` 必须等于该班级当前 6 位班级码（大小写不敏感）；投屏端免登录只读，若班级被删除或 key 错误会显示错误页 |
| 匿名投票为什么看不到「我的选择」和谁投了什么 | 匿名投票按设计不返回 `myVote`、不展示投票人明细，学员端只显示「匿名投票 · 已投票」与各选项票数 / 占比；需要实名结果时发起投票不要勾选「匿名投票」 |
| 抢答提示「抢答已结束」/ 为什么只能抢一次 | 同一班级同时只保留一场进行中抢答，教师发起新抢答会自动结束上一场；同一学员重复点击幂等返回原名次，已结束场次返回 409；请等待教师发起新抢答或由教师结束 / 重新发起 |
| 新建随堂测验选题库抽题报错「题库当前只有 N 道题」 | 抽题数量不能超过当前班级题库题量；先到教师班级页「班级题库」添加题目，或把「随机抽取」改小；抽题在发布时生成试卷快照，之后改题库不影响已发布测验 |
| 随堂测验还能重答时看不到正确答案与解析 | 设计如此：只要学员还有剩余作答机会（且测验进行中），接口不下发答案与解析，刷新也不会泄露；次数用尽后自动进入答案解析视图，展示规范选项顺序、正确答案、你的选择与解析。若为「不限次数」，需要教师点「结束测验」后学员才能看到答案解析 |
| 多选题保存题库 / 测验时报错「至少保留 1 个错误选项」或「至少选择 2 个正确答案」 | 多选题至少填写 3 个非空选项，至少勾选 2 个正确项，且至少保留 1 个错误干扰项（可把 D 留空作为占位，提交时会过滤空选项）；编辑后满足条件即可保存 |
| 学员第 4 次提交随堂测验返回 409 | 该测验设置了作答次数上限（1 / 2 / 3 / 5 次，另有 0=不限）；次数用尽后只能查看最近一次答卷与解析，不能再次提交；需要重考可由教师新建测验或改用不限次数 |
| 界面字太小 / 找不到某个卡片 | v0.0.12 起默认正文 16px / 行高 1.75、主按钮 46px 高；教师班级页与学员班级页的功能卡已分到「教学与作业 / 课堂互动 / 学员与学情」或「学习与作业 / 课堂互动 / 签到与提示」三个页签，页面会记住你上次停留的页签。若仍看到旧版密集界面，请强刷（Ctrl / Cmd + Shift + R）确认 `app.css` 与 `app.js` 为最新 |
| 随堂测验的提交按钮不见了 / 挡住题目 | v0.0.12 起测验提交栏从吸底改为文档流，位于最后一道题的下方；手机端成绩卡改为纵向排布。向下滚动到题目末尾即可看到「提交第 N 次试卷」，不会再遮挡题干或选项 |
| 作业附件选择按钮变成中文了，文件怎么选 | v0.0.12 起隐藏浏览器原生 `Choose Files`，改为「＋ 选择文件」按钮；点击按钮仍可一次选择多个文件（最多 3 个，白名单与大小限制不变），选中后文件名与大小会在下方回显 |
| 作业附件上传失败 / 提示不支持的文件类型 | v0.0.11 限制：每次最多 3 个附件，单个不超过 10MB、合计不超过 20MB；支持 `.pdf / .doc / .docx / .xls / .xlsx / .ppt / .pptx / .txt / .md / .csv / .zip / .rar / .7z / .png / .jpg / .jpeg / .webp / .gif`，拒绝 `.exe / .html / .svg` 等可执行或脚本类型与空文件。前端和后端都会校验，修改限制需同步调整 `integration/server/src/index.js` 的 `MAX_FILE_SIZE / MAX_TOTAL_UPLOAD / MAX_FILES_PER_SUBMIT / ALLOWED_UPLOAD_EXTS` 与 `integration/web/app.js` 的 `HW_*` 常量 |
| 下载作业附件返回 403 / 404 | 403 表示无权限：教师只能下载自己班级的附件，学员只能下载本班教师参考附件或自己的提交附件（不能下载同学附件，也不能跨班下载）；请确认登录账号与班级归属。404 表示记录不存在或磁盘文件已被清理（如重交替换、删除作业）；可用 `curl -b cookie jar http://127.0.0.1:9705/api/files/<id>` 复验 |
| 学员重交后旧附件不见了 / 为什么旧附件下载 404 | 重交时如果选择了新附件，会整体替换上一次的提交附件并删除旧记录与旧文件（避免遗留垃圾文件），旧下载地址随之 404；如果只修改文字而不选新附件，原附件会保留。界面会在重交表单中明确提示「选择新附件后将替换上面的附件；不选择则保留原附件」 |
| 作业附件存在哪里 / 如何备份 | 元数据在 MySQL `integration_file`，文件本体在 `UPLOAD_DIR`（本地默认 `integration/server/uploads`，Docker compose 固定 `/data/uploads` 并挂载 `integration-uploads` 命名卷）。备份需同时覆盖 MySQL 与上传目录，二者缺一不可；`integration/server/uploads/` 已加入 `.gitignore`，不会进 Git 仓库 |
| 前端上传大文件失败 | 网关已放 `client_max_body_size 500m`；PlayEdu 单文件上限 10MB（`application.yml` multipart 配置），按需在源码调整 |

## 8. 学习不通工作台与 AI 助手（本地直跑）

前置：按第 6 节启动 MySQL / PlayEdu API(9898) / 本地 S3(9000) / nginx(8088)，再写入演示数据。**AI 助手只依赖 MySQL、integration 与 StudyFlow 引擎，不依赖 SurveyKing**；要跑正式考试时再启动 SurveyKing(1991)：

```bash
python3 scripts/seed-demo.py   # 幂等：部门 / 分类 / 图片 / 视频 / 学员 / 课程（需要 requests、Pillow、ffmpeg）
```

### 8.1 启动 StudyFlow 学习引擎（v0.0.15 重构，v0.0.17 免费模型池，端口 3001）

源码位于 `apps/ai-engine`（由原 SciFlow 学习助手改造思路重构为轻量实现，保留 MIT LICENSE 与 NOTICE）。**无构建步骤、直接依赖 Express 5 与 `eventsource-parser`、无 SQLite 数据卷**，Node 22 安装依赖后直接运行：

```bash
cd apps/ai-engine
npm install --omit=dev --registry=https://registry.npmmirror.com
AI_MOCK=1 HOST=127.0.0.1 PORT=3001 \
  nohup /opt/nodejs/22/bin/node src/server.js > /tmp/ai_engine.log 2>&1 &
curl -s http://127.0.0.1:3001/api/health
```

启动日志出现 `[学习不通 AI] 引擎已启动: http://127.0.0.1:3001 （本地演示模式）` 即可，通常 1 秒内就绪。引擎只监听 `127.0.0.1:3001`，由 integration 内网调用，浏览器不直连；Docker compose 的 `ai-engine` 服务同样不映射宿主端口（容器内通过 `ALLOW_INSECURE_BIND=1` 监听 0.0.0.0）。

接入真实模型有两种方式：

- **单模型**：`AI_MOCK=0` + `AI_BASE_URL` + `AI_API_KEY` + `AI_MODEL`（国内 OpenAI 兼容接口均可，默认豆包火山方舟 `https://ark.cn-beijing.volces.com/api/v3`）。
- **免费模型池（v0.0.17）**：`AI_MOCK=0` + `AI_FREE_POOL=1` + `AI_BASE_URL` + `AI_API_KEY`（不需要固定 `AI_MODEL`）；引擎默认从 `AI_BASE_URL` 的 origin + `/api/pricing` 读取免费模型（可用 `AI_PRICING_URL` 覆盖），按 `AI_FREE_PREFER` 与启发式顺序尝试，额度用完 / 限流 / 超时 / 不可用时自动换下一个。可选：`AI_FREE_FALLBACK_MODELS`、`AI_POOL_STATE_FILE`、`AI_POOL_MAX_ATTEMPTS`、`AI_ATTEMPT_TIMEOUT_MS`、`AI_POOL_DEADLINE_MS`、`AI_POOL_REFRESH_MS`。真实 Key 只写本机私有环境变量，不要写进仓库或日志。

未配置 Key / 模型时 `/api/health` 返回 `status: degraded` 与 `ai.configured: false`，平台会显示「AI 引擎离线」，提问明确返回「AI 模型尚未配置」，不会假装回答。修改代码后运行 `node --test` 跑引擎自测（12 项：配置、输入规整、演示网关、动作提案提示、消息组装、真实模型 SSE、HTTP 接口、未配置报错，以及 4 项免费池筛选 / 冷却 / 切换测试）。

### 8.2 启动 integration 服务（Node 22 + MySQL，默认端口 9705）

```bash
cd integration/server
npm install --omit=dev --registry=https://registry.npmmirror.com
PORT=9705 SESSION_SECRET=studyflow-hub-local-secret \
  DB_HOST=127.0.0.1 DB_PORT=3306 DB_NAME=playedu DB_USER=root DB_PASS=playeduxyz \
  PLAYEDU_API=http://127.0.0.1:9898 S3_PUBLIC_ENDPOINT=http://127.0.0.1:9000 \
  PUBLIC_HUB_URL=http://portal.study.localhost:8088 \
  SURVEYKING_URL=http://127.0.0.1:1991 SURVEYKING_ADMIN_USER=admin SURVEYKING_ADMIN_PASSWORD=123456 \
  AI_ENGINE_URL=http://127.0.0.1:3001 \
  nohup node src/index.js > ../../.local/logs/integration.log 2>&1 &
curl -s http://127.0.0.1:9705/api/health
```

网关：`deploy/nginx/nginx.conf` 已新增 `portal.study.localhost -> integration:9705`（本地 `.local/nginx/gateway.conf` 对应 `127.0.0.1:9705`），重载 nginx 后访问：

- 工作台：`http://portal.study.localhost:8088/`
- 学习不通 AI 助手：`http://portal.study.localhost:8088/#/assistant`（顶栏「AI 助手」或首页「问 AI 助手 →」进入）
- 学员：`zhangsan@example.com / student123`（李四 `lisi@example.com`、王五 `wangwu@example.com` 同密码）
- 教师：`admin@playedu.xyz / playedu`

首次启动会在 `playedu` 库自动创建 **32 张 `integration_*` 表**（含 `integration_schema_meta`）与 `learn_event`，写入 `schema_version=1`。**v0.1.3 起只支持全新结构，不再执行任何旧库迁移 / 补列 / 回填；检测到旧 `integration_*` 表但无 `integration_schema_meta` 会直接拒绝启动**，升级前需备份数据并清空旧 `integration_*` 与 `learn_event` 后重建。`GET /api/health` 返回 `version` 与 `schemaVersion`；生产环境（`NODE_ENV=production`）必须设置至少 32 位随机 `SESSION_SECRET`，示例或默认值会拒绝启动。环境变量见 `deploy/.env.example` 的 `INTEGRATION_*` / `PUBLIC_*_URL` / `SURVEYKING_ADMIN_*` / `AI_ENGINE_URL` / `AI_*`；`PUBLIC_HUB_URL` 用于生成签到二维码链接（学员手机要能访问）；`SURVEYKING_URL` 为 integration 访问 SurveyKing 的地址（本地 `http://127.0.0.1:1991`，Docker compose 已内置 `http://surveyking:1991`），`SURVEYKING_ADMIN_USER` / `SURVEYKING_ADMIN_PASSWORD` 必须与 SurveyKing 实际管理员账号密码一致（本地 `admin` / `123456`，首次登录若在卷王改过密码需同步修改），否则建卷 / 发布返回 502；`UPLOAD_DIR` 为作业附件落盘目录（本地默认 `integration/server/uploads`，Docker compose 固定 `/data/uploads` 并用 `integration-uploads` 命名卷持久化）；`AI_ENGINE_URL` 为 StudyFlow 学习引擎地址（本地 `http://127.0.0.1:3001`，Docker compose 为 `http://ai-engine:3001`）。 v0.0.28 起编程题代码沙箱无需新增环境变量：本地主机需在 `PATH` 提供 `python3`、`node`、`gcc`、`g++`（`prlimit` 可选）；`integration` Docker 镜像已预装 `python3 g++ util-linux util-linux-misc`；可用 `GET /api/health` 的 `codeSandbox` 或教师登录后 `GET /api/code-languages` 核对语言可用性；若修改命令路径可用 `CODE_SANDBOX_PYTHON / CODE_SANDBOX_GCC / CODE_SANDBOX_GPP` 覆盖。v0.0.30 题库难度无需新增环境变量：`integration_question` 启动时幂等补 `difficulty` 列（旧题默认 `medium`）。

v0.0.4 课堂互动：教师班级页发起签到后，面板右侧出现签到二维码（`${PUBLIC_HUB_URL}/?signin=<签到码>`），学员手机扫码直达并在登录后自动签到；「随堂测验」卡片可新建单选测验（默认 60 分及格，发布后自动生成「测验及格」任务点），学员在工作台或班级页作答提交后立刻出分；「学情预警」卡片按 任务点 40% + 签到 30% + 进度 30% 计算综合分并给出预警名单。

v0.0.5 作业 / 投票 / 讨论：教师班级页新增「作业」「主题讨论」卡片与右侧「课堂投票」卡片。发布作业时自动生成「作业及格」任务点，学员工作台出现「作业待完成」横幅，进入整页作业页文字作答（批改前可反复重交），教师在「批改 / 查看」弹窗打分（0–100 整数）和写评语，达到及格线任务点自动完成；投票为单选、一人一票，投完即时显示票数占比与「我的选择」；主题讨论师生均可发帖与回复，教师可在讨论弹窗底部删除整帖（级联删回复）。作业 / 投票已有参与记录时不允许删除，只能结束或重新开放。

v0.0.6 正式考试（SurveyKing 引擎）：教师班级页「正式考试」卡片 →「新建考试」建卷弹窗（单选 / 多选 / 判断，分值、解析；课程 / 及格线 / 限时 / 时间窗；默认绑定「考试及格」任务点）。创建时 integration 自动登录 SurveyKing 建卷（`mode=exam`），发布同步项目状态；学员首页出现「正式考试待完成」横幅，进入整页考试页看须知 → 倒计时作答（服务端计时，≤60 秒红色脉冲，归零自动交卷）→ 交卷由 integration 调 SurveyKing `saveAnswer` 真实判分 → 即时出成绩单与逐题复盘（正确答案 / 你的选择 / 解析）。教师在「成绩 / 试卷」弹窗看统计、每生成绩、标准答案与解析，可重置某生重考；已有提交不可删除。工作台内师生无需 SurveyKing 账号。

v0.0.7 考试增强：建卷弹窗新增「简答题」题型（题干 / 分值 / 参考答案 / 解析），全简答考试完全本地托管不建 SurveyKing 项目，混合卷只把客观题交 SurveyKing 判分。学员交卷含简答题时显示「待批改 · 客观题 X 分」，不展示参考答案与解析；作答页监听切屏（页面隐藏 / 窗口失焦），头部显示「已切屏 N 次」并提示。教师在班级页「成绩 / 试卷」弹窗（可按 `待批改 N` / `含简答 N` 标签识别）逐题填写简答题得分并「保存批改 / 更新批改」，总分、及格状态与任务点即时联动，弹窗右上「导出成绩 CSV」可下载单场成绩（UTF-8 BOM，含未交卷 / 待批改、切屏次数、逐题得分）。班级有正式考试时学情卡自动切换四维权重（任务点 30% + 签到 20% + 进度 20% + 考试 30%），新增「考试平均分」与学员行「考试」列，待批改考试不计入平均分并标注「+待批改」。切屏仅记录不强制交卷；无新增环境变量，启动自动幂等迁移 `integration_exam.project_id` 可空与考试提交 / 计时新列。

v0.0.8 课堂互动增强 II：投票构造器新增「匿名投票」开关，匿名投票只展示各选项票数与占比，不返回 `myVote` / 不显示「我的选择」，学情事件不记录所选选项；主题讨论支持点赞（教师与学员 ID 隔离）、教师置顶与设为精华，列表按置顶 → 精华 → 最新排序；教师班级页「课堂抢答」卡片可发起题目（同一班同时只保留一场进行中）、实时榜单每 2 秒刷新、可结束 / 删除（有参与禁删），学员首页顶部与班级页出现抢答卡片，点击「抢答！」按事务提交顺序获得名次（重复点击幂等返回原名次）；教师班级页右上「课堂投屏 ↗」打开免登录只读大屏 `/#/screen/<班级 id>?key=<班级码>`，每 2 秒轮询展示签到码与二维码 / 出勤、抢答榜、最新投票、随堂测验统计与置顶 / 精华讨论；公开投屏接口校验 key=班级码且不返回班级码 / 成员隐私字段。启动自动建 3 张新表并幂等迁移 `integration_poll.anonymous`、`integration_discussion.pinned / essence`，无新增环境变量。

v0.0.9 课堂组织增强：教师「课堂签到」卡片新增「签到方式」下拉（数字签到码 / 手势签到 / 定位签到）。手势模式在 3×3 九宫格依次点选 4–9 个不重复点后发起；定位模式填写地点名、半径（20–5000 米）与经纬度（可点「使用我当前的位置」读取浏览器坐标）后发起。同一班发起新签到会自动结束上一场，三种方式均生成 4 位签到码；进行中面板与投屏端按方式显示手势九宫格或地点 + 半径，出勤名单标注 `张三（手势）`、`李四（22m）`。学员首页与班级页出现对应签到横幅：手势在班级页九宫格绘制并提交（≥4 点启用提交，错误手势自动清空重绘），定位点击「定位签到」调用浏览器 Geolocation 并校验半径，超出范围提示实际距离。教师班级页新增「随机分组」卡片：可按组数（2–20 且不超过人数）或每组人数（2–20）随机分组、可填写标题，组间人数差 ≤1；保留最近 5 次分组记录并可删除；学员班级页「我的分组」卡片高亮自己所在组与成员。无新增环境变量，启动自动建 `integration_group_set` 并幂等迁移签到方式 / 定位 / 签到记录字段。

v0.0.10 随堂测验 2.0：教师班级页「班级题库」卡片可添加 / 编辑 / 删除单选、多选、判断题（选项 2–6 个、解析可选，多选至少 3 个非空选项、≥2 个正确且至少留 1 个干扰项）。新建随堂测验弹窗支持「手动出题 / 题库随机抽题」双 tab：手动模式每题可选单选 / 多选 / 判断并填解析；题库模式填写随机抽取数量（1–题库题量），发布时随机抽题并保存试卷快照，且可叠加手动题。测验设置新增「作答次数」（仅 1 次 / 最多 2 / 3 / 5 次取最高 / 不限次数取最高）与「选项乱序」；开启后每名学员的选项排列独立且刷新稳定。学员作答页按题型渲染单选 radio、多选 checkbox、判断 radio；提交后立即判分并显示第 N 次分数、最高分与作答历史，还有剩余次数时显示「再答一次（第 N 次）」且全程不展示正确答案与解析；次数用尽（或教师结束测验）后进入答案解析视图，恢复规范选项顺序并标注正确答案 / 你的选择与解析。教师端测验列表展示题型构成、作答规则、已交卷人数、累计作答次数、平均最高分与及格人数；学员班级页显示「已作答 N 次，最高 X 分」「再答一次（第 N 次）」或「查看答卷」。演示班已内置 4 题题库与「Python 基础随堂测验 · 多题型」（4 题、3 次取最高、选项乱序，张三 2 次最高 100、李四 1 次 50、王五待作答）。无新增环境变量，启动自动建 `integration_question`、`integration_quiz_attempt` 并幂等迁移 `integration_quiz.max_attempts / shuffle_options` 与旧答卷回填。


v0.1.4 许可证合规收口：kkFileView 4.1.0 默认 `cad.conversionmodule=1` 会调用 aspose-cad（商用需授权），compose 与 `deploy/.env.example` 新增 `KK_PROHIBIT` 默认包含全部 CAD 扩展名（`exe,dll,dat,dwg,dxf,dwf,iges,igs,dwt,dng,ifc,dwfx,stl,cf2,plt`），由 kkFileView `DownloadUtils` 在下载/预览前拦截；只有已购买 aspose-cad 授权才可移除 CAD 扩展名。`apps/playedu` 的 4 处本地构建改动已补 `MODIFIED` 备注；部署预检脚本会用 `.env.example` 运行 `docker compose --profile core --profile live --profile tls config -q` 并断言 CAD 被禁用。v0.0.11 作业附件：教师「发布作业」弹窗新增「作业附件（选填）」，最多选 3 个文件（单个 ≤10MB、合计 ≤20MB），已选列表即时显示文件名、类型标签与大小；发布后在学员作业页「作业要求」卡片、教师「批改 / 查看」弹窗中展示附件 chips，点击即下载原文件名。学员提交表单新增「作答附件（选填）」：可只写文字、只传附件或两者都传（至少一项）；提交后表单切换为重交模式并回显「上次提交的附件」，只改文字不选新附件会保留原附件，选择新附件则替换并删除旧附件；教师批改弹窗按学员展示提交附件（仅附件提交显示「未填写文字内容，仅提交附件。」），批改后锁定提交但师生仍可下载。作业列表显示「作业附件 N」「我的附件 N」；提交栏改为文档流，避免长表单下遮挡文件选择器。新增 `GET /api/files/:id` 鉴权下载；`integration/server/uploads/` 不入库；本地上传目录默认 `integration/server/uploads`（可用 `UPLOAD_DIR` 覆盖），Docker compose 用 `integration-uploads` 卷。演示班已内置「Python 函数与文件操作实验（含附件）」（教师 2 个附件：指导书 PDF + 报告模板 DOCX；张三提交报告 DOCX + 运行截图 PNG 并批改 90 分；李四仅提交 ZIP 待批改；王五未提交）。

v0.0.12 舒展阅读与班级工作区：工作台默认正文字号放大到 16px、行高 1.75，次级说明 14px、卡片标题 22px、页面标题 38px；主按钮最小高 46px（登录 52px）、小按钮 38px、输入框 48px，手机端主按钮 44px；配色对比度调深并补 `:focus-visible` 焦点环。教师班级页顶部显示 4 项概览（班级学员 / 待批改（作业 + 考试）/ 需要关注 / 任务点平均完成率），下方拆成「教学与作业」「课堂互动」「学员与学情」三页签；学员班级页拆成「学习与作业」「课堂互动」「签到与提示」三页签，进行中的签到横幅仍固定显示在页签上方。页签状态用 `sessionStorage` 记忆（`xt-tab-teacher-<班级 id>` / `xt-tab-student-<班级 id>`），支持左右方向键切换，点击页签自动滚到页签栏下方，切页或路由跳转统一回到页首。教师首页动态 12 → 8 条、班级页动态 20 → 12 条；作业附件选择器改为中文「＋ 选择文件」按钮，随堂测验提交栏由吸底改为文档流（位于最后一道题之后，不再遮挡题目）；手机端测验成绩卡纵向排布、附件文件名完整换行、页签一行三项、概览「其余 N 人」收起、课程封面加载失败自动回退标题。投屏端仅基础字号调到 15px，保持大屏密度。本轮只改 `integration/web/app.css` 与 `integration/web/app.js`，无新增环境变量、表结构或依赖；验收见 `docs/readability-and-interaction-acceptance.md`（48 项接口 / 静态资源断言 + 67 项 Playwright 检查，19 张 `hub-v12-*.png` 截图）。

v0.0.13 正式更名与 AI 助手：平台正式命名为「学习不通」，工作台标题为「学习不通 · AI 学习工作台」；SciFlow 合入 `apps/sciflow` 并改造为学习助手引擎（双角色学习提示词、`platformContext` 注入、学习场景演示兜底、品牌更名）；integration 新增 `integration_ai_conversation` / `integration_ai_message`、会话 CRUD、按当前账号权限聚合的实时学情上下文（学生只读自己，教师只读自己班级）、SSE 流式代理与会话落库，新增 `SCIFLOW_URL`；前端新增 `#/assistant` 页（对话列表 / 新建 / 删除、回答范围班级切换、4 个快捷提问、流式逐字回答、轻量 Markdown、停止生成、演示 / 离线状态）并在顶栏与学员 / 教师首页加入口，桌面端助手掌满视口剩余高度、输入区完整可见，手机 390px 无横向溢出。默认 `AI_MOCK=1` 本地演示，配置 `AI_BASE_URL / AI_API_KEY / AI_MODEL` 切换真实模型；验收见 `docs/ai-assistant-acceptance.md`。

v0.0.14 教师效率与学情闭环：教师班级页「学情预警」卡新增「提醒预警学员（N）」与每行「提醒」按钮，发送弹窗可自定义 ≤300 字提醒（留空按该学员预警原因自动生成）；学员首页新增「老师提醒」卡（未读优先、单条「知道了」与「全部已读」），教师端显示最近提醒的已读 / 未读状态；未读提醒注入学生 AI 助手上下文（最多 5 条），演示网关可直接回答「老师有什么提醒？」。作业批改弹窗新增勾选列（默认仅勾未批改）、统一分数与评语批量批改；作业卡与正式考试卡各新增「成绩汇总 CSV」导出（UTF-8 BOM + CRLF，中文附件名）；新建正式考试弹窗可从班级题库多选加入并自动预填题干 / 选项 / 答案 / 解析。无新增环境变量，启动自动建 `integration_reminder`（第 27 张集成表）；验收见 `docs/teacher-efficiency-acceptance.md`。

v0.0.15 深度重构 StudyFlow 引擎与开源仓库继承：`apps/sciflow`（700+ 文件、NestJS + SQLite + 科研 Agent / 沙箱 / 桌面与 Web 端）重构为 `apps/ai-engine`（14 个文件、6 个源码文件约 650 行、零第三方依赖、无构建），启动从约 36 秒降到 1 秒内；保留 `/api/health`、`/api/chat`、`/api/chat/stream` 协议并补强输入规整、真实模型超时 / 中断、健康检查不暴露 Key、未配置模型降级；演示网关改为读取完整学情段（修复旧版空行截断漏事实）；平台环境变量 `SCIFLOW_URL` 改为 `AI_ENGINE_URL`，compose 服务改为 `ai-engine` 并移除 SQLite 卷；工作台文案统一为「StudyFlow 学习引擎」；`badhope/sciflow` 更名 `badhope/studyflow`，完整继承星标 / Fork，`main` 与标签替换为学习不通平台；验收：`node --test` 7/7、`/tmp/api_v15.py` 16/16、v0.0.14 API 58/58 + E2E 64/64、v0.0.13 API 63/63 全部通过。
v0.0.16 AI 教师动作提案与二次确认：教师在 `#/assistant` 可直接说「给王五发提醒，提醒他补齐任务点」「给预警学员发一条学情提醒」「把作业《用循环打印九九乘法表》待批改的提交统一打 85 分，评语：步骤清楚，继续保持」「帮我用班级题库拟一份随堂测验草稿，4 道题，选项乱序，3 次取最高」。平台先确定性解析并生成待确认方案卡片（摘要、对象、内容 / 分数评语 / 题目与规则），助手回复只解释方案、不声称已执行；教师点「确认执行」才写库，点「取消」或超过 24 小时不改任何数据。新增第 28 张集成表 `integration_ai_action`；表随启动自动创建，无新增环境变量；结果链接指向 `#/teacher/class/<id>`，动作绑定班级后顶部「回答范围」与参考标签自动同步。验收见 `docs/teacher-ai-actions-acceptance.md`。

v0.0.17 StudyFlow 免费模型池：设置 `AI_MOCK=0`、`AI_FREE_POOL=1`、`AI_BASE_URL`、`AI_API_KEY` 后，引擎自动读取中转站公开定价接口中的免费模型（默认 5 分钟刷新），按 `AI_FREE_PREFER` 与启发式顺序调用；遇到额度用完 / 限流 / 超时 / 403 / 404 / 5xx / 空回复等自动切换下一个，失败模型按错误类型冷却并可选落盘到 `AI_POOL_STATE_FILE`；全部模型冷却时如实提示最早重试时间。SSE 先发 `{model,switched,attempts}`，平台把实际模型写入消息 `meta.model`，助手页显示「免费模型池在线 · 模型名」与当前可用 / 总数，流式切换时消息头同步更新；手机端状态徽标可换行，不再横向溢出。验收见 `docs/free-model-pool-acceptance.md`。

v0.0.22 错题重练组卷与导出：错题本新增第 30 张表 `integration_wrong_practice`，可按待攻克 / 全部错题、知识点与题量随机组卷（最多 30 道，选项重排），独立重练页 `#/student/wrong-practice/<id>` 作答 / 交卷判分 / 逐题解析 / 答对题一键掌握；错题本与重练卷 CSV 导出（UTF-8 BOM）。
v0.0.23 错题本闭环与薄弱知识点趋势：新增第 31 张表 `integration_wrong_removal`，错题可手动移除（再次做错自动恢复），重练记录支持分页与删除；学员错题本「知识点掌握进度」与教师班级页「学员与学情 · 薄弱知识点」按测评事件展示答对率与近 5 次走势。验收见 `docs/wrongbook-closure-weak-kp-acceptance.md`。

v0.0.29 AI 自定义出题扩展到编程题：教师在 `#/assistant` 按行输入含编程题的自定义题目，例如「1. 编程题：读入两个整数并输出它们的和 语言：python 测试用例：2 3 => 5；10 20 => 30 参考答案：print(...)」，语言支持 Python / JavaScript / C / C++，测试用例最多 6 组（`输入 => 输出` 或 `输入：…，输出：…`，支持 `\n` / `\t` 转义与空输入），可选 `限时：800ms`（200–5000 ms）与 `内存：128MB`（32–512 MB）；含编程题或明确要求正式考试时，助手生成「创建正式考试草稿」待确认卡片，教师点「确认生成考试草稿」后才写入班级页正式考试草稿（客观题同步 SurveyKing、绑定考试任务点，默认总分 100、及格线 60、1 次作答，不自动发布），无编程题的自定义出题仍生成随堂测验草稿；非法语言 / 测试用例格式错误 / 缺期望输出 / 越界 / 超过 6 组给中文提示且不写库。无新增表 / 迁移 / 环境变量；验收见 `docs/v29-ai-code-question-acceptance.md`。

v0.0.30 题库难度与正式考试抽题筛选：班级题库添加 / 编辑题目新增「难度」下拉（简单 / 中等 / 困难，旧题默认中等），题库列表与教师试卷展示难度标签；新建正式考试弹窗的「随机抽题」面板新增「限定知识点」「限定难度」，切换后各题型「匹配 N 题」实时更新，无匹配题型自动禁用，提示条显示筛选条件与合计；未填写内容的空白手动题目块会自动忽略，只做随机抽题也能直接保存。接口 `drawRules[]` 支持可选 `knowledgePoint` / `difficulty`，候选不足返回含筛选条件的中文 400；无新增表 / 环境变量，`integration_question` 启动时幂等新增 `difficulty` 列；验收见 `docs/v30-exam-draw-filters-acceptance.md`。

v0.1.1 外部生态替换：`integration/web/vendor/` 随仓库分发 `marked` 与 `DOMPurify`（含 LICENSE，无需构建）；`integration/server` 新增 npm 依赖 `helmet / csv-stringify / cookie / content-disposition`（`npm install --omit=dev` 会自动安装）；`GET /api/health` 返回 `version: 0.1.1`；助手 Markdown 走 marked + DOMPurify，CSV 导出走 csv-stringify，安全响应头走 helmet（含严格 CSP，页面不再使用内联事件），Cookie / 下载文件名走 cookie / content-disposition；验收见 `docs/v011-ecosystem-replace.md`。

v0.1.2 深度生态替换：`integration/server` 新增依赖 `jsonwebtoken / dayjs / geolib / seedrandom / sanitize-filename / compression / express-rate-limit / eventsource-parser`（`npm install --omit=dev` 自动安装）；`apps/ai-engine` 新增唯一依赖 `eventsource-parser`（本地启动前先 `npm install --omit=dev`，Docker 已更新自动安装）；前端本地 vendor 新增 `dayjs` 与 `eventsource-parser`（`app.js` 改为原生 ES Module，浏览器直接 `import`）。会话改为标准 HS256 JWT（升级后旧登录 Cookie 失效一次，重新登录即可）；时间统一按北京时间 `+08:00` 解析；选项乱序使用 `seedrandom`，上线后按新顺序重排一次；登录接口增加 20 次 / 15 分钟失败限流（返回 429 与 `RateLimit` 头）；`/app.js` 与 JSON 启用 gzip，`/api/assistant/*` 流式接口不压缩；`GET /api/health` 返回 `version: 0.1.2`。验收见 `docs/v012-deep-ecosystem.md`。

v0.1.3 全新 schema 与去兼容：删除全部旧版自动迁移 / ALTER / 回填代码，最终表结构合并进 CREATE TABLE；新增 `integration_schema_meta` 版本守卫；旧 `userId` 阅卷载荷、旧测验 submission 回退、旧路径 SPA 入口与双字段兼容全部删除；本地工作目录 / compose 项目名 / 默认密钥统一为 `studyflow`；`deploy/docker-compose.yml` 强制要求 `INTEGRATION_SESSION_SECRET`；新增 `/api/*` JSON 404、非法 JSON 400、请求过大 413、`SIGTERM/SIGINT` 优雅退出；验收与重建步骤见 `docs/v013-fresh-schema.md`。

v0.1.0 全面检查与体验优化：`GET /api/health` 增加 `version`（`0.1.0`）；5 处 CSV 导出统一带 UTF-8 BOM、CRLF、`Cache-Control: private, no-store` 与中文文件名回退；隐藏 `X-Powered-By`，统一 `X-Content-Type-Options: nosniff`、`Referrer-Policy: same-origin`、`X-Frame-Options: SAMEORIGIN`；500 错误统一返回「服务器内部错误，请稍后重试」并只在服务端日志记录细节；前端合并重复字母 / 题型常量、删除死代码、放大品牌副标题与角色标记 / 返回链接 / 任务点删除按钮，AI 助手欢迎区格式说明收进可展开详情。无新增表 / 迁移 / 环境变量；验收见 `docs/v010-audit-polish.md`。

### 8.3 生产化：SurveyKing MySQL、HTTPS 与备份（v0.0.24）

- **SurveyKing 改用 MySQL**：
  - Docker：`deploy/docker-compose.yml` 的 `mysql` 挂载 `deploy/mysql/init`，自动创建 `surveyking` 库并导入表结构与默认管理员；`surveyking` 服务通过 `SPRING_DATASOURCE_URL= jdbc:mysql://mysql:3306/surveyking?...` 连接 MySQL。
  - 本地（无 Docker）：`python3 scripts/init-surveyking-mysql.py --password <DB_PASS>` 初始化 `surveyking` 库；脚本默认幂等，库内已有表就跳过（不会覆盖已有考试数据），只有显式 `--force` 才重建；然后 `SURVEYKING_DB=mysql DB_PASS=<DB_PASS> RUN_DIR=$PWD/.local/surveyking-data bash scripts/run-surveyking-local.sh 1992` 启动 MySQL 版 SurveyKing（默认 H2 版仍可用 `bash scripts/run-surveyking-local.sh 1991`）。
- **HTTPS 与域名**：`deploy/.env` 设置 `SITE_DOMAIN`、`TLS_CERT_DIR`，把证书放到 `deploy/nginx/certs/fullchain.pem` 与 `privkey.pem`；`docker compose --profile core --profile tls up -d` 使用 `gateway-tls` 渲染 `deploy/nginx/prod.conf.template`（80 按访问子域跳回自身 443，未知域名 / IP 回 portal；TLS1.2/1.3、HSTS、8 个子站）。本地 HTTPS 自测可参照 `.local/nginx/https.conf`（自签证书 + 8443）。
- **备份**：`BACKUP_PASSPHRASE='至少8位口令' DB_PASS=<DB_PASS> bash scripts/backup-local.sh`，输出 `.local/backups/studyflow-backup-<时间>.tar.gz.enc`（AES-256-CBC / PBKDF2 200000 次）与 `.sha256`；包含 `playedu` / 可选 `surveyking` 的 MySQL 导出、作业附件、SurveyKing H2 旧数据、nginx 与部署配置、AI 引擎环境配置；默认保留最近 7 份。恢复解密：
  `openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in <backup>.tar.gz.enc | tar xzf -`，再导入 `db/playedu.sql` 并还原 `uploads/`。
- **部署预检**：`python3 scripts/verify-docker-deploy.py` 检查 compose / MySQL 初始化 / SurveyKing MySQL / HTTPS 模板 / SITE_DOMAIN 配置，并用本机 nginx 对模板做渲染语法检查；若本机有 Docker 会追加 `docker compose config -q`。当前执行环境未安装 Docker，因此 compose 运行时实测与真实公网域名上线需在部署主机执行。

快速路径：教师登录 → 新建班级 → 添加学员 → 添加课程（PlayEdu 课程库）→ 设为任务点（某课时视频 / 整门课）→ 发起课堂签到（数字签到码 / 手势 / 定位）→ 随机选人 / 随机分组 → 在「班级题库」添加单选 / 多选 / 判断题 → 发布随堂测验（手动出题或题库随机抽题，可设作答次数与选项乱序）→ 在班级题库给题目标知识点 / 难度 → 发布作业（可带参考附件）/ 发起投票（可匿名）与讨论（可点赞、置顶、精华）/ 发起抢答 / 点击「课堂投屏 ↗」投屏 / 新建并发布正式考试（可从题库按知识点 / 难度筛选随机抽题，含简答时阅卷并导出 CSV）→ 打开 AI 助手让教师确认执行学情提醒、批量评分、小测草稿或含编程题的正式考试草稿；学员登录 → 按横幅输入签到码 / 到班级页绘制手势 / 点击定位签到 → 看到抢答横幅立即抢答 → 进入班级查看「我的分组」→ 完成随堂测验（可多次作答取最高，次数用尽查看解析）→ 「去学习」跳 PlayEdu PC 看完视频 → 回工作台完成作业（文字 + 附件提交、可重交换附件）、投票、讨论与正式考试 → 任务点自动变绿。完整验收记录见 `docs/integration-acceptance.md`、`docs/classroom-interaction-acceptance.md`、`docs/assignment-poll-discussion-acceptance.md`、`docs/surveyking-exam-acceptance.md`、`docs/exam-subjective-integrity-acceptance.md`、`docs/classroom-interaction-ii-acceptance.md`、`docs/classroom-organization-acceptance.md`、`docs/quiz-bank-and-retake-acceptance.md`、`docs/homework-attachments-acceptance.md` 与 `docs/readability-and-interaction-acceptance.md`，验收截图含 `docs/screenshots/hub-v11-*.png`、`docs/screenshots/hub-v12-*.png`、`docs/screenshots/hub-v16-*.png` 与 `docs/screenshots/hub-v17-*.png`；接口一览见 `integration/README.md`。

v0.3.0 教师首页课程中心改版：教师登录后的首页改为学习通式「左侧导航 + 顶部搜索 + 我的班级（课程封面卡 / 新建班级 / 开课准备 1/3）+ 课堂工具（发起签到、发布测验、布置作业、课程资料、发起讨论、班级成员、学情统计、AI 助教）+ 课堂纪事 + AI 面板」。工具通过 `#/teacher/class/<id>?tab=teach|interact|learn&focus=signin|quiz|homework|course|discussion|member|analytics` 深链直达对应班级页签与卡片，处理完自动清除查询参数；未绑定课程时测验 / 作业给出前置提示。班级搜索支持名称 / 学期 / 班级码，班级码可复制，新建班级在页内展开；AI 面板与快捷问法会将问题带入助手输入框；教师 overview 的课堂纪事过滤 `login` 事件。手机端提供顶栏搜索、4×2 工具宫格、底部四项导航与账号抽屉。无新增环境变量 / 表结构 / 依赖；验收见 `docs/v030-teacher-home-redesign.md`。

### 8.4 v0.4.0 线上扩展部署：香港 SRS、RustFS 虚拟主机、kkFileView 与安卓 APK

- **香港 SRS（生产直播）**：源站不再运行 SRS 容器。香港入口机 `/opt/studyflow-srs/` 放置 SRS 6 二进制与 `srs.conf`（仓库 `deploy/srs.conf`），systemd 服务 `studyflow-srs.service`（仓库 `deploy/systemd/studyflow-srs.service`），监听公网 `1935/tcp`、本机 `127.0.0.1:1985` 与 `127.0.0.1:18081`；UFW 放行 `1935/tcp`。香港 Nginx 站点 `studyflow-srs` 将 `https://srs.study.badhope.top` 反代到 `127.0.0.1:18081`，不要重复添加 `Access-Control-Allow-Origin`（SRS 已自带）。源站 `.env` 设 `SRS_PUBLIC_RTMP_URL=rtmp://<香港入口IP>:1935/live` 与 `PUBLIC_SRS_URL=https://srs.study.badhope.top`，SRS 的 `on_publish` 回调公网 `https://study.badhope.top/api/srs/on_publish`。
- **国际/公网 S3 桶与 PlayEdu 上传**：源站 compose 的 `s3` 服务设置 `RUSTFS_SERVER_DOMAINS=${S3_SERVER_DOMAINS:-s3.study.badhope.top}`（`RUSTFS_REGION=us-east-1`）；证书 SAN 与香港中转 / 源站网关需覆盖 `playedu.s3.study.badhope.top`；RustFS 桶策略只允许匿名 `s3:GetObject` 访问 `playedu/images/*`（课程封面 / 头像），视频仍私有。PlayEdu 管理后台 S3 配置 `endpoint=https://s3.study.badhope.top`、`bucket=playedu`、`region=us-east-1`。
- **kkFileView**：compose `kkfileview` 设置 `KK_JAVA_OPTS=-Xms128m -Xmx384m`，`PUBLIC_PREVIEW_URL=https://preview.study.badhope.top`；先启动 `kkfileview` 并确认 `preview.` 证书有效，再重建 integration。
- **安卓 APK**：`cd android && ./build.sh`（需要 Android SDK build-tools 34.0.0 / platform android-35、Java 编译工具与本地签名 keystore；签名密码通过 `ANDROID_KS_PASS` / `ANDROID_KEY_PASS` 环境变量传入，keystore 私有不入库）；产物复制到 `integration/web/download/studyflow-android.apk` 后重建 integration 即上线 `/download/studyflow-android.apk`。未提供 iOS IPA（需 macOS / Xcode）。
- **验收**：`docs/v040-android-live-resources-acceptance.md`。

### 8.5 v0.5.0 班级群聊、未读提醒与 PWA 离线壳

- **表结构**：启动自动建 `integration_chat_message`（班级群消息，`class_id + id` 索引）与 `integration_chat_read`（用户已读游标），无需手工迁移；`schemaVersion` 仍为 1。
- **群聊接口**：`GET /api/classes/:id/chat?afterId=&limit=`、`POST /api/classes/:id/chat`、`POST /api/classes/:id/chat/read`，均需登录并按班级归属（教师）或成员（学员）校验；消息最长 1000 字，单次拉取最多 100 条。
- **前端**：教师班级页「课堂互动」与学员班级页「课堂互动」新增班级群聊卡片（3 秒轮询，隐藏页签不轮询不写已读）；首页未读提醒与 `?tab=interact&focus=chat` 深链；资源中心 `#/resources` 增加分类筛选与关键词搜索（4 类 23 个官方入口）。
- **PWA**：`/sw.js` 仅缓存同源静态壳资源，`/api/` 与 `/download/` 不缓存；`index.html` 加 iOS 主屏幕 meta，manifest 加 3 个快捷方式；HTTPS 下浏览器自动注册 Service Worker，离线时回退 `index.html`。
- **验收**：`docs/v050-chat-pwa-resources.md`；线上 `GET /api/health` 返回 `0.5.0` / `schemaVersion 1`。

### 8.6 v0.6.0 内置课程中心

- **入口**：`https://study.badhope.top/#/learn`（游客免登录）；登录后全局顶栏「内置课程」、教师首页侧栏 / 手机账号抽屉「内置课程中心」、学员首页快捷入口；登录页提供「不登录先逛逛内置课程 →」。
- **内容**：`integration/web/builtin-courses.js` 本地打包 3 门 10 节原创图文课（Python 零基础起步 4 节 / 用 AI 学会学习 3 节 / 数据分析第一课 3 节），每节含正文、示例代码、关键点和 2 道即时自测。
- **进度**：保存在浏览器 `localStorage`，键为 `studyflow_builtin_progress_v1_<role>_<id>`（游客为 `_guest`）；不写入服务端，不新增数据库表。
- **AI 联动**：登录后每节「问 AI 助教这一课 →」通过 `sessionStorage('studyflow_ai_prefill')` 把课程名、节名、关键点带入助手输入框。
- **PWA**：Service Worker 缓存升级 `studyflow-v0.6.0-1` 并预缓存 `/builtin-courses.js`；manifest 增加「内置课程」快捷方式。
- **验收**：`docs/v060-builtin-courses.md`；线上 `GET /api/health` 返回 `0.6.0` / `schemaVersion 1`。

### 8.7 v0.7.0 深度学习核心课 · 知识图谱 · 用户分析

- **公开入口**：`https://study.badhope.top/#/learn/deep-learning`（深度学习核心课，7 节 / 15 知识点）。
- **个人分析**：学员登录后访问 `https://study.badhope.top/#/analysis`；教师登录后同一路由显示班级用户分析（需要教师有班级）。
- **新增表**：`integration_builtin_progress`（自动建表，`user_id + course_id` 联合主键，`progress_json` 保存 `{done, visited, quiz, last}`，schemaVersion 保持 1）。
- **新增接口**：`GET/POST /api/learn/progress`、`GET /api/learn/profile`、`GET /api/teacher/classes/:id/learning-analysis?courseId=deep-learning`；未登录 401、非法课程标识 400、学员越权 403、班级不存在 404。
- **同步策略**：本地 localStorage 即时保存；登录用户每次完成 / 自测 / 访问变更时 POST 云端；进入 `#/learn` 页面时从云端拉取并按「完成与访问取并集、自测正确数取较大值」合并。游客仅本地保存。
- **掌握规则**：课时标记学完 + 该节自测全部答对 = 已掌握；访问过 / 部分答对 / 学完但自测未全对 = 学习中；否则未开始。教师班级图谱以「≥60% 参与学员掌握」记为已掌握颜色。
- **PWA**：Service Worker 缓存版本 `studyflow-v0.7.0-2`，预缓存 `/builtin-courses.js`、`/app.js`、`/app.css`。
- **验收与文档**：`docs/v070-deep-learning-graph-analysis.md`；线上 `GET /api/health` 应返回 `0.7.0` / `schemaVersion 1`。

### 8.8 v0.8.0 真实 WebGL 3D 知识星图与夜间天文台

- **页面范围**：`#/learn`（课程中心 3D 神经网络星云主视觉）、`#/learn/deep-learning`（3D 课程知识星图）、`#/learn/<course>/<lesson>`（深色玻璃阅读器）、`#/analysis`（学员 / 教师 3D 学习分析）。这些页面自动挂 `body.theme-observatory`，离开后移除。
- **前端资源**：`hero-orb.js`（v0.18.0 起替代旧 `star-map.js`，只保留主页星球；课程 / 分析页用 `tutor-3d.js` 统一星盘与 `vendor/three-orbit-controls.js`），`vendor/three.module.min.js`（Three.js r160 MIT，附 `three.LICENSE`），`assets/nebula-bg.webp`（AI 生成无文字星云背景贴图），`docs/design/mockups-v080/`（四张设计示意图）。
- **交互验收点**：真实 3D 节点点击（Raycaster）、拖拽旋转、滚轮 / 双指缩放、自动旋转 / 放大 / 缩小 / 重置视角、点击关联节点、节点悬浮标签、详情联动「进入这一课 / 问 AI 助教」；切页自动释放 WebGL 上下文。
- **WebGL 回退**：`--disable-webgl` 或动态 import 失败时，星图舞台显示 15 个可点击知识点列表（仍可联动详情），控制按钮隐藏；课程中心显示 CSS 发光球回退。
- **PWA**：v0.18.0 起缓存 `studyflow-v0.18.0-1`，预缓存 `/hero-orb.js`、`/rand.js`、`/vendor/three.module.min.js`、`/vendor/three-orbit-controls.js`、`/vendor/seedrandom.min.js`、`/vendor/escape-html.esm.js`、`/assets/nebula-bg.webp` 等（旧 `star-map.js` 已删除）。
- **验收与文档**：`docs/v080-3d-star-map-observatory.md`；线上 `GET /api/health` 应返回 `0.8.0` / `schemaVersion 1`；headless Playwright 需加 `--enable-webgl --use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`（真实浏览器无需）。

### 8.9 v0.9.0 深度学习交互可视化实验室

- **模块**：`integration/web/dl-viz.js`（导出 `DL_LABS`、`mountDeepLearningViz`、`disposeDeepViz`），无外部依赖；样式在 `app.css` 的 `v0.9.0` 区块。
- **入口**：深度课课时阅读器 `#/learn/deep-learning/<0-6>` 标题下方「交互可视化实验室」卡；课程详情页 `#/learn/deep-learning` 的「7 个可以动手拖的实验」入口条。
- **7 个实验**：01 神经元与激活函数 / 02 损失函数与反向传播 / 03 优化器对比 / 04 CNN 卷积实验室 / 05 注意力热力图 / 06 训练循环模拟器 / 07 混淆矩阵与阈值（详见 `docs/v090-dl-visual-labs.md`）。
- **清理**：路由切换 / 课时重绘时自动 `disposeDeepViz()` 清 interval / timeout / RAF / window 监听；新增可视化时务必用 `baseHelpers` 注册。
- **PWA**：Service Worker 缓存 `studyflow-v0.9.0-1`，PRECACHE 含 `/dl-viz.js`。
- **验收与文档**：`docs/v090-dl-visual-labs.md`；线上 `GET /api/health` 应返回 `0.9.0`；公网 Playwright 50/50。


### 8.10 v0.19.0 前端能力生态升级

- **TensorFlow.js**：`integration/web/vendor/tf.min.js`（4.22.0，Apache-2.0）驱动 `dl-toolbox.js` MLP 训练场；`vendor/tf.min.js` 含两处 CSP 兼容补丁（移除 core-js Node `require` 探测、regenerator 回退改用 `globalThis`），升级 vendor 时需复核严格 CSP `script-src 'self'` 下 `window.tf` 是否可用。
- **CodeMirror 6**：`integration/web/vendor/codemirror.bundle.js`（esbuild IIFE，`window.StudyFlowCodeEditor`）；挂载学员考试 `.exam-code-text` 与教师题库 `[data-code-ref]`，隐藏 textarea 实时同步；路由 / 弹窗关闭自动销毁（`state.codeEditors`）。
- **highlight.js**：`integration/web/vendor/highlight.min.js`（11.13.0）高亮 `.learn-code`、AI `pre.ai-code` 与代码复盘；CSS 令牌变量区分浅色代码块与深色代码块。
- **ECharts**：`integration/web/vendor/echarts.min.js`（6.1.0）+ `integration/web/charts.js`；学员分析页 `#ana-charts`（雷达 + 环形图），教师分析页 `#teacher-charts`（章节掌握率 + 学员进度对比）；`route()` / 切换班级自动 `disposeAnalysisCharts()`。
- **PWA**：缓存名 `studyflow-v0.19.0-1`，PRECACHE 30 条，新增 `/charts.js` 与 4 个新 vendor（tf / highlight / echarts / codemirror）。
- **验收与文档**：`docs/v019-frontend-ecosystem.md`；线上 `GET /api/health` 应返回 `0.19.0` / `schemaVersion 1`；生产真实域名冒烟 15 / 15；截图见 `docs/screenshots/v19/`。


### 8.11 v0.20.0 深度学习课程深造

- **KaTeX**：`integration/web/vendor/katex/`（0.19.4，含 CSS 与 20 个 woff2 字体）；`learnInline()` 保护行内代码与 `$…$` / `$$…$$`；`renderAiMarkdown()` 在 marked 解析前保护 `$…$` / `$$…$$` / `\(…\)` / `\[…\]`，仅对 `.ai-msg.assistant .ai-bubble` 渲染公式。
- **课程代码在线运行**：`POST /api/learn/run-code`（登录用户，20 次/分钟限频，代码 ≤5000 字、stdin ≤2000 字、默认 3s 最大 5s）。沙箱默认 env 增加 `OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1`，否则 NumPy 在 `prlimit` 下导入会卡死；生产容器已 `apk add py3-numpy`（2.5.5），PyTorch / transformers 等未安装，前端对 `No module named` 给出本地运行提示。
- **3D Bloom**：`sf-postfx.js` + `vendor/three-addons/`（Three.js r160 官方 EffectComposer / UnrealBloomPass / OutputPass）；`hero-orb.js` / `tutor-3d.js` / `dl-scenes.js` 桌面端（≥760px、非 coarse、≥4 核）启用，手机端不加载 addon。vendored `UnrealBloomPass.js` 的 `blendMaterial` 使用 CustomBlending（RGB One/One，alpha Zero/One）保持透明画布背景。
- **PWA**：缓存名 `studyflow-v0.20.0-1`，PRECACHE 64 条（新增 KaTeX JS/CSS/20 字体、three-addons 11 条、`/sf-postfx.js`）。
- **验收与文档**：`docs/v020-study-deepening.md`；线上 `GET /api/health` 应返回 `0.20.0` / `schemaVersion 1`；生产真实域名冒烟 12 / 12；截图见 `docs/screenshots/v20/`。


### 8.12 v0.21.0 AI 导师课程知识库检索（RAG）

- **依赖**：`integration/server` 新增 `minisearch@^7.3.0`（MIT）；生产 `studyflow-integration` 镜像需同步 `/app/server/node_modules/minisearch` 与 `server/package*.json`，AI 引擎 `context.js` 的 `MAX_CONTEXT_CHARS` 由 14000 调到 15500。
- **检索**：`src/course-search.js` 从 `web/builtin-courses.js` 建档（4 门课 118 个片段：导语 / 小节 / 本节要点 / 自测解析），中文二元分词 + 英文 / 代码标识符整词与子词切分，过滤疑问词；`buildStudentTutorBlock` 调用 `retrieveCourseContext(courseId, query, { focusNode, lesson, previousQuery })`，把 1~3 段原文（整块 ≤1600 字）附到平台上下文；追问检索不到时沿用上一轮学员问题，再兜底聚焦课时导语 / 要点。
- **SSE / 落库**：`POST /api/assistant/conversations/:id/messages` 首个 `meta` 事件带 `references`（`courseId / lesson / lessonTitle / heading / kind / anchor / preview`）；助手消息落库 `meta.references`，历史接口原样返回；不新增表 / 字段 / 迁移 / 环境变量。
- **前端**：助手气泡下方 `render` 引用卡片，点击 `#/learn/<courseId>/<lesson>?sec=<anchor>`；课时页小节 `data-learn-anchor="intro|sec-N|keypoints|quiz"` 在 180ms / 900ms 即时定位，`.is-cited` 绿色边框 + 脉冲高亮。
- **测试**：`integration/server` `npm test`（7 项课程检索单测）；`apps/ai-engine` `npm test` 已改为直接执行 `node test/engine.test.js`（规避 Node v22.24 `node --test` 子进程 IPC 偶发错误），应稳定 12 / 12。
- **上线验证**：`GET /api/health` → `0.21.0 / schemaVersion 1`；`/sw.js` 缓存名 `studyflow-v0.21.0-2`（64 条）；生产冒烟 `prod_v21_smoke.py` 10 / 10；`prod_v20_smoke.py` 回归 12 / 12；详验收与截图见 `docs/v021-course-rag.md`。
- **部署踩坑**：AI 引擎容器默认以 `node` 用户运行，root 所有的 `src/context.js` 覆盖需 `docker exec -u 0 studyflow-ai-engine-1 sh -c "tar -xzf ..."`；integration 容器为 root 直接解包。


### 8.13 v0.22.0 开源对标学习：导师记忆 / 自测误解反馈 / 注意力五步

- **新增模块**：`integration/server/src/learner-memory.js`（L1/L2/L3 学习记忆纯函数）、`integration/web/dl-attention.js`（注意力 5 词 4 维教学向量与真实 softmax 计算）。SW 预缓存新增 `/dl-attention.js`，缓存名 `studyflow-v0.22.0-3`（65 条）。
- **新增接口**：`GET /api/assistant/memory?classId=&refresh=1`（学员本人；教师需 `classId` + `studentUid` 且在班级成员内）；`/api/assistant/tutor` 返回 `memory`；AI 对话上下文自动注入 `## 导师长期记忆` 块（最多 800 字左右，附证据标题，不含内部编号）。
- **课程自测**：深度学习 7 课 14 题自带 `optionFeedback`；答错后显示选项误解反馈并禁用该选项，可「看完整解析」，最终选对才记入 `setLessonQuiz`；无 `optionFeedback` 的课程保持原行为。
- **注意力实验**：`dl-viz.js` 第 5 课五步（输入 / Q/K/V / 缩放点积 / Softmax / 加权输出），`dl-scenes.js` 的 3D 注意力光束改读同一份权重并通过 `sf-attention-sync` 事件同步 query 与步骤；切页时双向清理监听。
- **验收与文档**：`docs/v022-open-source-learning-plan.md`、`docs/v022-open-source-benchmark.md`、`docs/v022-open-source-learning.md`；线上 `GET /api/health` 应返回 `0.22.0` / `schemaVersion 1`；`npm test`（integration 12 / AI 引擎 12）；生产 Playwright 43 / 43；截图 `docs/screenshots/v22/`。参考仓库仅存本地 `_open-source-refs/`，不入公开仓。


### 8.14 v0.23.0 全量吸收：Transformer / CNN / Notebook / 知识追踪 / 课程块 / 课堂互动

- **前端新增/扩展**：`dl-attention.js` 多头/残差/FFN/采样；`dl-viz.js` 第 5 课 Transformer 全链路 + 第 4 课 CNN 手算/ReLU/池化；`dl-scenes.js` 第 5 课 3D 层块与阶段时间线；`dl-toolbox.js` MLP 螺旋/高斯/特征/L2/batch/测试集；`tutor-3d.js` 力导向布局 + 搜索聚焦；`notebook-lab.js` 第 6 课多单元格 Notebook；`classroom-extras.js` 课堂白板/举手/竞赛；`app.js` / `app.css` 教师课程块编辑器与学员补充块、掌握路径/知识追踪卡片、自测提示。
- **新增接口**：`/api/student/knowledge-tracing`、`/api/student/mastery-path`、`/api/teacher/classes/:id/knowledge-tracing`；`/api/classes/:id/whiteboard`（GET/PUT）、`/api/classes/:id/hands`、`/api/student/classes/:id/hands`、`/api/student/classes/:id/hands/lower`、`/api/teacher/classes/:id/hands/:handId/handle`；`/api/teacher/course-blocks/:courseId/:lessonIdx`（GET/PUT）、`/api/teacher/course-blocks/:courseId/:lessonIdx/versions/:versionId/restore`、`/api/learn/course-blocks/:courseId/:lessonIdx`；`/api/teacher/classes/:id/competitions`（GET/POST）、`/api/teacher/competitions/:id/close`、`/api/student/classes/:id/competition`、`/api/student/classes/:id/competitions/:cid/answer`。
- **新增表**：`integration_course_block`、`integration_course_block_version`、`integration_whiteboard`、`integration_hand_raise`、`integration_competition`、`integration_competition_answer`（全部 `CREATE TABLE IF NOT EXISTS`）。
- **验收**：`integration/server npm test` 18 / 18，`apps/ai-engine npm test` 12 / 12；生产 Playwright `test_v23.py` 59 / 59；`docs/v023-superset-acceptance.md`；线上 health `0.23.0 / schemaVersion 1`；SW `studyflow-v0.23.0-1`（67 条）。新增模块均为原创实现，无 AGPL/GPL 代码。

### 8.15 v0.24.0 全量吸收第二轮：边界项补齐与错误修复

- **Transformer**：`dl-attention.js` 新增 `attentionMatrix()`、`transformerForward(qIdx, causal, layers=1)`、`sampleNextWord()`、`autoregressiveSample()`；2D 实验第 2 步展示 5×5 注意力矩阵热力图，层数可选 1–3，新增自回归采样序列；3D 阶段条点击派发 `sf-transformer-jump` 同步 2D 步骤。
- **CNN / MLP**：`dl-cnn.js` 为真实 TinyCNN 前向（双卷积 3×3 → ReLU → 2×2 最大池化 → 展平 18 → 全连接 4 类 → Softmax），第 4 课实时显示 4 类概率与池化图；`dl-toolbox.js` MLP 训练场新增 1–3 隐藏层与数据噪声。
- **知识追踪**：`knowledge-tracing.js` 新增 `buildChronologicalRows` / `fitLogisticRows` / `evaluateTemporal`（70/30 时间切分，返回 AUC / 准确率 / Brier；样本不足返回原因与协议）；API 仍为 `/api/student/knowledge-tracing`、`/api/student/mastery-path`、`/api/teacher/classes/:id/knowledge-tracing`，响应 `version` = `v0.24.0`。
- **Notebook**：`notebook-format.js` 负责 nbformat 4.5 导入导出；`notebook-lab.js` 支持 Markdown 单元（marked + DOMPurify）与导出 / 导入 `.ipynb`（保留 outputs / execution_count / 语言）。
- **课程块**：`course-blocks.js` 新增 `quiz` 块；`validateCourseLesson()` 改为严格用 `courseOptions()` 校验，未知课程返回 400；学员课时页可答随堂小测并看解析。
- **课堂竞赛**：`competition.js` 规范化单选 / 多选 / 判断（answer 可为下标或数组），选项用位掩码存 `integration_competition_answer.option_idx`；学员 GET 返回最近一场（含 closed），多选请求支持 `optionIdxs`。
- **分组讨论**：新增 `integration_breakout`、`integration_breakout_message` 两张表；`GET /api/classes/:id/breakout`、`POST /api/teacher/classes/:id/breakouts`、`GET /api/teacher/classes/:id/breakouts`、`POST /api/classes/:id/breakout/:bid/messages`、`POST /api/teacher/breakouts/:id/close`；班级页「课堂互动」新增 `?tab=interact&sec=breakout`。
- **星图**：`tutor-3d.js` 新增 `toggleDrag` / `setDragMode` / `getDragMode` / `getNodePosition`；三处星图工具栏加「拖动节点」。
- **验收**：`integration/server npm test` 25 / 25，`apps/ai-engine npm test` 12 / 12；生产 Playwright `test_v24.py` 69 / 69；`docs/v024-superset-acceptance.md`；线上 health `0.24.0 / schemaVersion 1`；SW `studyflow-v0.24.0-1`（69 条预缓存）；18 张实拍 WebP 在 `docs/screenshots/v24/`。无新增 npm 依赖，无 AGPL/GPL 代码复制。


### 8.16 v1.1.0 新能力部署与运维（2026-12-30）

- **新增 npm 依赖**（`integration/server`）：`@aws-sdk/client-s3`、`@aws-sdk/lib-storage`、`web-push`；容器内 `/app/server/node_modules` 必须随部署同步。
- **代码沙箱强隔离**：`deploy/docker-compose.yml` 的 integration 服务增加 `security_opt: ["seccomp:unconfined"]` 与 `CODE_SANDBOX_USE_NAMESPACES=1`、`CODE_SANDBOX_REQUIRE_ISOLATION=1`、`CODE_SANDBOX_TOTAL_MAX_MS=30000`。部署后执行：
  `docker exec studyflow-integration-1 node /app/server/sandbox-security-check.js`
  预期 18 项全过、模式 `userns+pid+net+ipc+uts+prlimit`；`/api/health` 的 `codeSandboxIsolation` 如实显示模式。脚本不执行真实 fork 炸弹，通过 `resource.getrlimit` 读取 NPROC/CPU/FSIZE/AS 验证。
- **附件对象存储（F1）**：`.env` 设 `FILE_STORAGE_DRIVER=s3`、`S3_ENDPOINT_INTERNAL=http://s3:9000`、`S3_ACCESS_KEY` / `S3_SECRET_KEY` / `S3_BUCKET=playedu`、`S3_REGION=us-east-1`、`S3_FORCE_PATH_STYLE=1`、`S3_FILE_PREFIX=studyflow/files`；`CLASS_STORAGE_QUOTA_MB`（默认 500）、`UPLOAD_RATE_LIMIT_PER_MIN`（默认 20）。旧附件迁移：`node scripts/migrate-files-to-s3.js --dry-run` → 实跑 → `--verify`；回滚：`--rollback`（保留本地副本）。预览短链走 `/api/files/:id/preview`（302 到 `/api/public/files/:id?exp=&token=`），下载走 `/api/files/:id`（attachment）。
- **Web Push（G2）**：可选在 `.env` 设 `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT`；未设时首次使用自动生成并存 `integration_push_config`（不入代码仓）。`PUSH_SCHEDULER=1`、`PUSH_SCHEDULER_INTERVAL_MS=600000`；通知中心提供订阅 / 退订 / 免打扰偏好 / 测试发送。`/api/push/status` 查看订阅数与偏好。
- **签到防代签（E4）**：`GESTURE_WINDOW_SEC`（默认 25，范围 10–60）；手势挑战存 `integration_signin_challenge`，教师签到详情返回 `anomalyRejects`（统计 `signin_location_reject`）。
- **健康检查**：`curl -sS https://study.badhope.top/api/health` 应返回 `version: 1.1.0`、`storage.driver: s3`、`codeSandboxIsolation.namespaces: true`；静态资源版本 `sw.js` 为 `studyflow-v1.1.0-1`。
- **生产部署顺序（沿用 v1.0.0 流程）**：本地打包 `integration/server`（含 node_modules）、`integration/web`、`apps/ai-engine` → scp `/tmp` → 解压 `/opt/studyflow/repo`（保留生产 `deploy/.env`，仅同步 `docker-compose.yml` / `.env.example`）→ `docker cp` 到 `studyflow-integration-1:/app/server|/app/web` 与 `studyflow-ai-engine-1:/app/src` → `docker commit` 到 `studyflow-integration:0.2.0` / `studyflow-ai:0.2.0` → `cd /opt/studyflow/repo/deploy && docker compose --env-file .env up -d --force-recreate --no-deps integration ai-engine`。升级前对 MySQL 做 `--single-transaction` 备份并给旧镜像打 `v10-backup` tag。
