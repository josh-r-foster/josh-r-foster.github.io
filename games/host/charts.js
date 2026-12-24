// SVG charts for the projector. Marks with a data-tip show it on hover (see host.js).
import { cents, escapeHtml, money, plural } from '../shared.js';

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

// Columns of a histogram. Each bin has a first and last value, and stacked counts of each kind.
export function histogram(label, bins, kinds, { x: axisTitle, y: countTitle, marks = '' }) {
  const totalOf = (bin) => kinds.reduce((sum, kind) => sum + bin[kind], 0);
  const most = Math.max(4, ...bins.map(totalOf));
  const y = (value) => bottom - (value / most) * plotHeight;
  const slot = plotWidth / bins.length;
  const barWidth = Math.min(40, slot * 0.7);
  const every = bins.length > 12 ? 2 : 1;
  const bars = bins.map((bin, i) => {
    let below = 0;
    const present = kinds.filter((kind) => bin[kind]);
    const columns = present.map((kind, k) => {
      const top = y(below + bin[kind]);
      const height = y(below) - top - (k ? 2 : 0);
      below += bin[kind];
      return column(edge.left + slot * (i + 0.5) - barWidth / 2, top, barWidth, height, k === present.length - 1, kind);
    });
    return `<g data-tip="${bin.tip}"><rect class="hit" x="${edge.left + slot * i}" y="${edge.top}" width="${slot}" height="${plotHeight}"/>${columns.join('')}</g>
      ${i % every ? '' : `<text x="${edge.left + slot * (i + 0.5)}" y="${bottom + 22}" text-anchor="middle">${bin.name}</text>`}`;
  }).join('');
  return svg(label, `${yAxis(ticks(0, most, 5), y, String)}${bars}<line class="axis" x1="${edge.left}" x2="${width - edge.right}" y1="${bottom}" y2="${bottom}"/>
    ${marks}${xTitle(axisTitle)}${yTitle(countTitle)}`);
}

// Splits 0 to highest into bins of a size, with the highest value on its own when the size doesn't reach it.
export const binsOf = (highest, size) => Array.from({ length: Math.floor(highest / size) + 1 }, (_, i) => [i * size, Math.min(highest, (i + 1) * size - 1)]);
export const range = ([first, last], format) => (first === last ? format(first) : `${format(first)}–${format(last)}`);

export function offersChart(pairs, { pot }) {
  const bins = binsOf(pot, pot > 20 ? 5 : 1).map(([first, last]) => {
    const matching = pairs.filter((pair) => pair.offer >= first && pair.offer <= last);
    const accepted = matching.filter((pair) => pair.accepted).length;
    const rejected = matching.length - accepted;
    return { accepted, rejected, name: money(first), tip: `${range([first, last], money)} offered: ${accepted} accepted, ${rejected} rejected` };
  });
  return histogram(`Offers made, from $0 to $${pot}, split by whether they were accepted`, bins, ['accepted', 'rejected'], { x: 'Offer to the other player', y: 'Pairs' });
}

export function guessesChart({ guesses, average, target }) {
  const size = 5;
  const bins = binsOf(100, size).map(([first, last]) => {
    const accepted = guesses.filter(({ number }) => number >= first && number <= last).length;
    return { accepted, name: first, tip: `${range([first, last], String)}: ${plural(accepted, 'player')}` };
  });
  // A guess sits in the middle of its own slice of a column's slot.
  const x = (value) => edge.left + ((value + 0.5) / size) * (plotWidth / bins.length);
  const mark = (value, kind) => `<line class="${kind}" x1="${x(value)}" x2="${x(value)}" y1="${edge.top}" y2="${bottom}"/>`;
  return histogram('How many players picked each number', bins, ['accepted'], {
    x: 'Number picked', y: 'Players', marks: `${mark(average, 'reference')}${target <= 100 ? mark(target, 'target') : ''}`,
  });
}

// The class average in each round, with where it is predicted to end up.
export function averagesChart(rounds, prediction) {
  const y = (value) => bottom - (value / 100) * plotHeight;
  const x = (i) => edge.left + ((i + 0.5) / rounds.length) * plotWidth;
  const points = rounds.map(({ average }, i) => ({ average, i })).filter(({ average }) => average !== null);
  return svg('Average number picked in each round', `${yAxis([0, 25, 50, 75, 100], y, String)}
    <line class="axis" x1="${edge.left}" x2="${width - edge.right}" y1="${bottom}" y2="${bottom}"/>
    ${prediction === null ? '' : `<line class="reference" x1="${edge.left}" x2="${width - edge.right}" y1="${y(prediction)}" y2="${y(prediction)}"/>`}
    <polyline class="trades" points="${points.map(({ average, i }) => `${x(i)},${y(average)}`).join(' ')}"/>
    ${points.map(({ average, i }) => `<circle class="trade" cx="${x(i)}" cy="${y(average)}" r="7" data-tip="Round ${i + 1}: average ${average.toFixed(1)}"/>`).join('')}
    ${rounds.map((_, i) => `<text x="${x(i)}" y="${bottom + 22}" text-anchor="middle">${i + 1}</text>`).join('')}${xTitle('Round')}${yTitle('Average')}`);
}

// Dots on two axes. An axis has a title, low, high and format, and can name its ticks. Each point has x, y, kind and
// tip. Lines are drawn behind the dots, each a kind and a list of corners.
export function scatterChart(label, { x: across, y: up, points, lines = [] }) {
  const x = (value) => edge.left + ((value - across.low) / (across.high - across.low)) * plotWidth;
  const y = (value) => bottom - ((Math.min(value, up.high) - up.low) / (up.high - up.low)) * plotHeight;
  const xTicks = across.names?.map((name, i) => [i, name]) ?? ticks(across.low, across.high, 10).map((value) => [value, across.format(value)]);
  return svg(label, `${yAxis(ticks(up.low, up.high, 5), y, up.format)}
    ${xTicks.map(([value, name]) => `<text x="${x(value)}" y="${bottom + 22}" text-anchor="middle">${name}</text>`).join('')}
    <line class="axis" x1="${edge.left}" x2="${width - edge.right}" y1="${bottom}" y2="${bottom}"/>
    ${lines.map(({ kind, corners }) => `<polyline class="${kind}" fill="none" points="${corners.map(([a, b]) => `${x(a)},${y(b)}`).join(' ')}"/>`).join('')}
    ${points.map((point) => `<circle class="dot ${point.kind}" cx="${x(point.x).toFixed(1)}" cy="${y(point.y).toFixed(1)}" r="${points.length > 80 ? 5 : 7}" data-tip="${escapeHtml(point.tip)}"/>`).join('')}
    ${xTitle(across.title)}${yTitle(up.title)}`);
}

// One line per series over the rounds. Each series has a kind, a name and a value for each round, or null.
export function linesChart(label, { names, title, up, series }) {
  const at = (i) => (names.length === 1 ? 0.5 : i);
  const lines = series.map(({ kind, values }) => ({ kind, corners: values.flatMap((value, i) => (value === null ? [] : [[at(i), value]])) }));
  const points = series.flatMap(({ kind, name, values }) => values.flatMap((value, i) => (value === null || kind === 'faint' ? [] : [{ x: at(i), y: value, kind: `on-${kind}`, tip: `${name}, ${names[i]}: ${up.format(value)}` }])));
  return scatterChart(label, { x: { title, low: -0.4, high: Math.max(names.length - 1, 1) + 0.4, names: names.length === 1 ? undefined : names, format: () => '' }, y: up, points, lines });
}

function priceScale(prices) {
  const low = Math.max(0, Math.floor((Math.min(...prices) - 5) / 10) * 10);
  const high = Math.ceil((Math.max(...prices) + 5) / 10) * 10;
  return { low, high, y: (value) => bottom - ((value - low) / (high - low)) * plotHeight };
}

const predictedPrice = ({ low, high }) => (low === high ? money(low) : `${money(low)}–${money(high)}`);
export { predictedPrice };

// Stock prices start at zero. Bubbles can reach many times the shares' value, so the scale stops at twice the
// most a share could ever pay, and trades above that sit on the top edge.
function stockScale(prices, { terms }) {
  const high = Math.min(2 * terms.horizon * Math.max(...terms.dividends), Math.max(2, Math.ceil(Math.max(0, ...prices) * 1.05)));
  return { low: 0, high, y: (value) => bottom - (Math.min(value, high) / high) * plotHeight };
}

export function tradesAbove(game) {
  const prices = game.periods.flatMap((p) => p.trades.map((t) => t.price));
  const { high } = stockScale(prices, game);
  const above = prices.filter((price) => price > high).length;
  return above ? `<p class="note">${plural(above, 'trade')} above ${money(high)} ${above === 1 ? 'is' : 'are'} drawn on the top edge.</p>` : '';
}

// Every trade in the order it happened, with a panel for each period.
export function tradesChart(game) {
  const { periods, seconds } = game;
  const prices = periods.flatMap((p) => [...p.trades.map((t) => t.price), ...(p.prediction?.quantity ? [p.prediction.low, p.prediction.high] : []), ...(p.most ? [p.most] : [])]);
  const { low, high, y } = game.type === 'stock' ? stockScale(prices, game) : priceScale(prices.length ? prices : [30, 80]);
  const panel = plotWidth / periods.length;
  const radius = periods.flatMap((p) => p.trades).length > 60 ? 4 : 6;
  const panels = periods.map((period, i) => {
    const left = edge.left + panel * i;
    const x = (at) => left + 14 + (at / (seconds * 1000)) * (panel - 28);
    const points = period.trades.map((t) => [x(t.at), y(t.price)]);
    const { prediction } = period;
    const band = prediction?.quantity ? `<rect class="band" x="${left}" y="${y(prediction.high)}" width="${panel}" height="${y(prediction.low) - y(prediction.high)}"/>
      <line class="reference" x1="${left}" x2="${left + panel}" y1="${(y(prediction.high) + y(prediction.low)) / 2}" y2="${(y(prediction.high) + y(prediction.low)) / 2}"/>` : '';
    const values = period.most ? [['value', 'value'], ['least', 'bound'], ['most', 'bound']].map(([key, kind]) => `<line class="${kind}" x1="${left}" x2="${left + panel}" y1="${y(period[key])}" y2="${y(period[key])}"/>`).join('') : '';
    return `${i ? `<line class="divider" x1="${left}" x2="${left}" y1="${edge.top}" y2="${bottom}"/>` : ''}${band}${values}
      <text x="${left + panel / 2}" y="${bottom + 22}" text-anchor="middle">${periods.length > 8 ? period.number : `Period ${period.number}`}</text>
      ${points.length ? `<polyline class="trades" points="${points.map((point) => point.join()).join(' ')}"/>` : ''}
      ${points.map(([cx, cy], j) => `<circle class="trade" cx="${cx}" cy="${cy}" r="${radius}" data-tip="Trade ${j + 1}: ${(game.type === 'stock' ? cents : money)(period.trades[j].price)} after ${Math.round(period.trades[j].at / 1000)} s"/>`).join('')}`;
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
    data-tip="Hoodie ${i + 1}: ${i < values.length ? `worth ${money(values[i])} to a buyer` : 'no buyer'}, ${i < costs.length ? `costs a seller ${money(costs[i])}` : 'no seller'}"/>`).join('');
  return svg('Demand and supply built from the values and costs on the phones',
    `${yAxis(ticks(low, high, 5), y, money)}${reference}<path class="demand" d="${steps(values)}"/><path class="supply" d="${steps(costs)}"/>
    ${ticks(0, units, 8).map((unit) => `<text x="${x(unit)}" y="${bottom + 22}" text-anchor="middle">${unit}</text>`).join('')}${hits}
    <line class="axis" x1="${edge.left}" x2="${width - edge.right}" y1="${bottom}" y2="${bottom}"/>${xTitle('Hoodies traded')}${yTitle('Price')}`);
}
