# StudyFlow 生态选型与替换决策（v1.0.0）

> 原则：能用成熟、维护活跃、许可证兼容的开源库就不手写；基础课与常规实验 2D 优先；不引入需要外部账号或商业授权的重依赖。

## 1. 前端

| 领域 | 采用 | 替代 / 去掉的手写实现 | 许可证 | 说明 |
| --- | --- | --- | --- | --- |
| Markdown 渲染 | `marked` + `DOMPurify` + `highlight.js` | 自写 Markdown 解析 / 高亮 | MIT / Apache-2.0 / BSD-3-Clause | AI 回答、课程正文、讨论内容统一走原生渲染与 XSS 清洗 |
| 数学公式 | `KaTeX` | 纯文本公式 / MathJax 重运行时 | MIT | 深度学习课程公式、AI 回答公式快速渲染 |
| 图表 | `ECharts` | 手写 Canvas 折线/柱状图 | Apache-2.0 | 学情分析、班级分析、预测趋势 |
| 代码编辑 | `CodeMirror 6` bundle | textarea 手写高亮 | MIT | Notebook、代码实验、课程块代码 |
| 语料检索 | `MiniSearch`（服务端）+ 自研 tokenize | 手写子串扫描 | MIT | 课程资料 RAG 与全局搜索的本地索引 |
| 视频播放 | `hls.js`（直播）+ `flv.js`（录制回放） | 无 / 原生 video 不支持 | Apache-2.0 / Apache-2.0 | SRS HLS 直播与 FLV DVR 回放 |
| 实时 AI 流 | `eventsource-parser` | 手写 SSE 切分 | MIT | 浏览器与服务端统一解析 SSE |
| 3D 星图 | `three.js` + 官方 addons（EffectComposer / UnrealBloomPass 等） | 自写 WebGL 星图 | MIT | 仅知识星图可选 3D；默认 2D / 不旋转 |
| 浏览器内真实小模型 | `TensorFlow.js` | 预置动画冒充训练 | Apache-2.0 | H2：两层 MLP 在浏览器真实训练，展示决策边界随 epoch 变化 |
| 日期处理 | `dayjs` + utc 插件 | 手写时区换算 | MIT | 统一 UTC+8 展示 |
| 随机种子 | `seedrandom` | Math.random 不稳定 | MIT | 考试题序/选项乱序、固定随机种子 |
| 二维码 | `qrcode` | 手写 QR 编码 | MIT | 签到二维码 |
| 转义 | `escape-html` | 手写 esc | MIT | 前端模板转义 |

## 2. 服务端

| 领域 | 采用 | 替代 / 去掉的手写实现 | 许可证 | 说明 |
| --- | --- | --- | --- | --- |
| PDF 文本抽取 | `pdfjs-dist` | 手写 PDF 解析 | Apache-2.0 | 班级资料 RAG 文本抽取（v0.28.0） |
| DOCX 文本抽取 | `mammoth` | 手写 docx XML 解析 | BSD-2-Clause | 班级资料 RAG 文本抽取（v0.28.0） |
| ZIP 打包 | `archiver` | 手写 zip 二进制 | MIT | 作业提交批量打包下载（v0.31.0） |
| 本地全文检索 | `MiniSearch` | 手写倒排表 / SQL LIKE | MIT | 资料分块检索、RAG 引用 |
| 距离计算 | `geolib` | 手写 Haversine | MIT | 定位签到距离校验 |
| 文件名清洗 | `sanitize-filename` | 手写正则 | MIT | 上传附件与打包下载文件名 |
| CSV | `csv-stringify` | 手写转义 | MIT | 成绩 / 错题 / 重练导出 |
| 安全头 / 限流 / 压缩 | `helmet`、`express-rate-limit`、`compression` | 手写中间件 | MIT | 基础 Web 安全与性能 |
| 上传 | `multer` | 手写 multipart 解析 | MIT | 作业附件、资料上传 |
| 认证 | `jsonwebtoken` + `cookie` | 手写 JWT/ Cookie | MIT | HS256 JWT，HttpOnly Cookie |

## 3. 明确不引入 / 暂缓

- **ClamAV（可选）**：v1.1.0 已内置 clamd `INSTREAM` 客户端（`CLAMAV_HOST` / `CLAMAV_PORT` / `CLAMAV_REQUIRED`），生产默认未部署守护进程，仍以启发式扫描（EICAR / MZ / ELF / 危险扩展名）为主；需要强查毒时只需侧车部署 ClamAV 并设置 `CLAMAV_HOST`，不手写病毒引擎。
- **Web Push（v1.1.0 已引入）**：`web-push` + 自建 VAPID 密钥；iOS 需要 ≥16.4 且用户「添加到主屏幕」后才支持 Web Push，桌面 / 安卓 Chrome 可用；浏览器未授权时不打扰。
- **对象存储（v1.1.0 已接入）**：附件优先写 RustFS/S3，`FILE_STORAGE_DRIVER=s3`；本地卷保留作回退与迁移前副本；历史文件用 `scripts/migrate-files-to-s3.js` 迁移并 `--verify`，可 `--rollback`。
- **bubblewrap / nsjail**：生产 bwrap 在容器内因挂载传播权限失败，已改用 util-linux `unshare` + `setpriv` + `prlimit`（compose `security_opt: seccomp:unconfined`）；若宿主不允许该选项，可关闭 `CODE_SANDBOX_REQUIRE_ISOLATION` 退回 prlimit 模式并在 `/api/health` 如实显示。
