# 学习不通 AI 助手引擎（SciFlow 改造版）

本目录是 [SciFlow](https://gitcode.com/badhope/sciflow)（GitHub 镜像 `badhope/sciflow`，MIT）合入学习不通平台后的改造副本，作为「学习不通 AI 助手」的对话引擎运行在 `integration` 之后：平台薄层按当前登录用户权限聚合学情上下文，再通过 SSE 把提问代理到这里，回答落回平台 MySQL。

- 上游合并前 commit：`f6bb6c4`（2026-12-17）
- 源码路径：`apps/sciflow`（原 `apps/server`、`apps/web`、`packages/*` 等 workspace 结构保持不变）
- 许可证：见同目录 `LICENSE`（MIT，Copyright (c) 2026 SciFlow Contributors）

## 改造内容

| 文件 | 改动 |
|---|---|
| `packages/ai/src/prompts.ts` | `CHAT_SYSTEM` 重写为「学习不通」AI 学习助手提示词：先结论后行动、优先使用平台实时数据、不编造记录、考试中不替考、教师学情给出教学动作、温和助教语气与隐私约束 |
| `apps/server/src/chat/chat.service.ts` | `ChatRuntimeOptions` 增加 `platformContext`，拼进系统上下文（标注为「学习不通平台实时数据」，截断 8000 字） |
| `apps/server/src/chat/chat.controller.ts` | `/api/chat` 与 `/api/chat/stream` 请求体新增 `platformContext` 并透传 |
| `packages/ai/src/mock-gateway.ts` | 新增学习场景演示兜底：解析平台上下文中的事实行，按作业 / 测验 / 考试 / 签到 / 任务点 / 预警 / 待批改等意图给出演示回答；无匹配时给能力说明 |
| `apps/server/src/main.ts` | Swagger 标题与启动日志改为「学习不通 AI 助手」品牌 |

上游的 `docs/`、`.github/` 与 `.git` 已在合入时移除；`apps/web`、`apps/desktop` 等原样保留用于回溯。

## 本地运行

```bash
cd apps/sciflow
pnpm install --frozen-lockfile
pnpm --filter @sciflow/server build
PORT=3001 HOST=127.0.0.1 AUTH_MODE=none DATABASE_PATH=../../.local/sciflow/assistant.db \
  AI_MOCK=1 AGENT_TOOLS=off LOG_LEVEL=warn node apps/server/dist/apps/server/src/main.js
```

- 数据：SQLite（WAL），默认落 `DATABASE_PATH` 指定的文件，首次启动会自动迁移建表（约 30–60 秒）。
- 鉴权：仅供平台内网调用，`AUTH_MODE=none` 且只监听 `127.0.0.1`（容器内通过 `HOST=0.0.0.0` + `ALLOW_INSECURE_BIND=1` 且不映射宿主端口）。
- 调用入口：`POST /api/chat/stream`，请求体 `{ message, history, platformContext }`，返回 SSE `delta` / `usage` / `[DONE]`。
- 模型：默认 `AI_MOCK=1` 本地演示；真实模型设 `AI_MOCK=0`、`AI_BASE_URL`、`AI_API_KEY`、`AI_MODEL`（国内 OpenAI 兼容接口均可，默认豆包火山方舟）。

平台侧只通过 `SCIFLOW_URL`（默认 `http://127.0.0.1:3001`）访问本服务，浏览器不直连；会话、权限与学情上下文统一由 `integration/` 管理。
