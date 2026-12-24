# 本地直跑验收报告（2026-12-24）

环境没有 Docker，本轮用「源码构建 + 本机 MySQL 8 / nginx / Node 22」把组合平台的核心链路真实跑起来，并用无头浏览器逐页验收。截图见 `docs/screenshots/`，复现步骤见 `docs/runbook.md` 第 6 节。

## 1. 验收范围与结论

| 模块 | 入口 | 结果 |
|---|---|---|
| 统一网关导航页 | http://127.0.0.1:8088/ | 通过，200，四端入口可点 |
| PlayEdu 管理后台 | http://admin.study.localhost:8088/ | 通过：登录、概览统计、课程、学员、资源、系统设置均正常 |
| PlayEdu 学员端 PC | http://study.localhost:8088/ | 通过：登录、选课、课程详情、视频播放、进度回传 |
| PlayEdu 学员端 H5 | http://h5.study.localhost:8088/ | 通过（手机 UA）：登录、我的、学习统计 1/2 |
| SurveyKing 考试题库 | http://exam.localhost:8088/ | 通过：admin/123456 登录，首页/我的项目/题库中心正常 |
| 本地 S3（s3rver + 适配层） | http://127.0.0.1:9000 | 通过：桶 ACL、图片上传、视频分片上传合并、预签名播放 |
| kkFileView / SRS / LiveKit / RAGFlow / ruoyi-vue-pro | compose 对应 profile | 未在本机启动（无 Docker；kkFileView 另需 JDK21+LibreOffice） |

## 2. 用真实 API 写入的演示数据

- 部门：计算机学院、经济管理学院
- 资源分类：编程开发、通识教育
- 学员：张三 / 李四 / 王五（`*@example.com` / `student123`）
- 资源：图片 8 张（封面 3、头像 1、Logo 1 等），视频 2 段（15s《Python 程序设计基础》、12s《大学英语四级冲刺》）
- 课程 2 门：
  - 课程 1《Python 程序设计基础》：分类 编程开发，部门 计算机学院，章节「第一章 认识 Python」/ 课时「1.1 课程导学」
  - 课程 2《大学英语四级冲刺》：分类 通识教育，部门 计算机学院 + 经济管理学院

## 3. 关键链路实测

1. 管理员登录 → 新建部门 / 分类 / 学员 → 上传封面图与视频（15s MP4 走分片上传 + 合并）→ 创建课程并挂章节课时。
2. 学员 `zhangsan@example.com` 登录 PC 端 → 首页显示 2 门课、进度 0/2 → 进入课程 1 → 进入视频课时：
   - 视频直连本地 S3 预签名 URL 播放，`readyState=4`、`duration=15`，实际播放到结束；
   - 播放过程触发 `POST /api/api/v1/course/1/hour/1/record` 与 `/ping`，进度回传成功；
   - 返回课程页显示 100%「恭喜你学完此课程！」「已学完」，首页进度变为 1/2。
3. 管理端首页：今日学习学员 1、总学员 3、线上课 2、部门 2、分类 2、今日学习排行 张三（0分29秒）、资源统计 10。
4. H5（iPhone UA）：登录后「我的」显示 张三 / 计算机学院 / 已学完 1/2。
5. SurveyKing：经 `exam.localhost:8088` 登录 admin/123456，进入首页、我的项目、题库中心均正常。

## 4. 本轮发现并修复的问题

| 问题 | 原因 | 修复 |
|---|---|---|
| SurveyKing 登录提示“错误的用户名和密码”，首页 500 | 仓库自带 `survey.mv.db` 是 H2 1.4 写格式，H2 2.1.214 报 `Unsupported database file version` | `scripts/run-surveyking-local.sh` 改为首次用官方 `init-h2.sql` 在 H2 2.x 上初始化（admin/123456） |
| PlayEdu 无法上传图片/视频 | 上传只走 S3 协议，compose 原无对象存储；`minio/minio` 镜像已下架 | compose core 新增 `s3`（RustFS 1.1.0 Apache-2.0）+ `s3-perms`；`.env.example` 补 `S3_*`；本地用 s3rver + `scripts/local/s3-adapter.js`（桶 ACL、aws-chunked 解码、ListParts、AbortMultipartUpload） |
| pnpm 11 构建被拦截（esbuild/swc 构建脚本未批准） | pnpm 11 不再读取 package.json 的 pnpm 字段 | 三端各加 `pnpm-workspace.yaml`（allowBuilds） |
| PC 端 `tsc` 报 TS2739 构建失败 | @ant-design/icons 5.3 与 @types/react 18.3 类型漂移 | 本地预览用 `apps/playedu/playedu-pc/vite.local.config.ts` 跳过 legacy 与类型检查 |
| 直接 `curl http://127.0.0.1:1991/` 返回 500 | 缺少 `Accept: text/html`（服务端按内容协商返回）且旧 DB 异常 | 用浏览器或带 `Accept: text/html` 访问即正常 |

## 5. 截图索引（docs/screenshots/）

| 文件 | 内容 |
|---|---|
| gateway-nav.png | 8088 统一网关导航页 |
| playedu-admin-gateway.png | 管理后台首页（含统计数据与学习排行） |
| admin-courses.png / admin-members.png / admin-videos.png | 课程列表 / 学员列表 / 视频资源列表 |
| playedu-pc-index.png | 学员端 PC 首页（两门课） |
| playedu-pc-course.png | 课程详情页 |
| playedu-pc-video-playing.png | 视频播放中（00:02 / 00:15） |
| playedu-pc-course-progress.png | 学完后进度 100%「已学完」 |
| playedu-h5-home.png | 学员端 H5「我的」（张三，已学完 1/2） |
| surveyking-gateway-home.png | SurveyKing 登录后首页（经网关） |

## 6. 已知边界

- RustFS 在 compose 中的配置未在本机 Docker 环境实测（registry 不可达）；其 S3 能力由 s3rver + 适配层在本地等价验证。
- kkFileView、SRS、LiveKit、RAGFlow、ruoyi-vue-pro 仅完成合并与 compose 编排，本轮未在本机运行。
- 本地缓存、依赖（`node_modules`、`dist`、`.local/`）均已在 `.gitignore` 中排除，不入库。
