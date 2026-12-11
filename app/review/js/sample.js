/**
 * sample.js — built-in sample sets for Stratify set review.
 *
 * Makes pose data (the same shape the pose model returns) for a stick
 * figure filmed from the side, so the review screen can be shown and
 * tested without a real clip. Used by the "Try a sample set" button
 * and by tests/analysis.test.js.
 *
 * These are drawn figures, not recordings of a person.
 */
(function (root) {
  'use strict';

  const W = 720, H = 1280;
  const D2R = Math.PI / 180;
  const rot = (v, deg) => { const a = deg * D2R; return { x: v.x * Math.cos(a) - v.y * Math.sin(a), y: v.x * Math.sin(a) + v.y * Math.cos(a) }; };
  const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
  const mul = (v, k) => ({ x: v.x * k, y: v.y * k });
  const unit = (v) => { const m = Math.hypot(v.x, v.y) || 1; return { x: v.x / m, y: v.y / m }; };
  const ease = (u) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, u)));

  // Tiny seeded random so samples and tests repeat exactly.
  function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

  /** Turn named joints (px, facing right) into 33 normalized landmarks. */
  function toLandmarks(j, rand, noise) {
    const lm = new Array(33);
    const put = (i, pt, vis) => {
      const nx = (rand() - 0.5) * noise, ny = (rand() - 0.5) * noise;
      lm[i] = [pt.x / W + nx, pt.y / H + ny, 0, vis];
    };
    const far = (pt) => ({ x: pt.x - 6, y: pt.y + 2 });
    put(0, j.nose, 0.99);
    for (let i = 1; i <= 6; i++) put(i, add(j.nose, { x: -8, y: -12 }), 0.9);
    put(7, j.ear, 0.95); put(8, far(j.ear), 0.4);
    put(9, j.mouth, 0.95); put(10, far(j.mouth), 0.5);
    const pairs = [['sh', 11], ['el', 13], ['wr', 15], ['hip', 23], ['knee', 25], ['ank', 27], ['heel', 29], ['toe', 31]];
    for (const [nm, li] of pairs) { put(li, j[nm], 0.96); put(li + 1, far(j[nm]), 0.45); }
    for (const li of [17, 19, 21]) put(li, j.wr, 0.9);
    for (const li of [18, 20, 22]) put(li, far(j.wr), 0.4);
    return lm;
  }

  function head(sh, lean) {
    return {
      nose: add(sh, rot({ x: 45, y: -140 }, lean)),
      ear: add(sh, rot({ x: -5, y: -135 }, lean)),
      mouth: add(sh, rot({ x: 40, y: -110 }, lean)),
    };
  }

  /** Build a timeline: still start, then each rep (toFar, hold, fromFar, rest). */
  function timeline(reps, fps, still) {
    const segs = [];
    let t = 0;
    segs.push({ t0: 0, t1: still, kind: 'rest', rep: -1 }); t = still;
    reps.forEach((r, k) => {
      segs.push({ t0: t, t1: t + r.toFar, kind: 'toFar', rep: k }); t += r.toFar;
      segs.push({ t0: t, t1: t + r.hold, kind: 'hold', rep: k }); t += r.hold;
      segs.push({ t0: t, t1: t + r.fromFar, kind: 'fromFar', rep: k }); t += r.fromFar;
      segs.push({ t0: t, t1: t + (r.rest != null ? r.rest : 0.5), kind: 'rest', rep: k }); t += (r.rest != null ? r.rest : 0.5);
    });
    const total = t + 0.6;
    const N = Math.round(total * fps);
    const out = [];
    for (let i = 0; i < N; i++) {
      const tt = i / fps;
      const s = segs.find((g) => tt >= g.t0 && tt < g.t1);
      let u = 0, rep = -1;
      if (s) {
        rep = s.rep;
        const f = (tt - s.t0) / Math.max(1e-6, s.t1 - s.t0);
        u = s.kind === 'toFar' ? ease(f) : s.kind === 'hold' ? 1 : s.kind === 'fromFar' ? 1 - ease(f) : 0;
      }
      out.push({ t: tt, u, rep });
    }
    return out;
  }

  /* ── Squat ── */
  function squat(opts) {
    opts = opts || {};
    const fps = opts.fps || 30, rand = rng(opts.seed || 7), noise = opts.noise != null ? opts.noise : 0.0015;
    const reps = opts.reps || [];
    const A = { x: 300, y: 1150 }, Ls = 255, Lt = 255, Lto = 320;
    const heel = add(A, { x: -45, y: 25 }), toe = add(A, { x: 140, y: 32 });
    const midX = (heel.x + toe.x) / 2;
    const frames = timeline(reps, fps, opts.still != null ? opts.still : 2).map(({ t, u, rep }) => {
      const r = reps[rep] || {};
      const K = 178 - u * (178 - (r.bottomKnee || 55));
      const s = (180 - K) * 0.28;
      const knee = add(A, mul({ x: Math.sin(s * D2R), y: -Math.cos(s * D2R) }, Ls));
      const a = unit({ x: A.x - knee.x, y: A.y - knee.y });
      const hip = add(knee, mul(rot(a, K), Lt));
      const offset = (r.barForward || 0) * u;
      const sinT = Math.max(-0.5, Math.min(0.95, (midX + offset - hip.x) / Lto));
      let T = Math.asin(sinT) / D2R;
      // Hips-rise-first fault: extra forward tip early on the way up.
      if (r.hipsFirst && u > 0.6 && u < 0.99 && rep >= 0) T += r.hipsFirst * Math.sin((1 - u) / 0.4 * Math.PI);
      const sh = add(hip, { x: Lto * Math.sin(T * D2R), y: -Lto * Math.cos(T * D2R) });
      const el = add(sh, { x: -70, y: 120 });
      const wr = add(sh, { x: 10, y: 15 });
      const lift = (r.heelLift || 0) * u;
      const j = Object.assign({ sh, el, wr, hip, knee, ank: add(A, { x: 0, y: -lift }), heel: add(heel, { x: 0, y: -lift }), toe }, head(sh, T * 0.3));
      return { t, lm: toLandmarks(j, rand, noise) };
    });
    return { source: 'sample', label: opts.label || 'Sample squat', lift: 'squat', fps, width: W, height: H, frames };
  }

  /* ── RDL ── */
  function rdl(opts) {
    opts = opts || {};
    const fps = opts.fps || 30, rand = rng(opts.seed || 11), noise = opts.noise != null ? opts.noise : 0.0015;
    const reps = opts.reps || [];
    const A = { x: 360, y: 1150 }, Ls = 255, Lt = 255, Lto = 290, arm = 300;
    const heel = add(A, { x: -45, y: 25 }), toe = add(A, { x: 140, y: 32 });
    const midX = (heel.x + toe.x) / 2;
    const frames = timeline(reps, fps, 2).map(({ t, u, rep }) => {
      const r = reps[rep] || {};
      const bend = (r.kneeBend || 0) * u;            // extra knee bend in the hinge
      const s = 6 + 6 * u + bend * 0.5;              // shin tilts forward a little
      const knee = add(A, mul({ x: Math.sin(s * D2R), y: -Math.cos(s * D2R) }, Ls));
      const q = -(6 + 14 * u) + bend * 0.3;          // thigh tips back as hips push back
      const hip = add(knee, { x: Lt * Math.sin(q * D2R), y: -Lt * Math.cos(q * D2R) });
      const T = (r.hinge || 70) * u - (r.leanBack || 0) * (1 - u);
      const sh = add(hip, { x: Lto * Math.sin(T * D2R), y: -Lto * Math.cos(T * D2R) });
      // Hands hang from the shoulders and stay close to the legs.
      const wx = Math.min(sh.x + 10, midX + 20 + (r.barAway || 0) * u);
      const dx = wx - sh.x;
      const wr = { x: wx, y: sh.y + Math.sqrt(Math.max(0, arm * arm - dx * dx)) };
      const el = { x: (sh.x + wr.x) / 2 - 8, y: (sh.y + wr.y) / 2 };
      const j = Object.assign({ sh, el, wr, hip, knee, ank: A, heel, toe }, head(sh, T * 0.8));
      return { t, lm: toLandmarks(j, rand, noise) };
    });
    return { source: 'sample', label: opts.label || 'Sample RDL', lift: 'rdl', fps, width: W, height: H, frames };
  }

  /* ── Overhead press ── */
  function ohp(opts) {
    opts = opts || {};
    const fps = opts.fps || 30, rand = rng(opts.seed || 13), noise = opts.noise != null ? opts.noise : 0.0015;
    const reps = opts.reps || [];
    const A = { x: 330, y: 1150 }, Ls = 255, Lt = 255, Lto = 320;
    const heel = add(A, { x: -45, y: 25 }), toe = add(A, { x: 140, y: 32 });
    const frames = timeline(reps, fps, 2).map(({ t, u, rep }) => {
      const r = reps[rep] || {};
      const dip = r.legDrive && u < 0.25 && u > 0 ? r.legDrive * Math.sin(u / 0.25 * Math.PI) : 0;
      const K = 178 - dip;
      const s = (180 - K) * 0.3;
      const knee = add(A, mul({ x: Math.sin(s * D2R), y: -Math.cos(s * D2R) }, Ls));
      const a = unit({ x: A.x - knee.x, y: A.y - knee.y });
      const hip = add(knee, mul(rot(a, K), Lt));
      const T = -(2 + (r.leanBack || 0) * Math.sin(Math.min(1, u * 1.3) * Math.PI * 0.5) * (u < 0.98 ? 1 : 0.5));
      const sh = add(hip, { x: Lto * Math.sin(T * D2R), y: -Lto * Math.cos(T * D2R) });
      const topElbowGap = r.shortLockout || 0;     // px the wrist stays ahead of a straight arm
      const rackEl = { x: 70, y: 40 }, rackWr = { x: 45, y: -40 };
      const topEl = { x: 8 + topElbowGap * 0.2, y: -160 }, topWr = { x: 12 + topElbowGap, y: -320 + topElbowGap * 0.5 };
      const el = add(sh, { x: rackEl.x + (topEl.x - rackEl.x) * u, y: rackEl.y + (topEl.y - rackEl.y) * u });
      const wr = add(sh, { x: rackWr.x + (topWr.x - rackWr.x) * u, y: rackWr.y + (topWr.y - rackWr.y) * u });
      const j = Object.assign({ sh, el, wr, hip, knee, ank: A, heel, toe }, head(sh, T));
      return { t, lm: toLandmarks(j, rand, noise) };
    });
    return { source: 'sample', label: opts.label || 'Sample press', lift: 'ohp', fps, width: W, height: H, frames };
  }

  /* ── Lat pulldown ── */
  function pulldown(opts) {
    opts = opts || {};
    const fps = opts.fps || 30, rand = rng(opts.seed || 17), noise = opts.noise != null ? opts.noise : 0.0015;
    const reps = opts.reps || [];
    const hip = { x: 300, y: 820 }, Lto = 320;
    const knee = { x: 540, y: 800 }, A = { x: 560, y: 1050 };
    const heel = add(A, { x: -45, y: 25 }), toe = add(A, { x: 140, y: 32 });
    const frames = timeline(reps, fps, 2).map(({ t, u, rep }) => {
      const r = reps[rep] || {};
      const T = -12 - (r.swing || 0) * u;
      const sh = add(hip, { x: Lto * Math.sin(T * D2R), y: -Lto * Math.cos(T * D2R) });
      const depth = r.shortPull ? 0.6 : 1;
      const uu = u * depth;
      const topEl = { x: 10, y: -160 }, topWr = { x: 15, y: -320 };
      const botEl = { x: -60, y: 125 }, botWr = { x: 10, y: 10 };
      const el = add(sh, { x: topEl.x + (botEl.x - topEl.x) * uu, y: topEl.y + (botEl.y - topEl.y) * uu });
      const wr = add(sh, { x: topWr.x + (botWr.x - topWr.x) * uu, y: topWr.y + (botWr.y - topWr.y) * uu });
      const j = Object.assign({ sh, el, wr, hip, knee, ank: A, heel, toe }, head(sh, T));
      return { t, lm: toLandmarks(j, rand, noise) };
    });
    return { source: 'sample', label: opts.label || 'Sample pulldown', lift: 'pulldown', fps, width: W, height: H, frames };
  }

  /* ── Ready-made sets for the page ── */
  const PRESETS = {
    // Squat that drops fast, then the same squat fixed.
    squatFault: () => squat({ label: 'Sample squat: fast lowering', reps: [
      { toFar: 0.7, hold: 0.15, fromFar: 0.9, bottomKnee: 46 },
      { toFar: 0.65, hold: 0.1, fromFar: 0.95, bottomKnee: 46 },
      { toFar: 0.6, hold: 0.1, fromFar: 1.0, bottomKnee: 44 },
      { toFar: 0.7, hold: 0.1, fromFar: 1.1, bottomKnee: 47 },
      { toFar: 0.6, hold: 0.1, fromFar: 1.2, bottomKnee: 45 },
    ] }),
    squatFixed: () => squat({ label: 'Sample squat: 2-second lowering', seed: 9, reps: [
      { toFar: 2.2, hold: 0.2, fromFar: 0.9, bottomKnee: 44 },
      { toFar: 2.1, hold: 0.2, fromFar: 0.95, bottomKnee: 45 },
      { toFar: 2.3, hold: 0.2, fromFar: 1.0, bottomKnee: 44 },
      { toFar: 2.2, hold: 0.2, fromFar: 1.0, bottomKnee: 46 },
      { toFar: 2.1, hold: 0.2, fromFar: 1.05, bottomKnee: 45 },
    ] }),
  };

  const api = { squat, rdl, ohp, pulldown, PRESETS, W, H };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StratifySample = api;
})(typeof window !== 'undefined' ? window : globalThis);
