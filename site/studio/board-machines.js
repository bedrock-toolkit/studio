import { createMachineEditor } from "./machine-editor.js";
import { brickGlyph } from "./board-flows.js";
import { boardFileDragType, boardMachineFiles } from "./board-machine-inputs.js";
import {
  downloadMachineFile,
  importMachineFile,
  machineFilename,
  previewMachineFile,
} from "./machine-files.js";
import { acceptsFile, entryIndex, machineSkills, runMachine } from "./machine-runner.js";
import { readMethod, typeLabel } from "./engine.js";
import { releaseSource } from "./source.js";

const methods = new Map(machineSkills.map((skill) => [skill.id, skill]));
const identity = (artifact) => artifact.provenance?.["@id"] || artifact.id;

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}
function action(text, handler, className = "button") {
  const button = node("button", className, text);
  button.type = "button";
  button.dataset.boardControl = "";
  button.onclick = handler;
  return button;
}
function fileIcon(type) {
  return (
    {
      AudioSamples: "audio",
      InterviewTranscript: "text",
      PitchTrack: "pitch",
      VideoFrames: "frames",
      PoseTrack: "movement",
      SpeakerTurns: "turns",
      QuestionNotes: "questions",
    }[type.split("#").at(-1)] || "text"
  );
}
function uniqueName(name, outputs) {
  const existing = new Set(outputs.map((output) => output.name));
  const split = name.lastIndexOf(".");
  const base = split > 0 ? name.slice(0, split) : name;
  const extension = split > 0 ? name.slice(split) : "";
  let candidate = name;
  for (let count = 2; existing.has(candidate); count++)
    candidate = base + " (" + count + ")" + extension;
  return candidate;
}
function eligible(event) {
  const types = Array.from(event.dataTransfer?.types || []);
  return types.includes(boardFileDragType) || types.includes("Files");
}

export function createBoardMachines({ study, openDialog, closeDialog, announce, reveal }) {
  const cards = new Map();

  function choose(item, startIndex, candidates = boardMachineFiles(study)) {
    const card = cards.get(item.id);
    if (!card || card.run) return;
    const available = candidates.filter((file) =>
      acceptsFile(item.recipe, file.artifact, startIndex),
    );
    const list = node("div", "bm-choices");
    const groups = new Map();
    for (const file of available) {
      if (!groups.has(file.group)) groups.set(file.group, []);
      groups.get(file.group).push(file);
    }
    for (const [group, files] of groups) {
      if (group) list.append(node("strong", "bm-group", group));
      for (const file of files)
        list.append(
          action(file.name, () => {
            closeDialog();
            run(item, [file], startIndex);
          }),
        );
    }
    if (!available.length)
      list.append(node("p", "", "Choose a file from your device for this machine."));
    const input = node("input");
    input.type = "file";
    input.multiple = true;
    input.hidden = true;
    input.onchange = () => {
      const files = Array.from(input.files);
      if (files.length) {
        closeDialog();
        run(item, files, startIndex);
      }
    };
    openDialog(
      "Choose a file for " + item.recipe.name,
      list,
      input,
      action("Choose from device", () => input.click()),
    );
  }

  function inspect(item, file) {
    const details = node("div", "bm-details");
    if (file.run?.source)
      details.append(
        node("p", "", "Made from " + file.run.source + " with “" + file.run.machine + "”."),
      );
    details.append(previewMachineFile(file.artifact));
    const actions = node("div", "bm-file-actions");
    for (const receiver of study.board.items) {
      if (
        receiver.kind !== "machine" ||
        receiver === item ||
        !acceptsFile(receiver.recipe, file.artifact)
      )
        continue;
      const send = action("Send to " + receiver.recipe.name, () => {
        closeDialog();
        reveal?.(receiver.id);
        run(receiver, [file]);
      });
      send.disabled = Boolean(cards.get(receiver.id)?.run);
      actions.append(send);
    }
    actions.append(
      action("Download file", async () => {
        try {
          await downloadMachineFile(file.artifact, file.name);
        } catch (error) {
          announce(error.message);
          details.append(node("p", "bm-error", error.message));
        }
      }),
    );
    details.append(actions);
    openDialog(file.name, details);
  }

  function makeFileTile(item, file) {
    const tile = action("", () => inspect(item, file), "bm-file");
    tile.draggable = true;
    tile.dataset.fileId = identity(file.artifact);
    tile.setAttribute("aria-label", "Open " + file.name);
    tile.title = file.name;
    tile.append(brickGlyph(fileIcon(file.artifact.type)), node("span", "", file.name));
    tile.addEventListener("dragstart", (event) => {
      event.stopPropagation();
      event.dataTransfer.setData(boardFileDragType, identity(file.artifact));
      event.dataTransfer.effectAllowed = "copy";
    });
    return tile;
  }

  function renderOutputs(card) {
    const { item, files } = card;
    const last = item.outputs.length;
    const newest = item.outputs.at(-1)?.artifact.id;
    if (card.count === last && card.newest === newest) return;
    card.count = last;
    card.newest = newest;
    const entries = [...item.outputs].reverse();
    const previousTiles = new Map(
      Array.from(files.children, (tile) => [tile.dataset.fileId, tile]),
    );
    let previous = null;
    for (const file of entries) {
      const key = identity(file.artifact);
      const tile = previousTiles.get(key) || makeFileTile(item, file);
      const position = previous ? previous.nextElementSibling : files.firstElementChild;
      if (position !== tile) files.insertBefore(tile, position);
      previous = tile;
      previousTiles.delete(key);
    }
    for (const obsolete of previousTiles.values()) obsolete.remove();
    card.countLabel.textContent = last ? String(last) : "";
    card.empty.hidden = entries.length > 0;
    card.root.dataset.outputs = entries.length ? "ready" : "empty";
  }
  function showMethod(method) {
    const body = node("div", "bm-details");
    body.append(node("p", "", method.tool), node("p", "", method.description));
    openDialog(method.label, body);
    readMethod(method.id)
      .then((result) => {
        const details = node("details");
        details.append(node("summary", "", "How this brick works"));
        for (const claim of result.claims) {
          const p = node("p", "", claim.text);
          if (claim.href) {
            const a = node("a", "", " Source");
            a.href = claim.href;
            p.append(a);
          }
          details.append(p);
        }
        body.append(details);
      })
      .catch((error) => body.append(node("p", "", error.message)));
  }

  function setStatus(card, text, failed = false) {
    card.status.textContent = text;
    card.status.hidden = !text;
    card.status.classList.toggle("bm-error", failed);
  }
  function bindDrop(element, item, startIndex) {
    element.addEventListener("dragover", (event) => {
      if (!eligible(event)) return;
      event.stopPropagation();
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      element.classList.add("bm-over");
    });
    element.addEventListener("dragleave", (event) => {
      if (!element.contains(event.relatedTarget)) element.classList.remove("bm-over");
    });
    element.addEventListener("drop", (event) => {
      element.classList.remove("bm-over");
      if (!eligible(event)) return;
      event.stopPropagation();
      event.preventDefault();
      const card = cards.get(item.id);
      if (!card) return;
      card.root.querySelectorAll(".bm-over").forEach((over) => over.classList.remove("bm-over"));
      card.root.classList.remove("bm-over");
      const id = event.dataTransfer.getData(boardFileDragType);
      let inputs = Array.from(event.dataTransfer.files);
      if (id) {
        let keys = [id];
        if (id.startsWith("[")) {
          try {
            const decoded = JSON.parse(id);
            if (Array.isArray(decoded)) keys = decoded;
          } catch {
            /* An unrecognised drag points to no matching file. */
          }
        }
        inputs = boardMachineFiles(study).filter((file) => keys.includes(file.key));
        if (inputs.length > 1) {
          const compatible = inputs.filter((file) =>
            acceptsFile(item.recipe, file.artifact, startIndex),
          );
          if (compatible.length > 1) {
            choose(item, startIndex, compatible);
            return;
          }
          if (compatible.length === 1) inputs = compatible;
          else {
            setStatus(card, "This machine cannot use the files in that pile.", true);
            return;
          }
        }
      }
      if (!inputs.length) {
        setStatus(card, "That file is no longer on this board.", true);
        return;
      }
      run(item, inputs, startIndex);
    });
  }

  function renderSteps(card) {
    const { item } = card;
    const stamp = JSON.stringify(item.recipe);
    if (card.stamp === stamp) return;
    card.stamp = stamp;
    card.title.textContent = item.recipe.name;
    card.root.setAttribute("aria-label", item.recipe.name);
    card.steps.replaceChildren();
    for (const [index, step] of item.recipe.steps.entries()) {
      const method = methods.get(step.skillId);
      const brick = node("li", "bm-step");
      brick.dataset.kind = method.id;
      const face = action("", () => showMethod(method), "bm-brick");
      face.append(
        brickGlyph(method.id),
        node("strong", "", method.label),
        node("small", "", method.tool),
      );
      face.append(node("span", "bm-skip", "Skipped"));
      brick.append(face);
      if (index < item.recipe.steps.length - 1) {
        const keep = node("label", "bm-keep");
        keep.dataset.boardControl = "";
        const checkbox = node("input");
        checkbox.type = "checkbox";
        checkbox.checked = step.keep;
        checkbox.disabled = Boolean(card.run);
        checkbox.onchange = () => {
          step.keep = checkbox.checked;
          card.stamp = JSON.stringify(item.recipe);
          study.touch();
        };
        keep.append(checkbox, method.id === "audio" ? "Keep audio file" : "Keep this file");
        brick.append(keep);
      }
      bindDrop(brick, item, index);
      card.steps.append(brick);
    }
  }

  function busyState(card, busy) {
    card.stop.hidden = !busy;
    card.edit.disabled = busy;
    card.inlet.setAttribute("aria-disabled", String(busy));
    for (const check of card.steps.querySelectorAll("input")) check.disabled = busy;
  }
  async function run(item, files, startIndex) {
    const card = cards.get(item.id);
    if (!card) return;
    if (card.run) {
      announce(item.recipe.name + " is already working.");
      return;
    }
    const controller = new AbortController();
    card.run = controller;
    const recipe = structuredClone(item.recipe);
    const board = study.board;
    const current = () =>
      cards.get(item.id) === card && board === study.board && board.items.includes(item);
    const problems = [];
    let made = 0;
    if (!Array.isArray(files)) files = [files];
    busyState(card, true);
    for (const source of files) {
      if (!current() || controller.signal.aborted) break;
      let temporary, activeIndex;
      for (const step of card.steps.children) delete step.dataset.state;
      try {
        setStatus(card, "Opening " + source.name + "…");
        const artifact = source.artifact || (temporary = await importMachineFile(source));
        if (!current()) break;
        const first = startIndex ?? entryIndex(recipe, artifact);
        if (acceptsFile(recipe, artifact, first)) {
          for (let index = 0; index < first; index++)
            card.steps.children[index].dataset.state = "skipped";
        }
        await runMachine(recipe, artifact, {
          startIndex: first,
          signal: controller.signal,
          onProgress({ index, fraction, message }) {
            if (!current()) return;
            if (activeIndex != null && activeIndex !== index)
              card.steps.children[activeIndex].dataset.state = "done";
            activeIndex = index;
            const step = card.steps.children[index];
            step.dataset.state = "working";
            step.style.setProperty("--progress", Math.round(100 * (fraction || 0)) + "%");
            setStatus(card, message || methods.get(recipe.steps[index].skillId).label);
          },
          onOutput({ artifact: result, index, lineage }) {
            if (!current()) {
              controller.abort();
              return;
            }
            const name = uniqueName(machineFilename(result, source.name), item.outputs);
            item.outputs.push({
              name,
              artifact: result,
              run: {
                source: source.name,
                sourceId: identity(artifact),
                machine: recipe.name,
                steps: recipe.steps
                  .slice(first, index + 1)
                  .map((s) => methods.get(s.skillId).label),
                lineage,
              },
            });
            made++;
            renderOutputs(card);
            study.touch();
          },
        });
        if (current() && activeIndex != null)
          card.steps.children[activeIndex].dataset.state = "done";
      } catch (error) {
        if (current() && activeIndex != null)
          card.steps.children[activeIndex].dataset.state = "stopped";
        if (!controller.signal.aborted) problems.push(source.name + " — " + error.message);
      } finally {
        if (temporary) releaseSource(temporary);
      }
    }
    if (!current()) return;
    card.run = null;
    busyState(card, false);
    if (problems.length) setStatus(card, problems.join(" "), true);
    else if (controller.signal.aborted) setStatus(card, "Stopped.");
    else {
      setStatus(card, "");
      announce(made + (made === 1 ? " file is" : " files are") + " ready in " + recipe.name + ".");
    }
  }

  function mount(host, item) {
    remove(item.id);
    const root = node("section", "bm-card");
    root.setAttribute("aria-label", item.recipe.name);
    root.dataset.machineId = item.id;
    const title = node("h3", "bm-title", item.recipe.name);
    const header = node("header", "bm-head");
    const edit = action(
      "",
      () => {
        const current = cards.get(item.id);
        if (!current || current.run) return;
        const form = createMachineEditor(item.recipe, {
          onSave(recipe) {
            if (current !== cards.get(item.id) || !study.board.items.includes(item)) {
              closeDialog();
              announce("That machine is no longer on the board.");
              return;
            }
            item.recipe = recipe;
            closeDialog();
            refresh(item);
            study.touch();
          },
        });
        openDialog("Edit bricks", form);
      },
      "bm-edit",
    );
    edit.title = "Edit bricks";
    edit.setAttribute("aria-label", "Edit bricks");
    edit.textContent = "Edit";
    header.append(brickGlyph("build"), title, edit);
    const inlet = action("", () => choose(item), "bm-inlet");
    inlet.append(brickGlyph("recording"), node("span", "", "Drop or choose a file"));
    inlet.setAttribute("aria-haspopup", "dialog");
    const steps = node("ol", "bm-steps");
    steps.setAttribute("aria-label", "Bricks");
    const status = node("p", "bm-status");
    status.setAttribute("role", "status");
    status.hidden = true;
    const stop = action("Stop", () => cards.get(item.id)?.run?.abort(), "bm-stop");
    stop.hidden = true;
    const activity = node("div", "bm-activity");
    activity.append(status, stop);
    const tray = node("section", "bm-tray");
    tray.setAttribute("aria-label", "Output tray");
    const heading = node("div", "bm-tray-head");
    heading.append(node("h4", "", "Output tray"));
    const countLabel = node("span", "bm-file-count");
    heading.append(countLabel);
    const files = node("div", "bm-files");
    files.dataset.boardControl = "";
    const empty = node("p", "bm-empty", "Finished files land here.");
    tray.append(heading, empty, files);
    root.append(header, inlet, steps, activity, tray);
    const card = { root, title, inlet, steps, status, stop, edit, countLabel, files, empty, item };
    cards.set(item.id, card);
    host.append(root);
    bindDrop(root, item);
    renderSteps(card);
    renderOutputs(card);
    return () => {
      if (cards.get(item.id) === card) remove(item.id);
    };
  }
  function refresh(item) {
    const card = cards.get(item.id);
    if (!card) return;
    renderSteps(card);
    renderOutputs(card);
  }
  function remove(id) {
    const card = cards.get(id);
    card?.run?.abort();
    card?.root.remove();
    cards.delete(id);
  }
  return {
    mount,
    refresh,
    remove,
    dispose: () => [...cards.keys()].forEach(remove),
    choose,
    inspect,
    run,
  };
}
