# integration · 自研薄层（占位）

这是本项目唯一需要自己写代码的部分，用来把 `apps/` 里各开源系统粘成一个「学习通」。

## 规划模块（按优先级）

| 优先级 | 模块 | 说明 |
|---|---|---|
| P0 | 统一账号 | 以 PlayEdu `user` 为主账号；`integration_user_link` 映射 SurveyKing / RAGFlow 账号；网关子域共享登录态 |
| P0 | 班级与学期 | 班级、学期、选课关系；把 PlayEdu 的部门/学员模型升维成教学班 |
| P0 | 任务点 | 任务点规则表 + 完成判定；聚合 PlayEdu 视频进度、SurveyKing 交卷、kkFileView 文档浏览 |
| P1 | 课堂互动 | 二维码/数字/手势/定位签到、随机选人、抢答、投票（复用 SurveyKing 问卷）、随堂测、投屏端 |
| P1 | 统一学情 | `learn_event` 事件表 + 学情大盘 + 预警（连续未完成任务 → 提醒） |
| P2 | AI 编排 | 每门课一个 RAGFlow 知识库；AI 助教、AI 出题（SurveyKing OpenAI 兼容接口）、AI 批改 |

## 数据模型草案

见 `docs/architecture.md` 第 5 节（`integration_user_link` / `integration_course_exam` / `learn_event`）。

## 技术栈建议

- Java 17 + Spring Boot 3（与 PlayEdu 同栈，方便复用 sa-token 与数据源）或独立轻服务
- 课堂互动 WebSocket 单独一个模块，session 状态机，Redis 存活动状态
- 数据库：与 PlayEdu 同库不同表，或单独 `integration` 库

## 下一步

1. 先做统一账号 + 网关登录态联调（PlayEdu ↔ SurveyKing）
2. 再做任务点规则与 `learn_event` 埋点
3. 最后做课堂互动与 AI 编排