// Front-view squat checks. Run: node tests/front-checks.test.mjs
// Drawn front-facing figures only, never a person's pose data.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { frontAnalyze } from '../app/review/js/front-checks.mjs';
const require = createRequire(import.meta.url);
const A = require('../app/review/js/analysis.js');
const RULES = require('../app/review/js/cue-rules.js');
const cfg = A.mergeRules(RULES, {});

// depth 0 = standing, 1 = bottom. kneeIn: how far each knee moves toward the middle at the bottom.
function frame(depth, { kneeIn = 0, shift = 0, facing = true, only } = {}) {
  const lm = Array.from({ length: 33 }, () => [0.5, 0.3, 0, 1]);
  const side = (left, right, y) => { const [l, r] = facing ? [left, right] : [right, left]; return [[l, y], [r, y]]; };
  const out = 0.04 * depth - kneeIn * depth, s = shift * depth * 0.12;
  const put = (i, [x, y]) => { lm[i] = [x, y, 0, 1]; };
  // Facing the camera, the lifter's left side (odd landmarks) shows on the right of the image.
  side(0.58 + s, 0.42 + s, 0.35 + depth * 0.2).forEach((p, k) => put(11 + k, p));
  side(0.56 + s, 0.44 + s, 0.46 + depth * 0.22).forEach((p, k) => put(23 + k, p));
  const wide = 0.04 * depth, outL = only === 'right' ? wide : out, outR = only === 'left' ? wide : out;
  side(0.56 + outL, 0.44 - outR, 0.69).forEach((p, k) => put(25 + k, p));
  side(0.56, 0.44, 0.9).forEach((p, k) => put(27 + k, p));
  return lm;
}
function set(downSeconds, opts, reps = 4) {
  const fps = 30, frames = [];
  let t = 0;
  const push = (d) => { frames.push({ t, lm: frame(d, opts) }); t += 1 / fps; };
  for (let i = 0; i < 60; i++) push(0);
  for (let r = 0; r < reps; r++) {
    for (let i = 0; i < downSeconds * fps; i++) push(i / (downSeconds * fps));
    for (let i = 0; i < 6; i++) push(1);
    for (let i = 0; i < 0.8 * fps; i++) push(1 - i / (0.8 * fps));
    for (let i = 0; i < 15; i++) push(0);
  }
  return { fps, width: 480, height: 854, frames };
}

let r = frontAnalyze(set(1.5), cfg);
assert.equal(r.reps.length, 4);
assert.equal(r.verdict, 'clean');
assert.ok(r.reps.every((x) => x.kneeRatio > 1.2 && x.shift < 0.05));
console.log('Clean front set reads clean: passed.');

r = frontAnalyze(set(0.4), cfg);
assert.equal(r.faultId, 'front.fastDown');
assert.equal(r.cue, 'Slow the way down.');
console.log('Fast lowering from the front gets the tempo cue: passed.');

r = frontAnalyze(set(0.4, { kneeIn: 0.08 }), cfg);
assert.equal(r.faultId, 'front.kneesIn', 'knees outrank tempo');
assert.match(r.why, /4 of 4 reps/);
assert.equal(r.cue, 'Push both knees out over your toes.');
console.log('Knees caving in gets the knee cue, ahead of tempo: passed.');

for (const only of ['left', 'right']) {
  r = frontAnalyze(set(1.5, { kneeIn: 0.16, only }), cfg);
  assert.equal(r.faultId, 'front.kneesIn');
  assert.ok(r.reps.every((x) => x.caveSide === only), only);
  assert.equal(r.cue, `Push your ${only} knee out over your toes.`);
}
console.log('One knee caving in names that knee: passed.');

r = frontAnalyze(set(1.5, { shift: 2 }), cfg);
assert.equal(r.faultId, 'front.shift');
console.log('Hips drifting to one side gets the balance cue: passed.');

r = frontAnalyze(set(1.5, { kneeIn: 0.08, facing: false }), cfg);
assert.notEqual(r.faultId, 'front.kneesIn');
assert.ok(r.reps.every((x) => x.checks.find((c) => c.id === 'front.kneesIn').status === 'skip'));
console.log('Filmed from behind: knee check skipped: passed.');

const tuned = A.mergeRules(RULES, { rules: { 'front.kneesIn': { trigger: 0.3 } } });
assert.notEqual(frontAnalyze(set(1.5, { kneeIn: 0.08 }), tuned).faultId, 'front.kneesIn');
console.log('Front triggers follow coach tuning: passed.');
