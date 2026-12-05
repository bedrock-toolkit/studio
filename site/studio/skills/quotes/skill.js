const coreURL = new URL("./core.wasm", import.meta.url);

export async function run(artifact, { signal, onProgress, options = {} } = {}) {
  signal?.throwIfAborted();
  if (artifact?.type !== "https://bedrock-toolkit.github.io/studio/studio/vocab#SpeakerTurns") {
    throw new Error("This brick needs split transcript parts.");
  }
  const input = artifact.value;
  if (!Array.isArray(input?.turns)) throw new Error("Split the transcript into parts first.");
  const sourceIndex = options.index ?? 0;
  if (!Number.isInteger(sourceIndex) || sourceIndex < 0 || sourceIndex >= input.turns.length) {
    throw new Error("Choose a transcript part to keep.");
  }
  const turn = input.turns[sourceIndex];
  if (typeof turn?.text !== "string" || !turn.text.trim()) {
    throw new Error("Choose a part that has words in it.");
  }
  onProgress?.(0, "Keeping the words and their source");
  const quote = {
    ...turn, sourceIndex,
    textSelector: { type: "TextQuoteSelector", exact: turn.text },
  };
  if (turn.start != null) {
    if (!Number.isFinite(turn.start) || turn.start < 0 ||
        (turn.end != null && (!Number.isFinite(turn.end) || turn.end < turn.start))) {
      throw new Error("Check the source time before keeping this quote.");
    }
    const bytes = coreURL.protocol === "file:"
      ? await (await import("node:fs/promises")).readFile(coreURL, { signal })
      : await fetch(coreURL, { signal }).then(response => {
          if (!response.ok) throw new Error("Couldn’t load the quote timer. Try again.");
          return response.arrayBuffer();
        });
    const core = (await WebAssembly.instantiate(bytes)).instance.exports;
    signal?.throwIfAborted();
    const length = core.make_fragment(turn.start, turn.end ?? -1);
    if (length) {
      const data = new Uint8Array(core.memory.buffer, core.get_fragment(), length);
      quote.timeFragment = new TextDecoder().decode(data);
    }
  }
  onProgress?.(1, "Quote ready");
  return { quotes: [quote] };
}
