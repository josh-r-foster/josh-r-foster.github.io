import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';

import { createRooms, memoryStore } from './rooms.mjs';
import { createGameServer } from './server.mjs';
import { RequestError } from './util.mjs';

const origin = 'https://josh-r-foster.github.io';
const newToken = () => randomBytes(24).toString('base64url');

async function startServer(t, store = memoryStore(), now = Date.now) {
  const rooms = createRooms({ store, now });
  const server = createGameServer({
    rooms, origin,
    async authorize(request) {
      if (request.headers.authorization !== 'Bearer organizer') throw new RequestError(401, 'Sign in to run a game.');
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const base = `http://127.0.0.1:${server.address().port}/api`;

  async function call(path, { method = 'POST', body, token } = {}) {
    const response = await fetch(base + path, {
      method, body: JSON.stringify(body),
      headers: { ...(body && { 'Content-Type': 'application/json' }), ...(token && { Authorization: `Bearer ${token}` }) },
    });
    return { status: response.status, headers: response.headers, data: await response.json() };
  }

  // Follows a stream. until(check) resolves with the first view that passes, including the latest one.
  async function follow(path, token) {
    const response = await fetch(base + path, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(response.status, 200);
    const stream = { view: null, closed: false, bytes: 0, waiting: new Set() };
    const notify = () => stream.waiting.forEach((check) => check());
    (async () => {
      let text = '';
      const decoder = new TextDecoder();
      for await (const chunk of response.body) {
        stream.bytes += chunk.length;
        const lines = (text + decoder.decode(chunk, { stream: true })).split('\n');
        text = lines.pop();
        for (const line of lines) {
          if (!line) continue;
          stream.view = JSON.parse(line);
          notify();
        }
      }
    })().catch(() => {}).finally(() => { stream.closed = true; notify(); });
    stream.until = (test) => new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(`Timed out. Last view: ${JSON.stringify(stream.view)}`)), 8000);
      const check = () => {
        if (!stream.view || !test(stream.view, stream)) return;
        clearTimeout(timeout);
        stream.waiting.delete(check);
        resolve(stream.view);
      };
      stream.waiting.add(check);
      check();
    });
    return stream;
  }

  return { rooms, call, follow, host: (code, body) => call(`/rooms/${code}/host`, { token: 'organizer', body }) };
}

test('only the organizer runs rooms, and players only act as themselves', async (t) => {
  const { call, host } = await startServer(t);
  assert.equal((await call('/rooms')).status, 401);
  const { data: { code } } = await call('/rooms', { token: 'organizer' });
  assert.match(code, /^[A-Z]{4}$/);
  assert.equal((await call(`/rooms/${code}/host`, { body: { type: 'begin' } })).status, 401);
  assert.equal((await call(`/rooms/${code}/play`, { body: { type: 'offer' }, token: newToken() })).status, 401);
  assert.equal((await call('/rooms/IIII/join', { body: { token: newToken() } })).status, 404);
  assert.equal((await host(code, { type: 'choose', game: 'constructor' })).status, 400);
  assert.equal((await host(code, { type: 'remove', id: '__proto__' })).status, 404);

  const token = newToken();
  const first = await call(`/rooms/${code}/join`, { body: { token, name: '  Ada\n' } });
  assert.equal(first.data.name, 'Ada');
  assert.equal((await call(`/rooms/${code}/join`, { body: { token, name: 'Other' } })).data.name, 'Ada', 'same phone, same player');
  assert.equal((await call(`/rooms/${code}/join`, { body: { token: newToken(), name: 'ada' } })).data.name, 'ada 2');
  assert.ok((await call(`/rooms/${code}/join`, { body: { token: newToken() } })).data.name);
});

test('a removed player is disconnected and cannot come back', async (t) => {
  const { call, follow, host } = await startServer(t);
  const { data: { code } } = await call('/rooms', { token: 'organizer' });
  const token = newToken();
  await call(`/rooms/${code}/join`, { body: { token, name: 'Rude name' } });
  const player = await follow(`/rooms/${code}/play`, token);
  const screen = await follow(`/rooms/${code}/host`, 'organizer');
  const { players } = await screen.until((view) => view.players.length === 1);
  await host(code, { type: 'remove', id: players[0].id });
  await player.until((view) => view.ended);
  assert.equal((await call(`/rooms/${code}/join`, { body: { token } })).status, 403);
  await screen.until((view) => view.players.length === 0);
});

test('a room survives a restart in the middle of a round', async (t) => {
  const store = memoryStore();
  const before = await startServer(t, store);
  const { data: { code } } = await before.call('/rooms', { token: 'organizer' });
  const tokens = [newToken(), newToken()];
  for (const token of tokens) await before.call(`/rooms/${code}/join`, { body: { token } });
  await before.host(code, { type: 'choose', game: 'ultimatum', pot: 10, rounds: 1 });
  await before.host(code, { type: 'begin' });
  await before.rooms.flush();

  const after = await startServer(t, store);
  const players = await Promise.all(tokens.map((token) => after.follow(`/rooms/${code}/play`, token)));
  const proposer = players.findIndex((p) => p.view?.game.state === 'offer');
  const seat = proposer === -1 ? await Promise.race(players.map((p, i) => p.until((v) => v.game.state === 'offer').then(() => i))) : proposer;
  assert.equal((await after.call(`/rooms/${code}/play`, { token: tokens[seat], body: { type: 'offer', amount: 4, round: 1 } })).status, 200);
  await players[1 - seat].until((view) => view.game.state === 'respond' && view.game.offer === 4);
});

test('rounds start by themselves after a pause, until the last one or the host holds them', async (t) => {
  let skipped = 0;
  const { call, follow, host } = await startServer(t, memoryStore(), () => Date.now() + skipped);
  const { data: { code } } = await call('/rooms', { token: 'organizer' });
  const screen = await follow(`/rooms/${code}/host`, 'organizer');
  const at = (phase, round) => screen.until((view) => view.game?.phase === phase && view.game.round === round);
  await host(code, { type: 'add-bots', count: 4 });
  assert.equal((await host(code, { type: 'choose', game: 'auction', seconds: 60, rounds: 0 })).status, 400);
  await host(code, { type: 'choose', game: 'auction', seconds: 60, rounds: 3 });
  await host(code, { type: 'begin' });
  await at('playing', 1);
  skipped += 60_000; // the period runs out
  const { game } = await at('results', 1);
  assert.ok(game.nextIn > 8_000 && game.nextIn <= 10_000 && game.planned === 3);
  assert.deepEqual(game.periods, [], 'results wait for the last period');
  assert.equal((await host(code, { type: 'reveal' })).status, 409);
  skipped += 10_000;
  await at('playing', 2);
  await host(code, { type: 'end' });
  await at('results', 2);
  await host(code, { type: 'hold' });
  await screen.until((view) => view.game.nextIn === null);
  skipped += 30_000;
  await new Promise((resolve) => { setTimeout(resolve, 800); });
  assert.equal(screen.view.game.phase, 'results', 'held');
  await host(code, { type: 'begin' });
  await at('playing', 3);
  await host(code, { type: 'end' });
  const { game: last } = await at('results', 3);
  assert.equal(last.nextIn, null, 'the last period starts nothing');
  assert.equal(last.periods.length, 3);
  await host(code, { type: 'begin' });
  assert.equal((await at('playing', 4)).game.planned, 4, 'the host can add one');
});

test('70 phones play all four games at once', { timeout: 60_000 }, async (t) => {
  const { call, follow, host } = await startServer(t);
  const { data: { code } } = await call('/rooms', { token: 'organizer' });
  const screen = await follow(`/rooms/${code}/host`, 'organizer');
  const phones = await Promise.all(Array.from({ length: 70 }, async () => {
    const token = newToken();
    await call(`/rooms/${code}/join`, { body: { token } });
    const phone = await follow(`/rooms/${code}/play`, token);
    phone.act = (body) => call(`/rooms/${code}/play`, { token, body });
    return phone;
  }));
  await screen.until((view) => view.players.filter((p) => p.online).length === 70);

  await host(code, { type: 'choose', game: 'ultimatum', pot: 10, rounds: 1 });
  await host(code, { type: 'begin' });
  await Promise.all(phones.map(async (phone, i) => {
    const { game } = await phone.until((v) => ['offer', 'respond'].includes(v.game?.state));
    const answer = game.state === 'offer' ? { type: 'offer', amount: i % 6 } : { type: 'respond', accept: game.offer >= 2 };
    assert.equal((await phone.act({ ...answer, round: 1 })).status, 200);
  }));
  const { game: results } = await screen.until((view) => view.game.phase === 'results');
  assert.equal(results.rounds[0].length, 35);
  assert.ok(results.rounds[0].every((pair) => pair.accepted === pair.offer >= 2));
  await host(code, { type: 'finish' });

  await host(code, { type: 'choose', game: 'auction', seconds: 60, rounds: 1 });
  await host(code, { type: 'begin' });
  const delays = [];
  // Everyone quotes their own limit for each unit in turn, so the units that can trade do.
  await Promise.all(phones.map(async (phone) => {
    for (let unit = 1; unit <= 3; unit += 1) {
      const { game } = await phone.until((v) => v.game?.state === 'trading' && v.game.traded === unit - 1);
      const price = game.units[unit - 1].limit;
      const sent = performance.now();
      assert.equal((await phone.act({ type: 'order', price, unit, round: 1 })).status, 200);
      const { game: after } = await phone.until((v) => v.game.mine === price || v.game.traded >= unit);
      delays.push(performance.now() - sent);
      if (after.traded < unit) return; // still waiting, so there is no next unit to offer
    }
  }));
  await host(code, { type: 'end' });
  await host(code, { type: 'reveal' });
  const { game: market } = await screen.until((view) => view.game.revealed);
  const [period] = market.periods;
  assert.equal(market.buyers + market.sellers, 70);
  assert.ok(period.trades.length > 35, `${period.trades.length} trades`);
  assert.ok(period.trades.every((trade) => trade.value >= trade.price && trade.price >= trade.cost));
  await host(code, { type: 'finish' });

  await host(code, { type: 'choose', game: 'guess', fraction: '2/3', rounds: 1 });
  await host(code, { type: 'begin' });
  await Promise.all(phones.map(async (phone, i) => {
    await phone.until((v) => v.game?.state === 'guess');
    assert.equal((await phone.act({ type: 'guess', number: i, round: 1 })).status, 200);
  }));
  const { game: guesses } = await screen.until((view) => view.game?.type === 'guess' && view.game.phase === 'results');
  assert.equal(guesses.rounds[0].average, 34.5);
  assert.deepEqual(guesses.rounds[0].guesses.filter((g) => g.won).map((g) => g.number), [23]);
  await host(code, { type: 'finish' });

  await host(code, { type: 'choose', game: 'stock', seconds: 50, rounds: 1 });
  await host(code, { type: 'begin' });
  await Promise.all(phones.map(async (phone, i) => {
    await phone.until((v) => v.game?.type === 'stock' && v.game.state === 'trading');
    assert.equal((await phone.act({ type: i % 2 ? 'bid' : 'ask', price: 70, round: 1 })).status, 200);
  }));
  await host(code, { type: 'end' });
  const { game: shares } = await screen.until((view) => view.game?.type === 'stock' && view.game.phase === 'results');
  assert.equal(shares.periods[0].trades.length, 35);
  t.diagnostic(`slowest phone saw its order after ${Math.round(Math.max(...delays))} ms`);
  t.diagnostic(`data per phone: ${Math.round(phones[0].bytes / 1024)} KB`);
});

test('70 phones play each of the staged games', { timeout: 90_000 }, async (t) => {
  const { call, follow, host } = await startServer(t);
  const { data: { code } } = await call('/rooms', { token: 'organizer' });
  const screen = await follow(`/rooms/${code}/host`, 'organizer');
  const phones = await Promise.all(Array.from({ length: 70 }, async () => {
    const token = newToken();
    await call(`/rooms/${code}/join`, { body: { token } });
    return Object.assign(await follow(`/rooms/${code}/play`, token), { act: (body) => call(`/rooms/${code}/play`, { token, body }) });
  }));
  await screen.until((view) => view.players.filter((p) => p.online).length === 70);

  const answers = {
    hoodie: () => ({ amount: 40 }), sure: () => ({ low: 1, high: 5000 }), curse: ({ estimate }) => ({ amount: estimate }),
    surge: ({ stage, menu, worth }) => {
      if (stage === 'price') return { amount: 8 };
      const truck = menu.findIndex(({ price, left }) => left && price <= worth);
      return { truck: truck < 0 ? null : truck };
    },
    menu: ({ stage, kind }) => (stage === 'price' ? { basic: 12, premium: 32 } : { plan: kind === 'power' ? 'premium' : 'basic' }),
    agent: ({ stage }) => (stage === 'offer' ? { wage: 15, bonus: 32 } : { reply: 'high' }), choice: () => ({ answer: 1 }),
    commons: ({ taken }) => (taken >= 20 ? { type: 'stop' } : { type: 'take', amount: 10 }), herd: ({ tip }) => ({ call: tip }), teamwork: () => ({ hours: 10 }),
  };
  const settings = { curse: { size: 5 }, agent: { visible: 0 }, choice: { questions: ['framing'] }, commons: { seconds: 45, open: 0 }, teamwork: { open: 1 } };
  for (const [name, answer] of Object.entries(answers)) {
    const chosen = await host(code, { type: 'choose', game: name, rounds: 1, ...settings[name] });
    assert.equal(chosen.status, 200, `${name}: ${chosen.data.error}`);
    await host(code, { type: 'begin' });
    const started = performance.now();
    await Promise.all(phones.map(async (phone) => {
      let last = '';
      for (;;) {
        const { game } = await phone.until((v) => v.game?.type === name && (v.game.phase === 'results' || (v.game.state === 'turn' && JSON.stringify([v.game.stage, v.game.step, v.game.taken]) !== last)));
        if (game.phase === 'results') {
          if (name === 'agent') assert.ok(game.counted, 'a finished pair is told how it went');
          return;
        }
        last = JSON.stringify([game.stage, game.step, game.taken]);
        const { status, data } = await phone.act({ type: game.stage, step: game.step, round: 1, ...answer(game) });
        // Two customers can reach for the last lunch, and the loser chooses again.
        if (status === 409 && name === 'surge') last = '';
        else assert.equal(status, 200, `${name}: ${data.error}`);
      }
    }));
    const { game } = await screen.until((view) => view.game?.type === name && view.game.phase === 'results');
    assert.equal(game.rounds.length, 1);
    t.diagnostic(`${name}: ${Math.round(performance.now() - started)} ms for everyone to finish`);
    await host(code, { type: 'finish' });
  }
});
