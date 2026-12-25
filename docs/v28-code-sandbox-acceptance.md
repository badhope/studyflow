# v0.0.28 编程题代码沙箱自动评测验收记录

> 2026-12-25 · 学习不通（StudyFlow）· 正式考试编程题代码沙箱

## 本版改动

正式考试的编程题从「只能提交文本、由教师人工阅卷」升级为「可配置测试用例，交卷即由代码沙箱自动评测」：

- 支持 4 种语言：Python 3、JavaScript（Node 22）、C（GCC）、C++（G++）；语言可用性由 `GET /api/code-languages` 与 `/api/health` 的 `codeSandbox` 字段实时探测
- 每道编程题可配置：
  - 编程语言（默认 Python 3）
  - 最多 6 组测试用例，每组含「标准输入」与「期望输出」（各最长 2000 字，输入可为空）
  - 每组限时（默认 2000 ms，200–5000 ms）与内存上限（默认 256 MB，32–512 MB）
  - 参考答案 / 解析 / 知识点（沿用原有字段）
- **自动评测**：编程题填写了至少 1 组有效测试用例时，学员交卷后逐组运行代码并比对标准输出
  - 输出比对：统一换行（CRLF → LF）、去掉每行行尾空格与首尾空行后精确比较
  - 计分：`round(题目分值 × 通过组数 / 总组数, 2)`，按通过组数给部分分；全部通过才标记 `correct=true`
  - 判定状态：`passed / wrong_answer / compile_error / runtime_error / timeout / output_limit / empty`
  - 单题结果落库到 `integration_exam_submission.code_results_json`（仅保存状态、通过数、耗时、截断后的错误提示，不保存测试用例输入 / 期望输出）
- **人工阅卷兼容**：未配置测试用例的编程题（含旧版本已发布的考试快照）继续由教师人工阅卷；简答题不变。只要仍有人工阅卷题，交卷后 `pendingGrade=true`，教师批改后回写总分、及格状态与任务点
- 多次作答取最高分、任务点、统计 / CSV、AI 学情上下文等全部沿用统一口径：自动评测编程题计入「自动判分」`objective_score`，人工阅卷题计入 `subjective_score`

## 数据与接口

- 无新增数据表、无新增环境变量；`integration_exam_submission` 启动时幂等新增 `code_results_json JSON NULL`
- 题库 `integration_question.answer` 对编程题为 JSON 对象（`language / testCases / timeLimitMs / memoryLimitMb / referenceAnswer`），旧版字符串答案兼容
- 考试快照 `integration_exam.questions` 的编程题新增顶层 `language / testCases / timeLimitMs / memoryLimitMb` 字段；旧快照按人工阅卷处理
- 学员端 `GET /api/student/exams/:id` 与试卷公开题面**不返回** `testCases`、`expectedOutput` 与 `referenceAnswer`，只返回 `autoGraded / language / languageLabel / testCaseCount / timeLimitMs / memoryLimitMb`
- 交卷接口 `POST /api/student/exams/:id/submit` 返回新增 `autoCodeScore` 与 `codeResults`；沙箱不可用时返回 503 中文提示且不写坏成绩
- 教师端 `GET /api/teacher/exams/:id` 的提交记录新增 `codeResults`；教师阅卷弹窗只对人工阅卷题展示打分框，自动评测题展示「第 N 题 · 语言 · 通过组数 · 得分」摘要
- 学员复盘展示：你的代码、`自动评测 X / Y 组用例通过`、语言 / 用时、逐组用例状态标签（通过 / 答案错误 / 编译错误 / 运行错误 / 超时 / 输出超限）与错误提示；交卷后展示参考答案与解析
- 题库编辑器与建卷弹窗共用前端测试用例编辑器，支持增删用例（最多 6 组）、语言下拉、限时 / 内存设置与参考答案；390px 下自动单列

## 沙箱实现与边界

`integration/server/src/code-sandbox.js`（零第三方依赖）：

- 每次评测在系统临时目录创建独立工作目录，写入源码并编译 / 运行；结束后递归删除
- 限制环境变量为最小集合（`PATH / HOME / TMPDIR / LANG / LC_ALL / NODE_NO_WARNINGS`），`HOME` / `TMPDIR` 指向临时目录
- 每组测试用例独立进程组，独立超时；超时、输出超限或结束时杀掉整个进程组
- 输出上限 64KB；编译器超时 10 秒
- 检测到 `prlimit` 时追加限制：地址空间（JavaScript 用 `--max-old-space-size` + 放宽虚拟地址空间校验）、文件大小 64MB、句柄数 64、core 0、CPU 时间；JavaScript 还会以 `--max-old-space-size` 限制堆
- 编译错误 / 运行错误提示会清洗临时目录绝对路径，只保留相对文件名
- 镜像 `integration/server/Dockerfile` 增加 `python3 g++ util-linux util-linux-misc`，以支持四种语言与 `prlimit`
- **边界**：当前为进程级沙箱（临时目录 + 时间 / 内存 / 输出 / 资源限制 + 受限环境变量），适合课程作业与防误操作，不等同于容器 / 虚拟机级强隔离；若面向不可信公共网络执行代码，部署时应把 `integration` 或独立 code runner 放进单独容器，并叠加只读根文件系统、`cap_drop: ALL`、无外网 egress、seccomp / AppArmor 等更强隔离
- **边界**：同一批多次作答仍按最高已批改分取最高；自动评测部分分按通过组数线性折算，不区分用例难度权重；暂未做代码相似度查重、单次提交总时长上限与编译器缓存

## 验收结果

- 代码沙箱独立单测：**10 / 10 通过**（四语言可用性、Python 全通过 + 行尾空白归一、JavaScript 部分通过、C 编译通过、C++ 编译错误、Python 超时、运行错误、输出超限、不支持语言、空代码），错误提示不再包含临时绝对路径
- API 专项：**43 / 43 通过**
  - 题库创建 / 编辑编程题配置与测试用例持久化；学员不能读取教师语言接口
  - 非法语言 / 超 6 组用例 / 缺期望输出 / 限时越界 / 内存越界 400 中文提示
  - 纯编程 + 简答考试本地托管；学员题面不泄露测试用例与参考答案
  - 第 1 次交卷：Python 3/3 得 30、JavaScript 1/2 得 10、C++ 编译错误得 0（自动分 40）、人工题待批改；`code_results_json` 落库
  - 教师阅卷只对人工题打分，回写 40 + 35 = 75 分及格
  - 第 2 次交卷：Python 错误答案 0、JavaScript 死循环超时 0、C++ 正确 10，待批改 10 分不覆盖已批改最高 75 分
  - 自动提交空答案：自动评测编程题记 0 分，人工题仍待批改
- Playwright E2E：**16 / 16 通过**（桌面 1440×960 + 手机 390×844，零横向溢出、零 JS 报错）
  - 教师建卷弹窗配置 Python 编程题与 2 组测试用例并发布
  - 学员作答页显示语言、自动评测说明与测试用例数量
  - 学员提交部分正确代码后，复盘展示 `自动评测 1 / 2 组用例通过`、部分通过、用例 1 通过 / 用例 2 答案错误
  - 手机端再考一次全通过，复盘展示 `2 / 2 组用例通过` 与最高分 100
  - 教师考试列表显示「编程自动评测 1」，试卷与成绩弹窗展示自动评测摘要、测试用例与期望输出
- StudyFlow 引擎单测：**12 / 12 通过**（版本对齐 `0.0.28`；Node 22 下使用 `--experimental-test-isolation=none` 连续 3 次稳定通过，规避 Node test runner 偶发序列化错误）
- 本地服务：MySQL / PlayEdu / S3 / SurveyKing / nginx / hub / StudyFlow（真实免费池 75 / 75，版本 `0.0.28`）正常；`verify-docker-deploy.py` 静态预检全部通过（Docker 运行时仍因本机无 Docker 跳过）
- 演示数据恢复基线：临时考试 / 提交 / 题库 / 事件清理完成，AI 会话 / 消息 / 动作保持 0

## 截图

- `docs/screenshots/hub-v28-teacher-builder.png`：教师建卷弹窗配置 Python 编程题与 2 组测试用例（桌面）
- `docs/screenshots/hub-v28-teacher-grader.png`：教师试卷与成绩弹窗展示自动评测摘要（桌面）
- `docs/screenshots/hub-v28-student-taking.png`：学员作答页编程题（桌面）
- `docs/screenshots/hub-v28-student-result.png`：学员复盘部分通过 + 逐组用例状态（桌面）
- `docs/screenshots/hub-v28-mobile-taking.png`：390px 手机端作答编程题
- `docs/screenshots/hub-v28-mobile-result.png`：390px 手机端复盘全部通过

## 下一步

- 剩余路线图项：自定义出题扩展到编程题；部署主机 Docker 运行时实测与真实公网域名 / 证书上线（本机无 Docker 与公网域名）