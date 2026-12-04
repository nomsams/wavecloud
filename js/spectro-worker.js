// Fallback analysis worker (module worker). Only used for songs that have no precomputed ".wcdata" file.
// The analysis itself lives in dsp.js so the build step and the browser run exactly the same code.
import { analyzeAudio } from './dsp.js';

self.onmessage = (e) => {
  const { samples, sampleRate } = e.data;
  const result = analyzeAudio(samples, sampleRate, { onProgress: (value) => self.postMessage({ type: 'progress', value }) });
  self.postMessage({ type: 'done', result }, [result.spectro.data.buffer]);
};
