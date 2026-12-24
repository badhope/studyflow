# SurveyKing 考试引擎打通验收记录（v0.0.6，2026-12-24）

本轮把 v0.0.1 起就规划好的「课程 / 班级 ↔ 考试」闭环真正接通：教师在**学习不通 · AI 学习工作台**内基于 SurveyKing 引擎建卷、发布、查看成绩与试卷；学员在工作台内全流程完成考试并即时看到分数与逐题解析；通过后自动完成「考试及格」任务点。**不改任何上游代码**，全部改动位于 `integration/` 自研薄层。

> 通过「116 项 API 断言 + Playwright 无头 Chromium 桌面 / 移动端真实点击 + 建卷 / 批改弹窗断言」验收，并重建了演示基线。工作台内教师和学员都**不需要单独登录 SurveyKing**：由 integration 服务用管理员账号通过 RSA 登录 SurveyKing 管理接口完成建卷、发布、删除；学员作答由 integration 调用公开交卷接口 `POST /api/public/saveAnswer` 完成真实判分后回写本地成绩。

## 1. 新增能力

### 1.1 教师：配置班级考试

- 班级页新增「正式考试」卡片（`SurveyKing 引擎 · 自动判分`），点「新建考试」打开建卷弹窗：
  - 标题（≤80 字）、关联课程（仅本班已绑定课程）、及格线（留空默认 `min(60, 总分)`，0–100）、限时（0–600 分钟，0 表示不限时）、开考 / 截止时间（可选，`datetime-local`）、考试说明（≤2000 字）。
  - **「作为课程任务点」默认勾选**：创建时自动写入任务点 `source=integration_exam`，标题「考试及格：<标题>」，达到及格线即完成。取消勾选则不生成任务点；之后可在考试行内点「设为任务点」补绑（v0.0.6 验收时补上的入口）。
  - 动态题目块：支持**单选、多选、判断**三种客观题，每题可设分值（1–100）、题干、选项、正确答案与解析；可增删题目，切换题型自动重渲染；弹窗底部实时提示题目数与总分。
  - 可「保存草稿」或「创建并发布」。创建时先调用 SurveyKing `POST /api/project/create` 生成试卷项目（`mode=exam`），成功后再写本地表；SurveyKing 失败返回 502 且不产生本地脏记录，本地写库失败会尝试回滚删除 SurveyKing 项目。
- 考试行展示：状态（草稿 / 进行中 / 已结束 / 已截止）、任务点标签、已交 x / 总人数、平均分、及格人数；行内操作随状态变化：发布考试、结束考试、重新发布、设为任务点（未绑定时）、成绩 / 试卷、删除（已有提交时返回 409，禁止删除）。

### 1.2 学员：工作台内完成整场考试

- 工作台首页新增蓝色「正式考试待完成 · N 场」横幅与「去考试」按钮；hero 副标题同步补充正式考试；班级页新增「正式考试」区块，显示状态（待完成 / 已及格 · 分数 / 未及格 · 分数 / 未开考 / 已结束 / 已截止）。
- 整页考试路由 `#/student/exam/:id`：
  - **考前须知**：题量、总分、及格线、限时、开考 / 截止时间、作答规则（严肃考试、倒计时结束自动交卷等）；已交卷直接显示成绩单。
  - **计时与作答**：点「开始作答」调用 `POST /api/student/exams/:id/start` 写入 / 复用 `integration_exam_attempt`，返回剩余秒数；页面倒计时，每 12 秒与服务端校准，剩余 ≤60 秒红色脉冲提醒，归零自动交卷；中途刷新按服务端 `expires_at` 续算，不限时考试不显示倒计时压力。
  - **交卷**：手动交卷要求全部题目已答；服务端重新校验考试状态、时间窗、尝试是否超时（15 秒宽限）、答案合法性，再调用 SurveyKing 真实判分，写入 `integration_exam_submission` 与 `exam_submit` 事件；每人一次，重复交卷返回 409。
  - **成绩单与逐题复盘**：显示得分、是否及格、用时；逐题展示题干、选项（同时标注「正确答案」与「你的选择」，错选红标）、解析与得分。学员接口全程隐藏 `projectId`，未交卷时题目不下发正确答案与解析。

### 1.3 成绩、试卷与重考

- 教师点「成绩 / 试卷」打开弹窗：考试信息（课程、及格线、时长、时间窗、SurveyKing 项目 ID、状态）、统计（已交 / 及格 / 平均分）、学员成绩列表（合格 / 未合格标签、得分、用时、交卷时间）与「重置重考」按钮；下方展示整卷题干、选项、标准答案与解析。
- 「重置重考」删除本地该学员的 submission 与 attempt（SurveyKing 侧历史答卷保留），学员恢复待考；重置后教师关闭考试仍会拦截。
- 任务点判定：`isTaskPointDone` 在 `source=integration_exam` 时读取 `integration_exam_submission.passed=1`；随成绩实时 ✓ / ○ 切换。

### 1.4 数据与接口

- 新增 3 张表（`integration_*` 共 17 张 + `learn_event`）：
  - `integration_exam`（class_id、course_id、teacher_id、title、description、project_id UNIQUE、questions JSON、question_count、total_score、pass_score、duration_min、start_at、end_at、status draft / published / closed）
  - `integration_exam_attempt`（exam_id + user_id 主键、started_at、expires_at）
  - `integration_exam_submission`（exam_id + user_id 主键、class_id、answer_id、score、total_score、passed、answers_json、detail_json、duration_sec、submitted_at）
- `integration_task_point.source` 新增 `integration_exam`；`/api/student/overview` 新增 `pendingExams` 与 `stats.pendingExamCount`；学员 / 教师班级详情新增 `exams`。
- 新增事件类型：`exam_create / exam_publish / exam_close / exam_start / exam_submit / exam_reset / exam_delete`，均已接入双端学情动态文案。
- integration 新增环境变量：`SURVEYKING_URL`（默认 `http://127.0.0.1:1991`）、`SURVEYKING_ADMIN_USER`（默认 `admin`）、`SURVEYKING_ADMIN_PASSWORD`（默认 `123456`）；`deploy/docker-compose.yml` 与 `.env.example` 已同步补好。

## 2. 端到端实测记录

### 2.1 演示基线（最终状态）

- 班级 id=1「2026 秋季 Python 1 班」：成员 张三 / 李四 / 王五，绑定课程《Python 程序设计基础》，4 个任务点（视频课时、考试及格、测验及格、作业及格）。
- 正式考试 id=19「Python 程序设计期中考试」：SurveyKing 项目 `TE7FSW`，5 题（3 单选 + 2 多选）各 20 分，总分 100，及格 60，限时 30 分钟，已发布，题目均带解析。
- 提交：张三 100 分（及格，用时约 15 分钟）、李四 40 分（未及格，用时约 11 分钟）、王五待考；教师统计：已交 2/3、及格 1、平均 70。
- 王五首页此时有签到、正式考试、随堂测验、作业四条待办横幅。

### 2.2 UI 与 E2E 验收（Playwright，全部通过）

| 阶段 | 操作 | 结果 |
|---|---|---|
| A 建卷 | 教师工作台 → 班级页 → 新建考试，填单选 1 题 50 分 → 保存并发布 | 考试行出现「进行中 / 任务点」标签；随后删除临时考试，无残留 |
| B 成绩与作答 | 打开成绩 / 试卷弹窗断言项目 ID、统计、标准答案；王五登录进入考试页开始作答，完成 5 题（故意错 1 题多选）并交卷 | 得分 80，及格；成绩单逐题复盘正确显示「正确答案 / 你的选择」、解析与用时；任务点变 ✓；交卷后首页考试横幅消失 |
| C 移动端 | 390×844 视口打开班级页、作答页、成绩单页 | 页面宽度与视口一致（`scrollWidth=390`，无横向溢出），顶栏 61px 单行；倒计时与交卷栏排版正常 |
| 补绑任务点 | 新建一个取消勾选任务点的考试（单题 100 分）→ 发布 | 行内出现「设为任务点」且无任务点标签；点击后出现「任务点」标签、按钮消失；删除清理成功 |

页面运行期 `pageerror` 为空，接口请求无 4xx / 5xx 异常（验收脚本断言 `PAGE ERRORS: []`、`BAD RESPONSES: []`）。

### 2.3 API 级验证（临时班级，116 项断言全部通过）

覆盖：创建参数校验（标题 / 课程归属 / 及格线 / 时长 / 时间窗 / 题目结构 / 单选与多选选项校验，共 17+ 项）；草稿对学员不可见；发布 / 关闭 / 重新发布；未交卷防泄题字段检查（无 `correct` / `analysis` / `projectId`）；计时复用与剩余时间；非法选项、单选多值、未开始交卷返回 400；满分 / 部分得分（多选少选 0 分）/ 空卷 0 分；重复交卷 409；复盘与任务点 ✓↔○；教师统计；重置重考；有提交禁删 409；未开考 / 已截止拦截；删除同步 SurveyKing；默认及格线；计时耗尽与重新开始；手动补绑任务点；重置后关闭考试拦截。验收结束后测试班与 SurveyKing 测试项目均已清理。

## 3. 截图（docs/screenshots/）

| 文件 | 内容 |
|---|---|
| `hub-v6-teacher-class.png` | 教师班级页：正式考试卡片（已交 2/3、及格 1、平均 70 分）与 v0.0.5 各模块 |
| `hub-v6-exam-builder.png` | 建卷弹窗顶部：标题、课程、及格线、时长、时间窗、说明、任务点开关与第 1 题 |
| `hub-v6-exam-builder-questions.png` | 建卷弹窗题目区：单选与多选（正确答案勾选） |
| `hub-v6-exam-grader.png` | 成绩 / 试卷弹窗：项目 ID、统计、学员成绩、逐题标准答案与解析 |
| `hub-v6-student-home.png` | 王五首页：签到、正式考试待完成、随堂测验待完成、作业待完成四条横幅 |
| `hub-v6-student-class.png` | 王五班级页：正式考试「待完成」与测验 / 作业 / 讨论等模块 |
| `hub-v6-exam-intro.png` | 考前须知：题量、总分、及格线、限时、开考 / 截止时间与作答规则 |
| `hub-v6-exam-taking.png` | 桌面作答页整卷：倒计时、5 道题、交卷栏不再遮挡题目 |
| `hub-v6-exam-result.png` | 80 分成绩单与逐题复盘：正确答案 / 你的选择、错选红标与解析 |
| `hub-v6-student-home-after.png` | 交卷后王五首页：正式考试待完成横幅消失 |
| `hub-v6-mobile-class.png` | 移动端 390×844 班级页考试区 |
| `hub-v6-mobile-exam-taking.png` | 移动端作答页（倒计时与题目） |
| `hub-v6-mobile-exam-result.png` | 移动端成绩单（80 分） |

## 4. 已知边界

- 自动判分仅支持**单选、多选、判断**三种客观题；填空、简答等主观题与人工阅卷尚未接入（SurveyKing 原生支持，薄层暂未开放）。
- 每名学员同一场考试一次作答机会；教师「重置重考」仅清本地成绩与计时记录后允许重考，SurveyKing 侧历史答卷保留，不做多次成绩历史对比。
- 未做逐用户 SurveyKing 单点登录：工作台内建卷 / 作答 / 判分 / 复盘全程免 SurveyKing 账号；若直接访问 `exam.localhost:8088` 的 SurveyKing 原生站点，仍需其自身账号。`SURVEYKING_ADMIN_PASSWORD` 需与 SurveyKing 实际管理员密码一致，否则建卷 / 发布返回 502。
- 暂无防作弊能力（切屏检测、摄像头监考、题目 / 选项乱序、禁止复制等）；开考 / 截止时间按服务器本地时区解析；倒计时以服务端 `expires_at` 为准，断网时无法交卷（恢复后可交）。
- 异常边界：发布时先同步 SurveyKing 状态，失败则保持草稿可重试；结束时 SurveyKing 同步失败仅本地置 closed 并在响应中标记 `engineSynced=false`、写日志；SurveyKing 侧手动删除项目后，本地考试将无法交卷（返回 502），删除本地考试时 `engineSynced=false` 不阻断。