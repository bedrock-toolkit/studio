import { run } from "../skill.js";

// Call check() from a browser module on the static site. This loads the local model.
export async function check() {
  const response = await fetch(new URL("./platform.wav", import.meta.url));
  if (!response.ok) throw new Error("Missing speech fixture.");
  const decoder = new OfflineAudioContext(1, 1, 16000);
  const buffer = await decoder.decodeAudioData(await response.arrayBuffer());
  const samples = buffer.getChannelData(0);
  const signalInput = { value: { samples, sampleRate: buffer.sampleRate } };
  const expected = "I take a screenshot so I can find the platform again.";
  const output = await run(signalInput);

  if (output.text !== expected || !output.segments.length) {
    throw new Error("Unexpected model output: " + output.text);
  }
  for (const { start, end } of output.segments) {
    if (!(start >= 0 && start <= end && end <= buffer.duration)) {
      throw new Error("Segment boundaries fall outside the clip.");
    }
  }
  const empty = await run({ value: { samples: new Float32Array(4000), sampleRate: 16000 } });
  if (empty.text || empty.segments.length)
    throw new Error("Expected an empty transcript for silence.");

  const controller = new AbortController();
  const stopped = run(signalInput, {
    signal: controller.signal,
    onProgress(_fraction, message) {
      // Cancel after the model is loaded, while the worker is preparing to decode.
      if (message === "Listening to the clip…") controller.abort();
    },
  });
  let wasStopped = false;
  try {
    await stopped;
  } catch (error) {
    if (error.name !== "AbortError") throw error;
    wasStopped = true;
  }
  if (!wasStopped) throw new Error("The cancelled run finished.");
  return output;
}
