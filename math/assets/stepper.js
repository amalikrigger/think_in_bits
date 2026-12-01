/* stepper.js · full-screen click-through walkthroughs for Think In Bits decks
   On a slide:  <button type="button" class="sx-open" data-sx="ID">step by step</button>
   Anywhere:    <template id="ID" data-title="Title"><svg ...><g data-k="part">…</g>…</svg>
                  <script type="application/json">[[["part", …], "caption html"], …]</script></template>
   Each step shows only the listed parts (every other g[data-k] is hidden) and its caption.
   Keys while open: → or Space next step, ← back, Esc close. Arrow keys do not change slides. */
(function () {
  'use strict';
  var css = '.sx-open{font-family:"JetBrains Mono",monospace;font-size:clamp(11px,1.1vw,13px);letter-spacing:.04em;text-transform:none;margin-left:1vw;padding:.35vh .9vw;border-radius:50px;border:1px solid rgba(0,229,255,.6);background:rgba(0,229,255,.12);color:#00e5ff;cursor:pointer;vertical-align:middle}' +
    '.sx-open:hover{background:rgba(0,229,255,.22)}' +
    '.sx{position:fixed;inset:0;z-index:70;background:rgba(6,8,12,.97);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1.6vh;padding:3vh 4vw;font-family:Poppins,system-ui,sans-serif;color:#fff}' +
    '.sx h3{margin:0;font-size:clamp(18px,2.4vw,32px);color:#00e5ff;text-align:center;max-width:90vw}' +
    '.sx svg{width:min(980px,86vw);max-height:52vh;height:auto;background:#0f0f0f;border-radius:16px}' +
    '.sx svg g[data-k]{transition:opacity .35s}' +
    '.sx .bar{display:flex;gap:1.2vw;align-items:center}' +
    '.sx .bar button{font-family:"JetBrains Mono",monospace;font-size:clamp(13px,1.5vw,18px);padding:.8vh 1.6vw;border-radius:50px;border:1px solid rgba(0,229,255,.5);background:rgba(0,229,255,.1);color:#fff;cursor:pointer}' +
    '.sx .bar button:disabled{opacity:.35;cursor:default}' +
    '.sx .n{font-family:"JetBrains Mono",monospace;color:#b0b0b0;font-size:clamp(12px,1.3vw,16px)}' +
    '.sx .cap{max-width:min(980px,86vw);min-height:11vh;margin:0;font-size:clamp(15px,1.85vw,24px);line-height:1.55}' +
    '.sx .cap b{color:#fff}.sx .cap .m{font-family:"JetBrains Mono",monospace;color:#00e5ff;background:rgba(0,229,255,.1);padding:0 6px;border-radius:4px}' +
    '.sx .cap .c{color:#00e5ff}.sx .cap .g{color:#ffc46b}.sx .cap .gr{color:#4fe08a}.sx .cap .r{color:#ff6b6b}.sx .cap .bl{color:#5aa6ff}' +
    '.sx .x{position:absolute;top:2vh;right:2vw;font-family:"JetBrains Mono",monospace;font-size:clamp(12px,1.3vw,16px);background:none;border:1px solid #555;color:#ddd;border-radius:50px;padding:.5vh 1.2vw;cursor:pointer}' +
    '@media print{.sx-open{display:none}}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  var cur = null;
  function close() { if (cur) { cur.box.remove(); cur = null; } }
  function open(tpl) {
    if (!tpl) return; close();
    var svg = tpl.content.querySelector('svg').cloneNode(true), steps = JSON.parse(tpl.content.querySelector('script').textContent), i = 0;
    var box = document.createElement('div'); box.className = 'sx'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', tpl.getAttribute('data-title') || 'Step by step');
    box.innerHTML = '<button type="button" class="x">Close (Esc)</button><h3></h3><div class="fig"></div><div class="bar"><button type="button" class="b">Back</button><button type="button" class="f">Next step</button><span class="n"></span></div><p class="cap"></p>';
    box.querySelector('h3').textContent = tpl.getAttribute('data-title') || '';
    box.querySelector('.fig').appendChild(svg);
    var parts = [].slice.call(svg.querySelectorAll('g[data-k]')), cap = box.querySelector('.cap'), b = box.querySelector('.b'), f = box.querySelector('.f'), n = box.querySelector('.n');
    function show() {
      parts.forEach(function (g) { g.style.opacity = steps[i][0].indexOf(g.getAttribute('data-k')) >= 0 ? 1 : 0; });
      cap.innerHTML = steps[i][1]; n.textContent = 'Step ' + (i + 1) + ' of ' + steps.length;
      b.disabled = i === 0; f.textContent = i === steps.length - 1 ? 'Start again' : 'Next step';
    }
    function go(d) { i = d > 0 ? (i + 1) % steps.length : Math.max(0, i - 1); show(); }
    f.addEventListener('click', function () { go(1); }); b.addEventListener('click', function () { go(-1); });
    box.querySelector('.x').addEventListener('click', close);
    box.addEventListener('click', function (e) { e.stopPropagation(); });
    document.body.appendChild(box); cur = { box: box, go: go }; show(); f.focus();
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('.sx-open') : null; if (!t) return;
    e.preventDefault(); e.stopPropagation(); open(document.getElementById(t.getAttribute('data-sx')));
  }, true);
  window.addEventListener('keydown', function (e) {
    if (!cur) return;
    if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter') cur.go(1); else if (e.key === 'ArrowLeft') cur.go(-1); else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
})();
