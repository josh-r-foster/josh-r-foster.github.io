// Menu pricing. Everyone prices a basic and a premium plan for a case-prep app without being able to tell customers
// apart. Then everyone shops from a few classmates' menus, half the time as a casual user and half as a power user.
import { decisionGame } from './decisions.mjs';
import { between, RequestError, shuffle, sum, wholeNumber } from './util.mjs';

const maxPrice = 60;
export const terms = {
  maxPrice, costs: { basic: 2, premium: 6 },
  worth: { casual: { basic: 12, premium: 16 }, power: { basic: 20, premium: 40 } },
};
const plans = ['basic', 'premium'];
const menuOf = (round, id) => round.answers[0][id]?.[0] ?? null;

// What a customer who only cares about money picks. A tie goes to premium, and to buying over not buying.
export function bestPlan(menu, kind) {
  const gain = (plan) => terms.worth[kind][plan] - menu[plan];
  const plan = gain('premium') >= gain('basic') ? 'premium' : 'basic';
  return gain(plan) >= 0 ? plan : null;
}
// Profit from one casual and one power user who both pick that way.
export const profitFrom = (menu) => sum(['casual', 'power'].map((kind) => {
  const plan = bestPlan(menu, kind);
  return plan ? menu[plan] - terms.costs[plan] : 0;
}));

export default decisionGame({
  type: 'menu',
  minimum: 3,
  late: false,
  stages: [{
    name: 'price',
    check: (game, round, id, body) => Object.fromEntries(plans.map((plan) => [plan, wholeNumber(body[plan], 0, maxPrice, `Set whole-dollar prices from $0 to $${maxPrice}.`)])),
    bot: (game, round, id, { random }) => ({ basic: between(random, 8, 16), premium: between(random, 22, 42) }),
  }, {
    name: 'shop',
    // Players shop in a ring, from the next few menus round. The first and third visits are as a casual user and the
    // second and fourth as a power user, so every menu gets the same number of each.
    open(game, round, { random }) {
      const sellers = shuffle(Object.keys(round.answers[0]), random);
      const visits = sellers.length > 4 ? 4 : sellers.length > 2 ? 2 : 0;
      round.visits = Object.fromEntries(sellers.map((id, i) => [id, Array.from({ length: visits }, (_, v) => ({
        seller: sellers[(i + v + 1) % sellers.length], kind: v % 2 ? 'power' : 'casual',
      }))]));
    },
    turns: (game, round, id) => round.visits[id]?.length ?? 0,
    check(game, round, id, { plan }) {
      if (plan !== null && !plans.includes(plan)) throw new RequestError(400, 'Choose a plan.');
      return plan;
    },
    bot(game, round, id) {
      const { seller, kind } = round.visits[id][round.answers[1][id]?.length ?? 0];
      return bestPlan(menuOf(round, seller), kind);
    },
  }],
  settle(game, round) {
    for (const id of Object.keys(round.answers[0])) round.paid[id] = 0;
    round.sales = Object.entries(round.answers[1]).flatMap(([id, picks]) => picks.map((plan, i) => ({ ...round.visits[id][i], plan })));
    for (const [id, picks] of Object.entries(round.answers[1])) {
      picks.forEach((plan, i) => {
        if (!plan) return;
        const { seller, kind } = round.visits[id][i];
        const price = menuOf(round, seller)[plan];
        round.paid[seller] += price - terms.costs[plan];
        round.paid[id] += terms.worth[kind][plan] - price;
      });
    }
  },
  player(game, round, id) {
    if (!round) return { terms };
    const view = { terms, menu: menuOf(round, id) };
    if (game.phase === 'results') {
      const sales = round.sales.filter(({ seller }) => seller === id);
      return { ...view, sales, profit: sum(sales.filter(({ plan }) => plan).map(({ plan }) => view.menu[plan] - terms.costs[plan])) };
    }
    const visit = round.stage ? round.visits[id]?.[round.answers[1][id]?.length ?? 0] : null;
    return { ...view, ...(visit && { visits: round.visits[id].length, kind: visit.kind, offer: menuOf(round, visit.seller) }) };
  },
  host(game, { complete, nameOf, isBot }) {
    if (!complete) return { terms };
    return {
      terms, best: profitFrom({ basic: terms.worth.casual.basic, premium: terms.worth.power.premium - (terms.worth.power.basic - terms.worth.casual.basic) }),
      rounds: game.rounds.map((round) => Object.keys(round.answers[0]).map((id) => {
        const menu = menuOf(round, id);
        const sales = round.sales.filter(({ seller }) => seller === id);
        const picks = Object.fromEntries(['casual', 'power'].map((kind) => [kind, sales.filter((sale) => sale.kind === kind).map(({ plan }) => plan)]));
        const visits = Math.min(picks.casual.length, picks.power.length);
        return {
          name: nameOf(id), ...menu, simulated: isBot(id), picks,
          // Per pair of customers, so menus with different numbers of visits compare.
          profit: visits ? sum(sales.filter(({ plan }) => plan).map(({ plan }) => menu[plan] - terms.costs[plan])) / visits : null,
        };
      })),
    };
  },
});
