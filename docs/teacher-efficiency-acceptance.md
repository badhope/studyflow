# v0.0.14 验收记录 · 教师效率与学情闭环：把批改、汇总和提醒收进同一张工作台

- 日期：2026-12-25
- 基线：`v0.0.13`（正式命名「学习不通」+ SciFlow 改造为 AI 学情助手）
- 范围：`integration/server/src/index.js`、`integration/web/{app.js,app.css}`、`apps/sciflow/packages/ai/src/mock-gateway.ts`、文档与 10 张 `docs/screenshots/hub-v14-*.png`
- 触发：v0.0.13 交付后继续完成计划，主线为「教师效率与学情闭环」，同时延续大字、留白、低密度的人类阅读界面

## 1. 本轮结果

| 目标 | 结果 |
|---|---|
| 作业批量评分 | 教师批改弹窗新增勾选列（默认仅勾未批改提交）、全选 / 半选同步、统一分数与统一评语；批量接口校验归属、提交存在、人数与分值，成功后刷新班级页并联动任务点 |
| 作业成绩汇总 CSV | 教师班级页作业卡新增「成绩汇总 CSV」，一次导出整班全部作业的提交、批改、及格与平均分横向汇总 |
| 跨考试成绩汇总 CSV | 教师班级页正式考试卡新增「成绩汇总 CSV」，一次导出整班全部正式考试的未交卷、待批改、得分、及格与平均分横向汇总 |
| 学情提醒站内闭环 | 新增 `integration_reminder`（第 27 张集成表）；教师按预警名单发单人 / 全员提醒，学员首页「老师提醒」卡可单条或全部已读，教师端回显最近提醒与已读状态 |
| 提醒进入 AI 学情上下文 | 未读提醒注入学生助手上下文（最多 5 条）；SciFlow 演示网关新增「提醒 / 老师」关键词组，问「老师有什么提醒？」能直接引用原文 |
| 正式考试题库选题 | 新建正式考试弹窗可从班级题库多选加入题目，自动预填题型、题干、选项、正确答案与解析，加入后仍可编辑或删除 |
| 人类阅读界面 | 提醒正文 16px（手机 15.5px）、按钮整宽可点；批量评分条手机端输入整宽；桌面与 390px 均无横向溢出、零 JS 报错 |
| 验收 | **58 项 API 断言 + 64 项 Playwright 桌面 / 移动端检查全部通过**；v0.0.13 回归 63 项 API + 49 项 E2E + 8 项补充检查亦通过；10 张截图入库 |

## 2. 功能与实现

### 2.1 学情提醒 `integration_reminder`

| 项目 | 说明 |
|---|---|
| 表结构 | `id`、`class_id`、`student_id`、`teacher_id`、`message VARCHAR(500)`、`read_at NULL`、`created_at`；索引 `idx_rem_student(student_id, read_at, created_at)` 与 `idx_rem_class(class_id, created_at)`；服务启动时 `CREATE TABLE IF NOT EXISTS` 自动建表 |
| 发送接口 | `POST /api/teacher/classes/:id/reminders`：`{ allRisk: true }` 或 `{ userIds: [...] }`，`message` ≤300 字；校验班级归属、去重、本班成员；留空按 `computeClassAnalytics` 的 `riskReasons` 自动生成默认话术（含班级名与「有困难可以随时找老师」）；逐条入库并写 `reminder_send` 事件，返回 `{ ok, sent, userIds }` |
| 学员读取 | `GET /api/student/overview` 返回 `reminders`（最近 12 条，未读优先，含 `classId / className / message / readAt / createdAt / teacherName`）；`POST /api/student/reminders/:id/read` 与 `POST /api/student/reminders/read-all` 仅操作本人提醒，跨人 404，重复已读幂等（全部已读返回 `{ ok, count }`） |
| 教师回显 | `GET /api/teacher/classes/:id` 返回 `reminders`（最近 12 条，含学员姓名、`readAt`、`createdAt`）；班级页预警卡底部显示「最近提醒：王五（未读） · 王五（已读）」 |
| 学员界面 | 首页待办横幅下方「老师提醒」卡：未读优先，标注班级 / 老师 / 时间 / 未读或已读标签，单条按钮「知道了」，多于 1 条未读时提供「全部已读」；教师名统一经 `displayTeacher()` 映射为空值或「超级管理员」→「任课老师」 |
| 教师界面 | 预警卡头新增「提醒预警学员（N）」（有预警时替代原提示位置），每个预警学员行有「提醒」按钮；弹窗标题区分单人与批量，单人预填基于该生预警原因的默认文案，批量留空则按每人原因自动生成；发送后关闭弹窗并刷新班级页 |
| AI 上下文 | 学生助手上下文在 `## 最近成绩` 前新增 `## 老师提醒（未读）`：每条 `- 老师提醒（班级）：message（时间）`，去重、最多 5 条、计入 7500 字截断；演示网关关键词组新增 `[/提醒|老师提醒/, ['提醒', '老师']]` |

### 2.2 作业批量评分

- 前端：`openHomeworkGrader` 新增批量条 `.batch-bar`——`#hw-pick-all` 全选、`#hw-batch-score`（占位「0–100 分」）、`#hw-batch-comment`、`#hw-batch-apply`「批量批改」；每份提交行新增 `.hw-pick` 勾选框，默认仅勾选未批改提交，全选框同步 `indeterminate` 半选态；提交前 `confirm`，成功后关闭弹窗、toast「已批量批改 N 份：X 分（…）」并刷新班级页。
- 后端：`POST /api/teacher/homeworks/:id/grade-batch` 校验作业归属、`userIds` 为 1–200 个已提交学员、分数为 0–100 整数、评语 ≤500 字；批量更新 `score / comment / graded_at`，写 `homework_grade_batch` 事件（动态文案：`批量批改了作业「…」N 份，统一 N 分`），返回 `{ ok: true, count, score, passed }`。

### 2.3 成绩汇总 CSV

| 接口 | 列与规则 |
|---|---|
| `GET /api/teacher/classes/:id/homeworks/export.csv` | 姓名、邮箱，随后每份作业一列（`未提交` / `待批改` / `N（及格/未及格）`），再追加「已批改 x/y」与「作业平均分」（一位小数，无成绩显示 `—`）；UTF-8 BOM + CRLF，中文附件名 `班级名-作业成绩汇总.csv` |
| `GET /api/teacher/classes/:id/exams-summary.csv` | 无正式考试返回 400；姓名、邮箱，随后每场考试一列（满分用 `Number()` 去掉 `.00`；`未交卷` / `待批改（客观题 N 分）` / `N / 满分（及格/未及格）`），再追加「已交卷 x/y」与「平均分」；UTF-8 BOM + CRLF，中文附件名 `班级名-考试成绩汇总.csv` |

### 2.4 正式考试从班级题库选题

- 新建考试弹窗（`openExamBuilder`）的每道题新增解析输入 `[data-analysis]`，选项支持 2–6 个，题型覆盖单选 / 多选 / 判断（及既有简答）。
- 新增「从班级题库选题」开关 `#exam-bank-toggle`（显示题库数量）与面板 `#exam-bank-panel`：`.bank-pick-item` 多选列表、`#exam-bank-select-all`、`#exam-bank-clear`、`#exam-bank-picked-hint`、`#exam-bank-add`；加入后 toast「已从题库加入 N 道题，可继续调整分值与题干」并收起面板。
- 预填兼容单选、多选（数组答案）与判断题；加入后仍可改题干、选项、分值与解析，保存草稿 / 建卷 / 删卷链路已在 SurveyKing 本地实例实测。

### 2.5 事件与阅读样式

- `eventText` 新增 `homework_grade_batch` 与 `reminder_send` 两类动态文案。
- `app.css` 追加 v0.0.14 样式：`.reminder-card` / `.reminder-item(.is-read)` / `.reminder-msg`（16px，手机 15.5px）/ `.reminder-input`、`.batch-bar`、`.hw-pick`、`.bank-import-panel` 等；≤640px 下提醒按钮、批量分数 / 评语输入与按钮整宽排布，面板内边距收紧。

## 3. 验收与修复

### 3.1 自动化验证

| 套件 | 结果 |
|---|---|
| `/tmp/api_v14.py`（v0.0.14 API） | 58/58 通过：27 张集成表、401/403 权限、批量评分校验与写库 / 事件、单人 / 全员提醒发送与自动生成文案、跨人 404、单条 / 全部已读幂等、教师端最近提醒、作业 CSV 各单元格、考试汇总 CSV（含 `.00` 与无考试 400）、提醒注入 AI 并 SSE 回答 |
| `/tmp/e2e_v14.py`（Playwright） | 64/64 通过：教师桌面提醒弹窗 / 全员提醒 / 批量评分 / 两类 CSV 下载与中文文件名 / 题库面板选择 2 题并核对预填答案、修改题干分值与解析、保存草稿验证 DB、删除临时考试；学员桌面提醒卡单条与全部已读、教师名显示「任课老师」、字号检查；390px 学员提醒卡按钮 298px 宽；390px 教师批量弹窗无横向溢出且输入全宽；全程零 JS 报错 |
| v0.0.13 回归 | `/tmp/api_v13.py` 63/63、`/tmp/e2e_v13.py` 49/49、`/tmp/e2e_extra_v13.py` 8/8 通过；最终文案微调后重跑 v0.0.14 两套均全通过 |

### 3.2 联调中发现并修复的问题

1. 教师班级详情的 `reminders` 字段误插入学生班级详情响应分支 → 已纠正回教师响应对象。
2. `POST /api/student/reminders/read-all` 读取 `affectedRows` 方式错误导致返回 `count=0` → 改为 `const [r] = await pool.query(...)` 后正确返回已读条数。
3. 考试成绩汇总 CSV 直接拼接 MySQL DECIMAL 字符串，显示 `100.00` 与满分 `.00` → 统一用 `Number()` 格式化。
4. 学员首页提醒与班级列表显示教师账号名「超级管理员」 → 新增 `displayTeacher()` 统一映射为「任课老师」，并同步到学生班级接口与 AI 助手上下文。
5. 演示网关最初不认识「提醒」类提问 → 新增提醒上下文段与关键词组，实测学生问「老师有什么提醒？」返回未读提醒原文。
6. 界面走查发现批量分数占位被截成「分数 0–10(」→ 占位改为「0–100 分」并重截 10 张图。

### 3.3 演示数据

- 演示班 id 10「2026 秋季 Python 1 班」保留 2 条王五提醒：2 小时前已读「王五同学，上周的循环练习记得订正一下，有疑问可以随时问老师。」、5 分钟前未读「王五同学，老师注意到你本周的任务点还差 6 个，作业也有 2 项没交。今晚先补「用循环打印九九乘法表」，有困难随时来办公室找我。」。
- 作业演示状态：张三 90 分已批改、李四待批改、王五未提交（作业 id 4「用循环打印九九乘法表」）；正式考试仍为 id 4「Python 循环与函数简答测验」；题库 4 题。
- 测试脚本在 `finally` 中清理临时提醒与事件、恢复被改动的作业提交、删除临时考试并清空 AI 会话三表，不留测试污染。

## 4. 截图（`docs/screenshots/`）

| 文件 | 内容 |
|---|---|
| `hub-v14-teacher-class-learn.png` | 教师班级页「学员与学情」页签：学情预警卡含「提醒预警学员（3）」、每行「提醒」按钮与最近提醒已读状态 |
| `hub-v14-reminder-modal.png` | 发送学情提醒弹窗（单人）：标题含学员姓名，预填基于预警原因的提醒文案 |
| `hub-v14-homework-export.png` | 教师作业卡顶部「成绩汇总 CSV」入口与作业列表 |
| `hub-v14-exam-export.png` | 教师正式考试卡「成绩汇总 CSV」入口与已有考试 |
| `hub-v14-homework-batch.png` | 作业批改弹窗批量条：全选半选状态、「0–100 分」、统一评语、批量批改 |
| `hub-v14-exam-bank-pick.png` | 新建正式考试弹窗展开题库面板，勾选 2 题并显示「加入所选（2）」 |
| `hub-v14-exam-bank-prefilled.png` | 题库题目加入后自动预填题干、选项、正确答案与解析 |
| `hub-v14-student-home.png` | 学员王五桌面首页「老师提醒」卡：1 条未读 + 1 条已读 |
| `hub-v14-mobile-student-reminder.png` | 390px 学员首页提醒卡，未读 / 已读两条与整宽「知道了」按钮 |
| `hub-v14-mobile-homework-batch.png` | 390px 教师作业批改弹窗，批量条输入与按钮整宽、无横向溢出 |

## 5. 本轮未做与边界

- **真实模型仍未接入**：默认 `AI_MOCK=1` 本地演示；此前记录的 RelayCore 渠道实测 403 `GROUP_DELETED` 不可用，暂无可用 Key，本轮未接真实模型。
- **AI 教师写操作未做**：小测草稿写入、批量评语生成等工具调用与二次确认留待后续；本轮提醒与批量评分均为教师在界面直接操作。
- **正式考试选项乱序 / 多次取最高未做**：本轮完成的是「从班级题库多选预填」，与随堂测验的乱序 / 重答能力暂未合并。
- **提醒仅站内**：未接短信、邮件或微信推送。
- **Docker 未实测**：本机无 `docker` 命令；新增表由启动自动创建、无新增环境变量，compose 无需改动但未在容器环境跑过。
- **本地优先**：仍只在本地工作区提交并打 tag，未新建远程仓库、未推送、未部署到用户服务器。
