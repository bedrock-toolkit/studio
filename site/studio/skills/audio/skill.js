// Web Audio uses the browser's installed codecs. Decoding also resamples to the context rate.
const rate = 16000;
const namespace = "https://bedrock-toolkit.github.io/studio/studio/vocab#";

export async function run(input, { signal, onProgress = () => {} } = {}) {
  signal?.throwIfAborted();
  if (![namespace + "InterviewVideo", namespace + "AudioRecording"].includes(input?.type) ||
      !(input.value?.blob instanceof Blob)) {
    throw new Error("Connect an audio or video recording to this brick.");
  }

  onProgress(null, "Opening the sound track…");
  const bytes = await input.value.blob.arrayBuffer();
  signal?.throwIfAborted();
  let decoded;
  try {
    decoded = await new OfflineAudioContext(1, 1, rate).decodeAudioData(bytes);
  } catch (error) {
    signal?.throwIfAborted();
    throw new Error("This browser could not read a sound track. Try a recording with audio, or a WAV file.", { cause: error });
  }
  signal?.throwIfAborted();
  if (!decoded.length || !decoded.numberOfChannels) throw new Error("There is no sound track in this recording.");

  const response = await fetch(new URL("./downmix.wasm", import.meta.url), { signal });
  if (!response.ok) throw new Error("The audio brick could not load. Try running it again.");
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
  const { memory, addChannel } = instance.exports;
  const blockSize = 16384;
  const mixed = new Float32Array(memory.buffer, 0, blockSize);
  const channelIn = new Float32Array(memory.buffer, blockSize * 4, blockSize);
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i));
  const samples = new Float32Array(decoded.length);
  let lastUpdate = performance.now();

  onProgress(0, "Combining the channels…");
  for (let offset = 0; offset < samples.length; offset += blockSize) {
    signal?.throwIfAborted();
    const length = Math.min(blockSize, samples.length - offset);
    mixed.fill(0, 0, length);
    for (const channel of channels) {
      channelIn.set(channel.subarray(offset, offset + length));
      addChannel(length, 1 / channels.length);
    }
    samples.set(mixed.subarray(0, length), offset);
    if (performance.now() - lastUpdate > 40) {
      onProgress((offset + length) / samples.length, "Combining the channels…");
      await new Promise(resolve => setTimeout(resolve, 0));
      lastUpdate = performance.now();
    }
  }
  signal?.throwIfAborted();
  onProgress(1, "Sound ready.");
  return { samples, sampleRate: decoded.sampleRate };
}
