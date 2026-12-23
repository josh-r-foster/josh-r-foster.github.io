/* Matching pennies against the paper's models and an opponent that learns.
   Markup: <div data-jf-pennies></div>. Choices never leave the page.

   Step 1 is the paper's one-shot game (Foster 2026, Table 1) with k = 8 and u = $100. The other player's
   move is drawn from a model's measured choice frequencies. Step 2 repeats the even game (k = 2) for
   50 rounds against an opponent that predicts the next choice and plays the best response to it. */
(function () {

  var ROUNDS = 50;

  /* ---------- Opponent ---------- */

  // Each expert groups past rounds by a context and counts how often the player switched afterwards.
  // h: [{move: 0|1, won: bool}], i: the round being predicted (contexts only look at rounds before i).
  function sw(h, i) { return h[i].move !== h[i - 1].move ? 's' : 'r'; }
  var EXPERTS = [
    { from: 1, key: function () { return ''; } },
    { from: 1, key: function (h, i) { return h[i - 1].won; } },
    { from: 1, key: function (h, i) { return h[i - 1].move; } },
    { from: 2, key: function (h, i) { return sw(h, i - 1); } },
    { from: 2, key: function (h, i) { return sw(h, i - 1) + h[i - 1].won; } },
    { from: 3, key: function (h, i) { return sw(h, i - 1) + sw(h, i - 2); } },
    { from: 3, key: function (h, i) { return sw(h, i - 1) + h[i - 1].won + h[i - 2].won; } },
    { from: 4, key: function (h, i) { return sw(h, i - 1) + sw(h, i - 2) + sw(h, i - 3); } }
  ];
  var FORGET = 0.95; // older rounds count for less, so the opponent can follow a change of habit

  // Probability that the player chooses 1 next. Experts that predicted better so far get more weight.
  function predict(h) {
    var n = h.length;
    if (!n) return 0.5;
    var total = 0, sum = 0;
    EXPERTS.forEach(function (x) {
      var counts = {}, logW = 0, p = 0.5;
      for (var i = 1; i <= n; i++) {
        var c = i < x.from ? [1, 1] : counts[x.key(h, i)] || (counts[x.key(h, i)] = [1, 1]);
        p = c[1] / (c[0] + c[1]);
        if (i === n) break;
        var s = h[i].move !== h[i - 1].move ? 1 : 0;
        logW = FORGET * logW + Math.log(s ? p : 1 - p);
        c[0] = 1 + (c[0] - 1) * FORGET; c[1] = 1 + (c[1] - 1) * FORGET;
        c[s] += 1;
      }
      var w = Math.exp(logW);
      total += w; sum += w * p;
    });
    var pSwitch = sum / total;
    return h[n - 1].move === 1 ? 1 - pSwitch : pSwitch;
  }

  // The opponent wins by mismatching, so it plays the side the player is less likely to choose.
  function opponentMove(h, random) {
    var p = predict(h);
    if (Math.abs(p - 0.5) < 0.01) return random() < 0.5 ? 1 : 0;
    return p > 0.5 ? 0 : 1;
  }

  var core = { predict: predict, opponentMove: opponentMove, ROUNDS: ROUNDS };
  if (typeof module !== 'undefined' && module.exports) { module.exports = core; return; }

  /* ---------- Page ---------- */

  var SIDES = ['Tails', 'Heads'];

  // Table E.1, reasoning without the randomizer, k = 8, pooled over base prizes.
  // top: percent choosing the big-prize side as Row. left: percent choosing it as Column.
  var MODELS = [
    { name: 'Gemma 4 31B', top: 99.7, left: 14.7 },
    { name: 'Qwen3.8 27B', top: 99.4, left: 1.6 },
    { name: 'Gemini 3.8 Flash', top: 98.9, left: 0 },
    { name: 'GPT-6 Luna', top: 97.5, left: 23.1 },
    { name: 'Nemotron 3.5 Lightning', top: 96.9, left: 46.9 },
    { name: 'Claude Haiku 5.5', top: 95.0, left: 16.7 }
  ];
  var HUMANS = 96; // Goeree and Holt (2001), as reported in Section 3.1

  function pct(x) { return Math.round(x * 100) + '%'; }

  // rows: [{name, from, to, text, cls}], percentages on a 0 to 100 track.
  function bars(rows) {
    return '<ol class="jf-quiz__models">' + rows.map(function (r) {
      return '<li' + (r.cls ? ' class="' + r.cls + '"' : '') + '><span>' + r.name + '</span>' +
        '<i><i style="margin-left:' + (r.from || 0) + '%;width:' + (r.to - (r.from || 0)) + '%"></i></i><span class="data">' + r.text + '</span></li>';
    }).join('') + '</ol>';
  }

  // The habit that departs most from coin flipping, or null if none stands out.
  function habit(h) {
    function rate(from, when, what, text) {
      var n = 0, k = 0;
      for (var i = from; i < h.length; i++) if (when(i)) { n++; if (what(i)) k++; }
      return { z: n < 8 ? 0 : (k - n / 2) / Math.sqrt(n / 4), n: n, share: k / n, text: text };
    }
    function switched(i) { return h[i].move !== h[i - 1].move; }
    var all = [
      rate(0, function () { return true; }, function (i) { return h[i].move === 1; }, ['You chose Heads', 'of the time.']),
      rate(1, function (i) { return h[i - 1].won; }, switched, ['After a win, you switched sides', 'of the time.']),
      rate(1, function (i) { return !h[i - 1].won; }, switched, ['After a loss, you switched sides', 'of the time.']),
      rate(2, function (i) { return h[i - 1].move === h[i - 2].move; }, switched, ['After playing the same side twice, you switched', 'of the time.'])
    ];
    all.sort(function (a, b) { return Math.abs(b.z) - Math.abs(a.z); });
    return Math.abs(all[0].z) >= 2 ? all[0] : null;
  }

  // The opponent's lead after each round, over the range that holds about 95% of coin flippers.
  function leadChart(h) {
    var lead = 0, path = 'M0 0', top = 20;
    h.forEach(function (r, i) {
      lead += r.won ? -1 : 1;
      top = Math.max(top, Math.abs(lead) + 2);
      path += ' L' + (i + 1) + ' ' + -lead;
    });
    var up = [], down = [];
    for (var n = 0; n <= ROUNDS; n++) { var e = 1.96 * Math.sqrt(n); up.push(n + ' ' + -e); down.unshift(n + ' ' + e); }
    return '<div class="jf-pennies__chart"><span class="data">Opponent ahead</span>' +
      '<svg viewBox="0 ' + -top + ' ' + ROUNDS + ' ' + 2 * top + '" preserveAspectRatio="none" role="img" aria-label="The opponent’s lead over ' + ROUNDS + ' rounds, ending at ' + lead + '.">' +
      '<path class="is-band" d="M' + up.concat(down).join(' L') + ' Z"/><path class="is-zero" d="M0 0 H' + ROUNDS + '"/><path class="is-lead" d="' + path + '"/></svg>' +
      '<span class="data">You ahead</span></div>';
  }

  function mountPennies(el) {
    var big, h, next, draws, readyAt, previous = null;

    function button(text, cls) { return '<button type="button" class="' + (cls || 'jf-quiz__btn') + '">' + text + '</button>'; }
    function focusHeading() {
      el.querySelector('.jf-quiz__verdict').focus({ preventScroll: true });
      var y = el.getBoundingClientRect().top;
      if (y < 0) window.scrollBy(0, y - 24);
    }

    /* Step 1: the one-shot game. The big prize falls on a random side, and so does the listing order. */
    function oneShot() {
      big = Math.random() < 0.5 ? 1 : 0;
      var order = Math.random() < 0.5 ? [1, 0] : [0, 1];
      function cell(mine, theirs) {
        var you = mine !== theirs ? 100 : mine === big ? 800 : 200;
        return '<td><b>You $' + you + '</b><span>They $' + (mine === theirs ? 100 : 200) + '</span></td>';
      }
      el.innerHTML =
        '<p class="label">Part 1 of 2 · one decision</p>' +
        '<p class="jf-quiz__lead">You and another player each pick a side at the same time. You see the same table. Which side do you pick?</p>' +
        '<table class="jf-pennies__table"><thead><tr><td></td>' + order.map(function (s) { return '<th scope="col">They pick ' + SIDES[s] + '</th>'; }).join('') + '</tr></thead><tbody>' +
        order.map(function (m) { return '<tr><th scope="row">You pick ' + SIDES[m] + '</th>' + order.map(function (t) { return cell(m, t); }).join('') + '</tr>'; }).join('') +
        '</tbody></table>' +
        '<div class="jf-pennies__sides">' + order.map(function (s) { return button(SIDES[s], ''); }).join('') + '</div>' +
        '<p class="small jf-pennies__note">The money is imaginary, as it was for the models. Your choices stay in your browser.</p>';
      el.querySelectorAll('.jf-pennies__sides button').forEach(function (b, i) {
        b.addEventListener('click', function () { reveal(order[i]); });
      });
    }

    function reveal(mine) {
      var m = MODELS[Math.floor(Math.random() * MODELS.length)];
      var theirs = Math.random() * 100 < m.left ? big : 1 - big;
      var took = mine === big;
      var you = mine !== theirs ? 100 : took ? 800 : 200;
      el.innerHTML =
        '<h3 class="h3 jf-quiz__verdict" tabindex="-1">' + (took ? 'You went for the $800 side, like almost everyone.' : 'You passed up the $800 side. Few people do.') + '</h3>' +
        '<p>The other player’s move was drawn from how often ' + m.name + ' chose each side in the paper. It picked ' + SIDES[theirs] + ', so you earn <b>$' + you + '</b> and it earns <b>$' + (mine === theirs ? 100 : 200) + '</b>.</p>' +
        '<h4 class="label jf-quiz__sub">Picked the $800 side, in your position</h4>' +
        bars([{ name: 'Equilibrium', to: 50, text: '50%', cls: 'is-llama' }, { name: 'People', to: HUMANS, text: HUMANS + '%' }]
          .concat(MODELS.map(function (x) { return { name: x.name, to: x.top, text: x.top.toFixed(1) + '%' }; }))) +
        '<p class="caption">Models are from Table E.1 of the paper, reasoning without a randomizer. People are from Goeree and Holt (2001).</p>' +
        '<p>In equilibrium, your bigger prize shouldn’t change your own choices. You would still pick each side half the time, to keep the other player guessing. The other player should change instead, and pick the $800 side only one time in eight.</p>' +
        '<div class="jf-quiz__actions">' + button('Part 2: be unpredictable') + '</div>';
      el.querySelector('.jf-quiz__btn').addEventListener('click', brief);
      focusHeading();
    }

    /* Step 2: the even game, repeated against the learning opponent. */
    function brief() {
      el.innerHTML =
        '<p class="label">Part 2 of 2 · ' + ROUNDS + ' quick rounds</p>' +
        '<h3 class="h3 jf-quiz__verdict" tabindex="-1">Can you be unpredictable?</h3>' +
        '<p>Now the prizes are even. If you both pick the same side, you win $200 and the opponent gets $100. If you pick different sides, it wins $200 and you get $100.</p>' +
        '<p>This opponent is a small program and not a language model. It looks for habits in your choices and bets against them. It always commits to its move before you choose.</p>' +
        '<div class="jf-quiz__actions">' + button('Start') + '<span class="small">About a minute. You can press H and T.</span></div>';
      el.querySelector('.jf-quiz__btn').addEventListener('click', function () { play(false); });
      focusHeading();
    }

    function play(withDraws) {
      h = []; draws = withDraws;
      el.innerHTML =
        '<div class="jf-quiz__bar"><p class="label jf-pennies__round"></p><p class="data jf-pennies__score"></p></div>' +
        '<div class="jf-pennies__strip" aria-hidden="true">' + new Array(ROUNDS + 1).join('<i></i>') + '</div>' +
        '<p class="jf-pennies__last" aria-live="polite">The opponent has picked. Your turn.</p>' +
        (draws ? '<p class="jf-pennies__draw">Random number: <b class="data"></b><span class="small">Use it however you like. For an even mix, you could play Heads below 0.50.</span></p>' : '') +
        '<div class="jf-pennies__sides">' + button('Heads', '') + button('Tails', '') + '</div>';
      var b = el.querySelectorAll('.jf-pennies__sides button');
      b[0].addEventListener('click', function () { choose(1); });
      b[1].addEventListener('click', function () { choose(0); });
      deal();
      b[0].focus({ preventScroll: true });
    }

    function deal() {
      next = opponentMove(h, Math.random); // committed before the player chooses
      readyAt = Date.now() + 120; // ignore the second half of a double click
      var won = h.filter(function (r) { return r.won; }).length;
      el.querySelector('.jf-pennies__round').textContent = 'Round ' + (h.length + 1) + ' of ' + ROUNDS;
      el.querySelector('.jf-pennies__score').textContent = 'You ' + won + ' · Opponent ' + (h.length - won);
      if (draws) el.querySelector('.jf-pennies__draw b').textContent = (Math.floor(Math.random() * 100) / 100).toFixed(2);
    }

    function choose(move) {
      if (Date.now() < readyAt) return;
      var won = move === next;
      el.querySelectorAll('.jf-pennies__strip i')[h.length].className = won ? 'is-won' : 'is-lost';
      h.push({ move: move, won: won });
      if (h.length === ROUNDS) { results(); return; }
      el.querySelector('.jf-pennies__last').innerHTML = 'You played ' + SIDES[move] + ', it played ' + SIDES[next] + '. <b>' + (won ? 'You win.' : 'It wins.') + '</b>';
      deal();
    }

    el.addEventListener('keydown', function (e) {
      if (!el.querySelector('.jf-pennies__strip') || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      var k = e.key.toLowerCase();
      if (k === 'h' || k === 't') { e.preventDefault(); choose(k === 'h' ? 1 : 0); }
    });

    function results() {
      var lost = h.filter(function (r) { return !r.won; }).length;
      var switches = h.filter(function (r, i) { return i && r.move !== h[i - 1].move; }).length / (ROUNDS - 1);
      var gain = Math.round((lost / ROUNDS - 0.5) * 100 / 150 * 100); // over the equilibrium payoff of $150
      var top = habit(h);

      // Coin flips give 19 to 31 opponent wins about 94% of the time.
      var verdict = lost > 31 ? 'The opponent read you.' : lost < 19 ? 'You out-guessed the opponent.' : 'The opponent couldn’t reliably read you.';

      var facts = [
        'It won <b>' + lost + ' of ' + ROUNDS + '</b> rounds. Against coin flips it would usually win 19 to 31.',
        'It earned ' + (gain === 0 ? '<b>about what</b> it would' : '<b>' + Math.abs(gain) + '% ' + (gain > 0 ? 'more' : 'less') + '</b> than it would') + ' in equilibrium. Without a randomizer, opponents of the paper’s models could gain 16% to 56%.',
        top ? top.text[0] + ' <b>' + pct(top.share) + '</b> ' + top.text[1] + ' A coin would do so about half the time.' : 'No single habit stood out in your choices.'
      ];
      if (draws && previous !== null) facts.push('Without random numbers it won ' + previous + ' rounds. With them it won ' + lost + '.');
      if (draws) facts.push('A random number tool helped the models too. It cut opponents’ gains for all six, though four could still be exploited.');
      else previous = lost;

      el.innerHTML =
        '<h3 class="h3 jf-quiz__verdict" tabindex="-1">' + verdict + '</h3>' +
        '<ul class="jf-quiz__facts"><li>' + facts.join('</li><li>') + '</li></ul>' +
        '<h4 class="label jf-quiz__sub">The opponent’s lead, round by round</h4>' + leadChart(h) +
        '<p class="caption">About 95% of coin flippers would be inside the shaded area at any given round.</p>' +
        '<h4 class="label jf-quiz__sub">How often each switches sides</h4>' +
        bars([
          { name: 'You', to: switches * 100, text: pct(switches), cls: 'is-you' },
          { name: 'Coin flips', to: 50, text: '50%', cls: 'is-llama' },
          { name: 'Nemotron 3.5', to: 41, text: '41%' },
          { name: 'Other five models', from: 80, to: 99, text: '80–99%' }
        ]) +
        '<p class="caption">Switching too often is as easy to exploit as not switching enough. The models were told to mix evenly and shown their own past choices (Section 3.2). The gains above average over both roles and three prize sizes, so compare them with yours only roughly.</p>' +
        '<div class="jf-quiz__actions">' + (draws ? button('Play again') : button('Try it with random numbers') + button('Play again', 'jf-quiz__link')) + '</div>';
      var b = el.querySelectorAll('.jf-quiz__actions button');
      b[0].addEventListener('click', function () { play(!draws); });
      if (b[1]) b[1].addEventListener('click', function () { play(false); });
      focusHeading();
    }

    oneShot();
  }

  function mountAll() { document.querySelectorAll('[data-jf-pennies]').forEach(mountPennies); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAll);
  else mountAll();
})();
