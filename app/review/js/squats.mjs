// Experimental repetition estimate. A full standing return separates cycles.
// Measure hip height relative to the ankles so vertical camera drift cancels.
export function squatCounter(front = false) {
  let base, previous, start, low, bottom, lastTop, samples = [], count = 0;
  function reset() {
    samples = [];
    base = start = lastTop = undefined;
  }
  return (points,t) => {
    const valid = i => {
      const p = points?.[i];
      return p && Number.isFinite(p[1]) && p[1] > 0 && p[1] < 1 && p[3] >= .55;
    };
    if (previous != null && (t <= previous || t - previous > 2)) reset();
    else if (previous != null && t-previous > .65) {
      // Keep the standing scale, but require a new top before a fresh descent.
      start = lastTop = undefined;
      samples = [];
    }
    const legs = [0,1].filter(s=>[23,25,27].every(i=>valid(i+s)));
    if (legs.length < (front ? 2 : 1)) return;
    previous = t;
    const height = legs.reduce((sum,s)=>sum + points[27+s][1] - points[23+s][1],0)/legs.length;
    if (!base) {
      if (height < .15) return;
      samples.push({height,t});
      while (samples.length && Math.abs(samples[0].height-height) > height*.07) samples.shift();
      if (samples.length >= 3 && t - samples[0].t >= .35) {
        base = samples.reduce((sum,p)=>sum+p.height,0)/samples.length;
        lastTop = t;
      }
      return;
    }
    const ratio=height/base;
    if (ratio > 1.25 || ratio < -.1) { reset(); return; }
    if (start == null) {
      if (ratio >= .90) {lastTop=t; base=base*.95+height*.05;}
      else if (ratio < .82 && t-lastTop < 1.2) {
        start=lastTop;
        low=ratio;
        bottom=t;
      }
      return;
    }
    if (t-start>12) {reset();return;}
    if (ratio < low) {low=ratio;bottom=t;}
    if (ratio < .90) return;
    const down=bottom-start, up=t-bottom;
    lastTop=t;
    start=undefined;
    if (low > .68 || down < .16 || up < .16 || down+up < .55) return;
    return {n:++count,down,up,end:t};
  };
}

export function frontReps(pose) {
  const track=squatCounter(true);
  return pose.frames.map(({lm,t})=>track(lm,t)).filter(Boolean);
}

// Drop late frames instead of queueing work on slower phones.
export function liveSquats(video, makeSampler, front, onCount, unavailable) {
  let stopped=false, timer, last=-1;
  const sample=makeSampler(), track=squatCounter(front);
  async function poll() {
    try {
      const time=video.currentTime;
      if (time!==last && video.readyState>=2) {
        last=time;
        const points=await sample(video,()=>!stopped);
        if (stopped) return;
        const rep=track(points,time);
        if (rep) onCount(rep.n);
      }
      if (!stopped) timer=setTimeout(poll,100);
    } catch { if (!stopped) unavailable(); }
  }
  poll();
  return ()=>{stopped=true;clearTimeout(timer);};
}

export function frontRecordInput(pose,videoUrl,variant='bodyweight') {
  if (!['bodyweight','goblet'].includes(variant)) throw new Error('Unsupported front-view variation');
  const reps=frontReps(pose).map(r=>({n:r.n,ecc:r.down,conc:r.up,key:r.down+r.up}));
  return {pose, videoUrl, lift:'squat',variant,result:{
    type:'front_beta', reps, keyCol:{metric:'cycleTime',label:'Mean rep time',unit:'s'}
  }};
}
