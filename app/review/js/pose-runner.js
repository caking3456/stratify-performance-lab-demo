/**
 * pose-runner.js — runs the pose model over a video clip, frame by frame.
 *
 * Uses MediaPipe Pose Landmarker (tasks-vision) in the browser. Nothing
 * is uploaded: the clip stays on this device.
 *
 * extractPose(video, { fps, model, onProgress, signal }) → pose data:
 *   { source, fps, width, height, duration, frames: [{ t, lm: [[x,y,z,vis] ×33] | null }] }
 */
const VERSION = '0.10.21';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
const MODELS = {
  full: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
  heavy: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task',
};

let visionPromise = null;
const landmarkers = {};
let clock = 0; // detectForVideo needs timestamps that only go up

async function loadVision() {
  if (!visionPromise) {
    visionPromise = import(`${CDN}/vision_bundle.mjs`).then(async (mod) => {
      const fileset = await mod.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
      return { mod, fileset };
    }).catch(error => { visionPromise = null; throw error; });
  }
  return visionPromise;
}

export async function getLandmarker(model = 'full', cpu = false) {
  const key = cpu ? model + '-cpu' : model;
  if (landmarkers[key]) return landmarkers[key];
  const { mod, fileset } = await loadVision();
  const make = (delegate) => mod.PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODELS[model] || MODELS.full, delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  let lmk;
  if (cpu) lmk = await make('CPU');
  else try { lmk = await make('GPU'); } catch (e) { lmk = await make('CPU'); }
  landmarkers[key] = lmk;
  return lmk;
}

// Bound each asynchronous step, including the first frame and model download.
export function bounded(task, signal, ms, reason) {
  return new Promise((resolve, reject) => {
    const stop = () => finish(reject, new Error('Stopped.'));
    const timer = setTimeout(() => finish(reject, new Error(reason)), ms);
    function finish(callback, value) {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      callback(value);
    }
    task.then(value => finish(resolve, value), error => finish(reject, error));
    if (signal?.aborted) stop();
    else signal?.addEventListener('abort', stop, { once: true });
  });
}

async function seek(video, t, signal) {
  if (!video.seeking && video.currentTime === t && video.readyState >= 2) return;
  let done, fail;
  try {
    await bounded(new Promise((resolve, reject) => {
      done = () => resolve();
      fail = () => reject(new Error('decode'));
      video.addEventListener('seeked', done);
      video.addEventListener('error', fail);
      video.currentTime = t;
    }), signal, 12000, 'seek');
  } finally {
    video.removeEventListener('seeked', done);
    video.removeEventListener('error', fail);
  }
}

export async function extractPose(video, opts = {}) {
  const fps = opts.fps || 30;
  // Some MediaRecorder clips expose Infinity until the first seek to the end.
  if (video.duration === Infinity) await seek(video, 1e9, opts.signal);
  const duration = video.duration;
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('duration');
  opts.onReady?.(duration);
  const lmk = await bounded(getLandmarker(opts.model || 'full', opts.cpu), opts.signal, 60000, 'model');
  const N = Math.max(1, Math.floor(duration * fps));
  const frames = [];
  let canvas, context, errors = 0;
  if (opts.compact) {
    const scale = Math.min(1, (opts.cpu ? 480 : 720) / Math.max(video.videoWidth, video.videoHeight));
    canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    context = canvas.getContext('2d', {alpha:false});
  }
  video.pause();
  const base = clock + 1000;
  for (let i = 0; i < N; i++) {
    if (opts.signal && opts.signal.aborted) throw new Error('Stopped.');
    const t = Math.min(duration - 0.001, i / fps);
    await seek(video, t, opts.signal);
    const ts = base + Math.round(t * 1000) + i; // strictly increasing
    let lm = null;
    try {
      if (context) context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const res = lmk.detectForVideo(context ? canvas : video, ts);
      errors = 0;
      const pts = res && res.landmarks && res.landmarks[0];
      if (pts && pts.length === 33) lm = pts.map((p) => [p.x, p.y, p.z || 0, p.visibility != null ? p.visibility : 0]);
     } catch (e) {
      if (++errors >= 3) throw new Error('tracking');
    }
    clock = ts;
    frames.push({ t, lm });
    if (i % 3 === 0 || i === N - 1) {
      opts.onProgress?.((i + 1) / N);
      if (opts.compact) await new Promise(resolve => setTimeout(resolve, 0));
    }
  }

  return { source: 'video', fps, width: video.videoWidth, height: video.videoHeight, duration, frames };
}

// Share the preview and analysis model, but keep timestamps increasing between sets.
export function previewSampler() {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', {alpha:false});
  let model;
  return async (video, active) => {
    model ||= await bounded(getLandmarker('full'), null, 20000, 'model');
    if (!active() || !video.videoWidth || !video.videoHeight || video.readyState < 2) return null;
    const scale = Math.min(1,480/Math.max(video.videoWidth,video.videoHeight));
    const w = Math.round(video.videoWidth*scale), h = Math.round(video.videoHeight*scale);
    if (canvas.width !== w || canvas.height !== h) {canvas.width=w; canvas.height=h;}
    context.drawImage(video,0,0,w,h);
    clock += 300;
    const result = model.detectForVideo(canvas,clock);
    return result.landmarks?.[0]?.map(p=>[p.x,p.y,p.z,p.visibility]);
  };
}
