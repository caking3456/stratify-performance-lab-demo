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
assert.equal(record.assessmentEngineVersion,'set-review-v2');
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
