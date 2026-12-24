// Guess a fraction of the average. Everyone picks a whole number from 0 to 100, and whoever is closest to the
// fraction times the class average wins the prize. Ties split it. Players see the average after each round.
import { mean, RequestError } from './util.mjs';

const fractions = { '1/2': 1 / 2, '2/3': 2 / 3, '4/3': 4 / 3 };
const highest = 100;
const prize = 100;
const botDecisionChance = 0.15; // per half-second tick

const current = (game) => game.rounds.at(-1);

export function create({ fraction }) {
  if (!Object.hasOwn(fractions, fraction)) throw new RequestError(400, 'Choose a fraction of the average.');
  return { type: 'guess', phase: 'intro', fraction, revealed: false, rounds: [] };
}

export function begin(game, present) {
  if (present.length < 2) throw new RequestError(409, 'This game needs at least two players.');
  game.rounds.push({ active: [...present], guesses: {} });
  game.phase = 'playing';
}

export function enter(game, id) {
  if (game.phase === 'playing' && !current(game).active.includes(id)) current(game).active.push(id);
}
export function leave(game, id) {
  if (game.phase !== 'playing') return;
  const round = current(game);
  if (!(id in round.guesses)) round.active = round.active.filter((other) => other !== id);
}

function endIfFinished(game) {
  const { active, guesses } = current(game);
  if (active.length && active.every((id) => id in guesses)) end(game);
}

export function act(game, id, body) {
  if (game.phase !== 'playing' || body.round !== game.rounds.length || id in current(game).guesses) {
    throw new RequestError(409, 'Your number is already in or the round is over.');
  }
  const { number } = body;
  if (body.type !== 'guess' || !Number.isInteger(number) || number < 0 || number > highest) {
    throw new RequestError(400, `Pick a whole number from 0 to ${highest}.`);
  }
  current(game).guesses[id] = number;
  endIfFinished(game);
}

export function score({ guesses }, fraction) {
  const numbers = Object.values(guesses);
  if (!numbers.length) return { average: null, target: null, winners: [] };
  const average = mean(numbers);
  const target = average * fractions[fraction];
  const closest = Math.min(...numbers.map((number) => Math.abs(number - target)));
  // The margin covers rounding, so two guesses the same distance either side of the target tie.
  const winners = Object.keys(guesses).filter((id) => Math.abs(guesses[id] - target) < closest + 1e-9);
  return { average, target, winners };
}

// Simulated players reason zero to three steps ahead of 50, or of the last round's average.
export function tick(game, { random, isBot }) {
  let changed = false;
  const round = current(game);
  const previous = game.rounds.length > 1 ? score(game.rounds.at(-2), game.fraction).average : null;
  for (const id of round.active) {
    if (!isBot(id) || id in round.guesses || random() >= botDecisionChance) continue;
    const steps = Math.floor(random() * 4);
    const guess = (previous ?? 50) * fractions[game.fraction] ** steps + (random() - 0.5) * (steps ? 8 : 50);
    round.guesses[id] = Math.min(highest, Math.max(0, Math.round(guess)));
    changed = true;
  }
  endIfFinished(game);
  return changed || game.phase !== 'playing';
}

export function end(game) { game.phase = 'results'; }

export function playerView(game, id) {
  const { phase, fraction } = game;
  const scores = game.rounds.map((round) => score(round, fraction));
  const earned = (i) => (scores[i].winners.includes(id) ? prize / scores[i].winners.length : 0);
  const over = game.rounds.length - (phase === 'playing' ? 1 : 0);
  const view = { type: 'guess', phase, fraction, prize, round: game.rounds.length, total: 0, last: over ? scores[over - 1].average : null };
  for (let i = 0; i < over; i += 1) view.total += earned(i);
  const round = current(game);
  if (phase === 'intro' || !round?.active.includes(id)) return { ...view, state: 'waiting' };
  const number = round.guesses[id] ?? null;
  if (phase === 'playing') return { ...view, number, state: number === null ? 'guess' : 'done' };
  const { average, target, winners } = scores.at(-1);
  return { ...view, number, state: 'closed', average, target, winners: winners.length, payoff: earned(scores.length - 1) };
}

export function hostView(game, { nameOf, isBot, complete }) {
  const { phase, fraction, revealed } = game;
  const view = { type: 'guess', phase, fraction, prize, revealed, round: game.rounds.length };
  if (phase === 'playing') {
    const { active, guesses } = current(game);
    return { ...view, players: active.length, done: Object.keys(guesses).length };
  }
  if (!complete) return view; // the projector's results wait until every round has been played
  return {
    ...view, multiplier: fractions[fraction],
    rounds: game.rounds.map((round) => {
      const { average, target, winners } = score(round, fraction);
      return {
        average, target,
        guesses: Object.entries(round.guesses).map(([id, number]) => ({
          name: nameOf(id), number, won: winners.includes(id), simulated: isBot(id),
        })),
      };
    }),
  };
}
