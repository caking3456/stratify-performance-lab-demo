// Only fixed filming instructions are spoken. Never pass media or account data.
export function createVoice($, host) {
  const toggle = $('voiceEnabled');
  let engine, Utterance, current;
  try {
    engine = host.speechSynthesis;
    Utterance = host.SpeechSynthesisUtterance;
  } catch { /* Voice output is optional. */ }
  function stop() {
    if (!current) return;
    current = null;
    $('hearGuide').textContent = 'Hear instructions';
    try { engine.cancel(); } catch {}
  }
  function fallback() {
    stop();
    toggle.checked = false;
    $('voiceHint').textContent = 'Voice unavailable. Follow the on-screen cues instead.';
    $('voiceStatus').textContent = $('voiceHint').textContent;
  }
  function say(text, preview = false) {
    if (!preview && !toggle.checked) return;
    stop();
    try {
      const line = new Utterance(text);
      line.lang = 'en-US';
      line.onend = () => {
        if (current !== line) return;
        current = null;
        $('hearGuide').textContent = 'Hear instructions';
      };
      line.onerror = () => { if (current === line) fallback(); };
      current = line;
      if (preview) $('hearGuide').textContent = 'Stop instructions';
      engine.speak(line);
    } catch { fallback(); }
  }
  const available = !!(engine?.speak && engine?.cancel && Utterance);
  $('voiceOptions').hidden = !available;
  // Spoken cues are on by default; turning them off (visual cues only) is remembered on this device.
  const KEY = 'stratify.voice';
  let saved = null;
  try { saved = host.localStorage?.getItem(KEY); } catch {}
  toggle.checked = available && saved !== 'off';
  const onHint = 'On: spoken rep count and cues. Turn off for visual cues only.';
  if (toggle.checked) {
    $('voiceHint').textContent = onHint;
    if ($('delayStart')) $('delayStart').checked = true;
  }
  toggle.onchange = () => {
    try { host.localStorage?.setItem(KEY, toggle.checked ? 'on' : 'off'); } catch {}
    stop();
    $('voiceStatus').textContent = '';
    $('voiceHint').textContent = toggle.checked
      ? onHint
      : 'Off: visual cues only. Rep count and cues show large on screen.';
    if (toggle.checked) {
      $('delayStart').checked = true;
      say('Voice on. You’ll hear a countdown, then a cue to begin.');
    }
  };
  $('hearGuide').onclick = () => {
    if (current && $('hearGuide').textContent === 'Stop instructions') return stop();
    say('Place your phone at hip height. ' + $('viewTip').textContent + ' ' + $('cameraGuide').textContent, true);
  };
  return {say, stop};
}
