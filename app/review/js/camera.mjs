import {liveSquats} from './squats.mjs';
import { liveCoach } from './live-coach.mjs';
import { watchFraming } from './framing.mjs';
import { createVoice } from './voice.mjs';
// Live stick figure over the camera preview, drawn from the same sampled points
// as the live count. The leg named by a knee cue turns amber.
const LEFT_LEG = [[23, 25], [25, 27], [27, 31]], RIGHT_LEG = [[24, 26], [26, 28], [28, 32]];
const BODY = [[11, 12], [11, 23], [12, 24], [23, 24], [11, 13], [13, 15], [12, 14], [14, 16]];
function liveSkeleton(canvas, video) {
  const g = canvas?.getContext?.('2d');
  function clear() { if (g) g.clearRect(0, 0, canvas.width, canvas.height); if (canvas) canvas.hidden = true; }
  function draw(points, side) {
    if (!g) return;
    const vw = video.videoWidth, vh = video.videoHeight, cw = video.clientWidth, ch = video.clientHeight;
    if (!vw || !vh || !cw || !ch) return;
    // The preview is shown with object-fit: contain, so find the picture inside the element.
    const k = Math.min(cw / vw, ch / vh), w = vw * k, h = vh * k, x0 = (cw - w) / 2 + video.offsetLeft, y0 = (ch - h) / 2 + video.offsetTop;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    }
    Object.assign(canvas.style, { left: video.offsetLeft + 'px', top: video.offsetTop + 'px', width: cw + 'px', height: ch + 'px' });
    canvas.hidden = false;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cw, ch);
    if (!points) return;
    const P = (i) => points[i] && points[i][3] >= 0.5 ? [x0 - video.offsetLeft + points[i][0] * w, y0 - video.offsetTop + points[i][1] * h] : null;
    g.lineCap = 'round';
    const line = (pairs, color, width) => {
      g.strokeStyle = color; g.lineWidth = width;
      for (const [a, b] of pairs) { const p = P(a), q = P(b); if (p && q) { g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.stroke(); } }
    };
    const blue = '#4BA3FF', amber = '#F6A63C';
    line(BODY, blue, 4);
    line(LEFT_LEG, side === 'left' || side === 'both' ? amber : blue, 5);
    line(RIGHT_LEG, side === 'right' || side === 'both' ? amber : blue, 5);
  }
  return { draw, clear };
}

// Each preview has an owner. Close, flip and navigation invalidate pending callbacks.
export function setupCamera($, lock, analyze, makeSampler, getCoach) {
  const voice = createVoice($, window);
  const preview = $('cameraPreview');
  const note = $('camNote');
  let generation = 0, stream, recorder, timer, facing = 'environment';
  let stopLive;
  const front = () => $('liftSelect').value === 'squat' && $('angleSelect').value === 'front';
  function startLive() {
    if (!makeSampler || $('liftSelect').value !== 'squat') return;
    const badge = $('liveCount');
    badge.hidden = false;
    badge.textContent = 'Live estimate · 0';
    const unavailable = () => { badge.textContent = 'Count after recording'; };
    const coach = getCoach?.();
    const isFront = front();
    const cueEl = $('liveCue');
    let cueTimer, cueSide = null;
    function showCue(text, kind) {
      if (!cueEl) return;
      clearTimeout(cueTimer);
      cueEl.textContent = text;
      cueEl.dataset.kind = kind;
      cueEl.hidden = false;
      cueTimer = setTimeout(() => { cueEl.hidden = true; }, kind === 'better' ? 2000 : 4000);
    }
    try {
      if (coach) {
        // Squat, side or front: live rep count, a stick figure, and one cue at a time
        // from the same checks as the review after the set.
        badge.textContent = 'Rep 0';
        const skeleton = liveSkeleton($('liveSkeleton'), preview);
        stopLive = liveCoach(preview, makeSampler, {
          ...coach,
          front: isFront,
          onPose: points => skeleton.draw(points, cueSide),
          onCount: n => { badge.textContent = 'Rep ' + n; voice.say(String(n)); },
          onEvent: e => {
            if (e.type === 'cue') { showCue(e.cue, 'cue'); voice.say(e.cue); cueSide = e.side || null; }
            else if (e.type === 'better') { showCue('Better', 'better'); voice.say('Better.'); cueSide = null; }
          },
          unavailable,
        });
        const prevStop = stopLive;
        stopLive = () => { prevStop(); clearTimeout(cueTimer); if (cueEl) cueEl.hidden = true; skeleton.clear(); };
      } else {
        stopLive = liveSquats(preview, makeSampler, front(), n => {
          badge.textContent = 'Live estimate · ' + n;
          voice.say(String(n));
        }, unavailable);
      }
    } catch { unavailable(); }
  }
  let stopWatch, armed = false, ready = false, autoCounting = false, lastSpoken = -Infinity;
  function arm(value) {
    armed = value;
    $('frameArm').setAttribute('aria-pressed', String(value));
    $('frameArm').textContent = value ? 'Cancel hands-free start' : 'Start when in frame';
    $('armNote').textContent = value
      ? 'Waiting for a steady view. Recording will start after a 5-second countdown.'
      : 'Optional · After a steady view, a 5-second countdown starts. Keep the selected angle.';
  }
  function endCheck() {
    stopWatch?.();
    stopWatch = null;
    autoCounting = false;
    ready = false;
    armed = false;
    $('framePanel').hidden = true;
  }
  function beginCheck() {
    endCheck();
    if (!makeSampler) return;
    arm(false);
    lastSpoken = -Infinity;
    const panel = $('framePanel');
    panel.hidden = false;
    panel.dataset.frame = 'checking';
    $('frameTip').textContent = 'Checking framing… You can also start manually.';
    $('frameArm').hidden = $('armNote').hidden = false;
    function update(code, message) {
      ready = code === 'ready';
      if (ready && front()) message = 'Framing looks good. Face the camera.';
      panel.dataset.frame = code;
      $('frameTip').textContent = message;
      if (autoCounting && !ready) {
        clearCues();
        autoCounting = false;
        arm(false);
        $('frameArm').hidden = $('armNote').hidden = false;
        controls('ready','Countdown canceled. Check your position and try again.');
        voice.say('Countdown canceled.');
      }
      if (code === 'offline') {
        arm(false);
        $('frameArm').hidden = $('armNote').hidden = true;
      }
      if (ready && armed) return countdown(true);
      if (code !== 'checking' && (ready || Date.now() - lastSpoken > 4500)) {
        lastSpoken = Date.now();
        voice.say(message);
      }
    }
    try { stopWatch = watchFraming(preview, $('liftSelect').value, makeSampler(), update); }
    catch { update('offline','Framing check unavailable. Start manually.'); }
  }
  $('frameArm').onclick = () => {
    if (!stream || recorder || !stopWatch) return;
    if (armed) { arm(false); voice.stop(); return; }
    arm(true);
    if (ready) countdown(true);
    else voice.say(front() ? 'Step into frame and face the camera.' : 'Step into frame and stand sideways.');
  };
  function clearCues() {
    clearTimeout(timer);
    stopLive?.();
    stopLive = null;
    $('liveCount').hidden = true;
    voice.stop();
    $('startCue').hidden = true;
  }
  function reset() {
    generation++;
    endCheck();
    $('countNumber').hidden = $('cancelDelay').hidden = true;
    clearCues();
    const old = recorder;
    recorder = null;
    if (old && old.state !== 'inactive') { try { old.stop(); } catch {} }
    stream?.getTracks().forEach(t => t.stop());
    stream = null;
    preview.srcObject = null;
    preview.hidden = true;
  }
  function close() {
    reset();
    $('cameraCard').hidden = true;
    lock(false);
  }
  function controls(mode, message) {
    note.textContent = message;
    $('delayLabel').hidden = mode !== 'ready';
    $('countNumber').hidden = $('cancelDelay').hidden = mode !== 'counting';
    $('camStart').hidden = $('flipBtn').hidden = mode !== 'ready';
    $('camStop').hidden = mode !== 'recording';
    $('camRetry').hidden = mode !== 'error';
    $('nativeBtn').hidden = $('camChoose').hidden = ['counting','recording','finishing'].includes(mode);
    $('cameraClose').textContent = mode === 'recording' ? 'Discard' : 'Close';
  }
  function fail(message) {
    reset();
    controls('error', message);
  }
  async function open(flip = false) {
    const previous = stream?.getVideoTracks()[0]?.getSettings?.() || {};
    const target = flip ? (facing === 'user' ? 'environment' : 'user') : facing;
    reset();
    const id = generation;
    lock(true);
    $('progress').hidden = true;
    $('cameraCard').hidden = false;
    controls('opening', flip ? 'Switching cameras…' : 'Opening camera… Allow camera access when prompted.');
    $('cameraCard').scrollIntoView({block:'start'});
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      fail('In-page recording is unavailable. Use your device camera or choose a video.');
      return;
    }
    timer = setTimeout(() => {
      if (id === generation) fail('The camera didn’t open. Check camera permissions or use your device camera.');
    }, 22000);
    try {
      const options = { width:{ideal:1280}, height:{ideal:720}, frameRate:{ideal:30},
        facingMode: flip ? {exact:target} : {ideal:target} };
      let next;
      try {
        next = await navigator.mediaDevices.getUserMedia({video:options, audio:false});
      } catch (err) {
        if (!flip || id !== generation || !['OverconstrainedError','NotFoundError'].includes(err.name)) throw err;
        const devices = await navigator.mediaDevices.enumerateDevices();
        const other = devices.find(d => d.kind === 'videoinput' && d.deviceId && d.deviceId !== previous.deviceId);
        if (!other || id !== generation) throw err;
        next = await navigator.mediaDevices.getUserMedia({video:{deviceId:{exact:other.deviceId}}, audio:false});
      }
      if (id !== generation) { next.getTracks().forEach(t => t.stop()); return; }
      stream = next;
      const track = next.getVideoTracks()[0];
      const settings = track.getSettings?.() || {};
      if (flip && previous.deviceId && settings.deviceId === previous.deviceId) {
        fail('Only one camera is available. Tap Retry camera to reopen it.');
        return;
      }
      facing = settings.facingMode || target;
      track.onended = () => { if (id === generation) fail('Camera disconnected. Reopen it or choose a video.'); };
      preview.muted = true;
      preview.hidden = false;
      preview.srcObject = next;
      await preview.play();
      if (id !== generation) return;
      clearTimeout(timer);
      const name = settings.facingMode === 'user' ? 'Front camera' : settings.facingMode === 'environment' ? 'Rear camera' : 'Camera';
      controls('ready', name + ' ready. Choose hands-free or manual start.');
      beginCheck();
      $('cameraCard').scrollIntoView({block:'start'});
    } catch (e) {
      if (id !== generation) return;
      const messages = {
        NotAllowedError:'Camera permission is off. Allow camera access for this site and browser in Settings, then retry.',
        NotReadableError:'Camera busy. Close other apps using it, then retry.',
        NotFoundError:'No camera found. Choose a video from your device.'
      };
      fail(messages[e.name] && !(flip && e.name === 'NotFoundError') ? messages[e.name]
        : flip ? 'Couldn’t switch cameras. Retry to reopen the previous camera.' : 'Couldn’t open the camera. Try your device camera instead.');
    }
  }
  $('cancelDelay').onclick = () => {
    clearCues();
    controls('ready','Countdown canceled. Tap Start recording when ready.');
    beginCheck();
  };
  $('camStart').onclick = () => countdown($('delayStart').checked);
  function countdown(delay) {
    if (!stream || recorder) return;
    if (armed && ready && delay) {
      autoCounting = true;
      armed = false;
      $('frameArm').hidden = $('armNote').hidden = true;
    } else endCheck();
    voice.stop();
    if (!delay) return startRecording();
    const id = generation;
    let left = 5;
    controls('counting','Get into position. Recording starts after the countdown.');
    function tick() {
      if (id !== generation) return;
      if (!left) {
        endCheck();
        return startRecording();
      }
      voice.say(String(left));
      $('countNumber').textContent = left--;
      timer = setTimeout(tick,1000);
    }
    if (autoCounting) {
      $('countNumber').textContent = 'Ready';
      voice.say('Framing looks good.');
      timer = setTimeout(tick,1500);
    } else tick();
  }
  function startRecording() {
    if (!stream || recorder) return;
    const id = generation;
    for (const type of ['video/mp4','video/webm;codecs=vp8','video/webm',null]) {
      try {
        if (type && !MediaRecorder.isTypeSupported?.(type)) continue;
        const r = new MediaRecorder(stream, type ? {mimeType:type} : {});
        const chunks = [];
        r.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
        r.onerror = () => { if (r === recorder) fail('Recording failed. Use your device camera instead.'); };
        r.onstop = () => {
          if (id !== generation || r !== recorder) return;
          const blob = new Blob(chunks, {type:r.mimeType || chunks[0]?.type || type || ''});
          if (!blob.size) return fail('No video was recorded. Try your device camera.');
          close();
          analyze(blob, 'Recorded set');
        };
        r.start();
        recorder = r;
        controls('recording','Recording · Hold still for 2 seconds.');
        const cue = $('startCue');
        cue.hidden = false;
        cue.textContent = 'Hold still';
        voice.say('Hold still.');
        startLive();
        timer = setTimeout(() => {
          if (id !== generation || recorder !== r || r.state !== 'recording') return;
          cue.textContent = 'Begin';
          note.textContent = 'Recording · Tap Stop and review when finished.';
          voice.say('Begin.');
          timer = setTimeout(() => { cue.hidden = true; }, 1200);
        }, 2000);
        return;
      } catch { /* Try the next format, then the browser default. */ }
    }
    fail('This browser couldn’t start recording. Use your device camera instead.');
  };
  $('camStop').onclick = () => {
    if (!recorder || recorder.state !== 'recording') return;
    clearCues();
    controls('finishing','Finishing recording…');
    timer = setTimeout(() => fail('Recording stalled. Use your device camera instead.'), 15000);
    try { recorder.stop(); } catch { fail('Couldn’t finish recording. Try your device camera.'); }
  };
  $('cameraClose').onclick = close;
  $('recordBtn').onclick = $('camRetry').onclick = () => open();
  $('flipBtn').onclick = () => open(true);
  $('camChoose').onclick = () => { close(); $('fileInput').click(); };
  $('nativeBtn').onclick = () => {
    close();
    $('nativeInput').setAttribute('capture', facing);
    $('nativeInput').click();
  };
  $('nativeInput').onchange = e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) analyze(file, 'Recorded set');
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
    if (document.hidden && !recorder && !$('cameraCard').hidden) close();
  });
  window.addEventListener('pagehide', () => {
    voice.stop();
    if (!$('cameraCard').hidden) close();
  });
  return voice;
}
