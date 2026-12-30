/* 学习不通 v1.2.0 前端扩展：账号设置、私信、管理后台、教师工作室、学生自建课、证书、OBE、
 * 课程问答/笔记、作业互评、签到增强、直播互动、AI OCR/用量。挂在 app.js 的闭包上下文上。 */
export function initV12(ctx) {
  const { state, appEl, api, esc, toast, topbar, bindTopbar, closeModal, fmtDateTime, learnInline, $, $$ } = ctx;
  const h = esc;
  const timers = [];
  const cleanups = [];
  let dmPoll = null;
  function addTimer(id) { timers.push(id); return id; }
  function addCleanup(fn) { cleanups.push(fn); }
  function dispose() {
    timers.forEach((id) => { try { clearInterval(id); } catch { /* */ } });
    timers.length = 0;
    cleanups.forEach((fn) => { try { fn(); } catch { /* */ } });
    cleanups.length = 0;
    dmPoll = null;
  }
  const v12 = {};
  const roleLabel = (r) => (r === 'teacher' ? '教师' : '学员');
  const origHash = () => (location.hash || '');
  const qs = (s) => new URLSearchParams(s || '');
  const fmtTime = (v) => { try { return fmtDateTime ? fmtDateTime(v) : (v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : ''); } catch { return v ? String(v) : ''; } };
  const fmtSize = (n) => { const x = Number(n || 0); return x > 1048576 ? `${(x / 1048576).toFixed(1)}MB` : x > 1024 ? `${Math.round(x / 1024)}KB` : `${x}B`; };
  const fmtSec = (n) => { const x = Number(n || 0); return x >= 3600 ? `${(x / 3600).toFixed(1)} 小时` : x >= 60 ? `${Math.round(x / 60)} 分钟` : `${x} 秒`; };
  const backLink = (href, text) => `<a class="back-link" href="${h(href)}">← ${h(text)}</a>`;
  const emptyBox = (text) => `<div class="empty">${h(text)}</div>`;

  function page(inner) {
    appEl.innerHTML = `${topbar()}${inner}`;
    bindTopbar();
    v12.enhanceTopbar();
  }
  function logoutToLogin() { state.me = null; location.hash = ''; location.reload(); }

  // ---------- 顶栏增强 ----------
  let globalBound = false;
  function bindGlobal() {
    if (globalBound) return;
    globalBound = true;
    document.addEventListener('click', (ev) => {
      const t = ev.target.closest && ev.target.closest('#v12-settings-btn, [data-v12-settings]');
      if (t) { ev.preventDefault(); v12.openSettings(); }
    });
  }
  v12.enhanceTopbar = function enhanceTopbar() {
    bindGlobal();
    const bar = $('.topbar-inner', appEl);
    if (!bar || !state.me || bar.querySelector('.v12-top-extra')) return;
    const me = state.me;
    const extra = document.createElement('span');
    extra.className = 'v12-top-extra';
    extra.innerHTML = `
      <a class="link-btn" href="#/messages" id="v12-dm-link">消息<span class="nav-notif-dot" id="v12-dm-dot" hidden></span></a>
      ${me.role === 'teacher' ? `<a class="link-btn" href="#/teacher/studio">课程工作室</a>` : `<a class="link-btn" href="#/my-certs">我的证书</a><a class="link-btn" href="#/obe">能力达成</a>`}
      ${me.role === 'teacher' && me.isAdmin ? `<a class="link-btn" href="#/admin">管理后台</a>` : ''}
      <button type="button" class="link-btn" id="v12-settings-btn" title="账号设置">设置</button>`;
    const userChip = bar.querySelector('.user-chip');
    if (userChip) bar.insertBefore(extra, userChip); else bar.appendChild(extra);
    refreshDmDot();
  };
  async function refreshDmDot() {
    if (!state.me) return;
    try {
      const r = await api('/api/messages/unread-count');
      const dot = $('#v12-dm-dot');
      if (dot) dot.hidden = !(r.unread > 0);
    } catch { /* */ }
  }

  // ---------- 设置弹窗：改密 + 邮件提醒 ----------
  v12.openSettings = async function openSettings() {
    if (state.modal) closeModal();
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal v12-settings-modal" role="dialog" aria-modal="true" aria-label="账号设置">
      <div class="modal-head"><h3>账号设置</h3><button type="button" class="link-btn" data-close>关闭</button></div>
      <div class="modal-body">
        <div class="v12-set-block">
          <h4>邮件提醒</h4>
          <p class="small muted">开启后，收到新私信时服务器会尝试发送邮件通知（受发送频率限制）。</p>
          <label class="check-inline"><input type="checkbox" id="v12-email-pref" /> <span>接收私信邮件提醒</span></label>
          <span class="small muted" id="v12-email-note"></span>
        </div>
        <div class="v12-set-block">
          <h4>修改密码</h4>
          <div class="field"><label for="v12-old-pw">当前密码</label><input class="input" id="v12-old-pw" type="password" autocomplete="current-password" /></div>
          <div class="field"><label for="v12-new-pw">新密码（至少 8 位，含字母与数字）</label><input class="input" id="v12-new-pw" type="password" autocomplete="new-password" /></div>
          <button type="button" class="btn primary" id="v12-change-pw">修改密码</button>
        </div>
        <p class="small muted">当前账号：${h(state.me.email || '')} · ${roleLabel(state.me.role)}</p>
      </div></div>`;
    document.body.appendChild(mask); state.modal = mask;
    $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));
    mask.addEventListener('click', (ev) => { if (ev.target === mask) closeModal(); });
    const cb = $('#v12-email-pref', mask); const note = $('#v12-email-note', mask);
    try {
      const pref = await api('/api/settings/email-pref');
      cb.checked = !!pref.emailEnabled;
      if (!pref.emailConfigured) { cb.disabled = true; note.textContent = '服务器尚未配置 SMTP 发信'; } else note.textContent = pref.emailEnabled ? '已开启' : '未开启';
    } catch (e) { note.textContent = e.message; }
    cb.addEventListener('change', async () => {
      cb.disabled = true;
      try {
        const r = await api('/api/settings/email-pref', { method: 'POST', body: { enabled: cb.checked } });
        note.textContent = r.emailEnabled ? '已开启' : '未开启';
        toast(r.emailEnabled ? '邮件提醒已开启' : '邮件提醒已关闭', 'ok');
      } catch (e) { cb.checked = !cb.checked; toast(e.message, 'error'); }
      cb.disabled = false;
    });
    $('#v12-change-pw', mask).addEventListener('click', async (ev) => {
      const btn = ev.currentTarget; btn.disabled = true;
      try {
        await api('/api/auth/change-password', { method: 'POST', body: { oldPassword: $('#v12-old-pw', mask).value, newPassword: $('#v12-new-pw', mask).value } });
        toast('密码已修改', 'ok'); closeModal();
      } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
    });
  };

  // ---------- 公开页：重置密码 ----------
  function renderResetPassword(params) {
    const token = params.get('token') || ''; const role = params.get('role') === 'teacher' ? 'teacher' : 'student';
    appEl.innerHTML = `<div class="login-wrap v12-public-wrap"><div class="login-card v12-single-card"><section class="login-form">
      <h2>重置密码</h2><p class="sub">${role === 'teacher' ? '教师账号' : '学员账号'} · 链接 15 分钟内有效</p>
      ${token ? `<form id="v12-reset-form">
        <div class="field"><label for="v12-reset-pw">新密码（至少 8 位，含字母与数字）</label><input class="input" id="v12-reset-pw" type="password" autocomplete="new-password" required /></div>
        <div class="field"><label for="v12-reset-pw2">确认新密码</label><input class="input" id="v12-reset-pw2" type="password" autocomplete="new-password" required /></div>
        <div class="login-error" id="v12-reset-err"></div>
        <button class="btn primary" type="submit" style="width:100%">保存新密码</button></form>` : '<div class="empty">重置链接不完整，请回到登录页重新申请。</div>'}
      <div class="login-learn-link"><a href="#/">← 返回登录</a><span>学习不通</span></div>
    </section></div></div>`;
    const f = $('#v12-reset-form');
    if (f) f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const pw = $('#v12-reset-pw').value; const pw2 = $('#v12-reset-pw2').value; const err = $('#v12-reset-err'); err.textContent = '';
      if (pw !== pw2) { err.textContent = '两次输入的密码不一致'; return; }
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
      try {
        await api('/api/auth/reset-password', { method: 'POST', body: { token, role, password: pw } });
        err.style.color = 'var(--ok, #15803d)'; err.textContent = '密码已重置，正在返回登录页…';
        setTimeout(() => { location.hash = ''; }, 900);
      } catch (e) { err.textContent = e.message; btn.disabled = false; }
    });
  }

  // ---------- 公开页：证书 ----------
  async function renderCertificate(code) {
    appEl.innerHTML = `${state.me ? topbar() : ''}<main class="page v12-cert-page"><div class="card"><div class="empty">正在校验证书…</div></div></main>`;
    if (state.me) { bindTopbar(); v12.enhanceTopbar(); }
    try {
      const r = await api(`/api/certificates/${encodeURIComponent(code)}/verify`);
      const c = r.certificate;
      appEl.innerHTML = `${state.me ? topbar() : ''}<main class="page v12-cert-page">
        <div class="v12-cert" id="v12-cert-card">
          <div class="v12-cert-seal">学</div>
          <div class="v12-cert-kicker">学习不通 · 结课证书</div>
          <h1>${h(c.userName)}</h1>
          <p class="v12-cert-text">已完成课程</p>
          <h2>${h(c.courseTitle)}</h2>
          <p class="v12-cert-text">经平台学习进度校验，特发此证。</p>
          <div class="v12-cert-meta"><span>证书编号：${h(c.code)}</span><span>颁发时间：${h(fmtTime(c.issuedAt))}</span></div>
          <div class="v12-cert-verify">在线验证：<a href="/api/certificates/${h(c.code)}/verify" target="_blank" rel="noopener">/api/certificates/${h(c.code)}/verify</a></div>
        </div>
        <div class="v12-row-actions"><button type="button" class="btn primary" id="v12-cert-print">打印 / 保存为 PDF</button>${state.me ? backLink(state.me.role === 'teacher' ? '#/teacher' : '#/my-certs', '返回') : '<a class="btn" href="#/">返回登录</a>'}</div>
      </main>`;
      if (state.me) { bindTopbar(); v12.enhanceTopbar(); }
      const pb = $('#v12-cert-print'); if (pb) pb.addEventListener('click', () => window.print());
    } catch (e) {
      appEl.innerHTML = `${state.me ? topbar() : ''}<main class="page"><div class="card"><div class="empty">${h(e.message || '证书不存在')}</div><a class="btn" href="#/">返回</a></div></main>`;
    }
  }

  // ---------- 我的证书 ----------
  async function renderMyCerts() {
    page(`<main class="page"><div class="v12-head"><div><h1>我的证书</h1><p class="muted">完成内置课程全部课时后可领取结课证书，支持独立链接验证。</p></div></div><div id="v12-cert-list" class="v12-card-grid"><div class="card"><div class="empty">加载中…</div></div></div></main>`);
    const box = $('#v12-cert-list', appEl);
    try {
      const [cl, built] = await Promise.all([api('/api/student/certificates'), api('/api/learn/progress').catch(() => ({ items: {} }))]);
      const issued = new Map((cl.certificates || []).map((c) => [c.courseId, c]));
      const cards = [];
      for (const c of (window.__sfCourses || [])) {
        const prog = (built.items || {})[c.id] || {};
        const done = Array.isArray(prog.done) ? prog.done.length : 0;
        const cert = issued.get(c.id);
        cards.push(`<div class="card v12-cert-item"><div class="v12-course-color" style="background:${h(c.coverColor || '#155e75')}"></div><b>${h(c.title)}</b><span class="small muted">${done} / ${c.lessons.length} 课时已学完</span>${cert ? `<a class="btn primary" href="${h(cert.pageUrl)}">查看证书 ${h(cert.code)}</a>` : `<button type="button" class="btn" data-issue-cert="${h(c.id)}" ${done >= c.lessons.length ? '' : 'disabled'}>${done >= c.lessons.length ? '领取结课证书' : '完成全部课时后可领取'}</button>`}</div>`);
      }
      box.innerHTML = cards.length ? cards.join('') : emptyBox('还没有可领取证书的内置课程');
      $$('[data-issue-cert]', box).forEach((b) => b.addEventListener('click', async () => {
        b.disabled = true;
        try { const r = await api('/api/student/certificates/issue', { method: 'POST', body: { courseId: b.dataset.issueCert } }); toast('证书已颁发', 'ok'); location.hash = r.certificate.pageUrl.replace(/^#/, ''); } catch (e) { toast(e.message, 'error'); b.disabled = false; }
      }));
    } catch (e) { box.innerHTML = emptyBox(e.message || '加载失败'); }
  }

  // ---------- 学生 OBE ----------
  async function renderObe() {
    page(`<main class="page"><div class="v12-head"><div><h1>能力达成（OBE）</h1><p class="muted">按课程知识节点、随堂自测正确率与完成度计算，不是单纯的视频观看时长。</p></div></div><div id="v12-obe-body"><div class="card"><div class="empty">加载中…</div></div></div></main>`);
    const box = $('#v12-obe-body', appEl);
    try {
      const r = await api('/api/student/obe');
      const o = r.overall || {};
      box.innerHTML = `<div class="v12-stat-row">
        <div class="card v12-stat"><span>课程数</span><b>${o.courses || 0}</b></div>
        <div class="card v12-stat"><span>平均完成度</span><b>${o.avgCompletion || 0}%</b></div>
        <div class="card v12-stat"><span>达成知识节点</span><b>${o.achievedNodes || 0} / ${o.totalNodes || 0}</b></div>
        <div class="card v12-stat"><span>节点达成率</span><b>${o.achievementRate || 0}%</b></div></div>
        ${(r.courses || []).length ? `<div class="v12-obe-grid">${r.courses.map((c) => `<div class="card v12-obe-card">
          <div class="v12-obe-head"><b>${h(c.title)}</b><span class="tag ${c.achieved ? 'green' : 'grey'}">${c.achieved ? '已达成' : '进行中'}</span></div>
          <div class="v12-progress-note"><div class="bar"><i style="width:${Math.max(0, Math.min(100, c.completion))}%"></i></div><span>${c.completion}%</span></div>
          <div class="small muted">节点 ${c.achievedCount}/${c.totalNodes} · 自测正确率 ${c.quizRate == null ? '暂无' : `${c.quizRate}%`}</div>
          <div class="v12-node-list">${(c.nodes || []).map((n) => `<span class="v12-node ${n.achieved ? 'on' : ''}" title="掌握度 ${n.mastery}%">${n.achieved ? '✓' : '○'} ${h(n.name)} <small>${n.mastery}%</small></span>`).join('')}</div>
          <a class="btn small" href="#/learn/${h(c.courseId)}">继续学习 →</a></div>`).join('')}</div>` : emptyBox('还没有学习记录，先去课程中心学一课吧')}`;
    } catch (e) { box.innerHTML = emptyBox(e.message || '加载失败'); }
  }

  // ---------- 私信 ----------
  async function renderMessages(params) {
    const selRole = params.get('role') || ''; const selId = Number(params.get('id') || 0);
    page(`<main class="page v12-msg-page"><div class="v12-head"><div><h1>私信</h1><p class="muted">与任课教师 / 班级学员一对一沟通，支持图片与文档附件（≤10MB，安全扫描）。</p></div><div class="v12-row-actions"><button type="button" class="btn small" data-v12-settings>邮件提醒设置</button></div></div>
      <div class="v12-msg-layout"><aside class="card v12-msg-contacts" id="v12-dm-contacts"><div class="empty">加载联系人…</div></aside><section class="card v12-msg-thread"><div id="v12-dm-head" class="v12-dm-head"><b>选择一个联系人</b></div><div id="v12-dm-list" class="v12-dm-list"><div class="empty">从左侧选择联系人开始对话</div></div><form id="v12-dm-form" class="v12-dm-form" hidden><div id="v12-dm-file-note" class="small muted"></div><div class="v12-dm-input-row"><textarea class="input" id="v12-dm-content" rows="2" maxlength="1500" placeholder="输入消息内容…"></textarea><label class="btn small" title="添加附件">附件<input type="file" id="v12-dm-file" hidden /></label><button class="btn primary small" type="submit">发送</button></div></form></section></div></main>`);
    const contactsEl = $('#v12-dm-contacts', appEl); const listEl = $('#v12-dm-list', appEl); const headEl = $('#v12-dm-head', appEl); const form = $('#v12-dm-form', appEl);
    let current = selId ? { role: selRole === 'teacher' ? 'teacher' : 'student', id: selId } : null;
    let contacts = [];
    const loadContacts = async () => {
      try {
        const r = await api('/api/messages/contacts'); contacts = r.contacts || [];
        contactsEl.innerHTML = contacts.length ? contacts.map((c) => `<button type="button" class="v12-contact ${current && current.id === c.id && current.role === c.role ? 'active' : ''}" data-c-role="${h(c.role)}" data-c-id="${c.id}"><span class="v12-avatar">${h((c.name || '?').slice(0, 1))}</span><span class="v12-contact-meta"><b>${h(c.name)}</b><small>${h(c.subtitle || '')}</small></span>${c.unread ? `<em class="v12-unread">${c.unread}</em>` : ''}</button>`).join('') : emptyBox('暂无可私信的联系人：需要先加入班级');
        $$('.v12-contact', contactsEl).forEach((b) => b.addEventListener('click', () => { current = { role: b.dataset.cRole, id: Number(b.dataset.cId) }; loadContacts(); loadThread(); }));
        if (!current && contacts.length) { current = { role: contacts[0].role, id: contacts[0].id }; loadContacts(); loadThread(); }
      } catch (e) { contactsEl.innerHTML = emptyBox(e.message || '加载失败'); }
    };
    const loadThread = async () => {
      if (!current) return;
      form.hidden = false;
      const [th, ct] = await Promise.all([api(`/api/messages/thread?role=${encodeURIComponent(current.role)}&id=${current.id}`), api('/api/messages/contacts').catch(() => ({ contacts: [] }))]);
      contacts = (ct.contacts || contacts).map((c) => c.role === current.role && c.id === current.id ? { ...c, unread: 0 } : c);
      const other = th.other || contacts.find((c) => c.role === current.role && c.id === current.id) || { name: '联系人' };
      headEl.innerHTML = `<div><b>${h(other.name)}</b><span class="small muted"> ${h(roleLabel(current.role))}</span></div>`;
      listEl.innerHTML = (th.messages || []).length ? th.messages.map((m) => `<div class="v12-dm-bubble ${m.fromMe ? 'me' : 'them'}"><div>${h(m.content)}</div>${m.attachment ? `<a class="v12-dm-att" href="${h(m.attachment.url)}" target="_blank" rel="noopener">📎 ${h(m.attachment.name)} <small>${fmtSize(m.attachment.size)}</small></a>` : ''}<small class="v12-dm-time">${h(fmtTime(m.createdAt))}${m.fromMe ? ` · ${m.read ? '已读' : '未读'}` : ''}</small></div>`).join('') : emptyBox('还没有消息，打个招呼吧');
      listEl.scrollTop = listEl.scrollHeight;
    };
    const fileInput = $('#v12-dm-file', appEl); const fileNote = $('#v12-dm-file-note', appEl);
    fileInput.addEventListener('change', () => { const f = fileInput.files[0]; fileNote.textContent = f ? `附件：${f.name}（${fmtSize(f.size)}）` : ''; });
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (!current) return;
      const content = $('#v12-dm-content', appEl).value.trim(); const f = fileInput.files[0];
      if (!content && !f) { toast('请输入内容或选择附件', 'error'); return; }
      const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
      try {
        let body;
        if (f) { body = new FormData(); body.append('toRole', current.role); body.append('toId', String(current.id)); body.append('content', content); body.append('file', f); }
        else body = { toRole: current.role, toId: current.id, content };
        await api('/api/messages/send', { method: 'POST', body });
        $('#v12-dm-content', appEl).value = ''; fileInput.value = ''; fileNote.textContent = '';
        await loadContacts(); await loadThread(); refreshDmDot();
      } catch (e) { toast(e.message, 'error'); }
      btn.disabled = false;
    });
    await loadContacts();
    if (current) await loadThread();
    dmPoll = addTimer(setInterval(() => { if (document.visibilityState === 'visible' && current) loadThread().catch(() => {}); }, 5000));
  }

  // ---------- 管理后台 ----------
  async function renderAdmin(params) {
    if (!state.me || state.me.role !== 'teacher') { toast('仅教师可访问', 'error'); location.hash = '#/teacher'; return; }
    const tab = params.get('tab') || 'overview';
    page(`<main class="page v12-admin-page"><div class="v12-head"><div><h1>管理后台</h1><p class="muted">用户、部门、邀请码与审计日志。仅管理员账号可操作，敏感操作均记入审计。</p></div><div class="v12-row-actions"><a class="btn small" href="/api/metrics" target="_blank" rel="noopener">Prometheus 指标</a></div></div>
      <div class="v12-tabs"><a class="v12-tab ${tab === 'overview' ? 'active' : ''}" href="#/admin">概览</a><a class="v12-tab ${tab === 'users' ? 'active' : ''}" href="#/admin?tab=users">用户管理</a><a class="v12-tab ${tab === 'org' ? 'active' : ''}" href="#/admin?tab=org">部门与邀请码</a><a class="v12-tab ${tab === 'audit' ? 'active' : ''}" href="#/admin?tab=audit">审计日志</a></div>
      <div id="v12-admin-body"><div class="card"><div class="empty">加载中…</div></div></div></main>`);
    const box = $('#v12-admin-body', appEl);
    try {
      if (tab === 'overview') {
        const r = await api('/api/admin/overview'); const s = r.stats || {};
        const cards = [['学员', s.students], ['教师', s.teachers], ['班级', s.classes], ['自建课程', s.teacherCourses], ['作业', s.homeworks], ['待批作业', s.homeworksPending], ['测验', s.quizzes], ['考试', s.exams], ['AI 回复消息', s.aiMessages], ['7 日学习事件', s.events7d]];
        box.innerHTML = `<div class="v12-stat-row">${cards.map(([k, v]) => `<div class="card v12-stat"><span>${k}</span><b>${Number(v || 0)}</b></div>`).join('')}</div>
          <div class="card v12-admin-sys"><b>系统状态</b><ul><li>邮件：${r.mail?.configured ? '已配置 SMTP' : '未配置 SMTP（注册找回、私信邮件提醒不可用）'}</li><li>文件存储：${h(r.storage?.driver || 'local')}${r.storage?.s3Configured ? '（S3 已配置）' : ''}</li><li>当前管理员：${h(state.me.name)}</li></ul></div>`;
      } else if (tab === 'users') {
        const role = params.get('role') || 'all'; const kw = params.get('q') || '';
        const r = await api(`/api/admin/users?role=${encodeURIComponent(role)}&q=${encodeURIComponent(kw)}`);
        const depts = r.departments || [];
        const userRow = (u) => `<tr><td><span class="tag grey">${roleLabel(u.role)}</span></td><td>${h(u.name)}</td><td>${h(u.email)}</td><td>${h(u.department || '—')}</td><td>${u.locked ? '<span class="tag red">已锁定/停用</span>' : (u.active ? '<span class="tag green">正常</span>' : '<span class="tag grey">未激活</span>')}${u.role === 'teacher' && u.role === 'teacher' && u.id === state.me.id ? ' <span class="tag blue">我</span>' : ''}</td><td class="v12-actions"><button class="btn small" data-ustatus="${h(u.role)}:${u.id}:${u.locked ? 'unlock' : 'lock'}">${u.locked ? '解锁/启用' : '锁定'}</button><button class="btn small" data-ustatus="${h(u.role)}:${u.id}:${u.active && !u.locked ? 'deactivate' : 'activate'}">${u.active && !u.locked ? '停用' : '启用'}</button><button class="btn small" data-ureset="${h(u.role)}:${u.id}">重置密码</button><button class="btn small" data-uexport="${h(u.role)}:${u.id}">导出数据</button><button class="btn small danger" data-udelete="${h(u.role)}:${u.id}:${h(u.email)}">删除</button></td></tr>`;
        const all = [...(r.students || []), ...(r.teachers || [])];
        box.innerHTML = `<div class="card v12-filter"><form id="v12-user-filter" class="v12-inline-form"><select class="input small" id="v12-f-role"><option value="all" ${role === 'all' ? 'selected' : ''}>全部角色</option><option value="student" ${role === 'student' ? 'selected' : ''}>学员</option><option value="teacher" ${role === 'teacher' ? 'selected' : ''}>教师</option></select><input class="input small" id="v12-f-q" placeholder="搜索邮箱或姓名" value="${h(kw)}" /><button class="btn small primary" type="submit">搜索</button></form>
          <form id="v12-user-create" class="v12-inline-form"><select class="input small" id="v12-n-role"><option value="student">新建学员</option><option value="teacher">新建教师</option></select><input class="input small" id="v12-n-name" placeholder="姓名" required /><input class="input small" id="v12-n-email" type="email" placeholder="邮箱（≤32 字符）" required /><input class="input small" id="v12-n-pw" placeholder="初始密码（≥8 位字母+数字）" required /><select class="input small" id="v12-n-dept"><option value="">无部门</option>${depts.map((d) => `<option value="${d.id}">${h(d.name)}</option>`).join('')}</select><button class="btn small primary" type="submit">新建用户</button></form></div>
          <div class="card v12-table-wrap"><table class="v12-table"><thead><tr><th>角色</th><th>姓名</th><th>邮箱</th><th>部门</th><th>状态</th><th>操作</th></tr></thead><tbody>${all.length ? all.map(userRow).join('') : '<tr><td colspan="6"><div class="empty">没有匹配的用户</div></td></tr>'}</tbody></table></div>`;
        $('#v12-user-filter', box).addEventListener('submit', (ev) => { ev.preventDefault(); location.hash = `#/admin?tab=users&role=${encodeURIComponent($('#v12-f-role', box).value)}&q=${encodeURIComponent($('#v12-f-q', box).value.trim())}`; });
        $('#v12-user-create', box).addEventListener('submit', async (ev) => {
          ev.preventDefault(); const b = ev.submitter || ev.target.querySelector('button[type=submit]'); b.disabled = true;
          try { await api('/api/admin/users', { method: 'POST', body: { role: $('#v12-n-role', box).value, name: $('#v12-n-name', box).value.trim(), email: $('#v12-n-email', box).value.trim(), password: $('#v12-n-pw', box).value, departmentId: Number($('#v12-n-dept', box).value) || undefined } }); toast('用户已创建', 'ok'); renderAdmin(params); } catch (e) { toast(e.message, 'error'); b.disabled = false; }
        });
        $$('[data-ustatus]', box).forEach((b) => b.addEventListener('click', async () => {
          const [rle, id, action] = b.dataset.ustatus.split(':'); b.disabled = true;
          try { await api(`/api/admin/users/${rle}/${id}/status`, { method: 'POST', body: { action } }); toast('状态已更新', 'ok'); renderAdmin(params); } catch (e) { toast(e.message, 'error'); b.disabled = false; }
        }));
        $$('[data-ureset]', box).forEach((b) => b.addEventListener('click', async () => {
          const [rle, id] = b.dataset.ureset.split(':'); const pw = prompt('输入新密码（至少 8 位且包含字母和数字）'); if (!pw) return;
          try { await api(`/api/admin/users/${rle}/${id}/reset-password`, { method: 'POST', body: { password: pw } }); toast('密码已重置', 'ok'); } catch (e) { toast(e.message, 'error'); }
        }));
        $$('[data-uexport]', box).forEach((b) => b.addEventListener('click', async () => {
          const [rle, id] = b.dataset.uexport.split(':');
          try { const r = await api(`/api/admin/users/${rle}/${id}/export`); const blob = new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `user-${rle}-${id}.json`; a.click(); URL.revokeObjectURL(a.href); } catch (e) { toast(e.message, 'error'); }
        }));
        $$('[data-udelete]', box).forEach((b) => b.addEventListener('click', async () => {
          const [rle, id, email] = b.dataset.udelete.split(':');
          if (!confirm(`确定删除/停用 ${email}？学员将被软删除，教师将被停用。`)) return;
          try { await api(`/api/admin/users/${rle}/${id}/delete`, { method: 'POST' }); toast('已删除/停用', 'ok'); renderAdmin(params); } catch (e) { toast(e.message, 'error'); }
        }));
      } else if (tab === 'org') {
        const [users, depts, inv] = await Promise.all([api('/api/admin/users?role=all'), api('/api/admin/departments'), api('/api/admin/invites')]);
        const dlist = depts.departments || inv.departments || users.departments || [];
        box.innerHTML = `<div class="v12-grid-2">
          <div class="card"><h3>部门</h3><form id="v12-dept-add" class="v12-inline-form"><input class="input small" id="v12-dept-name" placeholder="部门名称" required /><button class="btn small primary" type="submit">新建部门</button></form><ul class="v12-list">${dlist.map((d) => `<li><span>${h(d.name)}</span><button class="btn small danger" data-del-dept="${d.id}">删除</button></li>`).join('') || '<li class="muted">暂无部门</li>'}</ul></div>
          <div class="card"><h3>教师邀请码</h3><p class="small muted">教师自助注册必须携带有效邀请码，一人一码。</p><form id="v12-inv-add" class="v12-inline-form"><input class="input small" id="v12-inv-note" placeholder="备注（如：数据科学教研室）" /><select class="input small" id="v12-inv-days"><option value="7">7 天有效</option><option value="30">30 天有效</option></select><button class="btn small primary" type="submit">生成邀请码</button></form><ul class="v12-list">${(inv.invites || []).map((x) => `<li><code>${h(x.code)}</code><span class="small muted">${h(x.note || '')} · ${x.usedAt ? '已使用' : `有效至 ${h(fmtTime(x.expiresAt))}`}</span><button class="btn small danger" data-del-inv="${h(x.code)}">删除</button></li>`).join('') || '<li class="muted">暂无邀请码</li>'}</ul></div></div>`;
        $('#v12-dept-add', box).addEventListener('submit', async (ev) => { ev.preventDefault(); try { await api('/api/admin/departments', { method: 'POST', body: { name: $('#v12-dept-name', box).value.trim() } }); toast('部门已创建', 'ok'); renderAdmin(params); } catch (e) { toast(e.message, 'error'); } });
        $$('[data-del-dept]', box).forEach((b) => b.addEventListener('click', async () => { if (!confirm('删除该部门？')) return; try { await api(`/api/admin/departments/${b.dataset.delDept}`, { method: 'DELETE' }); renderAdmin(params); } catch (e) { toast(e.message, 'error'); } }));
        $('#v12-inv-add', box).addEventListener('submit', async (ev) => { ev.preventDefault(); try { const r = await api('/api/admin/invites', { method: 'POST', body: { note: $('#v12-inv-note', box).value.trim(), days: Number($('#v12-inv-days', box).value) } }); toast(`邀请码：${r.invite.code}`, 'ok'); renderAdmin(params); } catch (e) { toast(e.message, 'error'); } });
        $$('[data-del-inv]', box).forEach((b) => b.addEventListener('click', async () => { if (!confirm('删除该邀请码？')) return; try { await api(`/api/admin/invites/${encodeURIComponent(b.dataset.delInv)}`, { method: 'DELETE' }); renderAdmin(params); } catch (e) { toast(e.message, 'error'); } }));
      } else {
        const r = await api('/api/admin/audit?limit=200');
        box.innerHTML = `<div class="card v12-table-wrap"><table class="v12-table"><thead><tr><th>时间</th><th>操作者</th><th>动作</th><th>对象</th><th>详情</th></tr></thead><tbody>${(r.logs || []).map((l) => `<tr><td class="small">${h(fmtTime(l.createdAt))}</td><td>${h(l.actorRole || '')} #${l.actorId ?? ''}</td><td><code>${h(l.action)}</code></td><td>${h(l.targetType || '')} ${h(l.targetId || '')}</td><td class="small muted">${h(l.detail ? JSON.stringify(l.detail) : '')}</td></tr>`).join('') || '<tr><td colspan="5"><div class="empty">暂无审计记录</div></td></tr>'}</tbody></table></div>`;
      }
    } catch (e) {
      box.innerHTML = `<div class="card"><div class="empty">${h(e.message || '加载失败')}</div></div>`;
      if (e.status === 403) box.innerHTML = `<div class="card"><div class="empty">当前账号不是管理员（ADMIN_EMAILS），无法使用管理后台。</div></div>`;
    }
  }


  // ---------- 教师课程工作室 ----------
  async function renderStudio(params) {
    const cid = Number(params.get('id') || 0);
    if (cid) return renderStudioCourse(cid);
    page(`<main class="page v12-studio-page"><div class="v12-head"><div><h1>课程工作室</h1><p class="muted">教师在主站自建课程：章节、课时、视频（MP4/WebM/MOV/M4V/OGG）、字幕（SRT/VTT）与班级发布。发布后该班学员可在「我的课程」中学习并领取证书。</p></div><div class="v12-row-actions"><a class="btn small" href="#/teacher">← 返回教学首页</a></div></div>
      <div class="card v12-create-course"><h3>新建课程</h3><form id="v12-course-form" class="v12-form-grid">
        <label>所属班级<select class="input" id="v12-c-class" required></select></label>
        <label>课程名称<input class="input" id="v12-c-title" maxlength="80" placeholder="如：Python 数据分析实战" required /></label>
        <label>副标题<input class="input" id="v12-c-sub" maxlength="120" placeholder="一句话说明课程内容" /></label>
        <label>分类<input class="input" id="v12-c-cat" maxlength="30" value="机器学习" /></label>
        <label>封面色<input class="input" id="v12-c-color" type="color" value="#155e75" /></label>
        <label class="v12-form-wide">课程简介<textarea class="input" id="v12-c-desc" rows="2" maxlength="3000" placeholder="课程目标、适合人群、学习要求"></textarea></label>
        <div class="v12-form-wide"><button class="btn primary" type="submit">创建课程</button></div>
      </form></div>
      <div id="v12-studio-list"><div class="card"><div class="empty">加载中…</div></div></div></main>`);
    try {
      const [tc, sc] = await Promise.all([api('/api/teacher/classes'), api('/api/teacher/courses/self')]);
      const classes = tc.classes || tc.items || [];
      const sel = $('#v12-c-class', appEl);
      sel.innerHTML = classes.map((c) => `<option value="${c.id}">${h(c.name)}</option>`).join('') || '<option value="">请先创建班级</option>';
      const box = $('#v12-studio-list', appEl);
      box.innerHTML = (sc.courses || []).length ? `<div class="v12-card-grid">${sc.courses.map((c) => `<a class="card v12-studio-card" href="#/teacher/studio?id=${c.id}"><div class="v12-course-color" style="background:${h(c.coverColor)}"></div><b>${h(c.title)}</b><span class="small muted">${h(c.className || '')} · ${c.lessonCount || 0} 课时 · ${c.published ? '已发布' : '草稿'}</span></a>`).join('')}</div>` : emptyBox('还没有自建课程，先创建一门吧');
      $('#v12-course-form', appEl).addEventListener('submit', async (ev) => {
        ev.preventDefault(); const btn = ev.target.querySelector('button[type=submit]'); btn.disabled = true;
        try { const r = await api('/api/teacher/courses/self', { method: 'POST', body: { classId: Number(sel.value), title: $('#v12-c-title', appEl).value.trim(), subtitle: $('#v12-c-sub', appEl).value.trim(), category: $('#v12-c-cat', appEl).value.trim(), coverColor: $('#v12-c-color', appEl).value, description: $('#v12-c-desc', appEl).value.trim() } }); toast('课程已创建', 'ok'); location.hash = `#/teacher/studio?id=${r.course.id}`; } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
      });
    } catch (e) { $('#v12-studio-list', appEl).innerHTML = emptyBox(e.message || '加载失败'); }
  }
  async function renderStudioCourse(cid) {
    page(`<main class="page v12-studio-page"><div id="v12-studio-detail"><div class="card"><div class="empty">加载中…</div></div></div></main>`);
    const box = $('#v12-studio-detail', appEl);
    const load = async () => {
      try {
        const d = await api(`/api/teacher/courses/self/${cid}`);
        const c = d.course; const chapters = d.chapters || [];
        box.innerHTML = `<div class="v12-head"><div><h1>${h(c.title)}</h1><p class="muted">${h(c.className || '')} · ${h(c.category || '')} · ${c.published ? '已发布' : '草稿'} · ${h(c.subtitle || '')}</p></div><div class="v12-row-actions"><button class="btn small" id="v12-c-pub">${c.published ? '取消发布' : '发布课程'}</button><a class="btn small" href="#/teacher/studio">← 返回列表</a></div></div>
          <div class="card v12-studio-meta"><form id="v12-c-edit" class="v12-inline-form"><input class="input small" id="v12-ce-title" value="${h(c.title)}" placeholder="课程名称" /><input class="input small" id="v12-ce-sub" value="${h(c.subtitle || '')}" placeholder="副标题" /><input class="input small" id="v12-ce-cat" value="${h(c.category || '')}" placeholder="分类" /><button class="btn small primary" type="submit">保存基本信息</button></form><p class="small muted">${h(c.description || '暂无简介')}</p></div>
          <div class="card"><div class="v12-section-head"><h3>章节与课时</h3><form id="v12-ch-add" class="v12-inline-form"><input class="input small" id="v12-ch-title" placeholder="新章节名称" required /><button class="btn small primary" type="submit">添加章节</button></form></div>
            ${chapters.length ? chapters.map((ch) => `<div class="v12-chapter" data-ch="${ch.id}"><div class="v12-chapter-head"><b>${h(ch.title)}</b><div class="v12-row-actions"><button class="btn small" data-ch-rename="${ch.id}">改名</button><button class="btn small danger" data-ch-del="${ch.id}">删除章节</button></div></div>
              ${(ch.lessons || []).map((l) => `<div class="v12-lesson-row" data-lid="${l.id}"><div><b>${h(l.title)}</b><span class="small muted"> ${l.durationMin || 0} 分钟 · ${l.videoUrl ? `视频 ${fmtSize(l.size)}` : '暂无视频'}${l.subtitleText ? ' · 已配字幕' : ''}</span></div>
                <div class="v12-row-actions"><button class="btn small" data-l-edit="${l.id}">编辑</button><label class="btn small">上传视频<input type="file" accept="video/mp4,video/webm,video/quicktime,video/x-m4v,video/ogg,.mp4,.webm,.mov,.m4v,.ogg" data-l-video="${l.id}" hidden /></label><button class="btn small" data-l-sub="${l.id}">字幕</button><button class="btn small danger" data-l-del="${l.id}">删除</button></div></div>`).join('') || '<p class="small muted">本章还没有课时</p>'}
              <form class="v12-inline-form v12-lesson-add" data-add-lesson="${ch.id}"><input class="input small" name="title" placeholder="新课时名称" required /><input class="input small" name="durationMin" type="number" min="0" max="600" placeholder="预计分钟" style="max-width:110px" /><button class="btn small primary" type="submit">添加课时</button></form></div>`).join('') : emptyBox('还没有章节，先添加一个章节')}
          </div>`;
        $('#v12-c-pub', box).addEventListener('click', async () => { try { await api(`/api/teacher/courses/self/${cid}`, { method: 'PATCH', body: { published: !c.published } }); toast(c.published ? '已取消发布' : '课程已发布', 'ok'); load(); } catch (e) { toast(e.message, 'error'); } });
        $('#v12-c-edit', box).addEventListener('submit', async (ev) => { ev.preventDefault(); try { await api(`/api/teacher/courses/self/${cid}`, { method: 'PATCH', body: { title: $('#v12-ce-title', box).value.trim(), subtitle: $('#v12-ce-sub', box).value.trim(), category: $('#v12-ce-cat', box).value.trim() } }); toast('已保存', 'ok'); load(); } catch (e) { toast(e.message, 'error'); } });
        $('#v12-ch-add', box).addEventListener('submit', async (ev) => { ev.preventDefault(); try { await api(`/api/teacher/courses/self/${cid}/chapters`, { method: 'POST', body: { title: $('#v12-ch-title', box).value.trim() } }); toast('章节已添加', 'ok'); load(); } catch (e) { toast(e.message, 'error'); } });
        $$('[data-ch-rename]', box).forEach((b) => b.addEventListener('click', async () => { const t = prompt('章节名称', b.closest('.v12-chapter-head').querySelector('b').textContent); if (!t) return; try { await api(`/api/teacher/courses/self/chapters/${b.dataset.chRename}`, { method: 'PATCH', body: { title: t.trim() } }); load(); } catch (e) { toast(e.message, 'error'); } }));
        $$('[data-ch-del]', box).forEach((b) => b.addEventListener('click', async () => { if (!confirm('删除章节会同时删除其下所有课时，确定？')) return; try { await api(`/api/teacher/courses/self/chapters/${b.dataset.chDel}`, { method: 'DELETE' }); toast('章节已删除', 'ok'); load(); } catch (e) { toast(e.message, 'error'); } }));
        $$('[data-add-lesson]', box).forEach((f) => f.addEventListener('submit', async (ev) => { ev.preventDefault(); const fd = new FormData(f); try { await api(`/api/teacher/courses/self/${cid}/lessons`, { method: 'POST', body: { chapterId: Number(f.dataset.addLesson), title: String(fd.get('title') || '').trim(), durationMin: Number(fd.get('durationMin') || 0) } }); toast('课时已添加', 'ok'); load(); } catch (e) { toast(e.message, 'error'); } }));
        $$('[data-l-edit]', box).forEach((b) => b.addEventListener('click', async () => {
          const lid = Number(b.dataset.lEdit); const ch = b.closest('.v12-chapter'); const row = chapters.find((x) => String(x.id) === ch.dataset.ch); const l = (row.lessons || []).find((x) => x.id === lid); if (!l) return;
          const title = prompt('课时名称', l.title); if (title == null) return;
          const content = prompt('课时正文（可留空，稍后再补充）', l.content || ''); if (content == null) return;
          const duration = prompt('预计分钟', String(l.durationMin || 0)); if (duration == null) return;
          try { await api(`/api/teacher/courses/self/lessons/${lid}`, { method: 'PATCH', body: { title: title.trim(), content, durationMin: Number(duration) || 0 } }); toast('课时已更新', 'ok'); load(); } catch (e) { toast(e.message, 'error'); }
        }));
        $$('[data-l-del]', box).forEach((b) => b.addEventListener('click', async () => { if (!confirm('删除该课时及其学员进度？')) return; try { await api(`/api/teacher/courses/self/lessons/${b.dataset.lDel}`, { method: 'DELETE' }); toast('课时已删除', 'ok'); load(); } catch (e) { toast(e.message, 'error'); } }));
        $$('[data-l-video]', box).forEach((inp) => inp.addEventListener('change', async () => {
          const f = inp.files[0]; if (!f) return; const fd = new FormData(); fd.append('file', f);
          toast('视频上传中，请保持页面打开…');
          try { await api(`/api/teacher/courses/self/lessons/${inp.dataset.lVideo}/video`, { method: 'POST', body: fd }); toast('视频已上传', 'ok'); load(); } catch (e) { toast(e.message, 'error'); inp.value = ''; }
        }));
        $$('[data-l-sub]', box).forEach((b) => b.addEventListener('click', async () => {
          const lid = Number(b.dataset.lSub); let hint = '';
          for (const ch of chapters) for (const l of (ch.lessons || [])) if (l.id === lid) hint = l.subtitleText || '';
          const text = prompt('粘贴字幕（SRT 或 WebVTT，至少包含时间轴如 00:00 --> 00:03）', hint); if (text == null) return;
          try { await api(`/api/teacher/courses/self/lessons/${lid}/subtitle`, { method: 'POST', body: { subtitleText: text } }); toast('字幕已保存', 'ok'); load(); } catch (e) { toast(e.message, 'error'); }
        }));
      } catch (e) { box.innerHTML = `<div class="card">${emptyBox(e.message || '加载失败')}<a class="btn" href="#/teacher/studio">返回列表</a></div>`; }
    };
    await load();
  }

  // ---------- 学员自建课播放器 ----------
  async function renderSelfCourse(cid) {
    page(`<main class="page v12-self-page"><div id="v12-self-body"><div class="card"><div class="empty">加载中…</div></div></div></main>`);
    const box = $('#v12-self-body', appEl);
    const d = await api(`/api/courses/self/${cid}`);
    const lessons = []; (d.chapters || []).forEach((ch) => (ch.lessons || []).forEach((l) => lessons.push({ ...l, chapterTitle: ch.title })));
    if (!lessons.length) { box.innerHTML = `<div class="card">${backLink(state.me.role === 'teacher' ? '#/teacher' : '#/student', '返回')}<div class="empty">这门课程还没有发布课时</div></div>`; return; }
    let idx = Math.max(0, lessons.findIndex((l) => !l.done)); if (idx < 0) idx = 0;
    let videoTimer = null;
    const render = () => {
      if (videoTimer) { clearInterval(videoTimer); videoTimer = null; }
      const l = lessons[idx]; const pct = Math.round((d.progress.done / Math.max(1, d.progress.total)) * 100);
      box.innerHTML = `<div class="v12-head"><div>${backLink(state.me.role === 'teacher' ? '#/teacher' : '#/student', '返回工作台')}<h1>${h(d.course.title)}</h1><p class="muted">${h(d.course.subtitle || '')} · 教师课程 · ${d.progress.done}/${d.progress.total} 已完成</p></div><div class="v12-progress-note" style="min-width:180px"><div class="bar"><i style="width:${pct}%"></i></div><span>${pct}%</span></div></div>
        <div class="v12-self-layout"><aside class="card v12-self-list">${d.chapters.map((ch) => `<div class="v12-self-ch"><b>${h(ch.title)}</b>${(ch.lessons || []).map((x) => { const i = lessons.findIndex((y) => y.id === x.id); return `<button type="button" class="v12-self-item ${i === idx ? 'active' : ''}" data-self-i="${i}"><span>${x.done ? '✓' : '○'}</span>${h(x.title)}</button>`; }).join('')}</div>`).join('')}</aside>
          <section class="card v12-self-main"><h2>${h(l.title)}</h2><div class="small muted">${h(l.chapterTitle)} · ${l.durationMin || 0} 分钟</div>
            ${l.videoUrl ? `<video id="v12-self-video" class="v12-video" controls playsinline preload="metadata" src="${h(l.videoUrl)}">${l.subtitleUrl ? `<track kind="subtitles" srclang="zh" label="中文字幕" src="${h(l.subtitleUrl)}" default />` : ''}</video>` : '<div class="v12-video-placeholder">本课时没有视频，阅读正文后点击「完成本课时」即可。</div>'}
            ${l.content ? `<div class="v12-lesson-content">${learnInline(l.content).replace(/\n/g, '<br/>')}</div>` : ''}
            <div class="v12-row-actions"><button type="button" class="btn primary" id="v12-self-done" ${l.done ? 'disabled' : ''}>${l.done ? '✓ 已完成本课时' : '完成本课时'}</button>${idx + 1 < lessons.length ? `<button type="button" class="btn" id="v12-self-next">下一课时 →</button>` : ''}</div>
            <div id="v12-self-extra" class="v12-self-extra"></div></section></div>`;
      $$('[data-self-i]', box).forEach((b) => b.addEventListener('click', () => { idx = Number(b.dataset.selfI); render(); }));
      const v = $('#v12-self-video', box);
      if (v) {
        let acc = 0;
        videoTimer = setInterval(() => { if (!v.isConnected) { clearInterval(videoTimer); videoTimer = null; return; } if (!v.paused && !v.ended && state.me && document.visibilityState === 'visible') { acc += 5; if (acc >= 15) { const sec = acc; acc = 0; api(`/api/student/self-courses/${cid}/lessons/${l.id}/progress`, { method: 'POST', body: { seconds: sec } }).catch(() => {}); } } }, 5000);
        v.addEventListener('ended', () => { if (!l.done && state.me.role === 'student') $('#v12-self-done', box)?.click(); });
      }
      const doneBtn = $('#v12-self-done', box);
      if (doneBtn) doneBtn.addEventListener('click', async () => {
        if (state.me.role === 'teacher') { toast('教师演示模式不会记入学情', 'warn'); return; }
        doneBtn.disabled = true;
        try { const r = await api(`/api/student/self-courses/${cid}/lessons/${l.id}/progress`, { method: 'POST', body: { done: true } }); l.done = true; d.progress.done += 1; toast('本课时已完成', 'ok'); if (r.certificate) { toast(`全部完成！已颁发证书 ${r.certificate.code}`, 'ok'); render(); const sl = $('#v12-self-extra', box); if (sl) sl.insertAdjacentHTML('afterbegin', `<div class="v12-cert-banner">🎓 已获得本课程结课证书 <a href="${h(r.certificate.pageUrl)}">查看证书 ${h(r.certificate.code)}</a></div>`); } else render(); }
        catch (e) { toast(e.message, 'error'); doneBtn.disabled = false; }
      });
      const nextBtn = $('#v12-self-next', box); if (nextBtn) nextBtn.addEventListener('click', () => { idx = Math.min(lessons.length - 1, idx + 1); render(); });
      try { mountLessonExtras($('#v12-self-extra', box), `tc-${cid}`, -1, { lessonId: l.id, selfCourse: true, courseTitle: d.course.title, lessonTitle: l.title }); } catch { /* */ }
    };
    render();
  }


  // ---------- 课程问答 + 笔记（内置课 / 自建课共用） ----------
  function mountLessonExtras(container, courseId, lessonIdx, opts = {}) {
    if (!container || !state.me) return;
    const idx = Math.max(0, Number(lessonIdx) || 0);
    container.innerHTML = `<div class="v12-extra-grid">
      <div class="v12-extra-col"><div class="v12-section-head"><h3>课程问答</h3><span class="small muted">不懂就问，老师回复会推送通知</span></div>
        <form class="v12-qa-form"><textarea class="input" rows="2" maxlength="600" placeholder="输入你的问题（最多 600 字）"></textarea><button class="btn small primary" type="submit">提问</button></form>
        <div class="v12-qa-list"><div class="small muted">加载中…</div></div></div>
      <div class="v12-extra-col"><div class="v12-section-head"><h3>我的笔记</h3><span class="small muted">${opts.selfCourse ? '按课程保存' : '按课时保存'}</span></div>
        <form class="v12-note-form"><textarea class="input" rows="2" maxlength="800" placeholder="记下关键理解、易错点或疑问…"></textarea><button class="btn small primary" type="submit">保存笔记</button></form>
        <div class="v12-note-list"><div class="small muted">加载中…</div></div></div>
    </div>`;
    const qaList = $('.v12-qa-list', container); const noteList = $('.v12-note-list', container);
    const isStudent = state.me.role === 'student';
    const loadQa = async () => {
      try {
        const r = await api(`/api/courses/${encodeURIComponent(courseId)}/questions?lessonIdx=${idx}`);
        const list = r.questions || [];
        qaList.innerHTML = list.length ? list.map((x) => `<div class="v12-qa-item"><div class="v12-qa-q"><b>${h(x.userName)}</b>${x.mine ? '<span class="tag blue">我</span>' : ''}<span class="small muted">${h(fmtTime(x.createdAt))}</span></div><p>${h(x.content)}</p>
          ${(x.answers || []).map((a) => `<div class="v12-qa-a ${a.isTeacher ? 'teacher' : ''}"><b>${a.isTeacher ? '教师' : ''}${h(a.userName)}</b><span class="small muted">${h(fmtTime(a.createdAt))}</span><p>${h(a.content)}</p></div>`).join('')}
          <form class="v12-answer-form" data-qid="${x.id}"><input class="input small" placeholder="写回复…" maxlength="1000" /><button class="btn small" type="submit">${isStudent ? '补充' : '回复'}</button></form></div>`).join('') : '<div class="small muted">还没有人提问，来问第一个问题吧。</div>';
        $$('.v12-answer-form', qaList).forEach((f) => f.addEventListener('submit', async (ev) => { ev.preventDefault(); const inp = f.querySelector('input'); const v = inp.value.trim(); if (!v) return; try { await api(`/api/courses/questions/${f.dataset.qid}/answers`, { method: 'POST', body: { content: v } }); inp.value = ''; loadQa(); } catch (e) { toast(e.message, 'error'); } }));
      } catch (e) { qaList.innerHTML = `<div class="small muted">${h(e.message || '问答加载失败')}</div>`; }
    };
    const loadNotes = async () => {
      if (!isStudent) { noteList.innerHTML = '<div class="small muted">教师账号不保存个人笔记。</div>'; return; }
      try {
        const r = await api(`/api/student/notes?courseId=${encodeURIComponent(courseId)}`);
        const list = (r.notes || []).filter((n) => opts.selfCourse || Number(n.lessonIdx) === idx);
        noteList.innerHTML = list.length ? list.map((n) => `<div class="v12-note-item"><p>${h(n.note || n.quote)}</p><span class="small muted">${h(fmtTime(n.createdAt))}</span><button type="button" class="link-btn" data-del-note="${n.id}">删除</button></div>`).join('') : '<div class="small muted">还没有笔记。</div>';
        $$('[data-del-note]', noteList).forEach((b) => b.addEventListener('click', async () => { try { await api(`/api/student/notes/${b.dataset.delNote}`, { method: 'DELETE' }); loadNotes(); } catch (e) { toast(e.message, 'error'); } }));
      } catch (e) { noteList.innerHTML = `<div class="small muted">${h(e.message || '笔记加载失败')}</div>`; }
    };
    $('.v12-qa-form', container).addEventListener('submit', async (ev) => { ev.preventDefault(); const ta = ev.target.querySelector('textarea'); const v = ta.value.trim(); if (!v) return; try { await api(`/api/courses/${encodeURIComponent(courseId)}/questions`, { method: 'POST', body: { content: v, lessonIdx: idx } }); ta.value = ''; toast('问题已提交', 'ok'); loadQa(); } catch (e) { toast(e.message, 'error'); } });
    $('.v12-note-form', container).addEventListener('submit', async (ev) => { ev.preventDefault(); const ta = ev.target.querySelector('textarea'); const v = ta.value.trim(); if (!v) return; try { await api('/api/student/notes', { method: 'POST', body: { courseId, lessonIdx: idx, note: v } }); ta.value = ''; toast('笔记已保存', 'ok'); loadNotes(); } catch (e) { toast(e.message, 'error'); } });
    loadQa(); loadNotes();
  }
  v12.quizEvent = function quizEvent(course, lessonIdx, qi, myIndexes, correct) {
    if (!state.me || state.me.role !== 'student') return;
    const lesson = course.lessons[lessonIdx]; const q = lesson && lesson.quiz && lesson.quiz[qi]; if (!q) return;
    const node = (course.graph && course.graph.nodes || []).find((n) => Number(n.lesson) === Number(lessonIdx));
    api('/api/learn/quiz-event', { method: 'POST', body: { courseId: course.id, courseTitle: course.title, lessonIndex: Number(lessonIdx), lessonTitle: lesson.title, questionIndex: Number(qi), selected: (myIndexes || []).map(Number) } }).catch(() => {});
  };
  v12.afterLearnLesson = function afterLearnLesson(course, idx) {
    if (!state.me) return;
    const actions = $('.learn-reader-actions', appEl);
    if (!actions) return;
    const sec = document.createElement('section');
    sec.className = 'card v12-lesson-tools obs-glass';
    sec.innerHTML = '<div class="v12-section-head"><h3>问答与笔记</h3><span class="small muted">本课提问、回复与笔记</span></div><div id="v12-lesson-extra"></div>';
    actions.parentNode.insertBefore(sec, actions);
    const box = $('#v12-lesson-extra', sec);
    const doneCount = course.lessons.filter((_, i) => false).length; // 证书按钮按服务端进度判断
    mountLessonExtras(box, course.id, idx, { courseTitle: course.title, lessonTitle: course.lessons[idx] && course.lessons[idx].title });
    const certWrap = document.createElement('div');
    certWrap.className = 'v12-lesson-cert';
    certWrap.innerHTML = `<button type="button" class="btn small" id="v12-issue-builtin-cert">完成全部课时后领取结课证书</button>`;
    box.appendChild(certWrap);
    const cb = $('#v12-issue-builtin-cert', certWrap);
    cb.addEventListener('click', async () => {
      cb.disabled = true;
      try { const r = await api('/api/student/certificates/issue', { method: 'POST', body: { courseId: course.id } }); toast('证书已颁发', 'ok'); location.hash = r.certificate.pageUrl.replace(/^#/, ''); } catch (e) { toast(e.message, 'error'); cb.disabled = false; }
    });
    if (state.me.role === 'student') {
      const timer = addTimer(setInterval(() => { if (document.visibilityState === 'visible') api('/api/learn/time', { method: 'POST', body: { courseId: course.id, lessonIndex: idx, seconds: 15 } }).catch(() => {}); }, 15000));
      addCleanup(() => { clearInterval(timer); });
    }
    try {
      const qa = new URLSearchParams(location.hash.split('?')[1] || '').get('qa');
      if (qa) setTimeout(() => sec.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
    } catch { /* */ }
  };

  // ---------- 作业互评 / 自评 ----------
  v12.afterStudentHomework = async function afterStudentHomework(id) {
    if (!state.me || state.me.role !== 'student') return;
    const main = $('main', appEl); if (!main) return;
    const sec = document.createElement('section'); sec.className = 'card v12-review-card'; sec.id = 'v12-review-card';
    sec.innerHTML = '<div class="small muted">正在加载互评与自评…</div>';
    main.appendChild(sec);
    let d;
    try { d = await api(`/api/student/homeworks/${id}/reviews`); } catch (e) { sec.remove(); return; }
    const criteria = d.homework.criteria || [];
    const formHtml = (mode, targetId, targetName, existing) => `<form class="v12-rubric-form" data-mode="${mode}" data-target="${targetId || ''}"><h4>${mode === 'self' ? '自评' : `互评：${h(targetName || '')}`}</h4>
      ${criteria.map((c) => `<label class="v12-rubric-row"><span>${h(c.title)} <small class="muted">满分 ${c.max}</small></span><input class="input small" type="number" min="0" max="${c.max}" step="0.5" data-crit="${h(c.id)}" value="${existing && existing.scores && existing.scores[c.id] != null ? h(existing.scores[c.id]) : ''}" placeholder="0-${c.max}" /></label>`).join('')}
      <textarea class="input" rows="2" maxlength="800" placeholder="评语（可选）">${h(existing ? existing.comment : '')}</textarea>
      <div class="v12-row-actions"><span class="small muted">${existing ? `上次评分 ${existing.totalScore ?? '—'} 分` : '尚未评分'}</span><button class="btn small primary" type="submit">提交${mode === 'self' ? '自评' : '互评'}</button></div></form>`;
    let fb = '';
    try {
      const detail = await api(`/api/student/homeworks/${id}`); const my = detail.my || {};
      if (my.graded) {
        const rs = my.rubricScores && typeof my.rubricScores === 'object' ? Object.entries(my.rubricScores) : [];
        const critTitle = (k) => { const c = criteria.find((x) => x.id === k); return c ? c.title : k; };
        const anns = Array.isArray(my.annotations) ? my.annotations : [];
        fb = `<div class="v12-feedback"><h4>教师批改：${my.score} 分 <span class="tag ${my.passed ? 'green' : 'red'}">${my.passed ? '已通过' : '未通过'}</span></h4>${my.comment ? `<p>${h(my.comment)}</p>` : ''}${rs.length ? `<div class="v12-table-wrap"><table class="v12-table"><thead><tr><th>评分项</th><th>得分</th></tr></thead><tbody>${rs.map(([k, v]) => `<tr><td>${h(critTitle(k))}</td><td>${h(String(v))}</td></tr>`).join('')}</tbody></table></div>` : ''}${anns.length ? `<div class="v12-annotations"><h4>逐条批注</h4><ul>${anns.map((a) => `<li>${a.quote ? `「${h(a.quote)}」` : ''}${a.note ? `：${h(a.note)}` : ''}</li>`).join('')}</ul></div>` : ''}</div>`;
      }
    } catch { /* 批改详情加载失败不影响互评 */ }
    sec.innerHTML = `${fb}<div class="v12-section-head"><h3>互评与自评</h3><span class="small muted">${d.submitterCount || 0} 人已提交${d.homework.groupMode ? ' · 小组作业' : ''}</span></div>
      ${d.homework.rubricText ? `<p class="small muted">${h(d.homework.rubricText)}</p>` : ''}
      <div class="v12-review-grid">
        ${d.mySubmission ? formHtml('self', 0, '', d.selfReview) : '<div class="small muted v12-review-missing">提交作业后可进行自评。</div>'}
        ${d.peerTarget ? formHtml('peer', d.peerTarget.userId, d.peerTarget.name, d.peerReview) : '<div class="small muted v12-review-missing">暂无互评对象（至少 2 人提交后按顺序分配）。</div>'}
      </div>
      <div class="v12-received"><h4>收到的评价</h4>${(d.received || []).length ? d.received.map((r) => `<div class="v12-received-row"><b>${r.mode === 'self' ? '自评' : `互评 · ${h(r.reviewerName)}`}</b>${r.totalScore != null ? `<span class="tag green">${r.totalScore} 分</span>` : ''}<p>${h(r.comment || '无评语')}</p></div>`).join('') : '<div class="small muted">还没有收到评价</div>'}</div>`;
    $$('.v12-rubric-form', sec).forEach((f) => f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const scores = {}; $$('[data-crit]', f).forEach((inp) => { if (inp.value !== '') scores[inp.dataset.crit] = Number(inp.value); });
      if (!Object.keys(scores).length) { toast('请至少为一项评分标准打分', 'error'); return; }
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
      try { const r = await api(`/api/student/homeworks/${id}/reviews`, { method: 'POST', body: { mode: f.dataset.mode, targetUserId: Number(f.dataset.target || 0), scores, comment: f.querySelector('textarea').value.trim() } }); toast(`已提交，总分 ${r.totalScore} 分`, 'ok'); sec.remove(); v12.afterStudentHomework(id); } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
    }));
  };

  // ---------- 学员首页 / 班级增强（自建课程入口、拍照签到） ----------
  v12.afterStudentHome = async function afterStudentHome() {
    if (!state.me || state.me.role !== 'student') return;
    const main = $('main', appEl); if (!main || main.querySelector('#v12-self-course-strip')) return;
    try {
      const r = await api('/api/student/self-courses');
      if (!(r.courses || []).length) return;
      const div = document.createElement('section'); div.id = 'v12-self-course-strip'; div.className = 'card v12-self-strip';
      div.innerHTML = `<div class="v12-section-head"><h3>班级自建课程</h3><a class="link-btn" href="#/obe">能力达成 →</a></div><div class="v12-card-grid">${r.courses.map((c) => `<a class="v12-self-card" href="#/self-course/${c.id}"><span class="v12-course-color" style="background:${h(c.coverColor || '#155e75')}"></span><b>${h(c.title)}</b><small class="muted">${h(c.teacherName || '')} · ${c.doneCount || 0}/${c.lessonCount || 0} 课时</small></a>`).join('')}</div>`;
      main.insertBefore(div, main.firstChild);
    } catch { /* */ }
  };
  v12.afterStudentClass = async function afterStudentClass(id) {
    if (!state.me || state.me.role !== 'student') return;
    try {
      const d = await api('/api/student/classes/' + id);
      const active = (d.signins || []).filter((s) => s.active && (s.mode || 'code') === 'photo' && !s.signed);
      if (!active.length) return;
      const main = $('main', appEl); if (!main) return;
      const card = document.createElement('div'); card.className = 'card v12-photo-signin-card'; card.id = 'v12-photo-signin';
      card.innerHTML = `<b>拍照签到</b>${active.map((s) => `<div class="v12-photo-row"><span>${h(s.title)}</span><label class="btn small primary">拍照 / 上传照片<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" data-photo-signin="${s.id}" hidden /></label></div>`).join('')}<div class="small muted">照片仅用于教师核验签到，单张不超过 8MB。</div>`;
      main.insertBefore(card, main.firstChild);
      $$('[data-photo-signin]', card).forEach((inp) => inp.addEventListener('change', async () => {
        const f = inp.files[0]; if (!f) return; const fd = new FormData(); fd.append('photo', f);
        try { const r = await api(`/api/student/signins/${inp.dataset.photoSignin}/photo-checkin`, { method: 'POST', body: fd }); toast(r.already ? '你已签到过' : `拍照签到成功：${r.title}`, 'ok'); card.remove(); } catch (e) { toast(e.message, 'error'); inp.value = ''; }
      }));
    } catch { /* */ }
  };


  // ---------- 教师班级工具面板（成绩册/OBE/时长/题库/分组/互评延期/签到/对比报告） ----------
  const TEACHER_TABS = [['gradebook', '成绩册'], ['obe', 'OBE 达成'], ['time', '学习时长'], ['bank', '题库导入导出'], ['groups', '分组'], ['review', '互评与延期'], ['signin', '签到汇总'], ['compare', '班级对比与报告']];
  v12.afterTeacherClass = async function afterTeacherClass(id) {
    if (!state.me || state.me.role !== 'teacher') return;
    const main = $('main', appEl); if (!main || $('#v12-teacher-tools')) return;
    const sec = document.createElement('section'); sec.className = 'card v12-teacher-tools'; sec.id = 'v12-teacher-tools';
    sec.innerHTML = `<div class="v12-section-head"><h3>教学增强工具</h3><span class="small muted">成绩册 · OBE · 学习时长 · 题库 · 分组 · 互评 · 签到 · 对比</span></div><div class="v12-tabs" id="v12-tt-tabs">${TEACHER_TABS.map(([k, n], i) => `<button type="button" class="v12-tab ${i === 0 ? 'active' : ''}" data-tt="${k}">${n}</button>`).join('')}</div><div id="v12-tt-body"><div class="empty">加载中…</div></div>`;
    main.appendChild(sec);
    const body = $('#v12-tt-body', sec);
    let classData = null;
    const getClass = async () => { if (!classData) classData = await api(`/api/teacher/classes/${id}`); return classData; };
    const setTab = (k) => { $$('[data-tt]', sec).forEach((b) => b.classList.toggle('active', b.dataset.tt === k)); loadTab(k).catch((e) => { body.innerHTML = `<div class="empty">${h(e.message || '加载失败')}</div>`; }); };
    $$('[data-tt]', sec).forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tt)));
    async function loadTab(k) {
      body.innerHTML = '<div class="empty">加载中…</div>';
      if (k === 'gradebook') {
        const r = await api(`/api/teacher/classes/${id}/gradebook`);
        const cs = r.columns || []; const ms = r.members || [];
        body.innerHTML = `<div class="v12-row-actions"><a class="btn small" href="/api/teacher/classes/${id}/gradebook?format=csv">下载 CSV 成绩册</a><form id="v12-weights" class="v12-inline-form"><label class="small">作业% <input class="input small v12-w" type="number" min="0" max="100" value="${r.weights.homework}" /></label><label class="small">测验% <input class="input small v12-w" type="number" min="0" max="100" value="${r.weights.quiz}" /></label><label class="small">考试% <input class="input small v12-w" type="number" min="0" max="100" value="${r.weights.exam}" /></label><button class="btn small primary" type="submit">保存权重</button></form></div>
          ${ms.length ? `<div class="v12-table-wrap"><table class="v12-table v12-table-compact"><thead><tr><th>学员</th>${cs.map((c) => `<th>${h(c.title)}<small class="muted">/${c.max}</small></th>`).join('')}<th>作业均分</th><th>测验均分</th><th>考试均分</th><th>加权总评</th></tr></thead><tbody>${ms.map((m) => `<tr><td>${h(m.name)}</td>${cs.map((c) => `<td>${m.cells[c.key] ? h(m.cells[c.key].score) : '—'}</td>`).join('')}<td>${m.categories.homework ?? '—'}</td><td>${m.categories.quiz ?? '—'}</td><td>${m.categories.exam ?? '—'}</td><td><b>${m.total ?? '—'}</b></td></tr>`).join('')}</tbody></table></div>` : emptyBox('班级还没有学员')}`;
        $('#v12-weights', body).addEventListener('submit', async (ev) => { ev.preventDefault(); const vals = $$('.v12-w', body).map((x) => Number(x.value) || 0); try { await api(`/api/teacher/classes/${id}/grade-weights`, { method: 'POST', body: { weights: { homework: vals[0], quiz: vals[1], exam: vals[2] } } }); toast('权重已保存', 'ok'); setTab('gradebook'); } catch (e) { toast(e.message, 'error'); } });
      } else if (k === 'obe') {
        const r = await api(`/api/teacher/classes/${id}/obe`); const sm = r.summary || {};
        body.innerHTML = `<div class="v12-stat-row"><div class="v12-stat"><span>学员数</span><b>${sm.total || 0}</b></div><div class="v12-stat"><span>已达成</span><b>${sm.achieved || 0}</b></div><div class="v12-stat"><span>达成率</span><b>${sm.rate || 0}%</b></div><div class="v12-stat"><span>平均完成度</span><b>${sm.avgCompletion || 0}%</b></div></div>
          <div class="v12-table-wrap"><table class="v12-table"><thead><tr><th>学员</th><th>内置课完成度</th><th>自测正确率</th><th>作业均分</th><th>测验均分</th><th>达成</th><th>课程明细</th></tr></thead><tbody>${(r.members || []).map((m) => `<tr><td>${h(m.name)}</td><td>${m.completion}%</td><td>${m.quizRate == null ? '—' : `${m.quizRate}%`}</td><td>${m.homeworkAvg ?? '—'}</td><td>${m.quizAvg ?? '—'}</td><td>${m.achieved ? '<span class="tag green">已达成</span>' : '<span class="tag grey">未达成</span>'}</td><td class="small muted">${(m.courses || []).map((c) => `${h(c.title)} ${c.completion}%`).join('；') || '暂无学习记录'}</td></tr>`).join('') || '<tr><td colspan="7">暂无学员</td></tr>'}</tbody></table></div>`;
      } else if (k === 'time') {
        const r = await api(`/api/teacher/classes/${id}/learning-time`);
        body.innerHTML = `<p class="small muted">班级累计学习时长：<b>${r.totalMinutes || 0} 分钟</b>（来自内置课与自建课学习心跳，按 15 秒节拍累计）</p><div class="v12-table-wrap"><table class="v12-table"><thead><tr><th>学员</th><th>总时长</th><th>分课程明细</th></tr></thead><tbody>${(r.members || []).map((m) => `<tr><td>${h(m.name)}</td><td>${m.minutes} 分钟</td><td class="small muted">${(m.courses || []).map((c) => `${h(c.title)} ${c.minutes} 分钟`).join('；') || '暂无记录'}</td></tr>`).join('') || '<tr><td colspan="3">暂无学员</td></tr>'}</tbody></table></div>`;
      } else if (k === 'bank') {
        body.innerHTML = `<div class="v12-grid-2"><div><h4>导入题库</h4><p class="small muted">支持 xlsx / csv / json / docx / txt / md。表格列：题型、题干、选项A-F、答案、解析、知识点、难度。txt/md 每题用「单选：题干」开头，换行写「A. 选项」「B. 选项」「答案：B」「解析：…」，每题之间空一行（题型支持 单选/多选/判断/填空/计算/编程）。</p><form id="v12-import-form" class="v12-inline-form"><input type="file" id="v12-import-file" accept=".xlsx,.xls,.csv,.json,.docx,.txt,.md" /><button class="btn small primary" type="submit">导入到班级题库</button></form><div id="v12-import-result" class="small muted"></div></div>
          <div><h4>导出题库</h4><p class="small muted">导出当前班级题库，便于备份、交换或再编辑。</p><div class="v12-row-actions"><a class="btn small" href="/api/teacher/classes/${id}/questions/export?format=xlsx">导出 Excel</a><a class="btn small" href="/api/teacher/classes/${id}/questions/export?format=csv">导出 CSV</a><a class="btn small" href="/api/teacher/classes/${id}/questions/export?format=json">导出 JSON</a></div></div></div>`;
        $('#v12-import-form', body).addEventListener('submit', async (ev) => {
          ev.preventDefault(); const f = $('#v12-import-file', body).files[0]; if (!f) { toast('请选择要导入的文件', 'error'); return; }
          const fd = new FormData(); fd.append('file', f); const btn = ev.target.querySelector('button[type=submit]'); btn.disabled = true; $('#v12-import-result', body).textContent = '导入中…';
          try { const r = await api(`/api/teacher/classes/${id}/questions/import`, { method: 'POST', body: fd }); $('#v12-import-result', body).innerHTML = `成功导入 <b>${r.imported}</b> 题${r.failed ? `，失败 ${r.failed} 题` : ''}${(r.errors || []).length ? `<ul class="v12-errors">${r.errors.slice(0, 12).map((x) => `<li>第 ${x.line ?? '?'} 行：${h(x.error || x.message || '格式错误')}</li>`).join('')}</ul>` : ''}`; toast(`导入完成：${r.imported} 题`, 'ok'); } catch (e) { $('#v12-import-result', body).textContent = e.message; toast(e.message, 'error'); }
          btn.disabled = false;
        });
      } else if (k === 'groups') {
        const r = await api(`/api/teacher/classes/${id}/groups`);
        body.innerHTML = `<div class="v12-row-actions"><form id="v12-group-auto" class="v12-inline-form"><label class="small">每组人数 <input class="input small" id="v12-group-size" type="number" min="2" max="12" value="4" style="width:74px" /></label><button class="btn small primary" type="submit">随机自动分组</button></form></div>
          ${(r.groups || []).length ? `<div class="v12-card-grid">${r.groups.map((g) => `<div class="v12-group-card"><b>${h(g.name)}</b><span class="small muted">${(g.members || []).map((m) => h(m.name)).join('、') || '暂无成员'}</span></div>`).join('')}</div>` : emptyBox('还没有分组。自动分组会随机打乱班级成员并按人数均衡分配。')}`;
        $('#v12-group-auto', body).addEventListener('submit', async (ev) => { ev.preventDefault(); try { await api(`/api/teacher/classes/${id}/groups/auto`, { method: 'POST', body: { size: Number($('#v12-group-size', body).value) || 4 } }); toast('已自动分组', 'ok'); setTab('groups'); } catch (e) { toast(e.message, 'error'); } });
      } else if (k === 'review') {
        const d = await getClass(); const hws = d.homeworks || [];
        body.innerHTML = hws.length ? hws.map((hw) => `<div class="v12-review-hw" data-hw="${hw.id}"><div class="v12-section-head"><b>${h(hw.title)}</b><div class="v12-row-actions"><button type="button" class="btn small" data-hw-reviews="${hw.id}">查看互评</button><button type="button" class="btn small" data-hw-ext="${hw.id}">延期管理</button></div></div><div class="v12-review-hw-body" id="v12-hw-body-${hw.id}"></div></div>`).join('') : emptyBox('班级还没有作业');
        $$('[data-hw-reviews]', body).forEach((b) => b.addEventListener('click', async () => {
          const el = $(`#v12-hw-body-${b.dataset.hwReviews}`, body); el.innerHTML = '加载中…';
          try { const r = await api(`/api/teacher/homeworks/${b.dataset.hwReviews}/reviews`); el.innerHTML = `<p class="small muted">评分标准：${(r.homework.criteria || []).map((c) => `${h(c.title)}（${c.max}分）`).join('、')}${r.homework.groupMode ? ' · 小组作业' : ''}</p>${(r.submissions || []).map((s) => `<div class="v12-review-row"><b>${h(s.name)}</b>${s.selfAvg != null ? `<span class="tag blue">自评 ${s.selfAvg}</span>` : ''}${s.peerAvg != null ? `<span class="tag green">互评均分 ${s.peerAvg}</span>` : ''}${(s.reviews || []).length ? `<ul>${s.reviews.map((rv) => `<li class="small">${rv.mode === 'self' ? '自评' : `互评（${h(rv.reviewerName)}）`}：${rv.totalScore ?? '—'} 分 ${h(rv.comment || '')}</li>`).join('')}</ul>` : '<span class="small muted">暂无评价</span>'}</div>`).join('') || '<div class="small muted">暂无提交</div>'}`; } catch (e) { el.textContent = e.message; }
        }));
        $$('[data-hw-ext]', body).forEach((b) => b.addEventListener('click', async () => {
          const hwId = b.dataset.hwExt; const el = $(`#v12-hw-body-${hwId}`, body); el.innerHTML = '加载中…';
          try {
            const [r, d2] = await Promise.all([api(`/api/teacher/homeworks/${hwId}/extension`), getClass()]);
            const members = d2.members || [];
            el.innerHTML = `<div class="v12-ext-list">${(r.extensions || []).map((x) => `<div class="v12-ext-row"><span>${h(x.name)}</span><span class="small muted">延至 ${h(fmtTime(x.deadline))} ${h(x.reason || '')}</span><button type="button" class="btn small danger" data-ext-del="${x.userId}">取消</button></div>`).join('') || '<div class="small muted">暂无个人延期</div>'}</div>
              <form class="v12-inline-form v12-ext-form" data-hw="${hwId}"><select class="input small" name="uid">${members.map((m) => `<option value="${m.userId ?? m.id}">${h(m.name)}</option>`).join('')}</select><input class="input small" type="datetime-local" name="deadline" required /><input class="input small" name="reason" placeholder="原因（选填）" /><button class="btn small primary" type="submit">设置延期</button></form>`;
            el.querySelector('.v12-ext-form').addEventListener('submit', async (ev) => { ev.preventDefault(); const f = ev.target; try { const dl = new Date(f.deadline.value).toISOString().slice(0, 19).replace('T', ' '); await api(`/api/teacher/homeworks/${hwId}/extensions`, { method: 'POST', body: { userId: Number(f.uid.value), deadline: dl, reason: f.reason.value.trim() } }); toast('已设置延期', 'ok'); b.click(); } catch (e) { toast(e.message, 'error'); } });
          } catch (e) { el.textContent = e.message; }
        }));
        body.addEventListener('click', async (ev) => { const b = ev.target.closest && ev.target.closest('[data-ext-del]'); if (!b) return; const form = b.closest('.v12-ext-list').nextElementSibling; const hwId = form && form.dataset.hw; if (!hwId) return; try { await api(`/api/teacher/homeworks/${hwId}/extensions/${b.dataset.extDel}`, { method: 'DELETE' }); toast('已取消延期', 'ok'); body.querySelector(`[data-hw-ext="${hwId}"]`)?.click(); } catch (e) { toast(e.message, 'error'); } });
      } else if (k === 'signin') {
        const d = await getClass(); const signs = d.signins || [];
        body.innerHTML = signs.length ? `<div class="v12-table-wrap"><table class="v12-table"><thead><tr><th>签到</th><th>模式</th><th>状态</th><th>操作</th></tr></thead><tbody>${signs.map((s) => `<tr><td>${h(s.title)}<div class="small muted">${h(fmtTime(s.createdAt || s.created_at))}</div></td><td>${({ code: '签到码', gesture: '手势', location: '定位', photo: '拍照' }[s.mode] || s.mode || '签到码')}${s.qrDynamic ? ' · 动态二维码' : ''}</td><td>${s.active ? '<span class="tag green">进行中</span>' : '<span class="tag grey">已结束</span>'}</td><td class="v12-actions"><button type="button" class="btn small" data-sn-sum="${s.id}">考勤汇总</button><button type="button" class="btn small" data-sn-qr="${s.id}">二维码</button><a class="btn small" href="/api/teacher/signins/${s.id}/summary?format=csv">CSV</a></td></tr>`).join('')}</tbody></table></div><div id="v12-signin-detail"></div>` : emptyBox('班级还没有签到记录');
        const detail = $('#v12-signin-detail', body);
        $$('[data-sn-sum]', body).forEach((b) => b.addEventListener('click', async () => {
          detail.innerHTML = '加载中…';
          try {
            const r = await api(`/api/teacher/signins/${b.dataset.snSum}/summary`);
            const st = r.stats || {};
            const labels = { on_time: '正常', late: '迟到', leave: '请假', early: '早退', absent: '缺勤' };
            detail.innerHTML = `<div class="v12-section-head"><h4>${h(r.signin.title)} · 考勤汇总</h4><span class="small muted">正常 ${st.onTime || 0} · 迟到 ${st.late || 0} · 请假 ${st.leave || 0} · 早退 ${st.early || 0} · 缺勤 ${st.absent || 0}</span></div><div class="v12-table-wrap"><table class="v12-table"><thead><tr><th>学员</th><th>状态</th><th>签到时间</th><th>备注</th><th>照片</th></tr></thead><tbody>${(r.records || []).map((x) => `<tr><td>${h(x.name)}</td><td><select class="input small" data-sn-status="${r.signin.id}:${x.userId}">${Object.entries(labels).map(([k, v]) => `<option value="${k}" ${x.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></td><td class="small">${x.signedAt ? h(fmtTime(x.signedAt)) : '—'}<div class="muted">${h(x.method || '')}${x.source === 'teacher' ? ' · 教师修改' : ''}</div></td><td><input class="input small" data-sn-remark="${r.signin.id}:${x.userId}" value="${h(x.remark || '')}" placeholder="备注" /></td><td>${x.photoUrl ? `<a href="${h(x.photoUrl)}" target="_blank" rel="noopener">查看照片</a>` : '—'}</td></tr>`).join('')}</tbody></table></div>`;
            $$('[data-sn-status]', detail).forEach((sel) => sel.addEventListener('change', async () => {
              const [sid, uid] = sel.dataset.snStatus.split(':'); const remarkInp = detail.querySelector(`[data-sn-remark="${sid}:${uid}"]`);
              try { await api(`/api/teacher/signins/${sid}/records/${uid}`, { method: 'PATCH', body: { status: sel.value, remark: remarkInp ? remarkInp.value.trim() : '' } }); toast('考勤状态已更新', 'ok'); b.click(); } catch (e) { toast(e.message, 'error'); }
            }));
          } catch (e) { detail.innerHTML = emptyBox(e.message); }
        }));
        $$('[data-sn-qr]', body).forEach((b) => b.addEventListener('click', async () => {
          detail.innerHTML = '生成二维码中…';
          try {
            const r = await api(`/api/teacher/signins/${b.dataset.snQr}/qr`);
            detail.innerHTML = `<div class="v12-qr-box">${r.qrDataUrl ? `<img src="${h(r.qrDataUrl)}" alt="签到二维码" />` : '<div class="small muted">服务器未安装二维码库，请复制链接</div>'}<div><b>${r.dynamic ? `动态二维码（每 10 秒刷新，剩余 ${r.refreshInSec} 秒）` : '静态签到二维码'}</b><p class="small" style="word-break:break-all">${h(r.url)}</p>${r.dynamic ? '<button type="button" class="btn small primary" id="v12-qr-refresh">立即刷新</button>' : ''}</div></div>`;
            const rf = $('#v12-qr-refresh', detail); if (rf) rf.addEventListener('click', () => b.click());
            if (r.dynamic) { const t = addTimer(setTimeout(() => { try { if (detail.isConnected) b.click(); } catch { /* */ } }, Math.max(2, r.refreshInSec) * 1000)); addCleanup(() => clearTimeout(t)); }
          } catch (e) { detail.innerHTML = emptyBox(e.message); }
        }));
      } else if (k === 'compare') {
        const all = await api('/api/teacher/classes'); const classes = all.classes || [];
        const r = await api(`/api/teacher/classes/${id}/compare`);
        body.innerHTML = `<div class="v12-row-actions"><form id="v12-compare-form" class="v12-inline-form"><label class="small">对比班级 <select class="input small" id="v12-compare-sel" multiple size="3">${classes.map((c) => `<option value="${c.id}" ${c.id === Number(id) ? 'selected' : ''}>${h(c.name)}</option>`).join('')}</select></label><button class="btn small primary" type="submit">开始对比</button></form><a class="btn small" href="/api/teacher/classes/${id}/report">下载本班学情报告 CSV</a></div>
          <div class="v12-table-wrap"><table class="v12-table"><thead><tr><th>班级</th><th>人数</th><th>作业数</th><th>作业提交率</th><th>作业均分</th><th>测验均分</th><th>考试均分</th><th>7日活跃率</th><th>学习时长(分)</th><th>内置课完成度</th></tr></thead><tbody>${(r.classes || []).map((c) => `<tr><td>${h(c.name)}</td><td>${c.members}</td><td>${c.homeworkCount}</td><td>${c.homeworkSubmissionRate}%</td><td>${c.homeworkAvg}</td><td>${c.quizAvg}</td><td>${c.examAvg}</td><td>${c.active7Rate}%</td><td>${c.studyMinutes}</td><td>${c.builtinCompletion}%</td></tr>`).join('')}</tbody></table></div>`;
        $('#v12-compare-form', body).addEventListener('submit', async (ev) => { ev.preventDefault(); const idsSel = $$('#v12-compare-sel option:checked', body).map((o) => o.value); try { const rr = await api(`/api/teacher/classes/${id}/compare?ids=${encodeURIComponent(idsSel.join(','))}`); body.querySelector('.v12-table-wrap').innerHTML = `<table class="v12-table"><thead><tr><th>班级</th><th>人数</th><th>作业数</th><th>提交率</th><th>作业均分</th><th>测验均分</th><th>考试均分</th><th>7日活跃</th><th>时长(分)</th><th>完成度</th></tr></thead><tbody>${(rr.classes || []).map((c) => `<tr><td>${h(c.name)}</td><td>${c.members}</td><td>${c.homeworkCount}</td><td>${c.homeworkSubmissionRate}%</td><td>${c.homeworkAvg}</td><td>${c.quizAvg}</td><td>${c.examAvg}</td><td>${c.active7Rate}%</td><td>${c.studyMinutes}</td><td>${c.builtinCompletion}%</td></tr>`).join('')}</tbody></table>`; } catch (e) { toast(e.message, 'error'); } });
      }
    }
    await setTab('gradebook');
  };


  // ---------- 直播互动（聊天 / 在线人数 / 心跳 / 随堂投票） ----------
  v12.afterLivePage = async function afterLivePage(id) {
    if (!state.me) return;
    const card = $('.live-public-card', appEl); if (!card || $('#v12-live-panel')) return;
    const sec = document.createElement('section'); sec.id = 'v12-live-panel'; sec.className = 'v12-live-panel';
    sec.innerHTML = `<div class="v12-live-cols"><div class="v12-live-chat"><div class="v12-section-head"><h4>直播互动聊天</h4><span class="small muted">在线 <b id="v12-live-online">–</b> 人</span></div><div id="v12-live-msgs" class="v12-live-msgs"><div class="small muted">加载中…</div></div><form id="v12-live-form" class="v12-inline-form"><input class="input small" id="v12-live-input" maxlength="300" placeholder="说点什么…" style="flex:1" /><button class="btn small primary" type="submit">发送</button></form></div>
      <div class="v12-live-quiz"><div class="v12-section-head"><h4>随堂投票</h4><span class="small muted" id="v12-live-role">${state.me.role === 'teacher' ? '教师可出题' : '匿名统计'}</span></div><div id="v12-live-qbox"><div class="small muted">加载中…</div></div>${state.me.role === 'teacher' ? `<form id="v12-live-qform" class="v12-live-qform"><input class="input small" id="v12-lq-title" maxlength="200" placeholder="题目" required /><input class="input small v12-lq-opt" placeholder="选项 A" required /><input class="input small v12-lq-opt" placeholder="选项 B" required /><input class="input small v12-lq-opt" placeholder="选项 C（可选）" /><input class="input small v12-lq-opt" placeholder="选项 D（可选）" /><label class="small">正确选项 <select class="input small" id="v12-lq-answer"><option value="0">A</option><option value="1">B</option><option value="2">C</option><option value="3">D</option></select></label><button class="btn small primary" type="submit">发布题目</button><button class="btn small" type="button" id="v12-lq-close">关闭当前题</button><a class="btn small" href="/api/teacher/live/${id}/attendance?format=csv">下载观看记录 CSV</a></form>` : ''}</div></div>`;
    card.appendChild(sec);
    const msgsEl = $('#v12-live-msgs', sec); const onlineEl = $('#v12-live-online', sec); let lastId = 0; let polling = false;
    const append = (list) => {
      for (const m of list) {
        if (m.id <= lastId) continue; lastId = Math.max(lastId, m.id);
        const div = document.createElement('div'); div.className = `v12-live-msg ${m.role === 'teacher' ? 'teacher' : ''}`;
        div.innerHTML = `<b>${h(m.name)}${m.role === 'teacher' ? ' · 教师' : ''}</b><span>${h(m.content)}</span><small>${h(fmtTime(m.createdAt))}</small>`; msgsEl.appendChild(div);
      }
      if (msgsEl.querySelector('.empty-init')) msgsEl.querySelector('.empty-init').remove();
      msgsEl.scrollTop = msgsEl.scrollHeight;
    };
    const loadMsgs = async () => {
      if (polling) return; polling = true;
      try { const r = await api(`/api/live/${id}/messages?after=${lastId}`); onlineEl.textContent = r.online ?? 0; if (r.messages && r.messages.length) { if (lastId === 0) msgsEl.innerHTML = ''; append(r.messages); } else if (lastId === 0 && !msgsEl.children.length) msgsEl.innerHTML = '<div class="small muted">还没有人发言，来说第一句。</div>'; } catch { /* */ }
      polling = false;
    };
    const loadQs = async () => {
      const box = $('#v12-live-qbox', sec);
      try {
        const r = await api(`/api/live/${id}/questions`); const qs = r.questions || [];
        box.innerHTML = qs.length ? qs.map((x) => `<div class="v12-live-q"><b>${h(x.question)}</b>${x.status === 'open' ? '<span class="tag amber">作答中</span>' : '<span class="tag grey">已关闭</span>'}
          <div class="v12-live-opts">${x.options.map((opt, i) => { const pct = x.total ? Math.round((x.counts[i] || 0) / x.total * 100) : 0; const mine = x.myAnswer === i; const right = x.answerIdx === i; const can = state.me.role === 'student' && x.status === 'open' && x.myAnswer == null; return `<button type="button" class="v12-live-opt ${mine ? 'mine' : ''} ${x.answerIdx != null && right ? 'right' : ''}" data-lq-answer="${x.id}:${i}" ${can ? '' : 'disabled'}><span>${String.fromCharCode(65 + i)}. ${h(opt)}</span><em>${pct}% (${x.counts[i] || 0})</em></button>`; }).join('')}</div>
          ${x.answerIdx != null ? `<div class="small muted">正确答案：${String.fromCharCode(65 + x.answerIdx)} · 共 ${x.total || 0} 人作答</div>` : `<div class="small muted">已有 ${x.total || 0} 人作答${x.myAnswer != null ? ' · 你已作答' : ''}</div>`}
          ${state.me.role === 'teacher' && x.status === 'open' ? `<button type="button" class="btn small" data-lq-close="${x.id}">关闭本题</button>` : ''}</div>`).join('') : '<div class="small muted">暂无随堂投票题。</div>';
        $$('[data-lq-answer]', box).forEach((b) => b.addEventListener('click', async () => { const [qid, oi] = b.dataset.lqAnswer.split(':'); try { await api(`/api/live/${id}/questions/${qid}/answer`, { method: 'POST', body: { optionIdx: Number(oi) } }); toast('已作答', 'ok'); loadQs(); } catch (e) { toast(e.message, 'error'); } }));
        $$('[data-lq-close]', box).forEach((b) => b.addEventListener('click', async () => { try { await api(`/api/teacher/live/${id}/questions/${b.dataset.lqClose}/close`, { method: 'POST' }); toast('已关闭作答', 'ok'); loadQs(); } catch (e) { toast(e.message, 'error'); } }));
      } catch (e) { box.innerHTML = `<div class="small muted">${h(e.message || '题目加载失败')}</div>`; }
    };
    $('#v12-live-form', sec).addEventListener('submit', async (ev) => {
      ev.preventDefault(); const inp = $('#v12-live-input', sec); const v = inp.value.trim(); if (!v) return;
      try { await api(`/api/live/${id}/messages`, { method: 'POST', body: { content: v } }); inp.value = ''; await loadMsgs(); } catch (e) { toast(e.message, 'error'); }
    });
    const qf = $('#v12-live-qform', sec);
    if (qf) {
      qf.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const options = $$('.v12-lq-opt', qf).map((x) => x.value.trim()).filter(Boolean);
        const answerIdx = Number($('#v12-lq-answer', qf).value); const question = $('#v12-lq-title', qf).value.trim();
        if (options.length < 2) { toast('至少填写 2 个选项', 'error'); return; }
        if (answerIdx >= options.length) { toast('正确选项超出了已填选项', 'error'); return; }
        try { await api(`/api/teacher/live/${id}/questions`, { method: 'POST', body: { question, options, answerIdx } }); toast('题目已发布', 'ok'); qf.reset(); loadQs(); } catch (e) { toast(e.message, 'error'); }
      });
      $('#v12-lq-close', qf).addEventListener('click', async () => { try { const r = await api(`/api/live/${id}/questions`); const open = (r.questions || []).find((x) => x.status === 'open'); if (!open) { toast('当前没有进行中的题目'); return; } await api(`/api/teacher/live/${id}/questions/${open.id}/close`, { method: 'POST' }); toast('已关闭作答', 'ok'); loadQs(); } catch (e) { toast(e.message, 'error'); } });
    }
    await loadMsgs(); await loadQs();
    const hb = async () => { try { const r = await api(`/api/live/${id}/heartbeat`, { method: 'POST', body: { seconds: 15 } }); onlineEl.textContent = r.online ?? 0; } catch { /* */ } };
    hb();
    addTimer(setInterval(() => { if (document.visibilityState === 'visible') { loadMsgs().catch(() => {}); loadQs().catch(() => {}); } }, 4000));
    addTimer(setInterval(() => { if (document.visibilityState === 'visible') hb(); }, 15000));
  };

  // ---------- AI 助手：OCR 与用量 ----------
  v12.openOcr = function openOcr() {
    if (state.modal) closeModal();
    const mask = document.createElement('div'); mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal v12-ocr-modal" role="dialog" aria-modal="true" aria-label="图片转文字"><div class="modal-head"><h3>图片转文字（OCR）</h3><button type="button" class="link-btn" data-close>关闭</button></div><div class="modal-body">
      <p class="small muted">上传题目截图、板书或资料照片，在本机服务器离线识别（中文简体 / 英文），单张 ≤8MB。</p>
      <input type="file" id="v12-ocr-file" accept="image/png,image/jpeg,image/webp" />
      <div class="small muted" id="v12-ocr-status"></div>
      <textarea class="input" id="v12-ocr-text" rows="8" placeholder="识别结果会显示在这里，可直接编辑"></textarea>
      <div class="v12-row-actions"><button type="button" class="btn small" id="v12-ocr-copy">复制文本</button><button type="button" class="btn small primary" id="v12-ocr-fill">填入 AI 输入框</button></div></div></div>`;
    document.body.appendChild(mask); state.modal = mask;
    $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal)); mask.addEventListener('click', (ev) => { if (ev.target === mask) closeModal(); });
    $('#v12-ocr-file', mask).addEventListener('change', async (ev) => {
      const f = ev.target.files[0]; if (!f) return; const fd = new FormData(); fd.append('image', f); const st = $('#v12-ocr-status', mask); st.textContent = '识别中，请稍候（首次加载语言包可能需要数秒）…';
      try { const r = await api('/api/assistant/ocr', { method: 'POST', body: fd }); $('#v12-ocr-text', mask).value = r.text || ''; st.textContent = `识别完成，置信度 ${Math.round(Number(r.confidence || 0))}%`; } catch (e) { st.textContent = e.message || '识别失败'; }
    });
    $('#v12-ocr-copy', mask).addEventListener('click', async () => { const t = $('#v12-ocr-text', mask).value; try { await navigator.clipboard.writeText(t); toast('已复制', 'ok'); } catch { toast('复制失败，请手动选择复制', 'error'); } });
    $('#v12-ocr-fill', mask).addEventListener('click', () => { const t = $('#v12-ocr-text', mask).value.trim(); if (!t) { toast('没有可填入的文本', 'error'); return; } const inp = $('#ai-input', appEl); if (inp) { inp.value = inp.value ? `${inp.value}\n${t}` : t; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.focus(); closeModal(); } else { closeModal(); toast('已复制，可切到 AI 助手粘贴', 'ok'); try { navigator.clipboard.writeText(t); } catch { /* */ } } });
  };
  v12.openUsage = async function openUsage() {
    if (state.modal) closeModal();
    const mask = document.createElement('div'); mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal v12-usage-modal" role="dialog" aria-modal="true" aria-label="AI 用量与成本"><div class="modal-head"><h3>AI 用量与成本估算</h3><button type="button" class="link-btn" data-close>关闭</button></div><div class="modal-body"><div class="empty">加载中…</div></div></div>`;
    document.body.appendChild(mask); state.modal = mask;
    $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal)); mask.addEventListener('click', (ev) => { if (ev.target === mask) closeModal(); });
    const body = $('.modal-body', mask);
    try {
      const r = await api('/api/assistant/usage'); const m = r.mine || {};
      body.innerHTML = `<div class="v12-stat-row"><div class="v12-stat"><span>调用次数</span><b>${m.calls || 0}</b></div><div class="v12-stat"><span>估算 tokens</span><b>${m.tokens || 0}</b></div><div class="v12-stat"><span>估算成本 (USD)</span><b>$${Number(m.costUsd || 0).toFixed(4)}</b></div><div class="v12-stat"><span>平均延迟</span><b>${m.avgLatencyMs || 0} ms</b></div></div>
        <p class="small muted">${h(r.costNote || '按字符数估算，仅供参考')}${r.platform ? ` · 平台总计：${r.platform.map((x) => `${roleLabel(x.role)} ${x.calls} 次 / ${x.tokens} tokens / $${Number(x.costUsd || 0).toFixed(4)}`).join('；')}` : ''}</p>
        <div class="v12-table-wrap"><table class="v12-table"><thead><tr><th>时间</th><th>模型</th><th>估算 tokens</th><th>估算成本</th><th>延迟</th></tr></thead><tbody>${(r.recent || []).map((x) => `<tr><td class="small">${h(fmtTime(x.createdAt))}</td><td>${h(x.model || '')}</td><td>${x.tokens}</td><td>$${Number(x.costUsd || 0).toFixed(5)}</td><td>${x.latencyMs} ms</td></tr>`).join('') || '<tr><td colspan="5"><div class="empty">暂无调用记录</div></td></tr>'}</tbody></table></div>`;
    } catch (e) { body.innerHTML = emptyBox(e.message || '加载失败'); }
  };
  v12.afterAssistant = function afterAssistant() {
    bindGlobal();
    const form = $('#ai-composer'); const btns = form && form.querySelector('.ai-composer-btns');
    if (!btns || btns.dataset.v12Voice) return;
    btns.dataset.v12Voice = '1';
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SR) {
      const mic = document.createElement('button'); mic.type = 'button'; mic.className = 'btn'; mic.id = 'v12-voice-btn'; mic.textContent = '🎙 语音输入'; mic.title = '浏览器语音识别（需麦克风权限）';
      btns.insertBefore(mic, btns.firstChild); let rec = null;
      mic.addEventListener('click', () => {
        if (rec) { try { rec.stop(); } catch { /* */ } rec = null; mic.textContent = '🎙 语音输入'; return; }
        try {
          rec = new SR(); rec.lang = 'zh-CN'; rec.interimResults = false; rec.maxAlternatives = 1;
          rec.onresult = (ev) => { const txt = Array.from(ev.results).map((r) => r[0].transcript).join(''); const inp = $('#ai-input'); if (inp) { inp.value = (inp.value ? inp.value + ' ' : '') + txt; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.focus(); } };
          rec.onerror = (ev) => { toast('语音识别不可用：' + (ev.error || '未知错误'), 'error'); rec = null; mic.textContent = '🎙 语音输入'; };
          rec.onend = () => { rec = null; mic.textContent = '🎙 语音输入'; };
          rec.start(); mic.textContent = '■ 停止录音';
        } catch (e) { toast('当前浏览器不支持语音输入：' + (e.message || ''), 'error'); rec = null; }
      });
    }
    if (window.speechSynthesis) {
      const rd = document.createElement('button'); rd.type = 'button'; rd.className = 'btn'; rd.id = 'v12-read-btn'; rd.textContent = '🔊 朗读回答'; rd.title = '朗读最后一条 AI 回复';
      btns.insertBefore(rd, btns.firstChild);
      rd.addEventListener('click', () => {
        if (speechSynthesis.speaking) { speechSynthesis.cancel(); rd.textContent = '🔊 朗读回答'; return; }
        const bubbles = $$('.ai-msg.assistant .ai-bubble', $('#ai-thread') || appEl); const last = bubbles[bubbles.length - 1];
        if (!last) { toast('还没有可朗读的回答', 'warn'); return; }
        const u = new SpeechSynthesisUtterance(last.innerText.slice(0, 3000)); u.lang = 'zh-CN'; u.onend = () => { rd.textContent = '🔊 朗读回答'; };
        speechSynthesis.speak(u); rd.textContent = '■ 停止朗读';
      });
    }
  };

  // ---------- 路由分派 ----------
  v12.route = function routeV12() {
    const hash = origHash();
    const rm = /^#\/reset-password(?:\?(.*))?$/.exec(hash);
    if (rm) { renderResetPassword(qs(rm[1] || '')); return true; }
    const cm = /^#\/certificate\/([A-Za-z0-9]+)$/.exec(hash);
    if (cm) { renderCertificate(cm[1]); return true; }
    if (!state.me) return false;
    if (/^#\/messages(?:\?.*)?$/.test(hash)) { const p = qs((hash.split('?')[1] || '')); renderMessages(p).catch((e) => { appEl.innerHTML = `${topbar()}<main class="page"><div class="card"><div class="empty">${h(e.message || '加载失败')}</div></div></main>`; bindTopbar(); }); return true; }
    if (hash === '#/my-certs' && state.me.role === 'student') { renderMyCerts().catch(() => {}); return true; }
    if (hash === '#/obe' && state.me.role === 'student') { renderObe().catch(() => {}); return true; }
    if (hash === '#/teacher/studio' || /^#\/teacher\/studio\?.*$/.test(hash)) { if (state.me.role !== 'teacher') { location.hash = '#/student'; return true; } renderStudio(qs((hash.split('?')[1] || ''))).catch((e) => { appEl.innerHTML = `${topbar()}<main class="page"><div class="card"><div class="empty">${h(e.message || '加载失败')}</div></div></main>`; bindTopbar(); }); return true; }
    if (/^#\/admin(?:\?.*)?$/.test(hash)) { renderAdmin(qs((hash.split('?')[1] || ''))).catch(() => {}); return true; }
    const sm = /^#\/self-course\/(\d+)(?:\?.*)?$/.exec(hash);
    if (sm) { renderSelfCourse(Number(sm[1])).catch((e) => { appEl.innerHTML = `${topbar()}<main class="page">${backLink(state.me ? (state.me.role === 'teacher' ? '#/teacher' : '#/student') : '#/')}<div class="card"><div class="empty">${h(e.message || '加载失败')}</div></div></main>`; bindTopbar(); }); return true; }
    return false;
  };

  // 顶栏额外按钮的全局委托（OCR / 用量 / 设置）
  document.addEventListener('click', (ev) => {
    const t = ev.target.closest && ev.target.closest('#v12-ocr-btn, [data-v12-ocr]');
    if (t) { ev.preventDefault(); v12.openOcr(); return; }
    const u = ev.target.closest && ev.target.closest('#v12-usage-btn, [data-v12-usage]');
    if (u) { ev.preventDefault(); v12.openUsage(); }
  });


  // ---------- 登录页：注册 / 找回密码 ----------
  v12.bindLogin = function bindLogin() {
    const regBtn = $('#v12-open-register', appEl); const forgotBtn = $('#v12-open-forgot', appEl);
    if (!regBtn && !forgotBtn) return;
    const openModal = (html) => { if (state.modal) closeModal(); const m = document.createElement('div'); m.className = 'modal-mask'; m.innerHTML = html; document.body.appendChild(m); state.modal = m; $$('[data-close]', m).forEach((b) => b.addEventListener('click', closeModal)); m.addEventListener('click', (ev) => { if (ev.target === m) closeModal(); }); return m; };
    if (regBtn) regBtn.addEventListener('click', () => {
      const m = openModal(`<div class="modal v12-auth-modal" role="dialog" aria-modal="true" aria-label="注册账号"><div class="modal-head"><h3>注册学习不通</h3><button type="button" class="link-btn" data-close>关闭</button></div><div class="modal-body"><form id="v12-reg-form">
        <div class="field"><label>账号类型</label><div class="v12-radio-row"><label><input type="radio" name="role" value="student" checked /> 学员（开放注册）</label><label><input type="radio" name="role" value="teacher" /> 教师（需邀请码）</label></div></div>
        <div class="field"><label for="v12-reg-name">姓名</label><input class="input" id="v12-reg-name" maxlength="24" required /></div>
        <div class="field"><label for="v12-reg-email">邮箱（≤32 字符）</label><input class="input" id="v12-reg-email" type="email" maxlength="32" autocomplete="username" required /></div>
        <div class="field" id="v12-reg-invite" hidden><label for="v12-reg-invite-code">教师邀请码</label><input class="input" id="v12-reg-invite-code" maxlength="24" placeholder="由管理员生成" /></div>
        <div class="field"><label for="v12-reg-pw">密码（至少 8 位，含字母与数字）</label><input class="input" id="v12-reg-pw" type="password" autocomplete="new-password" required /></div>
        <label class="check-inline"><input type="checkbox" id="v12-reg-agree" required /> <span>我已阅读并同意《用户协议》与《隐私说明》：仅收集完成教学所必需的邮箱、姓名与学习记录，不用于无关用途。</span></label>
        <div class="login-error" id="v12-reg-err"></div><button class="btn primary" type="submit" style="width:100%;margin-top:10px">注册并进入学习台</button></form></div></div>`);
      const form = $('#v12-reg-form', m); const inviteWrap = $('#v12-reg-invite', m);
      $$('input[name=role]', form).forEach((r) => r.addEventListener('change', () => { inviteWrap.hidden = form.querySelector('input[name=role]:checked').value !== 'teacher'; }));
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault(); const err = $('#v12-reg-err', form); err.textContent = ''; const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
        try {
          const role = form.querySelector('input[name=role]:checked').value;
          const d = await api('/api/auth/register', { method: 'POST', body: { role, name: $('#v12-reg-name', form).value.trim(), email: $('#v12-reg-email', form).value.trim(), password: $('#v12-reg-pw', form).value, inviteCode: $('#v12-reg-invite-code', form).value.trim(), agree: $('#v12-reg-agree', form).checked } });
          state.me = d.user; state.links = d.links; closeModal(); toast('注册成功，已自动登录', 'ok'); location.hash = d.user.role === 'teacher' ? '#/teacher' : '#/student'; route();
        } catch (e) { err.textContent = e.message; btn.disabled = false; }
      });
    });
    if (forgotBtn) forgotBtn.addEventListener('click', () => {
      const m = openModal(`<div class="modal v12-auth-modal" role="dialog" aria-modal="true" aria-label="找回密码"><div class="modal-head"><h3>找回密码</h3><button type="button" class="link-btn" data-close>关闭</button></div><div class="modal-body"><p class="small muted">输入注册邮箱，我们会发送 15 分钟内有效的重置链接（需要站点已配置 SMTP；未配置时会明确提示）。</p><form id="v12-forgot-form">
        <div class="field"><label>账号类型</label><div class="v12-radio-row"><label><input type="radio" name="role" value="student" checked /> 学员</label><label><input type="radio" name="role" value="teacher" /> 教师</label></div></div>
        <div class="field"><label for="v12-forgot-email">邮箱</label><input class="input" id="v12-forgot-email" type="email" required /></div>
        <div class="login-error" id="v12-forgot-msg"></div><button class="btn primary" type="submit" style="width:100%">发送重置链接</button></form></div></div>`);
      $('#v12-forgot-form', m).addEventListener('submit', async (ev) => {
        ev.preventDefault(); const msg = $('#v12-forgot-msg', m); msg.textContent = ''; msg.style.color = ''; const btn = ev.target.querySelector('button[type=submit]'); btn.disabled = true;
        try {
          const role = ev.target.querySelector('input[name=role]:checked').value;
          const r = await api('/api/auth/forgot-password', { method: 'POST', body: { role, email: $('#v12-forgot-email', m).value.trim() } });
          msg.style.color = 'var(--ok, #15803d)'; msg.innerHTML = `${h(r.message || '如果该邮箱存在，重置链接已发送。')}${r.devResetUrl ? `<br/><a href="${h(r.devResetUrl)}">开发模式：直接打开重置链接</a>` : ''}`;
          btn.disabled = false;
        } catch (e) { msg.textContent = e.message; btn.disabled = false; }
      });
    });
  };

  return v12;
}
