// A public goods game. Learning team members each split 20 hours between a group report, where every hour earns
// each teammate a point, and their own job search, where an hour earns only them three.
import { decisionGame } from './decisions.mjs';
import { assignGroups, byGroup, mean, RequestError, spread, sum, wholeNumber } from './util.mjs';

const terms = { hours: 20, team: 1, own: 3 };
const teamSize = 6;
const hoursOf = (round, id) => round.answers[0][id]?.[0] ?? null;
const reported = (round, team) => team.map((id) => hoursOf(round, id)).filter((hours) => hours !== null);

export default decisionGame({
  type: 'teamwork',
  settings({ open }) {
    if (open !== 0 && open !== 1) throw new RequestError(400, 'Choose what teammates see.');
    return { open: open === 1, teamOf: {} };
  },
  deal(game, round, ids, { random }) { assignGroups(game.teamOf, ids, teamSize, random); },
  stages: [{
    name: 'hours',
    check: (game, round, id, { hours }) => wholeNumber(hours, 0, terms.hours, `Choose 0 to ${terms.hours} hours.`),
    // Simulated players start near half, drift towards what their team did last, and shade it down.
    bot(game, round, id, { random }) {
      const previous = game.rounds.at(-2);
      const team = previous && reported(previous, previous.teams.find((members) => members.includes(id)) ?? []);
      const base = team?.length ? mean(team) * 0.85 : 10;
      return Math.min(terms.hours, Math.max(0, Math.round(base + 4 * spread(random))));
    },
  }],
  settle(game, round) {
    round.teams = byGroup(game.teamOf, Object.keys(round.answers[0]));
    for (const team of round.teams) {
      const total = sum(reported(round, team));
      for (const id of team) round.paid[id] = terms.team * total + terms.own * (terms.hours - hoursOf(round, id));
    }
  },
  player(game, round, id) {
    if (!round) return { terms };
    const view = { terms, hours: hoursOf(round, id) };
    const previous = game.phase === 'results' ? round : game.rounds.at(-2);
    const team = previous?.teams.find((members) => members.includes(id));
    if (!team) return view;
    return { ...view, team: { size: team.length, total: sum(reported(previous, team)), ...(game.open && { others: team.filter((other) => other !== id).map((other) => hoursOf(previous, other)).sort((a, b) => b - a) }) } };
  },
  host(game, { complete, nameOf, isBot }) {
    if (!complete) return { terms, open: game.open };
    return {
      terms, open: game.open,
      rounds: game.rounds.map((round) => round.teams.map((team) => ({
        team: game.teamOf[team[0]] + 1,
        members: team.map((id) => ({ name: nameOf(id), hours: hoursOf(round, id), earned: round.paid[id], simulated: isBot(id) })),
      }))),
    };
  },
});
