import { zipSync, unzipSync } from "./vendor/fflate/browser.js";
import { checkSelection, codingRows } from "./skills/code-passages/skill.js";
import {
  accepts,
  catalog,
  checkArtifact,
  createStudio,
  namespace,
} from "./engine.js";
import { fromText, loadFile, releaseSource } from "./source.js";

const methods = new Map(catalog.map((method) => [method.id, method]));
const makeId = () => crypto.randomUUID();

const own = (o, k) => Object.hasOwn(o, k);
const samples = (file) => new URL("./samples/" + file, import.meta.url).href;
const sourceTypes = {
  video: namespace + "InterviewVideo",
  audio: namespace + "AudioRecording",
  transcript: namespace + "InterviewTranscript",
};

function interviewRecord(name, id = makeId()) {
  return {
    id,
    name,
    kit: createStudio(),
    notes: "",
    phase: "",
    settings: new Map(),
    reviewFlags: new Map(),
    reviews: new Map(),
    observations: [],
    view: {},
    pendingInputs: new Map(),
  };
}

function addStarter(record) {
  const sources = [...record.kit.sources.values()];
  const written = sources.find((s) => record.kit.compatible("turns", s.id));
  if (written) {
    const split = record.kit.add("turns", written.id);
    record.kit.add("questions", split);
  } else {
    const recording = sources.find((s) => record.kit.compatible("audio", s.id));
    if (recording) record.kit.add("audio", recording.id);
  }
}

function suitableInput(sources, skillId, expected) {
  return (
    sources.find(
      (s) => s.id === expected && accepts(methods.get(skillId).inputs, s.type),
    ) || sources.find((s) => accepts(methods.get(skillId).inputs, s.type))
  );
}

function copySetup(origin, target) {
  const sourceList = [...target.kit.sources.values()];
  const identities = new Map();
  for (const step of origin.kit.nodes) {
    const id = target.kit.add(step.skillId);
    identities.set(step.id, id);
    if (origin.view.sections?.[step.id]) {
      target.view.sections ||= {};
      target.view.sections[id] = origin.view.sections[step.id];
    }
    const options = structuredClone(origin.settings.get(step.id) || {});
    // These selections refer to exact turns in the original interview.
    if (step.skillId === "quotes") delete options.index;
    if (step.skillId === "code-passages") delete options.annotations;
    if (step.skillId === "review") {
      delete options.sourceId;
      delete options.layers;
    }
    if (Object.keys(options).length) target.settings.set(id, options);
    if (origin.reviewFlags.has(step.id))
      target.reviewFlags.set(id, origin.reviewFlags.get(step.id));
  }
  for (const step of origin.kit.nodes) {
    const id = identities.get(step.id);
    const parent = identities.get(step.from);
    if (parent) target.kit.connect(id, parent);
    else if (
      origin.kit.sources.has(step.from) ||
      origin.pendingInputs.has(step.id)
    ) {
      const expected = step.from || origin.pendingInputs.get(step.id);
      const source = suitableInput(sourceList, step.skillId, expected);
      if (source) target.kit.connect(id, source.id);
      else target.pendingInputs.set(id, expected);
    }
  }
}

function disposeInterview(record) {
  const inputs = [...record.kit.sources.values()];
  record.unsubscribe?.();
  record.kit.dispose();
  inputs.forEach(releaseSource);
}

function checkInputs(inputs) {
  if (!Array.isArray(inputs))
    throw new Error("Choose material for this interview.");
  const ids = new Set();
  for (const item of inputs) {
    checkArtifact(item);
    if (sourceTypes[item.id] !== item.type || ids.has(item.id)) {
      throw new Error("Choose one file of each kind per interview.");
    }
    ids.add(item.id);
  }
}

function pairingFor(sources, requested) {
  if (!requested) return null;
  const transcript = sources.find((s) => s.id === "transcript");
  const recordings = sources.filter(
    (s) => s.id === "video" || s.id === "audio",
  );
  if (!transcript || recordings.length !== 1)
    throw new Error(
      "Pairing needs one transcript and one recording. Leave the box clear to keep separate sources.",
    );
  const target = recordings[0].provenance?.["@id"];
  const previous = transcript.provenance?.["prov:wasDerivedFrom"]?.["@id"];
  if (!target || (previous && previous !== target))
    throw new Error(
      "This transcript already has a different recording as its source.",
    );
  return () => {
    transcript.provenance["prov:wasDerivedFrom"] = { "@id": target };
  };
}

function snapshotInterview(record) {
  const nodeIds = new Set(record.kit.nodes.map((n) => n.id));
  const live = (map) => [...map].filter(([id]) => nodeIds.has(id));
  return {
    id: record.id,
    name: record.name,
    notes: record.notes,
    phase: record.phase,
    sources: [...record.kit.sources.values()].map((item) => {
      if (!(item.value.blob instanceof Blob)) return item;
      const { url, poster, captions, ...value } = item.value;
      return {
        ...item,
        value,
        sampleDisplay:
          poster === samples("station-poster.webp") &&
          captions === samples("station-interview.vtt"),
      };
    }),
    nodes: record.kit.nodes.map(
      ({ id, skillId, from, output, status, message }) => ({
        id,
        skillId,
        from: from || null,
        output,
        status,
        message,
      }),
    ),
    settings: live(record.settings),
    reviewFlags: live(record.reviewFlags),
    reviews: live(record.reviews).filter(
      ([id, outputId]) => record.kit.artifact(id)?.id === outputId,
    ),
    observations: record.observations,
    view: {
      ...record.view,
      sections: Object.fromEntries(
        Object.entries(record.view.sections || {}).filter(([id]) =>
          nodeIds.has(id),
        ),
      ),
    },
    pendingInputs: live(record.pendingInputs),
  };
}

// A store-only ZIP keeps even large media in its original format. study.json
// references named files so researchers can also open the archive outside Studio.
const safeName = (name) =>
  String(name || "recording")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .slice(0, 100);
async function pack(manifest) {
  const members = {};
  const pending = [];
  let count = 0;
  const json = JSON.stringify(
    manifest,
    function (_key, value) {
      const blob = value instanceof Blob;
      if (!blob && !(value instanceof Float32Array)) return value;
      const filename = blob ? safeName(this.name) : "samples.f32le";
      const path = "attachments/" + ++count + "-" + filename;
      if (blob)
        pending.push(
          value.arrayBuffer().then((buffer) => {
            members[path] = new Uint8Array(buffer);
          }),
        );
      else {
        const bytes = new Uint8Array(value.length * 4);
        const data = new DataView(bytes.buffer);
        for (let i = 0; i < value.length; i++)
          data.setFloat32(i * 4, value[i], true);
        members[path] = bytes;
      }
      return {
        $attachment: path,
        kind: blob ? "blob" : "float32-le",
        size: blob ? value.size : value.byteLength,
        mediaType: blob ? value.type : "application/octet-stream",
      };
    },
    2,
  );
  members["study.json"] = new TextEncoder().encode(json);
  await Promise.all(pending);
  return new Blob([zipSync(members, { level: 0 })], {
    type: "application/zip",
  });
}

function badFile() {
  throw new Error(
    "This study file is incomplete or uses a format this version cannot open.",
  );
}
function mapOf(entries, test = () => true) {
  if (!Array.isArray(entries)) badFile();
  const map = new Map();
  for (const pair of entries) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      typeof pair[0] !== "string" ||
      map.has(pair[0]) ||
      !test(pair[1])
    )
      badFile();
    map.set(pair[0], pair[1]);
  }
  return map;
}

async function unpack(file) {
  if (!(file instanceof Blob) || file.size < 22 || file.size > 0xffffffff)
    badFile();
  try {
    const names = new Set();
    let total = 0;
    const members = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter(entry) {
        total += entry.size;
        if (
          names.has(entry.name) ||
          entry.compression !== 0 ||
          entry.size !== entry.originalSize ||
          total > file.size ||
          !(
            entry.name === "study.json" ||
            /^attachments\/[0-9]+-[A-Za-z0-9._-]+$/.test(entry.name)
          )
        )
          badFile();
        names.add(entry.name);
        return true;
      },
    });
    if (!own(members, "study.json")) badFile();
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(members["study.json"]),
      (_key, value) => {
        if (!object(value) || !own(value, "$attachment")) return value;
        const path = value.$attachment;
        if (
          !names.delete(path) ||
          path === "study.json" ||
          typeof value.mediaType !== "string"
        )
          badFile();
        const bytes = members[path];
        if (value.size !== bytes.byteLength) badFile();
        if (value.kind === "blob")
          return new Blob([bytes], { type: value.mediaType });
        if (value.kind !== "float32-le" || bytes.length % 4) badFile();
        const view = new DataView(
          bytes.buffer,
          bytes.byteOffset,
          bytes.byteLength,
        );
        const pcm = new Float32Array(bytes.length / 4);
        for (let i = 0; i < pcm.length; i++)
          pcm[i] = view.getFloat32(i * 4, true);
        return pcm;
      },
    );
  } catch {
    badFile();
  }
}

const object = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const string = (value) => typeof value === "string";

function restoreInterview(raw) {
  if (
    !object(raw) ||
    !string(raw.id) ||
    !raw.id ||
    !string(raw.name) ||
    !string(raw.notes) ||
    !string(raw.phase) ||
    !Array.isArray(raw.sources) ||
    !Array.isArray(raw.nodes) ||
    !Array.isArray(raw.observations) ||
    !object(raw.view)
  )
    badFile();
  const result = interviewRecord(raw.name, raw.id);
  const newUrls = [];
  try {
    const sources = raw.sources.map((saved) => {
      if (
        !object(saved) ||
        !object(saved.value) ||
        !string(saved.label) ||
        !string(saved.type) ||
        !object(saved.provenance) ||
        !string(saved.provenance["@id"])
      )
        badFile();
      const { sampleDisplay, ...source } = saved;
      if (source.id === "transcript") {
        if (!source.type.endsWith("#InterviewTranscript")) badFile();
        // A text field with arbitrary HTML remains text. Never accept a player URL from an archive.
        source.value = {
          text: source.value.text,
          ...(source.value.segments ? { segments: source.value.segments } : {}),
        };
      } else {
        const { blob, name, duration, width, height } = source.value;
        const expected =
          source.id === "video" ? "#InterviewVideo" : "#AudioRecording";
        if (
          !source.type.endsWith(expected) ||
          !(blob instanceof Blob) ||
          !blob.size ||
          !string(name) ||
          !Number.isFinite(duration) ||
          duration <= 0 ||
          !Number.isFinite(width) ||
          !Number.isFinite(height) ||
          width < 0 ||
          height < 0
        )
          badFile();
        const url = URL.createObjectURL(blob);
        newUrls.push(url);
        source.value = { blob, name, duration, width, height, url };
        if (
          sampleDisplay &&
          source.provenance["@id"] === samples("station-interview.webm") + "#v1"
        )
          Object.assign(source.value, {
            poster: samples("station-poster.webp"),
            captions: samples("station-interview.vtt"),
          });
      }
      return source;
    });
    checkInputs(sources);
    const mediaIds = new Set(
      sources
        .filter((s) => s.id !== "transcript")
        .map((s) => s.provenance["@id"]),
    );
    for (const source of sources) {
      const parent = source.provenance["prov:wasDerivedFrom"];
      if (
        parent != null &&
        (source.id !== "transcript" ||
          !string(parent["@id"]) ||
          (mediaIds.size && !mediaIds.has(parent["@id"])))
      )
        badFile();
    }
    result.kit.setSources(sources);
    for (const node of raw.nodes) {
      if (
        !object(node) ||
        !methods.has(node.skillId) ||
        !string(node.id) ||
        !node.id ||
        ["__proto__", "prototype", "constructor"].includes(node.id) ||
        (node.from !== null && !string(node.from))
      )
        badFile();
      result.kit.add(node.skillId, null, node.id);
    }
    for (const node of raw.nodes)
      if (node.from !== null) result.kit.connect(node.id, node.from);
    const nodeIds = new Set(result.kit.nodes.map((n) => n.id));
    result.settings = mapOf(raw.settings, object);
    result.reviewFlags = mapOf(raw.reviewFlags, (v) => typeof v === "boolean");
    result.reviews = mapOf(raw.reviews, string);
    result.pendingInputs = mapOf(raw.pendingInputs || [], string);
    for (const map of [
      result.settings,
      result.reviewFlags,
      result.reviews,
      result.pendingInputs,
    ]) {
      if ([...map.keys()].some((id) => !nodeIds.has(id))) badFile();
    }
    for (const [i, node] of raw.nodes.entries()) {
      if (
        !["ready", "error", "done"].includes(node.status) ||
        !string(node.message)
      )
        badFile();
      if (node.status === "done") {
        const output = node.output;
        if (
          !output ||
          !string(output.id) ||
          !string(output.label) ||
          node.from === null ||
          output.type !== methods.get(node.skillId).output ||
          !object(output.provenance) ||
          output.provenance["@id"] !== output.id
        )
          badFile();
        checkArtifact(output);
        if (
          output.value.frames?.some(
            (f) =>
              own(f, "url") &&
              !/^data:image\/(?:png|webp|jpeg);base64,[A-Za-z0-9+/=\s]+$/.test(
                f.url,
              ),
          )
        )
          badFile();
      } else if (node.output) badFile();
      Object.assign(result.kit.nodes[i], {
        output: node.output,
        status: node.status,
        fraction: node.output ? 1 : null,
        message: node.message,
      });
    }
    for (const n of result.kit.nodes.filter((n) => n.output)) {
      const parent = result.kit.artifact(n.from);
      if (
        !result.kit.isAttached(n.id) ||
        !parent ||
        n.output.provenance["prov:wasDerivedFrom"]?.["@id"] !==
          (parent.provenance?.["@id"] || parent.id)
      )
        badFile();
    }
    const identities = new Set(
      [
        ...result.kit.sources.values(),
        ...result.kit.nodes.flatMap((n) => (n.output ? [n.output] : [])),
      ].map((a) => a.provenance["@id"]),
    );
    if (
      identities.size !==
      result.kit.sources.size + result.kit.nodes.filter((n) => n.output).length
    )
      badFile();
    const sourceIds = new Set(
      [...result.kit.sources.values()].map((s) => s.provenance["@id"]),
    );
    if (
      raw.observations.some(
        (o) =>
          !object(o) ||
          !string(o.id) ||
          !string(o.text) ||
          !o.text.trim() ||
          !sourceIds.has(o.sourceId) ||
          (o.start != null && (!Number.isFinite(o.start) || o.start < 0)) ||
          (o.end != null &&
            (!Number.isFinite(o.end) || o.start == null || o.end < o.start)),
      )
    )
      badFile();
    if (
      raw.view.sections != null &&
      (!object(raw.view.sections) ||
        Object.entries(raw.view.sections).some(
          ([id, label]) => !nodeIds.has(id) || !string(label),
        ))
    )
      badFile();
    if (
      raw.view.decisions != null &&
      (!Array.isArray(raw.view.decisions) ||
        raw.view.decisions.some(
          (d) =>
            !object(d) ||
            !string(d.nodeId) ||
            !methods.has(d.skillId) ||
            !string(d.outputId) ||
            !["approved", "rejected"].includes(d.decision) ||
            !string(d.time) ||
            !Number.isFinite(Date.parse(d.time)),
        ))
    )
      badFile();
    for (const [id, outputId] of result.reviews)
      if (result.kit.artifact(id)?.id !== outputId) badFile();
    for (const node of result.kit.nodes.filter(
      (n) => n.output && n.skillId === "code-passages",
    )) {
      const parent = result.kit.artifact(node.from),
        parentId = parent.provenance["@id"];
      if (node.output.value.belongsTo !== parentId) badFile();
      for (const row of codingRows(node.output.value))
        checkSelection(parent.value.turns, parentId, row);
    }
    Object.assign(result, {
      notes: raw.notes,
      phase: raw.phase,
      observations: raw.observations,
      view: raw.view,
    });
    return result;
  } catch (e) {
    result.kit.dispose();
    newUrls.forEach((url) => URL.revokeObjectURL(url));
    throw e;
  }
}

export function createStudy({
  canSwitch = () => true,
  onActivate = () => {},
} = {}) {
  const listeners = new Set();
  let records = [],
    active,
    revision = 0,
    saved = 0,
    notifyQueued = false;
  function notify() {
    if (notifyQueued) return;
    notifyQueued = true;
    queueMicrotask(() => {
      notifyQueued = false;
      listeners.forEach((fn) => fn());
    });
  }
  function touch() {
    revision++;
    notify();
  }
  function guard() {
    if (
      !canSwitch() ||
      records.some((r) => r.kit.nodes.some((n) => n.status === "running"))
    ) {
      throw new Error(
        "Let the run finish or stop it before changing interviews.",
      );
    }
  }
  function selected(next) {
    const previous = active;
    active = next;
    onActivate(next, previous);
    notify();
  }
  function listen(record) {
    record.unsubscribe = record.kit.subscribe(touch);
  }
  const study = {
    title: "My interview study",
    question: "",
    guide: "",
    get active() {
      return active;
    },
    get interviews() {
      return records.slice();
    },
    get dirty() {
      return revision !== saved;
    },
    get revision() {
      return revision;
    },
    touch,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    markSaved(version = revision) {
      saved = version;
      notify();
    },
    addInterview({
      name,
      sources = [],
      copyFrom,
      starter = true,
      initial = false,
      pair = false,
    }) {
      guard();
      checkInputs(sources);
      const attach = pairingFor(sources, pair);
      const record = interviewRecord(
        String(name || "").trim() || "Interview " + (records.length + 1),
      );
      try {
        record.kit.setSources(sources);
        if (copyFrom) {
          const origin = records.find((r) => r.id === copyFrom);
          if (!origin) throw new Error("Choose a setup from this study.");
          copySetup(origin, record);
        } else if (starter) addStarter(record);
      } catch (error) {
        record.kit.dispose();
        throw error;
      }
      attach?.();
      listen(record);
      records.push(record);
      touch();
      if (initial && records.length === 1) saved = revision;
      selected(record);
      return record;
    },
    activate(id) {
      if (active?.id === id) return;
      guard();
      const next = records.find((r) => r.id === id);
      if (!next) throw new Error("Choose an interview in this study.");
      selected(next);
    },
    addMaterial(inputs, { pair = false } = {}) {
      guard();
      if (!active) throw new Error("Add an interview first.");
      const combined = [...active.kit.sources.values(), ...inputs];
      checkInputs(combined);
      const attach = pairingFor(combined, pair);
      for (const source of inputs) active.kit.addSource(source);
      attach?.();
      if (!active.kit.nodes.length) addStarter(active);
      for (const [id, expected] of active.pendingInputs) {
        const node = active.kit.nodes.find((n) => n.id === id);
        if (!node || node.from) {
          active.pendingInputs.delete(id);
          continue;
        }
        const source = suitableInput(
          [...active.kit.sources.values()],
          node.skillId,
          expected,
        );
        if (source) {
          active.kit.connect(id, source.id);
          active.pendingInputs.delete(id);
        }
      }
      selected(active);
    },
    serialize() {
      guard();
      return pack({
        format: 1,
        title: study.title,
        question: study.question,
        guide: study.guide,
        active: active?.id,
        interviews: records.map(snapshotInterview),
      });
    },
    async load(file) {
      guard();
      const before = revision;
      const doc = await unpack(file);
      if (
        !object(doc) ||
        doc.format !== 1 ||
        !string(doc.title) ||
        !string(doc.question) ||
        !string(doc.guide) ||
        !Array.isArray(doc.interviews) ||
        !doc.interviews.length
      )
        badFile();
      const next = [];
      let chosen;
      try {
        for (const item of doc.interviews) {
          if (next.some((r) => r.id === item.id)) badFile();
          next.push(restoreInterview(item));
        }
        chosen = next.find((r) => r.id === doc.active);
        if (!chosen) badFile();
        guard();
        if (revision !== before)
          throw new Error(
            "The study changed while opening this file. Save your changes and try again.",
          );
      } catch (error) {
        next.forEach(disposeInterview);
        throw error;
      }
      const old = records;
      records = next;
      records.forEach(listen);
      Object.assign(study, {
        title: doc.title,
        question: doc.question,
        guide: doc.guide,
      });
      touch();
      saved = revision;
      selected(chosen);
      old.forEach(disposeInterview);
      return chosen;
    },
    dispose() {
      listeners.clear();
      records.forEach(disposeInterview);
      records = [];
      active = null;
    },
  };
  return study;
}

function make(tag, text = "", cls = "") {
  const element = document.createElement(tag);
  element.textContent = text;
  if (cls) element.className = cls;
  return element;
}
function control(title, run) {
  const button = make("button", title, "study-action");
  button.type = "button";
  button.addEventListener("click", run);
  return button;
}
function field(title, input) {
  const label = make("label", "", "study-field");
  label.append(make("span", title), input);
  return label;
}
function summarize(node, record) {
  if (!node.from) return "Needs an input";
  if (node.status === "running") return "Running";
  if (node.status === "error") return "Check brick · " + node.message;
  if (!node.output) {
    const last = record.view.decisions?.findLast((d) => d.nodeId === node.id);
    return last?.decision === "rejected"
      ? "Rejected · rerun needed"
      : "Ready to run";
  }
  const { value } = node.output;
  let detail = "";
  for (const [k, unit] of Object.entries({
    turns: "turn",
    questions: "question",
    quotes: "quote",
    items: "code",
    points: "pitch sample",
    frames: "frame",
    layers: "layer",
  })) {
    if (!Array.isArray(value[k])) continue;
    const count = value[k].length;
    detail = count + " " + unit + (count === 1 ? "" : "s");
    break;
  }
  if (!detail && value.samples)
    detail =
      (value.samples.length / value.sampleRate).toFixed(1) + " s of sound";
  if (!detail && value.filename) detail = value.filename;
  if (!detail && value.text)
    detail = value.text.trim().split(/\s+/).length + " words";
  const reviewed = record.reviews.get(node.id) === node.output.id;
  const state = reviewed
    ? "Reviewed"
    : (record.reviewFlags.get(node.id) ?? node.skillId === "transcribe")
      ? "Needs review"
      : "Done";
  return detail ? state + " · " + detail : state;
}
function exampleResult(output) {
  if (!output) return "";
  const value = output.value;
  const text =
    value.quotes?.[0]?.text ||
    value.questions?.[0]?.text ||
    value.turns?.[0]?.text;
  if (text)
    return "“" + (text.length > 100 ? text.slice(0, 100) + "…" : text) + "”";
  if (value.items?.length) {
    const labels = new Set(
      value.items.flatMap((item) =>
        item.body.filter((b) => b.purpose === "tagging").map((b) => b.value),
      ),
    );
    return [...labels].slice(0, 3).join(", ");
  }
  if (value.layers?.length)
    return value.layers
      .slice(0, 3)
      .map((layer) => layer.label)
      .join(", ");
  return "";
}

function overview(study) {
  const records = study.interviews;
  const rows = new Map();
  for (const [i, r] of records.entries()) {
    const seen = new Map();
    for (const n of r.kit.nodes) {
      const count = (seen.get(n.skillId) || 0) + 1;
      seen.set(n.skillId, count);
      const key = n.skillId + ":" + count;
      if (!rows.has(key))
        rows.set(key, {
          label:
            methods.get(n.skillId).label +
            (count > 1 ? " (" + count + ")" : ""),
          cells: records.map(() => "No brick"),
        });
      const options = Object.entries(r.settings.get(n.id) || {}).filter(
        ([, v]) => ["number", "boolean", "string"].includes(typeof v),
      );
      const settings = options.map(([key, v]) => key + " = " + v).join(", ");
      rows.get(key).cells[i] = {
        state: summarize(n, r) + (settings ? " · " + settings : ""),
        example: exampleResult(n.output),
      };
    }
  }
  const header = records.map((r) =>
    r.phase
      ? (r.name || "Untitled interview") + " · " + r.phase
      : r.name || "Untitled interview",
  );
  return { header, rows: [...rows.values()] };
}
function drawOverview(host, model) {
  host.replaceChildren();
  if (!model.rows.length) {
    host.append(
      make("p", "Add a brick to an interview to see its progress here."),
    );
    return;
  }
  const table = make("table");
  const head = table.createTHead().insertRow();
  for (const text of ["Brick", ...model.header]) {
    const th = make("th", text);
    th.scope = "col";
    head.append(th);
  }
  const body = table.createTBody();
  for (const row of model.rows) {
    const tr = body.insertRow(),
      th = make("th", row.label);
    th.scope = "row";
    tr.append(th);
    for (const cell of row.cells) {
      const td = make("td", typeof cell === "string" ? cell : cell.state);
      if (cell.example) td.append(make("span", cell.example, "study-example"));
      tr.append(td);
    }
  }
  host.append(table);
}

export function materialDialog(host, study, existing) {
  const target = study.active;
  const dialog = make("dialog", "", "study-dialog");
  dialog.setAttribute(
    "aria-label",
    existing ? "Add material" : "Add interview",
  );
  const form = make("form", "", "study-form");
  const heading = make("h2", existing ? "Add material" : "Add interview");
  const name = make("input");
  name.value = "Interview " + (study.interviews.length + 1);
  name.required = !existing;
  const copy = make("select");
  copy.append(new Option("Start with suggested bricks", ""));
  for (const r of study.interviews)
    copy.append(new Option("Use setup from " + r.name, r.id));
  copy.value = target?.id || "";
  const files = make("input");
  files.type = "file";
  files.multiple = true;
  files.accept = "audio/*,video/*,.vtt,.txt,.webm,.mp4,.wav,.m4a,.mp3,.mov";
  const text = make("textarea");
  text.rows = 3;
  const pair = make("input");
  pair.type = "checkbox";
  const pairing = make("label", "", "study-pair");
  pairing.append(
    pair,
    make("span", "The transcript belongs to this recording"),
  );
  const error = make("p", "", "study-message");
  error.setAttribute("role", "alert");
  const actions = make("div", "", "study-actions");
  const submit = make(
    "button",
    existing ? "Add material" : "Add interview",
    "study-action study-submit",
  );
  submit.type = "submit";
  actions.append(
    submit,
    control("Cancel", () => dialog.close()),
  );
  form.append(heading);
  if (!existing)
    form.append(field("Interview name", name), field("Brick setup", copy));
  form.append(
    make(
      "p",
      existing
        ? "Add a recording or transcript to this interview."
        : "Add your material now or leave this interview empty for later.",
    ),
    field("Recording or transcript files", files),
    field("Or paste a transcript", text),
    pairing,
    error,
    actions,
  );
  dialog.append(form);
  host.append(dialog);
  const controller = new AbortController();
  dialog.addEventListener(
    "close",
    () => {
      controller.abort();
      dialog.remove();
    },
    { once: true },
  );
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    error.textContent = "";
    const inputs = [];
    let taken = false;
    try {
      if (text.value.trim()) inputs.push(fromText(text.value));
      for (const file of files.files)
        inputs.push(await loadFile(file, { signal: controller.signal }));
      controller.signal.throwIfAborted();
      if (existing && target !== study.active)
        throw new Error(
          "The current interview changed. Close this form and choose it again.",
        );
      if (existing && !inputs.length)
        throw new Error("Choose a file or paste a transcript first.");
      if (existing) study.addMaterial(inputs, { pair: pair.checked });
      else
        study.addInterview({
          name: name.value,
          copyFrom: copy.value,
          sources: inputs,
          pair: pair.checked,
        });
      taken = true;
      dialog.close();
    } catch (e) {
      if (!controller.signal.aborted)
        error.textContent =
          e.message ||
          "The material could not be opened. Your entries are still here.";
    } finally {
      if (!taken) inputs.forEach(releaseSource);
      submit.disabled = false;
    }
  });
  dialog.showModal();
}

export function mountStudy(host, study) {
  host.classList.add("study-panel");
  const bar = make("div", "", "study-bar"),
    summary = make("div", "", "study-summary");
  const title = make("strong", "", "study-heading"),
    count = make("span", "", "study-count");
  summary.append(title, count);
  const active = make("select");
  active.setAttribute("aria-label", "Current interview");
  const more = control("Study details", () => {
    details.hidden = !details.hidden;
    more.setAttribute("aria-expanded", String(!details.hidden));
    render();
  });
  const details = make("section", "", "study-details");
  details.id = "study-details";
  details.hidden = true;
  more.setAttribute("aria-controls", details.id);
  more.setAttribute("aria-expanded", "false");
  const add = control("Add interview", () =>
    materialDialog(host, study, false),
  );
  const buttons = make("div", "", "study-actions");
  buttons.append(active, add, more);
  bar.append(summary, buttons);
  const form = make("div", "", "study-fields");
  const fields = {};
  for (const [key, label, multiline] of [
    ["title", "Study name"],
    ["question", "Research question", true],
    ["guide", "Interview guide", true],
    ["name", "Interview name"],
    ["phase", "Interview phase"],
    ["notes", "Interview notes", true],
  ]) {
    const input = make(multiline ? "textarea" : "input");
    if (multiline) input.rows = 2;
    input.addEventListener("input", () => {
      const record = ["title", "question", "guide"].includes(key)
        ? study
        : study.active;
      if (record) {
        record[key] = input.value;
        study.touch();
      }
    });
    fields[key] = input;
  }
  const projectFields = make("fieldset"),
    interviewFields = make("fieldset");
  projectFields.append(make("legend", "Study plan"));
  interviewFields.append(make("legend", "Current interview"));
  for (const [key, label] of [
    ["title", "Study name"],
    ["question", "Research question"],
    ["guide", "Interview guide"],
  ])
    projectFields.append(field(label, fields[key]));
  for (const [key, label] of [
    ["name", "Interview name"],
    ["phase", "Interview phase"],
    ["notes", "Interview notes"],
  ])
    interviewFields.append(field(label, fields[key]));
  const material = control("Add material", () =>
    materialDialog(host, study, true),
  );
  interviewFields.append(material);
  form.append(projectFields, interviewFields);
  const matrix = make("div", "", "study-matrix");
  matrix.tabIndex = 0;
  matrix.setAttribute("role", "region");
  matrix.setAttribute("aria-label", "Interview comparison");
  const boardHeading = make("h3", "Compare interviews");
  const footer = make("div", "", "study-files"),
    status = make("p", "", "study-status");
  const save = control("Save study", async () => {
    save.disabled = true;
    const version = study.revision;
    try {
      const blob = await study.serialize(),
        url = URL.createObjectURL(blob),
        a = make("a");
      a.href = url;
      a.download = (safeName(study.title) || "interviews") + ".brickbox.zip";
      host.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      study.markSaved(version);
      message.textContent = "Study downloaded.";
    } catch (e) {
      message.textContent = e.message;
    } finally {
      save.disabled = false;
    }
  });
  const picker = make("input");
  picker.type = "file";
  picker.accept = ".zip,application/zip";
  picker.hidden = true;
  const open = control("Open study", () => picker.click());
  const message = make("p", "", "study-message");
  message.setAttribute("role", "status");
  picker.addEventListener("change", async () => {
    const file = picker.files[0];
    picker.value = "";
    if (
      !file ||
      (study.dirty &&
        !confirm(
          "Open another study and discard your unsaved changes? Cancel to save a copy first.",
        ))
    )
      return;
    open.disabled = true;
    try {
      await study.load(file);
      message.textContent = "Study opened.";
    } catch (e) {
      message.textContent = e.message || "This study could not be opened.";
    } finally {
      open.disabled = false;
    }
  });
  const saveBar = make("div", "", "study-actions");
  saveBar.append(save, open, picker);
  footer.append(
    make(
      "p",
      "Save a ZIP to keep the study, its recordings and its results on your device.",
    ),
    saveBar,
    status,
  );
  details.append(form, boardHeading, matrix, footer);
  host.replaceChildren(bar, details, message);
  active.addEventListener("change", () => {
    try {
      study.activate(active.value);
      message.textContent = "";
    } catch (e) {
      active.value = study.active?.id || "";
      message.textContent = e.message;
    }
  });
  let listKey = "",
    matrixKey = "";
  function render() {
    const record = study.active,
      records = study.interviews;
    title.textContent = study.title.trim() || "Untitled study";
    count.textContent =
      records.length + " interview" + (records.length === 1 ? "" : "s");
    const options = records.map((r) => [
      r.id,
      r.name.trim() || "Untitled interview",
    ]);
    const key = JSON.stringify(options);
    if (listKey !== key) {
      active.replaceChildren(
        ...options.map(([id, label]) => new Option(label, id)),
      );
      listKey = key;
    }
    active.value = record?.id || "";
    active.disabled = !record;
    material.disabled = !record;
    if (details.hidden) return;
    for (const [key, input] of Object.entries(fields)) {
      const owner = ["title", "question", "guide"].includes(key)
        ? study
        : record;
      const value = owner?.[key] || "";
      if (input.value !== value) input.value = value;
      input.disabled = !owner;
    }
    const model = overview(study),
      key2 = JSON.stringify(model);
    if (matrixKey !== key2) {
      drawOverview(matrix, model);
      matrixKey = key2;
    }
    status.textContent = study.dirty ? "Unsaved changes" : "No unsaved changes";
  }
  const leave = (e) => {
    if (study.dirty) {
      e.preventDefault();
      e.returnValue = "";
    }
  };
  window.addEventListener("beforeunload", leave);
  const unsubscribe = study.subscribe(render);
  render();
  return () => {
    unsubscribe();
    window.removeEventListener("beforeunload", leave);
  };
}
