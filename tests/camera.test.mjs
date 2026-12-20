import assert from 'node:assert/strict';
import {setupCamera} from '../app/review/js/camera.mjs';
const nodes = {};
const $ = id => nodes[id] ??= {play:async()=>{},scrollIntoView(){},click(){this.clicked=true;},setAttribute(k,v){this[k]=v;}};
let locked, camera, delayed;
const analyzed = [];
const mediaDevices = {getUserMedia: async ({video,audio}) => {
  assert.equal(audio,false);
  const facingMode = video.facingMode.exact || video.facingMode.ideal;
  const track = {stop(){this.stopped=true;},getSettings:()=>({deviceId:facingMode,facingMode})};
  camera = track;
  return {getVideoTracks:()=>[track],getTracks:()=>[track]};
}};
Object.defineProperty(globalThis,'navigator',{value:{mediaDevices}});
globalThis.MediaRecorder = class {
  static isTypeSupported(){return true;}
  constructor(stream,options){if(options?.mimeType==='video/mp4')throw Error();this.mimeType=options.mimeType;}
  start(){this.state='recording';}
  stop(){this.state='inactive';queueMicrotask(()=>{this.ondataavailable({data:new Blob(['video'])});this.onstop();});}
};
globalThis.window = {MediaRecorder,addEventListener(){}};
setupCamera($, value=>locked=value, blob=>analyzed.push(blob));
await $('recordBtn').onclick();
assert.equal(locked,true);
const first=camera;
await $('flipBtn').onclick();
assert.ok(first.stopped);
assert.equal(camera.getSettings().facingMode,'user');
$('camStart').onclick();
assert.ok($('flipBtn').hidden);
$('camStop').onclick();
await Promise.resolve();
assert.equal(analyzed.length,1);
assert.equal(analyzed[0].type,'video/webm;codecs=vp8');
assert.ok(camera.stopped && !locked);
await $('recordBtn').onclick();
$('camStart').onclick();
$('cameraClose').onclick();
await Promise.resolve();
assert.equal(analyzed.length,1);
await $('recordBtn').onclick();
$('delayStart').checked=true;
$('camStart').onclick();
assert.equal($('countNumber').textContent,5);
assert.ok($('camStop').hidden);
$('cancelDelay').onclick();
assert.ok(!$('camStart').hidden && $('countNumber').hidden);
const schedule=globalThis.setTimeout;
let tick;
globalThis.setTimeout=(fn)=>{tick=fn;};
try {
  $('camStart').onclick();
  for(let n=5;n>0;n--){
    assert.equal($('countNumber').textContent,n);
    tick();
  }
  assert.ok(!$('camStop').hidden && $('countNumber').hidden);
} finally { globalThis.setTimeout=schedule; }
$('cameraClose').onclick();
await Promise.resolve();
assert.equal(analyzed.length,1);
const original=mediaDevices.getUserMedia;
mediaDevices.getUserMedia = options => new Promise(resolve=>delayed=()=>resolve(original(options)));
const pending=$('recordBtn').onclick();
$('cameraClose').onclick();
delayed();
await pending;
assert.ok(camera.stopped && !locked);
mediaDevices.getUserMedia=async()=>{throw Object.assign(Error(),{name:'NotAllowedError'});};
await $('recordBtn').onclick();
assert.match($('camNote').textContent,/permission/);
$('nativeBtn').onclick();
assert.ok($('nativeInput').clicked && !locked);
console.log('Simulated camera flip, recorder fallback, stop, discard, stale permission and denial passed.');

// Run the same camera controller with simulated speech output and a manual clock.
assert.equal($('voiceOptions').hidden,true);
mediaDevices.getUserMedia=original;
const lines=[];
window.SpeechSynthesisUtterance=class {constructor(text){this.text=text;}};
window.speechSynthesis={speak(line){lines.push(line);},cancel(){lines.at(-1)?.onerror();}};
setupCamera($,value=>locked=value,blob=>analyzed.push(blob));
assert.equal($('voiceOptions').hidden,false);
$('cameraGuide').textContent='Aim for 5 squats.';
$('hearGuide').onclick();
assert.match(lines.at(-1).text,/5 squats/);
// Spoken cues are on by default; turning them off is remembered on this device.
assert.equal($('voiceEnabled').checked,true);
assert.equal($('delayStart').checked,true);
const store={};
window.localStorage={getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v;}};
$('voiceEnabled').checked=false;
$('voiceEnabled').onchange();
assert.equal(store['stratify.voice'],'off');
assert.match($('voiceHint').textContent,/visual cues only/);
setupCamera($,value=>locked=value,blob=>analyzed.push(blob));
assert.equal($('voiceEnabled').checked,false);
$('voiceEnabled').checked=true;
$('voiceEnabled').onchange();
assert.equal(store['stratify.voice'],'on');
assert.equal($('delayStart').checked,true);
await $('recordBtn').onclick();
const oldClear=globalThis.clearTimeout;
const pendingTicks=new Map();
let serial=0;
globalThis.setTimeout=(fn,ms)=>{pendingTicks.set(++serial,{fn,ms});return serial;};
globalThis.clearTimeout=id=>pendingTicks.delete(id);
function advance(ms) {
  assert.equal(pendingTicks.size,1);
  const [id,item]=pendingTicks.entries().next().value;
  assert.equal(item.ms,ms);
  pendingTicks.delete(id);
  item.fn();
}
try {
  $('camStart').onclick();
  $('cancelDelay').onclick();
  assert.equal(pendingTicks.size,0);
  $('camStart').onclick();
  for(let n=0;n<5;n++) advance(1000);
  assert.deepEqual(lines.slice(-6).map(l=>l.text),['5','4','3','2','1','Hold still.']);
  assert.equal($('startCue').textContent,'Hold still');
  advance(2000);
  assert.equal(lines.at(-1).text,'Begin.');
  assert.equal($('startCue').textContent,'Begin');
  advance(1200);
  assert.ok($('startCue').hidden);
  $('cameraClose').onclick();
  await $('recordBtn').onclick();
  $('delayStart').checked=false;
  $('camStart').onclick();
  $('camStop').onclick();
  await Promise.resolve();
  assert.equal(pendingTicks.size,0);
  assert.equal(lines.at(-1).text,'Hold still.');
  $('hearGuide').onclick();
  lines.at(-1).onerror();
  assert.equal($('voiceEnabled').checked,false);
  assert.match($('voiceHint').textContent,/unavailable/);
} finally {
  globalThis.setTimeout=schedule;
  globalThis.clearTimeout=oldClear;
}
console.log('Voice preview, countdown, hold, start, cancel, early stop and speech failure passed.');
