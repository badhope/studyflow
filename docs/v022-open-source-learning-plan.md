# v0.22.0 开源对标学习与整改计划

> 目标：把上一轮筛出的开源参考项目逐个克隆、拆解，提炼能直接用的设计与实现；把 StudyFlow 当前偏弱的地方逐项改正，形成版本 `v0.22.0` 并完成本地/线上验收、三端同步。参考仓库统一放在 `_open-source-refs/`（主项目目录下、StudyFlow 仓库外），不把第三方源码或大文件提交进公开仓库，许可证逐项登记。

## 0. 当前基线与问题判断（v0.21.0）

- 已有底座：PlayEdu 课程 + SurveyKing 考试 + kkFileView + SRS + LiveKit + RAGFlow + ruoyi-vue-pro；自研 `integration/`（Node 22 + Express 5 + MySQL + 无构建 SPA）与 `apps/ai-engine/`。
- 已有学习能力：深度学习核心课 7 课 / 7 个 2D 实验室 / 7 个 3D 剧场 / 3D 知识星图 / MLP 训练场 / 3D 工具箱 / AI 导师带学 + v0.21 课程原文 MiniSearch RAG 与引用跳转。
- 主要短板（待用参考项目核对并修正）：
  1. **AI 导师没有长期学习记忆**：每轮只带当前学情块 + 检索原文，记不住历史错题、薄弱知识点变化与已经用过的讲解方式，也没有可检查的“导师记忆”面板。
  2. **课程自测是线性判分**：既没有 Oppia 式“按误解分支反馈 + 再试一次”，也没有把自测结果回写为导师记忆。
  3. **3D 剧场与真实模型推理之间还有断层**：MLP 训练场已接 TensorFlow.js，但 CNN / 注意力 / Transformer 仍以预设动画与手写权重为主，缺少 Transformer Explainer 式“分步解释 + 真实数据 + 参数可调”的闭环。
  4. **课程页面偏长、交互密度不均衡**：参考 Oppia 的短步骤/分支探索与 LearnHouse 的块式课程结构，继续压缩长页面、强化下一步动作。
  5. **学情分析偏规则统计**：还没有知识追踪模型（pyKT 方向），作为后续数据积累后的升级路径。
  6. **课堂互动与代码实验**：ClassQuiz 的实时竞赛感、JupyterLite/Pyodide 的多单元格实验，作为下一阶段储备。

## 1. 逐个克隆与拆解清单（阶段一）

参考仓库目录：`/home/user/Doubao/chats/38461731475094274/_open-source-refs/`（`--depth 1` 浅克隆，保留各项目 LICENSE）。

| 顺序 | 项目 | 克隆地址 | 重点拆解内容 | 预计用途 |
|---|---|---|---|---|
| 1 | DeepTutor | `HKUDS/DeepTutor` | L1/L2/L3 学习记忆、Memory Graph、引用链、掌握路径、quiz 生成、课程检索编排 | AI 导师长期记忆与带学闭环 |
| 2 | Oppia | `oppia/oppia` | exploration 状态机、误解分支反馈、课程版本与参数、编辑器交互 | 自测分支反馈与课时步骤 |
| 3 | Transformer Explainer | `poloclub/transformer-explainer` | 浏览器 GPT-2 推理、attention/Sankey 分步、temperature/top-k/top-p、抽象层级切换 | 第 5 课注意力/Transformer 交互升级 |
| 4 | CNN Explainer | `poloclub/cnn-explainer` | 卷积层/卷积核/激活的钻取交互、层间导航 | 第 4 课 CNN 实验室对照 |
| 5 | TensorFlow Playground | `tensorflow/playground` | 特征/数据分布/超参联动、训练反馈节奏 | MLP 训练场对照 |
| 6 | LLM Visualization | `bbycroft/llm-viz` | 3D LLM 内部结构、步进式推理、张量维度染色 | 3D 知识星图与 Transformer 章节视觉标杆（许可证先核对） |
| 7 | TensorSpace | `tensorspace-team/tensorspace` | 3D 张量层、特征图可视化、模型加载管线 | 3D 神经网络层表达参考（老旧，不直接引入） |
| 8 | 3d-force-graph | `vasturiano/3d-force-graph` | 力导向布局、节点拖拽/聚焦/相机控制 | 大型知识图谱布局备选 |
| 9 | pyKT | `pykt-team/pykt-toolkit` | DKT/AKT/simpleKT 数据协议、掌握预测、评测指标 | 学情知识追踪升级路线 |
| 10 | LearnHouse | `learnhouse/learnhouse` | 块编辑器、课程组织、作业/讨论、代码实验、分析面板 | 课程信息架构与编辑体验（AGPL，仅参考） |
| 11 | JupyterLite | `jupyterlite/jupyterlite` | 浏览器内核、notebook 单元、静态部署 | 代码实验从单段升级为多单元格 |
| 12 | ClassQuiz | `mawoka-myblock/ClassQuiz` | 实时答题、计分排行榜、课堂节奏 | 随堂测验/抢答游戏化备选 |
| 13 | BigBlueButton | `bigbluebutton/bigbluebutton` | 分组讨论室、白板、投票、课堂录制 | 直播课堂能力对照（LGPL，不替换 LiveKit） |

> 每个项目拆解输出统一记录到 `docs/v022-open-source-benchmark.md`：项目定位 / 实际读过的目录与文件 / 可复用机制 / 与 StudyFlow 的差距 / 拟落地项 / 许可证与是否直接引入 / 明确不学的部分。

## 2. 改造优先级与验收标准（阶段二）

拆解后按“用户价值 × 与现有架构契合度 × 许可证安全”排序，至少落地下面三项，其余进入版本路线图：

### P0-A：AI 导师长期学习记忆（DeepTutor 启发）
- 后端从已有 `quiz_attempt / exam_grade / wrong_book / learn_event / 课时进度` 汇总出可追溯的「学习记忆」：薄弱知识点、最近错题、已掌握变化、学习节奏；不新增敏感数据。
- 新增只读接口 `GET /api/assistant/memory`（学员看自己，教师看班级/学员授权范围），返回记忆条目 + 依据引用（指向错题本/分析/课时的深链）。
- AI 导师上下文注入记忆块（而非整段原始日志），回答里能引用“根据你最近的错题…”，并在 AI 页面提供可展开的「导师记忆」面板，展示记忆来源与更新时间；提供刷新/重建记忆动作并保持幂等。
- 验收：单测覆盖记忆聚合与上下文生成；真实对话中模型引用薄弱点；桌面/手机无溢出；数据清理后可重建。

### P0-B：课程自测误解分支反馈（Oppia 启发）
- 内置课程自测题增加按选项的误解反馈（`optionFeedback` / `hint`），答错时展示针对该误解的短反馈 + 重试一次，再展示完整解析；保留原有判分与通过标准。
- 先给深度学习 7 课全部自测补齐误解反馈；数据结构向后兼容（没有反馈的课程保持原行为）。
- 验收：7 课逐题路径测试；桌面/手机截图；答错→反馈→重试→正确/看解析流程顺滑。

### P0-C：注意力 / Transformer 分步交互（Transformer Explainer 启发）
- 第 5 课注意力实验室增加「推理分步」：输入 token → Q/K/V → 缩放点积打分 → Softmax 加权 → 输出；每一步与现有 3D 注意力光束/热力图/权重百分比联动，可前进/后退/自动播放。
- 保留现有因果掩码、查询词切换；如果拆解发现可直接复用 MIT 代码，则复用其数学与交互结构并保留许可证声明。
- 验收：真实点击切换步骤和查询词，3D 场景、热力图、公式同步；手机 390px 可用。

### 其他整改（拆解后追加，不强行凑数）
- 课程长页的“下一步动作”收敛、知识星图可点击聚焦、AI 回答后的下一步建议（来自 Oppia / LearnHouse 的步骤化与转化）。
- 移除确认无用的旧手写逻辑与重复样式，不保留旧兼容；版本号统一 `0.22.0`，SW 缓存更新。
- 记录明确不引入项及理由（例如不替换自研星图、不合并 AGPL 代码、不引入 JupyterLite 整套重型环境等）。

## 3. 实施与验收流程（阶段三）

1. 克隆 13 个参考仓库到 `_open-source-refs/`；收集 LICENSE、目录、关键源码位置。
2. 每项目产出拆解笔记并汇总到 `docs/v022-open-source-benchmark.md`；同步更新 `docs/licenses.md` 参考项目清单。
3. 按 P0-A → P0-B → P0-C 实现；每项：先写/改测试 → 本地跑通 → 截图（桌面 + 手机）→ 记录到 `docs/v022-open-source-learning.md`。
4. 全量回归：`integration/server` 单测、`apps/ai-engine` 单测、本地端到端冒烟、生产部署后真实域名冒烟（真实模型 + 真实学员数据）、截图巡检。
5. 版本与发布：`0.22.0` 版本号、tag `v0.22.0`、README/架构/许可证/runbook 更新，GitHub/Gitee/GitCode 三端同步，线上 `/api/health` 与 SW 校验，清理临时测试对话与脚本。
6. 更新 `memory-hub/projects/studyflow.md`，交付验收文档与截图。
