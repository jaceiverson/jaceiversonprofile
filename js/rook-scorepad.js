/*
 * Rook scorepad (games/rook/scorepad/): keeps score for an in-person game.
 * Scoring matches js/rook-engine.js endHand (Dixon family rules):
 *   - Each hand has 180 points.
 *   - A team that takes all 180 (grand slam) scores 180 and the other team scores 0.
 *   - Otherwise the bidding team scores its bid if it took at least that many points, or loses its bid if not,
 *     and the other team scores whatever it took.
 * Each hand is entered in two steps: set the bid when bidding ends (saved as game.pending), then enter the points
 * after the hand is played.
 * The game is saved in this browser so a refresh or a locked phone doesn't lose it.
 */
(() => {
  const TOTAL = 180;
  const MIN_BID = 100;
  const STORE_KEY = 'rook-scorepad-v1';
  // Longest team name. Measured in Inter at 11px: the narrowest name spot on a 320px-wide phone (~80px) holds
  // 21–22 capital letters in two lines and 26+ characters of a normal name, so 20 always fits in two lines.
  // Testing 30: longer names may be cut off with "…" after two lines in the narrowest spots.
  const MAX_NAME = 30;
  const FIT_LINE_HEIGHT = 1.2;   // matches line-height on .sp-fit
  const cleanName = s => String(s).replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);

  const $ = id => document.getElementById(id);
  const blankGame = () => ({ names: ['Team 1', 'Team 2'], target: 500, hands: [], pending: null });

  function load() {
    try {
      const g = JSON.parse(localStorage.getItem(STORE_KEY));
      if (g && Array.isArray(g.hands) && Array.isArray(g.names)) {
        g.names = g.names.map(cleanName);   // names saved before the 20-character limit
        return g;
      }
    } catch (e) { /* private mode or bad data: start fresh */ }
    return blankGame();
  }

  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(game)); } catch (e) { /* not saved; page still works */ }
  }

  let game = load();

  // Finished games, newest first. Saved on this phone only, separate from the game in progress.
  const PAST_KEY = 'rook-scorepad-past-v1';
  const MAX_PAST = 200;
  function loadPast() {
    try {
      const p = JSON.parse(localStorage.getItem(PAST_KEY));
      if (Array.isArray(p)) return p.filter(g => g && Array.isArray(g.hands) && Array.isArray(g.names));
    } catch (e) { /* private mode or bad data */ }
    return [];
  }
  function savePast() {
    try { localStorage.setItem(PAST_KEY, JSON.stringify(past)); } catch (e) { /* not saved; page still works */ }
  }
  let past = loadPast();

  // Paper or grid history view: a per-phone preference, paper by default
  const VIEW_KEY = 'rook-scorepad-view';
  let view = 'paper';
  try { if (localStorage.getItem(VIEW_KEY) === 'grid') view = 'grid'; } catch (e) { /* keep paper */ }

  // Points each team scores for one hand
  function scoreHand({ bidTeam, bid, taken }) {
    const other = 1 - bidTeam;
    if (taken[0] === TOTAL || taken[1] === TOTAL) {
      const slam = taken[0] === TOTAL ? 0 : 1;
      const delta = [0, 0];
      delta[slam] = TOTAL;
      return { delta, made: slam === bidTeam, grandSlam: true, slamTeam: slam };
    }
    const made = taken[bidTeam] >= bid;
    const delta = [0, 0];
    delta[bidTeam] = made ? bid : -bid;
    delta[other] = taken[other];
    return { delta, made, grandSlam: false };
  }

  const totalsOf = hands => hands.reduce(
    (t, h) => { const { delta } = scoreHand(h); return [t[0] + delta[0], t[1] + delta[1]]; }, [0, 0]);
  const totals = () => totalsOf(game.hands);

  // A team wins once it reaches the target and is ahead
  function winnerOf(t, target = game.target) {
    const lead = t[0] > t[1] ? 0 : t[1] > t[0] ? 1 : null;
    return lead !== null && t[lead] >= target ? lead : null;
  }

  const name = t => game.names[t] || `Team ${t + 1}`;
  const signed = n => (n > 0 ? `+${n}` : String(n));
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const roundTo5 = n => Math.round(n / 5) * 5;
  const num = (el, fallback) => { const n = Number(el.value); return Number.isFinite(n) ? n : fallback; };

  // ----- Reading the form -----
  const form = $('roundForm');
  const bidEl = $('bid');
  const takenEls = [$('taken0'), $('taken1')];

  const currentBidTeam = () => Number(form.querySelector('input[name="bidTeam"]:checked').value);

  // Step 1 reads the bid from the form; step 2 uses the saved bid plus the points
  const readBid = () => ({ bidTeam: currentBidTeam(), bid: clamp(roundTo5(num(bidEl, MIN_BID)), MIN_BID, TOTAL) });

  function readEntry() {
    return { ...(game.pending || readBid()), taken: takenEls.map(el => clamp(roundTo5(num(el, 0)), 0, TOTAL)) };
  }

  // Keep the two teams' points adding up to 180
  function setTaken(team, value) {
    const v = clamp(roundTo5(value), 0, TOTAL);
    takenEls[team].value = v;
    takenEls[1 - team].value = TOTAL - v;
  }

  // ----- Rendering -----
  function renderNames() {
    [0, 1].forEach(t => {
      if (document.activeElement !== $(`name${t}`)) $(`name${t}`).value = name(t);
      ['bidLabel', 'takenLabel', 'histHead', 'paperHead'].forEach(p => { $(`${p}${t}`).textContent = name(t); });
    });
    fitNames();
  }

  // Fit a team name: keep it on one line and shrink the text as the name gets longer, down to --fit-wrap. Past that
  // it wraps to a second line and keeps shrinking from that same size down to --fit-min, so the text only ever gets
  // smaller as a name gets longer (it never jumps back up when it wraps).
  // Every .sp-fit sets --fit-max, --fit-wrap and --fit-min; the CSS cuts off anything past two lines with an
  // ellipsis as a last resort. The editable name box also grows to two lines only when needed.
  function fitText(el) {
    if (!el.offsetParent) return;   // hidden right now; fitted again when shown
    const cs = getComputedStyle(el);
    const max = parseFloat(cs.getPropertyValue('--fit-max')) || 16;
    const min = parseFloat(cs.getPropertyValue('--fit-min')) || 11;
    const wrapAt = Math.min(max, Math.max(min, parseFloat(cs.getPropertyValue('--fit-wrap')) || min + 2));
    const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const edge = pad + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
    const isBox = el.tagName === 'TEXTAREA';
    const linesHigh = (size, lines) => Math.ceil(size * FIT_LINE_HEIGHT * lines);

    const tryFit = (size, lines) => {
      el.style.fontSize = `${size}px`;
      if (isBox) el.style.height = `${linesHigh(size, lines) + edge}px`;
      return el.scrollHeight - pad <= linesHigh(size, lines) + 1;
    };
    for (let size = max; size >= wrapAt; size -= 0.5) if (tryFit(size, 1)) return;
    for (let size = wrapAt; size >= min; size -= 0.5) if (tryFit(size, 2)) return;
    tryFit(min, 2);   // too long even at the smallest size in two lines: CSS ends it with "…"
  }
  const fitNames = () => document.querySelectorAll('.sp-fit').forEach(fitText);

  function renderStep() {
    const p = game.pending;
    $('bidStep').hidden = !!p;
    $('scoreStep').hidden = !p;
    $('stepPill1').classList.toggle('current', !p);
    $('stepPill1').classList.toggle('done', !!p);
    $('stepPill2').classList.toggle('current', !!p);
    if (p) {
      $('bidSummary').className = `sp-bid-summary sp-t${p.bidTeam}`;
      $('bidSummaryText').innerHTML = `<strong>${escapeHtml(name(p.bidTeam))}</strong> bid <strong>${p.bid}</strong>`;
    }
  }

  function renderPreview() {
    if (!game.pending) { $('preview').innerHTML = ''; return; }
    const e = readEntry();
    const { delta, made, grandSlam } = scoreHand(e);
    const bidder = name(e.bidTeam);
    let lead;
    if (grandSlam) lead = `Grand slam for ${name(made ? e.bidTeam : 1 - e.bidTeam)}!`;
    else if (made) lead = `${bidder} made ${e.bid}.`;
    else lead = `${bidder} got set (needed ${e.bid}, took ${e.taken[e.bidTeam]}).`;
    const sum = e.taken[0] + e.taken[1];
    const warn = sum !== TOTAL ? ` <span class="sp-warn">Points add up to ${sum}, not ${TOTAL}.</span>` : '';
    $('preview').className = `sp-preview ${made ? 'made' : 'set'}`;
    $('preview').innerHTML =
      `${escapeHtml(lead)} <strong class="sp-t0-text">${escapeHtml(name(0))} ${signed(delta[0])}</strong> · ` +
      `<strong class="sp-t1-text">${escapeHtml(name(1))} ${signed(delta[1])}</strong>${warn}`;
  }

  function renderHistory() {
    const body = $('historyBody');
    body.innerHTML = '';
    const run = [0, 0];
    game.hands.forEach((h, i) => {
      const { delta, made, grandSlam } = scoreHand(h);
      run[0] += delta[0];
      run[1] += delta[1];
      const tr = document.createElement('tr');
      const tag = grandSlam ? '<span class="sp-tag slam">Slam</span>'
        : made ? '<span class="sp-tag made">Made</span>' : '<span class="sp-tag set">Set</span>';
      const cell = t => `<td class="num"><span class="${delta[t] < 0 ? 'neg' : ''}">${signed(delta[t])}</span>` +
        `<span class="sp-run">${run[t]}</span></td>`;
      tr.innerHTML = `<td>${i + 1}</td>` +
        `<td><span class="sp-dot sp-dot-${h.bidTeam}" aria-hidden="true"></span>${h.bid} ${tag}` +
        `<span class="sr-only"> by ${escapeHtml(name(h.bidTeam))}</span></td>` + cell(0) + cell(1);
      body.appendChild(tr);
    });
    // The hand being played: bid is set, no score yet
    if (game.pending) {
      const p = game.pending;
      const tr = document.createElement('tr');
      tr.className = 'sp-pending-row';
      tr.innerHTML = `<td>${game.hands.length + 1}</td>` +
        `<td><span class="sp-dot sp-dot-${p.bidTeam}" aria-hidden="true"></span>${p.bid} ` +
        `<span class="sp-tag playing">Playing</span>` +
        `<span class="sr-only"> by ${escapeHtml(name(p.bidTeam))}</span></td><td class="num">–</td><td class="num">–</td>`;
      body.appendChild(tr);
    }
    renderPaper();
    const any = game.hands.length > 0;
    const shown = any || !!game.pending;
    $('empty').hidden = shown;
    $('paper').hidden = !shown || view !== 'paper';
    $('gridWrap').hidden = !shown || view !== 'grid';
    $('history').hidden = !shown;
    document.querySelectorAll('.sp-view-opt').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
    $('undo').disabled = !any;
  }

  // Paper view, written the way we keep score on paper (same layout as the online game's Paper Scorecard):
  // each hand's points, then from the second hand on, a line under them and the new running total below.
  // The bid is circled beside the bidding team's points.
  // Rows of a paper scorecard for any game (the current one, or a past one)
  function paperRows(g) {
    const paperNum = n => (n < 0 ? `<span class="sp-paper-minus">−</span>${Math.abs(n)}` : String(n));
    // Written like on paper: the bidding team's score is circled when they make the bid, and just
    // written as a minus when they get set. The other team's points are written plain.
    // A grand slam's 180 gets a few sparkles around it
    const SPARKLES = '<i class="sp-sparkle" aria-hidden="true">✦</i><i class="sp-sparkle" aria-hidden="true">✦</i>' +
      '<i class="sp-sparkle" aria-hidden="true">✧</i><i class="sp-sparkle" aria-hidden="true">✦</i>';
    const handCell = (h, t, r) => {
      const slam = r.grandSlam && r.slamTeam === t;
      const text = paperNum(r.delta[t]) + (slam ? SPARKLES : '');
      if (h.bidTeam === t && r.made) {
        return `<span class="sp-paper-made${slam ? ' sp-slam' : ''}" title="${slam ? 'Grand slam!' : 'Made the bid'}">${text}</span>`;
      }
      return slam ? `<span class="sp-slam" title="Grand slam!">${text}</span>` : text;
    };
    const run = [0, 0];
    let rows = '';
    g.hands.forEach((h, i) => {
      const r = scoreHand(h);
      run[0] += r.delta[0];
      run[1] += r.delta[1];
      const cls = i === 0 ? '' : ' has-total';
      rows += `<tr class="sp-paper-hand${cls}">` +
        [0, 1].map(t => `<td class="sp-t${t}-text"><span>${handCell(h, t, r)}</span></td>`).join('') +
        '</tr>';
      if (i > 0) {
        rows += '<tr class="sp-paper-total">' +
          [0, 1].map(t => `<td class="sp-t${t}-text">${paperNum(run[t])}</td>`).join('') + '</tr>';
      }
    });
    if (g.pending) {
      const p = g.pending;
      rows += '<tr class="sp-paper-pending">' + [0, 1].map(t => `<td class="sp-t${t}-text">` +
        (p.bidTeam === t ? `<span class="sp-paper-bid" title="Bid">${p.bid}</span>` : '') + '</td>').join('') + '</tr>';
    }
    return rows;
  }

  function renderPaper() {
    $('paperBody').innerHTML = paperRows(game);
  }

  // ----- Past games (saved on this phone) -----
  const dateText = iso => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) + ' · ' +
      d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  };

  function renderPast() {
    $('pastPanel').hidden = past.length === 0;
    $('pastList').innerHTML = past.map(g => {
      const t = totalsOf(g.hands);
      const w = winnerOf(t, g.target);
      const nm = i => escapeHtml(g.names[i] || `Team ${i + 1}`);
      const result = w === null
        ? '<span class="sp-tag playing">Unfinished</span>'
        : `<span class="sp-tag made">${nm(w)} won</span>`;
      return `<details class="sp-past-game" data-id="${escapeHtml(g.id)}">
        <summary>
          <span class="sp-past-date">${dateText(g.endedAt)} · ${g.hands.length} hand${g.hands.length === 1 ? '' : 's'}</span>
          <span class="sp-past-score">
            <span class="sp-t0-text">${nm(0)} <strong>${t[0]}</strong></span>
            <span class="sp-past-dash">–</span>
            <span class="sp-t1-text"><strong>${t[1]}</strong> ${nm(1)}</span>
          </span>
          ${result}
        </summary>
        <section class="sp-paper">
          <table>
            <thead><tr>
              <th class="sp-t0-text"><span class="sp-fit">${nm(0)}</span></th>
              <th class="sp-t1-text"><span class="sp-fit">${nm(1)}</span></th>
            </tr></thead>
            <tbody>${paperRows(g)}</tbody>
          </table>
        </section>
        <div class="sp-past-actions">
          <span class="sp-past-target">Played to ${g.target}</span>
          <button type="button" class="btn btn-outline btn-sm" data-delete>Delete game</button>
        </div>
      </details>`;
    }).join('');
  }

  // Save the current game to Past games (only if a hand was scored)
  function archiveGame() {
    if (!game.hands.length) return;
    past.unshift({
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      startedAt: game.startedAt || null,
      endedAt: new Date().toISOString(),
      names: game.names.slice(),
      target: game.target,
      hands: game.hands.map(h => ({ bidTeam: h.bidTeam, bid: h.bid, taken: h.taken.slice() })),
    });
    past = past.slice(0, MAX_PAST);
    savePast();
  }

  function render() {
    const t = totals();
    $('score0').textContent = t[0];
    $('score1').textContent = t[1];
    [0, 1].forEach(i => $(`score${i}`).classList.toggle('neg', t[i] < 0));
    $('handNo').textContent = game.hands.length + 1;
    if (document.activeElement !== $('target')) $('target').value = game.target;

    const w = winnerOf(t);
    $('winner').hidden = w === null;
    if (w !== null) {
      $('winner').className = `sp-winner sp-t${w}`;
      $('winner').textContent = `🎉 ${name(w)} wins, ${t[w]} to ${t[1 - w]}!`;
    }
    [0, 1].forEach(i => $(`team${i}`).classList.toggle('leading', t[i] > t[1 - i]));
    renderNames();
    renderStep();
    renderHistory();
    renderPreview();
    fitNames();   // after the steps and views are shown or hidden
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ----- Events -----
  [0, 1].forEach(t => {
    $(`name${t}`).addEventListener('input', e => {
      // A name is one line of text that wraps; no typed or pasted line breaks
      if (/[\r\n]/.test(e.target.value)) e.target.value = e.target.value.replace(/\s*[\r\n]+\s*/g, ' ');
      game.names[t] = cleanName(e.target.value) || `Team ${t + 1}`;
      save();
      renderNames();
      renderStep();
      renderHistory();
      renderPreview();
    });
    $(`name${t}`).addEventListener('blur', renderNames);
    $(`name${t}`).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });
    takenEls[t].addEventListener('input', () => {
      if (takenEls[t].value === '') return;
      takenEls[1 - t].value = clamp(TOTAL - num(takenEls[t], 0), 0, TOTAL);
      renderPreview();
    });
    takenEls[t].addEventListener('change', () => { setTaken(t, num(takenEls[t], 0)); renderPreview(); });
  });

  form.addEventListener('change', renderPreview);
  bidEl.addEventListener('input', renderPreview);
  bidEl.addEventListener('change', () => { bidEl.value = readEntry().bid; renderPreview(); });

  // − / + buttons
  document.querySelectorAll('.sp-step').forEach(btn => btn.addEventListener('click', () => {
    const el = $(btn.dataset.target);
    const step = Number(btn.dataset.step);
    if (el === bidEl) bidEl.value = clamp(roundTo5(num(bidEl, MIN_BID)) + step, MIN_BID, TOTAL);
    else setTaken(takenEls.indexOf(el), num(el, 0) + step);
    renderPreview();
  }));

  form.addEventListener('submit', e => {
    e.preventDefault();
    if (!game.pending) {
      // Step 1 done: save the bid and start the points at an even split the bidding team would just make
      game.pending = readBid();
      setTaken(game.pending.bidTeam, game.pending.bid);
    } else {
      // Step 2 done: score the hand
      if (!game.hands.length) game.startedAt = new Date().toISOString();
      const entry = readEntry();
      game.hands.push(entry);
      game.pending = null;
      const r = scoreHand(entry);
      if (r.grandSlam) requestAnimationFrame(() => sparkleBurst($(`team${r.slamTeam}`)));
    }
    save();
    render();
    form.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });

  // Grand slam celebration: a quick burst of sparkles over the team's score
  function sparkleBurst(target) {
    if (!target || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    const burst = document.createElement('div');
    burst.className = 'sp-burst';
    burst.setAttribute('aria-hidden', 'true');
    const count = 14;
    for (let i = 0; i < count; i++) {
      const s = document.createElement('i');
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const dist = 45 + Math.random() * 45;
      s.textContent = i % 3 ? '✦' : '✧';
      s.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
      s.style.setProperty('--dy', `${Math.sin(angle) * dist}px`);
      s.style.setProperty('--size', `${10 + Math.random() * 12}px`);
      s.style.animationDelay = `${Math.random() * 120}ms`;
      burst.appendChild(s);
    }
    target.appendChild(burst);
    setTimeout(() => burst.remove(), 1400);
  }

  // Go back to step 1 with the saved bid filled in
  $('changeBid').addEventListener('click', () => {
    const p = game.pending;
    if (!p) return;
    form.querySelector(`input[name="bidTeam"][value="${p.bidTeam}"]`).checked = true;
    bidEl.value = p.bid;
    game.pending = null;
    save();
    render();
  });

  document.querySelectorAll('.sp-view-opt').forEach(btn => btn.addEventListener('click', () => {
    view = btn.dataset.view;
    try { localStorage.setItem(VIEW_KEY, view); } catch (e) { /* not remembered; still switches */ }
    renderHistory();
    fitNames();   // the newly shown view's headers
  }));

  // Refit when the width changes (rotating the phone) and once the web font arrives
  let fitFrame = 0;
  window.addEventListener('resize', () => { cancelAnimationFrame(fitFrame); fitFrame = requestAnimationFrame(fitNames); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitNames);

  $('undo').addEventListener('click', () => {
    game.hands.pop();
    save();
    render();
  });

  $('target').addEventListener('change', () => {
    game.target = clamp(Math.round(num($('target'), 500)), 50, 5000);
    save();
    render();
  });

  // Two taps to start over, so a stray tap doesn't wipe the game
  let confirmTimer = null;
  $('newGame').addEventListener('click', () => {
    const btn = $('newGame');
    if ((game.hands.length || game.pending) && !btn.classList.contains('confirm')) {
      btn.classList.add('confirm');
      btn.textContent = game.hands.length ? 'Tap again to save & start new' : 'Tap again to clear the bid';
      confirmTimer = setTimeout(() => { btn.classList.remove('confirm'); btn.textContent = 'New game'; }, 3000);
      return;
    }
    clearTimeout(confirmTimer);
    btn.classList.remove('confirm');
    btn.textContent = 'New game';
    archiveGame();
    game = { ...blankGame(), names: game.names.slice(), target: game.target };   // keep the teams and target
    takenEls.forEach(el => { el.value = TOTAL / 2; });
    save();
    render();
    renderPast();
  });

  // Past games: fit the names when one is opened; delete takes two taps
  $('pastList').addEventListener('toggle', e => { if (e.target.open) fitNames(); }, true);
  $('pastList').addEventListener('click', e => {
    const btn = e.target.closest('[data-delete]');
    if (!btn) return;
    if (!btn.classList.contains('confirm')) {
      btn.classList.add('confirm');
      btn.textContent = 'Tap again to delete';
      setTimeout(() => { btn.classList.remove('confirm'); btn.textContent = 'Delete game'; }, 3000);
      return;
    }
    const id = btn.closest('.sp-past-game').dataset.id;
    past = past.filter(g => g.id !== id);
    savePast();
    renderPast();
  });

  render();
  renderPast();
})();
