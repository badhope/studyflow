/* 学习不通 StudyFlow · v0.23.0 课堂互动补齐：共享白板 / 举手队列 / 知识竞赛
   - 参考 BigBlueButton 的白板·举手·课堂分析、ClassQuiz 的实时答题·倒计时·计分·排行榜
   - 原创原生 DOM + Canvas 实现；不替换现有 LiveKit / SRS 直播，只补课堂互动能力 */
import escapeHtml from './vendor/escape-html.esm.js';

const esc = (s) => escapeHtml(s == null ? '' : s);
const activeCleanups = new Set();

export function disposeClassroomExtras() {
  for (const fn of [...activeCleanups]) {
    try { fn(); } catch { /* ignore */ }
  }
  activeCleanups.clear();
}

function fmtTime(v) {
  if (!v) return '';
  try {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return String(v);
    return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch { return String(v); }
}

export function mountClassroomExtras(root, opts = {}) {
  disposeClassroomExtras();
  const { classId, role, api, toast } = opts;
  if (!root || !classId || !api) return () => {};
  const cleanups = [];

  /* ---------------- 共享白板 ---------------- */
  const wbSlot = root.querySelector('[data-ce-whiteboard]');
  if (wbSlot) cleanups.push(initWhiteboard(wbSlot, { classId, api, toast }));

  /* ---------------- 举手队列 ---------------- */
  const handSlot = root.querySelector('[data-ce-hands]');
  if (handSlot) cleanups.push(initHands(handSlot, { classId, role, api, toast }));

  /* ---------------- 知识竞赛 ---------------- */
  const compSlot = root.querySelector('[data-ce-competition]');
  if (compSlot) cleanups.push(initCompetition(compSlot, { classId, role, api, toast, quizzes: opts.quizzes || [] }));

  const cleanup = () => { for (const fn of cleanups.splice(0)) { try { fn(); } catch { /* ignore */ } } };
  activeCleanups.add(cleanup);
  return cleanup;
}

function initWhiteboard(slot, { classId, api, toast }) {
  slot.innerHTML = `
    <div class="ce-wb">
      <div class="ce-wb-toolbar">
        <label class="ce-wb-color"><span>颜色</span><input type="color" data-wb-color value="#0d9478" aria-label="画笔颜色" /></label>
        <label class="ce-wb-width"><span>粗细</span><select data-wb-width aria-label="画笔粗细"><option value="3">细</option><option value="5" selected>中</option><option value="9">粗</option></select></label>
        <button type="button" class="dv-btn" data-wb-undo>撤销</button>
        <button type="button" class="dv-btn" data-wb-clear>清空</button>
        <button type="button" class="dv-btn primary" data-wb-save>保存白板</button>
        <span class="ce-wb-status" data-wb-status role="status">正在读取白板…</span>
      </div>
      <div class="ce-wb-wrap"><canvas class="ce-wb-canvas" data-wb-canvas aria-label="课堂共享白板：拖动鼠标或手指绘图"></canvas></div>
      <p class="ce-wb-hint">全班共享：拖动鼠标 / 手指在白板上画，停笔后自动保存，其他同学与老师的页面约 4 秒内同步；清空后也会同步。</p>
    </div>`;
  const canvas = slot.querySelector('[data-wb-canvas]');
  const wrap = slot.querySelector('.ce-wb-wrap');
  const colorEl = slot.querySelector('[data-wb-color]');
  const widthEl = slot.querySelector('[data-wb-width]');
  const statusEl = slot.querySelector('[data-wb-status]');
  const undoBtn = slot.querySelector('[data-wb-undo]');
  const clearBtn = slot.querySelector('[data-wb-clear]');
  const saveBtn = slot.querySelector('[data-wb-save]');
  let strokes = [];
  let drawing = null;
  let dirty = false;
  let updatedAt = '';
  let saveTimer = 0;
  let pollTimer = 0;
  let W = 620, H = 340, dpr = Math.min(2, window.devicePixelRatio || 1);
  let disposed = false;
  const ctx = canvas.getContext('2d');

  function setStatus(msg, kind = '') {
    if (!statusEl) return;
    statusEl.textContent = msg || '';
    statusEl.className = `ce-wb-status${kind ? ` is-${kind}` : ''}`;
  }
  function resize() {
    const rect = wrap.getBoundingClientRect();
    W = Math.max(300, Math.round(rect.width || 620));
    H = Math.max(200, Math.round(W * 0.54));
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    canvas.style.height = `${H}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }
  function drawStroke(st, W_, H_) {
    if (!st || !Array.isArray(st.points) || st.points.length < 1) return;
    ctx.strokeStyle = st.color || '#0d9478';
    ctx.fillStyle = st.color || '#0d9478';
    ctx.lineWidth = Math.max(1, (Number(st.width) || 4) * (W_ / 640));
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (st.points.length === 1) {
      const [x, y] = st.points[0];
      ctx.beginPath(); ctx.arc(x * W_, y * H_, Math.max(1, ctx.lineWidth / 2), 0, Math.PI * 2); ctx.fill();
      return;
    }
    ctx.beginPath();
    st.points.forEach((pt, i) => { if (i === 0) ctx.moveTo(pt[0] * W_, pt[1] * H_); else ctx.lineTo(pt[0] * W_, pt[1] * H_); });
    ctx.stroke();
  }
  function draw() {
    ctx.fillStyle = '#fffdf7';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.strokeStyle = 'rgba(13, 148, 120, 0.07)'; ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 28) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 28) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    ctx.restore();
    strokes.forEach((st) => drawStroke(st, W, H));
    if (drawing) drawStroke(drawing, W, H);
  }
  function pointFromEvent(ev) {
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (ev.clientY - rect.top) / Math.max(1, rect.height)));
    return [Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000];
  }
  async function saveNow() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
    if (disposed) return;
    setStatus('正在保存白板…');
    try {
      const r = await api(`/api/classes/${classId}/whiteboard`, { method: 'PUT', body: { strokes } });
      dirty = false; updatedAt = r.updatedAt || updatedAt;
      setStatus(`已保存 ${strokes.length} 条笔画${r.updatedByName ? ` · ${r.updatedByName}` : ''}`, 'ok');
    } catch (e) {
      setStatus(e.message || '保存失败', 'error');
      toast?.(e.message || '白板保存失败', 'error');
    }
  }
  function scheduleSave(ms = 650) {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveTimer = 0; if (dirty && !drawing) saveNow(); }, ms);
  }
  function onDown(ev) {
    if (ev.button != null && ev.button !== 0) return;
    ev.preventDefault();
    try { canvas.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
    drawing = { points: [pointFromEvent(ev)], color: colorEl.value || '#0d9478', width: Number(widthEl.value) || 5 };
    dirty = true; draw();
  }
  function onMove(ev) {
    if (!drawing) return;
    ev.preventDefault();
    drawing.points.push(pointFromEvent(ev));
    if (drawing.points.length > 1200) drawing.points = drawing.points.slice(-1200);
    draw();
  }
  function onUp() {
    if (!drawing) return;
    if (drawing.points.length >= 2) strokes.push(drawing);
    drawing = null;
    if (strokes.length > 500) strokes = strokes.slice(-500);
    dirty = true; draw(); setStatus('笔画已记录，稍后自动保存…');
    scheduleSave();
  }
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('pointerleave', (ev) => { if (drawing && ev.buttons === 0) onUp(); });
  undoBtn.addEventListener('click', () => {
    if (drawing) return;
    if (!strokes.length) { toast?.('白板还没有笔画', 'error'); return; }
    strokes.pop(); dirty = true; draw(); scheduleSave(200);
  });
  clearBtn.addEventListener('click', () => {
    if (drawing) return;
    strokes = []; dirty = true; draw(); saveNow();
  });
  saveBtn.addEventListener('click', () => { saveNow(); });
  window.addEventListener('resize', resize);
  let ro = null;
  try { if (window.ResizeObserver) { ro = new ResizeObserver(resize); ro.observe(wrap); } } catch { /* ignore */ }

  async function load(force = false) {
    try {
      const r = await api(`/api/classes/${classId}/whiteboard`);
      if (disposed) return;
      if (!drawing && (force || !dirty)) {
        strokes = Array.isArray(r.strokes) ? r.strokes : [];
        updatedAt = r.updatedAt || '';
        draw();
        setStatus(strokes.length ? `已同步白板 · ${strokes.length} 条笔画${r.updatedByName ? ` · ${r.updatedByName}` : ''}` : '白板还是空的，开始画第一笔吧', '');
      }
    } catch (e) { if (!disposed) setStatus(e.message || '读取白板失败', 'error'); }
  }
  resize();
  load(true);
  pollTimer = setInterval(() => { if (!dirty && !drawing) load(false); }, 4500);

  return () => {
    disposed = true;
    window.removeEventListener('resize', resize);
    try { ro?.disconnect(); } catch { /* ignore */ }
    if (saveTimer) clearTimeout(saveTimer);
    if (pollTimer) clearInterval(pollTimer);
  };
}

function initHands(slot, { classId, role, api, toast }) {
  let hands = [];
  let myRaised = false;
  let busy = false;
  let timer = 0;
  if (role === 'teacher') {
    slot.innerHTML = `<div class="ce-hands ce-hands-teacher">
      <div class="ce-hands-head"><span class="ce-hands-badge" data-hand-count>0 人</span><span class="ce-hands-tip">学员在课堂页点「举手提问」后会出现在这里，回应后进入已处理记录。</span></div>
      <div class="ce-hands-list" data-hand-list><div class="ce-empty">正在读取举手队列…</div></div>
    </div>`;
  } else {
    slot.innerHTML = `<div class="ce-hands ce-hands-student">
      <div class="ce-hands-form"><input class="input small" data-hand-note maxlength="120" placeholder="想请教的问题（可选），例如：反向传播第 2 步没听懂" /><button type="button" class="btn small primary" data-hand-toggle>✋ 举手提问</button></div>
      <div class="ce-hands-list" data-hand-list><div class="ce-empty">还没有人举手。</div></div>
    </div>`;
  }
  const listEl = slot.querySelector('[data-hand-list]');
  const countEl = slot.querySelector('[data-hand-count]');
  const toggleBtn = slot.querySelector('[data-hand-toggle]');
  const noteEl = slot.querySelector('[data-hand-note]');
  function paint() {
    if (countEl) countEl.textContent = `${hands.length} 人`;
    if (toggleBtn) {
      toggleBtn.textContent = myRaised ? '放下手' : '✋ 举手提问';
      toggleBtn.classList.toggle('is-raised', myRaised);
    }
    if (!listEl) return;
    if (!hands.length) { listEl.innerHTML = `<div class="ce-empty">${role === 'teacher' ? '当前没有学员举手。' : '还没有人举手。'}</div>`; return; }
    listEl.innerHTML = hands.map((h) => `<div class="ce-hand-row${h.mine ? ' mine' : ''}">
      <span class="ce-hand-avatar">✋</span>
      <div class="ce-hand-main"><b>${esc(h.name)}${h.mine ? '（我）' : ''}</b>${h.note ? `<p>${esc(h.note)}</p>` : '<p class="muted">未填写问题说明</p>'}</div>
      <span class="ce-hand-time">${esc(fmtTime(h.createdAt))}</span>
      ${role === 'teacher' ? `<button type="button" class="dv-btn" data-hand-handle="${h.id}">已回应</button>` : ''}
    </div>`).join('');
  }
  async function load() {
    try {
      const r = await api(`/api/classes/${classId}/hands`);
      hands = Array.isArray(r.hands) ? r.hands : [];
      myRaised = !!r.myRaised;
      paint();
    } catch { /* 保留上次列表 */ }
  }
  if (toggleBtn) toggleBtn.addEventListener('click', async () => {
    if (busy) return;
    busy = true; toggleBtn.disabled = true;
    try {
      if (myRaised) {
        const r = await api(`/api/student/classes/${classId}/hands/lower`, { method: 'POST', body: {} });
        hands = r.hands || hands; myRaised = false; toast?.('已放下手', 'ok');
      } else {
        const r = await api(`/api/student/classes/${classId}/hands`, { method: 'POST', body: { note: noteEl ? noteEl.value : '' } });
        hands = r.hands || hands; myRaised = true; toast?.('已举手，等待老师回应', 'ok');
        if (noteEl) noteEl.value = '';
      }
      paint();
    } catch (e) { toast?.(e.message || '操作失败', 'error'); }
    finally { busy = false; if (toggleBtn) toggleBtn.disabled = false; }
  });
  if (role === 'teacher') {
    listEl.addEventListener('click', async (ev) => {
      const btn = ev.target.closest('[data-hand-handle]');
      if (!btn || busy) return;
      busy = true; btn.disabled = true;
      try {
        const r = await api(`/api/teacher/classes/${classId}/hands/${Number(btn.dataset.handHandle)}/handle`, { method: 'POST', body: {} });
        hands = r.hands || []; toast?.('已回应这位学员的举手', 'ok'); paint();
      } catch (e) { toast?.(e.message || '操作失败', 'error'); }
      finally { busy = false; }
    });
  }
  load();
  timer = setInterval(load, 4000);
  return () => { if (timer) clearInterval(timer); };
}

function initCompetition(slot, { classId, role, api, toast, quizzes = [] }) {
  const cleanups = [];
  if (role === 'teacher') {
    const quizOpts = quizzes.length
      ? quizzes.map((q) => `<option value="${q.id}">${esc(q.title)}</option>`).join('')
      : '<option value="">请先创建随堂测验</option>';
    slot.innerHTML = `<div class="ce-comp ce-comp-teacher">
      <div class="ce-comp-start">
        <div class="ce-comp-start-row">
          <label><span>选择题库测验</span><select class="input small" data-comp-quiz ${quizzes.length ? '' : 'disabled'}>${quizOpts}</select></label>
          <label><span>每题秒数</span><select class="input small" data-comp-seconds><option value="20" selected>20 秒</option><option value="30">30 秒</option><option value="15">15 秒</option><option value="45">45 秒</option></select></label>
          <label class="ce-comp-title"><span>竞赛标题（可选）</span><input class="input small" data-comp-title maxlength="120" placeholder="例如：第 5 课注意力抢分赛" /></label>
          <button type="button" class="dv-btn primary" data-comp-start ${quizzes.length ? '' : 'disabled'}>▶ 开始竞赛</button>
        </div>
        <p class="ce-comp-note">从本班随堂测验里抽取单选题生成竞赛：每题独立倒计时，按「答对 + 速度」实时计分，学员端自动出现题目与排行榜。</p>
      </div>
      <div data-comp-active><div class="ce-empty">正在读取竞赛…</div></div>
    </div>`;
    const activeEl = slot.querySelector('[data-comp-active]');
    let comps = [];
    let busy = false;
    let timer = 0;
    function paint() {
      const comp = comps[0];
      if (!comp) { activeEl.innerHTML = '<div class="ce-empty">还没有竞赛。选择一个随堂测验，点「开始竞赛」即可发起第一场。</div>'; return; }
      const open = comp.status === 'open';
      const leaderboard = Array.isArray(comp.leaderboard) ? comp.leaderboard : [];
      const answered = leaderboard.reduce((s, r) => s + Number(r.answered || 0), 0);
      activeEl.innerHTML = `<div class="ce-comp-card">
        <div class="ce-comp-head"><div><b>${esc(comp.title)}</b><span class="tag ${open ? 'amber' : 'grey'}">${open ? '进行中' : '已结束'}</span></div>
          <div class="ce-comp-meta">${comp.questionCount} 题 · 每题 ${comp.secondsPerQ} 秒${open ? ` · 第 ${Math.min(comp.currentIdx + 1, comp.questionCount)} / ${comp.questionCount} 题` : ''}</div></div>
        <div class="ce-comp-stats"><span>已作答 <b>${answered}</b> 人次</span><span>${open ? '学员端每 1.5 秒自动刷新' : `结束于 ${esc(fmtTime(comp.endedAt))}`}</span>${open ? `<button type="button" class="dv-btn" data-comp-close="${comp.id}">■ 结束竞赛</button>` : ''}</div>
        <div class="ce-comp-lb"><div class="ce-comp-lb-title">实时排行榜</div>${leaderboard.length ? `<table class="table"><thead><tr><th>名次</th><th>学员</th><th>得分</th><th>答对</th></tr></thead><tbody>${leaderboard.slice(0, 10).map((r) => `<tr class="${r.rank === 1 ? 'top1' : ''}"><td><b>${r.rank}</b></td><td>${esc(r.name)}</td><td><b>${r.score}</b></td><td>${r.correct}/${comp.questionCount}</td></tr>`).join('')}</tbody></table>` : '<div class="ce-empty">还没有学员作答，排行榜空着。</div>'}</div>
        ${comps.length > 1 ? `<details class="ce-comp-history"><summary>历史竞赛（${comps.length - 1}）</summary><ul>${comps.slice(1).map((c) => `<li><b>${esc(c.title)}</b><span>${c.status === 'closed' ? '已结束' : c.status}</span><em>${c.leaderboard && c.leaderboard[0] ? `冠军 ${esc(c.leaderboard[0].name)} ${c.leaderboard[0].score} 分` : '无人作答'}</em></li>`).join('')}</ul></details>` : ''}
      </div>`;
    }
    async function load() {
      try {
        const r = await api(`/api/teacher/classes/${classId}/competitions`);
        comps = Array.isArray(r.competitions) ? r.competitions : [];
        paint();
      } catch { /* ignore */ }
    }
    slot.addEventListener('click', async (ev) => {
      if (busy) return;
      const start = ev.target.closest('[data-comp-start]');
      if (start) {
        const quizId = Number(slot.querySelector('[data-comp-quiz]')?.value || 0);
        if (!quizId) { toast?.('请先选择随堂测验', 'error'); return; }
        busy = true; start.disabled = true;
        try {
          const r = await api(`/api/teacher/classes/${classId}/competitions`, { method: 'POST', body: {
            quizId, secondsPerQ: Number(slot.querySelector('[data-comp-seconds]')?.value || 20),
            title: slot.querySelector('[data-comp-title]')?.value || '',
          } });
          toast?.(r.message || '竞赛已开始', 'ok');
          await load();
        } catch (e) { toast?.(e.message || '创建竞赛失败', 'error'); }
        finally { busy = false; if (start.isConnected) start.disabled = false; }
        return;
      }
      const close = ev.target.closest('[data-comp-close]');
      if (close) {
        busy = true; close.disabled = true;
        try {
          const r = await api(`/api/teacher/competitions/${Number(close.dataset.compClose)}/close`, { method: 'POST', body: {} });
          toast?.(r.message || '竞赛已结束', 'ok');
          await load();
        } catch (e) { toast?.(e.message || '结束失败', 'error'); }
        finally { busy = false; }
      }
    });
    load();
    timer = setInterval(load, 3500);
    cleanups.push(() => { if (timer) clearInterval(timer); });
    return () => cleanups.forEach((fn) => fn());
  }

  // 学员端：按服务端当前题号与倒计时显示，先答先得分
  slot.innerHTML = `<div class="ce-comp ce-comp-student" data-comp-student><div class="ce-empty">正在读取课堂竞赛…</div></div>`;
  const wrap = slot.querySelector('[data-comp-student]');
  let comp = null;
  let fetchedAt = 0;
  let busy = false;
  let refreshing = false;
  const lastResults = {};
  function countdownLeft() {
    if (!comp || comp.finished) return 0;
    const elapsed = (Date.now() - fetchedAt) / 1000;
    return Math.max(0, Math.ceil((Number(comp.secondsLeftInQuestion) || 0) - elapsed));
  }
  function paint() {
    if (!comp) { wrap.innerHTML = '<div class="ce-empty">老师还没有发起知识竞赛。发起后这里会自动出现题目、倒计时和排行榜。</div>'; return; }
    const open = comp.status === 'open';
    const qCount = comp.questionCount || 0;
    const finished = comp.finished || comp.currentIdx >= qCount;
    const lb = Array.isArray(comp.leaderboard) ? comp.leaderboard : [];
    const myAnswers = Array.isArray(comp.myAnswers) ? comp.myAnswers : [];
    const curIdx = Math.min(comp.currentIdx || 0, Math.max(0, qCount - 1));
    const curQ = Array.isArray(comp.questions) ? comp.questions[curIdx] : null;
    const ans = myAnswers.find((a) => Number(a.questionIdx) === curIdx);
    const last = lastResults[curIdx];
    let playHtml = '';
    if (!open) {
      playHtml = `<div class="ce-comp-finished">竞赛已结束。${comp.myTotal != null ? `你的总分 <b>${comp.myTotal}</b> 分` : ''}</div>`;
    } else if (finished) {
      playHtml = `<div class="ce-comp-finished">全部 ${qCount} 题已作答完毕，等待老师结束竞赛；你的总分 <b>${comp.myTotal || 0}</b> 分。</div>`;
    } else if (curQ) {
      const options = (curQ.options || []).map((opt, oi) => {
        let cls = '';
        let disabled = '';
        if (ans) {
          disabled = 'disabled';
          if (Number(ans.optionIdx) === oi) cls = ans.correct ? 'correct' : 'wrong';
          if (last && Number(last.answer) === oi && !ans.correct) cls += ' answer';
        }
        return `<button type="button" class="ce-comp-opt ${cls}" data-comp-opt="${oi}" ${disabled}>${String.fromCharCode(65 + oi)}. ${esc(opt)}</button>`;
      }).join('');
      const resultHtml = ans ? `<div class="ce-comp-result ${ans.correct ? 'ok' : 'bad'}">${ans.correct ? `✓ 答对了！+${ans.score} 分（用时 ${(Number(ans.elapsedMs) / 1000).toFixed(1)} 秒）` : `✗ 答错了${last && last.answer != null ? `，正确答案是 ${String.fromCharCode(65 + last.answer)}` : ''}`}${last && last.explain ? `<p>${esc(last.explain)}</p>` : ''}</div>` : '';
      playHtml = `<div class="ce-comp-question">
        <div class="ce-comp-qhead"><span>第 ${curIdx + 1} / ${qCount} 题</span><span class="ce-comp-timer" data-comp-timer>⏱ ${countdownLeft()} 秒</span></div>
        <h3>${esc(curQ.q)}</h3>
        <div class="ce-comp-opts">${options}</div>
        ${resultHtml}
      </div>`;
    }
    wrap.innerHTML = `<div class="ce-comp-card">
      <div class="ce-comp-head"><div><b>${esc(comp.title)}</b><span class="tag ${open ? 'amber' : 'grey'}">${open ? '进行中' : '已结束'}</span></div>
        <div class="ce-comp-meta">${qCount} 题 · 每题 ${comp.secondsPerQ} 秒${open && !finished ? ` · 当前第 ${curIdx + 1} 题` : ''}</div></div>
      <div class="ce-comp-play">${playHtml}</div>
      <div class="ce-comp-lb"><div class="ce-comp-lb-title">实时排行榜 · 我的总分 ${comp.myTotal != null ? comp.myTotal : myAnswers.reduce((s, a) => s + Number(a.score || 0), 0)}</div>
        ${lb.length ? `<div class="ce-comp-lb-list">${lb.slice(0, 8).map((r) => `<div class="ce-comp-lb-row${r.userId === comp.myUserId ? ' mine' : ''}"><b>${r.rank}</b><span>${esc(r.name)}</span><i>${r.correct}/${qCount}</i><em>${r.score} 分</em></div>`).join('')}</div>` : '<div class="ce-empty">还没有人得分，第一个答题吧。</div>'}</div>
    </div>`;
  }
  async function load() {
    if (refreshing) return;
    refreshing = true;
    try {
      const r = await api(`/api/student/classes/${classId}/competition`);
      comp = r.competition || null;
      fetchedAt = Date.now();
      if (comp && comp.myAnswers && !comp.myUserId) {
        // 让排行榜高亮当前用户（按名字兜底不可靠时由服务端 leaderboard 的 userId 与下面的推断共同处理）
        comp.myUserId = null;
      }
      paint();
    } catch { /* keep previous */ }
    finally { refreshing = false; }
  }
  wrap.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-comp-opt]');
    if (!btn || busy || !comp) return;
    const qIdx = Math.min(comp.currentIdx || 0, Math.max(0, (comp.questionCount || 1) - 1));
    const optIdx = Number(btn.dataset.compOpt);
    busy = true; btn.disabled = true;
    try {
      const r = await api(`/api/student/classes/${classId}/competitions/${comp.id}/answer`, { method: 'POST', body: { questionIdx: qIdx, optionIdx: optIdx } });
      lastResults[qIdx] = { answer: r.answer, explain: r.explain, already: !!r.already };
      toast?.(r.already ? '这道题你已经作答过了' : (r.correct ? `答对了！+${r.score} 分` : '答错了，下一题继续加油'), r.correct ? 'ok' : 'error');
      await load();
    } catch (e) { toast?.(e.message || '作答失败', 'error'); }
    finally { busy = false; if (btn.isConnected) btn.disabled = false; }
  });
  load();
  const poll = setInterval(load, 1600);
  const tick = setInterval(() => {
    const el = wrap.querySelector('[data-comp-timer]');
    if (el) el.textContent = `⏱ ${countdownLeft()} 秒`;
    if (comp && !comp.finished && countdownLeft() <= 0 && !refreshing) load();
  }, 300);
  return () => { clearInterval(poll); clearInterval(tick); };
}
