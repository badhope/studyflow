// v0.19.0 ECharts 学习分析图表：学员章节雷达 / 知识点分布，教师章节掌握率 / 学员进度对比
let activeCharts = [];
let resizeBound = false;

function ensureResize() {
  if (resizeBound) return;
  resizeBound = true;
  window.addEventListener('resize', () => {
    activeCharts.forEach((c) => { try { c.resize(); } catch { /* ignore */ } });
  });
}

export function disposeAnalysisCharts() {
  activeCharts.forEach((c) => { try { c.dispose(); } catch { /* ignore */ } });
  activeCharts = [];
}

function chartTheme() {
  const body = document.body;
  const dark = body.classList.contains('theme-observatory') && !body.classList.contains('theme-observatory-light');
  if (dark) {
    return {
      dark: true, text: '#d9f8ec', muted: '#84a9a1', grid: 'rgba(126,220,197,.16)',
      teal: '#43c9ae', amber: '#f0b35e', violet: '#b9a4ff', red: '#ff8e8e',
      tooltipBg: 'rgba(6,26,28,.94)', tooltipBorder: 'rgba(126,220,197,.28)', axis: 'rgba(126,220,197,.35)',
      area: 'rgba(67,201,174,.2)', pie: ['#43c9ae', '#f0b35e', '#66847e'],
    };
  }
  return {
    dark: false, text: '#173c36', muted: '#5f7d75', grid: 'rgba(23,60,54,.12)',
    teal: '#0f8f7a', amber: '#d98b3a', violet: '#7b6bc7', red: '#d9534f',
    tooltipBg: 'rgba(255,253,247,.97)', tooltipBorder: 'rgba(23,60,54,.18)', axis: 'rgba(23,60,54,.28)',
    area: 'rgba(15,143,122,.18)', pie: ['#0f8f7a', '#d98b3a', '#b9c9c2'],
  };
}

function baseTooltip(t) {
  return {
    backgroundColor: t.tooltipBg,
    borderColor: t.tooltipBorder,
    borderWidth: 1,
    textStyle: { color: t.text, fontSize: 12 },
  };
}

function makeChart(el, option) {
  if (!el || !window.echarts) return null;
  try {
    const chart = window.echarts.init(el, null, { renderer: 'canvas' });
    chart.setOption(option, true);
    activeCharts.push(chart);
    return chart;
  } catch { return null; }
}

function chartSubtitle(root, id, text) {
  const el = root.querySelector(`#${id}`);
  if (!el) return;
  const sub = el.closest('.obs-chart-box')?.querySelector('.obs-chart-sub');
  if (sub) sub.textContent = text;
}

export function mountStudentAnalysisCharts(root, { deep, graph, stats }) {
  if (!root || !window.echarts) return;
  disposeAnalysisCharts();
  ensureResize();
  const t = chartTheme();
  const lessons = deep.lessons || [];

  // 1) 章节掌握雷达：每课知识点按「已掌握 1 分、学习中 0.5 分」折算成 0-100 的熟悉度
  const radarData = lessons.map((l, i) => {
    const nodes = graph.nodes.filter((n) => Number(n.lesson) === i);
    const mastered = nodes.filter((n) => stats.nodeStates[n.id] === 'mastered').length;
    const learning = nodes.filter((n) => stats.nodeStates[n.id] === 'learning').length;
    const score = nodes.length ? Math.round(((mastered + learning * 0.5) / nodes.length) * 100) : 0;
    return { lessonTitle: l.title, mastered, learning, total: nodes.length, score };
  });
  const radarEl = root.querySelector('#ana-radar-chart');
  if (radarEl) {
    const indicators = lessons.map((_, i) => ({ name: `第${i + 1}课`, max: 100 }));
    const values = radarData.map((d) => d.score);
    makeChart(radarEl, {
      tooltip: {
        ...baseTooltip(t),
        trigger: 'item',
        formatter: () => {
          const lines = radarData.map((d, i) => `第${i + 1}课 · ${d.lessonTitle}<br/>熟悉度 <b>${d.score}%</b>（已掌握 ${d.mastered} · 学习中 ${d.learning} · 共 ${d.total} 个）`);
          return lines.join('<br/>');
        },
      },
      radar: {
        center: ['50%', '54%'], radius: '66%', splitNumber: 4,
        indicator: indicators,
        axisName: { color: t.text, fontSize: 11.5, fontWeight: 600 },
        splitLine: { lineStyle: { color: t.grid } },
        splitArea: { areaStyle: { color: [t.dark ? 'rgba(126,220,197,.03)' : 'rgba(15,143,122,.025)', 'rgba(0,0,0,0)'] } },
        axisLine: { lineStyle: { color: t.grid } },
      },
      series: [{
        type: 'radar',
        name: '章节熟悉度',
        symbol: 'circle', symbolSize: 7,
        lineStyle: { color: t.teal, width: 2.5 },
        itemStyle: { color: t.teal, borderColor: '#fffdf7', borderWidth: 1.5 },
        areaStyle: { color: t.area },
        data: [{ value: values, name: '章节熟悉度' }],
      }],
    });
  }

  // 2) 知识点状态分布
  const mastered = stats.masteredNodes || 0;
  const learning = stats.learningNodes || 0;
  const total = stats.totalNodes || graph.nodes.length || 1;
  const todo = Math.max(0, total - mastered - learning);
  const donutEl = root.querySelector('#ana-donut-chart');
  if (donutEl) {
    makeChart(donutEl, {
      tooltip: {
        ...baseTooltip(t),
        trigger: 'item',
        formatter: (p) => `${p.name}：<b>${p.value}</b> 个（${p.percent}%）`,
      },
      legend: {
        bottom: 0, left: 'center', itemWidth: 10, itemHeight: 10, icon: 'circle',
        textStyle: { color: t.muted, fontSize: 12 },
      },
      title: {
        text: `${mastered} / ${total}`,
        subtext: '已掌握知识点',
        left: 'center', top: '34%',
        textStyle: { color: t.text, fontSize: 24, fontWeight: 700 },
        subtextStyle: { color: t.muted, fontSize: 12 },
        itemGap: 4,
      },
      series: [{
        type: 'pie',
        radius: ['52%', '74%'], center: ['50%', '46%'],
        avoidLabelOverlap: true,
        label: { show: false },
        labelLine: { show: false },
        itemStyle: { borderColor: t.dark ? '#06181a' : '#fffdf7', borderWidth: 2.5, borderRadius: 4 },
        data: [
          { value: mastered, name: '已掌握', itemStyle: { color: t.pie[0] } },
          { value: learning, name: '学习中', itemStyle: { color: t.pie[1] } },
          { value: todo, name: '未开始', itemStyle: { color: t.pie[2] } },
        ],
      }],
    });
  }
}

export function mountTeacherAnalysisCharts(root, { deep, graph, rows, learners, classMastery }) {
  if (!root || !window.echarts) return;
  disposeAnalysisCharts();
  ensureResize();
  const t = chartTheme();
  const lessons = deep.lessons || [];
  const learnerCount = (learners || []).length;

  // 1) 班级章节掌握率：把每课所有知识点在全班的掌握人数平均成百分比
  const chapterData = lessons.map((l, i) => {
    const nodes = graph.nodes.filter((n) => Number(n.lesson) === i);
    const got = nodes.reduce((sum, n) => sum + (classMastery[n.id] || 0), 0);
    const pct = learnerCount && nodes.length ? Math.round((got / (learnerCount * nodes.length)) * 100) : 0;
    return { title: l.title, pct, nodes: nodes.length };
  });
  const chapterEl = root.querySelector('#teacher-chapter-chart');
  if (chapterEl) {
    const option = {
      tooltip: {
        ...baseTooltip(t),
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params) => {
          const p = Array.isArray(params) ? params[0] : params;
          const d = chapterData[p.dataIndex] || { title: '', pct: 0, nodes: 0 };
          return `第${p.dataIndex + 1}课 · ${d.title}<br/>章节掌握率 <b>${d.pct}%</b>（${d.nodes} 个知识点）`;
        },
      },
      grid: { left: 38, right: 18, top: 34, bottom: 28 },
      xAxis: {
        type: 'category',
        data: lessons.map((_, i) => `第${i + 1}课`),
        axisLine: { lineStyle: { color: t.axis } },
        axisTick: { show: false },
        axisLabel: { color: t.muted, fontSize: 11.5 },
      },
      yAxis: {
        type: 'value', min: 0, max: 100,
        axisLabel: { color: t.muted, fontSize: 11, formatter: '{value}%' },
        splitLine: { lineStyle: { color: t.grid } },
      },
      series: [{
        type: 'bar',
        barMaxWidth: 34,
        data: chapterData.map((d) => d.pct),
        itemStyle: { color: t.teal, borderRadius: [6, 6, 0, 0] },
        label: { show: true, position: 'top', color: t.text, fontSize: 11.5, fontWeight: 600, formatter: '{c}%' },
      }],
    };
    if (!learnerCount) {
      option.graphic = [{ type: 'text', left: 'center', top: 'middle', style: { text: '暂无参与学习的学员数据', fill: t.muted, fontSize: 13 } }];
      option.series[0].label.show = false;
    }
    makeChart(chapterEl, option);
  }

  // 2) 学员进度对比：最多展示前 6 名，兼顾移动端可读性
  const sorted = (rows || []).slice().sort((a, b) => b.stats.doneCount - a.stats.doneCount || b.stats.masteredNodes - a.stats.masteredNodes);
  const top = sorted.slice(0, 6);
  chartSubtitle(root, 'teacher-student-chart', top.length
    ? `按课时完成率排序${sorted.length > top.length ? ` · 展示前 ${top.length} / ${sorted.length} 人` : ''}`
    : '还没有可对比的学员进度');
  const studentEl = root.querySelector('#teacher-student-chart');
  if (studentEl) {
    const names = top.map((st) => st.name || '学员');
    const doneRate = top.map((st) => Math.round((st.stats.doneCount / st.stats.totalLessons) * 100));
    const masteredRate = top.map((st) => Math.round((st.stats.masteredNodes / st.stats.totalNodes) * 100));
    const option = {
      tooltip: {
        ...baseTooltip(t),
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params) => {
          const list = Array.isArray(params) ? params : [params];
          const st = top[list[0]?.dataIndex || 0];
          if (!st) return '';
          return `${st.name}<br/>课时完成率 <b>${list[0]?.value ?? 0}%</b>（${st.stats.doneCount}/${st.stats.totalLessons} 节）<br/>知识点掌握率 <b>${list[1]?.value ?? 0}%</b>（${st.stats.masteredNodes}/${st.stats.totalNodes} 个）`;
        },
      },
      legend: {
        top: 0, left: 'center', itemWidth: 10, itemHeight: 10, icon: 'roundRect',
        textStyle: { color: t.muted, fontSize: 12 },
        data: ['课时完成率', '知识点掌握率'],
      },
      grid: { left: 78, right: 34, top: 34, bottom: 24 },
      xAxis: {
        type: 'value', min: 0, max: 100,
        axisLabel: { color: t.muted, fontSize: 11, formatter: '{value}%' },
        splitLine: { lineStyle: { color: t.grid } },
      },
      yAxis: {
        type: 'category', inverse: true,
        data: names,
        axisLine: { lineStyle: { color: t.axis } },
        axisTick: { show: false },
        axisLabel: { color: t.text, fontSize: 12, width: 66, overflow: 'truncate' },
      },
      series: [
        { name: '课时完成率', type: 'bar', barMaxWidth: 12, data: doneRate, itemStyle: { color: t.teal, borderRadius: [0, 5, 5, 0] } },
        { name: '知识点掌握率', type: 'bar', barMaxWidth: 12, data: masteredRate, itemStyle: { color: t.amber, borderRadius: [0, 5, 5, 0] } },
      ],
    };
    if (!top.length) {
      option.graphic = [{ type: 'text', left: 'center', top: 'middle', style: { text: '暂无学员进度数据', fill: t.muted, fontSize: 13 } }];
    }
    makeChart(studentEl, option);
  }
}
