import { snapshot, restoreSnapshot } from "./layer-archive.js";
import { folderOutput, outputFolderName, outputChildren } from "./board-directories.js";
import { addItem, updateItem } from "./board-model.js";
import { fileSize, reflowFileFolders } from "./board-file-layout.js";
import { supportingFile } from "./source.js";
import { machineBlob, importMachineFile } from "./machine-files.js";

const manifestName = "brickbox.project.json";
const format = "brickbox-project-v1";
const attachment = /^attachments\/[a-f0-9]{64}-[A-Za-z0-9._-]+$/;
const encodedValues = new WeakMap();
const renderedFiles = new WeakMap();
const text = new TextEncoder();
const digest = async (data) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");

const diskFingerprints = new WeakMap();
async function fileDigest(root, path, file, fresh = false) {
  let known = diskFingerprints.get(root);
  if (!known) {
    known = new Map();
    diskFingerprints.set(root, known);
  }
  const last = known.get(path);
  if (!fresh && last && last.time === file.lastModified && last.size === file.size)
    return last.hash;
  const hash = await digest(await file.arrayBuffer());
  known.set(path, { time: file.lastModified, size: file.size, hash });
  return hash;
}
function safeName(name, limit = 148) {
  const clean = String(name || "")
    .normalize("NFC")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .slice(0, limit)
    .replace(/[ .]+$/g, "");
  return !clean || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(clean) ? "_" + clean : clean;
}
function safePath(path, filesOnly = false) {
  if (typeof path !== "string") return false;
  const [base, ...parts] = path.split("/");
  return (
    ["Files", "Outputs"].includes(base) &&
    (!filesOnly || parts.length > 0) &&
    parts.every((part) => !!part && part === safeName(part, 200))
  );
}
async function directory(root, path, create = false) {
  let at = root;
  for (const part of path) at = await at.getDirectoryHandle(part, { create });
  return at;
}
async function readFile(root, path) {
  const parts = path.split("/"),
    name = parts.pop();
  try {
    const parent = await directory(root, parts);
    return await (await parent.getFileHandle(name)).getFile();
  } catch (e) {
    if (e.name === "NotFoundError") return null;
    throw e;
  }
}
async function writeFile(root, path, data) {
  const parts = path.split("/"),
    name = parts.pop();
  const parent = await directory(root, parts, true);
  const writable = await (await parent.getFileHandle(name, { create: true })).createWritable();
  try {
    await writable.write(data);
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => {});
    throw error;
  }
}
async function removeEntry(root, path) {
  const parts = path.split("/"),
    name = parts.pop();
  try {
    await (await directory(root, parts)).removeEntry(name);
  } catch (error) {
    // An untracked file in an old directory always stays on disk.
    if (!["NotFoundError", "InvalidModificationError"].includes(error.name)) throw error;
  }
}
async function head(root) {
  const file = await readFile(root, manifestName);
  if (!file) return null;
  const bytes = await file.arrayBuffer();
  const manifest = JSON.parse(new TextDecoder().decode(bytes));
  if (
    manifest.format !== format ||
    !manifest.state?.id ||
    !Array.isArray(manifest.files) ||
    !Array.isArray(manifest.folders) ||
    !Array.isArray(manifest.attachments) ||
    !manifest.attachments.every((path) => attachment.test(path)) ||
    !manifest.folders.every((path) => safePath(path)) ||
    !manifest.files.every((f) => safePath(f.path, true) && /^[a-f0-9]{64}$/.test(f.sha256))
  )
    throw Error("This folder contains an unreadable Brickbox project.");
  return { manifest, token: await digest(bytes) };
}
export async function inspectProjectFolder(root) {
  const saved = await head(root);
  return (
    saved && { token: saved.token, title: saved.manifest.state.title, id: saved.manifest.state.id }
  );
}
export async function readProjectFolder(root) {
  const saved = await head(root);
  if (!saved) throw Error("Choose a folder containing brickbox.project.json.");
  const members = Object.create(null);
  for (const path of saved.manifest.attachments) {
    const file = await readFile(root, "Brickbox data/" + path);
    if (!file) throw Error("This project is missing " + path + ".");
    const bytes = new Uint8Array(await file.arrayBuffer());
    if ((await digest(bytes)) !== path.slice(12, 76))
      throw Error("A project attachment changed on disk. Its contents could not be verified.");
    members[path] = bytes;
  }
  return {
    doc: restoreSnapshot(JSON.stringify(saved.manifest.state), members),
    token: saved.token,
    files: saved.manifest.files,
  };
}

function visibleFiles(board) {
  const files = [],
    folders = new Set(["Files", "Outputs"]),
    reserved = new Set();
  const byId = new Map(board.items.map((item) => [item.id, item]));
  const folderPaths = new Map();
  function reserve(parent, name) {
    const base = safeName(name);
    let path = parent + "/" + base,
      n = 2;
    const dot = base.lastIndexOf("."),
      stem = dot > 0 ? base.slice(0, dot) : base;
    while (reserved.has(path.toLowerCase()))
      path = parent + "/" + stem + " (" + n++ + ")" + base.slice(stem.length);
    reserved.add(path.toLowerCase());
    return path;
  }
  function folderPath(id) {
    if (!id || !byId.has(id)) return "Files";
    if (!folderPaths.has(id)) {
      const item = byId.get(id);
      const path = reserve(folderPath(item.parentId), item.title);
      folderPaths.set(id, path);
      folders.add(path);
    }
    return folderPaths.get(id);
  }
  function add(file, parent, owner = file) {
    if (!folderOutput(file.artifact)) {
      files.push({ path: reserve(parent, file.name), artifact: file.artifact, owner });
      return;
    }
    const path = reserve(parent, outputFolderName(file));
    folders.add(path);
    for (const child of outputChildren(file)) add(child, path, owner);
  }
  for (const item of board.items) if (item.kind === "file-folder") folderPath(item.id);
  for (const item of board.items) {
    if (item.kind === "board-file") add(item, folderPath(item.parentId));
    if (item.kind === "flow-brick" && item.outputs.length) {
      const path = reserve("Outputs", item.skillId);
      folders.add(path);
      for (const output of item.outputs) add(output, path);
    }
  }
  return { files, folders: [...folders], folderPaths };
}
function renamed(name, label) {
  const dot = name.lastIndexOf("."),
    at = dot > 0 ? dot : name.length;
  return name.slice(0, at) + " (" + label + ")" + name.slice(at);
}

// Read external edits only when the researcher explicitly opens the folder.
// Old results continue to cite the original bytes and method that produced them.
export async function collectDiskEdits(root, study, previousFiles) {
  const board = study.board,
    layout = visibleFiles(board);
  const known = new Map(previousFiles.map((f) => [f.path, f.sha256]));
  const renamedOwners = new Set();
  const byPath = new Map([...layout.folderPaths].map(([id, path]) => [path, id]));
  let x = 96,
    changed = false;
  const y = Math.max(0, ...Object.values(board.positions).map((p) => p.y + (p.height || 100))) + 96;
  function place(item, parentId) {
    const tile = addItem(board, { ...item, parentId }, { x, y, ...fileSize });
    if (!parentId) x += 240;
    return tile;
  }
  function ensureFolder(path) {
    if (path === "Files") return null;
    if (!byPath.has(path)) {
      const slash = path.lastIndexOf("/");
      const parent = ensureFolder(path.slice(0, slash));
      byPath.set(path, place({ kind: "file-folder", title: path.slice(slash + 1) }, parent).id);
    }
    return byPath.get(path);
  }
  async function importDiskFile(file) {
    const stable = new File([await file.arrayBuffer()], file.name, {
      type: file.type,
      lastModified: file.lastModified,
    });
    try {
      return await importMachineFile(stable);
    } catch {
      const fallback = supportingFile(stable);
      fallback.id = fallback.provenance["@id"];
      return fallback;
    }
  }
  for (const entry of layout.files) {
    const hash = known.get(entry.path);
    if (!hash) continue;
    const disk = await readFile(root, entry.path);
    if (disk && (await fileDigest(root, entry.path, disk, true)) === hash) continue;
    changed = true;
    const owner = entry.owner;
    if (owner.kind === "board-file" && !folderOutput(owner.artifact)) {
      if (disk) {
        const original = owner.artifact;
        const revised = await importDiskFile(disk);
        revised.provenance["prov:wasRevisionOf"] = { "@id": original.provenance["@id"] };
        place(
          { kind: "board-file", name: renamed(owner.name, "previous"), artifact: original },
          owner.parentId,
        );
        updateItem(board, owner.id, { artifact: revised });
      } else {
        updateItem(board, owner.id, { name: renamed(owner.name, "previous") });
      }
    } else {
      if (!renamedOwners.has(owner)) {
        owner.name = renamed(
          folderOutput(owner.artifact) ? outputFolderName(owner) : owner.name,
          "from brick",
        );
        renamedOwners.add(owner);
      }
      if (disk) {
        const parent = ensureFolder("Files/From disk");
        const artifact = await importDiskFile(disk);
        artifact.provenance["prov:wasRevisionOf"] = { "@id": entry.artifact.provenance["@id"] };
        place({ kind: "board-file", name: disk.name, artifact }, parent);
      }
    }
  }
  async function discover(folder, path) {
    for await (const entry of folder.values()) {
      // Only import names that round-trip as ordinary project paths.
      const here = path + "/" + entry.name;
      if (!safePath(here)) continue;
      if (entry.kind === "directory") {
        if (!layout.folders.includes(here)) {
          ensureFolder(here);
          changed = true;
        }
        await discover(entry, here);
      } else if (!known.has(here)) {
        const artifact = await importDiskFile(await entry.getFile());
        place({ kind: "board-file", name: entry.name, artifact }, ensureFolder(path));
        changed = true;
      }
    }
  }
  let visible;
  try {
    visible = await root.getDirectoryHandle("Files");
  } catch (error) {
    if (error.name !== "NotFoundError") throw error;
  }
  if (visible) await discover(visible, "Files");
  if (changed) {
    reflowFileFolders(board);
    study.touch();
  }
  return changed;
}

async function rendered(artifact) {
  let result = renderedFiles.get(artifact.value);
  if (!result) {
    const blob = await machineBlob(artifact);
    result = { blob, hash: await digest(await blob.arrayBuffer()) };
    renderedFiles.set(artifact.value, result);
  }
  return result;
}
const conflict = (message) => new DOMException(message, "InvalidStateError");

export async function writeProjectFolder(root, doc, expectedToken) {
  const save = async () => {
    const prior = await head(root);
    if ((prior?.token || null) !== expectedToken)
      throw conflict(
        "The project on disk changed. Open the folder again or save this board to a different folder.",
      );
    const oldFiles = new Map((prior?.manifest.files || []).map((f) => [f.path, f.sha256]));
    const attachments = Object.create(null);
    const visible = visibleFiles(doc.board);
    const state = await snapshot(doc, attachments, encodedValues);
    const files = [];
    // Preflight every visible destination before changing a managed file.
    const writes = [],
      removals = [];
    for (const entry of visible.files) {
      const { blob, hash } = await rendered(entry.artifact);
      const disk = await readFile(root, entry.path);
      const existing = disk && (await fileDigest(root, entry.path, disk));
      const previous = oldFiles.get(entry.path);
      if (existing !== hash && ((previous && previous !== existing) || (!previous && disk)))
        throw conflict(
          entry.path +
            " changed outside Brickbox. Keep that file and choose another project folder.",
        );
      if (existing !== hash) writes.push({ path: entry.path, blob, existing, hash });
      files.push({ path: entry.path, sha256: hash });
      oldFiles.delete(entry.path);
    }
    for (const [path, hash] of oldFiles) {
      const disk = await readFile(root, path);
      if (disk && (await fileDigest(root, path, disk)) === hash) removals.push({ path, hash });
    }
    for (const name of visible.folders) await directory(root, name.split("/"), true);
    for (const [path, bytes] of Object.entries(attachments)) {
      // Content-addressed data is immutable. Keep old data until a new snapshot commits.
      const disk = await readFile(root, "Brickbox data/" + path);
      if (!disk) await writeFile(root, "Brickbox data/" + path, bytes);
      else if (
        disk.size !== bytes.byteLength ||
        (await fileDigest(root, "Brickbox data/" + path, disk)) !== path.slice(12, 76)
      )
        throw conflict("A project attachment changed outside Brickbox.");
    }
    if ((await head(root))?.token !== prior?.token)
      throw conflict(
        "The project on disk changed while this board was saving. Open the folder again.",
      );
    for (const { path, blob, existing, hash } of writes) {
      const current = await readFile(root, path);
      const fresh = current && (await fileDigest(root, path, current, true));
      if (fresh === hash) continue;
      if (fresh !== existing) throw conflict(path + " changed outside Brickbox while saving.");
      await writeFile(root, path, blob);
    }
    const manifest = {
      format,
      state,
      files,
      folders: visible.folders,
      attachments: Object.keys(attachments),
    };
    const json = JSON.stringify(manifest, null, 2) + "\n";
    // Last write is the commit point. An interrupted write leaves a readable board.
    if ((await head(root))?.token !== prior?.token)
      throw conflict(
        "The project on disk changed while this board was saving. Open the folder again.",
      );
    await writeFile(root, manifestName, json);
    for (const { path, hash } of removals) {
      const current = await readFile(root, path);
      if (current && (await fileDigest(root, path, current, true)) === hash)
        await removeEntry(root, path);
    }
    for (const path of prior?.manifest.attachments || []) {
      if (Object.hasOwn(attachments, path)) continue;
      const link = "Brickbox data/" + path;
      const stale = await readFile(root, link);
      if (stale && (await fileDigest(root, link, stale, true)) === path.slice(12, 76))
        await removeEntry(root, link);
    }
    for (const path of (prior?.manifest.folders || [])
      .filter((p) => !visible.folders.includes(p))
      .sort((a, b) => b.length - a.length))
      await removeEntry(root, path);
    return digest(text.encode(json));
  };
  return navigator.locks ? navigator.locks.request("brickbox-project-writer", save) : save();
}
