import { listPassportRecords } from '../review/js/passport-store.mjs';
import { getPassportClient, listCloudAssessments, deleteCloudAssessment } from '../review/js/passport-cloud.mjs';
let records = [], signedIn = false, generation = 0, client;
const $ = (id) => document.getElementById(id);
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dateText = (value) => { const d = new Date(value); return Number.isNaN(d.getTime()) ? 'Date unavailable' : d.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}); };
const valueText = (value, suffix='') => Number.isFinite(value) ? value + suffix : '—';
function render() {

  $('totalAssessments').textContent = records.length;
  $('exerciseCount').textContent = new Set(records.map((r) => r.exercise?.id).filter(Boolean)).size;
  $('latestAssessment').textContent = records.length ? dateText(records[0].assessedAt).split(',')[0] : '—';
  $('emptyState').hidden = !signedIn || records.length > 0;
  $('assessmentList').innerHTML = records.map((r) => {
    const s = r.summary || {};
    const key = s.keyMetric || {};
    return `<article class="passport-entry">
      <div class="passport-entry-head"><div><h3>${escapeHtml(r.exercise?.name || 'Movement assessment')}${r.exercise?.variant ? ' · ' + escapeHtml(r.exercise.variant) : ''}</h3><div class="passport-date">${escapeHtml(dateText(r.assessedAt))}</div></div><span class="passport-badge">${escapeHtml(r.status === 'review_required' ? 'Needs review · unverified' : 'Unverified assessment')}</span></div>
      <div class="passport-metrics">
        <div class="passport-metric"><span>Reps</span><strong>${valueText(s.repCount)}</strong></div>
        <div class="passport-metric"><span>Set score</span><strong>${valueText(s.setScore, s.setScore == null ? '' : '/100')}</strong></div>
        <div class="passport-metric"><span>Avg lowering</span><strong>${valueText(s.averageLoweringSeconds, ' s')}</strong></div>
        <div class="passport-metric"><span>${escapeHtml(key.label || 'Key metric')}</span><strong>${valueText(key.average, key.unit === 'deg' ? '°' : key.unit ? ' ' + key.unit : '')}</strong></div>
      </div>
      <div class="passport-cue">${s.cue ? '<strong>Next-set cue:</strong> ' + escapeHtml(s.cue) : 'No cue recorded for this set.'}</div>
      <div class="passport-entry-actions"><button class="card-action" type="button" data-delete="${escapeHtml(r.assessmentId)}">Delete assessment</button></div>
    </article>`;
  }).join('');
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
  records = [];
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
    records = rows;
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
$('exportLegacy').hidden = listPassportRecords().length === 0;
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
    client = await getPassportClient();
    const {data,error} = await client.auth.getSession();
    if (error) throw error;
    await refresh(data.session);
    client.auth.onAuthStateChange((event,session)=>{
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') setTimeout(()=>void refresh(session),0);
    });
  } catch(error) { status('Could not connect to the development service. Please reload and try again.'); }
})();
render();
