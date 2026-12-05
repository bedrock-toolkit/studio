const coreURL = new URL("./core.wasm", import.meta.url);
const encoder = new TextEncoder();

export async function run(artifact, { signal, onProgress } = {}) {
  signal?.throwIfAborted();
  if (artifact?.type !== "https://bedrock-toolkit.github.io/studio/studio/vocab#SpeakerTurns") {
    throw new Error("This brick needs split transcript parts.");
  }
  const input = artifact.value;
  if (!Array.isArray(input?.turns)) throw new Error("Split the transcript into parts first.");
  onProgress?.(0, "Checking question wording");
  const bytes = coreURL.protocol === "file:"
    ? await (await import("node:fs/promises")).readFile(coreURL, { signal })
    : await fetch(coreURL, { signal }).then(response => {
        if (!response.ok) throw new Error("Couldn’t load the question rules. Try again.");
        return response.arrayBuffer();
      });
  const core = (await WebAssembly.instantiate(bytes)).instance.exports;
  signal?.throwIfAborted();
  const base = Number(core.__heap_base.value);
  const questions = [];
  for (const [sourceIndex, turn] of input.turns.entries()) {
    if (typeof turn?.text !== "string") throw new Error("Each transcript part needs written words.");
    const normalized = turn.text.replaceAll("’", "'").replace(/\s+/gu, " ");
    const textBytes = encoder.encode(normalized);
    const extra = base + textBytes.length - core.memory.buffer.byteLength;
    if (extra > 0) core.memory.grow(Math.ceil(extra / 65_536));
    new Uint8Array(core.memory.buffer, base, textBytes.length).set(textBytes);
    const flags = core.review(base, textBytes.length);
    if (flags) {
      const notes = [];
      if (flags & 4) notes.push("Does the wording suggest an answer? Read the reply before deciding.");
      if (flags & 8) notes.push("There are several question marks. Check whether each question got an answer.");
      if (!notes.length) {
        notes.push(flags & 2 ? "An invitation to tell a story. Check what it invited the person to describe."
                            : "A question mark flagged this part. Read it with the turns around it.");
      }
      questions.push({ ...turn, sourceIndex, note: notes.join(" ") });
    }
    if ((sourceIndex + 1) % 256 === 0) {
      onProgress?.((sourceIndex + 1) / input.turns.length, "Checking question wording");
      await new Promise(resolve => setTimeout(resolve, 0));
      signal?.throwIfAborted();
    }
  }
  onProgress?.(1, "Question notes ready");
  return { questions, checked: input.turns.length, language: "en" };
}
