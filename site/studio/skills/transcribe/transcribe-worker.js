import { configureWasm, initWhisper } from "./vendor/index.js";

configureWasm({ threads: false, worker: false });

self.onmessage = async ({ data: { samples } }) => {
  try {
    const context = await initWhisper({
      filePath: new URL("./vendor/ggml-tiny.en-q5_1.bin", import.meta.url).href,
      cacheModel: false,
      useGpu: false,
    });
    self.postMessage({ kind: "progress", fraction: null, message: "Listening to the clip…" });
    const result = await context.transcribeData(samples, {
      language: "en",
      translate: false,
      maxThreads: 1,
      temperature: 0,
      temperatureInc: 0,
      onProgress(percent) {
        self.postMessage({
          kind: "progress",
          fraction: Math.min(1, Math.max(0, percent / 100)),
          message: "Writing the words…",
        });
      },
    }).promise;

    const duration = samples.length / 16000;
    const segments = result.segments.flatMap(({ text, t0, t1 }) => {
      const words = text.trim();
      if (!words) return [];
      const start = Math.max(0, Math.min(t0 / 1000, duration));
      const end = Math.max(start, Math.min(t1 / 1000, duration));
      return [{ start, end, text: words }];
    });
    await context.release();
    self.postMessage({
      kind: "result",
      value: { text: segments.map(({ text }) => text).join(" "), segments },
    });
  } catch (error) {
    self.postMessage({
      kind: "error",
      message: "Whisper could not finish this clip. " + (error.message || "Try a shorter clip."),
    });
  }
};
