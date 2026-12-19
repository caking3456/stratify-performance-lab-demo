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

export async function getLandmarker(model = 'full') {
  if (landmarkers[model]) return landmarkers[model];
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
  try { lmk = await make('GPU'); } catch (e) { lmk = await make('CPU'); }
  landmarkers[model] = lmk;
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
    }), signal, 12000, 'decode');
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
  const lmk = await bounded(getLandmarker(opts.model || 'full'), opts.signal, 60000, 'model');
  const N = Math.max(1, Math.floor(duration * fps));
  const frames = [];
  video.pause();
  const base = clock + 1000;
  for (let i = 0; i < N; i++) {
    if (opts.signal && opts.signal.aborted) throw new Error('Stopped.');
    const t = Math.min(duration - 0.001, i / fps);
    await seek(video, t, opts.signal);
    const ts = base + Math.round(t * 1000) + i; // strictly increasing
    let lm = null;
    try {
      const res = lmk.detectForVideo(video, ts);
      const pts = res && res.landmarks && res.landmarks[0];
      if (pts && pts.length === 33) lm = pts.map((p) => [p.x, p.y, p.z || 0, p.visibility != null ? p.visibility : 0]);
    } catch (e) { lm = null; }
    clock = ts;
    frames.push({ t, lm });
    if (opts.onProgress && (i % 5 === 0 || i === N - 1)) opts.onProgress((i + 1) / N);
  }

  return { source: 'video', fps, width: video.videoWidth, height: video.videoHeight, duration, frames };
}
