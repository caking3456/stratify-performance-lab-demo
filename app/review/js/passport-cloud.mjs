// Development project only. This key is publishable, not a database secret.
// Supabase RLS and authenticated JWTs control access to every record.
export const PROJECT_URL = "https://vcuxoygdcienatrzkhzx.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_NGPTyy9iGRlYERKgknh-2g_EmeE5HVs";
let clientPromise;
export function getPassportClient() {
  if (!clientPromise) clientPromise = import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/+esm')
    .then(({ createClient }) => createClient(PROJECT_URL, PUBLISHABLE_KEY, {
      auth: { storage: globalThis.sessionStorage, storageKey: 'stratify-dev-auth-v1', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    })).catch(error => { clientPromise = undefined; throw error; });
  return clientPromise;
}
async function requireUser(client) {
  const {data, error} = await client.auth.getUser();
  if (error || !data?.user) throw new Error('Sign in on your Movement Passport page before saving.');
  return data.user;
}
export async function saveCloudAssessment(record) {
  if (record?.demo) throw new Error('Sample assessments cannot be saved.');
  const client = await getPassportClient();
  const owner = await requireUser(client);
  if (record.sourceMode !== 'video_analysis' || !record.repMetrics.length || !record.summary.usableRepCount) {
    throw new Error('Only video reviews with usable repetitions can be saved to the cloud.');
  }
  const status = ['clean','cue'].includes(record.summary.resultType) && record.summary.repCount === record.summary.usableRepCount ? 'complete' : 'review_required';
  const {data,error} = await client.rpc('save_movement_assessment', {
    p_id: record.assessmentId, p_exercise_id: record.exercise.id, p_exercise_name: record.exercise.name,
    p_variant: record.exercise.variant, p_source: record.sourceMode, p_status: status,
    p_assessed_at: record.assessedAt, p_engine: record.assessmentEngineVersion,
    p_methodology: record.kpiMethodologyVersion, p_summary: record.summary, p_reps: record.repMetrics
  });
  if (error || data !== record.assessmentId) throw new Error('Cloud save could not be confirmed. Please retry.');
  const readback = await client.from('assessments')
    .select('id, exercise_id, exercise_variant, assessment_engine_version, kpi_methodology_version, summary, rep_metrics(rep_number)')
    .eq('id',record.assessmentId).eq('user_id',owner.id).single();
  if (readback.error || !matchesSavedAssessment(record, readback.data)) {
    throw new Error('Could not verify this exact assessment. Check Passport history before retrying. A previously saved review cannot be overwritten.');
  }
  return data;
}

// A retried RPC can return an existing ID, including after changing the lift.
// Confirm the saved measurement and rep count before presenting success.
function equalJson(a,b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a)!==Array.isArray(b)) return false;
  return Object.keys(a).length===Object.keys(b).length && Object.keys(a).every(k=>Object.hasOwn(b,k) && equalJson(a[k],b[k]));
}
export function matchesSavedAssessment(record, row) {
  return row?.id === record.assessmentId && row.exercise_id === record.exercise.id
    && row.exercise_variant === record.exercise.variant
    && row.assessment_engine_version === record.assessmentEngineVersion
    && row.kpi_methodology_version === record.kpiMethodologyVersion
    && row.rep_metrics?.length === record.repMetrics.length
    && record.repMetrics.every(r=>row.rep_metrics.some(m=>m.rep_number===r.repNumber))
    && equalJson(row.summary,record.summary);
}
export async function listCloudAssessments() {
  const client = await getPassportClient();
  const user = await requireUser(client);
  const rows = [];
  for (let offset = 0; ; offset += 100) {
    const {data,error} = await client.from('assessments')
      .select('id, assessed_at, source_mode, status, is_official, exercise_id, exercise_name, exercise_variant, assessment_engine_version, kpi_methodology_version, summary, rep_metrics(rep_number,lowering_seconds,lifting_seconds,pause_seconds,key_value,score,tracking_status)')
      .eq('user_id',user.id).order('assessed_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+99);
    if (error) throw new Error('Could not load your cloud assessments.');
    rows.push(...data);
    if (data.length < 100) break;
  }
  return rows.map(row => ({
    schemaVersion:1, assessmentId:row.id, assessedAt:row.assessed_at, sourceMode:row.source_mode,
    status:row.status, isOfficial:row.is_official, assessmentEngineVersion:row.assessment_engine_version,
    kpiMethodologyVersion:row.kpi_methodology_version,
    exercise:{id:row.exercise_id,name:row.exercise_name,variant:row.exercise_variant},
    summary:row.summary,
    repMetrics:(row.rep_metrics || []).map(r => ({repNumber:r.rep_number,loweringSeconds:r.lowering_seconds,liftingSeconds:r.lifting_seconds,pauseSeconds:r.pause_seconds,keyValue:r.key_value,score:r.score,trackingStatus:r.tracking_status})).sort((a,b)=>a.repNumber-b.repNumber)
  }));
}
export async function deleteCloudAssessment(id) {
  const client = await getPassportClient();
  const user = await requireUser(client);
  const {data,error} = await client.from('assessments').delete().eq('user_id',user.id).eq('id',id).select('id');
  if (error || data?.length !== 1) throw new Error('Cloud deletion could not be confirmed.');
}
