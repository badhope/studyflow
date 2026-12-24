# v0.0.10 验收记录 · 随堂测验 2.0：多题型、班级题库随机抽题、选项乱序与多次作答取最高分

- 日期：2026-12-24
- 范围：`integration/server/src/index.js`、`integration/web/app.js`、`integration/web/app.css`
- 基线：`v0.0.9`（手势签到 / 定位签到 / 随机分组）

## 1. 本轮新增能力

### 1.1 班级题库

- 教师班级页新增「班级题库」卡片（`#question-bank-card`），位于随堂测验下方；卡片标题显示题量及题型构成（如 `4 题 · 单选 2 · 多选 1 · 判断 1`），空态提示可先添加题目再随机抽题。
- 题库按班级隔离（`integration_question.class_id`），仅本班教师可读可管理：`GET/POST /api/teacher/classes/:id/questions`、`PUT/DELETE /api/teacher/questions/:id`；学员访问教师题库接口返回 403。
- 支持三种题型：
  - `single`（单选）：2–6 个非空选项，答案为一个整数下标；
  - `multiple`（多选）：至少 3 个非空选项、至少勾选 2 个正确答案，且至少保留 1 个错误干扰项（可把 D 留空占位，服务端过滤空选项）；
  - `judge`（判断）：选项固定为 `['正确', '错误']`，答案规范化为 0（正确）/ 1（错误）。
- 题干必填（≤500 字），解析可选（≤500 字）；服务端保存规范化后的题目（`normalizeStoredQuestion`），读取时统一输出 `type / stem / options / answer / analysis`。
- 题库卡片逐题展示题型标签、题干、选项字母、答案摘要（单选 `B`、多选 `A、B、C`、判断 `正确 / 错误`）与解析；提供「编辑」「删除」，删除前确认，不存在返回 404。
- 学情事件：`question_create`、`question_update`、`question_delete`。

### 1.2 多题型随堂测验与手动出题

- 新建随堂测验弹窗重写为「手动出题 / 题库随机抽题」双 tab（`role="tablist"` 分段切换），保留课程、及格线（默认 60）、标题等设置，并新增：
  - 「作答次数」：仅 1 次 / 最多 2 次 / 最多 3 次 / 最多 5 次（取最高）/ 不限次数（取最高）；API 参数 `maxAttempts` 支持 0–9 的整数，默认 1，0 表示不限；
  - 「选项乱序」勾选框：`shuffleOptions`，默认关闭。
- 手动模式可逐题添加 / 删除题目，每题可切换单选 / 多选 / 判断：
  - 单选与判断使用 radio 选择唯一正确答案；
  - 多选题至少 3 个非空选项、至少 2 个正确项与 1 个干扰项，checkbox 勾选多个正确答案；
  - 每题均可填写解析（≤500 字）；题型切换时对应答题控件与校验规则同步切换。
- 教师端测验列表新增题型构成、作答规则、累计作答次数等说明；含多选或判断的测验追加「多题型」标签。`GET /api/teacher/classes/:id` 返回的每个测验新增 `typeCounts / maxAttempts / shuffleOptions / attemptCount`，提交记录新增 `attemptsUsed`。
- 发布测验仍自动生成「测验及格：标题」任务点，是否完成按最高分是否达到及格线判定。

### 1.3 题库随机抽题与试卷快照

- 教师可在「题库随机抽题」tab 输入抽取数量（`drawCount`，1–当前班级题库题量），发布时调用 `POST /api/teacher/classes/:id/quizzes`：
  - 校验 `drawCount` 为正整数且不超过题库题量，否则 400（如「题库当前只有 4 道题」）；
  - 使用 `crypto.randomInt` + Fisher–Yates 洗牌，保证同一份试卷内不重复抽题；
  - 抽题与手动 `questions[]` 可叠加，也可只用其中一种（但合计至少 1 题，否则 400）；
  - 抽题结果固化到 `integration_quiz.questions` JSON 快照，之后修改或删除题库题目不影响已发布测验。
- 抽题面板显示题库题量与题型构成提示，发布成功后 toast 提示「已从题库随机抽取 N 题」。
- 题库为空或抽题数小于 1 时前端阻止提交；抽题数超过题库题量时服务端返回 400 并提示（如「题库当前只有 4 道题」）；手动题沿用同一套多题型校验。

### 1.4 选项乱序与防泄题

- 开启「选项乱序」后，学员端题目选项按 `seededRand(quizId, userId, qIndex)` 做确定性洗牌（`optionDisplayOrder`）：
  - 同一学员刷新 / 重进 / 交卷后选项排列保持稳定；
  - 不同学员对同一题的选项排列不同；
  - 判断题固定为「正确 / 错误」，不参与乱序。
- 作答期接口不下发 `answer` 与 `analysis`，也不返回正确选项标记；只要学员还有剩余作答机会（`canSubmit / canRetake` 为 true）且测验处于进行中，重复 GET 也不会泄露答案与解析。
- 提交时前端提交「显示顺序」下的选项下标，服务端通过显示顺序映射回规范答案判分；因此乱序不会影响判分准确性。
- 停止作答后（次数用尽，或不限次数测验被教师结束），`GET /api/student/quizzes/:id` 返回 `review=true`，题目恢复规范选项顺序并下发 `answer / analysis` 与最近一次作答，学员页按「正确答案 / 你的选择 / 正确答案·你选了」标记并展示解析。

### 1.5 多次作答取最高分

- 新增每次作答明细表 `integration_quiz_attempt`，记录 `quiz_id / user_id / attempt_no / answers / score / correct_count / total_count / submitted_at`，唯一键 `(quiz_id, user_id, attempt_no)`；`integration_quiz_submission` 保留为「最高分答卷摘要」。
- 每次提交 `POST /api/student/quizzes/:id/submit`：
  - 校验作答次数上限，超限返回 409；校验答案数量与类型严格匹配题型（单选 / 判断必须是整数 `number`，多选必须是非空整数 `number[]`）；
  - 写入一条 attempt 明细；只有分数高于已有最高分时才刷新 `integration_quiz_submission`；
  - 返回 `attemptNo / score / correctCount / totalCount / passed / isBest / bestScore / canRetake`；还能重答时不下发 `correctAnswers`；
  - 写 `quiz_submit` 事件，payload 增加 `attemptNo / isBest / bestScore`，学情动态显示「第 N 次提交测验…刷新最高分」。
- 学员 UI：
  - 测验页顶部显示最高分、及格状态、作答次数与每次成绩 chips（最高分场次高亮「最高」）；
  - 还有剩余次数时展示 `第 N 次作答 · 共 M 次机会` 表单与提示「还有 N 次作答机会，再次提交取最高分；作答期间不展示正确答案与解析」；
  - 次数用尽后隐藏作答表单，显示「已用完 N 次作答机会，以下为最近一次答卷与解析」与完整复盘；
  - 学员班级页测验列表显示「最多 N 次取最高」「可重答」「已作答 N 次，最高 X 分」与「开始作答 / 再答一次（第 N 次）/ 查看答卷」。
- 教师端统计：`submittedCount` 按已交卷人数计，`attemptCount` 统计累计作答次数，`avgScore / passCount` 基于最高分摘要；列表在作答次数大于交卷人数时追加「累计作答 N 次」。最终成绩取最高分，后续低分不会拉低已及格状态与任务点。

### 1.6 旧测验兼容

- 旧版单次单选随堂测验无需数据迁移：`max_attempts` 默认 1、`shuffle_options` 默认 0，题目结构经 `normalizeQuestionItem` 兼容；
- 启动迁移把旧 `integration_quiz_submission` 回填为 `integration_quiz_attempt` 的第 1 次作答（`attempt_no=1`），原提交记录、得分与任务点状态保持不变；
- 旧测验在学员端继续显示「仅 1 次作答」，已交卷学员进入解析视图。

### 1.7 验收中修复

- **答案类型校验可被数组绕过（API 验收发现）**：原后端用 `Number(given)` 比较单选答案，导致单选传 `[0]` 也会被强转为 `0` 通过；已改为严格校验 `typeof given === 'number' && Number.isInteger(given)`，多选要求每个元素均为整数且非空数组，错误统一返回 400。
- **演示题面存在双正确答案（浏览器截图检查发现）**：原题「下列哪个算式的结果是 3？」的 `6 // 2` 与 `4 - 1` 都等于 3；已把题面与选项改为「下列哪个表达式的结果是 5？」（`2 * 2`、`6 - 1`、`3 + 1`，答案 `6 - 1`），并同步重新生成截图。
- 为教师端随堂测验卡片补稳定锚点 `id="quiz-card"`，便于端到端验收与截图定位。

## 2. 数据与接口变更

- 新表（启动自动创建）：
  - `integration_question`：`id / class_id / teacher_id / type / stem / options JSON / answer JSON / analysis / created_at / updated_at`；
  - `integration_quiz_attempt`：`id / quiz_id / user_id / attempt_no / answers JSON / score / correct_count / total_count / submitted_at`，唯一键 `(quiz_id, user_id, attempt_no)`。
- 幂等迁移：
  - `integration_quiz` 新增 `max_attempts INT DEFAULT 1`、`shuffle_options TINYINT DEFAULT 0`；
  - 旧 `integration_quiz_submission` 中缺失对应 attempt 的记录回填为 `attempt_no=1`。
- 新接口：
  - 教师：`GET/POST /api/teacher/classes/:id/questions`、`PUT/DELETE /api/teacher/questions/:id`。
- 扩展接口：
  - `GET /api/student/quizzes/:id`：新增 `my`（`score / correctCount / totalCount / attemptNo / bestAttemptNo / latestAttemptNo / attemptsUsed / maxAttempts / attemptsLeft / canRetake / attempts[]`）、`canSubmit`、`review`、`myAnswers`；题目在作答期按 `shuffleOptions` 乱序且隐藏答案 / 解析，停止作答后恢复规范顺序并下发答案 / 解析；
  - `POST /api/student/quizzes/:id/submit`：支持多次作答、严格类型校验、409 次数上限、返回 `attemptNo / isBest / bestScore / canRetake`；停止作答时返回 `correctAnswers`；
  - `POST /api/teacher/classes/:id/quizzes`：支持 `questions[]` 多题型、`drawCount` 随机抽题（可与手动题叠加）、`maxAttempts`、`shuffleOptions`；
  - `GET /api/teacher/classes/:id`：新增 `questionBank`、`questionBankCounts`；测验新增 `typeCounts / maxAttempts / shuffleOptions / attemptCount`；提交记录新增 `attemptsUsed`；
  - 删除测验同步清理 `integration_quiz_attempt`；题库与抽题纳入学情事件 `question_create / question_update / question_delete` 与 `quiz_submit`（含 `attemptNo / isBest / bestScore`）。
- 无新增环境变量。

## 3. 验收结果

### 3.1 API 自动化验收

临时验收脚本覆盖 156 项断言并全部通过（`ALL PASS: 156 assertions`），覆盖：

1. 题库校验与权限：缺题干、选项不足、答案越界、多选少于 3 项 / 只选 1 个 / 全部正确（无干扰项）、判断题无答案 / 非法答案、非法题型、无权限访问等均按预期返回 400 / 403；单选 / 多选 / 判断 CRUD、答案规范化（多选有序、判断布尔转 0/1）、解析长度与题型统计正确；删除与编辑不存在的题目返回 404；
2. 测验参数校验：`maxAttempts` 为 -1 / 10 / 1.5 均 400，空卷 400，`drawCount` 越界 / 负数 400，题库题量不足 400，非法课程 400，手动多选沿用题库校验；
3. 随机抽题与快照：抽题生成 4 题测验且题型构成与题库一致；手动题 + 题库抽题组合成卷；抽题后删除题库题目不影响已发布试卷（快照仍为 4 题）；
4. 选项乱序与防泄题：同一学员两次 GET 选项顺序完全一致；至少一道题选项顺序与规范顺序不同；张三与李四的排列不同；交卷前 / 可重答期所有题目均无 `answer / analysis`；停止作答后恢复规范顺序并下发答案、解析与最近一次作答；
5. 多次作答与计分：第 1 次全对 100 分、刷新最高分、剩余 2 次；第 2 次全错 0 分、最高分仍 100、剩余 1 次；第 3 次 2 对 2 错 50 分、用完次数进入 `review`；第 4 次返回 409；作答历史 3 条并正确标记 `isBest`；不限次数测验可从 0 分提升到 100 分且关闭后才展示解析；手动单选 / 多选 / 判断混合卷单次作答全错时逐题复盘正确；旧 v0.0.9 测验兼容；单选传数组、多选传数字 / 空数组均被严格拒绝；
6. 教师端统计与事件：已交卷人数、累计作答次数、平均最高分、及格人数与提交记录 `attemptsUsed` 正确；`question_*` 与 `quiz_submit`（含 `attemptNo / isBest / bestScore`）事件落库；临时验收班清理后无残留，演示班不受影响。

### 3.2 浏览器端到端验收（Playwright / Chromium，41 项检查）

- 桌面全链路（临时验收班，自动清理，`pageerror` 为空）：
  - 教师 UI：题库空态 → 弹窗添加单选、多选（勾选 3 个正确项 + 1 个干扰项）、判断共 4 题 → 再添加 1 题并删除 → 编辑第 1 题解析并确认回填题干 / 正确答案 → 题库统计显示「4 题 · 单选 2 · 多选 1 · 判断 1」与答案摘要；
  - 教师手动建卷：填写「HTTP 基础小测 · 手动多题型」，逐题切换单选 / 多选 / 判断，校验控件切换，发布后 API 核对 `typeCounts={'single':1,'multiple':1,'judge':1}`、`maxAttempts=1`、`shuffleOptions=false`；
  - 教师题库抽题建卷：填写「Python 基础随堂测验 · 多题型」，设为最多 3 次取最高、勾选选项乱序、切到题库 tab 抽取 4 题，发布后核对 4 题、题型构成 `2/1/1`、`maxAttempts=3`、`shuffleOptions=true`，列表展示「多题型」「最多 3 次取最高 · 选项乱序」与题型构成；
  - 学员张三：班级页看到「开始作答」→ 作答页 4 题、显示单选 / 多选 / 判断标签、选项已乱序且无答案 / 解析；第 1 次全对得 100 分，显示最高分、1 条作答历史、「还有 2 次作答机会」与第 2 次表单且仍无解析；第 2 次全错 0 分，最高分仍 100，提示还有 1 次机会；第 3 次 2 对 2 错 50 分，表单消失，提示已用完 3 次机会，2 对 2 错标记、4 条解析、3 条历史 chips 高亮最高分；回班级页显示「已作答 3 次，最高 100 分」与「查看答卷」；
  - 学员李四：打开手动多题型测验，3 题；第 1 题 3 个 radio、第 2 题 4 个 checkbox、第 3 题 2 个 radio；未开启乱序时题目顺序与表单一致；全错交卷 0 分后直接进入解析视图，3 题标记错误、5 个正确选项高亮、解析文案正确；
  - 教师最终统计（重新加载后）：题库抽题测验「已交卷 1/3 · 累计作答 3 次 · 平均 100 分 · 及格 1/3」；手动测验「已交卷 1/3 · 平均 0 分 · 及格 0/3」；
- 移动端 390×844：学员作答页 `scrollWidth=390` 无横向溢出；教师班级页 `scrollWidth=390`，题库卡片内部 `scrollWidth<=clientWidth+1`；截图显示单列自适应、题型标签与选项正常折行。

### 3.3 演示数据与截图验收

- 演示班级「2026 秋季 Python 1 班」（id 10，3 名学员：张三 / 李四 / 王五，绑定课程「Python 程序设计基础」）：
  - 保留 v0.0.9 旧测验「Python 基础随堂测验」（id 4，2 道单选，张三 100、李四 50，旧提交已回填为第 1 次作答）；
  - 班级题库 4 题：单选 2（函数定义关键字 `def`、表达式结果为 5 的 `6 - 1`）、多选 1（Python 内置数据类型 `int / list / tuple`）、判断 1（列表下标从 0 开始），均含解析；
  - 新增测验「Python 基础随堂测验 · 多题型」（id 25）：从题库随机抽取 4 题并保存快照，最多 3 次取最高、选项乱序、及格线 60 分；
  - 学员作答：张三 2 次（第 1 次 75 分、第 2 次 100 分，最高 100，剩余 1 次）；李四 1 次（50 分，剩余 2 次）；王五未作答（保留全新作答入口）；
  - 教师端统计：已交卷 2/3、累计作答 3 次、平均最高分 75、及格 1/3；自动生成「测验及格：Python 基础随堂测验 · 多题型」任务点。
- 截图 12 张入库 `docs/screenshots/hub-v10-*.png`（清单见第 5 节）。

## 4. 已知边界

- **题库作用域为班级**：题目只在所属班级内复用，不跨班共享；不支持批量导入、图片 / 公式题干、填空 / 简答 / 编程题型；多选题全对才得分，不设部分分；暂无按题正确率统计与错题本。
- **抽题与乱序**：随机抽题只在发布时执行一次并保存快照，后续改题库不回溯；仅选项乱序，题目顺序固定；种子为 `quizId:userId:qIndex`，用于课堂练习防抄袭而非密码学随机；判断题不参与乱序。
- **多次作答与解析可见性**：只要还有剩余次数且测验进行中，学员端与接口都不展示答案和解析；次数用尽后进入解析视图。「不限次数」没有「用尽」时刻，需教师点「结束测验」后学员才能查看解析；重开测验不会清空已达上限的作答次数。
- **旧测验兼容边界**：v0.0.9 及以前的测验保持单次作答、无乱序、仅选择题型；如需多题型 / 多次取最高需新建测验。
- **并发与部署**：未做同一学员并发提交的排队或幂等合并，极端情况下并发请求可能因 attempt 唯一键冲突失败，重试前请先刷新确认次数；本轮在本地无 Docker 环境完成 API 与 Playwright 验收，Docker compose 环境尚未实测；未新增环境变量。

## 5. 截图索引

| 截图 | 内容 |
|---|---|
| `hub-v10-teacher-question-editor.png` | 添加题库题目弹窗：多选题 4 个选项，A / B / C 勾选正确项、D 留作干扰项，带解析 |
| `hub-v10-teacher-question-bank.png` | 教师端「班级题库」卡片：4 题（单选 2 · 多选 1 · 判断 1），逐题展示答案摘要与编辑 / 删除入口 |
| `hub-v10-teacher-quiz-manual.png` | 新建随堂测验（手动出题）：同一页面配置单选、多选、判断三种题型与解析 |
| `hub-v10-teacher-quiz-builder.png` | 新建随堂测验（题库随机抽题）：最多 3 次取最高、勾选选项乱序、随机抽取 4 题 |
| `hub-v10-teacher-quiz-list.png` | 教师端随堂测验列表：题库抽题测验与手动测验的题型构成、次数 / 乱序规则、累计作答与平均分 |
| `hub-v10-student-quiz-form.png` | 学员张三作答页：4 道题、题型标签、已打乱的选项与底部提交栏（作答期不显示答案） |
| `hub-v10-student-retake.png` | 学员第 1 次交卷 100 分后：最高分摘要、第 1 次成绩 chip、剩余 2 次提示与第 2 次作答表单 |
| `hub-v10-student-review.png` | 学员 3 次用尽后的解析视图：最高分 100、三次成绩 chips、规范选项顺序、答对 / 答错标记与解析 |
| `hub-v10-student-multitype.png` | 学员李四手动测验页：单选 radio、多选 checkbox、判断 radio 三种答题控件同页展示 |
| `hub-v10-mobile-student-quiz.png` | 移动端 390px 学员作答页：单列卡片、题型标签、乱序选项与底部提交栏 |
| `hub-v10-mobile-teacher-bank.png` | 移动端 390px 教师「班级题库」卡片：题型标签、答案摘要、编辑 / 删除按钮无横向溢出 |
| `hub-v10-demo-student-retake.png` | 演示班张三真实状态：最高分 100，第 1 次 75 / 第 2 次 100，剩余 1 次机会（第 3 次作答表单，含判断题与乱序多选题） |
