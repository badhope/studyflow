# v0.20.0 深度学习课程深造：KaTeX 公式 / 课程代码在线运行 / 3D Bloom 后处理

日期：2026-12-29 · 线上：`https://study.badhope.top` · 版本：`0.20.0` · schemaVersion：`1`

这一轮从「换生态」继续往深里做：把深度学习核心课的公式排版拉到论文级、让课程代码可以在线修改运行、把 3D 星盘 / 3D 剧场 / 主页星云雕塑升级为官方后处理 Bloom 管线，同时把 AI 导师回答里的 LaTeX 公式正确渲染出来。

## 三项深造能力

| 能力 | 引入生态 / 能力 | 深造前 | 深造后 |
|---|---|---|---|
| 数学公式排版 | **KaTeX 0.19.4**（`vendor/katex/katex.min.js` + CSS + 20 个 woff2 字体，MIT） | 课程公式是深色代码 chip 或纯文本；AI 回答里的 LaTeX 原样露出，`\[...\]` 还会被 Markdown 吃掉反斜杠 | 课程正文 / 列表 / 提示 / 导语支持 `$...$` 行内与 `$$...$$` 块级公式；AI 回答支持 `$...$`、`$$...$$`、`\(...\)`、`\[...\]` 四种常见格式；代码块与行内代码不参与公式解析 |
| 课程代码在线运行 | 复用 `integration/server/src/code-sandbox.js` 本地沙箱 + 新增 `runCodePractice` 与 `POST /api/learn/run-code`；生产容器补充 Alpine `py3-numpy` 2.5.5 | 课程代码块只能「复制代码」，需要本地装环境才能跑 | 每个课程代码块新增「▶ 运行代码」：弹窗内 CodeMirror 6 可编辑代码、切换 Python / JavaScript / C / C++、填写标准输入，实时显示标准输出 / 标准错误 / 耗时；登录用户 20 次 / 分钟限频，游客点击给出登录提示；缺少重型依赖时给出友好说明 |
| 3D 后处理视觉 | **Three.js r160 官方 examples/jsm**：`EffectComposer` / `RenderPass` / `UnrealBloomPass` / `OutputPass` / `ShaderPass` / `MaskPass` / `Pass` + 3 个 shader（MIT，`vendor/three-addons/`） | 星盘、3D 剧场与主页神经网络只有材质自发光和贴图光晕 | 桌面端（宽度 ≥760、非触屏粗指针、≥4 核）启用 Bloom：主页星云雕塑、课程 / 分析星盘、7 节 3D 剧场获得更通透的霓虹光晕；手机端不加载任何后处理模块（0 个 addon 请求），保持原性能与 WebGL 降级路径 |

## 关键实现与踩坑修复

### 1. KaTeX + AI Markdown 数学渲染

- `learnInline()` 先保护反引号行内代码与数学片段（`$$...$$`、`$...$`），再执行 `**加粗**`，最后把占位符替换为 KaTeX HTML，避免 Markdown 与公式互相破坏。
- `renderMathInDom()` 用 `TreeWalker` 扫描已渲染 DOM 的文本节点，跳过 `pre / code / .katex / script / textarea`，用于 AI 回答与课时导语等未经过 `learnInline` 的原文。
- `renderAiMarkdown()` 在 `marked` 解析前保护 `$...$`、`$$...$$`、`\(...\)`、`\[...\]` 四种格式（用 `SFMATH<n>TOKEN` 占位），DOMPurify 清洗后再替换为 KaTeX HTML；重要踩坑：
  1. 模型实际常输出 `\[...\]` / `\(...\)`，若等 marked 解析完再处理，反斜杠已被当作 Markdown 转义吃掉，只剩 `[ ... ]`，因此必须在 marked 之前保护；
  2. 初版把公式渲染应用到了整个 `#ai-thread`，导致用户自己输入的 `$...$` 被渲染成省略号圆点；已收紧为只遍历 `.ai-msg.assistant .ai-bubble`，用户气泡保持纯文本。
- 深度学习核心课升级 15 处公式：ReLU、两层 MLP 前向、MSE / BCE / 交叉熵、链式法则与 MLP 反向梯度、softmax 梯度、SGD 更新、Adam 一阶 / 二阶矩与参数更新（块级显示公式）、L2 正则、CNN 输出尺寸、ResNet 残差、RNN 状态更新、LSTM 细胞状态、Seq2Seq 注意力与 Self-Attention 公式（块级显示公式）。

### 2. 课程代码在线运行

- 沙箱扩展：`runCodeSandbox({ ..., captureOutput: true })` 在用例结果中附带截断后的 `stdout / stderr`；新增 `runCodePractice()` 返回 `{ verdict, timeMs, stdout, stderr, message }`，复用原临时目录、受限环境、超时杀进程组、64KB 输出上限与 `prlimit` 保护。
- 新接口 `POST /api/learn/run-code`（`auth()`，学员 / 教师均可）：校验语言、空代码、5000 字代码上限、2000 字标准输入上限；每用户 20 次 / 60 秒限频（429）；默认 3 秒、最大 5 秒；返回 `verdict / stdout / stderr / message / timeMs / languageLabel`。
- 生产容器补充 NumPy 并修复卡死：Alpine `apk add py3-numpy` 安装 NumPy 2.5.5；首次实测 `import numpy` 在沙箱中一直超时（3s / 5s 均超时），原因是在 `prlimit` 与受限进程数环境下 OpenBLAS 默认多线程初始化卡住；在沙箱默认 env 增加 `OPENBLAS_NUM_THREADS=1`、`OMP_NUM_THREADS=1`、`MKL_NUM_THREADS=1`、`NUMEXPR_NUM_THREADS=1` 与 `PYTHONIOENCODING=utf-8` 后，NumPy 课程示例 305ms 跑通并输出 `[0.39053855 0.60946145]`。
- 前端：课程代码块头部复制按钮旁新增「▶ 运行代码」；弹窗复用 CodeMirror 6（新增通用 `textarea[data-code-editor]` 选择器），语言切换跟随 `[data-code-lang]`；结果区展示状态徽章、语言与耗时、标准输出、标准错误 / 提示。若错误包含 `No module named`，额外提示「在线沙箱预装 Python 标准库与 NumPy；PyTorch、torchvision、transformers、torchinfo 等重型依赖示例请在本地虚拟环境运行」。
- 安全与权限：游客不发起请求（toast 提示登录）；接口未登录 401；不暴露服务器路径（沿用 `scrub` 清理临时目录）；Python 使用 `-I` 隔离模式；C/C++ 仍走编译限制；JS 限制堆大小。

### 3. Three.js Bloom 与透明画布 alpha 修复

- `sf-postfx.js` 动态加载 `vendor/three-addons/`（仅桌面条件满足时加载，手机端 0 个 addon 请求）；导出 `attachBloom({ THREE, renderer, scene, camera, ... })`，提供 `resize / render / dispose`；`hero-orb.js`、`tutor-3d.js`、`dl-scenes.js` 在 `postfx` 就绪前回退 `renderer.render`，就绪后走 `composer.render`，销毁时释放 composer / passes。
- 踩坑：`UnrealBloomPass` 默认 `AdditiveBlending` 会把透明 canvas 的 alpha 累加成不透明，3D 剧场原本的星云背景变成纯黑。对 vendored `UnrealBloomPass.js` 打补丁：`blendMaterial` 改为 `CustomBlending + AddEquation + blendSrc OneFactor + blendDst OneFactor + blendSrcAlpha ZeroFactor + blendDstAlpha OneFactor`，只叠加 RGB 光晕、保持目标 alpha；背景星云恢复，光晕保留。
- 移动端 / 低端保护：`shouldUsePostFx()` 要求非 `pointer: coarse`、`innerWidth >= 760`、`hardwareConcurrency >= 4`；不满足直接返回 null，不加载 addon。保留原 WebGL 降级与 3D 交互逻辑（拖拽、节点点击、暂停、重置）。

## 修改文件

- 前端：`integration/web/app.js`、`app.css`、`builtin-courses.js`、`index.html`、`sw.js`、`sf-postfx.js`、`hero-orb.js`、`tutor-3d.js`、`dl-scenes.js`、`vendor/katex/*`、`vendor/three-addons/*`
- 服务端：`integration/server/src/code-sandbox.js`、`src/index.js`、`package.json`、`package-lock.json`
- AI 引擎：`apps/ai-engine/package.json`、`package-lock.json`、`src/server.js`、`test/engine.test.js`（`npm test` 增加 `--test-concurrency=1 test/engine.test.js`，规避本机 Node v22.24 并行测试 runner IPC 解析异常）
- 文档：`README.md`、`docs/licenses.md`、`docs/architecture.md`、`docs/runbook.md`、`integration/README.md`、本文件

无新增数据库表 / 迁移 / 环境变量 / 业务表结构变更；新增接口 `POST /api/learn/run-code`；生产容器新增 Alpine `py3-numpy` 包并重提交 `studyflow-integration:0.2.0` 镜像。

## 验收

### 本地 / 构建前

- AI 引擎单测：**12 / 12**（`npm test` 与 `node --test --test-concurrency=1 test/engine.test.js` 均通过）。
- 沙箱直测：Python 标准输入输出、运行时报错 traceback、JavaScript、C++ 编译错误均返回预期 `verdict` 与 `stdout / stderr / message`。
- 本地 API：未登录 401；空代码 400；不支持语言 400；标准输入超过 2000 字 400；连续调用第 20 次后返回 429；登录 cookie 运行 Python + stdin 返回 `42`，运行时报错返回 traceback。
- 本地浏览器：课程 0 行内公式 5 处、课程 2 块级公式 2 处；游客点击运行只出现登录提示不打开弹窗；登录后弹窗挂载 CodeMirror、首段 NumPy 示例运行成功输出概率、改写为 `print(int(input()) + 1)` + stdin `41` 输出 `42`、运行时错误显示 traceback；手机 390px 无横向溢出。
- AI 公式：真实生产 AI 接口返回 Adam 公式（`\[...\]` 块级）在浏览器中渲染 7 个 `.katex` 节点 / 1 个 `.katex-display` 块；验证后已删除测试对话。
- 本地 3D：桌面端加载 10 个 three-addons 模块，星盘拖拽 `yaw -0.32 → 0.40`、3D 剧场动画正常、无黑色背景；手机 390px 端 0 个 addon 请求、无 WebGL 失败。

### 线上真实域名（无请求拦截）

- `GET https://study.badhope.top/api/health` → `0.20.0 / schemaVersion 1`；AI 引擎 `/api/health` → `0.20.0 / status ok`；`integration` / `ai-engine` 容器 Up healthy。
- 新静态资源全部 200：`/vendor/katex/katex.min.js` 273,267 B、`katex.min.css` 24,793 B、`KaTeX_Main-Regular.woff2` 26,272 B、`/sf-postfx.js` 2,684 B、`/vendor/three-addons/postprocessing/UnrealBloomPass.js` 12,746 B、`CopyShader.js` 571 B、`/app.js` 579,892 B、`/builtin-courses.js` 64,756 B；`/sw.js` 缓存名 `studyflow-v0.20.0-1`。
- `POST /api/learn/run-code` 未登录 401；登录学员 Python + stdin `20 22` 返回 `42`；运行时报错返回 `runtime_error` 与 traceback；NumPy 课程示例返回 `accepted`、305ms、`[0.39053855 0.60946145]`。
- `prod_v20_smoke.py`：**12 / 12** ——
  - 课程 0 公式 5 处 / 高亮 3 块 / 运行按钮 3 个，游客点击只提示登录；
  - 课程 2 块级公式 2 处；
  - 主页 Bloom：10 个 three-addons 加载，`orb-ready`；星盘 Bloom：`_starCtrl.ok`，10 个 addon 加载；
  - 学员在线运行 NumPy 示例：`运行成功`，输出 `[0.39053855 0.60946145]`，294ms；改写 stdin 示例输出 `42`；关闭弹窗清理正常；
  - 手机 390px：0 个 three-addons 请求、公式 5 处、零横向溢出、无 3D 失败；
  - 桌面 / 手机均零 pageerror、零业务 console error。
- Service Worker（真实线上独立上下文）：缓存 `studyflow-v0.20.0-1` 共 **64** 条，其中 KaTeX 22 条（JS + CSS + 20 个 woff2 字体）、three-addons 11 条、`/sf-postfx.js` 在缓存内。

### 生产实拍截图（`docs/screenshots/v20/`）

| 文件 | 内容 |
|---|---|
| `v20-lesson-formulas-desktop.webp` | 课时 1 行内公式（ReLU / 前向传播）与带「运行代码」按钮的代码块 |
| `v20-lesson-adam-formula-desktop.webp` | 课时 3 Adam 块级公式与更新公式排版 |
| `v20-lesson-formulas-mobile.webp` | 手机 390px 公式排版 |
| `v20-code-runner-desktop.webp` | 课程 NumPy 示例在线运行成功 |
| `v20-code-runner-mobile.webp` | 手机 390px 代码运行弹窗 |
| `v20-home-bloom-desktop.webp` | 主页神经网络星云 Bloom |
| `v20-starmap-bloom-desktop.webp` | 深度学习课程知识星盘 Bloom |

## 部署记录

沿用 `cat file | ssh` 上传 → `docker cp` 解包 / 覆盖文件 → `docker commit` 更新 `studyflow-integration:0.2.0` / `studyflow-ai:0.2.0` → `docker compose --env-file .env --profile core --profile relay up -d --no-build --force-recreate integration ai-engine`。生产 integration 容器内 `apk add --no-cache py3-numpy` 安装 NumPy 2.5.5 后重新 commit；发现首次打包遗漏 `hero-orb.js / tutor-3d.js / dl-scenes.js` 后补传并重新 commit；发现 NumPy 在 prlimit 下导入卡死后补充沙箱线程环境变量并重建 integration。无数据库 / schema / 环境变量变更。
