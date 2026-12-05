import createPraat from "./engine/praat.mjs";
import { loadEngineBytes, serveMediaWorker } from "../media-worker.js";

// Praat's file reader needs a header. PCM16 supports sample rates the browser might decode.
function waveFile(samples, sampleRate) {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const label = (at, text) => bytes.set(new TextEncoder().encode(text), at);
  label(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  label(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  label(36, "data");
  view.setUint32(40, bytes.length - 44, true);
  for (let i = 0; i < samples.length; i++) {
    if (!Number.isFinite(samples[i])) throw new Error("This recording contains an invalid audio sample.");
    const sample = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
  }
  return bytes;
}

// Fixed script; user content is only passed as a PCM wave, never as Praat instructions.
const script = `Read from file: "/clip.wav"
To Pitch (filtered autocorrelation): 0.02, 50, 800, 15, "no", 0.03, 0.09, 0.50, 0.055, 0.35, 0.14
num = Get number of frames
for i from 1 to num
  t = Get time from frame number: i
  f = Get value in frame: i, "Hertz"
  appendInfoLine: fixed$(t, 6), tab$, fixed$(f, 4)
endfor`;

serveMediaWorker(async ({ samples, sampleRate }, progress) => {
  progress(null, "Loading Praat…");
  const wasmBinary = await loadEngineBytes(new URL("./engine/praat.wasm.gz", import.meta.url));
  const praat = await createPraat({ wasmBinary });
  praat.praatInit();
  praat.FS.writeFile("/clip.wav", waveFile(samples, sampleRate));
  progress(null, "Measuring pitch…");
  const table = praat.executeScript(script).trim();
  const points = table ? table.split("\n").map(row => {
    const [time, hz] = row.split("\t").map(Number);
    return { time, hz: Number.isFinite(hz) && hz > 0 ? hz : null };
  }) : [];
  return { points, unit: "Hz", engine: "Praat 6.4.62", stepSeconds: 0.02, floorHz: 50, ceilingHz: 800 };
});
