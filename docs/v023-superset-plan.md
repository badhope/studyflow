# v0.23.0 全量吸收计划：只能比开源参考多，不能比他们少

> 状态：已全部完成并上线（验收见 `docs/v023-superset-acceptance.md`）。

> 目标：把 13 个参考项目中还能补的能力全部补齐，并在每个维度保留 StudyFlow 已经超出参考的能力；不改坏已有功能，不引入 AGPL/GPL 代码，不把 Git 当参考仓存储。
> 验收口径：每个参考项目至少 1 项新增或加强能力；新增能力都要在真实页面/接口可操作，后端纯函数有单测，生产端 Playwright 走真实域名。

## 1. 差距 → 本轮动作矩阵

| 参考项目 | 参考能力 | StudyFlow v0.22 已有 | v0.23.0 补齐/超出 |
|---|---|---|---|
| DeepTutor | L1/L2/L3 可审计记忆；掌握路径（先修检查、到期复习、模块综合、证据类型）；客观性护栏 | 记忆分层 + 证据深链 + 护栏 + 学情快照 | 新增 `mastery-path.js`：先修检查、1/3/7 天间隔复习、模块综合检查、证据类型（记忆/概念/流程/设计）；`/api/student/mastery-path` 与 `/api/assistant/memory` 返回掌握路径；AI 上下文注入「掌握路径」；AI 页展示掌握路径步骤 |
| Oppia | exploration 状态机；按误解分支反馈；hint 提示；版本历史 | 14 题 optionFeedback 分支 + 可重试 + 看解析 | 全部自测题增加渐进式提示 `hints` 与「给一个提示」按钮；课程块编辑器提供版本历史/恢复 |
| Transformer Explainer | Q/K/V → 注意力 → 多层/多头 → MLP → logits → temperature/top-k/top-p 采样 | 5 步注意力 + 因果掩码 + 2D/3D 联动 | 新增「多头注意力 + 残差/LayerNorm + FFN + 下一词 logits 与 temperature/top-k/top-p 采样」实验；3D 场景增加 Transformer 层栈与阶段时间线 |
| CNN Explainer | 卷积层 animation / kernel 数学手算 / 激活 / 池化钻取 | 可涂画 7×7、卷积核/步幅/补零、扫描、2D+3D 剧场 | 点击任意输出像素展开 3×3 手算表（逐项乘积、求和、激活）；增加 ReLU 激活热力图与 2×2 最大池化视图 |
| TensorFlow Playground | 数据集（圆/异或/螺旋/高斯）、特征开关、网络结构/激活/优化器/正则化/学习率、损失与测试 | 双月/圆/异或、隐藏宽度、激活、优化器、学习率、真实 TF.js 训练 | 增加螺旋、高斯数据集；特征开关（x1/x2/x1²/x2²/x1x2）；L2 正则强度；batch size；训练/测试双损失与测试准确率 |
| LLM Visualization | 3D 层块、维度染色、逐 token phase timeline、点击层查看 | 3D 注意力光束 + 切面晶体知识星图 | 第 5 课 3D 场景加入 Embedding/Attention/FFN/Output 层块、token 流与阶段时间线，与 2D 实验步骤同步 |
| TensorSpace | 3D 张量/特征图/层间过渡 | 3D 卷积剧场已有层/特征图 | 3D CNN 场景与 2D 特征图/池化联动说明，保留现有 3D 视觉；不引入旧栈 |
| 3d-force-graph | 力导向布局、节点拖拽、聚焦、相机 | 3D 星图旋转/缩放/点击/节点详情 | `tutor-3d.js` 增加星盘/力导向布局切换、搜索并聚焦知识点、聚焦选中镜头动画 |
| pyKT | DKT/AKT/simpleKT 知识追踪、答题序列切分、评估协议 | 按测评事件的规则薄弱知识点统计 | 新增 `knowledge-tracing.js`：BKT + 逻辑特征（近因、次数、难度）预测每个知识点掌握概率，输出推荐下一知识点和序列证据；API + 学习分析/AI 页卡片 |
| LearnHouse | 块式课程编辑、版本历史、课程内 AI 导师 | 内置课程数据驱动只读，AI 导师已有 | 新增教师课程块编辑器（段落/标题/要点/提示/代码块、上下移动、保存草稿、发布、版本历史与恢复），学员课时页展示已发布补充块 |
| JupyterLite | 浏览器 notebook 单元、运行、保存输出 | 单段课程代码运行器 | 深度学习第 6 课新增多单元格 Notebook：新增/删除/上移下移、单步/全部运行、执行计数、保存输出到本地、重置样例 |
| ClassQuiz | 实时答题房间、计分、排行榜、倒计时 | 随堂测验/抢答/投票 | 新增课堂知识竞赛：教师从随堂测验创建竞赛、每题倒计时、学员作答按正确+速度计分、实时排行榜、教师结束/重开 |
| BigBlueButton | 分组讨论/白板/投票/举手/学情面板/录制 | 签到/抢答/投票/讨论/直播/学情分析 | 新增课堂白板（保存笔画、清空）、举手队列（学生举手/教师处理）；分组与投票、学情面板、直播保留并互相跳转 |

## 2. 验收与版本

- 版本升至 `0.23.0`（integration/server、ai-engine、ENGINE_VERSION、SW 缓存 `studyflow-v0.23.0-1`）。
- 新表只加 `integration_*` 表，不改 PlayEdu / SurveyKing 上游表；所有新表 `CREATE TABLE IF NOT EXISTS` 自动建。
- 单测：新增 mastery-path、knowledge-tracing、quiz hints/课程块校验；原有 12 + AI 12 保持通过。
- 生产端 Playwright：覆盖 2D/3D 实验、Notebook、知识追踪卡片、教师块编辑器、课堂白板/举手/竞赛、星图布局/搜索、零 pageerror / console error、手机端零横向溢出。
- 交付：`docs/v023-superset-acceptance.md`、README、architecture、licenses、runbook、6+ 张实拍 WebP 截图；三端 main + tag `v0.23.0`。
