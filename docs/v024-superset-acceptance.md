# v0.24.0 全量吸收验收：第二轮边界项、错误修复与上线记录

> 状态：**已做完并上线**（2026-12-30）。线上 `https://study.badhope.top`，版本 `0.24.0` / `schemaVersion 1`，SW `studyflow-v0.24.0-1`（69 条预缓存）。
> 计划与覆盖矩阵：`docs/v024-superset-plan.md`。基线：v0.23.0（`ddae1ebd`）。

## 1. 本版新增与修复一览

| 模块 | 落地内容 | 关键文件 / 接口 / 表 |
|---|---|---|
| Transformer 2D 实验 | 全句 5×5 注意力矩阵（因果遮罩、行高亮当前 query）；堆叠层数 1–3；自回归采样按钮，按当前温度 / top-k / top-p 采样后回填下一轮；清空采样 | `integration/web/dl-attention.js`（`attentionMatrix` / `transformerForward(..., layers)` / `sampleNextWord` / `autoregressiveSample`）、`integration/web/dl-viz.js` |
| Transformer 3D 联动 | 3D 阶段时间线可点击，跳到 2D 对应步骤 | `integration/web/dl-scenes.js`（`sf-transformer-jump`） |
| CNN 完整前向 | 新 `dl-cnn.js`：双 3×3 卷积 → ReLU → 2×2 最大池化 → 展平 18 → 全连接 4 类 → Softmax；第 4 课实时 4 类概率条 + 两张池化特征图；`box`/`clear` 实时重算 | `integration/web/dl-cnn.js`、`dl-viz.js` |
| MLP 训练场 | 隐藏层数 1 / 2 / 3；数据噪声 0 / 0.08 / 0.18 / 0.32；状态栏显示当前层数与噪声；真实 TF.js 训练步数推进 | `integration/web/dl-toolbox.js` |
| 知识追踪 | Logistic-KT 7 维特征；时间切分 70/30 评估协议（AUC / 准确率 / Brier）；样本不足也返回协议与原因；AI 记忆卡评估行 | `integration/server/src/knowledge-tracing.js`、`integration/web/app.js` |
| Notebook | Markdown 单元实时渲染（marked + DOMPurify）；标准 `.ipynb`（nbformat 4.5）导出与导入（保留 source / outputs / execution_count / 语言）；代码单元沙箱运行 | `integration/web/notebook-format.js`、`integration/web/notebook-lab.js` |
| 课程块 | 新增 `quiz` 块（题干 / 2–6 选项 / 正确答案 / 解析）；教师编辑器字段与版本历史；学员端点击作答、标记对错并显示解析；未知课程严格 400 | `integration/server/src/course-blocks.js`、`integration/server/src/index.js`、`integration/web/app.js` |
| 课堂竞赛 | 支持单选 / 多选 / 判断；多选集合完全一致才得分；选项位掩码存 `option_idx`；关闭后学员仍能看总分与榜单 | `integration/server/src/competition.js`、`index.js`、`classroom-extras.js` |
| 分组讨论室 | 基于最近随机分组开局；教师设标题 / 话题 / 时长；学员只进本组并发送组内消息；教师看所有组、逐组回复、结束保留；3–3.5s 轮询，倒计时本地走秒 | 新表 `integration_breakout`、`integration_breakout_message`；`GET /api/classes/:id/breakout`、`POST /api/teacher/classes/:id/breakouts`、`GET /api/teacher/classes/:id/breakouts`、`POST /api/classes/:id/breakout/:bid/messages`、`POST /api/teacher/breakouts/:id/close` |
| 星图 3D | 三处星图工具栏加「拖动节点」；射线拾取节点 → 相机平面移动（夹在 ±5.8 / ±3.2 / ±4.2）→ 光环 / 选中环 / 先修连线同步重建；退出恢复自动旋转与点选 | `integration/web/tutor-3d.js`（`toggleDrag` / `setDragMode` / `getDragMode` / `getNodePosition`）、`integration/web/app.js` |

## 2. 修掉的错误

1. `validateCourseLesson()` 原先调用 `getCourse()`，未知课程 id 会被默认课程兜底 → 改为 `courseOptions()` 严格匹配，未知课程返回 400「课程不存在」。
2. 学员竞赛接口只查进行中的竞赛 → 改为返回最近一场，关闭后仍保留总分与排行榜。
3. 多选答案存储：`integration_competition_answer.option_idx` 存位掩码（`1<<i`），回显解码；不新增列。
4. 分组讨论窄列下发送按钮竖排 → `.ce-bo-reply .dv-btn { white-space: nowrap; flex: 0 0 auto }`。
5. TinyCNN 在 CNN 双列舞台右列过窄导致池化图溢出 → 面板改上下堆叠，池化图两列自适应。
6. 知识追踪样本不足时评估无协议字段 → `evaluateTemporal` 任何分支都返回 `protocol` / `model`。
7. 课程块/课堂互动 CSS 同步补齐默认亮色主题覆盖与手机端 390px 断点；赛后与讨论页的按钮、输入框、标签不折行。

## 3. 验收结果

| 项 | 结果 |
|---|---|
| 后端单测 `cd integration/server && npm test` | **25 / 25**（原有 18 + 知识追踪评估 1 + Notebook 格式 1 + 竞赛多选 2 + Transformer/TinyCNN 2 + 课程块 quiz 1） |
| AI 引擎单测 `cd apps/ai-engine && npm test` | **12 / 12**（版本对齐 `0.24.0`） |
| 生产真实域名 Playwright `/tmp/sf-v24-test/test_v24.py` | **69 / 69 PASS**（0 fail；0 个 5xx 响应；桌面学员 / 教师 / 手机三端零 pageerror、零 console error） |
| 生产健康 | `GET /api/health` → `version 0.24.0`、`schemaVersion 1` |
| Service Worker | `studyflow-v0.24.0-1`，69 条预缓存（新增 `/dl-cnn.js`、`/notebook-format.js`） |
| 新脚本可访问 | `/dl-cnn.js` 200（3588 B）、`/notebook-format.js` 200（4416 B）、`/dl-attention.js` 200（15820 B）、`/classroom-extras.js` 200（37012 B） |
| 新表 | `integration_breakout`、`integration_breakout_message`（生产自动建表） |
| 版本文件 | `integration/server/package.json` / `package-lock.json`、`apps/ai-engine/package.json` / `package-lock.json` = `0.24.0`；`ENGINE_VERSION='0.24.0'`；`sw.js` 缓存 `studyflow-v0.24.0-1` |
| 无新依赖 | 无新增 npm 包；`dl-cnn.js`、`notebook-format.js`、`competition.js` 均为原生纯函数模块 |
| 验收测试数据 | 已清理：`integration_competition`（4、5）、`integration_competition_answer`、`integration_breakout`、`integration_breakout_message`、`integration_course_block` / `_version`（deep-learning 第 2 课）、测试 quiz / 分组、相关 `learn_event` 均 0 行 |

### Playwright 覆盖明细（69 项）

- **登录与版本（3）**：学员 / 教师真实登录、`/api/health` 0.24.0。
- **Transformer（8）**：1/2/3 层选择、矩阵 5 行 × 25 格、10 个因果遮罩、3 层堆叠提示、自回归采样生成序列、清空、3D 阶段条点击同步 2D 第 3 步。
- **CNN（5）**：4 类概率、完整层管线、方块图 → 方块 89.8%、概率和 100%、清空 → 空白。
- **MLP（2）**：3 层 + 噪声 0.18 状态、真实训练步数 ≥ 5。
- **知识追踪 / 掌握路径（4）**：API `v0.24.0`、评估协议、掌握路径 `v0.24.0`、AI 记忆卡评估行。
- **Notebook（9）**：添加 Markdown、实时 h2 / strong 渲染、沙箱 Python + NumPy 运行成功、导出 nbformat 4.5 / 4 单元、Markdown 保留、代码输出携带、导入恢复 4 单元与 Markdown 样式。
- **课程块（6）**：未知课程 400、编辑器发布 quiz 块、学员端展示小测、答错标记、提示正确答案 A、显示解析。
- **竞赛（7）**：创建含多选测验、发起竞赛、识别多选、勾选 3 项、提交得满分、排行榜、教师结束、学员回看总分。
- **分组讨论（10）**：创建分组快照、开局 2 组、话题展示、读取自己组、学员发消息、教师实时看到、教师逐组回复、学员收到回复、教师结束、学员端显示已结束。
- **星图拖动（4）**：进入拖动模式、节点可见、拖动后 3D 坐标位移 > 0.15、退出恢复文案。
- **手机 390×844（5）**：首页、Transformer 矩阵、TinyCNN、Notebook Markdown、分组讨论均零横向溢出。
- **错误收集（4）**：无 5xx、学员桌面 / 教师桌面 / 手机零 pageerror 与 console error。

## 4. 部署与回滚

- 备份镜像：`studyflow-integration:v23-backup`、`studyflow-ai:v23-backup`（升级前 `docker commit`）。
- 部署：容器内解包 `integration/web/*`、`integration/server/src/*`、`integration/server/package*.json`；`apps/ai-engine/src/server.js`、`package*.json`；`docker commit` 更新 `studyflow-integration:0.2.0` / `studyflow-ai:0.2.0`；`/opt/studyflow/repo/deploy` 下 `docker compose --env-file .env --profile core --profile relay up -d --no-build --force-recreate integration ai-engine`。
- 验收期热修同步：知识追踪评估协议与 `app.css` 均已复制进容器并重新 `docker commit`，最终以本次提交的文件为准；`/opt/studyflow/repo` 已同步全部 v0.24.0 文件。
- 回滚：将镜像 tag 切回 `v23-backup` 后 `up -d`；本次只新增 2 张表，旧版不会读取它们，无需删表。

## 5. 实拍截图（18 张）

`docs/screenshots/v24/`：

- `v24-transformer-matrix.webp`：Transformer 多头注意力 + 全句注意力矩阵 + 下一词采样
- `v24-transformer-gen.webp`：3 层堆叠 + 自回归采样序列
- `v24-transformer-3d.webp`：3D 层栈与可点击阶段时间线
- `v24-cnn-tiny.webp` / `v24-cnn-tiny-compact.webp`：TinyCNN 全流程 4 类概率与池化特征图
- `v24-mlp-layers.webp`：MLP 隐藏层数 1–3 / 数据噪声控件
- `v24-ai-memory.webp`：AI 记忆卡知识追踪 + 评估行
- `v24-notebook-md.webp`：Notebook Markdown 单元实时渲染
- `v24-course-editor-quiz.webp`：教师课程块 quiz 编辑器
- `v24-student-quiz-block.webp`：学员端随堂小测块答错反馈
- `v24-competition-multi.webp`：课堂竞赛多选勾选与提交
- `v24-breakout-teacher.webp`：教师分组讨论监控与逐组回复
- `v24-breakout-student.webp`：学员小组讨论与组内消息
- `v24-star-drag.webp`：3D 知识星图拖动节点模式
- `v24-mobile-transformer.webp` / `v24-mobile-cnn.webp` / `v24-mobile-notebook.webp` / `v24-mobile-breakout.webp`：手机 390×844 四页

## 6. 仍然保留的边界

- **知识追踪**：Logistic-KT 是 7 维特征的小样本逻辑回归 + 时间切分评估，不是 pyKT 的 DKT/AKT 深度序列模型；没有 GPU 训练与公开数据集评测，样本充足后可离线评估替换，接口不变。当前学员示例账号作答样本为 0，评估接口返回「至少需要 6 条作答记录」的原因和协议；单测用 30 条可预测序列验证 AUC > 0.6。
- **TinyCNN**：固定权重教学小网络（4 类图案），不是训练出的通用图像分类器；页面明确标注「教学用小网络」。
- **Transformer**：5 词 4 维 2 头、最多 3 层堆叠的教学小模型；自回归采样用于展示循环，不冒充真实大模型文本生成。
- **MLP**：最多 3 层隐藏层、固定宽度 4/8/16，规模按浏览器 TF.js 教学演示设计。
- **课程块**：仍是内置课程的教师补充块，不是完整自建整门课程 / 章节课时管理；版本历史按课程 + 课时保留最近 20 版。
- **竞赛**：倒计时模式；无主持人手动切题、房间码、离线游玩。
- **分组讨论**：文字组内消息 + 话题 + 倒计时；无语音 / 视频分组房间（直播仍走现有 LiveKit / SRS）。
- **Notebook**：单 Notebook 本地自动保存 + `.ipynb` 导入导出；无多 Notebook 云同步与内核进程常驻，代码走站内一次性沙箱。
- **星图拖拽**：节点位置只在当前页面会话内有效，刷新 / 切换布局会回到星盘或力导向布局；不持久化到账号。