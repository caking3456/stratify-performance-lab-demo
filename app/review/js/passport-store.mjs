/**
 * Local-first Movement Passport storage.
 * Stores assessment summaries and rep metrics only — never video or raw pose frames.
 */
export const PASSPORT_STORAGE_KEY = 'stratify.movement-passport.v1';
const ENGINE_VERSION = 'set-review-v3';
const KPI_VERSION = 'passport-kpis-v2';
// Timing and visibility settings change which observations qualify. Segment
// metrics must not be compared across different settings, even on one engine.
function methodologyVersion(cfg) {
  const defaults=[0.05,0.03,0.6,0.2];
  const values=[cfg?.timing?.startLevel,cfg?.timing?.farLevel,cfg?.tracking?.minVisibility,cfg?.tracking?.maxShakyShare]
    .map((v,i)=>Number.isFinite(v)?v:defaults[i]);
  return values.every((v,i)=>v===defaults[i]) ? KPI_VERSION : KPI_VERSION + ':settings-' + values.join('_');
}

function mean(values) {
  const valid = values.filter(Number.isFinite);
  return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null;
}
function id() {
  return globalThis.crypto?.randomUUID?.() || 'assessment-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}
function round(value, digits = 2) {
  return Number.isFinite(value) ? Number(value.toFixed(digits)) : null;
}

export function createPassportRecord(set, options = {}) {
  if (!set || !set.result || !set.pose) throw new Error('There is no completed assessment to save.');
  if (set.pose.source === 'sample' || String(set.label || '').startsWith('Sample:')) {
    throw new Error('Sample sets are demonstrations and cannot be saved as real assessments.');
  }
  const result = set.result;
  const front = result.type === 'front_beta';
  const reps = Array.isArray(result.reps) ? result.reps : [];
  const usable = reps.filter((rep) => !rep.shakyRep && Number.isFinite(rep.ecc) && Number.isFinite(rep.conc));
  const keyValues = usable.map((rep) => rep.key).filter(Number.isFinite);
  const sourceMode = set.videoUrl ? 'video_analysis' : 'pose_import';
  const keyCol = result.keyCol || {};
  const cueText = result.type === 'cue' || result.type === 'clean' || front ? result.cue || null : null;

  return {
    schemaVersion: 1,
    assessmentId: options.id || id(),
    assessedAt: (options.now ? new Date(options.now) : new Date()).toISOString(),
    sourceMode,
    assessmentEngineVersion: front ? 'front-squat-beta-v1' : ENGINE_VERSION,
    kpiMethodologyVersion: front ? 'front-timing-v1-'+set.pose.fps : methodologyVersion(set.cfg) +
      (set.videoUrl && [10,15].includes(set.pose.fps) ? ':compact-' + set.pose.fps : ''),
    exercise: { id: set.lift, name: ({ squat: 'Squat', rdl: 'Romanian deadlift', ohp: 'Overhead press', pulldown: 'Lat pulldown' })[set.lift] || set.lift, variant: set.variant || null },
    summary: {
      ...(front ? {cameraView:'front'} : {}),
      repCount: reps.length,
      usableRepCount: usable.length,
      setScore: Number.isFinite(result.setScore) ? result.setScore : null,
      averageLoweringSeconds: round(mean(usable.map((rep) => rep.ecc))),
      averageLiftingSeconds: round(mean(usable.map((rep) => rep.conc))),
      averagePauseSeconds: round(mean(usable.map((rep) => rep.hold))),
      keyMetric: {
        id: keyCol.metric || null,
        label: keyCol.label || null,
        unit: keyCol.unit || null,
        average: round(mean(keyValues), 1)
      },
      resultType: result.type || 'unclassified',
      cue: cueText,
      cueId: result.faultId || null,
      tracking: result.tracking ? {
        shakyShare: round(result.tracking.shakyShare, 3),
        visibleLandmarksAvailable: !!result.tracking.visAvailable,
        side: result.tracking.side || null
      } : null,
      flags: (result.flags || []).filter((flag) => flag.flagged).map((flag) => ({
        id: flag.rule?.id || null,
        label: flag.rule?.fault || null,
        repsFlagged: Number.isFinite(flag.count) ? flag.count : null,
        tier: Number.isFinite(flag.rule?.tier) ? flag.rule.tier : null
      }))
    },
    repMetrics: reps.map((rep) => ({
      repNumber: rep.n,
      loweringSeconds: round(rep.ecc),
      liftingSeconds: round(rep.conc),
      pauseSeconds: round(rep.hold),
      keyValue: round(rep.key, 1),
      score: Number.isFinite(rep.score) ? rep.score : null,
      trackingStatus: rep.shakyRep ? 'shaky' : 'usable'
    }))
  };
}

export function listPassportRecords(storage = globalThis.localStorage) {
  if (!storage) return [];
  try {
    const records = JSON.parse(storage.getItem(PASSPORT_STORAGE_KEY) || '[]');
    return Array.isArray(records) ? records : [];
  } catch (_) { return []; }
}

export function savePassportRecord(record, storage = globalThis.localStorage) {
  if (!storage) throw new Error('Local storage is unavailable in this browser.');
  if (!record || !record.assessmentId) throw new Error('Invalid Passport assessment.');
  const records = listPassportRecords(storage);
  if (records.some((item) => item.assessmentId === record.assessmentId)) return record;
  records.unshift(record);
  storage.setItem(PASSPORT_STORAGE_KEY, JSON.stringify(records.slice(0, 200)));
  return record;
}

export function deletePassportRecord(assessmentId, storage = globalThis.localStorage) {
  if (!storage) return false;
  const records = listPassportRecords(storage);
  const next = records.filter((item) => item.assessmentId !== assessmentId);
  storage.setItem(PASSPORT_STORAGE_KEY, JSON.stringify(next));
  return next.length !== records.length;
}
