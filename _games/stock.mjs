// Stock X, an asset market that tends to produce bubbles. Everyone starts with the same shares and cash and trades
// one share at a time. When a period ends, each share pays its owner a dividend, the same for everyone and drawn
// by coin flip. Shares are worth nothing after the last dividend, so their expected value falls every period.
// All amounts are in cents.
import { bestOrder, mean, RequestError } from './util.mjs';

const lengths = [30, 50, 60, 90, 120];
const start = { shares: 6, cash: 5000 };
const dividends = [40, 100];
const maxPrice = 10_000;
const botOrderChance = 0.06; // per half-second tick

const current = (game) => game.periods.at(-1);
const dollars = (cents) => cents / 100;
const text = (cents) => `$${dollars(cents).toFixed(2)}`;
const valueAt = (game, round, dividend) => dividend * (game.horizon - round + 1);

export function create({ seconds, rounds }) {
  if (!lengths.includes(seconds)) throw new RequestError(400, 'Choose how long each period lasts.');
  return { type: 'stock', phase: 'intro', seconds, horizon: rounds, revealed: false, holdings: {}, periods: [] };
}

export function begin(game, present, { now }) {
  if (present.length < 2) throw new RequestError(409, 'A market needs at least two players.');
  if (game.periods.length >= game.horizon) throw new RequestError(409, 'Stock X has paid its last dividend.');
  for (const id of present) game.holdings[id] ??= { ...start };
  game.periods.push({
    bids: {}, asks: {}, trades: [], sequence: 0, dividend: null, startedAt: now, endsAt: now + game.seconds * 1000,
  });
  game.phase = 'playing';
}

export function enter(game, id) {
  if (game.phase === 'playing') game.holdings[id] ??= { ...start };
}
export function leave(game, id) {
  if (game.phase !== 'playing') return;
  delete current(game).bids[id];
  delete current(game).asks[id];
}

const bestBid = (period) => bestOrder(period.bids, -1);
const bestAsk = (period) => bestOrder(period.asks, 1);

function order(game, id, buying, price, takeOnly, now) {
  const period = current(game);
  const { cash, shares } = game.holdings[id];
  if (!Number.isInteger(price) || price < 1 || price > maxPrice) {
    throw new RequestError(400, `Enter a price from $0.01 to $${maxPrice / 100}.`);
  }
  if (buying && price > cash) throw new RequestError(400, `You have ${text(cash)} in cash.`);
  if (!buying && !shares) throw new RequestError(400, 'You have no shares to sell.');
  const [own, others] = buying ? [period.bids, period.asks] : [period.asks, period.bids];
  const crosses = (other) => (buying ? price >= other : price <= other);
  if (others[id] && crosses(others[id].price)) {
    throw new RequestError(400, `That would trade with your own ${buying ? 'ask' : 'bid'}. Withdraw it first.`);
  }
  const match = buying ? bestAsk(period) : bestBid(period);
  const trades = match && crosses(match.price);
  if (!trades && takeOnly) throw new RequestError(409, 'Someone got there first. Look at the new price.');
  delete own[id];
  period.sequence += 1;
  if (!trades) {
    own[id] = { price, sequence: period.sequence };
    return;
  }
  delete others[match.id];
  const [buyer, seller] = buying ? [id, match.id] : [match.id, id];
  game.holdings[buyer].cash -= match.price;
  game.holdings[buyer].shares += 1;
  game.holdings[seller].cash += match.price;
  game.holdings[seller].shares -= 1;
  period.trades.push({ buyer, seller, price: match.price, at: now - period.startedAt });
  // Withdraw a waiting order that its owner can no longer honour.
  if (period.bids[buyer]?.price > game.holdings[buyer].cash) delete period.bids[buyer];
  if (!game.holdings[seller].shares) delete period.asks[seller];
}

export function act(game, id, body, { now }) {
  const period = current(game);
  if (game.phase !== 'playing' || body.round !== game.periods.length || now >= period.endsAt) {
    throw new RequestError(409, 'This trading period is over.');
  }
  if (!game.holdings[id]) throw new RequestError(409, 'You can trade from the next period.');
  switch (body.type) {
    case 'bid': return order(game, id, true, body.price, false, now);
    case 'buy': return order(game, id, true, body.price, true, now);
    case 'ask': return order(game, id, false, body.price, false, now);
    case 'sell': return order(game, id, false, body.price, true, now);
    case 'cancel-bid': delete period.bids[id]; return undefined;
    case 'cancel-ask': delete period.asks[id]; return undefined;
    default: throw new RequestError(400, 'Choose a price.');
  }
}

// Simulated traders bid or ask at random between one and four times the expected value, as MobLab's do, so a
// practice run shows a bubble.
export function tick(game, context) {
  const { random, now, isBot } = context;
  const period = current(game);
  if (now >= period.endsAt) {
    end(game, context);
    return true;
  }
  let changed = false;
  for (const [id, { cash, shares }] of Object.entries(game.holdings)) {
    if (!isBot(id) || random() >= botOrderChance) continue;
    const buying = random() < 0.5;
    let price = Math.round((valueAt(game, game.periods.length, mean(dividends)) * (1 + 3 * random())) / 5) * 5;
    if (buying) price = Math.min(price, cash);
    if (price < 1 || (!buying && !shares)) continue;
    delete (buying ? period.asks : period.bids)[id];
    order(game, id, buying, price, false, now);
    changed = true;
  }
  return changed;
}

export function end(game, { now, random }) {
  const period = current(game);
  period.endsAt = Math.min(period.endsAt, now);
  period.bids = {};
  period.asks = {};
  period.dividend = dividends[Math.floor(random() * dividends.length)];
  for (const holding of Object.values(game.holdings)) {
    holding.received = holding.shares * period.dividend;
    holding.cash += holding.received;
  }
  game.phase = 'results';
}

const terms = (game) => ({
  horizon: game.horizon, shares: start.shares, cash: dollars(start.cash), dividends: dividends.map(dollars),
});

export function playerView(game, id, { now, complete }) {
  const { phase } = game;
  const period = current(game);
  const holding = game.holdings[id];
  const view = { type: 'stock', phase, round: game.periods.length, total: holding ? dollars(holding.cash) : 0, terms: terms(game) };
  if (phase === 'intro' || !holding) return { ...view, state: 'waiting' };
  view.shares = holding.shares;
  if (phase === 'results') {
    const cash = Object.values(game.holdings).map((other) => other.cash);
    return {
      ...view, state: 'closed', dividend: dollars(period.dividend), received: dollars(holding.received ?? 0),
      ...(complete && { rank: cash.filter((other) => other > holding.cash).length + 1, traders: cash.length }),
    };
  }
  const price = (found) => (found ? dollars(found.price) : null);
  return {
    ...view, state: 'trading', remaining: Math.max(0, period.endsAt - now),
    bid: price(bestBid(period)), ask: price(bestAsk(period)), myBid: price(period.bids[id]), myAsk: price(period.asks[id]),
    prices: period.trades.map((t) => dollars(t.price)),
    own: period.trades.flatMap((t, i) => (t.buyer === id || t.seller === id ? [i] : [])),
  };
}

export function hostView(game, { now, nameOf, isBot, complete }) {
  const { phase, seconds, revealed } = game;
  const period = current(game);
  const view = { type: 'stock', phase, seconds, revealed, round: game.periods.length, terms: terms(game) };
  if (phase === 'results') view.dividend = dollars(period.dividend); // public, unlike the other results
  const shown = complete ? game.periods : phase === 'playing' ? [period] : [];
  view.periods = shown.map((p) => {
    const number = game.periods.indexOf(p) + 1;
    return {
      number, average: p.trades.length ? dollars(mean(p.trades.map((t) => t.price))) : null,
      trades: p.trades.map((t) => ({
        price: dollars(t.price), at: t.at, ...(complete && { buyer: nameOf(t.buyer), seller: nameOf(t.seller) }),
      })),
      ...(complete && { dividend: dollars(p.dividend) }),
      ...(complete && revealed && {
        value: dollars(valueAt(game, number, mean(dividends))),
        least: dollars(valueAt(game, number, Math.min(...dividends))), most: dollars(valueAt(game, number, Math.max(...dividends))),
      }),
    };
  });
  if (complete) {
    view.simulated = Object.keys(game.holdings).some(isBot);
    view.traders = Object.entries(game.holdings).map(([id, { cash, shares }]) => ({ name: nameOf(id), cash: dollars(cash), shares }))
      .sort((a, b) => b.cash - a.cash);
  }
  if (phase === 'playing') {
    const price = (found) => (found ? dollars(found.price) : null);
    Object.assign(view, { remaining: Math.max(0, period.endsAt - now), bid: price(bestBid(period)), ask: price(bestAsk(period)) });
  }
  return view;
}
