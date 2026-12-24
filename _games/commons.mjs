// A common-pool resource. Learning teams of four share 160 alumni who are happy to have a coffee chat. Everyone
// books as many as they like while the clock runs. Alumni nobody bothered recommend the team to a friend, so what is
// left doubles before the next round, up to 160.
import { assignGroups, byGroup, between, RequestError, sum } from './util.mjs';

const terms = { pool: 160, growth: 2, teamSize: 4 };
const lengths = [30, 45, 60, 90];
const amounts = [1, 5, 10];
const botDecisionChance = 0.25; // per half-second tick

const current = (game) => game.rounds.at(-1);
const took = (round, id) => round.taken[id] ?? 0;
const membersOf = (game, round, team) => Object.keys(round.taken).filter((id) => game.teamOf[id] === team);
const isOpen = (game, round, id) => round.active.includes(id) && !round.out[id] && round.left[game.teamOf[id]] > 0;

// Booking half the pool each round keeps it full, and the last round can take everything.
export const mostPossible = (rounds) => ((rounds - 1) * terms.pool) / 2 + terms.pool;

export function create({ seconds, open }) {
  if (!lengths.includes(seconds)) throw new RequestError(400, 'Choose how long each round lasts.');
  if (open !== 0 && open !== 1) throw new RequestError(400, 'Choose what teammates see.');
  return { type: 'commons', phase: 'intro', seconds, open: open === 1, revealed: false, teamOf: {}, pools: {}, rounds: [] };
}

function join(game, round, ids, random) {
  assignGroups(game.teamOf, ids, terms.teamSize, random);
  for (const id of ids) {
    const team = game.teamOf[id];
    round.start[team] ??= game.pools[team] ?? terms.pool;
    round.left[team] ??= round.start[team];
    round.taken[id] ??= 0;
    round.goals[id] = between(random, 12, 48); // only simulated players look at this
  }
}

export function begin(game, present, { random, now }) {
  if (present.length < 2) throw new RequestError(409, 'This game needs at least two players.');
  const round = { active: [...present], start: {}, left: {}, taken: {}, out: {}, goals: {}, endsAt: now + game.seconds * 1000 };
  game.rounds.push(round);
  join(game, round, present, random);
  game.phase = 'playing';
}
export function enter(game, id, { random }) {
  if (game.phase !== 'playing' || current(game).active.includes(id)) return;
  current(game).active.push(id);
  join(game, current(game), [id], random);
}
export function leave(game, id) {
  if (game.phase === 'playing') current(game).active = current(game).active.filter((other) => other !== id);
}

function endIfFinished(game) {
  const round = current(game);
  if (!round.active.some((id) => isOpen(game, round, id))) end(game);
}
function take(game, round, id, amount) {
  const team = game.teamOf[id];
  const booked = Math.min(amount, round.left[team]);
  round.taken[id] += booked;
  round.left[team] -= booked;
}

export function act(game, id, body, { now }) {
  const round = current(game);
  if (game.phase !== 'playing' || body.round !== game.rounds.length || now >= round.endsAt) throw new RequestError(409, 'This round is over.');
  if (!isOpen(game, round, id)) throw new RequestError(409, round.out[id] ? "You've already stopped for this round." : 'There are no alumni left to book.');
  if (body.type === 'stop') round.out[id] = true;
  else if (body.type === 'take' && amounts.includes(body.amount)) take(game, round, id, body.amount);
  else throw new RequestError(400, 'Choose how many chats to book.');
  endIfFinished(game);
}

export function tick(game, { random, now, isBot }) {
  const round = current(game);
  if (now >= round.endsAt) {
    end(game);
    return true;
  }
  let changed = false;
  for (const id of round.active) {
    if (!isBot(id) || !isOpen(game, round, id) || random() >= botDecisionChance) continue;
    if (took(round, id) >= round.goals[id]) round.out[id] = true;
    else take(game, round, id, amounts[between(random, 0, 1)]);
    changed = true;
  }
  endIfFinished(game);
  return changed || game.phase !== 'playing';
}

export function end(game) {
  for (const [team, left] of Object.entries(current(game).left)) game.pools[team] = Math.min(terms.pool, left * terms.growth);
  game.phase = 'results';
}

export function playerView(game, id, { now }) {
  const { phase, rounds, seconds } = game;
  const round = current(game);
  const view = { type: 'commons', phase, round: rounds.length, seconds, terms, total: sum(rounds.map((played) => took(played, id))) };
  if (phase === 'intro' || !(id in round.taken)) return { ...view, state: 'waiting' };
  const team = game.teamOf[id];
  const members = membersOf(game, round, team);
  Object.assign(view, { taken: took(round, id), left: round.left[team], start: round.start[team], size: members.length });
  if (phase === 'playing') return { ...view, state: isOpen(game, round, id) ? 'turn' : 'wait', remaining: Math.max(0, round.endsAt - now) };
  return {
    ...view, state: 'closed', next: game.pools[team], together: sum(members.map((member) => took(round, member))),
    ...(game.open && { others: members.filter((member) => member !== id).map((member) => took(round, member)).sort((a, b) => b - a) }),
  };
}

export function hostView(game, { now, nameOf, isBot, complete }) {
  const { phase, revealed, rounds, open, seconds } = game;
  const round = current(game);
  const view = { type: 'commons', phase, revealed, round: rounds.length, open, seconds, terms };
  if (phase === 'playing') {
    return { ...view, remaining: Math.max(0, round.endsAt - now), needed: round.active.length, done: round.active.filter((id) => !isOpen(game, round, id)).length };
  }
  if (!complete) return view;
  return {
    ...view, best: mostPossible(rounds.length),
    rounds: rounds.map((played) => byGroup(game.teamOf, Object.keys(played.taken)).map((members) => {
      const team = game.teamOf[members[0]];
      return {
        team: team + 1, start: played.start[team], left: played.left[team],
        members: members.map((id) => ({ name: nameOf(id), taken: took(played, id), simulated: isBot(id) })),
      };
    })),
  };
}
