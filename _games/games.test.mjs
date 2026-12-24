import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as auction from './auction.mjs';
import * as ultimatum from './ultimatum.mjs';

function seeded(seed) {
  let state = seed;
  return () => { // mulberry32
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}
const context = (options = {}) => ({ now: 0, random: seeded(7), isBot: () => false, nameOf: (id) => id, ...options });
const ids = (count) => Array.from({ length: count }, (_, i) => `p${i + 1}`);

test('ultimatum: pays both sides only when the offer is accepted', () => {
  const game = ultimatum.create({ pot: 10 });
  ultimatum.begin(game, ids(2), context());
  const { proposer, responder } = game.rounds[0].pairs[0];
  assert.throws(() => ultimatum.act(game, responder, { type: 'respond', accept: true, round: 1 }), { status: 409 });
  assert.throws(() => ultimatum.act(game, proposer, { type: 'offer', amount: 2.5, round: 1 }), { status: 400 });
  ultimatum.act(game, proposer, { type: 'offer', amount: 3, round: 1 });
  assert.throws(() => ultimatum.act(game, proposer, { type: 'offer', amount: 1, round: 1 }), { status: 409 });
  ultimatum.act(game, responder, { type: 'respond', accept: true, round: 1 });
  ultimatum.end(game);
  assert.equal(ultimatum.playerView(game, proposer, context()).total, 7);
  assert.equal(ultimatum.playerView(game, responder, context()).total, 3);

  ultimatum.begin(game, ids(2), context());
  const second = game.rounds[1].pairs[0];
  assert.equal(second.proposer, responder, 'roles swap');
  assert.throws(() => ultimatum.act(game, second.proposer, { type: 'offer', amount: 3, round: 1 }), { status: 409 });
  ultimatum.act(game, second.proposer, { type: 'offer', amount: 1, round: 2 });
  ultimatum.act(game, second.responder, { type: 'respond', accept: false, round: 2 });
  assert.equal(ultimatum.playerView(game, proposer, context()).total, 7);
});

test('ultimatum: an odd player gets a robot that is left out of the results', () => {
  const game = ultimatum.create({ pot: 10 });
  const now = context();
  ultimatum.begin(game, ids(5), now);
  assert.equal(game.rounds[0].pairs.length, 3);
  const robotPair = game.rounds[0].pairs.find((p) => Object.values(p).includes(ultimatum.ROBOT));
  const human = robotPair.proposer === ultimatum.ROBOT ? robotPair.responder : robotPair.proposer;
  assert.equal(ultimatum.playerView(game, human, now).simulated, true);
  ultimatum.end(game);
  assert.equal(ultimatum.hostView(game, now).rounds[0].length, 2);
});

test('auction: equilibrium quantity, price range and surplus', () => {
  assert.deepEqual(auction.equilibrium([10, 8, 6, 4], [3, 5, 7, 9]), { quantity: 2, surplus: 10, low: 6, high: 7 });
  assert.deepEqual(auction.equilibrium([10, 10], [2]), { quantity: 1, surplus: 8, low: 10, high: 10 });
  assert.equal(auction.equilibrium([3], [5]).quantity, 0);
});

function market() {
  const game = auction.create({ seconds: 60 }, context());
  auction.begin(game, ['b1', 'b2', 's1', 's2'], context());
  game.roles = {
    b1: { side: 'buyer', limit: 60 }, b2: { side: 'buyer', limit: 50 },
    s1: { side: 'seller', limit: 20 }, s2: { side: 'seller', limit: 30 },
  };
  return game;
}
const place = (game, id, type, price, now = 1000) => auction.act(game, id, { type, price, round: 1 }, context({ now }));

test('auction: trades at the waiting price, best price then earliest first', () => {
  const game = market();
  place(game, 's1', 'order', 45);
  place(game, 's2', 'order', 40);
  place(game, 's1', 'order', 40); // moves to the same price, behind s2
  place(game, 'b1', 'order', 55);
  assert.deepEqual(game.periods[0].trades, [{ buyer: 'b1', seller: 's2', price: 40, at: 1000 }]);
  assert.throws(() => place(game, 'b1', 'order', 50), { status: 409 }, 'one unit per period');
  const view = auction.playerView(game, 'b1', context());
  assert.equal(view.profit, 20);
  assert.equal(auction.playerView(game, 's2', context()).profit, 10);
});

test('auction: blocks losing prices, stale prices and late orders', () => {
  const game = market();
  assert.throws(() => place(game, 'b2', 'order', 51), { status: 400 });
  assert.throws(() => place(game, 's2', 'order', 29), { status: 400 });
  place(game, 's1', 'order', 40);
  place(game, 's1', 'order', 42);
  assert.throws(() => place(game, 'b1', 'take', 40), { status: 409 });
  assert.deepEqual(game.periods[0].buyer, {}, 'a missed take leaves no order behind');
  place(game, 's1', 'cancel');
  assert.deepEqual(game.periods[0].seller, {});
  assert.throws(() => place(game, 'b1', 'order', 40, 60_000), { status: 409 });
  assert.equal(auction.tick(game, context({ now: 60_000 })), true);
  assert.equal(game.phase, 'results');
});

test('auction: hides the prediction until revealed, and simulated traders approach it', () => {
  const random = seeded(3);
  const bots = context({ random, isBot: () => true });
  const game = auction.create({ seconds: 120 }, bots);
  auction.begin(game, ids(30), bots);
  for (let now = 0; now <= 120_000; now += 500) if (game.phase === 'playing') auction.tick(game, { ...bots, now });
  const hidden = auction.hostView(game, bots).periods[0];
  assert.equal('prediction' in hidden, false);
  assert.equal('values' in hidden, false);
  game.revealed = true;
  const { prediction, efficiency, average, trades } = auction.hostView(game, bots).periods[0];
  assert.ok(efficiency > 0.85 && efficiency <= 1, `efficiency ${efficiency}`);
  assert.ok(Math.abs(average - prediction.low) < 8, `average ${average}, predicted ${prediction.low}`);
  assert.ok(Math.abs(trades.length - prediction.quantity) <= 3);
});
