# 第三方依赖许可证清单（v1.0.0）

本项目自身代码为 MIT（见仓库 LICENSE）。以下为运行时直接依赖，均为宽松许可证，与 MIT 兼容：

| 依赖 | 许可证 | 用途 |
| --- | --- | --- |
| express / multer / helmet / compression / express-rate-limit | MIT | HTTP 服务与中间件 |
| mysql2 | MIT | MySQL 驱动 |
| jsonwebtoken / cookie | MIT | 会话 |
| dayjs | MIT | 日期 |
| seedrandom | MIT | 可复现随机 |
| qrcode | MIT | 二维码 |
| nanoid | MIT | 短 ID |
| mime-types | MIT | MIME 推断 |
| sanitize-filename | MIT | 文件名清洗 |
| csv-stringify | MIT | CSV 导出 |
| geolib | MIT | 地理位置计算 |
| eventsource-parser | MIT | SSE 解析 |
| minisearch | MIT | 本地全文检索 |
| pdfjs-dist | Apache-2.0 | PDF 文本抽取 |
| mammoth | BSD-2-Clause | DOCX 文本抽取 |
| archiver | MIT | ZIP 打包 |
| @aws-sdk/client-s3 / @aws-sdk/lib-storage | MIT / Apache-2.0 | 附件对象存储（RustFS/S3）读写、分片上传（v1.1.0） |
| web-push | MIT | 标准 Web Push / VAPID 推送（v1.1.0） |
| marked / DOMPurify / highlight.js | MIT / Apache-2.0 / BSD-3-Clause | Markdown、清洗、高亮 |
| KaTeX | MIT | 公式渲染 |
| ECharts | Apache-2.0 | 图表 |
| CodeMirror 6 | MIT | 在线代码编辑 |
| hls.js / flv.js | Apache-2.0 | HLS 直播 / FLV 回放 |
| three.js | MIT | 3D 知识星图（可选） |
| TensorFlow.js | Apache-2.0 | 浏览器真实小模型实验 |

注：完整版本与传递依赖见 `integration/server/package-lock.json` 与 `apps/ai-engine/package-lock.json`；前端 vendor 文件保留各自 LICENSE/头部注释。未引入 AGPL/GPL 代码。


## v1.1.0 系统工具说明

代码沙箱通过独立进程调用 util-linux 的 `unshare`、`setpriv`、`prlimit`（Debian/Ubuntu 基础镜像自带，GPL-2.0，不与本项目代码链接），仅作为运行时隔离工具使用；项目自身仍为 MIT。
