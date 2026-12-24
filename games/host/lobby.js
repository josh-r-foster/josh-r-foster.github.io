// The instructor's list of games and their settings. The names and descriptions are on the projector while students
// join, so they don't give away what a game is about.
const select = (label, name, options, chosen) => `<label>${label} <select name="${name}">${options.map(([value, text]) => `<option value="${value}"${value === chosen ? ' selected' : ''}>${text}</option>`).join('')}</select></label>`;
const rounds = (value, { label = 'Rounds', max = 20 } = {}) => `<label>${label} <input name="rounds" type="number" min="1" max="${max}" value="${value}" required></label>`;
const seen = select('Phones show', 'open', [[0, 'the team total'], [1, 'what each teammate did']], 0);
// Matches _games/questions.mjs.
const questions = [['framing', 'Gains and losses'], ['certainty', 'Sure things and long shots'], ['fourfold', 'Four kinds of risk'], ['longshot', 'Long odds'], ['patience', 'Now or later'], ['salary', 'First jobs']];

const groups = [
  ['Markets', [
    ['auction', 'Double auction', 'Buyers and sellers trade up to three Ivey hoodies each.', select('Each period', 'seconds', [[60, '1 minute'], [120, '2 minutes'], [180, '3 minutes'], [240, '4 minutes'], [300, '5 minutes']], 180) + rounds(5, { label: 'Periods' })],
    ['stock', 'Stock X', "Shares in a classmate's start-up pay a dividend each period and end up worth nothing.", select('Each period', 'seconds', [[30, '30 seconds'], [50, '50 seconds'], [60, '1 minute'], [90, '1.5 minutes'], [120, '2 minutes']], 50) + rounds(10, { label: 'Periods' })],
    ['surge', 'Lunch trucks', 'Trucks outside Ivey set prices, and customers buy or walk away. Every second round is a rush.', rounds(4)],
    ['menu', 'Design the menu', "Everyone prices two plans for a case-prep app, then shops from classmates' menus.", rounds(3)],
    ['curse', 'Start-up auction', 'Sealed bids for a start-up that nobody can value exactly.', select('Bidders in each auction', 'size', [[3, 'About 3'], [5, 'About 5'], [8, 'About 8'], [150, 'The whole class']], 5) + rounds(4)],
  ]],
  ['Strategy and teams', [
    ['ultimatum', 'Ultimatum game', 'Two classmates split a case competition prize. One makes an offer, and the other accepts it or leaves them both with nothing.', select('Prize', 'pot', [[10, '$10'], [20, '$20'], [100, '$100']], 100) + rounds(4)],
    ['guess', 'Guess 2/3 of the average', 'Everyone picks a number from 0 to 100. The closest to the target wins.', select('Target', 'fraction', [['1/2', '1/2 of average'], ['2/3', '2/3 of average'], ['4/3', '4/3 of average']], '2/3') + rounds(3)],
    ['agent', 'Hire an agent', 'Founders offer a classmate a wage and a bonus to run a launch.', select('Founders', 'visible', [[0, "can't see effort"], [1, 'can see effort']], 0) + rounds(4)],
    ['commons', 'Coffee chats', 'Learning teams of four share 160 alumni.', select('Each round', 'seconds', [[30, '30 seconds'], [45, '45 seconds'], [60, '1 minute'], [90, '1.5 minutes']], 45) + seen + rounds(5)],
    ['teamwork', 'Learning team hours', 'Teams of six split their week between a group report and their own job search.', seen + rounds(5)],
    ['herd', 'Hit or flop?', 'Teams of six take turns judging a start-up.', rounds(4)],
  ]],
  ['Judgment', [
    ['hoodie', "What's your hoodie worth?", 'Half the class is given an Ivey hoodie, and everyone names a price.', rounds(1)],
    ['sure', 'How sure are you?', 'Ten facts, and a range for each. A second round uses ten new facts.', rounds(1, { max: 2 })],
    ['choice', 'Quick questions', 'One question a round, with the results after the last one.', `${questions.map(([id, title], i) => `<label class="check"><input type="checkbox" name="questions" value="${id}"${i ? '' : ' checked'}> ${title}</label>`).join('')}<input type="hidden" name="rounds" value="1">`],
  ]],
];

export const gameList = `<div class="game-list">${groups.map(([title, games]) => `<h3>${title}</h3>${games.map(([type, name, about, settings]) => `<details name="game"><summary>${name}</summary>
  <form data-game="${type}"><p>${about}</p>${settings}<button class="button">Choose</button></form></details>`).join('')}`).join('')}</div>`;

export function settingsOf(form) {
  const data = new FormData(form);
  const settings = Object.fromEntries([...data].map(([name, value]) => [name, Number.isNaN(Number(value)) ? value : Number(value)]));
  return form.dataset.game === 'choice' ? { ...settings, questions: data.getAll('questions') } : settings;
}
