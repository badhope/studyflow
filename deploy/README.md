# deploy · 统一组合部署

| 文件 | 作用 |
|---|---|
| `docker-compose.yml` | 统一组合栈：`core`（mysql/playedu/surveyking/kkfileview）、`live`（srs/livekit）、`gateway`（nginx） |
| `.env.example` | 全部环境变量样例，复制为 `.env` 后修改 |
| `livekit.yaml` | LiveKit 单机开发配置（端口、key、RTC） |
| `nginx/nginx.conf` | 子域名网关（study / exam / preview / livekit / srs） |
| `nginx/index.html` | 网关默认站点：服务导航页 |
| `maven-settings.xml` | 阿里云 Maven 镜像（构建 SurveyKing / 自研 Java 服务用） |

## 常用命令

```bash
cp .env.example .env

# 核心四件套
docker compose --profile core up -d --build

# 追加直播
docker compose --profile core --profile live up -d

# 追加网关（含服务导航页 http://localhost:8088）
docker compose --profile core --profile live --profile gateway up -d

# 查看状态 / 日志 / 停止
docker compose --profile core --profile live --profile gateway ps
docker compose --profile core --profile live --profile gateway logs -f --tail=100
docker compose --profile core --profile live --profile gateway down
```

> RAGFlow 与 ruoyi-vue-pro 不在本 compose 内，按 `docs/runbook.md` 第 4、5 节单独启动。