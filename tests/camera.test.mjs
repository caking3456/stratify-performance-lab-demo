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
