import {setupFront} from './front-review.mjs';
import { framingSummary } from './framing.mjs';
import { setupCamera } from './camera.mjs';
/**
 * review.js — the set review screen.
 * Upload or record one set → pose tracking → reps, checks, one cue →
 * overlay playback, before/after compare, result card and exports.
 */
import { bounded, extractPose, previewSampler } from './pose-runner.js';
import { createPassportRecord } from './passport-store.mjs';
import { saveCloudAssessment } from './passport-cloud.mjs';
const assessmentIds = new WeakMap();

const A = window.StratifyAnalysis;
const S = window.StratifySample;
const R = window.StratifyRender;
const BASE = window.STRATIFY_CUE_RULES;
const $ = (id) => document.getElementById(id);
const TUNE_KEY = 'stratify.review.tuning.v1';
const GATE_KEY = 'stratify.review.gate.v1';

const state = {
  lift: $('liftSelect').value,
  variant: null,
  tuning: loadTuning(),
  set: null,             // the set on screen
  before: null, after: null,
  lastFault: {},         // lift → last cue's fault id, for "same cue as last set"
  selRep: -1,
  abort: null,
  cmpPlayers: [],
};

/* ── Helpers ── */
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.remove('show'), 3600);
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function loadTuning() { try { return JSON.parse(localStorage.getItem(TUNE_KEY)) || { rules: {} }; } catch (e) { return { rules: {} }; } }
function saveTuning() { try { localStorage.setItem(TUNE_KEY, JSON.stringify(state.tuning)); } catch (e) { /* private mode */ } }
function cfg() { return A.mergeRules(BASE, state.tuning); }
function rulesById(c) { const out = {}; for (const l of Object.values(c.lifts)) for (const r of l.rules) out[r.id] = r; return out; }
function download(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function liftName(lift, variant) {
  const l = BASE.lifts[lift];
  if (variant && variant !== 'unspecified' && l.variants) return lift === 'rdl' ? 'Romanian deadlift · '+l.variants[variant] : l.variants[variant];
  return { squat: 'Squat', rdl: 'Romanian deadlift', ohp: 'Overhead press', pulldown: 'Lat pulldown' }[lift];
}
function avg(a) { const v = a.filter(Number.isFinite); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; }
function statusClass(score) { return score == null ? 's-na' : score >= 90 ? 's-ok' : score >= 75 ? 's-near' : 's-fault'; }
function stamp() { const d = new Date(); return d.toISOString().slice(0, 16).replace(/[:T]/g, '-'); }

/* ══════════════════════════════════════════
   PLAYER  (video or drawn figure, with overlay)
   ══════════════════════════════════════════ */
class Player {
  constructor(stage, video, canvas, onFrame) {
    this.stage = stage; this.video = video; this.canvas = canvas; this.onFrame = onFrame;
    this.set = null; this.t = 0; this.rate = 1; this.playing = false; this.last = 0;
    this.loop = this.loop.bind(this);
    new ResizeObserver(() => this.fit()).observe(stage);
    video.addEventListener('loadedmetadata', () => this.fit());
    video.addEventListener('ended', () => { this.playing = false; this.onFrame && this.onFrame(this); });
  }
  load(set) {
    this.pause(); this.set = set; this.t = 0;
    if (set.videoUrl) {
      this.stage.classList.remove('no-video'); this.video.hidden = false;
      if (this.video.src !== set.videoUrl) this.video.src = set.videoUrl;
      this.video.currentTime = 0;
    } else {
      this.stage.classList.add('no-video'); this.video.hidden = true; this.video.removeAttribute('src'); this.video.load();
    }
    this.fit(); this.draw();
  }
  get duration() {
    if (!this.set) return 0;
    if (this.set.videoUrl && Number.isFinite(this.video.duration)) return this.video.duration;
    const f = this.set.pose.frames; return f.length ? f[f.length - 1].t : 0;
  }
  get time() { return this.set && this.set.videoUrl ? this.video.currentTime : this.t; }
  get frame() {
    const c = this.set && this.set.ctx; if (!c) return 0;
    return Math.max(0, Math.min(c.N - 1, Math.round(this.time * c.fps)));
  }
  seek(t) {
    t = Math.max(0, Math.min(this.duration, t));
    if (this.set && this.set.videoUrl) this.video.currentTime = t; else this.t = t;
    if (!this.playing) requestAnimationFrame(() => this.draw());
  }
  seekFrame(i) { const c = this.set.ctx; this.seek(i / c.fps + 0.001); }
  play() {
    if (!this.set) return;
    if (this.time >= this.duration - 0.05) this.seek(0);
    this.playing = true; this.last = performance.now();
    if (this.set.videoUrl) { this.video.playbackRate = this.rate; this.video.play().catch(() => {}); }
    requestAnimationFrame(this.loop);
  }
  pause() { this.playing = false; if (this.video && !this.video.paused) this.video.pause(); }
  setRate(r) { this.rate = r; this.video.playbackRate = r; }
  loop(now) {
    if (!this.playing) return;
    if (!(this.set && this.set.videoUrl)) {
      this.t += (now - this.last) / 1000 * this.rate; this.last = now;
      if (this.t >= this.duration) { this.t = this.duration; this.playing = false; }
    }
    this.draw();
    if (this.playing) requestAnimationFrame(this.loop);
  }
  fit() {
    const dpr = window.devicePixelRatio || 1;
    let w, h, x = 0, y = 0;
    if (this.set && this.set.videoUrl && this.video.videoWidth) {
      w = this.video.clientWidth; h = this.video.clientHeight; x = this.video.offsetLeft; y = this.video.offsetTop;
    } else if (this.set) {
      const ar = this.set.ctx.W / this.set.ctx.H;
      h = Math.min(this.stage.clientWidth / ar, window.innerHeight * 0.6); w = h * ar;
      this.stage.style.height = h + 'px'; x = (this.stage.clientWidth - w) / 2;
    } else return;
    if (this.set.videoUrl) this.stage.style.height = '';
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
    this.canvas.style.left = x + 'px'; this.canvas.style.top = y + 'px';
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    this.w = w; this.h = h; this.dpr = dpr;
    this.draw();
  }
  draw() {
    if (!this.set) return;
    if (this.w) {
      const g = this.canvas.getContext('2d');
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      g.clearRect(0, 0, this.w, this.h);
      if (!this.set.videoUrl) { g.fillStyle = '#161D2B'; g.fillRect(0, 0, this.w, this.h); }
      R.drawFrame(g, this.w, this.h, this.set.ctx, this.set.result, rulesById(this.set.cfg), this.frame);
    }
    this.onFrame && this.onFrame(this);
  }
}

const main = new Player($('stage'), $('video'), $('overlay'), onMainFrame);

/* ══════════════════════════════════════════
   GETTING A SET IN
   ══════════════════════════════════════════ */
function loadVideoElement(url) {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
    v.addEventListener('loadeddata', () => resolve(v), { once: true });
    v.addEventListener('error', () => reject(new Error('decode')), { once: true });
    v.src = url;
  });
}

function syncRestoredSelection() {
  // Browsers may restore select values after module initialization.
  const lift = $('liftSelect').value;
  if (!Object.hasOwn(BASE.lifts, lift)) return;
  const variant = $('variantSelect').value;
  state.variant = lift === state.lift && Object.hasOwn(BASE.lifts[lift].variants || {}, variant) ? variant : null;
  state.lift = lift;
  syncVariant();
}
// Deep link from the homepage: ?lift=rdl&variant=dumbbell (and &view=front for squats)
// opens straight at the filming step for that lift, one tap from record or upload.
function openFromLink() {
  try {
    const q = new URLSearchParams(location.search);
    const lift = q.get('lift');
    if (!lift || !Object.hasOwn(BASE.lifts, lift)) return false;
    const v = q.get('variant');
    const vars = BASE.lifts[lift].variants || {};
    if (!v || !Object.hasOwn(vars, v) || v === 'unspecified') return false;
    state.lift = $('liftSelect').value = lift;
    state.variant = v;
    syncVariant();
    if (q.get('view') === 'front' && !$('viewField').hidden) { $('angleSelect').value = 'front'; syncView(); }
    guideStep(true, true);
    return true;
  } catch (e) { return false; }
}
window.addEventListener('pageshow', () => {
  if (!state.set && !state.abort && $('cameraCard').hidden) {
    syncRestoredSelection();
    if (!openFromLink()) guideStep(false);
    renderTune();
  }
});
async function readClip(v, url, signal) {
  let ready, failed;
  try {
    await bounded(new Promise((resolve, reject) => {
      ready = () => { if (v.readyState >= 2 && v.videoWidth) resolve(); };
      failed = () => reject(new Error('decode'));
      for (const event of ['loadeddata','canplay','playing']) v.addEventListener(event, ready);
      v.addEventListener('error', failed);
      v.hidden = false;
      v.muted = true;
      v.playsInline = true;
      v.src = url;
      v.load();
      // Ask for a frame while the file selection gesture is still active.
      v.play().then(ready, ready);
    }), signal, 18000, 'decode');
  } finally {
    v.pause();
    for (const event of ['loadeddata','canplay','playing']) v.removeEventListener(event, ready);
    v.removeEventListener('error', failed);
  }
}

const phone = /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let retryClip = null;
function clipStatus(phase, title, hint, percent) {
  const panel = $('progress');
  panel.hidden = false;
  panel.dataset.phase = phase;
  $('progressText').textContent = title;
  $('clipHint').textContent = hint;
  const bar = $('clipProgress');
  bar.hidden = phase === 'error' || phase === 'stopped';
  if (percent == null) bar.removeAttribute('value');
  else bar.value = percent;
  $('cancelBtn').hidden = bar.hidden;
  $('retryBtn').hidden = !bar.hidden;
  $('lightBtn').hidden = !bar.hidden || !retryClip || retryClip.light;
}

const frontReview = setupFront($, () => cfg(), (angle, variant) => {
  main.pause();
  state.lift = $('liftSelect').value = 'squat';
  state.variant = variant;
  syncVariant();
  $('angleSelect').value = angle;
  $('progress').hidden = true;
  retryClip = null;
  guideStep(true, true);
});
// Front-view checks are open to everyone (Chris, Dec 23).
const frontBeta = true;
const isFront = () => frontBeta && state.lift === 'squat' && ['bodyweight','goblet'].includes(state.variant) && $('angleSelect').value === 'front';
function syncView() {
  $('viewField').hidden = !frontBeta || state.lift !== 'squat' || !['bodyweight','goblet'].includes(state.variant);
  if ($('viewField').hidden) $('angleSelect').value='side';
}
$('angleSelect').onchange=()=>{
  main.pause();
  $('reviewArea').hidden=true;
  state.set=null;
  frontReview.park();
  guideStep(false);
};
const guidance = {
  squat: ['Stand tall and stay still for 2 seconds.', 'Aim for 5 squats. Stand still for 2 seconds after your last rep before you stop or turn.'],
  rdl: ['Start upright with the weights visible. Hold still for 2 seconds.', 'Film one set of deadlifts. Finish upright before stopping.'],
  ohp: ['Leave room above your hands. Hold the weights at shoulder height for 2 seconds.', 'Film one set of presses. Return the weights to shoulder height before stopping.'],
  pulldown: ['Frame the full reach of your arms. Pause at the starting position for 2 seconds.', 'Film one set of pulldowns. Include the final return to the start.']
};
function guideStep(filming, move = false) {
  guideVoice.stop();
  if (!filming) {
    retryClip=null;
    $('progress').hidden=true;
  }
  $('walk').hidden = $('pickActions').hidden = !filming;
  $('walkNext').hidden = filming;
  $('sampleBtn').hidden = filming;
  $('guideHint').textContent = '';
  if (filming) {
    const front=isFront();
    $('guideTitle').textContent = liftName(state.lift,state.variant) + (front ? ' · Front view' : ' · Side view');
    $('viewTip').textContent=front ? 'Face the camera directly. Keep both hips, knees and feet visible.' : 'Place the phone directly to your side. Keep your head and feet visible.';
    $('liveHint').hidden=state.lift!=='squat';
    const diagram=document.querySelector('.walk-layout svg');
    diagram.style.display=front?'none':'';
    $('frontDiagram').hidden=!front;

    const [start, finish] = guidance[state.lift];
    $('guideStart').textContent = start;
    $('guideFinish').textContent = finish;
    $('cameraGuide').textContent = start + ' ' + finish;
  }
  if (move) {
    const target = filming ? $('guideTitle') : $('setupCard');
    target.focus({preventScroll:true});
    $(filming ? 'walk' : 'setupCard').scrollIntoView({block:'start'});
  }
}
$('guideNext').onclick = () => {
  syncRestoredSelection();
  if (state.variant === 'unspecified') {
    $('guideHint').textContent = 'Choose a variation to continue.';
    $('variantSelect').focus();
    return;
  }
  guideStep(true, true);
};
function changeExercise() {
  main.pause();
  frontReview.park();
  guideStep(false, true);
  $('guideHint').textContent = 'Choose your exercise, variation and available camera angle above.';
}
$('editLift').onclick = $('frontEdit').onclick = changeExercise;
$('anotherClip').onclick = () => {
  main.pause();
  if (!$('viewSaved').hidden) {
    state.set = null;
    $('reviewArea').hidden = true;
    $('hurtToggle').checked = false;
  }
  if (state.variant === 'unspecified') guideStep(false, true);
  else guideStep(true, true);
};

function lockSetup(busy) {
  $('pickActions').hidden = busy || $('walk').hidden;
  for (const id of ['editLift','frontEdit','frontRetry','filmSide','resumeFront']) $(id).disabled = busy;
  $('voiceEnabled').disabled = $('hearGuide').disabled = busy;
  if (busy) guideVoice.stop();
  $('guideNext').disabled = busy;
  $('anotherClip').disabled = busy;
  for (const id of ['liftSelect','variantSelect','angleSelect','modelSelect','processingSelect','poseInput','fileInput']) $(id).disabled = busy;
}

$('chooseBtn').addEventListener('click', () => { guideVoice.stop(); $('fileInput').click(); });
$('retryBtn').addEventListener('click', () => {
  if (retryClip) analyzeVideo(retryClip.blob, retryClip.label, retryClip.light);
});

$('lightBtn').onclick = () => {
  if (retryClip) analyzeVideo(retryClip.blob, retryClip.label, true);
};
async function analyzeVideo(blob, label, light = false) {
  if (state.abort) return;
  syncRestoredSelection();
  frontReview.park();
  const controller = state.abort = new AbortController();
  const signal = controller.signal;
  light = light || $('processingSelect').value === 'light';
  retryClip = { blob, label, light };
  main.pause();
  $('reviewArea').hidden = true;
  state.set = null;
  lockSetup(true);
  $('clipName').textContent = blob.name || label;
  clipStatus('opening', 'Opening video…', 'Checking that your browser can play this clip.');
  $('progress').focus({preventScroll:true});
  $('progress').scrollIntoView({block:'nearest'});
  let url, accepted = false;
  const v = $('analysisPreview');
  const compact = phone || light || $('processingSelect').value === 'mobile';
  const fps = light ? 10 : compact ? 15 : 30;
  try {
    if (!blob.size) throw new Error('empty');
    url = URL.createObjectURL(blob);
    await readClip(v, url, signal);
    if (!v.videoWidth || !v.videoHeight) throw new Error('decode');
    const pose = await extractPose(v, {
      fps, compact, cpu: light, model: light ? 'full' : $('modelSelect').value, signal,
      onReady: duration => {
        $('clipName').textContent += ' · ' + Math.ceil(duration) + ' sec' + (light ? ' · Light' : compact ? ' · Mobile' : '');
        clipStatus('model', 'Preparing movement tracking…', 'The first analysis needs an internet connection to load the tracker. Your clip stays here.');
      },
      onProgress: f => {
        const pct = Math.min(99, Math.floor(f * 100));
        clipStatus('tracking', 'Analyzing your set · ' + pct + '%', 'Keep this tab open. Longer videos can take a few minutes.', pct);
      },
    });
    if (!pose.frames.some(frame => frame.lm)) throw new Error('body');
    pose.label = label;
    if (isFront()) {
      frontReview.show(pose,url,state.variant);
      retryClip=null;
    } else if (!makeSet(pose, url, label)) throw new Error('body');
    accepted = true;
  } catch (error) {
    if (signal.aborted) {
      clipStatus('stopped', 'Analysis stopped', 'Try the same clip again or choose another video.');
    } else if (error.message === 'seek' || error.message === 'tracking') {
      clipStatus('error', 'Analysis stalled', light ? 'Try trimming to a single set or exporting a compatible MP4.' : 'Try lighter analysis with this same clip. Keep the app open and the screen awake.');
    } else if (error.message === 'empty') {
      clipStatus('error', 'This file is empty', 'Download the full video to your device, then choose it again.');
    } else if (['decode','duration'].includes(error.message)) {
      clipStatus('error', 'Couldn’t read this video', 'Try a locally saved MP4 with H.264 video. For an iPhone clip, try Safari or export a compatible copy.');
    } else if (error.message === 'body') {
      clipStatus('error', 'Couldn’t track your movement', 'Choose a well-lit clip with your whole body visible, including your feet.');
    } else if ($('progress').dataset.phase === 'model') {
      clipStatus('error', 'Couldn’t load the tracker', 'Check your connection and try again. If this continues, reload the page.');
    } else {
      clipStatus('error', 'Analysis didn’t finish', 'Try a shorter clip showing one set, or choose Standard in Advanced options.');
    }
  } finally {
    v.pause();
    v.removeAttribute('src');
    v.load();
    v.hidden = true;
    if (!accepted && url) URL.revokeObjectURL(url);
    lockSetup(false);
    state.abort = null;
  }
}
function makeSet(pose, videoUrl, label, opts) {
  opts = opts || {};
  const lift = opts.lift || state.lift, variant = opts.variant !== undefined ? opts.variant : state.variant;
  const c = cfg();
  let ctx;
  try { ctx = A.buildContext(pose, lift, c); }
  catch (e) { console.error(e); toast('Could not read a body in this video.'); return null; }
  const prevFaultId = opts.prevFaultId !== undefined ? opts.prevFaultId : (state.lastFault[lift] || null);
  const result = A.evaluate(ctx, c, { variant, prevFaultId });
  const set = { pose, videoUrl, label, lift, variant, cfg: c, ctx, result, prevFaultId };
  if (!opts.noShow) {
    state.lastFault[lift] = result.type === 'cue' ? result.faultId : null;
    showSet(set);
  }
  return set;
}

/** Re-run checks after a lift change or a tuned trigger, without re-tracking. */
function refreshSet(set, keepLift) {
  if (!set) return null;
  return makeSet(set.pose, set.videoUrl, set.label, {
    lift: keepLift ? set.lift : state.lift, variant: keepLift ? set.variant : state.variant, prevFaultId: set.prevFaultId, noShow: true,
  });
}

/* ══════════════════════════════════════════
   SHOWING A SET
   ══════════════════════════════════════════ */
function showSet(set) {
  frontReview.park();
  $('progress').hidden = true;
  retryClip = null;
  state.set = set; state.selRep = -1;
  $('reviewArea').hidden = false;
  $('playerTitle').textContent = `${liftName(set.lift, set.variant)} · ${set.label}`;
  main.load(set);
  renderCue(); renderReps(); renderChips(); renderTune();
  $('shareNote').textContent = '';
  resetSavePanel(set);
  $('reviewArea').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderCue() {
  const set = state.set; if (!set) return;
  const r = set.result, M = set.cfg.messages;
  const el = $('cueCard');
  if ($('hurtToggle').checked) {
    el.innerHTML = `<span class="rv-tag warn">Stop here</span><div class="rv-cue-main">${esc(M.pain)}</div>`;
    return;
  }
  const tag = { cue: ['cue', 'One cue for your next set'], clean: ['clean', 'Every check passed'], shaky: ['warn', 'Tracking unsure'], tooFew: ['warn', 'Not enough reps'], coach: ['warn', 'Coach review'], view: ['warn', 'Film from the side'], lying: ['warn', 'Standing presses only'] }[r.type];
  const main = r.type === 'cue' ? r.cue : r.type === 'clean' ? r.cue : r.type === 'coach' ? 'No cue for this set.' : 'No cue for this set.';
  let html = `<span class="rv-tag ${tag[0]}">${tag[1]}</span>`;
  html += `<div class="rv-cue-main">${esc(main)}</div>`;
  if (r.why) html += `<h3>Why</h3><p>${esc(r.why)}</p>`;
  if (r.next) html += `<h3>Next set</h3><p>${esc(r.next)}</p>`;
  if (r.type === 'cue' && r.second) html += `<h3>Also</h3><p><b>${esc(r.second.cue)}</b> ${esc(r.second.why)}</p>`;
  const extra = [];
  if (set.variant==='unspecified') extra.push('Choose the exercise style or equipment before saving.');
  if (r.viewNote) extra.push(esc(r.viewNote));
  if (r.trackNote) extra.push(esc(r.trackNote));
  if (r.keptNote) extra.push(esc(r.keptNote));
  if (r.loadNote) extra.push(esc(r.loadNote));
  const coach = document.documentElement.dataset.coach === 'on';
  if (coach && r.type === 'cue' && r.others && r.others.length) extra.push('Also seen, for later: ' + esc(r.others.join(', ')) + '.');
  if (coach && r.draft) extra.push('Draft cue wording, not yet confirmed by your coach.');
  if (r.tracking && !r.tracking.visAvailable) extra.push('The tracking model gave no confidence scores on this video, so shaky frames could not be flagged.');
  if (extra.length) html += `<div class="rv-extra">${extra.map((x) => `<div>${x}</div>`).join('')}</div>`;
  el.innerHTML = html;
}

function renderReps() {
  const set = state.set, r = set.result;
  const ecc = set.ctx.lift.farIs === 'eccentric';
  $('setScore').innerHTML = r.setScore != null ? `Experimental set score <b>${r.setScore}</b>` : '';
  const head = `<tr><th>Rep</th><th>${ecc ? 'Down' : 'Up'}</th><th>${ecc ? 'Up' : 'Down'}</th><th>Hold</th><th>${esc(r.keyCol.label)}</th><th>Score</th></tr>`;
  const rows = r.reps.map((rep, k) => {
    const first = ecc ? rep.ecc : rep.conc, second = ecc ? rep.conc : rep.ecc;
    return `<tr data-k="${k}" class="${k === state.selRep ? 'on' : ''}"><td>${rep.n}</td><td>${A.fmt(first, 's')}</td><td>${A.fmt(second, 's')}</td><td>${A.fmt(rep.hold, 's')}</td><td>${esc(rep.keyText)}</td><td class="${statusClass(rep.score)}">${rep.offView ? 'Not side view' : rep.score == null ? '—' : rep.score}</td></tr>`;
  }).join('');
  $('repTable').innerHTML = r.reps.length ? head + rows : '<tr><td>No full reps found in this video.</td></tr>';
  $('repTable').querySelectorAll('tr[data-k]').forEach((tr) => tr.addEventListener('click', () => selectRep(+tr.dataset.k)));
  renderChecks();
}

function renderChecks() {
  const set = state.set, r = set.result;
  const k = state.selRep >= 0 ? state.selRep : worstRep(r);
  const rep = r.reps[k];
  if (!rep) { $('repChecks').innerHTML = ''; return; }
  const title = `<div class="rv-note">Rep ${rep.n} checks${state.selRep < 0 ? ' (lowest score)' : ''}</div>`;
  const items = rep.checks.map((c) => `<div class="rv-check ${c.status}"><span>${esc(c.fault)}</span><span>${esc(c.text)}</span></div>`).join('');
  $('repChecks').innerHTML = title + items;
}

function worstRep(r) {
  let k = 0, s = Infinity;
  r.reps.forEach((rep, i) => { if (rep.score != null && rep.score < s) { s = rep.score; k = i; } });
  return k;
}

function renderChips() {
  const r = state.set.result;
  $('repChips').innerHTML = r.reps.map((rep, k) => {
    const cls = rep.score == null ? '' : rep.score >= 90 ? 'ok' : rep.score >= 75 ? 'near' : 'fault';
    return `<button class="rv-chip ${cls}${k === state.selRep ? ' on' : ''}" data-k="${k}" type="button">R${rep.n}</button>`;
  }).join('');
  $('repChips').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => selectRep(+b.dataset.k)));
}

function selectRep(k) {
  state.selRep = k;
  const rep = state.set.result.reps[k];
  main.pause(); main.seekFrame(rep.start);
  renderReps(); renderChips();
}

function onMainFrame(p) {
  const set = state.set; if (!set) return;
  const i = p.frame, info = A.frameInfo(set.ctx, i);
  const dur = p.duration || 1;
  if (!scrubbing) $('scrub').value = Math.round(p.time / dur * 1000);
  $('playBtn').textContent = p.playing ? 'Pause' : 'Play';
  const cells = [['Rep', info.rep >= 0 ? `${info.rep + 1} of ${set.result.n}` : '—'], ['Phase', info.phase]];
  if (set.lift === 'squat' || set.lift === 'rdl') cells.push(['Knee', Math.round(info.knee) + '°'], ['Hip', Math.round(info.hip) + '°']);
  else cells.push(['Elbow', Math.round(info.elbow) + '°']);
  cells.push(['Torso lean', (info.torso >= 0 ? '' : 'back ') + Math.abs(Math.round(info.torso)) + '°']);
  $('livePanel').innerHTML = cells.map(([a, b]) => `<div><small>${a}</small><b>${esc(b)}</b></div>`).join('');
  R.drawChart($('chart'), set.ctx, set.result, i);
}

/* ══════════════════════════════════════════
   PLAYER CONTROLS
   ══════════════════════════════════════════ */
let scrubbing = false;
$('playBtn').addEventListener('click', () => (main.playing ? main.pause() : main.play()));
$('stepBack').addEventListener('click', () => { main.pause(); main.seekFrame(Math.max(0, main.frame - 1)); });
$('stepFwd').addEventListener('click', () => { main.pause(); main.seekFrame(main.frame + 1); });
$('scrub').addEventListener('input', (e) => { scrubbing = true; main.pause(); main.seek(e.target.value / 1000 * main.duration); });
$('scrub').addEventListener('change', () => { scrubbing = false; });
$('speedSelect').addEventListener('change', (e) => main.setRate(+e.target.value));
$('chart').addEventListener('click', (e) => {
  if (!state.set) return;
  const rect = e.target.getBoundingClientRect();
  const f = (e.clientX - rect.left - 8) / (rect.width - 16);
  main.pause(); main.seekFrame(Math.round(Math.max(0, Math.min(1, f)) * (state.set.ctx.N - 1)));
});
$('video').addEventListener('seeked', () => main.draw());
$('video').addEventListener('timeupdate', () => { if (!main.playing) main.draw(); });

/* ══════════════════════════════════════════
   SETUP: lift, upload, record, sample
   ══════════════════════════════════════════ */
function syncVariant() {
  const l = BASE.lifts[state.lift];
  const sel = $('variantSelect');
  if (l.variants) {
    $('variantField').hidden = false;
    const keep = state.variant && l.variants[state.variant] ? state.variant : Object.keys(l.variants)[0];
    sel.innerHTML = Object.entries(l.variants).map(([k, v]) => `<option value="${k}"${k === keep ? ' selected' : ''}>${esc(v)}</option>`).join('');
    state.variant = keep;
  } else { $('variantField').hidden = true; state.variant = null; }
  syncView();
}
$('liftSelect').addEventListener('change', (e) => {
  frontReview.park(); state.lift = e.target.value; syncVariant(); guideStep(false);
  if (state.set) { const s = refreshSet(state.set, false); if (s) { state.lastFault[s.lift] = s.result.type === 'cue' ? s.result.faultId : null; showSet(s); } }
  renderTune();
});
$('variantSelect').addEventListener('change', (e) => {
  frontReview.park(); state.variant = e.target.value; syncView(); guideStep(false);
  if (state.set && state.set.lift === state.lift) { const s = refreshSet(state.set, false); if (s) showSet(s); }
});
$('fileInput').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) analyzeVideo(f, f.name.replace(/\.[^.]+$/, '')); });
$('cancelBtn').addEventListener('click', () => state.abort && state.abort.abort());
$('poseInput').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!data.frames) throw new Error('no frames');
    if (data.lift && BASE.lifts[data.lift]) { state.lift = data.lift; $('liftSelect').value = data.lift; }
    if (data.variant) state.variant = data.variant;
    syncVariant();
    makeSet(data, null, data.label || f.name.replace(/\.json$/, ''));
    toast('Pose data opened. The original video is not stored in it, so the figure is drawn on its own.');
  } catch (err) { toast('That file is not Stratify pose data.'); }
});
$('sampleBtn').addEventListener('click', () => {
  state.lift = 'squat'; $('liftSelect').value = 'squat'; state.variant='back'; syncVariant(); renderTune();
  const a = makeSet(S.PRESETS.squatFault(), null, 'Sample: fast lowering', { prevFaultId: null });
  const b = makeSet(S.PRESETS.squatFixed(), null, 'Sample: 2-second lowering', { prevFaultId: a.result.faultId, noShow: true });
  state.before = a; state.after = b; renderCompare();
  toast('Sample sets loaded. These are drawn figures, not a real lifter.');
});

// Live squat cues use the same engine and tuned cue library as the after-set review.
const guideVoice = setupCamera($, lockSetup, analyzeVideo, previewSampler,
  () => (state.lift === 'squat' ? { A, cfg: cfg(), variant: state.variant } : null));

$('hurtToggle').addEventListener('change', renderCue);

/* ══════════════════════════════════════════
   EXPORTS
   ══════════════════════════════════════════ */
function frameSourceAt(set, i) {
  // Returns an image source for frame i: a seeked copy of the video, or null.
  if (!set.videoUrl) return Promise.resolve(null);
  return loadVideoElement(set.videoUrl).then((v) => new Promise((res) => {
    v.addEventListener('seeked', () => res(v), { once: true });
    v.currentTime = i / set.ctx.fps;
  })).catch(() => null);
}
function bestFrame(set) {
  const r = set.result;
  if (!r.reps.length) return Math.floor(set.ctx.N / 2);
  return r.reps[worstRep(r)].peak;
}
function cueParts(set) {
  const r = set.result, M = set.cfg.messages;
  if ($('hurtToggle').checked && set === state.set) return { cueLabel: 'Stop here', cue: M.pain, why: '', next: '' };
  const lbl = { cue: 'One cue for your next set', clean: 'Every check passed', shaky: 'Tracking unsure', tooFew: 'Not enough reps', coach: 'Coach review', view: 'Film from the side', lying: 'Standing presses only' }[r.type];
  return { cueLabel: lbl, cue: r.type === 'cue' || r.type === 'clean' ? r.cue : 'No cue for this set.', why: r.why, next: r.next };
}

// With Passport off (the public site), this panel only holds the rep count and
// the next-step buttons, so it goes after the result instead of above it.
if (document.documentElement.dataset.passport !== 'on') {
  const panel = $('savePanel'), grid = panel && panel.parentElement.querySelector('.rv-grid');
  if (grid) grid.after(panel);
}
function resetSavePanel(set) {
  $('viewSaved').hidden = true;
  $('savePanel').hidden = !set.videoUrl;
  $('openingView').textContent = set.videoUrl ? framingSummary(set.pose, set.lift) : '';
  $('reviewStep').textContent = 'Step 3 of 3 · Check your reps';
  $('anotherClip').textContent = 'Try another clip';
  $('saveHeading').textContent = set.result.reps.length + ' reps detected' + (set.result.offViewCount ? ', ' + set.result.offViewCount + ' not side view' : '') + (document.documentElement.dataset.passport === 'on' ? ' · Not saved' : '');
  $('sideOnly').checked = $('sideOnly').disabled = false;
  $('passportSaveBtn').hidden = false;
  saveState();
}
function saveState() {
  const set = state.set;
  if (!set?.videoUrl) return;
  const blocked = $('hurtToggle').checked ? 'You marked this set as painful. Saving is off.'
    : set.variant === 'unspecified' ? 'Select a variation above to save this set.'
    : !set.result.reps.some(r => !r.shakyRep && Number.isFinite(r.ecc) && Number.isFinite(r.conc))
      ? 'No usable reps to save. Try a full side view with your feet in frame.'
    : !$('sideOnly').checked ? 'Check the rep count against your video, then confirm the side view to save.'
    : '';
  $('saveStatus').textContent = blocked || 'Only the assessment metrics will be saved. Video stays on this device.';
  $('passportSaveBtn').disabled = !!blocked;
}
$('sideOnly').addEventListener('change', saveState);
$('hurtToggle').addEventListener('change', () => {
  if (!$('sideOnly').disabled) saveState();
});
$('passportSaveBtn').addEventListener('click', async () => {
  const set = state.set;
  if (!set?.videoUrl || !$('sideOnly').checked || $('hurtToggle').checked || set.variant === 'unspecified') return;
  const button = $('passportSaveBtn');
  button.disabled = $('sideOnly').disabled = true;
  $('saveHeading').textContent = 'Saving to Passport…';
  $('saveStatus').textContent = 'Checking the saved set and rep count.';
  try {
    if (!assessmentIds.has(set.pose)) assessmentIds.set(set.pose, {id: crypto.randomUUID(), now: new Date()});
    const record = createPassportRecord(set, assessmentIds.get(set.pose));
    record.summary.cameraView = 'side';
    await saveCloudAssessment(record);
    if (state.set !== set) return;
    $('saveHeading').textContent = 'Saved to Passport · ' + record.summary.repCount + ' reps';
    $('saveStatus').textContent = 'Verified in your account. Your video stayed on this device.';
    $('reviewStep').textContent = 'Assessment complete';
    $('anotherClip').textContent = 'Record another set';
    $('viewSaved').hidden = false;
    button.hidden = true;
  } catch (err) {
    if (state.set !== set) return;
    $('saveHeading').textContent = 'Save not confirmed';
    $('sideOnly').disabled = false;
    saveState();
    $('saveStatus').textContent = err.message || 'Try saving again.';
  }
});

$('cardBtn').addEventListener('click', async () => {
  const set = state.set; if (!set) return;
  const i = bestFrame(set);
  const src = await frameSourceAt(set, i);
  const c = R.resultCard(Object.assign({
    title: `${liftName(set.lift, set.variant)} · ${set.result.n} reps`, ctx: set.ctx, result: set.result, rules: rulesById(set.cfg),
    frame: i, frameSource: src,
  }, cueParts(set)));
  c.toBlob((b) => { download(`stratify-set-${stamp()}.png`, b); $('shareNote').textContent = 'Result card saved as a picture.'; }, 'image/png');
});

$('csvBtn').addEventListener('click', () => {
  const set = state.set; if (!set) return;
  const r = set.result;
  const ids = r.reps.length ? r.reps[0].checks.map((c) => c.id) : [];
  const head = ['rep', 'lowering_s', 'lifting_s', 'hold_s', r.keyCol.metric, 'score'].concat(ids);
  const rows = r.reps.map((rep) => [rep.n, rep.ecc.toFixed(2), rep.conc.toFixed(2), rep.hold.toFixed(2), rep.key != null ? rep.key.toFixed(1) : '', rep.score == null ? '' : rep.score]
    .concat(ids.map((id) => { const c = rep.checks.find((x) => x.id === id); return c && c.value != null ? c.value.toFixed(2) : ''; })));
  const csv = [head].concat(rows).map((row) => row.join(',')).join('\n');
  download(`stratify-reps-${stamp()}.csv`, new Blob([csv], { type: 'text/csv' }));
});

$('jsonBtn').addEventListener('click', () => {
  const set = state.set; if (!set) return;
  const data = Object.assign({}, set.pose, { lift: set.lift, variant: set.variant, label: set.label, savedAt: new Date().toISOString() });
  download(`stratify-pose-${stamp()}.json`, new Blob([JSON.stringify(data)], { type: 'application/json' }));
  $('shareNote').textContent = 'Pose data saved. Open it later with "Open saved pose data" to re-run the checks without the video.';
});

$('clipBtn').addEventListener('click', async () => {
  const set = state.set; if (!set) return;
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) { toast('This browser cannot save video. Use the result card instead.'); return; }
  const W = set.ctx.W > set.ctx.H ? 1280 : 720, H = Math.round(W * set.ctx.H / set.ctx.W);
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const g = out.getContext('2d');
  const stream = out.captureStream(30);
  const types = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 6e6 } : undefined);
  const parts = []; rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const done = new Promise((res) => { rec.onstop = res; });
  const v = set.videoUrl ? await loadVideoElement(set.videoUrl) : null;
  const rules = rulesById(set.cfg);
  $('clipBtn').disabled = true; $('shareNote').textContent = 'Saving the video in real time. Keep this tab open.';
  rec.start(250);
  const dur = v ? v.duration : set.pose.frames[set.pose.frames.length - 1].t;
  const t0 = performance.now();
  if (v) { v.currentTime = 0; await v.play().catch(() => {}); }
  await new Promise((resolve) => {
    const tick = () => {
      const t = v ? v.currentTime : (performance.now() - t0) / 1000;
      const i = Math.max(0, Math.min(set.ctx.N - 1, Math.round(t * set.ctx.fps)));
      g.fillStyle = '#161D2B'; g.fillRect(0, 0, W, H);
      if (v) g.drawImage(v, 0, 0, W, H);
      R.drawFrame(g, W, H, set.ctx, set.result, rules, i);
      if (t >= dur - 0.03 || (v && v.ended)) return resolve();
      requestAnimationFrame(tick);
    };
    tick();
  });
  rec.stop(); await done;
  const ext = (rec.mimeType || '').includes('mp4') ? 'mp4' : 'webm';
  download(`stratify-overlay-${stamp()}.${ext}`, new Blob(parts, { type: rec.mimeType || 'video/webm' }));
  $('clipBtn').disabled = false; $('shareNote').textContent = 'Video with overlay saved.';
});

/* ══════════════════════════════════════════
   BEFORE AND AFTER
   ══════════════════════════════════════════ */
$('toBeforeBtn').addEventListener('click', () => { state.before = state.set; renderCompare(); toast('Set as Before.'); });
$('toAfterBtn').addEventListener('click', () => { state.after = state.set; renderCompare(); toast('Set as After.'); });

function setSummary(set) {
  const r = set.result;
  const good = r.reps.filter((x) => !x.shakyRep);
  const lowering = avg(good.map((x) => x.ecc));
  const key = avg(good.map((x) => x.key));
  return {
    score: r.setScore != null ? String(r.setScore) : '—',
    reps: String(r.n),
    lowering: lowering != null ? lowering.toFixed(1) + ' s' : '—',
    key: A.fmt(key, r.keyCol.unit), keyLabel: r.keyCol.label,
  };
}

function cmpSide(el, set, label) {
  if (!set) { el.innerHTML = `<h4>${label}</h4><div class="rv-cmp-empty">Open a set above and press "Use as ${label}".</div>`; return null; }
  const s = setSummary(set), parts = cueParts(set);
  el.innerHTML = `<h4>${label} · ${esc(set.label)}</h4>
    <div class="rv-stage"><video playsinline muted preload="auto"></video><canvas></canvas></div>
    <div class="rv-cmp-stats">
      <div>Set score<b>${s.score}</b></div>
      <div>Avg lowering<b>${s.lowering}</b></div>
      <div>Avg ${esc(s.keyLabel.toLowerCase())}<b>${s.key}</b></div>
    </div>
    <div class="rv-cmp-cue">${esc(parts.cue)}</div>`;
  const p = new Player(el.querySelector('.rv-stage'), el.querySelector('video'), el.querySelector('canvas'));
  p.load(set);
  return p;
}

function renderCompare() {
  state.cmpPlayers.forEach((p) => p && p.pause());
  const show = state.before || state.after;
  $('compareCard').hidden = !show;
  if (!show) return;
  state.cmpPlayers = [cmpSide($('cmpA'), state.before, 'Before'), cmpSide($('cmpB'), state.after, 'After')];
  if (state.before && state.after && state.before.lift !== state.after.lift) toast('Before and After are different lifts.');
}

function lineUp() {
  state.cmpPlayers.forEach((p) => {
    if (!p) return;
    const rep = p.set.result.reps[0];
    p.pause(); p.seek(rep ? Math.max(0, rep.start / p.set.ctx.fps - 0.5) : 0);
  });
}
$('cmpSync').addEventListener('click', lineUp);
$('cmpPlay').addEventListener('click', () => {
  const ps = state.cmpPlayers.filter(Boolean);
  if (ps.some((p) => p.playing)) { ps.forEach((p) => p.pause()); $('cmpPlay').textContent = 'Play both'; return; }
  lineUp(); setTimeout(() => ps.forEach((p) => p.play()), 150);
  $('cmpPlay').textContent = 'Pause both';
});
$('cmpCardBtn').addEventListener('click', async () => {
  if (!state.before || !state.after) { toast('Pick a Before and an After set first.'); return; }
  const side = async (set, label) => {
    const i = bestFrame(set); const s = setSummary(set);
    return {
      label, ctx: set.ctx, result: set.result, frame: i, frameSource: await frameSourceAt(set, i),
      lines: [`Avg lowering ${s.lowering}`, `Avg ${s.keyLabel.toLowerCase()} ${s.key}`], cue: cueParts(set).cue,
    };
  };
  const c = R.compareCard({
    title: `${liftName(state.after.lift, state.after.variant)} · before and after`,
    rules: Object.assign(rulesById(state.before.cfg), rulesById(state.after.cfg)),
    a: await side(state.before, 'Before'), b: await side(state.after, 'After'),
  });
  c.toBlob((b) => download(`stratify-before-after-${stamp()}.png`, b), 'image/png');
});

/* ══════════════════════════════════════════
   TUNE TRIGGERS
   ══════════════════════════════════════════ */
function renderTune() {
  const c = cfg();
  const lift = state.set ? state.set.lift : state.lift;
  $('tuneLift').textContent = liftName(lift);
  const unitText = { s: 's', deg: '°', pct: '% of a body length', x: '× fastest rep' };
  const tierText = { 1: 'Control', 2: 'Range', 3: 'Tempo', 4: 'Consistency' };
  const counts = {};
  if (state.set) for (const f of state.set.result.flags) counts[f.rule.id] = f;
  $('tuneList').innerHTML = c.lifts[lift].rules.map((r) => {
    const base = BASE.lifts[lift].rules.find((x) => x.id === r.id);
    const f = counts[r.id];
    const seen = f && state.set ? ` · ${f.count} of ${state.set.result.nGood} reps` : '';
    const vari = r.variants ? ` · ${r.variants.map((v) => BASE.lifts[lift].variants[v]).join(', ')} only` : '';
    return `<div class="rv-tune" data-id="${r.id}">
      <div class="rv-tune-top"><span>${esc(r.fault)} <span class="rv-tune-tier">${tierText[r.tier]}${vari}${seen}</span></span>
        <label><input type="checkbox" data-role="on" ${r.off ? '' : 'checked'}> On</label></div>
      <div class="rv-tune-val">Fault when ${r.op === 'gt' ? 'above' : 'below'}
        <input type="number" step="${r.unit === 's' || r.unit === 'x' ? 0.1 : 1}" value="${r.trigger}" data-role="trigger" class="${r.trigger !== base.trigger ? 'changed' : ''}"> ${unitText[r.unit]}
        <span class="rv-tune-tier">(start ${base.trigger})</span></div>
      ${r.fine ? `<div class="rv-tune-fine">Not a fault: ${esc(r.fine)}</div>` : ''}
    </div>`;
  }).join('');
  $('tuneList').querySelectorAll('.rv-tune').forEach((row) => {
    const id = row.dataset.id;
    row.querySelector('[data-role=trigger]').addEventListener('change', (e) => {
      const v = parseFloat(e.target.value);
      if (!Number.isFinite(v)) return;
      state.tuning.rules[id] = Object.assign({}, state.tuning.rules[id], { trigger: v });
      applyTuning();
    });
    row.querySelector('[data-role=on]').addEventListener('change', (e) => {
      state.tuning.rules[id] = Object.assign({}, state.tuning.rules[id], { off: !e.target.checked });
      applyTuning();
    });
  });
}
function applyTuning() {
  saveTuning();
  if (state.set) {
    const keepRep = state.selRep;
    const s = refreshSet(state.set, true);
    if (s) { state.set = s; state.selRep = keepRep; main.set = s; resetSavePanel(s); main.draw(); renderCue(); renderReps(); renderChips(); }
  }
  if (state.before) state.before = refreshSet(state.before, true) || state.before;
  if (state.after) state.after = refreshSet(state.after, true) || state.after;
  renderCompare(); renderTune();
}
function openTune(open) { $('tuneDrawer').hidden = !open; if (open) renderTune(); }
$('navTune').addEventListener('click', () => openTune($('tuneDrawer').hidden));
$('navTuneMobile').addEventListener('click', () => openTune($('tuneDrawer').hidden));
$('tuneClose').addEventListener('click', () => openTune(false));
$('tuneReset').addEventListener('click', () => {
  const lift = state.set ? state.set.lift : state.lift;
  for (const r of BASE.lifts[lift].rules) delete state.tuning.rules[r.id];
  applyTuning(); toast('Triggers for this lift are back to the starting values.');
});
$('tuneCopy').addEventListener('click', async () => {
  const text = JSON.stringify(state.tuning, null, 2);
  try { await navigator.clipboard.writeText(text); toast('Changed triggers copied.'); }
  catch (e) { download('stratify-tuning.json', new Blob([text], { type: 'application/json' })); }
});

/* ══════════════════════════════════════════
   START
   ══════════════════════════════════════════ */
function closeGate() { $('gate').hidden = true; try { sessionStorage.setItem(GATE_KEY, '1'); } catch (e) { /* ignore */ } }
$('gateBtn').addEventListener('click', closeGate);
try { if (sessionStorage.getItem(GATE_KEY)) $('gate').hidden = true; } catch (e) { /* ignore */ }
syncVariant();
renderTune();
window.addEventListener('keydown', (e) => {
  if (e.target.matches('input, select, textarea, button') || !$('cameraCard').hidden || !state.set) return;
  if (e.key === ' ') { e.preventDefault(); main.playing ? main.pause() : main.play(); }
  if (e.key === 'ArrowLeft') { main.pause(); main.seekFrame(Math.max(0, main.frame - 1)); }
  if (e.key === 'ArrowRight') { main.pause(); main.seekFrame(main.frame + 1); }
});

