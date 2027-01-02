# v1.7.0 逐功能对标矩阵（超星学习通 / 雨课堂 / 云班课 / Moodle）

> 目的：回答“我们到底哪里比人少、哪些是真实差距”。结论先行：**StudyFlow 在 AI 学情闭环、知识追踪、错题本、代码题沙箱、开源可控与部署成本上领先；在课程/签到/测验/作业/考试/讨论/证书等教学主流程基本持平；在内容生态、组织多租户、PPT/微信深度集成、厂商推送、原生 iOS、SCORM/LTI 标准、插件市场、全离线 App、人脸监考与激励体系上仍有明确缺口。**
> 调研日期：2027-01-02。竞品信息来自公开官网/官方手册（见文末来源），StudyFlow 信息来自本仓库 `integration/server/src/*`、`integration/web/app.js`、`android/` 与 `docs/` 验收记录。

## 图例

- **领先**：StudyFlow 有对方公开资料未强调或明显更深的同类能力
- **持平**：核心场景可用且已在本仓库有实现/验收证据
- **部分**：可用但形态/深度弱于对方，或依赖外部可选组件
- **缺口**：对方明确具备而 StudyFlow 尚未实现

## 逐域矩阵

| # | 功能域 | 超星学习通 | 雨课堂 | 云班课 | Moodle | StudyFlow 现状与证据 | 判定 |
|---|---|---|---|---|---|---|---|
| 1 | 课程/章节/任务点 | 课程章节、任务点、章节测验、学习记录 | PPT 推送、课前预习、课后复习 | 资源推送、云教材、活动 | 课程章节/活动/完成度 | PlayEdu 课程/课时 + 内置课 + 自建课 + 任务点 + 课程块版本（`/api/teacher/classes/:id/task-points`、`/api/teacher/courses/self`、`course-blocks`） | 持平 |
| 2 | 内容资源生态 | 超星数字图书馆/电子书/学术资源库 | 课件资源，依托学堂在线课程 | 云教材、教学包 | 插件市场与海量课程 | 课程资料上传/在线预览（kkFileView）/S3/公开资源；无公共课程资源库 | 缺口（生态型） |
| 3 | 建班/成员/邀请码 | 班级邀请码/二维码、批量添加 | 微信班级、PPT 绑定 | 班课号加入 | 选课/自注册/访客 | 建班、邀请码、管理员建用户、班级成员、部门/邀请码/审计 | 持平 |
| 4 | 多租户/学校组织 | 机构/院系/学校级管理 | 学校/院系数据 | 教师个人班课为主 | 多站点/机构/角色/SSO | 单站点 + 部门/管理员角色；无独立学校租户、SSO/LDAP | 部分/缺口 |
| 5 | 签到 | 普通/手势/位置/二维码/签到码，可改缺勤状态 | 课堂签到（基础） | 限时/一键/手势/手工登记 | Attendance 插件 | 签到码/二维码/手势/定位/拍照、动态 QR、到期关闭、记录修改（`/api/teacher/classes/:id/signins`、`/api/student/signin`） | 持平 |
| 6 | 课堂互动 | 投票/问卷/主题讨论/随堂练习/抢答 | 弹幕、投稿、红包、随机点名、投票 | 举手/抢答/随机选人/头脑风暴/轻直播/技能考 | Choice/Forum/Workshop 等 | 投票（匿名）、举手、抢答、随机点名、竞赛排行榜、白板、投屏、分组讨论室；无弹幕、红包、语音投稿、技能考独立模块 | 部分 |
| 7 | 随堂测验 | 单选/多选/判断/填空/简答，限时 | PPT 习题、限时可续时 | 测试练习、计时答题 | Quiz 多题型/限时/多次 | 单选/多选/判断/填空/计算、题库抽题、次数限制、逐题分析（`/api/teacher/quizzes/:id/analysis`） | 持平 |
| 8 | 作业 | 作业、批改、成绩 | 主客观题、附件/拍照/语音回复 | 作业/小组任务、智能批改 | Assignment 多提交类型、匿名批改、PDF 标注、离线评分表 | 文字+附件、迟交策略、分组模式、历史版本、批改/批量批改、评语模板、自评/互评、CSV；无语音/视频录制回复、无 PDF 原卷批注 | 持平（略缺多媒体批改） |
| 9 | 考试 | 在线考试、防作弊/监考 | 在线监考、断线保存、限时自动交卷 | 测试/技能考 | Quiz + 插件 | SurveyKing 客观题自动判分、主观题人工阅卷、代码题沙箱、切屏监测/自动交卷阈值、多次取最高、选项乱序、题库抽题、成绩 CSV | 持平（缺人脸监考） |
| 10 | 题库/出题 | 题库、组卷 | 习题库 | 题库/技能考 | Question bank 多题型 | 题库导入导出、知识点/难度、AI 出题（含编程题）、随机抽题筛选 | 领先（AI 辅助） |
| 11 | 直播/录播 | 直播课堂 | 连麦、云端录制 | 轻直播 | BigBlueButton 等插件 | SRS 推流/HLS 播放/回放、直播消息/提问/考勤；生产未启用 LiveKit 连麦 | 部分 |
| 12 | 讨论/群聊/私信 | 主题讨论、班级群聊 | 弹幕/投稿/讨论 | 讨论/头脑风暴 | Forum/消息 | 讨论发帖/回复/点赞/置顶/精华、班级群聊未读、师生私信附件、邮件提醒 | 持平 |
| 13 | 通知/推送 | App 推送、学习任务提醒 | 微信服务通知 | App 推送、二次提醒 | Web/Email/移动推送 | 站内通知中心、Web Push(VAPID)、Android 前台 20s 轮询+15min 兜底、邮件、企业微信 Webhook（需自有 URL）；无 FCM/厂商通道、无 iOS 原生推送 | 部分 |
| 14 | 移动端形态 | 原生 App + 小程序 | 微信 + 网页 | 原生 App | 网页 + Moodle App（离线） | 增强 PWA（iOS 可加主屏 + Web Push，iOS 16.4+）、Android 原生壳 APK；无 iOS IPA、无全离线课程下载/离线作业同步 | 部分 |
| 15 | AI 学习助手 | 平台 AI 能力（平台化） | 数据驱动分析 | 小蓝/小墨 AI 助教 | Moodle AI 集成（外部模型） | 自研 AI 导师、课程 RAG（MiniSearch）、学习者长期记忆、BKT/Logistic-KT 知识追踪、掌握路径、AI 教师动作提案（二次确认）、AI 评语/出题 | 领先 |
| 16 | 学情分析/预警 | 学习数据/统计 | 全景数据、课前课中课后分析 | 教学报告/学习报告/学情预警 | Gradebook/报表/Competency | 学员概览、掌握路径、错题薄弱知识点、班级学情预警、成绩册、学习分析、知识点追踪、导出 CSV | 持平/领先（AI 归因） |
| 17 | 错题本/个性化练习 | 错题/练习 | 习题回顾 | 测试回顾 | Quiz review | 知识点归类、已掌握标记、错题重练组卷/在线判分/CSV、移除与恢复、薄弱知识点趋势 | 领先 |
| 18 | 证书/OBE/成果 | 成绩/学习记录 | 成绩单 | 学习报告 | Badges/Competencies/自定义证书 | 结业证书颁发、公开验证码校验（`/api/certificates/:code/verify`）、OBE 目标达成 | 持平/领先（公开可验证） |
| 19 | 激励/游戏化 | 积分/任务 | 课堂红包 | 经验值、魅力值、六维成长勋章 | Badges/排行榜/游戏化插件 | 课堂竞赛/排行榜/证书；无经验值、魅力值、六维勋章 | 部分/缺口 |
| 20 | 互评/自评 | 分组任务/评分 | 分组/展示 | 小组任务 | Workshop 互评、自评 | 作业自评/同伴互评（`integration_homework_review`）、分组任务、组内讨论室 | 持平 |
| 21 | 标准与扩展 | 自有生态/接口 | 微信/PPT 插件 | 自有生态 | SCORM/xAPI/LTI、插件市场、Web Services | REST API、Docker Compose、AI 引擎；无 SCORM/xAPI/LTI、无插件市场 | 缺口 |
| 22 | 数据备份/迁移 | 平台级 | 平台级 | 平台级 | 课程备份/恢复/导入 | MySQL 加密备份脚本、题库/成绩/错题 CSV 导入导出；无整课备份还原 | 部分 |
| 23 | 安全与权限 | 平台级 | 平台级 | 平台级 | 角色/MFA/SSO/安全策略 | JWT + HttpOnly Cookie、角色边界、helmet、限流、审计日志、ClamAV 可选、代码沙箱隔离、生产 401/403 回归 | 持平（缺 MFA/SSO） |
| 24 | 部署与可控性 | SaaS/私有化 | SaaS/私有化 | SaaS/私有化 | 自托管/云 | 全开源栈 + 自研薄层，单机 Compose、健康检查、备份、回滚；可完全自托管 | 领先（开源可控） |
| 25 | 无障碍/多语言 | 中文为主 | 中文为主 | 中文为主 | 多语言/无障碍成熟 | 中文单语为主，移动 390px 适配与可读性改进；未做系统化 WCAG/多语言 | 缺口 |
| 26 | 线上规模/运营 | 大规模机构运营 | 大班微信运营 | 移动教学运营 | 全球机构/插件生态 | 单实例生产（香港节点），有备份/健康检查/小规模压测；无 CDN/多可用区/大规模学校运营证据 | 部分 |

## 真实缺口与后续优先级

### P0（影响“能力完整度”的硬缺口）
1. **原生移动推送与 iOS**：Android 当前为前台服务 20 秒轮询 + 15 分钟 AlarmManager 兜底，不是 FCM/厂商通道；iOS 仅 PWA Web Push（需 iOS 16.4+ 且添加到主屏幕），无 IPA（需 macOS/Xcode 与 Apple 开发者账号）。
2. **标准兼容**：无 SCORM/xAPI/LTI、无 LRS；无法直接导入 Moodle/学习通课程包。
3. **内容生态**：无公共课程/电子书/学术资源库；这是超星等平台的核心壁垒，不适合以自研硬追。

### P1（教学体验差距）
4. 作业缺语音/视频回复与 PDF 原卷批注；考试缺人脸识别/在线监考；直播缺连麦（LiveKit 仅在 Compose 可选 profile，生产未启用）。
5. 课堂互动缺弹幕、投稿、红包、技能考独立模块、经验值/魅力值/六维勋章体系。
6. 多租户/学校组织、SSO/LDAP/MFA、多语言与 WCAG 无障碍未系统化。
7. 移动端全离线课程下载与离线作业同步未实现。

### 本轮已做（v1.7.0）
- Android 原生通知从“15 分钟轮询”升级为“前台 20 秒轮询 + 15 分钟兜底”（`NotifyService`，dataSync 前台服务；Android 15 6 小时限制后自动退回闹钟）。
- iOS PWA 推送增加“是否从主屏幕打开”的分流提示，明确 iOS 16.4+ 安装路径。
- 企业微信群机器人通道完成真实 HTTP 接口测试（本地模拟端点），生产未配置自有 webhook URL，状态如实显示“未配置”。
- 真实业务全流程脚本 `scripts/e2e-business-studyflow.py` 覆盖建班/绑课/公告/测验/作业/投票/讨论/签到/分组/考试/导出；压测与稳定性记录见 `docs/v170-closure-acceptance.md`。

## 结论

- **不能宣称“全面超过四家”**。在教学主流程（课程、签到、测验、作业、考试、讨论、证书）StudyFlow 可持平；AI 学情、知识追踪、错题本、代码题、开源可控方面领先；生态、标准、原生移动端、组织多租户、多媒体互动方面有可量化缺口。
- 当前适合定位：**面向单校/单课程团队的轻量、开源、AI 驱动的教学平台**；若要进入机构级采购对比，优先补 P0/P1 的标准兼容、原生移动端与组织权限，而不是继续堆页面。

## 来源（2027-01-02 检索）

- 超星学习通教师版使用指南（豫章师范学院）：<https://www.yuznu.edu.cn/BaiCai/net/upload/file/20230913/6383019202583597465030934.pdf>
- 超星学习通学生版使用手册（山东体育学院）：<https://jwc.sdpei.edu.cn/_upload/article/files/f5/bf/b8f957ac4ff4a92cc7248f992d36/15fe58ab-b093-4b64-8391-80d67ee652a7.pdf>
- 超星学习通课堂活动说明（上海戏剧学院）：<https://jwc.sta.edu.cn/_upload/article/files/84/3b/6b44f35c4e49ba7fb51886de2fea/e64c3f9c-e9a8-4dc7-b8d9-264a9218ad71.pdf>
- 雨课堂官网（功能与最新版本）：<https://www.xuetangx.com/pc/>
- 雨课堂学生使用手册（华北电力大学）：<https://yjsy.ncepu.edu.cn/docs//2026-03/43703e45f283400ba15e9dac0230efbc.pdf>
- 长江雨课堂使用手册（学生端，含分组）：<https://qn-next.xuetangx.com/16297779842067.pdf>
- 云班课官网：<https://www.mosoteach.cn/>
- 云班课 App Store 功能说明：<https://apps.apple.com/cn/app/%E4%BA%91%E7%8F%AD%E8%AF%BE/id1460086046>
- 云班课用户手册（创建者/活动列表）：<https://help.mosoteach.cn/creator.html>
- 云班课用户手册（成员/签到方式）：<https://help.mosoteach.cn/teacher-member.html>
- Moodle LMS Features：<https://moodle.com/solutions/lms/features/>
- Moodle Docs Features tour：<https://docs.moodle.org/503/en/Features_tour>
- Moodle Docs Assignment settings：<https://docs.moodle.org/503/en/mod/assign/mod>
- Moodle Docs Notifications：<https://docs.moodle.org/503/en/Notifications>
- Moodle Features for students（含离线下载矩阵）：<https://docs.moodle.org/500/en/images_en/2/2a/Moodle_features_students.pdf>
