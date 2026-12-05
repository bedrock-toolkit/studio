// The model is loaded only inside a dedicated worker when the caller starts this brick.
const sampleRate = 16000;

async function toWhisperSamples(audio) {
  if (
    !(audio?.samples instanceof Float32Array) ||
    !audio.samples.length ||
    !Number.isInteger(audio.sampleRate) ||
    audio.sampleRate <= 0
  ) {
    throw new Error("Give this brick a clip with sound.");
  }

  if (audio.samples.some((value) => !Number.isFinite(value))) {
    throw new Error("This clip contains unreadable sound samples.");
  }
  if (audio.sampleRate === sampleRate) return audio.samples;

  const length = Math.max(1, Math.ceil((audio.samples.length * sampleRate) / audio.sampleRate));
  const offline = new OfflineAudioContext(1, length, sampleRate);
  const buffer = offline.createBuffer(1, audio.samples.length, audio.sampleRate);
  buffer.copyToChannel(audio.samples, 0);
  const source = offline.createBufferSource();
  source.buffer = buffer;
  source.connect(offline.destination);
  source.start();
  return (await offline.startRendering()).getChannelData(0);
}

export async function run(input, { signal, onProgress = () => {} } = {}) {
  signal?.throwIfAborted();
  const samples = await toWhisperSamples(input?.value);
  signal?.throwIfAborted();
  if (!samples.some((value) => value !== 0)) return { text: "", segments: [] };
  onProgress(null, "Loading Whisper on this device…");

  const worker = new Worker(new URL("./transcribe-worker.js", import.meta.url), { type: "module" });
  let cancel;
  try {
    return await new Promise((resolve, reject) => {
      cancel = () => reject(signal?.reason ?? new DOMException("Stopped", "AbortError"));
      signal?.throwIfAborted();
      signal?.addEventListener("abort", cancel, { once: true });
      worker.onmessage = ({ data }) => {
        if (data.kind === "progress") onProgress(data.fraction, data.message);
        else if (data.kind === "result") resolve(data.value);
        else if (data.kind === "error") reject(new Error(data.message));
      };
      worker.onerror = () =>
        reject(
          new Error(
            "Whisper could not start on this device. Try a shorter clip or a desktop browser.",
          ),
        );
      worker.onmessageerror = () =>
        reject(new Error("Whisper could not read this clip. Try loading it again."));
      worker.postMessage({ samples }); // Copy the signal so other bricks can still read it.
    });
  } finally {
    signal?.removeEventListener("abort", cancel);
    worker.terminate();
  }
}
