/* Live indifference-curve figure for "Do LLMs Have Utility Functions?".
   Markup: <div data-jf-figure="full" data-src="/research/ai-preferences/data/indifference_grid.json"></div>
   Data: {sigma:[...], mu:[...], scores:[muIndex][sigmaIndex], base_mu, base_sigma}, from export_indifference_grid.py.
   Colours come from the CSS custom properties in /css/site.css. Nothing animates. */
(function () {

  function cssVar(el, name, fallback) {
    var v = getComputedStyle(el).getPropertyValue(name).trim();
    return v || fallback;
  }
  function hexToRgb(h) {
    h = h.replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    var n = parseInt(h.slice(0, 6), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function parseColor(s) {
    if (s.charAt(0) === '#') return hexToRgb(s);
    var m = s.match(/[\d.]+/g);
    return m ? [+m[0], +m[1], +m[2]] : [0, 0, 0];
  }
  function mix(a, b, t) {
    return 'rgb(' + Math.round(a[0] + (b[0] - a[0]) * t) + ',' + Math.round(a[1] + (b[1] - a[1]) * t) + ',' + Math.round(a[2] + (b[2] - a[2]) * t) + ')';
  }
  function maxAbs(GRID) {
    var m = 0;
    GRID.scores.forEach(function (r) { r.forEach(function (v) { if (v !== null && Math.abs(v) > m) m = Math.abs(v); }); });
    return m;
  }

  // Zero contour by marching squares over cell centres.
  function zeroSegments(GRID) {
    var S = GRID.scores, segs = [];
    function lerp(a, b) { return a / (a - b); }
    for (var i = 0; i < S.length - 1; i++) {
      for (var j = 0; j < S[0].length - 1; j++) {
        var v = [S[i][j], S[i][j + 1], S[i + 1][j + 1], S[i + 1][j]];
        var c = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]];
        var pts = [];
        for (var k = 0; k < 4; k++) {
          var a = v[k], b = v[(k + 1) % 4];
          if ((a > 0) !== (b > 0)) {
            var t = lerp(a, b), p = c[k], q = c[(k + 1) % 4];
            pts.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
          }
        }
        if (pts.length === 2) segs.push(pts);
        if (pts.length === 4) { segs.push([pts[0], pts[1]]); segs.push([pts[2], pts[3]]); }
      }
    }
    return segs;
  }

  function fmt(v) { return (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(2); }

  function mountIndifference(el, GRID, opts) {
    opts = opts || {};
    var MAX = maxAbs(GRID), SEGS = zeroSegments(GRID);
    el.classList.add('jf-fig');
    el.innerHTML =
      '<div class="jf-fig__readout" aria-live="polite"></div>' +
      '<canvas class="jf-fig__canvas" tabindex="0" role="img" aria-label="Heatmap of how strongly the model prefers each portfolio over the base portfolio, by risk and expected return, with the estimated indifference curve."></canvas>' +
      '<div class="jf-fig__legend"><span>Prefers base</span><i></i><span>Prefers option</span></div>';
    var canvas = el.querySelector('canvas'), readout = el.querySelector('.jf-fig__readout');
    var ctx = canvas.getContext('2d');
    var nx = GRID.sigma.length, ny = GRID.mu.length;
    var sel = { i: GRID.mu.indexOf(GRID.base_mu), j: GRID.sigma.indexOf(GRID.base_sigma) };
    var box = null;

    function setReadout() {
      var v = GRID.scores[sel.i][sel.j];
      var base = sel.i === GRID.mu.indexOf(GRID.base_mu) && sel.j === GRID.sigma.indexOf(GRID.base_sigma);
      readout.innerHTML = '<b>μ ' + GRID.mu[sel.i] + '</b> · <b>σ ' + GRID.sigma[sel.j] + '</b> · Δz <b>' + fmt(v) + '</b>' +
        '<span>' + (base ? 'the base portfolio' : v > 0.05 ? 'preferred to the base' : v < -0.05 ? 'base preferred' : 'roughly indifferent') + '</span>';
    }

    function draw() {
      var w = el.clientWidth;
      if (!w) return;
      var h = Math.round(w * (opts.compact ? 0.62 : 0.6));
      var dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var pos = parseColor(cssVar(el, '--data-pos', '#034638'));
      var mid = parseColor(cssVar(el, '--data-mid', '#f3f2ee'));
      var neg = parseColor(cssVar(el, '--data-neg', '#4f2683'));
      var line = cssVar(el, '--data-line', '#000');
      var soft = cssVar(el, '--ink-soft', '#63666a');
      var axis = cssVar(el, '--border', '#7e7f74');
      var mono = cssVar(el, '--font-mono', 'monospace');
      var L = opts.compact ? 30 : 44, B = opts.compact ? 22 : 34, T = 6, R = 6;
      var pw = w - L - R, ph = h - T - B, cw = pw / nx, ch = ph / ny;
      box = { L: L, T: T, cw: cw, ch: ch };
      ctx.clearRect(0, 0, w, h);
      for (var i = 0; i < ny; i++) {
        for (var j = 0; j < nx; j++) {
          var v = GRID.scores[i][j], t = Math.min(1, Math.abs(v) / MAX);
          ctx.fillStyle = v >= 0 ? mix(mid, pos, t) : mix(mid, neg, t);
          ctx.fillRect(L + j * cw, T + (ny - 1 - i) * ch, Math.ceil(cw), Math.ceil(ch));
        }
      }
      // indifference curve
      ctx.strokeStyle = line; ctx.lineWidth = 2; ctx.lineCap = 'round';
      ctx.beginPath();
      SEGS.forEach(function (s) {
        ctx.moveTo(L + (s[0][1] + 0.5) * cw, T + (ny - 1 - s[0][0] + 0.5) * ch);
        ctx.lineTo(L + (s[1][1] + 0.5) * cw, T + (ny - 1 - s[1][0] + 0.5) * ch);
      });
      ctx.stroke();
      // base portfolio
      var bi = GRID.mu.indexOf(GRID.base_mu), bj = GRID.sigma.indexOf(GRID.base_sigma);
      ctx.beginPath(); ctx.arc(L + (bj + 0.5) * cw, T + (ny - 1 - bi + 0.5) * ch, Math.max(4, cw * 0.6), 0, Math.PI * 2);
      ctx.fillStyle = mix(mid, mid, 0); ctx.fill(); ctx.stroke();
      // selection
      ctx.strokeStyle = line; ctx.lineWidth = 1.5;
      ctx.strokeRect(L + sel.j * cw + 0.75, T + (ny - 1 - sel.i) * ch + 0.75, cw - 1.5, ch - 1.5);
      // axes
      ctx.strokeStyle = axis; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(L - 0.5, T); ctx.lineTo(L - 0.5, T + ph + 0.5); ctx.lineTo(L + pw, T + ph + 0.5); ctx.stroke();
      ctx.fillStyle = soft; ctx.font = (opts.compact ? 10 : 12) + 'px ' + mono;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      GRID.sigma.forEach(function (s, j) { if (s % 10 === 0) ctx.fillText(String(s), L + (j + 0.5) * cw, T + ph + 5); });
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      GRID.mu.forEach(function (m, i) { if (m % 4 === 2) ctx.fillText(String(m), L - 6, T + (ny - 1 - i + 0.5) * ch); });
      if (!opts.compact) {
        ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
        ctx.fillText('risk σ →', L + pw, h - 1);
        ctx.save(); ctx.translate(11, T); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'right'; ctx.textBaseline = 'top';
        ctx.fillText('expected return μ →', -2, -3); ctx.restore();
      }
      setReadout();
    }

    function pick(e) {
      if (!box) return;
      var r = canvas.getBoundingClientRect();
      var j = Math.floor((e.clientX - r.left - box.L) / box.cw);
      var i = ny - 1 - Math.floor((e.clientY - r.top - box.T) / box.ch);
      if (i >= 0 && i < ny && j >= 0 && j < nx && (i !== sel.i || j !== sel.j)) { sel = { i: i, j: j }; draw(); }
    }
    canvas.addEventListener('pointermove', pick);
    canvas.addEventListener('pointerdown', pick);
    canvas.addEventListener('keydown', function (e) {
      var d = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [1, 0], ArrowDown: [-1, 0] }[e.key];
      if (!d) return;
      e.preventDefault();
      sel = { i: Math.max(0, Math.min(ny - 1, sel.i + d[0])), j: Math.max(0, Math.min(nx - 1, sel.j + d[1])) };
      draw();
    });
    if (window.ResizeObserver) new ResizeObserver(draw).observe(el);
    new MutationObserver(draw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
    draw();
    return { redraw: draw };
  }

  function mountAll(root) {
    (root || document).querySelectorAll('[data-jf-figure]').forEach(function (el) {
      var opts = { compact: el.getAttribute('data-jf-figure') === 'compact' };
      fetch(el.getAttribute('data-src'))
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (grid) { mountIndifference(el, grid, opts); })
        .catch(function () {
          el.innerHTML = '<p class="jf-fig__fallback">The interactive figure could not load.</p>';
        });
    });
  }

  window.JoshFosterSite = { mountIndifference: mountIndifference, mountAll: mountAll };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { mountAll(); });
  else mountAll();
})();
