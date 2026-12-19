import { createVoice } from './voice.mjs';
// Each preview has an owner. Close, flip and navigation invalidate pending callbacks.
export function setupCamera($, lock, analyze) {
  const voice = createVoice($, window);
  const preview = $('cameraPreview');
  const note = $('camNote');
  let generation = 0, stream, recorder, timer, facing = 'environment';
  function clearCues() {
    clearTimeout(timer);
    voice.stop();
    $('startCue').hidden = true;
  }
  function reset() {
    generation++;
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
      controls('ready', name + ' ready. Frame your whole body, then tap Start recording.');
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
  };
  $('camStart').onclick = () => {
    if (!$('delayStart').checked) return startRecording();
    const id = generation;
    let left = 5;
    controls('counting','Get into position. Recording starts after the countdown.');
    function tick() {
      if (id !== generation) return;
      if (!left) return startRecording();
      voice.say(String(left));
      $('countNumber').textContent = left--;
      timer = setTimeout(tick,1000);
    }
    tick();
  };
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
  window.addEventListener('pagehide', () => {
    voice.stop();
    if (!$('cameraCard').hidden) close();
  });
  return voice;
}
