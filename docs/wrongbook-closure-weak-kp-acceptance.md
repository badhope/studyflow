# v0.0.23 错题本闭环与薄弱知识点趋势验收记录

日期：2026-12-25

## 目标

v0.0.22 已经让学员能把错题组成重练卷并导出，这一轮把错题本剩下三件「用起来」的事补齐，并把错题数据带给教师：

1. 错题本可以手动移除不想再留的题；
2. 最近重练可以分页查看、单独删除某套记录；
3. 学员错题本和教师班级页都能看到「薄弱知识点」与最近测评走势。

继续遵循人类可读界面约束：大字、留白、低密度、大点击目标，桌面 1440×960 与手机 390×844 零横向溢出。

## 数据模型

新增第 31 张集成表 `integration_wrong_removal`（启动自动建表，无新增环境变量）：

| 字段 | 说明 |
|---|---|
| `id` | 自增主键 |
| `user_id` | 学员 ID |
| `question_hash` | 错题去重键的 40 位 SHA-1（与掌握记录、错题 `id` 同口径） |
| `removed_at` | 移除时间，`DATETIME(3)`，`(user_id, question_hash)` 唯一 |

语义：

- 移除时间不早于该题最近出错时间时，题目从错题本、摘要与组卷池里隐藏；
- 同一道题之后在随堂测验或正式考试里再次做错（出错时间晚于移除时间），会自动重新回到错题本；
- 已移除的题不能再标记掌握，也不能被重复移除；
- 掌握表 `integration_wrong_mastery` 不变；重练卷表 `integration_wrong_practice` 不变。

## 接口

### 错题本手动移除

`DELETE /api/student/wrong-book/:id`（学员）

- `id` 必须是 40 位十六进制错题编号，否则 400；
- 只能移除自己当前错题本中已解锁的题，不存在 / 已移除 / 他人错题 404；
- 返回 `{ ok: true, summary, lockedQuizzes, items }`，`summary.removed` 为当前被手动移除的题数；
- 之后新的测验 / 考试再次做错会自动恢复展示。

### 重练记录分页与删除

`GET /api/student/wrong-book/practices?page=1&pageSize=20`（学员）

- `page` 从 1 开始，非法页码 400；
- `pageSize` 1–20，默认 20；非法值 400；
- 页面超出总页数时自动回到末页；
- 返回 `{ practices, total, page, pageSize, totalPages }`，兼容旧调用只读 `practices`。

`DELETE /api/student/wrong-book/practice/:id`（学员）

- 只允许删除自己的重练卷（未交卷 / 已交卷均可），不存在或非本人 404；
- 返回 `{ ok: true, id }`；删除重练记录不影响错题本与掌握状态。

### 薄弱知识点趋势

`GET /api/student/wrong-book/weak-kps`（学员）

`GET /api/teacher/classes/:id/weak-kps`（教师，仅本人班级）

样本口径：

- 随堂测验：每位学员取最高分的一次作答；
- 正式考试：每位学员取最高已批改的一次作答（与学情预警、错题本口径一致）；
- 简答题与待批改主观题不计入知识点答对率；
- 题目知识点优先取试卷快照，旧快照按「题型 + 题干 + 选项」回查班级题库，查不到归「未分类」；
- 趋势按「测评事件」计算，而不是按单道题：一次测验 / 一次考试里同一知识点的多道题合成一个事件，避免同卷题序被当成走势；最近 5 次测评平均答对率对比之前 5 次，差值 ≥ +10% 记为 `up`、≤ -10% 记为 `down`，其余 `flat`；不足 6 次测评时为 `new`。

返回：

```json
{
  "summary": { "sampleCount": 26, "knowledgePointCount": 8, "studentCount": 3 },
  "knowledgePoints": [
    {
      "name": "函数进阶",
      "total": 6,
      "correct": 3,
      "wrong": 3,
      "accuracy": 50,
      "recentAccuracy": 60,
      "previousAccuracy": 0,
      "delta": 60,
      "trend": "up",
      "assessmentCount": 6,
      "studentCount": 1,
      "wrongStudents": [],
      "wrongStudentCount": 0,
      "pending": 3,
      "mastered": 0
    }
  ]
}
```

- 学员端附 `pending / mastered`（来自当前错题本），排序优先「还有待攻克错题」的知识点，再按答对率从低到高，「未分类」放最后；
- 教师端附 `wrongStudents`（答错学员姓名）与 `wrongStudentCount`，按答对率从低到高，「未分类」放最后；
- 不返回任何题干、选项、答案或解析，避免通过趋势接口泄露未解锁错题。

## 前端界面

### 学员错题本 `#/student/wrong-book`

- 摘要下方新增「知识点掌握进度」卡片：显示前 4 个最需要先补的知识点，每个含知识点名、趋势标签（`↑ 进步 +60%` / `↓ 需加强 -20%` / `→ 持平` / `首次统计`）、答对率进度条、近 5 次测评答对率、之前对比、累计错题与待攻克数量；其余知识点折叠到「查看另外 N 个知识点」；
- 每张错题卡操作区新增「移除这道题」，点击有浏览器确认提示；移除后摘要与列表即时刷新；
- 「最近重练」改为分页展示每页 5 套：显示共 N 套、上一页 / 下一页与「第 N / M 页」；每套记录右侧独立「删除」按钮，点击确认后删除并刷新页码；重练记录行本身仍可点击进入作答 / 结果页；
- 空错题本、空重练记录、首屏加载失败兜底保持原样。

### 教师班级页 `#/teacher/class/<id>` ·「学员与学情」页签

- 在学情预警卡与班级学员表之间新增「薄弱知识点」卡片：显示前 4 个班级最薄弱知识点，其余折叠；每项展示知识点名、趋势标签、全班答对率进度条、答对率、答错次数 / 总次数、出错人数与学员姓名预览；
- 没有测验或考试数据时显示空态说明。

## 验收结果

| 项目 | 结果 |
|---|---|
| 专项 API `/tmp/api_v23.py` | **48 / 48** 通过 |
| Playwright 桌面 1440×960 + 手机 390×844 E2E `/tmp/e2e_v23.py` | **27 / 27** 通过 |
| StudyFlow 引擎单测 | **12 / 12** 通过，版本对齐 `0.0.23`，免费池 62 / 62 可用 |
| 数据库 | 31 张 `integration_*` 表，`integration_wrong_removal` 自动创建 |
| 手机 390px | 学员趋势卡、错题卡、重练分页卡与教师薄弱知识点卡零横向溢出 |
| 演示数据 | 已恢复基线：测验 2、考试 1、题库 4、任务点 6、掌握记录 0、重练卷 0、移除记录 0；李四错题本 1 道待攻克 |

API 验收覆盖：

- 未登录 / 学员访问教师端 / 教师访问非本人班级、非法错题编号校验；
- 构造综合测验与 6 次同知识点测评：学员趋势 `accuracy=50% / recent=60% / previous=0% / delta=+60 / trend=up`，按 6 次测评事件统计；
- 教师班级趋势正确聚合 4 次答题、50% 答对率、出错学员李四；
- 手动移除：成功隐藏、摘要 `removed=1`、重复移除 404、他人错题 404、教师接口 401/403、已移除题不能标记掌握、移除后趋势仍保留测评样本但待攻克减少；
- 重练分页：7 套记录第 1 页 5 条 / 第 2 页 2 条、按创建倒序、非法 `page` / `pageSize` 400、超页自动回末页；
- 重练删除：本人删除成功、重复删除 404、他人删除 404、删除后不可再访问、总数与页数同步变化；
- 清理后演示基线恢复。

E2E 验收覆盖：

- 桌面学员：趋势卡标题与 4 个默认知识点、函数进阶「进步 +60% · 50% · 待攻克 3 道」、循环结构 25%、折叠区可展开、错题卡移除入口、错题卡 / 重练卡截图、重练分页 5 → 2 → 5、删除后共 6 套、移除错题后累计错题 6、零 JS 报错、无横向溢出；
- 桌面教师：进入「学员与学情」后薄弱知识点卡展示函数进阶 +60%、循环结构、出错学员李四、无横向溢出、零 JS 报错；
- 手机学员：趋势卡 / 错题卡 / 重练卡截图，重练分页与第 2 页 1 条，全部无横向溢出、零 JS 报错；
- 手机教师：薄弱知识点卡可读、无横向溢出、零 JS 报错。

## 截图

- `docs/screenshots/hub-v23-student-weak-kp.png`：桌面学员错题本「知识点掌握进度」卡；
- `docs/screenshots/hub-v23-student-wrong-card.png`：桌面错题卡与「移除这道题」入口；
- `docs/screenshots/hub-v23-student-practices.png`：桌面「最近重练」分页与删除；
- `docs/screenshots/hub-v23-teacher-weak-kp.png`：桌面教师班级「薄弱知识点」卡；
- `docs/screenshots/hub-v23-mobile-weak-kp.png`：手机 390px 学员趋势卡；
- `docs/screenshots/hub-v23-mobile-wrong-card.png`：手机 390px 错题卡与移除入口；
- `docs/screenshots/hub-v23-mobile-practices.png`：手机 390px 重练分页与删除；
- `docs/screenshots/hub-v23-mobile-teacher-weak-kp.png`：手机 390px 教师薄弱知识点卡。

## 已知边界

- 错题移除没有「回收站 / 撤销」入口；之后在测验或考试里再次做错会自动恢复；
- 重练记录删除不可恢复，未交卷的重练卷删除后不能继续作答；
- 薄弱知识点趋势只覆盖有自动判分的客观题；只有 1 次测评时显示「首次统计」，不做虚假趋势；
- 趋势按测评事件等权平均（一次测评内同一知识点多题先合并为该次测评的答对率），不按题目数量加权；
- 教师端趋势为班级聚合视角，不按行政班 / 学期拆分；跨班学员在学员端会把所有已加入班级的测评合并统计；
- 重练成绩仍独立于课程成绩与任务点，不进入学情预警综合分。

## 涉及文件

- `integration/server/src/index.js`：第 31 张表 `integration_wrong_removal`、`DELETE /api/student/wrong-book/:id`、重练分页 / 删除、学员与教师薄弱知识点趋势聚合与接口；
- `integration/web/app.js`：错题移除、重练分页 / 删除、学员知识点掌握趋势卡、教师薄弱知识点卡；
- `integration/web/app.css`：v0.0.23 样式与 640px 手机适配；
- `apps/ai-engine/package.json`、`apps/ai-engine/src/server.js`、`apps/ai-engine/test/engine.test.js`：版本对齐 `0.0.23`；
- `README.md`、`docs/architecture.md`、`integration/README.md`、`docs/runbook.md`：v0.0.23 文档同步；
- `docs/wrongbook-closure-weak-kp-acceptance.md`：本验收记录；
- `docs/screenshots/hub-v23-*.png`：8 张验收截图。