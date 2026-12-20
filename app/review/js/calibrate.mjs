/**
 * calibrate.mjs — coach calibration page.
 * Add your own side-view sets, mark which reps you would cue, and save the
 * triggers that match your calls. Clips and tracking stay on this device.
 */
import { extractPose } from './pose-runner.js';

const A = window.StratifyAnalysis;
const R = window.StratifyRender;
const C = window.StratifyCalibrate;
const BASE = window.STRATIFY_CUE_RULES;
const TUNE_KEY = 'stratify.review.tuning.v1'; // same key Set review reads
const $ = (id) => document.getElementById(id);

const state = { sets: [], labels: {}, triggers: {}, sel: null, busy: false, nextId: 1 };

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200); }
function loadTuning() { try { return JSON.parse(localStorage.getItem(TUNE_KEY)) || { rules: {} }; } catch (e) { return { rules: {} }; } }
function lift() { return $('calLift').value; }
function variant() { const v = $('calVariant').value; return v || null; }
function savedCfg() { return C.allOn(A.mergeRules(BASE, loadTuning())); }
function currentCfg() { return A.mergeRules(savedCfg(), { rules: Object.fromEntries(Object.entries(state.triggers).map(([id, trigger]) => [id, { trigger }])) }); }
function rules() { return C.repRules(currentCfg(), lift(), variant()); }
function status(text) { $('calStatus').textContent = text; }

/* ── Lift and variant ── */
function fillVariants() {
  const v = BASE.lifts[lift()].variants;
  const sel = $('calVariant');
  sel.innerHTML = v ? Object.entries(v).filter(([k]) => k !== 'unspecified').map(([k, label]) => `<option value="${k}">${esc(label)}</option>`).join('') : '<option value="">Standard</option>';
  sel.disabled = !v;
}
$('calLift').addEventListener('change', () => { fillVariants(); state.triggers = {}; state.sel = null; reanalyse(); });
$('calVariant').addEventListener('change', () => { state.sel = null; reanalyse(); });

/* ── Adding sets ── */
function addPose(name, pose, videoUrl) {
  if (!pose || !Array.isArray(pose.frames) || !pose.frames.some((f) => f && f.lm)) { toast(`${name}: no body found.`); return; }
  state.sets.push({ id: 's' + state.nextId++, name, pose, videoUrl });
}

function loadVideo(v, url) {
  return new Promise((resolve, reject) => {
    const done = () => { if (v.readyState >= 2 && v.videoWidth) { cleanup(); resolve(); } };
    const fail = () => { cleanup(); reject(new Error('decode')); };
    const timer = setTimeout(fail, 20000);
    function cleanup() { clearTimeout(timer); v.removeEventListener('loadeddata', done); v.removeEventListener('error', fail); }
    v.addEventListener('loadeddata', done); v.addEventListener('error', fail);
    v.src = url; v.load();
  });
}

$('calFiles').addEventListener('change', async (e) => {
  const files = [...e.target.files]; e.target.value = '';
  if (!files.length || state.busy) return;
  state.busy = true;
  const v = document.createElement('video'); v.muted = true; v.playsInline = true;
  for (const [k, f] of files.entries()) {
    const name = f.name.replace(/\.[^.]+$/, '');
    const url = URL.createObjectURL(f);
    try {
      status(`Tracking ${name} (${k + 1} of ${files.length})…`);
      await loadVideo(v, url);
      const pose = await extractPose(v, { fps: 30, model: 'full', onProgress: (p) => status(`Tracking ${name} (${k + 1} of ${files.length}) · ${Math.floor(p * 100)}%`) });
      addPose(name, pose, url);
    } catch (err) {
      URL.revokeObjectURL(url);
      toast(`${name}: couldn't read this video. Try a locally saved MP4.`);
    }
  }
  v.removeAttribute('src'); v.load();
  state.busy = false;
  reanalyse();
});

$('calPoseFiles').addEventListener('change', async (e) => {
  const files = [...e.target.files]; e.target.value = '';
  for (const f of files) {
    try { addPose(f.name.replace(/\.json$/i, ''), JSON.parse(await f.text()), null); }
    catch (err) { toast(`${f.name}: not a tracking file.`); }
  }
  reanalyse();
});

/* ── Analysis ── */
function reanalyse() {
  const cfg = currentCfg();
  for (const s of state.sets) {
    try {
      s.ctx = A.buildContext(s.pose, lift(), cfg);
      s.result = A.evaluate(s.ctx, cfg, { variant: variant() || undefined });
    } catch (err) { s.ctx = s.result = null; }
  }
  renderSets(); renderRules(); drawPreview();
}

function renderSets() {
  const ok = state.sets.filter((s) => s.result);
  const reps = ok.reduce((n, s) => n + s.result.reps.length, 0);
  status(state.sets.length ? `${state.sets.length} set(s), ${reps} rep(s) found.` : 'No sets yet.');
  $('calSets').innerHTML = state.sets.map((s) => {
    const r = s.result;
    const info = !r ? 'no reps found' : `${r.n} reps${r.offViewCount ? `, ${r.offViewCount} not side view` : ''}${r.type === 'view' ? ', filmed from the front or back' : ''}`;
    return `<li data-id="${s.id}"><b>${esc(s.name)}</b> ${esc(info)}
      <button type="button" data-act="save" title="Save tracking file to this device">Save tracking</button>
      <button type="button" data-act="drop" title="Remove">Remove</button></li>`;
  }).join('');
  $('calSets').querySelectorAll('li').forEach((li) => {
    const s = state.sets.find((x) => x.id === li.dataset.id);
    li.querySelector('[data-act=drop]').onclick = () => {
      if (s.videoUrl) URL.revokeObjectURL(s.videoUrl);
      state.sets = state.sets.filter((x) => x !== s);
      if (state.sel && state.sel.setId === s.id) state.sel = null;
      reanalyse();
    };
    li.querySelector('[data-act=save]').onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(s.pose)], { type: 'application/json' }));
      a.download = `${s.name}-tracking.json`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    };
  });
  const any = ok.some((s) => s.result.reps.length);
  $('calWork').hidden = !any;
  $('calSaveBar').hidden = !any;
}

/* ── Rules ── */
const UNIT = { s: ' s', deg: '°', pct: '%', x: '×' };
function fmt(v, unit) { return v == null ? '—' : (unit === 's' || unit === 'x' ? v.toFixed(2) : Math.round(v)) + (UNIT[unit] || ''); }

function renderRules() {
  const rs = rules();
  const items = C.collect(state.sets.filter((s) => s.result).map((s) => ({ id: s.id, name: s.name, result: s.result })), rs);
  const saved = savedCfg();
  $('calRules').innerHTML = rs.map((rule) => {
    const list = items[rule.id];
    const labels = state.labels[rule.id] || {};
    const trig = rule.trigger;
    const start = saved.lifts[lift()].rules.find((r) => r.id === rule.id).trigger;
    const a = C.agreement(list, rule, trig, labels);
    const sug = C.suggest(list, rule, labels, trig);
    const vals = list.filter((it) => !it.excluded).map((it) => it.value).concat([trig]);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = (hi - lo) * 0.1 || (C.STEP[rule.unit] || 1) * 5; lo -= pad; hi += pad;
    const X = (v) => ((v - lo) / (hi - lo)) * 100;
    const dots = list.filter((it) => !it.excluded).map((it) => {
      const l = labels[it.key];
      const sel = state.sel && state.sel.key === it.key ? ' sel' : '';
      return `<button type="button" class="dot${l === true ? ' cue' : l === false ? ' fine' : ''}${sel}" style="left:${X(it.value)}%" data-key="${it.key}" title="${esc(it.name)} rep ${it.rep}: ${fmt(it.value, rule.unit)}"></button>`;
    }).join('');
    const step = C.STEP[rule.unit] || 1;
    const rows = list.map((it) => {
      const l = labels[it.key];
      const flagged = !it.excluded && (rule.op === 'gt' ? it.value > trig : it.value < trig);
      const miss = !it.excluded && l !== undefined && l !== flagged;
      return `<tr data-key="${it.key}" class="${state.sel && state.sel.key === it.key ? 'sel' : ''}${miss ? ' miss' : ''}">
        <td>${esc(it.name)} · ${it.rep}</td><td>${fmt(it.value, rule.unit)}</td>
        <td class="${it.excluded ? 'na' : flagged ? 'flag' : 'ok'}">${it.excluded ? esc(it.why) : flagged ? 'Cue' : 'Pass'}</td>
        <td>${it.excluded ? '' : `<span class="cal-call"><button type="button" data-call="cue" class="${l === true ? 'on-cue' : ''}">I'd cue it</button><button type="button" data-call="fine" class="${l === false ? 'on-fine' : ''}">Fine</button></span>`}</td></tr>`;
    }).join('');
    return `<div class="card cal-rule" data-id="${rule.id}">
      <h2>${esc(rule.fault)}</h2>
      <div class="cal-sub">Cue when the reading is ${rule.op === 'gt' ? 'above' : 'below'} the trigger. Library start: ${fmt(start, rule.unit)}.${rule.fine ? ' Not a fault: ' + esc(rule.fine) : ''}</div>
      <div class="cal-strip">${dots}<div class="line" style="left:${X(trig)}%"><span>${fmt(trig, rule.unit)}</span></div></div>
      <div class="cal-axis"><span>${fmt(lo, rule.unit)}</span><span>${fmt(hi, rule.unit)}</span></div>
      <div class="cal-ctrl">
        <label>Trigger <input type="number" data-role="num" step="${step}" value="${trig}"></label>
        <input type="range" data-role="range" min="${(Math.floor(lo / step) * step).toFixed(2)}" max="${(Math.ceil(hi / step) * step).toFixed(2)}" step="${step}" value="${trig}" aria-label="Trigger for ${esc(rule.fault)}">
        ${sug && sug.trigger !== trig ? `<button type="button" class="btn btn-ghost" data-role="use">Use ${fmt(sug.trigger, rule.unit)} (matches ${sug.agree} of ${sug.total})</button>` : ''}
      </div>
      <div class="cal-score">Flags <b>${a.flagged} of ${a.usable}</b> reps. ${a.total ? `Matches your call on <b>${a.agree} of ${a.total}</b> marked reps.` : 'Mark a few reps to compare with your calls.'}</div>
      <details><summary>Reps</summary><table class="cal-table"><tr><th>Set · rep</th><th>Reading</th><th>At this trigger</th><th>Your call</th></tr>${rows}</table></details>
    </div>`;
  }).join('') || '<div class="card rv-note">This lift has no per-rep checks for this style.</div>';

  $('calRules').querySelectorAll('.cal-rule').forEach((card) => {
    const id = card.dataset.id;
    const rule = rs.find((r) => r.id === id);
    const setTrig = (v) => { if (Number.isFinite(v)) { state.triggers[id] = v; reanalyse(); } };
    card.querySelector('[data-role=num]').addEventListener('change', (e) => setTrig(parseFloat(e.target.value)));
    const range = card.querySelector('[data-role=range]');
    range.addEventListener('input', (e) => { card.querySelector('[data-role=num]').value = e.target.value; });
    range.addEventListener('change', (e) => setTrig(parseFloat(e.target.value)));
    const use = card.querySelector('[data-role=use]');
    if (use) use.addEventListener('click', () => {
      const s = C.suggest(items[id], rule, state.labels[id] || {}, rule.trigger);
      if (s) setTrig(s.trigger);
    });
    card.querySelectorAll('.dot').forEach((d) => d.addEventListener('click', () => select(d.dataset.key, id)));
    card.querySelectorAll('tr[data-key]').forEach((tr) => {
      tr.addEventListener('click', (e) => { if (!e.target.closest('button')) select(tr.dataset.key, id); });
      tr.querySelectorAll('[data-call]').forEach((b) => b.addEventListener('click', () => {
        const L = state.labels[id] = state.labels[id] || {};
        const want = b.dataset.call === 'cue';
        if (L[tr.dataset.key] === want) delete L[tr.dataset.key]; else L[tr.dataset.key] = want;
        select(tr.dataset.key, id, true);
      }));
    });
  });
  // Keep open tables open after a re-render.
  if (state.open) for (const id of state.open) { const d = document.querySelector(`.cal-rule[data-id="${id}"] details`); if (d) d.open = true; }
  document.querySelectorAll('.cal-rule details').forEach((d) => d.addEventListener('toggle', () => {
    state.open = [...document.querySelectorAll('.cal-rule details')].filter((x) => x.open).map((x) => x.closest('.cal-rule').dataset.id);
  }));
}

function select(key, ruleId, keepOpen) {
  const [setId, n] = key.split(':');
  state.sel = { key, setId, rep: +n, ruleId };
  if (keepOpen) state.open = [...new Set([...(state.open || []), ruleId])];
  renderRules(); drawPreview();
}

/* ── Preview: the rep's far frame (bottom of a squat, top of a press) ── */
async function drawPreview() {
  const cv = $('calCanvas'), g = cv.getContext('2d');
  const s = state.sel && state.sets.find((x) => x.id === state.sel.setId);
  const rep = s && s.result && s.result.reps.find((r) => r.n === state.sel.rep);
  if (!rep) { g.fillStyle = '#161D2B'; g.fillRect(0, 0, cv.width, cv.height); $('calPreviewTitle').textContent = 'Pick a rep to see it'; return; }
  const i = rep.peak != null ? rep.peak : rep.arrive;
  const ratio = s.ctx.H / s.ctx.W;
  cv.width = 360; cv.height = Math.round(360 * ratio);
  $('calPreviewTitle').textContent = `${s.name} · rep ${rep.n}`;
  g.fillStyle = '#161D2B'; g.fillRect(0, 0, cv.width, cv.height);
  if (s.videoUrl) {
    const v = $('calVideo');
    try {
      if (v.dataset.src !== s.videoUrl) { await loadVideo(v, s.videoUrl); v.dataset.src = s.videoUrl; }
      await new Promise((resolve) => { const done = () => { v.removeEventListener('seeked', done); resolve(); }; v.addEventListener('seeked', done); v.currentTime = s.ctx.t[i]; setTimeout(done, 3000); });
      g.drawImage(v, 0, 0, cv.width, cv.height);
    } catch (err) { /* draw the figure alone */ }
  }
  const byId = {}; for (const l of Object.values(currentCfg().lifts)) for (const r of l.rules) byId[r.id] = r;
  R.drawFrame(g, cv.width, cv.height, s.ctx, s.result, byId, i);
}

/* ── Save ── */
function changed() {
  const saved = savedCfg();
  const out = {};
  for (const r of rules()) {
    const was = saved.lifts[lift()].rules.find((x) => x.id === r.id).trigger;
    if (state.triggers[r.id] !== undefined && state.triggers[r.id] !== was) out[r.id] = state.triggers[r.id];
  }
  return out;
}
$('calSave').addEventListener('click', () => {
  const t = changed();
  if (!Object.keys(t).length) { $('calSaveNote').textContent = 'No trigger changes to save.'; return; }
  try {
    localStorage.setItem(TUNE_KEY, JSON.stringify(C.applyTriggers(loadTuning(), t)));
    $('calSaveNote').textContent = `Saved ${Object.keys(t).length} trigger(s). Set review on this device now uses them.`;
    state.triggers = {};
    reanalyse();
  } catch (err) { $('calSaveNote').textContent = 'This browser blocked saving. Use Copy triggers instead.'; }
});
$('calCopy').addEventListener('click', async () => {
  const rs = rules();
  const items = C.collect(state.sets.filter((s) => s.result).map((s) => ({ id: s.id, name: s.name, result: s.result })), rs);
  const report = { lift: lift(), variant: variant(), sets: state.sets.length, rules: rs.map((r) => {
    const a = C.agreement(items[r.id], r, r.trigger, state.labels[r.id] || {});
    return { id: r.id, trigger: r.trigger, flagged: a.flagged, usableReps: a.usable, matchesYourCalls: a.total ? `${a.agree} of ${a.total}` : null };
  }) };
  const text = JSON.stringify(report, null, 2);
  try { await navigator.clipboard.writeText(text); $('calSaveNote').textContent = 'Copied. Paste it to Claude to make these the defaults.'; }
  catch (err) { $('calSaveNote').textContent = 'Copy was blocked by this browser.'; }
});

fillVariants();
reanalyse();
