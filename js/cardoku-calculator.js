/*
 * Cardoku score calculator: score a manual game played with real cards.
 * You tick each row, column, and box you completed, then tick the bonuses it earned.
 * Scoring mirrors cardoku-godot/scripts/rules.gd (the source of truth):
 *   base values, bonus multipliers (they add up), and the 9-point discard penalty.
 */
(function () {
  'use strict';

  var BONUS_VALUES = { clean: 2, flush: 2, straight: 3, royal: 2 };
  var BONUS_KEYS = ['clean', 'flush', 'straight', 'royal'];
  var BONUS_LABELS = { clean: 'Clean ×2', flush: 'Flush ×2', straight: 'Straight ×3', royal: 'Royal ×2' };
  var DISCARD_PENALTY = 9;
  // Rows and boxes 1-3 are worth 27, 4-6 are 18, 7-9 are 9 (rules.gd: [27, 18, 9][n / 3])
  var ROW_BOX_BASES = [27, 27, 27, 18, 18, 18, 9, 9, 9];

  // The 27 scoring sets, grouped: Rows 1-9, Columns 1-9, Boxes 1-9
  function scoringSets() {
    var rows = [];
    var cols = [];
    var boxes = [];
    for (var n = 0; n < 9; n++) {
      rows.push({ name: 'Row ' + (n + 1), base: ROW_BOX_BASES[n] });
      cols.push({ name: 'Column ' + (n + 1), base: (n === 0 || n === 8) ? 27 : 18 });
      boxes.push({ name: 'Box ' + (n + 1), base: ROW_BOX_BASES[n] });
    }
    return { rows: rows, columns: cols, boxes: boxes };
  }

  function emptyEntry() {
    return { completed: false, clean: false, flush: false, straight: false, royal: false };
  }

  // Multiplier for one set: its bonuses add up; a completed set with none is x1; an incomplete set scores 0
  function multiplierFor(entry) {
    if (!entry.completed) return 0;
    var mult = 0;
    BONUS_KEYS.forEach(function (k) { if (entry[k]) mult += BONUS_VALUES[k]; });
    return Math.max(mult, 1);
  }

  // entries: 27 objects in the order rows, columns, boxes. Returns the score breakdown.
  function scoreBoard(entries, discards) {
    var sets = scoringSets();
    var all = sets.rows.concat(sets.columns, sets.boxes);
    var items = [];
    var setsTotal = 0;
    all.forEach(function (set, i) {
      var entry = entries[i] || emptyEntry();
      var mult = multiplierFor(entry);
      var points = mult ? set.base * mult : 0;
      items.push({ name: set.name, base: set.base, mult: mult, points: points, completed: entry.completed });
      setsTotal += points;
    });
    var penalty = Math.max(0, discards | 0) * DISCARD_PENALTY;
    return {
      items: items,
      completeCount: items.filter(function (it) { return it.completed; }).length,
      setsTotal: setsTotal,
      penalty: penalty,
      total: setsTotal - penalty
    };
  }

  // ---------- UI (browser only) ----------

  // Applies a tick and the rules it implies: a bonus completes its set, a Straight is always Clean,
  // and a Royal is a Straight that's also a Flush. Unticking a bonus unticks the ones that depend on it.
  function applyTick(entry, key, on) {
    if (key === 'completed') {
      entry.completed = on;
      if (!on) BONUS_KEYS.forEach(function (k) { entry[k] = false; });
      return;
    }
    entry[key] = on;
    if (on) entry.completed = true;
    if (on && key === 'straight') entry.clean = true;
    if (on && key === 'royal') { entry.straight = true; entry.flush = true; entry.clean = true; }
    if (!on && key === 'clean') { entry.straight = false; entry.royal = false; }
    if (!on && key === 'straight') entry.royal = false;
    if (!on && key === 'flush') entry.royal = false;
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // A tappable chip: the whole label toggles the checkbox, so the word itself is the target
  function makeChip(text, className, checked, onChange) {
    var label = el('label', 'calc-chip ' + className);
    var input = el('input', 'calc-check');
    input.type = 'checkbox';
    input.checked = checked;
    input.addEventListener('change', function () { onChange(input.checked); });
    label.appendChild(input);
    label.appendChild(el('span', 'calc-chip-text', text));
    return { label: label, input: input };
  }

  function initCalculator() {
    var root = document.getElementById('calcBody');
    if (!root) return;

    var sets = scoringSets();
    var groups = [['Rows', sets.rows], ['Columns', sets.columns], ['Boxes', sets.boxes]];
    var entries = [];
    var refs = [];
    var groupCounts = [];
    var discardsEl = document.getElementById('calcDiscards');
    var totalEl = document.getElementById('calcTotal');
    var setsTotalEl = document.getElementById('calcSetsTotal');
    var penaltyEl = document.getElementById('calcPenalty');
    var completeEl = document.getElementById('calcComplete');

    var index = 0;
    groups.forEach(function (group) {
      var details = el('details', 'calc-group');
      details.open = true;
      var summary = el('summary', 'calc-group-head');
      summary.appendChild(el('span', 'calc-group-name', group[0]));
      var count = el('span', 'calc-count', '0 / 9');
      summary.appendChild(count);
      details.appendChild(summary);
      groupCounts.push({ node: count, start: index, size: group[1].length });

      group[1].forEach(function (set) {
        var i = index++;
        entries[i] = emptyEntry();
        var entry = entries[i];
        var card = el('div', 'calc-set');
        var head = el('div', 'calc-set-head');
        head.appendChild(el('span', 'calc-set-name', set.name));
        head.appendChild(el('span', 'calc-set-base', 'Base ' + set.base));

        var ref = { entry: entry, chips: {} };
        ref.chips.completed = makeChip('Completed', 'calc-chip-done', entry.completed, function (on) {
          applyTick(entry, 'completed', on);
          syncAll();
        });
        head.appendChild(ref.chips.completed.label);
        ref.mult = el('span', 'calc-mult', '–');
        ref.points = el('span', 'calc-points', '–');
        head.appendChild(ref.mult);
        head.appendChild(ref.points);

        var bonuses = el('div', 'calc-bonuses');
        BONUS_KEYS.forEach(function (key) {
          var chip = makeChip(BONUS_LABELS[key], 'calc-chip-' + key, entry[key], function (on) {
            applyTick(entry, key, on);
            syncAll();
          });
          ref.chips[key] = chip;
          bonuses.appendChild(chip.label);
        });

        card.appendChild(head);
        card.appendChild(bonuses);
        details.appendChild(card);
        refs[i] = ref;
      });
      root.appendChild(details);
    });

    function syncAll() {
      entries.forEach(function (entry, i) {
        var ref = refs[i];
        ref.chips.completed.input.checked = entry.completed;
        BONUS_KEYS.forEach(function (k) { ref.chips[k].input.checked = !!entry[k]; });
        var mult = multiplierFor(entry);
        ref.mult.textContent = mult ? '×' + mult : '–';
        var score = scoreBoard(entries, 0).items[i];
        ref.points.textContent = score.completed ? String(score.points) : '–';
      });
      groupCounts.forEach(function (g) {
        var done = 0;
        for (var i = g.start; i < g.start + g.size; i++) if (entries[i].completed) done++;
        g.node.textContent = done + ' / ' + g.size;
      });

      var discards = Math.max(0, parseInt(discardsEl.value, 10) || 0);
      var score = scoreBoard(entries, discards);
      totalEl.textContent = String(score.total);
      setsTotalEl.textContent = String(score.setsTotal);
      penaltyEl.textContent = score.penalty ? '−' + score.penalty : '0';
      completeEl.textContent = score.completeCount + ' / 27';
    }

    discardsEl.addEventListener('input', syncAll);

    document.getElementById('calcClear').addEventListener('click', function () {
      entries.forEach(function (entry) { applyTick(entry, 'completed', false); });
      discardsEl.value = '0';
      syncAll();
    });

    syncAll();
  }

  // Tabs: "Play" (the game above) and "Score Calculator"
  function initTabs() {
    var tabs = document.querySelectorAll('.calc-tab');
    var game = document.getElementById('cardoku');
    var panel = document.getElementById('calcPanel');
    if (!tabs.length || !game || !panel) return;

    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        var showCalc = tab.dataset.tab === 'calc';
        tabs.forEach(function (t) {
          var on = t === tab;
          t.classList.toggle('active', on);
          t.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        game.style.display = showCalc ? 'none' : '';
        panel.style.display = showCalc ? 'block' : 'none';
      });
    });

    // A link to games/cardoku#calc (the games page "Scorepad" button) opens the calculator
    if (location.hash === '#calc') {
      document.querySelector('.calc-tab[data-tab="calc"]').click();
    }
  }

  // The site's navbar is sticky at the top, so the score bar has to sit below it
  function setStickyOffset() {
    var panel = document.getElementById('calcPanel');
    var nav = document.querySelector('.navbar');
    if (!panel || !nav) return;
    panel.style.setProperty('--calc-top-offset', nav.offsetHeight + 'px');
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', function () {
      initTabs();
      initCalculator();
      setStickyOffset();
      window.addEventListener('resize', setStickyOffset);
    });
  }

  // Exposed for tests (node); harmless in the browser
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { scoringSets: scoringSets, scoreBoard: scoreBoard, applyTick: applyTick, emptyEntry: emptyEntry };
  }
})();
