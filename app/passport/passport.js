import { listPassportRecords, deletePassportRecord, PASSPORT_STORAGE_KEY } from '../review/js/passport-store.mjs';
const $ = (id) => document.getElementById(id);
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dateText = (value) => { const d = new Date(value); return Number.isNaN(d.getTime()) ? 'Date unavailable' : d.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}); };
const valueText = (value, suffix='') => Number.isFinite(value) ? value + suffix : '—';
function render() {
  const records = listPassportRecords();
  $('totalAssessments').textContent = records.length;
  $('exerciseCount').textContent = new Set(records.map((r) => r.exercise?.id).filter(Boolean)).size;
  $('latestAssessment').textContent = records.length ? dateText(records[0].assessedAt).split(',')[0] : '—';
  $('emptyState').hidden = records.length > 0;
  $('assessmentList').innerHTML = records.map((r) => {
    const s = r.summary || {};
    const key = s.keyMetric || {};
    return `<article class="passport-entry">
      <div class="passport-entry-head"><div><h3>${escapeHtml(r.exercise?.name || 'Movement assessment')}${r.exercise?.variant ? ' · ' + escapeHtml(r.exercise.variant) : ''}</h3><div class="passport-date">${escapeHtml(dateText(r.assessedAt))}</div></div><span class="passport-badge">${escapeHtml(r.sourceMode || 'assessment')}</span></div>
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
$('assessmentList').addEventListener('click', (event) => {
  const button = event.target.closest('[data-delete]');
  if (!button) return;
  const id = button.dataset.delete;
  if (!window.confirm('Delete this assessment from this browser?')) return;
  deletePassportRecord(id); render();
});
$('exportPassport').addEventListener('click', () => {
  const data = JSON.stringify({schemaVersion:1,exportedAt:new Date().toISOString(),records:listPassportRecords()},null,2);
  const url = URL.createObjectURL(new Blob([data],{type:'application/json'}));
  const a = document.createElement('a'); a.href=url; a.download='stratify-movement-passport.json'; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
});
window.addEventListener('storage',(event)=>{if(event.key===PASSPORT_STORAGE_KEY)render();});
render();
