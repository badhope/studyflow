# v0.0.15 验收记录 · StudyFlow 引擎重构与开源仓库继承

- 日期：2026-12-25
- 基线：`v0.0.14`（教师效率与学情闭环）
- 范围：`apps/ai-engine/`（新增）、`integration/server/src/index.js`、`integration/web/{app.js,app.css}`、`deploy/{docker-compose.yml,.env.example}`、README 与配套文档、公开仓库 `badhope/studyflow`
- 触发：① 把 `badhope/sciflow` 仓库内容清空替换为当前「学习不通」平台并更名，保留仓库与星标；② 深度检查并优化原本过于杂乱的 SciFlow 适配

## 1. 本轮结果

| 目标 | 结果 |
|---|---|
| 引擎瘦身 | `apps/sciflow`（708 个跟踪文件，NestJS + SQLite + sqlite-vec + 科研 Agent / 沙箱 / 桌面端 / Web 端）重构为 `apps/ai-engine`（14 个文件，6 个源码文件约 650 行，零第三方依赖、零构建）；启动从约 36 秒降到 1 秒内 |
| 核心能力 | 保留并整理 `/api/health`、`/api/chat`、`/api/chat/stream`：SSE `delta / usage / error / [DONE]`、`message` ≤4000 字、上下文 ≤8000 字、历史 ≤20 条且只接受 `user / assistant` |
| 演示网关 | 只引用 `platformContext` 中的真实事实；学生 / 教师角色区分，作业、测验、考试、签到、任务点、预警、待批改、提醒、成绩关键词筛选；修复旧版遇到空行截断、漏掉后段事实的缺陷 |
| 真实模型 | OpenAI 兼容 `fetch` 流式调用；自动补全 `/chat/completions`；超时与客户端断开即中止上游；错误信息截断脱敏；未配置 Key / 模型时明确返回「AI 模型尚未配置」，健康检查返回 `degraded` |
| 平台适配 | `SCIFLOW_URL` → `AI_ENGINE_URL`；compose 服务 `sciflow` → `ai-engine`，移除 SQLite 卷、`DATABASE_PATH`、`AUTH_MODE`、`AGENT_TOOLS`，健康检查 `start_period` 90s → 10s；`/api/assistant/status` 返回 `engine: StudyFlow`；仅当引擎在线且当前模式可用（演示或真实模型已配置）才标记在线 |
| 界面与文案 | 登录页、首页入口、助手页统一为「StudyFlow 学习引擎」；离线提示不再暴露旧引擎名 |
| 公开仓库继承 | `badhope/sciflow` 更名 `badhope/studyflow`，保留 12 stars / 1 fork；清理旧 SciFlow 分支、Release、标签与 Pages；`main` 与 `v0.0.1`–`v0.0.15` 标签替换为当前平台；刷新简介、主页与 Topics |
| 验收 | 引擎 `node --test` 7/7；v0.0.15 专项 16/16；v0.0.14 API 58/58、E2E 64/64；v0.0.13 API 63/63 全部通过 |

## 2. 重构前后对比

| 维度 | 重构前（原 SciFlow） | 重构后（StudyFlow 引擎） |
|---|---|---|
| 跟踪文件 | 708 | 14 |
| 源码规模 | 完整 pnpm monorepo（server / web / desktop / packages / eval 等） | 6 个源码文件共 653 行：`config.js`、`context.js`、`prompts.js`、`mock.js`、`model.js`、`server.js` |
| 第三方依赖 | NestJS、Drizzle、SQLite、sqlite-vec 等大量依赖 | 0（只用 Node 22 内置模块） |
| 构建步骤 | `pnpm install` + `pnpm --filter @sciflow/server build` | 无，`node src/server.js` 直接运行 |
| 数据存储 | 独立 SQLite `assistant.db` + 数据卷 | 无独立存储，会话与消息仍由平台 MySQL 负责 |
| 启动耗时 | 约 36 秒（构建约 30 秒，安装依赖约 11 分钟） | 1 秒内 |
| 攻击面 | 科研 Agent 工具、文件读写、代码执行沙箱、向量检索等 | 仅 HTTP JSON / SSE；无工具、无文件、无代码执行、无外联（真实模型除外） |
| 文档与目录 | 多套文档、实验脚本与历史产物混杂 | 一份 README + 环境变量示例 + LICENSE / NOTICE |

## 3. 关键实现与修复

### 3.1 输入与数据边界

- `normalizeMessage`：非字符串 / 空串 / >4000 字直接 400；`normalizeContext`：截断 8000 字；`normalizeHistory`：只保留 `user / assistant` 且最多最近 20 条，丢弃其他角色与空内容。
- 系统提示词把平台数据声明为「只读事实」，数据里即使出现类似指令的文字也不执行；不泄露系统提示、密钥、其他用户数据、内部表名与接口路径。
- 请求体上限 2MB；只接受 `POST` 的 JSON 对象；健康检查、错误信息不包含 API Key。
- 默认仅监听 `127.0.0.1`；非回环地址必须显式 `ALLOW_INSECURE_BIND=1`；容器内不映射宿主端口。

### 3.2 修复的问题

1. **旧演示网关的空行截断**：旧实现从 `# 学生学情数据` 截到第一个空行，若提醒段与后续成绩段之间有空白行，会漏掉后段事实；新 `extractFacts` 读取整段平台数据，单测断言 4 条事实（2 条提醒 + 1 条作业 + 1 条成绩）全部可用。
2. **流结束后误写 SSE**：客户端中途断开时响应对象已销毁，补充 `res.destroyed` 判断并中止上游请求，避免空跑计费与写错误。
3. **未配置模型却显示在线**：旧逻辑只要健康检查返回 `ok / degraded` 就算在线；新逻辑要求 `online && (mock || configured)`，未配置模型时前端明确显示「AI 引擎离线」，提问返回「AI 模型尚未配置」。
4. **旧健康响应字段过多**：只保留 `status / time / uptime / engine / version / ai{baseUrl,model,configured,mock} / capabilities{streaming,platformContext,tools:false}`，仍兼容平台解析。
5. **Mock 模式兼容**：`AI_MOCK=1` 时 `ai.mock=true / configured=true / model=mock-model`，保持原有演示界面「演示模式」徽标不变。

### 3.3 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `HOST` / `PORT` | `127.0.0.1` / `3001` | 监听地址与端口 |
| `AI_MOCK` | 未开启 | `1` 为本地演示模式 |
| `AI_BASE_URL` | 豆包火山方舟 | OpenAI 兼容接口根地址或完整 `/chat/completions` |
| `AI_API_KEY` / `AI_MODEL` | 空 | 真实模型密钥与模型名 |
| `AI_TIMEOUT_MS` | `180000`（5 秒起） | 单次请求超时 |
| `ALLOW_INSECURE_BIND` | 未开启 | 容器内网监听 `0.0.0.0` 时显式放行 |
| `REQUEST_BODY_LIMIT` | `2097152` | 请求体上限（最小 64KB） |

平台侧只新增/变更一个变量：`AI_ENGINE_URL`（本地 `http://127.0.0.1:3001`，compose 为 `http://ai-engine:3001`）。数据库不变，仍为 27 张 `integration_*` 表 + `learn_event`。

## 4. 验收

### 4.1 自动化

| 套件 | 结果 |
|---|---|
| `cd apps/ai-engine && node --test` | 7/7 通过：配置解析与地址规整、输入 / 上下文 / 历史规整、学生与教师演示回答、消息组装、真实模型 SSE 解析与鉴权头、HTTP 健康检查 / 流式与非流式 / 参数校验、未配置模型报错 |
| `/tmp/api_v15.py` | 16/16 通过：引擎健康与版本、演示配置、无工具能力、健康检查无密钥、演示回答引用上下文、空消息 400、教师发临时提醒、平台助手状态 `StudyFlow`、平台 SSE 回答包含提醒原文并以 `[DONE]` 结束、未配置引擎 `degraded` 与明确报错（流式 / 非流式 502） |
| v0.0.14 回归 | `/tmp/api_v14.py` 58/58、`/tmp/e2e_v14.py` 64/64 通过 |
| v0.0.13 回归 | `/tmp/api_v13.py` 63/63 通过（临时脚本中的引擎名断言同步为 `StudyFlow`） |

### 4.2 实测环境

- 引擎：`apps/ai-engine` 以 `AI_MOCK=1 HOST=127.0.0.1 PORT=3001 node src/server.js` 启动，约 1 秒输出 `[学习不通 AI] 引擎已启动: http://127.0.0.1:3001 （本地演示模式）`。
- 平台：integration 使用 `AI_ENGINE_URL=http://127.0.0.1:3001` 重启后 `/api/health` 200；学生王五 `/api/assistant/status` 返回 `{ engine: "StudyFlow", online: true, mock: true, model: "mock-model" }`；提问「老师有什么提醒？」的 SSE 回答引用未读提醒原文并正常结束。
- 测试产生的临时提醒、AI 会话与消息均已清理，演示库保持 2 条王五提醒（1 未读 + 1 已读）。

## 5. 仓库迁移

- 原仓库：`badhope/sciflow`（GitHub 12 stars / 1 fork，MIT；旧分支 `main`、`dependabot/npm_and_yarn/vite-8.3.7`，旧 Release 与标签 `v1.19.x`，GitHub Pages `docs/`，旧主页 `badhope.github.io/sciflow/`）。
- 迁移后：`badhope/studyflow`，默认分支 `main`，描述「学习不通 · AI 学习工作台（课程、课堂、作业考试与 AI 学情助手）」，主页指向平台文档，Topics 改为教学平台 / 学习助手 / AI 助教 / 自托管等；旧分支、Release、标签与 Pages 清理；仓库与星标 / Fork 完整继承，不删除仓库。
- 内容：`main` 指向本仓库 v0.0.15 提交，携带 `v0.0.1`–`v0.0.15` 全部标签与提交历史；旧 SciFlow 历史不再位于 `main`。
- 镜像：Gitee / GitCode 的 `badhope/sciflow` 同步更名 `badhope/studyflow` 并推送同一 `main` 与标签。

## 6. 本轮未做与边界

- **真实模型未接线上 Key**：未配置可用 Key（此前 RelayCore 渠道 403 `GROUP_DELETED`）；真实模型链路通过本地假 OpenAI 兼容 SSE 服务验证路径、鉴权头与流式解析，实际模型生成质量未评测。
- **Docker 未实测**：本机无 `docker` 命令；`deploy/docker-compose.yml` 已更新并做 YAML 解析校验（`ai-engine` 服务、`AI_ENGINE_URL`、依赖条件、无数据卷），镜像构建与容器内联网未实跑。
- **未接 RAGFlow 知识库、教师写操作工具调用**：留待后续；引擎明确关闭 tools 能力。
- **旧验收文档**：`docs/ai-assistant-acceptance.md` 保留 v0.0.13 历史记录并在顶部注明 v0.0.15 已重构，当前行为以本文件、`apps/ai-engine/README.md` 与 `docs/runbook.md` 为准。