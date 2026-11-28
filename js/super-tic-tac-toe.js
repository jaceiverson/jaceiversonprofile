// Super Tic Tac Toe (games/super-tic-tac-toe.html)
(function () {
  const isLocalFile = location.protocol === 'file:';
  const gamePath = isLocalFile ? location.pathname : location.pathname.replace(/\.html$/i, '');
  function updateAddress(url) {
    if (isLocalFile) return;
    try { window.history.replaceState(null, '', url); } catch { /* URL cleanup must never prevent play. */ }
  }
  if (gamePath !== location.pathname) updateAddress(gamePath + location.search + (location.hash || ''));
  const LINES = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6]
  ];
  const TIE = 'T';
  const PEER_PREFIX = 'jace-sttt-';

  const gameEl = document.getElementById('game');
  const boardEl = document.getElementById('board');
  const statusEl = document.getElementById('status');
  const undoBtn = document.getElementById('undoBtn');
  const newBtn = document.getElementById('newBtn');
  const ruleBtns = document.querySelectorAll('.sttt-rule');
  const rulesetName = document.getElementById('rulesetName');

  const modal = document.getElementById('modeModal');
  const onlinePanel = document.getElementById('onlinePanel');
  const onlineMsg = document.getElementById('onlineMsg');
  const joinInput = document.getElementById('joinInput');
  const copyBtn = document.getElementById('copyBtn');

  let rule = 'dead';
  let state;
  let history;
  let firstTurn = 'X';          // Pass & Play only; online games always start with X
  let drawnLines = new Set();   // win lines already on screen, so only new ones animate
  const reduceMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Online play: null myMark means local pass-and-play
  let peer = null;
  let conn = null;
  let myMark = null;
  let shareLink = '';
  let myName = '';
  let theirName = '';     // sent by the other player when you connect

  // Opt-in voice chat: theirVoice is the opponent's state ('on', 'muted', or null)
  const voice = new GameVoice({ onChange: () => renderVoice() });
  let theirVoice = null;

  function newState(first = 'X') {
    return {
      cells: Array.from({ length: 9 }, () => Array(9).fill(null)),
      winners: Array(9).fill(null),   // 'X', 'O', TIE, or null per small board
      lines: Array(9).fill(null),     // the three cells that won each small board
      turn: first,
      target: null,                   // board the next player is sent to (null = first move)
      last: null,                     // [board, cell] of the previous move
      gameWinner: null                // 'X', 'O', TIE, or null
    };
  }

  function winningLine(cells) {
    return LINES.find(([a, b, c]) => cells[a] && cells[a] !== TIE && cells[a] === cells[b] && cells[a] === cells[c]) || null;
  }

  function lineWinner(cells) {
    const line = winningLine(cells);
    return line ? cells[line[0]] : null;
  }

  const isFull = b => state.cells[b].every(Boolean);

  // A board accepts moves if it has an empty cell and, under Free Square, nobody has won it yet.
  function isOpen(b) {
    if (isFull(b)) return false;
    return rule === 'dead' || state.winners[b] === null;
  }

  function playableBoards() {
    if (state.gameWinner) return [];
    if (state.target !== null && isOpen(state.target)) return [state.target];
    return [0, 1, 2, 3, 4, 5, 6, 7, 8].filter(isOpen);
  }

  const myTurn = () => myMark === null || !!(conn && conn.open && state.turn === myMark);

  // Applies a move if it's legal; returns whether it was applied.
  function play(b, c) {
    if (!playableBoards().includes(b) || state.cells[b][c]) return false;

    history.push(JSON.parse(JSON.stringify(state)));

    state.cells[b][c] = state.turn;
    state.last = [b, c];

    // A small board's owner never changes once decided (matters for Dead Square)
    if (state.winners[b] === null) {
      const line = winningLine(state.cells[b]);
      if (line) { state.winners[b] = state.cells[b][line[0]]; state.lines[b] = line; }
      else if (isFull(b)) state.winners[b] = TIE;
    }

    state.target = c;
    state.turn = state.turn === 'X' ? 'O' : 'X';

    const big = lineWinner(state.winners);
    if (big) state.gameWinner = big;
    else if (playableBoards().length === 0) state.gameWinner = TIE;

    render();
    // Online, only the winner gets the fireworks
    if (big && (myMark === null || big === myMark)) fireworks(big);
    return true;
  }

  function onCellClick(b, c) {
    if (!myTurn()) return;
    if (play(b, c)) send({ type: 'move', b, c });
  }

  function mark(p) {
    return `<span class="${p.toLowerCase()}">${p}</span>`;
  }

  const esc = s => String(s).replace(/[&<>"']/g, ch =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const cleanName = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 16);
  const opponent = () => esc(theirName || 'Your opponent');

  function statusText(playable) {
    if (myMark !== null && !(conn && conn.open)) return 'Waiting for the other player to connect…';
    if (state.gameWinner === TIE) return "It's a draw!";
    if (state.gameWinner) {
      if (myMark === null) return `${mark(state.gameWinner)} wins the game! 🎉`;
      return state.gameWinner === myMark ? 'You win the game! 🎉' : `${opponent()} (${mark(state.gameWinner)}) wins the game. Rematch?`;
    }
    if (!myTurn()) return `Waiting for ${opponent()} (${mark(state.turn)}) to move…`;

    const who = myMark === null ? `${mark(state.turn)}'s turn` : `Your turn (${mark(myMark)})`;
    if (playable.length === 1) return `${who}, play in the highlighted board`;
    if (state.target === null) return `${who}, play anywhere`;
    return `${who}, free move! Pick any highlighted board`;
  }

  // SVG line through three cells of a 3x3 grid, drawn in the winner's color.
  // `inset` matches the grid's padding so cell centers land at 1/6, 3/6, 5/6.
  function lineSvg(line, winner, cls, animate) {
    const pt = i => [(i % 3) + 0.5, Math.floor(i / 3) + 0.5];
    const [x1, y1] = pt(line[0]);
    const [x2, y2] = pt(line[2]);
    const len = Math.hypot(x2 - x1, y2 - y1);
    const ex = (x2 - x1) / len * 0.38, ey = (y2 - y1) / len * 0.38;  // run a little past the end cells
    const pct = v => (v / 3 * 100).toFixed(3) + '%';
    const attrs = `x1="${pct(x1 - ex)}" y1="${pct(y1 - ey)}" x2="${pct(x2 + ex)}" y2="${pct(y2 + ey)}" pathLength="1"`;
    return `<svg class="sttt-line ${cls} ${winner.toLowerCase()}${animate ? ' draw' : ''}" aria-hidden="true">` +
      `<line class="halo" ${attrs}/><line class="stroke" ${attrs}/></svg>`;
  }

  function render() {
    const playable = playableBoards();
    gameEl.classList.toggle('dead-mode', rule === 'dead');
    const nowDrawn = new Set();
    const animateLine = key => { nowDrawn.add(key); return !drawnLines.has(key) && !reduceMotion(); };

    boardEl.innerHTML = '';
    for (let b = 0; b < 9; b++) {
      const mini = document.createElement('div');
      mini.className = 'sttt-mini' + (playable.includes(b) ? ' playable' : '');
      const w = state.winners[b];
      if (w) mini.dataset.winner = w === TIE ? '–' : w;

      for (let c = 0; c < 9; c++) {
        const v = state.cells[b][c];
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'sttt-cell';
        if (v) cell.classList.add('filled', v.toLowerCase());
        if (state.last && state.last[0] === b && state.last[1] === c) cell.classList.add('last');
        cell.textContent = v || '';
        cell.setAttribute('aria-label', `Board ${b + 1}, cell ${c + 1}${v ? ', ' + v : ''}`);
        if (v || !playable.includes(b) || !myTurn()) cell.disabled = true;
        cell.addEventListener('click', () => onCellClick(b, c));
        mini.appendChild(cell);
      }
      const line = state.lines && state.lines[b];
      if (line) mini.insertAdjacentHTML('beforeend', lineSvg(line, w, 'small', animateLine('b' + b)));
      boardEl.appendChild(mini);
    }

    if (state.gameWinner && state.gameWinner !== TIE) {
      const bigLine = winningLine(state.winners);
      if (bigLine) boardEl.insertAdjacentHTML('beforeend', lineSvg(bigLine, state.gameWinner, 'big', animateLine('game')));
    }
    drawnLines = nowDrawn;

    statusEl.innerHTML = statusText(playable);
    newBtn.textContent = state.gameWinner ? 'Play Again' : 'New Game';
    newBtn.title = 'Start a fresh board with the same players and keep voice connected';

    // No undo online
    undoBtn.disabled = myMark !== null || history.length === 0;
    rulesetName.textContent = rule === 'dead' ? 'Dead Square' : 'Free Square';
    ruleBtns.forEach(btn => btn.classList.toggle('active', btn.dataset.rule === rule));
  }

  function reset() {
    state = newState(myMark === null ? firstTurn : 'X');
    history = [];
    render();
  }

  // Rules are only picked in the mode modal, which always opens on a fresh board
  ruleBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      rule = btn.dataset.rule;
      render();
    });
  });

  newBtn.addEventListener('click', () => {
    reset();
    send({ type: 'reset', rule });
    renderVoice();
  });

  undoBtn.addEventListener('click', () => {
    if (!history.length) return;
    state = history.pop();
    render();
  });

  // ---------- Fireworks ----------

  let fireworksCanvas = null;

  function fireworks(winner) {
    if (reduceMotion()) return;
    if (fireworksCanvas) fireworksCanvas.remove();
    const canvas = fireworksCanvas = document.createElement('canvas');
    canvas.className = 'sttt-fireworks';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    let W, H;
    const size = () => {
      W = innerWidth; H = innerHeight;
      canvas.width = W * dpr; canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    size();
    window.addEventListener('resize', size);

    const css = getComputedStyle(gameEl);
    const main = css.getPropertyValue(winner === 'X' ? '--x-color' : '--o-color').trim() || '#2e7d32';
    const palette = [main, main, '#ffd54f', '#ff8a65', '#ffffff', '#4fc3f7'];
    const pick = a => a[Math.floor(Math.random() * a.length)];

    const rockets = [];
    const sparks = [];
    const ROCKETS = 12;
    for (let i = 0; i < ROCKETS; i++) {
      rockets.push({
        at: i * 220 + Math.random() * 150,   // ms after start
        x: W * (0.15 + Math.random() * 0.7),
        y: H,
        tx: H * (0.12 + Math.random() * 0.35), // height where it bursts
        vy: -(H * 0.018 + Math.random() * H * 0.006),
        color: pick(palette),
        launched: false,
        done: false
      });
    }

    function burst(x, y, color) {
      const n = 55 + Math.floor(Math.random() * 30);
      const speed = 2.5 + Math.random() * 2.5;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.2;
        const v = speed * (0.6 + Math.random() * 0.5);
        sparks.push({
          x, y, px: x, py: y,
          vx: Math.cos(a) * v, vy: Math.sin(a) * v,
          life: 1, decay: 0.011 + Math.random() * 0.01,
          color: Math.random() < 0.8 ? color : pick(palette)
        });
      }
    }

    const start = performance.now();
    function frame(now) {
      if (canvas !== fireworksCanvas) return;  // replaced by a newer show
      const t = now - start;
      ctx.clearRect(0, 0, W, H);
      ctx.lineCap = 'round';

      for (const r of rockets) {
        if (r.done || t < r.at) continue;
        r.launched = true;
        const py = r.y;
        r.y += r.vy;
        r.vy *= 0.985;
        ctx.strokeStyle = r.color;
        ctx.globalAlpha = 0.9;
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(r.x, py + 10); ctx.lineTo(r.x, r.y); ctx.stroke();
        if (r.y <= r.tx || r.vy > -1.5) { r.done = true; burst(r.x, r.y, r.color); }
      }

      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.px = s.x; s.py = s.y;
        s.vx *= 0.97; s.vy = s.vy * 0.97 + 0.06;  // drag + gravity
        s.x += s.vx; s.y += s.vy;
        s.life -= s.decay;
        if (s.life <= 0) { sparks.splice(i, 1); continue; }
        ctx.globalAlpha = Math.max(0, s.life);
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(s.px, s.py); ctx.lineTo(s.x, s.y); ctx.stroke();
      }
      ctx.globalAlpha = 1;

      if (rockets.every(r => r.done) && sparks.length === 0) {
        window.removeEventListener('resize', size);
        canvas.remove();
        if (fireworksCanvas === canvas) fireworksCanvas = null;
        return;
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // ---------- Online play ----------

  function send(msg) {
    if (conn && conn.open) conn.send(msg);
  }

  function showOnline(html, { link = false } = {}) {
    onlinePanel.hidden = false;
    onlineMsg.innerHTML = html;
    copyBtn.hidden = !link;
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

  function hostGame() {
    if (!peerAvailable()) return;
    myMark = 'X'; reset(); renderVoice();
    const code = randomCode();
    showOnline('Creating game…');
    peer = new Peer(PEER_PREFIX + code);
    voice.attach(peer);
    peer.on('open', () => {
      shareLink = isLocalFile ? code : `${location.origin}${gamePath}?join=${code}`;
      showOnline(`Game code <strong>${code}</strong>. Send the link to a friend. Waiting for them to join…`, { link: true });
    });
    peer.on('connection', c => {
      if (conn) { c.on('open', () => c.close()); return; }  // game is full
      attach(c, 'X');
    });
    peer.on('error', onPeerError);
  }

  function joinGame(code) {
    if (!code || !peerAvailable()) return;
    myMark = 'O'; reset(); renderVoice();
    showOnline('Connecting…');
    peer = new Peer();
    voice.attach(peer);
    peer.on('open', () => attach(peer.connect(PEER_PREFIX + code, { reliable: true }), 'O'));
    peer.on('error', onPeerError);
  }

  function attach(c, mark) {
    conn = c;
    c.on('open', () => {
      myMark = mark;
      reset();
      if (mark === 'X') send({ type: 'reset', rule });
      send({ type: 'hello', name: myName });
      showConnected();
      renderVoice();
    });
    c.on('data', msg => {
      if (msg.type === 'move') {
        if (state.turn !== myMark && Number.isInteger(msg.b) && Number.isInteger(msg.c) && msg.b >= 0 && msg.b < 9 && msg.c >= 0 && msg.c < 9) play(msg.b, msg.c);
      }
      else if (msg.type === 'reset') { rule = msg.rule === 'free' ? 'free' : 'dead'; reset(); }
      else if (msg.type === 'hello') {
        theirName = cleanName(msg.name);
        showConnected();
        render();
        renderVoice();
      }
      else if (msg.type === 'voice') {
        theirVoice = msg.state === 'on' || msg.state === 'muted' ? msg.state : null;
        syncVoice();
      }
    });
    c.on('close', () => {
      conn = null;
      // Keep the assigned online mark until Change Mode explicitly leaves the room.
      theirVoice = null;
      voice.leave();
      render();
      showOnline(`${opponent()} left the game. Click <strong>Change Mode</strong> to start a new one.`);
      theirName = '';
    });
  }

  function showConnected() {
    const you = myMark === 'X' ? '<strong>X</strong> (you go first)' : '<strong>O</strong>';
    showOnline(theirName
      ? `Connected! You're playing <strong>${esc(theirName)}</strong>. You are ${you}.`
      : `Connected! You are ${you}.`);
  }

  function onPeerError(err) {
    if (err.type === 'peer-unavailable' && conn && conn.open) return;  // a voice call that didn't connect, not a missing game
    if (err.type === 'unavailable-id') { peer.destroy(); hostGame(); return; }  // code collision, try another
    const msg = err.type === 'peer-unavailable'
      ? "Couldn't find that game. Double-check the code, or ask your friend for a new link."
      : `Connection problem (${err.type}). Click <strong>Change Mode</strong> to try again.`;
    showOnline(msg);
  }

  function leave() {
    voice.leave();
    theirVoice = null;
    theirName = '';
    if (conn) conn.close();
    if (peer) peer.destroy();
    peer = conn = null;
    myMark = null;
    onlinePanel.hidden = true;
    updateAddress(gamePath);  // drop ?join= so a refresh doesn't rejoin
    reset();
  }

  // ---------- Voice chat ----------

  function syncVoice() {
    voice.sync(theirVoice && conn ? [conn.peer] : []);
    renderVoice();
  }

  function sendVoiceState() {
    send({ type: 'voice', state: voice.joined ? (voice.muted ? 'muted' : 'on') : null });
  }

  // Buttons, plus a chip per player in voice that glows while they talk
  function renderVoice() {
    const online = !!(conn && conn.open && myMark);
    document.getElementById('voiceControls').hidden = !online;
    document.getElementById('voiceJoinBtn').hidden = voice.joined;
    document.getElementById('voiceMuteBtn').hidden = document.getElementById('voiceLeaveBtn').hidden = !voice.joined;
    document.getElementById('voiceMuteBtn').textContent = voice.muted ? '🔇 Unmute' : 'Mute';
    if (!online) { document.getElementById('voiceChips').innerHTML = ''; return; }

    const theirMark = myMark === 'X' ? 'O' : 'X';
    const chip = (mark, state, talking, who) =>
      `<span class="sttt-voice-chip ${mark.toLowerCase()}${talking ? ' speaking' : ''}" title="${who} (${mark})">${who} ${state === 'muted' ? '🔇' : '🎙️'}</span>`;
    document.getElementById('voiceChips').innerHTML =
      (voice.joined ? chip(myMark, voice.muted ? 'muted' : 'on', voice.isSpeaking(), 'You') : '') + ' ' +
      (theirVoice ? chip(theirMark, theirVoice, voice.isSpeaking(conn.peer), opponent()) : '');
  }

  function showVoiceError(message) {
    document.getElementById('voiceMsg').textContent = message;
    document.getElementById('voiceMsg').hidden = !message;
  }

  document.getElementById('voiceJoinBtn').addEventListener('click', async () => {
    showVoiceError('');
    document.getElementById('voiceJoinBtn').disabled = true;
    try {
      await voice.join();
      sendVoiceState();
      syncVoice();
    } catch (e) {
      showVoiceError(e.message);
    }
    document.getElementById('voiceJoinBtn').disabled = false;
    renderVoice();
  });
  document.getElementById('voiceMuteBtn').addEventListener('click', () => {
    voice.setMuted(!voice.muted);
    sendVoiceState();
  });
  document.getElementById('voiceLeaveBtn').addEventListener('click', () => {
    voice.leave();
    sendVoiceState();
  });

  // ---------- Mode picker ----------

  const nameInput = document.getElementById('nameInput');
  const nameError = document.getElementById('nameError');
  const NAME_KEY = 'sttt-name';

  function savedName() {
    try { return localStorage.getItem(NAME_KEY) || localStorage.getItem('rook-name') || ''; } catch (e) { return ''; }
  }

  // Online play needs a name; Pass & Play doesn't
  function requireName() {
    myName = cleanName(nameInput.value);
    nameInput.classList.toggle('invalid', !myName);
    nameError.hidden = !!myName;
    if (!myName) { nameInput.focus(); return false; }
    try { localStorage.setItem(NAME_KEY, myName); } catch (e) { /* storage blocked */ }
    return true;
  }

  function openPicker() {
    nameInput.value = nameInput.value || savedName();
    nameInput.classList.remove('invalid');
    nameError.hidden = true;
    modal.showModal();
  }

  function startJoin() {
    const code = parseCode(joinInput.value);
    if (!requireName()) return;
    if (!code) { joinInput.focus(); return; }
    modal.close();
    joinGame(code);
  }

  document.getElementById('modeBtn').addEventListener('click', () => {
    leave();
    openPicker();
  });
  const firstBtns = document.querySelectorAll('.sttt-first-btn');
  firstBtns.forEach(btn => btn.addEventListener('click', () => {
    firstTurn = btn.dataset.first === 'O' ? 'O' : 'X';
    firstBtns.forEach(b => {
      b.classList.toggle('active', b === btn);
      b.setAttribute('aria-pressed', String(b === btn));
    });
  }));
  document.getElementById('localBtn').addEventListener('click', () => {
    modal.close();
    reset();
  });
  GameDialogs.bind(modal);
  document.getElementById('hostBtn').addEventListener('click', () => {
    if (!requireName()) return;
    modal.close();
    hostGame();
  });
  nameInput.addEventListener('input', () => { nameInput.classList.remove('invalid'); nameError.hidden = true; });
  document.getElementById('joinBtn').addEventListener('click', startJoin);
  joinInput.addEventListener('keydown', e => { if (e.key === 'Enter') startJoin(); });
  copyBtn.addEventListener('click', () => {
    navigator.clipboard.writeText(shareLink).then(() => {
      copyBtn.textContent = 'Copied!';
      setTimeout(() => { copyBtn.textContent = 'Copy Link'; }, 1500);
    });
  });

  reset();

  // Invite links open the picker with the code filled in, since a name is needed to join
  const inviteCode = new URLSearchParams(location.search).get('join');
  if (inviteCode) joinInput.value = parseCode(inviteCode);
  openPicker();
  if (inviteCode) (nameInput.value ? document.getElementById('joinBtn') : nameInput).focus();
})();
