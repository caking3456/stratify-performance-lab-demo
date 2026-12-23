// Live cue tests. Run: node tests/live-coach.test.mjs
// Uses drawn sample figures (app/review/js/sample.js), never a person's pose data.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createCueTracker, sideOn } from '../app/review/js/live-coach.mjs';
import { squatCounter } from '../app/review/js/squats.mjs';
const require = createRequire(import.meta.url);
const A = require('../app/review/js/analysis.js');
const S = require('../app/review/js/sample.js');
const RULES = require('../app/review/js/cue-rules.js');
const cfg = A.mergeRules(RULES, {});
const fast = { toFar: 0.6, hold: 0.1, fromFar: 1, bottomKnee: 45 };
const slow = { toFar: 2.2, hold: 0.2, fromFar: 1, bottomKnee: 45 };

// Feed a set the way the camera loop does: about 15 frames a second, the side-on
// counter, then a short re-check window after each count.
function run(pose, mapLm = (lm) => lm) {
  const tr = createCueTracker(A, cfg, { width: pose.width, height: pose.height });
  const count = squatCounter(false);
  const step = Math.max(1, Math.round(pose.fps / 15));
  const events = []; let counts = 0, until = -1;
  for (let i = 0; i < pose.frames.length; i += step) {
    const f = pose.frames[i], lm = f.lm && mapLm(f.lm, f.t);
    tr.add(f.t, lm);
    if (count(lm && sideOn(lm) ? lm : null, f.t)) { counts++; until = f.t + 1.5; }
    if (f.t <= until) events.push(...tr.afterRep());
  }
  return { counts, events };
}

{
  // One fast rep is not enough; the cue waits for the same fault on 2 reps in a row.
  const { counts, events } = run(S.squat({ reps: [fast, slow, fast, fast, slow] }));
  assert.equal(counts, 5);
  const cues = events.filter((e) => e.type === 'cue');
  assert.equal(cues.length, 1);
  assert.equal(cues[0].cue, cfg.lifts.squat.rules.find((r) => r.id === 'squat.fastDown').cue);
  assert.equal(cues[0].rep, 4);
  assert.deepEqual(events.filter((e) => e.type === 'better').map((e) => e.rep), [5]);
  console.log('Cue after 2 faulty reps in a row, then "Better" on the next clean rep: passed.');
}
{
  // A set filmed from the front gets no count and no cue.
  const front = (lm) => lm.map((l, i) => [i === 11 || i === 23 ? l[0] - 0.12 : i === 12 || i === 24 ? l[0] + 0.12 : l[0], l[1], l[2], l[3]]);
  const { counts, events } = run(S.squat({ reps: [fast, fast, fast] }), front);
  assert.equal(counts, 0);
  assert.equal(events.filter((e) => e.type === 'cue').length, 0);
  console.log('Front view: no live count and no cue: passed.');
}
{
  // A clean set stays quiet.
  const { counts, events } = run(S.PRESETS.squatFixed());
  assert.equal(counts, 5);
  assert.equal(events.filter((e) => e.type === 'cue').length, 0);
  console.log('Clean set: no cue: passed.');
}

// Front view, live: the knee cue waits for 2 reps in a row, names the knee, then "Better".
{
  const { createFrontCueTracker } = await import('../app/review/js/live-coach.mjs');
  function frontFrame(depth, only) {
    const lm = Array.from({ length: 33 }, () => [0.5, 0.3, 0, 1]);
    const put = (i, x, y) => { lm[i] = [x, y, 0, 1]; };
    const wide = 0.04 * depth, cave = only ? (0.04 - 0.16) * depth : wide;
    // Facing the camera: the lifter's left side (odd landmarks) shows on the right of the image.
    put(11, 0.58, 0.35 + depth * 0.2); put(12, 0.42, 0.35 + depth * 0.2);
    put(23, 0.56, 0.46 + depth * 0.22); put(24, 0.44, 0.46 + depth * 0.22);
    put(25, 0.56 + (only === 'left' ? cave : wide), 0.69); put(26, 0.44 - (only === 'right' ? cave : wide), 0.69);
    put(27, 0.56, 0.9); put(28, 0.44, 0.9);
    return lm;
  }
  const plan = [null, 'right', 'right', null];
  const tr = createFrontCueTracker(cfg);
  const count = squatCounter(true);
  const events = []; let t = 0, until = -1, counts = 0;
  const push = (d, only) => {
    const lm = frontFrame(d, only);
    tr.add(t, lm);
    if (count(lm, t)) { counts++; until = t + 1.5; }
    if (t <= until) events.push(...tr.afterRep());
    t += 1 / 15;
  };
  for (let i = 0; i < 30; i++) push(0);
  for (const only of plan) {
    for (let i = 0; i < 22; i++) push(i / 22, only);
    for (let i = 0; i < 3; i++) push(1, only);
    for (let i = 0; i < 12; i++) push(1 - i / 12, only);
    for (let i = 0; i < 8; i++) push(0);
  }
  assert.equal(counts, 4);
  const cue = events.find((e) => e.type === 'cue');
  assert.equal(cue.rep, 3);
  assert.equal(cue.cue, 'Push your right knee out over your toes.');
  assert.equal(cue.side, 'right');
  assert.deepEqual(events.filter((e) => e.type === 'better').map((e) => e.rep), [4]);
  console.log('Front view live: knee cue on the 2nd caved rep, names the knee, then "Better": passed.');
}
