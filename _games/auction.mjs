// Continuous double auction. Each buyer can buy one unit per period and has a private value for it. Each
// seller can sell one unit and has a private cost. Values and costs stay the same from period to period, so
// the class can watch prices settle. A trade happens at the price of the order that was waiting.
import { mean, RequestError, shuffle } from './util.mjs';

const lengths = [60, 90, 120, 180];
const maxPrice = 200;
const botOrderChance = 0.06; // per half-second tick
const botPriceSpread = 35;

const current = (game) => game.periods.at(-1);
const tradeOf = (period, id) => period?.trades.find((trade) => trade.buyer === id || trade.seller === id);

export function create({ seconds }, { random }) {
  if (!lengths.includes(seconds)) throw new RequestError(400, 'Choose how long each period lasts.');
  // The center moves every market along the price scale, so last week's class can't give away the answer.
  return {
    type: 'auction', phase: 'intro', seconds, center: 45 + Math.floor(random() * 31), revealed: false, roles: {}, periods: [],
  };
}

const limitFor = (game, side, share) => Math.round(side === 'buyer' ? game.center + 40 - 60 * share : game.center - 35 + 50 * share);

function assign(game, ids, random) {
  const fresh = shuffle(ids.filter((id) => !game.roles[id]), random);
  if (!Object.keys(game.roles).length) {
    // The first period spreads values and costs evenly along the demand and supply lines.
    const buyers = random() < 0.5 ? Math.floor(fresh.length / 2) : Math.ceil(fresh.length / 2);
    fresh.forEach((id, i) => {
      const side = i < buyers ? 'buyer' : 'seller';
      const share = side === 'buyer' ? (i + 0.5) / buyers : (i - buyers + 0.5) / (fresh.length - buyers);
      game.roles[id] = { side, limit: limitFor(game, side, share) };
    });
    return;
  }
  for (const id of fresh) {
    const sides = Object.values(game.roles).map((role) => role.side);
    const buyers = sides.filter((side) => side === 'buyer').length;
    const side = buyers * 2 <= sides.length ? 'buyer' : 'seller';
    game.roles[id] = { side, limit: limitFor(game, side, random()) };
  }
}

export function begin(game, present, { random, now }) {
  if (present.length < 2) throw new RequestError(409, 'A market needs at least two players.');
  assign(game, present, random);
  game.periods.push({
    active: [...present], buyer: {}, seller: {}, trades: [], sequence: 0, startedAt: now, endsAt: now + game.seconds * 1000,
  });
  game.phase = 'playing';
}

export function enter(game, id, { random }) {
  if (game.phase !== 'playing' || current(game).active.includes(id)) return;
  assign(game, [id], random);
  current(game).active.push(id);
}

export function leave(game, id) {
  const period = current(game);
  if (game.phase !== 'playing' || !period) return;
  delete period.buyer[id];
  delete period.seller[id];
  if (!tradeOf(period, id)) period.active = period.active.filter((other) => other !== id);
}

// Best price first, and the earliest order first among equal prices.
function best(period, side) {
  const direction = side === 'buyer' ? -1 : 1;
  const [top] = Object.entries(period[side]).sort(([, a], [, b]) => direction * (a.price - b.price) || a.sequence - b.sequence);
  return top ? { id: top[0], ...top[1] } : null;
}

function order(game, id, price, takeOnly, now) {
  const period = current(game);
  const { side, limit } = game.roles[id];
  const buying = side === 'buyer';
  if (!Number.isInteger(price) || price < 1 || price > maxPrice) {
    throw new RequestError(400, `Enter a whole-dollar price from $1 to $${maxPrice}.`);
  }
  if (buying ? price > limit : price < limit) {
    throw new RequestError(400, buying ? `You'd lose money paying more than $${limit}.` : `You'd lose money selling for less than $${limit}.`);
  }
  const match = best(period, buying ? 'seller' : 'buyer');
  const crosses = match && (buying ? price >= match.price : price <= match.price);
  if (!crosses && takeOnly) throw new RequestError(409, 'Someone got there first. Look at the new price.');
  delete period[side][id];
  period.sequence += 1;
  if (!crosses) {
    period[side][id] = { price, sequence: period.sequence };
    return;
  }
  delete period[buying ? 'seller' : 'buyer'][match.id];
  period.trades.push({
    buyer: buying ? id : match.id, seller: buying ? match.id : id, price: match.price, at: now - period.startedAt,
  });
}

export function act(game, id, body, { now }) {
  const period = current(game);
  if (game.phase !== 'playing' || body.round !== game.periods.length || now >= period.endsAt) {
    throw new RequestError(409, 'This trading period is over.');
  }
  if (!period.active.includes(id)) throw new RequestError(409, 'You can trade from the next period.');
  if (tradeOf(period, id)) throw new RequestError(409, 'You have already traded in this period.');
  if (body.type === 'cancel') delete period[game.roles[id].side][id];
  else if (body.type === 'order' || body.type === 'take') order(game, id, body.price, body.type === 'take', now);
  else throw new RequestError(400, 'Choose a price.');
}

export function tick(game, { random, now, isBot }) {
  const period = current(game);
  if (now >= period.endsAt) {
    end(game, { now });
    return true;
  }
  let changed = false;
  for (const id of period.active) {
    if (!isBot(id) || tradeOf(period, id) || random() >= botOrderChance) continue;
    // Simulated traders pick random prices that never lose them money (Gode and Sunder, 1993).
    const { side, limit } = game.roles[id];
    const margin = Math.floor(random() * botPriceSpread);
    order(game, id, side === 'buyer' ? Math.max(1, limit - margin) : Math.min(maxPrice, limit + margin), false, now);
    changed = true;
  }
  return changed;
}

export function end(game, { now }) {
  const period = current(game);
  period.endsAt = Math.min(period.endsAt, now);
  period.buyer = {};
  period.seller = {};
  game.phase = 'results';
}

function schedules(game, period) {
  const limits = (side) => period.active.filter((id) => game.roles[id].side === side).map((id) => game.roles[id].limit);
  return { values: limits('buyer').sort((a, b) => b - a), costs: limits('seller').sort((a, b) => a - b) };
}

// The competitive prediction: how many units trade, the range of prices that clears the market, and the most
// the class could earn together.
export function equilibrium(values, costs) {
  let quantity = 0;
  let surplus = 0;
  while (quantity < values.length && quantity < costs.length && values[quantity] >= costs[quantity]) {
    surplus += values[quantity] - costs[quantity];
    quantity += 1;
  }
  if (!quantity) return { quantity, surplus, low: null, high: null };
  return {
    quantity, surplus,
    low: Math.max(costs[quantity - 1], values[quantity] ?? -Infinity),
    high: Math.min(values[quantity - 1], costs[quantity] ?? Infinity),
  };
}

const profit = (game, trade, id) => (trade.buyer === id ? game.roles[id].limit - trade.price : trade.price - game.roles[id].limit);

export function playerView(game, id, { now }) {
  const { phase } = game;
  const period = current(game);
  const view = { type: 'auction', phase, round: game.periods.length, total: 0 };
  for (const { trades } of game.periods) {
    const trade = trades.find((t) => t.buyer === id || t.seller === id);
    if (trade) view.total += profit(game, trade, id);
  }
  if (phase === 'intro' || !period?.active.includes(id)) return { ...view, state: 'waiting' };
  const { side, limit } = game.roles[id];
  const trade = tradeOf(period, id);
  Object.assign(view, { side, limit, state: trade ? 'traded' : phase === 'playing' ? 'trading' : 'no-trade' });
  if (trade) Object.assign(view, { price: trade.price, profit: profit(game, trade, id) });
  if (phase === 'playing') {
    Object.assign(view, {
      remaining: Math.max(0, period.endsAt - now),
      bid: best(period, 'buyer')?.price ?? null, ask: best(period, 'seller')?.price ?? null,
      mine: period[side][id]?.price ?? null, recent: period.trades.slice(-5).map((t) => t.price).reverse(),
    });
  }
  return view;
}

export function hostView(game, { now, nameOf, isBot }) {
  const { phase, seconds, revealed } = game;
  const period = current(game);
  const view = { type: 'auction', phase, seconds, revealed, round: game.periods.length };
  view.periods = game.periods.map((p, i) => {
    const over = phase !== 'playing' || i < game.periods.length - 1;
    const summary = {
      over, simulated: p.active.some(isBot), average: mean(p.trades.map((t) => t.price)),
      trades: p.trades.map((t) => ({
        price: t.price, at: t.at,
        // Names and private values stay on the server until trading stops.
        ...(phase === 'results' && {
          buyer: nameOf(t.buyer), seller: nameOf(t.seller), value: game.roles[t.buyer].limit, cost: game.roles[t.seller].limit,
        }),
      })),
    };
    if (revealed && over) {
      const { values, costs } = schedules(game, p);
      const prediction = equilibrium(values, costs);
      const earned = p.trades.reduce((sum, t) => sum + game.roles[t.buyer].limit - game.roles[t.seller].limit, 0);
      Object.assign(summary, { values, costs, prediction, efficiency: prediction.surplus ? earned / prediction.surplus : null });
    }
    return summary;
  });
  if (period) {
    const { values, costs } = schedules(game, period);
    Object.assign(view, { buyers: values.length, sellers: costs.length });
  }
  if (phase === 'playing') {
    Object.assign(view, {
      remaining: Math.max(0, period.endsAt - now),
      bid: best(period, 'buyer')?.price ?? null, ask: best(period, 'seller')?.price ?? null,
    });
  }
  return view;
}
