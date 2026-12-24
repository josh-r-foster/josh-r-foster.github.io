// The shared shape of games where a round is one or more stages, and a stage ends once every player who has a
// decision to make has made it. Each game describes its stages and how a round is settled:
//
//   settings(body)                    the instructor's choices, checked. limit is the most rounds that can be played
//   deal(game, round, ids, context)   gives players their roles or private information for the round
//   stages[].turns(game, round, id)   how many decisions a player makes in this stage (one if left out)
//   stages[].ready(game, round, id)   whether it is the player's turn yet
//   stages[].open(game, round, context)            runs as the stage starts
//   stages[].check(game, round, id, body, context) returns the answer to keep, or throws a RequestError
//   stages[].bot(game, round, id, context)         a simulated player's answer
//   settle(game, round, context)      fills round.paid, what each player earned, in games that pay
//   player(game, round, id, context)  what a player may see. round is undefined before the first round
//   host(game, context)               the results, once every round has been played
import { RequestError, sum } from './util.mjs';

export const ROBOT = 'robot'; // stands in for a missing partner
const botDecisionChance = 0.15; // per half-second tick

export function decisionGame({ type, minimum = 2, late = true, settings = () => ({}), deal = () => {}, stages, settle = () => {}, player, host }) {
  const current = (game) => game.rounds.at(-1);
  const turnsOf = (game, round, id) => stages[round.stage].turns?.(game, round, id) ?? 1;
  const madeBy = (round, id) => round.answers[round.stage][id]?.length ?? 0;
  const pending = (game, round, id) => madeBy(round, id) < turnsOf(game, round, id);
  const ready = (game, round, id) => pending(game, round, id) && (stages[round.stage].ready?.(game, round, id) ?? true);
  const keep = (round, id, answer) => { (round.answers[round.stage][id] ??= []).push(answer); };

  function next(game, context) {
    const round = current(game);
    if (round.stage + 1 < stages.length) {
      round.stage += 1;
      stages[round.stage].open?.(game, round, context);
    } else {
      settle(game, round, context);
      game.phase = 'results';
    }
  }
  function advance(game, context) {
    while (game.phase === 'playing' && !current(game).active.some((id) => pending(game, current(game), id))) next(game, context);
  }

  return {
    create: (body) => ({ type, phase: 'intro', revealed: false, rounds: [], ...settings(body) }),

    begin(game, present, context) {
      if (present.length < minimum) throw new RequestError(409, `This game needs at least ${minimum} players.`);
      if (game.rounds.length >= game.limit) throw new RequestError(409, 'There are no more rounds to play.');
      const round = { active: [...present], stage: 0, answers: stages.map(() => ({})), paid: {} };
      game.rounds.push(round);
      deal(game, round, present, context);
      stages[0].open?.(game, round, context);
      game.phase = 'playing';
    },

    enter(game, id, context) {
      const round = current(game);
      if (game.phase !== 'playing' || !late || round.stage || round.active.includes(id)) return;
      round.active.push(id);
      deal(game, round, [id], context);
    },
    leave(game, id, context) {
      if (game.phase !== 'playing') return;
      const round = current(game);
      round.active = round.active.filter((other) => other !== id);
      advance(game, context);
    },

    act(game, id, body, context) {
      const round = current(game);
      const expected = game.phase === 'playing' && body.round === game.rounds.length && round.active.includes(id)
        && body.type === stages[round.stage].name && body.step === madeBy(round, id) + 1 && ready(game, round, id);
      if (!expected) throw new RequestError(409, 'That decision has already been made or the round is over.');
      keep(round, id, stages[round.stage].check(game, round, id, body, context));
      advance(game, context);
    },

    tick(game, context) {
      const round = current(game);
      const { stage } = round;
      let changed = false;
      for (const id of round.active) {
        const simulated = id === ROBOT || context.isBot(id);
        if (!simulated || !ready(game, round, id) || context.random() >= botDecisionChance) continue;
        keep(round, id, stages[stage].bot(game, round, id, context));
        changed = true;
      }
      advance(game, context);
      return changed || round.stage !== stage || game.phase !== 'playing';
    },

    end(game, context) { // the host moves on without the missing answers
      next(game, context);
      advance(game, context);
    },

    playerView(game, id, context) {
      const { phase, rounds } = game;
      const round = current(game);
      const settled = phase === 'playing' ? rounds.slice(0, -1) : rounds;
      const pays = settled.some(({ paid }) => Object.keys(paid).length);
      const view = { type, phase, round: rounds.length, total: pays ? sum(settled.map(({ paid }) => paid[id] ?? 0)) : null };
      if (phase === 'intro' || !round.active.includes(id)) return { ...view, state: 'waiting', ...player(game, undefined, id, context) };
      if (phase === 'playing') {
        Object.assign(view, { state: ready(game, round, id) ? 'turn' : 'wait', stage: stages[round.stage].name, step: madeBy(round, id) + 1 });
      } else Object.assign(view, { state: 'closed', earned: round.paid[id] ?? null });
      return { ...view, ...player(game, round, id, context) };
    },

    hostView(game, context) {
      const { phase, revealed, rounds, limit } = game;
      const round = current(game);
      const view = { type, phase, revealed, round: rounds.length, final: rounds.length >= limit, ...host(game, { ...context, complete: false }) };
      if (phase === 'playing') {
        const made = round.active.map((id) => madeBy(round, id));
        const needed = round.active.map((id) => turnsOf(game, round, id));
        return { ...view, stage: stages[round.stage].name, done: sum(made), needed: sum(needed) };
      }
      return context.complete ? { ...view, ...host(game, context) } : view; // results wait for the last round
    },
  };
}
