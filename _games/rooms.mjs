// A room is one class session: the players who scanned the code and the game they are playing. Live rooms are
// held in memory and saved to the store, so a restart loses at most the last couple of seconds.
import { createHash, randomInt } from 'node:crypto';
import agent from './agent.mjs';
import * as auction from './auction.mjs';
import choice from './choice.mjs';
import * as commons from './commons.mjs';
import curse from './curse.mjs';
import * as guess from './guess.mjs';
import herd from './herd.mjs';
import hoodie from './hoodie.mjs';
import menu from './menu.mjs';
import * as stock from './stock.mjs';
import sure from './sure.mjs';
import surge from './surge.mjs';
import teamwork from './teamwork.mjs';
import * as ultimatum from './ultimatum.mjs';
import { RequestError } from './util.mjs';

const games = {
  ultimatum, auction, guess, stock, hoodie, sure, curse, surge, menu, agent, choice, commons, herd, teamwork,
};
const codeLetters = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I, L or O
const lifetime = 7 * 24 * 60 * 60 * 1000;
const maxPlayers = 150;
const tickLength = 500;
const sendDelay = 100; // gathers a burst of changes into one update
const saveDelay = 1500;
const presenceGrace = 30_000; // a phone that locked this recently still counts as present
const pauseLength = 10_000; // between one round's results and the next round
const maxRounds = 20;
const idleLimit = 10 * 60 * 1000;
// Random nicknames, with Western's purple and Mustangs among them.
const colors = ['Amber', 'Azure', 'Coral', 'Crimson', 'Golden', 'Indigo', 'Jade', 'Olive', 'Purple', 'Scarlet', 'Silver', 'Teal'];
const animals = ['Badger', 'Beaver', 'Falcon', 'Fox', 'Heron', 'Loon', 'Lynx', 'Moose', 'Mustang', 'Otter', 'Owl', 'Wolf'];

export class ConflictError extends Error {}

const digest = (token) => createHash('sha256').update(token).digest('hex');

class Room {
  constructor(state, revision, { store, now, random, drop }) {
    Object.assign(this, { state, revision, store, now, random, drop });
    this.streams = new Set();
    this.lastSeen = new Map();
    this.lastUsed = now();
    this.byToken = new Map(Object.values(state.players).filter((p) => p.hash).map((p) => [p.hash, p]));
    this.unsaved = false;
    this.schedule();
  }

  get game() { return this.state.game; }
  get rules() { return games[this.game.type]; }
  get round() { return (this.game.rounds ?? this.game.periods).length; }
  get complete() { return this.game?.phase === 'results' && this.round >= this.game.planned; }
  get players() { return Object.values(this.state.players).filter((player) => !player.removed); }

  context() {
    const { players } = this.state;
    return {
      now: this.now(), random: this.random,
      isBot: (id) => Boolean(players[id]?.bot), nameOf: (id) => players[id]?.name ?? 'Robot',
    };
  }

  // Runs the clock and the simulated players while a round is on, and starts the next round after the pause.
  schedule() {
    const running = (this.game?.phase === 'playing' || this.game?.nextAt) && !this.closed;
    if (!running) {
      clearInterval(this.timer);
      this.timer = undefined;
    } else if (!this.timer) {
      this.timer = setInterval(() => {
        if (this.game.phase === 'playing') {
          if (this.rules.tick(this.game, this.context())) this.changed();
        } else if (this.now() >= this.game.nextAt && this.present().length > 1) {
          // Just after a restart nobody has reconnected yet, so the round waits for them.
          this.begin();
          this.changed({ urgent: true });
        }
      }, tickLength);
      this.timer.unref(); // the open connections keep the server running, not the clock
    }
  }

  begin() {
    this.rules.begin(this.game, this.present(), this.context());
    this.game.planned = Math.max(this.game.planned, this.round);
    delete this.game.nextAt;
  }

  // nextAt is missing until a round's results are first shown, then a time, or null when the host decides.
  changed({ urgent = false } = {}) {
    if (this.game?.phase === 'results' && this.game.nextAt === undefined) {
      this.game.nextAt = this.complete ? null : this.now() + pauseLength;
    }
    this.schedule();
    this.unsaved = true;
    this.lastUsed = this.now();
    this.announce();
    if (urgent) this.save();
    else this.saveTimer ??= setTimeout(() => this.save(), saveDelay);
  }

  announce() {
    this.sendTimer ??= setTimeout(() => {
      this.sendTimer = undefined;
      for (const stream of this.streams) stream.send(this.view(stream.id));
    }, sendDelay);
  }

  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    this.saving ??= this.write().finally(() => {
      this.saving = undefined;
      if (this.unsaved && !this.closed) this.saveTimer ??= setTimeout(() => this.save(), saveDelay);
    });
    return this.saving;
  }

  async write() {
    if (!this.unsaved || this.closed) return;
    this.unsaved = false;
    try {
      this.revision = await this.store.save(this.state, this.revision);
    } catch (error) {
      this.unsaved = true;
      console.error(error);
      // Another copy of the server saved this room, so reload it from the store.
      if (error instanceof ConflictError) this.shut();
    }
  }

  shut(message) {
    this.closed = true;
    this.schedule();
    clearTimeout(this.saveTimer);
    clearTimeout(this.sendTimer);
    this.drop(this);
    for (const stream of [...this.streams]) stream.end(message);
  }

  view(id) {
    const { code, players } = this.state;
    const context = this.context();
    const complete = this.complete;
    const pacing = this.game && {
      complete,
      planned: this.game.planned, nextIn: this.game.nextAt ? Math.max(0, this.game.nextAt - this.now()) : null,
    };
    if (id === 'host') {
      const online = new Set([...this.streams].map((stream) => stream.id));
      return {
        code,
        players: this.players.map((p) => ({ id: p.id, name: p.name, bot: p.bot, online: p.bot || online.has(p.id) })),
        game: this.game && { ...this.rules.hostView(this.game, { ...context, complete }), ...pacing },
        previous: this.state.previous && games[this.state.previous.type].hostView(this.state.previous, { ...context, complete: true }),
      };
    }
    return { code, name: players[id].name, game: this.game && { ...this.rules.playerView(this.game, id, { ...context, complete }), ...pacing } };
  }

  present() {
    const cutoff = this.now() - presenceGrace;
    const online = new Set([...this.streams].map((stream) => stream.id));
    return this.players.filter((p) => p.bot || online.has(p.id) || this.lastSeen.get(p.id) > cutoff).map((p) => p.id);
  }

  connect(stream) {
    this.streams.add(stream);
    this.lastUsed = this.now();
    if (stream.id !== 'host' && this.game?.phase === 'playing') {
      this.rules.enter(this.game, stream.id, this.context());
      this.changed();
    }
    stream.send(this.view(stream.id));
    this.announce();
  }

  disconnect(stream) {
    if (!this.streams.delete(stream)) return;
    this.lastSeen.set(stream.id, this.now());
    if (!this.closed) this.announce();
  }

  uniqueName(wanted) {
    const pick = (list) => list[Math.floor(this.random() * list.length)];
    const base = wanted || `${pick(colors)} ${pick(animals)}`;
    const taken = new Set(this.players.map((p) => p.name.toLowerCase()));
    let name = base;
    for (let i = 2; taken.has(name.toLowerCase()); i += 1) name = `${base} ${i}`;
    return name;
  }

  add(player) {
    if (this.players.length >= maxPlayers) throw new RequestError(409, 'This room is full.');
    const id = `p${Object.keys(this.state.players).length + 1}`;
    this.state.players[id] = { id, ...player };
    return this.state.players[id];
  }

  findPlayer(token) {
    const player = this.byToken.get(digest(token));
    if (!player) throw new RequestError(401, 'Join the room first.');
    if (player.removed) throw new RequestError(403, 'You have been removed from this room.');
    return player;
  }

  // Joining twice from the same phone returns the same player.
  join(token, name) {
    const hash = digest(token);
    if (this.byToken.has(hash)) return this.findPlayer(token);
    const player = this.add({ name: this.uniqueName(name), hash, bot: false });
    this.byToken.set(hash, player);
    this.lastSeen.set(player.id, this.now());
    this.changed();
    return player;
  }

  playerAction(id, body) {
    if (!this.game) throw new RequestError(409, 'No game is running.');
    this.rules.act(this.game, id, body, this.context());
    this.changed();
  }

  requirePhase(...phases) {
    if (!phases.includes(this.game ? this.game.phase : 'lobby')) throw new RequestError(409, 'The room has already moved on.');
  }

  hostAction(body) {
    const context = this.context();
    switch (body.type) {
      case 'add-bots':
        this.requirePhase('lobby', 'intro', 'results');
        if (!Number.isInteger(body.count) || body.count < 1 || body.count > 70) throw new RequestError(400, 'Add 1 to 70 simulated players.');
        for (let i = 0; i < body.count; i += 1) this.add({ name: this.uniqueName('Simulated player'), bot: true });
        break;
      case 'remove-bots':
        this.requirePhase('lobby', 'intro', 'results');
        for (const player of this.players) if (player.bot) player.removed = true;
        break;
      case 'remove': {
        const player = Object.hasOwn(this.state.players, body.id) && this.state.players[body.id];
        if (!player) throw new RequestError(404, 'That player is not in this room.');
        player.removed = true;
        if (this.game) this.rules.leave(this.game, player.id, context);
        for (const stream of [...this.streams]) if (stream.id === player.id) stream.end('You have been removed from this room.');
        break;
      }
      case 'choose':
        this.requirePhase('lobby');
        if (!Object.hasOwn(games, body.game)) throw new RequestError(400, 'Choose a game.');
        if (!Number.isInteger(body.rounds) || body.rounds < 1 || body.rounds > maxRounds) {
          throw new RequestError(400, `Choose 1 to ${maxRounds} rounds.`);
        }
        this.state.game = { planned: body.rounds, ...games[body.game].create(body) };
        break;
      case 'begin':
        this.requirePhase('intro', 'results');
        this.begin();
        break;
      case 'hold':
        this.requirePhase('results');
        this.game.nextAt = null;
        break;
      case 'end':
        this.requirePhase('playing');
        this.rules.end(this.game, context);
        break;
      case 'stop': // skips the remaining rounds and shows the results
        this.requirePhase('results');
        this.game.planned = this.round;
        this.game.nextAt = null;
        break;
      case 'reveal':
        if (!this.complete) throw new RequestError(409, 'The prediction is shown with the results.');
        this.game.revealed = true;
        break;
      case 'finish':
        this.requirePhase('intro', 'results');
        if (this.game.phase === 'results') this.state.previous = this.game;
        this.state.game = null;
        break;
      default:
        throw new RequestError(400, 'This action is unavailable.');
    }
    this.changed({ urgent: true });
  }

  async close() {
    this.shut('This session has ended.');
    await this.saving;
    await this.store.remove(this.state.code);
  }
}

export function createRooms({ store, now = Date.now, random = Math.random }) {
  const live = new Map(); // code -> promise of a Room

  function open(state, revision) {
    const { code } = state;
    return new Room(state, revision, {
      store, now, random,
      drop: () => live.delete(code),
    });
  }

  async function load(code) {
    const saved = await store.load(code);
    if (!saved || saved.state.createdAt + lifetime < now()) {
      throw new RequestError(404, `There's no room with the code ${code}. Check the code on the screen.`);
    }
    // Auctions saved before December 25, 2026 had one unit per trader and can't be continued.
    for (const slot of ['game', 'previous']) {
      if (saved.state[slot]?.type === 'auction' && !saved.state[slot].units) saved.state[slot] = null;
    }
    if (saved.state.game) saved.state.game.planned ??= 0; // saved before games had a set number of rounds
    return open(saved.state, saved.revision);
  }

  return {
    async create() {
      for (;;) {
        const code = Array.from({ length: 4 }, () => codeLetters[randomInt(codeLetters.length)]).join('');
        const createdAt = now();
        const state = { code, createdAt, expiresAt: createdAt + lifetime, players: {}, game: null, previous: null };
        try {
          const revision = await store.save(state, null);
          live.set(code, Promise.resolve(open(state, revision)));
          return code;
        } catch (error) {
          if (!(error instanceof ConflictError)) throw error; // otherwise the code is taken, so draw another
        }
      }
    },
    get(code) {
      if (!live.has(code)) {
        const loading = load(code);
        live.set(code, loading);
        loading.catch(() => live.delete(code));
      }
      return live.get(code);
    },
    // Forgets rooms nobody is using. They stay in the store.
    async sweep() {
      for (const loading of [...live.values()]) {
        const room = await loading.catch(() => null);
        if (room && !room.streams.size && !room.unsaved && !room.saving && now() - room.lastUsed > idleLimit) room.shut();
      }
    },
    async flush() {
      const rooms = await Promise.all([...live.values()].map((loading) => loading.catch(() => null)));
      await Promise.all(rooms.filter(Boolean).map(async (room) => {
        await room.saving;
        await room.save();
      }));
    },
  };
}

export function memoryStore() {
  const saved = new Map();
  return {
    async load(code) {
      const entry = saved.get(code);
      return entry ? { state: JSON.parse(entry.json), revision: entry.revision } : null;
    },
    async save(state, revision) {
      const entry = saved.get(state.code);
      if ((entry?.revision ?? null) !== revision) throw new ConflictError(`Room ${state.code} changed elsewhere.`);
      const next = (revision ?? 0) + 1;
      saved.set(state.code, { json: JSON.stringify(state), revision: next });
      return next;
    },
    async remove(code) { saved.delete(code); },
  };
}
