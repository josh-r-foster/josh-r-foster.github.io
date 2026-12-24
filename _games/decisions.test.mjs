import assert from 'node:assert/strict';
import { test } from 'node:test';

import agent, { bestReply, expectedPay } from './agent.mjs';
import choice from './choice.mjs';
import * as commons from './commons.mjs';
import curse, { cautiousBid } from './curse.mjs';
import { facts } from './facts.mjs';
import herd, { herdOn } from './herd.mjs';
import hoodie, { clearMarket } from './hoodie.mjs';
import menu, { profitFrom } from './menu.mjs';
import { questions } from './questions.mjs';
import surge, { clearingPrice } from './surge.mjs';
import sure from './sure.mjs';
import teamwork from './teamwork.mjs';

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
const settings = {
  hoodie: {}, sure: { rounds: 2 }, curse: { size: 5 }, surge: {}, menu: {}, agent: { visible: 0 },
  choice: { questions: questions.map(({ id }) => id) }, commons: { seconds: 45, open: 1 }, herd: {}, teamwork: { open: 1 },
};
const all = { hoodie, sure, curse, surge, menu, agent, choice, commons, herd, teamwork };
const act = (game, rules, id, body, now = context()) => {
  const { stage, step } = rules.playerView(game, id, now);
  rules.act(game, id, { type: stage, step, round: game.rounds.length, ...body }, now);
};

for (const [name, rules] of Object.entries(all)) {
  test(`${name}: simulated classes of every size finish every round, and money adds up`, () => {
    for (const size of [3, 4, 5, 7, 12, 13, 31, 70]) {
      const random = seeded(size);
      const bots = context({ random, isBot: () => true });
      const game = rules.create(settings[name]);
      const rounds = game.limit ?? 3;
      for (let round = 1; round <= rounds; round += 1) {
        rules.begin(game, ids(size), { ...bots, now: 0 });
        for (let tick = 1; game.phase === 'playing' && tick < 2000; tick += 1) {
          rules.tick(game, { ...bots, now: tick * 500 });
          for (const id of ids(size)) rules.playerView(game, id, bots);
          rules.hostView(game, { ...bots, complete: false });
        }
        assert.equal(game.phase, 'results', `round ${round} of ${size} players finished`);
      }
      const hidden = rules.hostView(game, { ...bots, complete: false });
      assert.equal('rounds' in hidden, false, 'results wait for the last round');
      const { rounds: results } = rules.hostView(game, bots);
      assert.equal(results.length, rounds);
      for (const id of ids(size)) {
        const view = rules.playerView(game, id, bots);
        assert.equal(view.state, 'closed');
        assert.ok(view.total === null || Number.isFinite(view.total), `${name} total ${view.total}`);
      }
      assert.deepEqual(rules.hostView(JSON.parse(JSON.stringify(game)), bots), rules.hostView(game, bots), 'a saved game reloads unchanged');
      if (game.limit) assert.throws(() => rules.begin(game, ids(size), bots), { status: 409 });
    }
  });

  test(`${name}: latecomers, removed players and an early end don't break a round`, () => {
    const now = context({ random: seeded(4) });
    const game = rules.create(settings[name]);
    rules.begin(game, ids(9), now);
    rules.enter(game, 'late', now);
    rules.enter(game, 'late', now);
    rules.playerView(game, 'late', now);
    for (const id of ['p1', 'p2']) rules.leave(game, id, now);
    for (let i = 0; game.phase === 'playing' && i < 5; i += 1) rules.end(game, now);
    assert.equal(game.phase, 'results');
    game.revealed = true;
    rules.hostView(game, now);
    for (const id of [...ids(9), 'late']) rules.playerView(game, id, now);
    if (!game.limit) {
      rules.begin(game, [...ids(9).slice(2), 'late'], now);
      assert.notEqual(rules.playerView(game, 'late', now).state, 'waiting');
    }
  });
}

test('decisions: stale, repeated and out-of-turn answers are refused', () => {
  const game = hoodie.create({});
  hoodie.begin(game, ids(3), context());
  const send = (body) => hoodie.act(game, 'p1', { type: 'value', step: 1, round: 1, amount: 20, ...body }, context());
  assert.throws(() => send({ round: 2 }), { status: 409 });
  assert.throws(() => send({ type: 'bid' }), { status: 409 });
  for (const amount of [-1, 2.5, 201, '20', null]) assert.throws(() => send({ amount }), { status: 400 });
  send();
  assert.throws(() => send(), { status: 409 });
  assert.throws(() => send({ step: 2 }), { status: 409 });
});

test('hoodie: one price clears the market', () => {
  const { price, trades, traded } = clearMarket({ a: 10, b: 30, c: 50 }, { d: 60, e: 40, f: 20 });
  assert.deepEqual([price, trades, traded.sort()], [35, 2, ['a', 'b', 'd', 'e']]);
  assert.equal(clearMarket({ a: 50 }, { b: 40 }).price, null);
  assert.equal(clearMarket({ a: 40 }, { b: 40 }).price, 40);
  assert.equal(clearMarket({}, { b: 40 }).trades, 0);
});

test('sure: scores ranges, and hides the answers until the round is over', () => {
  assert.ok(facts.every((set) => set.length === 10));
  const game = sure.create({ rounds: 1 });
  assert.throws(() => sure.create({ rounds: 3 }), { status: 400 });
  sure.begin(game, ['p1'], context());
  assert.throws(() => act(game, sure, 'p1', { low: 5, high: 2 }), { status: 400 });
  assert.equal(JSON.stringify(sure.playerView(game, 'p1', context())).includes('1878'), false);
  facts[0].forEach(({ answer }, i) => act(game, sure, 'p1', i < 4 ? { low: answer, high: answer } : { low: 0, high: 1 }));
  const view = sure.playerView(game, 'p1', context());
  assert.deepEqual([view.state, view.right, view.answered], ['closed', 4, 10]);
  assert.deepEqual(sure.hostView(game, context()).rounds[0].scores, [4]);
});

test('curse: the highest bid wins, pays its bid and can lose money', () => {
  const game = curse.create({ size: 3 });
  curse.begin(game, ids(3), context());
  const [group] = game.rounds[0].groups;
  assert.ok(Object.values(group.estimates).every((estimate) => Math.abs(estimate - group.value) <= 15));
  assert.equal('value' in curse.playerView(game, 'p1', context()), false);
  act(game, curse, 'p1', { amount: 120 });
  act(game, curse, 'p2', { amount: 20 });
  act(game, curse, 'p3', { amount: 0 });
  assert.equal(curse.playerView(game, 'p1', context()).total, group.value - 120);
  assert.equal(curse.playerView(game, 'p2', context()).total, 0);
  assert.ok(Math.abs(cautiousBid(60, 5) - 45) < 0.1);
});

test('surge: trucks sell out, a rush lifts the clearing price, and walking away from a gain is counted', () => {
  assert.equal(clearingPrice([12, 10, 8, 6], 2), 9);
  assert.equal(clearingPrice([12, 10], 5), 10);
  const game = surge.create({});
  const now = context();
  surge.begin(game, ids(8), now);
  const [{ trucks, customers, capacity }] = game.rounds[0].markets;
  assert.deepEqual([trucks.length, customers.length, capacity], [2, 6, 2]);
  assert.equal('menu' in surge.playerView(game, customers[0], now), false, 'prices are posted together');
  act(game, surge, trucks[0], { amount: 4 });
  act(game, surge, trucks[1], { amount: 40 });
  act(game, surge, customers[0], { truck: 0 });
  act(game, surge, customers[1], { truck: 0 });
  assert.throws(() => act(game, surge, customers[2], { truck: 0 }), { status: 409 });
  assert.throws(() => act(game, surge, customers[2], { truck: 7 }), { status: 400 });
  for (const id of customers.slice(2)) act(game, surge, id, { truck: null });
  assert.equal(game.phase, 'results');
  assert.equal(surge.playerView(game, trucks[0], now).sold, 2);
  const [round] = surge.hostView(game, now).rounds;
  assert.deepEqual([round.rush, round.sold, round.customers, round.couldGain, round.walked], [false, 2, 6, 2, 0]);
  surge.begin(game, ids(8), now);
  assert.equal(surge.playerView(game, trucks[0], now).rush, true);
  act(game, surge, trucks[0], { amount: 5 });
  act(game, surge, trucks[1], { amount: 5 });
  for (const id of customers) act(game, surge, id, { truck: null });
  assert.equal(surge.hostView(game, now).rounds[1].walked, 6);
});

test('menu: the best menu leaves power users something, and every menu gets both kinds of customer', () => {
  let best = 0;
  for (let basic = 0; basic <= 60; basic += 1) for (let premium = 0; premium <= 60; premium += 1) best = Math.max(best, profitFrom({ basic, premium }));
  assert.equal(best, 36);
  assert.equal(profitFrom({ basic: 12, premium: 32 }), 36);
  assert.equal(profitFrom({ basic: 12, premium: 40 }), 20, 'charging power users everything sends them to basic');
  const game = menu.create({});
  const now = context();
  menu.begin(game, ids(6), now);
  for (const id of ids(6)) act(game, menu, id, { basic: 12, premium: 32 });
  for (let i = 0; i < 4; i += 1) for (const id of ids(6)) act(game, menu, id, { plan: menu.playerView(game, id, now).kind === 'power' ? 'premium' : 'basic' });
  const { best: possible, rounds: [menus] } = menu.hostView(game, now);
  assert.ok(menus.every(({ profit, picks }) => profit === possible && picks.casual.length === 2 && picks.power.length === 2));
  assert.equal(menu.playerView(game, 'p1', now).total, 2 * 36 + 2 * 8);
});

test('agent: a big enough bonus makes hard work worthwhile, and hidden effort stays hidden', () => {
  assert.equal(bestReply({ wage: 30, bonus: 0 }), 'low');
  assert.equal(bestReply({ wage: 13, bonus: 30 }), 'high');
  assert.equal(bestReply({ wage: 13, bonus: 29 }), 'low');
  assert.equal(bestReply({ wage: 5, bonus: 30 }), 'decline');
  assert.equal(bestReply({ wage: 35, bonus: 0, required: true }), 'high');
  assert.equal(expectedPay({ wage: 35, bonus: 0, required: true }, 'low'), 0);
  const game = agent.create({ visible: 0 });
  const now = context({ random: () => 0 });
  agent.begin(game, ids(2), now);
  const [{ founder, worker }] = game.rounds[0].pairs;
  assert.equal(agent.playerView(game, worker, now).offer, null);
  act(game, agent, founder, { wage: 20, bonus: 30, required: true }, now);
  assert.equal(agent.playerView(game, worker, now).offer.required, false, "effort can't be required when it is hidden");
  act(game, agent, worker, { reply: 'high' }, now);
  assert.equal(agent.playerView(game, founder, now).reply, 'accepted');
  assert.deepEqual([founder, worker].map((id) => agent.playerView(game, id, now).total), [50, 35]);
  agent.begin(game, ids(2), now);
  assert.equal(game.rounds[1].pairs[0].founder, worker, 'roles swap');
  act(game, agent, worker, { safe: true }, now);
  assert.deepEqual([founder, worker].map((id) => agent.playerView(game, id, now).earned), [20, 30], 'nobody has to answer when there is no offer');
});

test('choice: versions are split evenly, and players see only their own', () => {
  assert.throws(() => choice.create({ questions: ['constructor'] }), { status: 400 });
  const game = choice.create({ questions: ['patience', 'framing'], rounds: 1 });
  assert.deepEqual([game.questions, game.planned], [['framing', 'patience'], 2]);
  const now = context();
  choice.begin(game, ids(71), now);
  const counts = [0, 1].map((version) => Object.values(game.rounds[0].version).filter((v) => v === version).length);
  assert.equal(Math.abs(counts[0] - counts[1]), 1);
  assert.equal('version' in choice.playerView(game, 'p1', now), false);
  assert.throws(() => act(game, choice, 'p1', { answer: 2 }), { status: 400 });
  act(game, choice, 'p1', { answer: 1 });
  choice.end(game, now);
  assert.equal('insight' in choice.hostView(game, now).rounds[0], false, 'hidden until revealed');
  for (const { versions } of questions) for (const { options, usual, number } of versions) assert.ok(options ? options.length === usual.length : number);
});

test('commons: the pool is shared, empties, and doubles between rounds', () => {
  const game = commons.create({ seconds: 45, open: 1 });
  const now = context();
  commons.begin(game, ids(4), now);
  const take = (id, amount, at = 0) => commons.act(game, id, { type: 'take', amount, round: game.rounds.length }, { ...now, now: at });
  assert.throws(() => take('p1', 50), { status: 400 });
  for (let i = 0; i < 10; i += 1) take('p1', 10);
  assert.equal(commons.playerView(game, 'p2', now).left, 60);
  assert.throws(() => take('p1', 1, 45_000), { status: 409 });
  for (const id of ids(4)) commons.act(game, id, { type: 'stop', round: 1 }, now);
  assert.deepEqual([game.phase, game.pools[0]], ['results', 120]);
  commons.begin(game, ids(4), now);
  for (let i = 0; i < 12; i += 1) take('p2', 10);
  assert.equal(game.phase, 'results', 'the round ends when the pool is empty');
  commons.begin(game, ids(4), now);
  assert.equal(commons.playerView(game, 'p1', now).left, 0);
  commons.tick(game, now);
  assert.equal(game.phase, 'results');
  assert.equal(commons.playerView(game, 'p2', now).total, 120);
  assert.equal(commons.mostPossible(5), 480);
});

test('herd: players go in order, see earlier calls, and keep their tip to themselves', () => {
  const game = herd.create({});
  const now = context();
  herd.begin(game, ids(6), now);
  const [team] = game.rounds[0].teams;
  const [first, second, third] = team.order;
  assert.equal(herd.playerView(game, second, now).state, 'wait');
  assert.equal('tip' in herd.playerView(game, second, now), false, 'tips arrive with the turn');
  assert.throws(() => herd.act(game, second, { type: 'call', step: 1, round: 1, call: 'hit' }, now), { status: 409 });
  act(game, herd, first, { call: 'hit' });
  const view = herd.playerView(game, second, now);
  assert.deepEqual([view.state, view.earlier.map(({ call }) => call)], ['turn', ['hit']]);
  assert.equal('truth' in view, false);
  herd.leave(game, second, now);
  assert.equal(herd.playerView(game, third, now).state, 'turn', 'a removed player is skipped');
  const made = (text) => text.split(' ').map((pair) => ({ call: pair[0] === 'H' ? 'hit' : 'flop', tip: pair[1] === 'h' ? 'hit' : 'flop' }));
  assert.equal(herdOn(made('Hh Ff Hh Hh Hf Hh')), 'hit');
  assert.equal(herdOn(made('Hh Hh Hh')), null, 'agreeing with your own tip is not herding');
  assert.equal(herdOn(made('Hh Hf Ff')), null);
});

test("teamwork: pays the slides' example", () => {
  const game = teamwork.create({ open: 0 });
  teamwork.begin(game, ids(6), context());
  [8, 5, 6, 7, 8, 9].forEach((hours, i) => act(game, teamwork, `p${i + 1}`, { hours }));
  const view = teamwork.playerView(game, 'p1', context());
  assert.deepEqual([view.earned, view.team.total, 'others' in view.team], [79, 43, false]);
});
