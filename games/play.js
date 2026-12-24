import { decisionScreens } from './decisions.js';
import { api, cents, escapeHtml, fill, follow, millions, money, mount, points, plural, priceChart, setClock, submit, upNext } from './shared.js';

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
  game?.round && game.total !== null ? `<span>${game.type === 'stock' ? 'Cash' : 'Total'} <b data-fill="total"></b></span>` : ''}</footer>`;

function show(view) {
  const { game } = view;
  setClock();
  if (!game) {
    return mount('lobby', `<section class="phone"><p class="label">You're in</p><h1>${escapeHtml(view.name)}</h1>
      <p>Keep this page open and watch the screen at the front.</p></section>`);
  }
  screens[game.type](view);
}

// Totals are dollars unless a game counts something else.
const formats = { stock: cents, curse: millions, teamwork: points, herd: points, commons: (value) => plural(value, 'chat') };

function screen(view, content, setup, extra = '') {
  const { type, phase, round, state, stage, step } = view.game;
  const next = upNext(view.game);
  const noun = ['auction', 'stock'].includes(type) ? 'period' : 'round';
  const format = formats[type] ?? money;
  const notice = {
    counting: `Next ${noun} in <b data-fill="clock"></b>`, held: `Waiting for the next ${noun} to start.`, last: `That was the last ${noun}.`,
  }[next];
  mount([type, phase, round, state, next, stage, step, extra].join('/'), `<section class="phone">${content}${notice ? `<p class="note">${notice}</p>` : ''}</section>${footer(view)}`, setup);
  if (view.game.total !== null) fill({ total: format(view.game.total) });
  setClock(view.game.remaining ?? view.game.nextIn ?? undefined);
}

function showUltimatum(view) {
  const { game } = view;
  const { pot, step, round, offer, simulated } = game;
  const label = `<p class="label">Ultimatum game · Round ${round} of ${game.planned}</p>`;
  const partner = simulated ? 'a simulated player' : 'a classmate';
  if (game.phase === 'intro') {
    return screen(view, `<p class="label">Ultimatum game</p><h1>Split a ${money(pot)} case competition prize</h1>
      <ol class="rules"><li>You and a random classmate won ${money(pot)} together.</li>
      <li>One of you proposes how to split it.</li>
      <li>If the other accepts, you both get paid. If they reject it, the prize is withdrawn and you both get nothing.</li></ol>
      <p>There ${game.planned === 1 ? 'is 1 round' : `are ${game.planned} rounds`}. Waiting for the first to start.</p>`);
  }
  switch (game.state) {
    case 'waiting':
      return screen(view, `${label}<h1>You're in from the next round</h1><p>This round had already started when you arrived.</p>`);
    case 'offer':
      return screen(view, `${label}<h1>How much of the prize will you offer?</h1>
        <p>You won it with ${partner}. If they reject your offer, neither of you gets anything.</p>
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
      return screen(view, `${label}<h1>Wait for your offer</h1><p>You won ${money(pot)} with ${partner}. They're deciding how much of it to offer you.</p>`);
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
  return `<li class="${price !== null ? 'traded' : open ? 'open' : ''}"${open ? ' aria-current="true"' : ''}><span>Hoodie ${i + 1} ${buying ? 'worth' : 'costs'}</span>
    <b>${money(limit)}</b><span>${result}</span></li>`;
}).join('');

function showAuction(view) {
  const { game } = view;
  const { round, side, units, traded, profit } = game;
  const buying = side === 'buyer';
  const label = `<p class="label">Double auction · Period ${round} of ${game.planned}</p>`;
  if (game.phase === 'intro') {
    return screen(view, `<p class="label">Double auction</p><h1>The Ivey hoodie market</h1>
      <ol class="rules"><li>You'll buy or sell up to three Ivey hoodies each period, one at a time.</li>
      <li>Buyers earn what a hoodie is worth to them minus the price. Sellers earn the price minus what the hoodie costs them.</li>
      <li>Name your own price, or take the best price on offer. You don't have to trade every hoodie.</li></ol>
      <p>There ${game.planned === 1 ? 'is 1 period' : `are ${game.planned} periods`}. Waiting for the market to open.</p>`);
  }
  const list = `<ol class="units ${side}" id="units">${game.state === 'waiting' ? '' : unitList(game, buying)}</ol>`;
  switch (game.state) {
    case 'waiting':
      return screen(view, `${label}<h1>You're in from the next period</h1><p>The market will open again soon.</p>`);
    case 'done':
      return screen(view, `${label}<h1>You ${buying ? 'bought' : 'sold'} all three hoodies</h1><p>You earned <b>${money(profit)}</b> this period.</p>${list}`);
    case 'closed':
      return screen(view, `${label}<h1>You earned ${money(profit)}</h1>
        <p>You ${buying ? 'bought' : 'sold'} ${traded} of your ${units.length} hoodies this period.</p>${list}`);
    default:
  }
  const unit = traded + 1;
  const { limit } = units[traded];
  // The buttons read the unit from the form, so each order applies to the unit that was on the screen.
  screen(view, `<div class="market-head">${label}<b class="clock" data-fill="clock"></b></div>
    <h1 class="visually-hidden">Trade now</h1><p class="note">You're a <b>${side}</b>. You've earned <b data-fill="profit"></b> this period.</p>${list}
    <button class="button take" id="take"></button>
    <form><label for="price">Or name your price for hoodie <span data-fill="unit"></span></label>
    <div class="price-row"><span aria-hidden="true">$</span><input id="price" type="text" inputmode="numeric" pattern="[0-9]{1,3}" maxlength="3" autocomplete="off" required title="A whole number of dollars">
    <button class="button secondary">${buying ? 'Bid' : 'Ask'}</button></div></form>
    ${status}
    <p class="mine" hidden>Your ${buying ? 'bid' : 'ask'} of <b data-fill="mine"></b> is waiting. <button type="button" class="link" id="cancel">Withdraw it</button></p>
    <dl class="book"><div><dt>Best bid</dt><dd data-fill="bid"></dd></div><div><dt>Best ask</dt><dd data-fill="ask"></dd></div></dl>
    <div class="price-chart" id="prices"></div>`, (app) => {
    const form = app.querySelector('form');
    const price = app.querySelector('#price');
    const take = app.querySelector('#take');
    const shown = () => ({ round, unit: Number(form.dataset.unit) });
    take.addEventListener('click', () => act(take, { type: 'take', price: Number(take.dataset.price), ...shown() }));
    app.querySelector('#cancel').addEventListener('click', (event) => act(event.currentTarget, { type: 'cancel', ...shown() }));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      // A price that loses money is allowed, but has to be sent twice.
      const amount = Number(price.value);
      const loss = Number(form.dataset.limit) - amount;
      const losing = buying ? loss < 0 : loss > 0;
      if (losing && form.dataset.confirmed !== price.value) {
        form.dataset.confirmed = price.value;
        app.querySelector('[data-status]').textContent = `You'd lose ${money(Math.abs(loss))} on this hoodie. Press ${buying ? 'Bid' : 'Ask'} again if you mean it.`;
        return;
      }
      submit(form, async () => {
        await send({ type: 'order', price: amount, loss: losing, ...shown() });
        price.value = '';
        delete form.dataset.confirmed;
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
    form.dataset.limit = limit;
    delete form.dataset.confirmed;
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
  });
  document.querySelector('#prices').innerHTML = priceChart(game.prices, game.own);
}

const fractionText = { '1/2': 'half', '2/3': 'two-thirds', '4/3': 'four-thirds' };

function showGuess(view) {
  const { game } = view;
  const { fraction, prize, round, number, last } = game;
  const label = `<p class="label">Guess ${fraction} of the average · Round ${round} of ${game.planned}</p>`;
  if (game.phase === 'intro') {
    return screen(view, `<p class="label">Guess ${fraction} of the average</p><h1>The whole class is being cold-called</h1>
      <ol class="rules"><li>Everyone picks a whole number from 0 to 100 at the same time.</li>
      <li>Whoever is closest to ${fractionText[fraction]} of the class average wins ${money(prize)}. Ties split it.</li></ol>
      <p>There ${game.planned === 1 ? 'is 1 round' : `are ${game.planned} rounds`}. Waiting for the first to start.</p>`);
  }
  switch (game.state) {
    case 'waiting':
      return screen(view, `${label}<h1>You're in from the next round</h1><p>This round had already ended when you arrived.</p>`);
    case 'guess':
      return screen(view, `${label}<h1>Pick a number from 0 to 100</h1>
        <p>The closest to ${fractionText[fraction]} of the class average wins ${money(prize)}.</p>${last === null ? '' : `<p>Last round's average was <b>${last.toFixed(1)}</b>.</p>`}
        <form><label class="visually-hidden" for="number">Your number</label>
        <input id="number" class="number-input" type="text" inputmode="numeric" pattern="[0-9]{1,2}|100" maxlength="3" autocomplete="off" required title="A whole number from 0 to 100">
        ${status}<button class="button">Lock it in</button></form>`, (app) => {
        const form = app.querySelector('form');
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          act(form, { type: 'guess', number: Number(app.querySelector('#number').value), round });
        });
      });
    case 'done':
      return screen(view, `${label}<h1>You picked ${number}</h1><p>Waiting for the rest of the class.</p>`);
    default: {
      if (game.average === null) return screen(view, `${label}<h1>Nobody picked a number</h1>`);
      const heading = game.payoff ? `You won ${money(game.payoff)}` : number === null ? "You didn't pick a number" : 'Not this time';
      return screen(view, `${label}<h1>${heading}</h1>
        <dl class="facts"><div><dt>You picked</dt><dd>${number ?? '–'}</dd></div><div><dt>Class average</dt><dd>${game.average.toFixed(1)}</dd></div>
        <div><dt>${fraction} of it</dt><dd>${game.target.toFixed(1)}</dd></div></dl>${game.payoff && game.winners > 1 ? `<p>${game.winners} of you tied and split the prize.</p>` : ''}`);
    }
  }
}

function showStock(view) {
  const { game } = view;
  const { round, terms, shares, total } = game;
  const [low, high] = terms.dividends;
  const label = `<p class="label">Stock X · Period ${round} of ${terms.horizon}</p>`;
  if (game.phase === 'intro') {
    return screen(view, `<p class="label">Stock X</p><h1>Trade shares in a classmate's start-up</h1>
      <ol class="rules"><li>You start with ${terms.shares} shares and ${cents(terms.cash)} in cash. Buy and sell one share at a time.</li>
      <li>After each period, every share pays its owner ${cents(low)} or ${cents(high)}, decided by a coin flip.</li>
      <li>The company winds up after ${plural(terms.horizon, 'dividend')}. Its shares are then worth $0.</li>
      <li>Whoever has the most cash at the end wins.</li></ol><p>Waiting for the market to open.</p>`);
  }
  if (game.state === 'waiting') return screen(view, `${label}<h1>You're in from the next period</h1><p>The market will open again soon.</p>`);
  if (game.state === 'closed') {
    return screen(view, `${label}<h1>Each share paid ${cents(game.dividend)}</h1><p>Your ${plural(shares, 'share')} paid you <b>${cents(game.received)}</b>.</p>
      ${game.complete ? `<p>You finished with <b>${cents(total)}</b>, number ${game.rank} of ${game.traders} in the class.</p>`
        : `<p>You have <b>${cents(total)}</b> in cash and ${plural(shares, 'share')}. ${plural(terms.horizon - round, 'dividend')} to go.</p>`}`);
  }
  screen(view, `<div class="market-head">${label}<b class="clock" data-fill="clock"></b></div><h1 class="visually-hidden">Trade now</h1>
    <dl class="book"><div><dt>Your shares</dt><dd data-fill="shares"></dd></div><div><dt>Your cash</dt><dd data-fill="total"></dd></div></dl>
    <div class="trade-pair"><button class="button take" id="buy"></button><button class="button take" id="sell"></button></div>
    <form><label for="price">Or name your price for one share</label>
    <div class="price-row two"><span aria-hidden="true">$</span><input id="price" type="text" inputmode="decimal" pattern="[0-9]{1,3}([.][0-9]{1,2})?" maxlength="6" autocomplete="off" required title="A price such as 4.50">
    <button class="button secondary" value="bid">Bid</button><button class="button secondary" value="ask">Ask</button></div></form>
    ${status}
    <p class="mine" id="my-bid" hidden>Your bid of <b data-fill="myBid"></b> is waiting. <button type="button" class="link" data-cancel="cancel-bid">Withdraw it</button></p>
    <p class="mine" id="my-ask" hidden>Your ask of <b data-fill="myAsk"></b> is waiting. <button type="button" class="link" data-cancel="cancel-ask">Withdraw it</button></p>
    <div class="price-chart" id="prices"></div>
    <p class="note">${plural(terms.horizon - round + 1, 'dividend')} of ${cents(low)} or ${cents(high)} still to come, including this period's.</p>`, (app) => {
    const form = app.querySelector('form');
    const price = app.querySelector('#price');
    for (const type of ['buy', 'sell']) {
      const button = app.querySelector(`#${type}`);
      button.addEventListener('click', () => act(button, { type, price: Number(button.dataset.price), round }));
    }
    for (const button of app.querySelectorAll('[data-cancel]')) {
      button.addEventListener('click', () => act(button, { type: button.dataset.cancel, round }));
    }
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const type = event.submitter?.value ?? 'bid';
      submit(form, async () => {
        await send({ type, price: Math.round(Number(price.value) * 100), round });
        price.value = '';
      });
    });
  });
  const offers = [['buy', 'Buy', game.ask, 'asks', game.ask !== null && game.ask !== game.myAsk && game.ask <= total], ['sell', 'Sell', game.bid, 'bids', game.bid !== null && game.bid !== game.myBid && shares > 0]];
  for (const [id, verb, price, orders, usable] of offers) {
    const button = document.querySelector(`#${id}`);
    button.disabled = !usable;
    button.dataset.price = price === null ? '' : Math.round(price * 100);
    button.textContent = price === null ? `No ${orders} yet` : `${verb} at ${cents(price)}`;
  }
  document.querySelector('#my-bid').hidden = game.myBid === null;
  document.querySelector('#my-ask').hidden = game.myAsk === null;
  document.querySelector('#prices').innerHTML = priceChart(game.prices, game.own, cents);
  fill({ shares, myBid: cents(game.myBid), myAsk: cents(game.myAsk) });
}

const screens = { ultimatum: showUltimatum, auction: showAuction, guess: showGuess, stock: showStock, ...decisionScreens({ screen, act }) };

if (!code) showCodeForm();
else {
  token = recall();
  if (token) play();
  else showJoinForm();
}
