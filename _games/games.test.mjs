import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as auction from './auction.mjs';
import * as guess from './guess.mjs';
import * as stock from './stock.mjs';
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
const context = (options = {}) => ({ now: 0, random: seeded(7), isBot: () => false, nameOf: (id) => id, complete: true, ...options });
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
  const game = auction.create({ seconds: 60 });
  auction.begin(game, ['b1', 'b2', 's1', 's2'], context());
  game.roles = {
    b1: { side: 'buyer', limits: [60, 45, 30] }, b2: { side: 'buyer', limits: [50, 40, 20] },
    s1: { side: 'seller', limits: [20, 35, 55] }, s2: { side: 'seller', limits: [30, 42, 60] },
  };
  return game;
}
const place = (game, id, type, price, unit = 1, now = 1000) => auction.act(game, id, { type, price, unit, round: 1 }, context({ now }));

test('auction: trades at the waiting price, best price then earliest first', () => {
  const game = market();
  place(game, 's1', 'order', 45);
  place(game, 's2', 'order', 40);
  place(game, 's1', 'order', 40); // moves to the same price, behind s2
  place(game, 'b1', 'order', 55);
  assert.deepEqual(game.periods[0].trades, [{ buyer: 'b1', seller: 's2', price: 40, at: 1000, value: 60, cost: 30 }]);
  assert.equal(auction.playerView(game, 'b1', context()).profit, 20);
  assert.equal(auction.playerView(game, 's2', context()).profit, 10);
});

test('auction: three units trade in order, each at its own value or cost', () => {
  const game = market();
  const trade = (price, unit) => { place(game, 's1', 'order', price, unit); place(game, 'b1', 'take', price, unit); };
  trade(40, 1);
  assert.throws(() => place(game, 'b1', 'order', 40, 1), { status: 409 }, 'an order meant for the unit just traded');
  assert.throws(() => place(game, 'b1', 'order', 46, 2), { status: 400 }, 'above the second value');
  assert.equal(auction.playerView(game, 'b1', context()).own.length, 1);
  trade(45, 2);
  const view = auction.playerView(game, 'b1', context());
  assert.deepEqual([view.state, view.traded, view.profit], ['trading', 2, 20]);
  game.roles.b1.limits[2] = 58;
  trade(56, 3);
  assert.equal(auction.playerView(game, 'b1', context()).state, 'done');
  assert.throws(() => place(game, 'b1', 'order', 1, 4), { status: 409 });
  assert.equal(auction.playerView(game, 's1', context()).total, 20 + 10 + 1);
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
  assert.throws(() => place(game, 'b1', 'order', 40, 1, 60_000), { status: 409 });
  assert.equal(auction.tick(game, context({ now: 60_000 })), true);
  assert.equal(game.phase, 'results');
});

test('auction: a loss needs to be confirmed', () => {
  const game = market();
  place(game, 's1', 'order', 65);
  auction.act(game, 'b1', { type: 'order', price: 65, unit: 1, round: 1, loss: true }, context());
  assert.equal(auction.playerView(game, 'b1', context()).profit, -5);
});

test('auction: every class size gets a workable market with a price that is hard to guess', () => {
  const random = seeded(11);
  for (let size = 2; size <= 150; size += 1) {
    const now = context({ random });
    const game = auction.create({ seconds: 60 });
    auction.begin(game, ids(size), now);
    auction.end(game, now);
    game.revealed = true;
    const { values, costs, prediction: { low, high, quantity } } = auction.hostView(game, now).periods[0];
    const units = Math.min(values.length, costs.length);
    assert.ok(quantity >= units * 0.7 && (quantity < units || size < 12), `${quantity} of ${units} units trade with ${size} players`);
    assert.ok(costs[0] > 0 && values[0] <= 200);
    if (size < 12) continue;
    for (let price = low; price <= high; price += 1) assert.notEqual(price % 5, 0, `$${low} to $${high} with ${size} players`);
    for (const { side, limits } of Object.values(game.roles)) {
      assert.ok(side === 'buyer' ? limits[0] > high : limits[0] < low, 'everyone can gain from their first unit');
    }
  }
});

test('auction: hides the prediction until revealed, and simulated traders approach it', () => {
  const random = seeded(3);
  const bots = context({ random, isBot: () => true });
  const game = auction.create({ seconds: 120 });
  auction.begin(game, ids(30), bots);
  for (let now = 0; now <= 120_000; now += 500) if (game.phase === 'playing') auction.tick(game, { ...bots, now });
  const hidden = auction.hostView(game, bots).periods[0];
  assert.equal('prediction' in hidden, false);
  assert.equal('values' in hidden, false);
  game.revealed = true;
  const { prediction, efficiency, average, trades } = auction.hostView(game, bots).periods[0];
  assert.ok(efficiency > 0.85 && efficiency <= 1, `efficiency ${efficiency}`);
  assert.ok(Math.abs(average - prediction.low) < 8, `average ${average}, predicted ${prediction.low}`);
  assert.ok(Math.abs(trades.length - prediction.quantity) <= 5);
});

test('guess: the closest to the target wins, and ties split the prize', () => {
  const game = guess.create({ fraction: '2/3' });
  guess.begin(game, ids(3));
  const pick = (id, number, round = 1) => guess.act(game, id, { type: 'guess', number, round });
  for (const number of [-1, 101, 2.5, '5', undefined]) assert.throws(() => pick('p1', number), { status: 400 });
  pick('p1', 90);
  assert.throws(() => pick('p1', 10), { status: 409 });
  assert.equal(guess.playerView(game, 'p2').last, null);
  assert.equal('average' in guess.playerView(game, 'p1'), false, 'nothing is shown until everyone has picked');
  pick('p2', 30);
  pick('p3', 30); // average 50, target 33.3
  assert.equal(game.phase, 'results');
  assert.equal(guess.playerView(game, 'p2').payoff, 50);
  assert.equal(guess.playerView(game, 'p1').payoff, 0);
  assert.equal('rounds' in guess.hostView(game, context({ complete: false })), false);
  assert.equal(guess.hostView(game, context()).rounds[0].average, 50);
  guess.begin(game, ids(3));
  assert.equal(guess.playerView(game, 'p2').total, 50);
  guess.leave(game, 'p3');
  pick('p1', 0, 2);
  pick('p2', 1, 2);
  assert.equal(game.phase, 'results', 'the round does not wait for a removed player');
  assert.deepEqual(guess.score({ guesses: { a: 1, b: 3 } }, '1/2').winners, ['a']);
});

test('stock: trades move cash and shares, and only what a player has', () => {
  const game = stock.create({ seconds: 50, rounds: 2 });
  stock.begin(game, ids(2), context());
  const play = (id, type, price, now = 1000) => stock.act(game, id, { type, price, round: 1 }, context({ now }));
  assert.throws(() => play('p1', 'bid', 5001), { status: 400 });
  play('p1', 'ask', 700);
  assert.throws(() => play('p1', 'bid', 800), { status: 400 }, 'no trading with yourself');
  assert.throws(() => play('p2', 'buy', 600), { status: 409 });
  play('p2', 'bid', 750);
  assert.deepEqual(game.holdings, { p1: { shares: 5, cash: 5700 }, p2: { shares: 7, cash: 4300 } });
  play('p2', 'bid', 4300);
  play('p1', 'ask', 4300); // sells to the waiting bid
  assert.equal(game.holdings.p2.cash, 0);
  assert.throws(() => play('p2', 'bid', 1), { status: 400 });
  for (let i = 0; i < 4; i += 1) { game.holdings.p2.cash += 1; play('p1', 'ask', 1); play('p2', 'buy', 1); }
  assert.throws(() => play('p1', 'ask', 1), { status: 400 });
  stock.end(game, context({ now: 2000 }));
  assert.equal(game.holdings.p2.cash, 12 * game.periods[0].dividend);
  stock.begin(game, ids(2), context());
  stock.end(game, context());
  assert.throws(() => stock.begin(game, ids(2), context()), { status: 409 }, 'no periods after the last dividend');
  assert.equal(stock.playerView(game, 'p2', context()).rank, 2);
});

test('stock: a simulated market conserves cash and shares, and values fall to the last dividend', () => {
  const random = seeded(5);
  const bots = context({ random, isBot: () => true });
  const game = stock.create({ seconds: 50, rounds: 10 });
  for (let period = 1; period <= 10; period += 1) {
    stock.begin(game, ids(30), bots);
    for (let now = 0; game.phase === 'playing'; now += 500) stock.tick(game, { ...bots, now });
  }
  const holdings = Object.values(game.holdings);
  const paid = game.periods.reduce((sum, p) => sum + p.dividend, 0);
  assert.equal(holdings.reduce((sum, h) => sum + h.shares, 0), 180);
  assert.equal(holdings.reduce((sum, h) => sum + h.cash, 0), 30 * 5000 + 180 * paid);
  assert.ok(holdings.every((h) => h.cash >= 0 && h.shares >= 0));
  assert.equal('value' in stock.hostView(game, bots).periods[0], false, 'hidden until revealed');
  game.revealed = true;
  const { periods } = stock.hostView(game, bots);
  assert.ok(periods.every((p) => p.trades.length > 10));
  assert.deepEqual([periods[0].value, periods[0].least, periods[0].most, periods[9].value], [7, 4, 10, 0.7]);
});
