import assert from 'node:assert/strict';
import {frontRecordInput,frontReps,squatCounter,liveSquats} from '../app/review/js/squats.mjs';
import {createPassportRecord} from '../app/review/js/passport-store.mjs';
import {comparableGroups} from '../app/passport/passport-metrics.mjs';
function frame(depth,visible=true) {
  const lm=Array.from({length:33},(_,i)=>[.5,i>=27?.9:i>=25?.69:.46+depth*.22,0,visible?1:.2]);
  return lm;
}
const cycle=[0,.2,.5,.75,1,.9,.65,.4,.1,0,0];
const trace=[...Array(15).fill(0),...Array(5).fill(cycle).flat()];
const pose={fps:10,frames:trace.map((d,i)=>({lm:frame(d),t:i/10}))};
assert.equal(frontReps(pose).length,5);
assert.equal(frontReps({...pose,frames:pose.frames.slice(0,-6)}).length,4);
assert.equal(frontReps({...pose,frames:trace.map((d,i)=>({lm:frame(d*.35),t:i/10}))}).length,0);
const oneLeg=structuredClone(pose);
for (const {lm} of oneLeg.frames) lm[24][3]=.1;
assert.equal(frontReps(oneLeg).length,0);
const side=squatCounter();
assert.equal(oneLeg.frames.filter(({lm,t})=>side(lm,t)).length,5);
const rec=createPassportRecord(frontRecordInput(pose,'blob:local'));
assert.equal(rec.summary.cameraView,'front');
assert.equal(rec.summary.repCount,5);
assert.equal(rec.summary.setScore,null);
assert.equal(rec.summary.averagePauseSeconds,null);
assert.equal(comparableGroups([{...rec,status:'complete'}]).length,0);
assert.ok(!JSON.stringify(rec).includes('blob:local'));
const missing=structuredClone(pose);
for(let i=17;i<26;i++)missing.frames[i].lm=null;
assert.equal(frontReps(missing).length,4);
const schedule=globalThis.setTimeout;
try {
  let tick, i=0;
  globalThis.setTimeout=fn=>{tick=fn;};
  const video={readyState:2,currentTime:0};
  const spoken=[];
  const stop=liveSquats(video,()=>async()=>pose.frames[i].lm,true,n=>spoken.push(n),()=>assert.fail());
  await Promise.resolve();
  for(i=1;i<pose.frames.length;i++){video.currentTime=i/10;await tick();}
  stop();
  assert.deepEqual(spoken,[1,2,3,4,5]);
} finally { globalThis.setTimeout=schedule; }
console.log('Five squat cycles, live announcements, partial reps, tracking loss and front-view isolation passed.');
assert.equal(createPassportRecord(frontRecordInput(pose,'blob:local','goblet')).exercise.variant,'goblet');
assert.throws(()=>frontRecordInput(pose,'blob:local','back'),/Unsupported/);
