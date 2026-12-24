# v0.0.13 验收记录 · 学习不通 AI 助手：把学情交给能看懂数据的人

- 日期：2026-12-25
- 历史说明：本文记录 v0.0.13 初版；v0.0.15 已将 `apps/sciflow` 重构为 `apps/ai-engine`（StudyFlow 轻量引擎），环境变量改为 `AI_ENGINE_URL`，当前实现与验收以 `docs/ai-engine-refactor-acceptance.md`、`apps/ai-engine/README.md` 与 `docs/runbook.md` 为准。文中 SciFlow 相关描述仅作历史记录。
- 基线：`v0.0.12`（舒展阅读与班级三栏工作区）
- 范围：`apps/sciflow`（SciFlow 合入并改造）、`integration/server/src/index.js`、`integration/web/{app.js,app.css,index.html}`、`deploy/`、根 README 与配套文档
- 触发：① 用记忆里的仓库密钥拉取 `badhope/sciflow`，改造为平台 AI 助手；② 平台正式命名「学习不通」；③ 继续推进平台完善与建设，界面延续「大字、留白、低密度」的人类阅读习惯

## 1. 本轮结果

| 目标 | 结果 |
|---|---|
| 正式命名 | 平台、工作台、登录页、导航页、启动日志、compose 与文档统一为「学习不通」；工作台全称「学习不通 · AI 学习工作台」，AI 模块为「学习不通 AI 助手」 |
| SciFlow 拉取与合入 | 用有效 GitHub Token 确认 `badhope/sciflow` 可访问、HEAD `f6bb6c4`、MIT 协议；浅层克隆后合入 `apps/sciflow`，移除上游 `.git` / `docs` / `.github`，保留 `LICENSE` 与可构建工作区 |
| 改造为学习助手 | 重写 `CHAT_SYSTEM` 为双角色学习提示词；服务端新增 `platformContext` 注入（8000 字截断）；新增学习场景演示兜底；品牌日志与 Swagger 更名 |
| Hub 接入 | 新增两张助手表、7 个助手 API、按 `(user_role,user_id)` 隔离的会话、按当前账号权限实时聚合的学情上下文、SSE 流式代理与落库 |
| 前端工作台 | 新增 `#/assistant`：会话列表 / 新建 / 删除、回答范围切换、4 个快捷提问、流式回答、轻量 Markdown 渲染、停止生成、演示 / 离线状态；教师与学员首页、顶栏均有入口 |
| 人类阅读适配 | 桌面正文 16px、气泡 16.5px、输入区 16.5px / 84px 高，助手页撑满视口剩余高度；手机端收紧页头、空会话占位与重复按钮，去掉消息头像占宽，回答获得整块阅读区；全链路零横向溢出 |
| 验收 | API / SSE / 权限隔离 63 项、桌面 + 390px 浏览器 E2E 49 项、Markdown 安全 / 离线补充 8 项，共 **120 项全部通过**；10 张 `hub-v13-*.png` 截图入库 |

## 2. 更名范围

| 位置 | 改动 |
|---|---|
| `integration/web/index.html` | 页面 `<title>` 与内联 favicon（「学」字）改为「学习不通」 |
| `integration/web/app.js` | 顶栏 / 登录页 / 投屏端品牌名、brand-sub、登录主标题「把课程、课堂与考试，收进同一个 AI 工作台」与第 4 项要点「AI 助手」；教师 / 学员首页主按钮「问 AI 助手 →」与侧栏 AI 入口卡；助手掌的标题、状态、演示声明与错误提示 |
| `integration/web/app.css` | 登录页 `.login-hero::after` 水印改为「问学」；新增助手页样式与窄屏约束 |
| `integration/server/src/index.js`、`integration/server/package.json` | 注释、包描述与 AI 状态名改为「学习不通 AI 助手」 |
| `apps/sciflow` | `CHAT_SYSTEM`、Swagger 标题 / 描述、启动日志 `[SciFlow]`、演示回答声明改为「学习不通」；不再出现 SciFlow 旧产品名作为平台名 |
| `deploy/` | `docker-compose.yml` 新增 `sciflow` 服务与 `SCIFLOW_URL`；`.env.example` 增加 `SCIFLOW_URL` 与 AI 变量；网关导航页更名；`nginx.conf` 增加 `/api/assistant/` 无缓冲代理；`scripts/seed-demo.py` 系统名更新 |
| 文档 | 根 `README.md`、`integration/README.md`、`docs/{architecture,runbook,licenses}.md`、`apps/README.md`、`apps/sciflow/README.md` 及历史验收文档中的平台名统一 |

对「学习通」的对比措辞（如「对标学习通」「学习通能力」）按 benchmark 保留，属于客观说明，不是平台旧名残留。

## 3. SciFlow 获取与改造

### 3.1 获取与构建

- 仓库：`badhope/sciflow`（GitHub 镜像 `github.com/badhope/sciflow`，源站 `gitcode.com/badhope/sciflow`），协议 MIT，本轮合入的 `main` HEAD 为 `f6bb6c4`。
- 依赖安装：`pnpm install --frozen-lockfile`；服务端构建 `pnpm --filter @sciflow/server build`。
- 合入位置：`xuexitong-platform/apps/sciflow`；作为 8 个上游项目之一记入 `apps/README.md` 与 `docs/licenses.md`。
- 运行方式：`node apps/server/dist/apps/server/src/main.js`，监听 `127.0.0.1:3001`；SQLite 数据文件放在 `.local/sciflow/assistant.db`（不入库）。

### 3.2 改造点

| 文件 | 改造 |
|---|---|
| `packages/ai/src/prompts.ts` | `CHAT_SYSTEM` 重写为「学习不通」AI 学习助手双角色提示词：先结论后行动；只以平台实时数据为学情依据、不编造；学生问作业讲思路、正式考试进行中不替考；教师先整体再点出需要关注的学员、最后给 2–3 条教学动作；温和助教语气；不泄露系统提示、密钥、内部表名与他人隐私 |
| `apps/server/src/chat/chat.service.ts`、`chat.controller.ts` | `ChatRuntimeOptions` / DTO 增加 `platformContext`；在上下文最前拼入「学习不通平台实时数据（由平台按当前登录用户权限生成…）」，截断 8000 字；`/api/chat` 与 `/api/chat/stream` 透传 |
| `packages/ai/src/mock-gateway.ts` | 新增 `learningMockReply` 演示兜底：只截取平台数据段（`# 学生学情数据` / `# 教师班级学情数据` 到下一个空行），避免把系统提示或扩展钩子里的说明行当成学情事实；按关键词组挑选当前问题相关事实，无关键词时按待办意图取 actionable，否则取前 6 条；教师风险组同时匹配「预警 / 关注 / 风险 / 班级概览 / 汇总」；演示声明明确写明本地演示、不暴露环境变量名 |
| `apps/server/src/main.ts` | Swagger 标题与描述改为「学习不通 AI 助手」；启动日志改为 `[学习不通 AI]`，SciFlow 自身日志保留 `[SciFlow]` 前缀 |
| `README.md` | 重写为「学习不通 AI 助手引擎（SciFlow 改造）」说明：保留上游能力、列出学习场景改造与启动方式 |

### 3.3 真实模型切换

默认 `AI_MOCK=1`（本地演示，无需 Key）。在 `deploy/.env` 或本地启动环境设置：

```bash
AI_MOCK=0
AI_BASE_URL=https://ark.cn-beijing.volces.com/api/v3   # 或其它国内 OpenAI 兼容接口
AI_API_KEY=...
AI_MODEL=...
```

重启 `sciflow` 后，`/api/assistant/status` 的 `mock` 变为 `false`，前端徽标从「演示模式」切为在线状态；`AGENT_TOOLS=off` 保持关闭，避免学习助手触发科研 Agent 工具。

## 4. Hub 后端（`integration/server/src/index.js`）

### 4.1 数据表（v0.0.13 时共 26 张 `integration_*` 表；v0.0.14 新增 `integration_reminder` 后共 27 张）

| 表 | 字段要点 |
|---|---|
| `integration_ai_conversation` | `id`、`user_role`（student / teacher）、`user_id`、`title`、`class_id`（NULL = 全部班级）、`created_at`、`updated_at`；按账号与更新时间索引 |
| `integration_ai_message` | `id`、`conversation_id`、`role`（user / assistant）、`content`（MEDIUMTEXT）、`meta`（JSON：mock / model / online / contextLabel / className / classId / aborted / error）、`created_at`；索引 `conversation_id + id` |

### 4.2 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/assistant/status` | 已登录：返回 `{ assistant: { name: '学习不通 AI 助手', engine: 'SciFlow', online, mock, configured, model } }`；5 秒缓存；不暴露密钥与环境变量名 |
| GET | `/api/assistant/conversations` | 当前账号最近 30 条会话（含 `className / messageCount / createdAt / updatedAt`） |
| POST | `/api/assistant/conversations` | 新建会话 `{ title?, classId? }`；`classId` 非空时校验可见班级归属，越权 403；`title` 缺省「新的对话」 |
| GET | `/api/assistant/conversations/:id` | 会话详情与消息（仅本人；跨账号 / 跨角色 404） |
| PATCH | `/api/assistant/conversations/:id` | 修改标题（≤120 字）与回答范围 `classId`（`null` 表示全部班级），校验班级可见性 |
| DELETE | `/api/assistant/conversations/:id` | 删除会话并级联删除消息 |
| POST | `/api/assistant/conversations/:id/messages` | 发送提问（1–4000 字），SSE 返回：首帧 `meta`，随后逐块 `delta`，结束 `[DONE]`；上游离线 / 失败发送 `error` 帧；用户与助手消息落库；首轮自动以提问前 26 字命名；客户端断开时中止上游并保留已生成内容 |

### 4.3 实时学情上下文

- 学生：在学班级与课程、课程平均进度、任务点完成数、累计学习时长、签到次数、待交作业（含截止时间）、待做随堂测验、未交卷正式考试、进行中签到 / 抢答、最近作业 / 测验 / 考试成绩；聚焦班级时再给该班详情。
- 教师：班级概览（学员数、课程数、综合均分、任务点平均完成率、签到率、课程平均进度、考试均分、预警人数）；聚焦班级时再给需要关注的学员（风险等级、综合分、任务点、签到、进度、考试均分、原因）、作业待批改、考试主观题待批改、随堂测验提交 / 均分 / 及格人数；多班时附汇总行。
- 截断 7500 字后作为 `platformContext` 传给 SciFlow；上下文由服务端按当前会话用户的角色与 ID 现算，前端不能伪造。
- 权限隔离：会话归属按 `(user_role,user_id)`；跨账号 / 跨角色访问返回 404；`classId` 不在可见范围返回 403；未登录访问 401。

### 4.4 SSE 代理

- 转发上游首帧 `meta` 与增量 `delta`；首帧立即 `flushHeaders`，首事件实测经网关 0.03s 到达。
- 监听 `res.close`，客户端断开时 `AbortController.abort()` 上游请求，并把已生成内容与 `aborted` 标记落库。
- 助手离线时直接返回错误帧并结束，不假装回答。

## 5. Hub 前端（`integration/web/`）

### 5.1 入口与路由

- 顶栏新增「AI 助手」链接；≤560px 显示短标签「AI」。
- 教师首页与学员首页 hero 主按钮为「问 AI 助手 →」；侧栏新增 AI 入口卡（教师「AI 助教」、学员「AI 助手」，标注 SciFlow 驱动）。
- `#/assistant` 路由在角色分支前拦截，教师 / 学员共用页面，根据账号角色显示不同欢迎语、快捷提问与回答范围选项。

### 5.2 助手工作台

- 左侧「我的对话」：最近会话、新建、删除（带确认弹窗）、当前会话高亮；移动端变为横向可滚动会话条。
- 主区：回答范围下拉（全部班级 / 指定班级，切换即 PATCH 当前会话）；演示 / 在线 / 离线状态与说明；对话线程；输入区（Enter 发送、Shift + Enter 换行、自动增高、4000 字上限、发送 / 停止）。
- 欢迎页：4 个快捷提问（教师：班级学情速览、需要关注的学员、待批改清单、拟一份课堂小测；学员：今天先做什么、作业和测验、任务点与进度、复习建议），随回答范围动态改写文案。
- 流式渲染：读取 SSE `meta` / `delta` / `error` 帧，逐帧更新气泡；完成后刷新会话列表与标题；停止生成时中止请求并展示「已停止生成」。
- Markdown：转义后支持标题、列表、引用、代码块、表格、粗体、行内代码与斜体；原始 `<script>` 作为纯文本显示，不执行。
- 离线态：徽标变红、说明与重试按钮出现、输入与发送禁用；重连后恢复。

### 5.3 人类阅读适配细节

- 桌面助手页撑满视口剩余高度（`calc(100vh - 76px)`），对话线程独立滚动，输入区始终完整可见；助手气泡用满阅读宽度，用户气泡 ≤82%。
- 桌面控件尺寸：正文 16px、气泡 16.5px、输入框 16.5px / 84px 高、发送按钮 54px 高；输入区底边落在视口内（1440×1000 实测 `sendBottom=977`）。
- 手机端（≤560px）：页头只留标题与状态徽标（22px），空会话提示收起、仅保留一行「我的对话 + 新对话」，回答范围与说明收紧，去掉每条消息的头像列以把宽度让给正文；气泡 16px、输入区 16px / 72px 高、发送按钮 52px 高、整行宽 328px；390px 下无横向溢出。
- 欢迎语对演示教师账号「超级管理员」显示为「老师」；消息元信息在演示模式下不暴露 `mock-model` 字样。

## 6. 部署配置

| 文件 | 改动 |
|---|---|
| `deploy/docker-compose.yml` | 新增 `sciflow` 服务（profile `core`，构建 `../apps/sciflow` target server，镜像 `SCIFLOW_IMAGE=xuexitong-ai:local`；`PORT=3001`、`HOST=0.0.0.0`、`ALLOW_INSECURE_BIND=1`、`AUTH_MODE=none`、`DATABASE_PATH=/data/assistant.db`、`AI_MOCK` 默认 1、`AI_BASE_URL/AI_API_KEY/AI_MODEL`、`AGENT_TOOLS=off`、健康检查 `/api/health`；不映射宿主端口，卷 `sciflow-data:/data`）
| `integration` 服务 | 环境变量新增 `SCIFLOW_URL=http://sciflow:3001`，`depends_on` 增加 `sciflow: condition: service_healthy` |
| `deploy/.env.example` | 新增 `SCIFLOW_URL` 与 `AI_MOCK / AI_BASE_URL / AI_API_KEY / AI_MODEL` 说明 |
| `deploy/nginx/nginx.conf`、本地 `.local/nginx/gateway.conf` | portal server 新增 `location /api/assistant/`：`proxy_buffering off; proxy_cache off; proxy_read_timeout 300s;`，保证 SSE 不被网关缓冲 |
| `deploy/nginx/index.html` | 导航页显示「学习不通 · 服务导航」「学习不通 · AI 学习工作台」 |

> 说明：本机无 Docker 运行条件，`docker compose` 中的 `sciflow` 服务只完成配置编写与 YAML 校验，**未做 Docker 实测**；本地全链路按 `docs/runbook.md` 第 8 节直跑验证。

## 7. 验收

### 7.1 结果汇总

| 层级 | 项数 | 内容 |
|---|---|---|
| API / SSE / 权限隔离 | 63 / 63 | 未登录 401；状态；建会、参数校验、PATCH、空标题 400；学员无待办时诚实回答；王五待交作业 / 待做测验 / 未交卷考试齐全；任务点二轮；历史 4 条与 `messageCount`；教师学情与待批改；6 组跨账号 / 跨角色 404；空消息与超 4000 字 400；经网关 SSE 首事件及时；删除级联 |
| Playwright 端到端 | 49 / 49 | 导航与登录更名；教师首页入口与侧卡；助手徽标、4 个建议、字号与触控尺寸、选班提示、教师回答含真实学员、会话持久化、新对话、Shift+Enter、键入提问、删除确认；学员首页 / 入口 / 待办事实 / 切班持久化 / 泛化提问；390px 顶栏短 AI、无溢出、触摸尺寸（发送 328×52、输入高 82）、零 JS 报错 |
| Markdown 安全 / 离线补充 | 8 / 8 | 标题 / 粗体 / 行内代码 / 表格 / 代码块 / 引用渲染；`<script>` 被转义不执行；离线徽标、说明、重试按钮与输入禁用；重连恢复 |

### 7.2 验收中发现并修复的问题

| 问题 | 修复 |
|---|---|
| 教师问「需要关注哪些学员」时只列需关注学员，漏掉高风险学员 | 演示网关风险关键词组补 `风险`；回答可同时列出王五、李四、张三与各自原因 |
| 演示回答末尾混入通用系统/扩展提示行「风险提示：涉及医学、法律…」 | 演示网关改为只截取平台数据段（从数据标题到下一个空行），不再扫描整段上下文 |
| 手机端助手页首屏大半被页头、空会话卡与说明占满，回答落到折叠下方 | 手机端压缩页头、隐藏重复「新对话」主按钮与空会话提示、移除消息头像列、给线程固定可视高度，首屏可直接看到欢迎标题与快捷提问 |
| 演示模式消息名显示 `mock-model`、欢迎语称教师为「超级管理员」 | 演示模式隐藏模型名；教师演示账号欢迎语统一称「老师」 |
| 登录页要点写「结合课表…」而助手实际不读课表 | 改为「结合课程进度、作业、出勤与学情」 |

修复后重跑：API 63 / 63、E2E 49 / 49、补充 8 / 8 全部通过。

## 8. 截图清单（`docs/screenshots/hub-v13-*.png`，10 张）

| 文件 | 内容 |
|---|---|
| `hub-v13-login.png` | 登录页：新品牌「学习不通」、把课程、课堂与考试收进同一个 AI 工作台、四项要点与演示账号 |
| `hub-v13-teacher-home.png` | 教师首页：「问 AI 助手 →」主按钮与「AI 助教 · SciFlow 驱动」入口卡 |
| `hub-v13-teacher-assistant-welcome.png` | 教师助手欢迎页：已选「2026 秋季 Python 1 班」，演示徽标、4 个教学向快捷提问 |
| `hub-v13-teacher-assistant-answer.png` | 教师助手回答：班级概况 + 王五 / 李四 / 张三风险与原因 + 教学动作，底部带参考范围与演示标签 |
| `hub-v13-student-home.png` | 学员首页（王五）：待办横幅、统计卡与「AI 助手」侧卡 |
| `hub-v13-student-assistant-welcome.png` | 学员助手欢迎页：4 个学习向快捷提问 |
| `hub-v13-student-assistant-answer.png` | 学员助手回答：待交作业、待做测验、未交卷考试与下一步 |
| `hub-v13-mobile-student-home.png` | 390px 学员首页：单列大按钮与待办横幅 |
| `hub-v13-mobile-assistant-welcome.png` | 390px 助手欢迎页：紧凑页头、我的对话条、欢迎语与快捷提问直接可见 |
| `hub-v13-mobile-assistant-answer.png` | 390px 助手回答：去掉头像占宽后的整宽气泡、完整输入区与发送按钮 |

## 9. 已知边界与下一步

- 默认 `AI_MOCK=1`：演示回答由规则从实时学情中摘取事实并组织，**不是真实大模型生成**；接入真实模型后才有自由讲解与拟题能力。
- 真实模型未在本轮配置与实测；`AI_BASE_URL / AI_API_KEY / AI_MODEL` 切换路径已写入 `deploy/.env.example` 与 `docs/runbook.md`。
- Docker compose 中 `sciflow` 服务未实测；本机以独立进程启动，生产部署前需补齐镜像构建与健康检查实测。
- 助手上下文为只读学情；助手暂不直接执行「批改 / 发布作业 / 改成绩」等写操作，也不读取课表、课件全文或题库解析。
- 建议下一步：配置国产真实模型并做一轮真实问答验收；把班级题库 / 课程资料作为可检索知识源；教师端增加「一键生成小测草稿」写操作（需二次确认）；Docker 全量实测。