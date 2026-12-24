// Shared by the student page (play.js) and the instructor page (host/host.js).
const isLoopback = ['localhost', '127.0.0.1'].includes(location.hostname);
const apiBase = isLoopback ? location.origin : document.querySelector('meta[name="games-api"]').content.trim().replace(/\/$/, '');
const app = document.querySelector('#app');
const connection = document.querySelector('#connection');
const silenceLimit = 35_000; // the server sends something at least every 15 seconds
let mounted;
let deadline = null;

export const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);
export const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;
export const money = (value) => (value === null ? '–' : `${value < 0 ? '−' : ''}$${Number.isInteger(value) ? Math.abs(value) : Math.abs(value).toFixed(2)}`);
export const millions = (value) => (value === null ? '–' : `${value < 0 ? '−' : ''}$${Math.abs(Math.round(value * 10) / 10)}M`);
export const points = (value) => `${Math.round(value)} points`;
export const cents = (value) => (value === null ? '–' : `$${value.toFixed(2)}`);
export const wait = (time) => new Promise((resolve) => { setTimeout(resolve, time); });

async function open(path, { method = 'GET', body, token, signal } = {}) {
  if (!apiBase) throw new Error('The games service has not been connected to this site yet.');
  let response;
  try {
    response = await fetch(`${apiBase}/api${path}`, {
      method, signal, body: JSON.stringify(body),
      headers: { ...(body && { 'Content-Type': 'application/json' }), ...(token && { Authorization: `Bearer ${token}` }) },
    });
  } catch (error) {
    throw new Error("Couldn't connect. Check your internet and try again.", { cause: error });
  }
  if (response.ok) return response;
  const { error } = await response.json().catch(() => ({}));
  throw Object.assign(new Error(error || 'Something went wrong. Please try again.'), { status: response.status });
}
export const api = async (path, options) => (await open(path, options)).json();

// Follows a room, reconnecting after dropped Wi-Fi or a locked phone. Calls onView with each update and onEnd
// once, with a message and any error status, when there is nothing left to follow.
export async function follow(path, getToken, onView, onEnd) {
  let failures = 0;
  for (;;) {
    const controller = new AbortController();
    let lastHeard = Date.now();
    const checkSilence = () => { if (Date.now() - lastHeard > silenceLimit) controller.abort(); };
    const checkOnReturn = () => { if (!document.hidden && Date.now() - lastHeard > 16_000) controller.abort(); };
    const watchdog = setInterval(checkSilence, 5_000);
    document.addEventListener('visibilitychange', checkOnReturn);
    try {
      const response = await open(path, { token: await getToken(), signal: controller.signal });
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let text = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        lastHeard = Date.now();
        const lines = (text + decoder.decode(value, { stream: true })).split('\n');
        text = lines.pop();
        const latest = lines.findLast(Boolean); // each view replaces the one before
        if (!latest) continue;
        const view = JSON.parse(latest);
        if (view.ended) return onEnd(view.ended);
        failures = 0;
        connection.hidden = true;
        onView(view);
      }
    } catch (error) {
      if (error.status >= 400 && error.status < 500 && error.status !== 429) {
        connection.hidden = true;
        return onEnd(error.message, error.status);
      }
    } finally {
      clearInterval(watchdog);
      document.removeEventListener('visibilitychange', checkOnReturn);
    }
    connection.hidden = false;
    failures += 1;
    // Spread reconnections out so a whole class doesn't return in the same instant.
    await wait(Math.min(8_000, 250 * 2 ** failures) * (0.5 + Math.random() / 2));
  }
}

// Draws a screen. While the key stays the same the page is left alone, so typing and focus survive updates.
export function mount(key, markup, setup) {
  if (key === mounted) return;
  mounted = key;
  app.innerHTML = markup;
  app.setAttribute('aria-busy', 'false');
  setup?.(app);
  const heading = app.querySelector('h1');
  if (heading) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
  window.scrollTo(0, 0);
}

export function fill(values) {
  for (const [name, value] of Object.entries(values)) {
    for (const element of app.querySelectorAll(`[data-fill="${name}"]`)) {
      if (element.textContent !== String(value)) element.textContent = value;
    }
  }
}

// A phone-sized chart of this period's trades in order, with the player's own filled in.
export function priceChart(prices, own, format = money) {
  if (!prices.length) return '<p class="note">No trades yet this period.</p>';
  const [low, high] = [Math.min(...prices), Math.max(...prices)];
  const x = (i) => (prices.length === 1 ? 150 : 8 + (i / (prices.length - 1)) * 284);
  const y = (price) => (high === low ? 40 : 72 - ((price - low) / (high - low)) * 64);
  const points = prices.map((price, i) => `${x(i).toFixed(1)},${y(price).toFixed(1)}`);
  const dots = prices.map((price, i) => `<circle class="${own.includes(i) ? 'own' : ''}" cx="${x(i).toFixed(1)}" cy="${y(price).toFixed(1)}" r="${own.includes(i) ? 5 : 3.5}"/>`);
  return `<p class="note">${plural(prices.length, 'trade')}, the last at <b>${format(prices.at(-1))}</b></p>
    <svg viewBox="0 0 300 80" role="img" aria-label="Trades this period from ${format(low)} to ${format(high)}"><polyline points="${points.join(' ')}"/>${dots.join('')}</svg>
    <p class="note range"><span>${low === high ? `All at ${format(low)}` : `Low ${format(low)}, high ${format(high)}`}</span>${own.length ? '<span><i></i>Your trades</span>' : ''}</p>`;
}

// What happens after a round's results: the next round is counting down, held by the host, or was the last.
export function upNext({ phase, complete, nextIn }) {
  if (phase !== 'results') return '';
  return complete ? 'last' : nextIn !== null ? 'counting' : 'held';
}

export function setClock(remaining) {
  deadline = remaining === undefined ? null : performance.now() + remaining;
  showClock();
}
function showClock() {
  if (deadline === null) return;
  const seconds = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
  fill({ clock: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` });
}
setInterval(showClock, 250);

// Runs a button's or form's request once at a time and shows any problem in the screen's status line.
export async function submit(control, action) {
  const status = app.querySelector('[data-status]');
  const controls = control instanceof HTMLFormElement ? [...control.elements] : [control];
  const enabled = controls.filter((element) => !element.disabled);
  if (!enabled.length) return;
  enabled.forEach((element) => { element.disabled = true; });
  if (status) status.textContent = '';
  try {
    await action();
  } catch (error) {
    if (status) status.textContent = error.message;
  } finally {
    enabled.forEach((element) => { element.disabled = false; });
  }
}
