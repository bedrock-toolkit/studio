// A small, file-in/file-out ABI for self-contained, precompiled modules.
export async function runWasm(bytes, file) {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const { memory, alloc, run, result_len } = instance.exports;
  if (
    !(memory instanceof WebAssembly.Memory) ||
    [alloc, run, result_len].some((fn) => typeof fn !== "function")
  ) {
    throw Error(
      "This module needs memory, alloc, run and result_len exports. Check the WebAssembly interface.",
    );
  }
  const pointer = alloc(file.size) >>> 0;
  new Uint8Array(memory.buffer, pointer, file.size).set(new Uint8Array(await file.arrayBuffer()));
  const start = run(pointer, file.size) >>> 0;
  const length = result_len() >>> 0;
  if (length > 32 * 1024 * 1024) throw Error("The result exceeds 32 MB.");
  return new Uint8Array(memory.buffer, start, length).slice();
}

async function workerMain({ data }) {
  try {
    let output;
    if (data.runtime === "wasm") {
      output = await runWasm(await data.code.arrayBuffer(), data.file);
    } else {
      const url = URL.createObjectURL(new Blob([data.code], { type: "text/javascript" }));
      try {
        const module = await import(url);
        if (typeof module.run !== "function")
          throw Error("Export a function called run(file) from your JavaScript module.");
        output = await module.run(data.file);
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    if (
      !(
        typeof output === "string" ||
        output instanceof Blob ||
        output instanceof ArrayBuffer ||
        ArrayBuffer.isView(output)
      )
    )
      throw Error("Return text, bytes, a Blob or a File from your brick.");
    const blob = output instanceof Blob ? output : new Blob([output]);
    if (blob.size > 32 * 1024 * 1024) throw Error("The result exceeds 32 MB.");
    self.postMessage({ blob, filename: output instanceof File ? output.name : "" });
  } catch (error) {
    self.postMessage({ error: String(error?.message || error).slice(0, 800) });
  }
}

export function workerSource() {
  return runWasm.toString() + "\nself.onmessage = " + workerMain.toString() + ";";
}
