/**
 * 学习不通 AI 引擎 · 演示网关
 *
 * 未配置真实模型（AI_MOCK=1）时，把平台注入的实时学情整理成可核对的结构化回答。
 * 原则：只引用平台数据里真实存在的事实，不假装已经接入大模型。
 */

const PENDING_RE = /待交|待完成|未提交|未完成|高风险|需关注|待批改|待人工|进行中|未作答|未交卷|预警|截止/;
const WANTS_PENDING_RE = /还没|没完成|未完成|没交|待办|待交|待完成|先做|安排|截止/;

const KEYWORD_GROUPS = [
  [/作业|提交|截止/, ['作业']],
  [/测验|小测|测试/, ['测验']],
  [/考试|期中|期末/, ['考试']],
  [/签到|出勤|点名/, ['签到']],
  [/任务点|进度|课程/, ['任务点', '课程', '进度']],
  [/预警|关注|风险|学情|班级/, ['预警', '关注', '风险', '班级概览', '汇总']],
  [/待批改|批改|阅卷/, ['待批改', '待人工阅卷', '待人工']],
  [/提醒|老师提醒/, ['提醒', '老师']],
  [/成绩|分数|得分/, ['分']],
];

/** 从平台上下文中截取数据段并拆成事实行（去重）。 */
export function extractFacts(platformContext) {
  const text = typeof platformContext === 'string' ? platformContext.replace(/\r\n/g, '\n') : '';
  const marker = text.indexOf('学习不通平台实时数据');
  let data = text;
  if (marker >= 0) data = text.slice(marker);
  const headIdx = data.search(/# (学生学情数据|教师班级学情数据)/);
  if (headIdx >= 0) data = data.slice(headIdx);
  const facts = data
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('- ') && line.length > 4)
    .map((line) => line.slice(2).trim());
  return { data, facts: Array.from(new Set(facts)) };
}

function actionLine(data, prefix) {
  const line = String(data || '').split('\n').find((x) => x.trim().startsWith(prefix));
  return line ? line.trim().slice(prefix.length).trim() : '';
}

/**
 * 生成演示回答。
 * @param {{ message: string, platformContext?: string }} input
 */
export function mockReply({ message, platformContext = '' }) {
  const prompt = String(message || '').trim();
  const { data, facts } = extractFacts(platformContext);
  const isTeacher = data.includes('# 教师班级学情数据');
  const demoNote = '> 当前是 **本地演示模式**（未接入真实模型）。下面是从「学习不通」实时学情里整理出的演示回答；接入真实模型后，会给出更完整的讲解与建议。';

  if (data.includes('## 可执行动作提案（待教师确认）')) {
    const summary = actionLine(data, '- 方案摘要：');
    let detail = actionLine(data, '- 方案明细：');
    if (detail.length > 260) detail = `${detail.slice(0, 260)}…`;
    const lines = [demoNote, '', '**已为你拟好方案，还没有执行**'];
    if (summary) lines.push(`- 方案摘要：${summary}`);
    if (detail) lines.push(`- 方案明细：${detail}`);
    lines.push('');
    lines.push('**需要你确认**');
    lines.push('请核对下方卡片里的对象和内容。点「确认执行」后平台才会真正写入数据；点「取消」则保持不变。');
    return lines.join('\n');
  }
  if (data.includes('## 动作提案未生成')) {
    const reason = actionLine(data, '- 原因：');
    const lines = [demoNote, '', '**这次还不能生成可执行方案**'];
    if (reason) lines.push(`- ${reason}`);
    lines.push('- 平台数据没有任何改动。');
    lines.push('');
    lines.push('**接下来可以这样做**');
    lines.push(isTeacher
      ? '1. 先确认上方「回答范围」选中了具体班级。\n2. 写清学员姓名或作业名称，例如「给王五发提醒，提醒他补齐任务点」「把作业《用循环打印九九乘法表》待批改的提交统一打 85 分」。'
      : '可以继续直接提问，我会结合你的学习数据回答。');
    return lines.join('\n');
  }

  const keys = KEYWORD_GROUPS.filter(([re]) => re.test(prompt)).flatMap(([, ks]) => ks);
  const wantsPending = WANTS_PENDING_RE.test(prompt);
  const picked = keys.length
    ? facts.filter((f) => keys.some((k) => f.includes(k)))
    : (wantsPending ? facts.filter((f) => PENDING_RE.test(f)) : facts.slice(0, 6));
  const actionable = picked.filter((f) => PENDING_RE.test(f));
  const show = (wantsPending ? actionable : (actionable.length ? actionable : picked)).slice(0, 5);

  const lines = [];
  lines.push('> 当前是 **本地演示模式**（未接入真实模型）。下面是从「学习不通」实时学情里整理出的演示回答；接入真实模型后，会给出更完整的讲解与建议。');
  lines.push('');

  if (wantsPending && !show.length) {
    lines.push('**先看结论**');
    lines.push('- 平台实时数据里目前没有查到未完成的作业、测验或考试。下面是最近记录，方便你核对：');
    for (const fact of picked.slice(0, 4)) lines.push(`- ${fact}`);
    lines.push('');
    lines.push('**接下来可以这样做**');
    lines.push(isTeacher ? '1. 可以问我「哪些学员需要关注」或「哪些作业待批改」。' : '1. 可以先看看未完成的任务点，或把不会的题发来，我带你拆解。');
  } else if (show.length) {
    lines.push('**先看结论**');
    for (const fact of show) lines.push(`- ${fact}`);
    lines.push('');
    lines.push('**接下来可以这样做**');
    if (isTeacher) {
      lines.push('1. 先打开「待批改」处理已提交的作业和主观题，别让学员等太久。');
      lines.push('2. 对标记为高风险或需关注的学员，先挑任务点、签到或进度缺口最大的一项跟进。');
      lines.push('3. 如果需要课堂小测，可以让我基于班级题库拟一组题，或把薄弱知识点发给我。');
    } else {
      lines.push('1. 先处理截止时间最近的作业或考试，对应的班级页里就有提交入口。');
      lines.push('2. 把未完成的任务点按课程过一遍，优先补进度最低的那一门。');
      lines.push('3. 遇到不会的题，把题干或草稿发来，我可以先带你拆解题意和步骤。');
    }
  } else {
    lines.push('**我能帮你做什么**');
    lines.push(isTeacher
      ? '- 看懂班级学情：哪些学员需要关注、哪些作业待批改、课堂测验掌握得怎么样。\n- 帮你拟课堂小测、作业题或复习提纲。\n- 把平台里的数据讲清楚，并给出今天就能做的教学动作。'
      : '- 排清楚今天和这周要交的作业、测验与考试。\n- 查看任务点、课程进度和最近成绩，找出最该先补的一块。\n- 讲题与复习：把题干或不会的知识点发来，我带你拆步骤，而不是直接报答案。');
    lines.push('');
    lines.push('你可以直接问：「我有哪些作业快到截止时间了？」或「帮我看看班里哪些学员需要关注」。');
  }
  return lines.join('\n');
}