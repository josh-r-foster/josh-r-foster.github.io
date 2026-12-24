// The questions in the live choice experiment. Each has one or more versions, and every phone gets one at random.
// A version asks for a choice from options, or for a number. usual is only used by simulated players: the share who
// pick each option, or a typical number and how much it varies.
export const questions = [
  {
    id: 'framing', title: 'Gains and losses',
    versions: [
      { name: 'Gain', text: 'Which would you choose?', options: ['Gain $500 for sure', 'A 50% chance to gain $1,000'], usual: [0.8, 0.2] },
      { name: 'Loss', text: 'Which would you choose?', options: ['Lose $500 for sure', 'A 50% chance to lose $1,000'], usual: [0.35, 0.65] },
    ],
    insight: 'The sure thing and the gamble have the same expected value in both versions. People tend to avoid risk over gains and take it over losses.',
  },
  {
    id: 'certainty', title: 'The certainty effect',
    versions: [
      { name: 'Sure thing', text: 'Which would you choose?', options: ['$3,000 for sure', 'An 80% chance of $4,000'], usual: [0.78, 0.22] },
      { name: 'Long shots', text: 'Which would you choose?', options: ['A 25% chance of $3,000', 'A 20% chance of $4,000'], usual: [0.35, 0.65] },
    ],
    insight: "The second version divides both chances by four, which shouldn't change anyone's choice. Certainty is worth more to people than the numbers say.",
  },
  {
    id: 'fourfold', title: 'Four kinds of risk',
    versions: [
      { name: 'Likely gain', text: 'Which would you choose?', options: ['Gain $800 for sure', 'An 80% chance to gain $1,000'], usual: [0.8, 0.2] },
      { name: 'Likely loss', text: 'Which would you choose?', options: ['Lose $800 for sure', 'An 80% chance to lose $1,000'], usual: [0.3, 0.7] },
      { name: 'Unlikely gain', text: 'Which would you choose?', options: ['Gain $10 for sure', 'A 1% chance to gain $1,000'], usual: [0.35, 0.65] },
      { name: 'Unlikely loss', text: 'Which would you choose?', options: ['Lose $10 for sure', 'A 1% chance to lose $1,000'], usual: [0.7, 0.3] },
    ],
    insight: 'Every pair has the same expected value. The usual pattern is to play it safe with likely gains and unlikely losses, and to gamble on likely losses and unlikely gains.',
  },
  {
    id: 'longshot', title: 'Long odds',
    versions: [
      { name: 'Everyone', text: 'Which would you choose?', options: ['$10 for sure', 'A 10% chance of $100', 'A 1% chance of $1,000', 'A 0.1% chance of $10,000'], usual: [0.35, 0.15, 0.15, 0.35] },
    ],
    insight: 'All four are worth $10 on average. People who pick the last one are giving a tiny chance more weight than it deserves, which is what sells lottery tickets.',
  },
  {
    id: 'patience', title: 'Now or later',
    versions: [
      { name: 'Today', text: 'You could have $100 in cash right now. What is the smallest amount you would take in two weeks instead?', number: { low: 0, high: 10000, prefix: '$' }, usual: [145, 30] },
      { name: 'In eight weeks', text: 'You could have $100 in cash in eight weeks. What is the smallest amount you would take in ten weeks instead?', number: { low: 0, high: 10000, prefix: '$' }, usual: [113, 10] },
    ],
    insight: 'Both versions ask for the price of waiting two weeks. A higher price when the money is available today is a sign of present bias.',
  },
  {
    id: 'salary', title: 'Better than average',
    versions: [
      { name: 'A classmate', text: 'If we picked a random student from this class, what is the chance their first job after graduating pays over $90,000?', number: { low: 0, high: 100, suffix: '%' }, usual: [45, 14] },
      { name: 'You', text: 'What is the chance your first job after graduating pays over $90,000?', number: { low: 0, high: 100, suffix: '%' }, usual: [64, 16] },
    ],
    insight: 'Versions were handed out at random, so the two averages should match if people judged themselves as they judge their classmates.',
  },
];
