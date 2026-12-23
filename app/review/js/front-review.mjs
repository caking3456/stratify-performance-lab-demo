import {frontRecordInput} from './squats.mjs';
import {createPassportRecord} from './passport-store.mjs';
import {saveCloudAssessment} from './passport-cloud.mjs';
import {frontAnalyze} from './front-checks.mjs';

const SIDE = {left:'Left caved in', right:'Right caved in', both:'Both caved in'};
const kneeText = r => r.leftOut ? 'Unclear' : !r.facing ? 'Facing away' : r.caveSide ? SIDE[r.caveSide] : 'Over feet';
const balanceText = r => r.leftOut ? 'Unclear' : r.checks.find(c=>c.id==='front.shift').status==='fault' ? 'Shifted' : 'Even';

export function setupFront($, getCfg, next) {
  let current;
  function clear() {
    if (!current) return;
    $('frontVideo').pause();
    $('frontVideo').removeAttribute('src');
    $('frontVideo').load();
    URL.revokeObjectURL(current.videoUrl);
    current=null;
    $('frontReview').hidden=true;
  }
  function check() {
    const reason = $('frontPain').checked ? 'You marked this set as painful. Saving is off.'
      : !current?.result.reps.length ? 'Try a new clip with both legs visible. Stand still for two seconds first.'
      : !$('frontConfirm').checked ? 'Verify the count and camera view before saving.'
      : 'Only timing and assessment metrics will be saved. Your video stays here.';
    $('frontMessage').textContent=reason;
    $('frontSave').disabled=!current?.result.reps.length || !$('frontConfirm').checked || $('frontPain').checked;
  }
  $('frontConfirm').onchange=$('frontPain').onchange=check;
  function park() {
    if (!current) return;
    $('frontVideo').pause();
    $('frontReview').hidden=true;
    $('resumeFront').hidden=false;
  }
  $('resumeFront').onclick=()=>{
    if (!current) return;
    $('video').pause();
    $('frontReview').hidden=false;
    $('resumeFront').hidden=true;
    $('frontTitle').focus({preventScroll:true});
    $('frontReview').scrollIntoView({block:'start'});
  };
  function move(angle) {
    if (!current) return;
    park();
    next(angle,current.variant);
  }
  $('filmSide').onclick=()=>move('side');
  $('frontRetry').onclick=()=>move('front');
  $('frontSave').onclick=async()=>{
    const set=current;
    if (!set || $('frontSave').disabled) return;
    $('frontSave').disabled=$('frontConfirm').disabled=$('frontPain').disabled=true;
    $('frontMessage').textContent='Verifying your save…';
    try {
      set.record ||= createPassportRecord(set);
      await saveCloudAssessment(set.record);
      if (set!==current) return;
      $('frontMessage').textContent='Saved to Passport as a front-view beta assessment. Excluded from trends.';
      $('frontHistory').hidden=false;
      $('frontRetention').hidden=true;
      $('resumeFront').textContent='Review front set · Saved';
      $('frontSave').hidden=true;
    } catch (error) {
      if (set!==current) return;
      $('frontConfirm').disabled=$('frontPain').disabled=false;
      check();
      $('frontMessage').textContent=error.message || 'Save not confirmed. Check your Passport.';
    }
  };
  function show(pose,url,variant) {
    clear();
    current=frontRecordInput(pose,url,variant);
    current.result={...current.result,...frontAnalyze(pose,getCfg())};
    const res=current.result, rows=res.reps;
    $('frontTitle').textContent=(variant==='goblet'?'Goblet':'Bodyweight')+' squat · '+rows.length+' estimated reps';
    $('frontCueText').textContent=res.cue || res.message;
    $('frontCueNext').textContent=res.next ? 'Next set: '+res.next : '';
    $('frontCueWhy').textContent=res.why || '';
    $('frontCue').setAttribute('data-verdict',res.verdict);
    $('frontTable').innerHTML=rows.length ? '<tr><th>Rep</th><th>Down</th><th>Up</th><th>Knees</th><th>Balance</th></tr>'+
      rows.map(r=>'<tr><td>'+r.n+'</td><td>'+r.ecc.toFixed(1)+' s</td><td>'+r.conc.toFixed(1)+' s</td><td>'+kneeText(r)+'</td><td>'+balanceText(r)+'</td></tr>').join('') : '';
    $('frontVideo').src=url;
    $('frontConfirm').checked=$('frontPain').checked=false;
    $('frontConfirm').disabled=$('frontPain').disabled=false;
    $('frontHistory').hidden=true;
    $('resumeFront').hidden=true;
    $('resumeFront').textContent='Review front set · Not saved';
    $('frontRetention').hidden=false;
    $('frontSave').hidden=false;
    check();
    $('progress').hidden=true;
    $('frontReview').hidden=false;
    $('frontReview').scrollIntoView({block:'start'});
  }
  return {show,park};
}
