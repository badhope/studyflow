# v0.0.22 错题重练组卷与导出 · 验收记录

- 日期：2026-12-25
- 版本：`v0.0.22`
- 范围：学员错题本按范围 / 知识点 / 题量随机组卷、选项重排、在线作答判分、解析复盘、答对题一键标为已掌握、最近重练记录，以及错题本 / 重练卷 CSV 导出。
- 结论：**已做完**。专项 API 74 / 74、Playwright 桌面 + 手机 E2E 55 / 55、引擎单测 12 / 12 全部通过；本地服务在线，演示数据已恢复基线。

## 1. 这版解决了什么

v0.0.21 的错题本已经能按知识点归类、筛选和标记「已掌握」，但复习到这一步仍停在「看错题」：不能把错题重新做一遍，也不能把错题带离屏幕。v0.0.22 把错题本接成完整闭环：

- 在错题本上一键组一套「错题重练卷」：可选待攻克 / 全部错题、按知识点、按题量（5 道 / 10 道 / 全部，最多 30 道）；
- 每次组卷都重新洗牌题目顺序，单选 / 多选的选项顺序也重新打乱（判断题保持「正确 / 错误」），避免背选项位置；
- 在独立作答页完成、交卷后立即判分并逐题复盘：对照「正确答案 / 你的答案」、看解析、看知识点；
- 答对的题可一键标为已掌握；答错的题仍留在错题本里，进入下一轮待攻克；
- 错题本可按当前筛选（学习状态 + 知识点）导出 CSV；重练卷交卷前导出空白练习卷、交卷后导出带答案与解析的复盘 CSV；
- 错题本保留最近重练记录，可继续作答未交卷的重练卷，或回看已交卷的成绩与解析。

## 2. 数据模型与迁移

启动时自动建表，无新增环境变量、不改测验 / 考试判分规则：

- 新增 `integration_wrong_practice`（第 30 张集成表）：
  - `id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY`
  - `user_id INT NOT NULL`
  - `title VARCHAR(120) NOT NULL DEFAULT ''`
  - `question_count INT NOT NULL DEFAULT 0`
  - `questions_json JSON NOT NULL`：组卷时的题目快照（`wrongId / type / stem / options / correctIndexes / myIndexes / analysis / knowledgePoint / occurrences / latestSource`），选项已按本次组卷顺序重排并同步重映射答案下标
  - `answers_json JSON NULL`：交卷时保存的规范化作答（每题选项下标数组，已排序去重）
  - `status VARCHAR(16) NOT NULL DEFAULT 'open'`（`open / submitted`）
  - `score INT NULL`、`correct_count INT NULL`、`submitted_at DATETIME(3) NULL`、`created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3)`
  - 索引 `idx_wp_user (user_id, created_at)`、`idx_wp_user_status (user_id, status)`
- 错题本仍从现有测验 / 考试答卷实时计算；重练卷只保存当时快照，后续原题 / 原试卷变化不影响已生成的重练卷。

## 3. 后端改动（`integration/server/src/index.js`）

### 3.1 错题本筛选导出

`GET /api/student/wrong-book/export.csv?status=all|pending|mastered&kp=<知识点>|all`（仅学员本人）

- 校验 `status` 只能是 `all / pending / mastered`，否则 400；`kp` 缺省或 `all` 表示全部知识点。
- 按与页面一致的筛选口径过滤本人已解锁错题（仍可重答的测验继续保持待解锁，不导出、不泄题）。
- 返回 UTF-8 BOM CSV，列：`序号, 题型, 知识点, 题干, 选项, 正确答案, 你上次的选择, 解析, 共错次数, 最近来源, 最近出错时间, 掌握状态`；正确答案与上次选择用 `A. 选项内容；C. 选项内容` 形式，时间统一按北京时间输出。

### 3.2 组卷

`POST /api/student/wrong-book/practice`（仅学员本人）

- 请求体：`{ scope: 'pending' | 'all', knowledgePoint?: string | 'all', count?: 1–30 | 'all' | 0 }`；`scope` 缺省为 `pending`，`count` 缺省 / `'all'` / `0` 表示全部（最多 30 道）；非整数、越界、非法范围均 400 中文提示。
- 从本人当前错题本取池：`pending` 只取待攻克，`all` 含已掌握；可按知识点过滤；池为空返回 400（待攻克为空时提示可切到「全部错题」）。
- 用 `crypto.randomInt` 做 Fisher–Yates 洗牌抽题；单选 / 多选再打乱选项并重新映射 `correctIndexes` 与 `myIndexes`，判断题保持固定顺序。
- 落库 `integration_wrong_practice`（`status=open`）并返回 `{ ok: true, practice }`；**交卷前响应只含** `id / title / questionCount / status / score=null / correctCount=null / submittedAt=null / createdAt` 与每题的 `no / type / stem / options / knowledgePoint`，不返回 `correctIndexes / myIndexes / analysis / wrongId`。
- 标题：按知识点组卷为「错题重练 · 知识点」，否则为「错题重练 · 待攻克」或「错题重练 · 全部错题」。

### 3.3 查看、交卷、历史

- `GET /api/student/wrong-book/practice/:id`：只允许创建者本人查看；不存在或属于其他学员一律 404；未登录 / 教师 401 / 403。未交卷返回脱敏题目；已交卷返回逐题 `correctIndexes / myIndexes / submittedIndexes / correct / analysis / wrongId` 与 `score / correctCount / submittedAt`。
- `POST /api/student/wrong-book/practice/:id/submit`：请求体 `{ answers: number[][] }`，长度必须等于题数；每题至少选 1 项、下标必须在选项范围内、单选 / 判断只能 1 项、多选可多项；不合法分别 400 中文提示。逐题比较排序后的选项下标判分，`score = round(correctCount / questionCount * 100)`；用 `WHERE id=? AND user_id=? AND status='open'` 条件更新防重复交卷，已交卷再提交返回 409。
- `GET /api/student/wrong-book/practices`：返回本人最近 20 套重练卷的摘要（`id / title / questionCount / status / score / correctCount / submittedAt / createdAt`），按 `id` 倒序。
- 答对题标记「已掌握」复用 `PATCH /api/student/wrong-book/:id/mastery`，不新增自动改掌握的副作用。

### 3.4 重练卷导出

`GET /api/student/wrong-book/practice/:id/export.csv`（仅创建者本人）

- 未交卷：列 `序号, 题型, 知识点, 题干, 选项, 作答区`，作答区为 `○ A  ○ B ...` / 多选 `□ A  □ B ...`，不含正确答案与解析。
- 已交卷：列 `序号, 题型, 知识点, 题干, 选项, 正确答案, 你的答案, 是否正确, 解析`，逐题列出对错与解析。
- 其他学员 / 教师不可导出（404 / 401 / 403）；CSV 带 UTF-8 BOM，Excel 打开中文不乱码。

## 4. 前端改动（`integration/web/app.js`、`app.css`）

### 4.1 错题本页

- 筛选卡下新增「重练与导出」卡片：标题「把错题重新做一遍」，主按钮「组一套重练卷（N 道待攻克）」，次按钮「导出当前筛选 CSV（N 道）」随学习状态 / 知识点筛选即时更新链接与数量。
- 组卷弹窗（`aria-label="组一套错题重练卷"`）：
  - 「重练范围」胶囊：待攻克（数量）/ 全部错题（数量）；待攻克为 0 时置灰，默认优先待攻克，否则默认全部；
  - 「知识点」胶囊：全部知识点 + 各知识点数量（超过 1 个知识点时显示），默认继承错题本当前选中的知识点；
  - 「题量」胶囊：题量 > 5 时显示 5 道 / 10 道 / 全部 N 道；≤ 5 时只显示「全部 N 道」；切换范围 / 知识点后自动回到全部；
  - 底部摘要条实时显示「将生成 N 道题 · 只抽待攻克错题 / 含已掌握错题 · 知识点」，生成按钮带道数；点击后进入独立重练页。
- 新增「最近重练」卡片：列出最近 5 套（接口保留 20 套），每行显示标题、题数、组卷 / 交卷时间、状态；已交卷显示绿色分数标签与「答对 X/Y · 查看结果 →」，未交卷显示「进行中 · 继续作答 →」。

### 4.2 重练作答页（`#/student/wrong-practice/<id>`）

- 页头显示重练卷标题、题数与「选项已重新打乱」提示；返回错题本按钮位于页头与结果卡。
- 作答中：
  - 顶部进度卡「已作答 X / N 道」+「导出空白练习卷 CSV」；
  - 每题大卡片：题号、题型、知识点标签、21px 题干（手机 19px）、大号选项按钮（桌面 ≥50px、手机 15.5px 字号）；单选 / 判断点击即选中，多选可勾选多项并给出「全部选对才得分」提示；
  - 点击选项局部更新选中态与已作答数量，不整页重绘、不跳滚动位置；
  - 底部固定「做完再交卷」说明卡与大号「交卷并看结果」按钮；未答完时提示「还有第 N 题没有作答」并滚动定位到该题。
- 交卷结果：
  - 结果卡显示大号答对题数、鼓励标题、得分率与交卷时间；按钮「把答对的 N 道标为已掌握」（逐题调用掌握接口，完成后禁用并变为「答对的题已标记为已掌握 ✓」）、「导出带答案的复盘 CSV」、「返回错题本 →」；
  - 逐题复盘卡：答对绿边 / 答错红边 + 标签；选项标出「正确答案 / 你的答案」；错题显示「你的答案：…」与解析；无解析给出去错题本 / AI 助手问清楚的提示。
- 手机 390px：重练与导出按钮纵向整宽；弹窗改为底部抽屉、胶囊自动换行；作答选项整宽大触控；结果卡分数与按钮纵向排布；桌面与手机均零横向溢出。

## 5. 验收结果

### 5.1 自动化检查

| 项目 | 结果 | 覆盖要点 |
|---|---|---|
| 专项 API（`/tmp/api_v22.py`） | **74 / 74** | 临时测验生成 4 道错题（单选 / 多选 / 判断 + 原有 1 题）；组卷参数校验（范围 / 题量 / 知识点 / 池为空 / 越权）；未交卷不泄答案与解析、题目和选项洗牌保留、判断题顺序不变；查看与最近重练历史权限；错题本与重练卷空白 / 带答案 CSV；交卷缺答 / 越界 / 单选多选 / 越权校验；全对 100 分、部分对 75 分、二次交卷 409；答对题标记已掌握后错题本 3 已掌握 / 1 待攻克；待攻克清空后 400 引导全部错题；全部范围 + 知识点 + 定点题量；清理后基线恢复 |
| Playwright E2E（`/tmp/e2e_v22.py`） | **55 / 55** | 桌面 1440×960：错题本 4 题、重练卡片、组卷弹窗知识点筛选 2 道 → 切回全部 4 道、作答页隐藏答案、空白 CSV 下载、空交卷拦截、答错 1 题得 75 分、结果复盘与错题解析、带答案 CSV 下载、答对 3 题一键掌握、返回错题本摘要 3 已掌握 / 1 待攻克与最近重练 75 分、筛选待攻克后 CSV 导出 1 行；手机 390×844：摘要 / 重练卡 / 组卷弹窗 / 作答页 / 结果页五处零横向溢出、全对 100 分；全程零 JS 报错 |
| 引擎单测（`node --test`） | **12 / 12** | 引擎版本对齐 `0.0.22`；免费模型池 / 健康检查等全部通过 |
| 引擎运行态 | 在线 | `version=0.0.22`，`mode=free-pool`，免费池 62 个模型可用，当前 `deepseek-v4.1-flash-CH` |

### 5.2 演示数据与基线

- 测试临时创建的随堂测验、作答、重练卷、掌握记录与学情事件均在 `finally` 中清理。
- 清理后基线：`integration_*` 共 30 张表；随堂测验 2 个（id 4 / 25）、正式考试 1 个（id 4）、班级题库 4 题、任务点 6 个、错题掌握记录 0 条、重练卷 0 套；李四错题本 `totalWrong=1, pending=1, mastered=0, lockedWrongCount=2, lockedQuizCount=1`。

### 5.3 截图（`docs/screenshots/`，共 10 张）

1. `hub-v22-wrongbook-actions.png`：桌面错题本「重练与导出」卡片（4 道待攻克）与两行筛选胶囊。
2. `hub-v22-practice-modal.png`：组卷弹窗选中知识点「基础语法」→ 将生成 2 道题。
3. `hub-v22-practice-open.png`：重练作答页顶部（4 道题、进度 0/4、导出空白练习卷、判断题与多选题大卡片）。
4. `hub-v22-practice-result.png`：交卷结果（3 / 4 答对、75 分、一键掌握 / 导出复盘 / 返回按钮与答对题解析）。
5. `hub-v22-wrongbook-recent.png`：返回错题本后的摘要（1 待攻克 / 3 已掌握 / 4 累计）与最近重练卡片。
6. `hub-v22-mobile-wrongbook.png`：手机 390px 错题本顶部摘要与待解锁提示。
7. `hub-v22-mobile-wrongbook-actions.png`：手机端重练与导出整宽按钮 + 最近重练单行记录。
8. `hub-v22-mobile-practice-modal.png`：手机端组卷底部抽屉（范围 / 知识点 / 题量胶囊换行、底部大按钮）。
9. `hub-v22-mobile-practice-open.png`：手机端作答页（进度卡、整宽导出按钮、大字号题干与整宽选项）。
10. `hub-v22-mobile-practice-result.png`：手机端结果页（大号 4 / 4、全对提示、整宽操作按钮、逐题复盘）。

## 6. 已知边界

- 重练卷为一次性作答：交卷后不可修改，也不能重置同一套卷；需要再练时重新组卷（题目与选项会重新洗牌）。
- 组卷池仍是错题本里已解锁的客观题（单选 / 多选 / 判断）；仍可重答的测验错题保持待解锁，不参与组卷、导出或预览。
- 单套最多 30 道；选择「全部」时若池中超过 30 道只抽 30 道，界面会提示上限。
- 答对的题不会自动标记「已掌握」，由学员在结果页点击「把答对的 N 道标为已掌握」主动确认；答错的题不会自动写入新的错题记录，原错题与共错次数保持原样。
- 重练成绩独立于随堂测验 / 正式考试：不计入任务点、学情成绩、教师统计或 AI 学情上下文，仅作为个人复习记录保留。
- 错题本页只展示最近 5 套重练（接口保留 20 套）；更早记录可通过接口查询，暂未做分页 / 删除。
- 导出为 CSV（UTF-8 BOM，可直接用 Excel / WPS 打开），未做 PDF / Word 版式导出；空白卷的作答区为选项勾选提示，不是可打印的答题卡排版。
- 重练卷保存的是组卷瞬间的快照：之后老师修改题库、删除原测验 / 考试或学员标记已掌握，不会改变已生成重练卷的题目与解析。
- 仍只覆盖客观题；简答题、计算题、编程题不在错题本与重练范围。Docker Compose 未在本次实际运行。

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
- `docs/wrong-practice-export-acceptance.md`
- `docs/screenshots/hub-v22-*.png`（10 张）