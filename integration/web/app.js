/* 知行课堂 · 教学工作台 前端（无构建，纯 ES2020） */
(() => {
  'use strict';

  const appEl = document.getElementById('app');
  const toastEl = document.getElementById('toast');
  // 扫码签到：/?signin=CODE 进入时记下签到码，登录后自动签到
  const bootParams = new URLSearchParams(location.search);
  const scannedSignin = (bootParams.get('signin') || '').trim().toUpperCase() || null;
  if (bootParams.has('signin')) {
    bootParams.delete('signin');
    const qs = bootParams.toString();
    history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : '') + location.hash);
  }
  const state = { me: null, links: null, timer: null, pickResult: null, modal: null, pendingSignin: scannedSignin };

  // ------------------------------------------------------------------ 工具
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const pad = (n) => String(n).padStart(2, '0');
  const parseDate = (s) => (s ? new Date(String(s).replace(' ', 'T')) : null);
  const fmtClock = (s) => { const d = parseDate(s); return d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : ''; };
  const fmtDateTime = (s) => { const d = parseDate(s); return d ? `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}` : ''; };
  const fmtDur = (sec) => {
    sec = Number(sec || 0);
    if (sec < 60) return `${sec} 秒`;
    if (sec < 3600) return `${Math.floor(sec / 60)} 分 ${sec % 60} 秒`;
    return `${(sec / 3600).toFixed(1)} 小时`;
  };
  const fmtDurShort = (sec) => {
    sec = Number(sec || 0);
    if (sec < 60) return `${sec} 秒`;
    if (sec < 3600) return `${Math.round(sec / 60)} 分钟`;
    return `${(sec / 3600).toFixed(1)} 小时`;
  };
  const greeting = () => { const h = new Date().getHours(); return h < 6 ? '夜深了' : h < 9 ? '早上好' : h < 12 ? '上午好' : h < 14 ? '中午好' : h < 18 ? '下午好' : '晚上好'; };
  const todayText = () => { const d = new Date(); const w = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()]; return `${d.getMonth() + 1} 月 ${d.getDate()} 日 · 星期${w}`; };
  const initial = (name) => (name || '?').trim().slice(0, 1).toUpperCase();

  let toastTimer = null;
  function toast(msg, kind = '') {
    toastEl.textContent = msg;
    toastEl.className = `toast ${kind}`;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2400);
  }

  async function api(path, { method = 'GET', body } = {}) {
    const res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch { /* ignore */ }
    if (res.status === 401 && path !== '/api/auth/login') {
      state.me = null;
      renderLogin();
      throw new Error('请先登录');
    }
    if (!res.ok) throw new Error((data && data.error) || `请求失败（${res.status}）`);
    return data;
  }

  function clearTimer() {
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
  }
  function closeModal() {
    if (state.modal) { state.modal.remove(); state.modal = null; }
  }

  // ------------------------------------------------------------------ 顶栏
  function topbar() {
    const m = state.me;
    const isTeacher = m.role === 'teacher';
    return `
    <header class="topbar">
      <div class="topbar-inner">
        <div class="brand" id="brand-home">
          <div class="brand-mark">知</div>
          <div>
            <div class="brand-name">知行课堂</div>
            <div class="brand-sub">Teaching Hub</div>
          </div>
        </div>
        <div class="topbar-spacer"></div>
        <a class="link-btn" href="${esc(state.links.pc)}" target="_blank" rel="noopener">学习端 ↗</a>
        ${isTeacher ? `<a class="link-btn" href="${esc(state.links.admin)}" target="_blank" rel="noopener">管理后台 ↗</a>` : `<a class="link-btn" href="${esc(state.links.exam)}" target="_blank" rel="noopener">考试系统 ↗</a>`}
        <div class="user-chip">
          <div class="user-avatar">${esc(initial(m.name))}</div>
          <div class="user-meta"><b>${esc(m.name)}</b><span class="role-badge ${isTeacher ? 'teacher' : ''}">${isTeacher ? '教师' : '学员'}</span></div>
        </div>
        <button class="link-btn" id="logout-btn">退出</button>
      </div>
    </header>`;
  }

  function bindTopbar() {
    const brand = $('#brand-home');
    if (brand) brand.addEventListener('click', () => { location.hash = state.me.role === 'teacher' ? '#/teacher' : '#/student'; });
    const out = $('#logout-btn');
    if (out) out.addEventListener('click', async () => {
      try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
      state.me = null;
      renderLogin();
    });
  }

  function eventText(e) {
    const who = e.userName || (e.actorRole === 'teacher' ? '教师' : '学员');
    const p = e.payload || {};
    switch (e.eventType) {
      case 'login': return `${who} 登录了工作台`;
      case 'sign_in': return `${who} 完成签到${p.title ? `「${esc(p.title)}」` : ''}`;
      case 'signin_start': return `${who} 发起了签到${p.title ? `「${esc(p.title)}」` : ''}`;
      case 'signin_close': return `${who} 结束了签到，出勤 ${p.count ?? '-'} 人`;
      case 'class_create': return `${who} 创建了班级「${esc(p.name || '')}」`;
      case 'member_add': return `${who} 添加了 ${Array.isArray(p.userIds) ? p.userIds.length : 0} 名学员`;
      case 'course_bind': return `${who} 将课程${p.title ? `「${esc(p.title)}」` : ''}加入班级`;
      case 'task_point_create': return `${who} 新建任务点「${esc(p.title || '')}」`;
      case 'random_pick': return `${who} 随机选中了 ${(p.picked || []).map(esc).join('、')}`;
      case 'quiz_create': return `${who} 发布了随堂测验「${esc(p.title || '')}」，共 ${p.questionCount ?? '-'} 题`;
      case 'quiz_submit': return `${who} 提交了测验「${esc(p.title || '')}」，得分 ${p.score ?? '-'} 分${p.passed ? '（及格）' : ''}`;
      case 'quiz_close': return `${who} 结束了测验「${esc(p.title || '')}」`;
      case 'quiz_reopen': return `${who} 重新开放了测验「${esc(p.title || '')}」`;
      case 'quiz_delete': return `${who} 删除了测验「${esc(p.title || '')}」`;
      case 'homework_create': return `${who} 发布了作业「${esc(p.title || '')}」`;
      case 'homework_submit': return `${who} ${p.resubmit ? '重新提交' : '提交'}了作业「${esc(p.title || '')}」`;
      case 'homework_grade': return `${who} 批改了作业「${esc(p.title || '')}」，得分 ${p.score ?? '-'} 分`;
      case 'homework_close': return `${who} 结束了作业「${esc(p.title || '')}」`;
      case 'homework_reopen': return `${who} 重新开放了作业「${esc(p.title || '')}」`;
      case 'homework_delete': return `${who} 删除了作业「${esc(p.title || '')}」`;
      case 'poll_create': return `${who} 发起了投票「${esc(p.question || '')}」`;
      case 'poll_vote': return `${who} 参与了投票「${esc(p.question || '')}」`;
      case 'poll_close': return `${who} 结束了投票「${esc(p.question || '')}」`;
      case 'poll_reopen': return `${who} 重新开放了投票「${esc(p.question || '')}」`;
      case 'poll_delete': return `${who} 删除了投票「${esc(p.question || '')}」`;
      case 'discussion_create': return `${who} 发起了主题讨论「${esc(p.title || '')}」`;
      case 'discussion_reply': return `${who} 回复了主题讨论「${esc(p.title || '')}」`;
      case 'discussion_delete': return `${who} 删除了主题讨论「${esc(p.title || '')}」`;
      case 'course_click': return `${who} 打开了课程${e.courseTitle ? `《${esc(e.courseTitle)}》` : ''}`;
      default: return `${who} · ${esc(e.eventType)}`;
    }
  }

  function feedHtml(events) {
    if (!events || !events.length) return `<div class="empty"><div class="big">·</div>暂时还没有学情动态</div>`;
    return `<ul class="feed">${events.map((e) => `
      <li>
        <span class="dot ${e.actorRole === 'teacher' ? 'amber' : ''}"></span>
        <div class="body">${eventText(e)}${e.className ? ` <span class="muted small">· ${esc(e.className)}</span>` : ''}</div>
        <span class="time">${fmtClock(e.occurredAt)}</span>
      </li>`).join('')}</ul>`;
  }

  function discussionListHtml(list, emptyText = '还没有主题讨论') {
    if (!list || !list.length) return `<div class="empty"><div class="big">◌</div>${esc(emptyText)}</div>`;
    return `<div class="disc-list">${list.map((x) => `
      <div class="disc-row" data-disc-id="${x.id}" role="button" tabindex="0">
        <div class="disc-ic ${x.authorRole === 'teacher' ? 'teacher' : ''}">${x.authorRole === 'teacher' ? '师' : '生'}</div>
        <div class="grow">
          <div class="flex items-center gap8 wrap"><b>${esc(x.title)}</b><span class="tag ${x.authorRole === 'teacher' ? 'teal' : 'grey'}">${x.authorRole === 'teacher' ? '教师' : '学员'}</span></div>
          <div class="small muted">${esc(x.authorName)} · ${fmtDateTime(x.createdAt)} · ${x.replyCount} 条回复${x.content ? ` · ${esc(x.content.slice(0, 46))}${x.content.length > 46 ? '…' : ''}` : ''}</div>
        </div>
        <span class="link-btn small">查看 / 回复 →</span>
      </div>`).join('')}</div>`;
  }
  function pollResultsHtml(p) {
    return `<div class="poll-results">${p.options.map((o, i) => `
      <div class="poll-res ${p.myVote != null && i === p.myVote ? 'mine' : ''}">
        <div class="flex justify-between gap8 small"><span>${esc(o.text)}${p.myVote != null && i === p.myVote ? ' <span class="tag teal">我的选择</span>' : ''}</span><span class="muted">${o.votes} 票 · ${o.percent}%</span></div>
        <div class="bar"><i style="width:${o.percent}%"></i></div>
      </div>`).join('')}</div>`;
  }

  // ------------------------------------------------------------------ 登录页
  function renderLogin() {
    clearTimer();
    closeModal();
    const demo = [
      { label: '学员 · 张三', email: 'zhangsan@example.com', pwd: 'student123', kind: 'student' },
      { label: '学员 · 李四', email: 'lisi@example.com', pwd: 'student123', kind: 'student' },
      { label: '教师 · 管理员', email: 'admin@playedu.xyz', pwd: 'playedu', kind: 'teacher' },
    ];
    appEl.innerHTML = `
    <div class="login-wrap">
      <div class="login-card">
        <section class="login-hero">
          <div class="login-brand">
            <div class="brand-mark">知</div>
            <div>
              <div class="brand-name" style="color:#fff">知行课堂</div>
              <div class="brand-sub" style="color:rgba(255,255,255,.55)">Teaching Hub</div>
            </div>
          </div>
          <h1>把课程、课堂与考试，<br/>收进同一个工作台</h1>
          <p class="lead">基于 PlayEdu 与 SurveyKing 的可商用开源组合，加上自研的教学薄层：班级、任务点、扫码签到、随堂测验与学情预警，一处登录，处处可用。</p>
          <div class="login-points">
            <div class="login-point"><span class="dot">课</span><div><b>统一账号</b><span>沿用 PlayEdu 的学员与管理员账号，一个入口进入全部教学环节</span></div></div>
            <div class="login-point"><span class="dot">务</span><div><b>任务点驱动</b><span>视频课时、整门课程与随堂测验，完成情况自动转成任务清单</span></div></div>
            <div class="login-point"><span class="dot">堂</span><div><b>课堂现场</b><span>数字 / 扫码签到、随机选人、随堂测验自动判分、学情预警实时可见</span></div></div>
          </div>
        </section>
        <section class="login-form">
          <h2>登录教学工作台</h2>
          <p class="sub">使用平台账号登录，教师与学员自动进入对应工作台</p>
          <form id="login-form" autocomplete="off">
            <div class="field"><label for="login-email">邮箱</label><input class="input" id="login-email" type="email" placeholder="name@example.com" required /></div>
            <div class="field"><label for="login-password">密码</label><input class="input" id="login-password" type="password" placeholder="请输入密码" required /></div>
            <div class="login-error" id="login-error"></div>
            <button class="btn primary" type="submit" style="width:100%;padding:11px 14px;font-size:14px">进入工作台 →</button>
          </form>
          <div class="demo-accounts">
            <div class="label">演示账号（点击自动填入）</div>
            <div class="demo-btns">
              ${demo.map((d, i) => `<button type="button" class="btn small" data-demo="${i}">${d.label}</button>`).join('')}
            </div>
          </div>
        </section>
      </div>
    </div>`;
    $$('[data-demo]').forEach((b) => b.addEventListener('click', () => {
      const d = demo[Number(b.dataset.demo)];
      $('#login-email').value = d.email;
      $('#login-password').value = d.pwd;
      $('#login-password').focus();
    }));
    $('#login-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const errEl = $('#login-error');
      errEl.textContent = '';
      const btn = ev.target.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        const d = await api('/api/auth/login', { method: 'POST', body: { email: $('#login-email').value.trim(), password: $('#login-password').value } });
        state.me = d.user;
        state.links = d.links;
        const target = d.user.role === 'teacher' ? '#/teacher' : '#/student';
        if (location.hash === target) route(); else location.hash = target;
      } catch (e) {
        errEl.textContent = e.message || '登录失败';
        btn.disabled = false;
      }
    });
  }

  // ------------------------------------------------------------------ 学员端
  async function renderStudentHome() {
    clearTimer();
    if (state.pendingSignin) {
      const code = state.pendingSignin;
      state.pendingSignin = null;
      try {
        const r = await api('/api/student/signin', { method: 'POST', body: { code } });
        toast(r.already ? `扫码签到：你已签到过「${r.title}」` : `扫码签到成功：${r.title}`, 'ok');
      } catch (e) { toast('扫码签到失败：' + e.message, 'error'); }
    }
    try {
      const [ov, clsData] = await Promise.all([api('/api/student/overview'), api('/api/student/classes')]);
      const s = ov.stats;
      const classes = clsData.classes;
      const durationVal = s.durationSeconds < 60 ? s.durationSeconds : s.durationSeconds < 3600 ? Math.round(s.durationSeconds / 60) : (s.durationSeconds / 3600).toFixed(1);
      const durationUnit = s.durationSeconds < 60 ? '秒' : s.durationSeconds < 3600 ? '分钟' : '小时';
      const activeBanner = (ov.activeSignins || []).map((a) => `
        <div class="signin-banner" data-signin-banner="${a.id}">
          <span class="pulse"></span>
          <div class="txt"><b>课堂签到进行中 · ${esc(a.className)}</b><span>${esc(a.title)} · 截止 ${fmtClock(a.expiresAt)}${a.signed ? ' · 你已签到 ✓' : ' · 输入老师投屏的签到码，或直接扫二维码'}</span></div>
          ${a.signed ? '<span class="tag green">已签到</span>' : `
          <input class="input code-input" maxlength="6" placeholder="签到码" aria-label="签到码" />
          <button class="btn warm" data-action="student-signin">立即签到</button>`}
        </div>`).join('');
      const pendingQuizzes = ov.pendingQuizzes || [];
      const quizBanner = pendingQuizzes.length ? `
        <div class="quiz-banner">
          <span class="qmark">测</span>
          <div class="txt"><b>随堂测验待完成 · ${pendingQuizzes.length} 个</b><span>${pendingQuizzes.map((z) => `${esc(z.className)}「${esc(z.title)}」`).join(' · ')} · 及格线以试卷为准，答完自动判分</span></div>
          <a class="btn warm" href="#/student/quiz/${pendingQuizzes[0].id}">去作答 →</a>
        </div>` : '';
      const pendingHomeworks = ov.pendingHomeworks || [];
      const hwBanner = pendingHomeworks.length ? `
        <div class="quiz-banner hw">
          <span class="qmark">作</span>
          <div class="txt"><b>作业待完成 · ${pendingHomeworks.length} 个</b><span>${pendingHomeworks.map((h) => `${esc(h.className)}「${esc(h.title)}」${h.deadline ? ` 截止 ${fmtDateTime(h.deadline)}` : ''}`).join(' · ')}</span></div>
          <a class="btn warm" href="#/student/homework/${pendingHomeworks[0].id}">去做作业 →</a>
        </div>` : '';

      appEl.innerHTML = `
      ${topbar()}
      <main class="page">
        <div class="hero">
          <div>
            <div class="eyebrow">学员工作台</div>
            <h1>${greeting()}，${esc(state.me.name)}</h1>
            <p class="sub">${todayText()} · 课程进度、任务点与课堂签到，都在这一页</p>
          </div>
          <div class="hero-actions">
            <a class="btn primary" href="${esc(state.links.pc)}" target="_blank" rel="noopener">进入学习端 ↗</a>
            <a class="btn" href="${esc(state.links.h5)}" target="_blank" rel="noopener">手机 H5 ↗</a>
            <a class="btn" href="${esc(state.links.exam)}" target="_blank" rel="noopener">考试系统 ↗</a>
          </div>
        </div>
        ${activeBanner}
        ${quizBanner}
        ${hwBanner}
        <div class="stat-grid">
          <div class="stat"><div class="k">在学班级</div><div class="v">${s.classCount}</div><div class="note">已加入的教学班</div></div>
          <div class="stat"><div class="k">在学课程</div><div class="v">${s.courseCount}</div><div class="note">平均进度 ${s.avgProgress}%</div></div>
          <div class="stat"><div class="k">任务点完成</div><div class="v">${s.taskDone}<small>/ ${s.taskTotal}</small></div><div class="note">${s.taskTotal ? Math.round((s.taskDone / s.taskTotal) * 100) : 0}% 已完成</div></div>
          <div class="stat accent"><div class="k">累计学习时长</div><div class="v">${durationVal}<small>${durationUnit}</small></div><div class="note">课堂签到 ${s.signinCount} 次</div></div>
        </div>
        <div class="grid-2">
          <section>
            <div class="section-title">我的班级 <span class="count">${classes.length}</span></div>
            ${classes.length ? `<div class="class-grid">${classes.map((c) => {
              const pct = c.taskTotal ? Math.round((c.taskDone / c.taskTotal) * 100) : 0;
              return `<div class="class-card">
                <div class="flex items-center justify-between"><h3>${esc(c.name)}</h3><span class="tag teal">${esc(c.term || '本学期')}</span></div>
                <div class="meta"><span>任课教师：${esc(c.teacher_name || '—')}</span><span>·</span><span>${c.member_count} 名学员</span></div>
                <div class="nums"><span><b>${c.course_count}</b>门课程</span><span><b>${c.taskDone}</b>/ ${c.taskTotal} 个任务点</span></div>
                <div class="bar-row"><div class="bar"><i style="width:${pct}%"></i></div><span class="pct">${pct}%</span></div>
                <div class="foot"><span class="muted small">点击进入班级查看课程</span><button class="btn small primary" data-class-id="${c.id}">进入班级 →</button></div>
              </div>`;
            }).join('')}</div>` : `<div class="card"><div class="empty"><div class="big">◌</div>还没有加入班级<br/><span class="small">请联系任课教师将你加入教学班</span></div></div>`}
          </section>
          <aside class="stack">
            <div class="card">
              <div class="card-head"><h2>快捷入口</h2><span class="hint">新窗口打开</span></div>
              <div class="stack">
                <a class="btn" style="width:100%;justify-content:space-between" href="${esc(state.links.pc)}" target="_blank" rel="noopener"><span>PC 学习端 · 看课 / 看视频</span><span>↗</span></a>
                <a class="btn" style="width:100%;justify-content:space-between" href="${esc(state.links.h5)}" target="_blank" rel="noopener"><span>手机 H5 · 随身学习</span><span>↗</span></a>
                <a class="btn" style="width:100%;justify-content:space-between" href="${esc(state.links.exam)}" target="_blank" rel="noopener"><span>SurveyKing · 考试与题库</span><span>↗</span></a>
              </div>
            </div>
            <div class="card">
              <div class="card-head"><h2>我的动态</h2><span class="hint">最近 8 条</span></div>
              ${feedHtml(ov.events)}
            </div>
          </aside>
        </div>
      </main>`;
      bindTopbar();
      $$('[data-class-id]').forEach((b) => b.addEventListener('click', () => { location.hash = `#/student/class/${b.dataset.classId}`; }));
      $$('[data-action="student-signin"]').forEach((b) => b.addEventListener('click', async () => {
        const input = b.parentElement.querySelector('input');
        const code = (input.value || '').trim();
        if (!code) { toast('请输入签到码', 'error'); return; }
        b.disabled = true;
        try {
          const d = await api('/api/student/signin', { method: 'POST', body: { code } });
          toast(d.already ? '你已签到过，无需重复签到' : `签到成功：${d.title}`, 'ok');
          renderStudentHome();
        } catch (e) { toast(e.message, 'error'); b.disabled = false; }
      }));
    } catch (e) {
      if (state.me) appEl.innerHTML = `${topbar()}<main class="page"><div class="card"><div class="empty">${esc(e.message)}</div></div></main>`;
    }
  }

  async function renderStudentClass(id) {
    clearTimer();
    try {
      const d = await api(`/api/student/classes/${id}`);
      const cls = d.cls;
      const activeSignins = d.signins.filter((s) => s.active);
      const banners = activeSignins.map((s) => `
        <div class="signin-banner">
          <span class="pulse"></span>
          <div class="txt"><b>课堂签到进行中 · ${esc(s.title)}</b><span>截止 ${fmtClock(s.expiresAt || s.expires_at)}${s.signed ? ' · 你已签到 ✓' : ' · 输入老师投屏的签到码'}</span></div>
          ${s.signed ? '<span class="tag green">已签到</span>' : `<input class="input code-input" maxlength="6" placeholder="签到码" aria-label="签到码" /><button class="btn warm" data-action="student-signin">立即签到</button>`}
        </div>`).join('');

      appEl.innerHTML = `
      ${topbar()}
      <main class="page">
        <button class="back-link" id="back-home">← 返回工作台</button>
        <div class="hero">
          <div>
            <div class="eyebrow">班级空间</div>
            <h1>${esc(cls.name)}</h1>
            <p class="sub">${esc(cls.term || '本学期')} · 任课教师 ${esc(cls.teacher_name || '—')} · ${cls.member_count} 名学员</p>
          </div>
          <div class="hero-actions"><a class="btn primary" href="${esc(state.links.pc)}" target="_blank" rel="noopener">进入学习端 ↗</a></div>
        </div>
        ${banners}
        <div class="grid-2">
          <section>
            <div class="section-title">班级课程 <span class="count">${d.courses.length}</span></div>
            ${d.courses.length ? d.courses.map((c) => `
              <article class="course-card">
                <div class="course-cover">
                  ${c.coverUrl ? `<img src="${esc(c.coverUrl)}" alt="" onerror="this.remove()" />` : ''}
                  <span class="tag">${c.is_required ? '必修' : '选修'}</span>
                  ${c.coverUrl ? '' : `<span class="t">${esc(c.title)}</span>`}
                </div>
                <div class="course-body">
                  <p class="desc">${esc(c.short_desc || '')}</p>
                  <div class="bar-row"><div class="bar"><i style="width:${c.progress.percent}%"></i></div><span class="pct">${c.progress.percent}%</span></div>
                  <div class="flex items-center gap8 mt8 small muted"><span>已完成 ${c.progress.finishedCount} / ${c.progress.hourCount} 课时</span>${c.progress.isFinished ? '<span class="tag green">已学完</span>' : ''}</div>
                  ${c.taskPoints.length ? `<div class="tp-list">${c.taskPoints.map((t) => `<span class="tp-chip ${t.done ? 'done' : 'pending'}">${t.done ? '✓' : '○'} ${esc(t.title)}</span>`).join('')}</div>` : ''}
                  <ul class="hour-list">
                    ${c.hours.map((h, idx) => `<li>
                      <span class="ic ${h.finished ? 'done' : ''}">${h.finished ? '✓' : idx + 1}</span>
                      <span class="name">${esc(h.title)}</span>
                      <span class="dur">${fmtDur(h.duration)}</span>
                    </li>`).join('')}
                  </ul>
                  <div class="course-foot">
                    <span class="small muted">${c.taskPoints.length ? `任务点 ${c.taskPoints.filter((t) => t.done).length}/${c.taskPoints.length} 已完成` : '本课程暂未设置任务点'}</span>
                    <button class="btn primary" data-open-course="${c.id}" data-href="${esc(c.href)}">去学习 →</button>
                  </div>
                </div>
              </article>`).join('') : `<div class="card"><div class="empty"><div class="big">◌</div>老师还没有为班级添加课程</div></div>`}

            <div class="section-title" style="margin-top:24px">随堂测验 <span class="count">${(d.quizzes || []).length}</span></div>
            ${(d.quizzes || []).length ? `<div class="card quiz-list">${d.quizzes.map((z) => {
              const my = z.my || {};
              return `<div class="quiz-row">
                <div class="quiz-ic">测</div>
                <div class="grow">
                  <div class="flex items-center gap8 wrap"><b>${esc(z.title)}</b>
                    ${z.status === 'open' ? '<span class="tag amber">进行中</span>' : '<span class="tag grey">已结束</span>'}
                    ${my.submitted ? (my.passed ? '<span class="tag green">已及格</span>' : '<span class="tag red">未及格</span>') : ''}
                  </div>
                  <div class="small muted">${esc(z.courseTitle || '未关联课程')} · ${z.questionCount} 道题 · 及格线 ${z.passScore} 分${my.submitted ? ` · 我的成绩 <b>${my.score}</b> 分（答对 ${my.correctCount}/${my.totalCount}）` : ''}</div>
                </div>
                ${my.submitted ? `<button class="btn small" data-quiz-id="${z.id}">查看答卷</button>` : z.status === 'open' ? `<button class="btn small primary" data-quiz-id="${z.id}">开始作答 →</button>` : '<span class="small muted">未参加</span>'}
              </div>`;
            }).join('')}</div>` : `<div class="card"><div class="empty"><div class="big">◌</div>老师还没有发布随堂测验</div></div>`}

            <div class="section-title" style="margin-top:24px">作业 <span class="count">${(d.homeworks || []).length}</span></div>
            ${(d.homeworks || []).length ? `<div class="card hw-list">${d.homeworks.map((z) => {
              const my = z.my || {};
              const closed = z.status !== 'open' || z.overdue;
              return `<div class="hw-row">
                <div class="hw-ic">作</div>
                <div class="grow">
                  <div class="flex items-center gap8 wrap"><b>${esc(z.title)}</b>
                    ${my.graded ? (my.passed ? '<span class="tag green">已及格</span>' : '<span class="tag red">未及格</span>') : my.submitted ? '<span class="tag teal">已交 · 待批改</span>' : closed ? '<span class="tag grey">已结束</span>' : '<span class="tag amber">待完成</span>'}
                  </div>
                  <div class="small muted">${esc(z.courseTitle || '未关联课程')} · ${z.deadline ? `截止 ${fmtDateTime(z.deadline)}` : '不限截止时间'} · 及格线 ${z.passScore} 分${my.graded ? ` · 我的成绩 <b>${my.score}</b> 分` : ''}</div>
                </div>
                <button class="btn small ${!my.submitted && !closed ? 'primary' : ''}" data-hw-id="${z.id}">${my.submitted ? (my.graded ? '查看作业' : '查看 / 修改') : closed ? '查看' : '去做作业 →'}</button>
              </div>`;
            }).join('')}</div>` : `<div class="card"><div class="empty"><div class="big">◌</div>老师还没有发布作业</div></div>`}

            <div class="flex items-center justify-between" style="margin:24px 0 10px">
              <div class="section-title" style="margin:0">主题讨论 <span class="count">${(d.discussions || []).length}</span></div>
              <button class="btn small" id="student-new-discussion">＋ 发起讨论</button>
            </div>
            <div class="card">${discussionListHtml(d.discussions, '还没有主题讨论，来发起第一个话题吧')}</div>
          </section>
          <aside class="stack">
            <div class="card">
              <div class="card-head"><h2>课堂投票</h2><span class="hint">${(d.polls || []).length} 个</span></div>
              ${(d.polls || []).length ? (d.polls || []).map((p) => `
                <div class="poll-item">
                  <div class="flex justify-between items-center gap8"><b>${esc(p.question)}</b>${p.status === 'open' ? '<span class="tag amber">进行中</span>' : '<span class="tag grey">已结束</span>'}</div>
                  ${p.myVote != null || p.status !== 'open' ? `${pollResultsHtml(p)}<div class="small muted">共 ${p.totalVotes} 人投票${p.myVote != null ? ` · 你投了「${esc(p.options[p.myVote].text)}」` : ' · 你未参与'}</div>`
                    : `<form class="poll-form" data-poll-form="${p.id}">
                        ${p.options.map((o, i) => `<label class="poll-opt"><input type="radio" name="poll-${p.id}" value="${i}" /><span>${esc(o.text)}</span></label>`).join('')}
                        <button class="btn small primary" type="submit">投一票</button>
                      </form>`}
                </div>`).join('') : `<div class="empty"><div class="big">◌</div>老师还没有发起投票</div>`}
            </div>
            <div class="card">
              <div class="card-head"><h2>签到记录</h2><span class="hint">最近 10 次</span></div>
              ${d.signins.length ? `<table class="table">
                <thead><tr><th>签到</th><th>时间</th><th>状态</th></tr></thead>
                <tbody>${d.signins.map((s) => `<tr>
                  <td><b>${esc(s.title)}</b></td>
                  <td class="muted">${fmtDateTime(s.created_at)}</td>
                  <td>${s.signed ? '<span class="tag green">已签到</span>' : s.active ? '<span class="tag amber">进行中</span>' : '<span class="tag grey">未签到</span>'}</td>
                </tr>`).join('')}</tbody>
              </table>` : `<div class="empty"><div class="big">◌</div>暂无签到记录</div>`}
            </div>
            <div class="card">
              <div class="card-head"><h2>学习提示</h2></div>
              <p class="small muted" style="line-height:1.9">· 视频课时需要看完（进度 100%）才会被计入任务点；<br/>· 点「去学习」会在学习端打开对应课程；<br/>· 老师发起签到时，输入投屏上的签到码，或用手机扫投屏二维码直达签到；<br/>· 随堂测验提交后立即出分，达到及格线即自动完成对应任务点，不可重复作答；<br/>· 作业提交后、老师批改前可反复修改；老师批改达到及格线后自动完成「作业及格」任务点；<br/>· 课堂投票每人一票，投完即时看到各选项得票；主题讨论师生均可发帖与回复。</p>
            </div>
          </aside>
        </div>
      </main>`;
      bindTopbar();
      $('#back-home').addEventListener('click', () => { location.hash = '#/student'; });
      $$('[data-open-course]').forEach((b) => b.addEventListener('click', () => {
        const cid = Number(b.dataset.openCourse);
        api('/api/student/events', { method: 'POST', body: { eventType: 'course_click', courseId: cid, classId: Number(id) } }).catch(() => {});
        window.open(b.dataset.href, '_blank', 'noopener');
      }));
      $$('[data-quiz-id]').forEach((b) => b.addEventListener('click', () => { location.hash = `#/student/quiz/${b.dataset.quizId}`; }));
      $$('[data-hw-id]').forEach((b) => b.addEventListener('click', () => { location.hash = `#/student/homework/${b.dataset.hwId}`; }));
      $$('.disc-row').forEach((r) => r.addEventListener('click', () => openDiscussionModal('student', Number(r.dataset.discId), () => renderStudentClass(id))));
      const newDiscBtn = $('#student-new-discussion');
      if (newDiscBtn) newDiscBtn.addEventListener('click', () => openDiscussionBuilder('student', Number(id), () => renderStudentClass(id)));
      $$('[data-poll-form]').forEach((f) => f.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const checked = f.querySelector('input[type=radio]:checked');
        if (!checked) { toast('请先选择一个选项', 'error'); return; }
        const btn = f.querySelector('button[type=submit]');
        btn.disabled = true;
        try {
          await api(`/api/student/polls/${f.dataset.pollForm}/vote`, { method: 'POST', body: { optionIndex: Number(checked.value) } });
          toast('投票成功', 'ok');
          renderStudentClass(id);
        } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
      }));
      $$('[data-action="student-signin"]').forEach((b) => b.addEventListener('click', async () => {
        const input = b.parentElement.querySelector('input');
        const code = (input.value || '').trim();
        if (!code) { toast('请输入签到码', 'error'); return; }
        b.disabled = true;
        try {
          const r = await api('/api/student/signin', { method: 'POST', body: { code } });
          toast(r.already ? '你已签到过，无需重复签到' : `签到成功：${r.title}`, 'ok');
          renderStudentClass(id);
        } catch (e) { toast(e.message, 'error'); b.disabled = false; }
      }));
    } catch (e) {
      if (state.me) appEl.innerHTML = `${topbar()}<main class="page"><button class="back-link" id="back-home">← 返回工作台</button><div class="card"><div class="empty">${esc(e.message)}</div></div></main>`;
      const b = $('#back-home'); if (b) b.addEventListener('click', () => { location.hash = '#/student'; });
    }
  }

  async function renderStudentHomework(id) {
    clearTimer();
    let d;
    try {
      d = await api(`/api/student/homeworks/${id}`);
    } catch (e) {
      if (!state.me) return;
      appEl.innerHTML = `${topbar()}<main class="page"><button class="back-link" id="back-home">← 返回工作台</button><div class="card"><div class="empty"><div class="big">!</div>${esc(e.message)}</div></div></main>`;
      bindTopbar();
      const b = $('#back-home'); if (b) b.addEventListener('click', () => { location.hash = '#/student'; });
      return;
    }
    const { homework: hw, my, canSubmit } = d;
    const graded = !!(my && my.graded);
    const submitted = !!(my && my.submitted);
    const closed = hw.status !== 'open' || hw.overdue;
    const leftTime = hw.deadline ? `截止 ${fmtDateTime(hw.deadline)}` : '不限截止时间';
    const text = (s) => esc(s || '').replace(/\n/g, '<br/>');
    appEl.innerHTML = `
    ${topbar()}
    <main class="page quiz-page">
      <button class="back-link" id="back-class">← 返回班级空间</button>
      <div class="hero">
        <div>
          <div class="eyebrow">作业 · ${esc(hw.className)}</div>
          <h1>${esc(hw.title)}</h1>
          <p class="sub">${esc(hw.courseTitle || '未关联课程')} · 及格线 ${hw.passScore} 分 · ${leftTime}${hw.status !== 'open' ? ' · 作业已结束' : hw.overdue ? ' · 已过截止时间' : ''}</p>
        </div>
        <div class="hero-actions">${graded ? `<span class="tag ${my.passed ? 'green' : 'red'}" style="padding:8px 16px;font-size:14px">${my.passed ? '已及格' : '未及格'} · ${my.score} 分</span>` : submitted ? '<span class="tag teal" style="padding:8px 16px;font-size:14px">已提交 · 待批改</span>' : closed ? '<span class="tag grey" style="padding:8px 16px;font-size:14px">未提交</span>' : '<span class="tag amber" style="padding:8px 16px;font-size:14px">待完成</span>'}</div>
      </div>
      ${hw.content ? `<div class="card hw-desc"><div class="card-head"><h2>作业要求</h2></div><div class="hw-text">${text(hw.content)}</div></div>` : ''}
      ${graded ? `
        <div class="quiz-result ${my.passed ? 'pass' : 'fail'}">
          <div class="big-score">${my.score}<small>分</small></div>
          <div>
            <div class="verdict">${my.passed ? '作业已及格' : '未达及格线'}</div>
            <div class="small muted">及格线 ${hw.passScore} 分 · 批改于 ${fmtDateTime(my.gradedAt)} · ${my.passed ? '已自动完成对应任务点' : '未完成对应任务点，可联系老师了解补交方式'}</div>
          </div>
        </div>
        ${my.comment ? `<div class="card hw-comment"><div class="card-head"><h2>教师评语</h2></div><div class="hw-text">${text(my.comment)}</div></div>` : ''}
        <div class="section-title">我的提交</div>
        <div class="card"><div class="hw-text">${text(my.content)}</div><div class="small muted" style="margin-top:10px">提交于 ${fmtDateTime(my.submittedAt)}</div></div>
        <div class="flex justify-between items-center mt16">
          <span class="small muted">作业已批改，不能再修改</span>
          <button class="btn primary" id="back-class-2">返回班级空间 →</button>
        </div>
      ` : canSubmit ? `
        <form id="hw-form" autocomplete="off">
          <div class="card">
            <div class="card-head"><h2>${submitted ? '修改作业内容' : '填写作业内容'}</h2><span class="hint">${hw.deadline ? leftTime : '支持文字作答，截止前可反复修改'}</span></div>
            <textarea class="input hw-input" id="hw-content" rows="10" maxlength="5000" placeholder="在这里写下你的作业内容……">${esc(my ? my.content : '')}</textarea>
            <div class="small muted" style="margin-top:8px">${submitted ? `上次提交于 ${fmtDateTime(my.submittedAt)}；老师批改前可重新提交，重交会覆盖上次内容。` : '提交后、老师批改前可以随时回来修改；老师批改后成绩将计入任务点。'}</div>
          </div>
          <div class="quiz-submit-bar">
            <span class="small muted">作答字数不超过 5000 字</span>
            <button class="btn primary" type="submit" style="padding:10px 26px">${submitted ? '重新提交作业' : '提交作业'}</button>
          </div>
        </form>
      ` : `
        <div class="card"><div class="empty"><div class="big">${submitted ? '✓' : '◌'}</div>${submitted ? '你已提交本次作业，等待老师批改' : hw.status !== 'open' ? '作业已结束，你未提交' : '已过截止时间，无法提交'}</div></div>
        ${submitted ? `<div class="section-title">我的提交</div><div class="card"><div class="hw-text">${text(my.content)}</div><div class="small muted" style="margin-top:10px">提交于 ${fmtDateTime(my.submittedAt)}</div></div>` : ''}
        <div class="flex justify-end mt16"><button class="btn primary" id="back-class-2">返回班级空间 →</button></div>
      `}
    </main>`;
    bindTopbar();
    const back = () => { location.hash = `#/student/class/${hw.classId}`; };
    const b1 = $('#back-class'); if (b1) b1.addEventListener('click', back);
    const b2 = $('#back-class-2'); if (b2) b2.addEventListener('click', back);
    const form = $('#hw-form');
    if (form) form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const content = ($('#hw-content').value || '').trim();
      if (!content) { toast('请填写作业内容', 'error'); return; }
      const btn = form.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        const r = await api(`/api/student/homeworks/${id}/submit`, { method: 'POST', body: { content } });
        toast(r.resubmit ? '已重新提交作业' : '作业提交成功', 'ok');
        renderStudentHomework(id);
      } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
    });
  }

  async function renderStudentQuiz(id) {
    clearTimer();
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
    let d;
    try {
      d = await api(`/api/student/quizzes/${id}`);
    } catch (e) {
      if (!state.me) return;
      appEl.innerHTML = `${topbar()}<main class="page"><button class="back-link" id="back-class">← 返回工作台</button><div class="card"><div class="empty"><div class="big">!</div>${esc(e.message)}</div></div></main>`;
      bindTopbar();
      const b = $('#back-class'); if (b) b.addEventListener('click', () => { location.hash = '#/student'; });
      return;
    }
    const { quiz, questions, my, canSubmit } = d;
    const reviewing = !!my;
    const questionHtml = questions.map((q, i) => {
      const chosen = reviewing ? Number(my.answers[i]) : null;
      return `<div class="q-card ${reviewing ? (chosen === Number(q.answer) ? 'right' : 'wrong') : ''}">
        <div class="q-head"><span class="q-no">${i + 1}</span><span class="q-stem">${esc(q.stem)}</span>${reviewing ? `<span class="tag ${chosen === Number(q.answer) ? 'green' : 'red'}">${chosen === Number(q.answer) ? '答对' : '答错'}</span>` : ''}</div>
        <div class="q-opts">
          ${q.options.map((opt, oi) => {
            if (reviewing) {
              const isAnswer = oi === Number(q.answer);
              const isChosen = oi === chosen;
              return `<div class="q-opt readonly ${isAnswer ? 'correct' : ''} ${isChosen && !isAnswer ? 'wrong' : ''}">
                <span class="letter">${letters[oi] || oi + 1}</span><span class="grow">${esc(opt)}</span>
                ${isAnswer ? '<span class="mark">正确答案</span>' : isChosen ? '<span class="mark">你的选择</span>' : ''}
              </div>`;
            }
            return `<label class="q-opt">
              <input type="radio" name="q${i}" value="${oi}" />
              <span class="letter">${letters[oi] || oi + 1}</span><span class="grow">${esc(opt)}</span>
            </label>`;
          }).join('')}
        </div>
      </div>`;
    }).join('');

    appEl.innerHTML = `
    ${topbar()}
    <main class="page quiz-page">
      <button class="back-link" id="back-class">← 返回班级空间</button>
      <div class="hero">
        <div>
          <div class="eyebrow">随堂测验 · ${esc(quiz.className)}</div>
          <h1>${esc(quiz.title)}</h1>
          <p class="sub">${esc(quiz.courseTitle || '未关联课程')} · 共 ${questions.length} 道题 · 及格线 ${quiz.passScore} 分${my ? ` · 提交于 ${fmtDateTime(my.submittedAt)}` : quiz.status === 'open' ? ' · 提交后自动判分，不可重复作答' : ' · 测验已结束'}</p>
        </div>
      </div>
      ${reviewing ? `
        <div class="quiz-result ${my.passed ? 'pass' : 'fail'}">
          <div class="big-score">${my.score}<small>分</small></div>
          <div>
            <div class="verdict">${my.passed ? '及格通过' : '未达及格线'} · 答对 ${my.correctCount}/${my.totalCount} 题</div>
            <div class="small muted">及格线 ${quiz.passScore} 分${my.passed ? ' · 已自动完成对应任务点' : ' · 可复习错题后向老师申请重新开放'}</div>
          </div>
        </div>
        <div class="q-list">${questionHtml}</div>
        <div class="flex justify-between items-center mt16">
          <span class="small muted">以上为你的答卷与正确答案对照</span>
          <button class="btn primary" id="back-class-2">返回班级空间 →</button>
        </div>
      ` : canSubmit ? `
        <form id="quiz-form" autocomplete="off">
          <div class="q-list">${questionHtml}</div>
          <div class="quiz-submit-bar">
            <span class="small muted">共 ${questions.length} 道题，提交后立即出分</span>
            <button class="btn primary" type="submit" style="padding:10px 26px">提交试卷</button>
          </div>
        </form>
      ` : `
        <div class="card"><div class="empty"><div class="big">◌</div>测验已结束，你未参加本次测验<br/><span class="small">如需补做，请联系任课教师重新开放</span></div></div>
      `}
    </main>`;

    bindTopbar();
    const backToClass = () => { location.hash = quiz.classId ? `#/student/class/${quiz.classId}` : '#/student'; };
    $('#back-class').addEventListener('click', backToClass);
    const back2 = $('#back-class-2');
    if (back2) back2.addEventListener('click', backToClass);
    const form = $('#quiz-form');
    if (form) form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const answers = [];
      for (let i = 0; i < questions.length; i++) {
        const sel = form.querySelector(`input[name="q${i}"]:checked`);
        if (!sel) { toast(`请先完成第 ${i + 1} 题`, 'error'); return; }
        answers.push(Number(sel.value));
      }
      const btn = form.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        const r = await api(`/api/student/quizzes/${id}/submit`, { method: 'POST', body: { answers } });
        toast(`交卷成功，得分 ${r.score} 分${r.passed ? ' · 已及格' : ''}`, r.passed ? 'ok' : '');
        renderStudentQuiz(id);
      } catch (e) {
        toast(e.message, 'error');
        btn.disabled = false;
        if (String(e.message).includes('已经提交')) renderStudentQuiz(id);
      }
    });
  }

  // ------------------------------------------------------------------ 教师端
  async function renderTeacherHome() {
    clearTimer();
    try {
      const d = await api('/api/teacher/overview');
      const s = d.stats;
      appEl.innerHTML = `
      ${topbar()}
      <main class="page">
        <div class="hero">
          <div>
            <div class="eyebrow">教师工作台</div>
            <h1>${greeting()}，${esc(state.me.name)}</h1>
            <p class="sub">${todayText()} · 管理班级、发布签到、跟踪任务点完成情况</p>
          </div>
          <div class="hero-actions">
            <button class="btn primary" id="toggle-new-class">＋ 新建班级</button>
            <a class="btn" href="${esc(state.links.admin)}" target="_blank" rel="noopener">管理后台 ↗</a>
          </div>
        </div>
        <div class="card hidden" id="new-class-card" style="margin-bottom:18px">
          <div class="card-head"><h2>新建教学班</h2><span class="hint">创建后可在班级里添加学员、课程与任务点</span></div>
          <form id="new-class-form" class="inline-form">
            <input class="input" id="class-name" placeholder="班级名称，例如：2026 秋季 Python 1 班" style="min-width:260px;flex:1" required />
            <select class="input" id="class-term" style="width:170px">
              <option value="2026 秋季学期">2026 秋季学期</option>
              <option value="2026 春季学期">2026 春季学期</option>
              <option value="2027 春季学期">2027 春季学期</option>
            </select>
            <button class="btn primary" type="submit">创建班级</button>
          </form>
        </div>
        <div class="stat-grid cols-6">
          <div class="stat"><div class="k">教学班级</div><div class="v">${s.classCount}</div><div class="note">我创建的班级</div></div>
          <div class="stat"><div class="k">学员人次</div><div class="v">${s.studentCount}</div><div class="note">各班级成员合计</div></div>
          <div class="stat"><div class="k">绑定课程</div><div class="v">${s.courseCount}</div><div class="note">来自 PlayEdu 课程库</div></div>
          <div class="stat"><div class="k">课堂签到</div><div class="v">${s.signinCount}</div><div class="note">今日已签到 ${s.signinToday} 人次</div></div>
          <div class="stat accent"><div class="k">平均综合分</div><div class="v">${s.avgScore}<small>分</small></div><div class="note">任务点完成率 ${s.taskCompletionRate}%</div></div>
          <div class="stat ${s.riskCount ? 'warn' : ''}"><div class="k">学情预警</div><div class="v">${s.riskCount}<small>人次</small></div><div class="note">${s.riskCount ? '重点关注 / 需要关注' : '全部学员状态正常'}</div></div>
        </div>
        <div class="grid-2">
          <section>
            <div class="section-title">我的班级 <span class="count">${d.classes.length}</span></div>
            ${d.classes.length ? `<div class="class-grid">${d.classes.map((c) => `
              <div class="class-card">
                <div class="flex items-center justify-between"><h3>${esc(c.name)}</h3><span class="tag teal">${esc(c.term || '本学期')}</span></div>
                <div class="meta"><span>班级码</span><span class="code-chip">${esc(c.inviteCode)}</span></div>
                <div class="nums"><span><b>${c.member_count}</b>名学员</span><span><b>${c.course_count}</b>门课程</span><span><b>${c.signin_count}</b>次签到</span></div>
                <div class="meta"><span>综合均分 <b style="color:var(--ink)">${c.avgScore}</b></span><span>·</span>${c.riskTotal ? `<span style="color:var(--red);font-weight:600">学情预警 ${c.riskTotal} 人</span>` : '<span>无学情预警</span>'}</div>
                <div class="foot"><span class="muted small">创建于 ${fmtDateTime(c.created_at)}</span><button class="btn small primary" data-class-id="${c.id}">进入管理 →</button></div>
              </div>`).join('')}</div>` : `<div class="card"><div class="empty"><div class="big">◌</div>还没有教学班<br/><span class="small">点击右上角「新建班级」开始</span></div></div>`}
          </section>
          <aside class="stack">
            <div class="card">
              <div class="card-head"><h2>全站学情动态</h2><span class="hint">最近 12 条</span></div>
              ${feedHtml(d.events)}
            </div>
          </aside>
        </div>
      </main>`;
      bindTopbar();
      $('#toggle-new-class').addEventListener('click', () => {
        const card = $('#new-class-card');
        card.classList.toggle('hidden');
        if (!card.classList.contains('hidden')) $('#class-name').focus();
      });
      $('#new-class-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          const name = $('#class-name').value.trim();
          if (!name) return;
          const r = await api('/api/teacher/classes', { method: 'POST', body: { name, term: $('#class-term').value } });
          toast(`班级「${r.class.name}」已创建`, 'ok');
          renderTeacherHome();
        } catch (e) { toast(e.message, 'error'); }
      });
      $$('[data-class-id]').forEach((b) => b.addEventListener('click', () => { location.hash = `#/teacher/class/${b.dataset.classId}`; }));
    } catch (e) {
      if (state.me) appEl.innerHTML = `${topbar()}<main class="page"><div class="card"><div class="empty">${esc(e.message)}</div></div></main>`;
    }
  }

  async function openStudentPicker(classId, existingIds, onDone) {
    try {
      const d = await api('/api/teacher/users');
      const users = d.users;
      const mask = document.createElement('div');
      mask.className = 'modal-mask';
      mask.innerHTML = `
        <div class="modal" role="dialog" aria-modal="true">
          <div class="modal-head"><h3>添加学员到班级</h3><button class="link-btn" data-close>关闭</button></div>
          <div class="modal-body">
            <input class="input small mb12" id="picker-search" placeholder="搜索姓名或邮箱" />
            <div id="picker-list">
              ${users.length ? users.map((u) => {
                const exists = existingIds.includes(u.id);
                return `<label class="check-row ${exists ? 'disabled' : ''}">
                  <input type="checkbox" value="${u.id}" ${exists ? 'disabled checked' : ''} data-name="${esc(u.name)}" data-email="${esc(u.email)}" />
                  <span class="av person"><span class="av">${esc(initial(u.name))}</span></span>
                  <span class="grow"><b>${esc(u.name)}</b><span class="muted small" style="display:block">${esc(u.email)}</span></span>
                  ${exists ? '<span class="tag grey">已在班级</span>' : ''}
                </label>`;
              }).join('') : '<div class="empty">暂无可添加的学员</div>'}
            </div>
          </div>
          <div class="modal-foot"><button class="btn" data-close>取消</button><button class="btn primary" id="picker-confirm">添加到班级</button></div>
        </div>`;
      document.body.appendChild(mask);
      state.modal = mask;
      const close = () => closeModal();
      $$('[data-close]', mask).forEach((b) => b.addEventListener('click', close));
      mask.addEventListener('click', (ev) => { if (ev.target === mask) close(); });
      $('#picker-search', mask).addEventListener('input', (ev) => {
        const kw = ev.target.value.trim().toLowerCase();
        $$('#picker-list .check-row', mask).forEach((row) => {
          const cb = row.querySelector('input');
          const hit = !kw || cb.dataset.name.toLowerCase().includes(kw) || cb.dataset.email.toLowerCase().includes(kw);
          row.style.display = hit ? '' : 'none';
        });
      });
      $('#picker-confirm', mask).addEventListener('click', async () => {
        const ids = $$('#picker-list input[type=checkbox]:not(:disabled):checked', mask).map((cb) => Number(cb.value));
        if (!ids.length) { toast('请至少勾选一名学员', 'error'); return; }
        try {
          const r = await api(`/api/teacher/classes/${classId}/members`, { method: 'POST', body: { userIds: ids } });
          close();
          toast(`已添加 ${r.added} 名学员`, 'ok');
          onDone();
        } catch (e) { toast(e.message, 'error'); }
      });
      // 弹窗内搜索框需要允许输入：阻止点击冒泡关闭
      mask.querySelector('.modal').addEventListener('click', (ev) => ev.stopPropagation());
    } catch (e) { toast(e.message, 'error'); }
  }

  // ------------------------------------------------------------------ 新建随堂测验弹窗
  function openQuizBuilder(classId, courses, onDone) {
    if (!courses.length) { toast('请先为班级绑定课程', 'error'); return; }
    const letters = ['A', 'B', 'C', 'D'];
    let qSeq = 0;
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal wide" role="dialog" aria-modal="true">
        <div class="modal-head"><h3>新建随堂测验</h3><button class="link-btn" data-close>关闭</button></div>
        <div class="modal-body">
          <div class="inline-form mb12">
            <input class="input small" id="quiz-title" placeholder="测验标题，例如：Python 基础第 1 次随堂测验" style="flex:1;min-width:220px" maxlength="60" />
          </div>
          <div class="inline-form mb12">
            <select class="input small" id="quiz-course" style="flex:1;min-width:180px">
              ${courses.map((c) => `<option value="${c.id}">${esc(c.title)}</option>`).join('')}
            </select>
            <label class="small muted" for="quiz-pass">及格线</label>
            <input class="input small" id="quiz-pass" type="number" min="0" max="100" value="60" style="width:72px" />
            <span class="small muted">分</span>
            <span class="small muted" style="margin-left:auto">发布后自动生成任务点「测验及格：标题」</span>
          </div>
          <div id="quiz-questions"></div>
          <button class="btn small" type="button" id="add-q-btn" style="margin-top:10px">＋ 再添一题</button>
        </div>
        <div class="modal-foot"><button class="btn" data-close>取消</button><button class="btn primary" id="quiz-create-confirm">发布测验</button></div>
      </div>`;
    document.body.appendChild(mask);
    state.modal = mask;
    mask.querySelector('.modal').addEventListener('click', (ev) => ev.stopPropagation());
    mask.addEventListener('click', (ev) => { if (ev.target === mask) closeModal(); });

    const qBox = $('#quiz-questions', mask);
    const addQuestion = () => {
      qSeq += 1;
      const no = qSeq;
      const block = document.createElement('div');
      block.className = 'q-edit';
      block.dataset.q = String(no);
      block.innerHTML = `
        <div class="q-edit-head"><b>第 ${$$('.q-edit', mask).length + 1} 题</b><button class="link-btn small" type="button" data-del-q style="color:var(--red)">删除</button></div>
        <input class="input small" data-stem placeholder="题干，例如：Python 中定义函数使用的关键字是？" maxlength="300" />
        <div class="q-opts-edit">
          ${letters.map((L, i) => `<div class="q-opt-edit">
            <span class="letter">${L}</span>
            <input class="input small" data-opt="${i}" placeholder="选项 ${L}${i === 3 ? '（可留空）' : ''}" maxlength="160" />
            <label class="correct-pick"><input type="radio" name="ans-${no}" value="${i}" ${i === 0 ? 'checked' : ''} /> 正确答案</label>
          </div>`).join('')}
        </div>`;
      block.querySelector('[data-del-q]').addEventListener('click', () => {
        block.remove();
        $$('.q-edit', mask).forEach((el, i) => { const b = el.querySelector('.q-edit-head b'); if (b) b.textContent = `第 ${i + 1} 题`; });
      });
      qBox.appendChild(block);
    };
    addQuestion();
    $('#add-q-btn', mask).addEventListener('click', addQuestion);
    $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));

    $('#quiz-create-confirm', mask).addEventListener('click', async () => {
      const title = $('#quiz-title', mask).value.trim();
      if (!title) { toast('请输入测验标题', 'error'); return; }
      const blocks = $$('.q-edit', mask);
      const questions = blocks.map((block) => {
        const stem = block.querySelector('[data-stem]').value.trim();
        const options = $$('[data-opt]', block).map((el) => el.value.trim());
        const checked = block.querySelector('input[type=radio]:checked');
        return { stem, options, answer: checked ? Number(checked.value) : -1 };
      });
      const btn = $('#quiz-create-confirm', mask);
      btn.disabled = true;
      try {
        const r = await api(`/api/teacher/classes/${classId}/quizzes`, {
          method: 'POST',
          body: { title, courseId: Number($('#quiz-course', mask).value), passScore: Number($('#quiz-pass', mask).value), questions },
        });
        closeModal();
        toast(`测验「${r.quiz.title}」已发布，任务点已自动加入`, 'ok');
        onDone();
      } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
    });
  }

  // ------------------------------------------------------------------ 作业 / 投票 / 讨论弹窗（v0.0.5）
  function openHomeworkBuilder(classId, courses, onDone) {
    if (!courses.length) { toast('请先为班级绑定课程', 'error'); return; }
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal wide" role="dialog" aria-modal="true">
        <div class="modal-head"><h3>发布作业</h3><button class="link-btn" data-close>关闭</button></div>
        <div class="modal-body">
          <div class="inline-form mb12">
            <input class="input small" id="hw-title" placeholder="作业标题，例如：第 3 章课后编程练习" style="flex:1;min-width:220px" maxlength="60" />
          </div>
          <div class="inline-form mb12">
            <select class="input small" id="hw-course" style="flex:1;min-width:160px">
              ${courses.map((c) => `<option value="${c.id}">${esc(c.title)}</option>`).join('')}
            </select>
            <label class="small muted" for="hw-pass">及格线</label>
            <input class="input small" id="hw-pass" type="number" min="0" max="100" value="60" style="width:72px" />
            <span class="small muted">分</span>
            <label class="small muted" for="hw-deadline">截止</label>
            <input class="input small" id="hw-deadline" type="datetime-local" style="width:190px" />
          </div>
          <textarea class="input hw-input" id="hw-desc" rows="6" maxlength="5000" placeholder="作业要求与说明（选填）：学员在作业页可以看到这段要求"></textarea>
          <div class="small muted" style="margin-top:8px">发布后自动生成任务点「作业及格：标题」，学员提交并由老师批改达到及格线后自动完成；截止时间留空表示不限时。</div>
        </div>
        <div class="modal-foot"><button class="btn" data-close>取消</button><button class="btn primary" id="hw-create-confirm">发布作业</button></div>
      </div>`;
    document.body.appendChild(mask);
    state.modal = mask;
    mask.querySelector('.modal').addEventListener('click', (ev) => ev.stopPropagation());
    mask.addEventListener('click', (ev) => { if (ev.target === mask) closeModal(); });
    $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));
    $('#hw-create-confirm', mask).addEventListener('click', async () => {
      const title = $('#hw-title', mask).value.trim();
      if (!title) { toast('请输入作业标题', 'error'); return; }
      const btn = $('#hw-create-confirm', mask);
      btn.disabled = true;
      try {
        const r = await api(`/api/teacher/classes/${classId}/homeworks`, {
          method: 'POST',
          body: {
            title,
            courseId: Number($('#hw-course', mask).value),
            passScore: Number($('#hw-pass', mask).value),
            deadline: $('#hw-deadline', mask).value || null,
            content: $('#hw-desc', mask).value.trim(),
          },
        });
        closeModal();
        toast(`作业「${r.homework.title}」已发布，任务点已自动加入`, 'ok');
        onDone();
      } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
    });
  }

  function openHomeworkGrader(classId, hw, memberTotal, onDone) {
    const subs = hw.submissions || [];
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal wide" role="dialog" aria-modal="true">
        <div class="modal-head"><h3>批改作业 · ${esc(hw.title)}</h3><button class="link-btn" data-close>关闭</button></div>
        <div class="modal-body">
          <div class="small muted" style="margin-bottom:10px">${esc(hw.courseTitle || '未关联课程')} · 及格线 ${hw.passScore} 分 · 已交 ${hw.submittedCount}/${memberTotal} · 已批改 ${hw.gradedCount}${hw.avgScore != null ? ` · 平均 ${hw.avgScore} 分` : ''} · 及格 ${hw.passCount} 人${hw.deadline ? ` · 截止 ${fmtDateTime(hw.deadline)}` : ' · 不限截止时间'}${hw.status !== 'open' ? ' · <span style="color:var(--red)">已结束</span>' : ''}</div>
          ${hw.content ? `<div class="hw-text" style="background:var(--paper);border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin-bottom:14px"><b class="small">作业要求：</b><br/>${esc(hw.content).replace(/\n/g, '<br/>')}</div>` : ''}
          ${subs.length ? subs.map((s) => `
            <div class="grade-row" data-user="${s.userId}">
              <div class="flex items-center justify-between gap8 wrap">
                <div class="person"><span class="av">${esc(initial(s.name))}</span><div><b>${esc(s.name)}</b><span>${fmtDateTime(s.submittedAt)} 提交</span></div></div>
                ${s.graded ? `<span class="tag ${s.passed ? 'green' : 'red'}">${s.passed ? '已及格' : '未及格'} · ${s.score} 分</span>` : '<span class="tag amber">待批改</span>'}
              </div>
              <div class="hw-text grade-answer">${esc(s.content).replace(/\n/g, '<br/>')}</div>
              <div class="inline-form" style="margin-top:8px">
                <input class="input small" data-grade-score type="number" min="0" max="100" placeholder="分数 0–100" value="${s.score != null ? s.score : ''}" style="width:110px" />
                <input class="input small" data-grade-comment placeholder="评语（选填）" value="${esc(s.comment || '')}" maxlength="500" style="flex:1;min-width:180px" />
                <button class="btn small primary" data-grade-save>${s.graded ? '更新批改' : '保存批改'}</button>
              </div>
            </div>`).join('') : `<div class="empty"><div class="big">◌</div>还没有学员提交本次作业</div>`}
        </div>
        <div class="modal-foot"><button class="btn" data-close>关闭</button></div>
      </div>`;
    document.body.appendChild(mask);
    state.modal = mask;
    mask.querySelector('.modal').addEventListener('click', (ev) => ev.stopPropagation());
    mask.addEventListener('click', (ev) => { if (ev.target === mask) closeModal(); });
    $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));
    $$('.grade-row', mask).forEach((row) => {
      const btn = row.querySelector('[data-grade-save]');
      btn.addEventListener('click', async () => {
        const rawScore = row.querySelector('[data-grade-score]').value.trim();
        const score = Number(rawScore);
        if (rawScore === '' || !Number.isInteger(score) || score < 0 || score > 100) { toast('分数需为 0–100 的整数', 'error'); return; }
        btn.disabled = true;
        try {
          const r = await api(`/api/teacher/homeworks/${hw.id}/grade`, {
            method: 'POST',
            body: { userId: Number(row.dataset.user), score, comment: row.querySelector('[data-grade-comment]').value.trim() },
          });
          closeModal();
          toast(`已批改：${score} 分（${r.passed ? '及格，任务点完成' : '未及格'}）`, 'ok');
          onDone();
        } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
      });
    });
  }

  function openPollBuilder(classId, onDone) {
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-head"><h3>发起课堂投票</h3><button class="link-btn" data-close>关闭</button></div>
        <div class="modal-body">
          <input class="input small mb12" id="poll-question" placeholder="投票问题，例如：下面哪种写法更符合 Python 规范？" maxlength="200" style="width:100%" />
          <div class="poll-edit-opts">
            ${letters.map((L, i) => `<div class="poll-opt-edit"><span class="letter">${L}</span><input class="input small" data-poll-opt="${i}" placeholder="选项 ${L}${i >= 2 ? '（可留空）' : ''}" maxlength="120" /></div>`).join('')}
          </div>
          <div class="small muted" style="margin-top:8px">至少填写 2 个选项，最多 6 个；每位学员只能投一票，投票后实时显示各选项得票和占比。</div>
        </div>
        <div class="modal-foot"><button class="btn" data-close>取消</button><button class="btn primary" id="poll-create-confirm">发起投票</button></div>
      </div>`;
    document.body.appendChild(mask);
    state.modal = mask;
    mask.querySelector('.modal').addEventListener('click', (ev) => ev.stopPropagation());
    mask.addEventListener('click', (ev) => { if (ev.target === mask) closeModal(); });
    $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));
    $('#poll-create-confirm', mask).addEventListener('click', async () => {
      const question = $('#poll-question', mask).value.trim();
      if (!question) { toast('请输入投票问题', 'error'); return; }
      const options = $$('[data-poll-opt]', mask).map((el) => el.value.trim()).filter((x) => x);
      if (options.length < 2) { toast('至少填写 2 个选项', 'error'); return; }
      const btn = $('#poll-create-confirm', mask);
      btn.disabled = true;
      try {
        await api(`/api/teacher/classes/${classId}/polls`, { method: 'POST', body: { question, options } });
        closeModal();
        toast('投票已发起，学员端实时可见', 'ok');
        onDone();
      } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
    });
  }

  function openDiscussionBuilder(role, classId, onDone) {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-head"><h3>${role === 'teacher' ? '发起主题讨论' : '发起讨论'}</h3><button class="link-btn" data-close>关闭</button></div>
        <div class="modal-body">
          <input class="input small mb12" id="disc-title" placeholder="讨论标题，例如：为什么 Python 列表推导式更受推荐？" maxlength="80" style="width:100%" />
          <textarea class="input hw-input" id="disc-content" rows="6" maxlength="5000" placeholder="写下话题背景、引导问题或你的观点（选填）"></textarea>
          <div class="small muted" style="margin-top:8px">班级内所有学员和老师都能看到并回复，请文明发言。</div>
        </div>
        <div class="modal-foot"><button class="btn" data-close>取消</button><button class="btn primary" id="disc-create-confirm">发布讨论</button></div>
      </div>`;
    document.body.appendChild(mask);
    state.modal = mask;
    mask.querySelector('.modal').addEventListener('click', (ev) => ev.stopPropagation());
    mask.addEventListener('click', (ev) => { if (ev.target === mask) closeModal(); });
    $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));
    $('#disc-create-confirm', mask).addEventListener('click', async () => {
      const title = $('#disc-title', mask).value.trim();
      if (!title) { toast('请输入讨论标题', 'error'); return; }
      const btn = $('#disc-create-confirm', mask);
      btn.disabled = true;
      try {
        await api(`/api/${role}/classes/${classId}/discussions`, { method: 'POST', body: { title, content: $('#disc-content', mask).value.trim() } });
        closeModal();
        toast('主题讨论已发布', 'ok');
        onDone();
      } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
    });
  }

  function openDiscussionModal(role, discId, onChanged) {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal wide" role="dialog" aria-modal="true">
        <div class="modal-head"><h3 id="disc-modal-title">主题讨论</h3><button class="link-btn" data-close>关闭</button></div>
        <div class="modal-body"><div class="empty">加载中…</div></div>
        <div class="modal-foot">
          ${role === 'teacher' ? '<button class="link-btn" id="disc-delete" style="color:var(--red);margin-right:auto">删除讨论</button>' : ''}
          <button class="btn" data-close>关闭</button>
        </div>
      </div>`;
    document.body.appendChild(mask);
    state.modal = mask;
    mask.querySelector('.modal').addEventListener('click', (ev) => ev.stopPropagation());
    mask.addEventListener('click', (ev) => { if (ev.target === mask) closeModal(); });
    const closeBtns = () => $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));
    closeBtns();
    let disc = null;

    const renderDetail = async () => {
      const r = await api(`/api/${role}/discussions/${discId}`);
      disc = r.discussion;
      const titleEl = mask.querySelector('#disc-modal-title');
      if (titleEl) titleEl.textContent = disc.title;
      const body = mask.querySelector('.modal-body');
      body.innerHTML = `
        <div class="disc-detail-head">
          <span class="tag ${disc.authorRole === 'teacher' ? 'teal' : 'grey'}">${disc.authorRole === 'teacher' ? '教师' : '学员'}</span>
          <span class="small muted">${esc(disc.authorName)} · ${fmtDateTime(disc.createdAt)} · ${disc.replies.length} 条回复</span>
        </div>
        ${disc.content ? `<div class="hw-text disc-content">${esc(disc.content).replace(/\n/g, '<br/>')}</div>` : ''}
        <div class="section-title" style="margin:16px 0 8px;font-size:15px">回复 <span class="count">${disc.replies.length}</span></div>
        <div class="reply-list">${disc.replies.length ? disc.replies.map((x) => `
          <div class="reply-item">
            <div class="disc-ic ${x.authorRole === 'teacher' ? 'teacher' : ''}">${x.authorRole === 'teacher' ? '师' : '生'}</div>
            <div class="grow">
              <div class="flex items-center gap8 small wrap"><b>${esc(x.authorName)}</b><span class="tag ${x.authorRole === 'teacher' ? 'teal' : 'grey'}">${x.authorRole === 'teacher' ? '教师' : '学员'}</span><span class="muted">${fmtDateTime(x.createdAt)}</span></div>
              <div class="reply-text">${esc(x.content).replace(/\n/g, '<br/>')}</div>
            </div>
          </div>`).join('') : '<div class="small muted" style="padding:8px 0">还没有回复，来写第一条吧</div>'}</div>
        <div class="reply-form">
          <textarea class="input small" id="reply-content" rows="3" maxlength="2000" placeholder="写下你的回复…"></textarea>
          <div class="flex justify-between items-center" style="margin-top:8px">
            <span class="small muted">${role === 'teacher' ? '以教师身份回复' : '以学员身份回复'}</span>
            <button class="btn small primary" id="reply-submit">发表回复</button>
          </div>
        </div>`;
      body.querySelector('#reply-submit').addEventListener('click', async () => {
        const content = (body.querySelector('#reply-content').value || '').trim();
        if (!content) { toast('请输入回复内容', 'error'); return; }
        const btn = body.querySelector('#reply-submit');
        btn.disabled = true;
        try {
          await api(`/api/${role}/discussions/${discId}/reply`, { method: 'POST', body: { content } });
          toast('回复已发表', 'ok');
          await renderDetail();
          onChanged();
        } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
      });
    };

    renderDetail().catch((e) => {
      const body = mask.querySelector('.modal-body');
      if (body) body.innerHTML = `<div class="empty"><div class="big">!</div>${esc(e.message)}</div>`;
    });

    const delBtn = mask.querySelector('#disc-delete');
    if (delBtn) delBtn.addEventListener('click', async () => {
      if (!disc) return;
      if (!confirm(`确定删除讨论「${disc.title}」吗？其下所有回复也会一并删除。`)) return;
      try {
        await api(`/api/teacher/discussions/${discId}`, { method: 'DELETE' });
        closeModal();
        toast('讨论已删除', 'ok');
        onChanged();
      } catch (e) { toast(e.message, 'error'); }
    });
  }

  async function renderTeacherClass(id) {
    clearTimer();
    let d;
    try {
      [d] = await Promise.all([api(`/api/teacher/classes/${id}`), api('/api/teacher/courses').then((r) => { state.allCourses = r.courses; })]);
    } catch (e) {
      if (state.me) appEl.innerHTML = `${topbar()}<main class="page"><button class="back-link" id="back-home">← 返回工作台</button><div class="card"><div class="empty">${esc(e.message)}</div></div></main>`;
      const b = $('#back-home'); if (b) b.addEventListener('click', () => { location.hash = '#/teacher'; });
      return;
    }
    const cls = d.cls;
    const allCourses = state.allCourses || [];
    const boundIds = d.courses.map((c) => c.id);
    const available = allCourses.filter((c) => !boundIds.includes(c.id));
    const active = d.signins.find((s) => s.active);
    const latest = d.signins[0];
    const pickNames = state.pickResult && state.pickResult.classId === Number(id) ? state.pickResult.names : null;
    const memberTotal = d.members.length;
    const an = d.analytics.metrics;
    const atRisk = d.members.filter((m) => m.risk && m.risk !== 'ok').sort((a, b) => (a.risk === 'high' ? 0 : 1) - (b.risk === 'high' ? 0 : 1));
    const hws = d.homeworks || [];
    const polls = d.polls || [];
    const discs = d.discussions || [];

    appEl.innerHTML = `
    ${topbar()}
    <main class="page">
      <button class="back-link" id="back-home">← 返回工作台</button>
      <div class="hero">
        <div>
          <div class="eyebrow">班级管理</div>
          <h1>${esc(cls.name)}</h1>
          <p class="sub">${esc(cls.term || '本学期')} · 班级码 <span class="code-chip">${esc(cls.inviteCode)}</span> · ${memberTotal} 名学员 · ${d.courses.length} 门课程 · ${d.taskPoints.length} 个任务点</p>
        </div>
        <div class="hero-actions"><button class="btn" id="back-top">返回班级列表</button></div>
      </div>
      <div class="grid-2">
        <section class="stack">
          <div class="card analytics-card">
            <div class="card-head"><h2>学情预警</h2><span class="hint">综合成绩 = 任务点 40% + 签到 30% + 课程进度 30%</span></div>
            <div class="an-grid">
              <div><span>班级平均分</span><b>${an.avgScore}<small>分</small></b></div>
              <div><span>任务点完成率</span><b>${an.avgTaskRate == null ? '—' : `${an.avgTaskRate}<small>%</small>`}</b></div>
              <div><span>签到出勤率</span><b>${an.avgSigninRate == null ? '—' : `${an.avgSigninRate}<small>%</small>`}</b></div>
              <div><span>课程平均进度</span><b>${an.avgProgress == null ? '—' : `${an.avgProgress}<small>%</small>`}</b></div>
            </div>
            ${atRisk.length ? `<div class="risk-list">${atRisk.map((m) => `
              <div class="risk-item ${m.risk}">
                <span class="tag ${m.risk === 'high' ? 'red' : 'amber'}">${m.risk === 'high' ? '重点关注' : '需要关注'}</span>
                <b>${esc(m.name)}</b>
                <span class="muted small grow">${(m.riskReasons || []).map(esc).join(' · ')}</span>
                <span class="small muted">综合分 ${m.score}</span>
              </div>`).join('')}</div>` : `<div class="risk-ok">✓ 当前没有需要预警的学员</div>`}
            <div class="small muted mt8">预警规则：任务点 &lt; 50%、签到 &lt; 50%（至少 2 次签到）、课程进度 &lt; 30% 或零学习时长为「重点关注」；任务点 &lt; 80%、签到 &lt; 70%、进度 &lt; 60% 为「需要关注」。</div>
          </div>

          <div class="card">
            <div class="card-head">
              <h2>班级学员 <span class="muted small" style="font-family:var(--sans)">${memberTotal}</span></h2>
              <button class="btn small primary" id="add-member-btn">＋ 添加学员</button>
            </div>
            ${d.members.length ? `<table class="table">
              <thead><tr><th>学员</th><th>任务点</th><th>签到</th><th>综合分</th><th>学情</th><th style="width:56px"></th></tr></thead>
              <tbody>${d.members.map((m) => {
                const pct = m.taskTotal ? Math.round((m.doneCount / m.taskTotal) * 100) : 0;
                const risk = m.risk || 'ok';
                return `<tr>
                  <td><div class="person"><span class="av">${esc(initial(m.name))}</span><div><b>${esc(m.name)}</b><span>${esc(m.email)}</span></div></div></td>
                  <td style="min-width:120px"><div class="bar-row"><div class="bar"><i style="width:${pct}%"></i></div><span class="pct">${m.doneCount}/${m.taskTotal}</span></div></td>
                  <td>${m.signinCount}${m.signinTotal ? `/${m.signinTotal}` : ''} 次</td>
                  <td><b style="font-family:var(--serif);font-size:17px">${m.score ?? 0}</b></td>
                  <td><span class="tag ${risk === 'high' ? 'red' : risk === 'medium' ? 'amber' : 'green'}" title="${esc((m.riskReasons || []).join('；'))}">${risk === 'high' ? '重点关注' : risk === 'medium' ? '需要关注' : '正常'}</span></td>
                  <td><button class="link-btn small" data-action="remove-member" data-uid="${m.id}" data-name="${esc(m.name)}" style="color:var(--red)">移除</button></td>
                </tr>`;
              }).join('')}</tbody>
            </table>` : `<div class="empty"><div class="big">◌</div>还没有学员，点击右上角「添加学员」</div>`}
          </div>

          <div class="card">
            <div class="card-head">
              <h2>课程与任务点</h2>
              <span class="hint">任务点 = 学员必须完成的学习目标</span>
            </div>
            ${d.courses.length ? d.courses.map((c) => `
              <div class="course-card" style="margin-bottom:14px">
                <div class="course-cover" style="height:96px">
                  ${c.coverUrl ? `<img src="${esc(c.coverUrl)}" alt="" onerror="this.remove()" />` : `<span class="t" style="font-size:18px">${esc(c.title)}</span>`}
                </div>
                <div class="course-body">
                  <div class="flex items-center justify-between gap8 wrap">
                    <span class="small muted">${c.hours.length} 个课时 · 共 ${fmtDurShort(c.hours.reduce((a, h) => a + Number(h.duration || 0), 0))}</span>
                    <div class="flex gap8">
                      <button class="btn small" data-action="add-tp" data-course="${c.id}" data-source="playedu_course" data-source-id="${c.id}">＋ 整门课完成</button>
                      <button class="btn small" data-action="remove-course" data-cid="${c.id}" data-title="${esc(c.title)}" style="color:var(--red)">移除课程</button>
                    </div>
                  </div>
                  ${c.taskPoints.length ? `<div class="tp-list">${c.taskPoints.map((t) => `<span class="tp-chip">${esc(t.title)} <button data-action="remove-tp" data-id="${t.id}" title="删除任务点">×</button></span>`).join('')}</div>` : '<div class="small muted mt8">暂未设置任务点：点击某课时右侧「设为任务点」</div>'}
                  <ul class="hour-list">
                    ${c.hours.map((h, idx) => `<li>
                      <span class="ic">${idx + 1}</span>
                      <span class="name">${esc(h.title)}</span>
                      <span class="dur">${fmtDur(h.duration)}</span>
                      <button class="btn small" data-action="add-tp" data-course="${c.id}" data-source="playedu_hour" data-source-id="${h.id}">设为任务点</button>
                    </li>`).join('')}
                  </ul>
                </div>
              </div>`).join('') : `<div class="empty"><div class="big">◌</div>还没有绑定课程</div>`}
            <div class="inline-form mt12" style="padding-top:12px;border-top:1px dashed var(--line)">
              <select class="input small" id="course-select" style="flex:1;min-width:200px">
                ${available.length ? available.map((c) => `<option value="${c.id}">${esc(c.title)}（${c.hours.length} 课时）</option>`).join('') : '<option value="">课程库中的课程已全部绑定</option>'}
              </select>
              <button class="btn primary small" id="add-course-btn" ${available.length ? '' : 'disabled'}>＋ 添加课程</button>
            </div>
          </div>

          <div class="card">
            <div class="card-head">
              <h2>随堂测验 <span class="muted small" style="font-family:var(--sans)">${d.quizzes.length}</span></h2>
              <button class="btn small primary" id="new-quiz-btn" ${d.courses.length ? '' : 'disabled title="请先为班级绑定课程"'}>＋ 新建随堂测验</button>
            </div>
            ${d.quizzes.length ? `<div class="quiz-list">${d.quizzes.map((z) => `
              <div class="quiz-row">
                <div class="quiz-ic">测</div>
                <div class="grow">
                  <div class="flex items-center gap8 wrap"><b>${esc(z.title)}</b>${z.status === 'open' ? '<span class="tag green">进行中</span>' : '<span class="tag grey">已结束</span>'}</div>
                  <div class="small muted">${esc(z.courseTitle || '未关联课程')} · ${z.questionCount} 题 · 及格线 ${z.passScore} 分 · 已交卷 ${z.submittedCount}/${memberTotal}${z.avgScore != null ? ` · 平均 ${z.avgScore} 分` : ''} · 及格 ${z.passCount}/${memberTotal}</div>
                </div>
                <div class="flex gap8 wrap">
                  <button class="btn small" data-action="toggle-quiz" data-id="${z.id}" data-status="${z.status === 'open' ? 'closed' : 'open'}">${z.status === 'open' ? '结束测验' : '重新开放'}</button>
                  ${z.submittedCount === 0 ? `<button class="link-btn small" data-action="delete-quiz" data-id="${z.id}" data-title="${esc(z.title)}" style="color:var(--red)">删除</button>` : ''}
                </div>
              </div>`).join('')}</div>` : `<div class="empty"><div class="big">◌</div>还没有随堂测验${d.courses.length ? '：点右上角「新建随堂测验」，学员提交后自动判分并计入任务点' : '，请先为班级绑定课程'}</div>`}
          </div>

          <div class="card">
            <div class="card-head">
              <h2>作业 <span class="muted small" style="font-family:var(--sans)">${hws.length}</span></h2>
              <button class="btn small primary" id="new-hw-btn" ${d.courses.length ? '' : 'disabled title="请先为班级绑定课程"'}>＋ 发布作业</button>
            </div>
            ${hws.length ? `<div class="hw-list">${hws.map((z) => `
              <div class="hw-row">
                <div class="hw-ic">作</div>
                <div class="grow">
                  <div class="flex items-center gap8 wrap"><b>${esc(z.title)}</b>${z.status === 'open' ? (z.overdue ? '<span class="tag amber">已截止</span>' : '<span class="tag green">进行中</span>') : '<span class="tag grey">已结束</span>'}</div>
                  <div class="small muted">${esc(z.courseTitle || '未关联课程')} · ${z.deadline ? `截止 ${fmtDateTime(z.deadline)}` : '不限截止时间'} · 及格线 ${z.passScore} 分 · 已交 ${z.submittedCount}/${memberTotal} · 已批改 ${z.gradedCount}${z.avgScore != null ? ` · 平均 ${z.avgScore} 分` : ''}${z.passCount ? ` · 及格 ${z.passCount} 人` : ''}</div>
                </div>
                <div class="flex gap8 wrap">
                  <button class="btn small primary" data-action="grade-hw" data-id="${z.id}">批改 / 查看</button>
                  <button class="btn small" data-action="toggle-hw" data-id="${z.id}" data-status="${z.status === 'open' ? 'closed' : 'open'}">${z.status === 'open' ? '结束作业' : '重新开放'}</button>
                  ${z.submittedCount === 0 ? `<button class="link-btn small" data-action="delete-hw" data-id="${z.id}" data-title="${esc(z.title)}" style="color:var(--red)">删除</button>` : ''}
                </div>
              </div>`).join('')}</div>` : `<div class="empty"><div class="big">◌</div>还没有发布作业${d.courses.length ? '：点右上角「发布作业」，学员提交后在线批改并计入任务点' : '，请先为班级绑定课程'}</div>`}
          </div>

          <div class="card">
            <div class="card-head">
              <h2>主题讨论 <span class="muted small" style="font-family:var(--sans)">${discs.length}</span></h2>
              <button class="btn small primary" id="new-disc-btn">＋ 发起讨论</button>
            </div>
            ${discussionListHtml(discs, '还没有主题讨论：点右上角「发起讨论」，学员和老师都可以发帖与回复')}
          </div>
        </section>

        <aside class="stack">
          <div class="card">
            <div class="card-head"><h2>课堂投票 <span class="muted small" style="font-family:var(--sans)">${polls.length}</span></h2><button class="btn small primary" id="new-poll-btn">＋ 发起投票</button></div>
            ${polls.length ? polls.map((p) => `
              <div class="poll-item">
                <div class="flex justify-between items-center gap8"><b>${esc(p.question)}</b>${p.status === 'open' ? '<span class="tag amber">进行中</span>' : '<span class="tag grey">已结束</span>'}</div>
                ${pollResultsHtml(p)}
                <div class="flex justify-between items-center gap8" style="margin-top:6px">
                  <span class="small muted">共 ${p.totalVotes} 人投票</span>
                  <div class="flex gap8">
                    <button class="btn small" data-action="toggle-poll" data-id="${p.id}" data-status="${p.status === 'open' ? 'closed' : 'open'}">${p.status === 'open' ? '结束投票' : '重新开放'}</button>
                    ${p.totalVotes === 0 ? `<button class="link-btn small" data-action="delete-poll" data-id="${p.id}" data-question="${esc(p.question)}" style="color:var(--red)">删除</button>` : ''}
                  </div>
                </div>
              </div>`).join('') : `<div class="empty"><div class="big">◌</div>还没有投票：点右上角「发起投票」，学员端实时投票并展示结果</div>`}
          </div>

          <div class="card">
            <div class="card-head"><h2>课堂签到</h2><span class="hint">数字签到码 · 限时有效</span></div>
            ${active ? `
              <div class="signin-live" id="signin-live" data-signin-id="${active.id}">
                <div class="top"><span>${esc(active.title)}</span><span>剩余 <b id="signin-countdown">--:--</b></span></div>
                <div class="signin-main">
                  <div class="signin-code-block">
                    <div class="code-big" id="signin-code">${esc(active.code)}</div>
                    <div class="code-note">投屏签到码，或让学员用手机扫码直达签到</div>
                  </div>
                  ${active.qrDataUrl ? `<div class="signin-qr"><img src="${active.qrDataUrl}" alt="签到二维码" /><span>扫一扫 · 自动签到</span></div>` : ''}
                </div>
                <div class="attend">
                  <div class="flex justify-between"><span>已签到 <b id="attend-count">${active.signedCount}</b> / ${memberTotal} 人</span><span class="muted small" style="color:rgba(243,239,227,.6)">每 3 秒自动刷新</span></div>
                  <div class="names mt8" id="attend-names">${active.records.length ? active.records.map((r) => esc(r.name)).join('、') : '还没有人签到'}</div>
                </div>
                <div class="actions">
                  <button class="btn warm" id="pick-btn" style="flex:1">随机选人</button>
                  <button class="btn" id="close-signin" style="flex:1">结束签到</button>
                </div>
              </div>` : `
              <form id="signin-form" class="stack">
                <div class="inline-form">
                  <input class="input small" id="signin-title" placeholder="签到标题，例如：第 3 周课堂签到" style="flex:1;min-width:150px" value="课堂签到" />
                  <select class="input small" id="signin-duration" style="width:110px">
                    <option value="5">5 分钟</option><option value="10">10 分钟</option><option value="15">15 分钟</option><option value="30">30 分钟</option>
                  </select>
                </div>
                <button class="btn primary" type="submit" style="width:100%">发起课堂签到</button>
                ${latest ? `<div class="small muted">上次签到：${esc(latest.title)} · ${fmtDateTime(latest.created_at)} · 出勤 ${latest.signedCount}/${memberTotal}</div>` : ''}
              </form>`}
            ${pickNames ? `<div class="pick-result"><div class="small muted">随机选人结果</div><div class="name">${pickNames.map(esc).join('、')}</div><div class="note">已记录到学情事件</div></div>` : ''}
            ${d.signins.length ? `<div style="margin-top:14px;padding-top:12px;border-top:1px dashed var(--line)">
              <div class="small muted mb8">签到记录</div>
              <table class="table">
                <thead><tr><th>签到</th><th>时间</th><th>出勤</th></tr></thead>
                <tbody>${d.signins.map((s) => `<tr><td>${esc(s.title)} <span class="code-chip">${esc(s.code)}</span></td><td class="muted">${fmtDateTime(s.created_at)}</td><td>${s.signedCount}/${memberTotal}${s.active ? ' <span class="tag amber">进行中</span>' : ''}</td></tr>`).join('')}</tbody>
              </table>
            </div>` : ''}
          </div>

          <div class="card">
            <div class="card-head"><h2>学情动态</h2><span class="hint">最近 20 条</span></div>
            ${feedHtml(d.events)}
          </div>
        </aside>
      </div>
    </main>`;

    bindTopbar();
    $('#back-home').addEventListener('click', () => { location.hash = '#/teacher'; });
    $('#back-top').addEventListener('click', () => { location.hash = '#/teacher'; });

    // 添加学员
    $('#add-member-btn').addEventListener('click', () => {
      openStudentPicker(Number(id), d.members.map((m) => m.id), () => renderTeacherClass(id));
    });

    // 移除学员
    $$('[data-action="remove-member"]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm(`确定把 ${b.dataset.name} 移出班级吗？`)) return;
      try {
        await api(`/api/teacher/classes/${id}/members/${b.dataset.uid}`, { method: 'DELETE' });
        toast('已移除学员', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); }
    }));

    // 添加课程
    $('#add-course-btn').addEventListener('click', async () => {
      const sel = $('#course-select');
      if (!sel.value) return;
      try {
        await api(`/api/teacher/classes/${id}/courses`, { method: 'POST', body: { courseId: Number(sel.value) } });
        toast('课程已加入班级', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); }
    });

    // 移除课程
    $$('[data-action="remove-course"]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm(`确定将《${b.dataset.title}》移出班级吗？其任务点也会一并删除。`)) return;
      try {
        await api(`/api/teacher/classes/${id}/courses/${b.dataset.cid}`, { method: 'DELETE' });
        toast('已移除课程', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); }
    }));

    // 添加/删除任务点
    $$('[data-action="add-tp"]').forEach((b) => b.addEventListener('click', async () => {
      try {
        await api(`/api/teacher/classes/${id}/task-points`, {
          method: 'POST',
          body: { courseId: Number(b.dataset.course), source: b.dataset.source, sourceId: Number(b.dataset.sourceId) },
        });
        toast('任务点已添加', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); }
    }));
    $$('[data-action="remove-tp"]').forEach((b) => b.addEventListener('click', async () => {
      try {
        await api(`/api/teacher/task-points/${b.dataset.id}`, { method: 'DELETE' });
        toast('任务点已删除', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); }
    }));

    // 随堂测验：新建 / 结束或重新开放 / 删除
    const newQuizBtn = $('#new-quiz-btn');
    if (newQuizBtn) newQuizBtn.addEventListener('click', () => openQuizBuilder(Number(id), d.courses, () => renderTeacherClass(id)));
    $$('[data-action="toggle-quiz"]').forEach((b) => b.addEventListener('click', async () => {
      const status = b.dataset.status;
      b.disabled = true;
      try {
        await api(`/api/teacher/quizzes/${b.dataset.id}/status`, { method: 'POST', body: { status } });
        toast(status === 'closed' ? '测验已结束' : '测验已重新开放', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); b.disabled = false; }
    }));
    $$('[data-action="delete-quiz"]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm(`确定删除测验「${b.dataset.title}」吗？对应任务点也会一并删除。`)) return;
      try {
        await api(`/api/teacher/quizzes/${b.dataset.id}`, { method: 'DELETE' });
        toast('测验已删除', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); }
    }));

    // 作业 / 课堂投票 / 主题讨论（v0.0.5）
    const newHwBtn = $('#new-hw-btn');
    if (newHwBtn) newHwBtn.addEventListener('click', () => openHomeworkBuilder(Number(id), d.courses, () => renderTeacherClass(id)));
    $$('[data-action="grade-hw"]').forEach((b) => b.addEventListener('click', () => {
      const hw = hws.find((x) => x.id === Number(b.dataset.id));
      if (hw) openHomeworkGrader(Number(id), hw, memberTotal, () => renderTeacherClass(id));
    }));
    $$('[data-action="toggle-hw"]').forEach((b) => b.addEventListener('click', async () => {
      const status = b.dataset.status;
      b.disabled = true;
      try {
        await api(`/api/teacher/homeworks/${b.dataset.id}/status`, { method: 'POST', body: { status } });
        toast(status === 'closed' ? '作业已结束' : '作业已重新开放', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); b.disabled = false; }
    }));
    $$('[data-action="delete-hw"]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm(`确定删除作业「${b.dataset.title}」吗？对应任务点也会一并删除。`)) return;
      try {
        await api(`/api/teacher/homeworks/${b.dataset.id}`, { method: 'DELETE' });
        toast('作业已删除', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); }
    }));
    const newPollBtn = $('#new-poll-btn');
    if (newPollBtn) newPollBtn.addEventListener('click', () => openPollBuilder(Number(id), () => renderTeacherClass(id)));
    $$('[data-action="toggle-poll"]').forEach((b) => b.addEventListener('click', async () => {
      const status = b.dataset.status;
      b.disabled = true;
      try {
        await api(`/api/teacher/polls/${b.dataset.id}/status`, { method: 'POST', body: { status } });
        toast(status === 'closed' ? '投票已结束' : '投票已重新开放', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); b.disabled = false; }
    }));
    $$('[data-action="delete-poll"]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm(`确定删除投票「${b.dataset.question}」吗？`)) return;
      try {
        await api(`/api/teacher/polls/${b.dataset.id}`, { method: 'DELETE' });
        toast('投票已删除', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); }
    }));
    const newDiscBtn = $('#new-disc-btn');
    if (newDiscBtn) newDiscBtn.addEventListener('click', () => openDiscussionBuilder('teacher', Number(id), () => renderTeacherClass(id)));
    $$('.disc-row').forEach((r) => r.addEventListener('click', () => openDiscussionModal('teacher', Number(r.dataset.discId), () => renderTeacherClass(id))));

    // 发起签到
    const sf = $('#signin-form');
    if (sf) sf.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        const r = await api(`/api/teacher/classes/${id}/signins`, {
          method: 'POST',
          body: { title: $('#signin-title').value.trim() || '课堂签到', durationMin: Number($('#signin-duration').value) },
        });
        toast(`签到已发起，签到码 ${r.signin.code}`, 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); }
    });

    // 随机选人
    const pickBtn = $('#pick-btn');
    if (pickBtn) pickBtn.addEventListener('click', async () => {
      pickBtn.disabled = true;
      try {
        const r = await api(`/api/teacher/classes/${id}/pick`, { method: 'POST', body: { count: 1 } });
        state.pickResult = { classId: Number(id), names: r.picked.map((p) => p.name) };
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); pickBtn.disabled = false; }
    });

    // 结束签到
    const closeBtn = $('#close-signin');
    if (closeBtn) closeBtn.addEventListener('click', async () => {
      const live = $('#signin-live');
      try {
        await api(`/api/teacher/signins/${live.dataset.signinId}/close`, { method: 'POST' });
        toast('签到已结束', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); }
    });

    // 活跃签到：倒计时 + 轮询出勤
    if (active) {
      const live = $('#signin-live');
      const signinId = Number(live.dataset.signinId);
      const expiresAt = parseDate(active.expires_at).getTime();
      const updateCountdown = () => {
        const left = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
        const el = $('#signin-countdown');
        if (el) el.textContent = `${pad(Math.floor(left / 60))}:${pad(left % 60)}`;
        if (left <= 0) { clearTimer(); renderTeacherClass(id); }
      };
      updateCountdown();
      let tick = 0;
      state.timer = setInterval(async () => {
        tick += 1;
        updateCountdown();
        if (tick % 3 !== 0) return;
        try {
          const r = await api(`/api/teacher/signins/${signinId}`);
          const s = r.signin;
          const cnt = $('#attend-count');
          const names = $('#attend-names');
          if (cnt) cnt.textContent = s.signedCount;
          if (names) names.textContent = s.records.length ? s.records.map((x) => x.name).join('、') : '还没有人签到';
          if (!s.active) { clearTimer(); renderTeacherClass(id); }
        } catch { /* ignore polling errors */ }
      }, 1000);
    }
  }

  // ------------------------------------------------------------------ 路由
  function renderChromeError(msg) {
    appEl.innerHTML = `${topbar()}<main class="page"><div class="card"><div class="empty"><div class="big">!</div>${esc(msg)}</div></div></main>`;
    bindTopbar();
  }

  function route() {
    clearTimer();
    closeModal();
    if (!state.me) { renderLogin(); return; }
    const hash = location.hash || '';
    const isTeacher = state.me.role === 'teacher';
    if (isTeacher) {
      // 防止把学员本地缓存的 hash 带到教师端
      const m = /^#\/teacher\/class\/(\d+)$/.exec(hash);
      if (m) return renderTeacherClass(Number(m[1]));
      if (hash !== '#/teacher') { history.replaceState(null, '', '#/teacher'); }
      return renderTeacherHome();
    }
    const qm = /^#\/student\/quiz\/(\d+)$/.exec(hash);
    if (qm) return renderStudentQuiz(Number(qm[1]));
    const hm = /^#\/student\/homework\/(\d+)$/.exec(hash);
    if (hm) return renderStudentHomework(Number(hm[1]));
    const m = /^#\/student\/class\/(\d+)$/.exec(hash);
    if (m) return renderStudentClass(Number(m[1]));
    if (hash !== '#/student') { history.replaceState(null, '', '#/student'); }
    return renderStudentHome();
  }

  window.addEventListener('hashchange', route);
  window.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeModal(); });

  (async function boot() {
    try {
      const d = await api('/api/me');
      state.me = d.user;
      state.links = d.links;
      route();
    } catch {
      renderLogin();
    }
  })();
})();