// Runs one WAV -> MP3 conversion off the main thread (used by the pairing app so imports run in parallel).
import { parentPort, workerData } from 'node:worker_threads';
import { wavToMp3 } from './wav-to-mp3.mjs';

try {
  const r = wavToMp3(workerData.from, workerData.dest, { kbps: workerData.kbps || 320 });
  parentPort.postMessage({ ok: true, ...r });
} catch (e) {
  parentPort.postMessage({ ok: false, error: e.message });
}
