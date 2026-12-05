import { releaseUnusedMedia } from "./board-model.js";
import { brickGlyph, drawNativeEdges } from "./board-flows.js";
import {
  boardFileDragType,
  boardFolderDragType,
  boardFiles,
  filesInBoardFolder,
} from "./board-file-inputs.js";
import {
  folderOutput,
  outputFolderName,
  outputChildren,
  readDropEntries,
  pickDirectoryFiles,
} from "./board-directories.js";
import { needsFileKind, askFileKind, candidateFileKinds, fileKindLabel } from "./file-kinds.js";
import {
  brickMethod as method,
  canJoinBricks,
  installedBoardBricks,
  brickAccepts,
  runBoardBrick,
} from "./factory-board.js";
import {
  downloadMachineFile,
  importMachineFile,
  machineFilename,
  previewMachineFile,
} from "./machine-files.js";
import { machineSkills } from "./machine-runner.js";
import { readMethod, typeLabel } from "./engine.js";
import { releaseSource } from "./source.js";

const portDragType = "application/x-brickbox-flow-port";
const identity = (artifact) => artifact.provenance?.["@id"] || artifact.id;
const implementations = {
  audio: ["Web Audio", "Brickbox"],
  transcribe: ["Whisper", "OpenAI"],
  frames: ["FFmpeg", "the FFmpeg team"],
  movement: ["MediaPipe", "Google"],
  pitch: ["Praat", "Boersma & Weenink"],
  yin: ["YIN estimator", "Brickbox"],
  turns: ["Turn parser", "Brickbox"],
  questions: ["Question rules", "Brickbox"],
};
function settingsIcon() {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const shape of [
    "M3 7h5m5 0h8M3 17h11m5 0h2",
    "M13 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Zm6 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z",
  ]) {
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", shape);
    svg.append(path);
  }
  return svg;
}

function element(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}
function button(text, fn, cls = "button") {
  const b = element("button", cls, text);
  b.type = "button";
  b.dataset.boardControl = "";
  b.onclick = fn;
  return b;
}
function uniqueName(name, outputs) {
  const used = new Set(outputs.map((file) => file.name));
  if (!used.has(name)) return name;
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const suffix = dot > 0 ? name.slice(dot) : "";
  let n = 2;
  while (used.has(base + " (" + n + ")" + suffix)) n++;
  return base + " (" + n + ")" + suffix;
}

export function createNativeFlow({
  study,
  openDialog,
  closeDialog,
  announce,
  refresh: refreshBoard,
  reveal,
  sendToFolder,
  addNext,
  files = () => boardFiles(study),
}) {
  const cards = new Map();
  const locked = new Map();
  const bricks = () => study.board.items.filter((item) => item.kind === "flow-brick");
  const children = (parent) => bricks().filter((item) => item.from === parent.id);
  const fitting = (item, artifact, name) => brickAccepts(item, artifact, name);
  const couldUse = (item, file) =>
    fitting(item, file.artifact, file.name) ||
    (needsFileKind(file.artifact) && candidateFileKinds(file.artifact, method(item).inputs));
  function canLink(parent, child) {
    if (!parent || !child || parent.kind !== "flow-brick" || child.kind !== "flow-brick")
      return false;
    const all = new Map(bricks().map((item) => [item.id, item]));
    if (
      all.get(parent.id) !== parent ||
      all.get(child.id) !== child ||
      locked.has(parent.id) ||
      locked.has(child.id)
    )
      return false;
    if (!canJoinBricks(parent, child)) return false;
    const seen = new Set([child.id]);
    for (let cursor = parent; cursor; cursor = all.get(cursor.from)) {
      if (seen.has(cursor.id)) return false;
      seen.add(cursor.id);
    }
    return true;
  }
  function change() {
    study.touch();
    refreshBoard?.();
  }
  function connect(parent, child) {
    if (!canLink(parent, child))
      throw Error("These bricks cannot connect. Check the files they take and make.");
    child.from = parent.id;
    change();
    announce?.(method(parent).label + " connected to " + method(child).label + ".");
  }
  function disconnect(item) {
    if (locked.has(item.id)) return;
    item.from = null;
    change();
    announce?.("Connection removed.");
  }
  function selectConnection(item, side) {
    const after = side === "out";
    const choices = bricks().filter((other) =>
      after
        ? canLink(item, other) && other.from !== item.id
        : canLink(other, item) && item.from !== other.id,
    );
    const list = element("div", "nf-choices");
    for (const other of choices) {
      list.append(
        button(method(other).label, () => {
          try {
            connect(after ? item : other, after ? other : item);
            closeDialog();
          } catch (error) {
            announce(error.message);
          }
        }),
      );
    }
    if (!choices.length)
      list.append(
        element(
          "p",
          "",
          after
            ? "Add a brick that can use " + typeLabel(method(item).output).toLowerCase() + "."
            : "Add a brick that makes " +
                method(item).inputs.map(typeLabel).join(" or ").toLowerCase() +
                ".",
        ),
      );
    if (
      after &&
      addNext &&
      [...machineSkills, ...installedBoardBricks()].some((skill) =>
        canJoinBricks(item, { skillId: skill.id }),
      )
    ) {
      list.append(
        button("Add next brick", () => {
          closeDialog();
          addNext(item);
        }),
      );
    }
    if (!after && item.from)
      list.append(
        button("Disconnect input", () => {
          disconnect(item);
          closeDialog();
        }),
      );
    openDialog(
      after
        ? "Connect " + method(item).label + " to…"
        : "Connect an input to " + method(item).label,
      list,
    );
  }
  function port(item, side) {
    const b = button(
      "",
      () => selectConnection(item, side),
      "nf-port nf-" + (side === "out" ? "output" : "input") + "-port",
    );
    b.title = (side === "out" ? "Connect output of " : "Connect input to ") + method(item).label;
    b.setAttribute("aria-label", b.title);
    if (side === "out") {
      b.draggable = true;
      b.ondragstart = (event) => {
        event.stopPropagation();
        event.dataTransfer.setData(portDragType, item.id);
        event.dataTransfer.effectAllowed = "link";
      };
    } else {
      b.ondragover = (event) => {
        if (!event.dataTransfer.types.includes(portDragType)) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "link";
      };
      b.ondrop = (event) => {
        const id = event.dataTransfer.getData(portDragType);
        if (!id) return;
        event.preventDefault();
        event.stopPropagation();
        try {
          connect(
            bricks().find((p) => p.id === id),
            item,
          );
        } catch (error) {
          announce(error.message);
        }
      };
    }
    return b;
  }
  function choose(item, candidates = files()) {
    if (locked.has(item.id)) return announce("This flow is already working.");
    const list = element("div", "nf-choices");
    for (const file of candidates.filter((f) => couldUse(item, f))) {
      list.append(
        button(file.name, () => {
          closeDialog();
          run(item, [file]);
        }),
      );
    }
    for (const folder of study.board.items.filter((item) => item.kind === "file-folder")) {
      const contents = filesInBoardFolder(study, folder.id);
      if (contents.some((file) => couldUse(item, file)))
        list.append(
          button("Folder · " + folder.title, () => {
            closeDialog();
            run(item, contents, { folder: true });
          }),
        );
    }
    const input = element("input");
    input.type = "file";
    input.multiple = true;
    input.hidden = true;
    input.onchange = () => {
      const list = Array.from(input.files);
      if (list.length) {
        closeDialog();
        run(item, list);
      }
    };
    openDialog(
      "Choose a file for " + method(item).label,
      list,
      input,
      button("Choose from device", () => input.click()),
      button("Choose folder from device", async () => {
        try {
          const chosen = await pickDirectoryFiles();
          if (!chosen.length) return;
          closeDialog();
          run(item, chosen, { folder: true });
        } catch (error) {
          if (error.name !== "AbortError") announce(error.message);
        }
      }),
    );
  }
  function sendFile(file) {
    const targets = bricks().filter((item) => !item.from && couldUse(item, file));
    const list = element("div", "nf-choices");
    for (const item of targets) {
      const row = button(method(item).label, () => {
        closeDialog();
        reveal?.(item.id);
        run(item, [file]);
      });
      row.disabled = locked.has(item.id);
      list.append(row);
    }
    if (!targets.length)
      list.append(element("p", "", "Add a brick that can use this file, then choose its input."));
    openDialog("Send " + file.name + " to a flow", list);
  }
  function send(file, leaf, move = false) {
    const board = study.board;
    sendToFolder(
      file,
      move ? "move" : "copy",
      move && leaf
        ? () => {
            if (study.board === board && bricks().includes(leaf)) clearFiles(leaf, [file]);
          }
        : undefined,
    );
  }
  function preview(file, leaf) {
    const body = element("div", "nf-preview");
    if (file.run?.source) body.append(element("p", "", "Made from " + file.run.source + "."));
    const folder = folderOutput(file.artifact);
    if (folder) {
      const contents = element("div", "nf-choices");
      for (const child of outputChildren(file)) contents.append(fileRow(child));
      if (!contents.childElementCount) contents.append(element("p", "", "This folder is empty."));
      body.append(contents);
    } else body.append(previewMachineFile(file.artifact));
    const actions = element("div", "nf-preview-actions");
    actions.append(button("Copy to folder", () => send(file)));
    if (leaf && !locked.has(leaf.id))
      actions.append(button("Move to folder", () => send(file, leaf, true)));
    for (const item of bricks().filter((item) => !item.from && couldUse(item, file))) {
      const b = button("Use in " + method(item).label, () => {
        closeDialog();
        reveal?.(item.id);
        run(item, [file]);
      });
      b.disabled = locked.has(item.id);
      actions.append(b);
    }
    if (!folder)
      actions.append(
        button("Download file", async () => {
          try {
            await downloadMachineFile(file.artifact, file.name);
          } catch (error) {
            body.append(element("p", "nf-error", error.message));
          }
        }),
      );
    if (leaf) actions.append(button("Remove from tray", () => confirmClear(leaf, [file])));
    openDialog(folder ? outputFolderName(file) : file.name, body, actions);
  }
  function fileRow(file, leaf) {
    const folder = folderOutput(file.artifact);
    const name = folder ? outputFolderName(file) : file.name;
    const row = element("div", "nf-file-row");
    const open = button("", () => preview(file, leaf), "nf-file");
    open.title = "Open " + name;
    open.setAttribute("aria-label", open.title);
    const filename = element("span", "");
    for (const part of name.split(/(?<=[._-])/)) {
      if (filename.hasChildNodes()) filename.append(document.createElement("wbr"));
      filename.append(part);
    }
    const caption = element("span", "nf-file-caption");
    caption.append(
      filename,
      " ",
      element(
        "small",
        "",
        folder ? outputChildren(file).length + " files" : fileKindLabel(file.artifact, file.name),
      ),
    );
    open.append(brickGlyph(folder ? "folder" : "text"), caption);
    open.draggable = true;
    open.dataset.fileId = identity(file.artifact);
    open.ondragstart = (event) => {
      event.stopPropagation();
      event.dataTransfer.setData(boardFileDragType, identity(file.artifact));
      event.dataTransfer.effectAllowed = "copy";
    };
    const fileAway = button("Copy to folder", () => send(file), "nf-send-folder");
    fileAway.title = "Copy " + file.name + " to folder";
    row.append(open, fileAway);
    return row;
  }
  // A tray is a view over the connected path. Each file stays on the brick
  // that made it, so reconnecting or splitting a flow never moves its data.
  function pathOutputs(leaf) {
    const byId = new Map(bricks().map((item) => [item.id, item]));
    const found = new Map();
    for (let cursor = leaf; cursor; cursor = byId.get(cursor.from)) {
      for (const file of cursor.outputs) found.set(identity(file.artifact), file);
    }
    return [...found.values()]
      .filter((file) => !leaf.hiddenOutputIds?.includes(identity(file.artifact)))
      .sort((a, b) => {
        const completed = (file) =>
          file.artifact.provenance?.["prov:wasGeneratedBy"]?.["prov:endedAtTime"] || "";
        return completed(a).localeCompare(completed(b));
      });
  }
  // Shared early outputs remain in sibling trays until the last tray clears them.
  function clearFiles(leaf, files) {
    const ids = new Set(files.map((file) => identity(file.artifact)));
    const shared = new Set();
    for (const other of bricks().filter((item) => item !== leaf && !children(item).length)) {
      for (const output of pathOutputs(other)) shared.add(identity(output.artifact));
    }
    const hidden = new Set(leaf.hiddenOutputIds);
    const removed = new Set();
    for (const id of ids) {
      if (shared.has(id)) hidden.add(id);
      else removed.add(id);
    }
    leaf.hiddenOutputIds = [...hidden];
    for (const brick of bricks()) {
      brick.outputs = brick.outputs.filter((output) => !removed.has(identity(output.artifact)));
      if (brick.hiddenOutputIds)
        brick.hiddenOutputIds = brick.hiddenOutputIds.filter((id) => !removed.has(id));
    }
    releaseUnusedMedia(study.board, files.map(file => file.artifact.value.url).filter(url => url?.startsWith("blob:")));
    change();
  }
  function confirmClear(leaf, files) {
    if (!files.length || locked.has(leaf.id)) return;
    const board = study.board;
    const ids = new Set(files.map((file) => identity(file.artifact)));
    const single = ids.size === 1;
    const confirm = button(
      single ? "Remove file" : "Empty tray",
      () => {
        if (study.board !== board || !bricks().includes(leaf) || locked.has(leaf.id)) {
          closeDialog();
          return;
        }
        clearFiles(leaf, files);
        closeDialog();
        announce(single ? "File removed from this tray." : "Tray emptied.");
      },
      "button",
    );
    openDialog(
      single ? "Remove this file from the tray?" : "Empty this tray?",
      element("p", "", "Any copies on the board or in your folders stay there."),
      confirm,
      button("Cancel", closeDialog),
    );
  }
  function settings(item) {
    if (locked.has(item.id)) return;
    const form = element("form", "nf-settings-form");
    const label = element("label", "", "Output name");
    const stem = element("input");
    stem.type = "text";
    stem.maxLength = 80;
    stem.placeholder = "Use the source filename";
    stem.value = item.fileStem || "";
    label.append(stem);
    form.append(label);
    let count;
    if (item.skillId === "frames") {
      const frameLabel = element("label", "", "Number of pictures");
      count = element("input");
      count.type = "number";
      count.required = true;
      count.min = 1;
      count.max = 12;
      count.value = item.frameCount ?? 3;
      frameLabel.append(count);
      form.append(frameLabel);
    }
    const save = element("button", "button primary", "Save settings");
    save.type = "submit";
    form.append(save);
    stem.oninput = () => stem.setCustomValidity("");
    form.onsubmit = (event) => {
      event.preventDefault();
      const value = stem.value.trim();
      if (/[<>:"/\\|?*\x00-\x1f]/.test(value) || /^\.+$/.test(value)) {
        stem.setCustomValidity("Use a filename without slashes or other reserved characters.");
        stem.reportValidity();
        return;
      }
      item.fileStem = value;
      if (count) item.frameCount = Number(count.value);
      closeDialog();
      change();
      announce("Brick settings saved.");
    };
    openDialog(method(item).label + " settings", form);
  }
  function refresh(item) {
    const card = cards.get(item.id);
    if (!card) return;
    const leaf = !children(item).length;
    card.inlet.hidden = Boolean(item.from);
    card.keepLabel.hidden = leaf;
    card.keep.checked = Boolean(item.keep);
    card.keep.disabled = locked.has(item.id);
    card.tray.hidden = !leaf;
    card.tray.dataset.terminal = String(leaf);
    const outputs = leaf ? pathOutputs(item) : [];
    card.empty.hidden = Boolean(outputs.length);
    card.clear.hidden = !outputs.length;
    card.clear.disabled = locked.has(item.id);
    card.stop.hidden = !locked.has(item.id);
    card.settings.hidden = locked.has(item.id);
    for (const port of card.ports) port.disabled = locked.has(item.id);
    const alive = new Set(outputs.map((f) => identity(f.artifact)));
    for (const [key, row] of card.rows)
      if (!alive.has(key)) {
        row.remove();
        card.rows.delete(key);
      }
    // Preserve a held file as new outputs arrive from this run or another branch.
    for (const file of outputs) {
      const key = identity(file.artifact);
      if (!card.rows.has(key)) {
        const row = fileRow(file, item);
        card.rows.set(key, row);
        card.files.prepend(row);
      }
    }
  }
  function setStatus(item, state, text, fraction) {
    const card = cards.get(item.id);
    if (!card) return;
    card.body.dataset.state = state;
    const percent = Number.isFinite(fraction)
      ? Math.round(100 * Math.max(0, Math.min(1, fraction)))
      : null;
    card.body.style.setProperty("--progress", (percent ?? 0) + "%");
    card.body.dataset.measured = String(percent !== null);
    card.status.textContent =
      state === "working"
        ? percent !== null
          ? "Working · " + percent + "%"
          : "Working…"
        : text || "";
    card.status.title = text || "";
  }
  async function run(start, inputs, { folder = false } = {}) {
    if (locked.has(start.id)) return announce("This flow is already working.");
    const board = study.board;
    const graph = new Map();
    function visit(item) {
      if (graph.has(item.id)) return;
      const next = children(item);
      graph.set(item.id, { item, next, save: !next.length || item.keep });
      next.forEach(visit);
    }
    visit(start);
    if ([...graph.keys()].some((id) => locked.has(id)))
      return announce("Wait for this flow to finish.");
    const controller = new AbortController();
    const signal = controller.signal;
    let made = 0,
      skipped = 0;
    const errors = [];
    for (const { item } of graph.values()) {
      locked.set(item.id, controller);
      setStatus(item, "waiting", "Waiting");
      refresh(item);
    }
    function isCurrent(item) {
      return (
        !signal.aborted &&
        study.board === board &&
        cards.get(item.id)?.item === item &&
        board.items.includes(item)
      );
    }
    async function execute(item, input, source, lineage, filename) {
      if (!isCurrent(item)) return;
      if (!fitting(item, input, filename))
        throw Error(
          method(item).label +
            " needs " +
            method(item).inputs.map(typeLabel).join(" or ").toLowerCase() +
            ".",
        );
      const { save, next } = graph.get(item.id);
      setStatus(item, "working", "Working…", 0);
      let artifact;
      try {
        artifact = await runBoardBrick(item, input, {
          filename,
          options: item.skillId === "frames" ? { frameCount: item.frameCount ?? 3 } : {},
          signal,
          onProgress(fraction, message) {
            if (isCurrent(item)) setStatus(item, "working", message || "Working…", fraction);
          },
        });
        if (!isCurrent(item)) return;
        const path = [...lineage, artifact.provenance];
        const suggested = machineFilename(artifact, source.name);
        const suffix = suggested.match(/\.[^.]+$/)?.[0] || "";
        const outputName = item.fileStem
          ? item.fileStem + (folderOutput(artifact) ? "" : suffix)
          : suggested;
        if (save) {
          item.outputs.push({
            name: uniqueName(
              outputName,
              bricks().flatMap((brick) => brick.outputs),
            ),
            artifact,
            run: {
              source: source.name,
              sourceId: identity(source.artifact),
              lineage: path,
            },
          });
          made++;
          for (const branch of graph.values()) if (!branch.next.length) refresh(branch.item);
          study.touch();
        }
        setStatus(item, "done", "Done");
        for (const child of next) {
          try {
            await execute(child, artifact, source, path, outputName);
          } catch (error) {
            if (!signal.aborted) errors.push(error.message);
          }
        }
      } catch (error) {
        if (!signal.aborted) setStatus(item, "error", "Check file");
        throw error;
      } finally {
        const url = artifact?.value.url;
        if (url?.startsWith("blob:")) releaseUnusedMedia(board, [url]);
      }
    }
    try {
      for (const given of inputs) {
        if (!isCurrent(start)) break;
        let temp;
        try {
          let source = given.artifact
            ? given
            : { name: given.name, artifact: (temp = await importMachineFile(given)) };
          if (
            !fitting(start, source.artifact, source.name) &&
            needsFileKind(source.artifact) &&
            couldUse(start, source)
          ) {
            const original = source.artifact;
            const typed = await askFileKind(source, {
              openDialog,
              closeDialog,
              signal,
              accepts: (artifact) => fitting(start, artifact, source.name),
            });
            if (!typed) {
              skipped++;
              continue;
            }
            if (!isCurrent(start)) break;
            for (const tile of board.items.filter(
              (tile) =>
                tile.kind === "board-file" && identity(tile.artifact) === identity(original),
            ))
              tile.artifact = typed;
            study.touch();
            source = { ...source, artifact: typed };
          }
          if (folder && !fitting(start, source.artifact, source.name)) {
            skipped++;
            continue;
          }
          await execute(start, source.artifact, source, [], source.name);
        } catch (error) {
          if (!signal.aborted) errors.push(error.message);
        } finally {
          if (temp) releaseSource(temp);
        }
      }
    } finally {
      for (const { item } of graph.values()) {
        if (locked.get(item.id) !== controller) continue;
        locked.delete(item.id);
        const state = cards.get(item.id)?.body.dataset.state;
        if (state === "waiting" || state === "working")
          setStatus(item, "idle", signal.aborted ? "Stopped" : "");
        refresh(item);
      }
    }
    if (study.board !== board || !board.items.includes(start)) return;
    if (errors.length) {
      const message = errors.join(" ");
      announce(message);
      setStatus(start, "error", "Check file");
      openDialog("Couldn’t finish this flow", element("p", "", message));
    } else
      announce(
        signal.aborted
          ? "Stopped."
          : made +
              (made === 1 ? " file ready." : " files ready.") +
              (skipped ? " Skipped " + skipped + (skipped === 1 ? " file." : " files.") : ""),
      );
  }
  function bindInputDrop(control, item) {
    const eligible = (dt) =>
      dt.types.includes(boardFileDragType) ||
      dt.types.includes(boardFolderDragType) ||
      dt.types.includes("Files");
    control.ondragover = (event) => {
      if (!eligible(event.dataTransfer)) return;
      event.stopPropagation();
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      control.classList.add("nf-over");
    };
    control.ondragleave = (event) => {
      if (!control.contains(event.relatedTarget)) control.classList.remove("nf-over");
    };
    control.ondrop = async (event) => {
      control.classList.remove("nf-over");
      if (!eligible(event.dataTransfer)) return;
      event.stopPropagation();
      event.preventDefault();
      const key = event.dataTransfer.getData(boardFileDragType);
      const folderId = event.dataTransfer.getData(boardFolderDragType);
      if (folderId) {
        run(item, filesInBoardFolder(study, folderId), { folder: true });
        return;
      }
      if (!key) {
        try {
          const entries = await readDropEntries(event.dataTransfer);
          await run(
            item,
            entries.filter((entry) => entry.file).map((entry) => entry.file),
            { folder: entries.some((entry) => entry.parts.length > 1 || !entry.file) },
          );
        } catch (error) {
          announce(error.message);
        }
        return;
      }
      let keys = [key];
      if (key.startsWith("[")) {
        try {
          const ids = JSON.parse(key);
          if (Array.isArray(ids)) keys = ids;
        } catch {}
      }
      const found = files().filter((file) => keys.includes(file.key));
      if (!found.length) {
        announce("This file is no longer on the board.");
        return;
      }
      if (
        found.length === 1 &&
        folderOutput(found[0].artifact) &&
        !fitting(item, found[0].artifact, found[0].name)
      )
        run(item, outputChildren(found[0]), { folder: true });
      else if (found.length === 1) run(item, found);
      else choose(item, found);
    };
  }
  function inspect(item) {
    const body = element("div", "nf-preview");
    const skill = method(item);
    body.append(element("p", "", skill.tool), element("p", "", skill.description));
    const details = element("details");
    details.append(element("summary", "", "How this brick works"));
    body.append(details);
    if (item.factory) {
      details.append(element("pre", "nf-method", item.factory.markdown || skill.description));
    } else
      readMethod(skill.id)
        .then((result) => {
          for (const claim of result.claims) {
            const p = element("p", "", claim.text);
            if (claim.href) {
              const a = element("a", "", " Source");
              a.href = claim.href;
              p.append(a);
            }
            details.append(p);
          }
        })
        .catch((error) => details.append(element("p", "", error.message)));
    for (const file of item.outputs) body.append(button(file.name, () => preview(file)));
    openDialog(skill.label, body);
  }
  function mount(host, item) {
    remove(item.id);
    const inlet = button("", () => choose(item), "nf-inlet");
    inlet.setAttribute("aria-label", "Drop or choose files or a folder");
    inlet.append(
      brickGlyph("text"),
      element("span", "", "Drop files or folders"),
      element("small", "", "Choose files"),
    );
    const body = element("div", "nf-face");
    body.dataset.boardOpen = "";
    body.dataset.family = method(item).family;
    body.dataset.skill = item.skillId;
    const header = element("div", "nf-attribution");
    const [tool, author] =
      implementations[item.skillId] ||
      (item.factory ? ["", method(item).author] : [method(item).tool, ""]);
    header.append(
      brickGlyph(item.factory ? "build" : item.skillId),
      element(
        "span",
        "nf-tool",
        tool ? tool + (author ? " by " + author : "") : author ? "By " + author : "Custom brick",
      ),
    );
    const title = element("strong", "nf-title", method(item).label);
    const status = element("span", "nf-status");
    status.setAttribute("role", "status");
    const meter = element("span", "nf-meter");
    meter.setAttribute("aria-hidden", "true");
    const configure = button("", () => settings(item), "nf-config");
    configure.title = method(item).label + " settings";
    configure.setAttribute("aria-label", configure.title);
    configure.append(settingsIcon());
    const stop = button("Stop", () => locked.get(item.id)?.abort(), "nf-stop");
    body.append(meter, header, title, status, configure, stop);
    const keepLabel = element("label", "nf-keep");
    keepLabel.dataset.boardControl = "";
    const keep = element("input");
    keep.type = "checkbox";
    keep.onchange = () => {
      item.keep = keep.checked;
      change();
    };
    keepLabel.append(keep, item.skillId === "audio" ? "Also output audio" : "Also add to tray");
    const tray = element("section", "nf-tray");
    tray.setAttribute("aria-label", "Output tray");
    const trayHeading = element("strong", "nf-tray-heading", "Output tray");
    const empty = element("p", "nf-empty", "Finished files land here.");
    const list = element("div", "nf-files");
    list.dataset.boardControl = "";
    const trayBar = element("div", "nf-tray-bar");
    const clear = button("Empty tray", () => confirmClear(item, pathOutputs(item)), "nf-clear");
    trayBar.append(trayHeading, clear);
    tray.append(trayBar, empty, list);
    const ports = [port(item, "in"), port(item, "out")];
    host.append(inlet, body, ...ports, keepLabel, tray);
    host.dataset.skill = item.skillId;
    const card = {
      item,
      body,
      inlet,
      ports,
      tray,
      keepLabel,
      keep,
      stop,
      status,
      empty,
      files: list,
      trayHeading,
      clear,
      settings: configure,
      rows: new Map(),
    };
    cards.set(item.id, card);
    bindInputDrop(inlet, item);
    // Drop on the face too. A middle brick may accept an already-prepared input.
    bindInputDrop(body, item);
    refresh(item);
    return () => {
      if (cards.get(item.id) === card) remove(item.id);
    };
  }
  function remove(id) {
    locked.get(id)?.abort();
    locked.delete(id);
    cards.delete(id);
  }
  return {
    mount,
    refresh,
    remove,
    dispose: () => [...cards.keys()].forEach(remove),
    choose,
    sendFile,
    run,
    inspect,
    connect,
    disconnect,
    canLink,
    drawEdges: (svg, entries) => drawNativeEdges(svg, entries, disconnect, (id) => locked.has(id)),
  };
}
