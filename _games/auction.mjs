// Continuous double auction. Each buyer can buy three units per period and has a private value for each, highest
// first. Each seller can sell three and has a private cost for each, lowest first. Units trade in that order.
// Values and costs stay the same from period to period, so the class can watch prices settle. A trade happens at
// the price of the order that was waiting.
import { bestOrder, mean, RequestError, shuffle } from './util.mjs';

const units = 3;
const lengths = [60, 120, 180, 240, 300];
const maxPrice = 200;
const botOrderChance = 0.06; // per half-second tick
const botPriceSpread = 35;

const current = (game) => game.periods.at(-1);
const tradesOf = (period, id) => period.trades.filter((trade) => trade.buyer === id || trade.seller === id);
const isDone = (period, id) => tradesOf(period, id).length >= units;
const nextLimit = (game, id) => game.roles[id].limits[tradesOf(current(game), id).length];

export function create({ seconds }) {
  if (!lengths.includes(seconds)) throw new RequestError(400, 'Choose how long each period lasts.');
  return { type: 'auction', phase: 'intro', units, seconds, center: null, revealed: false, roles: {}, periods: [] };
}

// A trader's place, from 0 to 1, sets where their units fall on the demand or supply line. Everyone gets one unit
// from each third of the line. The lines cross 87% of the way along, as in MobLab's default market: most units should
// trade, buyers and sellers gain about the same, and only the last few units aren't worth trading.
const limitsFor = (center, side, place) => Array.from({ length: units }, (_, unit) => {
  const share = (unit + place) / units;
  return Math.round(side === 'buyer' ? center + 45 - 52 * share : center - 40 + 46 * share);
});

const startingRoles = (center, buyers, sellers) => [
  ...Array.from({ length: buyers }, (_, i) => ({ side: 'buyer', limits: limitsFor(center, 'buyer', (i + 0.5) / buyers) })),
  ...Array.from({ length: sellers }, (_, i) => ({ side: 'seller', limits: limitsFor(center, 'seller', (i + 0.5) / sellers) })),
];

// Moves the market along the price scale to somewhere the class can't guess: the predicted prices avoid multiples
// of 5, or at least of 10 when a small class makes the predicted range wide.
function chooseCenter(buyers, sellers, random) {
  const centers = shuffle(Array.from({ length: 35 }, (_, i) => 50 + i), random);
  const avoids = (multiple) => (center) => {
    const { low, high } = predict(startingRoles(center, buyers, sellers));
    return Math.floor(high / multiple) === Math.floor((low - 1) / multiple);
  };
  return centers.find(avoids(5)) ?? centers.find(avoids(10)) ?? centers[0];
}

function assign(game, ids, random) {
  const fresh = shuffle(ids.filter((id) => !game.roles[id]), random);
  if (!Object.keys(game.roles).length) {
    const buyers = random() < 0.5 ? Math.floor(fresh.length / 2) : Math.ceil(fresh.length / 2);
    const sellers = fresh.length - buyers;
    game.center = chooseCenter(buyers, sellers, random);
    startingRoles(game.center, buyers, sellers).forEach((role, i) => { game.roles[fresh[i]] = role; });
    return;
  }
  for (const id of fresh) {
    const sides = Object.values(game.roles).map((role) => role.side);
    const buyers = sides.filter((side) => side === 'buyer').length;
    const side = buyers * 2 <= sides.length ? 'buyer' : 'seller';
    game.roles[id] = { side, limits: limitsFor(game.center, side, random()) };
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
  if (!tradesOf(period, id).length) period.active = period.active.filter((other) => other !== id);
}

const best = (period, side) => bestOrder(period[side], side === 'buyer' ? -1 : 1);

function order(game, id, price, { takeOnly = false, lossAccepted = false, now }) {
  const period = current(game);
  const { side } = game.roles[id];
  const limit = nextLimit(game, id);
  const buying = side === 'buyer';
  if (!Number.isInteger(price) || price < 1 || price > maxPrice) {
    throw new RequestError(400, `Enter a whole-dollar price from $1 to $${maxPrice}.`);
  }
  // Traders may take a loss, but the phone asks them to confirm it first.
  if (!lossAccepted && (buying ? price > limit : price < limit)) {
    throw new RequestError(400, `This unit ${buying ? 'is worth' : 'costs you'} $${limit}, so you'd lose money at $${price}.`);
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
  const [buyer, seller] = buying ? [id, match.id] : [match.id, id];
  period.trades.push({
    buyer, seller, price: match.price, at: now - period.startedAt, value: nextLimit(game, buyer), cost: nextLimit(game, seller),
  });
}

export function act(game, id, body, { now }) {
  const period = current(game);
  if (game.phase !== 'playing' || body.round !== game.periods.length || now >= period.endsAt) {
    throw new RequestError(409, 'This trading period is over.');
  }
  if (!period.active.includes(id)) throw new RequestError(409, 'You can trade from the next period.');
  if (isDone(period, id)) throw new RequestError(409, 'You have traded all your units in this period.');
  // An order can trade while its owner is typing the next one, which would then apply to the wrong unit.
  if (body.unit !== tradesOf(period, id).length + 1) throw new RequestError(409, 'You just traded. Check your next unit first.');
  if (body.type === 'cancel') delete period[game.roles[id].side][id];
  else if (body.type === 'order' || body.type === 'take') {
    order(game, id, body.price, { takeOnly: body.type === 'take', lossAccepted: body.loss === true, now });
  } else throw new RequestError(400, 'Choose a price.');
}

export function tick(game, { random, now, isBot }) {
  const period = current(game);
  if (now >= period.endsAt) {
    end(game, { now });
    return true;
  }
  let changed = false;
  for (const id of period.active) {
    if (!isBot(id) || isDone(period, id) || random() >= botOrderChance) continue;
    // Simulated traders pick random prices that never lose them money (Gode and Sunder, 1993).
    const { side } = game.roles[id];
    const limit = nextLimit(game, id);
    const margin = Math.floor(random() * botPriceSpread);
    order(game, id, side === 'buyer' ? Math.max(1, limit - margin) : Math.min(maxPrice, limit + margin), { now });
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

function schedules(roles) {
  const limits = (side) => roles.filter((role) => role.side === side).flatMap((role) => role.limits);
  return { values: limits('buyer').sort((a, b) => b - a), costs: limits('seller').sort((a, b) => a - b) };
}
function predict(roles) {
  const { values, costs } = schedules(roles);
  return equilibrium(values, costs);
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

const profit = (trade, id) => (trade.buyer === id ? trade.value - trade.price : trade.price - trade.cost);
const earnings = (period, id) => tradesOf(period, id).reduce((sum, trade) => sum + profit(trade, id), 0);

export function playerView(game, id, { now }) {
  const { phase } = game;
  const period = current(game);
  const view = { type: 'auction', phase, round: game.periods.length, total: game.periods.reduce((sum, p) => sum + earnings(p, id), 0) };
  if (phase === 'intro' || !period?.active.includes(id)) return { ...view, state: 'waiting' };
  const { side, limits } = game.roles[id];
  const trades = tradesOf(period, id);
  Object.assign(view, {
    side, state: phase === 'results' ? 'closed' : isDone(period, id) ? 'done' : 'trading',
    units: limits.map((limit, i) => ({ limit, price: trades[i]?.price ?? null })), traded: trades.length, profit: earnings(period, id),
  });
  if (phase === 'playing') {
    Object.assign(view, {
      remaining: Math.max(0, period.endsAt - now),
      bid: best(period, 'buyer')?.price ?? null, ask: best(period, 'seller')?.price ?? null,
      mine: period[side][id]?.price ?? null, prices: period.trades.map((t) => t.price),
      own: period.trades.flatMap((t, i) => (t.buyer === id || t.seller === id ? [i] : [])),
    });
  }
  return view;
}

export function hostView(game, { now, nameOf, isBot, complete }) {
  const { phase, seconds, revealed } = game;
  const period = current(game);
  const view = { type: 'auction', phase, seconds, revealed, round: game.periods.length };
  // The screen follows the open market. Results wait until every period has been played.
  const shown = complete ? game.periods : phase === 'playing' ? [period] : [];
  view.periods = shown.map((p) => {
    const summary = {
      number: game.periods.indexOf(p) + 1, simulated: p.active.some(isBot), average: mean(p.trades.map((t) => t.price)),
      trades: p.trades.map((t) => ({
        price: t.price, at: t.at,
        // Names and private values stay on the server until trading stops.
        ...(complete && {
          buyer: nameOf(t.buyer), seller: nameOf(t.seller), value: t.value, cost: t.cost,
        }),
      })),
    };
    if (revealed && complete) {
      const { values, costs } = schedules(p.active.map((id) => game.roles[id]));
      const prediction = equilibrium(values, costs);
      const earned = p.trades.reduce((sum, t) => sum + t.value - t.cost, 0);
      Object.assign(summary, { values, costs, prediction, efficiency: prediction.surplus ? earned / prediction.surplus : null });
    }
    return summary;
  });
  if (period) {
    const buyers = period.active.filter((id) => game.roles[id].side === 'buyer').length;
    Object.assign(view, { buyers, sellers: period.active.length - buyers });
  }
  if (phase === 'playing') {
    Object.assign(view, {
      remaining: Math.max(0, period.endsAt - now),
      bid: best(period, 'buyer')?.price ?? null, ask: best(period, 'seller')?.price ?? null,
    });
  }
  return view;
}
