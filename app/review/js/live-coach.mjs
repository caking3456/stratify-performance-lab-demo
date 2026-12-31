/**
 * live-coach.mjs — live squat cues while recording.
 *
 * Frames sampled from the camera preview are kept in a buffer. Each time the
 * live counter finishes a rep, the same set-review engine and the same tuned
 * cue library run over the buffer, so a live cue always matches what the
 * after-set review would say.
 *
 * A cue fires only when the same fault shows on 2 reps in a row, and only on
 * reps filmed from the side with the whole body in frame. "Better" follows
 * when the next rep clears the cued fault.
 */
import { squatCounter } from './squats.mjs';
import { framing } from './framing.mjs';
import { frontAnalyze } from './front-checks.mjs';

const VIEW_WIDTH = 0.35;   // same side-view cutoff as the engine (cue-rules tracking.maxViewWidth)
const FRAMED_SHARE = 0.7;  // share of a rep's frames that must be side-on and in frame
const REPEAT_EVERY = 3;    // a fault that stays gets its cue again every 3 reps

export function sideOn(lm) {
  if (!lm || !lm[11] || !lm[12] || !lm[23] || !lm[24]) return false;
  const sw = Math.abs(lm[11][0] - lm[12][0]), hw = Math.abs(lm[23][0] - lm[24][0]);
  const tl = Math.hypot((lm[11][0] + lm[12][0] - lm[23][0] - lm[24][0]) / 2, (lm[11][1] + lm[12][1] - lm[23][1] - lm[24][1]) / 2);
  return tl > 0 && (sw + hw) / 2 / tl <= VIEW_WIDTH;
}

/**
 * The decision part, separate from the camera so it can be tested.
 * A: the analysis engine, cfg: merged cue rules (tuning applied), variant: lift variant.
 * width/height: the sampled frame size (for angle math in pixels).
 */
export function createCueTracker(A, cfg, { lift = 'squat', variant, width = 480, height = 854 } = {}) {
  const frames = [];
  const done = [];   // [startTime, endTime] of reps already judged
  const streak = {};
  let active = null, activeSince = 0;
  const order = cfg.lifts[lift].rules.map((r) => r.id);
  const byId = Object.fromEntries(cfg.lifts[lift].rules.map((r) => [r.id, r]));

  function add(t, lm) {
    // 'closer' is a standing-size check: at the bottom of a squat the body is shorter
    // on screen, so it counts as framed here.
    const code = lm ? framing(lm, lift) : 'empty';
    frames.push({ t, lm: lm || null, ok: !!lm && sideOn(lm) && (code === 'ready' || code === 'closer') });
  }

  /** Call after the live counter finishes a rep. Returns events: {type:'cue'|'better'|'paused', ...}. */
  function afterRep() {
    const events = [];
    if (frames.length < 10) return events;
    const t0 = frames[0].t, t1 = frames[frames.length - 1].t;
    const fps = (frames.length - 1) / Math.max(0.001, t1 - t0);
    const pose = { fps, width, height, frames: frames.map((f) => ({ t: f.t - t0, lm: f.lm })) };
    let result;
    try {
      const ctx = A.buildContext(pose, lift, cfg);
      result = A.evaluate(ctx, cfg, { variant });
    } catch (e) { return events; }
    for (const rep of result.reps) {
      // Rep edges can move a frame or two as the buffer grows: match by overlap in time.
      const a = frames[rep.start].t, b = frames[rep.end].t;
      if (rep.end >= frames.length - 1) continue;
      if (done.some(([x, y]) => Math.min(b, y) - Math.max(a, x) > 0.5 * Math.min(b - a, y - x))) continue;
      done.push([a, b]);
      const repFrames = frames.slice(rep.start, rep.end + 1);
      const framed = repFrames.filter((f) => f.ok).length / Math.max(1, repFrames.length);
      if (rep.shakyRep || framed < FRAMED_SHARE) {
        events.push({ type: 'paused', rep: rep.n });
        continue;
      }
      const faults = rep.checks.filter((c) => c.status === 'fault' && !c.coachReview).map((c) => c.id);
      if (active && !faults.includes(active)) {
        events.push({ type: 'better', rep: rep.n, faultId: active });
        active = null;
      }
      for (const id of order) streak[id] = faults.includes(id) ? (streak[id] || 0) + 1 : 0;
      const cand = order
        .filter((id) => streak[id] >= 2 && byId[id].cue)
        .sort((a, b) => byId[a].tier - byId[b].tier || order.indexOf(a) - order.indexOf(b))[0];
      if (!cand) continue;
      if (cand !== active) {
        active = cand; activeSince = streak[cand];
        events.push({ type: 'cue', rep: rep.n, faultId: cand, cue: byId[cand].cue });
      } else if ((streak[cand] - activeSince) % REPEAT_EVERY === 0 && streak[cand] > activeSince) {
        events.push({ type: 'cue', rep: rep.n, faultId: cand, cue: byId[cand].cue, repeat: true });
      }
    }
    return events;
  }

  return { add, afterRep, frames };
}

/**
 * Front view: the same front checks as the after-set review (knees, balance,
 * lowering speed), run after each counted rep. A cue fires when the same fault
 * shows on 2 reps in a row, naming the knee from the latest rep; "Better" follows
 * when the next rep clears it.
 */
export function createFrontCueTracker(cfg) {
  const frames = [];
  const streak = {};
  let active = null, activeSince = 0, lastN = 0;
  const rules = cfg.front.squat.rules.filter((r) => !r.off);
  const byId = Object.fromEntries(rules.map((r) => [r.id, r]));
  const order = rules.map((r) => r.id);
  function add(t, lm) { frames.push({ t, lm: lm || null }); }
  function afterRep() {
    const events = [];
    if (frames.length < 10) return events;
    let result;
    try { result = frontAnalyze({ fps: 15, frames }, cfg); } catch (e) { return events; }
    for (const rep of result.reps) {
      if (rep.n <= lastN) continue;
      lastN = rep.n;
      if (rep.leftOut) { events.push({ type: 'paused', rep: rep.n }); continue; }
      const faults = rep.checks.filter((c) => c.status === 'fault').map((c) => c.id);
      if (active && !faults.includes(active)) {
        events.push({ type: 'better', rep: rep.n, faultId: active });
        active = null;
      }
      for (const id of order) streak[id] = faults.includes(id) ? (streak[id] || 0) + 1 : 0;
      const cand = order.filter((id) => streak[id] >= 2).sort((a, b) => byId[a].tier - byId[b].tier)[0];
      if (!cand) continue;
      const rule = byId[cand];
      const cue = cand === 'front.kneesIn' && rule.cueBySide && rep.caveSide ? rule.cueBySide[rep.caveSide] : rule.cue;
      if (cand !== active) {
        active = cand; activeSince = streak[cand];
        events.push({ type: 'cue', rep: rep.n, faultId: cand, cue, side: rep.caveSide || null });
      } else if ((streak[cand] - activeSince) % REPEAT_EVERY === 0 && streak[cand] > activeSince) {
        events.push({ type: 'cue', rep: rep.n, faultId: cand, cue, side: rep.caveSide || null, repeat: true });
      }
    }
    return events;
  }
  return { add, afterRep, frames };
}

/**
 * Camera loop: samples the preview up to 15 times a second, counts reps and
 * reports cues. Drops late frames instead of queueing work on slower phones.
 * Returns a stop function.
 */
export function liveCoach(video, makeSampler, { A, cfg, variant, front = false, onCount, onEvent, onPose, unavailable }) {
  let stopped = false, timer, last = -1;
  const sample = makeSampler();
  const track = squatCounter(front);
  let tracker = null, start = null, pendingUntil = -1;
  async function poll() {
    const began = Date.now();
    try {
      const time = video.currentTime;
      if (time !== last && video.readyState >= 2) {
        last = time;
        const points = await sample(video, () => !stopped);
        if (stopped) return;
        if (!tracker) {
          const w = video.videoWidth || 480, h = video.videoHeight || 854, s = Math.min(1, 480 / Math.max(w, h));
          tracker = front ? createFrontCueTracker(cfg)
            : createCueTracker(A, cfg, { variant, width: Math.round(w * s), height: Math.round(h * s) });
          start = time;
        }
        onPose?.(points);
        tracker.add(time - start, points);
        // Count reps from the chosen view only, so a turn to the other view doesn't add reps.
        const inView = points && (front ? !sideOn(points) : sideOn(points));
        const rep = track(inView ? points : null, time);
        if (rep) { onCount(rep.n); pendingUntil = time + 1.5; }
        // The engine closes a rep once the lifter has settled at the top, a few
        // frames after the live count. Keep checking briefly so the cue isn't a rep late.
        if (time <= pendingUntil) for (const e of tracker.afterRep()) onEvent(e);
      }
      // Aim for 15 frames a second; a slower phone just gets fewer frames.
      if (!stopped) timer = setTimeout(poll, Math.max(0, 66 - (Date.now() - began)));
    } catch (e) { if (!stopped) unavailable(); }
  }
  poll();
  return () => { stopped = true; clearTimeout(timer); };
}
