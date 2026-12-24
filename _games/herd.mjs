// Information cascades. A start-up is a hit or a flop. Learning team members take turns: each gets a private tip
// that is right 60% of the time, then tells the team their call. Everyone who is right earns 100 points. Teams stay
// together, and the order is drawn again each round so that everyone gets to go early and late.
import { decisionGame } from './decisions.mjs';
import { assignGroups, byGroup, RequestError, shuffle, sum } from './util.mjs';

const accuracy = 0.6;
const prize = 100;
const teamSize = 6;
const calls = ['hit', 'flop'];
const other = (call) => (call === 'hit' ? 'flop' : 'hit');
const teamOf = (round, id) => round.teams.find(({ order }) => order.includes(id));
const callOf = (round, id) => round.answers[0][id]?.[0] ?? null;
const callsOf = (round, team) => team.order.map((id) => callOf(round, id)).filter(Boolean);
const isNext = (round, id) => teamOf(round, id).order.find((member) => round.active.includes(member) && !callOf(round, member)) === id;

// A herd is a run of at least three matching calls at the end, one or more of them against the caller's own tip.
export function herdOn(made) {
  const last = made.at(-1)?.call;
  const start = made.findLastIndex(({ call }) => call !== last) + 1;
  const run = made.slice(start);
  return run.length >= 3 && run.some(({ call, tip }) => call !== tip) ? last : null;
}

export default decisionGame({
  type: 'herd',
  minimum: 3,
  late: false,
  settings: () => ({ teamOf: {} }),
  deal(game, round, ids, { random }) {
    assignGroups(game.teamOf, ids, teamSize, random);
    round.teams = byGroup(game.teamOf, ids).map((members) => {
      const truth = calls[Math.floor(random() * 2)];
      return { truth, order: shuffle(members, random), tips: Object.fromEntries(members.map((id) => [id, random() < accuracy ? truth : other(truth)])) };
    });
  },
  stages: [{
    name: 'call',
    ready: (game, round, id) => isNext(round, id),
    check(game, round, id, { call }) {
      if (!calls.includes(call)) throw new RequestError(400, 'Choose hit or flop.');
      return call;
    },
    // Simulated players count calls and give their own tip a little more weight, so two in a row start a cascade.
    bot(game, round, id) {
      const team = teamOf(round, id);
      const score = sum([...callsOf(round, team), team.tips[id]].map((call, i, all) => (call === 'hit' ? 1 : -1) * (i === all.length - 1 ? 1.5 : 1)));
      return score > 0 ? 'hit' : 'flop';
    },
  }],
  settle(game, round) {
    for (const team of round.teams) for (const id of team.order) if (callOf(round, id)) round.paid[id] = callOf(round, id) === team.truth ? prize : 0;
  },
  player(game, round, id) {
    const terms = { accuracy, prize };
    if (!round) return { terms };
    const team = teamOf(round, id);
    const call = callOf(round, id);
    const over = game.phase === 'results';
    const place = team.order.indexOf(id);
    return {
      terms, place: place + 1, size: team.order.length, call,
      earlier: team.order.slice(0, over ? undefined : place).map((member) => ({ call: callOf(round, member), you: member === id })).filter((made) => made.call),
      ...((over || isNext(round, id) || call) && { tip: team.tips[id] }), ...(over && { truth: team.truth }),
    };
  },
  host(game, { complete, nameOf, isBot }) {
    const terms = { accuracy, prize };
    if (!complete) return { terms };
    return {
      terms,
      rounds: game.rounds.map((round) => round.teams.map((team) => {
        const made = team.order.filter((id) => callOf(round, id)).map((id) => ({ name: nameOf(id), tip: team.tips[id], call: callOf(round, id), simulated: isBot(id) }));
        return { team: game.teamOf[team.order[0]] + 1, truth: team.truth, made, herd: herdOn(made) };
      })),
    };
  },
});
