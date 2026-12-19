import { listPassportRecords } from '../review/js/passport-store.mjs';
import { comparableGroups, metricsFor, metricTrend, trackingText, metricLabel, variantName } from './passport-metrics.mjs';
import { getPassportClient, listCloudAssessments, deleteCloudAssessment } from '../review/js/passport-cloud.mjs';
const demo = new URLSearchParams(location.search).get('demo') === '1';
let records = [], signedIn = false, historyLoaded = false, generation = 0, client;
let selectedGroup = null, selectedMetric = null;
const $ = (id) => document.getElementById(id);
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dateText = (value) => { const d = new Date(value); return Number.isNaN(d.getTime()) ? 'Date unavailable' : d.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}); };
const valueText = (value, suffix='') => Number.isFinite(value) ? value + suffix : '—';
const shortDate = value => new Date(value).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
function setOptions(select, options, selected) {
  select.replaceChildren(...options.map(option => {
    const el = document.createElement('option'); el.value=option.id; el.textContent=option.label; return el;
  }));
  if (options.some(o=>o.id===selected)) select.value=selected;
  return select.value;
}
function renderTrends() {
  const visible=(demo || signedIn) && historyLoaded;
  $('trendSection').hidden=!visible;
  if (!visible) {
    $('trendExercise').replaceChildren(); $('trendMetric').replaceChildren();
    $('trendChart').replaceChildren();
    ['trendBaseline','trendLatest','trendChange','trendCount','trendMeta','trendChartNote'].forEach(id=>$(id).textContent='');
    selectedGroup=selectedMetric=null; return;
  }
  const groups=comparableGroups(records);
  $('trendEmpty').hidden=groups.length>0;
  $('trendPanel').hidden=!groups.length;
  if (!groups.length) return;
  selectedGroup=setOptions($('trendExercise'),groups.map(g=>({id:g.id,label:g.label+' · '+g.engine+' / '+g.methodology})),selectedGroup);
  const group=groups.find(g=>g.id===selectedGroup);
  selectedMetric=setOptions($('trendMetric'),metricsFor(group),selectedMetric);
  const trend=metricTrend(group,selectedMetric);
  $('trendMeta').textContent=demo ? 'Fictional data · six weekly assessments' : group.engine+' / '+group.methodology+' · unverified video-based estimates';
  $('trendBaseline').textContent=trend?valueText(trend.baseline,trend.unit):'—';
  $('trendLatest').textContent=trend?valueText(trend.latest,trend.unit):'—';
  $('trendChange').textContent=trend?.change!=null?(trend.change>0?'+':'')+valueText(trend.change,trend.unit==='/100'?' points':trend.unit):'—';
  $('trendCount').textContent=trend?.points.length ?? '0';
  $('trendSingle').hidden=!trend || trend.points.length>1;
  const points=trend?.points.slice(-12)||[];
  const max=Math.max(1,...points.map(p=>Math.abs(p.value)));
  const chart=$('trendChart');
  chart.replaceChildren();
  for (const p of points) {
    const col=document.createElement('div'); col.className='passport-trend-column';
    const value=document.createElement('span'); value.className='passport-trend-value'; value.textContent=valueText(p.value,trend.unit);
    const track=document.createElement('div'); track.className='passport-trend-track';
    const fill=document.createElement('div'); fill.className='passport-trend-fill'; fill.style.height=Math.max(0,Math.min(100,Math.abs(p.value)/max*100))+'%';
    track.append(fill); const date=document.createElement('time'); date.dateTime=p.date; date.textContent=shortDate(p.date);
    col.append(value,track,date); chart.append(col);
  }
  $('trendChartNote').textContent=points.length ? 'Recent '+points.length+' of '+trend.points.length+' comparable assessments · bars scaled from zero to the largest displayed value.' : '';
}
$('trendExercise').addEventListener('change',e=>{selectedGroup=e.target.value;selectedMetric=null;renderTrends();});
$('trendMetric').addEventListener('change',e=>{selectedMetric=e.target.value;renderTrends();});
function render() {

  $('totalAssessments').textContent = records.length;
  $('exerciseCount').textContent = new Set(records.map((r) => r.exercise?.id).filter(Boolean)).size;
  $('latestAssessment').textContent = records.length ? shortDate(records[0].assessedAt) : '—';
  $('emptyState').hidden = !signedIn || !historyLoaded || records.length > 0;
  renderTrends();
  $('assessmentList').innerHTML = records.map((r) => {
    const s = r.summary || {};
    const key = s.keyMetric || {};
    return `<article class="passport-entry">
      <div class="passport-entry-head"><div><h3>${escapeHtml(r.exercise?.name || 'Movement assessment')}${r.exercise?.variant ? ' · ' + escapeHtml(variantName(r.exercise.variant)) : ''}${s.cameraView==='front'?' · Front view (beta)':s.cameraView==='side'?' · Side view':''}</h3><div class="passport-date">${escapeHtml(dateText(r.assessedAt))}</div></div><span class="passport-badge">${escapeHtml(demo ? 'Sample' : r.status === 'review_required' ? 'Needs review · unverified' : 'Unverified assessment')}</span></div>
      <div class="passport-metrics">
        <div class="passport-metric"><span>Reps</span><strong>${valueText(s.repCount)}</strong></div>
        <div class="passport-metric"><span>Experimental score</span><strong>${valueText(s.setScore, s.setScore == null ? '' : '/100')}</strong></div>
        <div class="passport-metric"><span>Avg lowering</span><strong>${valueText(s.averageLoweringSeconds, ' s')}</strong></div>
        <div class="passport-metric"><span>${escapeHtml(metricLabel(key))}</span><strong>${valueText(key.average, key.unit === 'deg' ? '°' : key.unit ? ' ' + escapeHtml(key.unit) : '')}</strong></div>
      </div>
      <div class="passport-date passport-entry-quality">Tracking: ${escapeHtml(trackingText(s))} · ${escapeHtml(r.assessmentEngineVersion || 'Version unavailable')}</div>
      <div class="passport-cue">${s.cue ? '<strong>Next-set cue:</strong> ' + escapeHtml(s.cue) : 'No cue recorded for this set.'}</div>
      <div class="passport-entry-actions"><button class="card-action" type="button" data-delete="${escapeHtml(r.assessmentId)}">Delete assessment</button></div>
    </article>`;
  }).join('');
  if (demo) $('assessmentList').querySelectorAll('.passport-entry-actions,.passport-cue').forEach(el=>el.remove());
}

function downloadRecords(items, filename) {
  const data = JSON.stringify({schemaVersion:1,exportedAt:new Date().toISOString(),records:items},null,2);
  const url = URL.createObjectURL(new Blob([data],{type:'application/json'}));
  const a = document.createElement('a'); a.href=url; a.download=filename; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const status = message => { $('authStatus').textContent = message; };
async function refresh(session) {
  const token = ++generation;
  signedIn = !!session?.user;
  records = []; historyLoaded = false;
  $('accountPanel').hidden = !signedIn;
  $('authForm').hidden = signedIn;
  $('accountEmail').textContent = session?.user?.email || '';
  $('exportPassport').disabled = true;
  render();
  if (!signedIn) { status('Sign in to view your private cloud history.'); return; }
  status('Loading your history…');
  try {
    const rows = await listCloudAssessments();
    if (generation !== token) return;
    records = rows; historyLoaded = true;
    $('exportPassport').disabled = false;
    status('Connected to development database. Your measurements are not clinically validated.');
    render();
  } catch (error) { if (generation === token) status(error.message); }
}
$('assessmentList').addEventListener('click', async event => {
  const button = event.target.closest('[data-delete]');
  if (!button || !signedIn || !window.confirm('Permanently delete this cloud assessment and its repetitions?')) return;
  const token = generation;
  button.disabled = true;
  try {
    await deleteCloudAssessment(button.dataset.delete);
    if (token !== generation) return;
    records = records.filter(r=>r.assessmentId !== button.dataset.delete);
    render();
  } catch(error) { if (token === generation) { status(error.message); button.disabled = false; } }
});
$('exportPassport').addEventListener('click', () => {
  if (signedIn) downloadRecords(records, 'stratify-movement-passport.json');
});
$('exportLegacy').hidden = demo || listPassportRecords().length === 0;
$('exportLegacy').addEventListener('click', () => {
  if (window.confirm('Export older device-only data? This may belong to a different device user.')) downloadRecords(listPassportRecords(),'stratify-legacy-browser-passport.json');
});
async function authenticate(signUp) {
  if (!client || !$('authForm').reportValidity()) return;
  const email = $('authEmail').value.trim(), password = $('authPassword').value;
  $('authPassword').value = '';
  status(signUp ? 'Creating account…' : 'Signing in…');
  try {
    const {data,error} = signUp
      ? await client.auth.signUp({email,password,options:{emailRedirectTo:location.origin+location.pathname}})
      : await client.auth.signInWithPassword({email,password});
    if (error) throw error;
    if (data.session) await refresh(data.session);
    else status('Check your email to confirm your test account. Then return here and sign in.');
  } catch(error) { status(error.message || 'Authentication failed.'); }
}
$('authForm').addEventListener('submit', e=>{e.preventDefault();void authenticate(false);});
$('signUp').addEventListener('click', ()=>void authenticate(true));
$('signOut').addEventListener('click', async ()=>{
  if (!client) return;
  await refresh(null);
  const {error} = await client.auth.signOut();
  if (error) status('Sign-out could not be confirmed. Close this tab and retry.');
});
(async()=>{
  try {
    if (demo) {
      $('authSection').hidden = true;
      $('demoNotice').hidden = false;
      $('exportPassport').hidden = true;
      document.querySelector('.passport-intro h1').textContent = 'Sample Movement Passport';
      const {demoRecords} = await import('./demo.mjs');
      records = demoRecords();
      historyLoaded = true;
      render();
      return;
    }
    client = await getPassportClient();
    const {data,error} = await client.auth.getSession();
    if (error) throw error;
    await refresh(data.session);
    client.auth.onAuthStateChange((event,session)=>{
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') setTimeout(()=>void refresh(session),0);
    });
  } catch(error) { if (demo) { $('demoNotice').querySelector('p').textContent='Sample data could not load. Please reload.'; return; } status('Could not connect to the development service. Please reload and try again.'); }
})();
render();
