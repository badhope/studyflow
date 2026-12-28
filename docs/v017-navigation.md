# v0.17.0 多级导航与可跳转入口验收

日期：2026-12-28 · 线上：`https://study.badhope.top` · 版本：`0.17.0` · schemaVersion：`1`

## 一、这版解决什么

班级页和首页此前把课程、作业、测验、考试、资料、通知、直播、签到、投票、抢答、分组、讨论、预警、成员、AI 导师等十几块内容堆在一条长页面里，学员和教师都得一路下滑找东西。这一版按「**用什么点什么**」重排信息架构：

1. **一级分栏**：保留「学习与作业 / 课堂互动 / 签到与提示」（学员）与「教学与作业 / 课堂互动 / 学员与学情」（教师）。
2. **二级分区导航**：每个一级分栏下再挂一条吸顶可横滑的分区导航，只展示当前分区卡片，其余分区收起，不再整页铺开。
3. **三级实体直达**：班级概览卡、课程封面、测验 / 考试 / 作业标题、学员姓名、首页统计卡、班级卡、消息里的班级名都改成可点击入口，点进去直接到对应页面或分区。
4. **URL 深链**：当前分栏、当前分区写入 Hash（`?tab=teach&sec=homework`），刷新、收藏、分享后原地恢复；旧版 `?focus=xxx` 深链继续兼容，落地后自动改写成新的 `tab / sec` 并清掉 `focus`。

## 二、信息架构对照

### 学员班级页

| 一级分栏 | 二级分区 | 直达入口示例 |
| --- | --- | --- |
| 学习与作业 | 班级课程 / 作业 / 随堂测验 / 正式考试 / 课程资料 / 课程通知 / 直播课堂 | 概览卡「班级课程 / 随堂测验 / 作业 / 课程资料」→ 对应分区；课程封面、测验 / 考试 / 作业标题 → 详情页 |
| 课堂互动 | 班级群聊 / 课堂投票 / 课堂抢答 / 我的分组 / 主题讨论 | 首页「课堂抢答进行中」→ `?tab=interact&sec=rush` |
| 签到与提示 | 签到记录 / 学习提示 | 首页「课堂签到进行中」→ `?tab=checkin&sec=records` |

### 教师班级页

| 一级分栏 | 二级分区 | 直达入口示例 |
| --- | --- | --- |
| 教学与作业 | 课程与任务点 / 课程资料 / 作业 / 随堂测验 / 班级题库 / 正式考试 | 概览「待批改」下「作业 0 → / 考试 0 →」分别到 `sec=homework` / `sec=exam` |
| 课堂互动 | 课堂签到 / 课程通知 / 班级群聊 / 直播课堂 / 课堂投票 / 课堂抢答 / 随机分组 / 主题讨论 | 教师首页工具链接全部改为 `sec=` 直达 |
| 学员与学情 | 学情预警 / AI 学习导师 / 薄弱知识点 / 学员名单 / 学情动态 | 概览「班级学员 / 需要关注 / 任务点平均完成率」→ 成员 / 预警 / 3D 分析；点学员姓名（预警名单或成员表）打开学情抽屉 |

### 学习分析页

- 学员 / 教师分析页新增页内分区跳转条：**知识星图 / 下一步怎么学 / 课程进度**（教师为 **班级知识星图 / 班级薄弱点 / 学员画像**）。
- 4 张统计卡全部可点：课时卡进课程，自测正确率跳到补弱点，知识点掌握跳到星图，云端同步回班级列表；教师端对应进入画像 / 薄弱点 / 星图。
- 教师分析页支持 `#/analysis?class=1` 指定班级，切换班级下拉后同步 URL；顶部「学习分析」高亮兼容查询参数。

### 首页转化

- 学员首页：4 张统计卡变成链接（在学班级 / 在学课程 / 任务点完成 / 学习时长）；班级卡整卡可点、可键盘 Enter / Space 进入；待完成测验 / 作业 / 考试横幅内每一项独立直达详情；老师提醒、群聊、课程通知里的班级名直达对应分区或群聊。
- 教师首页：课程班级卡整卡进入课堂；备课卡已完成步骤可点；工具区 7 个入口全部指向具体 `sec=`。
- 班级页顶部返回按钮改为面包屑：`学习工作台 / 班级空间 / 班级名`（教师为 `教学工作台 / 班级管理 / 班级名`），手机端单行省略不换行。

## 三、实现要点

- `integration/web/app.js`
  - 新增 `mountPanelSections(defs)`：为 `.class-panel / .student-panel` 注入 `.workspace-subnav` 二级分区导航。
  - `setupWorkspaceTabs(storageKey, defaultTab, options)` 扩展 `sections / requestedTab / requestedSection / syncHash / baseHash`：按 `data-panel-section` 只显示当前分区（其余 `.sub-hidden` + `aria-hidden`），各分栏独立记忆分区，支持左右方向键、点击滚动、URL 同步（`history.replaceState`）；返回 `{ activate, activateSection, getState }`。
  - 新增 `stripHashParam(name)`，旧 `focus` 深链落地后只移除 `focus`，保留 `tab / sec`。
  - 路由支持 `#/analysis?class=` 与 `#/student?focus=classes`，参数传入 `renderStudentHome` / `renderTeacherAnalysis`。
  - 学员学情抽屉：`openMemberDetail(uid)` 展示综合分、任务点进度、签到、考试均分、学情判断与下一步，可进入 3D 画像（点击时关闭抽屉）或直接唤起提醒弹窗。
  - 修复实现中发现的两个 bug：学员班级页漏调 `mountPanelSections(studentSections)`；`syncHash` 对已带 `#` 的 `baseHash` 再次拼 `#` 导致 `##/student/class/1` 双井号。
- `integration/web/app.css`
  - 新增 v0.17 样式段：吸顶横滑二级导航、可点击概览卡 / 统计卡 / 班级卡 / 教师课程卡 / 课程封面、行标题按钮、会员抽屉、分析页跳转条与统计卡、首页横幅条目列表；分析页亮暗主题均适配；手机端二级导航按钮 ≥40px、学情抽屉 2 列、面包屑单行省略、全页零横向溢出。
- `integration/web/sw.js`、`integration/server/package*.json`、`apps/ai-engine/package*.json`、`apps/ai-engine/src/server.js`、`apps/ai-engine/test/engine.test.js`：版本统一 `0.17.0`，SW 缓存 `studyflow-v0.17.0-1`。

## 四、验收结果

- 线上 `/api/health` → `version: 0.17.0`，`schemaVersion: 1`；`/sw.js` → `studyflow-v0.17.0-1`。
- v0.17 专项 Playwright 端到端 **65 / 65 通过**（真实登录学员 / 教师，桌面 1440×900 + 手机 390×844）：
  - 学员首页统计卡 / 班级卡可点、`?focus=classes` 保留；班级页 3 个二级分区导航、默认只显示 `courses`、`tab/sec` 同步 URL、分区切换、签到分栏切换不重载。
  - 旧深链 `?tab=study&focus=resources`、`?focus=chat` 自动改写为 `tab / sec` 并清掉 `focus`；学员分析页 3 个跳转、4 张统计卡可点、跳转滚动到位。
  - 教师首页课程卡整卡可点、7 个工具链接指向 `sec=`；教师班级页 3 个二级分区、概览 3 张可跳卡 + 待批改 2 条直达、`learn/members` 只显示成员卡；学员姓名打开学情抽屉（4 格指标 + 2 段说明 + 3D 分析入口）、可关闭；互动 / 学情分区切换、旧 `focus=quiz / member` 深链映射正确。
  - 教师分析页 `?class=1` 保持班级、3 个页内跳转、4 张统计卡可点、跳转到学员画像。
  - 手机端：学员首页 / 学员班级（二级导航 40px）/ 学员分析 / 教师班级 / 教师成员分区 / 学情抽屉（2 列）全部无横向溢出；全流程零 JS pageerror。
- AI 引擎单测 **12 / 12 通过**。
- 截图 6 张入库 `docs/screenshots/v17/`：
  - `v17-student-class-desktop.webp` 学员班级概览 + 二级分区导航
  - `v17-teacher-class-desktop.webp` 教师班级概览可跳卡 + 二级分区导航
  - `v17-member-sheet-desktop.webp` 学员学情抽屉
  - `v17-teacher-analysis-desktop.webp` 教师分析页内跳转条与可点统计卡
  - `v17-student-class-mobile.webp` 手机学员班级分区导航与测验空态
  - `v17-teacher-class-mobile.webp` 手机教师班级分区导航与签到分区

## 五、改动文件

- `integration/web/app.js`：多级导航 helpers、学员 / 教师班级页分区与深链、首页可跳实体入口、学员 / 教师分析页跳转条与统计卡、路由查询参数、学情抽屉。
- `integration/web/app.css`：v0.17 多级导航与入口样式、暗色 / 亮色主题、手机适配、移动端面包屑单行省略。
- `integration/web/sw.js`、`integration/server/package*.json`、`apps/ai-engine/package*.json`、`apps/ai-engine/src/server.js`、`apps/ai-engine/test/engine.test.js`：版本统一 `0.17.0`。
- `README.md`、`docs/v017-navigation.md`、`docs/screenshots/v17/*.webp`：文档与截图。
