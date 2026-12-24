# integration · 自研教学薄层（v0.0.4 已落地）

把 `apps/` 里的开源系统粘成一个「学习通」的唯一自研代码。**不侵入任何上游代码**：与 PlayEdu 同库不同表（`integration_*` / `learn_event`），读取 PlayEdu 的课程与学习记录，账号校验复用 PlayEdu 登录接口。

技术栈：Node.js 22 + Express + MySQL（`mysql2`）+ `qrcode`（服务端生成签到二维码），前端为无构建的原生 HTML/CSS/JS 单页应用（`web/`）。一个进程同时提供 API 与页面，默认端口 **9705**。

## 已实现的模块（2026-12-24 实测通过）

| 模块 | 能力 | 说明 |
|---|---|---|
| 统一登录 | 一个入口，教师/学员自动分流 | 学员走 PlayEdu 前台登录接口、管理员走后台登录接口；登录后签发独立的 HMAC 会话 Cookie（`hub_session`，HttpOnly，7 天） |
| 班级与学期 | 教师建班、加学员、绑定 PlayEdu 课程 | 班级码（6 位）自动生成；成员去重；课程来自 PlayEdu 课程库 |
| 任务点 | 视频课时看完 / 整门课完成 | 直接读 PlayEdu `user_course_hour_records` / `user_course_records` 判定，学员端显示完成清单与进度 |
| 课堂签到 | 教师发起 4 位数字签到码（1–60 分钟有效），学员输入签到码 | 教师端出勤名单每 3 秒自动刷新、倒计时结束后自动关闭；学员端工作台顶部出现签到横幅 |
| 随机选人 | 按班级成员随机抽取 1–5 人 | 结果写入学情事件并在教师端展示 |
| 二维码签到 | 教师签到面板展示签到二维码，学员扫一扫直达并自动签到 | 二维码编码 `${PUBLIC_HUB_URL}/?signin=CODE`；已登录学员打开即自动签到，未登录者登录后自动签到；原签到码输入方式保留 |
| 随堂测验 | 教师出题（单选，2–6 个选项，自动判分），学员提交后立即出分并对照正确答案 | `integration_quiz` / `integration_quiz_submission`；发布时自动生成「测验及格：标题」任务点（默认及格线 60 分）；可结束 / 重新开放；有答卷时不可删除 |
| 学情预警与综合成绩 | 教师班级页显示班级平均分、四项指标与预警名单；学员行显示综合分与预警级别 | 综合成绩 = 任务点 40% + 签到 30% + 课程进度 30%（按班级已有维度归一加权）；重点关注 / 需要关注两级规则见 `docs/classroom-interaction-acceptance.md` |
| 统一学情事件 | `learn_event` 表 | 记录登录、签到、发起/结束签到、建班、加人、绑课、建任务点、随机选人、打开课程等事件，两个工作台都有动态流 |
| 媒体代理 | `/api/media/:rid` | 由服务端从 S3 读取封面/图片再返回浏览器，避免跨域与暴露 S3 地址 |

## 目录

```
integration/
├── server/
│   ├── src/index.js        # Express 服务：建表 + 会话 + 全部 API + 静态托管
│   ├── Dockerfile          # node:22-alpine，compose core profile 用
│   ├── package.json        # 依赖仅 express、mysql2
│   └── package-lock.json
└── web/
    ├── index.html
    ├── app.css             # 纸感浅色主题（松烟墨绿 + 米纸底色 + 琥珀点缀）
    └── app.js              # hash 路由：登录 / 学员工作台 / 班级空间 / 教师工作台 / 班级管理
```

## 数据表（自动建表，位于 playedu 库）

- `integration_class`（班级：name、term、teacher_id、invite_code）
- `integration_class_member`（班级成员）
- `integration_class_course`（班级 ↔ PlayEdu 课程）
- `integration_task_point`（class_id、course_id、source=playedu_hour / playedu_course / integration_quiz、source_id、title）
- `integration_quiz`（随堂测验：class_id、course_id、teacher_id、title、pass_score、questions JSON、status）
- `integration_quiz_submission`（测验答卷：quiz_id、user_id、answers JSON、score、correct_count、total_count）
- `integration_signin`（班级签到：code、duration_min、status、expires_at）
- `integration_signin_record`（签到记录）
- `learn_event`（tenant_id、class_id、course_id、user_id、actor_role、event_type、payload JSON、occurred_at）

## API 一览

| 方法 | 路径 | 角色 | 说明 |
|---|---|---|---|
| POST | `/api/auth/login` | 公开 | 登录（复用 PlayEdu 账号），写 `hub_session` Cookie |
| POST | `/api/auth/logout` | 已登录 | 退出 |
| GET | `/api/me` | 已登录 | 当前用户与站点链接 |
| GET | `/api/health` | 公开 | 健康检查 |
| GET | `/api/media/:rid` | 公开 | PlayEdu 资源图片代理 |
| GET | `/api/student/overview` | 学员 | 统计、进行中的签到、待完成测验、个人动态 |
| GET | `/api/student/classes` | 学员 | 我的班级列表 |
| GET | `/api/student/classes/:id` | 学员 | 班级详情：课程、课时完成、进度、任务点、随堂测验与我的成绩、签到记录 |
| POST | `/api/student/signin` | 学员 | 输入签到码签到 |
| POST | `/api/student/events` | 学员 | 上报行为事件（course_click / video_open / page_view） |
| GET | `/api/student/quizzes/:id` | 学员 | 获取试卷（未交卷不下发正确答案；已交卷返回成绩与答案对照） |
| POST | `/api/student/quizzes/:id/submit` | 学员 | 提交测验（自动判分，每人一次） |
| GET | `/api/teacher/overview` | 教师 | 统计、班级、全站学情动态 |
| GET | `/api/teacher/users` | 教师 | 学员列表（可搜索） |
| GET | `/api/teacher/courses` | 教师 | PlayEdu 课程与课时列表 |
| GET/POST | `/api/teacher/classes` | 教师 | 班级列表 / 新建班级 |
| GET | `/api/teacher/classes/:id` | 教师 | 班级管理详情（成员与综合分、学情预警 analytics、课程、任务点、测验、含二维码的签到、动态） |
| POST/DELETE | `/api/teacher/classes/:id/members[/:uid]` | 教师 | 添加 / 移除学员 |
| POST/DELETE | `/api/teacher/classes/:id/courses[/:cid]` | 教师 | 绑定 / 移除课程（同时清理该课任务点） |
| POST/DELETE | `/api/teacher/classes/:id/task-points`、`/api/teacher/task-points/:id` | 教师 | 新建 / 删除任务点 |
| POST | `/api/teacher/classes/:id/signins` | 教师 | 发起签到（返回 4 位签到码） |
| POST | `/api/teacher/signins/:id/close` | 教师 | 结束签到 |
| GET | `/api/teacher/signins/:id` | 教师 | 签到出勤详情（前端轮询用） |
| POST | `/api/teacher/classes/:id/pick` | 教师 | 随机选人 |
| POST | `/api/teacher/classes/:id/quizzes` | 教师 | 发布随堂测验（自动生成「测验及格」任务点） |
| POST | `/api/teacher/quizzes/:id/status` | 教师 | 结束 / 重新开放测验 |
| DELETE | `/api/teacher/quizzes/:id` | 教师 | 删除测验（无答卷时） |
| GET | `/api/teacher/events?limit=` | 教师 | 学情事件流 |

## 本地运行

```bash
# 前置：MySQL / PlayEdu API(9898) / 本地 S3(9000) 已按 docs/runbook.md 第 6 节启动，且执行过 python3 scripts/seed-demo.py
cd integration/server
npm install --omit=dev --registry=https://registry.npmmirror.com
PORT=9705 SESSION_SECRET=xuexitong-hub-local-secret \
  DB_HOST=127.0.0.1 DB_PORT=3306 DB_NAME=playedu DB_USER=root DB_PASS=playeduxyz \
  PLAYEDU_API=http://127.0.0.1:9898 S3_PUBLIC_ENDPOINT=http://127.0.0.1:9000 \
  PUBLIC_HUB_URL=http://portal.study.localhost:8088 \
  node src/index.js
# 浏览器打开 http://portal.study.localhost:8088/（或直连 http://127.0.0.1:9705/）
```

环境变量：`PORT`（9705）、`DB_HOST/DB_PORT/DB_USER/DB_PASS/DB_NAME`、`PLAYEDU_API`、`S3_PUBLIC_ENDPOINT`、`S3_BUCKET`、`SESSION_SECRET`、`PUBLIC_HUB_URL`（生成签到二维码链接，默认 `http://portal.study.localhost:8088`）、`PLAYEDU_PC_URL`、`PLAYEDU_ADMIN_URL`、`PLAYEDU_H5_URL`、`EXAM_URL`（后四个用于工作台里的跳转链接，Docker 下由 `deploy/.env.example` 的 `PUBLIC_*_URL` 注入）。

Docker 下不需要单独启动：`deploy/docker-compose.yml` 的 `core` profile 已包含 `integration` 服务，`gateway` 已加 `portal.study.localhost` 路由。

## 验收与截图

验收记录见 `docs/integration-acceptance.md`（v0.0.3）与 `docs/classroom-interaction-acceptance.md`（v0.0.4），截图在 `docs/screenshots/hub-*.png` 与 `hub-v4-*.png`。

## 下一步

1. 课程 ↔ 考试绑定：`integration_course_exam` + SurveyKing 项目接口，交卷后写成绩并生成「考试及格」任务点
2. 统一账号单点登录：工作台签发一次性 ticket，SurveyKing 侧免密进入（PlayEdu 已有独立登录态，后续可做网关层免密跳转）
3. 课堂互动扩展：手势 / 定位签到、抢答、投票（复用 SurveyKing 问卷）、投屏只读端
4. 学情分析增强：预警通知推送、成绩单导出（CSV / Excel）、按任务点维度的薄弱项分析
5. AI 编排：RAGFlow 课程知识库 + SurveyKing AI 出题（OpenAI 兼容接口）
