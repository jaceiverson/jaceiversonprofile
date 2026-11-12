// Hearts rules tests: node --test tools/hearts-test/engine.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../js/hearts-engine.js');

const seats = () => ['Ann', 'Bo', 'Cy', 'Di'].map(name => ({ name, connected: true }));
const game = type => E.newGame(seats(), [], type);
const range = (suit, from, to) => Array.from({ length: to - from + 1 }, (_, i) => suit + (from + i));

// Deals these exact hands, skipping the pass, so the 2 of Clubs holder is on lead
function deal(G, hands) {
  assert.deepEqual(hands.flat().sort(), E.DECK.slice().sort(), 'test deal must use the whole deck once');
  E.setHands(G, hands, { keep: true });
  return G;
}

// Plays a card for whoever's turn it is, collecting the trick once all four are down
function play(G, card) {
  assert.equal(E.applyAction(G, G.turn, { type: 'play', card }), true, `${card} should be playable`);
  if (G.trickDone) E.collectTrick(G);
}

// Finishes the hand with every seat playing its first legal card
function playOut(G) {
  while (G.phase === 'play') play(G, E.legalPlays(G.hands[G.turn], G.trick, G)[0]);
}

// Everyone passes their first three cards; checks the cards land with the right player
function passAll(G) {
  const picks = G.hands.map(h => h.slice(0, 3));
  picks.forEach((cards, s) => assert.equal(E.applyAction(G, s, { type: 'pass', cards }), true));
  picks.forEach((cards, s) => assert.deepEqual(G.received[E.passTarget(s, G.passDir)], cards));
}

const ackAll = G => [0, 1, 2, 3].forEach(s => E.applyAction(G, s, { type: 'score-seen' }));

// Deal A: everyone has every suit
const DEAL_A = [
  [...range('c', 2, 4), ...range('d', 2, 5), ...range('s', 2, 4), ...range('h', 2, 4)],
  [...range('c', 5, 8), ...range('d', 6, 8), ...range('s', 5, 7), ...range('h', 5, 7)],
  [...range('c', 9, 11), ...range('d', 9, 12), ...range('s', 8, 10), ...range('h', 8, 10)],
  [...range('c', 12, 14), ...range('d', 13, 14), ...range('s', 11, 14), ...range('h', 11, 14)]
];

test('the deck has 52 different cards, 26 points, and everyone gets 13', () => {
  assert.equal(E.DECK.length, 52);
  assert.equal(new Set(E.DECK).size, 52);
  assert.equal(E.sumPoints(E.DECK), 26);
  assert.equal(E.pointsOf('s12'), 13);
  assert.equal(E.pointsOf('h2'), 1);
  assert.equal(E.pointsOf('s14'), 0);
  const G = game();
  assert.deepEqual(G.hands.map(h => h.length), [13, 13, 13, 13]);
  assert.deepEqual(G.hands.flat().sort(), E.DECK.slice().sort());
  assert.equal(E.cardName('s12'), 'Queen of Spades');
  assert.equal(E.cardLabel('h10'), '10♥');
});

test('passing goes left, right, across, keep, and the dealer moves left every hand', () => {
  const G = game({ mode: 'hands', value: 9 });
  const dirs = [];
  const dealers = [];
  while (G.phase !== 'gameover') {
    dirs.push(G.passDir);
    dealers.push(G.dealer);
    if (G.phase === 'passing') passAll(G);
    playOut(G);
    if (G.phase === 'score-review') ackAll(G);
  }
  assert.deepEqual(dirs, ['left', 'right', 'across', 'keep', 'left', 'right', 'across', 'keep', 'left']);
  assert.deepEqual(dealers, [0, 1, 2, 3, 0, 1, 2, 3, 0]);
});

test('pass targets: left is the next seat, right the one before, across two over', () => {
  assert.equal(E.passTarget(0, 'left'), 1);
  assert.equal(E.passTarget(3, 'left'), 0);
  assert.equal(E.passTarget(0, 'right'), 3);
  assert.equal(E.passTarget(0, 'across'), 2);
  assert.equal(E.passTarget(1, 'across'), 3);
  assert.equal(E.passSource(1, 'left'), 0);
  assert.equal(E.passSource(0, 'right'), 1);
  assert.equal(E.passSource(2, 'across'), 0);
});

test('cards change hands only once all four have passed', () => {
  const G = game();
  assert.equal(G.phase, 'passing');
  assert.equal(G.passDir, 'left');
  const before = G.hands.map(h => h.slice());
  const picks = before.map(h => h.slice(0, 3));
  for (let s = 0; s < 3; s++) assert.equal(E.applyAction(G, s, { type: 'pass', cards: picks[s] }), true);
  assert.equal(G.phase, 'passing');
  assert.deepEqual(G.hands, before);
  assert.equal(E.applyAction(G, 0, { type: 'pass', cards: before[0].slice(3, 6) }), false, 'no second pass');
  // Your passed cards are face down in front of you, and nobody sees what was passed to them yet
  const v = E.viewFor(G, 0);
  assert.equal(v.hand.length, 10);
  assert.deepEqual(v.counts, [10, 10, 10, 13]);
  assert.deepEqual(v.passed, [true, true, true, false]);
  assert.equal(v.received, null);

  assert.equal(E.applyAction(G, 3, { type: 'pass', cards: picks[3] }), true);
  assert.equal(G.phase, 'play');
  for (let s = 0; s < 4; s++) {
    const from = (s + 3) % 4;   // passing left, you get cards from the player on your right
    assert.deepEqual(G.received[s], picks[from]);
    assert.ok(picks[from].every(c => G.hands[s].includes(c)));
    assert.ok(picks[s].every(c => !G.hands[s].includes(c)));
    assert.equal(G.hands[s].length, 13);
  }
  assert.ok(G.hands[G.turn].includes('c2'), 'the 2 of Clubs leads');
});

test('a pass must be three different cards from your own hand', () => {
  const G = game();
  const h = G.hands[1];
  const notMine = G.hands[2][0];
  for (const cards of [h.slice(0, 2), h.slice(0, 4), [h[0], h[0], h[1]], [h[0], h[1], notMine], 'abc', null]) {
    assert.equal(E.applyAction(G, 1, { type: 'pass', cards }), false);
  }
  assert.equal(G.passes[1], null);
  assert.equal(E.applyAction(G, 1, { type: 'play', card: h[0] }), false, 'no playing during the pass');
});

test('the 2 of Clubs opens, and only on your turn', () => {
  const G = deal(game(), DEAL_A);
  assert.equal(G.passDir, 'keep');
  assert.equal(G.turn, 0);
  assert.deepEqual(E.legalPlays(G.hands[0], [], G), ['c2']);
  assert.equal(E.applyAction(G, 0, { type: 'play', card: 'c3' }), false);
  assert.equal(E.applyAction(G, 1, { type: 'play', card: 'c5' }), false);
  assert.equal(E.applyAction(G, 0, { type: 'play', card: 'c2' }), true);
  assert.equal(G.turn, 1);
});

test('you must follow suit, and the highest card of the suit led wins', () => {
  const G = deal(game(), DEAL_A);
  play(G, 'c2');
  assert.deepEqual(E.legalPlays(G.hands[1], G.trick, G), ['c8', 'c7', 'c6', 'c5']);
  assert.equal(E.applyAction(G, 1, { type: 'play', card: 'd6' }), false);
  play(G, 'c5');
  play(G, 'c9');
  play(G, 'c14');
  assert.equal(G.lastTrick.winner, 3);
  assert.equal(G.turn, 3, 'the winner leads next');
  assert.equal(G.trickNo, 1);
  // Off-suit cards never win, not even aces
  assert.equal(E.trickWinner([{ seat: 0, card: 'd5' }, { seat: 1, card: 's14' }, { seat: 2, card: 'd12' }, { seat: 3, card: 'h14' }]), 2);
});

test('no hearts or Queen on the first trick unless you hold nothing else', () => {
  // Seat 0 has every club, so everyone else is out of clubs on the first trick
  const G = deal(game(), [
    range('c', 2, 14),
    ['s12', ...range('h', 2, 7), ...range('d', 2, 7)],
    [...range('h', 8, 14), ...range('d', 8, 13)],
    ['d14', ...range('s', 2, 11), 's13', 's14']
  ]);
  play(G, 'c2');
  assert.deepEqual(E.legalPlays(G.hands[1], G.trick, G), range('d', 2, 7).reverse());
  assert.equal(E.applyAction(G, 1, { type: 'play', card: 's12' }), false);
  assert.equal(E.applyAction(G, 1, { type: 'play', card: 'h7' }), false);
  play(G, 'd7');
  assert.deepEqual(E.legalPlays(G.hands[2], G.trick, G), range('d', 8, 13).reverse());
  play(G, 'd8');
  assert.ok(!E.legalPlays(G.hands[3], G.trick, G).includes('s12'));

  // All hearts and the Queen: a heart is allowed, the Queen still isn't
  const H = deal(game(), [
    range('c', 2, 14),
    ['s12', ...range('h', 2, 13)],
    ['h14', ...range('d', 2, 13)],
    ['d14', ...range('s', 2, 11), 's13', 's14']
  ]);
  play(H, 'c2');
  assert.deepEqual(E.legalPlays(H.hands[1], H.trick, H), range('h', 2, 13).reverse());
});

test('hearts are broken by a heart or the Queen; the Queen can be led any time', () => {
  const G = deal(game(), DEAL_A);
  ['c2', 'c5', 'c9', 'c14'].forEach(c => play(G, c));
  assert.equal(G.heartsBroken, false);
  const lead = E.legalPlays(G.hands[3], [], G);
  assert.ok(!lead.some(c => c[0] === 'h'), 'no leading hearts yet');
  assert.ok(lead.includes('s12'), 'the Queen can be led');
  assert.equal(E.applyAction(G, 3, { type: 'play', card: 'h14' }), false);
  play(G, 's12');
  assert.equal(G.heartsBroken, true, 'the Queen breaks hearts');
  ['s4', 's7', 's10'].forEach(c => play(G, c));
  assert.equal(G.lastTrick.winner, 3);
  assert.equal(G.lastTrick.points, 13);
  assert.equal(G.taken[3], 13);
  assert.ok(E.legalPlays(G.hands[3], [], G).includes('h14'));

  // Only hearts left: you may lead one before they're broken
  assert.deepEqual(E.legalPlays(['h2', 'h5'], [], { trickNo: 4, heartsBroken: false }), ['h2', 'h5']);
  assert.deepEqual(E.legalPlays(['h2', 'c3'], [], { trickNo: 4, heartsBroken: false }), ['c3']);
});

test('hearts are 1 point, the Queen 13, so every hand hands out 26', () => {
  for (let i = 0; i < 50; i++) {
    const G = game();
    passAll(G);
    playOut(G);
    const r = G.history[0];
    assert.equal(r.taken.reduce((a, b) => a + b), 26);
    assert.equal(r.tricksWon.reduce((a, b) => a + b), 13);
    assert.deepEqual(G.scores, r.delta);
    if (r.moon === null) assert.deepEqual(r.delta, r.taken);
    assert.equal(r.taken[r.queenTo] >= 13, true, 'whoever took the Queen has at least 13');
  }
});

test('shooting the moon: 0 for the shooter, 26 for everyone else', () => {
  // The practice moon hand: the Ace of Clubs takes the first trick, then the hearts run
  const G = deal(game(), [
    ['c14', ...range('h', 3, 14)],
    [...range('c', 2, 7), ...range('d', 2, 8)],
    [...range('c', 8, 13), 'h2', ...range('d', 9, 14)],
    range('s', 2, 14)
  ]);
  assert.equal(G.turn, 1);
  playOut(G);
  assert.equal(G.phase, 'score-review');
  const r = G.history[0];
  assert.deepEqual(r.taken, [26, 0, 0, 0]);
  assert.equal(r.moon, 0);
  assert.equal(r.queenTo, 0);
  assert.deepEqual(r.delta, [0, 26, 26, 26]);
  assert.deepEqual(G.scores, [0, 26, 26, 26]);
});

// The moon hand from the test above, dealt to seat 0 again
const MOON_DEAL = [
  ['c14', ...range('h', 3, 14)],
  [...range('c', 2, 7), ...range('d', 2, 8)],
  [...range('c', 8, 13), 'h2', ...range('d', 9, 14)],
  range('s', 2, 14)
];

test('the game ends when someone reaches the goal, and the lowest score wins', () => {
  const G = deal(game(), MOON_DEAL);
  G.scores = [10, 80, 75, 70];
  playOut(G);
  assert.deepEqual(G.scores, [10, 106, 101, 96]);
  assert.equal(G.phase, 'gameover');
  assert.deepEqual(G.winners, [0]);

  // Under the goal: keep playing
  const H = deal(game(), MOON_DEAL);
  H.scores = [10, 20, 30, 40];
  playOut(H);
  assert.equal(H.phase, 'score-review');
  assert.equal(H.winners, null);
});

test('tied low scores share the win', () => {
  const G = deal(game(), MOON_DEAL);
  G.scores = [76, 50, 90, 95];
  playOut(G);
  assert.deepEqual(G.scores, [76, 76, 116, 121]);
  assert.equal(G.phase, 'gameover');
  assert.deepEqual(G.winners, [0, 1]);
});

test('a custom point goal and a set number of hands', () => {
  const G = deal(game({ mode: 'points', value: 26 }), MOON_DEAL);
  playOut(G);
  assert.equal(G.phase, 'gameover', '26 reaches a goal of 26');
  assert.deepEqual(G.winners, [0]);

  const H = game({ mode: 'hands', value: 2 });
  passAll(H);
  playOut(H);
  assert.equal(H.phase, 'score-review');
  ackAll(H);
  assert.equal(H.handNo, 2);
  passAll(H);
  playOut(H);
  assert.equal(H.phase, 'gameover');
  const low = Math.min(...H.scores);
  assert.deepEqual(H.winners, [0, 1, 2, 3].filter(s => H.scores[s] === low));
  assert.deepEqual(E.newGame(seats(), [], { mode: 'hands', value: 'x' }).gameType, { mode: 'hands', value: E.DEFAULT_HANDS });
  assert.deepEqual(E.newGame(seats(), []).gameType, { mode: 'points', value: 100 });
});

test('everyone checks the scorecard before the next deal', () => {
  const G = game();
  passAll(G);
  playOut(G);
  assert.equal(G.phase, 'score-review');
  for (let s = 0; s < 3; s++) assert.equal(E.applyAction(G, s, { type: 'score-seen' }), true);
  assert.equal(E.applyAction(G, 0, { type: 'score-seen' }), false, 'once each');
  assert.equal(G.phase, 'score-review');
  assert.equal(E.applyAction(G, 3, { type: 'score-seen' }), true);
  assert.equal(G.phase, 'passing');
  assert.equal(G.handNo, 2);
  assert.equal(G.passDir, 'right');
  assert.equal(G.dealer, 1);
});

test("a player's view never shows anyone else's cards", () => {
  const G = game();
  E.applyAction(G, 2, { type: 'pass', cards: G.hands[2].slice(0, 3) });
  for (let seat = 0; seat < 4; seat++) {
    const json = JSON.stringify(E.viewFor(G, seat, { log: true, live: true }));
    for (let other = 0; other < 4; other++) {
      if (other === seat) continue;
      for (const c of G.hands[other]) assert.ok(!json.includes(`"${c}"`), `seat ${seat} can see ${c}`);
    }
  }
  assert.equal(E.viewFor(G, 1).myPass, null);
  assert.deepEqual(E.viewFor(G, 2).myPass, G.passes[2]);
  assert.equal(E.viewFor(G, 0).log, null, 'the log is off unless the host turns it on');
});

test('play again starts a fresh game and keeps the last one for export', () => {
  const G = deal(game(), MOON_DEAL);
  G.scores = [0, 90, 90, 90];
  playOut(G);
  assert.equal(G.phase, 'gameover');
  assert.equal(E.applyAction(G, 2, { type: 'again' }), true);
  assert.equal(G.gameNo, 2);
  assert.equal(G.pastGames.length, 1);
  assert.deepEqual(G.scores, [0, 0, 0, 0]);
  assert.equal(G.phase, 'passing');
  assert.equal(G.winners, null);
  assert.equal(E.applyAction(G, 2, { type: 'again' }), false, 'only after a game ends');
});

test('CSV exports: one row per hand or per trick, and names are made safe', () => {
  const G = E.newGame(['=SUM(A1)', 'Bo, Jr.', 'Cy', 'Di'].map(name => ({ name })), [], { mode: 'hands', value: 2 });
  for (let hand = 0; hand < 2; hand++) {
    passAll(G);
    playOut(G);
    ackAll(G);
  }
  const games = [E.currentGame(G)];
  const hands = E.handsCsv(games).trim().split('\r\n');
  const tricks = E.tricksCsv(games).trim().split('\r\n');
  assert.equal(hands.length, 3);
  assert.equal(tricks.length, 27);
  assert.match(hands[0], /^Game,Hand,Dealer,Pass,Seat 1 Passed/);
  assert.ok(hands[1].includes("'=SUM(A1)"));
  assert.ok(hands[1].includes('"Bo, Jr."'));
  assert.ok(hands[1].includes(',Left,'));
  assert.ok(hands[2].includes(',Right,'));
});

test('400 bot games finish cleanly with every card played once per hand', () => {
  let state = 7;
  const random = Math.random;
  Math.random = () => ((state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296);
  try {
    for (let n = 0; n < 400; n++) {
      const G = game(n % 2 ? { mode: 'hands', value: 1 + (n % 9) } : { mode: 'points', value: 100 });
      let steps = 0;
      while (G.phase !== 'gameover') {
        assert.ok(steps++ < 20000, 'game should finish');
        const seat = [0, 1, 2, 3].find(s => E.botAction(G, s));
        assert.notEqual(seat, undefined, `someone should be able to act in ${G.phase}`);
        assert.equal(E.applyAction(G, seat, E.botAction(G, seat)), true);
        if (G.trickDone) E.collectTrick(G);
      }
      for (const h of G.log) {
        assert.equal(h.tricks.length, 13);
        assert.deepEqual(h.tricks.flatMap(t => t.plays.map(p => p.card)).sort(), E.DECK.slice().sort());
      }
      for (const r of G.history) {
        assert.equal(r.delta.reduce((a, b) => a + b), r.moon === null ? 26 : 78);
      }
      const totals = [0, 1, 2, 3].map(s => G.history.reduce((t, r) => t + r.delta[s], 0));
      assert.deepEqual(G.scores, totals);
      assert.ok(G.winners.length >= 1);
      assert.ok(G.winners.every(s => G.scores[s] === Math.min(...G.scores)));
    }
  } finally {
    Math.random = random;
  }
});
