const coreURL = new URL("./core.wasm", import.meta.url);
const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Each invocation owns its memory. The file URL also works in local agent/CLI calls.
async function openCore(signal) {
  const bytes = coreURL.protocol === "file:"
    ? await (await import("node:fs/promises")).readFile(coreURL, { signal })
    : await fetch(coreURL, { signal }).then(response => {
        if (!response.ok) throw new Error("Couldn’t load the transcript reader. Try again.");
        return response.arrayBuffer();
      });
  return (await WebAssembly.instantiate(bytes)).instance.exports;
}

function fromSegments(segments) {
  const turns = [];
  for (const segment of segments) {
    if (!segment || typeof segment.text !== "string") {
      throw new Error("Each transcript part needs written words.");
    }
    const start = segment.start ?? null;
    const end = segment.end ?? null;
    if ((start !== null && (!Number.isFinite(start) || start < 0)) ||
        (end !== null && (!Number.isFinite(end) || end < 0 || (start !== null && end < start)))) {
      throw new Error("Check the transcript times. Use seconds from the start of the recording.");
    }
    if (segment.speaker != null && typeof segment.speaker !== "string") {
      throw new Error("The speaker label must be a name or empty.");
    }
    if (segment.text.trim()) {
      const row = { start, speaker: segment.speaker?.trim() || null, text: segment.text };
      if (end !== null) row.end = end;
      turns.push(row);
    }
  }
  return turns;
}

export async function run(artifact, { signal, onProgress } = {}) {
  signal?.throwIfAborted();
  if (artifact?.type !== "https://bedrock-toolkit.github.io/studio/studio/vocab#InterviewTranscript") {
    throw new Error("This brick needs a written interview.");
  }
  const input = artifact.value;
  if (typeof input?.text !== "string" || (input.segments != null && !Array.isArray(input.segments))) {
    throw new Error("Choose a written transcript first.");
  }
  if (input.segments?.length) {
    onProgress?.(0, "Reading transcript parts");
    const turns = fromSegments(input.segments);
    if (!turns.length) throw new Error("The transcript has no words yet.");
    onProgress?.(1, "Transcript parts ready");
    return { turns, basis: "supplied-segments" };
  }

  onProgress?.(0, "Reading speaker labels");
  const core = await openCore(signal);
  signal?.throwIfAborted();
  const base = Number(core.__heap_base.value);
  const bytes = encoder.encode(input.text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"));
  const extra = base + bytes.length - core.memory.buffer.byteLength;
  if (extra > 0) core.memory.grow(Math.ceil(extra / 65_536));
  new Uint8Array(core.memory.buffer, base, bytes.length).set(bytes);
  const words = (a, b) => decoder.decode(bytes.subarray(a, b));
  const turns = [];
  let active;
  let foundLabel = false;

  function finish() {
    if (!active) return;
    const text = words(active.begin, active.end);
    if (text.trim()) turns.push({ start: active.time, speaker: active.speaker, text });
    active = undefined;
  }

  let lines = 0;
  let from = 0;
  while (from < bytes.length) {
    const next = bytes.indexOf(10, from);
    const to = next === -1 ? bytes.length : next;
    if (core.header(base + from, to - from)) {
      finish();
      const onset = core.get_seconds();
      foundLabel = true;
      active = {
        time: onset < 0 ? null : onset,
        speaker: words(from + core.get_speaker_begin(), from + core.get_speaker_end()),
        begin: from + core.get_words_begin(), end: to,
      };
    } else if (active?.speaker != null) {
      active.end = to;
    } else if (words(from, to).trim()) {
      if (active) active.end = to;
      else active = { time: null, speaker: null, begin: from, end: to };
    } else {
      finish();
    }
    from = to + 1;
    if (++lines % 256 === 0) {
      onProgress?.(Math.min(1, from / bytes.length), "Reading speaker labels");
      await new Promise(resolve => setTimeout(resolve, 0));
      signal?.throwIfAborted();
    }
  }
  finish();
  if (!turns.length) throw new Error("The transcript has no words yet.");
  onProgress?.(1, "Transcript parts ready");
  return { turns, basis: foundLabel ? "written-labels" : "paragraphs" };
}
