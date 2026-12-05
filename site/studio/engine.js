import manifest from "./catalog.json" with { type: "json" };

// The type is the meaning of the material. The payload is how this runtime carries it.
export const namespace = "https://bedrock-toolkit.github.io/studio/studio/vocab#";
const meanings = {
  InterviewRecording: "Interview recording",
  InterviewVideo: "Interview video",
  AudioRecording: "Audio recording",
  AudioSamples: "Sound samples",
  InterviewTranscript: "Written interview",
  SpeakerTurns: "Speaker turns",
  QuestionNotes: "Question notes",
  QuoteCollection: "Kept quotes",
  PitchTrack: "Pitch track",
  VideoFrames: "Still frames",
  PoseTrack: "Body landmarks",
};
export function typeLabel(iri) {
  return iri?.startsWith(namespace)
    ? meanings[iri.slice(namespace.length)] || iri
    : String(iri || "");
}

// Video and audio-only recordings can both feed audio extraction. Their shared
// class does not make an audio file a valid input for a video-only method.
const parents = new Map([
  [namespace + "InterviewVideo", namespace + "InterviewRecording"],
  [namespace + "AudioRecording", namespace + "InterviewRecording"],
]);
export function accepts(inputs, actual) {
  for (let type = actual; type; type = parents.get(type)) {
    if (inputs.includes(type)) return true;
  }
  return false;
}

export const catalog = manifest["@graph"].map((entry) => ({
  ...entry,
  methodURL: new URL(entry["@id"], import.meta.url).href,
}));
const methods = new Map(catalog.map((skill) => [skill.id, skill]));
function method(id) {
  const skill = methods.get(id);
  if (!skill) throw new Error("Choose a brick from the shelf.");
  return skill;
}

// A value and its linked-data class must both agree. A transcript string can never act as pitch data.
const arrayOf = (items, test) => Array.isArray(items) && items.every(test);
const time = (t) => Number.isFinite(t) && t >= 0;
const validTimes = (t) =>
  (t.start == null || time(t.start)) &&
  (t.end == null || (time(t.start) && time(t.end) && t.end >= t.start));
const part = (t) =>
  t && typeof t.text === "string" &&
  (t.speaker == null || typeof t.speaker === "string") && validTimes(t);
const media = (v) => typeof v.url === "string" && v.blob instanceof Blob;
const formats = {
  InterviewVideo: media,
  AudioRecording: media,
  AudioSamples: (v) =>
    v.samples instanceof Float32Array &&
    v.samples.length > 0 &&
    v.sampleRate > 0 &&
    Number.isInteger(v.sampleRate),
  InterviewTranscript: (v) =>
    typeof v.text === "string" && (v.segments == null || arrayOf(v.segments, part)),
  SpeakerTurns: (v) => arrayOf(v.turns, part),
  QuestionNotes: (v) => arrayOf(v.questions, (t) => part(t) && typeof t.note === "string"),
  QuoteCollection: (v) => arrayOf(v.quotes, part),
  PitchTrack: (v) =>
    arrayOf(v.points, (p) => p && time(p.time) && (p.hz === null || (Number.isFinite(p.hz) && p.hz > 0))),
  VideoFrames: (v) => arrayOf(v.frames, (f) => f && time(f.time) && typeof f.url === "string"),
  PoseTrack: (v) => arrayOf(v.frames, (f) => f && time(f.time) && Array.isArray(f.landmarks)),
};
function checkArtifact(artifact) {
  const key = artifact?.type?.startsWith(namespace) && artifact.type.slice(namespace.length);
  if (!key || !Object.hasOwn(formats, key) || !artifact.value || !formats[key](artifact.value)) {
    if (key === "InterviewTranscript" && Array.isArray(artifact.value?.segments) &&
        artifact.value.segments.some(segment => segment && !validTimes(segment))) {
      throw new Error("Check the segment times. Each end needs a start and must come at or after it.");
    }
    throw new Error(
      `The data does not fit the format for ${typeLabel(artifact?.type) || "this brick"}.`,
    );
  }
}

// A programmatic caller can use the same boundary as the board, without creating any DOM.
export async function runSkill(
  skillId,
  input,
  { signal, onProgress = () => {}, options = {} } = {},
) {
  const skill = method(skillId);
  if (!accepts(skill.inputs, input?.type))
    throw new Error(`${skill.label} needs ${skill.inputs.map(typeLabel).join(" or ")}.`);
  checkArtifact(input);
  signal?.throwIfAborted();
  const adapter = await import(`./skills/${skill.id}/skill.js`);
  signal?.throwIfAborted();
  const started = new Date().toISOString();
  const value = await adapter.run(input, { signal, onProgress, options });
  signal?.throwIfAborted();
  const id = "urn:uuid:" + crypto.randomUUID();
  const result = {
    id,
    type: skill.output,
    label: typeLabel(skill.output),
    value,
    provenance: {
      "@context": { prov: "http://www.w3.org/ns/prov#", schema: "https://schema.org/" },
      "@id": id,
      "@type": [skill.output, "prov:Entity"],
      "prov:wasDerivedFrom": { "@id": input.provenance?.["@id"] || input.id },
      "prov:wasGeneratedBy": {
        "@id": "urn:uuid:" + crypto.randomUUID(),
        "@type": "prov:Activity",
        "prov:used": [{ "@id": input.provenance?.["@id"] || input.id }, { "@id": skill.methodURL }],
        "prov:startedAtTime": started,
        "prov:endedAtTime": new Date().toISOString(),
        "schema:softwareVersion": skill.version,
        "schema:additionalProperty": Object.entries(options).map(([name, value]) => ({
          "@type": "schema:PropertyValue",
          "schema:name": name,
          "schema:value": value,
        })),
      },
    },
  };
  checkArtifact(result);
  return result;
}

export async function readMethod(skillId) {
  const skill = method(skillId);
  const response = await fetch(skill.methodURL);
  if (!response.ok) throw new Error("This method card could not be opened.");
  const markdown = await response.text();
  const html = new DOMParser().parseFromString(markdown, "text/html");
  const claims = Array.from(html.querySelectorAll("li[data-kind]"), (li) => {
    const link = li.querySelector("a[href]")?.getAttribute("href");
    const url = link && new URL(link, skill.methodURL);
    return {
      kind: li.dataset.kind,
      text: li.textContent.trim().replace(/\s+/g, " "),
      href: url && /^https?:$/.test(url.protocol) ? url.href : undefined,
    };
  });
  return { description: skill.description, claims, url: skill.methodURL };
}

export function createStudio() {
  const sources = new Map();
  const nodes = [];
  const listeners = new Set();
  let active;
  const emit = () => listeners.forEach((callback) => callback());
  const node = (id) => nodes.find((item) => item.id === id);
  const artifact = (id) => sources.get(id) || node(id)?.output || null;
  const outputType = (id) => sources.get(id)?.type || (node(id) && method(node(id).skillId).output);
  const compatible = (skillId, fromId) => accepts(method(skillId).inputs, outputType(fromId));
  function descendants(root) {
    // Append-only connections always point to earlier nodes.
    const ids = new Set([root]);
    for (const item of nodes) if (ids.has(item.from)) ids.add(item.id);
    return ids;
  }
  function clear(item) {
    Object.assign(item, { status: "ready", fraction: null, message: "", output: null });
  }
  function cancel() {
    if (!active) return;
    active.controller.abort();
    clear(active.item);
    active = undefined;
    emit();
  }
  function reset() {
    cancel();
    nodes.length = 0;
    emit();
  }
  function setSources(items) {
    const next = new Map();
    for (const item of items) {
      checkArtifact(item);
      if (!item.id || next.has(item.id)) throw new Error("Each source needs its own name.");
      const iri = "urn:uuid:" + crypto.randomUUID();
      next.set(item.id, {
        ...item,
        provenance: item.provenance || { "@id": iri, "@type": item.type },
      });
    }
    cancel();
    nodes.length = 0;
    sources.clear();
    next.forEach((v, k) => sources.set(k, v));
    emit();
  }
  function add(skillId, fromId) {
    if (!compatible(skillId, fromId))
      throw new Error(`${method(skillId).label} cannot use this kind of material.`);
    const item = { id: crypto.randomUUID(), skillId, from: fromId };
    clear(item);
    nodes.push(item);
    emit();
    return item.id;
  }
  function remove(id) {
    const ids = descendants(id);
    if (active && ids.has(active.item.id)) cancel();
    for (let i = nodes.length - 1; i >= 0; i--) if (ids.has(nodes[i].id)) nodes.splice(i, 1);
    emit();
  }
  async function run(id, options = {}) {
    const item = node(id);
    if (!item) throw new Error("Choose a brick on the board.");
    if (active) throw new Error("Let the running brick finish, or stop it first.");
    const input = artifact(item.from);
    if (!input) throw new Error("Run the brick before this one first.");
    const ids = descendants(id);
    for (const child of nodes) if (ids.has(child.id)) clear(child);
    const controller = new AbortController();
    const job = { item, controller };
    active = job;
    item.status = "running";
    emit();
    try {
      const result = await runSkill(item.skillId, input, {
        options,
        signal: controller.signal,
        onProgress(fraction, message) {
          if (active !== job) return;
          item.fraction = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : null;
          item.message = message || "";
          emit();
        },
      });
      controller.signal.throwIfAborted();
      item.output = result;
      item.status = "done";
      item.fraction = 1;
      item.message = "";
      return result;
    } catch (error) {
      if (active === job) {
        item.status = "error";
        item.message = error.message || "This brick could not finish.";
      }
      throw error;
    } finally {
      if (active === job) {
        active = undefined;
        emit();
      }
    }
  }
  return {
    sources,
    nodes,
    artifact,
    compatible,
    add,
    remove,
    run,
    cancel,
    reset,
    setSources,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    dispose() {
      listeners.clear();
      reset();
      sources.clear();
    },
  };
}
