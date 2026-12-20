import assert from 'node:assert/strict';
import { createPassportRecord, savePassportRecord, listPassportRecords, deletePassportRecord, PASSPORT_STORAGE_KEY } from '../app/review/js/passport-store.mjs';
class MemoryStorage {
  constructor(){this.data=new Map();}
  getItem(k){return this.data.has(k)?this.data.get(k):null;}
  setItem(k,v){this.data.set(k,String(v));}
}
const storage = new MemoryStorage();
const fixture = {
  lift:'squat', variant:null, label:'Back squat set', videoUrl:'blob:local-only',
  pose:{frames:[{t:0,lm:[[1,2,3,4]]}]},
  result:{
    type:'cue', cue:'Control the lowering.', faultId:'squat.fastDown', setScore:86, n:2, nGood:2,
    keyCol:{metric:'bottomKnee',label:'Bottom knee',unit:'deg'},
    tracking:{shakyShare:0.02,visAvailable:true,side:'left'},
    flags:[{flagged:true,count:2,rule:{id:'squat.fastDown',fault:'Fast lowering',tier:3}}],
    reps:[
      {n:1,ecc:1.2,conc:1.4,hold:.2,key:72,score:84,shakyRep:false},
      {n:2,ecc:1.4,conc:1.5,hold:.1,key:70,score:88,shakyRep:false}
    ]
  }
};
const record=createPassportRecord(fixture,{id:'test-assessment',now:'2026-12-19T12:00:00.000Z'});
assert.equal(record.assessmentId,'test-assessment');
assert.equal(record.assessmentEngineVersion,'set-review-v3');
assert.equal(record.kpiMethodologyVersion,'passport-kpis-v2');
assert.notEqual(createPassportRecord({...fixture,cfg:{timing:{startLevel:.1}}}).kpiMethodologyVersion,record.kpiMethodologyVersion);
assert.equal(record.summary.repCount,2);
assert.equal(record.summary.usableRepCount,2);
assert.equal(record.summary.setScore,86);
assert.equal(record.summary.averageLoweringSeconds,1.3);
assert.equal(record.summary.keyMetric.average,71);
assert.equal(record.repMetrics.length,2);
assert.equal(JSON.stringify(record).includes('blob:local-only'),false);
assert.equal(JSON.stringify(record).includes('"frames"'),false);
savePassportRecord(record,storage);
savePassportRecord(record,storage);
assert.equal(listPassportRecords(storage).length,1);
assert.equal(deletePassportRecord('test-assessment',storage),true);
assert.equal(listPassportRecords(storage).length,0);
assert.equal(storage.getItem(PASSPORT_STORAGE_KEY),'[]');
assert.throws(()=>createPassportRecord({...fixture,pose:{source:'sample'}}),/demonstrations/);
console.log('Movement Passport tests passed.');
import {matchesSavedAssessment} from '../app/review/js/passport-cloud.mjs';
const readback={id:record.assessmentId,exercise_id:'squat',exercise_variant:null,
  assessment_engine_version:record.assessmentEngineVersion,kpi_methodology_version:record.kpiMethodologyVersion,
  summary:record.summary,rep_metrics:[{rep_number:2},{rep_number:1}]};
assert.ok(matchesSavedAssessment(record,readback));
for(const bad of [null,{...readback,exercise_id:'rdl'},{...readback,exercise_variant:'goblet'},
  {...readback,rep_metrics:[]},{...readback,summary:{...record.summary,repCount:1}}]) {
  assert.equal(matchesSavedAssessment(record,bad),false);
}
console.log('Cloud readback checks passed.');
const compactVersion = fps => createPassportRecord({...fixture,pose:{...fixture.pose,fps}}).kpiMethodologyVersion;
assert.notEqual(compactVersion(15),compactVersion(30));
assert.notEqual(compactVersion(10),compactVersion(15));
