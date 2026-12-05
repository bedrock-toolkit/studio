import { runMediaWorker } from "../media-worker.js";

export async function run(input, context = {}) {
  const { samples, sampleRate } = input.value;
  if (
    !(samples instanceof Float32Array) ||
    !Number.isInteger(sampleRate) ||
    sampleRate < 2000 ||
    sampleRate > 192000
  ) {
    throw new Error("Choose a sound track with a sample rate between 2 and 192 kHz.");
  }
  if (samples.length < sampleRate * 0.1 || samples.length > 16_000_000) {
    throw new Error(
      "Choose at least a tenth of a second and no more than 16 million sound samples.",
    );
  }
  return runMediaWorker(new URL("./worker.js", import.meta.url), { samples, sampleRate }, context);
}
