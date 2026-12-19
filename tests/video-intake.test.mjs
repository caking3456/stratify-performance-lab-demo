import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../app/review/js/pose-runner.js', import.meta.url));
const { bounded, extractPose } = await import('data:text/javascript;base64,' + source.toString('base64'));
const never = new Promise(() => {});
assert.equal(await bounded(Promise.resolve('ready'), null, 100, 'decode'), 'ready');
await assert.rejects(bounded(never, null, 5, 'decode'), /decode/);
const controller = new AbortController();
const loading = bounded(never, controller.signal, 1000, 'model');
controller.abort();
await assert.rejects(loading, /Stopped/);
for (const duration of [NaN, 0, -1]) {
  await assert.rejects(extractPose({duration}), /duration/);
}
const recording = new EventTarget();
recording.duration = Infinity;
Object.defineProperty(recording, 'currentTime', {set() {
  recording.duration = 12;
  recording.dispatchEvent(new Event('seeked'));
}});
await assert.rejects(extractPose(recording, {onReady(seconds) {
  assert.equal(seconds, 12);
  throw new Error('duration recovered');
}}), /duration recovered/);
console.log('Video intake timeouts, cancellation and metadata recovery passed.');
