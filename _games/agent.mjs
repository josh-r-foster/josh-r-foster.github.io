// A principal-agent game. A founder offers a classmate a wage and a bonus to run a launch, or plays it safe. The
// classmate takes the contract or an outside offer, and chooses how hard to work. The bonus is paid only if the
// launch succeeds. When effort is visible, a contract can require it, and breaking the contract forfeits all pay.
import { decisionGame, ROBOT } from './decisions.mjs';
import { between, pairUp, RequestError, wholeNumber } from './util.mjs';

export const terms = {
  safe: 30, success: 100, failure: 20, outside: 20, effortCost: 15, chance: { high: 0.75, low: 0.25 }, maxPay: 100,
};
const { chance } = terms;

const pairOf = (round, id) => round.pairs.find(({ founder, worker }) => founder === id || worker === id);
const offerOf = (round, pair) => round.answers[0][pair.founder]?.[0] ?? null;
const replyOf = (round, pair) => round.answers[1][pair.worker]?.[0] ?? null;

// What a worker expects to earn from each kind of effort.
export function expectedPay({ wage, bonus, required }, effort) {
  const breach = required && effort === 'low';
  return (breach ? 0 : wage + chance[effort] * bonus) - (effort === 'high' ? terms.effortCost : 0);
}
export function bestReply(offer) {
  const effort = expectedPay(offer, 'high') >= expectedPay(offer, 'low') ? 'high' : 'low';
  return expectedPay(offer, effort) >= terms.outside ? effort : 'decline';
}

export default decisionGame({
  type: 'agent',
  late: false,
  settings({ visible }) {
    if (visible !== 0 && visible !== 1) throw new RequestError(400, "Choose whether founders can see effort.");
    return { visible: visible === 1 };
  },
  deal(game, round, ids, { random }) {
    const earlier = game.rounds.filter((other) => other !== round).flatMap(({ pairs }) => pairs.map(({ founder, worker }) => [founder, worker]));
    round.pairs = pairUp(ids, earlier, random).map(([founder = ROBOT, worker = ROBOT]) => ({ founder, worker }));
    if (ids.length % 2) round.active.push(ROBOT);
  },
  stages: [{
    name: 'offer',
    turns: (game, round, id) => (pairOf(round, id).founder === id ? 1 : 0),
    check(game, round, id, { safe, wage, bonus, required }) {
      if (safe === true) return { safe: true };
      const pay = (amount) => wholeNumber(amount, 0, terms.maxPay, `Offer a whole-dollar wage and bonus from $0 to $${terms.maxPay}.`);
      return { wage: pay(wage), bonus: pay(bonus), required: game.visible && required === true };
    },
    bot(game, round, id, { random }) {
      if (random() < 0.1) return { safe: true };
      return game.visible ? { wage: between(random, 30, 42), bonus: between(random, 0, 8), required: true }
        : { wage: between(random, 8, 28), bonus: between(random, 5, 45), required: false };
    },
  }, {
    name: 'reply',
    turns(game, round, id) {
      const pair = pairOf(round, id);
      const offer = offerOf(round, pair);
      return pair.worker === id && offer && !offer.safe ? 1 : 0;
    },
    check(game, round, id, { reply }) {
      if (!['high', 'low', 'decline'].includes(reply)) throw new RequestError(400, 'Choose an answer.');
      return reply;
    },
    bot: (game, round, id) => bestReply(offerOf(round, pairOf(round, id))),
  }],
  settle(game, round, { random }) {
    for (const pair of round.pairs) {
      const offer = offerOf(round, pair);
      const reply = replyOf(round, pair);
      pair.counted = Boolean(offer && (offer.safe || reply));
      if (!pair.counted) continue;
      if (offer.safe || reply === 'decline') {
        Object.assign(round.paid, { [pair.founder]: terms.safe, [pair.worker]: terms.outside });
        continue;
      }
      pair.success = random() < chance[reply];
      pair.breach = offer.required && reply === 'low';
      const pay = pair.breach ? 0 : offer.wage + (pair.success ? offer.bonus : 0);
      round.paid[pair.founder] = (pair.success ? terms.success : terms.failure) - pay;
      round.paid[pair.worker] = pay - (reply === 'high' ? terms.effortCost : 0);
    }
  },
  player(game, round, id, { isBot }) {
    const { visible } = game;
    if (!round) return { terms, visible };
    const pair = pairOf(round, id);
    const founder = pair.founder === id;
    const partner = founder ? pair.worker : pair.founder;
    const offer = offerOf(round, pair);
    const reply = replyOf(round, pair);
    const seen = founder || round.stage > 0; // the worker sees the contract once every founder has made an offer
    return {
      terms, visible, founder, simulated: partner === ROBOT || isBot(partner), offer: seen ? offer : null,
      ...(game.phase === 'results' && {
        counted: pair.counted, success: pair.success ?? null, breach: pair.breach ?? false,
        // The founder only learns how hard the worker tried when effort is visible.
        reply: !founder || visible || reply === 'decline' ? reply : reply && 'accepted',
      }),
    };
  },
  host(game, { complete, nameOf, isBot }) {
    const { visible } = game;
    if (!complete) return { terms, visible };
    return {
      terms, visible,
      rounds: game.rounds.map((round) => round.pairs.filter((pair) => pair.counted && ![pair.founder, pair.worker].includes(ROBOT)).map((pair) => {
        const offer = offerOf(round, pair);
        return {
          founder: nameOf(pair.founder), worker: nameOf(pair.worker), ...offer, reply: replyOf(round, pair), success: pair.success ?? null,
          best: offer.safe ? null : bestReply(offer), founderEarned: round.paid[pair.founder], workerEarned: round.paid[pair.worker],
          simulated: isBot(pair.founder) || isBot(pair.worker),
        };
      })),
    };
  },
});
