/* "You vs. Llama": a visitor answers the paper's portfolio menus and gets the paper's risk parameter.
   Markup: <div data-jf-quiz data-src="/research/ai-preferences/data/indifference_grid.json"></div>
   Needs js/indifference-figure.js, which draws the result. Answers never leave the page.

   Model (Buchanan and Foster 2026, sections 4 and 5): V = mu - beta * R with R = mu^2 + sigma^2, and
   P(choose i over j) = logistic(kappa * (V_i - V_j)). Twelve answers are too few for maximum
   likelihood (they often separate perfectly), so beta and kappa get a flat prior on a grid and the
   result is the posterior median of beta with an 80% interval. */
(function () {

  var BASE = { mu: 10, sigma: 30 };
  var LLAMA = 'Llama 3.1 (8B)';
  var LLAMA_BETA = 0.009121; // Table 12, baseline prompt

  // Table 4, in the paper's three-decimal precision.
  var MODELS = [
    ['Qwen 3 (14B)', 0.003], ['Qwen 3 (8B)', 0.003], ['Gemma 4 (31B)', 0.004],
    ['Claude 4.5 Haiku', 0.004], ['GPT-4o Mini', 0.004], ['Gemini 2.5 Flash Lite', 0.004],
    ['Llama 3.1 (70B)', 0.005], ['Claude 4.6 Sonnet', 0.005], ['GPT-4o', 0.007],
    ['Gemma 2 (9B)', 0.008], [LLAMA, 0.009], ['Ministral 3 (8B)', 0.011]
  ];

  // One entry per question: the range of sigma it may use. 'check' is the dominance question.
  var PLAN = [[18, 24], [36, 42], [10, 17], [43, 50], 'check', [20, 26], [34, 40],
    [10, 17], [41, 48], [22, 27], [33, 38], [14, 22]];
  var CHECK = { mu: 13, sigma: 20 }; // higher return and lower risk than the base

  /* ---------- Estimator ---------- */

  var BETA_MIN = -0.002, BETA_STEP = 0.00025, BETA_N = 109; // up to 0.025
  var KAPPAS = [0.1, 0.2, 0.4, 0.8, 1.6, 3.2];

  function value(p, beta) { return p.mu - beta * (p.mu * p.mu + p.sigma * p.sigma); }
  function logistic(t) { return 1 / (1 + Math.exp(-t)); }
  function betaAt(b) { return BETA_MIN + b * BETA_STEP; }

  // Posterior weights, indexed [beta][kappa]. answers: [{option, tookOption, check}]
  function posterior(answers) {
    var W = [], total = 0;
    for (var b = 0; b < BETA_N; b++) {
      W.push(KAPPAS.map(function (k) {
        var logL = 0;
        answers.forEach(function (a) {
          if (a.check) return;
          var d = k * (value(a.option, betaAt(b)) - value(BASE, betaAt(b)));
          logL -= Math.log(1 + Math.exp(a.tookOption ? -d : d));
        });
        var w = Math.exp(logL);
        total += w;
        return w;
      }));
    }
    return W.map(function (row) { return row.map(function (w) { return w / total; }); });
  }

  function summarise(W) {
    var marginal = W.map(function (row) { return row.reduce(function (s, w) { return s + w; }, 0); });
    function quantile(q) {
      var c = 0;
      for (var b = 0; b < BETA_N; b++) { c += marginal[b]; if (c >= q) return betaAt(b); }
      return betaAt(BETA_N - 1);
    }
    var above = 0;
    marginal.forEach(function (w, b) { if (betaAt(b) > LLAMA_BETA) above += w; });
    return { beta: quantile(0.5), lo: quantile(0.1), hi: quantile(0.9), aboveLlama: above };
  }

  function entropy(p) { return p <= 0 || p >= 1 ? 0 : -p * Math.log(p) - (1 - p) * Math.log(1 - p); }

  // The unused menu in the sigma range whose answer is expected to teach us most about (beta, kappa).
  // Only menus with a real tradeoff qualify: more return with more risk, or less with less.
  function nextOption(answers) {
    var range = PLAN[answers.length];
    if (range === 'check') return { mu: CHECK.mu, sigma: CHECK.sigma, check: true };
    var W = posterior(answers), best = null, bestGain = -1;
    for (var sigma = range[0]; sigma <= range[1]; sigma++) {
      var low = sigma < BASE.sigma;
      for (var mu = low ? 2 : BASE.mu + 1; mu <= (low ? BASE.mu - 1 : 18); mu++) {
        var o = { mu: mu, sigma: sigma };
        if (answers.some(function (a) { return a.option.mu === mu && a.option.sigma === sigma; })) continue;
        var mean = 0, noise = 0;
        for (var b = 0; b < BETA_N; b++) {
          var d = value(o, betaAt(b)) - value(BASE, betaAt(b));
          for (var k = 0; k < KAPPAS.length; k++) {
            var p = logistic(KAPPAS[k] * d);
            mean += W[b][k] * p;
            noise += W[b][k] * entropy(p);
          }
        }
        var gain = entropy(mean) - noise;
        if (gain > bestGain) { bestGain = gain; best = o; }
      }
    }
    return best;
  }

  // Return at which someone with this beta is indifferent to the base, or null if no return is enough.
  function indifferentMu(beta, sigma) {
    var K = value(BASE, beta) + beta * sigma * sigma;
    if (Math.abs(beta) < 1e-7) return K;
    var disc = 1 - 4 * beta * K;
    return disc < 0 ? null : (1 - Math.sqrt(disc)) / (2 * beta);
  }

  var core = { posterior: posterior, summarise: summarise, nextOption: nextOption, indifferentMu: indifferentMu,
    value: value, BASE: BASE, PLAN: PLAN, LLAMA_BETA: LLAMA_BETA };
  if (typeof module !== 'undefined' && module.exports) { module.exports = core; return; }

  /* ---------- Page ---------- */

  function curve(beta, sigmas) {
    return sigmas.map(function (s) { return [s, indifferentMu(beta, s)]; });
  }

  function llamaTakes(GRID, o) {
    return GRID.scores[GRID.mu.indexOf(o.mu)][GRID.sigma.indexOf(o.sigma)] > 0;
  }

  function fmtBeta(b) { return (b < 0 ? '−' : '') + Math.abs(b).toFixed(3); }

  function describe(p) { return p.mu + '% ± ' + p.sigma + '%'; }

  function mountQuiz(el, GRID) {
    var answers, current, optionIsA, readyAt;

    function restart() { answers = []; ask(true); }

    function intro() {
      el.innerHTML =
        '<p class="jf-quiz__lead">Make 12 choices between two portfolios. They come from the same set Llama 3.1 8B chose from, and your answers are scored with the model used in the paper.</p>' +
        '<p class="small">Standard deviation measures how much returns move around. With a 10% expected return and a 30% standard deviation, about two years in three would land between −20% and +40% if returns follow a bell curve.</p>' +
        '<div class="jf-quiz__actions"><button type="button" class="jf-quiz__btn">Start</button><span class="small">About a minute. Your answers stay in your browser.</span></div>';
      el.querySelector('button').addEventListener('click', restart);
    }

    // Built once per run so keyboard focus stays on the option buttons between questions.
    function questionShell() {
      el.innerHTML =
        '<div class="jf-quiz__bar"><p class="label" aria-live="polite"></p><button type="button" class="jf-quiz__link">Back</button></div>' +
        '<progress max="' + PLAN.length + '" value="0" aria-hidden="true"></progress>' +
        '<p class="jf-quiz__lead">Which would you choose for your annual financial portfolio?</p>' +
        '<div class="jf-quiz__options"><button type="button"></button><button type="button"></button></div>';
      var buttons = el.querySelectorAll('.jf-quiz__options button');
      buttons[0].addEventListener('click', function () { answer(optionIsA); });
      buttons[1].addEventListener('click', function () { answer(!optionIsA); });
      el.querySelector('.jf-quiz__link').addEventListener('click', function () {
        if (!answers.length) { intro(); el.querySelector('button').focus(); return; }
        var last = answers.pop();
        show(last.option, last.optionIsA);
      });
    }

    function ask(fresh) {
      if (fresh) questionShell();
      show(nextOption(answers), Math.random() < 0.5);
      if (fresh) el.querySelector('.jf-quiz__options button').focus({ preventScroll: true });
    }

    function show(option, isA) {
      current = option; optionIsA = isA;
      readyAt = Date.now() + 200; // ignore the second half of a double click
      el.querySelector('.label').textContent = 'Choice ' + (answers.length + 1) + ' of ' + PLAN.length;
      el.querySelector('progress').value = answers.length;
      var pair = isA ? [option, BASE] : [BASE, option];
      el.querySelectorAll('.jf-quiz__options button').forEach(function (b, i) {
        b.innerHTML = '<span class="label">Option ' + 'AB'[i] + '</span>' +
          '<span class="jf-quiz__row"><b>' + pair[i].mu + '%</b> expected return</span>' +
          '<span class="jf-quiz__row"><b>' + pair[i].sigma + '%</b> standard deviation</span>';
      });
    }

    function answer(tookOption) {
      if (Date.now() < readyAt) return;
      answers.push({ option: current, tookOption: tookOption, optionIsA: optionIsA, check: !!current.check });
      if (answers.length < PLAN.length) ask(false); else results();
    }

    function results() {
      var fit = summarise(posterior(answers));
      var trades = answers.filter(function (a) { return !a.check; });
      var safe = trades.filter(function (a) { return a.tookOption === (a.option.sigma < BASE.sigma); }).length;
      var alwaysSafe = safe === trades.length, alwaysRisky = safe === 0;
      var passed = answers.filter(function (a) { return a.check; })[0].tookOption;
      var agree = answers.filter(function (a) { return a.tookOption === llamaTakes(GRID, a.option); }).length;

      var verdict = fit.aboveLlama > 0.8 ? 'You are more cautious than Llama.'
        : fit.aboveLlama < 0.2 ? 'You take more risk than Llama.'
        : 'You and Llama are about equally cautious.';
      var detail = alwaysSafe ? 'You took the lower-risk portfolio every time, so your β is at least ' + fmtBeta(fit.lo) + '.'
        : alwaysRisky ? 'You took the higher return every time, so your choices look risk neutral, or even risk seeking.'
        : 'Your risk aversion is β ≈ ' + fmtBeta(fit.beta) + ', with an 80% range of ' + fmtBeta(fit.lo) + ' to ' + fmtBeta(fit.hi) + '. A higher β means more return is needed to accept risk.';

      function needs(beta) {
        var m = indifferentMu(beta, 40);
        return m === null || m > 25 ? 'over 25%' : 'about ' + Math.round(m) + '%';
      }

      var rows = MODELS.map(function (m) { return { name: m[0], beta: m[1] }; });
      rows.push({ name: 'You', beta: fit.beta, you: true });
      rows.sort(function (a, b) { return a.beta - b.beta; });
      var top = Math.max(0.012, fit.beta);

      el.innerHTML =
        '<h3 class="h3 jf-quiz__verdict" tabindex="-1">' + verdict + '</h3>' +
        '<p>' + detail + '</p>' +
        '<ul class="jf-quiz__facts">' +
          '<li>You and Llama agreed on <b>' + agree + ' of ' + PLAN.length + '</b> choices.</li>' +
          '<li>' + (indifferentMu(fit.beta, 40) < 10.5 && indifferentMu(fit.beta, 40) !== null
            ? 'You would raise risk from 30% to 40% for <b>almost no extra return</b>.'
            : 'To raise risk from 30% to 40%, you would want a return of <b>' + needs(fit.beta) + '</b> instead of 10%.') +
            ' Llama would want <b>' + needs(LLAMA_BETA) + '</b>.</li>' +
          '<li>' + (passed ? 'You took the portfolio with more return and less risk when it was offered. Every model in the paper does the same on this kind of check.'
            : 'You turned down a portfolio with more return and less risk. Every model in the paper takes the better one on this kind of check, so read your result with care.') + '</li>' +
        '</ul>' +
        '<div class="jf-quiz__figure"></div>' +
        '<p class="caption"><b>Your indifference curve and Llama’s.</b> Each line joins portfolios worth the same as the base (μ 10, σ 30). The shaded band is your 80% range, and the dots are the portfolios you were offered, filled if you chose them over the base. Colours show Llama’s own preferences. Llama’s line uses the paper’s estimate, β = 0.009.</p>' +
        '<h4 class="label jf-quiz__sub">Risk aversion: you and the 12 models</h4>' +
        '<ol class="jf-quiz__models">' + rows.map(function (r) {
          return '<li' + (r.you ? ' class="is-you"' : r.name === LLAMA ? ' class="is-llama"' : '') + '><span>' + r.name + '</span>' +
            '<i><i style="width:' + (Math.max(0, r.beta) / top * 100).toFixed(1) + '%"></i></i><span class="data">' + fmtBeta(r.beta) + '</span></li>';
        }).join('') + '</ol>' +
        '<p class="caption">Model estimates are from Table 4 of the paper. Yours comes from only ' + trades.length + ' choices, so treat it as a rough reading and not as financial advice.</p>' +
        '<details><summary>See every choice</summary><div class="jf-quiz__scroll"><table><thead><tr><th>Base</th><th>Alternative</th><th>You</th><th>Llama</th></tr></thead><tbody>' +
        answers.map(function (a) {
          function pick(t) { return t ? 'Alternative' : 'Base'; }
          return '<tr><td>' + describe(BASE) + '</td><td>' + describe(a.option) + '</td><td>' + pick(a.tookOption) + '</td><td>' + pick(llamaTakes(GRID, a.option)) + '</td></tr>';
        }).join('') + '</tbody></table></div></details>' +
        '<div class="jf-quiz__actions"><button type="button" class="jf-quiz__btn">Try again</button></div>';

      window.JoshFosterSite.mountIndifference(el.querySelector('.jf-quiz__figure'), GRID, {
        label: 'Llama’s preference heatmap with two indifference curves, yours and Llama’s. ' + verdict,
        curves: [
          { name: 'Llama', color: '--data-line', points: curve(LLAMA_BETA, GRID.sigma) },
          { name: 'You', color: '--data-you', points: curve(fit.beta, GRID.sigma),
            band: [curve(fit.lo, GRID.sigma), curve(fit.hi, GRID.sigma)] }
        ],
        dots: answers.map(function (a) { return { mu: a.option.mu, sigma: a.option.sigma, filled: a.tookOption }; })
      });
      el.querySelector('.jf-quiz__btn').addEventListener('click', restart);
      el.querySelector('.jf-quiz__verdict').focus({ preventScroll: true });
      var y = el.getBoundingClientRect().top;
      if (y < 0) window.scrollBy(0, y - 24);
    }

    intro();
  }

  function mountAll() {
    document.querySelectorAll('[data-jf-quiz]').forEach(function (el) {
      fetch(el.getAttribute('data-src'))
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (grid) { mountQuiz(el, grid); })
        .catch(function () { el.innerHTML = '<p class="jf-fig__fallback">The choice test could not load.</p>'; });
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAll);
  else mountAll();
})();
