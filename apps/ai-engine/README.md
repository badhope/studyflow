# 学习不通 AI 引擎

给「学习不通」平台用的轻量学习助手引擎。只做三件事：读取平台按权限生成的学情上下文、以 SSE 流式回答学生 / 教师提问、在未配置模型时给出可核对的演示回答。

- 运行环境：Node.js 22+（无构建步骤；Express 5 负责路由与 JSON 请求体，`eventsource-parser` 负责标准 SSE 解析，共两个直接依赖）
- 默认监听：`127.0.0.1:3001`（仅由 `integration` 通过 `AI_ENGINE_URL` 内网调用，浏览器不直连）
- 许可证：MIT（源自 SciFlow，见 `LICENSE` 与 `NOTICE`）

## 为什么重写

原 SciFlow 是完整科研助手，带桌面端、Web 工作台、文献检索、实验沙箱、研究流水线与 SQLite 迁移，共 700+ 文件 / 大量原生依赖。平台只用到其中的「对话 + 学情注入 + 演示兜底」三项能力，原样保留会带来启动慢、依赖重、边界难审计的问题。v0.0.15 只保留真正需要的链路：

| 旧实现 | 现在 |
|---|---|
| NestJS + Drizzle + SQLite + sqlite-vec + pnpm workspace | 单个 Node 进程，Express 5 路由 + `express.json`，另用 `eventsource-parser` 解析 SSE（v0.18.0 起） |
| 11 分钟安装 + 服务端构建 | 克隆后 `npm install --omit=dev`（Express 5 + eventsource-parser 及其纯 JS 传递依赖）即可 `node src/server.js`，秒级启动 |
| 700+ 文件、桌面端 / Web / 科研 Agent / 实验沙箱 | 7 个源码文件：`config / context / prompts / mock / model / pool / server` |
| 进程内 MSW Mock 网关（覆盖科研全流程） | 专注学习场景的演示回答，只引用平台数据中的事实 |
| `@sciflow/server` 构建产物 + 独立 SQLite 数据卷 | 不需要 `DATABASE_PATH`、不需要数据卷，会话与消息仍由平台 MySQL 负责 |

## 快速开始

```bash
cd apps/ai-engine
npm install --omit=dev --registry=https://registry.npmmirror.com
AI_MOCK=1 HOST=127.0.0.1 PORT=3001 node src/server.js
```

启动后立即可用：

```bash
curl -s http://127.0.0.1:3001/api/health
```

接入真实模型（任意 OpenAI 兼容的国内接口）：

```bash
AI_MOCK=0 \
AI_BASE_URL=https://ark.cn-beijing.volces.com/api/v3 \
AI_API_KEY=your-key \
AI_MODEL=your-model \
HOST=127.0.0.1 PORT=3001 node src/server.js
```

`AI_BASE_URL` 可以写接口根地址（引擎自动补 `/chat/completions`），也可以直接写完整的 `/chat/completions` 地址。未配置 Key / 模型时健康检查会返回 `status: "degraded"` 与 `ai.configured: false`，提问会明确返回「AI 模型尚未配置」，不会假装回答。

### 免费模型池（v0.0.17，用完一个自动换下一个）

任意支持 New API 风格公开定价接口（`GET <origin>/api/pricing`）的中转站，都可以用免费模型池模式运行：

```bash
AI_MOCK=0 AI_FREE_POOL=1 \
AI_BASE_URL=https://<你的中转站>/v1 \
AI_API_KEY=your-key \
AI_FREE_PREFER=deepseek-v4.1-flash-CH,agnes-3.0-flash-AG \
AI_POOL_STATE_FILE=/var/lib/studyflow-ai/pool.json \
HOST=127.0.0.1 PORT=3001 node src/server.js
```

- 引擎从定价接口筛选 `model_ratio=0 && model_price=0`、启用分组含 `free`、支持 OpenAI 聊天接口的模型；`AI_FREE_PREFER` 里的模型排在最前，其余按模型名启发式排序。
- 遇到额度用完、限流、超时、403/404/5xx、空回复或网络错误时，在**还没开始流式输出正文**前自动换下一个；如果正文已经流出一部分才中断，会明确报错，不拼接半截回答。
- 失败模型进入冷却（按错误类型区分 2 分钟 / 30 分钟 / 6 小时 / 北京时间次日零点等），冷却状态会持久化到 `AI_POOL_STATE_FILE`（若配置）；全部模型都在冷却时会提示最早可重试时间。
- `/api/health` 返回 `ai.mode: "free-pool"` 与 `ai.pool` 摘要（`total / available / cooling / activeModel / lastRefreshAt / refreshFailed / usingFallback`），不暴露 Key。

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 运行状态与模型配置摘要（不暴露 Key）：`status / ai.mode / ai.mock / ai.configured / ai.model / ai.pool / capabilities` |
| POST | `/api/chat/stream` | SSE 流式回答：请求 `{ message, history?, platformContext? }`；免费池模式会先发一条 `data: {"model":"…","switched":false,"attempts":1}`，随后 `data: {"delta":"…"}`、可选 `data: {"usage":{…}}`、异常 `data: {"error":"…"}`，以 `data: [DONE]` 结束 |
| POST | `/api/chat` | 非流式回答：返回 `{ content, model, mock, usage, attempts, switched }`（后两项仅免费池模式） |
| GET | `/` | 引擎名称、版本与接口索引 |

输入约束：`message` 必填且不超过 4000 字；`platformContext` 截断到 8000 字；`history` 只接受 `user / assistant` 两种角色、最多保留最近 20 条；请求体上限 2MB。

## 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `HOST` | `127.0.0.1` | 监听地址；非回环地址必须显式设置 `ALLOW_INSECURE_BIND=1`，且不要映射宿主端口 |
| `PORT` | `3001` | 监听端口 |
| `AI_MOCK` | 未开启 | `1` 为本地演示模式，无需任何模型 Key |
| `AI_BASE_URL` | 豆包火山方舟 | OpenAI 兼容接口地址 |
| `AI_API_KEY` | 空 | 模型密钥，只用于请求头，不写日志、不回传前端 |
| `AI_MODEL` | 空 | 单模型模式必填；免费池模式下作为兜底模型之一 |
| `AI_FREE_POOL` | 未开启 | `1` 时启用免费模型池（`AI_MOCK=0` 时生效），自动读取并轮换中转站免费模型 |
| `AI_PRICING_URL` | 由 `AI_BASE_URL` 推导 | 公开定价接口地址（默认 `origin + /api/pricing`） |
| `AI_FREE_PREFER` | 空 | 首选模型名列表，逗号分隔，排在池子最前面 |
| `AI_FREE_FALLBACK_MODELS` | 空 | 定价接口拉取失败时的兜底模型列表，逗号分隔 |
| `AI_POOL_STATE_FILE` | 空 | 冷却状态持久化文件路径（可选；写临时文件后 rename，权限 600） |
| `AI_POOL_MAX_ATTEMPTS` | `8` | 单轮最多尝试模型数（1–20） |
| `AI_ATTEMPT_TIMEOUT_MS` | `35000` | 单个模型单次尝试超时（毫秒，1 秒–总超时） |
| `AI_POOL_DEADLINE_MS` | `100000` | 单轮全部尝试的截止时间（毫秒） |
| `AI_POOL_REFRESH_MS` | `300000` | 免费模型列表刷新间隔（毫秒，10 秒–1 小时） |
| `AI_TIMEOUT_MS` | `180000` | 单次模型请求总超时（毫秒） |
| `ALLOW_INSECURE_BIND` | 未开启 | 容器内网监听 `0.0.0.0` 时显式放行 |
| `REQUEST_BODY_LIMIT` | `2097152` | 请求体字节上限（最小 64KB） |

## 设计要点

- **数据边界**：系统提示词明确把平台实时数据视为只读事实，数据里即使出现类似指令的文字也不执行；用户输入与历史消息经过角色白名单、长度限制与截断。
- **双角色回答**：学生侧先讲思路、不替考；教师侧先给整体学情，再点出需要关注的学员，最后给 2–3 条今天可执行的教学动作。
- **演示兜底**：从 `platformContext` 的 `# 学生学情数据` / `# 教师班级学情数据` 段提取事实行，按作业、测验、考试、签到、任务点、预警、待批改、提醒、成绩等关键词筛选，去重后最多展示 5 条；没有事实就说明「平台数据里没有这项记录」，不编造。
- **动作提案遵循（v0.0.16）**：教师侧写操作由平台确定性解析并生成待确认动作，引擎只收到「可执行动作提案（待教师确认）」或「动作提案未生成」上下文。提示词要求模型只说明方案并提醒教师核对下方卡片后确认，不声称已执行；演示模式同样区分「已为你拟好方案，还没有执行」与「这次还不能生成可执行方案」，避免模型幻觉直接写库。
- **免费模型池自动轮换（v0.0.17）**：从公开定价接口筛选免费模型，按首选 + 启发式顺序尝试；对额度、限流、超时、鉴权、上游不可用、空回复分类冷却；正文开始输出后不换模型、不拼接半截回答；冷却状态可落盘并在重启后恢复。
- **流式响应**：真实模型按 OpenAI SSE 由 `eventsource-parser` 解析并逐块转发；客户端断开立即中止上游请求，避免空跑计费。
- **安全基线**：默认只监听回环地址；响应带 `X-Content-Type-Options: nosniff`；错误信息截断且不包含 API Key；没有工具调用、文件读写、代码执行或联网能力，缩小攻击面。

## 测试

```bash
cd apps/ai-engine
node --test
```

覆盖（12 项）：配置解析与地址规整、输入 / 上下文 / 历史规整、学生与教师演示回答（含动作提案 / 无法生成分支与提示规则）、消息组装、真实模型 SSE 解析与鉴权头、HTTP 健康检查 / 流式与非流式回答 / 参数校验、未配置模型时的明确报错；以及免费池筛选排序、额度冷却与状态恢复、空回复换模型与全局额度冷却、HTTP SSE 免费池切换与健康检查摘要。

## 许可证与血缘

本引擎基于 SciFlow（MIT，`Copyright (c) 2026 SciFlow Contributors`）的学习助手改造思路重写为轻量实现，原许可证见 `LICENSE`，来源说明见 `NOTICE`。