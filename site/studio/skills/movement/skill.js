const MAX_SAMPLES = 12;

// A lost decoder event or a blocked worker should leave the user able to retry.
function waitFor(target, event, signal, message, timeout = 30000) {
  return new Promise((resolve, reject) => {
    const finish = (action, value) => {
      clearTimeout(timer);
      target.removeEventListener(event, complete);
      target.removeEventListener("error", failed);
      signal?.removeEventListener("abort", aborted);
      action(value);
    };
    const complete = (result) => finish(resolve, result);
    const failed = () => finish(reject, new Error(message));
    const aborted = () => finish(reject, signal.reason);
    const timer = setTimeout(failed, timeout);
    target.addEventListener(event, complete);
    target.addEventListener("error", failed);
    signal?.addEventListener("abort", aborted);
    if (signal?.aborted) aborted();
  });
}

async function ask(worker, request, signal, transfer = []) {
  signal?.throwIfAborted();
  const failMessage = request.type === "load"
    ? "The pose tool couldn’t start. Check the connection and try a browser with WebGL 2 enabled."
    : "The pose tool couldn’t read this picture. Try another clip.";
  worker.postMessage(request, transfer);
  const event = await waitFor(worker, "message", signal, failMessage, 120000);
  if (event.data.error) throw new Error(failMessage, { cause: event.data.error });
  return event.data;
}

export async function run(input, { signal, onProgress = () => {} } = {}) {
  signal?.throwIfAborted();
  const file = input?.value?.blob;
  if (!(file instanceof Blob) || !file.size) throw new Error("Choose a video to check for movement.");

  const video = document.createElement("video");
  const source = URL.createObjectURL(file);
  let worker;
  try {
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    onProgress(null, "Opening the video…");
    const opened = waitFor(video, "loadeddata", signal, "This video could not be opened. Try an MP4 or WebM file.");
    video.src = source;
    await opened;
    const duration = Number.isFinite(video.duration) ? video.duration : input.value.duration;
    if (!video.videoWidth || !video.videoHeight || !(duration > 0) || !Number.isFinite(duration)) {
      throw new Error("Choose a video with pictures and a known length.");
    }

    worker = new Worker(new URL("./pose-worker.js", import.meta.url));
    onProgress(null, "Loading the pose tool…");
    await ask(worker, { type: "load" }, signal);

    const frames = [];
    const count = Math.min(MAX_SAMPLES, Math.ceil(duration));
    for (let index = 0; index < count; index++) {
      signal?.throwIfAborted();
      const time = ((index + 0.5) * duration) / count;
      onProgress(index / count, `Checking picture ${index + 1} of ${count}…`);
      const ready = waitFor(video, "seeked", signal, "The video could not be read at that point. Try another clip.");
      video.currentTime = time;
      await ready;
      const image = await createImageBitmap(video);
      let result;
      try {
        result = await ask(worker, { type: "frame", image }, signal, [image]);
      } finally {
        image.close();
      }
      frames.push({ time, landmarks: result.landmarks });
    }
    const detected = frames.filter((frame) => frame.landmarks.length > 0).length;
    onProgress(1, "The pose check is ready.");
    return {
      frames,
      sampled: count,
      detected,
      summary: detected ? `Found a pose in ${detected} of ${count} pictures.` : "No pose found in the sampled pictures. Try a clip showing more of the person.",
      model: "MediaPipe Pose Landmarker Lite v1",
      runtime: "@mediapipe/tasks-vision 0.10.21 (scalar CPU WASM)",
      sampling: "Independent stills at the midpoint of up to 12 equal time windows",
    };
  } finally {
    worker?.terminate();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(source);
  }
}
