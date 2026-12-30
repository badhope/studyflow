# integration · 自研教学薄层（v0.2.0 已落地）

把 `apps/` 里的开源系统粘成一个「学习不通」的唯一自研代码。**不侵入任何上游代码**：与 PlayEdu 同库不同表（`integration_*` / `learn_event`），读取 PlayEdu 的课程与学习记录，账号校验复用 PlayEdu 登录接口；正式考试由本服务调用 SurveyKing 管理 / 公开接口建卷、发布、判分并回写成绩（全简答考试完全本地托管，混合卷只把客观题交引擎判分），师生工作台内使用全程**无需 SurveyKing 账号**。v0.0.8 起课堂互动补齐抢答、匿名投票、讨论点赞 / 置顶 / 精华，并提供免登录只读的课堂投屏端（`/#/screen/<班级 id>?key=<班级码>`）；v0.0.9 补齐课堂组织能力：手势签到、定位签到、随机分组（含学员端「我的分组」与投屏端手势 / 定位卡片）；v0.0.10 将随堂测验升级为 2.0：班级题库（单选 / 多选 / 判断）、随机抽题、选项乱序、多次作答取最高分与作答历史 / 解析回顾；v0.0.11 补齐作业附件：教师发布参考附件、学员文字 + 附件提交、重交保留 / 替换、教师批改下载与跨班下载鉴权；v0.0.12 做舒展阅读与交互减负：正文 16px / 行高 1.75、点击目标放大到 38–52px，教师与学员班级页改为「概览 + 三栏页签」工作区，测验提交栏取消吸底遮挡，附件选择改为中文按钮；v0.0.13 正式更名「学习不通」，接入学习 AI 助手：按当前账号权限聚合实时学情上下文，提供会话管理、SSE 流式回答与落库。v0.0.14 补齐教师效率与学情闭环：作业批量评分、作业成绩汇总 CSV 与跨考试成绩汇总 CSV、学情提醒（站内通知 + 学员已读 + 注入 AI 学情上下文）、正式考试从班级题库选题。v0.0.15 将 AI 引擎重构为轻量零依赖的 StudyFlow（`apps/ai-engine`），由 `AI_ENGINE_URL` 内网调用；健康检查增加「在线且当前模式可用」判定，工作台文案统一为「StudyFlow 学习引擎」。v0.0.16 把教师 AI 助手从只读咨询升级为「动作提案 + 二次确认后执行」：支持代发学情提醒、作业批量评分、班级题库小测草稿；模型只说明方案，教师点卡片确认后平台才写库，取消 / 过期 / 重复确认均不改数据。v0.0.17 接入 StudyFlow 免费模型池：助手状态透传免费池总数 / 可用 / 冷却 / 当前模型，会话 SSE 解析并落库实际回答模型，界面显示「免费模型池在线 · 模型名」与自动轮换说明，手机端修复徽标过长溢出。v0.0.18 把「多次作答取最高 + 选项乱序」完整搬进正式考试：建卷可设作答次数（0 = 不限）与选项按次乱序，学员交卷后可看每次作答记录并在剩余次数内再考，教师按学员分组逐次阅卷，统计 / CSV / 学情分析与 AI 上下文统一按最高已批改成绩口径，并重排手机端测验 / 考试 / 作业行避免长标题被按钮挤成竖条。v0.0.19 让正式考试支持按题型配额与每题分值从班级题库随机抽题：新建考试弹窗可设置单选 / 多选 / 判断各抽几道、每题几分，后端洗牌抽题并与手动题合并成卷（合计上限 50 题），教师列表与阅卷弹窗展示「题库抽题 N 道」，学员端无内部标记。v0.0.20 补齐测验与错题复盘：教师端每个随堂测验可按最高分答卷看逐题正确率、选项分布与答错学员；学员端新增跨随堂测验与正式考试的错题本，同一道题去重合并并保留最近来源，仍可重答的测验只提示待解锁数量、不提前泄题（不新增表、不做迁移）。v0.0.21 给错题本补上知识点归类、按状态 / 知识点筛选与「已掌握」标记：题库与出题表单可填选填知识点（≤40 字）并贯穿随堂测验 / 正式考试快照，教师逐题分析同步展示；新增 `integration_wrong_mastery` 表与 `PATCH /api/student/wrong-book/:id/mastery`，掌握后更晚再测 / 考做错会自动回到待攻克，手机 390px 筛选胶囊自动换行。v0.0.22 给错题本补上错题重练组卷与导出：可按待攻克 / 全部错题、知识点、题量随机组卷（最多 30 道，题目与单选 / 多选选项重新打乱），进入独立重练页作答、交卷立即判分并逐题复盘，答对题一键标为已掌握；错题本按当前筛选导出 CSV，重练卷未交卷导出空白卷、交卷后导出带答案与解析复盘 CSV；最近重练记录保留最近 20 套。v0.0.23 补齐错题本闭环与薄弱知识点趋势：错题可手动移除（之后再次做错自动恢复），最近重练支持分页查看与删除单套记录；学员错题本新增「知识点掌握进度」卡、教师班级页「学员与学情」新增「薄弱知识点」卡，均按每人最高分测评事件统计答对率并用近 5 次对比之前 5 次展示走势。v0.0.25 做跨模块审计与可靠性收口：SurveyKing MySQL 初始化改为幂等（已有表跳过，`--force` 才重建）、新题型校验复用共享 helper、`mapExam` 单次解析、AI 自定义出题标题与事件语义修正、生产 nginx 80 端口按子域跳自身 HTTPS。v0.0.26 把随堂测验扩展到填空 / 计算：手动出题、班级题库随机抽题与教师 AI 自定义出题均支持，填空忽略大小写与多余空格、计算按数值与允许误差本地自动判分；学员复盘、教师逐题分析、类型摘要与手机端同步适配；错题本仍只收选择题。v0.0.27 给教师 AI 批量评语模板加上条件分段：支持 [分数>=90]、[60<=分数<90]、[及格]、[不及格] 与 [其他] 兜底，条件从上到下首次命中；提案卡片展示原始模板与按本轮分数渲染的评语预览，确认后逐人替换姓名写入；模板内字词与数字不干扰作业 / 分数 / 批改范围解析，学员端多行评语保留换行。v0.0.28 给正式考试编程题加上代码沙箱自动评测：支持 Python 3 / JavaScript / C / C++，每题可配置最多 6 组测试用例（标准输入 + 期望输出）与限时 / 内存上限；学员交卷后逐组运行、按通过组数占比给分并把结果写入 `code_results_json`，未配置测试用例的编程题仍人工阅卷；学员复盘展示代码与逐组状态，教师阅卷弹窗只对人工题打分并展示自动评测摘要。v0.0.24 为班级题库与正式考试补上填空题、计算题与编程题：填空（多个可接受答案，忽略大小写与空格）与计算（数值 + 允许误差）本地自动判分，编程题提交代码文本由教师人工阅卷；SurveyKing 继续只承接单选 / 多选 / 判断；教师 AI 助手支持批量评语模板（`{name}/{score}/{title}`）与按行写入自定义题目生成小测草稿；生产化方面 SurveyKing 改用 MySQL、补生产 HTTPS 网关模板与加密备份脚本。v0.0.29 把教师 AI 自定义出题扩展到编程题：按行解析语言 / 测试用例（最多 6 组）/ 限时 / 内存 / 参考答案；含编程题或明确要求正式考试时生成「创建正式考试草稿」提案（`create_exam_draft`），教师二次确认后写入正式考试草稿并绑定考试任务点，无编程题的自定义出题仍生成随堂测验草稿。v0.0.30 给班级题库题目增加难度标注（简单 / 中等 / 困难，旧题默认中等），正式考试随机抽题支持按知识点与难度筛选：题库编辑器 / 列表、考试手动题目块与教师试卷展示难度标签；抽题面板可限定知识点 / 难度并实时联动各题型匹配数量，后端 `drawRules` 支持 `knowledgePoint` / `difficulty`，候选不足给明确中文原因；旧版无筛选行为保持兼容。v0.1.0 做全面检查与体验优化：合并 5 处重复 CSV 导出为统一 `sendCsvDownload`（BOM / CRLF / `private, no-store` / 中文文件名回退），`/api/health` 增加 `version`，隐藏 `X-Powered-By` 并统一安全响应头，500 错误不再泄露内部信息；前端合并重复字母 / 题型常量并删除死代码，微调字号与触控目标，AI 助手欢迎区把长格式说明收进可展开详情。v0.1.1 将手写通用能力替换为外部生态：AI 助手 Markdown 改用本地 vendor 的 `marked@18.4.4` + `DOMPurify@3.5.2`（原始 HTML 一律转义、危险链接清洗、标题 / 表格 / 代码块样式保持），CSV 导出改用 `csv-stringify@6.9.0`，安全响应头改用 `helmet@8.3.1`（严格 CSP，封面 `onerror` 改委托监听），Cookie 与 `Content-Disposition` 改用 `cookie@0.7.2` / `content-disposition@0.5.4`。v0.1.2 继续深挖隐藏手写实现：会话令牌改用 `jsonwebtoken` 标准 HS256 JWT；前后端日期解析与展示统一改用 `dayjs`（北京时间 +08:00）；定位距离改用 `geolib`；选项确定性乱序改 `seedrandom`；hub / 引擎 / 前端三处 SSE 行解析统一改 `eventsource-parser`（前端改 ES Module + 本地 vendor）；上传文件名清洗改 `sanitize-filename`；新增 `compression` gzip 与登录接口 `express-rate-limit`（20 次 / 15 分钟失败限流，AI 流式响应不压缩）。v0.1.3 切到全新 schema 与彻底去兼容：删除 ensureSchema 全部旧版 ALTER / 回填迁移，合并最终 DDL 并新增 integration_schema_meta / SCHEMA_VERSION=1（旧库启动直接拒绝并要求重建）；删除旧 userId 阅卷载荷、旧测验 submission 回退、旧路径 SPA 入口与 snake/camel 双字段读取；清理 xuexitong 旧命名统一 studyflow；补上生产 SESSION_SECRET 强校验、API JSON 404 / 非法 JSON 400 / 过大 413、SIGTERM 优雅退出与 health.schemaVersion。

技术栈：Node.js 22 + Express 5 + MySQL（`mysql2`）+ `qrcode`（服务端生成签到二维码）+ `multer`（v0.0.11 作业附件 multipart 解析，v0.18.0 启用 `defParamCharset: utf8`）+ `mime-types` + `nanoid`，前端为无构建的原生 HTML/CSS/JS 单页应用（`web/`，本地 vendor `three.module.min.js` / `three-orbit-controls.js` / `seedrandom.min.js` / `escape-html.esm.js` / `tf.min.js` / `highlight.min.js` / `echarts.min.js` / `codemirror.bundle.js` / `katex/` / `three-addons/` 等）；服务端 `src/course-search.js` 使用 `minisearch`（MIT）为内置课程建全文索引，供 AI 导师课程知识库检索与原文引用。一个进程同时提供 API 与页面，默认端口 **9705**。

## 已实现的模块（2026-12-25 实测通过）

| 模块 | 能力 | 说明 |
|---|---|---|
| 统一登录 | 一个入口，教师/学员自动分流 | 学员走 PlayEdu 前台登录接口、管理员走后台登录接口；登录后签发独立的 HMAC 会话 Cookie（`hub_session`，HttpOnly，7 天） |
| 班级与学期 | 教师建班、加学员、绑定 PlayEdu 课程 | 班级码（6 位）自动生成；成员去重；课程来自 PlayEdu 课程库 |
| 任务点 | 视频课时看完 / 整门课完成 / 测验及格 / 作业及格 / 考试及格 | 视频与整课直接读 PlayEdu 学习记录判定；测验、作业、考试由薄层成绩判定（考试 ≥ 及格线才完成），学员端显示完成清单与进度 |
| 课堂签到（v0.0.3 / v0.0.9 增强） | 教师发起 4 位签到码（1–60 分钟）、手势（3×3 九宫格 4–9 个不重复点，至少 4 点）或定位（中心坐标 + 20–5000 米半径 + 地点名）签到；同班同时只保留一场进行中，发起新签到自动结束上一场；所有方式仍生成 4 位签到码 | `integration_signin.mode/gesture/radius_m/place_lat/place_lng/place_name`、`integration_signin_record.method/lat/lng/distance_m`；手势仅下发教师端与投屏端（学员接口不下发答案），定位服务端用 Haversine 校验距离并返回实际米数；学员班级页绘制手势 / 位置签到，首页与班级页展示进行中横幅；教师端出勤名单每 3 秒刷新并标注 `张三（手势）` / `李四（22m）`；倒计时结束自动关闭；仅 code 模式生成签到二维码 |
| 随机分组（v0.0.9） | 教师按组数（2–20 且 ≤ 学员人数）或每组人数（2–20）随机分组，可填写标题；可删除历史分组记录 | `integration_group_set` 保存最近 5 次分组快照；`crypto.randomInt` + Fisher–Yates 洗牌后轮流分配，组间人数差 ≤1；学员班级页「我的分组」高亮自己所在组与成员；教师端展示最新分组与最近记录 |
| 随机选人 | 按班级成员随机抽取 1–5 人 | 结果写入学情事件并在教师端展示 |
| 二维码签到 | 教师签到面板展示签到二维码，学员扫一扫直达并自动签到 | 二维码编码 `${PUBLIC_HUB_URL}/?signin=CODE`；已登录学员打开即自动签到，未登录者登录后自动签到；原签到码输入方式保留 |
| 随堂测验 2.0（v0.0.10） | 支持**单选 / 多选 / 判断**三种题型；教师可手动出题，也可从**班级题库**随机抽题（手动出题与抽题可叠加）；支持**选项乱序**（按 `quizId:userId:qIndex` 确定性洗牌，同人刷新稳定、不同人排列不同）与**多次作答取最高分**（1 / 2 / 3 / 5 次或不限次数）；学员可重答并查看每次成绩，停止作答（次数用尽或教师结束）后按规范顺序展示正确答案、你的选择与解析 | `integration_question`（班级题库）、`integration_quiz`（v0.0.10 加 `max_attempts` 默认 1、`shuffle_options` 默认 0）、`integration_quiz_attempt`（每次作答明细，唯一键 `quiz_id+user_id+attempt_no`）与 `integration_quiz_submission`（最高分答卷摘要）；抽题用 `crypto.randomInt` + Fisher–Yates 并保存试卷快照，后续改题库不影响已发布测验；作答期绝不下发答案 / 解析，停止作答后才恢复规范顺序并下发；发布自动生成「测验及格：标题」任务点，最高分达到及格线即完成；可结束 / 重新开放；有答卷时不可删除；仅支持全新结构（旧单次答卷不再回填兼容，需重建） |
| 随堂测验逐题分析与错题本（v0.0.20） | 教师端每个随堂测验行新增「逐题分析」：按每位学员最高分答卷展示每题正确率、答对 / 答错人数、选项人数与占比、答错学员姓名、标准答案与解析；学员端新增错题本：跨随堂测验与正式考试汇总客观错题，同题去重合并并显示共错次数与最近来源，仍可重答的测验只提示待解锁数量，不提前泄题 | 无新增表 / 迁移 / 环境变量，全部从现有答卷实时计算；`GET /api/teacher/quizzes/:id/analysis`（教师本人班级）与 `GET /api/student/wrong-book`（仅本人）；错题本项按「题型 + 题干 + 选项 + 标准答案」去重，`sources` 按时间倒序且同秒时最近来源在前；首页侧栏入口卡；详见 `docs/quiz-analysis-wrong-book-acceptance.md` |
| 错题本知识点归类与已掌握标记（v0.0.21） | 题库编辑器、随堂测验 / 正式考试手动题新增选填知识点（≤40 字），题库抽题与题库选题自动带入试卷快照；旧快照按题型 + 题干 + 选项回查当前班级题库；教师逐题分析展示知识点标签；学员错题本新增学习状态（全部 / 待攻克 / 已掌握）与知识点筛选胶囊、已掌握卡片变绿收后、可重新标记待攻克 | 新增 `integration_wrong_mastery` 表（第 29 张集成表）与 `integration_question.knowledge_point` 幂等迁移，无新增环境变量；`PATCH /api/student/wrong-book/:id/mastery` 仅学员本人操作已解锁错题并返回完整错题本；掌握后更晚再错自动回到待攻克；详见 `docs/wrong-book-mastery-kp-acceptance.md` |
| 错题重练组卷与导出（v0.0.22） | 错题本新增「重练与导出」卡片（组一套重练卷 / 导出当前筛选 CSV）与「最近重练」；组卷弹窗可选待攻克 / 全部错题、知识点与题量（5 / 10 / 全部，最多 30 道）；独立重练页 `#/student/wrong-practice/<id>` 整宽大选项作答、进度提示、未答完拦截、交卷即判分、逐题复盘、答对题一键标为已掌握；错题本 / 重练卷 CSV 均带 UTF-8 BOM | 新增 `integration_wrong_practice` 表（第 30 张集成表），无新增环境变量、不改测验 / 考试判分规则；组卷前不下发正确答案 / 解析 / 上次作答；重练卷只属于创建者本人，其他学员 404、教师 401 / 403；重练成绩独立于课程成绩与任务点；详见 `docs/wrong-practice-export-acceptance.md` |
| 错题本闭环与薄弱知识点趋势（v0.0.23） | 新增 `integration_wrong_removal`（第 31 张集成表）；错题卡可「移除这道题」、重练记录每页 5 套分页 / 独立删除；学员错题本「知识点掌握进度」与教师「薄弱知识点」卡展示答对率进度条、趋势标签、累计错题 / 出错学员 | 趋势按测评事件计算（随堂测验取最高分一次、正式考试取最高已批改一次，同卷同知识点合并），阈值 ±10%，不足 6 次显示首次统计；不返回题干 / 选项 / 答案；`summary.removed` 统计隐藏错题；详见 `docs/wrongbook-closure-weak-kp-acceptance.md` |
| 随堂测验填空 / 计算（v0.0.26） | 随堂测验支持单选 / 多选 / 判断 / 填空 / 计算五种题型；手动出题与题库随机抽题均可用（编程题只用于正式考试）；填空可填 1–5 个可接受答案、忽略大小写与多余空格，计算题可设允许误差（默认 0.01），两者本地自动判分；学员保留原始作答大小写，复盘与教师逐题分析展示正确答案 / 答错名单；AI 自定义出题按行支持填空（`答案：H2O | 水`）与计算（`答案：5 误差：0.1`） | 无新增表 / 迁移 / 环境变量；错题本口径仍只收单选 / 多选 / 判断；知识点趋势自动纳入随堂测验新题型；详见 `docs/v26-quiz-fill-calc-acceptance.md` |
| 条件分段评语模板（v0.0.27） | 教师 AI 批量评分评语模板支持按分数分段：`[分数>=90]` / `[60<=分数<90]` / `[分数<60]` / `[及格]` / `[不及格]`，支持 `且 / 或` 与全角 `≥ ≤` / `【…】`，`[其他]` 兜底；条件从上到下首次命中，共同文字写在最前面；提案卡片展示模板与命中预览，确认后逐人渲染姓名写入；非法条件 / 未命中无兜底 / 重复兜底 / 超 1200 字给中文提示且不生成动作 | 无新增表 / 迁移 / 环境变量；`renderCommentTemplate` 扩展为 `renderCommentTemplateDetailed` + `validateCommentTemplate`；「评语模板」后的文字不参与作业 / 分数 / 范围解析；学员端教师评语 `white-space: pre-wrap` 保留多行；详见 `docs/v27-comment-template-conditions-acceptance.md` |
| 编程题代码沙箱自动评测（v0.0.28） | 正式考试编程题支持 Python 3 / JavaScript（Node 22）/ C（GCC）/ C++（G++）；每题最多 6 组测试用例（输入 + 期望输出），可设每组限时 200–5000 ms、内存 32–512 MB；带测试用例的编程题交卷即由本地代码沙箱自动评测并按通过组数占比给分；未配置用例的编程题与旧试卷继续人工阅卷；学员题面不泄露测试用例与参考答案，复盘展示代码、逐组状态与错误提示；教师阅卷弹窗展示自动评测摘要与测试用例 | 新增 `integration/server/src/code-sandbox.js`；`integration_exam_submission` 幂等新增 `code_results_json` 列（无新增表 / 环境变量）；题库编程题 `answer` 存储 JSON 配置，旧字符串兼容；沙箱限制：独立临时目录、受限 env、逐组超时杀进程组、64KB 输出上限、编译 10 秒超时、可用时 `prlimit` 限地址空间 / 文件 / 句柄 / CPU；镜像补 `python3 g++ util-linux util-linux-misc`；详见 `docs/v28-code-sandbox-acceptance.md` |
| AI 自定义出题扩展到编程题（v0.0.29） | 教师自定义出题按行支持编程题：语言（Python / JavaScript / C / C++）、最多 6 组测试用例（`输入 => 输出` 或 `输入：…，输出：…`，支持 `\n` / `\t` 转义与空输入）、限时 200–5000 ms、内存 32–512 MB、可为空的参考答案与解析；非法语言 / 格式错误 / 缺期望输出 / 越界 / 超 6 组给中文原因且不生成动作；含编程题或明确正式考试时生成正式考试草稿提案 `create_exam_draft`（均分 100、及格线 / 次数 / 乱序 / 绑定任务点规则解析，卡片展示题型分布与编程题评测摘要），无编程题仍生成随堂测验草稿；教师确认后才写库（`integration_exam` 草稿、客观题同步 SurveyKing、任务点与 `exam_create` 事件） | 无新增表 / 数据库迁移 / 环境变量；`integration_ai_action.action_type` 增加 `create_exam_draft`；编程题只用于正式考试；确认时复用 `normalizeExamQuestions` 与 `bankQuestionToExamInput`，修复计算题 `answer` 对象 `{value, tolerance}` 转考试题出现 `NaN` 的问题；详见 `docs/v29-ai-code-question-acceptance.md` |
| 题库难度与抽题筛选（v0.0.30） | 班级题库与正式考试题目支持难度标注（`easy` 简单 / `medium` 中等 / `hard` 困难，旧题默认中等），题库编辑器可选难度、题库列表 / 考试手动题 / 教师试卷展示难度标签；正式考试「随机抽题」可限定知识点与难度，各题型匹配数量实时更新、无匹配自动禁用，抽题提示展示筛选条件与合计；空白手动题块自动忽略，方便只做随机抽题建卷 | 无新增表 / 环境变量；`integration_question` 幂等新增 `difficulty VARCHAR(12) DEFAULT 'medium'`；`drawRules[]` 支持可选 `knowledgePoint`（≤40 字）与 `difficulty`（含中文别名 / all）；抽中题目快照保留 `difficulty`，`exam_create` 事件记录筛选规则；非法难度 / 超长知识点 / 候选不足给中文 400；详见 `docs/v30-exam-draw-filters-acceptance.md` |
| 全面检查与体验收口（v0.1.0） | 合并 5 处 CSV 导出为统一 `sendCsvDownload`；健康检查返回 `version`；隐藏 `X-Powered-By`，统一 nosniff / Referrer-Policy / X-Frame-Options；500 不泄露内部异常；前端合并 `LETTERS / TYPE_LABEL` 常量、删除死函数；字号 / 触控目标与助手欢迎区减负 | 无新增表 / 迁移 / 环境变量；`integration/server/package.json` 与引擎版本对齐 `0.1.0`；详见 `docs/v010-audit-polish.md` |
| 外部生态替换与全站复查（v0.1.1） | 自写 Markdown 解析替换为 `marked + DOMPurify`（本地 vendor，含 LICENSE）；5 条 CSV 导出改用 `csv-stringify`；安全响应头改用 `helmet`（严格 CSP）；Cookie / `Content-Disposition` 改用 `cookie` / `content-disposition`；封面 `onerror` 改捕获阶段监听 | 新增 npm 依赖 `helmet / csv-stringify / cookie / content-disposition`；前端新增 `integration/web/vendor/`（无需构建）；无新增表 / 迁移 / 环境变量；版本对齐 `0.1.1`；详见 `docs/v011-ecosystem-replace.md` |
| 深度生态替换（v0.1.2） | 会话 JWT、dayjs 时间、geolib 距离、seedrandom 洗牌、三端 SSE 统一 eventsource-parser、sanitize-filename 文件名、compression gzip、登录限流 | 新增服务器依赖 `jsonwebtoken / dayjs / geolib / seedrandom / sanitize-filename / compression / express-rate-limit / eventsource-parser`；引擎仅 `eventsource-parser` 一个依赖（需 `npm install --omit=dev`）；前端新增本地 vendor `dayjs` + `eventsource-parser`（ES Module）；无新增表 / 迁移 / 环境变量；版本对齐 `0.1.2`；详见 `docs/v012-deep-ecosystem.md` |
| 全仓开源生态深挖（v0.18.0） | hub 升级 Express 5.3.0 并剥离 126 处手写 `asyncH`；multer `defParamCharset: utf8` 删除 `decodeUploadName`；`mime-types` 替手写 MIME 映射；`nanoid` 替手写随机码；AI 引擎 Express 5 化；前端 vendor `OrbitControls` / `seedrandom` / `escape-html` 并删除零引用旧 `star-map.js`；3D 帧间隔 dt 钳 ≥0 | 新增依赖 `mime-types / nanoid`，AI 引擎新增 `express`，hub `express` 4→5；前端新增/更新本地 vendor（含 LICENSE）并更新 SW `studyflow-v0.18.0-1`；无新增表 / 环境变量 / 业务接口变更；详见 `docs/v018-ecosystem-audit.md` |
| 前端能力生态升级（v0.19.0） | TensorFlow.js 4.22.0 替换 `dl-toolbox.js` 手写 MLP 前向 / 反向 / 优化器（真实梯度下降与决策边界）；CodeMirror 6 替换编程题作答与教师参考答案 textarea（语法高亮 / 自动缩进 / 实时同步）；highlight.js 高亮课程代码与 AI 回答代码；ECharts 6.1.0 为学员 / 教师分析页新增章节雷达、状态环形图、章节掌握率与学员进度对比图 | 前端新增本地 vendor `tf.min.js` / `highlight.min.js` / `echarts.min.js` / `codemirror.bundle.js`（均含 LICENSE）与 `charts.js`，SW `studyflow-v0.19.0-1`（30 条预缓存）；保持严格 CSP `script-src 'self'`；无新增表 / 迁移 / 环境变量；服务端与 AI 引擎仅版本号对齐 `0.19.0`；详见 `docs/v019-frontend-ecosystem.md` |
| 深度学习课程深造（v0.20.0） | KaTeX 0.19.4 排版课程与 AI 数学公式（支持 `$…$` / `$$…$$` / `\(…\)` / `\[…\]`），深度学习核心课 15 处公式升级；新增 `POST /api/learn/run-code` + `runCodePractice`，课程代码块弹窗内 CodeMirror 编辑 / 语言切换 / 标准输入 / 实时 stdout·stderr，游客登录守卫与 20 次/分钟限频；Three.js r160 官方 EffectComposer + UnrealBloomPass + OutputPass 接入主页雕塑 / 星盘 / 3D 剧场（桌面启用、手机 0 addon，透明画布 alpha 补丁） | 新增前端 vendor `katex/`、`three-addons/`、`sf-postfx.js`；服务端 `code-sandbox.js` 新增 `captureOutput` / `runCodePractice` 与沙箱单线程 BLAS env；生产容器新增 Alpine `py3-numpy` 2.5.5；SW `studyflow-v0.20.0-1`（64 条预缓存）；无新增表 / 迁移 / 环境变量；版本对齐 `0.20.0`；详见 `docs/v020-study-deepening.md` |
| AI 导师课程知识库检索（v0.21.0） | 新增 `src/course-search.js`：MiniSearch 7.3.0 索引 `builtin-courses.js` 4 门课 118 片段（中文二元分词 / 英文与代码标识符子词 / 停用词 / 字段加权）；`buildStudentTutorBlock` 把与问题相关的 1~3 段原文（≤1600 字）注入 AI 上下文，追问沿用上一轮问题、聚焦课时兜底；SSE `meta.references` 与助手消息 `meta.references` 下发并落库；前端气泡下方「参考课程原文」卡片（第几课 / 小节 / 摘要，桌面自适应列 / 手机单列）点击 `?sec=` 定位并高亮课时小节 | 新增 `minisearch@^7.3.0` 依赖与 `test/course-search.test.js`；AI 引擎 `MAX_CONTEXT_CHARS` 14000→15500、`npm test` 改直接执行 `node test/engine.test.js`；前端 `app.js` 引用卡片 + 课时锚点 `data-learn-anchor` / `.is-cited` + 路由允许 `?sec=`；SW `studyflow-v0.21.0-2`；无新增表 / 迁移 / 环境变量；版本对齐 `0.21.0`；详见 `docs/v021-course-rag.md` |
| 全新 schema 与去兼容（v0.1.3） | 删除全部旧库迁移 / ALTER / 回填代码，合并最终 DDL；新增 `integration_schema_meta`（schema_version=1）旧库启动拒绝；删除旧 `userId` 阅卷、旧测验 submission 回退、旧路径入口、双字段兼容；清理 `xuexitong` 旧名；补生产密钥守卫、API JSON 错误契约、SIGTERM 优雅退出、health.schemaVersion | 无新增依赖 / 环境变量；数据库只支持全新结构（旧部署需备份后清空 `integration_*` + `learn_event` 重建）；本地库已按全新 DDL 重建并恢复 1223 行演示数据；`deploy/docker-compose.yml` 强制 `INTEGRATION_SESSION_SECRET`；详见 `docs/v013-fresh-schema.md` |
| 许可证合规收口（v0.1.4） | 复核 8 项许可证清单；PlayEdu 4 处本地构建改动补 `MODIFIED` 备注；kkFileView 默认通过 `KK_PROHIBIT` 禁用全部 CAD 扩展名（规避 aspose-cad 商用授权）；部署预检加断言并用 `.env.example` 校验全 profile compose 配置 | 无运行时依赖 / 表结构变更；新增可选环境变量 `KKFILEVIEW_PROHIBIT`（默认已含 CAD 扩展名，仅已购授权可移除）；版本号对齐 `0.1.4`；详见 `docs/v014-license-compliance.md` |
| 生产部署与中转网关（v0.2.0） | 新增 `gateway-http`（relay profile，根域 `${SITE_DOMAIN}` 主入口）；修复官方 SurveyKing 镜像必须 `PROFILE=mysql` + `SK_DATABASE_INITIALIZED=true`；compose 内部端口支持仅绑定 `127.0.0.1`；版本对齐 `0.2.0` | 无表结构 / 依赖变更；详见 `docs/v020-production-deploy.md` |
| 审计收口与可靠性（v0.0.25） | SurveyKing MySQL 初始化改为幂等（已有表跳过，`--force` 才重建）；新题型校验复用共享 helper，`mapExam` 单次解析题目；AI 自定义出题标题 / 规则只取「题目：」前文本，事件区分 `drawnFromBank` 与 `customQuestions`；前端题型标签统一 | 无新增表 / 环境变量 / 判分规则变化；`scripts/init-surveyking-mysql.py` 新增 `--force`；生产 nginx 80 端口已知子域跳自身 HTTPS；详见 `docs/v25-audit-hardening.md` |
| 正式考试新题型与教师 AI 动作扩展（v0.0.24） | 题库与正式考试支持填空题、计算题、编程题：填空可填 1–5 个可接受答案、计算题可设允许误差（默认 0.01）、编程题提交代码文本由教师人工阅卷；教师助手支持评语模板 `{name}/{score}/{title}` 逐人生成评语，以及按「1. 单选：题干 A. 选项 B. 选项 答案：X」格式逐行出题生成小测草稿 | 无新增表 / 环境变量；SurveyKing 只负责单选 / 多选 / 判断，填空 / 计算本地判分并入客观分，编程 / 简答并入主观分；`mapExam` 增加 `fillCount / calcCount / codeCount / manualCount`；错题本仍只收选择题；生产化见 `deploy/` 与 `scripts/{backup-local.sh,verify-docker-deploy.py,init-surveyking-mysql.py}`；详见 `docs/v24-exam-types-ai-production-acceptance.md` |
| 作业（v0.0.5 / v0.0.11 附件） | 教师发布作业（标题、要求、关联课程、及格线、可选截止时间、最多 3 个参考附件），学员文字 + 附件或仅附件提交，教师逐份批改打分并写评语、可下载学员附件 | `integration_homework` / `integration_homework_submission` / `integration_file`；发布自动生成「作业及格：标题」任务点；批改前可反复重交，批改后锁定；达到及格线自动完成任务点，改分后任务点实时联动；可结束 / 重新开放；已有提交不可删除 |
| 作业附件（v0.0.11） | 教师发布作业可带参考附件，学员提交可带作答附件；作业要求、学员重交表单与教师批改弹窗均展示附件 chips 并可点击下载；重交不选新附件保留原附件、选择新附件整体替换 | `integration_file`（`kind=homework_ref/homework_submission`、`user_id` 区分学员）；限制：单次最多 3 个，单个 ≤10MB、合计 ≤20MB；白名单 `.pdf/.doc/.docx/.xls/.xlsx/.ppt/.pptx/.txt/.md/.csv/.zip/.rar/.7z/.png/.jpg/.jpeg/.webp/.gif`；落盘随机 32 位名称（`UPLOAD_DIR`，默认 `integration/server/uploads`），原文件名仅存库；`GET /api/files/:id` 鉴权下载（教师需班级归属，学员仅可下载本班参考附件与自己的提交附件）；删除无提交作业清理参考附件，替换 / 删除清理旧文件 |
| 课堂投票（v0.0.5 / v0.0.8 匿名） | 教师发起单选投票（2–6 个选项），可选「匿名投票」；学员一人一票，投完即时看到各选项票数与占比 | `integration_poll`（v0.0.8 加 `anonymous`）/ `integration_poll_vote`；实名投票返回 `myVote` 与「我的选择」；匿名投票不返回 `myVote`、不显示「我的选择」，接口与学情事件不记录 / 暴露投票人所选选项；可结束 / 重新开放；已有票不可删除 |
| 主题讨论（v0.0.5 / v0.0.8 增强） | 师生都可在班级内发起话题与回复；支持点赞 / 取消点赞，教师可置顶 / 设为精华，可删除整帖（级联删回复与点赞） | `integration_discussion`（v0.0.8 加 `pinned`、`essence`）/ `integration_discussion_reply` / `integration_discussion_like`；点赞按 `liker_role + user_id` 隔离教师与学员 ID 空间；列表按置顶 → 精华 → 最新排序，展示置顶 / 精华标签与点赞数 |
| 课堂抢答（v0.0.8） | 教师发起抢答题目（同时只保留一场进行中），学员点击「抢答！」按提交顺序获得名次，可查看历史名次；教师端实时榜单每 2 秒刷新并可结束抢答 | `integration_rush` / `integration_rush_response`；事务 `SELECT ... FOR UPDATE` 串行取号，唯一键兜底同名次；重复抢答幂等返回原名次；已结束抢答不可作答；有参与记录禁删；学员工作台顶部与班级页展示进行中抢答，首页横幅可直接抢答 |
| 课堂投屏只读端（v0.0.8 / v0.0.9 增强） | 教师班级页「课堂投屏 ↗」打开免登录只读大屏，展示进行中签到（签到码 / 手势九宫格 / 定位地点与半径）与出勤、实时抢答榜、最新投票（匿名标记）、随堂测验统计与置顶 / 精华讨论 | 路由 `/#/screen/<班级 id>?key=<班级码>`，前端在登录校验前拦截；公开接口 `GET /api/screen/:classId?key=CODE` 校验班级码（大小写不敏感），响应不包含班级码、成员隐私字段、手势答案（仅手势模式给教师 / 投屏端）与定位中心坐标；每 2 秒轮询刷新，1440×900 一屏完整、390px 无溢出 |
| 正式考试（v0.0.6） | 教师建卷（单选 / 多选 / 判断，解析与分值）、发布 / 结束 / 重发、成绩统计、标准答案查看、重置重考；学员工作台内限时作答、自动交卷、即时出分与逐题复盘 | `integration_exam` / `integration_exam_attempt` / `integration_exam_submission`；建卷 / 发布 / 删除同步 SurveyKing 项目，学员交卷调 `POST /api/public/saveAnswer` 真实判分；可自动或补绑「考试及格」任务点；学员接口隐藏 `projectId`（教师成绩弹窗可见），未交卷不下发答案与解析 |
| 考试增强（v0.0.7） | 建卷新增简答题（人工阅卷，待批改 / 已评分）；作答页切屏监测（页面隐藏 / 失焦计数与提示）；教师阅卷逐题打分 / 改分并联动任务点；教师端成绩 CSV 导出（含未交卷 / 待批改 / 切屏次数 / 逐题得分） | 全简答考试完全本地托管（`project_id` 为空）；混合卷只把客观题提交 SurveyKing，简答题原文本地保存，`pending_grade=1` 时总分 = 客观题得分且不完成任务点，阅卷后回写总分 / 及格状态 / 任务点；待批改复盘隐藏参考答案与解析；切屏仅记录不强制交卷；详见 `docs/exam-subjective-integrity-acceptance.md` |
| 正式考试班级题库随机抽题（v0.0.19） | 新建考试可按单选 / 多选 / 判断分别设置抽题数量（0–50）与每题分值（1–100），实时显示抽题合计与合并总分；手动题与抽题可叠加，合计上限 50 题；考试列表与阅卷弹窗展示「题库抽题 N 道」 | `integration_exam` 新增 `bank_draw_count`（默认 0）；`POST /api/teacher/classes/:id/exams` 新增 `drawRules`（最多 3 条，题型仅 single / multiple / judge，同题型只允许一条非零规则，count 0 跳过、score 1–100 整数、合计 ≤50）；后端用 `crypto.randomInt` + Fisher–Yates 从班级题库无重复抽题并转换为标准题目（单选题写 `answer`，多选题映射各选项 `correct`），与手动题合并后统一校验并保存快照；题库不足 / 分值越界 / 规则重复 / 合计超限均返回 400 中文提示；详见 `docs/exam-bank-draw-acceptance.md` |
| 正式考试多次作答与选项乱序（v0.0.18） | 建卷可设最多作答次数（默认 1，0 = 不限，0–99）与选项乱序；学员在剩余次数内再考、查看每次作答记录与最高分；教师按学员分组逐次阅卷（`attemptId`）并可重置全部作答；统计 / CSV / 任务点 / 学情分析按最高已批改成绩口径 | `integration_exam.max_attempts / shuffle_options`、`integration_exam_attempt.attempt_no`、`integration_exam_submission` 改为每次作答一行（`id` 主键 + `attempt_no` + `(exam_id,user_id,attempt_no)` 唯一键，旧数据回填 `attempt_no=1`）；单选 / 多选按「考试 + 学员 + 次数 + 题号」确定性乱序（判断题除外）；有已批改记录取最高分（同分取较新），全部待批改展示最近一次并提示待批改次数；任一作答及格即完成考试任务点；详见 `docs/exam-retake-shuffle-acceptance.md` |
| 学情预警与综合成绩 | 教师班级页显示班级平均分、指标卡（任务点 / 签到 / 进度 / 考试平均分）与预警名单；学员行显示综合分、考试平均分与预警级别 | 班级有正式考试时：任务点 30% + 签到 20% + 课程进度 20% + 考试 30%；无考试时保留 40/30/30。考试平均分只统计已批改考试并折算百分制，纳入预警（<40 重点关注、<60 需要关注）；待批改不计入并在学员行标记「+待批改」 |
| 统一学情事件 | `learn_event` 表 | 记录登录、签到、建班、加人、绑课、任务点、随机选人、测验（含 v0.0.10 题库 `question_create / question_update / question_delete` 与 `quiz_submit` 的 `attemptNo / isBest / bestScore`）、作业（v0.0.11 `homework_create` / `homework_submit` 的 `attachmentCount`）、投票、讨论、考试（建卷 / 发布 / 结束 / 开始 / 交卷 / 阅卷 / 重置 / 删除）等事件，两个工作台都有动态流 |
| 工作台界面（v0.0.12） | 默认舒适阅读：正文 16px / 行高 1.75、次要文字 14px、卡片标题 22px、页面标题 38px；主按钮最小高 46px（登录 52px）、小按钮 38px、输入框 48px；`:focus-visible` 焦点环与 `prefers-reduced-motion` | 教师班级页 4 项概览 + 三页签「教学与作业 / 课堂互动 / 学员与学情」，学员班级页三页签「学习与作业 / 课堂互动 / 签到与提示」；卡片保留原事件绑定，按 `data-panel-card` / `data-panel-order` 归位并移除源网格；页签用 `sessionStorage` 记忆（`xt-tab-teacher-<id>` / `xt-tab-student-<id>`），支持 `aria-selected` 与左右方向键；进行中签到横幅固定在三页签上方；测验提交栏改文档流；手机 390px 无横向溢出，附件文件名换行显示；投屏端维持高密度，仅基础字号 15px |
| AI 助手（v0.0.13；v0.0.15 起由 StudyFlow 引擎驱动；v0.0.16 教师端支持动作提案；v0.0.17 免费模型池自动轮换） | 学员 / 教师登录后从顶栏「AI 助手」或首页入口进入 `/#/assistant`：多会话列表 / 新建 / 删除、回答范围（全部班级或指定班级）、4 个快捷提问、流式逐字回答、marked + DOMPurify Markdown、停止生成、演示 / 离线状态 | `integration_ai_conversation` / `integration_ai_message`；上下文由薄层按当前登录账号实时聚合（学员只读自己的课程 / 任务点 / 待交作业 / 待做测验 / 未交卷考试 / 成绩；教师只读自己班级的概览、预警学员、待批改与测验统计），截断 7500 字后作为 `platformContext` 传给 StudyFlow 引擎；会话归属按 `(user_role,user_id)` 校验，跨账号 / 跨角色返回 404；上下文校验班级归属，越权 403；SSE 透传上游 `delta` 与模型事件 `model / switched / attempts`，客户端断开即中止上游并保存已生成内容；`meta.model` 落库实际回答模型（刷新后保留）；助手离线时明确报错不假装回答；免费模型池状态显示「免费模型池在线 · 模型名」与当前可用 / 总数，移动端徽标可换行不溢出 |
| AI 教师动作提案（v0.0.16；v0.0.29 增加正式考试草稿） | 教师助手识别写操作指令：代发学情提醒（指定学员 / 预警学员 / 全班）、作业批量评分（仅待批改 / 全部提交，支持固定评语、`{name}/{score}/{title}` 与 v0.0.27 条件分段评语模板）、按班级题库或自定义题目拟随堂测验草稿、v0.0.29 含编程题或明确正式考试时拟正式考试草稿（`create_exam_draft`）；先展示待确认卡片，教师核对后点「确认执行」才写库，取消或 24 小时过期不产生任何改动 | 新增 `integration_ai_action`（第 28 张集成表，状态 `pending / executing / executed / cancelled / failed / expired`）；动作只由教师触发、仅本人可确认 / 取消；`POST /api/assistant/actions/:id/confirm` 原子流转执行并返回结果与 `#/teacher/class/<id>` 链接，`POST /api/assistant/actions/:id/cancel` 幂等取消；卡片与接口只返回 `mapAiAction`，不下发 `payload_json` 中的题目答案等内部数据；执行后写对应业务事件（`viaAssistant / actionId`）；小测草稿初始 `closed`，教师「重新开放」时才补建「测验及格」任务点；删除会话同步清理动作 |
| 作业批量评分（v0.0.14） | 教师批改弹窗勾选多份已提交作业（默认仅勾未批改），全选 / 半选同步；填写统一分数（0–100 整数）与统一评语后确认批量批改 | `POST /api/teacher/homeworks/:id/grade-batch`；校验班级归属、`userIds` 1–200 且均已提交、分数 0–100 整数、评语 ≤500 字；批量更新 `score / comment / graded_at` 并让任务点实时联动，写 `homework_grade_batch` 事件；前端成功后关闭弹窗并刷新班级页 |
| 成绩汇总导出（v0.0.14） | 教师班级页作业卡、正式考试卡各有一个「成绩汇总 CSV」入口，一次导出整班所有作业 / 所有正式考试的横向汇总表 | `GET /api/teacher/classes/:id/homeworks/export.csv`（姓名 / 邮箱 × 各作业：未提交 / 待批改 / N（及格/未及格）+ 已批改 x/y + 作业平均分）；`GET /api/teacher/classes/:id/exams-summary.csv`（姓名 / 邮箱 × 各考试：未交卷 / 待批改（客观题 N 分）/ N / 满分（及格/未及格）+ 已交卷 x/y + 平均分；无考试 400）；UTF-8 BOM + CRLF，中文附件名，学生顺序按姓名 / 邮箱稳定排序 |
| 学情提醒（v0.0.14） | 教师班级页「学情预警」卡显示最近提醒与已读状态，可「提醒预警学员（N）」或对单个预警学员发提醒；自定义 ≤300 字，留空按该生预警原因自动生成；学员首页「老师提醒」卡未读优先展示，可单条「知道了」或「全部已读」 | `integration_reminder`（第 27 张集成表）；`POST /api/teacher/classes/:id/reminders`（`allRisk` 或 `userIds`，校验本班成员）、`POST /api/student/reminders/read-all`、`POST /api/student/reminders/:id/read`（本人校验、跨人 404、幂等）；发送写 `reminder_send` 事件；未读提醒注入学生 AI 助手上下文（最多 5 条）；学生侧教师名统一显示「任课老师」 |
| 正式考试题库选题（v0.0.14） | 新建正式考试弹窗新增「从班级题库选题」面板，展示题量、多选 / 全选 / 清空，一次加入多题并自动预填题型、题干、选项、正确答案与解析（单选 / 多选 / 判断） | 复用班级题库接口 `GET/POST/PUT/DELETE /api/teacher/classes/:id/questions`；建卷仍走 `POST /api/teacher/classes/:id/exams`（全简答本地托管，混合卷客观题交 SurveyKing），加入后可继续改分值、题干与解析 |
| 媒体代理 | `/api/media/:rid` | 由服务端从 S3 读取封面/图片再返回浏览器，避免跨域与暴露 S3 地址 |

## 目录

```
integration/
├── server/
│   ├── src/index.js        # Express 服务：建表 + 会话 + 全部 API + SurveyKing 客户端 + 静态托管
│   ├── Dockerfile          # node:22-alpine，compose core profile 用
│   ├── package.json        # 依赖 express、mysql2、qrcode、multer（v0.0.11）
│   ├── package-lock.json
│   └── uploads/            # 运行时目录（作业附件落盘，已 .gitignore；可由 UPLOAD_DIR 覆盖）
└── web/
    ├── index.html
    ├── app.css             # 纸感浅色主题（松烟墨绿 + 米纸底色 + 琥珀点缀）
    └── app.js              # hash 路由：登录 / 学员工作台 / 班级空间 / 测验 / 作业 / 正式考试 / 教师工作台 / 班级管理 / AI 助手（#/assistant）
```

## 数据表（自动建表，位于 playedu 库）

- `integration_class`（班级：name、term、teacher_id、invite_code）
- `integration_class_member`（班级成员）
- `integration_class_course`（班级 ↔ PlayEdu 课程）
- `integration_task_point`（class_id、course_id、source=playedu_hour / playedu_course / integration_quiz / integration_homework / integration_exam、source_id、title）
- `integration_question`（v0.0.10 班级题库：class_id、teacher_id、type=single/multiple/judge/fill/calc/code、stem、options JSON、answer JSON、analysis、knowledge_point（v0.0.21）、difficulty（v0.0.30，easy/medium/hard，旧题默认 medium）、created_at、updated_at）
- `integration_quiz`（随堂测验：class_id、course_id、teacher_id、title、pass_score、questions JSON、status；v0.0.10 新增 max_attempts 默认 1（0=不限）、shuffle_options 默认 0）
- `integration_quiz_attempt`（v0.0.10 每次作答明细：quiz_id、user_id、attempt_no、answers JSON、score、correct_count、total_count、submitted_at，唯一键 quiz_id+user_id+attempt_no）
- `integration_quiz_submission`（测验最高分答卷摘要：quiz_id、user_id、answers JSON、score、correct_count、total_count、submitted_at）
- `integration_homework`（作业：class_id、course_id、teacher_id、title、content、deadline NULL、pass_score、status）
- `integration_homework_submission`（作业提交：homework_id、user_id、content、submitted_at、score NULL、comment NULL、graded_at NULL，主键 homework_id+user_id）
- `integration_file`（v0.0.11 作业附件元数据：class_id、homework_id、uploader_role=teacher/student、uploader_id、user_id NULL（学员提交归属；教师参考 NULL）、kind=homework_ref/homework_submission、original_name、mime_type、size、storage_name UNIQUE、created_at；索引 homework_id+kind / homework_id+user_id）
- `integration_exam`（正式考试：class_id、course_id、teacher_id、title、description、project_id NULL UNIQUE（全简答为 NULL）、questions JSON（含 referenceAnswer 简答题）、question_count、total_score、pass_score、duration_min、start_at、end_at、status=draft/published/closed、v0.0.18 新增 max_attempts（默认 1，0 = 不限）与 shuffle_options、v0.0.19 新增 bank_draw_count（本次建卷从题库随机抽出的题数，默认 0））
- `integration_exam_attempt`（考试计时：exam_id、user_id、v0.0.18 新增 attempt_no、started_at、expires_at NULL、switch_count 切屏次数，主键 exam_id+user_id）
- `integration_exam_submission`（考试成绩：v0.0.18 改为每次作答一行——id 自增主键、exam_id、user_id、attempt_no、class_id、answer_id、score、objective_score、subjective_score、pending_grade、total_score、passed、answers_json、detail_json、code_results_json（v0.0.28 编程题代码沙箱逐题评测结果）、duration_sec、switch_count、submitted_at、graded_at NULL、graded_by NULL，唯一键 exam_id+user_id+attempt_no）
- `integration_poll`（课堂投票：class_id、teacher_id、question、options JSON、status、anonymous）
- `integration_poll_vote`（投票记录：poll_id、user_id、option_index、voted_at，主键 poll_id+user_id）
- `integration_discussion`（主题讨论：class_id、user_id、author_role=teacher/student、title、content、pinned、essence）
- `integration_discussion_reply`（讨论回复：discussion_id、user_id、author_role、content）
- `integration_discussion_like`（讨论点赞：discussion_id、liker_role=student/teacher、user_id、created_at，主键 discussion_id+liker_role+user_id）
- `integration_rush`（课堂抢答：class_id、teacher_id、question、status=open/closed、created_at、closed_at）
- `integration_rush_response`（抢答记录：rush_id、user_id、rank_no、responded_at，主键 rush_id+user_id，唯一键 rush_id+rank_no）
- `integration_signin`（班级签到：code、mode=code/gesture/location、gesture 点序如 `0-1-4-7`、radius_m、place_lat、place_lng、place_name、duration_min、status、expires_at）
- `integration_signin_record`（签到记录：signin_id、user_id、method=code/gesture/location、lat、lng、distance_m、signed_at，PK signin_id+user_id）
- `integration_group_set`（随机分组快照：class_id、teacher_id、title、group_count、groups_json JSON、created_at）
- `integration_ai_conversation`（v0.0.13 AI 会话：user_id、user_role=student/teacher、title、class_id NULL、created_at、updated_at；索引 user_role+user_id+updated_at）
- `integration_ai_message`（v0.0.13 AI 消息：conversation_id、role=user/assistant、content MEDIUMTEXT、meta JSON（mock/model/contextLabel/aborted/error）、created_at；索引 conversation_id+id）
- `integration_reminder`（v0.0.14 学情提醒：class_id、student_id、teacher_id、message VARCHAR(500)、read_at NULL、created_at；索引 `idx_rem_student(student_id, read_at, created_at)` / `idx_rem_class(class_id, created_at)`）
- `integration_ai_action`（v0.0.16 AI 教师动作提案：conversation_id、user_id、user_role=teacher、class_id、action_type=remind_students/grade_homework_batch/create_quiz_draft/create_exam_draft（v0.0.29）、summary、details_json JSON、payload_json JSON、status、result_json JSON、expires_at、executed_at、created_at、updated_at；索引 `idx_ai_action_conv(conversation_id, id)` / `idx_ai_action_owner(user_role, user_id, status)`）
- `learn_event`（tenant_id、class_id、course_id、user_id、actor_role、event_type、payload JSON、occurred_at）

> 共 31 张 `integration_*` 表 + `learn_event`，均在服务启动时 `CREATE TABLE IF NOT EXISTS` 自动建好；其中 v0.0.13 新增 `integration_ai_conversation` / `integration_ai_message`，v0.0.14 新增 `integration_reminder`，v0.0.16 新增 `integration_ai_action`，v0.0.21 新增 `integration_wrong_mastery`，v0.0.22 新增 `integration_wrong_practice`，v0.0.23 新增 `integration_wrong_removal`；`integration_poll.anonymous`、`integration_discussion.pinned / essence`、v0.0.9 的签到方式 / 定位字段与 `integration_group_set`、v0.0.10 的题库 / 作答明细表与 `integration_quiz.max_attempts / shuffle_options`、旧答卷回填、v0.0.11 的 `integration_file` 均通过幂等迁移建好。

## API 一览

| 方法 | 路径 | 角色 | 说明 |
|---|---|---|---|
| POST | `/api/auth/login` | 公开 | 登录（复用 PlayEdu 账号），写 `hub_session` Cookie |
| POST | `/api/auth/logout` | 已登录 | 退出 |
| GET | `/api/me` | 已登录 | 当前用户与站点链接 |
| GET | `/api/health` | 公开 | 健康检查；v0.0.28 起含 `codeSandbox` 语言可用性摘要 |
| GET | `/api/code-languages` | 教师 | v0.0.28 代码沙箱语言列表（`available / reason`）与限制常量（`testMax / sourceMax / ioMax / timeMin / timeMax / memoryMin / memoryMax / compileTimeoutMs / outputBytes`） |
| GET | `/api/assistant/status` | 已登录 | AI 助手状态：`{ assistant: { name, engine: 'StudyFlow', online, mock, configured, mode, model, pool } }`；`mode` 为 `mock / free-pool / single`，`pool` 为 `{ enabled, total, available, cooling, activeModel }`（v0.0.17；5 秒缓存，不暴露密钥；仅在引擎在线且演示模式 / 真实模型已配置时 `online: true`） |
| GET | `/api/assistant/conversations` | 已登录 | 当前账号最近 30 条会话（含 `className / messageCount / createdAt / updatedAt`） |
| POST | `/api/assistant/conversations` | 已登录 | 新建会话：`{ title?, classId? }`；`classId` 必须是当前账号可见班级（学员须在班、教师须为班级创建者），否则 403 |
| GET | `/api/assistant/conversations/:id` | 已登录 | 会话详情与会话内消息（仅本人可见，跨账号 / 跨角色 404） |
| PATCH | `/api/assistant/conversations/:id` | 已登录 | 修改标题（最长 120 字）与回答范围 `classId`（`null` 表示全部班级） |
| DELETE | `/api/assistant/conversations/:id` | 已登录 | 删除会话及其全部消息、动作提案记录 |
| POST | `/api/assistant/conversations/:id/messages` | 已登录 | 发送提问（1–4000 字）→ SSE 流式返回：首帧 `meta`（`mock/model/online/contextLabel/className/classId/conversationTitle`，教师命中动作时附 `actionId / action`，动作绑定班级后 `classId / className / contextLabel` 同步为该班），随后逐块 `delta`，最后 `[DONE]`；首轮自动以提问前 26 字命名；StudyFlow 引擎离线或失败时发 `error` 帧；用户消息与助手回答落库；会话详情按 `meta.actionId` 合并动作最新状态；v0.0.27 起评语模板可含条件段落，提案 `details` 增加「评语预览」与命中条件 |
| POST | `/api/assistant/actions/:id/confirm` | 教师 | v0.0.16 确认并执行待确认动作：仅动作归属教师可调用（他人 404）；`pending → executing → executed` 原子流转，重复确认 / 已取消 / 正在执行 / 超过 24 小时均 409（过期会标记 `expired`）；执行失败回滚 `pending`；返回 `{ ok, action }`（含 `result` 与 `result.link`）；v0.0.27 起批量评分若带条件评语模板，执行时按分数匹配分段并逐人渲染写入（渲染结果为空则 400 不写库）；v0.0.29 起 `create_exam_draft` 确认后创建正式考试草稿（客观题同步 SurveyKing、绑定考试任务点、写 `exam_create` 事件）并返回 `examId / title / questionCount / totalScore / passScore / autoCodeCount / link` |
| POST | `/api/assistant/actions/:id/cancel` | 教师 | v0.0.16 取消待确认动作：仅归属教师（他人 404）；`pending → cancelled`，重复取消幂等返回当前动作；已执行 / 已过期不可取消（409） |
| GET | `/api/media/:rid` | 公开 | PlayEdu 资源图片代理 |
| GET | `/api/files/:id` | 已登录 | v0.0.11 作业附件下载：教师需为附件所属班级教师；学员需在班级中且附件为教师参考附件或自己的提交附件，否则 403；返回原文件名 `Content-Disposition: attachment`、`X-Content-Type-Options: nosniff`、`Cache-Control: private, no-store`；文件缺失 404 |
| GET | `/api/student/overview` | 学员 | 统计、进行中的签到（`activeSignins` 含 `mode / placeName / radiusM / signed`，不下发手势答案与中心坐标）、进行中的抢答（`activeRushes`，含 `myRank / respondedCount`）、待完成测验 / 作业 / 正式考试（`pendingExams` / `stats.pendingExamCount`）、个人动态、v0.0.14 老师提醒 `reminders`（最近 12 条，未读优先，`teacherName` 统一显示「任课老师」） |
| GET | `/api/student/wrong-book` | 学员 | v0.0.20 / v0.0.21 错题本：跨随堂测验与正式考试汇总本人客观错题，返回 `{ summary, lockedQuizzes, items }`；随堂测验以最近一次作答为准，仍可重答时只汇总 `lockedWrongCount / lockedQuizCount / lockedQuizzes`（不下发题目与答案），次数用尽或结束后解锁；正式考试按最高分答卷逐题复盘；同题按题型 + 题干 + 选项 + 标准答案合并 `occurrences / sources / latestSource`，`sources` 按时间倒序且同秒最近来源在前；v0.0.21 新增 `summary.pending / mastered / knowledgePoints` 与 `items[].id / knowledgePoint / mastered / masteredAt`（`id` 为 40 位 SHA-1，不返回内部 `key`），待攻克在前、已掌握在后；响应不含内部去重键 |
| PATCH | `/api/student/wrong-book/:id/mastery` | 学员 | v0.0.21 标记 / 取消已掌握：请求体 `{ mastered: boolean }`；校验 40 位 `id` 且必须为本人错题本中已解锁的题（否则 404）；成功返回 `{ ok: true, summary, lockedQuizzes, items }`；教师 / 其他学员不可操作 |
| GET | `/api/student/wrong-book/export.csv?status=all\|pending\|mastered&kp=<知识点>\|all` | 学员 | v0.0.22 按当前筛选导出本人已解锁错题 CSV（UTF-8 BOM）：序号 / 题型 / 知识点 / 题干 / 选项 / 正确答案 / 你上次的选择 / 解析 / 共错次数 / 最近来源 / 最近出错时间 / 掌握状态；非法 `status` 400 |
| GET | `/api/student/wrong-book/practices?page=1&pageSize=20` | 学员 | v0.0.22 / v0.0.23 重练记录分页（按 id 倒序，`page` ≥1，`pageSize` 1–20，非法 400，超页自动回末页），返回 `{ practices: [{ id, title, questionCount, status, score, correctCount, submittedAt, createdAt }], total, page, pageSize, totalPages }` |
| POST | `/api/student/wrong-book/practice` | 学员 | v0.0.22 组卷：请求体 `{ scope: pending\|all, knowledgePoint?: string\|all, count?: 1–30\|all\|0 }`；从本人错题本取池、`crypto.randomInt` 洗牌抽题并重排单选 / 多选选项；返回 `{ ok: true, practice }`（未交卷仅含题干预选项，不含答案 / 解析 / wrongId）；池为空 400 |
| GET | `/api/student/wrong-book/practice/:id` | 学员 | v0.0.22 查看本人重练卷：未交卷返回脱敏题目；已交卷返回逐题 `correctIndexes / myIndexes / submittedIndexes / correct / analysis / wrongId` 与总分；不存在或非本人 404 |
| POST | `/api/student/wrong-book/practice/:id/submit` | 学员 | v0.0.22 交卷：请求体 `{ answers: number[][] }`，长度须等于题数，每题至少 1 项且在选项范围内，单选 / 判断只能 1 项；重新判分写库并返回完整复盘；重复交卷 409 |
| GET | `/api/student/wrong-book/practice/:id/export.csv` | 学员 | v0.0.22 导出本人重练卷 CSV（UTF-8 BOM）：未交卷为空白练习卷（作答区 ○ / □），已交卷附正确答案、你的答案、是否正确、解析 |
| DELETE | `/api/student/wrong-book/practice/:id` | 学员 | v0.0.23 删除本人一套重练记录（未交卷 / 已交卷均可，不影响错题本与掌握状态）；不存在或非本人 404 |
| DELETE | `/api/student/wrong-book/:id` | 学员 | v0.0.23 手动移除本人已解锁错题：40 位十六进制编号，不存在 / 已移除 404；写 `integration_wrong_removal.removed_at=NOW(3)` 并返回更新后的完整错题本；之后再次做错自动恢复，`summary.removed` 为当前隐藏数量 |
| GET | `/api/student/wrong-book/weak-kps` | 学员 | v0.0.23 学员薄弱知识点趋势：返回 `{ summary:{ sampleCount, knowledgePointCount }, knowledgePoints:[{ name, total, correct, wrong, accuracy, recentAccuracy, previousAccuracy, delta, trend, assessmentCount, pending, mastered, ... }] }`；按测评事件统计，优先有待攻克知识点的排前，不返回题干 / 选项 / 答案 |
| GET | `/api/teacher/classes/:id/weak-kps` | 教师 | v0.0.23 班级薄弱知识点趋势（仅本人班级）：返回 `{ summary:{ sampleCount, knowledgePointCount, studentCount }, knowledgePoints:[{ ..., wrongStudents, wrongStudentCount, studentCount }] }`，按答对率从低到高；不返回题目内容 |
| POST | `/api/student/reminders/read-all` | 学员 | 把本人全部未读提醒标为已读，返回 `{ ok: true, count }`（重复调用幂等，`count=0`） |
| POST | `/api/student/reminders/:id/read` | 学员 | 把本人单条提醒标为已读（幂等）；非本人提醒返回 404 |
| GET | `/api/student/classes` | 学员 | 我的班级列表 |
| GET | `/api/student/classes/:id` | 学员 | 班级详情：课程、课时完成、进度、任务点、随堂测验与我的成绩、作业与我的提交（v0.0.11 作业行含 `attachments` 教师参考附件 与 `my.attachments` 我的附件）、正式考试与我的成绩、课堂投票（匿名投票 `anonymous=true / myVoted=true / myVote=null`）、主题讨论（含 `pinned / essence / likeCount / liked`）、抢答（含 `myRank / myResponded` 与历史场次）、签到记录（含方式，不含手势答案与定位中心坐标）、最新随机分组 `groups`（含 `myGroupIndex`） |
| POST | `/api/student/signin` | 学员 | 输入签到码签到（仅 `mode=code` 的进行中签到；手势 / 定位签到返回 400 并提示到班级页完成） |
| POST | `/api/student/signins/:id/checkin` | 学员 | 手势 / 定位签到：`{ gesture: [0..8...] }` 或 `{ lat, lng }`；非本班 403、已结束 / 过期 409、签到码签到走此接口 400；手势顺序须与教师设置完全一致，定位按 Haversine 校验半径并返回 `distanceM`；已签到幂等 `already=true` |
| POST | `/api/student/events` | 学员 | 上报行为事件（course_click / video_open / page_view） |
| GET | `/api/student/quizzes/:id` | 学员 | 获取试卷：返回 `canSubmit / review / my`（最高分、作答次数、剩余次数、`attempts[]` 历史）与题目；还能作答时按 `shuffleOptions` 下发乱序选项且绝不下发 `answer / analysis`；停止作答后恢复规范选项顺序并下发答案、解析与最近一次作答 |
| POST | `/api/student/quizzes/:id/submit` | 学员 | 提交一次测验：严格校验答案类型（单选 / 判断为整数下标，多选为非空整数数组），按显示顺序映射回规范答案判分，写 `integration_quiz_attempt` 并仅更高分刷新 `integration_quiz_submission`；超过次数上限 409；返回 `attemptNo / score / isBest / bestScore / canRetake`；还能重答时不下发 `correctAnswers` |
| GET | `/api/student/homeworks/:id` | 学员 | 作业详情（要求与教师参考附件 `homework.attachments`、我的提交与附件 `my.attachments`、是否可提交 `canSubmit`） |
| POST | `/api/student/homeworks/:id/submit` | 学员 | 提交 / 重新提交作业（截止前且未批改时允许，重交清空旧批改）；兼容 JSON `{content}` 与 multipart（文本字段 `content` + 文件字段 `files`，最多 3 个）；文字与附件至少填一项；重交不传 `files` 保留原附件，传 `files` 则整体替换并删除旧附件 |
| GET | `/api/student/exams/:id` | 学员 | 正式考试详情：考前须知、未交卷时脱敏题目（无答案 / 解析 / 参考答案 / projectId；v0.0.18 起作答态按学员 + 次数确定性乱序，判断题除外）、我的最高分 / 最近待批改与 `my.attempts` 每次摘要、`pendingCount / canRetake / attemptsUsed / maxAttempts / attemptsLeft`、进行中 `attempt`（含 `attemptNo`）、逐题复盘（待批改隐藏参考答案与解析）、尝试剩余时间 / `switchCount` 与 `canTake` / `reason` |
| POST | `/api/student/exams/:id/start` | 学员 | 开始 / 续作答（校验次数上限；写入或复用 `integration_exam_attempt` 并按 `已用次数 + 1` 写 `attempt_no`，返回 `remainingSec`；过期未交卷则重置计时） |
| POST | `/api/student/exams/:id/integrity` | 学员 | 上报切屏（`kind=visibility|blur`）：未开始 400、非进行中 / 已交卷 409、非法类型 400；返回最新 `switchCount`（上限 99） |
| POST | `/api/student/exams/:id/submit` | 学员 | 交卷：校验状态 / 时间窗 / 超时 / 答案合法性（简答 ≤2000 字、编程 ≤5000 字可为空）→ 客观题交 SurveyKing 判分、填空 / 计算本地判分、带测试用例的编程题交本地代码沙箱逐组评测并按通过组数占比给分（全本地时生成 `local_` 答卷 ID）→ 写本次成绩（`attempt_no`）、`code_results_json`、切屏次数与 `exam_submit` 事件并删除本次计时；含简答 / 未配置用例的编程题时 `pendingGrade=true`、`score=objectiveScore`、`passed=false`；返回 `attemptNo / objectiveScore / autoCodeScore / codeResults / isBest / bestScore / attemptsUsed / canRetake`（重复交卷 409；沙箱不可用返回 503 中文提示） |
| POST | `/api/student/polls/:id/vote` | 学员 | 投票（单选，每人一次；重复投返回 409；匿名投票返回 `myVoted=true / myVote=null`，`poll_vote` 事件不记录选项） |
| GET | `/api/student/discussions/:id` | 学员 | 主题讨论详情与全部回复（含 `pinned / essence / likeCount / liked`） |
| POST | `/api/student/classes/:id/discussions` | 学员 | 发起主题讨论 |
| POST | `/api/student/discussions/:id/reply` | 学员 | 回复主题讨论 |
| POST | `/api/student/discussions/:id/like` | 学员 | 点赞 / 取消点赞（切换式），返回 `{ liked, likeCount }` |
| POST | `/api/student/rush/:id/respond` | 学员 | 抢答：按提交顺序原子分配名次，返回 `{ rank, already, rush }`；重复抢答幂等返回原名次；已结束 409 |
| GET | `/api/teacher/overview` | 教师 | 统计、班级、全站学情动态 |
| GET | `/api/teacher/users` | 教师 | 学员列表（可搜索） |
| GET | `/api/teacher/courses` | 教师 | PlayEdu 课程与课时列表 |
| GET/POST | `/api/teacher/classes` | 教师 | 班级列表 / 新建班级 |
| GET | `/api/teacher/classes/:id` | 教师 | 班级管理详情（成员与综合分、学情预警 analytics、课程、任务点、测验（含 `typeCounts / maxAttempts / shuffleOptions / attemptCount`）、班级题库 `questionBank / questionBankCounts`、作业与提交（v0.0.11 作业含 `attachments` 参考附件，学员提交含 `attachments` 提交附件）、正式考试与统计、投票结果含 `anonymous`、讨论含 `pinned / essence / liked / likeCount`、抢答与实时响应、签到（含 `mode / gesture / placeName / placeLat / placeLng / radiusM`，仅进行中的签到码模式带二维码）、最近 5 次随机分组 `groupSets`、动态）、v0.0.14 最近 12 条学情提醒 `reminders`（含学员姓名、已读状态与时间）） |
| POST/DELETE | `/api/teacher/classes/:id/members[/:uid]` | 教师 | 添加 / 移除学员 |
| POST/DELETE | `/api/teacher/classes/:id/courses[/:cid]` | 教师 | 绑定 / 移除课程（同时清理该课任务点） |
| POST/DELETE | `/api/teacher/classes/:id/task-points`、`/api/teacher/task-points/:id` | 教师 | 新建 / 删除任务点（支持 playedu_hour / playedu_course / integration_quiz / integration_homework / integration_exam；POST 请求字段为 `courseId`、`source`、`sourceId`） |
| POST | `/api/teacher/classes/:id/reminders` | 教师 | v0.0.14 发送学情提醒：`{ allRisk: true }` 或 `{ userIds: number[] }`（去重且须为本班学员），`message` ≤300 字；留空按该生预警原因自动生成默认提醒；逐条写入 `integration_reminder` 并记 `reminder_send` 事件，返回 `{ ok, sent, userIds }` |
| POST | `/api/teacher/classes/:id/signins` | 教师 | 发起签到：`{ title, durationMin, mode: code|gesture|location, gesture?, lat?, lng?, radiusM?, placeName? }`；手势至少 4 个不重复点，定位校验经纬度与半径 20–5000；自动结束本班上一场进行中签到；返回签到与出勤信息（仅 code 模式带 `signinUrl / qrDataUrl`） |
| POST | `/api/teacher/signins/:id/close` | 教师 | 结束签到 |
| GET | `/api/teacher/signins/:id` | 教师 | 签到出勤详情（前端轮询用，含方式、手势 / 定位信息与出勤记录 `method / distanceM`） |
| POST | `/api/teacher/classes/:id/groups` | 教师 | 随机分组：`{ groupCount }` 或 `{ groupSize }`（2–20，组数不超过学员人数且最多 20 组），可选 `title`；班级至少 2 人；返回 `groupSet` 快照 |
| DELETE | `/api/teacher/group-sets/:id` | 教师 | 删除一次分组记录（校验班级归属，不存在 404） |
| POST | `/api/teacher/classes/:id/pick` | 教师 | 随机选人 |
| GET/POST | `/api/teacher/classes/:id/questions` | 教师 | 查看 / 添加班级题库题目（v0.0.24 起 `type` 支持 `single / multiple / judge / fill / calc / code`；填空传 `acceptedAnswers[]`，计算传 `answer` + 可选 `tolerance`；v0.0.28 起编程题传 `language / testCases[{input,expectedOutput}] / timeLimitMs / memoryLimitMb / referenceAnswer`，v0.0.21 起可选 `knowledgePoint` ≤40 字）；判断题选项固定 `正确 / 错误`、answer 0/1；多选至少 3 个非空选项、至少 2 个正确且至少保留 1 个干扰项 |
| PUT/DELETE | `/api/teacher/questions/:id` | 教师 | 编辑 / 删除题库题目（校验班级归属） |
| POST | `/api/teacher/classes/:id/quizzes` | 教师 | 发布随堂测验（自动生成「测验及格」任务点）：v0.0.26 起手动 `questions[]` 支持单选 / 多选 / 判断 / 填空 / 计算（+ 解析 / 知识点）；`drawCount` 从班级题库随机抽取这五类题（编程题不参与），与手动题可叠加；`maxAttempts` 0–9（默认 1，0=不限）、`shuffleOptions`；抽题时用 `crypto.randomInt` + Fisher–Yates 并保存试卷快照 |
| GET | `/api/teacher/quizzes/:id/analysis` | 教师 | v0.0.20 / v0.0.21 / v0.0.26 测验逐题分析：校验班级归属；按每位学员最高分答卷统计 `summary` 与 `questions[]`（`correctCount / wrongCount / accuracy / optionCounts / wrongStudents / correctIndexes / analysis / knowledgePoint`；v0.0.26 起填空题返回 `acceptedAnswers`、计算题返回 `tolerance`，文字题 `optionCounts` 为空数组）；无提交仍返回题目与标准答案 |
| POST | `/api/teacher/quizzes/:id/status` | 教师 | 结束 / 重新开放测验（结束后学员进入答案解析视图） |
| DELETE | `/api/teacher/quizzes/:id` | 教师 | 删除测验（无答卷时；同步清理作答明细 `integration_quiz_attempt`） |
| POST | `/api/teacher/classes/:id/homeworks` | 教师 | 发布作业（自动生成「作业及格」任务点）；兼容 JSON 与 multipart（文本字段 `title / courseId / passScore / deadline / content` + `files` 最多 3 个参考附件）；返回 `homework.attachments` |
| POST | `/api/teacher/homeworks/:id/status` | 教师 | 结束 / 重新开放作业 |
| POST | `/api/teacher/homeworks/:id/grade` | 教师 | 批改作业（0–100 整数分 + 评语，可重复改分） |
| POST | `/api/teacher/homeworks/:id/grade-batch` | 教师 | v0.0.14 批量批改作业：`{ userIds: number[], score: 0–100 整数, comment?: string(≤500) }`；校验归属、`userIds` 1–200 且均已提交；批量写分并记 `homework_grade_batch` 事件，返回 `{ ok, count, score, passed }` |
| GET | `/api/teacher/classes/:id/homeworks/export.csv` | 教师 | v0.0.14 作业成绩汇总 CSV：姓名 / 邮箱 × 各作业（未提交 / 待批改 / N（及格/未及格））+ 已批改 x/y + 作业平均分；UTF-8 BOM + CRLF，中文附件名 |
| DELETE | `/api/teacher/homeworks/:id` | 教师 | 删除作业（已有提交时禁止；v0.0.11 无提交时同步删除参考附件记录与磁盘文件） |
| POST | `/api/teacher/classes/:id/exams` | 教师 | 创建考试：题型支持单选 / 多选 / 判断 / 填空 / 计算 / 编程 / 简答；不含 SurveyKing 题型时本地托管，混合卷只把客观题交 SurveyKing 建卷，写 `integration_exam`，`bindTaskPoint` 默认 true；`publish` 控制是否立即发布；v0.0.18 新增 `maxAttempts`（0–99 整数，默认 1，0 = 不限）与 `shuffleOptions`；v0.0.19 新增 `drawRules`（按题型抽题配额与每题分值，可与手动题叠加，合计 ≤50 题），响应含 `bankDrawCount`；v0.0.30 `drawRules[]` 增加可选 `knowledgePoint` / `difficulty` 筛选，抽中快照保留难度；v0.0.28 编程题支持 `language / testCases / timeLimitMs / memoryLimitMb`，带 ≥1 组有效用例即自动评测，响应含 `autoCodeCount / manualCodeCount / manualCount` |
| GET | `/api/teacher/exams/:id` | 教师 | 考试详情：题目与标准答案（含简答参考答案）、v0.0.18 按学员分组返回每次作答（含 `id / attemptNo / isBest / pendingGrade / objectiveScore / subjectiveScore / switchCount / gradedAt`）与去重统计（已交人数 / 及格 / 待批改 / 最高分平均）、`projectId`、任务点绑定；v0.0.19 返回 `bankDrawCount` |
| POST | `/api/teacher/exams/:id/grade` | 教师 | 人工阅卷（简答题与未配置测试用例的编程题，v0.0.28 起自动评测编程题不参与人工打分）：`{ attemptId, scores: { [questionId]: number } }`（不再接受旧 `{ userId, scores }`，缺 `attemptId` 返回 400），校验每题必填且在 0–题分内，可重复改分；只更新对应次作答并重算主观题分 / 总分 / 及格状态 / 最高分 / 任务点，写 `exam_grade` 事件 |
| GET | `/api/teacher/exams/:id/export.csv` | 教师 | 导出单场考试成绩 CSV（UTF-8 BOM + CRLF）：姓名、邮箱、状态（未交卷 / 待批改 / 已批改）、总分、满分、客观题得分、主观题得分、是否及格、用时、切屏次数、交卷时间、逐题得分；v0.0.18 新增「作答次数」「待批改次数」，按最高分输出 |
| GET | `/api/teacher/classes/:id/exams-summary.csv` | 教师 | v0.0.14 跨考试成绩汇总 CSV：姓名 / 邮箱 × 各考试（未交卷 / 待批改（客观题 N 分）/ N / 满分（及格/未及格））+ 已交卷 x/y + 平均分；v0.0.18 按最高分并标注「作答 N 次」；UTF-8 BOM + CRLF，中文附件名；无正式考试返回 400 |
| POST | `/api/teacher/exams/:id/publish` | 教师 | 发布考试（先同步 SurveyKing `status=1` 成功才改本地；已过截止时间返回 400） |
| POST | `/api/teacher/exams/:id/close` | 教师 | 结束考试（本地置 closed；SurveyKing 同步失败仅 `engineSynced=false`） |
| POST | `/api/teacher/exams/:id/reset` | 教师 | 重置某学员本场全部作答、成绩与计时，允许从第 1 次重新开始（SurveyKing 历史答卷保留） |
| DELETE | `/api/teacher/exams/:id` | 教师 | 删除考试（已有提交返回 409）；同步尝试删除 SurveyKing 项目 |
| POST | `/api/teacher/classes/:id/polls` | 教师 | 发起课堂投票（2–6 个非空选项；`anonymous: true` 发起匿名投票） |
| POST | `/api/teacher/polls/:id/status` | 教师 | 结束 / 重新开放投票 |
| DELETE | `/api/teacher/polls/:id` | 教师 | 删除投票（已有票时禁止） |
| POST | `/api/teacher/classes/:id/discussions` | 教师 | 发起主题讨论 |
| GET | `/api/teacher/discussions/:id` | 教师 | 讨论详情与回复 |
| POST | `/api/teacher/discussions/:id/reply` | 教师 | 回复讨论 |
| POST | `/api/teacher/discussions/:id/like` | 教师 | 教师点赞 / 取消点赞（与学员 ID 空间隔离），返回 `{ liked, likeCount }` |
| POST | `/api/teacher/discussions/:id/mark` | 教师 | 置顶 / 精华：`{ pinned?: boolean, essence?: boolean }`，可只改一项，返回最新标记 |
| DELETE | `/api/teacher/discussions/:id` | 教师 | 删除讨论（级联删除回复与点赞） |
| POST | `/api/teacher/classes/:id/rush` | 教师 | 发起抢答（240 字以内；自动结束本班此前进行中的抢答） |
| GET | `/api/teacher/rush/:id` | 教师 | 抢答实时榜单（前端每 2 秒轮询：名次、姓名、耗时、`status`） |
| POST | `/api/teacher/rush/:id/close` | 教师 | 结束抢答 |
| DELETE | `/api/teacher/rush/:id` | 教师 | 删除抢答（已有学员参与时禁止） |
| GET | `/api/screen/:classId?key=CODE` | 公开（凭班级码只读） | 课堂投屏数据：班级名 / 学期 / 教师 / 学员数、进行中签到（code 模式含二维码，gesture 模式含点序，location 模式含地点名与半径、不含中心坐标）、进行中抢答榜、最新投票、进行中随堂测验统计、最新讨论；key 为班级码，错误 403 |
| GET | `/api/teacher/events?limit=` | 教师 | 学情事件流 |

## 本地运行

```bash
# 前置：MySQL / PlayEdu API(9898) / 本地 S3(9000) 已按 docs/runbook.md 第 6 节启动，且执行过 python3 scripts/seed-demo.py
cd integration/server
npm install --omit=dev --registry=https://registry.npmmirror.com
PORT=9705 SESSION_SECRET=studyflow-hub-local-secret \
  DB_HOST=127.0.0.1 DB_PORT=3306 DB_NAME=playedu DB_USER=root DB_PASS=playeduxyz \
  PLAYEDU_API=http://127.0.0.1:9898 S3_PUBLIC_ENDPOINT=http://127.0.0.1:9000 \
  PUBLIC_HUB_URL=http://portal.study.localhost:8088 \
  SURVEYKING_URL=http://127.0.0.1:1991 SURVEYKING_ADMIN_USER=admin SURVEYKING_ADMIN_PASSWORD=123456 \
  node src/index.js
# 浏览器打开 http://portal.study.localhost:8088/（或直连 http://127.0.0.1:9705/）
```

环境变量：`PORT`（9705）、`DB_HOST/DB_PORT/DB_USER/DB_PASS/DB_NAME`、`PLAYEDU_API`、`S3_PUBLIC_ENDPOINT`、`S3_BUCKET`、`SESSION_SECRET`、`PUBLIC_HUB_URL`（生成签到二维码链接，默认 `http://portal.study.localhost:8088`）、`PLAYEDU_PC_URL`、`PLAYEDU_ADMIN_URL`、`PLAYEDU_H5_URL`、`EXAM_URL`（后四个用于工作台里的跳转链接，Docker 下由 `deploy/.env.example` 的 `PUBLIC_*_URL` 注入）、`SURVEYKING_URL`（本地 / Docker 分别指向 `http://127.0.0.1:1991` / `http://surveyking:1991`）、`SURVEYKING_ADMIN_USER`、`SURVEYKING_ADMIN_PASSWORD`（integration 调 SurveyKing 管理接口的账号，需与卷王实际管理员密码一致，默认 `admin` / `123456`）、`UPLOAD_DIR`（v0.0.11 作业附件落盘目录，本地默认 `integration/server/uploads`，Docker compose 固定 `/data/uploads` 并使用 `integration-uploads` 命名卷持久化）、`AI_ENGINE_URL`（v0.0.15 起 StudyFlow 引擎地址：本地 `http://127.0.0.1:3001`，Docker compose 为 `http://ai-engine:3001`；引擎未启动或真实模式未配置模型时页面显示「AI 引擎离线」并允许重新检测）。 v0.0.28 代码沙箱无需新增环境变量：语言运行时通过 `PATH` 探测（Python 3 / Node 22 / gcc / g++，可选 `CODE_SANDBOX_PYTHON / CODE_SANDBOX_GCC / CODE_SANDBOX_GPP` 覆盖命令路径），临时目录默认 `os.tmpdir()`、可用 `CODE_SANDBOX_TMP_DIR` 覆盖；`integration` 镜像已预装 `python3 g++ util-linux util-linux-misc`。

Docker 下不需要单独启动：`deploy/docker-compose.yml` 的 `core` profile 已包含 `integration` 服务，`gateway` 已加 `portal.study.localhost` 路由。

## 验收与截图

验收记录见 `docs/integration-acceptance.md`（v0.0.3）、`docs/classroom-interaction-acceptance.md`（v0.0.4）、`docs/assignment-poll-discussion-acceptance.md`（v0.0.5）、`docs/surveyking-exam-acceptance.md`（v0.0.6）、`docs/exam-subjective-integrity-acceptance.md`（v0.0.7）、`docs/classroom-interaction-ii-acceptance.md`（v0.0.8）、`docs/classroom-organization-acceptance.md`（v0.0.9）、`docs/quiz-bank-and-retake-acceptance.md`（v0.0.10）、`docs/homework-attachments-acceptance.md`（v0.0.11）、`docs/readability-and-interaction-acceptance.md`（v0.0.12）、`docs/ai-assistant-acceptance.md`（v0.0.13 AI 助手 / 正式更名 / 学情上下文）与 `docs/teacher-efficiency-acceptance.md`（v0.0.14 作业批量评分 / 成绩汇总 CSV / 学情提醒 / 考试题库选题）与 `docs/ai-engine-refactor-acceptance.md`（v0.0.15 引擎重构与开源发布），、`docs/teacher-ai-actions-acceptance.md`（v0.0.16 AI 教师动作提案 / 二次确认执行）、`docs/free-model-pool-acceptance.md`（v0.0.17 免费模型池与自动轮换）、`docs/exam-retake-shuffle-acceptance.md`（v0.0.18 正式考试多次作答取最高与选项乱序）、`docs/exam-bank-draw-acceptance.md`（v0.0.19 正式考试班级题库随机抽题）、`docs/quiz-analysis-wrong-book-acceptance.md`（v0.0.20 随堂测验逐题分析与学员错题本）、`docs/wrong-book-mastery-kp-acceptance.md`（v0.0.21 错题本知识点归类与已掌握标记）、`docs/wrong-practice-export-acceptance.md`（v0.0.22 错题重练组卷与导出）与 `docs/wrongbook-closure-weak-kp-acceptance.md`（v0.0.23 错题移除 / 重练分页删除 / 薄弱知识点趋势）、`docs/v24-exam-types-ai-production-acceptance.md`（v0.0.24 正式考试新题型 / 教师 AI 动作扩展 / 生产化配置）、`docs/v25-audit-hardening.md`（v0.0.25 跨模块审计与可靠性收口）与 `docs/v26-quiz-fill-calc-acceptance.md`（v0.0.26 随堂测验填空 / 计算与 AI 自定义出题扩展）、`docs/v27-comment-template-conditions-acceptance.md`（v0.0.27 条件分段评语模板）、`docs/v28-code-sandbox-acceptance.md`（v0.0.28 编程题代码沙箱自动评测）、`docs/v29-ai-code-question-acceptance.md`（v0.0.29 AI 自定义出题扩展到编程题）、`docs/v30-exam-draw-filters-acceptance.md`（v0.0.30 题库难度与抽题筛选）、`docs/v010-audit-polish.md`（v0.1.0 全面检查与体验优化）与 `docs/v011-ecosystem-replace.md`（v0.1.1 外部生态替换与全站复查）、`docs/v012-deep-ecosystem.md`（v0.1.2 深度生态替换与全站复查）与 `docs/v013-fresh-schema.md`（v0.1.3 全新 schema 与去兼容），截图在 `docs/screenshots/hub-*.png`、`hub-v4-*.png` 至 `hub-v011-*.png`。

## 下一步

0. 路线图剩余项：部署主机 Docker 运行时实测与真实公网域名 / HTTPS 上线（本机无 Docker 与公网域名）；功能增强项「自定义出题扩展到编程题」已在 v0.0.29 完成，抽题按知识点 / 难度筛选已在 v0.0.30 完成
1. 正式考试增强：离线防作弊与更完整的切屏策略；抽题按多知识点 / 难度区间组合筛选
2. 作业增强：批量评分 / 批量导出、截止前提醒、附件预览与对象存储迁移（当前小附件本地落盘）
3. 界面继续减负：把仍依赖 placeholder 的输入框补成显式字段标签；班级人数较多时给成员表与学情预警加分页；投屏端另做远距离可读性排版
4. 课堂互动扩展：抢答倒计时与提示音、投屏端历史场次切换、分组后组内讨论 / 小组任务
5. 统一账号单点登录：工作台签发一次性 ticket，SurveyKing 原生站点免密进入（工作台内考试已全程免 SurveyKing 账号）
6. 学情分析增强：预警通知推送、按任务点维度的薄弱项分析、考试成绩趋势与班级对比（知识点趋势已由 v0.0.23 提供）
7. AI 助手增强：真实模型接入评测与平台内模型配置页；接入 RAGFlow 课程知识库做资料检索增强；SurveyKing AI 出题（OpenAI 兼容接口）


## v0.22.0 更新

- 服务端新增 `server/src/learner-memory.js`（L1 证据 / L2 事实 / L3 综合，每条事实带证据引用与深链），`GET /api/assistant/memory` 与 `/api/assistant/tutor` 返回记忆；AI 对话上下文追加「导师长期记忆」块（15 秒缓存，`refresh=1` 重建）。
- 前端 `web/app.js` AI 页新增「导师记忆」卡片（掌握摘要、薄弱知识点/最近错题、3 个深链动作、展开 L1 证据、重建记忆）；错题本支持 `?kp=` / `?status=pending` 深链筛选。
- 自测：`web/builtin-courses.js` 深度学习 7 课 14 题新增 `optionFeedback`；`web/app.js` 答错显示按选项误解反馈、禁用错误选项、可重试/看完整解析，最终答对记入学习分析。
- 注意力：`web/dl-attention.js` 共享 5 词 4 维教学向量与 QKV/缩放点积/Softmax/加权输出；`web/dl-viz.js` 五步步骤条 + 上一步/下一步/自动播放；`web/dl-scenes.js` 3D 光束与 2D 实验室通过 `sf-attention-sync` 联动。
- 单测：`npm test` 运行 `test/*.test.js`（课程检索 7 + 学习记忆 3 + 课程反馈 2 = 12）。


## v0.25.0 更新

- **2D 优先改版**：课程中心改为内联 2D SVG 学习路径主视觉并删除 `web/hero-orb.js`；7 节深度学习课删除 `web/dl-scenes.js` 3D 剧场，仅保留 `#lesson-viz` 的 2D 交互实验室（Transformer 注意力矩阵 / 层数 / 自回归采样、TinyCNN、MLP 层数噪声、Notebook 等全部保留）。
- **知识星图可选 2D/3D**：`tutor-3d.js` 默认 `autoRotate=false`；课程 / 我的分析 / 教师分析三处星图新增 `view2d` 切换、2D 知识点列表（点选同步详情与高亮、搜索过滤）、`≤640px` 默认 2D；AI 导师图谱新增 2D/3D 切换（手机默认 `2d`）。
- **清理与版本**：删除 `.hero-orb` / `.dl-3d-*` 等死 CSS；`sw.js` 缓存 `studyflow-v0.25.0-1`（67 条预缓存，移除 `/hero-orb.js`、`/dl-scenes.js`）；版本统一 `0.25.0`；详见 `docs/v025-2d-first-acceptance.md`。

## v0.23.0 更新

- 新增 `web/notebook-lab.js`（多单元格 Notebook）、`web/classroom-extras.js`（课堂白板 / 举手 / 知识竞赛）与 `server/src/knowledge-tracing.js`（BKT-Lite）、`mastery-path.js`、`course-blocks.js`。
- v0.24.0 新增 `web/dl-cnn.js`（TinyCNN 完整前向）、`web/notebook-format.js`（.ipynb nbformat 4.5 导入导出）、`server/src/competition.js`（竞赛单选 / 多选 / 判断判分与位掩码）、`server/src/knowledge-tracing.js` 的 Logistic-KT + 时间切分评估、课程块 `quiz` 类型、分组讨论室（`integration_breakout` / `integration_breakout_message`）与星图节点拖动（`tutor-3d.js`）。
- 深度学习课程：第 4 课 CNN 手算 / ReLU / 最大池化钻取；第 5 课 Transformer 全链路（多头、残差+LayerNorm、FFN、下一词 logits 与温度/top-k/top-p 采样）与 3D 层块/阶段时间线；第 6 课多单元格 Notebook（沙箱运行 + 本地保存）；工具箱 MLP 训练场补双螺旋/双高斯、特征开关、L2、batch、测试集指标。
- AI 导师：`/api/assistant/memory` 新增 `masteryPath` 与 `tracing`；AI 页展示掌握路径与知识追踪卡片；14 道深度学习自测题补渐进提示 `hints`。
- 教师端：`#/teacher/course-editor` 课程块编辑器（5 类块、发布版本、版本历史与恢复），学员课时页展示已发布补充块。
- 课堂互动：班级页「课堂互动」新增白板、举手、知识竞赛分区，支持深链 `?tab=interact&sec=whiteboard|competition|hand`。
- 知识星图：工具栏新增力导向布局切换与知识点搜索聚焦。
- 验收：service 单测 18/18；AI 引擎 12/12；生产 Playwright 59/59；详见 `docs/v023-superset-acceptance.md`。
