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
    });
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

function seek(video, t) {
  return new Promise((resolve, reject) => {
    const done = () => { video.removeEventListener('seeked', done); video.removeEventListener('error', fail); resolve(); };
    const fail = () => { video.removeEventListener('seeked', done); video.removeEventListener('error', fail); reject(new Error('This video could not be read.')); };
    video.addEventListener('seeked', done);
    video.addEventListener('error', fail);
    video.currentTime = t;
  });
}

export async function extractPose(video, opts = {}) {
  const fps = opts.fps || 30;
  const lmk = await getLandmarker(opts.model || 'full');
  if (!video.duration || !Number.isFinite(video.duration)) {
    await new Promise((r) => video.addEventListener('loadedmetadata', r, { once: true }));
  }
  const duration = video.duration;
  const N = Math.max(1, Math.floor(duration * fps));
  const frames = [];
  video.pause();
  const base = clock + 1000;
  for (let i = 0; i < N; i++) {
    if (opts.signal && opts.signal.aborted) throw new Error('Stopped.');
    const t = Math.min(duration - 0.001, i / fps);
    await seek(video, t);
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
  await seek(video, 0);
  return { source: 'video', fps, width: video.videoWidth, height: video.videoHeight, duration, frames };
}
