/**
 * v0.21.0 内置课程知识库检索（AI 导师 RAG）
 *
 * 把 builtin-courses.js 的课时内容切成可检索片段，使用 MiniSearch（MIT）
 * 建全文索引；中文用二元切分 + 英文/代码标识符整词，查询时按 BM25 打分，
 * 返回可注入 AI 上下文的原文片段与可点击回课时页的引用。
 */
const MiniSearch = require('minisearch');
const { COURSES, getCourse, getGraph } = require('./tutor');

const MAX_REFS = 3;
const MAX_CONTEXT_CHARS = 1600;
const SNIPPET_CHARS = 460;

// 高频疑问词 / 语气词的二元组：避免“什么”“怎么”之类抢占命中，不影响正文里的实词
const STOP_TOKENS = new Set([
  '什么', '么是', '是什', '怎么', '么样', '怎样', '如何', '为何', '为什', '哪个', '哪些', '哪里',
  '这个', '那个', '这些', '那些', '可以', '能否', '是否', '是不', '不是', '请问', '帮我', '告诉',
  '一下', '我们', '你们', '他们', '我想', '如果', '然后', '还是', '或者', '以及', '但是', '因为',
  '所以', '就是', '有没', '没有', '有哪', '哪一', '一个', '一种', '吗', '呢', '啊', '吧', '的', '了',
  '是', '在', '和', '与', '我', '你', '他', '它', '们', '这', '那', '请', '给', '让', '把', '被', '对',
  '从', '到', '用', '去', '来', '说', '讲', '问', '第', '几', '个', '些', '里', '边',
  // 常见提问壳与泛化词：不参与检索，避免“公式 / 区别 / 现在”这类词把无关片段顶上来
  '公式', '原理', '概念', '定义', '意思', '作用', '区别', '关系', '方法', '步骤', '过程', '例子',
  '例题', '内容', '知识', '问题', '现在', '掌握', '开始', '一步', '步一', '步带', '带我', '我学',
  '先测', '测测', '测我', '我现', '在哪', '里没', '没掌', '安排', '排下', '下一', '一次', '次复',
  '复习', '需要', '要激', '么测', '么办', '么更', '是怎', '怎样', '哪有', '没有', '哪些', '是不',
]);

function tokenizeCjk(text) {
  const s = String(text || '').toLowerCase();
  const out = [];
  const re = /[\u3400-\u9fff]+|[a-z0-9]+(?:[._+#-][a-z0-9]+)*/g;
  let m;
  while ((m = re.exec(s))) {
    const t = m[0];
    if (/^[\u3400-\u9fff]/.test(t)) {
      if (t.length === 1) {
        if (!STOP_TOKENS.has(t)) out.push(t);
      } else {
        for (let i = 0; i < t.length - 1; i++) {
          const bg = t.slice(i, i + 2);
          if (!STOP_TOKENS.has(bg)) out.push(bg);
        }
      }
    } else if (t.length >= 2 || /\d/.test(t)) {
      out.push(t);
      // 英文标识符再拆成子词：opt.zero_grad → opt / zero / grad，self-attention → self / attention
      if (/[._+#/-]/.test(t)) {
        for (const part of t.split(/[._+#/-]+/)) {
          if (part.length >= 2 && !STOP_TOKENS.has(part) && !out.includes(part)) out.push(part);
        }
      }
    }
  }
  return out;
}

function flattenSection(sec) {
  const parts = [];
  const bodyParts = [];
  const push = (s, body = true) => {
    const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    if (!t) return;
    parts.push(t);
    if (body) bodyParts.push(t);
  };
  if (Array.isArray(sec.paragraphs)) sec.paragraphs.forEach((p) => push(p));
  if (Array.isArray(sec.bullets)) sec.bullets.forEach((b) => push(`• ${b}`));
  if (sec.note) push(`提示：${sec.note}`);
  if (sec.tip) push(`提示：${typeof sec.tip === 'string' ? sec.tip : JSON.stringify(sec.tip)}`);
  if (sec.code) push(`示例代码（${sec.codeLabel || '代码'}）：\n${sec.code}`, false);
  return { body: bodyParts.join(' '), text: parts.join('\n') };
}

function buildChunks(course) {
  const chunks = [];
  const lessons = Array.isArray(course.lessons) ? course.lessons : [];
  lessons.forEach((lesson, li) => {
    const lessonTitle = lesson.title || `第 ${li + 1} 课`;
    const push = (kind, heading, body, extra = {}) => {
      const text = String(body || '').trim();
      if (!text) return;
      chunks.push({
        id: `${course.id}:${li}:${kind}:${chunks.length}`,
        courseId: course.id,
        courseTitle: course.title || '',
        lesson: li,
        lessonTitle,
        heading,
        kind,
        anchor: extra.anchor || kind,
        body: text,
        text: extra.text || text,
        keyPoints: extra.keyPoints || '',
      });
    };
    push('intro', '导语', lesson.intro || '', { anchor: 'intro', keyPoints: Array.isArray(lesson.keyPoints) ? lesson.keyPoints.join(' ') : '' });
    (Array.isArray(lesson.sections) ? lesson.sections : []).forEach((sec, si) => {
      const flat = flattenSection(sec || {});
      push('section', sec.heading || '知识点', flat.body || flat.text, { anchor: `sec-${si}`, text: flat.text });
    });
    if (Array.isArray(lesson.keyPoints) && lesson.keyPoints.length) {
      push('keypoints', '本节要点', lesson.keyPoints.join('\n'), { anchor: 'keypoints' });
    }
    if (Array.isArray(lesson.quiz) && lesson.quiz.length) {
      const quizText = lesson.quiz.map((q, i) => {
        const ans = Array.isArray(q.options) && Number.isInteger(q.answer) ? q.options[q.answer] : '';
        return `第 ${i + 1} 题：${q.q || ''} 答案：${ans || '—'}。解析：${q.explain || ''}`;
      }).join('\n');
      push('quiz', '自测题解析', quizText, { anchor: 'quiz' });
    }
  });
  return chunks;
}

const INDEXES = new Map();
const CHUNK_MAP = new Map();
const STATS = [];

function buildIndexes() {
  for (const course of COURSES) {
    const chunks = buildChunks(course);
    const idx = new MiniSearch({
      fields: ['heading', 'lessonTitle', 'keyPoints', 'text'],
      storeFields: ['courseId', 'courseTitle', 'lesson', 'lessonTitle', 'heading', 'kind', 'anchor', 'body', 'text'],
      tokenize: tokenizeCjk,
      searchOptions: { boost: { heading: 2.5, lessonTitle: 1.4, keyPoints: 1.2 }, combineWith: 'OR' },
    });
    for (const ch of chunks) {
      idx.add(ch);
      CHUNK_MAP.set(ch.id, ch);
    }
    INDEXES.set(course.id, idx);
    STATS.push({ courseId: course.id, chunks: chunks.length, lessons: (course.lessons || []).length });
  }
}
buildIndexes();

function clip(s, max) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

// 引用卡片预览给前端看：去掉 Markdown 标记，把简单 LaTeX 公式转成可读纯文本（上下文里的原文不动）
function plainMath(expr) {
  return String(expr || '')
    .replace(/\\(?:mathrm|text|mathbf|mathbb|operatorname)\{([^{}]*)\}/g, '$1')
    .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '$1/$2')
    .replace(/\\sqrt\{([^{}]*)\}/g, '√($1)')
    .replace(/\\cdot/g, '·').replace(/\\times/g, '×').replace(/\\partial/g, '∂')
    .replace(/\\alpha/g, 'α').replace(/\\beta/g, 'β').replace(/\\theta/g, 'θ')
    .replace(/\\lambda/g, 'λ').replace(/\\sum/g, 'Σ').replace(/\\top/g, 'ᵀ')
    .replace(/\\(?:log|max|min|exp|softmax|ReLU|Sigmoid|Tanh|MSE|BCE)/g, (m) => m.slice(1))
    .replace(/\\[a-zA-Z]+/g, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
function humanizePreview(s) {
  let t = String(s || '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1');
  t = t.replace(/\$\$([\s\S]+?)\$\$/g, (_, e) => plainMath(e));
  t = t.replace(/\$([^$\n]+?)\$/g, (_, e) => plainMath(e));
  return t.replace(/\s+/g, ' ').trim();
}

function toRef(hit) {
  const ch = CHUNK_MAP.get(hit.id) || hit;
  return {
    id: hit.id,
    courseId: ch.courseId,
    lesson: Number(ch.lesson) || 0,
    lessonTitle: ch.lessonTitle || '',
    heading: ch.heading || '',
    kind: ch.kind || 'section',
    anchor: ch.anchor || ch.kind || 'intro',
    preview: clip(humanizePreview(ch.body || ch.text || ''), 92),
  };
}

function fallbackRefs(courseId, opts = {}) {
  const course = getCourse(courseId);
  if (!course) return [];
  let lessonIdx = Number.isInteger(opts.lesson) ? opts.lesson : -1;
  if (lessonIdx < 0 && opts.focusNode) {
    const graph = getGraph(course);
    const node = graph.nodes.find((n) => n.id === opts.focusNode);
    if (node) lessonIdx = Number(node.lesson);
  }
  if (lessonIdx < 0) lessonIdx = 0;
  const lesson = (course.lessons || [])[lessonIdx];
  if (!lesson) return [];
  const chunks = [];
  // 从本课导语、本节要点和该知识点对应的小节里取 1~2 条，按顺序尽量贴近聚焦知识点
  const all = [];
  for (const [id, ch] of CHUNK_MAP.entries()) {
    if (ch.courseId === courseId && ch.lesson === lessonIdx) all.push(ch);
  }
  const intro = all.find((c) => c.kind === 'intro');
  const kp = all.find((c) => c.kind === 'keypoints');
  if (intro) chunks.push(intro);
  if (kp) chunks.push(kp);
  return chunks.slice(0, 2).map((ch) => toRef({ id: ch.id }));
}

/**
 * 检索内置课程原文。
 * @returns {{ refs: Array, block: string, matched: boolean }}
 */
function retrieveCourseContext(courseId, query, opts = {}) {
  const course = getCourse(courseId);
  if (!course) return { refs: [], block: '', matched: false };
  const idx = INDEXES.get(course.id);
  const cleanQuery = (v) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const pickRefs = (qq) => {
    const qTokens = tokenizeCjk(qq);
    if (!idx || !qq || !qTokens.length) return [];
    let hits = [];
    try {
      hits = idx.search(qq, { prefix: (term) => /^[a-z0-9]/.test(term) && term.length >= 2, fuzzy: false });
    } catch { hits = []; }
    // 已过滤疑问词；MiniSearch 仍要求至少命中一个查询词才返回，单技术词（如 Adam / zero_grad）也保留
    const useful = hits.filter((h) => Array.isArray(h.terms) && h.terms.length >= 1 && h.score > 0);
    const out = [];
    const seenHeadings = new Set();
    const perLesson = new Map();
    for (const h of useful) {
      const ref = toRef(h);
      const key = `${ref.lesson}:${ref.heading}`;
      if (seenHeadings.has(key)) continue;
      if ((perLesson.get(ref.lesson) || 0) >= 2) continue;
      seenHeadings.add(key);
      perLesson.set(ref.lesson, (perLesson.get(ref.lesson) || 0) + 1);
      out.push(ref);
      if (out.length >= MAX_REFS) break;
    }
    return out;
  };
  // 当前问题（如“为什么？”“再举个例子”这类追问）检索不到时，沿用上一轮学员问题再检索一次
  let refs = pickRefs(cleanQuery(query));
  if (!refs.length && opts.previousQuery) refs = pickRefs(cleanQuery(opts.previousQuery));
  const matched = refs.length > 0;
  if (!matched) refs = fallbackRefs(course.id, opts);
  if (!refs.length) return { refs: [], block: '', matched: false };

  const lines = [];
  lines.push('## 课程原文检索（来自内置课程，按问题相关度返回）');
  if (matched) {
    lines.push('下列片段由平台从课程知识库实时检索，回答时优先据此解释概念、公式与例子；引用时自然说明出处（第几课 + 小节名），不要编造原文没有的数字或内容。');
  } else {
    lines.push('没有检索到与问题高度匹配的原文，下面是当前聚焦课时的导语/要点，可作为带学背景参考；如果与问题无关可忽略，并按通用知识作答。');
  }
  let used = 0;
  refs.forEach((ref, i) => {
    const ch = CHUNK_MAP.get(ref.id);
    if (!ch) return;
    let body = ch.text || ch.body || '';
    if (ch.kind === 'section' && ch.body) body = ch.body;
    const snippet = clip(body, SNIPPET_CHARS);
    const line = `[${i + 1}] 第 ${ref.lesson + 1} 课《${ref.lessonTitle}》· ${ref.heading}\n${snippet}`;
    if (used + line.length > MAX_CONTEXT_CHARS) return;
    used += line.length + 2;
    lines.push(line);
  });
  return { refs, block: lines.join('\n'), matched };
}

function searchStats() {
  return STATS.map((s) => ({ ...s }));
}

module.exports = { retrieveCourseContext, searchStats, tokenizeCjk, buildChunks };
