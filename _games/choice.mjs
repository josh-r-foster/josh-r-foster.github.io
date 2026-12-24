// A live choice experiment. Each round asks one question, and phones are randomly split between its versions.
import { decisionGame } from './decisions.mjs';
import { questions } from './questions.mjs';
import { RequestError, shuffle, spread } from './util.mjs';

const questionOf = (game, round) => questions.find(({ id }) => id === game.questions[game.rounds.indexOf(round)]);
const versionOf = (game, round, id) => questionOf(game, round).versions[round.version[id]];

export default decisionGame({
  type: 'choice',
  settings(body) {
    const chosen = questions.map(({ id }) => id).filter((id) => Array.isArray(body.questions) && body.questions.includes(id));
    if (!chosen.length) throw new RequestError(400, 'Choose at least one question.');
    return { questions: chosen, planned: chosen.length, limit: chosen.length };
  },
  deal(game, round, ids, { random }) {
    round.version ??= {};
    const { versions } = questionOf(game, round);
    const counts = versions.map((_, i) => Object.values(round.version).filter((version) => version === i).length);
    for (const id of shuffle(ids, random)) {
      const fewest = Math.min(...counts);
      const [version] = shuffle(counts.flatMap((count, i) => (count === fewest ? [i] : [])), random);
      round.version[id] = version;
      counts[version] += 1;
    }
  },
  stages: [{
    name: 'answer',
    check(game, round, id, { answer }) {
      const { options, number } = versionOf(game, round, id);
      if (options ? !Number.isInteger(answer) || !options[answer] : !Number.isFinite(answer) || answer < number.low || answer > number.high) {
        throw new RequestError(400, options ? 'Choose an answer.' : `Enter a number from ${number.low} to ${number.high}.`);
      }
      return answer;
    },
    bot(game, round, id, { random }) {
      const { options, number, usual } = versionOf(game, round, id);
      if (!options) return Math.min(number.high, Math.max(number.low, Math.round(usual[0] + usual[1] * spread(random))));
      let left = random();
      const pick = usual.findIndex((share) => (left -= share) < 0);
      return pick < 0 ? 0 : pick;
    },
  }],
  player(game, round, id) {
    if (!round) return {};
    const { text, options, number } = versionOf(game, round, id);
    return { text, options, number, answer: round.answers[0][id]?.[0] ?? null };
  },
  host(game, { complete, nameOf, isBot }) {
    if (!complete) return {};
    return {
      rounds: game.rounds.map((round) => {
        const { title, versions, insight } = questionOf(game, round);
        const answers = Object.entries(round.answers[0]).map(([id, [answer]]) => ({ name: nameOf(id), version: round.version[id], answer, simulated: isBot(id) }));
        return {
          title, answers, ...(game.revealed && { insight }),
          versions: versions.map(({ name, text, options, number }) => ({ name, text, options, number })),
        };
      }),
    };
  },
});
