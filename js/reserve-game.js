/* Set the reserve: choose a reserve price for a real car, then compare it with the paper's.
   Markup: <div data-jf-reserve data-src="…/listings.json"></div>.

   The paper's rule is reserve = (value + psi) / (1 - xi), where value is what the car is worth to the
   seller, and psi and xi describe the upper tail of buyers' valuations, fitted from the listing text.
   The estimates are precomputed. Nothing is sent anywhere and no model runs in the page. */
(function () {

  function near(x) { return Math.round(x / 100) * 100; }
  function money(x) { return '$' + Math.round(x).toLocaleString('en-US'); }

  function mount(el, cars) {
    var now = 0;

    cars.forEach(function (c) {
      c.best = function (v) { return (v + c.psi) / (1 - c.xi); };
      // Everything drawn stays where the bids inform the fitted tail.
      c.vMin = near(Math.max(c.value * 0.6, c.range[0]) + 49);
      c.vMax = near(c.value * 1.8);
      c.lo = c.vMin;
      c.hi = near(Math.min(Math.max(2.2 * c.best(c.value), 1.15 * c.highBid), c.range[1]) - 49);
      c.v = c.value; // shown to the nearest $100
      c.yours = near((c.lo + c.hi) / 2);
      c.done = false;
      // Expected gain over keeping the car, with one interested buyer, as a share of the most possible.
      c.gain = function (r) {
        var b = c.best(c.v);
        return r <= c.v ? 0 : (r - c.v) / (b - c.v) * Math.pow((c.psi + c.xi * r) / (c.psi + c.xi * b), -1 / c.xi);
      };
    });

    function dial(name, text, cls) {
      return '<div class="jf-reserve__dial ' + cls + '"><label for="jf-reserve-' + name + '"><span>' + text + '</span>' +
        '<output for="jf-reserve-' + name + '"></output></label><input id="jf-reserve-' + name + '" type="range" step="100"></div>';
    }

    el.innerHTML =
      '<div class="jf-reserve__cars" role="group" aria-label="Choose a car">' + cars.map(function (c, i) {
        return '<button type="button" data-car="' + i + '">' + c.title + '</button>';
      }).join('') + '</div>' +
      '<h3 class="jf-reserve__title" tabindex="-1"></h3>' +
      '<ul class="jf-reserve__facts"></ul>' +
      '<p class="small"><a class="jf-reserve__link">See the listing</a> (it shows how the auction ended)</p>' +
      dial('value', 'What the car is worth to the seller if it doesn’t sell', 'is-value') +
      dial('yours', 'Your reserve', 'is-yours') +
      '<div class="jf-quiz__actions"><button type="button" class="jf-quiz__btn">Set this reserve</button></div>' +
      '<div class="jf-reserve__result" tabindex="-1" hidden>' +
        '<p class="jf-quiz__lead"></p><p class="jf-reserve__why"></p>' +
        '<div class="jf-reserve__chart">' +
          '<svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><path class="is-gain"/><path class="is-bid"/><path class="is-you"/><path class="is-model"/></svg>' +
          '<div class="jf-reserve__axis data" aria-hidden="true"><span></span><span></span></div>' +
          '<p class="jf-reserve__key small"><span><i class="is-gain"></i>Seller’s expected gain with one interested buyer</span><span><i></i>Model’s reserve</span><span><i class="is-you"></i>Your reserve</span><span><i class="is-bid"></i>High bid</span></p>' +
        '</div>' +
        '<p class="jf-reserve__auction"></p>' +
        '<div class="jf-quiz__actions"><button type="button" class="jf-quiz__btn">Next car</button></div>' +
      '</div>';

    function $(s) { return el.querySelector(s); }
    var value = $('#jf-reserve-value'), yours = $('#jf-reserve-yours');
    var set = el.querySelectorAll('.jf-quiz__btn')[0], next = el.querySelectorAll('.jf-quiz__btn')[1];

    function load(i) {
      now = i;
      var c = cars[i];
      el.querySelectorAll('[data-car]').forEach(function (b, k) { b.setAttribute('aria-pressed', k === i); });
      $('.jf-reserve__title').textContent = c.title;
      $('.jf-reserve__facts').innerHTML = c.facts.map(function (f) { return '<li>' + f + '</li>'; }).join('');
      $('.jf-reserve__link').href = c.url;
      value.min = c.vMin; value.max = c.vMax; value.value = c.v;
      yours.min = c.lo; yours.max = c.hi; yours.value = c.yours;
      draw();
    }

    function sells(c, r) { return c.highBid >= r; }

    function draw() {
      var c = cars[now], best = near(c.best(c.v)), gap = c.yours - best;
      $('.is-value output').textContent = money(near(c.v));
      $('.is-yours output').textContent = money(c.yours);
      value.setAttribute('aria-valuetext', money(near(c.v)));
      yours.setAttribute('aria-valuetext', money(c.yours));
      // The seller's value is fixed until the first answer, then it becomes something to explore.
      value.hidden = !c.done;
      set.parentNode.hidden = c.done;
      $('.jf-reserve__result').hidden = !c.done;
      if (!c.done) return;

      function x(r) { return (r - c.lo) / (c.hi - c.lo) * 1000; }
      function mark(r) { return 'M' + x(r) + ' 100 V0'; }
      var path = 'M' + x(c.v) + ' 100';
      for (var k = 1; k <= 200; k++) {
        var r = c.v + (c.hi - c.v) * k / 200;
        path += ' L' + x(r).toFixed(1) + ' ' + (100 - 92 * c.gain(r)).toFixed(2);
      }
      $('path.is-gain').setAttribute('d', path + ' L1000 100 Z');
      $('path.is-model').setAttribute('d', mark(best));
      $('path.is-you').setAttribute('d', mark(c.yours));
      $('path.is-bid').setAttribute('d', mark(c.highBid));
      var ends = el.querySelectorAll('.jf-reserve__axis span');
      ends[0].textContent = money(c.lo); ends[1].textContent = money(c.hi);

      $('.jf-quiz__lead').textContent = 'The model’s reserve is ' + money(best) + '. ' +
        (gap ? 'Yours is ' + money(Math.abs(gap)) + (gap > 0 ? ' higher.' : ' lower.') : 'So is yours.');
      $('.jf-reserve__why').textContent = (c.yours <= c.v
        ? 'Your reserve is no higher than what the car is worth to the seller, so a sale at that price gains them nothing. '
        : gap > 0 ? 'A higher reserve earns more if it is met, but it is more likely to end with no sale. '
        : gap < 0 ? 'A lower reserve is more likely to be met, but the seller may give the car up for too little. ' : '') +
        'For this car, each extra $1,000 it is worth to the seller raises the model’s reserve by about ' + money(Math.round(100 / (1 - c.xi)) * 10) + '. Move the seller’s value to see.';

      var a = sells(c, c.yours), b = sells(c, best);
      $('.jf-reserve__auction').innerHTML = '<b>In the real auction, bidding reached ' + money(c.highBid) + ' in ' + c.closed +
        ' and ' + (c.reserveMet ? 'met' : 'did not meet') + ' the seller’s secret reserve.</b> ' +
        'With the same bids, ' + (a === b
          ? 'your reserve and the model’s would both have ' + (a ? 'been met.' : 'gone unmet.')
          : (a ? 'yours would have been met, but the model’s would not.' : 'the model’s would have been met, but yours would not.'));
    }

    value.addEventListener('input', function () { cars[now].v = +value.value; draw(); });
    yours.addEventListener('input', function () { cars[now].yours = +yours.value; draw(); });
    set.addEventListener('click', function () { cars[now].done = true; draw(); $('.jf-reserve__result').focus({ preventScroll: true }); });
    next.addEventListener('click', function () {
      load((now + 1) % cars.length);
      $('.jf-reserve__title').focus({ preventScroll: true });
      el.scrollIntoView({ block: 'start' });
    });
    $('.jf-reserve__cars').addEventListener('click', function (e) {
      var b = e.target.closest('[data-car]');
      if (b) load(+b.getAttribute('data-car'));
    });
    load(0);
  }

  function mountAll() {
    document.querySelectorAll('[data-jf-reserve]').forEach(function (el) {
      fetch(el.getAttribute('data-src'))
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (cars) { mount(el, cars); })
        .catch(function () { el.innerHTML = '<p class="jf-fig__fallback">The cars could not be loaded.</p>'; });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAll);
  else mountAll();
})();
