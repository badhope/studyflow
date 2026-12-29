# v0.22.0 开源对标学习：逐个克隆、吸收与整改

日期：2026-12-30 · 线上：`https://study.badhope.top` · 版本：`0.22.0` · schemaVersion：`1` · SW：`studyflow-v0.22.0-3`（65 条预缓存）

这一轮按用户的「做一个计划，一个个去克隆，把有用的部分完全学过来，把不好的改正」执行：先写计划 `docs/v022-open-source-learning-plan.md`，把 13 个参考项目逐个浅克隆到仓库外 `_open-source-refs/`，逐个读源码/文档写出拆解报告 `docs/v022-open-source-benchmark.md`，再把最值得吸收的三项落地为代码，其他项明确「参考 / 以后再做 / 不引入」。

## 1. 参考项目克隆与拆解

13 个项目全部 `--depth 1` 克隆到 `/home/user/Doubao/chats/38461731475094274/_open-source-refs/`（StudyFlow 仓库外，不提交进公开仓）：

| 项目 | commit | 许可证 | 拆解结论 |
|---|---|---|---|
| DeepTutor | `514d192` | Apache-2.0 | 吸收 L1/L2/L3 可审计记忆、客观性护栏、掌握路径思路 |
| Oppia | `0678196` | Apache-2.0 | 吸收 exploration 误解分支反馈到课程自测 |
| Transformer Explainer | `bfe50af` | MIT | 吸收 Q/K/V → 打分 → Softmax → 输出五步交互 |
| CNN Explainer | `d0971f9` | MIT | 保留现有 CNN 实验，参考卷积核手算钻取后续增强 |
| TensorFlow Playground | `02469bd` | Apache-2.0 | 参考数据分布/特征/超参联动，保留现有 MLP 训练场 |
| llm-viz | `9da9374` | MIT | 作为后续 Transformer 3D 章节视觉标杆 |
| TensorSpace | `eec8a46` | Apache-2.0 | 仅参考 3D 张量/特征图组织，老旧不引入 |
| 3d-force-graph | `4a75401` | MIT | 保留自研星图，节点扩展后作为布局备选 |
| pyKT | `ccbaf37` | MIT | 记录 DKT/AKT/simpleKT 与数据协议，下阶段知识追踪 |
| LearnHouse | `a5c41e3` | AGPL-3.0 | 仅参考块编辑器与课程信息架构，不复制代码 |
| JupyterLite | `7829d9f` | BSD-3-Clause | 记录浏览器 notebook，多单元格实验下一阶段 |
| ClassQuiz | `9b72324` | MPL-2.0 | 参考实时答题房间/计分，暂不引入 |
| BigBlueButton | `215042b` | LGPL | 参考分组讨论/白板/投票/学情面板，现有 LiveKit+SRS 不替换 |

完整拆解见 `docs/v022-open-source-benchmark.md`（含实际读过的文件、吸收/不吸收理由）。

## 2. 三项直接落地

### P0-A AI 导师长期学习记忆（DeepTutor 启发）

- 新增纯函数模块 `integration/server/src/learner-memory.js`：
  - **L1 证据**：课程进度、薄弱知识点、最近错题、下一步建议，每条带时间与深链（`#/learn/...`、`#/student/wrong-book?kp=...`）。
  - **L2 事实**：课程掌握、薄弱知识点、最近错题、下一步建议，每条标注 `evidence` 引用 ID。
  - **L3 综合**：headline / profile / recent / scope，只用事实拼接，不做绝对化推断；禁用「完全掌握 / 彻底掌握 / 完美掌握 / 专家」等词（对齐 DeepTutor `consolidator/guards.py`）。
- 新增 `GET /api/assistant/memory`：学员读自己；教师凭已授权班级 + `studentUid` 读学员（缺少参数 400，非本班学员 404）；`refresh=1` 强制重建；默认 15 秒进程缓存。
- `/api/assistant/tutor` 返回 `memory`；AI 对话上下文新增 `## 导师长期记忆` 块（与 v0.21 课程原文检索、本轮学情并列），规则：最多自然引用 1 条、不暴露内部编号、冲突时以知识图谱和课程原文为准、无记录不编造。
- AI 页面新增「导师记忆」卡片：headline、掌握摘要、薄弱知识点 / 最近错题、3 个可点动作（含「让 AI 导师从薄弱点带我」自动填入对话）、「查看记忆依据」展开 L1 原始记录与时间、「重建记忆」按钮；桌面 / 手机单列适配。
- 错题本路由支持 `?kp=` / `?status=pending` 深链筛选，记忆动作可直接落到对应知识点或待攻克错题。
- 行为边界：只汇总平台结构化学习记录，不读聊天原文、不调用模型生成记忆；没有错题数据时显示「当前没有待攻克的错题知识点记录」，不伪造。

### P0-B 课程自测误解分支反馈（Oppia 启发）

- `integration/web/builtin-courses.js` 深度学习 7 课 14 道自测题全部新增 `optionFeedback`（按选项索引，正确项留空），每个错误选项都有针对性错因反馈。
- 课时页自测交互：
  - 第一次答错：禁用该选项并标记 `.wrong`，显示「这个选项没有抓住关键」+ 该选项误解反馈，可换选项重试；提供「还是卡住？看完整解析」。
  - 第二次答错：显示该选项错因 + 完整解析，仍可继续选择正确项。
  - 最终选对：显示「答对了」+ 完整解析，并按原 `setLessonQuiz` 口径记入学习分析；如曾排除错误选项，会提示「你排除了 N 个错误选项」。
- 其他 3 门内置课程未配置 `optionFeedback` 时保持原行为，不强行生成字段。
- 服务端测试 `course-feedback.test.js` 校验 7 课 14 题反馈数量、正确项留空、错误项非空与其他课程兼容。

### P0-C 注意力 / Transformer 五步交互（Transformer Explainer 启发）

- 新增共享模块 `integration/web/dl-attention.js`：5 词序列（小猫 / 坐在 / 垫子 / 上 / 打呼噜）+ 4 维教学嵌入 + Q/K/V 投影 + 教学放大系数；浏览器内**真实计算**缩放点积打分 `q·k/√4`、因果掩码 `-∞`、数值稳定 Softmax、加权 context 向量；2D 实验室与 3D 光束共用同一份权重。
- 第 5 课注意力实验室升级为五步：
  1. 输入 Token 嵌入（5×4 向量表，当前 query 高亮）
  2. Q / K / V（query 的 Q、5 个词的 K/V 表）
  3. 缩放点积（q·k、÷√4 打分、掩码后面向 softmax）
  4. Softmax（exp(s−max)、权重 α、合计行）
  5. 加权输出（context 4 维向量、各词贡献条）
- 步骤条支持上一步 / 下一步 / 自动播放（3.2 秒一步，自动从末步回到第 1 步）；点击 token 可切换 query（前两步点词自动跳到 Softmax）；因果掩码在打分/Softmax/输出中均可见。
- 联动 3D 注意力剧场：`dl-scenes.js` 改用同一份 5 词与真实权重；2D 实验室通过 `sf-attention-sync` 事件同步 query、步骤与因果掩码，3D 字幕显示 `Softmax · Query：垫子 → ...`、`加权输出 · Query：...`；输入/QKV 步骤隐藏光束，打分/Softmax/输出恢复光束并随步骤调整脉冲速度，3D 实例 dispose 时移除监听。
- 手机端：隐藏舞台固定最小高度、放大 SVG token 文字（30px/21px 在 viewBox 内），token 与分数清晰可读；步骤条横滑、表格容器横滚而非页面横向溢出。

## 3. 修改文件

- 新增：`integration/server/src/learner-memory.js`、`integration/server/test/learner-memory.test.js`、`integration/server/test/course-feedback.test.js`、`integration/web/dl-attention.js`、`docs/v022-open-source-learning-plan.md`、`docs/v022-open-source-benchmark.md`、`docs/v022-open-source-learning.md`、`docs/screenshots/v22/*`（6 张 WebP）
- 服务端：`integration/server/src/index.js`（记忆聚合 / API / 上下文注入 / 错题本教师查看）、`package.json`、`package-lock.json`（`0.22.0`，`test` 改为 `node --test test/*.test.js`）
- AI 引擎：`apps/ai-engine/src/server.js`、`test/engine.test.js`、`package.json`、`package-lock.json`（版本 `0.22.0`）
- 前端：`integration/web/app.js`（记忆卡片 / 重建 / 错题本深链 / 自测分支反馈）、`app.css`、`dl-viz.js`（注意力五步）、`dl-scenes.js`（3D 同步）、`dl-attention.js`、`builtin-courses.js`（14 题 optionFeedback）、`sw.js`（`studyflow-v0.22.0-3`，65 条预缓存，新增 `/dl-attention.js`）
- 文档：`README.md`、`docs/licenses.md`、`docs/architecture.md`、`docs/runbook.md`、`integration/README.md`（发布时同步）

无新增数据表 / 迁移 / 环境变量 / npm 依赖。

## 4. 验收

### 单元测试

- `integration/server` `npm test`：**12 / 12**（课程检索 7、学员记忆 3、课程误解反馈 2）
- `apps/ai-engine` `npm test`：**12 / 12**
- 覆盖：L1/L2/L3 分层与证据深链、掌握/薄弱/错题/下一步排序、无数据降级、绝对化措辞护栏、14 题反馈完整性、未配置课程向后兼容。

### 生产真实域名端到端（无请求拦截，Playwright 43 / 43）

- 桌面 1440×960 学员：AI 记忆卡片存在、掌握摘要（已学完 4/7 节 / 9/14 / 9/15）、证据展开 2 条原始记录、重建记忆可用；自测答错显示 MSE 误解反馈、选项禁用、展开完整解析、重试选对「已答对 1/2」；注意力五步逐一点击、因果掩码 `−∞（遮住）`、3D 字幕 Softmax 同步、切到加权输出、点击 token 小猫同步、上一步/下一步/自动播放正常；错题本深链正常；零 pageerror / 零 console error。
- 手机 390×844：AI 记忆卡片零横向溢出、自测反馈零溢出、注意力五步与表格零页面横向溢出、截图确认 token 与分数可读；零 pageerror / 零 console error。
- 教师 API：`/api/assistant/memory?classId=1&studentUid=1` 200 且返回 L1/L2/L3；未指定学员 400。
- 真实模型调用：学员问「请结合你的长期记忆说说我现在学到哪里了，下一步应该先补什么？」→ 回答「你目前学到了第 5 课《序列建模：RNN、LSTM 与注意力》，前 4 节课的内容已经学完，自测正确率是 64%。下一步建议先补 RNN / LSTM 序列建模…」；测试对话 id=14 已删除。
- 线上 `GET /api/health` → `0.22.0 / schemaVersion 1`；`/sw.js` 缓存 `studyflow-v0.22.0-3`，预缓存 65 条含 `/dl-attention.js`。
- 生产实拍截图 `docs/screenshots/v22/`：`v22-ai-memory-desktop.webp`、`v22-ai-memory-mobile.webp`、`v22-quiz-feedback-desktop.webp`、`v22-attention-softmax-desktop.webp`、`v22-attention-output-desktop.webp`、`v22-attention-softmax-mobile.webp`。

### 部署记录

- 本地打包 `web/`（app.js / app.css / builtin-courses.js / dl-viz.js / dl-scenes.js / dl-attention.js / sw.js）、`server/`（index.js / learner-memory.js / package*.json）、`ai/`（server.js / package*.json）→ `cat | ssh` 上传生产机 → `docker cp` 进 `studyflow-integration-1` / `studyflow-ai-engine-1` → `docker exec -u 0` 解包覆盖 `/app` → `docker commit` 更新 `studyflow-integration:0.2.0` / `studyflow-ai:0.2.0` → `docker compose --env-file .env --profile core --profile relay up -d --no-build --force-recreate integration ai-engine`。
- 修复迭代：首次部署前端发现记忆卡片未展示掌握摘要、注意力默认 query 在最后一个词导致因果掩码不可见，已修正并二次部署；手机注意力舞台字号偏小，第三次只更 `app.css` + `sw.js`（缓存 `-3`）并重建 integration。

## 5. 边界与后续路线

- 记忆为确定性聚合，暂不持久化 L1 历史快照；刷新即按当前学习数据重建；不存聊天原文。后续可加「记忆变更历史」表或引入 DeepTutor 式 L2 摘要整理，但需保持证据链与可审计。
- 自测反馈覆盖深度学习 7 课 14 题；其他课程后续可按同一数据格式补齐，不强行生成。
- 注意力实验使用 4 维教学小向量（真实计算，不是 GPT-2 权重）；真实 GPT-2 级推理与温度/top-k 采样留作「下一词预测」章节，本轮不引入大模型权重。
- CNN Explainer 的 kernel 手算钻取、TensorFlow Playground 数据分布/特征开关、pyKT 知识追踪、JupyterLite 多单元格实验、ClassQuiz 竞赛房、BigBlueButton 式分组讨论/白板，均已记录在拆解报告作为后续路线，不在本轮硬搬。
