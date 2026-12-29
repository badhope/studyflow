# v0.18.0 全仓开源生态深挖与替换验收

日期：2026-12-29 · 线上：`https://study.badhope.top` · 版本：`0.18.0` · schemaVersion：`1`

本轮不是新增业务功能，而是把全仓所有自研模块重新扫一遍：哪些是在重写成熟生态已经解决得很好的轮子，能换就直接换掉，并把已经过时的旧实现清走。业务规则、教学交互与安全边界不硬套库，保留自研。

## 一、逐模块盘点结论

| 模块 | 原实现 | 审计结论 | v0.18 动作 |
|---|---|---|---|
| `integration/server/src/index.js`（7498 行） | Express 4 + 126 处手写 `asyncH` 包装异步路由；手写 `decodeUploadName` 修复 multer 文件名 latin1 乱码；手写两处 MIME 映射表；手写 `randomCode` 循环 | Express 5 已原生捕获 async handler 拒绝；multer 2.5 已支持 `defParamCharset: 'utf8'`；MIME 查询与随机码都属于成熟库职责 | Express 4.21 → **5.3.0**，删掉 126 处 `asyncH` 与辅助函数；新增空 body 兼容中间件；multer 启用 `defParamCharset: 'utf8'`，删除 `decodeUploadName`；引入 **mime-types 2.1.35**、**nanoid 3.3.20** |
| `apps/ai-engine/src/server.js`（277 行） | 手写 `node:http` 路由匹配、`readJsonBody` 长度限制 / JSON 解析、404 与错误边界 | 路由与 JSON body 解析是 Express 的标准能力；SSE 仍保留轻量手写（简单帧协议），SSE 解析继续用 `eventsource-parser` | 引入 **Express 5.3.0**：`express.json({ limit })`、`app.get/post`、统一 404 / 错误中间件；保留原接口、错误文案与 12 项单测 |
| `integration/web/app.js`（8734 行） | `esc` 手写 HTML 转义；路由 / 页签 / 弹窗 / 表单等业务 DOM 编排 | 转义是通用能力；业务编排与无构建轻量约束不适合上框架，保留 | 引入本地 vendor **escape-html 1.0.3** ESM 包装，替换重复手写转义 |
| `integration/web/tutor-3d.js`、`dl-scenes.js` | 两套手写 pointer 事件拖拽 / 双指捏合 / 滚轮 / 惯性 / 自动旋转控制器（各 80–140 行） | Three.js 官方 `OrbitControls` 已覆盖桌面拖拽、触摸双指、滚轮缩放、阻尼、极角限制、自动旋转，且与当前 Three.js r160 配套 | vendor 官方 **`OrbitControls.js`（three r160）** 并适配：保留原控制器方法（`getViewState / zoomBy / resetView / toggleAutoRotate / getSelected / getNodeScreenPos`）与节点点击 / 悬停；3D 剧场设置 `enableZoom:false` + `touch-action: pan-y` 保留手机页面滚动；顺带修复软件渲染下首帧 `dt` 可能为负的 bug |
| `integration/web/dl-toolbox.js`、`dl-scenes.js`、`tutor-3d.js`、`tutor-3d-models.js`、`hero-orb.js` | 5 处手写 LCG / mulberry32 伪随机数 | 服务端早已使用 seedrandom，前端重复造轮子 | vendor **seedrandom 3.0.5**（`seedrandom.min.js` + `seedrandom.LICENSE`）与 `rand.js` ESM 包装，统一替换 5 处手写 PRNG，并修复 UMD 作为 `Math` 方法调用时返回值语义的坑 |
| `integration/web/star-map.js`（868 行） | v0.8 通用知识星图 + 主页星球；v0.14 起课程 / 分析页已切换到 `tutor-3d.js` 统一星盘，`mountKnowledgeStarMap` 自 v0.14 起无任何调用 | 已确认零引用的旧实现，属于历史包袱 | 删除整个 `star-map.js`，只把仍在用的主页神经网络星球抽成 **`hero-orb.js`（280 行）**；更新 `app.js` 导入、`disposeHeroOrbs` 与 SW 预缓存 |
| `integration/web/dl-viz.js`、`dl-toolbox.js` MLP | 7 个 2D 交互实验室；手写小型 MLP 前向 / 反向 / Adam / Momentum / SGD | 这些是教学用途的确定性教具，代码直接对应课堂讲解，换通用 ML 库反而不可见、改动大且增加体积，保留并显式声明 | 只把其中的随机数替换为 seedrandom；其余保留 |
| `integration/server/src/code-sandbox.js` | 进程级代码沙箱（临时目录、超时杀进程组、prlimit、64KB 输出限制） | 安全边界需要逐项可控，没有轻量可嵌入的等价库；保留 | 不动 |
| `tests / scripts / android / deploy / apps/*` | 部署脚本、Android WebView 壳、上游 PlayEdu / SurveyKing / kkFileView / SRS | 上游已有现成组件；本轮扫描未发现新的值得替换的手写大件 | 不新增改动，保留 |
| 业务逻辑（测验 / 考试 / 错题本 / AI 动作提案 / 评语条件模板 / AI 导师快照） | 与平台数据模型强绑定 | 属于产品规则而非通用轮子，强行换库只会更复杂 | 全部保留 |

## 二、替换后的实现要点

1. **Express 5 升级（hub）**：`integration/server` 依赖升级到 `express@5.3.0`；用 AST 精确剥离 126 处 `asyncH(...)` 包装；新增中间件把无请求体的 `req.body` 统一补成 `{}`，保持原处理函数中 `req.body.foo` 读取安全；错误处理继续映射非法 JSON 400、请求过大 413、API 未匹配 JSON 404。
2. **上传文件名与 MIME**：`uploadMw` 与 `resourceUploadMw` 均设置 `defParamCharset: 'utf8'`，中文文件名不再需要 `decodeUploadName` 的 latin1→utf8 补救；媒体代理 `/api/media/:rid` 与公开资料 `/api/public/resources/:token/:name` 改用 `mime-types`，文本类仍固定 `text/plain; charset=utf-8`。
3. **nanoid 随机码**：`randomCode = customAlphabet('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', 6)`，同时支持 `randomCode(6)` 班级码与 `randomCode(4)` 签到码。
4. **AI 引擎 Express 化**：`createHandler()` 返回 Express app；`express.json({ limit })` 替代 `readJsonBody`；`entity.parse.failed` / `entity.too.large` 映射回原中文错误；健康检查、聊天、SSE 流式响应与免费模型池逻辑不变。
5. **OrbitControls**：`tutor-3d.js` 的视图状态由相机方位角 / 极角计算，`yaw/pitch/zoom` 接口保持兼容；节点点击仍走 Raycaster + 6px 位移阈值；`dl-scenes.js` 关闭缩放并保留纵向页面滚动；星盘 `autoRotateSpeed = 0.085 / (2π/60)`、3D 剧场按 `meta.spin` 换算，保持原转速。
6. **seedrandom + escape-html**：新增 `integration/web/rand.js` 封装 `seedrandom` 为独立 PRNG，避免调用 `Math.seedrandom` 时污染 `Math.random`；新增 `vendor/escape-html.esm.js` 与 LICENSE，5 处重复转义合并为一个实现。
7. **旧星图清理**：删除 `star-map.js` 后，`#/learn` 主页星球改用 `hero-orb.js`，SW 预缓存改为 `/hero-orb.js`、`/rand.js`、`/vendor/three-orbit-controls.js`、`/vendor/seedrandom.min.js`、`/vendor/escape-html.esm.js`，缓存名 `studyflow-v0.18.0-1`。
8. **稳定性修复**：`dl-scenes.js`、`tutor-3d.js`、`hero-orb.js` 的帧间隔 `dt` 下限钳到 0，修复 SwiftShader 等软件渲染下首帧时间戳早于 `performance.now()` 导致动画时间为负的问题。

## 三、验收

### 本地与接口

- AI 引擎 `npm test`：**12 / 12**（含新增 Express 入口下健康检查、SSE 流式回答、普通回答、参数校验、404 与免费池用例）。
- 本地 hub（Express 5 + MySQL）：`/api/health` 返回 `0.18.0 / schemaVersion 1`；`/api/teacher/overview`、`/api/teacher/classes/10`、`/api/teacher/users`、`/api/teacher/classes/10/learning-analysis`、`/api/teacher/classes/10/ai-config`、`/api/student/overview`、`/api/student/classes`、`/api/student/classes/10`、`/api/assistant/status`、`/api/assistant/tutor` 全部 200；未登录 401；`/api/does-not-exist` JSON 404；非法 JSON 400。
- 上传 / 下载回归：multipart 上传中文文件名 `中文资料测试.pdf`，数据库 `original_name` 完整保留，公开地址返回 `application/pdf` 与 RFC 5987 文件名，删除后不留记录；作业附件 `res.download` 正常返回附件头。
- 本地临时创建的数据已清理（测试会话、测试资料均已删除）。

### 前端与 3D

- `check_eco.py`：**19 / 19** —— seedrandom 全局加载、主页星球挂载、课程 3D 星盘挂载、拖拽改 yaw/pitch、滚轮缩放、重置视角、点击节点 n4 选中、3D 剧场拖拽 / 暂停 / 重置、MLP 工具箱训练（约 134 步、100%、loss 0.001）、手机 390px 无横向溢出、手机触摸点选与拖拽、零 pageerror。
- `check_login_ai.py`：**6 / 6** —— 生产账号登录、学员班级页、AI 导师 3D 星盘挂载、拖拽、点击 n6 选中、零 pageerror。
- `check_scenes.py`：**14 / 14** —— 7 节课 3D 剧场逐课挂载与代表课拖拽、关闭 WebGL 时 15 个降级节点可点、3D 剧场降级提示、零 pageerror。
- 合计前端专项 **39 / 39** 通过；验收脚本位于 `/tmp/sf-v18/`（临时目录，未入仓）。

### 线上验收

- 线上 `https://study.badhope.top/api/health` 返回 `0.18.0 / schemaVersion 1`；AI 引擎容器内 `/api/health` 返回 `0.18.0 / free-pool 39 个可用`。
- 线上 `/sw.js` 缓存名 `studyflow-v0.18.0-1`，列出 `/hero-orb.js`、`/rand.js`、`/vendor/three-orbit-controls.js`、`/vendor/seedrandom.min.js`、`/vendor/escape-html.esm.js`，无 `/star-map.js`；`/star-map.js` 返回 404。
- 线上真实域名无拦截冒烟 `prod_smoke.py`：**32 / 32** —— 0.18.0 健康检查、全部新静态资源 200、主页星球挂载、课程星盘拖拽 / 点击 n4、3D 剧场挂载、MLP 工具箱训练（90 步 / 100%）、游客零 pageerror、学员登录与 5 个核心页零横向溢出、AI 导师 3D 星盘、教师登录与 3 个核心页零横向溢出、手机 390px 星盘挂载 / 触摸选点 / 零溢出、零 pageerror。
- 生产容器 `integration` / `ai-engine` 版本均为 `0.18.0`，`docker compose ps` 均 Up / healthy。
- 3 张线上实拍截图入库 `docs/screenshots/v18/`：`v18-course-star-map-desktop.webp`（OrbitControls 旋转后点击「反向传播」）、`v18-lesson-3d-desktop.webp`（第 5 课注意力 3D 剧场）、`v18-toolbox-mlp-desktop.webp`（MLP 训练 130 步 / 100%）。

## 四、改动文件

- 服务端：`integration/server/package.json`、`package-lock.json`、`src/index.js`
- AI 引擎：`apps/ai-engine/package.json`、`package-lock.json`、`src/server.js`、`test/engine.test.js`
- 前端：`integration/web/app.js`、`sw.js`、`index.html`、`dl-scenes.js`、`dl-toolbox.js`、`tutor-3d.js`、`tutor-3d-models.js`、`rand.js`（新）、`hero-orb.js`（新，替代删除的 `star-map.js`）、`vendor/three-orbit-controls.js`、`vendor/seedrandom.min.js`、`vendor/seedrandom.LICENSE`、`vendor/escape-html.esm.js`、`vendor/escape-html.LICENSE`
- 文档：`README.md`、`docs/licenses.md`、`docs/architecture.md`、`docs/runbook.md`、`integration/README.md`、`apps/ai-engine/README.md`、本文件
- 无数据库表结构变更、无新增环境变量、无业务 API 契约变更。
