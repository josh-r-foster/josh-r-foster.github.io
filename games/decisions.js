// Phone screens for the games built on _games/decisions.mjs, and for Coffee chats. Each game describes what to show
// before the first round (intro), when the player has a decision (turn), while they wait (wait) and once the round is
// over (closed). An element with data-send posts its JSON as the player's decision, and a form posts its numbers.
import { escapeHtml, fill, millions, money, plural } from './shared.js';

const status = '<p class="status" data-status role="alert"></p>';
const list = (items) => `<ol class="rules">${items.map((item) => `<li>${item}</li>`).join('')}</ol>`;
const facts = (items) => `<dl class="facts">${items.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
const field = ({ name, label, prefix = '', suffix = '', digits = 3 }) => `<div class="field"><label for="${name}">${label}</label><span aria-hidden="true">${prefix}</span>
  <input id="${name}" name="${name}" type="text" inputmode="numeric" pattern="[0-9]{1,${digits}}" maxlength="${digits}" autocomplete="off" required title="A whole number"><span>${suffix}</span></div>`;
const form = (fields, button) => `<form><div class="fields">${fields.map(field).join('')}</div>${status}<button class="button">${button}</button></form>`;
const option = (decision, label, note = '', kind = 'secondary') => `<button class="button option ${kind}" data-send='${JSON.stringify(decision)}'>${label}${note ? `<small>${note}</small>` : ''}</button>`;
const waiting = '<p>Waiting for the rest of the class.</p>';
const partner = ({ simulated }) => (simulated ? 'a simulated player' : 'a classmate');

const hoodie = {
  name: "What's your hoodie worth?",
  intro: () => ({
    title: 'Ivey hoodies are up for trade',
    html: list(['Half the class is about to be given an Ivey hoodie to keep.', 'Owners name the least they would sell theirs for. Everyone else names the most they would pay for one.',
      "One price is set where the two sides meet, and everyone trades at that price. Your own number only decides whether you trade, so it's best to be honest."]),
  }),
  turn: ({ side }) => (side === 'owner'
    ? { title: 'This Ivey hoodie is yours', html: `<p>Picture it: your size, your colour, yours to keep. If the market price is at least your number, you sell it. Otherwise you keep it.</p>${form([{ name: 'amount', label: "What's the least you'd sell it for?", prefix: '$' }], 'Set my price')}` }
    : { title: 'You could buy an Ivey hoodie', html: `<p>Picture it: your size, your colour. If the market price is no more than your number, you buy one. Otherwise you keep your money.</p>${form([{ name: 'amount', label: "What's the most you'd pay for one?", prefix: '$' }], 'Set my price')}` }),
  wait: ({ side, amount }) => ({ title: `You'd ${side === 'owner' ? 'sell' : 'buy'} at ${money(amount)}`, html: waiting }),
  closed({ side, amount, price, traded }) {
    const owner = side === 'owner';
    return {
      title: traded ? `You ${owner ? 'sold your' : 'bought a'} hoodie` : owner ? 'You kept your hoodie' : 'You kept your money',
      html: `<p>${price === null ? 'No price suited both a buyer and a seller, so nothing was traded.' : `The market price was <b>${money(price)}</b>.`} ${amount === null ? "You didn't name a price." : `Your number was <b>${money(amount)}</b>.`}</p>`,
    };
  },
};

const sure = {
  name: 'How sure are you?',
  intro: () => ({
    title: 'Ten facts, ten ranges',
    html: list(["You'll get ten questions. Don't look anything up.", "For each one, give a low number and a high number that you're 90% sure the answer falls between.", 'A wide range is fine when you know little about something.']),
  }),
  turn: ({ text, step, questions }) => ({
    title: text,
    html: `<p>Question ${step} of ${questions}. Give a range you're 90% sure about.</p>${form([{ name: 'low', label: 'Between', digits: 6 }, { name: 'high', label: 'and', digits: 6 }], step === questions ? 'Finish' : 'Next question')}`,
  }),
  wait: () => ({ title: "That's all ten", html: waiting }),
  closed: ({ right, answered, review }) => ({
    title: `${right} of ${answered} ranges held the answer`,
    html: `<p>At 90% sure, you'd expect about nine in ten.</p><ul class="review">${review.map(({ text, answer, year, range, hit }) => `<li class="${hit ? 'hit' : ''}">${escapeHtml(text)} <b>${year ? answer : answer.toLocaleString('en-CA')}</b><br>${range ? `${hit ? 'Inside' : 'Outside'} your range, ${range.map((value) => (year ? value : value.toLocaleString('en-CA'))).join(' to ')}` : 'Not answered'}</li>`).join('')}</ul>`,
  }),
};

const curse = {
  name: 'Start-up auction',
  intro: ({ terms }) => ({
    title: 'Bid for an Ivey start-up',
    html: list([`An Ivey start-up is for sale. It's worth the same to every bidder, somewhere from ${millions(terms.lowest)} to ${millions(terms.highest)}, but nobody knows exactly how much.`,
      `Your analyst gives you a private estimate that is within ${millions(terms.noise)} of the true value. Other bidders have their own estimates.`,
      'The highest bid wins and pays what it bid. The winner earns the true value minus the bid.']),
  }),
  turn: ({ terms, estimate, bidders }) => ({
    title: `Your estimate: ${millions(estimate)}`,
    html: `<p>The true value is within ${millions(terms.noise)} of this, and between ${millions(terms.lowest)} and ${millions(terms.highest)}. You're bidding against ${plural(bidders - 1, 'other')}.</p>
      ${form([{ name: 'amount', label: 'Your bid, in millions', prefix: '$', suffix: 'M' }], 'Place my bid')}`,
  }),
  wait: ({ bid }) => ({ title: `You bid ${millions(bid)}`, html: '<p>Waiting for the other bids.</p>' }),
  closed: ({ won, value, price, estimate, bid, earned }) => ({
    title: price === null ? 'Nobody bid' : won ? `You won, and ${earned < 0 ? 'lost' : 'made'} ${millions(Math.abs(earned))}` : 'Someone else won',
    html: facts([['True value', millions(value)], ['Winning bid', millions(price)], ['Your bid', millions(bid)]]) + `<p>Your estimate was ${millions(estimate)}.</p>`,
  }),
};

const rushNote = ({ rush }) => (rush ? '<p><b>It’s exam week and there’s a rush.</b> Lunch is worth more than usual to customers.</p>' : '<p>It’s an ordinary day.</p>');
const surge = {
  name: 'Lunch trucks',
  intro: ({ terms }) => ({
    title: 'Lunch trucks outside Ivey',
    html: list(['A few of you run lunch trucks. Everyone else is a hungry customer.', `Trucks set a price first. Each lunch costs a truck ${money(terms.cost)} to make, and a truck can only make so many.`,
      'Customers then see the prices, and buy from one truck or walk away. They earn what lunch is worth to them minus the price.', "Some days are ordinary. Others are a rush."]),
  }),
  turn(game) {
    const { stage, terms, customers, trucks, capacity, last, worth, menu } = game;
    if (stage === 'price') {
      return {
        title: 'Set your price',
        html: `${rushNote(game)}<p>There are ${plural(customers, 'customer')} and ${plural(trucks, 'truck')}. You can make ${plural(capacity, 'lunch').replace('lunchs', 'lunches')} at ${money(terms.cost)} each.${last === null ? '' : ` You charged ${money(last)} last round.`}</p>
          ${form([{ name: 'amount', label: 'Price of a lunch', prefix: '$', digits: 2 }], 'Post my price')}`,
      };
    }
    return {
      title: `Lunch is worth ${money(worth)} to you`,
      html: `${rushNote(game)}${status}<div class="choices">${menu.map(({ price, last: before }, i) => (price === null ? '' : option({ truck: i }, `Truck ${i + 1}: ${money(price)}`, `<span data-left="${i}"></span>${before === null ? '' : ` · ${money(before)} last round`}`, ''))).join('')}
        ${option({ truck: null }, 'Walk away')}</div>`,
      update: (app) => menu.forEach(({ left }, i) => {
        const note = app.querySelector(`[data-left="${i}"]`);
        if (!note) return;
        note.textContent = left ? `${left} left` : 'Sold out';
        note.closest('button').disabled = !left;
      }),
    };
  },
  wait(game) {
    const { side, stage, price, choice } = game;
    if (side === 'truck') {
      return stage === 'price' ? { title: `You're charging ${money(price)}`, html: '<p>Waiting for the other trucks.</p>' }
        : { title: `You're charging ${money(price)}`, html: '<p>Customers are choosing. You’ve sold <b data-fill="sold"></b>.</p>', update: () => fill({ sold: game.sold }) };
    }
    if (stage === 'price') return { title: 'The trucks are setting prices', html: rushNote(game) };
    return { title: choice?.price == null ? 'You walked away' : `You paid ${money(choice.price)}`, html: '<p>Waiting for the other customers.</p>' };
  },
  closed({ side, sold, price, earned, choice, worth }) {
    if (earned === null) return { title: 'You sat this round out', html: '' };
    if (side === 'truck') return { title: `You made ${money(earned)}`, html: `<p>You sold ${sold} at ${money(price)}.</p>` };
    return choice.price === null ? { title: 'You walked away', html: `<p>Lunch was worth ${money(worth)} to you.</p>` } : { title: `You gained ${money(earned)}`, html: `<p>You paid ${money(choice.price)} for a lunch worth ${money(worth)} to you.</p>` };
  },
};

const kindName = { casual: 'casual user', power: 'power user' };
const planName = { basic: 'Basic', premium: 'Premium' };
const worthTable = ({ worth, costs }) => `<div class="scroll"><table><thead><tr><th scope="col">Worth to a…</th><th scope="col">Basic</th><th scope="col">Premium</th></tr></thead><tbody>
  ${Object.keys(worth).map((kind) => `<tr><th scope="row">${kindName[kind]}</th><td>${money(worth[kind].basic)}</td><td>${money(worth[kind].premium)}</td></tr>`).join('')}
  <tr><th scope="row">Cost to you</th><td>${money(costs.basic)}</td><td>${money(costs.premium)}</td></tr></tbody></table></div>`;
const menu = {
  name: 'Design the menu',
  intro: ({ terms }) => ({
    title: 'Price your case-prep app',
    html: `${list(["You've built an app that helps Ivey students prep cases. Set one price for Basic and one for Premium.", 'Half your customers are casual users and half are power users. You can’t tell which is which.', "Then you'll shop from a few classmates' menus. Buy whichever plan leaves you better off, or nothing."])}${worthTable(terms)}`,
  }),
  turn({ stage, step, visits, kind, offer, terms }) {
    if (stage === 'price') {
      return { title: 'Set your two prices', html: `${worthTable(terms)}<p>Every customer sees both prices and picks a plan, or neither.</p>${form([{ name: 'basic', label: 'Basic', prefix: '$', digits: 2 }, { name: 'premium', label: 'Premium', prefix: '$', digits: 2 }], 'Launch my menu')}` };
    }
    return {
      title: `You're a ${kindName[kind]}`,
      html: `<p>Menu ${step} of ${visits}. You keep what a plan is worth to you minus its price.</p>${status}<div class="choices">${Object.keys(planName).map((plan) => option({ plan }, `${planName[plan]} for ${money(offer[plan])}`, `Worth ${money(terms.worth[kind][plan])} to you`, '')).join('')}${option({ plan: null }, 'Buy neither')}</div>`,
    };
  },
  wait: ({ stage }) => (stage === 'price' ? { title: 'Your menu is ready', html: '<p>Waiting for the other menus. Then you go shopping.</p>' } : { title: "You're done shopping", html: waiting }),
  closed({ menu: mine, sales, profit }) {
    if (!mine) return { title: "You didn't set a menu", html: '' };
    const bought = (kind) => sales.filter((sale) => sale.kind === kind).map(({ plan }) => (plan ? planName[plan] : 'nothing')).join(' and ') || 'nothing';
    return { title: `Your app made ${money(profit)}`, html: `<p>You charged ${money(mine.basic)} for Basic and ${money(mine.premium)} for Premium.</p><p>Your casual users bought ${bought('casual')}. Your power users bought ${bought('power')}.</p>` };
  },
};

const chanceText = (chance) => `${Math.round(chance * 100)}%`;
const agentRules = ({ terms, visible }) => [
  `One of you is a founder with a launch to run. It brings in ${money(terms.success)} if it succeeds and ${money(terms.failure)} if it flops. Playing it safe brings in ${money(terms.safe)}.`,
  `Founders can offer a classmate a wage, plus a bonus if the launch succeeds. The classmate can take it, or take another job that pays ${money(terms.outside)}.`,
  `Working hard costs the classmate ${money(terms.effortCost)} and succeeds ${chanceText(terms.chance.high)} of the time. Taking it easy costs nothing and succeeds ${chanceText(terms.chance.low)} of the time.`,
  visible ? 'Founders can see how hard the classmate works, and can require hard work in the contract. Breaking the contract forfeits all pay.' : 'Founders never find out how hard the classmate worked.',
];
const agent = {
  name: 'Hire an agent',
  intro: (game) => ({ title: 'Hire a classmate for your launch', html: list(agentRules(game)) }),
  turn(game) {
    const { stage, terms, visible, offer } = game;
    if (stage === 'offer') {
      return {
        title: 'You’re the founder',
        html: `<p>Make ${partner(game)} an offer. They can take ${money(terms.outside)} elsewhere, and hard work costs them ${money(terms.effortCost)}.</p>
          <p>The launch earns ${money(terms.success)} or ${money(terms.failure)}. It succeeds ${chanceText(terms.chance.high)} of the time with hard work and ${chanceText(terms.chance.low)} without.</p>
          <form><div class="fields">${field({ name: 'wage', label: 'Wage, paid either way', prefix: '$' })}${field({ name: 'bonus', label: 'Bonus, paid if the launch succeeds', prefix: '$' })}
          ${visible ? '<label class="check"><input type="checkbox" name="required" checked> Require hard work</label>' : ''}</div>${status}<button class="button">Make the offer</button></form>
          ${option({ safe: true }, 'No offer, play it safe', `Earn ${money(terms.safe)}`)}`,
      };
    }
    const earns = (effort, success) => (offer.required && effort === 'low' ? 0 : offer.wage + (success ? offer.bonus : 0)) - (effort === 'high' ? terms.effortCost : 0);
    const describe = (effort) => (offer.required && effort === 'low' ? 'Breaks the contract, so you earn $0' : `${chanceText(terms.chance[effort])} chance of ${money(earns(effort, true))}, otherwise ${money(earns(effort, false))}`);
    return {
      title: `You're offered ${money(offer.wage)} plus a ${money(offer.bonus)} bonus`,
      html: `<p>The bonus is paid if the launch succeeds. ${offer.required ? 'The contract requires hard work.' : visible ? 'The contract doesn’t require hard work.' : 'The founder won’t find out how hard you work.'}</p>${status}<div class="choices">
        ${option({ reply: 'high' }, 'Take it and work hard', describe('high'), '')}${option({ reply: 'low' }, 'Take it and go easy', describe('low'), '')}${option({ reply: 'decline' }, 'Turn it down', `Earn ${money(terms.outside)} elsewhere`)}</div>`,
    };
  },
  wait(game) {
    const { founder, stage, offer } = game;
    if (!founder) return stage === 'offer' ? { title: 'Wait for your offer', html: `<p>You're working with ${partner(game)}. The founders are writing their offers.</p>` } : { title: offer && !offer.safe ? 'Your answer is in' : 'No offer this time', html: waiting };
    return { title: offer?.safe ? 'You’re playing it safe' : `You offered ${money(offer?.wage ?? null)} plus ${money(offer?.bonus ?? null)}`, html: stage === 'offer' ? '<p>Waiting for the other founders.</p>' : '<p>Waiting for the answers.</p>' };
  },
  closed(game) {
    const { counted, earned, founder, offer, reply, success, breach, visible } = game;
    if (!counted) return { title: 'The round ended early', html: '<p>Your pair didn’t finish, so this round doesn’t count.</p>' };
    const launch = success ? 'The launch succeeded.' : 'The launch flopped.';
    const effort = { high: 'worked hard', low: breach ? 'broke the contract' : 'took it easy' };
    let html = founder ? 'You played it safe.' : 'The founder played it safe, so you took the other job.';
    if (reply === 'decline') html = founder ? 'Your offer was turned down, so you played it safe.' : 'You turned the offer down.';
    else if (!offer.safe) html = founder ? `Your offer was accepted. ${launch}${visible ? ` Your hire ${effort[reply]}.` : ''}` : `You ${effort[reply]}. ${launch}`;
    return { title: `You earned ${money(earned)}`, html: `<p>${html}</p>` };
  },
};

const choice = {
  name: 'Quick questions',
  intro: () => ({ title: 'A few quick questions', html: '<p>There are no right answers. Go with what you’d really do, and don’t compare phones until everyone is finished.</p>' }),
  turn: ({ text, options, number }) => ({
    title: text,
    html: options ? `${status}<div class="choices">${options.map((label, i) => option({ answer: i }, label)).join('')}</div>`
      : form([{ name: 'answer', label: 'Your answer', prefix: number.prefix, suffix: number.suffix, digits: String(number.high).length }], 'Send'),
  }),
  wait: () => ({ title: 'Thanks, got it', html: waiting }),
  closed: ({ planned, round, complete }) => ({ title: complete ? 'All done' : 'Thanks', html: `<p>${complete || planned === round ? 'Look at the screen to see how the class answered.' : 'Another question is coming.'}</p>` }),
};

const commons = {
  name: 'Coffee chats',
  intro: ({ terms, seconds, planned }) => ({
    title: 'Share your alumni network',
    html: list([`Your learning team of about ${terms.teamSize} shares ${terms.pool} alumni who are happy to have a coffee chat.`, 'Book as many as you like. Every chat you book is a point for you.',
      `A round ends after ${seconds} seconds, or once everyone has stopped.`, `Alumni you leave alone recommend your team to a friend, so whoever is left doubles before the next round, up to ${terms.pool}.`, `There ${planned === 1 ? 'is 1 round' : `are ${planned} rounds`}. Get as many chats as you can for yourself.`]),
  }),
  turn: ({ left, taken }) => ({
    title: 'Book your coffee chats',
    html: `<div class="market-head"><p><b data-fill="left" class="big"></b><br>alumni left for your team</p><b class="clock" data-fill="clock"></b></div><p>You've booked <b data-fill="taken"></b> this round.</p>${status}
      <div class="split thirds">${[1, 5, 10].map((amount) => option({ type: 'take', amount }, `Book ${amount}`, '', '')).join('')}</div>${option({ type: 'stop' }, "I'm done for this round")}`,
    update: () => fill({ left, taken }),
  }),
  wait: ({ taken, left }) => ({
    title: left ? 'You’ve stopped for this round' : 'No alumni are left', html: '<p>You booked <b data-fill="taken"></b>. Your team has <b data-fill="left"></b> alumni left. <span class="clock" data-fill="clock"></span></p>', update: () => fill({ left, taken }),
  }),
  closed: ({ taken, together, next, others, complete }) => ({
    title: `You booked ${plural(taken, 'chat')}`,
    html: `<p>Your team booked ${together} together.${others?.length ? ` Your teammates booked ${others.join(', ')}.` : ''}</p>${complete ? '' : `<p>${next ? `You'll have <b>${next}</b> alumni next round.` : 'Nobody is left to recommend you, so there are no alumni next round.'}</p>`}`,
  }),
};

const callName = { hit: 'Hit', flop: 'Flop' };
const chips = (made) => `<p class="calls">${made.map(({ call, you }) => `<span class="${call}">${callName[call]}${you ? ' (you)' : ''}</span>`).join('')}</p>`;
const herd = {
  name: 'Hit or flop?',
  intro: ({ terms }) => ({
    title: 'Will this start-up be a hit?',
    html: list(['Your learning team is sizing up a start-up that is either a hit or a flop. Both are equally likely.', `You'll take turns. On yours, you get a private tip that is right ${chanceText(terms.accuracy)} of the time, and you see the calls made before you.`,
      'Then you make your call, and your team sees it. They never see your tip.', `If your call is right, you earn ${terms.prize} points.`]),
  }),
  turn: ({ tip, earlier, terms }) => ({
    title: `Your tip says ${callName[tip].toLowerCase()}`,
    html: `<p>Tips are right ${chanceText(terms.accuracy)} of the time. Only you can see yours.</p>${earlier.length ? `<p>Your team's calls so far:</p>${chips(earlier)}` : '<p>You’re the first to call it.</p>'}${status}
      <div class="choices">${option({ call: 'hit' }, "It's a hit", '', '')}${option({ call: 'flop' }, "It's a flop", '', '')}</div>`,
  }),
  wait: ({ place, size, call, earlier }) => ({
    title: call ? `You called it a ${call}` : `You're number ${place} of ${size}`, extra: earlier.length,
    html: call ? '<p>Waiting for the rest of the teams.</p>' : `<p>Wait for your turn.</p>${earlier.length ? `<p>Your team's calls so far:</p>${chips(earlier)}` : ''}`,
  }),
  closed: ({ truth, call, tip, earlier }) => ({
    title: call === null ? `It was a ${truth}` : call === truth ? 'You were right' : 'You were wrong', html: `<p>The start-up was a <b>${truth}</b>. Your tip said ${tip}.</p>${chips(earlier)}`,
  }),
};

const teamwork = {
  name: 'Learning team hours',
  intro: ({ terms }) => ({
    title: `You have ${terms.hours} hours this week`,
    html: list([`Your learning team has a report due, and you're also looking for a job. Split your ${terms.hours} hours between them.`, `Every hour anyone puts into the report earns each person on the team ${plural(terms.team, 'point')}.`,
      `Every hour you put into your own job search earns you ${terms.own} points, and nobody else gets anything.`, 'Earn as many points as you can.']),
  }),
  turn: ({ terms, team }) => ({
    title: 'How many hours go to the team?',
    html: `${team ? `<p>Last round your team put in ${team.total} hours together.${team.others ? ` Your teammates put in ${team.others.join(', ')}.` : ''}</p>` : ''}
      <form><div class="split"><p><span>Team report</span><b><output id="team" for="hours"></output></b></p><p><span>Your job search</span><b id="own"></b></p></div>
      <label class="visually-hidden" for="hours">Hours for the team report</label><div class="stepper"><button type="button" class="button secondary" data-step="-1" aria-label="One hour less">−</button>
      <input id="hours" name="hours" type="range" min="0" max="${terms.hours}" step="1" value="0"><button type="button" class="button secondary" data-step="1" aria-label="One hour more">+</button></div>${status}<button class="button">Set my hours</button></form>`,
    setup(app) {
      const hours = app.querySelector('#hours');
      const show = () => { app.querySelector('#team').textContent = hours.value; app.querySelector('#own').textContent = terms.hours - hours.value; };
      hours.addEventListener('input', show);
      for (const button of app.querySelectorAll('[data-step]')) {
        button.addEventListener('click', () => {
          if (button.dataset.step > 0) hours.stepUp();
          else hours.stepDown();
          show();
        });
      }
      show();
    },
  }),
  wait: ({ hours, terms }) => ({ title: `${hours} for the team, ${terms.hours - hours} for you`, html: waiting }),
  closed({ earned, hours, team, terms }) {
    if (hours === null) return { title: "You didn't choose in time", html: '' };
    return { title: `You earned ${earned} points`, html: `<p>Your team put in ${team.total} hours, worth ${terms.team * team.total} points to each of you. Your ${terms.hours - hours} hours of job search earned you ${terms.own * (terms.hours - hours)} more.</p>${team.others ? `<p>Your teammates put in ${team.others.join(', ')}.</p>` : ''}` };
  },
};

const games = { hoodie, sure, curse, surge, menu, agent, choice, commons, herd, teamwork };

export function decisionScreens({ screen, act }) {
  function show(rules, view) {
    const { game } = view;
    const { phase, state, round, planned, stage, step } = game;
    const intro = phase === 'intro';
    const { title, html, setup, update, extra } = intro ? rules.intro(game)
      : state === 'waiting' ? { title: "You're in from the next round", html: '<p>This round had already started when you arrived.</p>' } : rules[state](game);
    const label = intro ? rules.name : `${rules.name} · Round ${round} of ${planned}`;
    const rounds = `<p>${planned === 1 ? '' : `There are ${planned} rounds. `}Waiting to start.</p>`;
    screen(view, `<p class="label">${label}</p><h1>${escapeHtml(title)}</h1>${html}${intro ? rounds : ''}`, (app) => {
      const decide = (control, answer) => act(control, { type: stage, step, round, ...answer });
      for (const button of app.querySelectorAll('[data-send]')) button.addEventListener('click', () => decide(button, JSON.parse(button.dataset.send)));
      app.querySelector('form')?.addEventListener('submit', (event) => {
        event.preventDefault();
        const inputs = [...event.currentTarget.elements].filter(({ name }) => name);
        decide(event.currentTarget, Object.fromEntries(inputs.map((input) => [input.name, input.type === 'checkbox' ? input.checked : Number(input.value)])));
      });
      setup?.(app);
    }, extra);
    update?.(document.querySelector('#app'));
  }
  return Object.fromEntries(Object.entries(games).map(([type, rules]) => [type, (view) => show(rules, view)]));
}
