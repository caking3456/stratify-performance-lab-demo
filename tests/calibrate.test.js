/**
 * Coach calibration tests. Run: node tests/calibrate.test.js
 * Uses drawn sample figures, not real clips.
 */
'use strict';
const assert = require('assert');
const path = require('path');
const A = require(path.join(__dirname, '../app/review/js/analysis.js'));
const S = require(path.join(__dirname, '../app/review/js/sample.js'));
const RULES = require(path.join(__dirname, '../app/review/js/cue-rules.js'));
const C = require(path.join(__dirname, '../app/review/js/calibrate-core.js'));

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { console.log('FAIL ' + name + '\n     ' + e.message); process.exitCode = 1; }
}

const cfg = C.allOn(A.mergeRules(RULES, { rules: { 'squat.fastDown': { off: true } } }));
const set = (id, pose) => ({ id, name: id, result: A.analyze(pose, 'squat', cfg, { variant: 'goblet' }).result });
const sets = [set('a', S.PRESETS.squatFault()), set('b', S.PRESETS.squatFault())];
const rules = C.repRules(cfg, 'squat', 'goblet');
const items = C.collect(sets, rules);
const fast = rules.find((r) => r.id === 'squat.fastDown');

test('switched-off checks still report readings', () => {
  assert.ok(fast, 'fastDown listed');
  assert.ok(items[fast.id].some((it) => Number.isFinite(it.value)));
});

test('collects one reading per rep per check', () => {
  const n = sets.reduce((k, s) => k + s.result.reps.length, 0);
  for (const r of rules) assert.strictEqual(items[r.id].length, n);
});

test('no suggestion until two reps are marked', () => {
  assert.strictEqual(C.suggest(items[fast.id], fast, {}, fast.trigger), null);
});

test('suggests a trigger that matches the coach calls', () => {
  const list = items[fast.id].filter((it) => !it.excluded);
  // Coach: the fastest lowerings get a cue, the rest are fine.
  const min = Math.min(...list.map((it) => it.value));
  const labels = {};
  list.forEach((it) => { labels[it.key] = it.value === min; });
  assert.ok(list.some((it) => !labels[it.key]), 'sample has slower reps too');
  const s = C.suggest(items[fast.id], fast, labels, fast.trigger);
  assert.strictEqual(s.agree, s.total);
  assert.strictEqual(C.agreement(items[fast.id], fast, s.trigger, labels).agree, list.length);
});

test('ties keep the trigger close to where it was', () => {
  const list = items[fast.id].filter((it) => !it.excluded);
  const labels = {}; list.forEach((it) => { labels[it.key] = false; });
  const s = C.suggest(items[fast.id], fast, labels, 0.1);
  assert.ok(s.trigger <= Math.min(...list.map((it) => it.value)), 'all fine: trigger at or below the fastest rep');
  assert.strictEqual(s.agree, list.length);
});

test('saving keeps other lifts and switches', () => {
  const t = C.applyTriggers({ rules: { 'ohp.lockout': { trigger: 155 }, 'squat.depth': { off: true } } }, { 'squat.depth': 8 });
  assert.deepStrictEqual(t.rules['ohp.lockout'], { trigger: 155 });
  assert.deepStrictEqual(t.rules['squat.depth'], { off: true, trigger: 8 });
});

console.log('\n' + passed + ' passed' + (process.exitCode ? ', some failed' : ''));
