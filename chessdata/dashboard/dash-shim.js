/*
 * A small stand-in for the Claude dashboard runtime, so the same page code runs
 * as a plain static page. It provides the parts of `window.dash` the page uses:
 *   dash.data(id), dash.calc(id, {inputs, fn}), dash.draw(name, fn) / dash.draw(name),
 *   dash.colors, dash.setLink(name), dash.onData(fn)
 * Datasets are CSV files listed in SOURCES, loaded once when the page opens, taken
 * from window.CHESS_DATA (../data/data.js) when that file is present.
 * Drawings rerun when data arrives, when a hidden section is shown, and on resize.
 * Requires d3 v7 (for d3.csvParse) to be loaded first.
 */
(function () {
  const BASE = (document.currentScript && document.currentScript.dataset.base) || '../data/';
  const SOURCES = {
    games: 'chess_games.csv',
    pz_daily: 'puzzles/puzzles_daily.csv',
    pz_summary: 'puzzles/puzzle_summary.csv',
    pz_rush: 'puzzles/puzzle_rush.csv',
    pz_recent: 'puzzles/puzzles_recent.csv',
  };

  const sets = {};      // id -> {status, data, message}
  const calcs = {};     // id -> {inputs, fn, cache}
  const draws = {};     // name -> fn
  const listeners = []; // onData callbacks
  for (const id of Object.keys(SOURCES)) sets[id] = {status: 'loading', data: []};

  function data(id) {
    if (sets[id]) return {...sets[id], columns: sets[id].data.columns || [], refreshing: false, truncated: false, meta: []};
    const c = calcs[id];
    if (!c) return {status: 'missing', data: [], message: 'Unknown source ' + id};
    if (c.cache) return c.cache;
    const ins = c.inputs.map((i) => data(i));
    const bad = ins.find((r) => r.status !== 'ok');
    if (bad) return {status: bad.status, data: null, message: bad.message};
    try {
      c.cache = {status: 'ok', data: c.fn(...ins.map((r) => r.data))};
    } catch (e) {
      console.error('calc ' + id, e);
      c.cache = {status: 'error', data: null, message: String(e)};
    }
    return c.cache;
  }

  function insideHidden(el) {
    return !!el.closest('[hidden]');
  }

  function runDraw(name) {
    const fn = draws[name];
    if (!fn) return;
    document.querySelectorAll(`[data-draw="${name}"]`).forEach((el) => {
      if (insideHidden(el)) return;
      try { fn(el); } catch (e) { console.error('draw ' + name, e); }
    });
  }

  let pending = false;
  function redrawAll() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
      Object.keys(draws).forEach(runDraw);
    });
  }

  window.dash = {
    colors: ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)'],
    data,
    calc(id, spec) { calcs[id] = {inputs: spec.inputs || [], fn: spec.fn, cache: null}; },
    draw(name, fn) {
      if (typeof fn === 'function') { draws[name] = fn; return; }
      if (fn && typeof fn === 'object') { draws[name] = (el) => { const made = fn.mount ? fn.mount(el) : undefined; if (fn.update) fn.update(el, made); }; return; }
      runDraw(name);
    },
    onData(fn) { listeners.push(fn); },
    setLink(name) { try { history.replaceState(null, '', '#' + name); } catch (e) { /* ignore */ } },
    refresh() {},
    params() { return {}; },
    setParams() {},
    resetParams() {},
  };

  async function load() {
    // data.js (written by the update script) sets window.CHESS_DATA = {sources: {id: csvText}, updated}.
    // It also works from file://; without it, fetch the CSVs.
    const embedded = (window.CHESS_DATA && window.CHESS_DATA.sources) || {};
    await Promise.all(Object.entries(SOURCES).map(async ([id, file]) => {
      try {
        let text = embedded[id];
        if (typeof text !== 'string') {
          const res = await fetch(BASE + file, {cache: 'no-cache'});
          if (!res.ok) throw new Error(res.status + ' ' + res.statusText);
          text = await res.text();
        }
        sets[id] = {status: 'ok', data: d3.csvParse(text)};
      } catch (e) {
        console.error('load ' + id, e);
        sets[id] = {status: 'error', data: [], message: String(e)};
      }
    }));
    Object.values(calcs).forEach((c) => { c.cache = null; });
    redrawAll();
  }

  document.addEventListener('DOMContentLoaded', () => {
    redrawAll(); // draw loading placeholders
    load();
    // Redraw when a section is shown or hidden; ignore tooltips toggling inside drawings.
    new MutationObserver((ms) => { if (ms.some((m) => !m.target.closest('[data-draw]'))) redrawAll(); }).observe(document.body, {attributes: true, attributeFilter: ['hidden'], subtree: true});
    let lastW = window.innerWidth;
    window.addEventListener('resize', () => { if (window.innerWidth !== lastW) { lastW = window.innerWidth; redrawAll(); } });
  });
})();
