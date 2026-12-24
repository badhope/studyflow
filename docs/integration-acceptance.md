# 自研薄层 integration 验收记录（v0.0.3，2026-12-24）

本轮在 v0.0.2 已跑通的开源组合之上，完成并实测了自研教学薄层 `integration/`：统一教学工作台（统一登录、班级、任务点、课堂签到、随机选人、学情事件）。环境无 Docker，使用源码/本机进程运行；**与 PlayEdu 同库不同表，未改动任何上游代码**。

## 1. 交付内容

- 服务：`integration/server/src/index.js`（Node 22 + Express + MySQL，端口 9705），首次启动自动建 6 张 `integration_*` 表 + `learn_event`
- 前端：`integration/web/`（无构建单页应用，纸感浅色主题，桌面 + 移动端自适应）
- 部署：`deploy/docker-compose.yml` 新增 core 服务 `integration`（Dockerfile 见 `integration/server/Dockerfile`）；`deploy/nginx/nginx.conf` 新增 `portal.study.localhost -> integration:9705`；网关导航页新增「学习不通 · AI 学习工作台」卡片；`.env.example` 新增 `INTEGRATION_*` / `PUBLIC_*_URL`
- 脚本：`scripts/seed-demo.py`（幂等写入部门、分类、图片、视频、学员、课程，自动生成本地演示素材）
- 文档：`integration/README.md`（模块、表结构、API 一览、运行方式）、`docs/runbook.md` 第 8 节

## 2. 端到端实测记录（2026-12-24，无头 Chromium 真实点击）

| 步骤 | 操作 | 实测结果 |
|---|---|---|
| 1 | 教师 `admin@playedu.xyz` 登录工作台 | 进入教师工作台；首次 `/api/me` 401 后自动落到登录页属预期 |
| 2 | 新建班级「2026 秋季 Python 1 班」（2026 秋季学期） | 生成班级码 `UU4WQJ`，写入 `integration_class` |
| 3 | 添加学员：张三、李四、王五（弹窗勾选） | 3 人入班，成员表显示 3 行 |
| 4 | 添加课程《Python 程序设计基础》（来自 PlayEdu 课程库） | 课程卡出现，封面通过 `/api/media/:rid` 代理加载 |
| 5 | 设任务点：`看完视频：1.1 课程导学`、`完成整门课程：Python 程序设计基础` | 2 个任务点标签写入，学员端显示 0/2 |
| 6 | 发起签到「第 3 周课堂签到」（5 分钟） | 生成 4 位签到码 `W69S`，教师端倒计时、出勤名单自动刷新 |
| 7 | 学员张三登录工作台 | 顶部出现签到横幅；输入签到码后提示签到成功，状态变为「已签到」；教师端 3 秒内显示「已签到 1/3 人：张三」 |
| 8 | 教师点击「随机选人」 | 随机选中「张三」并写入 `learn_event`（`random_pick`） |
| 9 | 学员从工作台「去学习」跳转 PlayEdu PC，真实播放 15 秒视频至结束 | `readyState=4`、`duration=15`，播放结束触发 `/record`、`/ping`；PlayEdu `user_course_records` 变为 `progress=10000`（100%）、`is_finished=1` |
| 10 | 学员回到工作台刷新 | 首页：平均进度 100%、任务点 2/2、累计学习时长 30 秒、签到 2 次；班级页：任务点全部变绿、课程显示「已学完」 |
| 11 | 教师端刷新 | 首页：班级 1、学员 3、课程 1、签到 2（今日签到 3 人次）、任务点完成率 33%；学员列表：张三 2/2、李四 0/2、王五 0/2 |
| 12 | 新开签到「第 3 周随堂签到」（30 分钟） | 签到码 `LYRQ`；张三、李四签到成功，教师端出勤 2/3；随机选人抽中王五 |
| 13 | 移动端（390×844） | 无横向溢出，登录页与学员工作台可正常使用 |

## 3. 开发过程中发现并修复的问题

| 问题 | 原因 | 修复 |
|---|---|---|
| 教师账号无法登录工作台 | 最初统一走 PlayEdu 学员前台登录接口，管理员账号在 `users` 表不存在 | 先走 `/api/v1/auth/login/password`，失败再走 `/backend/v1/auth/login`，并按 `admin_users` 判定教师角色 |
| 进度显示 10000% | PlayEdu `user_course_records.progress` 为万分比（10000 = 100%） | Hub 统一换算为百分比 |
| 学习时长显示 29830 秒 | PlayEdu `user_learn_duration_stats.duration` 单位为毫秒 | Hub 换算为秒后再展示 |
| 教师端学员任务点一直显示 0/2 | `listClassTaskPoints` 输出驼峰字段 `sourceId/courseId`，而 `isTaskPointDone` 读取蛇形 `source_id/course_id` | 兼容两种字段名后，张三显示 2/2、完成率 33% |
| 教师首页班级卡片显示 `undefined` | 概览接口返回 `inviteCode`，前端读取 `invite_code/member_count/...`，且 SQL 未查询计数 | 概览 SQL 补齐计数子查询并同时输出蛇形字段 |
| 视频在 Playwright 自带 Chromium 中报 `MEDIA_ERR_SRC_NOT_SUPPORTED` | 两个原因：① 内置 Chromium 缺 H.264 解码（改用系统 Chromium 即可）；② 分片上传时未带 `Content-Type: video/mp4`，s3rver 存成 `application/octet-stream` | `scripts/seed-demo.py` 上传分片时带 `Content-Type: video/mp4`；验收浏览器改用系统 `/usr/local/bin/chromium` |
| 学员端课时数显示 0/0、签到横幅不显示截止时间 | 无学习记录时 `user_course_records.hour_count` 为 0；班级接口的签到字段为 `expires_at` | 以课时列表长度兜底；签到数据补充 `expiresAt` 字段 |

## 4. 截图（docs/screenshots/）

| 文件 | 内容 |
|---|---|
| `hub-login.png` | 教学工作台登录页（教师 / 学员演示账号一键填入） |
| `hub-teacher-home.png` | 教师工作台：统计、班级卡片、全站学情动态 |
| `hub-teacher-class.png` | 班级管理：学员任务点进度（张三 2/2）、课程与任务点、签到面板、随机选人 |
| `hub-teacher-signin.png` | 课堂签到进行中：签到码 `LYRQ`、倒计时、出勤 2/3（张三、李四）、随机选人结果 |
| `hub-picker.png` | 「添加学员」弹窗（搜索、勾选、已在班级置灰） |
| `hub-student-home.png` | 学员工作台（学完后）：进度 100%、任务点 2/2、累计时长 30 秒 |
| `hub-student-signin.png` | 学员工作台：进行中的签到横幅与签到码输入框 |
| `hub-student-class.png` | 学员班级空间：课程 100%「已学完」、任务点全部达成、签到记录 |
| `hub-mobile-student.png` | 移动端 390×844 学员工作台 |

## 5. 未做 / 已知边界

- SurveyKing 免密单点登录、课程 ↔ 考试绑定、考试及格类任务点未做（表 `integration_course_exam` 尚未启用）
- 课堂互动仅实现数字签到与随机选人；二维码/手势/定位签到、抢答、投票、投屏端待做
- 学情预警、成绩合成未做
- Docker 环境未实测（本机无 Docker）：compose 已加入 `integration` 服务与网关路由，但 `docker compose up` 未经运行验证
- `learn_event` 目前由 Hub 操作触发；视频播放进度仍以 PlayEdu 自身记录为准，Hub 通过读取记录做任务点判定，尚未做事件回填
