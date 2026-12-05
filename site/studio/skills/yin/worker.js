import { serveMediaWorker } from "../media-worker.js";

serveMediaWorker(async ({ samples, sampleRate }, progress) => {
  const response = await fetch(new URL("./period.wasm", import.meta.url));
  if (!response.ok) throw new Error("The pitch tool could not load.");
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
  const wasm = instance.exports;
  // Average small blocks before reducing the sample rate. Keep original recording times.
  const stride = Math.ceil(sampleRate / 12000);
  const rate = sampleRate / stride;
  const minLag = Math.max(2, Math.floor(rate / 800));
  const maxLag = Math.floor(rate / 50);
  const frameLength = 2 * maxLag + 1;
  const buffer = new Float32Array(wasm.memory.buffer, wasm.frame_buffer(), frameLength);
  const hop = Math.round(sampleRate * 0.04);
  const points = [];
  for (let start = 0; start + frameLength * stride <= samples.length; start += hop) {
    for (let i = 0; i < frameLength; i++) {
      let sum = 0;
      for (let j = 0; j < stride; j++) sum += samples[start + i * stride + j];
      if (!Number.isFinite(sum)) throw new Error("The sound track contains an unreadable sample.");
      buffer[i] = sum / stride;
    }
    const hz = wasm.measure(rate, minLag, maxLag);
    points.push({
      time: (start + (frameLength * stride) / 2) / sampleRate,
      hz: hz > 0 ? hz : null,
    });
    if (points.length % 50 === 0)
      progress(start / samples.length, "Checking the next stretch of sound…");
  }
  return {
    points,
    unit: "Hz",
    engine: "Brickbox YIN difference estimator 0.1.0",
    stepSeconds: hop / sampleRate,
    floorHz: 50,
    ceilingHz: 800,
  };
});
