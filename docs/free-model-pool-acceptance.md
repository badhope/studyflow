# v0.0.17 验收记录 · StudyFlow 免费模型池与自动轮换

日期：2026-12-25

## 这一版解决什么

v0.0.16 的 StudyFlow 引擎在本地演示模式（`AI_MOCK=1`）下跑通了教师动作提案，但真实模型只有一个固定模型入口：没有 Key 时不能回答，Key 对应的单个模型限流、额度用完或超时就直接失败。v0.0.17 把引擎接到真实中转站的**免费模型池**：平台从公开定价接口筛选免费模型，按偏好和启发式顺序逐个尝试；某个模型额度用完、被限流、超时或上游不可用，就自动换下一个，并把实际回答模型透传到会话消息和界面。

## 改动清单

### StudyFlow 引擎（`apps/ai-engine`）

- 新增 `src/pool.js`：`FreeModelPool`
  - 从 `GET <origin>/api/pricing` 读取模型列表，只保留 `model_ratio=0 && model_price=0`、启用分组含 `free`（或无分组限制）、支持 `openai` 端点的模型；默认 5 分钟刷新一次，刷新失败沿用旧列表。
  - 首选顺序：`AI_FREE_PREFER` 显式首选在前；其余按模型名启发式排序（偏好 deepseek / qwen / glm / agnes / u2 / spark / gcmod，加分 flash / lite / mini / auto / solar，扣分 vl / vision / omni / med / reasoning / thinking 等）。
  - 失败归类与冷却：空回复 10 分钟；超时 / 网络 2 分钟；429 额度类（`user_daily_limit` 等全局额度冷却到北京时间次日零点，站点额度只冷却当前模型）或限流 60 秒 / `Retry-After`；402 到次日零点；401 5 分钟；403 含额度 / 点数 6 小时，否则 30 分钟；404 / 无可用通道 30 分钟；5xx 5 分钟；400/422 5 分钟；其他 2 分钟。
  - 只在「还没流出正文」前静默重试并换模型；一旦正文已开始流出，中断就明确报「回答进行到一半时中断了（model）」，不拼接半截回答。
  - 冷却状态可选落盘到 `AI_POOL_STATE_FILE`（先写临时文件再 rename，权限 600），重启后恢复；写入失败不影响回答。
  - 全部冷却时给出「免费模型暂时都在休息（额度用完或刚失败过）…」；全部失败时给出「免费模型暂时都不可用（已尝试 N 个），最早约 HH:MM 后可重试，请稍后再试」。
- `src/model.js`：`ModelError` 带上 status / code / type / retryAfterMs / kind / phase / model；解析 OpenAI 错误体与 `Retry-After`；支持 HTTP 200 内嵌 `error` 与 SSE 中途 `error`；首字超时与总超时分开计时；`streamModel` 支持指定模型并返回实际模型。
- `src/config.js`：新增免费池模式（`AI_FREE_POOL=1`，且 `AI_MOCK!=1`），支持 `AI_PRICING_URL`（默认从 `AI_BASE_URL` 推导 origin + `/api/pricing`）、`AI_FREE_PREFER`、`AI_FREE_FALLBACK_MODELS`、`AI_POOL_STATE_FILE`、`AI_POOL_MAX_ATTEMPTS`（默认 8，1–20）、`AI_ATTEMPT_TIMEOUT_MS`（默认 35000，1 秒–总超时）、`AI_POOL_DEADLINE_MS`（默认 100000）、`AI_POOL_REFRESH_MS`（默认 300000）；`/api/health` 的 `ai.mode` 区分 `mock / free-pool / single`，免费池带 `pool` 摘要（total / available / cooling / activeModel / lastRefreshAt / refreshFailed / usingFallback），不暴露任何 Key。
- `src/server.js`：SSE 新增 `{ model, switched, attempts }` 事件（在首段正文前发送，随后才是 `delta`）；非流式 `/api/chat` 返回 `model / attempts / switched`；健康检查 `capabilities.freePool` 标记免费池启用；版本 `0.0.17`。
- 单测 `test/engine.test.js`：在原有 8 项基础上追加 4 项免费池测试（筛选排序、限额冷却切换与状态恢复、空回复换模型与全局额度冷却、HTTP SSE 切换与健康检查摘要）。

### 平台薄层与前端（`integration/`）

- `/api/assistant/status` 透传引擎的 `mode` 与 `pool` 摘要；会话信息继续返回 `mock / configured / model / pool`。
- 会话消息 SSE 代理解析引擎的 `model` 事件并记录实际模型，落库 `meta.model` 使用实际回答模型（而不是请求前的首选模型），刷新后仍保留。
- 助手页：
  - 顶部状态徽标显示「免费模型池在线 · `<实际模型>`」；
  - 模式说明改为「回答由学习不通 AI 从免费模型池自动挑选生成，用完一个就换下一个（当前 N/M 个可用）」；
  - 流式回答期间收到模型切换事件时，消息头同步更新为「学习不通 AI · `<实际模型>`」；
  - 手机端修复状态徽标过长导致的横向溢出：页头与徽标分行布置、徽标可换行，390px 视口 `scrollWidth = innerWidth = 390`，保持大字与足够点击高度。

### 部署与配置

- `deploy/.env.example`、`deploy/docker-compose.yml`、`apps/ai-engine/.env.example` 补充 `AI_FREE_POOL`、`AI_PRICING_URL`、`AI_FREE_PREFER`、`AI_FREE_FALLBACK_MODELS`、`AI_POOL_*`、`AI_ATTEMPT_TIMEOUT_MS` 等变量与示例。
- 真实中转站 Key 只放在本机私有环境文件（权限 600），不写入公开仓库、不写入日志、不回传前端。

## 真实模型验收

测试环境：Astra 中转站（New API 底座，`https://astra.badhope.top`）公共定价接口，共 261 个模型，其中 42 个为免费模型且支持 OpenAI 接口；StudyFlow 引擎运行在本机 `127.0.0.1:3001`（`AI_MOCK=0`、`AI_FREE_POOL=1`），平台 hub 运行在 `9705`。

| 项目 | 结果 | 说明 |
|---|---|---|
| 免费池启动与健康检查 | 通过 | `GET /api/health`：`version 0.0.17`、`ai.mode: "free-pool"`、`ai.mock: false`、`ai.configured: true`、`pool.total: 42`、`pool.available: 42`、`pool.activeModel: "deepseek-v4.1-flash-CH"`、`capabilities.freePool: true` |
| 真实模型回答（教师班级学情） | 通过 | hub 登录教师 → 选班级「2026 秋季 Python 1 班」→ 提问「班里有哪些同学需要关注？每人一句，简短一点」；3.0 秒回答，正确点出王五、李四、张三的差异；消息头显示 `学习不通 AI · deepseek-v4.1-flash-CH`，参考标签与范围下拉同步 |
| 真实模型动作提案（教师提醒） | 通过 | 提问「给王五发提醒，提醒他补齐任务点」：模型回答「平台已生成提醒方案，当前待教师确认，尚未执行」；卡片显示「待你确认 / 王五 / 补齐任务点」；点「确认发送提醒」后卡片变「已执行」，数据库写入 1 条提醒；点取消则不改数据 |
| 真实模型回答（学员端） | 通过 | 王五提问「老师有什么提醒？」：2.1 秒回答引用了老师提醒原文，未出现动作卡片，无 JS 报错 |
| 真实模型自动切换（故障演练） | 通过 | 临时引擎把已知不可用的首个模型 `qwen4-35b-XXS`（上游 403）排在前面，把 `deepseek-v4.1-flash-CH` 排第二：SSE 首个模型事件为 `deepseek-v4.1-flash-CH`、`switched: true`、`attempts: 2`，首字 2.3 秒；健康检查 `available: 41`、`cooling: 1`；状态文件写入冷却记录，坏模型不再重复请求 |
| 引擎健康与错误路径 | 通过 | 单测覆盖 402 / 403 / 404 / 429 额度（站点级与全局级）/ 5xx / 超时 / 空回复 / 网络错误的冷却归类；全局每日额度用完时所有模型一次性冷却，提示最早可重试时间 |
| 回归（演示模式） | 通过 | v0.0.16 API 专项 49 / 49（在 hub 与旧版演示引擎上重跑） |
| 真实模式 Playwright E2E | 通过 | 24 / 24（桌面 1440×960 + 手机 390×844，教师真实模型问答与提醒确认、刷新后模型保留、状态徽标与文案、零横向溢出、零 JS 报错） |
| 引擎单元测试 | 通过 | 12 / 12（8 项原有 + 4 项免费池） |

截图（`docs/screenshots/`）：

- `hub-v17-welcome.png`：桌面端助手欢迎页与「免费模型池在线 · deepseek-v4.1-flash-CH」徽标、模式说明
- `hub-v17-overview.png`：真实模型回答班级学情，消息头显示实际模型
- `hub-v17-remind-pending.png`：真实模型解释提醒方案，卡片待确认
- `hub-v17-remind-executed.png`：教师确认后卡片已执行
- `hub-v17-mobile-welcome.png`：手机 390px 欢迎页与免费池徽标（已修复横向溢出）
- `hub-v17-mobile-remind-pending.png`：手机端待确认卡片（大按钮、整宽、可读）
- `hub-v17-mobile-remind-executed.png`：手机端已执行卡片

演示数据校验：测试结束后 AI 会话 0、动作 0、消息 0；提醒恢复基线 2 条（id 69、70）；测验恢复 2 个（id 4、25）；作业 4 保持张三 88 分、李四待批改；`integration_*` 表 28 张。

## 已知边界

- 免费模型的质量和延迟不稳定；引擎会按失败类型冷却并切换，但无法保证每个免费模型都始终可用。全部冷却时会在约 2 分钟内从最早冷却结束的模型开始重试（额度类冷却到北京时间次日零点）。
- 状态文件只在配置 `AI_POOL_STATE_FILE` 时持久化；不配置时冷却仅在当前进程内生效，重启后清零。
- 当前版本仍在本地直跑环境验收；Docker compose 尚未实际构建运行（仅做 YAML 校验与环境变量透传）。
- 免费模型池只面向 OpenAI 兼容的对话接口；不支持工具调用、嵌入或图片模型。