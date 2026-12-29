# v0.19.0 前端能力生态升级：TensorFlow.js / CodeMirror 6 / highlight.js / ECharts

日期：2026-12-29 · 线上：`https://study.badhope.top` · 版本：`0.19.0` · schemaVersion：`1`

这轮只做一件事：把前端还在手写、或用普通表单硬撑的能力，换成成熟开源生态里更先进、交互更完整的实现。只看效果，不按包体积或接入成本做取舍；同时保持严格 CSP `script-src 'self'` 不放宽到 `unsafe-eval`。

## 四项升级总览

| 能力 | 引入生态 | 替换 / 升级前 | 落地效果 |
|---|---|---|---|
| 深度学习工具箱 MLP 二分类训练场 | **TensorFlow.js 4.22.0**（`integration/web/vendor/tf.min.js`，Apache-2.0） | `dl-toolbox.js` 手写 `actFn / actDeriv / sigmoid / makeMlpNet / mlpForward / mlpBackward / applyOptimizerArr / mlpOptimizerStep` 等前向、反向与优化器实现（约 138 行） | 改为 `tf.sequential()` 两层隐藏层 + 线性输出 logits，真实 `optimizer.minimize`（Adam / Momentum 0.9 / SGD）+ `sigmoidCrossEntropy().mean()`，决策边界与准确率由 TensorFlow.js 推理；保留原 UI、控件与 `getMlpState()`（新增 `engine: 'tensorflow.js'`） |
| 代码高亮 | **highlight.js 11.13.0**（`vendor/highlight.min.js`，BSD-3-Clause） | 课程代码、AI 回答代码块、代码复盘都是纯文本 `<pre><code>` | 课程阅读器 `.learn-code`、AI 回答 `pre.ai-code`、代码复盘统一高亮；亮暗主题两套 CSS 变量；未知语言自动回退自动检测，不产生控制台告警 |
| 编程题作答编辑器 | **CodeMirror 6**（`vendor/codemirror.bundle.js`，MIT；esbuild 打成 IIFE，暴露 `window.StudyFlowCodeEditor`） | 学员正式考试 / 人工阅卷编程题与教师参考答案都是普通 `<textarea>` | 行号、历史撤销、括号匹配、自动缩进、代码折叠、搜索、括号自动闭合、Tab 缩进、自动补全、Python / JavaScript / C / C++ 语言切换；隐藏 textarea 实时同步，沿用原表单收集逻辑；弹窗 / 切页自动 `destroy()` |
| 学习分析图表 | **ECharts 6.1.0**（`vendor/echarts.min.js`，Apache-2.0） | 只有 3D 知识星图 + 数字统计卡，没有章节 / 状态维度的图表 | 新增 `charts.js`：学员端「章节掌握雷达 + 知识点状态分布环形图」，教师端「班级章节掌握率柱状图 + 学员进度对比横向柱图」；亮暗主题配色、窗口 resize、切页 dispose；学员 / 教师分析页跳转条同步新增「章节图表 / 班级图表」 |

## 关键实现说明

### 1. TensorFlow.js 与严格 CSP

TensorFlow.js 官方 `tf.min.js` 的 core-js / regenerator 包装里有两处动态 `Function(...)`，在 `helmet` 严格 CSP（`script-src 'self'`）下会在脚本加载阶段抛错并导致 `window.tf` 为空。本仓库没有放宽 CSP，而是对 vendored 文件做了两处最小 CSP 兼容补丁，并记录在此：

1. `Iq=function(e){try{if(wq)return Function('return require("'+e+'")')()}catch(e){}}` → 返回 `void 0`（仅 Node `require` 探测，浏览器不需要）。
2. `try{regeneratorRuntime=t}catch(e){Function("r","regeneratorRuntime = r")(t)}` → `catch(e){globalThis.regeneratorRuntime=t}`。

升级 TensorFlow.js 时需重新检查这两处（或改从 ESM 源构建并验证 CSP）。`vendor/tfjs.LICENSE` 随文件保留。

### 2. CodeMirror 6 单文件构建

`integration/web/vendor/codemirror.bundle.js` 由 `codemirror` + `@codemirror/lang-python` / `lang-javascript` / `lang-cpp` + `state` / `view` / `commands` 经 `esbuild --bundle --minify --format=iife --target=es2020` 生成，许可证见 `vendor/codemirror.LICENSE`（MIT，含 Lezer 系列）。接入点：

- 学员正式考试：自动评测编程题、人工阅卷编程题（`.exam-code-text[data-code-lang]`）；
- 教师班级题库 / 建卷：编程题「参考答案 / 评分要点」（`[data-code-ref]`），并跟随 `[data-code-lang]` 下拉框切换语法；
- `state.codeEditors` 跟踪实例；`route()` 与 `closeModal()` 调用 `disposeCodeEditors`；`enhanceCodeEditors()` 在每次注入编辑器前清理已脱离 DOM 的旧实例，避免切换题型后残留。

### 3. highlight.js 作用域

- `renderLearnLesson()` 渲染后调用 `highlightCodeIn(appEl)`；
- `paintAiThread()` 在完整回答渲染后调用 `highlightCodeIn($('#ai-thread'))`（流式 delta 期间不重复高亮，结束后统一上色）；
- `app.css` 新增 `pre code` 浅色令牌变量，`.learn-code` / `.ai-bubble pre code` 深色底使用亮色令牌变量，`.theme-observatory-light .learn-code` 恢复浅色令牌；AI 流式回答结束后实际验证 Python 代码块 `hljs-keyword` 等 token 已生成。

### 4. ECharts 数据口径

- **学员章节掌握雷达**：每课知识点的「已掌握 = 1 分、学习中 = 0.5 分」除以该课知识点总数，满分 100%；7 个章节依次为轴。
- **学员知识点状态分布**：直接使用 `courseProgressStats()` 的 `masteredNodes / learningNodes / totalNodes`，未开始为剩余差值。
- **教师章节掌握率**：每课所有知识点在全班的已掌握人数合计 ÷（参与学习人数 × 该课知识点数）。
- **教师学员进度对比**：按课时完成率排序取前 6 名，对比「课时完成率」与「知识点掌握率」两条横向柱；人数超过 6 时副标题显示「展示前 6 / 总人数」。
- 图表模块 `disposeAnalysisCharts()` 在 `route()` 开头释放；`renderTeacherAnalysis()` 切换班级重新挂载前也会释放旧实例。

## 修改文件

- 修改：`integration/web/app.js`、`app.css`、`dl-toolbox.js`、`index.html`、`sw.js`
- 新增：`integration/web/charts.js`、`integration/web/vendor/tf.min.js`、`tfjs.LICENSE`、`echarts.min.js`、`echarts.LICENSE`、`highlight.min.js`、`highlight.LICENSE`、`codemirror.bundle.js`、`codemirror.LICENSE`
- 版本对齐 `0.19.0`：`integration/server/package.json`、`package-lock.json`、`apps/ai-engine/package.json`、`package-lock.json`、`apps/ai-engine/src/server.js`、`apps/ai-engine/test/engine.test.js`、`integration/web/sw.js`（缓存名 `studyflow-v0.19.0-1`）
- 文档：`README.md`、`docs/licenses.md`、`docs/architecture.md`、`docs/runbook.md`、`integration/README.md`、本文件

无新增数据库表 / 迁移 / 环境变量 / 业务接口；`integration/` 服务端仅版本号变化，`ai-engine` 仅版本号与单测断言变化。

## 验收

### 本地与构建前回归

- AI 引擎单测：**12 / 12** 通过（版本断言更新为 `0.19.0`）。
- 本地 hub `GET /api/health`：`0.19.0 / schemaVersion 1`；未登录 `/api/teacher/overview` → 401；`/api/does-not-exist` → JSON 404；非法 JSON 登录请求 → 400。
- 本地静态资源：`/vendor/tf.min.js`、`/vendor/highlight.min.js`、`/vendor/echarts.min.js`、`/vendor/codemirror.bundle.js`、`/charts.js`、`/sw.js` 全部 200。
- 生产后端 + 本地静态拦截预验（`test_v19_prod.py`）：游客课时高亮 3 块 / 40 tokens；学员雷达 + 环形图 canvas 渲染；教师柱图 + 横向柱图渲染；教师题库 CodeMirror 挂载并同步输入、切换语言不丢内容；TFJS 训练 30 步 loss 0.247 / acc 88%；零 pageerror / 零业务 console error。
- 真实 AI 回答代码块高亮：用生产 AI 接口返回 Python 阶乘代码，`pre.ai-code code.hljs` 1 块 / 11 tokens；验证后已删除该测试对话。
- Service Worker：预缓存条目 30 个，本地检查全部文件存在。

### 线上真实域名验收（无任何请求拦截）

- `GET https://study.badhope.top/api/health` → `0.19.0 / schemaVersion 1`；AI 引擎容器内 `/api/health` → `0.19.0 / status ok`；`integration` / `ai-engine` 容器均 Up healthy。
- 新静态资源全部 200：`tf.min.js` 1,469,781 B、`highlight.min.js` 137,589 B、`echarts.min.js` 1,121,883 B、`codemirror.bundle.js` 660,024 B、`charts.js` 10,875 B；`sw.js` 缓存名 `studyflow-v0.19.0-1`，`/` 入口已加载 4 个新 vendor script。
- `prod_v19_smoke.py`：**15 / 15** 通过 ——
  - 课时代码高亮：3 个代码块 / 42 个 token；
  - TFJS 工具箱：`tf.getBackend() = webgl`，点击训练后真实梯度下降（采样时 step 12 / loss 0.252 / acc 88%，继续训练到 45 步 loss 0.232 / acc 88%）；`getMlpState().engine = 'tensorflow.js'`；
  - 学员分析：雷达图 + 环形图 canvas 实际尺寸 574 × 290，跳转条包含「章节图表」；
  - 教师分析：章节掌握率 + 学员进度对比双图渲染，跳转条包含「班级图表」；
  - CodeMirror：教师题库编程题弹窗挂载 1 个 130px 高编辑器，隐藏 textarea `display:none`，输入 `def solve(x): return x * 2` 实时同步，切换 JavaScript 不丢内容，关闭弹窗不落库；
  - 手机 390 × 844：学员分析双图、教师分析双图均渲染且零横向溢出；
  - 零 pageerror、零业务 console error。
- Service Worker（真实线上、允许 SW 的独立上下文）：仅存在缓存 `studyflow-v0.19.0-1`，共 30 条，包含 `/charts.js`、`/vendor/tf.min.js`、`/vendor/echarts.min.js`、`/vendor/highlight.min.js`、`/vendor/codemirror.bundle.js`。

### 生产实拍截图（`docs/screenshots/v19/`）

| 文件 | 内容 |
|---|---|
| `v19-lesson-code-hl-desktop.webp` | 课时阅读器 Python 代码高亮 |
| `v19-ai-code-hl-desktop.webp` | AI 回答代码块高亮（真实生产 AI 返回） |
| `v19-student-charts-desktop.webp` | 学员章节雷达 + 知识点状态环形图 |
| `v19-student-charts-mobile.webp` | 学员手机 390px 图表 |
| `v19-teacher-charts-desktop.webp` | 教师章节掌握率 + 学员进度对比 |
| `v19-teacher-charts-mobile.webp` | 教师手机 390px 图表 |
| `v19-codemirror-modal-desktop.webp` | 题库编程题 CodeMirror 参考答案编辑器 |
| `v19-toolbox-tfjs-desktop.webp` | TensorFlow.js MLP 训练场 |

## 部署记录

服务器 Docker Hub 仍不可达，沿用 v0.18 流程：`cat file | ssh` 上传压缩包 → `docker cp` 进容器解包 → 覆盖 `/app/server/package.json`、`/app/package.json`、`/app/src/server.js` → `docker commit` 更新 `studyflow-integration:0.2.0` / `studyflow-ai:0.2.0` → `docker compose --env-file .env --profile core --profile relay up -d --no-build --force-recreate integration ai-engine`。生产 repo `/opt/studyflow/repo` 同步更新对应文件；无数据库 / schema / 环境变量改动。
