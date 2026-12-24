// Surge pricing. Lunch trucks each post a price, then customers pick a truck or walk away. Every second round is a
// rush, when lunch is worth more to customers and the trucks still can't make any more of it. Markets hold about
// twelve players, and everyone keeps their market and side.
import { decisionGame } from './decisions.mjs';
import { assignGroups, between, byGroup, mean, RequestError, sum, wholeNumber } from './util.mjs';

const cost = 4;
const maxPrice = 40;
const marketSize = 12;
const values = { usual: [5, 12], rush: [9, 24] }; // what lunch is worth to a customer, drawn at random each round
const capacityShare = 0.7; // of a market's customers, how many its trucks can serve between them

const isRush = (game, round) => game.rounds.indexOf(round) % 2 === 1;
const marketOf = (round, id) => round.markets.find(({ trucks, customers }) => trucks.includes(id) || customers.includes(id));
const priceOf = (round, id) => round.answers[0][id]?.[0] ?? null;
const boughtFrom = (round, id) => Object.values(round.answers[1]).filter(([choice]) => choice.truck === id).length;
const openTrucks = (round, market) => market.trucks.filter((id) => priceOf(round, id) !== null && boughtFrom(round, id) < market.capacity);

// The prices at which exactly as many customers want lunch as the trucks can serve.
export function clearingPrice(worth, seats) {
  const sorted = [...worth].sort((a, b) => b - a);
  if (!sorted.length || !seats) return null;
  if (seats >= sorted.length) return Math.max(cost, sorted.at(-1));
  return Math.max(cost, (sorted[seats - 1] + sorted[seats]) / 2);
}

function choose(round, id, truck) {
  const market = marketOf(round, id);
  const prices = openTrucks(round, market).map((other) => priceOf(round, other));
  // What a customer who walks away gave up, which is how the results spot prices that felt unfair.
  const gain = prices.length ? round.values[id] - Math.min(...prices) : 0;
  return { truck, price: truck && priceOf(round, truck), gain };
}

export default decisionGame({
  type: 'surge',
  minimum: 3,
  late: false,
  settings: () => ({ marketOf: {}, sides: {} }),
  deal(game, round, ids, { random }) {
    assignGroups(game.marketOf, ids, marketSize, random);
    round.values = {};
    round.markets = byGroup(game.marketOf, ids).map((members) => {
      // About a quarter of each market runs a truck, and a market never opens without one.
      const wanted = Math.max(1, Math.round(members.length / 4));
      const fresh = members.filter((id) => !game.sides[id]);
      let trucks = members.filter((id) => game.sides[id] === 'truck').length;
      for (const id of fresh) {
        game.sides[id] = trucks < wanted ? 'truck' : 'customer';
        if (game.sides[id] === 'truck') trucks += 1;
      }
      if (!trucks) game.sides[members[0]] = 'truck';
      const side = (name) => members.filter((id) => game.sides[id] === name);
      const customers = side('customer');
      const [low, high] = values[isRush(game, round) ? 'rush' : 'usual'];
      for (const id of customers) round.values[id] = between(random, low, high);
      return { trucks: side('truck'), customers, capacity: Math.max(1, Math.floor((customers.length * capacityShare) / side('truck').length)) };
    });
  },
  stages: [{
    name: 'price',
    turns: (game, round, id) => (game.sides[id] === 'truck' ? 1 : 0),
    check: (game, round, id, { amount }) => wholeNumber(amount, 0, maxPrice, `Set a whole-dollar price from $0 to $${maxPrice}.`),
    bot: (game, round, id, { random }) => between(random, ...(isRush(game, round) ? [10, 18] : [6, 9])),
  }, {
    name: 'buy',
    turns: (game, round, id) => (game.sides[id] === 'customer' && marketOf(round, id).trucks.some((truck) => priceOf(round, truck) !== null) ? 1 : 0),
    check(game, round, id, { truck }) {
      if (truck === null) return choose(round, id, null);
      const market = marketOf(round, id);
      const chosen = market.trucks[truck];
      if (!chosen || priceOf(round, chosen) === null) throw new RequestError(400, 'Choose a truck.');
      if (boughtFrom(round, chosen) >= market.capacity) throw new RequestError(409, 'That truck just sold out.');
      return choose(round, id, chosen);
    },
    bot(game, round, id, { random }) {
      const [cheapest] = openTrucks(round, marketOf(round, id)).sort((a, b) => priceOf(round, a) - priceOf(round, b));
      const gain = cheapest ? round.values[id] - priceOf(round, cheapest) : -1;
      const offended = isRush(game, round) && random() < 0.2; // some customers walk away from a surge on principle
      return choose(round, id, gain >= 0 && !offended ? cheapest : null);
    },
  }],
  settle(game, round) {
    for (const { trucks, customers } of round.markets) {
      for (const id of trucks) if (priceOf(round, id) !== null) round.paid[id] = (priceOf(round, id) - cost) * boughtFrom(round, id);
      for (const id of customers) {
        const [choice] = round.answers[1][id] ?? [];
        if (choice) round.paid[id] = choice.truck ? round.values[id] - choice.price : 0;
      }
    }
  },
  player(game, round, id) {
    const terms = { cost, maxPrice };
    if (!round) return { terms };
    const market = marketOf(round, id);
    const previous = game.rounds[game.rounds.indexOf(round) - 1];
    const view = { terms, side: game.sides[id], rush: isRush(game, round), customers: market.customers.length, trucks: market.trucks.length, capacity: market.capacity };
    if (view.side === 'truck') {
      return {
        ...view, price: priceOf(round, id), last: previous ? priceOf(previous, id) : null,
        ...((round.stage || game.phase === 'results') && { sold: boughtFrom(round, id) }),
      };
    }
    const [choice] = round.answers[1][id] ?? [];
    return {
      ...view, worth: round.values[id], choice: choice ? { price: choice.price } : null,
      ...(round.stage && {
        menu: market.trucks.map((truck) => ({
          price: priceOf(round, truck), last: previous ? priceOf(previous, truck) : null, left: market.capacity - boughtFrom(round, truck),
        })),
      }),
    };
  },
  host(game, { complete, nameOf, isBot }) {
    const round = game.rounds.at(-1);
    const view = { terms: { cost, maxPrice }, rush: Boolean(round) && isRush(game, round) };
    if (!complete) return view;
    return {
      ...view,
      rounds: game.rounds.map((played) => {
        const choices = Object.values(played.answers[1]).map(([choice]) => choice);
        const couldGain = choices.filter(({ gain }) => gain > 0);
        const predicted = played.markets.map(({ trucks, customers, capacity }) => clearingPrice(customers.map((id) => played.values[id]), capacity * trucks.length)).filter((price) => price !== null);
        return {
          rush: isRush(game, played), sold: choices.filter(({ truck }) => truck).length, customers: choices.length,
          predicted: mean(predicted), average: mean(played.markets.flatMap(({ trucks }) => trucks).map((id) => priceOf(played, id)).filter((price) => price !== null)),
          couldGain: couldGain.length, walked: couldGain.filter(({ truck }) => !truck).length,
          trucks: played.markets.flatMap(({ trucks, capacity }, market) => trucks.filter((id) => priceOf(played, id) !== null).map((id) => ({
            name: nameOf(id), market: market + 1, price: priceOf(played, id), sold: boughtFrom(played, id), capacity, profit: played.paid[id], simulated: isBot(id),
          }))),
          profit: sum(played.markets.flatMap(({ trucks }) => trucks).map((id) => played.paid[id] ?? 0)),
        };
      }),
    };
  },
});
