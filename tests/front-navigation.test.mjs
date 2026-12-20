import assert from 'node:assert/strict';
import {setupFront} from '../app/review/js/front-review.mjs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const A=require('../app/review/js/analysis.js'), RULES=require('../app/review/js/cue-rules.js');
const cfg=()=>A.mergeRules(RULES,{});

for (const variant of ['bodyweight','goblet']) {
  const nodes = new Map();
  function $(id) {
    if (!nodes.has(id)) nodes.set(id,{pause(){}, load(){}, removeAttribute(){}, setAttribute(){}, focus(){}, scrollIntoView(){}});
    return nodes.get(id);
  }
  const calls=[];
  const front=setupFront($,cfg,(...args)=>calls.push(args));
  const url=URL.createObjectURL(new Blob(['mock']));
  const trace=[...Array(10).fill(0),...Array(5).fill([0,.2,.5,.75,1,.9,.65,.4,.1,0,0]).flat()];
  const frames=trace.map((depth,i)=>({t:i/10,lm:Array.from({length:33},(_,j)=>[.5,j>=27?.9:j>=25?.69:.46+depth*.22,0,1])}));
  front.show({fps:10,frames},url,variant);
  assert.match($('frontTitle').textContent,/5 estimated reps/);
  // These drawn legs have no width, so knees and balance can't be read: the review says to film again.
  assert.match($('frontCueText').textContent,/Too few clear reps/);
  $('frontConfirm').checked=true;
  $('frontConfirm').onchange();
  $('filmSide').onclick();
  assert.deepEqual(calls,[['side',variant]]);
  assert.equal($('frontReview').hidden,true);
  assert.equal($('resumeFront').hidden,false);
  front.park();
  $('resumeFront').onclick();
  assert.equal($('frontReview').hidden,false);
  assert.equal($('frontVideo').src,url);
  assert.equal($('frontConfirm').checked,true);
  assert.equal($('frontSave').disabled,false);
  assert.equal($('frontHistory').hidden,true);
  $('frontRetry').onclick();
  assert.deepEqual(calls[1],['front',variant]);
  URL.revokeObjectURL(url);
}
console.log('Front review, side switch, restore and retry passed for both squat variations.');
