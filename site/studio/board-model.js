import { checkArtifact } from "./engine.js";
import { machineSkills, validateMachine } from "./machine-runner.js";

// The board belongs to the study. Keys for graph nodes are supplied by the
// renderer; ordinary board objects keep their own stable ids across interviews.
const kinds = new Set(["note", "text", "title", "image", "section", "utility", "machine"]);
const colors = new Set(["gold", "pink", "mint", "sky", "lavender"]);
const utilities = new Set(["study", "goal", "findings", "results"]);
const verified = new WeakMap();
const record = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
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
    positions: Object.create(null),
    items: [],
    camera: null,
  };
}
function bounds(position) {
  if (
    !record(position) ||
    !Number.isFinite(position.x) ||
    !Number.isFinite(position.y)
  )
    bad();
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

const rasterError = () =>
  new Error("Choose a PNG, JPEG or WebP image that opens on this device.");
async function checkedRaster(blob) {
  if (!(blob instanceof Blob) || !blob.size) throw rasterError();
  if (verified.has(blob)) return blob;
  const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const starts = (seq, offset = 0) =>
    seq.every((value, i) => bytes[offset + i] === value);
  let mime;
  if (starts([137, 80, 78, 71, 13, 10, 26, 10])) mime = "image/png";
  else if (starts([255, 216, 255])) mime = "image/jpeg";
  else if (starts([82, 73, 70, 70]) && starts([87, 69, 66, 80], 8))
    mime = "image/webp";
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
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", await image.arrayBuffer()),
  );
  verified.set(
    image,
    Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join(""),
  );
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

const machineOutputTypes = new Set(machineSkills.map(skill => skill.output));

function machineData(value, outputIds) {
  const { recipe, outputs = [] } = value;
  validateMachine(recipe);
  if (!validKey(recipe.id) || !Array.isArray(outputs)) bad();
  for (const result of outputs) {
    const artifact = result?.artifact;
    if (
      !validKey(result?.name) ||
      !machineOutputTypes.has(artifact?.type) ||
      !validKey(artifact.id) ||
      artifact.provenance?.["@id"] !== artifact.id ||
      outputIds.has(artifact.id)
    ) bad();
    checkArtifact(artifact);
    outputIds.add(artifact.id);
  }
  return {
    recipe: {
      id: recipe.id,
      name: recipe.name,
      steps: recipe.steps.map(({ skillId, keep }) => ({ skillId, keep: keep === true })),
    },
    outputs: [...outputs],
  };
}

function otherOutputIds(board, except) {
  const others = board.items.filter(item => item.kind === "machine" && item.id !== except);
  return new Set(others.flatMap(item => item.outputs.map(output => output.artifact.id)));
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
  if (item.kind === "machine") Object.assign(item, machineData(value, outputIds));
  if (item.kind === "utility") {
    if (!utilities.has(value.utility)) bad();
    item.utility = value.utility;
  }
  if (item.kind === "image") {
    if (
      !verified.has(value.blob) ||
      typeof value.name !== "string" ||
      !value.name.trim()
    )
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
    descriptor?.kind === "machine" ? otherOutputIds(board) : undefined,
  );
  if (
    board.items.some((other) => other.id === item.id) ||
    Object.hasOwn(board.positions, item.id)
  ) {
    throw new Error("This object is already on the board.");
  }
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
    { ...item, ...changes }, id,
    item.kind === "machine" ? otherOutputIds(board, id) : undefined,
  );
  Object.assign(item, next);
  return item;
}
// A display change keeps the same object, position and words.
export function setBoardTextStyle(board, id, kind) {
  const item = board.items.find(candidate => candidate.id === id);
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
  board.items.splice(index, 1);
  delete board.positions[id];
  return true;
}

export async function restoreBoard(raw) {
  const board = newBoard();
  if (raw === undefined) return board; // Existing study files predate the canvas.
  if (
    !record(raw) ||
    raw.version !== 1 ||
    !record(raw.positions) ||
    !Array.isArray(raw.items)
  )
    bad();
  const ids = new Set();
  const outputIds = new Set();
  for (const serialized of raw.items) {
    if (!record(serialized) || ids.has(serialized.id)) bad();
    const value = { ...serialized };
    if (value.kind === "image") value.blob = await checkedRaster(value.blob);
    const item = itemData(value, value.id, outputIds);
    if (
      item.kind === "image" &&
      value.assetId !== undefined &&
      value.assetId !== item.assetId
    )
      throw rasterError();
    if (!Object.hasOwn(raw.positions, item.id)) bad();
    ids.add(item.id);
    board.items.push(item);
  }
  for (const [key, position] of Object.entries(raw.positions))
    place(board, key, position);
  setCamera(board, raw.camera);
  return board;
}
