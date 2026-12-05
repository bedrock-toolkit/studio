import { addItem, place, removeItem, updateItem } from "./board-model.js";
import { importMachineFile, previewMachineFile, downloadMachineFile } from "./machine-files.js";
import { releaseSource, supportingFile } from "./source.js";
import { boardFiles, boardFileDragType, fileKey } from "./board-file-inputs.js";
import {
  emptyFolderSize,
  fileSize,
  folderAt,
  folderTrail,
  reflowFileFolders,
  snapFilePoint,
} from "./board-file-layout.js";

const tileType = "application/x-brickbox-board-file-tile";
const isFolder = (item) => item?.kind === "file-folder";
const isFile = (item) => item?.kind === "board-file";
const isRaster = (artifact) =>
  artifact.value.blob instanceof Blob &&
  /^image\/(?:png|jpeg|gif|webp|avif)$/i.test(artifact.value.blob.type);
const fileExtension = (name) => name.match(/\.([^./\\]+)$/)?.[1]?.toUpperCase() || "";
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
function imagePreview(artifact, alt) {
  const img = el("img", "bf-photo");
  img.alt = alt;
  img.draggable = false;
  const url = URL.createObjectURL(artifact.value.blob);
  img.onload = img.onerror = () => URL.revokeObjectURL(url);
  img.src = url;
  return img;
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
  function fileItem(file, position, parentId) {
    return addItem(
      board(),
      {
        kind: "board-file",
        artifact: file.artifact,
        name: file.name,
        parentId: folderId(parentId),
      },
      { ...snapFilePoint(position), ...fileSize },
    );
  }
  function placeFile(file, point, parent, revealFile = false) {
    let item = board().items.find(
      (candidate) => isFile(candidate) && fileKey(candidate.artifact) === fileKey(file.artifact),
    );
    if (item) {
      updateItem(board(), item.id, { parentId: folderId(parent) });
      place(board(), item.id, snapFilePoint(point));
    } else item = fileItem(file, point, parent);
    finish();
    if (revealFile) reveal?.(item.id);
    return item;
  }

  async function importFiles(files, position = sceneCenter(), parentId = null) {
    const target = board(),
      imported = [],
      errors = [];
    for (const [index, file] of [...files].entries()) {
      // Capture the board and destination before asynchronous media decoding.
      let artifact;
      try {
        try {
          artifact = await importMachineFile(file);
        } catch {
          // A file can be kept and downloaded even when no brick can read its format.
          artifact = supportingFile(file);
        }
        if (target !== board() || (parentId && !folderId(parentId))) {
          releaseSource(artifact);
          throw Error("The destination changed. Drop the files again.");
        }
        imported.push(
          fileItem(
            { artifact, name: file.name },
            {
              x: position.x + (index % 3) * (fileSize.width + 16),
              y: position.y + Math.floor(index / 3) * (fileSize.height + 16),
            },
            parentId,
          ),
        );
      } catch (error) {
        errors.push(error.message);
      }
    }
    if (imported.length) finish();
    announce(
      errors[0] ||
        (imported.length === 1 ? imported[0].name + " added." : imported.length + " files added."),
    );
    return imported;
  }

  function chooseFiles(position = sceneCenter(), parentId = null) {
    const input = el("input");
    input.type = "file";
    input.multiple = true;
    input.onchange = () => importFiles(Array.from(input.files), position, parentId);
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

  function sendToFolder(file) {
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
      placeFile(file, board().positions[folder.id], folder.id, true);
      announce(file.name + " is in " + folder.title + ".");
    };
    for (const { folder, path } of choices) {
      const row = button("", () => send(folder), "button bf-destination");
      row.append(icon("wb-folder"), el("span", "", path));
      list.append(row);
    }
    if (!choices.length) list.append(el("p", "", "Create a folder for this file."));
    list.append(button("New folder", () => folderForm(openFolderPosition(), null, send)));
    openDialog("Send to folder", list);
  }
  function open(item) {
    if (isFolder(item)) {
      folderForm(board().positions[item.id], item.parentId, null, item);
      return;
    }
    if (!isFile(item)) return;
    const actions = el("div", "bf-actions");
    actions.append(button("Send to folder", () => sendToFolder(item)));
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
    const preview = isRaster(item.artifact)
      ? imagePreview(item.artifact, item.name)
      : previewMachineFile(item.artifact);
    openDialog(item.name, preview, actions, feedback);
  }
  function drop(event, point, parentId) {
    const transfer = event.dataTransfer;
    if (![...transfer.types].some((type) => type === "Files" || type === boardFileDragType))
      return false;
    event.preventDefault();
    event.stopPropagation();
    const target = parentId || folderAt(board(), point)?.id || null;
    const external = Array.from(transfer.files);
    if (external.length) {
      importFiles(external, point, target);
      return true;
    }
    const key = transfer.getData(boardFileDragType),
      dragged = itemById(transfer.getData(tileType));
    const file = (isFile(dragged) && dragged) || boardFiles(study).find((item) => item.key === key);
    if (!file) {
      announce("Choose one file to place on the board.");
      return true;
    }
    const position =
      dragged && grabOffset?.key === dragged.id
        ? { x: point.x - grabOffset.x, y: point.y - grabOffset.y }
        : point;
    placeFile(file, position, target);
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
        event.dataTransfer.setData(tileType, item.id);
        event.dataTransfer.effectAllowed = "copyMove";
        event.stopPropagation();
      });
      tile.addEventListener("dragend", () => {
        grabOffset = null;
      });
      const thumb = el("span", "bf-paper");
      const media = item.artifact.value;
      const extension = fileExtension(item.name);
      if (media.poster) {
        const image = el("img", "bf-poster");
        image.draggable = false;
        image.alt = "";
        image.src = media.poster;
        thumb.append(image);
      } else if (isRaster(item.artifact)) {
        thumb.append(imagePreview(item.artifact, ""));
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
      caption.append(el("strong", "bf-name", item.name));
      if (extension) caption.append(el("small", "bf-extension", extension + " file"));
      tile.setAttribute("aria-label", "Open " + item.name);
      tile.title = item.name;
      tile.append(thumb, caption);
      host.append(tile);
      mounted.set(item, { host, tile });
    } else {
      const frame = el("div", "bf-folder");
      const head = el("div", "bf-head");
      const title = el("strong", "bf-title", item.title);
      title.dataset.boardOpen = "";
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
    if (!row.frame) return;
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
    importFiles,
    sendToFolder,
    drop,
    move,
    remove,
    layout,
  };
}
