# v0.0.21 错题本知识点归类与已掌握标记 · 验收记录

- 日期：2026-12-25
- 版本：`v0.0.21`
- 范围：学员错题本按知识点归类、按学习状态 / 知识点筛选、已掌握标记与重错自动回到待攻克；教师题库 / 随堂测验 / 正式考试携带知识点；教师逐题分析展示知识点。
- 结论：**已做完**。专项 API 49 / 49、Playwright 桌面 + 手机 E2E 36 / 36、引擎单测 12 / 12 全部通过；本地服务在线，演示数据已恢复基线。

## 1. 这版解决了什么

v0.0.20 的错题本只按出错时间平铺，题目一多很难知道「我到底薄弱在哪一块」，也无法把已经弄懂的题收起来。v0.0.21 给题目加上可选的知识点，并让学员可以：

- 按「学习状态」看全部 / 待攻克 / 已掌握；
- 按「知识点」筛选，快速集中复习某一类题；
- 把弄懂的题标为「已掌握」，卡片移到后面并变绿，不再混在待攻克里；
- 如果之后在更晚的测验 / 考试里又做错同一道题，自动回到「待攻克」，不用手动改回。

## 2. 数据模型与迁移

启动时自动建表与幂等迁移，无新增环境变量：

- `integration_question` 新增 `knowledge_point VARCHAR(40) NOT NULL DEFAULT '' COMMENT '知识点（v0.0.21）'`；新建库直接包含该列，旧库通过 `addCol('integration_question', 'knowledge_point', ...)` 补齐。
- 新增 `integration_wrong_mastery`（第 29 张集成表）：
  - `id` 主键、`user_id`、`question_hash CHAR(40)`（错题内部去重键的 SHA-1）；
  - `mastered TINYINT(1)`、`mastered_at DATETIME(3) NULL`、`updated_at`；
  - 唯一键 `uk_wrong_user_hash (user_id, question_hash)`。
- `mastered_at` 使用毫秒精度 `DATETIME(3)`，并在启动迁移中把旧 `DATETIME` 升级为 `DATETIME(3)`，保证同一秒内「先做错、再标掌握」与「先标掌握、同秒再错」的判断不乱。
- 随堂测验与正式考试仍保存题目 JSON 快照，快照题目新增可选 `knowledgePoint`；题库抽题、题库选题、手动出题都会把知识点带入快照。旧快照没有该字段时，错题本与教师分析会按「题型 + 题干 + 选项」回查当前班级题库补齐，查不到归入「未分类」。

## 3. 后端改动（`integration/server/src/index.js`）

### 3.1 学员错题本增强

`GET /api/student/wrong-book` 保持原有 `{ summary, lockedQuizzes, items }` 结构，新增：

- `summary.pending`：待攻克条数；`summary.mastered`：已掌握条数；`summary.totalWrong` 仍为去重后累计错题数。
- `summary.quizWrong / examWrong` 仍按每条错题最近来源统计全部错题（含已掌握）。
- `summary.knowledgePoints[]`：`{ name, total, pending, mastered }`，按待攻克数量倒序，`未分类` 始终排最后。
- `items[]` 新增：
  - `id`：40 位 SHA-1（内部去重键的摘要，代替原内部 `key`，响应仍不返回 `key`）；
  - `knowledgePoint`：知识点或 `未分类`；
  - `mastered`：是否已掌握；已掌握时 `masteredAt` 为标记时间，否则为 `null`。
- 排序改为「待攻克在前、已掌握在后」，同组内按最近出错时间倒序；`sources` 仍按时间倒序且同秒最近来源在前。
- 重错自动重开：只有 `mastered_at >= 该题最近出错时间` 才算已掌握；掌握后又在更晚的测验 / 考试里做错，自动回到待攻克并继续累计 `occurrences`。
- 仍可重答的测验保持防泄题逻辑：只计入 `lockedWrongCount / lockedQuizCount / lockedQuizzes`，不返回题干 / 选项 / 答案 / 解析，也不可标记掌握。

### 3.2 已掌握标记接口

`PATCH /api/student/wrong-book/:id/mastery`（仅学员本人）

- 请求体：`{ "mastered": true | false }`，必须是布尔值。
- 校验：`id` 必须是 40 位十六进制；要求该题当前存在于本人的已解锁错题本中，否则 404；教师 / 未登录不可调用；其他学员拿同一 `id` 调用也只会 404。
- 成功返回 `{ ok: true, summary, lockedQuizzes, items }`（更新后的完整错题本，前端无需二次请求）。
- 标记实现：`INSERT ... ON DUPLICATE KEY UPDATE` 写 `mastered` 与 `mastered_at=NOW(3)`；取消时 `mastered=0, mastered_at=NULL`。

### 3.3 知识点贯穿出题链路

- 题库：`POST /api/teacher/classes/:id/questions`、`PUT /api/teacher/questions/:id` 接收并保存 `knowledgePoint`（trim + 最长 40 字）；`GET /api/teacher/classes/:id/questions` 与班级详情 `questionBank[]` 返回 `knowledgePoint`。
- 随堂测验：手动题 `normalizeQuestionItem` 保留 `knowledgePoint`；题库抽题把 `knowledgePoint` 写进快照。
- 正式考试：`normalizeExamQuestions` 对单选 / 多选 / 判断 / 简答保留 `knowledgePoint`；`bankQuestionToExamInput` 把题库题转为考试题时原样带入；`buildExamReview` 的逐题复盘也返回该字段。
- 教师逐题分析：`GET /api/teacher/quizzes/:id/analysis` 的 `questions[]` 新增 `knowledgePoint`（旧快照按班级题库回查补齐）。

## 4. 前端改动（`integration/web/app.js`、`app.css`）

### 4.1 教师端

- 班级题库编辑器新增「知识点（选填）」输入框，编辑时回填；题库列表题干下方显示知识点小标签。
- 新建随堂测验、新建正式考试的手动题卡片新增「知识点（选填）」输入框；正式考试「从班级题库选题」列表与加入时的预填都带入知识点；题库随机抽题与题库抽题沿用后端快照。
- 教师「逐题分析」弹窗的题号 / 题型标签后展示知识点，例如「列表与下标」「数据类型」「表达式与运算符」「函数」。

### 4.2 学员错题本

- 页头文案更新为「把做错的题收在一起，弄清一道少一道。按知识点归归类，掌握一道就标记一道……」。
- 四格摘要改为：**待攻克 / 已掌握 / 累计错题 / 待解锁**；已掌握格使用浅绿底；摘要下方一行显示「随堂测验 X 道 · 正式考试 Y 道 · 已复盘……」，不增加卡片密度。
- 新增筛选卡（`aria-label="错题筛选"`）：
  - 「学习状态」：全部 / 待攻克 / 已掌握，每个胶囊带数量；选中态为松绿实底描边；
  - 「知识点」：全部知识点 + 各知识点数量；只有存在 2 个及以上知识点时显示该行，避免只有一类题时的无效选择；
  - 胶囊最小高度 40px（手机 42px），`title` 提示该知识点待攻克 / 已掌握数量。
- 错题卡片：
  - 头部增加知识点标签；已掌握卡片增加「已掌握」标签并换成浅绿底描边；
  - 底部操作区改为「✓ 标记已掌握 / 重新标为待攻克」+「回到原卷复盘 →」；标记后保留当前筛选并即时刷新数量、排序与空态；
  - 已掌握卡片排在待攻克之后；筛选为空时给出「当前筛选下没有错题」与「清除筛选」按钮；
  - 无错题且无待解锁时保留原空态。
- 手机 390px 适配：筛选卡改为上下堆叠（标签在上、胶囊自动换行），胶囊保持 42px 触控高度；卡片操作按钮纵向整宽；摘要两列、标签换行；全页零横向溢出。

## 5. 验收结果

### 5.1 自动化检查

| 项目 | 结果 | 覆盖要点 |
|---|---|---|
| 专项 API（`/tmp/api_v21.py`） | **49 / 49** | 题库知识点创建 / 编辑 / 回读；随堂测验手动题与题库抽题快照带知识点；教师逐题分析返回知识点与答错学员；错题本知识点汇总；掌握 / 取消 / 重复标记；非法 `id`、缺 `mastered`、非布尔值、未知哈希、教师越权、其他学员越权；掌握后隔秒重错自动回到待攻克并合并 `occurrences`；正式考试客观题错题知识点与掌握；草稿考试题库抽题带知识点；清理后基线恢复 |
| Playwright E2E（`/tmp/e2e_v21.py`） | **36 / 36** | 教师题库编辑器回填 / 新增知识点；题库列表显示知识点；新建随堂测验表单填写 2 个知识点并发布；分析弹窗展示 4 个知识点标签；考试弹窗知识点输入与题库选题提示；学员桌面错题本 3 题 / 3 知识点筛选、状态筛选、空态与清除、标记已掌握、已掌握筛选、取消掌握、知识点筛选；390×844 手机端两列摘要、换行胶囊、已掌握卡片整宽按钮与零横向溢出；零 JS 报错 |
| 引擎单测（`node --test`） | **12 / 12** | 引擎版本对齐 `0.0.21`；免费模型池 / 健康检查等全部通过 |
| 引擎运行态 | 在线 | `version=0.0.21`，`mode=free-pool`，免费池 62 个模型可用，当前 `deepseek-v4.1-flash-CH` |

### 5.2 演示数据与基线

- 为演示题库补齐知识点：`函数`（题目 66）、`数据类型`（67）、`列表与下标`（68）、`表达式与运算符`（69）；演示测验 4 快照补「列表基础 / 字符串基础」，测验 25 快照补「列表与下标 / 数据类型 / 表达式与运算符 / 函数」。
- 测试临时创建的题库题、随堂测验、正式考试、作答、掌握记录与学情事件均在 `finally` 中清理。
- 清理后基线：随堂测验 2 个（id 4 / 25）、正式考试 1 个（id 4）、班级题库 4 题、任务点 6 个、错题掌握记录 0 条；李四错题本 `totalWrong=1, pending=1, mastered=0, lockedWrongCount=2, lockedQuizCount=1, knowledgePoints=[字符串基础 1/1/0]`。

### 5.3 截图（`docs/screenshots/`）

1. `hub-v21-bank-editor-kp.png`：教师编辑题库题，表单回填知识点「表达式与运算符」。
2. `hub-v21-quiz-builder-kp.png`：新建随堂测验，第 2 题填写知识点「循环结构」。
3. `hub-v21-quiz-analysis-kp.png`：测验逐题分析，题干上方显示「列表与下标」「数据类型」知识点标签。
4. `hub-v21-wrongbook-filters.png`：桌面错题本：摘要（2 待攻克 / 1 已掌握 / 3 累计 / 2 待解锁）与学习状态、知识点两行筛选胶囊。
5. `hub-v21-wrongbook-mastered.png`：筛选「已掌握」后展示已掌握错题卡与「重新标为待攻克」。
6. `hub-v21-wrongbook-kp-filter.png`：按知识点「函数进阶」筛选后的单题视图。
7. `hub-v21-mobile-wrongbook-summary.png`：手机 390px 顶部：两列摘要、来源统计与待解锁提示。
8. `hub-v21-mobile-wrongbook-filters.png`：手机筛选卡：学习状态一行、知识点两行胶囊自动换行。
9. `hub-v21-mobile-wrongbook-mastered.png`：手机已掌握错题卡：标签换行、解析块、「重新标为待攻克」与「回到原卷复盘」整宽按钮。

## 6. 已知边界

- 知识点为选填，最长 40 字；未填写或旧快照无法回查题库时归为「未分类」（不自动猜知识点）。
- 旧快照回查题库依赖「题型 + 题干 + 选项顺序完全一致」；题库题干或选项改动后，旧快照可能归入「未分类」。
- 掌握状态按「学员 + 错题去重键 SHA-1」保存；删除原测验 / 考试后孤立掌握记录不会主动清理；暂不支持手动移除错题、已掌握导出或按错题重练组卷。
- 错题本筛选在浏览器当前页面内生效，刷新后回到「全部」；计数随标记实时更新。
- 错题本仍只收单选 / 多选 / 判断客观题；同题合并仍要求题型 + 题干 + 选项 + 标准答案完全一致。
- 教师逐题分析仍只覆盖随堂测验，正式考试的知识点随逐题复盘展示；本轮未改判分规则、未新增环境变量。
- 验收基于本地直跑环境（hub 9705 + 引擎 3001 + PlayEdu 9898 + SurveyKing 1991 + 本地 nginx 8088），Docker Compose 未在本次实际运行。

## 7. 涉及文件

- `integration/server/src/index.js`
- `integration/web/app.js`
- `integration/web/app.css`
- `apps/ai-engine/package.json`
- `apps/ai-engine/src/server.js`
- `apps/ai-engine/test/engine.test.js`
- `README.md`
- `docs/architecture.md`
- `integration/README.md`
- `docs/wrong-book-mastery-kp-acceptance.md`
- `docs/screenshots/hub-v21-*.png`（9 张）