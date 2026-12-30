/* 学习不通 · AI 学习工作台 前端（无构建，原生 ES Module + 本地 vendor 库） */
import escapeHtml from './vendor/escape-html.esm.js';
import { createParser as createSseParser } from './vendor/eventsource-parser/index.js';
import { BUILTIN_COURSES } from './builtin-courses.js';
import { DL_LABS, DL_LAB_GROUPS, DL_TOTAL_LABS, labsForLesson, mountDeepLearningViz, disposeDeepViz } from './dl-viz.js';
import { ML_LAB_GROUPS, labsForMlCourse, countMlLabs, mountMlViz, disposeMlViz } from './ml-labs.js';
import { GLOSSARY, searchGlossary } from './glossary.js';
import { mountDeepLearningToolbox, disposeDeepToolbox } from './dl-toolbox.js';
import { mountStudentAnalysisCharts, mountTeacherAnalysisCharts, disposeAnalysisCharts } from './charts.js';
import { mountTutorConstellation, disposeTutor3d } from './tutor-3d.js';
import { mountNotebookLab } from './notebook-lab.js';
import { mountClassroomExtras, disposeClassroomExtras } from './classroom-extras.js';
import { initV12 } from './v12.js';
(() => {
  'use strict';
  if (window.dayjs && window.dayjs_plugin_utc) window.dayjs.extend(window.dayjs_plugin_utc);
  const SH_UTC_OFFSET_MIN = 480;

  const appEl = document.getElementById('app');
  const toastEl = document.getElementById('toast');
  // 扫码签到：/?signin=CODE 进入时记下签到码，登录后自动签到
  const bootParams = new URLSearchParams(location.search);
  const scannedSignin = (bootParams.get('signin') || '').trim().toUpperCase() || null;
  const scannedQrToken = (bootParams.get('qrToken') || '').trim() || '';
  let v12 = null;
  if (bootParams.has('signin')) {
    bootParams.delete('signin');
    const qs = bootParams.toString();
    history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : '') + location.hash);
  }
  const state = { me: null, links: null, timer: null, rushTimer: null, chatTimer: null, pickResult: null, modal: null, gestureDraft: [], pendingSignin: scannedSignin ? { code: scannedSignin, qrToken: scannedQrToken } : null, learnHydratedFor: '', analysisClassId: null, codeEditors: [] };
  const PUBLIC_LINK_BASE_FOR_UI = `${location.origin}/#/live/`;
  const TYPE_LABEL = Object.freeze({ single: '单选题', multiple: '多选题', judge: '判断题', fill: '填空题', calc: '计算题', code: '编程题', subjective: '简答题' });
  const LETTERS = Object.freeze(['A', 'B', 'C', 'D', 'E', 'F']);
  const DIFFICULTY_LABEL = Object.freeze({ easy: '简单', medium: '中等', hard: '困难' });
  const CODE_LANGS = Object.freeze({ python: 'Python 3', javascript: 'JavaScript (Node)', c: 'C (GCC)', cpp: 'C++ (G++)' });
  const CODE_TEST_MAX = 6;
  const CODE_TIME_DEFAULT = 2000;
  const CODE_MEM_DEFAULT = 256;
  const codeLangLabel = (id) => CODE_LANGS[id] || CODE_LANGS.python;

  // ------------------------------------------------------------------ 工具
  const esc = (s) => escapeHtml(s == null ? '' : s);
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const pad = (n) => String(n).padStart(2, '0');
  const OBS_THEME_KEY = 'studyflow_obs_theme_v1';
  const getObsThemePref = () => { try { return localStorage.getItem(OBS_THEME_KEY) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; } };
  const obsThemeToggleLabel = () => (getObsThemePref() === 'dark' ? '☀ 日间' : '☾ 夜间');
  const setObsTheme = (on) => {
    const dark = !!on && getObsThemePref() === 'dark';
    document.body.classList.toggle('theme-observatory', !!on);
    document.body.classList.toggle('theme-observatory-light', !!(on && !dark));
    document.body.classList.toggle('theme-observatory-dark', !!(on && dark));
  };
  const toggleObsTheme = () => {
    const y = window.scrollY;
    try { localStorage.setItem(OBS_THEME_KEY, getObsThemePref() === 'dark' ? 'light' : 'dark'); } catch { /* ignore */ }
    route();
    if (y > 40) {
      const start = performance.now();
      const tick = () => {
        if (window.scrollY > 1) return;
        if (document.documentElement.scrollHeight >= y + window.innerHeight || performance.now() - start > 1800) { window.scrollTo(0, y); return; }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
  };
  // 数据库时间统一按北京时间（+08:00）解析与展示，交给 dayjs；兼容带时区字符串与 Date 兜底
  const parseDate = (s) => {
    if (!s) return null;
    const str = String(s).trim();
    if (!str) return null;
    const hasZone = /(?:[zZ]|[+-]\d\d:?\d\d)$/.test(str);
    let iso = str.includes('T') ? str : str.replace(' ', 'T');
    if (!hasZone && /^\d{4}-\d{2}-\d{2}$/.test(iso)) iso += 'T00:00:00';
    const input = hasZone ? iso : `${iso}+08:00`;
    if (window.dayjs) {
      const d = window.dayjs(input);
      return d.isValid() ? d : null;
    }
    const d = new Date(input);
    return Number.isFinite(d.getTime()) ? d : null;
  };
  const fmtClock = (s) => {
    const d = parseDate(s);
    if (!d) return '';
    return typeof d.format === 'function' ? d.utcOffset(SH_UTC_OFFSET_MIN).format('HH:mm') : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const fmtDateTime = (s) => {
    const d = parseDate(s);
    if (!d) return '';
    return typeof d.format === 'function' ? d.utcOffset(SH_UTC_OFFSET_MIN).format('M月D日 HH:mm') : `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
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
  const todayText = () => {
    const d = window.dayjs ? window.dayjs() : new Date();
    const w = ['日', '一', '二', '三', '四', '五', '六'];
    const dayIdx = typeof d.day === 'function' ? d.day() : d.getDay();
    const dateText = typeof d.format === 'function' ? d.format('M 月 D 日') : `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
    return `${dateText} · 星期${w[dayIdx]}`;
  };
  const initial = (name) => (name || '?').trim().slice(0, 1).toUpperCase();
  // 封面图加载失败时交给捕获阶段监听统一兜底（不再使用内联 onerror，兼容严格 CSP）
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (!img || !img.matches || !img.matches('img.course-cover-img')) return;
    const box = img.closest('.course-cover');
    if (box) box.classList.add('no-cover');
    img.remove();
  }, true);

  // ------------------------------------------------------------------ v0.0.12 工作区：分栏切换与卡片归位
  // 把模板里带 data-panel-card 的卡片按 order 归入对应面板，随后移除原网格容器；
  // 班级页每次重渲染都会记住上次停留的分栏（sessionStorage），操作后不会被弹回第一栏。
  function mountPanelCards() {
    const panels = {};
    $$('.class-panel, .student-panel').forEach((el) => { panels[el.dataset.panel] = el; });
    const cards = $$('[data-panel-card]').sort((a, b) => Number(a.dataset.panelOrder || 99) - Number(b.dataset.panelOrder || 99));
    cards.forEach((el) => {
      const panel = panels[el.dataset.panelCard];
      if (panel) panel.appendChild(el);
    });
    const source = $('#workspace-source');
    if (source) source.remove();
  }

  // v0.17.0 二级分区导航：班级页的每个一级分栏再拆成可深链的小分区，只展示当前分区。
  function mountPanelSections(defs) {
    Object.entries(defs || {}).forEach(([panelName, def]) => {
      const panel = $(`.class-panel[data-panel="${panelName}"], .student-panel[data-panel="${panelName}"]`);
      if (!panel) return;
      const nav = document.createElement('div');
      nav.className = 'workspace-subnav';
      nav.setAttribute('role', 'tablist');
      nav.setAttribute('aria-label', def.ariaLabel || '分区导航');
      nav.innerHTML = (def.sections || []).map((s) => `<button type="button" class="sub-tab" role="tab" data-sub-tab="${esc(s.key)}" aria-selected="false">
        <span>${esc(s.label)}</span>${s.count != null ? `<em>${esc(String(s.count))}</em>` : ''}${s.dot ? '<i class="sub-dot" aria-hidden="true"></i>' : ''}
      </button>`).join('');
      panel.prepend(nav);
    });
  }

  function stripHashParam(name) {
    try {
      const raw = location.hash.replace(/^#/, '');
      const [path, query = ''] = raw.split('?');
      const q = new URLSearchParams(query);
      if (!q.has(name)) return;
      q.delete(name);
      const qs = q.toString();
      history.replaceState(null, '', `${location.pathname}${location.search}#${path}${qs ? `?${qs}` : ''}`);
    } catch { /* ignore */ }
  }

  function setupWorkspaceTabs(storageKey, defaultTab, options = {}) {
    const tabs = $$('.workspace-tab');
    const panels = $$('.class-panel, .student-panel');
    if (!tabs.length || !panels.length) return null;
    const valid = new Set(panels.map((el) => el.dataset.panel));
    const sectionDefs = options.sections || {};
    const secStoreKey = `${storageKey}-sections`;
    let savedSections = {};
    try { savedSections = JSON.parse(sessionStorage.getItem(secStoreKey) || '{}') || {}; } catch { savedSections = {}; }
    let saved = defaultTab;
    try { saved = sessionStorage.getItem(storageKey) || defaultTab; } catch { /* ignore */ }
    if (options.requestedTab && valid.has(options.requestedTab)) saved = options.requestedTab;
    if (!valid.has(saved)) saved = defaultTab;
    let activeTab = saved;
    const activeSec = {};
    const normalizeSection = (tab, preferred) => {
      const def = sectionDefs[tab];
      if (!def || !def.sections || !def.sections.length) return '';
      const keys = new Set(def.sections.map((s) => s.key));
      const candidates = [preferred, activeSec[tab], savedSections[tab], def.default];
      for (const c of candidates) if (c && keys.has(c)) return c;
      return def.sections[0].key;
    };
    const syncHash = () => {
      if (!options.syncHash || !options.baseHash) return;
      try {
        const sec = sectionDefs[activeTab] ? activeSec[activeTab] : '';
        const base = String(options.baseHash || '').replace(/^#/, '');
        let next = `${base}?tab=${encodeURIComponent(activeTab)}`;
        if (sec) next += `&sec=${encodeURIComponent(sec)}`;
        if (location.hash !== `#${next}`) history.replaceState(null, '', `${location.pathname}${location.search}#${next}`);
      } catch { /* ignore */ }
    };
    const activateSection = (tab, sec, opts = {}) => {
      const def = sectionDefs[tab];
      if (!def || !valid.has(tab)) return;
      const panel = panels.find((p) => p.dataset.panel === tab);
      if (!panel) return;
      const nextSec = normalizeSection(tab, sec);
      if (!nextSec) return;
      activeSec[tab] = nextSec;
      savedSections[tab] = nextSec;
      try { sessionStorage.setItem(secStoreKey, JSON.stringify(savedSections)); } catch { /* ignore */ }
      const subnav = $('.workspace-subnav', panel);
      if (subnav) {
        const activeBtn = $(`.sub-tab[data-sub-tab="${nextSec}"]`, subnav);
        $$('.sub-tab', subnav).forEach((b) => {
          const on = b.dataset.subTab === nextSec;
          b.classList.toggle('active', on);
          b.setAttribute('aria-selected', on ? 'true' : 'false');
          b.tabIndex = on ? 0 : -1;
        });
        if (activeBtn && opts.scrollSection) {
          const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          window.scrollTo({ top: Math.max(0, subnav.getBoundingClientRect().top + window.scrollY - 84), behavior: reduce ? 'auto' : 'smooth' });
          subnav.scrollTo({ left: Math.max(0, activeBtn.offsetLeft - subnav.clientWidth / 2 + activeBtn.offsetWidth / 2), behavior: reduce ? 'auto' : 'smooth' });
        }
      }
      $$('[data-panel-section]', panel).forEach((card) => {
        const on = card.dataset.panelSection === nextSec;
        card.classList.toggle('sub-hidden', !on);
        card.setAttribute('aria-hidden', on ? 'false' : 'true');
      });
      if (activeTab === tab) syncHash();
    };
    const activate = (name, scroll, opts = {}) => {
      if (!valid.has(name)) name = defaultTab;
      activeTab = name;
      tabs.forEach((tab) => {
        const on = tab.dataset.workspaceTab === name;
        tab.classList.toggle('active', on);
        tab.setAttribute('aria-selected', on ? 'true' : 'false');
        tab.tabIndex = on ? 0 : -1;
      });
      panels.forEach((panel) => panel.classList.toggle('hidden', panel.dataset.panel !== name));
      try { sessionStorage.setItem(storageKey, name); } catch { /* ignore */ }
      if (sectionDefs[name]) activateSection(name, opts.section, { scrollSection: scroll });
      syncHash();
      if (scroll && !sectionDefs[name]) {
        const bar = $('.workspace-tabs');
        if (bar) {
          const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          window.scrollTo({ top: Math.max(0, bar.getBoundingClientRect().top + window.scrollY - 86), behavior: reduce ? 'auto' : 'smooth' });
        }
      }
    };
    tabs.forEach((tab) => {
      tab.addEventListener('click', () => activate(tab.dataset.workspaceTab, true));
      tab.addEventListener('keydown', (ev) => {
        if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
        ev.preventDefault();
        const i = tabs.indexOf(tab);
        const next = tabs[(i + (ev.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
        next.focus();
        activate(next.dataset.workspaceTab, false);
      });
    });
    Object.keys(sectionDefs).forEach((panelName) => {
      const panel = panels.find((p) => p.dataset.panel === panelName);
      if (!panel) return;
      const subnav = $('.workspace-subnav', panel);
      if (!subnav) return;
      const subTabs = $$('.sub-tab', subnav);
      subTabs.forEach((b) => {
        b.addEventListener('click', () => activateSection(panelName, b.dataset.subTab, { scrollSection: true }));
        b.addEventListener('keydown', (ev) => {
          if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
          ev.preventDefault();
          const i = subTabs.indexOf(b);
          const next = subTabs[(i + (ev.key === 'ArrowRight' ? 1 : subTabs.length - 1)) % subTabs.length];
          next.focus();
          activateSection(panelName, next.dataset.subTab, { scrollSection: false });
        });
      });
    });
    activate(saved, false, { section: options.requestedTab === saved ? options.requestedSection : '' });
    return {
      activate,
      activateSection,
      getState: () => ({ activeTab, activeSec: { ...activeSec } }),
    };
  }

  // ------------------------------------------------------------------ v0.0.11 作业附件工具
  const HW_ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.csv,.zip,.rar,.7z,.png,.jpg,.jpeg,.webp,.gif';
  const HW_MAX_FILES = 3;
  const HW_MAX_FILE = 10 * 1024 * 1024;
  const HW_MAX_TOTAL = 20 * 1024 * 1024;
  const HW_EXTS = new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.md', '.csv', '.zip', '.rar', '.7z', '.png', '.jpg', '.jpeg', '.webp', '.gif']);
  const fmtBytes = (n) => {
    n = Number(n || 0);
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
    return `${(n / 1024 / 1024).toFixed(1)} MB`;
  };
  const fileExt = (name) => {
    const s = String(name || '');
    const i = s.lastIndexOf('.');
    return i >= 0 ? s.slice(i).toLowerCase() : '';
  };
  const fileTag = (name) => {
    const e = fileExt(name);
    if (e === '.pdf') return 'PDF';
    if (['.doc', '.docx'].includes(e)) return 'DOC';
    if (['.xls', '.xlsx', '.csv'].includes(e)) return 'XLS';
    if (['.ppt', '.pptx'].includes(e)) return 'PPT';
    if (['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(e)) return 'IMG';
    if (['.zip', '.rar', '.7z'].includes(e)) return 'ZIP';
    if (['.txt', '.md'].includes(e)) return 'TXT';
    return 'FILE';
  };
  function fileChipsHtml(files, emptyText = '') {
    if (!files || !files.length) return emptyText ? `<div class="small muted">${esc(emptyText)}</div>` : '';
    return `<div class="file-chips">${files.map((f) => `
      <span class="file-chip-row">
        <a class="file-chip" href="/api/files/${Number(f.id)}" target="_blank" rel="noopener" download="${esc(f.name)}" title="下载 ${esc(f.name)}">
          <span class="file-ic">${esc(fileTag(f.name))}</span>
          <span class="file-name">${esc(f.name)}</span>
          <span class="file-size">${fmtBytes(f.size)}</span>
          <span class="file-dl">下载</span>
        </a>
        ${f.previewUrl ? `<a class="file-preview-btn" href="${esc(f.previewUrl)}" target="_blank" rel="noopener" title="在线预览 ${esc(f.name)}">预览</a>` : ''}
      </span>`).join('')}</div>`;
  }
  function validateHomeworkFiles(files) {
    if (files.length > HW_MAX_FILES) return `最多上传 ${HW_MAX_FILES} 个附件`;
    let total = 0;
    for (const f of files) {
      if (!HW_EXTS.has(fileExt(f.name))) return `不支持的文件类型：${f.name}（支持 PDF / Office / 文本 / 压缩包 / 图片）`;
      if (!f.size) return `第 ${files.indexOf(f) + 1} 个附件是空文件`;
      if (f.size > HW_MAX_FILE) return '单个附件不能超过 10MB';
      total += f.size;
      if (total > HW_MAX_TOTAL) return '附件总大小不能超过 20MB';
    }
    return '';
  }
  function wireHomeworkFiles(input, listEl) {
    const paint = () => {
      const files = Array.from(input.files || []);
      listEl.innerHTML = files.length
        ? files.map((f) => `<span class="file-pick"><span class="file-ic">${esc(fileTag(f.name))}</span><span class="file-pick-name">${esc(f.name)}</span><span class="muted">${fmtBytes(f.size)}</span></span>`).join('')
        : '<span class="small muted">未选择附件</span>';
    };
    input.addEventListener('change', paint);
    paint();
    return () => Array.from(input.files || []);
  }
  function hwFormData(fields, files) {
    const fd = new FormData();
    Object.entries(fields).forEach(([k, v]) => fd.append(k, v == null ? '' : String(v)));
    files.forEach((f) => fd.append('files', f, f.name));
    return fd;
  }

  // ------------------------------------------------------------------ v0.0.9 签到方式与随机分组工具
  const SIGNIN_MODE_TEXT = { code: '签到码', gesture: '手势', location: '定位' };
  const signinModeText = (m) => SIGNIN_MODE_TEXT[m] || '签到码';
  const recordLabel = (r) => `${r.name}${r.method === 'location' && r.distanceM != null ? `（${r.distanceM}m）` : r.method === 'gesture' ? '（手势）' : ''}`;
  const attendNamesHtml = (records) => (records.length ? records.map((r) => esc(recordLabel(r))).join('、') : '还没有人签到');

  // 3×3 九宫格手势图：points 为 0–8 的点序；interactive 时点位为可点击按钮
  function gesturePadHtml(points = [], { interactive = false, large = false, showOrder = true } = {}) {
    const xy = [[16.7, 16.7], [50, 16.7], [83.3, 16.7], [16.7, 50], [50, 50], [83.3, 50], [16.7, 83.3], [50, 83.3], [83.3, 83.3]];
    const poly = points.map((i) => xy[i] ? xy[i].join(',') : '').filter(Boolean).join(' ');
    const cells = xy.map(([x, y], i) => {
      const pos = points.indexOf(i);
      const cls = pos >= 0 ? 'on' : '';
      const label = pos >= 0 && showOrder ? pos + 1 : '';
      if (interactive) {
        return `<button type="button" class="gesture-cell ${cls}" style="left:${x}%;top:${y}%" data-gesture-dot="${i}" aria-label="手势点 ${i + 1}"><span class="gesture-dot">${label}</span></button>`;
      }
      return `<span class="gesture-cell ${cls}" style="left:${x}%;top:${y}%"><span class="gesture-dot">${label}</span></span>`;
    }).join('');
    return `<div class="gesture-pad ${large ? 'large' : ''}">${poly ? `<svg class="gesture-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${poly}" /></svg>` : ''}${cells}</div>`;
  }

  function getBrowserPosition() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error('当前浏览器不支持定位，请改用支持定位的手机浏览器'));
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: Number(pos.coords.latitude.toFixed(7)), lng: Number(pos.coords.longitude.toFixed(7)) }),
        (err) => reject(new Error(err && err.code === 1 ? '定位权限被拒绝，请在浏览器设置中允许定位' : '无法获取当前位置，请到开阔处或稍后重试')),
        { enableHighAccuracy: true, timeout: 9000, maximumAge: 0 },
      );
    });
  }

  function bindLocationSignin(button, signinId, onDone) {
    button.addEventListener('click', async () => {
      const old = button.textContent;
      button.disabled = true;
      button.textContent = '定位中…';
      try {
        const p = await getBrowserPosition();
        const r = await api(`/api/student/signins/${signinId}/checkin`, { method: 'POST', body: p });
        toast(r.already ? '你已签到过，无需重复签到' : `定位签到成功：${r.title}${r.distanceM != null ? `（距签到点 ${r.distanceM} 米）` : ''}`, 'ok');
        onDone();
      } catch (e) {
        toast(e.message, 'error');
        const banner = button.closest('.signin-banner');
        if (banner && e.data && e.data.anomaly === 'out_of_range') {
          let tip = banner.querySelector('.signin-anomaly-tip');
          if (!tip) { tip = document.createElement('div'); tip.className = 'signin-anomaly-tip'; banner.appendChild(tip); }
          tip.innerHTML = `<b>定位异常提示</b><span>距签到点 ${Number(e.data.distanceM)} 米，允许 ${Number(e.data.radiusM)} 米（超出 ${Number(e.data.overRatio || 1).toFixed(1)} 倍）。请确认已到教室并开启高精度定位；系统仅记录距离，不声称绝对防止代签。</span>`;
        }
        button.disabled = false;
        button.textContent = old;
      }
    });
  }

  function bindGestureSignin(box, signinId, submitBtn, onDone) {
    let pts = [];
    let challenge = null;
    let challengeExp = 0;
    let windowSec = 25;
    const hint = $(`#gesture-hint-${signinId}`);
    if (state.gestureChallengeTimer) { clearInterval(state.gestureChallengeTimer); state.gestureChallengeTimer = null; }
    const remain = () => Math.max(0, Math.ceil((challengeExp - Date.now()) / 1000));
    const paint = () => {
      box.innerHTML = gesturePadHtml(pts, { interactive: true });
      if (hint) {
        const base = pts.length ? `已连接 ${pts.length} 个点（至少 4 个）` : '请依次点击 3×3 点位，至少 4 个点';
        hint.textContent = challenge ? `${base} · 请在 ${remain()} 秒内完成` : `${base} · 正在领取短时验证…`;
      }
      submitBtn.disabled = pts.length < 4 || remain() <= 0;
    };
    const refreshChallenge = async () => {
      const r = await api(`/api/student/signins/${signinId}/gesture-challenge`, { method: 'POST' });
      if (r && r.already) { toast('你已签到过，无需重复签到', 'ok'); onDone(); return false; }
      challenge = r && r.token ? r : null;
      windowSec = Number(r && r.windowSec) || 25;
      challengeExp = Date.now() + windowSec * 1000;
      paint();
      return !!challenge;
    };
    paint();
    refreshChallenge().catch((e) => { if (hint) hint.textContent = `验证领取失败：${e.message}`; });
    if (state.gestureChallengeTimer) clearInterval(state.gestureChallengeTimer);
    state.gestureChallengeTimer = setInterval(() => {
      if (!document.body.contains(box)) { clearInterval(state.gestureChallengeTimer); state.gestureChallengeTimer = null; return; }
      if (challenge && remain() <= 0) { submitBtn.disabled = true; if (hint) hint.textContent = '短时验证已过期，点任意位置或提交即可刷新验证'; }
      else paint();
    }, 1000);
    box.addEventListener('click', async (ev) => {
      const cell = ev.target.closest('[data-gesture-dot]');
      if (!cell) return;
      if (!challenge || remain() <= 0) {
        pts = [];
        const ok = await refreshChallenge().catch(() => false);
        if (!ok) return;
        toast(`已刷新手势验证，请在 ${windowSec} 秒内按顺序连接点位`, '');
        return;
      }
      const idx = Number(cell.dataset.gestureDot);
      if (pts.includes(idx)) return;
      pts.push(idx);
      paint();
    });
    submitBtn.addEventListener('click', async () => {
      if (pts.length < 4) { toast('至少连接 4 个点', 'error'); return; }
      if (!challenge || remain() <= 0) {
        pts = [];
        const ok = await refreshChallenge().catch(() => false);
        paint();
        if (ok) toast('手势验证已刷新，请重新连接点位', 'error');
        return;
      }
      submitBtn.disabled = true;
      try {
        const r = await api(`/api/student/signins/${signinId}/checkin`, { method: 'POST', body: { gesture: pts, challengeToken: challenge.token } });
        toast(r.already ? '你已签到过，无需重复签到' : `手势签到成功：${r.title}`, 'ok');
        if (state.gestureChallengeTimer) { clearInterval(state.gestureChallengeTimer); state.gestureChallengeTimer = null; }
        onDone();
      } catch (e) {
        toast(e.message, 'error');
        pts = [];
        await refreshChallenge().catch(() => {});
        paint();
      }
    });
  }

  let toastTimer = null;
  function toast(msg, kind = '') {
    toastEl.textContent = msg;
    toastEl.className = `toast ${kind}`;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2400);
  }

  async function api(path, { method = 'GET', body } = {}) {
    const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
    const res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch { /* ignore */ }
    if (res.status === 401 && path !== '/api/auth/login') {
      state.me = null;
      renderLogin();
      throw new Error('请先登录');
    }
    if (!res.ok) { const err = new Error((data && data.error) || `请求失败（${res.status}）`); err.data = data; err.status = res.status; throw err; }
    return data;
  }

  async function apiUploadRetry(path, body, retries = 2) {
    let lastErr = null;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try { return await api(path, { method: 'POST', body }); } catch (e) {
        lastErr = e;
        const retryable = !e.status || e.status >= 500 || e.status === 429 || e.status === 408;
        if (!retryable || attempt >= retries) throw e;
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      }
    }
    throw lastErr;
  }

  function clearTimer() {
    try { if (v12) v12.dispose(); } catch { /* ignore */ }
    try { disposeClassroomExtras(); } catch { /* ignore */ }
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
    if (state.rushTimer) { clearInterval(state.rushTimer); state.rushTimer = null; }
    if (state.chatTimer) { clearInterval(state.chatTimer); state.chatTimer = null; }
    if (state.gestureChallengeTimer) { clearInterval(state.gestureChallengeTimer); state.gestureChallengeTimer = null; }
    if (state.examGuard) { try { state.examGuard(); } catch { /* ignore */ } state.examGuard = null; }
  }
  function disposeCodeEditors(onlyDetached = false) {
    const keep = [];
    (state.codeEditors || []).forEach((ctrl) => {
      if (onlyDetached && ctrl.source && ctrl.source.isConnected) { keep.push(ctrl); return; }
      try { ctrl.destroy(); } catch { /* ignore */ }
    });
    state.codeEditors = keep;
  }
  function enhanceCodeEditors(root = appEl) {
    if (!root || !window.StudyFlowCodeEditor) return;
    // 清理已被 DOM 移除的旧编辑器，避免切题型 / 关弹窗后残留
    state.codeEditors = (state.codeEditors || []).filter((ctrl) => {
      if (ctrl.source && ctrl.source.isConnected) return true;
      try { ctrl.destroy(); } catch { /* ignore */ }
      return false;
    });
    $$('textarea.exam-code-text, textarea[data-code-ref], textarea[data-code-editor]', root).forEach((ta) => {
      if (ta.dataset.cmMounted === '1') return;
      const scope = ta.closest('.code-editor') || ta.closest('.q-card') || root;
      const langSel = scope.querySelector('[data-code-lang]');
      const lang = ta.dataset.codeLang || (langSel && langSel.value) || 'python';
      const ctrl = window.StudyFlowCodeEditor.mount(ta, { language: lang });
      if (!ctrl) return;
      state.codeEditors.push(ctrl);
      if (langSel && langSel.dataset.cmBound !== '1') {
        langSel.dataset.cmBound = '1';
        langSel.addEventListener('change', () => ctrl.setLanguage(langSel.value));
      }
    });
  }
  function highlightCodeIn(root) {
    if (!root || !window.hljs) return;
    $$('pre code', root).forEach((code) => {
      if (code.dataset.hljsDone === '1') return;
      const langClass = Array.from(code.classList).find((c) => c.startsWith('language-'));
      if (langClass) {
        const lang = langClass.slice(9);
        if (!window.hljs.getLanguage(lang)) code.classList.remove(langClass);
      }
      try { window.hljs.highlightElement(code); } catch { /* ignore */ }
      code.dataset.hljsDone = '1';
    });
  }
  function openCodeRunner(initialCode = '', initialLang = 'python') {
    if (!state.me) { toast('登录后可以运行课程代码', 'error'); return; }
    if (!window.StudyFlowCodeEditor) { toast('代码编辑器还没加载好，请刷新页面重试', 'error'); return; }
    closeModal();
    const lang = CODE_LANGS[initialLang] ? initialLang : 'python';
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal wide code-runner-modal" role="dialog" aria-modal="true" aria-label="在线运行课程代码">
      <div class="modal-head"><h3>在线运行课程代码</h3><button class="link-btn" type="button" data-close>关闭</button></div>
      <div class="modal-body">
        <p class="small muted code-run-hint">可以直接修改示例代码；运行使用学习不通代码沙箱，支持标准输入与 Python / JavaScript / C / C++，单次最长 5 秒，输出最多 64KB。在线环境预装 Python 标准库与 NumPy，PyTorch / transformers 等重型依赖示例请在本地虚拟环境运行。</p>
        <div class="code-editor code-run-editor">
          <div class="inline-form code-editor-top">
            <label class="small muted" for="cr-lang">语言</label>
            <select class="input small" id="cr-lang" data-code-lang style="width:190px">${Object.keys(CODE_LANGS).map((id) => `<option value="${id}"${id === lang ? ' selected' : ''}>${esc(CODE_LANGS[id])}</option>`).join('')}</select>
            <span class="small muted">修改代码不会影响课程原文</span>
          </div>
          <textarea class="input small" data-code-editor rows="10" maxlength="5000" placeholder="在这里写代码…">${esc(initialCode)}</textarea>
        </div>
        <div class="cr-io-grid">
          <label class="cr-field"><span>标准输入（stdin，可选）</span><textarea class="input small cr-stdin" id="cr-stdin" maxlength="2000" placeholder="程序从标准输入读取的内容，例如：3 5"></textarea></label>
          <div class="cr-field"><span>运行结果</span><div class="cr-result" id="cr-result"><div class="cr-placeholder">点击「运行代码」查看标准输出与错误信息。</div></div></div>
        </div>
      </div>
      <div class="modal-foot"><button class="btn" type="button" data-close>关闭</button><button class="btn primary" type="button" id="cr-run-btn">▶ 运行代码</button></div>
    </div>`;
    document.body.appendChild(mask);
    state.modal = mask;
    mask.querySelector('.modal').addEventListener('click', (ev) => ev.stopPropagation());
    mask.addEventListener('click', (ev) => { if (ev.target === mask) closeModal(); });
    $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));
    enhanceCodeEditors(mask);
    const resultEl = $('#cr-result', mask);
    const runBtn = $('#cr-run-btn', mask);
    const run = async () => {
      const ta = mask.querySelector('textarea[data-code-editor]');
      const code = ta ? ta.value : '';
      const language = mask.querySelector('[data-code-lang]')?.value || 'python';
      const stdin = $('#cr-stdin', mask)?.value || '';
      if (!code.trim()) { toast('请先输入要运行的代码', 'error'); return; }
      if (!runBtn || runBtn.disabled) return;
      const oldText = runBtn.textContent;
      runBtn.disabled = true; runBtn.textContent = '运行中…';
      if (resultEl) resultEl.innerHTML = '<div class="cr-placeholder">正在启动代码沙箱…</div>';
      try {
        const r = await api('/api/learn/run-code', { method: 'POST', body: { code, language, stdin } });
        const labels = { accepted: '运行成功', compile_error: '编译失败', runtime_error: '运行出错', timeout: '运行超时', output_limit: '输出超限', system_error: '沙箱异常', invalid_input: '输入不合法' };
        const ok = r.verdict === 'accepted';
        const errText = r.stderr || r.message || '';
        let html = `<div class="cr-result-head"><span class="cr-badge ${ok ? 'ok' : 'bad'}">${esc(labels[r.verdict] || r.verdict || '运行完成')}</span><span class="cr-meta">${esc(r.languageLabel || codeLangLabel(language))} · ${Number(r.timeMs) || 0} ms</span></div>`;
        html += `<div class="cr-block-label">标准输出</div><pre class="cr-out">${r.stdout ? esc(r.stdout) : '<span class="cr-muted">（没有输出）</span>'}</pre>`;
        if (errText) html += `<div class="cr-block-label">标准错误 / 提示</div><pre class="cr-err">${esc(errText)}</pre>`;
        if (/No module named/i.test(errText)) html += '<div class="cr-tip">当前在线沙箱预装 Python 标准库与 NumPy；PyTorch、torchvision、transformers、torchinfo 等重型依赖示例请在本地虚拟环境运行。</div>';
        if (resultEl) resultEl.innerHTML = html;
      } catch (e) {
        if (resultEl) resultEl.innerHTML = `<div class="cr-result-head"><span class="cr-badge bad">运行失败</span></div><pre class="cr-err">${esc(e.message || '请求失败')}</pre>`;
      } finally {
        if (runBtn) { runBtn.disabled = false; runBtn.textContent = oldText; }
      }
    };
    if (runBtn) runBtn.addEventListener('click', run);
  }
  function closeModal() {
    if (state.modal) { state.modal.remove(); state.modal = null; }
    disposeCodeEditors(true);
  }

  // ------------------------------------------------------------------ 顶栏
  function topbar() {
    const m = state.me;
    const isTeacher = m.role === 'teacher';
    return `
    <header class="topbar">
      <div class="topbar-inner">
        <div class="brand" id="brand-home">
          <div class="brand-mark">学</div>
          <div>
            <div class="brand-name">学习不通</div>
            <div class="brand-sub">AI Learning Workspace</div>
          </div>
        </div>
        <div class="topbar-spacer"></div>
        <a class="link-btn" href="#/learn"${location.hash.startsWith('#/learn') ? ' aria-current="page"' : ''}>课程中心</a>
        <a class="link-btn analysis-top-link" href="#/analysis"${location.hash.startsWith('#/analysis') ? ' aria-current="page"' : ''}>学习分析</a>
        <a class="link-btn" href="#/resources"${location.hash === '#/resources' ? ' aria-current="page"' : ''}>资源中心</a>
        <button type="button" class="link-btn obs-theme-toggle" id="obs-theme-toggle" aria-label="切换日间 / 夜间主题">${obsThemeToggleLabel()}</button>
        <a class="link-btn assistant-link" href="#/assistant"${location.hash.startsWith('#/assistant') ? ' aria-current="page"' : ''}><span class="assistant-full">AI 助手</span><span class="assistant-short">AI</span></a>
        <button type="button" class="link-btn nav-search-btn" id="global-search-btn" aria-label="全局搜索（Ctrl+K）" title="全局搜索 Ctrl+K">搜索 <kbd>⌘K</kbd></button>
        <button type="button" class="link-btn nav-notif-btn" id="notif-btn" aria-label="通知中心" title="通知中心">通知<span class="nav-notif-dot" id="notif-dot" hidden></span></button>
        <a class="link-btn" href="${esc(state.links.pc)}" target="_blank" rel="noopener">学习端 ↗</a>
        ${isTeacher ? `<a class="link-btn" href="${esc(state.links.admin)}" target="_blank" rel="noopener">管理后台 ↗</a>` : `<a class="link-btn" href="${esc(state.links.exam)}" target="_blank" rel="noopener">考试系统 ↗</a>`}
        <div class="user-chip">
          <div class="user-avatar">${esc(initial(m.name))}</div>
          <div class="user-meta"><b>${esc(m.name)}</b><span class="role-badge ${isTeacher ? 'teacher' : ''}">${isTeacher ? '教师' : '学员'}</span></div>
        </div>
        <button class="link-btn" id="logout-btn">退出</button>
      </div>
    </header>
    <nav class="obs-mobile-nav obs-mobile-nav-auth" aria-label="移动端快捷导航">
      <a href="#/learn"${location.hash.startsWith('#/learn') ? ' class="active"' : ''}>课程</a>
      <a href="#/analysis"${location.hash.startsWith('#/analysis') ? ' class="active"' : ''}>分析</a>
      <a href="#/assistant"${location.hash.startsWith('#/assistant') ? ' class="active"' : ''}>AI 助手</a>
      <a href="#/resources"${location.hash === '#/resources' ? ' class="active"' : ''}>资源</a>
    </nav>`;
  }


  function openSearchPalette() {
    if (state.modal) closeModal();
    const mask = document.createElement('div');
    mask.className = 'modal-mask search-mask';
    mask.innerHTML = `<div class="modal search-modal" role="dialog" aria-modal="true" aria-label="全局搜索"><div class="search-head"><input id="global-search-input" class="input search-input" placeholder="搜索班级、课程、资料、公告、讨论、作业、测验、考试…" autocomplete="off" /><button type="button" class="link-btn" data-close>Esc</button></div><div id="global-search-results" class="search-results"><div class="small muted" style="padding:14px">输入关键词开始搜索</div></div></div>`;
    document.body.appendChild(mask); state.modal = mask;
    const close = () => { closeModal(); };
    $$('[data-close]', mask).forEach((b) => b.addEventListener('click', close));
    mask.addEventListener('click', (ev) => { if (ev.target === mask) close(); });
    const input = $('#global-search-input', mask);
    const results = $('#global-search-results', mask);
    let seq = 0; let timer = null;
    const run = async () => {
      const qStr = input.value.trim();
      if (!qStr) { results.innerHTML = '<div class="small muted" style="padding:14px">输入关键词开始搜索</div>'; return; }
      const my = ++seq;
      results.innerHTML = '<div class="small muted" style="padding:14px">搜索中…</div>';
      try {
        const r = await api(`/api/search?q=${encodeURIComponent(qStr)}`);
        if (my !== seq) return;
        if (!r.groups || !r.groups.length) { results.innerHTML = `<div class="small muted" style="padding:14px">没有找到与「${esc(qStr)}」相关的内容</div>`; return; }
        results.innerHTML = r.groups.map((g) => `<div class="search-group"><div class="search-group-title">${esc(g.label)}</div>${g.items.map((it) => `<a class="search-item" href="${esc(it.url)}" data-search-link><b>${esc(it.title)}</b><span>${esc(it.sub || '')}</span></a>`).join('')}</div>`).join('');
        $$('[data-search-link]', results).forEach((a) => a.addEventListener('click', () => setTimeout(close, 0)));
      } catch (e) { if (my === seq) results.innerHTML = `<div class="small muted" style="padding:14px">${esc(e.message)}</div>`; }
    };
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 160); });
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { clearTimeout(timer); run(); } });
    setTimeout(() => input.focus(), 30);
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    const out = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; i += 1) out[i] = rawData.charCodeAt(i);
    return out;
  }

  async function openNotifCenter() {
    if (state.modal) closeModal();
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal notif-modal" role="dialog" aria-modal="true" aria-label="通知中心与浏览器推送"><div class="modal-head"><h3>通知中心</h3><button class="link-btn" data-close>关闭</button></div><div class="modal-body"><div id="notif-list"><div class="empty">加载中…</div></div><div id="notif-push-panel" class="notif-push-panel"></div></div><div class="modal-foot"><button class="btn" data-close>关闭</button><button class="btn primary" id="notif-read-all">全部标为已读</button></div></div>`;
    document.body.appendChild(mask); state.modal = mask;
    $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));
    const listEl = $('#notif-list', mask);
    const pushEl = $('#notif-push-panel', mask);
    const load = async () => {
      try {
        const r = await api('/api/notifications');
        listEl.innerHTML = (r.items || []).length ? `<div class="notif-list">${r.items.map((n) => `<a class="notif-item ${n.read ? '' : 'unread'}" href="${esc(n.url || '#/')}" data-notif-link data-notif-key="${esc(n.id)}" data-notif-read="${n.read ? '1' : '0'}"><span class="notif-type">${esc(n.type)}</span><div><b>${esc(n.title)}</b><p>${esc(n.body || '')}</p><span class="small muted">${fmtDateTime(n.time)}</span></div>${n.read ? '' : '<span class="notif-unread-dot" aria-label="未读"></span>'}</a>`).join('')}</div>` : '<div class="empty"><div class="big empty-mark"></div>暂时没有新通知</div>';
        $$('[data-notif-link]', listEl).forEach((a) => a.addEventListener('click', async () => {
          if (a.dataset.notifRead !== '1') {
            try { await api('/api/notifications/read', { method: 'POST', body: { key: a.dataset.notifKey } }); } catch { /* ignore */ }
          }
          setTimeout(() => { refreshNotifDot(); closeModal(); }, 0);
        }));
        const dot = $('#notif-dot'); if (dot) dot.hidden = !r.unread;
      } catch (e) { listEl.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
    };
    const loadPush = async () => {
      if (!pushEl) return;
      let st;
      try { st = await api('/api/push/status'); } catch (e) { pushEl.innerHTML = `<div class="small muted">推送状态读取失败：${esc(e.message)}</div>`; return; }
      const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
      const perm = supported ? Notification.permission : 'unsupported';
      const hours = Array.from({ length: 24 }, (_, h) => `<option value="${h}">${String(h).padStart(2, '0')}:00</option>`).join('');
      pushEl.innerHTML = `<div class="push-head"><div><b>浏览器推送（Web Push）</b><span class="small muted">待交作业、考试开始 / 截止、老师提醒、间隔复习到期</span></div><span class="tag ${st.subscribed > 0 ? 'green' : 'grey'}">${st.subscribed > 0 ? `已订阅 ${st.subscribed} 台设备` : '未订阅'}</span></div>
        <div class="push-status small muted">${supported ? (perm === 'granted' ? '浏览器通知权限：已允许' : perm === 'denied' ? '浏览器通知权限：已拒绝（需在浏览器站点设置中重新允许）' : '浏览器通知权限：尚未授权（需 HTTPS 与浏览器授权；iOS 需先添加到主屏幕）') : '当前浏览器不支持 Web Push（iOS 请用 Safari「添加到主屏幕」后打开 PWA）'}</div>
        <div class="push-actions">
          <button type="button" class="btn small primary" id="push-enable-btn" ${!supported || perm === 'denied' ? 'disabled' : ''}>${st.subscribed > 0 ? '重新订阅' : '开启浏览器通知'}</button>
          <button type="button" class="btn small" id="push-test-btn" ${st.subscribed > 0 ? '' : 'disabled'}>发送测试通知</button>
          <button type="button" class="btn small" id="push-disable-btn" ${st.subscribed > 0 ? '' : 'disabled'}>关闭 / 退订</button>
        </div>
        <div class="push-prefs">
          <div class="push-pref-toggles">
            <label class="check-inline"><input type="checkbox" id="push-pref-enabled" ${st.prefs.pushEnabled ? 'checked' : ''} /> <span>接收推送</span></label>
            <label class="check-inline"><input type="checkbox" id="push-pref-quiet" ${st.prefs.quietEnabled ? 'checked' : ''} /> <span>开启免打扰时段</span></label>
          </div>
          <div class="push-quiet-range">
            <label>开始 <select class="input small" id="push-pref-start" aria-label="免打扰开始时间">${hours.replace(`value="${st.prefs.quietStart}"`, `value="${st.prefs.quietStart}" selected`)}</select></label>
            <span class="push-range-sep">至</span>
            <label>结束 <select class="input small" id="push-pref-end" aria-label="免打扰结束时间">${hours.replace(`value="${st.prefs.quietEnd}"`, `value="${st.prefs.quietEnd}" selected`)}</select></label>
            <button type="button" class="btn small primary" id="push-pref-save">保存偏好</button>
          </div>
        </div>
        <div class="small muted push-hint">免打扰时段只跳过定时推送；老师提醒与签到提醒按紧急通知规则处理。订阅信息只保存在本站数据库，密钥不入代码仓库。</div>`;
      const enableBtn = $('#push-enable-btn', pushEl);
      if (enableBtn) enableBtn.addEventListener('click', async () => {
        enableBtn.disabled = true; enableBtn.textContent = '订阅中…';
        try {
          if (!supported) throw new Error('当前浏览器不支持 Web Push');
          const permission = perm === 'granted' ? 'granted' : await Notification.requestPermission();
          if (permission !== 'granted') throw new Error('未获得浏览器通知权限，请在浏览器设置中允许本站通知后重试');
          const reg = await navigator.serviceWorker.ready;
          const cfg = await api('/api/push/public-key');
          if (!cfg || !cfg.publicKey) throw new Error('服务器尚未生成 VAPID 公钥');
          const existing = await reg.pushManager.getSubscription();
          const sub = existing || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(cfg.publicKey) });
          const r = await api('/api/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON ? sub.toJSON() : sub } });
          toast(`浏览器通知已开启（已订阅 ${r.subscribed} 台设备）`, 'ok');
          await loadPush();
        } catch (e) { toast(e.message || '开启推送失败', 'error'); await loadPush(); }
      });
      const disableBtn = $('#push-disable-btn', pushEl);
      if (disableBtn) disableBtn.addEventListener('click', async () => {
        disableBtn.disabled = true;
        try {
          let sub = null;
          try { const reg = await navigator.serviceWorker.ready; sub = await reg.pushManager.getSubscription(); } catch { /* ignore */ }
          await api('/api/push/unsubscribe', { method: 'POST', body: sub && sub.endpoint ? { endpoint: sub.endpoint } : {} });
          if (sub && sub.unsubscribe) { try { await sub.unsubscribe(); } catch { /* ignore */ } }
          toast('已关闭并退订浏览器推送', 'ok');
          await loadPush();
        } catch (e) { toast(e.message, 'error'); await loadPush(); }
      });
      const testBtn = $('#push-test-btn', pushEl);
      if (testBtn) testBtn.addEventListener('click', async () => {
        testBtn.disabled = true; testBtn.textContent = '发送中…';
        try { const r = await api('/api/push/test', { method: 'POST' }); toast(r.result && r.result.sent ? '测试通知已发送到你的设备' : '测试通知已提交', 'ok'); } catch (e) { toast(e.message, 'error'); }
        testBtn.disabled = false; testBtn.textContent = '发送测试通知';
      });
      const savePref = $('#push-pref-save', pushEl);
      if (savePref) savePref.addEventListener('click', async () => {
        try {
          const r = await api('/api/push/prefs', { method: 'POST', body: { pushEnabled: $('#push-pref-enabled', pushEl).checked, quietEnabled: $('#push-pref-quiet', pushEl).checked, quietStart: Number($('#push-pref-start', pushEl).value), quietEnd: Number($('#push-pref-end', pushEl).value) } });
          toast(`通知偏好已保存：${r.prefs.pushEnabled ? '接收推送' : '已关闭推送'}${r.prefs.quietEnabled ? `，免打扰 ${String(r.prefs.quietStart).padStart(2, '0')}:00–${String(r.prefs.quietEnd).padStart(2, '0')}:00` : '，不启用免打扰'}`, 'ok');
        } catch (e) { toast(e.message, 'error'); }
      });
    };
    $('#notif-read-all', mask).addEventListener('click', async () => { try { await api('/api/notifications/read-all', { method: 'POST' }); await load(); toast('已全部标为已读', 'ok'); } catch (e) { toast(e.message, 'error'); } });
    await Promise.all([load(), loadPush()]);
  }

  async function refreshNotifDot() {
    if (!state.me) return;
    try {
      const r = await api('/api/notifications');
      const dot = $('#notif-dot'); if (dot) dot.hidden = !r.unread;
    } catch { /* ignore */ }
  }

  async function checkAppUpdate() {
    try {
      const r = await api('/api/app/version', { auth: false });
      const a = r && r.android;
      if (!a || !a.available) return;
      const key = `${a.version || ''}|${a.size || 0}|${(a.updatedAt || '').slice(0, 16)}`;
      if (localStorage.getItem('sf_android_seen') === key) return;
      localStorage.setItem('sf_android_seen', key);
      toast(`安卓客户端${a.version ? ` ${a.version}` : '有'}新版本可用，可在登录页下载 APK`, 'ok');
    } catch { /* ignore */ }
  }

  function openReplayModal(url, title) {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal wide" role="dialog" aria-modal="true"><div class="modal-head"><h3>${esc(title || '直播回放')}</h3><button class="link-btn" data-close>关闭</button></div><div class="modal-body"><video id="replay-video" controls playsinline style="width:100%;max-height:70vh;background:#000;border-radius:12px"></video><div class="small muted" style="margin-top:8px">回放来自香港直播入口的录制文件（FLV）；若无法播放，可直接<a href="${esc(url)}" target="_blank" rel="noopener">下载回放文件</a>。</div></div></div>`;
    document.body.appendChild(mask); state.modal = mask;
    const video = $('#replay-video', mask);
    let player = null;
    const destroy = () => { if (player) { try { player.pause(); player.unload(); player.detachMediaElement(); player.destroy(); } catch { /* ignore */ } player = null; } };
    $$('[data-close]', mask).forEach((b) => b.addEventListener('click', () => { destroy(); closeModal(); }));
    mask.addEventListener('click', (ev) => { if (ev.target === mask) destroy(); });
    if (window.flvjs && window.flvjs.isSupported()) {
      player = window.flvjs.createPlayer({ type: 'flv', url, isLive: false });
      player.attachMediaElement(video); player.load();
      player.play().catch(() => {});
    } else {
      video.src = url;
    }
  }

  function bindTopbar() {
    if (!window.__sfReplayBound) {
      window.__sfReplayBound = true;
      document.addEventListener('click', (ev) => {
        const b = ev.target.closest && ev.target.closest('[data-replay-url]');
        if (!b) return;
        openReplayModal(b.dataset.replayUrl, b.dataset.replayTitle || '直播回放');
      });
    }
    if (!window.__sfSearchBound) {
      window.__sfSearchBound = true;
      document.addEventListener('keydown', (ev) => {
        if ((ev.ctrlKey || ev.metaKey) && String(ev.key).toLowerCase() === 'k') {
          ev.preventDefault();
          openSearchPalette();
        }
      });
      document.addEventListener('click', (ev) => {
        if (ev.target.closest && ev.target.closest('#global-search-btn')) { ev.preventDefault(); openSearchPalette(); }
        if (ev.target.closest && ev.target.closest('#notif-btn')) { ev.preventDefault(); openNotifCenter(); }
      });
    }
    refreshNotifDot();
    const brand = $('#brand-home');
    if (brand) brand.addEventListener('click', () => { location.hash = state.me.role === 'teacher' ? '#/teacher' : '#/student'; });
    const themeBtn = $('#obs-theme-toggle');
    if (themeBtn) themeBtn.addEventListener('click', toggleObsTheme);
    if (v12) v12.enhanceTopbar();
    const out = $('#logout-btn');
    if (out) out.addEventListener('click', async () => {
      try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
      state.me = null;
      state.learnHydratedFor = '';
      renderLogin();
    });
  }

  // ---- v0.0.10 测验样式辅助 ----
  function quizTypeSummary(counts) {
    const c = counts || {};
    const parts = [];
    if (c.single) parts.push(`单选 ${c.single}`);
    if (c.multiple) parts.push(`多选 ${c.multiple}`);
    if (c.judge) parts.push(`判断 ${c.judge}`);
    if (c.fill) parts.push(`填空 ${c.fill}`);
    if (c.calc) parts.push(`计算 ${c.calc}`);
    return parts.join(' · ') || '仅单选';
  }
  function quizHasMixedTypes(counts) {
    const c = counts || {};
    return ['single', 'multiple', 'judge', 'fill', 'calc'].filter((k) => Number(c[k]) > 0).length > 1;
  }
  function quizRuleText(z) {
    const n = Number(z.maxAttempts == null ? 1 : z.maxAttempts);
    const base = n === 1 ? '仅 1 次作答' : n === 0 ? '不限次数取最高' : `最多 ${n} 次取最高`;
    return `${base}${z.shuffleOptions ? ' · 选项乱序' : ''}`;
  }
  function questionAnswerText(q) {
    if (q.type === 'multiple') {
      return (Array.isArray(q.answer) ? q.answer : []).map((i) => LETTERS[i] || (Number(i) + 1)).join('、');
    }
    if (q.type === 'judge') return Number(q.answer) === 0 ? '正确' : '错误';
    if (q.type === 'fill') return (q.acceptedAnswers && q.acceptedAnswers.length ? q.acceptedAnswers : String(q.answer || '').split('|')).join(' / ');
    if (q.type === 'calc') return `${q.answer} ±${q.tolerance == null ? 0.01 : q.tolerance}`;
    if (q.type === 'code') return (Array.isArray(q.testCases) && q.testCases.length) ? `${codeLangLabel(q.language)} · ${q.testCases.length} 组用例自动评测` : (q.referenceAnswer ? '见参考答案（人工阅卷）' : '待教师人工评分');
    if (q.type === 'subjective') return q.referenceAnswer ? '见参考答案' : '待教师评分';
    return LETTERS[Number(q.answer)] || '';
  }

  // v0.0.28 编程题测试用例编辑器（题库 / 建卷共用；有测试用例自动评测，全留空人工阅卷）
  function codeCaseRowHtml(c = {}, index = 0) {
    return `<div class="code-case-row" data-code-case>
      <div class="code-case-head"><b>用例 ${index + 1}</b><button class="link-btn small" type="button" data-del-case>删除</button></div>
      <div class="code-case-grid">
        <label><span>输入（标准输入，可为空）</span><textarea class="input small" data-case-input rows="2" maxlength="2000" placeholder="例如：3 5">${esc(c.input || '')}</textarea></label>
        <label><span>期望输出（标准输出）</span><textarea class="input small" data-case-output rows="2" maxlength="2000" placeholder="例如：8">${esc(c.expectedOutput != null ? c.expectedOutput : (c.output || ''))}</textarea></label>
      </div>
    </div>`;
  }
  function codeQuestionEditorHtml(initial) {
    const init = initial && typeof initial === 'object' ? initial : {};
    const lang = CODE_LANGS[init.language] ? init.language : 'python';
    const cases = Array.isArray(init.testCases) ? init.testCases.slice(0, CODE_TEST_MAX) : [];
    const rows = (cases.length ? cases : [{ input: '', expectedOutput: '' }]).map((c, i) => codeCaseRowHtml(c, i)).join('');
    const time = init.timeLimitMs == null || init.timeLimitMs === '' ? CODE_TIME_DEFAULT : Number(init.timeLimitMs);
    const mem = init.memoryLimitMb == null || init.memoryLimitMb === '' ? CODE_MEM_DEFAULT : Number(init.memoryLimitMb);
    return `<div class="code-editor">
      <div class="inline-form code-editor-top">
        <label class="small muted">编程语言</label>
        <select class="input small" data-code-lang style="width:190px">
          ${Object.keys(CODE_LANGS).map((id) => `<option value="${id}" ${id === lang ? 'selected' : ''}>${esc(CODE_LANGS[id])}</option>`).join('')}
        </select>
        <span class="small muted">填写测试用例后交卷即代码沙箱自动评测；全留空则由教师人工阅卷</span>
      </div>
      <div class="code-cases-head"><b>测试用例</b><span class="small muted">最多 ${CODE_TEST_MAX} 组 · 逐组把输入交给程序并比对该组标准输出</span></div>
      <div data-code-cases>${rows}</div>
      <button class="btn small" type="button" data-add-case>＋ 添加测试用例</button>
      <div class="inline-form code-limits">
        <label class="small muted">每组限时</label>
        <input class="input small" data-code-time type="number" min="200" max="5000" step="100" value="${esc(time)}" style="width:110px" />
        <span class="small muted">毫秒</span>
        <label class="small muted">内存上限</label>
        <input class="input small" data-code-mem type="number" min="32" max="512" step="16" value="${esc(mem)}" style="width:100px" />
        <span class="small muted">MB</span>
      </div>
      <textarea class="input small exam-ref-input" data-code-ref rows="3" maxlength="2000" placeholder="参考答案 / 评分要点（选填，教师阅卷时可见，交卷后向学员展示）">${esc(init.referenceAnswer || '')}</textarea>
    </div>`;
  }
  function bindCodeEditor(root) {
    if (!root) return;
    const casesBox = root.querySelector('[data-code-cases]');
    const addBtn = root.querySelector('[data-add-case]');
    if (!casesBox || !addBtn) return;
    const renumber = () => $$('[data-code-case]', casesBox).forEach((row, i) => { const b = row.querySelector('.code-case-head b'); if (b) b.textContent = `用例 ${i + 1}`; });
    addBtn.addEventListener('click', () => {
      if ($$('[data-code-case]', casesBox).length >= CODE_TEST_MAX) { toast(`最多添加 ${CODE_TEST_MAX} 组测试用例`, 'error'); return; }
      casesBox.insertAdjacentHTML('beforeend', codeCaseRowHtml({}, $$('[data-code-case]', casesBox).length));
      const last = casesBox.lastElementChild; if (last) last.scrollIntoView({ block: 'nearest' });
    });
    casesBox.addEventListener('click', (ev) => {
      const del = ev.target.closest('[data-del-case]');
      if (!del) return;
      const row = del.closest('[data-code-case]');
      const rows = $$('[data-code-case]', casesBox);
      if (rows.length <= 1) {
        const input = row.querySelector('[data-case-input]');
        const out = row.querySelector('[data-case-output]');
        if (input) input.value = '';
        if (out) out.value = '';
        return;
      }
      row.remove();
      renumber();
    });
  }
  function collectCodeConfig(root) {
    if (!root) return { language: 'python', referenceAnswer: '', testCases: [], timeLimitMs: CODE_TIME_DEFAULT, memoryLimitMb: CODE_MEM_DEFAULT };
    const language = root.querySelector('[data-code-lang]')?.value || 'python';
    const testCases = $$('[data-code-case]', root).map((row) => ({
      input: (row.querySelector('[data-case-input]')?.value || '').replace(/\r\n?/g, '\n'),
      expectedOutput: (row.querySelector('[data-case-output]')?.value || '').replace(/\r\n?/g, '\n'),
    })).filter((c) => c.input.trim() || c.expectedOutput.trim());
    return {
      language,
      referenceAnswer: (root.querySelector('[data-code-ref]')?.value || '').trim(),
      testCases,
      timeLimitMs: Number(root.querySelector('[data-code-time]')?.value || CODE_TIME_DEFAULT),
      memoryLimitMb: Number(root.querySelector('[data-code-mem]')?.value || CODE_MEM_DEFAULT),
    };
  }

  function eventText(e) {
    const who = e.userName || (e.actorRole === 'teacher' ? '教师' : '学员');
    const p = e.payload || {};
    switch (e.eventType) {
      case 'login': return `${who} 登录了工作台`;
      case 'sign_in': return `${who} 完成签到${p.title ? `「${esc(p.title)}」` : ''}`;
      case 'signin_start': return `${who} 发起了${p.mode === 'gesture' ? '手势' : p.mode === 'location' ? '定位' : ''}签到${p.title ? `「${esc(p.title)}」` : ''}`;
      case 'signin_close': return `${who} 结束了签到，出勤 ${p.count ?? '-'} 人`;
      case 'group_create': return `${who} 随机分组 ${p.groupCount ?? '-'} 组（${p.memberCount ?? '-'} 人）`;
      case 'group_delete': return `${who} 删除了 1 次分组记录`;
      case 'class_create': return `${who} 创建了班级「${esc(p.name || '')}」`;
      case 'member_add': return `${who} 添加了 ${Array.isArray(p.userIds) ? p.userIds.length : 0} 名学员`;
      case 'course_bind': return `${who} 将课程${p.title ? `「${esc(p.title)}」` : ''}加入班级`;
      case 'task_point_create': return `${who} 新建任务点「${esc(p.title || '')}」`;
      case 'random_pick': return `${who} 随机选中了 ${(p.picked || []).map(esc).join('、')}`;
      case 'quiz_create': return `${who} 发布了随堂测验「${esc(p.title || '')}」，共 ${p.questionCount ?? '-'} 题${p.drawnFromBank ? '（含题库抽题）' : ''}`;
      case 'quiz_submit': return `${who} 第 ${p.attemptNo || 1} 次提交测验「${esc(p.title || '')}」，得分 ${p.score ?? '-'} 分${p.isBest ? '（刷新最高分）' : ''}${p.passed ? '（已及格）' : ''}`;
      case 'quiz_close': return `${who} 结束了测验「${esc(p.title || '')}」`;
      case 'quiz_reopen': return `${who} 重新开放了测验「${esc(p.title || '')}」`;
      case 'quiz_delete': return `${who} 删除了测验「${esc(p.title || '')}」`;
      case 'question_create': return `${who} 添加了题库题目「${esc(p.stem || '')}」`;
      case 'question_update': return `${who} 修改了题库题目「${esc(p.stem || '')}」`;
      case 'question_delete': return `${who} 删除了题库题目「${esc(p.stem || '')}」`;
      case 'exam_create': return `${who} 创建了正式考试「${esc(p.title || '')}」，共 ${p.questionCount ?? '-'} 题${p.bankDrawCount ? `（含题库随机抽题 ${p.bankDrawCount} 道）` : ''}${p.publish ? '（已发布）' : '（草稿）'}`;
      case 'exam_publish': return `${who} 发布了正式考试「${esc(p.title || '')}」`;
      case 'exam_close': return `${who} 结束了正式考试「${esc(p.title || '')}」`;
      case 'exam_start': return `${who} 开始作答正式考试「${esc(p.title || '')}」`;
      case 'exam_submit': return p.pendingGrade
        ? `${who} 交卷「${esc(p.title || '')}」，自动判分 ${p.objectiveScore ?? p.score ?? '-'} 分，主观题待教师批改`
        : `${who} 交卷「${esc(p.title || '')}」，得分 ${p.score ?? '-'} / ${p.totalScore ?? '-'} 分${p.passed ? '（及格）' : ''}`;
      case 'exam_grade': return `${who} 批改了 ${p.userName ? ` ${esc(p.userName)} ` : '学员'}的考试「${esc(p.title || '')}」，总分 ${p.score ?? '-'} / ${p.totalScore ?? '-'} 分${p.passed ? '（及格）' : ''}`;
      case 'exam_reset': return `${who} 重置了${p.userName ? ` ${esc(p.userName)} ` : '学员'}的考试「${esc(p.title || '')}」，可重新作答`;
      case 'exam_delete': return `${who} 删除了正式考试「${esc(p.title || '')}」`;
      case 'homework_create': return `${who} 发布了作业「${esc(p.title || '')}」${p.attachmentCount ? `（含 ${p.attachmentCount} 个附件）` : ''}`;
      case 'homework_submit': return `${who} ${p.resubmit ? '重新提交' : '提交'}了作业「${esc(p.title || '')}」${p.attachmentCount ? `（含 ${p.attachmentCount} 个附件）` : ''}`;
      case 'homework_grade': return `${who} 批改了作业「${esc(p.title || '')}」，得分 ${p.score ?? '-'} 分`;
      case 'homework_grade_batch': return `${who} 批量批改了作业「${esc(p.title || '')}」${p.count ?? '-'} 份，统一 ${p.score ?? '-'} 分`;
      case 'reminder_send': return `${who} 向 ${p.count ?? '-'} 名学员发送了学情提醒${p.allRisk ? '（预警学员）' : ''}`;
      case 'homework_close': return `${who} 结束了作业「${esc(p.title || '')}」`;
      case 'homework_reopen': return `${who} 重新开放了作业「${esc(p.title || '')}」`;
      case 'homework_delete': return `${who} 删除了作业「${esc(p.title || '')}」`;
      case 'poll_create': return `${who} 发起了${p.anonymous ? '匿名' : ''}投票「${esc(p.question || '')}」`;
      case 'poll_vote': return `${who} 参与了投票「${esc(p.question || '')}」`;
      case 'poll_close': return `${who} 结束了投票「${esc(p.question || '')}」`;
      case 'poll_reopen': return `${who} 重新开放了投票「${esc(p.question || '')}」`;
      case 'poll_delete': return `${who} 删除了投票「${esc(p.question || '')}」`;
      case 'discussion_create': return `${who} 发起了主题讨论「${esc(p.title || '')}」`;
      case 'discussion_reply': return `${who} 回复了主题讨论「${esc(p.title || '')}」`;
      case 'discussion_delete': return `${who} 删除了主题讨论「${esc(p.title || '')}」`;
      case 'discussion_like': return `${who} 赞了主题讨论「${esc(p.title || '')}」`;
      case 'discussion_pin': return `${who} ${p.pinned ? '置顶' : '取消置顶'}了主题讨论「${esc(p.title || '')}」`;
      case 'discussion_essence': return `${who} ${p.essence ? '将主题讨论设为精华' : '取消了主题讨论精华'}「${esc(p.title || '')}」`;
      case 'rush_create': return `${who} 发起了课堂抢答「${esc(p.question || '')}」`;
      case 'rush_respond': return `${who} 抢答「${esc(p.question || '')}」，拿到第 ${p.rank ?? '-'} 名`;
      case 'rush_close': return `${who} 结束了课堂抢答「${esc(p.question || '')}」`;
      case 'rush_delete': return `${who} 删除了课堂抢答「${esc(p.question || '')}」`;
      case 'course_click': return `${who} 打开了课程${e.courseTitle ? `《${esc(e.courseTitle)}》` : ''}`;
      case 'resource_upload': return `${who} 上传了课程资料${p.title ? `「${esc(p.title)}」` : ''}`;
      case 'announcement_create': return `${who} 发布了课程通知${p.title ? `「${esc(p.title)}」` : ''}`;
      case 'live_start': return `${who} 开始了课堂直播${p.title ? `「${esc(p.title)}」` : ''}`;
      case 'live_end': return `${who} 结束了课堂直播${p.title ? `「${esc(p.title)}」` : ''}`;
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

  function discussionListHtml(list, emptyText = '还没有主题讨论', role = 'student') {
    if (!list || !list.length) return `<div class="empty"><div class="big empty-mark" aria-hidden="true"></div>${esc(emptyText)}</div>`;
    return `<div class="disc-list">${list.map((x) => `
      <div class="disc-row" data-disc-id="${x.id}" role="button" tabindex="0">
        <div class="disc-ic ${x.authorRole === 'teacher' ? 'teacher' : ''}">${x.authorRole === 'teacher' ? '师' : '生'}</div>
        <div class="grow">
          <div class="flex items-center gap8 wrap">
            <b>${esc(x.title)}</b>
            ${x.pinned ? '<span class="tag teal">置顶</span>' : ''}
            ${x.essence ? '<span class="tag amber">精华</span>' : ''}
            <span class="tag ${x.authorRole === 'teacher' ? 'teal' : 'grey'}">${x.authorRole === 'teacher' ? '教师' : '学员'}</span>
          </div>
          <div class="small muted">${esc(x.authorName)} · ${fmtDateTime(x.createdAt)} · ${x.replyCount} 条回复${x.content ? ` · ${esc(x.content.slice(0, 46))}${x.content.length > 46 ? '…' : ''}` : ''}</div>
        </div>
        <div class="disc-right">
          <button class="link-btn small disc-like ${x.liked ? 'liked' : ''}" data-like-disc="${x.id}" data-like-role="${role}" title="点赞">${x.liked ? '♥' : '♡'} ${x.likeCount || 0}</button>
          <span class="link-btn small">查看 / 回复 →</span>
        </div>
      </div>`).join('')}</div>`;
  }
  function pollResultsHtml(p) {
    return `<div class="poll-results">${p.options.map((o, i) => {
      const mine = !p.anonymous && p.myVote != null && i === p.myVote;
      return `
      <div class="poll-res ${mine ? 'mine' : ''}">
        <div class="flex justify-between gap8 small"><span>${esc(o.text)}${mine ? ' <span class="tag teal">我的选择</span>' : ''}</span><span class="muted">${o.votes} 票 · ${o.percent}%</span></div>
        <div class="bar"><i style="width:${o.percent}%"></i></div>
      </div>`;
    }).join('')}</div>`;
  }
  function rushBoardHtml(responses) {
    if (!responses || !responses.length) return '<li class="empty-line">还没有人抢答，等待第一位…</li>';
    return responses.map((x) => `<li><span class="rk rk-${x.rank <= 3 ? x.rank : 'n'}">${x.rank}</span><b>${esc(x.name)}</b><span class="muted small">${(Number(x.elapsedMs || 0) / 1000).toFixed(1)} 秒</span></li>`).join('');
  }


  // ------------------------------------------------------------------ v0.4.0 课程资料 / 通知 / 直播 / 开放资源
  async function copyText(text, okMsg = '已复制') {
    const val = String(text || '');
    if (!val) return;
    const legacyCopy = () => {
      const ta = document.createElement('textarea');
      ta.value = val; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } finally { ta.remove(); }
      if (!ok) throw new Error('copy failed');
    };
    try {
      if (navigator.clipboard && window.isSecureContext) {
        try { await navigator.clipboard.writeText(val); } catch { legacyCopy(); }
      } else {
        legacyCopy();
      }
      toast(okMsg, 'ok');
    } catch { toast(val, ''); }
  }

  function resourceItemsHtml(resources, { teacher = false } = {}) {
    const list = resources || [];
    if (!list.length) return `<div class="empty" style="padding:22px 10px"><div class="big empty-mark" aria-hidden="true"></div>${teacher ? '还没有课程资料，上传 PDF / Office / 文本或图片试试' : '老师还没有上传课程资料'}</div>`;
    const ext = (name) => {
      const m = /\.([a-zA-Z0-9]+)$/.exec(String(name || ''));
      return (m ? m[1] : '文件').slice(0, 5).toUpperCase();
    };
    return `<div class="v4-list">${list.map((r) => `
      <div class="v4-item">
        <span class="v4-ic">${esc(ext(r.name))}</span>
        <div class="grow">
          <b>${esc(r.title || r.name)}</b>
          <div class="small muted res-meta"><span>${esc(r.name)}</span><span>${esc(fmtBytes(r.size))}</span><span>${fmtDateTime(r.createdAt)}</span></div>
        </div>
        <div class="v4-actions">
          ${r.previewUrl ? `<a class="btn small primary" href="${esc(r.previewUrl)}" target="_blank" rel="noopener">在线预览 ↗</a>` : ''}
          <a class="btn small" href="${esc(r.downloadUrl)}">下载</a>
          ${teacher ? `<button type="button" class="link-btn small" data-resource-reindex="${r.id}">重建索引</button><button type="button" class="link-btn small" style="color:var(--red)" data-del-resource="${r.id}" data-name="${esc(r.title || r.name)}">删除</button>` : ''}
        </div>
      </div>`).join('')}</div>`;
  }

  function announcementItemsHtml(announcements, { teacher = false } = {}) {
    const list = announcements || [];
    if (!list.length) return `<div class="empty" style="padding:20px 10px"><div class="big empty-mark" aria-hidden="true"></div>${teacher ? '还没有课程通知，发布第一条让学员知道' : '老师还没有发布课程通知'}</div>`;
    return `<div class="v4-ann-list">${list.map((a) => `
      <article class="v4-ann ${a.pinned ? 'pinned' : ''}${a.read ? ' is-read' : ''}" data-ann-id="${a.id}">
        <div class="v4-ann-head">
          <span class="tag ${a.pinned ? 'amber' : 'teal'}">${a.pinned ? '置顶' : '通知'}</span>
          <b>${esc(a.title)}</b>
          <span class="small muted">${fmtDateTime(a.createdAt)}</span>
        </div>
        <div class="v4-ann-body">${esc(a.content).replace(/\n/g, '<br/>')}</div>
        <div class="v4-ann-foot">
          ${teacher
            ? `<span class="small muted">已读 ${a.readCount || 0} / ${a.totalMembers || 0} 人</span><button type="button" class="link-btn small" style="color:var(--red)" data-del-announcement="${a.id}">删除</button>`
            : (a.read ? '<span class="tag grey">已读</span>' : `<button type="button" class="btn small primary" data-announcement-read="${a.id}">知道了</button>`)}
        </div>
      </article>`).join('')}</div>`;
  }

  function liveVideoHtml(live) {
    if (!live) return '';
    return `<div class="v4-live-player-wrap">
      <video class="live-video" controls playsinline preload="none" data-hls-url="${esc(live.hlsUrl)}"></video>
      <div class="v4-live-status small muted">正在连接直播流…（若长时间无画面，说明老师尚未开始推流）</div>
      <div class="small muted">打不开画面时，可尝试用 Safari / 新版 Chrome 打开本页，或 <a href="${esc(live.hlsUrl)}" target="_blank" rel="noopener">直接打开 HLS 播放地址 ↗</a>。</div>
    </div>`;
  }

  // ------------------------------------------------------------------ v0.5.0 班级群聊
  function chatMessageItemHtml(m, me = state.me) {
    const mine = me && Number(m.senderId) === Number(me.id) && m.role === me.role;
    return `<div class="v5-msg${mine ? ' mine' : ''}" data-chat-msg="${Number(m.id)}">
      <div class="v5-msg-meta"><b>${esc(m.senderName || '成员')}</b>${m.role === 'teacher' ? '<span class="tag amber">教师</span>' : ''}<time>${fmtDateTime(m.createdAt)}</time></div>
      <div class="v5-msg-bubble">${esc(m.content).replace(/\n/g, '<br/>')}</div>
    </div>`;
  }
  function chatMessagesHtml(messages, me = state.me) {
    const list = messages || [];
    if (!list.length) return '<div class="v5-chat-empty" id="chat-empty">还没有人发言，发第一条消息打个招呼吧。</div>';
    return list.map((m) => chatMessageItemHtml(m, me)).join('');
  }
  function chatPanelHtml({ classId, messages = [], role = 'student' }) {
    return `<div class="v5-chat-wrap" data-chat-class-id="${Number(classId)}">
      <div class="v5-chat-list" id="chat-list" aria-live="polite">${chatMessagesHtml(messages, state.me)}</div>
      <form class="v5-chat-form" id="chat-form">
        <textarea class="input v5-chat-input" id="chat-input" rows="2" maxlength="1000" placeholder="写一句话发到班级群…（Ctrl / ⌘ + Enter 发送）" aria-label="班级群聊消息"></textarea>
        <button class="btn primary" type="submit">发送</button>
      </form>
    </div>`;
  }
  function mountChat({ classId, initialMessages = [], initialLatestId = 0 } = {}) {
    const list = $('#chat-list');
    const form = $('#chat-form');
    if (!list || !form) return;
    const input = $('#chat-input');
    const countEl = $('#chat-count');
    let latestId = Number(initialLatestId) || (initialMessages.length ? Math.max(...initialMessages.map((m) => Number(m.id) || 0)) : 0);
    let lastReadAck = 0;
    let busy = false;
    const seen = new Set((initialMessages || []).map((m) => String(m.id)));
    const box = list.parentElement;
    const atBottom = () => !box || (box.scrollHeight - box.scrollTop - box.clientHeight < 90);
    const scrollBottom = () => { if (box) box.scrollTop = box.scrollHeight; };
    const append = (msgs) => {
      if (!msgs || !msgs.length) return;
      const stick = atBottom();
      for (const m of msgs) {
        const id = String(m.id);
        if (seen.has(id)) continue;
        seen.add(id);
        const el = document.createElement('div');
        el.className = `v5-msg${state.me && Number(m.senderId) === Number(state.me.id) && m.role === state.me.role ? ' mine' : ''}`;
        el.dataset.chatMsg = id;
        el.innerHTML = `<div class="v5-msg-meta"><b>${esc(m.senderName || '成员')}</b>${m.role === 'teacher' ? '<span class="tag amber">教师</span>' : ''}<time>${fmtDateTime(m.createdAt)}</time></div><div class="v5-msg-bubble">${esc(m.content).replace(/\n/g, '<br/>')}</div>`;
        list.appendChild(el);
        latestId = Math.max(latestId, Number(m.id) || 0);
      }
      const empty = $('#chat-empty');
      if (empty) empty.remove();
      if (countEl) countEl.textContent = String(list.querySelectorAll('.v5-msg').length);
      if (stick) scrollBottom();
    };
    const markRead = async (force = false) => {
      if (!latestId || (!force && latestId <= lastReadAck)) return;
      try {
        await api(`/api/classes/${classId}/chat/read`, { method: 'POST', body: { lastId: latestId } });
        lastReadAck = latestId;
      } catch { /* 忽略偶发失败，下次轮询重试 */ }
    };
    const visible = () => list.offsetParent !== null;
    const poll = async () => {
      if (busy || !visible()) return;
      busy = true;
      try {
        const r = await api(`/api/classes/${classId}/chat?afterId=${latestId}&limit=100`);
        if (Array.isArray(r.messages) && r.messages.length) append(r.messages);
        if (r.latestId && Number(r.latestId) > latestId) latestId = Number(r.latestId);
        await markRead();
      } catch { /* 断网或退出登录时忽略，下次轮询重试 */ } finally { busy = false; }
    };
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const text = (input && input.value || '').trim();
      if (!text) { toast('请输入消息内容', 'error'); return; }
      const btn = form.querySelector('button[type=submit]');
      if (btn) btn.disabled = true;
      try {
        const r = await api(`/api/classes/${classId}/chat`, { method: 'POST', body: { content: text } });
        if (input) input.value = '';
        if (r.message) append([r.message]);
        await markRead(true);
        scrollBottom();
        if (input) input.focus();
      } catch (e) { toast(e.message, 'error'); } finally { if (btn) btn.disabled = false; }
    });
    if (input) input.addEventListener('keydown', (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') form.requestSubmit();
    });
    setTimeout(() => { if (visible()) { scrollBottom(); markRead(); } }, 180);
    state.chatTimer = setInterval(poll, 3000);
  }

  function initLivePlayers() {
    $$('.live-video[data-hls-url]').forEach((video) => {
      const url = video.dataset.hlsUrl || '';
      const wrap = video.closest('.v4-live-player-wrap');
      const status = wrap ? wrap.querySelector('.v4-live-status') : null;
      if (!url) return;
      if (window.Hls && window.Hls.isSupported()) {
        const hls = new window.Hls({ lowLatencyMode: true, liveSyncDurationCount: 3 });
        hls.loadSource(url);
        hls.attachMedia(video);
        hls.on(window.Hls.Events.MANIFEST_PARSED, () => { if (status) status.textContent = '直播流已就绪，点击播放即可观看。'; });
        hls.on(window.Hls.Events.ERROR, (_, data) => {
          if (data && data.fatal) {
            if (status) status.textContent = '直播尚未开始或推流已中断，请稍后刷新重试。';
            try { hls.destroy(); } catch { /* ignore */ }
          }
        });
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = url;
        if (status) status.textContent = '点击播放即可观看直播。';
      } else if (status) {
        status.textContent = '当前浏览器不支持 HLS 播放，请换用新版 Chrome / Safari。';
      }
    });
  }

  const RESOURCE_CATEGORIES = [
    {
      title: '公开课与课程', subtitle: '官方 / 高校开放课程平台',
      items: [
        { name: '国家高等教育智慧教育平台', desc: '教育部主办的国家级高等教育资源平台，汇集高校在线开放课程。', url: 'https://www.smartedu.cn/' },
        { name: '中国大学 MOOC', desc: '高校课程与慕课堂，可免费试听大量本科课程。', url: 'https://www.icourse163.org/' },
        { name: '学堂在线', desc: '清华大学发起的中文慕课平台，覆盖计算机、理工、经管等课程。', url: 'https://www.xuetangx.com/' },
        { name: '国家职业教育智慧教育平台', desc: '职业教育专业教学资源库与在线课程。', url: 'https://vocational.smartedu.cn/' },
        { name: '网易公开课', desc: '国内外高校公开课、TED 演讲与纪录片课程视频。', url: 'https://open.163.com/' },
        { name: 'MIT OpenCourseWare', desc: '麻省理工学院公开课程资料与讲义，支持按学科浏览。', url: 'https://ocw.mit.edu/' },
      ],
    },
    {
      title: '电子书与开放阅读', subtitle: '公共图书馆与正版开放阅读',
      items: [
        { name: '国家数字图书馆', desc: '中国国家图书馆数字资源门户，可检索电子书、期刊与古籍。', url: 'https://www.nlc.cn/' },
        { name: '中华古籍资源库', desc: '国家图书馆公开的古籍影像与目录资源。', url: 'https://www.nlc.cn/pcab/zhgy/' },
        { name: '国家中小学智慧教育平台 · 电子教材', desc: '官方中小学教材与课程资源，支持在线阅读。', url: 'https://basic.smartedu.cn/' },
        { name: '书香中国 · 全民阅读', desc: '公共数字阅读与阅读推广资源。', url: 'https://www.chineseall.cn/' },
        { name: 'Project Gutenberg', desc: '公共领域外文电子书与经典文学开放阅读。', url: 'https://www.gutenberg.org/' },
        { name: 'OpenStax', desc: '开放许可的高等教育教材，覆盖数学、计算机、理工与经管。', url: 'https://openstax.org/' },
      ],
    },
    {
      title: '期刊与文献', subtitle: '开放获取与公益学术资源',
      items: [
        { name: '国家哲学社会科学文献中心', desc: '免费检索与阅读哲学社会科学期刊论文、古籍等学术资源。', url: 'https://www.ncpssd.org/' },
        { name: '国家科技图书文献中心 NSTL', desc: '国家级科技文献信息服务机构，可检索中外文期刊与会议文献。', url: 'https://www.nstl.gov.cn/' },
        { name: '中国科技论文在线', desc: '教育部主管的开放获取论文发布与检索平台。', url: 'https://www.paper.edu.cn/' },
        { name: '国家图书馆 · 文津搜索', desc: '国家图书馆馆藏目录与数字资源统一检索入口。', url: 'https://www.nlc.cn/' },
        { name: 'DOAJ 开放获取期刊目录', desc: '全球开放获取同行评审期刊与文章检索目录。', url: 'https://doaj.org/' },
        { name: 'arXiv 预印本库', desc: '物理学、数学、计算机科学、统计学等学科的开放预印本论文。', url: 'https://arxiv.org/' },
      ],
    },
    {
      title: '编程与技能学习', subtitle: '教程、文档与动手练习',
      items: [
        { name: 'Python 官方中文文档', desc: 'Python 3 官方教程、标准库与语言参考。', url: 'https://docs.python.org/zh-cn/3/' },
        { name: '廖雪峰的官方网站', desc: 'Python、JavaScript、Git、SQL 等中文入门与进阶教程。', url: 'https://liaoxuefeng.com/' },
        { name: 'freeCodeCamp 中文', desc: '免费编程课程与认证项目，边写代码边完成练习。', url: 'https://www.freecodecamp.org/chinese/' },
        { name: 'Kaggle Learn', desc: '数据科学、Python、机器学习与 SQL 的短课程与练习。', url: 'https://www.kaggle.com/learn' },
        { name: 'GitHub Skills', desc: 'GitHub 官方交互式练习，学习 Git、GitHub Actions 与代码协作。', url: 'https://skills.github.com/' },
      ],
    },
  ];

  async function renderResourcesPage() {
    clearTimer();
    const isTeacher = state.me && state.me.role === 'teacher';
    const header = state.me ? topbar() : `
      <header class="topbar">
        <div class="topbar-inner">
          <div class="brand" id="brand-public">
            <div class="brand-mark">学</div>
            <div>
              <div class="brand-name">学习不通</div>
              <div class="brand-sub">AI Learning Workspace</div>
            </div>
          </div>
          <div class="topbar-spacer"></div>
          <a class="link-btn" href="#/learn">内置课程</a>
          <a class="link-btn" href="#/resources" aria-current="page">资源中心</a>
          <a class="link-btn" href="#/">登录</a>
        </div>
      </header>
      <nav class="obs-mobile-nav res-mobile-nav" aria-label="移动端快捷导航">
        <a href="#/learn">课程中心</a>
        <a href="#/resources" class="active">资源中心</a>
        <a href="#/">登录</a>
      </nav>`;
    const totalResources = RESOURCE_CATEGORIES.reduce((n, c) => n + c.items.length, 0);
    appEl.innerHTML = `
      ${header}
      <main class="page res-page">
        <div class="hero">
          <div>
            <div class="eyebrow">开放资源中心</div>
            <h1>课程资源与学习资料</h1>
            <p class="sub">本班资料在班级页「课程资料」上传与在线预览；这里整理了国内公开课、电子书、期刊与编程学习资源的官方入口，版权内容请走官方平台。</p>
          </div>
          <div class="hero-actions">
            ${!state.me ? `<a class="btn primary" href="#/">登录学习不通 →</a>` : isTeacher ? `<a class="btn primary" href="#/teacher">回到教学首页 →</a>` : `<a class="btn primary" href="#/student">回到学员首页 →</a>`}
          </div>
        </div>
        <div class="res-tools" role="search" aria-label="资源筛选">
          <div class="res-chips" role="tablist" aria-label="资源分类">
            <button type="button" class="res-chip active" data-res-cat="all" role="tab" aria-selected="true">全部资源 <span>${totalResources}</span></button>
            ${RESOURCE_CATEGORIES.map((cat, i) => `<button type="button" class="res-chip" data-res-cat="${i}" role="tab" aria-selected="false">${esc(cat.title)} <span>${cat.items.length}</span></button>`).join('')}
          </div>
          <label class="res-search" for="res-search">
            ${thIcon('search')}
            <input id="res-search" type="search" autocomplete="off" placeholder="搜索公开课、电子书、期刊…" aria-label="搜索开放资源" />
          </label>
        </div>
        <div class="res-count" id="res-count" aria-live="polite">显示 ${totalResources} / ${totalResources} 个官方入口 · 只导航到官方平台，不收录盗版全文</div>
        <div class="res-grid">
          ${RESOURCE_CATEGORIES.map((cat, i) => `<section class="res-section" data-res-category="${i}">
            <div class="res-head"><h2>${esc(cat.title)}</h2><span>${esc(cat.subtitle)}</span></div>
            <div class="res-links">
              ${cat.items.map((x) => `<a class="res-card" href="${esc(x.url)}" target="_blank" rel="noopener" data-res-search="${esc(`${x.name} ${x.desc} ${cat.title} ${cat.subtitle}`.toLowerCase())}"><b>${esc(x.name)} <span>↗</span></b><span>${esc(x.desc)}</span></a>`).join('')}
            </div>
          </section>`).join('')}
        </div>
        <div class="card res-note hidden" id="res-empty"><div class="empty" style="padding:18px 10px"><div class="big empty-mark" aria-hidden="true"></div>没有找到匹配的资源，换个关键词或分类试试</div></div>
        <div class="card res-note"><b>关于班级资料</b><p class="small muted" style="margin-top:6px">课程资料由任课教师在班级页「课堂工具 → 课程资料」上传（PDF / Word / Excel / PPT / 文本 / 图片，单文件 ≤ 10MB）；上传后可生成在线预览与下载入口，学员在班级页直接查看。本站不收录盗版电子书或未授权期刊全文。</p></div>
      </main>`;
    if (state.me) bindTopbar();
    else {
      const b = $('#brand-public');
      if (b) b.addEventListener('click', () => { location.hash = '#/'; });
    }
    const filterResources = () => {
      const q = ($('#res-search')?.value || '').trim().toLowerCase();
      const activeBtn = $('.res-chip.active');
      const active = activeBtn ? activeBtn.dataset.resCat : 'all';
      let visible = 0;
      $$('.res-section', appEl).forEach((sec) => {
        let secVisible = 0;
        $$('.res-card', sec).forEach((card) => {
          const matchQ = !q || (card.dataset.resSearch || '').includes(q);
          const matchCat = active === 'all' || sec.dataset.resCategory === active;
          const show = matchQ && matchCat;
          card.classList.toggle('hidden', !show);
          if (show) { visible += 1; secVisible += 1; }
        });
        sec.classList.toggle('hidden', secVisible === 0);
      });
      const countEl = $('#res-count');
      if (countEl) countEl.textContent = `显示 ${visible} / ${totalResources} 个官方入口 · 只导航到官方平台，不收录盗版全文`;
      const emptyEl = $('#res-empty');
      if (emptyEl) emptyEl.classList.toggle('hidden', visible > 0);
    };
    $$('.res-chip', appEl).forEach((b) => b.addEventListener('click', () => {
      $$('.res-chip', appEl).forEach((x) => { const on = x === b; x.classList.toggle('active', on); x.setAttribute('aria-selected', on ? 'true' : 'false'); });
      filterResources();
    }));
    const resSearch = $('#res-search');
    if (resSearch) {
      resSearch.addEventListener('input', filterResources);
      resSearch.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { resSearch.value = ''; filterResources(); resSearch.blur(); } });
    }
  }

  // ------------------------------------------------------------------ v0.6.0 内置课程中心
  const learnStoreKey = () => `studyflow_builtin_progress_v1_${state.me ? `${state.me.role}_${state.me.id}` : 'guest'}`;
  function readLearnProgress() {
    try { return JSON.parse(localStorage.getItem(learnStoreKey()) || '{}') || {}; } catch { return {}; }
  }
  function writeLearnProgress(all) {
    try { localStorage.setItem(learnStoreKey(), JSON.stringify(all)); } catch { /* 隐私模式下只保留当前页状态 */ }
  }
  const learnIntList = (arr, max = 500) => [...new Set((Array.isArray(arr) ? arr : []).map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i <= max))].sort((a, b) => a - b);
  function normalizeLearnRecord(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const quiz = {};
    if (src.quiz && typeof src.quiz === 'object') {
      for (const [k, v] of Object.entries(src.quiz)) {
        const idx = Number(k);
        if (!Number.isInteger(idx) || idx < 0 || idx > 500) continue;
        if (v && typeof v === 'object') quiz[idx] = { correct: Math.max(0, Number(v.correct) || 0), total: Math.max(0, Number(v.total) || 0) };
        else quiz[idx] = { correct: Math.max(0, Number(v) || 0), total: 0 };
      }
    }
    const last = Number(src.last);
    return { done: learnIntList(src.done), visited: learnIntList(src.visited), quiz, last: Number.isInteger(last) && last >= 0 ? last : null };
  }
  function mergeLearnRecords(a, b) {
    const ra = normalizeLearnRecord(a), rb = normalizeLearnRecord(b);
    const quiz = {};
    for (const k of new Set([...Object.keys(ra.quiz), ...Object.keys(rb.quiz)])) {
      const qa = ra.quiz[k] || { correct: 0, total: 0 }, qb = rb.quiz[k] || { correct: 0, total: 0 };
      quiz[k] = { correct: Math.max(qa.correct, qb.correct), total: Math.max(qa.total, qb.total) };
    }
    return {
      done: learnIntList([...ra.done, ...rb.done]),
      visited: learnIntList([...ra.visited, ...rb.visited]),
      quiz,
      last: rb.last != null ? rb.last : ra.last,
    };
  }
  function syncLearnCourseToServer(courseId) {
    if (!state.me) return;
    const rec = readLearnProgress()[courseId];
    if (!rec) return;
    api('/api/learn/progress', { method: 'POST', body: { courseId, progress: rec } }).catch(() => {});
  }
  async function hydrateLearnProgressFromServer() {
    if (!state.me) return false;
    const key = `${state.me.role}_${state.me.id}`;
    if (state.learnHydratedFor === key) return false;
    state.learnHydratedFor = key;
    try {
      const d = await api('/api/learn/progress');
      const local = readLearnProgress();
      let changed = false;
      for (const [cid, remote] of Object.entries(d.items || {})) {
        const before = normalizeLearnRecord(local[cid]);
        const merged = mergeLearnRecords(before, remote);
        if (JSON.stringify(merged) !== JSON.stringify(before)) { local[cid] = merged; changed = true; }
      }
      if (changed) writeLearnProgress(local);
      return changed;
    } catch { return false; }
  }
  function courseDoneIndexes(course) {
    const all = readLearnProgress();
    const raw = all[course.id] && Array.isArray(all[course.id].done) ? all[course.id].done : [];
    return learnIntList(raw).filter((i) => i < course.lessons.length);
  }
  function courseVisitedIndexes(course) {
    const all = readLearnProgress();
    const raw = all[course.id] && Array.isArray(all[course.id].visited) ? all[course.id].visited : [];
    return learnIntList(raw).filter((i) => i < course.lessons.length);
  }
  function markLessonVisited(courseId, idx) {
    const all = readLearnProgress();
    const rec = normalizeLearnRecord(all[courseId]);
    if (rec.visited.includes(Number(idx))) return;
    rec.visited = [...new Set([...rec.visited, Number(idx)])].sort((a, b) => a - b);
    if (rec.last == null) rec.last = Number(idx);
    all[courseId] = rec;
    writeLearnProgress(all);
    syncLearnCourseToServer(courseId);
  }
  function setLessonDone(courseId, idx, done = true) {
    const all = readLearnProgress();
    const rec = normalizeLearnRecord(all[courseId]);
    const set = new Set(rec.done);
    if (done) { set.add(Number(idx)); rec.visited = [...new Set([...rec.visited, Number(idx)])].sort((a, b) => a - b); }
    else set.delete(Number(idx));
    rec.done = [...set].filter((i) => Number.isInteger(i) && i >= 0).sort((a, b) => a - b);
    rec.last = Number(idx);
    all[courseId] = rec;
    writeLearnProgress(all);
    syncLearnCourseToServer(courseId);
  }
  function setLessonQuiz(courseId, idx, correct, total) {
    const all = readLearnProgress();
    const rec = normalizeLearnRecord(all[courseId]);
    const prev = rec.quiz[idx] || { correct: 0, total: 0 };
    rec.quiz[idx] = { correct: Math.max(prev.correct, Number(correct) || 0), total: Math.max(prev.total, Number(total) || 0) };
    rec.visited = [...new Set([...rec.visited, Number(idx)])].sort((a, b) => a - b);
    all[courseId] = rec;
    writeLearnProgress(all);
    syncLearnCourseToServer(courseId);
  }
  function getCourseGraph(course) {
    if (course.graph && Array.isArray(course.graph.nodes) && course.graph.nodes.length) return course.graph;
    const nodes = course.lessons.map((l, i) => ({ id: `l${i}`, name: l.title, desc: l.intro, lesson: i, row: 0 }));
    const edges = nodes.slice(1).map((n, i) => [`l${i}`, n.id]);
    return { nodes, edges };
  }
  function labsForAnyCourse(course, idx) {
    if (course.id === 'deep-learning') return labsForLesson(idx);
    return labsForMlCourse(course.id, idx);
  }
  function courseLabCards(course) {
    if (course.id === 'deep-learning') return DL_LAB_GROUPS.flatMap((group, li) => group.map((lab) => ({ ...lab, li })));
    const groups = ML_LAB_GROUPS[course.id] || {};
    return Object.entries(groups).flatMap(([li, labs]) => labs.map((lab) => ({ ...lab, li: Number(li) })));
  }
  function courseLabCount(course) {
    return course.id === 'deep-learning' ? DL_TOTAL_LABS : countMlLabs(course.id);
  }
  function lessonNodeState(course, lessonIdx, rec) {
    const lesson = course.lessons[lessonIdx];
    const r = normalizeLearnRecord(rec);
    const done = r.done.includes(lessonIdx);
    const visited = r.visited.includes(lessonIdx);
    const quiz = r.quiz[lessonIdx];
    const quizTotal = lesson && Array.isArray(lesson.quiz) ? lesson.quiz.length : 0;
    if (done && (quizTotal === 0 || (quiz && quiz.correct >= quizTotal))) return 'mastered';
    if (done || visited || (quiz && quiz.correct > 0)) return 'learning';
    return 'todo';
  }
  function courseProgressStats(course, rawRec) {
    const rec = normalizeLearnRecord(rawRec);
    const doneList = rec.done.filter((i) => i < course.lessons.length);
    const visitedList = rec.visited.filter((i) => i < course.lessons.length);
    let quizCorrect = 0, quizTotal = 0;
    const nodeStates = {};
    course.lessons.forEach((l, i) => {
      const total = Array.isArray(l.quiz) ? l.quiz.length : 0;
      quizTotal += total;
      quizCorrect += Math.min(total, rec.quiz[i]?.correct || 0);
    });
    const graph = getCourseGraph(course);
    graph.nodes.forEach((n) => { nodeStates[n.id] = lessonNodeState(course, n.lesson, rec); });
    const masteredNodes = Object.values(nodeStates).filter((x) => x === 'mastered').length;
    const learningNodes = Object.values(nodeStates).filter((x) => x === 'learning').length;
    const started = doneList.length > 0 || visitedList.length > 0 || quizCorrect > 0;
    return {
      rec, done: doneList, visited: visitedList, doneCount: doneList.length,
      totalLessons: course.lessons.length, quizCorrect, quizTotal,
      accuracy: quizTotal ? Math.round((quizCorrect / quizTotal) * 100) : 0,
      nodeStates, masteredNodes, learningNodes, totalNodes: graph.nodes.length, started,
    };
  }
  function renderKatex(expr, displayMode = false) {
    const source = String(expr == null ? '' : expr);
    if (!window.katex) return displayMode ? `$$${esc(source)}$$` : `$${esc(source)}$`;
    try {
      return window.katex.renderToString(source, { throwOnError: false, displayMode: !!displayMode, strict: 'ignore', trust: false });
    } catch {
      return displayMode ? `$$${esc(source)}$$` : `$${esc(source)}$`;
    }
  }
  function learnInline(text) {
    const raw = String(text == null ? '' : text);
    const slots = [];
    const put = (html) => { const i = slots.length; slots.push(html); return `\uE000${i}\uE001`; };
    let work = raw.replace(/`([^`]+)`/g, (_, code) => put(`<code>${esc(code)}</code>`));
    work = work.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr) => put(`<span class="learn-math-block">${renderKatex(expr, true)}</span>`));
    work = work.replace(/\$([^$\n]+?)\$/g, (_, expr) => put(`<span class="learn-math">${renderKatex(expr, false)}</span>`));
    let html = esc(work).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    return html.replace(/\uE000(\d+)\uE001/g, (_, i) => slots[Number(i)] || '');
  }
  // 把任意已渲染 DOM 中尚未处理的 $...$ / $$...$$ 文本节点换成 KaTeX 公式（跳过代码块）
  function renderMathInDom(root) {
    if (!root || !window.katex) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.includes('$')) return NodeFilter.FILTER_REJECT;
        let p = node.parentElement;
        while (p && p !== root) {
          if (p.matches && p.matches('pre,code,.katex,.katex-display,.no-math,script,style,textarea')) return NodeFilter.FILTER_REJECT;
          p = p.parentElement;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach((node) => {
      const text = node.nodeValue || '';
      const re = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
      let m, last = 0, changed = false;
      const frag = document.createDocumentFragment();
      while ((m = re.exec(text))) {
        changed = true;
        if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
        const display = m[1] != null;
        const wrap = document.createElement('span');
        wrap.className = display ? 'sf-math-block' : 'sf-math';
        wrap.innerHTML = renderKatex(display ? m[1] : m[2], display);
        frag.appendChild(wrap);
        last = re.lastIndex;
      }
      if (!changed) return;
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
      if (node.parentNode) node.parentNode.replaceChild(frag, node);
    });
  }
  // ------------------------------------------------------------------ v0.8.0 真实 3D 知识星图辅助
  const STAR_STATUS_LABEL = { mastered: '已掌握', learning: '学习中', todo: '未开始' };
  function getNodeRelations(course, nodeId) {
    const graph = getCourseGraph(course);
    const nameOf = (id) => (graph.nodes.find((n) => n.id === id) || {}).name || id;
    const incoming = (graph.edges || []).filter(([a, b]) => b === nodeId).map(([a]) => ({ id: a, name: nameOf(a), kind: '先修' }));
    const outgoing = (graph.edges || []).filter(([a, b]) => a === nodeId).map(([, b]) => ({ id: b, name: nameOf(b), kind: '后续' }));
    return [...incoming, ...outgoing].slice(0, 5);
  }
  function starNodeDetailHtml(course, node, status, { mode = 'student', classMastery = 0, learnerCount = 0 } = {}) {
    if (!node) return '';
    const rel = getNodeRelations(course, node.id);
    return `<div class="star-detail-head"><span class="star-detail-kicker">第 ${Number(node.lesson) + 1} 课 · ${STAR_STATUS_LABEL[status] || '未开始'}</span><span class="star-state-dot ${status}"></span></div>
      <h2>${esc(node.name)}</h2>
      <p class="star-detail-desc">${esc(node.desc || '')}</p>
      ${mode === 'teacher' ? `<div class="star-mastery-line"><b>${classMastery} / ${learnerCount}</b><span>名参与学员已掌握</span></div>` : ''}
      ${rel.length ? `<div class="star-relations"><span class="star-rel-label">先修 / 关联</span><div class="star-rel-chips">${rel.map((r) => `<button type="button" class="star-rel-chip" data-select-node="${esc(r.id)}"><em>${r.kind}</em>${esc(r.name)}</button>`).join('')}</div></div>` : ''}
      <div class="star-detail-actions">
        <a class="obs-btn primary" href="#/learn/${course.id}/${node.lesson}">进入这一课 →</a>
        ${state.me ? `<button type="button" class="obs-btn ghost" data-node-ai="${esc(node.id)}">问 AI 助教</button>` : ''}
      </div>`;
  }
  function starFallbackNodesHtml(course, statusOf) {
    const graph = getCourseGraph(course);
    return `<div class="star-map-fallback" aria-label="知识节点列表">
      ${graph.nodes.map((n) => {
        const st = statusOf ? statusOf(n) : 'todo';
        return `<button type="button" class="star-fallback-node ${st}" data-fallback-node="${esc(n.id)}"><i></i><span>${esc(n.name)}</span><em>${STAR_STATUS_LABEL[st] || '未开始'}</em></button>`;
      }).join('')}
    </div>`;
  }
  function mountUnifiedStarMap(stageEl, { nodes, edges, statusOf, initialSelectedId, ariaLabel, onSelect }) {
    const mappedNodes = (nodes || []).map((n) => ({ ...n, state: statusOf ? statusOf(n) : (n.state || 'todo') }));
    const mappedEdges = (edges || []).map((e) => (Array.isArray(e) ? [e[0], e[1]] : [e.a ?? e.source, e.b ?? e.target]))
      .filter(([a, b]) => a && b);
    let mountEl = stageEl.querySelector(':scope > .star-3d-mount');
    if (!mountEl) { mountEl = document.createElement('div'); mountEl.className = 'star-3d-mount'; stageEl.prepend(mountEl); }
    return mountTutorConstellation(mountEl, {
      nodes: mappedNodes, edges: mappedEdges, selectedId: initialSelectedId,
      ariaLabel, showChrome: false,
      onSelect: (id) => {
        const node = (nodes || []).find((n) => n.id === id);
        if (node && typeof onSelect === 'function') onSelect(node, statusOf ? statusOf(node) : node.state);
      },
    }).then((ctrl) => {
      if (ctrl.ok) stageEl.classList.add('star-ready', 'star-3d-stage');
      else {
        try { mountEl.remove(); } catch { /* ignore */ }
        stageEl.classList.remove('star-ready', 'star-3d-stage');
      }
      return ctrl;
    });
  }
  function bindStarControls(controlsEl, mapCtrl, nodes = [], stageEl = null) {
    if (!controlsEl) return;
    const autoBtn = $('[data-star-action="autorotate"]', controlsEl);
    const dragBtn = $('[data-star-action="drag"]', controlsEl);
    const viewBtn = $('[data-star-action="view2d"]', controlsEl);
    const syncAutoBtn = () => {
      if (!autoBtn) return;
      const on = !!(mapCtrl && mapCtrl.ok && mapCtrl.getAutoRotate && mapCtrl.getAutoRotate());
      autoBtn.classList.toggle('active', on);
      autoBtn.textContent = on ? '❚❚ 暂停旋转' : '⟳ 自动旋转';
    };
    const syncDragBtn = () => {
      if (!dragBtn) return;
      const on = !!(mapCtrl && mapCtrl.ok && mapCtrl.getDragMode && mapCtrl.getDragMode());
      dragBtn.classList.toggle('active', on);
      dragBtn.textContent = on ? '✥ 退出拖动' : '✥ 拖动节点';
    };
    const set2d = (on) => {
      const active = !!on;
      if (stageEl) {
        stageEl.classList.toggle('star-2d-view', active);
        $$('.star-fallback-node', stageEl).forEach((el) => { el.hidden = false; });
      }
      controlsEl.classList.toggle('is-2d-view', active);
      if (viewBtn) {
        viewBtn.classList.toggle('active', active);
        viewBtn.textContent = active ? '✦ 3D 星图' : '▤ 2D 列表';
      }
      if (active && mapCtrl && mapCtrl.ok) {
        if (mapCtrl.getAutoRotate && mapCtrl.getAutoRotate() && typeof mapCtrl.toggleAutoRotate === 'function') mapCtrl.toggleAutoRotate();
        if (mapCtrl.getDragMode && mapCtrl.getDragMode() && typeof mapCtrl.setDragMode === 'function') mapCtrl.setDragMode(false);
        syncAutoBtn(); syncDragBtn();
      }
      return active;
    };
    syncAutoBtn();
    syncDragBtn();
    // 手机默认 2D 列表：阅读和点选更直接；想转星盘再切回 3D
    if (stageEl && window.matchMedia && window.matchMedia('(max-width: 640px)').matches) set2d(true);
    $$('[data-star-action]', controlsEl).forEach((btn) => btn.addEventListener('click', () => {
      const act = btn.dataset.starAction;
      if (act === 'view2d') {
        const is2d = stageEl ? stageEl.classList.contains('star-2d-view') : controlsEl.classList.contains('is-2d-view');
        const on = set2d(!is2d);
        toast(on ? '已切换为 2D 列表：阅读与点选更直接，随时可切回 3D 星图' : '已切换为 3D 星图：可拖动旋转、缩放与拖动节点', 'ok');
        btn.blur();
        return;
      }
      if (!mapCtrl || !mapCtrl.ok) return;
      if (act === 'autorotate') {
        mapCtrl.toggleAutoRotate();
        syncAutoBtn();
      } else if (act === 'zoom-in') mapCtrl.zoomBy(1.2);
      else if (act === 'zoom-out') mapCtrl.zoomBy(0.84);
      else if (act === 'reset') { mapCtrl.resetView(); btn.blur(); }
      else if (act === 'layout' && typeof mapCtrl.setLayout === 'function') {
        const mode = mapCtrl.setLayout(mapCtrl.getLayout && mapCtrl.getLayout() === 'force' ? 'spiral' : 'force');
        btn.classList.toggle('active', mode === 'force');
        btn.textContent = mode === 'force' ? '✦ 星盘布局' : '✦ 力导向布局';
      } else if (act === 'drag' && typeof mapCtrl.toggleDrag === 'function') {
        const on = mapCtrl.toggleDrag();
        syncDragBtn();
        toast(on ? '已开启拖动节点：按住星体拖到新位置，松手后连线自动更新' : '已退出拖动节点', 'ok');
      }
    }));
    const searchEl = $('[data-star-search]', controlsEl);
    if (searchEl && mapCtrl && mapCtrl.ok && typeof mapCtrl.focusNode === 'function') {
      let searchTimer = 0;
      const runSearch = () => {
        const q = searchEl.value.trim();
        if (!q) {
          if (stageEl && stageEl.classList.contains('star-2d-view')) $$('.star-fallback-node', stageEl).forEach((el) => { el.hidden = false; });
          return;
        }
        if (stageEl && stageEl.classList.contains('star-2d-view')) {
          const low = q.toLowerCase();
          const all = $$('.star-fallback-node', stageEl);
          let first = null; let count = 0;
          all.forEach((el) => {
            const hit = (el.textContent || '').toLowerCase().includes(low);
            el.hidden = !hit;
            if (hit) { count += 1; if (!first) first = el; }
          });
          if (!count) { toast(`没有找到「${q}」相关的知识点`, 'error'); all.forEach((el) => { el.hidden = false; }); return; }
          if (first) first.click();
          toast(`2D 列表已定位并筛选出 ${count} 个知识点`, 'ok');
          return;
        }
        let hits = typeof mapCtrl.searchNodes === 'function' ? mapCtrl.searchNodes(q) : [];
        if (!hits.length) hits = (nodes || []).filter((n) => String(n.name || '').includes(q) || String(n.id || '') === q).map((n) => ({ id: n.id, name: n.name }));
        if (!hits.length) { toast(`没有找到「${q}」相关的知识点`, 'error'); return; }
        mapCtrl.focusNode(hits[0].id);
        toast(`已聚焦知识点「${hits[0].name}」`, 'ok');
      };
      searchEl.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); runSearch(); } });
      searchEl.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { runSearch(); }, 450); });
    }
  }
  function bindStarDetailEvents(container, course, selectById) {
    if (!container || container.dataset.starDetailBound === '1') return;
    container.dataset.starDetailBound = '1';
    container.addEventListener('click', (ev) => {
      const ai = ev.target.closest('[data-node-ai]');
      if (ai) {
        const graph = getCourseGraph(course);
        const node = graph.nodes.find((n) => n.id === ai.dataset.nodeAi);
        if (node) {
          const lesson = course.lessons[node.lesson] || {};
          const rel = getNodeRelations(course, node.id).map((r) => r.name).join('、');
          const isStudent = state.me && state.me.role === 'student';
          try {
            sessionStorage.setItem('studyflow_ai_prefill', isStudent
              ? `我在学习不通的课程「${course.title}」里看知识图谱，想先补知识点「${node.name}」（第 ${Number(node.lesson) + 1} 课：${lesson.title || ''}）。它的说明是：${node.desc || ''}；相关知识点：${rel || '无'}。请当我的 AI 学习导师，从这个知识点开始一步一步引导我，先问我一个问题看看我哪里没懂，先别直接给完整答案。`
              : `我在学习不通的课程「${course.title}」里看知识星图，选中知识点「${node.name}」（第 ${Number(node.lesson) + 1} 课：${lesson.title || ''}，当前${STAR_STATUS_LABEL[lessonNodeState(course, node.lesson, readLearnProgress()[course.id] || {})]}）。它的说明是：${node.desc || ''}；相关知识点：${rel || '无'}。请用通俗的方式讲清这个知识点，并给我 2 道自测题，先别给答案。`);
          } catch { /* ignore */ }
          location.hash = isStudent ? `#/assistant?tutor=1&node=${encodeURIComponent(node.id)}` : '#/assistant';
        }
        return;
      }
      const relBtn = ev.target.closest('[data-select-node]');
      if (relBtn) { ev.preventDefault(); selectById(relBtn.dataset.selectNode); }
    });
  }
  function renderLearnNodeChips(course, lesson, idx) {
    const graph = getCourseGraph(course);
    const ids = Array.isArray(lesson.knowledgePoints) ? lesson.knowledgePoints : [];
    const nodes = graph.nodes.filter((n) => ids.includes(n.id));
    if (!nodes.length) return '';
    const rec = readLearnProgress()[course.id] || {};
    return `<div class="learn-node-chips" aria-label="本节知识点">
      ${nodes.map((n) => {
        const st = lessonNodeState(course, n.lesson, rec);
        const label = st === 'mastered' ? '已掌握' : st === 'learning' ? '学习中' : '待学习';
        return `<a class="learn-node-chip ${st}" href="#/learn/${course.id}" title="${esc(n.desc || '')}"><span class="chip-dot"></span>${esc(n.name)}<em>${label}</em></a>`;
      }).join('')}
    </div>`;
  }
  function renderLearnToolChips(course, lesson) {
    const tools = Array.isArray(lesson.tools) ? lesson.tools : [];
    if (!tools.length) return '';
    return `<div class="learn-tool-chips" aria-label="本课工具">
      <span>本课工具</span>${tools.map((t) => `<span class="learn-tool-chip">${esc(t)}</span>`).join('')}
      ${course.id === 'deep-learning' ? `<a class="learn-tool-chip is-link" href="#/learn/${course.id}/toolbox">工具箱全部工具 →</a>` : ''}
    </div>`;
  }
  function learnPublicHeader() {
    return `<header class="topbar">
      <div class="topbar-inner">
        <div class="brand" id="brand-public">
          <div class="brand-mark">学</div>
          <div><div class="brand-name">学习不通</div><div class="brand-sub">AI Learning Workspace</div></div>
        </div>
        <div class="topbar-spacer"></div>
        <a class="link-btn" href="#/learn" aria-current="page">课程中心</a>
        <a class="link-btn" href="#/resources">资源中心</a>
        <button type="button" class="link-btn obs-theme-toggle" id="obs-theme-toggle" aria-label="切换日间 / 夜间主题">${obsThemeToggleLabel()}</button>
        <a class="link-btn" href="#/">登录</a>
      </div>
    </header>
    <nav class="obs-mobile-nav" aria-label="移动端快捷导航">
      <a href="#/learn" class="active">课程中心</a>
      <a href="#/resources">资源中心</a>
      <a href="#/">登录</a>
    </nav>`;
  }
  function learnHeader() { return state.me ? topbar() : learnPublicHeader(); }
  function openGlossaryDrawer() {
    const old = document.getElementById('glossary-drawer');
    if (old) old.remove();
    const wrap = document.createElement('div');
    wrap.id = 'glossary-drawer';
    wrap.className = 'glossary-backdrop';
    wrap.innerHTML = `<aside class="glossary-drawer" role="dialog" aria-modal="true" aria-label="深度学习术语表与公式速查">
      <div class="glossary-head"><div><div class="obs-eyebrow">深度学习工具箱 · 术语速查</div><h2>术语表与公式速查</h2></div><button type="button" class="glossary-close" aria-label="关闭术语表">✕</button></div>
      <div class="glossary-search"><input type="search" id="glossary-search" placeholder="搜索术语、公式或关键词，例如：过拟合 / Softmax / LSTM" aria-label="搜索术语表" /></div>
      <div class="glossary-meta" id="glossary-meta">共 ${GLOSSARY.length} 条术语</div>
      <div class="glossary-list" id="glossary-list"></div>
    </aside>`;
    document.body.appendChild(wrap);
    const list = wrap.querySelector('#glossary-list');
    const meta = wrap.querySelector('#glossary-meta');
    const input = wrap.querySelector('#glossary-search');
    const renderList = () => {
      const items = searchGlossary(input.value);
      meta.textContent = input.value.trim() ? `找到 ${items.length} 条相关术语` : `共 ${GLOSSARY.length} 条术语`;
      list.innerHTML = items.length ? items.map(([name, desc, formula]) => `<div class="glossary-item"><b>${esc(name)}</b>${formula ? `<code>${esc(formula)}</code>` : ''}<p>${esc(desc)}</p></div>`).join('') : '<div class="glossary-empty">没有找到相关术语，试试更短的关键词。</div>';
    };
    const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    wrap.querySelector('.glossary-close').addEventListener('click', close);
    input.addEventListener('input', renderList);
    document.addEventListener('keydown', onKey);
    renderList();
    setTimeout(() => { try { input.focus(); } catch { /* ignore */ } }, 40);
  }
  function bindLearnHeader() {
    if (state.me) { bindTopbar(); return; }
    const b = $('#brand-public');
    if (b) b.addEventListener('click', () => { location.hash = '#/'; });
    const themeBtn = $('#obs-theme-toggle');
    if (themeBtn) themeBtn.addEventListener('click', toggleObsTheme);
  }
  function renderLearnHome() {
    disposeTutor3d();
    disposeDeepToolbox();
    setObsTheme(true);
    const totalLessons = BUILTIN_COURSES.reduce((n, c) => n + c.lessons.length, 0);
    const doneTotal = BUILTIN_COURSES.reduce((n, c) => n + courseDoneIndexes(c).length, 0);
    const isTeacher = state.me && state.me.role === 'teacher';
    const deep = BUILTIN_COURSES.find((c) => c.id === 'deep-learning') || BUILTIN_COURSES[0];
    const deepDone = courseDoneIndexes(deep).length;
    appEl.innerHTML = `
      ${learnHeader()}
      <main class="page obs-page obs-learn-page">
        <section class="obs-learn-hero">
          <div class="obs-hero-copy">
            <div class="obs-eyebrow">学习不通 · 知识图谱课程中心</div>
            <h1>深度学习核心课<br><span>从感知机到 Transformer</span></h1>
            <p class="obs-sub">以深度学习 7 节核心课、15 个知识点为主线：从感知机、反向传播到 CNN、Transformer 与 PyTorch 实战；再沿《机器学习基础》《数据科学实战》两门各 7 节的 2D 互动课，把线性回归、K-Means、数据清洗与 A/B 检验真正动手做一遍。每节配可交互实验、可运行代码与即时自测；知识星图支持 2D 列表 / 3D 星盘切换，学完点亮你的星图。</p>
            <div class="obs-hero-meta"><span>6 门原创课程</span><b>·</b><span>${totalLessons} 节</span><b>·</b><span>${DL_TOTAL_LABS + countMlLabs('ml-basics') + countMlLabs('data-science')} 个 2D 交互实验</span><b>·</b><span>4 个工具箱工具</span></div>
            <div class="obs-hero-actions">
              <a class="obs-btn primary lg" href="#/learn/${deep.id}">进入知识星图 →</a>
              <a class="obs-btn ghost lg" href="#/learn/${deep.id}/0">开始第 1 课 →</a>
              ${state.me ? `<a class="obs-btn text" href="#/analysis">${isTeacher ? '班级学习分析' : '我的学习分析'} →</a>` : ''}
            </div>
          </div>
          <div class="obs-hero-visual">
            <div class="learn-hero-figure" data-learn-hero-2d>
              <svg class="learn-hero-svg" viewBox="0 0 460 252" role="img" aria-label="2D 神经网络示意图：输入层 3 个节点、隐藏层 4 个节点、输出层 2 个节点，表示从输入到输出的学习路径">
                <g class="lh-edges" aria-hidden="true">
                  <path d="M78 64 L210 42"/><path d="M78 64 L210 97"/><path d="M78 64 L210 152"/><path d="M78 64 L210 207"/>
                  <path d="M78 126 L210 42"/><path d="M78 126 L210 97"/><path d="M78 126 L210 152"/><path d="M78 126 L210 207"/>
                  <path d="M78 188 L210 42"/><path d="M78 188 L210 97"/><path d="M78 188 L210 152"/><path d="M78 188 L210 207"/>
                  <path d="M210 42 L352 98"/><path d="M210 42 L352 166"/><path d="M210 97 L352 98"/><path d="M210 97 L352 166"/>
                  <path d="M210 152 L352 98"/><path d="M210 152 L352 166"/><path d="M210 207 L352 98"/><path d="M210 207 L352 166"/>
                  <path class="is-path" d="M78 126 L210 97 L352 166"/>
                </g>
                <g class="lh-nodes" aria-hidden="true">
                  <circle cx="78" cy="64" r="10"/><circle cx="78" cy="126" r="10"/><circle cx="78" cy="188" r="10"/>
                  <circle cx="210" cy="42" r="10"/><circle cx="210" cy="97" r="10"/><circle cx="210" cy="152" r="10"/><circle cx="210" cy="207" r="10"/>
                  <circle class="is-output" cx="352" cy="98" r="11"/><circle class="is-output" cx="352" cy="166" r="11"/>
                </g>
                <g class="lh-labels" aria-hidden="true">
                  <text x="78" y="232" text-anchor="middle">输入层</text>
                  <text x="210" y="232" text-anchor="middle">隐藏层</text>
                  <text x="352" y="232" text-anchor="middle">输出层</text>
                  <text class="lh-note" x="20" y="22">前向传播 · 2D 示意</text>
                </g>
              </svg>
              <div class="learn-hero-steps" aria-label="学习路径：读一节、动手实验、自测巩固">
                <span><b>1</b>读一节</span><i>→</i><span><b>2</b>动手实验</span><i>→</i><span><b>3</b>自测巩固</span>
              </div>
            </div>
            <div class="learn-hero-caption"><span></span>2D 学习路径 · 知识星图支持 2D 列表 / 3D 星盘切换</div>
          </div>
        </section>
        <div class="obs-course-layout">
          <section class="obs-course-list obs-glass">
            <div class="obs-section-head">
              <div><div class="obs-eyebrow">课程中心</div><h2>我的课程</h2></div>
              <span class="obs-count">${BUILTIN_COURSES.length} 门原创课程 · ${totalLessons} 节</span>
            </div>
            <div class="obs-course-rows">
              ${BUILTIN_COURSES.map((c, ci) => {
                const done = courseDoneIndexes(c).length;
                const pct = Math.round((done / c.lessons.length) * 100);
                return `<a class="obs-course-row${c.featured ? ' featured' : ''}" href="#/learn/${c.id}">
                  <span class="obs-course-orb tone-${ci % 3}"><i></i></span>
                  <span class="obs-course-main">
                    <b>${esc(c.title)}${c.featured ? '<em>核心课程</em>' : ''}</b>
                    <small>${c.graph ? `${c.lessons.length} 节 · ${c.graph.nodes.length} 个知识点 · ${courseLabCount(c)} 个交互可视化 · ${c.graph.edges.length} 条知识连线` : `${esc(c.tag)} · ${c.lessons.length} 节 · 约 ${c.minutes} 分钟`}</small>
                    <span class="obs-course-progress"><span class="bar"><i style="width:${pct}%"></i></span><em>${done} / ${c.lessons.length} 节</em></span>
                  </span>
                  <span class="obs-course-go">${done ? '继续 →' : '开始 →'}</span>
                </a>`;
              }).join('')}
            </div>
          </section>
          <aside class="obs-side-stack">
            <section class="obs-ai-panel obs-glass">
              <div class="obs-ai-head"><span class="obs-ai-seal">导</span><div><div class="obs-eyebrow">AI 学习导师</div><h2>一步步带你补漏</h2></div></div>
              <p>AI 导师会先看你的知识图谱和真实掌握情况，再按老师配置的带学方式，一次一小步陪你查漏补缺。</p>
              <div class="obs-ai-actions">
                <button type="button" class="obs-btn ghost" id="obs-ai-plan">从薄弱点开始带学 →</button>
                <button type="button" class="obs-btn ghost" id="obs-ai-weak">检查我的薄弱点 →</button>
              </div>
            </section>
            <section class="obs-progress-summary obs-glass">
              <div class="obs-eyebrow">学习进度</div>
              <div class="obs-summary-num"><b>${doneTotal}</b><span>/ ${totalLessons} 节已学完</span></div>
              <p>${state.me ? '进度已同步云端，可在学习分析里查看知识图谱掌握情况。' : '游客也能直接学；登录后进度同步云端，并可生成个人学习分析。'}</p>
              ${state.me ? `<a class="obs-btn text" href="#/analysis">打开${isTeacher ? '班级' : '我的'}学习分析 →</a>` : `<a class="obs-btn text" href="#/">登录学习不通 →</a>`}
            </section>
          </aside>
        </div>
      </main>`;
    bindLearnHeader();
    const plan = $('#obs-ai-plan');
    if (plan) plan.addEventListener('click', () => {
      const isStudent = state.me && state.me.role === 'student';
      try {
        sessionStorage.setItem('studyflow_ai_prefill', isStudent
          ? '请结合我的知识图谱和掌握情况，先判断我当前卡在哪里，然后从最薄弱的知识点开始一步一步带我学；每次只讲一小步或问一个问题，先别一次讲完。'
          : '请帮我安排学习不通的深度学习核心课学习顺序，按 7 节课和 15 个知识点规划每天 20 分钟的节奏，并告诉我每个阶段怎么自测。');
      } catch { /* ignore */ }
      location.hash = isStudent ? '#/assistant?tutor=1' : '#/assistant';
    });
    const weak = $('#obs-ai-weak');
    if (weak) weak.addEventListener('click', () => {
      const isStudent = state.me && state.me.role === 'student';
      try {
        sessionStorage.setItem('studyflow_ai_prefill', isStudent
          ? '请先检查我在学习不通的深度学习核心课学习进度和知识图谱，告诉我最该补的 3 个薄弱知识点，然后从第一个薄弱点开始一步一步带我补。'
          : '请检查我在学习不通的深度学习核心课学习进度，告诉我最该补的 3 个薄弱知识点和下一步学习建议。');
      } catch { /* ignore */ }
      location.hash = isStudent ? '#/assistant?tutor=1' : '#/assistant';
    });
  }
  function renderLearnCourse(course) {
    disposeTutor3d();
    disposeDeepToolbox();
    setObsTheme(true);
    const done = courseDoneIndexes(course);
    const doneSet = new Set(done);
    const rec = readLearnProgress()[course.id] || {};
    const stats = courseProgressStats(course, rec);
    const graph = getCourseGraph(course);
    const hasGraph = !!course.graph;
    const statusOf = (n) => lessonNodeState(course, n.lesson, rec);
    const nextIdx = course.lessons.findIndex((_, i) => !doneSet.has(i));
    const startIdx = nextIdx >= 0 ? nextIdx : 0;
    const startNode = graph.nodes.find((n) => n.lesson === startIdx) || graph.nodes[0];
    appEl.innerHTML = `
      ${learnHeader()}
      <main class="page obs-page obs-course-page">
        <a class="obs-back" href="#/learn">← 返回课程中心</a>
        <header class="obs-course-head">
          <div>
            <div class="obs-eyebrow">${esc(course.tag)} · ${esc(course.level)} · 约 ${course.minutes} 分钟</div>
            <h1>${esc(course.title)}</h1>
            <p class="obs-sub">${esc(course.subtitle)}</p>
            ${course.id === 'deep-learning' ? `<div class="obs-hero-meta obs-course-meta"><span>7 节核心课</span><b>·</b><span>15 个知识点</span><b>·</b><span>${DL_TOTAL_LABS} 个交互可视化</span><b>·</b><span>4 个工具箱工具</span></div>` : (course.graph ? `<div class="obs-hero-meta obs-course-meta"><span>${course.lessons.length} 节互动课</span><b>·</b><span>${graph.nodes.length} 个知识点</span><b>·</b><span>${courseLabCount(course)} 个交互可视化</span></div>` : '')}
          </div>
          <div class="obs-course-actions">
            <a class="obs-btn primary" id="learn-continue-btn" href="#/learn/${course.id}/${startIdx}">${done.length ? '继续学习 →' : '从第一课开始 →'}</a>
            ${course.id === 'deep-learning' ? `<a class="obs-btn ghost" id="learn-toolbox-jump" href="#/learn/${course.id}/toolbox">深度学习工具箱 →</a>` : ''}
            ${state.me ? `<a class="obs-btn ghost" href="#/analysis">${state.me.role === 'teacher' ? '班级学习分析' : '我的学习分析'} →</a>` : ''}
          </div>
        </header>
        ${hasGraph ? `
        <section class="star-universe" id="learn-graph" aria-label="知识星图">
          <aside class="obs-glass star-left-card">
            <div class="obs-eyebrow">知识星图</div>
            <h2>${esc(course.tag)}</h2>
            <div class="star-stats">
              <div><b>${stats.doneCount}<small> / ${stats.totalLessons}</small></b><span>课时已学完</span></div>
              <div><b>${stats.masteredNodes}<small> / ${stats.totalNodes}</small></b><span>知识点已掌握</span></div>
              <div><b>${stats.quizCorrect > 0 ? `${stats.accuracy}<small>%</small>` : '—'}</b><span>自测正确率</span></div>
            </div>
            <div class="star-legend"><span><i class="star-key mastered"></i>已掌握</span><span><i class="star-key learning"></i>学习中</span><span><i class="star-key todo"></i>未开始</span></div>
            <p class="star-left-note">学完课时并答对自测，节点会点亮为“已掌握”。点击星图中的节点查看知识点。</p>
            ${state.me ? `<a class="obs-btn ghost small" href="#/analysis">查看${state.me.role === 'teacher' ? '班级' : '我的'}学习分析 →</a>` : `<a class="obs-btn ghost small" href="#/">登录后同步学习分析 →</a>`}
          </aside>
          <div class="star-map-stage" id="course-star-map">
            ${starFallbackNodesHtml(course, statusOf)}
          </div>
          <aside class="obs-glass star-detail-card" id="course-node-detail">${starNodeDetailHtml(course, startNode, statusOf(startNode), { mode: 'student' })}</aside>
        </section>
        <div class="star-controls" id="course-star-controls">
          <button type="button" data-star-action="autorotate">⟳ 自动旋转</button>
          <button type="button" data-star-action="zoom-in">＋ 放大</button>
          <button type="button" data-star-action="zoom-out">－ 缩小</button>
          <button type="button" data-star-action="reset">⌖ 重置视角</button>
          <button type="button" data-star-action="layout">✦ 力导向布局</button>
          <button type="button" data-star-action="drag">✥ 拖动节点</button>
          <button type="button" data-star-action="view2d">▤ 2D 列表</button>
          <label class="star-search"><input type="search" data-star-search placeholder="搜索知识点并聚焦" aria-label="搜索知识点并聚焦" /></label>
        </div>
        <p class="star-hint">拖动旋转 · 滚轮 / 双指缩放 · 点击节点查看知识点 · 共 ${graph.nodes.length} 个知识点 / ${(graph.edges || []).length} 条先修关联</p>` : ''}
        ${courseLabCards(course).length ? `<section class="obs-viz-strip-section" id="learn-viz-strip">
          <div class="obs-section-head">
            <div><div class="obs-eyebrow">交互可视化实验室</div><h2>${courseLabCount(course)} 个可以动手拖的 2D 实验</h2></div>
            <span class="obs-count">每节课内嵌 · 点卡片直达对应课时</span>
          </div>
          <div class="obs-viz-strip">
            ${courseLabCards(course).map((lab, i) => `<a class="obs-viz-card obs-glass" href="#/learn/${course.id}/${lab.li}">
              <span class="obs-viz-num">${String(i + 1).padStart(2, '0')}</span>
              <b>${esc(lab.title)}</b>
              <small>${esc(lab.short)}</small>
              <em>第 ${lab.li + 1} 课 · 去实验室 →</em>
            </a>`).join('')}
          </div>
        </section>` : ''}
        ${course.id === 'deep-learning' ? `<section class="obs-toolbox-card obs-glass" id="learn-toolbox-card" aria-label="深度学习工具箱">
          <div class="obs-toolbox-copy">
            <div class="obs-eyebrow">课程配套工具箱</div>
            <h2>把环境、调试和部署工具一次补齐</h2>
            <p>4 个站内工具直接动手：MLP 训练场、层形状与参数量、训练显存估算、10 件常用工具速查。全部在浏览器本地运行，不上传数据。</p>
            <div class="obs-toolbox-pills"><span>MLP 二分类训练场</span><span>层形状 / 参数量</span><span>显存估算</span><span>10 件工具速查</span></div>
          </div>
          <a class="obs-btn primary" href="#/learn/${course.id}/toolbox">打开深度学习工具箱 →</a>
        </section>` : ''}
        <section class="obs-lesson-section">
          <div class="obs-section-head">
            <div><div class="obs-eyebrow">课程目录</div><h2>${course.lessons.length} 节核心内容</h2></div>
            <span class="obs-count">${done.length} / ${course.lessons.length} 已学完</span>
          </div>
          <div class="obs-lesson-list">
            ${course.lessons.map((l, i) => `<a class="obs-lesson-row${doneSet.has(i) ? ' done' : ''}" href="#/learn/${course.id}/${i}">
              <span class="obs-lesson-num">${doneSet.has(i) ? '✓' : pad(i + 1)}</span>
              <span class="obs-lesson-main"><b>第 ${i + 1} 课 · ${esc(l.title)}${labsForAnyCourse(course, i).length ? '<em class="obs-lab-tag">交互实验</em>' : ''}</b><small>${esc(l.intro)}</small></span>
              <span class="obs-lesson-meta">${l.minutes} 分钟${doneSet.has(i) ? ' · 已学完' : ''} <i>→</i></span>
            </a>`).join('')}
          </div>
        </section>
        <section class="obs-course-foot obs-glass">
          <div><div class="obs-eyebrow">想换个方式学？</div><h2>让 AI 助教陪你把这门课学明白</h2></div>
          ${state.me ? `<button type="button" class="obs-btn ghost" id="learn-course-ask">${state.me.role === 'student' ? '让 AI 导师带我查漏补缺 →' : '让 AI 助教规划学习顺序 →'}</button>` : `<a class="obs-btn ghost" href="#/">登录后让 AI 导师带我学 →</a>`}
        </section>
      </main>`;
    bindLearnHeader();
    if (hasGraph) {
      const stageEl = $('#course-star-map');
      const detailEl = $('#course-node-detail');
      const controlsEl = $('#course-star-controls');
      let mapCtrl = null;
      const updateDetail = (node) => {
        if (!node) return;
        detailEl.innerHTML = starNodeDetailHtml(course, node, statusOf(node), { mode: 'student' });
      };
      const selectById = (id) => {
        const node = graph.nodes.find((n) => n.id === id);
        if (!node) return;
        $$('.star-fallback-node', stageEl).forEach((b) => b.classList.toggle('selected', b.dataset.fallbackNode === id));
        if (mapCtrl && mapCtrl.ok) mapCtrl.selectSilent(id);
        updateDetail(node);
      };
      bindStarDetailEvents(detailEl, course, selectById);
      stageEl.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-fallback-node]');
        if (b) selectById(b.dataset.fallbackNode);
      });
      mountUnifiedStarMap(stageEl, {
        nodes: graph.nodes, edges: graph.edges, statusOf, initialSelectedId: startNode.id,
        ariaLabel: `${course.title} 三维知识星图，可拖动旋转、缩放、点击知识点`,
        onSelect: (node) => updateDetail(node),
      }).then((ctrl) => {
        mapCtrl = ctrl;
        stageEl._starCtrl = ctrl;
        if (!ctrl.ok) {
          stageEl.classList.add('star-fallback-on');
          if (controlsEl) controlsEl.classList.add('hidden');
          $$('.star-fallback-node', stageEl).forEach((b) => b.classList.toggle('selected', b.dataset.fallbackNode === startNode.id));
        }
        bindStarControls(controlsEl, ctrl, graph.nodes, stageEl);
      });
    }
    const ask = $('#learn-course-ask');
    if (ask) ask.addEventListener('click', () => {
      const isStudent = state.me && state.me.role === 'student';
      try {
        sessionStorage.setItem('studyflow_ai_prefill', isStudent
          ? `我在学内置课程「${course.title}」。请当我的 AI 学习导师，结合我的知识图谱和掌握情况找出最该补的知识点，并从第一个薄弱点开始一步一步带我学，先别一次讲完。`
          : `请帮我安排内置课程「${course.title}」的学习顺序，并告诉我每天 20 分钟该怎么学。`);
      } catch { /* ignore */ }
      location.hash = isStudent ? `#/assistant?tutor=1&course=${encodeURIComponent(course.id)}` : '#/assistant';
    });
  }
  function renderLearnLesson(course, idx) {
    const lesson = course.lessons[idx];
    if (!lesson) return renderLearnCourse(course);
    disposeDeepViz();
    disposeMlViz();
    disposeDeepToolbox();
    setObsTheme(true);
    markLessonVisited(course.id, idx);
    const done = courseDoneIndexes(course);
    const doneSet = new Set(done);
    const isDone = doneSet.has(idx);
    const prevIdx = idx > 0 ? idx - 1 : null;
    const nextIdx = idx < course.lessons.length - 1 ? idx + 1 : null;
    const pct = Math.round((done.length / course.lessons.length) * 100);
    const lessonLabs = labsForAnyCourse(course, idx);
    const activeLab = lessonLabs.find((l) => l.key === state.dlLabKey) || lessonLabs[0] || null;
    appEl.innerHTML = `
      ${learnHeader()}
      <main class="page learn-page learn-reader-page obs-page obs-reader-page">
        <div class="learn-crumb"><a class="obs-back" href="#/learn/${course.id}">← 课程知识星图 · ${esc(course.title)}</a><span>第 ${idx + 1} / ${course.lessons.length} 课</span></div>
        <div class="learn-progress-line"><div class="bar"><i style="width:${pct}%"></i></div><span>${done.length} / ${course.lessons.length} 已学完</span></div>
        <header class="learn-reader-head" data-learn-anchor="intro">
          <div class="obs-eyebrow">第 ${idx + 1} 课 · 约 ${lesson.minutes} 分钟</div>
          <h1>${esc(lesson.title)}</h1>
          <p class="sub">${learnInline(lesson.intro)}</p>
          ${renderLearnNodeChips(course, lesson, idx)}
          ${renderLearnToolChips(course, lesson)}
        </header>
        ${activeLab ? `<section class="obs-glass dl-viz-section" id="lesson-viz" aria-label="本节交互实验室">
          <div class="dl-viz-head">
            <div><div class="obs-eyebrow">本节交互实验室 · 0${idx + 1}</div><h2 data-dl-lab-title>${esc(activeLab.title)}</h2><p data-dl-lab-hint>${esc(activeLab.hint)}</p></div>
            <span class="dl-viz-badge">2D 交互${lessonLabs.length > 1 ? ` · ${lessonLabs.length} 个实验` : ''}</span>
          </div>
          ${lessonLabs.length > 1 ? `<div class="dl-lab-tabs" role="tablist" aria-label="本节 2D 实验室">${lessonLabs.map((l) => `<button type="button" role="tab" class="dl-lab-tab${l.key === activeLab.key ? ' active' : ''}" aria-selected="${l.key === activeLab.key}" data-dl-lab="${l.key}"><b>${esc(l.title)}</b><small>${esc(l.short)}</small></button>`).join('')}</div>` : ''}
          <div class="dl-viz-slot" data-dl-viz="${idx}" data-dl-lab-active="${activeLab.key}"></div>
        </section>` : ''}
        <article class="learn-article">
          ${lesson.sections.map((sec, si) => `<section class="learn-section" data-learn-anchor="sec-${si}">
            <h2>${esc(sec.heading)}</h2>
            ${(sec.paragraphs || []).map((p) => `<p>${learnInline(p)}</p>`).join('')}
            ${sec.bullets && sec.bullets.length ? `<ul>${sec.bullets.map((b) => `<li>${learnInline(b)}</li>`).join('')}</ul>` : ''}
            ${sec.code ? `<div class="learn-code"><div class="learn-code-head"><span>${esc(sec.codeLabel || '示例代码')}</span><div class="learn-code-actions"><button type="button" data-learn-copy="${esc(sec.code)}">复制代码</button><button type="button" class="learn-run-btn" data-learn-run="${esc(sec.code)}" data-learn-lang="${esc(sec.lang || 'python')}">▶ 运行代码</button></div></div><pre><code>${esc(sec.code)}</code></pre></div>` : ''}
            ${sec.note ? `<div class="learn-note">${learnInline(sec.note)}</div>` : ''}
          </section>`).join('')}
        </article>
        <section class="learn-teacher-blocks obs-glass" id="lesson-teacher-blocks" data-learn-anchor="teacher-blocks" aria-label="教师补充课程块" hidden></section>
        ${course.id === 'deep-learning' && idx === 5 ? `<section class="card nb-section obs-glass" id="lesson-notebook" data-learn-anchor="notebook" aria-label="Notebook 多单元格实验">
          <div data-notebook-slot></div>
        </section>` : ''}
        <section class="card learn-keypoints obs-glass" data-learn-anchor="keypoints">
          <div class="obs-eyebrow">这一节记住三件事</div>
          <ul>${lesson.keyPoints.map((k) => `<li>${learnInline(k)}</li>`).join('')}</ul>
        </section>
        <section class="learn-quiz" aria-label="随堂自测" data-learn-anchor="quiz">
          <div class="learn-quiz-head"><div><div class="obs-eyebrow">随堂自测</div><h2>先想一想，再点选项</h2></div><span class="learn-quiz-hint" id="learn-quiz-state">共 ${lesson.quiz.length} 题 · 答错有选项提示</span></div>
          ${lesson.quiz.map((q, qi) => `<div class="card learn-quiz-card obs-glass" data-quiz-card="${qi}">
            <div class="learn-quiz-q"><span>${qi + 1}</span><b>${learnInline(q.q)}</b></div>
            <div class="learn-quiz-options">${q.options.map((opt, oi) => `<button type="button" class="learn-option" data-quiz-opt="${oi}">${String.fromCharCode(65 + oi)}. ${learnInline(opt)}</button>`).join('')}</div>
            ${Array.isArray(q.hints) && q.hints.length ? `<div class="learn-quiz-hint-row"><button type="button" class="link-btn learn-quiz-hintbtn" data-quiz-hint>💡 给一个提示（0/${q.hints.length}）</button><div class="learn-quiz-hints" data-quiz-hints hidden></div></div>` : ''}
            <div class="learn-quiz-explain" hidden></div>
          </div>`).join('')}
        </section>
        <div class="learn-reader-actions">
          <div class="learn-reader-nav">
            ${prevIdx == null ? '<span></span>' : `<a class="obs-btn ghost" href="#/learn/${course.id}/${prevIdx}">← 上一节</a>`}
            ${nextIdx == null ? '' : `<a class="obs-btn ghost" href="#/learn/${course.id}/${nextIdx}">下一节 →</a>`}
          </div>
          <div class="learn-reader-main-actions">
            <button type="button" class="obs-btn ghost" data-open-glossary>📖 术语表 / 公式速查</button>
            ${state.me ? `<button type="button" class="obs-btn ghost" id="learn-ask-btn">${state.me.role === 'student' ? '让 AI 导师带我这课 →' : '问 AI 助教这一课 →'}</button>` : `<a class="obs-btn ghost" href="#/">登录后让 AI 导师带学 →</a>`}
            <button type="button" class="obs-btn primary${isDone ? ' is-done' : ''}" id="learn-complete-btn" data-lesson-idx="${idx}">${isDone ? '✓ 已学完（点击可取消）' : `学完这一节${nextIdx == null ? '，完成本课' : ''} →`}</button>
          </div>
        </div>
      </main>`;
    bindLearnHeader();
    $$('[data-open-glossary]', appEl).forEach((b) => b.addEventListener('click', openGlossaryDrawer));
    renderMathInDom(appEl);
    highlightCodeIn(appEl);
    const notebookSlot = $('[data-notebook-slot]', appEl);
    if (notebookSlot) {
      mountNotebookLab(notebookSlot, {
        storageKey: `studyflow.notebook.${course.id}.${idx}`,
        runCode: (payload) => api('/api/learn/run-code', { method: 'POST', body: payload }),
        authed: !!state.me,
        toast,
      });
    }
    // v0.23.0：教师课程块（按课程 + 课时发布），异步插入课时页，不阻塞正文渲染
    const teacherBlocksSlot = $('[data-learn-anchor="teacher-blocks"]', appEl);
    if (teacherBlocksSlot) {
      api(`/api/learn/course-blocks/${encodeURIComponent(course.id)}/${idx}`).then((res) => {
        const blocks = Array.isArray(res && res.blocks) ? res.blocks : [];
        if (!blocks.length || !teacherBlocksSlot.isConnected) { teacherBlocksSlot.hidden = true; return; }
        teacherBlocksSlot.hidden = false;
        teacherBlocksSlot.innerHTML = `<div class="ltb-head"><div><div class="obs-eyebrow">教师补充 · 课程块</div><h2>${esc(course.lessons[idx]?.title || '')} · 教师补充内容</h2></div><span class="ltb-version">第 ${Number(res.versionNo) || 1} 版</span></div>
          <div class="ltb-blocks">${blocks.map((b) => {
            if (b.type === 'heading') return `<h3 class="ltb-heading">${learnInline(b.text || '')}</h3>`;
            if (b.type === 'bullets') return `<ul class="ltb-bullets">${(b.items || []).map((x) => `<li>${learnInline(x)}</li>`).join('')}</ul>`;
            if (b.type === 'tip') return `<div class="learn-note ltb-tip">${learnInline(b.text || '')}</div>`;
            if (b.type === 'quiz') return `<div class="ltb-quiz" data-ltb-quiz data-answer="${Math.max(0, Number(b.answer) || 0)}"><div class="ltb-quiz-q"><span class="ltb-quiz-badge">随堂小测</span><span>${learnInline(b.question || '')}</span></div><div class="ltb-quiz-options">${(b.options || []).map((opt, oi) => `<button type="button" class="ltb-quiz-opt" data-ltb-opt="${oi}"><i>${String.fromCharCode(65 + oi)}</i><span>${learnInline(opt)}</span></button>`).join('')}</div><div class="ltb-quiz-explain" hidden>${b.explain ? `<b>解析：</b>${learnInline(b.explain)}` : ''}</div></div>`;
            if (b.type === 'image') return `<figure class="ltb-image"><img src="${esc(b.url || '')}" alt="${esc(b.alt || '')}" loading="lazy" />${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ''}</figure>`;
            if (b.type === 'link') return `<div class="ltb-link" data-ltb-link="${esc(b.url || '')}"><div><b>${esc(b.label || '课程资料链接')}</b>${b.desc ? `<small>${esc(b.desc)}</small>` : ''}</div><a class="obs-btn ghost" href="${esc(b.url || '#')}" target="_blank" rel="noopener noreferrer">打开链接 ↗</a><button type="button" class="link-btn" data-copy-link="${esc(b.url || '')}">复制链接</button></div>`;
            if (b.type === 'code') return `<div class="learn-code ltb-code"><div class="learn-code-head"><span>${esc(b.label || '示例代码')}</span><div class="learn-code-actions"><button type="button" data-learn-copy="${esc(b.code || '')}">复制代码</button><button type="button" class="learn-run-btn" data-learn-run="${esc(b.code || '')}" data-learn-lang="${esc(b.lang || 'python')}">▶ 运行代码</button></div></div><pre><code>${esc(b.code || '')}</code></pre></div>`;
            return `<p class="ltb-paragraph">${learnInline(b.text || '')}</p>`;
          }).join('')}</div>`;
        renderMathInDom(teacherBlocksSlot);
        highlightCodeIn(teacherBlocksSlot);
        $$('[data-learn-copy]', teacherBlocksSlot).forEach((b) => b.addEventListener('click', () => copyText(b.dataset.learnCopy, '代码已复制')));
        $$('[data-copy-link]', teacherBlocksSlot).forEach((b) => b.addEventListener('click', () => copyText(b.dataset.copyLink, '链接已复制')));
        $$('[data-learn-run]', teacherBlocksSlot).forEach((b) => b.addEventListener('click', () => openCodeRunner(b.dataset.learnRun || '', b.dataset.learnLang || 'python')));
        $$('.ltb-quiz', teacherBlocksSlot).forEach((qz) => {
          const ans = Math.max(0, Number(qz.dataset.answer) || 0);
          const opts = $$('[data-ltb-opt]', qz);
          const ex = $('.ltb-quiz-explain', qz);
          opts.forEach((btn) => btn.addEventListener('click', () => {
            if (qz.classList.contains('done')) return;
            qz.classList.add('done');
            const pick = Number(btn.dataset.ltbOpt);
            const good = pick === ans;
            opts.forEach((o) => {
              o.disabled = true;
              const oi = Number(o.dataset.ltbOpt);
              if (oi === ans) o.classList.add('correct');
              if (oi === pick && !good) o.classList.add('wrong');
            });
            btn.classList.add('picked');
            qz.classList.add(good ? 'is-correct' : 'is-wrong');
            if (ex) {
              ex.hidden = false;
              ex.classList.add(good ? 'ok' : 'bad');
              const original = ex.innerHTML || '';
              const prefix = good ? '<b>回答正确。</b>' : `<b>再想一下：正确答案是 ${String.fromCharCode(65 + ans)}。</b>`;
              ex.innerHTML = original && original.replace(/<[^>]+>/g, '').trim() ? `${prefix}${original.replace(/^<b>解析：<\/b>/, '<b>解析：</b>')}` : prefix;
            }
          }));
        });
      }).catch(() => { teacherBlocksSlot.hidden = true; });
    }
    // v0.21.0：从 AI 回答的课程引用点进来时（?sec=sec-2 / intro / keypoints / quiz），定位并高亮对应小节
    try {
      const secAnchor = new URLSearchParams((location.hash.split('?')[1] || '')).get('sec');
      if (secAnchor) {
        const target = appEl.querySelector(`[data-learn-anchor="${secAnchor.replace(/"/g, '')}"]`);
        if (target) {
          target.classList.add('is-cited');
          const jumpToCited = () => { try { if (target.isConnected) target.scrollIntoView({ behavior: 'auto', block: 'center' }); } catch { /* ignore */ } };
          // 180ms 先定位，900ms 再校正一次：实验面板 / 公式字体撑开高度后依然能对准被引用的小节
          setTimeout(jumpToCited, 180);
          setTimeout(jumpToCited, 900);
        }
      }
    } catch { /* 忽略非法 sec 参数 */ }
    const vizSlot = $('.dl-viz-slot[data-dl-viz]', appEl);
    const mountLessonLab = (key) => {
      if (!vizSlot) return;
      if (state.deepViz) { try { state.deepViz.dispose(); } catch { /* ignore */ } }
      const lab = lessonLabs.find((l) => l.key === key) || lessonLabs[0];
      if (!lab) return;
      vizSlot.dataset.dlLabActive = lab.key;
      const titleEl = $('[data-dl-lab-title]', appEl), hintEl = $('[data-dl-lab-hint]', appEl);
      if (titleEl) titleEl.textContent = lab.title;
      if (hintEl) hintEl.textContent = lab.hint;
      $$('.dl-lab-tab', appEl).forEach((b) => { const on2 = b.dataset.dlLab === lab.key; b.classList.toggle('active', on2); b.setAttribute('aria-selected', on2 ? 'true' : 'false'); });
      state.deepViz = course.id === 'deep-learning'
        ? mountDeepLearningViz(vizSlot, idx, lab.key)
        : mountMlViz(vizSlot, course.id, idx, lab.key);
    };
    if (vizSlot) {
      state.deepViz = course.id === 'deep-learning'
        ? mountDeepLearningViz(vizSlot, idx, activeLab ? activeLab.key : null)
        : mountMlViz(vizSlot, course.id, idx, activeLab ? activeLab.key : null);
      $$('.dl-lab-tab', appEl).forEach((btn) => btn.addEventListener('click', () => {
        state.dlLabKey = btn.dataset.dlLab;
        mountLessonLab(state.dlLabKey);
      }));
    }

    // 自测：v0.22.0 参考 Oppia 的误解分支反馈——答错先按选项给针对性提示，可再试一次，也可主动看完整解析
    let solved = 0;
    $$('.learn-quiz-card', appEl).forEach((card, qi) => {
      const q = lesson.quiz[qi];
      const opts = $$('.learn-option', card);
      const explain = $('.learn-quiz-explain', card);
      const stEl = $('#learn-quiz-state');
      let done2 = false;
      let wrongTries = 0;
      const hintBtn = $('[data-quiz-hint]', card);
      const hintsEl = $('[data-quiz-hints]', card);
      const hints = Array.isArray(q.hints) ? q.hints.filter(Boolean) : [];
      let hintIdx = 0;
      if (hintBtn && hints.length) hintBtn.addEventListener('click', () => {
        if (done2 || hintIdx >= hints.length) return;
        const div = document.createElement('div');
        div.className = 'learn-quiz-hint';
        div.innerHTML = `<b>提示 ${hintIdx + 1}</b>${learnInline(hints[hintIdx])}`;
        hintsEl.appendChild(div);
        hintsEl.hidden = false;
        hintIdx += 1;
        hintBtn.disabled = hintIdx >= hints.length;
        hintBtn.textContent = hintIdx >= hints.length ? `提示已全部显示（${hints.length}/${hints.length}）` : `💡 再给一个提示（${hintIdx}/${hints.length}）`;
      });
      const feedbackOf = (oi) => (Array.isArray(q.optionFeedback) && typeof q.optionFeedback[oi] === 'string' && q.optionFeedback[oi].trim()) || '';
      const fullExplainHtml = (prefix = '') => `<div class="learn-quiz-full"><b>${prefix || '完整解析'}</b>${esc(q.explain)}</div>`;
      const revealFullExplain = () => {
        if (done2) return;
        explain.hidden = false;
        explain.className = 'learn-quiz-explain misconception';
        explain.innerHTML = `${fullExplainHtml('完整解析')}<span class="learn-quiz-retry">看完解析后，请再选出正确选项，把它记入学习分析。</span>`;
      };
      opts.forEach((btn, oi) => btn.addEventListener('click', () => {
        if (done2 || btn.disabled) return;
        if (oi === q.answer) {
          done2 = true; solved += 1;
          if (hintBtn) hintBtn.disabled = true;
          setLessonQuiz(course.id, idx, solved, lesson.quiz.length);
          if (v12) v12.quizEvent(course, idx, qi, [oi], true);
          opts.forEach((b, bi) => { b.disabled = true; if (bi === q.answer) b.classList.add('correct'); });
          explain.hidden = false;
          explain.className = 'learn-quiz-explain correct';
          explain.innerHTML = `<b>答对了。</b>${esc(q.explain)}${wrongTries ? `<span class="learn-quiz-retry">你排除了 ${wrongTries} 个错误选项，再自己选出正确答案，这一步记入学习分析。</span>` : ''}`;
          if (stEl) stEl.textContent = `已答对 ${solved} / ${lesson.quiz.length} · 已记入学习分析`;
        } else {
          if (v12) v12.quizEvent(course, idx, qi, [oi], false);
          wrongTries += 1;
          btn.disabled = true;
          btn.classList.add('wrong');
          if (stEl) stEl.textContent = `第 ${qi + 1} 题已排除 ${wrongTries} 个错误选项 · 再试一次`;
          const fb = feedbackOf(oi);
          explain.hidden = false;
          if (wrongTries === 1 && fb) {
            explain.className = 'learn-quiz-explain misconception';
            explain.innerHTML = `<b>这个选项没有抓住关键。</b>${esc(fb)}<span class="learn-quiz-retry">再想一想，换一个选项试试。</span><button type="button" class="link-btn learn-quiz-reveal" data-quiz-reveal>还是卡住？看完整解析</button>`;
            const rv = $('[data-quiz-reveal]', explain);
            if (rv) rv.addEventListener('click', revealFullExplain);
          } else if (wrongTries === 1) {
            explain.className = 'learn-quiz-explain misconception';
            explain.innerHTML = '<b>再想一想。</b>换个选项试试，答对后会显示解析。<button type="button" class="link-btn learn-quiz-reveal" data-quiz-reveal>看完整解析</button>';
            const rv = $('[data-quiz-reveal]', explain);
            if (rv) rv.addEventListener('click', revealFullExplain);
          } else {
            explain.className = 'learn-quiz-explain misconception';
            explain.innerHTML = `${fb ? `<b>这个选项为什么不对：</b>${esc(fb)}` : '<b>连续排除了多个错误选项。</b>'}${fullExplainHtml('完整解析')}<span class="learn-quiz-retry">看完解析后，请再选出正确选项，把它记入学习分析。</span>`;
          }
        }
      }));
    });

    $$('[data-learn-copy]', appEl).forEach((b) => b.addEventListener('click', () => copyText(b.dataset.learnCopy, '代码已复制')));
    $$('[data-learn-run]', appEl).forEach((b) => b.addEventListener('click', () => openCodeRunner(b.dataset.learnRun || '', b.dataset.learnLang || 'python')));
    const ask = $('#learn-ask-btn');
    if (ask) ask.addEventListener('click', () => {
      const isStudent = state.me && state.me.role === 'student';
      try {
        sessionStorage.setItem('studyflow_ai_prefill', isStudent
          ? `我在学内置课程「${course.title}」第 ${idx + 1} 课「${lesson.title}」，重点是：${lesson.keyPoints.join('；')}。请当我的 AI 学习导师，从这节课开始一步一步引导我，先问我一个最关键的问题看看我哪里没懂，先别直接给完整答案。`
          : `请用更通俗的话帮我复习内置课程「${course.title}」第 ${idx + 1} 课「${lesson.title}」，重点讲：${lesson.keyPoints.join('；')}。最后出 2 道练习题，先别给答案。`);
      } catch { /* ignore */ }
      location.hash = isStudent ? `#/assistant?tutor=1&lesson=${idx}` : '#/assistant';
    });
    const completeBtn = $('#learn-complete-btn');
    if (completeBtn) completeBtn.addEventListener('click', () => {
      const nowDone = !doneSet.has(idx);
      setLessonDone(course.id, idx, nowDone);
      toast(nowDone ? (nextIdx == null ? '这门课已学完，真不错！' : '已标记学完，继续下一节') : '已取消这一节的完成标记', 'ok');
      if (nowDone && nextIdx != null) { location.hash = `#/learn/${course.id}/${nextIdx}`; }
      else renderLearnPage(course.id, idx, true);
    });
    if (v12) v12.afterLearnLesson(course, idx);
  }
  function renderLearnToolbox(course) {
    disposeDeepViz();
    disposeMlViz();
    disposeTutor3d();
    disposeDeepToolbox();
    setObsTheme(true);
    window.scrollTo(0, 0);
    appEl.innerHTML = `
      ${learnHeader()}
      <main class="page learn-page obs-page obs-toolbox-page">
        <div class="learn-crumb"><a class="obs-back" href="#/learn/${course.id}">← 课程知识星图 · ${esc(course.title)}</a><span>课程配套工具箱</span></div>
        <header class="obs-toolbox-head">
          <div class="obs-eyebrow">深度学习工具箱 · 4 个站内工具 + 10 件常用工具</div>
          <h1>把工具用起来，才算真的学会</h1>
          <p class="obs-sub">不用先装一堆软件：先在训练场和计算器里把形状、显存、优化过程摸清，再从速查表复制命令去真实环境里跑。</p>
        </header>
        <div id="dl-toolbox-mount"></div>
      </main>`;
    bindLearnHeader();
    const mount = $('#dl-toolbox-mount', appEl);
    if (mount) state.deepToolbox = mountDeepLearningToolbox(mount);
  }
  async function renderLearnPage(courseId = '', lessonIdx = '') {
    clearTimer();
    setObsTheme(true);
    window.scrollTo(0, 0);
    const enteredHash = location.hash;
    if (state.me) {
      await hydrateLearnProgressFromServer();
      if (location.hash !== enteredHash) return;
      window.scrollTo(0, 0);
    }
    disposeDeepViz();
    disposeMlViz();
    disposeDeepToolbox();
    if (!courseId) { renderLearnHome(); return; }
    const course = BUILTIN_COURSES.find((c) => c.id === courseId);
    if (!course) {
      appEl.innerHTML = `${learnHeader()}<main class="page obs-page obs-learn-page"><a class="obs-back" href="#/learn">← 返回课程中心</a><div class="obs-glass obs-empty"><div class="empty"><div class="big empty-mark" aria-hidden="true"></div>没有找到这门内置课程</div></div></main>`;
      bindLearnHeader(); return;
    }
    if (lessonIdx === 'toolbox') {
      if (course.id === 'deep-learning') { renderLearnToolbox(course); return; }
      renderLearnCourse(course); return;
    }
    if (lessonIdx === '' || lessonIdx == null) { renderLearnCourse(course); return; }
    const idx = Number(lessonIdx);
    if (!Number.isInteger(idx) || idx < 0 || idx >= course.lessons.length) { renderLearnCourse(course); return; }
    renderLearnLesson(course, idx);
  }

  // ------------------------------------------------------------------ v0.7.0 用户分析 / 学情画像
  function obsStatCardsHtml(cards) {
    const body = (c) => `<span>${esc(c.label)}</span><b>${c.value}</b><small>${esc(c.sub || '')}</small>`;
    return `<div class="obs-stats">${cards.map((c) => {
      if (c.href) return `<a class="obs-glass obs-stat obs-stat-link" href="${esc(c.href)}">${body(c)}</a>`;
      if (c.jump) return `<button type="button" class="obs-glass obs-stat obs-stat-link" data-scroll-target="${esc(c.jump)}">${body(c)}</button>`;
      return `<div class="obs-glass obs-stat">${body(c)}</div>`;
    }).join('')}</div>`;
  }
  function obsJumpNavHtml(items) {
    return `<nav class="obs-jump-nav" aria-label="本页分区快捷跳转">${items.map((it) => `<button type="button" class="obs-jump-btn" data-scroll-target="${esc(it.target)}">${esc(it.label)}</button>`).join('')}</nav>`;
  }
  function bindObsJumpNav() {
    $$('[data-scroll-target]').forEach((b) => b.addEventListener('click', () => {
      const target = document.getElementById(b.dataset.scrollTarget);
      if (!target) return;
      const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    }));
  }
  function starControlsHtml(id) {
    return `<div class="star-controls" id="${id}">
      <button type="button" data-star-action="autorotate">⟳ 自动旋转</button>
      <button type="button" data-star-action="zoom-in">＋ 放大</button>
      <button type="button" data-star-action="zoom-out">－ 缩小</button>
      <button type="button" data-star-action="reset">⌖ 重置视角</button>
      <button type="button" data-star-action="layout">✦ 力导向布局</button>
      <button type="button" data-star-action="drag">✥ 拖动节点</button>
      <button type="button" data-star-action="view2d">▤ 2D 列表</button>
      <label class="star-search"><input type="search" data-star-search placeholder="搜索知识点并聚焦" aria-label="搜索知识点并聚焦" /></label>
    </div>`;
  }
  async function renderStudentAnalysis() {
    clearTimer();
    disposeTutor3d();
    setObsTheme(true);
    window.scrollTo(0, 0);
    appEl.innerHTML = `${topbar()}<main class="page obs-page obs-analysis-page"><div class="obs-glass obs-empty"><div class="empty">正在连接你的知识星图…</div></div></main>`;
    bindTopbar();
    let d;
    try { d = await api('/api/learn/profile'); }
    catch (e) {
      appEl.innerHTML = `${topbar()}<main class="page obs-page obs-analysis-page"><a class="obs-back" href="#/student">← 回到学员首页</a><div class="obs-glass obs-empty"><div class="empty">${esc(e.message || '加载失败')}</div></div></main>`;
      bindTopbar(); return;
    }
    const all = readLearnProgress();
    let changed = false;
    for (const [cid, remote] of Object.entries(d.items || {})) {
      const before = normalizeLearnRecord(all[cid]);
      const merged = mergeLearnRecords(before, remote);
      if (JSON.stringify(before) !== JSON.stringify(merged)) { all[cid] = merged; changed = true; }
    }
    if (changed) writeLearnProgress(all);
    const deep = BUILTIN_COURSES.find((c) => c.id === 'deep-learning') || BUILTIN_COURSES[0];
    const graph = getCourseGraph(deep);
    const stats = courseProgressStats(deep, all[deep.id] || {});
    const statusOf = (n) => stats.nodeStates[n.id] || 'todo';
    const weakNodes = graph.nodes.filter((n) => stats.nodeStates[n.id] !== 'mastered')
      .sort((a, b) => (stats.nodeStates[a.id] === 'learning' ? 0 : 1) - (stats.nodeStates[b.id] === 'learning' ? 0 : 1) || a.lesson - b.lesson);
    const nextLesson = deep.lessons.findIndex((_, i) => !stats.done.includes(i));
    const initialNode = weakNodes.find((n) => stats.nodeStates[n.id] === 'learning') || weakNodes[0] || graph.nodes[0];
    const courseRows = BUILTIN_COURSES.map((c) => {
      const st = courseProgressStats(c, all[c.id] || {});
      const pct = Math.round((st.doneCount / st.totalLessons) * 100);
      return `<a class="obs-mini-course-row" href="#/learn/${c.id}">
        <div><b>${esc(c.title)}</b><small>${st.doneCount} / ${st.totalLessons} 节${c.graph ? ` · 知识点 ${st.masteredNodes}/${st.totalNodes}` : ''}</small></div>
        <div class="obs-mini-bar"><span class="bar"><i style="width:${pct}%"></i></span><em>${pct}%</em></div>
        <span class="obs-mini-arrow">→</span>
      </a>`;
    }).join('');
    appEl.innerHTML = `
      ${topbar()}
      <main class="page obs-page obs-analysis-page">
        <a class="obs-back" href="#/student">← 回到学员首页</a>
        <header class="obs-analysis-head">
          <div>
            <div class="obs-eyebrow">学习分析 · ${esc(state.me.name || d.name || '')}</div>
            <h1>看清自己学到哪了</h1>
            <p class="obs-sub">这份画像根据你在内置课程里的课时进度与自测结果实时计算，并同步到云端。拖动星图看看知识点的掌握情况，点节点查看下一步该学什么。</p>
          </div>
          <div class="obs-hero-actions">
            <a class="obs-btn primary" href="#/learn/${deep.id}/${nextLesson >= 0 ? nextLesson : 0}">${stats.started ? '继续深度学习 →' : '开始深度学习 →'}</a>
            <a class="obs-btn ghost" href="#/learn/${deep.id}">查看课程与知识星图 →</a>
          </div>
        </header>
        ${obsJumpNavHtml([
          { label: '知识星图', target: 'profile-graph' },
          { label: '章节图表', target: 'ana-charts' },
          { label: '下一步怎么学', target: 'ana-next' },
          { label: '课程进度', target: 'ana-courses' },
        ])}
        ${obsStatCardsHtml([
          { label: '深度学习课时', value: `${stats.doneCount}<small> / ${stats.totalLessons} 节</small>`, sub: stats.started ? '按「学完这一节」统计 · 去课程' : '还没开始，先学第一课', href: `#/learn/${deep.id}` },
          { label: '自测正确率', value: stats.quizCorrect > 0 ? `${stats.accuracy}<small>%</small>` : '—', sub: `已答对 ${stats.quizCorrect} / ${stats.quizTotal} 题 · 看补弱点`, jump: 'ana-next' },
          { label: '知识点掌握', value: `${stats.masteredNodes}<small> / ${stats.totalNodes}</small>`, sub: `${stats.learningNodes} 个正在学习 · 看星图`, jump: 'profile-graph' },
          { label: '云端同步', value: '已开启', sub: '教师端班级分析可见你的进度', href: '#/student?focus=classes' },
        ])}
        <section class="star-universe two-col" id="profile-graph" aria-label="我的知识星图">
          <div class="star-map-stage" id="profile-star-map">
            ${starFallbackNodesHtml(deep, statusOf)}
          </div>
          <aside class="obs-glass star-detail-card" id="student-node-detail">
            ${starNodeDetailHtml(deep, initialNode, statusOf(initialNode), { mode: 'student' })}
          </aside>
        </section>
        ${starControlsHtml('profile-star-controls')}
        <p class="star-hint">我的知识星图 · ${esc(deep.title)} · 拖动旋转 / 滚轮缩放 / 点击节点查看知识点</p>
        <section class="obs-glass obs-chart-section" id="ana-charts" aria-label="章节掌握与知识点分布图表">
          <div class="obs-section-head">
            <div><div class="obs-eyebrow">数据图谱 · ECharts</div><h2>章节掌握与知识点分布</h2></div>
            <span class="obs-count">${deep.lessons.length} 章 · ${graph.nodes.length} 个知识点</span>
          </div>
          <div class="obs-chart-grid">
            <div class="obs-chart-box">
              <div class="obs-chart-title">章节掌握雷达</div>
              <div class="obs-chart-sub">按每课知识点的已掌握 / 学习中折算熟悉度，满分 100%</div>
              <div class="obs-chart" id="ana-radar-chart" role="img" aria-label="深度学习各章节掌握雷达图"></div>
            </div>
            <div class="obs-chart-box">
              <div class="obs-chart-title">知识点状态分布</div>
              <div class="obs-chart-sub">已掌握、学习中与未开始知识点的数量占比</div>
              <div class="obs-chart" id="ana-donut-chart" role="img" aria-label="知识点掌握状态分布环形图"></div>
            </div>
          </div>
        </section>
        <div class="obs-analysis-two-col">
          <section class="obs-glass obs-next-card" id="ana-next">
            <div class="obs-eyebrow">下一步怎么学</div>
            <h2>${nextLesson >= 0 ? `第 ${nextLesson + 1} 课 · ${esc(deep.lessons[nextLesson].title)}` : '课时已全部学完'}</h2>
            <p class="obs-sub-small">${nextLesson >= 0 ? '先读完这一节，再完成下面的即时自测；学完并答对自测，知识点会在星图上变成“已掌握”。' : '现在可以回头重做自测，把还没掌握的知识点补齐。'}</p>
            <a class="obs-btn primary" style="width:100%;justify-content:space-between" href="#/learn/${deep.id}/${nextLesson >= 0 ? nextLesson : 0}"><span>${nextLesson >= 0 ? '去学这一课' : '复习第 1 课'}</span><span>→</span></a>
            <div class="obs-weak-list">
              <b>还需要补的知识点</b>
              ${weakNodes.length ? weakNodes.slice(0, 4).map((n) => `<a href="#/learn/${deep.id}/${n.lesson}"><span>${esc(n.name)}</span><em class="${stats.nodeStates[n.id]}">${STAR_STATUS_LABEL[stats.nodeStates[n.id]] || '未开始'}</em></a>`).join('') : '<p class="obs-sub-small">全部知识点都已掌握，很棒。</p>'}
            </div>
            <button type="button" class="obs-btn ghost" id="ana-ai-btn" style="width:100%;justify-content:center">让 AI 帮我制定补弱计划 →</button>
          </section>
          <section class="obs-glass obs-other-courses" id="ana-courses">
            <div class="obs-section-head"><div><div class="obs-eyebrow">课程进度</div><h2>我的其他课程</h2></div><span class="obs-count">${BUILTIN_COURSES.length} 门</span></div>
            <div class="obs-mini-course-list">${courseRows}</div>
          </section>
        </div>
      </main>`;
    bindTopbar();
    bindObsJumpNav();
    mountStudentAnalysisCharts($('#ana-charts'), { deep, graph, stats });
    const stageEl = $('#profile-star-map');
    const detailEl = $('#student-node-detail');
    const controlsEl = $('#profile-star-controls');
    let mapCtrl = null;
    const updateDetail = (node) => {
      if (!node) return;
      detailEl.innerHTML = starNodeDetailHtml(deep, node, statusOf(node), { mode: 'student' });
    };
    const selectById = (id) => {
      const node = graph.nodes.find((n) => n.id === id);
      if (!node) return;
      $$('.star-fallback-node', stageEl).forEach((b) => b.classList.toggle('selected', b.dataset.fallbackNode === id));
      if (mapCtrl && mapCtrl.ok) mapCtrl.selectSilent(id);
      updateDetail(node);
    };
    bindStarDetailEvents(detailEl, deep, selectById);
    stageEl.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-fallback-node]');
      if (b) selectById(b.dataset.fallbackNode);
    });
    mountUnifiedStarMap(stageEl, {
      nodes: graph.nodes, edges: graph.edges, statusOf,
      initialSelectedId: initialNode.id,
      ariaLabel: `${deep.title} 个人三维知识星图`,
      onSelect: (node) => updateDetail(node),
    }).then((ctrl) => {
      mapCtrl = ctrl;
      stageEl._starCtrl = ctrl;
      if (!ctrl.ok) {
        stageEl.classList.add('star-fallback-on');
        if (controlsEl) controlsEl.classList.add('hidden');
        $$('.star-fallback-node', stageEl).forEach((b) => b.classList.toggle('selected', b.dataset.fallbackNode === initialNode.id));
      }
      bindStarControls(controlsEl, ctrl, graph.nodes, stageEl);
    });
    const aiBtn = $('#ana-ai-btn');
    if (aiBtn) aiBtn.addEventListener('click', () => {
      const weakNames = weakNodes.slice(0, 3).map((n) => n.name).join('、') || '无（已全部掌握）';
      try {
        sessionStorage.setItem('studyflow_ai_prefill', `我在学习不通的深度学习核心课，已学完 ${stats.doneCount}/${stats.totalLessons} 节，自测答对 ${stats.quizCorrect}/${stats.quizTotal} 题，还需要补的知识点：${weakNames}。请当我的 AI 学习导师，先讲清第一个薄弱点，并一步一步带我补，先别一次讲完。`);
      } catch { /* ignore */ }
      location.hash = `#/assistant?tutor=1&node=${encodeURIComponent(initialNode.id)}`;
    });
  }

  async function renderTeacherAnalysis(params = new URLSearchParams()) {
    clearTimer();
    disposeTutor3d();
    setObsTheme(true);
    window.scrollTo(0, 0);
    appEl.innerHTML = `${topbar()}<main class="page obs-page obs-analysis-page"><div class="obs-glass obs-empty"><div class="empty">正在汇总班级学习数据…</div></div></main>`;
    bindTopbar();
    let classes = [];
    try { classes = (await api('/api/teacher/classes')).classes || []; }
    catch (e) {
      appEl.innerHTML = `${topbar()}<main class="page obs-page obs-analysis-page"><a class="obs-back" href="#/teacher">← 回到教学首页</a><div class="obs-glass obs-empty"><div class="empty">${esc(e.message || '加载失败')}</div></div></main>`;
      bindTopbar(); return;
    }
    if (!classes.length) {
      appEl.innerHTML = `${topbar()}<main class="page obs-page obs-analysis-page"><a class="obs-back" href="#/teacher">← 回到教学首页</a><div class="obs-glass obs-empty"><div class="empty"><div class="big empty-mark" aria-hidden="true"></div>还没有班级，先建一间班级再来看学习分析。<div style="margin-top:14px"><a class="obs-btn primary" href="#/teacher">去教学首页 →</a></div></div></div></main>`;
      bindTopbar(); return;
    }
    const qClass = Number(params.get('class') || 0) || 0;
    const preferredClassId = qClass || state.analysisClassId;
    const classId = preferredClassId && classes.some((c) => Number(c.id) === Number(preferredClassId)) ? Number(preferredClassId) : Number(classes[0].id);
    state.analysisClassId = classId;
    let data;
    try { data = await api(`/api/teacher/classes/${classId}/learning-analysis?courseId=deep-learning`); }
    catch (e) {
      appEl.innerHTML = `${topbar()}<main class="page obs-page obs-analysis-page"><a class="obs-back" href="#/teacher">← 回到教学首页</a><div class="obs-glass obs-empty"><div class="empty">${esc(e.message || '加载失败')}</div></div></main>`;
      bindTopbar(); return;
    }
    const deep = BUILTIN_COURSES.find((c) => c.id === 'deep-learning') || BUILTIN_COURSES[0];
    const graph = getCourseGraph(deep);
    const rows = (data.students || []).map((st) => ({ ...st, stats: courseProgressStats(deep, st.builtin || {}) }));
    const learners = rows.filter((st) => st.stats.started);
    const classMastery = {};
    graph.nodes.forEach((n) => { classMastery[n.id] = learners.filter((st) => st.stats.nodeStates[n.id] === 'mastered').length; });
    const classStatus = (n) => {
      if (!learners.length) return 'todo';
      const count = classMastery[n.id] || 0;
      if (count >= Math.max(1, Math.ceil(learners.length * 0.6))) return 'mastered';
      return count > 0 ? 'learning' : 'todo';
    };
    const avgDone = learners.length ? Math.round((learners.reduce((sum, st) => sum + st.stats.doneCount, 0) / learners.length) * 10) / 10 : 0;
    const totalQuiz = learners.reduce((sum, st) => sum + st.stats.quizTotal, 0);
    const totalCorrect = learners.reduce((sum, st) => sum + st.stats.quizCorrect, 0);
    const avgAccuracy = totalQuiz ? Math.round((totalCorrect / totalQuiz) * 100) : 0;
    const avgMastered = learners.length ? Math.round((learners.reduce((sum, st) => sum + st.stats.masteredNodes, 0) / learners.length) * 10) / 10 : 0;
    const weakNodes = graph.nodes.map((n) => ({ ...n, count: classMastery[n.id] || 0 })).sort((a, b) => a.count - b.count || a.lesson - b.lesson);
    const cls = data.class || classes.find((c) => Number(c.id) === classId) || { id: classId, name: '班级' };
    const initialNode = weakNodes[0] || graph.nodes[0];
    const selectHtml = classes.length > 1 ? `<label class="obs-class-select"><span>选择班级</span><select id="analysis-class-select">${classes.map((c) => `<option value="${c.id}"${Number(c.id) === classId ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : `<span class="obs-class-tag">${esc(cls.name)}</span>`;
    const studentCards = rows.map((st) => {
      const s = st.stats;
      const pct = Math.round((s.doneCount / s.totalLessons) * 100);
      const firstNotDone = deep.lessons.findIndex((_, i) => !s.done.includes(i));
      const weakest = graph.nodes.filter((n) => s.nodeStates[n.id] !== 'mastered')
        .sort((a, b) => (s.nodeStates[a.id] === 'learning' ? 0 : 1) - (s.nodeStates[b.id] === 'learning' ? 0 : 1) || a.lesson - b.lesson)[0];
      let suggestion = '';
      if (!s.started) suggestion = '尚未开始深度学习，建议从第 1 课「从感知机到多层感知机」开始。';
      else if (firstNotDone >= 0) suggestion = `下一步先学第 ${firstNotDone + 1} 课${weakest ? `；重点补「${weakest.name}」。` : '。'}`;
      else suggestion = s.masteredNodes >= s.totalNodes ? '课时全部完成且知识点已掌握，可以尝试综合项目或给同学讲题。' : `课时已学完，建议重做自测巩固「${weakest ? weakest.name : '薄弱知识点'}」。`;
      const statusTag = s.started ? (s.doneCount >= s.totalLessons && s.masteredNodes >= s.totalNodes ? '已掌握全部' : '学习中') : '未开始';
      const statusTagClass = s.started ? 'teal' : 'grey';
      return `<article class="obs-glass obs-user-card">
        <div class="ana-user-head">
          <div class="ana-avatar">${esc(initial(st.name))}</div>
          <div class="ana-user-id"><b>${esc(st.name)}</b><span>${esc(st.email || '')}</span></div>
          <span class="tag ${statusTagClass}">${statusTag}</span>
        </div>
        <div class="ana-user-metrics">
          <div class="ana-metric"><span>深度学习课时</span><b>${s.doneCount} / ${s.totalLessons}</b><div class="ana-mini-bar"><i style="width:${pct}%"></i></div></div>
          <div class="ana-metric"><span>自测正确率</span><b>${s.quizCorrect > 0 ? `${s.accuracy}%` : '—'}</b><div class="ana-mini-bar"><i style="width:${s.accuracy}%"></i></div></div>
          <div class="ana-metric"><span>知识点掌握</span><b>${s.masteredNodes} / ${s.totalNodes}</b><div class="ana-mini-bar"><i style="width:${Math.round((s.masteredNodes / s.totalNodes) * 100)}%"></i></div></div>
        </div>
        <p class="ana-user-suggestion"><b>学习建议：</b>${esc(suggestion)}</p>
        <div class="ana-user-foot">
          <span>${st.builtin?.updatedAt ? `最近同步 ${fmtDateTime(st.builtin.updatedAt)}` : '暂无云端学习进度'} · ${(st.taskTotal > 0 || st.signinTotal > 0 || st.examGradedCount > 0) ? `班级综合学情 ${st.riskLabel || '正常'}（${st.score ?? '—'} 分） · 任务点 ${st.doneCount ?? 0}/${st.taskTotal ?? 0}` : '班级任务 / 签到 / 考试暂未录入'}</span>
          <a href="#/learn/${deep.id}/${firstNotDone >= 0 ? firstNotDone : 0}">查看课程 →</a>
        </div>
      </article>`;
    }).join('');
    appEl.innerHTML = `
      ${topbar()}
      <main class="page obs-page obs-analysis-page">
        <a class="obs-back" href="#/teacher">← 回到教学首页</a>
        <header class="obs-analysis-head">
          <div>
            <div class="obs-eyebrow">教师端 · 用户分析与知识星图</div>
            <h1>${esc(cls.name)} · 深度学习学习画像</h1>
            <p class="obs-sub">把学员的课时进度、自测正确率、知识点掌握和班级学情放在同一张知识星图上：先看图谱找全班薄弱点，再看每位学员下一步该学什么。</p>
          </div>
          <div class="obs-hero-actions">
            ${selectHtml}
            <a class="obs-btn primary" href="#/teacher/class/${classId}">进入班级 →</a>
            <a class="obs-btn ghost" href="#/learn/${deep.id}">查看课程与星图 →</a>
          </div>
        </header>
        ${obsJumpNavHtml([
          { label: '班级知识星图', target: 'teacher-graph' },
          { label: '班级图表', target: 'teacher-charts' },
          { label: '班级薄弱点', target: 'teacher-weak' },
          { label: '学员画像', target: 'teacher-users' },
        ])}
        ${obsStatCardsHtml([
          { label: '参与深度学习', value: `${learners.length}<small> / ${rows.length} 人</small>`, sub: learners.length ? `有 ${rows.length - learners.length} 人尚未开始 · 看学员画像` : '还没有学员开始学习', jump: 'teacher-users' },
          { label: '平均完成课时', value: `${avgDone}<small> / ${deep.lessons.length} 节</small>`, sub: '按参与学习的学员统计 · 打开课程', href: `#/learn/${deep.id}` },
          { label: '自测正确率', value: learners.length ? `${avgAccuracy}<small>%</small>` : '—', sub: `共答对 ${totalCorrect} / ${totalQuiz} 题 · 看薄弱点`, jump: 'teacher-weak' },
          { label: '知识点平均掌握', value: `${avgMastered}<small> / ${graph.nodes.length}</small>`, sub: '学完课时并答对自测记为掌握 · 看星图', jump: 'teacher-graph' },
        ])}
        <section class="star-universe two-col teacher-universe" id="teacher-graph" aria-label="班级知识星图">
          <div class="star-map-stage" id="teacher-star-map">
            ${starFallbackNodesHtml(deep, classStatus)}
          </div>
          <div class="obs-side-stack star-side-stack">
            <aside class="obs-glass star-detail-card" id="teacher-node-detail">
              ${starNodeDetailHtml(deep, initialNode, classStatus(initialNode), { mode: 'teacher', classMastery: classMastery[initialNode.id] || 0, learnerCount: learners.length })}
            </aside>
            <section class="obs-glass obs-weak-card" id="teacher-weak">
              <div class="obs-eyebrow">班级薄弱点</div>
              <h2>先补这几个知识点</h2>
              <p class="obs-sub-small">按全班已掌握人数从少到多排序，点进去可以查看对应课时。</p>
              <div class="obs-weak-list">
                ${weakNodes.slice(0, 4).map((n) => `<a href="#/learn/${deep.id}/${n.lesson}"><span>${esc(n.name)}</span><em class="todo">${n.count} / ${learners.length} 人掌握</em></a>`).join('')}
              </div>
              <button type="button" class="obs-btn ghost" id="teacher-ana-ai" style="width:100%;justify-content:center">让 AI 生成班级补弱建议 →</button>
            </section>
          </div>
        </section>
        ${starControlsHtml('teacher-star-controls')}
        <p class="star-hint">班级知识星图 · ${esc(deep.title)} · 节点颜色按班级掌握情况着色（至少 60% 参与学员掌握记为已掌握）</p>
        <section class="obs-glass obs-chart-section" id="teacher-charts" aria-label="班级章节掌握率与学员进度对比图表">
          <div class="obs-section-head">
            <div><div class="obs-eyebrow">班级数据图谱 · ECharts</div><h2>章节掌握率与学员进度对比</h2></div>
            <span class="obs-count">${learners.length} / ${rows.length} 人已开始</span>
          </div>
          <div class="obs-chart-grid">
            <div class="obs-chart-box">
              <div class="obs-chart-title">班级章节掌握率</div>
              <div class="obs-chart-sub">按每课知识点在全班的已掌握人数占比计算</div>
              <div class="obs-chart" id="teacher-chapter-chart" role="img" aria-label="班级各章节掌握率柱状图"></div>
            </div>
            <div class="obs-chart-box">
              <div class="obs-chart-title">学员进度对比</div>
              <div class="obs-chart-sub">按课时完成率排序 · 展示前 6 名</div>
              <div class="obs-chart" id="teacher-student-chart" role="img" aria-label="班级学员课时完成率与知识点掌握率对比图"></div>
            </div>
          </div>
        </section>
        <section class="obs-users-section" id="teacher-users">
          <div class="obs-section-head">
            <div><div class="obs-eyebrow">用户分析</div><h2>每位学员的下一步</h2></div>
            <span class="obs-count">共 ${rows.length} 名学员 · 点“查看课程”可预览学员看到的课时</span>
          </div>
          ${rows.length ? `<div class="obs-user-grid">${studentCards}</div>` : '<div class="obs-glass obs-empty"><div class="empty">班级里还没有学员，先把班级码发给学员加入吧。</div></div>'}
        </section>
      </main>`;
    bindTopbar();
    bindObsJumpNav();
    mountTeacherAnalysisCharts($('#teacher-charts'), { deep, graph, rows, learners, classMastery });
    const stageEl = $('#teacher-star-map');
    const detailEl = $('#teacher-node-detail');
    const controlsEl = $('#teacher-star-controls');
    let mapCtrl = null;
    const updateDetail = (node, status) => {
      if (!node) return;
      detailEl.innerHTML = starNodeDetailHtml(deep, node, status || classStatus(node), {
        mode: 'teacher', classMastery: classMastery[node.id] || 0, learnerCount: learners.length,
      });
    };
    const selectById = (id) => {
      const node = graph.nodes.find((n) => n.id === id);
      if (!node) return;
      $$('.star-fallback-node', stageEl).forEach((b) => b.classList.toggle('selected', b.dataset.fallbackNode === id));
      if (mapCtrl && mapCtrl.ok) mapCtrl.selectSilent(id);
      updateDetail(node);
    };
    bindStarDetailEvents(detailEl, deep, selectById);
    stageEl.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-fallback-node]');
      if (b) selectById(b.dataset.fallbackNode);
    });
    mountUnifiedStarMap(stageEl, {
      nodes: graph.nodes, edges: graph.edges, statusOf: classStatus,
      initialSelectedId: initialNode.id,
      ariaLabel: `${deep.title} 班级三维知识星图`,
      onSelect: (node, status) => updateDetail(node, status),
    }).then((ctrl) => {
      mapCtrl = ctrl;
      stageEl._starCtrl = ctrl;
      if (!ctrl.ok) {
        stageEl.classList.add('star-fallback-on');
        if (controlsEl) controlsEl.classList.add('hidden');
        $$('.star-fallback-node', stageEl).forEach((b) => b.classList.toggle('selected', b.dataset.fallbackNode === initialNode.id));
      }
      bindStarControls(controlsEl, ctrl, graph.nodes, stageEl);
    });
    const sel = $('#analysis-class-select');
    if (sel) sel.addEventListener('change', () => {
      disposeTutor3d();
      state.analysisClassId = Number(sel.value);
      try { history.replaceState(null, '', `#/analysis?class=${encodeURIComponent(sel.value)}`); } catch { /* ignore */ }
      renderTeacherAnalysis(new URLSearchParams({ class: sel.value }));
    });
    const aiBtn = $('#teacher-ana-ai');
    if (aiBtn) aiBtn.addEventListener('click', () => {
      const weak = weakNodes.slice(0, 4).map((n) => `${n.name}（${n.count}/${learners.length} 人掌握）`).join('、');
      try {
        sessionStorage.setItem('studyflow_ai_prefill', `我在看班级「${cls.name}」的深度学习学习分析：${learners.length} 名学员参与，平均完成 ${avgDone}/${deep.lessons.length} 节，平均自测正确率 ${avgAccuracy}%，薄弱知识点：${weak || '暂无'}。请给出 2-3 条可执行的班级补弱教学建议。`);
      } catch { /* ignore */ }
      location.hash = '#/assistant';
    });
  }

  async function renderLivePage(id) {
    clearTimer();
    appEl.innerHTML = `<div class="live-public-wrap"><div class="live-public-card"><div class="empty">正在进入直播课堂…</div></div></div>`;
    let data;
    try {
      data = await api(`/api/public/live/${id}`);
    } catch (e) {
      appEl.innerHTML = `<div class="live-public-wrap"><div class="live-public-card"><div class="live-public-brand"><span class="brand-mark">学</span><b>学习不通 · 直播课堂</b></div><div class="empty"><div class="big empty-mark" aria-hidden="true"></div>${esc(e.message || '直播已结束或不存在')}<div style="margin-top:14px"><a class="btn primary" href="/">回到学习不通 →</a></div></div></div></div>`;
      return;
    }
    const live = data.live;
    appEl.innerHTML = `<div class="live-public-wrap"><div class="live-public-card">
      <div class="live-public-brand"><span class="brand-mark">学</span><b>学习不通 · 直播课堂</b><span class="tag amber">直播中</span></div>
      <h1>${esc(live.title)}</h1>
      <p class="small muted" style="margin:4px 0 14px">${esc(live.className || '')} · 由任课教师发起</p>
      ${liveVideoHtml(live)}
      <div style="margin-top:14px"><a class="btn" href="/">登录学习不通 →</a></div>
    </div></div>`;
    initLivePlayers();
    if (v12) v12.afterLivePage(Number(id));
  }

  // ------------------------------------------------------------------ 登录页
  function loginTargetFor(role) {
    const h = location.hash || '';
    const base = h.split('?')[0];
    const common = base === '#/analysis' || base === '#/assistant' || base === '#/resources' || base.startsWith('#/learn');
    const own = role === 'teacher' ? (base === '#/teacher' || base.startsWith('#/teacher/')) : (base === '#/student' || base.startsWith('#/student/'));
    if (common || own) return h;
    return role === 'teacher' ? '#/teacher' : '#/student';
  }
  function renderLogin() {
    setObsTheme(false);
    clearTimer();
    closeModal();
    aiState.roleKey = null;
    aiState.activeId = null;
    aiState.messages = [];
    aiState.conversations = [];
    aiState.streaming = false;
    appEl.innerHTML = `
    <div class="login-wrap">
      <div class="login-card">
        <section class="login-hero">
          <div class="login-brand">
            <div class="brand-mark">学</div>
            <div>
              <div class="brand-name" style="color:#fff">学习不通</div>
              <div class="brand-sub" style="color:rgba(255,255,255,.55)">AI Learning Workspace</div>
            </div>
          </div>
          <h1>把课程、课堂与考试，<br/>收进同一个 AI 工作台</h1>
          <p class="lead">课程学习、班级课堂、作业测验与 AI 导师收进同一个工作台：学情看得懂，问题问得清，一处登录，处处可用。</p>
          <div class="login-points">
            <div class="login-point"><span class="dot">课</span><div><b>统一账号</b><span>支持学员自助注册、教师邀请码注册、邮箱找回与修改密码，一处登录进入全部教学环节</span></div></div>
            <div class="login-point"><span class="dot">务</span><div><b>任务与作业</b><span>视频课时、课程、作业与考试自动汇总为任务清单，完成进度一眼看清</span></div></div>
            <div class="login-point"><span class="dot">堂</span><div><b>课堂现场</b><span>签到码 / 手势 / 定位 / 拍照签到、动态二维码、抢答投票、直播互动与课堂投屏，现场组织更从容</span></div></div>
            <div class="login-point"><span class="dot">问</span><div><b>AI 助手</b><span>结合课程进度、作业、出勤与学情回答问题、梳理待办，支持图片转文字、外部知识引用与用量透明</span></div></div>
          </div>
        </section>
        <section class="login-form">
          <h2>登录学习不通</h2>
          <p class="sub">使用平台账号登录，自动进入你的工作台</p>
          <form id="login-form" autocomplete="on">
            <div class="field"><label for="login-email">邮箱</label><input class="input" id="login-email" type="email" autocomplete="username" placeholder="name@example.com" required /></div>
            <div class="field"><label for="login-password">密码</label><input class="input" id="login-password" type="password" autocomplete="current-password" placeholder="请输入密码" required /></div>
            <div class="login-error" id="login-error" role="alert" aria-live="polite"></div>
            <button class="btn primary" type="submit" style="width:100%;padding:15px 22px;font-size:16px;min-height:52px">进入工作台 →</button>
          </form>
          <div class="v12-login-links"><button type="button" class="link-btn" id="v12-open-register">注册新账号</button><button type="button" class="link-btn" id="v12-open-forgot">忘记密码？</button></div>
          <div class="login-download"><a href="/download/studyflow-android.apk" download>下载安卓客户端 APK ↓</a><span>Android 手机也可直接用浏览器访问 H5</span></div>
          <div class="login-learn-link"><a href="#/learn">不登录先逛逛内置课程 →</a><span>8 门原创课程 · 45 节内容 · 基础与进阶</span></div>
        </section>
      </div>
    </div>`;
    $('#login-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const errEl = $('#login-error');
      errEl.textContent = '';
      const btn = ev.target.querySelector('button[type=submit]');
      const btnLabel = btn.textContent;
      btn.disabled = true;
      btn.textContent = '正在登录…';
      try {
        const d = await api('/api/auth/login', { method: 'POST', body: { email: $('#login-email').value.trim(), password: $('#login-password').value } });
        state.me = d.user;
        state.links = d.links;
        const target = loginTargetFor(d.user.role);
        if (location.hash === target) route(); else location.hash = target;
      } catch (e) {
        errEl.textContent = e.message || '登录失败';
        btn.disabled = false;
        btn.textContent = btnLabel;
      }
    });
    if (v12) v12.bindLogin();
  }

  // ------------------------------------------------------------------ 学员端
  // v0.27.0 今日学习计划 / 间隔复习队列
  async function renderReviewPage() {
    clearTimer(); setObsTheme(false); window.scrollTo(0, 0);
    if (!state.me) return renderLogin();
    let plan;
    try { plan = await api('/api/student/study-plan'); }
    catch (e) { appEl.innerHTML = `${topbar()}<main class="page"><a class="back-link" href="#/student">← 返回学员工作台</a><div class="card"><div class="empty">${esc(e.message || '加载学习计划失败')}</div></div></main>`; bindTopbar(); return; }
    const paint = () => {
      const s = plan.summary || {};
      const rows = (plan.items || []).map((it) => `<article class="plan-item ${it.done ? 'is-done' : ''}" data-plan-row="${esc(it.key)}">
        <button type="button" class="plan-check" data-plan-check="${esc(it.key)}" data-plan-done="${it.done ? '1' : '0'}" aria-label="${it.done ? '取消完成' : '标记完成'}：${esc(it.title)}" aria-pressed="${it.done ? 'true' : 'false'}">${it.done ? '✓' : '○'}</button>
        <div class="plan-item-main"><div class="plan-item-top"><span class="tag ${it.kind === 'review' ? 'amber' : it.kind === 'wrong' ? 'red' : 'teal'}">${esc(it.badge || '')}</span><b>${esc(it.title)}</b>${it.done ? '<span class="tag green">已完成</span>' : ''}</div><p class="small muted">${esc(it.desc || '')}</p></div>
        <a class="btn small primary" href="${esc(it.href || '#/student')}">去完成 →</a>
      </article>`).join('');
      appEl.innerHTML = `${topbar()}
        <main class="page obs-page plan-page">
          <a class="back-link" href="#/student">← 返回学员工作台</a>
          <header class="obs-analysis-head plan-head">
            <div><div class="obs-eyebrow">今日学习计划 · ${esc(plan.date || '')}</div><h1>今天先做这几件事</h1><p class="obs-sub">根据你的知识掌握、间隔复习到期时间与待攻克错题自动生成；完成一项勾一项，明天会按最新学习数据重新排。</p></div>
            <div class="obs-hero-actions"><button type="button" class="obs-btn primary" id="plan-gen-practice">✦ 生成 AI 针对性练习</button><a class="obs-btn ghost" href="#/analysis">查看学习分析 →</a></div>
          </header>
          <div class="obs-stats plan-stats">
            <div class="obs-glass obs-stat"><span>今日任务</span><b>${Number(s.total) || 0}</b><small>条可执行计划</small></div>
            <div class="obs-glass obs-stat"><span>已完成</span><b>${Number(s.done) || 0}<small> / ${Number(s.total) || 0}</small></b><small>勾选即记录</small></div>
            <div class="obs-glass obs-stat"><span>到期复习</span><b>${Number(s.dueReviews) || 0}</b><small>按 1/3/7 天间隔</small></div>
            <div class="obs-glass obs-stat"><span>待攻克错题</span><b>${Number(s.pendingWrong) || 0}</b><small>来自错题本</small></div>
          </div>
          <div class="plan-list">${rows}</div>
          <p class="plan-note small muted">计划只做推荐与勾选，不改成绩；全部来自你的真实学习记录，没有数据时给出从第 1 课开始的默认建议。</p>
        </main>`;
      bindTopbar();
      const gp = $('#plan-gen-practice', appEl);
      if (gp) gp.addEventListener('click', async () => {
        gp.disabled = true; const old = gp.textContent; gp.textContent = '正在组题…';
        try {
          const r = await api('/api/student/practice/generate', { method: 'POST', body: { count: 5 } });
          toast(r.note || '已生成针对性练习', 'ok');
          location.hash = `#/student/practice/${r.practice.id}`;
        } catch (e) { toast(e.message, 'error'); gp.disabled = false; gp.textContent = old; }
      });
      $$('[data-plan-check]', appEl).forEach((btn) => btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const r = await api('/api/student/study-plan/check', { method: 'POST', body: { key: btn.dataset.planCheck, done: btn.dataset.planDone !== '1' } });
          plan = r.plan || plan; paint(); toast(btn.dataset.planDone === '1' ? '已取消完成' : '已完成这一项', 'ok');
        } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
      }));
    };
    paint();
  }

  async function renderTargetedPractice(id) {
    clearTimer(); setObsTheme(false); window.scrollTo(0, 0);
    if (!state.me) return renderLogin();
    let p;
    try { p = (await api(`/api/student/practice/${id}`)).practice; }
    catch (e) { appEl.innerHTML = `${topbar()}<main class="page"><a class="back-link" href="#/review">← 返回学习计划</a><div class="card"><div class="empty">${esc(e.message || '加载练习失败')}</div></div></main>`; bindTopbar(); return; }
    let picked = {};
    const paint = () => {
      const submitted = p.status === 'submitted';
      const cards = p.questions.map((qq, i) => {
        if (submitted) {
          const mine = qq.submittedAnswer;
          const chosen = Array.isArray(mine) ? mine : (mine == null ? [] : [mine]);
          const correctIdx = Array.isArray(qq.answer) ? qq.answer : [qq.answer];
          return `<article class="q-card tp-card ${qq.correct ? 'right' : 'wrong'}">
            <div class="wp-card-head"><span class="wrong-no">${i + 1}</span><span class="q-type-tag">${TYPE_LABEL[qq.type] || '题目'}</span>${qq.knowledgePoint ? `<span class="kp-chip">${esc(qq.knowledgePoint)}</span>` : ''}<span class="tag ${qq.correct ? 'green' : 'red'}">${qq.correct ? '答对' : '答错'}</span></div>
            <h2 class="wp-stem">${esc(qq.stem)}</h2>
            <div class="q-opts wrong-opts">${qq.options.map((opt, j) => { const isC = correctIdx.map(Number).includes(j), isM = chosen.map(Number).includes(j); return `<div class="q-opt readonly wrong-opt ${isC ? 'correct' : (isM ? 'wrong' : '')}"><span class="letter">${LETTERS[j] || j + 1}</span><span class="grow">${esc(opt)}</span><span class="wrong-opt-marks">${isC ? '<span class="mark">正确答案</span>' : ''}${isM ? '<span class="mark chosen">你的答案</span>' : ''}</span></div>`; }).join('')}</div>
            <div class="wrong-analysis"><span>解析</span><div>${qq.analysis ? esc(qq.analysis) : '这道题暂无解析，可以回到 AI 助手继续追问。'}</div></div>
          </article>`;
        }
        const selected = picked[i] || [];
        return `<article class="q-card tp-card">
          <div class="wp-card-head"><span class="wrong-no">${i + 1}</span><span class="q-type-tag">${TYPE_LABEL[qq.type] || '题目'}</span>${qq.knowledgePoint ? `<span class="kp-chip">${esc(qq.knowledgePoint)}</span>` : ''}</div>
          <h2 class="wp-stem">${esc(qq.stem)}</h2>
          ${qq.type === 'multiple' ? '<div class="q-multi-hint">多选题：全部选对才得分</div>' : ''}
          <div class="q-opts">${qq.options.map((opt, j) => `<button type="button" class="q-opt tp-opt ${selected.includes(j) ? 'selected' : ''}" data-tp-q="${i}" data-tp-o="${j}" aria-pressed="${selected.includes(j)}"><span class="letter">${LETTERS[j] || j + 1}</span><span class="grow">${esc(opt)}</span></button>`).join('')}</div>
        </article>`;
      }).join('');
      const answered = p.questions.filter((_, i) => (picked[i] || []).length).length;
      appEl.innerHTML = `${topbar()}
        <main class="page wrongbook-page tp-page">
          <a class="back-link" href="#/review">← 返回学习计划</a>
          <div class="hero wrongbook-hero"><div><div class="eyebrow">学员 · AI 针对性练习</div><h1>${esc(p.title)}</h1><p class="sub">${submitted ? `共 ${p.questionCount} 道 · 答对 ${p.correctCount} 道 · 得分率 ${p.score}%` : `围绕薄弱知识点组了 ${p.questionCount} 道题 · 来源：${p.source === 'ai' ? '题库 + AI 生成' : p.source === 'builtin' ? '内置课程自测兜底' : '班级题库'} · 交卷后逐题解析`}</p></div></div>
          ${submitted ? `<div class="card wp-result-card"><div class="wp-score"><b>${p.correctCount}</b><small>/ ${p.questionCount} 道答对</small></div><div class="wp-result-copy"><h2>${p.score === 100 ? '全部答对，这块补上了！' : '已经找到薄弱点，再练一轮'}</h2><p class="small muted">练习结果会作为个人知识追踪样本；答错的题同步进入错题本。</p></div><div class="wp-result-actions"><button type="button" class="btn primary" id="tp-again">再生成一套</button><a class="btn" href="#/student/wrong-book?status=pending">去错题本 →</a></div></div>` : `<div class="card wp-progress-card"><div><b>已作答 <span id="tp-answered">${answered}</span> / ${p.questions.length} 道</b><div class="small muted">做完一起交卷；提交后立刻判分并给出解析。</div></div><button type="button" class="btn primary" id="tp-submit">交卷并看结果</button></div>`}
          <div class="wp-list">${cards}</div>
        </main>`;
      bindTopbar();
      $$('[data-tp-q]', appEl).forEach((btn) => btn.addEventListener('click', () => {
        const qi = Number(btn.dataset.tpQ), oi = Number(btn.dataset.tpO), qq = p.questions[qi];
        if (qq.type === 'multiple') { const set = new Set(picked[qi] || []); if (set.has(oi)) set.delete(oi); else set.add(oi); picked[qi] = [...set].sort((a, b) => a - b); }
        else picked[qi] = [oi];
        $$(`[data-tp-q="${qi}"]`, appEl).forEach((b) => { const on = (picked[qi] || []).includes(Number(b.dataset.tpO)); b.classList.toggle('selected', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
        const a = $('#tp-answered'); if (a) a.textContent = String(p.questions.filter((_, k) => (picked[k] || []).length).length);
      }));
      const submit = $('#tp-submit', appEl);
      if (submit) submit.addEventListener('click', async () => {
        const miss = p.questions.findIndex((_, i) => !(picked[i] || []).length);
        if (miss >= 0) { toast(`还有第 ${miss + 1} 题没有作答`, 'error'); return; }
        submit.disabled = true; submit.textContent = '判分中…';
        try { const r = await api(`/api/student/practice/${p.id}/submit`, { method: 'POST', body: { answers: p.questions.map((_, i) => picked[i] || []) } }); p = r.practice; paint(); window.scrollTo(0, 0); toast(`已交卷，答对 ${p.correctCount} / ${p.questionCount} 道`, 'ok'); }
        catch (e) { toast(e.message, 'error'); submit.disabled = false; submit.textContent = '交卷并看结果'; }
      });
      const again = $('#tp-again', appEl);
      if (again) again.addEventListener('click', async () => {
        again.disabled = true;
        try { const r = await api('/api/student/practice/generate', { method: 'POST', body: { count: 5, knowledgePoint: p.knowledgePoint } }); location.hash = `#/student/practice/${r.practice.id}`; }
        catch (e) { toast(e.message, 'error'); again.disabled = false; }
      });
    };
    paint();
  }

  async function renderStudentHome(params = new URLSearchParams()) {
    clearTimer();
    if (state.pendingSignin) {
      const pending = state.pendingSignin;
      const code = typeof pending === 'string' ? pending : pending.code;
      const qrToken = typeof pending === 'string' ? '' : (pending.qrToken || '');
      state.pendingSignin = null;
      try {
        const r = await api('/api/student/signin', { method: 'POST', body: { code, qrToken: qrToken || undefined } });
        toast(r.already ? `扫码签到：你已签到过「${r.title}」` : `扫码签到成功：${r.title}`, 'ok');
      } catch (e) { toast('扫码签到失败：' + e.message, 'error'); }
    }
    try {
      const [ov, clsData, wrongBook, studyPlan] = await Promise.all([api('/api/student/overview'), api('/api/student/classes'), api('/api/student/wrong-book').catch(() => null), api('/api/student/study-plan').catch(() => null)]);
      const s = ov.stats;
      const classes = clsData.classes;
      const durationVal = s.durationSeconds < 60 ? s.durationSeconds : s.durationSeconds < 3600 ? Math.round(s.durationSeconds / 60) : (s.durationSeconds / 3600).toFixed(1);
      const durationUnit = s.durationSeconds < 60 ? '秒' : s.durationSeconds < 3600 ? '分钟' : '小时';
      const activeBanner = (ov.activeSignins || []).map((a) => {
        const mode = a.mode || 'code';
        const hint = a.signed ? ' · 你已签到 ✓'
          : mode === 'gesture' ? ' · 照着投屏手势在班级页依次连接点位'
          : mode === 'location' ? ` · 需在「${esc(a.placeName || '课堂地点')}」${a.radiusM || 100} 米内完成定位签到`
          : ' · 输入老师投屏的签到码，或直接扫二维码';
        const action = a.signed ? '<span class="tag green">已签到</span>'
          : mode === 'gesture' ? `<a class="btn warm" href="#/student/class/${a.classId}?tab=checkin&sec=records">去手势签到 →</a>`
          : mode === 'location' ? `<button class="btn warm" data-location-signin="${a.id}">定位签到</button>`
          : `<input class="input code-input" maxlength="6" placeholder="签到码" aria-label="签到码" />
          <button class="btn warm" data-action="student-signin">立即签到</button>`;
        return `
        <div class="signin-banner" data-signin-banner="${a.id}">
          <span class="pulse"></span>
          <div class="txt"><b>课堂签到进行中 · <a class="banner-entity-link" href="#/student/class/${a.classId}?tab=checkin&sec=records">${esc(a.className)}</a> <span class="tag ${mode === 'code' ? 'grey' : 'teal'}">${signinModeText(mode)}</span></b><span>${esc(a.title)} · 截止 ${fmtClock(a.expiresAt)}${hint}</span></div>
          ${action}
        </div>`;
      }).join('');
      const rushBanner = (ov.activeRushes || []).map((r) => `
        <div class="quiz-banner rush">
          <span class="qmark">抢</span>
          <div class="txt"><b>课堂抢答进行中 · <a class="banner-entity-link" href="#/student/class/${r.classId}?tab=interact&sec=rush">${esc(r.className)}</a></b><span>${esc(r.question)} · 已抢答 ${r.respondedCount} 人${r.myRank ? ` · 你已获得第 ${r.myRank} 名` : ' · 手快有奖，立即作答'}</span></div>
          ${r.myRank ? `<span class="tag green">已抢答 · 第 ${r.myRank} 名</span>` : `<button class="btn warm" data-rush-id="${r.id}">立即抢答</button>`}
        </div>`).join('');
      const pendingQuizzes = ov.pendingQuizzes || [];
      const quizBanner = pendingQuizzes.length ? `
        <div class="quiz-banner">
          <span class="qmark">测</span>
          <div class="txt">
            <b>随堂测验待完成 · ${pendingQuizzes.length} 个</b>
            <span>点任意一项直接进入作答，答完自动判分</span>
            <div class="banner-item-links">${pendingQuizzes.map((z) => `<a class="banner-item-link" href="#/student/quiz/${z.id}"><span>${esc(z.className)} · ${esc(z.title)}</span><em>去作答 →</em></a>`).join('')}</div>
          </div>
          <a class="btn warm" href="#/student/quiz/${pendingQuizzes[0].id}">去作答 →</a>
        </div>` : '';
      const pendingHomeworks = ov.pendingHomeworks || [];
      const hwBanner = pendingHomeworks.length ? `
        <div class="quiz-banner hw">
          <span class="qmark">作</span>
          <div class="txt">
            <b>作业待完成 · ${pendingHomeworks.length} 个</b>
            <span>点任意一项直达作业详情</span>
            <div class="banner-item-links">${pendingHomeworks.map((h) => `<a class="banner-item-link" href="#/student/homework/${h.id}"><span>${esc(h.className)} · ${esc(h.title)}${h.deadline ? ` · 截止 ${fmtDateTime(h.deadline)}` : ''}</span><em>去做作业 →</em></a>`).join('')}</div>
          </div>
          <a class="btn warm" href="#/student/homework/${pendingHomeworks[0].id}">去做作业 →</a>
        </div>` : '';
      const pendingExams = ov.pendingExams || [];
      const examBanner = pendingExams.length ? `
        <div class="quiz-banner exam">
          <span class="qmark">考</span>
          <div class="txt">
            <b>正式考试待完成 · ${pendingExams.length} 场</b>
            <span>点任意一场直达考试页 · SurveyKing 引擎计时判分</span>
            <div class="banner-item-links">${pendingExams.map((x) => `<a class="banner-item-link" href="#/student/exam/${x.id}"><span>${esc(x.className)} · ${esc(x.title)}${x.endAt ? ` · 截止 ${fmtDateTime(x.endAt)}` : ''}</span><em>去考试 →</em></a>`).join('')}</div>
          </div>
          <a class="btn warm" href="#/student/exam/${pendingExams[0].id}">去考试 →</a>
        </div>` : '';

      const wbSummary = wrongBook && wrongBook.summary ? wrongBook.summary : null;
      const wrongEntryCard = wbSummary ? `
        <div class="card wrongbook-entry-card">
          <div class="card-head"><h2>错题本</h2><span class="hint">${wbSummary.totalWrong ? `${wbSummary.totalWrong} 道待攻克` : '暂时没有错题'}</span></div>
          <p class="small muted">${wbSummary.totalWrong ? `测验与考试里做错的题已经收在这里${wbSummary.lockedWrongCount ? `，另有 ${wbSummary.lockedWrongCount} 道等测验结束后解锁` : ''}。` : wbSummary.lockedWrongCount ? `另有 ${wbSummary.lockedWrongCount} 道错题来自仍可重答的测验，完成作答或老师结束后可查看。` : '做错的客观题会自动收进来，弄清一道少一道。'}</p>
          <a class="btn" style="width:100%;justify-content:space-between;margin-top:16px" href="#/student/wrong-book"><span>打开错题本</span><span>→</span></a>
        </div>` : '';
      const reminderList = ov.reminders || [];
      const unreadReminders = reminderList.filter((r) => !r.readAt);
      const reminderCard = reminderList.length ? `
        <div class="reminder-card card" id="student-reminders">
          <div class="reminder-head">
            <div><span class="reminder-badge">老师提醒</span><b>${unreadReminders.length ? `${unreadReminders.length} 条未读` : '全部已读'}</b></div>
            ${unreadReminders.length > 1 ? '<button class="btn small" id="reminders-read-all">全部标为已读</button>' : ''}
          </div>
          <div class="reminder-list">
            ${reminderList.slice(0, 5).map((r) => `
              <div class="reminder-item ${r.readAt ? 'is-read' : ''}">
                <div class="reminder-main">
                  <div class="reminder-meta"><b>${r.classId ? `<a class="reminder-entity-link" href="#/student/class/${r.classId}?tab=study&sec=notices">${esc(r.className || '课程提醒')}</a>` : esc(r.className || '课程提醒')}</b><span>${esc(r.teacherName || '任课教师')} · ${fmtDateTime(r.createdAt)}</span>${r.readAt ? '<span class="tag grey">已读</span>' : '<span class="tag amber">未读</span>'}</div>
                  <div class="reminder-msg">${esc(r.message)}</div>
                </div>
                ${r.readAt ? '' : `<button class="btn small primary" data-reminder-read="${r.id}">知道了</button>`}
              </div>`).join('')}
          </div>
        </div>` : '';
      const chatUnread = ov.chatUnread || { total: 0, items: [] };
      const chatBanner = (chatUnread.items || []).length ? `
        <div class="reminder-card card v5-chat-banner" id="student-chat-banner">
          <div class="reminder-head"><div><span class="reminder-badge">班级群聊</span><b>${chatUnread.total} 条新消息</b></div></div>
          <div class="reminder-list">
            ${chatUnread.items.map((c) => `<div class="reminder-item">
              <div class="reminder-main"><div class="reminder-meta"><b><a class="reminder-entity-link" href="#/student/class/${c.classId}?tab=interact&sec=chat">${esc(c.className)}</a></b><span>${c.count} 条未读</span></div></div>
              <a class="btn small primary" href="#/student/class/${c.classId}?tab=interact&sec=chat">进入群聊 →</a>
            </div>`).join('')}
          </div>
        </div>` : '';
      const annList = ov.announcements || [];
      const annBanner = annList.length ? `
        <div class="reminder-card card v4-home-notice" id="student-announcements">
          <div class="reminder-head"><div><span class="reminder-badge">课程通知</span><b>${annList.length} 条未读</b></div></div>
          <div class="reminder-list">
            ${annList.slice(0, 4).map((a) => `<div class="reminder-item">
              <div class="reminder-main">
                <div class="reminder-meta"><b><a class="reminder-entity-link" href="#/student/class/${a.classId}?tab=study&sec=notices">${esc(a.className || '课程通知')}</a></b><span>${fmtDateTime(a.createdAt)}</span>${a.pinned ? '<span class="tag amber">置顶</span>' : '<span class="tag amber">未读</span>'}</div>
                <div class="reminder-msg"><b>${esc(a.title)}</b>：${esc(String(a.content || '').slice(0, 140))}${String(a.content || '').length > 140 ? '…' : ''}</div>
              </div>
              <div class="v4-actions"><a class="btn small" href="#/student/class/${a.classId}?tab=study&sec=notices">进入班级</a><button type="button" class="btn small primary" data-home-ann-read="${a.id}">知道了</button></div>
            </div>`).join('')}
          </div>
        </div>` : '';
      appEl.innerHTML = `
      ${topbar()}
      <main class="page">
        <div class="hero">
          <div>
            <div class="eyebrow">学员工作台</div>
            <h1>${greeting()}，${esc(state.me.name)}</h1>
            <p class="sub">${todayText()} · 课程进度、任务点、课堂签到与正式考试都在这一页；拿不准的事，先问问 AI 助手</p>
          </div>
          <div class="hero-actions">
            <a class="btn primary" href="#/assistant">问 AI 助手 →</a>
            <a class="btn" href="${esc(state.links.pc)}" target="_blank" rel="noopener">进入学习端 ↗</a>
            <a class="btn" href="${esc(state.links.h5)}" target="_blank" rel="noopener">手机 H5 ↗</a>
            <a class="btn" href="${esc(state.links.exam)}" target="_blank" rel="noopener">考试系统 ↗</a>
          </div>
        </div>
        ${activeBanner}
        ${rushBanner}
        ${examBanner}
        ${quizBanner}
        ${hwBanner}
        ${annBanner}
        ${chatBanner}
        ${reminderCard}
        ${studyPlan ? `<section class="card study-plan-card" id="home-study-plan" aria-label="今天学什么">
          <div class="study-plan-head"><div><div class="eyebrow">今日学习计划 · ${esc(studyPlan.date || '')}</div><h2>今天学什么</h2><p class="small muted">按掌握情况与到期复习自动排好，已完成 ${Number(studyPlan.summary?.done) || 0} / ${Number(studyPlan.summary?.total) || 0} 项</p></div><a class="btn small" href="#/review">查看全部计划 →</a></div>
          <div class="study-plan-items">${(studyPlan.items || []).slice(0, 3).map((it) => `<div class="study-plan-item ${it.done ? 'is-done' : ''}"><button type="button" class="plan-check" data-home-plan-check="${esc(it.key)}" data-plan-done="${it.done ? '1' : '0'}" aria-label="${it.done ? '取消完成' : '标记完成'}">${it.done ? '✓' : '○'}</button><div class="grow"><a href="${esc(it.href || '#/review')}"><b>${esc(it.title)}</b></a><small>${esc(it.desc || '')}</small></div></div>`).join('')}</div>
        </section>` : ''}
        <div class="stat-grid">
          <a class="stat stat-link" href="#/student?focus=classes"><div class="k">在学班级</div><div class="v">${s.classCount}</div><div class="note">已加入的教学班</div></a>
          <a class="stat stat-link" href="#/learn"><div class="k">在学课程</div><div class="v">${s.courseCount}</div><div class="note">平均进度 ${s.avgProgress}%</div></a>
          <a class="stat stat-link" href="${classes[0] ? `#/student/class/${classes[0].id}?tab=study&sec=courses` : '#/student?focus=classes'}"><div class="k">任务点完成</div><div class="v">${s.taskDone}<small>/ ${s.taskTotal}</small></div><div class="note">${s.taskTotal ? Math.round((s.taskDone / s.taskTotal) * 100) : 0}% 已完成</div></a>
          <a class="stat accent stat-link" href="#/analysis"><div class="k">累计学习时长</div><div class="v">${durationVal}<small>${durationUnit}</small></div><div class="note">课堂签到 ${s.signinCount} 次</div></a>
        </div>
        <div class="grid-2">
          <section id="student-classes">
            <div class="section-title">我的班级 <span class="count">${classes.length}</span></div>
            ${classes.length ? `<div class="class-grid">${classes.map((c) => {
              const pct = c.taskTotal ? Math.round((c.taskDone / c.taskTotal) * 100) : 0;
              return `<article class="class-card class-card-link" data-class-href="#/student/class/${c.id}" role="link" tabindex="0" aria-label="进入班级：${esc(c.name)}">
                <div class="flex items-center justify-between"><h3>${esc(c.name)}</h3><span class="tag teal">${esc(c.term || '本学期')}</span></div>
                <div class="meta"><span>任课教师：${esc(c.teacher_name || '—')}</span><span>·</span><span>${c.member_count} 名学员</span></div>
                <div class="nums"><span><b>${c.course_count}</b>门课程</span><span><b>${c.taskDone}</b>/ ${c.taskTotal} 个任务点</span></div>
                ${Number(c.unreadChat) > 0 ? `<div class="small" style="margin-top:6px;color:var(--amber);font-weight:600">班级群聊有 ${Number(c.unreadChat)} 条新消息 →</div>` : ''}
                <div class="bar-row"><div class="bar"><i style="width:${pct}%"></i></div><span class="pct">${pct}%</span></div>
                <div class="foot"><span class="muted small">点击卡片进入班级查看课程</span><button class="btn small primary" data-class-id="${c.id}">进入班级 →</button></div>
              </article>`;
            }).join('')}</div>` : `<div class="card"><div class="empty"><div class="big empty-mark" aria-hidden="true"></div>还没有加入班级<br/><span class="small">请联系任课教师将你加入教学班</span></div></div>`}
          </section>
          <aside class="stack">
            <div class="card ai-entry-card">
              <div class="card-head"><h2>AI 助手</h2><span class="hint">StudyFlow 驱动</span></div>
              <p class="small muted">排待办、看任务点、讲错题，回答会结合你的学习数据。</p>
              <a class="btn primary" style="width:100%;justify-content:space-between;margin-top:16px" href="#/assistant"><span>问问学习不通 AI</span><span>→</span></a>
            </div>
            ${wrongEntryCard}
            <div class="card">
              <div class="card-head"><h2>快捷入口</h2><span class="hint">常用入口</span></div>
              <div class="stack">
                <a class="btn" style="width:100%;justify-content:space-between" href="${esc(state.links.pc)}" target="_blank" rel="noopener"><span>PC 学习端 · 看课 / 看视频</span><span>↗</span></a>
                <a class="btn" style="width:100%;justify-content:space-between" href="${esc(state.links.h5)}" target="_blank" rel="noopener"><span>手机 H5 · 随身学习</span><span>↗</span></a>
                <a class="btn" style="width:100%;justify-content:space-between" href="${esc(state.links.exam)}" target="_blank" rel="noopener"><span>SurveyKing · 考试与题库</span><span>↗</span></a>
                <a class="btn" style="width:100%;justify-content:space-between" href="#/analysis"><span>学习分析 · 我的知识图谱与薄弱点</span><span>→</span></a>
                <a class="btn" style="width:100%;justify-content:space-between" href="#/learn"><span>内置课程中心 · 深度学习核心课</span><span>→</span></a>
                <a class="btn" style="width:100%;justify-content:space-between" href="#/resources"><span>开放资源中心 · 公开课 / 电子书 / 期刊</span><span>→</span></a>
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
      $$('[data-class-href]').forEach((card) => {
        card.addEventListener('click', (ev) => {
          if (ev.target.closest('button, a')) return;
          location.hash = card.dataset.classHref;
        });
        card.addEventListener('keydown', (ev) => {
          if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === card) {
            ev.preventDefault();
            location.hash = card.dataset.classHref;
          }
        });
      });
      if (params.get('focus') === 'classes') {
        setTimeout(() => {
          const el = $('#student-classes');
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
      }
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
      $$('[data-location-signin]').forEach((b) => bindLocationSignin(b, Number(b.dataset.locationSignin), renderStudentHome));
      $$('[data-rush-id]').forEach((b) => b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          const r = await api(`/api/student/rush/${b.dataset.rushId}/respond`, { method: 'POST' });
          toast(r.already ? `你已抢答过：第 ${r.rank} 名` : `抢答成功：第 ${r.rank} 名`, 'ok');
          renderStudentHome();
        } catch (e) { toast(e.message, 'error'); b.disabled = false; }
      }));
      $$('[data-reminder-read]').forEach((b) => b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          await api(`/api/student/reminders/${b.dataset.reminderRead}/read`, { method: 'POST' });
          toast('已标记为已读', 'ok');
          renderStudentHome();
        } catch (e) { toast(e.message, 'error'); b.disabled = false; }
      }));
      const readAllBtn = $('#reminders-read-all');
      if (readAllBtn) readAllBtn.addEventListener('click', async () => {
        readAllBtn.disabled = true;
        try {
          const r = await api('/api/student/reminders/read-all', { method: 'POST' });
          toast(`已将 ${r.count || 0} 条提醒标为已读`, 'ok');
          renderStudentHome();
        } catch (e) { toast(e.message, 'error'); readAllBtn.disabled = false; }
      });
      $$('[data-home-ann-read]').forEach((b) => b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          await api(`/api/student/announcements/${b.dataset.homeAnnRead}/read`, { method: 'POST' });
          toast('课程通知已标为已读', 'ok');
          renderStudentHome();
        } catch (e) { toast(e.message, 'error'); b.disabled = false; }
      }));
      $$('[data-home-plan-check]').forEach((b) => b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          await api('/api/student/study-plan/check', { method: 'POST', body: { key: b.dataset.homePlanCheck, done: b.dataset.planDone !== '1' } });
          renderStudentHome();
        } catch (e) { toast(e.message, 'error'); b.disabled = false; }
      }));
      if (v12) v12.afterStudentHome();
    } catch (e) {
      if (state.me) appEl.innerHTML = `${topbar()}<main class="page"><div class="card"><div class="empty">${esc(e.message)}</div></div></main>`;
    }
  }

  async function renderStudentClass(id, params = new URLSearchParams()) {
    clearTimer();
    try {
      const d = await api(`/api/student/classes/${id}`);
      const cls = d.cls;
      const activeSignins = d.signins.filter((s) => s.active);
      const exams = d.exams || [];
      const rushes = d.rushes || [];
      const activeRush = rushes.find((r) => r.status === 'open');
      const pastRushes = rushes.filter((r) => r.status !== 'open').slice(0, 3);
      const groups = d.groups;
      const rushHtml = `
        ${activeRush ? `
          <div class="rush-live">
            <div class="rush-question">${esc(activeRush.question)}</div>
            <div class="flex justify-between items-center gap8 wrap small">
              <span class="muted">已抢答 <b>${activeRush.respondedCount}</b> 人${activeRush.myRank ? ` · 你第 ${activeRush.myRank} 名` : ''}</span>
              ${activeRush.myRank ? `<span class="tag green">抢答成功 · 第 ${activeRush.myRank} 名</span>` : '<span class="tag amber">进行中</span>'}
            </div>
            ${activeRush.myRank ? '' : `<button class="btn warm" data-rush-id="${activeRush.id}" style="width:100%">抢答！手快有奖</button>`}
            ${activeRush.responses.length ? `<ol class="rush-board">${rushBoardHtml(activeRush.responses.slice(0, 3))}</ol>` : ''}
          </div>` : `<div class="empty"><div class="big empty-mark" aria-hidden="true"></div>暂无进行中的抢答</div>`}
        ${pastRushes.length ? `<div class="rush-past">${pastRushes.map((r) => `
          <div class="rush-past-row"><span class="grow">${esc(r.question)}</span>${r.myRank ? `<span class="tag teal">第 ${r.myRank} 名</span>` : '<span class="tag grey">未参与</span>'}<span class="small muted">${r.respondedCount} 人</span></div>`).join('')}</div>` : ''}`;
      const liveBanner = d.live ? `<div class="v4-live-banner"><span class="pulse"></span><div class="txt"><b>直播课堂进行中 · ${esc(d.live.title)}</b><span>老师正在直播，点右侧直达直播课堂</span></div><a class="btn warm" href="#/student/class/${id}?tab=study&sec=live">查看直播 →</a></div>` : '';
      const stQuizzes = d.quizzes || [];
      const stHomeworks = d.homeworks || [];
      const pendingQuizCount = stQuizzes.filter((z) => z.status === 'open' && !(z.my && z.my.submitted)).length;
      const pendingHomeworkCount = stHomeworks.filter((z) => z.status === 'open' && !z.overdue && !(z.my && z.my.submitted)).length;
      const banners = liveBanner + activeSignins.map((s) => {
        const mode = s.mode || 'code';
        let action = '';
        let sub = '';
        if (s.signed) {
          action = '<span class="tag green">已签到</span>';
          sub = `截止 ${fmtClock(s.expiresAt || s.expires_at)} · 你已签到 ✓`;
        } else if (mode === 'gesture') {
          sub = `截止 ${fmtClock(s.expiresAt || s.expires_at)} · 照着老师投屏的手势，在下方依次连接至少 4 个点`;
        } else if (mode === 'location') {
          action = `<button class="btn warm" data-location-signin="${s.id}">定位签到</button>`;
          sub = `截止 ${fmtClock(s.expiresAt || s.expires_at)} · 需在「${esc(s.placeName || '课堂地点')}」${s.radiusM || 100} 米范围内，允许浏览器获取位置后签到`;
        } else {
          action = `<input class="input code-input" maxlength="6" placeholder="签到码" aria-label="签到码" /><button class="btn warm" data-action="student-signin">立即签到</button>`;
          sub = `截止 ${fmtClock(s.expiresAt || s.expires_at)} · 输入老师投屏的签到码`;
        }
        return `
        <div class="signin-banner ${mode !== 'code' ? 'signin-banner-ext' : ''}">
          <span class="pulse"></span>
          <div class="txt"><b>课堂签到进行中 · <a class="banner-entity-link" href="#/student/class/${id}?tab=checkin&sec=records">${esc(s.title)}</a> <span class="tag ${mode === 'code' ? 'grey' : 'teal'}">${signinModeText(mode)}</span></b><span>${sub}</span></div>
          ${action}
          ${mode === 'gesture' && !s.signed ? `
          <div class="gesture-signin-box">
            <div class="gesture-builder">
              <div id="gesture-pad-${s.id}"></div>
              <div class="gesture-side">
                <div class="small muted" id="gesture-hint-${s.id}">请依次点击 3×3 点位，至少 4 个点</div>
                <button type="button" class="btn warm" id="gesture-submit-${s.id}" disabled>完成手势签到</button>
                <span class="small muted">手势不显示在手机上，请对照老师投屏或教师端画面绘制；每次验证 25 秒内有效，点错可刷新页面重来。</span>
              </div>
            </div>
          </div>` : ''}
        </div>`;
      }).join('');

      appEl.innerHTML = `
      ${topbar()}
      <main class="page">
        <nav class="page-crumbs" aria-label="面包屑">
          <button type="button" class="crumb-link" id="back-home">学习工作台</button>
          <span class="crumb-sep">/</span>
          <span>班级空间</span>
          <span class="crumb-sep">/</span>
          <b>${esc(cls.name)}</b>
        </nav>
        <div class="hero">
          <div>
            <h1>${esc(cls.name)}</h1>
            <p class="sub">${esc(cls.term || '本学期')} · 任课教师 ${esc(cls.teacher_name || '—')}<span class="nowrap"> · ${cls.member_count} 名学员</span></p>
          </div>
          <div class="hero-actions"><a class="btn primary" href="${esc(state.links.pc)}" target="_blank" rel="noopener">进入学习端 ↗</a></div>
        </div>
        ${banners}
        <div class="class-overview student-overview" aria-label="班级快捷入口">
          <a class="ov ov-link" href="#/student/class/${id}?tab=study&sec=courses"><span>班级课程</span><b>${d.courses.length}<small>门</small></b><em>查看课时与任务点</em></a>
          <a class="ov ov-link" href="#/student/class/${id}?tab=study&sec=quiz"><span>随堂测验</span><b>${pendingQuizCount}<small>待完成</small></b><em>共 ${stQuizzes.length} 个测验</em></a>
          <a class="ov ov-link" href="#/student/class/${id}?tab=study&sec=homework"><span>作业</span><b>${pendingHomeworkCount}<small>待完成</small></b><em>共 ${stHomeworks.length} 份作业</em></a>
          <a class="ov ov-link" href="#/student/class/${id}?tab=study&sec=resources"><span>课程资料</span><b>${(d.resources || []).length}<small>份</small></b><em>在线预览与下载</em></a>
        </div>
        <div class="workspace-tabs" role="tablist" aria-label="班级空间">
          <button class="workspace-tab" data-workspace-tab="study" role="tab" aria-selected="true"><b><span class="tab-no">1</span>学习与作业</b><span>课程、测验、考试与作业</span></button>
          <button class="workspace-tab" data-workspace-tab="interact" role="tab" aria-selected="false"><b><span class="tab-no">2</span>课堂互动</b><span>抢答、投票、分组与讨论</span></button>
          <button class="workspace-tab" data-workspace-tab="checkin" role="tab" aria-selected="false"><b><span class="tab-no">3</span>签到与提示</b><span>出勤记录与使用说明</span></button>
        </div>
        <div class="student-panel" data-panel="study" role="tabpanel"></div>
        <div class="student-panel hidden" data-panel="interact" role="tabpanel"></div>
        <div class="student-panel hidden" data-panel="checkin" role="tabpanel"></div>
        <div class="grid-2" id="workspace-source">
          <section>
            <div class="student-block" data-panel-card="study" data-panel-order="0" data-panel-section="notices">
              <div class="section-title">课程通知 <span class="count">${(d.announcements || []).length}</span></div>
              <div class="card" id="student-notices">${announcementItemsHtml(d.announcements || [], { teacher: false })}</div>
            </div>

            <div class="student-block" data-panel-card="study" data-panel-order="0.5" data-panel-section="live" id="student-live-card">
              <div class="section-title">直播课堂 ${d.live ? '<span class="tag amber">直播中</span>' : ''}</div>
              <div class="card v4-live-card">${d.live ? `<div class="card-head" style="margin-bottom:10px"><h2>${esc(d.live.title)}</h2><span class="hint">${fmtDateTime(d.live.createdAt)} 开播</span></div>${liveVideoHtml(d.live)}` : `<div class="empty" style="padding:20px 10px"><div class="big empty-mark" aria-hidden="true"></div>当前没有直播，老师开播后这里会出现观看入口</div>`}${(d.liveRecordings || []).length ? `<div class="v4-live-history" style="margin-top:12px"><div class="small muted mb8">直播回放</div>${d.liveRecordings.slice(0, 6).map((r) => `<div class="v4-live-his-row"><span class="grow">${esc(r.title)}</span><span class="small muted">${fmtDateTime(r.createdAt)}</span><button type="button" class="btn small" data-replay-url="${esc(r.replayUrl)}" data-replay-title="${esc(r.title)}">观看回放</button></div>`).join('')}</div>` : ''}</div>
            </div>

            <div class="student-block" data-panel-card="study" data-panel-order="1" data-panel-section="courses" id="student-courses">
            <div class="section-title">班级课程 <span class="count">${d.courses.length}</span></div>
            ${d.courses.length ? d.courses.map((c) => `
              <article class="course-card">
                <button type="button" class="course-cover course-cover-btn" data-open-course="${c.id}" data-href="${esc(c.href)}" aria-label="打开课程：${esc(c.title)}">
                  ${c.coverUrl ? `<img src="${esc(c.coverUrl)}" alt="" class="course-cover-img" />` : ''}
                  <span class="tag">${c.is_required ? '必修' : '选修'}</span>
                  <span class="t ${c.coverUrl ? 'as-fallback' : ''}">${esc(c.title)}</span>
                </button>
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
              </article>`).join('') : `<div class="card"><div class="empty"><div class="big empty-mark" aria-hidden="true"></div>老师还没有为班级添加课程</div></div>`}
            </div>

            <div class="student-block" data-panel-card="interact" data-panel-order="1" data-panel-section="rush">
              <div class="section-title">课堂抢答 <span class="count">${rushes.length}</span></div>
              <div class="card rush-card">${rushHtml}</div>
            </div>

            <div class="student-block" data-panel-card="study" data-panel-order="2" data-panel-section="quiz" id="student-quiz-block">
            <div class="section-title">随堂测验 <span class="count">${(d.quizzes || []).length}</span></div>
            ${(d.quizzes || []).length ? `<div class="card quiz-list">${d.quizzes.map((z) => {
              const my = z.my || {};
              return `<div class="quiz-row">
                <div class="quiz-ic">测</div>
                <div class="grow">
                  <div class="flex items-center gap8 wrap"><button type="button" class="row-title-link" data-quiz-id="${z.id}">${esc(z.title)}</button>
                    ${z.status === 'open' ? '<span class="tag amber">进行中</span>' : '<span class="tag grey">已结束</span>'}
                    ${my.submitted ? (my.passed ? '<span class="tag green">已及格</span>' : '<span class="tag red">未及格</span>') : ''}
                    ${my.canRetake ? '<span class="tag teal">可重答</span>' : ''}
                  </div>
                  <div class="small muted">${esc(z.courseTitle || '未关联课程')} · ${z.questionCount} 道题 · 及格线 ${z.passScore} 分${my.maxAttempts === 1 ? ' · 仅 1 次作答' : my.maxAttempts === 0 ? ' · 不限次数取最高' : ` · 最多 ${my.maxAttempts} 次取最高`}${my.submitted ? ` · 已作答 ${my.attemptsUsed} 次，最高 <b>${my.score}</b> 分（答对 ${my.correctCount}/${my.totalCount}）` : ''}</div>
                </div>
                ${my.submitted && z.status === 'open' && my.canRetake ? `<button class="btn small primary" data-quiz-id="${z.id}">再答一次（第 ${my.attemptsUsed + 1} 次）</button>` : my.submitted ? `<button class="btn small" data-quiz-id="${z.id}">查看答卷</button>` : z.status === 'open' ? `<button class="btn small primary" data-quiz-id="${z.id}">开始作答 →</button>` : '<span class="small muted">未参加</span>'}
              </div>`;
            }).join('')}</div>` : `<div class="card"><div class="empty"><div class="big empty-mark" aria-hidden="true"></div>老师还没有发布随堂测验</div></div>`}
            </div>

            <div class="student-block" data-panel-card="study" data-panel-order="3" data-panel-section="exam" id="student-exam-block">
            <div class="section-title">正式考试 <span class="count">${exams.length}</span><span class="muted small" style="font-family:var(--sans);font-weight:400;margin-left:6px">SurveyKing 引擎 · 自动判分</span></div>
            ${exams.length ? `<div class="card exam-list">${exams.map((e) => {
              const my = e.my || {};
              const open = e.state === 'open';
              const myPending = !!my.pendingGrade;
              const ruleText = `${e.maxAttempts === 0 ? '不限作答次数' : `最多作答 ${e.maxAttempts} 次`} · 取最高分${e.shuffleOptions ? ' · 选项乱序' : ''}`;
              const canRetake = !!(my.submitted && my.canRetake);
              return `<div class="exam-row">
                <div class="exam-ic">考</div>
                <div class="grow">
                  <div class="flex items-center gap8 wrap"><button type="button" class="row-title-link" data-exam-id="${e.id}">${esc(e.title)}</button>
                    ${my.submitted ? (myPending ? `<span class="tag amber">待批改 · 自动判分 ${my.objectiveScore} 分</span>` : (my.passed ? `<span class="tag green">已及格 · 最高 ${my.score} 分</span>` : `<span class="tag red">未及格 · 最高 ${my.score} 分</span>`)) : open ? '<span class="tag amber">待完成</span>' : e.state === 'not_started' ? '<span class="tag grey">未开考</span>' : e.state === 'closed' ? '<span class="tag grey">已结束</span>' : '<span class="tag grey">已截止</span>'}
                    ${canRetake ? `<span class="tag teal">可再考${my.attemptsLeft == null ? ' · 不限次' : ` · 还剩 ${my.attemptsLeft} 次`}</span>` : ''}
                  </div>
                  <div class="small muted">${esc(e.courseTitle || '未关联课程')} · ${e.questionCount} 题${(e.manualCount || e.autoCodeCount) ? `（${[e.manualCount ? `${e.manualCount} 道人工阅卷` : '', e.autoCodeCount ? `${e.autoCodeCount} 道编程自动评测` : ''].filter(Boolean).join(' · ')}）` : ''} · 总分 ${e.totalScore} 分 · 及格线 ${e.passScore} 分 · ${ruleText} · ${e.durationMin ? `限时 ${e.durationMin} 分钟` : '不限时'}${e.startAt ? ` · 开考 ${fmtDateTime(e.startAt)}` : ''}${e.endAt ? ` · 截止 ${fmtDateTime(e.endAt)}` : ''}${my.submitted ? ` · 已作答 ${my.attemptsUsed} 次${myPending ? ` · 自动判分 <b>${my.objectiveScore}</b> 分，人工阅卷题待教师批改` : ` · 最高分 <b>${my.score}</b> / ${my.totalScore} 分`}${my.pendingCount ? ` · 另有 ${my.pendingCount} 次待批改` : ''}` : ''}</div>
                </div>
                ${my.submitted ? `<button class="btn small${canRetake ? ' primary' : ''}" data-exam-id="${e.id}">${canRetake ? '查看成绩 / 再考 →' : (myPending ? '查看进度' : '查看成绩')}</button>` : open ? `<button class="btn small primary" data-exam-id="${e.id}">进入考试 →</button>` : e.state === 'not_started' ? '<span class="small muted">未到开考时间</span>' : `<button class="btn small" data-exam-id="${e.id}">查看</button>`}
              </div>`;
            }).join('')}</div>` : `<div class="card"><div class="empty"><div class="big empty-mark" aria-hidden="true"></div>老师还没有发布正式考试</div></div>`}
            </div>

            <div class="student-block" data-panel-card="study" data-panel-order="4" data-panel-section="homework" id="student-homework-block">
            <div class="section-title">作业 <span class="count">${(d.homeworks || []).length}</span></div>
            ${(d.homeworks || []).length ? `<div class="card hw-list">${d.homeworks.map((z) => {
              const my = z.my || {};
              const closed = z.status !== 'open' || z.overdue;
              return `<div class="hw-row">
                <div class="hw-ic">作</div>
                <div class="grow">
                  <div class="flex items-center gap8 wrap"><button type="button" class="row-title-link" data-hw-id="${z.id}">${esc(z.title)}</button>
                    ${my.graded ? (my.passed ? '<span class="tag green">已及格</span>' : '<span class="tag red">未及格</span>') : my.submitted ? '<span class="tag teal">已交 · 待批改</span>' : closed ? '<span class="tag grey">已结束</span>' : '<span class="tag amber">待完成</span>'}
                  </div>
                  <div class="small muted">${esc(z.courseTitle || '未关联课程')} · ${z.deadline ? `截止 ${fmtDateTime(z.deadline)}` : '不限截止时间'} · 及格线 ${z.passScore} 分${(z.attachments && z.attachments.length) ? ` · 作业附件 ${z.attachments.length}` : ''}${(my.attachments && my.attachments.length) ? ` · 我的附件 ${my.attachments.length}` : ''}${my.graded ? ` · 我的成绩 <b>${my.score}</b> 分` : ''}</div>
                </div>
                <button class="btn small ${!my.submitted && !closed ? 'primary' : ''}" data-hw-id="${z.id}">${my.submitted ? (my.graded ? '查看作业' : '查看 / 修改') : closed ? '查看' : '去做作业 →'}</button>
              </div>`;
            }).join('')}</div>` : `<div class="card"><div class="empty"><div class="big empty-mark" aria-hidden="true"></div>老师还没有发布作业</div></div>`}
            </div>

            <div class="student-block" data-panel-card="study" data-panel-order="5" data-panel-section="resources" id="student-resources">
              <div class="section-title">课程资料 <span class="count">${(d.resources || []).length}</span></div>
              <div class="card">${resourceItemsHtml(d.resources || [], { teacher: false })}</div>
            </div>

            <div class="card" id="chat-card" data-panel-card="interact" data-panel-order="1" data-panel-section="chat">
              <div class="card-head"><h2>班级群聊 <span class="muted small" style="font-family:var(--sans)">消息 <span id="chat-count">${(d.chatMessages || []).length}</span></span></h2><span class="hint">老师与同学都在这里 · 每 3 秒自动刷新</span></div>
              ${chatPanelHtml({ classId: cls.id, messages: d.chatMessages || [], role: 'student' })}
            </div>

            <div class="student-block" data-panel-card="interact" data-panel-order="4" data-panel-section="discussion" id="student-discussion-block">
              <div class="flex items-center justify-between" style="margin:0 0 14px">
                <div class="section-title" style="margin:0">主题讨论 <span class="count">${(d.discussions || []).length}</span></div>
                <button class="btn small" id="student-new-discussion">＋ 发起讨论</button>
              </div>
              <div class="card">${discussionListHtml(d.discussions, '还没有主题讨论，来发起第一个话题吧', 'student')}</div>
            </div>
          </section>
          <aside class="stack">
            <div class="card" data-panel-card="interact" data-panel-order="2" data-panel-section="poll" id="student-poll-card">
              <div class="card-head"><h2>课堂投票</h2><span class="hint">${(d.polls || []).length} 个</span></div>
              ${(d.polls || []).length ? (d.polls || []).map((p) => `
                <div class="poll-item">
                  <div class="flex justify-between items-center gap8">
                    <b>${esc(p.question)}</b>
                    <div class="flex gap8">${p.anonymous ? '<span class="tag teal">匿名</span>' : ''}${p.status === 'open' ? '<span class="tag amber">进行中</span>' : '<span class="tag grey">已结束</span>'}</div>
                  </div>
                  ${p.myVoted || p.myVote != null || p.status !== 'open' ? `${pollResultsHtml(p)}<div class="small muted">共 ${p.totalVotes} 人投票${p.anonymous ? ` · 匿名投票${p.myVoted ? ' · 你已投票' : ' · 你未参与'}` : `${p.myVote != null ? ` · 你投了「${esc(p.options[p.myVote].text)}」` : ' · 你未参与'}`}</div>`
                    : `<form class="poll-form" data-poll-form="${p.id}">
                        ${p.options.map((o, i) => `<label class="poll-opt"><input type="radio" name="poll-${p.id}" value="${i}" /><span>${esc(o.text)}</span></label>`).join('')}
                        ${p.anonymous ? '<div class="small muted">匿名投票：投完才能看到票数，不展示谁投了什么</div>' : ''}
                        <button class="btn small primary" type="submit">投一票</button>
                      </form>`}
                </div>`).join('') : `<div class="empty"><div class="big empty-mark" aria-hidden="true"></div>老师还没有发起投票</div>`}
            </div>
            <div class="card" data-panel-card="interact" data-panel-order="3" data-panel-section="group" id="student-group-card">
              <div class="card-head"><h2>我的分组</h2><span class="hint">${groups ? `${esc(groups.title)} · ${fmtDateTime(groups.createdAt)}` : '随机分组'}</span></div>
              ${groups ? `
                ${groups.myGroupIndex ? `<div class="my-group-banner">你在 <b>第 ${groups.myGroupIndex} 组</b> · 共 ${groups.groupCount} 组 · ${groups.groups.reduce((a, g) => a + (g.members || []).length, 0)} 人</div>` : `<div class="small muted mb8">最新一次随机分组（你不在名单中，可能分组后加入班级）</div>`}
                <div class="group-grid">${groups.groups.map((g) => `
                  <div class="group-card ${g.index === groups.myGroupIndex ? 'mine' : ''}">
                    <div class="group-title"><span>${esc(g.name)}</span><span class="small muted">${(g.members || []).length} 人</span></div>
                    <div class="group-members">${(g.members || []).map((m) => `<span class="group-chip ${Number(m.id) === Number(state.me.id) ? 'me' : ''}">${esc(m.name)}</span>`).join('')}</div>
                  </div>`).join('')}</div>`
                : `<div class="empty" style="padding:18px 10px"><div class="big empty-mark" aria-hidden="true"></div>老师还没有分组</div>`}
            </div>
            <div class="card" data-panel-card="checkin" data-panel-order="1" data-panel-section="records" id="student-checkin-card">
              <div class="card-head"><h2>签到记录</h2><span class="hint">最近 10 次</span></div>
              ${d.signins.length ? `<table class="table">
                <thead><tr><th>签到</th><th>时间</th><th>状态</th></tr></thead>
                <tbody>${d.signins.map((s) => `<tr>
                  <td><b>${esc(s.title)}</b> <span class="tag ${s.mode === 'code' || !s.mode ? 'grey' : 'teal'}">${signinModeText(s.mode)}</span></td>
                  <td class="muted">${fmtDateTime(s.created_at)}</td>
                  <td>${s.signed ? '<span class="tag green">已签到</span>' : s.active ? '<span class="tag amber">进行中</span>' : '<span class="tag grey">未签到</span>'}</td>
                </tr>`).join('')}</tbody>
              </table>` : `<div class="empty"><div class="big empty-mark" aria-hidden="true"></div>暂无签到记录</div>`}
            </div>
            <div class="card" data-panel-card="checkin" data-panel-order="2" data-panel-section="tips" id="student-tips-card">
              <div class="card-head"><h2>学习提示</h2></div>
              <p class="small muted" style="line-height:1.9">· 视频课时需要看完（进度 100%）才会被计入任务点；<br/>· 点「去学习」会在学习端打开对应课程；<br/>· 老师发起签到时，可按投屏提示输入签到码 / 扫码，或按投屏手势在班级页绘制手势、在范围内打开定位签到；<br/>· 老师随机分组后，可在「我的分组」查看自己所在小组与成员；<br/>· 随堂测验提交后立即出分，达到及格线即自动完成对应任务点，支持多次作答取最高分；<br/>· 作业提交后、老师批改前可反复修改；老师批改达到及格线后自动完成「作业及格」任务点；<br/>· 正式考试由 SurveyKing 引擎计时判分：点「进入考试」即开始计时，交卷立即出分并展示逐题得分与正确答案，达到及格线自动完成「考试及格」任务点；<br/>· 课堂投票每人一票，投完即时看到各选项得票，匿名投票不展示谁投了什么；课堂抢答由老师发起，点击「抢答！」按提交顺序获得名次；主题讨论支持点赞、置顶与精华。</p>
            </div>

            <div class="card" data-panel-card="interact" data-panel-order="5" data-panel-section="whiteboard" id="student-whiteboard-card">
              <div class="card-head"><h2>课堂白板</h2><span class="hint">全班共享 · 可画可清空</span></div>
              <div data-ce-whiteboard></div>
            </div>
            <div class="card" data-panel-card="interact" data-panel-order="6" data-panel-section="competition" id="student-competition-card">
              <div class="card-head"><h2>知识竞赛</h2><span class="hint">倒计时 · 答对 + 速度得分</span></div>
              <div data-ce-competition></div>
            </div>
            <div class="card" data-panel-card="interact" data-panel-order="7" data-panel-section="breakout" id="student-breakout-card">
              <div class="card-head"><h2>分组讨论</h2><span class="hint">按随机分组进入小组 · 组内消息</span></div>
              <div data-ce-breakout></div>
            </div>
            <div class="card" data-panel-card="interact" data-panel-order="8" data-panel-section="hand" id="student-hand-card">
              <div class="card-head"><h2>举手提问</h2><span class="hint">老师端实时可见</span></div>
              <div data-ce-hands></div>
            </div>
          </aside>
        </div>
      </main>`;
      mountPanelCards();
      mountClassroomExtras(appEl, { classId: Number(id), role: 'student', api, toast });
      const studentSections = {
        study: {
          ariaLabel: '学习与作业分区', default: 'courses',
          sections: [
            { key: 'courses', label: '班级课程', count: d.courses.length },
            { key: 'homework', label: '作业', count: stHomeworks.length },
            { key: 'quiz', label: '随堂测验', count: stQuizzes.length },
            { key: 'exam', label: '正式考试', count: exams.length },
            { key: 'resources', label: '课程资料', count: (d.resources || []).length },
            { key: 'notices', label: '课程通知', count: (d.announcements || []).length },
            { key: 'live', label: '直播课堂', dot: !!d.live },
          ],
        },
        interact: {
          ariaLabel: '课堂互动分区', default: 'chat',
          sections: [
            { key: 'chat', label: '班级群聊' },
            { key: 'poll', label: '课堂投票', count: (d.polls || []).length },
            { key: 'rush', label: '课堂抢答', count: rushes.length, dot: !!activeRush },
            { key: 'group', label: '我的分组' },
            { key: 'discussion', label: '主题讨论', count: (d.discussions || []).length },
            { key: 'whiteboard', label: '课堂白板' },
            { key: 'competition', label: '知识竞赛' },
            { key: 'breakout', label: '分组讨论' },
            { key: 'hand', label: '举手提问' },
          ],
        },
        checkin: {
          ariaLabel: '签到与提示分区', default: 'records',
          sections: [
            { key: 'records', label: '签到记录', count: d.signins.length },
            { key: 'tips', label: '学习提示' },
          ],
        },
      };
      const studentFocusMap = {
        chat: ['interact', 'chat'], notice: ['study', 'notices'], live: ['study', 'live'], resources: ['study', 'resources'],
        discussion: ['interact', 'discussion'], courses: ['study', 'courses'], quiz: ['study', 'quiz'], exam: ['study', 'exam'],
        homework: ['study', 'homework'], rush: ['interact', 'rush'], poll: ['interact', 'poll'], group: ['interact', 'group'], whiteboard: ['interact', 'whiteboard'], competition: ['interact', 'competition'], breakout: ['interact', 'breakout'], hand: ['interact', 'hand'],
        signin: ['checkin', 'records'], records: ['checkin', 'records'], tips: ['checkin', 'tips'],
      };
      const studentTabStorageKey = 'xt-tab-student-' + id;
      const studentFocusKey = String(params.get('focus') || '');
      let studentRequestedTab = String(params.get('tab') || '');
      let studentRequestedSec = String(params.get('sec') || '');
      if (studentFocusKey && studentFocusMap[studentFocusKey]) {
        [studentRequestedTab, studentRequestedSec] = studentFocusMap[studentFocusKey];
      } else if (!studentRequestedTab && studentRequestedSec) {
        studentRequestedTab = Object.keys(studentSections).find((tab) => studentSections[tab].sections.some((s) => s.key === studentRequestedSec)) || '';
      }
      const studentWs = (mountPanelSections(studentSections), setupWorkspaceTabs(studentTabStorageKey, 'study', {
        sections: studentSections,
        requestedTab: studentRequestedTab,
        requestedSection: studentRequestedSec,
        syncHash: true,
        baseHash: `#/student/class/${id}`,
      }));
      if (studentFocusKey) {
        const targets = {
          chat: ['#chat-card', '#chat-input'],
          notice: ['#student-notices', ''],
          live: ['#student-live-card', ''],
          resources: ['#student-resources', ''],
          discussion: ['#student-discussion-block', '#student-new-discussion'],
        };
        const pair = targets[studentFocusKey];
        if (pair) {
          const target = $(pair[0]);
          if (target) {
            const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            setTimeout(() => {
              target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
              const focusEl = pair[1] ? $(pair[1]) : null;
              if (focusEl) setTimeout(() => focusEl.focus({ preventScroll: true }), reduce ? 0 : 320);
            }, 60);
          }
        }
        stripHashParam('focus');
      }
      bindTopbar();
      initLivePlayers();
      mountChat({ classId: Number(id), initialMessages: d.chatMessages || [], initialLatestId: d.chatLatestId || 0 });
      $$('[data-announcement-read]').forEach((b) => b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          await api(`/api/student/announcements/${b.dataset.announcementRead}/read`, { method: 'POST' });
          const card = b.closest('.v4-ann');
          if (card) card.classList.add('is-read');
          const foot = b.closest('.v4-ann-foot');
          if (foot) b.outerHTML = '<span class="tag grey">已读</span>';
          toast('已标为已读', 'ok');
        } catch (e) { toast(e.message, 'error'); b.disabled = false; }
      }));
      $('#back-home').addEventListener('click', () => { location.hash = '#/student'; });
      $$('[data-open-course]').forEach((b) => b.addEventListener('click', () => {
        const cid = Number(b.dataset.openCourse);
        api('/api/student/events', { method: 'POST', body: { eventType: 'course_click', courseId: cid, classId: Number(id) } }).catch(() => {});
        window.open(b.dataset.href, '_blank', 'noopener');
      }));
      $$('[data-quiz-id]').forEach((b) => b.addEventListener('click', () => { location.hash = `#/student/quiz/${b.dataset.quizId}`; }));
      $$('[data-exam-id]').forEach((b) => b.addEventListener('click', () => { location.hash = `#/student/exam/${b.dataset.examId}`; }));
      $$('[data-hw-id]').forEach((b) => b.addEventListener('click', () => { location.hash = `#/student/homework/${b.dataset.hwId}`; }));
      $$('.disc-row').forEach((r) => r.addEventListener('click', () => openDiscussionModal('student', Number(r.dataset.discId), () => renderStudentClass(id))));
      $$('[data-like-disc]').forEach((b) => b.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        b.disabled = true;
        try {
          const r = await api(`/api/${b.dataset.likeRole || 'student'}/discussions/${b.dataset.likeDisc}/like`, { method: 'POST' });
          toast(r.liked ? '已点赞' : '已取消点赞', 'ok');
          renderStudentClass(id);
        } catch (e) { toast(e.message, 'error'); b.disabled = false; }
      }));
      $$('[data-rush-id]').forEach((b) => b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          const r = await api(`/api/student/rush/${b.dataset.rushId}/respond`, { method: 'POST' });
          toast(r.already ? `你已抢答过：第 ${r.rank} 名` : `抢答成功：第 ${r.rank} 名`, 'ok');
          renderStudentClass(id);
        } catch (e) { toast(e.message, 'error'); b.disabled = false; }
      }));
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
      $$('[data-location-signin]').forEach((b) => bindLocationSignin(b, Number(b.dataset.locationSignin), () => renderStudentClass(id)));
      activeSignins.filter((s) => (s.mode || 'code') === 'gesture' && !s.signed).forEach((s) => {
        const box = $(`#gesture-pad-${s.id}`);
        const submitBtn = $(`#gesture-submit-${s.id}`);
        if (box && submitBtn) bindGestureSignin(box, s.id, submitBtn, () => renderStudentClass(id));
      });
      if (v12) v12.afterStudentClass(id);
    } catch (e) {
      if (state.me) appEl.innerHTML = `${topbar()}<main class="page"><button class="back-link" id="back-home">← 返回工作台</button><div class="card"><div class="empty">${esc(e.message)}</div></div></main>`;
      const b = $('#back-home'); if (b) b.addEventListener('click', () => { location.hash = '#/student'; });
    }
  }

  // v0.0.20 学员错题本：跨随堂测验与正式考试汇总客观错题，仍可重答的测验只提示不解锁
  // v0.0.21 错题本支持按知识点归类、按状态 / 知识点筛选与「已掌握」标记
  // v0.0.22 错题本支持组错题重练卷、最近重练记录与 CSV 导出
  async function renderWrongBook(params = new URLSearchParams()) {
    let d;
    let practices = [];
    let practiceMeta = { page: 1, pageSize: 5, total: 0, totalPages: 1 };
    let weakKps = [];
    let classList = [];
    const classIdParam = params.get('classId') || 'all';
    const classQ = classIdParam !== 'all' ? `?classId=${encodeURIComponent(classIdParam)}` : '';
    try {
      const [wb, pr, wk, clsData] = await Promise.all([
        api(`/api/student/wrong-book${classQ}`),
        api('/api/student/wrong-book/practices?page=1&pageSize=5').catch(() => ({ practices: [], total: 0, page: 1, pageSize: 5, totalPages: 1 })),
        api(`/api/student/wrong-book/weak-kps${classQ}`).catch(() => ({ knowledgePoints: [] })),
        api('/api/student/classes').catch(() => ({ classes: [] })),
      ]);
      classList = clsData.classes || [];
      d = wb;
      practices = pr.practices || [];
      practiceMeta = {
        page: pr.page || 1, pageSize: pr.pageSize || 5,
        total: pr.total == null ? practices.length : Number(pr.total),
        totalPages: pr.totalPages || 1,
      };
      weakKps = wk.knowledgePoints || [];
    } catch (e) {
      if (state.me) appEl.innerHTML = `${topbar()}<main class="page"><button class="back-link" id="back-home">← 返回学员工作台</button><div class="card"><div class="empty">${esc(e.message)}</div></div></main>`;
      bindTopbar();
      const b = $('#back-home'); if (b) b.addEventListener('click', () => { location.hash = '#/student'; });
      return;
    }
    let statusFilter = ['pending', 'mastered'].includes(params.get('status') || '') ? params.get('status') : 'all';
    let kpFilter = params.get('kp') || 'all';
    let typeFilter = params.get('type') || 'all';

    const trendTag = (k) => {
      const delta = Number(k.delta || 0);
      if (k.trend === 'up') return `<span class="tag green">↑ 进步 +${delta}%</span>`;
      if (k.trend === 'down') return `<span class="tag amber">↓ 需加强 ${delta}%</span>`;
      if (k.trend === 'flat') return '<span class="tag grey">→ 持平</span>';
      return '<span class="tag grey">首次统计</span>';
    };
    const loadPracticePage = async (page) => {
      try {
        const pr = await api(`/api/student/wrong-book/practices?page=${page}&pageSize=${practiceMeta.pageSize || 5}`);
        const totalPages = pr.totalPages || 1;
        if (page > totalPages) return loadPracticePage(totalPages);
        practices = pr.practices || [];
        practiceMeta = {
          page: pr.page || page, pageSize: pr.pageSize || 5,
          total: pr.total == null ? practices.length : Number(pr.total), totalPages,
        };
        paint();
      } catch (e) { toast(e.message, 'error'); }
    };

    const paint = () => {
      const { summary, lockedQuizzes = [], items = [] } = d;
      const kps = summary.knowledgePoints || [];
      if (kpFilter !== 'all' && !kps.some((k) => k.name === kpFilter)) kpFilter = 'all';
      const lockedHtml = lockedQuizzes.length ? `
        <div class="card wrong-locked">
          <div class="flex items-center gap8 wrap"><span class="tag amber">待解锁</span><b style="font-size:16.5px">还有 ${summary.lockedWrongCount} 道错题来自仍可重答的测验</b></div>
          <p class="small muted" style="margin:10px 0 14px;line-height:1.8">为了不提前泄露答案，这些题会在你完成剩余作答机会或老师结束测验后，自动出现在下方错题本里。</p>
          <div class="wrong-locked-list">${lockedQuizzes.map((z) => `
            <a class="wrong-locked-item" href="${esc(z.href)}">
              <span class="wrong-locked-text"><b>${esc(z.title)}</b><small>${esc(z.className || '')} · 当前 ${z.wrongCount} 道错题${z.attemptsLeft == null ? ' · 不限次数' : ` · 还剩 ${z.attemptsLeft} 次`}</small></span>
              <span class="btn small">${z.attemptsLeft === 0 ? '查看测验' : '继续作答 →'}</span>
            </a>`).join('')}</div>
        </div>` : '';

      const statusDefs = [
        { key: 'all', label: '全部', count: summary.totalWrong },
        { key: 'pending', label: '待攻克', count: summary.pending },
        { key: 'mastered', label: '已掌握', count: summary.mastered },
      ];
      const filtersHtml = items.length ? `
        <section class="card wb-filter-card" aria-label="错题筛选">
          ${classList.length > 1 ? `<div class="wb-filter-row"><span class="wb-filter-label">班级 / 学期</span><div class="wb-chips"><button class="wb-chip ${classIdParam === 'all' ? 'active' : ''}" type="button" data-wb-class="all">全部班级</button>${classList.map((c) => `<button class="wb-chip ${String(classIdParam) === String(c.id) ? 'active' : ''}" type="button" data-wb-class="${c.id}">${esc(c.name)}${c.term ? ` · ${esc(c.term)}` : ''}</button>`).join('')}</div></div>` : ''}
          <div class="wb-filter-row">
            <span class="wb-filter-label">学习状态</span>
            <div class="wb-chips">
              ${statusDefs.map((s) => `<button class="wb-chip ${statusFilter === s.key ? 'active' : ''}" type="button" data-wb-status="${s.key}" aria-pressed="${statusFilter === s.key}">${s.label}<span>${s.count}</span></button>`).join('')}
            </div>
          </div>
          ${(() => { const bt = summary.byType || {}; const defs = [['all', '全部题型', summary.totalWrong], ['single', '单选', bt.single || 0], ['multiple', '多选', bt.multiple || 0], ['judge', '判断', bt.judge || 0], ['fill', '填空', bt.fill || 0], ['calc', '计算', bt.calc || 0], ['code', '编程', bt.code || 0]].filter(([k, , n]) => k === 'all' || n > 0); return defs.length > 1 ? `<div class="wb-filter-row"><span class="wb-filter-label">题型</span><div class="wb-chips">${defs.map(([k, label, n]) => `<button class="wb-chip ${typeFilter === k ? 'active' : ''}" type="button" data-wb-type="${k}" aria-pressed="${typeFilter === k}">${label}<span>${n}</span></button>`).join('')}</div></div>` : ''; })()}
          ${kps.length > 1 ? `<div class="wb-filter-row">
            <span class="wb-filter-label">知识点</span>
            <div class="wb-chips">
              <button class="wb-chip ${kpFilter === 'all' ? 'active' : ''}" type="button" data-wb-kp="all" aria-pressed="${kpFilter === 'all'}">全部知识点<span>${summary.totalWrong}</span></button>
              ${kps.map((k) => `<button class="wb-chip ${kpFilter === k.name ? 'active' : ''}" type="button" data-wb-kp="${esc(k.name)}" aria-pressed="${kpFilter === k.name}" title="待攻克 ${k.pending} 道 · 已掌握 ${k.mastered} 道">${esc(k.name)}<span>${k.total}</span></button>`).join('')}
            </div>
          </div>` : ''}
        </section>` : '';

      const visible = items.filter((it) => {
        if (statusFilter === 'pending' && it.mastered) return false;
        if (statusFilter === 'mastered' && !it.mastered) return false;
        if (kpFilter !== 'all' && it.knowledgePoint !== kpFilter) return false;
        if (typeFilter !== 'all' && it.type !== typeFilter) return false;
        return true;
      });

      const kpStatMap = new Map(kps.map((k) => [k.name, k]));
      const trendRows = (weakKps || []).map((k) => {
        const st = kpStatMap.get(k.name);
        return { ...k, pending: st ? st.pending : (k.pending || 0), mastered: st ? st.mastered : (k.mastered || 0) };
      });
      const trendItem = (k) => `<div class="weak-kp-item">
        <div class="weak-kp-row"><b>${esc(k.name)}</b>${trendTag(k)}</div>
        <div class="weak-kp-barline"><div class="bar"><i class="weak-kp-fill ${k.accuracy < 60 ? 'low' : k.accuracy < 80 ? 'mid' : 'high'}" style="width:${k.accuracy}%"></i></div><b>${k.accuracy}%</b></div>
        <div class="small muted">近 5 次测评答对率 ${k.recentAccuracy}%${k.previousAccuracy == null ? '' : ` · 之前 ${k.previousAccuracy}%`} · 累计错 ${k.wrong} 道${k.pending ? ` · 待攻克 ${k.pending} 道` : ''}${k.weightedAccuracy != null ? ` · 按题量加权 ${k.weightedAccuracy}%` : ''}</div>
      </div>`;
      const weakHtml = trendRows.length ? `
        <section class="card weak-kp-card" aria-label="知识点掌握趋势">
          <div class="weak-kp-head">
            <div><div class="eyebrow">学情趋势</div><h2>知识点掌握进度</h2><p class="small muted">按最近 10 次测评比较近 5 次走势，答对率越低越要先补。</p></div>
            <span class="tag grey">${trendRows.length} 个知识点</span>
          </div>
          <div class="weak-kp-list">${trendRows.slice(0, 4).map(trendItem).join('')}</div>
          ${trendRows.length > 4 ? `<details class="weak-kp-more"><summary>查看另外 ${trendRows.length - 4} 个知识点</summary><div class="weak-kp-list">${trendRows.slice(4).map(trendItem).join('')}</div></details>` : ''}
        </section>` : '';

      const cards = visible.map((it, idx) => {
        const src = it.latestSource || {};
        const mineIndexes = it.myIndexes || [];
        const correctIndexes = it.correctIndexes || [];
        const opts = (it.options || []).map((text, j) => {
          const correct = correctIndexes.includes(j);
          const mine = mineIndexes.includes(j);
          const cls = correct ? 'correct' : (mine ? 'wrong' : '');
          return `<div class="q-opt readonly wrong-opt ${cls}">
            <span class="letter">${LETTERS[j] || j + 1}</span>
            <span class="grow">${esc(text)}</span>
            <span class="wrong-opt-marks">
              ${correct ? '<span class="mark">正确答案</span>' : ''}
              ${mine ? '<span class="mark chosen">你的选择</span>' : ''}
            </span>
          </div>`;
        }).join('');
        const kindText = src.kind === 'exam' ? '正式考试' : '随堂测验';
        const isTextQ = ['fill', 'calc', 'code'].includes(it.type);
        const answerBody = isTextQ
          ? `<div class="wrong-text-answer"><div><span class="small muted">我的答案</span><pre>${esc(it.myAnswerText || '未作答')}</pre></div><div><span class="small muted">参考答案</span><pre>${esc(it.answerText || '暂无参考答案')}</pre></div></div>`
          : `${mineIndexes.length ? '' : '<div class="small muted" style="margin-top:10px">这道题当时没有作答</div>'}<div class="q-opts wrong-opts">${opts}</div>`;
        return `<article class="card wrong-card ${it.mastered ? 'is-mastered' : ''}" data-wrong-id="${esc(it.id || '')}">
          <div class="wrong-card-head">
            <span class="wrong-no">${idx + 1}</span>
            <span class="q-type-tag">${TYPE_LABEL[it.type] || '题目'}</span>
            ${it.knowledgePoint ? `<span class="kp-chip">${esc(it.knowledgePoint)}</span>` : ''}
            <span class="tag grey">共错 ${it.occurrences} 次</span>
            ${it.mastered ? '<span class="tag green">已掌握</span>' : ''}
          </div>
          <h2 class="wrong-stem">${esc(it.stem)}</h2>
          <div class="wrong-meta">${fmtDateTime(src.submittedAt)} · ${esc(src.className || '')} · 最近来自${kindText}「${esc(src.title || '')}」</div>
          ${answerBody}
          <div class="wrong-analysis"><span>解析</span><div>${it.analysis ? esc(it.analysis) : '这道题暂无解析，可以回到原卷复盘，或到 AI 助手那里把思路问清楚。'}</div></div>
          <div class="wrong-foot">
            <span class="small muted">${it.mastered ? '已掌握，仍可以随时回来复盘' : (src.kind === 'exam' ? '回到考试可看成绩单与逐题答案' : '回到测验可看逐题复盘与标准答案')}</span>
            <div class="wrong-actions">
              <button class="link-btn wb-ai-btn" type="button" data-wb-ai="${esc(it.id || '')}">让 AI 讲讲</button>
              <button class="link-btn wrong-remove-btn" type="button" data-wb-remove="${esc(it.id || '')}">移除这道题</button>
              <button class="btn small wb-master-btn ${it.mastered ? '' : 'wb-master-on'}" type="button" data-wb-mastery="${esc(it.id || '')}" data-wb-next="${it.mastered ? '0' : '1'}">${it.mastered ? '重新标为待攻克' : '✓ 标记已掌握'}</button>
              <a class="btn small primary" href="${esc(src.href || '#/student')}">回到原卷复盘 →</a>
            </div>
          </div>
        </article>`;
      }).join('');

      let listHtml = '';
      if (visible.length) listHtml = `<div class="wrong-list">${cards}</div>`;
      else if (items.length) {
        listHtml = `<div class="card"><div class="empty"><div class="big empty-mark" aria-hidden="true"></div>当前筛选下没有错题<br/><span class="small">换个学习状态或知识点看看，也可以清除筛选</span><div style="margin-top:14px"><button class="btn small" type="button" id="wb-clear-filter">清除筛选</button></div></div></div>`;
      } else if (!lockedQuizzes.length) {
        listHtml = `<div class="card"><div class="empty"><div class="big">✓</div>暂时没有错题<br/><span class="small">完成随堂测验或正式考试后，做错的客观题会自动收进这里</span></div></div>`;
      }

      const pendingItems = items.filter((it) => !it.mastered);
      const exportParams = new URLSearchParams({ status: statusFilter, kp: kpFilter, type: typeFilter });
      const practiceHtml = items.length ? `
        <section class="card wb-practice-card" aria-label="错题重练与导出">
          <div class="wb-practice-copy">
            <div class="eyebrow">重练与导出</div>
            <h2>把错题重新做一遍</h2>
            <p class="small muted">从错题里随机组卷，选项会重新打乱；交卷立刻判分、给出解析，答对的题可以一键标为已掌握。</p>
          </div>
          <div class="wb-practice-actions">
            <button class="btn primary" type="button" id="wb-open-practice">组一套重练卷${pendingItems.length ? `（${Math.min(pendingItems.length, 30)} 道待攻克）` : ''}</button>
            ${visible.length ? `<a class="btn" id="wb-export-link" href="/api/student/wrong-book/export.csv?${exportParams.toString()}" download>导出当前筛选 CSV（${visible.length} 道）</a>` : ''}
          </div>
        </section>` : '';
      const recentHtml = practices.length ? `
        <section class="card wb-recent-card" aria-label="最近重练">
          <div class="wb-recent-head"><h2>最近重练</h2><span class="small muted">共 ${practiceMeta.total} 套</span></div>
          <div class="wb-recent-list">
            ${practices.map((p) => `
              <div class="wb-recent-row">
                <a class="wb-recent-item" href="#/student/wrong-practice/${p.id}">
                  <span class="wb-recent-main">
                    <b>${esc(p.title)}</b>
                    <small>${p.questionCount} 道 · ${p.status === 'submitted' ? `${fmtDateTime(p.submittedAt)} 交卷` : `${fmtDateTime(p.createdAt)} 组卷`}</small>
                  </span>
                  <span class="wb-recent-side">
                    ${p.status === 'submitted' ? `<span class="tag green">${p.score} 分</span><span class="small muted">答对 ${p.correctCount}/${p.questionCount}</span><span class="small wb-recent-go">查看结果 →</span>` : '<span class="tag amber">进行中</span><span class="small wb-recent-go">继续作答 →</span>'}
                  </span>
                </a>
                <button class="btn small wb-recent-del" type="button" data-wp-del="${p.id}" data-wp-title="${esc(p.title)}">删除</button>
              </div>`).join('')}
          </div>
          ${practiceMeta.totalPages > 1 ? `<div class="wb-pager">
            <button class="btn small" type="button" id="wb-page-prev" ${practiceMeta.page <= 1 ? 'disabled' : ''}>← 上一页</button>
            <span class="wb-pager-info">第 ${practiceMeta.page} / ${practiceMeta.totalPages} 页</span>
            <button class="btn small" type="button" id="wb-page-next" ${practiceMeta.page >= practiceMeta.totalPages ? 'disabled' : ''}>下一页 →</button>
          </div>` : ''}
        </section>` : '';

      const removedItems = d.removedItems || [];
      const removedHtml = removedItems.length ? `<section class="card wb-removed-card" aria-label="已手动移除的错题"><div class="wb-recent-head"><h2>已移除的错题</h2><span class="small muted">共 ${removedItems.length} 道 · 可恢复</span></div><div class="wb-removed-list">${removedItems.slice(0, 20).map((it) => `<div class="wb-removed-item"><span class="q-type-tag">${TYPE_LABEL[it.type] || '题目'}</span><span class="grow">${esc(String(it.stem || '').slice(0, 90))}</span><button class="btn small" type="button" data-wb-restore="${esc(it.id || '')}">恢复</button></div>`).join('')}</div></section>` : '';
      appEl.innerHTML = `${topbar()}
        <main class="page wrongbook-page">
          <button class="back-link" id="back-home">← 返回学员工作台</button>
          <div class="hero wrongbook-hero">
            <div>
              <div class="eyebrow">学员 · 错题本</div>
              <h1>错题本</h1>
              <p class="sub">把做错的题收在一起，弄清一道少一道。按知识点归归类，掌握一道就标记一道；同一道题会自动合并，仍可重答的测验不会提前泄题。</p>
            </div>
          </div>
          <div class="wrongbook-summary">
            <div class="wrongbook-stat"><span>待攻克</span><b>${summary.pending}<small>道</small></b></div>
            <div class="wrongbook-stat good"><span>已掌握</span><b>${summary.mastered}<small>道</small></b></div>
            <div class="wrongbook-stat"><span>累计错题</span><b>${summary.totalWrong}<small>道</small></b></div>
            <div class="wrongbook-stat warm"><span>待解锁</span><b>${summary.lockedWrongCount}<small>道</small></b></div>
          </div>
          <div class="small muted wrongbook-sub">${summary.quizWrong} 道来自随堂测验 · ${summary.examWrong} 道来自正式考试${(summary.reviewedQuizCount || summary.reviewedExamCount) ? ` · 已复盘 ${summary.reviewedQuizCount} 场测验 / ${summary.reviewedExamCount} 场考试` : ''}</div>
          ${lockedHtml}
          ${weakHtml}
          ${filtersHtml}
          ${practiceHtml}
          ${listHtml}
          ${removedHtml}
          ${recentHtml}
        </main>`;
      bindTopbar();
      const back = $('#back-home');
      if (back) back.addEventListener('click', () => { location.hash = '#/student'; });
      const clear = $('#wb-clear-filter');
      if (clear) clear.addEventListener('click', () => { statusFilter = 'all'; kpFilter = 'all'; paint(); });
      $$('[data-wb-status]').forEach((btn) => btn.addEventListener('click', () => { statusFilter = btn.dataset.wbStatus || 'all'; paint(); }));
      $$('[data-wb-kp]').forEach((btn) => btn.addEventListener('click', () => { kpFilter = btn.dataset.wbKp || 'all'; paint(); }));
      $$('[data-wb-type]').forEach((btn) => btn.addEventListener('click', () => { typeFilter = btn.dataset.wbType || 'all'; paint(); }));
      $$('[data-wb-class]').forEach((btn) => btn.addEventListener('click', () => {
        const p = new URLSearchParams();
        if (statusFilter !== 'all') p.set('status', statusFilter);
        if (kpFilter !== 'all') p.set('kp', kpFilter);
        if (typeFilter !== 'all') p.set('type', typeFilter);
        if ((btn.dataset.wbClass || 'all') !== 'all') p.set('classId', btn.dataset.wbClass);
        location.hash = `#/student/wrong-book${p.toString() ? `?${p.toString()}` : ''}`;
      }));
      $$('[data-wb-ai]').forEach((btn) => btn.addEventListener('click', async () => {
        const card = btn.closest('.wrong-card');
        if (!card) return;
        let box = card.querySelector('.wb-ai-box');
        if (!box) { box = document.createElement('div'); box.className = 'wb-ai-box'; const anchor = card.querySelector('.wrong-analysis'); if (anchor) anchor.after(box); else card.appendChild(box); }
        const id = btn.dataset.wbAi;
        const renderLevel = async (level) => {
          box.innerHTML = `<div class="wb-ai-head"><b>AI 分步讲解 · 级别 ${level}/3</b><span class="small muted">${level === 1 ? '概念提示' : level === 2 ? '思路提示' : '完整解析'}</span></div><div class="small muted">AI 正在想怎么引导你…</div>`;
          btn.disabled = true;
          try {
            const r = await api(`/api/student/wrong-book/${encodeURIComponent(id)}/explain`, { method: 'POST', body: { level } });
            box.innerHTML = `<div class="wb-ai-head"><b>AI 分步讲解 · 级别 ${r.level}/3</b><span class="small muted">${r.level === 1 ? '概念提示' : r.level === 2 ? '思路提示' : '完整解析'}${r.model ? ` · ${esc(r.model)}` : ''}</span></div>
              <div class="wb-ai-body">${renderAiMarkdown(r.text || 'AI 没有返回内容，请稍后再试。')}</div>
              ${Array.isArray(r.references) && r.references.length ? aiRefsHtml(r.references) : ''}
              <div class="wb-ai-actions">${r.level < 3 ? `<button type="button" class="btn small primary" data-wb-ai-level="${r.level + 1}">${r.level === 1 ? '还是没头绪？再看思路提示 →' : '自己试过后，看完整解析 →'}</button>` : ''}<button type="button" class="link-btn" data-wb-ai-close>收起讲解</button></div>`;
            box.querySelectorAll('[data-wb-ai-level]').forEach((b) => b.addEventListener('click', () => renderLevel(Number(b.dataset.wbAiLevel))));
            const cbtn = box.querySelector('[data-wb-ai-close]'); if (cbtn) cbtn.addEventListener('click', () => box.remove());
          } catch (e) { box.innerHTML = `<div class="wb-ai-head"><b>AI 讲讲暂时不可用</b></div><div class="small muted">${esc(e.message || '请稍后再试')}</div>`; }
          btn.disabled = false;
        };
        renderLevel(1);
      }));
      $$('[data-wb-restore]').forEach((btn) => btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const r = await api(`/api/student/wrong-book/${encodeURIComponent(btn.dataset.wbRestore)}/restore`, { method: 'POST' });
          d = { summary: r.summary, lockedQuizzes: r.lockedQuizzes || [], items: r.items || [], removedItems: r.removedItems || [] };
          toast('已恢复到错题本', 'ok'); paint();
        } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
      }));
      $$('[data-wb-mastery]').forEach((btn) => btn.addEventListener('click', async () => {
        const id = btn.dataset.wbMastery;
        const next = btn.dataset.wbNext === '1';
        btn.disabled = true;
        try {
          const r = await api(`/api/student/wrong-book/${encodeURIComponent(id)}/mastery`, { method: 'PATCH', body: { mastered: next } });
          d = { summary: r.summary, lockedQuizzes: r.lockedQuizzes || [], items: r.items || [], removedItems: r.removedItems || [] };
          toast(next ? '已标记为已掌握，之后仍可回来复盘' : '已重新加入待攻克', 'ok');
          paint();
        } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
      }));
      $$('[data-wb-remove]').forEach((btn) => btn.addEventListener('click', async () => {
        const id = btn.dataset.wbRemove;
        if (!window.confirm('把这道题从错题本移除吗？以后在测验或考试里再错，它还会自动回来。')) return;
        btn.disabled = true;
        try {
          const r = await api(`/api/student/wrong-book/${encodeURIComponent(id)}`, { method: 'DELETE' });
          d = { summary: r.summary, lockedQuizzes: r.lockedQuizzes || [], items: r.items || [], removedItems: r.removedItems || [] };
          toast('已从错题本移除，之后再做错会重新收进来', 'ok');
          paint();
        } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
      }));
      const pagePrev = $('#wb-page-prev');
      if (pagePrev) pagePrev.addEventListener('click', () => loadPracticePage(practiceMeta.page - 1));
      const pageNext = $('#wb-page-next');
      if (pageNext) pageNext.addEventListener('click', () => loadPracticePage(practiceMeta.page + 1));
      $$('[data-wp-del]').forEach((btn) => btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.wpDel);
        const title = btn.dataset.wpTitle || '这套重练记录';
        if (!window.confirm(`删除「${title}」吗？删除后不能再查看这套重练卷，错题本不会受影响。`)) return;
        btn.disabled = true;
        try {
          await api(`/api/student/wrong-book/practice/${id}`, { method: 'DELETE' });
          toast('已删除这套重练记录', 'ok');
          await loadPracticePage(practiceMeta.page);
        } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
      }));
      const openPractice = $('#wb-open-practice');
      if (openPractice) openPractice.addEventListener('click', () => openWrongPracticeBuilder());
    };

    function openWrongPracticeBuilder() {
      const items = d.items || [];
      if (!items.length) { toast('先有错题再来组卷', 'error'); return; }
      const kpDefs = d.summary.knowledgePoints || [];
      const kps = kpDefs.map((k) => k.name);
      let scope = items.some((it) => !it.mastered) ? 'pending' : 'all';
      let kp = kpFilter !== 'all' && kps.includes(kpFilter) ? kpFilter : 'all';
      let countSel = 'all';
      let busy = false;
      const mask = document.createElement('div');
      mask.className = 'modal-mask';
      document.body.appendChild(mask);
      state.modal = mask;
      const close = () => { if (state.modal === mask) closeModal(); else mask.remove(); };
      const poolOf = () => items.filter((it) => (scope === 'all' || !it.mastered) && (kp === 'all' || it.knowledgePoint === kp));
      const paintModal = () => {
        const pool = poolOf();
        const pendingCount = items.filter((it) => !it.mastered).length;
        const options = pool.length > 5 ? [5, 10].filter((n) => n < pool.length).concat(['all']) : ['all'];
        if (!options.includes(countSel)) countSel = 'all';
        const willTake = Math.min(pool.length, countSel === 'all' ? 30 : Number(countSel));
        const countLabel = (c) => (c === 'all' ? `全部 ${pool.length} 道` : `${c} 道`);
        mask.innerHTML = `
          <div class="modal" role="dialog" aria-modal="true" aria-label="组一套错题重练卷">
            <div class="modal-head"><h3>组一套错题重练卷</h3><button class="link-btn" type="button" data-close>关闭</button></div>
            <div class="modal-body wb-build-body">
              <p class="wb-build-lead">从错题里随机抽题，选项会重新打乱。交卷后立刻判分、给出解析，答对的题可以一键标为已掌握。</p>
              <div class="wb-build-section">
                <div class="wb-build-label">重练范围</div>
                <div class="wb-chips">
                  <button class="wb-chip ${scope === 'pending' ? 'active' : ''}" type="button" data-wp-scope="pending" ${pendingCount === 0 ? 'disabled' : ''}>待攻克<span>${pendingCount}</span></button>
                  <button class="wb-chip ${scope === 'all' ? 'active' : ''}" type="button" data-wp-scope="all">全部错题<span>${items.length}</span></button>
                </div>
              </div>
              ${kps.length > 1 ? `<div class="wb-build-section">
                <div class="wb-build-label">知识点</div>
                <div class="wb-chips">
                  <button class="wb-chip ${kp === 'all' ? 'active' : ''}" type="button" data-wp-kp="all">全部知识点<span>${items.length}</span></button>
                  ${kpDefs.map((k) => `<button class="wb-chip ${kp === k.name ? 'active' : ''}" type="button" data-wp-kp="${esc(k.name)}">${esc(k.name)}<span>${scope === 'all' ? k.total : k.pending}</span></button>`).join('')}
                </div>
              </div>` : ''}
              <div class="wb-build-section">
                <div class="wb-build-label">题量</div>
                <div class="wb-chips">
                  ${pool.length ? options.map((c) => `<button class="wb-chip ${countSel === c ? 'active' : ''}" type="button" data-wp-count="${c}">${countLabel(c)}</button>`).join('') : '<span class="small muted">当前范围没有可重练的题</span>'}
                </div>
              </div>
              <div class="wb-build-summary">${pool.length ? `将生成 <b>${willTake}</b> 道题${pool.length > 30 ? '（最多 30 道）' : ''} · ${scope === 'all' ? '含已掌握错题' : '只抽待攻克错题'}${kp !== 'all' ? ` · ${esc(kp)}` : ''}` : '换个重练范围或知识点试试'}</div>
            </div>
            <div class="modal-foot"><button class="btn" type="button" data-close>取消</button><button class="btn primary" type="button" id="wb-create-practice" ${(!pool.length || busy) ? 'disabled' : ''}>${busy ? '正在组卷…' : `生成重练卷（${willTake} 道）`}</button></div>
          </div>`;
        $$('[data-close]', mask).forEach((b) => b.addEventListener('click', close));
        $$('[data-wp-scope]', mask).forEach((b) => b.addEventListener('click', () => { scope = b.dataset.wpScope || 'all'; countSel = 'all'; paintModal(); }));
        $$('[data-wp-kp]', mask).forEach((b) => b.addEventListener('click', () => { kp = b.dataset.wpKp || 'all'; countSel = 'all'; paintModal(); }));
        $$('[data-wp-count]', mask).forEach((b) => b.addEventListener('click', () => { countSel = b.dataset.wpCount || 'all'; paintModal(); }));
        const create = $('#wb-create-practice', mask);
        if (create) create.addEventListener('click', async () => {
          if (!poolOf().length || busy) return;
          busy = true;
          paintModal();
          try {
            const r = await api('/api/student/wrong-book/practice', { method: 'POST', body: { scope, knowledgePoint: kp, count: countSel } });
            closeModal();
            location.hash = `#/student/wrong-practice/${r.practice.id}`;
          } catch (e) {
            busy = false;
            toast(e.message, 'error');
            paintModal();
          }
        });
      };
      paintModal();
    }

    paint();
  }

  // v0.0.22 错题重练作答页：作答、交卷判分、解析复盘、一键掌握与导出
  async function renderWrongPractice(id) {
    clearTimer();
    let d;
    try {
      d = (await api(`/api/student/wrong-book/practice/${id}`)).practice;
    } catch (e) {
      if (!state.me) return;
      appEl.innerHTML = `${topbar()}<main class="page"><button class="back-link" id="wp-back-home">← 返回错题本</button><div class="card"><div class="empty"><div class="big">!</div>${esc(e.message)}</div></div></main>`;
      bindTopbar();
      const b = $('#wp-back-home'); if (b) b.addEventListener('click', () => { location.hash = '#/student/wrong-book'; });
      return;
    }
    let picked = {};
    let masteredDone = false;
    const selectedText = (indexes, options) => (Array.isArray(indexes) ? indexes.slice().sort((a, b) => a - b) : []).map((i) => `${LETTERS[i] || i + 1}. ${options && options[i] != null ? options[i] : ''}`).join('；') || '未作答';
    const isAnswered = (qq, i) => qq.textAnswer ? String(picked[i] || '').trim().length > 0 : (picked[i] || []).length > 0;

    const paint = () => {
      const p = d;
      const submitted = p.status === 'submitted';
      let mainHtml = '';
      if (!submitted) {
        const answered = p.questions.filter((qq, i) => isAnswered(qq, i)).length;
        const cardsHtml = p.questions.map((qq, i) => {
          const chosen = picked[i] || [];
          const opts = qq.options.map((opt, j) => {
            const sel = chosen.includes(j);
            return `<button type="button" class="q-opt wp-opt ${sel ? 'selected' : ''}" data-wp-q="${i}" data-wp-o="${j}" aria-pressed="${sel}">
              <span class="letter">${LETTERS[j] || j + 1}</span><span class="grow">${esc(opt)}</span><span class="wp-opt-mark">${sel ? '已选' : ''}</span>
            </button>`;
          }).join('');
          const inputHtml = qq.textAnswer
            ? `<textarea class="input wp-text-input" data-wp-text="${i}" rows="${qq.type === 'code' ? 8 : 3}" maxlength="5000" placeholder="${qq.type === 'code' ? (qq.language ? `用 ${esc(qq.language)} 写出你的解法…` : '写出你的代码…') : '写下你的答案…'}">${esc(picked[i] || '')}</textarea>${qq.selfCheck ? '<div class="small muted">这道编程题没有配置测试用例，提交后请对照参考解析自评。</div>' : ''}`
            : `<div class="q-opts">${opts}</div>`;
          return `<article class="q-card wp-card" data-wp-card="${i}">
            <div class="wp-card-head"><span class="wrong-no">${i + 1}</span><span class="q-type-tag">${TYPE_LABEL[qq.type] || '题目'}</span>${qq.knowledgePoint ? `<span class="kp-chip">${esc(qq.knowledgePoint)}</span>` : ''}</div>
            <h2 class="wp-stem">${esc(qq.stem)}</h2>
            ${qq.type === 'multiple' ? '<div class="q-multi-hint">多选题：可勾选多项，全部选对才得分</div>' : ''}
            ${inputHtml}
          </article>`;
        }).join('');
        mainHtml = `
          <div class="card wp-progress-card">
            <div><b>已作答 <span id="wp-answered">${answered}</span> / ${p.questions.length} 道</b><div class="small muted">选择题选项已重新打乱；填空题 / 计算题 / 编程题直接作答，做完一起交卷；交卷后不可修改。</div></div>
            <a class="btn small" href="/api/student/wrong-book/practice/${p.id}/export.csv" download>导出空白练习卷 CSV</a>
          </div>
          <div class="wp-list">${cardsHtml}</div>
          <div class="card wp-submit-card">
            <div><b>做完再交卷</b><div class="small muted">交卷后立刻判分并给出解析；答对的题可以一键标为已掌握。</div></div>
            <button class="btn primary" type="button" id="wp-submit">交卷并看结果</button>
          </div>`;
      } else {
        const cardsHtml = p.questions.map((qq, i) => {
          if (qq.textAnswer) {
            const verdict = qq.selfCheck ? '已提交 · 对照参考自评' : (qq.correct ? '答对' : '答错');
            return `<article class="q-card wp-card ${qq.correct ? 'right' : 'wrong'}" data-wp-card="${i}">
              <div class="wp-card-head"><span class="wrong-no">${i + 1}</span><span class="q-type-tag">${TYPE_LABEL[qq.type] || '题目'}</span>${qq.knowledgePoint ? `<span class="kp-chip">${esc(qq.knowledgePoint)}</span>` : ''}<span class="tag ${qq.correct ? 'green' : 'red'}">${verdict}</span></div>
              <h2 class="wp-stem">${esc(qq.stem)}</h2>
              <div class="wrong-text-answer"><div><span class="small muted">你的答案</span><pre>${esc(qq.submittedText || '未作答')}</pre></div><div><span class="small muted">参考答案</span><pre>${esc(qq.answerText || '暂无参考答案')}</pre></div></div>
              <div class="wrong-analysis"><span>解析</span><div>${qq.analysis ? esc(qq.analysis) : '这道题暂无解析，可以回到错题本复盘，或到 AI 助手那里把思路问清楚。'}</div></div>
            </article>`;
          }
          const correctSet = new Set(qq.correctIndexes || []);
          const mineSet = new Set(qq.submittedIndexes || []);
          const opts = qq.options.map((opt, j) => {
            const isCorrect = correctSet.has(j);
            const isMine = mineSet.has(j);
            const cls = isCorrect ? 'correct' : (isMine ? 'wrong' : '');
            return `<div class="q-opt readonly wrong-opt ${cls}">
              <span class="letter">${LETTERS[j] || j + 1}</span><span class="grow">${esc(opt)}</span>
              <span class="wrong-opt-marks">${isCorrect ? '<span class="mark">正确答案</span>' : ''}${isMine ? '<span class="mark chosen">你的答案</span>' : ''}</span>
            </div>`;
          }).join('');
          return `<article class="q-card wp-card ${qq.correct ? 'right' : 'wrong'}" data-wp-card="${i}">
            <div class="wp-card-head"><span class="wrong-no">${i + 1}</span><span class="q-type-tag">${TYPE_LABEL[qq.type] || '题目'}</span>${qq.knowledgePoint ? `<span class="kp-chip">${esc(qq.knowledgePoint)}</span>` : ''}<span class="tag ${qq.correct ? 'green' : 'red'}">${qq.correct ? '答对' : '答错'}</span></div>
            <h2 class="wp-stem">${esc(qq.stem)}</h2>
            <div class="q-opts wrong-opts">${opts}</div>
            ${qq.correct ? '' : `<div class="wp-wrong-note">你的答案：<b>${esc(selectedText(qq.submittedIndexes, qq.options))}</b></div>`}
            <div class="wrong-analysis"><span>解析</span><div>${qq.analysis ? esc(qq.analysis) : '这道题暂无解析，可以回到错题本复盘，或到 AI 助手那里把思路问清楚。'}</div></div>
          </article>`;
        }).join('');
        mainHtml = `
          <div class="card wp-result-card">
            <div class="wp-score"><b>${p.correctCount}</b><small>/ ${p.questionCount} 道答对</small></div>
            <div class="wp-result-copy">
              <h2>${p.score === 100 ? '全部答对，漂亮！' : (p.correctCount > 0 ? '已经找到感觉了' : '别急，回到解析再走一遍')}</h2>
              <p class="small muted">得分率 ${p.score}% · ${fmtDateTime(p.submittedAt)} 交卷 · 答错的题仍留在错题本里，等下一轮再练。</p>
            </div>
            <div class="wp-result-actions">
              ${p.correctCount > 0 ? `<button class="btn primary" type="button" id="wp-master-correct" ${masteredDone ? 'disabled' : ''}>${masteredDone ? '答对的题已标记为已掌握 ✓' : `把答对的 ${p.correctCount} 道标为已掌握`}</button>` : ''}
              <a class="btn" href="/api/student/wrong-book/practice/${p.id}/export.csv" download>导出带答案的复盘 CSV</a>
              <button class="btn" type="button" id="wp-back-2">返回错题本 →</button>
            </div>
          </div>
          <div class="wp-list">${cardsHtml}</div>`;
      }
      appEl.innerHTML = `${topbar()}
        <main class="page wrongbook-page wp-page">
          <button class="back-link" id="wp-back">← 返回错题本</button>
          <div class="hero wrongbook-hero">
            <div>
              <div class="eyebrow">学员 · ${submitted ? '错题重练结果' : '错题重练'}</div>
              <h1>${esc(p.title)}</h1>
              <button type="button" class="btn small no-print" id="wp-print-btn" style="margin-top:8px">打印 / 导出 PDF</button>
              <p class="sub">${submitted ? `共 ${p.questionCount} 道题 · 答对 ${p.correctCount} 道 · 得分率 ${p.score}%` : `共 ${p.questionCount} 道题 · 选择题选项已打乱 · 交卷后立即判分并给出解析`}</p>
            </div>
          </div>
          ${mainHtml}
        </main>`;
      bindTopbar();
      const printBtn = $('#wp-print-btn'); if (printBtn) printBtn.addEventListener('click', () => window.print());
      const goBack = () => { location.hash = '#/student/wrong-book'; };
      const backBtn = $('#wp-back'); if (backBtn) backBtn.addEventListener('click', goBack);
      const back2 = $('#wp-back-2'); if (back2) back2.addEventListener('click', goBack);
      if (!submitted) {
        $$('[data-wp-q]', appEl).forEach((btn) => btn.addEventListener('click', () => {
          const qi = Number(btn.dataset.wpQ);
          const oi = Number(btn.dataset.wpO);
          const qq = p.questions[qi];
          if (qq.type === 'multiple') {
            const set = new Set(picked[qi] || []);
            if (set.has(oi)) set.delete(oi); else set.add(oi);
            picked[qi] = [...set].sort((a, b) => a - b);
          } else {
            picked[qi] = [oi];
          }
          $$(`[data-wp-q="${qi}"]`, appEl).forEach((b) => {
            const on = (picked[qi] || []).includes(Number(b.dataset.wpO));
            b.classList.toggle('selected', on);
            b.setAttribute('aria-pressed', String(on));
            const mark = b.querySelector('.wp-opt-mark');
            if (mark) mark.textContent = on ? '已选' : '';
          });
          const ansEl = $('#wp-answered');
          if (ansEl) ansEl.textContent = String(p.questions.filter((qq, k) => isAnswered(qq, k)).length);
        }));
        $$('[data-wp-text]', appEl).forEach((ta) => ta.addEventListener('input', () => {
          picked[Number(ta.dataset.wpText)] = ta.value;
          const ansEl = $('#wp-answered');
          if (ansEl) ansEl.textContent = String(p.questions.filter((qq, k) => isAnswered(qq, k)).length);
        }));
        const submit = $('#wp-submit');
        if (submit) submit.addEventListener('click', async () => {
          const missing = p.questions.findIndex((qq, i) => !isAnswered(qq, i));
          if (missing >= 0) {
            toast(`还有第 ${missing + 1} 题没有作答`, 'error');
            const card = $(`[data-wp-card="${missing}"]`, appEl);
            if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
            return;
          }
          submit.disabled = true;
          submit.textContent = '判分中…';
          try {
            const r = await api(`/api/student/wrong-book/practice/${p.id}/submit`, { method: 'POST', body: { answers: p.questions.map((qq, i) => qq.textAnswer ? String(picked[i] || '') : (picked[i] || [])) } });
            d = r.practice;
            paint();
            window.scrollTo(0, 0);
            toast(`已交卷，答对 ${d.correctCount} / ${d.questionCount} 道`, 'ok');
          } catch (e) {
            toast(e.message, 'error');
            submit.disabled = false;
            submit.textContent = '交卷并看结果';
          }
        });
      } else if (!masteredDone) {
        const masterBtn = $('#wp-master-correct');
        if (masterBtn) masterBtn.addEventListener('click', async () => {
          const ids = [...new Set((p.questions || []).filter((qq) => qq.correct && qq.wrongId).map((qq) => qq.wrongId))];
          if (!ids.length) return;
          masterBtn.disabled = true;
          masterBtn.textContent = '标记中…';
          try {
            for (const wid of ids) {
              await api(`/api/student/wrong-book/${encodeURIComponent(wid)}/mastery`, { method: 'PATCH', body: { mastered: true } });
            }
            masteredDone = true;
            toast(`已把 ${ids.length} 道答对的题标为已掌握`, 'ok');
            paint();
          } catch (e) {
            toast(e.message, 'error');
            masterBtn.disabled = false;
            masterBtn.textContent = `把答对的 ${p.correctCount} 道标为已掌握`;
          }
        });
      }
    };
    paint();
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
    const refFiles = hw.attachments || [];
    const myFiles = (my && my.attachments) || [];
    const myBlock = submitted ? `
      <div class="section-title">我的提交</div>
      <div class="card">
        ${my.content ? `<div class="hw-text">${text(my.content)}</div>` : '<div class="small muted">未填写文字内容，仅提交附件。</div>'}
        ${myFiles.length ? `<div class="hw-files-block"><div class="small muted hw-files-label">我的附件</div>${fileChipsHtml(myFiles)}</div>` : ''}
        <div class="small muted" style="margin-top:10px">提交于 ${fmtDateTime(my.submittedAt)}</div>
      </div>` : '';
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
      ${(hw.content || refFiles.length) ? `
        <div class="card hw-desc">
          <div class="card-head"><h2>作业要求</h2></div>
          ${hw.content ? `<div class="hw-text">${text(hw.content)}</div>` : ''}
          ${refFiles.length ? `<div class="hw-files-block"><div class="small muted hw-files-label">老师附件 · 点击下载</div>${fileChipsHtml(refFiles)}</div>` : ''}
        </div>` : ''}
      ${graded ? `
        <div class="quiz-result ${my.passed ? 'pass' : 'fail'}">
          <div class="big-score">${my.score}<small>分</small></div>
          <div>
            <div class="verdict">${my.passed ? '作业已及格' : '未达及格线'}</div>
            <div class="small muted">及格线 ${hw.passScore} 分 · 批改于 ${fmtDateTime(my.gradedAt)} · ${my.passed ? '已自动完成对应任务点' : '未完成对应任务点，可联系老师了解补交方式'}</div>
          </div>
        </div>
        ${my.comment ? `<div class="card hw-comment"><div class="card-head"><h2>教师评语</h2></div><div class="hw-text">${text(my.comment)}</div></div>` : ''}
        ${myBlock}
        <div class="flex justify-between items-center mt16">
          <span class="small muted">作业已批改，不能再修改</span>
          <button class="btn primary" id="back-class-2">返回班级空间 →</button>
        </div>
      ` : canSubmit ? `
        <form id="hw-form" autocomplete="off">
          <div class="card">
            <div class="card-head"><h2>${submitted ? '修改作业内容' : '填写作业内容'}</h2><span class="hint">${hw.deadline ? leftTime : '支持文字与附件，截止前可反复修改'}</span></div>
            <textarea class="input hw-input" id="hw-content" rows="10" maxlength="5000" placeholder="在这里写下你的作业内容……">${esc(my ? my.content : '')}</textarea>
            ${submitted && myFiles.length ? `<div class="hw-files-block"><div class="small muted hw-files-label">上次提交的附件</div>${fileChipsHtml(myFiles)}<div class="small muted" style="margin-top:6px">选择新附件后将替换上面的附件；不选择则保留原附件。</div></div>` : ''}
            <div class="hw-file-picker">
              <div class="flex justify-between items-center gap8 wrap">
                <div class="small" style="font-weight:600">作答附件（选填）</div>
                <span class="small muted">最多 3 个，单个 ≤10MB，合计 ≤20MB；支持 PDF / Office / 文本 / 压缩包 / 图片</span>
              </div>
              <label class="file-pick-btn"><span>＋ 选择文件</span><input class="hw-file-native" id="hw-files" type="file" multiple accept="${HW_ACCEPT}" /></label>
              <div class="file-pick-list" id="hw-file-list"></div>
            </div>
            <div class="small muted" style="margin-top:8px">${submitted ? `上次提交于 ${fmtDateTime(my.submittedAt)}；老师批改前可重新提交，重交会覆盖上次内容${myFiles.length ? '；选择新附件会替换原附件，不选则保留原附件' : ''}。` : '提交后、老师批改前可以随时回来修改；老师批改后成绩将计入任务点。可只写文字，也可文字 + 附件，至少填一项。'}</div>
          </div>
          <div class="quiz-submit-bar hw-submit-bar">
            <span class="small muted">文字不超过 5000 字，附件最多 3 个</span>
            <button class="btn primary" type="submit" style="padding:10px 26px">${submitted ? '重新提交作业' : '提交作业'}</button>
          </div>
        </form>
      ` : `
        <div class="card"><div class="empty"><div class="big">${submitted ? '✓' : '◌'}</div>${submitted ? '你已提交本次作业，等待老师批改' : hw.status !== 'open' ? '作业已结束，你未提交' : '已过截止时间，无法提交'}</div></div>
        ${submitted ? myBlock : ''}
        <div class="flex justify-end mt16"><button class="btn primary" id="back-class-2">返回班级空间 →</button></div>
      `}
    </main>`;
    bindTopbar();
    const back = () => { location.hash = `#/student/class/${hw.classId}`; };
    const b1 = $('#back-class'); if (b1) b1.addEventListener('click', back);
    const b2 = $('#back-class-2'); if (b2) b2.addEventListener('click', back);
    const form = $('#hw-form');
    let getPickedFiles = () => [];
    const fileInput = $('#hw-files');
    const fileList = $('#hw-file-list');
    if (fileInput && fileList) getPickedFiles = wireHomeworkFiles(fileInput, fileList);
    if (form) form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const content = ($('#hw-content').value || '').trim();
      const files = getPickedFiles();
      if (!content && !files.length) { toast('请填写作答内容或上传附件', 'error'); return; }
      const fileErr = validateHomeworkFiles(files);
      if (fileErr) { toast(fileErr, 'error'); return; }
      const btn = form.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        const body = files.length ? hwFormData({ content }, files) : { content };
        const r = files.length ? await apiUploadRetry(`/api/student/homeworks/${id}/submit`, body) : await api(`/api/student/homeworks/${id}/submit`, { method: 'POST', body });
        const n = (r.attachments || []).length;
        toast((r.resubmit ? '已重新提交作业' : '作业提交成功') + (n ? `（含 ${n} 个附件）` : ''), 'ok');
        renderStudentHomework(id);
      } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
    });
    if (v12) v12.afterStudentHomework(id);
  }

  async function renderStudentQuiz(id) {
    clearTimer();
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
    const { quiz, questions, my, canSubmit, myAnswers, review: reviewing } = d;
    const normText = (v) => String(v == null ? '' : v).trim().replace(/\s+/g, ' ').toLowerCase();
    const normArr = (v) => (Array.isArray(v) ? v.map(Number).sort((a, b) => a - b) : (v == null ? [] : [Number(v)]));
    const ansEq = (q, given) => {
      if (q.type === 'fill') {
        const accepted = Array.isArray(q.acceptedAnswers) && q.acceptedAnswers.length ? q.acceptedAnswers : String(q.answer == null ? '' : q.answer).split(/[|｜]/);
        const mine = normText(given);
        return !!mine && accepted.some((a) => normText(a) === mine);
      }
      if (q.type === 'calc') {
        const text = String(given == null ? '' : given).trim();
        if (!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(text)) return false;
        const ans = Number(q.answer);
        const tol = Number(q.tolerance == null ? 0.01 : q.tolerance);
        return Number.isFinite(ans) && Math.abs(Number(text) - ans) <= (Number.isFinite(tol) ? Math.max(0, tol) : 0.01) + 1e-9;
      }
      if (q.type === 'multiple') {
        const a = normArr(given); const b = normArr(q.answer);
        return a.length === b.length && a.every((v, k) => v === b[k]);
      }
      return given != null && Number(given) === Number(q.answer);
    };
    const questionHtml = questions.map((q, i) => {
      const type = q.type || 'single';
      const qi = q.index != null ? q.index : i;
      const chosen = reviewing && myAnswers ? myAnswers[qi] : null;
      const chosenSet = new Set(normArr(chosen));
      const correctSet = new Set(normArr(q.answer));
      const isRight = ansEq(q, chosen);
      if (type === 'fill' || type === 'calc') {
        const answerBlock = reviewing ? `
          <div class="quiz-text-answer">
            <div class="quiz-text-row"><span>你的答案</span><b class="${isRight ? 'ok' : 'bad'}">${chosen == null || String(chosen).trim() === '' ? '未作答' : esc(String(chosen))}</b></div>
            <div class="quiz-text-row"><span>正确答案</span><b>${esc(questionAnswerText(q))}</b></div>
          </div>` : `
          <input class="input quiz-text-input" type="text" name="q${qi}" ${type === 'calc' ? 'inputmode="decimal"' : ''} maxlength="${type === 'calc' ? '40' : '120'}" placeholder="${type === 'calc' ? '填写数值，例如 3.14' : '填写你的答案'}" autocomplete="off" />
          <div class="quiz-text-hint">${type === 'calc' ? `计算题：填写数值，允许误差 ±${Number(q.tolerance == null ? 0.01 : q.tolerance)}` : '填空题：忽略大小写与多余空格，命中任意一个可接受答案即可得分'}</div>`;
        const analysis = reviewing && q.analysis ? `<div class="q-analysis"><b>解析</b><span>${esc(q.analysis)}</span></div>` : '';
        return `<div class="q-card ${reviewing ? (isRight ? 'right' : 'wrong') : ''}">
          <div class="q-head"><span class="q-no">${i + 1}</span><span class="q-type-tag">${TYPE_LABEL[type] || '题目'}</span><span class="q-stem">${esc(q.stem)}</span>${reviewing ? `<span class="tag ${isRight ? 'green' : 'red'}">${isRight ? '答对' : '答错'}</span>` : ''}</div>
          ${answerBlock}${analysis}
        </div>`;
      }
      const inputType = type === 'multiple' ? 'checkbox' : 'radio';
      const opts = q.options.map((opt, oi) => {
        if (reviewing) {
          const isAnswer = correctSet.has(oi);
          const isChosen = chosenSet.has(oi);
          const mark = isAnswer && isChosen ? '正确答案 · 你选了' : isAnswer ? '正确答案' : isChosen ? '你的选择' : '';
          return `<div class="q-opt readonly ${isAnswer ? 'correct' : ''} ${isChosen && !isAnswer ? 'wrong' : ''}">
            <span class="letter">${LETTERS[oi] || oi + 1}</span><span class="grow">${esc(opt)}</span>
            ${mark ? `<span class="mark">${mark}</span>` : ''}
          </div>`;
        }
        return `<label class="q-opt">
          <input type="${inputType}" name="q${qi}" value="${oi}" />
          <span class="letter">${LETTERS[oi] || oi + 1}</span><span class="grow">${esc(opt)}</span>
        </label>`;
      }).join('');
      const multiHint = !reviewing && type === 'multiple' ? '<div class="q-multi-hint">多选题：可勾选多项，全部选对才得分</div>' : '';
      const analysis = reviewing && q.analysis ? `<div class="q-analysis"><b>解析</b><span>${esc(q.analysis)}</span></div>` : '';
      return `<div class="q-card ${reviewing ? (isRight ? 'right' : 'wrong') : ''}">
        <div class="q-head"><span class="q-no">${i + 1}</span><span class="q-type-tag">${TYPE_LABEL[type] || '单选题'}</span><span class="q-stem">${esc(q.stem)}</span>${reviewing ? `<span class="tag ${isRight ? 'green' : 'red'}">${isRight ? '答对' : '答错'}</span>` : ''}</div>
        <div class="q-opts">${opts}</div>
        ${multiHint}${analysis}
      </div>`;
    }).join('');

    const ruleText = quiz.maxAttempts === 1 ? '仅可作答 1 次' : quiz.maxAttempts === 0 ? '不限作答次数，取最高分' : `最多作答 ${quiz.maxAttempts} 次，取最高分`;
    const usedText = my ? (my.maxAttempts === 0 ? `已作答 ${my.attemptsUsed} 次（不限次数）` : `已作答 ${my.attemptsUsed} / ${my.maxAttempts} 次`) : '';
    const subtitle = `${esc(quiz.courseTitle || '未关联课程')} · 共 ${questions.length} 道题 · 及格线 ${quiz.passScore} 分 · ${ruleText}${quiz.shuffleOptions ? ' · 选项乱序' : ''}${quiz.shuffleQuestions ? ' · 题序乱序' : ''}${my ? ` · ${usedText}` : quiz.status === 'open' ? '' : ' · 测验已结束'}`;
    const summaryHtml = my ? `
      <div class="quiz-result ${my.passed ? 'pass' : 'fail'}">
        <div class="big-score">${my.score}<small>分</small></div>
        <div class="grow">
          <div class="verdict">${my.passed ? '及格通过' : '未达及格线'} · 最高分答对 ${my.correctCount}/${my.totalCount} 题</div>
          <div class="small muted"><span class="nowrap">及格线 ${quiz.passScore} 分</span>${my.passed ? '<span class="nowrap"> · 已自动完成任务点</span>' : ''}<span class="nowrap"> · ${usedText}</span></div>
          <div class="quiz-attempts">${my.attempts.map((a) => `<span class="attempt-chip ${a.isBest ? 'best' : ''}">第 ${a.attemptNo} 次 <b>${a.score}</b> 分${a.isBest ? ' · 最高' : ''}</span>`).join('')}</div>
        </div>
      </div>` : '';
    const retakeNote = canSubmit && my
      ? `<div class="retake-note">${my.maxAttempts === 0 ? '可不限次数继续作答' : `还有 ${my.attemptsLeft} 次作答机会`}。再次提交取最高分；作答期间不展示正确答案与解析。</div>`
      : '';
    const reviewNote = reviewing
      ? (quiz.status !== 'open' ? '测验已结束，以下为最近一次答卷与解析' : `已用完 ${my.maxAttempts} 次作答机会，以下为最近一次答卷与解析`)
      : '';

    appEl.innerHTML = `
    ${topbar()}
    <main class="page quiz-page">
      <button class="back-link" id="back-class">← 返回班级空间</button>
      <div class="hero">
        <div>
          <div class="eyebrow">随堂测验 · ${esc(quiz.className)}</div>
          <h1>${esc(quiz.title)}</h1>
          <p class="sub">${subtitle}</p>
        </div>
      </div>
      ${reviewing ? `
        ${summaryHtml}
        <div class="quiz-review-note"><span class="small muted">${reviewNote}</span></div>
        <div class="q-list">${questionHtml}</div>
        <div class="flex justify-between items-center mt16">
          <span class="small muted">以上为最近一次作答与正确答案、解析对照</span>
          <button class="btn primary" id="back-class-2">返回班级空间 →</button>
        </div>
      ` : canSubmit ? `
        ${summaryHtml}
        ${retakeNote}
        <form id="quiz-form" autocomplete="off">
          ${my ? `<div class="quiz-attempt-head">第 ${my.attemptsUsed + 1} 次作答${my.maxAttempts ? ` · 共 ${my.maxAttempts} 次机会` : ''}</div>` : ''}
          <div class="q-list">${questionHtml}</div>
          <div class="quiz-submit-bar">
            <span class="small muted">共 ${questions.length} 道题，提交后立即判分${my ? '，最高分计入成绩' : ''}</span>
            <button class="btn primary" type="submit" style="padding:10px 26px">提交${my ? `第 ${my.attemptsUsed + 1} 次` : ''}试卷</button>
          </div>
        </form>
      ` : `
        <div class="card"><div class="empty"><div class="big empty-mark" aria-hidden="true"></div>${quiz.status === 'open' ? '你没有可用的作答机会' : '测验已结束，你未参加本次测验'}<br/><span class="small">如需补做，请联系任课教师重新开放</span></div></div>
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
      const answers = new Array(questions.length).fill(null);
      for (let i = 0; i < questions.length; i++) {
        const qq = questions[i];
        const qi = qq.index != null ? qq.index : i;
        if (qq.type === 'fill' || qq.type === 'calc') {
          const input = form.querySelector(`input[name="q${qi}"]`);
          const val = String(input && input.value || '').trim();
          if (!val) { toast(`请先完成第 ${i + 1} 题`, 'error'); if (input) input.focus(); return; }
          answers[qi] = val;
        } else if (qq.type === 'multiple') {
          const sels = $$(`input[name="q${qi}"]:checked`, form);
          if (!sels.length) { toast(`请先完成第 ${i + 1} 题（多选题至少选择 1 项）`, 'error'); return; }
          answers[qi] = sels.map((el) => Number(el.value));
        } else {
          const sel = form.querySelector(`input[name="q${qi}"]:checked`);
          if (!sel) { toast(`请先完成第 ${i + 1} 题`, 'error'); return; }
          answers[qi] = Number(sel.value);
        }
      }
      const btn = form.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        const r = await api(`/api/student/quizzes/${id}/submit`, { method: 'POST', body: { answers } });
        const tail = r.isBest ? `刷新最高分 ${r.bestScore} 分` : `最高分仍为 ${r.bestScore} 分`;
        toast(`第 ${r.attemptNo} 次交卷：${r.score} 分 · ${tail}${r.passed ? ' · 已及格' : ''}`, r.passed ? 'ok' : '');
        renderStudentQuiz(id);
      } catch (e) {
        toast(e.message, 'error');
        btn.disabled = false;
        if (['上限', '已结束', '提交过'].some((w) => String(e.message).includes(w))) renderStudentQuiz(id);
      }
    });
  }

  // ------------------------------------------------------------------ 学员端：正式考试（v0.0.6）
  async function renderStudentExam(id) {
    clearTimer();
    const isManualQ = (q) => !!(q && (q.type === 'subjective' || (q.type === 'code' && !q.autoGraded)));
    let d;
    try {
      d = await api(`/api/student/exams/${id}`);
    } catch (e) {
      if (!state.me) return;
      appEl.innerHTML = `${topbar()}<main class="page"><button class="back-link" id="back-class">← 返回工作台</button><div class="card"><div class="empty"><div class="big">!</div>${esc(e.message)}</div></div></main>`;
      bindTopbar();
      const b = $('#back-class'); if (b) b.addEventListener('click', () => { location.hash = '#/student'; });
      return;
    }
    const { exam, questions, my, attempt, canTake, reason, integrity: examIntegrity } = d;
    const attemptsUsed = Number(d.attemptsUsed || 0);
    const maxAttempts = Number(d.maxAttempts ?? exam.maxAttempts ?? 1);
    const attemptsLeft = d.attemptsLeft == null ? null : Number(d.attemptsLeft);
    const activeAttempt = !!(attempt && !attempt.expired && canTake);
    const attemptRuleText = maxAttempts === 0 ? '不限作答次数 · 取最高分' : `最多作答 ${maxAttempts} 次 · 取最高分`;
    const backHash = `#/student/class/${exam.classId}`;
    const fmtExamTime = (sec) => {
      if (sec == null) return '不限时';
      const s = Math.max(0, Math.floor(sec));
      return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
    };
    const heroHead = (eyebrow, extraHtml = '') => `
      <div class="hero">
        <div>
          <div class="eyebrow">${eyebrow}</div>
          <h1>${esc(exam.title)}</h1>
          <p class="sub">${esc(exam.className || '')} · ${esc(exam.courseTitle || '未关联课程')} · ${exam.questionCount} 道题 · 总分 ${exam.totalScore} 分 · 及格线 ${exam.passScore} 分 · ${exam.durationMin ? `限时 ${exam.durationMin} 分钟` : '不限时'}</p>
        </div>
        ${extraHtml}
      </div>`;

    // ---- 已交卷且没有进行中的作答：成绩单 + 最高分逐题复盘 ----
    if (my && !activeAttempt) {
      const objectiveTotal = questions.filter((q) => !isManualQ(q)).reduce((a, q) => a + Number(q.score || 0), 0);
      const codeStatusLabel = { passed: '通过', wrong_answer: '答案错误', runtime_error: '运行错误', timeout: '超时', output_limit: '输出超限', compile_error: '编译错误', system_error: '评测异常', empty: '未作答' };
      const reviewHtml = (my.review || []).map((r, i) => {
        if (r.type === 'code' && r.autoGraded) {
          const cr = r.codeResult || {};
          const passed = Number(cr.passedCount || 0);
          const total = Number(cr.totalCount || r.testCaseCount || 0);
          const cases = Array.isArray(cr.cases) ? cr.cases : [];
          const caseHtml = cases.map((c) => `<span class="code-case-chip ${c.status === 'passed' ? 'ok' : 'bad'}">用例 ${c.index} · ${codeStatusLabel[c.status] || c.status || '未通过'}</span>`).join('');
          const firstErr = cases.find((c) => c.status !== 'passed' && c.message);
          const errText = cr.message || (firstErr ? firstErr.message : '');
          const tag = r.correct ? '<span class="tag green">全部通过</span>' : (Number(r.gotScore) > 0 ? '<span class="tag amber">部分通过</span>' : '<span class="tag red">未通过</span>');
          return `<div class="q-card ${r.correct ? 'right' : 'wrong'}">
            <div class="q-head">
              <span class="q-no">${i + 1}</span>
              <span class="q-stem">${esc(r.title)}</span>
              <span class="tag teal">${TYPE_LABEL.code} · ${esc(r.languageLabel || codeLangLabel(r.codeLanguage))}</span>
              <span class="q-score">${r.gotScore} / ${r.score} 分</span>
              ${tag}
            </div>
            <div class="sub-answer"><span class="small muted">你的代码</span><pre class="exam-code-view"><code>${r.myText ? esc(r.myText) : '未作答'}</code></pre></div>
            <div class="code-result-panel">
              <div class="code-result-head"><b>自动评测 ${passed} / ${total} 组用例通过</b><span class="small muted">${esc(r.languageLabel || codeLangLabel(r.codeLanguage))}${cr.timeMs != null ? ` · 用时 ${cr.timeMs} ms` : ''}</span></div>
              ${caseHtml ? `<div class="code-case-chips">${caseHtml}</div>` : ''}
              ${errText ? `<pre class="code-error-msg">${esc(errText)}</pre>` : ''}
            </div>
            ${r.referenceAnswer ? `<div class="exam-analysis"><b>参考答案：</b><pre class="exam-code-view compact"><code>${esc(r.referenceAnswer)}</code></pre></div>` : ''}
            ${r.analysis ? `<div class="exam-analysis"><b>解析：</b>${esc(r.analysis)}</div>` : ''}
          </div>`;
        }
        if (isManualQ(r)) {
          const pending = !!r.pending;
          const tag = pending ? '<span class="tag amber">待教师批改</span>' : (r.correct ? '<span class="tag green">满分</span>' : '<span class="tag amber">已评分</span>');
          return `<div class="q-card ${pending ? 'pending' : (r.correct ? 'right' : 'wrong')}">
            <div class="q-head">
              <span class="q-no">${i + 1}</span>
              <span class="q-stem">${esc(r.title)}</span>
              <span class="tag teal">${TYPE_LABEL[r.type] || '主观题'}</span>
              <span class="q-score">${pending ? `— / ${r.score} 分` : `${r.gotScore} / ${r.score} 分`}</span>
              ${tag}
            </div>
            <div class="sub-answer"><span class="small muted">你的作答</span><div class="hw-text">${r.myText ? esc(r.myText).replace(/\n/g, '<br/>') : '<span class="muted">未作答</span>'}</div></div>
            ${!pending && r.referenceAnswer ? `<div class="exam-analysis"><b>参考答案：</b>${esc(r.referenceAnswer).replace(/\n/g, '<br/>')}</div>` : ''}
            ${pending ? '<div class="small muted" style="margin-top:8px">教师批改后自动更新总分与任务点，并公布参考答案。</div>' : ''}
            ${r.analysis ? `<div class="exam-analysis"><b>解析：</b>${esc(r.analysis)}</div>` : ''}
          </div>`;
        }
        if (r.type === 'fill' || r.type === 'calc') {
          return `<div class="q-card ${r.correct ? 'right' : 'wrong'}">
            <div class="q-head">
              <span class="q-no">${i + 1}</span>
              <span class="q-stem">${esc(r.title)}</span>
              <span class="tag teal">${TYPE_LABEL[r.type]}</span>
              <span class="q-score">${r.gotScore} / ${r.score} 分</span>
              <span class="tag ${r.correct ? 'green' : 'red'}">${r.correct ? '答对' : '答错'}</span>
            </div>
            <div class="sub-answer"><span class="small muted">你的答案</span><div class="hw-text">${r.myText ? esc(r.myText) : '<span class="muted">未作答</span>'}</div></div>
            <div class="exam-analysis"><b>参考答案：</b>${esc(r.referenceAnswer || '')}</div>
            ${r.analysis ? `<div class="exam-analysis"><b>解析：</b>${esc(r.analysis)}</div>` : ''}
          </div>`;
        }
        return `<div class="q-card ${r.correct ? 'right' : 'wrong'}">
          <div class="q-head">
            <span class="q-no">${i + 1}</span>
            <span class="q-stem">${esc(r.title)}</span>
            <span class="q-score">${r.gotScore} / ${r.score} 分</span>
            <span class="tag ${r.correct ? 'green' : 'red'}">${r.correct ? '答对' : '答错'}</span>
          </div>
          <div class="q-opts">
            ${r.options.map((o, oi) => {
              const chosen = (r.myOptionIds || []).includes(o.id);
              return `<div class="q-opt readonly ${o.correct ? 'correct' : ''} ${chosen && !o.correct ? 'wrong' : ''}">
                <span class="letter">${LETTERS[oi] || oi + 1}</span><span class="grow">${esc(o.title)}</span>
                ${o.correct ? '<span class="mark">正确答案</span>' : ''}${chosen ? '<span class="mark chosen">你的选择</span>' : ''}
              </div>`;
            }).join('')}
          </div>
          ${(r.myOptionIds || []).length === 0 ? '<div class="small muted" style="margin-top:8px">本题未作答</div>' : ''}
          ${r.analysis ? `<div class="exam-analysis"><b>解析：</b>${esc(r.analysis)}</div>` : ''}
        </div>`;
      }).join('');
      const pending = !!my.pendingGrade;
      const attempts = Array.isArray(my.attempts) ? my.attempts : [];
      const canRetake = !!my.canRetake;
      const attemptsBlock = attempts.length ? `
        <div class="card" style="padding:18px 22px;margin-bottom:16px">
          <div class="flex justify-between items-center gap8 wrap" style="margin-bottom:10px">
            <b style="font-size:16px">作答记录</b>
            <span class="small muted">共作答 ${my.attemptsUsed} 次${maxAttempts === 0 ? '（不限次数）' : ` / 最多 ${maxAttempts} 次`} · 取最高分</span>
          </div>
          <div class="quiz-attempts">${attempts.map((a) => `<span class="attempt-chip ${a.isBest ? 'best' : ''}">第 ${a.attemptNo} 次 <b>${a.pendingGrade ? `自动判分 ${a.objectiveScore}` : a.score}</b> 分${a.pendingGrade ? ' · 待批改' : ''}${a.isBest ? ' · 最高' : ''}</span>`).join('')}</div>
          ${(my.pendingCount && !pending) ? `<div class="small muted" style="margin-top:10px">另有 ${my.pendingCount} 次作答的主观题待教师批改，批改后自动重新比较最高分。</div>` : ''}
          <div class="small muted" style="margin-top:10px">下方为最高分答卷的逐题复盘；其他作答的分数可在上方记录中查看。</div>
        </div>` : '';
      const retakeHint = `还有${attemptsLeft == null ? '不限' : ` ${attemptsLeft} 次`}作答机会，可再考一次取最高分`;
      appEl.innerHTML = `
      ${topbar()}
      <main class="page quiz-page exam-page">
        <button class="back-link" id="back-class">← 返回班级空间</button>
        ${heroHead('正式考试 · 成绩单', `<div class="hero-actions"><span class="tag ${pending ? 'amber' : my.passed ? 'green' : 'red'}" style="padding:8px 16px;font-size:14px">${pending ? `待批改 · 自动判分 ${my.objectiveScore} 分` : `${my.passed ? '已及格' : '未及格'} · 最高 ${my.score} 分`}</span></div>`)}
        <div class="quiz-result ${pending ? 'pending' : my.passed ? 'pass' : 'fail'}">
          ${pending ? `<div class="big-score pending-score">待批改<small>自动判分 ${my.objectiveScore} / ${objectiveTotal} 分</small></div>` : `<div class="big-score">${my.score}<small>/ ${my.totalScore} 分 · 最高分</small></div>`}
          <div>
            <div class="verdict">${pending ? '人工阅卷题等待教师批改' : my.passed ? '考试及格通过（取最高分）' : '未达及格线'}</div>
            <div class="small muted">${pending
              ? `第 ${my.attemptNo} 次交卷于 ${fmtDateTime(my.submittedAt)}${my.durationSec != null ? ` · 用时 ${fmtDurShort(my.durationSec)}` : ''} · 人工阅卷题共 ${my.totalScore - objectiveTotal} 分待批改，批改后自动更新总分、及格状态与任务点${canRetake ? ` · ${retakeHint}` : ''}`
              : `及格线 ${exam.passScore} 分 · 最高分答卷（第 ${my.attemptNo} 次）提交于 ${fmtDateTime(my.submittedAt)}${my.durationSec != null ? ` · 用时 ${fmtDurShort(my.durationSec)}` : ''}${exam.manualCount ? ` · 自动判分 ${my.objectiveScore} 分 + 人工阅卷 ${my.subjectiveScore} 分` : ''} · ${my.passed ? '已自动完成「考试及格」任务点' : (canRetake ? retakeHint : '未完成对应任务点，可联系老师重置后重考')}${my.answerId && !String(my.answerId).startsWith('local_') ? ` · 卷王答卷 ${esc(String(my.answerId).slice(0, 8))}…` : ''}`}${my.switchCount ? ` · 切屏 ${my.switchCount} 次` : ''}</div>
          </div>
        </div>
        ${attemptsBlock}
        <div class="q-list">${reviewHtml}</div>
        <div class="flex justify-between items-center gap12 wrap mt16">
          <span class="small muted">${exam.manualCount ? '自动判分部分（含代码沙箱评测）交卷即出分，简答 / 人工阅卷编程题由教师批改后回写' : '成绩与逐题得分由考试引擎、本地判分与代码沙箱自动回传'} · 多次作答取最高分</span>
          <div class="flex gap8 wrap">
            <button class="btn${canRetake ? '' : ' primary'}" id="back-class-2">返回班级空间${canRetake ? '' : ' →'}</button>
            ${canRetake ? `<button class="btn primary" id="retake-exam-btn" style="padding:10px 24px">再考一次${attemptsLeft == null ? '' : `（剩 ${attemptsLeft} 次）`} →</button>` : ''}
          </div>
        </div>
      </main>`;
      bindTopbar();
      $('#back-class').addEventListener('click', () => { location.hash = backHash; });
      const b2 = $('#back-class-2'); if (b2) b2.addEventListener('click', () => { location.hash = backHash; });
      const retakeBtn = $('#retake-exam-btn');
      if (retakeBtn) retakeBtn.addEventListener('click', async () => {
        retakeBtn.disabled = true;
        try {
          await api(`/api/student/exams/${id}/start`, { method: 'POST' });
          renderStudentExam(id);
        } catch (e) { toast(e.message, 'error'); retakeBtn.disabled = false; }
      });
      return;
    }

    // ---- 未交卷且不能作答 ----
    if (!canTake) {
      const msg = reason === 'not_started' ? `考试尚未开始${exam.startAt ? `，开考时间 ${fmtDateTime(exam.startAt)}` : ''}`
        : reason === 'ended' ? '考试已过截止时间，未参加本次考试'
        : reason === 'closed' ? '老师已结束本场考试，你未参加'
        : reason === 'no_attempts' ? `已用完本场考试的作答次数（最多 ${maxAttempts} 次）`
        : '当前无法参加本场考试';
      appEl.innerHTML = `
      ${topbar()}
      <main class="page quiz-page exam-page">
        <button class="back-link" id="back-class">← 返回班级空间</button>
        ${heroHead('正式考试')}
        <div class="card"><div class="empty"><div class="big empty-mark" aria-hidden="true"></div>${esc(msg)}<br/><span class="small">${reason === 'not_started' ? '请到开考时间后再进入考场' : '如需额外作答机会，请联系任课教师重置'}</span></div></div>
        <div class="flex justify-end mt16"><button class="btn primary" id="back-class-2">返回班级空间 →</button></div>
      </main>`;
      bindTopbar();
      $('#back-class').addEventListener('click', () => { location.hash = backHash; });
      const b2 = $('#back-class-2'); if (b2) b2.addEventListener('click', () => { location.hash = backHash; });
      return;
    }

    // ---- 尚未开始（或上次计时已耗尽）：考前须知 + 开始按钮 ----
    if (!activeAttempt) {
      appEl.innerHTML = `
      ${topbar()}
      <main class="page quiz-page exam-page">
        <button class="back-link" id="back-class">← 返回班级空间</button>
        ${heroHead('正式考试 · 考前须知')}
        ${exam.description ? `<div class="card hw-desc"><div class="card-head"><h2>考试说明</h2></div><div class="hw-text">${esc(exam.description).replace(/\n/g, '<br/>')}</div></div>` : ''}
        <div class="card exam-intro">
          <div class="card-head"><h2>作答规则</h2><span class="hint">由学习不通工作台计时，自动判分 / 代码沙箱评测 / 人工阅卷协同完成</span></div>
          <div class="exam-facts">
            <div><span>题量</span><b>${exam.questionCount}<small>题</small></b></div>
            <div><span>总分</span><b>${exam.totalScore}<small>分</small></b></div>
            <div><span>及格线</span><b>${exam.passScore}<small>分</small></b></div>
            <div><span>作答次数</span><b>${maxAttempts === 0 ? '不限' : `${maxAttempts}<small>次</small>`}</b></div>
            <div><span>计分</span><b class="sm">多次取最高</b></div>
            <div><span>选项顺序</span><b class="sm">${exam.shuffleOptions ? '按次乱序' : '固定原序'}</b></div>
            <div><span>限时</span><b>${exam.durationMin ? `${exam.durationMin}<small>分钟</small>` : '不限时'}</b></div>
            <div><span>开考时间</span><b class="sm">${exam.startAt ? fmtDateTime(exam.startAt) : '立即'}</b></div>
            <div><span>截止时间</span><b class="sm">${exam.endAt ? fmtDateTime(exam.endAt) : '不限'}</b></div>
          </div>
          <ul class="exam-rules">
            <li>题型包含${[...new Set(questions.map((q) => TYPE_LABEL[q.type] || '题目'))].join('、')}：单选 / 多选 / 判断 / 填空 / 计算与含测试用例的编程题交卷即自动判分${exam.autoCodeCount ? `（其中 ${exam.autoCodeCount} 道编程题由代码沙箱按测试用例评测）` : ''}${exam.manualCount ? `；简答与未配置测试用例的编程题共 ${exam.manualCount} 道由教师人工阅卷，批改后出总分` : ''}；交卷后可查看逐题复盘。</li>
            <li>点击「开始答题」即开始计时${exam.durationMin ? `，限时 ${exam.durationMin} 分钟` : ''}；中途离开页面计时不会暂停。</li>
            <li>倒计时结束将自动交卷（只提交已填写的答案）；请务必在时限内手动交卷。</li>
            <li>考试期间会监测页面切换（切屏 / 离开页面）并记录次数，教师端可见，请勿离开考试页面或切换应用。</li>
            <li>${attemptRuleText}；${exam.shuffleOptions ? '每次作答的选项顺序会按学员和作答次打乱（判断题除外）' : '选项保持固定顺序'}，刷新页面不会改变本次顺序。</li>
            <li>达到及格线 ${exam.passScore} 分即自动完成对应「考试及格」任务点；${maxAttempts === 1 ? '每人仅有一次作答机会，如需重考请联系老师重置。' : (maxAttempts === 0 ? '作答次数不限，系统保留最高分。' : `最多可作答 ${maxAttempts} 次，系统保留最高分；用完次数后需联系老师重置。`)}</li>
            ${attempt && attempt.expired ? '<li style="color:var(--red)">你上次的作答计时已耗尽且未交卷，重新开始将重新计时。</li>' : ''}
          </ul>
          <div class="flex justify-between items-center gap12 wrap mt12">
            <span class="small muted">准备好后再点击开始，避免误触开考</span>
            <button class="btn primary" id="start-exam-btn" style="padding:10px 26px">${attemptsUsed > 0 ? `开始第 ${attemptsUsed + 1} 次作答 →` : '开始答题 →'}</button>
          </div>
        </div>
      </main>`;
      bindTopbar();
      $('#back-class').addEventListener('click', () => { location.hash = backHash; });
      $('#start-exam-btn').addEventListener('click', async () => {
        const btn = $('#start-exam-btn');
        btn.disabled = true;
        try {
          await api(`/api/student/exams/${id}/start`, { method: 'POST' });
          renderStudentExam(id);
        } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
      });
      return;
    }

    // ---- 作答中：试卷 + 倒计时 ----
    const questionHtml = questions.map((qq, i) => {
      const isMulti = qq.type === 'multiple';
      if (isManualQ(qq)) {
        const isCode = qq.type === 'code';
        return `<div class="q-card exam-q" data-q="${i}">
          <div class="q-head">
            <span class="q-no">${i + 1}</span>
            <span class="q-stem">${esc(qq.title)}</span>
            <span class="tag teal">${TYPE_LABEL[qq.type]}</span>
            <span class="q-score">${qq.score} 分</span>
          </div>
          <textarea class="input hw-input exam-sub-text ${isCode ? 'exam-code-text' : ''}" data-sub-q="${i}"${isCode ? ` data-code-lang="${esc(qq.language || 'python')}"` : ''} rows="${isCode ? 7 : 5}" maxlength="${isCode ? 5000 : 2000}" placeholder="${isCode ? '请在这里写下代码（最多 5000 字，本题由教师人工阅卷）' : '请在这里作答（最多 2000 字，教师人工阅卷）'}"></textarea>
          <div class="small muted" style="margin-top:6px">${TYPE_LABEL[qq.type]}由教师人工阅卷，批改后公布得分与参考答案</div>
        </div>`;
      }
      if (qq.type === 'code') {
        const langLabel = qq.languageLabel || codeLangLabel(qq.language);
        const limitMs = qq.timeLimitMs || CODE_TIME_DEFAULT;
        const memMb = qq.memoryLimitMb || CODE_MEM_DEFAULT;
        return `<div class="q-card exam-q" data-q="${i}">
          <div class="q-head">
            <span class="q-no">${i + 1}</span>
            <span class="q-stem">${esc(qq.title)}</span>
            <span class="tag teal">${TYPE_LABEL.code} · ${esc(langLabel)}</span>
            <span class="q-score">${qq.score} 分</span>
          </div>
          <textarea class="input hw-input exam-sub-text exam-code-text" data-sub-q="${i}" data-code-lang="${esc(qq.language || 'python')}" rows="9" maxlength="5000" placeholder="请用 ${esc(langLabel)} 编写完整程序：从标准输入读取，向标准输出打印结果（最多 5000 字）"></textarea>
          <div class="small muted" style="margin-top:8px">交卷后由代码沙箱按 ${Number(qq.testCaseCount || 0)} 组测试用例自动评测（每组限时 ${limitMs} ms，内存 ${memMb} MB），按通过组数占比计分</div>
        </div>`;
      }
      if (qq.type === 'fill' || qq.type === 'calc') {
        const tol = qq.tolerance == null ? 0.01 : qq.tolerance;
        return `<div class="q-card exam-q" data-q="${i}">
          <div class="q-head">
            <span class="q-no">${i + 1}</span>
            <span class="q-stem">${esc(qq.title)}</span>
            <span class="tag teal">${TYPE_LABEL[qq.type]}</span>
            <span class="q-score">${qq.score} 分</span>
          </div>
          <input class="input exam-text-input" data-text-q="${i}" maxlength="200" ${qq.type === 'calc' ? 'inputmode="decimal"' : ''} placeholder="${qq.type === 'calc' ? `请输入数值答案（允许误差 ±${tol}）` : '请输入答案（忽略大小写与多余空格）'}" />
          <div class="small muted" style="margin-top:6px">${qq.type === 'calc' ? `计算题填写数值即可，允许误差 ±${tol}，系统自动判分` : '填空题填写一个答案即可，系统自动判分（忽略大小写与多余空格）'}</div>
        </div>`;
      }
      return `<div class="q-card exam-q" data-q="${i}">
        <div class="q-head">
          <span class="q-no">${i + 1}</span>
          <span class="q-stem">${esc(qq.title)}</span>
          <span class="tag teal">${TYPE_LABEL[qq.type] || '题目'}</span>
          <span class="q-score">${qq.score} 分</span>
        </div>
        <div class="q-opts">
          ${(qq.options || []).map((opt, oi) => `<label class="q-opt">
            <input type="${isMulti ? 'checkbox' : 'radio'}" name="q_${i}" value="${esc(opt.id)}" />
            <span class="letter">${LETTERS[oi] || oi + 1}</span><span class="grow">${esc(opt.title)}</span>
          </label>`).join('')}
        </div>
        ${isMulti ? '<div class="small muted" style="margin-top:6px">多选题：全部选对才得分，少选、错选均不得分</div>' : ''}
      </div>`;
    }).join('');

    appEl.innerHTML = `
    ${topbar()}
    <main class="page quiz-page exam-page">
      ${heroHead(`正式考试 · 第 ${attempt.attemptNo || 1} 次作答`, `<div class="hero-actions"><div class="exam-clock-wrap"><button type="button" class="btn small" id="exam-fullscreen-btn">进入全屏作答</button><span class="tag amber" id="exam-switch-badge" ${attempt.switchCount ? '' : 'hidden'}>已切屏 ${attempt.switchCount || 0} 次</span><div class="exam-clock" id="exam-clock"><span>剩余时间</span><b id="exam-countdown">--:--</b></div></div></div>`)}
      <form id="exam-form" autocomplete="off">
        <div class="q-list">${questionHtml}</div>
        <div class="quiz-submit-bar">
          <span class="small muted">第 ${attempt.attemptNo || 1} 次作答 · 共 ${questions.length} 题 · 满分 ${exam.totalScore} 分 · 及格线 ${exam.passScore} 分 · ${exam.manualCount ? '自动判分（含编程题代码沙箱）交卷即出分，需人工阅卷部分由教师批改' : '交卷后立即自动判分（含编程题代码沙箱）'} · ${attemptRuleText}</span>
          <button class="btn primary" type="submit" id="exam-submit-btn" style="padding:10px 26px">交卷</button>
        </div>
      </form>
    </main>`;
    bindTopbar();
    enhanceCodeEditors(appEl);

    const collect = (form) => {
      const answers = {};
      questions.forEach((qq, i) => {
        if (isManualQ(qq) || qq.type === 'code') {
          const ta = form.querySelector(`[data-sub-q="${i}"]`);
          const text = ta ? ta.value.trim() : '';
          if (text) answers[qq.id] = text;
        } else if (qq.type === 'fill' || qq.type === 'calc') {
          const inp = form.querySelector(`[data-text-q="${i}"]`);
          const text = inp ? inp.value.trim() : '';
          if (text) answers[qq.id] = text;
        } else if (qq.type === 'multiple') {
          const vals = $$(`input[name="q_${i}"]:checked`, form).map((el) => el.value);
          if (vals.length) answers[qq.id] = vals;
        } else {
          const el = form.querySelector(`input[name="q_${i}"]:checked`);
          if (el) answers[qq.id] = el.value;
        }
      });
      return answers;
    };
    let submitting = false;
    const submitExam = async (answers, auto = false) => {
      if (submitting) return;
      submitting = true;
      const btn = $('#exam-submit-btn');
      if (btn) btn.disabled = true;
      try {
        const r = await api(`/api/student/exams/${id}/submit`, { method: 'POST', body: { answers } });
        clearTimer();
        if (r.pendingGrade) toast(`第 ${r.attemptNo || 1} 次交卷成功，自动判分 ${r.objectiveScore} 分；主观题待教师批改`, 'ok');
        else toast(`第 ${r.attemptNo || 1} 次交卷成功，得分 ${r.score} / ${r.totalScore} 分${r.isBest ? ' · 当前最高分' : ''}${r.passed ? ' · 已及格' : ' · 未达及格线'}`, (r.passed || r.isBest) ? 'ok' : '');
        renderStudentExam(id);
      } catch (e) {
        toast(e.message, 'error');
        submitting = false;
        if (btn) btn.disabled = false;
        if (auto) renderStudentExam(id);
      }
    };
    const form = $('#exam-form');
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      for (let i = 0; i < questions.length; i++) {
        const qq = questions[i];
        if (isManualQ(qq) || qq.type === 'code') {
          const ta = form.querySelector(`[data-sub-q="${i}"]`);
          if (!ta || !ta.value.trim()) {
            toast(`请先完成第 ${i + 1} 题`, 'error');
            const card = form.querySelector(`[data-q="${i}"]`);
            if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
            if (ta) ta.focus();
            return;
          }
          continue;
        }
        if (qq.type === 'fill' || qq.type === 'calc') {
          const inp = form.querySelector(`[data-text-q="${i}"]`);
          if (!inp || !inp.value.trim()) {
            toast(`请先完成第 ${i + 1} 题`, 'error');
            const card = form.querySelector(`[data-q="${i}"]`);
            if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
            if (inp) inp.focus();
            return;
          }
          continue;
        }
        const checked = $$(`input[name="q_${i}"]:checked`, form);
        if (checked.length === 0) {
          toast(`请先完成第 ${i + 1} 题`, 'error');
          const card = form.querySelector(`[data-q="${i}"]`);
          if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
      }
      submitExam(collect(form), false);
    });

    // 倒计时：服务端剩余秒数为准，本页内递减；剩 60 秒变红提醒；归零自动交卷
    clearTimer();
    // v0.29.0 完整性监测：切屏 / 全屏退出 / 复制粘贴 / 右键 / 离线；达到教师设置的阈值自动交卷
    let switchCount = Number(attempt.switchCount || 0);
    const lastEventAt = {};
    const integrityHint = (kind) => ({ visibility: '离开考试页面', blur: '考试窗口失焦', fullscreen_exit: '退出全屏', copy: '复制试题', paste: '粘贴内容', contextmenu: '打开右键菜单', offline: '网络离线' })[kind] || '异常操作';
    const reportSwitch = (kind) => {
      if (submitting) return;
      const now = Date.now();
      if (now - (lastEventAt[kind] || 0) < 1200) return;
      lastEventAt[kind] = now;
      api(`/api/student/exams/${id}/integrity`, { method: 'POST', body: { kind } }).then((r) => {
        if (!r) return;
        if (r.switchCount != null) switchCount = r.switchCount;
        const badge = $('#exam-switch-badge');
        if (badge && switchCount > 0) { badge.textContent = `已切屏 ${switchCount} 次${r.autoSubmitSwitch ? ` / 达 ${r.autoSubmitSwitch} 次自动交卷` : ''}`; badge.hidden = false; }
        if (r.autoSubmit) {
          toast(`达到防作弊阈值（切屏 ${switchCount} 次），正在自动交卷…`, 'error');
          clearTimer();
          submitExam(collect(form), true);
        } else if (kind === 'visibility' || kind === 'blur') toast(`检测到${integrityHint(kind)}，已记录（切屏 ${switchCount} 次）`, 'error');
        else toast(`检测到${integrityHint(kind)}，已记录`, '');
      }).catch(() => {});
    };
    const onExamVis = () => { if (document.hidden) reportSwitch('visibility'); };
    const onExamBlur = () => { setTimeout(() => { if (!document.hasFocus()) reportSwitch('blur'); }, 60); };
    const onExamFs = () => { if (!document.fullscreenElement && activeAttempt) reportSwitch('fullscreen_exit'); };
    const onExamCopy = (e) => { if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return; reportSwitch('copy'); };
    const onExamPaste = (e) => { if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return; reportSwitch('paste'); };
    const onExamCtx = (e) => { if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return; reportSwitch('contextmenu'); };
    const onExamOffline = () => reportSwitch('offline');
    document.addEventListener('visibilitychange', onExamVis);
    window.addEventListener('blur', onExamBlur);
    document.addEventListener('fullscreenchange', onExamFs);
    document.addEventListener('copy', onExamCopy);
    document.addEventListener('paste', onExamPaste);
    document.addEventListener('contextmenu', onExamCtx);
    window.addEventListener('offline', onExamOffline);
    const fsBtn = $('#exam-fullscreen-btn');
    if (fsBtn) fsBtn.addEventListener('click', async () => {
      try {
        if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
        fsBtn.textContent = '已进入全屏';
      } catch { toast('当前浏览器不允许自动进入全屏，可以手动全屏后继续作答', ''); }
    });
    state.examGuard = () => {
      document.removeEventListener('visibilitychange', onExamVis);
      window.removeEventListener('blur', onExamBlur);
      document.removeEventListener('fullscreenchange', onExamFs);
      document.removeEventListener('copy', onExamCopy);
      document.removeEventListener('paste', onExamPaste);
      document.removeEventListener('contextmenu', onExamCtx);
      window.removeEventListener('offline', onExamOffline);
    };

    const startLeft = attempt.remainingSec == null ? null : Math.max(0, Math.floor(attempt.remainingSec));
    const clockEl = $('#exam-clock');
    if (startLeft == null) {
      if (clockEl) clockEl.classList.add('untimed');
      const cd = $('#exam-countdown'); if (cd) cd.textContent = '不限时';
    } else {
      let left = startLeft;
      const paint = () => {
        const cd = $('#exam-countdown');
        if (cd) cd.textContent = fmtExamTime(left);
        if (clockEl) {
          clockEl.classList.toggle('urgent', left <= 60);
          clockEl.classList.toggle('calm', left > 60);
        }
      };
      paint();
      let tick = 0;
      state.timer = setInterval(() => {
        tick += 1;
        if (tick % 12 === 0) {
          // 每 12 秒与服务端校准一次剩余时间，抵消锁屏/休眠造成的计时漂移
          api(`/api/student/exams/${id}`).then((fresh) => {
            if (fresh && fresh.attempt && fresh.attempt.remainingSec != null) left = Math.min(left, Math.max(0, Math.floor(fresh.attempt.remainingSec)));
          }).catch(() => {});
        }
        left -= 1;
        paint();
        if (left <= 0) {
          clearTimer();
          toast('考试时间到，正在自动交卷…', 'error');
          submitExam(collect(form), true);
        }
      }, 1000);
    }
  }

  // ------------------------------------------------------------------ 教师端
  // ------------------------------------------------------------------ 教师端首页 v2：课程中心 + 学习通式导航
  function thIcon(name) {
    const paths = {
      home: '<path d="M40 104l88-64 88 64"/><path d="M56 104v96h144v-96"/><path d="M104 200v-56h48v56"/>',
      book: '<rect x="40" y="44" width="176" height="168" rx="12"/><path d="M40 92h176M88 44v48"/>',
      grid: '<rect x="42" y="42" width="68" height="68" rx="12"/><rect x="146" y="42" width="68" height="68" rx="12"/><rect x="42" y="146" width="68" height="68" rx="12"/><rect x="146" y="146" width="68" height="68" rx="12"/>',
      spark: '<path d="M128 44l18 48 48 18-48 18-18 48-18-48-48-18 48-18 18-48z"/><path d="M196 164l7 19 19 7-19 7-7 19-7-19-19-7 19-7 7-19z"/>',
      clock: '<circle cx="128" cy="128" r="88"/><path d="M128 80v48l32 20"/>',
      info: '<circle cx="128" cy="128" r="88"/><path d="M128 92v44M128 164h.5"/>',
      exam: '<rect x="40" y="56" width="176" height="144" rx="10"/><path d="M64 104h128M64 144h72"/>',
      search: '<circle cx="112" cy="112" r="68"/><path d="M168 168l48 48"/>',
      plus: '<path d="M128 56v144M56 128h144"/>',
      check: '<rect x="42" y="42" width="172" height="172" rx="16"/><path d="M84 132l30 30 58-68"/>',
      quiz: '<rect x="44" y="40" width="168" height="176" rx="14"/><path d="M76 88h104M76 128h104M76 168h56"/>',
      edit: '<path d="M76 198l14-42L198 48l20 20-108 108-34 22z"/><path d="M160 66l30 30"/>',
      folder: '<path d="M44 88a12 12 0 0 1 12-12h48l22 24h74a12 12 0 0 1 12 12v82a12 12 0 0 1-12 12H56a12 12 0 0 1-12-12V88z"/>',
      disc: '<path d="M52 108v40l104 48V60L52 108z"/><path d="M184 100a38 38 0 0 1 0 56M72 148l12 48h28"/>',
      users: '<circle cx="96" cy="92" r="30"/><path d="M40 200c4-34 26-52 56-52s52 18 56 52"/><circle cx="176" cy="104" r="24"/><path d="M166 152c26 2 42 16 46 48"/>',
      chart: '<path d="M48 200V116M104 200V72M160 200v-62M216 200V52"/>',
      copy: '<rect x="88" y="88" width="112" height="112" rx="10"/><path d="M168 88V64a8 8 0 0 0-8-8H64a8 8 0 0 0-8 8v96a8 8 0 0 0 8 8h24"/>',
      user: '<circle cx="128" cy="96" r="40"/><path d="M48 216c8-42 40-64 80-64s72 22 80 64"/>',
      close: '<path d="M72 72l112 112M184 72L72 184"/>',
    };
    return `<svg viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="18" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
  }

  const thFullTerm = (c) => {
    const t = String((c && c.term) || '').trim();
    if (!t) return '当前学期';
    return t.includes('学期') ? t : `${t}学期`;
  };
  const thCoverTitle = (name) => {
    const s = String(name || '').trim();
    const first = s.split(/\s*[·|｜]\s*/)[0].trim();
    const out = first || s || '未命名班级';
    return out.length > 20 ? `${out.slice(0, 19)}…` : out;
  };
  const thCoverMono = (name) => {
    const s = String(name || '').trim();
    const m = s.match(/[A-Za-z0-9]{2,}/);
    if (m) return m[0].replace(/[0-9]/g, '').slice(0, 2).toUpperCase() || m[0].slice(0, 2).toUpperCase();
    const han = s.replace(/[^\u4e00-\u9fa5]/g, '');
    return (han || s || '课').slice(0, 2);
  };

  function thCourseCard(c) {
    const term = c.term || '本学期';
    const created = fmtDateTime(c.created_at).split(' ')[0] || '';
    const stamp = Number(c.member_count) > 0 ? '正在开课' : '准备开课';
    const search = [c.name, c.term, c.inviteCode, c.invite_code].filter(Boolean).join(' ').toLowerCase();
    return `<article class="th-course-card th-course-card-link" data-th-class data-th-href="#/teacher/class/${c.id}" role="link" tabindex="0" aria-label="进入课堂：${esc(c.name)}" data-search="${esc(search)}">
      <div class="th-course-cover">
        <div class="th-cover-top"><span class="th-cover-tag">课程班级 · ${esc(term)}</span><span class="th-cover-stamp">${stamp}</span></div>
        <div class="th-cover-title">${esc(thCoverTitle(c.name))}</div>
        <div class="th-cover-sub">${esc(term)}${Number(c.member_count) > 0 ? ` · ${Number(c.member_count)} 名学员` : ' · 等待学员加入'}</div>
        <span class="th-cover-mono" aria-hidden="true">${esc(thCoverMono(c.name))}</span>
      </div>
      <div class="th-course-body">
        <div class="th-title-row"><h3>${esc(c.name)}</h3><span class="th-term-chip">${esc(term)}</span></div>
        <div class="th-meta-row">
          <span>班级码 <b>${esc(c.inviteCode)}</b></span>
          <button type="button" class="th-copy-btn" data-copy-code="${esc(c.inviteCode)}" aria-label="复制班级码 ${esc(c.inviteCode)}" title="复制班级码">${thIcon('copy')}</button>
          <span>创建于 ${esc(created)}</span>
        </div>
        ${Number(c.unreadChat) > 0 ? `<a class="th-chat-unread" href="#/teacher/class/${c.id}?tab=interact&sec=chat"><i></i>班级群聊有 ${Number(c.unreadChat)} 条新消息 →</a>` : ''}
        <div class="th-course-foot">
          <span class="th-mini-stats"><b>${Number(c.member_count) || 0}</b> 学员 · <b>${Number(c.course_count) || 0}</b> 门课程 · <b>${Number(c.signin_count) || 0}</b> 次签到</span>
          <a class="th-enter-btn" href="#/teacher/class/${c.id}">进入课堂 →</a>
        </div>
      </div>
    </article>`;
  }

  function thPrepCard(classes) {
    const primary = classes[0] || null;
    const done1 = !!primary;
    const done2 = !!primary && Number(primary.member_count) > 0;
    const done3 = !!primary && Number(primary.course_count) > 0 && Number(primary.signin_count) > 0;
    const doneCount = [done1, done2, done3].filter(Boolean).length;
    const steps = [
      {
        done: done1, title: done1 ? '班级已创建' : '新建班级',
        desc: done1 ? `班级码 ${primary.inviteCode} 已生成` : '建课后会生成 6 位班级码',
        href: done1 ? `#/teacher/class/${primary.id}` : '', action: done1 ? '' : 'new',
      },
      {
        done: done2, title: '邀请学员加入',
        desc: done2 ? `已有 ${Number(primary.member_count)} 名学员` : (primary ? '把班级码发到课程群里' : '班级建好后，把班级码发给学员'),
        href: primary ? `#/teacher/class/${primary.id}?tab=learn&sec=members` : '', action: primary ? '' : 'new',
      },
      {
        done: done3, title: '绑定课程，发起第一次互动',
        desc: done3 ? '课程与互动已就绪' : (primary ? (Number(primary.course_count) > 0 ? '课程已绑定，可以发起签到或测验了' : '绑定 PlayEdu 课程后开始学习') : '绑定课程后开始学习与测验'),
        href: primary ? `#/teacher/class/${primary.id}?tab=teach&sec=courses` : '', action: primary ? '' : 'new',
      },
    ];
    const firstOpen = steps.findIndex((s) => !s.done);
    const itemHtml = (s, i) => {
      const cls = `th-prep-item${s.done ? ' done' : ''}${i === firstOpen ? ' current' : ''}`;
      const inner = `<i>${s.done ? '✓' : i + 1}</i><span><b>${esc(s.title)}</b><small>${esc(s.desc)}</small></span>`;
      if (s.action === 'new') return `<button type="button" class="${cls}" data-open-new-class>${inner}</button>`;
      if (s.href) return `<a class="${cls}" href="${esc(s.href)}">${inner}</a>`;
      return `<div class="${cls}">${inner}</div>`;
    };
    return `<div class="th-prep-card" aria-label="开课准备 ${doneCount} / 3">
      <div class="th-prep-head"><b>开课准备</b><span>${doneCount} / 3</span></div>
      ${steps.map(itemHtml).join('')}
    </div>`;
  }

  function thToolsHtml(classes) {
    const cls = classes[0] || null;
    const id = cls ? cls.id : null;
    const tools = [
      { label: '发起签到', icon: 'check', color: 'clay', href: id ? `#/teacher/class/${id}?tab=interact&sec=signin` : '' },
      { label: '发布测验', icon: 'quiz', color: 'pine', href: id ? `#/teacher/class/${id}?tab=teach&sec=quiz` : '' },
      { label: '布置作业', icon: 'edit', color: 'gold', href: id ? `#/teacher/class/${id}?tab=teach&sec=homework` : '' },
      { label: '课程资料', icon: 'folder', color: 'slate', href: id ? `#/teacher/class/${id}?tab=teach&sec=resources` : '' },
      { label: '课程通知', icon: 'disc', color: 'plum', href: id ? `#/teacher/class/${id}?tab=interact&sec=notice` : '' },
      { label: '班级成员', icon: 'users', color: 'moss', href: id ? `#/teacher/class/${id}?tab=learn&sec=members` : '' },
      { label: '学情统计', icon: 'chart', color: 'teal', href: id ? `#/teacher/class/${id}?tab=learn&sec=warning` : '' },
      { label: 'AI 助教', icon: 'spark', color: '', href: '#/assistant', ai: true },
    ];
    return tools.map((t) => {
      const inner = `<span class="th-tool-icon ${t.color ? `c-${t.color}` : ''}">${thIcon(t.icon)}</span><b>${esc(t.label)}</b>`;
      if (!t.href) return `<button type="button" class="th-tool" data-open-new-class>${inner}</button>`;
      return `<a class="th-tool${t.ai ? ' ai' : ''}" href="${esc(t.href)}">${inner}</a>`;
    }).join('');
  }

  function thHomeFeedHtml(events) {
    const list = (events || []).filter((e) => e.eventType !== 'login').slice(0, 4);
    if (!list.length) return `<div class="th-empty-note">还没有教学动态。班级建好后，签到、测验和作业会记在这里。</div>`;
    return `<div class="th-acts">${list.map((e) => `<div class="th-act">
      <span class="th-dot${e.actorRole === 'teacher' ? ' teacher' : ''}"></span>
      <span class="th-act-text">${eventText(e)}${e.className && e.eventType !== 'class_create' ? ` <span class="th-act-class">· ${esc(e.className)}</span>` : ''}</span>
      <time>${fmtClock(e.occurredAt)}</time>
    </div>`).join('')}</div>`;
  }

  function openTeacherAccountSheet(logout) {
    if (!state.me) return;
    const m = state.me;
    const mask = document.createElement('div');
    mask.className = 'modal-mask th-sheet-mask';
    mask.innerHTML = `<div class="th-sheet" role="dialog" aria-modal="true" aria-label="我的账号">
      <div class="th-sheet-head"><div><b>${esc(m.name)}</b><span>教师账号 · 学习不通</span></div><button type="button" class="th-icon-btn" data-close-sheet aria-label="关闭">${thIcon('close')}</button></div>
      <a class="th-sheet-link" href="${esc(state.links.pc)}" target="_blank" rel="noopener">学习端 <span>↗</span></a>
      <a class="th-sheet-link" href="${esc(state.links.admin)}" target="_blank" rel="noopener">管理后台 <span>↗</span></a>
      <a class="th-sheet-link" href="${esc(state.links.exam)}" target="_blank" rel="noopener">考试引擎 <span>↗</span></a>
      <a class="th-sheet-link" href="#/analysis">班级学习分析 · 知识图谱 <span>→</span></a>
      <a class="th-sheet-link" href="#/learn">内置课程中心 <span>→</span></a>
      <a class="th-sheet-link" href="#/resources">开放资源中心 <span>→</span></a>
      <button type="button" class="th-sheet-link th-sheet-logout" id="th-sheet-logout">退出登录</button>
    </div>`;
    document.body.appendChild(mask);
    const close = () => mask.remove();
    mask.addEventListener('click', (ev) => {
      if (ev.target === mask || (ev.target.closest && ev.target.closest('[data-close-sheet]'))) close();
    });
    const lo = mask.querySelector('#th-sheet-logout');
    if (lo) lo.addEventListener('click', () => { close(); logout(); });
  }

  function bindTeacherHome(d) {
    const classes = d.classes || [];
    const openNew = () => {
      const p = $('#new-class-panel');
      if (!p) return;
      p.classList.remove('hidden');
      const input = $('#class-name');
      if (input) { input.focus(); }
      const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      p.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    };
    $$('[data-open-new-class]', appEl).forEach((b) => b.addEventListener('click', openNew));
    $$('[data-th-href]', appEl).forEach((card) => {
      card.addEventListener('click', (ev) => {
        if (ev.target.closest('button, a')) return;
        location.hash = card.dataset.thHref;
      });
      card.addEventListener('keydown', (ev) => {
        if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === card) {
          ev.preventDefault();
          location.hash = card.dataset.thHref;
        }
      });
    });
    const cancel = $('#cancel-new-class');
    if (cancel) cancel.addEventListener('click', () => { const p = $('#new-class-panel'); if (p) p.classList.add('hidden'); });
    const form = $('#new-class-form');
    if (form) form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        const name = $('#class-name').value.trim();
        if (!name) return;
        const r = await api('/api/teacher/classes', { method: 'POST', body: { name, term: $('#class-term').value } });
        toast(`班级「${r.class.name}」已创建`, 'ok');
        renderTeacherHome();
      } catch (e) { toast(e.message, 'error'); }
    });
    $$('[data-th-scroll]', appEl).forEach((el) => el.addEventListener('click', (ev) => {
      const target = document.getElementById(el.dataset.thScroll);
      if (!target) return;
      if (location.hash === '#/teacher' || location.hash === '' || location.hash === '#') {
        ev.preventDefault();
        const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      }
    }));
    const brand = $('#th-brand');
    if (brand) brand.addEventListener('click', () => { window.scrollTo(0, 0); location.hash = '#/teacher'; });
    const mBrand = $('#th-m-brand');
    if (mBrand) mBrand.addEventListener('click', () => { window.scrollTo(0, 0); location.hash = '#/teacher'; });
    const logout = async () => {
      try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
      state.me = null;
      renderLogin();
    };
    const lo = $('#th-logout-btn');
    if (lo) lo.addEventListener('click', logout);
    const help = $('#th-help-btn');
    if (help) help.addEventListener('click', () => toast('在班级里可以发起签到、测验、作业和考试；拿不准的学情，直接问 AI 助教。', ''));

    // 搜索：桌面顶栏与手机搜索框同步，只筛班级
    const s1 = $('#th-search');
    const s2 = $('#th-mobile-search');
    const filter = (raw) => {
      const q = String(raw || '').trim().toLowerCase();
      let visible = 0;
      $$('.th-course-card', appEl).forEach((card) => {
        const hit = !q || (card.dataset.search || '').includes(q);
        card.classList.toggle('hidden', !hit);
        if (hit) visible += 1;
      });
      const add = $('.th-add-card', appEl);
      const prep = $('.th-prep-card', appEl);
      if (add) add.classList.toggle('hidden', !!q);
      if (prep) prep.classList.toggle('hidden', !!q);
      const none = $('#th-no-results');
      if (none) none.classList.toggle('hidden', !(q && visible === 0));
      const grid = $('#th-course-grid');
      if (grid) grid.classList.toggle('th-filtering', !!q);
    };
    [s1, s2].forEach((inp) => {
      if (!inp) return;
      inp.addEventListener('input', () => {
        if (inp === s1 && s2) s2.value = inp.value;
        if (inp === s2 && s1) s1.value = inp.value;
        filter(inp.value);
      });
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') { inp.value = ''; if (inp === s1 && s2) s2.value = ''; if (inp === s2 && s1) s1.value = ''; filter(''); inp.blur(); }
      });
    });
    const clearSearch = $('#th-clear-search');
    if (clearSearch) clearSearch.addEventListener('click', () => {
      if (s1) s1.value = '';
      if (s2) s2.value = '';
      filter('');
      if (s1) s1.focus();
    });
    const mSearchBtn = $('#th-m-search-btn');
    if (mSearchBtn) mSearchBtn.addEventListener('click', () => {
      const wrap = $('#th-msearch-wrap');
      if (!wrap) return;
      wrap.classList.toggle('hidden');
      if (!wrap.classList.contains('hidden') && s2) s2.focus();
    });

    // 复制班级码
    $$('[data-copy-code]', appEl).forEach((btn) => btn.addEventListener('click', async () => {
      const code = btn.dataset.copyCode || '';
      try {
        if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(code);
        else {
          const ta = document.createElement('textarea');
          ta.value = code; ta.style.position = 'fixed'; ta.style.opacity = '0';
          document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
        }
        toast(`班级码 ${code} 已复制`, 'ok');
      } catch { toast(`班级码：${code}`, ''); }
    }));

    // AI 面板：真实输入 / 快捷问法，进入助手后自动填入
    const goAi = (prompt) => {
      const q = String(prompt || '').trim();
      if (q) { try { sessionStorage.setItem('studyflow_ai_prefill', q); } catch { /* ignore */ } }
      location.hash = '#/assistant';
    };
    const aiForm = $('#th-ai-form');
    if (aiForm) aiForm.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const input = $('#th-ai-question');
      goAi(input ? input.value : '');
    });
    $$('[data-ai-prompt]', appEl).forEach((b) => b.addEventListener('click', () => goAi(b.dataset.aiPrompt)));

    const accBtn = $('#th-m-account-btn');
    if (accBtn) accBtn.addEventListener('click', () => openTeacherAccountSheet(logout));
    const mAvatar = $('#th-m-avatar-btn');
    if (mAvatar) mAvatar.addEventListener('click', () => openTeacherAccountSheet(logout));

    // 课程卡、工具等普通 hash 链接；若点击当前页锚点则回到顶部
    $$('a[href="#/teacher"]', appEl).forEach((a) => a.addEventListener('click', (ev) => {
      if (!a.dataset.thScroll && (location.hash === '#/teacher' || location.hash === '' || location.hash === '#')) {
        ev.preventDefault();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }));
  }

  // ------------------------------------------------------------------ v0.23.0 教师课程块编辑器（参考 LearnHouse 块式课程，原创实现）
  function blankCourseBlock(type = 'paragraph') {
    if (type === 'heading') return { type, text: '新的小节标题' };
    if (type === 'bullets') return { type, items: ['第一条要点'] };
    if (type === 'tip') return { type, text: '给学员的学习提示' };
    if (type === 'code') return { type, code: 'print("hello studyflow")', lang: 'python', label: '示例代码' };
    if (type === 'quiz') return { type, question: '新小测题：下面哪一项正确？', options: ['选项 A', '选项 B', '选项 C'], answer: 0, explain: '把解析写在这里，学员作答后显示。' };
    if (type === 'image') return { type, url: '/assets/nebula-light.webp', alt: '课程补充图片', caption: '图片说明（可选）' };
    if (type === 'link') return { type, url: 'https://study.badhope.top', label: '课程资料链接', desc: '给学员的一段说明（可选）' };
    return { type: 'paragraph', text: '写一段补充讲解…' };
  }
  async function renderCourseBlockEditor(params = new URLSearchParams()) {
    clearTimer();
    disposeTutor3d();
    disposeDeepViz();
    disposeMlViz();
    disposeDeepToolbox();
    setObsTheme(true);
    window.scrollTo(0, 0);
    const courseList = BUILTIN_COURSES;
    let courseId = params.get('course') || (courseList[0] && courseList[0].id) || 'deep-learning';
    let course = courseList.find((c) => c.id === courseId) || courseList[0];
    courseId = course ? course.id : 'deep-learning';
    let lessonIdx = Number(params.get('lesson') || 0);
    if (!Number.isInteger(lessonIdx) || lessonIdx < 0 || lessonIdx >= (course.lessons || []).length) lessonIdx = 0;
    let blocks = [];
    let versions = [];
    let loading = true;
    let saving = false;
    const typeLabels = { heading: '标题', paragraph: '段落', bullets: '要点列表', tip: '提示', code: '代码示例', quiz: '随堂小测', image: '图片', link: '资料链接' };
    const courseOptions = courseList.map((c) => `<option value="${esc(c.id)}"${c.id === courseId ? ' selected' : ''}>${esc(c.title)}</option>`).join('');
    const lessonOptions = (course.lessons || []).map((l, i) => `<option value="${i}"${i === lessonIdx ? ' selected' : ''}>第 ${i + 1} 课 · ${esc(l.title)}</option>`).join('');
    appEl.innerHTML = `${topbar()}
      <main class="page cbe-page obs-page">
        <div class="learn-crumb"><a class="obs-back" href="#/teacher">← 回到教学工作台</a><span>课程块编辑器</span></div>
        <header class="cbe-head obs-glass">
          <div>
            <div class="obs-eyebrow">课程块编辑器 · 教师端</div>
            <h1>给内置课时加可发布的补充块</h1>
            <p class="sub">参考块式课程结构：把补充讲解、要点、提示、可运行代码块和随堂小测单独组织，按课程 + 课时发布；学员在课时页正文后直接看到，版本历史可随时恢复。</p>
          </div>
          <div class="cbe-selectors">
            <label><span>课程</span><select class="input" id="cbe-course">${courseOptions}</select></label>
            <label><span>课时</span><select class="input" id="cbe-lesson">${lessonOptions}</select></label>
          </div>
        </header>
        <div class="cbe-layout">
          <section class="cbe-main obs-glass">
            <div class="cbe-main-head"><div><b data-cbe-title>${esc(course.title)} · 第 ${lessonIdx + 1} 课</b><span data-cbe-sub>${esc((course.lessons[lessonIdx] || {}).title || '')}</span></div><a class="link-btn" data-cbe-preview href="#/learn/${esc(courseId)}/${lessonIdx}" target="_blank" rel="noopener">预览学员页面 ↗</a></div>
            <div class="cbe-blocks" id="cbe-blocks"></div>
            <div class="cbe-addbar"><span>添加块：</span>${Object.keys(typeLabels).map((t) => `<button type="button" class="dv-btn" data-cbe-add="${t}">＋ ${typeLabels[t]}</button>`).join('')}</div>
            <div class="cbe-savebar">
              <input class="input" id="cbe-note" maxlength="200" placeholder="版本说明（可选），例如：补充反向传播手算例子" />
              <button type="button" class="dv-btn primary" id="cbe-save">发布新版本</button>
              <span class="cbe-save-status" id="cbe-save-status" role="status"></span>
            </div>
          </section>
          <aside class="cbe-side obs-glass">
            <div class="cbe-side-head"><div><div class="obs-eyebrow">版本历史</div><h2>发布记录</h2></div><span class="tag grey" id="cbe-version-count">0 版</span></div>
            <div id="cbe-versions" class="cbe-versions"></div>
          </aside>
        </div>
      </main>`;
    bindTopbar();
    const courseSel = $('#cbe-course');
    const lessonSel = $('#cbe-lesson');
    if (courseSel) courseSel.addEventListener('change', () => {
      const c = courseList.find((x) => x.id === courseSel.value);
      const li = c && c.lessons && c.lessons.length ? 0 : 0;
      location.hash = `#/teacher/course-editor?course=${encodeURIComponent(courseSel.value)}&lesson=${li}`;
    });
    if (lessonSel) lessonSel.addEventListener('change', () => {
      location.hash = `#/teacher/course-editor?course=${encodeURIComponent(courseId)}&lesson=${Number(lessonSel.value) || 0}`;
    });

    function blockFieldHtml(b, i) {
      if (b.type === 'image') return `<div class="cbe-code-fields"><label class="cbe-field"><span>图片地址（https:// 或站内 / 开头路径）</span><input class="input" data-cbe-field="url" data-cbe-idx="${i}" value="${esc(b.url || '')}" maxlength="600" placeholder="/assets/example.webp 或 https://..." /></label><label class="cbe-field"><span>替代文字（图片加载失败或读屏时显示）</span><input class="input" data-cbe-field="alt" data-cbe-idx="${i}" value="${esc(b.alt || '')}" maxlength="120" /></label><label class="cbe-field"><span>图片说明（可选）</span><input class="input" data-cbe-field="caption" data-cbe-idx="${i}" value="${esc(b.caption || '')}" maxlength="200" /></label></div>`;
      if (b.type === 'link') return `<div class="cbe-code-fields"><label class="cbe-field"><span>链接地址（https:// 或站内路径）</span><input class="input" data-cbe-field="url" data-cbe-idx="${i}" value="${esc(b.url || '')}" maxlength="600" /></label><label class="cbe-field"><span>链接标题</span><input class="input" data-cbe-field="label" data-cbe-idx="${i}" value="${esc(b.label || '')}" maxlength="120" /></label><label class="cbe-field"><span>说明（可选）</span><input class="input" data-cbe-field="desc" data-cbe-idx="${i}" value="${esc(b.desc || '')}" maxlength="300" /></label></div>`;
      if (b.type === 'heading') return `<label class="cbe-field"><span>标题文字</span><input class="input" data-cbe-field="text" data-cbe-idx="${i}" value="${esc(b.text || '')}" maxlength="120" placeholder="小节标题" /></label>`;
      if (b.type === 'paragraph') return `<label class="cbe-field"><span>段落正文（支持 KaTeX 公式与行内代码）</span><textarea class="input" data-cbe-field="text" data-cbe-idx="${i}" rows="4" maxlength="1200" placeholder="写一段补充讲解…">${esc(b.text || '')}</textarea></label>`;
      if (b.type === 'tip') return `<label class="cbe-field"><span>提示文字</span><textarea class="input" data-cbe-field="text" data-cbe-idx="${i}" rows="2" maxlength="500" placeholder="给学员的学习提示">${esc(b.text || '')}</textarea></label>`;
      if (b.type === 'bullets') return `<label class="cbe-field"><span>要点列表（每行一条，最多 10 条）</span><textarea class="input" data-cbe-field="items" data-cbe-idx="${i}" rows="4" maxlength="2200" placeholder="每行写一条要点">${esc((b.items || []).join('\n'))}</textarea></label>`;
      if (b.type === 'quiz') {
        const qopts = Array.isArray(b.options) && b.options.length ? b.options : ['选项 A', '选项 B'];
        const qans = Math.min(qopts.length - 1, Math.max(0, Number(b.answer) || 0));
        return `<div class="cbe-quiz-fields"><label class="cbe-field"><span>题干（最多 400 字）</span><input class="input" data-cbe-field="question" data-cbe-idx="${i}" value="${esc(b.question || '')}" maxlength="400" placeholder="写一道随堂小测题" /></label><label class="cbe-field"><span>选项（每行一个，2–6 个）</span><textarea class="input" data-cbe-field="options" data-cbe-idx="${i}" rows="4" maxlength="1000" placeholder="选项 A&#10;选项 B&#10;选项 C">${esc(qopts.join('\n'))}</textarea></label><div class="cbe-quiz-row"><label class="cbe-field"><span>正确答案</span><select class="input" data-cbe-field="answer" data-cbe-idx="${i}">${qopts.map((o, oi) => `<option value="${oi}"${oi === qans ? ' selected' : ''}>${String.fromCharCode(65 + oi)} · ${esc(o).slice(0, 24)}</option>`).join('')}</select></label><label class="cbe-field"><span>答案解析（可选，作答后显示）</span><textarea class="input" data-cbe-field="explain" data-cbe-idx="${i}" rows="2" maxlength="500" placeholder="解释为什么选它">${esc(b.explain || '')}</textarea></label></div></div>`;
      }
      return `<div class="cbe-code-fields"><div class="cbe-code-row"><label class="cbe-field"><span>代码块标题</span><input class="input" data-cbe-field="label" data-cbe-idx="${i}" value="${esc(b.label || '示例代码')}" maxlength="80" /></label><label class="cbe-field cbe-lang-field"><span>语言</span><select class="input" data-cbe-field="lang" data-cbe-idx="${i}">${['python', 'javascript', 'c', 'cpp', 'bash'].map((l) => `<option value="${l}"${(b.lang || 'python') === l ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div><label class="cbe-field"><span>代码（学员课时页可复制 / 运行）</span><textarea class="input cbe-code-input" data-cbe-field="code" data-cbe-idx="${i}" rows="6" maxlength="5000" spellcheck="false">${esc(b.code || '')}</textarea></label></div>`;
    }
    function paintVersions() {
      const el = $('#cbe-versions');
      const cnt = $('#cbe-version-count');
      if (cnt) cnt.textContent = `${versions.length} 版`;
      if (!el) return;
      if (!versions.length) { el.innerHTML = '<div class="cbe-empty">还没有发布记录。编辑左侧块后点「发布新版本」，这里会出现可恢复的版本。</div>'; return; }
      el.innerHTML = versions.map((v, i) => `<div class="cbe-version${i === 0 ? ' latest' : ''}">
        <div class="cbe-version-top"><b>v${v.versionNo}</b>${i === 0 ? '<span class="tag teal">当前</span>' : ''}<span>${esc(fmtDateTime(v.createdAt))}</span></div>
        <p>${esc(v.note || '无版本说明')}</p>
        <div class="cbe-version-foot"><span>${esc(v.createdByName || '教师')}</span>${i === 0 ? '' : `<button type="button" class="link-btn" data-cbe-restore="${v.id}">恢复此版本</button>`}</div>
      </div>`).join('');
    }
    function paintBlocks() {
      const box = $('#cbe-blocks');
      if (!box) return;
      if (loading) { box.innerHTML = '<div class="cbe-empty">正在读取课程块…</div>'; return; }
      if (!blocks.length) { box.innerHTML = '<div class="cbe-empty">这一课还没有教师补充块。点下方「＋ 标题 / 段落 / 要点列表 / 提示 / 代码示例 / 随堂小测」添加第一块，发布后学员即可看到。</div>'; paintVersions(); return; }
      box.innerHTML = blocks.map((b, i) => `<article class="cbe-block" data-cbe-block="${i}" data-cbe-type="${esc(b.type)}">
        <div class="cbe-block-head">
          <span class="cbe-block-no">块 ${i + 1}</span>
          <select class="input cbe-type-select" data-cbe-type-select="${i}" aria-label="块 ${i + 1} 类型">${Object.keys(typeLabels).map((t) => `<option value="${t}"${b.type === t ? ' selected' : ''}>${typeLabels[t]}</option>`).join('')}</select>
          <div class="cbe-block-actions"><button type="button" class="dv-btn" data-cbe-up="${i}" ${i === 0 ? 'disabled' : ''} title="上移">↑</button><button type="button" class="dv-btn" data-cbe-down="${i}" ${i === blocks.length - 1 ? 'disabled' : ''} title="下移">↓</button><button type="button" class="dv-btn" data-cbe-del="${i}">删除</button></div>
        </div>
        <div class="cbe-block-body">${blockFieldHtml(b, i)}</div>
      </article>`).join('');
      paintVersions();
    }
    function readDomBlocks() {
      const out = [];
      $$('[data-cbe-block]', appEl).forEach((el) => {
        const type = (el.querySelector('[data-cbe-type-select]')?.value) || el.dataset.cbeType || 'paragraph';
        const b = { type };
        const textEl = el.querySelector('[data-cbe-field="text"]');
        if (textEl) b.text = textEl.value;
        const itemsEl = el.querySelector('[data-cbe-field="items"]');
        if (itemsEl) b.items = itemsEl.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
        const codeEl = el.querySelector('[data-cbe-field="code"]');
        if (codeEl) b.code = codeEl.value;
        const labelEl = el.querySelector('[data-cbe-field="label"]');
        if (labelEl) b.label = labelEl.value;
        const langEl = el.querySelector('[data-cbe-field="lang"]');
        if (langEl) b.lang = langEl.value;
        const questionEl = el.querySelector('[data-cbe-field="question"]');
        if (questionEl) b.question = questionEl.value;
        const optionsEl = el.querySelector('[data-cbe-field="options"]');
        if (optionsEl) b.options = optionsEl.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
        const answerEl = el.querySelector('[data-cbe-field="answer"]');
        if (answerEl) b.answer = Number(answerEl.value) || 0;
        const explainEl = el.querySelector('[data-cbe-field="explain"]');
        if (explainEl) b.explain = explainEl.value;
        const urlEl = el.querySelector('[data-cbe-field="url"]');
        if (urlEl) b.url = urlEl.value;
        const altEl = el.querySelector('[data-cbe-field="alt"]');
        if (altEl) b.alt = altEl.value;
        const captionEl = el.querySelector('[data-cbe-field="caption"]');
        if (captionEl) b.caption = captionEl.value;
        const descEl = el.querySelector('[data-cbe-field="desc"]');
        if (descEl) b.desc = descEl.value;
        out.push(b);
      });
      if (!out.length && blocks.length) return blocks;
      return out;
    }
    function setStatus(msg, kind = '') {
      const el = $('#cbe-save-status');
      if (!el) return;
      el.textContent = msg || '';
      el.className = `cbe-save-status${kind ? ` is-${kind}` : ''}`;
    }
    const cbeRoot = $('.cbe-page', appEl);
    cbeRoot.addEventListener('click', async (ev) => {
      const add = ev.target.closest('[data-cbe-add]');
      if (add) {
        blocks = readDomBlocks();
        if (blocks.length >= 30) { toast('课程块最多 30 个', 'error'); return; }
        blocks.push(blankCourseBlock(add.dataset.cbeAdd));
        paintBlocks();
        setStatus(`已添加「${typeLabels[add.dataset.cbeAdd] || add.dataset.cbeAdd}」块，记得点「发布新版本」。`, '');
        const cards = $$('[data-cbe-block]', appEl);
        if (cards.length) cards[cards.length - 1].scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      const up = ev.target.closest('[data-cbe-up]');
      if (up) {
        blocks = readDomBlocks();
        const i = Number(up.dataset.cbeUp);
        if (i > 0) { [blocks[i - 1], blocks[i]] = [blocks[i], blocks[i - 1]]; paintBlocks(); }
        return;
      }
      const down = ev.target.closest('[data-cbe-down]');
      if (down) {
        blocks = readDomBlocks();
        const i = Number(down.dataset.cbeDown);
        if (i < blocks.length - 1) { [blocks[i + 1], blocks[i]] = [blocks[i], blocks[i + 1]]; paintBlocks(); }
        return;
      }
      const del = ev.target.closest('[data-cbe-del]');
      if (del) {
        blocks = readDomBlocks();
        const i = Number(del.dataset.cbeDel);
        blocks.splice(i, 1); paintBlocks(); setStatus('已删除一个块，发布后生效。', '');
        return;
      }
      const restore = ev.target.closest('[data-cbe-restore]');
      if (restore) {
        if (saving) return;
        saving = true;
        try {
          const r = await api(`/api/teacher/course-blocks/${encodeURIComponent(courseId)}/${lessonIdx}/versions/${Number(restore.dataset.cbeRestore)}/restore`, { method: 'POST', body: {} });
          blocks = Array.isArray(r.blocks) ? r.blocks : [];
          versions = Array.isArray(r.versions) ? r.versions : [];
          paintBlocks(); toast(r.message || '已恢复版本', 'ok');
        } catch (e) { toast(e.message || '恢复失败', 'error'); }
        finally { saving = false; }
        return;
      }
      const save = ev.target.closest('#cbe-save');
      if (save) {
        if (saving) return;
        const payloadBlocks = readDomBlocks();
        const noteEl = $('#cbe-note');
        saving = true; save.disabled = true; save.textContent = '发布中…';
        setStatus('正在发布新版本…', '');
        try {
          const r = await api(`/api/teacher/course-blocks/${encodeURIComponent(courseId)}/${lessonIdx}`, { method: 'PUT', body: { blocks: payloadBlocks, note: noteEl ? noteEl.value : '' } });
          blocks = Array.isArray(r.blocks) ? r.blocks : payloadBlocks;
          versions = Array.isArray(r.versions) ? r.versions : [];
          if (noteEl) noteEl.value = '';
          paintBlocks(); setStatus(r.message || '已发布', 'ok'); toast(r.message || '课程块已发布', 'ok');
        } catch (e) {
          setStatus(e.message || '发布失败', 'error'); toast(e.message || '发布失败', 'error');
        } finally { saving = false; save.disabled = false; save.textContent = '发布新版本'; }
      }
    });
    cbeRoot.addEventListener('input', (ev) => {
      const field = ev.target.closest('[data-cbe-field]');
      if (!field) return;
      const idx = Number(field.dataset.cbeIdx);
      if (!blocks[idx]) return;
      const key = field.dataset.cbeField;
      if (key === 'items') blocks[idx].items = field.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      else blocks[idx][key] = field.value;
    });
    cbeRoot.addEventListener('change', (ev) => {
      const sel = ev.target.closest('[data-cbe-type-select]');
      if (sel) {
        blocks = readDomBlocks();
        const i = Number(sel.dataset.cbeTypeSelect);
        blocks[i] = blankCourseBlock(sel.value);
        paintBlocks();
      }
    });

    try {
      const r = await api(`/api/teacher/course-blocks/${encodeURIComponent(courseId)}/${lessonIdx}`);
      blocks = Array.isArray(r.blocks) ? r.blocks : [];
      versions = Array.isArray(r.versions) ? r.versions : [];
      loading = false;
      paintBlocks();
    } catch (e) {
      loading = false;
      blocks = [];
      paintBlocks();
      toast(e.message || '读取课程块失败', 'error');
    }
  }

  async function renderTeacherHome() {
    clearTimer();
    try {
      const d = await api('/api/teacher/overview');
      const s = d.stats || {};
      const classes = d.classes || [];
      const primary = classes[0] || null;
      const hasClasses = classes.length > 0;
      const termText = primary ? thFullTerm(primary) : '当前学期';
      const subline = hasClasses
        ? (Number(s.studentCount) > 0 ? '这间课堂正在进行，先看看它，再开始今天的教学。' : '这间课堂还在准备，先看看它，再开始今天的教学。')
        : '还没有课堂，先新建一间班级，再把班级码发给学员。';
      const name = state.me.name || '老师';
      appEl.innerHTML = `
      <div class="th-app">
        <aside class="th-side" aria-label="教学导航">
          <button type="button" class="th-side-brand" id="th-brand" aria-label="返回教学首页">
            <span class="th-seal">学</span>
            <span><b>学习不通</b><small>教学工作台</small></span>
          </button>
          <div class="th-side-user">
            <span class="th-avatar">${esc(initial(name))}</span>
            <div><b>${esc(name)}</b><span>教师账号${primary ? ` · ${esc(primary.term || '当前学期')}` : ''}</span></div>
          </div>
          <div class="th-side-label">教学</div>
          <nav class="th-side-nav">
            <a class="active" href="#/teacher" aria-current="page">${thIcon('home')}<span>教学首页</span></a>
            <a href="#/teacher" data-th-scroll="th-classes">${thIcon('book')}<span>我的课程</span><em>${classes.length}</em></a>
            <a href="#/teacher" data-th-scroll="th-tools">${thIcon('grid')}<span>课堂工具</span></a>
            <a href="#/assistant">${thIcon('spark')}<span>AI 助教</span><i class="th-new-dot" aria-hidden="true"></i></a>
          </nav>
          <div class="th-side-divider"></div>
          <div class="th-side-label">更多入口</div>
          <nav class="th-side-nav th-side-extra">
            <a href="${esc(state.links.pc)}" target="_blank" rel="noopener">${thIcon('clock')}<span>学习端</span><span class="th-arr">↗</span></a>
            <a href="${esc(state.links.admin)}" target="_blank" rel="noopener">${thIcon('info')}<span>管理后台</span><span class="th-arr">↗</span></a>
            <a href="${esc(state.links.exam)}" target="_blank" rel="noopener">${thIcon('exam')}<span>考试引擎</span><span class="th-arr">↗</span></a>
            <a href="#/analysis">${thIcon('chart')}<span>学习分析</span><span class="th-arr">→</span></a>
            <a href="#/learn">${thIcon('book')}<span>内置课程</span><span class="th-arr">→</span></a>
            <a href="#/teacher/course-editor">${thIcon('edit')}<span>课程块编辑</span><span class="th-arr">→</span></a>
            <a href="#/resources">${thIcon('book')}<span>开放资源</span><span class="th-arr">↗</span></a>
            <button type="button" class="th-side-logout" id="th-logout-btn">${thIcon('close')}<span>退出登录</span></button>
          </nav>
          <div class="th-side-bottom"><b>学习不通 · StudyFlow</b><br>把课教明白，比什么都重要。</div>
        </aside>

        <div class="th-main">
          <header class="th-topline">
            <div class="th-crumbs"><span>教学工作台</span><span>/</span><b>教学首页</b></div>
            <div class="th-top-right">
              <label class="th-search" for="th-search">
                ${thIcon('search')}
                <input id="th-search" type="search" autocomplete="off" placeholder="搜索班级、课程、学员" aria-label="搜索班级、课程、学员" />
              </label>
              <a class="th-toplink" href="#/resources">资源中心</a>
              <span class="th-topterm">${esc(termText)}</span>
              <button type="button" class="th-help" id="th-help-btn" aria-label="使用帮助" title="使用帮助">?</button>
            </div>
          </header>

          <header class="th-mobile-header">
            <button type="button" class="th-mh-brand" id="th-m-brand">
              <span class="th-seal">学</span>
              <span><b>学习不通</b><small>教学工作台</small></span>
            </button>
            <div class="th-mh-right">
              <button type="button" class="th-mh-icon" id="th-m-search-btn" aria-label="搜索">${thIcon('search')}</button>
              <button type="button" class="th-mh-avatar" id="th-m-avatar-btn" aria-label="我的账号">${esc(initial(name))}</button>
            </div>
          </header>
          <div class="th-msearch-wrap hidden" id="th-msearch-wrap">
            <label class="th-search th-msearch" for="th-mobile-search">
              ${thIcon('search')}
              <input id="th-mobile-search" type="search" autocomplete="off" placeholder="搜索班级、课程、学员" aria-label="搜索班级、课程、学员" />
            </label>
          </div>

          <main class="th-page">
            <section class="th-greet">
              <div>
                <div class="th-eyebrow">${esc(todayText())}</div>
                <h1>${greeting()}，${esc(name)}</h1>
                <p>${esc(subline)}</p>
              </div>
              <div class="th-greet-actions">
                <button type="button" class="th-btn th-btn-primary" data-open-new-class>＋ 新建班级</button>
                <a class="th-btn th-btn-ghost" href="${esc(state.links.admin)}" target="_blank" rel="noopener">管理后台 ↗</a>
              </div>
            </section>

            <section class="th-newclass hidden" id="new-class-panel" aria-label="新建教学班">
              <div class="th-newclass-head">
                <div><b>新建教学班</b><span>创建后可在班级里添加学员、课程与任务点</span></div>
                <button type="button" class="th-icon-btn" id="cancel-new-class" aria-label="关闭新建班级">${thIcon('close')}</button>
              </div>
              <form id="new-class-form" class="th-newclass-form">
                <label class="th-field th-field-name"><span>班级名称</span><input class="th-input" id="class-name" placeholder="例如：2026 秋季 Python 1 班" required /></label>
                <label class="th-field"><span>学期</span><select class="th-input" id="class-term"><option value="2026 秋季学期">2026 秋季学期</option><option value="2026 春季学期">2026 春季学期</option><option value="2027 春季学期">2027 春季学期</option></select></label>
                <button class="th-btn th-btn-primary th-newclass-submit" type="submit">创建班级</button>
              </form>
            </section>

            <section class="th-section" id="th-classes">
              <div class="th-sec-head">
                <h2>我的班级</h2>
                <div class="th-tabs" aria-label="班级分类"><span class="active">我教的课 · ${classes.length}</span><span>我学的课 · 0</span></div>
              </div>
              <div class="th-course-grid" id="th-course-grid">
                ${classes.map(thCourseCard).join('')}
                <button type="button" class="th-add-card" data-open-new-class>
                  <span class="th-plus">＋</span><b>新建班级</b><small>建课后，把班级码发给学员</small>
                </button>
                ${thPrepCard(classes)}
              </div>
              <div class="th-no-results hidden" id="th-no-results">
                <span>没有找到匹配的班级，换个关键词试试。</span>
                <button type="button" id="th-clear-search">清除搜索</button>
              </div>
            </section>

            <section class="th-tools-wrap" id="th-tools">
              <div class="th-tools-head"><h2>课堂工具</h2><span>${hasClasses ? `作用于 ${esc(primary.name)}` : '先建一间班级，再开始使用'}</span></div>
              <div class="th-tools">${thToolsHtml(classes)}</div>
            </section>

            <div class="th-bottom-grid">
              <section class="th-panel th-activity">
                <div class="th-box-head"><h2>课堂纪事</h2><span>只记教学里值得留下的事</span></div>
                ${thHomeFeedHtml(d.events)}
              </section>
              <section class="th-panel th-ai-panel">
                <div class="th-ai-title"><span class="th-ai-seal">助</span><h2>AI 助教</h2><span class="th-ai-badge">StudyFlow 驱动</span></div>
                <p class="th-ai-desc">看一眼班级学情、拟一份小测，或者把开课通知写得体面些。</p>
                <form class="th-ask-box" id="th-ai-form">
                  <input class="th-ask-input" id="th-ai-question" maxlength="500" placeholder="问问这间课堂的学情…" aria-label="向 AI 助教提问" />
                  <button type="submit" class="th-ask-btn">问 AI →</button>
                </form>
                <div class="th-ai-chips">
                  <button type="button" data-ai-prompt="看一眼班级学情">看一眼班级学情</button>
                  <button type="button" data-ai-prompt="拟一份随堂小测">拟一份随堂小测</button>
                  <button type="button" data-ai-prompt="写一条开课通知">写开课通知</button>
                </div>
              </section>
            </div>

            <footer class="th-footer"><span>学习不通 · 把课教明白，比什么都重要</span><span>StudyFlow 教学工作台</span></footer>
          </main>
        </div>

        <nav class="th-mobile-nav" aria-label="底部导航">
          <a href="#/teacher" class="active" aria-current="page">${thIcon('home')}<span>首页</span></a>
          <button type="button" data-th-scroll="th-classes">${thIcon('book')}<span>课程</span></button>
          <a href="#/assistant">${thIcon('spark')}<span>AI 助教</span></a>
          <button type="button" id="th-m-account-btn">${thIcon('user')}<span>我的</span></button>
        </nav>
      </div>`;
      bindTeacherHome(d);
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

  // ------------------------------------------------------------------ 新建随堂测验弹窗（v0.0.10：多题型 / 题库抽题 / 选项乱序 / 多次取最高）
  function openQuizBuilder(classId, courses, bank, onDone) {
    if (!courses.length) { toast('请先为班级绑定课程', 'error'); return; }
    bank = Array.isArray(bank) ? bank : [];
    const drawableTypes = new Set(['single', 'multiple', 'judge', 'fill', 'calc']);
    const drawableBank = bank.filter((qq) => drawableTypes.has(qq.type));
    const codeBankCount = bank.filter((qq) => qq.type === 'code').length;
    const bankCounts = drawableBank.reduce((acc, qq) => { acc[qq.type] = (acc[qq.type] || 0) + 1; return acc; }, {});
    const bankSummary = `单选 ${bankCounts.single || 0} · 多选 ${bankCounts.multiple || 0} · 判断 ${bankCounts.judge || 0} · 填空 ${bankCounts.fill || 0} · 计算 ${bankCounts.calc || 0}`;
    const maxDraw = Math.min(20, drawableBank.length);
    let qSeq = 0;
    let builderMode = 'manual';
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
            <select class="input small" id="quiz-course" style="flex:1;min-width:160px">
              ${courses.map((c) => `<option value="${c.id}">${esc(c.title)}</option>`).join('')}
            </select>
            <label class="small muted" for="quiz-pass">及格线</label>
            <input class="input small" id="quiz-pass" type="number" min="0" max="100" value="60" style="width:72px" />
            <span class="small muted">分</span>
          </div>
          <div class="inline-form mb12 quiz-settings-row">
            <label class="small muted" for="quiz-max-attempts">作答次数</label>
            <select class="input small" id="quiz-max-attempts" style="width:168px">
              <option value="1">仅 1 次</option>
              <option value="2">最多 2 次（取最高）</option>
              <option value="3">最多 3 次（取最高）</option>
              <option value="5">最多 5 次（取最高）</option>
              <option value="0">不限次数（取最高）</option>
            </select>
            <label class="check-inline"><input type="checkbox" id="quiz-shuffle-options" /> <span>选项乱序</span></label>
            <label class="check-inline"><input type="checkbox" id="quiz-shuffle-questions" /> <span>题序乱序（按学员/按次）</span></label>
            <span class="small muted" style="margin-left:auto">发布后自动生成任务点「测验及格：标题」</span>
          </div>
          <div class="seg-tabs" role="tablist" aria-label="出题方式">
            <button type="button" class="seg-btn active" data-quiz-mode="manual">手动出题</button>
            <button type="button" class="seg-btn" data-quiz-mode="bank">题库随机抽题 <span class="count">${drawableBank.length}</span></button>
          </div>
          <div id="quiz-manual-pane">
            <div id="quiz-questions"></div>
            <button class="btn small" type="button" id="add-q-btn" style="margin-top:10px">＋ 再添一题</button>
          </div>
          <div id="quiz-bank-pane" hidden>
            <div class="bank-draw-box">
              <div class="bank-draw-title">可用于随堂测验 <b>${drawableBank.length}</b> 题 <span class="small muted">（${bankSummary}）</span></div>
              ${drawableBank.length ? `
                <div class="inline-form" style="margin-top:8px">
                  <label class="small muted" for="quiz-draw-count">随机抽取</label>
                  <input class="input small" id="quiz-draw-count" type="number" min="1" max="${maxDraw}" value="${Math.min(4, maxDraw)}" style="width:76px" />
                  <span class="small muted">道题（1–${maxDraw}）</span>
                </div>
                <div class="small muted" style="margin-top:6px">发布时从题库随机抽题生成试卷快照；同一道题不会重复抽到，之后增删题库不影响本场测验。${codeBankCount ? `题库另有 ${codeBankCount} 道编程题，仅用于正式考试。` : ''}</div>
              ` : `<div class="bank-empty">题库里还没有可用于随堂测验的题目${codeBankCount ? `（有 ${codeBankCount} 道编程题，仅用于正式考试）` : ''}。先切回「手动出题」，发布后可到「班级题库」添加题目。</div>`}
            </div>
          </div>
        </div>
        <div class="modal-foot"><button class="btn" data-close>取消</button><button class="btn primary" id="quiz-create-confirm">发布测验</button></div>
      </div>`;
    document.body.appendChild(mask);
    state.modal = mask;
    mask.querySelector('.modal').addEventListener('click', (ev) => ev.stopPropagation());
    mask.addEventListener('click', (ev) => { if (ev.target === mask) closeModal(); });
    $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));

    const renderQBody = (block, type, initial) => {
      const no = block.dataset.q;
      const body = block.querySelector('[data-q-body]');
      if (type === 'fill') {
        const ans = initial && Array.isArray(initial.acceptedAnswers) && initial.acceptedAnswers.length
          ? initial.acceptedAnswers.join(' | ')
          : (initial && typeof initial.answer === 'string' ? initial.answer : '');
        body.innerHTML = `<input class="input small" data-fill-answers style="width:100%" maxlength="500" value="${esc(ans)}" placeholder="可接受答案，用 | 分隔多个等价写法，例如：H2O | 水" />
          <div class="small muted" style="margin-top:6px">学员填写忽略大小写与多余空格，命中任意一个可接受答案即得分；最多 5 个。</div>`;
        return;
      }
      if (type === 'calc') {
        const ans = initial && initial.answer != null && typeof initial.answer !== 'object' ? initial.answer : '';
        const tol = initial && initial.tolerance != null && initial.tolerance !== '' ? initial.tolerance : 0.01;
        body.innerHTML = `<div class="inline-form">
            <label class="small muted">正确答案</label>
            <input class="input small" data-calc-answer type="number" step="any" style="width:150px" value="${esc(ans)}" placeholder="例如：3.14" />
            <label class="small muted">允许误差 ±</label>
            <input class="input small" data-calc-tolerance type="number" min="0" step="any" style="width:110px" value="${esc(tol)}" />
          </div>
          <div class="small muted" style="margin-top:6px">学员填写数值，与正确答案的差不超过允许误差即得分；默认误差 0.01。</div>`;
        return;
      }
      if (type === 'judge') {
        const ans = initial && initial.answer != null ? Number(initial.answer) : 0;
        body.innerHTML = `<div class="q-opts-edit">
          ${['正确', '错误'].map((txt, i) => `<div class="q-opt-edit">
            <span class="letter">${i === 0 ? '✓' : '✗'}</span>
            <span class="grow small">${txt}</span>
            <label class="correct-pick"><input type="radio" name="qans-${no}" value="${i}" ${ans === i ? 'checked' : ''} /> 正确答案</label>
          </div>`).join('')}
        </div>`;
        return;
      }
      const multi = type === 'multiple';
      const initOpts = initial && Array.isArray(initial.options) ? initial.options : [];
      const initArr = initial && Array.isArray(initial.answer) ? initial.answer.map(Number) : [];
      const initSingle = initial && !Array.isArray(initial.answer) && initial.answer != null ? Number(initial.answer) : (initial ? -1 : 0);
      body.innerHTML = `<div class="q-opts-edit">
          ${LETTERS.map((L, i) => {
            const val = initOpts[i] != null ? initOpts[i] : '';
            const checked = multi ? initArr.includes(i) : initSingle === i;
            return `<div class="q-opt-edit">
              <span class="letter">${L}</span>
              <input class="input small" data-opt="${i}" value="${esc(val)}" placeholder="选项 ${L}${i === 3 ? '（可留空）' : ''}" maxlength="160" />
              <label class="correct-pick">${multi
                ? `<input type="checkbox" data-opt-correct ${checked ? 'checked' : ''} /> 正确项`
                : `<input type="radio" name="qans-${no}" value="${i}" ${checked ? 'checked' : ''} /> 正确答案`}</label>
            </div>`;
          }).join('')}
        </div>
        <div class="small muted" style="margin-top:6px">${multi
          ? '多选题：至少填写 3 个非空选项，勾选 2 个及以上正确项，并至少留 1 个干扰项（可把 D 留空）。'
          : '单选题：填写至少 2 个非空选项，并选中 1 个正确答案；不需要的选项留空即可。'}</div>`;
    };

    const qBox = $('#quiz-questions', mask);
    const addQuestion = () => {
      qSeq += 1;
      const no = qSeq;
      const block = document.createElement('div');
      block.className = 'q-edit quiz-q-edit';
      block.dataset.q = String(no);
      block.innerHTML = `
        <div class="q-edit-head">
          <div class="flex items-center gap8">
            <b>第 ${$$('.q-edit', mask).length + 1} 题</b>
            <select class="input small" data-q-type style="width:98px;padding:5px 8px">
              <option value="single">单选题</option>
              <option value="multiple">多选题</option>
              <option value="judge">判断题</option>
              <option value="fill">填空题</option>
              <option value="calc">计算题</option>
            </select>
          </div>
          <button class="link-btn small" type="button" data-del-q style="color:var(--red)">删除</button>
        </div>
        <input class="input small" data-stem placeholder="题干，例如：Python 中定义函数使用的关键字是？" maxlength="300" style="width:100%" />
        <input class="input small" data-kp placeholder="知识点（选填），例如：函数" maxlength="40" style="width:100%;margin-top:8px" />
        <div data-q-body></div>
        <input class="input small" data-analysis placeholder="答案解析（选填），停止作答后随答卷展示" maxlength="500" style="width:100%;margin-top:8px" />
      `;
      const typeSel = block.querySelector('[data-q-type]');
      renderQBody(block, typeSel.value, null);
      typeSel.addEventListener('change', () => {
        const prevOpts = $$('[data-opt]', block).map((el) => el.value);
        const prevStem = block.querySelector('[data-stem]').value;
        const seed = (typeSel.value === 'fill' || typeSel.value === 'calc') ? null : { options: prevOpts, answer: typeSel.value === 'multiple' ? [] : 0 };
        renderQBody(block, typeSel.value, seed);
        block.querySelector('[data-stem]').value = prevStem;
      });
      block.querySelector('[data-del-q]').addEventListener('click', () => {
        block.remove();
        $$('.q-edit', mask).forEach((el, i) => { const b = el.querySelector('.q-edit-head b'); if (b) b.textContent = `第 ${i + 1} 题`; });
      });
      qBox.appendChild(block);
    };
    addQuestion();
    $('#add-q-btn', mask).addEventListener('click', () => {
      if ($$('.q-edit', mask).length >= 20) { toast('一次最多 20 道题', 'error'); return; }
      addQuestion();
    });

    $$('[data-quiz-mode]', mask).forEach((btn) => btn.addEventListener('click', () => {
      builderMode = btn.dataset.quizMode;
      $$('[data-quiz-mode]', mask).forEach((b) => b.classList.toggle('active', b === btn));
      $('#quiz-manual-pane', mask).hidden = builderMode !== 'manual';
      $('#quiz-bank-pane', mask).hidden = builderMode !== 'bank';
    }));

    $('#quiz-create-confirm', mask).addEventListener('click', async () => {
      const title = $('#quiz-title', mask).value.trim();
      if (!title) { toast('请输入测验标题', 'error'); return; }
      const body = {
        title,
        courseId: Number($('#quiz-course', mask).value),
        passScore: Number($('#quiz-pass', mask).value),
        maxAttempts: Number($('#quiz-max-attempts', mask).value),
        shuffleOptions: $('#quiz-shuffle-options', mask).checked,
        shuffleQuestions: $('#quiz-shuffle-questions', mask).checked,
      };
      let drawn = 0;
      if (builderMode === 'bank') {
        if (!drawableBank.length) { toast('班级题库里还没有可用于随堂测验的题目，请先添加题目或改用手动出题', 'error'); return; }
        const drawCount = Number($('#quiz-draw-count', mask).value);
        if (!Number.isInteger(drawCount) || drawCount < 1) { toast('请输入要抽取的题目数量', 'error'); return; }
        body.drawCount = drawCount;
        body.questions = [];
        drawn = drawCount;
      } else {
        const blocks = $$('.q-edit', mask);
        if (!blocks.length) { toast('至少添加 1 道题', 'error'); return; }
        body.questions = blocks.map((block) => {
          const type = block.querySelector('[data-q-type]').value;
          const stem = block.querySelector('[data-stem]').value.trim();
          const analysis = (block.querySelector('[data-analysis]')?.value || '').trim();
          const knowledgePoint = (block.querySelector('[data-kp]')?.value || '').trim();
          if (type === 'fill') {
            const raw = String(block.querySelector('[data-fill-answers]')?.value || '').trim();
            return { type, stem, acceptedAnswers: raw.split(/[|｜]/).map((x) => x.trim()).filter(Boolean), analysis, knowledgePoint };
          }
          if (type === 'calc') {
            return {
              type, stem, answer: String(block.querySelector('[data-calc-answer]')?.value || '').trim(),
              tolerance: String(block.querySelector('[data-calc-tolerance]')?.value || '').trim(), analysis, knowledgePoint,
            };
          }
          if (type === 'judge') {
            const checked = block.querySelector(`input[name="qans-${block.dataset.q}"]:checked`);
            return { type, stem, answer: checked ? Number(checked.value) : -1, analysis, knowledgePoint };
          }
          const options = $$('[data-opt]', block).map((el) => el.value.trim());
          if (type === 'multiple') {
            const answer = $$('[data-opt-correct]', block).map((cb, i) => (cb.checked ? i : -1)).filter((i) => i >= 0);
            return { type, stem, options, answer, analysis, knowledgePoint };
          }
          const checked = block.querySelector(`input[name="qans-${block.dataset.q}"]:checked`);
          return { type, stem, options, answer: checked ? Number(checked.value) : -1, analysis, knowledgePoint };
        });
      }
      const btn = $('#quiz-create-confirm', mask);
      btn.disabled = true;
      try {
        const r = await api(`/api/teacher/classes/${classId}/quizzes`, { method: 'POST', body });
        closeModal();
        toast(drawn ? `测验「${r.quiz.title}」已发布，已从题库随机抽取 ${drawn} 题` : `测验「${r.quiz.title}」已发布，任务点已自动加入`, 'ok');
        onDone();
      } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
    });
  }

  // ------------------------------------------------------------------ 班级题库：添加 / 编辑题目（v0.0.10）
  function openQuestionEditor(classId, existing, onDone) {
    const editing = !!existing;
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal wide" role="dialog" aria-modal="true">
        <div class="modal-head"><h3>${editing ? '编辑题库题目' : '添加题库题目'}</h3><button class="link-btn" data-close>关闭</button></div>
        <div class="modal-body">
          <div class="inline-form mb12">
            <label class="small muted" for="bank-q-type">题型</label>
            <select class="input small" id="bank-q-type" style="width:140px">
              <option value="single">单选题</option>
              <option value="multiple">多选题</option>
              <option value="judge">判断题</option>
              <option value="fill">填空题</option>
              <option value="calc">计算题</option>
              <option value="code">编程题</option>
            </select>
            <span class="small muted">题库可被正式考试选题 / 抽题；随堂测验抽取单选、多选、判断、填空、计算题</span>
          </div>
          <input class="input small" id="bank-q-stem" value="${esc(existing ? existing.stem : '')}" placeholder="题干，例如：以下哪些是 Python 的内置数据类型？" maxlength="300" style="width:100%" />
          <div class="inline-form" style="margin-top:8px">
            <input class="input small" id="bank-q-kp" value="${esc(existing ? (existing.knowledgePoint || '') : '')}" placeholder="知识点（选填），例如：循环与函数" maxlength="40" style="flex:1;min-width:180px" />
            <label class="small muted" for="bank-q-difficulty">难度</label>
            <select class="input small" id="bank-q-difficulty" style="width:118px">
              <option value="easy">简单</option>
              <option value="medium">中等</option>
              <option value="hard">困难</option>
            </select>
          </div>
          <div class="small muted" style="margin-top:6px">难度用于正式考试题库抽题筛选；知识点与难度会随试卷快照保留。</div>
          <div id="bank-q-body" style="margin-top:8px"></div>
          <textarea class="input hw-input" id="bank-q-analysis" rows="2" maxlength="500" placeholder="答案解析（选填），停止作答后随答卷展示" style="margin-top:8px">${esc(existing ? (existing.analysis || '') : '')}</textarea>
        </div>
        <div class="modal-foot"><button class="btn" data-close>取消</button><button class="btn primary" id="bank-q-save">${editing ? '保存修改' : '添加到题库'}</button></div>
      </div>`;
    document.body.appendChild(mask);
    state.modal = mask;
    mask.querySelector('.modal').addEventListener('click', (ev) => ev.stopPropagation());
    mask.addEventListener('click', (ev) => { if (ev.target === mask) closeModal(); });
    $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));

    const typeSel = $('#bank-q-type', mask);
    typeSel.value = existing && existing.type ? existing.type : 'single';
    const diffSel = $('#bank-q-difficulty', mask);
    diffSel.value = existing && DIFFICULTY_LABEL[existing.difficulty] ? existing.difficulty : 'medium';
    const body = $('#bank-q-body', mask);
    const renderBody = (initial) => {
      const type = typeSel.value;
      if (type === 'fill') {
        const ans = initial
          ? (Array.isArray(initial.acceptedAnswers) && initial.acceptedAnswers.length ? initial.acceptedAnswers : (Array.isArray(initial.answer) ? initial.answer : String(initial.answer || '').split('|')))
          : [];
        body.innerHTML = `<input class="input small" data-fill-answers style="width:100%" maxlength="500" value="${esc(ans.filter(Boolean).join(' | '))}" placeholder="可接受答案，用 | 分隔多个等价写法，例如：3 | 三 | 三个" />
          <div class="small muted" style="margin-top:6px">学员填写的答案忽略大小写与多余空格，命中任意一个即可得分；最多 5 个可接受答案。</div>`;
        return;
      }
      if (type === 'calc') {
        const ans = initial && initial.answer != null && typeof initial.answer !== 'object' ? initial.answer : '';
        const tol = initial && initial.tolerance != null ? initial.tolerance : 0.01;
        body.innerHTML = `<div class="inline-form">
            <label class="small muted">正确答案</label>
            <input class="input small" data-calc-answer type="number" step="any" style="width:150px" value="${esc(ans)}" placeholder="例如：3.14" />
            <label class="small muted">允许误差 ±</label>
            <input class="input small" data-calc-tolerance type="number" min="0" step="any" style="width:110px" value="${esc(tol)}" />
          </div>
          <div class="small muted" style="margin-top:6px">学员填写数值，与正确答案的差不超过允许误差即得分；默认误差 0.01。</div>`;
        return;
      }
      if (type === 'code') {
        body.innerHTML = `${codeQuestionEditorHtml(initial)}
          <div class="small muted" style="margin-top:6px">编程题只用于正式考试；填写测试用例后交卷即由代码沙箱按测试用例自动评测，全部留空则由教师人工阅卷。随堂测验暂不抽取编程题。</div>`;
        bindCodeEditor(body);
        enhanceCodeEditors(mask);
        return;
      }
      if (type === 'judge') {
        const ans = initial && initial.answer != null ? Number(initial.answer) : 0;
        body.innerHTML = `<div class="q-opts-edit">
          ${['正确', '错误'].map((txt, i) => `<div class="q-opt-edit">
            <span class="letter">${i === 0 ? '✓' : '✗'}</span>
            <span class="grow small">${txt}</span>
            <label class="correct-pick"><input type="radio" name="bank-ans" value="${i}" ${ans === i ? 'checked' : ''} /> 正确答案</label>
          </div>`).join('')}
        </div>`;
        return;
      }
      const multi = type === 'multiple';
      const initOpts = initial && Array.isArray(initial.options) ? initial.options : [];
      const initArr = initial && Array.isArray(initial.answer) ? initial.answer.map(Number) : [];
      const initSingle = initial && !Array.isArray(initial.answer) && initial.answer != null ? Number(initial.answer) : (initial ? -1 : 0);
      body.innerHTML = `<div class="q-opts-edit">
          ${LETTERS.map((L, i) => {
            const val = initOpts[i] != null ? initOpts[i] : '';
            const checked = multi ? initArr.includes(i) : (!multi && initSingle === i);
            return `<div class="q-opt-edit">
              <span class="letter">${L}</span>
              <input class="input small" data-opt="${i}" value="${esc(val)}" placeholder="选项 ${L}${i === 3 ? '（可留空）' : ''}" maxlength="160" />
              <label class="correct-pick">${multi
                ? `<input type="checkbox" data-opt-correct ${checked ? 'checked' : ''} /> 正确项`
                : `<input type="radio" name="bank-ans" value="${i}" ${checked ? 'checked' : ''} /> 正确答案`}</label>
            </div>`;
          }).join('')}
        </div>
        <div class="small muted" style="margin-top:6px">${multi
          ? '多选题：至少填写 3 个非空选项，勾选 2 个及以上正确项，并至少留 1 个干扰项（可把 D 留空）。'
          : '单选题：填写至少 2 个非空选项，并选中 1 个正确答案；不需要的选项留空即可。'}</div>`;
    };
    renderBody(existing || null);
    typeSel.addEventListener('change', () => {
      const prevOpts = $$('[data-opt]', body).map((el) => el.value);
      const seed = (typeSel.value === 'fill' || typeSel.value === 'calc') ? null : { options: prevOpts, answer: typeSel.value === 'multiple' ? [] : 0 };
      renderBody(seed);
    });

    $('#bank-q-save', mask).addEventListener('click', async (ev) => {
      const type = typeSel.value;
      const stem = $('#bank-q-stem', mask).value.trim();
      if (!stem) { toast('请输入题干', 'error'); return; }
      const analysis = $('#bank-q-analysis', mask).value.trim();
      const knowledgePoint = $('#bank-q-kp', mask).value.trim();
      const difficulty = $('#bank-q-difficulty', mask).value;
      let payload = { type, stem, analysis, knowledgePoint, difficulty };
      if (type === 'fill') {
        payload.acceptedAnswers = (body.querySelector('[data-fill-answers]')?.value || '').split('|').map((x) => x.trim()).filter(Boolean);
      } else if (type === 'calc') {
        payload.answer = (body.querySelector('[data-calc-answer]')?.value || '').trim();
        payload.tolerance = (body.querySelector('[data-calc-tolerance]')?.value || '').trim();
      } else if (type === 'code') {
        Object.assign(payload, collectCodeConfig(body));
      } else if (type === 'judge') {
        const checked = body.querySelector('input[name="bank-ans"]:checked');
        payload.answer = checked ? Number(checked.value) : -1;
      } else {
        payload.options = $$('[data-opt]', body).map((el) => el.value.trim());
        if (type === 'multiple') {
          payload.answer = $$('[data-opt-correct]', body).map((cb, i) => (cb.checked ? i : -1)).filter((i) => i >= 0);
        } else {
          const checked = body.querySelector('input[name="bank-ans"]:checked');
          payload.answer = checked ? Number(checked.value) : -1;
        }
      }
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        if (editing) await api(`/api/teacher/questions/${existing.id}`, { method: 'PUT', body: payload });
        else await api(`/api/teacher/classes/${classId}/questions`, { method: 'POST', body: payload });
        closeModal();
        toast(editing ? '题目已更新' : '题目已添加到班级题库', 'ok');
        onDone();
      } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
    });
  }

  // ------------------------------------------------------------------ 正式考试弹窗（v0.0.6）
  function openExamBuilder(classId, courses, onDone, questionBank = []) {
    if (!courses.length) { toast('请先为班级绑定课程', 'error'); return; }
    const bank = (questionBank || []).filter((q) => q && ['single', 'multiple', 'judge', 'fill', 'calc', 'code'].includes(q.type));
    const bankCounts = bank.reduce((acc, q) => { acc[q.type] = (acc[q.type] || 0) + 1; return acc; }, {});
    const bankKps = [...new Set(bank.map((q) => String(q.knowledgePoint || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
    const bankSummary = `单选 ${bankCounts.single || 0} · 多选 ${bankCounts.multiple || 0} · 判断 ${bankCounts.judge || 0} · 填空 ${bankCounts.fill || 0} · 计算 ${bankCounts.calc || 0} · 编程 ${bankCounts.code || 0}`;
    const drawTotal = (bankCounts.single || 0) + (bankCounts.multiple || 0) + (bankCounts.judge || 0);
    const drawTypes = [
      { type: 'single', label: '单选题', defaultScore: 5 },
      { type: 'multiple', label: '多选题', defaultScore: 5 },
      { type: 'judge', label: '判断题', defaultScore: 5 },
    ];
    let qSeq = 0;
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal wide" role="dialog" aria-modal="true">
        <div class="modal-head"><h3>新建正式考试</h3><button class="link-btn" data-close>关闭</button></div>
        <div class="modal-body">
          <div class="inline-form mb12">
            <input class="input small" id="exam-title" placeholder="考试标题，例如：Python 程序设计期中考试" style="flex:1;min-width:240px" maxlength="120" />
          </div>
          <div class="inline-form mb12">
            <select class="input small" id="exam-course" style="flex:1;min-width:170px">
              ${courses.map((c) => `<option value="${c.id}">${esc(c.title)}</option>`).join('')}
            </select>
            <label class="small muted" for="exam-pass">及格线</label>
            <input class="input small" id="exam-pass" type="number" min="0" step="0.5" placeholder="默认 60" style="width:96px" />
            <label class="small muted" for="exam-duration">限时</label>
            <input class="input small" id="exam-duration" type="number" min="0" max="600" step="1" value="30" style="width:76px" />
            <span class="small muted">分钟（0 = 不限时）</span>
          </div>
          <div class="exam-policy-grid mb12">
            <label class="exam-policy-field" for="exam-max-attempts">
              <span class="small muted">作答次数</span>
              <input class="input small" id="exam-max-attempts" type="number" min="0" max="99" step="1" value="1" style="width:84px" />
              <span class="small muted">次 · 0 表示不限次数，多次作答取最高分</span>
            </label>
            <label class="check-inline exam-shuffle-check"><input type="checkbox" id="exam-shuffle-options" /> <span>选项乱序（按学员、按次打乱，刷新不变；判断题除外）</span></label>
            <label class="check-inline exam-shuffle-check"><span>切屏自动交卷</span><select class="input small" id="exam-auto-submit" style="width:auto;min-height:36px"><option value="0">仅记录（不自动交卷）</option><option value="1">1 次</option><option value="2">2 次</option><option value="3">3 次</option><option value="5">5 次</option></select></label>
            <label class="check-inline exam-shuffle-check"><input type="checkbox" id="exam-shuffle-questions" /> <span>题序按人、按次打乱（刷新不变，交卷按题目 id 判分）</span></label>
          </div>
          <div class="inline-form mb12">
            <label class="small muted" for="exam-start">开考时间</label>
            <input class="input small" id="exam-start" type="datetime-local" style="width:190px" />
            <label class="small muted" for="exam-end">截止时间</label>
            <input class="input small" id="exam-end" type="datetime-local" style="width:190px" />
            <span class="small muted">留空表示立即开考 / 不限截止</span>
          </div>
          <textarea class="input hw-input exam-desc-input" id="exam-desc" rows="2" maxlength="2000" placeholder="考试说明（选填）：作答要求、范围提示等，学员进入考场前可见"></textarea>
          <div class="inline-form" style="margin:10px 0 4px">
            <label class="check-inline"><input type="checkbox" id="exam-bind-tp" checked /> <span>作为课程任务点：达到及格线即完成「考试及格」</span></label>
            <span class="small muted" id="exam-total-hint" style="margin-left:auto"></span>
          </div>
          <div class="card-head" style="margin:14px 0 2px;padding:0"><h2 style="font-size:15px">试卷题目</h2><span class="hint">单选 / 多选 / 判断由 SurveyKing 自动判分；填空 / 计算与含测试用例的编程题本地自动判分；简答与未配置测试用例的编程题由教师人工阅卷</span></div>
          <div id="exam-questions"></div>
          <div class="flex gap8 wrap" style="margin-top:10px">
            <button class="btn small" type="button" id="add-exam-q-btn">＋ 手动添一题</button>
            <button class="btn small" type="button" id="exam-bank-toggle" ${bank.length ? '' : 'disabled title="班级题库为空"'}>＋ 从班级题库选题${bank.length ? `（${bank.length}）` : ''}</button>
            <button class="btn small" type="button" id="exam-draw-toggle" ${drawTotal ? '' : 'disabled title="题库里还没有单选题、多选题或判断题"'}>随机抽题${drawTotal ? `（${drawTotal} 道可用）` : ''}</button>
          </div>
          <div class="bank-import-panel" id="exam-bank-panel" hidden>
            <div class="flex items-center justify-between gap8 wrap" style="margin-bottom:8px">
              <b class="small">选择班级题库题目（加入后仍可修改题干、分值与选项）</b>
              <div class="flex gap8">
                <button class="link-btn small" type="button" id="exam-bank-select-all">全选</button>
                <button class="link-btn small" type="button" id="exam-bank-clear">清空选择</button>
              </div>
            </div>
            <div class="bank-pick-list">
              ${bank.map((q, i) => `<label class="bank-pick-item"><input type="checkbox" data-bank-pick="${i}" /><span class="q-type-tag">${TYPE_LABEL[q.type] || '题目'}</span><span class="grow"><b class="bank-stem">${esc(q.stem || '')}</b><span class="small muted">${q.knowledgePoint ? `知识点 ${esc(q.knowledgePoint)} · ` : ''}难度 ${esc(DIFFICULTY_LABEL[q.difficulty] || '中等')}${(q.options || []).length ? ' · ' : ''}${(q.options || []).length ? `${q.options.map((o, j) => `${LETTERS[j] || j + 1}. ${esc(o)}`).join('　')} · ` : ''}答案 ${esc(questionAnswerText(q))}</span></span></label>`).join('')}
            </div>
            <div class="flex justify-between items-center gap8 wrap" style="margin-top:10px">
              <span class="small muted" id="exam-bank-picked-hint">已选 0 道</span>
              <button class="btn small primary" type="button" id="exam-bank-add" disabled>加入所选（0）</button>
            </div>
          </div>
          <div class="bank-import-panel exam-draw-panel" id="exam-draw-panel" hidden>
            <div class="flex items-center justify-between gap8 wrap" style="margin-bottom:10px">
              <b class="small">从班级题库随机抽题</b>
              <span class="small muted">题库现有 ${bank.length} 题（${bankSummary}）</span>
            </div>
            <div class="exam-draw-filters">
              <label class="exam-draw-filter" for="exam-draw-kp">
                <span class="small muted">限定知识点（可多选，Ctrl / ⌘ 多选）</span>
                <select class="input small" id="exam-draw-kp" multiple size="4" aria-label="限定知识点（可多选）">
                  ${bankKps.map((kp) => `<option value="${esc(kp)}">${esc(kp)}</option>`).join('')}
                </select>
              </label>
              <label class="exam-draw-filter" for="exam-draw-diff">
                <span class="small muted">限定难度（可多选，选简单 + 中等即区间）</span>
                <select class="input small" id="exam-draw-diff" multiple size="4" aria-label="限定难度（可多选）">
                  <option value="easy">简单</option>
                  <option value="medium">中等</option>
                  <option value="hard">困难</option>
                </select>
              </label>
              <span class="small muted exam-draw-match" id="exam-draw-match-hint"></span>
            </div>
            <div class="exam-draw-grid">
              ${drawTypes.map((t) => {
                const avail = bankCounts[t.type] || 0;
                return `<div class="exam-draw-row" data-draw-row="${t.type}">
                  <span class="q-type-tag">${t.label}</span>
                  <span class="small muted exam-draw-avail" data-draw-avail="${t.type}">匹配 ${avail} 题</span>
                  <label class="exam-draw-field">抽 <input class="input small" type="number" min="0" max="${avail}" step="1" value="0" data-draw-count="${t.type}" ${avail ? '' : 'disabled'} /> 道</label>
                  <label class="exam-draw-field">每题 <input class="input small" type="number" min="1" max="100" step="1" value="${t.defaultScore}" data-draw-score="${t.type}" ${avail ? '' : 'disabled'} /> 分</label>
                </div>`;
              }).join('')}
            </div>
            <div class="flex justify-between items-center gap8 wrap" style="margin-top:10px">
              <span class="small muted" id="exam-draw-hint">抽题合计 0 道</span>
              <span class="small muted">按筛选条件匹配题库；建卷时随机抽取并生成试卷快照，同一道题不会重复抽到，之后增删题库不影响本场考试</span>
            </div>
          </div>
        </div>
        <div class="modal-foot">
          <button class="btn" data-close>取消</button>
          <button class="btn" id="exam-save-draft">保存草稿</button>
          <button class="btn primary" id="exam-publish-confirm">创建并发布</button>
        </div>
      </div>`;
    document.body.appendChild(mask);
    state.modal = mask;
    mask.querySelector('.modal').addEventListener('click', (ev) => ev.stopPropagation());
    mask.addEventListener('click', (ev) => { if (ev.target === mask) closeModal(); });
    $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));

    const qBox = $('#exam-questions', mask);
    const selectedDrawKps = () => [...(mask.querySelector('#exam-draw-kp')?.selectedOptions || [])].map((o) => o.value).filter(Boolean);
    const selectedDrawDiffs = () => [...(mask.querySelector('#exam-draw-diff')?.selectedOptions || [])].map((o) => o.value).filter(Boolean);
    const collectDrawRules = () => {
      const kps = selectedDrawKps();
      const diffs = selectedDrawDiffs();
      return $$('[data-draw-count]', mask).map((el) => {
        const type = el.dataset.drawCount;
        const scoreEl = mask.querySelector(`[data-draw-score="${type}"]`);
        return {
          type, count: Number(el.value || 0), score: Number(scoreEl ? scoreEl.value : 0),
          ...(kps.length ? { knowledgePoints: kps } : {}),
          ...(diffs.length ? { difficulties: diffs } : {}),
        };
      }).filter((r) => r.count > 0);
    };
    const drawPreview = () => {
      const rules = collectDrawRules();
      return {
        rules,
        count: rules.reduce((a, r) => a + (Number.isFinite(r.count) ? r.count : 0), 0),
        score: rules.reduce((a, r) => a + (Number.isFinite(r.count) ? r.count : 0) * (Number.isFinite(r.score) ? r.score : 0), 0),
      };
    };
    const refreshTotal = () => {
      const manualTotal = $$('.exam-q-edit', mask).reduce((a, el) => a + (Number(el.querySelector('[data-score]')?.value) || 0), 0);
      const draw = drawPreview();
      const total = manualTotal + draw.score;
      const hint = $('#exam-total-hint', mask);
      if (hint) hint.textContent = draw.count
        ? `手动 ${manualTotal} 分 + 随机抽题 ${draw.count} 道 / ${draw.score} 分 = 共 ${total} 分（及格线留空默认 60 分，总分不足 100 时取总分）`
        : `当前总分 ${manualTotal} 分（及格线留空默认 60 分，总分不足 100 时取总分）`;
    };
    const renderBody = (block, type, optionCount = 4, prefill = null) => {
      const no = block.dataset.q;
      const body = block.querySelector('[data-q-body]');
      if (type === 'subjective') {
        body.innerHTML = `<textarea class="input small exam-ref-input" data-ref-answer rows="2" maxlength="1000" placeholder="参考答案（选填）：教师阅卷时可见，批改完成后向学员展示">${esc(prefill?.referenceAnswer || '')}</textarea>
          <div class="small muted" style="margin-top:6px">简答题不经过 SurveyKing 自动判分，交卷后由教师在工作台逐题打分；没有 SurveyKing 客观题时由本地托管。</div>`;
        return;
      }
      if (type === 'code') {
        body.innerHTML = `${codeQuestionEditorHtml(prefill)}
          <div class="small muted" style="margin-top:6px">编程题只用于正式考试；填写测试用例后交卷即代码沙箱自动评测，全部留空则由教师人工阅卷。</div>`;
        bindCodeEditor(body);
        enhanceCodeEditors(mask);
        return;
      }
      if (type === 'fill') {
        const arr = prefill && Array.isArray(prefill.acceptedAnswers) && prefill.acceptedAnswers.length ? prefill.acceptedAnswers : (prefill && prefill.answer != null ? (Array.isArray(prefill.answer) ? prefill.answer : String(prefill.answer).split('|')) : []);
        body.innerHTML = `<input class="input small" data-fill-answers style="width:100%" maxlength="500" value="${esc(arr.filter(Boolean).join(' | '))}" placeholder="可接受答案，用 | 分隔多个等价写法，例如：3 | 三 | 三个" />
          <div class="small muted" style="margin-top:6px">本地自动判分：忽略大小写与多余空格，命中任意一个可接受答案即得分（最多 5 个）。</div>`;
        return;
      }
      if (type === 'calc') {
        const ans = prefill && prefill.answer != null && typeof prefill.answer !== 'object' ? prefill.answer : '';
        const tol = prefill && prefill.tolerance != null ? prefill.tolerance : 0.01;
        body.innerHTML = `<div class="inline-form">
            <label class="small muted">正确答案</label>
            <input class="input small" data-calc-answer type="number" step="any" style="width:150px" value="${esc(ans)}" placeholder="例如：3.14" />
            <label class="small muted">允许误差 ±</label>
            <input class="input small" data-calc-tolerance type="number" min="0" step="any" style="width:110px" value="${esc(tol)}" />
          </div>
          <div class="small muted" style="margin-top:6px">本地自动判分：学员填写数值，与正确答案的差不超过允许误差即得分。</div>`;
        return;
      }
      if (type === 'judge') {
        const ans = prefill && (prefill.answer === 0 || prefill.answer === 1) ? Number(prefill.answer) : 0;
        body.innerHTML = `<div class="q-opts-edit">
          ${['正确', '错误'].map((txt, i) => `<div class="q-opt-edit">
            <span class="letter">${i === 0 ? '✓' : '✗'}</span>
            <span class="grow small">${txt}</span>
            <label class="correct-pick"><input type="radio" name="exans-${no}" value="${i}" ${i === ans ? 'checked' : ''} /> 正确答案</label>
          </div>`).join('')}
        </div>`;
        return;
      }
      const multi = type === 'multiple';
      const opts = prefill && Array.isArray(prefill.options) ? prefill.options : [];
      const count = Math.max(2, Math.min(6, optionCount));
      const correctSet = multi && prefill && Array.isArray(prefill.answer) ? new Set(prefill.answer.map(Number)) : new Set();
      const singleAns = !multi && prefill && prefill.answer != null ? Number(prefill.answer) : 0;
      body.innerHTML = `<div class="q-opts-edit">
          ${LETTERS.slice(0, count).map((L, i) => {
            const checked = multi ? correctSet.has(i) : singleAns === i;
            return `<div class="q-opt-edit">
              <span class="letter">${L}</span>
              <input class="input small" data-opt="${i}" placeholder="选项 ${L}" maxlength="160" value="${esc(opts[i] || '')}" />
              <label class="correct-pick">${multi
                ? `<input type="checkbox" data-opt-correct ${checked ? 'checked' : ''} /> 正确项`
                : `<input type="radio" name="exans-${no}" value="${i}" ${checked ? 'checked' : ''} /> 正确答案`}</label>
            </div>`;
          }).join('')}
        </div>
        <div class="small muted" style="margin-top:6px">${multi ? '多选题：勾选全部正确选项（至少 1 个），少选、错选均不得分；不需要的选项留空即可。' : '单选题：填写至少 2 个非空选项，并选中 1 个正确答案；不需要的选项留空即可。'}</div>`;
    };
    const addQuestion = (prefill = null) => {
      qSeq += 1;
      const no = qSeq;
      const type = prefill && ['single', 'multiple', 'judge', 'fill', 'calc', 'code', 'subjective'].includes(prefill.type) ? prefill.type : 'single';
      const optionCount = prefill && Array.isArray(prefill.options) ? Math.max(4, prefill.options.length) : 4;
      const block = document.createElement('div');
      block.className = 'q-edit exam-q-edit';
      block.dataset.q = String(no);
      block.innerHTML = `
        <div class="q-edit-head">
          <b>第 ${$$('.exam-q-edit', mask).length + 1} 题</b>
          <div class="flex items-center gap8 wrap">
            <select class="input small" data-q-type style="width:124px;padding:5px 8px">
              <option value="single" ${type === 'single' ? 'selected' : ''}>单选题</option>
              <option value="multiple" ${type === 'multiple' ? 'selected' : ''}>多选题</option>
              <option value="judge" ${type === 'judge' ? 'selected' : ''}>判断题</option>
              <option value="fill" ${type === 'fill' ? 'selected' : ''}>填空题</option>
              <option value="calc" ${type === 'calc' ? 'selected' : ''}>计算题</option>
              <option value="code" ${type === 'code' ? 'selected' : ''}>编程题</option>
              <option value="subjective" ${type === 'subjective' ? 'selected' : ''}>简答题</option>
            </select>
            <label class="small muted">分值</label>
            <input class="input small" data-score type="number" min="1" max="100" step="1" value="${prefill && prefill.score ? Number(prefill.score) : 10}" style="width:68px;padding:5px 8px" />
            <button class="link-btn small" type="button" data-del-q style="color:var(--red)">删除</button>
          </div>
        </div>
        <input class="input small" data-stem placeholder="题干，例如：下列哪一项是 Python 的不可变类型？" maxlength="300" style="width:100%" value="${esc(prefill?.stem || '')}" />
        <div class="inline-form" style="margin-top:8px">
          <input class="input small" data-kp placeholder="知识点（选填），例如：数据类型" maxlength="40" style="flex:1;min-width:180px" value="${esc(prefill?.knowledgePoint || '')}" />
          <label class="small muted">难度</label>
          <select class="input small" data-difficulty style="width:104px;padding:5px 8px">
            <option value="easy" ${(prefill?.difficulty || 'medium') === 'easy' ? 'selected' : ''}>简单</option>
            <option value="medium" ${(prefill?.difficulty || 'medium') === 'medium' ? 'selected' : ''}>中等</option>
            <option value="hard" ${(prefill?.difficulty || 'medium') === 'hard' ? 'selected' : ''}>困难</option>
          </select>
        </div>
        <div data-q-body></div>
        <input class="input small" data-analysis placeholder="解析（选填，学员订正时可见）" maxlength="500" style="width:100%;margin-top:8px" value="${esc(prefill?.analysis || '')}" />`;
      const typeSel = block.querySelector('[data-q-type]');
      renderBody(block, type, optionCount, prefill);
      typeSel.addEventListener('change', () => renderBody(block, typeSel.value));
      block.querySelector('[data-score]').addEventListener('input', refreshTotal);
      block.querySelector('[data-del-q]').addEventListener('click', () => {
        block.remove();
        $$('.exam-q-edit', mask).forEach((el, i) => { const b = el.querySelector('.q-edit-head b'); if (b) b.textContent = `第 ${i + 1} 题`; });
        refreshTotal();
      });
      qBox.appendChild(block);
      refreshTotal();
      return block;
    };
    addQuestion();
    $('#add-exam-q-btn', mask).addEventListener('click', () => {
      const block = addQuestion();
      block.scrollIntoView({ block: 'nearest' });
    });

    // v0.0.14 从班级题库选题：预填题干、选项、答案与解析，仍可手动调整
    const bankPanel = $('#exam-bank-panel', mask);
    const bankToggle = $('#exam-bank-toggle', mask);
    const bankAddBtn = $('#exam-bank-add', mask);
    // v0.0.19 从班级题库随机抽题：按题型配额 + 每题分值在建卷时抽取
    const drawPanel = $('#exam-draw-panel', mask);
    const drawToggle = $('#exam-draw-toggle', mask);
    const drawHint = $('#exam-draw-hint', mask);
    const drawKpSel = $('#exam-draw-kp', mask);
    const drawDiffSel = $('#exam-draw-diff', mask);
    const drawMatchHint = $('#exam-draw-match-hint', mask);
    const drawFilterText = () => {
      const parts = [];
      const kps = selectedDrawKps();
      const diffs = selectedDrawDiffs();
      if (kps.length) parts.push(`知识点「${kps.join(' / ')}」`);
      if (diffs.length) parts.push(`${diffs.map((d) => DIFFICULTY_LABEL[d] || d).join(' + ')}难度`);
      return parts.join('、');
    };
    const refreshDrawHint = () => {
      const draw = drawPreview();
      const ftext = drawFilterText();
      if (drawHint) drawHint.textContent = draw.count ? `抽题合计 ${draw.count} 道 · 共 ${draw.score} 分${ftext ? ` · 筛选：${ftext}` : ''}` : `抽题合计 0 道（全部填 0 表示不随机抽题）${ftext ? ` · 筛选：${ftext}` : ''}`;
      refreshTotal();
    };
    const refreshDrawFilters = () => {
      const kps = selectedDrawKps();
      const diffs = selectedDrawDiffs();
      let matched = 0;
      drawTypes.forEach((t) => {
        const avail = bank.filter((qq) => qq.type === t.type
          && (!kps.length || kps.includes(qq.knowledgePoint || ''))
          && (!diffs.length || diffs.includes(qq.difficulty || 'medium'))).length;
        matched += avail;
        const row = drawPanel.querySelector(`[data-draw-row="${t.type}"]`);
        const availEl = row?.querySelector(`[data-draw-avail="${t.type}"]`);
        const countEl = row?.querySelector(`[data-draw-count="${t.type}"]`);
        const scoreEl = row?.querySelector(`[data-draw-score="${t.type}"]`);
        if (availEl) availEl.textContent = `匹配 ${avail} 题`;
        if (countEl) {
          countEl.max = String(avail);
          if (!avail) { countEl.value = '0'; countEl.disabled = true; }
          else { countEl.disabled = false; if (Number(countEl.value || 0) > avail) countEl.value = String(avail); }
        }
        if (scoreEl) scoreEl.disabled = !avail;
      });
      if (drawMatchHint) drawMatchHint.textContent = `当前筛选匹配 ${matched} 题`;
      refreshDrawHint();
    };
    const refreshBankPicked = () => {
      const picked = $$('[data-bank-pick]:checked', bankPanel).length;
      const hint = $('#exam-bank-picked-hint', bankPanel);
      if (hint) hint.textContent = `已选 ${picked} 道`;
      if (bankAddBtn) { bankAddBtn.textContent = `加入所选（${picked}）`; bankAddBtn.disabled = !picked; }
    };
    if (bankToggle && bankPanel) {
      bankToggle.addEventListener('click', () => {
        bankPanel.hidden = !bankPanel.hidden;
        if (!bankPanel.hidden && drawPanel) drawPanel.hidden = true;
        refreshBankPicked();
      });
      bankPanel.addEventListener('change', (ev) => { if (ev.target.matches('[data-bank-pick]')) refreshBankPicked(); });
      $('#exam-bank-select-all', bankPanel).addEventListener('click', () => { $$('[data-bank-pick]', bankPanel).forEach((el) => { el.checked = true; }); refreshBankPicked(); });
      $('#exam-bank-clear', bankPanel).addEventListener('click', () => { $$('[data-bank-pick]', bankPanel).forEach((el) => { el.checked = false; }); refreshBankPicked(); });
      bankAddBtn.addEventListener('click', () => {
        const picks = $$('[data-bank-pick]:checked', bankPanel).map((el) => bank[Number(el.dataset.bankPick)]).filter(Boolean);
        if (!picks.length) { toast('请先勾选要加入的题目', 'error'); return; }
        let last = null;
        picks.forEach((qq) => {
          last = addQuestion({
            type: qq.type,
            stem: qq.stem || '',
            score: qq.score || 10,
            options: Array.isArray(qq.options) ? qq.options.slice(0, 6) : [],
            answer: qq.answer,
            acceptedAnswers: qq.acceptedAnswers || [],
            tolerance: qq.tolerance,
            referenceAnswer: qq.referenceAnswer || '',
            language: qq.language,
            testCases: qq.testCases || [],
            timeLimitMs: qq.timeLimitMs,
            memoryLimitMb: qq.memoryLimitMb,
            analysis: qq.analysis || '',
            knowledgePoint: qq.knowledgePoint || '',
            difficulty: qq.difficulty || 'medium',
          });
        });
        $$('[data-bank-pick]', bankPanel).forEach((el) => { el.checked = false; });
        bankPanel.hidden = true;
        refreshBankPicked();
        if (last) last.scrollIntoView({ block: 'nearest' });
        toast(`已从题库加入 ${picks.length} 道题，可继续调整分值与题干`, 'ok');
      });
    }
    if (drawToggle && drawPanel) {
      drawToggle.addEventListener('click', () => {
        drawPanel.hidden = !drawPanel.hidden;
        if (!drawPanel.hidden && bankPanel) bankPanel.hidden = true;
        refreshDrawFilters();
      });
      drawPanel.addEventListener('input', (ev) => {
        if (ev.target.matches('#exam-draw-kp, #exam-draw-diff')) return;
        refreshDrawHint();
      });
      drawPanel.addEventListener('change', (ev) => {
        if (ev.target.matches('#exam-draw-kp, #exam-draw-diff')) refreshDrawFilters();
      });
      refreshDrawFilters();
    }

    const collectQuestions = () => $$('.exam-q-edit', mask).map((block) => {
      const type = block.querySelector('[data-q-type]').value;
      const title = block.querySelector('[data-stem]').value.trim();
      const score = Number(block.querySelector('[data-score]').value);
      const analysis = (block.querySelector('[data-analysis]')?.value || '').trim();
      const knowledgePoint = (block.querySelector('[data-kp]')?.value || '').trim();
      const difficulty = block.querySelector('[data-difficulty]')?.value || 'medium';
      if (type === 'subjective') {
        return { type, title, score, analysis, knowledgePoint, difficulty, referenceAnswer: (block.querySelector('[data-ref-answer]')?.value || '').trim() };
      }
      if (type === 'code') {
        return { type, title, score, analysis, knowledgePoint, difficulty, ...collectCodeConfig(block) };
      }
      if (type === 'fill') {
        return { type, title, score, analysis, knowledgePoint, difficulty, acceptedAnswers: (block.querySelector('[data-fill-answers]')?.value || '').split('|').map((x) => x.trim()).filter(Boolean) };
      }
      if (type === 'calc') {
        return { type, title, score, analysis, knowledgePoint, difficulty, answer: (block.querySelector('[data-calc-answer]')?.value || '').trim(), tolerance: (block.querySelector('[data-calc-tolerance]')?.value || '').trim() };
      }
      if (type === 'judge') {
        const checked = block.querySelector(`input[name="exans-${block.dataset.q}"]:checked`);
        return { type, title, score, analysis, knowledgePoint, difficulty, answer: checked ? Number(checked.value) : -1 };
      }
      if (type === 'single') {
        const options = $$('[data-opt]', block).map((el) => el.value.trim());
        while (options.length && !options[options.length - 1]) options.pop();
        const checked = block.querySelector(`input[name="exans-${block.dataset.q}"]:checked`);
        return { type, title, score, analysis, knowledgePoint, difficulty, options, answer: checked ? Number(checked.value) : -1 };
      }
      const options = $$('.q-opt-edit', block).map((row) => ({
        text: row.querySelector('[data-opt]').value.trim(),
        correct: !!row.querySelector('[data-opt-correct]')?.checked,
      })).filter((o) => o.text);
      return { type, title, score, analysis, knowledgePoint, difficulty, options };
    });

    const submitCreate = async (publish, btn) => {
      const title = $('#exam-title', mask).value.trim();
      if (!title) { toast('请输入考试标题', 'error'); return; }
      // 未填写任何内容的空白题目块不参与建卷（方便只做题库随机抽题）
      const questions = collectQuestions().filter((qq) => {
        const hasTitle = String(qq.title || '').trim();
        const hasOptions = Array.isArray(qq.options) && qq.options.some((o) => String(typeof o === 'string' ? o : (o && o.text) || '').trim());
        const hasAnswer = (Array.isArray(qq.acceptedAnswers) && qq.acceptedAnswers.length) || String(qq.referenceAnswer || '').trim();
        const hasMeta = String(qq.analysis || '').trim() || String(qq.knowledgePoint || '').trim();
        return !!(hasTitle || hasOptions || hasAnswer || hasMeta);
      });
      const drawRules = collectDrawRules();
      if (!questions.length && !drawRules.length) { toast('至少添加 1 道题，或设置随机抽题数量', 'error'); return; }
      for (const r of drawRules) {
        const countEl = mask.querySelector(`[data-draw-count="${r.type}"]`);
        const avail = Number(countEl ? countEl.max : 0);
        const label = TYPE_LABEL[r.type] || r.type;
        if (!Number.isInteger(r.count) || r.count < 1 || r.count > avail) {
          const ftext = drawFilterText();
          toast(`题库中${label}${ftext ? `（${ftext}）` : ''}只有 ${avail} 道，无法抽取 ${r.count} 道`, 'error'); return;
        }
        if (!Number.isInteger(r.score) || r.score < 1 || r.score > 100) {
          toast(`${label}随机抽题的每题分值需为 1–100 的整数`, 'error'); return;
        }
      }
      if (questions.length + drawRules.reduce((a, r) => a + r.count, 0) > 50) {
        toast('一次最多 50 道题（手动题 + 随机抽题合计）', 'error'); return;
      }
      const passRaw = $('#exam-pass', mask).value.trim();
      const body = {
        title,
        description: $('#exam-desc', mask).value.trim(),
        courseId: Number($('#exam-course', mask).value),
        passScore: passRaw === '' ? null : Number(passRaw),
        durationMin: Number($('#exam-duration', mask).value || 0),
        maxAttempts: $('#exam-max-attempts', mask).value === '' ? 1 : Number($('#exam-max-attempts', mask).value),
        shuffleOptions: $('#exam-shuffle-options', mask).checked,
        autoSubmitSwitch: Number($('#exam-auto-submit', mask)?.value || 0),
        shuffleQuestions: $('#exam-shuffle-questions', mask)?.checked || false,
        drawRules,
        startAt: $('#exam-start', mask).value || null,
        endAt: $('#exam-end', mask).value || null,
        bindTaskPoint: $('#exam-bind-tp', mask).checked,
        publish,
        questions,
      };
      btn.disabled = true;
      try {
        const r = await api(`/api/teacher/classes/${classId}/exams`, { method: 'POST', body });
        closeModal();
        toast(publish ? `考试「${r.exam.title}」已创建并发布，试卷已托管到 SurveyKing` : `考试「${r.exam.title}」已保存为草稿`, 'ok');
        onDone();
      } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
    };
    $('#exam-save-draft', mask).addEventListener('click', (ev) => submitCreate(false, ev.currentTarget));
    $('#exam-publish-confirm', mask).addEventListener('click', (ev) => submitCreate(true, ev.currentTarget));
  }

  function openExamGrader(classId, examId, onDone) {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    document.body.appendChild(mask);
    state.modal = mask;
    mask.addEventListener('click', (ev) => { if (ev.target === mask) closeModal(); });

    const load = async () => {
      mask.innerHTML = `
        <div class="modal wide" role="dialog" aria-modal="true">
          <div class="modal-head"><h3>考试试卷与成绩</h3><button class="link-btn" data-close>关闭</button></div>
          <div class="modal-body"><div class="empty">加载中…</div></div>
        </div>`;
      mask.querySelector('.modal').addEventListener('click', (ev) => ev.stopPropagation());
      $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));
      try {
        const d = await api(`/api/teacher/exams/${examId}`);
        const { exam, questions, submissions, stats } = d;
        const isAutoCode = (qq) => qq && qq.type === 'code' && Array.isArray(qq.testCases) && qq.testCases.length > 0;
        const subQs = questions.filter((qq) => qq.type === 'subjective' || (qq.type === 'code' && !isAutoCode(qq)));
        const autoCodeQs = questions.filter((qq) => isAutoCode(qq));
        const hasSub = subQs.length > 0;
        const stLabel = exam.status === 'draft' ? '草稿（未发布）' : exam.status === 'closed' ? '已结束' : exam.status === 'published' ? '已发布' : exam.status;
        const projectTxt = exam.projectId ? `SurveyKing 项目 <span class="code-chip">${esc(exam.projectId)}</span>` : '本地托管（填空 / 计算与含测试用例的编程题自动判分，简答 / 未配置测试用例的编程题人工阅卷）';
        const ruleTxt = `${exam.maxAttempts === 0 ? '不限作答次数' : `最多作答 ${exam.maxAttempts} 次`} · 取最高分${exam.shuffleOptions ? ' · 选项乱序' : ''}${exam.bankDrawCount ? ` · 含题库随机抽题 ${exam.bankDrawCount} 道` : ''}`;
        const headHtml = `
          <div class="flex items-center gap8 wrap" style="margin-bottom:6px">
            <b style="font-size:16px;font-family:var(--serif)">${esc(exam.title)}</b>
            <span class="tag ${exam.status === 'published' ? 'green' : exam.status === 'closed' ? 'grey' : 'amber'}">${stLabel}</span>
            ${exam.taskPointId ? '<span class="tag teal">已绑定任务点</span>' : ''}
            ${hasSub ? `<span class="tag grey">人工阅卷 ${subQs.length} 道</span>` : ''}
            ${autoCodeQs.length ? `<span class="tag grey">编程自动评测 ${autoCodeQs.length} 道</span>` : ''}
          </div>
          <div class="small muted" style="margin-bottom:10px">${esc(exam.courseTitle || '未关联课程')} · 及格线 ${exam.passScore} / 总分 ${exam.totalScore} 分 · ${ruleTxt} · ${exam.durationMin ? `限时 ${exam.durationMin} 分钟` : '不限时'}${exam.startAt ? ` · 开考 ${fmtDateTime(exam.startAt)}` : ''}${exam.endAt ? ` · 截止 ${fmtDateTime(exam.endAt)}` : ''} · ${projectTxt}</div>
          <div class="exam-facts" style="margin-bottom:10px">
            <div><span>题量</span><b>${exam.questionCount}<small>题</small></b></div>
            <div><span>已交卷</span><b>${stats.submittedCount}<small>/ ${stats.memberCount} 人</small></b></div>
            <div><span>待批改</span><b>${stats.pendingGradeCount}<small>人</small></b></div>
            <div><span>及格</span><b>${stats.passedCount}<small>人</small></b></div>
            <div><span>最高分平均</span><b>${stats.avgScore == null ? '—' : stats.avgScore}</b></div>
          </div>
          <div class="flex justify-between items-center gap8 wrap" style="margin-bottom:10px">
            <span class="small muted">单选 / 多选 / 判断由 SurveyKing 自动判分，填空 / 计算与含测试用例的编程题本地自动判分${hasSub ? '；简答 / 人工阅卷编程题由教师批改后回写总分、及格状态与任务点' : ''}；多次作答取最高分</span>
            <div class="flex gap8 wrap"><button class="btn small" type="button" id="exam-similarity-btn" ${autoCodeQs.length ? '' : 'disabled title="本场没有编程题"'}>代码查重</button><a class="btn small" href="/api/teacher/exams/${examId}/export.csv" download="${esc(exam.title)}-成绩.csv">导出成绩 CSV</a></div>
          </div>`;
        const byUser = new Map();
        for (const s of (submissions || [])) {
          if (!byUser.has(s.userId)) byUser.set(s.userId, []);
          byUser.get(s.userId).push(s);
        }
        const userGroups = [...byUser.values()]
          .map((list) => list.slice().sort((a, b) => Number(a.attemptNo) - Number(b.attemptNo)))
          .sort((a, b) => Number(a[0].userId) - Number(b[0].userId));
        const scoreTag = (s) => (s.pendingGrade
          ? `<span class="tag amber">待批改 · 自动判分 ${s.objectiveScore} 分</span>`
          : `<span class="tag ${s.passed ? 'green' : 'red'}">${s.passed ? '及格' : '未及格'} · ${s.score} / ${s.totalScore} 分</span>`);
        const renderAttempt = (s) => {
          const breakdown = hasSub
            ? (s.pendingGrade ? `<div class="small muted" style="margin-top:6px">自动判分 ${s.objectiveScore} 分；人工阅卷题 ${subQs.length} 道待批改</div>`
              : `<div class="small muted" style="margin-top:6px">自动判分 ${s.objectiveScore} 分 + 人工阅卷 ${s.subjectiveScore} 分${s.gradedAt ? ` · 批改于 ${fmtDateTime(s.gradedAt)}` : ''}</div>`)
            : '';
          const autoCodePanel = autoCodeQs.length ? `<div class="code-result-panel teacher-brief">${autoCodeQs.map((qq) => {
            const no = questions.findIndex((x) => x.id === qq.id) + 1;
            const cr = s.codeResults && s.codeResults[qq.id] ? s.codeResults[qq.id] : null;
            const got = s.questionScore && s.questionScore[qq.id] != null ? Number(s.questionScore[qq.id]) : (cr && cr.score != null ? Number(cr.score) : 0);
            const passTxt = cr ? `${cr.passedCount || 0}/${cr.totalCount || (qq.testCases || []).length} 组用例通过` : '无评测结果';
            return `<span class="code-case-chip ${cr && Number(cr.passedCount) >= Number(cr.totalCount) ? 'ok' : 'bad'}">第 ${no} 题 · ${esc(codeLangLabel(qq.language))} · ${passTxt} · ${got}/${qq.score} 分</span>`;
          }).join('')}</div>` : '';
          const subPanel = hasSub ? `<div class="sub-grade-box">${subQs.map((qq) => {
            const no = questions.findIndex((x) => x.id === qq.id) + 1;
            const ans = s.answers && typeof s.answers[qq.id] === 'string' ? s.answers[qq.id] : '';
            const cur = s.questionScore && s.questionScore[qq.id] != null ? s.questionScore[qq.id] : '';
            return `<div class="sub-grade-item">
              <div class="flex justify-between gap8 wrap"><b>第 ${no} 题 · ${TYPE_LABEL[qq.type] || '主观题'}（${qq.score} 分）</b><span class="small muted">${esc(qq.title)}</span></div>
              <div class="sub-answer"><span class="small muted">学员作答</span><div class="hw-text">${ans ? esc(ans).replace(/\n/g, '<br/>') : '<span class="muted">未作答（记 0 分）</span>'}</div></div>
              ${qq.referenceAnswer ? `<div class="small muted" style="margin-top:4px">参考答案：${esc(qq.referenceAnswer)}</div>` : ''}
              <div class="inline-form" style="margin-top:8px">
                <label class="small muted">得分</label>
                <input class="input small" type="number" min="0" max="${qq.score}" step="0.5" value="${cur === '' ? '' : esc(cur)}" data-sub-score="${qq.id}" data-max="${qq.score}" style="width:90px" placeholder="0–${qq.score}" />
                <span class="small muted">/ ${qq.score} 分</span>
                <button class="btn small primary" data-save-grade="${s.id}" data-name="${esc(s.name)}">${s.pendingGrade ? '保存批改' : '更新批改'}</button>
              </div>
            </div>`;
          }).join('')}</div>` : '';
          return `<div class="exam-attempt-card" data-attempt-row="${s.id}">
            <div class="flex items-center justify-between gap8 wrap">
              <div class="flex items-center gap8 wrap">
                <span class="attempt-chip ${s.isBest ? 'best' : ''}">第 ${s.attemptNo} 次</span>
                ${s.isBest ? '<span class="tag teal">最高分</span>' : ''}
                <span class="small muted">${fmtDateTime(s.submittedAt)} 交卷${s.durationSec != null ? ` · 用时 ${fmtDurShort(s.durationSec)}` : ''}</span>
              </div>
              <div class="flex items-center gap8 wrap">
                ${s.switchCount > 0 ? `<span class="tag amber" title="考试期间离开页面 / 切屏次数">切屏 ${s.switchCount} 次</span>` : ''}
                ${scoreTag(s)}
              </div>
            </div>
            ${breakdown}${autoCodePanel}${subPanel}
          </div>`;
        };
        const subsHtml = userGroups.length ? `
          <div class="section-title" style="margin:4px 0 8px;font-size:15px">学员成绩 <span class="count">${userGroups.length} 人 · ${submissions.length} 次作答</span></div>
          <div class="exam-sub-list">${userGroups.map((list) => {
            const first = list[0];
            const best = list.find((x) => x.isBest) || list[0];
            return `<div class="grade-row" data-sub-row="${first.userId}">
              <div class="flex items-center justify-between gap8 wrap">
                <div class="person"><span class="av">${esc(initial(first.name))}</span><div><b>${esc(first.name)}</b><span>${esc(first.email || '')} · 共作答 ${list.length} 次</span></div></div>
                <div class="flex items-center gap8 wrap">
                  ${best ? `<span class="tag teal">最高 ${best.pendingGrade ? `自动判分 ${best.objectiveScore}` : best.score} 分</span>` : ''}
                  <button class="link-btn small" data-reset-user="${first.userId}" data-name="${esc(first.name)}" style="color:var(--red)">重置全部作答</button>
                </div>
              </div>
              <div class="exam-attempt-list">${list.map(renderAttempt).join('')}</div>
            </div>`;
          }).join('')}</div>` : `<div class="empty" style="padding:16px 0"><div class="big empty-mark" aria-hidden="true"></div>还没有学员交卷${exam.status === 'draft' ? '（考试尚未发布）' : ''}</div>`;
        const paperHtml = `
          <div class="section-title" style="margin:16px 0 8px;font-size:15px">试卷与标准答案 <span class="count">${questions.length}</span></div>
          <div class="q-list exam-paper">${questions.map((qq, i) => `
            <div class="q-card">
              <div class="q-head">
                <span class="q-no">${i + 1}</span>
                <span class="q-stem">${esc(qq.title)}</span>
                <span class="tag teal">${TYPE_LABEL[qq.type] || '题目'}</span>
                ${DIFFICULTY_LABEL[qq.difficulty] ? `<span class="difficulty-chip ${esc(qq.difficulty)}">${esc(DIFFICULTY_LABEL[qq.difficulty])}</span>` : ''}
                <span class="q-score">${qq.score} 分</span>
              </div>
              ${isAutoCode(qq)
                ? `<div class="exam-analysis"><b>自动评测：</b>${esc(codeLangLabel(qq.language))} · ${qq.testCases.length} 组测试用例 · 每组限时 ${qq.timeLimitMs || CODE_TIME_DEFAULT} ms · 内存 ${qq.memoryLimitMb || CODE_MEM_DEFAULT} MB</div>
                  <div class="teacher-code-cases">${qq.testCases.map((c, ci) => `<div class="teacher-code-case"><b>用例 ${ci + 1}</b><span class="small muted">输入</span><pre>${esc(c.input || '（空）')}</pre><span class="small muted">期望输出</span><pre>${esc(c.expectedOutput || '')}</pre></div>`).join('')}</div>
                  ${qq.referenceAnswer ? `<div class="sub-answer"><span class="small muted">参考答案</span><div class="hw-text">${esc(qq.referenceAnswer).replace(/\n/g, '<br/>')}</div></div>` : ''}`
                : (qq.type === 'subjective' || qq.type === 'code')
                  ? `<div class="sub-answer"><span class="small muted">参考答案</span><div class="hw-text">${qq.referenceAnswer ? esc(qq.referenceAnswer).replace(/\n/g, '<br/>') : '<span class="muted">未填写参考答案</span>'}</div></div>`
                  : (qq.type === 'fill' || qq.type === 'calc')
                    ? `<div class="exam-analysis"><b>参考答案：</b>${esc(questionAnswerText(qq))}</div>`
                  : `<div class="q-opts">${(qq.options || []).map((o, oi) => `<div class="q-opt readonly ${o.correct ? 'correct' : ''}">
                    <span class="letter">${LETTERS[oi] || oi + 1}</span><span class="grow">${esc(o.title)}</span>
                    ${o.correct ? '<span class="mark">正确答案</span>' : ''}
                  </div>`).join('')}</div>`}
              ${qq.analysis ? `<div class="exam-analysis"><b>解析：</b>${esc(qq.analysis)}</div>` : ''}
            </div>`).join('')}</div>`;
        const body = mask.querySelector('.modal-body');
        body.innerHTML = `${headHtml}${subsHtml}${paperHtml}`;
        const simBtn = $('#exam-similarity-btn', mask);
        if (simBtn) simBtn.addEventListener('click', async () => {
          simBtn.disabled = true; simBtn.textContent = '查重中…';
          try {
            const r = await api(`/api/teacher/exams/${examId}/similarity`);
            let panel = $('#exam-similarity-panel', body);
            if (!panel) { panel = document.createElement('div'); panel.id = 'exam-similarity-panel'; panel.className = 'exam-similarity-panel'; body.appendChild(panel); }
            panel.innerHTML = `<b style="font-family:var(--serif)">编程题代码相似度提示</b><p class="small muted">${esc(r.note || '')}</p>${(r.pairs || []).length ? `<div class="v4-list">${r.pairs.map((p) => `<div class="v4-item"><span class="tag ${p.similarity >= 90 ? 'red' : 'amber'}">${p.similarity}%</span><div class="grow"><b>${esc(p.a.name)} ↔ ${esc(p.b.name)}</b><div class="small muted">${esc(String(p.questionTitle || '').slice(0, 80))}</div></div></div>`).join('')}</div>` : '<div class="small muted">没有达到提示阈值的相似提交。</div>'}`;
            panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          } catch (e) { toast(e.message, 'error'); }
          simBtn.disabled = false; simBtn.textContent = '代码查重';
        });
        $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));
        $$('[data-reset-user]', mask).forEach((b) => b.addEventListener('click', async () => {
          if (!confirm(`确定重置 ${b.dataset.name} 的全部作答记录并允许其重新作答吗？所有作答成绩将被清除。`)) return;
          b.disabled = true;
          try {
            await api(`/api/teacher/exams/${examId}/reset`, { method: 'POST', body: { userId: Number(b.dataset.resetUser) } });
            toast(`已重置 ${b.dataset.name} 的全部作答记录，可重新作答`, 'ok');
            onDone();
            load();
          } catch (e) { toast(e.message, 'error'); b.disabled = false; }
        }));
        $$('[data-save-grade]', mask).forEach((btn) => btn.addEventListener('click', async () => {
          const row = btn.closest('[data-attempt-row]');
          const scores = {};
          let err = '';
          $$('[data-sub-score]', row).forEach((inp) => {
            const raw = inp.value.trim();
            const max = Number(inp.dataset.max);
            if (raw === '') { err = '请填写全部主观题得分'; return; }
            const v = Number(raw);
            if (!Number.isFinite(v) || v < 0 || v > max) { err = `得分需在 0–${max} 分之间`; return; }
            scores[inp.dataset.subScore] = v;
          });
          if (err) { toast(err, 'error'); return; }
          btn.disabled = true;
          try {
            const r = await api(`/api/teacher/exams/${examId}/grade`, { method: 'POST', body: { attemptId: Number(btn.dataset.saveGrade), scores } });
            toast(`已批改 ${btn.dataset.name} 第 ${r.attemptNo || 1} 次作答：总分 ${r.score} / ${r.totalScore} 分${r.passed ? ' · 及格' : ''}`, 'ok');
            onDone();
            load();
          } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
        }));
      } catch (e) {
        const body = mask.querySelector('.modal-body');
        if (body) body.innerHTML = `<div class="empty"><div class="big">!</div>${esc(e.message)}</div>`;
      }
    };
    load();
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
          <textarea class="input hw-input" id="hw-rubric" rows="3" maxlength="2000" placeholder="评分标准 / Rubric（选填）：例如 概念准确 40 分、推导完整 40 分、表达清晰 20 分；学员与 AI 批改都会参考" style="margin-top:8px"></textarea>
          <div class="hw-file-picker">
            <div class="flex justify-between items-center gap8 wrap">
              <div class="small" style="font-weight:600">作业附件（选填）</div>
              <span class="small muted">最多 3 个，单个 ≤10MB，合计 ≤20MB；支持 PDF / Office / 文本 / 压缩包 / 图片</span>
            </div>
            <label class="file-pick-btn"><span>＋ 选择文件</span><input class="hw-file-native" id="hw-files" type="file" multiple accept="${HW_ACCEPT}" /></label>
            <div class="file-pick-list" id="hw-file-list"></div>
          </div>
          <div class="small muted" style="margin-top:8px">发布后自动生成任务点「作业及格：标题」，学员提交并由老师批改达到及格线后自动完成；截止时间留空表示不限时。附件会随作业要求一起展示给学员下载。</div>
        </div>
        <div class="modal-foot"><button class="btn" data-close>取消</button><button class="btn primary" id="hw-create-confirm">发布作业</button></div>
      </div>`;
    document.body.appendChild(mask);
    state.modal = mask;
    mask.querySelector('.modal').addEventListener('click', (ev) => ev.stopPropagation());
    mask.addEventListener('click', (ev) => { if (ev.target === mask) closeModal(); });
    $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));
    const getHwFiles = wireHomeworkFiles($('#hw-files', mask), $('#hw-file-list', mask));
    $('#hw-create-confirm', mask).addEventListener('click', async () => {
      const title = $('#hw-title', mask).value.trim();
      if (!title) { toast('请输入作业标题', 'error'); return; }
      const files = getHwFiles();
      const fileErr = validateHomeworkFiles(files);
      if (fileErr) { toast(fileErr, 'error'); return; }
      const btn = $('#hw-create-confirm', mask);
      btn.disabled = true;
      try {
        const fields = {
          title,
          courseId: Number($('#hw-course', mask).value),
          passScore: Number($('#hw-pass', mask).value),
          deadline: $('#hw-deadline', mask).value || null,
          content: $('#hw-desc', mask).value.trim(),
          rubric: $('#hw-rubric', mask).value.trim(),
        };
        const body = files.length ? hwFormData(fields, files) : fields;
        const r = await api(`/api/teacher/classes/${classId}/homeworks`, { method: 'POST', body });
        const n = (r.homework.attachments || []).length;
        closeModal();
        toast(`作业「${r.homework.title}」已发布${n ? `（含 ${n} 个附件）` : ''}，任务点已自动加入`, 'ok');
        onDone();
      } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
    });
  }

  // v0.0.20 教师测验逐题分析弹窗：按最高分答卷统计每题正确率、选项分布与答错学员
  function openQuizAnalysis(quizId) {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    document.body.appendChild(mask);
    state.modal = mask;
    mask.addEventListener('click', (ev) => { if (ev.target === mask) closeModal(); });

    const load = async () => {
      mask.innerHTML = `
        <div class="modal wide" role="dialog" aria-modal="true" aria-label="测验逐题分析">
          <div class="modal-head"><h3>测验逐题分析</h3><button class="link-btn" data-close>关闭</button></div>
          <div class="modal-body"><div class="empty">加载中…</div></div>
        </div>`;
      mask.querySelector('.modal').addEventListener('click', (ev) => ev.stopPropagation());
      $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));
      try {
        const d = await api(`/api/teacher/quizzes/${quizId}/analysis`);
        const { quiz, summary, questions } = d;
        const ruleTxt = `${quiz.maxAttempts === 1 ? '仅 1 次作答' : quiz.maxAttempts === 0 ? '不限次数取最高' : `最多 ${quiz.maxAttempts} 次取最高`}${quiz.shuffleOptions ? ' · 选项乱序' : ''}`;
        const empty = !summary.submittedCount;
        const qHtml = (questions || []).map((qq, i) => {
          const level = qq.accuracy >= 80 ? 'green' : qq.accuracy >= 60 ? 'amber' : 'red';
          const isTextQ = qq.type === 'fill' || qq.type === 'calc';
          const opts = isTextQ ? '' : (qq.options || []).map((text, j) => {
            const count = (qq.optionCounts || [])[j] || 0;
            const pct = summary.submittedCount ? Math.round((count / summary.submittedCount) * 100) : 0;
            const ok = (qq.correctIndexes || []).includes(j);
            return `<div class="q-opt readonly quiz-analysis-opt ${ok ? 'correct' : ''}">
              <span class="letter">${LETTERS[j] || j + 1}</span>
              <span class="grow">${esc(text)}</span>
              ${ok ? '<span class="mark">正确答案</span>' : ''}
              <span class="quiz-analysis-count">${empty ? '—' : `<b>${count}</b> 人 · ${pct}%`}</span>
            </div>`;
          }).join('');
          const answerBlock = isTextQ
            ? `<div class="quiz-analysis-answer"><span class="small muted">正确答案</span><b>${esc(questionAnswerText(qq))}</b><span class="small muted">自动判分</span></div>`
            : `<div class="quiz-analysis-opts">${opts}</div>`;
          return `<section class="quiz-analysis-q">
            <div class="flex items-center justify-between gap8 wrap">
              <div class="flex items-center gap8 wrap"><span class="quiz-analysis-no">${i + 1}</span><span class="q-type-tag">${TYPE_LABEL[qq.type] || '题目'}</span>${qq.knowledgePoint ? `<span class="kp-chip">${esc(qq.knowledgePoint)}</span>` : ''}</div>
              <span class="tag ${empty ? 'grey' : level}">${empty ? '暂无作答' : `正确率 ${qq.accuracy}%`}</span>
            </div>
            <div class="quiz-analysis-stem">${esc(qq.stem)}</div>
            ${empty ? '' : `<div class="small muted quiz-analysis-sub">答对 ${qq.correctCount} 人 · 答错 ${qq.wrongCount} 人${qq.wrongStudents && qq.wrongStudents.length ? ` · 答错学员：${qq.wrongStudents.map(esc).join('、')}` : ' · 全部答对'}</div>`}
            ${answerBlock}
            ${qq.analysis ? `<div class="quiz-analysis-note"><span>解析</span>${esc(qq.analysis)}</div>` : ''}
          </section>`;
        }).join('');
        mask.querySelector('.modal-body').innerHTML = `
          <div class="quiz-analysis-head">
            <div class="flex items-center gap8 wrap" style="margin-bottom:6px">
              <b style="font-size:18px;font-family:var(--serif)">${esc(quiz.title)}</b>
              <span class="tag ${quiz.status === 'open' ? 'green' : 'grey'}">${quiz.status === 'open' ? '进行中' : '已结束'}</span>
            </div>
            <div class="small muted">${esc(quiz.className)} · ${esc(quiz.courseTitle || '未关联课程')} · ${quiz.questionCount} 题 · ${ruleTxt} · 及格线 ${quiz.passScore} 分</div>
            <div class="exam-facts" style="margin-top:14px">
              <div><span>已交卷</span><b>${summary.submittedCount}<small>/ ${summary.memberCount} 人</small></b></div>
              <div><span>累计作答</span><b>${summary.attemptCount}<small>次</small></b></div>
              <div><span>平均分</span><b>${summary.avgScore == null ? '—' : summary.avgScore}</b></div>
              <div><span>及格</span><b>${summary.passCount}<small>人</small></b></div>
            </div>
            <div class="small muted" style="margin-top:12px;line-height:1.75">按每位学员的最高分答卷统计；选择题展示选项占比（选择该项的学员数 / 已交卷学员数，多选题分别计入各选项），填空 / 计算题展示正确答案与答错名单。</div>
          </div>
          ${empty ? '<div class="card" style="margin-top:14px"><div class="empty"><div class="big empty-mark" aria-hidden="true"></div>还没有学员提交，先等大家作答后再看逐题分析</div></div>' : ''}
          <div class="quiz-analysis-list">${qHtml}</div>`;
      } catch (e) {
        mask.querySelector('.modal-body').innerHTML = `<div class="empty">${esc(e.message || '加载失败')}</div>`;
      }
    };
    load();
  }

  function openReminderModal(classId, clsName, targets, onDone) {
    const single = targets.length === 1;
    const first = targets[0] || { name: '学员', reasons: [] };
    const defaultMsg = single
      ? `老师提醒你关注「${clsName}」的学习情况：${(first.reasons || []).slice(0, 3).join('；') || '请及时查看并补齐未完成的课程任务'}。有困难可以随时找老师。`
      : '';
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-head"><h3>发送学情提醒${single ? ` · ${esc(first.name)}` : ` · ${targets.length} 名预警学员`}</h3><button class="link-btn" data-close>关闭</button></div>
        <div class="modal-body">
          <div class="small muted" style="margin-bottom:10px;line-height:1.65">${single ? '提醒会显示在学员工作台顶部，并同步给 AI 助手作为回答背景。' : `将向 ${targets.length} 名预警学员各发送一条提醒。留空会按每位学员的预警原因分别生成默认内容；填写后所有学员收到同一段话。`}</div>
          <textarea class="input reminder-input" id="reminder-message" rows="4" maxlength="300" placeholder="${single ? '写下想提醒学员的话（最多 300 字）' : '留空自动按每位学员的预警原因生成（最多 300 字）'}">${esc(defaultMsg)}</textarea>
        </div>
        <div class="modal-foot"><button class="btn" data-close>取消</button><button class="btn primary" id="reminder-send-btn">发送提醒</button></div>
      </div>`;
    document.body.appendChild(mask);
    state.modal = mask;
    mask.querySelector('.modal').addEventListener('click', (ev) => ev.stopPropagation());
    mask.addEventListener('click', (ev) => { if (ev.target === mask) closeModal(); });
    $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));
    $('#reminder-send-btn', mask).addEventListener('click', async (ev) => {
      const message = $('#reminder-message', mask).value.trim();
      if (message.length > 300) { toast('提醒内容最多 300 字', 'error'); return; }
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        const body = single ? { userIds: [Number(first.id)], message } : { allRisk: true, message };
        const r = await api(`/api/teacher/classes/${classId}/reminders`, { method: 'POST', body });
        closeModal();
        toast(`已向 ${r.sent} 名学员发送提醒`, 'ok');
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
          ${subs.length ? `<div class="batch-bar">
            <label class="check-inline"><input type="checkbox" id="hw-pick-all" /> <span>全选提交</span></label>
            <span class="small muted">统一评分</span>
            <input class="input small" id="hw-batch-score" type="number" min="0" max="100" placeholder="0–100 分" style="width:112px" aria-label="批量分数" />
            <input class="input small" id="hw-batch-comment" placeholder="统一评语（选填）" maxlength="500" style="flex:1;min-width:180px" aria-label="批量评语" />
            <button class="btn small primary" id="hw-batch-apply">批量批改</button>
          </div>` : ''}
          <div class="flex gap8 wrap" style="margin-bottom:10px"><a class="btn small" href="/api/teacher/homeworks/${hw.id}/submissions.zip" download="${esc(hw.title)}-提交附件.zip">打包下载全部附件</a></div>
          ${hw.content ? `<div class="hw-text" style="background:var(--paper);border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin-bottom:14px"><b class="small">作业要求：</b><br/>${esc(hw.content).replace(/\n/g, '<br/>')}</div>` : ''}
          ${hw.rubric ? `<div class="hw-text" style="background:var(--paper);border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin-bottom:14px"><b class="small">评分标准：</b><br/>${esc(hw.rubric).replace(/\n/g, '<br/>')}</div>` : ''}
          ${(hw.attachments || []).length ? `<div class="hw-files-block" style="margin-bottom:14px"><div class="small muted hw-files-label">老师附件（学员可见）</div>${fileChipsHtml(hw.attachments)}</div>` : ''}
          ${subs.length ? subs.map((s) => `
            <div class="grade-row" data-user="${s.userId}">
              <div class="flex items-center justify-between gap8 wrap">
                <div class="person"><input type="checkbox" class="hw-pick" data-pick-user="${s.userId}" ${s.graded ? '' : 'checked'} aria-label="选择 ${esc(s.name)}" /><span class="av">${esc(initial(s.name))}</span><div><b>${esc(s.name)}</b><span>${fmtDateTime(s.submittedAt)} 提交</span></div></div>
                ${s.graded ? `<span class="tag ${s.passed ? 'green' : 'red'}">${s.passed ? '已及格' : '未及格'} · ${s.score} 分</span>` : '<span class="tag amber">待批改</span>'}
              </div>
              <div class="hw-text grade-answer">${s.content ? esc(s.content).replace(/\n/g, '<br/>') : '<span class="small muted">未填写文字内容，仅提交附件。</span>'}</div>
              ${(s.attachments || []).length ? `<div class="hw-files-block"><div class="small muted hw-files-label">学员附件 · 点击下载</div>${fileChipsHtml(s.attachments)}</div>` : ''}
              <div class="inline-form" style="margin-top:8px">
                <input class="input small" data-grade-score type="number" min="0" max="100" placeholder="分数 0–100" value="${s.score != null ? s.score : ''}" style="width:110px" />
                <input class="input small" data-grade-comment placeholder="评语（选填）" value="${esc(s.comment || '')}" maxlength="500" style="flex:1;min-width:180px" />
                <button class="btn small primary" data-grade-save>${s.graded ? '更新批改' : '保存批改'}</button>
              </div>
              <div class="flex gap8 wrap" style="margin-top:6px"><button class="btn small" type="button" data-hw-history="${s.userId}">历史版本</button><button class="btn small" type="button" data-hw-ai="${s.userId}">AI 批改建议</button></div>
              <div data-hw-extra="${s.userId}"></div>
            </div>`).join('') : `<div class="empty"><div class="big empty-mark" aria-hidden="true"></div>还没有学员提交本次作业</div>`}
        </div>
        <div class="modal-foot"><button class="btn" data-close>关闭</button></div>
      </div>`;
    document.body.appendChild(mask);
    state.modal = mask;
    mask.querySelector('.modal').addEventListener('click', (ev) => ev.stopPropagation());
    mask.addEventListener('click', (ev) => { if (ev.target === mask) closeModal(); });
    $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));
    const pickBoxes = $$('.hw-pick', mask);
    const pickAll = $('#hw-pick-all', mask);
    if (pickAll) {
      const syncPickAll = () => {
        pickAll.checked = pickBoxes.length > 0 && pickBoxes.every((b) => b.checked);
        pickAll.indeterminate = !pickAll.checked && pickBoxes.some((b) => b.checked);
      };
      syncPickAll();
      pickBoxes.forEach((b) => b.addEventListener('change', syncPickAll));
      pickAll.addEventListener('change', () => { pickBoxes.forEach((b) => { b.checked = pickAll.checked; }); syncPickAll(); });
    }
    const batchBtn = $('#hw-batch-apply', mask);
    if (batchBtn) batchBtn.addEventListener('click', async () => {
      const ids = pickBoxes.filter((b) => b.checked).map((b) => Number(b.dataset.pickUser));
      if (!ids.length) { toast('请先勾选要批改的提交', 'error'); return; }
      const rawScore = $('#hw-batch-score', mask).value.trim();
      const score = Number(rawScore);
      if (rawScore === '' || !Number.isInteger(score) || score < 0 || score > 100) { toast('分数需为 0–100 的整数', 'error'); return; }
      const comment = $('#hw-batch-comment', mask).value.trim();
      if (!confirm(`确定把所选 ${ids.length} 份提交统一批改为 ${score} 分${comment ? '并填写统一评语' : ''}吗？`)) return;
      batchBtn.disabled = true;
      try {
        const r = await api(`/api/teacher/homeworks/${hw.id}/grade-batch`, { method: 'POST', body: { userIds: ids, score, comment } });
        closeModal();
        toast(`已批量批改 ${r.count} 份：${score} 分（${r.passed ? '及格，任务点完成' : '未及格'}）`, 'ok');
        onDone();
      } catch (e) { toast(e.message, 'error'); batchBtn.disabled = false; }
    });
    $$('.grade-row', mask).forEach((row) => {
      const extra = row.querySelector('[data-hw-extra]');
      const histBtn = row.querySelector('[data-hw-history]');
      if (histBtn) histBtn.addEventListener('click', async () => {
        histBtn.disabled = true;
        try {
          const r = await api(`/api/teacher/homeworks/${hw.id}/submissions/${histBtn.dataset.hwHistory}/history`);
          extra.innerHTML = `<div class="hw-history-box"><div class="small muted">提交历史（最近 ${r.history.length} 个版本）</div>${r.history.length ? r.history.map((h, i) => `<div class="hw-history-item"><b>${i === 0 ? '最新版本' : `第 ${r.history.length - i} 版`} · ${fmtDateTime(h.submittedAt)}</b><div class="small">${esc(h.content || '（无文字内容）').slice(0, 300).replace(/\n/g, '<br/>')}</div>${(h.attachments || []).length ? `<div class="small muted">附件：${h.attachments.map((f) => esc(f.name)).join('、')}</div>` : ''}</div>`).join('') : '<div class="small muted">暂无历史版本（首次提交或历史表启用前的提交）。</div>'}</div>`;
        } catch (e) { toast(e.message, 'error'); }
        histBtn.disabled = false;
      });
      const aiBtn = row.querySelector('[data-hw-ai]');
      if (aiBtn) aiBtn.addEventListener('click', async () => {
        aiBtn.disabled = true; aiBtn.textContent = 'AI 思考中…';
        try {
          const r = await api(`/api/teacher/homeworks/${hw.id}/ai-suggest`, { method: 'POST', body: { userId: Number(aiBtn.dataset.hwAi) } });
          const scoreInp = row.querySelector('[data-grade-score]'); const cmtInp = row.querySelector('[data-grade-comment]');
          if (scoreInp && r.score != null) scoreInp.value = r.score;
          if (cmtInp && r.comment) cmtInp.value = r.comment;
          extra.innerHTML = `<div class="small muted" style="margin-top:6px">已填入 AI 建议${r.model ? `（${esc(r.model)}）` : ''}，请核对后点击「保存批改」。</div>`;
        } catch (e) { toast(e.message, 'error'); }
        aiBtn.disabled = false; aiBtn.textContent = 'AI 批改建议';
      });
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
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-head"><h3>发起课堂投票</h3><button class="link-btn" data-close>关闭</button></div>
        <div class="modal-body">
          <input class="input small mb12" id="poll-question" placeholder="投票问题，例如：下面哪种写法更符合 Python 规范？" maxlength="200" style="width:100%" />
          <div class="poll-edit-opts">
            ${LETTERS.map((L, i) => `<div class="poll-opt-edit"><span class="letter">${L}</span><input class="input small" data-poll-opt="${i}" placeholder="选项 ${L}${i >= 2 ? '（可留空）' : ''}" maxlength="120" /></div>`).join('')}
          </div>
          <label class="check-line"><input type="checkbox" id="poll-anonymous" /><span><b>匿名投票</b> <span class="muted">— 只展示各选项票数与占比，不展示谁投了什么，也不显示「我的选择」</span></span></label>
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
        await api(`/api/teacher/classes/${classId}/polls`, { method: 'POST', body: { question, options, anonymous: $('#poll-anonymous', mask).checked } });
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
          ${role === 'teacher' ? `<div class="disc-tools"><button class="btn small" id="disc-pin">置顶</button><button class="btn small" id="disc-essence">设为精华</button><button class="link-btn" id="disc-delete" style="color:var(--red)">删除讨论</button></div>` : ''}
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
      const pinBtn = mask.querySelector('#disc-pin');
      if (pinBtn) pinBtn.textContent = disc.pinned ? '取消置顶' : '置顶';
      const essBtn = mask.querySelector('#disc-essence');
      if (essBtn) essBtn.textContent = disc.essence ? '取消精华' : '设为精华';
      const body = mask.querySelector('.modal-body');
      body.innerHTML = `
        <div class="disc-detail-head">
          ${disc.pinned ? '<span class="tag teal">置顶</span>' : ''}
          ${disc.essence ? '<span class="tag amber">精华</span>' : ''}
          <span class="tag ${disc.authorRole === 'teacher' ? 'teal' : 'grey'}">${disc.authorRole === 'teacher' ? '教师' : '学员'}</span>
          <span class="small muted">${esc(disc.authorName)} · ${fmtDateTime(disc.createdAt)} · ${disc.replies.length} 条回复</span>
          <button class="btn small disc-like-btn ${disc.liked ? 'liked' : ''}" id="disc-like-btn">${disc.liked ? '♥ 已赞' : '♡ 点赞'} ${disc.likeCount || 0}</button>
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
      const likeBtn = body.querySelector('#disc-like-btn');
      if (likeBtn) likeBtn.addEventListener('click', async () => {
        likeBtn.disabled = true;
        try {
          const r = await api(`/api/${role}/discussions/${discId}/like`, { method: 'POST' });
          toast(r.liked ? '已点赞' : '已取消点赞', 'ok');
          await renderDetail();
          onChanged();
        } catch (e) { toast(e.message, 'error'); likeBtn.disabled = false; }
      });
    };

    renderDetail().catch((e) => {
      const body = mask.querySelector('.modal-body');
      if (body) body.innerHTML = `<div class="empty"><div class="big">!</div>${esc(e.message)}</div>`;
    });

    const markBtn = async (body, okMsg) => {
      if (!disc) return;
      try {
        await api(`/api/teacher/discussions/${discId}/mark`, { method: 'POST', body });
        toast(okMsg, 'ok');
        await renderDetail();
        onChanged();
      } catch (e) { toast(e.message, 'error'); }
    };
    const pinBtn = mask.querySelector('#disc-pin');
    if (pinBtn) pinBtn.addEventListener('click', () => { if (!disc) return; markBtn({ pinned: !disc.pinned }, disc.pinned ? '已取消置顶' : '已置顶'); });
    const essBtn = mask.querySelector('#disc-essence');
    if (essBtn) essBtn.addEventListener('click', () => { if (!disc) return; markBtn({ essence: !disc.essence }, disc.essence ? '已取消精华' : '已设为精华'); });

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

  // v0.11.0 教师班级 AI 学习导师配置
  async function initTeacherAiTutorConfig(classId) {
    const form = $('#ai-tutor-config-form');
    if (!form) return;
    const tagEl = $('#ai-tutor-config-tag');
    const noteEl = $('#ai-tutor-save-note');
    const saveBtn = $('#ai-tutor-save-btn');
    const courseSel = $('#ai-tutor-course');
    const modeSel = $('#ai-tutor-mode');
    const enabledEl = $('#ai-tutor-enabled');
    const personaEl = $('#ai-tutor-persona');
    const promptEl = $('#ai-tutor-prompt');
    const welcomeEl = $('#ai-tutor-welcome');
    const startersEl = $('#ai-tutor-starters');
    const promptCount = $('#ai-tutor-prompt-count');
    let info = null;
    const syncCount = () => { if (promptCount && promptEl) promptCount.textContent = `${promptEl.value.length} / 800`; };
    const fill = (cfg) => {
      if (!cfg) return;
      enabledEl.checked = !!cfg.enabled;
      courseSel.value = cfg.courseId || 'deep-learning';
      modeSel.value = cfg.guidanceMode || 'socratic';
      personaEl.value = cfg.persona || '';
      promptEl.value = cfg.customPrompt || '';
      welcomeEl.value = cfg.welcomeMessage || '';
      startersEl.value = (cfg.starterQuestions || []).join('\n');
      syncCount();
      if (tagEl) {
        tagEl.textContent = !cfg.enabled ? '已停用' : (cfg.isDefault ? '默认推荐配置' : '已启用 · ' + (cfg.guidanceLabel || '引导式'));
        tagEl.className = `tag ${cfg.enabled ? 'teal' : 'grey'}`;
      }
      if (noteEl) noteEl.textContent = cfg.isDefault ? '当前使用推荐默认配置，保存后才会写入本班设置' : (cfg.updatedAt ? `上次保存：${fmtDateTime(cfg.updatedAt)}` : '配置已保存');
    };
    try {
      info = await api(`/api/teacher/classes/${classId}/ai-config`);
    } catch (e) {
      if (tagEl) tagEl.textContent = '加载失败';
      if (noteEl) noteEl.textContent = e.message || '加载 AI 导师配置失败';
      return;
    }
    if (courseSel && Array.isArray(info.courseOptions)) {
      courseSel.innerHTML = info.courseOptions.map((c) => `<option value="${esc(c.id)}">${esc(c.title)}${c.hasCustomGraph ? ` · ${c.nodeCount} 个知识点` : ' · 按课时递进'}</option>`).join('');
    }
    fill(info.config);
    promptEl.addEventListener('input', syncCount);
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (saveBtn) saveBtn.disabled = true;
      const starters = startersEl.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      if (starters.length > 4) { toast('推荐开场问题最多 4 条', 'error'); if (saveBtn) saveBtn.disabled = false; return; }
      try {
        const r = await api(`/api/teacher/classes/${classId}/ai-config`, {
          method: 'PUT',
          body: {
            enabled: enabledEl.checked,
            courseId: courseSel.value,
            guidanceMode: modeSel.value,
            persona: personaEl.value.trim(),
            customPrompt: promptEl.value.trim(),
            welcomeMessage: welcomeEl.value.trim(),
            starterQuestions: starters,
          },
        });
        fill(r.config);
        if (noteEl) noteEl.textContent = '已保存，本班学生打开 AI 助手后会看到新配置';
        toast('AI 导师配置已保存', 'ok');
      } catch (e) {
        toast(e.message || '保存失败', 'error');
      } finally {
        if (saveBtn) saveBtn.disabled = false;
      }
    });
    const resetBtn = $('#ai-tutor-reset-btn');
    if (resetBtn) resetBtn.addEventListener('click', () => {
      fill(info.defaults || info.config);
      if (noteEl) noteEl.textContent = '已填入推荐配置，点「保存 AI 导师配置」后生效';
    });
  }

  async function renderTeacherClass(id, params = new URLSearchParams()) {
    clearTimer();
    let d;
    let weakKps = [];
    try {
      const [classData, , weakData] = await Promise.all([
        api(`/api/teacher/classes/${id}`),
        api('/api/teacher/courses').then((r) => { state.allCourses = r.courses; }),
        api(`/api/teacher/classes/${id}/weak-kps`).catch(() => ({ knowledgePoints: [] })),
      ]);
      d = classData;
      weakKps = weakData.knowledgePoints || [];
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
    const rushes = d.rushes || [];
    const activeRush = rushes.find((r) => r.status === 'open');
    const pastRushes = rushes.filter((r) => r.status !== 'open').slice(0, 3);
    const groupSets = d.groupSets || [];
    const latestGroupSet = groupSets[0] || null;
    const discs = d.discussions || [];
    const exams = d.exams || [];
    const questionBank = d.questionBank || [];
    const bankCounts = d.questionBankCounts || {};
    const bankCountText = `单选 ${bankCounts.single || 0} · 多选 ${bankCounts.multiple || 0} · 判断 ${bankCounts.judge || 0} · 填空 ${bankCounts.fill || 0} · 计算 ${bankCounts.calc || 0} · 编程 ${bankCounts.code || 0}`;
    const anWeights = d.analytics.weights || { task: 40, signin: 30, progress: 30 };
    const weightHint = anWeights.exam
      ? `综合成绩 = 任务点 ${anWeights.task}% + 签到 ${anWeights.signin}% + 课程进度 ${anWeights.progress}% + 考试 ${anWeights.exam}%`
      : `综合成绩 = 任务点 ${anWeights.task}% + 签到 ${anWeights.signin}% + 课程进度 ${anWeights.progress}%`;
    const pendingHw = hws.reduce((a, z) => a + Math.max(0, Number(z.submittedCount || 0) - Number(z.gradedCount || 0)), 0);
    const pendingExam = exams.reduce((a, z) => a + Number(z.pendingGradeCount || 0), 0);
    const pendingTotal = pendingHw + pendingExam;
    const highRiskCount = d.members.filter((m) => m.risk === 'high').length;
    const kpTrendTag = (k) => {
      const delta = Number(k.delta || 0);
      if (k.trend === 'up') return `<span class="tag green">↑ 进步 +${delta}%</span>`;
      if (k.trend === 'down') return `<span class="tag amber">↓ 需加强 ${delta}%</span>`;
      if (k.trend === 'flat') return '<span class="tag grey">→ 持平</span>';
      return '<span class="tag grey">首次统计</span>';
    };
    const weakKpItem = (k) => `<div class="weak-kp-item">
      <div class="weak-kp-row"><b>${esc(k.name)}</b>${kpTrendTag(k)}</div>
      <div class="weak-kp-barline"><div class="bar"><i class="weak-kp-fill ${k.accuracy < 60 ? 'low' : k.accuracy < 80 ? 'mid' : 'high'}" style="width:${k.accuracy}%"></i></div><b>${k.accuracy}%</b></div>
      <div class="small muted">全班答对率 ${k.accuracy}% · 答错 ${k.wrong}/${k.total} 次 · ${k.wrongStudentCount} 人出错${(k.wrongStudents || []).length ? `（${(k.wrongStudents || []).slice(0, 3).map(esc).join('、')}${(k.wrongStudents || []).length > 3 ? ' 等' : ''}）` : ''}</div>
    </div>`;
    const weakCardHtml = `
      <div class="card weak-kp-card" id="weak-kp-card" data-panel-card="learn" data-panel-order="2" data-panel-section="weak">
        <div class="weak-kp-head">
          <div><div class="eyebrow">学情趋势</div><h2>薄弱知识点</h2><p class="small muted">按全班每人最高分答卷统计，答对率越低越优先补；按最近 10 次测评比较近 5 次走势。</p></div>
          ${weakKps.length ? `<span class="tag grey">${weakKps.length} 个知识点</span>` : ''}
        </div>
        ${weakKps.length ? `<div class="weak-kp-list">${weakKps.slice(0, 4).map(weakKpItem).join('')}</div>
          ${weakKps.length > 4 ? `<details class="weak-kp-more"><summary>查看另外 ${weakKps.length - 4} 个知识点</summary><div class="weak-kp-list">${weakKps.slice(4).map(weakKpItem).join('')}</div></details>` : ''}`
          : '<div class="empty weak-kp-empty"><div class="big empty-mark" aria-hidden="true"></div>完成随堂测验或正式考试后，这里会按知识点显示班级的薄弱项与走势</div>'}
      </div>`;

    appEl.innerHTML = `
    ${topbar()}
    <main class="page">
      <nav class="page-crumbs" aria-label="面包屑">
        <button type="button" class="crumb-link" id="back-home">教学工作台</button>
        <span class="crumb-sep">/</span>
        <span>班级管理</span>
        <span class="crumb-sep">/</span>
        <b>${esc(cls.name)}</b>
      </nav>
      <div class="hero">
        <div>
          <h1>${esc(cls.name)}</h1>
          <p class="sub">${esc(cls.term || '本学期')} · 班级码 <span class="code-chip">${esc(cls.inviteCode)}</span><span class="nowrap"> · ${memberTotal} 名学员</span><span class="nowrap"> · ${d.courses.length} 门课程</span><span class="nowrap"> · ${d.taskPoints.length} 个任务点</span></p>
        </div>
        <div class="hero-actions">
          <a class="btn primary" href="/#/screen/${cls.id}?key=${encodeURIComponent(cls.inviteCode)}" target="_blank" rel="noopener">课堂投屏 ↗</a>
          <button class="btn" id="teacher-recap-btn">生成课堂复盘</button>
          <button class="btn" id="ai-config-jump">AI 导师配置</button>
          <button class="btn" id="back-top">返回班级列表</button>
        </div>
      </div>
      <div class="class-overview" aria-label="班级概览与快捷入口">
        <a class="ov ov-link" href="#/teacher/class/${id}?tab=learn&sec=members"><span>班级学员</span><b>${memberTotal}<small>人</small></b><em>${d.courses.length} 门课程 · ${d.taskPoints.length} 个任务点</em></a>
        <div class="ov ${pendingTotal ? 'amber' : ''}">
          <span>待批改</span><b>${pendingTotal}<small>份</small></b>
          <em class="ov-inline-links">
            <a href="#/teacher/class/${id}?tab=teach&sec=homework">作业 ${pendingHw} →</a>
            <a href="#/teacher/class/${id}?tab=teach&sec=exam">考试 ${pendingExam} →</a>
          </em>
        </div>
        <a class="ov ov-link ${atRisk.length ? 'warn' : ''}" href="#/teacher/class/${id}?tab=learn&sec=warning"><span>需要关注</span><b>${atRisk.length}<small>人</small></b><em>重点关注 ${highRiskCount} 人<span class="ov-more"> · 其余 ${Math.max(0, atRisk.length - highRiskCount)} 人</span></em></a>
        <a class="ov ov-link" href="#/analysis?class=${id}"><span>任务点平均完成率</span><b>${an.avgTaskRate == null ? '—' : `${an.avgTaskRate}<small>%</small>`}</b><em>班级平均综合分 ${an.avgScore} 分 · 看学习分析</em></a>
      </div>
      <div class="workspace-tabs" role="tablist" aria-label="班级工作区">
        <button class="workspace-tab" data-workspace-tab="teach" role="tab" aria-selected="true"><b><span class="tab-no">1</span>教学与作业</b><span>课程、作业、测验与考试</span></button>
        <button class="workspace-tab" data-workspace-tab="interact" role="tab" aria-selected="false"><b><span class="tab-no">2</span>课堂互动</b><span>签到、投票、抢答与讨论</span></button>
        <button class="workspace-tab" data-workspace-tab="learn" role="tab" aria-selected="false"><b><span class="tab-no">3</span>学员与学情</b><span>成员、预警与班级动态</span></button>
      </div>
      <div class="class-panel" data-panel="teach" role="tabpanel"></div>
      <div class="class-panel hidden" data-panel="interact" role="tabpanel"></div>
      <div class="class-panel hidden" data-panel="learn" role="tabpanel"></div>
      <div class="grid-2" id="workspace-source">
        <section class="stack">
          <div class="card analytics-card" id="analytics-card" data-panel-card="learn" data-panel-order="1" data-panel-section="warning">
            <div class="card-head">
              <h2>学情预警</h2>
              <div class="flex items-center gap8 wrap">
                ${atRisk.length ? `<button class="btn small primary" id="remind-risk-btn">提醒预警学员（${atRisk.length}）</button>` : ''}
                <a class="btn small" href="#/analysis?class=${id}">学习分析 →</a>
              </div>
            </div>
            ${!atRisk.length ? `<div class="small muted" style="margin:-8px 0 16px">${weightHint}</div>` : ''}
            <div class="an-grid">
              <div><span>班级平均分</span><b>${an.avgScore}<small>分</small></b></div>
              <div><span>任务点完成率</span><b>${an.avgTaskRate == null ? '—' : `${an.avgTaskRate}<small>%</small>`}</b></div>
              <div><span>签到出勤率</span><b>${an.avgSigninRate == null ? '—' : `${an.avgSigninRate}<small>%</small>`}</b></div>
              <div><span>课程平均进度</span><b>${an.avgProgress == null ? '—' : `${an.avgProgress}<small>%</small>`}</b></div>
              <div><span>考试平均分</span><b>${an.avgExam == null ? '—' : `${an.avgExam}<small>分</small>`}</b></div>
            </div>
            ${atRisk.length ? `<div class="risk-list">${atRisk.map((m) => `
              <div class="risk-item ${m.risk}">
                <span class="tag ${m.risk === 'high' ? 'red' : 'amber'}">${m.risk === 'high' ? '重点关注' : '需要关注'}</span>
                <button type="button" class="member-name-btn" data-member-open="${m.id}">${esc(m.name)}</button>
                <span class="muted small grow">${(m.riskReasons || []).map(esc).join(' · ')}</span>
                <span class="small muted">综合分 ${m.score}</span>
                <button class="btn small" data-action="remind-student" data-uid="${m.id}" data-name="${esc(m.name)}">提醒</button>
              </div>`).join('')}</div>` : `<div class="risk-ok">✓ 当前没有需要预警的学员</div>`}
            ${(d.reminders || []).length ? `<div class="small muted mt8">最近提醒：${d.reminders.slice(0, 4).map((r) => `${esc(r.name)}（${r.readAt ? '已读' : '未读'}）`).join(' · ')}</div>` : ''}
            <div class="small muted mt8">预警规则：任务点 &lt; 50%、签到 &lt; 50%（至少 2 次签到）、课程进度 &lt; 30% 或零学习时长、已批改考试平均 &lt; 40 分为「重点关注」；任务点 &lt; 80%、签到 &lt; 70%、进度 &lt; 60%、考试平均 &lt; 60 分为「需要关注」。考试平均分按百分制折算，待批改考试暂不计入。<br/>${weightHint}</div>
          </div>

          <div class="card ai-tutor-config-card" id="ai-tutor-config-card" data-panel-card="learn" data-panel-order="1.5" data-panel-section="ai">
            <div class="card-head">
              <div>
                <div class="eyebrow">AI 学习导师</div>
                <h2>为本班配置 AI 带学方式</h2>
                <p class="small muted ai-tutor-config-lead">配置后，学生打开 AI 助手时会看到你的带学要求；AI 会先看班级知识图谱和他的掌握情况，再一步一步引导查漏补缺，而不是一口气灌完整章。</p>
              </div>
              <span class="tag grey" id="ai-tutor-config-tag">加载中…</span>
            </div>
            <form id="ai-tutor-config-form" class="ai-tutor-form">
              <div class="ai-tutor-form-grid">
                <label class="ai-tutor-field ai-tutor-switch">
                  <input type="checkbox" id="ai-tutor-enabled" />
                  <span><b>启用 AI 学习导师</b><em>关闭后学生仍可普通提问，但不再启用分步带学</em></span>
                </label>
                <label class="ai-tutor-field">
                  <span>带学课程</span>
                  <select id="ai-tutor-course" class="input small" aria-label="带学课程"><option value="deep-learning">深度学习核心课</option></select>
                </label>
                <label class="ai-tutor-field">
                  <span>带学方式</span>
                  <select id="ai-tutor-mode" class="input small" aria-label="带学方式">
                    <option value="socratic">引导式（推荐）· 先问后讲，一步步带</option>
                    <option value="explain">讲解式 · 先讲清楚，再提一个问题检查</option>
                    <option value="coach">训练式 · 先用小题诊断，再针对错因练</option>
                  </select>
                </label>
                <label class="ai-tutor-field">
                  <span>AI 老师的角色 / 口吻</span>
                  <input id="ai-tutor-persona" class="input small" maxlength="40" placeholder="例如：耐心的 AI 助教、严格的解题教练" />
                </label>
              </div>
              <label class="ai-tutor-field">
                <span>教学重点与补充要求 <em class="ai-tutor-count" id="ai-tutor-prompt-count">0 / 800</em></span>
                <textarea id="ai-tutor-prompt" class="input ai-tutor-textarea" maxlength="800" placeholder="例如：先检查反向传播和优化器；多举生活里的例子；每次只问一个问题，等学生回答后再继续；讲到公式时先给直觉。"></textarea>
              </label>
              <details class="ai-tutor-more">
                <summary>更多设置：欢迎语与推荐开场问题</summary>
                <div class="ai-tutor-more-body">
                  <label class="ai-tutor-field">
                    <span>欢迎语（显示在学生 AI 导师顶部）</span>
                    <textarea id="ai-tutor-welcome" class="input ai-tutor-textarea" maxlength="240" placeholder="留空将使用推荐欢迎语"></textarea>
                  </label>
                  <label class="ai-tutor-field">
                    <span>推荐开场问题 <em class="ai-tutor-count">每行一条，最多 4 条</em></span>
                    <textarea id="ai-tutor-starters" class="input ai-tutor-textarea" placeholder="例如：&#10;从「反向传播」开始，一步一步带我学&#10;先测测我现在哪里没掌握&#10;用一道小例题帮我理解优化器"></textarea>
                  </label>
                </div>
              </details>
              <div class="ai-tutor-form-actions">
                <button class="btn primary" type="submit" id="ai-tutor-save-btn">保存 AI 导师配置</button>
                <button class="btn" type="button" id="ai-tutor-reset-btn">恢复推荐配置</button>
                <span class="small muted" id="ai-tutor-save-note"></span>
              </div>
            </form>
          </div>

          ${weakCardHtml}

          <div class="card" id="member-card" data-panel-card="learn" data-panel-order="3" data-panel-section="members">
            <div class="card-head">
              <h2>班级学员 <span class="muted small" style="font-family:var(--sans)">${memberTotal}</span></h2>
              <button class="btn small primary" id="add-member-btn">＋ 添加学员</button>
            </div>
            ${d.members.length ? `<div class="table-scroll"><table class="table table-members">
              <thead><tr><th>学员</th><th>任务点</th><th>签到</th><th>考试</th><th>综合分</th><th>学情</th><th style="width:84px"></th></tr></thead>
              <tbody>${d.members.map((m) => {
                const pct = m.taskTotal ? Math.round((m.doneCount / m.taskTotal) * 100) : 0;
                const risk = m.risk || 'ok';
                return `<tr>
                  <td><div class="person"><span class="av">${esc(initial(m.name))}</span><div><button type="button" class="member-name-btn" data-member-open="${m.id}">${esc(m.name)}</button><span>${esc(m.email)}</span></div></div></td>
                  <td style="min-width:120px"><div class="bar-row"><div class="bar"><i style="width:${pct}%"></i></div><span class="pct">${m.doneCount}/${m.taskTotal}</span></div></td>
                  <td>${m.signinCount}${m.signinTotal ? `/${m.signinTotal}` : ''} 次</td>
                  <td>${m.examAvg == null ? (m.examPendingCount ? '<span class="tag amber">待批改</span>' : '<span class="muted">—</span>') : `<b>${m.examAvg}</b> 分${m.examPendingCount ? ' <span class="tag amber">+待批改</span>' : ''}`}</td>
                  <td><b style="font-family:var(--serif);font-size:17px">${m.score ?? 0}</b></td>
                  <td><span class="tag ${risk === 'high' ? 'red' : risk === 'medium' ? 'amber' : 'green'}" title="${esc((m.riskReasons || []).join('；'))}">${risk === 'high' ? '重点关注' : risk === 'medium' ? '需要关注' : '正常'}</span></td>
                  <td><button class="link-btn small" data-action="remove-member" data-uid="${m.id}" data-name="${esc(m.name)}" style="color:var(--red);white-space:nowrap">移除</button></td>
                </tr>`;
              }).join('')}</tbody>
            </table></div>` : `<div class="empty"><div class="big empty-mark" aria-hidden="true"></div>还没有学员，点击右上角「添加学员」</div>`}
          </div>

          <div class="card" id="course-bind-card" data-panel-card="teach" data-panel-order="1" data-panel-section="courses">
            <div class="card-head">
              <h2>课程与任务点</h2>
              <span class="hint">任务点 = 学员必须完成的学习目标</span>
            </div>
            ${d.courses.length ? d.courses.map((c) => `
              <div class="course-card" style="margin-bottom:14px">
                <div class="course-cover" style="height:124px">
                  ${c.coverUrl ? `<img src="${esc(c.coverUrl)}" alt="" class="course-cover-img" />` : ''}
                  <span class="t ${c.coverUrl ? 'as-fallback' : ''}">${esc(c.title)}</span>
                </div>
                <div class="course-body">
                  <div class="flex items-center justify-between gap8 wrap">
                    <span class="small muted">${c.hours.length} 个课时 · 共 ${fmtDurShort(c.hours.reduce((a, h) => a + Number(h.duration || 0), 0))}</span>
                    <div class="flex gap8">
                      <button class="btn small" data-action="add-tp" data-course="${c.id}" data-source="playedu_course" data-source-id="${c.id}">＋ 整门课完成</button>
                      <button class="btn small" data-action="remove-course" data-cid="${c.id}" data-title="${esc(c.title)}" style="color:var(--red)">移除课程</button>
                    </div>
                  </div>
                  ${c.taskPoints.length ? `<div class="tp-list">${c.taskPoints.map((t) => `<span class="tp-chip">${esc(t.title)} <button type="button" data-action="remove-tp" data-id="${t.id}" title="删除任务点" aria-label="删除任务点：${esc(t.title)}">×</button></span>`).join('')}</div>` : '<div class="small muted mt8">暂未设置任务点：点击某课时右侧「设为任务点」</div>'}
                  <ul class="hour-list">
                    ${c.hours.map((h, idx) => `<li>
                      <span class="ic">${idx + 1}</span>
                      <span class="name">${esc(h.title)}</span>
                      <span class="dur">${fmtDur(h.duration)}</span>
                      <button class="btn small" data-action="add-tp" data-course="${c.id}" data-source="playedu_hour" data-source-id="${h.id}">设为任务点</button>
                    </li>`).join('')}
                  </ul>
                </div>
              </div>`).join('') : `<div class="empty"><div class="big empty-mark" aria-hidden="true"></div>还没有绑定课程</div>`}
            ${available.length ? `<div class="inline-form mt16" style="padding-top:16px;border-top:1px dashed var(--line)">
              <select class="input small" id="course-select" style="flex:1;min-width:200px" aria-label="选择要加入班级的课程">
                ${available.map((c) => `<option value="${c.id}">${esc(c.title)}（${c.hours.length} 课时）</option>`).join('')}
              </select>
              <button class="btn primary small" id="add-course-btn">＋ 添加课程</button>
            </div>` : `<div class="small muted mt16" style="padding-top:16px;border-top:1px dashed var(--line)">课程库中的课程已全部加入本班。</div>`}
          </div>

          <div class="card" id="resources-card" data-panel-card="teach" data-panel-order="2" data-panel-section="resources">
            <div class="card-head"><h2>课程资料 <span class="muted small" style="font-family:var(--sans)">${(d.resources || []).length}</span></h2><span class="hint">PDF / Office / 文本 / 图片 · 在线预览</span></div>
            <form id="resource-form" class="inline-form v4-upload-form">
              <input class="input small" id="resource-title" maxlength="120" placeholder="资料标题（选填，默认用文件名）" style="flex:1;min-width:180px" />
              <label class="file-pick-btn resource-file-pick"><span>＋ 选择资料文件</span><input class="hw-file-native" id="resource-file" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp,.gif" aria-label="选择课程资料文件" /></label>
              <span class="res-file-name" id="resource-file-name">未选择文件</span>
              <button class="btn primary small" type="submit">上传资料</button>
            </form>
            <div class="small muted" style="margin:8px 0 12px">单文件 ≤ 10MB；上传后学员可在班级页在线预览或下载。</div>
            ${resourceItemsHtml(d.resources || [], { teacher: true })}
          </div>

          <div class="card" id="chat-card" data-panel-card="interact" data-panel-order="0.5" data-panel-section="chat">
            <div class="card-head"><h2>班级群聊 <span class="muted small" style="font-family:var(--sans)">消息 <span id="chat-count">${(d.chatMessages || []).length}</span></span></h2><span class="hint">老师与同学都在这里 · 每 3 秒自动刷新</span></div>
            ${chatPanelHtml({ classId: cls.id, messages: d.chatMessages || [], role: 'teacher' })}
          </div>

          <div class="card" id="notice-card" data-panel-card="interact" data-panel-order="0" data-panel-section="notice">
            <div class="card-head"><h2>课程通知 <span class="muted small" style="font-family:var(--sans)">${(d.announcements || []).length}</span></h2><span class="hint">发布后学员首页收到未读提醒</span></div>
            <form id="notice-form" class="stack">
              <input class="input small" id="notice-title" maxlength="100" placeholder="通知标题，例如：第 3 周停课通知" required />
              <textarea class="input hw-input" id="notice-content" rows="3" maxlength="3000" placeholder="通知内容（换行会保留）" required></textarea>
              <label class="v4-check"><input type="checkbox" id="notice-pinned" /> 置顶显示</label>
              <button class="btn primary small" type="submit">发布通知</button>
            </form>
            <div style="margin-top:14px">${announcementItemsHtml(d.announcements || [], { teacher: true })}</div>
          </div>

          <div class="card" id="live-card" data-panel-card="interact" data-panel-order="1" data-panel-section="live">
            <div class="card-head"><h2>直播课堂</h2><span class="hint">SRS 推流 · HLS 观看</span></div>
            ${d.live ? `
              <div class="v4-live-box">
                <div class="flex justify-between items-center gap8 wrap"><b>${esc(d.live.title)}</b><span class="tag amber"><span class="pulse inline"></span>直播中</span></div>
                <div class="small muted">打开 OBS 等推流软件，把下面的推流地址填入「服务器」即可开播；学员在班级页直接观看。</div>
                <div class="v4-live-row"><span>推流地址</span><code>${esc(d.live.pushUrl)}</code><button type="button" class="btn small" data-copy-text="${esc(d.live.pushUrl)}" data-copy-msg="推流地址已复制">复制</button></div>
                <div class="v4-live-row"><span>学生观看</span><code>${esc(state.links ? `${PUBLIC_LINK_BASE_FOR_UI}${d.live.id}` : '')}</code><button type="button" class="btn small" data-copy-text="${esc(`${PUBLIC_LINK_BASE_FOR_UI}${d.live.id}`)}" data-copy-msg="直播观看地址已复制">复制</button></div>
                <button class="btn small" id="end-live-btn" data-live-id="${d.live.id}">结束直播</button>
              </div>` : `
              <form id="live-form" class="stack">
                <input class="input small" id="live-title" maxlength="100" placeholder="直播标题，例如：第 4 周直播答疑" value="课堂直播" />
                <button class="btn primary small" type="submit">开始直播</button>
                <div class="small muted">开始后会生成 RTMP 推流地址与公开观看页面；学员班级页也会出现直播入口。</div>
              </form>`}
            ${(d.liveRooms || []).filter((r) => r.status !== 'active').length ? `<div class="v4-live-history"><div class="small muted mb8">最近直播</div>${(d.liveRooms || []).filter((r) => r.status !== 'active').slice(0, 4).map((r) => `<div class="v4-live-his-row"><span class="grow">${esc(r.title)}</span><span class="small muted">${fmtDateTime(r.createdAt)}</span><span class="tag grey">已结束</span></div>`).join('')}</div>` : ''}
            ${(d.liveRecordings || []).length ? `<div class="v4-live-history"><div class="small muted mb8">直播回放（录制完成）</div>${d.liveRecordings.slice(0, 8).map((r) => `<div class="v4-live-his-row"><span class="grow">${esc(r.title)}</span><span class="small muted">${fmtDateTime(r.createdAt)}${r.fileSize ? ` · ${(Number(r.fileSize) / 1024 / 1024).toFixed(1)} MB` : ''}</span><button type="button" class="btn small" data-replay-url="${esc(r.replayUrl)}" data-replay-title="${esc(r.title)}">回放</button></div>`).join('')}</div>` : '<div class="small muted" style="margin-top:6px">直播结束且录制完成后，回放会出现在这里（需先在 SRS 开启 DVR 录制）。</div>'}
          </div>

          <div class="card" id="quiz-card" data-panel-card="teach" data-panel-order="3" data-panel-section="quiz">
            <div class="card-head">
              <h2>随堂测验 <span class="muted small" style="font-family:var(--sans)">${d.quizzes.length}</span></h2>
              <button class="btn small primary" id="new-quiz-btn" ${d.courses.length ? '' : 'disabled title="请先为班级绑定课程"'}>＋ 新建随堂测验</button>
            </div>
            ${d.quizzes.length ? `<div class="quiz-list">${d.quizzes.map((z) => `
              <div class="quiz-row">
                <div class="quiz-ic">测</div>
                <div class="grow">
                  <div class="flex items-center gap8 wrap"><button type="button" class="row-title-link" data-action="quiz-analysis" data-id="${z.id}">${esc(z.title)}</button>${z.status === 'open' ? '<span class="tag green">进行中</span>' : '<span class="tag grey">已结束</span>'}${quizHasMixedTypes(z.typeCounts) ? '<span class="tag teal">多题型</span>' : ''}</div>
                  <div class="small muted">${esc(z.courseTitle || '未关联课程')} · ${z.questionCount} 题（${quizTypeSummary(z.typeCounts)}） · ${quizRuleText(z)} · 及格线 ${z.passScore} 分 · 已交卷 ${z.submittedCount}/${memberTotal}${z.attemptCount > z.submittedCount ? ` · 累计作答 ${z.attemptCount} 次` : ''}${z.avgScore != null ? ` · 平均 ${z.avgScore} 分` : ''} · 及格 ${z.passCount}/${memberTotal}</div>
                </div>
                <div class="flex gap8 wrap">
                  <button class="btn small" data-action="quiz-analysis" data-id="${z.id}">逐题分析</button>
                  <button class="btn small" data-action="toggle-quiz" data-id="${z.id}" data-status="${z.status === 'open' ? 'closed' : 'open'}">${z.status === 'open' ? '结束测验' : '重新开放'}</button>
                  ${z.submittedCount === 0 ? `<button class="link-btn small" data-action="delete-quiz" data-id="${z.id}" data-title="${esc(z.title)}" style="color:var(--red)">删除</button>` : ''}
                </div>
              </div>`).join('')}</div>` : `<div class="empty"><div class="big empty-mark" aria-hidden="true"></div>还没有随堂测验${d.courses.length ? '：点右上角「新建随堂测验」，支持单选 / 多选 / 判断 / 填空 / 计算与题库随机抽题' : '，请先为班级绑定课程'}</div>`}
          </div>

          <div class="card" id="question-bank-card" data-panel-card="teach" data-panel-order="4" data-panel-section="bank">
            <div class="card-head">
              <h2>班级题库 <span class="muted small" style="font-family:var(--sans)">${questionBank.length} 题 · ${bankCountText}</span></h2>
              <button class="btn small" id="new-question-btn">＋ 添加题目</button>
            </div>
            ${questionBank.length ? `<div class="bank-list">${questionBank.map((qq) => `
              <div class="bank-row">
                <span class="q-type-tag">${TYPE_LABEL[qq.type] || '单选题'}</span>
                <div class="grow">
                  <div class="bank-stem">${esc(qq.stem)}</div>
                  <div class="small muted bank-meta"><span class="difficulty-chip ${esc(qq.difficulty || 'medium')}">${esc(DIFFICULTY_LABEL[qq.difficulty] || '中等')}</span> ${qq.knowledgePoint ? `<span class="kp-chip">${esc(qq.knowledgePoint)}</span> ` : ''}${(qq.options || []).length ? `${qq.options.map((o, i) => `${LETTERS[i] || i + 1}. ${esc(o)}`).join('　')} · ` : ''}<b>答案 ${esc(questionAnswerText(qq))}</b>${qq.analysis ? ` · 解析：${esc(qq.analysis)}` : ''}</div>
                </div>
                <div class="flex gap8 wrap">
                  <button class="btn small" data-action="edit-question" data-id="${qq.id}">编辑</button>
                  <button class="link-btn small" data-action="delete-question" data-id="${qq.id}" style="color:var(--red)">删除</button>
                </div>
              </div>`).join('')}</div>` : `<div class="empty"><div class="big empty-mark" aria-hidden="true"></div>题库还是空的：可添加单选 / 多选 / 判断 / 填空 / 计算 / 编程题，正式考试可直接选题；单选、多选、判断、填空、计算题可被随堂测验随机抽题（编程题只用于正式考试）</div>`}
          </div>

          <div class="card" id="exam-card" data-panel-card="teach" data-panel-order="5" data-panel-section="exam">
            <div class="card-head">
              <h2>正式考试 <span class="muted small" style="font-family:var(--sans)">${exams.length} · SurveyKing 引擎</span></h2>
              <div class="flex items-center gap8 wrap">
                ${exams.length ? `<a class="btn small" href="/api/teacher/classes/${id}/exams-summary.csv" download>成绩汇总 CSV</a>` : ''}
                <button class="btn small primary" id="new-exam-btn" ${d.courses.length ? '' : 'disabled title="请先为班级绑定课程"'}>＋ 新建考试</button>
              </div>
            </div>
            ${exams.length ? `<div class="exam-list">${exams.map((z) => {
              const st = z.status === 'published' ? z.state : z.status;
              const tag = st === 'published' || st === 'open' ? '<span class="tag green">进行中</span>'
                : st === 'not_started' ? '<span class="tag teal">未开考</span>'
                : st === 'ended' ? '<span class="tag amber">已截止</span>'
                : st === 'closed' ? '<span class="tag grey">已结束</span>'
                : '<span class="tag amber">草稿</span>';
              return `<div class="exam-row">
                <div class="exam-ic">考</div>
                <div class="grow">
                  <div class="flex items-center gap8 wrap"><button type="button" class="row-title-link" data-action="grade-exam" data-id="${z.id}">${esc(z.title)}</button>${tag}${z.taskPointId ? '<span class="tag teal">任务点</span>' : ''}${z.maxAttempts !== 1 ? `<span class="tag grey">${z.maxAttempts === 0 ? '不限作答次数' : `最多作答 ${z.maxAttempts} 次`} · 取最高</span>` : ''}${z.shuffleOptions ? '<span class="tag grey">选项乱序</span>' : ''}${z.bankDrawCount ? `<span class="tag grey">题库抽题 ${z.bankDrawCount} 道</span>` : ''}${z.pendingGradeCount ? `<span class="tag amber">待批改 ${z.pendingGradeCount}</span>` : ''}${z.manualCount ? `<span class="tag grey">人工阅卷 ${z.manualCount}${z.manualCodeCount ? `（编程 ${z.manualCodeCount}）` : ''}</span>` : ''}${z.autoCodeCount ? `<span class="tag grey">编程自动评测 ${z.autoCodeCount}</span>` : ''}</div>
                  <div class="small muted">${esc(z.courseTitle || '未关联课程')} · ${z.questionCount} 题 · 总分 ${z.totalScore} / 及格 ${z.passScore} 分 · ${z.durationMin ? `限时 ${z.durationMin} 分钟` : '不限时'}${z.startAt ? ` · 开考 ${fmtDateTime(z.startAt)}` : ''}${z.endAt ? ` · 截止 ${fmtDateTime(z.endAt)}` : ''} · 已交 ${z.submittedCount}/${memberTotal}${z.avgScore != null ? ` · 最高分平均 ${z.avgScore} 分` : ''}${z.passedCount ? ` · 及格 ${z.passedCount} 人` : ''}${z.pendingGradeCount ? ` · 待批改 ${z.pendingGradeCount} 人` : ''}</div>
                </div>
                <div class="flex gap8 wrap">
                  ${z.status === 'draft' ? `<button class="btn small primary" data-action="publish-exam" data-id="${z.id}">发布考试</button>` : ''}
                  ${z.status === 'published' ? `<button class="btn small" data-action="close-exam" data-id="${z.id}">结束考试</button>` : ''}
                  ${z.status === 'closed' ? `<button class="btn small" data-action="publish-exam" data-id="${z.id}">重新发布</button>` : ''}
                  ${(!z.taskPointId && z.courseId) ? `<button class="btn small" data-action="add-exam-tp" data-id="${z.id}" data-course="${z.courseId}">设为任务点</button>` : ''}
                  <button class="btn small primary" data-action="grade-exam" data-id="${z.id}">成绩 / 试卷</button>
                  ${z.submittedCount === 0 ? `<button class="link-btn small" data-action="delete-exam" data-id="${z.id}" data-title="${esc(z.title)}" style="color:var(--red)">删除</button>` : ''}
                </div>
              </div>`;
            }).join('')}</div>` : `<div class="empty"><div class="big empty-mark" aria-hidden="true"></div>还没有正式考试${d.courses.length ? '：点右上角「新建考试」，试卷直接由 SurveyKing 引擎托管并自动判分' : '，请先为班级绑定课程'}</div>`}
          </div>

          <div class="card" id="homework-card" data-panel-card="teach" data-panel-order="2" data-panel-section="homework">
            <div class="card-head">
              <h2>作业 <span class="muted small" style="font-family:var(--sans)">${hws.length}</span></h2>
              <div class="flex items-center gap8 wrap">
                ${hws.length ? `<a class="btn small" href="/api/teacher/classes/${id}/homeworks/export.csv" download>成绩汇总 CSV</a>` : ''}
                <button class="btn small primary" id="new-hw-btn" ${d.courses.length ? '' : 'disabled title="请先为班级绑定课程"'}>＋ 发布作业</button>
              </div>
            </div>
            ${hws.length ? `<div class="hw-list">${hws.map((z) => `
              <div class="hw-row">
                <div class="hw-ic">作</div>
                <div class="grow">
                  <div class="flex items-center gap8 wrap"><button type="button" class="row-title-link" data-action="grade-hw" data-id="${z.id}">${esc(z.title)}</button>${z.status === 'open' ? (z.overdue ? '<span class="tag amber">已截止</span>' : '<span class="tag green">进行中</span>') : '<span class="tag grey">已结束</span>'}</div>
                  <div class="small muted">${esc(z.courseTitle || '未关联课程')} · ${z.deadline ? `截止 ${fmtDateTime(z.deadline)}` : '不限截止时间'} · 及格线 ${z.passScore} 分${(z.attachments && z.attachments.length) ? ` · 作业附件 ${z.attachments.length}` : ''} · 已交 ${z.submittedCount}/${memberTotal} · 已批改 ${z.gradedCount}${z.avgScore != null ? ` · 平均 ${z.avgScore} 分` : ''}${z.passCount ? ` · 及格 ${z.passCount} 人` : ''}</div>
                </div>
                <div class="flex gap8 wrap">
                  <button class="btn small primary" data-action="grade-hw" data-id="${z.id}">批改 / 查看</button>
                  <button class="btn small" data-action="toggle-hw" data-id="${z.id}" data-status="${z.status === 'open' ? 'closed' : 'open'}">${z.status === 'open' ? '结束作业' : '重新开放'}</button>
                  ${z.submittedCount === 0 ? `<button class="link-btn small" data-action="delete-hw" data-id="${z.id}" data-title="${esc(z.title)}" style="color:var(--red)">删除</button>` : ''}
                </div>
              </div>`).join('')}</div>` : `<div class="empty"><div class="big empty-mark" aria-hidden="true"></div>还没有发布作业${d.courses.length ? '：点右上角「发布作业」，学员提交后在线批改并计入任务点' : '，请先为班级绑定课程'}</div>`}
          </div>

          <div class="card" id="discussion-card" data-panel-card="interact" data-panel-order="5" data-panel-section="discussion">
            <div class="card-head">
              <h2>主题讨论 <span class="muted small" style="font-family:var(--sans)">${discs.length}</span></h2>
              <button class="btn small primary" id="new-disc-btn">＋ 发起讨论</button>
            </div>
            ${discussionListHtml(discs, '还没有主题讨论：点右上角「发起讨论」，学员和老师都可以发帖与回复', 'teacher')}
          </div>
        </section>

        <aside class="stack">
          <div class="card" id="teacher-poll-card" data-panel-card="interact" data-panel-order="2" data-panel-section="poll">
            <div class="card-head"><h2>课堂投票 <span class="muted small" style="font-family:var(--sans)">${polls.length}</span></h2><button class="btn small primary" id="new-poll-btn">＋ 发起投票</button></div>
            ${polls.length ? polls.map((p) => `
              <div class="poll-item">
                <div class="flex justify-between items-center gap8">
                  <b>${esc(p.question)}</b>
                  <div class="flex gap8">${p.anonymous ? '<span class="tag teal">匿名</span>' : ''}${p.status === 'open' ? '<span class="tag amber">进行中</span>' : '<span class="tag grey">已结束</span>'}</div>
                </div>
                ${pollResultsHtml(p)}
                <div class="flex justify-between items-center gap8" style="margin-top:6px">
                  <span class="small muted">共 ${p.totalVotes} 人投票${p.anonymous ? ' · 匿名' : ''}</span>
                  <div class="flex gap8">
                    <button class="btn small" data-action="toggle-poll" data-id="${p.id}" data-status="${p.status === 'open' ? 'closed' : 'open'}">${p.status === 'open' ? '结束投票' : '重新开放'}</button>
                    ${p.totalVotes === 0 ? `<button class="link-btn small" data-action="delete-poll" data-id="${p.id}" data-question="${esc(p.question)}" style="color:var(--red)">删除</button>` : ''}
                  </div>
                </div>
              </div>`).join('') : `<div class="empty"><div class="big empty-mark" aria-hidden="true"></div>还没有投票：点右上角「发起投票」，学员端实时投票并展示结果</div>`}
          </div>

          <div class="card rush-card" id="teacher-rush-card" data-panel-card="interact" data-panel-order="3" data-panel-section="rush">
            <div class="card-head"><h2>课堂抢答</h2><span class="hint">${activeRush ? '实时榜单 · 每 2 秒刷新' : '手快有奖 · 按提交顺序排名'}</span></div>
            ${activeRush ? `
              <div class="rush-live" id="rush-live" data-rush-id="${activeRush.id}">
                <div class="rush-question">${esc(activeRush.question)}</div>
                <div class="flex justify-between items-center small">
                  <span class="muted">已抢答 <b id="rush-count">${activeRush.respondedCount}</b> 人</span>
                  <span class="tag amber"><span class="pulse inline"></span>进行中</span>
                </div>
                <ol class="rush-board" id="rush-board">${rushBoardHtml(activeRush.responses)}</ol>
                <button class="btn small" id="close-rush" style="width:100%">结束抢答</button>
              </div>` : `
              <form id="rush-form" class="stack">
                <input class="input small" id="rush-question" placeholder="抢答题，例如：说出一个 Python 不可变类型" maxlength="240" />
                <button class="btn primary" type="submit">发起抢答</button>
              </form>`}
            ${pastRushes.length ? `<div class="rush-past">${pastRushes.map((r) => `
              <div class="rush-past-row"><span class="grow">${esc(r.question)}</span><span class="small muted">${r.respondedCount} 人</span>${r.respondedCount === 0 ? `<button class="link-btn small" data-action="delete-rush" data-id="${r.id}" style="color:var(--red)">删除</button>` : ''}</div>`).join('')}</div>` : ''}
          </div>

          <div class="card" id="signin-card" data-panel-card="interact" data-panel-order="1" data-panel-section="signin">
            <div class="card-head"><h2>课堂签到</h2><span class="hint">签到码 / 手势 / 定位 · 限时有效</span></div>
            ${active ? `
              <div class="signin-live" id="signin-live" data-signin-id="${active.id}" data-signin-mode="${active.mode || 'code'}">
                <div class="top"><span>${esc(active.title)} <span class="tag ${(active.mode || 'code') === 'code' ? 'grey' : 'teal'}">${signinModeText(active.mode)}</span></span><span>剩余 <b id="signin-countdown">--:--</b></span></div>
                ${(active.mode || 'code') === 'gesture' ? `
                <div class="signin-mode-box gesture-live">
                  ${gesturePadHtml(active.gesture || [], { large: true })}
                  <div class="signin-mode-tip"><b>手势签到</b><span>让学员照着投屏（或此图）在手机班级页依次连接相同的点位，至少 4 个点。</span></div>
                </div>` : (active.mode || 'code') === 'location' ? `
                <div class="signin-mode-box location-live">
                  <div class="loc-pin">⌖</div>
                  <div class="loc-text"><b>${esc(active.placeName || '课堂地点')}</b><span>学员需在 <b>${active.radiusM || 100} 米</b>范围内，打开班级页点击「定位签到」</span>${active.placeLat != null && active.placeLng != null ? `<span class="small muted">中心坐标 ${Number(active.placeLat).toFixed(5)}, ${Number(active.placeLng).toFixed(5)}</span>` : ''}</div>
                </div>` : `
                <div class="signin-main">
                  <div class="signin-code-block">
                    <div class="code-big" id="signin-code">${esc(active.code)}</div>
                    <div class="code-note">投屏签到码，或让学员用手机扫码直达签到</div>
                  </div>
                  ${active.qrDataUrl ? `<div class="signin-qr"><img src="${active.qrDataUrl}" alt="签到二维码" /><span>扫一扫 · 自动签到</span></div>` : ''}
                </div>`}
                <div class="attend">
                  <div class="flex justify-between"><span>已签到 <b id="attend-count">${active.signedCount}</b> / ${memberTotal} 人</span><span class="muted small" style="color:rgba(243,239,227,.6)">每 3 秒自动刷新</span></div>
                  <div class="names mt8" id="attend-names">${attendNamesHtml(active.records)}</div>
                </div>
                <div class="actions">
                  <button class="btn warm" id="pick-btn" style="flex:1">随机选人</button>
                  <button class="btn" id="remind-absent-btn" style="flex:1">提醒未签到</button>
                  <button class="btn" id="close-signin" style="flex:1">结束签到</button>
                </div>
              </div>` : `
              <form id="signin-form" class="stack">
                <div class="inline-form">
                  <input class="input small" id="signin-title" placeholder="签到标题，例如：第 3 周课堂签到" style="flex:1;min-width:140px" value="课堂签到" />
                  <select class="input small" id="signin-mode" style="width:128px" aria-label="签到方式">
                    <option value="code">数字签到码</option>
                    <option value="gesture">手势签到</option>
                    <option value="location">定位签到</option>
                  </select>
                  <select class="input small" id="signin-duration" style="width:104px" aria-label="签到时长">
                    <option value="5">5 分钟</option><option value="10">10 分钟</option><option value="15">15 分钟</option><option value="30">30 分钟</option>
                  </select>
                </div>
                <div class="signin-mode-panel" data-signin-panel="gesture" hidden>
                  <div class="small muted">依次点击 3×3 九宫格点位（至少 4 个），上课时学员照着投屏在手机班级页绘出同一手势。</div>
                  <div class="gesture-builder">
                    <div id="signin-gesture-pad"></div>
                    <div class="gesture-side">
                      <div class="small muted" id="signin-gesture-hint">已连接 0 个点（至少 4 个）</div>
                      <button type="button" class="btn small" id="signin-gesture-random">随机点序</button>
                      <button type="button" class="btn small" id="signin-gesture-reset">重绘</button>
                    </div>
                  </div>
                </div>
                <div class="signin-mode-panel" data-signin-panel="location" hidden>
                  <div class="inline-form">
                    <input class="input small" id="signin-place-name" placeholder="地点名，例如：第三教学楼 302" style="flex:1;min-width:150px" value="课堂地点" aria-label="签到地点" />
                    <input class="input small" id="signin-radius" type="number" min="20" max="5000" step="10" value="100" style="width:92px" aria-label="签到半径（米）" />
                    <span class="small muted">米范围内</span>
                  </div>
                  <div class="inline-form">
                    <input class="input small" id="signin-lat" placeholder="纬度，例如 23.6690" style="flex:1" aria-label="纬度" />
                    <input class="input small" id="signin-lng" placeholder="经度，例如 116.6360" style="flex:1" aria-label="经度" />
                    <button type="button" class="btn small" id="signin-locate-btn">使用我当前的位置</button>
                  </div>
                  <div class="small muted">学员需在范围内打开班级页点击「定位签到」；请允许浏览器获取位置，或手动填写经纬度。</div>
                </div>
                <button class="btn primary" type="submit" style="width:100%">发起课堂签到</button>
                ${latest ? `<div class="small muted">上次签到：${esc(latest.title)} · ${signinModeText(latest.mode)} · ${fmtDateTime(latest.created_at)} · 出勤 ${latest.signedCount}/${memberTotal}</div>` : ''}
              </form>`}
            ${pickNames ? `<div class="pick-result"><div class="small muted">随机选人结果</div><div class="name">${pickNames.map(esc).join('、')}</div><div class="note">已记录到学情事件</div></div>` : ''}
            ${d.signins.length ? `<div style="margin-top:14px;padding-top:12px;border-top:1px dashed var(--line)">
              <div class="small muted mb8">签到记录</div>
              <table class="table signin-history">
                <thead><tr><th>签到</th><th>方式</th><th>时间</th><th>出勤</th></tr></thead>
                <tbody>${d.signins.map((s) => `<tr><td>${esc(s.title)} <span class="code-chip">${esc(s.code)}</span></td><td><span class="tag ${(s.mode || 'code') === 'code' ? 'grey' : 'teal'}">${signinModeText(s.mode)}</span></td><td class="muted">${fmtDateTime(s.created_at)}</td><td>${s.signedCount}/${memberTotal}${s.active ? ' <span class="tag amber">进行中</span>' : ''}</td></tr>`).join('')}</tbody>
              </table>
            </div>` : ''}
          </div>

          <div class="card" id="group-card" data-panel-card="interact" data-panel-order="4" data-panel-section="group">
            <div class="card-head"><h2>随机分组</h2><span class="hint">平衡分配 · 可重抽</span></div>
            <form id="group-form" class="stack">
              <div class="inline-form">
                <select class="input small" id="group-mode" style="width:130px" aria-label="分组方式">
                  <option value="count">按组数分</option>
                  <option value="size">按每组人数</option>
                </select>
                <input class="input small" id="group-value" type="number" min="2" max="20" value="2" style="width:86px" aria-label="分组数量" />
                <button class="btn primary small" type="submit" style="flex:1">随机分组</button>
              </div>
              <div class="small muted" id="group-hint">按组数：2–20 组且不超过学员人数；组间人数差不超过 1。</div>
            </form>
            ${latestGroupSet ? `
              <div class="group-result">
                <div class="flex justify-between items-center gap8 wrap"><b>${esc(latestGroupSet.title)}</b><span class="small muted">${fmtDateTime(latestGroupSet.createdAt)} · ${latestGroupSet.memberCount} 人 / ${latestGroupSet.groupCount} 组</span></div>
                <div class="group-grid">${latestGroupSet.groups.map((g) => `
                  <div class="group-card">
                    <div class="group-title"><span>${esc(g.name)}</span><span class="small muted">${(g.members || []).length} 人</span></div>
                    <div class="group-members">${(g.members || []).map((m) => `<span class="group-chip">${esc(m.name)}</span>`).join('')}</div>
                  </div>`).join('')}</div>
              </div>` : `<div class="empty" style="padding:18px 10px"><div class="big empty-mark" aria-hidden="true"></div>还没有分组，设置组数后点「随机分组」</div>`}
            ${groupSets.length > 1 ? `<div class="group-history">
              <div class="small muted mb8">分组记录（最近 ${groupSets.length} 次）</div>
              ${groupSets.map((gs) => `<div class="rush-past-row"><span class="grow">${esc(gs.title)}</span><span class="small muted">${fmtDateTime(gs.createdAt)} · ${gs.memberCount} 人</span><button class="link-btn small" data-action="delete-group" data-id="${gs.id}" style="color:var(--red)">删除</button></div>`).join('')}
            </div>` : ''}
          </div>

          <div class="card" id="feed-card" data-panel-card="learn" data-panel-order="4" data-panel-section="feed">
            <div class="card-head"><h2>学情动态</h2><span class="hint">最近 12 条</span></div>
            ${feedHtml(d.events.slice(0, 12))}
          </div>
        </aside>
      </div>

          <div class="card" id="teacher-whiteboard-card" data-panel-card="interact" data-panel-order="5" data-panel-section="whiteboard">
            <div class="card-head"><h2>课堂白板</h2><span class="hint">全班共享 · 可画可清空</span></div>
            <div data-ce-whiteboard></div>
          </div>
          <div class="card" id="teacher-competition-card" data-panel-card="interact" data-panel-order="6" data-panel-section="competition">
            <div class="card-head"><h2>知识竞赛</h2><span class="hint">倒计时 · 计分 · 实时排行榜</span></div>
            <div data-ce-competition></div>
          </div>
          <div class="card" id="teacher-breakout-card" data-panel-card="interact" data-panel-order="7" data-panel-section="breakout">
            <div class="card-head"><h2>分组讨论</h2><span class="hint">按最近随机分组开小组 · 监控与回复</span></div>
            <div data-ce-breakout></div>
          </div>
          <div class="card" id="teacher-hand-card" data-panel-card="interact" data-panel-order="8" data-panel-section="hand">
            <div class="card-head"><h2>举手队列</h2><span class="hint">学员举手后实时出现</span></div>
            <div data-ce-hands></div>
          </div>
    </main>`;

    mountPanelCards();
    mountClassroomExtras(appEl, { classId: Number(id), role: 'teacher', api, toast, quizzes: d.quizzes || [] });
    const teacherSections = {
      teach: {
        ariaLabel: '教学与作业分区', default: 'courses',
        sections: [
          { key: 'courses', label: '课程与任务点' },
          { key: 'resources', label: '课程资料', count: (d.resources || []).length },
          { key: 'homework', label: '作业', count: hws.length },
          { key: 'quiz', label: '随堂测验', count: d.quizzes.length },
          { key: 'bank', label: '班级题库', count: questionBank.length },
          { key: 'exam', label: '正式考试', count: exams.length },
        ],
      },
      interact: {
        ariaLabel: '课堂互动分区', default: 'signin',
        sections: [
          { key: 'signin', label: '课堂签到', dot: !!active },
          { key: 'notice', label: '课程通知', count: (d.announcements || []).length },
          { key: 'chat', label: '班级群聊' },
          { key: 'live', label: '直播课堂', dot: !!d.live },
          { key: 'poll', label: '课堂投票', count: polls.length },
          { key: 'rush', label: '课堂抢答', count: rushes.length, dot: !!activeRush },
          { key: 'group', label: '随机分组', count: groupSets.length },
          { key: 'discussion', label: '主题讨论', count: discs.length },
          { key: 'whiteboard', label: '课堂白板' },
          { key: 'competition', label: '知识竞赛' },
          { key: 'breakout', label: '分组讨论' },
          { key: 'hand', label: '举手队列' },
        ],
      },
      learn: {
        ariaLabel: '学员与学情分区', default: 'warning',
        sections: [
          { key: 'warning', label: '学情预警', count: atRisk.length || null },
          { key: 'ai', label: 'AI 学习导师' },
          { key: 'weak', label: '薄弱知识点', count: weakKps.length || null },
          { key: 'members', label: '学员名单', count: memberTotal },
          { key: 'feed', label: '学情动态' },
        ],
      },
    };
    const teacherFocusMap = {
      ai: ['learn', 'ai'], signin: ['interact', 'signin'], quiz: ['teach', 'quiz'], homework: ['teach', 'homework'],
      course: ['teach', 'courses'], resources: ['teach', 'resources'], notice: ['interact', 'notice'], chat: ['interact', 'chat'],
      discussion: ['interact', 'discussion'], member: ['learn', 'members'], analytics: ['learn', 'warning'], live: ['interact', 'live'],
      poll: ['interact', 'poll'], rush: ['interact', 'rush'], group: ['interact', 'group'], whiteboard: ['interact', 'whiteboard'], competition: ['interact', 'competition'], breakout: ['interact', 'breakout'], hand: ['interact', 'hand'], exam: ['teach', 'exam'],
      bank: ['teach', 'bank'], weak: ['learn', 'weak'], feed: ['learn', 'feed'],
    };
    const tabStorageKey = 'xt-tab-teacher-' + id;
    const focusKey = String(params.get('focus') || '');
    let requestedTab = String(params.get('tab') || '');
    let requestedSection = String(params.get('sec') || '');
    if (focusKey && teacherFocusMap[focusKey]) {
      [requestedTab, requestedSection] = teacherFocusMap[focusKey];
    } else if (!requestedTab && requestedSection) {
      requestedTab = Object.keys(teacherSections).find((tab) => teacherSections[tab].sections.some((s) => s.key === requestedSection)) || '';
    }
    mountPanelSections(teacherSections);
    const teacherWs = setupWorkspaceTabs(tabStorageKey, 'teach', {
      sections: teacherSections,
      requestedTab,
      requestedSection,
      syncHash: true,
      baseHash: `#/teacher/class/${id}`,
    });
    initTeacherAiTutorConfig(id);
    const aiConfigJump = $('#ai-config-jump');
    if (aiConfigJump) aiConfigJump.addEventListener('click', () => {
      const tab = $('.workspace-tab[data-workspace-tab="learn"]');
      if (tab) tab.click();
      if (teacherWs) teacherWs.activateSection('learn', 'ai', { scrollSection: false });
      setTimeout(() => { const c = $('#ai-tutor-config-card'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 120);
    });
    const openMemberDetail = (uid) => {
      const m = d.members.find((x) => Number(x.id) === Number(uid));
      if (!m) return;
      closeModal();
      const risk = m.risk || 'ok';
      const riskLabel = risk === 'high' ? '重点关注' : risk === 'medium' ? '需要关注' : '正常';
      const riskClass = risk === 'high' ? 'red' : risk === 'medium' ? 'amber' : 'green';
      const pct = m.taskTotal ? Math.round((m.doneCount / m.taskTotal) * 100) : 0;
      const canRemind = atRisk.some((x) => Number(x.id) === Number(m.id));
      const mask = document.createElement('div');
      mask.className = 'modal-mask';
      mask.innerHTML = `<div class="modal member-sheet" role="dialog" aria-modal="true" aria-label="${esc(m.name)} 的学情详情">
        <div class="modal-head"><div><div class="eyebrow">学员学情 · ${esc(m.email || '')}</div><h3>${esc(m.name)}</h3></div><button class="link-btn" data-close>关闭</button></div>
        <div class="modal-body">
          <div class="member-sheet-grid">
            <div><span>综合分</span><b>${m.score ?? 0}</b></div>
            <div><span>任务点</span><b>${m.doneCount}/${m.taskTotal}</b><i><i style="width:${pct}%"></i></i></div>
            <div><span>签到</span><b>${m.signinCount}${m.signinTotal ? `/${m.signinTotal}` : ''}</b></div>
            <div><span>考试均分</span><b>${m.examAvg == null ? '—' : m.examAvg}</b></div>
          </div>
          <div class="member-sheet-block"><b>学情判断</b><p><span class="tag ${riskClass}">${riskLabel}</span> ${(m.riskReasons || []).length ? esc(m.riskReasons.join('；')) : '目前各项学习指标正常'}</p></div>
          <div class="member-sheet-block"><b>下一步</b><p>${canRemind ? '可以先发送一条学情提醒，再结合学习分析看薄弱知识点。' : '学习状态正常，可查看学习分析了解知识掌握情况。'}</p></div>
        </div>
        <div class="modal-foot">
          <a class="btn" id="member-sheet-analysis" href="#/analysis?class=${id}">查看学习分析 →</a>
          ${canRemind ? `<button type="button" class="btn primary" id="member-sheet-remind">提醒这位学员</button>` : ''}
        </div>
      </div>`;
      document.body.appendChild(mask);
      state.modal = mask;
      mask.querySelector('.modal').addEventListener('click', (ev) => ev.stopPropagation());
      mask.addEventListener('click', (ev) => { if (ev.target === mask) closeModal(); });
      $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));
      const analysisLink = $('#member-sheet-analysis', mask);
      if (analysisLink) analysisLink.addEventListener('click', () => closeModal());
      const remindBtn = $('#member-sheet-remind', mask);
      if (remindBtn) remindBtn.addEventListener('click', () => {
        closeModal();
        openReminderModal(Number(id), cls.name, [{ id: m.id, name: m.name, reasons: m.riskReasons || [] }], () => renderTeacherClass(id));
      });
    };
    $$('[data-member-open]').forEach((b) => b.addEventListener('click', () => openMemberDetail(Number(b.dataset.memberOpen))));
    if (focusKey) {
      const targets = {
        ai: ['#ai-tutor-config-card', ''],
        signin: ['#signin-card', '#signin-title'],
        quiz: ['#quiz-card', '#new-quiz-btn'],
        homework: ['#homework-card', '#new-hw-btn'],
        course: ['#course-bind-card', '#course-select'],
        resources: ['#resources-card', '#resource-file'],
        notice: ['#notice-card', '#notice-title'],
        chat: ['#chat-card', '#chat-input'],
        discussion: ['#discussion-card', '#new-disc-btn'],
        member: ['#member-card', '#add-member-btn'],
        analytics: ['#analytics-card', ''],
        exam: ['#exam-card', '#new-exam-btn'],
        bank: ['#question-bank-card', '#new-question-btn'],
        weak: ['#weak-kp-card', ''],
        live: ['#live-card', ''],
        poll: ['#teacher-poll-card', '#new-poll-btn'],
        rush: ['#teacher-rush-card', ''],
        group: ['#group-card', ''],
        feed: ['#feed-card', ''],
      };
      const pair = targets[focusKey];
      if (pair) {
        const target = $(pair[0]);
        if (target) {
          const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          setTimeout(() => {
            target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
            const focusEl = pair[1] ? $(pair[1]) : null;
            if (focusEl) {
              if (focusEl.disabled) toast(focusEl.getAttribute('title') || '请先完成前置操作', 'error');
              else setTimeout(() => focusEl.focus({ preventScroll: true }), reduce ? 0 : 320);
            }
          }, 60);
        }
      }
      stripHashParam('focus');
    }
    bindTopbar();
    if (v12) v12.afterTeacherClass(Number(id));
    mountChat({ classId: Number(id), initialMessages: d.chatMessages || [], initialLatestId: d.chatLatestId || 0 });
    $('#back-home').addEventListener('click', () => { location.hash = '#/teacher'; });
    $('#back-top').addEventListener('click', () => { location.hash = '#/teacher'; });

    // v0.4.0 课程资料上传 / 删除
    const resourceForm = $('#resource-form');
    const resFileInput = $('#resource-file');
    if (resFileInput) resFileInput.addEventListener('change', () => {
      const f = resFileInput.files && resFileInput.files[0];
      const nameEl = $('#resource-file-name');
      if (nameEl) nameEl.textContent = f ? `${f.name} · ${(f.size / 1024 / 1024).toFixed(2)} MB` : '未选择文件';
    });
    if (resourceForm) resourceForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fileInput = $('#resource-file');
      const file = fileInput && fileInput.files && fileInput.files[0];
      if (!file) { toast('请选择要上传的资料文件', 'error'); return; }
      if (file.size > 10 * 1024 * 1024) { toast('单个资料不能超过 10MB，请压缩后再上传', 'error'); return; }
      const btn = resourceForm.querySelector('button[type=submit]');
      if (btn) { btn.disabled = true; btn.textContent = '上传中…'; }
      try {
        const fd = new FormData();
        fd.append('file', file);
        const titleInput = $('#resource-title');
        if (titleInput && titleInput.value.trim()) fd.append('title', titleInput.value.trim());
        const ur = await apiUploadRetry(`/api/teacher/classes/${id}/resources`, fd);
        const ix = ur && ur.index;
        toast(ix && ix.ok ? `课程资料已上传，并已抽取 ${ix.chars} 字供 AI 检索` : `课程资料已上传${ix && ix.error ? `；未建立检索索引：${ix.error}` : ''}`, ix && ix.ok ? 'ok' : '');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); if (btn) { btn.disabled = false; btn.textContent = '上传资料'; } }
    });
    $$('[data-del-resource]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm(`确定删除资料「${b.dataset.name}」吗？`)) return;
      b.disabled = true;
      try {
        await api(`/api/teacher/resources/${b.dataset.delResource}`, { method: 'DELETE' });
        toast('资料已删除', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); b.disabled = false; }
    }));
    $$('[data-resource-reindex]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true; const old = b.textContent; b.textContent = '索引中…';
      try {
        const r = await api(`/api/teacher/resources/${b.dataset.resourceReindex}`, { method: 'POST' });
        toast(r.index && r.index.ok ? `索引完成：抽取 ${r.index.chars} 字，可供 AI 导师检索` : `未建立索引：${r.index && r.index.error || '未知原因'}`, r.index && r.index.ok ? 'ok' : 'error');
      } catch (e) { toast(e.message, 'error'); }
      b.disabled = false; b.textContent = old;
    }));

    // v0.4.0 课程通知发布 / 删除
    const noticeForm = $('#notice-form');
    if (noticeForm) noticeForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const btn = noticeForm.querySelector('button[type=submit]');
      if (btn) btn.disabled = true;
      try {
        await api(`/api/teacher/classes/${id}/announcements`, {
          method: 'POST',
          body: { title: $('#notice-title').value.trim(), content: $('#notice-content').value.trim(), pinned: $('#notice-pinned').checked },
        });
        toast('课程通知已发布', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); if (btn) btn.disabled = false; }
    });
    $$('[data-del-announcement]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('确定删除这条课程通知吗？')) return;
      b.disabled = true;
      try {
        await api(`/api/teacher/announcements/${b.dataset.delAnnouncement}`, { method: 'DELETE' });
        toast('通知已删除', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); b.disabled = false; }
    }));

    // v0.30.0 课堂 AI 复盘
    const recapBtn = $('#teacher-recap-btn');
    if (recapBtn) recapBtn.addEventListener('click', async () => {
      recapBtn.disabled = true; recapBtn.textContent = '生成中…';
      try {
        const r = await api(`/api/teacher/classes/${id}/recap`, { method: 'POST' });
        const rc = r.recap;
        const mask = document.createElement('div');
        mask.className = 'modal-mask';
        mask.innerHTML = `<div class="modal wide" role="dialog" aria-modal="true"><div class="modal-head"><h3>${esc(rc.title)}</h3><button class="link-btn" data-close>关闭</button></div><div class="modal-body"><div class="recap-meta small muted">${rc.source === 'ai' ? 'AI 润色稿（基于本课真实统计）' : '统计稿（AI 引擎未在线，已用确定性统计生成）'}</div><pre class="recap-text">${esc(rc.text)}</pre></div><div class="modal-foot"><button class="btn" data-close>先保存为草稿</button><button class="btn primary" id="recap-publish-btn">发布为班级公告</button></div></div>`;
        document.body.appendChild(mask); state.modal = mask;
        $$('[data-close]', mask).forEach((b) => b.addEventListener('click', closeModal));
        const pub = $('#recap-publish-btn', mask);
        pub.addEventListener('click', async () => {
          pub.disabled = true;
          try { await api(`/api/teacher/recaps/${rc.id}/publish`, { method: 'POST' }); toast('课堂复盘已发布到班级公告', 'ok'); closeModal(); } catch (e) { toast(e.message, 'error'); pub.disabled = false; }
        });
      } catch (e) { toast(e.message, 'error'); }
      recapBtn.disabled = false; recapBtn.textContent = '生成课堂复盘';
    });

    // v0.4.0 直播课堂开始 / 结束 / 复制地址
    const liveForm = $('#live-form');
    if (liveForm) liveForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const btn = liveForm.querySelector('button[type=submit]');
      if (btn) btn.disabled = true;
      try {
        const r = await api(`/api/teacher/classes/${id}/live`, { method: 'POST', body: { title: $('#live-title').value.trim() || '课堂直播' } });
        toast(`直播「${r.live.title}」已创建，推流地址已生成`, 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); if (btn) btn.disabled = false; }
    });
    const endLiveBtn = $('#end-live-btn');
    if (endLiveBtn) endLiveBtn.addEventListener('click', async () => {
      if (!confirm('确定结束当前直播吗？')) return;
      endLiveBtn.disabled = true;
      try {
        await api(`/api/teacher/live/${endLiveBtn.dataset.liveId}/end`, { method: 'POST' });
        toast('直播已结束', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); endLiveBtn.disabled = false; }
    });
    $$('[data-copy-text]').forEach((b) => b.addEventListener('click', () => copyText(b.dataset.copyText, b.dataset.copyMsg || '已复制')));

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
    const addCourseBtn = $('#add-course-btn');
    if (addCourseBtn) addCourseBtn.addEventListener('click', async () => {
      const sel = $('#course-select');
      if (!sel || !sel.value) return;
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
    if (newQuizBtn) newQuizBtn.addEventListener('click', () => openQuizBuilder(Number(id), d.courses, questionBank, () => renderTeacherClass(id)));
    // 班级题库：添加 / 编辑 / 删除（v0.0.10）
    const newQuestionBtn = $('#new-question-btn');
    if (newQuestionBtn) newQuestionBtn.addEventListener('click', () => openQuestionEditor(Number(id), null, () => renderTeacherClass(id)));
    $$('[data-action="edit-question"]').forEach((b) => b.addEventListener('click', () => {
      const qq = questionBank.find((x) => x.id === Number(b.dataset.id));
      if (qq) openQuestionEditor(Number(id), qq, () => renderTeacherClass(id));
    }));
    $$('[data-action="delete-question"]').forEach((b) => b.addEventListener('click', async () => {
      const qq = questionBank.find((x) => x.id === Number(b.dataset.id));
      if (!confirm(`确定从班级题库删除「${qq ? qq.stem.slice(0, 24) : '这道题'}」吗？已发布的测验不受影响。`)) return;
      try {
        await api(`/api/teacher/questions/${b.dataset.id}`, { method: 'DELETE' });
        toast('题目已从题库删除', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); }
    }));
    $$('[data-action="quiz-analysis"]').forEach((b) => b.addEventListener('click', () => openQuizAnalysis(Number(b.dataset.id))));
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

    // 正式考试（v0.0.6）
    const newExamBtn = $('#new-exam-btn');
    if (newExamBtn) newExamBtn.addEventListener('click', () => openExamBuilder(Number(id), d.courses, () => renderTeacherClass(id), questionBank));
    // v0.0.14 学情提醒：单个预警学员 / 全部预警学员
    const openClassReminders = (targets) => openReminderModal(Number(id), cls.name, targets, () => renderTeacherClass(id));
    const remindRiskBtn = $('#remind-risk-btn');
    if (remindRiskBtn) remindRiskBtn.addEventListener('click', () => openClassReminders(atRisk.map((m) => ({ id: m.id, name: m.name, reasons: m.riskReasons || [] }))));
    $$('[data-action="remind-student"]').forEach((b) => b.addEventListener('click', () => {
      const m = atRisk.find((x) => x.id === Number(b.dataset.uid));
      openClassReminders([{ id: Number(b.dataset.uid), name: b.dataset.name || (m && m.name) || '学员', reasons: (m && m.riskReasons) || [] }]);
    }));
    $$('[data-action="publish-exam"]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        await api(`/api/teacher/exams/${b.dataset.id}/publish`, { method: 'POST' });
        toast('考试已发布，学员端现在可以进入考场', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); b.disabled = false; }
    }));
    $$('[data-action="close-exam"]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('确定结束本场考试吗？结束学员将无法继续作答，已交卷成绩保留。')) return;
      b.disabled = true;
      try {
        await api(`/api/teacher/exams/${b.dataset.id}/close`, { method: 'POST' });
        toast('考试已结束', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); b.disabled = false; }
    }));
    $$('[data-action="grade-exam"]').forEach((b) => b.addEventListener('click', () => openExamGrader(Number(id), Number(b.dataset.id), () => renderTeacherClass(id))));
    $$('[data-action="add-exam-tp"]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        await api(`/api/teacher/classes/${id}/task-points`, { method: 'POST', body: { courseId: Number(b.dataset.course), source: 'integration_exam', sourceId: Number(b.dataset.id) } });
        toast('已把考试设为任务点：达到及格线即完成', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); b.disabled = false; }
    }));
    $$('[data-action="delete-exam"]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm(`确定删除考试「${b.dataset.title}」吗？其实例也会从 SurveyKing 中移除。`)) return;
      try {
        await api(`/api/teacher/exams/${b.dataset.id}`, { method: 'DELETE' });
        toast('考试已删除', 'ok');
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
    $$('[data-like-disc]').forEach((b) => b.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      b.disabled = true;
      try {
        const r = await api(`/api/${b.dataset.likeRole || 'teacher'}/discussions/${b.dataset.likeDisc}/like`, { method: 'POST' });
        toast(r.liked ? '已点赞' : '已取消点赞', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); b.disabled = false; }
    }));

    // 课堂抢答（v0.0.8）
    const rushForm = $('#rush-form');
    if (rushForm) rushForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const question = ($('#rush-question').value || '').trim();
      if (!question) { toast('请输入抢答题', 'error'); return; }
      const btn = rushForm.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        await api(`/api/teacher/classes/${id}/rush`, { method: 'POST', body: { question } });
        toast('抢答已发起，学员端实时可见', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
    });
    const closeRushBtn = $('#close-rush');
    if (closeRushBtn) closeRushBtn.addEventListener('click', async () => {
      const live = $('#rush-live');
      if (!live) return;
      closeRushBtn.disabled = true;
      try {
        await api(`/api/teacher/rush/${live.dataset.rushId}/close`, { method: 'POST' });
        toast('抢答已结束', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); closeRushBtn.disabled = false; }
    });
    $$('[data-action="delete-rush"]').forEach((b) => b.addEventListener('click', async () => {
      try {
        await api(`/api/teacher/rush/${b.dataset.id}`, { method: 'DELETE' });
        toast('抢答已删除', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); }
    }));
    if (activeRush) {
      const rushId = activeRush.id;
      state.rushTimer = setInterval(async () => {
        if (location.hash !== `#/teacher/class/${id}`) return;
        try {
          const r = await api(`/api/teacher/rush/${rushId}`);
          const rr = r.rush;
          const cnt = $('#rush-count');
          const board = $('#rush-board');
          if (cnt) cnt.textContent = rr.respondedCount;
          if (board) board.innerHTML = rushBoardHtml(rr.responses);
          if (rr.status !== 'open') {
            if (state.rushTimer) { clearInterval(state.rushTimer); state.rushTimer = null; }
            if (location.hash === `#/teacher/class/${id}`) renderTeacherClass(id);
          }
        } catch { /* ignore polling errors */ }
      }, 2000);
    }

    // 发起签到（数字签到码 / 手势 / 定位）
    const sf = $('#signin-form');
    if (sf) {
      const modeSel = $('#signin-mode');
      const togglePanels = () => {
        const m = modeSel.value;
        $$('[data-signin-panel]', sf).forEach((p) => { p.hidden = p.dataset.signinPanel !== m; });
      };
      togglePanels();
      modeSel.addEventListener('change', togglePanels);
      state.gestureDraft = [];
      const gBox = $('#signin-gesture-pad');
      const gHint = $('#signin-gesture-hint');
      const paintGesture = () => {
        if (gBox) gBox.innerHTML = gesturePadHtml(state.gestureDraft, { interactive: true });
        if (gHint) gHint.textContent = `已连接 ${state.gestureDraft.length} 个点（至少 4 个）`;
      };
      if (gBox) {
        paintGesture();
        gBox.addEventListener('click', (ev) => {
          const cell = ev.target.closest('[data-gesture-dot]');
          if (!cell) return;
          const idx = Number(cell.dataset.gestureDot);
          if (state.gestureDraft.includes(idx)) return;
          state.gestureDraft.push(idx);
          paintGesture();
        });
        const resetBtn = $('#signin-gesture-reset');
        if (resetBtn) resetBtn.addEventListener('click', () => { state.gestureDraft = []; paintGesture(); });
        const randomBtn = $('#signin-gesture-random');
        if (randomBtn) randomBtn.addEventListener('click', () => {
          const pool = [0, 1, 2, 3, 4, 5, 6, 7, 8];
          for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
          const len = 4 + Math.floor(Math.random() * 3);
          state.gestureDraft = pool.slice(0, len);
          paintGesture();
          toast('已随机生成点序，请照此手势投屏给学员（学员需在 25 秒内完成）', 'ok');
        });
      }
      const locateBtn = $('#signin-locate-btn');
      if (locateBtn) locateBtn.addEventListener('click', async () => {
        const old = locateBtn.textContent;
        locateBtn.disabled = true;
        locateBtn.textContent = '定位中…';
        try {
          const p = await getBrowserPosition();
          $('#signin-lat').value = p.lat;
          $('#signin-lng').value = p.lng;
          toast('已填入当前位置坐标', 'ok');
        } catch (e) { toast(e.message, 'error'); }
        locateBtn.disabled = false;
        locateBtn.textContent = old;
      });
      sf.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const mode = modeSel.value;
        const body = { title: $('#signin-title').value.trim() || '课堂签到', durationMin: Number($('#signin-duration').value), mode };
        if (mode === 'gesture') {
          if (state.gestureDraft.length < 4) { toast('请至少连接 4 个手势点', 'error'); return; }
          body.gesture = state.gestureDraft.slice();
        } else if (mode === 'location') {
          const latRaw = $('#signin-lat').value.trim();
          const lngRaw = $('#signin-lng').value.trim();
          body.lat = Number(latRaw);
          body.lng = Number(lngRaw);
          body.radiusM = Number($('#signin-radius').value);
          body.placeName = $('#signin-place-name').value.trim() || '课堂地点';
          if (!latRaw || !lngRaw || !Number.isFinite(body.lat) || !Number.isFinite(body.lng)) { toast('请填写经纬度，或点「使用我当前的位置」', 'error'); return; }
        }
        try {
          const r = await api(`/api/teacher/classes/${id}/signins`, { method: 'POST', body });
          state.gestureDraft = [];
          toast(mode === 'code' ? `签到已发起，签到码 ${r.signin.code}` : `${signinModeText(mode)}签到已发起`, 'ok');
          renderTeacherClass(id);
        } catch (e) { toast(e.message, 'error'); }
      });
    }

    // 随机分组
    const gf = $('#group-form');
    if (gf) {
      const gMode = $('#group-mode');
      const gVal = $('#group-value');
      const gHint = $('#group-hint');
      if (gMode && gHint) gMode.addEventListener('change', () => {
        gHint.textContent = gMode.value === 'count' ? '按组数：2–20 组且不超过学员人数；组间人数差不超过 1。' : '按每组人数：2–20 人，自动计算组数；组间人数差不超过 1。';
      });
      gf.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const value = Number(gVal.value);
        if (!Number.isInteger(value) || value < 2 || value > 20) { toast('请输入 2–20 的整数', 'error'); return; }
        try {
          const body = gMode.value === 'count' ? { groupCount: value } : { groupSize: value };
          const r = await api(`/api/teacher/classes/${id}/groups`, { method: 'POST', body });
          toast(`已随机分成 ${r.groupSet.groupCount} 组`, 'ok');
          renderTeacherClass(id);
        } catch (e) { toast(e.message, 'error'); }
      });
    }
    $$('[data-action="delete-group"]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('确定删除这次分组记录吗？')) return;
      try {
        await api(`/api/teacher/group-sets/${b.dataset.id}`, { method: 'DELETE' });
        toast('分组记录已删除', 'ok');
        renderTeacherClass(id);
      } catch (e) { toast(e.message, 'error'); }
    }));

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

    const remindAbsentBtn = $('#remind-absent-btn');
    if (remindAbsentBtn) remindAbsentBtn.addEventListener('click', async () => {
      const sid = $('#signin-live')?.dataset.signinId;
      if (!sid) return;
      remindAbsentBtn.disabled = true;
      try {
        const r = await api(`/api/teacher/signins/${sid}/remind`, { method: 'POST' });
        toast(r.reminded ? `已提醒 ${r.reminded} 位未签到学员` : '全员已签到，无需提醒', r.reminded ? 'ok' : '');
      } catch (e) { toast(e.message, 'error'); }
      remindAbsentBtn.disabled = false;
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
      const expiresAt = parseDate(active.expires_at).valueOf();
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
          if (names) names.innerHTML = attendNamesHtml(s.records);
          if (!s.active) { clearTimer(); renderTeacherClass(id); }
        } catch { /* ignore polling errors */ }
      }, 1000);
    }
  }

  // ------------------------------------------------------------------ 课堂投屏只读端（v0.0.8）
  function screenEmpty(title, msg = '暂无进行中的内容') {
    return `<div class="sc-head"><h2>${title}</h2></div><div class="sc-empty"><div class="sc-empty-mark">◌</div><span>${esc(msg)}</span></div>`;
  }
  function paintScreen(d) {
    if (!document.getElementById('screen-grid')) {
      appEl.innerHTML = `
      <div class="screen-wrap">
        <header class="screen-head">
          <div class="screen-brand">
            <div class="brand-mark">学</div>
            <div><div class="brand-name">学习不通</div><div class="brand-sub">Classroom Screen · 课堂投屏</div></div>
          </div>
          <div class="screen-title">
            <h1>${esc(d.className)}</h1>
            <span>${esc(d.term)} · 任课教师 ${esc(d.teacherName)} · ${d.totalMembers} 名学员</span>
          </div>
          <div class="screen-right">
            <select class="input small screen-history" id="screen-history" aria-label="切换课堂历史场次"><option value="">实时 / 最新</option></select>
            <div class="screen-clock" id="screen-clock">--:--:--</div>
            <div class="screen-status" id="screen-status"><span class="pulse inline"></span>实时同步中</div>
          </div>
        </header>
        <div class="screen-grid" id="screen-grid">
          <section class="screen-card" id="screen-signin"></section>
          <section class="screen-card" id="screen-rush"></section>
          <section class="screen-card" id="screen-poll"></section>
          <section class="screen-card" id="screen-quiz"></section>
          <section class="screen-card screen-wide" id="screen-disc"></section>
        </div>
      </div>`;
    }
    // 签到
    const s = d.signin;
    const signinEl = $('#screen-signin');
    if (signinEl) {
      if (s) {
        const left = Math.max(0, Math.floor((parseDate(s.expiresAt).valueOf() - Date.now()) / 1000));
        const mode = s.mode || 'code';
        const countdown = `剩余 <b>${pad(Math.floor(left / 60))}:${pad(left % 60)}</b>`;
        let headBadge = '进行中';
        let bodyHtml = '';
        if (mode === 'gesture') {
          headBadge = '手势签到';
          bodyHtml = `
            <div class="sc-gesture-live">
              ${gesturePadHtml(s.gesture || [], { large: true })}
              <div class="sc-gesture-tip"><b>照着屏幕手势</b><span>打开手机班级页，依次连接相同的点位（至少 4 个点）</span><div class="sc-countdown">${countdown}</div></div>
            </div>`;
        } else if (mode === 'location') {
          headBadge = '定位签到';
          bodyHtml = `
            <div class="sc-loc-live">
              <div class="sc-loc-pin">⌖</div>
              <div class="sc-loc-text"><b>${esc(s.placeName || '课堂地点')}</b><span>在 <b>${s.radiusM || 100} 米</b>范围内打开班级页点击「定位签到」</span><div class="sc-countdown">${countdown}</div><span class="small muted">请允许浏览器获取位置后签到</span></div>
            </div>`;
        } else {
          bodyHtml = `
            <div class="sc-signin">
              <div class="sc-code-wrap">
                <div class="sc-label">签到码</div>
                <div class="sc-code">${esc(s.code)}</div>
                <div class="sc-countdown">${countdown}</div>
              </div>
              ${s.qrDataUrl ? `<div class="sc-qr"><img src="${s.qrDataUrl}" alt="签到二维码" /><span>扫码直达签到</span></div>` : ''}
            </div>`;
        }
        signinEl.innerHTML = `
          <div class="sc-head"><h2>课堂签到</h2><span class="sc-badge ${s.ended ? 'muted' : 'live'}">${s.ended ? '历史场次' : headBadge}</span></div>
          <div class="sc-sub">${esc(s.title || '课堂签到')}</div>
          ${bodyHtml}
          <div class="sc-names"><b>${s.signedCount}</b> / ${d.totalMembers} 人已签到${s.records.length ? ` · ${s.records.map((x) => esc(x.name)).join('、')}` : ' · 等待第一位同学签到'}</div>`;
      } else signinEl.innerHTML = screenEmpty('课堂签到', '老师发起签到后，这里会显示签到码、手势或定位要求');
    }
    // 抢答
    const r = d.rush;
    const rushEl = $('#screen-rush');
    if (rushEl) {
      if (r) {
        const live = r.status === 'open';
        rushEl.innerHTML = `
          <div class="sc-head"><h2>课堂抢答</h2><span class="sc-badge ${live ? 'live' : 'muted'}">${live ? '进行中' : '已结束'}</span></div>
          <div class="sc-question">${esc(r.question)}</div>
          <ol class="sc-board">${r.responses.slice(0, 6).map((x) => `<li><span class="rk rk-${x.rank <= 3 ? x.rank : 'n'}">${x.rank}</span><b>${esc(x.name)}</b><span class="muted">${(Number(x.elapsedMs || 0) / 1000).toFixed(1)} 秒</span></li>`).join('') || '<li class="empty-line">等待第一位同学抢答…</li>'}</ol>
          <div class="sc-foot">已抢答 <b>${r.respondedCount}</b> 人${live ? ' · 手快有奖' : ''}</div>`;
      } else rushEl.innerHTML = screenEmpty('课堂抢答', '老师发起抢答后，这里会实时显示名次');
    }
    // 投票
    const p = d.poll;
    const pollEl = $('#screen-poll');
    if (pollEl) {
      if (p) {
        pollEl.innerHTML = `
          <div class="sc-head"><h2>课堂投票</h2><div class="flex gap8">${p.anonymous ? '<span class="sc-badge teal">匿名</span>' : ''}<span class="sc-badge ${p.status === 'open' ? 'live' : 'muted'}">${p.status === 'open' ? '进行中' : '已结束'}</span></div></div>
          <div class="sc-question">${esc(p.question)}</div>
          <div class="sc-poll">${p.options.map((o) => `
            <div class="sc-poll-row">
              <div class="sc-poll-top"><span>${esc(o.text)}</span><b>${o.votes} 票 · ${o.percent}%</b></div>
              <div class="sc-bar"><i style="width:${o.percent}%"></i></div>
            </div>`).join('')}</div>
          <div class="sc-foot">共 <b>${p.totalVotes}</b> 人投票${p.anonymous ? ' · 匿名投票' : ''}</div>`;
      } else pollEl.innerHTML = screenEmpty('课堂投票', '老师发起投票后，这里会实时显示票数');
    }
    // 随堂测验
    const z = d.quiz;
    const quizEl = $('#screen-quiz');
    if (quizEl) {
      if (z) {
        quizEl.innerHTML = `
          <div class="sc-head"><h2>随堂测验</h2><span class="sc-badge live">进行中</span></div>
          <div class="sc-question">${esc(z.title)}</div>
          <div class="sc-quiz-stats">
            <div><b>${z.submittedCount}</b><span>已交卷</span></div>
            <div><b>${z.avgScore == null ? '—' : z.avgScore}</b><span>平均分</span></div>
            <div><b>${z.passCount}</b><span>及格人数</span></div>
          </div>
          <div class="sc-foot">${z.questionCount} 道题 · 及格线 ${z.passScore} 分</div>`;
      } else quizEl.innerHTML = screenEmpty('随堂测验', '当前没有进行中的随堂测验');
    }
    // 主题讨论
    const discEl = $('#screen-disc');
    if (discEl) {
      const list = d.discussions || [];
      if (list.length) {
        discEl.innerHTML = `
          <div class="sc-head"><h2>主题讨论</h2><span class="sc-badge muted">${list.length} 条最新</span></div>
          <div class="sc-disc-list">${list.slice(0, 4).map((x) => `
            <div class="sc-disc-row">
              <div class="sc-disc-main">
                <div class="flex items-center gap8 wrap">
                  ${x.pinned ? '<span class="sc-badge teal">置顶</span>' : ''}
                  ${x.essence ? '<span class="sc-badge amber">精华</span>' : ''}
                  <b>${esc(x.title)}</b>
                </div>
                <span class="muted small">${esc(x.authorName)} · ${x.replyCount} 条回复${x.content ? ` · ${esc(x.content.slice(0, 60))}${x.content.length > 60 ? '…' : ''}` : ''}</span>
              </div>
              <span class="sc-like">♥ ${x.likeCount || 0}</span>
            </div>`).join('')}</div>`;
      } else discEl.innerHTML = screenEmpty('主题讨论', '还没有主题讨论');
    }
  }
  async function renderScreen(classId, key) {
    clearTimer();
    closeModal();
    appEl.innerHTML = `<div class="screen-wrap"><div class="screen-loading">正在连接课堂投屏…</div></div>`;
    // 无登录态轮询的只读投屏，使用 fetch 避免触发 401 登录跳转
    let screenHist = '';
    const fillScreenHistory = (data) => {
      const sel = $('#screen-history');
      if (!sel) return;
      const cur = screenHist;
      const h = data.history || {};
      const group = (label, list) => (list || []).length ? `<optgroup label="${label}">${list.map((x) => `<option value="${esc(x.key)}">${esc(fmtClock(x.createdAt))} · ${esc(String(x.title || label).slice(0, 22))}${x.signedCount != null ? `（${x.signedCount} 人）` : ''}</option>`).join('')}</optgroup>` : '';
      sel.innerHTML = `<option value="">实时 / 最新</option>${group('签到', h.signins)}${group('抢答', h.rushes)}${group('投票', h.polls)}${group('测验', h.quizzes)}`;
      sel.value = cur;
      sel.onchange = () => { screenHist = sel.value; load().catch(() => {}); };
    };
    const load = async () => {
      const res = await fetch(`/api/screen/${classId}?key=${encodeURIComponent(key)}${screenHist ? `&hist=${encodeURIComponent(screenHist)}` : ''}`, { cache: 'no-store' });
      let data = null;
      try { data = await res.json(); } catch { /* ignore */ }
      if (!res.ok) throw new Error((data && data.error) || `加载失败（${res.status}）`);
      paintScreen(data);
      fillScreenHistory(data);
      const st = $('#screen-status');
      if (st) st.innerHTML = data.histKey ? '正在查看历史场次' : '<span class="pulse inline"></span>实时同步中';
    };
    try { await load(); } catch (e) {
      appEl.innerHTML = `<div class="screen-wrap"><div class="screen-error"><div class="big">!</div><b>无法打开课堂投屏</b><span>${esc(e.message)}</span><span class="small">请确认投屏链接中的班级码是否正确</span></div></div>`;
      return;
    }
    const clock = () => {
      const el = $('#screen-clock');
      if (el) { const now = new Date(); el.textContent = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`; }
    };
    clock();
    let tick = 0;
    state.timer = setInterval(async () => {
      clock();
      tick += 1;
      if (tick % 2) return;
      try { await load(); } catch {
        const st = $('#screen-status');
        if (st) st.textContent = '连接中断，正在重试…';
      }
    }, 1000);
  }

  // ------------------------------------------------------------------ AI 助手（StudyFlow 学习引擎）
  const aiState = {
    roleKey: null, status: null, conversations: [], activeId: null, messages: [],
    classes: [], classId: null, streaming: false, abort: null, meta: null, actionBusy: null,
    tutor: null, tutorLoading: false, tutorError: '', tutorFocusNode: null, tutorRequestSeq: 0, tutorCollapsed: false, tutorView: null, tutor3d: null, tutor3dSeq: 0,
  };

  function aiTimeShort(v) {
    const d = parseDate(v);
    if (!d) return '';
    const now = window.dayjs ? window.dayjs() : new Date();
    const sameDay = typeof d.year === 'function'
      ? d.year() === now.year() && d.month() === now.month() && d.date() === now.date()
      : d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    return sameDay ? fmtClock(v) : (typeof d.format === 'function' ? d.format('M/D') : `${d.getMonth() + 1}/${d.getDate()}`);
  }

  // AI 回答 Markdown 渲染：marked（GFM 表格 / 代码块 / 列表）+ DOMPurify 清洗，自定义样式类名保持原界面
  function renderAiMarkdown(src) {
    const text = String(src || '');
    if (!window.marked || !window.DOMPurify) {
      return `<p>${esc(text).replace(/\r\n?/g, '\n').replace(/\n/g, '<br/>')}</p>`;
    }
    const renderer = new window.marked.Renderer();
    // 与旧版安全边界一致：AI 回答里的原始 HTML 一律按文本转义，只允许 Markdown 生成的结构进入 DOMPurify
    renderer.html = (token) => esc(String(token.text ?? token.raw ?? ''));
    // v0.20.0：在 marked 解析前保护公式（$…$ / $$…$$ / \(…\) / \[…\]），避免反斜杠被 Markdown 吃掉
    const mathSlots = [];
    const protectMath = (segment) => {
      let out = String(segment || '');
      const store = (expr, display) => {
        const idx = mathSlots.length;
        mathSlots.push({ expr, display });
        return `SFMATH${idx}TOKEN`;
      };
      out = out.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr) => store(expr, true));
      out = out.replace(/\\\[([\s\S]+?)\\\]/g, (_, expr) => store(expr, true));
      out = out.replace(/\\\(([\s\S]+?)\\\)/g, (_, expr) => store(expr, false));
      out = out.replace(/\$([^$\n]+?)\$/g, (_, expr) => store(expr, false));
      return out;
    };
    const protectedText = text.split(/(`+[^`]*`+)/).map((seg, i) => (i % 2 === 1 ? seg : protectMath(seg))).join('');
    const raw = window.marked.parse(protectedText, { gfm: true, breaks: true, renderer });
    const clean = window.DOMPurify.sanitize(raw, {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'option', 'iframe', 'object', 'embed', 'link', 'meta'],
      FORBID_ATTR: ['style'],
    });
    const tpl = document.createElement('template');
    tpl.innerHTML = clean;
    const retag = (from, to) => tpl.content.querySelectorAll(from).forEach((el) => {
      const next = document.createElement(to);
      next.innerHTML = el.innerHTML;
      el.replaceWith(next);
    });
    // 对齐原有标题层级：`#` 对应 h2，`##` 对应 h3，`###/####` 对应 h4
    retag('h3', 'h4');
    retag('h2', 'h3');
    retag('h1', 'h2');
    retag('h5', 'h4');
    retag('h6', 'h4');
    if (mathSlots.length) {
      const mathWalker = document.createTreeWalker(tpl.content, NodeFilter.SHOW_TEXT);
      const mathNodes = [];
      while (mathWalker.nextNode()) {
        const n = mathWalker.currentNode;
        if (!/SFMATH\d+TOKEN/.test(n.nodeValue || '')) continue;
        const pEl = n.parentElement;
        if (pEl && pEl.closest && pEl.closest('pre,code')) continue;
        mathNodes.push(n);
      }
      mathNodes.forEach((node) => {
        const parts = (node.nodeValue || '').split(/(SFMATH\d+TOKEN)/g);
        const frag = document.createDocumentFragment();
        parts.forEach((part) => {
          const m = /^SFMATH(\d+)TOKEN$/.exec(part);
          if (!m) { if (part) frag.appendChild(document.createTextNode(part)); return; }
          const slot = mathSlots[Number(m[1])];
          if (!slot) return;
          const wrap = document.createElement('span');
          wrap.className = slot.display ? 'sf-math-block' : 'sf-math';
          wrap.innerHTML = renderKatex(slot.expr, slot.display);
          frag.appendChild(wrap);
        });
        if (node.parentNode) node.parentNode.replaceChild(frag, node);
      });
    }
    tpl.content.querySelectorAll('pre').forEach((pre) => {
      pre.classList.add('ai-code');
      const code = pre.querySelector('code');
      const langClass = code && Array.from(code.classList).find((c) => c.startsWith('language-'));
      const lang = langClass ? langClass.slice(9).replace(/[^a-zA-Z0-9_-]/g, '') : '';
      if (lang) pre.dataset.lang = lang;
    });
    tpl.content.querySelectorAll('a').forEach((a) => {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    });
    tpl.content.querySelectorAll('table').forEach((table) => {
      const wrap = document.createElement('div');
      wrap.className = 'ai-table-wrap';
      table.parentNode.insertBefore(wrap, table);
      wrap.appendChild(table);
    });
    return tpl.innerHTML || '<p></p>';
  }

  // v0.11.0 AI 学习导师：知识图谱 SVG、建议起点与带学面板
  function tutorFocusOf(snapshot, focusId) {
    if (!snapshot) return null;
    const node = focusId && Array.isArray(snapshot.nodes) ? snapshot.nodes.find((n) => n.id === focusId) : null;
    if (node) {
      return {
        nodeId: node.id, name: node.name, desc: node.desc, lesson: node.lesson, lessonTitle: node.lessonTitle,
        state: node.state,
        reason: node.state === 'mastered' ? '你想复习这个已掌握的知识点，可以快速检查是否真的理解' : '你想先看这个知识点，导师会围绕它引导',
      };
    }
    return snapshot.nextStep || null;
  }
  const TUTOR_NODE_SHORT = {
    n1: '感知机', n2: '激活函数', n3: '损失函数', n4: '反向传播', n5: '学习率',
    n6: '优化器', n7: '正则化', n8: '卷积池化', n9: 'CNN', n10: 'RNN/LSTM',
    n11: '注意力', n12: '训练循环', n13: '数据评估', n14: '误差调参', n15: '导出部署',
  };
  function tutorShortName(node, max = 6) {
    const src = node && typeof node === 'object' ? node : { name: node };
    if (src.id && TUTOR_NODE_SHORT[src.id]) return TUTOR_NODE_SHORT[src.id];
    const s = String(src.name || '').replace(/\s+/g, ' ').trim();
    return s.length > max ? `${s.slice(0, max)}…` : s;
  }
  function aiTutorGraphHtml(snapshot, focusId) {
    if (!snapshot || !Array.isArray(snapshot.nodes) || !snapshot.nodes.length) return '';
    const nodes = snapshot.nodes;
    const maxLesson = Math.max(...nodes.map((n) => Number(n.lesson) || 0), 0);
    const maxRow = Math.max(...nodes.map((n) => Number(n.row) || 0), 0);
    const xOf = (l) => 14 + Number(l || 0) * 101;
    const yOf = (r) => 26 + Number(r || 0) * 64;
    const W = Math.max(420, 14 + maxLesson * 101 + 90 + 14);
    const H = Math.max(150, 26 + maxRow * 64 + 34 + 28);
    const map = new Map(nodes.map((n) => [n.id, { x: xOf(n.lesson), y: yOf(n.row), w: 90, h: 34 }]));
    const edgeHtml = (snapshot.edges || []).map((e) => {
      const a = map.get(e[0]); const b = map.get(e[1]);
      if (!a || !b) return '';
      const x1 = a.x + a.w; const y1 = a.y + a.h / 2; const x2 = b.x; const y2 = b.y + b.h / 2;
      const dx = Math.max(18, Math.abs(x2 - x1) * 0.45);
      const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
      return `<path class="ai-tg-edge" d="${d}" marker-end="url(#aiTgArrow)" />`;
    }).join('');
    const nodeHtml = nodes.map((n) => {
      const b = map.get(n.id); if (!b) return '';
      const isFocus = n.id === focusId || (!focusId && snapshot.nextStep && n.id === snapshot.nextStep.nodeId);
      return `<g class="ai-tg-node ${esc(n.state)}${isFocus ? ' focus' : ''}" data-tutor-node="${esc(n.id)}" tabindex="0" role="button" aria-label="${esc(`${n.name}，第 ${n.lesson + 1} 课，${n.state === 'mastered' ? '已掌握' : n.state === 'learning' ? '学习中' : '未开始'}，点击聚焦`)}">
        <title>${esc(`${n.name} · 第 ${n.lesson + 1} 课 · ${n.state === 'mastered' ? '已掌握' : n.state === 'learning' ? '学习中' : '未开始'}`)}</title>
        <rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="17"></rect>
        <text x="${b.x + b.w / 2}" y="${b.y + 21}" text-anchor="middle">${esc(tutorShortName(n, 6))}</text>
      </g>`;
    }).join('');
    return `<svg class="ai-tutor-graph-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="课程知识图谱：点击知识点让 AI 导师聚焦">
      <defs>
        <marker id="aiTgArrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 0 L 8 4 L 0 8 z" fill="currentColor"></path>
        </marker>
      </defs>
      <g class="ai-tg-edges">${edgeHtml}</g>
      <g class="ai-tg-nodes">${nodeHtml}</g>
    </svg>`;
  }
  function aiTutorNextHtml(snap, focus, cfg) {
    if (!cfg.enabled) return '';
    if (!focus) return `<div class="ai-tutor-next">
      <div class="ai-tutor-next-kicker">全部掌握</div>
      <b>知识图谱已全部点亮</b>
      <p>可以点上方星盘里的任意节点复习，或者直接告诉导师你想再练哪一块。</p>
    </div>`;
    return `<div class="ai-tutor-next">
      <div class="ai-tutor-next-kicker">${focus.state === 'mastered' ? '复习这个知识点' : '建议从这里开始'}</div>
      <b>${esc(focus.name)}${focus.lessonTitle ? ` <em>第 ${focus.lesson + 1} 课</em>` : ''}</b>
      <p>${esc(focus.reason || '结合先修关系，从这里补齐最顺。')}</p>
      <div class="ai-tutor-next-actions">
        <button type="button" class="btn primary small" data-tutor-start="${esc(focus.nodeId || '')}">让导师从这一步带我 →</button>
        <a class="btn small" href="#/learn/${esc(snap.courseId)}/${Number(focus.lesson) || 0}">先看第 ${Number(focus.lesson) + 1} 课</a>
      </div>
    </div>`;
  }
  function disposeTutorPanel3d() {
    aiState.tutor3dSeq += 1;
    const ctrl = aiState.tutor3d;
    aiState.tutor3d = null;
    if (ctrl && typeof ctrl.dispose === 'function') {
      try { ctrl.dispose(); } catch { /* ignore */ }
    }
  }
  // v0.22.0：导师长期学习记忆卡片（L1 证据 / L2 事实 / L3 综合；参考 DeepTutor 的可审计分层）
  function aiMemoryHtml(memory) {
    if (!memory || !memory.layers || !Array.isArray(memory.layers.l2)) return '';
    const facts = memory.layers.l2 || [];
    const l1 = (memory.layers.l1 || []).slice(0, 8);
    const counts = memory.counts || {};
    const factOf = (key) => facts.find((x) => x.key === key);
    const mastery = factOf('mastery');
    const weak = factOf('weak_kps');
    const mistakes = factOf('recent_mistakes');
    const heading = memory.layers.l3?.headline || '根据你的学习记录汇总下一步。';
    const actions = Array.isArray(memory.nextActions) ? memory.nextActions.slice(0, 3) : [];
    const actionsHtml = actions.map((a) => {
      if (a.prompt) return `<button type="button" class="ai-memory-action primary" data-memory-prompt="${esc(a.prompt)}"><b>${esc(a.label || '让导师带我')}</b><small>${esc(a.detail || '')}</small></button>`;
      return `<a class="ai-memory-action" href="${esc(a.href || '#/student')}"><b>${esc(a.label || '下一步')}</b><small>${esc(a.detail || '')}</small></a>`;
    }).join('');
    const mp = memory.masteryPath;
    const tracing = memory.tracing;
    const pathHtml = mp && Array.isArray(mp.steps) && mp.steps.length ? `<div class="ai-mastery-path" data-mastery-path aria-label="掌握路径">
      <div class="ai-mastery-head"><span class="ai-memory-kicker">掌握路径</span><b>${esc(mp.next?.name || mp.steps[0].name)}</b><em>${esc(mp.next?.evidenceLabel || mp.steps[0].evidenceLabel || '')}证据</em></div>
      <ol class="ai-mastery-steps">${mp.steps.slice(0, 4).map((st, i) => `<li class="${st.blocked ? 'blocked' : ''}${st.state === 'mastered' ? ' mastered' : ''}">
        <a href="${esc(st.href || '#/learn/deep-learning')}"><i>${i + 1}</i><span><b>${esc(st.name)}</b><small>${st.blocked ? `先修未就绪：${esc((mp.items.find((x) => x.id === st.id)?.prerequisites || []).filter((p) => !p.mastered).map((p) => p.name).join('、') || '先修')}` : `${esc(st.evidenceLabel || '')}证据 · 预测掌握 ${Number(st.mastery) || 0}%${st.reviewDue ? ' · 到期复习' : ''}`}</small></span></a>
      </li>`).join('')}</ol>
      <div class="ai-mastery-foot">
        ${mp.summary?.moduleChecksReady ? `<span class="tag teal">模块综合检查 ${mp.summary.moduleChecksReady} 个可做</span>` : ''}
        ${mp.summary?.dueReviews ? `<span class="tag amber">到期复习 ${mp.summary.dueReviews} 项</span>` : ''}
        ${mp.next?.evidenceExpect ? `<span class="ai-mastery-expect">${esc(mp.next.evidenceLabel || '')}证据标准：${esc(mp.next.evidenceExpect)}</span>` : ''}
      </div>
    </div>` : '';
    const tracingHtml = tracing && Array.isArray(tracing.recommendations) && tracing.recommendations.length ? `<div class="ai-tracing" data-knowledge-tracing aria-label="知识追踪预测">
      <div class="ai-tracing-head"><span class="ai-memory-kicker">知识追踪 · ${esc(tracing.model || 'BKT')}</span><span>平均预测掌握 ${Number(tracing.summary?.averageMastery) || 0}% · ${Number(tracing.summary?.practiced) || 0} 个知识点有练习记录</span></div>
      <div class="ai-tracing-list">${tracing.recommendations.slice(0, 4).map((r) => `<a class="ai-tracing-row" href="${esc(r.href || '#/student/wrong-book')}"><span>${esc(r.name)}</span><div class="ai-tracing-bar"><i style="width:${Math.max(0, Math.min(100, Number(r.predictedMastery) || 0))}%"></i></div><b>${Number(r.predictedMastery) || 0}%</b></a>`).join('')}</div>
      ${tracing.evaluation ? `<div class="ai-tracing-eval" data-tracing-eval>${tracing.evaluation.available ? `时间切分评估 ${tracing.evaluation.trainSize} 训练 / ${tracing.evaluation.testSize} 测试 · AUC ${tracing.evaluation.auc == null ? '—' : tracing.evaluation.auc} · 准确率 ${Math.round((Number(tracing.evaluation.accuracy) || 0) * 100)}%` : esc(tracing.evaluation.reason || '作答记录还少，暂不能做评估')}</div>` : ''}
    </div>` : '';
    const factRows = [weak, mistakes].filter(Boolean).map((f) => `<div class="ai-memory-fact"><span>${esc(f.label)}</span><p>${esc(f.text || '')}</p></div>`).join('');
    const evidence = l1.length ? `<details class="ai-memory-evidence">
      <summary>查看记忆依据 · ${l1.length} 条原始记录</summary>
      <ul>${l1.map((ev) => {
        const when = ev.at ? fmtDateTime(ev.at) : '';
        const detail = ev.detail ? ` · ${esc(ev.detail)}` : '';
        return `<li><a href="${esc(ev.href || '#/student')}">${esc(ev.title || '学习记录')}</a><span>${esc(detail)}${when ? ` · ${esc(when)}` : ''}</span></li>`;
      }).join('')}</ul>
      <p class="ai-memory-note">记忆只来自课程进度、知识点测评与错题等平台学习记录，不存聊天原文；点“重建记忆”可按最新数据刷新。</p>
    </details>` : '';
    return `<section class="ai-memory" id="ai-memory" aria-label="导师长期学习记忆">
      <div class="ai-memory-head">
        <div class="ai-memory-title"><span class="ai-memory-kicker">导师记忆</span><b>${esc(heading)}</b>${mastery ? `<p class="ai-memory-mastery">${esc(mastery.text || '')}</p>` : ''}</div>
        <div class="ai-memory-meta">
          <span class="tag grey">薄弱 ${Number(counts.weakKps) || 0}</span>
          <span class="tag grey">待攻克 ${Number(counts.pendingWrong) || 0}</span>
          ${counts.dueReviews ? `<span class="tag amber">到期复习 ${Number(counts.dueReviews)}</span>` : ''}
          <button type="button" class="link-btn ai-memory-refresh" data-memory-refresh>重建记忆</button>
        </div>
      </div>
      ${factRows ? `<div class="ai-memory-facts">${factRows}</div>` : ''}
      ${pathHtml}
      ${tracingHtml}
      ${actionsHtml ? `<div class="ai-memory-actions">${actionsHtml}</div>` : ''}
      ${evidence}
      <details class="ai-memory-history" data-memory-history>
        <summary>查看记忆变化时间线</summary>
        <div class="ai-memory-history-body" data-memory-history-body>展开后加载最近变化…</div>
      </details>
    </section>`;
  }
  function aiTutorPanelHtml() {
    if (!state.me || state.me.role !== 'student') return '';
    if (!aiState.tutor) {
      if (aiState.tutorError) return `<section class="ai-tutor-panel ai-tutor-panel-msg" id="ai-tutor-panel">暂时没有读到导师配置：${esc(aiState.tutorError)}</section>`;
      return `<section class="ai-tutor-panel ai-tutor-panel-msg" id="ai-tutor-panel"><span class="ai-tutor-loading-dot"></span>正在结合你的知识图谱和掌握情况…</section>`;
    }
    const t = aiState.tutor;
    const cfg = t.config || {};
    const snap = t.snapshot;
    const focus = tutorFocusOf(snap, aiState.tutorFocusNode) || (snap && snap.nextStep) || null;
    const focusId = focus ? focus.nodeId : null;
    const cls = t.class && t.class.name ? t.class.name : '';
    const starters = Array.isArray(t.starters) ? t.starters : [];
    return `<section class="ai-tutor-panel" id="ai-tutor-panel" aria-label="AI 学习导师带学面板">
      <div class="ai-tutor-head">
        <div class="ai-tutor-head-copy">
          <div class="eyebrow">AI 导师带学 · 知识星图查漏补缺</div>
          <h2>${esc(t.course?.title || snap?.courseTitle || '课程学习')}</h2>
          <p>${esc(cfg.welcomeMessage || '我是你的 AI 学习导师。先结合你的知识图谱和掌握情况找准位置，再陪着你一步一步把薄弱点补上。')}</p>
        </div>
        <div class="ai-tutor-head-side">
          <div class="ai-tutor-badges">
            <span class="tag teal">${esc(cfg.guidanceLabel || '引导式')}</span>
            ${cfg.persona ? `<span class="tag grey">${esc(cfg.persona)}</span>` : ''}
            ${cls ? `<span class="tag grey">${esc(cls)} 配置</span>` : ''}
          </div>
          ${snap ? `<div class="ai-tutor-head-actions">
            <button type="button" class="btn small" data-tutor-scroll-chat>开始对话 ↓</button>
            <button type="button" class="btn small" data-tutor-toggle>${aiState.tutorCollapsed ? '展开知识图谱' : '收起图谱'}</button>
          </div>` : ''}
        </div>
      </div>
      ${!cfg.enabled ? `<div class="ai-tutor-off">任课老师暂时关闭了 AI 学习导师。你仍然可以在下面正常向 AI 助手提问；老师重新开启后，会恢复按知识图谱分步带学。</div>` : ''}
      ${snap && aiState.tutorCollapsed ? `<div class="ai-tutor-collapsed-line">
        <span>已掌握 <b>${snap.masteredCount}/${snap.totalNodes}</b> 个知识点${focus ? ` · 下一步：${esc(focus.name)}` : ''}</span>
        <button type="button" class="link-btn" data-tutor-toggle>展开知识图谱与建议 →</button>
      </div>` : ''}
      ${snap && !aiState.tutorCollapsed ? `<div class="ai-tutor-layout">
        <div class="ai-tutor-graph-card">
          <div class="ai-tutor-graph-head">
            <b>知识图谱 <em class="ai-tutor-3d-badge">知识星图</em></b>
            <span>已掌握 <b>${snap.masteredCount}</b> / ${snap.totalNodes} 个知识点</span>
            <button type="button" class="link-btn ai-tutor-view-toggle" data-tutor-view-toggle>▤ 2D 图谱</button>
          </div>
          <div class="ai-tutor-graph-stage" id="ai-tutor-graph-stage">
            <div class="tutor-3d-mount" id="tutor-3d-mount" role="img" aria-label="3D 知识星盘，已掌握 ${snap.masteredCount}/${snap.totalNodes} 个知识点"></div>
            <div class="tutor-3d-fallback"><div class="ai-tutor-graph-scroll">${aiTutorGraphHtml(snap, focusId)}</div></div>
          </div>
          <div class="ai-tutor-legend">
            <span><i class="mastered"></i>已掌握</span>
            <span><i class="learning"></i>学习中</span>
            <span><i class="todo"></i>未开始</span>
            <em>核心色 = 掌握状态 · 外环与造型 = 章节知识形态 · 点节点聚焦</em>
          </div>
        </div>
        <div class="ai-tutor-side">
          <div class="ai-tutor-stats">
            <div><span>课时进度</span><b>${snap.doneCount}<small> / ${snap.lessonCount} 节</small></b></div>
            <div><span>自测正确率</span><b>${snap.accuracy}<small>%</small></b></div>
            <div><span>知识点掌握</span><b>${snap.masteredCount}<small> / ${snap.totalNodes}</small></b></div>
          </div>
          <div id="ai-tutor-next-slot">${aiTutorNextHtml(snap, focus, cfg)}</div>
          ${cfg.enabled && starters.length ? `<div class="ai-tutor-starters">
            <span class="ai-tutor-mini-label">可以直接这样问</span>
            <div class="ai-tutor-chips">
              ${starters.map((q) => `<button type="button" class="ai-tutor-chip" data-tutor-prompt="${esc(q)}">${esc(q)}</button>`).join('')}
            </div>
          </div>` : ''}
          ${cfg.enabled && cfg.customPrompt ? `<div class="ai-tutor-focus-note"><b>老师重点</b><p>${esc(cfg.customPrompt)}</p></div>` : ''}
        </div>
      </div>` : (!aiState.tutorCollapsed ? `<div class="ai-tutor-empty">这门课暂时没有知识点图谱，导师会按课时顺序带你学。</div>` : '')}
      ${aiMemoryHtml(t.memory)}
    </section>`;
  }
  function selectTutorNode(nodeId) {
    if (!nodeId) return;
    aiState.tutorFocusNode = nodeId;
    const t = aiState.tutor || {};
    const snap = t.snapshot || {};
    const cfg = t.config || {};
    const focus = tutorFocusOf(snap, nodeId);
    if (aiState.tutor3d && aiState.tutor3d.ok && typeof aiState.tutor3d.select === 'function') aiState.tutor3d.select(nodeId);
    const nextSlot = $('#ai-tutor-next-slot');
    if (nextSlot) {
      nextSlot.innerHTML = aiTutorNextHtml(snap, focus, cfg);
      bindTutorNextActions(nextSlot);
    }
    const panel = $('#ai-tutor-panel');
    if (panel) {
      $$('.ai-tg-node', panel).forEach((el) => el.classList.toggle('focus', el.dataset.tutorNode === nodeId));
      const collapsed = $('.ai-tutor-collapsed-line', panel);
      if (collapsed && focus) {
        const span = collapsed.querySelector('span');
        if (span) span.innerHTML = `已掌握 <b>${snap.masteredCount}/${snap.totalNodes}</b> 个知识点 · 下一步：${esc(focus.name)}`;
      }
    }
    if (!aiState.messages.length) paintAiThread();
  }
  function bindTutorNextActions(scope) {
    $$('[data-tutor-start]', scope).forEach((b) => b.addEventListener('click', () => {
      const t = aiState.tutor || {};
      const snap = t.snapshot || {};
      const focus = tutorFocusOf(snap, b.dataset.tutorStart || aiState.tutorFocusNode);
      if (!focus) return;
      selectTutorNode(focus.nodeId);
      sendAiMessage(`我准备好了，请从「${focus.name}」开始一步一步引导我。每次只讲一小步或问一个问题，先别直接给完整答案。`);
      setTimeout(() => {
        const target = $('#ai-composer') || $('#ai-thread');
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 160);
    }));
  }
  function mountAiTutor3d(panel, snap, focusId) {
    const mountEl = $('#tutor-3d-mount', panel);
    const stage = $('#ai-tutor-graph-stage', panel);
    if (!mountEl || !stage) return;
    if (!aiState.tutorView) aiState.tutorView = (window.matchMedia && window.matchMedia('(max-width: 640px)').matches) ? '2d' : '3d';
    const viewBtnEarly = $('[data-tutor-view-toggle]', panel);
    if (aiState.tutorView === '2d') {
      stage.classList.add('is-2d');
      stage.classList.remove('is-3d', 'tutor-3d-failed');
      try { mountEl.replaceChildren(); } catch { /* ignore */ }
      if (viewBtnEarly) viewBtnEarly.textContent = '✦ 3D 星盘';
      return;
    }
    stage.classList.remove('is-2d');
    if (viewBtnEarly) viewBtnEarly.textContent = '▤ 2D 图谱';
    const seq = aiState.tutor3dSeq;
    mountTutorConstellation(mountEl, {
      nodes: snap.nodes,
      edges: snap.edges,
      selectedId: focusId,
      ariaLabel: `3D 知识星盘：${snap.courseTitle}，已掌握 ${snap.masteredCount}/${snap.totalNodes} 个知识点，可拖动旋转、缩放、点击节点聚焦`,
      onSelect: (id) => selectTutorNode(id),
    }).then((ctrl) => {
      if (seq !== aiState.tutor3dSeq || !panel.isConnected) {
        try { ctrl.dispose(); } catch { /* ignore */ }
        return;
      }
      if (ctrl.ok) {
        aiState.tutor3d = ctrl;
        stage.classList.add('is-3d');
        stage.classList.remove('tutor-3d-failed', 'is-2d');
        mountEl.classList.add('tutor-3d-ready');
      } else {
        stage.classList.remove('is-3d');
        stage.classList.add('tutor-3d-failed');
      }
    }).catch(() => {
      if (seq === aiState.tutor3dSeq) stage.classList.add('tutor-3d-failed');
    });
  }
  function paintAiTutorPanel() {
    const slot = $('#ai-tutor-slot');
    if (!slot) return;
    disposeTutorPanel3d();
    slot.innerHTML = aiTutorPanelHtml();
    const panel = $('#ai-tutor-panel');
    if (!panel) return;
    const t = aiState.tutor || {};
    const snap = t.snapshot || null;
    const focus = tutorFocusOf(snap, aiState.tutorFocusNode);
    bindTutorNextActions($('#ai-tutor-next-slot', panel) || panel);
    $$('[data-tutor-node]', panel).forEach((el) => {
      el.addEventListener('click', () => selectTutorNode(el.dataset.tutorNode));
      el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); selectTutorNode(el.dataset.tutorNode); } });
    });
    const tutorViewBtn = $('[data-tutor-view-toggle]', panel);
    if (tutorViewBtn) tutorViewBtn.addEventListener('click', () => {
      aiState.tutorView = aiState.tutorView === '2d' ? '3d' : '2d';
      disposeTutorPanel3d();
      const stage = $('#ai-tutor-graph-stage', panel);
      const mountEl = $('#tutor-3d-mount', panel);
      if (aiState.tutorView === '2d') {
        if (stage) { stage.classList.add('is-2d'); stage.classList.remove('is-3d', 'tutor-3d-failed'); }
        if (mountEl) { try { mountEl.replaceChildren(); } catch { /* ignore */ } }
        tutorViewBtn.textContent = '✦ 3D 星盘';
      } else {
        if (stage) stage.classList.remove('is-2d');
        tutorViewBtn.textContent = '▤ 2D 图谱';
        mountAiTutor3d(panel, snap, focus ? focus.nodeId : null);
      }
    });
    $$('[data-tutor-prompt]', panel).forEach((b) => b.addEventListener('click', () => sendAiMessage(b.dataset.tutorPrompt || '')));
    $$('[data-memory-prompt]', panel).forEach((b) => b.addEventListener('click', () => sendAiMessage(b.dataset.memoryPrompt || '')));
    $$('[data-memory-refresh]', panel).forEach((b) => b.addEventListener('click', refreshAiMemory));
    $$('[data-memory-history]', panel).forEach((d) => d.addEventListener('toggle', async () => {
      if (!d.open || d.dataset.loaded === '1') return;
      d.dataset.loaded = '1';
      const body = d.querySelector('[data-memory-history-body]');
      try {
        const q = new URLSearchParams({ limit: '8' });
        if (aiState.classId) q.set('classId', aiState.classId);
        const r = await api(`/api/assistant/memory/history?${q.toString()}`);
        const items = r.items || [];
        if (!items.length) { body.innerHTML = '<div class="small muted">还没有历史快照；点击「重建记忆」或完成新的学习后会自动记录变化。</div>'; return; }
        body.innerHTML = items.map((it) => {
          const sm = it.summary || {};
          return `<div class="ai-memory-history-item"><div class="ai-memory-history-time">${fmtDateTime(it.createdAt)}</div><div><b>${esc(sm.headline || '记忆更新')}</b><div class="small muted">掌握 ${Number(sm.counts?.mastered) || 0}/${Number(sm.counts?.totalNodes) || 0} · 待攻克错题 ${Number(sm.counts?.pendingWrong) || 0} · 到期复习 ${Number(sm.dueReviews) || 0}${sm.nextName ? ` · 下一步：${esc(sm.nextName)}` : ''}</div></div></div>`;
        }).join('');
      } catch (e) { d.dataset.loaded = ''; body.innerHTML = `<div class="small muted">加载失败：${esc(e.message || '')}</div>`; }
    }));
    $$('[data-tutor-toggle]', panel).forEach((b) => b.addEventListener('click', () => {
      aiState.tutorCollapsed = !aiState.tutorCollapsed;
      paintAiTutorPanel();
    }));
    $$('[data-tutor-scroll-chat]', panel).forEach((b) => b.addEventListener('click', () => {
      const target = $('#ai-composer') || $('#ai-thread');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const input = $('#ai-input');
      if (input) input.focus({ preventScroll: true });
    }));
    if (snap && !aiState.tutorCollapsed) mountAiTutor3d(panel, snap, focus ? focus.nodeId : null);
  }
  async function loadAiTutor(classId) {
    if (!state.me || state.me.role !== 'student') return;
    const seq = ++aiState.tutorRequestSeq;
    aiState.tutorLoading = true;
    aiState.tutorError = '';
    paintAiTutorPanel();
    try {
      const q = classId ? `?classId=${encodeURIComponent(classId)}` : '';
      const r = await api(`/api/assistant/tutor${q}`);
      if (seq !== aiState.tutorRequestSeq) return;
      aiState.tutor = r;
      aiState.tutorLoading = false;
      const ids = new Set((r.snapshot?.nodes || []).map((n) => n.id));
      if (!aiState.tutorFocusNode || !ids.has(aiState.tutorFocusNode)) aiState.tutorFocusNode = r.snapshot?.nextStep?.nodeId || null;
      paintAiTutorPanel();
      if (!aiState.messages.length) paintAiThread();
    } catch (e) {
      if (seq !== aiState.tutorRequestSeq) return;
      aiState.tutorLoading = false;
      aiState.tutorError = e.message || '加载失败';
      paintAiTutorPanel();
      if (!aiState.messages.length) paintAiThread();
    }
  }

  async function refreshAiMemory() {
    if (!state.me || state.me.role !== 'student') return;
    try {
      const q = new URLSearchParams();
      if (aiState.classId) q.set('classId', aiState.classId);
      q.set('refresh', '1');
      const r = await api(`/api/assistant/memory?${q.toString()}`);
      if (aiState.tutor) aiState.tutor.memory = r.memory || null;
      paintAiTutorPanel();
      toast('导师记忆已按最新学习记录重建', 'ok');
    } catch (e) { toast(e.message || '重建记忆失败', 'error'); }
  }

  function aiQuickPrompts() {
    const clsName = (aiState.classes.find((c) => Number(c.id) === Number(aiState.classId)) || {}).name || '';
    if (state.me.role === 'teacher') {
      return [
        { title: '班级学情速览', desc: clsName ? `先看「${clsName}」哪里最需要你出手` : '所带班级的整体状态与优先事项', prompt: clsName ? `帮我看看「${clsName}」的整体学情，哪里最需要优先关注？` : '帮我看一下所带班级的整体学情，哪些班需要优先关注？' },
        { title: '需要关注的学员', desc: '谁在掉队，原因是什么', prompt: clsName ? `「${clsName}」有哪些学员需要重点关注？原因是什么？` : '我班上有哪些学员需要重点关注？原因是什么？' },
        { title: '给预警学员发提醒', desc: '先拟好内容，你确认后再发送', prompt: clsName ? `给「${clsName}」的预警学员发一条学情提醒` : '给预警学员发一条学情提醒' },
        { title: '用题库拟小测草稿', desc: '抽 4 道题，生成未开放的草稿', prompt: clsName ? `帮我用「${clsName}」的班级题库拟一份随堂测验草稿，4 道题，选项乱序，3 次取最高` : '帮我用班级题库拟一份随堂测验草稿，4 道题，选项乱序，3 次取最高' },
      ];
    }
    const tutor = aiState.tutor;
    if (tutor && tutor.snapshot && tutor.config && tutor.config.enabled !== false) {
      const snap = tutor.snapshot;
      const focus = tutorFocusOf(snap, aiState.tutorFocusNode);
      const starters = Array.isArray(tutor.starters) ? tutor.starters.slice(0, 4) : [];
      const descs = [
        '导师按先修关系，一次只带你走一小步',
        '先用一个小问题看看你哪里卡住',
        '围绕这个知识点看例子或练一题',
        '把下一步复习安排清楚',
      ];
      const prompts = starters.map((prompt, i) => ({
        title: i === 0 && focus ? `从「${focus.name}」开始` : (prompt.length > 15 ? `${prompt.slice(0, 15)}…` : prompt),
        desc: descs[i] || '按老师配置的带学方式，陪你一步步查漏补缺',
        prompt,
      }));
      if (prompts.length) return prompts;
    }
    return [
      { title: '今天先做什么', desc: '把待办按紧急程度排一遍', prompt: '帮我排一下今天和这周的待办，按紧急程度列出，并告诉我先做哪一件。' },
      { title: '作业和测验', desc: '还有哪些没交、什么时候截止', prompt: '我有哪些作业和测验还没完成？分别什么时候截止？' },
      { title: '任务点与进度', desc: '哪一门最该先补', prompt: '我的任务点和课程进度怎么样？最该先补哪一块？' },
      { title: '复习建议', desc: '结合最近成绩找薄弱点', prompt: '结合我最近的测验和作业成绩，给我一份复习建议。' },
    ];
  }

  function aiWelcomeHtml() {
    const prompts = aiQuickPrompts();
    const clsName = (aiState.classes.find((c) => Number(c.id) === Number(aiState.classId)) || {}).name || '';
    const tutor = aiState.tutor;
    const tutorOn = state.me.role === 'student' && tutor && tutor.config && tutor.config.enabled !== false && tutor.snapshot;
    const who = state.me.role === 'teacher' && state.me.name === '超级管理员' ? '老师' : state.me.name;
    const tutorLead = tutorOn
      ? `我会按老师配置的「${esc(tutor.config.guidanceLabel || '引导式')}」方式，结合你的知识图谱（已掌握 ${tutor.snapshot.masteredCount}/${tutor.snapshot.totalNodes} 个知识点）和真实掌握情况，一次只推进一小步。你可以直接回答我的问题，也可以说“我卡住了”。`
      : '我会读你的课程进度、任务点、作业、测验与考试记录，帮你把下一步排清楚；讲题时只讲思路，不替你交答案。';
    return `<div class="ai-welcome${tutorOn ? ' ai-welcome-tutor' : ''}">
      <div class="ai-welcome-mark">${tutorOn ? '导' : '问'}</div>
      <h2>${tutorOn ? `${greeting()}，${esc(who)}。${esc(tutor.config.persona || 'AI 导师')}从现在开始陪你带学。` : `${greeting()}，${esc(who)}。今天想先解决哪件事？`}</h2>
      <p class="ai-welcome-lead">${state.me.role === 'teacher'
        ? '我会读你所带班级的实时学情：预警、待批改、测验掌握情况，再给出今天就能做的动作。所有写操作都会先出方案，等你点确认才执行。'
        : tutorLead}</p>
      ${state.me.role === 'teacher' ? `<details class="ai-welcome-more">
        <summary>查看评语模板与编程题出题格式</summary>
        <div class="ai-welcome-examples">
          <p><b>评语模板</b>：可用 <code>{name}</code> / <code>{score}</code> / <code>{title}</code>，按分数分段 <code>[分数>=90]… [60<=分数<90]… [其他]…</code>，从上到下命中第一段。</p>
          <p><b>编程题</b>：自定义题目含编程题时自动改生成正式考试草稿（编程题只用于正式考试）。格式：<code>1. 编程题：题干 语言：python 测试用例：2 3 => 5；10 20 => 30 参考答案：…</code></p>
        </div>
      </details>` : ''}
      <div class="ai-suggest-grid">
        ${prompts.map((p, i) => `<button type="button" class="ai-suggest" data-ai-prompt="${esc(p.prompt)}">
          <span class="ai-suggest-no">0${i + 1}</span>
          <span class="ai-suggest-txt"><b>${esc(p.title)}</b><em>${esc(p.desc)}</em></span>
          <span class="ai-suggest-arrow">→</span>
        </button>`).join('')}
      </div>
      <p class="ai-welcome-foot">${clsName ? `当前回答范围：${esc(clsName)}，可在上方切换` : '当前回答范围：全部班级'} · 只读取你有权限看到的数据${state.me.role === 'teacher' ? '；写操作须你点确认后才会执行' : ''}</p>
    </div>`;
  }

  function aiActionHtml(action, isLive = false) {
    if (!action) return '';
    const st = action.status || 'pending';
    const busy = isLive || (aiState.actionBusy && Number(aiState.actionBusy) === Number(action.id));
    const badge = st === 'pending' ? '待你确认' : st === 'executed' ? '已执行' : st === 'cancelled' ? '已取消' : st === 'expired' ? '已过期' : st === 'executing' ? '处理中' : st;
    const details = Array.isArray(action.details) ? action.details : [];
    const confirmLabel = action.type === 'remind_students' ? '确认发送提醒' : action.type === 'grade_homework_batch' ? '确认执行批改' : action.type === 'create_exam_draft' ? '确认生成考试草稿' : '确认生成草稿';
    let tail = '';
    if (st === 'executed') {
      const res = action.result || {};
      tail = `<div class="ai-action-result"><b>已完成</b><p>${esc(res.message || '动作已执行。')}</p>${res.link ? `<a class="btn small" href="${esc(res.link)}">去班级页查看 →</a>` : ''}</div>`;
    } else if (st === 'cancelled') {
      tail = '<p class="ai-action-done-note">已取消，平台数据没有改动。</p>';
    } else if (st === 'expired') {
      tail = '<p class="ai-action-done-note">方案已过期，平台数据没有改动。可以重新发一次。</p>';
    } else if (st === 'executing') {
      tail = '<p class="ai-action-done-note">正在执行，请稍候…</p>';
    }
    const acting = aiState.actionBusy && Number(aiState.actionBusy) === Number(action.id);
    const actions = st === 'pending'
      ? `<div class="ai-action-actions">
          <button type="button" class="btn primary" data-ai-action-confirm="${action.id}" ${busy ? 'disabled' : ''}>${acting ? '正在处理…' : esc(confirmLabel)}</button>
          <button type="button" class="btn" data-ai-action-cancel="${action.id}" ${busy ? 'disabled' : ''}>取消</button>
        </div>
        <p class="ai-action-note">${isLive ? '等回答写完后就可以确认。' : '只有你点确认后，平台才会真正执行；点取消不会改动任何数据。'}</p>`
      : '';
    return `<div class="ai-action-card ${esc(st)}"${isLive ? '' : ` data-ai-action-id="${action.id}"`}>
      <div class="ai-action-head">
        <span class="ai-action-kicker">${esc(action.TYPE_LABEL || '待确认动作')}</span>
        <span class="ai-action-badge ${esc(st)}">${esc(badge)}</span>
      </div>
      <p class="ai-action-summary">${esc(action.summary || '')}</p>
      ${details.length ? `<dl class="ai-action-details">${details.map((d) => `<div><dt>${esc(d.label || '')}</dt><dd>${esc(String(d.value == null ? '' : d.value))}</dd></div>`).join('')}</dl>` : ''}
      ${actions}${tail}
    </div>`;
  }

  // v0.21.0：AI 回答下方的课程原文引用（服务端检索内置课程后返回，点击可回看对应课时）
  function aiRefsHtml(refs) {
    if (!Array.isArray(refs) || !refs.length) return '';
    const kindLabel = (k) => (k === 'keypoints' ? '本节要点' : k === 'quiz' ? '自测解析' : k === 'intro' ? '导语' : k === 'resource' ? '课程资料' : '');
    const hasResource = refs.some((r) => r.kind === 'resource');
    const hasExternal = refs.some((r) => r.kind === 'external');
    const items = refs.slice(0, 6).map((r) => {
      if (r.kind === 'external') {
        return `<a class="ai-ref ai-ref-ext" href="${esc(r.url || '#')}" target="_blank" rel="noopener"><span class="ai-ref-head"><span class="ai-ref-kicker">外部参考 · 维基百科</span><span class="ai-ref-go">打开原文 ↗</span></span><span class="ai-ref-title">${esc(r.title || '外部条目')}</span>${r.snippet ? `<span class="ai-ref-preview">${esc(r.snippet)}</span>` : ''}</a>`;
      }
      if (r.kind === 'resource') {
        const href = `/api/resources/${encodeURIComponent(r.resourceId || '')}/download`;
        return `<a class="ai-ref ai-ref-resource" href="${href}" target="_blank" rel="noopener" download>
          <span class="ai-ref-head"><span class="ai-ref-kicker">课程资料${r.classId ? ` · 班级 ${esc(r.classId)}` : ''}</span><span class="ai-ref-go">打开资料 ↓</span></span>
          <span class="ai-ref-title">${esc(r.resourceTitle || r.lessonTitle || '课程资料')}</span>
          ${r.preview ? `<span class="ai-ref-preview">${esc(r.preview)}</span>` : ''}
        </a>`;
      }
      const lessonNo = Number(r.lesson) + 1;
      const kl = kindLabel(r.kind);
      const title = r.lessonTitle || r.heading || '';
      const sub = r.kind === 'section' && r.heading && r.heading !== r.lessonTitle ? ` · ${r.heading}` : '';
      const anchor = r.anchor ? `?sec=${encodeURIComponent(r.anchor)}` : '';
      return `<a class="ai-ref" href="#/learn/${esc(r.courseId)}/${Number(r.lesson) || 0}${anchor}">
        <span class="ai-ref-head"><span class="ai-ref-kicker">第 ${lessonNo} 课${kl ? ` · ${esc(kl)}` : ''}</span><span class="ai-ref-go">回看原文 →</span></span>
        <span class="ai-ref-title">${esc(title)}${esc(sub)}</span>
        ${r.preview ? `<span class="ai-ref-preview">${esc(r.preview)}</span>` : ''}
      </a>`;
    }).join('');
    return `<div class="ai-refs" aria-label="${hasResource || hasExternal ? '参考资料' : '参考课程原文'}">
      <div class="ai-refs-title"><span class="ai-refs-mark">文</span>${hasResource ? '参考资料 · 课程原文与班级资料' : hasExternal ? '参考课程原文与外部参考' : '参考课程原文'}<span class="ai-refs-count">${refs.length} 条</span></div>
      <div class="ai-refs-list">${items}</div>
    </div>`;
  }

  function aiMessageHtml(m, isLive = false, overrideMeta = null) {
    if (m.role === 'user') {
      return `<div class="ai-msg user">
        <div class="ai-msg-main"><div class="ai-msg-name">你</div><div class="ai-bubble">${esc(m.content).replace(/\n/g, '<br/>')}</div></div>
      </div>`;
    }
    const meta = overrideMeta || m.meta || {};
    const tags = [];
    if (meta.contextLabel) tags.push(`参考：${meta.contextLabel}`);
    if (meta.mock) tags.push('演示模式');
    if (meta.aborted || m.aborted) tags.push('已停止生成');
    const body = isLive
      ? `<div id="ai-live-body">${m.content ? renderAiMarkdown(m.content) : '<div class="ai-typing"><i></i><i></i><i></i><span>正在整理…</span></div>'}</div>`
      : renderAiMarkdown(m.content);
    return `<div class="ai-msg assistant">
      <div class="ai-avatar">问</div>
      <div class="ai-msg-main">
        <div class="ai-msg-name">学习不通 AI${!meta.mock && meta.model ? ` · ${esc(meta.model)}` : ''}</div>
        <div class="ai-bubble">${body}</div>
        ${aiRefsHtml(meta.references)}
        ${meta.action ? aiActionHtml(meta.action, isLive) : ''}
        ${tags.length ? `<div class="ai-msg-tags">${tags.map((t) => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
      </div>
    </div>`;
  }

  function scrollAiThread(force = false) {
    const el = $('#ai-thread');
    if (!el) return;
    if (force || el.scrollHeight - el.scrollTop - el.clientHeight < 180) el.scrollTop = el.scrollHeight;
  }

  function paintAiThread() {
    const el = $('#ai-thread');
    if (!el) return;
    if (!aiState.messages.length) {
      el.innerHTML = aiWelcomeHtml();
      $$('[data-ai-prompt]', el).forEach((b) => b.addEventListener('click', () => sendAiMessage(b.dataset.aiPrompt)));
      return;
    }
    const lastIdx = aiState.messages.length - 1;
    el.innerHTML = aiState.messages.map((m, i) => aiMessageHtml(m, i === lastIdx && aiState.streaming, i === lastIdx && aiState.streaming ? aiState.meta : null)).join('');
    $$('.ai-msg.assistant .ai-bubble', el).forEach((bubble) => renderMathInDom(bubble));
    highlightCodeIn(el);
    $$('[data-ai-action-confirm]', el).forEach((b) => b.addEventListener('click', () => resolveAiAction(Number(b.dataset.aiActionConfirm), 'confirm')));
    $$('[data-ai-action-cancel]', el).forEach((b) => b.addEventListener('click', () => resolveAiAction(Number(b.dataset.aiActionCancel), 'cancel')));
    scrollAiThread(true);
  }

  async function resolveAiAction(actionId, kind) {
    if (aiState.streaming) { toast('当前回答还没结束，等一等再确认', 'error'); return; }
    if (aiState.actionBusy) return;
    const msg = aiState.messages.find((m) => m.meta && m.meta.action && Number(m.meta.action.id) === Number(actionId));
    if (!msg) return;
    aiState.actionBusy = Number(actionId);
    paintAiThread();
    try {
      const r = await api(`/api/assistant/actions/${actionId}/${kind === 'confirm' ? 'confirm' : 'cancel'}`, { method: 'POST', body: {} });
      msg.meta.action = r.action;
      if (kind === 'confirm') toast((r.action.result && r.action.result.message) || '动作已执行', 'ok');
      else toast('已取消，平台数据没有改动', 'ok');
    } catch (e) {
      toast(e.message || '操作失败', 'error');
      try {
        const d = await api(`/api/assistant/conversations/${aiState.activeId}`);
        const fresh = (d.messages || []).find((m) => m.meta && m.meta.action && Number(m.meta.action.id) === Number(actionId));
        if (fresh) msg.meta.action = fresh.meta.action;
      } catch { /* 刷新失败保留原状态 */ }
    } finally {
      aiState.actionBusy = null;
      paintAiThread();
    }
  }

  function paintAiConversations() {
    const list = $('#ai-conv-list');
    if (!list) return;
    const side = list.closest('.assistant-side');
    if (side) side.classList.toggle('is-empty', !aiState.conversations.length);
    if (!aiState.conversations.length) {
      list.innerHTML = '<div class="ai-conv-empty">还没有对话。<br/>问出第一个问题，这里会替你留着记录。</div>';
      return;
    }
    list.innerHTML = aiState.conversations.map((c) => `<div class="ai-conv-item${Number(c.id) === Number(aiState.activeId) ? ' active' : ''}">
      <button type="button" class="ai-conv-open" data-ai-open="${c.id}">
        <span class="ai-conv-title">${esc(c.title || '新的对话')}</span>
        <span class="ai-conv-meta">${c.className ? `${esc(c.className)} · ` : ''}${esc(aiTimeShort(c.updatedAt))}</span>
      </button>
      <button type="button" class="ai-conv-del" data-ai-del="${c.id}" title="删除对话" aria-label="删除对话「${esc(c.title || '新的对话')}」">×</button>
    </div>`).join('');
    $$('[data-ai-open]', list).forEach((b) => b.addEventListener('click', () => openAiConversation(Number(b.dataset.aiOpen))));
    $$('[data-ai-del]', list).forEach((b) => b.addEventListener('click', (ev) => { ev.stopPropagation(); deleteAiConversation(Number(b.dataset.aiDel)); }));
  }

  function aiClassOptionsHtml() {
    const opts = ['<option value="">全部班级（总览）</option>'];
    aiState.classes.forEach((c) => {
      opts.push(`<option value="${c.id}"${Number(aiState.classId) === Number(c.id) ? ' selected' : ''}>${esc(c.name)}</option>`);
    });
    return opts.join('');
  }

  function makeAiScopeHint() {
    if (!aiState.classes.length) return '暂时没有班级数据，也可以直接提问';
    const c = aiState.classes.find((x) => Number(x.id) === Number(aiState.classId));
    return c ? `本次回答会参考：${c.name}` : (state.me.role === 'teacher' ? '本次回答会参考你全部班级的学情' : '本次回答会参考你全部班级的学习数据');
  }

  function paintAiStatus() {
    const badge = $('#ai-status-badge');
    const st = aiState.status || {};
    if (badge) {
      if (st.online === false) { badge.className = 'ai-status offline'; badge.textContent = 'AI 引擎离线'; }
      else if (st.mock) { badge.className = 'ai-status mock'; badge.textContent = '演示模式'; }
      else if (st.pool && st.pool.enabled) {
        const active = (st.model && st.model !== '免费模型池') ? st.model : (st.pool.activeModel || '');
        badge.className = 'ai-status online';
        badge.textContent = `免费模型池在线${active ? ` · ${active}` : ''}`;
      }
      else { badge.className = 'ai-status online'; badge.textContent = `StudyFlow 引擎在线${st.model ? ` · ${st.model}` : ''}`; }
    }
    paintAiScopeNote();
  }

  function paintAiScopeNote() {
    const note = $('#ai-mock-note');
    const hint = $('#ai-hint');
    const offline = aiState.status && aiState.status.online === false;
    if (note) {
      if (offline) {
        note.innerHTML = '<span>AI 引擎暂时没有连上。</span><button type="button" class="link-btn ai-retry-link" id="ai-retry-btn">重新检测</button>';
      } else if (aiState.status && aiState.status.mock) {
        note.innerHTML = '<span>本地演示模式：回答来自演示网关，接入真实模型后自动切换。</span>';
      } else if (aiState.status && aiState.status.pool && aiState.status.pool.enabled) {
        const p = aiState.status.pool;
        note.innerHTML = `<span>回答由学习不通 AI 从免费模型池自动挑选生成，用完一个就换下一个（当前 ${Number(p.available) || 0}/${Number(p.total) || 0} 个可用）。</span>`;
      } else {
        note.innerHTML = '<span>回答由 StudyFlow 学习引擎生成，并已结合平台实时数据。</span>';
      }
      const retry = $('#ai-retry-btn');
      if (retry) retry.addEventListener('click', refreshAiStatus);
    }
    if (hint) hint.textContent = makeAiScopeHint();
    const input = $('#ai-input');
    const send = $('#ai-send-btn');
    if (input) input.disabled = !!offline;
    if (send) send.disabled = !!offline || aiState.streaming;
  }

  async function refreshAiStatus() {
    try {
      const r = await api('/api/assistant/status');
      aiState.status = r.assistant;
    } catch { /* 保持离线展示 */ }
    paintAiStatus();
    if (aiState.status && aiState.status.online) toast('AI 引擎已连接', 'ok');
  }

  function syncAiClassSelect() {
    const sel = $('#ai-class-select');
    if (sel) sel.innerHTML = aiClassOptionsHtml();
    paintAiScopeNote();
  }

  function setAiComposerBusy(busy) {
    const send = $('#ai-send-btn');
    const stop = $('#ai-stop-btn');
    const input = $('#ai-input');
    if (send) send.disabled = busy || (aiState.status && aiState.status.online === false);
    if (stop) stop.classList.toggle('hidden', !busy);
    if (input) input.readOnly = busy;
  }

  function autoGrowAiInput() {
    const el = $('#ai-input');
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(210, Math.max(78, el.scrollHeight))}px`;
  }

  async function openAiConversation(id) {
    if (aiState.streaming) { toast('当前回答还没结束，先等一等或点停止', 'error'); return; }
    try {
      const d = await api(`/api/assistant/conversations/${id}`);
      aiState.activeId = d.conversation.id;
      aiState.messages = (d.messages || []).map((m) => ({ ...m }));
      aiState.classId = d.conversation.classId || null;
      aiState.meta = null;
      syncAiClassSelect();
      if (state.me.role === 'student') loadAiTutor(aiState.classId);
      paintAiThread();
      paintAiConversations();
    } catch (e) { toast(e.message, 'error'); }
  }

  function newAiConversation() {
    if (aiState.streaming) { toast('当前回答还没结束，先等一等或点停止', 'error'); return; }
    aiState.activeId = null;
    aiState.messages = [];
    aiState.meta = null;
    paintAiThread();
    paintAiConversations();
    const input = $('#ai-input');
    if (input) input.focus({ preventScroll: true });
  }

  async function deleteAiConversation(id) {
    if (aiState.streaming) { toast('当前回答还没结束，先等一等或点停止', 'error'); return; }
    if (!window.confirm('删除这段对话？删除后无法恢复。')) return;
    try {
      await api(`/api/assistant/conversations/${id}`, { method: 'DELETE' });
      aiState.conversations = aiState.conversations.filter((c) => Number(c.id) !== Number(id));
      if (Number(aiState.activeId) === Number(id)) {
        aiState.activeId = null; aiState.messages = []; aiState.meta = null;
        paintAiThread();
      }
      paintAiConversations();
      toast('对话已删除', 'ok');
    } catch (e) { toast(e.message, 'error'); }
  }

  async function changeAiClass(value) {
    aiState.classId = value ? Number(value) : null;
    if (aiState.activeId) {
      try {
        const d = await api(`/api/assistant/conversations/${aiState.activeId}`, { method: 'PATCH', body: { classId: aiState.classId } });
        const i = aiState.conversations.findIndex((c) => Number(c.id) === Number(aiState.activeId));
        if (i >= 0) aiState.conversations[i] = { ...aiState.conversations[i], ...d.conversation };
        paintAiConversations();
      } catch (e) { toast(e.message, 'error'); }
    }
    paintAiScopeNote();
    if (state.me.role === 'student') loadAiTutor(aiState.classId);
    if (!aiState.messages.length) paintAiThread();
  }

  async function sendAiMessage(raw) {
    const message = String(raw || '').trim();
    if (!message || aiState.streaming) return;
    if (!aiState.status || aiState.status.online === false) { toast('AI 引擎暂不可用，请稍后再试', 'error'); return; }
    if (message.length > 4000) { toast('单条提问请控制在 4000 字以内', 'error'); return; }
    aiState.streaming = true;
    aiState.meta = null;
    const input = $('#ai-input');
    if (input) { input.value = ''; autoGrowAiInput(); }
    aiState.messages.push({ role: 'user', content: message });
    aiState.messages.push({ role: 'assistant', content: '', streaming: true });
    setAiComposerBusy(true);
    paintAiThread();
    let convId = aiState.activeId;
    try {
      if (!convId) {
        const c = await api('/api/assistant/conversations', { method: 'POST', body: { classId: aiState.classId } });
        convId = c.conversation.id;
        aiState.activeId = convId;
        aiState.conversations.unshift(c.conversation);
        paintAiConversations();
      }
      const ac = new AbortController();
      aiState.abort = ac;
      const res = await fetch(`/api/assistant/conversations/${convId}/messages`, {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, classId: aiState.classId, focusNode: aiState.tutorFocusNode || undefined }),
        signal: ac.signal,
      });
      if (!res.ok) {
        let err = `发送失败（${res.status}）`;
        try { const d = await res.json(); if (d && d.error) err = d.error; } catch { /* ignore */ }
        throw new Error(err);
      }
      const handleAiStreamPayload = (data) => {
        if (!data || data === '[DONE]') return;
        let evt;
        try { evt = JSON.parse(data); } catch { return; }
        if (evt.meta) {
          aiState.meta = evt.meta;
          if (evt.meta.conversationTitle) {
            const c = aiState.conversations.find((x) => Number(x.id) === Number(convId));
            if (c) c.title = evt.meta.conversationTitle;
          }
          if (evt.meta.classId) { aiState.classId = evt.meta.classId; syncAiClassSelect(); }
          if (evt.meta.action) {
            const lastMsg = aiState.messages[aiState.messages.length - 1];
            if (lastMsg) lastMsg.meta = { ...(lastMsg.meta || {}), action: evt.meta.action };
            paintAiThread();
          }
          if (Array.isArray(evt.meta.references) && evt.meta.references.length) {
            const lastMsg = aiState.messages[aiState.messages.length - 1];
            if (lastMsg) lastMsg.meta = { ...(lastMsg.meta || {}), references: evt.meta.references };
            paintAiThread();
          }
          paintAiConversations();
          paintAiStatus();
        }
        if (typeof evt.model === 'string' && evt.model) {
          if (aiState.meta) aiState.meta = { ...aiState.meta, model: evt.model, mock: false };
          const last = aiState.messages[aiState.messages.length - 1];
          if (last) {
            last.meta = { ...(last.meta || {}), model: evt.model, mock: false };
            const nameEl = document.querySelector('#ai-thread .ai-msg.assistant:last-child .ai-msg-name');
            if (nameEl) nameEl.textContent = `学习不通 AI · ${evt.model}`;
          }
        }
        if (typeof evt.delta === 'string' && evt.delta) {
          const last = aiState.messages[aiState.messages.length - 1];
          last.content += evt.delta;
          const live = $('#ai-live-body');
          if (live) live.innerHTML = renderAiMarkdown(last.content);
          scrollAiThread();
        }
        if (typeof evt.error === 'string' && evt.error) {
          const last = aiState.messages[aiState.messages.length - 1];
          last.content = `${last.content ? `${last.content}\n\n` : ''}> 出错了：${evt.error}`;
          last.error = evt.error;
          const live = $('#ai-live-body');
          if (live) live.innerHTML = renderAiMarkdown(last.content);
        }
      };
      // 标准 SSE 解析交给 eventsource-parser，浏览器只负责逐事件更新界面
      const sseParser = createSseParser({
        onEvent(sseEvent) {
          if (sseEvent && typeof sseEvent.data === 'string') handleAiStreamPayload(sseEvent.data);
        },
      });
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sseParser.feed(decoder.decode(value, { stream: true }));
      }
      sseParser.feed(decoder.decode());
      const last = aiState.messages[aiState.messages.length - 1];
      if (last) {
        last.streaming = false;
        if (!last.content.trim()) last.content = '这次没有收到回答。可以再试一次，或换一种问法。';
        if (aiState.meta) last.meta = { ...(last.meta || {}), ...aiState.meta };
      }
      try {
        const list = await api('/api/assistant/conversations');
        aiState.conversations = list.conversations || [];
        paintAiConversations();
      } catch { /* 列表刷新失败不影响当前回答 */ }
    } catch (e) {
      const last = aiState.messages[aiState.messages.length - 1];
      if (last && last.streaming) {
        last.streaming = false;
        if (e && e.name === 'AbortError') {
          last.content = last.content ? `${last.content}\n\n（已停止生成）` : '已停止生成。';
        } else {
          last.content = last.content ? `${last.content}\n\n> ${e.message || '网络异常'}` : `抱歉，这次没有回答成功：${e.message || '网络异常'}`;
        }
      }
    } finally {
      aiState.streaming = false;
      aiState.abort = null;
      setAiComposerBusy(false);
      paintAiThread();
      const inputEl = $('#ai-input');
      if (inputEl) inputEl.focus({ preventScroll: true });
    }
  }

  function paintAssistantShell() {
    const st = aiState.status || {};
    const isStudent = state.me.role === 'student';
    appEl.innerHTML = `
    ${topbar()}
    <main class="page assistant-page${isStudent ? ' assistant-page-tutor' : ''}">
      <div class="assistant-head">
        <div>
          <div class="eyebrow">${isStudent ? 'AI 学习导师 · StudyFlow 引擎' : 'AI 助手 · StudyFlow 引擎'}</div>
          <h1>${isStudent ? 'AI 学习导师' : '学习不通 AI 助手'}</h1>
          <p class="sub">${isStudent
            ? '结合你的知识图谱和真实掌握情况，按老师配置的带学方式，一次一小步查漏补缺；课程、作业、测验问题也可以直接问。'
            : '课程、作业、测验和学情，都可以从这里问起。回答会结合你当前能看到的数据。'}</p>
        </div>
        <div class="assistant-head-actions">
          <span id="ai-status-badge" class="ai-status ${st.online === false ? 'offline' : st.mock ? 'mock' : 'online'}"></span>
          <button type="button" class="btn" id="v12-ocr-btn">图片转文字</button>
          <button type="button" class="btn" id="v12-usage-btn">用量与成本</button>
          <button type="button" class="btn" id="ai-export-btn">导出 Markdown</button>
          <button type="button" class="btn" id="ai-fav-btn">收藏最近回答</button>
          <button type="button" class="btn" id="ai-notes-btn">我的笔记</button>
          <button type="button" class="btn primary" id="ai-new-btn">＋ 新对话</button>
        </div>
      </div>
      <div class="assistant-layout">
        <aside class="assistant-side card">
          <div class="ai-side-head">
            <h2>我的对话</h2>
            <button type="button" class="btn small ai-side-new" id="ai-new-btn-mobile">＋ 新对话</button>
          </div>
          <div id="ai-conv-list" class="ai-conv-list"></div>
        </aside>
        <section class="assistant-main card">
          <div id="ai-tutor-slot">${isStudent ? aiTutorPanelHtml() : ''}</div>
          <div class="ai-main-top">
            <div class="ai-scope">
              <label for="ai-class-select">回答范围</label>
              <select id="ai-class-select" class="input">${aiClassOptionsHtml()}</select>
            </div>
            <div id="ai-mock-note" class="ai-mode-note"></div>
          </div>
          <div id="ai-thread" class="ai-thread" aria-live="polite"></div>
          <form id="ai-composer" class="ai-composer">
            <textarea id="ai-input" class="ai-input" rows="2" maxlength="4000" placeholder="${isStudent ? '回答导师的问题，或直接说出你卡住的地方…（Enter 发送，Shift + Enter 换行）' : '问问课程、作业、考试或学情…（Enter 发送，Shift + Enter 换行）'}"></textarea>
            <div class="ai-composer-foot">
              <span class="ai-composer-hint" id="ai-hint">${esc(makeAiScopeHint())}</span>
              <div class="ai-composer-btns">
                <button type="button" class="btn hidden" id="ai-stop-btn">停止</button>
                <button type="submit" class="btn primary" id="ai-send-btn">发送</button>
              </div>
            </div>
          </form>
        </section>
      </div>
    </main>`;
    bindTopbar();
    paintAiStatus();
    paintAiTutorPanel();
  }

  function bindAiEvents() {
    const form = $('#ai-composer');
    const input = $('#ai-input');
    if (form) form.addEventListener('submit', (ev) => { ev.preventDefault(); sendAiMessage(input ? input.value : ''); });
    if (input) {
      input.addEventListener('input', autoGrowAiInput);
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
          ev.preventDefault();
          sendAiMessage(input.value);
        }
      });
      autoGrowAiInput();
    }
    const stop = $('#ai-stop-btn');
    if (stop) stop.addEventListener('click', () => { if (aiState.abort) aiState.abort.abort(); });
    const sel = $('#ai-class-select');
    if (sel) sel.addEventListener('change', () => changeAiClass(sel.value));
    const n1 = $('#ai-new-btn');
    if (n1) n1.addEventListener('click', newAiConversation);
    const n2 = $('#ai-new-btn-mobile');
    if (n2) n2.addEventListener('click', newAiConversation);
    const exp = $('#ai-export-btn');
    if (exp) exp.addEventListener('click', () => {
      const msgs = aiState.messages || [];
      if (!msgs.length) { toast('当前对话还没有内容可导出', 'error'); return; }
      const lines = [`# 学习不通 AI 对话导出`, '', `- 导出时间：${new Date().toLocaleString('zh-CN', { hour12: false })}`, `- 角色：${state.me.role === 'teacher' ? '教师' : '学员'}`, `- 范围：${makeAiScopeHint()}`, ''];
      msgs.forEach((m) => {
        const who = m.role === 'user' ? '我' : '学习不通 AI';
        lines.push(`## ${who}`, '', String(m.content || '').trim() || '（空）', '');
        const refs = m.meta && Array.isArray(m.meta.references) ? m.meta.references : [];
        if (refs.length) {
          lines.push('### 参考来源', '');
          refs.forEach((r) => {
            if (r.kind === 'resource') lines.push(`- 课程资料《${r.resourceTitle || r.lessonTitle || ''}》: /api/resources/${r.resourceId}/download`);
            else lines.push(`- 第 ${Number(r.lesson) + 1} 课《${r.lessonTitle || ''}》${r.heading ? ` · ${r.heading}` : ''}: #/learn/${r.courseId}/${Number(r.lesson) || 0}${r.anchor ? `?sec=${r.anchor}` : ''}`);
          });
          lines.push('');
        }
      });
      const md = lines.join('\n');
      try {
        const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `学习不通-AI对话-${new Date().toISOString().slice(0, 10)}.md`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        toast('已导出 Markdown 学习笔记', 'ok');
      } catch { copyText(md, '已复制 Markdown 到剪贴板'); }
    });
    const fav = $('#ai-fav-btn');
    if (fav) fav.addEventListener('click', async () => {
      const last = [...(aiState.messages || [])].reverse().find((m) => m.role === 'assistant' && String(m.content || '').trim());
      if (!last) { toast('还没有可收藏的 AI 回答', 'error'); return; }
      fav.disabled = true;
      try {
        await api('/api/assistant/favorites', { method: 'POST', body: { conversationId: aiState.activeId || null, messageId: last.id || null, content: last.content } });
        toast('已收藏到「我的笔记」', 'ok');
      } catch (e) { toast(e.message, 'error'); }
      fav.disabled = false;
    });
    const notes = $('#ai-notes-btn');
    if (notes) notes.addEventListener('click', async () => {
      notes.disabled = true;
      try {
        const r = await api('/api/assistant/favorites');
        const items = r.items || [];
        const mask = document.createElement('div');
        mask.className = 'modal-mask ai-notes-mask';
        mask.innerHTML = `<div class="modal-card ai-notes-card" role="dialog" aria-modal="true" aria-label="我的 AI 笔记">
          <div class="modal-head"><h3>我的 AI 笔记 · 收藏的回答</h3><button class="link-btn" type="button" data-notes-close>关闭</button></div>
          <div class="modal-body">${items.length ? items.map((it) => `<article class="ai-note-item"><div class="ai-note-top"><b>${esc(it.title || '收藏的回答')}</b><span class="small muted">${fmtDateTime(it.createdAt)}</span></div><div class="ai-note-body">${renderAiMarkdown(it.content || '')}</div><div class="ai-note-foot"><button type="button" class="link-btn" data-note-del="${it.id}">删除收藏</button></div></article>`).join('') : '<div class="empty">还没有收藏。与 AI 导师对话后，点「收藏最近回答」把关键结论留在这里。</div>'}</div>
        </div>`;
        document.body.appendChild(mask);
        state.modal = mask;
        const close = () => { mask.remove(); if (state.modal === mask) state.modal = null; };
        mask.querySelector('[data-notes-close]').addEventListener('click', close);
        mask.addEventListener('click', (ev) => { if (ev.target === mask) close(); });
        mask.querySelectorAll('[data-note-del]').forEach((b) => b.addEventListener('click', async () => {
          b.disabled = true;
          try { await api(`/api/assistant/favorites/${b.dataset.noteDel}`, { method: 'DELETE' }); b.closest('.ai-note-item').remove(); toast('已删除收藏', 'ok'); }
          catch (e) { toast(e.message, 'error'); b.disabled = false; }
        }));
      } catch (e) { toast(e.message, 'error'); }
      notes.disabled = false;
    });
  }

  async function renderAssistant(params = new URLSearchParams()) {
    clearTimer();
    closeModal();
    window.scrollTo(0, 0);
    if (!state.me) return renderLogin();
    if (aiState.roleKey !== state.me.role) {
      Object.assign(aiState, {
        roleKey: state.me.role, status: null, conversations: [], activeId: null, messages: [],
        classes: [], classId: null, streaming: false, abort: null, meta: null,
        tutor: null, tutorLoading: false, tutorError: '', tutorFocusNode: null, tutorRequestSeq: 0, tutorCollapsed: false, tutorView: null, tutor3d: null, tutor3dSeq: 0,
      });
    }
    const classParam = Number(params.get('classId') || 0) || null;
    const nodeParam = (params.get('node') || '').slice(0, 32) || null;
    if (classParam) aiState.classId = classParam;
    if (nodeParam) aiState.tutorFocusNode = nodeParam;
    aiState.tutorCollapsed = false;
    appEl.innerHTML = `${topbar()}<main class="page"><div class="card"><div class="empty">正在准备 AI 助手…</div></div></main>`;
    bindTopbar();
    try {
      const [statusRes, convRes, classes] = await Promise.all([
        api('/api/assistant/status'),
        api('/api/assistant/conversations'),
        state.me.role === 'teacher' ? api('/api/teacher/classes') : api('/api/student/classes'),
      ]);
      if (!state.me) return;
      aiState.status = statusRes.assistant;
      aiState.conversations = convRes.conversations || [];
      aiState.classes = (classes.classes || []).map((c) => ({ id: c.id, name: c.name }));
      if (classParam && aiState.classes.some((c) => Number(c.id) === Number(classParam))) aiState.classId = classParam;
      if (aiState.activeId && !aiState.conversations.some((c) => Number(c.id) === Number(aiState.activeId))) {
        aiState.activeId = null; aiState.messages = [];
      }
      if (!aiState.activeId && !aiState.messages.length && aiState.conversations.length) {
        const first = aiState.conversations[0];
        const d = await api(`/api/assistant/conversations/${first.id}`);
        aiState.activeId = first.id;
        aiState.messages = d.messages || [];
        aiState.classId = classParam || d.conversation.classId || null;
      }
      if (state.me.role === 'student') {
        try {
          const q = aiState.classId ? `?classId=${encodeURIComponent(aiState.classId)}` : '';
          aiState.tutor = await api(`/api/assistant/tutor${q}`);
          aiState.tutorError = '';
          if (!aiState.tutorFocusNode) aiState.tutorFocusNode = aiState.tutor.snapshot?.nextStep?.nodeId || null;
        } catch (e) { aiState.tutorError = e.message || '加载失败'; }
      }
    } catch (e) {
      if (!state.me) return;
      appEl.innerHTML = `${topbar()}<main class="page"><div class="card"><div class="empty"><div class="big">!</div>${esc(e.message || '加载 AI 助手失败')}</div></div></main>`;
      bindTopbar();
      return;
    }
    paintAssistantShell();
    paintAiThread();
    paintAiConversations();
    bindAiEvents();
    if (v12) v12.afterAssistant();
    try {
      const prefill = sessionStorage.getItem('studyflow_ai_prefill');
      if (prefill) {
        sessionStorage.removeItem('studyflow_ai_prefill');
        const inputEl = $('#ai-input');
        if (inputEl) {
          inputEl.value = prefill;
          inputEl.dispatchEvent(new Event('input', { bubbles: true }));
          inputEl.focus();
          inputEl.setSelectionRange(prefill.length, prefill.length);
        }
      }
    } catch { /* ignore */ }
    if (v12) v12.afterAssistant();
  }

  // ------------------------------------------------------------------ 路由
  function route() {
    clearTimer();
    closeModal();
    disposeCodeEditors(false);
    disposeAnalysisCharts();
    disposeDeepViz();
    disposeMlViz();
    disposeDeepToolbox();
    disposeTutor3d();
    setObsTheme(false);
    const screenMatch = /^#\/screen\/(\d+)\?key=([A-Za-z0-9]+)/.exec(location.hash || '');
    if (screenMatch) return renderScreen(Number(screenMatch[1]), screenMatch[2]);
    window.scrollTo(0, 0);
    if (v12 && v12.route()) return;
    const hash = location.hash || '';
    const liveMatch = /^#\/live\/(\d+)$/.exec(hash);
    if (liveMatch) return renderLivePage(Number(liveMatch[1]));
    if (hash === '#/resources') return renderResourcesPage();
    const learnMatch = /^#\/learn(?:\/([a-z0-9-]+)(?:\/(\d+|toolbox))?(?:\?[^#]*)?)?$/.exec(hash);
    if (learnMatch) return renderLearnPage(learnMatch[1] || '', learnMatch[2] == null ? '' : learnMatch[2]);
    if (!state.me) { renderLogin(); return; }
    const analysisRoute = /^#\/analysis(?:\?(.*))?$/.exec(hash);
    if (analysisRoute) {
      const aq = new URLSearchParams(analysisRoute[1] || '');
      return state.me.role === 'teacher' ? renderTeacherAnalysis(aq) : renderStudentAnalysis(aq);
    }
    const aiRoute = /^#\/assistant(?:\?(.*))?$/.exec(hash);
    if (aiRoute) return renderAssistant(new URLSearchParams(aiRoute[1] || ''));
    const isTeacher = state.me.role === 'teacher';
    const cbeRoute = /^#\/teacher\/course-editor(?:\?(.*))?$/.exec(hash);
    if (isTeacher && cbeRoute) return renderCourseBlockEditor(new URLSearchParams(cbeRoute[1] || ''));
    if (isTeacher) {
      // 防止把学员本地缓存的 hash 带到教师端
      const m = /^#\/teacher\/class\/(\d+)(?:\?(.*))?$/.exec(hash);
      if (m) return renderTeacherClass(Number(m[1]), new URLSearchParams(m[2] || ''));
      if (hash !== '#/teacher') { history.replaceState(null, '', '#/teacher'); }
      return renderTeacherHome();
    }
    if (hash === '#/review') return renderReviewPage();
    const tpRoute = /^#\/student\/practice\/(\d+)$/.exec(hash);
    if (tpRoute) return renderTargetedPractice(Number(tpRoute[1]));
    const wbRoute = /^#\/student\/wrong-book(?:\?(.*))?$/.exec(hash);
    if (wbRoute) return renderWrongBook(new URLSearchParams(wbRoute[1] || ''));
    const wpm = /^#\/student\/wrong-practice\/(\d+)$/.exec(hash);
    if (wpm) return renderWrongPractice(Number(wpm[1]));
    const qm = /^#\/student\/quiz\/(\d+)$/.exec(hash);
    if (qm) return renderStudentQuiz(Number(qm[1]));
    const em = /^#\/student\/exam\/(\d+)$/.exec(hash);
    if (em) return renderStudentExam(Number(em[1]));
    const hm = /^#\/student\/homework\/(\d+)$/.exec(hash);
    if (hm) return renderStudentHomework(Number(hm[1]));
    const m = /^#\/student\/class\/(\d+)(?:\?(.*))?$/.exec(hash);
    if (m) return renderStudentClass(Number(m[1]), new URLSearchParams(m[2] || ''));
    const studentHomeRoute = /^#\/student(?:\?(.*))?$/.exec(hash);
    if (studentHomeRoute) return renderStudentHome(new URLSearchParams(studentHomeRoute[1] || ''));
    if (hash !== '#/student') { history.replaceState(null, '', '#/student'); }
    return renderStudentHome();
  }

  v12 = initV12({ state, appEl, api, esc, toast, topbar, bindTopbar, closeModal, fmtDateTime, learnInline, $, $$ });
  window.addEventListener('hashchange', route);
  window.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeModal(); });

  (async function boot() {
    const screenMatch = /^#\/screen\/(\d+)\?key=([A-Za-z0-9]+)/.exec(location.hash || '');
    if (screenMatch) { renderScreen(Number(screenMatch[1]), screenMatch[2]); return; }
    const liveBoot = /^#\/live\/(\d+)$/.exec(location.hash || '');
    if (liveBoot) { renderLivePage(Number(liveBoot[1])); return; }
    try {
      const d = await api('/api/me');
      state.me = d.user;
      state.links = d.links;
      route();
    } catch {
      const bootHash = location.hash || '';
      const bootLearn = /^#\/learn(?:\/([a-z0-9-]+)(?:\/(\d+|toolbox))?(?:\?[^#]*)?)?$/.exec(bootHash);
      if (v12 && v12.route()) { /* 公开页：重置密码 / 证书验证 */ }
      else if (bootLearn) renderLearnPage(bootLearn[1] || '', bootLearn[2] == null ? '' : bootLearn[2]);
      else if (bootHash === '#/resources') renderResourcesPage();
      else renderLogin();
    }
    checkAppUpdate();
    if ('serviceWorker' in navigator && window.isSecureContext) {
      navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then((reg) => { document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); }); }).catch(() => {});
    }
  })();
})();
