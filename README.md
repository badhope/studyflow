# 学习不通 · AI 学习工作台

一个把课程、课堂、作业考试与 AI 学情助手收进同一入口的教学平台：以全可商用开源组合为底（PlayEdu 课程骨架 + SurveyKing 考试引擎 + 若干能力组件），加上自研教学薄层 `integration/`，再配上轻量的 StudyFlow 学习引擎，做成懂平台实时数据的「学习不通 AI 助手」。

## 目录结构

```
studyflow/
├── apps/                 # 8 个上游项目 + 自研 StudyFlow 引擎（单一 Git 仓库，保留各自 LICENSE）
│   ├── README.md             # 合并台账：上游地址、合并前 commit、协议
│   ├── playedu/              # 课程 / 视频 / 学员 / 学习进度        Apache-2.0
│   ├── surveyking/           # 题库 / 考试 / 问卷 / 投票 / 刷题      MIT
│   ├── kkfileview/           # 文档在线预览                         Apache-2.0
│   ├── srs/                  # 直播推流 / HLS / WebRTC              MIT
│   ├── livekit/              # 实时音视频 SFU                       Apache-2.0
│   ├── ragflow/              # AI 知识库 / RAG                      Apache-2.0
│   ├── ruoyi-vue-pro/        # 后台脚手架 / 多租户 / 代码生成       MIT
│   └── ai-engine/            # StudyFlow 学习引擎（轻量 Node + Express 5，无构建，直接依赖 express + eventsource-parser；基于 SciFlow MIT 重构，保留 LICENSE / NOTICE） MIT
├── deploy/                   # 统一组合部署
│   ├── docker-compose.yml    # core / live / gateway 三组 profile（含 ai-engine）
│   ├── .env.example
│   ├── livekit.yaml
│   ├── maven-settings.xml    # 阿里云 Maven 镜像
│   └── nginx/                # 统一网关 + 服务导航页
├── docs/
│   ├── MASTER-PLAN.md        # 总计划书（历史项均已勾完；最新收尾见 V170-CLOSURE-PLAN.md / v170-closure-acceptance.md / V170-BENCHMARK-MATRIX.md，上一轮全站审计修复见 V163-AUDIT-PLAN.md / v163-audit-acceptance.md，上一轮线上缺陷热修见 V162-HOTFIX-PLAN.md / v162-hotfix-acceptance.md，上一轮复检修复见 V161-REVIEW-FIX-PLAN.md / v161-review-fix-acceptance.md，收尾清零见 V16-CLOSURE-PLAN.md / v160-closure-acceptance.md，上一轮全量缺陷扫描/依赖替换见 V15-BUG-SCAN-PLAN.md / v150-bug-scan-acceptance.md（上一轮代码体检/按需加载见 V14-CODE-AUDIT-PLAN.md / v140-code-audit-acceptance.md；生产加固见 V13-PRODUCTION-HARDENING-PLAN.md））
│   ├── architecture.md       # 架构、能力映射、端口、集成路线、数据模型
│   ├── licenses.md           # 许可证台账 + 合规检查清单
│   ├── runbook.md            # 启动、验证、AI 模型配置、可选组件、FAQ
│   ├── local-verification.md # v0.0.2 本地直跑验收报告
│   ├── integration-acceptance.md # v0.0.3 自研薄层验收记录
│   ├── classroom-interaction-acceptance.md # v0.0.4 扫码签到 / 随堂测验 / 学情预警验收记录
│   ├── assignment-poll-discussion-acceptance.md # v0.0.5 作业 / 课堂投票 / 主题讨论验收记录
│   ├── surveyking-exam-acceptance.md # v0.0.6 SurveyKing 考试引擎打通验收记录
│   ├── exam-subjective-integrity-acceptance.md # v0.0.7 简答题人工阅卷 / 切屏监测 / CSV 导出 / 四维学情验收记录
│   ├── classroom-interaction-ii-acceptance.md # v0.0.8 抢答 / 匿名投票 / 讨论点赞·置顶·精华 / 投屏只读端验收记录
│   ├── classroom-organization-acceptance.md # v0.0.9 手势签到 / 定位签到 / 随机分组验收记录
│   ├── quiz-bank-and-retake-acceptance.md # v0.0.10 随堂测验 2.0 验收记录
│   ├── homework-attachments-acceptance.md # v0.0.11 作业附件验收记录
│   ├── readability-and-interaction-acceptance.md # v0.0.12 舒展阅读 / 班级三栏工作区 / 交互减负验收记录
│   ├── ai-assistant-acceptance.md # v0.0.13 AI 助手 / 正式更名 / 学情上下文验收记录
│   ├── teacher-efficiency-acceptance.md # v0.0.14 教师效率与学情闭环验收记录
│   ├── ai-engine-refactor-acceptance.md # v0.0.15 StudyFlow 引擎重构 / 开源发布验收记录
│   ├── teacher-ai-actions-acceptance.md # v0.0.16 AI 教师动作提案（二次确认后执行）验收记录
│   ├── free-model-pool-acceptance.md # v0.0.17 免费模型池与自动轮换验收记录
│   ├── exam-retake-shuffle-acceptance.md # v0.0.18 正式考试多次作答取最高与选项乱序验收记录
│   ├── exam-bank-draw-acceptance.md # v0.0.19 正式考试从班级题库随机抽题验收记录
│   ├── quiz-analysis-wrong-book-acceptance.md # v0.0.20 随堂测验逐题分析与学员错题本验收记录
│   ├── wrong-book-mastery-kp-acceptance.md # v0.0.21 错题本知识点归类与已掌握标记验收记录
│   ├── wrong-practice-export-acceptance.md # v0.0.22 错题重练组卷与导出验收记录
│   ├── wrongbook-closure-weak-kp-acceptance.md # v0.0.23 错题移除 / 重练分页删除 / 薄弱知识点趋势验收记录
│   ├── v24-exam-types-ai-production-acceptance.md # v0.0.24 新题型 / 教师 AI 动作扩展 / 生产化配置验收记录
│   ├── v25-audit-hardening.md # v0.0.25 跨模块审计与可靠性收口验收记录
│   ├── v26-quiz-fill-calc-acceptance.md # v0.0.26 随堂测验填空/计算与 AI 自定义出题扩展验收记录
│   ├── v27-comment-template-conditions-acceptance.md # v0.0.27 条件分段评语模板验收记录
│   ├── v28-code-sandbox-acceptance.md # v0.0.28 编程题代码沙箱自动评测验收记录
│   ├── v29-ai-code-question-acceptance.md # v0.0.29 AI 自定义出题扩展到编程题验收记录
│   ├── v30-exam-draw-filters-acceptance.md # v0.0.30 正式考试抽题按知识点 / 难度筛选验收记录
│   ├── v010-audit-polish.md # v0.1.0 全面检查、去重合并与体验优化验收记录
│   ├── v011-ecosystem-replace.md # v0.1.1 外部生态替换（marked + DOMPurify / helmet / csv-stringify / cookie / content-disposition）与全站复查验收记录
│   ├── v012-deep-ecosystem.md # v0.1.2 深度生态替换（JWT / dayjs / geolib / seedrandom / eventsource-parser / sanitize-filename / compression / rate-limit）验收记录
│   ├── v013-fresh-schema.md # v0.1.3 全新 schema 重建、旧兼容彻底删除与全站补丁验收记录
│   ├── v014-license-compliance.md # v0.1.4 许可证合规清单收口、PlayEdu 备注补齐与 kkFileView CAD 默认禁用
│   ├── v020-production-deploy.md # v0.2.0 Docker 核心栈生产部署、香港 TLS 中转与真实域名 HTTPS 上线验收
│   ├── v030-teacher-home-redesign.md # v0.3.0 教师首页重新设计（课程中心 + 教学通式导航）与真实交互验收
│   ├── v040-android-live-resources-acceptance.md # v0.4.0 安卓 APK / 直播课堂 / 资料预览 / 课程通知 / 开放资源 / PlayEdu 示范数据验收
│   ├── v050-chat-pwa-resources.md # v0.5.0 班级群聊 / 未读提醒 / 资源中心筛选 / PWA Service Worker 验收
│   ├── v060-builtin-courses.md # v0.6.0 内置课程中心（3 门 10 节原创课 + 自测 + 进度 + AI 联动）验收
│   ├── v070-deep-learning-graph-analysis.md # v0.7.0 深度学习核心课 + 知识图谱 + 用户分析 + 云端进度同步验收
│   ├── v080-3d-star-map-observatory.md # v0.8.0 真实 WebGL 3D 知识星图 + 夜间天文台视觉 + 3D 学习分析验收
│   ├── v090-dl-visual-labs.md # v0.9.0 深度学习 7 个交互可视化实验室验收
│   ├── v010-default-light-mobile.md # v0.10.0 默认亮色晨光天文台 + 移动端导航与适配验收
│   ├── v011-ai-learning-tutor.md # v0.11.0 教师配置 AI 学习导师 + 知识图谱分步带学验收
│   ├── v012-3d-knowledge-constellation.md # v0.12.0 AI 学习导师 3D 知识星盘 + 深青观测窗 + 触摸交互验收
│   ├── v013-3d-archetypes-scenes.md # v0.13.0 15 种分章节 3D 星盘造型 + 7 节 3D 动态剧场验收
│   ├── v014-unified-3d-star-map.md # v0.14.0 课程 / 学习分析 / 教师分析统一 3D 星盘 + 离屏渲染优化验收
│   ├── v015-deep-learning-toolbox.md # v0.15.0 深度学习 7 节课程加深 + 工具箱（MLP 训练场 / 形状参数 / 显存 / 10 工具速查）验收
│   ├── v016-polish.md      # v0.16.0 细节打磨、体验优化与 bug 修复验收（登录首屏 / 封面 / 空态 / 可读性与触控）
│   ├── v017-navigation.md  # v0.17.0 多级导航与可跳转入口验收（分段导航 / 深链 / 学情抽屉 / 首页转化）
│   ├── v018-ecosystem-audit.md # v0.18.0 全仓开源生态深挖与替换（Express 5 / OrbitControls / seedrandom / escape-html / 旧星图清理）
│   ├── v019-frontend-ecosystem.md # v0.19.0 前端能力生态升级（TensorFlow.js / CodeMirror 6 / highlight.js / ECharts）
│   ├── v020-study-deepening.md # v0.20.0 深度学习课程深造（KaTeX 公式 / 代码在线运行 / 3D Bloom）
│   ├── v021-course-rag.md # v0.21.0 AI 导师课程知识库检索（MiniSearch RAG）与原文引用
│   ├── v022-open-source-learning-plan.md # v0.22.0 开源对标学习与整改计划
│   ├── v022-open-source-benchmark.md # v0.22.0 13 个参考项目逐个拆解报告
│   ├── v022-open-source-learning.md # v0.22.0 导师长期记忆 / 自测误解反馈 / 注意力五步交互验收
│   ├── v023-superset-plan.md # v0.23.0 全量吸收计划：只能比开源参考多，不能比他们少
│   ├── v023-superset-acceptance.md # v0.23.0 全量吸收验收（Transformer 全链路 / CNN 钻取 / BKT 知识追踪 / Notebook / 课程块 / 课堂白板举手竞赛）
│   ├── v024-superset-plan.md # v0.24.0 第二轮全量吸收计划：把边界项逐条做掉
│   ├── v024-superset-acceptance.md # v0.24.0 全量吸收验收（注意力矩阵/多层/自回归 / TinyCNN / MLP 层数噪声 / Logistic-KT 评估 / Notebook .ipynb / quiz 块 / 竞赛多选 / 分组讨论室 / 星图拖拽）
│   ├── v025-2d-first-plan.md # v0.25.0「去伪 3D，2D 优先」改版计划
│   ├── v025-2d-first-acceptance.md # v0.25.0 验收（课程中心 2D 主视觉 / 7 节课去 3D 剧场 / 星图 2D 列表切换 / 手机默认 2D）
│   └── screenshots/          # 验收截图（网关 / 管理后台 / PC / H5 / SurveyKing / 工作台 / AI 助手）
├── integration/              # 自研教学薄层（v0.25.0「去伪 3D，2D 优先」：课程中心改 2D SVG 学习路径主视觉、7 节深度学习课删除 3D 剧场仅留 2D 交互实验室、删除 hero-orb.js / dl-scenes.js 与旧 3D 预缓存、知识星图保留 3D 但默认不旋转并新增 2D 列表切换（手机默认 2D）、AI 导师图谱新增 2D/3D 切换；v0.24.0 全量吸收第二轮：Transformer 全句注意力矩阵 / 1–3 层堆叠 / 自回归采样与 3D 步骤跳转、TinyCNN 双卷积→池化→展平→全连接→Softmax 完整前向、MLP 1–3 隐藏层与数据噪声、Logistic-KT 联合模型与 70/30 时间切分 AUC 评估、Notebook Markdown 单元与 .ipynb 导入导出、课程块 quiz 小测与严格课程校验、竞赛单选/多选/判断与结束回看、课堂分组讨论室（话题/倒计时/组内消息/教师监控）、知识星图 3D 拖动节点；v0.23.0 全量吸收：Transformer 全链路 / CNN 钻取 / MLP 特征与测试集 / BKT 知识追踪与掌握路径 / 多单元格 Notebook / 教师课程块编辑器与版本历史 / 课堂白板举手竞赛 / 星图力导向与搜索；v0.18.0 全仓生态替换：Express 5 + 删除 asyncH / multer UTF-8 文件名 / mime-types / nanoid / OrbitControls / seedrandom / escape-html / 删除旧 star-map.js 仅留 hero-orb.js；v0.17.0 多级导航与可跳转入口：班级页一级分栏下新增吸顶二级分区导航与 ?tab=&sec= 深链，旧 focus 深链兼容改写；班级概览 / 课程封面 / 测验考试作业标题 / 学员姓名（学情抽屉）/ 首页统计卡与班级卡 / 教师课程卡 / 分析页页内跳转条与统计卡全部可点直达；v0.16.0 细节打磨：手机登录首屏直出表单、深链登录回跳、课程封面标题完整显示、静态空态图标替代 ◌、32 处小字 / 触控目标放大、课程资料中文文件选择器 + 10MB 前端校验、资料元信息与手机 meta 去掉悬空分隔点、主题切换保滚动、工具箱状态闭包；v0.15.0 深度学习 7 节课程加深到 37 小节 / 16 段代码 / 13 条工具提示，新增「深度学习工具箱」：MLP 二分类训练场、层形状与参数量计算器、训练显存估算器、10 件常用工具速查；v0.14.0 课程知识星图 / 我的学习分析 / 教师班级分析统一新版 3D 星盘 + IntersectionObserver 离屏暂停 + 标签 DOM 缓存；v0.13.0 分章节 3D 知识星盘 15 种节点造型 + 深度学习 7 节 3D 动态剧场（MLP 前向传播 / 反向传播 / 优化器山谷 / CNN 卷积扫描 / 注意力光束 / 训练循环 / 混淆矩阵阈值），保留 2D 交互实验室；v0.12.0 AI 学习导师 3D 知识星盘：Three.js 切面晶体节点 + 先修光脉 + 深青观测窗 + 拖动/缩放/点选/自动旋转 + WebGL 降级 SVG；v0.11.0 教师配置 AI 学习导师 + 知识图谱掌握快照分步带学；v0.10.0 默认亮色晨光天文台主题 + 夜间切换 + 手机底部导航；v0.9.0 深度学习 7 节各配交互可视化实验室：MLP/损失与反向传播/优化器/CNN 卷积/注意力/训练循环/混淆矩阵；v0.8.0 真实 WebGL/Three.js 3D 知识星图、神经网络主视觉、深墨绿夜间天文台课程中心 / 学习分析 / 阅读器，附 AI 生成星云贴图与 WebGL 回退；本地 vendor three.module.min.js；v0.7.0 深度学习核心课 7 节/15 知识点 + 交互式知识图谱 + 学员/教师学习分析 + 内置课进度云端同步；v0.6.0 内置课程中心 3 门 10 节 + 自测 + 本地进度 + AI 预填；v0.5.0 班级群聊 + 未读提醒 + 资源中心筛选 + PWA 离线壳；v0.4.0 课程资料在线预览 / 课程通知已读 / 直播课堂 / 开放资源中心 / 安卓 APK 下载 + PWA；v0.3.0 教师首页课程中心改版 + 工具深链 + AI 预填；v0.2.0 生产部署 + 中转源站网关；v0.1.4 许可证合规收口 + CAD 默认禁用；v0.1.3 全新 schema 重建 + 旧兼容彻底删除 + 全站补丁；v0.1.2 深度生态替换（JWT / dayjs / geolib / seedrandom / eventsource-parser / sanitize-filename / compression / rate-limit）；v0.1.1 外部生态替换（marked + DOMPurify / helmet / csv-stringify / cookie / content-disposition）；v0.1.0 全面检查与体验优化（CSV 导出合并 / 安全响应头 / 常量去重 / 字号与触控 / 助手欢迎区减负）；v0.0.30 题库难度标注 + 正式考试抽题按知识点 / 难度筛选；v0.0.29 AI 自定义出题扩展到编程题，生成正式考试草稿；v0.0.28 编程题代码沙箱自动评测（Python / JS / C / C++ + 测试用例）；v0.0.27 教师 AI 评语模板支持条件分段；v0.0.26 随堂测验扩展到填空 / 计算，AI 自定义出题同步支持；含 v0.0.25 审计收口、v0.0.24 正式考试新题型与 v0.0.23 错题闭环）：统一登录 / 班级 / 任务点 / 签到 / 随机分组 / 随堂测验 2.0（含逐题正确率分析）/ 作业（含附件、批量评分、成绩汇总 CSV）/ 投票（含匿名）/ 讨论 / 抢答 / 正式考试（SurveyKing + 编程题代码沙箱自动评测 + 简答 / 人工阅卷编程题 + 题库选题与随机抽题 + 多次作答取最高 + 选项按次乱序 + 跨考试成绩汇总 CSV）/ 切屏监测 / 学情预警与站内提醒 / 学员错题本（知识点归类 + 已掌握标记 + 重练组卷 / 在线判分 / CSV 导出 + 手动移除 + 薄弱知识点趋势）/ 课堂投屏 / 学习不通 AI 助手（会话 + 学情上下文 + SSE 代理 + 提醒 / 批量评分（含条件分段评语模板）/ 题库或自定义出题（含编程题正式考试草稿）动作提案，教师确认后执行）
│   ├── server/               # Node 22 + Express + MySQL 服务（端口 9705，含 Dockerfile）
│   └── web/                  # 无构建单页前端「学习不通 · AI 学习工作台」
├── scripts/
│   ├── run-surveyking-local.sh  # 无 Docker 时本地构建并启动 SurveyKing（已验证可用）
│   ├── seed-demo.py             # 幂等写入演示数据（部门/分类/图片/视频/学员/课程）
│   └── local/s3-adapter.js      # 本地演示用 S3 适配层（补 s3rver 缺失的 ACL / aws-chunked / ListParts / Abort）
└── Makefile
```

## 三步启动

```bash
cd deploy && cp .env.example .env
docker compose --profile core up -d --build     # 核心：mysql + s3 + playedu + ai-engine + integration + surveyking + kkfileview
docker compose --profile core --profile live --profile gateway up -d   # 追加直播与统一网关
```

AI 助手默认以**本地演示模式**（`AI_MOCK=1`）启动，无需模型 Key 即可跑通全链路；在 `deploy/.env` 设置 `AI_MOCK=0` 以及 `AI_BASE_URL` / `AI_API_KEY` / `AI_MODEL` 后自动切换单模型真实模型（推荐国内 OpenAI 兼容接口，默认豆包火山方舟）。v0.0.17 起还可以设置 `AI_FREE_POOL=1` + `AI_BASE_URL` + `AI_API_KEY`，从支持 New API 公开定价接口的中转站自动读取免费模型池：某个模型额度用完、限流、超时或不可用时自动换下一个，无需固定 `AI_MODEL`。本机无 Docker 时，按 `docs/runbook.md` 第 8 节直跑 `integration` 与 `apps/ai-engine`（引擎无构建，`npm install --omit=dev` 后 `node src/server.js` 即可启动，秒级就绪）。

| 入口 | 地址 | 默认账号 |
|---|---|---|
| 服务导航（网关） | http://localhost:8088 | — |
| 学习不通 · AI 学习工作台（自研薄层） | http://portal.study.localhost:8088 | 学员 `zhangsan@example.com` / `student123`（王五 `wangwu@example.com` 有完整待办）；教师 `admin@playedu.xyz` / `playedu` |
| 学习不通 AI 助手 | http://portal.study.localhost:8088/#/assistant | 师生登录后从顶栏「AI 助手」或首页入口进入，按账号权限读取学情 |
| PlayEdu 管理后台 | http://localhost:9900 | `admin@playedu.xyz` / `playedu` |
| PlayEdu 学员 PC / H5 | http://localhost:9800 / 9801 | 后台创建学员（演示账号见 runbook 第 6 节） |
| SurveyKing 卷王 | http://localhost:1991 | `admin` / `123456` |
| kkFileView | http://localhost:8012 | — |
| SRS（直播） | 香港入口 `rtmp://<入口IP>:1935/live`；播放 `https://srs.<域名>` | 配置见 `deploy/srs.conf` |
| 安卓客户端 APK | http://portal.study.localhost:8088/download/studyflow-android.apk | 构建脚本 `android/build.sh` |
| LiveKit | 7880 / 7881 / 7882udp | — |
| S3 对象存储（RustFS） | 9000（API）/ 9001（控制台） | `.env` 的 `S3_ACCESS_KEY` / `S3_SECRET_KEY` |

## 当前状态（已完成）

> 后续全部待办、验收标准与自主推进队列统一见 [`docs/MASTER-PLAN.md`](docs/MASTER-PLAN.md)；旧计划已全部勾完，新想法只追加到总计划书，不再散落。
>
> **诚实状态（2026-12-30）**：v1.1.0 只完成了自定的 7 项功能计划，不等于产品完整。独立对照学习通 / 雨课堂 / 中国大学MOOC / 头歌 / Canvas / Moodle 与生产实测后，真实差距（无注册找回、安卓端陈旧、主站不能建课、自测与知识追踪断路、无定时备份、无 CI、直播单向、缺少成绩册/互评等）已写入 [`docs/v111-gap-audit.md`](docs/v111-gap-audit.md) 与 `docs/MASTER-PLAN.md` 第 9 节，后续按 P0/P1/P2 补齐并经过真实课堂数据验收前，不再使用“全部完整完成”。

- [x] **v1.1.0 自定计划最后 7 项清零：A5 层配置器 / D3 沙箱强隔离 / D4 测验题序 / E4 签到防代签 / F1 附件对象存储 / G2 Web Push / H4 两门新课程**（2026-12-30，见 `docs/v110-master-plan-acceptance.md`；注意：仅自定清单，独立差距审计见 `docs/v111-gap-audit.md`，产品仍未完整）：
  - [x] A5：`arch-estimator.js` + 工具箱工具 04，图像 / 序列 / 向量输入、卷积 / 全连接 / 注意力增删排序、逐层形状 / 参数量 / FLOPs / 激活 / 优化器状态 / 8–80GB 适配与爆显存建议
  - [x] D3：生产容器 `seccomp=unconfined` + `unshare`（user/pid/net/ipc/uts）+ `setpriv` + `prlimit`，总时长 30s、C/C++ 编译缓存；生产自检 18/18；`scripts/sandbox-security-check.js`
  - [x] D4：随堂测验按「测验 + 学员 + 次数」确定性乱序（教师开关默认关、刷新稳定、按原下标判分）
  - [x] E4：手势 25s 短时挑战原子消费 + 定位超范围异常提示与教师统计 + 随机手势点序
  - [x] F1：作业附件写 RustFS/S3（小文件 PutObject / >5MB 分片）、签名预览 / 鉴权下载 / 安全头、班级 500MB 配额、上传频控、扫描与迁移脚本
  - [x] G2：`web-push` VAPID + 订阅 / 偏好 / 测试 API、免打扰时段、推送去重、定时器（复习 / 作业 / 考试）与 SW `push/notificationclick`；通知中心已读 / 未读 + 红点
  - [x] H4：《机器学习基础》《数据科学实战》各 7 节 + 5 个 2D 实验室（线性回归 / 逻辑回归 / K-Means / 描述统计 / A/B 检验），全部自测带误解反馈与提示
  - [x] 验收：integration 单测 42/42、AI 12/12；生产沙箱自检 18/18；生产 Playwright 43/43（桌面 + 手机 390 零报错无 5xx 无溢出）；15 张 `docs/screenshots/v110/` WebP；三端 main + tag `v1.1.0`

- [x] 7 个上游项目已**合并为单一 Git 仓库**（移除各自 `.git`，根仓库 `git init` 并打 tag `v0.0.1`，合并台账见 `apps/README.md`）
- [x] 7 个上游仓库克隆到 `apps/`，记录 commit 与目录体积
- [x] 逐个核对 LICENSE 文件，产出 `docs/licenses.md`（含 PlayEdu 版权标识等附加义务）
- [x] 统一 `deploy/docker-compose.yml`、`.env.example`、LiveKit 配置、Nginx 网关与导航页
- [x] `docs/architecture.md` 能力映射、端口规划、5 阶段集成路线、自研薄层 DDL 草案
- [x] `docs/runbook.md` 启动/验证/FAQ
- [x] 本地验证：SurveyKing v1.13.0 用 H2 成功启动（HTTP 200，5.06s）
- [x] **v0.0.2 无 Docker 本地直跑跑通核心链路**（2026-12-24，见 `docs/local-verification.md`）：
  - [x] PlayEdu 后端 + 管理后台 / PC / H5 构建并启动，8 个演示资源、3 名学员、2 门课程走真实 API 写入
  - [x] 修复 SurveyKing H2 1.4 → 2.x 初始化（登录恢复正常）、pnpm 11 allowBuilds、PC 端本地 vite 构建
  - [x] compose 补 S3 对象存储（RustFS）+ 本地 s3rver 适配层，打通图片 / 视频上传与分片合并
  - [x] 学员端视频播放完成并回传进度，课程进度 100%，管理端统计与 H5 同步生效
  - [x] 8088 统一网关接入 PlayEdu 三端与 SurveyKing，截图入库 `docs/screenshots/`
- [x] **v0.0.3 自研薄层 `integration/` 落地并验收**（2026-12-24，见 `docs/integration-acceptance.md`）：
  - [x] 统一登录入口：复用 PlayEdu 学员/管理员账号，自动分流学员工作台与教师工作台
  - [x] 班级与学期：建班、班级码、加/移学员、绑定/移除 PlayEdu 课程
  - [x] 任务点：视频课时看完 / 整门课完成，实时读取 PlayEdu 学习记录判定完成
  - [x] 课堂互动：4 位数字签到码 + 倒计时 + 出勤名单自动刷新 + 随机选人
  - [x] 统一学情事件表 `learn_event` 与双端动态流、媒体代理、移动端适配
  - [x] 接入 compose（core 服务 `integration`）与网关 `portal.study.localhost`、导航页
  - [x] `scripts/seed-demo.py` 幂等演示数据脚本；截图入库 `docs/screenshots/hub-*.png`
- [x] **v0.0.4 课堂互动增强：二维码签到、随堂测验、学情预警与综合成绩**（2026-12-24，见 `docs/classroom-interaction-acceptance.md`）：
  - [x] 二维码签到：服务端生成签到二维码（`qrcode`），学员扫码直达工作台并自动签到，未登录学员登录后自动签到
  - [x] 随堂测验：教师出题（单选、自动判分、默认 60 分及格）、学员整页作答并即时查看答案解析、测验「结束 / 重新开放 / 删除」保护
  - [x] 测验任务点：发布测验自动生成「测验及格：标题」任务点，达到及格线自动完成
  - [x] 学情预警与综合成绩：任务点 40% + 签到 30% + 进度 30%，重点关注 / 需要关注 / 正常三级预警与原因说明；教师首页新增平均综合分与预警人次
  - [x] 回归验证：PlayEdu 视频播放 → 任务点变 ✓、扫码签到自动完成、测验 100 / 50 分两种结果、移动端 390 宽无溢出；截图入库 `docs/screenshots/hub-v4-*.png`
- [x] **v0.0.5 作业、课堂投票、主题讨论**（2026-12-24，见 `docs/assignment-poll-discussion-acceptance.md`）：
  - [x] 作业：教师发布（标题 / 要求 / 关联课程 / 及格线 / 可选截止时间）→ 自动生成「作业及格」任务点；学员文字作答、批改前可反复重交；教师弹窗逐份批改打分 + 评语，可改分，任务点随及格状态实时联动；结束 / 重开 / 有提交禁删
  - [x] 课堂投票：教师发起 2–6 选项单选投票，学员一人一票，实时展示票数 / 占比与「我的选择」；结束 / 重开 / 有票禁删
  - [x] 主题讨论：师生均可发帖、回复；教师可删除整帖（级联删回复）；班级页与弹窗内均显示身份标签与回复数
  - [x] 顺手修复移动端顶栏被压成竖排的问题；回归验证：105 项 API 断言 + Playwright 端到端全通过，移动端 390 宽无溢出；截图入库 `docs/screenshots/hub-v5-*.png`
- [x] **v0.0.6 打通 SurveyKing 考试引擎**（2026-12-24，见 `docs/surveyking-exam-acceptance.md`）：
  - [x] 教师考试闭环：班级页建卷（单选 / 多选 / 判断，分值 + 解析）→ 调 SurveyKing 建卷 → 草稿 / 发布 / 结束 / 重新发布 → 成绩统计与标准答案 → 重置重考 → 有提交禁删；支持自动 / 手动补绑「考试及格」任务点
  - [x] 学员整页考试：工作台「正式考试待完成」横幅 → 考前须知 → 倒计时作答（服务端计时每 12 秒校准、≤60 秒脉冲、归零自动交卷）→ 调 SurveyKing `saveAnswer` 真实判分 → 即时成绩单与逐题复盘（正确答案 / 你的选择 / 解析）
  - [x] 防泄题与任务点联动：学员接口隐藏 `projectId`、未交卷不下发答案与解析；成绩 ≥ 及格线自动完成 `integration_exam` 任务点；`/api/student/overview` 增加待考考试统计
  - [x] 回归验证：116 项 API 断言 + Playwright 桌面 / 移动端 E2E 全通过，移动端 390 宽无溢出、交卷栏遮挡修复；界面修复内联 favicon 404；截图入库 `docs/screenshots/hub-v6-*.png`
- [x] **v0.0.7 考试增强：简答题人工阅卷、切屏监测、成绩导出与四维学情**（2026-12-24，见 `docs/exam-subjective-integrity-acceptance.md`）：
  - [x] 建卷新增简答题（题干 / 分值 / 参考答案 / 解析）；全简答考试完全本地托管不建 SurveyKing 项目，混合卷仅客观题交 SurveyKing 判分，简答题待教师人工阅卷
  - [x] 教师阅卷：逐题打分 / 改分、重算总分与及格状态、联动「考试及格」任务点与 `exam_grade` 事件；学员待批改成绩单不泄露参考答案与解析，批改后展示得分、参考答案与解析
  - [x] 切屏监测：作答页监听页面隐藏 / 窗口失焦并上报计数，显示「已切屏 N 次」徽标与提示；教师端成绩 / 阅卷 / CSV 均展示切屏次数（仅记录不强制交卷）
  - [x] 成绩导出：教师端单场考试 CSV（UTF-8 BOM，含未交卷 / 待批改 / 已批改、客观 + 主观细分、切屏次数、逐题得分）
  - [x] 学情升级：有正式考试的班级综合成绩改为任务点 30% + 签到 20% + 进度 20% + 考试 30%，考试平均分按已批改考试折算百分制统计并纳入预警规则（无考试班级保留 40/30/30）
  - [x] 顺手修复管理员登录误触 PlayEdu 前台失败限速、长弹窗无法滚动、移动端教师班级页横向溢出；回归验证 93 项 API 断言 + Playwright 桌面 / 移动端全链路通过，截图入库 `docs/screenshots/hub-v7-*.png`
- [x] **v0.0.8 课堂互动增强 II：抢答、匿名投票、讨论点赞 / 置顶 / 精华、课堂投屏只读端**（2026-12-24，见 `docs/classroom-interaction-ii-acceptance.md`）：
  - [x] 课堂抢答：教师发起题目（同一班级同时只保留一场进行中），学员点击「抢答！」按提交顺序获得名次；服务端事务行锁原子编号，重复抢答幂等返回原名次；教师端实时榜单每 2 秒刷新，可结束抢答；有参与记录禁删；学员首页与班级页同步展示进行中抢答与历史名次
  - [x] 匿名投票：投票构造器新增「匿名投票」开关；匿名投票仅展示各选项票数与占比，不返回 `myVote`、不显示「我的选择」，学情事件与接口不记录 / 暴露投票人所选选项
  - [x] 主题讨论增强：新增点赞 / 取消点赞（教师与学员 ID 空间隔离）、教师置顶 / 精华标记；列表按置顶 → 精华 → 最新排序并展示标签与点赞数；删除讨论级联清理回复与点赞
  - [x] 课堂投屏只读端：教师班级页「课堂投屏 ↗」打开 `/#/screen/<班级 id>?key=<班级码>`，免登录只读展示进行中签到码 / 二维码与出勤、实时抢答榜、最新投票（匿名标记）、随堂测验统计与置顶 / 精华讨论，每 2 秒轮询刷新；接口校验班级码，不返回班级码与成员隐私字段
  - [x] 顺手修复匿名投票事件泄露选项、移动端弹窗标题栏关闭按钮挤压；回归验证 103 项 API 断言 + Playwright 桌面 / 移动端全链路通过，投屏 1440×900 与 390px 无溢出；截图入库 `docs/screenshots/hub-v8-*.png`
- [x] **v0.0.9 课堂组织增强：手势签到、定位签到、随机分组**（2026-12-24，见 `docs/classroom-organization-acceptance.md`）：
  - [x] 三种签到方式：数字签到码 / 二维码、手势签到（3×3 九宫格点序，4–9 个不重复点，至少 4 点）、定位签到（中心坐标 + 20–5000 米半径 + 地点名，Haversine 距离校验并返回实际距离）；同班只能有一场进行中签到，发起新签到自动结束上一场，所有方式仍生成 4 位签到码作教师核对
  - [x] 学员端：手势在班级页九宫格绘制并提交（≥4 点启用提交，错误手势提示并清空重绘，重复签到幂等）；定位在各端点击「定位签到」调用浏览器 Geolocation（每次取新坐标不复用缓存），超出范围提示实际距离与半径；学员端接口不下发手势答案与签到中心坐标
  - [x] 随机分组：教师按组数（2–20 且不超过人数）或每组人数（2–20，自动计算组数）随机分组，Fisher–Yates 洗牌后轮流分配保证组间人数差 ≤1；可填标题、保存最近分组记录并可删除；学员班级页「我的分组」高亮自己所在组与成员
  - [x] 投屏与教师端适配：教师实时面板/历史记录/投屏只读端按签到方式显示手势九宫格、定位地点与半径或原签到码二维码；出勤名单标注 `张三（手势）` / `李四（22m）`；投屏端不暴露中心坐标与班级码
  - [x] 验收中修复：定位签到重复点击时浏览器返回 30 秒内缓存旧位置导致范围内重试仍失败 → 定位选项改为 `maximumAge: 0`；修复教师签到历史表在 446px 卡片与 390px 移动端下方式/出勤/时间折字；回归验证 61 项 API 断言 + Playwright 53 项端到端检查通过，投屏 1440×900 与 390px 无溢出；截图 12 张入库 `docs/screenshots/hub-v9-*.png`
- [x] **v0.0.10 随堂测验 2.0：多题型、班级题库随机抽题、选项乱序、多次作答取最高分**（2026-12-24，见 `docs/quiz-bank-and-retake-acceptance.md`）：
  - [x] 班级题库：教师班级页新增「班级题库」卡片，支持添加 / 编辑 / 删除单选、多选、判断题（2–6 个选项、解析最长 500 字）；多选至少 3 个非空选项、至少 2 个正确且至少保留 1 个干扰项；题库按班级隔离，仅教师可管理
  - [x] 多题型随堂测验：手动出题与题库抽题双模式；手动模式可逐题切换单选 / 多选 / 判断并填写解析；题库模式用 `crypto.randomInt` + Fisher–Yates 随机抽题并保存试卷快照，之后改题库不影响已发布测验；手动题与抽题可叠加
  - [x] 选项乱序与防泄题：开启「选项乱序」后按 `quizId:userId:qIndex` 确定性洗牌，同一学员刷新顺序稳定、不同学员排列不同；作答期（还能重答时）接口绝不下发正确答案与解析，停止作答后恢复规范顺序并展示正确答案、你的选择与解析
  - [x] 多次作答取最高分：`maxAttempts` 支持 1 / 2 / 3 / 5 / 0（不限次数，API 0–9）；每次提交写入作答明细，最高分摘要仅在更高分时刷新；达到次数上限返回 409；教师端统计已交卷人数、累计作答次数、平均最高分与及格人数；不限次数测验由教师结束后展示解析
  - [x] 兼容与安全：旧单次单选测验无需迁移即可继续作答（旧答卷回填为第 1 次作答）；严格校验答案类型（单选 / 判断必须是整数，多选必须是非空整数数组），修复了数组被 `Number()` 强转绕过校验的问题
  - [x] 回归验证：156 项 API 断言 + Playwright 41 项端到端检查全部通过，桌面 1440 与移动端 390px 无横向溢出、页面零 JS 报错；演示班已写入 4 题题库与「Python 基础随堂测验 · 多题型」（3 次取最高、选项乱序、张三 2 次 100 / 李四 1 次 50 / 王五未答）；截图 12 张入库 `docs/screenshots/hub-v10-*.png`
- [x] **v0.0.11 作业附件：发布参考附件、学员文字 + 附件提交、重交替换、批改下载与下载鉴权**（2026-12-24，见 `docs/homework-attachments-acceptance.md`）：
  - [x] 教师发布作业可携带参考附件（最多 3 个，单个 ≤10MB、合计 ≤20MB；支持 PDF / Office / 文本 / 压缩包 / 图片白名单）；学员作业详情「作业要求」与教师批改弹窗均展示附件 chips，可点击下载
  - [x] 学员可「文字 + 附件」或「仅附件」提交；重交时不选新附件保留原附件（仅更新文字），选择新附件则整体替换并同步删除旧记录与磁盘文件；批改后锁定不可修改；批改后师生仍可下载提交附件
  - [x] 下载鉴权与存储隔离：新增 `GET /api/files/:id`，教师限本班、学员限本班且仅可下载教师参考附件与自己的提交附件；附件以 32 位随机名落盘（`integration_file` 元数据表，第 24 张 `integration_*` 表），响应 `Content-Disposition: attachment`、`X-Content-Type-Options: nosniff`、`Cache-Control: private, no-store`；沿用 `multer` 内存解析 + 大小 / 数量 / 扩展名校验（拒绝 `.exe/.html/.svg` 等）
  - [x] 兼容与清理：旧 JSON 发布 / 提交接口保持兼容；非法上传失败不留作业 / 文件 / 任务点；删除无提交作业时清理参考附件；重交替换清理旧文件；`UPLOAD_DIR` 可配（Docker compose 使用 `integration-uploads` 命名卷持久化），本地上传目录已加入 `.gitignore`
  - [x] 修复：学员作业表单底部提交栏改为文档流（避免长表单下吸底遮挡附件选择器）；附件校验中文报错与后端一致；作业提交栏常驻遮挡问题回归验证
  - [x] 回归验证：156 项 API 断言（v0.0.11）+ v0.0.10 156 项 API 回归全通过；Playwright 57 项端到端检查通过（含真实浏览器上传 / 下载文件名与字节校验、重交保留 / 替换、教师下载、批改锁定、跨班 403、移动端 390px 无溢出、零 JS 报错）；演示班已写入「Python 函数与文件操作实验（含附件）」（教师 2 个附件；张三 2 个附件已批改 90 分；李四仅 zip 待批改；王五未提交）；截图 12 张入库 `docs/screenshots/hub-v11-*.png`
- [x] **v0.0.12 舒展阅读与班级工作区：放大默认字号与点击目标，班级页按任务分栏，减少同屏密度**（2026-12-24，见 `docs/readability-and-interaction-acceptance.md`）：
  - [x] 全局舒适阅读：正文 16px / 行高 1.75、次级说明 14px、卡片标题 22px、页面标题 38px；主按钮最小高 46px（登录 52px）、小按钮 38px、输入框 48px；`--muted` 与 `--line` 对比度调深，补 `:focus-visible` 与 `prefers-reduced-motion`；投屏端仅基础字号 15px，保持大屏密度
  - [x] 教师班级页改为「概览条 + 三栏页签」：4 项概览（班级学员 / 待批改（作业 + 考试）/ 需要关注 / 任务点平均完成率）；「教学与作业」5 卡、「课堂互动」5 卡、「学员与学情」3 卡按 `data-panel-order` 归位，源网格容器移除，原有按钮与监听全部保留
  - [x] 学员班级页改为三栏页签：「学习与作业」4 块、「课堂互动」4 块、「签到与提示」2 块；进行中的签到横幅保持在页签上方；页签状态用 `sessionStorage` 记忆（`xt-tab-teacher-<id>` / `xt-tab-student-<id>`），支持 `aria-selected` 与左右方向键切换，切页签自动滚到页签栏下方，路由切换统一回页首
  - [x] 减负细节：教师首页动态 12 → 8 条、班级页 20 → 12 条；作业附件选择器隐藏原生英文控件，改为中文「＋ 选择文件」按钮；随堂测验提交栏由吸底改为文档流，不再遮挡题目，手机端成绩卡改纵向排布；手机端附件文件名完整换行、页签一行三项、概览「其余 N 人」收起、课程封面加载失败回退标题、禁用「添加课程」死控件改为说明、成员表操作列不折字
  - [x] 回归验证：48 项接口 / 静态资源断言 + Playwright 67 项桌面与 390px 检查通过（字号 / 行高 / 按钮与输入高度、页签顺序与持久化、方向键、各卡片弹窗可打开、签到横幅置顶、真实附件下载、测验提交栏无重叠、零 JS 异常、手机端零横向溢出）；截图 19 张入库 `docs/screenshots/hub-v12-*.png`
- [x] **v0.0.13 正式命名「学习不通」+ 学习 AI 助手初版（原 SciFlow 改造）+ 助手界面人类阅读适配**（2026-12-25，见 `docs/ai-assistant-acceptance.md`）：
  - [x] 平台正式更名：工作台标题、登录页、顶栏、投屏端、部署导航页、启动日志、compose 与文档统一为「学习不通 / 学习不通 · AI 学习工作台」；登录主标题「把课程、课堂与考试，收进同一个 AI 工作台」
  - [x] 第 8 个上游项目 SciFlow（MIT，HEAD `f6bb6c4`）合入后改造为学习助手（v0.0.15 已重构为 `apps/ai-engine`，见下）
  - [x] SciFlow 改造：`CHAT_SYSTEM` 重写为学习助手双角色提示词（只以平台实时数据为学情依据、不编造、考试中不替考、教师给教学动作、隐私约束）；`/api/chat` 与 `/api/chat/stream` 支持 `platformContext` 注入（截断 8000 字）；演示网关新增学习场景兜底（只截取平台数据段、按提问关键词筛选事实）；Swagger / 日志更名
  - [x] 助手后端：新增 `integration_ai_conversation` / `integration_ai_message`（集成表共 26 张）与 7 个 `/api/assistant/*` 接口；按当前账号角色现算学生 / 教师实时学情上下文；会话归属按 `(user_role,user_id)` 隔离（跨账号 / 跨角色 404，越权班级 403）；SSE 代理透传 `meta / delta / error`，客户端断开即中止上游并保留已生成内容；首轮以提问前 26 字自动命名
  - [x] 助手前端 `#/assistant`：会话列表 / 新建 / 删除、回答范围切换、4 个快捷提问、流式逐字回答、轻量 Markdown（转义后渲染，脚本不执行）、停止生成、演示 / 在线 / 离线状态与重试；顶栏「AI 助手」、教师 / 学员首页「问 AI 助手 →」与侧栏入口卡
  - [x] 人类阅读适配：桌面助手页撑满视口剩余高度、输入区常驻可见（气泡 16.5px、输入 84px 高、发送 54px 高）；手机端 390px 收紧页头、空会话提示与重复按钮，去掉消息头像占宽，欢迎标题与快捷提问首屏可见，整宽气泡 + 52px 发送按钮，无横向溢出
  - [x] 部署与网关：`deploy/docker-compose.yml` 新增 `sciflow` 服务（profile core，`DATA` 卷持久化，健康检查，不映射宿主端口），integration 增加 `SCIFLOW_URL` 与 `depends_on`；`.env.example` 增加 AI 变量；nginx 网关新增 `/api/assistant/` 无缓冲代理；默认 `AI_MOCK=1` 本地演示，配置 `AI_BASE_URL / AI_API_KEY / AI_MODEL` 切换真实模型
  - [x] 验收：63 项 API / SSE / 权限断言 + 49 项 Playwright 桌面与移动端检查 + 8 项 Markdown 安全 / 离线补充全部通过；修复演示网关漏掉高风险学员与混入提示词行、手机端助手页首屏拥挤、演示模式暴露 `mock-model` 等 5 处问题；截图 10 张入库 `docs/screenshots/hub-v13-*.png`
- [x] **v0.0.14 教师效率与学情闭环：作业批量评分、两类成绩汇总 CSV、学情提醒与 AI 注入、正式考试从题库选题**（2026-12-25，见 `docs/teacher-efficiency-acceptance.md`）：
  - [x] 作业批量评分：教师批改弹窗新增勾选列（默认仅勾未批改提交）、全选 / 半选状态、统一分数（0–100 整数）与统一评语；后端新增 `POST /api/teacher/homeworks/:id/grade-batch`，校验归属、提交存在、人数 1–200 与分值范围，批量写分并记 `homework_grade_batch` 事件；确认后执行并刷新班级页
  - [x] 成绩汇总 CSV（两份）：`GET /api/teacher/classes/:id/homeworks/export.csv` 按姓名 / 邮箱 × 各作业导出「未提交 / 待批改 / N（及格/未及格）」、已批改数与作业平均分；`GET /api/teacher/classes/:id/exams-summary.csv` 按姓名 / 邮箱 × 各考试导出「未交卷 / 待批改（客观题 N 分）/ N / 满分（及格/未及格）」、已交卷数与平均分；均为 UTF-8 BOM + CRLF、中文附件名，无考试返回 400；修复 DECIMAL 字符串显示 `100.00` 与 `.00` 问题
  - [x] 学情提醒：新增第 27 张集成表 `integration_reminder`；教师可对单个预警学员或全部预警学员发送站内提醒（自定义 ≤300 字，留空按该生预警原因自动生成）；学员首页新增「老师提醒」卡（未读优先、单条「知道了」、全部已读，重复已读幂等）；教师班级页展示最近提醒与已读状态，并记录 `reminder_send` 事件；提醒归属按本人校验，跨人返回 404
  - [x] 提醒进入 AI 学情闭环：学生助手上下文新增 `## 老师提醒（未读）`（最多 5 条、去重、计入 7500 字截断）；SciFlow 演示网关补充「提醒 / 老师」关键词组，实测学生问「老师有什么提醒？」能引用未读提醒原文；学情预警处对学员统一显示「任课老师」，不再暴露「超级管理员」
  - [x] 正式考试从班级题库选题：新建正式考试弹窗新增「从班级题库选题」面板，展示题量、多选 / 清空 / 加入所选；加入后自动预填题型、题干、选项、正确答案与解析（兼容单选 / 多选 / 判断），加入后仍可编辑或删除，保存草稿 / 建卷 / 删卷链路已实测
  - [x] 人类阅读界面延续：提醒正文 16px（手机 15.5px）、「知道了」与提醒按钮保持大点击目标，手机端整宽；批量评分条手机端输入整宽、不横向溢出；演示库保留王五 1 条未读 + 1 条已读提醒
  - [x] 验收：58 项 API 断言 + 64 项 Playwright 桌面 / 移动端检查全通过，v0.0.13 回归 63 项 API + 49 项 E2E + 8 项补充全通过；修复 5 处联调问题（班级详情 `reminders` 误插入学生响应、全部已读 `affectedRows` 解构、DECIMAL 字符串格式、学生侧教师名「超级管理员」、演示网关漏提醒关键词）；截图 10 张入库 `docs/screenshots/hub-v14-*.png`
- [x] **v0.0.15 深度重构 AI 引擎 + 开源仓库继承迁移**（2026-12-25，见 `docs/ai-engine-refactor-acceptance.md`）：
  - [x] 引擎瘦身：把 700+ 文件的科研助手 `apps/sciflow`（NestJS + SQLite + sqlite-vec + 桌面端 / Web / 科研 Agent / 沙箱）重构为 `apps/ai-engine`（StudyFlow）：14 个文件、6 个源码文件约 650 行、零第三方依赖、零构建，Node 22 直接运行，启动从约 36 秒降到 1 秒内
  - [x] 保留并补强能力：`/api/health` 兼容 `status / ai / capabilities`；`/api/chat/stream` 支持 SSE `delta / usage / error / [DONE]`，`/api/chat` 支持非流式；`message` ≤4000 字、上下文截断 8000 字、历史仅允许 `user / assistant` 且最多 20 条；演示网关读取完整学情段（修复旧版遇到空行截断、漏掉后段事实的问题）；真实模型走 OpenAI 兼容 SSE，支持超时、客户端断开即中止上游、错误脱敏，未配置 Key 时明确返回 `AI 模型尚未配置` / 健康检查 `degraded` 而不假装可用
  - [x] 安全基线：默认仅监听 `127.0.0.1`，非回环必须显式 `ALLOW_INSECURE_BIND=1`；健康检查不暴露 Key；无工具调用、文件读写、代码执行与联网能力；平台仅在服务端代理调用，浏览器不直连
  - [x] 平台适配与更名：`SCIFLOW_URL` → `AI_ENGINE_URL`，compose 服务 `sciflow` → `ai-engine`（去掉 SQLite 数据卷、`DATABASE_PATH`、`AUTH_MODE`、`AGENT_TOOLS`），健康检查 `start_period` 90s → 10s；工作台登录页 / 首页 / 助手页统一写「StudyFlow 学习引擎」；`/api/assistant/status` 返回 `engine: StudyFlow`，仅在引擎在线且当前模式可用（演示或真实模型已配置）时标记在线
  - [x] 公开仓库继承：`badhope/sciflow` 更名 `badhope/studyflow`，保留 12 stars / 1 fork（不删仓、不丢星）；清理旧 SciFlow 分支、Release、标签与 Pages，`main` 替换为当前学习不通平台（含 `v0.0.1`–`v0.0.15` 标签与完整提交历史）；刷新仓库简介、主页与 Topics；Gitee / GitCode 同名镜像同步
  - [x] 验收：引擎 `node --test` 7/7；v0.0.15 专项 `/tmp/api_v15.py` 16/16（含未配置模型降级、SSE、平台真实问答链路）；v0.0.14 回归 58/58 API + 64/64 E2E；v0.0.13 回归 63/63 API；文档与许可证台账同步
- [x] **v0.0.16 AI 教师助手：动作提案 + 教师二次确认后执行**（2026-12-25，见 `docs/teacher-ai-actions-acceptance.md`）：
  - [x] 写操作闭环：平台按教师指令确定性生成待确认方案，模型只解释方案、不直接写库；教师点卡片「确认执行」后才真正写入（`pending → executing → executed` 原子流转），取消 / 24 小时过期 / 重复确认均 409 且不改数据
  - [x] 三类动作：代发学情提醒（指定学员 / 预警学员 / 全班，自定义内容或按学情自动生成）；作业批量评分（仅待批改或全部提交、统一分数与评语，已批改保持原分）；班级题库小测草稿（4 道抽题、选项乱序、N 次取最高 / 不限次数、及格线；先建 `closed` 草稿，教师「重新开放」时才补任务点）
  - [x] 安全与一致性：新增第 28 张集成表 `integration_ai_action`；动作按教师本人隔离，卡片 / 接口不暴露题目答案等内部 payload；删除会话同步清理动作；动作绑定班级后会话与顶部「回答范围」、参考标签同步；结果链接 `#/teacher/class/<id>` 可直达班级页
  - [x] StudyFlow 引擎适配：提示词新增动作提案「已拟好未执行 / 无法生成」规则；演示回复新增对应分支；`node --test` 8/8；真实模型沿用同一注入协议（当前环境仍为演示模式，未连线上 Key）
  - [x] 人类界面与验收：教师助手 4 个动作导向快捷提问；动作卡片大标题、大按钮、手机整宽；欢迎页压缩后 1440×960 四张快捷卡完整可见；手机空会话隐藏侧栏、对话区增高；49 项 API 专项 + 30 项 Playwright 检查通过；截图 10 张入库 `docs/screenshots/hub-v16-*.png`
- [x] **v0.0.17 StudyFlow 免费模型池：真实模型接入 + 用完自动换下一个**（2026-12-25，见 `docs/free-model-pool-acceptance.md`）：
  - [x] 引擎免费模型池：`AI_FREE_POOL=1` 时从 `AI_BASE_URL` 对应中转站的公开定价接口筛选免费且支持 OpenAI 接口的模型；支持 `AI_FREE_PREFER` 首选与启发式排序、首字/总超时、额度 / 限流 / 403 / 404 / 5xx / 空回复 / 网络错误分类冷却、正文开始流式输出后不拼接半截答案、冷却状态可选落盘、全部冷却 / 全部失败给出明确提示；健康检查返回 `ai.mode` 与 `pool` 摘要
  - [x] 平台与界面：`/api/assistant/status` 透传免费池状态；SSE 代理解析实际模型并落库 `meta.model`；助手页状态徽标显示「免费模型池在线 · `<实际模型>`」，说明文案改为自动挑选 / 用完就换下一个；流式切换时消息头同步更新；修复手机端状态徽标过长导致的横向溢出
  - [x] 真实模型实测：接入 Astra 中转站免费池（42 个免费模型），`deepseek-v4.1-flash-CH` 约 2–3 秒回答教师班级学情与学员提醒；教师提醒动作提案在真实模型下明确「待教师确认、尚未执行」，确认后写库；真实故障演练中首选坏模型 403 后自动切到 `deepseek-v4.1-flash-CH`（`switched: true`、`attempts: 2`）
  - [x] 验收：引擎单测 12 / 12（新增 4 项免费池）；v0.0.16 API 回归 49 / 49（演示模式）；v0.0.17 真实模型 Playwright E2E 24 / 24（桌面 + 手机，零横向溢出、零 JS 报错）；截图 7 张入库 `docs/screenshots/hub-v17-*.png`
- [x] **v0.0.18 正式考试多次作答取最高分与选项乱序**（2026-12-25，见 `docs/exam-retake-shuffle-acceptance.md`）：
  - [x] 考试配置：`integration_exam` 新增 `max_attempts`（默认 1，0 = 不限，校验 0–99）与 `shuffle_options`；建卷弹窗新增「作答次数」与「选项乱序」两项，作答规则与乱序说明单独成行，不再把标签和单位挤散
  - [x] 逐次作答与最高分：`integration_exam_attempt` 新增 `attempt_no`；`integration_exam_submission` 改为每次作答一行（新增 `id` 主键、`attempt_no` 与 `(exam_id,user_id,attempt_no)` 唯一键），旧两条提交自动记为第 1 次；单选 / 多选选项按「考试 + 学员 + 次数 + 题号」确定性乱序，判断题除外；有已批改记录时取最高分（同分取较新），全部待批改展示最近一次并提示待批改次数
  - [x] 学员端：班级页显示规则标签、最高分与「可再考 · 还剩 N 次」；考前须知写明次数 / 取最高 / 乱序；作答页显示「第 N 次作答」；成绩单展示最高分、每次作答记录与「再考一次（剩 N 次）」；交卷提示当前最高分与及格结果
  - [x] 教师端与统计：阅卷弹窗按学员分组、每次作答独立成卡并逐次打分（`attemptId`，兼容旧 `userId`），每人可重置全部作答；任务点改为任一已及格作答即完成；学情分析与 AI 学情上下文按最高已批改成绩统计；单场 CSV 增加作答次数 / 待批改次数并按最高分输出，汇总 CSV 标注「作答 N 次」
  - [x] 人类可读界面适配：手机端 390px 下测验 / 考试 / 作业行改为「图标 + 正文独占整行，操作按钮整行落在底部」，长标题不再被按钮挤成竖条；教师阅卷弹窗与成绩单在手机端零横向溢出
  - [x] 验收：专项 API 55 / 55 通过；Playwright 桌面 + 手机 E2E 34 / 34 通过（两次作答 20 → 100 分、按次乱序、再考剩余次数、教师逐次阅卷与去重统计、零横向溢出、零 JS 报错）；引擎单测 12 / 12；临时考试清理后演示基线恢复为 exam id=4；截图 7 张入库 `docs/screenshots/hub-v18-*.png`
- [x] **v0.0.19 正式考试从班级题库按题型配额随机抽题**（2026-12-25，见 `docs/exam-bank-draw-acceptance.md`）：
  - [x] 建卷抽题：`integration_exam` 新增 `bank_draw_count`（默认 0）；新建考试弹窗新增「随机抽题（N 道可用）」面板，按单选 / 多选 / 判断分别设置抽题数量（0–50）与每题分值（1–100），实时显示「抽题合计 N 道 · 共 X 分」，并与手动题合并算总分；手动题 + 抽题合计上限 50 题
  - [x] 抽题与快照：后端使用 `crypto.randomInt` + Fisher–Yates 从班级题库按题型无重复抽题，转换为标准试卷题目（单选 / 多选 / 判断答案映射）后与手动题合并并保存试卷快照；同一题型只允许一条非零规则，题库数量不足、分值越界、合计超限均返回 400 中文提示；抽题生成的考试照常建 SurveyKing 项目、发布、判分
  - [x] 界面展示：教师考试列表显示「题库抽题 N 道」标签，阅卷弹窗规则行与顶部统计同步；活动动态写「（含题库随机抽题 N 道）」；学员端不暴露该内部标记；手机端 390px 抽题面板两列排布零横向溢出，考试行操作按钮收拢在一行
  - [x] 验收：专项 API 51 / 51 通过（纯抽题建卷 4 题 60 分、手动 + 抽题草稿、题型与答案映射、11 类非法参数校验、临时考试清理）；Playwright 桌面 + 手机 E2E 23 / 23 通过（抽题面板、实时合计、题库不足拦截、建卷列表、阅卷弹窗、学员 4 题 60 分考前须知、手机零溢出、零 JS 报错）；引擎单测 12 / 12；截图 6 张入库 `docs/screenshots/hub-v19-*.png`
- [x] **v0.0.20 随堂测验逐题分析与学员错题本**（2026-12-25，见 `docs/quiz-analysis-wrong-book-acceptance.md`）：
  - [x] 教师逐题分析：新增 `GET /api/teacher/quizzes/:id/analysis`（教师本人班级校验），按每位学员最高分答卷统计每道题的正确率、答对 / 答错人数、各选项被选人数与占比、答错学员姓名，并对照标准答案与解析；班级页每个测验行新增「逐题分析」按钮与宽弹窗，无提交时仍可看题与标准答案
  - [x] 学员错题本：新增 `GET /api/student/wrong-book` 与 `#/student/wrong-book` 页面，跨随堂测验与正式考试汇总单选 / 多选 / 判断错题，同一道题按题型 + 题干 + 选项 + 标准答案去重合并，记录共错次数与最近来源；学员首页侧栏新增入口卡
  - [x] 防泄题与口径：仍开放且还有作答机会的随堂测验只计入「待解锁」数量，不下发题干 / 选项 / 答案 / 解析，次数用尽或老师结束后自动解锁；正式考试复用最高分答卷逐题复盘；错题本摘要按最近来源分类，`sources` 与 `latestSource` 同秒也保证最近来源在前
  - [x] 人类可读界面：错题题干 22px、选项沿用大点击行（手机 15.5px）、解析独立浅色块、卡片留白 26–28px；手机 390px 摘要四格变两列、待解锁与复盘按钮整宽、选项标签换到文字下方，分析弹窗单列可读零横向溢出
  - [x] 验收：专项 API 50 / 50 通过（最高分答卷口径、待解锁防泄题、跨来源去重合并、权限与边界）；Playwright 桌面 + 手机 E2E 30 / 30 通过（首页入口、错题本 4 题合并、空态、教师列表按钮、分析弹窗、已结束测验分析、390px 零溢出、零 JS 报错）；引擎单测 12 / 12；临时数据清理后演示基线复原（测验 2 个 / 考试 id=4 / 任务点 6 个）；截图 10 张入库 `docs/screenshots/hub-v20-*.png`
- [x] **v0.0.21 错题本知识点归类与已掌握标记**（2026-12-25，见 `docs/wrong-book-mastery-kp-acceptance.md`）：
  - [x] 知识点贯穿：班级题库题目可填选填知识点（≤40 字），随堂测验 / 正式考试的手动题、题库抽题与题库选题都写入试卷快照；旧快照按「题型 + 题干 + 选项」回查当前班级题库补齐，查不到归「未分类」；教师逐题分析弹窗在题号 / 题型后展示知识点标签
  - [x] 掌握标记与筛选：新增 `integration_wrong_mastery`（第 29 张集成表）与 `PATCH /api/student/wrong-book/:id/mastery`；错题本新增 `items[].id / knowledgePoint / mastered / masteredAt` 与 `summary.pending / mastered / knowledgePoints`；学员可按学习状态（全部 / 待攻克 / 已掌握）和知识点筛选；已掌握卡片收在后面并变绿；掌握后更晚的测验 / 考试再次做错会自动回到待攻克
  - [x] 人类可读界面：四格摘要（待攻克 / 已掌握 / 累计错题 / 待解锁）、40–42px 大胶囊筛选、错题大留白与 22px 题干；手机 390px 下筛选卡纵向堆叠、胶囊自动换行、卡片按钮整宽，零横向溢出
  - [x] 验收：专项 API 49 / 49、Playwright 桌面 + 手机 E2E 36 / 36、引擎单测 12 / 12（引擎对齐 `0.0.21`，免费池 62 个模型可用）；9 张 `hub-v21-*.png` 截图入库；演示数据恢复基线（2 个测验、1 个考试、4 题题库、6 个任务点、李四错题本 1 待攻克 + 2 待解锁）
- [x] **v0.0.22 错题重练组卷与导出**（2026-12-25，见 `docs/wrong-practice-export-acceptance.md`）：
  - [x] 组卷与作答：新增第 30 张集成表 `integration_wrong_practice` 与 `POST/GET /api/student/wrong-book/practice`、`POST .../practice/:id/submit`、`GET /api/student/wrong-book/practices`；学员可按待攻克 / 全部错题、知识点与题量（5 / 10 / 全部，最多 30 道）随机组卷，题目与单选 / 多选选项重新洗牌，交卷前绝不泄露答案 / 解析 / 上次作答；交卷后立即判分并逐题复盘，答对的题可一键标为已掌握，答错的题仍留在错题本
  - [x] 导出：`GET /api/student/wrong-book/export.csv?status=&kp=` 按当前筛选导出错题本（含选项、正确答案、上次选择、解析、来源、掌握状态）；`GET /api/student/wrong-book/practice/:id/export.csv` 未交卷导出空白练习卷、交卷后导出带答案与解析的复盘 CSV；所有 CSV 带 UTF-8 BOM
  - [x] 人类可读界面：错题本新增「重练与导出」卡片与「最近重练」记录；组卷弹窗用 40–42px 大胶囊选范围 / 知识点 / 题量；作答页大字号题干、整宽大选项、进度与未答完拦截、结果卡大分数与整宽按钮；手机 390px 零横向溢出
  - [x] 验收：专项 API 74 / 74、Playwright 桌面 + 手机 E2E 55 / 55、引擎单测 12 / 12（引擎对齐 `0.0.22`，免费池 62 个模型可用）；10 张 `hub-v22-*.png` 截图入库；演示数据恢复基线（2 个测验、1 个考试、4 题题库、6 个任务点、掌握记录 0、重练卷 0）
- [x] **v0.0.23 错题本闭环与薄弱知识点趋势**（2026-12-25，见 `docs/wrongbook-closure-weak-kp-acceptance.md`）：
  - [x] 错题手动移除：新增第 31 张集成表 `integration_wrong_removal` 与 `DELETE /api/student/wrong-book/:id`；移除时间不早于最近出错时间时隐藏，之后测验 / 考试再次做错自动回到错题本；摘要新增 `summary.removed`，已移除题不能再标记掌握
  - [x] 重练记录管理：`GET /api/student/wrong-book/practices?page=&pageSize=` 支持分页（1–20，默认 20，超页回末页）并返回 `total / page / pageSize / totalPages`；新增 `DELETE /api/student/wrong-book/practice/:id` 仅删除本人重练卷；错题本「最近重练」改为每页 5 套、上一页 / 下一页与独立删除按钮
  - [x] 薄弱知识点趋势：新增 `GET /api/student/wrong-book/weak-kps` 与 `GET /api/teacher/classes/:id/weak-kps`；随堂测验取每人最高分一次、正式考试取最高已批改一次，按「测评事件」合并同卷同知识点后比较近 5 次与之前 5 次（≥ +10% 进步、≤ -10% 需加强，不足 6 次为首次统计）；学员端显示前 4 个最需先补知识点、答对率进度条、走势与待攻克数，教师班级页「学员与学情」新增「薄弱知识点」卡并显示出错学员；趋势接口不返回题干 / 选项 / 答案
  - [x] 人类可读界面：趋势卡大字留白、进度条 12px、折叠余下知识点；手机 390px 趋势卡 / 错题卡移除入口 / 重练分页删除 / 教师薄弱卡零横向溢出
  - [x] 验收：专项 API 48 / 48、Playwright 桌面 + 手机 E2E 27 / 27、引擎单测 12 / 12（引擎对齐 `0.0.23`，免费池 62 个模型可用）；8 张 `hub-v23-*.png` 截图入库；演示数据恢复基线（31 张集成表，测验 2、考试 1、题库 4、任务点 6、掌握记录 0、重练卷 0、移除记录 0）
- [x] **v0.0.24 正式考试新题型、教师 AI 动作扩展与生产化配置**（2026-12-25，见 `docs/v24-exam-types-ai-production-acceptance.md`）：
  - [x] 正式考试新题型：班级题库与正式考试新增填空题（多个可接受答案，忽略大小写与多余空格）、计算题（数值 + 允许误差）与编程题（代码文本 + 教师人工阅卷）；填空 / 计算本地自动判分、编程人工阅卷后回写总分；SurveyKing 继续只负责单选 / 多选 / 判断；成绩复盘、阅卷弹窗、CSV、薄弱知识点趋势与手机 390px 均已适配；错题本仍只收选择题
  - [x] 教师 AI 动作扩展：批量评语模板支持 `{name}` / `{score}` / `{title}` 变量并逐人渲染写入；自定义出题按行解析单选 / 多选 / 判断题生成小测草稿（规则只从「题目：」前的指令解析）；两类动作仍先生成提案、确认后才写库
  - [x] 生产化配置与脚本：SurveyKing 改 MySQL（本地 21 表、管理员登录、建卷 / 删卷实测通过；compose 自动建库 + MySQL 环境变量）；新增 `gateway-tls` 生产 HTTPS 网关（`SITE_DOMAIN` 模板、80→443、HSTS、证书目录说明，本地 8443 自签 HTTPS 实测）；新增 AES-256 加密备份 / 校验 / 临时库恢复实测通过的 `scripts/backup-local.sh`；新增 `scripts/verify-docker-deploy.py` 静态预检
  - [x] 验收：专项 API 42 / 42、Playwright 桌面 + 手机 E2E 20 / 20、引擎单测 12 / 12（版本对齐 `0.0.24`，免费池 62 / 62）；11 张 `hub-v24-*.png` 截图入库；演示数据恢复基线（31 张集成表，测验 2、考试 1、题库 4、任务点 6、AI 会话 / 动作 0）
- [x] **v0.0.25 跨模块审计与可靠性收口**（2026-12-25，见 `docs/v25-audit-hardening.md`）：
  - [x] 修复 `scripts/init-surveyking-mysql.py` 重复初始化会 `DROP` 重建 SurveyKing 表的数据丢失风险：默认库内已有表就跳过，只有首次或 `--force` 才导入；本地实测已有 21 张表 / 1 个项目时重复执行不丢数据
  - [x] 后端复用：`normalizeQuestionItem` 与 `normalizeExamQuestions` 的填空 / 计算 / 编程校验抽成 `validateFillAnswers` / `validateCalcSpec` / `codeReferenceOf`；`mapExam` 只解析一次 `parseExamQuestions`
  - [x] 修复 AI 自定义出题标题吞题干（标题解析限定在「题目：」前）与 `quiz_create` 事件把自定义题记成题库抽题的语义错误（`drawnFromBank=0`、`customQuestions=true`）
  - [x] 前端 8 处重复题型标签合并为顶层冻结 `TYPE_LABEL`；待批改分数统一称「自动判分」；生产 nginx 80 端口按访问子域跳回自身 HTTPS（未知域名 / IP 仍回 portal）；`.gitignore` 补 Python 缓存
  - [x] 验收：审计 API 26 / 26、前端桌面 + 390px 冒烟通过、引擎单测 12 / 12（版本对齐 `0.0.25`）、部署静态预检通过；演示数据恢复基线
- [x] **v0.0.26 随堂测验扩展到填空 / 计算，AI 自定义出题同步支持**（2026-12-25，见 `docs/v26-quiz-fill-calc-acceptance.md`）：
  - [x] 随堂测验支持单选 / 多选 / 判断 / 填空 / 计算五种题型：手动出题与班级题库随机抽题均可用；填空忽略大小写与多余空格、命中任一可接受答案即得分；计算按数值与允许误差本地自动判分；编程 / 简答题仍只用于正式考试
  - [x] 学员作答新增填空文本框与计算数值框，提交保留原始大小写，复盘展示「你的答案 / 正确答案（可接受答案或 ± 误差）」；教师逐题分析展示新题型正确答案、答对 / 答错人数与答错名单；测验类型摘要、多题型标签与 390px 手机端同步适配
  - [x] 教师 AI 自定义出题按行解析填空题（`答案：H2O | 水`）与计算题（`答案：5 误差：0.1`），提案确认后生成草稿并保留可接受答案 / 允许误差；知识点趋势自动纳入随堂测验新题型，错题本仍只收选择题
  - [x] 同步版本号 `0.0.26`（引擎 `package.json` / `ENGINE_VERSION` / 引擎单测）；验收 API 47 / 47、Playwright 桌面 + 390px E2E 26 / 26、引擎单测 12 / 12、部署静态预检通过；10 张 `hub-v26-*.png` 截图入库；演示数据恢复基线
- [x] **v0.0.27 教师 AI 评语模板支持条件分段**（2026-12-25，见 `docs/v27-comment-template-conditions-acceptance.md`）：
  - [x] 评语模板新增条件段落语法：`[分数>=90]`、`[60<=分数<90]`、`[分数<60]`、`[及格]`、`[不及格]`，支持 `且 / 或` 组合与全角 `≥ ≤` / `【…】`；`[其他]` 作为兜底；共同文字写在最前面，条件段落从上到下首次命中
  - [x] 提案卡片展示原始模板、条件规则与按本轮分数渲染的「评语预览」，并标明命中的条件；非法条件、重复 `[其他]`、超过 1200 字、当前分数未命中且无兜底时给中文提示且不生成动作
  - [x] 「评语模板」之后的文字不再参与作业名、分数与批改范围解析，模板里的「所有提交 / 95 分」等字词不会误改批改对象；学员端教师评语保留多行换行；预设数据 / 引擎提示词与版本号同步到 `0.0.27`
  - [x] 验收：API 37 / 37、Playwright 桌面 + 390px E2E 16 / 16（零横向溢出、零 JS 报错）、引擎单测 12 / 12；真实免费模型池实测通过；6 张 `hub-v27-*.png` 截图入库；演示数据恢复基线
- [x] **v0.0.28 编程题代码沙箱自动评测**（2026-12-25，见 `docs/v28-code-sandbox-acceptance.md`）：
  - [x] 正式考试编程题支持 Python 3 / JavaScript（Node 22）/ C（GCC）/ C++（G++）四种语言；每题最多 6 组测试用例（标准输入 + 期望输出），可设每组限时（200–5000 ms）与内存上限（32–512 MB）；未配置测试用例的编程题与旧试卷快照继续由教师人工阅卷
  - [x] 新增零依赖本地代码沙箱 `integration/server/src/code-sandbox.js`：独立临时目录、受限环境变量、逐组超时并杀进程组、64KB 输出上限、编译超时 10 秒、必要时用 `prlimit` 限制资源；编译 / 运行错误清洗临时路径；沙箱不可用返回 503 而不是误记 0 分
  - [x] 交卷按通过组数占比给部分分并写入 `code_results_json`（新增幂等列，无新增表 / 环境变量）；学员题面不泄露测试用例与参考答案；学员复盘展示代码、用例状态与错误提示；教师阅卷弹窗只对人工题打分，并展示编程题自动评测摘要与测试用例
  - [x] 题库 / 建卷弹窗共用测试用例编辑器（增删用例、语言、限时、内存、参考答案），桌面与 390px 适配；`integration` 镜像补 `python3 g++ util-linux util-linux-misc`
  - [x] 同步版本号 `0.0.28`（引擎 `package.json` / `ENGINE_VERSION` / 引擎单测）；验收沙箱单测 10 / 10、API 43 / 43、Playwright 桌面 + 390px E2E 16 / 16、引擎单测 12 / 12（Node 22 使用 `--experimental-test-isolation=none` 稳定复跑）、部署静态预检通过；6 张 `hub-v28-*.png` 截图入库；演示数据恢复基线
- [x] **v0.0.29 AI 自定义出题扩展到编程题**（2026-12-26，见 `docs/v29-ai-code-question-acceptance.md`）：
  - [x] 教师自定义出题按行支持编程题：语言映射（Python / JavaScript / C / C++）、测试用例（最多 6 组，`输入 => 输出` 或 `输入：…，输出：…`，支持 `\n` / `\t` 转义、空输入）、限时 200–5000 ms、内存 32–512 MB、可为空的参考答案与解析；非法语言 / 用例格式错误 / 缺期望输出 / 越界 / 超过 6 组均给中文原因且不生成动作
  - [x] 含编程题或明确要求正式考试的自定义出题改生成「创建正式考试草稿」提案（`create_exam_draft`）：标题 / 均分 100 / 及格线 60 / 作答次数 / 选项乱序 / 绑定任务点规则解析，卡片展示题目分布、编程题自动 / 人工评测摘要与预览；无编程题的自定义出题仍生成随堂测验草稿
  - [x] 教师确认后才写库：创建 SurveyKing 项目（仅客观题）与 `integration_exam` 草稿、绑定「考试及格」任务点、写 `exam_create` 事件（`viaAssistant / actionId / customQuestions / draft`）；修复计算题 `answer` 对象 `{value, tolerance}` 转考试题出现 `NaN` 的问题；发布后学员可正常进入、提交代码沙箱评测与人工阅卷
  - [x] 引擎提示词与助手欢迎引导同步、版本号 `0.0.29`（`apps/ai-engine` `package.json` / `ENGINE_VERSION` / 引擎单测）；验收 API 56 / 56、Playwright 桌面 + 390px E2E 23 / 23（零横向溢出、零 JS 报错）、引擎单测 12 / 12、部署静态预检通过、真实免费模型池（75 / 75，`deepseek-v4.1-flash-CH`）烟测通过；6 张 `hub-v29-*.png` 截图入库；演示数据恢复基线
- [x] **v0.0.30 正式考试抽题按知识点 / 难度筛选**（2026-12-26，见 `docs/v30-exam-draw-filters-acceptance.md`）：
  - [x] 班级题库新增难度标注（简单 / 中等 / 困难，`integration_question.difficulty` 幂等迁移，旧题默认中等）；题库编辑器 / 列表、考试手动题目块、教师试卷弹窗展示难度标签；接口接受中文别名并拒绝非法难度
  - [x] 正式考试「随机抽题」面板新增限定知识点 / 限定难度，切换时各题型「匹配 N 题」实时联动、无匹配题型禁用并清零；提示条显示筛选条件与抽题合计；后端 `drawRules` 支持可选 `knowledgePoint` 与 `difficulty`，候选不足给中文条件说明，不填筛选保持原随机行为；新考试快照保留难度，`exam_create` 事件记录筛选规则
  - [x] 顺手修复只做随机抽题时默认空白手动题阻塞建卷的问题（自动忽略未填写任何内容的空白题目块）
  - [x] 引擎版本号同步 `0.0.30`；验收 API 33 / 33、Playwright 桌面 + 390px E2E 17 / 17（零横向溢出、零 JS 报错）、v0.0.29 API 回归 56 / 56、引擎单测 12 / 12、部署静态预检通过；6 张 `hub-v30-*.png` 截图入库；演示数据恢复基线
- [x] **v0.1.0 全面检查与体验优化**（2026-12-26，见 `docs/v010-audit-polish.md`；按新规范停用 `0.0.x`，开始使用常规语义化版本）：
  - [x] 后端合并 5 处重复 CSV 导出为统一 `sendCsvDownload`（UTF-8 BOM / CRLF / 私有缓存 / 中文文件名回退与清洗）；`/api/health` 返回 `version: 0.1.0`；隐藏 `X-Powered-By` 并统一 `nosniff` / `Referrer-Policy` / `X-Frame-Options` 安全头；500 错误不再向客户端泄露内部异常信息
  - [x] 前端合并 11 处局部字母数组与 `BANK_TYPE_LABEL / BANK_LETTERS / typeLabel` 重复常量为全局 `LETTERS / TYPE_LABEL`，删除未调用死函数 `renderChromeError`；补齐任务点删除按钮类型与 `aria-label`
  - [x] 阅读 / 触控收口：品牌副标题 12.5px、角色标记 13px，返回链接 40px 高，任务点删除按钮 36×36px；AI 助手欢迎区长文案收进可展开说明，四张快捷卡片在 1440×960 完整可见，手机展开无溢出
  - [x] 版本对齐 `0.1.0`（`integration/server` 原有 `0.1.0`，StudyFlow 引擎 `package.json / ENGINE_VERSION / 单测` 同步）；验收审计 API 10 / 10、核心业务回归 6 / 6、Playwright 桌面 + 390px 全站 E2E 49 / 49（零 JS 报错、零横向溢出、无 <12.5px 可见文字、桌面无 <36px 按钮）、引擎单测 12 / 12、部署静态预检通过；3 张 `hub-v010-*.png` 截图入库；演示数据恢复基线
- [x] **v0.1.1 外部生态替换与全站复查**（2026-12-26，见 `docs/v011-ecosystem-replace.md`）：
  - [x] AI 助手自写 Markdown 解析器（约 85 行）替换为 `marked@18.4.4` + `DOMPurify@3.5.2`，前端本地 vendor 引入（含 LICENSE）；自定义 `Renderer.html` 强制转义原始 HTML，保留标题层级 / 表格滚动容器 / 代码块 `ai-code` 与 `data-lang` / 链接 `noopener` 行为，脚本缺失时回退为转义文本
  - [x] 5 条 CSV 导出弃用 `csvCell` / 手写拼接，统一改由 `csv-stringify@6.9.0` 生成 BOM + CRLF，保留下载响应头、私有缓存与中文文件名
  - [x] 手写安全响应头替换为 `helmet@8.3.1`（严格 CSP、COOP、CORP、nosniff、Referrer-Policy、X-Frame-Options）；移除 2 处封面 `onerror` 内联事件并改为捕获阶段监听
  - [x] Cookie 解析 / 序列化与 `Content-Disposition` 改用 `cookie@0.7.2`、`content-disposition@0.5.4`；版本对齐 `0.1.1`；验收：五条 CSV 导出 BOM / CRLF / 列数一致、Cookie 安全属性、Helmet 响应头、助手 Markdown（含 XSS 清洗 / CSP）桌面 + 390px 渲染通过、教师 / 学员多页面巡检无 JS 报错 / 无 CSP 违规 / 无横向溢出、引擎单测 12 / 12；2 张 `hub-v011-*.png` 截图入库；演示数据恢复基线
- [x] **v0.1.2 深度生态替换与全站复查**（2026-12-26，见 `docs/v012-deep-ecosystem.md`）：
  - [x] 手写会话令牌改 `jsonwebtoken` 标准 HS256 JWT（`iss / iat / exp`）；分散 20+ 处手写日期字符串拼接 / +8h 换算改 `dayjs` + `utc`（后端 + 前端本地 vendor，统一按北京时间解析）；Haversine 改 `geolib`；自定义 FNV/Mulberry32 洗牌 PRNG 改 `seedrandom`；上传文件名清洗改 `sanitize-filename`
  - [x] hub / 引擎 / 前端三处手写 SSE 行缓冲统一改 `eventsource-parser`（引擎唯一依赖 + 前端本地 ESM vendor，前端改原生 ES Module）；新增 `compression` gzip（AI 流式接口跳过）与 `express-rate-limit` 登录限流（20 次 / 15 分钟失败锁定，返回标准 RateLimit 头）
  - [x] 版本对齐 `0.1.2`；验收：标准 JWT 载荷与旧令牌 401、五条 CSV 导出（BOM / CRLF / 列数）、真实免费模型全链路流式回答（hub → 引擎 → 前端逐字渲染）、引擎单测 12 / 12、教师 / 学员桌面 + 390px 共 18 页巡检零 JS 报错 / 零 CSP 违规 / 零横向溢出、gzip 响应头与 SSE 不压缩、登录限流 401×20 + 429×3、确定性选项顺序复现、部署静态预检通过；演示数据恢复基线
- [x] **v0.1.3 全新 schema、删除旧兼容与全站补丁**（2026-12-26，见 `docs/v013-fresh-schema.md`）：
  - [x] 删除全部旧版自动迁移 / ALTER 补列 / 旧数据回填代码，把历史补列合并进最终 DDL；新增 `integration_schema_meta` 与 `SCHEMA_VERSION=1`，旧库启动直接报错要求重建；本地库已实际备份 1223 行并 DROP 全部旧表后按全新 DDL 重建再回填
  - [x] 删除旧接口兼容：测验不再回退旧 `integration_quiz_submission`、教师阅卷只接受 `attemptId`（旧 `userId` 载荷 400）、任务点只读规范 camelCase 字段、静态前端只保留 hash 入口 `/`；清理旧 `xuexitong` 命名（compose 项目名 / 默认密钥 / S3 临时目录 / 本地目录与文档统一 `studyflow`）
  - [x] 完整策略补丁：生产环境 `SESSION_SECRET` 强校验、compose 强制填写密钥、`/api/*` 统一 JSON 404、非法 JSON 400 / 请求过大 413、hub `SIGTERM/SIGINT` 优雅退出、`/api/health` 返回 `schemaVersion`
  - [x] 验收：全新空库 33 张表安装成功、旧结构启动 exit 1、生产弱密钥 exit 1、本地数据 1223 行恢复且新列 / 基线校验通过、接口契约与五条 CSV / 真实 AI 全链路 / 桌面 + 手机 18 页巡检 / 引擎单测 12 / 12 / 静态预检全部通过；无新增依赖与环境变量
- [x] **v0.1.4 许可证合规清单收口与 kkFileView CAD 默认禁用**（2026-12-26，见 `docs/v014-license-compliance.md`）：
  - [x] 逐项复核 `docs/licenses.md` 的 8 项合规清单并全部勾选：7 个上游 LICENSE、LiveKit NOTICE、ai-engine LICENSE/NOTICE、4 个前端 vendor LICENSE、两份 package-lock 均在仓库；PlayEdu 版权页/页脚与 SurveyKing 版权页未移除
  - [x] 补齐 `apps/playedu` 4 处本地构建改动的 `MODIFIED` 备注（3 个 `pnpm-workspace.yaml` + `vite.local.config.ts`，均为构建兼容而非业务代码改动）
  - [x] 合规修复：kkFileView 4.1.0 默认 `cad.conversionmodule=1` 会走 aspose-cad 商用授权组件；compose 与 `.env.example` 新增 `KK_PROHIBIT` 默认禁用全部 CAD 扩展名（`dwg/dxf/dwf/iges/igs/dwt/dng/ifc/dwfx/stl/cf2/plt`，并保留默认 `exe/dll/dat`），`DownloadUtils` 会在下载/预览前拦截；已购授权可显式覆写该变量
  - [x] 部署预检补强：`scripts/verify-docker-deploy.py` 新增 CAD 禁用断言、`.env.example` 断言，并用 `--env-file deploy/.env.example --profile core --profile live --profile tls config -q` 校验完整 compose 配置；版本号统一 `0.1.4`
  - [x] 部署运行时尝试：本机便携安装 Docker 29.10.2 + Compose v5.8.1，守护进程在 `vfs + 无桥接` 下可启动，但当前沙箱缺少 network namespace 权限，容器启动失败（`failed to enter network namespace: operation not permitted`）；已纳管服务器（HK / 上海等）只读探测均未安装 Docker，因此「部署主机运行时实测 + 真实公网域名 HTTPS 上线」仍需一台可运行 Docker 的部署主机
- [x] **v0.2.0 核心栈生产部署 + 真实域名 HTTPS 上线**（2026-12-26，见 `docs/v020-production-deploy.md`）：
  - [x] 目标机选择：逐台核对自有服务器磁盘 / 内存 / Docker 条件后，选用可用空间最大且已装 Docker 的非香港主机（4C / 4G / 75G 可用磁盘）；StudyFlow 全部隔离在 `/opt/studyflow`（独立 compose 项目 `studyflow`、独立卷与容器、其它服务端口不动）；不触碰同机其它生产站点配置，只新增独立 vhost
  - [x] 新增 `gateway-http`（`relay` profile）与 `deploy/nginx/http-gateway.conf.template`：根域 `${SITE_DOMAIN}` 为工作台主入口，`pc/h5/admin/exam/preview/livekit/srs` 子域按容器服务名代理，未知 Host 444；`X-Forwarded-Proto` 透传入站 HTTPS 标记，SSE 不缓冲
  - [x] 运行真实 Docker Compose 核心栈：mysql healthy、RustFS s3 healthy、PlayEdu（本地预构建产物轻量镜像 `studyflow-playedu:slim` 含三端静态站 + API，`-Xmx384m`）、ai-engine healthy（免费池 75/75，`deepseek-v4.1-flash-CH`）、integration（`schemaVersion=1`）、SurveyKing、`gateway-http`；全部内部端口绑定 `127.0.0.1`，仅 `gateway-http` 通过本机源站 vhost + 香港 443 中转对外
  - [x] 真实部署排障并修复：官方 SurveyKing v1.13.2 镜像的 profile 为 `h2/dev/mysql`（非旧文档 `pro`），未设 `PROFILE=mysql` 会回落内置 H2 导致 `/api/system` 无 `publicKey`；`sk.database.initialized` 默认 false 会隐藏公钥 → compose 固定 `PROFILE: ${SURVEYKING_PROFILE:-mysql}` 与 `SK_DATABASE_INITIALIZED: "true"`，并同步 `.env.example` 与预检断言
  - [x] 安全：PlayEdu 管理员与 SurveyKing 管理员默认密码均已改为 16 位强密码并验证旧密码失效；SurveyKing 未开放注册（`/api/public/register` 返回 1401）；`SESSION_SECRET` / MySQL / JWT / S3 密钥随机生成仅存部署机 `.env`（600）
  - [x] DNS 与证书：DNSPod 主账号控制台新增 `study` 与 `*.study` A 记录指向香港入口机；香港 Nginx 新增独立 `studyflow-relay` 站点（TLS 终结 + 反向代理到源站），Let's Encrypt 多 SAN 证书（study / pc / h5 / admin / exam / preview）签发成功并自动续期
  - [x] 验收：`https://study.badhope.top/api/health` 返回 0.2.0 / schemaVersion 1；教师新密码登录成功并创建示范班级；真实 AI SSE 返回「收到」（`deepseek-v4.1-flash-CH`）；Playwright 公网教师端桌面 1440×960 + 手机 390×844 三页零 JS 报错 / 零 CSP 违规 / 零横向溢出；pc / h5 / admin / exam 子域均 200；同机 Rubbish 主站健康 1.81.88 正常；引擎单测 12 / 12、部署静态预检全部通过
- [x] **v0.3.0 教师首页重新设计：课程中心 + 学习通式导航**（2026-12-26，见 `docs/v030-teacher-home-redesign.md`）：
  - [x] 参考学习通 / 雨课堂公开界面结构，重做教师首页：左侧教学导航 + 顶栏搜索、课程封面卡 + 新建班级 + 开课准备 1/3、8 宫格课堂工具、课堂纪事与 AI 教助面板；不再用 6 张空数据卡占第一屏
  - [x] 工具全部映射真实功能：签到 / 测验 / 作业 / 课程资料 / 发起讨论 / 班级成员 / 学情统计 / AI 助教；班级页支持 `?tab=&focus=` 深链并在未绑定课程时给出前置提示
  - [x] 交互补全：班级搜索实时筛选、班级码复制、页内新建班级面板、AI 表单 / 快捷问法自动填入助手输入框、课堂纪事过滤登录流水、手机端搜索 / 底部四项导航 / 账号抽屉
  - [x] 验收：线上健康 0.3.0 / schemaVersion 1；Playwright 公网真实登录交互 36 / 36 通过；1440 / 1024 / 390 / 360 零横向溢出、登录后零 JS 报错；引擎单测 12 / 12；静态预检通过；版本号统一 0.3.0
`kkFileView`（本次为控制内存占用未启动，compose 默认禁用 CAD；`preview.` 证书已签发）/ `SRS` / `LiveKit` / `RAGFlow` / `ruoyi-vue-pro` 尚未在此生产部署启用（按需按 runbook 追加；核心教学栈已上线）

- [x] **v0.4.0 安卓端、直播课堂、课程资料预览、课程通知、开放资源中心与 PlayEdu 示范数据**（2026-12-26，见 `docs/v040-android-live-resources-acceptance.md`）：
  - [x] 安卓 WebView APK 构建签名并上线 `/download/studyflow-android.apk`（200，约 21KB，支持上传 / 下载 / 定位 / 返回键）；新增 PWA `manifest.webmanifest` 与 192/512 图标
  - [x] 课程资料：教师上传 / 删除（≤10MB，PDF / Office / 文本 / 图片），kkFileView 在线预览（`preview.study.badhope.top`），学员预览与下载；课程通知：教师发布 / 置顶 / 删除，学员首页未读提醒 + 班级页已读
  - [x] 直播课堂：香港入口机独立 SRS 6（systemd，RTMP 1935 / 本机 HLS 18081 / API 1985，UFW 放行 1935），香港 Nginx `srs.study.badhope.top` 反代；SRS `on_publish` 回调 integration 校验 active stream_key；源站移除内置 SRS；本地 vendor `hls.js` 播放 HLS
  - [x] 开放资源中心 `#/resources` 游客可访问（12 个公开课 / 电子书 / 期刊官方入口，不收录盗版）；修复用户反馈的登录页示例账号为真实可用的示例学员
  - [x] PlayEdu 资源上传打通：RustFS 开启 `RUSTFS_SERVER_DOMAINS=s3.study.badhope.top`，证书 / 网关 / 香港中转覆盖 `playedu.s3`；S3 桶策略仅开放 `images/*` 只读；创建 2 名示范学员、1 门 2 课时示范课程（含封面 / 视频）并加入班级 1
  - [x] 验收中修复：`PUBLIC_LINK_BASE_FOR_UI` 未定义、CSP 拦截 SRS HLS、香港 Nginx 重复 CORS 头、游客资源中心路由、`/api/media` 封面 404、登录页示例账号失效
  - [x] 验收：线上健康 0.4.0 / schemaVersion 1；引擎单测 12/12；部署静态预检通过；Playwright 实测教师资料 / 通知 / 直播、学员首页未读 / 班级直播与资源、公开直播 HLS `readyState=4`、游客资源中心 12 卡、手机 390px 零横向溢出；PlayEdu 学员登录 / 课程 / 视频签名 206；9 张 `hub-v040-*.png` 截图入库
- [x] **v1.0.0 总计划书收官：内容 / 学习闭环 / AI 导师 / 考试 / 课堂 / 作业 / 体验全量推进**（2026-12-30，见 `docs/v100-master-plan-acceptance.md`）：
  - [x] 内容与 2D 实验：第 3 课「过拟合与正则化」「TensorFlow.js 真实小模型」、第 5 课「RNN/LSTM/GRU」「Embedding 与位置编码」；100+ 术语表抽屉；基础课 20 题误解反馈；课程块图片/资料块
  - [x] 学习闭环与 AI 导师：错题本新题型 / 恢复 / 加权趋势；今日学习计划 `#/review`；记忆历史快照；AI 错题分级讲解、针对性练习、班级资料 RAG（pdfjs-dist / mammoth / MiniSearch）、导出与收藏
  - [x] 考试与课堂：多知识点/难度抽题、切屏阈值自动交卷与全屏/复制粘贴/离线监测、题序打乱、代码查重；SRS DVR 直播回放、课堂 AI 复盘、投屏历史场次、白板 PNG 导出
  - [x] 作业与体验：提交历史 / Rubric / ZIP 打包 / AI 批改建议 / 附件扫描配额与 kkFileView 预览；Ctrl+K 全局搜索、通知中心、安卓版本检测、备份校验脚本
  - [x] 验收：服务端单测 35/35、AI 12/12；生产 Playwright 30/30（桌面 + 手机 390 零报错无溢出）；11 张 v1.0.0 截图；`docs/ecosystem-decisions.md` / `docs/licenses.md`
- [x] **v0.25.0「去伪 3D，2D 优先」：基础课和常规实验不上 3D，知识星图保留但可选**（2026-12-30，见 `docs/v025-2d-first-acceptance.md`）：
  - [x] 课程中心：删除 Three.js 3D 神经网络球 `hero-orb.js`；首屏改内联 2D SVG 神经网络示意图 +「读一节 → 动手实验 → 自测巩固」三步路径
  - [x] 深度学习 7 节课：删除每节顶部 3D 动态剧场 `dl-scenes.js`，只留 2D 交互实验室头部与 2D 实验室；Transformer 矩阵 / 层数 / 采样、TinyCNN 等 2D 功能全部保留
  - [x] 知识星图：保留 3D 但默认不自动旋转；三处星图（课程 / 我的分析 / 教师分析）新增「▤ 2D 列表 / ✦ 3D 星图」切换、2D 点选同步详情与高亮、搜索过滤、`≤640px` 手机默认 2D；AI 导师图谱新增 2D/3D 切换（手机默认 2D）
  - [x] 清理：删 `hero-orb.js` / `dl-scenes.js` 与约 11KB 死 CSS；SW `studyflow-v0.25.0-1` 移除旧预缓存；版本统一 `0.25.0`
  - [x] 验收：service 单测 25 / 25、AI 引擎 12 / 12；生产真实域名 Playwright 55 / 55（桌面学员 / 教师 / 手机 390×844 零 pageerror / 零 console error / 无 5xx）；11 张实拍 WebP 入库 `docs/screenshots/v25/`；三端 main + tag `v0.25.0`
- [x] **v0.24.0 全量吸收第二轮：边界项逐条做掉，仍只多不少**（2026-12-30，见 `docs/v024-superset-acceptance.md`）：
  - [x] Transformer：2D 实验新增全句 5×5 注意力矩阵热力图（因果遮罩）、堆叠层数 1–3、自回归采样序列（按温度 / top-k / top-p 采样并回填下一轮）；3D 阶段时间线可点击跳 2D 步骤
  - [x] CNN：新增 `dl-cnn.js` 真实 TinyCNN（双卷积 3×3 → ReLU → 2×2 最大池化 → 展平 18 → 全连接 4 类 → Softmax），第 4 课实时 4 类概率与两张池化特征图，涂画/图案切换即时重算
  - [x] MLP Playground：隐藏层数 1 / 2 / 3 与数据噪声 0 / 0.08 / 0.18 / 0.32，状态栏显示当前结构，TF.js 真实训练继续推进
  - [x] 知识追踪：Logistic-KT 7 维特征 + 70/30 时间切分评估（AUC / 准确率 / Brier），样本不足也返回协议与原因；AI 记忆卡显示评估行
  - [x] Notebook：Markdown 单元（marked + DOMPurify 实时渲染）与标准 `.ipynb`（nbformat 4.5）导出 / 导入，保留代码输出、执行计数与语言
  - [x] 教师课程块：新增 `quiz` 块（题干 / 2–6 选项 / 正确答案 / 解析），学员端可作答并得到对错与解析；修复未知课程 id 被默认课程兜底的 bug（严格 400）
  - [x] 课堂竞赛：支持单选 / 多选 / 判断（多选集合完全一致才得分），选项位掩码存 `option_idx`；学员端返回最近一场，结束后仍保留总分与榜单
  - [x] 分组讨论室：新表 `integration_breakout` / `integration_breakout_message`，基于最近随机分组，教师设话题与时长、监控所有组并逐组回复、结束保留；学员只进本组发组内消息；班级页「课堂互动」新增二级导航「分组讨论」
  - [x] 知识星图：三处工具栏新增「拖动节点」模式，射线拾取 + 相机平面移动 + 光环/连线实时重建；修复分组讨论窄列按钮竖排、TinyCNN 面板过窄溢出、知识追踪评估无协议字段
  - [x] 版本统一 `0.24.0`；SW `studyflow-v0.24.0-1`（69 条预缓存，新增 `/dl-cnn.js`、`/notebook-format.js`）；新增 2 张表，无新 npm 依赖
  - [x] 验收：integration 单测 25 / 25、AI 引擎 12 / 12；生产真实域名 Playwright 69 / 69（桌面学员 / 教师 / 手机 390×844）：注意力矩阵 / 3 层 / 采样 / 3D 跳转、TinyCNN、MLP 3 层噪声训练、知识追踪评估、Notebook Markdown 与 .ipynb、quiz 块答题、竞赛多选与结束回看、分组讨论全流程、星图拖拽、手机四页零溢出、全程零 pageerror / 零 console error / 无 5xx；18 张实拍 WebP 入库 `docs/screenshots/v24/`；验收数据已清理；三端 main + tag `v0.24.0`
- [x] **v0.23.0 全量吸收：只能比 13 个开源参考多，不能比他们少**（2026-12-30，见 `docs/v023-superset-acceptance.md`）：
  - [x] **Transformer 全链路（Transformer Explainer / LLM Visualization）**：`dl-attention.js` 新增 2 头多头注意力、残差 + LayerNorm、FFN 4→6→4、下一词 logits 与真实 temperature / top-k / top-p 采样；第 5 课新增「Transformer 块 · 全链路」6 步实验（默认「垫子」→「上」49.6%，T=0.5 升至 77.5%）；3D 场景新增嵌入/多头注意力/残差+LN/FFN/残差+LN/下一词 3D 层块与 6 步阶段时间线，与 2D 步骤 / query / 因果掩码同步
  - [x] **CNN 钻取（CNN Explainer）**：点击任意输出像素展开 3×3 逐项乘积手算表（输入 × 核、Σ、ReLU）；新增 ReLU 激活热力图与 2×2 最大池化对照视图
  - [x] **MLP Playground 补齐（TensorFlow Playground）**：工具箱 MLP 训练场新增双螺旋、双高斯数据集，5 个输入特征开关（x₁/x₂/x₁²/x₂²/x₁x₂）、L2 正则、batch size（16/32/64/全量）、训练/测试双损失曲线与测试准确率
  - [x] **知识追踪 + 掌握路径 + 自测提示（DeepTutor / pyKT / Oppia）**：新增 `knowledge-tracing.js`（BKT-Lite：贝叶斯知识追踪 + 时间遗忘 + 难度微调，预测掌握度/下一题正确率/置信度/复习到期日/推荐队列）与 `mastery-path.js`（先修检查、1/3/7 天间隔复习、模块综合检查、记忆/概念/流程/设计四类证据标准）；新增 `/api/student/knowledge-tracing`、`/api/student/mastery-path`、教师知识追踪接口；AI 页「掌握路径」「知识追踪」卡片，AI 上下文自动注入；14 道深度学习自测题补 2 级渐进提示 `hints` 与「给一个提示」按钮
  - [x] **多单元格 Notebook（JupyterLite）**：新增 `notebook-lab.js`，第 6 课嵌入 Notebook：增删/上下移单元、单步 / 运行全部、执行计数、输出保存到本地、重置样例；走沙箱支持 Python（含 NumPy）/ JavaScript / C / C++
  - [x] **教师课程块编辑器与版本历史（LearnHouse 思路，原创实现）**：新增 `course-blocks.js` 与 `integration_course_block` / `integration_course_block_version` 表；5 类块（标题/段落/要点/提示/代码）、发布版本历史与一键恢复；教师端 `#/teacher/course-editor` 页面；学员课时页正文后展示已发布补充块，代码块可复制 / 沙箱运行；无 AGPL 代码复制
  - [x] **课堂互动补齐（BigBlueButton / ClassQuiz）**：新增共享白板（Canvas 绘制、颜色/粗细、撤销/清空、自动保存、约 4.5 秒同步）、举手队列（学员举手 + 问题说明，教师回应）、课堂知识竞赛（从随堂测验抽题、每题倒计时 10–60 秒、答对 100 + 速度分最高 50、实时排行榜、结束保留历史）；挂入班级「课堂互动」二级导航并支持深链
  - [x] **知识星图（3d-force-graph）**：`tutor-3d.js` 新增星盘 / 力导向布局切换（确定性弹簧-斥力 220 轮）、知识点搜索并聚焦（相机对准节点）、重置视角回原点；课程星图 / 学员学习分析 / 教师班级分析三处接入
  - [x] 版本统一 `0.23.0`（integration/server、ai-engine、ENGINE_VERSION、引擎测试）；SW `studyflow-v0.23.0-1`（67 条预缓存，新增 `/notebook-lab.js` / `/classroom-extras.js`）；新增 6 张 `integration_*` 表，无新 npm 依赖；新增后端单测 `knowledge-tracing.test.js`（4 项）、`course-blocks.test.js`（2 项）
  - [x] 验收：integration 单测 18 / 18、AI 引擎 12 / 12；生产真实域名 Playwright 59 / 59（AI 掌握路径/知识追踪、自测提示、CNN 钻取、Transformer 全链路与 3D 时间线、Notebook 沙箱运行、MLP 特征/测试集、星图力导向/搜索、课程块编辑/版本/沙箱运行、白板同步/举手/竞赛、手机四页零溢出、零 pageerror / 零 console error）；16 张实拍 WebP 入库 `docs/screenshots/v23/`；验收测试数据已清理；三端 main + tag `v0.23.0` 同步
- [x] **v0.22.0 开源对标学习：逐个克隆 13 个参考项目并吸收整改**（2026-12-30，见 `docs/v022-open-source-learning.md`）：
  - [x] 按 `docs/v022-open-source-learning-plan.md` 把 DeepTutor / Oppia / Transformer Explainer / CNN Explainer / TensorFlow Playground / llm-viz / TensorSpace / 3d-force-graph / pyKT / LearnHouse / JupyterLite / ClassQuiz / BigBlueButton 逐个浅克隆到仓库外 `_open-source-refs/`，逐项核对许可证并产出 `docs/v022-open-source-benchmark.md`（实际读过的文件、吸收 / 不吸收理由）
  - [x] **AI 导师长期学习记忆（DeepTutor 启发）**：新增 `learner-memory.js` 把课程进度 / 知识点测评 / 错题本 / 下一步整理成 L1 证据 / L2 事实 / L3 综合（每条带证据引用与深链，禁用绝对化措辞）；新增 `GET /api/assistant/memory`（学员本人 / 教师按班级查看，`refresh=1` 强制重建）；上下文注入「导师长期记忆」块；AI 页新增「导师记忆」卡片（掌握摘要、薄弱知识点 / 最近错题、3 个深链动作、展开 L1 证据、重建记忆）；错题本支持 `?kp=` / `?status=pending` 深链
  - [x] **课程自测误解分支反馈（Oppia 启发）**：深度学习 7 课 14 道自测题全部补齐 `optionFeedback`；答错先展示该选项的误解反馈并禁用该选项，可重试 / 主动看完整解析，最终答对才记入学习分析；其他课程无反馈时保持原行为
  - [x] **注意力 / Transformer 五步交互（Transformer Explainer 启发）**：新增 `dl-attention.js`（5 词 4 维教学向量的真实 Q/K/V → 缩放点积 → 因果掩码 → Softmax → 加权输出）；第 5 课注意力实验室升级为五步步骤条 + 上一步 / 下一步 / 自动播放 + 因果掩码 `−∞` 展示 + 点击 token 切换 query；2D 实验室与 3D 注意力光束共用真实权重，通过 `sf-attention-sync` 同步 query 与步骤字幕；手机端放大 token 文字并保持零横向溢出
  - [x] 版本统一 `0.22.0`（integration/server、ai-engine、ENGINE_VERSION、引擎测试）；SW `studyflow-v0.22.0-3`（65 条预缓存，新增 `/dl-attention.js`）；无新增表 / 迁移 / 环境变量 / npm 依赖
  - [x] 验收：integration 单测 12 / 12、AI 引擎 12 / 12；生产真实域名 Playwright 43 / 43（桌面 / 手机：记忆卡片、自测反馈、注意力五步与 3D 联动、教师记忆 API、错题本深链、零 pageerror / 零 console error）；真实模型回答引用记忆（第 5 课 / 64% / RNN-LSTM，测试对话已删除）；6 张实拍 WebP 入库 `docs/screenshots/v22/`；三端 main + tag `v0.22.0` 同步
- [x] **v0.21.0 AI 导师课程知识库检索（RAG）与原文引用**（2026-12-29，见 `docs/v021-course-rag.md`）：
  - [x] 引入 MiniSearch 7.3.0（MIT）：把内置课程 4 门 / 118 个片段（导语 / 小节 / 本节要点 / 自测解析）建成全文索引；中文二元分词 + 英文与代码标识符子词切分 + 疑问词过滤 + 字段加权，支持 `反向传播`、`Self-Attention`、`zero_grad`、`Adam` 等检索
  - [x] 学员每次提问检索 1~3 段最相关课程原文注入 AI 导师上下文（整块 ≤1600 字，优先据此解释、不得编造）；追问（如「为什么？」）检索不到时沿用上一轮学员问题；聚焦知识点无命中时兜底本课导语 / 要点；AI 上下文上限 14000→15500，学员上下文截断 13500→15000
  - [x] SSE `meta.references` 实时下发引用并随助手消息 `meta.references` 落库；AI 回答下方展示「参考课程原文」卡片（第几课 / 小节 / 导语 / 本节要点 / 自测解析 + 干净摘要），旧对话无引用不受影响
  - [x] 引用卡片点击直达 `#/learn/<课程>/<课时>?sec=<锚点>`：课时页小节 / 要点 / 自测 / 导语带 `data-learn-anchor`，180ms + 900ms 两次即时定位，`.is-cited` 绿色边框 + 脉冲高亮；桌面 2~3 列、手机单列
  - [x] 版本统一 `0.21.0`（integration/server、ai-engine、ENGINE_VERSION、引擎测试）；SW `studyflow-v0.21.0-2`（64 条）；AI 引擎 `npm test` 改为直接执行 `node test/engine.test.js`，连续 5 次 12 / 12 稳定
  - [x] 验收：integration 课程检索单测 7 / 7；AI 引擎 12 / 12；本地端到端（引用 / 追问 / 锚点 / 手机零溢出）；线上真实模型 3 次实测（反向传播 3.47s、Adam 引用第 3 课 + 9 个 KaTeX 节点、追问沿用上一轮引用）；生产冒烟 `prod_v21_smoke.py` 10 / 10、v0.20 回归 12 / 12；3 张生产实拍 WebP 入库 `docs/screenshots/v21/`；三端 main + tag `v0.21.0` 同步
- [x] **v0.20.0 深度学习课程深造：KaTeX 公式 / 课程代码在线运行 / 3D Bloom 后处理**（2026-12-29，见 `docs/v020-study-deepening.md`）：
  - [x] KaTeX 0.19.4 接入（本地 vendor + 20 个 woff2 字体）：课程支持 `$…$` / `$$…$$`，AI 回答支持 `$…$` / `$$…$$` / `\(…\)` / `\[…\]` 四种格式且在 marked 解析前保护；用户气泡不再误渲染；深度学习核心课 15 处公式升级（MLP 前向、BCE / 交叉熵、链式法则、Adam、CNN 输出尺寸、Attention 等）
  - [x] 课程代码块新增「▶ 运行代码」：复用代码沙箱新增 `POST /api/learn/run-code` 与 `runCodePractice`，弹窗内 CodeMirror 编辑、Python / JavaScript / C / C++ 切换、标准输入、stdout / stderr / 耗时展示；登录守卫、20 次/分钟限频、缺重型依赖友好提示；生产容器安装 NumPy 2.5.5 并补单线程 BLAS env 修复 prlimit 下导入卡死
  - [x] Three.js r160 官方后处理接入：`sf-postfx.js` + `vendor/three-addons/`（EffectComposer / RenderPass / UnrealBloomPass / OutputPass），主页星云雕塑、星盘、7 节 3D 剧场桌面 Bloom；修补 UnrealBloomPass 叠加保留透明画布 alpha；手机端 0 addon 请求与原降级路径
  - [x] 版本统一 `0.20.0`（integration/server、ai-engine、ENGINE_VERSION、引擎测试）；SW 缓存 `studyflow-v0.20.0-1`（64 条预缓存，含 KaTeX 字体与 three-addons）
  - [x] 验收：AI 引擎单测 12 / 12；本地沙箱 / API / 浏览器回归通过；AI 公式真实模型实测 7 个 KaTeX 节点；线上 `/api/health` 0.20.0 / schemaVersion 1、AI 引擎 0.20.0；生产无拦截冒烟 12 / 12（公式、Bloom、在线运行 NumPy 294ms、stdin 42、手机零 addon 零溢出、零 pageerror）；SW 64 条缓存；7 张线上实拍 WebP 入库 `docs/screenshots/v20/`；三端 main + tag `v0.20.0` 同步
- [x] **v0.19.0 前端能力生态升级：TensorFlow.js / CodeMirror 6 / highlight.js / ECharts**（2026-12-29，见 `docs/v019-frontend-ecosystem.md`）：
  - [x] 深度学习工具箱 `dl-toolbox.js` 手写 MLP 前向 / 反向 / 优化器（约 138 行）替换为 TensorFlow.js 4.22.0：`tf.sequential` 两层隐藏层 + logits、`sigmoidCrossEntropy`、Adam / Momentum / SGD、真实决策边界与准确率；对 vendor 两处动态 `Function` 打 CSP 兼容补丁，保持严格 `script-src 'self'`
  - [x] CodeMirror 6 单文件包接入：学员正式考试编程题与教师题库参考答案 textarea 升级为带行号、历史、括号匹配、自动缩进、补全和 Tab 缩进的代码编辑器，隐藏 textarea 实时同步，弹窗 / 切页自动销毁
  - [x] highlight.js 11.13.0 接入课程 `.learn-code`、AI 回答 `pre.ai-code` 与代码复盘，亮暗主题各一套高亮令牌
  - [x] ECharts 6.1.0 + `charts.js` 新增学习分析图表：学员章节掌握雷达 / 知识点状态环形图，教师班级章节掌握率 / 学员进度对比；分析页跳转条新增「章节图表 / 班级图表」，手机 390px 适配
  - [x] 版本统一 `0.19.0`（integration/server、ai-engine、ENGINE_VERSION、引擎测试）；SW 缓存 `studyflow-v0.19.0-1`（30 条预缓存）；线上 `/api/health` 返回 0.19.0 / schemaVersion 1，AI 引擎 0.19.0
  - [x] 验收：AI 引擎单测 12 / 12；本地 API / 静态资源回归通过；线上无拦截冒烟 15 / 15（课程高亮 3 块 / 42 tokens、TFJS WebGL 训练、学员 / 教师双端图表、CodeMirror 同步、手机零横向溢出、零 pageerror）；SW 30 条缓存含 4 个新 vendor 与 `charts.js`；8 张线上实拍 WebP 入库 `docs/screenshots/v19/`；三端 main + tag `v0.19.0` 同步
- [x] **v0.18.0 全仓开源生态深挖与替换**（2026-12-29，见 `docs/v018-ecosystem-audit.md`）：
  - [x] 服务端：Express 4.21 → Express 5.3.0，AST 剥离 126 处手写 `asyncH` 包装并补空 body 兼容；multer 启用 `defParamCharset: 'utf8'` 删除 `decodeUploadName`；新增 `mime-types` 替两处手写 MIME 映射；新增 `nanoid` `customAlphabet` 替手写班级码 / 签到码
  - [x] AI 引擎：手写 `node:http` 路由与 `readJsonBody` → Express 5.3.0 + `express.json` + 统一错误中间件；接口、SSE、免费模型池与单测保持 12 / 12
  - [x] 前端：vendor Three.js r160 官方 `OrbitControls.js` 替 `tutor-3d.js` / `dl-scenes.js` 手写拖拽 / 缩放 / 双指 / 惯性；vendor `seedrandom` + `rand.js` 替 5 处手写 PRNG；vendor `escape-html` ESM 替 4 处重复转义；删除 868 行零引用旧 `star-map.js`，主页星球精简为 280 行 `hero-orb.js`
  - [x] 修复：软件渲染首帧时间戳早于 `performance.now()` 时 `dt` 为负，3D 星盘与剧场帧间隔统一钳到 ≥0
  - [x] 验收：AI 引擎单测 12 / 12；本地 hub API / 中文上传 / MIME / 附件下载 / 401 / 404 / 非法 JSON 回归通过；前端专项 39 / 39（3D 星盘 / OrbitControls 拖拽缩放点选 / 7 节 3D 剧场 / 手机触摸 / WebGL 降级 / MLP 工具箱 / 登录后 AI 导师 3D）；线上 0.18.0 / schemaVersion 1、生产真实域名冒烟 32 / 32；3 张线上截图入库 `docs/screenshots/v18/`；三端 main + tag `v0.18.0` 同步
- [x] **v0.17.0 多级导航与可跳转入口**（2026-12-28，见 `docs/v017-navigation.md`）：
  - [x] 班级页多级导航：学员 / 教师班级页三个一级分栏下新增吸顶可横滑二级分区导航，按 `data-panel-section` 只显示当前分区卡片；学员 3 栏 14 个分区、教师 3 栏 19 个分区；各分栏独立记忆当前分区，支持键盘左右方向键与 `?tab=&sec=` URL 同步；旧 `?focus=` 深链兼容并自动改写清理
  - [x] 可跳转入口：班级概览卡（学员 4 张 / 教师 3 张可跳卡 + 待批改两条直达）、课程封面整块、测验 / 考试 / 作业标题、学员姓名（打开学情抽屉：综合分 / 任务点 / 签到 / 考试均分 / 学情判断 / 下一步 / 3D 画像 / 提醒）、面包屑返回
  - [x] 首页转化：学员首页 4 张统计卡、班级卡整卡（含键盘 Enter / Space）、待完成测验 / 作业 / 考试每条独立直达、提醒 / 群聊 / 通知里的班级名直达对应分区；教师首页课程卡整卡进入课堂、备课步骤与 7 个工具链接指向具体 `sec=`
  - [x] 分析页分区导航：学员 / 教师分析页新增页内跳转条（星图 / 下一步或薄弱点 / 课程进度或学员画像），4 张统计卡可点（链接或滚动定位）；教师分析页支持 `#/analysis?class=` 指定班级并随下拉同步 URL；新增 `obsStatCardsHtml` 链接 / 跳转能力与 `bindObsJumpNav`
  - [x] 修复：学员班级页漏调 `mountPanelSections(studentSections)` 导致无二级导航；`syncHash` 对已含 `#` 的 `baseHash` 重复拼接导致 `##/student/class/1` 双井号；面包屑选择器 `.nav.page-crumbs` 与实际 `.page-crumbs` 不匹配导致手机端换行
  - [x] 样式：v0.17 样式段覆盖二级导航（触控 ≥40px）、可点卡片悬停 / 焦点态、首页横幅条目列表、学情抽屉桌面 4 格 / 手机 2 格、分析页亮暗主题、手机端面包屑单行省略；全页零横向溢出
  - [x] 版本统一 `0.17.0`（integration/server、ai-engine、ENGINE_VERSION、引擎测试）；SW 缓存升级 `studyflow-v0.17.0-1`；线上 `/api/health` 返回 0.17.0 / schemaVersion 1
  - [x] 验收：v0.17 专项 Playwright 65 / 65（学员 / 教师 × 桌面 1440×900 / 手机 390×844，含旧深链映射、学情抽屉、分析跳转、分区切换、无 JS 报错）；AI 引擎单测 12 / 12；6 张 WebP 截图入库 `docs/screenshots/v17/`；三端 main + tag `v0.17.0` 推送核对一致
- [x] **v0.16.0 细节打磨、体验优化与 bug 修复**（2026-12-28，见 `docs/v016-polish.md`）：
  - [x] 全站按游客 / 学员 / 教师 × 桌面 1440×960 / 手机 390×844 × 亮暗主题多轮巡检，真实操作课程、3D 剧场、AI 导师、工具箱、资源中心、班级页、登录与账号抽屉；实测确认班级 1 测验 / 考试 / 作业均为 0，不写测试数据污染生产
  - [x] 手机登录首屏不再被宣传区占满：隐藏卖点与长引导，提交按钮进入首屏 `y≈492px`；登录提交改为「正在登录…」、失败恢复、「错误提示」可被读屏播报、输入框补 `autocomplete`；新增 `loginTargetFor`，从 `#/analysis`、`#/assistant?...`、`#/learn...` 等深链登录后回到原目标
  - [x] 修复班级课程封面标题被裁切：`object-position: center 40%`、教师封面 96→124px、标题两行截断，学员 / 教师桌面手机均完整显示封面标题与副标题
  - [x] 32 处形似加载转圈的 `◌` 空态替换为静态 `.empty-mark` 空列表图标（亮暗主题适配）；手机课程页 meta 与资料元信息去掉换行后的悬空「·」，长文件名不溢出
  - [x] 小字与触控目标升级：知识点 / 关系 / 工具 chip、3D 剧场标签 / 图例 / 播报 / 按钮、AI 导师 3D 标签与按钮、代码复制、教师手机头部 / 复制 / 快捷问法 / 移除学员、资料徽标与删除、CNN 输出格与混淆矩阵指标等；手机端主要按钮 ≥40px，复查页面无 <11px 文本
  - [x] 教师课程资料上传从浏览器英文「Choose File / No file chosen」改为中文「＋ 选择资料文件」+ 文件名 / 大小显示，前端拦截 >10MB，提交显示「上传中…」；删除资料按钮手机端 40px
  - [x] 切夜间 / 日间主题保留滚动位置（第 2 课 1200px → 1200px）；工具箱 `getMlpState` 改为真实闭包状态（离页清理后准确为停止），显存公式去重，补齐代码样式
  - [x] 版本统一 `0.16.0`（integration/server、ai-engine、ENGINE_VERSION、引擎测试）；SW 缓存升级 `studyflow-v0.16.0-1`；线上 `/api/health` 返回 0.16.0 / schemaVersion 1
  - [x] 验收：v0.16 专项 Playwright 44 / 44、手机 390px 全角色巡检 OK、桌面残余微小文本复查清零、AI 引擎单测 12 / 12；6 张 WebP 截图入库 `docs/screenshots/v16/`；三端 main + tag `v0.16.0` 推送核对一致
- [x] **v0.15.0 深度学习课程完善与配套工具箱**（2026-12-28，见 `docs/v015-deep-learning-toolbox.md`）：
  - [x] 7 节深度学习核心课全面加深（约 72 → 107 分钟）：小节 16 → 37、代码 7 → 16 段（约 7,500 字符）、工具提示 13 条；每节新增「本课工具」标签与工具箱入口；仍保持 7 节 / 15 知识点 / 18 边 / 每节 2 道自测，不改变云端进度口径
  - [x] 工具实战覆盖：Python 虚拟环境 + CPU 版 PyTorch 起步、autograd + 中心差分梯度验算、AdamW + CosineAnnealingLR + 梯度裁剪、torchvision + torchinfo 形状核对、Embedding + MultiheadAttention 因果 mask + Transformers 微调骨架、完整 Fashion-MNIST 训练脚本 + TensorBoard + AMP / profiler、scikit-learn 混淆矩阵 + ONNX 导出 + Gradio 演示
  - [x] 新增 `integration/web/dl-toolbox.js` 与 `#/learn/deep-learning/toolbox` 页：① MLP 二分类训练场（真实手写两层隐藏层前向 / 反向 / Adam·Momentum·SGD，双月 / 同心圆 / 异或数据集，实时决策边界、损失曲线与指标，开始 / 暂停 / 继续 / 重置）② 层形状与参数量计算器（Linear / Conv2d / MultiheadAttention，中文校验与公式）③ 训练显存估算器（FP32 / AMP、AdamW / SGD、激活缓存、余量与显存档位建议）④ 10 件常用工具速查（可折叠 + 一键复制）
  - [x] 阅读器支持 `codeLabel`、`note` 工具提示框、`tools` 标签与内联加粗渲染；课程页新增工具箱入口按钮与入口卡；默认亮色 + 夜间主题；390px 手机端画布 / 表单 / 速查卡单列适配、无横向溢出
  - [x] 版本统一 0.15.0（integration/server、ai-engine）；SW 缓存升级 `studyflow-v0.15.0-1` 并预缓存 `/dl-toolbox.js`
  - [x] 验收：线上健康 0.15.0 / schemaVersion 1；Playwright 82 / 82（课程数据、首页 / 课程页、4 个工具全部交互、MLP 真实训练与离屏清理、形状 / 显存计算、剪贴板复制、7 节课巡检、亮 / 暗主题、390px 手机、登录态星图 / AI 导师回归、零 pageerror）；AI 引擎单测 12 / 12；13 张 WebP 截图入库 `docs/screenshots/v15/`
- [x] **v0.14.0 全站统一 3D 知识星盘与离屏渲染优化**（2026-12-28，见 `docs/v014-unified-3d-star-map.md`）：
  - [x] 新增 `mountUnifiedStarMap`：课程知识星图、我的学习分析、教师班级分析统一复用新版 15 种造型 3D 星盘引擎；亮色页面 + 深青观测窗；继续复用原有大号外部控制条（自动旋转 / 放大 / 缩小 / 重置），节点点击与侧栏关联跳转 `selectSilent` 正常联动
  - [x] `tutor-3d.js` 补充 `showChrome`、`selectSilent`、`getAutoRotate` 兼容接口；WebGL 不可用时保留原 2D 节点兜底；渲染前统一 `disposeTutor3d()` 清理
  - [x] 性能与细节：`tutor-3d.js` 与 `dl-scenes.js` 接入 `IntersectionObserver` 离屏暂停 / 回屏恢复；星盘焦点标签 `innerHTML` 按内容缓存，不再每帧重写
  - [x] 版本统一 0.14.0；SW 缓存升级 `studyflow-v0.14.0-1`；Playwright v0.14 端到端 44 / 44（课程 / 分析 / 教师 / 导师 / 课时 / 手机 / WebGL 降级）、AI 引擎单测 12 / 12；5 张 WebP 截图入库 `docs/screenshots/v14/`
- [x] **v0.13.0 分章节 3D 知识星盘与 7 节 3D 动态剧场**（2026-12-27，见 `docs/v013-3d-archetypes-scenes.md`）：
  - [x] 新增 `integration/web/tutor-3d-models.js`：15 个知识点 15 种真实 3D 造型（神经元树突 / 多层感知机 / 损失曲面 / 反向传播弧 / 梯度螺旋 / 优化器陀螺 / 正则化笼 / 卷积网格 / CNN 金字塔 / 序列链环 / 注意力射线 / 训练循环 / 数据管道 / 混淆矩阵 / 部署舱）；核心晶体轮廓与颜色按掌握状态，外环与结构件按章节配色；标签与 tooltip 显示造型名；透明拾取球避免节点遮挡误触
  - [x] 新增 `integration/web/dl-scenes.js`：每节深度学习课一个真实 WebGL 3D 动态剧场（本地 Three.js）：MLP 前向传播、损失与反向传播、优化器山谷、CNN 卷积扫描、注意力光束、训练循环流水线、混淆矩阵与阈值；含 HTML 跟随标签、图例、动态播报、拖动旋转、暂停/播放、重置视角；保留原 v0.9 的 7 个 2D 交互实验室
  - [x] 3D 剧场深青观测窗与页面亮色主题协调；相机按宽高比自适应；`prefers-reduced-motion` 默认暂停；离页/切课释放 WebGL 与 RAF；WebGL 不可用时显示降级提示并保留下方 2D 实验室
  - [x] 版本统一 0.13.0；SW 缓存升级 `studyflow-v0.13.0-1` 并预缓存 `/tutor-3d-models.js`、`/dl-scenes.js`；Playwright v0.13 端到端 118 / 118（桌面 / 手机 / WebGL 降级）、AI 引擎单测 12 / 12；14 张 WebP 截图入库 `docs/screenshots/v13/`
- [x] **v0.12.0 AI 学习导师 3D 知识星盘**（2026-12-27，见 `docs/v012-3d-knowledge-constellation.md`）：
  - [x] 新增 `integration/web/tutor-3d.js`：本地 Three.js r160 真实 3D 星盘，15 节点按 3D 螺旋排布，18 条先修关系为发光弧线 + 流动光脉；切面晶体节点 + clearcoat 环境反射 + 状态光晕 + 环绕星轨 + 3 层虚线轨道 + 星尘粒子 + PMREM 环境贴图
  - [x] 深青「3D 星盘观测窗」：页面整体仍是默认亮色，星盘舞台复用深空星云贴图 + 深青暗角，让翡翠绿 / 琥珀 / 雾蓝发光晶体和琥珀选中双环有足够对比；桌面 360px 高、手机 322px 高
  - [x] 完整交互：拖动旋转、滚轮 / 双指缩放、悬停 tooltip、点击节点聚焦并同步「建议从这里开始」卡片 / 焦点标签 / 折叠摘要（不重挂 WebGL）；放大 / 缩小 / 重置 / 自动旋转按钮；收起 / 展开、切换班级、离页释放 WebGL；WebGL 不可用时降级为 15 节点可点 2D SVG
  - [x] 移动端适配：1 指旋转 / 2 指缩放 / 点节点；相机按宽高比自适应、15 节点全部在安全区、焦点标签边界夹取、390px 零横向溢出
  - [x] 版本统一 0.12.0；SW 缓存升级 `studyflow-v0.12.0-1` 并预缓存 `/tutor-3d.js`；Playwright v0.12 端到端 53 / 53（桌面 / 手机 / WebGL 降级）、AI 引擎单测 12 / 12；7 张 `docs/screenshots/v12/` 实拍入库
- [x] **v0.11.0 AI 学习导师：教师配置 + 知识图谱分步带学**（2026-12-27，见 `docs/v011-ai-learning-tutor.md`）：
  - [x] 新增 `integration/server/src/tutor.js`：安全沙箱读取 `builtin-courses.js` 单一数据源；按与前端同口径计算课时 / 自测 / 15 节点三态掌握、先修关系、弱项队列与建议起点；其他 3 门课自动生成课时递进图
  - [x] 新增 `integration_ai_teaching_config` 表与 `GET/PUT /api/teacher/classes/:id/ai-config`、`GET /api/assistant/tutor`：教师班级页新增配置卡（启用 / 课程 / 引导式·讲解式·训练式 / 角色口吻 / 教学重点 / 欢迎语 / 最多 4 条推荐开场问题），学员 403 越权拦截，非法输入中文 400；班级 1 已保存真实演示配置
  - [x] 学员 `#/assistant` 升级「AI 学习导师」：15 节点知识图谱 SVG（短标签清晰、三态着色、先修箭头、点击切换聚焦）+ 课时 / 自测 / 掌握统计 + 建议下一步 + 老师配置标签 + 推荐开场问题；支持收起图谱 / 展开 / 开始对话、手机图谱区横滑提示；课程中心、课时页、3D 星图节点、学习分析入口全部带 `tutor=1&node=...` 深链
  - [x] 学员对话上下文注入教师配置 + 知识图谱掌握 + 本轮聚焦 + 逐轮带学规则；引擎新增带学模式（引导式先问后讲、一次一小步、答对推进、答错补缺失步骤、先修优先），平台上下文上限 8000→14000；`focusNode` 随消息提交
  - [x] 真实模型两轮联调通过：第 1 轮从 RNN/LSTM 切入只问一个隐藏状态问题（304 字），学生回答后先具体肯定再推进到长序列遗忘 / LSTM 的单个问题（443 字）；`meta` 与事件 model 不同属免费模型池轮换
  - [x] 版本统一 0.11.0；SW 缓存升级 `studyflow-v0.11.0-1`；接口 17 / 17、Playwright v0.11 35 / 35、v0.10 回归 50 / 50、v0.9 回归 50 / 50、引擎单测 12 / 12；8 张 `docs/screenshots/v11/` 实拍入库
- [x] **v0.10.0 默认亮色「晨光天文台」主题与移动端适配**（2026-12-27，见 `docs/v010-default-light-mobile.md`）：
  - [x] 首次访问默认亮色：新增晨光星云贴图 `assets/nebula-light.webp`；课程中心 / 3D 星图 / 课时阅读器 / 7 个交互实验室 / 学员教师分析全部切换为亮色高对比样式；登录页与工作台保持原纸面主题
  - [x] 保留夜间模式：顶栏与公开页新增「☾ 夜间 / ☀ 日间」一键切换（`localStorage` 记忆、刷新保持，切回自动重挂 WebGL）；`star-map.js` 用 `themePalette(THREE)` 切换明暗配色与混合模式，`dl-viz.js` Canvas / 内联色同步按主题取色
  - [x] 移动端：公开学习页底部 3 项导航（课程中心 / 资源中心 / 登录）、登录态底部 4 项导航（课程 / 分析 / AI 助手 / 资源）、资源中心移动导航保留；登录态顶栏手机端收成头像，桌面端导航强制单行，窄屏自动收起外部入口
  - [x] 版本统一 0.10.0；SW 缓存升级 `studyflow-v0.10.0-1` 并预缓存 `/assets/nebula-light.webp`
  - [x] 验收：线上健康 0.10.0；公网 Playwright v0.10 默认亮色 + 移动端 50 / 50、亮色 3D 星图交互 9 / 9、v0.9 实验回归 50 / 50、引擎单测 12 / 12；14 张 `docs/screenshots/v10/` 实拍截图入库
- [x] **v0.9.0 深度学习核心课 · 7 个交互可视化实验室**（2026-12-27，见 `docs/v090-dl-visual-labs.md`）：
  - [x] 新增 `integration/web/dl-viz.js`：7 节课各内嵌一个可动手操作的实验——① 神经元与激活函数（拖动输入、切 ReLU/Sigmoid/Tanh、看隐藏层与概率）② 损失函数与反向传播（logit / 标签 / 学习率、交叉熵曲线、单步梯度下降）③ 优化器对比（Canvas 损失山谷，SGD / Momentum / Adam 同步轨迹、暂停 / 单步 / 重置）④ CNN 卷积实验室（7×7 可涂画输入、卷积核 / 步幅 / 补零、特征图联动、窗口扫描）⑤ 注意力热力图（点词作 query、弧线粗细、权重条、因果掩码）⑥ 训练循环模拟器（lr / batch / epoch、训练验证损失曲线、四步循环高亮、开始 / 暂停 / 单步）⑦ 混淆矩阵与阈值（阈值滑块、TP/FN/FP/TN、Precision / Recall / F1、最佳 F1 按钮）
  - [x] 课时阅读器标题与正文之间插入「交互可视化实验室」玻璃卡，全部沿用深墨绿天文台主题与大字号；课程页新增「7 个可以动手拖的实验」入口条、课程目录每行标注「交互实验」、课程元信息显示 7 个交互可视化
  - [x] 纯原生 SVG / Canvas / HTML 交互，无新增外部依赖；Canvas DPR 上限 2×；`disposeDeepViz()` 在切页 / 重绘时清理计时器、RAF、监听器；手机 390px 零横向溢出，CNN 实验手机端改为上下排布大触控网格
  - [x] 版本统一 0.9.0；SW 缓存升级 `studyflow-v0.9.0-1` 并预缓存 `/dl-viz.js`
  - [x] 验收：线上健康 0.9.0；公网 Playwright 50 / 50 通过（7 个实验真实操作、梯度步损失下降、优化器暂停 / 单步、CNN 核 / 步幅 / 补零 / 涂画 / 扫描、注意力点词 / 因果掩码、训练曲线与暂停、混淆矩阵 9/1/1/9→阈值 0.8 与最佳 F1≥90%、手机 7 节实验页零溢出、pageerror 0）；引擎单测 12 / 12；8 张 `hub-v090-*.png` 实拍截图入库
- [x] **v0.8.0 真实 WebGL 3D 知识星图与深墨绿夜间天文台视觉**（2026-12-27，见 `docs/v080-3d-star-map-observatory.md`）：
  - [x] 先产出四张高保真示意图（`docs/design/mockups-v080/`：知识星图、学习分析、课程中心、手机星图），经确认后按图实装真实 WebGL，不用示意图冒充线上效果
  - [x] 新增本地 vendor `vendor/three.module.min.js`（Three.js r160 MIT）+ `star-map.js`：真实 3D 球形知识点节点、曲线先修连线与流动微光、轨道环、星尘粒子、选中双环与悬浮标签；支持拖动旋转 / 滚轮与双指缩放 / 真实 Raycaster 点击 / 悬停 tooltip / 自动旋转 / 放大缩小 / 重置视角；切页自动 dispose 释放 WebGL 上下文
  - [x] 按用户建议生成无文字星云贴图 `assets/nebula-bg.webp` 作为背景资产，课程中心 3D 神经网络主视觉与星图舞台真实 WebGL 渲染；WebGL 禁用时回退为可点击知识点列表 / CSS 发光球
  - [x] 课程中心 `#/learn` 重做为夜间天文台：3D 神经网络星云主视觉 + 大标题 + 玻璃课程列表 + AI 助教玻璃面板；课程详情 `#/learn/deep-learning` 左进度卡 + 中 3D 星图 + 右节点详情卡 + 深色课程目录；课时阅读器同步深空玻璃风格与大字号
  - [x] 学员 / 教师学习分析 `#/analysis` 3D 化：大数字玻璃统计卡 + 个人 / 班级 3D 知识星图（按真实掌握状态 / 班级掌握人数着色）+ 点击节点联动详情与 AI 教学建议 + 学员画像卡片
  - [x] 版本统一 0.8.0；SW 缓存升级 `studyflow-v0.8.0-1`，预缓存 `star-map.js`、`three.module.min.js`、`nebula-bg.webp`
  - [x] 验收：线上健康 0.8.0；公网 Playwright 真实 WebGL 验收 47 / 47 通过（含真实鼠标点击 3D 节点射线命中、拖动旋转、滚轮缩放、重置视角、课时跳转、手机 390px 点击 3D 节点与零横向溢出、学员 / 教师分析、无 pageerror）；WebGL 禁用回退与 SW 预缓存单独验证；引擎单测 12 / 12；6 张 `hub-v080-*.png` 实拍截图入库
- [x] **v0.7.0 深度学习核心课、知识图谱与用户分析**（2026-12-27，见 `docs/v070-deep-learning-graph-analysis.md`）：
  - [x] 新增「深度学习核心课：从感知机到 Transformer」7 节（感知机与 MLP / 损失与反向传播 / 优化器与正则化 / CNN / RNN·LSTM·注意力 / PyTorch 训练流程 / 图像分类项目落地），共 15 个知识点、18 条关联边；内置课程中心变为 4 门 17 节
  - [x] 交互式 SVG 知识图谱：课程页 / 个人画像 / 教师班级图谱共用渲染，节点三态（已掌握 / 学习中 / 未开始）、点节点直达课时、先修与关联箭头、悬停与键盘焦点提示、手机端卡片内横向滚动零页面溢出
  - [x] 学员学习分析 `#/analysis`：课时进度、自测正确率、知识点掌握、我的知识图谱、下一步建议、薄弱知识点、其他课程进度、AI 补弱计划预填
  - [x] 教师班级用户分析 `#/analysis`：班级选择、班级统计卡、班级知识图谱掌握着色、班级薄弱点 Top4、每位学员画像卡片（深度学习进度 / 正确率 / 知识点 / 自动学习建议 / 最近同步 / 原有班级综合学情）与 AI 班级补弱建议
  - [x] 新增 `integration_builtin_progress` 自动建表与 `GET/POST /api/learn/progress`、`GET /api/learn/profile`、`GET /api/teacher/classes/:id/learning-analysis`；登录学员进度自动同步云端，新设备登录自动合并恢复，教师端可查看班级真实进度
  - [x] 入口：顶栏「学习分析」、内置课程首页分析按钮、学员快捷入口、教师侧栏与手机账号抽屉；登录页文案更新为 4 门 17 节
  - [x] 版本统一 0.7.0（integration/server、ai-engine、引擎常量与测试）；PWA 缓存升级 `studyflow-v0.7.0-2` 并预缓存课程模块 / app.js / app.css
  - [x] 验收：线上健康 0.7.0 / schemaVersion 1；公网 Playwright 40 / 40 通过（游客图谱交互与自测掌握、学员云端恢复与画像、教师班级分析、390px 双端零横向溢出、业务 JS 零错误）；接口边界 401 / 400 / 403 / 404 实测；引擎单测 12 / 12；Service Worker 单独验证激活并缓存课程模块；6 张 `hub-v070-*.png` 截图入库
- [x] **v0.6.0 内置课程中心：打开网站 / App 就有真正能学的内容**（2026-12-26，见 `docs/v060-builtin-courses.md`）：
  - [x] 新增 `integration/web/builtin-courses.js`：3 门原创短课 10 节（Python 零基础起步 4 节 / 用 AI 学会学习 3 节 / 数据分析第一课 3 节），每节含正文、代码示例、关键点与 2 道即时自测
  - [x] 新增公开学习路由 `#/learn`、`#/learn/<courseId>`、`#/learn/<courseId>/<lessonIndex>`；游客无需登录可直接学习，登录用户按账号保存进度；登录页、全局顶栏、教师侧栏 / 账号抽屉、学员快捷入口均加入口
  - [x] 阅读器支持代码复制、自测即时判分与解析、上一节 / 下一节、完成标记与续学；登录后可「问 AI 助教这一课」自动带入课程名 / 关键点
  - [x] PWA 缓存升级 `studyflow-v0.6.0-1` 并预缓存 `builtin-courses.js`；manifest 增加内置课程快捷方式
  - [x] 验收：线上健康 0.6.0 / schemaVersion 1；Playwright 公网验收 27 / 27 通过；390px 游客首页与阅读器零横向溢出；业务 JS 零报错；Service Worker 单独验证激活且缓存含课程模块；引擎单测 12 / 12；4 张 `hub-v060-*.png` 截图入库
- [x] **v0.5.0 班级群聊、未读提醒、资源中心筛选与 PWA 离线壳**（2026-12-26，见 `docs/v050-chat-pwa-resources.md`）：
  - [x] 新增 `integration_chat_message` / `integration_chat_read`，师生共用班级群聊 API 与已读游标；按班级归属 / 成员身份鉴权，空消息 / 超 1000 字 / 越权分别返回 400 / 401 / 403
  - [x] 教师班级页、学员班级页新增「班级群聊」卡片：消息气泡区分本人与教师、Ctrl/⌘+Enter 发送、3 秒轮询、隐藏页签不轮询不写已读；支持 `?tab=interact&focus=chat` 直达
  - [x] 未读提醒：教师首页课程卡「班级群聊有 N 条新消息」、学员首页群聊未读横幅与课程卡提示；打开群聊自动推进已读游标（排除自己发给自己的消息）
  - [x] 开放资源中心扩充到 4 类 23 个正版官方入口（新增公开课、开放电子书、开放期刊与编程学习），支持分类切换、关键词搜索、数量统计与空结果提示
  - [x] PWA：新增 `/sw.js` 缓存同源静态资源并支持离线壳（不缓存 `/api/` 与下载文件），`index.html` 增加 iOS 主屏幕 meta，manifest 增加快捷方式；Service Worker 注册激活并建立 `studyflow-v0.5.0-1` 缓存
  - [x] 验收：线上健康 0.5.0 / schemaVersion 1；Playwright 公网真实登录交互 31/32（余下 1 项 Service Worker 在代理证书环境改用忽略证书参数单独验证通过）；390px 手机端与资源中心零横向溢出；页面业务 JS 零报错；引擎单测 12/12；截图 7 张 `hub-v050-*.png` 入库
- [x] 可选扩展栈运行时实测（v0.4.0 起）：`kkFileView`（PDF 在线预览）、`SRS`（香港入口机直播推流 + HLS）已启用；`LiveKit` / `RAGFlow` / `ruoyi-vue-pro` 仍未在生产启用（按需按 runbook 追加）

## 关键约束（来自许可证）

- PlayEdu：必须保留 “Designed By PlayEdu” 版权标识与官网链接；每处修改在代码中加备注
- kkFileView：不要启用 CAD 预览（aspose-cad 需自购授权），或已购授权；v0.1.4 起 compose / `.env.example` 默认通过 `KK_PROHIBIT` 禁用全部 CAD 扩展名
- LiveKit：保留 `NOTICE`
- 所有上游的 LICENSE 文件不得删除