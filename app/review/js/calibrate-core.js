/**
 * calibrate-core.js — set cue triggers from a coach's own clips.
 *
 * Takes analysed sets, lists every rep's measured value for each rep check,
 * compares the check with the coach's own call on each rep ("cue it" or
 * "fine"), and suggests the trigger that agrees with the most calls.
 *
 * Pure functions. Runs in the browser (window.StratifyCalibrate) and in Node.
 */
(function (root) {
  'use strict';

  // Finest trigger step per unit. Lowering times differ by a few hundredths.
  const STEP = { deg: 1, pct: 1, s: 0.01, x: 0.01 };

  /** Every rule on, so each check reports a value whatever the saved tuning. */
  function allOn(cfg) {
    const out = JSON.parse(JSON.stringify(cfg));
    for (const lift of Object.values(out.lifts)) for (const r of lift.rules) delete r.off;
    return out;
  }

  /** Rep checks for a lift and variant, in library order. */
  function repRules(cfg, liftId, variant) {
    return cfg.lifts[liftId].rules.filter((r) => r.scope === 'rep' && (!r.variants || r.variants.includes(variant)));
  }

  /**
   * sets: [{ id, name, result }] where result is analysis evaluate() output
   * built with allOn(cfg). Returns { ruleId: [{ key, setId, name, rep, value, excluded, why }] }.
   */
  function collect(sets, rules) {
    const out = {};
    for (const rule of rules) out[rule.id] = [];
    for (const s of sets) {
      for (const rep of s.result.reps) {
        for (const rule of rules) {
          const ch = rep.checks.find((c) => c.id === rule.id);
          const value = ch && Number.isFinite(ch.value) ? ch.value : null;
          out[rule.id].push({
            key: s.id + ':' + rep.n, setId: s.id, name: s.name, rep: rep.n, value,
            excluded: !!rep.shakyRep || value == null,
            why: rep.offView ? 'Not side view' : rep.shakyRep ? 'Tracking unsure' : value == null ? 'No reading' : '',
          });
        }
      }
    }
    return out;
  }

  const faults = (rule, trigger, v) => (rule.op === 'gt' ? v > trigger : v < trigger);

  /** How the trigger's calls compare with the coach's. labels: key → true (cue it) | false (fine). */
  function agreement(items, rule, trigger, labels) {
    let agree = 0, total = 0, flagged = 0, usable = 0;
    const misses = [];
    for (const it of items) {
      if (it.excluded) continue;
      usable++;
      const f = faults(rule, trigger, it.value);
      if (f) flagged++;
      const l = labels[it.key];
      if (l === undefined) continue;
      total++;
      if (l === f) agree++; else misses.push(it.key);
    }
    return { agree, total, flagged, usable, misses };
  }

  function roundTo(v, step) { return Math.round(v / step) * step; }

  /**
   * The trigger that agrees with the most labelled reps. Ties go to the value
   * closest to the current trigger, so one label never moves it far.
   * Returns null until at least 2 reps are labelled.
   */
  function suggest(items, rule, labels, current) {
    const step = STEP[rule.unit] || 1;
    const lab = items.filter((it) => !it.excluded && labels[it.key] !== undefined);
    if (lab.length < 2) return null;
    const vals = [...new Set(lab.map((it) => it.value))].sort((a, b) => a - b);
    const cands = new Set([current]);
    cands.add(roundTo(vals[0] - step, step));
    cands.add(roundTo(vals[vals.length - 1] + step, step));
    for (let i = 0; i + 1 < vals.length; i++) cands.add(roundTo((vals[i] + vals[i + 1]) / 2, step));
    let best = null;
    for (const c of cands) {
      const a = agreement(lab, rule, c, labels);
      if (!best || a.agree > best.agree || (a.agree === best.agree && Math.abs(c - current) < Math.abs(best.trigger - current))) {
        best = { trigger: c, agree: a.agree, total: a.total };
      }
    }
    best.trigger = Number(best.trigger.toFixed(step < 1 ? 2 : 0));
    return best;
  }

  /** Merge chosen triggers into a saved tuning object without touching other lifts. */
  function applyTriggers(tuning, triggers) {
    const out = JSON.parse(JSON.stringify(tuning || { rules: {} }));
    out.rules = out.rules || {};
    for (const [id, trigger] of Object.entries(triggers)) {
      if (!Number.isFinite(trigger)) continue;
      out.rules[id] = Object.assign({}, out.rules[id], { trigger });
    }
    return out;
  }

  const api = { STEP, allOn, repRules, collect, agreement, suggest, applyTriggers };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StratifyCalibrate = api;
})(typeof window !== 'undefined' ? window : globalThis);
