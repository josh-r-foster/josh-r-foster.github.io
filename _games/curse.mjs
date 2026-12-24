// A sealed-bid auction for a start-up that is worth the same to everyone, though nobody knows how much. Each bidder
// has a private estimate. The highest bid wins and pays what it bid. Amounts are in millions of dollars.
import { decisionGame } from './decisions.mjs';
import { between, RequestError, shuffle, wholeNumber } from './util.mjs';

const lowest = 10;
const highest = 100;
const noise = 15;
const maxBid = 150;
const sizes = [3, 5, 8, 150]; // 150 puts the whole class in one auction

// The bid that is best when everyone else bids the same way (Kagel and Levin, 1986), away from the ends of the
// range of values. Bidders who ignore the curse bid close to their estimate instead.
export const cautiousBid = (estimate, bidders) => estimate - noise
  + ((2 * noise) / (bidders + 1)) * Math.exp((-bidders / (2 * noise)) * Math.max(0, estimate - lowest - noise));

const groupOf = (round, id) => round.groups.find(({ estimates }) => id in estimates);

export default decisionGame({
  type: 'curse',
  late: false, // an auction is dealt as the round starts, so latecomers bid in the next one
  settings({ size }) {
    if (!sizes.includes(size)) throw new RequestError(400, 'Choose how many bidders are in each auction.');
    return { size };
  },
  deal(game, round, ids, { random }) {
    const order = shuffle(ids, random);
    const groups = Math.max(1, Math.round(order.length / game.size));
    round.groups = Array.from({ length: Math.min(groups, Math.floor(order.length / 2)) }, () => ({ value: between(random, lowest, highest), estimates: {} }));
    order.forEach((id, i) => {
      const group = round.groups[i % round.groups.length];
      group.estimates[id] = Math.min(highest, Math.max(lowest, group.value + between(random, -noise, noise)));
    });
  },
  stages: [{
    name: 'bid',
    check: (game, round, id, { amount }) => wholeNumber(amount, 0, maxBid, `Bid a whole number of millions from $0M to $${maxBid}M.`),
    bot: (game, round, id, { random }) => Math.round(groupOf(round, id).estimates[id] * (0.8 + 0.2 * random())),
  }],
  settle(game, round, { random }) {
    for (const group of round.groups) {
      const bids = Object.keys(group.estimates).filter((id) => round.answers[0][id]).map((id) => ({ id, bid: round.answers[0][id][0] }));
      const [top] = shuffle(bids, random).sort((a, b) => b.bid - a.bid);
      group.winner = top?.id ?? null;
      group.price = top?.bid ?? null;
      for (const { id } of bids) round.paid[id] = id === group.winner ? group.value - group.price : 0;
    }
  },
  player(game, round, id) {
    const terms = { lowest, highest, noise, maxBid };
    if (!round) return { terms };
    const { estimates, value, winner, price } = groupOf(round, id);
    return {
      terms, bidders: Object.keys(estimates).length, estimate: estimates[id], bid: round.answers[0][id]?.[0] ?? null,
      ...(game.phase === 'results' && { value, price, won: winner === id }),
    };
  },
  host(game, { complete, nameOf, isBot }) {
    const terms = { lowest, highest, noise, maxBid, size: game.size };
    if (!complete) return { terms };
    return {
      terms,
      rounds: game.rounds.map((round) => round.groups.map(({ value, estimates, winner, price }) => ({
        value, price, profit: winner && value - price, bidders: Object.keys(estimates).length,
        topEstimateWon: winner !== null && estimates[winner] === Math.max(...Object.keys(estimates).filter((id) => round.answers[0][id]).map((id) => estimates[id])),
        bids: Object.entries(estimates).filter(([id]) => round.answers[0][id]).map(([id, estimate]) => ({
          name: nameOf(id), estimate, bid: round.answers[0][id][0], won: id === winner, simulated: isBot(id),
          cautious: cautiousBid(estimate, Object.keys(estimates).length),
        })),
      }))),
    };
  },
});
