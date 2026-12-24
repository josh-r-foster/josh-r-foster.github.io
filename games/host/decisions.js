// Projector screens for the games built on _games/decisions.mjs, and for Coffee chats. Each game has a name, rules for
// the first screen, what the class is deciding in each stage, and its results:
//   round(game, i)   one round's results. With several rounds, the instructor can switch between them
//   overall(game)    results across rounds, shown below
//   prediction(game) what the theory says, shown when the instructor asks for it
//   table(game)      column names and rows for the table view
//   data(game)       column names and rows for the download
import { escapeHtml, fill, millions, money, plural } from '../shared.js';
import { binsOf, histogram, legend, linesChart, range, scatterChart } from './charts.js';

const total = (values) => values.reduce((sum, value) => sum + value, 0);
const mean = (values) => (values.length ? total(values) / values.length : null);
const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.ceil((sorted.length - 1) / 2)]) / 2;
};
const share = (values, test) => (values.length ? values.filter(test).length / values.length : null);
const percent = (value) => (value === null ? '–' : `${Math.round(value * 100)}%`);
const tenth = (value) => (value === null ? '–' : String(Math.round(value * 10) / 10));
const dollars = (value) => (value === null ? '–' : money(Math.round(value * 100) / 100));
const tiles = (items) => `<dl class="tiles">${items.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
const bars = (items) => `<div class="bars">${items.map(([name, value]) => `<p><span>${escapeHtml(name)}</span><i style="width:${Math.round((value ?? 0) * 100)}%"></i><b>${percent(value)}</b></p>`).join('')}</div>`;
const none = '<p>Nobody finished this round.</p>';
const roundNames = ({ rounds }) => rounds.map((_, i) => String(i + 1));
// Spreads dots that share a column sideways, the same way every time a chart is drawn.
const nudge = (i, count) => (count < 2 ? 0 : (((i * 7) % count) / (count - 1) - 0.5) * 0.5);

const hoodie = {
  name: "What's your hoodie worth?",
  heading: 'What would you trade it for?',
  rules: () => ['Half of you are about to be given an Ivey hoodie to keep. Your phone says who.', 'Owners name the least they would sell theirs for. Everyone else names the most they would pay for one.',
    'One price is set where the two sides meet, and everyone trades at that price.', 'Your own number only decides whether you trade, so be honest.'],
  stages: { value: ['Name your price', 'prices in'] },
  round({ rounds }, i) {
    const { answers, price, trades } = rounds[i];
    if (!answers.length) return none;
    const amounts = (side) => answers.filter((answer) => answer.side === side).map(({ amount }) => amount);
    const [owners, buyers] = [amounts('owner'), amounts('buyer')];
    const highest = Math.max(100, ...answers.map(({ amount }) => amount));
    const size = highest > 100 ? 10 : 5;
    const bins = binsOf(Math.ceil(highest / size) * size, size).map(([first, last]) => {
      const inside = (amount) => amount >= first && amount <= last;
      const [accepted, rejected] = [owners.filter(inside).length, buyers.filter(inside).length];
      return { accepted, rejected, name: money(first), tip: `${range([first, last], money)}: ${plural(accepted, 'owner')}, ${plural(rejected, 'buyer')}` };
    });
    return `${tiles([['Owners, median', dollars(median(owners))], ['Buyers, median', dollars(median(buyers))], ['Market price', dollars(price)], ['Hoodies traded', `${trades} of ${owners.length}`]])}
      ${legend([['accepted', 'Least an owner would take'], ['rejected', 'Most a buyer would pay']])}${histogram('Prices named by owners and by buyers', bins, ['accepted', 'rejected'], { x: 'Price named', y: 'Players' })}`;
  },
  prediction: () => '<b>If owning it made no difference:</b> the hoodies went out at random, so owners and buyers would name about the same prices, and about half of the hoodies would change hands. A gap between the two medians is the endowment effect.',
  table: ({ rounds }) => [['Round', 'Median owner', 'Median buyer', 'Market price', 'Trades'], rounds.map(({ answers, price, trades }, i) => [
    i + 1, ...['owner', 'buyer'].map((side) => dollars(median(answers.filter((answer) => answer.side === side).map(({ amount }) => amount)))), dollars(price), trades])],
  data: ({ rounds }) => [['round', 'player', 'side', 'price_named', 'traded', 'market_price', 'simulated'], rounds.flatMap(({ answers, price }, i) => answers.map((a) => [i + 1, a.name, a.side, a.amount, a.traded, price, a.simulated]))],
};

const sure = {
  name: 'How sure are you?',
  heading: 'How many ranges held the answer?',
  rules: () => ["You'll get ten questions, at your own pace. Don't look anything up.", "For each one, give a low number and a high number that you're 90% sure the answer falls between."],
  stages: { range: ['Give ten ranges', 'ranges in'] },
  round({ rounds }, i) {
    const { scores, questions } = rounds[i];
    const bins = Array.from({ length: 11 }, (_, right) => {
      const accepted = scores.filter((score) => score === right).length;
      return { accepted, name: right, tip: `${right} right: ${plural(accepted, 'player')}` };
    });
    return `${tiles([['Average', scores.length ? `${tenth(mean(scores))} of 10` : '–'], ['Got nine or ten', percent(share(scores, (score) => score >= 9))], ['Players who finished', scores.length]])}
      ${histogram('How many of their ten ranges held the answer', bins, ['accepted'], { x: 'Ranges that held the answer', y: 'Players' })}
      <h2>Ranges that held each answer</h2>${bars(questions.map(({ text, answer, year, answers, hits }) => [`${text} ${year ? answer : answer.toLocaleString('en-CA')}`, answers ? hits / answers : null]))}`;
  },
  prediction: () => "<b>If people knew how much they didn't know:</b> a range you're 90% sure about should hold the answer nine times out of ten, so the average would be close to 9.",
  table: ({ rounds }) => [['Round', 'Question', 'Answer', 'Ranges', 'Held the answer'], rounds.flatMap(({ questions }, i) => questions.map((q) => [i + 1, escapeHtml(q.text), q.answer, q.answers, q.hits]))],
  data: ({ rounds }) => [['round', 'player', 'question', 'answer', 'low', 'high', 'right', 'simulated'], rounds.flatMap(({ answers }, i) => answers.map((a) => [i + 1, a.name, a.question, a.answer, a.low, a.high, a.right, a.simulated]))],
};

const curse = {
  name: 'Start-up auction',
  heading: 'Did the winners win?',
  rules: ({ terms }) => [`An Ivey start-up is for sale. It's worth the same to everyone, somewhere from ${millions(terms.lowest)} to ${millions(terms.highest)}, but nobody knows exactly how much.`,
    `Your phone shows a private estimate that is within ${millions(terms.noise)} of the true value.`, terms.size > 100 ? 'The whole class bids in one auction.' : `You're bidding against a few classmates, in groups of about ${terms.size}.`, 'The highest bid wins and pays what it bid. The winner earns the true value minus the bid.'],
  stages: { bid: ['Place your bid', 'bids in'] },
  round({ rounds, terms, revealed }, i) {
    const auctions = rounds[i].filter(({ price }) => price !== null);
    if (!auctions.length) return none;
    const bids = auctions.flatMap((auction) => auction.bids.map((bid) => ({ ...bid, value: auction.value })));
    const profits = auctions.map(({ profit }) => profit);
    const cautious = [...new Map(bids.map(({ estimate, cautious: bid }) => [estimate, bid])).entries()].sort(([a], [b]) => a - b).map(([estimate, bid]) => [estimate, Math.max(0, bid)]);
    const up = { title: 'Bid', low: 0, high: Math.max(terms.highest, ...bids.map(({ bid }) => bid)), format: millions };
    return `${tiles([["Winners' average profit", millions(mean(profits))], ['Winners who lost money', `${profits.filter((profit) => profit < 0).length} of ${profits.length}`], ['Won by the highest estimate', percent(share(auctions, ({ topEstimateWon }) => topEstimateWon))], ['Bids above the true value', percent(share(bids, ({ bid, value }) => bid > value))]])}
      ${legend([['rejected round', 'Winning bid'], ['accepted round', 'Other bids'], ...(revealed ? [['reference', 'Bid that allows for the curse']] : [])])}
      ${scatterChart('Bids by private estimate', {
        x: { title: 'Private estimate', low: 0, high: terms.highest, format: millions }, y: up,
        points: bids.sort((a, b) => a.won - b.won).map(({ name, estimate, bid, value, won }) => ({ x: estimate, y: bid, kind: won ? 'rejected' : 'accepted', tip: `${name} bid ${millions(bid)} on an estimate of ${millions(estimate)}. True value ${millions(value)}` })),
        lines: revealed ? [{ kind: 'reference', corners: cautious }] : [],
      })}`;
  },
  prediction: ({ terms }) => `<b>The winner's curse:</b> the winner is usually whoever got the most optimistic estimate, so bidding close to your estimate means overpaying when you win. With equally careful rivals, the best bid is about ${millions(terms.noise)} below your estimate.`,
  table: ({ rounds }) => [['Round', 'Auction', 'Bidders', 'True value', 'Winning bid', "Winner's profit"], rounds.flatMap((auctions, i) => auctions.map((a, j) => [i + 1, j + 1, a.bidders, millions(a.value), millions(a.price), a.price === null ? '–' : millions(a.profit)]))],
  data: ({ rounds }) => [['round', 'auction', 'player', 'true_value', 'estimate', 'bid', 'won', 'simulated'], rounds.flatMap((auctions, i) => auctions.flatMap((a, j) => a.bids.map((b) => [i + 1, j + 1, b.name, a.value, b.estimate, b.bid, b.won, b.simulated])))],
};

const surge = {
  name: 'Lunch trucks',
  heading: 'What happened when the rush came?',
  rules: ({ terms }) => ['A few of you run lunch trucks. Everyone else is a hungry customer.', `Trucks set a price first. Each lunch costs ${money(terms.cost)} to make, and a truck can only make so many.`, 'Customers then buy from one truck or walk away. They earn what lunch is worth to them minus the price.', 'Some days are ordinary. Others are a rush.'],
  stages: { price: ['Trucks are setting prices', 'prices posted'], buy: ['Customers are choosing', 'customers done'] },
  news: ({ rush }) => (rush ? 'It’s exam week and there’s a rush. Lunch is worth more than usual to customers.' : 'It’s an ordinary day.'),
  overall({ rounds, revealed }) {
    const on = (rush) => rounds.filter((round) => round.rush === rush);
    const price = (rush) => mean(on(rush).flatMap(({ trucks }) => trucks.map((truck) => truck.price)));
    const walked = (rush) => { const could = total(on(rush).map(({ couldGain }) => couldGain)); return could ? total(on(rush).map((round) => round.walked)) / could : null; };
    const trucks = rounds.flatMap((round, i) => round.trucks.map((truck, j) => ({ ...truck, round: i, rush: round.rush, place: i + nudge(j, round.trucks.length) })));
    if (!trucks.length) return none;
    return `${tiles([['Average price, ordinary', dollars(price(false))], ['Average price, rush', dollars(price(true))], ['Walked away from a gain, ordinary', percent(walked(false))], ['Walked away from a gain, rush', percent(walked(true))]])}
      ${legend([['accepted round', 'Truck on an ordinary day'], ['rejected round', 'Truck in a rush'], ...(revealed ? [['reference', 'Price that clears the market']] : [])])}
      ${scatterChart('Price set by each truck in each round', {
        x: { title: 'Round', low: -0.5, high: rounds.length - 0.5, names: rounds.map((_, i) => i + 1) }, y: { title: 'Price', low: 0, high: Math.max(12, ...trucks.map((truck) => truck.price)), format: money },
        points: trucks.map((truck) => ({ x: truck.place, y: truck.price, kind: truck.rush ? 'rejected' : 'accepted', tip: `${truck.name}: ${money(truck.price)}, sold ${truck.sold} of ${truck.capacity}` })),
        lines: revealed ? rounds.flatMap(({ predicted }, i) => (predicted === null ? [] : [{ kind: 'reference', corners: [[i - 0.4, predicted], [i + 0.4, predicted]] }])) : [],
      })}<p class="note">Someone walks away from a gain when a truck still had lunch for less than it was worth to them.</p>`;
  },
  prediction: () => "<b>If only prices mattered:</b> trucks would charge more in a rush, because they can't make more lunches, and everyone who gained from buying would buy. Customers who walk away from a gain are reacting to something else, such as whether the price feels fair.",
  table: ({ rounds }) => [['Round', 'Demand', 'Average price', 'Clearing price', 'Lunches sold', 'Customers', 'Walked away from a gain'], rounds.map((r, i) => [i + 1, r.rush ? 'Rush' : 'Ordinary', dollars(r.average), dollars(r.predicted), r.sold, r.customers, `${r.walked} of ${r.couldGain}`])],
  data: ({ rounds }) => [['round', 'rush', 'market', 'truck', 'price', 'sold', 'capacity', 'profit', 'simulated'], rounds.flatMap((r, i) => r.trucks.map((t) => [i + 1, r.rush, t.market, t.name, t.price, t.sold, t.capacity, t.profit, t.simulated]))],
};

const menu = {
  name: 'Design the menu',
  heading: 'Which menus made money?',
  rules: ({ terms: { worth, costs } }) => ["You've built an app that helps Ivey students prep cases. Set one price for Basic and one for Premium.",
    `A casual user values Basic at ${money(worth.casual.basic)} and Premium at ${money(worth.casual.premium)}. A power user values them at ${money(worth.power.basic)} and ${money(worth.power.premium)}.`,
    `Basic costs you ${money(costs.basic)} a customer and Premium costs ${money(costs.premium)}. You can't tell which kind of user a customer is.`, "Then you'll shop from a few classmates' menus. Buy whichever plan leaves you better off, or nothing."],
  stages: { price: ['Price your two plans', 'menus ready'], shop: ['Go shopping', 'visits made'] },
  round({ rounds, terms, best, revealed }, i) {
    const menus = rounds[i].filter(({ profit }) => profit !== null);
    if (!menus.length) return none;
    const separates = ({ picks }) => picks.power.length > 0 && picks.power.every((plan) => plan === 'premium') && !picks.casual.includes('premium');
    const [top] = [...menus].sort((a, b) => b.profit - a.profit);
    const { casual, power } = terms.worth;
    const highest = Math.max(45, ...menus.flatMap(({ basic, premium }) => [basic, premium]));
    return `${tiles([['Average profit', dollars(mean(menus.map(({ profit }) => profit)))], ['Best menu', `${money(top.basic)} and ${money(top.premium)}`], ['Its profit', dollars(top.profit)], ...(revealed ? [['Highest possible', dollars(best)]] : [])])}
      <p class="note">Profit is per pair of customers, one casual and one power user.</p>
      ${legend([['accepted round', 'Only power users bought Premium'], ['rejected round', 'Any other outcome'], ...(revealed ? [['reference', 'Limits for the best menu']] : [])])}
      ${scatterChart('Menus by the price of Basic and of Premium', {
        x: { title: 'Price of Basic', low: 0, high: highest, format: money }, y: { title: 'Price of Premium', low: 0, high: highest, format: money },
        points: menus.map((m) => ({ x: m.basic, y: m.premium, kind: separates(m) ? 'accepted' : 'rejected', tip: `${m.name}: Basic ${money(m.basic)}, Premium ${money(m.premium)}, profit ${dollars(m.profit)}` })),
        lines: revealed ? [{ kind: 'reference', corners: [[casual.basic, 0], [casual.basic, highest]] }, { kind: 'reference', corners: [[0, power.premium - power.basic], [power.basic, power.premium], [highest, power.premium]] }] : [],
      })}`;
  },
  prediction({ terms: { worth: { casual, power } }, best }) {
    const premium = power.premium - (power.basic - casual.basic);
    return `<b>The best menu is ${money(casual.basic)} and ${money(premium)}:</b> Basic takes everything a casual user will pay. That leaves a power user ${money(power.basic - casual.basic)} better off buying Basic, so Premium has to leave them at least as much. Charge the full ${money(power.premium)} and they switch to Basic. Together the two bring in ${money(best)}.`;
  },
  table: ({ rounds }) => [['Round', 'Menus', 'Average Basic', 'Average Premium', 'Average profit'], rounds.map((menus, i) => [i + 1, menus.length, ...['basic', 'premium', 'profit'].map((key) => dollars(mean(menus.map((m) => m[key]).filter((value) => value !== null))))])],
  data: ({ rounds }) => [['round', 'player', 'basic', 'premium', 'casual_users_bought', 'power_users_bought', 'profit_per_pair', 'simulated'], rounds.flatMap((menus, i) => menus.map((m) => [i + 1, m.name, m.basic, m.premium, ...['casual', 'power'].map((kind) => m.picks[kind].map((plan) => plan ?? 'nothing').join(' / ')), m.profit, m.simulated]))],
};

const agent = {
  name: 'Hire an agent',
  heading: 'Which contracts got people working?',
  rules: ({ terms, visible }) => [`One of you is a founder with a launch to run. It brings in ${money(terms.success)} if it succeeds and ${money(terms.failure)} if it flops. Playing it safe brings in ${money(terms.safe)}.`,
    `Founders can offer a classmate a wage, plus a bonus if the launch succeeds. The other job on the table pays ${money(terms.outside)}.`,
    `Working hard costs ${money(terms.effortCost)} and succeeds ${percent(terms.chance.high)} of the time. Taking it easy is free and succeeds ${percent(terms.chance.low)} of the time.`,
    visible ? 'Founders can see how hard their hire works, and can require hard work. Breaking the contract forfeits all pay.' : 'Founders never find out how hard their hire worked.'],
  stages: { offer: ['Founders are writing offers', 'offers made'], reply: ['Take it or leave it?', 'answers in'] },
  round({ rounds, terms, visible, revealed }, i) {
    const pairs = rounds[i];
    if (!pairs.length) return none;
    const offers = pairs.filter(({ safe }) => !safe);
    const hired = offers.filter(({ reply }) => reply !== 'decline');
    const kinds = { high: 'accepted', low: 'rejected', decline: 'declined' };
    const says = { high: 'worked hard', low: 'took it easy', decline: 'turned it down' };
    const { chance, effortCost, outside } = terms;
    const bonus = effortCost / (chance.high - chance.low);
    const highest = Math.max(60, ...offers.flatMap((offer) => [offer.wage, offer.bonus]));
    const wageFor = (extra, effort) => outside + (effort === 'high' ? effortCost : 0) - chance[effort] * extra;
    // Left of the frontier the other job pays more. With hidden effort it bends where hard work becomes worthwhile.
    const frontier = visible ? [[wageFor(0, 'high'), 0], [0, wageFor(0, 'high') / chance.high]] : [[wageFor(0, 'low'), 0], [wageFor(bonus, 'low'), bonus], [0, wageFor(0, 'high') / chance.high]];
    return `${tiles([['Founders who made an offer', percent(offers.length / pairs.length)], ['Offers accepted', percent(share(offers, ({ reply }) => reply !== 'decline'))], ['Hires who worked hard', percent(share(hired, ({ reply }) => reply === 'high'))],
      ['Founders earned', dollars(mean(pairs.map(({ founderEarned }) => founderEarned)))], ['Classmates earned', dollars(mean(pairs.map(({ workerEarned }) => workerEarned)))]])}
      ${legend([['accepted round', 'Worked hard'], ['rejected round', 'Took it easy'], ['declined', 'Turned it down'], ...(revealed ? [['reference', visible ? 'Least it takes to be accepted' : 'Least it takes to be accepted, and to get hard work']] : [])])}
      ${scatterChart('Contracts by wage and bonus', {
        x: { title: 'Wage', low: 0, high: highest, format: money }, y: { title: 'Bonus', low: 0, high: highest, format: money },
        points: offers.map((o) => ({ x: o.wage, y: o.bonus, kind: kinds[o.reply], tip: `${money(o.wage)} plus ${money(o.bonus)}: ${o.worker} ${says[o.reply]}${o.reply === 'decline' ? '' : o.success ? ', success' : ', flop'}` })),
        lines: revealed ? [{ kind: 'reference', corners: frontier }, ...(visible ? [] : [{ kind: 'reference', corners: [[0, bonus], [highest, bonus]] }])] : [],
      })}`;
  },
  prediction({ terms, visible }) {
    const { chance, effortCost, outside } = terms;
    if (visible) return `<b>When effort is visible:</b> founders can simply require hard work. A wage of about ${money(outside + effortCost)} covers the other job and the cost of the effort, and no bonus is needed.`;
    const bonus = effortCost / (chance.high - chance.low);
    return `<b>When effort is hidden:</b> only a bonus gets people working. Hard work costs ${money(effortCost)} and raises the chance of success by ${percent(chance.high - chance.low)}, so it takes a bonus of at least ${money(bonus)}. The wage then only has to make the deal beat the other job, which takes about ${money(Math.ceil(outside + effortCost - chance.high * bonus))}.`;
  },
  table: ({ rounds }) => [['Round', 'Pairs', 'Offers', 'Accepted', 'Worked hard', 'Average wage', 'Average bonus'], rounds.map((pairs, i) => {
    const offers = pairs.filter(({ safe }) => !safe);
    const hired = offers.filter(({ reply }) => reply !== 'decline');
    return [i + 1, pairs.length, offers.length, hired.length, hired.filter(({ reply }) => reply === 'high').length, dollars(mean(offers.map(({ wage }) => wage))), dollars(mean(offers.map(({ bonus }) => bonus)))];
  })],
  data: ({ rounds, visible }) => [['round', 'effort_visible', 'founder', 'worker', 'played_safe', 'wage', 'bonus', 'hard_work_required', 'answer', 'success', 'founder_earned', 'worker_earned', 'simulated'],
    rounds.flatMap((pairs, i) => pairs.map((p) => [i + 1, visible, p.founder, p.worker, Boolean(p.safe), p.wage, p.bonus, p.required, p.reply, p.success, p.founderEarned, p.workerEarned, p.simulated]))],
};

const choice = {
  name: 'Quick questions',
  heading: 'What did the class choose?',
  rules: () => ["There are no right answers. Go with what you'd really do.", "Don't compare phones until everyone is finished."],
  stages: { answer: ['Answer on your phone', 'answers in'] },
  tab: ({ title }) => title,
  round({ rounds, revealed }, i) {
    const { title, versions, answers, insight } = rounds[i];
    const given = (version) => answers.filter((answer) => answer.version === version).map(({ answer }) => answer);
    const [{ number }] = versions;
    const format = (value) => (value === null ? '–' : `${number.prefix ?? ''}${tenth(value)}${number.suffix ?? ''}`);
    const intro = versions.length > 1 ? `<p>Phones were randomly split between ${versions.length} versions of this question.</p>` : '';
    let results;
    if (number) {
      const all = answers.map(({ answer }) => answer);
      // One enormous answer shouldn't flatten everyone else's.
      const high = Math.max(1, Math.min(Math.max(1, ...all), number.suffix ? number.high : 3 * (median(all) || 1)));
      const above = all.filter((answer) => answer > high).length;
      results = `<div class="versions">${versions.map(({ name, text }, version) => `<div><h3>${name}</h3><p>${escapeHtml(text)}</p>${tiles([['Average', format(mean(given(version)))], ['Median', format(median(given(version)))], ['Answers', given(version).length]])}</div>`).join('')}</div>
        ${scatterChart('Every answer, by version', {
          x: { title: 'Version', low: -0.5, high: versions.length - 0.5, names: versions.map(({ name }) => name) }, y: { title: 'Answer', low: 0, high, format },
          points: versions.flatMap((_, version) => given(version).map((answer, j, list) => ({ x: version + nudge(j, list.length), y: answer, kind: 'accepted', tip: format(answer) }))),
        })}${above ? `<p class="note">${plural(above, 'answer')} above ${format(high)} ${above === 1 ? 'is' : 'are'} drawn on the top edge.</p>` : ''}`;
    } else {
      results = `<div class="versions">${versions.map(({ name, options }, version) => `<div class="bars"><h3>${name} <span class="note">${plural(given(version).length, 'answer')}</span></h3>${bars(options.map((label, option) => [label, share(given(version), (answer) => answer === option)]))}</div>`).join('')}</div>`;
    }
    return `<h2>${title}</h2>${intro}${results}${revealed ? `<p class="prediction">${insight}</p>` : ''}`;
  },
  table: ({ rounds }) => [['Question', 'Version', 'Answer', 'Players'], rounds.flatMap(({ title, versions, answers }) => versions.flatMap(({ name, options }, version) => {
    const given = answers.filter((answer) => answer.version === version).map(({ answer }) => answer);
    return options ? options.map((label, option) => [title, name, label, given.filter((answer) => answer === option).length]) : [[title, name, `Average ${tenth(mean(given))}`, given.length]];
  }))],
  data: ({ rounds }) => [['question', 'version', 'player', 'answer', 'simulated'], rounds.flatMap(({ title, versions, answers }) => answers.map((a) => [title, versions[a.version].name, a.name, versions[a.version].options?.[a.answer] ?? a.answer, a.simulated]))],
};

// Each team's line in grey behind the class average.
const teamLines = (rounds, valueOf) => {
  const teams = [...new Set(rounds.flat().map(({ team }) => team))];
  return teams.map((team) => ({ kind: 'faint', name: `Team ${team}`, values: rounds.map((round) => { const found = round.find((other) => other.team === team); return found ? valueOf(found) : null; }) }));
};

const commons = {
  name: 'Coffee chats',
  heading: 'Did the network last?',
  rules: ({ terms, seconds }) => [`Your learning team of about ${terms.teamSize} shares ${terms.pool} alumni who are happy to have a coffee chat. Book as many as you like. Every chat is a point for you.`,
    `A round ends after ${seconds} seconds, or once everyone has stopped.`, `Alumni you leave alone recommend your team to a friend, so whoever is left doubles before the next round, up to ${terms.pool}.`, 'Get as many chats as you can for yourself.'],
  playing: ['Book your coffee chats', 'players stopped'],
  overall({ rounds, best, terms, revealed }) {
    const teams = rounds.at(-1);
    const booked = (team) => total(rounds.flatMap((round) => round.filter((other) => other.team === team.team).flatMap(({ members }) => members.map(({ taken }) => taken))));
    const totals = teams.map(booked);
    return `${tiles([['Average team booked', tenth(mean(totals))], ['Best team booked', Math.max(...totals)], ...(revealed ? [['Most a team could book', best]] : []), ['Teams that ran out before the last round', `${teams.filter(({ start }) => !start).length} of ${teams.length}`]])}
      ${legend([['main', 'Class average'], ['faint', 'Each team']])}${linesChart('Alumni available to each team at the start of each round', {
        names: roundNames({ rounds }), title: 'Round', up: { title: 'Alumni at the start of the round', low: 0, high: terms.pool, format: (value) => tenth(value) },
        series: [...teamLines(rounds, ({ start }) => start), { kind: 'main', name: 'Class average', values: rounds.map((round) => mean(round.map(({ start }) => start))) }],
      })}`;
  },
  prediction: ({ terms, best, rounds }) => `<b>What a team could do together:</b> book ${terms.pool / 2} each round, so the network refills to ${terms.pool}, then book everyone in the last round. That is ${best} chats over ${plural(rounds.length, 'round')}. Each member gains from booking one more now, while the whole team bears the cost later. That is the tragedy of the commons.`,
  table: ({ rounds }) => [['Round', 'Team', 'Alumni at the start', 'Booked', 'Left'], rounds.flatMap((teams, i) => teams.map((t) => [i + 1, t.team, t.start, t.start - t.left, t.left]))],
  data: ({ rounds }) => [['round', 'team', 'player', 'booked', 'alumni_at_start', 'alumni_left', 'simulated'], rounds.flatMap((teams, i) => teams.flatMap((t) => t.members.map((m) => [i + 1, t.team, m.name, m.taken, t.start, t.left, m.simulated])))],
};

const callName = { hit: 'Hit', flop: 'Flop' };
const herd = {
  name: 'Hit or flop?',
  heading: 'Did your team follow the crowd?',
  rules: ({ terms }) => ['Your learning team is sizing up a start-up that is either a hit or a flop. Both are equally likely.', `You'll take turns. On yours, you get a private tip that is right ${percent(terms.accuracy)} of the time, and you see the calls made before you.`,
    'Then you make your call, and your team sees it. Never tell them your tip.', `If your call is right, you earn ${terms.prize} points.`],
  stages: { call: ['Make your call, in turn', 'calls made'] },
  round({ rounds }, i) {
    const teams = rounds[i].filter(({ made }) => made.length);
    if (!teams.length) return none;
    const calls = teams.flatMap(({ made, truth }) => made.map((call) => ({ ...call, truth })));
    const herds = teams.filter((team) => team.herd);
    return `${tiles([['Right calls', percent(share(calls, ({ call, truth }) => call === truth))], ['Went against their own tip', percent(share(calls, ({ call, tip }) => call !== tip))], ['Teams that herded', `${herds.length} of ${teams.length}`], ['Herded the wrong way', `${herds.filter((team) => team.herd !== team.truth).length} of ${herds.length}`]])}
      ${legend([['accepted', 'Called it a hit'], ['rejected', 'Called it a flop']])}<p class="note">A dashed border marks a call against the player's own tip.</p>
      <ul class="herds">${teams.map(({ team, truth, made, herd: on }) => `<li><p><b>Team ${team}</b>, really a ${truth}${on ? `, herded on ${on}` : ''}</p>
        <p class="calls">${made.map(({ name, call, tip }) => `<span class="${call} ${call === tip ? '' : 'against'}" data-tip="${escapeHtml(name)}: tip said ${tip}, called ${call}">${callName[call]}</span>`).join('')}</p></li>`).join('')}</ul>`;
  },
  overall({ rounds }) {
    const teams = rounds.flat();
    const longest = Math.max(1, ...teams.map(({ made }) => made.length));
    const at = (place, test) => share(teams.filter(({ made }) => made[place]), (team) => test(team.made[place], team));
    const places = Array.from({ length: longest }, (_, place) => place);
    return `<h2>By place in the order</h2>${legend([['main', 'Right calls'], ['second', 'Went against their own tip']])}${linesChart('Share of calls that were right, and that went against the caller’s own tip, by place in the order', {
      names: places.map((place) => String(place + 1)), title: 'Place in the order', up: { title: 'Share of players', low: 0, high: 1, format: percent },
      series: [{ kind: 'main', name: 'Right', values: places.map((place) => at(place, ({ call }, { truth }) => call === truth)) }, { kind: 'second', name: 'Against own tip', values: places.map((place) => at(place, ({ call, tip }) => call !== tip)) }],
    })}`;
  },
  prediction: () => '<b>How a cascade starts:</b> two matching calls in a row outweigh any one tip, so from then on it makes sense to follow the team whatever your own tip says. Later calls then add no new information, and a team can be confidently wrong.',
  table: ({ rounds }) => [['Round', 'Team', 'Truth', 'Calls', 'Tips'], rounds.flatMap((teams, i) => teams.map((t) => [i + 1, t.team, callName[t.truth], t.made.map(({ call }) => callName[call]).join(', '), t.made.map(({ tip }) => callName[tip]).join(', ')]))],
  data: ({ rounds }) => [['round', 'team', 'place', 'player', 'tip', 'call', 'truth', 'simulated'], rounds.flatMap((teams, i) => teams.flatMap((t) => t.made.map((m, place) => [i + 1, t.team, place + 1, m.name, m.tip, m.call, t.truth, m.simulated])))],
};

const teamwork = {
  name: 'Learning team hours',
  heading: 'How much went to the team?',
  rules: ({ terms }) => [`Your learning team has a report due, and you're also looking for a job. Split your ${terms.hours} hours between them.`, `Every hour anyone puts into the report earns each person on the team ${plural(terms.team, 'point')}.`,
    `Every hour you put into your own job search earns you ${terms.own} points, and nobody else gets anything.`, 'Earn as many points as you can.'],
  stages: { hours: ['Split your hours', 'choices in'] },
  overall({ rounds, terms }) {
    const hours = (round) => round.flatMap(({ members }) => members.map((member) => member.hours));
    const everyone = rounds.flat().flatMap(({ members }) => members);
    if (!everyone.length) return none;
    return `${tiles([['Hours for the team, first round', tenth(mean(hours(rounds[0])))], ...(rounds.length > 1 ? [['Hours for the team, last round', tenth(mean(hours(rounds.at(-1))))]] : []), ['Average points a round', tenth(mean(everyone.map(({ earned }) => earned)))], ['Gave nothing', percent(share(everyone, (member) => !member.hours))]])}
      ${legend([['main', 'Class average'], ['faint', 'Each team']])}${linesChart('Average hours each player gave the team report in each round', {
        names: roundNames({ rounds }), title: 'Round', up: { title: 'Hours for the team', low: 0, high: terms.hours, format: tenth },
        series: [...teamLines(rounds, ({ members }) => mean(members.map((member) => member.hours))), { kind: 'main', name: 'Class average', values: rounds.map((round) => mean(hours(round))) }],
      })}`;
  },
  prediction: ({ terms }) => `<b>The free-rider problem:</b> an hour on the report earns you ${plural(terms.team, 'point')} and an hour on your job search earns you ${terms.own}, so everyone is better off giving nothing. That earns ${terms.own * terms.hours} points each. A team of six that gave every hour would earn ${6 * terms.team * terms.hours} each.`,
  table: ({ rounds }) => [['Round', 'Team', 'Members', 'Average hours', 'Average points'], rounds.flatMap((teams, i) => teams.map((t) => [i + 1, t.team, t.members.length, tenth(mean(t.members.map((m) => m.hours))), tenth(mean(t.members.map((m) => m.earned)))]))],
  data: ({ rounds }) => [['round', 'team', 'player', 'team_hours', 'points', 'simulated'], rounds.flatMap((teams, i) => teams.flatMap((t) => t.members.map((m) => [i + 1, t.team, m.name, m.hours, m.earned, m.simulated])))],
};

export const decisionGames = { hoodie, sure, curse, surge, menu, agent, choice, commons, herd, teamwork };
const isSimulated = (value) => Boolean(value && typeof value === 'object' && (value.simulated === true || Object.values(value).some(isSimulated)));

export function decisionScreens({ screen, showBreak, resultActions, actionButton, status, table, simulatedNote }) {
  function show(rules, game) {
    const { type, phase, round, planned, revealed, stage } = game;
    if (phase === 'intro') {
      return screen(`${type}/intro`, `<h1>${rules.name}</h1><ol class="rules">${rules.rules(game).map((rule) => `<li>${rule}</li>`).join('')}</ol>
        ${status}<div class="actions">${actionButton('begin', 'Start round 1')}${actionButton('finish', 'Back', 'secondary')}</div>`);
    }
    if (phase === 'playing') {
      const [heading, counted] = rules.playing ?? rules.stages[stage];
      const timed = game.remaining !== undefined;
      const last = !rules.stages || Object.keys(rules.stages).at(-1) === stage;
      screen(`${type}/playing/${round}/${stage}`, `<div class="market-head"><div><p class="label">${rules.name} · Round ${round} of ${planned}</p><h1>${heading}</h1></div>${timed ? '<b class="clock" data-fill="clock"></b>' : ''}</div>
        ${rules.news ? `<p class="next">${rules.news(game)}</p>` : ''}<div class="progress"><p><b data-fill="done"></b><span>${counted}</span></p></div>
        ${status}<div class="actions">${actionButton('end', last ? 'End round now' : 'Move on without the rest', 'secondary')}</div>`);
      return fill({ done: `${game.done} of ${game.needed}` });
    }
    if (!game.complete) return showBreak(game, rules.name, 'Round');
    const { rounds } = game;
    const tabs = rules.round && rounds.length > 1;
    const [heads, rows] = rules.table(game);
    return screen(`${type}/results/${round}/${revealed}`, `<p class="label">${rules.name} · ${plural(round, 'round')}</p><h1>${rules.heading}</h1>
      ${tabs ? `<div class="actions" role="group" aria-label="Round shown">${rounds.map((item, i) => `<button class="button secondary" data-scope="${i}" aria-pressed="${!i}">${rules.tab?.(item) ?? `Round ${i + 1}`}</button>`).join('')}</div>` : ''}
      ${rules.round ? '<div id="results"></div>' : ''}${rules.overall?.(game) ?? ''}
      ${revealed && rules.prediction ? `<p class="prediction">${rules.prediction(game)}</p>` : ''}
      ${isSimulated(rounds) ? simulatedNote : ''}${table(heads, rows)}${resultActions(game, 'round', !game.final)}`, (app) => {
      if (!rules.round) return;
      const draw = (i) => { app.querySelector('#results').innerHTML = rules.round(game, i); };
      for (const button of app.querySelectorAll('[data-scope]')) {
        button.addEventListener('click', () => {
          for (const other of app.querySelectorAll('[data-scope]')) other.setAttribute('aria-pressed', other === button);
          draw(Number(button.dataset.scope));
        });
      }
      draw(0);
    });
  }
  return Object.fromEntries(Object.entries(decisionGames).map(([type, rules]) => [type, (game) => show(rules, game)]));
}
