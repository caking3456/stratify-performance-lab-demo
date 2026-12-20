/**
 * Engine tests for Stratify set review. Run: node tests/analysis.test.js
 * Uses drawn sample figures (app/review/js/sample.js), not real clips,
 * so these check the counting and rule logic, not the pose model.
 */
'use strict';
const assert = require('assert');
const path = require('path');
const A = require(path.join(__dirname, '../app/review/js/analysis.js'));
const S = require(path.join(__dirname, '../app/review/js/sample.js'));
const RULES = require(path.join(__dirname, '../app/review/js/cue-rules.js'));

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { console.log('FAIL ' + name + '\n     ' + e.message); process.exitCode = 1; }
}
const five = (r) => [1, 2, 3, 4, 5].map(() => Object.assign({}, r));
const slowSquat = (r) => Object.assign({ toFar: 2, hold: 0.2, fromFar: 1, bottomKnee: 45 }, r);
const mirror = (pose) => Object.assign({}, pose, { frames: pose.frames.map((f) => ({ t: f.t, lm: f.lm && f.lm.map((l) => [1 - l[0], l[1], l[2], l[3]]) })) });

test('counts 5 squat reps and times the lowering', () => {
  const { result } = A.analyze(S.PRESETS.squatFault(), 'squat', RULES);
  assert.strictEqual(result.n, 5);
  for (const r of result.reps) assert.ok(r.ecc > 0.3 && r.ecc < 0.8, 'ecc ' + r.ecc);
});

test('fast lowering gets the tempo cue', () => {
  const { result } = A.analyze(S.PRESETS.squatFault(), 'squat', RULES);
  assert.strictEqual(result.type, 'cue');
  assert.strictEqual(result.faultId, 'squat.fastDown');
});

test('fixed set reads clean with a full score', () => {
  const { result } = A.analyze(S.PRESETS.squatFixed(), 'squat', RULES);
  assert.strictEqual(result.type, 'clean');
  assert.ok(result.setScore >= 90, 'score ' + result.setScore);
});

test('depth (range) outranks tempo', () => {
  const pose = S.squat({ reps: five({ toFar: 0.6, hold: 0.1, fromFar: 1, bottomKnee: 95 }) });
  const { result } = A.analyze(pose, 'squat', RULES);
  assert.strictEqual(result.faultId, 'squat.depth');
  assert.ok(result.others.includes('Drops too fast'));
});

test('heel rise (control) outranks depth', () => {
  const { result } = A.analyze(S.squat({ reps: five(slowSquat({ heelLift: 40 })) }), 'squat', RULES, {variant:'back'});
  assert.strictEqual(result.faultId, 'squat.heels');
  assert.ok(result.loadNote, 'load note on a control fault in most reps');
});

test('Squat: bodyweight and goblet omit back-squat-only shoulder proxy', () => {
  const pose=S.squat({reps:five(slowSquat({heelLift:40}))});
  const body=A.analyze(pose,'squat',RULES,{variant:'bodyweight'}).result;
  const goblet=A.analyze(pose,'squat',RULES,{variant:'goblet'}).result;
  assert.ok(!body.reps[0].checks.some(c=>c.id==='squat.barForward'));
  assert.ok(!goblet.reps[0].checks.some(c=>c.id==='squat.barForward'));
  assert.equal(body.loadNote,null);
  assert.ok(goblet.loadNote && !/bar\b/.test(goblet.loadNote));
});

test('works the same when the lifter faces left', () => {
  const { result } = A.analyze(mirror(S.PRESETS.squatFault()), 'squat', RULES);
  assert.strictEqual(result.n, 5);
  assert.strictEqual(result.faultId, 'squat.fastDown');
});

test('shaky tracking gives no cue and no score', () => {
  const pose = S.PRESETS.squatFault();
  pose.frames.forEach((f, i) => { if (i % 3 === 0) f.lm[25][3] = 0.2; });
  const { result } = A.analyze(pose, 'squat', RULES);
  assert.strictEqual(result.type, 'shaky');
  assert.strictEqual(result.cue, null);
  assert.strictEqual(result.setScore, null);
});

test('pose data without visibility scores still works', () => {
  const pose = S.PRESETS.squatFault();
  pose.frames.forEach((f) => f.lm.forEach((l) => { l[3] = 0; }));
  const { result } = A.analyze(pose, 'squat', RULES);
  assert.strictEqual(result.n, 5);
  assert.strictEqual(result.faultId, 'squat.fastDown');
});

test('one rep is too few for a cue', () => {
  const { result } = A.analyze(S.squat({ reps: [slowSquat({ toFar: 0.5 })] }), 'squat', RULES);
  assert.strictEqual(result.type, 'tooFew');
});

test('a fault in only one of five reps is not flagged', () => {
  const reps = five(slowSquat({})); reps[2] = slowSquat({ toFar: 0.5 });
  const { result } = A.analyze(S.squat({ reps }), 'squat', RULES);
  assert.strictEqual(result.type, 'clean');
  assert.strictEqual(result.reps[2].checks.find((c) => c.id === 'squat.fastDown').status, 'fault');
});

test('keeps last set\'s cue unless a higher-tier fault shows up', () => {
  const pose = S.squat({ reps: five({ toFar: 0.6, hold: 0.1, fromFar: 1, bottomKnee: 95 }) });
  const { ctx } = A.analyze(pose, 'squat', RULES);
  const same = A.evaluate(ctx, RULES, { prevFaultId: 'squat.fastDown' });
  assert.strictEqual(same.faultId, 'squat.depth', 'tier 2 beats a tier 3 carry-over');
  const pose2 = S.squat({ reps: five({ toFar: 0.6, hold: 0.1, fromFar: 1, bottomKnee: 45, heelLift: 40 }) });
  const r2 = A.analyze(pose2, 'squat', RULES, { prevFaultId: 'squat.heels' }).result;
  assert.strictEqual(r2.faultId, 'squat.heels');
});

test('tuning a trigger changes the result without re-tracking', () => {
  const { ctx } = A.analyze(S.PRESETS.squatFault(), 'squat', RULES);
  const tuned = A.mergeRules(RULES, { rules: { 'squat.fastDown': { trigger: 0.4 } } });
  assert.strictEqual(A.evaluate(ctx, tuned).type, 'clean');
  const off = A.mergeRules(RULES, { rules: { 'squat.fastDown': { off: true } } });
  assert.strictEqual(A.evaluate(ctx, off).type, 'clean');
  assert.strictEqual(RULES.lifts.squat.rules.find((r) => r.id === 'squat.fastDown').trigger, 1.0, 'base rules untouched');
});

test('RDL: clean hinge passes, knee-heavy hinge is flagged', () => {
  assert.strictEqual(A.analyze(S.rdl({ reps: five({ toFar: 2, hold: 0.2, fromFar: 1 }) }), 'rdl', RULES).result.type, 'clean');
  const bad = A.analyze(S.rdl({ reps: five({ toFar: 2, hold: 0.2, fromFar: 1, kneeBend: 70 }) }), 'rdl', RULES).result;
  assert.ok(bad.flags.some((f) => f.flagged && f.rule.id === 'rdl.squatting'));
});

test('Press: clean set passes, lean-back gets the lean cue', () => {
  const ok = A.analyze(S.ohp({ reps: five({ toFar: 1, hold: 0.3, fromFar: 2 }) }), 'ohp', RULES, { variant: 'strict' }).result;
  assert.strictEqual(ok.type, 'clean');
  const lean = A.analyze(S.ohp({ reps: five({ toFar: 1, hold: 0.3, fromFar: 2, leanBack: 18 }) }), 'ohp', RULES, { variant: 'strict' }).result;
  assert.strictEqual(lean.faultId, 'ohp.leanBack');
});

// Simulated press footage with dumbbells hanging before and after the set.
// The fixture contains only synthetic joints, never a person's pose data.
function pressWithSetup(reps) {
  const pose = S.ohp({reps, noise: 0});
  const rack = pose.frames[0].lm;
  function setupFrame(u) {
    const lm = rack.map(p => p.slice());
    for (const [sh,el,wr] of [[11,13,15],[12,14,16]]) {
      const downEl = [lm[sh][0], lm[sh][1] + 160/pose.height];
      const downWr = [lm[sh][0], lm[sh][1] + 320/pose.height];
      for (const [i, down] of [[el,downEl],[wr,downWr]]) {
        lm[i][0] += (down[0] - lm[i][0]) * u;
        lm[i][1] += (down[1] - lm[i][1]) * u;
      }
    }
    return {lm};
  }
  const prep = Array.from({length:90},(_,i)=>setupFrame(i<60?1:(89-i)/29));
  const after = Array.from({length:90},(_,i)=>setupFrame(Math.min(1,i/29)));
  return {...pose, frames:[...prep,...pose.frames,...after].map((f,i)=>({...f,t:i/pose.fps}))};
}
test('Press: rack window excludes arms-down setup and cooldown, counts five fast reps', () => {
  const pose = pressWithSetup(five({toFar:0.6,hold:0.12,fromFar:0.6,rest:0.05}));
  const {ctx,result} = A.analyze(pose,'ohp',RULES,{variant:'strict'});
  assert.strictEqual(result.n,5);
  assert.ok(ctx.activeWindow.first > 60);
  assert.ok(ctx.activeWindow.last < pose.frames.length-60);
  assert.strictEqual(ctx.phase[0],'Outside set');
  assert.strictEqual(ctx.phase.at(-1),'Outside set');
  for (const rep of result.reps) {
    assert.ok(rep.conc < 1 && rep.ecc < 1 && rep.hold < 0.5);
  }
});
test('Press: setup and lowering without pressing do not produce a rep', () => {
  const {result} = A.analyze(pressWithSetup([]),'ohp',RULES,{variant:'strict'});
  assert.strictEqual(result.n,0);
  assert.strictEqual(result.setScore,null);
});
test('Press: a cutoff at the top is excluded rather than counted as a full rep', () => {
  const pose = S.ohp({reps:five({toFar:1,hold:0.3,fromFar:1,rest:0.2})});
  pose.frames = pose.frames.slice(0, Math.round((2+4*2.5+1.12)*pose.fps));
  const {result} = A.analyze(pose,'ohp',RULES);
  assert.strictEqual(result.n,4);
});
test('Pulldown: clean set passes, swing gets the swing cue', () => {
  assert.strictEqual(A.analyze(S.pulldown({ reps: five({ toFar: 1, hold: 0.3, fromFar: 2 }) }), 'pulldown', RULES).result.type, 'clean');
  const sw = A.analyze(S.pulldown({ reps: five({ toFar: 1, hold: 0.3, fromFar: 2, swing: 25 }) }), 'pulldown', RULES).result;
  assert.strictEqual(sw.faultId, 'pulldown.swing');
});

test('every cue is 12 words or fewer and no copy names pain, force or muscles', () => {
  const banned = /\b(watts?|force|newtons?|activation|injur\w*|perfect)\b/i;
  for (const lift of Object.values(RULES.lifts)) for (const r of lift.rules) {
    assert.ok(r.cue.split(/\s+/).length <= 12, r.id + ' cue too long');
    for (const k of ['cue', 'next', 'why', 'fault']) assert.ok(!banned.test(r[k]), r.id + ' ' + k);
  }
});


// Spread shoulders and hips apart, as a front or back camera would see them.
const frontView = (pose, from = 0) => Object.assign({}, pose, { frames: pose.frames.map((f, i) => ({ t: f.t, lm: f.lm && (i < from ? f.lm : f.lm.map((l, j) => {
  const d = { 11: -0.12, 12: 0.12, 23: -0.09, 24: 0.09 }[j];
  return d == null ? l : [l[0] + d, l[1], l[2], l[3]];
})) })) });

test('side-view sample passes the view check', () => {
  const { result } = A.analyze(S.PRESETS.squatFault(), 'squat', RULES);
  assert.strictEqual(result.offViewCount, 0);
  assert.notStrictEqual(result.type, 'view');
});

test('front or back view gives no cue and no score', () => {
  const { result } = A.analyze(frontView(S.PRESETS.squatFault()), 'squat', RULES);
  assert.strictEqual(result.type, 'view');
  assert.strictEqual(result.cue, null);
  assert.strictEqual(result.setScore, null);
});

test('reps after a turn to the front are left out', () => {
  const pose = S.PRESETS.squatFault();
  const { ctx } = A.analyze(pose, 'squat', RULES);
  const last = ctx.reps[ctx.reps.length - 1];
  const { result } = A.analyze(frontView(pose, last.start), 'squat', RULES);
  assert.strictEqual(result.offViewCount, 1);
  assert.ok(result.reps[result.reps.length - 1].offView);
  assert.strictEqual(result.nGood, result.n - 1);
  assert.ok(/left out/.test(result.viewNote));
});

console.log('\n' + passed + ' passed' + (process.exitCode ? ', some failed' : ''));
