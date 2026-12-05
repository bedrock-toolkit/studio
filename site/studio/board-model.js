import { canJoinBricks } from "./factory-board.js";
import { validateFactoryPackageShape } from "./factory-registry.js";
import { checkArtifact } from "./engine.js";
import { machineSkills, validateMachine } from "./machine-runner.js";

// The board belongs to the study. Keys for graph nodes are supplied by the
// renderer; ordinary board objects keep their own stable ids across interviews.
const kinds = new Set([
  "note",
  "text",
  "title",
  "image",
  "section",
  "utility",
  "flow-brick",
  "board-file",
  "file-folder",
]);
const colors = new Set(["gold", "pink", "mint", "sky", "lavender"]);
const utilities = new Set(["study", "goal", "findings", "results"]);
const verified = new WeakMap();
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const validKey = (id) =>
  typeof id === "string" &&
  id.trim().length > 0 &&
  !["__proto__", "prototype", "constructor"].includes(id);
function bad() {
  throw new Error("This board has an invalid object or position.");
}

export function newBoard() {
  return {
    version: 1,
    openFiles: true,
    positions: Object.create(null),
    items: [],
    camera: null,
  };
}
function bounds(position) {
  if (!record(position) || !Number.isFinite(position.x) || !Number.isFinite(position.y)) bad();
  const result = { x: position.x, y: position.y };
  for (const key of ["width", "height"]) {
    if (position[key] === undefined) continue;
    if (!Number.isFinite(position[key]) || position[key] <= 0) bad();
    result[key] = position[key];
  }
  return result;
}
export function place(board, key, position) {
  if (!validKey(key) || !record(position)) bad();
  // Moving an object preserves a size set by a previous resize.
  const next = bounds({ ...board.positions[key], ...position });
  board.positions[key] = next;
  return next;
}
export function setCamera(board, camera) {
  if (camera === null) {
    board.camera = null;
    return null;
  }
  if (
    !record(camera) ||
    !Number.isFinite(camera.x) ||
    !Number.isFinite(camera.y) ||
    !Number.isFinite(camera.zoom) ||
    camera.zoom <= 0
  )
    bad();
  board.camera = { x: camera.x, y: camera.y, zoom: camera.zoom };
  return board.camera;
}

const rasterError = () => new Error("Choose a PNG, JPEG or WebP image that opens on this device.");
async function checkedRaster(blob) {
  if (!(blob instanceof Blob) || !blob.size) throw rasterError();
  if (verified.has(blob)) return blob;
  const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const starts = (seq, offset = 0) => seq.every((value, i) => bytes[offset + i] === value);
  let mime;
  if (starts([137, 80, 78, 71, 13, 10, 26, 10])) mime = "image/png";
  else if (starts([255, 216, 255])) mime = "image/jpeg";
  else if (starts([82, 73, 70, 70]) && starts([87, 69, 66, 80], 8)) mime = "image/webp";
  if (
    !mime ||
    (blob.type &&
      blob.type !== "application/octet-stream" &&
      blob.type !== mime &&
      !(mime === "image/jpeg" && blob.type === "image/jpg"))
  )
    throw rasterError();
  const image = blob.type === mime ? blob : blob.slice(0, blob.size, mime);
  try {
    if (typeof createImageBitmap === "function") {
      const bitmap = await createImageBitmap(image);
      bitmap.close();
    } else {
      const local = URL.createObjectURL(image);
      try {
        const element = new Image();
        element.src = local;
        await element.decode();
      } finally {
        URL.revokeObjectURL(local);
      }
    }
  } catch {
    throw rasterError();
  }
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await image.arrayBuffer()));
  verified.set(image, Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join(""));
  return image;
}
export async function imageItem(file) {
  return {
    kind: "image",
    blob: await checkedRaster(file),
    name: file.name || "Board image",
    title: "",
    text: "",
  };
}

const machineOutputTypes = new Set(machineSkills.map((skill) => skill.output));

const methods = new Map(machineSkills.map((skill) => [skill.id, skill]));

function outputData(outputs, outputIds, custom = false) {
  if (!Array.isArray(outputs)) bad();
  for (const result of outputs) {
    const artifact = result?.artifact;
    if (
      !validKey(result?.name) ||
      (!custom && !machineOutputTypes.has(artifact?.type)) ||
      !validKey(artifact.id) ||
      artifact.provenance?.["@id"] !== artifact.id ||
      outputIds.has(artifact.id)
    )
      bad();
    checkBoardArtifact(artifact);
    outputIds.add(artifact.id);
  }
  return [...outputs];
}
function otherOutputIds(board, except) {
  return new Set(
    board.items
      .filter((item) => item.kind === "flow-brick" && item.id !== except)
      .flatMap((item) => item.outputs.map((output) => output.artifact.id)),
  );
}
function checkBoardArtifact(artifact) {
  if (!validKey(artifact?.provenance?.["@id"] || artifact?.id)) bad();
  checkArtifact(artifact);
  if (
    artifact.type.endsWith("#VideoFrames") &&
    artifact.value.frames.some(
      (frame) => !/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=\s]+$/i.test(frame.url),
    )
  )
    bad();
}
export function restoreBoardArtifact(artifact) {
  if (!artifact?.value) bad();
  if (["InterviewVideo", "AudioRecording"].includes(artifact.type?.split("#").at(-1))) {
    const { blob, name, duration, width, height } = artifact.value;
    if (!(blob instanceof Blob) || !blob.size) bad();
    const value = { blob, name, duration, width, height, url: "" };
    if (
      artifact.provenance?.["@id"] ===
      new URL("./samples/station-interview.webm#v1", import.meta.url).href
    )
      value.poster = new URL("./samples/station-poster.webp", import.meta.url).href;
    artifact = { ...artifact, value };
    checkBoardArtifact(artifact);
    value.url = URL.createObjectURL(blob);
    return artifact;
  }
  checkBoardArtifact(artifact);
  return artifact;
}
function mediaURLs(item) {
  const values = item.kind === "flow-brick"
    ? item.outputs.map(output => output.artifact)
    : [item.artifact];
  return values.map(artifact => artifact?.value.url).filter(url => url?.startsWith("blob:"));
}
export function releaseUnusedMedia(board, candidates) {
  if (!candidates.length) return;
  const live = new Set(board.items.flatMap(mediaURLs));
  for (const url of new Set(candidates)) if (!live.has(url)) URL.revokeObjectURL(url);
}
export function releaseBoard(board) {
  for (const url of new Set((board?.items || []).flatMap(mediaURLs))) URL.revokeObjectURL(url);
}
function checkRelations(items, item) {
  const parentField = item.kind === "flow-brick" ? "from" : "parentId";
  const seen = new Set([item.id]);
  let child = item;
  while (child[parentField]) {
    const parent = items.get(child[parentField]);
    if (!parent || seen.has(parent.id)) bad();
    if (parentField === "from") {
      if (
        parent.kind !== "flow-brick" ||
        !canJoinBricks(parent, child)
      )
        bad();
    } else if (parent.kind !== "file-folder") bad();
    seen.add(parent.id);
    child = parent;
  }
}
function fieldKey(key) {
  if (key == null) return null;
  if (!validKey(key)) bad();
  return key;
}
function itemData(value, id, outputIds) {
  if (!record(value) || !validKey(id) || !kinds.has(value.kind)) bad();
  const item = { id, kind: value.kind };
  for (const key of ["title", "text"]) {
    if (value[key] === undefined) continue;
    if (typeof value[key] !== "string") bad();
    item[key] = value[key];
  }
  if (value.color !== undefined) {
    if (!colors.has(value.color)) bad();
    item.color = value.color;
  }
  if (item.kind === "section" && value.members !== undefined) {
    if (!Array.isArray(value.members) || !value.members.every(key => validKey(key) && key !== id)) bad();
    item.members = [...new Set(value.members)];
  }
  if (item.kind === "flow-brick") {
    if (value.factory) {
      validateFactoryPackageShape(value.factory);
      if (value.factory.id !== value.skillId) bad();
      item.factory = value.factory;
    } else if (!methods.has(value.skillId)) bad();
    item.skillId = value.skillId;
    item.from = fieldKey(value.from);
    item.keep = value.keep === true;
    if (value.frameCount != null) {
      if (item.skillId !== "frames" || !Number.isInteger(value.frameCount) || value.frameCount < 1 || value.frameCount > 12) bad();
      item.frameCount = value.frameCount;
    }
    if (value.fileStem != null) {
      if (typeof value.fileStem !== "string" || value.fileStem.length > 80 || /[<>:"/\\|?*\x00-\x1f]/.test(value.fileStem)) bad();
      item.fileStem = value.fileStem;
    }
    if (value.hiddenOutputIds != null) {
      if (!Array.isArray(value.hiddenOutputIds) || !value.hiddenOutputIds.every(validKey)) bad();
      item.hiddenOutputIds = [...new Set(value.hiddenOutputIds)];
    }
    item.outputs = outputData(value.outputs ?? [], outputIds, Boolean(item.factory));
  }
  if (item.kind === "board-file" || item.kind === "file-folder")
    item.parentId = fieldKey(value.parentId);
  if (item.kind === "board-file") {
    if (!validKey(value.name)) bad();
    checkBoardArtifact(value.artifact);
    item.name = value.name;
    item.artifact = value.artifact;
  }
  if (item.kind === "utility") {
    if (!utilities.has(value.utility)) bad();
    item.utility = value.utility;
  }
  if (item.kind === "image") {
    if (!verified.has(value.blob) || typeof value.name !== "string" || !value.name.trim())
      throw rasterError();
    item.blob = value.blob;
    item.assetId = verified.get(value.blob);
    item.name = value.name;
  }
  return item;
}

export function addItem(board, descriptor, position) {
  const item = itemData(
    descriptor,
    descriptor?.id ?? crypto.randomUUID(),
    descriptor?.kind === "flow-brick" ? otherOutputIds(board) : undefined,
  );
  if (
    board.items.some((other) => other.id === item.id) ||
    Object.hasOwn(board.positions, item.id)
  ) {
    throw new Error("This object is already on the board.");
  }
  checkRelations(new Map(board.items.map((it) => [it.id, it])), item);
  const location = bounds(position);
  board.items.push(item);
  board.positions[item.id] = location;
  return item;
}

export function updateItem(board, id, changes) {
  const item = board.items.find((object) => object.id === id);
  if (
    !item ||
    !record(changes) ||
    Object.hasOwn(changes, "id") ||
    Object.hasOwn(changes, "assetId") ||
    (Object.hasOwn(changes, "kind") && changes.kind !== item.kind) ||
    (Object.hasOwn(changes, "blob") && item.kind !== "image")
  )
    bad();
  const next = itemData(
    { ...item, ...changes },
    id,
    item.kind === "flow-brick" ? otherOutputIds(board, id) : undefined,
  );
  const byId = new Map(board.items.map((it) => [it.id, it]));
  byId.set(id, next);
  checkRelations(byId, next);
  if (item.skillId !== next.skillId)
    for (const child of board.items.filter((it) => it.from === id)) checkRelations(byId, child);
  Object.assign(item, next);
  return item;
}
// A display change keeps the same object, position and words.
export function setBoardTextStyle(board, id, kind) {
  const item = board.items.find((candidate) => candidate.id === id);
  if (!item || !["text", "title"].includes(item.kind) || !["text", "title"].includes(kind)) bad();
  if (item.kind === kind) return item;
  const previous = item.kind === "title" ? "title" : "text";
  const words = item[previous] || "";
  delete item[previous];
  item.kind = kind;
  item[kind === "title" ? "title" : "text"] = words;
  return item;
}

export function removeItem(board, id) {
  const index = board.items.findIndex((item) => item.id === id);
  if (index < 0) return false;
  const [removed] = board.items.splice(index, 1);
  for (const item of board.items) {
    if (item.parentId === id) item.parentId = removed.parentId || null;
    if (item.from === id) item.from = null;
  }
  releaseUnusedMedia(board, mediaURLs(removed));
  delete board.positions[id];
  return true;
}

// A legacy recipe becomes a labelled frame with separately movable bricks.
export function addFrameFlow(board, descriptor, at) {
  validateMachine(descriptor);
  const outputs = outputData(descriptor.outputs ?? [], otherOutputIds(board));
  const stepGap = 288;
  const frame = addItem(
    board,
    { kind: "section", id: descriptor.id, title: descriptor.name, color: "mint" },
    {
      x: at.x,
      y: at.y,
      width: 720 + (descriptor.steps.length - 1) * stepGap,
      height: 368,
    },
  );
  const bricks = [];
  for (const [index, step] of descriptor.steps.entries()) {
    bricks.push(
      addItem(
        board,
        { kind: "flow-brick", skillId: step.skillId, keep: step.keep, from: bricks.at(-1)?.id },
        { x: at.x + 224 + index * stepGap, y: at.y + 96 },
      ),
    );
  }
  for (const output of outputs) {
    const producer = [...bricks]
      .reverse()
      .find((brick) => methods.get(brick.skillId).output === output.artifact.type);
    // A recipe could be edited after producing files, so retain every historical result.
    (producer || bricks.at(-1)).outputs.push(output);
  }
  return { frame, bricks };
}

export async function restoreBoard(raw) {
  const board = newBoard();
  delete board.openFiles; // Old studies need their interview material placed on the canvas once.
  if (raw === undefined) return board;
  if (!record(raw) || raw.version !== 1 || !record(raw.positions) || !Array.isArray(raw.items))
    bad();
  if (raw.openFiles !== undefined && typeof raw.openFiles !== "boolean") bad();
  if (raw.openFiles) board.openFiles = true;
  if (raw.workbenchImported !== undefined) {
    if (
      typeof raw.workbenchImported !== "string" ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(raw.workbenchImported)
    )
      bad();
    board.workbenchImported = raw.workbenchImported;
  }
  for (const [key, position] of Object.entries(raw.positions)) place(board, key, position);
  setCamera(board, raw.camera);
  const ids = new Set(),
    outputIds = new Set(),
    legacy = [];
  try {
    for (const serialized of raw.items) {
      if (
        !record(serialized) ||
        ids.has(serialized.id) ||
        !Object.hasOwn(raw.positions, serialized.id)
      )
        bad();
      ids.add(serialized.id);
      if (serialized.kind === "machine") {
        validateMachine(serialized.recipe);
        if (!validKey(serialized.id)) bad();
        legacy.push({
          id: serialized.id,
          name: serialized.recipe.name,
          steps: serialized.recipe.steps,
          outputs: outputData(serialized.outputs || [], outputIds),
        });
        continue;
      }
      const value = { ...serialized };
      if (value.kind === "flow-brick" && value.factory && Array.isArray(value.outputs)) {
        value.outputs = value.outputs.map(output => ({...output, artifact:restoreBoardArtifact(output.artifact)}));
      }
      if (value.kind === "image") value.blob = await checkedRaster(value.blob);
      if (value.kind === "board-file") {
        if (!validKey(value.name) || !validKey(value.id)) bad();
        fieldKey(value.parentId);
        value.artifact = restoreBoardArtifact(value.artifact);
      }
      const item = itemData(value, value.id, outputIds);
      board.items.push(item);
      if (item.kind === "image" && value.assetId !== undefined && value.assetId !== item.assetId)
        throw rasterError();
    }
    const items = new Map(board.items.map((it) => [it.id, it]));
    for (const item of board.items) checkRelations(items, item);
    const expanded = [];
    for (const recipe of legacy) {
      const position = board.positions[recipe.id];
      delete board.positions[recipe.id];
      const at = { ...position };
      // A chain with its two end pieces occupies more space than the old card.
      // Keep side-by-side chains on one row while allowing room for the wider frame.
      for (const frame of expanded) {
        if (
          at.x < frame.x + frame.width + 32 &&
          at.x + 720 + (recipe.steps.length - 1) * 288 > frame.x &&
          at.y < frame.y + frame.height &&
          at.y + 368 > frame.y
        )
          at.x = Math.ceil((frame.x + frame.width + 32) / 16) * 16;
      }
      const { frame } = addFrameFlow(board, recipe, at);
      expanded.push(board.positions[frame.id]);
    }
    return board;
  } catch (error) {
    releaseBoard(board);
    throw error;
  }
}
