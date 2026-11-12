/*
 * Hearts rules: the deck, passing, tricks, scoring, the practice bots, and the CSV exports.
 *
 * No DOM or networking here, so the same file runs in the page (as window.HeartsEngine, used by
 * js/hearts.js) and in Node for tests: const HeartsEngine = require('./js/hearts-engine.js');
 */
(function (root) {
  // ---------- Rules (The Spruce Crafts, four players; shooting the moon adds 26 to everyone else) ----------
  const SUITS = ['c', 'd', 's', 'h'];   // hand order, so black and red alternate
  const SUIT_NAMES = { c: 'Clubs', d: 'Diamonds', s: 'Spades', h: 'Hearts' };
  const SUIT_SYMBOLS = { c: '♣', d: '♦', s: '♠', h: '♥' };
  const RANK_LABELS = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
  const RANK_NAMES = { 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace' };
  // Cards are suit + rank, 2 through 14 (aces high): 'c2' is the 2 of Clubs, 's12' the Queen of Spades
  const DECK = SUITS.flatMap(s => Array.from({ length: 13 }, (_, i) => s + (i + 2)));
  const QUEEN = 's12';       // the Queen of Spades (the Black Maria)
  const TWO_CLUBS = 'c2';    // whoever holds it leads the first trick
  const TRICKS = 13;
  const PASS_COUNT = 3;
  const MOON_POINTS = 26;
  const WIN_SCORE = 100;
  const DEFAULT_HANDS = 8;
  // Hand 1 passes left, 2 right, 3 across, 4 keeps, then it repeats
  const PASS_DIRS = ['left', 'right', 'across', 'keep'];
  // Seats count up to the left (play goes clockwise), so passing left goes to the next seat
  const PASS_OFFSET = { left: 1, right: 3, across: 2, keep: 0 };

  const suitOf = c => c[0];
  const rankOf = c => Number(c.slice(1));
  const rankLabel = c => RANK_LABELS[rankOf(c)] || String(rankOf(c));
  const pointsOf = c => (c === QUEEN ? 13 : suitOf(c) === 'h' ? 1 : 0);
  const sumPoints = cards => cards.reduce((t, c) => t + pointsOf(c), 0);
  const cardName = c => `${RANK_NAMES[rankOf(c)] || rankOf(c)} of ${SUIT_NAMES[suitOf(c)]}`;
  const cardLabel = c => rankLabel(c) + SUIT_SYMBOLS[suitOf(c)];
  const passDirFor = handNo => PASS_DIRS[(handNo - 1) % PASS_DIRS.length];
  const passTarget = (seat, dir) => (seat + PASS_OFFSET[dir]) % 4;
  const passSource = (seat, dir) => (seat - PASS_OFFSET[dir] + 4) % 4;

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // Clubs, Diamonds, Spades, Hearts; high cards on the left
  function sortHand(cards) {
    return cards.slice().sort((a, b) =>
      SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || rankOf(b) - rankOf(a));
  }

  // What a player may play. state is anything with trickNo and heartsBroken (the game, or a player's view of it).
  function legalPlays(hand, trick, state) {
    const first = state.trickNo === 0;
    if (!trick.length) {
      // The 2 of Clubs opens the hand
      if (first && hand.includes(TWO_CLUBS)) return [TWO_CLUBS];
      if (first || state.heartsBroken) return hand.slice();
      // Hearts can't be led until a heart or the Queen has been played, unless hearts are all you have
      const other = hand.filter(c => suitOf(c) !== 'h');
      return other.length ? other : hand.slice();
    }
    const lead = suitOf(trick[0].card);
    const follow = hand.filter(c => suitOf(c) === lead);
    if (follow.length) return follow;
    if (!first) return hand.slice();
    // Out of clubs on the first trick: no hearts and no Queen, unless that's all you have (then a heart)
    const safe = hand.filter(c => !pointsOf(c));
    if (safe.length) return safe;
    const hearts = hand.filter(c => suitOf(c) === 'h');
    return hearts.length ? hearts : hand.slice();
  }

  // No trump in Hearts: the highest card of the suit led takes the trick
  function trickWinner(trick) {
    const lead = suitOf(trick[0].card);
    let best = trick[0];
    for (const p of trick.slice(1)) {
      if (suitOf(p.card) === lead && rankOf(p.card) > rankOf(best.card)) best = p;
    }
    return best.seat;
  }

  function normalizeGameType(type = {}) {
    const mode = type.mode === 'hands' ? 'hands' : 'points';
    const fallback = mode === 'hands' ? DEFAULT_HANDS : WIN_SCORE;
    const max = mode === 'hands' ? 100 : 1000;
    const value = Number.isFinite(Number(type.value)) ? Math.max(1, Math.min(max, Math.floor(Number(type.value)))) : fallback;
    return { mode, value };
  }

  function newGame(seats, pastGames = [], type = { mode: 'points', value: WIN_SCORE }) {
    const G = {
      seats, scores: [0, 0, 0, 0], history: [], log: [], handNo: 0, dealer: -1, winners: null,
      pastGames, gameNo: pastGames.length + 1, gameType: normalizeGameType(type)
    };
    startHand(G);
    return G;
  }

  function startHand(G) {
    const deck = shuffle(DECK.slice());
    G.handNo++;
    G.dealer = (G.dealer + 1) % 4;
    const passDir = passDirFor(G.handNo);
    G.log.push({ hand: G.handNo, dealer: G.dealer, passDir, tricks: [] });
    Object.assign(G, {
      phase: 'passing',
      hands: [0, 1, 2, 3].map(i => sortHand(deck.slice(i * 13, i * 13 + 13))),
      passDir,
      passes: [null, null, null, null],     // the three cards each player chose to pass
      received: [null, null, null, null],   // what each player was passed, once everyone has passed
      scoreSeen: [false, false, false, false],
      turn: null,
      trick: [],                            // [{ seat, card }] in play order
      trickDone: false,                     // all four cards are down, waiting to be collected
      trickNo: 0,
      heartsBroken: false,
      taken: [0, 0, 0, 0],                  // points captured this hand, per player
      tricksWon: [0, 0, 0, 0],
      lastTrick: null,
      result: null
    });
    if (passDir === 'keep') beginPlay(G);
  }

  // Everyone has their final 13 cards, so the 2 of Clubs leads
  function beginPlay(G) {
    G.hands = G.hands.map(sortHand);
    G.phase = 'play';
    G.turn = G.hands.findIndex(h => h.includes(TWO_CLUBS));
  }

  // Replaces the deal (the practice table's moon test hand). keep skips the pass on this hand.
  function setHands(G, hands, { keep = false } = {}) {
    G.hands = hands.map(sortHand);
    G.passes = [null, null, null, null];
    G.received = [null, null, null, null];
    if (keep) G.passDir = G.log[G.log.length - 1].passDir = 'keep';
    if (G.passDir === 'keep') beginPlay(G);
    else {
      G.phase = 'passing';
      G.turn = null;
    }
  }

  // All four have chosen: the cards change hands at the same time
  function exchangePasses(G) {
    G.hands = G.hands.map((h, s) => h.filter(c => !G.passes[s].includes(c)));
    G.passes.forEach((cards, s) => {
      const to = passTarget(s, G.passDir);
      G.hands[to] = G.hands[to].concat(cards);
      G.received[to] = cards.slice();
    });
    beginPlay(G);
  }

  // Applies a player's action if it's legal; returns whether anything changed.
  function applyAction(G, seat, a) {
    switch (a && a.type) {
      case 'pass': {
        if (G.phase !== 'passing' || !(seat >= 0 && seat < 4) || G.passes[seat]) return false;
        const hand = G.hands[seat];
        const cards = a.cards;
        if (!Array.isArray(cards) || cards.length !== PASS_COUNT || new Set(cards).size !== PASS_COUNT ||
          !cards.every(c => hand.includes(c))) return false;
        G.passes[seat] = cards.slice();
        if (G.passes.every(Boolean)) exchangePasses(G);
        return true;
      }

      case 'play': {
        if (G.phase !== 'play' || G.trickDone || seat !== G.turn) return false;
        if (!legalPlays(G.hands[seat], G.trick, G).includes(a.card)) return false;
        G.hands[seat] = G.hands[seat].filter(c => c !== a.card);
        G.trick.push({ seat, card: a.card });
        if (pointsOf(a.card)) G.heartsBroken = true;   // a heart or the Queen breaks hearts
        if (G.trick.length < 4) {
          G.turn = (seat + 1) % 4;
          return true;
        }
        const w = trickWinner(G.trick);
        const pts = sumPoints(G.trick.map(p => p.card));
        G.taken[w] += pts;
        G.tricksWon[w]++;
        G.lastTrick = { plays: G.trick.slice(), winner: w, points: pts };
        G.log[G.log.length - 1].tricks.push(G.lastTrick);
        G.trickDone = true;
        G.turn = w;   // trick winner leads next
        return true;
      }

      case 'score-seen':
        if (G.phase !== 'score-review' || G.scoreSeen[seat]) return false;
        G.scoreSeen[seat] = true;
        if (G.scoreSeen.every(Boolean)) startHand(G);
        return true;

      case 'again':
        if (G.phase !== 'gameover') return false;
        Object.assign(G, newGame(G.seats, G.pastGames.concat(currentGame(G)), G.gameType));
        return true;
    }
    return false;
  }

  // Clears a finished trick off the table (the host calls this after a short pause)
  function collectTrick(G) {
    if (!G.trickDone) return;
    G.trick = [];
    G.trickDone = false;
    G.trickNo++;
    if (G.trickNo === TRICKS) endHand(G);
  }

  // Hearts are 1 point each and the Queen 13. Take all 26 and you shoot the moon: you score 0 and
  // everyone else takes 26. The game ends once someone reaches the point goal (or after the last hand
  // of a set-length game); the lowest score wins, and tied low scores share the win.
  function endHand(G) {
    const moon = G.taken.indexOf(MOON_POINTS);
    const shooter = moon >= 0 ? moon : null;
    const delta = shooter === null ? G.taken.slice() : G.taken.map((_, s) => (s === shooter ? 0 : MOON_POINTS));
    G.scores = G.scores.map((s, i) => s + delta[i]);
    const queenTrick = G.log[G.log.length - 1].tricks.find(t => t.plays.some(p => p.card === QUEEN));

    G.result = {
      passDir: G.passDir,
      passes: G.passDir === 'keep' ? null : G.passes.map(p => p.slice()),
      taken: G.taken.slice(), tricksWon: G.tricksWon.slice(), delta, moon: shooter,
      queenTo: queenTrick ? queenTrick.winner : null
    };
    G.history.push({ hand: G.handNo, ...G.result, scores: G.scores.slice() });

    const over = G.gameType.mode === 'points'
      ? G.scores.some(s => s >= G.gameType.value)
      : G.handNo >= G.gameType.value;
    if (over) {
      const low = Math.min(...G.scores);
      G.winners = [0, 1, 2, 3].filter(s => G.scores[s] === low);
      G.phase = 'gameover';
    } else {
      G.phase = 'score-review';
      G.scoreSeen = [false, false, false, false];
    }
  }

  // What one seat is allowed to see: their own hand and pass, who has passed, and the trick log if the
  // host allows it (everyone gets the full log once the game is over). Everyone's passes become public
  // in the history once the hand is over.
  function viewFor(G, seat, { log = false, live = false } = {}) {
    const mine = seat >= 0 ? G.passes[seat] : null;
    const passing = G.phase === 'passing';
    const v = {
      phase: G.phase, mySeat: seat, handNo: G.handNo, dealer: G.dealer, turn: G.turn, gameType: G.gameType,
      passDir: G.passDir, passed: G.passes.map(Boolean), myPass: mine ? mine.slice() : null,
      received: seat >= 0 && G.received[seat] ? G.received[seat].slice() : null,
      scoreSeen: G.scoreSeen, log: log || G.phase === 'gameover' ? G.log : null, live,
      trick: G.trick, trickDone: G.trickDone, trickNo: G.trickNo, heartsBroken: G.heartsBroken,
      taken: G.taken, tricksWon: G.tricksWon, lastTrick: G.lastTrick, scores: G.scores,
      history: G.history, result: G.result, winners: G.winners, gameNo: G.gameNo,
      pastGames: G.phase === 'gameover' ? G.pastGames : null,
      seats: G.seats.map(s => ({ name: s.name, connected: s.connected, voice: s.voice || null, pid: s.pid || null })),
      // Passed cards are face down on the table until everyone has passed
      counts: G.hands.map((h, s) => h.length - (passing && G.passes[s] ? PASS_COUNT : 0)),
      hand: seat < 0 ? [] : passing && mine ? G.hands[seat].filter(c => !mine.includes(c)) : G.hands[seat]
    };
    return v;
  }

  // ---------- Practice bots ----------
  // They only look at their own hand and what's been played, like a person would.

  // Pass the Queen and the high spades that could catch her (unless there are enough spades to hide
  // behind), then high hearts and high cards from short suits
  function botPassCards(hand) {
    const count = s => hand.filter(c => suitOf(c) === s).length;
    const longSpades = count('s') >= 5;
    const danger = c => {
      const s = suitOf(c);
      const r = rankOf(c);
      if (c === QUEEN) return longSpades ? 0 : 100;
      if (s === 's') return r > 12 && !longSpades ? 80 + r : r;
      if (s === 'h') return 20 + r * 3;
      return r * 2 + (count(s) <= 2 ? 25 : 0);
    };
    return hand.slice().sort((a, b) => danger(b) - danger(a)).slice(0, PASS_COUNT);
  }

  function botPlayCard(G, seat) {
    const hand = G.hands[seat];
    const legal = legalPlays(hand, G.trick, G);
    if (legal.length === 1) return legal[0];
    const byRank = (a, b) => rankOf(a) - rankOf(b);
    const played = new Set(G.log[G.log.length - 1].tricks.flatMap(t => t.plays.map(p => p.card))
      .concat(G.trick.map(p => p.card)));
    const queenOut = !played.has(QUEEN) && !hand.includes(QUEEN);   // someone else still holds her
    const bigSpade = c => suitOf(c) === 's' && rankOf(c) > 12;

    if (!G.trick.length) {
      // Lead low, and keep the Ace and King of Spades out of tricks the Queen could land on
      const cost = c => rankOf(c) + (c === QUEEN ? 40 : 0) + (queenOut && bigSpade(c) ? 30 : 0) + (suitOf(c) === 'h' ? 3 : 0);
      return legal.slice().sort((a, b) => cost(a) - cost(b))[0];
    }

    const lead = suitOf(G.trick[0].card);
    if (legal.every(c => suitOf(c) === lead) && hand.some(c => suitOf(c) === lead)) {
      const high = G.trick.filter(p => suitOf(p.card) === lead).map(p => rankOf(p.card)).reduce((a, b) => Math.max(a, b));
      // Drop the Queen under a higher spade
      if (lead === 's' && legal.includes(QUEEN) && high > 12) return QUEEN;
      const under = legal.filter(c => rankOf(c) < high).sort(byRank);
      if (under.length) return under[under.length - 1];   // highest card that still loses
      const safe = legal.filter(c => c !== QUEEN).sort(byRank);
      const options = safe.length ? safe : legal.slice().sort(byRank);
      // Last to play takes it anyway, so shed the highest; otherwise go low and hope someone goes over
      return G.trick.length === 3 ? options[options.length - 1] : options[0];
    }

    // Can't follow: unload the Queen, the spades that could catch her, high hearts, then the highest card
    const count = s => hand.filter(c => suitOf(c) === s).length;
    const cost = c => (c === QUEEN ? 1000 : queenOut && bigSpade(c) ? 500 + rankOf(c)
      : suitOf(c) === 'h' ? 200 + rankOf(c) : rankOf(c) + (count(suitOf(c)) <= 2 ? 5 : 0));
    return legal.slice().sort((a, b) => cost(b) - cost(a))[0];
  }

  // The action a bot takes in this seat right now, or null if it's waiting on someone else
  function botAction(G, seat) {
    if (G.phase === 'passing') return G.passes[seat] ? null : { type: 'pass', cards: botPassCards(G.hands[seat]) };
    if (G.phase === 'play') return !G.trickDone && G.turn === seat ? { type: 'play', card: botPlayCard(G, seat) } : null;
    if (G.phase === 'score-review') return G.scoreSeen[seat] ? null : { type: 'score-seen' };
    return null;
  }

  // ---------- CSV export ----------
  // Two layouts: one row per hand (handsCsv) or one row per trick (tricksCsv). Both take a list of games,
  // so the same code exports one game or every game this session. Hand details repeat on each trick row
  // so the file sorts and filters cleanly in a spreadsheet. A hand still being played has no results
  // (and no passes, which aren't public until the hand is over).
  const PASS_LABELS = { left: 'Left', right: 'Right', across: 'Across', keep: 'No pass' };
  const cardList = list => (list || []).map(cardLabel).join(' ');
  const seatCols = label => [1, 2, 3, 4].map(n => `Seat ${n} ${label}`);
  const SEAT_HEAD = ['Seat 1', 'Seat 2', 'Seat 3', 'Seat 4'];
  const blanks = n => Array(n).fill('');

  // Snapshot of a game for exporting (names are kept as they were in that game)
  function currentGame(G) {
    return { game: G.gameNo, names: G.seats.map(s => s.name), log: G.log, history: G.history, gameType: G.gameType };
  }

  function csvCell(v) {
    if (typeof v === 'number') return String(v);
    let text = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;   // so spreadsheets don't run a name as a formula
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  const toCsv = rows => rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';

  function handsCsv(games) {
    const rows = [['Game', 'Hand', 'Dealer', 'Pass', ...seatCols('Passed'), 'Queen of Spades Taken By',
      'Shot the Moon', ...seatCols('Tricks'), ...seatCols('Points Taken'), ...seatCols('Hand Score'),
      ...seatCols('Total'), ...SEAT_HEAD]];
    for (const g of games) {
      for (const h of g.log) {
        const r = g.history.find(x => x.hand === h.hand);
        if (!r) continue;   // only finished hands
        rows.push([g.game, h.hand, g.names[h.dealer], PASS_LABELS[h.passDir],
          ...[0, 1, 2, 3].map(s => (r.passes ? cardList(r.passes[s]) : '')),
          r.queenTo === null ? '' : g.names[r.queenTo], r.moon === null ? '' : g.names[r.moon],
          ...r.tricksWon, ...r.taken, ...r.delta, ...r.scores, ...g.names]);
      }
    }
    return toCsv(rows);
  }

  function tricksCsv(games) {
    const rows = [['Game', 'Hand', 'Dealer', 'Pass', 'Trick', 'Led By', '1st Player', '1st Card', '2nd Player',
      '2nd Card', '3rd Player', '3rd Card', '4th Player', '4th Card', 'Taken By', 'Trick Points',
      ...seatCols('Hand Score'), ...seatCols('Total'), ...SEAT_HEAD]];
    for (const g of games) {
      for (const h of g.log) {
        const r = g.history.find(x => x.hand === h.hand);
        h.tricks.forEach((t, n) => rows.push([
          g.game, h.hand, g.names[h.dealer], PASS_LABELS[h.passDir], n + 1, g.names[t.plays[0].seat],
          ...t.plays.flatMap(p => [g.names[p.seat], cardLabel(p.card)]),
          g.names[t.winner], t.points,
          ...(r ? r.delta : blanks(4)), ...(r ? r.scores : blanks(4)), ...g.names
        ]));
      }
    }
    return toCsv(rows);
  }

  const HeartsEngine = {
    SUITS, SUIT_NAMES, SUIT_SYMBOLS, DECK, QUEEN, TWO_CLUBS, TRICKS, PASS_COUNT, MOON_POINTS, WIN_SCORE,
    DEFAULT_HANDS, PASS_DIRS, PASS_LABELS, suitOf, rankOf, rankLabel, pointsOf, sumPoints, cardName, cardLabel,
    passDirFor, passTarget, passSource, shuffle, sortHand, legalPlays, trickWinner, newGame, setHands,
    applyAction, collectTrick, viewFor, botAction, currentGame, handsCsv, tricksCsv
  };
  if (typeof module === 'object' && module.exports) module.exports = HeartsEngine;
  else root.HeartsEngine = HeartsEngine;
})(this);
