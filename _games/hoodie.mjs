// The endowment effect. Half the class is given an Ivey hoodie and names the least they'd sell it for. The other
// half names the most they'd pay for one. One price clears the market. Players keep their side in later rounds.
import { decisionGame } from './decisions.mjs';
import { shuffle, spread, wholeNumber } from './util.mjs';

const highest = 200;

// Sells hoodies to whoever values them most, at a price between the last seller's and the last buyer's number.
export function clearMarket(asks, bids) {
  const sellers = Object.entries(asks).sort(([, a], [, b]) => a - b);
  const buyers = Object.entries(bids).sort(([, a], [, b]) => b - a);
  let trades = 0;
  while (trades < sellers.length && trades < buyers.length && buyers[trades][1] >= sellers[trades][1]) trades += 1;
  if (!trades) return { price: null, trades, traded: [] };
  const low = Math.max(sellers[trades - 1][1], buyers[trades]?.[1] ?? 0);
  const high = Math.min(buyers[trades - 1][1], sellers[trades]?.[1] ?? Infinity);
  return { price: (low + high) / 2, trades, traded: [...sellers.slice(0, trades), ...buyers.slice(0, trades)].map(([id]) => id) };
}

const numbers = (game, round, side) => Object.fromEntries(Object.entries(round.answers[0])
  .filter(([id]) => game.sides[id] === side).map(([id, [amount]]) => [id, amount]));

export default decisionGame({
  type: 'hoodie',
  settings: () => ({ sides: {} }),
  deal(game, round, ids, { random }) {
    for (const id of shuffle(ids.filter((other) => !game.sides[other]), random)) {
      const owners = Object.values(game.sides).filter((side) => side === 'owner').length;
      game.sides[id] = owners * 2 <= Object.keys(game.sides).length ? 'owner' : 'buyer';
    }
  },
  stages: [{
    name: 'value',
    check: (game, round, id, { amount }) => wholeNumber(amount, 0, highest, `Enter a whole-dollar amount from $0 to $${highest}.`),
    bot: (game, round, id, { random }) => Math.max(5, Math.round((game.sides[id] === 'owner' ? 62 : 38) + 14 * spread(random))),
  }],
  settle(game, round) {
    round.market = clearMarket(numbers(game, round, 'owner'), numbers(game, round, 'buyer'));
  },
  player(game, round, id) {
    if (!round) return { highest };
    const { price, traded } = round.market ?? {};
    return { highest, side: game.sides[id], amount: round.answers[0][id]?.[0] ?? null, ...(round.market && { price, traded: traded.includes(id) }) };
  },
  host(game, { complete, nameOf, isBot }) {
    if (!complete) return {};
    return {
      rounds: game.rounds.map((round) => ({
        price: round.market.price, trades: round.market.trades,
        answers: Object.entries(round.answers[0]).map(([id, [amount]]) => ({
          name: nameOf(id), side: game.sides[id], amount, traded: round.market.traded.includes(id), simulated: isBot(id),
        })),
      })),
    };
  },
});
