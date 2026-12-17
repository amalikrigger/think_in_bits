/* trig-labs.js · shared labs for 1.5 Trigonometry (Think In Bits, 9709)
   Unit Circle Lab:  <div class="lab unit" data-deg="150"></div>
   Drag θ (degrees, −360 to 720) or tap a preset; shows P(cos θ, sin θ), the x leg (cos, gold),
   the y leg (sin, cyan), the reference angle (green), the quadrant and its CAST letter,
   and sin, cos, tan with exact values whenever the reference angle is 0°, 30°, 45°, 60° or 90°.
   Also: Ferris Wheel Lab (.lab.wheel), Stick Lab (.lab.stick) and Trig Graph Lab (.lab.graph), below.
   Toggle "radians" to label θ as a multiple of π. Every displayed minus sign is U+2212. */
window.TrigKit = (function () {
  'use strict';
  var CY = '#00e5ff', W = '#ffffff', GR = '#b0b0b0', GO = '#ffc46b', GN = '#4fe08a', M = '−';
  function f(x, d) { var s = (Math.abs(x) < 5e-10 ? 0 : x).toFixed(d == null ? 3 : d); return s.replace('-', M); }
  function txt(x, y, s, col, size, anchor) {
    return '<text x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" fill="' + col + '" font-size="' + (size || 13) + '" font-family="JetBrains Mono, monospace" text-anchor="' + (anchor || 'middle') + '">' + s + '</text>';
  }
  function line(p, q, col, w, dash) {
    return '<line x1="' + p[0].toFixed(1) + '" y1="' + p[1].toFixed(1) + '" x2="' + q[0].toFixed(1) + '" y2="' + q[1].toFixed(1) + '" stroke="' + col + '" stroke-width="' + (w || 2) + '"' + (dash ? ' stroke-dasharray="' + dash + '"' : '') + ' stroke-linecap="round"/>';
  }
  /* screen point for math angle a (radians), y up */
  function at(cx, cy, R, a) { return [cx + R * Math.cos(a), cy - R * Math.sin(a)]; }
  function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { var t = b; b = a % b; a = t; } return a; }
  /* θ in degrees (integer) as a multiple of π */
  function piStr(deg) {
    if (deg === 0) return '0';
    var g = gcd(deg, 180), n = deg / g, d = 180 / g, sgn = n < 0 ? M : '', an = Math.abs(n);
    return sgn + (an === 1 ? '' : an) + 'π' + (d === 1 ? '' : '/' + d);
  }
  var EX = {
    sin: { 0: '0', 30: '1/2', 45: '1/√2', 60: '√3/2', 90: '1' },
    cos: { 0: '1', 30: '√3/2', 45: '1/√2', 60: '1/2', 90: '0' },
    tan: { 0: '0', 30: '1/√3', 45: '1', 60: '√3', 90: null }
  };
  function signed(s, neg) { return s === '0' ? '0' : (neg ? M + s : s); }

  function unitLab(box) {
    var start = +box.getAttribute('data-deg') || 150;
    box.innerHTML = '<svg class="fig" viewBox="0 0 320 320" role="img" aria-label="The unit circle with a point P at angle theta, its x and y legs and the reference angle"></svg>' +
      '<div class="panel"><div class="picks" role="group" aria-label="Preset angles">' +
      [30, 150, 225, 300, -45].map(function (d) { return '<button type="button" data-d="' + d + '" aria-pressed="false">' + String(d).replace('-', M) + '°</button>'; }).join('') +
      '</div><label for="ucTh">θ = <span class="cval" data-v></span></label>' +
      '<input type="range" min="-360" max="720" step="1" value="' + start + '" aria-label="Angle theta in degrees">' +
      '<button type="button" class="toggle" aria-pressed="false">show θ in radians</button>' +
      '<div class="read" data-r></div><div class="verdict ok" data-q></div></div>';
    var svg = box.querySelector('svg'), rng = box.querySelector('input'), tv = box.querySelector('[data-v]'),
        rd = box.querySelector('[data-r]'), ver = box.querySelector('[data-q]'), tog = box.querySelector('.toggle'),
        btns = [].slice.call(box.querySelectorAll('.picks button')), rad = false;
    function draw() {
      var deg = Math.round(+rng.value), a = deg * Math.PI / 180, c = [160, 160], R = 118,
          m = ((deg % 360) + 360) % 360, P = at(160, 160, R, a), x = Math.cos(a), y = Math.sin(a), s = '';
      var q = m === 0 || m === 90 || m === 180 || m === 270 ? 0 : m < 90 ? 1 : m < 180 ? 2 : m < 270 ? 3 : 4;
      var ref = q === 1 ? m : q === 2 ? 180 - m : q === 3 ? m - 180 : q === 4 ? 360 - m : (m === 0 || m === 180 ? 0 : 90);
      /* quadrant shading + CAST letters */
      var quads = [[1, 'A', 230, 92], [2, 'S', 90, 92], [3, 'T', 90, 236], [4, 'C', 230, 236]];
      if (q) { var qx = q === 1 || q === 4 ? 160 : 20, qy = q === 1 || q === 2 ? 20 : 160; s += '<rect x="' + qx + '" y="' + qy + '" width="140" height="140" fill="rgba(0,229,255,0.07)"/>'; }
      quads.forEach(function (Q) { s += txt(Q[2], Q[3], Q[1], Q[0] === q ? CY : '#4a4a4a', 26); });
      s += line([16, 160], [304, 160], GR, 1.2) + line([160, 304], [160, 16], GR, 1.2);
      s += '<circle cx="160" cy="160" r="' + R + '" fill="none" stroke="' + GR + '" stroke-width="1.4" stroke-dasharray="4 4"/>';
      s += txt(300, 152, 'x', GR, 12) + txt(170, 22, 'y', GR, 12) + txt(160 + R + 10, 176, '1', GR, 11) + txt(150, 160 - R - 6, '1', GR, 11, 'end');
      /* rotation arc from 0 to θ (spirals outward for each extra turn) */
      var turns = Math.floor(Math.abs(deg) / 360), sg = deg < 0 ? -1 : 1, pts = [], N = Math.max(8, Math.ceil(Math.abs(deg) / 4));
      for (var i = 0; i <= N; i++) { var t = a * i / N, rr = 26 + 9 * Math.abs(t) / (2 * Math.PI); pts.push(at(160, 160, rr, t)); }
      if (deg !== 0) {
        s += '<polyline points="' + pts.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '" fill="none" stroke="' + W + '" stroke-width="1.6"/>';
        var e = pts[pts.length - 1], e2 = pts[pts.length - 2], ang = Math.atan2(e[1] - e2[1], e[0] - e2[0]);
        s += '<path d="M' + e[0].toFixed(1) + ',' + e[1].toFixed(1) + ' l' + (-8 * Math.cos(ang - 0.45)).toFixed(1) + ',' + (-8 * Math.sin(ang - 0.45)).toFixed(1) + ' M' + e[0].toFixed(1) + ',' + e[1].toFixed(1) + ' l' + (-8 * Math.cos(ang + 0.45)).toFixed(1) + ',' + (-8 * Math.sin(ang + 0.45)).toFixed(1) + '" stroke="' + W + '" stroke-width="1.6" fill="none"/>';
      }
      /* legs and radius */
      var F = [P[0], 160];
      s += line(c, F, GO, 4) + line(F, P, CY, 4) + line(c, P, W, 2.4);
      /* reference angle, measured from the nearer side of the x-axis */
      if (q) {
        var base = q === 1 || q === 4 ? 0 : Math.PI, refR = ref * Math.PI / 180, a0 = base, a1 = q === 1 ? refR : q === 2 ? Math.PI - refR : q === 3 ? Math.PI + refR : 2 * Math.PI - refR;
        var lo = Math.min(a0, a1), hi = Math.max(a0, a1); if (q === 4) { lo = a1; hi = 2 * Math.PI; }
        var rp = [], K = 16; for (var j = 0; j <= K; j++) rp.push(at(160, 160, 52, lo + (hi - lo) * j / K));
        s += '<polyline points="' + rp.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '" fill="none" stroke="' + GN + '" stroke-width="2.4"/>';
        var lp = at(160, 160, 68, (lo + hi) / 2); s += txt(lp[0], lp[1] + 4, 'α', GN, 14);
      }
      s += '<circle cx="' + P[0].toFixed(1) + '" cy="' + P[1].toFixed(1) + '" r="5" fill="' + W + '"/>' + txt(P[0] + (x >= 0 ? 12 : -12), P[1] + (y >= 0 ? -10 : 18), 'P', W, 14, x >= 0 ? 'start' : 'end');
      svg.innerHTML = s;
      tv.textContent = rad ? piStr(deg) + ' rad' : String(deg).replace('-', M) + '°';
      var exact = EX.sin[ref] != null && deg === Math.round(deg);
      var sn = y < -1e-9, cn = x < -1e-9, tnUndef = Math.abs(x) < 1e-9, tn = !tnUndef && (y / x) < -1e-9;
      var row = function (fn, val, neg, exStr) {
        return '<span class="lw">' + fn + ' θ =</span> ' + (exStr != null ? '<b>' + signed(exStr, neg) + '</b> <span class="lw">(' + f(val) + ')</span>' : '<b>' + f(val) + '</b>');
      };
      var lines = [];
      lines.push('<span class="lw">P = (cos θ, sin θ) = (</span>' + f(x) + ', ' + f(y) + '<span class="lw">)</span>');
      lines.push(row('sin', y, sn, exact ? EX.sin[ref] : null));
      lines.push(row('cos', x, cn, exact ? EX.cos[ref] : null));
      lines.push(tnUndef ? '<span class="lw">tan θ =</span> <b>undefined</b> <span class="lw">(x = 0)</span>' : row('tan', y / x, tn, exact ? EX.tan[ref] : null));
      rd.innerHTML = lines.join('<br>');
      ver.textContent = q === 0 ? 'P is on an axis, so there is no quadrant: read sin and cos straight off the coordinates.'
        : 'Quadrant ' + q + ' (' + ['', 'All positive', 'Sin positive', 'Tan positive', 'Cos positive'][q] + '). Reference angle α = ' + ref + '°' + (rad ? ' = ' + piStr(ref) : '') + ', so each value is ± the value at ' + ref + '°.';
    }
    btns.forEach(function (b) { b.addEventListener('click', function () { btns.forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); rng.value = b.getAttribute('data-d'); draw(); }); });
    rng.addEventListener('input', function () { btns.forEach(function (x) { x.setAttribute('aria-pressed', 'false'); }); draw(); });
    tog.addEventListener('click', function () { rad = !rad; tog.setAttribute('aria-pressed', rad ? 'true' : 'false'); draw(); });
    draw();
  }

  /* Ferris Wheel Lab: <div class="lab wheel"></div>
     A seat on a wheel of radius 1 turns through θ (0° to 360°). Its height above the center (cyan) is sin θ;
     the right-hand graph traces height against θ, building one wave of the sine graph. */
  function wheelLab(box) {
    box.innerHTML = '<svg class="fig" viewBox="0 0 440 210" role="img" aria-label="A Ferris wheel seat turning through theta, with its height above the center traced as a sine wave"></svg>' +
      '<div class="panel"><label>turn the wheel: θ = <span class="cval" data-v></span></label>' +
      '<input type="range" min="0" max="360" step="1" value="0" aria-label="Angle turned in degrees">' +
      '<div class="read" data-r></div></div>';
    var svg = box.querySelector('svg'), rng = box.querySelector('input'), tv = box.querySelector('[data-v]'), rd = box.querySelector('[data-r]');
    function draw() {
      var deg = Math.round(+rng.value), a = deg * Math.PI / 180, R = 80, cx = 95, cy = 105, P = at(cx, cy, R, a), s = '';
      s += line([8, cy], [182, cy], '#4a4a4a', 1, '4 4');
      s += '<circle cx="' + cx + '" cy="' + cy + '" r="' + R + '" fill="none" stroke="' + GR + '" stroke-width="1.4"/>';
      for (var k = 0; k < 8; k++) s += line([cx, cy], at(cx, cy, R, k * Math.PI / 4), '#333', 1);
      s += line([cx, cy], P, W, 2) + line([P[0], cy], P, CY, 4);
      s += '<circle cx="' + P[0].toFixed(1) + '" cy="' + P[1].toFixed(1) + '" r="8" fill="' + GO + '"/>';
      /* graph: x 210..420 for 0..360°, y = cy - R sin */
      var gx = function (d) { return 210 + d * 210 / 360; };
      s += line([205, cy], [428, cy], GR, 1) + line([210, 18], [210, 192], GR, 1);
      s += txt(214, 16, 'height', GR, 11, 'start');
      [90, 180, 270, 360].forEach(function (d) { s += line([gx(d), cy - 3], [gx(d), cy + 3], GR, 1) + txt(gx(d), cy + 16, d + '°', GR, 10); });
      s += txt(204, cy - R + 4, '1', GR, 10, 'end') + txt(204, cy + R + 4, M + '1', GR, 10, 'end');
      var pts = [];
      for (var d = 0; d <= deg; d += 2) pts.push(gx(d).toFixed(1) + ',' + (cy - R * Math.sin(d * Math.PI / 180)).toFixed(1));
      pts.push(gx(deg).toFixed(1) + ',' + P[1].toFixed(1));
      s += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + CY + '" stroke-width="2.4"/>';
      s += line([P[0], P[1]], [gx(deg), P[1]], '#4a4a4a', 1, '3 3');
      s += '<circle cx="' + gx(deg).toFixed(1) + '" cy="' + P[1].toFixed(1) + '" r="4" fill="' + CY + '"/>';
      svg.innerHTML = s;
      tv.textContent = deg + '°';
      var y = Math.sin(a), ex = { 0: '0', 90: '1', 180: '0', 270: M + '1', 360: '0' }[deg];
      rd.innerHTML = '<span class="lw">height of seat = sin θ =</span> <b>' + (ex != null ? ex : f(y, 2)) + '</b><br><span class="lw">' +
        (y > 1e-9 ? 'above the center' : y < -1e-9 ? 'below the center: sin is negative' : 'level with the center') + '</span>';
    }
    rng.addEventListener('input', draw); draw();
  }

  /* Stick Lab: <div class="lab stick" data-deg="45"></div>
     A stick of length 1 (the hypotenuse) leans at θ from 0° to 90°. Height (cyan) = sin θ, width (gold) = cos θ,
     tan θ = height ÷ width. Presets 0°, 30°, 45°, 60°, 90° show exact values. */
  function stickLab(box) {
    var start = +box.getAttribute('data-deg'); if (isNaN(start)) start = 45;
    box.innerHTML = '<svg class="fig" viewBox="0 0 240 150" role="img" aria-label="A stick of length 1 leaning at angle theta; its height is sin theta and its width is cos theta"></svg>' +
      '<div class="panel"><div class="picks" role="group" aria-label="Preset angles">' +
      [0, 30, 45, 60, 90].map(function (d) { return '<button type="button" data-d="' + d + '" aria-pressed="false">' + d + '°</button>'; }).join('') +
      '</div><input type="range" min="0" max="90" step="1" value="' + start + '" aria-label="Angle of the stick in degrees">' +
      '<div class="read" data-r></div></div>';
    var svg = box.querySelector('svg'), rng = box.querySelector('input'), rd = box.querySelector('[data-r]'),
        btns = [].slice.call(box.querySelectorAll('.picks button'));
    function draw() {
      var deg = Math.round(+rng.value), a = deg * Math.PI / 180, R = 120, O = [30, 128], P = at(O[0], O[1], R, a), F = [P[0], O[1]], s = '';
      s += line([14, O[1]], [226, O[1]], GR, 1);
      if (deg > 0 && deg < 90) s += '<polygon points="' + O.join(',') + ' ' + F.join(',') + ' ' + P.join(',') + '" fill="rgba(255,196,107,0.10)"/>';
      s += line(O, F, GO, 5) + line(F, P, CY, 5) + line(O, P, W, 2.4);
      s += '<circle cx="' + O[0] + '" cy="' + O[1] + '" r="3.5" fill="' + W + '"/>';
      var mid = at(O[0], O[1], R / 2, a);
      s += txt(mid[0] - 8 * Math.sin(a), mid[1] - 8 * Math.cos(a) - 2, '1', W, 13);
      if (deg > 0) {
        var rp = []; for (var j = 0; j <= 12; j++) rp.push(at(O[0], O[1], 24, a * j / 12));
        s += '<polyline points="' + rp.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '" fill="none" stroke="' + GR + '" stroke-width="1.4"/>';
      }
      s += txt(O[0] + 30, O[1] - 6, deg + '°', GR, 11, 'start');
      svg.innerHTML = s;
      var e = EX.sin[deg] != null, sn = Math.sin(a), cs = Math.cos(a);
      rd.innerHTML = '<span class="lw">height = sin ' + deg + '° =</span> <b>' + (e ? EX.sin[deg] : f(sn, 2)) + '</b><br>' +
        '<span class="lw">width&nbsp; = cos ' + deg + '° =</span> <b style="color:' + GO + '">' + (e ? EX.cos[deg] : f(cs, 2)) + '</b><br>' +
        '<span class="lw">tan ' + deg + '° = height ÷ width =</span> <b>' + (deg === 90 ? 'undefined' : e ? EX.tan[deg] : f(sn / cs, 2)) + '</b>';
    }
    btns.forEach(function (b) { b.addEventListener('click', function () { btns.forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); rng.value = b.getAttribute('data-d'); draw(); }); });
    rng.addEventListener('input', function () { btns.forEach(function (x) { x.setAttribute('aria-pressed', 'false'); }); draw(); });
    draw();
  }

  /* Trig Graph Lab: <div class="lab graph" data-fn="sin"></div>
     y = a·f(bx + c) + d for f = sin, cos or tan, with x in degrees (c in degrees). The original y = f(x) is dashed gray,
     the new curve solid cyan. Readouts: amplitude, period, greatest and least values (sin and cos), midline, and each
     transformation in words. Presets cover the Session 2 examples. Toggle "radians" relabels the x-axis in π. */
  function fmtNum(v) { var r = Math.round(v * 100) / 100; return (r < 0 ? M : '') + String(Math.abs(r)); }
  function graphLab(box) {
    var fn = box.getAttribute('data-fn') || 'sin';
    var presets = [['3 sin x', 'sin', 3, 1, 0, 0], ['cos 2x', 'cos', 1, 2, 0, 0], ['1 ' + M + ' cos 2x', 'cos', -1, 2, 0, 1],
      ['2 + 3 sin ½x', 'sin', 3, 0.5, 0, 2], ['tan 2x', 'tan', 1, 2, 0, 0], ['tan(x + 45°)', 'tan', 1, 1, 45, 0], ['reset', fn, 1, 1, 0, 0]];
    box.innerHTML = '<svg class="fig" viewBox="0 0 480 270" role="img" aria-label="Graph of the original trig function dashed and the transformed function solid"></svg>' +
      '<div class="panel"><div class="picks" role="group" aria-label="Function">' +
      ['sin', 'cos', 'tan'].map(function (k) { return '<button type="button" data-f="' + k + '" aria-pressed="false">' + k + '</button>'; }).join('') + '</div>' +
      '<div class="eq" data-e></div>' +
      '<label>a (stretch up and down) = <span class="cval" data-va></span></label><input type="range" data-p="a" min="-4" max="4" step="0.5" value="1" aria-label="a">' +
      '<label>b (squash or stretch sideways) = <span class="cval" data-vb></span></label><input type="range" data-p="b" min="0.5" max="4" step="0.5" value="1" aria-label="b">' +
      '<label>c (slide sideways, degrees) = <span class="cval" data-vc></span></label><input type="range" data-p="c" min="-180" max="180" step="15" value="0" aria-label="c">' +
      '<label>d (slide up and down) = <span class="cval" data-vd></span></label><input type="range" data-p="d" min="-3" max="3" step="0.5" value="0" aria-label="d">' +
      '<div class="picks pre" role="group" aria-label="Examples">' + presets.map(function (p, i) { return '<button type="button" data-i="' + i + '">' + p[0] + '</button>'; }).join('') + '</div>' +
      '<button type="button" class="toggle" aria-pressed="false">x-axis in radians</button>' +
      '<div class="read" data-r></div></div>';
    var svg = box.querySelector('svg'), rd = box.querySelector('[data-r]'), eq = box.querySelector('[data-e]'), tog = box.querySelector('.toggle'), rad = false;
    var R = {}; [].slice.call(box.querySelectorAll('input[data-p]')).forEach(function (r) { R[r.getAttribute('data-p')] = r; });
    var fb = [].slice.call(box.querySelectorAll('.picks button[data-f]'));
    function F(k, xd) { var t = xd * Math.PI / 180; return k === 'sin' ? Math.sin(t) : k === 'cos' ? Math.cos(t) : Math.tan(t); }
    function draw() {
      var a = +R.a.value, b = +R.b.value, c = +R.c.value, d = +R.d.value, s = '';
      fb.forEach(function (x) { x.setAttribute('aria-pressed', x.getAttribute('data-f') === fn ? 'true' : 'false'); });
      var X1 = b < 1 ? 720 : 360, L = 42, Rr = 466, Y0 = 135, S = 22, YM = 5;
      var px = function (x) { return L + (x / X1) * (Rr - L); }, py = function (y) { return Y0 - y * S; };
      /* grid and axes */
      for (var g = -YM; g <= YM; g++) if (g) s += line([L, py(g)], [Rr, py(g)], '#1f1f1f', 1);
      var stepX = X1 === 720 ? 180 : 90;
      for (var xg = stepX; xg <= X1; xg += stepX) { s += line([px(xg), py(YM)], [px(xg), py(-YM)], '#1f1f1f', 1); s += txt(px(xg), Y0 + 15, rad ? piStr(xg) : xg + '°', GR, 10.5); }
      s += line([L, Y0], [Rr, Y0], GR, 1.2) + line([L, py(YM)], [L, py(-YM)], GR, 1.2);
      [-4, -2, 2, 4].forEach(function (g) { s += txt(L - 6, py(g) + 4, String(g).replace('-', M), GR, 10.5, 'end'); });
      s += txt(L - 6, Y0 + 4, '0', GR, 10.5, 'end') + txt(Rr - 2, Y0 - 6, 'x', GR, 11, 'end') + txt(L + 6, py(YM) + 4, 'y', GR, 11, 'start');
      /* curves: split where tan jumps or leaves the window */
      function curve(fx, col, w, dash) {
        var out = '', seg = [], N = 720, prev = null;
        function flush() { if (seg.length > 1) out += '<polyline points="' + seg.join(' ') + '" fill="none" stroke="' + col + '" stroke-width="' + w + '"' + (dash ? ' stroke-dasharray="' + dash + '"' : '') + '/>'; seg = []; }
        for (var i = 0; i <= N; i++) {
          var x = X1 * i / N, y = fx(x);
          if (!isFinite(y) || Math.abs(y) > YM + 0.4) { flush(); prev = null; continue; }
          if (prev !== null && Math.abs(y - prev) > 3) flush();
          seg.push(px(x).toFixed(1) + ',' + py(y).toFixed(1)); prev = y;
        }
        flush();
        return out;
      }
      /* one period shaded: from where the inside bx + c is 0 (moved into the window), for 360/b or 180/b degrees */
      var per0 = (fn === 'tan' ? 180 : 360) / b, xs = ((-c / b) % per0 + per0) % per0, xe = Math.min(xs + per0, X1);
      if (xe - xs > 1) { s += '<rect x="' + px(xs).toFixed(1) + '" y="' + py(YM) + '" width="' + (px(xe) - px(xs)).toFixed(1) + '" height="' + (py(-YM) - py(YM)) + '" fill="' + CY + '" opacity="0.09"/>';
        s += txt((px(xs) + px(xe)) / 2, py(YM) + 12, 'one period = ' + fmtNum(per0) + '°', CY, 10.5); }
      /* tan: asymptotes where the inside bx + c = 90° + 180°k */
      var asy = [];
      if (fn === 'tan') { for (var k = -8; k <= 16; k++) { var xa = (90 + 180 * k - c) / b; if (xa > 0.01 && xa < X1 - 0.01) asy.push(xa); } }
      asy.forEach(function (xa) { s += line([px(xa), py(YM)], [px(xa), py(-YM)], GO, 1.4, '5 4'); });
      s += curve(function (x) { return F(fn, x); }, '#7a7a7a', 1.6, '5 4');
      if (fn !== 'tan') { s += line([L, py(d)], [Rr, py(d)], GO, 1.2, '3 4'); }
      s += curve(function (x) { return a * F(fn, b * x + c) + d; }, CY, 2.6);
      svg.innerHTML = s;
      /* equation */
      var sa = a === 1 ? '' : a === -1 ? M : fmtNum(a) + ' ';
      var sb = b === 1 ? 'x' : b === 0.5 ? '½x' : fmtNum(b) + 'x';
      var arg = c === 0 ? sb : (b === 1 ? '(x ' : '(' + sb + ' ') + (c > 0 ? '+ ' : M + ' ') + Math.abs(c) + '°)';
      var body = fn + (c === 0 ? ' ' + arg : arg);
      eq.innerHTML = 'y = ' + sa + body + (d === 0 ? '' : (d > 0 ? ' + ' : ' ' + M + ' ') + fmtNum(Math.abs(d)));
      R.a.parentNode.querySelector('[data-va]').textContent = fmtNum(a); R.b.parentNode.querySelector('[data-vb]').textContent = fmtNum(b);
      R.c.parentNode.querySelector('[data-vc]').textContent = fmtNum(c) + '°'; R.d.parentNode.querySelector('[data-vd]').textContent = fmtNum(d);
      var per = (fn === 'tan' ? 180 : 360) / b, words = [];
      if (a < 0) words.push('flipped upside down (reflected in the x-axis)');
      if (Math.abs(a) !== 1) words.push('stretched up and down by ' + fmtNum(Math.abs(a)));
      if (b !== 1) words.push((b > 1 ? 'squashed' : 'stretched') + ' sideways: period ' + (fn === 'tan' ? 180 : 360) + '° ÷ ' + (b === 0.5 ? '½' : fmtNum(b)) + ' = ' + fmtNum(per) + '°');
      if (c !== 0) words.push('slid ' + fmtNum(Math.abs(c / b)) + '° to the ' + (c > 0 ? 'left' : 'right'));
      if (d !== 0) words.push('slid ' + (d > 0 ? 'up ' : 'down ') + fmtNum(Math.abs(d)));
      var lines = [];
      if (fn !== 'tan') {
        lines.push('<span class="lw">amplitude</span> <b>' + fmtNum(Math.abs(a)) + '</b>  <span class="lw">period</span> <b>' + fmtNum(per) + '°' + (rad ? ' = ' + piStr(per) : '') + '</b>');
        lines.push('<span class="lw">greatest</span> <b>' + fmtNum(d + Math.abs(a)) + '</b>  <span class="lw">least</span> <b>' + fmtNum(d - Math.abs(a)) + '</b>  <span class="lw">midline</span> <b>y = ' + fmtNum(d) + '</b>');
      } else {
        lines.push('<span class="lw">period</span> <b>' + fmtNum(per) + '°' + (rad ? ' = ' + piStr(per) : '') + '</b>  <span class="lw">no greatest or least value</span>');
        var inside = (b === 1 ? 'x' : b === 0.5 ? '½x' : fmtNum(b) + 'x') + (c === 0 ? '' : (c > 0 ? ' + ' : ' ' + M + ' ') + Math.abs(c) + '°');
        lines.push('<span class="lw">asymptotes (dashed) where</span> <b>' + inside + ' = 90°, 270°, …</b> <span class="lw">→</span> <b>x = ' + (asy.length ? asy.slice(0, 4).map(function (v) { return fmtNum(v) + '°'; }).join(', ') : 'none here') + '</b>');
      }
      lines.push('<span class="lw">' + (words.length ? 'Compared with y = ' + fn + ' x: ' + words.join('; ') + '.' : 'This is y = ' + fn + ' x itself.') + '</span>');
      rd.innerHTML = lines.join('<br>');
    }
    [].slice.call(box.querySelectorAll('input[data-p]')).forEach(function (r) { r.addEventListener('input', draw); });
    fb.forEach(function (x) { x.addEventListener('click', function () { fn = x.getAttribute('data-f'); draw(); }); });
    [].slice.call(box.querySelectorAll('.pre button')).forEach(function (x) {
      x.addEventListener('click', function () { var p = presets[+x.getAttribute('data-i')]; fn = p[1]; R.a.value = p[2]; R.b.value = p[3]; R.c.value = p[4]; R.d.value = p[5]; draw(); });
    });
    tog.addEventListener('click', function () { rad = !rad; tog.setAttribute('aria-pressed', rad ? 'true' : 'false'); draw(); });
    draw();
  }
  /* Sketch Steps Lab: <div class="lab sketch" data-kind="sc"></div> (sin and cos) or data-kind="tan".
     Shows a random y = a·f(bx + c) + d and builds the sketch one step at a time, with the working for each step,
     so students can do each step on paper first and then check it. "New equation" deals another one. */
  function sketchLab(box) {
    var kind = box.getAttribute('data-kind') === 'tan' ? 'tan' : 'sc', rad = false, step = 0, Q = null;
    var STEPS = kind === 'sc' ?
      ['Midline: draw y = d', 'Greatest and least: d + |a| and d − |a|', 'Period: 360° ÷ b (2π ÷ b)', 'Start: set the inside bx + c = 0', 'Quarter: period ÷ 4, then mark 5 x-values', 'Plot the 5 key points in the shape\'s order', 'Join them with a smooth wave'] :
      ['Period: 180° ÷ b (π ÷ b)', 'Asymptotes: set the inside = 90°, then add the period', 'Centers: set the inside = 0°, halfway between asymptotes', 'Quarter: period ÷ 4; mark a + d to the right, −a + d to the left', 'Draw each branch up between the dashed lines'];
    box.innerHTML = '<svg class="fig" viewBox="0 0 480 290" role="img" aria-label="Sketch built one step at a time"></svg>' +
      '<div class="panel"><div class="eq" data-e style="font-family:var(--mono);font-size:clamp(16px,1.9vw,24px);color:var(--accent);font-weight:700"></div>' +
      '<ol class="sk-steps" style="margin:0;padding-left:1.4em"></ol>' +
      '<div class="read" data-r style="min-height:3.2em;font-size:clamp(12px,1.25vw,16px);line-height:1.5"></div>' +
      '<div class="picks"><button type="button" data-a="back">← back</button><button type="button" data-a="next">next step →</button><button type="button" data-a="all">show all</button><button type="button" data-a="new">new equation</button><button type="button" class="toggle" aria-pressed="false">x in radians</button></div></div>';
    var svg = box.querySelector('svg'), eq = box.querySelector('[data-e]'), ol = box.querySelector('.sk-steps'), rd = box.querySelector('[data-r]'), tog = box.querySelector('.toggle');
    ol.innerHTML = STEPS.map(function (s) { return '<li style="font-size:clamp(12px,1.12vw,15px);line-height:1.35;margin:0">' + s.replace(/−/g, M) + '</li>'; }).join('');
    var lis = [].slice.call(ol.children);
    function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
    function U(deg) {
      if (!rad) return fmtNum(deg) + '°';
      if (Math.abs(deg) < 1e-9) return '0';
      var t = Math.round(deg * 2); var g = gcd(t, 360), n = t / g, dd = 360 / g, sg = n < 0 ? M : '', an = Math.abs(n);
      return sg + (an === 1 ? '' : an) + 'π' + (dd === 1 ? '' : '/' + dd);
    }
    function deal() {
      var fn = kind === 'tan' ? 'tan' : pick(['sin', 'cos']), b = pick([1, 2, 3, 0.5, 2]), x0 = pick([0, 0, -30, 30, -45, 45, 60, -60]);
      if (b === 3) x0 = pick([0, -30, 30, 10, -10]);
      if (b === 0.5) x0 = pick([0, -60, 60, 90, -90]);
      var a = kind === 'tan' ? pick([1, 1, 2, -1, 3]) : pick([1, 2, 3, 4, -2, -3]), d = pick([0, 0, 1, 2, -1, 3]);
      if (kind === 'tan' && b === 2) x0 = pick([0, -45, 45, 90]);
      Q = { fn: fn, a: a, b: b, c: -b * x0, d: d, x0: x0 };
    }
    function eqStr() {
      var a = Q.a, b = Q.b, c = Q.c, d = Q.d;
      var sa = a === 1 ? '' : a === -1 ? M : fmtNum(a) + ' ';
      var sb = b === 1 ? 'x' : b === 0.5 ? '½x' : fmtNum(b) + 'x';
      var cc = rad ? U(Math.abs(c)) : Math.abs(c) + '°';
      var inner = c === 0 ? sb : '(' + sb + (c > 0 ? ' + ' : ' ' + M + ' ') + cc + ')';
      return 'y = ' + sa + Q.fn + (c === 0 ? ' ' : '') + inner + (d === 0 ? '' : (d > 0 ? ' + ' : ' ' + M + ' ') + Math.abs(d));
    }
    function inside() { var sb = Q.b === 1 ? 'x' : Q.b === 0.5 ? '½x' : fmtNum(Q.b) + 'x'; return Q.c === 0 ? sb : sb + (Q.c > 0 ? ' + ' : ' ' + M + ' ') + (rad ? U(Math.abs(Q.c)) : Math.abs(Q.c) + '°'); }
    function draw() {
      var a = Q.a, b = Q.b, d = Q.d, fn = Q.fn, per = (fn === 'tan' ? 180 : 360) / b, q = per / 4, x0 = Q.x0;
      var xa, xb, ylo, yhi;
      if (kind === 'sc') { xa = x0 - q / 2; xb = x0 + per + q / 2; ylo = Math.min(d - Math.abs(a), 0) - 1; yhi = Math.max(d + Math.abs(a), 0) + 1; }
      else { xa = x0 - per / 2 - q / 3; xb = x0 + 1.5 * per + q / 3; var sp = Math.abs(a) * 2.6; ylo = Math.min(d - sp, -1); yhi = Math.max(d + sp, 1); }
      var L = 40, Rr = 470, T = 14, B = 252;
      var px = function (x) { return L + (x - xa) / (xb - xa) * (Rr - L); }, py = function (y) { return B - (y - ylo) / (yhi - ylo) * (B - T); };
      var s = '', cap = [];
      var ys = yhi - ylo > 12 ? 2 : 1;
      for (var g = Math.ceil(ylo); g <= Math.floor(yhi); g++) if (g && g % ys === 0) { s += line([L, py(g)], [Rr, py(g)], '#1f1f1f', 1) + txt(L - 6, py(g) + 4, String(g).replace('-', M), GR, 10.5, 'end'); }
      s += line([L, py(0)], [Rr, py(0)], GR, 1.2);
      if (xa < 0 && xb > 0) s += line([px(0), T], [px(0), B], GR, 1.2);
      s += txt(Rr - 2, py(0) - 6, 'x', GR, 11, 'end');
      var keyX = [0, 1, 2, 3, 4].map(function (k) { return x0 + k * q; });
      function lab(x, y, t, col) { return txt(px(x), y, t, col || GR, 10.5); }
      if (kind === 'sc') {
        var hi = d + Math.abs(a), lo = d - Math.abs(a);
        var pat = fn === 'sin' ? [0, 1, 0, -1, 0] : [1, 0, -1, 0, 1];
        var yk = pat.map(function (p) { return d + (a < 0 ? -p : p) * Math.abs(a); });
        if (step >= 1) { s += line([L, py(d)], [Rr, py(d)], GO, 1.4, '5 4') + txt(Rr - 2, py(d) - 5, 'y = ' + String(d).replace('-', M), GO, 10.5, 'end'); cap.push('<span class="lw">midline</span> <b>y = ' + fmtNum(d) + '</b>'); }
        if (step >= 2) { s += line([L, py(hi)], [Rr, py(hi)], GN, 1.1, '2 4') + line([L, py(lo)], [Rr, py(lo)], GN, 1.1, '2 4'); cap.push('<span class="lw">greatest</span> <b>' + fmtNum(d) + ' + ' + Math.abs(a) + ' = ' + fmtNum(hi) + '</b>  <span class="lw">least</span> <b>' + fmtNum(d) + ' ' + M + ' ' + Math.abs(a) + ' = ' + fmtNum(lo) + '</b>'); }
        if (step >= 3) cap.push('<span class="lw">period</span> <b>' + (rad ? '2π' : '360°') + ' ÷ ' + (b === 0.5 ? '½' : b) + ' = ' + U(per) + '</b>');
        if (step >= 4) { s += line([px(x0), T], [px(x0), B], CY, 1.2, '3 3'); cap.push('<span class="lw">start</span> <b>' + inside() + ' = 0 → x = ' + U(x0) + '</b>'); }
        if (step >= 5) { keyX.forEach(function (x, k) { if (k) s += line([px(x), T], [px(x), B], '#3a3a3a', 1); s += lab(x, py(0) + 15, U(x)); }); cap.push('<span class="lw">quarter</span> <b>' + U(per) + ' ÷ 4 = ' + U(q) + '</b> <span class="lw">→ x =</span> <b>' + keyX.map(U).join(', ') + '</b>'); }
        if (step >= 6) { keyX.forEach(function (x, k) { s += '<circle cx="' + px(x).toFixed(1) + '" cy="' + py(yk[k]).toFixed(1) + '" r="5" fill="' + CY + '"/>'; }); cap.push('<span class="lw">' + fn + (a < 0 ? ' flipped (a < 0)' : '') + ':</span> <b>' + yk.map(function (y) { return y === hi ? 'top' : y === lo ? 'bottom' : 'mid'; }).join(', ') + '</b>'); }
        if (step >= 7) { var pts = []; for (var i = 0; i <= 200; i++) { var x = x0 + per * i / 200; pts.push(px(x).toFixed(1) + ',' + py(a * F(fn, b * x + Q.c) + d).toFixed(1)); } s += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + CY + '" stroke-width="2.6"/>'; }
      } else {
        var asy = [x0 - per / 2, x0 + per / 2, x0 + 1.5 * per], cen = [x0, x0 + per];
        if (step >= 1) cap.push('<span class="lw">period</span> <b>' + (rad ? 'π' : '180°') + ' ÷ ' + (b === 0.5 ? '½' : b) + ' = ' + U(per) + '</b>');
        if (step >= 2) { asy.forEach(function (x) { s += line([px(x), T], [px(x), B], GO, 1.5, '5 4') + lab(x, B + 14, U(x), GO); }); cap.push('<span class="lw">asymptotes</span> <b>' + inside() + ' = ' + (rad ? 'π/2' : '90°') + ' → x = ' + U(asy[1]) + '</b><span class="lw">, ± period:</span> <b>' + U(asy[0]) + ', ' + U(asy[2]) + '</b>'); }
        if (step >= 3) { cen.forEach(function (x) { s += '<circle cx="' + px(x).toFixed(1) + '" cy="' + py(d).toFixed(1) + '" r="5" fill="' + CY + '"/>' + lab(x, py(0) + 15, U(x)); }); cap.push('<span class="lw">centers</span> <b>' + inside() + ' = 0 → x = ' + U(x0) + '</b><span class="lw">, then</span> <b>' + U(x0 + per) + '</b><span class="lw">; height d =</span> <b>' + fmtNum(d) + '</b>'); }
        if (step >= 4) { cen.forEach(function (x) { s += '<circle cx="' + px(x + q).toFixed(1) + '" cy="' + py(d + a).toFixed(1) + '" r="4.5" fill="' + GN + '"/>' + '<circle cx="' + px(x - q).toFixed(1) + '" cy="' + py(d - a).toFixed(1) + '" r="4.5" fill="' + GN + '"/>'; }); cap.push('<span class="lw">quarter</span> <b>' + U(per) + ' ÷ 4 = ' + U(q) + '</b><span class="lw">: right of center y =</span> <b>' + fmtNum(d + a) + '</b><span class="lw">, left y =</span> <b>' + fmtNum(d - a) + '</b>'); }
        if (step >= 5) { cen.forEach(function (xc) { var pts = []; for (var i = 1; i < 200; i++) { var x = xc - per / 2 + per * i / 200, y = a * F('tan', b * x + Q.c) + d; if (y < ylo - 0.2 || y > yhi + 0.2) continue; pts.push(px(x).toFixed(1) + ',' + py(y).toFixed(1)); } s += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + CY + '" stroke-width="2.6"/>'; }); }
      }
      svg.innerHTML = s;
      eq.textContent = eqStr();
      lis.forEach(function (li, i) { li.style.color = i < step ? 'var(--accent)' : i === step ? 'var(--text)' : 'var(--text-2)'; li.style.fontWeight = i === step ? '700' : '400'; });
      rd.innerHTML = step === 0 ? '<span class="lw">Do step 1 on paper, then press next step to check.</span>' : cap.slice(-2).join('<br>') + (step === STEPS.length ? '<br><span class="lw">Done. Press new equation for another.</span>' : '');
    }
    function F(k, xd) { var t = xd * Math.PI / 180; return k === 'sin' ? Math.sin(t) : k === 'cos' ? Math.cos(t) : Math.tan(t); }
    box.querySelector('.picks').addEventListener('click', function (e) {
      var t = e.target.closest('button'); if (!t || t === tog) return; var act = t.getAttribute('data-a');
      if (act === 'next') step = Math.min(STEPS.length, step + 1); else if (act === 'back') step = Math.max(0, step - 1); else if (act === 'all') step = STEPS.length; else if (act === 'new') { deal(); step = 0; }
      draw();
    });
    tog.addEventListener('click', function () { rad = !rad; tog.setAttribute('aria-pressed', rad ? 'true' : 'false'); draw(); });
    var pre = box.getAttribute('data-q');
    if (pre) { var v = pre.split(',').map(Number); Q = { fn: kind === 'tan' ? 'tan' : (v[4] ? 'cos' : 'sin'), a: v[0], b: v[1], x0: v[2], c: -v[1] * v[2], d: v[3] }; } else deal();
    draw();
  }
  /* Second Solution Lab: <div class="lab second"></div>
     Pick sin, cos or tan and a value k. Left: the graph from -90 to 360 degrees with the line y = k, the calculator
     answer alpha, the mirror (sin: x = 90, cos: x = 180) or the +180 jump (tan), and every solution in 0 to 360.
     Right: the unit circle with both angles, showing the same height (sin), same width (cos) or opposite point (tan). */
  function secondLab(box) {
    var fn = 'sin', k = 0.5, shown = false;
    var presets = [['sin x = 0.5', 'sin', 0.5], ['sin x = ' + M + '0.4', 'sin', -0.4], ['cos x = 0.6', 'cos', 0.6], ['cos x = ' + M + '0.5', 'cos', -0.5], ['tan x = 2', 'tan', 2], ['tan x = ' + M + '0.75', 'tan', -0.75]];
    box.innerHTML = '<svg class="fig" viewBox="0 0 660 300" style="width:min(680px,54vw)" role="img" aria-label="Graph and unit circle showing both solutions"></svg>' +
      '<div class="panel" style="min-width:220px"><div class="picks" role="group" aria-label="Function">' +
      ['sin', 'cos', 'tan'].map(function (f) { return '<button type="button" data-f="' + f + '" aria-pressed="false">' + f + '</button>'; }).join('') + '</div>' +
      '<label><span data-eq></span></label><input type="range" aria-label="k">' +
      '<div class="picks pre" role="group" aria-label="Examples">' + presets.map(function (p, i) { return '<button type="button" data-i="' + i + '">' + p[0] + '</button>'; }).join('') + '<button type="button" class="sl-show" aria-pressed="false" style="border-color:var(--accent);color:var(--accent)">show the second answer</button></div>' +
            '<div class="read" data-r style="font-size:clamp(12px,1.12vw,15px);line-height:1.45"></div></div>';
    var svg = box.querySelector('svg'), rd = box.querySelector('[data-r]'), rg = box.querySelector('input[type=range]'), eqs = box.querySelector('[data-eq]'), shb = box.querySelector('.sl-show');
    var fb = [].slice.call(box.querySelectorAll('button[data-f]'));
    function setRange() { if (fn === 'tan') { rg.min = -3; rg.max = 3; rg.step = 0.05; } else { rg.min = -1; rg.max = 1; rg.step = 0.05; } rg.value = k; }
    function D(v) { return fmtNum(Math.round(v * 10) / 10) + '°'; }
    function draw(anim) {
      fb.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-f') === fn ? 'true' : 'false'); });
      eqs.innerHTML = fn + ' x = <span class="cval">' + fmtNum(k) + '</span>';
      var R = Math.PI / 180, a, sols = [], second, rule;
      if (fn === 'sin') { a = Math.asin(k) / R; second = 180 - a; rule = '180° ' + M + ' α'; }
      else if (fn === 'cos') { a = Math.acos(k) / R; second = 360 - a; rule = '360° ' + M + ' α'; }
      else { a = Math.atan(k) / R; second = a + 180; rule = 'α + 180°'; }
      [a, second, a + 360, second + 360, a - 360, second - 360].forEach(function (v) { v = Math.round(v * 10) / 10; if (v >= -0.01 && v <= 360.01 && sols.indexOf(v) < 0) sols.push(v); });
      sols.sort(function (p, q) { return p - q; });
      /* graph */
      var L = 40, Rr = 430, T = 18, B = 262, x0 = -90, x1 = 360, ym = fn === 'tan' ? 3.4 : 1.3;
      var px = function (x) { return L + (x - x0) / (x1 - x0) * (Rr - L); }, py = function (y) { return (T + B) / 2 - y / ym * (B - T) / 2; };
      var s = '<rect x="' + px(0).toFixed(1) + '" y="' + T + '" width="' + (px(360) - px(0)).toFixed(1) + '" height="' + (B - T) + '" fill="' + CY + '" opacity="0.05"/>';
      [-90, 0, 90, 180, 270, 360].forEach(function (x) { s += line([px(x), T], [px(x), B], '#1f1f1f', 1) + txt(px(x), B + 16, (x < 0 ? M + (-x) : x) + '°', GR, 10.5); });
      (fn === 'tan' ? [-3, -2, -1, 1, 2, 3] : [-1, 1]).forEach(function (y) { s += line([L, py(y)], [Rr, py(y)], '#1f1f1f', 1) + txt(L - 6, py(y) + 4, String(y).replace('-', M), GR, 10.5, 'end'); });
      s += line([L, py(0)], [Rr, py(0)], GR, 1.2) + line([px(0), T], [px(0), B], GR, 1.2);
      if (fn === 'tan') [-90, 90, 270].forEach(function (x) { s += line([px(x), T], [px(x), B], '#555', 1, '3 4'); });
      var seg = [], out = '';
      function flush() { if (seg.length > 1) out += '<polyline points="' + seg.join(' ') + '" fill="none" stroke="#9a9a9a" stroke-width="2"/>'; seg = []; }
      for (var i = 0; i <= 900; i++) { var x = x0 + (x1 - x0) * i / 900, y = fn === 'sin' ? Math.sin(x * R) : fn === 'cos' ? Math.cos(x * R) : Math.tan(x * R); if (!isFinite(y) || Math.abs(y) > ym) { flush(); continue; } seg.push(px(x).toFixed(1) + ',' + py(y).toFixed(1)); }
      flush(); s += out;
      s += line([L, py(k)], [Rr, py(k)], GO, 1.6, '6 4') + txt(Rr - 2, py(k) + (k > 0 ? 16 : -8), 'y = ' + fmtNum(k), GO, 11, 'end');
      if (fn === 'sin') s += line([px(90), T], [px(90), B], GN, 1.6, '4 3') + txt(px(90) + 4, T + 10, 'mirror 90°', GN, 10.5, 'start');
      if (fn === 'cos') s += line([px(180), T], [px(180), B], GN, 1.6, '4 3') + txt(px(180) + 4, T + 10, 'mirror 180°', GN, 10.5, 'start');
      if (fn === 'tan' && shown) { var yy = Math.min(B - 8, py(k) + 22); s += line([px(a), yy], [px(a + 180), yy], GN, 1.6) + '<polygon points="' + px(a + 180).toFixed(1) + ',' + yy + ' ' + (px(a + 180) - 8).toFixed(1) + ',' + (yy - 4) + ' ' + (px(a + 180) - 8).toFixed(1) + ',' + (yy + 4) + '" fill="' + GN + '"/>' + txt((px(a) + px(a + 180)) / 2, yy + 14, '+180°', GN, 11); }
      if (shown && fn !== 'tan') {
        var mm = fn === 'sin' ? 90 : 180, dd = Math.abs(mm - a), yb = Math.min(B - 22, py(k) + 20);
        s += line([px(a), yb], [px(second), yb], GN, 1.6) + line([px(a), yb - 5], [px(a), yb + 5], GN, 1.6) + line([px(second), yb - 5], [px(second), yb + 5], GN, 1.6) + line([px(mm), yb - 5], [px(mm), yb + 5], GN, 1.6);
        s += txt((px(a) + px(mm)) / 2, yb + 14, D(dd), GN, 10.5) + txt((px(mm) + px(second)) / 2, yb + 14, D(dd), GN, 10.5);
      }
      s += '<circle cx="' + px(a).toFixed(1) + '" cy="' + py(k).toFixed(1) + '" r="6.5" fill="none" stroke="' + CY + '" stroke-width="2.4"/>' + txt(px(a), py(k) - 12, 'α', CY, 13);
      if (shown) sols.forEach(function (v) { s += '<circle cx="' + px(v).toFixed(1) + '" cy="' + py(k).toFixed(1) + '" r="4.5" fill="' + W + '"/>' + line([px(v), py(k)], [px(v), py(0)], W, 1, '2 3'); });
      /* unit circle */
      var cx = 560, cy = 140, Rc = 84;
      s += '<circle cx="' + cx + '" cy="' + cy + '" r="' + Rc + '" fill="none" stroke="#3a3a3a" stroke-width="1.4"/>' + line([cx - Rc - 10, cy], [cx + Rc + 10, cy], GR, 1) + line([cx, cy - Rc - 10], [cx, cy + Rc + 10], GR, 1);
      var p1 = at(cx, cy, Rc, a * R), p2 = at(cx, cy, Rc, second * R);
      if (fn === 'sin') s += line([cx - Rc - 6, p1[1]], [cx + Rc + 6, p1[1]], GO, 1.4, '5 4') + txt(cx, 38, 'same height', GO, 11);
      if (fn === 'cos') s += line([p1[0], cy - Rc - 6], [p1[0], cy + Rc + 6], GO, 1.4, '5 4') + txt(cx, 38, 'same width', GO, 11);
      if (fn === 'tan') s += line(p1, p2, GO, 1.4, '5 4') + txt(cx, 38, 'opposite point', GO, 11);
      s += line([cx, cy], p1, CY, 2.2) + (shown ? line([cx, cy], p2, GN, 2.2) : '');
      s += '<circle cx="' + p1[0].toFixed(1) + '" cy="' + p1[1].toFixed(1) + '" r="5.5" fill="' + CY + '"/>' + (shown ? '<circle cx="' + p2[0].toFixed(1) + '" cy="' + p2[1].toFixed(1) + '" r="5.5" fill="' + GN + '"/>' : '');
      s += txt(cx, 20, 'unit circle', GR, 11) + txt(cx - Rc, cy + Rc + 28, 'α = ' + D(a), CY, 11, 'start') + txt(cx + Rc, cy + Rc + 28, D(second), GN, 11, 'end');
      svg.innerHTML = s;
      /* fly a ring from the calculator answer to its partner */
      if (shown && anim && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        var fx1 = px(a), fx2 = px(second), fy = py(k), t0 = null;
        svg.insertAdjacentHTML('beforeend', '<circle class="sl-fly" r="8" cx="' + fx1.toFixed(1) + '" cy="' + fy.toFixed(1) + '" fill="none" stroke="' + GN + '" stroke-width="3"/>');
        var fly = svg.querySelector('.sl-fly');
        requestAnimationFrame(function step(ts) {
          if (!fly || !fly.parentNode) return;
          if (t0 === null) t0 = ts;
          var u = Math.min(1, (ts - t0) / 1000), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
          fly.setAttribute('cx', (fx1 + (fx2 - fx1) * e).toFixed(1)); fly.setAttribute('cy', (fy - 46 * Math.sin(Math.PI * e)).toFixed(1));
          if (u < 1) requestAnimationFrame(step); else fly.parentNode.removeChild(fly);
        });
      }
      var why = fn === 'sin' ? 'sin = <b>height</b>. Two points share it, mirrored at 90°: equal steps each side, so <b>180° ' + M + ' α</b>.'
        : fn === 'cos' ? 'cos = <b>width</b>. Two points share it, mirrored at 180°: equal steps each side, so <b>360° ' + M + ' α</b>.'
        : 'tan = height ÷ width. The <b>opposite point</b> (α + 180°) flips both signs, so the ratio is the same.';
      shb.setAttribute('aria-pressed', shown ? 'true' : 'false'); shb.textContent = shown ? 'hide the second answer' : 'show the second answer';
      if (!shown) { rd.innerHTML = '<span class="lw">calculator</span> <b>α = ' + fn + '⁻¹(' + fmtNum(k) + ') = ' + D(a) + '</b><br><span class="lw">Predict: where else does the line cross the curve between 0° and 360°? Then press “show the second answer”.</span>'; return; }
      rd.innerHTML = '<span class="lw">calculator</span> <b>α = ' + fn + '⁻¹(' + fmtNum(k) + ') = ' + D(a) + '</b><br>' +
        '<span class="lw">second</span> <b>' + rule + ' = ' + D(second) + '</b>' + (a < 0 ? '<br><span class="lw">α is negative, so add 360°:</span> <b>' + D(a) + ' + 360° = ' + D(a + 360) + '</b>' : '') +
        (second > 360 ? '<br><span class="lw">over 360°, so subtract 360°:</span> <b>' + D(second - 360) + '</b>' : '') +
        '<br><span class="lw">in 0° to 360°:</span> <b>x = ' + sols.map(D).join(', ') + '</b><br><span class="lw">' + why + '</span>';
    }
    fb.forEach(function (b) { b.addEventListener('click', function () { fn = b.getAttribute('data-f'); if (fn !== 'tan' && Math.abs(k) > 1) k = 0.5; shown = false; setRange(); draw(); }); });
    rg.addEventListener('input', function () { k = +rg.value; draw(); });
    shb.addEventListener('click', function () { shown = !shown; draw(shown); });
    [].slice.call(box.querySelectorAll('.pre button[data-i]')).forEach(function (b) { b.addEventListener('click', function () { var p = presets[+b.getAttribute('data-i')]; fn = p[1]; k = p[2]; shown = false; setRange(); draw(); }); });
    setRange(); draw();
  }
  /* Multiple Angle Lab: <div class="lab multi"></div>
     Equations like sin 2x = 0.5 or cos(x + 30°) = −0.5 on 0° to 360°. Five stages, one press each:
     0 graph and line (predict the number of crossings) · 1 crossings shown · 2 let u = the angle, widen the interval
     (a u ruler appears under the x axis; "watch u run" animates x and u together) · 3 solve for u (u on each crossing,
     with α, the partner and every +360° written out) · 4 go back to x (x on each crossing). */
  function multiLab(box) {
    var P = [['sin 2x = 0.5', 'sin', 2, 0, 0.5], ['cos 2x = ' + M + '0.5', 'cos', 2, 0, -0.5], ['tan 2x = 1', 'tan', 2, 0, 1], ['sin 3x = 0.5', 'sin', 3, 0, 0.5],
      ['cos(x + 30°) = ' + M + '0.5', 'cos', 1, 30, -0.5], ['sin ½x = 0.5', 'sin', 0.5, 0, 0.5]];
    var cur = P[0], stage = 0, XM = 360, ax = null, raf = 0;
    box.innerHTML = '<svg class="fig" viewBox="0 0 480 312" role="img" aria-label="Graph of the trig curve and the horizontal line, with the solutions marked, and a ruler showing u under the x axis"></svg>' +
      '<div class="panel"><div class="eq" data-e></div>' +
      '<div class="picks pre" role="group" aria-label="Examples">' + P.map(function (p, i) { return '<button type="button" data-i="' + i + '" aria-pressed="false">' + p[0] + '</button>'; }).join('') + '</div>' +
      '<div class="picks"><button type="button" data-a="back">← back</button><button type="button" data-a="next" style="border-color:var(--accent);color:var(--accent)">next step →</button><button type="button" data-a="play" style="border-color:' + GO + ';color:' + GO + '">▶ watch u run</button></div>' +
      '<div class="read" data-r></div></div>';
    var svg = box.querySelector('svg'), rd = box.querySelector('[data-r]'), eq = box.querySelector('[data-e]');
    var pb = [].slice.call(box.querySelectorAll('button[data-i]'));
    function r1(v) { return Math.round(v * 10) / 10; }
    function D(v) { return fmtNum(r1(v)) + '°'; }
    function F(k, d) { var t = d * Math.PI / 180; return k === 'sin' ? Math.sin(t) : k === 'cos' ? Math.cos(t) : Math.tan(t); }
    function draw() {
      var fn = cur[1], b = cur[2], c = cur[3], k = cur[4], R = Math.PI / 180;
      pb.forEach(function (x) { x.setAttribute('aria-pressed', P[+x.getAttribute('data-i')] === cur ? 'true' : 'false'); });
      var a = (fn === 'sin' ? Math.asin(k) : fn === 'cos' ? Math.acos(k) : Math.atan(k)) / R;
      var bases = (fn === 'sin' ? [a, 180 - a] : fn === 'cos' ? [a, 360 - a] : [a]).map(r1), per = fn === 'tan' ? 180 : 360;
      var lo = c, hi = b * XM + c, us = [];
      bases.forEach(function (v) { for (var n = -4; n <= 8; n++) { var u = r1(v + per * n); if (u >= lo - 1e-6 && u <= hi + 1e-6 && us.indexOf(u) < 0) us.push(u); } });
      us.sort(function (p, q) { return p - q; });
      var xs = us.map(function (u) { return (u - c) / b; });
      var inner = (b === 1 ? 'x' : b === 0.5 ? '½x' : b + 'x') + (c === 0 ? '' : (c > 0 ? ' + ' : ' ' + M + ' ') + Math.abs(c) + '°');
      var back = c === 0 ? (b === 0.5 ? 'x = u × 2' : 'x = u ÷ ' + b) : 'x = u ' + (c > 0 ? M : '+') + ' ' + Math.abs(c) + '°' + (b === 1 ? '' : ', then ÷ ' + b);
      var L = 40, Rr = 468, T = 16, B = 244, ym = fn === 'tan' ? 3.4 : 1.35, RY = 284;
      var px = function (x) { return L + x / XM * (Rr - L); }, py = function (y) { return (T + B) / 2 - y / ym * (B - T) / 2; };
      var s = '';
      [90, 180, 270, 360].forEach(function (x) { s += line([px(x), T], [px(x), B], '#1f1f1f', 1) + txt(px(x), B + 16, x + '°', GR, 10.5); });
      (fn === 'tan' ? [-3, -2, -1, 1, 2, 3] : [-1, 1]).forEach(function (y) { s += line([L, py(y)], [Rr, py(y)], '#1f1f1f', 1) + txt(L - 6, py(y) + 4, String(y).replace('-', M), GR, 10.5, 'end'); });
      s += line([L, py(0)], [Rr, py(0)], GR, 1.2) + line([L, T], [L, B], GR, 1.2) + txt(L - 6, B + 16, 'x 0°', GR, 10.5, 'end');
      var seg = [], out = '';
      function flush() { if (seg.length > 1) out += '<polyline points="' + seg.join(' ') + '" fill="none" stroke="' + CY + '" stroke-width="2.4"/>'; seg = []; }
      for (var i = 0; i <= 1080; i++) { var x = XM * i / 1080, y = F(fn, b * x + c); if (!isFinite(y) || Math.abs(y) > ym) { flush(); continue; } seg.push(px(x).toFixed(1) + ',' + py(y).toFixed(1)); }
      flush(); s += out;
      s += line([L, py(k)], [Rr, py(k)], GO, 1.6, '6 4') + txt(Rr - 2, py(k) - 7, 'y = ' + fmtNum(k), GO, 11, 'end');
      if (stage >= 2 || ax !== null) {
        /* the u ruler: same positions as x, labelled with u = bx + c */
        s += line([L, RY], [Rr, RY], GO, 2) + txt(L - 6, RY + 4, 'u', GO, 12, 'end');
        [0, 90, 180, 270, 360].forEach(function (x) { s += line([px(x), RY - 4], [px(x), RY + 4], GO, 1.6) + txt(px(x), RY + 18, D(b * x + c), GO, 10.5); });
      }
      if (stage >= 1) xs.forEach(function (x, i) {
        s += '<circle cx="' + px(x).toFixed(1) + '" cy="' + py(k).toFixed(1) + '" r="5" fill="' + W + '"/>';
        var fs = xs.length > 4 ? 9.5 : 11, ly = py(k) + (k > 0 ? -11 : 19);
        if (stage === 3) s += txt(px(x), ly, D(us[i]), GO, fs);
        if (stage >= 4) s += line([px(x), py(k)], [px(x), py(0)], W, 1, '2 3') + txt(px(x), ly, D(x), GN, fs);
      });
      if (ax !== null) {
        var yv = F(fn, b * ax + c);
        s += line([px(ax), T], [px(ax), RY], W, 1, '3 3');
        if (isFinite(yv) && Math.abs(yv) <= ym) s += '<circle cx="' + px(ax).toFixed(1) + '" cy="' + py(yv).toFixed(1) + '" r="6" fill="' + GO + '"/>';
        s += '<circle cx="' + px(ax).toFixed(1) + '" cy="' + RY + '" r="5" fill="' + GO + '"/>';
      }
      svg.innerHTML = s;
      eq.textContent = 'Solve ' + cur[0] + '   for 0° ≤ x ≤ 360°';
      var lines = [];
      if (ax !== null) lines.push('<b style="color:' + GO + '">x = ' + Math.round(ax) + '°, so u = ' + inner + ' = ' + D(b * Math.round(ax) + c) + '</b>');
      if (stage === 0 && ax === null) lines.push('<span class="lw">Predict: how many times does the line cross the curve between 0° and 360°? Then press next step.</span>');
      if (stage >= 1) lines.push('<b>' + xs.length + ' crossing' + (xs.length === 1 ? '' : 's') + '</b><span class="lw">, so ' + xs.length + ' solution' + (xs.length === 1 ? '' : 's') + '.</span>');
      if (stage >= 2) lines.push('<span class="lw">1. Let</span> <b>u = ' + inner + '</b><span class="lw">. 2. Widen: x from 0° to 360°, so u from</span> <b>' + D(lo) + ' to ' + D(hi) + '</b>');
      if (stage === 2 && ax === null) lines.push('<span class="lw">Read the gold u ruler under the axis: at every point u = ' + inner + '. ' +
        (b > 1 ? 'u runs ' + b + ' times as fast as x, so it goes round ' + b + ' times and there are ' + b + ' times as many answers.' : b < 1 ? 'u runs half as fast as x, so it only goes half way round.' : 'u starts ' + Math.abs(c) + '° ahead of x, so its window slides along.') + ' Press ▶ watch u run.</span>');
      if (stage >= 3) lines.push('<span class="lw">3. Solve ' + fn + ' u = ' + fmtNum(k) + ':</span> <b>u = ' + us.map(D).join(', ') + '</b>');
      if (stage === 3) {
        var extra = us.filter(function (u) { return bases.indexOf(u) < 0; });
        var nxt = Math.min.apply(null, bases.map(function (v) { var u = v; while (u <= hi + 1e-6) u += per; return r1(u); }));
        lines.push('<span class="lw">How: calculator α = ' + D(a) + '. ' + (fn === 'sin' ? 'Partner 180° ' + M + ' α = ' + D(180 - a) + '. ' : fn === 'cos' ? 'Partner 360° ' + M + ' α = ' + D(360 - a) + '. ' : 'tan repeats every 180°. ') +
          (extra.length ? 'u goes up to ' + D(hi) + ', so keep adding ' + per + '°: ' + extra.map(D).join(', ') + '. ' : 'u only goes up to ' + D(hi) + ', so nothing more fits. ') + 'Next would be ' + D(nxt) + ': past ' + D(hi) + ', stop.</span>');
      }
      if (stage >= 4) lines.push('<span class="lw">4. Go back, ' + back + ':</span> <b>x = ' + xs.map(D).join(', ') + '</b>');
      rd.innerHTML = lines.join('<br>');
    }
    function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; ax = null; }
    function play() {
      stop(); if (stage < 2) stage = 2;
      var t0 = null, dur = 6000;
      function step(t) { if (t0 === null) t0 = t; var p = Math.min(1, (t - t0) / dur); ax = 360 * p; draw(); if (p < 1) raf = requestAnimationFrame(step); else raf = 0; }
      raf = requestAnimationFrame(step);
    }
    pb.forEach(function (x) { x.addEventListener('click', function () { stop(); cur = P[+x.getAttribute('data-i')]; stage = 0; draw(); }); });
    box.querySelector('[data-a="next"]').addEventListener('click', function () { stop(); stage = Math.min(4, stage + 1); draw(); });
    box.querySelector('[data-a="back"]').addEventListener('click', function () { stop(); stage = Math.max(0, stage - 1); draw(); });
    box.querySelector('[data-a="play"]').addEventListener('click', play);
    draw();
  }
  function init() {
    [].slice.call(document.querySelectorAll('.lab.unit')).forEach(unitLab);
    [].slice.call(document.querySelectorAll('.lab.wheel')).forEach(wheelLab);
    [].slice.call(document.querySelectorAll('.lab.stick')).forEach(stickLab);
    [].slice.call(document.querySelectorAll('.lab.graph')).forEach(graphLab);
    [].slice.call(document.querySelectorAll('.lab.sketch')).forEach(sketchLab);
    [].slice.call(document.querySelectorAll('.lab.second')).forEach(secondLab);
    [].slice.call(document.querySelectorAll('.lab.multi')).forEach(multiLab);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  return { piStr: piStr, EX: EX, at: at, txt: txt, line: line, f: f, CY: CY, W: W, GR: GR, GO: GO, GN: GN };
})();
