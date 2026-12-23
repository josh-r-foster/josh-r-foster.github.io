/* Plan ten auctions: choose formats for a charity's year, then compare the plan with the best one
   that varies no more. Markup: <div data-jf-plan></div>.

   mean and sd are the revenue per auction, in dollars, from the paper's field study at 95 Rotary club
   meetings (the points in Figure 6b), rounded to $1. The ten auctions are separate events with
   different bidders, so their revenues are treated as independent: means add up and variances add up.
   Nothing is sent anywhere. */
(function () {

  var FORMATS = [
    { name: 'Live auction', rule: 'The price rises until one bidder is left. Only the winner pays.', mean: 63, sd: 25 },
    { name: 'Raffle', rule: 'People buy $5 tickets and one is drawn. Every ticket is paid for.', mean: 179, sd: 80 },
    { name: 'Live auction with entry fee', rule: 'Bidders pay $5 to enter a live auction. Half of the fees go to one person drawn at random.', mean: 103, sd: 44 },
    { name: 'Sealed all-pay auction', rule: 'Everyone writes down one bid. The highest wins, but all bidders pay what they bid.', mean: 211, sd: 111 },
    { name: 'Bucket auction', rule: 'A bucket goes around and you add $5 to stay in. The last person in wins. All the money is kept.', mean: 393, sd: 257 }
  ];
  var EVENTS = 10;

  function money(x) { return '$' + Math.round(x).toLocaleString('en-US'); }

  function total(counts) {
    var mean = 0, variance = 0;
    counts.forEach(function (n, i) { mean += n * FORMATS[i].mean; variance += n * FORMATS[i].sd * FORMATS[i].sd; });
    return { counts: counts, mean: mean, variance: variance, sd: Math.sqrt(variance) };
  }

  // Every way to split the ten auctions across the formats (1,001 plans).
  var PLANS = (function split(left, k) {
    if (k === 1) return [[left]];
    var out = [];
    for (var n = 0; n <= left; n++) split(left - n, k - 1).forEach(function (rest) { out.push([n].concat(rest)); });
    return out;
  })(EVENTS, FORMATS.length).map(total);

  function bestWithin(variance) {
    return PLANS.reduce(function (best, p) {
      if (p.variance > variance) return best;
      return !best || p.mean > best.mean || (p.mean === best.mean && p.variance < best.variance) ? p : best;
    }, null);
  }

  function list(counts) {
    var parts = [];
    counts.forEach(function (n, i) { if (n) parts.push(n + ' × ' + FORMATS[i].name.toLowerCase()); });
    return parts.join(', ');
  }

  function mount(el) {
    var counts = FORMATS.map(function () { return 0; }), done = false, limit = null; // null: the visitor's own variation
    var sds = PLANS.map(function (p) { return p.sd; });
    var lo = Math.ceil(Math.min.apply(null, sds) / 10) * 10, hi = Math.ceil(Math.max.apply(null, sds) / 10) * 10;
    var xMax = hi * 1.06, yMax = Math.max.apply(null, PLANS.map(function (p) { return p.mean; })) * 1.1;

    function x(sd) { return sd / xMax * 1000; }
    function y(mean) { return 100 - mean / yMax * 100; }
    function dot(p) { return 'M' + x(p.sd).toFixed(1) + ' ' + y(p.mean).toFixed(2) + 'h0'; }

    var live = total([EVENTS, 0, 0, 0, 0]), bucket = total([0, 0, 0, 0, EVENTS]);

    el.innerHTML =
      '<ul class="jf-plan__formats">' + FORMATS.map(function (f, i) {
        return '<li><div><b>' + f.name + '</b><span>' + f.rule + '</span><span class="jf-plan__facts" hidden>Raises ' + money(f.mean) + ' on average, give or take ' + money(f.sd) + '</span></div>' +
          '<div class="jf-plan__count"><button type="button" data-i="' + i + '" data-d="-1" aria-label="Remove one: ' + f.name + '">−</button>' +
          '<output aria-label="' + f.name + '">0</output>' +
          '<button type="button" data-i="' + i + '" data-d="1" aria-label="Add one: ' + f.name + '">+</button></div>' +
          '<p class="jf-plan__versus" hidden><span>You <b class="is-you"></b></span><span>Best <b class="is-best"></b></span></p></li>';
      }).join('') + '</ul>' +
      '<div class="jf-quiz__actions"><button type="button" class="jf-quiz__btn">Compare my plan</button><span class="jf-plan__left" role="status"></span></div>' +
      '<div class="jf-plan__result" tabindex="-1" hidden>' +
        '<p class="jf-quiz__lead"></p><p class="jf-plan__why" aria-live="polite"></p>' +
        '<div class="jf-reserve__dial"><label for="jf-plan-limit"><span>The most your year’s total can vary</span><output for="jf-plan-limit"></output></label>' +
        '<input id="jf-plan-limit" type="range" min="' + lo + '" max="' + hi + '" step="10"></div>' +
        '<div class="jf-plan__chart"><p class="small">Average raised in the year</p><div class="jf-plan__plot">' +
          '<svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><path class="is-over"/><path class="is-all"/><path class="is-best"/><path class="is-you"/></svg>' +
          '<span class="small" aria-hidden="true" style="left:' + x(live.sd) / 10 + '%;top:' + (y(live.mean) + 6) + '%">All live, ' + money(live.mean) + '</span>' +
          '<span class="small" aria-hidden="true" style="right:' + (102 - x(bucket.sd) / 10) + '%;top:' + y(bucket.mean) + '%">All bucket, ' + money(bucket.mean) + '</span>' +
          '</div><p class="small jf-plan__xaxis">How much it varies →</p>' +
          '<p class="jf-plan__key small"><span><i class="is-you"></i>Your plan</span><span><i class="is-best"></i>Best plan within the limit</span><span><i></i>Every other plan</span><span><i class="is-over"></i>Varies too much</span></p>' +
        '</div>' +
        '<div class="jf-quiz__actions"><button type="button" class="jf-quiz__btn">Change my plan</button></div>' +
      '</div>';

    function $(s) { return el.querySelector(s); }
    function each(s, f) { el.querySelectorAll(s).forEach(f); }
    var buttons = el.querySelectorAll('.jf-quiz__btn'), slider = $('#jf-plan-limit');

    function draw() {
      var left = EVENTS - counts.reduce(function (a, b) { return a + b; }, 0);
      each('.jf-plan__count output', function (o, i) { o.textContent = counts[i]; });
      each('.jf-plan__count button', function (b) {
        b.disabled = b.getAttribute('data-d') > 0 ? !left : !counts[b.getAttribute('data-i')];
      });
      each('.jf-plan__count', function (d) { d.hidden = done; });
      each('.jf-plan__facts, .jf-plan__versus', function (d) { d.hidden = !done; });
      buttons[0].disabled = left > 0;
      buttons[0].parentNode.hidden = done;
      $('.jf-plan__left').textContent = left ? left + (left === 1 ? ' auction' : ' auctions') + ' left to plan' : 'All ten planned';
      $('.jf-plan__result').hidden = !done;
      if (!done) return;

      var you = total(counts), most = limit === null ? you.variance : limit * limit, best = bestWithin(most);
      var shown = limit === null ? you.sd : limit;
      each('.jf-plan__versus .is-you', function (b, i) { b.textContent = you.counts[i]; });
      each('.jf-plan__versus .is-best', function (b, i) { b.textContent = best.counts[i]; });
      slider.value = shown;
      $('.jf-plan__result output').textContent = '± ' + money(shown);
      slider.setAttribute('aria-valuetext', 'plus or minus ' + money(shown));

      $('.jf-quiz__lead').textContent = 'Your plan raises ' + money(you.mean) + ' on average, give or take ' + money(you.sd) + '.';
      var better = best.mean - you.mean, plan = ' (' + list(best.counts) + ')';
      $('.jf-plan__why').textContent = limit === null
        ? (better > 0
          ? 'You could raise ' + money(better) + ' more without the total varying any more. The best such plan averages ' + money(best.mean) + plan + '.'
          : 'No other plan raises more without varying more. To raise more, you would have to accept a less predictable year.')
        : 'If the total can vary by up to ' + money(limit) + ', the best plan averages ' + money(best.mean) + plan + '. ' +
          (better > 0 ? 'That is ' + money(better) + ' more than yours.' : better < 0 ? 'That is ' + money(-better) + ' less than yours, in exchange for a steadier year.' : 'That is the same as yours.');

      $('path.is-all').setAttribute('d', PLANS.filter(function (p) { return p.variance <= most; }).map(dot).join(''));
      $('path.is-over').setAttribute('d', PLANS.filter(function (p) { return p.variance > most; }).map(dot).join(''));
      $('path.is-best').setAttribute('d', dot(best));
      $('path.is-you').setAttribute('d', dot(you));
    }

    $('.jf-plan__formats').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      counts[b.getAttribute('data-i')] += +b.getAttribute('data-d');
      draw();
    });
    slider.addEventListener('input', function () { limit = +slider.value; draw(); });
    buttons[0].addEventListener('click', function () {
      done = true; limit = null; draw();
      $('.jf-plan__result').focus({ preventScroll: true });
      $('.jf-plan__result').scrollIntoView({ block: 'nearest' });
    });
    buttons[1].addEventListener('click', function () {
      done = false; draw();
      el.scrollIntoView({ block: 'start' });
      $('.jf-plan__count button:not(:disabled)').focus({ preventScroll: true });
    });
    draw();
  }

  function mountAll() { document.querySelectorAll('[data-jf-plan]').forEach(mount); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAll);
  else mountAll();
})();
