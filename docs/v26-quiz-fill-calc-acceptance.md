# v0.0.26 · 随堂测验扩展到填空 / 计算，AI 自定义出题同步支持

> 版本：`0.0.26`（2026-12-25）  
> 范围：自研薄层 `integration/` + 前端 + StudyFlow 引擎版本对齐  
> 结论：**已做完**。随堂测验从「单选 / 多选 / 判断」扩展到「单选 / 多选 / 判断 / 填空 / 计算」五类题，手动出题、班级题库随机抽题与教师 AI 自定义出题全部打通；填空 / 计算本地自动判分，编程 / 简答仍留在正式考试。

## 1. 这一版解决什么

v0.0.25 把可靠性漏洞与新题型基础校验收口之后，路线图上最靠前的一项就是「随堂测验扩展到填空 / 计算」。随堂测验本来就是课堂里最高频的即时反馈，如果只能出选择题，老师讲到公式、概念、单位换算时仍要切回正式考试，节奏就断了。本版把这条断点接上，并顺手让 AI 自定义出题也认得填空题和计算题。

不新增数据表、不做数据库迁移、不新增环境变量；题目继续保存在 `integration_quiz.questions` / `integration_question.answer` 的 JSON 快照中。

## 2. 落地内容

### 2.1 随堂测验五题型
- 后端 `QUIZ_TYPES` 扩展为 `single / multiple / judge / fill / calc`；`QUIZ_TYPE_LABEL` 同步补齐。
- 手动建卷：教师可在每道题的下拉框切换单选、多选、判断、填空、计算。
  - 填空题：`acceptedAnswers` 接受 1–5 个等价答案（界面用 `|` 分隔），判分忽略大小写与多余空格。
  - 计算题：`answer` 为数值、`tolerance` 为允许误差（默认 `0.01`），学员填写数值与标准答案的差不超过误差即得分。
- 班级题库抽题：随机抽题池从「选择题」扩展为「五类题」，编程题不参与随堂测验抽题；题库不足时提示可抽题数，抽中的填空 / 计算题会保留可接受答案与允许误差。
- 作答与判分：
  - 学员端填空文本框、计算数值框（`inputmode="decimal"`），提示忽略大小写 / 误差范围。
  - 提交时校验每题非空、答案不超过 200 字；填空保留原始大小写、压缩首尾与连续空白，复盘时看到自己写下的内容更自然；判分仍由 `examLocalAutoCorrect` 统一规范化比较。
  - 多选题仍然只有全部选对才得分；单选 / 判断按选项映射判分；测验停止作答后 `correctAnswers` 中填空题返回可接受答案数组。
- 复盘与防泄题：仍开放且还有作答机会时不下发答案 / 解析；停止作答后返回 `acceptedAnswers`（填空）与 `tolerance`（计算），学员端显示「你的答案 / 正确答案（可接受答案列表或 `数值 ±误差`）」，答对答错颜色区分。
- 教师逐题分析：`GET /api/teacher/quizzes/:id/analysis` 为文字题返回 `acceptedAnswers` / `tolerance`，`optionCounts` 为空数组；弹窗对填空题 / 计算题展示正确答案、答对 / 答错人数与答错学员名单，选择题继续展示选项人数与占比。
- 类型摘要：测验列表显示「单选 / 多选 / 判断 / 填空 / 计算」计数，多题型标签按实际题型数量判断；手机 390px 下作答、复盘、分析弹窗均无横向溢出。

### 2.2 教师 AI 自定义出题
- `parseCustomQuizQuestions` 支持逐行解析：
  - `1. 填空：水的化学式 答案：H2O | 水 解析：…`
  - `2. 计算：2+3 答案：5 误差：0.1 解析：…`（`误差：` 可写在答案前后，缺省 0.01）
- 选择题、判断题解析逻辑保持不变；编程 / 简答仍提示到正式考试里出题。
- 提案明细展示各题型数量；确认生成草稿时保留 `acceptedAnswers` / `tolerance`；`quiz_create` 事件仍用 `customQuestions=true`、`drawnFromBank=0` 区分自定义题与题库抽题，`typeCounts` 包含新题型。
- 题库抽题生成的小测提案同样保留填空 / 计算字段；纯文字题提案不再误写「选项乱序」。

### 2.3 口径与复用
- 错题本继续只收单选 / 多选 / 判断：`WRONGBOOK_TYPES` 显式过滤掉填空 / 计算，避免新增题型误入选择题重练与导出链路。
- 知识点薄弱趋势复用 `quizAnswerIsCorrect`，随堂测验的填空 / 计算会自动纳入统计。
- 复用 v0.0.24 的 `examLocalAutoCorrect` / `validateFillAnswers` / `validateCalcSpec` 校验与判分，不再另起一套判分规则。
- 前端题型标签仍走顶层冻结 `TYPE_LABEL`；`quizTypeSummary` 补齐填空 / 计算并新增 `quizHasMixedTypes`。

## 3. 改动文件

- `integration/server/src/index.js`
- `integration/web/app.js`
- `integration/web/app.css`
- `apps/ai-engine/package.json`、`src/server.js`、`test/engine.test.js`（版本对齐 `0.0.26`）
- `README.md`、`integration/README.md`、`docs/architecture.md`、本验收文档
- `docs/screenshots/hub-v26-*.png`（10 张）

## 4. 验收结果

| 项目 | 结果 | 说明 |
|---|---|---|
| API 专项验收 | **47 / 47** 通过 | 非法题型 / 空答案 / 非数值校验；手动混合卷建卷与类型统计；乱序下单选 / 多选 / 判断作答；填空大小写与多余空格；计算误差内 / 外判分；两次作答取最高、次数用尽复盘；单次作答错题复盘；教师逐题分析正确答案与答错名单；错题本仍只收选择题；题库抽题保留填空 / 计算字段；AI 自定义出题提案 / 确认 / 草稿 / 事件 / 学员判分；清理后恢复基线 |
| Playwright E2E | **26 / 26** 通过 | 教师界面新建填空 / 计算题；题库抽题面板统计；测验列表新题型摘要与多题型标签；学员桌面 + 390px 作答、提交、复盘；教师逐题分析弹窗桌面 + 390px；无 `pageerror`、无横向溢出 |
| StudyFlow 引擎单测 | **12 / 12** 通过 | `package.json` / `ENGINE_VERSION` / 健康检查对齐 `0.0.26` |
| 部署静态预检 | 全部静态项通过 | `verify-docker-deploy.py` 通过；本机无 Docker，运行时实测仍留部署主机 |
| 演示数据 | 已恢复基线 | 集成表 31 张；测验 2、考试 1、题库 4、任务点 6、AI 会话 / 动作 / 消息 0；李四错题本 `totalWrong=1, pending=1, lockedWrongCount=2` |

### 截图

- `hub-v26-teacher-quiz-builder.png`：新建随堂测验弹窗，填空题录入
- `hub-v26-teacher-quiz-builder-calc.png`：新建随堂测验弹窗，计算题答案与允许误差
- `hub-v26-teacher-quiz-list.png`：教师班级页测验列表的新题型摘要与多题型标签
- `hub-v26-student-quiz-answer.png`：学员桌面端混合题作答（单选 / 填空 / 计算）
- `hub-v26-student-quiz-result.png`：学员桌面端复盘（填空答错、计算误差内答对）
- `hub-v26-teacher-analysis.png`：教师逐题分析弹窗顶部
- `hub-v26-teacher-analysis-fill.png`：教师逐题分析展示填空题正确答案与答错学员
- `hub-v26-mobile-quiz-answer.png`：390px 学员作答页
- `hub-v26-mobile-quiz-result.png`：390px 学员复盘页
- `hub-v26-mobile-teacher-analysis.png`：390px 教师逐题分析弹窗

## 5. 边界与后续

- 错题本仍只收单选 / 多选 / 判断；填空题、计算题暂不进入错题重练与错题导出。
- 编程题仍只用于正式考试、由教师人工阅卷，代码沙箱自动评测未做。
- 教师 AI 自定义出题已支持单选、多选、判断、填空、计算；编程题自定义出题与评语模板条件分段仍是后续项。
- Docker 容器运行时实测、真实公网域名解析与正式 HTTPS 证书签发仍需在部署主机补做（当前环境无 Docker 与公网域名）。
