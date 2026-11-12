// Hearts (games/hearts.html): online play and the table. The rules are in js/hearts-engine.js.
(function () {
  const isLocalFile = location.protocol === 'file:';
  // The local test server (python -m http.server) has no extensionless URLs, so keep .html there
  const isLocalServer = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const gamePath = isLocalFile || isLocalServer ? location.pathname : location.pathname.replace(/\.html$/i, '');
  function updateAddress(url) {
    if (isLocalFile) return;
    try { window.history.replaceState(null, '', url); } catch { /* URL cleanup must never prevent play. */ }
  }
  if (gamePath !== location.pathname) updateAddress(gamePath + location.search + (location.hash || ''));
  const {
    SUITS, SUIT_NAMES, SUIT_SYMBOLS, DECK, QUEEN, PASS_COUNT, MOON_POINTS, WIN_SCORE, DEFAULT_HANDS, PASS_LABELS,
    suitOf, rankLabel, cardName, passTarget, passSource, shuffle, legalPlays, newGame, setHands, applyAction,
    collectTrick, viewFor, botAction, currentGame, handsCsv, tricksCsv
  } = HeartsEngine;

  // ---------- Page ----------
  const PEER_PREFIX = 'jace-hearts-';
  const TRICK_PAUSE = 1600;
  const SHUFFLE_MS = 1000;   // deal animation: shuffle, then one card to each player every DEAL_MS
  const DEAL_MS = 500;
  const BOT_MS = 350;
  const POS = ['bottom', 'left', 'top', 'right'];   // where each seat sits, counting from you
  // Suit shapes from Cardoku (js/cardoku.js), so the two games' cards match
  const SUIT_PATHS = {
    s: 'M12 2.5C10 6 4.5 9 4.5 13.6c0 2.5 2 4.4 4.3 4.4 1.3 0 2.4-.5 3-1.4-.2 1.9-1 3.4-2.3 4.4h5c-1.3-1-2.1-2.5-2.3-4.4.6.9 1.7 1.4 3 1.4 2.3 0 4.3-1.9 4.3-4.4C19.5 9 14 6 12 2.5z',
    h: 'M12 20.5S3.5 15 3.5 9.2C3.5 6.3 5.6 4.3 8.2 4.3c1.6 0 3 .9 3.8 2.2.8-1.3 2.2-2.2 3.8-2.2 2.6 0 4.7 2 4.7 4.9 0 5.8-8.5 11.3-8.5 11.3z',
    d: 'M12 2.5l7 9.5-7 9.5-7-9.5z',
    c: 'M7.84 8.63A4.4 4.4 0 1 1 16.16 8.63A4.4 4.4 0 1 1 12.89 15.2Q13.2 19 15.5 21H8.5Q10.8 19 11.11 15.2A4.4 4.4 0 1 1 7.84 8.63Z'
  };

  const $ = id => document.getElementById(id);
  const nameInput = $('nameInput');
  const nameError = $('nameError');
  const joinInput = $('joinInput');
  const onlinePanel = $('onlinePanel');
  const onlineMsg = $('onlineMsg');
  const copyBtn = $('copyBtn');
  const copyPracticeSeedBtn = $('copyPracticeSeedBtn');
  const rejoinBtn = $('rejoinBtn');
  const leaveBtn = $('leaveBtn');
  const optionBoxes = document.querySelectorAll('[data-option]');

  // Shared by host and guests
  let role = null;       // null (not in a game), 'host', or 'guest'
  let myName = '';
  let gameCode = '';
  let shareLink = '';
  let view = null;       // latest view of the game from the host
  let picked = [];       // cards selected to pass
  let pickedHand = '';   // the hand those picks belong to
  let separateBySuit = storage('hearts-separate-by-suit') === 'true';
  let handDirection = storage('hearts-hand-direction') || 'ltr';
  let confirmCardBeforePlay = storage('hearts-confirm-card-before-play') === 'true';
  let pendingPlayCard = null;
  let paperScore = storage('hearts-score-view') !== 'sheet';   // paper scorecard unless you switched to the score sheet
  let paperScorePage = 0;
  let paperScoreGameNo = null;
  let paperScoreTearTimer = null;
  const paperScoreTapedPages = new Map();
  let scoreAutoOpened = false;   // the score sheet opened itself (for a review), so it can close itself
  let scoreClosedKey = '';       // the hand and phase whose score sheet you closed, so it stays closed
  let celebratedHand = '';
  let scoreDialogDismissal = null;
  let peer = null;
  const voice = new GameVoice({ onChange: () => renderVoice() });
  let deal = null;       // { order, step, shuffling, timer } while the deal animation plays
  let dealtKey = '';     // the hand that was last animated, so each deal only plays once

  // Host only
  let G = null;          // full game state, null while in the lobby
  let lobby = [null, null, null, null];   // { id, name, connected } per seat
  let conns = new Map(); // peer id -> connection
  let swapFrom = null;   // lobby seat the host clicked first
  let trickTimer = null;
  let botTimer = null;
  let practiceMode = false;
  let practiceSeed = '';
  let practiceMoon = false;
  let options = { live: false, log: false };   // host settings: live hand scores, trick-by-trick game log

  // Guest only
  let conn = null;
  let rejected = false;

  const esc = s => String(s).replace(/[&<>"']/g, ch =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const cleanName = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 16);
  const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
  const sym = s => SUIT_SYMBOLS[s] + '︎';   // text style, so phones don't swap in a heart emoji
  const isRed = c => suitOf(c) === 'h' || suitOf(c) === 'd';
  const pts = n => `${n} pt${n === 1 ? '' : 's'}`;
  const points = n => `${n} point${n === 1 ? '' : 's'}`;

  // A card drawn like Cardoku's: rank and suit in two corners, a big suit in the middle
  function cardFace(c, cls = '') {
    const index = `${rankLabel(c)}<br>${sym(suitOf(c))}`;
    return `<span class="hearts-pc${isRed(c) ? ' red' : ''}${cls ? ' ' + cls : ''}" role="img" aria-label="${cardName(c)}">` +
      `<span class="hearts-pc-corner" aria-hidden="true">${index}</span>` +
      `<svg class="hearts-pc-pip" viewBox="0 0 24 24" aria-hidden="true"><path d="${SUIT_PATHS[suitOf(c)]}"/></svg>` +
      `<span class="hearts-pc-corner hearts-pc-br" aria-hidden="true">${index}</span></span>`;
  }

  // Small cards for the log and recaps: just the rank and suit, big enough to read
  const miniCard = (c, cls = '') =>
    `<span class="hearts-pc mini${isRed(c) ? ' red' : ''}${cls ? ' ' + cls : ''}" role="img" aria-label="${cardName(c)}">` +
    `${rankLabel(c)}<span aria-hidden="true">${sym(suitOf(c))}</span></span>`;
  const miniCards = cards => `<span class="hearts-mini-cards">${cards.map(c => miniCard(c)).join('')}</span>`;
  const cardBack = () => '<span class="hearts-pc hearts-pc-back" aria-hidden="true"></span>';

  function storage(key, value) {
    try {
      if (value === undefined) return localStorage.getItem(key) || '';
      localStorage.setItem(key, value);
    } catch (e) { return ''; }
  }

  // ---------- Host ----------

  const seatsNow = () => (G ? G.seats : lobby);
  const seatOfId = id => seatsNow().findIndex(s => s && s.id === id);

  function lobbyView(seat) {
    return {
      phase: 'lobby', mySeat: seat,
      seats: lobby.map(s => s && { name: s.name, connected: s.connected, voice: s.voice || null, pid: s.pid || null })
    };
  }

  // Sends every player their own view of the game, then redraws the host's screen
  function broadcast() {
    if (botTimer !== null) {
      clearTimeout(botTimer);
      botTimer = null;
    }
    for (const [id, c] of conns) {
      const seat = seatOfId(id);
      if (seat < 0 || !c.open) continue;
      c.send({ type: 'view', view: G ? viewFor(G, seat, options) : lobbyView(seat) });
    }
    view = G ? viewFor(G, seatOfId('host'), options) : lobbyView(seatOfId('host'));
    render();
    scheduleBotAction();
  }

  function hostAct(id, action) {
    const seat = seatOfId(id);
    if (!G || seat < 0 || !applyAction(G, seat, action)) return;
    if (practiceMode && practiceMoon && action.type === 'again') setMoonTestHand(G);
    if (G.trickDone) {
      clearTimeout(trickTimer);
      trickTimer = setTimeout(() => { collectTrick(G); broadcast(); }, TRICK_PAUSE);
    }
    broadcast();
  }

  function hostGame() {
    if (!peerAvailable()) return;
    role = 'host';
    practiceMode = false;
    practiceMoon = false;
    $('gameGoalMode').value = 'points100';
    updateGameGoalControls();
    gameCode = randomCode();
    G = null;
    options = { live: false, log: false };
    optionBoxes.forEach(box => { box.checked = false; });
    lobby = [{ id: 'host', pid: PEER_PREFIX + gameCode, name: myName, connected: true }, null, null, null];
    showOnline('Creating game…');
    peer = new Peer(PEER_PREFIX + gameCode);
    voice.attach(peer);
    peer.on('open', () => {
      shareLink = isLocalFile ? gameCode : `${location.origin}${gamePath}?join=${gameCode}`;
      broadcast();
    });
    peer.on('connection', c => {
      c.on('data', msg => onHostData(c, msg));
      c.on('close', () => onGuestLeft(c));
    });
    peer.on('disconnected', () => { if (peer && !peer.destroyed) peer.reconnect(); });
    peer.on('error', onPeerError);
  }

  function startPractice() {
    if (!requireName()) return;
    role = 'host';
    practiceMode = true;
    practiceMoon = $('practiceMoon').checked;
    picked = [];
    pendingPlayCard = null;
    gameCode = '';
    shareLink = '';
    practiceSeed = $('practiceSeedInput').value.trim().toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)
      || Math.floor(Math.random() * 0x100000000).toString(36);
    $('practiceLog').checked = false;
    options = { live: false, log: false };
    optionBoxes.forEach(box => { box.checked = false; });
    lobby = [
      { id: 'host', name: myName, connected: true },
      ...[1, 2, 3].map(n => ({ id: `bot-${n}`, name: `Hearts Bot ${n}`, connected: true }))
    ];
    const random = Math.random;
    Math.random = seededRandom(practiceSeed);
    try {
      G = newGame(lobby.map(s => ({ ...s })));
      if (practiceMoon) setMoonTestHand(G);
    }
    finally { Math.random = random; }
    swapFrom = null;
    broadcast();
  }

  function seededRandom(seed) {
    let state = parseInt(seed, 36) >>> 0;
    if (!state) state = 0x6d2b79f5;
    return () => {
      state += 0x6d2b79f5;
      let value = state;
      value = Math.imul(value ^ (value >>> 15), value | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Practice rig: you get the Ace of Clubs and every heart but the 2, with no pass that hand. Take the
  // first trick with the Ace, then lead hearts: nobody can beat them, so every trick (and the Queen) is yours.
  function setMoonTestHand(game) {
    const mine = ['c14', ...Array.from({ length: 12 }, (_, i) => `h${14 - i}`)];
    const rest = shuffle(DECK.filter(c => !mine.includes(c)));
    setHands(game, [mine, rest.slice(0, 13), rest.slice(13, 26), rest.slice(26, 39)], { keep: true });
  }

  function reject(c, reason) {
    c.send({ type: 'reject', reason });
    setTimeout(() => c.close(), 500);
  }

  function onHostData(c, msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'act') { hostAct(c.peer, msg.action); return; }
    if (msg.type === 'voice') { setVoiceState(c.peer, msg.state); return; }
    if (msg.type !== 'hello') return;

    const name = cleanName(msg.name);
    if (!name) return reject(c, 'Enter a name to join.');
    const seats = seatsNow();
    const seat = seats.findIndex(s => s && sameName(s.name, name));
    if (seat >= 0) {
      // Same name = same person coming back (a refresh can beat the old connection timing out)
      if (seats[seat].id === 'host') return reject(c, `The host is already called ${esc(name)}. Pick another name and join again.`);
      const old = conns.get(seats[seat].id);
      conns.delete(seats[seat].id);
      if (old) old.close();
      seats[seat].id = seats[seat].pid = c.peer;
      seats[seat].connected = true;
      seats[seat].voice = null;
    } else if (G) {
      return reject(c, 'That game has already started. To rejoin, use the same name you played with.');
    } else {
      const free = lobby.indexOf(null);
      if (free < 0) return reject(c, 'That game already has four players.');
      lobby[free] = { id: c.peer, pid: c.peer, name, connected: true };
    }
    conns.set(c.peer, c);
    broadcast();
  }

  function onGuestLeft(c) {
    if (conns.get(c.peer) !== c) return;
    conns.delete(c.peer);
    const seat = seatOfId(c.peer);
    if (seat >= 0) {
      if (G) Object.assign(G.seats[seat], { connected: false, voice: null });
      else lobby[seat] = null;
    }
    if (role === 'host') broadcast();
  }

  // Who's in voice lives on the seat, so every player can see it and call the others
  function setVoiceState(id, state) {
    const seat = seatOfId(id);
    if (seat < 0) return;
    seatsNow()[seat].voice = state === 'on' || state === 'muted' ? state : null;
    broadcast();
  }

  function startGame() {
    if (role !== 'host' || G || lobby.includes(null)) return;
    const gameType = selectedGameType();
    if (!gameType) { $('gameGoalValue').focus(); return; }
    G = newGame(lobby.map(s => ({ ...s })), [], gameType);
    swapFrom = null;
    broadcast();
  }

  function selectedGameType() {
    const mode = $('gameGoalMode').value;
    if (mode === 'points100') return { mode: 'points', value: WIN_SCORE };
    const value = Number($('gameGoalValue').value);
    const [min, max] = mode === 'hands' ? [1, 100] : [10, 1000];
    if (!Number.isInteger(value) || value < min || value > max) return null;
    return { mode, value };
  }

  function updateGameGoalControls() {
    const mode = $('gameGoalMode').value;
    $('gameGoalValueRow').hidden = mode === 'points100';
    $('gameGoalValueLabel').textContent = mode === 'hands' ? 'Number of hands' : 'Point total';
    const input = $('gameGoalValue');
    input.min = mode === 'hands' ? '1' : '10';
    input.max = mode === 'hands' ? '100' : '1000';
    input.value = mode === 'hands' ? String(DEFAULT_HANDS) : '50';
  }

  function swapSeats(a, b) {
    [lobby[a], lobby[b]] = [lobby[b], lobby[a]];
    broadcast();
  }

  // ---------- Guest ----------

  function joinGame(code) {
    if (!code || !peerAvailable()) return;
    role = 'guest';
    gameCode = code;
    rejected = false;
    showOnline('Connecting…');
    peer = new Peer();
    voice.attach(peer);
    peer.on('open', () => {
      conn = peer.connect(PEER_PREFIX + code, { reliable: true });
      conn.on('open', () => conn.send({ type: 'hello', name: myName }));
      conn.on('data', onGuestData);
      conn.on('close', onHostLost);
    });
    peer.on('error', onPeerError);
  }

  function onGuestData(msg) {
    if (msg.type === 'view') {
      view = msg.view;
      render();
    } else if (msg.type === 'reject') {
      rejected = true;
      showOnline(msg.reason);
    }
  }

  function onHostLost() {
    conn = null;
    if (role !== 'guest') return;
    voice.leave();
    if (rejected) {
      // Keep the host's reason on screen and go back to the start
      teardown();
      leaveBtn.hidden = true;
      render();
      return;
    }
    showOnline('Lost connection to the game. If the host still has it open, you can rejoin.', { rejoin: true });
  }

  // ---------- Both ----------

  function act(action) {
    if (role === 'host') hostAct('host', action);
    else if (conn && conn.open) conn.send({ type: 'act', action });
  }

  function showOnline(html, { link = false, rejoin = false } = {}) {
    onlinePanel.hidden = false;
    onlineMsg.innerHTML = html;
    copyBtn.hidden = !link;
    copyPracticeSeedBtn.hidden = !practiceMode;
    rejoinBtn.hidden = !rejoin;
    leaveBtn.hidden = role === null;
    $('practiceOptions').hidden = !practiceMode;
    $('hostOptions').hidden = role !== 'host' || practiceMode;
    $('gameGoalMode').disabled = !!G;
    $('gameGoalValue').disabled = !!G;
  }

  function randomCode() {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    let code = '';
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
    return code;
  }

  // Accepts a bare code or a pasted invite link
  function parseCode(text) {
    text = text.trim();
    const m = text.match(/[?&]join=([a-z0-9]+)/i);
    return (m ? m[1] : text).toLowerCase();
  }

  function peerAvailable() {
    if (typeof Peer !== 'undefined') return true;
    showOnline("Online play couldn't load. Check your connection or ad blocker and refresh.");
    return false;
  }

  function onPeerError(err) {
    if (err.type === 'unavailable-id' && role === 'host' && !G) { teardown(); hostGame(); return; }  // code collision, try another
    if (err.type === 'peer-unavailable' && (role === 'host' || (conn && conn.open))) return;
    if (err.type === 'peer-unavailable') {
      rejected = true;
      showOnline("Couldn't find that game. Double-check the code, or ask the host for a new link.", { rejoin: !!gameCode });
      return;
    }
    showOnline(`Connection problem (${esc(err.type)}). Try again in a moment.`, { rejoin: role === 'guest' });
  }

  // Drops every connection without touching the URL or panel
  function teardown() {
    clearTimeout(trickTimer);
    clearTimeout(botTimer);
    botTimer = null;
    stopDeal();
    voice.leave();
    const p = peer;
    peer = conn = null;
    for (const c of conns.values()) c.close();
    conns = new Map();
    if (p) p.destroy();
    G = null;
    view = null;
    role = null;
    practiceMode = false;
  }

  function leave() {
    teardown();
    gameCode = '';
    onlinePanel.hidden = true;
    updateAddress(gamePath);  // drop ?join= so a refresh doesn't rejoin
    render();
  }

  // ---------- Rendering ----------

  function nameOf(seat, { you = true } = {}) {
    if (seat === view.mySeat && you) return 'You';
    const s = view.seats[seat];
    return s ? esc(s.name) : 'Open seat';
  }

  // For textContent, which shouldn't be escaped
  const plainName = seat => (seat === view.mySeat ? 'You' : view.seats[seat] ? view.seats[seat].name : 'Open seat');
  const verb = (seat, you, other) => (seat === view.mySeat ? you : other);
  const gameTypeText = type => type.mode === 'hands'
    ? `${type.value} hand${type.value === 1 ? '' : 's'}` : `first to ${type.value} points`;
  const posOf = seat => POS[(seat - view.mySeat + 4) % 4];
  // "to Alex, on your left" or "across to Alex"
  const passWords = (dir, seat) => (dir === 'across' ? `across to ${nameOf(seat)}` : `to ${nameOf(seat)}, on your ${dir}`);
  const passInfo = dir => (dir === 'keep' ? '<strong>No pass</strong> this hand' : `Pass <strong>${dir}</strong>`);

  function render() {
    const inGame = view && view.phase !== 'lobby';
    $('idle').hidden = role !== null;
    $('lobby').hidden = !(view && view.phase === 'lobby');
    $('table').hidden = !inGame;
    if (!view) { renderVoice(); return; }
    $('voiceControls').hidden = practiceMode;
    // Picks only last while you're choosing a pass for this hand
    const handKey = `${view.gameNo}-${view.handNo}`;
    if (view.phase !== 'passing' || view.myPass || pickedHand !== handKey) picked = [];
    else picked = picked.filter(c => view.hand.includes(c));
    pickedHand = handKey;
    if (view.phase === 'lobby') renderLobby();
    else {
      syncDeal();
      renderTable();
    }
    renderOnline();
    scheduleBotAction();
    // Call (or hang up on) whoever else is in voice
    voice.sync(view.seats.filter((s, i) => s && i !== view.mySeat && s.connected && s.voice).map(s => s.pid));
    renderVoice();
  }

  const voiceIcon = s => (s && s.voice === 'muted' ? ' <span class="hearts-voice-icon" title="In voice, muted">🔇</span>'
    : s && s.voice ? ' <span class="hearts-voice-icon" title="In voice">🎙️</span>' : '');

  // Voice buttons, plus a glow on the seat of whoever is talking (cheap, so it can run often)
  function renderVoice() {
    const inGame = !!view && (role === 'host' || !!conn) && !practiceMode;
    $('voiceControls').hidden = !inGame;
    $('voiceJoinBtn').hidden = voice.joined;
    $('voiceMuteBtn').hidden = $('voiceLeaveBtn').hidden = !voice.joined;
    $('voiceMuteBtn').textContent = voice.muted ? '🔇 Unmute' : 'Mute';
    if (!view) return;
    document.querySelectorAll('.hearts-seat[data-seat], .hearts-lobby-seat[data-seat]').forEach(el => {
      const i = Number(el.dataset.seat);
      const s = view.seats[i];
      const talking = !!s && (i === view.mySeat ? voice.isSpeaking() : voice.isSpeaking(s.pid));
      el.classList.toggle('speaking', talking);
    });
  }

  // Tells the host whether we're in voice (and muted), so the others can call us
  function sendVoiceState() {
    const state = voice.joined ? (voice.muted ? 'muted' : 'on') : null;
    if (role === 'host') setVoiceState('host', state);
    else if (conn && conn.open) conn.send({ type: 'voice', state });
  }

  function showVoiceError(message) {
    $('voiceMsg').textContent = message;
    $('voiceMsg').hidden = !message;
  }

  // ---------- Deal animation (purely visual; the host has already dealt) ----------

  // Starts the animation for a freshly dealt hand, or cuts it short once play has moved on
  function syncDeal() {
    const v = view;
    const fresh = v.hand.length === 13 && v.trickNo === 0 && !v.trick.length &&
      ((v.phase === 'passing' && !v.myPass) || (v.phase === 'play' && v.passDir === 'keep'));
    if (!fresh) { stopDeal(); return; }
    const key = `${v.gameNo}-${v.handNo}-${v.hand.join()}`;
    if (key === dealtKey) return;
    dealtKey = key;
    stopDeal();
    deal = { order: shuffle(v.hand.slice()), step: 0, shuffling: true };
    deal.timer = setTimeout(dealNext, practiceMode ? 250 : SHUFFLE_MS);
  }

  function stopDeal() {
    if (deal) clearTimeout(deal.timer);
    deal = null;
  }

  function dealNext() {
    if (!deal || !view) return;
    deal.shuffling = false;
    deal.step++;
    renderTable();
    flyCards();
    // After the 13th card lands, sort the hand and open the pass (or the first trick)
    deal.timer = setTimeout(deal.step < 13 ? dealNext : () => { deal = null; render(); }, practiceMode ? 90 : DEAL_MS);
  }

  // One card back flies from the deck to each seat, going around from the dealer's left
  function flyCards() {
    const felt = $('felt');
    const deck = felt.querySelector('.hearts-deck');
    if (!deck) return;
    const box = felt.getBoundingClientRect();
    const from = deck.getBoundingClientRect();
    const x = from.left + from.width / 2;
    const y = from.top + from.height / 2;
    felt.querySelectorAll('.hearts-seat').forEach(seatEl => {
      const seat = Number(seatEl.dataset.seat);
      const to = seatEl.getBoundingClientRect();
      const card = document.createElement('span');
      card.className = 'hearts-pc hearts-pc-back hearts-fly';
      card.setAttribute('aria-hidden', 'true');
      card.style.left = `${x - box.left}px`;
      card.style.top = `${y - box.top}px`;
      card.style.setProperty('--dx', `${to.left + to.width / 2 - x}px`);
      card.style.setProperty('--dy', `${to.top + to.height / 2 - y}px`);
      card.style.animationDelay = `${((seat - view.dealer + 3) % 4) * 90}ms`;
      card.addEventListener('animationend', () => card.remove());
      felt.appendChild(card);
    });
  }

  function renderOnline() {
    if (rejected || (role === 'guest' && !conn)) return;
    const away = view.phase !== 'lobby' ? view.seats.filter(s => !s.connected).map(s => esc(s.name)) : [];
    let msg = practiceMode
      ? `Practice mode · Three computer players${practiceMoon ? ' · Shoot the moon test hand' : ''} · Deal code <strong>${esc(practiceSeed)}</strong>`
      : role === 'host'
      ? `Game code <strong>${gameCode}</strong>. You're hosting, so keep this tab open.`
      : `Connected as <strong>${esc(view.seats[view.mySeat] ? view.seats[view.mySeat].name : myName)}</strong> (game <strong>${gameCode}</strong>).`;
    if (away.length) msg += ` <strong>${away.join(', ')}</strong> dropped. They can rejoin with the same link and name.`;
    showOnline(msg, { link: role === 'host' && !!shareLink });
  }

  function scheduleBotAction() {
    if (!practiceMode || !G || deal || botTimer !== null) return;
    let seat = null;
    if (G.phase === 'passing') seat = [1, 2, 3].find(s => !G.passes[s]);
    else if (G.phase === 'play' && !G.trickDone && G.turn !== 0) seat = G.turn;
    else if (G.phase === 'score-review') seat = [1, 2, 3].find(s => !G.scoreSeen[s]);
    if (seat === undefined || seat === null) return;
    botTimer = setTimeout(() => {
      botTimer = null;
      if (!practiceMode || !G) return;
      const action = botAction(G, seat);
      if (action) hostAct(G.seats[seat].id, action);
    }, BOT_MS);
  }

  // The lobby is a little table turned so you sit at the bottom, like you will in the game
  function renderLobby() {
    const count = view.seats.filter(Boolean).length;
    const isHost = role === 'host';
    $('lobbyStatus').textContent = count < 4
      ? `Waiting for players (${count}/4)…`
      : isHost ? "Everyone's here! Set the seats and start." : 'Waiting for the host to start the game…';

    const tag = isHost ? 'button' : 'div';
    $('lobbySeats').innerHTML = view.seats.map((s, i) => {
      const cls = `hearts-lobby-seat pos-${posOf(i)} p${i}` + (s ? '' : ' empty') + (swapFrom === i ? ' picked' : '');
      const label = s ? `${esc(s.name)}${i === view.mySeat ? ' (you)' : ''}${voiceIcon(s)}` : 'Waiting for a player…';
      return `<${tag}${isHost ? ' type="button"' : ''} class="${cls}" data-seat="${i}"><span class="hearts-lobby-name">${label}</span><small>Seat ${i + 1}</small></${tag}>`;
    }).join('') + '<div class="hearts-lobby-mid" aria-hidden="true">Play goes<br>clockwise ↻</div>';

    $('lobbyHint').textContent = isHost
      ? 'Click two seats to swap them. Play goes to the left, Seat 1 → 2 → 3 → 4, and the first hand passes left.'
      : 'This is how the table will sit. The host can move people around.';
    $('lobbyActions').hidden = !isHost;
    $('startBtn').disabled = count < 4 || !selectedGameType();
    $('shuffleBtn').disabled = count < 2;
  }

  function renderTable() {
    const v = view;
    const me = v.mySeat;
    $('scoreDialogOpen').disabled = !v.history.length;
    $('logDialogOpen').hidden = !v.log;
    renderPassedDialog();

    // Scoreboard: lowest score wins, so the low score wears the crown
    const low = Math.min(...v.scores);
    const crown = v.history.length > 0 && v.scores.some(s => s !== low);
    let info = `Game: <strong>${gameTypeText(v.gameType)}</strong> · lowest score wins<br>Hand <strong>${v.handNo}</strong> · Dealer <strong>${nameOf(v.dealer)}</strong> · ${passInfo(v.passDir)}`;
    if (v.heartsBroken && v.phase === 'play') info += ` · <span class="hearts-broken">${sym('h')} Hearts broken</span>`;
    $('scoreboard').innerHTML = `<div class="hearts-handinfo">${info}</div>` + [0, 1, 2, 3].map(s => `
      <div class="hearts-player p${s}${s === me ? ' me' : ''}">
        <span class="hearts-player-name">${nameOf(s, { you: false })}${s === me ? ' (you)' : ''}</span>
        <span class="hearts-player-score">${crown && v.scores[s] === low ? '<span class="hearts-crown" title="Lowest score">👑</span>' : ''}${v.scores[s]}</span>
        ${v.live && v.phase === 'play' ? `<span class="hearts-player-taken">${pts(v.taken[s])} this hand</span>` : ''}
      </div>`).join('');

    $('status').innerHTML = statusText();

    // Seats around the table
    let felt = '';
    for (let s = 0; s < 4; s++) {
      const seat = v.seats[s];
      const cls = ['hearts-seat', 'pos-' + posOf(s), 'p' + s];
      const playing = v.phase === 'play' && !v.trickDone && !deal && v.turn === s;
      const choosing = v.phase === 'passing' && !deal && !v.passed[s];
      if (playing || choosing) cls.push('turn');
      if (!seat.connected) cls.push('away');

      let badge = '';
      if (v.phase === 'passing' && v.passed[s]) badge = '<span class="hearts-badge done">Passed ✓</span>';
      else if (v.live && v.phase === 'play' && v.taken[s]) badge = `<span class="hearts-badge">${pts(v.taken[s])}</span>`;
      const meta = [`${deal ? deal.step : v.counts[s]} cards`];
      if (v.dealer === s) meta.push('dealer');
      if (!seat.connected) meta.push('disconnected');
      felt += `<div class="${cls.join(' ')}" data-seat="${s}">
        <div class="hearts-seat-name">${s === me ? 'You' : esc(seat.name)}${voiceIcon(seat)}</div>
        <div class="hearts-seat-meta">${meta.join(' · ')}</div>
        ${badge}
      </div>`;
    }

    // Cards in the middle
    let mid = '';
    if (deal) mid = `<div class="hearts-deck${deal.shuffling ? ' shuffling' : ''}" aria-hidden="true">${cardBack().repeat(3)}</div>`;
    else if (v.phase === 'passing') mid = `Pass ${PASS_COUNT}<br>${v.passDir === 'across' ? 'across' : `to the ${v.passDir}`}`;
    else if (v.phase === 'play' && !v.trick.length) mid = `Trick ${v.trickNo + 1}<br>of 13`;
    const winnerSeat = v.trickDone && v.lastTrick ? v.lastTrick.winner : null;
    felt += `<div class="hearts-center">
      ${v.trick.map(p => `<div class="slot-${posOf(p.seat)}">${cardFace(p.card, p.seat === winnerSeat ? 'winner' : '')}</div>`).join('')}
      <div class="hearts-mid">${mid}</div>
    </div>`;
    if (v.phase === 'play' && v.myPass && v.received) {
      felt += '<button type="button" class="btn btn-outline btn-sm hearts-passed-felt-button" id="passedCardsDialogOpen">Passed cards</button>';
    }
    $('felt').innerHTML = felt;

    renderActions();
    renderHand();

    // Last trick, so nobody misses what happened
    const lt = v.lastTrick;
    $('lastTrick').innerHTML = lt && !v.trickDone && v.phase === 'play'
      ? `Last trick: ${miniCards(lt.plays.map(p => p.card))} <strong>${nameOf(lt.winner)}</strong> took ${pts(lt.points)}`
      : '';

    renderLog();
    renderHistory();

    // The scorecard opens itself for the review after each hand (and at game over for paper fans).
    // It only closes itself if it opened itself, so a score sheet you opened stays open.
    const scoreDialog = $('scoreDialog');
    scoreDialogDismissal?.update();
    const scoreKey = `${v.gameNo}-${v.handNo}-${v.phase}`;
    const scorecardReview = v.phase === 'score-review' || (v.phase === 'gameover' && paperScore);
    if (scorecardReview && !scoreDialog.open && scoreClosedKey !== scoreKey) {
      scoreDialog.showModal();
      scoreAutoOpened = true;
    }
    if (!scorecardReview && scoreDialog.open && scoreAutoOpened) scoreDialog.close();

    // Fireworks for shooting the moon (after the scorecard opens, so they show on top of it)
    if (v.result && v.result.moon !== null) {
      const key = `${v.gameNo}-${v.handNo}`;
      if (celebratedHand !== key) {
        celebratedHand = key;
        playFireworks();
      }
    }
  }

  function renderPassedDialog() {
    const v = view;
    const me = v.mySeat;
    $('passedCardList').innerHTML = v.myPass && v.received ? `
      <section><h3>You passed ${passWords(v.passDir, passTarget(me, v.passDir))}</h3>
        <div class="hearts-passed-row">${v.myPass.map(c => cardFace(c)).join('')}</div></section>
      <section><h3>${nameOf(passSource(me, v.passDir))} passed you</h3>
        <div class="hearts-passed-row">${v.received.map(c => cardFace(c)).join('')}</div></section>` : '';
  }

  const listNames = seats => {
    const names = seats.map(s => nameOf(s));
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  };

  function winnerText(v) {
    const w = v.winners || [];
    if (!w.length) return 'Game over.';
    const score = points(v.scores[w[0]]);
    return w.length === 1
      ? `${nameOf(w[0])} ${verb(w[0], 'win', 'wins')} the game with ${score}! 🎉`
      : `${listNames(w)} tie for the win with ${score}! 🎉`;
  }

  // One line on how a finished hand went: the moon, or who got stuck with the Queen
  function handRecap(h) {
    if (!h) return '';
    if (h.moon !== null) return `🌙 <strong>${nameOf(h.moon)}</strong> shot the moon! Everyone else takes <strong>+${MOON_POINTS}</strong>.`;
    return `<strong>${nameOf(h.queenTo)}</strong> took the Queen of Spades.`;
  }

  function statusText() {
    const v = view;
    const me = v.mySeat;
    if (deal) return `${nameOf(v.dealer)} ${verb(v.dealer, 'are', 'is')} ${deal.shuffling ? 'shuffling' : 'dealing'}…`;
    switch (v.phase) {
      case 'passing': {
        if (!v.myPass) return `Pick ${PASS_COUNT} cards to pass ${passWords(v.passDir, passTarget(me, v.passDir))}.`;
        return `Waiting for ${listNames([0, 1, 2, 3].filter(s => !v.passed[s]))} to pass…`;
      }
      case 'play': {
        if (v.trickDone) {
          const lt = v.lastTrick;
          const queen = lt.plays.some(p => p.card === QUEEN);
          return `${nameOf(lt.winner)} ${verb(lt.winner, 'take', 'takes')} the trick` +
            (lt.points ? ` (${pts(lt.points)}${queen ? ', with the Queen of Spades' : ''})` : '');
        }
        if (v.turn !== me) return `Waiting for ${nameOf(v.turn)} to ${v.trick.length ? 'play' : 'lead'}…`;
        if (!v.trick.length) {
          if (v.trickNo === 0) return 'You have the 2 of Clubs. Lead it to start the hand.';
          const hasHearts = v.hand.some(c => suitOf(c) === 'h');
          if (v.heartsBroken || !hasHearts) return 'Your lead. Play any card.';
          return v.hand.some(c => suitOf(c) !== 'h')
            ? "Your lead. Hearts aren't broken yet, so lead another suit."
            : 'Your lead. You only have hearts left, so lead one.';
        }
        const lead = suitOf(v.trick[0].card);
        if (v.hand.some(c => suitOf(c) === lead)) return `Your turn. Follow ${SUIT_NAMES[lead]}.`;
        if (v.trickNo === 0 && legalPlays(v.hand, v.trick, v).length < v.hand.length) {
          return `Your turn. You're out of ${SUIT_NAMES[lead]}, but no hearts or Queen of Spades on the first trick.`;
        }
        return `Your turn. You're out of ${SUIT_NAMES[lead]}, so play anything.`;
      }
      case 'score-review': {
        const left = [0, 1, 2, 3].filter(s => !v.scoreSeen[s]);
        return v.scoreSeen[me] ? `Scorecard acknowledged. Waiting for ${listNames(left)}…` : `Hand ${v.handNo} is done. Review the scorecard and acknowledge it to continue.`;
      }
      case 'gameover':
        return winnerText(v);
    }
    return '';
  }

  function renderActions() {
    const v = view;
    const me = v.mySeat;
    const el = $('actions');
    let html = '';
    const myTurn = v.phase === 'play' && v.turn === me && !v.trickDone && !deal;
    if (pendingPlayCard && (!myTurn || !legalPlays(v.hand, v.trick, v).includes(pendingPlayCard))) pendingPlayCard = null;

    if (deal) {
      // Nobody passes or plays until the cards are out
    } else if (v.phase === 'passing') {
      const to = passTarget(me, v.passDir);
      html = v.myPass
        ? `<span class="hearts-passed-note">You passed ${miniCards(v.myPass)} ${passWords(v.passDir, to)}.</span>`
        : `<span class="hearts-step">Pass ${PASS_COUNT} cards ${passWords(v.passDir, to)}</span>
          <span class="hearts-count">${picked.length}/${PASS_COUNT} selected</span>
          <button type="button" class="btn btn-primary btn-sm" data-act="pass" ${picked.length === PASS_COUNT ? '' : 'disabled'}>Pass cards</button>`;
    } else if (v.phase === 'gameover' && v.result) {
      html = summaryHtml();
    }

    if (pendingPlayCard) {
      html += `<span class="hearts-play-confirm-label">Play the ${cardName(pendingPlayCard)}?</span>
        <button type="button" class="btn btn-primary btn-sm" data-act="confirm-play">Confirm play</button>
        <button type="button" class="btn btn-outline btn-sm" data-act="cancel-play">Cancel</button>`;
    }

    el.innerHTML = html;
    el.hidden = !html;
    $('handSorting').innerHTML = v.hand && v.hand.length ? `
      <button type="button" class="btn btn-outline btn-sm" data-act="group-hand" aria-pressed="${separateBySuit}">${separateBySuit ? 'Show one hand' : 'Separate by suit'}</button>
      <button type="button" class="btn btn-outline btn-sm" data-act="hand-direction" aria-pressed="${handDirection === 'rtl'}">Hand: ${handDirection === 'ltr' ? 'left to right' : 'right to left'}</button>` : '';
  }

  // Game over: final standings, lowest first
  function summaryHtml() {
    const v = view;
    const winners = v.winners || [];
    const order = [0, 1, 2, 3].sort((a, b) => v.scores[a] - v.scores[b]);
    const standings = order.map(s => `<li${winners.includes(s) ? ' class="won"' : ''}>
        <span class="p${s}-text">${nameOf(s, { you: false })}${s === v.mySeat ? ' (you)' : ''}</span><strong>${v.scores[s]}</strong>
      </li>`).join('');
    return `<div class="hearts-summary${v.result.moon !== null ? ' moon' : ''}">
      <h3>${winnerText(v)}</h3>
      <p class="hearts-game-type-result">Game type: ${gameTypeText(v.gameType)} · lowest score wins</p>
      <ol class="hearts-standings">${standings}</ol>
      <p>Last hand: ${handRecap(v.history[v.history.length - 1])}</p>
      <button type="button" class="btn btn-primary btn-sm" data-act="again">Play Again</button>
      ${exportButtons(true)}
    </div>`;
  }

  function playFireworks() {
    const layer = document.createElement('div');
    layer.className = 'hearts-fireworks';
    layer.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 216; i++) {
      const spark = document.createElement('i');
      const burst = Math.floor(i / 12);
      const wave = Math.floor(burst / 6);
      const location = burst % 6;
      spark.style.setProperty('--x', `${12 + location * 15}%`);
      spark.style.setProperty('--y', `${20 + (location % 3) * 20}%`);
      spark.style.setProperty('--angle', `${(i % 12) * 30 + Math.random() * 12}deg`);
      spark.style.setProperty('--distance', `${55 + Math.random() * 125}px`);
      spark.style.setProperty('--delay', `${wave * 1.35 + Math.random() * 0.5}s`);
      spark.style.setProperty('--hue', `${Math.floor(Math.random() * 360)}`);
      layer.appendChild(spark);
    }
    // As a popover it joins the browser's top layer above the open scorecard dialog
    const popover = typeof layer.showPopover === 'function';
    if (popover) layer.setAttribute('popover', 'manual');
    document.body.appendChild(layer);
    if (popover) {
      try { layer.showPopover(); } catch (e) { layer.removeAttribute('popover'); }
    }
    setTimeout(() => layer.remove(), 5100);
  }

  function renderHand() {
    const v = view;
    const me = v.mySeat;
    const passing = v.phase === 'passing' && !v.myPass && !deal;
    const playing = v.phase === 'play' && v.turn === me && !v.trickDone && !deal;
    const legal = playing ? legalPlays(v.hand, v.trick, v) : [];
    // The cards you were passed keep a green outline through the first trick
    const passedIn = v.phase === 'play' && v.trickNo === 0 && v.received && !deal ? v.received : [];

    // While dealing, cards arrive one at a time in the order dealt; they're sorted once the deal is done
    const cards = deal ? deal.order.slice(0, deal.step) : v.hand;
    const cardMarkup = c => {
      const live = passing || legal.includes(c);
      const chosen = (passing && picked.includes(c)) || (playing && pendingPlayCard === c);
      const cls = ['hearts-card'];
      if (live) cls.push('live');
      if (playing && !live) cls.push('dim');
      if (passing && picked.includes(c)) cls.push('sel');
      if (playing && pendingPlayCard === c) cls.push('pending');
      if (passedIn.includes(c)) cls.push('new');
      return `<button type="button" class="${cls.join(' ')}" data-card="${c}" ${live ? '' : 'tabindex="-1"'} aria-disabled="${!live}"
        aria-label="${cardName(c)}" aria-pressed="${chosen}">${cardFace(c)}</button>`;
    };
    const hand = $('hand');
    hand.classList.toggle('rtl', handDirection === 'rtl');
    const grouped = separateBySuit && !deal;
    hand.classList.toggle('grouped', grouped);
    if (grouped) {
      hand.innerHTML = SUITS.map(s => {
        const suitCards = cards.filter(c => suitOf(c) === s);
        return suitCards.length ? `<div class="hearts-suit-row"><span class="hearts-suit-label ${s}">${SUIT_NAMES[s]} ${sym(s)}</span><div class="hearts-suit-cards">${suitCards.map(cardMarkup).join('')}</div></div>` : '';
      }).join('');
    } else hand.innerHTML = cards.map(cardMarkup).join('');

    const passedNote = passedIn.length ? `Green outline: the cards ${plainName(passSource(me, v.passDir))} passed you.` : '';
    $('handHint').textContent = passing
      ? picked.length === PASS_COUNT ? 'Click Pass cards to send them. Tap a selected card to keep it instead.' : `Tap ${PASS_COUNT} cards to pass.`
      : playing ? `${confirmCardBeforePlay ? 'Click a card, then confirm it.' : 'Click a card to play it.'} ${passedNote}`.trim()
      : passedNote;
  }

  // Trick-by-trick log, newest hand first. Shown when the host turns it on, and to everyone once the game is over.
  // Each trick reads left to right in play order, with the player's name under their card.
  function renderLog() {
    const v = view;
    const el = $('gameLog');
    if (!v.log) { el.innerHTML = ''; return; }
    const over = v.phase === 'gameover';
    const hands = v.log.filter(h => h.tricks.length).reverse();
    const who = s => `<span class="p${s}-text">${nameOf(s, { you: false })}</span>`;
    const play = (p, t) => `<figure class="hearts-log-play">
        ${miniCard(p.card, p.seat === t.winner ? 'winner' : '')}
        <figcaption class="p${p.seat}-text">${nameOf(p.seat, { you: false })}</figcaption>
      </figure>`;

    const logScope = practiceMode ? `practice-${practiceSeed}` : (gameCode || 'game');
    el.innerHTML = `<h3>${over ? 'Full Game Log' : 'Game Log'}</h3>` + hands.map(h => {
      const stateKey = `hearts-log-${logScope}-${v.gameNo}-${h.hand}`;
      const r = v.history.find(x => x.hand === h.hand);
      const summary = [`Hand ${h.hand}`, h.passDir === 'keep' ? 'No pass' : `Pass ${h.passDir}`];
      if (r) summary.push(r.moon !== null ? `🌙 ${nameOf(r.moon, { you: false })} shot the moon` : `Queen to ${nameOf(r.queenTo, { you: false })}`);
      // Everyone's passes are only shown once the hand is over
      const passes = r && r.passes
        ? `<p class="hearts-log-passes">${[0, 1, 2, 3].map(s => `<span>${who(s)} passed ${miniCards(r.passes[s])}</span>`).join('')}</p>`
        : '';
      return `
      <details data-log-key="${stateKey}" ${storage(stateKey) === 'true' ? 'open' : ''}>
        <summary>${summary.join(' · ')}</summary>
        ${passes}
        <table>
          <thead><tr><th>Trick</th><th>1st</th><th>2nd</th><th>3rd</th><th>4th</th><th>Taken by</th><th>Pts</th></tr></thead>
          <tbody>${h.tricks.map((t, n) => `<tr>
              <td>${n + 1}</td>
              ${t.plays.map(p => `<td>${play(p, t)}</td>`).join('')}
              <td><strong>${who(t.winner)}</strong></td>
              <td>${t.points}</td>
            </tr>`).join('')}</tbody>
        </table>
      </details>`;
    }).join('')
      + `<p class="hearts-log-note">${over ? 'Every trick from the game. ' : 'The host turned on the game log. '}Cards are in the order they were played; gold outline = took the trick. Passes show once a hand is over.</p>`;
    bindLogDetails(el);
  }

  function bindLogDetails(root) {
    root.querySelectorAll('details[data-log-key]').forEach(details => {
      details.addEventListener('toggle', () => storage(details.dataset.logKey, String(details.open)));
    });
  }

  function renderHistory() {
    const v = view;
    if (!v.history.length) { $('history').innerHTML = ''; return; }
    const seats = [0, 1, 2, 3];
    const header = seats.map(s => `<th class="p${s}-text">${nameOf(s, { you: false })}</th>`).join('');
    // The host can save the game so far at any point (everyone can once the game is over)
    const exportBtn = role === 'host' && v.phase !== 'gameover' ? ` <span class="hearts-export">${exportButtons(false)}</span>` : '';
    const forcedPaper = v.phase === 'score-review';
    const toggle = forcedPaper ? '' : `<button type="button" class="btn btn-outline btn-sm hearts-score-toggle" data-score-view>${paperScore ? 'Show score sheet' : 'Show paper scorecard'}</button>`;
    $('scoreDialog').classList.toggle('hearts-score-spread', paperScore && v.phase === 'gameover');
    if (paperScore || forcedPaper) {
      if (paperScoreGameNo !== v.gameNo) {
        paperScoreGameNo = v.gameNo;
        paperScorePage = 0;
        paperScoreTapedPages.clear();
      }
      const pageSize = 5;
      const pageCount = Math.ceil(v.history.length / pageSize);
      if (forcedPaper) paperScorePage = Math.floor((v.history.length - 1) / pageSize);
      paperScorePage = Math.max(0, Math.min(paperScorePage, pageCount - 1));
      const makeSheet = page => {
        const start = page * pageSize;
        const end = Math.min(start + pageSize, v.history.length);
        const rows = v.history.slice(start, end).map((h, offset) => {
          const index = start + offset;
          const handRow = `<tr class="hearts-paper-hand-row${index === 0 ? '' : ' has-total'}">${seats.map(s =>
            `<td class="p${s}-text"><span>${h.moon === s ? '🌙' : ''}${h.delta[s]}</span></td>`).join('')}</tr>`;
          if (index === 0) return handRow;
          return handRow + `<tr class="hearts-paper-total">${seats.map(s => `<td class="p${s}-text">${h.scores[s]}</td>`).join('')}</tr>`;
        }).join('');
        const tapeCount = paperScoreTapedPages.get(page) || 0;
        const tape = Array.from({ length: tapeCount }, (_, i) => `<span class="hearts-paper-tape" style="left:${8 + ((i * 23) % 78)}%;--tape-turn:${i % 2 ? '2deg' : '-3deg'}"></span>`).join('');
        return `<section class="hearts-paper-scorecard" data-score-sheet="${page}">${tape}<h3>Paper Scorecard <small>Hands ${start + 1}–${end}</small></h3>
          <table><thead><tr>${header}</tr></thead><tbody>${rows}</tbody></table></section>`;
      };
      const completedSpread = paperScore && v.phase === 'gameover';
      const pagination = pageCount > 1 ? `<nav class="hearts-paper-pagination" aria-label="Scorecard pages">
        <button type="button" class="btn btn-outline btn-sm" data-score-page="previous" ${paperScorePage === 0 ? 'disabled' : ''}>Previous</button>
        <span>Sheet ${paperScorePage + 1} of ${pageCount} · ${v.history.length} hands</span>
        <button type="button" class="btn btn-outline btn-sm" data-score-page="next" ${paperScorePage >= pageCount - 1 ? 'disabled' : ''}>Next</button>
      </nav>` : '';
      const recap = forcedPaper ? `<p class="hearts-recap">Hand ${v.handNo}: ${handRecap(v.history[v.history.length - 1])}</p>` : '';
      const scoreReview = forcedPaper ? `<div class="hearts-score-ack">
        ${v.scoreSeen[v.mySeat]
          ? `<p><strong>Scorecard acknowledged.</strong> Waiting for ${listNames(seats.filter(s => !v.scoreSeen[s]))}.</p>`
          : `<p>Check this hand’s scores, then acknowledge to continue.</p><button type="button" class="btn btn-primary btn-sm" data-act="score-seen">I've checked the scorecard</button>`}
      </div>` : '';
      $('history').innerHTML = `${recap}${toggle}${completedSpread
        ? `<div class="hearts-paper-spread">${Array.from({ length: pageCount }, (_, page) => makeSheet(page)).join('')}</div>`
        : `${makeSheet(paperScorePage)}${pagination}`}${scoreReview}`;
    } else {
      $('scoreDialog').classList.remove('hearts-score-spread');
      const cell = (h, s) => {
        const mark = h.moon === s ? '<span title="Shot the moon">🌙</span> '
          : h.moon === null && h.queenTo === s ? `<span class="hearts-q-mark" title="Took the Queen of Spades">Q${sym('s')}</span> ` : '';
        return `${mark}${h.delta[s] ? `+${h.delta[s]}` : '0'} → <strong>${h.scores[s]}</strong>`;
      };
      $('history').innerHTML = `<h3>Score Sheet ${exportBtn}</h3>${toggle}
        <table>
          <thead><tr><th>Hand</th><th>Pass</th>${header}</tr></thead>
          <tbody>${v.history.map(h => `<tr>
            <td>${h.hand}</td>
            <td>${PASS_LABELS[h.passDir]}</td>
            ${seats.map(s => `<td>${cell(h, s)}</td>`).join('')}
          </tr>`).join('')}</tbody>
        </table>`;
    }
  }

  function changePaperScorePage(direction) {
    if (!view || paperScoreTearTimer) return;
    const pageCount = Math.ceil(view.history.length / 5);
    const nextPage = paperScorePage + direction;
    if (nextPage < 0 || nextPage >= pageCount) return;
    if (direction > 0) {
      const sheet = $('history').querySelector('.hearts-paper-scorecard');
      if (sheet) sheet.classList.add('tearing');
      paperScoreTearTimer = setTimeout(() => {
        paperScorePage = nextPage;
        paperScoreTearTimer = null;
        renderHistory();
      }, 500);
    } else {
      paperScoreTapedPages.set(nextPage, (paperScoreTapedPages.get(nextPage) || 0) + 1);
      paperScorePage = nextPage;
      renderHistory();
    }
  }

  // CSV download buttons. At game over everyone has the full game; mid-game only the host does.
  function exportButtons(over) {
    const btn = (kind, label, title) =>
      `<button type="button" class="btn btn-outline btn-sm" data-csv="${kind}" title="${title}">${label}</button>`;
    const games = (over ? (view.pastGames || []).length : 0) + 1;
    return `<span class="hearts-downloads">
      <span class="hearts-downloads-label">${over ? 'Download CSV:' : 'Export CSV:'}</span>
      ${btn('hands', 'Hand by Hand', 'One row per hand of this game')}
      ${btn('tricks', 'Trick by Trick', 'One row per trick of this game')}
      ${games > 1 ? btn('all', `All ${games} Games`, 'Every trick of every game played this session') : ''}
    </span>`;
  }

  // Builds and downloads a CSV. The host exports from the full game state; everyone else from the
  // game-over view, which includes the whole log and the earlier games this session.
  function exportGame(kind) {
    let current, past;
    if (role === 'host' && G) {
      current = currentGame(G);
      past = G.pastGames;
    } else if (view.log) {
      current = { game: view.gameNo, names: view.seats.map(s => s.name), log: view.log, history: view.history };
      past = view.pastGames || [];
    } else return;

    const games = kind === 'all' ? past.concat(current) : [current];
    const csv = kind === 'hands' ? handsCsv(games) : tricksCsv(games);
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
    const name = kind === 'all' ? `hearts-all-games-${stamp}.csv` : `hearts-game-${current.game}-${kind === 'hands' ? 'hands' : 'tricks'}-${stamp}.csv`;

    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));   // BOM so Excel reads names right
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  // ---------- Events ----------

  // CSV buttons live in the game-over summary and the host's Score Sheet
  [$('actions'), $('history')].forEach(el => el.addEventListener('click', e => {
    const actionButton = e.target.closest('[data-act="score-seen"]');
    if (actionButton) { act({ type: 'score-seen' }); return; }
    const pageButton = e.target.closest('[data-score-page]');
    if (pageButton) {
      changePaperScorePage(pageButton.dataset.scorePage === 'next' ? 1 : -1);
      return;
    }
    const btn = e.target.closest('[data-csv]');
    if (btn) exportGame(btn.dataset.csv);
    if (e.target.closest('[data-score-view]')) {
      paperScore = !paperScore;
      storage('hearts-score-view', paperScore ? 'paper' : 'sheet');
      renderHistory();
    }
  }));

  $('scoreDialogOpen').addEventListener('click', () => {
    $('scoreDialog').showModal();
    scoreAutoOpened = false;
  });
  $('scoreDialog').addEventListener('close', () => {
    scoreAutoOpened = false;
    if (view) scoreClosedKey = `${view.gameNo}-${view.handNo}-${view.phase}`;
  });
  $('logDialogOpen').addEventListener('click', () => $('logDialog').showModal());
  $('felt').addEventListener('click', e => {
    if (e.target.closest('#passedCardsDialogOpen')) $('passedCardsDialog').showModal();
  });
  scoreDialogDismissal = GameDialogs.bind($('scoreDialog'), { requiresConfirmation: () => view?.phase === 'score-review' });
  GameDialogs.bind($('logDialog'));
  GameDialogs.bind($('passedCardsDialog'));

  $('lobbySeats').addEventListener('click', e => {
    const btn = e.target.closest('button[data-seat]');
    if (!btn || role !== 'host') return;
    const seat = Number(btn.dataset.seat);
    if (swapFrom === null) swapFrom = seat;
    else {
      const from = swapFrom;
      swapFrom = null;
      if (from !== seat) { swapSeats(from, seat); return; }
    }
    render();
  });

  $('shuffleBtn').addEventListener('click', () => {
    shuffle(lobby);
    swapFrom = null;
    broadcast();
  });
  $('startBtn').addEventListener('click', startGame);
  $('gameGoalMode').addEventListener('change', () => {
    updateGameGoalControls();
    if (view && view.phase === 'lobby') renderLobby();
  });
  $('gameGoalValue').addEventListener('input', () => {
    if (view && view.phase === 'lobby') renderLobby();
  });
  updateGameGoalControls();

  $('voiceJoinBtn').addEventListener('click', async () => {
    showVoiceError('');
    $('voiceJoinBtn').disabled = true;
    try {
      await voice.join();
      sendVoiceState();
    } catch (e) {
      showVoiceError(e.message);
    }
    $('voiceJoinBtn').disabled = false;
    renderVoice();
  });
  $('voiceMuteBtn').addEventListener('click', () => {
    voice.setMuted(!voice.muted);
    sendVoiceState();
  });
  $('voiceLeaveBtn').addEventListener('click', () => {
    voice.leave();
    sendVoiceState();
  });

  optionBoxes.forEach(box => box.addEventListener('change', () => {
    if (role !== 'host') return;
    options = { ...options, [box.dataset.option]: box.checked };
    broadcast();
  }));

  $('actions').addEventListener('click', e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    switch (btn.dataset.act) {
      case 'pass':
        if (picked.length !== PASS_COUNT) return;
        act({ type: 'pass', cards: picked.slice() });
        picked = [];
        break;
      case 'confirm-play': {
        const card = pendingPlayCard;
        if (!card) return;
        pendingPlayCard = null;
        act({ type: 'play', card });
        break;
      }
      case 'cancel-play':
        pendingPlayCard = null;
        renderHand();
        renderActions();
        break;
      case 'again':
        act({ type: 'again' });
        break;
    }
  });

  $('handSorting').addEventListener('click', e => {
    const btn = e.target.closest('[data-act]');
    if (!btn || !view) return;
    if (btn.dataset.act === 'group-hand') {
      separateBySuit = !separateBySuit;
      storage('hearts-separate-by-suit', String(separateBySuit));
    } else if (btn.dataset.act === 'hand-direction') {
      handDirection = handDirection === 'ltr' ? 'rtl' : 'ltr';
      storage('hearts-hand-direction', handDirection);
    } else return;
    renderHand();
    renderActions();
  });

  $('hand').addEventListener('click', e => {
    const btn = e.target.closest('.hearts-card.live');
    if (!btn || !view) return;
    const c = btn.dataset.card;
    if (view.phase === 'passing') {
      if (picked.includes(c)) picked = picked.filter(x => x !== c);
      else if (picked.length < PASS_COUNT) picked.push(c);
      renderHand();
      renderActions();
    } else if (confirmCardBeforePlay) {
      pendingPlayCard = c;
      renderHand();
      renderActions();
    } else act({ type: 'play', card: c });
  });

  $('confirmCardBeforePlayToggle').checked = confirmCardBeforePlay;
  $('confirmCardBeforePlayToggle').addEventListener('change', e => {
    confirmCardBeforePlay = e.target.checked;
    storage('hearts-confirm-card-before-play', String(confirmCardBeforePlay));
    if (!confirmCardBeforePlay) pendingPlayCard = null;
    if (view && view.phase !== 'lobby') {
      renderHand();
      renderActions();
    }
  });

  // ---------- Start options ----------

  function requireName() {
    myName = cleanName(nameInput.value);
    nameInput.classList.toggle('invalid', !myName);
    nameError.hidden = !!myName;
    if (!myName) { nameInput.focus(); return false; }
    storage('hearts-name', myName);
    return true;
  }

  function startJoin() {
    const code = parseCode(joinInput.value);
    if (!requireName()) return;
    if (!code) { joinInput.focus(); return; }
    joinGame(code);
  }
  $('hostBtn').addEventListener('click', () => {
    if (!requireName()) return;
    hostGame();
  });
  $('practiceBtn').addEventListener('click', startPractice);
  $('practiceMoon').addEventListener('change', () => {
    $('practiceMoonNote').hidden = !$('practiceMoon').checked;
  });
  $('joinBtn').addEventListener('click', startJoin);
  joinInput.addEventListener('keydown', e => { if (e.key === 'Enter') startJoin(); });
  nameInput.addEventListener('input', () => { nameInput.classList.remove('invalid'); nameError.hidden = true; });
  nameInput.addEventListener('keydown', e => { if (e.key === 'Enter' && joinInput.value) startJoin(); });

  copyBtn.addEventListener('click', () => {
    navigator.clipboard.writeText(shareLink).then(() => {
      copyBtn.textContent = 'Copied!';
      setTimeout(() => { copyBtn.textContent = 'Copy Link'; }, 1500);
    });
  });

  copyPracticeSeedBtn.addEventListener('click', () => {
    navigator.clipboard.writeText(practiceSeed).then(() => {
      copyPracticeSeedBtn.textContent = 'Copied!';
      setTimeout(() => { copyPracticeSeedBtn.textContent = 'Copy deal code'; }, 1500);
    });
  });

  $('practiceLog').addEventListener('change', () => {
    if (!practiceMode) return;
    options = { ...options, log: $('practiceLog').checked };
    broadcast();
  });
  rejoinBtn.addEventListener('click', () => {
    const code = gameCode;
    teardown();
    joinGame(code);
  });
  leaveBtn.addEventListener('click', () => {
    const midGame = view && view.phase !== 'lobby';
    const warning = role === 'host' ? 'Leave the game? You are the host, so this ends it for everyone.' : 'Leave the game?';
    if (midGame && !confirm(warning)) return;
    leave();
  });

  // Warn before closing the tab mid-game (especially for the host)
  window.addEventListener('beforeunload', e => {
    if (role && view && view.phase !== 'lobby') { e.preventDefault(); e.returnValue = ''; }
  });

  // Sections below the table start collapsed and remember what you left open (same as Rook and Cardoku)
  const OPEN_SECTIONS_KEY = 'hearts-open-sections';
  const sections = document.querySelectorAll('.hearts-section');
  let openSections = [];
  try {
    const savedSections = localStorage.getItem(OPEN_SECTIONS_KEY);
    openSections = savedSections === null ? ['rules'] : JSON.parse(savedSections);
  } catch (e) { openSections = ['rules']; }
  sections.forEach(el => {
    el.open = Array.isArray(openSections) && openSections.includes(el.dataset.section);
    el.addEventListener('toggle', () => {
      const open = [...sections].filter(s => s.open).map(s => s.dataset.section);
      try { localStorage.setItem(OPEN_SECTIONS_KEY, JSON.stringify(open)); } catch (e) { /* storage blocked */ }
    });
  });

  // Same browser as your Rook games? Start with the same name.
  nameInput.value = storage('hearts-name') || storage('rook-name');
  render();
  // Invite links fill in the code; a name is still required to join
  const inviteCode = new URLSearchParams(location.search).get('join');
  if (inviteCode) joinInput.value = parseCode(inviteCode);
})();
