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
  toggle.checked = false;
  toggle.onchange = () => {
    stop();
    $('voiceStatus').textContent = '';
    $('voiceHint').textContent = toggle.checked
      ? 'Voice on. The in-app camera will count down and tell you when to begin.'
      : 'Optional for in-app recording. No microphone needed.';
    if (toggle.checked) {
      $('delayStart').checked = true;
      say('Voice on. You’ll hear a countdown, then a cue to begin.');
    }
  };
  $('hearGuide').onclick = () => {
    if (current && $('hearGuide').textContent === 'Stop instructions') return stop();
    say('Place your phone at hip height, facing your side. Keep your head and feet in view. ' + $('cameraGuide').textContent, true);
  };
  return {say, stop};
}
