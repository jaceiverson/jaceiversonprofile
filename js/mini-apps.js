// Tiny versions of the iPhone apps, styled after their Xcode projects,, shown on the phone on the projects page.
// Each one takes the element to draw into (already on the page, so it has a size)
// and returns a function that stops it: timers, animation frames and sound.
// Cardoku is the real web game in a frame.
window.MiniApps = (() => {
  const h = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const apps = {};

  // ---------------------------------------------------------------- Playlist Roulette
  // Matches the app's round screen (playlist-roulette/PlaylistRoulette/Views/RoundView.swift) and
  // plays its scripted demo round (DemoRoundView.swift): bonus guesses land while the record spins,
  // you guess whose song it is, then the reveal. No real music: the speaker plays a made-up chiptune.
  apps['playlist-roulette'] = (root) => {
    const PLAYERS = ['Bob', 'Cara', 'Dan'];
    const OWNERS = ['Bob', 'Dan'];
    const SONG = { song: 'Mr. Brightside', artist: 'The Killers', album: 'Hot Fuss' };
    const CLIP = 30;      // seconds in the toy round
    const HINT_AT = 20;   // the hint reveals the rest
    // [second, bonus, player, hit?]
    const SCRIPT = [[3, 'artist', 'Bob', false], [6, 'song', 'Cara', true], [9, 'album', 'Cara', false], [12, 'artist', 'Cara', true]];
    const SPEAKER = {
      off: '<svg viewBox="0 0 20 20"><path d="M3 7.5h3l4-3.5v12l-4-3.5H3z" fill="currentColor"/><path d="m13 7.5 5 5m0-5-5 5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
      on: '<svg viewBox="0 0 20 20"><path d="M3 7.5h3l4-3.5v12l-4-3.5H3z" fill="currentColor"/><path d="M13 7a4 4 0 0 1 0 6m2.5-8.5a7.5 7.5 0 0 1 0 11" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round"/></svg>',
    };

    root.classList.add('pr');
    root.innerHTML = `
      <div class="pr-nav"><span class="pr-round"></span>
        <button type="button" class="pr-sound" aria-label="Play the song">${SPEAKER.off}</button></div>
      <section>
        <div class="pr-head"><b>Whose song is this?</b><span class="pr-picks"></span></div>
        <div class="pr-players"></div>
        <p class="pr-foot"></p>
      </section>
      <section>
        <div class="pr-head"><b>Bonuses</b></div>
        <div class="pr-bonus"></div>
      </section>
      <div class="pr-turntable">
        <div class="pr-plinth"></div>
        <div class="pr-platter"></div>
        <div class="pr-record"><span class="pr-label">?</span></div>
        <div class="pr-arm"><i></i></div><span class="pr-pivot"></span>
      </div>
      <div class="pr-timer"><div class="pr-track"><span></span></div>
        <div class="pr-cap"><span class="pr-cap-l"></span><span class="pr-cap-r"></span></div></div>
      <div class="pr-reveal" hidden></div>`;
    const $ = (s) => root.querySelector(s);
    const tt = $('.pr-turntable'), fill = $('.pr-track span');

    const tiles = {};
    ['song', 'artist', 'album'].forEach((k) => {
      const t = h('div', 'pr-tile');
      t.innerHTML = `<span class="pr-tile-label">${k.toUpperCase()}</span><span class="pr-target"></span>`;
      $('.pr-bonus').append(t);
      tiles[k] = t;
    });

    let round = 3, t = 0, picks = [], tick = null, later = null, score = 450, playing = false;
    const buttons = PLAYERS.map((name) => {
      const b = h('button', 'pr-player', name);
      b.type = 'button';
      b.addEventListener('click', () => pick(name, b));
      $('.pr-players').append(b);
      return b;
    });

    const showPicks = () => {
      $('.pr-picks').textContent = `${picks.length}/2 guesses`;
      $('.pr-foot').textContent = picks.length < 2 ? `Guess ${2 - picks.length} more` : 'Locked in — revealed at the end of the round';
      buttons.forEach((b) => {
        const on = picks.includes(b.dataset.name || b.textContent.replace('✓ ', ''));
        b.classList.toggle('on', on);
        b.classList.toggle('dim', picks.length >= 2 && !on);
      });
    };
    buttons.forEach((b) => { b.dataset.name = b.textContent; });
    const pick = (name, b) => {
      if (picks.length >= 2 || picks.includes(name) || !$('.pr-reveal').hidden) return;
      picks.push(name);
      b.textContent = `✓ ${name}`;
      showPicks();
      if (picks.length === 2) { clearTimeout(later); later = setTimeout(reveal, 1500); }
    };

    const solve = (k, text, who, hint) => {
      const tile = tiles[k];
      tile.className = 'pr-tile ' + (hint ? 'hinted' : 'solved pop');
      tile.innerHTML = `<span class="pr-tile-label">${k.toUpperCase()}</span><span class="pr-answer"></span><span class="pr-by"></span>`;
      tile.querySelector('.pr-answer').textContent = text;
      tile.querySelector('.pr-by').textContent = hint ? 'revealed' : who;
    };
    const miss = (k, who) => {
      const tile = tiles[k];
      const tag = h('span', 'pr-tag', who);
      tile.append(tag);
      tile.classList.remove('shake');
      void tile.offsetWidth;
      tile.classList.add('shake');
      setTimeout(() => tag.remove(), 900);
    };

    const caption = () => {
      const left = CLIP - t;
      $('.pr-cap-l').textContent = !playing ? 'Putting the next record on…'
        : t < HINT_AT ? `Album art & answers in ${HINT_AT - t}s` : 'Album art & answers revealed — bonus closed';
      $('.pr-cap-r').textContent = playing ? `${left}s` : '';
      fill.style.width = `${(t / CLIP) * 100}%`;
      fill.classList.toggle('hint', t >= HINT_AT);
    };

    const second = () => {
      t += 1;
      SCRIPT.forEach(([at, k, who, hit]) => {
        if (at !== t) return;
        if (hit) solve(k, SONG[k], who); else miss(k, who);
      });
      if (t === HINT_AT) Object.keys(tiles).forEach((k) => { if (!tiles[k].classList.contains('solved')) solve(k, SONG[k], '', true); });
      caption();
      if (t >= CLIP) reveal();
    };

    const start = () => {
      clearInterval(tick);
      clearTimeout(later);
      t = 0; picks = []; playing = false;
      $('.pr-round').textContent = `Round ${round} of 15`;
      $('.pr-reveal').hidden = true;
      buttons.forEach((b) => { b.textContent = b.dataset.name; });
      Object.entries(tiles).forEach(([k, tile]) => {
        tile.className = 'pr-tile';
        tile.innerHTML = `<span class="pr-tile-label">${k.toUpperCase()}</span><span class="pr-target"></span>`;
      });
      showPicks();
      tt.classList.remove('playing', 'drop');
      void tt.offsetWidth;
      tt.classList.add('drop');
      caption();
      music.song(round);
      // Cueing, then the needle drops and the clock runs.
      later = setTimeout(() => { playing = true; tt.classList.add('playing'); caption(); tick = setInterval(second, 1000); }, 1600);
    };

    const reveal = () => {
      clearInterval(tick);
      clearTimeout(later);
      tt.classList.remove('playing');
      const right = picks.filter((p) => OWNERS.includes(p)).length;
      const gain = right * 150;
      score += gain;
      const box = $('.pr-reveal');
      box.innerHTML = `
        <p class="pr-belonged">It belonged to</p>
        <p class="pr-owners">${OWNERS.join(' &amp; ')}</p>
        <p class="pr-song"><b>${SONG.song}</b><span>${SONG.artist} · ${SONG.album}</span></p>
        <p class="pr-result ${gain ? 'good' : ''}">${gain ? `+${gain}` : 'No points this round'}</p>
        <div class="pr-board">
          ${[['Cara', 1300], ['Me', score], ['Bob', 600], ['Dan', 300]].sort((a, b) => b[1] - a[1])
            .map(([n, s], i) => `<div class="${n === 'Me' ? 'me' : ''}"><span>${i + 1}</span><span>${n}</span><b>${s.toLocaleString()}</b></div>`).join('')}
        </div>
        <button type="button" class="pr-next">Next round</button>`;
      box.querySelector('.pr-next').addEventListener('click', () => { round = round >= 15 ? 1 : round + 1; start(); });
      box.hidden = false;
    };

    // A made-up chiptune per round, from Web Audio. Off until the visitor taps the speaker.
    const music = (() => {
      const SCALE = [0, 2, 4, 7, 9, 12, 14, 16];
      let ctx = null, timer = null, step = 0, next = 0, melody = [], key = 0, on = false;
      const tune = (seed) => {
        let x = seed * 7919 + 13;
        const r = () => (x = (x * 9301 + 49297) % 233280) / 233280;
        return Array.from({ length: 16 }, () => (r() < 0.22 ? null : SCALE[Math.floor(r() * SCALE.length)]));
      };
      const note = (freq, at, dur, type, vol) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = type;
        o.frequency.value = freq;
        g.gain.setValueAtTime(vol, at);
        g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
        o.connect(g).connect(ctx.destination);
        o.start(at);
        o.stop(at + dur);
      };
      const schedule = () => {
        while (next < ctx.currentTime + 0.2) {
          const n = melody[step % 16];
          if (n !== null) note(440 * 2 ** ((n + key) / 12), next, 0.16, 'square', 0.035);
          if (step % 4 === 0) note(110 * 2 ** ((key + (step % 16 >= 8 ? 5 : 0)) / 12), next, 0.3, 'triangle', 0.09);
          next += 0.14;
          step += 1;
        }
      };
      return {
        song(i) { melody = tune(i); key = [0, 3, -2, 5, 2][i % 5]; step = 0; },
        toggle() {
          on = !on;
          if (on) {
            ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
            ctx.resume();
            next = ctx.currentTime + 0.05;
            timer = setInterval(schedule, 50);
          } else {
            clearInterval(timer);
            if (ctx) ctx.suspend();
          }
          return on;
        },
        close() { clearInterval(timer); if (ctx) ctx.close(); },
      };
    })();
    const sound = $('.pr-sound');
    sound.addEventListener('click', () => {
      const on = music.toggle();
      sound.innerHTML = on ? SPEAKER.on : SPEAKER.off;
      sound.setAttribute('aria-label', on ? 'Mute the song' : 'Play the song');
    });

    start();
    return () => { clearInterval(tick); clearTimeout(later); music.close(); };
  };

  // ---------------------------------------------------------------- Cardoku (the real game)
  // The game loads once into a layer that stays on the phone. Switching apps only hides it,
  // so a game in progress is still there when Cardoku is opened again.
  let cardoku = null;
  apps.cardoku = (root) => {
    root.classList.add('mini-frame');
    if (!cardoku) {
      cardoku = h('div', 'mini-keep');
      const loading = h('div', 'mini-loading', 'Shuffling the deck…');
      const frame = document.createElement('iframe');
      frame.title = 'Cardoku, playable';
      frame.src = 'https://play.cardoku.com/';
      frame.allow = 'autoplay; fullscreen';
      frame.addEventListener('load', () => loading.remove(), { once: true });
      cardoku.append(loading, frame);
      root.closest('.phone-screen').append(cardoku);
    }
    // Shown once the app window has finished growing out of its icon.
    const show = setTimeout(() => cardoku.classList.add('on'), 380);
    return () => { clearTimeout(show); cardoku.classList.remove('on'); };
  };

  // ---------------------------------------------------------------- SkratchPad
  // Matches the app's iPhone drawing screen (skratchpad/SkratchPad/ColoringView.swift): lilac paper,
  // round toolbar buttons, the white canvas with the app's "Skratchpad" tracing page, and the
  // bottom bar with the color button and three brush sizes. Colors and mixes are the app's own.
  apps.skratchpad = (root) => {
    const CRAYONS = ['#E53935', '#FF7043', '#FFB300', '#FDD835', '#7CB342', '#2E7D32',
      '#29B6F6', '#1E40AF', '#8E24AA', '#EC407A', '#8D6E63', '#212121'];
    const MIXES = {
      Rainbow: ['#E53935', '#FF9800', '#FDD835', '#43A047', '#1E88E5', '#8E24AA'],
      Berry: ['#E53935', '#8E24AA', '#1E40AF', '#8E24AA'],
      Ocean: ['#00BCD4', '#1E88E5', '#26A69A'],
      Sunset: ['#FDD835', '#FF7043', '#EC407A'],
    };
    const SIZES = [0.015, 0.035, 0.07];
    const ICON = {
      house: '<svg viewBox="0 0 20 20"><path d="M10 3 2.5 9.5H5V17h3.8v-4.5h2.4V17H15V9.5h2.5z" fill="currentColor"/></svg>',
      undo: '<svg viewBox="0 0 20 20"><path d="M7.5 5 3.5 9l4 4M4 9h7.5a4.5 4.5 0 0 1 0 9H9" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      redo: '<svg viewBox="0 0 20 20"><path d="m12.5 5 4 4-4 4M16 9H8.5a4.5 4.5 0 0 0 0 9H11" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      trash: '<svg viewBox="0 0 20 20"><path d="M4 5.5h12M8 5.5V4h4v1.5M5.5 5.5l.8 11h7.4l.8-11" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      palette: '<svg viewBox="0 0 20 20"><path d="M10 2.5a7.5 7.5 0 0 0 0 15c1.2 0 1.6-.8 1.2-1.6-.5-1 .1-2.1 1.3-2.1H15a2.5 2.5 0 0 0 2.5-2.5C17.5 6.6 14.1 2.5 10 2.5z" fill="currentColor"/><circle cx="6.5" cy="9" r="1.3" fill="#000" opacity=".55"/><circle cx="9.5" cy="6" r="1.3" fill="#000" opacity=".55"/><circle cx="13.5" cy="7.5" r="1.3" fill="#000" opacity=".55"/></svg>',
      eraser: '<svg viewBox="0 0 20 20"><path d="m11.5 3.5 5 5-7.5 7.5H5.5l-2.5-2.5z" fill="#ff2d55"/><path d="M3 16h14" stroke="#ff2d55" stroke-width="1.8" stroke-linecap="round"/></svg>',
    };
    const conic = (cs) => `conic-gradient(${[...cs, cs[0]].join(', ')})`;

    root.classList.add('sp');
    root.innerHTML = `
      <div class="sp-top">
        <button type="button" class="sp-round blue" data-act="page" aria-label="Switch page">${ICON.house}</button>
        <span class="sp-gap"></span>
        <button type="button" class="sp-round orange" data-act="undo" aria-label="Undo">${ICON.undo}</button>
        <button type="button" class="sp-round orange" data-act="redo" aria-label="Redo">${ICON.redo}</button>
        <button type="button" class="sp-round red" data-act="clear" aria-label="Start over">${ICON.trash}</button>
      </div>
      <div class="sp-paper"><canvas></canvas></div>
      <div class="sp-bar">
        <button type="button" class="sp-color" aria-label="Colors"><span class="sp-now"></span><span class="sp-badge">${ICON.palette}</span></button>
        <span class="sp-gap"></span>
        ${SIZES.map((s, i) => `<button type="button" class="sp-size" data-size="${i}" aria-label="Brush size ${i + 1}"><i style="--d:${[12, 18, 28][i]}px"></i></button>`).join('')}
      </div>
      <div class="sp-dim" hidden></div>
      <div class="sp-panel" hidden>
        <p class="sp-section">Colors</p><div class="sp-grid"></div>
        <p class="sp-section">Mixes</p><div class="sp-mixes"></div>
      </div>`;
    const $ = (s) => root.querySelector(s);
    const canvas = $('canvas'), paper = $('.sp-paper');

    let brush = { color: CRAYONS[0] }, size = 1, showPage = true;
    let strokes = [], undone = [], current = null;

    const swatch = (b, label) => {
      const s = h('button', 'sp-swatch');
      s.type = 'button';
      s.setAttribute('aria-label', label);
      if (b.eraser) { s.classList.add('eraser'); s.innerHTML = ICON.eraser; }
      else s.style.background = b.mix ? conic(b.mix) : b.color;
      s.addEventListener('click', () => { brush = b; closePanel(); paint(); });
      return s;
    };
    CRAYONS.forEach((c) => $('.sp-grid').append(swatch({ color: c }, 'Crayon')));
    $('.sp-grid').append(swatch({ eraser: true }, 'Eraser'));
    Object.entries(MIXES).forEach(([name, cs]) => $('.sp-mixes').append(swatch({ mix: cs }, name)));

    const openPanel = () => { $('.sp-dim').hidden = false; $('.sp-panel').hidden = false; };
    const closePanel = () => { $('.sp-dim').hidden = true; $('.sp-panel').hidden = true; };
    $('.sp-color').addEventListener('click', openPanel);
    $('.sp-dim').addEventListener('click', closePanel);
    root.querySelectorAll('.sp-size').forEach((b) => b.addEventListener('click', () => { size = +b.dataset.size; paint(); }));

    // The toolbar and bar show the current brush, size and what can be undone.
    const paint = () => {
      const now = $('.sp-now');
      now.style.background = brush.eraser ? '#fff' : brush.mix ? conic(brush.mix) : brush.color;
      now.innerHTML = brush.eraser ? ICON.eraser : '';
      root.querySelectorAll('.sp-size').forEach((b, i) => {
        b.classList.toggle('on', i === size);
        b.querySelector('i').style.background = brush.eraser ? 'rgba(142,142,147,.4)' : brush.mix ? conic(brush.mix) : brush.color;
      });
      $('[data-act="undo"]').disabled = !strokes.length;
      $('[data-act="redo"]').disabled = !undone.length;
    };

    // ----- Canvas
    const dpr = window.devicePixelRatio || 1;
    canvas.width = paper.clientWidth * dpr;
    canvas.height = paper.clientHeight * dpr;
    const g = canvas.getContext('2d');
    const side = Math.min(canvas.width, canvas.height);
    const page = new Image();
    page.src = 'img/projects/mini/skratchpad-page.png';
    page.onload = () => render();

    const mixColor = (cs, dist, w) => {
      const band = Math.max(side * 0.035, w * 1.2);
      const pos = (dist / band) % cs.length;
      const a = cs[Math.floor(pos)], b = cs[(Math.floor(pos) + 1) % cs.length], f = pos % 1;
      const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
      const [x, y] = [rgb(a), rgb(b)];
      return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * f)).join(',')})`;
    };
    const segment = (s, i) => {
      const p = s.pts[i - 1], q = s.pts[i];
      g.strokeStyle = s.brush.eraser ? '#fff' : s.brush.mix ? mixColor(s.brush.mix, q.d, s.w) : s.brush.color;
      g.lineWidth = s.w;
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(q.x, q.y);
      g.stroke();
    };
    const dot = (s) => {
      const p = s.pts[0];
      g.fillStyle = s.brush.eraser ? '#fff' : s.brush.mix ? s.brush.mix[0] : s.brush.color;
      g.beginPath();
      g.arc(p.x, p.y, s.w / 2, 0, Math.PI * 2);
      g.fill();
    };
    const drawStroke = (s) => { if (s.pts.length === 1) dot(s); else for (let i = 1; i < s.pts.length; i++) segment(s, i); };
    const render = () => {
      g.fillStyle = '#fff';
      g.fillRect(0, 0, canvas.width, canvas.height);
      if (showPage && page.complete && page.naturalWidth) {
        const k = Math.min(canvas.width / page.naturalWidth, canvas.height / page.naturalHeight);
        const w = page.naturalWidth * k, hh = page.naturalHeight * k;
        g.drawImage(page, (canvas.width - w) / 2, (canvas.height - hh) / 2, w, hh);
      }
      g.lineCap = 'round';
      g.lineJoin = 'round';
      strokes.forEach(drawStroke);
      paint();
    };

    const at = (e) => {
      const r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (canvas.width / r.width), y: (e.clientY - r.top) * (canvas.height / r.height) };
    };
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      current = { brush, w: SIZES[size] * side, pts: [{ ...at(e), d: 0 }] };
      strokes.push(current);
      undone = [];
      g.lineCap = 'round';
      g.lineJoin = 'round';
      dot(current);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!current) return;
      const p = at(e), last = current.pts[current.pts.length - 1];
      p.d = last.d + Math.hypot(p.x - last.x, p.y - last.y);
      current.pts.push(p);
      segment(current, current.pts.length - 1);
    });
    const up = () => { if (current) { current = null; paint(); } };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);

    root.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
      const act = b.dataset.act;
      if (act === 'undo' && strokes.length) undone.push(strokes.pop());
      if (act === 'redo' && undone.length) strokes.push(undone.pop());
      if (act === 'clear') { strokes = []; undone = []; }
      if (act === 'page') showPage = !showPage;
      render();
    }));

    render();
    return () => {};
  };

  // ---------------------------------------------------------------- Road Trip
  // Matches the app (roadtrip/Shared/GreenSignView.swift): a drive from San Francisco to Salt Lake
  // City on I-80. The sign holds still and moves on one city every 5 seconds: the city just passed
  // slides off, and the miles and arrival times update to the next ones.
  apps['road-trip'] = (root) => {
    // [city, miles from San Francisco] along I-80 east (approximate)
    const ROUTE = [
      ['Oakland', 9], ['Vallejo', 30], ['Fairfield', 47], ['Vacaville', 57], ['Davis', 74], ['Sacramento', 88],
      ['Auburn', 121], ['Colfax', 137], ['Truckee', 185], ['Reno', 217], ['Fernley', 250], ['Lovelock', 309],
      ['Winnemucca', 383], ['Battle Mountain', 436], ['Elko', 507], ['Wells', 557], ['West Wendover', 616],
    ];
    const DEST = ['Salt Lake City', 735];
    const STEP_MS = 5000;
    const MPH = 68;
    const ICON = {
      gps: '<svg viewBox="0 0 16 16"><path d="M14.5 1.5 1.8 7.1l5.6 1.5 1.5 5.6z" fill="currentColor"/></svg>',
      road: '<svg viewBox="0 0 16 16"><path d="M5 1 2 15M11 1l3 14M8 2v2.5M8 7v2.5M8 12v2" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>',
      speed: '<svg viewBox="0 0 16 16"><path d="M2.3 12a6.5 6.5 0 1 1 11.4 0" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/><path d="M8 10.5 11 5.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
      flag: '<svg viewBox="0 0 16 16"><path d="M3 15V2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M3.8 2h10v7h-10z" fill="#fff"/><path d="M3.8 2h2.5v2.3H3.8zm5 0h2.5v2.3H8.8zM6.3 4.3h2.5v2.4H6.3zm5 0h2.5v2.4h-2.5zM3.8 6.7h2.5V9H3.8zm5 0h2.5V9H8.8z" fill="#006b3f"/></svg>',
    };
    // The Interstate shield from the app's ShieldShape: blue, red top band, white outline and number.
    const shield = (n) => `<svg class="rt-shield" viewBox="-3 -3 101 106" aria-label="I-${n}">
      <defs><clipPath id="rt-clip"><path d="M0 10Q23.75-3 47.5 7Q71.25-3 95 10L95 45Q95 85 47.5 100Q0 85 0 45Z"/></clipPath></defs>
      <g clip-path="url(#rt-clip)"><rect x="0" y="0" width="95" height="100" fill="#00409e"/><rect x="0" y="0" width="95" height="27" fill="#bf1221"/></g>
      <path d="M0 10Q23.75-3 47.5 7Q71.25-3 95 10L95 45Q95 85 47.5 100Q0 85 0 45Z" fill="none" stroke="#fff" stroke-width="5"/>
      <text x="47.5" y="74" text-anchor="middle" fill="#fff" font-size="46" font-weight="700">${n}</text></svg>`;

    root.classList.add('rt');
    const title = h('h4', 'rt-title', 'Road Trip');
    const sign = h('div', 'rt-sign');
    const head = h('div', 'rt-head');
    head.innerHTML = `${shield(80)}<span class="rt-dir">EAST</span><span class="rt-pace">${MPH} mph avg</span>`;
    const rows = h('div', 'rt-rows');
    sign.append(head, rows);
    const pills = h('div', 'rt-pills');
    const pill = (icon, text, on) => {
      const p = h('span', 'rt-pill' + (on ? ' on' : ''));
      p.innerHTML = ICON[icon];
      p.append(text);
      return p;
    };
    const buttons = h('div', 'rt-buttons');
    const go = h('button', 'rt-go');
    go.type = 'button';
    const maps = h('button', 'rt-maps', 'Apple Maps');
    maps.type = 'button';
    buttons.append(go, maps);
    root.append(title, sign, pills, buttons);

    let passed = 0, driving = true, timer = null;   // passed: how many cities are behind us
    const traveled = () => (passed ? ROUTE[passed - 1][1] : 0);
    const dur = (mi) => {
      const m = Math.round((mi / MPH) * 60);
      const hrs = Math.floor(m / 60), mins = m % 60;
      return hrs ? (mins ? `${hrs}h ${mins}m` : `${hrs}h`) : `${mins}m`;
    };
    const arrive = (mi) => {
      const d = new Date(Date.now() + (mi / MPH) * 3600e3);
      const hr = d.getHours() % 12 || 12;
      return `${hr}:${String(d.getMinutes()).padStart(2, '0')}${d.getHours() < 12 ? 'a' : 'p'}`;
    };
    const row = ([name, at], last) => {
      const left = at - traveled();
      const r = h('div', 'rt-row' + (last ? ' rt-dest' : ''));
      const text = h('div', 'rt-text');
      const nameEl = h('span', 'rt-city');
      if (last) nameEl.innerHTML = ICON.flag;
      nameEl.append(name);
      text.append(nameEl, h('span', 'rt-eta', `${dur(left)}  ·  arrive ${arrive(left)}`));
      r.append(text, h('span', 'rt-mi', left < 1 ? '<1' : Math.round(left)));
      return r;
    };
    const draw = () => {
      const next = ROUTE.slice(passed, passed + 4);
      rows.replaceChildren(...next.map((c) => row(c, false)), row(DEST, true));
      pills.replaceChildren(
        pill('gps', driving ? 'Simulating' : 'GPS off', driving),
        pill('road', 'Freeway', driving),
        pill('speed', `${driving ? MPH : 0} mph`, false),
      );
      go.textContent = driving ? '■ Stop Trip' : '▶ Start Trip';
      go.classList.toggle('stop', driving);
    };
    // Pass the next city: its row slides off, then the sign redraws for the new spot on the road.
    const advance = () => {
      const first = rows.firstElementChild;
      if (passed >= ROUTE.length || !first || first.classList.contains('rt-dest')) { passed = 0; draw(); return; }   // arrived: start over
      first.classList.add('rt-leave');
      setTimeout(() => {
        passed += 1;
        draw();
        const fresh = rows.children[Math.min(3, ROUTE.length - passed - 1)];
        if (fresh && !fresh.classList.contains('rt-dest') && passed + 4 <= ROUTE.length) fresh.classList.add('rt-enter');
      }, 400);
    };
    const drive = () => { clearInterval(timer); if (driving) timer = setInterval(advance, STEP_MS); };
    go.addEventListener('click', () => { driving = !driving; draw(); drive(); });
    draw();
    drive();
    return () => clearInterval(timer);
  };

  // ---------------------------------------------------------------- Gyro Playground
  // Matches the app's first screen (gyro-playground/GyroPlayground/ContentView.swift): the live card
  // with x/y/z values and a 6-second chart, and the sensor list under it. The "sensors" follow the
  // pointer: move over the phone to tilt it, move fast to spin it.
  apps['gyro-playground'] = (root) => {
    const AXES = ['#FF3B30', '#34C759', '#007AFF'];
    const SENSORS = [
      { name: 'Gyroscope (raw)', unit: 'rad/s', labels: ['x', 'y', 'z'] },
      { name: 'Accelerometer (raw)', unit: 'g', labels: ['x', 'y', 'z'] },
      { name: 'Attitude', unit: '°', labels: ['pitch', 'roll', 'yaw'] },
    ];
    const ICON = {
      record: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="10" cy="10" r="4" fill="currentColor"/></svg>',
      walk: '<svg viewBox="0 0 20 20"><circle cx="11" cy="3.5" r="1.8" fill="currentColor"/><path d="m9.5 7-2.5 4 1.5 1 1.5-2.5 1 3-3 5.5m3.5-8 1.5 2 2.5.5M11 13l2.5 5" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      info: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 9v5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="10" cy="6.3" r="1.1" fill="currentColor"/></svg>',
      gear: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="2.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 2.5v2.2m0 10.6v2.2M2.5 10h2.2m10.6 0h2.2M4.7 4.7l1.6 1.6m7.4 7.4 1.6 1.6M4.7 15.3l1.6-1.6m7.4-7.4 1.6-1.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
      chevrons: '<svg viewBox="0 0 12 16"><path d="m3 6 3-3 3 3M3 10l3 3 3-3" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      wave: '<svg viewBox="0 0 20 20"><path d="M2 10h3l2-5 3 10 2-7 1.5 2H18" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    };

    root.classList.add('gy');
    root.innerHTML = `
      <div class="gy-tools">${ICON.record}${ICON.walk}${ICON.info}${ICON.gear}</div>
      <h4 class="gy-title">Gyro Playground</h4>
      <div class="gy-card gy-live">
        <div class="gy-live-head"><b class="gy-name"></b>${ICON.chevrons}<span class="gy-unit"></span>${ICON.info}</div>
        <div class="gy-axes">${[0, 1, 2].map((i) => `<div><span style="color:${AXES[i]}"></span><b></b></div>`).join('')}</div>
        <div class="gy-chart"><canvas></canvas><span class="gy-max"></span><span class="gy-min"></span></div>
      </div>
      <div class="gy-card gy-list"></div>`;
    const $ = (s) => root.querySelector(s);
    const canvas = $('canvas'), chart = $('.gy-chart');
    const dpr = window.devicePixelRatio || 1;
    canvas.width = chart.clientWidth * dpr;
    canvas.height = chart.clientHeight * dpr;
    const g = canvas.getContext('2d');

    const list = $('.gy-list');
    const headingRow = h('div', 'gy-row gy-heading');
    headingRow.innerHTML = '<span>Heading</span><b></b>';
    list.append(headingRow);
    let selected = 0;
    const rows = SENSORS.map((s, i) => {
      const r = h('button', 'gy-row');
      r.type = 'button';
      r.innerHTML = `<span class="gy-row-name">${s.name}${ICON.wave}</span>
        <span class="gy-vals">${s.labels.map((l, j) => `<span><i style="color:${AXES[j]}">${l}</i><em></em></span>`).join('')}</span>`;
      r.addEventListener('click', () => { selected = i; pickSensor(); });
      list.append(r);
      return r;
    });
    const pickSensor = () => {
      const s = SENSORS[selected];
      $('.gy-name').textContent = s.name;
      $('.gy-unit').textContent = s.unit;
      root.querySelectorAll('.gy-axes span').forEach((el, i) => { el.textContent = s.labels[i]; });
      rows.forEach((r, i) => r.classList.toggle('on', i === selected));
    };
    pickSensor();

    // ----- Pretend sensors: attitude follows the pointer, the rest is worked out from it.
    const fmt = (v) => (v >= 0 ? '+' : '') + v.toFixed(3);
    const noise = (n) => (Math.random() - 0.5) * n;
    let tp = 0, tr = 0, idle = true, pitch = 0, roll = 0, yaw = 0, raf = 0, last = performance.now(), lastText = 0;
    const history = SENSORS.map(() => []);   // last 6 seconds of [x, y, z]
    const values = SENSORS.map(() => [0, 0, 0]);
    const onMove = (e) => {
      const r = root.getBoundingClientRect();
      tp = ((e.clientY - r.top) / r.height - 0.5) * -1.2;   // radians
      tr = ((e.clientX - r.left) / r.width - 0.5) * 1.2;
      idle = false;
    };
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerleave', () => { idle = true; });

    const draw = () => {
      const data = history[selected];
      const W = canvas.width, H = canvas.height, pad = 6 * dpr;
      g.clearRect(0, 0, W, H);
      if (data.length < 2) return;
      let lo = Infinity, hi = -Infinity;
      data.forEach((v) => v.forEach((x) => { lo = Math.min(lo, x); hi = Math.max(hi, x); }));
      if (hi - lo < 0.1) { const m = (hi + lo) / 2; lo = m - 0.05; hi = m + 0.05; }
      const y = (v) => pad + (1 - (v - lo) / (hi - lo)) * (H - pad * 2);
      const x = (i) => (i / (data.length - 1)) * W;
      if (lo < 0 && hi > 0) {
        g.strokeStyle = 'rgba(60,60,67,.21)';
        g.lineWidth = dpr;
        g.beginPath(); g.moveTo(0, y(0)); g.lineTo(W, y(0)); g.stroke();
      }
      g.lineWidth = 1.5 * dpr;
      g.lineJoin = 'round';
      [0, 1, 2].forEach((a) => {
        g.strokeStyle = AXES[a];
        g.beginPath();
        data.forEach((v, i) => (i ? g.lineTo(x(i), y(v[a])) : g.moveTo(x(i), y(v[a]))));
        g.stroke();
      });
      const lab = (v) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));
      $('.gy-max').textContent = lab(hi);
      $('.gy-min').textContent = lab(lo);
    };

    const loop = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      if (idle) { tp = Math.sin(now / 1100) * 0.18; tr = Math.cos(now / 1600) * 0.25; }
      const p0 = pitch, r0 = roll;
      pitch += (tp - pitch) * 0.12;
      roll += (tr - roll) * 0.12;
      const dy = roll * 0.6 * dt;
      yaw = (yaw + dy + Math.PI * 2) % (Math.PI * 2);
      const gyro = [(pitch - p0) / dt + noise(0.01), (roll - r0) / dt + noise(0.01), dy / dt + noise(0.01)];
      const accel = [-Math.sin(roll) + noise(0.004), Math.sin(pitch) + noise(0.004), -Math.cos(pitch) * Math.cos(roll) + noise(0.004)];
      const deg = 180 / Math.PI;
      const att = [pitch * deg, roll * deg, (yaw > Math.PI ? yaw - Math.PI * 2 : yaw) * deg];
      [gyro, accel, att].forEach((v, i) => {
        values[i] = v;
        history[i].push(v);
        if (history[i].length > 180) history[i].shift();
      });
      draw();
      if (now - lastText > 100) {   // numbers 10 times a second, like a readable instrument
        lastText = now;
        root.querySelectorAll('.gy-axes b').forEach((el, i) => { el.textContent = fmt(values[selected][i]); });
        rows.forEach((r, i) => r.querySelectorAll('em').forEach((el, j) => { el.textContent = fmt(values[i][j]); }));
        headingRow.querySelector('b').textContent = `${((360 - yaw * deg) % 360).toFixed(1)}°`;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  };

  // ---------------------------------------------------------------- Buttons
  // Matches the app's page (buttons/Buttons/ButtonsApp.swift and Bounce.swift): the three light
  // bulbs with their big switches, a "Switches" card, and the arcade +/− counter, on the
  // green-mint-teal background. Rounded type, springy presses.
  apps.buttons = (root) => {
    const BULBS = ['#FF3B30', '#FFCC00', '#007AFF'];
    const SWITCHES = [['🚀', 'Rocket', '#FF9500'], ['🌈', 'Rainbow', '#FF2D55'], ['🤖', 'Robot', '#5856D6']];
    const bulb = (on, c) => on
      ? `<svg viewBox="0 0 24 24"><path d="M12 2.5a6.5 6.5 0 0 0-3.8 11.8c.5.4.8 1 .8 1.6V17h6v-1.1c0-.6.3-1.2.8-1.6A6.5 6.5 0 0 0 12 2.5z" fill="${c}"/><path d="M9.5 19h5M10.5 21.5h3" stroke="${c}" stroke-width="1.8" stroke-linecap="round"/></svg>`
      : '<svg viewBox="0 0 24 24"><path d="M12 3.3a5.7 5.7 0 0 0-3.3 10.3c.7.5 1.1 1.3 1.1 2.1v.6h4.4v-.6c0-.8.4-1.6 1.1-2.1A5.7 5.7 0 0 0 12 3.3z" fill="none" stroke="rgba(60,60,67,.6)" stroke-width="1.6"/><path d="M9.5 19h5M10.5 21.5h3" stroke="rgba(60,60,67,.6)" stroke-width="1.8" stroke-linecap="round"/></svg>';
    const MOON = '<svg viewBox="0 0 20 20"><path d="M12.5 3a7 7 0 1 0 4.5 11.5A6 6 0 0 1 12.5 3z" fill="#5856D6"/></svg>';
    const sun = (c) => `<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="4" fill="${c}"/><path d="M10 1.5v2.5m0 12v2.5M1.5 10H4m12 0h2.5M4 4l1.8 1.8m8.4 8.4L16 16M4 16l1.8-1.8m8.4-8.4L16 4" stroke="${c}" stroke-width="1.8" stroke-linecap="round"/></svg>`;

    root.classList.add('bt');
    // The bulbs tint the whole screen, so the tint goes behind everything in the app window.
    const tint = h('div', 'bt-tint');
    root.parentElement.prepend(tint);

    const boing = (el) => { el.classList.remove('boing'); void el.offsetWidth; el.classList.add('boing'); };

    // ----- Bulbs
    const bulbs = h('div', 'bt-bulbs');
    const lit = [false, false, false];
    const paintTint = () => {
      tint.replaceChildren(...BULBS.filter((_, i) => lit[i]).map((c) => {
        const layer = h('span');
        layer.style.background = c;
        return layer;
      }));
    };
    BULBS.forEach((c, i) => {
      const col = h('div', 'bt-bulb');
      const icon = h('span', 'bt-bulb-icon');
      icon.innerHTML = bulb(false, c);
      const sw = h('button', 'bt-big');
      sw.type = 'button';
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-checked', 'false');
      sw.setAttribute('aria-label', 'Light');
      sw.style.setProperty('--c', c);
      const knob = h('span', 'bt-knob');
      knob.innerHTML = MOON;
      sw.append(knob);
      sw.addEventListener('click', () => {
        lit[i] = !lit[i];
        sw.setAttribute('aria-checked', String(lit[i]));
        sw.classList.toggle('on', lit[i]);
        knob.innerHTML = lit[i] ? sun(c) : MOON;
        icon.innerHTML = bulb(lit[i], c);
        icon.classList.toggle('on', lit[i]);
        icon.style.setProperty('--c', c);
        boing(icon);
        paintTint();
      });
      col.append(icon, sw);
      bulbs.append(col);
    });

    // ----- Switches card
    const card = h('div', 'bt-card');
    card.append(h('h5', null, 'Switches'));
    SWITCHES.forEach(([emoji, label, c]) => {
      const row = h('label', 'bt-row');
      const icon = h('span', 'bt-emoji', emoji);
      const input = h('input', 'bt-switch');
      input.type = 'checkbox';
      input.style.setProperty('--c', c);
      input.addEventListener('change', () => { icon.classList.toggle('on', input.checked); boing(icon); });
      row.append(icon, h('span', 'bt-label', label), input);
      card.append(row);
    });

    // ----- More! (arcade buttons around a counter)
    const more = h('div', 'bt-card bt-more');
    const minus = h('button', 'bt-arcade minus', '−');
    const plus = h('button', 'bt-arcade plus', '+');
    minus.type = plus.type = 'button';
    minus.setAttribute('aria-label', 'Minus');
    plus.setAttribute('aria-label', 'Plus');
    const count = h('b', 'bt-count', '0');
    let n = 0;
    const set = (v) => {
      n = Math.max(0, Math.min(24, v));
      count.textContent = n;
      boing(count);
      minus.disabled = n === 0;
      plus.disabled = n === 24;
    };
    minus.addEventListener('click', () => set(n - 1));
    plus.addEventListener('click', () => set(n + 1));
    more.append(h('h5', null, 'More!'), h('div', 'bt-arcades'));
    more.querySelector('.bt-arcades').append(minus, count, plus);
    set(0);

    root.append(bulbs, card, more);
    return () => tint.remove();
  };

  return apps;
})();
