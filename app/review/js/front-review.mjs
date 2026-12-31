import {frontRecordInput} from './squats.mjs';
import {createPassportRecord} from './passport-store.mjs';
import {saveCloudAssessment} from './passport-cloud.mjs';
import {frontAnalyze} from './front-checks.mjs';

const SIDE = {left:'Left caved in', right:'Right caved in', both:'Both caved in'};
const kneeText = r => r.leftOut ? 'Unclear' : !r.facing ? 'Facing away' : r.caveSide ? SIDE[r.caveSide] : 'Over feet';
const balanceText = r => r.leftOut ? 'Unclear' : r.checks.find(c=>c.id==='front.shift').status==='fault' ? 'Shifted' : 'Even';

// Stick figure over the front-view clip. Legs of a rep where a knee caved in turn amber.
const BODY = [[11,12],[11,23],[12,24],[23,24],[11,13],[13,15],[12,14],[14,16]];
const LEFT_LEG = [[23,25],[25,27],[27,31]], RIGHT_LEG = [[24,26],[26,28],[28,32]];
function frontOverlay(video, canvas) {
  let pose = null, reps = [], raf = 0;
  const g = canvas?.getContext?.('2d');
  function frameAt(t) {
    const f = pose.frames; if (!f.length) return null;
    let lo = 0, hi = f.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (f[mid].t < t) lo = mid + 1; else hi = mid; }
    const a = f[Math.max(0, lo - 1)], b = f[lo];
    return Math.abs(a.t - t) < Math.abs(b.t - t) ? a : b;
  }
  function draw() {
    if (!g || !pose || !video.videoWidth) return;
    const cw = video.clientWidth, ch = video.clientHeight, dpr = window.devicePixelRatio || 1;
    const k = Math.min(cw / video.videoWidth, ch / video.videoHeight), w = video.videoWidth * k, h = video.videoHeight * k;
    const x0 = (cw - w) / 2, y0 = (ch - h) / 2;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); }
    Object.assign(canvas.style, { left: video.offsetLeft + 'px', top: video.offsetTop + 'px', width: cw + 'px', height: ch + 'px' });
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, cw, ch);
    const t = video.currentTime, fr = frameAt(t), lm = fr && fr.lm;
    if (!lm) return;
    const rep = reps.find(r => r.caveSide && t >= r.end - r.conc - 0.35 && t <= r.end);
    const side = rep ? rep.caveSide : null;
    const P = i => lm[i] && lm[i][3] >= 0.5 ? [x0 + lm[i][0] * w, y0 + lm[i][1] * h] : null;
    g.lineCap = 'round';
    const line = (pairs, color, width) => { g.strokeStyle = color; g.lineWidth = width;
      for (const [a, b] of pairs) { const p = P(a), q = P(b); if (p && q) { g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.stroke(); } } };
    line(BODY, '#4BA3FF', 4);
    line(LEFT_LEG, side === 'left' || side === 'both' ? '#F6A63C' : '#4BA3FF', 5);
    line(RIGHT_LEG, side === 'right' || side === 'both' ? '#F6A63C' : '#4BA3FF', 5);
  }
  function loop() { draw(); if (!video.paused && !video.ended) raf = requestAnimationFrame(loop); }
  if (video?.addEventListener) {
    video.addEventListener('play', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); });
    for (const e of ['seeked', 'loadeddata', 'pause']) video.addEventListener(e, draw);
    window.addEventListener?.('resize', draw);
  }
  return { set(p, r) { pose = p; reps = r || []; draw(); }, clear() { pose = null; if (g) g.clearRect(0, 0, canvas.width, canvas.height); } };
}

export function setupFront($, getCfg, next) {
  let current;
  const overlay = frontOverlay($('frontVideo'), $('frontOverlay'));
  function clear() {
    if (!current) return;
    $('frontVideo').pause();
    $('frontVideo').removeAttribute('src');
    $('frontVideo').load();
    URL.revokeObjectURL(current.videoUrl);
    overlay.clear();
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
    overlay.set(pose, rows);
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
