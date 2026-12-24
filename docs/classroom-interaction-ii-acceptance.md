# v0.0.8 验收记录 · 课堂互动增强 II：抢答、匿名投票、讨论点赞 / 置顶 / 精华与课堂投屏只读端

- 日期：2026-12-24
- 范围：`integration/server/src/index.js`、`integration/web/app.js`、`integration/web/app.css`
- 基线：`v0.0.7`（简答题人工阅卷 / 切屏监测 / 成绩导出 / 四维学情）

## 1. 本轮新增能力

### 1.1 课堂抢答

- 教师班级页右侧新增「课堂抢答」卡片：输入题目（≤240 字）发起抢答；同一班级同时只保留一场进行中，发起新抢答会自动结束上一场。
- 学员端工作台顶部出现「课堂抢答进行中」横幅（可直接点「立即抢答」），班级页在课程列表下方展示抢答卡片（题目、已抢答人数、榜单前三、我的名次与历史场次）；已抢答的学员再次打开时显示「抢答成功 · 第 N 名」而不再出现按钮。
- 服务端 `POST /api/student/rush/:id/respond` 在事务内 `SELECT ... FOR UPDATE` 锁定该场抢答，读取当前最大名次 +1 并写入 `integration_rush_response`；`PRIMARY KEY (rush_id, user_id)` 与 `UNIQUE KEY (rush_id, rank_no)` 双保险。同一学员重复抢答幂等返回原名次（`already=true`），不重复占号；已结束场次返回 409；非本班学员 403。
- 教师端「实时榜单」每 2 秒轮询 `GET /api/teacher/rush/:id` 更新人数与名次（含姓名、毫秒耗时换算秒）；可「结束抢答」；已有学员参与时禁止删除，无人参与可删除。
- 学情事件：`rush_create`、`rush_respond`（含名次）、`rush_close`、`rush_delete`。

### 1.2 匿名投票

- 投票构造器新增「匿名投票」复选框，创建请求支持 `anonymous: true`；`integration_poll` 新增 `anonymous` 列（幂等迁移）。
- 匿名投票只展示各选项票数 / 占比与总票数：服务端 `listPollsWithResults` 返回 `anonymous: true`、`myVoted` 布尔值、强制 `myVote: null`；前端不渲染「我的选择」高亮与「你投了某选项」文案，改为「匿名投票 · 你已投票 / 你未参与」。
- 投票前学员端不展示结果（只显示投票表单与匿名提示）；投票后立即展示票数。教师端与投屏端显示「匿名」标签。
- **验收中修复**：原 `poll_vote` 学情事件 payload 会写入 `optionIndex / optionText`，教师端事件接口可反推匿名投票选项；已改为匿名投票仅记录 `{ pollId, question, anonymous: true }`，并清理演示库旧事件。重复投票仍返回 409，一人一票约束不变。

### 1.3 主题讨论点赞 / 置顶 / 精华

- 新增 `integration_discussion_like`（`discussion_id + liker_role + user_id` 联合主键），教师与学员各自 ID 空间隔离，不会出现「教师 id=1」与「学员 id=1」互相覆盖点赞的问题。
- 点赞接口为切换式：`POST /api/student/discussions/:id/like`、`POST /api/teacher/discussions/:id/like`，返回 `{ liked, likeCount }`；列表与弹窗内均可点赞 / 取消，列表按钮显示 `♥ N` 并在已赞时高亮。
- 教师可在讨论弹窗底部「置顶 / 取消置顶」「设为精华 / 取消精华」，对应 `POST /api/teacher/discussions/:id/mark`（`{ pinned?: boolean, essence?: boolean }`，可只改一项，非布尔值 400）；学员调用 403。
- `integration_discussion` 新增 `pinned`、`essence` 列（幂等迁移）；列表按 `pinned DESC, essence DESC, id DESC` 排序，标题后展示「置顶」「精华」标签；讨论详情返回 `pinned / essence / likeCount / liked`。
- 删除讨论级联清理回复与点赞（`integration_discussion_like` 无残留）；新增事件 `discussion_like`、`discussion_pin`、`discussion_essence`。

### 1.4 课堂投屏只读端

- 教师班级页右上新增「课堂投屏 ↗」，链接为 `/#/screen/<班级 id>?key=<班级码>`，新窗口打开。
- 前端在 `boot()` 与 `route()` 的 `/api/me` 登录校验**之前**拦截投屏 hash 路由，因此无需登录即可打开；接口用原生 `fetch`，不会触发 401 自动跳登录页。
- 公开接口 `GET /api/screen/:classId?key=CODE`：校验班级存在且 `key` 等于该班 `invite_code`（大小写不敏感），错误 403、班级不存在 404；响应只包含投屏展示所需字段，**不返回班级码、成员列表、邮箱等隐私字段**。
- 展示内容：
  - 进行中签到（`status=open` 且未过期）：签到标题、大号签到码、二维码、剩余倒计时、已签到人数与签到名单；
  - 最新抢答（优先进行中，否则最近一场）：题目、前 6 名榜单与人数；无则占位「暂无进行中的内容」；
  - 最新投票（优先进行中，否则最近一场）：题目、选项票数 / 占比条、总票数、匿名标签；
  - 进行中随堂测验：标题、已交卷人数、平均分、及格人数、题量与及格线；
  - 最新 4 条主题讨论：置顶 / 精华标签、标题、作者、回复数、摘要与点赞数。
- 页面每秒更新时钟、每 2 秒轮询刷新；网络失败时状态显示「连接中断，正在重试…」并在下次成功后恢复。桌面 1440×900 采用 3 列 × 2 行深墨绿投屏布局，移动端 390px 自动单列堆叠并可滚动，均无横向溢出。
- 投屏数据为只读：所有写操作仍须教师 / 学员登录会话。

### 1.5 顺手修复

- **匿名投票事件泄露选项**：见 1.2，修复后匿名投票事件不含选项索引 / 文本。
- **移动端弹窗标题栏关闭按钮挤压**：`.modal-head h3` 设 `flex:1; min-width:0;`、关闭按钮 `flex:none; white-space:nowrap;`，390px 下长标题换行而「关闭」保持单行，弹窗宽 350px 贴合屏幕。
- **v0.0.8 新卡片移动端适配**：学员抢答卡片、投票匿名标签、讨论点赞按钮与教师讨论工具条在 390px 下均不产生横向滚动。

## 2. 数据与接口变更

- 新表（启动自动创建）：
  - `integration_discussion_like`（discussion_id、liker_role、user_id、created_at，PK `discussion_id + liker_role + user_id`）
  - `integration_rush`（class_id、teacher_id、question、status=open/closed、created_at、closed_at）
  - `integration_rush_response`（rush_id、user_id、rank_no、responded_at，PK `rush_id + user_id`，UNIQUE `rush_id + rank_no`）
- 幂等迁移：`integration_poll.anonymous TINYINT(1) DEFAULT 0`、`integration_discussion.pinned TINYINT(1) DEFAULT 0`、`integration_discussion.essence TINYINT(1) DEFAULT 0`。
- 新接口：
  - 学员：`POST /api/student/discussions/:id/like`、`POST /api/student/rush/:id/respond`
  - 教师：`POST /api/teacher/discussions/:id/like`、`POST /api/teacher/discussions/:id/mark`、`POST /api/teacher/classes/:id/rush`、`GET /api/teacher/rush/:id`、`POST /api/teacher/rush/:id/close`、`DELETE /api/teacher/rush/:id`
  - 公开只读：`GET /api/screen/:classId?key=CODE`
- 扩展字段：
  - 学员概览 `activeRushes[]`（id、classId、className、question、respondedCount、myRank、myResponded）；
  - 学员 / 教师班级详情新增 `rushes[]`（含 `responses[]`，学员侧额外 `myRank / myResponded`）；
  - 投票对象新增 `anonymous`、`myVoted`；匿名投票 `myVote=null`；
  - 讨论对象新增 `pinned`、`essence`、`likeCount`、`liked`；
  - 教师创建投票 body 支持 `anonymous`。
- 学情事件新增：`discussion_like`、`discussion_pin`、`discussion_essence`、`rush_create`、`rush_respond`、`rush_close`、`rush_delete`；`poll_vote` 对匿名投票不再记录选项。

## 3. 验收结果

### 3.1 API 自动化验收

脚本覆盖 103 项断言并全部通过（`ALL PASS: 103 assertions`），涵盖：

1. 匿名投票：创建默认实名 / `anonymous: true`；匿名投票前后 `myVote=null`、`myVoted` 变化、总票数与选项票数正确；重复投 409；列表与教师端无 `voters` / 投票人字段；**学情事件 payload 不含 `optionIndex / optionText` 且含 `anonymous`**；实名投票仍返回 `myVote`；非法状态 400。
2. 讨论增强：初始 `pinned/essence/likeCount/liked`；学员点赞 → 取消 → 再点赞计数 1/0/1；第二学员点赞 2；教师点赞 3（ID 隔离）；非本班学员点赞 403、不存在 404、学员 mark 403、空 mark / 非布尔 mark 400、教师置顶与精华可独立 / 组合设置；列表排序置顶 → 精华 → 最新且带点赞状态；删除讨论后 `integration_discussion_like` 计数为 0；删除后 mark 404。
3. 抢答：空题 400；非本班学员 403；第一人第 1 名、重复抢答幂等第 1 名、第二人第 2 名；教师实时榜单人数 / 姓名 / 名次 / 耗时；学员班级详情与概览 `activeRushes` 的 `myRank`；发起新抢答自动关闭旧场次且旧场次作答 409；历史场次保留；加入第三名学员后 `ThreadPoolExecutor` 三路并发抢答，名次唯一且恰为 `[1,2,3]`；结束后 409；有记录删除 400、无人参与删除 200 后 404；学员调关闭接口 403。
4. 投屏：无 key / 错误 key 403（无 key 返回 401/403/404 分支）、不存在班级 404；正确 key（含小写）200，返回班级信息、进行中签到（含 code、出勤人数、PNG DataURL 二维码）、进行中抢答、最新匿名投票（`anonymous=true`、无 `voters`）、随堂测验统计、置顶 / 精华讨论；响应不含 `inviteCode / invite_code / members`；结束签到后投屏 `signin=null`。
5. 事件：SQL 核对 `poll_create / discussion_like / discussion_pin / discussion_essence / rush_create / rush_respond / rush_close / rush_delete` 均写入 `learn_event`；临时验收班清理后无残留。

### 3.2 浏览器端到端验收（Playwright / Chromium）

- 桌面全链路（临时验收班，自动清理）：
  - 教师 UI：班级页存在「课堂投屏 ↗」且链接含班级码；投票构造器勾选匿名创建成功且卡片带「匿名」标签；填写抢答题目发起成功、初始人数 0；发起讨论成功；
  - 学员张三 UI：匿名投票投前只显示表单、投票成功后显示「匿名投票 · 你已投票」且无「我的选择」；点击「抢答！」toast「抢答成功：第 1 名」、卡片显示第 1 名与榜单；讨论弹窗点赞变为「已赞 1」，关闭后列表显示 `♥ 1`；首页显示「课堂抢答进行中」横幅与第 1 名；
  - 学员李四 UI：匿名投票投前仍为表单，投票后总票数 2；抢答 toast「抢答成功：第 2 名」；
  - 教师端：轮询 2 秒后人数变为 2、榜单张三第 1 / 李四第 2；「结束抢答」后恢复发起表单；讨论弹窗教师点赞计数变 2、置顶 → 按钮变「取消置顶」且出现标签、设精华 → 按钮变「取消精华」且出现标签，列表同步显示标签与点赞；删除讨论（确认框）后行消失；
  - 无登录投屏：新上下文打开 `/#/screen/<id>?key=<班级码>`，未跳转登录，显示班级名、签到码、抢答题目、匿名投票与「匿名」标签、随堂测验空占位；2.5 秒后仍持续刷新；错误 key 页面显示「投屏口令错误」。
- 移动端 390px：学员班级页 `scrollWidth == clientWidth == innerWidth == 390`；投屏页同为 390 且单列堆叠；教师讨论弹窗宽 350px（左右各 20px）、底部按钮 `bottom=783.9 ≤ 844`、标题栏「关闭」不换行。
- 全流程 `pageerror` 为空，除投屏错误 key 的预期 403 与登录探测 `/api/me` 401 外无 4xx / 5xx 响应。

### 3.3 演示数据与截图验收

- 演示班级 1「2026 秋季 Python 1 班」当前状态：
  - 签到 3 场：第 3 周（closed，2/3）、第 4 周（closed，1/3）、第 5 周（**active**，签到码 `QX6W`，倒计时 30 分钟，张三 / 李四已签到 2/3）；
  - 投票 2 个：最新 id 11「学习新语法时，你更习惯哪种方式？」（**匿名**，2 票：官方文档 1、先写小例子 1）；id 1「你更习惯哪种编程练习方式？」（实名，2 票）；
  - 讨论 2 个：id 10「Python 中列表和元组应该怎么选？」（**置顶 + 精华**，3 赞（张三 / 李四 / 教师）、3 回复（李四 / 教师 / 张三））；id 1「分享一个你常用来调试 Python 的小技巧」（3 回复）；
  - 抢答 1 场：id 13「说出一个 Python 不可变类型，手快有奖！」（**进行中**，2 人：李四第 1 名 0.0 秒、张三第 2 名 0.8 秒；王五未抢答）；
  - 随堂测验 1 个（进行中，张三 100、李四 50，平均 75）；正式考试 2 场与作业 1 个沿用 v0.0.7；
  - 学情：四维权重 30/20/20/30，班级平均综合分 35、考试平均分 69；张三 73、李四 31、王五 0；预警 3 人（均因课程进度 0% / 零学习时长，属既有演示数据状态）。
- 投屏桌面（1440×900）实测：`scrollWidth=1440`、`.screen-wrap` `scrollHeight=clientHeight=900`；5 张卡片 `scrollHeight == clientHeight` 且 `scrollWidth == clientWidth`（内容无裁切、无溢出）；截图每 2 秒轮询状态正常。
- 截图：`docs/screenshots/hub-v8-*.png`（11 张）。

## 4. 已知边界

- **匿名投票不是密码学匿名**：`integration_poll_vote` 仍保存 `user_id + option_index` 以支持一人一票约束；匿名仅保证应用接口与学情事件不返回所选选项、前端不展示「我的选择」。`myVoted` 仍会暴露「是否参与投票」，投屏端与教师端会显示各选项票数（学员端投票前不显示票数，但 API 响应包含票数，可被技术用户读取）。需要严格匿名时应在后续改为独立匿名票据或聚合写入。
- 抢答同一班级同时只保留一场进行中；没有自动倒计时结束（由教师手动结束或发起新抢答自动关闭）；名次按服务端事务提交顺序确定，耗时以服务端 `NOW(3)` 计算；抢答不计入任务点与综合成绩，不校验答案正确性（由教师口头判定），不提供音效 / 语音播报。
- 讨论点赞为整帖点赞（不含回复级点赞），每人每角色一次切换；不展示点赞人列表；置顶与精华为两个独立布尔标记，不限制置顶数量。
- 投屏只读端凭 6 位班级码访问，链接与班级码同权，拿到链接的人均可查看，无过期时间与轮换机制；2 秒 HTTP 轮询而非 WebSocket 推送；签到二维码每次请求重新生成；仅展示当前进行中签到、最新一场抢答、最新一个投票、进行中随堂测验与最新 4 条讨论。
- 移动端仅做响应式适配，不提供原生 App 与手势 / 定位签到；投屏端未做 16:9 固定缩放，极窄屏采用纵向滚动。
- 未新增环境变量；`Docker` 环境仍未实测（本轮在本地无 Docker 环境完成全部验收）。

## 5. 截图索引

| 截图 | 内容 |
|---|---|
| `hub-v8-teacher-class.png` | 教师班级页（全页）：课堂投票（匿名标签）、课堂抢答实时榜、置顶 / 精华讨论、投屏入口按钮 |
| `hub-v8-rush-live.png` | 教师端课堂抢答卡片：题目、实时人数与李四 / 张三榜单、结束抢答 |
| `hub-v8-poll-anonymous.png` | 课堂投票卡片：匿名投票（2 票 50%/50%）与实名历史投票对比 |
| `hub-v8-poll-builder.png` | 投票构造器：勾选「匿名投票」并填写题目与选项 |
| `hub-v8-discussion-detail.png` | 教师讨论弹窗：置顶 / 精华标签、3 赞、3 回复、取消置顶 / 取消精华 / 删除讨论 |
| `hub-v8-student-class.png` | 学员班级页（全页，张三）：抢答第 2 名卡片、匿名投票结果、置顶精华讨论与点赞 |
| `hub-v8-student-home.png` | 学员工作台顶部：课堂抢答进行中横幅与「已抢答 · 第 2 名」 |
| `hub-v8-screen.png` | 课堂投屏只读端（1440×900，免登录）：签到码 + 二维码、抢答榜、匿名投票、随堂测验统计、置顶精华讨论 |
| `hub-v8-mobile-student-class.png` | 移动端学员班级页（390px）：课堂抢答卡片与榜单 |
| `hub-v8-mobile-screen.png` | 移动端投屏只读端（390px）：单列堆叠签到 / 抢答等卡片 |
| `hub-v8-mobile-discussion.png` | 移动端教师讨论弹窗（390px）：标题栏「关闭」不换行、置顶 / 精华工具条与回复列表 |
