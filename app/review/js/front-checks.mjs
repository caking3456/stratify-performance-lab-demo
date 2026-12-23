/**
 * front-checks.mjs — squat checks from a front (or back) view.
 *
 * Reps come from the same counter as the live count. For each rep the frames
 * near the bottom are checked for:
 *   - knee tracking: knee width over ankle width (knees caving in), facing the camera only,
 *     and which knee came in (a selfie video saved mirrored would swap the sides),
 *   - balance: hip midpoint offset from the feet midpoint (shift to one side),
 *   - lowering speed: same trigger as the side view.
 * One cue per set, lowest tier first, using the same flagging rule as the
 * side view (a fault must show on at least 2 reps or a third of the set).
 */
import { squatCounter } from './squats.mjs';

const VIEW_WIDTH = 0.35; // below this the body is side-on (same cutoff as the side engine)
const MIN_VIS = 0.55;

function frameInfo(lm) {
  if (!lm) return null;
  const v = (i) => lm[i] && lm[i][3] >= MIN_VIS;
  if (![23, 24, 25, 26, 27, 28].every(v)) return null;
  const x = (i) => lm[i][0];
  const ank = Math.abs(x(27) - x(28));
  const sw = Math.abs(x(11) - x(12)), hw = Math.abs(x(23) - x(24));
  const tl = Math.hypot((x(11) + x(12) - x(23) - x(24)) / 2, (lm[11][1] + lm[12][1] - lm[23][1] - lm[24][1]) / 2);
  if (!(ank > 0.01) || !(tl > 0) || (sw + hw) / 2 / tl < VIEW_WIDTH) return null;
  return {
    // Facing the camera, the lifter's left shoulder shows on the right of the image.
    facing: x(11) > x(12),
    kneeRatio: Math.abs(x(25) - x(26)) / ank,
    // How far each knee sits toward the middle from its own ankle, as a share of stance width.
    // Below 0 the knee is outside the foot line. Landmarks are the lifter's own left and right.
    leftIn: inward(x(25), x(27), (x(27) + x(28)) / 2) / ank,
    rightIn: inward(x(26), x(28), (x(27) + x(28)) / 2) / ank,
    shift: Math.abs((x(23) + x(24)) / 2 - (x(27) + x(28)) / 2) / ank,
  };
}

const inward = (knee, ankle, mid) => ((ankle - mid) - (knee - mid)) * Math.sign(ankle - mid);
const quantile = (a, q) => { const s = [...a].sort((p, r) => p - r); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const median = (a) => quantile(a, 0.5);
const fails = (rule, value) => Number.isFinite(value) && (rule.op === 'lt' ? value < rule.trigger : value > rule.trigger);

export function frontAnalyze(pose, cfg) {
  const rules = cfg.front.squat.rules.filter((r) => !r.off);
  const count = squatCounter(true);
  const counted = [];
  for (const f of pose.frames) { const r = count(f.lm, f.t); if (r) counted.push(r); }
  const reps = counted.map((r) => {
    const bottom = r.end - r.up;
    // Near the bottom, and a little into the way up, where knees most often cave.
    const near = pose.frames.filter((f) => f.t >= bottom - 0.25 && f.t <= bottom + Math.min(0.4, r.up * 0.6));
    const info = near.map((f) => frameInfo(f.lm)).filter(Boolean);
    const clear = near.length > 0 && info.length / near.length >= 0.6;
    const rep = {
      n: r.n, ecc: r.down, conc: r.up, key: r.down + r.up, leftOut: !clear, start: r.end - r.up - r.down, end: r.end,
      // Knee tracking is checked facing the camera only: from behind, knee width read
      // about 20% narrower on the same lifter and form, too close to the trigger.
      facing: clear && info.filter((i) => i.facing).length > info.length / 2,
      kneeRatio: null,
      shift: clear ? median(info.map((i) => i.shift)) : null,
    };
    if (rep.facing) {
      rep.kneeRatio = quantile(info.map((i) => i.kneeRatio), 0.2);
      rep.leftIn = quantile(info.map((i) => i.leftIn), 0.8);
      rep.rightIn = quantile(info.map((i) => i.rightIn), 0.8);
    }
    rep.eccTime = rep.ecc;
    rep.checks = rules.map((rule) => ({ id: rule.id, status: !clear || !Number.isFinite(rep[rule.metric]) ? 'skip' : fails(rule, rep[rule.metric]) ? 'fault' : 'ok' }));
    const knee = rep.checks.find((c) => c.id === 'front.kneesIn');
    if (knee && knee.status === 'fault') {
      const l = rep.leftIn > 0, r = rep.rightIn > 0;
      rep.caveSide = l && r ? 'both' : l ? 'left' : r ? 'right' : rep.leftIn > rep.rightIn ? 'left' : 'right';
    }
    return rep;
  });
  const good = reps.filter((r) => !r.leftOut);
  const base = { type: 'front_beta', reps, keyCol: { metric: 'cycleTime', label: 'Mean rep time', unit: 's' },
    goodCount: good.length, leftOutCount: reps.length - good.length };
  const minReps = cfg.flagging.minReps;
  if (good.length < minReps) return { ...base, verdict: 'tooFew', cue: null, message: cfg.front.squat.tooFew };
  const need = Math.max(minReps, Math.ceil(good.length * cfg.flagging.minShare));
  const flagged = rules
    .map((rule) => ({ rule, hits: good.filter((r) => r.checks.find((c) => c.id === rule.id).status === 'fault').length }))
    .filter((x) => x.hits >= need)
    .sort((a, b) => a.rule.tier - b.rule.tier);
  if (!flagged.length) return { ...base, verdict: 'clean', cue: cfg.front.squat.clean, next: cfg.front.squat.cleanNext, faultId: null };
  const { rule, hits } = flagged[0];
  let cue = rule.cue, side = null;
  if (rule.id === 'front.kneesIn' && rule.cueBySide) {
    // Name the knee that caved on more of the flagged reps; a tie names both.
    const caved = good.filter((r) => r.caveSide);
    const left = caved.filter((r) => r.caveSide !== 'right').length, right = caved.filter((r) => r.caveSide !== 'left').length;
    side = left > right ? 'left' : right > left ? 'right' : 'both';
    cue = rule.cueBySide[side];
  }
  return { ...base, verdict: 'cue', cue, side, next: rule.next, faultId: rule.id,
    why: rule.why.replace('{count}', hits).replace('{n}', good.length).replace('{trigger}', rule.trigger) };
}
