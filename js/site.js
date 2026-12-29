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
  stickyCta();
  menu();
  reel();
})();
