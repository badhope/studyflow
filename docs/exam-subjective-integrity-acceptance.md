# v0.0.7 验收记录 · 考试增强：简答题人工阅卷、切屏监测、成绩导出与四维学情

- 日期：2026-12-24
- 范围：`integration/server/src/index.js`、`integration/web/app.js`、`integration/web/app.css`
- 基线：`v0.0.6`（SurveyKing 正式考试打通）

## 1. 本轮新增能力

### 1.1 简答题与人工阅卷

- 建卷新增题型 **简答题（subjective）**：题干、分值、参考答案（选填，最多 1000 字）、解析；学员作答最多 2000 字，允许留空。
- **全简答考试完全本地托管**：不创建 SurveyKing 项目（`project_id` 为空），发布 / 结束 / 删除不依赖 SurveyKing；交卷生成 `local_<hex>` 答卷 ID。
- **混合卷（客观 + 简答）**：只把单选 / 多选 / 判断题提交给 SurveyKing 判分，客观题得分即时回写；简答题保存原文并置 `pending_grade=1`，此时总分 = 客观题得分、`passed=false`、不解锁「考试及格」任务点。
- **教师阅卷**：新增 `POST /api/teacher/exams/:id/grade`（`{ userId, scores: { [questionId]: number } }`），要求每题必填、0 到题分；支持重复改分。批改后重算 `subjective_score`、总分、及格状态与 `detail_json`，并同步「考试及格」任务点完成 / 回退；写入 `exam_grade` 学情事件。
- **成绩单与复盘**：待批改时展示「待批改 · 客观题 X 分」，简答题显示「待教师批改」、学员原文与提示，**不泄露参考答案与解析**；批改后展示客观 + 主观细分、每题得分、参考答案与解析，满分标「满分」、否则标「已评分」。
- **教师阅卷弹窗**：统计新增「待批改 N 人」；提交列表按待批改优先、分数降序排列；逐题展示学员作答、参考答案、得分输入与保存按钮；纯客观卷不渲染阅卷区。

### 1.2 切屏监测

- 作答页监听 `visibilitychange` 与 `window blur`（1.2 秒去重），通过新增 `POST /api/student/exams/:id/integrity`（`kind=visibility|blur`）上报；服务端校验未开始 400 / 非进行中或已交卷 409 / 非法类型 400，计数上限 99。
- 作答页头部显示「已切屏 N 次」徽标，上报成功弹出提示；交卷时把 `attempt.switch_count` 复制进成绩记录，`exam_submit` 事件携带该字段。
- 教师端成绩列表、阅卷弹窗与 CSV 均展示切屏次数；学员成绩单也显示切屏次数。
- **边界**：当前仅记录与提示，不离线强制交卷、不阻断作答；切屏事件依赖浏览器可见性 / 焦点事件，无法覆盖全部作弊方式。

### 1.3 成绩 CSV 导出

- 新增 `GET /api/teacher/exams/:id/export.csv`（仅教师）：UTF-8 BOM + CRLF，`Content-Disposition` 同时提供 ASCII 与 `filename*=UTF-8''` 文件名。
- 列：姓名、邮箱、状态、总分、满分、客观题得分、主观题得分、是否及格、用时(秒)、切屏次数、交卷时间、逐题得分；包含未交卷与待批改行，状态分别标记「未交卷 / 待批改 / 已批改」。

### 1.4 综合成绩与学情预警纳入考试维度

- 班级存在非草稿正式考试时，综合成绩权重切换为 **任务点 30% + 签到 20% + 课程进度 20% + 考试 30%**；无考试的班级保持原任务点 40% + 签到 30% + 进度 30%。
- 每名学员的考试平均分按百分制折算，只统计**已批改**考试；待批改考试不计入平均分，在学员行显示「+待批改」，无已批改成绩时显示「待批改」或「—」。
- 教师学情卡新增「考试平均分」指标与学员表「考试」列；预警规则新增：已批改考试平均分 < 40 记「重点关注」，< 60 记「需要关注」；学情卡权重提示按班级实际维度动态生成。

### 1.5 顺手修复

- **管理员登录误触限速**：`/api/auth/login` 先查 `admin_users`，管理员直接走 PlayEdu 后台登录接口，不再先调用学员前台接口产生失败登录；此前教师连续登录会被 PlayEdu 前台失败计数限速。
- **长弹窗无法纵向滚动**：`.modal-body` 补 `flex: 1 1 auto; min-height: 0;`，阅卷弹窗可正常滚动到后续学员与「试卷与标准答案」。
- **移动端教师班级页横向溢出**：`.grid-2 > * { min-width: 0 }`，班级学员表包 `.table-scroll` 内部横向滚动；390px 宽下教师班级页、阅卷弹窗与学员成绩单均无页面横向溢出。

## 2. 数据与接口变更

- 迁移（启动自动执行，幂等）：
  - `integration_exam.project_id` 改为可空；
  - `integration_exam_attempt` 新增 `switch_count`（默认 0）；
  - `integration_exam_submission` 新增 `objective_score`、`subjective_score`、`pending_grade`、`graded_at`、`graded_by`、`switch_count`；旧提交按 `score` 回填 `objective_score`。
- 新接口：`POST /api/student/exams/:id/integrity`、`POST /api/teacher/exams/:id/grade`、`GET /api/teacher/exams/:id/export.csv`。
- 扩展字段：教师考试详情 `submissions[]` 新增 `pendingGrade / objectiveScore / subjectiveScore / switchCount / gradedAt / gradedBy`，`stats.pendingGradeCount`；学员考试 `my` 与 `attempt` 新增主观题细分、待批改、切屏次数等字段；教师班级详情 `analytics.weights` 返回动态权重。
- 新事件：`exam_grade`；`exam_submit` 事件补充 `pendingGrade / objectiveScore / switchCount`。

## 3. 验收结果

### 3.1 API 自动化验收

脚本覆盖 93 项断言并全部通过（`ALL PASS: 93 assertions`），涵盖：

1. 建卷校验：简答空题干 / 分值为 0 或超 100 / 参考答案超长截断（1000 字）/ 未知题型拒绝。
2. 全简答本地托管：草稿学员不可见、不建 SurveyKing 项目即可发布、题目不泄露参考答案与解析、作答超长 400、交卷待批改、教师评分 / 改分 / 再改分、任务点随及格状态完成与回退、`exam_grade` 事件。
3. 混合卷：项目存在、切屏 `visibility` / `blur` 计数 1→2、非法类型 400、未开始 400、`attempt.switchCount` 持久化、客观 40 分交卷待批改、重复交卷 409、交卷后上报 409、教师阅卷 30→70 及格、改分 10→50 不及格再改回、学员复盘在批改前不泄露参考答案与解析。
4. CSV 导出：响应头、BOM 与表头、已批改 / 待批改 / 未交卷行、逐题得分、切屏次数、学员访问 403。
5. 纯客观回归：即时判分 100 分、无简答题时阅卷接口 400。
6. 学情分析：有考试班级四维权重 30/20/20/30、考试平均分按已批改统计；无考试班级保留 40/30/30。

### 3.2 浏览器端到端验收（Playwright / Chromium）

- 桌面全链路：教师 UI 建「单选 40 + 简答 60」临时考试并发布 → 王五作答、填写简答题 → 模拟切屏 2 次（徽标与提示出现）→ 交卷显示待批改、客观题 40 分、参考答案不泄露 → 教师阅卷弹窗看到王五待批改 / 作答原文 / 切屏 2 次 / 参考答案 → 填 45 分保存后弹窗刷新、班级页「待批改」清零 → 王五看到总分 85、简答 45/60、参考答案与切屏 2 次 → 教师重置成绩并删除临时考试、清理事件。
- 移动端 390px：学员班级页、待批改成绩单、教师班级页、教师阅卷弹窗 `scrollWidth == innerWidth == 390`（弹窗宽 350px），无页面横向溢出。
- 演示数据截图：教师班级页、建卷弹窗、阅卷弹窗（待批改 / 已批改 / 试卷与标准答案）、学员班级页、待批改成绩单、已批改成绩单、作答页、切屏提示、移动端学员班级 / 待批改成绩单 / 阅卷弹窗，全部 `pageerror` 为空。

### 3.3 演示数据现状（班级 1「2026 秋季 Python 1 班」）

- 正式考试 2 场：
  - 考试 19「Python 程序设计期中考试」（纯客观，SurveyKing 项目 `TE7FSW`）：张三 100、李四 40、王五未交。
  - 考试 53「Python 程序设计综合测验（含简答）」（2 客观 40 + 2 简答 60，SurveyKing 项目 `ot7F8v`）：张三已批改 **93**（客观 40 + 简答 26 + 27）；李四**待批改**，客观 20、切屏 2 次；王五未交。
- 学情：综合成绩权重 30/20/20/30；班级平均综合分 34，考试平均分 69（张三 97、李四 40、王五 —），预警 3 人；任务点 5 个（新增「考试及格：Python 程序设计综合测验（含简答）」）。
- 截图：`docs/screenshots/hub-v7-*.png`（13 张）。

## 4. 已知边界

- 简答题为纯文本人工阅卷，不含附件、公式编辑器与查重；暂不支持填空题、计算题、编程题等其它主观题型。
- 全简答考试不创建 SurveyKing 项目；混合卷在 SurveyKing 侧仅包含客观题，本地总分为 100 分制快照，两者题量口径不同。
- 考试平均分只统计已批改考试（待批改显示提示）；切屏监测仅记录与提示，不强制交卷、不在断网 / 离线时上报。
- CSV 为单场考试导出，暂不支持跨考试汇总导出 Excel；切屏次数上限 99。
- 未做题库抽题、选项乱序、多次作答取最高分与逐用户 SurveyKing 原生 SSO。

## 5. 截图索引

| 截图 | 内容 |
|---|---|
| `hub-v7-teacher-class.png` | 教师班级页：两场考试、待批改 / 含简答标签、四维学情与考试平均分 |
| `hub-v7-exam-builder.png` | 建卷弹窗：简答题型与参考答案输入 |
| `hub-v7-exam-grader.png` | 教师阅卷弹窗：待批改李四、切屏 2 次、简答作答与评分输入、导出 CSV |
| `hub-v7-exam-grader-graded.png` | 已批改张三：93 分，简答 26/30 与 27/30，可更新批改 |
| `hub-v7-exam-grader-paper.png` | 试卷与标准答案：客观题解析与简答题参考答案 |
| `hub-v7-student-class-pending.png` | 学员班级页：李四待批改考试行与任务点 |
| `hub-v7-student-result-pending.png` | 李四待批改成绩单：客观题 20 分、简答题待批改、不泄露参考答案 |
| `hub-v7-student-result-graded.png` | 张三已批改成绩单：93 分，客观 40 + 简答 53，参考答案与解析 |
| `hub-v7-exam-taking.png` | 学员作答页：客观题 + 简答题作答与倒计时 |
| `hub-v7-exam-switch-warning.png` | 切屏提示：徽标「已切屏 1 次」与 toast 提示 |
| `hub-v7-mobile-student-class.png` | 移动端学员班级页（390px） |
| `hub-v7-mobile-student-pending.png` | 移动端待批改成绩单（390px） |
| `hub-v7-mobile-grader.png` | 移动端教师阅卷弹窗（390px） |
