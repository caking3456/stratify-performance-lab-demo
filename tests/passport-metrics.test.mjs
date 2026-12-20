import assert from 'node:assert/strict';
import { comparableGroups, metricsFor, metricTrend, trackingText, metricLabel } from '../app/passport/passport-metrics.mjs';

const record = (id, date, value, changes = {}) => ({
  assessmentId:id,assessedAt:date,sourceMode:'video_analysis',status:'complete',
  exercise:{id:'squat',name:'Squat',variant:'goblet'},
  assessmentEngineVersion:'set-review-v3',kpiMethodologyVersion:'passport-kpis-v2',
  summary:{repCount:5,usableRepCount:5,keyMetric:{id:'bottomKnee',label:'Bottom knee',unit:'deg',average:value},
    averageLoweringSeconds:1.3,averageLiftingSeconds:0.8,averagePauseSeconds:0.1,
    tracking:{visibleLandmarksAvailable:true,shakyShare:0.04}},
  ...changes,
});
const early=record('a','2026-01-05T10:00:00Z',70);
const late=record('b','2026-02-01T10:00:00Z',65);
const grouped=comparableGroups([late,early]);
assert.equal(grouped.length,1);
assert.deepEqual(grouped[0].records.map(r=>r.assessmentId),['a','b']);
assert.deepEqual(metricTrend(grouped[0],'key'),{
  label:'Bottom knee internal angle',unit:'°',points:[
    {id:'a',date:early.assessedAt,value:70},{id:'b',date:late.assessedAt,value:65}],
  baseline:70,latest:65,change:-5,
});
assert.equal(metricTrend(comparableGroups([early])[0],'key').change,null);
assert.equal(metricTrend(grouped[0],'lower').change,0);
assert.equal(metricTrend(grouped[0],'unknown'),null);
assert.ok(!metricsFor(grouped[0]).some(m=>m.id==='score'));

const excluded=[
  record('c',early.assessedAt,80,{status:'review_required'}),
  record('d',early.assessedAt,80,{sourceMode:'simulation'}),
  record('e',early.assessedAt,80,{exercise:{...early.exercise,variant:null}}),
  record('f',early.assessedAt,80,{summary:{...early.summary,usableRepCount:4}}),
  record('g',early.assessedAt,80,{summary:{...early.summary,tracking:{visibleLandmarksAvailable:false}}}),
  record('h',early.assessedAt,80,{summary:{...early.summary,tracking:{visibleLandmarksAvailable:true,shakyShare:.3}}}),
  record('i','invalid',80),
];
assert.equal(comparableGroups([...excluded,early]).flatMap(g=>g.records).length,1);
assert.equal(comparableGroups(excluded).length,0);
assert.equal(comparableGroups([early,record('j',late.assessedAt,65,{exercise:{...early.exercise,variant:'back'}})]).length,2);
assert.equal(comparableGroups([early,record('k',late.assessedAt,65,{assessmentEngineVersion:'set-review-v1'})]).length,2);
assert.equal(comparableGroups([early,record('l',late.assessedAt,65,{kpiMethodologyVersion:'passport-kpis-v1'})]).length,2);
assert.equal(comparableGroups([early,record('m',late.assessedAt,65,{summary:{...early.summary,keyMetric:{...early.summary.keyMetric,unit:'other'}}})]).length,2);
assert.equal(trackingText(early.summary),'96% frames met visibility threshold');
assert.equal(trackingText(excluded[4].summary),'Visibility unavailable');
assert.equal(metricLabel({id:'hipBend'}),'Hip bend (180° − internal angle)');
console.log('Passport longitudinal analytics tests passed (ordering, eligibility, versions, variants, missing metrics and signed change).');
