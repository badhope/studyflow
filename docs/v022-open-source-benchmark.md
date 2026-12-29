# v0.22.0 开源对标学习报告（逐个克隆与拆解）

- 参考仓库目录：`/home/user/Doubao/chats/38461731475094274/_open-source-refs/`（主项目目录下、仓库外；全部 `--depth 1` 浅克隆，不提交进 StudyFlow 公开仓）
- 拆解原则：先看真实源码/文档，再决定「直接引用 / 借机制自写 / 只做参考 / 明确不用」；许可证逐项确认，AGPL/GPL 系不拷贝代码。
- 本轮直接落地：**P0-A 导师长期学习记忆**（DeepTutor）、**P0-B 自测误解分支反馈**（Oppia）、**P0-C 注意力分步交互**（Transformer Explainer）。

## 0. 克隆清单与许可证

| 项目 | 仓库 | 克隆 commit | 体积 | 许可证 | 本轮结论 |
|---|---|---|---|---|---|
| DeepTutor | `HKUDS/DeepTutor` | `514d192` | 262M | Apache-2.0 | 采纳 L1/L2/L3 可审计记忆、客观性护栏、引用优先 |
| Oppia | `oppia/oppia` | `0678196` | 379M | Apache-2.0 | 采纳 exploration 误解分支反馈到自测题 |
| Transformer Explainer | `poloclub/transformer-explainer` | `bfe50af` | 1.2G | MIT | 采纳 Q/K/V → 打分 → Softmax → 输出的分步交互 |
| CNN Explainer | `poloclub/cnn-explainer` | `d0971f9` | 45M | MIT | 参考卷积核/激活细节钻取，不整体替换现有 3D 剧场 |
| TensorFlow Playground | `tensorflow/playground` | `02469bd` | 676K | Apache-2.0 | 参考数据集/特征/超参联动，保留现有 MLP 训练场 |
| LLM Visualization | `bbycroft/llm-viz` | `9da9374` | 14M | MIT | 参考 3D 分层与推理时间线，后续 Transformer 3D 章节用 |
| TensorSpace | `tensorspace-team/tensorspace` | `eec8a46` | 2.2G | Apache-2.0 | 只参考 3D 张量/特征图表达，项目偏老不引入 |
| 3d-force-graph | `vasturiano/3d-force-graph` | `4a75401` | 6.8M | MIT | 保留自研星图；节点规模变大时再接力导向布局 |
| pyKT | `pykt-team/pykt-toolkit` | `ccbaf37` | 105M | MIT | 记录知识追踪模型与数据协议，作为下一阶段学情升级 |
| LearnHouse | `learnhouse/learnhouse` | `a5c41e3` | 195M | AGPL-3.0 | 参考块编辑器/课程/AI 导师信息架构，不复制代码 |
| JupyterLite | `jupyterlite/jupyterlite` | `7829d9f` | 21M | BSD-3-Clause | 参考浏览器内核/notebook 单元，多单元格实验下一阶段 |
| ClassQuiz | `mawoka-myblock/ClassQuiz` | `9b72324` | 11M | MPL-2.0 | 参考实时答题房间/计分节奏，暂不引入 |
| BigBlueButton | `bigbluebutton/bigbluebutton` | `215042b` | 137M（sparse） | LGPL（官网） | 参考分组讨论/白板/投票/学情面板；现有 LiveKit+SRS 不替换 |

> 已核对 LICENSE 文件：DeepTutor、Oppia、TensorFlow Playground、TensorSpace 为 Apache-2.0；Transformer Explainer、CNN Explainer、llm-viz、3d-force-graph、pyKT 为 MIT；JupyterLite 为 BSD-3-Clause；ClassQuiz 为 MPL-2.0；LearnHouse 为 AGPL-3.0。BigBlueButton 本次 sparse checkout 只拉取 `bigbluebutton-html5` 与 `docs`，未拉根目录 LICENSE，按官网公开许可记录为 LGPL，不复制代码。

## 1. DeepTutor（HKUDS）→ 导师长期记忆

**实际读过的文件**
- `docs/pages/zh-cn/docs/learning-workspace/memory.md`、`mastery.md`
- `deeptutor/services/memory/__init__.py`、`paths.py`、`trace.py`、`recall.py`、`store.py`、`consolidator/guards.py`
- `deeptutor/capabilities/mastery/memory.py`、`loop.py`、`snapshot.py`

**值得学的机制**
1. **L1 / L2 / L3 分层**：L1 是可追溯的原始实体/事件；L2 是按界面（chat / quiz / kb / notebook 等）抽取的事实并靠 ID 回指 L1；L3 是 profile / recent / scope 的跨界面综合。它刻意不做「隐藏向量库」，而是让每条结论能回到原始依据。
2. **证据可审计**：L3/L2 文本旁带引用；`recall.recent` 只返回标签、时间与 `days_ago`，不读正文，避免在交互路径上泄漏或拖慢；`mastery/memory.py` 明确告警「对话摘要只是记忆，不是权威进度或原文依据，进度看 mastery state，事实看 original sources」。
3. **客观性护栏**：`consolidator/guards.py` 屏蔽 `deeply / truly / mastered / expert in / 完全掌握 / 完美掌握 / 专家 / 总是 / 从来不` 等绝对化措辞（引号内的用户原话除外）。
4. **掌握路径**：一个目标拆成 knowledge points，区分「评估通过」和「学生自己声明掌握」两条记录；有前置知识检查、到期复习、模块综合检查；一次只推进一步，题卡结束回合，答完记证据。
5. **每题评估/证据类型**：记忆型、流程型、概念型、设计型分别决定什么算掌握；避免「看懂答案就算会」。

**我们原来的问题**
- v0.21 AI 导师每轮只是把当前学情块 + 课程检索块塞进上下文；没有独立、可查看的长期记忆层，也没有把「最近错题 → 薄弱知识点 → 下一步」用证据链串起来；回答里说「你最近…」缺少稳定依据。
- 每次对话都重复拼大段学情，缺少「记忆不是权威、原文优先」的边界说明。

**v0.22.0 落地（已实现）**
- 新增 `integration/server/src/learner-memory.js`（纯函数）：把课程进度、知识点测评、错题本、下一步和教师带学方式整理成 L1 证据 / L2 事实 / L3 综合，每条事实带 `evidence` 引用与深链；不用 LLM 生成，避免额外成本与编造。
- 新增 `GET /api/assistant/memory`（学员看自己；教师可按已授权班级传 `studentUid` 查看学员），并接入 `/api/assistant/tutor` 返回；15 秒进程内缓存，支持 `refresh=1` 强制重建。
- 导师上下文新增 `## 导师长期记忆` 块（与 RAG 原文块、本轮学情并列），写入「自然引用最多 1 条、不得暴露内部编号、冲突时以知识图谱和课程原文为准、没有记录不编造」规则。
- AI 页面新增「导师记忆」卡片：综合结论、薄弱知识点/最近错题两条事实、3 个下一步动作、「查看记忆依据」折叠列表（可点回错题本/课程/原卷）、「重建记忆」按钮；错题本路由支持 `?kp=` 与 `?status=pending` 深链筛选。
- 采用 DeepTutor 的客观性护栏：记忆生成与测试禁用「完全掌握 / 彻底掌握 / 完美掌握 / 专家」等绝对化词。

**明确不学**
- 不搬它的文件式 JSONL/每用户目录与 LLM 整理器：我们的学习记录已经在 MySQL，确定性聚合更可靠、零模型成本；也不新增 Python 服务。
- 不把对话原文写进长期记忆：只存结构化学习证据。

## 2. Oppia → 自测误解分支反馈

**实际读过的文件**
- `core/templates/domain/exploration/state.model.ts`、`answer-group.model.ts`、`outcome.model.ts`
- `extensions/interactions/`（MultipleChoiceInput、NumericInput、CodeRepl、Continue 等）
- `core/templates/pages/exploration-player-page`、`exploration-editor-page` 目录结构

**值得学的机制**
- 课程是状态机式 exploration：每个 state 包含一组 answer groups，按学生选择/答案命中不同规则，每个结果可带针对性反馈和跳转目标；还有 hint、参数、版本历史和编辑器。
- 核心不是「答对/答错」二分，而是**按误解分支**：同一道题不同错误选项得到不同解释与下一步。

**我们原来的问题**
- 课时自测只有「答对显示解析 / 答错再想一想」，所有错误选项反馈相同；答错后没有利用该选项的诊断价值。

**v0.22.0 落地（已实现）**
- `builtin-courses.js` 给深度学习 7 课共 14 道自测题补齐 `optionFeedback`（按选项索引，正确选项留空），覆盖全部错误选项。
- 课时页自测交互：第一次答错 → 禁用该错误选项并展示针对该选项的反馈，可换选项重试；可点「看完整解析」；继续答错 → 自动给出该选项错因 + 完整解析；最终选对才 `setLessonQuiz` 记入学习分析，并提示排除了几个错误选项。
- 其他 3 门内置课程没有 `optionFeedback` 时保持原行为（向后兼容降级）；服务端单测校验 7 课 14 题反馈数量、正确项留空、错误项非空。

**明确不学**
- 不搬 Oppia 整套 Angular 编辑器、状态版本/迁移与规则 DSL：体量和数据模型都不匹配，课程编辑器留作后续路线；本轮只吸收「按误解分支」这一核心教学机制。

## 3. Transformer Explainer → 注意力分步交互

**实际读过的文件**
- `src/components/QKV.svelte`、`AttentionMatrix.svelte`、`Attention.svelte`、`LinearSoftmax.svelte`、`Temperature.svelte`、`ProbabilityBars.svelte`、`Sankey.svelte`
- `src/store/index.ts`、`src/utils/data.ts`

**值得学的机制**
1. 把 Transformer 拆成「Embedding → QKV → Attention（矩阵/头切换）→ MLP → Linear+Softmax → Sampling」的可点击步骤；Q/K/V 用蓝/红/绿三色向量在 token 列上对齐，扫过某个 token 时联动高亮。
2. 每个抽象层级可展开到具体数值/矩阵；实时调整 temperature、top-k、top-p 观察概率分布。
3. 浏览器内真实 GPT-2 推理，不用预录动画。

**我们原来的问题**
- 第 5 课注意力实验室只有「选 query 词 → 弧线/权重条」一个视图，Q/K/V 怎么来、为什么 softmax、因果掩码只作用在打分之后，这些过程藏在文字里，学生看不到中间量。

**v0.22.0 落地（见 P0-C 实现）**
- 在现有注意力实验室增加「推理分步」五步：输入 token → Q/K/V 向量 → 缩放点积打分（含因果掩码 -∞）→ Softmax 归一化 → 加权输出；每步展示对应数值矩阵/向量条与公式，并与现有弧线、权重条、3D 注意力光束联动（切换查询词或步骤时同步 3D 场景高亮）。
- 不引入 Svelte 或 GPT-2 权重文件；用确定性小向量在浏览器内实时计算真实 softmax/点积，保留零依赖、体积小的优势。后续若要接真实小模型推理，可另开「真实下一词预测」章节。

## 4. CNN Explainer → 卷积层钻取

- 读过：`src/config.js`（层配色 scale、12 层概述、类别名）、`src/detail-view/Convolutionview.svelte`、`KernelMathView.svelte`、`Activationview.svelte`、`Poolview.svelte`、`src/overview/*`。
- 可学：每个卷积层都有「卷积动画 / kernel 数学手算 / 激活 / 池化」细节视图，数值用热力图配色，层间用 overview 串联。
- 我们的现状：第 4 课已有可涂画 7×7 输入、切换卷积核、步幅/补零、扫描的 2D 实验 + 3D 卷积剧场，动手性强于 CNN Explainer 的固定 TinyVGG 示例。
- 结论：**保留现有实验**；借鉴其「点开某一个核/输出像素看手算」作为后续增强，不在本轮引入 TensorFlow.js CNN 模型或 Svelte。

## 5. TensorFlow Playground → MLP 训练场对照

- 读过：`src/dataset.ts`、`heatmap.ts`、`linechart.ts`、`nn.ts`、`playground.ts`、`state.ts`。
- 可学：数据分布（圆形/异或/螺旋/高斯）与特征选择、网络结构、学习率/激活/正则化、批次大小统一在一个 state 中联动；训练用 requestAnimationFrame 逐轮更新，热力图与损失曲线同步。
- 我们的现状：v0.19 已接 TensorFlow.js 做真实 MLP 训练（决策边界 + 损失曲线）；可补数据分布/特征开关等参数表达，列入后续路线，本轮不重写。

## 6. LLM Visualization（bbycroft/llm-viz）

- 读过：`src/llm/GptModel.ts`、`GptModelLayout.ts`、`LayerView.tsx`、`PhaseTimeline.tsx`、`DataFlow.ts`、`ModelCard.ts` 等目录。
- 可学：3D 张量维度用颜色区分（序列/特征/头）、层块在 3D 空间排布、逐 token 的 phase timeline、点击层展开内部计算。
- 结论：作为后续「Transformer 3D 章节」的最高视觉标杆；当前 3D 星图的切面晶体已较完整，本轮不移植其 Next.js/WebGL 渲染栈。

## 7. TensorSpace

- 读过：`src/elements/`（FeatureMap、GridAggregation、MapAggregation、NeuralQueue、OutputMap3d 等）与 `src/configuration/ModelConfiguration.js`。
- 可学：每层张量体、特征图切片、层间过渡动画的组织方式。
- 结论：项目明显偏老（依赖旧版 TF.js/Three.js），仓库 2.2G；只作为 3D 层表达的参考，**不引入**。

## 8. 3d-force-graph

- 读过：`src/3d-force-graph.js`（Kapsule 绑定 three-forcegraph/three-render-objects，暴露 `d3Force`、`d3ReheatSimulation`、`onEngineTick`、`nodeThreeObject`、`linkDirectionalParticles` 等）。
- 可学：力导向布局、节点/连线自定义 3D 对象、相机自动适配、粒子流向。
- 结论：我们的知识星图节点较少（15 个）且已有手调布局与切面晶体造型，**保留自研**；当课程图扩到上百节点或需要自动重排时，再借 `three-forcegraph` 只做布局层。

## 9. pyKT

- 读过：`pykt/models/`（dkt、akt、simplekt、gkt、dkt_forget、atdkt 等大量模型）、`pykt/datasets/`（data_loader 等）、`pykt/preprocess/`。
- 可学：DKT/AKT/simpleKT 等知识追踪模型、标准化的答题序列切分与评估协议、`question_id/student_id` 映射。
- 结论：我们目前题库抽样和错题记录还在早期，直接上深度知识追踪样本不足；先把错题/掌握数据继续积累，后续用离线脚本按 pyKT 协议评估，再决定是否接入预测掌握率。本轮不引入 Python 依赖。

## 10. LearnHouse（AGPL-3.0，仅参考）

- 读过：`README.md`、`apps/web/services/blocks/{Quiz,CodePlayground}`、`apps/web/app/editor/course`、`apps/api/src/services/blocks` 目录。
- 可学：Notion 风格 `/` 块编辑器、课程章节 + lesson blocks、AI 课程规划/课程内导师、测验/代码块直接嵌入课时、版本历史与协作。
- 结论：许可证是 AGPL-3.0，**不复制代码、不并入**；界面与信息架构可参考。我们的内置课程目前用 `builtin-courses.js` 数据驱动，下一步可做「块数据结构 + 教师可视化编辑」，但需单独设计和确认。

## 11. JupyterLite

- 读过：`packages/`（application、kernel、contents、services、session 等）、`py/`、`app/`。
- 可学：完全浏览器内的 JupyterLab、Pyodide/Xeus 内核、notebook 单元模型、可嵌入的静态部署。
- 结论：我们 v0.20 的课程代码运行已经能单段运行 Python/JS，先补「多单元格 + 保存输出」更划算；JupyterLite 整套偏重，作为多单元格实验的后续选项。

## 12. ClassQuiz（MPL-2.0）

- 读过：`classquiz/socket_server/{session,player,models,helpers}.py`、`classquiz/routers/`、`frontend/src`。
- 可学：Kahoot 式实时房间、玩家会话/计分/排行榜、Kahoot 导入、题目倒计时。
- 结论：当前随堂测验/抢答是教学任务链的一环，暂不引入实时游戏化房间；后续可单独做「课堂竞赛模式」并注意 MPL-2.0 文件级许可。

## 13. BigBlueButton（LGPL，仅参考）

- 读过：`bigbluebutton-html5/imports/ui/components/`（breakout-room、poll、notes、presentation、learning-dashboard、audio-captions、raisehand-notifier 等）。
- 可学：分组讨论室、共享白板/笔记、投票、举手、学习分析面板、课堂录制。
- 结论：我们已用 LiveKit + SRS 搭好直播/推流骨架，不需要替换；分组讨论、课堂白板与课堂分析面板列入直播课堂后续路线，不引入 BigBlueButton 重型栈。

## 14. 本轮「改正」清单（对照结论）

| 原问题 | 来源参考 | v0.22.0 改法 | 状态 |
|---|---|---|---|
| AI 导师没有长期记忆，回答里的「你最近…」不可追溯 | DeepTutor | 新增 L1/L2/L3 学习记忆模块 + API + 上下文注入 + AI 页记忆卡片 + 证据深链 | 已实现 |
| 自测答错只有统一「再想一想」 | Oppia | 14 道深度学习自测题全部加按选项误解反馈、可重试/看解析/最终记入掌握 | 已实现 |
| 注意力实验看不到 Q/K/V 与 softmax 中间过程 | Transformer Explainer | 注意力实验加五步推理分步（输入→QKV→打分→Softmax→输出）并联动 3D 光束 | 已实现 |
| AI 页面记忆/来源信息分散，缺少可点击的下一步 | DeepTutor / Oppia | 记忆卡片给 3 个深链动作（错题本按知识点筛选 / 回到课时自测 / 让导师从薄弱点带学） | 已实现 |
| 知识星图规模扩大后布局可能僵硬 | 3d-force-graph | 明确保留自研视觉；记录 `three-forcegraph` 作为百节点后布局备选，不在 15 节点时过度改造 | 评估完成，暂不动 |
