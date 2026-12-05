import { checkSelection as checkFrames } from "./skills/select-frames/skill.js";
import { prepareWorkbenchSections } from "./board-migration.js";
import { openInterviewFolders } from "./board-native-seed.js";
import { newBoard, releaseBoard, restoreBoard, restoreBoardArtifact } from "./board-model.js";
import { newGoal, restoreGoal } from "./goal.js";
import { packStudy as pack, unpackStudy as unpack } from "./layer-archive.js";
import { validateCodingArchive } from "./agent-coding-archive.js";
import { checkSelection, codingRows } from "./skills/code-passages/skill.js";
import {
  accepts,
  catalog,
  checkArtifact,
  createStudio,
  namespace,
} from "./engine.js";
import {
  downloadSupportingFile,
  fromText,
  loadFile,
  releaseSource,
  revisedTranscript,
  supportingFile,
} from "./source.js";

const methods = new Map(catalog.map((method) => [method.id, method]));
const makeId = () => crypto.randomUUID();

const own = (o, k) => Object.hasOwn(o, k);
const isSupportingFile = (source) =>
  source?.type === namespace + "SupportingFile";
const transcriptType = namespace + "InterviewTranscript";
const revisionIdPattern =
  /^transcript-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fileIdPattern =
  /^file-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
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
  const reviewSource = sources.find((s) => record.kit.compatible("review", s.id));
  if (reviewSource) record.kit.add("review", reviewSource.id);
}

// A revision may refer to a machine transcript even after its brick was rerun.
function transcriptVersions(record) {
  const versions = new Map();
  if (!record) return versions;
  for (const artifact of [
    ...record.kit.sources.values(),
    ...record.kit.nodes.map((n) => n.output),
    ...[...(record.kit.history?.values() || [])].map((entry) => entry.artifact),
  ]) {
    if (artifact?.type === transcriptType)
      versions.set(artifact.provenance["@id"], artifact);
  }
  return versions;
}

function checkRevisions(sources, versions) {
  const byId = new Map(versions);
  for (const source of sources) {
    if (source.type === transcriptType)
      byId.set(source.provenance?.["@id"], source);
  }
  for (const source of sources.filter((s) => revisionIdPattern.test(s.id))) {
    const seen = new Set([source.provenance?.["@id"]]);
    let cursor = source;
    while (cursor && revisionIdPattern.test(cursor.id)) {
      const parent = cursor.provenance?.["prov:wasRevisionOf"]?.["@id"];
      if (!byId.has(parent) || seen.has(parent))
        throw new Error(
          "This revision needs its earlier transcript in the same interview.",
        );
      seen.add(parent);
      cursor = byId.get(parent);
    }
  }
}

function suitableInput(sources, skillId, expected) {
  const suitable = sources.filter((source) => accepts(methods.get(skillId).inputs, source.type));
  return (
    suitable.find((source) => source.id === expected) ||
    (suitable.length === 1 ? suitable[0] : null)
  );
}

function copySetup(origin, target) {
  if (origin.view.sectionNames)
    target.view.sectionNames = [...origin.view.sectionNames];
  const sourceList = [...target.kit.sources.values()];
  const identities = new Map();
  for (const step of origin.kit.nodes) {
    const id = target.kit.add(step.skillId);
    identities.set(step.id, id);
    if (origin.view.sections?.[step.id]) {
      target.view.sections ||= {};
      target.view.sections[id] = origin.view.sections[step.id];
    }
    if (origin.view.presentations?.[step.id]) {
      target.view.presentations ||= {};
      target.view.presentations[id] = structuredClone(
        origin.view.presentations[step.id],
      );
    }
    const evidenceSpecific = [
      "propose-codes",
      "review-codes",
      "label-speakers",
      "select-frames",
    ].includes(step.skillId);
    const options = evidenceSpecific
      ? {}
      : structuredClone(origin.settings.get(step.id) || {});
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

function disposeInterview(record, retainedUrls = new Set()) {
  const inputs = [...record.kit.sources.values()];
  record.unsubscribe?.();
  record.kit.dispose();
  for (const source of inputs) {
    if (!retainedUrls.has(source.value?.url)) releaseSource(source);
  }
}

const additionalMaterialId =
  /^(video|audio|text)-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function materialSlot(id) {
  const match = additionalMaterialId.exec(id);
  if (!match) return id;
  return match[1] === "text" ? "transcript" : match[1];
}

function allocateMaterialIds(inputs, existing = []) {
  if (!Array.isArray(inputs)) throw new Error("Choose material for this interview.");
  const reserved = new Set(existing.map((source) => source.id));
  return inputs.map((source) => {
    let id = source.id;
    if (reserved.has(id) && own(sourceTypes, id)) {
      id = (id === "transcript" ? "text" : id) + "-" + makeId();
    }
    reserved.add(id);
    if (!source.provenance && own(sourceTypes, source.id))
      return { ...source, id, provenance: { "@id": "urn:uuid:" + makeId(), "@type": source.type } };
    return id === source.id ? source : { ...source, id };
  });
}

const boardSourceId = /^board-source-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function checkInputs(inputs) {
  if (!Array.isArray(inputs)) throw new Error("Choose material for this interview.");
  const ids = new Set(),
    canonical = new Set();
  for (const item of inputs) {
    checkArtifact(item);
    const identity = item.provenance?.["@id"];
    if (typeof identity !== "string" || !identity || canonical.has(identity) || ids.has(item.id))
      throw new Error("Each new material needs its own identifier.");
    ids.add(item.id);
    canonical.add(identity);
    // Board files may also be typed results selected from a brick.
    if (boardSourceId.test(item.id)) continue;
    if (isSupportingFile(item)) {
      if (!fileIdPattern.test(item.id))
        throw new Error("Each supporting file needs its own identifier.");
    } else if (revisionIdPattern.test(item.id) && item.type === transcriptType) {
      if (!item.provenance?.["prov:wasRevisionOf"]?.["@id"])
        throw new Error("Choose an earlier transcript for this revision.");
    } else if (sourceTypes[materialSlot(item.id)] !== item.type) {
      throw new Error("Choose a recording, transcript or supporting file for this interview.");
    }
  }
  const recordings = new Set(
    inputs
      .filter((item) => [sourceTypes.audio, sourceTypes.video].includes(item.type))
      .map((item) => item.provenance["@id"]),
  );
  for (const item of inputs) {
    const parent = item.provenance["prov:wasDerivedFrom"];
    if (parent == null || boardSourceId.test(item.id)) continue;
    if (
      item.type !== transcriptType ||
      typeof parent["@id"] !== "string" ||
      !parent["@id"] ||
      (recordings.size && !recordings.has(parent["@id"]))
    )
      throw new Error("Include the recording that this transcript already cites.");
  }
}

function pairingFor(sources, requested, additions = sources) {
  if (!requested) return null;
  const supplied = additions.filter((s) => s.type === transcriptType);
  const candidates = supplied.length ? supplied : sources.filter((s) => s.type === transcriptType);
  const transcript = candidates.length === 1 ? candidates[0] : null;
  const recordings = sources.filter(
    (s) => s.type === sourceTypes.video || s.type === sourceTypes.audio,
  );
  if (!transcript || recordings.length !== 1)
    throw new Error(
      "Pairing needs one transcript and one recording. Leave the box clear to keep separate sources.",
    );
  return { transcript, recording: recordings[0] };
}

function linkVersion(record, transcript, recording) {
  const parent = recording.provenance["@id"];
  const previous = transcript.provenance["prov:wasDerivedFrom"]?.["@id"];
  if (parent === previous) return transcript;
  const sourceId = transcript.provenance["@id"];
  const evidence = [
    ...record.kit.nodes.map((n) => n.output),
    ...[...record.kit.history.values()].map((h) => h.artifact),
  ];
  const cited =
    evidence.some(
      (result) =>
        result &&
        (result.provenance["prov:wasDerivedFrom"]?.["@id"] === sourceId ||
          result.provenance["prov:wasGeneratedBy"]?.["prov:used"]?.some(
            (input) => input["@id"] === sourceId,
          )),
    ) ||
    record.observations.some((note) => note.sourceId === sourceId) ||
    [...record.kit.sources.values()].some(
      (s) => s.provenance["prov:wasRevisionOf"]?.["@id"] === sourceId,
    );
  const target = previous || cited ? revisedTranscript(transcript, transcript) : transcript;
  target.provenance = { ...target.provenance, "prov:wasDerivedFrom": { "@id": parent } };
  if (target !== transcript) record.kit.addSource(target);
  return target;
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
      if (isSupportingFile(item) || !(item.value.blob instanceof Blob))
        return item;
      const { url, poster, captions, ...value } = item.value;
      return {
        ...item,
        value,
        sampleDisplay:
          poster === samples("station-poster.webp") &&
          captions === samples("station-interview.vtt"),
      };
    }),
    history: [...(record.kit.history?.values() || [])],
    nodes: record.kit.nodes.map(
      ({ id, skillId, from, output, status, message }) => ({
        id,
        skillId,
        from: from || null,
        output,
        // A browser close interrupts execution. Its durable state is ready to run.
        status: status === "running" ? "ready" : status,
        message: status === "running" ? "" : message,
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
      presentations: Object.fromEntries(
        Object.entries(record.view.presentations || {}).filter(([id]) =>
          nodeIds.has(id),
        ),
      ),
      sections: Object.fromEntries(
        Object.entries(record.view.sections || {}).filter(([id]) =>
          nodeIds.has(id),
        ),
      ),
    },
    pendingInputs: live(record.pendingInputs),
  };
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

const object = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const string = (value) => typeof value === "string";

// Verify every saved result against its own input, including a version whose
// producing brick was since rerun or removed. Imported links are never fetched.
function verifyLayers(kit) {
  const sources = [...kit.sources.values()];
  const layers = [
    ...kit.history.values(),
    ...kit.nodes
      .filter((n) => n.output)
      .map((n) => ({
        artifact: n.output,
        skillId: n.skillId,
        fromId: kit.artifact(n.from)?.provenance?.["@id"],
      })),
  ];
  const artifacts = new Map(sources.map((a) => [a.provenance["@id"], a]));
  for (const { artifact } of layers) artifacts.set(artifact.id, artifact);
  if (artifacts.size !== sources.length + layers.length) badFile();
  const parents = new Map();
  for (const { artifact, skillId, fromId } of layers) {
    const parent = artifacts.get(fromId);
    if (
      !parent ||
      !accepts(methods.get(skillId).inputs, parent.type) ||
      artifact.provenance["prov:wasDerivedFrom"]?.["@id"] !== fromId
    )
      badFile();
    parents.set(artifact.id, fromId);
    if (
      artifact.value.frames?.some(
        (f) =>
          own(f, "url") &&
          !/^data:image\/(?:png|webp|jpeg);base64,[A-Za-z0-9+/=\s]+$/.test(
            f.url,
          ),
      )
    )
      badFile();
    if (skillId === "select-frames") {
      checkFrames(parent, artifact.value, [...artifacts.values()]);
      const used = artifact.provenance["prov:wasGeneratedBy"]?.["prov:used"];
      const required = new Set([fromId, ...artifact.value.usedIds]);
      if (artifact.value.sourceId !== fromId || !Array.isArray(used) ||
          used.length !== required.size + 1 ||
          !used.some(ref => typeof ref?.["@id"] === "string" && ref["@id"].endsWith("/skills/select-frames/SKILL.md")) ||
          [...required].some(id => !used.some(ref => ref?.["@id"] === id))) badFile();
    }
    if (skillId === "code-passages") {
      if (artifact.value.belongsTo !== fromId) badFile();
      for (const row of codingRows(artifact.value))
        checkSelection(parent.value.turns, fromId, row);
    }
    if (skillId === "label-speakers") {
      if (artifact.value.sourceId !== fromId) badFile();
      for (const a of artifact.value.attributions) {
        const turn = parent.value.turns[a.turnIndex];
        if (
          !turn ||
          a.target.source !== fromId ||
          (a.start ?? null) !== (turn.start ?? null) ||
          (a.end ?? null) !== (turn.end ?? null)
        )
          badFile();
      }
    }
  }
  const grounded = new Set(sources.map((s) => s.provenance["@id"]));
  for (const id of parents.keys()) {
    let walk = id;
    const visited = new Set();
    while (!grounded.has(walk)) {
      if (!parents.has(walk) || visited.has(walk)) badFile();
      visited.add(walk);
      walk = parents.get(walk);
    }
    for (const ancestor of visited) grounded.add(ancestor);
  }
  return artifacts;
}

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
      if (boardSourceId.test(source.id)) {
        const previous = {...source, id:source.provenance["@id"]};
        const restored = restoreBoardArtifact(previous);
        if (restored.value.url?.startsWith("blob:")) newUrls.push(restored.value.url);
        return {...restored, id:source.id};
      }
      if (isSupportingFile(source)) {
        const { blob, name, size, mediaType } = source.value;
        // The archive cannot supply a player, preview URL, or rendered HTML for a document.
        source.value = { blob, name, size, mediaType };
      } else if (
        source.type === transcriptType
      ) {
        // A text field with arbitrary HTML remains text. Never accept a player URL from an archive.
        const {text, segments, originalBlob, name, mediaType} = source.value;
        if (originalBlob != null && (!(originalBlob instanceof Blob) || !string(name) || !string(mediaType))) badFile();
        source.value = {
          text, ...(segments ? {segments} : {}), ...(originalBlob ? {originalBlob,name,mediaType} : {}),
        };
      } else {
        const { blob, name, duration, width, height } = source.value;
        const expected =
          materialSlot(source.id) === "video" ? "#InterviewVideo" : "#AudioRecording";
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
    result.kit.restoreHistory(raw.history || []);
    checkRevisions(sources, transcriptVersions(result));
    const artifacts = verifyLayers(result.kit);
    if (
      raw.observations.some(
        (o) =>
          !object(o) ||
          !string(o.id) ||
          !string(o.text) ||
          !o.text.trim() ||
          !artifacts.has(o.sourceId) ||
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
      raw.view.sectionNames != null &&
      (!Array.isArray(raw.view.sectionNames) ||
        raw.view.sectionNames.some((name) => !string(name)))
    )
      badFile();
    if (
      raw.view.presentations != null &&
      (!object(raw.view.presentations) ||
        Object.entries(raw.view.presentations).some(
          ([id, p]) =>
            !nodeIds.has(id) ||
            !object(p) ||
            p.format !== "brickbox.view/1" ||
            !string(p.name) ||
            typeof p.notes !== "boolean" ||
            !Array.isArray(p.panels) ||
            !p.panels.length ||
            p.panels.length > 32 ||
            p.panels.some((panel) => !string(panel)),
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
    active = null,
    disposed = false,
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
    if (disposed) throw new Error("This study has closed.");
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
    // Progress ticks update the board directly. Only durable graph changes need a disk write.
    function graphKey() {
      return JSON.stringify([
        record.kit.sources.size,
        record.kit.history.size,
        ...record.kit.nodes.map((n) => [n.id, n.from, n.status, n.output?.id]),
      ]);
    }
    let previous = graphKey();
    record.unsubscribe = record.kit.subscribe(() => {
      const current = graphKey();
      if (current !== previous) {
        previous = current;
        touch();
      }
    });
  }
  const study = {
    epoch: 0,
    storage: null,
    setStorage(state, message) {
      if (study.storage?.state !== state || study.storage?.message !== message) {
        study.storage = { state, message };
        notify();
      }
    },
    id: "urn:uuid:" + makeId(),
    title: "My interview study",
    board: newBoard(),
    goal: newGoal(),
    get question() {
      return study.goal.draft;
    },
    set question(text) {
      study.goal.draft = text;
    },
    guide: "",
    get active() {
      return active;
    },
    get interviews() {
      return records.slice();
    },
    get disposed() {
      return disposed;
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
    addInterview({ name, sources = [], copyFrom, starter = true, initial = false, pair = false }) {
      guard();
      sources = allocateMaterialIds(sources);
      checkInputs(sources);
      checkRevisions(sources, new Map());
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
        } else if (starter) {
          addStarter(record);
        }
      } catch (error) {
        record.kit.dispose();
        throw error;
      }
      if (attach)
        linkVersion(record, record.kit.sources.get(attach.transcript.id), attach.recording);
      listen(record);
      records.push(record);
      touch();
      if (initial && records.length === 1) saved = revision;
      selected(record);
      return record;
    },
    removeInterview(id) {
      const index = records.findIndex(record => record.id === id);
      if (index < 0) return false;
      guard();
      const [removed] = records.splice(index, 1);
      const board = study.board;
      const retainedUrls = new Set();
      const retainedKeys = new Set(board.items.map(item => item.id));
      for (const sibling of records) {
        for (const source of sibling.kit.sources.values()) {
          if (source.value?.url) retainedUrls.add(source.value.url);
        }
        for (const node of sibling.kit.nodes) retainedKeys.add("method:" + sibling.id + ":" + node.id);
      }
      const prefix = "method:" + id + ":";
      for (const key of Object.keys(board.positions)) {
        if ((key === "folder:" + id || key === "collection:" + id || key.startsWith(prefix)) && !retainedKeys.has(key))
          delete board.positions[key];
      }
      if (board.pendingSections) {
        board.pendingSections = board.pendingSections.filter(group => group.interviewId !== id);
        if (!board.pendingSections.length) delete board.pendingSections;
      }
      touch();
      try {
        if (removed === active) selected(records[index] || records[index - 1] || null);
      } finally {
        disposeInterview(removed, retainedUrls);
      }
      return true;
    },
    activate(id) {
      if (active?.id === id) return;
      guard();
      const next = records.find((r) => r.id === id);
      if (!next) throw new Error("Choose an interview in this study.");
      selected(next);
      touch();
    },
    addMaterial(inputs, { pair = false, interviewId = active?.id, starter = true } = {}) {
      const target = records.find((record) => record.id === interviewId);
      if (!target) throw new Error("Choose an interview in this study.");
      inputs = allocateMaterialIds(inputs, [...target.kit.sources.values()]);
      const documentsOnly =
        Array.isArray(inputs) && inputs.length > 0 && inputs.every(isSupportingFile) && !pair;
      const revisionsAndFilesOnly =
        Array.isArray(inputs) &&
        inputs.length > 0 &&
        inputs.every((source) => isSupportingFile(source) || revisionIdPattern.test(source.id));
      if (!documentsOnly) guard();
      const combined = [...target.kit.sources.values(), ...inputs];
      checkInputs(combined);
      checkRevisions(combined, transcriptVersions(target));
      const attach = pairingFor(combined, pair, inputs);
      if (inputs.some((source) => target.kit.nodes.some((node) => node.id === source.id)))
        throw new Error("Each new material needs its own identifier.");
      for (const source of inputs) target.kit.addSource(source);
      // A reference document cannot start a method or rebind a paused workflow.
      if (attach)
        linkVersion(target, target.kit.sources.get(attach.transcript.id), attach.recording);
      if (revisionsAndFilesOnly) return inputs;
      if (starter && !target.kit.nodes.length) addStarter(target);
      for (const [id, expected] of target.pendingInputs) {
        const node = target.kit.nodes.find((n) => n.id === id);
        if (!node || node.from) {
          target.pendingInputs.delete(id);
          continue;
        }
        const source = suitableInput([...target.kit.sources.values()], node.skillId, expected);
        if (source) {
          target.kit.connect(id, source.id);
          target.pendingInputs.delete(id);
        }
      }
      return inputs;
    },
    linkRecording(interviewId, transcriptId, recordingId) {
      guard();
      const record = records.find((r) => r.id === interviewId);
      const transcript = record?.kit.sources.get(transcriptId);
      const recording = record?.kit.sources.get(recordingId);
      if (
        transcript?.type !== transcriptType ||
        ![sourceTypes.audio, sourceTypes.video].includes(recording?.type)
      )
        throw Error("Choose a transcript and a recording from this interview.");
      const result = linkVersion(record, transcript, recording);
      touch();
      return result;
    },
    emptySnapshot() {
      guard();
      const empty = interviewRecord("Interview 1");
      return {
        format: 1,
        id: "urn:uuid:" + makeId(),
        title: "My interview study",
        board: newBoard(),
        goal: newGoal(),
        question: "",
        guide: "",
        active: empty.id,
        interviews: [snapshotInterview(empty)],
      };
    },
    capture() {
      return {
        format: 1,
        id: study.id,
        title: study.title,
        board: study.board,
        question: study.question,
        goal: study.goal,
        guide: study.guide,
        active: active?.id ?? null,
        interviews: records.map(snapshotInterview),
      };
    },
    serialize() {
      guard();
      return pack(study.capture());
    },
    async load(file) {
      guard();
      const before = revision;
      const doc = await unpack(file);
      return study.restore(doc, before);
    },
    async restore(doc, before = revision) {
      guard();
      if (
        !object(doc) ||
        doc.format !== 1 ||
        (doc.id !== undefined &&
          (typeof doc.id !== "string" ||
            !/^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
              doc.id,
            ))) ||
        !string(doc.title) ||
        !string(doc.question) ||
        !string(doc.guide) ||
        !Array.isArray(doc.interviews)
      )
        badFile();
      const goal = restoreGoal(doc.goal, doc.question);
      const board = await restoreBoard(doc.board);
      const next = [];
      let chosen;
      try {
        for (const item of doc.interviews) {
          if (next.some((r) => r.id === item.id)) badFile();
          next.push(restoreInterview(item));
          await validateCodingArchive(next.at(-1), goal);
        }
        prepareWorkbenchSections(board, next, doc.board);
        openInterviewFolders(board, next);
        chosen = next.find((r) => r.id === doc.active) || null;
        if (!chosen && (next.length || doc.active != null)) badFile();
        guard();
        if (revision !== before)
          throw new Error(
            "The study changed while opening this file. Save your changes and try again.",
          );
      } catch (error) {
        next.forEach(record => disposeInterview(record));
        releaseBoard(board);
        throw error;
      }
      const old = records;
      releaseBoard(study.board);
      records = next;
      study.epoch++;
      records.forEach(listen);
      Object.assign(study, {
        id: doc.id || "urn:uuid:" + makeId(),
        title: doc.title,
        board,
        goal,
        guide: doc.guide,
      });
      touch();
      saved = revision;
      selected(chosen);
      old.forEach(record => disposeInterview(record));
      return chosen;
    },
    dispose() {
      disposed = true;
      listeners.clear();
      releaseBoard(study.board);
      records.forEach(record => disposeInterview(record));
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
  if (node.skillId === "review" && node.status === "ready" && node.from)
    return "View";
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
      make("p", model.header.length ? "Add a brick to an interview to see its progress here." : "Add an interview folder to start a flow."),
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
  const documents = make("input");
  documents.type = "file";
  documents.multiple = true;
  const text = make("textarea");
  text.rows = 3;
  const previous = make("select");
  const versions = existing ? transcriptVersions(target) : new Map();
  previous.append(new Option("New transcript", ""));
  for (const [id, artifact] of versions) {
    previous.append(
      new Option(
        "Revise “" + artifact.label + "” (version " + previous.length + ")",
        id,
      ),
    );
  }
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
        ? "Add interview material or keep a reference file with this interview."
        : "Add your material now or leave this interview empty for later.",
    ),
    field("Recording or transcript files", files),
    field("Or paste a transcript", text),
    ...(versions.size ? [field("Transcript version", previous)] : []),
    pairing,
    field("Supporting files (slides, PDFs or field notes)", documents),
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
      if (previous.value) {
        const supplied = inputs.filter((s) => s.type === transcriptType);
        if (supplied.length !== 1)
          throw new Error(
            "Choose one transcript file or paste its revised words.",
          );
        const index = inputs.indexOf(supplied[0]);
        inputs[index] = revisedTranscript(
          supplied[0],
          versions.get(previous.value),
        );
      }
      for (const file of documents.files) inputs.push(supportingFile(file));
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

export function mountStudy(host, study, { openDetails = false } = {}) {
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
  details.hidden = !openDetails;
  more.setAttribute("aria-controls", details.id);
  more.setAttribute("aria-expanded", "false");
  const add = control("Add interview", () =>
    materialDialog(host, study, false),
  );
  const buttons = make("div", "", "study-actions");
  buttons.append(active, add);
  if (!openDetails) buttons.append(more);
  bar.append(summary, buttons);
  const form = make("div", "", "study-fields");
  const fields = {};
  for (const [key, label, multiline] of [
    ["title", "Study name"],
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
  const documents = make("section");
  documents.setAttribute("aria-label", "Supporting files");
  interviewFields.append(material, documents);
  form.append(projectFields, interviewFields);
  const matrix = make("div", "", "study-matrix");
  matrix.tabIndex = 0;
  matrix.setAttribute("role", "region");
  matrix.setAttribute("aria-label", "Interview comparison");
  const boardHeading = make("h3", "Compare interviews");
  const footer = make("div", "", "study-files"),
    status = make("p", "", "study-status");
  const save = control("Export study ZIP", async () => {
    save.disabled = true;
    const version = study.revision;
    try {
      const blob = await study.serialize(),
        url = URL.createObjectURL(blob),
        a = make("a");
      a.href = url;
      a.download =
        (study.title
          .trim()
          .replace(/[^a-zA-Z0-9._-]+/g, "-")
          .slice(0, 100) || "interviews") + ".brickbox.zip";
      host.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      if (!study.storage) study.markSaved(version);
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
  const open = control("Import study ZIP", () => picker.click());
  const message = make("p", "", "study-message");
  message.setAttribute("role", "status");
  picker.addEventListener("change", async () => {
    const file = picker.files[0];
    picker.value = "";
    if (
      !file ||
      (study.interviews.length &&
        !confirm(
          "Replace the current study on this device with the imported study? Export the current study first to keep a separate copy.",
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
  const clear = control("Clear study from this device", async () => {
    if (
      !confirm(
        "Delete this device’s saved study, including its recordings, files, notes and results? An empty interview will replace it. Exported ZIP files stay on your device.",
      )
    )
      return;
    clear.disabled = true;
    try {
      await study.clearLocal();
      message.textContent =
        "Local study cleared. A new, empty interview is open.";
    } catch (error) {
      message.textContent =
        error.message || "The local study could not be cleared.";
    } finally {
      clear.disabled = false;
    }
  });
  const saveBar = make("div", "", "study-actions");
  saveBar.append(save, open, picker, clear);
  footer.append(
    make(
      "p",
      "Export a copy with your materials and results to open on another device.",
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
    documentKey = "",
    documentInterview,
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
      active.replaceChildren(...(options.length
        ? options.map(([id, label]) => new Option(label, id))
        : [new Option("No interview folders", "")]));
      listKey = key;
    }
    active.value = record?.id || "";
    active.disabled = !record;
    material.disabled = !record;
    clear.hidden = typeof study.clearLocal !== "function";
    if (details.hidden) return;
    const files = [...(record?.kit.sources.values() || [])].filter(
      isSupportingFile,
    );
    const ids = files.map((f) => f.id).join("/");
    if (documentInterview !== record || documentKey !== ids) {
      documentInterview = record;
      documentKey = ids;
      documents.hidden = !files.length;
      documents.replaceChildren();
      if (files.length) {
        documents.append(make("h3", "Supporting files"));
        for (const file of files) {
          const row = make("p");
          row.append(
            control("Download " + file.value.name, () =>
              downloadSupportingFile(file),
            ),
          );
          documents.append(row);
        }
      }
    }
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
    status.textContent =
      study.storage?.message ||
      (study.dirty ? "Unsaved changes" : "No unsaved changes");
  }
  const leave = (e) => {
    if (study.dirty || ["saving", "conflict"].includes(study.storage?.state)) {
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
