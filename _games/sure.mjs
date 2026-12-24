// Overconfidence. Players give a range they are 90% sure contains the answer to each of ten facts, at their own
// pace. A well-judged player gets about nine right. A second round uses ten new facts.
import { decisionGame } from './decisions.mjs';
import { facts } from './facts.mjs';
import { RequestError, spread } from './util.mjs';

const questionsOf = (game, round) => facts[game.rounds.indexOf(round)];
const contains = ([low, high], { answer }) => low <= answer && answer <= high;
const right = (ranges, questions) => ranges.filter((range, i) => contains(range, questions[i])).length;

export default decisionGame({
  type: 'sure',
  minimum: 1,
  settings({ rounds }) {
    if (rounds > facts.length) throw new RequestError(400, `There are ${facts.length} sets of facts, so choose up to ${facts.length} rounds.`);
    return { limit: facts.length };
  },
  stages: [{
    name: 'range',
    turns: (game, round) => questionsOf(game, round).length,
    check(game, round, id, { low, high }) {
      if (!Number.isFinite(low) || !Number.isFinite(high)) throw new RequestError(400, 'Enter two numbers.');
      if (low > high) throw new RequestError(400, 'Put the smaller number first.');
      return [low, high];
    },
    bot(game, round, id, { random }) {
      const { answer, miss } = questionsOf(game, round)[round.answers[0][id]?.length ?? 0];
      const guess = answer + miss * spread(random);
      const width = miss * (0.2 + random());
      return [Math.round(guess - width), Math.round(guess + width)];
    },
  }],
  player(game, round, id) {
    if (!round) return {};
    const questions = questionsOf(game, round);
    const ranges = round.answers[0][id] ?? [];
    if (game.phase === 'playing') return { questions: questions.length, text: questions[ranges.length]?.text ?? null };
    return {
      questions: questions.length, answered: ranges.length, right: right(ranges, questions),
      review: questions.map((question, i) => ({ ...question, miss: undefined, range: ranges[i] ?? null, hit: Boolean(ranges[i] && contains(ranges[i], question)) })),
    };
  },
  host(game, { complete, nameOf, isBot }) {
    if (!complete) return {};
    return {
      rounds: game.rounds.map((round) => {
        const questions = questionsOf(game, round);
        const sheets = Object.entries(round.answers[0]);
        return {
          // Only finished sheets count, so everyone's score is out of ten.
          scores: sheets.filter(([, ranges]) => ranges.length === questions.length).map(([id, ranges]) => right(ranges, questions)),
          questions: questions.map((question, i) => {
            const ranges = sheets.map(([, all]) => all[i]).filter(Boolean);
            return { text: question.text, answer: question.answer, year: question.year, answers: ranges.length, hits: ranges.filter((range) => contains(range, question)).length };
          }),
          answers: sheets.flatMap(([id, ranges]) => ranges.map(([low, high], i) => ({
            name: nameOf(id), question: questions[i].text, answer: questions[i].answer, low, high, right: contains([low, high], questions[i]), simulated: isBot(id),
          }))),
        };
      }),
    };
  },
});
