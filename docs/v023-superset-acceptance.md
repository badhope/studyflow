# v0.23.0 全量吸收验收：只能比开源参考多，不能比他们少

日期：2026-12-30 · 线上：`https://study.badhope.top` · 版本：`0.23.0` · schemaVersion：`1` · SW：`studyflow-v0.23.0-1`（67 条预缓存）

这一轮接着 v0.22.0 的 13 个开源参考项目拆解，把「还能补的能力全部补齐、已有超出项继续保留」：
新增 5 个原创新模块（`knowledge-tracing.js`、`mastery-path.js`、`course-blocks.js`、`notebook-lab.js`、`classroom-extras.js`）并扩展 `dl-attention.js` / `tutor-3d.js` / `dl-scenes.js` / `dl-viz.js` / `dl-toolbox.js`，新增 6 张 `integration_*` 业务表，全部`CREATE TABLE IF NOT EXISTS` 自动建，不改 PlayEdu / SurveyKing 上游表。

## 1. 13 个参考项目能力覆盖矩阵（本轮完成后）

| 参考项目 | 参考核心能力 | StudyFlow v0.23 对应能力 | 超出项 |
|---|---|---|---|
| DeepTutor | L1/L2/L3 记忆、掌握路径、先修检查、到期复习、证据类型、客观性护栏 | 原有记忆分层 + 证据深链；新增 `mastery-path.js`：先修检查、1/3/7 天间隔复习、模块综合检查、记忆/概念/流程/设计四类证据标准；`/api/student/mastery-path`、`/api/assistant/memory` 返回；AI 上下文注入「掌握路径下一步」+ 知识追踪预测；AI 页掌握路径卡片 | 与真实课程图谱、错题本、随堂测验/正式考试记录实时打通；无 LLM 成本、全确定性可审计；教师可按班级查看学员 |
| Oppia | exploration 状态机、按误解分支反馈、提示阶梯、版本历史 | v0.22 的 14 题 `optionFeedback` 分支反馈保留；14 题全部补 2 级渐进提示 `hints` 与「给一个提示」按钮；教师课程块编辑器提供发布版本历史 + 版本恢复 | 提示与误解反馈在自测题内组合使用；版本历史直接面向内置课时的教师补充块，不引入 Angular 规则 DSL |
| Transformer Explainer | Q/K/V → 多头注意力 → 残差/LayerNorm → MLP → logits → temperature/top-k/top-p 采样、分层展开 | 原有 5 步注意力保留；新增「Transformer 块 · 全链路」：2 个头并行权重、残差+LayerNorm、FFN 4→6→4、下一词 logits、温度 0.2–2.0、top-k、top-p 真实过滤与概率条；默认「垫子」→「上」49.6%，T=0.5 升至 77.5% | 2D 全链路与 3D Transformer 层栈共用同一套真实权重；3D 阶段时间线 6 步联动；无需加载 GPT-2 权重（零大文件依赖） |
| CNN Explainer | 卷积动画、kernel 数学手算、激活、池化钻取 | 原有可涂画 7×7 / 卷积核 / 步幅 / 补零 / 自动扫描保留；点击任意输出像素展开 3×3 逐项乘积手算表（输入 × 核 = 乘积、Σ、ReLU）；ReLU 激活热力图；2×2 最大池化对照视图 | 可自由涂画 + 3D 卷积剧场 + 手算钻取三合一 |
| TensorFlow Playground | 圆形/异或/螺旋/高斯数据、特征开关、网络结构、激活、优化器、学习率、正则化、训练/测试双损失 | 原 MLP 训练场（真实 TensorFlow.js）补：双螺旋 + 双高斯数据集；5 个特征开关（x₁/x₂/x₁²/x₂²/x₁x₂）；L2 正则；batch size 16/32/64/全量；训练/测试双损失曲线与测试准确率 | 浏览器内真实 TF.js 训练，无后端推理；与深度学习课程工具箱同一入口 |
| LLM Visualization | 3D 层块、维度染色、逐 token phase timeline | 第 5 课 3D 场景新增嵌入/多头注意力/残差+LN/FFN/残差+LN/下一词 6 个 3D 层块；6 步阶段时间线；与 2D 实验室步骤、query、因果掩码同步；字幕显示下一词预测 | 层块与注意力光束同场景叠加，保留原 3D 剧场风格与知识星图 |
| TensorSpace | 3D 张量体、特征图切片、层间过渡 | 保留 v0.13 的 3D CNN 卷积扫描 / 特征图场景，并新增 2D 特征图 → ReLU → 2×2 池化钻取 | 3D 剧场 + 2D 可涂画实验 + 手算表 |
| 3d-force-graph | 力导向布局、聚焦、相机控制 | `tutor-3d.js` 新增星盘 / 力导向布局切换（确定性弹簧-斥力模拟 220 轮）、知识点搜索并聚焦（相机对准节点）、重置视角回到原点；课程 / 学习分析 / 教师分析三处星图工具栏均接入 | 保留切面晶体模型、掌握三态、先修光脉、3D 星盘自动旋转；节点数少时默认为教学星盘布局 |
| pyKT | 知识追踪模型（DKT/AKT/simpleKT）、答题序列、掌握概率预测 | 新增 `knowledge-tracing.js`（纯函数）：BKT-Lite = 贝叶斯知识追踪（先验/学习/失误/猜测）+ 时间遗忘 + 难度微调；逐题证据链、预测掌握度、下一题正确率、置信度、复习到期日、推荐下一知识点；`/api/student/knowledge-tracing`、`/api/teacher/classes/:id/knowledge-tracing`；AI 页知识追踪卡片 | 直接接随堂测验 + 正式考试真实逐题记录，与记忆、掌握路径、错题本共用一个学员视图；无 Python 依赖与离线训练成本 |
| LearnHouse（AGPL，仅参考） | 块式课程、版本历史、课程内 AI 导师 | 新增教师「课程块编辑器」：`heading / paragraph / bullets / tip / code` 五类块、上下移动、删除、发布版本、版本历史与一键恢复；学员课时页正文后展示已发布补充块，代码块可复制 / 沙箱运行；`integration_course_block` + `integration_course_block_version` | 原创新实现，不复制 AGPL 代码；结合现有 AI 导师配置与 RAG |
| JupyterLite | 浏览器 notebook 单元、执行、保存输出 | 新增 `notebook-lab.js`：深度学习第 6 课多单元格 Notebook（新增/删除/上移/下移、单步运行、运行全部、执行计数、输出保存到 localStorage、重置样例）；走学习不通代码沙箱（Python 标准库/NumPy、JavaScript、C/C++） | 与课程页面同页嵌入；输出保存在本地，不依赖内核安装 |
| ClassQuiz | 实时答题房间、倒计时、计分、排行榜 | 新增课堂知识竞赛：教师从本班随堂测验抽单选/判断题发起，每题 10–60 秒倒计时；学员端自动出现当前题，答对得 100 + 最多 50 速度分；实时排行榜；教师结束竞赛后保留排行榜与历史 | 与班级成员、随堂测验题库、课堂互动分区打通；无 Socket 依赖（1.6s 轮询） |
| BigBlueButton | 白板、举手、投票、分组、学情面板、录制 | 新增课堂共享白板（Canvas 画笔、颜色/粗细、撤销/清空、自动保存、4.5s 同步）、举手队列（学员举手+问题说明，教师回应后清空）；保留原有投票、抢答、随机分组、讨论、直播课堂、学情分析与投屏 | 不替换现有 LiveKit + SRS；白板/举手/竞赛/投票/分组/讨论全部挂在班级「课堂互动」二级导航，可深链直达 |

## 2. 新增 / 修改代码

- 新增后端纯函数模块：`integration/server/src/knowledge-tracing.js`、`mastery-path.js`、`course-blocks.js`
- 新增前端模块：`integration/web/notebook-lab.js`、`classroom-extras.js`
- 扩展前端：`dl-attention.js`（多头/残差/FFN/采样）、`dl-viz.js`（Transformer 全链路 + CNN 钻取）、`dl-scenes.js`（3D Transformer 层块与阶段时间线）、`dl-toolbox.js`（MLP 螺旋/高斯/特征/L2/batch/测试集）、`tutor-3d.js`（力导向/搜索聚焦）、`app.js`（掌握路径/知识追踪卡片、自测提示、Notebook、课程块编辑与学员展示、课堂互动卡、星图控件、[课程块编辑]入口）、`app.css`（v0.23 全套样式 + 默认亮色覆盖 + 移动端适配）
- 服务端 `index.js`：新增 6 张表：`integration_course_block`、`integration_course_block_version`、`integration_whiteboard`、`integration_hand_raise`、`integration_competition`、`integration_competition_answer`，及配套查询/路由；新增接口：
  - `GET /api/student/knowledge-tracing`、`GET /api/student/mastery-path`、`GET /api/teacher/classes/:id/knowledge-tracing`
  - `GET/PUT /api/classes/:id/whiteboard`、`GET /api/classes/:id/hands`、`POST /api/student/classes/:id/hands`、`POST /api/student/classes/:id/hands/lower`、`POST /api/teacher/classes/:id/hands/:handId/handle`
  - `GET/PUT /api/teacher/course-blocks/:courseId/:lessonIdx`、`POST /api/teacher/course-blocks/:courseId/:lessonIdx/versions/:versionId/restore`、`GET /api/learn/course-blocks/:courseId/:lessonIdx`
  - `POST/GET /api/teacher/classes/:id/competitions`、`POST /api/teacher/competitions/:id/close`、`GET /api/student/classes/:id/competition`、`POST /api/student/classes/:id/competitions/:cid/answer`
- 学习记忆扩展：`composeLearnerMemory` 增加 `masteryPath`、`tracing` 与 `counts.dueReviews`；`buildLearnerMemoryPrompt` 增加掌握路径与知识追踪预测两行；`/api/assistant/memory` / `/api/assistant/tutor` 自动带上
- 版本：`0.23.0`（integration/server、ai-engine、ENGINE_VERSION、引擎测试）；SW `studyflow-v0.23.0-1`，67 条预缓存（新增 `/notebook-lab.js`、`/classroom-extras.js`）；无新 npm 依赖
- 参考仓库：13 个开源项目仍在仓库外 `/home/user/Doubao/chats/38461731475094274/_open-source-refs/`，未提交进 StudyFlow 公开仓；无 AGPL/GPL 代码复制

## 3. 验收

### 单元测试

- `integration/server` `npm test`：**18 / 18**（课程检索 7、学员记忆 3、课程误解反馈 2、知识追踪 4、课程块 2）
- `apps/ai-engine` `npm test`：**12 / 12**

### 生产真实域名 Playwright（无请求拦截）59 / 59 PASS

- **AI 记忆**：v0.22 记忆卡片兼容；掌握路径含先修阻断、证据类型、到期复习、模块综合（4 个可做）；知识追踪 BKT-Lite 展示预测掌握度与推荐队列。
- **自测提示**：深度课程第 2 课渐进提示 2 条；答错误解反馈兼容；答对后提示按钮禁用；最终选对记入掌握。
- **CNN 钻取**：流程条；点击输出像素 3×3 手算表（9 个单元）；ReLU 激活视图；2×2 最大池化对照。
- **Transformer 全链路**：6 步；默认预测「上」49.6%；温度 0.5 → 77.5%；top-k=1 过滤 4 个候选；2 个头；FFN 4→6→4；3D 阶段时间线 6 步与字幕同步。
- **Notebook**：3 个单元；运行单元 1 输出 `numpy 2.5.5 / x mean = 2.0`；执行计数 `In [1]`；新增 / 删除 / 重置样例。
- **MLP Playground**：双螺旋 / 双高斯可选；5 个特征开关；真实训练后测试损失 0.022 / 测试准确率 100%（双螺旋 + x₁² 特征）。
- **知识星图**：搜索框 + 力导向布局按钮；切换后按钮变为「星盘布局」；搜索「注意力」并聚焦，右侧详情切到「注意力与 Transformer」。
- **课程块编辑器**：5 类块；添加标题 / 段落 / 代码块，发布生成版本历史并显示版本说明；学员课时页显示「教师补充内容」第 N 版；代码块经沙箱运行输出 `dy/dx at x=3 = 8.0`；版本恢复 API 实测成功（恢复 v1 生成 v6）。
- **课堂白板 / 举手 / 竞赛**：教师白板绘制自动保存（3 条笔画）；学生端同步「已同步白板 · 3 条笔画」；学生举手 + 问题说明教师端实时可见且不误标「我」，教师回应后队列清空；教师发起竞赛 → 学生端出现倒计时与选项 → 选对得 144 分（速度分）→ 排行榜第 1 名 → 教师结束竞赛状态变「已结束」。
- **稳定性**：桌面学员端 / 教师端零 pageerror、零 console error；手机 390×844 的 AI 记忆、Transformer、Notebook、CNN 四个页面零横向溢出、零报错。
- 生产 API 冒烟：`/api/health` → `0.23.0 / schemaVersion 1`；`/sw.js` 缓存 `studyflow-v0.23.0-1`、67 条预缓存；`/notebook-lab.js` 200、`/classroom-extras.js` 200；登录后 `/api/assistant/memory`、`/api/student/knowledge-tracing`、`/api/student/mastery-path`、教师课程块接口均正常。
- 测试数据清理：验收产生的课程块 / 版本、随堂测验「v0.23 验收竞赛题」、竞赛与作答、白板笔画、举手记录、对应学情事件均已删除，生产数据保持干净。

### 交付截图（`docs/screenshots/v23/`，16 张 WebP）

`v23-ai-memory-desktop.webp`、`v23-transformer-desktop.webp`、`v23-transformer-mha.webp`、`v23-transformer-3d.webp`、`v23-cnn-drilldown.webp`、`v23-notebook-desktop.webp`、`v23-mlp-playground.webp`、`v23-star-map.webp`、`v23-course-editor.webp`、`v23-whiteboard-teacher.webp`、`v23-competition-teacher.webp`、`v23-competition-student.webp`、`v23-mobile-memory.webp`、`v23-mobile-transformer.webp`、`v23-mobile-notebook.webp`、`v23-mobile-cnn.webp`

### 部署记录

- 生产机 `root@103.116.247.174`：先 `docker tag` 备份 `studyflow-integration:v22-backup` / `studyflow-ai:v22-backup`；按容器目录结构打包 `web/*`、`server/src/*`、`server/package*.json`、`apps/ai-engine/src/server.js` 等，`docker cp` + `tar xzf` 覆盖，`node --check` 通过后 `docker commit` 更新 `studyflow-integration:0.2.0` / `studyflow-ai:0.2.0`，`docker compose --env-file .env --profile core --profile relay up -d --no-build --force-recreate integration ai-engine`。
- 部署后修复并二次发布：课程块版本查询 `updated_at` → `created_at`；竞赛作答路由 `const q` 遮蔽查询函数 → 改名 `quizQuestion`；课程块列表的举手 `mine` 在教师视角误标 → 仅学员视角传 `currentUserId`；Transformer 全链路被 `.dv-lab` 双列网格拆散 → 覆盖为 `display:block`；新组件默认亮色主题补丁与 3D 层标签缩短。
- 生产机 `/opt/studyflow/repo` 仓库目录同步代码与文档（无 git 元数据）。

## 4. 边界

- 知识追踪使用可解释 BKT-Lite（BKT + 遗忘），未引入 pyKT 的深度模型与 Python 服务：当前样本量小、需要零运维成本与可解释证据；后续样本充足后可离线用 pyKT 协议评估再替换模型，接口与 UI 无需改动。
- 课程块为教师补充块，不改内置课程原始数据；学生端生成为异步插入，不阻塞正文与 3D 剧场。
- 课堂白板笔画上限 500 条、坐标归一化保存；跨班共享不做；竞赛仅支持单选/判断类题目（多选题按单选题答案快照处理时会被过滤）。
- 3D Transformer 使用教学小模型（5 词 4 维 2 头），所有中间量在浏览器真实计算，不冒充 GPT-2 权重。
