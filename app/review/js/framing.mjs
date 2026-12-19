// Normalized 2D landmark checks for setup only. These do not score movement.
const tips = {
  empty: 'Step into view with your whole body visible.',
  back: 'Step back a little to leave room above and below you.',
  feet: 'Adjust the phone so your feet are visible.',
  head: 'Adjust the phone so your head is visible.',
  center: 'Move toward the center of the picture.',
  closer: 'Move a little closer to the camera.',
  detail: 'Check the lighting and keep your body in clear view.',
  arms: 'Leave room above your hands for the full reach.',
  ready: 'Framing looks good. Stay sideways.'
};
export function framing(points, lift) {
  if (!points?.length) return 'empty';
  const visible = i => {
    const p = points[i];
    return p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[3] >= .55;
  };
  const head = [0,7,8].filter(visible);
  const feet = [29,30,31,32].filter(visible);
  const body = [11,12,23,24,25,26,27,28].filter(visible);
  if (!body.length) return 'empty';
  const high = head.some(i=>points[i][1]<.075);
  const low = feet.some(i=>points[i][1]>.965);
  if (high && low) return 'back';
  if (!head.length || high) return 'head';
  if (!feet.length || low) return 'feet';
  const overhead = lift === 'ohp' || lift === 'pulldown';
  const arms = [15,16].filter(visible);
  const required = [11,23,25,27,29,31];
  if (overhead || lift === 'rdl') required.push(13,15);
  if (![0,1].some(side=>required.every(i=>visible(i+side)))) return 'detail';
  const ids = [...body,...head,...feet,...arms];
  if (ids.some(i=>points[i][0]<.05 || points[i][0]>.95)) return 'center';
  const top = Math.min(...head.map(i=>points[i][1]));
  const height = Math.max(...feet.map(i=>points[i][1])) - top;
  if (height < (lift === 'pulldown' ? .28 : .38)) return 'closer';
  if (overhead && (arms.some(i=>points[i][1]<.055) || (lift === 'ohp' && top < .19))) return 'arms';
  return 'ready';
}

// Wait for consecutive observations before talking. Never start on stale frames.
export function watchFraming(video, lift, sample, notify) {
  let stopped = false, timer, previous, stable, hits = 0, lastTime = -1, lastFrame = Date.now();
  const stop = () => { stopped = true; clearTimeout(timer); };
  const fail = () => {
    if (stopped) return;
    stop();
    notify('offline','Framing check unavailable. Check your preview and start manually.');
  };
  async function tick() {
    try {
      if (stable === 'ready' && Date.now() - lastFrame > 1500) {
        stable = null;
        hits = 0;
        notify('checking','Waiting for the camera…');
      }
      if (Date.now() - lastFrame > 6000) return fail();
      if (video.readyState >= 2 && video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        const points = await sample(video, () => !stopped);
        if (stopped) return;
        const now = Date.now();
        if (now - lastFrame > 1500) hits = 0;
        lastFrame = now;
        const code = framing(points,lift);
        hits = code === previous ? hits + 1 : 1;
        previous = code;
        if (code !== 'ready' && stable === 'ready') {
          stable = null;
          notify('checking', 'Checking your position…');
        }
        if (hits >= (code === 'ready' ? 4 : 2) && code !== stable) {
          stable = code;
          notify(code,tips[code]);
        }
      }
      if (!stopped) timer = setTimeout(tick,300);
    } catch { fail(); }
  }
  tick();
  return stop;
}

export function framingSummary(pose,lift) {
  const frames = pose.frames;
  if (!frames?.length) return '';
  const votes = {};
  // Only describe the opening position. Reaching or squatting changes the silhouette.
  const sample = frames.slice(0,Math.max(1,Math.round(pose.fps * 2)));
  for (const f of sample) {
    const code = framing(f.lm,lift);
    votes[code] = (votes[code] || 0) + 1;
  }
  const [code,count] = Object.entries(votes).sort((a,b)=>b[1]-a[1])[0];
  if (count / sample.length < .65) return 'Opening view was inconsistent. Check the video before saving.';
  return code === 'ready' ? 'Head and feet tracked in the opening frames.' : 'For your next clip · ' + tips[code];
}
