/* Stratify Performance Lab · home page */
(function () {
  'use strict';

  /* Chris's real front-view goblet squat set (Dec 23), as he confirmed it. */
  var REPS = [
    { n: 1, state: 'ok', side: '', text: 'Rep 1: both knees tracked over the toes.' },
    { n: 2, state: 'ok', side: '', text: 'Rep 2: both knees tracked over the toes.' },
    { n: 3, state: 'in', side: 'Right', text: 'Rep 3: the right knee caved in.' },
    { n: 4, state: 'in', side: 'Both', text: 'Rep 4: both knees caved in. Two flagged reps in a row, so the cue fired: “Push both knees out over your toes.”' },
    { n: 5, state: 'ok', side: 'Better', text: 'Rep 5: knees back over the toes, and the lab read “Better.”' },
    { n: 6, state: 'in', side: 'Left', text: 'Rep 6: the left knee caved in.' },
    { n: 7, state: 'ok', side: '', text: 'Rep 7: both knees tracked over the toes.' }
  ];

  /* Movement Passport preview. Example data, labeled on the page. */
  var WEEKS = ['Week 1', 'Week 2', 'Week 3', 'Week 4', 'Week 5', 'Week 6'];
  var DASH = {
    score: [61, 64, 70, 72, 77, 82],
    depth: [55, 62, 71, 75, 83, 88],
    knee: [3, 3, 1, 1, 1, 0],
    tempo: [0.6, 0.6, 0.8, 1.3, 1.5, 1.6],
    sets: [2, 3, 3, 2, 4, 3]
  };
  var NOTES = [
    { i: 1, text: 'Cue: knees out' },
    { i: 3, text: 'Cue: slow down' }
  ];

  var SVGNS = 'http://www.w3.org/2000/svg';
  function el(name, attrs, parent) {
    var node = document.createElementNS(SVGNS, name);
    for (var k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  }
  function tipFor(box) {
    var t = box.querySelector('.ctip');
    if (!t) { t = document.createElement('div'); t.className = 'ctip'; box.appendChild(t); }
    return t;
  }

  /* ---------- Rep strip ---------- */
  function buildReps() {
    var strip = document.getElementById('repStrip');
    var tip = document.getElementById('repTip');
    if (!strip) return;
    REPS.forEach(function (r) {
      var li = document.createElement('li');
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'rep ' + r.state;
      b.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-label', r.text);
      b.innerHTML = '<span class="side">' + r.side + '</span><span class="bar"></span><span class="n">' + r.n + '</span>';
      function pick() {
        strip.querySelectorAll('.rep').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        tip.textContent = r.text;
      }
      b.addEventListener('click', pick);
      b.addEventListener('mouseenter', pick);
      li.appendChild(b);
      strip.appendChild(li);
    });
    var wrap = strip.parentElement;
    wrap.classList.add('reveal');
    observeOnce(wrap, function () { wrap.classList.add('drawn'); });
  }

  /* ---------- Line chart ---------- */
  function lineChart(box, values, o) {
    box.innerHTML = '';
    var W = Math.max(box.clientWidth, 200);
    var H = o.height;
    var m = { t: o.notes ? 30 : 10, r: o.endLabel ? 34 : 8, b: o.axis ? 24 : 6, l: o.yTicks ? 40 : 6 };
    var pw = W - m.l - m.r, ph = H - m.t - m.b;
    var min = o.min, max = o.max;
    function x(i) { return m.l + (values.length === 1 ? pw / 2 : i * pw / (values.length - 1)); }
    function y(v) { return m.t + ph - (v - min) / (max - min) * ph; }
    var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, role: 'img', 'aria-label': o.label }, box);

    (o.yTicks || []).forEach(function (t) {
      el('line', { class: 'grid', x1: m.l, x2: W - m.r, y1: y(t), y2: y(t) }, svg);
      var tx = el('text', { x: m.l - 8, y: y(t) + 4, 'text-anchor': 'end' }, svg); tx.textContent = t;
    });
    if (!o.yTicks) el('line', { class: 'grid', x1: m.l, x2: W - m.r, y1: m.t + ph, y2: m.t + ph }, svg);
    if (o.axis) {
      var narrow = pw / (values.length - 1) < 64;
      WEEKS.forEach(function (w, i) {
        var tx = el('text', { x: x(i), y: H - 4, 'text-anchor': 'middle' }, svg);
        tx.textContent = narrow ? String(i + 1) : w;
      });
    }
    (o.notes || []).forEach(function (n) {
      el('line', { class: 'note-line', x1: x(n.i), x2: x(n.i), y1: m.t - 14, y2: m.t + ph }, svg);
      var tx = el('text', { class: 'note-text', x: x(n.i) + 6, y: m.t - 18 }, svg); tx.textContent = n.text;
    });

    var d = values.map(function (v, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); }).join(' ');
    el('path', { class: 'area', d: d + ' L' + x(values.length - 1) + ' ' + (m.t + ph) + ' L' + x(0) + ' ' + (m.t + ph) + ' Z' }, svg);
    el('path', { class: 'line', d: d }, svg);
    var last = values.length - 1;
    el('circle', { class: 'pt', cx: x(last), cy: y(values[last]), r: 5 }, svg);
    if (o.endLabel) { var el2 = el('text', { class: 'end-label', x: x(last) + 9, y: y(values[last]) + 5 }, svg); el2.textContent = o.fmt(values[last]); }

    /* hover / tap layer */
    var cross = el('line', { class: 'cross', x1: 0, x2: 0, y1: m.t, y2: m.t + ph }, svg);
    var hl = el('circle', { class: 'hl', r: 5 }, svg);
    var tip = tipFor(box);
    var hit = el('rect', { class: 'hit', x: 0, y: 0, width: W, height: H }, svg);
    function show(evt) {
      var rect = svg.getBoundingClientRect();
      var px = (evt.clientX - rect.left) * (W / rect.width);
      var i = Math.round((px - m.l) / (pw / (values.length - 1)));
      i = Math.max(0, Math.min(values.length - 1, i));
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.style.opacity = 0.5;
      hl.setAttribute('cx', x(i)); hl.setAttribute('cy', y(values[i])); hl.style.opacity = 1;
      tip.innerHTML = '<b>' + WEEKS[i] + '</b>' + o.fmt(values[i]) + (o.unit ? ' ' + o.unit : '');
      tip.style.left = (x(i) / W * rect.width) + 'px';
      tip.style.top = (y(values[i]) / H * rect.height) + 'px';
      tip.style.opacity = 1;
    }
    function hide() { cross.style.opacity = 0; hl.style.opacity = 0; tip.style.opacity = 0; }
    hit.addEventListener('pointermove', show);
    hit.addEventListener('pointerdown', show);
    hit.addEventListener('pointerleave', hide);
  }

  /* ---------- Column chart ---------- */
  function barChart(box, values, o) {
    box.innerHTML = '';
    var W = Math.max(box.clientWidth, 120), H = o.height;
    var m = { t: 18, r: 2, b: 4, l: 2 };
    var pw = W - m.l - m.r, ph = H - m.t - m.b;
    var band = pw / values.length, bw = Math.min(24, band - 2);
    var max = o.max;
    var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, role: 'img', 'aria-label': o.label }, box);
    el('line', { class: 'grid', x1: m.l, x2: W - m.r, y1: m.t + ph, y2: m.t + ph }, svg);
    var tip = tipFor(box);
    values.forEach(function (v, i) {
      var h = v / max * ph, cx = m.l + band * i + band / 2, top = m.t + ph - h, r = Math.min(4, bw / 2, h);
      var p = 'M' + (cx - bw / 2) + ' ' + (m.t + ph) + ' V' + (top + r) + ' Q' + (cx - bw / 2) + ' ' + top + ' ' + (cx - bw / 2 + r) + ' ' + top +
        ' H' + (cx + bw / 2 - r) + ' Q' + (cx + bw / 2) + ' ' + top + ' ' + (cx + bw / 2) + ' ' + (top + r) + ' V' + (m.t + ph) + ' Z';
      el('path', { class: 'barm', d: p }, svg);
      if (i === values.length - 1) { var t = el('text', { class: 'end-label', x: cx, y: top - 5, 'text-anchor': 'middle' }, svg); t.textContent = v; }
      var hit = el('rect', { class: 'hit', x: cx - band / 2, y: 0, width: band, height: H }, svg);
      function show() {
        var rect = svg.getBoundingClientRect();
        tip.innerHTML = '<b>' + WEEKS[i] + '</b>' + v + ' ' + o.unit;
        tip.style.left = (cx / W * rect.width) + 'px';
        tip.style.top = (top / H * rect.height) + 'px';
        tip.style.opacity = 1;
      }
      hit.addEventListener('pointerenter', show);
      hit.addEventListener('pointerdown', show);
      hit.addEventListener('pointerleave', function () { tip.style.opacity = 0; });
    });
  }

  function setText(id, s) { var n = document.getElementById(id); if (n) n.textContent = s; }
  var pct = function (v) { return v + '%'; };
  var sec = function (v) { return v.toFixed(1) + ' s'; };
  var num = function (v) { return String(v); };

  function drawDash() {
    var score = document.getElementById('scoreChart');
    if (!score) return;
    var wide = score.clientWidth > 520;
    lineChart(score, DASH.score, { height: wide ? 260 : 220, min: 40, max: 100, yTicks: [40, 60, 80, 100], axis: true, notes: NOTES, endLabel: true, fmt: num, unit: 'out of 100', label: 'Movement Score rose from 61 in week 1 to 82 in week 6. Example data.' });
    lineChart(document.getElementById('depthChart'), DASH.depth, { height: 64, min: 0, max: 100, fmt: pct, label: 'Depth rose from 55% to 88% of reps. Example data.' });
    lineChart(document.getElementById('kneeChart'), DASH.knee, { height: 64, min: 0, max: 4, fmt: num, unit: 'reps', label: 'Reps with a knee caving in fell from 3 to 0 per set. Example data.' });
    lineChart(document.getElementById('tempoChart'), DASH.tempo, { height: 64, min: 0, max: 2, fmt: sec, label: 'Time on the way down rose from 0.6 to 1.6 seconds. Example data.' });
    barChart(document.getElementById('setsChart'), DASH.sets, { height: 64, max: 4, unit: 'sets', label: 'Sets filmed per week: 2, 3, 3, 2, 4, 3. Example data.' });
    setText('depthVal', pct(DASH.depth[5]));
    setText('kneeVal', num(DASH.knee[5]));
    setText('tempoVal', sec(DASH.tempo[5]));
    setText('setsVal', String(DASH.sets.reduce(function (a, b) { return a + b; }, 0)));
  }

  function buildTable() {
    var t = document.getElementById('dashTable');
    if (!t) return;
    var rows = [
      ['Movement Score', DASH.score, num],
      ['Depth, % of reps', DASH.depth, num],
      ['Knee-in reps per set', DASH.knee, num],
      ['Seconds down', DASH.tempo, function (v) { return v.toFixed(1); }],
      ['Sets filmed', DASH.sets, num]
    ];
    var html = '<thead><tr><th scope="col">Example data</th>' + WEEKS.map(function (w) { return '<th scope="col">' + w + '</th>'; }).join('') + '</tr></thead><tbody>';
    rows.forEach(function (r) {
      html += '<tr><th scope="row">' + r[0] + '</th>' + r[1].map(function (v) { return '<td>' + r[2](v) + '</td>'; }).join('') + '</tr>';
    });
    t.innerHTML = html + '</tbody>';
  }

  /* ---------- Helpers ---------- */
  function observeOnce(node, fn) {
    if (!('IntersectionObserver' in window)) { fn(); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { fn(); io.disconnect(); } });
    }, { threshold: 0.3 });
    io.observe(node);
  }

  // Phone bar: shown from the first screen so the one action sits under the thumb.
  // It steps aside only while the closer (which has its own button) is on screen.
  function stickyCta() {
    var bar = document.getElementById('stickyCta');
    var closer = document.querySelector('.closer');
    if (!bar || !closer || !('IntersectionObserver' in window)) return;
    new IntersectionObserver(function (e) {
      var on = !e[0].isIntersecting;
      bar.classList.toggle('show', on);
      bar.setAttribute('aria-hidden', on ? 'false' : 'true');
      bar.querySelector('a').tabIndex = on ? 0 : -1;
    }).observe(closer);
  }

  function menu() {
    var d = document.querySelector('.menu');
    if (!d) return;
    d.querySelectorAll('a').forEach(function (a) { a.addEventListener('click', function () { d.open = false; }); });
    document.addEventListener('click', function (e) { if (d.open && !d.contains(e.target)) d.open = false; });
  }

  // Hero reel: swipe between real sets. Only the clip in view plays; the rest
  // wait on their posters and load when reached. "Try it free" opens the review
  // set up for the lift on screen.
  function reel() {
    var box = document.getElementById('reel');
    if (!box) return;
    var cards = [].slice.call(box.querySelectorAll('.reel-card'));
    var dots = [].slice.call(document.querySelectorAll('.reel-dots button'));
    var label = document.getElementById('reelLabel');
    var ctas = [document.getElementById('heroCta'), document.querySelector('#stickyCta a')];
    var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var cur = 0, heroIn = true, held = {};

    function sync() {
      cards.forEach(function (c, i) {
        var v = c.querySelector('video'), on = i === cur;
        c.classList.toggle('on', on);
        dots[i] && dots[i].setAttribute('aria-current', on ? 'true' : 'false');
        if (on && heroIn && !still && !held[i]) {
          if (v.preload === 'none') v.preload = 'auto';
          var p = v.play(); if (p && p.catch) p.catch(function () { c.classList.add('paused'); });
        } else if (!v.paused) v.pause();
        c.classList.toggle('paused', on && (still || held[i] || v.paused) && heroIn);
        if (on && v.paused === false) c.classList.remove('paused');
      });
      label.textContent = cards[cur].dataset.lift;
      ctas.forEach(function (a) { if (a) a.href = cards[cur].dataset.href; });
    }
    function nearest() {
      var mid = box.scrollLeft + box.clientWidth / 2, best = 0, d = 1e9;
      cards.forEach(function (c, i) { var x = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid); if (x < d) { d = x; best = i; } });
      return best;
    }
    var t;
    box.addEventListener('scroll', function () {
      clearTimeout(t);
      t = setTimeout(function () { var n = nearest(); if (n !== cur) { cur = n; sync(); } }, 80);
    }, { passive: true });
    function go(i) {
      var c = cards[i];
      box.scrollTo({ left: c.offsetLeft + c.offsetWidth / 2 - box.clientWidth / 2, behavior: still ? 'auto' : 'smooth' });
    }
    dots.forEach(function (d, i) { d.addEventListener('click', function () { go(i); }); });
    cards.forEach(function (c, i) {
      var v = c.querySelector('video');
      v.removeAttribute('autoplay');
      v.addEventListener('playing', function () { if (i === cur) c.classList.remove('paused'); });
      c.addEventListener('click', function () {
        if (i !== cur) { go(i); return; }
        if (v.paused) { held[i] = false; still = false; } else held[i] = true;
        sync();
      });
    });
    box.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight' && cur < cards.length - 1) { e.preventDefault(); go(cur + 1); }
      if (e.key === 'ArrowLeft' && cur > 0) { e.preventDefault(); go(cur - 1); }
    });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (e) { heroIn = e[0].isIntersecting; sync(); }, { threshold: 0.25 }).observe(box);
    }
    document.addEventListener('visibilitychange', function () { if (!document.hidden) sync(); });
    sync();
  }

  buildReps();
  buildTable();
  drawDash();
  stickyCta();
  menu();
  reel();
  var rt;
  window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(drawDash, 150); });
})();
