# 学习通对标平台（组合工程）

对标学习通的**全可商用开源组合**：1 个课程骨架 + 1 个考试引擎 + 若干能力组件 + 自研薄层。

## 目录结构

```
xuexitong-platform/
├── apps/                 # 7 个上游项目（已合并进本仓库，单一 Git 仓库，保留各自 LICENSE）
│   ├── README.md             # 合并台账：上游地址、合并前 commit、协议
│   ├── playedu/              # 课程 / 视频 / 学员 / 学习进度        Apache-2.0
│   ├── surveyking/           # 题库 / 考试 / 问卷 / 投票 / 刷题      MIT
│   ├── kkfileview/           # 文档在线预览                         Apache-2.0
│   ├── srs/                  # 直播推流 / HLS / WebRTC              MIT
│   ├── livekit/              # 实时音视频 SFU                       Apache-2.0
│   ├── ragflow/              # AI 知识库 / RAG                      Apache-2.0
│   └── ruoyi-vue-pro/        # 后台脚手架 / 多租户 / 代码生成       MIT
├── deploy/                   # 统一组合部署
│   ├── docker-compose.yml    # core / live / gateway 三组 profile
│   ├── .env.example
│   ├── livekit.yaml
│   ├── maven-settings.xml    # 阿里云 Maven 镜像
│   └── nginx/                # 统一网关 + 服务导航页
├── docs/
│   ├── architecture.md       # 架构、能力映射、端口、集成路线、数据模型草案
│   ├── licenses.md           # 许可证台账 + 合规检查清单
│   └── runbook.md            # 启动、验证、可选组件、FAQ
├── integration/              # 自研薄层（班级/任务点/课堂互动/埋点/统一账号）占位
├── scripts/
│   └── run-surveyking-local.sh  # 无 Docker 时本地构建并启动 SurveyKing（已验证可用）
└── Makefile
```

## 三步启动

```bash
cd deploy && cp .env.example .env
docker compose --profile core up -d --build     # 核心四件套
docker compose --profile core --profile live --profile gateway up -d   # 追加直播与统一网关
```

| 入口 | 地址 | 默认账号 |
|---|---|---|
| 服务导航（网关） | http://localhost:8088 | — |
| PlayEdu 管理后台 | http://localhost:9900 | `admin@playedu.xyz` / `playedu` |
| PlayEdu 学员 PC / H5 | http://localhost:9800 / 9801 | 后台创建学员 |
| SurveyKing 卷王 | http://localhost:1991 | `admin` / `123456` |
| kkFileView | http://localhost:8012 | — |
| SRS | 1935 / 1985 / 8080 | — |
| LiveKit | 7880 / 7881 / 7882udp | — |

## 当前状态（已完成）

- [x] 7 个上游项目已**合并为单一 Git 仓库**（移除各自 `.git`，根仓库 `git init` 并打 tag `v0.0.1`，合并台账见 `apps/README.md`）
- [x] 7 个上游仓库克隆到 `apps/`，记录 commit 与目录体积
- [x] 逐个核对 LICENSE 文件，产出 `docs/licenses.md`（含 PlayEdu 版权标识等附加义务）
- [x] 统一 `deploy/docker-compose.yml`、`.env.example`、LiveKit 配置、Nginx 网关与导航页
- [x] `docs/architecture.md` 能力映射、端口规划、5 阶段集成路线、自研薄层 DDL 草案
- [x] `docs/runbook.md` 启动/验证/FAQ
- [x] 本地验证：SurveyKing v1.13.0 用 H2 成功启动（HTTP 200，5.06s）
- [ ] 自研薄层 `integration/` 代码（下一步：统一账号 + 任务点 + 课堂互动）
- [ ] 生产化：MySQL 替代 SurveyKing H2、HTTPS、域名、备份脚本

## 关键约束（来自许可证）

- PlayEdu：必须保留 “Designed By PlayEdu” 版权标识与官网链接；每处修改在代码中加备注
- kkFileView：不要启用 CAD 预览（aspose-cad 需自购授权），或已购授权
- LiveKit：保留 `NOTICE`
- 所有上游的 LICENSE 文件不得删除