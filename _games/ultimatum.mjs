// Ultimatum game. Each round pairs players at random. The proposer offers part of a pot and the
// responder accepts it (both are paid) or rejects it (neither is).
//
// When an odd number of players is present, one of them is matched with ROBOT. That player is told so,
// and the pair is left out of the class results.
import { RequestError, shuffle } from './util.mjs';

export const ROBOT = 'robot';
const steps = { 10: 1, 20: 1, 100: 5 };
const botDecisionChance = 0.2; // per half-second tick

const current = (game) => game.rounds.at(-1);
const finished = (pair) => pair.accepted !== null;
const waitingOn = (pair) => (finished(pair) ? null : pair.offer === null ? pair.proposer : pair.responder);
const payoffs = (game, pair) => (pair.accepted ? [game.pot - pair.offer, pair.offer] : [0, 0]);

export function create({ pot }) {
  if (!Object.hasOwn(steps, pot)) throw new RequestError(400, 'Choose a pot of $10, $20 or $100.');
  return { type: 'ultimatum', phase: 'intro', pot: Number(pot), step: steps[pot], revealed: false, rounds: [] };
}

export function begin(game, present, { random }) {
  if (!present.length) throw new RequestError(409, 'Nobody has joined yet.');
  // Players who have proposed least, relative to responding, propose next.
  const lead = Object.fromEntries(present.map((id) => [id, 0]));
  for (const { pairs } of game.rounds) {
    for (const { proposer, responder } of pairs) {
      if (proposer in lead) lead[proposer] += 1;
      if (responder in lead) lead[responder] -= 1;
    }
  }
  const order = shuffle(present, random).sort((a, b) => lead[a] - lead[b]);
  const half = random() < 0.5 ? Math.floor(order.length / 2) : Math.ceil(order.length / 2);
  const proposers = order.slice(0, half);
  const responders = shuffle(order.slice(half), random);
  const pairs = Array.from({ length: Math.max(proposers.length, responders.length) }, (_, i) => ({
    proposer: proposers[i] ?? ROBOT, responder: responders[i] ?? ROBOT, offer: null, accepted: null,
  }));
  game.rounds.push({ pairs });
  game.phase = 'playing';
}

function decide(game, pair, body) {
  if (body.type === 'offer') {
    const { amount } = body;
    if (!Number.isInteger(amount) || amount < 0 || amount > game.pot || amount % game.step) {
      throw new RequestError(400, `Offer between $0 and $${game.pot}.`);
    }
    pair.offer = amount;
  } else {
    if (typeof body.accept !== 'boolean') throw new RequestError(400, 'Accept or reject the offer.');
    pair.accepted = body.accept;
  }
}

export function act(game, id, body) {
  const pair = body.round === game.rounds.length && current(game)?.pairs.find((p) => p.proposer === id || p.responder === id);
  const expected = pair && (pair.offer === null ? 'offer' : 'respond');
  if (game.phase !== 'playing' || !pair || waitingOn(pair) !== id || body.type !== expected) {
    throw new RequestError(409, 'That decision has already been made or the round is over.');
  }
  decide(game, pair, body);
  endIfFinished(game);
}

function endIfFinished(game) {
  if (current(game).pairs.every(finished)) end(game);
}

// Simulated players offer a little under half on average and reject low offers more often than high ones.
function botDecision(game, pair, random) {
  if (pair.offer === null) {
    const share = Math.min(0.6, Math.max(0, 0.42 + (random() + random() + random() - 1.5) * 0.25));
    return { type: 'offer', amount: Math.round((share * game.pot) / game.step) * game.step };
  }
  return { type: 'respond', accept: random() < Math.max(0.05, (2.6 * pair.offer) / game.pot) };
}

export function tick(game, { random, isBot }) {
  let changed = false;
  for (const pair of current(game).pairs) {
    const id = waitingOn(pair);
    if (id && (id === ROBOT || isBot(id)) && random() < botDecisionChance) {
      decide(game, pair, botDecision(game, pair, random));
      changed = true;
    }
  }
  endIfFinished(game);
  return changed;
}

export function end(game) {
  game.phase = 'results';
}

export function leave() {} // A removed player's pair stays unfinished and the host ends the round.
export function enter() {} // Late arrivals play from the next round.

export function playerView(game, id, { isBot }) {
  const { pot, step, phase } = game;
  const view = { type: 'ultimatum', phase, pot, step, round: game.rounds.length, total: 0 };
  for (const { pairs } of game.rounds) {
    const pair = pairs.find((p) => p.proposer === id || p.responder === id);
    if (pair) view.total += payoffs(game, pair)[pair.proposer === id ? 0 : 1];
  }
  const pair = current(game)?.pairs.find((p) => p.proposer === id || p.responder === id);
  if (phase === 'intro' || !pair) return { ...view, state: 'waiting' };
  const proposing = pair.proposer === id;
  const partner = proposing ? pair.responder : pair.proposer;
  let state = proposing ? 'offer' : 'awaiting-offer';
  if (pair.offer !== null) state = proposing ? 'awaiting-answer' : 'respond';
  if (phase === 'results') state = 'unfinished';
  if (finished(pair)) state = 'done';
  return {
    ...view, state, proposing, offer: pair.offer, accepted: pair.accepted,
    simulated: partner === ROBOT || isBot(partner),
    payoff: finished(pair) ? payoffs(game, pair)[proposing ? 0 : 1] : null,
  };
}

export function hostView(game, { nameOf, isBot, complete }) {
  const { pot, step, phase, revealed } = game;
  const view = { type: 'ultimatum', phase, pot, step, revealed, round: game.rounds.length };
  if (phase === 'playing') {
    const { pairs } = current(game);
    return {
      ...view,
      pairs: pairs.length, offered: pairs.filter((p) => p.offer !== null).length, done: pairs.filter(finished).length,
    };
  }
  if (!complete) return view; // results wait until every round has been played
  const counted = game.rounds.map(({ pairs }) => pairs.filter((p) => p.proposer !== ROBOT && p.responder !== ROBOT));
  return {
    ...view,
    rounds: counted.map((pairs) => pairs.map((p) => ({
      proposer: nameOf(p.proposer), responder: nameOf(p.responder), offer: p.offer, accepted: p.accepted,
      simulated: isBot(p.proposer) || isBot(p.responder),
    }))),
  };
}
