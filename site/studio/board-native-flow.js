import { brickGlyph, drawNativeEdges } from "./board-flows.js";
import { boardFileDragType, boardFiles } from "./board-file-inputs.js";
import {
  downloadMachineFile,
  importMachineFile,
  machineFilename,
  previewMachineFile,
} from "./machine-files.js";
import { machineSkills } from "./machine-runner.js";
import { accepts, readMethod, runSkill, typeLabel } from "./engine.js";
import { releaseSource } from "./source.js";

const methods = new Map(machineSkills.map((skill) => [skill.id, skill]));
const portDragType = "application/x-brickbox-flow-port";
const identity = (artifact) => artifact.provenance?.["@id"] || artifact.id;
const method = (item) => methods.get(item.skillId);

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
  const fitting = (item, artifact) => accepts(method(item).inputs, artifact.type);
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
    if (!accepts(method(child).inputs, method(parent).output)) return false;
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
      machineSkills.some((skill) => accepts(skill.inputs, method(item).output))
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
    for (const file of candidates.filter((f) => fitting(item, f.artifact))) {
      list.append(
        button(file.name, () => {
          closeDialog();
          run(item, [file]);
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
    );
  }
  function sendFile(file) {
    const targets = bricks().filter((item) => !item.from && fitting(item, file.artifact));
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
  function send(file) {
    sendToFolder(file);
  }
  function preview(file) {
    const body = element("div", "nf-preview");
    if (file.run?.source) body.append(element("p", "", "Made from " + file.run.source + "."));
    body.append(previewMachineFile(file.artifact));
    const actions = element("div", "nf-preview-actions");
    actions.append(button("Send to folder", () => send(file)));
    for (const item of bricks().filter((item) => !item.from && fitting(item, file.artifact))) {
      const b = button("Use in " + method(item).label, () => {
        closeDialog();
        reveal?.(item.id);
        run(item, [file]);
      });
      b.disabled = locked.has(item.id);
      actions.append(b);
    }
    actions.append(
      button("Download file", async () => {
        try {
          await downloadMachineFile(file.artifact, file.name);
        } catch (error) {
          body.append(element("p", "nf-error", error.message));
        }
      }),
    );
    openDialog(file.name, body, actions);
  }
  function fileRow(file) {
    const row = element("div", "nf-file-row");
    const open = button("", () => preview(file), "nf-file");
    open.title = "Open " + file.name;
    open.setAttribute("aria-label", open.title);
    const filename = element("span", "");
    for (const part of file.name.split(/(?<=[._-])/)) {
      if (filename.hasChildNodes()) filename.append(document.createElement("wbr"));
      filename.append(part);
    }
    open.append(brickGlyph("text"), filename);
    open.draggable = true;
    open.dataset.fileId = identity(file.artifact);
    open.ondragstart = (event) => {
      event.stopPropagation();
      event.dataTransfer.setData(boardFileDragType, identity(file.artifact));
      event.dataTransfer.effectAllowed = "copy";
    };
    const fileAway = button("Send to folder", () => send(file), "nf-send-folder");
    fileAway.title = "Send " + file.name + " to folder";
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
    return [...found.values()].sort((a, b) => {
      const completed = (file) =>
        file.artifact.provenance?.["prov:wasGeneratedBy"]?.["prov:endedAtTime"] || "";
      return completed(a).localeCompare(completed(b));
    });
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
    card.stop.hidden = !locked.has(item.id);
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
        const row = fileRow(file);
        card.rows.set(key, row);
        card.files.prepend(row);
      }
    }
  }
  function setStatus(item, state, text, fraction) {
    const card = cards.get(item.id);
    if (!card) return;
    card.body.dataset.state = state;
    card.body.style.setProperty("--progress", Math.round(100 * (fraction || 0)) + "%");
    card.status.textContent = text || "";
  }
  async function run(start, inputs) {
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
    let made = 0;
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
    async function execute(item, input, source, lineage) {
      if (!isCurrent(item)) return;
      if (!fitting(item, input))
        throw Error(
          method(item).label +
            " needs " +
            method(item).inputs.map(typeLabel).join(" or ").toLowerCase() +
            ".",
        );
      const { save, next } = graph.get(item.id);
      setStatus(item, "working", "Working…", 0);
      try {
        const artifact = await runSkill(item.skillId, input, {
          signal,
          onProgress(fraction, message) {
            if (isCurrent(item)) setStatus(item, "working", message || "Working…", fraction);
          },
        });
        if (!isCurrent(item)) return;
        const path = [...lineage, artifact.provenance];
        if (save) {
          item.outputs.push({
            name: uniqueName(
              machineFilename(artifact, source.name),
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
            await execute(child, artifact, source, path);
          } catch (error) {
            if (!signal.aborted) errors.push(error.message);
          }
        }
      } catch (error) {
        if (!signal.aborted) setStatus(item, "error", "Check file");
        throw error;
      }
    }
    try {
      for (const given of inputs) {
        if (!isCurrent(start)) break;
        let temp;
        try {
          const source = given.artifact
            ? given
            : { name: given.name, artifact: (temp = await importMachineFile(given)) };
          await execute(start, source.artifact, source, []);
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
        signal.aborted ? "Stopped." : made + (made === 1 ? " file ready." : " files ready."),
      );
  }
  function bindInputDrop(control, item) {
    const eligible = (dt) => dt.types.includes(boardFileDragType) || dt.types.includes("Files");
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
    control.ondrop = (event) => {
      control.classList.remove("nf-over");
      if (!eligible(event.dataTransfer)) return;
      event.stopPropagation();
      event.preventDefault();
      const key = event.dataTransfer.getData(boardFileDragType);
      if (!key) {
        run(item, Array.from(event.dataTransfer.files));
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
      if (found.length === 1) run(item, found);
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
    const inlet = button("Drop or choose a file", () => choose(item), "nf-inlet");
    inlet.prepend(brickGlyph("text"));
    const body = element("div", "nf-face");
    body.dataset.boardOpen = "";
    body.dataset.family = method(item).family;
    body.dataset.skill = item.skillId;
    body.append(
      brickGlyph(item.skillId),
      element("strong", "nf-title", method(item).label),
      element("span", "nf-tool", method(item).tool),
    );
    const status = element("span", "nf-status");
    status.setAttribute("role", "status");
    body.append(status);
    const stop = button("Stop", () => locked.get(item.id)?.abort(), "nf-stop");
    body.append(stop);
    const keepLabel = element("label", "nf-keep");
    keepLabel.dataset.boardControl = "";
    const keep = element("input");
    keep.type = "checkbox";
    keep.onchange = () => {
      item.keep = keep.checked;
      change();
    };
    keepLabel.append(keep, item.skillId === "audio" ? "Keep audio file" : "Keep this file");
    const tray = element("section", "nf-tray");
    tray.setAttribute("aria-label", "Output tray");
    const trayHeading = element("strong", "nf-tray-heading", "Output tray");
    const empty = element("p", "nf-empty", "Finished files land here.");
    const list = element("div", "nf-files");
    list.dataset.boardControl = "";
    tray.append(trayHeading, empty, list);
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
