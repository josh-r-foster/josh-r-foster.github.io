export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function shuffle(items, random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export const mean = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);

// Orders are { [id]: { price, sequence } }. The best is the highest price (direction -1) or the lowest (1), and
// the earliest among equal prices.
export function bestOrder(orders, direction) {
  const [top] = Object.entries(orders).sort(([, a], [, b]) => direction * (a.price - b.price) || a.sequence - b.sequence);
  return top ? { id: top[0], ...top[1] } : null;
}

export const between = (random, low, high) => low + Math.floor(random() * (high - low + 1)); // whole number, ends included
export const spread = (random) => (random() + random() + random() - 1.5) * 2; // roughly a standard normal draw
export const sum = (values) => values.reduce((total, value) => total + value, 0);

export function wholeNumber(value, low, high, message) {
  if (!Number.isInteger(value) || value < low || value > high) throw new RequestError(400, message);
  return value;
}

// Splits players into groups of about a size and keeps them there for the whole game. Newcomers join the smallest.
export function assignGroups(groupOf, ids, size, random) {
  const fresh = shuffle(ids.filter((id) => !(id in groupOf)), random);
  if (!Object.keys(groupOf).length) {
    const groups = Math.max(1, Math.round(fresh.length / size));
    fresh.forEach((id, i) => { groupOf[id] = i % groups; });
    return;
  }
  for (const id of fresh) {
    const sizes = [];
    for (const group of Object.values(groupOf)) sizes[group] = (sizes[group] ?? 0) + 1;
    groupOf[id] = sizes.indexOf(Math.min(...sizes));
  }
}
export function byGroup(groupOf, ids) {
  const groups = {};
  for (const id of ids) (groups[groupOf[id]] ??= []).push(id);
  return Object.values(groups);
}

// Pairs players at random. Whoever has taken the first role least, relative to the second, takes it next. With an
// odd number, one pair is missing a player.
export function pairUp(ids, earlier, random) {
  const lead = Object.fromEntries(ids.map((id) => [id, 0]));
  for (const [first, second] of earlier) {
    if (first in lead) lead[first] += 1;
    if (second in lead) lead[second] -= 1;
  }
  const order = shuffle(ids, random).sort((a, b) => lead[a] - lead[b]);
  const half = random() < 0.5 ? Math.floor(order.length / 2) : Math.ceil(order.length / 2);
  const firsts = order.slice(0, half);
  const seconds = shuffle(order.slice(half), random);
  return Array.from({ length: Math.max(firsts.length, seconds.length) }, (_, i) => [firsts[i], seconds[i]]);
}
