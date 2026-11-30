/* trig-labs.js · shared labs for 1.5 Trigonometry (Think In Bits, 9709)
   Unit Circle Lab:  <div class="lab unit" data-deg="150"></div>
   Drag θ (degrees, −360 to 720) or tap a preset; shows P(cos θ, sin θ), the x leg (cos, gold),
   the y leg (sin, cyan), the reference angle (green), the quadrant and its CAST letter,
   and sin, cos, tan with exact values whenever the reference angle is 0°, 30°, 45°, 60° or 90°.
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
  function init() { [].slice.call(document.querySelectorAll('.lab.unit')).forEach(unitLab); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  return { piStr: piStr, EX: EX, at: at, txt: txt, line: line, f: f, CY: CY, W: W, GR: GR, GO: GO, GN: GN };
})();
