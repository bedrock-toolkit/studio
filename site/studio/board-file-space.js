import { addItem, place, removeItem, updateItem } from "./board-model.js";
import {
  importMachineFile,
  previewMachineFile,
  downloadMachineFile,
  isRasterFile,
} from "./machine-files.js";
import {
  entriesFromFiles,
  folderOutput,
  outputChildren,
  outputFolderName,
  pickDirectoryFiles,
  readDropEntries,
} from "./board-directories.js";
import { fileKindLabel, fileRolePanel } from "./file-kinds.js";
import { releaseSource, supportingFile } from "./source.js";
import {
  boardFiles,
  boardFileDragType,
  boardFolderDragType,
  tileDragType,
  fileKey,
} from "./board-file-inputs.js";
import {
  emptyFolderSize,
  fileSize,
  folderAt,
  folderTrail,
  reflowFileFolders,
  snapFilePoint,
} from "./board-file-layout.js";

const isFolder = (item) => item?.kind === "file-folder";
const isFile = (item) => item?.kind === "board-file";
function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS(svg.namespaceURI, "use");
  use.setAttribute("href", "#" + name);
  svg.setAttribute("aria-hidden", "true");
  svg.append(use);
  return svg;
}
function button(text, handler, cls = "button") {
  const control = el("button", cls, text);
  control.type = "button";
  control.dataset.boardControl = "";
  control.onclick = handler;
  return control;
}

export function createBoardFileSpace({
  study,
  openDialog,
  closeDialog,
  announce,
  reveal,
  toWorld,
  sendToFlow,
}) {
  const board = () => study.board;
  const itemById = (id) => board().items.find((item) => item.id === id);
  const folders = () => board().items.filter(isFolder);
  const folderId = (id) => (isFolder(itemById(id)) ? id : null);
  const mounted = new WeakMap();
  let grabOffset;
  const tileBox = (item) =>
    document.querySelector('.board-item[data-key="' + CSS.escape(item.id) + '"]');

  function layout() {
    reflowFileFolders(board());
  }
  function finish() {
    layout();
    study.touch();
  }
  function sceneCenter() {
    const rect = document.getElementById("board-viewport").getBoundingClientRect();
    const point = toWorld
      ? toWorld(rect.left + rect.width * 0.5, rect.top + rect.height * 0.5)
      : { x: 0, y: 0 };
    return snapFilePoint({ x: point.x - fileSize.width / 2, y: point.y - fileSize.height / 2 });
  }
  function openFolderPosition() {
    const point = sceneCenter();
    const placement = { ...point, ...emptyFolderSize };
    const occupied = Object.values(board().positions);
    for (const other of occupied.sort((a, b) => a.x - b.x)) {
      if (
        placement.x < other.x + (other.width || fileSize.width) + 16 &&
        placement.x + placement.width + 16 > other.x &&
        placement.y < other.y + (other.height || fileSize.height) + 16 &&
        placement.y + placement.height + 16 > other.y
      ) {
        placement.x = other.x + (other.width || fileSize.width) + 16;
      }
    }
    return snapFilePoint(placement);
  }
  function siblingName(name, parentId, exceptId) {
    const used = new Set(
      board()
        .items.filter(
          (item) =>
            item.id !== exceptId &&
            (isFolder(item) || isFile(item)) &&
            item.parentId === (parentId || null),
        )
        .map((item) => item.name || item.title),
    );
    if (!used.has(name)) return name;
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    let n = 2;
    while (used.has(stem + " (" + n + ")" + ext)) n++;
    return stem + " (" + n + ")" + ext;
  }

  function folderItem(name, point, parentId) {
    return addItem(
      board(),
      { kind: "file-folder", title: siblingName(name, parentId), parentId: folderId(parentId) },
      { ...snapFilePoint(point), ...emptyFolderSize },
    );
  }
  function fileItem(file, position, parentId) {
    return addItem(
      board(),
      {
        kind: "board-file",
        artifact: file.artifact,
        name: siblingName(file.name, parentId),
        parentId: folderId(parentId),
      },
      { ...snapFilePoint(position), ...fileSize },
    );
  }
  function placeFile(file, point, parentId, mode) {
    if (folderOutput(file.artifact)) {
      const children = outputChildren(file);
      const folder = folderItem(outputFolderName(file), point, parentId);
      for (const child of children) fileItem(child, point, folder.id);
      return folder;
    }
    if (mode === "move" && isFile(file)) {
      updateItem(board(), file.id, {
        name: siblingName(file.name, parentId, file.id),
        parentId: folderId(parentId),
      });
      place(board(), file.id, snapFilePoint(point));
      return file;
    }
    if (isFile(file)) {
      const original = file.artifact;
      const id = "urn:uuid:" + crypto.randomUUID();
      const artifact = {
        ...original,
        id,
        provenance: {
          ...original.provenance,
          "@id": id,
          "prov:wasDerivedFrom": { "@id": fileKey(original) },
        },
      };
      if (original.value.blob instanceof Blob && original.value.url?.startsWith("blob:")) {
        artifact.value = { ...original.value, url: URL.createObjectURL(original.value.blob) };
      }
      return fileItem({ name: file.name, artifact }, point, parentId);
    }
    return fileItem(file, point, parentId);
  }
  async function importEntries(entries, position, parentId, target) {
    const ready = [];
    // Decode first. If the user switches projects or moves the destination in the
    // meantime, no part of the selection lands in the newly opened project.
    try {
      for (const entry of entries) {
        let artifact;
        if (entry.file) {
          try {
            artifact = await importMachineFile(entry.file);
          } catch {
            artifact = supportingFile(entry.file);
          }
        }
        ready.push({ parts: entry.parts, artifact });
      }
      if (target !== board() || (parentId && !folderId(parentId))) {
        throw Error("The destination changed. Drop the files again.");
      }
    } catch (error) {
      for (const entry of ready) if (entry.artifact) releaseSource(entry.artifact);
      announce(error.message);
      return [];
    }
    const directories = new Map(),
      added = [];
    const roots = [];
    function ensure(parts) {
      let parent = parentId;
      for (let i = 0; i < parts.length; i++) {
        const path = JSON.stringify(parts.slice(0, i + 1));
        if (!directories.has(path)) {
          const folder = folderItem(parts[i], position, parent);
          if (!parent) roots.push(folder);
          directories.set(path, folder.id);
        }
        parent = directories.get(path);
      }
      return parent;
    }
    for (const { parts, artifact } of ready) {
      if (!artifact) {
        ensure(parts);
        continue;
      }
      const parent = ensure(parts.slice(0, -1));
      const file = fileItem({ artifact, name: parts.at(-1) }, position, parent);
      added.push(file);
      if (!parent) roots.push(file);
    }
    if (roots.length > 1) {
      // Expanded directories can be wider than a tile. Measure them before laying
      // out this drop, so two folders from the same selection never cover each other.
      layout();
      let x = position.x,
        y = position.y,
        rowHeight = 0;
      for (const [i, root] of roots.entries()) {
        if (i && i % 3 === 0) {
          x = position.x;
          y += rowHeight + 16;
          rowHeight = 0;
        }
        place(board(), root.id, snapFilePoint({ x, y }));
        const { width, height } = board().positions[root.id];
        x += width + 16;
        rowHeight = Math.max(rowHeight, height);
      }
    }
    if (ready.length) finish();
    if (added.length)
      announce(added.length === 1 ? added[0].name + " added." : added.length + " files added.");
    else announce(directories.size ? "Folder added." : "This folder contains no files.");
    return added;
  }
  function importFiles(files, position = sceneCenter(), parentId = null) {
    return importEntries(entriesFromFiles(files), position, parentId, board());
  }
  async function chooseFolder(position = sceneCenter(), parentId = null) {
    const target = board();
    const files = await pickDirectoryFiles();
    if (files.length) await importEntries(entriesFromFiles(files), position, parentId, target);
  }
  function chooseFiles(position = sceneCenter(), parentId = null) {
    const input = el("input");
    input.type = "file";
    input.multiple = true;
    const target = board();
    input.onchange = () => importEntries(entriesFromFiles(input.files), position, parentId, target);
    input.click();
  }

  function folderForm(position, parentId, afterCreate, editing) {
    const initialBoard = board(),
      form = el("form", "bf-form");
    const label = el("label", "", "Folder name");
    const name = el("input");
    name.required = true;
    name.maxLength = 100;
    name.value = editing?.title || "";
    label.append(name);
    const error = el("p", "bf-feedback");
    error.setAttribute("role", "alert");
    const save = el("button", "button primary", editing ? "Save name" : "Create folder");
    save.type = "submit";
    form.append(label, error, save);
    if (!editing && !afterCreate)
      form.append(
        button(
          "Import folder from device",
          () => {
            closeDialog();
            chooseFolder(position, parentId);
          },
          "plain",
        ),
      );
    form.onsubmit = (event) => {
      event.preventDefault();
      if (initialBoard !== board() || (parentId && !folderId(parentId))) {
        error.textContent = "The destination changed. Choose a folder again.";
        return;
      }
      const title = name.value.trim();
      if (!title) {
        error.textContent = "Give your folder a name.";
        name.focus();
        return;
      }
      if (
        folders().some(
          (folder) =>
            folder !== editing && folder.parentId === (parentId || null) && folder.title === title,
        )
      ) {
        error.textContent = "A folder here already has that name.";
        name.focus();
        return;
      }
      const folder = editing
        ? updateItem(board(), editing.id, { title })
        : addItem(
            board(),
            { kind: "file-folder", title, parentId: folderId(parentId) },
            { ...snapFilePoint(position), ...emptyFolderSize },
          );
      closeDialog();
      finish();
      if (afterCreate) afterCreate(folder);
      else reveal?.(folder.id);
    };
    openDialog(editing ? "Rename folder" : parentId ? "New subfolder" : "New folder", form);
    name.focus();
    if (editing) name.select();
  }
  function newFolder(position, parentId = null) {
    folderForm(position || sceneCenter(), parentId);
  }

  function sendToFolder(file, mode = isFile(file) ? "move" : "copy", onFiled) {
    const list = el("div", "bf-destinations");
    const choices = folders()
      .map((folder) => ({
        folder,
        path: folderTrail(board(), folder)
          .map((item) => item.title)
          .join(" / "),
      }))
      .sort((a, b) => a.path.localeCompare(b.path));
    const send = (folder) => {
      closeDialog();
      const item = placeFile(file, board().positions[folder.id], folder.id, mode);
      finish();
      onFiled?.(item);
      reveal?.(item.id);
      announce(
        (item.name || item.title) +
          (mode === "copy" ? " copied to " : " moved to ") +
          folder.title +
          ".",
      );
    };
    for (const { folder, path } of choices) {
      const row = button("", () => send(folder), "button bf-destination");
      row.append(icon("wb-folder"), el("span", "", path));
      list.append(row);
    }
    if (!choices.length) list.append(el("p", "", "Create a folder for this file."));
    list.append(button("New folder", () => folderForm(openFolderPosition(), null, send)));
    openDialog(mode === "copy" ? "Copy to folder" : "Move to folder", list);
  }
  function open(item) {
    if (isFolder(item)) {
      folderForm(board().positions[item.id], item.parentId, null, item);
      return;
    }
    if (!isFile(item)) return;
    const actions = el("div", "bf-actions");
    actions.append(
      button("Move to folder", () => sendToFolder(item, "move")),
      button("Copy to folder", () => sendToFolder(item, "copy")),
    );
    const role = fileRolePanel(item, {
      change(artifact) {
        updateItem(board(), item.id, { artifact });
        finish();
        open(item);
      },
      convert(artifact) {
        const origin = board().positions[item.id];
        const copy = fileItem(
          { artifact, name: artifact.value.filename },
          { x: origin.x, y: origin.y + origin.height + 16 },
          item.parentId,
        );
        closeDialog();
        finish();
        reveal?.(copy.id);
        announce(copy.name + " added.");
      },
    });
    const feedback = el("p", "bf-feedback");
    feedback.setAttribute("role", "status");
    actions.append(
      button("Download file", async () => {
        try {
          await downloadMachineFile(item.artifact, item.name);
        } catch (error) {
          feedback.textContent = error.message;
        }
      }),
    );
    if (sendToFlow) actions.append(button("Send to flow", () => sendToFlow(item)));
    const preview = previewMachineFile(item.artifact);
    openDialog(item.name, ...[role, preview, actions, feedback].filter(Boolean));
  }
  async function drop(event, point, parentId) {
    const transfer = event.dataTransfer;
    if (
      ![...transfer.types].some((type) =>
        ["Files", boardFileDragType, boardFolderDragType].includes(type),
      )
    )
      return false;
    event.preventDefault();
    event.stopPropagation();
    const world = board();
    const draggedFolder = itemById(transfer.getData(boardFolderDragType));
    const hit = parentId || folderAt(world, point, draggedFolder?.id)?.id || null;
    if (draggedFolder) {
      if (hit && folderTrail(world, itemById(hit)).includes(draggedFolder)) return true;
      const to =
        grabOffset?.key === draggedFolder.id
          ? { x: point.x - grabOffset.x, y: point.y - grabOffset.y }
          : point;
      updateItem(world, draggedFolder.id, {
        parentId: hit,
        title: siblingName(draggedFolder.title, hit, draggedFolder.id),
      });
      place(world, draggedFolder.id, snapFilePoint(to));
      finish();
      return true;
    }
    if (transfer.types.includes("Files")) {
      const entries = await readDropEntries(transfer);
      await importEntries(entries, point, hit, world);
      return true;
    }
    const key = transfer.getData(boardFileDragType);
    const dragged = itemById(transfer.getData(tileDragType));
    const file = (isFile(dragged) && dragged) || boardFiles(study).find((item) => item.key === key);
    if (!file) {
      announce("Choose one file to place on the board.");
      return true;
    }
    const to =
      dragged && grabOffset?.key === dragged.id
        ? { x: point.x - grabOffset.x, y: point.y - grabOffset.y }
        : point;
    const mode = dragged && !event.ctrlKey && !event.altKey ? "move" : "copy";
    const item = placeFile(file, to, hit, mode);
    finish();
    announce((item.name || item.title) + (mode === "move" ? " moved." : " copied."));
    return true;
  }
  function move(item, position, final) {
    const world = board();
    const at = world.positions[item.id];
    const dest = final ? snapFilePoint(position) : position;
    if (!final) {
      if (isFolder(item)) {
        for (const other of world.items) {
          if (other !== item && folderTrail(world, other).includes(item)) {
            const box = tileBox(other),
              p = world.positions[other.id];
            if (box) {
              box.style.left = p.x + dest.x - at.x + "px";
              box.style.top = p.y + dest.y - at.y + "px";
            }
          }
        }
      }
      return;
    }
    const nextParent = folderAt(world, { x: dest.x + 16, y: dest.y + 16 }, item.id);
    updateItem(world, item.id, { parentId: nextParent?.id || null });
    place(world, item.id, dest);
    finish();
  }
  function remove(item) {
    removeItem(board(), item.id);
    finish();
  }
  function mount(host, item) {
    if (isFile(item)) {
      const tile = button("", () => open(item), "bf-file");
      tile.draggable = true;
      tile.addEventListener("dragstart", (event) => {
        const bounds = tile.getBoundingClientRect();
        grabOffset = {
          key: item.id,
          x: ((event.clientX - bounds.left) * fileSize.width) / bounds.width,
          y: ((event.clientY - bounds.top) * fileSize.height) / bounds.height,
        };
        event.dataTransfer.setData(boardFileDragType, fileKey(item.artifact));
        event.dataTransfer.setData(tileDragType, item.id);
        event.dataTransfer.effectAllowed = "copyMove";
        event.stopPropagation();
      });
      tile.addEventListener("dragend", () => {
        grabOffset = null;
      });
      const thumb = el("span", "bf-paper");
      const media = item.artifact.value;

      if (media.poster) {
        const image = el("img", "bf-poster");
        image.draggable = false;
        image.alt = "";
        image.src = media.poster;
        thumb.append(image);
      } else if (isRasterFile(item.artifact)) {
        const image = previewMachineFile(item.artifact);
        image.draggable = false;
        image.alt = "";
        thumb.append(image);
      } else {
        const ink = {
          AudioSamples: "i-audio",
          AudioRecording: "i-audio",
          VideoFrames: "i-frames",
          InterviewVideo: "i-recording",
          PitchTrack: "i-pitch",
        };
        thumb.append(icon(ink[item.artifact.type.split("#").at(-1)] || "i-text"));
      }
      const caption = el("span", "bf-caption");
      const name = el("strong", "bf-name", item.name),
        label = el("small", "bf-extension");
      caption.append(name, label);
      tile.setAttribute("aria-label", "Open " + item.name);
      tile.title = item.name;
      tile.append(thumb, caption);
      host.append(tile);
      mounted.set(item, { host, tile, name, label });
    } else {
      const frame = el("div", "bf-folder");
      const head = el("div", "bf-head");
      const title = el("strong", "bf-title", item.title);
      title.draggable = true;
      title.tabIndex = -1;
      title.dataset.boardControl = "";
      title.title = "Drag this folder onto a brick or another folder";
      title.addEventListener("dragstart", (event) => {
        const bounds = host.getBoundingClientRect(),
          pos = board().positions[item.id];
        grabOffset = {
          key: item.id,
          x: ((event.clientX - bounds.left) * pos.width) / bounds.width,
          y: ((event.clientY - bounds.top) * pos.height) / bounds.height,
        };
        event.dataTransfer.setData(boardFolderDragType, item.id);
        event.dataTransfer.effectAllowed = "copyMove";
        event.stopPropagation();
      });
      title.addEventListener("dragend", () => {
        grabOffset = null;
      });
      const sub = button("", () => newFolder(board().positions[item.id], item.id), "bf-subfolder");
      sub.append(icon("i-plus"));
      head.append(icon("wb-folder"), title, sub);
      const empty = el("p", "bf-empty", "Drop files here");
      frame.append(head, empty);
      host.append(frame);
      mounted.set(item, { host, frame, title, sub, empty });
    }
    refresh(item);
  }
  function refresh(item) {
    const row = mounted.get(item);
    if (!row) return;
    row.host.dataset.parentId = item.parentId || "";
    if (!row.frame) {
      row.name.textContent = item.name;
      row.label.textContent = fileKindLabel(item.artifact, item.name);
      row.tile.setAttribute("aria-label", "Open " + item.name);
      row.tile.title = "Drag to move. Hold Ctrl or Option to copy.";
      return;
    }
    row.title.textContent = item.title;
    row.host.setAttribute("aria-label", "Folder " + item.title);
    row.sub.setAttribute("aria-label", "New subfolder in " + item.title);
    row.sub.title = "New subfolder";
    row.empty.hidden = board().items.some((other) => other.parentId === item.id);
    // Folders sit below file tiles and above ordinary frames. Within that layer,
    // a child paints above its parent even if it existed first on the canvas.
    const trail = folderTrail(board(), item);
    for (let i = trail.length - 1; i > 0; i--) {
      const child = mounted.get(trail[i])?.host,
        parent = mounted.get(trail[i - 1])?.host;
      if (
        child &&
        parent &&
        child.compareDocumentPosition(parent) & Node.DOCUMENT_POSITION_FOLLOWING
      ) {
        child.before(parent);
      }
    }
  }
  return {
    mount,
    refresh,
    open,
    newFolder,
    chooseFiles,
    chooseFolder,
    importFiles,
    sendToFolder,
    drop,
    move,
    remove,
    layout,
  };
}
