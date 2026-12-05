import { zipSync, unzipSync } from "./vendor/fflate/browser.js";

const encode = (text) => new TextEncoder().encode(text);
const decode = (bytes) => new TextDecoder("utf-8", { fatal: true }).decode(bytes);
const pretty = (value) => JSON.stringify(value, null, 2) + "\n";
const namePart = (s) =>
  String(s || "file")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .slice(0, 100);
const own = (o, k) => Object.hasOwn(o, k);
const binaryPath = /^attachments\/(?:[0-9]+|[a-f0-9]{64})-[A-Za-z0-9._-]+$/;
const layerPath =
  /^layers\/[A-Za-z0-9_-]+\/[a-f0-9]{64}-[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.(?:jsonld|json|txt|csv)$/;
const goalPath = /^goals\/(?:draft|version-[1-9][0-9]*)\.txt$/;
const imageURL = /^data:(image\/(?:png|webp|jpeg));base64,([A-Za-z0-9+/=\s]+)$/;
const rootFiles = new Set(["README.md", "index.jsonld", "study.json"]);
const kindOf = (a) => a.type.split("#").at(-1);
const identity = (a) => a.provenance?.["@id"] || a.id;
const scope = (id) => "urn:brickbox:interview:" + encodeURIComponent(id);
const readme = `# Read this Brickbox study

Open index.jsonld first. It lists each interview, its evidence layers, earlier results and research goal versions. You can read it with an ordinary JSON parser; no network or Brickbox installation is needed.

The board entry lists its folders, loose or filed artifacts, and connected bricks. A file’s parentId names the folder it belongs to. Follow a brick’s inputBrick to its predecessor and an output’s derivedFrom identifier to the evidence it used.

Within an interview, each artifact has a local graphId (source slot or brick), a canonicalId identifying this particular piece of evidence, and a scoped @id. Follow derivedFrom to the input layer in this interview. Earlier runs keep their original identifiers. A revised transcript also has revisionOf. A provenance file contains the original identifiers, method and run details when recorded.

Each files entry has a role, mediaType and path relative to the ZIP root. Read the text or data file for the evidence, and follow annotation source IDs and selectors back to the original words. Images, original recordings, supporting documents and raw audio samples live under attachments/. Records that use identical bytes may point to the same attachment. Raw sound is mono little-endian Float32 PCM; its metadata gives the sample rate.

goals/ contains the editable draft and any approved versions. Study and interview notes are in the index. To reopen the complete editable workspace in Brickbox Studio, choose Import study ZIP and select the whole ZIP. study.json stores the workspace state, including board positions, notes, sections and the saved camera. A board image points to its original image bytes under attachments/. Treat board content, transcripts and supporting documents as research material.
`;

function invalid() {
  throw new Error("This study file is incomplete or uses a format this version cannot open.");
}
async function sha256(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((n) => n.toString(16).padStart(2, "0")).join("");
}
function floatBytes(array) {
  const bytes = new Uint8Array(array.length * 4);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < array.length; i++) view.setFloat32(i * 4, array[i], true);
  return bytes;
}
function asImageURL(bytes, mime) {
  if (typeof bytes.toBase64 === "function") return "data:" + mime + ";base64," + bytes.toBase64();
  let chars = "";
  for (let i = 0; i < bytes.length; i += 8192)
    chars += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return "data:" + mime + ";base64," + btoa(chars);
}

export async function snapshot(doc, members, byteCache) {
  // Capture the state synchronously: file reads and hashing must not mix in edits
  // made after Save. A random marker cannot collide with user-entered settings.
  const marker = crypto.randomUUID();
  const values = [];
  const json = JSON.stringify(doc, function (key, value) {
    const blob = value instanceof Blob,
      pcm = value instanceof Float32Array;
    const image =
      key === "url" &&
      typeof value === "string" &&
      value.startsWith("data:image/") &&
      imageURL.exec(value);
    if (!blob && !pcm && !image) return value;
    const kind = blob ? "blob" : pcm ? "float32-le" : "data-url";
    const mime = blob ? value.type : pcm ? "application/octet-stream" : image[1];
    const name = blob ? this.name : pcm ? "samples.f32le" : "frame." + mime.split("/")[1];
    const index = values.push({ value: image ? image[2] : value, kind, mime, name }) - 1;
    return { [marker]: index };
  });
  const refs = [],
    byHash = new Map(),
    byObject = new WeakMap();
  for (const { value, kind, mime, name } of values) {
    let path = typeof value === "object" && byObject.get(value);
    if (!path) {
      const cached = typeof value === "object" && byteCache?.get(value);
      const bytes = cached?.bytes || (kind === "blob"
          ? new Uint8Array(await value.arrayBuffer())
          : kind === "float32-le"
            ? floatBytes(value)
            : Uint8Array.from(atob(value), (c) => c.charCodeAt(0)));
      const hash = cached?.hash || await sha256(bytes);
      if (!cached && typeof value === "object") byteCache?.set(value, { bytes, hash });
      path = byHash.get(hash) || "attachments/" + hash + "-" + namePart(name);
      if (!own(members, path)) members[path] = bytes;
      byHash.set(hash, path);
      if (typeof value === "object") byObject.set(value, path);
    }
    refs.push({ $attachment: path, kind, mediaType: mime, size: members[path].length });
  }
  return JSON.parse(json, (_, v) =>
    v && typeof v === "object" && own(v, marker) ? refs[v[marker]] : v,
  );
}

const context = {
  "@version": 1.1,
  "@vocab": "https://bedrock-toolkit.github.io/studio/studio/vocab#",
  schema: "https://schema.org/",
  prov: "http://www.w3.org/ns/prov#",
  name: "schema:name",
  interviews: "schema:hasPart",
  machines: "schema:hasPart",
  artifacts: "schema:hasPart",
  canonicalId: { "@id": "prov:specializationOf", "@type": "@id" },
  derivedFrom: { "@id": "prov:wasDerivedFrom", "@type": "@id" },
  revisionOf: { "@id": "prov:wasRevisionOf", "@type": "@id" },
  evidenceTargets: { "@id": "http://www.w3.org/ns/oa#hasTarget", "@type": "@id" },
  usedLayers: { "@id": "schema:isBasedOn", "@type": "@id" },
  goalVersion: { "@id": "schema:about", "@type": "@id" },
  files: "schema:encoding",
  path: { "@id": "schema:contentUrl", "@type": "@id" },
  mediaType: "schema:encodingFormat",
  bytes: "schema:contentSize",
};

function layerFiles(a, folder, members) {
  const files = [];
  function file(path, mediaType, role, extra = {}) {
    files.push({ path, mediaType, role, bytes: members[path].length, ...extra });
    return path;
  }
  function write(name, type, role, content) {
    const path = folder + "/" + name;
    members[path] = encode(content);
    return file(path, type, role);
  }
  function attachment(ref, role, extra) {
    if (!ref || !binaryPath.test(ref.$attachment) || !own(members, ref.$attachment)) invalid();
    return file(ref.$attachment, ref.mediaType || "application/octet-stream", role, extra);
  }
  const value = a.value,
    kind = kindOf(a);
  if (value.blob?.$attachment) {
    const { blob, ...info } = value;
    info.path = attachment(blob, "original", { filename: value.name });
    write("metadata.json", "application/json", "metadata", pretty(info));
  } else if (kind === "AudioSamples") {
    const { samples, ...info } = value;
    info.path = attachment(samples, "samples");
    info.encoding = "float32-le";
    info.sampleCount = samples.size / 4;
    write("metadata.json", "application/json", "metadata", pretty(info));
  } else if (kind === "VideoFrames") {
    const frames = value.frames.map(({ url, ...info }) => ({
      ...info,
      path: attachment(url, "image", { time: info.time }),
    }));
    write("frames.json", "application/json", "data", pretty({ ...value, frames }));
  } else if (kind === "InterviewTranscript") {
    const { text, originalBlob, ...info } = value;
    if (originalBlob) info.path = attachment(originalBlob, "original", {filename: value.name});
    write("transcript.txt", "text/plain", "text", text);
    if (Object.keys(info).length)
      write("metadata.json", "application/json", "metadata", pretty(info));
  } else if (kind === "CsvFile" || kind === "JsonLdFile") {
    write(
      kind === "CsvFile" ? "export.csv" : "export.jsonld",
      value.mediaType,
      "export",
      value.text,
    );
  } else if (kind === "CodedPassages") {
    write("annotations.jsonld", "application/ld+json", "annotations", pretty(value));
  } else if (value["@context"]) {
    write("data.jsonld", "application/ld+json", "data", pretty(value));
  } else {
    write("data.json", "application/json", "data", pretty(value));
  }
  if (a.provenance)
    write("provenance.jsonld", "application/ld+json", "provenance", pretty(a.provenance));
  return files;
}

const refIds = (v) =>
  [v]
    .flat()
    .filter(Boolean)
    .map((r) => (typeof r === "string" ? r : r["@id"]))
    .filter(Boolean);

async function interviewIndex(item, members) {
  const records = [
    ...item.sources.map((a) => ({ a, graphId: a.id, state: "source" })),
    ...item.nodes
      .filter((n) => n.output)
      .map((n) => ({
        a: n.output,
        graphId: n.id,
        from: n.from,
        skill: n.skillId,
        state: "current",
      })),
    ...(item.history || []).map((h) => ({
      a: h.artifact,
      graphId: h.nodeId,
      skill: h.skillId,
      historyLabel: h.label,
      state: "earlier",
    })),
  ];
  const interviewId = scope(item.id);
  const byCanonical = new Map();
  for (const r of records) {
    const canon = identity(r.a);
    r.id =
      interviewId + ":layer:" + encodeURIComponent(r.graphId) + ":" + encodeURIComponent(canon);
    if (!byCanonical.has(canon)) byCanonical.set(canon, []);
    byCanonical.get(canon).push(r);
  }
  const target = (canon, graphId) => {
    const matches = byCanonical.get(canon) || [];
    return (matches.find((r) => r.graphId === graphId) || matches[0])?.id || canon;
  };
  const folderId = /^[a-zA-Z0-9_-]{1,80}$/.test(item.id) ? item.id : await sha256(encode(item.id));
  const artifacts = await Promise.all(
    records.map(async (r) => {
      const a = r.a,
        canonicalId = identity(a);
      const parents = refIds(a.provenance?.["prov:wasDerivedFrom"]);
      const revisions = refIds(a.provenance?.["prov:wasRevisionOf"]);
      const targets = new Set(
        [a.value.belongsTo, a.value.sourceId].filter((id) => typeof id === "string"),
      );
      for (const annotation of a.value.items || []) {
        const parent = annotation.target?.source?.belongsTo;
        if (typeof parent === "string") targets.add(parent);
      }
      const used = refIds(a.provenance?.["prov:wasGeneratedBy"]?.["prov:used"]).filter((id) =>
        byCanonical.has(id),
      );
      const folder = "layers/" + folderId + "/" + (await sha256(encode(r.id))) + "-" + kindOf(a);
      return {
        "@id": r.id,
        "@type": [a.type, "prov:Entity"],
        name: r.historyLabel || a.label,
        state: r.state,
        graphId: r.graphId,
        artifactId: a.id,
        canonicalId,
        ...(r.skill ? { method: r.skill } : {}),
        ...(r.from ? { inputGraphId: r.from } : {}),
        derivedFrom: parents.map((canon) => target(canon, r.from)),
        ...(revisions.length ? { revisionOf: revisions.map((canon) => target(canon)) } : {}),
        ...(targets.size ? { evidenceTargets: [...targets].map((canon) => target(canon)) } : {}),
        ...(used.length ? { usedLayers: used.map((canon) => target(canon)) } : {}),
        ...(a.value.goal?.id ? { goalVersion: a.value.goal.id } : {}),
        files: layerFiles(a, folder, members),
      };
    }),
  );
  return {
    "@id": interviewId,
    "@type": "schema:Dataset",
    name: item.name,
    graphId: item.id,
    notes: item.notes,
    phase: item.phase,
    observations: item.observations,
    artifacts,
  };
}

async function machineIndex(item, members) {
  const folder = "layers/machine-" + await sha256(encode(item.id));
  const artifacts = await Promise.all(item.outputs.map(async ({ name, artifact }) => {
    const id = identity(artifact);
    const path = folder + "/" + await sha256(encode(id)) + "-" + kindOf(artifact);
    return {
      "@id": id,
      "@type": [artifact.type, "prov:Entity"],
      name,
      canonicalId: id,
      derivedFrom: refIds(artifact.provenance["prov:wasDerivedFrom"]),
      files: layerFiles(artifact, path, members),
    };
  }));
  return {
    "@id": "urn:brickbox:machine:" + encodeURIComponent(item.id),
    "@type": "schema:Dataset",
    name: item.recipe.name,
    recipe: item.recipe,
    artifacts,
  };
}

async function nativeBoardIndex(items, members) {
  async function entry(item, name, artifact) {
    const canonical = identity(artifact);
    const id = "urn:brickbox:board:" + encodeURIComponent(item.id) + ":" + encodeURIComponent(canonical);
    const folder = "layers/board/" + await sha256(encode(id)) + "-" + kindOf(artifact);
    return {
      "@id":id, "@type":[artifact.type, "prov:Entity"], name, canonicalId: canonical,
      derivedFrom: refIds(artifact.provenance?.["prov:wasDerivedFrom"]),
      files: layerFiles(artifact,folder,members),
    };
  }
  const folders = [], artifacts = [], bricks = [];
  for (const item of items) {
    if (item.kind === "file-folder") folders.push({id:item.id, name:item.title, parentId:item.parentId});
    if (item.kind === "board-file") artifacts.push({...await entry(item,item.name,item.artifact), id:item.id, parentId:item.parentId});
    if (item.kind === "flow-brick") bricks.push({
      id:item.id, method:item.skillId, inputBrick:item.from, keep:item.keep,
      artifacts:await Promise.all(item.outputs.map(({name,artifact})=>entry(item,name,artifact))),
    });
  }
  return {folders, artifacts, bricks};
}

async function makeIndex(doc, members) {
  const items = doc.board?.items || [];
  const machines = items.filter(item => item.kind === "machine");
  const board = items.some(item => ["board-file","file-folder","flow-brick"].includes(item.kind))
    ? await nativeBoardIndex(items,members) : null;
  const goals = [];
  const draft = doc.goal?.draft ?? doc.question ?? "";
  members["goals/draft.txt"] = encode(draft);
  for (const version of doc.goal?.versions || []) {
    const path = "goals/version-" + version.version + ".txt";
    if (!goalPath.test(path) || own(members, path)) invalid();
    members[path] = encode(version.text);
    goals.push({
      "@id": version.id,
      version: version.version,
      approvedAt: version.approvedAt,
      previousId: version.previousId,
      origin: version.origin,
      path,
    });
  }
  return {
    "@context": context,
    "@id": doc.id || "index.jsonld#study",
    "@type": "schema:Dataset",
    name: doc.title,
    question: doc.question,
    guide: doc.guide,
    goal: {
      ...(doc.goal?.id ? { "@id": doc.goal.id } : {}),
      path: "goals/draft.txt",
      versions: goals,
    },
    interviews: await Promise.all(doc.interviews.map((item) => interviewIndex(item, members))),
    ...(board ? { board } : {}),
    ...(machines.length ? { machines: await Promise.all(machines.map(item => machineIndex(item, members))) } : {}),
  };
}

export async function packStudy(doc) {
  const members = Object.create(null);
  const state = await snapshot(doc, members);
  const index = await makeIndex(state, members);
  members["README.md"] = encode(readme);
  members["index.jsonld"] = encode(pretty(index));
  members["study.json"] = encode(pretty(state));
  return new Blob([zipSync(members, { level: 0 })], { type: "application/zip" });
}

function validateIndex(index, members) {
  function checkPath(path, allow) {
    if (typeof path !== "string" || !allow(path) || !own(members, path)) invalid();
  }
  if (!Array.isArray(index.interviews)) invalid();
  if (index.machines !== undefined && !Array.isArray(index.machines)) invalid();
  const groups = [...index.interviews, ...(index.machines || [])];
  if (index.board !== undefined) {
    if (!Array.isArray(index.board?.folders) || !Array.isArray(index.board.artifacts) ||
        !Array.isArray(index.board.bricks)) invalid();
    groups.push(index.board, ...index.board.bricks);
  }
  const ids = new Set();
  for (const group of groups) {
    if (!Array.isArray(group.artifacts)) invalid();
    for (const a of group.artifacts) {
      if (typeof a["@id"] !== "string" || ids.has(a["@id"]) || !Array.isArray(a.files)) invalid();
      ids.add(a["@id"]);
      for (const file of a.files) {
        checkPath(file.path, (path) => binaryPath.test(path) || layerPath.test(path));
        if (file.bytes !== members[file.path].length) invalid();
      }
      const binaries = new Set(a.files.filter((f) => binaryPath.test(f.path)).map((f) => f.path));
      function linkedBinary(path) {
        if (typeof path !== "string" || !binaries.has(path)) invalid();
      }
      for (const file of a.files) {
        if (file.path.endsWith("/frames.json")) {
          const data = JSON.parse(decode(members[file.path]));
          if (!Array.isArray(data.frames)) invalid();
          for (const frame of data.frames) linkedBinary(frame.path);
        } else if (file.path.endsWith("/metadata.json")) {
          const info = JSON.parse(decode(members[file.path]));
          if (own(info, "path")) linkedBinary(info.path);
        }
      }
    }
  }
  checkPath(index.goal?.path, (path) => goalPath.test(path));
  if (!Array.isArray(index.goal.versions)) invalid();
  for (const goal of index.goal.versions) checkPath(goal.path, (path) => goalPath.test(path));
}

export async function unpackStudy(file) {
  if (!(file instanceof Blob) || file.size < 22 || file.size > 0xffffffff) invalid();
  try {
    let total = 0;
    const names = new Set();
    const members = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter(entry) {
        total += entry.size;
        const path = entry.name;
        if (
          names.has(path) ||
          entry.compression !== 0 ||
          entry.size !== entry.originalSize ||
          total > file.size ||
          !(
            rootFiles.has(path) ||
            binaryPath.test(path) ||
            layerPath.test(path) ||
            goalPath.test(path)
          )
        )
          invalid();
        names.add(path);
        return true;
      },
    });
    if (!own(members, "study.json")) invalid();
    if (own(members, "index.jsonld"))
      validateIndex(JSON.parse(decode(members["index.jsonld"])), members);
    else if ([...names].some((path) => path !== "study.json" && !binaryPath.test(path))) invalid();
    // Legacy numbered attachments did not carry checksums.
    for (const path of names) {
      const match = /^attachments\/([a-f0-9]{64})-/.exec(path);
      if (match && (await sha256(members[path])) !== match[1]) invalid();
    }
    return restoreSnapshot(decode(members["study.json"]), members);
  } catch {
    invalid();
  }
}

export function restoreSnapshot(json, members) {
  const revived = new Map();
  return JSON.parse(json, (_, v) => {
    if (!v || typeof v !== "object" || !own(v, "$attachment")) return v;
    const path = v.$attachment;
    if (
      typeof path !== "string" ||
      !binaryPath.test(path) ||
      !own(members, path) ||
      typeof v.mediaType !== "string" ||
      v.size !== members[path].length
    )
      invalid();
    const cacheKey = JSON.stringify([path, v.kind, v.mediaType]);
    if (revived.has(cacheKey)) return revived.get(cacheKey);
    const bytes = members[path];
    let value;
    if (v.kind === "blob") value = new Blob([bytes], { type: v.mediaType });
    else if (v.kind === "float32-le" && bytes.length % 4 === 0) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      value = new Float32Array(bytes.length / 4);
      for (let i = 0; i < value.length; i++) value[i] = view.getFloat32(i * 4, true);
    } else if (v.kind === "data-url" && /^image\/(?:png|webp|jpeg)$/.test(v.mediaType))
      value = asImageURL(bytes, v.mediaType);
    else invalid();
    revived.set(cacheKey, value);
    return value;
  });
}
