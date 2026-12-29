# v0.21.0 AI 导师课程知识库检索（RAG）与原文引用

日期：2026-12-29 · 线上：`https://study.badhope.top` · 版本：`0.21.0` · schemaVersion：`1`

这一轮把「AI 对话学习」从只带知识图谱掌握状态，推进到**能检索内置课程原文并给出可回看的引用**：每次学员提问，服务端用 MiniSearch（MIT）从内置课程里实时找出最相关的 1~3 段原文注入 AI 导师上下文；AI 回答下方展示「参考课程原文」卡片，点击直接落到对应课时的对应小节并高亮。AI 引擎上下文上限同步从 14,000 提到 15,500 字，避免课程原文被截掉。

## 能力对比

| 维度 | v0.20.0 | v0.21.0 |
|---|---|---|
| AI 导师回答依据 | 教师配置 + 知识图谱 / 掌握情况 + 学习数据；不知道课程原文怎么写 | 额外附带与问题最相关的课程原文片段（含小节标题、公式、例子、要点、自测解析），回答有据可依 |
| 回答引用 | 无 | 每条助手消息下方展示 1~3 条「参考课程原文」卡片：第几课 · 小节 / 导语 / 本节要点 / 自测解析 + 摘要 |
| 回看原文 | 学员只能自己找 | 点击卡片跳到 `#/learn/<课程>/<课时>?sec=<锚点>`，自动滚动到对应小节并高亮（桌面 / 手机都适用） |
| 追问 | 每轮只按当前一句检索 | 当前一句（「为什么？」「再举个例子」）检索不到时，自动沿用上一轮学员问题继续检索 |
| 流式与历史 | — | SSE `meta.references` 实时下发，助手消息 `meta.references` 同步落库；刷新 / 打开历史对话仍能看到引用 |
| 检索技术 | — | MiniSearch 7.3.0 全文索引（BM25）：中文字符二元切分 + 英文 / 代码标识符整词及子词切分，字段加权，4 门内置课程共 118 个片段 |

## 实现

### 1. 课程知识库索引（`integration/server/src/course-search.js`）

- 数据源仍是唯一的 `integration/web/builtin-courses.js`，通过 `tutor.js` 的 `COURSES` 读取，不另维护副本。
- 每门课按课时切成四类片段：`intro`（导语）、`section`（每个小节：段落 + 列表 + 提示 + 示例代码）、`keypoints`（本节要点）、`quiz`（自测题与解析）。当前索引规模：深度学习核心课 7 课 58 片段、Python 零基础 4 课 24 片段、用 AI 学会学习 3 课 19 片段、数据分析第一课 3 课 17 片段，共 **118** 片段。
- MiniSearch 字段 `heading / lessonTitle / keyPoints / text`，查询加权 `heading 2.5 / lessonTitle 1.4 / keyPoints 1.2`，OR 组合。
- 中文分词：连续汉字切成二元组（bigram），过滤疑问词和泛化壳（「什么 / 怎么 / 公式 / 区别 / 现在 / 掌握 / 复习」等），避免「公式」这类词把无关片段顶到前面；英文 / 代码标识符保留整词，并把 `self-attention`、`opt.zero_grad` 拆成 `self / attention`、`opt / zero / grad` 子词，`zero_grad`、`Self-Attention`、`Adam`、`dropout` 都能命中。
- 结果控制：最多 3 条引用、同一课时最多 2 条；当前问题无结果时先用上一轮学员问题再检索一次，仍无结果则回退到当前聚焦知识点所在课时的导语 / 本节要点（`matched:false`，上下文里会说明可忽略或按通用知识回答）。
- 注入 AI 的上下文块标题为 `## 课程原文检索（来自内置课程，按问题相关度返回）`，每条带 `[编号] 第 N 课《课时名》· 小节名` 与原文摘要，整块上限 1600 字；提示模型优先据此解释概念、公式和例子，自然说明出处，不要编造原文没有的数字或内容。
- 引用卡片预览单独做可读化（`humanizePreview`）：去掉 Markdown 标记，把 `\frac`、`\partial`、`\mathrm{ReLU}` 等常见 LaTeX 转成可读纯文本（如 `∂L/∂x`、`ReLU(W_1 x + b_1)`），预览 92 字内，避免卡片上露出原始 LaTeX；注入模型的原文保持原样。

### 2. 导师上下文与消息元数据（`integration/server/src/index.js`）

- `buildStudentTutorBlock(user, classId, opts)` 在教师配置 / 知识图谱块之后追加 `retrieveCourseContext(scope.course.id, opts.query, { focusNode, lesson, previousQuery })`，并把 `references` 随上下文对象一起返回。
- `/api/assistant/conversations/:id/messages`：
  - 先读最近 12 条历史得到 `history` 与 `previousUserQuery`，再调用 `buildAssistantContext(..., { focusNode, query: message, previousQuery })`；
  - SSE 首个 `meta` 事件在存在引用时附带 `references: [{ id, courseId, lesson, lessonTitle, heading, kind, anchor, preview }]`；
  - 助手回答落库时把相同 `references` 写入 `integration_ai_message.meta`（与 `actionId`、`model`、`contextLabel` 等并列），不新增表 / 字段 / 迁移；
  - 即使教师暂未启用 AI 学习导师，学员普通课程问答仍会检索内置课程原文（`buildStudentTutorBlock` 的禁用分支也会拿到检索块）。
- AI 引擎 `context.js` 的 `MAX_CONTEXT_CHARS` 从 14000 调到 15500，integration 学员上下文截断从 13500 调到 15000，保证 1600 字的课程检索块不会被截掉；同时把 `apps/ai-engine/package.json` 的 `test` 改为直接执行 `node test/engine.test.js`，规避 Node v22.24 `node --test` 子进程 IPC 偶发 `ERR_TEST_FAILURE: Unable to deserialize cloned data`。

### 3. AI 回答引用卡片与小节定位（`integration/web/app.js` / `app.css`）

- 新增 `aiRefsHtml(refs)`：渲染在助手气泡下方、「参考…」标签上方，标题「文 参考课程原文 · N 条」，每条卡片包含「第 N 课 [· 导语 / 本节要点 / 自测解析]」「回看原文 →」、课时名 + 小节名、两行摘要；桌面 `auto-fit minmax(220px,1fr)` 自适应 2~3 列，手机 390px 单列，全部内容转义，不引入 HTML 注入面。
- 链接格式 `#/learn/<courseId>/<lesson>?sec=<anchor>`；锚点取 `intro`、`sec-0…`、`keypoints`、`quiz`。
- 流式处理：`handleAiStreamPayload` 收到 `meta.references` 时写入最后一条消息的 `meta` 并重绘；消息结束 / 刷新后由历史接口返回的 `meta.references` 恢复，旧对话无引用时不受影响。
- 课时页：`header.learn-reader-head[data-learn-anchor="intro"]`、每个 `.learn-section[data-learn-anchor="sec-N"]`、`section.learn-keypoints[data-learn-anchor="keypoints"]`、`section.learn-quiz[data-learn-anchor="quiz"]`。路由正则允许 `?sec=...`；进入后 180ms 即时定位到小节中央，900ms 再校正一次（3D 剧场 / 字体撑开高度后仍然对得准）；目标加 `.is-cited`：边框变为主题绿、外圈 4px 淡绿并播放 2.6s 脉冲，减少动效偏好下改为静态外框。
- 引用跳转在 2.5 秒内稳定滚动到位（生产实测点击后 1.3s `scrollY=1570`），不再使用慢速平滑滚动，避免课时长页 + WebGL 场景时滚动迟迟不到位。

## 修改文件

- 新增：`integration/server/src/course-search.js`、`integration/server/test/course-search.test.js`、`docs/v021-course-rag.md`、`docs/screenshots/v21/*`
- 服务端：`integration/server/src/index.js`、`package.json`（新增依赖 `minisearch@^7.3.0`、`test` 脚本、版本 `0.21.0`）、`package-lock.json`
- AI 引擎：`apps/ai-engine/src/context.js`、`src/server.js`（`ENGINE_VERSION 0.21.0`）、`package.json`（版本 `0.21.0`、`test` 改为 `node test/engine.test.js`）、`package-lock.json`、`test/engine.test.js`（版本断言 `0.21.0`）
- 前端：`integration/web/app.js`、`app.css`、`sw.js`（`studyflow-v0.21.0-2`，64 条预缓存不变）
- 文档：`README.md`、`docs/licenses.md`、`docs/architecture.md`、`docs/runbook.md`、`integration/README.md`

无新增数据表 / 迁移 / 环境变量；新增服务端 npm 依赖 MiniSearch（生产容器 `studyflow-integration` 的 `/app/server/node_modules/minisearch` 同步安装）。

## 验收

### 单测

- `integration/server`：`npm test` → **7 / 7**（`test/course-search.test.js`）：4 门课索引规模、中文问题命中「损失函数与反向传播 / 反向传播就是链式法则 / sec-1」且预览无原始 LaTeX、`Self-Attention` 与 `zero_grad` 命中、聚焦知识点兜底、上下文块长度与格式、追问沿用上一轮问题。
- `apps/ai-engine`：`npm test`（直接执行 `node test/engine.test.js`）连续 5 次 **12 / 12**，不再出现 Node v22.24 test runner IPC 偶发失败。

### 本地端到端（本地 hub 0.21.0 + MySQL + mock AI 引擎，刷新多轮）

- 带学员会话访问 `/api/assistant/tutor` 正常；创建对话发送「什么是反向传播？」→ SSE `meta.references` 3 条，落库后历史接口仍返回相同引用（`反向传播就是链式法则 / sec-1` 等）。
- 浏览器：3 张引用卡片显示干净摘要，首张链接 `#/learn/deep-learning/1?sec=sec-1`；点击后定位到「反向传播就是链式法则」，`.is-cited` 1 个，`scrollY=1606`；发送追问「为什么？」仍返回反向传播引用；手机 390px 3 张卡片单列、零横向溢出、零 pageerror。

### 线上真实域名（无请求拦截）

- `GET /api/health` → `0.21.0 / schemaVersion 1`；`/api/assistant/status` → `online:true, mock:false, pool 39/39, agnes-3.0-flash-AG`；`/sw.js` 缓存名 `studyflow-v0.21.0-2`；`/app.js` 200 / 582,811 B 且包含 `ai-refs` 与 `sec=` 锚点逻辑。
- **真实模型调用 1**（学员「什么是反向传播？」）：3.47s 返回 343 字，引用 3 条：第 2 课「反向传播就是链式法则」`sec-1`、第 2 课「导语」`intro`、第 1 课「从一层到多层：前向传播」`sec-2`；回答结合了课程里的链式法则与生活化类比，落库 `meta.references` 与 `model=agnes-3.0-flash-AG` 可回读。
- **真实模型调用 2**（学员「Adam 的一阶矩和二阶矩是怎么更新的？」）：引用第 3 课「从 SGD 到 Adam」`sec-1`、第 3 课「自测题解析」`quiz`、第 2 课「用 NumPy 看一次梯度」`sec-2`；回答中 `$m_t$`、`$v_t$`、`$g_t^2$` 等公式在气泡中渲染 9 个 KaTeX 节点（桌面 / 手机一致）。
- **真实追问**（对 Adam 对话追问「为什么？」）：引用沿用上一轮学员问题的 3 条（第 3 课 / 第 2 课），回答 691 字，围绕 $v_t$ 的平方幅度解释继续带学。
- **生产冒烟 `prod_v21_smoke.py`：10 / 10** —— health 0.21.0、AI 状态在线、落库引用带锚点且预览无 LaTeX、桌面 3 张引用卡片与 `?sec=` 链接、回答 KaTeX 17 节点、点击引用跳转 `#/learn/deep-learning/2?sec=sec-1` 且 `.is-cited` 1 个 / `scrollY=1570`、手机 3 卡片零横向溢出且点击跳转 `.is-cited` 1 个、零 pageerror、零业务 console error、SW 缓存 `studyflow-v0.21.0-2` 64 条。
- **v0.20 回归 `prod_v20_smoke.py`：12 / 12**（课程公式、代码运行、Bloom、手机零 addon、零异常全部保持）。
- 测试对话（id 10、11）已删除；学员原有对话（id 2、3、4）保持不变。

### 生产实拍截图（`docs/screenshots/v21/`）

| 文件 | 内容 |
|---|---|
| `v21-ai-refs-desktop.webp` | 桌面 AI 导师真实回答（Adam 一阶 / 二阶矩）+ 3 张参考课程原文卡片 |
| `v21-ai-refs-mobile.webp` | 手机 390px 参考课程原文卡片单列布局 |
| `v21-cited-section.webp` | 点击引用后落到第 3 课「从 SGD 到 Adam」，小节边框高亮且两块 Adam 公式清晰显示 |

## 部署记录

- 本地打包 integration 更新（`web/{app.js,app.css,sw.js}`、`server/src/{index.js,course-search.js}`、`server/package*.json`、`server/node_modules/minisearch`）与 ai-engine 更新（`src/{context.js,server.js}`、`package*.json`），`cat | ssh` 上传 → `docker cp` 解包到 `/app`。
- 踩坑：AI 引擎容器默认用户是 `node`（uid 1000），`src/context.js` 是 root 所有 644，普通 `docker exec` 解包报 `can't remove old file src/context.js: Permission denied`；改用 `docker exec -u 0 studyflow-ai-engine-1 sh -c "tar -xzf ..."` 解包成功。integration 容器是 root，直接解包即可。
- `docker commit` 更新 `studyflow-integration:0.2.0` 与 `studyflow-ai:0.2.0` → `docker compose --env-file .env --profile core --profile relay up -d --no-build --force-recreate integration ai-engine`。
- 上线后发现引用跳转用平滑滚动在长按 + 3D 课时的页面到位较慢，改为 180ms / 900ms 两次即时定位并给 `.is-cited` 持久边框高亮，第二次部署仅更新 `web/{app.js,app.css,sw.js}`（SW 缓存 `studyflow-v0.21.0-2`），重新 commit + recreate integration。
- 无数据库迁移 / 环境变量变更；生产 integration 镜像保留此前安装的 NumPy 2.5.5 与全部 v0.20 静态资源。

## 边界

- 当前检索范围是 4 门内置课程（118 个片段），不含 PlayEdu 上传的课件 / 视频 / 教师资料；这些外部材料如需进入知识库仍走 RAGFlow 等重型方案（可选扩展，不在必装栈内）。
- 检索是 BM25 关键词 + 中文字符二元切分，未引入向量 embedding / 重排模型；内置课程规模小，实测命中稳定，若未来课程数量到数百节可再换语义检索。
- 引用由服务端检索确定并独立于模型输出，模型能否充分引用原文仍受免费模型池输出质量影响；上下文里已明确要求优先依据片段并不得编造。
