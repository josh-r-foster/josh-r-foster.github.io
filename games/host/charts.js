// SVG charts for the projector. Marks with a data-tip show it on hover (see host.js).
import { escapeHtml, money, plural } from '../shared.js';

const width = 960;
const height = 420;
const edge = { left: 64, right: 24, top: 28, bottom: 56 };
const plotWidth = width - edge.left - edge.right;
const plotHeight = height - edge.top - edge.bottom;
const bottom = edge.top + plotHeight;

function ticks(low, high, count) {
  const rough = (high - low) / count || 1;
  const size = [1, 2, 5, 10, 20, 25, 50, 100].find((option) => option >= rough) ?? 200;
  const result = [];
  for (let value = Math.ceil(low / size) * size; value <= high; value += size) result.push(value);
  return result;
}
const svg = (label, content) => `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(label)}">${content}</svg>`;
const yAxis = (values, y, format) => values.map((value) => `<line class="grid" x1="${edge.left}" x2="${width - edge.right}" y1="${y(value)}" y2="${y(value)}"/>
  <text x="${edge.left - 10}" y="${y(value) + 5}" text-anchor="end">${format(value)}</text>`).join('');
const xTitle = (text) => `<text class="title" x="${edge.left + plotWidth / 2}" y="${height - 8}" text-anchor="middle">${text}</text>`;
const yTitle = (text) => `<text class="title" x="0" y="14">${text}</text>`;

export const legend = (items) => `<ul class="legend">${items.map(([kind, name]) => `<li><i class="${kind}"></i>${name}</li>`).join('')}</ul>`;

function column(x, y, barWidth, barHeight, rounded, kind) {
  const r = rounded ? Math.min(4, barHeight) : 0;
  return `<path class="${kind}" d="M${x} ${y + barHeight}V${y + r}q0 ${-r} ${r} ${-r}h${barWidth - 2 * r}q${r} 0 ${r} ${r}V${y + barHeight}z"/>`;
}

export function offersChart(pairs, { pot, step }) {
  const counts = Array.from({ length: pot / step + 1 }, (_, i) => {
    const matching = pairs.filter((pair) => pair.offer === i * step);
    const accepted = matching.filter((pair) => pair.accepted).length;
    return { offer: i * step, accepted, rejected: matching.length - accepted };
  });
  const most = Math.max(4, ...counts.map((c) => c.accepted + c.rejected));
  const y = (value) => bottom - (value / most) * plotHeight;
  const slot = plotWidth / counts.length;
  const barWidth = Math.min(40, slot * 0.7);
  const every = counts.length > 12 ? 2 : 1;
  const bars = counts.map(({ offer, accepted, rejected }, i) => {
    const x = edge.left + slot * (i + 0.5) - barWidth / 2;
    const gap = accepted && rejected ? 2 : 0;
    const tip = `${money(offer)} offered: ${accepted} accepted, ${rejected} rejected`;
    return `<g data-tip="${tip}"><rect class="hit" x="${edge.left + slot * i}" y="${edge.top}" width="${slot}" height="${plotHeight}"/>
      ${accepted ? column(x, y(accepted), barWidth, bottom - y(accepted), !rejected, 'accepted') : ''}
      ${rejected ? column(x, y(accepted + rejected), barWidth, y(accepted) - y(accepted + rejected) - gap, true, 'rejected') : ''}</g>
      ${i % every ? '' : `<text x="${edge.left + slot * (i + 0.5)}" y="${bottom + 22}" text-anchor="middle">${money(offer)}</text>`}`;
  }).join('');
  return svg(`Offers made, from $0 to $${pot}, split by whether they were accepted`,
    `${yAxis(ticks(0, most, 5), y, String)}${bars}<line class="axis" x1="${edge.left}" x2="${width - edge.right}" y1="${bottom}" y2="${bottom}"/>
    ${xTitle('Offer to the other player')}${yTitle('Pairs')}`);
}

function priceScale(prices) {
  const low = Math.max(0, Math.floor((Math.min(...prices) - 5) / 10) * 10);
  const high = Math.ceil((Math.max(...prices) + 5) / 10) * 10;
  return { low, high, y: (value) => bottom - ((value - low) / (high - low)) * plotHeight };
}

const predictedPrice = ({ low, high }) => (low === high ? money(low) : `${money(low)}–${money(high)}`);
export { predictedPrice };

// Every trade in the order it happened, with a panel for each period.
export function tradesChart({ periods, seconds }) {
  const prices = periods.flatMap((p) => [...p.trades.map((t) => t.price), ...(p.prediction?.quantity ? [p.prediction.low, p.prediction.high] : [])]);
  const { low, high, y } = priceScale(prices.length ? prices : [30, 80]);
  const panel = plotWidth / periods.length;
  const radius = periods.flatMap((p) => p.trades).length > 60 ? 4 : 6;
  const panels = periods.map((period, i) => {
    const left = edge.left + panel * i;
    const x = (at) => left + 14 + (at / (seconds * 1000)) * (panel - 28);
    const points = period.trades.map((t) => [x(t.at), y(t.price)]);
    const { prediction } = period;
    const band = prediction?.quantity ? `<rect class="band" x="${left}" y="${y(prediction.high)}" width="${panel}" height="${y(prediction.low) - y(prediction.high)}"/>
      <line class="reference" x1="${left}" x2="${left + panel}" y1="${(y(prediction.high) + y(prediction.low)) / 2}" y2="${(y(prediction.high) + y(prediction.low)) / 2}"/>` : '';
    return `${i ? `<line class="divider" x1="${left}" x2="${left}" y1="${edge.top}" y2="${bottom}"/>` : ''}${band}
      <text x="${left + panel / 2}" y="${bottom + 22}" text-anchor="middle">${periods.length > 8 ? period.number : `Period ${period.number}`}</text>
      ${points.length ? `<polyline class="trades" points="${points.map((point) => point.join()).join(' ')}"/>` : ''}
      ${points.map(([cx, cy], j) => `<circle class="trade" cx="${cx}" cy="${cy}" r="${radius}" data-tip="Trade ${j + 1}: ${money(period.trades[j].price)} after ${Math.round(period.trades[j].at / 1000)} s"/>`).join('')}`;
  }).join('');
  return svg(`Price of every trade over ${plural(periods.length, 'period')}`,
    `${yAxis(ticks(low, high, 5), y, money)}${panels}<line class="axis" x1="${edge.left}" x2="${width - edge.right}" y1="${bottom}" y2="${bottom}"/>${yTitle('Price')}`);
}

export function marketChart({ values, costs, prediction }) {
  const units = Math.max(values.length, costs.length);
  const { low, high, y } = priceScale([...values, ...costs]);
  const x = (quantity) => edge.left + (quantity / units) * plotWidth;
  const steps = (list) => list.map((price, i) => `${i ? 'V' : 'M'}${i ? '' : `${x(0)} `}${y(price)}H${x(i + 1)}`).join('');
  const middle = prediction.quantity && (y(prediction.low) + y(prediction.high)) / 2;
  const reference = prediction.quantity ? `<line class="reference" x1="${edge.left}" x2="${x(prediction.quantity)}" y1="${middle}" y2="${middle}"/>
    <line class="reference" x1="${x(prediction.quantity)}" x2="${x(prediction.quantity)}" y1="${middle}" y2="${bottom}"/>` : '';
  const hits = Array.from({ length: units }, (_, i) => `<rect class="hit" x="${x(i)}" y="${edge.top}" width="${plotWidth / units}" height="${plotHeight}"
    data-tip="Unit ${i + 1}: ${i < values.length ? `worth ${money(values[i])} to a buyer` : 'no buyer'}, ${i < costs.length ? `costs a seller ${money(costs[i])}` : 'no seller'}"/>`).join('');
  return svg('Demand and supply built from the values and costs on the phones',
    `${yAxis(ticks(low, high, 5), y, money)}${reference}<path class="demand" d="${steps(values)}"/><path class="supply" d="${steps(costs)}"/>
    ${ticks(0, units, 8).map((unit) => `<text x="${x(unit)}" y="${bottom + 22}" text-anchor="middle">${unit}</text>`).join('')}${hits}
    <line class="axis" x1="${edge.left}" x2="${width - edge.right}" y1="${bottom}" y2="${bottom}"/>${xTitle('Units traded')}${yTitle('Price')}`);
}
