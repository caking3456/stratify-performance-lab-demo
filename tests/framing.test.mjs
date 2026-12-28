import assert from 'node:assert/strict';
import { framing, framingSummary, watchFraming } from '../app/review/js/framing.mjs';
import {setupCamera} from '../app/review/js/camera.mjs';
const pose = () => Array.from({length:33},(_,i)=>[.5,i<=10?.21:i>=29?.90:i>=27?.84:i>=25?.7:.5,0,.93]);
const good=pose();
assert.equal(framing(good,'squat'),'ready');
assert.equal(framing(null,'squat'),'empty');
for (const [indices,dim,val,code] of [
  [[0,7,8],1,.02,'head'],[[29,30,31,32],1,.98,'feet'],
  [[11],0,.02,'center'],[[23,24],3,.1,'detail'],
  [[0,7,8,29,30,31,32],1,.6,'closer']
]) {
  const p=pose();
  for(const i of indices) p[i][dim]=val;
  assert.equal(framing(p,'squat'),code);
}
const press=pose();press[15][1]=.01;
assert.equal(framing(press,'ohp'),'arms');
const clip={fps:2,frames:[good,good,good,null,null,null,null].map(lm=>({lm}))};
assert.match(framingSummary(clip,'squat'),/Head and feet/);
const realSet=globalThis.setTimeout, realClear=globalThis.clearTimeout;
const jobs=new Map();
let key=0;
globalThis.setTimeout=(fn,ms)=>{jobs.set(++key,{fn,ms});return key;};
globalThis.clearTimeout=k=>jobs.delete(k);
const nodes={};
const $=id=>nodes[id]??={dataset:{},setAttribute(){},scrollIntoView(){},play:async()=>{}};
let frame=good, recorded=0;
const camera=$('cameraPreview');
camera.currentTime=0;
camera.readyState=2;
$('liftSelect').value='squat';
const track={stop(){},getSettings(){return {};}};
Object.defineProperty(globalThis,'navigator',{value:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[track],getVideoTracks:()=>[track]})}}});
globalThis.MediaRecorder=class {start(){recorded++;this.state='recording';}stop(){this.state='inactive';}};
globalThis.window={MediaRecorder,addEventListener(){}};
const run=async ms=>{
  const item=Array.from(jobs).find(([,job])=>job.ms===ms);
  assert.ok(item,'Missing scheduled step '+ms);
  jobs.delete(item[0]);
  if(ms===300)camera.currentTime+=.3;
  await item[1].fn();
};
try {
  setupCamera($,()=>{},()=>{},()=>async()=>frame);
  await $('recordBtn').onclick();
  for(let i=0;i<5;i++)await run(300);
  assert.equal($('framePanel').dataset.frame,'ready');
  assert.equal(recorded,0);
  assert.equal($('cancelDelay').hidden,true);
  $('frameArm').onclick();
  await run(1500);
  assert.equal($('countNumber').textContent,5);
  frame=null;
  await run(300);
  assert.ok($('cancelDelay').hidden);
  assert.equal(recorded,0);
  frame=good;
  $('frameArm').onclick();
  for(let i=0;i<4;i++)await run(300);
  await run(1500);
  for(let i=0;i<5;i++){await run(300);await run(1000);}
  assert.equal(recorded,1);
  $('cameraClose').onclick();
  assert.equal(jobs.size,0);
  let finish;
  const stop=watchFraming(camera,'squat',()=>new Promise(resolve=>finish=resolve),()=>assert.fail('stale tip'));
  stop();finish(good);await Promise.resolve();
  assert.equal(jobs.size,0);
  const errors=[];
  watchFraming(camera,'squat',async()=>{throw Error('offline');},code=>errors.push(code));
  await Promise.resolve();
  assert.deepEqual(errors,['offline']);
} finally {globalThis.setTimeout=realSet;globalThis.clearTimeout=realClear;}
console.log('Framing guidance, opt-in countdown, lost framing, teardown and model failure passed.');

// A set that starts standing and squats within the first second describes the standing frames only.
{
  const crouch = pose(); for (const i of [0,7,8]) crouch[i][1] = .45;
  const set = { fps: 15, frames: [...Array(8).fill(good), ...Array(22).fill(crouch)].map(lm => ({ lm })) };
  assert.match(framingSummary(set,'squat'), /Head and feet/);
}
