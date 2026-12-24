import qrcode from '../vendor/qrcode.mjs';
import { api, cents, escapeHtml, fill, follow, money, mount, plural, setClock, submit } from '../shared.js';
import { averagesChart, guessesChart, legend, marketChart, offersChart, predictedPrice, tradesAbove, tradesChart } from './charts.js';

const code = location.hash.slice(1).toUpperCase();
const status = '<p class="status" data-status role="alert"></p>';
const joinUrl = new URL(`../#${code}`, location.href).href;
const joinAddress = joinUrl.replace(/^https?:\/\//, '').replace(/\/#.*$/, '');
let auth;
let googleAuth;
let latest;

addEventListener('hashchange', () => location.reload());

const getToken = async () => auth?.currentUser?.getIdToken();
const request = async (path, options) => api(path, { ...options, token: await getToken() });
const act = (control, body) => submit(control, () => request(`/rooms/${code}/host`, { method: 'POST', body }));

function qr() {
  const symbol = qrcode(0, 'M');
  symbol.addData(joinUrl);
  symbol.make();
  return symbol.createSvgTag({ scalable: true, margin: 4 });
}

function showSignIn(message = '') {
  mount(`sign-in/${message}`, `<section class="narrow"><h1>Run a classroom game</h1><p>Sign in with the account that runs your meeting polls.</p>
    <p class="status" data-status role="alert">${escapeHtml(message)}</p><button class="button" id="sign-in">Sign in with Google</button></section>`, (app) => {
    const button = app.querySelector('#sign-in');
    button.addEventListener('click', () => submit(button, async () => {
      try {
        await googleAuth.signInWithPopup(auth, new googleAuth.GoogleAuthProvider());
      } catch (error) {
        throw new Error("Couldn't sign in. Allow pop-ups for this site and try again.", { cause: error });
      }
    }));
  });
}

function showStart(message = '') {
  setClock();
  mount(`start/${message}`, `<section class="narrow"><h1>Run a classroom game</h1>
    <p>Open a room, put the QR code on the screen, and your students join from their phones. They don't need accounts.</p>
    <p class="status" data-status role="alert">${escapeHtml(message)}</p>
    <div class="actions"><button class="button" id="open">Open a room</button>${auth ? '<button class="link" id="sign-out">Sign out</button>' : ''}</div></section>`, (app) => {
    const button = app.querySelector('#open');
    button.addEventListener('click', () => submit(button, async () => {
      location.hash = (await request('/rooms', { method: 'POST' })).code;
    }));
    app.querySelector('#sign-out')?.addEventListener('click', () => googleAuth.signOut(auth));
  });
}

// ---------- Frame shared by every screen in a room ----------

function screen(key, content, setup) {
  mount(key, `<header class="host-bar"><p>Room <b>${code}</b></p><p><span data-fill="online"></span> here</p>
    <button class="link" id="show-qr">Show QR code</button><button class="link" id="close-room">Close room</button></header>
    <section class="host">${content}</section>
    <dialog id="qr-dialog"><h2>Join at ${escapeHtml(joinAddress)}</h2><div class="qr">${qr()}</div><p class="room-code">${code}</p><form method="dialog"><button class="button">Done</button></form></dialog>
    <dialog id="close-dialog"><h2>Close this room?</h2><p>Everyone is disconnected, and the room's nicknames and results are deleted. Download any data you want first.</p>
    <form method="dialog"><button class="button" id="confirm-close">Close room</button><button class="button secondary">Keep it open</button></form></dialog>`, (app) => {
    app.querySelector('#show-qr').addEventListener('click', () => app.querySelector('#qr-dialog').showModal());
    app.querySelector('#close-room').addEventListener('click', () => app.querySelector('#close-dialog').showModal());
    app.querySelector('#confirm-close').addEventListener('click', (event) => submit(event.currentTarget, () => request(`/rooms/${code}/host`, { method: 'DELETE' })));
    for (const button of app.querySelectorAll('[data-act]')) {
      button.addEventListener('click', () => act(button, { type: button.dataset.act }));
    }
    app.querySelector('#download')?.addEventListener('click', () => download(latest.game || latest.previous));
    setup?.(app);
  });
  fill({ online: plural(latest.players.filter((player) => player.online).length, 'player') });
}

const actionButton = (type, label, kind = '') => `<button class="button ${kind}" data-act="${type}">${label}</button>`;
// Between rounds the screen says only what comes next, so results don't influence later rounds.
function showBreak({ type, round, planned, nextIn }, name, noun, news = '') {
  const counting = nextIn !== null;
  screen(`${type}/break/${round}/${counting}`, `<p class="label">${name}</p><h1>${noun} ${round} of ${planned} is done</h1>${news}
    <p class="next">${counting ? `${noun} ${round + 1} starts in <b data-fill="clock"></b>` : `${noun} ${round + 1} starts when you're ready.`}</p>
    ${status}<div class="actions">${actionButton('begin', counting ? 'Start now' : `Start ${noun.toLowerCase()} ${round + 1}`)}
    ${counting ? actionButton('hold', 'Hold here', 'secondary') : ''}${actionButton('stop', 'Stop here and show results', 'secondary')}</div>`);
}
const resultActions = ({ revealed }, noun, another = true) => `${status}<div class="actions">${revealed ? '' : actionButton('reveal', 'Show the prediction')}
  ${actionButton('finish', 'Finish game', revealed ? '' : 'secondary')}${downloadButton}${another ? actionButton('begin', `Play another ${noun}`, 'secondary') : ''}</div>`;
const downloadButton = '<button class="button secondary" id="download">Download data (CSV)</button>';

function show(view) {
  latest = view;
  if (!view.game) showLobby(view);
  else screens[view.game.type](view.game);
  setClock(view.game?.remaining ?? view.game?.nextIn ?? undefined);
}

function showLobby({ players, previous }) {
  const bots = players.filter((player) => player.bot).length;
  screen(`lobby/${Boolean(previous)}/${Boolean(bots)}`, `<h1 class="visually-hidden">Room ${code}</h1><div class="lobby">
    <div class="join"><div class="qr">${qr()}</div><p>Scan to join, or go to<br><b>${escapeHtml(joinAddress)}</b> and enter</p><p class="room-code">${code}</p></div>
    <div><h2><span data-fill="joined"></span> joined</h2><ul class="names" id="names" aria-label="Players"></ul>
    <h2>Choose a game</h2><div class="game-cards">
    <form data-game="ultimatum"><h3>Ultimatum game</h3><p>Two classmates split a case competition prize. One makes an offer, and the other accepts it or leaves them both with nothing.</p>
      <label>Prize <select name="pot"><option value="10">$10</option><option value="20">$20</option><option value="100" selected>$100</option></select></label>
      <label>Rounds <input name="rounds" type="number" min="1" max="20" value="4" required></label>
      <button class="button">Choose</button></form>
    <form data-game="auction"><h3>Double auction</h3><p>Buyers and sellers trade up to three Ivey hoodies each, and prices settle over a few periods.</p>
      <label>Each period <select name="seconds"><option value="60">1 minute</option><option value="120">2 minutes</option><option value="180" selected>3 minutes</option><option value="240">4 minutes</option><option value="300">5 minutes</option></select></label>
      <label>Periods <input name="rounds" type="number" min="1" max="20" value="5" required></label>
      <button class="button">Choose</button></form>
    <form data-game="guess"><h3>Guess 2/3 of the average</h3><p>Everyone picks a number from 0 to 100. The closest to the target wins.</p>
      <label>Target <select name="fraction"><option value="1/2">1/2 of average</option><option value="2/3" selected>2/3 of average</option><option value="4/3">4/3 of average</option></select></label>
      <label>Rounds <input name="rounds" type="number" min="1" max="20" value="3" required></label>
      <button class="button">Choose</button></form>
    <form data-game="stock"><h3>Stock X</h3><p>Shares in a classmate's start-up pay a dividend each period and end up worth nothing. Watch for a bubble.</p>
      <label>Each period <select name="seconds"><option value="30">30 seconds</option><option value="50" selected>50 seconds</option><option value="60">1 minute</option><option value="90">1.5 minutes</option><option value="120">2 minutes</option></select></label>
      <label>Periods <input name="rounds" type="number" min="1" max="20" value="10" required></label>
      <button class="button">Choose</button></form></div>
    ${status}${previous ? `<p>Results from the last game are kept until the next one ends. ${downloadButton}</p>` : ''}
    <details ${bots ? 'open' : ''}><summary>Try it without a class</summary><form id="bots"><label>Simulated players <input name="count" type="number" min="1" max="70" value="20" required></label>
      <button class="button secondary">Add</button>${bots ? actionButton('remove-bots', 'Remove all', 'secondary') : ''}</form></details></div></div>`, (app) => {
    for (const form of app.querySelectorAll('[data-game]')) {
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const settings = Object.fromEntries([...new FormData(form)].map(([name, value]) => [name, name === 'fraction' ? value : Number(value)]));
        act(form, { type: 'choose', game: form.dataset.game, ...settings });
      });
    }
    const adder = app.querySelector('#bots');
    adder.addEventListener('submit', (event) => {
      event.preventDefault();
      act(adder, { type: 'add-bots', count: Number(adder.elements.count.value) });
    });
    app.querySelector('#names').addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (button) act(button, { type: 'remove', id: button.dataset.id });
    });
  });
  fill({ joined: plural(players.length, 'player') });
  const people = players.filter((player) => !player.bot);
  document.querySelector('#names').innerHTML = people.map(({ id, name, online }) => `<li class="${online ? '' : 'away'}">${escapeHtml(name)}
    <button data-id="${id}" aria-label="Remove ${escapeHtml(name)}" title="Remove">×</button></li>`).join('') +
    (bots ? `<li>${plural(bots, 'simulated player')}</li>` : '');
}

const tiles = (items) => `<dl class="tiles">${items.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
const table = (heads, rows) => `<details><summary>Show as a table</summary><div class="scroll"><table><thead><tr>${heads.map((head) => `<th scope="col">${head}</th>`).join('')}</tr></thead>
  <tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
const percent = (value) => (value === null ? '–' : `${Math.round(value * 100)}%`);
const average = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
const simulatedNote = '<p class="note">Includes simulated players.</p>';

// ---------- Ultimatum game ----------

function offerStats(pairs) {
  const done = pairs.filter((pair) => pair.accepted !== null);
  return {
    done, average: average(done.map((pair) => pair.offer)),
    averageAccepted: average(done.filter((pair) => pair.accepted).map((pair) => pair.offer)),
    averageRejected: average(done.filter((pair) => !pair.accepted).map((pair) => pair.offer)),
    rejected: done.length ? done.filter((pair) => !pair.accepted).length / done.length : null,
  };
}

function showUltimatum(game) {
  const { phase, pot, step, round, revealed } = game;
  if (phase === 'intro') {
    return screen('ultimatum/intro', `<h1>Ultimatum game</h1><ol class="rules">
      <li>You and a random classmate won a ${money(pot)} case competition prize. One of you proposes how to split it.</li>
      <li>If the other accepts, you both get paid. If they reject it, the prize is withdrawn and you both get nothing.</li><li>Each round brings a new classmate, and you take turns proposing.</li></ol>
      ${status}<div class="actions">${actionButton('begin', 'Start round 1')}${actionButton('finish', 'Back', 'secondary')}</div>`);
  }
  if (phase === 'playing') {
    screen(`ultimatum/playing/${round}`, `<p class="label">Ultimatum game · Round ${round} of ${game.planned}</p><h1>Decide on your phone</h1>
      <div class="progress"><p><b data-fill="offered"></b><span>offers made</span></p><p><b data-fill="done"></b><span>answers given</span></p></div>
      ${status}<div class="actions">${actionButton('end', 'End round now', 'secondary')}</div><p class="note">The round ends when every pair has finished. If you end it sooner, unfinished pairs are left out.</p>`);
    return fill({ offered: `${game.offered} of ${game.pairs}`, done: `${game.done} of ${game.pairs}` });
  }
  if (!game.complete) return showBreak(game, 'Ultimatum game', 'Round');
  screen(`ultimatum/results/${round}/${revealed}`, `<p class="label">Ultimatum game · ${plural(round, 'round')}</p><h1>What did people offer?</h1>
    ${round > 1 ? `<div class="actions" role="group" aria-label="Rounds shown"><button class="button secondary" data-scope="all" aria-pressed="true">All rounds</button>
    ${game.rounds.map((_, i) => `<button class="button secondary" data-scope="${i}" aria-pressed="false">${i + 1}</button>`).join('')}</div>` : ''}<div id="results"></div>
    ${revealed ? `<p class="prediction"><b>If players only cared about money:</b> responders would accept any offer above $0, so proposers would offer ${money(step)} or less.</p>` : ''}
    ${resultActions(game, 'round')}`, (app) => {
    const draw = (pairs) => {
      const { done, average: mean, averageAccepted, averageRejected, rejected } = offerStats(pairs);
      app.querySelector('#results').innerHTML = done.length
        ? `${tiles([['Average offer', money(mean)], ['Share of the prize', percent(mean / pot)], ['Rejected', percent(rejected)],
          ['Average accepted', money(averageAccepted)], ['Average rejected', money(averageRejected)], ['Pairs', done.length]])}
          ${legend([['accepted', 'Accepted'], ['rejected', 'Rejected']])}${offersChart(done, game)}
          ${done.some((pair) => pair.simulated) ? simulatedNote : ''}
          ${table(['Round', 'Pairs', 'Average offer', 'Average accepted', 'Average rejected', 'Rejected'], game.rounds.map((pairs, i) => {
            const stats = offerStats(pairs);
            return [i + 1, stats.done.length, money(stats.average), money(stats.averageAccepted), money(stats.averageRejected), percent(stats.rejected)];
          }))}`
        : '<p>No pairs of players finished.</p>';
    };
    for (const button of app.querySelectorAll('[data-scope]')) {
      button.addEventListener('click', () => {
        for (const other of app.querySelectorAll('[data-scope]')) other.setAttribute('aria-pressed', other === button);
        draw(button.dataset.scope === 'all' ? game.rounds.flat() : game.rounds[button.dataset.scope]);
      });
    }
    draw(game.rounds.flat());
  });
}

// ---------- Double auction ----------

const gains = ({ trades }, side) => trades.reduce((sum, t) => sum + (side === 'buyer' ? t.value - t.price : t.price - t.cost), 0);

function showAuction(game) {
  const { phase, round, periods, revealed } = game;
  if (phase === 'intro') {
    return screen('auction/intro', `<h1>The Ivey hoodie market</h1><ol class="rules">
      <li>Your phone makes you a buyer or a seller, with up to three Ivey hoodies to trade each period, one at a time.</li>
      <li>Buyers earn what a hoodie is worth to them minus the price. Sellers earn the price minus what the hoodie costs them.</li>
      <li>Name a price, or take the best price on offer. You don't have to trade every hoodie.</li><li>Keep your values or costs to yourself.</li></ol>
      ${status}<div class="actions">${actionButton('begin', 'Open the market')}${actionButton('finish', 'Back', 'secondary')}</div>`);
  }
  if (phase === 'playing') {
    screen(`auction/playing/${round}`, `<div class="market-head"><div><p class="label">Double auction · Period ${round} of ${game.planned}</p><h1>The market is open</h1></div><b class="clock" data-fill="clock"></b></div>
      ${tiles([['Best bid', '<span data-fill="bid"></span>'], ['Best ask', '<span data-fill="ask"></span>'], ['Trades', '<span data-fill="trades"></span>'], ['Buyers and sellers', '<span data-fill="sides"></span>']])}
      <div id="chart"></div>${status}<div class="actions">${actionButton('end', 'End period now', 'secondary')}</div>`);
    fill({ bid: money(game.bid), ask: money(game.ask), trades: periods.at(-1).trades.length, sides: `${game.buyers} and ${game.sellers}` });
    document.querySelector('#chart').innerHTML = tradesChart(game);
    return undefined;
  }
  if (!game.complete) return showBreak(game, 'Double auction', 'Period');
  const period = periods.at(-1);
  const { prediction } = period;
  screen(`auction/results/${round}/${revealed}`, `<p class="label">Double auction · ${plural(round, 'period')}</p><h1>Where did prices settle?</h1>
    ${round > 1 ? `<h2>Period ${round}</h2>` : ''}${tiles([
      ['Average price', money(period.average)], ...(revealed ? [['Predicted price', prediction.quantity ? predictedPrice(prediction) : 'No trade']] : []),
      ['Trades', period.trades.length], ...(revealed ? [['Predicted trades', prediction.quantity], ['Gains captured', percent(period.efficiency)],
        ['Buyers earned', money(gains(period, 'buyer'))], ['Sellers earned', money(gains(period, 'seller'))]] : []),
    ])}
    ${revealed ? legend([['trade', 'Trade'], ['reference', 'Predicted price']]) : ''}${tradesChart(game)}
    ${revealed ? `<h2>The market behind the phones</h2>${legend([['demand', 'Demand (buyers’ values)'], ['supply', 'Supply (sellers’ costs)'], ['reference', 'Prediction']])}${marketChart(period)}` : ''}
    ${periods.some((p) => p.simulated) ? simulatedNote : ''}
    ${table(['Period', 'Trades', 'Average price', ...(revealed ? ['Predicted trades', 'Predicted price', 'Gains captured', 'Buyers earned', 'Sellers earned'] : [])], periods.map((p, i) => [
      i + 1, p.trades.length, money(p.average),
      ...(revealed ? [p.prediction.quantity, p.prediction.quantity ? predictedPrice(p.prediction) : '–', percent(p.efficiency), money(gains(p, 'buyer')), money(gains(p, 'seller'))] : []),
    ]))}
    ${resultActions(game, 'period')}`);
}

// ---------- Guess a fraction of the average ----------

const fixed = (value) => (value === null ? '–' : value.toFixed(1));

function showGuess(game) {
  const { phase, fraction, prize, round, revealed, rounds, multiplier } = game;
  const name = `Guess ${fraction} of the average`;
  if (phase === 'intro') {
    return screen('guess/intro', `<h1>${name}</h1><ol class="rules">
      <li>The whole class is being cold-called. Everyone picks a whole number from 0 to 100.</li>
      <li>Whoever is closest to ${fraction} of the class average wins ${money(prize)}. Ties split it.</li>
      <li>For example, if the average is 60, the target is ${60 * { '1/2': 1 / 2, '2/3': 2 / 3, '4/3': 4 / 3 }[fraction]}.</li><li>Don't share your number.</li></ol>
      ${status}<div class="actions">${actionButton('begin', 'Start round 1')}${actionButton('finish', 'Back', 'secondary')}</div>`);
  }
  if (phase === 'playing') {
    screen(`guess/playing/${round}`, `<p class="label">${name} · Round ${round} of ${game.planned}</p><h1>Pick a number from 0 to 100</h1>
      <div class="progress"><p><b data-fill="done"></b><span>numbers in</span></p></div>
      ${status}<div class="actions">${actionButton('end', 'End round now', 'secondary')}</div><p class="note">The round ends when everyone has picked.</p>`);
    return fill({ done: `${game.done} of ${game.players}` });
  }
  if (!game.complete) return showBreak(game, name, 'Round');
  const prediction = multiplier > 1 ? 100 : 0;
  screen(`guess/results/${round}/${revealed}`, `<p class="label">${name} · ${plural(round, 'round')}</p><h1>What did people pick?</h1>
    ${round > 1 ? `<div class="actions" role="group" aria-label="Round shown">${rounds.map((_, i) => `<button class="button secondary" data-scope="${i}" aria-pressed="${!i}">Round ${i + 1}</button>`).join('')}</div>` : ''}<div id="results"></div>
    ${round > 1 ? `<h2>The average in each round</h2>${revealed ? legend([['trade', 'Class average'], ['reference', 'Prediction']]) : ''}${averagesChart(rounds, revealed ? prediction : null)}` : ''}
    ${revealed ? `<p class="prediction"><b>If everyone expects everyone else to think it all the way through:</b> each guess is ${multiplier > 1 ? 'raised' : 'cut'} to ${fraction} of the last one, again and again, until everyone picks ${prediction}.</p>` : ''}
    ${rounds.some(({ guesses }) => guesses.some((guess) => guess.simulated)) ? simulatedNote : ''}
    ${table(['Round', 'Players', 'Average', 'Target', 'Closest'], rounds.map(({ guesses, average: mean, target }, i) => [
      i + 1, guesses.length, fixed(mean), fixed(target), closest(guesses),
    ]))}
    ${resultActions(game, 'round')}`, (app) => {
    const draw = (shown) => {
      const { guesses, average: mean, target } = shown;
      app.querySelector('#results').innerHTML = guesses.length
        ? `${tiles([['Average', fixed(mean)], [`Target (${fraction} of it)`, fixed(target)], ['Closest', closest(guesses)], ['Players', guesses.length]])}
          ${legend([['accepted', 'Players'], ['reference', 'Average'], ...(target <= 100 ? [['target', 'Target']] : [])])}${guessesChart(shown)}`
        : '<p>Nobody picked a number.</p>';
    };
    for (const button of app.querySelectorAll('[data-scope]')) {
      button.addEventListener('click', () => {
        for (const other of app.querySelectorAll('[data-scope]')) other.setAttribute('aria-pressed', other === button);
        draw(rounds[button.dataset.scope]);
      });
    }
    draw(rounds[0]);
  });
}

function closest(guesses) {
  const winners = guesses.filter((guess) => guess.won);
  if (!winners.length) return '–';
  const numbers = [...new Set(winners.map((guess) => guess.number))].join(' and ');
  return `${numbers} (${winners.length > 2 ? plural(winners.length, 'player') : winners.map((guess) => escapeHtml(guess.name)).join(' and ')})`;
}

// ---------- Stock X ----------

function showStock(game) {
  const { phase, round, periods, revealed, terms, traders } = game;
  const [low, high] = terms.dividends;
  if (phase === 'intro') {
    return screen('stock/intro', `<h1>Stock X</h1><ol class="rules">
      <li>Stock X is a classmate's start-up. You begin with ${terms.shares} shares and ${cents(terms.cash)} in cash.</li>
      <li>Buy and sell one share at a time. You can only spend cash you have and sell shares you have.</li>
      <li>After each period, every share pays its owner ${cents(low)} or ${cents(high)}, decided by a coin flip.</li>
      <li>The company winds up after ${plural(terms.horizon, 'dividend')}. Its shares are then worth $0.</li><li>Whoever has the most cash at the end wins.</li></ol>
      ${status}<div class="actions">${actionButton('begin', 'Open the market')}${actionButton('finish', 'Back', 'secondary')}</div>`);
  }
  if (phase === 'playing') {
    screen(`stock/playing/${round}`, `<div class="market-head"><div><p class="label">Stock X · Period ${round} of ${game.planned}</p><h1>The market is open</h1></div><b class="clock" data-fill="clock"></b></div>
      ${tiles([['Best bid', '<span data-fill="bid"></span>'], ['Best ask', '<span data-fill="ask"></span>'], ['Trades', '<span data-fill="trades"></span>'], ['Dividends to come', terms.horizon - round + 1]])}
      <div id="chart"></div>${status}<div class="actions">${actionButton('end', 'End period now', 'secondary')}</div>`);
    fill({ bid: cents(game.bid), ask: cents(game.ask), trades: periods.at(-1).trades.length });
    document.querySelector('#chart').innerHTML = tradesChart(game);
    return undefined;
  }
  if (!game.complete) return showBreak(game, 'Stock X', 'Period', `<p class="next">Each share paid <b>${cents(game.dividend)}</b>.</p>`);
  const traded = periods.filter((p) => p.average !== null);
  const peak = traded.reduce((best, p) => (best && best.average >= p.average ? best : p), null);
  screen(`stock/results/${round}/${revealed}`, `<p class="label">Stock X · ${plural(round, 'period')}</p><h1>Was there a bubble?</h1>
    ${tiles([['Highest average price', peak ? `${cents(peak.average)} in period ${peak.number}` : '–'], ...(revealed && peak ? [['Worth then, on average', cents(peak.value)]] : []),
      ['Trades', periods.reduce((sum, p) => sum + p.trades.length, 0)], ['Dividends paid per share', cents(periods.reduce((sum, p) => sum + p.dividend, 0))]])}
    ${revealed ? legend([['trade', 'Trade'], ['value', 'Expected value of a share'], ['bound', 'Most and least it could still pay']]) : ''}${tradesChart(game)}${tradesAbove(game)}
    ${revealed ? `<p class="prediction"><b>What a share is worth:</b> each dividend averages ${cents((low + high) / 2)}, so a share starts out worth ${cents(periods[0].value)} and loses ${cents((low + high) / 2)} every period. Paying more only makes sense if someone else will pay even more.</p>` : ''}
    ${round < terms.horizon ? `<p class="note">The market stopped before ${plural(terms.horizon - round, 'dividend')} had been paid.</p>` : ''}
    <h2>Most cash at the end</h2><ol class="ranking">${traders.slice(0, 5).map(({ name, cash }) => `<li>${escapeHtml(name)} <b>${cents(cash)}</b></li>`).join('')}</ol>
    ${game.simulated ? simulatedNote : ''}
    ${table(['Period', 'Trades', 'Average price', 'Dividend', ...(revealed ? ['Expected value', 'Least', 'Most'] : [])], periods.map((p) => [
      p.number, p.trades.length, cents(p.average), cents(p.dividend), ...(revealed ? [cents(p.value), cents(p.least), cents(p.most)] : []),
    ]))}
    ${resultActions(game, 'period', round < terms.horizon)}`);
}

const screens = { ultimatum: showUltimatum, auction: showAuction, guess: showGuess, stock: showStock };

// ---------- Data download ----------

const tables = {
  ultimatum: (game) => [['round', 'proposer', 'responder', 'pot', 'offer', 'accepted', 'simulated'],
    ...game.rounds.flatMap((pairs, i) => pairs.map((p) => [i + 1, p.proposer, p.responder, game.pot, p.offer, p.accepted, p.simulated]))],
  auction: (game) => [['period', 'trade', 'seconds', 'price', 'buyer', 'buyer_value', 'seller', 'seller_cost'],
    ...game.periods.flatMap((p, i) => p.trades.map((t, j) => [i + 1, j + 1, (t.at / 1000).toFixed(1), t.price, t.buyer, t.value, t.seller, t.cost]))],
  guess: (game) => [['round', 'player', 'number', 'average', 'target', 'won', 'simulated'],
    ...game.rounds.flatMap(({ guesses, average: mean, target }, i) => guesses.map((g) => [i + 1, g.name, g.number, fixed(mean), fixed(target), g.won, g.simulated]))],
  stock: (game) => [['period', 'trade', 'seconds', 'price', 'buyer', 'seller', 'dividend'],
    ...game.periods.flatMap((p) => p.trades.map((t, j) => [p.number, j + 1, (t.at / 1000).toFixed(1), t.price, t.buyer, t.seller, p.dividend]))],
};

function download(game) {
  const rows = tables[game.type](game);
  // A leading apostrophe stops spreadsheets from running a nickname as a formula.
  const cell = (value) => `"${String(value ?? '').replace(/^[=+\-@]/, "'$&").replaceAll('"', '""')}"`;
  const url = URL.createObjectURL(new Blob([`\ufeff${rows.map((row) => row.map(cell).join(',')).join('\r\n')}`], { type: 'text/csv' }));
  const anchor = Object.assign(document.createElement('a'), { href: url, download: `${game.type}-${code}.csv` });
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Chart tooltips ----------

const tip = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'tip', hidden: true }));
document.addEventListener('pointermove', (event) => {
  const mark = event.target.closest?.('[data-tip]');
  tip.hidden = !mark;
  if (!mark) return;
  tip.textContent = mark.dataset.tip;
  tip.style.left = `${Math.min(event.clientX + 14, innerWidth - tip.offsetWidth - 8)}px`;
  tip.style.top = `${event.clientY - 40}px`;
});

let following = false;
function enter() {
  if (!code) return showStart();
  if (following) return undefined;
  following = true;
  return follow(`/rooms/${code}/host`, getToken, show, (message) => {
    following = false;
    if (auth && !auth.currentUser) showSignIn(message);
    else showStart(message);
  });
}

async function start() {
  const config = await api('/config');
  if (config.local) return enter();
  const version = '12.6.0';
  const [firebase, authModule] = await Promise.all([
    import(`https://www.gstatic.com/firebasejs/${version}/firebase-app.js`),
    import(`https://www.gstatic.com/firebasejs/${version}/firebase-auth.js`),
  ]);
  googleAuth = authModule;
  auth = authModule.getAuth(firebase.initializeApp(config.firebase));
  googleAuth.onAuthStateChanged(auth, (user) => (user ? enter() : showSignIn()));
  return undefined;
}

start().catch((error) => mount('error', `<section class="narrow"><h1>The games aren't available</h1><p>${escapeHtml(error.message)}</p></section>`));
