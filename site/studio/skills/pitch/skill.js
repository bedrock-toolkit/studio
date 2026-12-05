import { runMediaWorker } from "../media-worker.js";

export async function run(input, context = {}) {
  if (input?.type !== "https://bedrock-toolkit.github.io/studio/studio/vocab#AudioSamples" || !input.value) {
    throw new Error("Connect a sound track to measure pitch.");
  }
  const { samples, sampleRate } = input.value;
  if (!(samples instanceof Float32Array) || !Number.isInteger(sampleRate) || sampleRate < 2000 || sampleRate > 192000) {
    throw new Error("This brick needs a single track of audio samples and its sample rate.");
  }
  if (samples.length < sampleRate * 0.1) throw new Error("Choose audio at least a tenth of a second long.");
  if (samples.length > 16_000_000) throw new Error("Choose a shorter clip for pitch analysis (up to 16 million samples).");
  return runMediaWorker(new URL("./worker.js", import.meta.url), { samples, sampleRate }, context);
}
