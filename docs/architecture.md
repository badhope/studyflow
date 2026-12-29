# 架构与组合方案

## 1. 总体思路

用「1 个课程骨架 + 1 个考试引擎 + 若干能力组件」组合出对标学习通的核心闭环，自研只做开源补不上的薄层（班级学期、任务点、课堂互动、学情埋点、AI 编排）。v0.0.13 起平台正式命名为「学习不通」，AI 编排落地为学习助手引擎；v0.0.14 补齐教师效率与学情闭环：作业批量评分、作业 / 考试成绩汇总 CSV、站内学情提醒（并注入 AI 学情上下文）与正式考试从班级题库选题；v0.0.15 把 AI 引擎重构为轻量零依赖的 StudyFlow（`apps/ai-engine`），并清理旧科研助手的全部冗余能力；v0.0.16 把教师 AI 助手升级为「动作提案 + 二次确认后执行」，教师确认后才代发学情提醒、批量评分或生成班级题库小测草稿；v0.0.17 让 StudyFlow 引擎支持免费模型池，自动从中转站公开定价接口读取免费模型，某个模型额度用完 / 限流 / 超时 / 不可用时换下一个，并把实际回答模型透传并落库；v0.0.18 让正式考试支持多次作答取最高分与选项按次乱序，并重排手机端测验 / 考试 / 作业行，避免长标题被右侧按钮挤成竖条；v0.0.19 让正式考试可按题型配额与每题分值从班级题库随机抽题，并与手动题合并成卷；v0.0.20 补齐测验与错题复盘：教师端可按每位学员最高分答卷查看随堂测验逐题正确率、选项分布与答错学员，学员端新增跨随堂测验与正式考试的错题本（同题去重合并、最近来源、仍可重答的测验只提示待解锁）；v0.0.21 给错题本补上知识点归类、按状态 / 知识点筛选与「已掌握」标记（掌握后更晚再错自动回到待攻克），并把可选知识点贯穿题库、随堂测验、正式考试与教师逐题分析；v0.0.22 给错题本补上错题重练组卷、在线判分复盘、答对题一键掌握与错题本 / 重练卷 CSV 导出；v0.0.23 补齐错题手动移除、重练记录分页 / 删除，并新增学员与教师两侧的薄弱知识点趋势（按测评事件对比近期走势）；v0.0.24 为班级题库与正式考试补上填空 / 计算（本地自动判分）与编程题（教师人工阅卷），教师 AI 助手支持批量评语模板与自定义出题小测草稿，并完成 SurveyKing MySQL、生产 HTTPS 模板与加密备份脚本等生产化配置。v0.0.25 做跨模块审计与可靠性收口（SurveyKing MySQL 初始化幂等、共享题型校验、生产 nginx 80 端口子域跳转修正）；v0.0.26 把随堂测验扩展到填空 / 计算，手动出题、题库抽题与 AI 自定义出题同步支持；v0.0.27 给教师 AI 批量评语模板加上按分数条件分段，支持兜底段落与评语预览，按每位学员姓名渲染后写入。v0.0.28 给正式考试编程题加上本地代码沙箱自动评测：支持 Python 3 / JavaScript / C / C++，可配置测试用例与限时 / 内存上限，交卷按通过组数占比给分；未配置测试用例的编程题继续由教师人工阅卷。v0.0.29 把教师 AI 自定义出题扩展到编程题：按行解析语言 / 测试用例 / 限时 / 内存 / 参考答案，含编程题或明确要求正式考试时生成「创建正式考试草稿」提案，教师二次确认后写入正式考试草稿并绑定考试任务点，无编程题的自定义出题仍生成随堂测验草稿。v0.0.30 给班级题库题目增加难度标注（简单 / 中等 / 困难），并让正式考试随机抽题支持按知识点与难度筛选，抽题面板实时联动各题型匹配数量。v0.1.0 按新规范启用常规语义化版本，做全面检查与体验优化：合并重复 CSV 导出与前端常量，统一安全响应头与 500 错误提示，健康检查返回版本号，并收口阅读字号、触控目标与助手欢迎区密度。v0.1.1 把手写通用能力替换为成熟生态：AI 助手 Markdown 用 `marked` + `DOMPurify`（本地 vendor，原始 HTML 一律转义、DOMPurify 清洗、链接补 `noopener`），CSV 导出用 `csv-stringify`，安全响应头用 `helmet`（严格 CSP，封面 `onerror` 改为捕获阶段委托监听），Cookie 与 `Content-Disposition` 用 `cookie` / `content-disposition`。v0.2.0 完成核心栈生产部署与香港 TLS 中转上线：新增 gateway-http（relay profile + HTTP 网关模板，根域为工作台主入口）；修复官方 SurveyKing 镜像必须 mysql profile 且需 SK_DATABASE_INITIALIZED=true 才返回公钥的问题；真实域名 study.badhope.top + 泛解析子域经香港 443 TLS 反代到源站，核心容器全部上线并验收。v0.9.0 深度学习交互可视化实验室：7 节核心课各内嵌一个可操作实验（MLP 前向传播、损失与反向传播、优化器对比、CNN 卷积、注意力热力图、训练循环模拟器、混淆矩阵与阈值），纯原生 SVG / Canvas / HTML 无依赖，课程页提供实验入口条，切页 dispose 清理计时器；版本对齐 `0.9.0`。v0.8.0 真实 3D 知识星图与夜间天文台视觉：接入本地 Three.js/WebGL，课程中心 3D 神经网络星云主视觉、课程页 15 节点 / 18 连线真实 3D 知识星图（拖拽旋转、缩放、射线点击、悬停、自动旋转、节点详情联动课时与 AI 预填），学员 / 教师学习分析 3D 化，课时阅读器深色玻璃视觉，AI 生成星云贴图作背景资产，WebGL 不可用自动降级为可点击节点列表；版本对齐 `0.8.0`。v0.7.0 深度学习核心课与学习分析：内置课程新增 7 节深度学习核心课（15 个知识点、18 条关联），课程页与个人/班级学习分析共享交互式 SVG 知识图谱与三态掌握规则；新增学员个人学习分析 `#/analysis`、教师班级用户分析 `#/analysis`、`integration_builtin_progress` 云端进度表与 `GET/POST /api/learn/progress`、`GET /api/learn/profile`、`GET /api/teacher/classes/:id/learning-analysis` 接口；登录进度自动同步并在新设备合并恢复，教师端按学员进度与原有学情指标生成画像与薄弱点建议；版本对齐 `0.7.0`。v0.6.0 内置课程中心：新增 3 门 10 节原创图文短课与即时自测，公开 `#/learn` 路由、游客可学、账号级本地进度、完成续学与 AI 助教一键带入课程要点；PWA 预缓存课程数据，版本对齐 `0.6.0`。v0.5.0 补齐班级群聊与 PWA 离线壳：新增班级群聊表与师生共用接口、未读游标与首页提醒、群聊深链；资源中心扩展到 4 类 23 个正版入口并支持搜索与分类；新增 Service Worker 与 iOS 主屏幕 meta，版本对齐 `0.5.0`。v0.3.0 重做教师首页为课程中心：参考学习通 / 雨课堂公开界面结构，左侧固定导航 + 「我教的课」课程封面卡 + 新建班级 + 开课准备 1/3，8 宫格课堂工具全部映射真实功能并通过 `?tab=&focus=` 深链直达班级卡片；课堂纪事过滤登录流水；手机端为顶栏搜索 + 4×2 工具宫格 + 底部四项导航；保留原有班级页、AI 助手与其它页面；版本对齐 `0.3.0`。v0.1.4 做许可证合规清单收口：复核 8 项合规项、补 PlayEdu 修改备注、compose 默认通过 KK_PROHIBIT 禁用 kkFileView CAD 预览、预检脚本加断言并用 .env.example 校验全 profile compose 配置。v0.1.3 切到全新 schema 与彻底去兼容：删除全部自动迁移 / ALTER / 回填代码，新增 integration_schema_meta 版本守卫，旧库拒绝启动；删除旧 userId 阅卷、旧测验 submission 回退与旧路径入口；清理旧 xuexitong 命名，补生产 SESSION_SECRET 强校验、API JSON 错误契约与优雅退出。v0.1.2 继续深挖：会话令牌改 `jsonwebtoken` 标准 JWT，日期处理改 `dayjs` 统一北京时间，定位距离改 `geolib`，选项确定性洗牌改 `seedrandom`，hub / 引擎 / 前端三处 SSE 解析统一改 `eventsource-parser`（引擎唯一依赖），上传文件名改 `sanitize-filename`，新增 `compression` gzip 与登录接口 `express-rate-limit`。

```
                          ┌──────────────────────────────┐
                          │   网关 Nginx :8088 (子域名)    │
                          └──────────────┬───────────────┘
        ┌──────────────┬───────────────┼────────────────┬──────────────┐
        ▼              ▼               ▼                ▼              ▼
 ┌─────────────┐ ┌─────────────┐ ┌────────────┐  ┌────────────┐  ┌───────────┐
 │  PlayEdu    │ │ SurveyKing  │ │ kkFileView │  │ SRS/LiveKit│  │  RAGFlow  │
 │ 课程/章节/  │ │ 题库/组卷/  │ │ 文档预览   │  │ 直播/连麦  │  │ AI 知识库 │
 │ 视频/学员/  │ │ 考试/问卷/  │ │            │  │            │  │ (可选)    │
 │ 学习进度    │ │ 投票/刷题   │ │            │  │            │  │           │
 └──────┬──────┘ └──────┬──────┘ └────────────┘  └────────────┘  └─────┬─────┘
        │               │                                             │
        └───────────────┴──────────── 自研薄层 integration/ ───────────┘
        班级与学期 · 任务点 · 课堂互动(签到码/手势/定位/选人/分组/抢答/投屏) · 统一埋点 · 账号映射 · AI 编排
        │
   MySQL(playedu) · SurveyKing 存储 · 对象存储/文件 · RAGFlow 自带栈
```

AI 助手链路（v0.0.15 起由 StudyFlow 承接）：

```
浏览器 /#/assistant
   │ 会话 CRUD / 发问（SSE）
   ▼
integration :9705 ── 按当前账号实时聚合学情上下文（学生只看自己，教师只看自己班级）
   │  POST /api/chat/stream { message, history, platformContext }
   ▼
apps/ai-engine :3001（StudyFlow 学习引擎，Node 22 + Express 5 + eventsource-parser）
   │  AI_MOCK=1 → 本地演示网关；AI_MOCK=0 → OpenAI 兼容模型（单模型，或 AI_FREE_POOL=1 自动选择免费模型并在失败时轮换）
   ▼
SSE delta 原样回传浏览器，同时把助手回答写入 MySQL integration_ai_message

教师版额外分支（v0.0.16）：
教师消息 ──▶ integration 确定性解析动作意图（提醒 / 批量评分 / 小测草稿 / 正式考试草稿）
              ├─ 命中 → 生成 integration_ai_action(pending) 与方案明细 → meta.action 随 SSE 下发卡片
              ├─ 未命中 → 正常问答，不产生动作
              └─ 教师点「确认执行」→ /api/assistant/actions/:id/confirm（原子流转）→ 真正写库并回写结果
```

学情提醒闭环（v0.0.14）：教师班级页按学情预警名单发送提醒 → `integration_reminder`（第 27 张集成表，学员已读状态 + 教师最近提醒）→ 学员首页「老师提醒」卡单条 / 全部已读 → 未读提醒随学生实时学情上下文注入助手（`## 老师提醒（未读）`，最多 5 条）。作业批量评分与成绩汇总导出、正式考试题库选题均由 `integration` 直接完成，不新增上游依赖。

v0.0.15 引擎重构：`apps/ai-engine` 只保留健康检查、普通回答与 SSE 流式回答三条链路，去掉 SQLite、NestJS、科研 Agent、沙箱与桌面 / Web 工作台；演示模式回答与真实模型调用都由同一套输入规整（消息 ≤4000 字、上下文 ≤8000 字、历史 ≤20 条）驱动。

教师动作提案闭环（v0.0.16；v0.0.29 增加 `create_exam_draft`）：平台层按教师指令确定性解析 `remind_students / grade_homework_batch / create_quiz_draft / create_exam_draft` 四类动作并生成 `integration_ai_action`（第 28 张集成表，`pending` 方案，24 小时有效）；模型只收到「可执行动作提案（待教师确认）」上下文并负责解释方案，绝不直接写库。教师确认时按 `pending → executing → executed` 原子流转：提醒按学员写 `integration_reminder`（带 `viaAssistant / actionId`），批量评分只改待批改（或教师显式全部提交）的作业提交并联动任务点，小测草稿先建 `closed` 未开放测验、教师「重新开放」时才补「测验及格」任务点；v0.0.29 自定义出题含编程题（或明确要求正式考试）时生成正式考试草稿（`integration_exam` 草稿，客观题同步 SurveyKing，绑定「考试及格」任务点，写 `exam_create` 事件），仍须教师确认后才写库且不自动发布；取消、过期与重复确认均不写库。动作按 `(user_role, user_id)` 隔离，公开卡片不暴露内部 `payload_json`；删除会话级联删除动作记录。

## 2. 学习通能力 → 组合模块映射

| 学习通能力 | 现在由谁承接 | 状态 |
|---|---|---|
| 课程、章节、视频、资料、学习进度 | PlayEdu | 现成可用 |
| 题库、组卷、考试、自动/人工评分、成绩单、证书 | SurveyKing | 现成可用；**v0.0.6 已由工作台打通**班级 ↔ 考试：建卷 / 发布 / 自动判分 / 成绩回流 / 考试任务点；**v0.0.7 增强**：简答题人工阅卷、混合卷（客观题交引擎判分 + 简答题本地待批改）、切屏计数、CSV 导出；v0.0.24 / v0.0.26 / v0.0.28 起填空 / 计算 / 带测试用例编程题已由本地自动判分，未配置用例的编程题人工阅卷；v0.0.30 起正式考试随机抽题支持按知识点 / 难度筛选 |
| 随堂测验逐题分析与学员错题本（v0.0.20） | 自研薄层（复用现有答卷实时计算） | 已实现：教师端 `GET /api/teacher/quizzes/:id/analysis` 按每位学员最高分答卷统计逐题正确率、正确 / 错误人数、选项人数与占比、答错学员姓名，并对照标准答案与解析；学员端 `GET /api/student/wrong-book` 跨随堂测验与正式考试汇总单选 / 多选 / 判断错题，同题按题型 + 题干 + 选项 + 标准答案去重合并 `occurrences / sources / latestSource`；仍可重答的测验只计 `lockedWrongCount / lockedQuizCount / lockedQuizzes` 不泄题；无新增表 / 迁移 / 环境变量 |
| 错题本知识点归类与已掌握标记（v0.0.21） | 自研薄层（新增 `integration_wrong_mastery`） | 已实现：题库 / 随堂测验 / 正式考试题目支持选填 `knowledgePoint`（≤40 字，旧快照按题型 + 题干 + 选项回查题库，查不到归「未分类」）；错题本新增 `summary.pending / mastered / knowledgePoints` 与 `items[].id / knowledgePoint / mastered / masteredAt`；`PATCH /api/student/wrong-book/:id/mastery` 标记 / 取消已掌握，掌握后更晚再错自动回到待攻克；教师逐题分析返回 `knowledgePoint`；前端筛选胶囊与已掌握卡片适配 390px |
| 错题重练组卷与导出（v0.0.22） | 自研薄层（新增 `integration_wrong_practice`） | 已实现：`POST /api/student/wrong-book/practice` 按待攻克 / 全部错题、知识点、题量（1–30，缺省 / 全部最多 30 道）随机组卷，题目与单选 / 多选选项洗牌并重映射答案，交卷前不下发答案 / 解析 / 上次作答；`GET .../practice/:id`、`POST .../practice/:id/submit`、`GET /api/student/wrong-book/practices` 支持答题、即时判分、逐题复盘与最近 20 套记录；答对题可复用 `PATCH .../:id/mastery` 一键标为已掌握；错题本 `export.csv` 支持按学习状态 / 知识点筛选导出，重练卷 `export.csv` 未交卷导出空白卷、交卷后导出带答案与解析复盘；前端新增重练与导出卡、组卷弹窗、最近重练与独立作答页 `#/student/wrong-practice/<id>`，桌面与 390px 手机端零横向溢出 |
| 错题本闭环与薄弱知识点趋势（v0.0.23） | 自研薄层（新增 `integration_wrong_removal`） | 已实现：`DELETE /api/student/wrong-book/:id` 手动移出错题（`removed_at` 不早于最近出错时间时隐藏，之后再次做错自动恢复；`summary.removed` 统计移除数）；重练记录 `GET /api/student/wrong-book/practices?page=&pageSize=` 分页（1–20，超页回末页）与 `DELETE /api/student/wrong-book/practice/:id` 仅本人删除；`GET /api/student/wrong-book/weak-kps` 与 `GET /api/teacher/classes/:id/weak-kps` 按最高分测评事件汇总知识点答对率，近 5 次对比之前 5 次给出 `up / down / flat / new` 趋势，学员端优先待攻克、教师端带出错学员，不返回题干 / 选项 / 答案；错题本新增「知识点掌握进度」卡与移除入口、重练卡分页 / 删除，教师「学员与学情」新增「薄弱知识点」卡，手机 390px 零横向溢出 |
| 新题型与教师 AI 动作扩展（v0.0.24） | 自研薄层（复用题库 / 考试答题结构） | 已实现：题库与正式考试支持 `fill / calc / code`（题库 `answer` JSON 存可接受答案数组 / `{value,tolerance}` / 参考答案）；填空与计算本地自动判分（填空忽略大小写与空格、计算按容差），编程与简答由教师人工阅卷；SurveyKing 只承接单选 / 多选 / 判断；`mapExam` 新增 `fillCount / calcCount / codeCount / manualCount`；薄弱知识点趋势纳入已批改新题型，错题本仍只收选择题；AI 助手评语模板（`{name}/{score}/{title}`）逐人写入，自定义出题按行解析为小测草稿提案（未确认不写库）；生产化：SurveyKing 改 MySQL、`gateway-tls` HTTPS 模板、AES-256 加密备份脚本与部署静态预检 |
| 随堂测验填空 / 计算（v0.0.26） | 自研薄层（复用考试新题型判分 helper） | 已实现：随堂测验 `QUIZ_TYPES` 扩展为 `single / multiple / judge / fill / calc`，手动出题与班级题库抽题均支持；填空忽略大小写与多余空格、计算按数值容差（默认 0.01）本地判分；提交保留学员原始大小写，复盘 / 逐题分析下发 `acceptedAnswers / tolerance`，文字题展示正确答案与答错名单；`questionTypeCounts` 同步统计；AI 自定义出题按行解析填空（`|` 分隔答案）与计算（`误差：`）；错题本通过 `WRONGBOOK_TYPES` 继续只收选择题；无新增表 / 迁移 / 环境变量 |
| 条件分段评语模板（v0.0.27） | 自研薄层（复用批量评分与教师动作提案） | 已实现：评语模板支持 `[分数>=90]` / `[60<=分数<90]` / `[分数=100]` / `[及格]` / `[不及格]` 与 `[其他]` 兜底，支持 `且 / 或`、全角 `≥ ≤` 与 `【…】`；条件从上到下首次命中，共同文字位于首个条件段之前；`renderCommentTemplateDetailed` 返回命中标签与渲染结果，提案 `details` 展示模板语法说明与按本轮分数生成的「评语预览」，确认后逐人按 `{name}/{score}/{title}` 渲染写入，未命中且无兜底 / 非法条件 / 重复兜底 / 超 1200 字给中文提示且不写库；仅解析「评语模板」前的指令决定作业 / 分数 / 批改范围；无新增表 / 迁移 / 环境变量 |
| 编程题代码沙箱自动评测（v0.0.28） | 自研薄层（`integration/server/src/code-sandbox.js` + 考试判分） | 已实现：正式考试编程题支持 Python 3 / JavaScript（Node 22）/ C（GCC）/ C++（G++）；每题最多 6 组测试用例（输入 + 期望输出），可设每组限时 200–5000 ms、内存 32–512 MB；带测试用例的编程题交卷即运行沙箱，逐组比对标准输出并按通过组数占比计分，`integration_exam_submission` 幂等新增 `code_results_json` 存逐题结果（无新增表 / 环境变量）；无测试用例的编程题与旧快照仍人工阅卷；学员题面不下发测试用例与参考答案；沙箱：独立临时目录、受限 env、逐组超时杀进程组、64KB 输出上限、编译 10 秒超时、可用时 `prlimit` 限制资源；镜像补 `python3 g++ util-linux util-linux-misc`；进程级隔离，生产强隔离仍建议独立容器 |
| AI 自定义出题扩展到编程题（v0.0.29） | 自研薄层（复用考试题型校验与教师动作提案） | 已实现：教师自定义出题按行支持编程题，语言映射 Python / JavaScript / C / C++；测试用例最多 6 组（`输入 => 输出` / `输入：…，输出：…`，`\n` / `\t` 转义，输入可为空），限时 200–5000 ms、内存 32–512 MB、参考答案可为空；非法语言 / 用例格式 / 缺期望输出 / 越界 / 超 6 组给中文原因且不生成动作；含编程题或明确正式考试时生成 `create_exam_draft` 正式考试草稿提案（均分 100、标题 / 及格线 / 次数 / 选项乱序 / 绑定任务点规则解析），无编程题仍生成 `create_quiz_draft` 随堂测验草稿；确认后才创建草稿、任务点与事件；无新增表 / 迁移 / 环境变量 |
| 全面检查与体验收口（v0.1.0） | 自研薄层（后端 / 前端 / 引擎 / 样式） | 已实现：5 处 CSV 导出合并为 `sendCsvDownload`（BOM / CRLF / 私有缓存 / 中文文件名回退）；`/api/health` 返回 `version`，隐藏 `X-Powered-By` 并统一安全响应头，500 不泄露内部异常；前端合并 `LETTERS / TYPE_LABEL` 常量并删除死函数；字号 ≥12.5px、主要按钮触控目标放大、助手欢迎区说明可折叠且四卡完整可见；版本对齐 `0.1.0` |
| 外部生态替换（v0.1.1） | 自研薄层（后端 / 前端 / 引擎版本对齐） | 已实现：AI 助手 Markdown 改用 `marked + DOMPurify` 本地 vendor；5 条 CSV 导出改用 `csv-stringify`；安全响应头改用 `helmet`（严格 CSP）；Cookie / `Content-Disposition` 改用 `cookie` / `content-disposition`；封面加载失败改为捕获阶段监听；版本对齐 `0.1.1`；详见 `docs/v011-ecosystem-replace.md` |
| 深度生态替换（v0.1.2） | 自研薄层 + 引擎 + 前端 | 已实现：JWT 标准会话、dayjs 北京时间处理、geolib 定位距离、seedrandom 确定性洗牌、eventsource-parser 三端统一 SSE 解析（前端 ES Module）、sanitize-filename 上传文件名清洗、compression gzip（SSE 不压缩）、登录接口限流 20 次 / 15 分钟；版本对齐 `0.1.2`；详见 `docs/v012-deep-ecosystem.md` |
| 全新 schema 与去兼容（v0.1.3） | 自研薄层 | 已实现：最终 DDL 合并全部历史列，删除所有迁移 / 回填代码；`integration_schema_meta` 版本 1 守卫（旧库 exit 1）；删除旧 API / 旧路径 / 双字段兼容；统一 `studyflow` 命名；生产密钥强校验、API JSON 404 / 400 / 413、SIGTERM 优雅退出、health.schemaVersion；详见 `docs/v013-fresh-schema.md` |
| 许可证合规收口（v0.1.4） | 部署 / 文档 / 上游备注 | 已实现：licenses 8 项清单全部核验勾选；PlayEdu 4 处构建改动补 MODIFIED 备注；kkFileView 默认 KK_PROHIBIT 禁用 12 类 CAD 扩展名（规避 aspose-cad 商用授权）；部署预检补 CAD / .env 断言并用 .env.example 跑 compose config；详见 `docs/v014-license-compliance.md` |
| 生产部署与中转网关（v0.2.0） | 部署 / 网关 / 生产修复 | 已实现：`gateway-http`（relay profile）根域主入口源站网关；官方 SurveyKing 镜像 `PROFILE=mysql` + `SK_DATABASE_INITIALIZED=true` 修复；核心栈（mysql/RustFS/PlayEdu/ai-engine/integration/SurveyKing/gateway-http）在 4C/4G/75G 主机上线；香港 443 TLS 中转 `study.badhope.top` + `*.study`；真实登录/AI/浏览器/子域验收通过；详见 `docs/v020-production-deploy.md` |
| 全仓开源生态深挖（v0.18.0） | 自研薄层 + 引擎 + 前端（换成熟生态） | 已实现：hub 升级 Express 5.3.0 并删除 126 处手写 `asyncH`；multer 启用 `defParamCharset: utf8` 删除 `decodeUploadName`；`mime-types` 替手写 MIME 映射；`nanoid` customAlphabet 替手写随机码；AI 引擎 `node:http` 路由 / `readJsonBody` 改用 Express 5；Three.js 官方 `OrbitControls` 替 `tutor-3d.js` / `dl-scenes.js` 手写拖拽缩放惯性；vendor `seedrandom` 替 5 处手写 PRNG；vendor `escape-html` 替重复转义；删除 868 行零引用 `star-map.js`，保留 280 行 `hero-orb.js`；修复软件渲染下 `dt` 为负；版本对齐 `0.18.0`；详见 `docs/v018-ecosystem-audit.md` |
| 前端能力生态升级（v0.19.0） | 前端（换成熟生态） | 已实现：TensorFlow.js 4.22.0 替换 `dl-toolbox.js` 手写 MLP 前向 / 反向 / 优化器（保留 CSP `script-src 'self'`，对 vendor 两处动态 `Function` 打兼容补丁）；CodeMirror 6 替换编程题作答与教师参考答案 textarea；highlight.js 高亮课程 / AI / 复盘代码；ECharts 6.1.0 新增学员章节雷达与状态环形图、教师章节掌握率与学员进度对比图；新增 `charts.js`；版本对齐 `0.19.0`；详见 `docs/v019-frontend-ecosystem.md` |
| 深度学习课程深造（v0.20.0） | 前端 + 沙箱 + 3D 后处理 | 已实现：KaTeX 0.19.4 排版课程 / AI 数学公式（支持 `$…$` / `$$…$$` / `\(…\)` / `\[…\]`，先保护再 marked）；深度学习核心课 15 处公式升级；新增 `POST /api/learn/run-code` 与 `runCodePractice`，课程代码块弹窗内 CodeMirror 编辑 + 标准输入 + 实时结果（生产容器安装 NumPy 2.5.5 并修 OpenBLAS 线程导入卡死，20 次/分钟限频）；Three.js r160 官方 EffectComposer + UnrealBloomPass + OutputPass 接入主页雕塑 / 星盘 / 3D 剧场，桌面 Bloom、手机 0 addon，修补透明画布 alpha；版本对齐 `0.20.0`；详见 `docs/v020-study-deepening.md` |
| AI 导师课程知识库检索（v0.21.0） | 服务端 + AI 上下文 + 前端引用 | 已实现：引入 MiniSearch 7.3.0 把 `builtin-courses.js` 4 门课切成 118 个片段建全文索引（中文二元分词 / 英文与代码标识符子词 / 停用词过滤 / 字段加权），学员每次提问检索 1~3 段原文注入 AI 导师上下文（含追问沿用上一轮问题与聚焦课时兜底）；SSE `meta.references` 实时下发并随助手消息落库，回答下方展示可点击的「参考课程原文」卡片，点击 `#/learn/<课程>/<课时>?sec=<锚点>` 定位并高亮对应小节；AI 上下文上限提至 15500 字；版本对齐 `0.21.0`；详见 `docs/v021-course-rag.md` |
| 深度学习交互可视化实验室（v0.9.0） | 自研前端（原生 SVG / Canvas / HTML） | 已实现：`dl-viz.js` 提供 7 个可交互教学实验并导出 `DL_LABS`——MLP 前向传播、交叉熵与单步反向传播、SGD/Momentum/Adam 损失山谷对比、CNN 7×7 涂画卷积 / 步幅 / 补零 / 扫描、注意力弧线 / 权重条 / 因果掩码、训练循环（lr / batch / epoch / 损失曲线 / 四步）、混淆矩阵阈值 / Precision / Recall / F1；阅读器标题下自动挂载，课程页提供 7 个实验入口条与交互实验标签；`disposeDeepViz()` 切页释放计时器与监听；手机端 CNN 上下排布；无新增依赖 / 表 / 环境变量；详见 `docs/v090-dl-visual-labs.md` |
| 真实 3D 知识星图 · 夜间天文台（v0.8.0） | 自研薄层（Three.js 本地 vendor + AI 生成背景贴图） | 已实现：`star-map.js` 用 Three.js/WebGL 渲染 15 个 3D 发光节点、18 条曲线先修连线与脉冲、轨道环、星尘与选中环；支持拖动旋转、滚轮 / 双指缩放、Raycaster 点击节点、悬停 tooltip、自动旋转 / 重置视角；绑定真实内置课进度 / 自测三态与教师班级掌握人数，点击联动知识点详情、进入课时与 AI 预填；`#/learn` 课程中心改为 3D 神经网络星云主视觉 + 玻璃课程列表 + AI 助教面板；`#/analysis` 学员 / 教师分析 3D 化并采用深墨绿夜间天文台主题，课时阅读器同步深色玻璃读本；WebGL 不可用回退为可点击节点列表；切页 `dispose` 释放 WebGL 上下文；本地 vendor `three.module.min.js`（MIT）与 `assets/nebula-bg.webp` 星云贴图，无新增后端接口 / 表；详见 `docs/v080-3d-star-map-observatory.md` |
| 深度学习核心课 · 知识图谱 · 用户分析（v0.7.0） | 自研薄层 + 自动建表 | 已实现：`builtin-courses.js` 增加 7 节「深度学习核心课」、15 个知识点节点与 18 条先修/关联边；`app.js` 实现共用 SVG 图谱渲染（三态掌握：学完课时 + 自测全对为已掌握；访问 / 部分答对为学习中；点节点直达课时）；`#/analysis` 提供学员个人学习分析与教师班级用户分析（统计卡、图谱掌握着色、薄弱知识点、学员画像与学习建议、AI 预填）；新增 `integration_builtin_progress` 自动建表（PK user_id+course_id，schemaVersion 仍 1）与 `GET/POST /api/learn/progress`、`GET /api/learn/profile`、`GET /api/teacher/classes/:id/learning-analysis`；访客本地保存，登录用户本地即时保存并异步同步云端，进入课程页时合并恢复；PWA 缓存 `studyflow-v0.7.0-2`；详见 `docs/v070-deep-learning-graph-analysis.md` |
| 内置课程中心（v0.6.0） | 自研薄层（前端静态课程数据 + 学习进度） | 已实现：`builtin-courses.js` 携带 3 门 10 节原创图文短课（Python 入门 / AI 学习法 / 数据分析）与每节 2 道即时自测；公开路由 `#/learn` 及课程 / 课时深链，游客免登录、登录用户按账号用 localStorage 保存进度；代码复制、完成标记、续学、AI 预填写入助手；PWA 预缓存课程模块；无新增表 / 依赖 / 环境变量；详见 `docs/v060-builtin-courses.md` |
| 班级群聊与 PWA 离线壳（v0.5.0） | 自研薄层（前端 + 后端 + PWA） | 已实现：`integration_chat_message` / `integration_chat_read` 两张自动建表；师生共用 `GET/POST /api/classes/:id/chat` 与 `read`，按班级归属 / 成员身份鉴权；教师 / 学员班级页「班级群聊」卡片、3 秒轮询、自动已读游标与首页未读提醒；`?tab=interact&focus=chat` 深链；资源中心 4 类 23 个官方入口 + 分类 / 搜索；`/sw.js` 静态离线壳、iOS 主屏幕 meta 与 manifest 快捷方式；无新增依赖 / 环境变量；详见 `docs/v050-chat-pwa-resources.md` |
| 教师首页课程中心改版（v0.3.0） | 自研薄层（前端 + overview 过滤） | 已实现：教师首页改为学习通式左侧导航 + 课程封面卡 + 新建班级 + 开课准备进度 + 8 宫格课堂工具 + 课堂纪事 + AI 面板；`#/teacher/class/:id?tab=&focus=` 深链直达对应页签与卡片；搜索筛选、班级码复制、页内新建班级、AI 提问预填、课堂纪事过滤 login 流水；手机端顶栏搜索 / 底部四项导航 / 账号抽屉；无新增表 / 依赖 / 环境变量；详见 `docs/v030-teacher-home-redesign.md` |
| 正式考试班级题库随机抽题（v0.0.19；v0.0.30 加知识点 / 难度筛选） | 自研薄层（SurveyKing 判客观题） | 已实现：新建考试可按单选 / 多选 / 判断分别设置抽题数量（0–50）与每题分值（1–100），后端用 `crypto.randomInt` + Fisher–Yates 从班级题库无重复抽题并保存试卷快照，与手动题合并（合计上限 50 题）；v0.0.30 起 `drawRules[]` 支持可选 `knowledgePoint` / `difficulty` 筛选，抽题面板实时更新匹配数量并支持筛选提示，抽中快照保留 `difficulty`；记录 `bank_draw_count`，教师考试列表与阅卷弹窗展示「题库抽题 N 道」，学员端不暴露内部标记；题库不足 / 分值越界 / 合计超限 / 筛选候选不足均为 400 中文提示 |
| 题库难度与抽题筛选（v0.0.30） | 自研薄层（复用题库 / 抽题 / 试卷快照） | 已实现：`integration_question.difficulty`（easy / medium / hard，旧题默认 medium，幂等迁移）；题库编辑器 / 列表、考试手动题与教师试卷展示难度标签；正式考试随机抽题可按知识点 + 难度筛选，无匹配题型自动禁用，空白手动题块自动忽略；无新增表 / 环境变量 |
| 正式考试多次作答与选项乱序（v0.0.18） | 自研薄层（SurveyKing 判客观题） | 已实现：建卷可设最多作答次数（0–99，0 = 不限）与选项乱序；学员在剩余次数内再考、查看每次作答记录与最高分；教师阅卷弹窗按学员分组逐次批改（`attemptId`）并可重置全部作答；统计 / CSV / 任务点 / 学情分析 / AI 上下文按最高已批改成绩口径（有已批改取最高分、同分取较新；全部待批改展示最近一次并提示待批改次数）；单选 / 多选按「考试 + 学员 + 次数 + 题号」确定性乱序，判断题固定顺序 |
| 问卷、投票、刷题 | SurveyKing | 现成可用（考试 / 问卷；课堂轻量投票由 v0.0.5 自研薄层提供） |
| 文档在线预览（doc/xls/ppt/pdf/ofd…） | kkFileView | 现成可用 |
| 直播推流 / 录播 / 连麦 | SRS + LiveKit | 现成可搭 |
| AI 助教知识库 / 文档问答 | RAGFlow | 现成可搭（课程资料 RAG 检索增强待接入） |
| 学习 AI 助手 / 学情问答 / 讲题 | 自研薄层 + StudyFlow 学习引擎（`apps/ai-engine`） | **已实现（v0.0.13；v0.0.15 引擎重构；v0.0.16 教师动作提案；v0.0.17 免费模型池）**：AI 学习助手会话管理、SSE 流式回答、学生 / 教师双视角实时学情上下文、演示模式与真实模型切换、免费模型池筛选与失败自动轮换（实际模型透传并落库）；正式考试中不替考、不直接给答案；教师端已支持四类需二次确认的写操作——代发学情提醒、作业批量评分、班级题库 / 自定义题目小测草稿（v0.0.24 / v0.0.26）、含编程题的正式考试草稿（v0.0.29）（均由平台解析、模型只解释方案，教师确认后才写库） |
| 后台权限 / 多租户 / 代码生成 | ruoyi-vue-pro | 可选脚手架 |
| 班级与学期 | 自研薄层 integration | 已实现（v0.0.3：建班 / 班级码 / 成员 / 课程绑定） |
| 任务点完成规则 | 自研薄层（读 PlayEdu 学习记录 + 测验 / 作业 / 考试成绩） | 已实现（v0.0.3：视频课时看完 / 整门课完成；v0.0.4：随堂测验及格；v0.0.5：作业批改达到及格线；v0.0.6：正式考试达到及格线；v0.0.18：正式考试存在任一已及格作答即完成） |
| 签到（扫码/数字/手势/定位）、选人、分组、抢答、投屏 | 自研薄层 | 已实现（v0.0.3 数字签到 + 随机选人；v0.0.4 二维码扫码签到 + 随堂测验；v0.0.8 课堂抢答与事务原子排名 + 免登录投屏只读端；v0.0.9 手势签到、定位签到（Haversine 半径校验）、随机分组（组间人数差 ≤1）与投屏端手势 / 定位卡片；v0.0.10 随堂测验 2.0：班级题库、多题型、随机抽题、选项乱序、多次作答取最高与解析回顾） |
| 作业 / 投票 / 讨论 | 自研薄层（集成 SurveyKing 考试引擎前的轻量自研实现） | 已实现（v0.0.5：作业发布 / 提交 / 批改 / 任务点；单选实名投票与实时结果；师生主题讨论与回复；v0.0.8：匿名投票、讨论点赞 / 置顶 / 精华；v0.0.11：作业参考附件、学员文字 + 附件提交、重交保留 / 替换、教师批改下载与跨班下载鉴权；v0.0.12：工作台舒展阅读、班级三栏工作区、测验提交栏与表单减负） |
| 统一学情事件表 / 预警 / 成绩合成 | 自研薄层 | 已实现站内闭环（v0.0.3：learn_event 与双端动态流；v0.0.4：综合成绩 40/30/30 与三级学情预警；v0.0.14：学情提醒站内通知（单人 / 全部预警、按预警原因自动生成、学员已读）、作业成绩汇总 CSV、跨考试成绩汇总 CSV；外部推送（短信 / 微信）与综合成绩单导出待开发） |
| 统一账号 / 单点登录 | 自研薄层 | 部分实现（v0.0.3：统一登录入口、复用 PlayEdu 账号与角色分流；v0.0.6：工作台内考试全程免 SurveyKing 账号——集成服务用管理员账号调引擎接口；SurveyKing 原生站点逐用户免密 SSO 待做） |
| 通知公告 / 课程群聊 | 自研或接入微信服务号 | 待开发 |

## 3. 端口规划

| 服务 | 宿主机端口 | 容器端口 | 说明 |
|---|---|---|---|
| PlayEdu API | 9700 | 9898 | 后端接口 |
| PlayEdu PC | 9800 | 9800 | 学员 PC 端（内置 Nginx，`/api/` 反代到 9898） |
| PlayEdu H5 | 9801 | 9801 | 学员手机端 |
| PlayEdu Admin | 9900 | 9900 | 管理后台，默认 `admin@playedu.xyz / playedu` |
| SurveyKing | 1991 | 1991 | 默认 `admin / 123456`，首次登录强制改强密码 |
| kkFileView | 8012 | 8012 | 文档预览 REST |
| SRS | 1935 / 1985 / 8080 / 8000udp / 10080udp | 同左 | RTMP / API / HLS-HTTP-FLV / WebRTC |
| LiveKit | 7880 / 7881 / 7882udp | 同左 | 信令 / WebRTC TCP / WebRTC UDP |
| StudyFlow 学习引擎 | 默认不暴露宿主端口（本地直跑仅 `127.0.0.1:3001`） | 3001 | v0.0.15 轻量学习助手引擎（`apps/ai-engine`；v0.18.0 起 Express 5 路由 + `eventsource-parser` 两个直接依赖）；仅由 integration 通过 `AI_ENGINE_URL` 内网调用，浏览器不直连 |
| 网关 Nginx | 8088 | 80 | 子域名路由，见 `deploy/nginx/nginx.conf` |
| RAGFlow（单独 compose） | 9080 / 9380 / 9381 | 80 / 9380 / 9381 | 需改 `apps/ragflow/docker/.env` 避开 80 与 9380 冲突 |
| ruoyi-vue-pro（单独 compose） | 48080 + 前端端口 | — | 其官方 compose 用 48080，前端 Nginx 默认 80，注意与 RAGFlow 冲突 |

## 4. 集成路线（由浅入深）

### Phase 0 · 各自可跑（本次已完成）
- 七个上游代码克隆到 `apps/`
- 统一 `deploy/docker-compose.yml`（core / live / gateway 三个 profile）
- 统一网关 + 服务导航页 + 许可证台账 + 运行手册

### Phase 1 · 统一账号（v0.0.3 已落地登录入口与角色分流）
- 主账号用 PlayEdu 的 `user` 表；自研 `integration` 服务维护映射表 `integration_user_link`。
- 登录态：PlayEdu 用 sa-token JWT；SurveyKing 用 `sk.security.jwt`。集成服务用两套密钥双边签发，或做 OAuth2 授权码代理登录。
- 入口统一走网关子域名，登录后写共享 Cookie（同父域 `.study.localhost`）。

### Phase 2 · 课程 ↔ 考试绑定（v0.0.6 已落地；v0.0.7 增强简答阅卷与成绩导出；v0.0.18 多次作答取最高与选项乱序；v0.0.19 班级题库随机抽题）
- 简化落地为 `integration_exam`（绑定 class_id + course_id + SurveyKing `project_id`，含题目快照、及格线、限时、起止时间与状态），无需跨服务回调。
- 教师在班级页「新建考试」→ 集成服务调用 SurveyKing 项目接口建卷并回填 `project_id`，发布时同步项目状态。
- 学生从工作台进入考试：集成服务下发脱敏题目、管理服务端计时；交卷时由集成服务调用 SurveyKing `POST /api/public/saveAnswer` 真实判分，回写 `integration_exam_submission` 并驱动任务点。
- v0.0.7：全简答考试不建 SurveyKing 项目（`project_id` 可空）完全本地托管；混合卷只把客观题提交 SurveyKing，简答题本地待教师阅卷后重算总分 / 及格状态 / 任务点；切屏计数写入 `integration_exam_attempt.switch_count` 并随交卷落入成绩，教师端可导出 CSV。
- v0.0.18：`integration_exam` 增加 `max_attempts / shuffle_options`；`integration_exam_submission` 改为每次作答一行（`id` 主键、`attempt_no`、唯一键 `exam_id+user_id+attempt_no`），`integration_exam_attempt` 增加 `attempt_no`；开始作答校验次数上限并按 `已用次数 + 1` 开启新一次，交卷删本次计时；教师按 `attemptId` 逐次阅卷并重新选出最高分；单场 / 汇总 CSV、学情分析和 AI 上下文统一按最高已批改成绩输出。
- v0.0.19：`integration_exam` 增加 `bank_draw_count`；建卷接口接受 `drawRules`（最多 3 条，仅单选 / 多选 / 判断，count 0–50、score 1–100，同题型仅一条非零规则，合计 ≤50），按规则从 `integration_question` 过滤、`crypto.randomInt` 洗牌抽取并转换为标准试卷题目，与手动题合并后统一 `normalizeExamQuestions`（合计 ≤50）并保存题目快照；纯抽题建卷同样创建 SurveyKing 项目（客观题）；抽题规则与抽题数写入 `exam_create` 事件，列表 / 阅卷弹窗透出 `bankDrawCount`。

### Phase 3 · 任务点与统一学情（v0.0.3 落地任务点判定与 learn_event；v0.0.4 落地综合成绩与学情预警；v0.0.5 任务点支持作业及格；v0.0.6 任务点支持考试及格；v0.0.7 综合成绩纳入考试维度）
- 任务点规则表 `course_task_point(course_id, source, source_id, rule)`：
  - `source = playedu_hour`：视频看到 90% / 学习时长达标
  - `source = integration_exam`：正式考试存在任一已批改且 ≥ 及格分的作答（v0.0.6 已实现；v0.0.18 适配多次作答；`source` 命名统一为 `integration_*`）
  - `source = doc`：文档预览翻到末页
  - `source = classroom`：签到 / 随堂测参与
- 所有行为写入统一事件表 `learn_event`，学情大盘、预警、成绩合成只读这张表。
- v0.0.7：班级有非草稿正式考试时综合成绩 = 任务点 30% + 签到 20% + 进度 20% + 考试 30%（无考试保留 40/30/30）；考试平均分按已批改考试折算百分制，待批改不计入并在学员行显示「+待批改」。
- v0.0.14：学情闭环落到教师可执行动作——作业批量评分（全选 / 半选、统一分数与评语）、作业成绩汇总 CSV、跨考试成绩汇总 CSV、学情预警站内提醒（`integration_reminder`），未读提醒注入学生 AI 助手上下文。

### Phase 4 · 课堂互动薄层（v0.0.3 数字签到 + 随机选人；v0.0.4 二维码签到 + 随堂测验自动判分；v0.0.5 作业 + 课堂投票 + 主题讨论；v0.0.8 抢答 + 匿名投票 + 讨论点赞·置顶·精华 + 投屏只读端；v0.0.9 手势 / 定位签到 + 随机分组；v0.0.10 多题型随堂测验 + 班级题库 + 随机抽题 + 选项乱序 + 多次取最高；v0.0.11 作业附件上传 + 下载鉴权 + 重交替换；v0.0.12 舒展阅读 + 教师 / 学员班级三栏工作区 + 交互减负；v0.0.20 随堂测验逐题分析 + 跨测验 / 考试错题本；v0.0.21 错题本知识点筛选与已掌握标记；v0.0.22 错题重练组卷、在线判分复盘与 CSV 导出；v0.0.23 错题手动移除、重练记录分页 / 删除与薄弱知识点趋势；v0.0.24 正式考试填空 / 计算 / 编程题型、教师 AI 评语模板 / 自定义出题与 SurveyKing MySQL / HTTPS / 备份配置；v0.0.28 正式考试编程题代码沙箱自动评测；v0.0.29 AI 自定义出题扩展到编程题；v0.0.30 题库难度与正式考试抽题知识点 / 难度筛选）
- 独立模块（当前落地为 Node 22 + Express + MySQL 轻服务，不侵入 PlayEdu）。
- 能力：数字 / 二维码 / 手势 / 定位签到（同班仅一场进行中；手势点序仅教师端与投屏端可见；定位 Haversine 校验半径并返回实际距离）、随机选人、随机分组（按组数 / 按人数，Fisher–Yates 洗牌后轮流分配，学员端「我的分组」）、课堂抢答（行锁原子排名、实时榜单）、投票（实名 / 匿名，实时票数）、随堂测验 2.0（单选 / 多选 / 判断自动判分，班级题库随机抽题、选项按学员确定性乱序、多次作答取最高、停止作答后展示答案解析；v0.0.20 起支持教师逐题正确率 / 选项分布 / 答错学员分析）、主题讨论（回复 / 点赞 / 置顶 / 精华）、投屏只读端（凭班级码免登录查看签到码 / 手势 / 定位 / 抢答 / 投票 / 测验 / 讨论，每 2 秒轮询）；v0.0.20 学员端新增错题本，跨随堂测验与正式考试合并客观错题、保留最近来源与原卷复盘入口，仍可重答的测验只提示待解锁数量；v0.0.21 起错题带知识点，可按学习状态与知识点筛选并标记已掌握；v0.0.22 起可把错题随机组成重练卷（选项重排、交卷判分、逐题解析、答对题一键掌握），并支持错题本与重练卷 CSV 导出；v0.0.23 起可手动移除错题、分页 / 删除重练记录，并在学员错题本与教师班级页查看按测评事件计算的薄弱知识点趋势；v0.0.24 起正式考试与题库支持填空题、计算题（本地自动判分）与编程题（教师人工阅卷），教师助手支持批量评语模板与按自己写的题目生成小测草稿。v0.0.28 起带测试用例的编程题交卷即由本地代码沙箱评测（Python 3 / JavaScript / C / C++），按通过组数占比给分，未配置测试用例的编程题仍人工阅卷；v0.0.30 起班级题库可标难度，正式考试随机抽题支持按知识点 / 难度筛选并实时联动匹配数量。
- 每次活动有状态机；v0.0.8 投屏端通过公开只读接口 `GET /api/screen/:classId?key=<班级码>` 读取同一份班级数据，不返回班级码与成员隐私字段，写操作仍须教师 / 学员登录。

### Phase 5 · AI 编排（v0.0.13 已落地学习 AI 助手；v0.0.15 引擎重构；v0.0.16 教师动作提案；v0.0.17 免费模型池；v0.0.27 条件分段评语模板；v0.0.29 自定义出题扩展到编程题；v0.21.0 课程原文 RAG；v0.22.0 长期学习记忆）
- **已落地（v0.0.13）**：学习助手引擎接入 `integration` 会话表、实时学情上下文聚合与 SSE 代理，前端新增 `#/assistant` 工作区。回答基于当前登录账号权限内的真实数据；会话归属按 `(user_role,user_id)` 隔离，越权返回 404 / 403；无模型 Key 时以 `AI_MOCK=1` 演示模式运行，配置 `AI_BASE_URL / AI_API_KEY / AI_MODEL` 切换真实模型。
- **引擎重构（v0.0.15，v0.18.0 Express 5 化）**：`apps/ai-engine`（StudyFlow）以轻量 Node 22 + Express 5 服务承接 `/api/health`、`/api/chat`、`/api/chat/stream`；未配置模型时健康检查返回 `degraded`，平台助手状态据此显示「AI 引擎离线」；旧 `apps/sciflow` 的科研 Agent、沙箱、SQLite 与桌面 / Web 端全部移除。
- **教师动作提案（v0.0.16）**：教师助手可识别提醒、作业批量评分、小测草稿三类指令，先出待确认卡片，教师确认后才执行；方案由平台确定性生成，模型只解释不直接写库。
- **免费模型池（v0.0.17）**：`AI_FREE_POOL=1` 时引擎读取中转站公开定价接口，筛选免费且支持 OpenAI 接口的模型，按首选与启发式顺序尝试；失败模型按错误类型冷却（额度用完到北京时间次日零点，限流 60s，超时 2 分钟等），冷却状态可落盘；SSE 先发实际模型事件再发正文，平台落库实际模型。
- **条件分段评语模板（v0.0.27）**：教师批量评分模板支持按分数条件分段与 `[其他]` 兜底，提案阶段先渲染预览并标明命中条件，教师确认后按每位学员姓名逐人生成评语写入；模板文字不干扰作业 / 分数 / 范围解析，学员端保留多行换行；语法与验收见 `docs/v27-comment-template-conditions-acceptance.md`。
- **AI 自定义出题扩展到编程题（v0.0.29）**：自定义出题按行解析编程题的语言 / 测试用例 / 限时 / 内存 / 参考答案；含编程题或明确要求正式考试时生成 `create_exam_draft` 正式考试草稿提案，提案卡片展示题型分布、每题分值与编程题自动 / 人工评测摘要，教师确认后才写库并绑定考试任务点；无编程题仍生成随堂测验草稿；验收见 `docs/v29-ai-code-question-acceptance.md`。
- **内置课程知识库检索（v0.21.0）**：4 门内置课程 118 个片段用 MiniSearch 建全文索引（中文二元分词 + 英文 / 代码标识符子词 + BM25 字段加权），AI 导师上下文注入与问题最相关的 1~3 段课程原文，SSE 与助手消息 meta 返回 `references`，前端在回答下展示可点击「参考课程原文」卡片并定位高亮课时小节；追问检索不到时沿用上一轮问题；验收见 `docs/v021-course-rag.md`。
- **导师长期学习记忆（v0.22.0）**：新增 `integration/server/src/learner-memory.js`，从课程进度、知识点测评、错题本与下一步建议聚合可审计的 L1 证据 / L2 事实 / L3 综合（每条带证据引用与深链），注入 AI 导师上下文（与 RAG 原文、本轮学情并列）；`GET /api/assistant/memory` 支持学员本人 / 教师按班级查看与 `refresh=1` 重建；AI 页展示「导师记忆」卡片、可点动作与 L1 证据展开；不存聊天原文、不调用模型生成记忆、不使用绝对化表述；验收见 `docs/v022-open-source-learning.md`。
- **全量吸收（v0.23.0）**：Transformer 全链路（多头/残差/FFN/温度 top-k top-p 采样）与 3D 层栈时间线、CNN 卷积手算/ReLU/池化钻取、MLP Playground 特征/L2/batch/测试集、BKT-Lite 知识追踪（`/api/student/knowledge-tracing`、教师班级接口）与掌握路径（`/api/student/mastery-path`）、自测 2 级提示、多单元格 Notebook（沙箱执行 + 本地保存）、教师课程块编辑器与版本历史（`integration_course_block` / `integration_course_block_version`）、课堂白板/举手/知识竞赛（`integration_whiteboard` / `integration_hand_raise` / `integration_competition*`）、知识星图力导向布局与搜索聚焦；验收见 `docs/v023-superset-acceptance.md`。
- **全量吸收第二轮（v0.24.0）**：Transformer 全句注意力矩阵 / 1–3 层堆叠 / 自回归采样与 3D 步骤跳转（`attentionMatrix` / `autoregressiveSample` / `sf-transformer-jump`）、TinyCNN 真实前向（`dl-cnn.js`）、MLP 1–3 隐藏层与数据噪声、Logistic-KT + 70/30 时间切分评估（`evaluateTemporal`）、Notebook Markdown 与 `.ipynb` 导入导出（`notebook-format.js`）、课程块 quiz 与严格课程校验、竞赛多选 / 判断与结束回看（`competition.js`）、分组讨论室（`integration_breakout` / `integration_breakout_message`）、星图拖动节点（`toggleDrag` / `getNodePosition`）；验收见 `docs/v024-superset-acceptance.md`。
- 后续：PlayEdu 上传的课件 / 讲义 / 视频等外部材料仍可在 RAGFlow 建知识库接入（可选重型扩展）；内置课程原文检索已由 v0.21.0 的轻量 MiniSearch 方案承接，无需 RAGFlow 即可带引用；AI 出题在真实模型下持续做提示遵循联调（评语模板与自定义出题已在 v0.0.16 / v0.0.24 / v0.0.26 / v0.0.29 落地，评语模板条件分段已在 v0.0.27 落地）。
- AI 出题：优先用 SurveyKing 自带 OpenAI 兼容接口（接 DeepSeek / Qwen）。
- AI 批改：主观题给「建议分 + 理由」，教师确认后生效。

## 5. 自研薄层数据模型（草案，放 `integration/`）

```sql
-- 统一账号映射
CREATE TABLE integration_user_link (
  id              BIGINT PRIMARY KEY AUTO_INCREMENT,
  platform_user_id BIGINT NOT NULL COMMENT 'PlayEdu user.id',
  system          VARCHAR(32) NOT NULL COMMENT 'surveyking / ragflow / ...',
  external_user_id VARCHAR(64) NOT NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_user_system (platform_user_id, system),
  UNIQUE KEY uk_system_external (system, external_user_id)
);

-- 课程与考试绑定
CREATE TABLE integration_course_exam (
  id              BIGINT PRIMARY KEY AUTO_INCREMENT,
  course_id       BIGINT NOT NULL,
  exam_project_id VARCHAR(64) NOT NULL,
  publish_at      DATETIME NULL,
  due_at          DATETIME NULL,
  created_by      BIGINT NOT NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_course_exam (course_id, exam_project_id)
);

-- 统一学情事件
CREATE TABLE learn_event (
  id          BIGINT PRIMARY KEY AUTO_INCREMENT,
  tenant_id   BIGINT NOT NULL DEFAULT 1,
  course_id   BIGINT NOT NULL,
  user_id     BIGINT NOT NULL,
  event_type  VARCHAR(32) NOT NULL COMMENT 'video_progress / doc_view / exam_submit / sign_in / answer ...',
  payload     JSON NULL,
  occurred_at DATETIME(3) NOT NULL,
  KEY idx_course_user_time (course_id, user_id, occurred_at),
  KEY idx_event_type_time (event_type, occurred_at)
);
```

### 已落地实现（v0.0.3 / v0.0.4 / v0.0.5 / v0.0.6 / v0.0.7 / v0.0.8 / v0.0.9 / v0.0.10 / v0.0.11 / v0.0.12）

- 服务代码：`integration/server/src/index.js`（Node 22 + Express 5 + MySQL + qrcode + multer，端口 9705）；前端 `integration/web/`
- 网关入口：`portal.study.localhost:8088`（compose 服务名 `integration`）
- 自动建表（24 张 `integration_*` + `learn_event`，均在 `playedu` 库，与 PlayEdu 同库不同表）：`integration_class`、`integration_class_member`、`integration_class_course`、`integration_task_point`（source：playedu_hour / playedu_course / integration_quiz / integration_homework / integration_exam）、`integration_question`（班级题库）、`integration_quiz`（含 max_attempts / shuffle_options）、`integration_quiz_attempt`（每次作答明细）、`integration_quiz_submission`（最高分答卷摘要）、`integration_homework`、`integration_homework_submission`、`integration_file`（v0.0.11 作业附件元数据）、`integration_poll`、`integration_poll_vote`、`integration_discussion`、`integration_discussion_reply`、`integration_discussion_like`、`integration_rush`、`integration_rush_response`、`integration_signin`、`integration_signin_record`、`integration_group_set`、`integration_exam`（含 `max_attempts / shuffle_options`）、`integration_exam_attempt`（含 `attempt_no`）、`integration_exam_submission`（每次作答一行：`id`、`attempt_no`、唯一键 `exam_id+user_id+attempt_no`）、`learn_event`
- v0.0.4 新增：签到二维码与自动签到、随堂测验（自动判分 / 任务点 / 状态切换）、综合成绩 40/30/30 与学情预警
- v0.0.5 新增：作业（发布 / 提交 / 重交 / 批改 / 作业任务点 / 结束重开 / 删除保护）、课堂投票（单选实名 / 实时票数与占比 / 结束重开 / 删除保护）、主题讨论（师生发帖 / 回复 / 教师级联删除）；移动端顶栏压扁问题修复
- v0.0.6 新增：正式考试（SurveyKing 引擎建卷 / 发布 / 自动判分 / 成绩回流 / 标准答案与逐题复盘 / 重置重考 / 考试任务点 / 防泄题）；环境变量 `SURVEYKING_URL`、`SURVEYKING_ADMIN_USER`、`SURVEYKING_ADMIN_PASSWORD`
- v0.0.7 新增（无新增表 / 环境变量，启动自动幂等迁移）：简答题与人工阅卷（全简答本地托管、混合卷仅客观题交 SurveyKing）、切屏计数与提示、教师单场成绩 CSV 导出、四维综合成绩与考试平均分预警；顺手修复管理员登录误触前台失败限速、长弹窗无法滚动与移动端教师班级页横向溢出。新增接口 `POST /api/student/exams/:id/integrity`、`POST /api/teacher/exams/:id/grade`、`GET /api/teacher/exams/:id/export.csv`；新增事件 `exam_grade`
- v0.0.8 新增（无新增环境变量，启动自动建 3 张表并幂等迁移 `integration_poll.anonymous`、`integration_discussion.pinned / essence`）：课堂抢答（`integration_rush` / `integration_rush_response`，事务行锁原子排名，实时榜单每 2 秒轮询）、匿名投票（不返回 `myVote`、事件不记录选项）、讨论点赞（教师 / 学员身份隔离）与教师置顶 / 精华、免登录投屏只读端（`/#/screen/<classId>?key=<班级码>` + `GET /api/screen/:classId?key=CODE`，2 秒轮询）；顺手修复匿名投票事件泄露选项与移动端弹窗标题栏挤压。新增事件 `discussion_like / discussion_pin / discussion_essence / rush_create / rush_respond / rush_close / rush_delete`
- v0.0.9 新增（无新增环境变量，启动自动建 1 张表并幂等迁移签到方式 / 定位字段与签到记录方式 / 位置字段）：手势签到（`integration_signin.gesture` 点序，3×3 九宫格 4–9 个不重复点；学员接口不下发答案）、定位签到（`place_lat / place_lng / radius_m / place_name`，Haversine 校验并写入 `integration_signin_record.distance_m`）、随机分组（`integration_group_set` 保存快照，`crypto.randomInt` + Fisher–Yates 洗牌后轮流分配）；新增接口 `POST /api/student/signins/:id/checkin`、`POST /api/teacher/classes/:id/groups`、`DELETE /api/teacher/group-sets/:id`；新增事件 `group_create / group_delete`，`signin_start / sign_in` 事件 payload 增加 `mode / method / distanceM`；投屏端按 `mode` 返回手势点序或定位地点半径且不暴露中心坐标
- v0.0.11 新增（新增 1 个可选环境变量 `UPLOAD_DIR`，启动自动建 `integration_file` 表并创建落盘目录）：作业附件——教师发布作业可带参考附件（multipart 字段 `files`，最多 3 个，单个 ≤10MB、合计 ≤20MB，扩展名白名单 `.pdf/.doc/.docx/.xls/.xlsx/.ppt/.pptx/.txt/.md/.csv/.zip/.rar/.7z/.png/.jpg/.jpeg/.webp/.gif`）；学员支持「文字 + 附件」或「仅附件」提交，重交不传 `files` 保留原附件、传 `files` 整体替换并清理旧文件；下载接口 `GET /api/files/:id` 按角色与班级归属鉴权（教师限本班、学员限本班参考附件与本人提交附件），响应带 `Content-Disposition: attachment`、`nosniff` 与 `private, no-store`；附件以 32 位随机名落盘（`UPLOAD_DIR` 默认 `integration/server/uploads`，compose 固定 `/data/uploads` 并使用 `integration-uploads` 卷），原文件名只存 `integration_file`；`homework_create / homework_submit` 事件 payload 增加 `attachmentCount`；删除无提交作业清理参考附件；前端作业表单提交栏改为文档流避免长表单遮挡；新增验收文档 `docs/homework-attachments-acceptance.md`
- v0.0.12 新增（纯前端改造，无新增表 / 接口 / 环境变量 / 依赖）：工作台按「默认舒适阅读」重排——`body` 16px / 行高 1.75，次级文字 14px、卡片标题 22px、页面标题 38px，主按钮最小高 46px（登录 52px）、小按钮 38px、输入框 48px，配套 `:focus-visible` 焦点环与 `prefers-reduced-motion`；教师班级页改为 4 项概览（班级学员 / 待批改（作业 + 考试）/ 需要关注 / 任务点平均完成率）+ 三页签「教学与作业 / 课堂互动 / 学员与学情」，学员班级页改为三页签「学习与作业 / 课堂互动 / 签到与提示」，卡片用 `data-panel-card` / `data-panel-order` 归位并移除源网格容器，原按钮监听保持不变；页签用 `sessionStorage` 记忆（`xt-tab-teacher-<id>` / `xt-tab-student-<id>`），支持 `aria-selected` 与左右方向键，路由切换统一回页首；进行中的签到横幅固定在三页签上方；教师首页动态 12 → 8 条、班级页动态 20 → 12 条；作业附件选择器改为中文「＋ 选择文件」按钮，随堂测验提交栏取消吸底遮挡并改为文档流，手机端成绩卡纵向排布、附件文件名换行完整显示、页签一行三项、hero 副标题与概览说明避免孤字；投屏端仅基础字号 15px，保持高密度；新增验收文档 `docs/readability-and-interaction-acceptance.md`（48 项接口 / 静态资源断言 + 67 项 Playwright 检查，19 张 `hub-v12-*.png` 截图）
- v0.0.10 新增（无新增环境变量，启动自动建 2 张表并幂等迁移 `integration_quiz.max_attempts / shuffle_options`、把旧 `integration_quiz_submission` 回填为第 1 次作答）：班级题库（`integration_question`，单选 / 多选 / 判断，选项 2–6 个、解析 ≤500 字；多选至少 3 个选项、至少 2 个正确且至少保留 1 个干扰项）、题库 CRUD 接口与随机抽题（`crypto.randomInt` + Fisher–Yates，保存试卷快照；手动出题可叠加）、选项乱序（按 `quizId:userId:qIndex` 确定性洗牌，同人刷新稳定、不同人排列不同）、多次作答取最高分（`integration_quiz_attempt` 记录每次作答，`integration_quiz_submission` 仅保留最高分摘要；`maxAttempts` 0–9，0=不限，超限 409；最高分达及格线即完成测验任务点）、作答期严格不泄露答案与解析，次数用尽或教师结束后恢复规范选项顺序并返回答案解析；新增接口 `GET/POST /api/teacher/classes/:id/questions`、`PUT/DELETE /api/teacher/questions/:id`；新增事件 `question_create / question_update / question_delete`，`quiz_submit` 增加 `attemptNo / isBest / bestScore`
- v0.0.20 新增（无新增表 / 数据库迁移 / 环境变量，不改判分规则）：教师端 `GET /api/teacher/quizzes/:id/analysis` 按每位学员最高分答卷统计逐题 `accuracy / optionCounts / wrongStudents` 并返回 `summary`；学员端 `GET /api/student/wrong-book` 与 `#/student/wrong-book` 跨随堂测验与正式考试汇总客观错题，仍可重答的测验只计待解锁、不下发题目与答案，同题按题型 + 题干 + 选项 + 标准答案去重合并 `occurrences / sources / latestSource`，`sources` 按时间倒序且同秒最近来源在前；教师班级页新增「逐题分析」按钮与弹窗，学员首页新增错题本入口卡；新增验收文档 `docs/quiz-analysis-wrong-book-acceptance.md`
- v0.0.21 新增（新增 1 张自动建表 `integration_wrong_mastery`，启动自动幂等迁移 `integration_question.knowledge_point` 与 `mastered_at DATETIME(3)`，无新增环境变量）：题库 / 随堂测验 / 正式考试题目支持选填 `knowledgePoint`（≤40 字）；`GET /api/student/wrong-book` 新增 `summary.pending / mastered / knowledgePoints` 与 `items[].id / knowledgePoint / mastered / masteredAt`；`PATCH /api/student/wrong-book/:id/mastery` 允许学员本人标记 / 取消掌握，返回更新后的完整错题本；错题本按待攻克在前、已掌握在后排序，掌握后更晚测验 / 考试再错自动回到待攻克；旧快照按题型 + 题干 + 选项回查当前班级题库，查不到归「未分类」；教师逐题分析返回 `knowledgePoint`；界面新增题库 / 出题知识点输入、分析知识点标签与错题本状态 / 知识点筛选胶囊；验收文档 `docs/wrong-book-mastery-kp-acceptance.md`
- v0.0.22 新增（新增 1 张自动建表 `integration_wrong_practice`，无新增环境变量，不改测验 / 考试判分规则）：`POST /api/student/wrong-book/practice` 组卷（`scope: pending|all`、`knowledgePoint`、`count: 1–30|all|0`；`crypto.randomInt` + Fisher–Yates 抽题，单选 / 多选选项重排并重映射 `correctIndexes / myIndexes`，判断题保持顺序）；`GET /api/student/wrong-book/practice/:id` 本人查看（未交卷只返回题干预选项，交卷后返回逐题对错 / 解析 / `wrongId`）；`POST .../submit` 校验每题作答、单选 / 判断 1 项、多选多项、越界与重复交卷（409），按题判分 `score=round(correctCount/questionCount*100)`；`GET /api/student/wrong-book/practices` 返回最近 20 套；`GET /api/student/wrong-book/export.csv` 按 `status/kp` 导出错题本；`GET /api/student/wrong-book/practice/:id/export.csv` 未交卷导出空白卷、交卷后导出带答案解析复盘；前端错题本新增「重练与导出」卡、组卷底部弹窗与最近重练，新增独立重练页 `#/student/wrong-practice/<id>`（大选项作答、进度、未答完拦截、结果卡、一键掌握、导出）；验收文档 `docs/wrong-practice-export-acceptance.md`
- v0.0.23 新增（新增 1 张自动建表 `integration_wrong_removal`，无新增环境变量，不改测验 / 考试判分规则）：`DELETE /api/student/wrong-book/:id` 手动移除本人已解锁错题（之后再次做错自动恢复，`summary.removed` 统计隐藏数量）；`GET /api/student/wrong-book/practices?page=&pageSize=` 分页返回 `total / page / pageSize / totalPages`，`DELETE /api/student/wrong-book/practice/:id` 仅本人可删；`GET /api/student/wrong-book/weak-kps`、`GET /api/teacher/classes/:id/weak-kps` 按最高分测评事件聚合知识点答对率与趋势（同卷同知识点合并为一个事件，近 5 次对比之前 5 次，阈值 ±10%，不足 6 次为 `new`；学员端附 `pending / mastered` 并按待攻克优先排序，教师端附 `wrongStudents / wrongStudentCount`）；前端错题本新增「知识点掌握进度」卡与移除入口、最近重练每页 5 套分页 / 删除；教师班级「学员与学情」新增「薄弱知识点」卡；验收文档 `docs/wrongbook-closure-weak-kp-acceptance.md`
- v0.18.0 全仓开源生态深挖与替换见 `docs/v018-ecosystem-audit.md`：Express 5 / 删除 asyncH / multer UTF-8 文件名 / mime-types / nanoid / AI 引擎 Express 化 / Three.js OrbitControls / seedrandom / escape-html / 旧 star-map.js 清理；AI 引擎单测 12 / 12、本地 API 与中文上传回归、前端专项 39 / 39、真实域名冒烟通过；
- v0.19.0 前端能力生态升级见 `docs/v019-frontend-ecosystem.md`：TensorFlow.js 4.22.0 MLP 训练场 / CodeMirror 6 代码编辑器 / highlight.js 代码高亮 / ECharts 6.1.0 学习分析图表；严格 CSP 下验证通过，线上真实域名冒烟 15 / 15；
- v0.20.0 深度学习课程深造见 `docs/v020-study-deepening.md`：KaTeX 0.19.4 公式 / 课程代码在线运行 / 3D Bloom 后处理；线上真实域名冒烟 12 / 12，SW `studyflow-v0.20.0-1` 64 条；
- v0.21.0 AI 导师课程知识库检索（RAG）见 `docs/v021-course-rag.md`：MiniSearch 7.3.0 检索内置课程原文注入上下文，回答下方引用卡片点击定位并高亮课时小节；线上真实模型实测引用持久化与追问命中，冒烟 10 / 10，SW `studyflow-v0.21.0-2` 64 条；
- v0.9.0 深度学习 7 个交互可视化实验室见 `docs/v090-dl-visual-labs.md`：课内挂载、7 个实验交互、课程页入口条、手机适配、50/50 验收；
- v0.8.0 真实 3D 知识星图与夜间天文台见 `docs/v080-3d-star-map-observatory.md`：Three.js 本地 vendor / 3D 星图交互 / 课程中心 3D 主视觉 / 学习分析 3D 化 / 星云贴图 / WebGL 回退；
- v0.7.0 深度学习核心课、知识图谱与用户分析见 `docs/v070-deep-learning-graph-analysis.md`：7 节课 / 15 知识点图谱 / 学员个人画像 / 教师班级画像 / 进度云端同步；
- v0.6.0 内置课程中心见 `docs/v060-builtin-courses.md`：3 门 10 节原创短课、自测、游客可学、本地进度与 AI 联动；
- v0.5.0 班级群聊与 PWA 离线壳见 `docs/v050-chat-pwa-resources.md`：群聊消息 / 已读游标、首页未读、资源中心扩展、Service Worker 离线壳；
- v0.3.0 教师首页改版见 `docs/v030-teacher-home-redesign.md`：课程中心结构、课堂工具深链、AI 预填与桌面/手机验收；
- v0.2.0 生产部署与中转网关见 `docs/v020-production-deploy.md`：Docker 核心栈上线、香港 TLS 中转 + 多 SAN 证书、SurveyKing MySQL profile 修复、密码轮换与真人浏览器验收；
- v0.1.4 许可证合规收口见 `docs/v014-license-compliance.md`：8 项清单全部核验；PlayEdu MODIFIED 备注补齐；kkFileView CAD 预览默认禁用；部署预检断言与全 profile compose config 通过；
- v0.1.3 全新 schema 与去兼容见 `docs/v013-fresh-schema.md`：静态迁移清空、schema_meta 守卫、旧接口 / 旧路径 / 旧品牌清理、生产密钥守卫与 API 错误契约；全新空库 33 张表、旧库拒绝、本地 1223 行重建验证；
- v0.1.2 深度生态替换与全站复查见 `docs/v012-deep-ecosystem.md`：JWT、dayjs、geolib、seedrandom、eventsource-parser、sanitize-filename、compression、express-rate-limit；真实免费模型全链路流式回答、五条 CSV、引擎 12 / 12、18 页桌面 + 手机巡检、gzip 与登录限流全部通过；
- v0.1.1 外部生态替换与全站复查见 `docs/v011-ecosystem-replace.md`：marked + DOMPurify / csv-stringify / helmet / cookie / content-disposition，严格 CSP，五条 CSV 与助手 Markdown / XSS / 多页面巡检通过，引擎单测 12 / 12；
- v0.1.0 全面检查与体验优化见 `docs/v010-audit-polish.md`：CSV 导出合并、安全头、健康检查版本、前端常量去重、死代码清理、字号 / 触控 / 助手欢迎区优化，审计 API 10 / 10、核心回归 6 / 6、E2E 49 / 49、引擎 12 / 12、3 张截图；
- v0.0.30 题库难度与正式考试抽题筛选见 `docs/v30-exam-draw-filters-acceptance.md`：`difficulty` 迁移与中文别名、题库 / 手动题 / 试卷难度标签、抽题面板知识点 / 难度筛选与匹配数量联动、空白手动题忽略、API 33 / 33、E2E 17 / 17 与 6 张截图；
- v0.0.29 AI 自定义出题扩展到编程题见 `docs/v29-ai-code-question-acceptance.md`：编程题单行格式与语言 / 测试用例 / 限时 / 内存校验、含编程题生成正式考试草稿提案、教师确认后写库与任务点、无编程题回归随堂测验、计算题转换修复、API 56 / 56、E2E 23 / 23 与 6 张截图；
- v0.0.28 编程题代码沙箱自动评测见 `docs/v28-code-sandbox-acceptance.md`：四语言支持、测试用例与限时 / 内存配置、`code_results_json`、部分分规则、学员题面脱敏与复盘、教师阅卷兼容、沙箱限制与验收；
- v0.0.27 条件分段评语模板见 `docs/v27-comment-template-conditions-acceptance.md`：按分数条件分段语法、`[其他]` 兜底、提案预览与命中条件、确认后逐人渲染写入、模板字词不干扰批改范围解析、学员端多行评语保留换行；
- v0.0.26 随堂测验填空 / 计算与 AI 自定义出题扩展见 `docs/v26-quiz-fill-calc-acceptance.md`：随堂测验五题型、题库抽题与 AI 自定义出题新题型解析、复盘 / 逐题分析展示、错题本选择题边界；
- v0.0.25 维护收口见 `docs/v25-audit-hardening.md`：SurveyKing MySQL 重复初始化改为幂等、新题型校验复用、`mapExam` 单次解析、AI 自定义出题标题与事件修正、前端题型标签合并、生产 80 端口子域跳转修正；
- v0.0.24 验收细节见 `docs/v24-exam-types-ai-production-acceptance.md`；
- v0.0.23 / v0.0.22 验收细节见 `docs/wrongbook-closure-weak-kp-acceptance.md`、`docs/wrong-practice-export-acceptance.md` 与 `docs/wrong-book-mastery-kp-acceptance.md`；其余接口与验收细节见 `integration/README.md`、`docs/integration-acceptance.md`、`docs/classroom-interaction-acceptance.md`、`docs/assignment-poll-discussion-acceptance.md`、`docs/surveyking-exam-acceptance.md`、`docs/exam-subjective-integrity-acceptance.md`、`docs/classroom-interaction-ii-acceptance.md`、`docs/classroom-organization-acceptance.md`、`docs/quiz-bank-and-retake-acceptance.md`、`docs/homework-attachments-acceptance.md`、`docs/readability-and-interaction-acceptance.md`（v0.0.12）；v0.0.18 新增（无新增环境变量，启动自动幂等迁移 `integration_exam.max_attempts / shuffle_options`、`integration_exam_attempt.attempt_no`，重建 `integration_exam_submission` 为每次作答一行并保留旧提交为第 1 次）：正式考试多次作答取最高与选项乱序——`maxAttempts` 0–99（0 = 不限），选项按「考试 + 学员 + 次数 + 题号」确定性洗牌（判断题除外），同分取较新、全部待批改展示最近一次并提示 `pendingCount`；学员接口返回 `my.attempts / pendingCount / canRetake / attemptsUsed / maxAttempts / attemptsLeft`，教师阅卷按 `attemptId` 逐次打分；单场 CSV 增加作答次数 / 待批改次数，汇总 CSV 按最高分并标注「作答 N 次」；新增验收文档 `docs/exam-retake-shuffle-acceptance.md`；v0.0.19 新增（无新增环境变量，启动自动幂等迁移 `integration_exam.bank_draw_count`）：正式考试按题型配额随机抽题——`drawRules` 按单选 / 多选 / 判断分别设置数量与每题分值，后端用 `crypto.randomInt` + Fisher–Yates 无重复抽题并与手动题合并（合计 ≤50 题），题库不足 / 分值越界 / 同题型重复规则 / 超限均 400；`mapExam` 返回 `bankDrawCount`，教师列表与阅卷弹窗展示、学员端不暴露；新增验收文档 `docs/exam-bank-draw-acceptance.md`

## 6. 已知缺口与风险

- 课堂互动（签到 / 分组 / 选人 / 抢答 / 投票讨论 / 投屏）没有可直接复用的全量可商用开源现成件，主要由自研薄层承接；v0.0.9 已补齐手势签到、定位签到与随机分组，通知推送、签到防代签（手势为点序图案而非签名认证、定位可被模拟位置绕过）与投屏端历史场次切换仍待开发；定位签到依赖浏览器 Geolocation，生产环境需 HTTPS；投屏端为凭班级码的只读页面，不提供写操作与登录态。
- v0.0.6 / v0.0.7 / v0.0.18 / v0.0.19 正式考试：客观题自动判分、简答题本地人工阅卷，已支持多次作答取最高、选项按次乱序（仅单选 / 多选乱序，判断题固定；同分取较新；全部待批改展示最近一次）与按题型配额从班级题库随机抽题（抽题快照在开卷后不随题库变更）；v0.0.24 已支持填空题、计算题（本地自动判分）与编程题（教师人工阅卷）；v0.0.28 已支持带测试用例的编程题由本地代码沙箱自动评测（Python 3 / JavaScript / C / C++，按通过组数占比给分；未配置测试用例仍人工阅卷；进程级沙箱，面向不可信公共代码需进一步容器化隔离）；v0.0.26 随堂测验扩展到单选 / 多选 / 判断 / 填空 / 计算，编程 / 简答仍只用于正式考试；离线防作弊未接入（切屏监测仅记录与提示，不强制交卷）；全简答不建 SurveyKing 项目，混合卷在 SurveyKing 侧仅包含客观题；工作台内免 SurveyKing 账号，但尚未做逐用户 SSO 直达原生站点；integration 需配置与卷王一致的管理员账号密码。
- 学情复盘（v0.0.20）：逐题分析只覆盖随堂测验（正式考试沿用阅卷弹窗 / 单场成绩统计 / CSV），且按最高分答卷统计；错题本只收单选 / 多选 / 判断客观题，简答题不收录，同题合并依赖题干 + 选项 + 标准答案完全一致；v0.0.21 已补上按知识点归类 / 筛选与已掌握标记（掌握后更晚再错自动回到待攻克）；v0.0.22 已补上错题重练组卷、在线作答判分 / 解析复盘、答对题一键掌握与错题本 / 重练卷 CSV 导出（重练成绩独立于课程成绩，不写任务点与学情统计）；v0.0.23 已补上手动移除错题（再次做错自动恢复、无撤销入口）、重练记录分页 / 删除（删除不可恢复）与薄弱知识点趋势（只覆盖自动判分客观题，按测评事件等权平均，不足 6 次显示首次统计）；v0.0.24 错题本仍只收选择题，趋势已纳入已批改的填空 / 计算 / 编程题；v0.0.26 随堂测验新题型已纳入知识点趋势，错题本仍只收选择题；仍暂未提供错题移除恢复入口、按题目数量加权的趋势与跨班 / 分学期趋势拆分。
- 界面可用性（v0.0.12）：正文、按钮与触控目标已按桌面 / 390px 手机端放大验证，班级页用三栏页签降低密度；成员表与学情预警尚未分页，班级人数很多时仍需后续加分页 / 虚拟滚动；投屏端为远距离大屏保持高密度，没有套用舒展阅读字号。
- 作业附件（v0.0.11）当前按「小附件本地落盘」实现（最多 3 个、单个 ≤10MB、合计 ≤20MB），持久化依赖 `UPLOAD_DIR`（Docker 为 `integration-uploads` 卷）；多实例横向扩展或更大文件需迁移到对象存储（S3 / RustFS）并补病毒扫描、预览与配额治理；下载接口为鉴权后的强制下载，不做在线预览。
- 生产化（v0.0.24 / v0.0.25 / v0.0.26 / v0.0.27 / v0.0.28 / v0.0.29 / v0.0.30 / v0.1.0）：SurveyKing 已配置 MySQL 并本地实测（21 张表、管理员登录、建卷 / 删卷）；生产 HTTPS 网关模板与 `gateway-tls`、加密备份脚本、部署静态预检已通过；v0.0.25 修正 80 端口子域跳转并验证初始化幂等；v0.0.26 新增随堂测验填空 / 计算功能不引入运行时依赖；v0.0.27 条件分段评语模板同样不新增表 / 迁移 / 环境变量；v0.0.28 代码沙箱在 `integration` 镜像补 `python3 / g++ / util-linux / util-linux-misc`，不新增环境变量；v0.0.29 自定义编程题未新增表 / 迁移 / 运行时依赖与环境变量；v0.0.30 题库难度仅新增幂等列不新增表 / 环境变量；v0.1.0 仅收口导出、安全头与前端体验，不新增表 / 迁移 / 环境变量；当前执行环境没有 Docker 与公网域名，compose 容器运行时实测、真实域名解析与正式证书签发需在部署主机补做。
- AI 评语模板（v0.0.24 / v0.0.27）：批量评分仍统一打一个分数，因此同一批学员命中的条件分段相同，条件模板用于让一份模板按分数自动切换措辞；暂不支持按姓名等非分数变量分支。
- AI 自定义编程题（v0.0.29）：仍按一行一题解析（题干与测试用例不能直接换行，可用 `\n` 字面转义）；含客观题的混合考试仍由 SurveyKing 承接客观题；草稿不自动发布，需教师在班级页核对测试用例后点发布；面向不可信公共代码的强隔离仍依赖后续容器化。
- PlayEdu 开源版没有考试、没有文档预览，正好由 SurveyKing 与 kkFileView 补，但「课程页嵌入」需要自己写前端插件或走网关跳转。
- SurveyKing（v0.0.24 / v0.0.25）：本地直跑默认仍可用 H2 做演示，Docker 生产配置（compose）已切 MySQL 并自动初始化 `surveyking` 库；本地脚本可用 `SURVEYKING_DB=mysql` 复现 MySQL 模式；v0.0.25 起 `scripts/init-surveyking-mysql.py` 幂等（已有表跳过，`--force` 才重建），重复启动不会清空已有考试项目。
- RAGFlow 栈重（ES / MySQL / MinIO / ClickHouse，4C16G 起步），建议单独一台机器或至少独立 compose，不要和核心栈挤在 8G 机器上。
- 网关子域名本地用 `*.localhost` 可直接解析；生产环境换成 `study.example.com` 等正式域名并配 HTTPS。
