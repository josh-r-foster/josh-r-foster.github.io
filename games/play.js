import { api, escapeHtml, fill, follow, money, mount, setClock, submit } from './shared.js';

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
  game?.round ? `<span>Total <b>${money(game.total)}</b></span>` : ''}</footer>`;

function show(view) {
  const { game } = view;
  setClock(game?.remaining);
  if (!game) {
    return mount('lobby', `<section class="phone"><p class="label">You're in</p><h1>${escapeHtml(view.name)}</h1>
      <p>Keep this page open and watch the screen at the front.</p></section>`);
  }
  if (game.type === 'ultimatum') showUltimatum(view);
  else showAuction(view);
}

function screen(view, content, setup) {
  const { type, phase, round, state } = view.game;
  mount([type, phase, round, state].join('/'), `<section class="phone">${content}</section>${footer(view)}`, setup);
}

function showUltimatum(view) {
  const { game } = view;
  const { pot, step, round, offer, simulated } = game;
  const label = `<p class="label">Ultimatum game · Round ${round}</p>`;
  const partner = simulated ? 'a simulated player' : 'someone in the room';
  if (game.phase === 'intro') {
    return screen(view, `<p class="label">Ultimatum game</p><h1>Split ${money(pot)}</h1>
      <ol class="rules"><li>You'll be paired with someone at random.</li>
      <li>One of you offers the other part of ${money(pot)}.</li>
      <li>If the offer is accepted, you both get paid. If it's rejected, you both get nothing.</li></ol>
      <p>Waiting for the first round to start.</p>`);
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

function showAuction(view) {
  const { game } = view;
  const { round, limit, side } = game;
  const buying = side === 'buyer';
  const label = `<p class="label">Double auction · Period ${round}</p>`;
  if (game.phase === 'intro') {
    return screen(view, `<p class="label">Double auction</p><h1>Buy low or sell high</h1>
      <ol class="rules"><li>You'll be a buyer or a seller of one item.</li>
      <li>Buyers earn what the item is worth to them minus the price. Sellers earn the price minus their cost.</li>
      <li>Name your own price, or take the best price on offer. You can trade once per period.</li></ol>
      <p>Waiting for the market to open.</p>`);
  }
  const role = `<p class="role ${side}"><span>${buying ? "You're a buyer. The item is worth" : "You're a seller. The item costs you"}</span><b>${money(limit)}</b></p>`;
  switch (game.state) {
    case 'waiting':
      return screen(view, `${label}<h1>You're in from the next period</h1><p>The market will open again soon.</p>`);
    case 'traded':
      return screen(view, `${label}<h1>You ${buying ? 'bought' : 'sold'} at ${money(game.price)}</h1>
        <p>You earned <b>${money(game.profit)}</b>. ${buying ? `The item was worth ${money(limit)} to you.` : `The item cost you ${money(limit)}.`}</p>`);
    case 'no-trade':
      return screen(view, `${label}<h1>You didn't trade</h1><p>You earned $0 this period. ${buying
        ? `The item is worth ${money(limit)} to you, so you can only gain by paying less than that.`
        : `The item costs you ${money(limit)}, so you can only gain by selling for more than that.`}</p>`);
    default:
  }
  screen(view, `<div class="market-head">${label}<b class="clock" data-fill="clock"></b></div>
    <h1 class="visually-hidden">Trade now</h1>${role}
    <button class="button take" id="take"></button>
    <form><label for="price">Or name your own price</label>
    <div class="price-row"><span aria-hidden="true">$</span><input id="price" type="text" inputmode="numeric" pattern="[0-9]{1,3}" maxlength="3" autocomplete="off" required title="A whole number of dollars">
    <button class="button secondary">${buying ? 'Bid' : 'Ask'}</button></div></form>
    ${status}
    <p class="mine" hidden>Your ${buying ? 'bid' : 'ask'} of <b data-fill="mine"></b> is waiting. <button type="button" class="link" id="cancel">Withdraw it</button></p>
    <dl class="book"><div><dt>Best bid</dt><dd data-fill="bid"></dd></div><div><dt>Best ask</dt><dd data-fill="ask"></dd></div></dl>
    <p class="note">Last trades: <span data-fill="recent"></span></p>`, (app) => {
    const form = app.querySelector('form');
    const price = app.querySelector('#price');
    const take = app.querySelector('#take');
    take.addEventListener('click', () => act(take, { type: 'take', price: Number(take.dataset.price), round }));
    app.querySelector('#cancel').addEventListener('click', (event) => act(event.currentTarget, { type: 'cancel', round }));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      submit(form, async () => {
        await send({ type: 'order', price: Number(price.value), round });
        price.value = '';
      });
    });
  });
  setClock(game.remaining);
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
  fill({ bid: money(game.bid), ask: money(game.ask), mine: money(game.mine), recent: game.recent.map(money).join(', ') || 'none yet' });
}

if (!code) showCodeForm();
else {
  token = recall();
  if (token) play();
  else showJoinForm();
}
