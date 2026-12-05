// Each run owns a worker and a private in-memory filesystem. Terminating it frees both.
export function runMediaWorker(url, value, { signal, onProgress } = {}) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(url, { type: "module" });
    function finish(callback, result) {
      worker.terminate();
      signal?.removeEventListener("abort", abort);
      callback(result);
    }
    function abort() {
      finish(reject, signal.reason);
    }
    signal?.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }) => {
      if (data.type === "progress") onProgress?.(data.fraction, data.message);
      if (data.type === "done") finish(resolve, data.value);
      if (data.type === "error") finish(reject, new Error(data.message));
    };
    worker.onerror = () => finish(reject, new Error("The tool could not start. Reload the page and try again."));
    worker.onmessageerror = () => finish(reject, new Error("The tool could not read this recording."));
    try {
      worker.postMessage(value);
    } catch (error) {
      finish(reject, error);
    }
  });
}

export function serveMediaWorker(compute) {
  self.onmessage = async ({ data }) => {
    const progress = (fraction, message) => self.postMessage({ type: "progress", fraction, message });
    try {
      const value = await compute(data, progress);
      self.postMessage({ type: "done", value });
    } catch (error) {
      self.postMessage({ type: "error", message: error.message || "The tool could not finish this recording." });
    }
  };
}

export async function loadEngineBytes(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("The tool download failed. Try again when you’re connected.");
  const blob = await response.blob();
  // Some static servers automatically unpack .gz files, others send the stored bytes.
  const signature = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  if (signature[0] !== 0x1f || signature[1] !== 0x8b) return new Uint8Array(await blob.arrayBuffer());
  const stream = blob.stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
