/* Price the car: a model's predicted price for one vehicle listing, after each word it reads.
   Markup: <div data-jf-reader data-src="…/bmw_listing.json" data-high-bid="82500"></div>.
   The high bid is for a car that did not sell. It is revealed after the last word.

   The predictions are precomputed. research/reserve-prices/data/export_listing_predictions.py builds the
   file from the learning preferences talk. Nothing is sent anywhere and no model runs in the page. */
(function () {

  var TICK = 110; // milliseconds per word while playing
  var MOVES = 5; // how many of the largest changes to list

  function round(x) { return Math.round(x / 1000) * 1000; }
  function money(x) { return '$' + round(x).toLocaleString('en-US'); }
  function signed(x) { return (x < 0 ? '−' : '+') + money(Math.abs(x)); }
  function escape(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function bare(word) { return word.replace(/[.,;:]+$/, ''); }

  function mount(el, data) {
    var words = data.words, q = data.quantiles, density = data.density, step = data.step;
    var last = words.length - 1;
    var top = density[0].length * step; // the right edge of the price axis, in dollars
    var highBid = +el.getAttribute('data-high-bid');
    var at = 0, timer = null;

    // The change in the displayed estimate, so the numbers on the page always add up.
    function change(i) { return round(q[i][1]) - round(q[i - 1][1]); }

    /* ---------- Shapes ---------- */

    // One density as a path. x is in dollars, y runs from 0 (axis) up to 1000 (highest peak of any word).
    function curve(i) {
      return 'M0 0' + density[i].map(function (v, k) { return ' L' + (k + 0.5) * step + ' ' + -v; }).join('') + ' L' + top + ' 0';
    }

    var trailTop = Math.max.apply(null, q.map(function (r) { return r[2]; }));
    function line(k) { return q.map(function (r, i) { return i + ' ' + -r[k]; }); }

    var ticks = [0, 100000, 200000, 300000];
    var moves = words.map(function (w, i) { return i; }).slice(1)
      .sort(function (a, b) { return Math.abs(change(b)) - Math.abs(change(a)); })
      .slice(0, MOVES).sort(function (a, b) { return a - b; });

    // The high bid is not a sale price, so the ending keeps the two apart.
    var end = q[last], gap = round(end[1]) - highBid;
    var ending = '<b>The car didn’t sell. Bidding stopped at $' + highBid.toLocaleString('en-US') + '.</b> That is $' +
      Math.abs(gap).toLocaleString('en-US') + (gap < 0 ? ' above' : ' below') + ' the model’s final estimate' +
      (highBid >= end[0] && highBid <= end[2] ? ', but inside its 80% range.' : ' and outside its 80% range.');

    /* ---------- Markup ---------- */

    el.innerHTML =
      '<div class="jf-reader__head">' +
        '<div><p class="label">Model’s estimate</p><p class="jf-reader__price"></p><p class="small jf-reader__range"></p></div>' +
        '<div><p class="label">Last word read</p><p class="jf-reader__word"></p><p class="small jf-reader__change"></p></div>' +
      '</div>' +
      '<div class="jf-reader__chart">' +
        '<svg viewBox="0 -1040 ' + top + ' 1040" preserveAspectRatio="none" aria-hidden="true">' +
          '<path class="is-now"/><path class="is-first" d="' + curve(0) + '"/><path class="is-mid"/><path class="is-bid"/></svg>' +
        '<div class="jf-reader__axis data" aria-hidden="true">' + ticks.map(function (t) {
          return '<span style="left:' + t / top * 100 + '%">$' + t / 1000 + (t ? 'k' : '') + '</span>';
        }).join('') + '</div>' +
        '<p class="jf-reader__key small"><span><i class="is-now"></i>Predicted sale price now</span><span><i class="is-first"></i>From the title and date alone</span><span class="jf-reader__bidkey" hidden><i class="is-bid"></i>High bid</span></p>' +
      '</div>' +
      '<div class="jf-reader__controls">' +
        '<button type="button" class="jf-quiz__btn"></button>' +
        '<div class="jf-reader__track">' +
          '<svg viewBox="0 ' + -trailTop + ' ' + last + ' ' + trailTop + '" preserveAspectRatio="none" aria-hidden="true">' +
            '<path class="is-band" d="M' + line(2).concat(line(0).reverse()).join(' L') + ' Z"/>' +
            '<path class="is-trail" d="M' + line(1).join(' L') + '"/><path class="is-cursor"/></svg>' +
          '<input type="range" min="0" max="' + last + '" step="1" value="0" aria-label="Words of the description read">' +
          '<p class="small jf-reader__count"></p>' +
        '</div>' +
      '</div>' +
      '<p class="jf-reader__result" aria-live="polite"></p>' +
      '<div class="jf-reader__moves"><p class="label">Jump to the biggest changes</p>' + moves.map(function (i) {
        return '<button type="button" data-word="' + i + '">' + escape(bare(words[i])) + ' <span class="data">' + signed(change(i)) + '</span></button>';
      }).join('') + '</div>' +
      '<div class="jf-reader__text" tabindex="0" role="group" aria-label="The listing">' + words.map(function (w, i) {
        return '<span data-word="' + i + '">' + escape(w).replace(/\n/g, '<br>') + '</span>';
      }).join(' ') + '</div>';

    function $(s) { return el.querySelector(s); }
    var spans = el.querySelectorAll('.jf-reader__text span');
    var slider = $('input'), play = $('.jf-reader__controls button'), box = $('.jf-reader__text');

    /* ---------- State ---------- */

    function show(i) {
      at = i;
      var r = q[i];
      $('.jf-reader__price').textContent = money(r[1]);
      $('.jf-reader__range').textContent = '80% range: ' + money(r[0]) + ' to ' + money(r[2]);
      $('.jf-reader__word').textContent = i ? bare(words[i]) : 'Title and date';
      var c = i ? change(i) : 0;
      $('.jf-reader__change').textContent = !i ? 'The description comes next' : c ? signed(c) + ' from the word before' : 'No change, to the nearest $1,000';
      $('path.is-now').setAttribute('d', curve(i));
      $('path.is-mid').setAttribute('d', 'M' + r[1] + ' 0 V-1040');
      $('path.is-cursor').setAttribute('d', 'M' + i + ' 0 V' + -trailTop);
      $('.jf-reader__count').textContent = i + ' of ' + last + ' words of the description';
      var done = i === last;
      $('path.is-bid').setAttribute('d', done ? 'M' + highBid + ' 0 V-1040' : '');
      $('.jf-reader__bidkey').hidden = !done;
      $('.jf-reader__result').innerHTML = done ? ending : 'What did bidders do? Read to the end to find out.';
      slider.value = i;
      slider.setAttribute('aria-valuetext', i + ' words read, estimate ' + money(r[1]));
      for (var k = 0; k < spans.length; k++) spans[k].className = k < i ? 'is-read' : k === i ? (i ? 'is-read is-latest' : 'is-read') : '';
      // Keep the latest word in view inside the box, without moving the page.
      var y = spans[i].offsetTop - box.offsetTop;
      if (i === 0) box.scrollTop = 0;
      else if (y < box.scrollTop + 8 || y > box.scrollTop + box.clientHeight - 56) box.scrollTop = y - box.clientHeight / 3;
      label();
    }

    function label() { play.textContent = timer ? 'Pause' : at === last ? 'Read again' : at ? 'Keep reading' : 'Start reading'; }
    function stop() { clearInterval(timer); timer = null; label(); }
    function start() {
      if (at === last) show(0);
      timer = setInterval(function () {
        show(at + 1);
        if (at === last) stop();
      }, TICK);
      label();
    }
    function jump(e) {
      var target = e.target.closest('[data-word]');
      if (target) { stop(); show(+target.getAttribute('data-word')); }
    }

    play.addEventListener('click', function () { if (timer) stop(); else start(); });
    slider.addEventListener('input', function () { stop(); show(+slider.value); });
    $('.jf-reader__moves').addEventListener('click', jump);
    box.addEventListener('click', jump);
    show(0);
  }

  function mountAll() {
    document.querySelectorAll('[data-jf-reader]').forEach(function (el) {
      fetch(el.getAttribute('data-src'))
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (data) { mount(el, data); })
        .catch(function () { el.innerHTML = '<p class="jf-fig__fallback">The listing could not be loaded.</p>'; });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAll);
  else mountAll();
})();
