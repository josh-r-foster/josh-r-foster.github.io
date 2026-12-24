import { api, escapeHtml, fill, follow, money, mount, setClock, submit, upNext } from './shared.js';

const code = location.hash.slice(1).toUpperCase();
const storageKey = `classroom-games:${code}`;
const status = '<p class="status" data-status role="alert"></p>';
let token;

addEventListener('hashchange', () => location.reload());

function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_');
}
// Storage can be blocked. The player can still play, but reloading the page would lose their place.
function remember(value) { try { localStorage.setItem(storageKey, value); } catch { /* see above */ } }
function recall() { try { return localStorage.getItem(storageKey); } catch { return null; } }

function showMessage(title, text) {
  setClock();
  mount(`message/${title}/${text}`, `<section class="phone"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p>
    <a class="button secondary" href="./">Enter a code</a></section>`);
}

function showCodeForm() {
  mount('code', `<section class="phone"><h1>Join a game</h1>
    <form><label for="code">Code on the screen</label>
    <input id="code" class="code-input" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" required pattern="[A-Za-z]{4}" title="Four letters">
    <button class="button">Next</button></form></section>`, (app) => {
    app.querySelector('form').addEventListener('submit', (event) => {
      event.preventDefault();
      location.hash = app.querySelector('#code').value.toUpperCase();
    });
  });
}

function showJoinForm() {
  token = newToken();
  mount('join', `<section class="phone"><p class="label">Room ${escapeHtml(code)}</p><h1>Join the game</h1>
    <form><label for="name">Nickname</label>
    <input id="name" maxlength="24" autocomplete="off" aria-describedby="name-note">
    <p id="name-note" class="note">Your class will see this. Leave it blank for a random one.</p>
    ${status}<button class="button">Join</button></form></section>`, (app) => {
    const form = app.querySelector('form');
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      submit(form, async () => {
        await api(`/rooms/${code}/join`, { method: 'POST', body: { token, name: app.querySelector('#name').value } });
        remember(token);
        play();
      });
    });
  });
}

function play() {
  follow(`/rooms/${code}/play`, () => token, show, (message, problem) => {
    if (problem === 401) showJoinForm(); // the server restarted before it saved this player
    else showMessage(problem ? "You can't join this room" : "You've left the game", message);
  });
}
const send = (body) => api(`/rooms/${code}/play`, { method: 'POST', token, body });
const act = (control, body) => submit(control, () => send(body));

const footer = ({ name, game }) => `<footer class="player-bar"><span>${escapeHtml(name)}</span>${
  game?.round ? `<span>Total <b data-fill="total"></b></span>` : ''}</footer>`;

function show(view) {
  const { game } = view;
  setClock();
  if (!game) {
    return mount('lobby', `<section class="phone"><p class="label">You're in</p><h1>${escapeHtml(view.name)}</h1>
      <p>Keep this page open and watch the screen at the front.</p></section>`);
  }
  if (game.type === 'ultimatum') showUltimatum(view);
  else showAuction(view);
}

function screen(view, content, setup) {
  const { type, phase, round, state } = view.game;
  const next = upNext(view.game);
  const noun = type === 'auction' ? 'period' : 'round';
  const notice = {
    counting: `Next ${noun} in <b data-fill="clock"></b>`, held: `Waiting for the next ${noun} to start.`, last: `That was the last ${noun}.`,
  }[next];
  mount([type, phase, round, state, next].join('/'), `<section class="phone">${content}${notice ? `<p class="note">${notice}</p>` : ''}</section>${footer(view)}`, setup);
  fill({ total: money(view.game.total) });
  setClock(view.game.remaining ?? view.game.nextIn ?? undefined);
}

function showUltimatum(view) {
  const { game } = view;
  const { pot, step, round, offer, simulated } = game;
  const label = `<p class="label">Ultimatum game · Round ${round} of ${game.planned}</p>`;
  const partner = simulated ? 'a simulated player' : 'someone in the room';
  if (game.phase === 'intro') {
    return screen(view, `<p class="label">Ultimatum game</p><h1>Split ${money(pot)}</h1>
      <ol class="rules"><li>You'll be paired with someone at random.</li>
      <li>One of you offers the other part of ${money(pot)}.</li>
      <li>If the offer is accepted, you both get paid. If it's rejected, you both get nothing.</li></ol>
      <p>There ${game.planned === 1 ? 'is 1 round' : `are ${game.planned} rounds`}. Waiting for the first to start.</p>`);
  }
  switch (game.state) {
    case 'waiting':
      return screen(view, `${label}<h1>You're in from the next round</h1><p>This round had already started when you arrived.</p>`);
    case 'offer':
      return screen(view, `${label}<h1>How much will you offer?</h1>
        <p>You're paired with ${partner}. If they reject your offer, neither of you gets anything.</p>
        <form><div class="split"><p><span>They get</span><b><output id="offer" for="amount"></output></b></p>
        <p><span>You keep</span><b id="keep"></b></p></div>
        <label class="visually-hidden" for="amount">Your offer in dollars</label>
        <div class="stepper"><button type="button" class="button secondary" data-step="-1" aria-label="Offer less">−</button>
        <input id="amount" type="range" min="0" max="${pot}" step="${step}" value="${pot / 2}">
        <button type="button" class="button secondary" data-step="1" aria-label="Offer more">+</button></div>
        ${status}<button class="button" id="send"></button></form>`, (app) => {
        const amount = app.querySelector('#amount');
        const update = () => {
          app.querySelector('#offer').textContent = money(Number(amount.value));
          app.querySelector('#keep').textContent = money(pot - amount.value);
          app.querySelector('#send').textContent = `Offer ${money(Number(amount.value))}`;
        };
        amount.addEventListener('input', update);
        for (const button of app.querySelectorAll('[data-step]')) {
          button.addEventListener('click', () => {
            if (button.dataset.step > 0) amount.stepUp();
            else amount.stepDown();
            update();
          });
        }
        update();
        const form = app.querySelector('form');
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          act(form, { type: 'offer', amount: Number(amount.value), round });
        });
      });
    case 'awaiting-offer':
      return screen(view, `${label}<h1>Wait for your offer</h1><p>You're paired with ${partner}. They're deciding how much of ${money(pot)} to offer you.</p>`);
    case 'awaiting-answer':
      return screen(view, `${label}<h1>You offered ${money(offer)}</h1><p>Waiting to hear whether they accept.</p>`);
    case 'respond':
      return screen(view, `${label}<h1>You're offered ${money(offer)}</h1>
        <p>They would keep ${money(pot - offer)}. If you reject it, neither of you gets anything.</p>${status}
        <div class="choices"><button class="button" data-accept="true">Accept ${money(offer)}</button>
        <button class="button secondary" data-accept="false">Reject</button></div>`, (app) => {
        for (const button of app.querySelectorAll('[data-accept]')) {
          button.addEventListener('click', () => act(button, { type: 'respond', accept: button.dataset.accept === 'true', round }));
        }
      });
    case 'done': {
      const outcome = game.proposing
        ? `They ${game.accepted ? 'accepted' : 'rejected'} your offer of ${money(offer)}.`
        : `You ${game.accepted ? 'accepted' : 'rejected'} an offer of ${money(offer)}.`;
      return screen(view, `${label}<h1>You earned ${money(game.payoff)}</h1><p>${outcome}</p>`);
    }
    default:
      return screen(view, `${label}<h1>The round ended early</h1><p>Your pair didn't finish, so this round doesn't count.</p>`);
  }
}

const unitList = ({ units, traded, phase }, buying) => units.map(({ limit, price }, i) => {
  const open = phase === 'playing' && i === traded;
  const result = price !== null ? `${buying ? 'Bought' : 'Sold'} at ${money(price)}` : open ? 'Trading now' : phase === 'playing' ? 'Up next' : 'Not traded';
  return `<li class="${price !== null ? 'traded' : open ? 'open' : ''}"${open ? ' aria-current="true"' : ''}><span>Unit ${i + 1} ${buying ? 'worth' : 'costs'}</span>
    <b>${money(limit)}</b><span>${result}</span></li>`;
}).join('');

function showAuction(view) {
  const { game } = view;
  const { round, side, units, traded, profit } = game;
  const buying = side === 'buyer';
  const label = `<p class="label">Double auction · Period ${round} of ${game.planned}</p>`;
  if (game.phase === 'intro') {
    return screen(view, `<p class="label">Double auction</p><h1>Buy low or sell high</h1>
      <ol class="rules"><li>You'll be a buyer or a seller, with three units to trade each period, one at a time.</li>
      <li>Buyers earn what a unit is worth to them minus the price. Sellers earn the price minus what the unit costs them.</li>
      <li>Name your own price, or take the best price on offer. You don't have to trade every unit.</li></ol>
      <p>There ${game.planned === 1 ? 'is 1 period' : `are ${game.planned} periods`}. Waiting for the market to open.</p>`);
  }
  const list = `<ol class="units ${side}" id="units">${game.state === 'waiting' ? '' : unitList(game, buying)}</ol>`;
  switch (game.state) {
    case 'waiting':
      return screen(view, `${label}<h1>You're in from the next period</h1><p>The market will open again soon.</p>`);
    case 'done':
      return screen(view, `${label}<h1>You ${buying ? 'bought' : 'sold'} all three units</h1><p>You earned <b>${money(profit)}</b> this period.</p>${list}`);
    case 'closed':
      return screen(view, `${label}<h1>You earned ${money(profit)}</h1>
        <p>You ${buying ? 'bought' : 'sold'} ${traded} of your ${units.length} units this period.</p>${list}`);
    default:
  }
  const unit = traded + 1;
  const { limit } = units[traded];
  // The buttons read the unit from the form, so each order applies to the unit that was on the screen.
  screen(view, `<div class="market-head">${label}<b class="clock" data-fill="clock"></b></div>
    <h1 class="visually-hidden">Trade now</h1><p class="note">You're a <b>${side}</b>. You've earned <b data-fill="profit"></b> this period.</p>${list}
    <button class="button take" id="take"></button>
    <form><label for="price">Or name your price for unit <span data-fill="unit"></span></label>
    <div class="price-row"><span aria-hidden="true">$</span><input id="price" type="text" inputmode="numeric" pattern="[0-9]{1,3}" maxlength="3" autocomplete="off" required title="A whole number of dollars">
    <button class="button secondary">${buying ? 'Bid' : 'Ask'}</button></div></form>
    ${status}
    <p class="mine" hidden>Your ${buying ? 'bid' : 'ask'} of <b data-fill="mine"></b> is waiting. <button type="button" class="link" id="cancel">Withdraw it</button></p>
    <dl class="book"><div><dt>Best bid</dt><dd data-fill="bid"></dd></div><div><dt>Best ask</dt><dd data-fill="ask"></dd></div></dl>
    <p class="note">Last trades: <span data-fill="recent"></span></p>`, (app) => {
    const form = app.querySelector('form');
    const price = app.querySelector('#price');
    const take = app.querySelector('#take');
    const shown = () => ({ round, unit: Number(form.dataset.unit) });
    take.addEventListener('click', () => act(take, { type: 'take', price: Number(take.dataset.price), ...shown() }));
    app.querySelector('#cancel').addEventListener('click', (event) => act(event.currentTarget, { type: 'cancel', ...shown() }));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      submit(form, async () => {
        await send({ type: 'order', price: Number(price.value), ...shown() });
        price.value = '';
      });
    });
  });
  const form = document.querySelector('.phone form');
  if (form.dataset.unit !== String(unit)) {
    if (form.dataset.unit) { // a price typed for the last unit could lose money on this one
      document.querySelector('#price').value = '';
      document.querySelector('[data-status]').textContent = '';
    }
    form.dataset.unit = unit;
    document.querySelector('#units').innerHTML = unitList(game, buying);
  }
  const offer = buying ? game.ask : game.bid;
  const gain = offer === null ? 0 : buying ? limit - offer : offer - limit;
  const take = document.querySelector('#take');
  // A price that would lose money is shown but can't be taken.
  const usable = offer !== null && gain >= 0;
  take.disabled = !usable;
  take.dataset.price = offer;
  take.textContent = usable
    ? `${buying ? 'Buy' : 'Sell'} now at ${money(offer)} and earn ${money(gain)}`
    : `No ${buying ? 'ask' : 'bid'} you can profit from yet`;
  document.querySelector('.mine').hidden = game.mine === null;
  fill({
    unit, profit: money(profit), bid: money(game.bid), ask: money(game.ask), mine: money(game.mine),
    recent: game.recent.map(money).join(', ') || 'none yet',
  });
}

if (!code) showCodeForm();
else {
  token = recall();
  if (token) play();
  else showJoinForm();
}
