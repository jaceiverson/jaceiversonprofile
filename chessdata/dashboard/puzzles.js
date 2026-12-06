// Puzzles tab. Wrapped in a block so it can share the page's global scope.
{
const CG = window.CG;

/* ---------- tabs ---------- */
CG.tab = 'games';
CG.showTab = (name) => {
  CG.tab = name;
  document.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== name; });
  document.querySelectorAll('[data-tab-btn]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tabBtn === name)));
  dash.setLink(name);
  CG.matchTabLine();
};
// Section headings' green line takes the width of the selected tab's underline.
CG.matchTabLine = () => {
  const btn = document.querySelector('[data-tab-btn][aria-selected="true"]');
  const root = document.querySelector('.cg');
  if (btn && root && btn.offsetWidth) root.style.setProperty('--cg-tab-w', btn.offsetWidth + 'px');
};
window.addEventListener('resize', CG.matchTabLine);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(CG.matchTabLine);
document.querySelectorAll('[data-tab-btn]').forEach((b) => b.addEventListener('click', () => CG.showTab(b.dataset.tabBtn)));
if (location.hash === '#puzzles') CG.showTab('puzzles');
CG.matchTabLine();
window.addEventListener('beforeprint', () => document.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = false; }));
window.addEventListener('afterprint', () => CG.showTab(CG.tab));

/* ---------- puzzle controls ---------- */
CG.pzMetric = 'puzzles';
CG.pzYear = null;
CG.PZ = {solved: dash.colors[0], failed: 'var(--cds-chart-muted)', days: 'var(--color-fg-muted)', line: dash.colors[0]};
CG.pzApply = () => {
  document.querySelectorAll('[data-pzmetric-btn]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pzmetricBtn === CG.pzMetric)));
  document.querySelectorAll('[data-pzlg]').forEach((i) => { const k = i.dataset.pzlg; i.hidden = CG.pzMetric === 'days' ? k !== 'days' : k === 'days'; });
  document.querySelectorAll('[data-pzsw]').forEach((s) => { s.style.background = CG.PZ[s.dataset.pzsw]; });
};
document.querySelectorAll('[data-pzmetric-btn]').forEach((b) => b.addEventListener('click', () => { CG.pzMetric = b.dataset.pzmetricBtn; CG.pzApply(); dash.draw('pz-monthly'); }));
CG.pzApply();
CG.mark0 = (source, field, text) => { const s = document.createElement('span'); s.dataset.source = source; s.dataset.field = field; s.dataset.row = '0'; s.textContent = text; return s; };

/* ---------- calculations ---------- */
dash.calc('pz_kpis', {
  inputs: ['pz_daily', 'pz_summary'],
  title: 'Puzzle summary',
  description: 'Totals, streaks, busiest day and month, and peak rating worked out from the daily history; current rating, percentile and best solve streak taken from Chess.com\'s summary.',
  fn: (daily, summary) => {
    const rows = [...daily].sort((a, b) => (a.date < b.date ? -1 : 1));
    if (!rows.length) return [];
    const toDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
    const sum = (k) => rows.reduce((t, r) => t + Number(r[k]), 0);
    const puzzles = sum('attempts'), solved = sum('passed'), failed = sum('failed');
    let best = 1, run = 1;
    for (let i = 1; i < rows.length; i++) { const gap = Math.round((toDate(rows[i].date) - toDate(rows[i - 1].date)) / 864e5); run = gap === 1 ? run + 1 : 1; if (run > best) best = run; }
    const bd = rows.reduce((a, b) => (Number(b.attempts) > Number(a.attempts) ? b : a));
    const months = new Map();
    for (const r of rows) { const k = r.date.slice(0, 7); months.set(k, (months.get(k) || 0) + Number(r.attempts)); }
    const bm = [...months].reduce((a, b) => (b[1] > a[1] ? b : a));
    const pk = rows.reduce((a, b) => (Number(b.rating_high) > Number(a.rating_high) ? b : a));
    const s = summary[0] || {};
    return [{
      puzzles, solved, failed,
      solve_pct: Math.round((solved / puzzles) * 1000) / 10,
      days_practiced: rows.length,
      per_day: Math.round((puzzles / rows.length) * 10) / 10,
      longest_streak: best,
      busiest_day: bd.date, busiest_day_puzzles: Number(bd.attempts),
      busiest_month: bm[0], busiest_month_puzzles: bm[1],
      peak_rating: Number(pk.rating_high), peak_date: pk.date,
      current_rating: s.current_rating != null ? Number(s.current_rating) : Number(rows[rows.length - 1].rating_close),
      percentile: s.global_percentile != null ? Number(s.global_percentile) : null,
      best_streak: s.best_streak != null ? Number(s.best_streak) : null,
      hours: Math.round((sum('time_spent_s') / 3600) * 10) / 10,
      first_date: rows[0].date, last_date: rows[rows.length - 1].date,
    }];
  },
});

dash.calc('pz_monthly', {
  inputs: ['pz_daily'],
  title: 'Puzzles per month',
  description: 'Daily puzzle counts added up by month, from the first month to the last, including months with none.',
  fn: (daily) => {
    if (!daily.length) return [];
    const agg = new Map();
    for (const r of daily) { const k = r.date.slice(0, 7); const a = agg.get(k) || {puzzles: 0, solved: 0, failed: 0, days: 0}; a.puzzles += Number(r.attempts); a.solved += Number(r.passed); a.failed += Number(r.failed); a.days += 1; agg.set(k, a); }
    const keys = [...agg.keys()].sort();
    let [y, m] = keys[0].split('-').map(Number);
    const last = keys[keys.length - 1];
    const out = [];
    for (;;) {
      const month = `${y}-${String(m).padStart(2, '0')}`;
      out.push({month, ...(agg.get(month) || {puzzles: 0, solved: 0, failed: 0, days: 0})});
      if (month >= last) break;
      m += 1; if (m > 12) { m = 1; y += 1; }
    }
    return out;
  },
});

dash.calc('pz_yearly', {
  inputs: ['pz_daily'],
  title: 'Puzzles per year',
  description: 'Daily puzzle counts added up by calendar year.',
  fn: (daily) => {
    const agg = new Map();
    for (const r of daily) { const k = r.date.slice(0, 4); const a = agg.get(k) || {puzzles: 0, days: 0}; a.puzzles += Number(r.attempts); a.days += 1; agg.set(k, a); }
    return [...agg].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([year, a]) => ({year, puzzles: a.puzzles, days: a.days}));
  },
});

dash.calc('pz_weekday', {
  inputs: ['pz_daily'],
  title: 'Puzzles by day of week',
  description: 'Daily puzzle counts added up by weekday (0 = Monday).',
  fn: (daily) => {
    const out = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({weekday, puzzles: 0, days: 0}));
    for (const r of daily) { const [y, m, d] = r.date.split('-').map(Number); const wd = (new Date(y, m - 1, d).getDay() + 6) % 7; out[wd].puzzles += Number(r.attempts); out[wd].days += 1; }
    return out;
  },
});

dash.calc('pz_rush_stats', {
  inputs: ['pz_rush'],
  title: 'Puzzle Rush summary',
  description: 'Number of listed runs, best score and its date, and average score.',
  fn: (rush) => {
    if (!rush.length) return [];
    const best = rush.reduce((a, b) => (Number(b.score) > Number(a.score) ? b : a));
    return [{runs: rush.length, best_score: Number(best.score), best_date: best.timestamp.slice(0, 10), average_score: Math.round((rush.reduce((t, r) => t + Number(r.score), 0) / rush.length) * 10) / 10}];
  },
});

/* ---------- drawings ---------- */
dash.draw('pz-kpi', (el) => {
  const s = dash.data('pz_kpis');
  if (CG.wait(el, s)) return;
  let k = el.dataset.k;
  const r = s.data[0] || {};
  const firstMonth = k === 'first_month';
  if (firstMonth) k = 'first_date';
  const v = r[k];
  let text = '—';
  if (v != null && v !== '') {
    if (firstMonth) text = CG.fmtMonth(CG.day(v));
    else if (k === 'solve_pct') text = v + '%';
    else if (['busiest_day', 'peak_date', 'first_date', 'last_date'].includes(k)) text = CG.fmtDay(CG.day(v));
    else if (k === 'busiest_month') text = CG.fmtMonth(CG.day(v + '-01'));
    else if (k === 'hours') text = d3.format(',.1f')(Number(v));
    else text = CG.num(Number(v));
  }
  el.replaceChildren(CG.mark0('pz_kpis', k, text));
});

dash.draw('pz-monthly', (el) => {
  const s = dash.data('pz_monthly');
  if (CG.wait(el, s)) return;
  const days = CG.pzMetric === 'days';
  const keys = days ? ['days'] : ['solved', 'failed'];
  const data = s.data.map((r) => ({month: r.month, solved: Number(r.solved), failed: Number(r.failed), days: Number(r.days)}));
  const months = data.map((d) => d.month);
  const stack = d3.stack().keys(keys)(data);
  const ymax = d3.max(stack[stack.length - 1] || [], (d) => d[1]) || 1;
  const W = el.clientWidth || 600, H = 260, mt = 8, mb = 24, mr = 8;
  const y = d3.scaleLinear([0, ymax], [H - mb, mt]).nice();
  const ml = 14 + 7 * CG.num(y.domain()[1]).length;
  const x = d3.scaleBand(months, [ml, W - mr]).paddingInner(0.15);
  const svg = d3.create('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H).attr('role', 'img').attr('aria-label', days ? 'Days with puzzles per month' : 'Puzzles solved and failed per month');
  svg.append('g').selectAll('line').data(y.ticks(5)).join('line').attr('x1', ml).attr('x2', W - mr).attr('y1', y).attr('y2', y).style('stroke', 'var(--cds-chart-grid)');
  svg.append('g').attr('transform', `translate(${ml - 6},0)`).call(d3.axisLeft(y).ticks(5).tickSize(0).tickFormat(CG.num)).call((g) => g.select('.domain').remove());
  const years = months.filter((m) => m.endsWith('-01'));
  const step = Math.max(1, Math.ceil((years.length * 44) / Math.max(1, W - ml)));
  svg.append('g').attr('transform', `translate(0,${H - mb})`)
    .call(d3.axisBottom(x).tickValues(years.filter((_, i) => i % step === 0)).tickFormat((m) => m.slice(0, 4)).tickSize(4))
    .call((g) => g.select('.domain').style('stroke', 'var(--cds-chart-axis)'))
    .call((g) => g.selectAll('.tick line').style('stroke', 'var(--cds-chart-axis)'));
  const bars = svg.append('g');
  bars.selectAll('g').data(stack).join('g').style('fill', (d) => CG.PZ[d.key])
    .selectAll('rect').data((d) => d).join('rect')
    .attr('x', (d) => x(d.data.month)).attr('width', x.bandwidth())
    .attr('y', (d) => y(d[1])).attr('height', (d) => Math.max(0, y(d[0]) - y(d[1])));
  el.replaceChildren(svg.node());
  const tip = CG.tip(el);
  svg.append('g').selectAll('rect').data(data).join('rect')
    .attr('x', (d) => x(d.month) - (x.step() - x.bandwidth()) / 2).attr('width', x.step())
    .attr('y', mt).attr('height', H - mb - mt).style('fill', 'transparent')
    .on('pointerenter pointermove pointerdown', (ev, d) => {
      bars.selectAll('rect').style('opacity', (r) => (r.data.month === d.month ? 1 : 0.45));
      const rows = days ? [['Days practiced', CG.num(d.days), CG.PZ.days]] : [['Solved', CG.num(d.solved), CG.PZ.solved], ['Failed', CG.num(d.failed), CG.PZ.failed], ['Total', CG.num(d.solved + d.failed), null]];
      const [px, py] = d3.pointer(ev, el);
      CG.showTip(el, tip, CG.fmtMonth(CG.day(d.month + '-01')), rows, px, py);
    })
    .on('pointerleave', () => { tip.hidden = true; bars.selectAll('rect').style('opacity', 1); });
});

dash.draw('pz-year', (sel) => {
  const s = dash.data('pz_yearly');
  const years = s.status === 'ok' ? s.data.map((r) => String(r.year)).reverse() : [];
  sel.replaceChildren(...years.map((y) => new Option(y, y)));
  if (!CG.pzYear && years.length) CG.pzYear = Number(years[0]);
  if (CG.pzYear) sel.value = String(CG.pzYear);
  sel.onchange = () => { CG.pzYear = Number(sel.value); dash.draw('pz-calendar'); dash.draw('pz-cal'); };
});

dash.draw('pz-cal', (el) => {
  const s = dash.data('pz_yearly');
  if (CG.wait(el, s)) return;
  const year = CG.pzYear || Math.max(...s.data.map((r) => Number(r.year)));
  const k = el.dataset.k;
  if (k === 'year') { el.textContent = String(year); return; }
  const r = s.data.find((x) => Number(x.year) === year);
  const m = document.createElement('span'); m.dataset.source = 'pz_yearly'; m.dataset.field = k; m.dataset.where = 'year=' + year;
  m.textContent = r ? CG.num(Number(r[k])) : '0';
  el.replaceChildren(m);
});

dash.draw('pz-calendar', (el) => {
  const s = dash.data('pz_daily');
  if (CG.wait(el, s)) return;
  const year = CG.pzYear || Math.max(...s.data.map((r) => Number(r.date.slice(0, 4))));
  const color = CG.PZ.solved;
  const rows = s.data.filter((r) => r.date.startsWith(year + '-'));
  const m = new Map(rows.map((r) => [r.date, r]));
  const max = d3.max(rows, (r) => Number(r.attempts)) || 1;
  const W = el.clientWidth || 600, ml = 30, mt = 18;
  const cs = Math.max(5, Math.min(16, Math.floor((W - ml - 2) / 54)));
  const cell = cs - (cs > 8 ? 2 : 1);
  const start = new Date(year, 0, 1), end = new Date(year + 1, 0, 1);
  const H = mt + 7 * cs + 4;
  const pad = (n) => String(n).padStart(2, '0');
  const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const svg = d3.create('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H).attr('role', 'img').attr('aria-label', `Calendar of puzzles done each day in ${year}`);
  svg.append('g').selectAll('text').data([[1, 'Mon'], [3, 'Wed'], [5, 'Fri']]).join('text')
    .attr('x', 0).attr('y', (d) => mt + d[0] * cs + cell / 2).attr('dy', '0.35em').text((d) => (cs < 9 ? d[1][0] : d[1]));
  svg.append('g').selectAll('text').data(d3.timeMonths(start, end)).join('text')
    .attr('x', (d) => ml + d3.timeWeek.count(start, d) * cs).attr('y', mt - 6)
    .text((d) => (cs < 8 ? d3.timeFormat('%b')(d)[0] : d3.timeFormat('%b')(d)));
  const fmt = d3.timeFormat('%a, %b %-d, %Y');
  const ref = {};
  svg.append('g').selectAll('rect').data(d3.timeDays(start, end)).join('rect')
    .attr('x', (d) => ml + d3.timeWeek.count(start, d) * cs).attr('y', (d) => mt + d.getDay() * cs)
    .attr('width', cell).attr('height', cell).attr('rx', Math.min(2, cell / 4))
    .style('fill', (d) => (m.get(key(d)) ? color : 'var(--cds-chart-grid)'))
    .style('fill-opacity', (d) => { const r = m.get(key(d)); return r ? 0.25 + 0.75 * Math.sqrt(Number(r.attempts) / max) : 1; })
    .on('pointerenter pointerdown', (ev, d) => {
      const r = m.get(key(d));
      const [px, py] = d3.pointer(ev, el);
      const rowsT = r ? [['Puzzles', CG.num(Number(r.attempts)), color], ['Solved', CG.num(Number(r.passed)), null], ['Rating after', r.rating_close, null]] : [['Puzzles', '0', null]];
      CG.showTip(el, ref.tip, fmt(d), rowsT, px, py);
    })
    .on('pointerleave', () => { ref.tip.hidden = true; });
  el.replaceChildren(svg.node());
  ref.tip = CG.tip(el);
});

dash.draw('pz-rating', (el) => {
  const s = dash.data('pz_daily');
  if (CG.wait(el, s)) return;
  const rows = s.data.map((r) => ({date: CG.day(r.date), close: Number(r.rating_close), high: Number(r.rating_high), attempts: Number(r.attempts), passed: Number(r.passed)})).sort((a, b) => a.date - b.date);
  if (!rows.length) return;
  const W = el.clientWidth || 600, H = 280, mt = 8, mb = 24, mr = 12;
  const y = d3.scaleLinear(d3.extent(rows, (d) => d.close), [H - mb, mt]).nice();
  const ml = 14 + 7 * CG.num(y.domain()[1]).length;
  const x = d3.scaleTime(d3.extent(rows, (d) => d.date), [ml, W - mr]);
  const svg = d3.create('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H).attr('role', 'img').attr('aria-label', 'Puzzle rating at the end of each day you did puzzles');
  svg.append('g').selectAll('line').data(y.ticks(5)).join('line').attr('x1', ml).attr('x2', W - mr).attr('y1', y).attr('y2', y).style('stroke', 'var(--cds-chart-grid)');
  svg.append('g').attr('transform', `translate(${ml - 6},0)`).call(d3.axisLeft(y).ticks(5).tickSize(0).tickFormat(d3.format('d'))).call((g) => g.select('.domain').remove());
  svg.append('g').attr('transform', `translate(0,${H - mb})`)
    .call(d3.axisBottom(x).ticks(Math.max(2, Math.floor((W - ml) / 90))).tickSize(4))
    .call((g) => g.select('.domain').style('stroke', 'var(--cds-chart-axis)'))
    .call((g) => g.selectAll('.tick line').style('stroke', 'var(--cds-chart-axis)'));
  svg.append('path').datum(rows).attr('d', d3.line((d) => x(d.date), (d) => y(d.close))).style('fill', 'none').style('stroke', CG.PZ.line).style('stroke-width', 1.5);
  const dot = svg.append('circle').attr('r', 3.5).style('fill', CG.PZ.line).attr('visibility', 'hidden');
  el.replaceChildren(svg.node());
  const tip = CG.tip(el);
  const bis = d3.bisector((d) => d.date).center;
  svg.append('rect').attr('x', ml).attr('y', mt).attr('width', Math.max(0, W - mr - ml)).attr('height', H - mb - mt).style('fill', 'transparent')
    .on('pointerenter pointermove pointerdown', (ev) => {
      const d = rows[bis(rows, x.invert(d3.pointer(ev, svg.node())[0]))];
      dot.attr('cx', x(d.date)).attr('cy', y(d.close)).attr('visibility', 'visible');
      const [px, py] = d3.pointer(ev, el);
      CG.showTip(el, tip, CG.fmtDay(d.date), [['Rating at end of day', String(d.close), CG.PZ.line], ['Day\'s high', String(d.high), null], ['Puzzles', `${d.attempts} (${d.passed} solved)`, null]], px, py);
    })
    .on('pointerleave', () => { tip.hidden = true; dot.attr('visibility', 'hidden'); });
});

CG.pzWdTop = (s) => s.data.reduce((a, b) => (Number(b.puzzles) > Number(a.puzzles) ? b : a), s.data[0]);

dash.draw('pz-wd-top', (el) => {
  const s = dash.data('pz_weekday');
  if (CG.wait(el, s)) return;
  const t = CG.pzWdTop(s);
  el.textContent = t ? CG.DAYS[Number(t.weekday)] + 's' : '—';
});

dash.draw('pz-wd-n', (el) => {
  const s = dash.data('pz_weekday');
  if (CG.wait(el, s)) return;
  const t = CG.pzWdTop(s);
  const m = document.createElement('span'); m.dataset.source = 'pz_weekday'; m.dataset.field = 'puzzles'; m.dataset.where = 'weekday=' + (t ? t.weekday : '');
  m.textContent = t ? CG.num(Number(t.puzzles)) : '—';
  el.replaceChildren(m);
});

dash.draw('pz-weekday', (el) => {
  const s = dash.data('pz_weekday');
  if (CG.wait(el, s)) return;
  const rows = [...s.data].sort((a, b) => Number(a.weekday) - Number(b.weekday));
  const W = el.clientWidth || 600, H = 220, mt = 18, mb = 24, ml = 8, mr = 8;
  const x = d3.scaleBand(rows.map((r) => Number(r.weekday)), [ml, W - mr]).padding(0.25);
  const y = d3.scaleLinear([0, d3.max(rows, (r) => Number(r.puzzles)) || 1], [H - mb, mt]);
  const svg = d3.create('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H).attr('role', 'img').attr('aria-label', 'Puzzles by day of week');
  svg.append('line').attr('x1', ml).attr('x2', W - mr).attr('y1', H - mb).attr('y2', H - mb).style('stroke', 'var(--cds-chart-axis)');
  svg.append('g').selectAll('rect').data(rows).join('rect')
    .attr('x', (r) => x(Number(r.weekday))).attr('width', x.bandwidth())
    .attr('y', (r) => y(Number(r.puzzles))).attr('height', (r) => H - mb - y(Number(r.puzzles))).attr('rx', 2)
    .style('fill', CG.PZ.solved);
  svg.append('g').selectAll('text').data(rows).join('text')
    .attr('x', (r) => x(Number(r.weekday)) + x.bandwidth() / 2).attr('y', (r) => y(Number(r.puzzles)) - 5).attr('text-anchor', 'middle')
    .text((r) => CG.num(Number(r.puzzles)));
  svg.append('g').selectAll('text').data(rows).join('text')
    .attr('x', (r) => x(Number(r.weekday)) + x.bandwidth() / 2).attr('y', H - 6).attr('text-anchor', 'middle')
    .text((r) => CG.DAYS[Number(r.weekday)].slice(0, 3));
  el.replaceChildren(svg.node());
  const tip = CG.tip(el);
  svg.append('g').selectAll('rect').data(rows).join('rect')
    .attr('x', (r) => x(Number(r.weekday)) - (x.step() - x.bandwidth()) / 2).attr('width', x.step()).attr('y', mt).attr('height', H - mb - mt).style('fill', 'transparent')
    .on('pointerenter pointerdown', (ev, r) => {
      const [px, py] = d3.pointer(ev, el);
      CG.showTip(el, tip, CG.DAYS[Number(r.weekday)] + 's', [['Puzzles', CG.num(Number(r.puzzles)), CG.PZ.solved], ['Days practiced', CG.num(Number(r.days)), null]], px, py);
    })
    .on('pointerleave', () => { tip.hidden = true; });
});

dash.draw('pz-rush-stat', (el) => {
  const s = dash.data('pz_rush_stats');
  if (CG.wait(el, s)) return;
  const k = el.dataset.k, r = s.data[0] || {};
  const v = r[k];
  const text = v == null ? '—' : k === 'best_date' ? CG.fmtDay(CG.day(v)) : CG.num(Number(v));
  el.replaceChildren(CG.mark0('pz_rush_stats', k, text));
});

dash.draw('pz-rush', (el) => {
  const s = dash.data('pz_rush');
  if (CG.wait(el, s)) return;
  const rows = s.data.map((r) => ({t: new Date(r.timestamp), score: Number(r.score), streak: Number(r.longest_streak), per: Number(r.time_per_puzzle_s)})).sort((a, b) => a.t - b.t);
  rows.forEach((r, i) => { r.i = i; });
  const W = el.clientWidth || 600, H = 220, mt = 18, mb = 24, mr = 8;
  const y = d3.scaleLinear([0, d3.max(rows, (r) => r.score) || 1], [H - mb, mt]).nice();
  const ml = 14 + 7 * String(y.domain()[1]).length;
  const x = d3.scaleBand(rows.map((r) => r.i), [ml, W - mr]).padding(0.2);
  const svg = d3.create('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H).attr('role', 'img').attr('aria-label', 'Puzzle Rush score for each run, oldest first');
  svg.append('g').selectAll('line').data(y.ticks(4)).join('line').attr('x1', ml).attr('x2', W - mr).attr('y1', y).attr('y2', y).style('stroke', 'var(--cds-chart-grid)');
  svg.append('g').attr('transform', `translate(${ml - 6},0)`).call(d3.axisLeft(y).ticks(4).tickSize(0)).call((g) => g.select('.domain').remove());
  const every = Math.max(1, Math.ceil((rows.length * 64) / Math.max(1, W - ml)));
  svg.append('g').attr('transform', `translate(0,${H - mb})`)
    .call(d3.axisBottom(x).tickValues(rows.filter((r) => r.i % every === 0).map((r) => r.i)).tickFormat((i) => d3.timeFormat('%b %Y')(rows[i].t)).tickSize(4))
    .call((g) => g.select('.domain').style('stroke', 'var(--cds-chart-axis)'))
    .call((g) => g.selectAll('.tick line').style('stroke', 'var(--cds-chart-axis)'));
  svg.append('g').selectAll('rect').data(rows).join('rect')
    .attr('x', (r) => x(r.i)).attr('width', x.bandwidth()).attr('y', (r) => y(r.score)).attr('height', (r) => H - mb - y(r.score)).attr('rx', 2)
    .style('fill', CG.PZ.solved);
  if (x.bandwidth() >= 14) svg.append('g').selectAll('text').data(rows).join('text')
    .attr('x', (r) => x(r.i) + x.bandwidth() / 2).attr('y', (r) => y(r.score) - 4).attr('text-anchor', 'middle').text((r) => r.score);
  el.replaceChildren(svg.node());
  const tip = CG.tip(el);
  svg.append('g').selectAll('rect').data(rows).join('rect')
    .attr('x', (r) => x(r.i) - (x.step() - x.bandwidth()) / 2).attr('width', x.step()).attr('y', mt).attr('height', H - mb - mt).style('fill', 'transparent')
    .on('pointerenter pointerdown', (ev, r) => {
      const [px, py] = d3.pointer(ev, el);
      CG.showTip(el, tip, d3.timeFormat('%b %-d, %Y %-I:%M %p')(r.t), [['Score', String(r.score), CG.PZ.solved], ['Longest streak', String(r.streak), null], ['Seconds per puzzle', String(r.per), null]], px, py);
    })
    .on('pointerleave', () => { tip.hidden = true; });
});

dash.draw('pz-recent', (tb) => {
  const s = dash.data('pz_recent');
  if (s.status !== 'ok') {
    tb.replaceChildren();
    if (s.status === 'error') { const tr = document.createElement('tr'); const td = document.createElement('td'); td.colSpan = 7; td.className = 'cg-err'; td.textContent = "Couldn't load recent puzzles."; tr.append(td); tb.append(tr); }
    return;
  }
  const fmt = d3.timeFormat('%b %-d, %Y %-I:%M %p');
  const secs = (v) => { const n = Number(v); return n >= 3600 ? Math.round(n / 360) / 10 + ' h' : n >= 60 ? Math.floor(n / 60) + 'm ' + (n % 60) + 's' : n + 's'; };
  const rows = [...s.data].sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));
  tb.replaceChildren(...rows.map((r) => {
    const tr = document.createElement('tr');
    tr.dataset.key = r.timestamp;
    const chg = Number(r.rating_change);
    const cells = [fmt(new Date(r.timestamp)), r.puzzle_rating, r.result === 'solved' ? 'Solved' : 'Failed', (chg > 0 ? '+' : '') + chg, r.rating_after, secs(r.solve_time_s), `${r.correct_moves}/${r.moves}`];
    tr.append(...cells.map((c, i) => {
      const td = document.createElement('td'); td.textContent = c;
      if (i === 3) td.style.color = chg >= 0 ? 'var(--color-ok)' : 'var(--color-bad)';
      return td;
    }));
    return tr;
  }));
});
}
