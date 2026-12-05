import { readMethod, typeLabel } from "./engine.js";
import { loadSampleRecording } from "./source.js";
import {
  importMachineFile,
  machineFilename,
  downloadMachineFile,
  previewMachineFile,
  openMachineFiles,
} from "./machine-files.js";
import {
  starterMachines,
  machineSkills,
  nextSkills,
  validateMachine,
  acceptsFile,
  entryIndex,
  runMachine,
} from "./machine-runner.js";

const $ = (selector) => document.querySelector(selector);
const skillById = new Map(machineSkills.map((skill) => [skill.id, skill]));
const fileDragType = "application/x-brickbox-machine-file";
const newMachine = "new-machine";
const state = {
  machines: structuredClone(starterMachines),
  machineId: starterMachines[0].id,
  folders: [{ id: "interviews", name: "My interviews" }],
  folderId: "interviews",
  files: [],
};
let storage;
let working;
let savePending;
const selected = () => state.machines.find((item) => item.id === state.machineId);
const folder = () => state.folders.find((item) => item.id === state.folderId);
const byId = (id) => state.files.find((item) => item.artifact.id === id);
const inFolder = () => state.files.filter((item) => item.folderId === state.folderId);
const inTray = () => state.files.filter((item) => !item.folderId);
const modal = $("#machine-dialog");

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function icon(id) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS(svg.namespaceURI, "use");
  use.setAttribute("href", "#i-" + id);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "icon");
  svg.append(use);
  return svg;
}
function button(label, fn, cls = "button") {
  const node = el("button", label, cls);
  node.type = "button";
  node.onclick = fn;
  return node;
}
function notice(text, error = false) {
  $("#notice").textContent = text;
  $("#notice").classList.toggle("error", error);
}
function report(error) {
  notice(error.message || "That file could not be opened.", true);
}
function storageWarning(message) {
  let warning = $("#storage-warning");
  if (!warning) {
    warning = el("p", "", "storage-warning");
    warning.id = "storage-warning";
    warning.setAttribute("role", "alert");
    $("#folder").append(warning);
  }
  warning.textContent = message;
}
function save() {
  if (!storage) return;
  // Serialize writes so an earlier, slower snapshot cannot replace a newer one.
  savePending = (savePending || Promise.resolve())
    .then(() => storage.write(state))
    .then(() => $("#storage-warning")?.remove())
    .catch((error) => {
      storageWarning(
        error.message?.includes("another tab")
          ? error.message
          : "This browser could not save your latest changes. Download the files you want to keep.",
      );
    });
}
function openDialog(title, ...children) {
  $("#dialog-title").textContent = title;
  $("#dialog-body").replaceChildren(...children);
  if (!modal.open) modal.showModal();
}
$("#dialog-close").onclick = () => modal.close();
modal.addEventListener("close", () => {
  if (!modal.open) $("#dialog-body").replaceChildren();
});

function fillSelect(select, items, value) {
  select.replaceChildren(...items.map((item) => new Option(item.name, item.id)));
  select.value = value;
}
function fileIcon(type) {
  const term = type.split("#").pop();
  return (
    {
      InterviewVideo: "recording",
      AudioRecording: "audio",
      AudioSamples: "audio",
      PitchTrack: "pitch",
      VideoFrames: "frames",
      InterviewTranscript: "text",
      QuestionNotes: "questions",
      SpeakerTurns: "turns",
      PoseTrack: "movement",
    }[term] || "text"
  );
}
// Offer the browser a break between a recording name and its result suffix.
function wrapFilename(node, name) {
  const segments = name.split(".");
  if (segments.length < 3) {
    node.textContent = name;
    return;
  }
  const extension = segments.pop();
  node.replaceChildren();
  for (const part of segments.slice(0, -1)) node.append(part + ".", el("wbr"));
  node.append(segments.at(-1) + "." + extension);
}
function fileTile(item) {
  const tile = el("article", "", "file-tile");
  tile.dataset.fileId = item.artifact.id;
  tile.draggable = true;
  const open = button("", () => inspect(item), "file-open");
  const thumb = el("span", "", "file-thumb");
  if (item.artifact.value.poster) {
    const img = el("img");
    img.src = item.artifact.value.poster;
    img.alt = "";
    img.draggable = false;
    thumb.append(img);
  } else thumb.append(icon(fileIcon(item.artifact.type)));
  const line = el("span", "", "file-copy");
  const duration = item.artifact.value.duration;
  const detail = Number.isFinite(duration) ? " · " + Math.round(duration) + " sec" : "";
  const kind = item.artifact.type.split("#").pop();
  const description =
    { AudioSamples: "Audio", InterviewTranscript: "Transcript", PitchTrack: "Voice pitch" }[kind] ||
    typeLabel(item.artifact.type);
  const title = el("strong", "", "file-name");
  wrapFilename(title, item.name);
  line.append(title, el("small", description + detail, "file-meta"));
  open.append(thumb, line);
  tile.append(open);
  tile.addEventListener("dragstart", (event) => {
    event.dataTransfer.setData(fileDragType, item.artifact.id);
    event.dataTransfer.effectAllowed = "copyMove";
  });
  return tile;
}
function renderFileList(container, files) {
  const tiles = new Map(Array.from(container.children, (node) => [node.dataset.fileId, node]));
  let previous = null;
  for (const item of files) {
    const id = item.artifact.id;
    const tile = tiles.get(id) || fileTile(item);
    const position = previous ? previous.nextElementSibling : container.firstElementChild;
    if (tile !== position) container.insertBefore(tile, position);
    previous = tile;
    tiles.delete(id);
  }
  for (const obsolete of tiles.values()) obsolete.remove();
}
function drawFiles() {
  const local = inFolder(),
    results = inTray();
  renderFileList($("#folder-files"), local);
  if (!local.length)
    $("#folder-files").append(
      el("p", "Drop files here to keep them in this folder.", "empty-hint"),
    );
  renderFileList($("#tray-files"), results);
  $("#tray-empty").hidden = results.length > 0;
}
function putAway(item, destination = folder()) {
  item.folderId = destination.id;
  drawFiles();
  save();
  notice(item.name + " is in " + destination.name + ".");
}
function inspect(item) {
  const sections = [];
  if (item.run) {
    sections.push(el("p", "Made from " + item.run.source + " with “" + item.run.machine + "”."));
    if (item.run.steps) {
      const details = el("details");
      const list = el("ol");
      for (const title of item.run.steps) list.append(el("li", title));
      details.append(el("summary", "Bricks used"), list);
      sections.push(details);
    }
  }
  sections.push(previewMachineFile(item.artifact));
  const actions = el("div", "", "dialog-actions");
  if (!item.folderId)
    actions.append(
      button(
        "Keep in " + folder().name,
        () => {
          putAway(item);
          modal.close();
          $("#folder-files")
            .querySelector('[data-file-id="' + CSS.escape(item.artifact.id) + '"] .file-open')
            ?.focus();
        },
        "button primary",
      ),
    );
  actions.append(
    button("Download file", () =>
      downloadMachineFile(item.artifact, item.name).catch((error) => {
        actions.after(el("p", error.message));
      }),
    ),
  );
  if (!working && acceptsFile(selected(), item.artifact)) {
    actions.append(
      button("Use in " + selected().name, () => {
        modal.close();
        processFiles([item]);
      }),
    );
  }
  if (!item.folderId)
    actions.append(
      button("Discard result", () => {
        openDialog(
          "Discard " + item.name + "?",
          el("p", "This removes the file from the output tray."),
          button("Keep result", () => inspect(item)),
          button("Discard", () => {
            state.files = state.files.filter((file) => file !== item);
            drawFiles();
            save();
            modal.close();
            notice("Result discarded.");
          }),
        );
      }),
    );
  openDialog(item.name, ...sections, actions);
  wrapFilename($("#dialog-title"), item.name);
}
function intermediateLabel(type) {
  return (
    { AudioSamples: "Keep the audio file", SpeakerTurns: "Keep the speaker turns" }[
      type.split("#").pop()
    ] || "Keep this file too"
  );
}
function drawSteps() {
  $("#steps").replaceChildren(
    ...selected().steps.map((step, index, steps) => {
      const skill = skillById.get(step.skillId);
      const li = el("li", "", "step");
      li.dataset.kind = skill.id;
      li.dataset.color = skill.color;
      const brick = button("", () => showMethod(skill), "brick");
      const text = el("span");
      text.append(el("strong", skill.label), el("small", skill.tool));
      brick.append(icon(skill.id), text);
      li.append(brick);
      prepareDrop(li, (files) => receive(files, index));
      if (index !== steps.length - 1) {
        const label = el("label", "", "keep");
        const check = el("input");
        check.type = "checkbox";
        check.checked = step.keep;
        check.disabled = Boolean(working);
        check.onchange = () => {
          step.keep = check.checked;
          save();
        };
        label.append(check, intermediateLabel(skill.output));
        li.append(label);
      }
      return li;
    }),
  );
}
function draw() {
  fillSelect(
    $("#machine-select"),
    [...state.machines, { id: newMachine, name: "+ Build a machine" }],
    state.machineId,
  );
  $("#machine-name").textContent = selected().name;
  fillSelect($("#folder-select"), state.folders, state.folderId);
  drawSteps();
  drawFiles();
}
async function showMethod(skill) {
  const body = el("div");
  body.append(
    el("p", skill.tool),
    el("p", skill.description),
    el(
      "p",
      "Takes " +
        skill.inputs.map(typeLabel).join(" or ").toLowerCase() +
        ". Makes " +
        typeLabel(skill.output).toLowerCase() +
        ".",
    ),
  );
  openDialog(skill.label, body);
  try {
    const details = el("details");
    details.append(el("summary", "How this brick works"));
    const method = await readMethod(skill.id);
    for (const claim of method.claims) {
      const p = el("p", claim.text);
      if (claim.href) {
        const link = el("a", " Source");
        link.href = claim.href;
        p.append(link);
      }
      details.append(p);
    }
    body.append(details);
  } catch (error) {
    body.append(el("p", error.message));
  }
}
function editRecipe(create = false) {
  const draft = create
    ? { id: crypto.randomUUID(), name: "", steps: [] }
    : structuredClone(selected());
  const form = el("form");
  const field = el("label", "Machine name");
  const name = el("input");
  name.required = true;
  name.maxLength = 100;
  name.value = draft.name;
  field.append(name);
  form.append(field);
  const chain = el("div", "", "recipe-chain"),
    add = el("select");
  const addLabel = el("label", "Add a brick");
  addLabel.append(add);
  const error = el("p");
  error.setAttribute("role", "alert");
  const done = el("button", "Save machine", "button primary");
  done.type = "submit";
  function update() {
    chain.replaceChildren(
      ...draft.steps.map((step, index) => {
        const row = el("div", "", "recipe-step");
        row.append(el("strong", skillById.get(step.skillId).label));
        if (index === draft.steps.length - 1)
          row.append(
            button("Remove last brick", () => {
              draft.steps.pop();
              update();
            }),
          );
        return row;
      }),
    );
    const choices = nextSkills(draft.steps);
    add.replaceChildren(
      new Option(choices.length ? "Choose a brick…" : "This brick finishes the chain", ""),
      ...choices.map((skill) => new Option(skill.label, skill.id)),
    );
    add.disabled = !choices.length;
  }
  add.onchange = () => {
    if (add.value) draft.steps.push({ skillId: add.value, keep: false });
    update();
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    draft.name = name.value.trim();
    try {
      validateMachine(draft);
    } catch (failure) {
      error.textContent = failure.message;
      return;
    }
    if (create) state.machines.push(draft);
    else state.machines[state.machines.findIndex((machine) => machine.id === draft.id)] = draft;
    state.machineId = draft.id;
    modal.close();
    draw();
    save();
    notice("Machine saved.");
  };
  form.append(chain, addLabel, error, done);
  update();
  openDialog(create ? "Build a machine" : "Edit machine", form);
}
function chooseFile(index) {
  if (working) return;
  const compatible = (item) => acceptsFile(selected(), item.artifact, index);
  const files = [...inFolder(), ...inTray()].filter(compatible);
  const list = el("div", "", "picker-files");
  for (const item of files) {
    const pick = button(item.name, () => {
      modal.close();
      processFiles([item], index);
    });
    list.append(pick);
  }
  if (!files.length) list.append(el("p", "Choose a file from your device for this machine."));
  const input = el("input");
  input.type = "file";
  input.multiple = true;
  input.hidden = true;
  input.onchange = () => {
    const chosen = Array.from(input.files);
    if (chosen.length) {
      modal.close();
      processFiles(chosen, index);
    }
  };
  openDialog(
    "Choose a file for " + selected().name,
    list,
    input,
    button("Choose from device", () => input.click(), "button primary"),
  );
}
function newFolder() {
  const form = el("form"),
    label = el("label", "Folder name"),
    name = el("input");
  name.required = true;
  name.maxLength = 100;
  const submit = el("button", "Create folder", "button primary");
  submit.type = "submit";
  label.append(name);
  form.append(label, submit);
  form.onsubmit = (event) => {
    event.preventDefault();
    if (!name.value.trim()) {
      name.setCustomValidity("Give the folder a name.");
      name.reportValidity();
      return;
    }
    const created = { id: crypto.randomUUID(), name: name.value.trim() };
    state.folders.push(created);
    state.folderId = created.id;
    modal.close();
    fillSelect($("#folder-select"), state.folders, created.id);
    drawFiles();
    save();
  };
  name.oninput = () => name.setCustomValidity("");
  openDialog("New folder", form);
}
function prepareDrop(target, callback) {
  const handles = (event) =>
    [...event.dataTransfer.types].some((type) => type === fileDragType || type === "Files");
  target.addEventListener("dragover", (event) => {
    if (!handles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    target.classList.add("drag-over");
  });
  target.addEventListener("dragleave", (event) => {
    if (!target.contains(event.relatedTarget)) target.classList.remove("drag-over");
  });
  target.addEventListener("drop", (event) => {
    target.classList.remove("drag-over");
    if (!handles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    const internal = event.dataTransfer.getData(fileDragType);
    const files = internal
      ? [byId(internal)].filter(Boolean)
      : Array.from(event.dataTransfer.files);
    if (files.length) callback(files);
  });
}
function receive(files, index) {
  if (working) {
    notice("A file is going through this machine. Wait for it or choose Stop.");
    return;
  }
  processFiles(files, index);
}
async function resolveFile(file) {
  if (file.artifact) return file;
  const artifact = await importMachineFile(file);
  return { artifact, name: file.name };
}
async function addToFolder(files) {
  const destination = folder();
  const errors = [];
  let count = 0;
  for (const file of files) {
    try {
      const item = await resolveFile(file);
      if (item.folderId === destination.id) continue;
      if (!byId(item.artifact.id)) state.files.push(item);
      item.folderId = destination.id;
      count++;
    } catch (error) {
      errors.push(file.name + " — " + error.message);
    }
  }
  drawFiles();
  save();
  if (errors.length) notice(errors.join(" "), true);
  else if (count)
    notice((count === 1 ? "File added to " : count + " files added to ") + destination.name + ".");
}
function resultName(artifact, sourceName) {
  const name = machineFilename(artifact, sourceName);
  const used = new Set(state.files.map((item) => item.name));
  const split = name.lastIndexOf(".");
  const base = split > 0 ? name.slice(0, split) : name;
  const extension = split > 0 ? name.slice(split) : "";
  let candidate = name;
  let number = 1;
  while (used.has(candidate)) candidate = base + " (" + ++number + ")" + extension;
  return candidate;
}
function setBusy(on) {
  $("#cancel-run").hidden = !on;
  $("#machine-select").disabled = on;
  $("#edit-machine").disabled = on;
  $("#drop-file").disabled = on;
  for (const check of $("#steps").querySelectorAll("input")) check.disabled = on;
}
function markProgress(index, stateName, fraction) {
  const node = $("#steps").children[index];
  node.dataset.state = stateName;
  node.style.setProperty("--progress", Math.round(100 * (fraction || 0)) + "%");
  const brick = node.querySelector(".brick");
  brick.setAttribute("aria-label", skillById.get(node.dataset.kind).label + " · " + stateName);
}
async function processFiles(files, startIndex) {
  if (working || !files.length) return;
  const controller = new AbortController();
  working = controller;
  const machine = structuredClone(selected());
  let made = 0;
  const errors = [];
  setBusy(true);
  try {
    for (const [fileIndex, file] of files.entries()) {
      if (controller.signal.aborted) break;
      drawSteps();
      let activeIndex, temporaryURL;
      try {
        notice("Opening " + file.name + "…");
        const item = await resolveFile(file);
        if (!file.artifact && item.artifact.value.url?.startsWith("blob:"))
          temporaryURL = item.artifact.value.url;
        const first = startIndex ?? entryIndex(machine, item.artifact);
        await runMachine(machine, item.artifact, {
          startIndex: first,
          signal: controller.signal,
          onProgress({ index, fraction, message }) {
            if (activeIndex != null && activeIndex !== index) markProgress(activeIndex, "done", 1);
            activeIndex = index;
            markProgress(index, "working", fraction);
            const position = files.length > 1 ? fileIndex + 1 + " of " + files.length + " · " : "";
            notice(
              position +
                item.name +
                " · " +
                (message || skillById.get(machine.steps[index].skillId).label),
            );
          },
          onOutput({ artifact, index, lineage }) {
            state.files.unshift({
              artifact,
              name: resultName(artifact, item.name),
              machineId: machine.id,
              folderId: null,
              run: {
                source: item.name,
                sourceId: item.artifact.provenance?.["@id"] || item.artifact.id,
                steps: machine.steps
                  .slice(first, index + 1)
                  .map((step) => skillById.get(step.skillId).label),
                machine: machine.name,
                lineage,
              },
            });
            made++;
            drawFiles();
            save();
            const tile = $("#tray-files").firstElementChild;
            tile.classList.add("just-made");
            tile.addEventListener("animationend", () => tile.classList.remove("just-made"), {
              once: true,
            });
          },
        });
        if (activeIndex != null) markProgress(activeIndex, "done", 1);
      } catch (error) {
        if (activeIndex != null)
          markProgress(activeIndex, controller.signal.aborted ? "stopped" : "failed", 0);
        if (!controller.signal.aborted) errors.push(file.name + " — " + error.message);
      } finally {
        if (temporaryURL) URL.revokeObjectURL(temporaryURL);
      }
    }
  } finally {
    working = null;
    setBusy(false);
  }
  const collected = made
    ? made + (made === 1 ? " file is" : " files are") + " ready in the output tray."
    : "";
  if (controller.signal.aborted) notice("Stopped. " + collected);
  else if (errors.length) notice([collected, ...errors].filter(Boolean).join(" "), true);
  else notice(collected);
}
$("#folder-select").onchange = (event) => {
  state.folderId = event.target.value;
  drawFiles();
  save();
};
$("#new-folder").onclick = newFolder;
$("#add-files").onclick = () => $("#import-files").click();
$("#import-files").onchange = (event) => {
  addToFolder(Array.from(event.target.files));
  event.target.value = "";
};
$("#machine-select").onchange = (event) => {
  if (event.target.value === newMachine) {
    event.target.value = state.machineId;
    editRecipe(true);
  } else {
    state.machineId = event.target.value;
    draw();
    save();
    notice("");
  }
};
$("#edit-machine").onclick = () => editRecipe();
$("#cancel-run").onclick = () => working?.abort();
$("#drop-file").onclick = () => chooseFile();
prepareDrop($("#drop-file"), (files) => receive(files));
prepareDrop($("#folder"), addToFolder);
document.addEventListener("dragend", () =>
  document.querySelectorAll(".drag-over").forEach((el) => el.classList.remove("drag-over")),
);
for (const name of ["dragover", "drop"])
  document.addEventListener(name, (event) => {
    if ([...event.dataTransfer.types].includes("Files")) event.preventDefault();
  });

async function start() {
  const surface = $("#machine").closest("main") || $("#machine");
  surface.inert = true;
  try {
    const database = await openMachineFiles();
    const saved = await database.read();
    storage = database;
    if (saved) {
      Object.assign(state, saved);
      draw();
      surface.inert = false;
      return;
    }
  } catch {
    storageWarning("Browser storage is unavailable. Download your files before leaving.");
  }
  try {
    const sample = await loadSampleRecording();
    state.files.push({ artifact: sample, name: sample.value.name, folderId: state.folderId });
    save();
  } catch {
    notice("The sample could not load. Add a recording from your device.", true);
  } finally {
    draw();
    surface.inert = false;
  }
}
start().catch(report);
