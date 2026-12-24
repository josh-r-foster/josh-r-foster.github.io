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
