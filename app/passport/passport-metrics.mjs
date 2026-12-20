/**
 * Pure dashboard calculations for the Movement Passport.
 * Never compare across exercise variants or measurement versions; never turn an
 * experimental score or a direction of change into a health/performance claim.
 */
const finite = v => typeof v === 'number' && Number.isFinite(v);
const usable = r => r?.status === 'complete' && r.summary?.cameraView !== 'front' && r?.sourceMode === 'video_analysis'
  && r.exercise?.id && !(['squat','rdl','ohp'].includes(r.exercise.id) && (!r.exercise.variant || r.exercise.variant === 'unspecified')) && r.assessmentEngineVersion && r.kpiMethodologyVersion
  && Number.isFinite(Date.parse(r.assessedAt))
  && finite(r.summary?.repCount) && r.summary.repCount >= 2
  && r.summary.usableRepCount === r.summary.repCount
  && r.summary.tracking?.visibleLandmarksAvailable === true
  && finite(r.summary.tracking.shakyShare)
  && r.summary.tracking.shakyShare >= 0 && r.summary.tracking.shakyShare <= 0.2;

export const variantName = value => ({
  'back':'Back squat','goblet':'Goblet squat','bodyweight':'Bodyweight squat',
  'strict':'Strict press','push':'Push press','barbell':'Barbell','dumbbell':'Dumbbell'
}[value] || value || 'Variant unspecified');

export function metricLabel(key) {
  if (key?.id === 'bottomKnee') return 'Bottom knee internal angle';
  if (key?.id === 'elbowTop') return 'Top elbow internal angle';
  if (key?.id === 'elbowStart') return 'Start elbow internal angle';
  if (key?.id === 'hipBend') return 'Hip bend (180° − internal angle)';
  return key?.label || 'Key metric';
}

export function comparableGroups(records) {
  const groups = new Map();
  for (const r of records) {
    if (!usable(r)) continue;
    const key = r.summary.keyMetric || {};
    const id = JSON.stringify([r.exercise.id, r.exercise.variant || null,
      r.assessmentEngineVersion, r.kpiMethodologyVersion, key.id || null, key.unit || null]);
    if (!groups.has(id)) groups.set(id, {
      id, label: [r.exercise.name || r.exercise.id, variantName(r.exercise.variant)].join(' · '),
      engine: r.assessmentEngineVersion, methodology: r.kpiMethodologyVersion,
      key, records: []
    });
    groups.get(id).records.push(r);
  }
  const groupsArray = Array.from(groups.values());
  for (const group of groupsArray) group.records.sort((a,b)=>Date.parse(a.assessedAt)-Date.parse(b.assessedAt)
    || String(a.assessmentId).localeCompare(String(b.assessmentId)));
  return groupsArray.sort((a,b)=>Date.parse(b.records.at(-1).assessedAt)-Date.parse(a.records.at(-1).assessedAt));
}

export function metricsFor(group) {
  if (!group) return [];
  const definitions = [
    {id:'key', label:metricLabel(group.key), unit:group.key.unit === 'deg' ? '°' : group.key.unit || '', get:r=>r.summary.keyMetric?.average},
    {id:'lower',label:'Mean lowering time',unit:' s',get:r=>r.summary.averageLoweringSeconds},
    {id:'lift',label:'Mean lifting time',unit:' s',get:r=>r.summary.averageLiftingSeconds},
    {id:'pause',label:'Mean pause time',unit:' s',get:r=>r.summary.averagePauseSeconds},
    {id:'reps',label:'Repetitions',unit:'',get:r=>r.summary.repCount},
  ];
  return definitions.filter(m => group.records.some(r=>finite(m.get(r))));
}

export function metricTrend(group, metricId) {
  const metric = metricsFor(group).find(m=>m.id===metricId);
  if (!metric) return null;
  const points = group.records.map(r=>({id:r.assessmentId, date:r.assessedAt, value:metric.get(r)}))
    .filter(p=>finite(p.value));
  if (!points.length) return null;
  const baseline=points[0].value, latest=points.at(-1).value;
  return {label:metric.label,unit:metric.unit,points,baseline,latest,change:points.length>1?Number((latest-baseline).toFixed(2)):null};
}

export function trackingText(summary) {
  const t=summary?.tracking;
  if (!t?.visibleLandmarksAvailable || !finite(t.shakyShare) || t.shakyShare<0 || t.shakyShare>1) return 'Visibility unavailable';
  return Math.round((1-t.shakyShare)*100) + '% frames met visibility threshold';
}
