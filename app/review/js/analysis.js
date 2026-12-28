/**
 * analysis.js — set review engine for Stratify Performance Lab.
 *
 * Input: pose data from one side-view clip
 *   { fps, width, height, frames: [ { t: seconds, lm: [[x, y, z, visibility] x 33] | null } ] }
 *   x and y are 0-1 across the frame (MediaPipe normalized landmarks).
 *
 * Output: reps with lowering and lifting time, pauses, joint angles,
 * per-rep checks and scores, tracking confidence, and one cue for the set
 * picked from cue-rules.js.
 *
 * Only measures what one 2D phone camera can support: time, joint angles,
 * torso angle, and positions as a share of a body length. No speed in m/s,
 * no force, no watts, no spine curve.
 *
 * Runs in the browser (window.StratifyAnalysis) and in Node for tests.
 */
(function (root) {
  'use strict';

  /* ── Landmark indices (BlazePose 33) ── */
  const IDX = {
    left:  { ear: 7, mouth: 9,  sh: 11, el: 13, wr: 15, hip: 23, knee: 25, ank: 27, heel: 29, toe: 31 },
    right: { ear: 8, mouth: 10, sh: 12, el: 14, wr: 16, hip: 24, knee: 26, ank: 28, heel: 30, toe: 32 },
  };
  const NOSE = 0;
  const POINT_NAMES = ['ear', 'mouth', 'sh', 'el', 'wr', 'hip', 'knee', 'ank', 'heel', 'toe'];

  /* ── How each lift is tracked ──
     excursion: one number per frame that grows as the lifter moves from the
     start position toward the far end of the rep (the bottom of a squat, the
     top of a press). farIs says whether that move is the lowering
     (eccentric) or the lifting (concentric) half. */
  const LIFTS = {
    squat: {
      key: ['sh', 'hip', 'knee', 'ank', 'heel', 'toe'],
      excursion: (c, i) => 180 - c.knee[i],
      minRange: 30,
      farIs: 'eccentric',
      phase: { toFar: 'Down', far: 'Bottom', fromFar: 'Up', rest: 'Standing' },
      keyCol: { label: 'Bottom knee (internal angle)', metric: 'bottomKnee', unit: 'deg' },
    },
    rdl: {
      key: ['sh', 'wr', 'hip', 'knee', 'ank', 'heel', 'toe'],
      excursion: (c, i) => 180 - c.hipAng[i],
      minRange: 25,
      farIs: 'eccentric',
      phase: { toFar: 'Down', far: 'Bottom', fromFar: 'Up', rest: 'Standing' },
      keyCol: { label: 'Hip bend', metric: 'hipBend', unit: 'deg' },
    },
    ohp: {
      key: ['sh', 'el', 'wr', 'hip', 'knee', 'heel', 'toe'],
      excursion: (c, i) => (c.p.sh[i].y - c.p.wr[i].y) / c.ref.armLen * 100,
      minRange: 35,
      farIs: 'concentric',
      phase: { toFar: 'Press', far: 'Top', fromFar: 'Lower', rest: 'Rack' },
      keyCol: { label: 'Top elbow (internal angle)', metric: 'elbowTop', unit: 'deg' },
    },
    pulldown: {
      key: ['sh', 'el', 'wr', 'hip'],
      excursion: (c, i) => (c.p.wr[i].y - c.p.sh[i].y) / c.ref.armLen * 100,
      minRange: 35,
      farIs: 'concentric',
      phase: { toFar: 'Pull', far: 'Bottom', fromFar: 'Return', rest: 'Arms long' },
      keyCol: { label: 'Start elbow (internal angle)', metric: 'elbowStart', unit: 'deg' },
    },
  };

  /* ── Small math helpers ── */
  const DEG = 180 / Math.PI;
  const ms = (v) => Math.round(v * 1000) / 1000;
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function angleAt(a, b, c) {
    const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
    const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
    if (!d) return NaN;
    const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / d));
    return Math.acos(cos) * DEG;
  }
  function percentile(arr, p) {
    const a = arr.filter(Number.isFinite).sort((x, y) => x - y);
    if (!a.length) return NaN;
    const k = (a.length - 1) * p / 100, f = Math.floor(k), c = Math.ceil(k);
    return f === c ? a[f] : a[f] + (a[c] - a[f]) * (k - f);
  }
  const median = (arr) => percentile(arr, 50);
  function range(a, b) { const out = []; for (let i = a; i <= b; i++) out.push(i); return out; }
  function maxOver(idx, fn) { let m = -Infinity; for (const i of idx) { const v = fn(i); if (Number.isFinite(v) && v > m) m = v; } return m === -Infinity ? null : m; }
  function minOver(idx, fn) { let m = Infinity; for (const i of idx) { const v = fn(i); if (Number.isFinite(v) && v < m) m = v; } return m === Infinity ? null : m; }
  function argOver(idx, fn, better) { let best = null, bv = null; for (const i of idx) { const v = fn(i); if (!Number.isFinite(v)) continue; if (bv === null || better(v, bv)) { bv = v; best = i; } } return best; }

  /** Fill gaps by straight lines, then a centred moving average. */
  function smoothSeries(vals, win) {
    const n = vals.length, out = vals.slice();
    let last = -1;
    for (let i = 0; i < n; i++) {
      if (Number.isFinite(out[i])) {
        if (last >= 0 && i - last > 1) for (let j = last + 1; j < i; j++) out[j] = out[last] + (out[i] - out[last]) * (j - last) / (i - last);
        else if (last < 0) for (let j = 0; j < i; j++) out[j] = out[i];
        last = i;
      }
    }
    if (last < 0) return out.map(() => NaN);
    for (let j = last + 1; j < n; j++) out[j] = out[last];
    const h = Math.floor(win / 2), sm = new Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0, k = 0;
      for (let j = Math.max(0, i - h); j <= Math.min(n - 1, i + h); j++) { s += out[j]; k++; }
      sm[i] = s / k;
    }
    return sm;
  }

  /** For drawing only: fill gaps, drop one-off jumps with a running median,
      then a light centred Gaussian. Both are centred, so a fast rep is not
      drawn late, and a steady move passes the median unchanged. */
  function drawSeries(vals, medWin, sigma) {
    const filled = smoothSeries(vals, 1), n = filled.length;
    const h = Math.floor(medWin / 2), med = new Array(n);
    for (let i = 0; i < n; i++) {
      const w = filled.slice(Math.max(0, i - h), Math.min(n, i + h + 1)).sort((a, b) => a - b);
      med[i] = w[Math.floor(w.length / 2)];
    }
    if (!(sigma > 0)) return med;
    const r = Math.ceil(sigma * 2.5), out = new Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0, k = 0;
      for (let j = Math.max(0, i - r); j <= Math.min(n - 1, i + r); j++) { const wt = Math.exp(-((j - i) ** 2) / (2 * sigma * sigma)); s += med[j] * wt; k += wt; }
      out[i] = s / k;
    }
    return out;
  }

  /* ══════════════════════════════════════════
     1. BUILD CONTEXT  (heavy part, run once per clip and lift)
     ══════════════════════════════════════════ */
  function buildContext(pose, liftId, cfg) {
    const lift = LIFTS[liftId];
    if (!lift) throw new Error('Unknown lift: ' + liftId);
    const frames = pose.frames || [];
    const N = frames.length;
    const W = pose.width || 1, H = pose.height || 1;
    const fps = pose.fps || (N > 1 ? (N - 1) / (frames[N - 1].t - frames[0].t) : 30);
    const t = frames.map((f) => f.t);
    const minVis = (cfg && cfg.tracking && cfg.tracking.minVisibility) || 0.6;

    // Does this pose data carry visibility scores at all?
    let maxVis = 0;
    for (const f of frames) if (f.lm) for (const l of f.lm) if (l && l[3] > maxVis) maxVis = l[3];
    const visAvailable = maxVis > 0.05;

    // Pick the side facing the camera: more visible shoulder-to-foot chain.
    const sideScore = { left: 0, right: 0 };
    for (const f of frames) {
      if (!f.lm) continue;
      for (const side of ['left', 'right']) for (const nm of POINT_NAMES) {
        const l = f.lm[IDX[side][nm]];
        sideScore[side] += l ? (visAvailable ? (l[3] || 0) : 1) : 0;
      }
    }
    const side = sideScore.right > sideScore.left ? 'right' : 'left';
    const ix = IDX[side];

    // Smoothed pixel positions for the points we use.
    const win = Math.max(3, Math.round(fps * 0.12) | 1);
    const p = {};
    const getXY = (i, li, k) => { const f = frames[i]; if (!f.lm || !f.lm[li]) return NaN; return f.lm[li][k] * (k === 0 ? W : H); };
    const ptIdx = Object.assign({}, ix, { nose: NOSE });
    for (const nm of Object.keys(ptIdx)) {
      const li = ptIdx[nm];
      const xs = smoothSeries(range(0, N - 1).map((i) => getXY(i, li, 0)), win);
      const ys = smoothSeries(range(0, N - 1).map((i) => getXY(i, li, 1)), win);
      p[nm] = xs.map((x, i) => ({ x, y: ys[i] }));
    }

    // Drawing only (Chris, Dec 28: the stick figure was too jumpy). Every point
    // gets a running median plus a light centred blur; on presses the legs,
    // which should stay still, get a longer median. Each point also keeps a
    // smoothed visibility so the overlay can hide a foot that is out of frame.
    // Angles, times and checks still use p.
    const pDraw = {}, vis = {};
    // A point at the very edge of the picture is the tracker's guess at a body part out of frame.
    const seenAt = (f, li) => {
      const l = f.lm && f.lm[li]; if (!l) return 0;
      if (l[0] < 0.01 || l[0] > 0.99 || l[1] < 0.01 || l[1] > 0.96) return 0;
      return visAvailable ? (l[3] || 0) : 1;
    };
    const press = liftId === 'ohp' || liftId === 'pulldown';
    const medWin = Math.max(3, Math.round(fps * 0.33) | 1), sigma = Math.max(1.2, fps * 0.1);
    for (const nm of Object.keys(ptIdx)) {
      const li = ptIdx[nm];
      vis[nm] = smoothSeries(range(0, N - 1).map((i) => seenAt(frames[i], li)), Math.round(fps * 0.4) | 1);
      const leg = press && ['knee', 'ank', 'heel', 'toe'].includes(nm);
      const mw = leg ? (Math.round(fps * 0.8) | 1) : medWin, sg = leg ? sigma * 3 : sigma;
      const xs = drawSeries(range(0, N - 1).map((i) => getXY(i, li, 0)), mw, sg);
      const ys = drawSeries(range(0, N - 1).map((i) => getXY(i, li, 1)), mw, sg);
      pDraw[nm] = xs.map((x, i) => ({ x, y: ys[i] }));
    }
    // The far side too, so a clip filmed from the front draws both arms and
    // legs (Chris, Dec 28). Same smoothing; drawing only.
    const ix2 = IDX[side === 'right' ? 'left' : 'right'], pDraw2 = {}, vis2 = {};
    for (const nm of POINT_NAMES) {
      const li = ix2[nm];
      vis2[nm] = smoothSeries(range(0, N - 1).map((i) => seenAt(frames[i], li)), Math.round(fps * 0.4) | 1);
      const leg = press && ['knee', 'ank', 'heel', 'toe'].includes(nm);
      const mw = leg ? (Math.round(fps * 0.8) | 1) : medWin, sg = leg ? sigma * 3 : sigma;
      const xs = drawSeries(range(0, N - 1).map((i) => getXY(i, li, 0)), mw, sg);
      const ys = drawSeries(range(0, N - 1).map((i) => getXY(i, li, 1)), mw, sg);
      pDraw2[nm] = xs.map((x, i) => ({ x, y: ys[i] }));
    }

    // Shaky frames: no pose, or a key point under the visibility score.
    const keyIdx = lift.key.map((nm) => ix[nm]);
    const shaky = frames.map((f) => {
      if (!f.lm) return true;
      if (!visAvailable) return false;
      return keyIdx.some((li) => !f.lm[li] || (f.lm[li][3] || 0) < minVis);
    });

    // Camera view per frame. From the side, the left and right shoulders and
    // hips overlap, so their width is small next to the torso length.
    // From the front or back they spread apart. Raw points, both sides.
    const maxViewWidth = (cfg && cfg.tracking && cfg.tracking.maxViewWidth) || 0.35;
    const viewWidth = frames.map((f) => {
      const l = f.lm;
      if (!l || !l[11] || !l[12] || !l[23] || !l[24]) return null;
      const sw = Math.abs(l[11][0] - l[12][0]) * W, hw = Math.abs(l[23][0] - l[24][0]) * W;
      const tl = Math.hypot((l[11][0] + l[12][0] - l[23][0] - l[24][0]) / 2 * W, (l[11][1] + l[12][1] - l[23][1] - l[24][1]) / 2 * H);
      return tl > 0 ? (sw + hw) / 2 / tl : null;
    });
    const offView = viewWidth.map((v) => v != null && v > maxViewWidth);
    // Mostly filmed from the front or back: the overlay draws both sides for the whole clip.
    const frontClip = N > 0 && offView.filter(Boolean).length / N > 0.5;

    // Reference lengths (medians, so a few bad frames don't move them).
    const all = range(0, N - 1);
    const good = all.filter((i) => !shaky[i]);
    const use = good.length > N * 0.3 ? good : all;
    const ref = {
      footLen: median(use.map((i) => dist(p.heel[i], p.toe[i]))) || 1,
      thighLen: median(use.map((i) => dist(p.hip[i], p.knee[i]))) || 1,
      armLen: median(use.map((i) => dist(p.sh[i], p.el[i]) + dist(p.el[i], p.wr[i]))) || 1,
      bodyLen: percentile(use.map((i) => p.heel[i].y - p.nose[i].y), 90) || H,
    };

    // Which way the lifter faces (+1 = toward image right).
    const footDx = median(use.map((i) => p.toe[i].x - p.heel[i].x));
    const headDx = median(use.map((i) => p.nose[i].x - p.ear[i].x));
    let facing;
    if (Number.isFinite(footDx) && Math.abs(footDx) > 0.2 * ref.footLen) facing = Math.sign(footDx);
    else facing = Math.sign(headDx) || 1;

    // Per-frame angles.
    const c = { p, ref, facing };
    c.knee = all.map((i) => angleAt(p.hip[i], p.knee[i], p.ank[i]));
    c.hipAng = all.map((i) => angleAt(p.sh[i], p.hip[i], p.knee[i]));
    c.elbow = all.map((i) => angleAt(p.sh[i], p.el[i], p.wr[i]));
    // Torso angle from vertical: + leaning forward, - leaning back.
    c.torso = all.map((i) => Math.atan2(facing * (p.sh[i].x - p.hip[i].x), p.hip[i].y - p.sh[i].y) * DEG);
    c.midfootX = all.map((i) => (p.heel[i].x + p.toe[i].x) / 2);
    c.fwd = (x, i) => facing * (x - c.midfootX[i]) / ref.footLen * 100; // % of a foot length ahead of midfoot

    // Excursion signal and reps.
    const e = all.map((i) => lift.excursion(c, i));
    const tm = (cfg && cfg.timing) || {};
    // An overhead press starts and ends at the rack, not with arms hanging.
    // Using the entire clip's range merges several presses into a single rep.
    // The bounds remain frame indices in the original video for playback.
    const rack = liftId === 'ohp' ? pressRackWindow(e, c.elbow, shaky) : null;
    const active = liftId === 'ohp' ? rack : { first: 0, last: N - 1 };
    const reps = active ? findReps(t, e, lift.minRange, tm.startLevel, tm.farLevel, active) : [];
    const activeExcursion = active ? e.slice(active.first, active.last + 1) : [];
    const lo = percentile(activeExcursion, 5), hi = percentile(activeExcursion, 95);
    const restMask = e.map((v) => v <= lo + 0.15 * (hi - lo));
    const rest = active ? all.filter((i) => i >= active.first && i <= active.last && restMask[i]) : [];
    c.restRef = {
      heelY: median(rest.map((i) => p.heel[i].y)),
      knee: median(rest.map((i) => c.knee[i])),
      torsoLen: median(rest.map((i) => dist(p.sh[i], p.hip[i]))),
    };

    // Tracking share around the set (2 s before first rep to 1 s after last).
    let a0 = 0, a1 = N - 1;
    if (reps.length) {
      a0 = Math.max(active?.first ?? 0, reps[0].start - Math.round(2 * fps));
      a1 = Math.min(active?.last ?? N - 1, reps[reps.length - 1].end + Math.round(fps));
    }
    let sh = 0; for (let i = a0; i <= a1; i++) if (shaky[i]) sh++;
    const shakyShare = (a1 >= a0) ? sh / (a1 - a0 + 1) : 1;
    for (const r of reps) {
      let k = 0, v = 0; for (let i = r.start; i <= r.end; i++) { if (shaky[i]) k++; if (offView[i]) v++; }
      r.shakyShare = k / (r.end - r.start + 1);
      r.viewShare = v / (r.end - r.start + 1);
    }

    // Phase label per frame for the overlay.
    const phase = new Array(N).fill(lift.phase.rest);
    if (liftId === 'ohp') for (const i of all) if (!active || i < active.first || i > active.last) phase[i] = 'Outside set';
    const repOf = new Array(N).fill(-1);
    reps.forEach((r, k) => {
      for (let i = r.start; i <= r.end; i++) {
        repOf[i] = k;
        phase[i] = i < r.arrive ? lift.phase.toFar : (i <= r.leave ? lift.phase.far : lift.phase.fromFar);
      }
    });

    return {
      liftId, lift, fps, N, t, W, H, side, facing, visAvailable,
      p, pDraw, vis, pDraw2, vis2, frontClip, ref, c, e, reps, shaky, shakyShare, phase, repOf, viewWidth, offView,
      excursionLo: lo, excursionHi: hi, activeWindow: active,
    };
  }

  /**
   * The rack is a flexed elbow with the wrist near shoulder height.
   * The geometry is intentionally broad: these are segmentation heuristics,
   * not clinical thresholds. Setup/lowering at the thighs is outside the set.
   */
  function pressRackWindow(e, elbow, shaky) {
    const rack = [];
    for (let i = 0; i < e.length; i++) {
      if (!shaky[i] && e[i] >= -25 && e[i] <= 50 && elbow[i] >= 25 && elbow[i] <= 145) rack.push(i);
    }
    return rack.length >= 2 ? { first: rack[0], last: rack[rack.length - 1] } : null;
  }

  /** Split the excursion signal into reps with hysteresis. */
  function findReps(t, e, minRange, startLevel, farLevel, bounds) {
    const sL = startLevel != null ? startLevel : 0.05, fL = farLevel != null ? farLevel : 0.03;
    const N = e.length;
    const first = Math.max(0, bounds?.first ?? 0), last = Math.min(N - 1, bounds?.last ?? N - 1);
    const active = e.slice(first, last + 1);
    const lo = percentile(active, 5), hi = percentile(active, 95), rng = hi - lo;
    if (!(rng >= minRange)) return [];
    const enter = lo + 0.6 * rng, exit = lo + 0.35 * rng;
    const peaks = [];
    let inRep = false, pk = -1;
    for (let i = first; i <= last; i++) {
      if (!inRep) { if (e[i] > enter) { inRep = true; pk = i; } }
      else {
        if (e[i] > e[pk]) pk = i;
        if (e[i] < exit) { peaks.push(pk); inRep = false; }
      }
    }
    const reps = [];
    peaks.forEach((peak, k) => {
      const left = k === 0 ? first : peaks[k - 1];
      const right = k === peaks.length - 1 ? last : peaks[k + 1];
      const pv = e[peak];
      let startBase = Infinity, endBase = Infinity, restBefore = left, restAfter = right;
      for (let i = left; i <= peak; i++) if (e[i] < startBase) { startBase = e[i]; restBefore = i; }
      for (let i = peak; i <= right; i++) if (e[i] < endBase) { endBase = e[i]; restAfter = i; }
      if (pv - startBase < minRange || pv - endBase < minRange) return;
      // The 5th percentile is a robust resting floor. Ignore a brief
      // deeper dip in the setup/outro when measuring the active phase.
      const sBase = Math.max(startBase, lo), eBase = Math.max(endBase, lo);
      const sLevel = sBase + sL * (pv - sBase);
      const eLevel = eBase + sL * (pv - eBase);
      let start = -1; for (let i = peak; i >= left; i--) if (e[i] <= sLevel) { start = i; break; }
      let end = -1; for (let i = peak; i <= right; i++) if (e[i] <= eLevel) { end = i; break; }
      if (start < 0 || end < 0) return; // clip cut this rep off
      // A still pause in the low part of the rep (a setup before the first rep,
      // a hold in the rack, sitting up after the last) is not part of the rep.
      // Trim the rep to the moving part (Chris, Dec 28: RDL rep 1 read 2.3 s down,
      // press rep 1 counted the curl up to the shoulders).
      const span = t.length > 1 ? (t[t.length - 1] - t[0]) / (t.length - 1) : 1 / 30;
      const w = Math.max(3, Math.round(0.4 / span));
      const still = (a) => { let mn = Infinity, mx = -Infinity; for (let j = a; j <= a + w; j++) { mn = Math.min(mn, e[j]); mx = Math.max(mx, e[j]); } return mx - mn < 0.05 * (pv - sBase); };
      for (let i = peak - w; i >= start; i--) if (e[i + w] < sBase + 0.3 * (pv - sBase) && still(i)) { start = i + w; break; }
      for (let i = peak; i + w <= end; i++) if (e[i] < eBase + 0.3 * (pv - eBase) && still(i)) { end = i; break; }
      const farLevel = pv - fL * (pv - Math.min(startBase, endBase));
      let arrive = peak; for (let i = start; i <= peak; i++) if (e[i] >= farLevel) { arrive = i; break; }
      let leave = peak; for (let i = end; i >= peak; i--) if (e[i] >= farLevel) { leave = i; break; }
      reps.push({
        start, arrive, peak, leave, end, restBefore, restAfter,
        // Rounded to the millisecond so 9 frames at 15 fps counts as 0.6 s, not 0.5999 s.
        toFar: ms(t[arrive] - t[start]), hold: ms(t[leave] - t[arrive]), fromFar: ms(t[end] - t[leave]),
      });
    });
    return reps;
  }

  /* ══════════════════════════════════════════
     2. METRICS  (one number per rep, used by the rules)
     ══════════════════════════════════════════ */
  const METRICS = {
    eccTime: (x, r) => r.ecc,
    concTime: (x, r) => r.conc,
    concRatio: (x, r) => (x.minConc ? r.conc / x.minConc : null),
    bottomKnee: (x, r) => x.c.knee[r.peak],
    hipBend: (x, r) => 180 - x.c.hipAng[r.peak],

    // Squat
    heelRise: (x, r) => maxOver(range(r.start, r.end), (i) => (x.c.restRef.heelY - x.p.heel[i].y) / x.ref.bodyLen * 100),
    hipsRiseFirst: (x, r) => {
      const third = r.leave + Math.max(1, Math.floor((r.end - r.leave) / 3));
      return maxOver(range(r.leave, third), (i) => x.c.torso[i] - x.c.torso[r.peak]);
    },
    shoulderAheadBottom: (x, r) => x.c.fwd(x.p.sh[r.peak].x, r.peak),
    hipAboveKnee: (x, r) => minOver(range(r.arrive, r.leave), (i) => (x.p.knee[i].y - x.p.hip[i].y) / x.ref.thighLen * 100),

    // Hinge
    torsoShrink: (x, r) => {
      const setup = x.c.restRef.torsoLen;
      const m = minOver(range(r.start, r.end), (i) => dist(x.p.sh[i], x.p.hip[i]));
      return setup && m != null ? (setup - m) / setup * 100 : null;
    },
    wristAheadBelowKnee: (x, r) => {
      const below = range(r.start, r.end).filter((i) => x.p.wr[i].y > x.p.knee[i].y);
      const idx = below.length ? below : [r.peak];
      return maxOver(idx, (i) => x.c.fwd(x.p.wr[i].x, i));
    },
    leanBackTop: (x, r) => maxOver(range(r.restBefore, r.start).concat(range(r.end, r.restAfter)), (i) => -x.c.torso[i]),
    kneeBendIncrease: (x, r) => {
      const m = minOver(range(r.start, r.leave), (i) => x.c.knee[i]);
      return m == null ? null : x.c.knee[r.start] - m;
    },
    wristAboveMidThigh: (x, r) => {
      const i = argOver(range(r.arrive, r.leave), (k) => x.p.wr[k].y, (a, b) => a > b);
      if (i == null) return null;
      const midThighY = (x.p.hip[i].y + x.p.knee[i].y) / 2;
      return (midThighY - x.p.wr[i].y) / x.ref.thighLen * 100;
    },

    // Overhead press
    // Lean back measured from the lifter's own stance in the rack just before
    // the rep (Chris, Dec 28): someone who stands 6 degrees back isn't faulted
    // for it. A forward stance is not held against them (base never below 0).
    leanBackPress: (x, r) => {
      const from = Math.max(r.restBefore, r.start - Math.round(0.5 * x.fps));
      const rack = range(from, r.start).map((i) => -x.c.torso[i]).filter(Number.isFinite);
      const base = rack.length ? Math.max(0, percentile(rack, 50)) : 0;
      const m = maxOver(range(r.start, r.arrive), (i) => -x.c.torso[i]);
      return m == null ? null : m - base;
    },
    wristAheadTop: (x, r) => x.c.fwd(x.p.wr[r.peak].x, r.peak),
    elbowTop: (x, r) => maxOver(range(r.arrive, r.leave), (i) => x.c.elbow[i]),
    wristAboveChinBottom: (x, r) => (x.p.mouth[r.restBefore].y - x.p.wr[r.restBefore].y) / x.ref.armLen * 100,
    dipTorsoTilt: (x, r) => maxOver(range(Math.max(r.restBefore, r.start - Math.round(0.8 * x.fps)), r.start), (i) => Math.abs(x.c.torso[i])),
    kneeDipBeforePress: (x, r) => {
      const m = minOver(range(Math.max(r.restBefore, r.start - Math.round(0.8 * x.fps)), r.arrive), (i) => x.c.knee[i]);
      return m == null ? null : x.c.restRef.knee - m;
    },

    // Vertical pull
    torsoSwing: (x, r) => {
      const mx = maxOver(range(r.start, r.end), (i) => x.c.torso[i]);
      const mn = minOver(range(r.start, r.end), (i) => x.c.torso[i]);
      return mx == null ? null : mx - mn;
    },
    wristAboveChinFar: (x, r) => (x.p.mouth[r.peak].y - x.p.wr[r.peak].y) / x.ref.armLen * 100,
    elbowStart: (x, r) => maxOver(range(r.restBefore, r.start), (i) => x.c.elbow[i]),
  };

  // Set-level metrics: one number for the whole set.
  const SET_METRICS = {
    bottomKneeSpread: (x, reps) => {
      const v = reps.map((r) => x.c.knee[r.peak]);
      return v.length ? Math.max(...v) - Math.min(...v) : null;
    },
  };

  /* ══════════════════════════════════════════
     3. RULES  (cue library → one cue per set)
     ══════════════════════════════════════════ */
  const NEAR_BAND = { s: 0.25, deg: 3, pct: 1.5, x: 0.1 };

  function fmt(v, unit) {
    if (v == null || !Number.isFinite(v)) return '—';
    switch (unit) {
      // Under a second, show hundredths so a flagged 0.57 s never reads as 0.6 s.
      case 's': return (v < 1 ? String(Math.round(v * 100) / 100) : v.toFixed(1)) + ' s';
      case 'deg': return Math.round(v) + '°';
      case 'pct': return Math.round(v) + '%';
      case 'x': return v.toFixed(1) + '×';
      default: return String(Math.round(v * 10) / 10);
    }
  }

  function statusOf(v, rule, bands) {
    if (v == null || !Number.isFinite(v)) return 'na';
    const band = (bands && bands[rule.unit] != null) ? bands[rule.unit] : (NEAR_BAND[rule.unit] || 0);
    if (rule.op === 'gt') return v > rule.trigger ? 'fault' : (v > rule.trigger - band ? 'near' : 'ok');
    return v < rule.trigger ? 'fault' : (v < rule.trigger + band ? 'near' : 'ok');
  }

  // Plain text for a check value. Signed "above" metrics read as above/below.
  function checkText(rule, v) {
    if (v == null || !Number.isFinite(v)) return '—';
    if (/Above/.test(rule.metric)) return fmt(Math.abs(v), rule.unit) + (Math.round(v) >= 0 ? ' above' : ' below');
    if (/ahead|Ahead/.test(rule.metric)) return fmt(Math.abs(v), rule.unit) + (Math.round(v) >= 0 ? ' ahead' : ' behind');
    return fmt(v, rule.unit);
  }

  function fill(tpl, vars) { return String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m)); }

  /** Copy the base rules and apply saved tuning: { ruleId: { trigger } , tracking: {...} } */
  function mergeRules(base, tuning) {
    const cfg = JSON.parse(JSON.stringify(base));
    if (!tuning) return cfg;
    if (tuning.tracking) Object.assign(cfg.tracking, tuning.tracking);
    if (tuning.flagging) Object.assign(cfg.flagging, tuning.flagging);
    if (tuning.timing) cfg.timing = Object.assign({}, cfg.timing, tuning.timing);
    for (const lift of Object.values(cfg.lifts).concat(Object.values(cfg.front || {}))) for (const r of lift.rules) {
      const o = tuning.rules && tuning.rules[r.id];
      if (o && Number.isFinite(o.trigger)) r.trigger = o.trigger;
      if (o && typeof o.off === 'boolean') r.off = o.off;
    }
    return cfg;
  }

  function rulesFor(cfg, liftId, variant) {
    const lift = cfg.lifts[liftId];
    return lift.rules.filter((r) => !r.off && (!r.variants || r.variants.includes(variant)));
  }

  /**
   * evaluate(ctx, cfg, { variant, prevFaultId }) → set result with one cue.
   * Cheap: re-run it whenever a trigger is tuned.
   */
  function evaluate(ctx, cfg, opts) {
    opts = opts || {};
    const liftCfg = cfg.lifts[ctx.liftId];
    const variant = opts.variant || (liftCfg.variants ? Object.keys(liftCfg.variants)[0] : null);
    const rules = rulesFor(cfg, ctx.liftId, variant);
    const margin = (cfg.scoring && cfg.scoring.nearBand) || NEAR_BAND;
    const penalty = (cfg.scoring && cfg.scoring.penalty) || { 1: 20, 2: 15, 3: 10, 4: 5 };
    const maxShaky = cfg.tracking.maxShakyShare;
    const M = cfg.messages;
    const x = Object.assign({}, ctx, { c: ctx.c, p: ctx.p });

    // Lowering / lifting time per rep.
    const reps = ctx.reps.map((r, k) => {
      const ecc = ctx.lift.farIs === 'eccentric' ? r.toFar : r.fromFar;
      const conc = ctx.lift.farIs === 'eccentric' ? r.fromFar : r.toFar;
      // A rep filmed mostly from the front or back is left out like a shaky one.
      const offView = (r.viewShare || 0) > 0.5;
      return Object.assign({}, r, { n: k + 1, ecc, conc, offView, shakyRep: r.shakyShare > maxShaky || offView });
    });
    const offViewCount = reps.filter((r) => r.offView).length;
    const good = reps.filter((r) => !r.shakyRep);
    x.minConc = good.length ? Math.min(...good.map((r) => r.conc)) : null;

    // Per-rep checks and scores.
    for (const r of reps) {
      r.checks = [];
      let score = 100;
      for (const rule of rules) {
        if (rule.scope !== 'rep') continue;
        const fn = METRICS[rule.metric];
        const v = fn ? fn(x, r) : null;
        const st = r.shakyRep ? 'na' : statusOf(v, rule, margin);
        r.checks.push({ id: rule.id, fault: rule.fault, tier: rule.tier, value: v, text: checkText(rule, v), status: st, coachReview: !!rule.coachReview });
        if (!rule.coachReview) {
          if (st === 'fault') score -= penalty[rule.tier] || 0;
          else if (st === 'near') score -= (penalty[rule.tier] || 0) / 2;
        }
      }
      r.score = r.shakyRep ? null : Math.max(0, Math.round(score));
      r.key = METRICS[ctx.lift.keyCol.metric] ? METRICS[ctx.lift.keyCol.metric](x, r) : null;
      r.keyText = fmt(r.key, ctx.lift.keyCol.unit);
    }

    // Set-level flags.
    const nGood = good.length;
    const need = Math.max(cfg.flagging.minReps, Math.ceil(nGood * cfg.flagging.minShare));
    const flags = [];
    rules.forEach((rule, order) => {
      let count = 0, worst = null, value = null;
      if (rule.scope === 'set') {
        const fn = SET_METRICS[rule.metric];
        value = fn ? fn(x, good) : null;
        const st = statusOf(value, rule, margin);
        if (st === 'fault') { count = nGood; worst = value; }
        flags.push({ rule, order, count, worst, value, status: st, flagged: st === 'fault' && nGood >= cfg.flagging.minReps });
        return;
      }
      const vals = [];
      for (const r of good) {
        const ch = r.checks.find((c) => c.id === rule.id);
        if (ch && ch.status === 'fault') { count++; vals.push(ch.value); }
      }
      if (vals.length) worst = rule.op === 'gt' ? Math.max(...vals) : Math.min(...vals);
      flags.push({ rule, order, count, worst, flagged: count >= need && nGood >= cfg.flagging.minReps });
    });
    for (const f of flags) {
      const trig = f.rule.trigger;
      f.over = f.worst == null ? 0 : (f.rule.op === 'gt' ? f.worst - trig : trig - f.worst) / (NEAR_BAND[f.rule.unit] || 1);
    }

    const scored = reps.map((r) => r.score).filter((s) => s != null);
    const result = {
      lift: ctx.liftId, variant, n: reps.length, nGood, reps, flags,
      tracking: { shakyShare: ctx.shakyShare, visAvailable: ctx.visAvailable, side: ctx.side, facing: ctx.facing },
      offViewCount,
      viewNote: offViewCount ? fill(cfg.messages.viewLeftOut || '{k} rep(s) were left out.', { k: offViewCount }) : null,
      setScore: scored.length ? Math.round(scored.reduce((a, b) => a + b, 0) / scored.length) : null,
      keyCol: ctx.lift.keyCol,
    };

    // Decide what the client sees.
    const vars = { n: nGood };
    // A press filmed lying or on an incline bench reads as a huge lean back.
    // Standing-press cues don't apply, so give none (Chris's bench clips, Dec 28).
    if (ctx.liftId === 'ohp' && M.lying) {
      const lean = [];
      for (const r of reps) for (let i = r.start; i <= r.end; i++) if (Number.isFinite(ctx.c.torso[i])) lean.push(-ctx.c.torso[i]);
      if (lean.length && percentile(lean, 50) > 35) {
        result.setScore = null;
        for (const r of reps) r.score = null; // no per-rep scores for a lift we don't review
        return Object.assign(result, { type: 'lying', cue: null, why: M.lying, next: M.lyingNext, viewNote: null });
      }
    }
    // A front-view clip can find no reps at all (an RDL's hip bend barely shows
    // from the front). Say it was filmed from the front, not that no reps were done.
    const frontShare = ctx.offView.length ? ctx.offView.filter(Boolean).length / ctx.offView.length : 0;
    if (nGood < cfg.flagging.minReps && ((offViewCount && offViewCount * 2 >= reps.length) || (!reps.length && frontShare > 0.5))) {
      result.setScore = null;
      return Object.assign(result, { type: 'view', cue: null, why: M.view, next: (ctx.liftId === 'ohp' && M.viewNextPress) || M.viewNext, viewNote: null });
    }
    // A set gets no cue for shaky tracking only when too few side-view reps
    // tracked well. Otherwise the clean reps are scored and the rest left out,
    // so footage before, between or after the set can't sink a good set.
    const shakyLeftOut = reps.filter((r) => r.shakyRep && !r.offView).length;
    if (shakyLeftOut) result.trackNote = fill(M.shakyLeftOut || '{k} rep(s) were left out.', { k: shakyLeftOut });
    if (nGood < cfg.flagging.minReps && (shakyLeftOut || ctx.shakyShare > maxShaky)) {
      result.setScore = null;
      result.trackNote = null;
      return Object.assign(result, { type: 'shaky', cue: null, why: fill(M.shaky, { share: Math.round(ctx.shakyShare * 100) }), next: M.shakyNext });
    }
    if (nGood < cfg.flagging.minReps) {
      result.setScore = null;
      return Object.assign(result, { type: 'tooFew', cue: null, why: fill(M.tooFew, { n: nGood }), next: M.tooFewNext });
    }
    const coach = flags.find((f) => f.flagged && f.rule.coachReview);
    if (coach) {
      return Object.assign(result, { type: 'coach', cue: null, why: M.coachReview, next: coach.rule.next, faultId: coach.rule.id });
    }

    const cands = flags.filter((f) => f.flagged && !f.rule.coachReview);
    if (!cands.length) {
      return Object.assign(result, { type: 'clean', cue: M.clean, why: fill(M.cleanWhy, vars), next: M.cleanNext });
    }
    cands.sort((a, b) => a.rule.tier - b.rule.tier || b.count - a.count || b.over - a.over || a.order - b.order);
    let pick = cands[0], kept = false;
    if (opts.prevFaultId) {
      const prev = cands.find((f) => f.rule.id === opts.prevFaultId);
      if (prev && !cands.some((f) => f.rule.tier < prev.rule.tier)) { pick = prev; kept = prev !== cands[0]; }
    }
    const rule = pick.rule;
    const why = fill(rule.why, { count: pick.count, n: nGood, worst: fmt(pick.worst, rule.unit), trigger: fmt(rule.trigger, rule.unit) });
    // A second cue under the main one (Chris, Dec 28: "both cues"), from the
    // next flagged fault, so a depth cue doesn't hide a tempo cue.
    const nextUp = cands.find((f) => f !== pick && !f.rule.draft);
    const second = nextUp ? {
      cue: nextUp.rule.cue, faultId: nextUp.rule.id,
      why: fill(nextUp.rule.why, { count: nextUp.count, n: nGood, worst: fmt(nextUp.worst, nextUp.rule.unit), trigger: fmt(nextUp.rule.trigger, nextUp.rule.unit) }),
    } : null;
    const loadCfg = cfg.loadDrop || {};
    const heavyFault = cands.find((f) => (loadCfg.tiers || [1, 2]).includes(f.rule.tier) && f.count > nGood * (loadCfg.overShare || 0.5));
    return Object.assign(result, {
      type: 'cue', cue: rule.cue, why, next: rule.next, second, faultId: rule.id, fault: rule.fault, tier: rule.tier,
      draft: !!rule.draft, kept, keptNote: kept ? M.sameCue : null,
      loadNote: heavyFault && (variant !== 'bodyweight') && variant !== 'unspecified' ? loadCfg.text : null,
      others: cands.filter((f) => f !== pick).map((f) => f.rule.fault),
    });
  }

  /** Values for the live panel at frame i. */
  function frameInfo(ctx, i) {
    return {
      knee: ctx.c.knee[i], hip: ctx.c.hipAng[i], elbow: ctx.c.elbow[i], torso: ctx.c.torso[i],
      phase: ctx.phase[i], rep: ctx.repOf[i], shaky: ctx.shaky[i],
    };
  }

  /** Convenience: pose → result in one call. */
  function analyze(pose, liftId, cfg, opts) {
    const ctx = buildContext(pose, liftId, cfg);
    return { ctx, result: evaluate(ctx, cfg, opts) };
  }

  const api = { LIFTS, METRICS, SET_METRICS, IDX, buildContext, findReps, evaluate, analyze, mergeRules, frameInfo, fmt, angleAt, percentile };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StratifyAnalysis = api;
})(typeof window !== 'undefined' ? window : globalThis);
