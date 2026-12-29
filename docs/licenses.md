# 许可证台账（逐个核对仓库内 LICENSE 文件）

> 核验时间：2026-12-24；合规清单逐项复核：2026-12-26（v0.1.4，证据见 `docs/v014-license-compliance.md`）。以下结论基于克隆下来的上游源码原始 LICENSE 文件与 README 附加条款，仅作工程记录，不构成法律意见；正式对外商用前建议法务复核。

## 可闭源商用（宽松许可）

| 项目 | 目录 | 上游 | Commit | LICENSE 协议 | 商用结论与附加义务 |
|---|---|---|---|---|---|
| PlayEdu | `apps/playedu` | gitee.com/playeduxyz/playedu | `1d4b22d`（2026-10-11） | Apache-2.0 | 可闭源商用。README「使用须知」额外要求：① 保留版权与开源说明文件；② 页面与代码中必须保留 “Designed By PlayEdu” 版权标识和官网链接；③ 每次修改需在代码中加备注记录改了什么 |
| SurveyKing 卷王 | `apps/surveyking` | gitee.com/surveyking/surveyking | `d7f3b00`（2026-08-26） | MIT | 可闭源商用，保留版权与许可声明即可 |
| kkFileView | `apps/kkfileview` | gitee.com/kekingcn/file-online-preview | `3b82689`（2026-10-08） | Apache-2.0 | 可闭源商用。注意：CAD 预览依赖 `aspose-cad` 测试版，商用需自行购买授权或关闭 CAD 预览；v0.1.4 起 compose 默认通过 `KK_PROHIBIT` 禁用全部 CAD 扩展名（`dwg/dxf/dwf/iges/igs/dwt/dng/ifc/dwfx/stl/cf2/plt`），bpmn 预览组件保留水印 |
| SRS | `apps/srs` | gitee.com/ossrs/srs | `846bc13`（2025-09-18） | MIT | 可闭源商用；部分第三方依赖按各自协议 |
| LiveKit | `apps/livekit` | github.com/livekit/livekit | `98929e9`（2026-12-23） | Apache-2.0 | 可闭源商用，保留 LICENSE 与 NOTICE |
| RAGFlow | `apps/ragflow` | gitee.com/infiniflow/ragflow | `149f743`（2026-12-23） | Apache-2.0 | 可闭源商用，保留版权与许可声明 |
| ruoyi-vue-pro（芋道） | `apps/ruoyi-vue-pro` | gitee.com/zhijiantianya/ruoyi-vue-pro | `a7aa39b`（2026-12-24） | MIT | 可闭源商用，保留版权与许可声明即可 |
| SciFlow（StudyFlow 学习引擎来源） | `apps/ai-engine` | 原 SciFlow 项目（MIT，`Copyright (c) 2026 SciFlow Contributors`） | `f6bb6c4`（2026-12-17） | MIT | 可闭源商用，保留 LICENSE 与版权声明；v0.0.15 已将 700+ 文件科研助手重写为轻量学习助手（v0.1.2 起仅 eventsource-parser 一个运行时依赖），`LICENSE` 与 `NOTICE` 随源码保留，其他 SciFlow 源码不再随仓库分发 |
| marked | `integration/web/vendor/marked.umd.js` | github.com/markedjs/marked v18.4.4 | 18.4.4 | MIT | 可闭源商用，保留 `integration/web/vendor/marked.LICENSE` 版权与许可声明；前端本地 vendor，无运行时 CDN |
| DOMPurify | `integration/web/vendor/purify.min.js` | github.com/cure53/DOMPurify v3.5.2 | 3.5.2 | Apache-2.0 OR MPL-2.0 | 可闭源商用，按 Apache-2.0 保留 `integration/web/vendor/DOMPurify.LICENSE` 与版权声明；与 marked 配合清洗 AI 回答 HTML |
| helmet | `integration/server`（npm 依赖） | github.com/helmetjs/helmet v8.3.1 | 8.3.1 | MIT | 可闭源商用，npm 锁文件保留依赖与许可证信息；统一 Express 安全响应头 |
| csv-stringify | `integration/server`（npm 依赖） | github.com/adaltas/node-csv v6.9.0 | 6.9.0 | MIT | 可闭源商用，npm 锁文件保留依赖与许可证信息；CSV 转义 / BOM / CRLF |
| cookie | `integration/server`（npm 依赖） | github.com/jshttp/cookie v0.7.2 | 0.7.2 | MIT | 可闭源商用；Cookie 解析与序列化 |
| content-disposition | `integration/server`（npm 依赖） | github.com/jshttp/content-disposition v0.5.4 | 0.5.4 | MIT | 可闭源商用；下载文件名 RFC 5987 编码 |
| jsonwebtoken | `integration/server`（npm 依赖） | github.com/auth0/node-jsonwebtoken v9.0.3 | 9.0.3 | MIT | 可闭源商用；标准 HS256 JWT 会话令牌 |
| dayjs | `integration/server` + `integration/web/vendor/dayjs.min.js` | github.com/iamkun/dayjs v1.11.23 | 1.11.23 | MIT | 可闭源商用，前端 vendor 保留 `integration/web/vendor/dayjs.LICENSE`；日期解析与北京时间格式化 |
| geolib | `integration/server`（npm 依赖） | github.com/manuelbieh/geolib v4.0.2 | 4.0.2 | MIT | 可闭源商用；定位签到 Haversine 距离计算 |
| seedrandom | `integration/server`（npm 依赖）+ `integration/web/vendor/seedrandom.min.js` | github.com/davidbau/seedrandom v3.0.5 | 3.0.5 | MIT | 可闭源商用，前端 vendor 保留 `integration/web/vendor/seedrandom.LICENSE`；测验 / 考试选项确定性乱序、3D 星尘 / 模型与工具箱确定性随机 |
| sanitize-filename | `integration/server`（npm 依赖） | github.com/parshap/node-sanitize-filename v1.6.5 | 1.6.5 | WTFPL OR ISC | 可闭源商用；上传文件名非法字符清洗 |
| compression | `integration/server`（npm 依赖） | github.com/expressjs/compression v1.8.2 | 1.8.2 | MIT | 可闭源商用；静态与 JSON 响应 gzip 压缩 |
| express-rate-limit | `integration/server`（npm 依赖） | github.com/express-rate-limit/express-rate-limit v8.7.6 | 8.7.6 | MIT | 可闭源商用；登录接口 IP 失败限流 |
| eventsource-parser | `integration/server` + `apps/ai-engine` + `integration/web/vendor/eventsource-parser/` | github.com/rexxars/eventsource-parser v4.1.3 | 4.1.3 | MIT | 可闭源商用，前端 vendor 保留 `integration/web/vendor/eventsource-parser/LICENSE`；标准 SSE 流解析 |
| express | `integration/server` + `apps/ai-engine`（npm 依赖） | github.com/expressjs/express v5.3.0 | 5.3.0 | MIT | 可闭源商用；路由、JSON 请求体解析与异步错误处理（v0.18.0 起 hub 与 AI 引擎均用 Express 5） |
| multer | `integration/server`（npm 依赖） | github.com/expressjs/multer v2.5.0 | 2.5.0 | MIT | 可闭源商用；multipart 附件 / 资料上传，v0.18.0 启用 `defParamCharset: utf8` |
| mime-types | `integration/server`（npm 依赖） | github.com/jshttp/mime-types v2.1.35 | 2.1.35 | MIT | 可闭源商用；媒体代理与公开资料下载 Content-Type 查找 |
| nanoid | `integration/server`（npm 依赖） | github.com/ai/nanoid v3.3.20 | 3.3.20 | MIT | 可闭源商用；班级码 / 签到码 customAlphabet 生成 |
| three | `integration/web/vendor/three.module.min.js` + `vendor/three-orbit-controls.js` | github.com/mrdoob/three.js r160（含 examples/jsm/controls/OrbitControls.js） | r160 | MIT | 可闭源商用，保留 `integration/web/vendor/three.LICENSE`；3D 星盘 / 3D 剧场渲染与官方 OrbitControls 交互 |
| escape-html | `integration/web/vendor/escape-html.esm.js` | github.com/component/escape-html v1.0.3 | 1.0.3 | MIT | 可闭源商用，保留 `integration/web/vendor/escape-html.LICENSE`；前端 HTML 转义统一实现 |
| hls.js | `integration/web/vendor/hls.min.js` | github.com/video-dev/hls.js | 随 vendor | Apache-2.0 | 可闭源商用，保留 `integration/web/vendor/hls.LICENSE`；课堂直播 HLS 播放 |
| @tensorflow/tfjs | `integration/web/vendor/tf.min.js` | github.com/tensorflow/tfjs | 4.22.0 | Apache-2.0 | 可闭源商用，保留 `integration/web/vendor/tfjs.LICENSE`；深度学习工具箱 MLP 训练场真实前向 / 反向 / 优化器（CSP 兼容补丁见 `docs/v019-frontend-ecosystem.md`） |
| echarts | `integration/web/vendor/echarts.min.js` | github.com/apache/echarts | 6.1.0 | Apache-2.0 | 可闭源商用，保留 `integration/web/vendor/echarts.LICENSE`；学员 / 教师学习分析页章节雷达、状态环形图、章节掌握率与学员进度对比图表 |
| highlight.js | `integration/web/vendor/highlight.min.js` | github.com/highlightjs/highlight.js | 11.13.0 | BSD-3-Clause | 可闭源商用，保留 `integration/web/vendor/highlight.LICENSE`；课程代码、AI 回答代码块与代码复盘高亮 |
| codemirror | `integration/web/vendor/codemirror.bundle.js` | github.com/codemirror/dev（含 @codemirror/lang-python / lang-javascript / lang-cpp / lezer 系列） | 6.x（esbuild IIFE 打包） | MIT | 可闭源商用，保留 `integration/web/vendor/codemirror.LICENSE`；学员编程题作答与教师参考答案代码编辑器 |
| katex | `integration/web/vendor/katex/`（katex.min.js / katex.min.css / 20 个 woff2 字体） | github.com/KaTeX/KaTeX | 0.19.4 | MIT | 可闭源商用，保留 `integration/web/vendor/katex/LICENSE`；课程与 AI 回答的数学公式排版 |
| three-addons（Three.js r160 examples/jsm 后处理） | `integration/web/vendor/three-addons/`（EffectComposer / RenderPass / UnrealBloomPass / OutputPass 等 10 个模块） | github.com/mrdoob/three.js r160 examples/jsm | r160 | MIT | 可闭源商用，保留 `integration/web/vendor/three.LICENSE` 与 `three-addons/LICENSE`；桌面端 3D Bloom 后处理（UnrealBloomPass 含保持透明画布 alpha 的本地补丁） |
| numpy（生产容器运行时） | 生产 `studyflow-integration` 容器 Alpine `py3-numpy` 包，不随仓库分发 | alpine pkgs / numpy.org | 2.5.5 | BSD-3-Clause | 仅作为课程代码在线运行的 Python 运行库安装在服务器容器内；不修改源码、不内嵌分发 |
| minisearch | `integration/server/node_modules/minisearch`（生产随镜像分发；`package-lock.json` 锁定） | github.com/lucaong/minisearch | 7.3.0 | MIT | 可闭源商用；AI 导师课程知识库全文检索（中文二元分词 + 英文标识符子词切分、BM25 打分）；上游 `LICENSE.txt` 随 node_modules 包保留 |

## v0.22.0 开源对标参考项目（仅克隆到仓库外 `_open-source-refs/`，未并入代码）

> 以下项目仅用于阅读源码/文档与吸收设计思路；StudyFlow 仓库不包含其源码，未复制受版权保护的代码片段。v0.22.0 新增的 `learner-memory.js`、`dl-attention.js`、自测 `optionFeedback` 均为原创建模/实现。

| 项目 | 上游 | 许可证 | 吸收方式 |
|---|---|---|---|
| DeepTutor | github.com/HKUDS/DeepTutor | Apache-2.0 | 参考 L1/L2/L3 可审计记忆与客观性护栏，自写确定性聚合模块 |
| Oppia | github.com/oppia/oppia | Apache-2.0 | 参考 exploration 误解分支反馈，落到内置课 `optionFeedback` |
| Transformer Explainer | github.com/poloclub/transformer-explainer | MIT | 参考五步 Q/K/V → Softmax → 输出交互，自写确定性小模型与 UI |
| CNN Explainer | github.com/poloclub/cnn-explainer | MIT | 仅参考，不引入 |
| TensorFlow Playground | github.com/tensorflow/playground | Apache-2.0 | 仅参考，不引入 |
| LLM Visualization | github.com/bbycroft/llm-viz | MIT | 仅参考，不引入 |
| TensorSpace | github.com/tensorspace-team/tensorspace | Apache-2.0 | 仅参考，不引入 |
| 3d-force-graph | github.com/vasturiano/3d-force-graph | MIT | 仅参考，保留自研星图 |
| pyKT | github.com/pykt-team/pykt-toolkit | MIT | 路线参考，不引入 |
| LearnHouse | github.com/learnhouse/learnhouse | AGPL-3.0 | 仅参考，不复制代码 |
| JupyterLite | github.com/jupyterlite/jupyterlite | BSD-3-Clause | 路线参考，不引入 |
| ClassQuiz | github.com/mawoka-myblock/ClassQuiz | MPL-2.0 | 仅参考，不引入 |
| BigBlueButton | github.com/bigbluebutton/bigbluebutton | LGPL（官网） | 仅参考，不替换 LiveKit/SRS |

## v0.23.0 新增原创模块（未引入第三方代码）

- 前端：`notebook-lab.js`、`classroom-extras.js`，以及扩展的 `dl-attention.js` / `dl-viz.js` / `dl-scenes.js` / `dl-toolbox.js` / `tutor-3d.js`。
- 服务端：`knowledge-tracing.js`（BKT-Lite 原创实现）、`mastery-path.js`、`course-blocks.js`。
- 设计启发来自 DeepTutor（Apache-2.0）、Oppia（Apache-2.0）、Transformer Explainer（MIT）、CNN Explainer（MIT）、TensorFlow Playground（Apache-2.0）、llm-viz（MIT）、3d-force-graph（MIT）、pyKT（MIT）、LearnHouse（AGPL-3.0，仅参考不复制）、JupyterLite（BSD-3-Clause）、ClassQuiz（MPL-2.0）、BigBlueButton（LGPL，仅参考）与 TensorSpace（Apache-2.0）；所有代码均为原创实现，未复制第三方源码。

## 已排除（GPL / AGPL / 需商业授权，未克隆）

| 项目 | 原因 |
|---|---|
| Moodle | GPL-3.0，强传染，闭源分发改造版需开源 |
| Canvas LMS | AGPL-3.0，网络服务也触发开源义务 |
| Open edX | AGPL-3.0，且多服务运维重 |
| Frappe LMS | AGPL-3.0 |
| ClassroomIO | AGPL-3.0 |
| DWSurvey | 新版仓库标注 AGPL-3.0 |
| SmartKBS | AGPL-3.0 |
| 学之思 xzs | AGPL-3.0，且 README 写明「仅个人学习，商用需购买授权」 |
| EduSoho | 自定义《EduSoho 授权协议 V1.0》，商用须取得授权 |

## 合规检查清单（交付前逐项过）

- [x] `apps/playedu` 未删除 / 未篡改任何版权标识、官网链接与 LICENSE
- [x] 对 `apps/playedu` 的每处改动都在代码中写了修改备注（可在文件头加 `// MODIFIED: 原因`）
- [x] `apps/livekit` 的 `NOTICE` 文件保留
- [x] kkFileView 未启用 CAD 预览（或已自购 aspose-cad 授权）
- [x] 所有上游仓库的 LICENSE 文件随源码一起保留
- [x] 对外产品未移除 SurveyKing / PlayEdu 的版权与许可声明
- [x] `apps/ai-engine/LICENSE` 与 `NOTICE` 随源码保留；重构实现保留 SciFlow 原版权与来源说明
- [x] `integration/web/vendor/` 下 `marked.LICENSE`、`DOMPurify.LICENSE`、`dayjs.LICENSE`、`eventsource-parser/LICENSE`、`three.LICENSE`、`seedrandom.LICENSE`、`escape-html.LICENSE`、`hls.LICENSE`、`tfjs.LICENSE`、`echarts.LICENSE`、`highlight.LICENSE`、`codemirror.LICENSE`、`katex/LICENSE`、`three-addons/LICENSE` 随前端保留；`integration/server/package-lock.json` 与 `apps/ai-engine/package-lock.json` 随仓库保留；`integration/server/node_modules/minisearch/LICENSE.txt`（MIT）随生产镜像保留