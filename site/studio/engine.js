import { isCodeSuggestions } from "./skills/propose-codes/skill.js";
import manifest from "./catalog.json" with { type: "json" };

// The type is the meaning of the material. The payload is how this runtime carries it.
export const namespace = "https://bedrock-toolkit.github.io/studio/studio/vocab#";
const meanings = {
  SupportingFile: "Supporting file",
  SpeakerAttributions: "Speaker labels",
  CodeSuggestions: "Suggested codes",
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
  InterviewReview: "Interview review",
  CodedPassages: "Coded passages",
  CsvFile: "CSV file",
  JsonLdFile: "JSON-LD file",
};
export function typeLabel(iri) {
  return typeof iri === "string" && iri.startsWith(namespace)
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
  t &&
  typeof t.text === "string" &&
  (t.speaker == null || typeof t.speaker === "string") &&
  validTimes(t);
const media = (v) => typeof v.url === "string" && v.blob instanceof Blob;
const named = (v) => typeof v === "string" && v.trim().length > 0;
const file = (v, type) => named(v.filename) && v.mediaType === type && typeof v.text === "string";
function annotation(item) {
  const { source, selector } = item?.target || {};
  if (
    item?.type !== "Annotation" ||
    item.target?.type !== "SpecificResource" ||
    !named(source?.id) ||
    !named(source.belongsTo) ||
    !Number.isInteger(source.turnIndex) ||
    source.turnIndex < 0 ||
    !arrayOf(selector, (s) => s && typeof s.type === "string") ||
    !arrayOf(item.body, (b) => b && b.type === "TextualBody" && typeof b.value === "string")
  )
    return false;
  const position = selector.find((s) => s.type === "TextPositionSelector");
  const quote = selector.find((s) => s.type === "TextQuoteSelector");
  return (
    Number.isInteger(position?.start) &&
    position.start >= 0 &&
    Number.isInteger(position.end) &&
    position.end > position.start &&
    named(quote?.exact) &&
    item.body.some((b) => b.purpose === "tagging" && named(b.value))
  );
}
const formats = {
  SupportingFile: v => v.blob instanceof Blob && named(v.name) && named(v.mediaType) &&
    Number.isSafeInteger(v.size) && v.size === v.blob.size,
  CodeSuggestions: isCodeSuggestions,
  SpeakerAttributions: v => named(v.sourceId) && arrayOf(v.attributions, row =>
    row && Number.isInteger(row.turnIndex) && row.turnIndex >= 0 && named(row.speaker) &&
    validTimes(row) && row.target?.source === v.sourceId &&
    row.target?.selector?.value === row.turnIndex),

  InterviewReview: (v) =>
    named(v.sourceId) &&
    (v.title == null || typeof v.title === "string") &&
    arrayOf(
      v.layers,
      (layer) => layer && named(layer.id) && named(layer.type) && named(layer.label),
    ),
  CodedPassages: (v) =>
    Array.isArray(v.items) &&
    (v.items.length
      ? v.type === "AnnotationPage" && v.items.every(annotation)
      : v.type === "AnnotationCollection" && v.total === 0),
  CsvFile: (v) => file(v, "text/csv;charset=utf-8"),
  JsonLdFile: (v) => file(v, "application/ld+json"),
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
    arrayOf(
      v.points,
      (p) => p && time(p.time) && (p.hz === null || (Number.isFinite(p.hz) && p.hz > 0)),
    ),
  VideoFrames: (v) => arrayOf(v.frames, (f) => f && time(f.time) && typeof f.url === "string"),
  PoseTrack: (v) => arrayOf(v.frames, (f) => f && time(f.time) && Array.isArray(f.landmarks)),
};
export function checkArtifact(artifact) {
  const key =
    typeof artifact?.type === "string" &&
    artifact.type.startsWith(namespace) &&
    artifact.type.slice(namespace.length);
  if (
    !key ||
    !Object.hasOwn(formats, key) ||
    typeof artifact.value !== "object" ||
    !artifact.value ||
    (artifact.id != null && !named(artifact.id)) ||
    (artifact.value.sourceId != null && !named(artifact.value.sourceId)) ||
    !formats[key](artifact.value)
  ) {
    if (
      key === "InterviewTranscript" &&
      Array.isArray(artifact.value?.segments) &&
      artifact.value.segments.some((segment) => segment && !validTimes(segment))
    ) {
      throw new Error(
        "Check the segment times. Each end needs a start and must come at or after it.",
      );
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
  { signal, onProgress = () => {}, options = {}, artifacts = [] } = {},
) {
  const skill = method(skillId);
  if (!accepts(skill.inputs, input?.type))
    throw new Error(`${skill.label} needs ${skill.inputs.map(typeLabel).join(" or ")}.`);
  checkArtifact(input);
  signal?.throwIfAborted();
  const adapter = await import(`./skills/${skill.id}/skill.js`);
  signal?.throwIfAborted();
  const started = new Date().toISOString();
  const value = await adapter.run(input, { signal, onProgress, options, artifacts });
  signal?.throwIfAborted();
  const id = "urn:uuid:" + crypto.randomUUID();
  const result = {
    id,
    type: skill.output,
    label: adapter.resultLabel?.(value) || typeLabel(skill.output),
    value,
    provenance: {
      "@context": {
        prov: "http://www.w3.org/ns/prov#",
        schema: "https://schema.org/",
      },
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
        "schema:additionalProperty": Object.entries(adapter.provenanceParameters?.(value) || options).map(([name, value]) => ({
          "@type": "schema:PropertyValue",
          "schema:name": name,
          "schema:value": value,
        })),
      },
    },
  };
  checkArtifact(result);
  if (adapter.referencedInputs) {
    const used = result.provenance["prov:wasGeneratedBy"]["prov:used"];
    const known = new Set(used.map(ref => ref["@id"]));
    for (const id of adapter.referencedInputs(result.value)) {
      if (!known.has(id)) { used.push({ "@id": id }); known.add(id); }
    }
  }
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
  const history = new Map();
  const listeners = new Set();
  let active;
  let frameSave;
  const emit = () => listeners.forEach((callback) => callback());
  const node = (id) => nodes.find((item) => item.id === id);
  const artifact = (id) => sources.get(id) || node(id)?.output || null;
  const outputType = (id) => sources.get(id)?.type || (node(id) && method(node(id).skillId).output);
  const compatible = (skillId, fromId) => accepts(method(skillId).inputs, outputType(fromId));
  function descendants(root) {
    const pending = [root];
    const ids = new Set(pending);
    for (const id of pending) {
      for (const item of nodes) {
        if (item.from !== id || ids.has(item.id)) continue;
        ids.add(item.id);
        pending.push(item.id);
      }
    }
    return ids;
  }
  function isAttached(id) {
    let parent = id;
    while (parent && !sources.has(parent)) parent = node(parent)?.from;
    return sources.has(parent);
  }
  function canConnect(id, from) {
    const item = node(id);
    return !!item && compatible(item.skillId, from) && !descendants(id).has(from);
  }
  function ordered(ids = nodes.map((item) => item.id)) {
    const orderedNodes = [];
    const visited = new Set();
    function visit(id) {
      if (visited.has(id) || sources.has(id)) return;
      const item = node(id);
      if (!item) throw new Error("Choose a brick on the workbench.");
      if (!item.from)
        throw new Error("Connect an input to " + method(item.skillId).label + " first.");
      visit(item.from);
      visited.add(id);
      orderedNodes.push(item);
    }
    for (const id of ids) visit(typeof id === "string" ? id : id.id);
    return orderedNodes;
  }
  function connect(id, from) {
    const item = node(id);
    if (!item) throw new Error("Choose a brick on the workbench.");
    if (from != null && !canConnect(id, from))
      throw new Error(
        descendants(id).has(from)
          ? "That connection would make a loop."
          : method(item.skillId).label + " cannot use this kind of material.",
      );
    const next = from ?? null;
    if (item.from === next) return new Set();
    item.from = next;
    return invalidate(id);
  }
  function invalidate(id) {
    const changed = descendants(id);
    if (active && changed.has(active.item.id)) cancel(false);
    for (const child of nodes) if (changed.has(child.id)) clear(child);
    emit();
    return changed;
  }
  function preserve(item) {
    if (!item.output) return;
    const artifact = item.output;
    history.set(artifact.id, {
      id: artifact.id, nodeId: item.id, skillId: item.skillId,
      label: item.skillId === "select-frames" ? artifact.label : method(item.skillId).label, fromId: artifact.provenance["prov:wasDerivedFrom"]["@id"],
      artifact,
    });
  }
  function restoreHistory(entries) {
    if (!Array.isArray(entries)) throw new Error("The earlier results could not be opened.");
    const restored = new Map();
    for (const entry of entries) {
      if (!entry || !methods.has(entry.skillId) || !named(entry.id) || !named(entry.nodeId) ||
          !named(entry.fromId) || !named(entry.label) || restored.has(entry.id) ||
          entry.artifact?.type !== method(entry.skillId).output || entry.id !== entry.artifact?.id ||
          entry.id !== entry.artifact?.provenance?.["@id"] ||
          entry.fromId !== entry.artifact?.provenance?.["prov:wasDerivedFrom"]?.["@id"] ||
          nodes.some(n => n.output?.id === entry.id)) throw new Error("An earlier result refers to a source that could not be read.");
      checkArtifact(entry.artifact);
      restored.set(entry.id, entry);
    }
    history.clear();
    restored.forEach((value,key) => history.set(key,value));
  }
  function clear(item) {
    preserve(item);
    Object.assign(item, {
      status: "ready",
      fraction: null,
      message: "",
      output: null,
    });
  }
  function cancel(notify = true) {
    if (frameSave) {
      frameSave.abort();
      frameSave = null;
    }
    if (!active) return;
    active.controller.abort();
    clear(active.item);
    active = undefined;
    if (notify) emit();
  }
  function reset() {
    cancel(false);
    for (const item of nodes) preserve(item);
    nodes.length = 0;
    emit();
  }
  function insertSource(map, item) {
    checkArtifact(item);
    if (!named(item.id) || map.has(item.id)) throw new Error("Each source needs its own name.");
    map.set(item.id, {
      ...item,
      provenance: item.provenance || {
        "@id": "urn:uuid:" + crypto.randomUUID(),
        "@type": item.type,
      },
    });
  }
  function addSource(item) {
    if (node(item?.id)) throw new Error("This ID already belongs to a brick.");
    insertSource(sources, item);
    emit();
  }
  function setSources(items) {
    const next = new Map();
    for (const item of items) insertSource(next, item);
    cancel(false);
    nodes.length = 0;
    history.clear();
    sources.clear();
    next.forEach((v, k) => sources.set(k, v));
    emit();
  }
  function add(skillId, fromId = null, id = crypto.randomUUID()) {
    method(skillId);
    if (fromId !== null && !compatible(skillId, fromId))
      throw new Error(`${method(skillId).label} cannot use this kind of material.`);
    if (!named(id) || sources.has(id) || node(id)) throw new Error("Each brick needs its own ID.");
    const item = { id, skillId, from: fromId };
    clear(item);
    nodes.push(item);
    emit();
    return item.id;
  }
  function remove(id) {
    const ids = descendants(id);
    if (active && ids.has(active.item.id)) cancel(false);
    for (let i = nodes.length - 1; i >= 0; i--) if (ids.has(nodes[i].id)) { preserve(nodes[i]); nodes.splice(i, 1); }
    emit();
  }
  // Prepare the selected pixels and provenance before touching the board. A failed
  // save, an obsolete editor, or an interrupted import must leave the last result intact.
  async function saveSelectedFrames(from, selection, id) {
    const input = sources.get(from);
    const previous = id == null ? null : node(id);
    if (active || frameSave) throw Error("Let the current save or run finish first.");
    if (
      !input ||
      input.type !== namespace + "InterviewVideo" ||
      (id != null &&
        (!previous ||
          previous.skillId !== "select-frames" ||
          (previous.from != null && previous.from !== from)))
    )
      throw Error("Choose the video connected to this frame selection.");
    const oldOutput = previous?.output,
      oldFrom = previous?.from;
    const artifacts = [
      ...sources.values(),
      ...nodes.map((n) => n.output).filter(Boolean),
      ...[...history.values()].map((layer) => layer.artifact),
    ];
    const controller = new AbortController();
    frameSave = controller;
    let output;
    try {
      output = await runSkill("select-frames", input, {
        options: selection,
        artifacts,
        signal: controller.signal,
      });
      controller.signal.throwIfAborted();
    } finally {
      if (frameSave === controller) frameSave = null;
    }
    if (
      active ||
      sources.get(from) !== input ||
      (previous &&
        (node(id) !== previous || previous.output !== oldOutput || previous.from !== oldFrom))
    )
      throw Error("This selection changed. Open the brick again before saving.");
    if (previous) {
      const affected = descendants(id);
      for (const child of nodes) if (affected.has(child.id)) clear(child);
    }
    const target = previous || { id: crypto.randomUUID(), skillId: "select-frames" };
    Object.assign(target, { from, output, status: "done", message: "", fraction: 1 });
    if (!previous) nodes.push(target);
    emit();
    return target;
  }
  async function run(id, options) {
    const item = node(id);
    if (!item) throw new Error("Choose a brick on the board.");
    if (item.skillId === "select-frames") {
      const saved = await saveSelectedFrames(item.from, options ?? item.output?.value, id);
      return saved.output;
    }
    if (active || frameSave) throw new Error("Let the running brick finish, or stop it first.");
    if (!isAttached(id)) throw new Error("Connect this branch to starting material first.");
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
    history, restoreHistory, saveSelectedFrames,
    artifact,
    compatible,
    canConnect,
    invalidate,
    connect,
    descendants,
    isAttached,
    ordered,
    add,
    remove,
    run,
    cancel,
    reset,
    setSources,
    addSource,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    dispose() {
      listeners.clear();
      reset();
      history.clear();
      sources.clear();
    },
  };
}
