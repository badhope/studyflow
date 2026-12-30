# v1.1.0 独立差距审计：我们离“完整产品”还差多远

> 审计日期：2026-12-30 · 审计对象：线上 `https://study.badhope.top`（v1.1.0，commit `fd54782c`）
> 结论先行：**v1.1.0 只完成了我们自己写进 `docs/MASTER-PLAN.md` 的 7 个功能点，不等于产品完整。**
> 与学习通、雨课堂、中国大学MOOC、头歌（EduCoder）、Canvas、Moodle 对照后，当前产品应如实定位为
> **“带 AI 导师和 2D 互动课程的教学工作台原型”**，不是可直接面向真实院系放量使用的完整教学平台。

## 1. 线上真实状态（不是推测，直接查生产库 / 接口）

| 项目 | 线上实测 | 说明 |
| --- | --- | --- |
| 学员 / 教师 | 学员 2 人，1 个班（2 名成员） | 均为示范账号 |
| PlayEdu 课程 | 1 门（2 课时示范课） | 无第二门真实课程 |
| 随堂测验 / 正式考试 / 作业 | **0 / 0 / 0** | 没有任何一条真实业务数据 |
| 题库 | **0 题** | 抽题、难度筛选、组卷等仅在单测/临时数据中演过 |
| 签到 / 讨论 / 投票 / AI 行动 | **0 / 0 / 0 / 0** | 课堂互动全链路未在真实课堂使用 |
| 班级资料 | 2 份 | 本地卷存储，未上 S3 |
| 课程自测掌握 | 深度学习 9/15 知识点“已掌握” | 但知识追踪接口 `practiced=0 / totalAttempts=0 / averageMastery=0`，彼此矛盾 |

**判断**：上一轮 43/43 Playwright 只是“功能冒烟”（且脚本散落在 `/tmp`，未入仓），不是产品验收；
生产没有真实教学数据，绝大多数业务状态从未在线上发生过。

## 2. 确定性错误与缺陷（有代码 / 线上证据）

### P0：会直接挡住真实用户

1. **没有注册、找回密码、修改密码、隐私协议/用户协议**
   - 服务端只有 `/api/auth/login` 与 `/api/auth/logout`；前端登录页没有注册 / 忘记密码入口。
   - 新学员 / 新教师必须由管理员到 PlayEdu 后台手工建号，教师也不知道去哪开课；真实院系无法自助入驻。
   - 对比：头歌开放注册；中国大学MOOC 支持注册、学生认证与选课；学习通支持机构账号与扫码加入。

2. **安卓端是 v0.4.0 的 21KB WebView 壳，且版本接口返回空**
   - `android/AndroidManifest.xml`：`versionName="0.4.0"`，`MainActivity.java` UA 仍为 `StudyFlowAndroid/0.4.0`。
   - 线上 `/download/studyflow-android.apk` 20,990 字节；`/api/app/version` 返回 `android.version=""`，因为没有 `version.json`。
   - WebView 壳没有 FCM / 原生推送、离线缓存、相机/麦克风权限；WebView 本身也不支持 Web Push，所以安卓端关掉页面后收不到任何通知。
   - 没有 iOS 客户端；移动端只能靠浏览器 PWA（无离线课程下载、无 App Store 渠道）。

3. **主工作台不能建课、传视频、编排章节课时，内容生产割裂**
   - 教师端只有“绑定已有 PlayEdu 课程”（`/api/teacher/classes/:id/courses`），没有创建课程 / 上传视频 / 管理课时接口；
     要建课必须跳到另一个域名 `admin.study.badhope.top`，再登录一次 PlayEdu 管理后台。
   - 内置课程只有 6 门 31 节（深度学习 7 节 + 3 门基础课 10 节 + 新 2 门各 7 节），全是文字/代码/2D 实验，没有视频、字幕、课件下载、助教、结课证书。
   - 对比：学习通在 App 内直接新建课程、章节插直播/资料；雨课堂以 PPT 插件直接开课；中国大学MOOC 是完整视频课程 + 作业 + 考试 + 证书体系；头歌提供 200+ 实训运行环境、OJ、云 IDE、Notebook 与项目式课程。

4. **线上没有任何真实业务数据，核心链路没有被真实课堂验证**
   - 测验、考试、作业、题库、签到、讨论、投票全为 0；多题型、抽题、阅卷、AI 行动等只跑过自造小样本。
   - 没有并发/性能测试、没有一学期真实课程、没有多教师多班级压力验证。

### P1：功能缺口或数据不一致

5. **内置课自测与知识追踪 / 错题本 / 学习计划断开**
   - 线上同一学员 `/api/student/mastery-path`：`mastered=9/15`；而 `/api/student/knowledge-tracing`：`practiced=0 / totalAttempts=0 / averageMastery=0`。
   - 根因：内置课自测只通过 `POST /api/learn/progress` 存整块 `progress_json`（含 quiz 计数），**没有写入 `learn_event` 的 `quiz_submit` / 错题事件**；
     而 BKT 知识追踪、错题本、学习计划都读 `learn_event`。所以自测错题不进错题本、BKT 永远学不到东西，AI 记忆与知识追踪自相矛盾。

6. **内置课进度同步是“整块 JSON 最后写入覆盖”，存在并发/多端回退风险**
   - `syncLearnCourseToServer()` 每次把本地 `progress` 整体 `POST /api/learn/progress`，服务端直接 `ON DUPLICATE KEY UPDATE progress_json=VALUES(...)`；
     没有版本号 / 单调时钟 / 合并策略。快速连续操作或手机+电脑同时学习时，较早请求晚到就可能覆盖较新进度。

7. **直播只有单向 HLS + 录播回放，不是互动直播**
   - 服务端只有 `/api/srs/on_publish`、`/api/srs/on_dvr` 与直播创建/结束；前端只嵌 `<video>` 播放 HLS。
   - 没有直播中聊天、答题、弹幕、签到、举手、投屏白板、连麦；LiveKit 容器在生产 `docker ps` 中并未启动；没有直播观看时长/出勤统计。
   - 对比：学习通直播可文字互动并计任务点；雨课堂直播支持弹幕、投稿、随机点名、不懂反馈、回放。

8. **考试 / 作业 / 题库能力仍比成熟平台少一截**
   - 缺：题库 Excel/Word 批量导入导出、试卷库、成绩册矩阵（学生 × 作业/测验/考试）、按权重总评、同行互评/自评、分组作业、评分量规（Rubric）结构化逐项打分与批注、作业迟交/延期策略、线下批注、查重、考试拍照/人脸/设备/IP 防作弊。
   - 已有：单选/多选/判断/填空/计算/简答/编程；题序与选项乱序；切屏/全屏/复制粘贴/离线监测；代码查重；AI 批改建议。
   - 对比：头歌支持 9 种题型、智能识卷组卷、随机拍照/IP 绑定防作弊、OBE 达成度；Canvas 有 Gradebook / SpeedGrader / Rubrics / Outcomes / Peer Review；Moodle 有 Workshop 互评、题库分类、高级评分、SCORM/H5P。

9. **签到缺“拍照签到、动态二维码、考勤状态修正”**
   - 已有：签到码（含二维码入口）/ 手势（25s 挑战）/ 定位（超范围提示）。
   - 缺：拍照签到、每 10 秒刷新动态二维码、教师手动改缺勤/迟到/请假/早退、按学期导出考勤。
   - 对比：学习通支持普通/拍照/手势/位置/二维码/签到码，并支持教师手动编辑出勤状态。

10. **界面真实缺陷（本轮实测）**
    - 顶栏溢出：`#/analysis`、`#/teacher/course-editor`、`#/teacher/analysis` 在 1440 宽溢出 **86px**（用户头像和“退出”被挤出屏幕）；390 宽 `#/analysis` 溢出 **18px**；普通登录后页面 1440 宽有 **3px** 溢出。
    - 登录页旧文案：“4 门原创课程 · 17 节内容”（现为 6 门 31 节）；顶部介绍写着“PlayEdu、SurveyKing 与自研教学薄层拼成”——把内部技术栈直接展示给用户。
    - 学员端使用说明仍写“随堂测验……不可重复作答”，而实际已支持 0–9 次取最高分。
    - `/api/app/version` 安卓版本为空（见 P0-2）。

11. **运维与工程化门禁不足**
    - 没有 CI（无 `.github/workflows`）；仓库内没有 Playwright E2E 脚本（验收脚本只在 `/tmp`），前端 0 自动化测试；服务端仅 42 个单元/静态测试、AI 12 个。
    - 没有定时备份任务：生产 crontab 只有 Rubbish 备份和证书任务，`/opt/studyflow/backups` 只有本次升级前手动 dump 的 1 个 SQL 文件；`scripts/backup-local.sh` 未接到容器部署与 cron。
    - 安全细节：会话 Cookie `Set-Cookie` 未加 `Secure`（`integration/server/src/index.js:905`）；`/api/health` 公开暴露 bucket / prefix / 沙箱模式等内部信息；无隐私政策、数据导出/注销账号流程。
    - 附件：ClamAV 未启用（`virusScan.enabled=false`）；课程资料仍落本地卷而非对象存储。

### P2：与头部产品的体验差距

12. **消息与通知**：只有班级群聊（3 秒轮询、纯文字）和站内通知中心 + Web Push（真机送达未验证）；无私信、@提醒、消息附件、邮件/短信/微信通知。
13. **AI 导师**：文本对话已接真实免费模型池（生产在线 `free-pool`，39 个可用模型），有课程 RAG、记忆、BKT、苏格拉底式带学；但缺语音/图片识别/OCR、视频字幕检索、外部资料检索（Web）、AI 生成整门课程/试卷导入、Prompt/模型可观测与成本控制。
14. **学习闭环**：内置课无学习时长统计（只有 visited/done）、无学习笔记/划线/批注、无离线下载、无课程内问答/讨论区、无证书/学分。
15. **管理后台**：无自建学期/院系/教师管理/审计日志/数据看板；仍依赖 PlayEdu 后台与数据库直改。

## 3. 与竞品能力对照（只列关键差异）

| 能力 | StudyFlow v1.1.0 | 学习通 / 雨课堂 | 中国大学MOOC | 头歌 EduCoder | Canvas / Moodle |
| --- | --- | --- | --- | --- | --- |
| 账号与入驻 | 仅 2 个示范号；无注册/找回 | 机构账号、扫码/微信加入 | 注册、学生认证、选课 | 开放注册、建课堂/分班 | 机构 SSO/LTI/自助注册 |
| 内容生产 | 主站不能建课/传视频；6 门内置文字课 | App 内建课、章节插直播/资料；PPT 插件开课 | 高校视频课程 + 课件/作业/考试/证书 | 实训项目、OJ、云 IDE、Jupyter、200+ 环境 | Modules、文件、SCORM/H5P、题库 |
| 直播 | 单向 HLS + DVR 回放 | 直播 + 弹幕/投稿/红包/互动/回放 | 视频为主 | 视频直播 + 活动管理 | Studio / 外部工具 |
| 课堂互动 | 签到、投票、抢答、选人、讨论、白板、分组、竞赛 | 签到（6 种）、问卷、随堂练习、分组任务、弹幕、投稿、红包 | 讨论区为主 | 签到、问卷、讨论、作业、考试 | 论坛、投票、Workshop |
| 考试/作业 | 7 题型、抽题、乱序、切屏监测、代码查重；缺成绩册/互评/导入导出 | 章节测验、考试、作业、分组任务、题库 | 单元测验、互评作业、期末考试 | 9 题型、智能组卷/阅卷、拍照/IP 防作弊、OBE | Gradebook、SpeedGrader、Rubrics、Peer Review、Outcomes |
| 移动端 | PWA + 陈旧 0.4.0 WebView APK | 原生 App / 微信小程序、推送 | 原生 App、离线缓存 | Web 云端实验环境 | Canvas Student/Teacher App |
| 数据分析 | 个人/班级画像、BKT、掌握路径、错题本 | 学情统计、签到/作业/考试统计 | 学习时长、考核构成 | 全流程统计、OBE 达成度 | Learning Mastery Gradebook、Admin Analytics |
| AI | 真实模型池、课程 RAG、记忆、BKT、2D 实验 | AI 助教/陪练、智能备课 | AI 助教、知识图谱 | 智能助教、智能数字人、智能组卷/阅卷 | IgniteAI（分版本） |

外部产品能力依据（公开资料）：
- 学习通：河北大学《超星平台教师操作指南》<https://jwc.hbu.edu.cn/fj/chaoxingpingtaijiaoshicaozuozhinan.pdf>；上海戏剧学院课堂活动说明 <https://jwc.sta.edu.cn/_upload/article/files/84/3b/6b44f35c4e49ba7fb51886de2fea/e64c3f9c-e9a8-4dc7-b8d9-264a9218ad71.pdf>；西安工程大学学生手册 <https://jw.xpu.edu.cn/__local/3/98/B8/E5F67B86C1F7B5B914D0569E275_E85D39FA_385CF8.pdf>
- 雨课堂：App Store 介绍 <https://apps.apple.com/mo/app/%E9%9B%A8%E8%AF%BE%E5%A0%82/id1515487012?platform=tv>；官方帮助中心 <https://www.yuketang.cn/help?detail=162>；北京科技大学学生手册 <https://gs.ustb.edu.cn/ewebeditor/uploadfile/20230906154451156.pdf>
- 中国大学MOOC：App Store 介绍 <https://apps.apple.com/ch/app/%E4%B8%AD%E5%9B%BD%E5%A4%A7%E5%AD%A6mooc-%E6%85%95%E8%AF%BE/id977883304?platform=tv>；南京中医药大学使用说明 <https://jwc.njucm.edu.cn/_upload/article/files/52/4c/05d5b2e841c0b25c7eea91d4af6e/aaf74cc9-7382-4bfe-95ea-4a4af7a3aa8d.pdf>
- 头歌 EduCoder：平台能力介绍 <https://www.educoder.net/forums/4730>；使用流程 <https://www.educoder.net/forums/3548>；智能教学能力 <https://aufe.educoder.net/>、<https://open.educoder.net/>
- Canvas：Better Buys 2026 评测 <https://www.betterbuys.com/lms/reviews/canvas/>；官网 <https://canvaslms.com>；Moodle：官方 Features tour <https://docs.moodle.org/503/en/Features_tour>；Warwick 活动说明 <https://warwick.ac.uk/services/digitallearning/support/guides/moodle-guides/activities/>

## 4. 我们相对做得好的地方（也应保留并发扬）

- 2D 互动实验室（深度学习 11 个 + 机器学习/数据科学 5 个）+ 知识星图 + BKT/掌握路径，在“AI 导师带学”上比传统 LMS 更细；
- 代码沙箱具备 user/pid/net/ipc/uts 命名空间 + prlimit + 编译缓存，属同类自研原型中较硬的工程点；
- 一体化的签到/抢答/投票/白板/分组/竞赛 + AI 教师动作提案，课堂工具面较宽；
- 自托管、可商用开源组合、三端同步、文档/版本/验收习惯较好（但需要补自动化和真实数据）。

## 5. 建议的补齐顺序（已写入 `docs/MASTER-PLAN.md` 第 9 节）

1. **P0 第一批（先让真实用户能用）**：注册/邀请/找回/改密 + 隐私协议；安卓 APK 重建并带版本号 `version.json` + 原生推送/离线策略；主站内建课与视频上传（或把 PlayEdu 管理后台深度嵌入/单点登录）；修内置自测→`learn_event`→BKT/错题本/学习计划数据链路；进度同步加版本号/合并；定时加密备份 + CI + 把 Playwright 脚本纳入仓库。
2. **P0 第二批（真实课堂验证）**：用 1 个真实班跑完一学期流程（发课、作业、测验、考试、签到、讨论、直播），补齐成绩册（学生 × 任务矩阵、按权重总评、导出），题库批量导入导出。
3. **P1**：直播互动（聊天/答题/签到/观看时长，评估恢复 LiveKit 或接第三方）、互评/分组作业/Rubric 结构化/批注、拍照签到/动态二维码/考勤修正、离线下载、课程视频字幕/笔记。
4. **P2**：私信/@/多渠道通知、AI 语音/图片/OCR/视频字幕 RAG、内容扩容（视频课程、证书、更多学科）、iOS 与原生能力、管理后台/审计/隐私合规。

> 规则：以后验收必须同时满足“自定清单勾完 + 生产真实数据跑通 + 对比竞品关键能力不缺失 + 缺陷清单清零”，否则不再使用“全部完成”这种表述。
