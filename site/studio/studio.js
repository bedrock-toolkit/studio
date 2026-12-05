import { accepts, catalog, createStudio, readMethod, typeLabel } from "./engine.js";
import { fromText, loadFile, loadSample, releaseSource } from "./source.js";

const kit = createStudio();
const methods = new Map(catalog.map((method) => [method.id, method]));
const $ = (id) => document.getElementById(id);
const svgNS = "http://www.w3.org/2000/svg";
const names = { audio: "pitch", yin: "pitch" };
const nodeById = (id) => kit.nodes.find((node) => node.id === id);
const methodFor = (node) => methods.get(node.skillId);
const labelOf = (id) => kit.sources.get(id)?.label || methodFor(nodeById(id)).label;
const plural = (n, term) => n + " " + term + (n === 1 ? "" : "s");
const isType = (a, type) => a?.type.endsWith("#" + type);
let startingName = "";
let lastMessage = "";
let queue = null;
let loading = null;
let selected = null;
let comparison = null;
let resultKey = "";
let graphKey = "";
let wireFrame = 0;
let originalText = "";
let audioContext;
let sourceVersion = 0;
const settings = new Map();
let controlId = 0;
const sourceArtifacts = () => [...kit.sources.values()];
const completed = () => kit.nodes.filter((node) => node.output);
const busy = () => !!queue || !!loading;

function el(tag, className = "", text = "") {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function icon(name, classes = "") {
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  if (classes) svg.setAttribute("class", classes);
  const use = document.createElementNS(svgNS, "use");
  use.setAttribute("href", "#i-" + (names[name] || name));
  svg.append(use);
  return svg;
}

function action(label, className, onclick, symbol) {
  const button = el("button", className);
  button.type = "button";
  if (symbol) button.append(icon(symbol));
  button.append(document.createTextNode(label));
  button.addEventListener("click", onclick);
  return button;
}

function field(title, control) {
  const label = el("label", "field");
  const caption = el("span", "", title);
  caption.id = "field-" + ++controlId;
  control.setAttribute("aria-labelledby", caption.id);
  label.append(caption, control);
  return label;
}

function option(value, title) {
  const choice = document.createElement("option");
  choice.value = value;
  choice.textContent = title;
  return choice;
}

function link(title, url) {
  const a = el("a", "", title);
  a.href = url;
  return a;
}

function announce(message) {
  lastMessage = message;
  $("status").textContent = message;
}

function headline() {
  const active = kit.nodes.find((node) => node.status === "running");
  if (active) return active.message || "Running " + methodFor(active).label + "…";
  return (
    lastMessage ||
    (kit.nodes.length
      ? "Ready. Run the kit to see your results."
      : "Choose a brick from the shelf.")
  );
}

function methodDetails(method) {
  const details = el("details", "details");
  const summary = el("summary", "", "How it works");
  const body = el("div", "method-body");
  details.append(summary, body);
  details.addEventListener("toggle", async () => {
    if (!details.open || body.hasChildNodes()) return;
    body.append(el("p", "muted", "Opening method notes…"));
    try {
      const data = await readMethod(method.id);
      const list = el("ul", "claims");
      for (const claim of data.claims) {
        const li = el("li");
        li.append(el("strong", "", claim.kind + " · "), document.createTextNode(claim.text));
        if (claim.href) li.append(document.createTextNode(" "), link("Source", claim.href));
        list.append(li);
      }
      body.replaceChildren(list, link("Open the skill file", data.url));
    } catch {
      body.replaceChildren(
        el("p", "", "The notes could not load."),
        link("Open the skill file", method.methodURL),
      );
    }
  });
  return details;
}

function closeDialog() {
  if ($("dialog").open) $("dialog").close();
}

function openDialog(title, ...children) {
  $("dialog-title").textContent = title;
  $("dialog-body").replaceChildren(...children);
  if (!$("dialog").open) $("dialog").showModal();
  $("dialog").scrollTop = 0;
}

function focusResults(id) {
  if (id) selected = id;
  comparison = null;
  renderResults(true);
  $("results").focus();
}

function methodPaths(target) {
  const anchors = sourceArtifacts().map((source) => ({ id: source.id, type: source.type }));
  for (const node of kit.nodes) anchors.push({ id: node.id, type: methodFor(node).output });
  const paths = [];
  for (const anchor of anchors) {
    const routes = [{ type: anchor.type, steps: [] }];
    const visited = new Set([anchor.type]);
    for (const route of routes) {
      if (accepts(target.inputs, route.type)) {
        paths.push({ from: anchor.id, steps: route.steps });
        break;
      }
      for (const method of catalog) {
        if (
          method.id === target.id ||
          visited.has(method.output) ||
          !accepts(method.inputs, route.type)
        )
          continue;
        visited.add(method.output);
        routes.push({ type: method.output, steps: [...route.steps, method] });
      }
    }
  }
  return paths.sort((a, b) => a.steps.length - b.steps.length);
}

function addDialog(method) {
  if (busy()) return;
  const paths = methodPaths(method);
  const intro = el("p", "", method.description);
  const details = methodDetails(method);
  if (!paths.length) {
    const inputs = method.inputs.map(typeLabel).join(" or ");
    openDialog(
      method.label,
      intro,
      el(
        "p",
        "notice",
        "This brick needs " +
          inputs.toLowerCase() +
          ". Choose different starting material to use it.",
      ),
      action("Change material", "button primary", sourceDialog),
      details,
    );
    return;
  }
  const select = el("select");
  for (const [i, path] of paths.entries()) {
    const via = path.steps.length ? " + " + plural(path.steps.length, "connecting brick") : "";
    select.append(option(String(i), labelOf(path.from) + via));
  }
  const route = el("p", "muted");
  function describe() {
    const path = paths[Number(select.value)];
    route.textContent = [labelOf(path.from), ...path.steps.map((m) => m.label), method.label].join(
      " → ",
    );
  }
  select.addEventListener("change", describe);
  describe();
  const add = action(
    "Add to workbench",
    "button primary",
    () => {
      const path = paths[Number(select.value)];
      let from = path.from;
      for (const step of [...path.steps, method]) from = kit.add(step.id, from);
      closeDialog();
      announce(method.label + " added. Run the kit when you’re ready.");
      document.querySelector('[data-node="' + CSS.escape(from) + '"] .block')?.focus();
    },
    "plus",
  );
  const children = [intro, field("Connect to", select), route];
  if (method.downloadMB)
    children.push(
      el(
        "p",
        "muted",
        "Running this brick may need a tool download. You choose whether to load it.",
      ),
    );
  openDialog(method.label, ...children, add, details);
}

function drawShelf() {
  $("shelf-count").textContent = plural(catalog.length, "brick");
  $("bricks").replaceChildren(
    ...catalog.map((method) => {
      const button = action("", "shelf-row", () => addDialog(method));
      button.dataset.skill = method.id;
      button.setAttribute("aria-label", "Add " + method.label);
      const piece = el("span", "shelf-piece");
      piece.dataset.color = method.color;
      piece.append(icon(method.id));
      const copy = el("span", "shelf-copy");
      copy.append(el("strong", "", method.label), el("small", "", typeLabel(method.output)));
      button.replaceChildren(piece, copy, icon("plus"));
      return button;
    }),
  );
}

function createBlock(node) {
  const method = methodFor(node);
  const row = el("div", "brick-line");
  row.dataset.node = node.id;
  row.setAttribute("role", "listitem");
  const button = action("", "block", () => nodeDialog(node.id));
  button.dataset.color = method.color;
  button.setAttribute("aria-label", method.label + ", brick details");
  const fill = el("span", "block-progress");
  const copy = el("span", "block-copy");
  copy.append(el("strong", "", method.label), el("small", "", "From " + labelOf(node.from)));
  button.replaceChildren(
    fill,
    el("i", "peg"),
    el("i", "peg second"),
    icon(method.id, "block-icon"),
    copy,
    icon("arrow", "inspect"),
  );
  row.append(button, el("span", "node-status"));
  return row;
}

const wires = document.createElementNS(svgNS, "svg");
wires.setAttribute("class", "wires");
wires.setAttribute("aria-hidden", "true");
document.querySelector(".grid-paper").prepend(wires);

function scheduleWires() {
  cancelAnimationFrame(wireFrame);
  wireFrame = requestAnimationFrame(drawWires);
}

function drawWires() {
  const area = wires.parentElement.getBoundingClientRect();
  if (!area.width || !area.height) return;
  const layout = new Map();
  for (const row of $("flow").querySelectorAll(".brick-line"))
    layout.set(row.dataset.node, row.querySelector(".block").getBoundingClientRect());
  wires.setAttribute("viewBox", "0 0 " + area.width + " " + area.height);
  wires.replaceChildren();
  const source = document.querySelector(".source-row").getBoundingClientRect();
  for (const node of kit.nodes) {
    const to = layout.get(node.id);
    if (!to) continue;
    const from = layout.get(node.from) || source;
    const targetX = to.left - area.left;
    const targetY = to.top - area.top + to.height / 2;
    const left = Math.min(from.left - area.left + 15, targetX - 16);
    const sourceX = from.left - area.left + (from === source ? 16 : 12);
    const sourceY = from.bottom - area.top;
    const bendY = sourceY + 9;
    const path = document.createElementNS(svgNS, "path");
    path.setAttribute(
      "d",
      "M" +
        sourceX +
        " " +
        sourceY +
        " V" +
        bendY +
        " H" +
        left +
        " V" +
        (targetY - 5) +
        " Q" +
        left +
        " " +
        targetY +
        " " +
        (left + 5) +
        " " +
        targetY +
        " H" +
        (targetX - 1),
    );
    path.setAttribute("class", "wire");
    wires.append(path);
    if (node.status === "running") {
      const pulse = path.cloneNode();
      pulse.setAttribute("class", "signal");
      wires.append(pulse);
    }
    const arrow = document.createElementNS(svgNS, "path");
    arrow.setAttribute("d", "M" + (targetX - 7) + " " + (targetY - 3) + " l4 3 -4 3");
    arrow.setAttribute("class", "wire");
    wires.append(arrow);
  }
}

function time(seconds) {
  if (!Number.isFinite(seconds)) return "";
  const n = Math.floor(seconds);
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
}

function pointTime(sec) {
  return Number.isFinite(sec) ? sec.toFixed(2) + " s" : "";
}

function needsQuoteChoice(node) {
  return (
    node.skillId === "quotes" &&
    !settings.has(node.id) &&
    !!kit.artifact(node.from)?.value.turns?.length
  );
}

function render() {
  const allSources = sourceArtifacts();
  const key = String(sourceVersion) + "/" + kit.nodes.map((n) => n.id).join("/");
  if (key !== graphKey) {
    graphKey = key;
    $("source-name").textContent = startingName;
    const footage = allSources.find((s) => isType(s, "InterviewVideo"));
    const preview = action("", "source-view", () => {
      const first = footage || allSources[0];
      if (first) openDialog(first.label, sourcePreview(first));
    });
    preview.disabled = !allSources.length;
    preview.setAttribute("aria-label", footage ? "Watch the source video" : "Open the source");
    if (footage?.value.poster) {
      const thumbnail = el("img");
      thumbnail.src = footage.value.poster;
      thumbnail.alt = "";
      preview.append(thumbnail, icon("play"));
    } else
      preview.append(
        icon(
          footage
            ? "recording"
            : allSources.some((s) => isType(s, "AudioRecording"))
              ? "pitch"
              : "text",
        ),
      );
    $("source-types").textContent = allSources
      .map((s) =>
        isType(s, "InterviewVideo")
          ? "Video"
          : isType(s, "InterviewTranscript")
            ? "Transcript"
            : "Audio",
      )
      .join(" + ");
    $("source-icon").replaceChildren(preview);
    $("flow").replaceChildren(...kit.nodes.map(createBlock));
    if (!kit.nodes.length)
      $("flow").append(
        el("p", "flow-empty", "Your workbench is empty. Choose a tool from the brick shelf."),
      );
  }
  $("brick-count").textContent = plural(kit.nodes.length, "brick");
  const active = kit.nodes.find((n) => n.status === "running");
  for (const row of $("flow").querySelectorAll(".brick-line")) {
    const node = nodeById(row.dataset.node);
    const block = row.querySelector(".block");
    const awaitingChoice = needsQuoteChoice(node);
    block.dataset.state = awaitingChoice ? "attention" : node.status;
    const fill = row.querySelector(".block-progress");
    fill.classList.toggle("indeterminate", node.status === "running" && node.fraction === null);
    fill.style.setProperty("--progress", node.status === "running" ? node.fraction || 0 : 0);
    const status = row.querySelector(".node-status");
    status.dataset.state = block.dataset.state;
    const value = awaitingChoice
      ? "Choose a turn"
      : node.status === "error"
        ? "Needs attention"
        : node.status === "done"
          ? "Done"
          : node.status === "running"
            ? node.fraction === null
              ? "Running…"
              : Math.round(node.fraction * 100) + "%"
            : "Ready";
    if (value !== status.textContent) {
      status.replaceChildren();
      if (awaitingChoice || node.status === "error" || node.status === "done")
        status.append(icon(node.status === "done" ? "check" : "alert"));
      status.append(document.createTextNode(value));
    }
  }
  const run = $("run");
  const stopping = !!queue;
  run.disabled = (!kit.nodes.length && !stopping) || !!loading;
  if (run.dataset.active !== String(stopping)) {
    run.dataset.active = String(stopping);
    run.replaceChildren(
      icon(stopping ? "stop" : "play"),
      document.createTextNode(stopping ? "Stop run" : "Run kit"),
    );
  }
  $("change-source").disabled = busy();
  for (const button of $("bricks").children) button.disabled = busy();
  const message = headline();
  if (message !== $("status").textContent) $("status").textContent = message;
  const wireKey = key + "/" + (active?.id || "");
  if (wires.dataset.key !== wireKey) {
    wires.dataset.key = wireKey;
    scheduleWires();
  }
  renderResults();
}

function dependencyList(id, includeOutput = true, seen = new Set()) {
  const node = nodeById(id);
  if (!node || seen.has(id) || (node.output && !includeOutput)) return [];
  seen.add(id);
  return [...dependencyList(node.from, false, seen), node];
}

function runDialog(nodes, compareTo) {
  if (busy() || !nodes.length) return;
  const packages = [...new Set(nodes.map((n) => n.skillId))]
    .map((id) => methods.get(id))
    .filter((m) => m.downloadMB);
  if (!packages.length) {
    closeDialog();
    execute(nodes, compareTo);
    return;
  }
  const list = el("ul", "claims");
  for (const m of packages) list.append(el("li", "", m.label + " · about " + m.downloadMB + " MB"));
  const actions = el("div", "dialog-actions");
  actions.append(
    action(
      "Load and run",
      "button primary",
      () => {
        closeDialog();
        execute(nodes, compareTo);
      },
      "play",
    ),
    action("Cancel", "plain", closeDialog),
  );
  openDialog(
    "Load the tools?",
    el(
      "p",
      "",
      "These bricks may need to download software to this browser. Your material stays on this device.",
    ),
    list,
    actions,
  );
}

async function execute(nodes, compareTo) {
  if (busy()) return;
  const job = {};
  queue = job;
  render();
  try {
    for (const node of nodes) {
      if (queue !== job) return;
      if (needsQuoteChoice(node)) {
        queue = null;
        announce("Choose the part you want to keep.");
        render();
        nodeDialog(node.id);
        return;
      }
      await kit.run(node.id, settings.get(node.id) || {});
    }
    if (queue === job) {
      const last = nodes.at(-1).id;
      selected = compareTo || last;
      comparison = compareTo ? last : null;
      announce("Finished. Your results are ready below.");
      renderResults(true);
      $("results").focus();
    }
  } catch (error) {
    if (queue === job)
      announce(error.message || "This run stopped. Select the brick to try again.");
  } finally {
    if (queue === job) queue = null;
    render();
  }
}

function stopRun() {
  queue = null;
  kit.cancel();
  announce("Run stopped. Completed results are still here.");
  render();
}

function branchSize(id) {
  const ids = new Set([id]);
  for (const n of kit.nodes) if (ids.has(n.from)) ids.add(n.id);
  return ids.size;
}

function nodeDialog(id) {
  const node = nodeById(id);
  if (!node) return;
  const method = methodFor(node);
  const children = [
    el("p", "", method.description),
    el("p", "muted", "Connected to " + labelOf(node.from) + "."),
  ];
  if (node.status === "error") children.push(el("p", "notice", node.message));
  const controls = el("div", "dialog-actions");
  if (node.output)
    controls.append(
      action("View result", "button primary", () => {
        closeDialog();
        focusResults(node.id);
      }),
    );
  if (!busy()) {
    const run = action(
      node.output ? "Run again" : "Run this brick",
      node.output ? "button" : "button primary",
      () => runDialog(dependencyList(id)),
      "play",
    );
    if (node.skillId === "quotes") {
      const turns = kit.artifact(node.from)?.value.turns;
      if (turns?.length) {
        const select = el("select");
        select.append(option("", "Choose a turn"));
        turns.forEach((v, index) =>
          select.append(
            option(
              String(index),
              [time(v.start), v.speaker, v.text].filter(Boolean).join(" · ").slice(0, 115),
            ),
          ),
        );
        select.value = settings.has(id) ? String(settings.get(id).index) : "";
        run.disabled = !select.value;
        select.addEventListener("change", () => {
          if (select.value) settings.set(id, { index: Number(select.value) });
          else settings.delete(id);
          run.disabled = !select.value;
          render();
        });
        children.push(field("Turn to keep on the next run", select));
      }
    }
    controls.append(run);
    const count = branchSize(id);
    controls.append(
      action(count === 1 ? "Remove brick" : "Remove branch", "plain", () => {
        if (count > 1) {
          const confirm = action("Remove " + plural(count, "brick"), "button", () =>
            removeNode(id),
          );
          openDialog(
            "Remove this branch?",
            el("p", "", "This also removes the bricks connected after it and their results."),
            confirm,
            action("Keep branch", "plain", () => nodeDialog(id)),
          );
        } else removeNode(id);
      }),
    );
  }
  children.push(controls, methodDetails(method));
  openDialog(method.label, ...children);
}

function removeNode(id) {
  kit.remove(id);
  for (const key of settings.keys()) if (!nodeById(key)) settings.delete(key);
  closeDialog();
  announce("Brick removed.");
  $("shelf").focus();
}

function sourcePreview(source) {
  const box = el("div", "source-preview");
  if (typeof source.value.text === "string") {
    const pre = el("pre");
    pre.tabIndex = 0;
    pre.setAttribute("aria-label", "Source transcript");
    const parts = source.value.segments;
    pre.textContent = parts?.length
      ? parts
          .map((p) => [time(p.start), p.speaker, p.text].filter(Boolean).join(" · "))
          .join("\n\n")
      : source.value.text;
    box.append(pre);
  } else {
    const video = isType(source, "InterviewVideo");
    const player = el(video ? "video" : "audio");
    player.controls = true;
    player.preload = "metadata";
    player.src = source.value.url;
    if (video && source.value.poster) player.poster = source.value.poster;
    if (video && source.value.captions) {
      const track = el("track");
      track.kind = "captions";
      track.label = "English";
      track.srclang = "en";
      track.src = source.value.captions;
      player.append(track);
    }
    box.append(player);
  }
  return box;
}

function sourceDialog() {
  if (busy()) return;
  const samples = sourceArtifacts();
  const mode = el("select");
  mode.append(
    option("current", "Current material"),
    option("sample", "Sample interview"),
    option("file", "File from this device"),
    option("paste", "Paste a transcript"),
  );
  if (!samples.length) mode.value = "sample";
  const label = field("Starting material", mode);
  const panel = el("div", "source-options");
  function modePanel() {
    panel.replaceChildren();
    if (mode.value === "current" && samples.length) {
      if (samples.length === 1) panel.append(sourcePreview(samples[0]));
      else {
        const pick = el("select");
        samples.forEach((s) => pick.append(option(s.id, s.label + " · " + typeLabel(s.type))));
        const preview = el("div");
        const showSource = () =>
          preview.replaceChildren(sourcePreview(kit.sources.get(pick.value)));
        pick.addEventListener("change", showSource);
        showSource();
        panel.append(field("Open source", pick), preview);
      }
      return;
    }
    const error = el("p", "notice");
    error.setAttribute("role", "alert");
    error.hidden = true;
    const modeType = mode.value;
    let read, title, applyLabel;
    if (modeType === "file") {
      const file = el("input");
      file.type = "file";
      file.accept = "audio/*,video/*,.vtt,.txt";
      panel.append(
        field("Choose an audio file, video, or written interview (.txt or .vtt)", file),
        el("p", "muted", "The bricks read your file on this device."),
      );
      applyLabel = "Use this file";
      read = async (signal) => {
        if (!file.files.length) throw new Error("Choose a file first.");
        const source = await loadFile(file.files[0], { signal });
        title = source.label;
        return [source];
      };
    } else if (modeType === "paste") {
      const paste = el("textarea");
      paste.placeholder = "[00:05] Participant: I missed the sign.";
      paste.value = originalText;
      paste.addEventListener("input", () => {
        originalText = paste.value;
      });
      panel.append(
        field("Interview text", paste),
        el(
          "p",
          "muted",
          "Add a time and speaker if you have them. Blank lines split text into paragraphs.",
        ),
      );
      applyLabel = "Use this transcript";
      title = "Pasted interview";
      read = async () => [fromText(paste.value)];
    } else {
      title = "Station interview";
      panel.append(
        el("p", "", "A short, fictional interview with a video and a written transcript."),
      );
      applyLabel = "Use sample interview";
      read = (signal) => loadSample({ signal });
    }
    if (kit.nodes.length)
      panel.append(el("p", "muted", "Changing material starts a fresh workbench."));
    const apply = action(applyLabel, "button primary", async () => {
      if (loading) return;
      const task = new AbortController();
      loading = task;
      mode.disabled = apply.disabled = true;
      apply.textContent = "Opening…";
      error.hidden = true;
      render();
      try {
        const inputs = await read(task.signal);
        if (task.signal.aborted) {
          inputs.forEach(releaseSource);
          return;
        }
        setMaterial(inputs, title);
        closeDialog();
        document.getElementById("change-source").focus();
      } catch (e) {
        if (!task.signal.aborted) {
          error.textContent = e.message || "Could not open this material. Try another file.";
          error.hidden = false;
        }
      } finally {
        if (loading === task) loading = null;
        mode.disabled = apply.disabled = false;
        apply.textContent = applyLabel;
        render();
      }
    });
    panel.append(error, apply);
  }
  mode.addEventListener("change", modePanel);
  modePanel();
  openDialog("Your starting material", label, panel);
}

function setMaterial(inputs, title) {
  const old = sourceArtifacts();
  startingName = title;
  sourceVersion++;
  settings.clear();
  selected = comparison = null;
  kit.setSources(inputs);
  old.forEach(releaseSource);
  const transcript = inputs.find((s) => isType(s, "InterviewTranscript"));
  if (transcript) {
    const split = kit.add("turns", transcript.id);
    kit.add("questions", split);
  } else {
    // Sound extraction is a small, useful first step for either a video or an audio file.
    const raw = inputs.find((s) => kit.compatible("audio", s.id));
    if (raw) kit.add("audio", raw.id);
  }
  announce("Ready. Run the kit to see your results.");
  render();
}

function origin(id) {
  let n = nodeById(id);
  while (n && !kit.sources.has(n.from)) n = nodeById(n.from);
  return n && kit.sources.get(n.from);
}

function addSourceLink(node, holder, at) {
  const source = origin(node.id);
  if (!source) return;
  const media = recordingFor(source);
  holder.append(
    action(media ? "Open source recording" : "Open source text", "link-button", () => {
      const view = sourcePreview(media || source);
      openDialog((media || source).label, view);
      const player = view.querySelector("audio,video");
      if (player && Number.isFinite(at)) {
        const seek = () => {
          if (Number.isFinite(player.duration))
            player.currentTime = Math.max(0, Math.min(at, player.duration));
        };
        if (player.readyState >= 1) seek();
        else player.addEventListener("loadedmetadata", seek, { once: true });
      }
    }),
  );
}

function turnList(node, items, target, type) {
  if (!items.length) {
    target.append(
      el(
        "p",
        "muted",
        type === "questions"
          ? "No questions matched these rules. Read the turns to check for other questions."
          : "This brick found no matching parts.",
      ),
    );
    return;
  }
  const list = el("ol", "rows");
  const more = action("Show more", "plain", appendBatch);
  let index = 0;
  function appendBatch() {
    const stop = Math.min(index + 30, items.length);
    for (; index < stop; index++) {
      const i = index,
        item = items[i];
      const row = el("li");
      row.append(
        el(
          "small",
          "",
          [time(item.start), item.speaker].filter(Boolean).join(" · ") || "Part " + (i + 1),
        ),
        el("p", "", item.text),
      );
      if (item.note) row.append(el("p", "review-note", item.note));
      if (type === "turns") {
        const save = action("Keep quote", "link-button item-action", () => {
          if (busy()) return;
          const previous = kit.nodes.find(
            (n) =>
              n.skillId === "quotes" &&
              n.from === node.id &&
              settings.get(n.id)?.index === i &&
              n.output,
          );
          if (previous) {
            focusResults(previous.id);
            return;
          }
          const id = kit.add("quotes", node.id);
          settings.set(id, { index: i });
          runDialog([nodeById(id)]);
        });
        row.append(save);
      } else {
        addSourceLink(node, row, item.start);
      }
      list.append(row);
    }
    more.hidden = index >= items.length;
    more.textContent = "Show more (" + (items.length - index) + " left)";
  }
  appendBatch();
  target.append(list, more);
}

function graphElement(tag, attrs) {
  const svg = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, String(v));
  return svg;
}

function rangeFor(nodes) {
  let end = 0,
    top = 0;
  for (const n of nodes)
    for (const point of n.output.value.points) {
      end = Math.max(end, point.time);
      if (Number.isFinite(point.hz)) top = Math.max(top, point.hz);
    }
  return { end: Math.max(end, 0.01), top: Math.max(1, Math.ceil(top / 50) * 50) };
}

function pitchResult(node, target, range) {
  const points = node.output.value.points;
  const voiced = points.filter((p) => Number.isFinite(p.hz) && p.hz > 0);
  if (!voiced.length) {
    target.append(
      el("p", "muted", "No clear pitches were found. Try a clip with one person speaking."),
    );
    return;
  }
  let min = Infinity,
    max = 0;
  for (const { hz } of voiced) {
    min = Math.min(min, hz);
    max = Math.max(max, hz);
  }
  target.append(
    el(
      "p",
      "",
      Math.round(min) +
        "–" +
        Math.round(max) +
        " Hz across " +
        plural(voiced.length, "voiced measurement") +
        ".",
    ),
  );
  const chart = graphElement("svg", {
    class: "plot chart",
    viewBox: "0 0 640 130",
    role: "img",
    "aria-label":
      "Pitch in hertz over time, ranging from " +
      Math.round(min) +
      " to " +
      Math.round(max) +
      " hertz.",
  });
  const axis = range || rangeFor([node]);
  // Bound drawing work while leaving the underlying measurements intact.
  let d = "",
    pen = false,
    previousPixel = -1;
  for (const point of points) {
    if (!Number.isFinite(point.hz) || point.hz <= 0) {
      pen = false;
      continue;
    }
    const x = Math.round((point.time / axis.end) * 632) + 4;
    if (pen && previousPixel === x) continue;
    const y = Math.round(120 - (point.hz / axis.top) * 112);
    d += (pen ? "L" : "M") + x + " " + y;
    pen = true;
    previousPixel = x;
  }
  chart.append(graphElement("path", { d }));
  target.append(
    chart,
    el(
      "small",
      "muted",
      "0–" +
        Math.round(axis.end * 10) / 10 +
        " s · 0–" +
        axis.top +
        " Hz. Gaps have no pitch estimate.",
    ),
  );
  const details = el("details", "details"),
    select = el("select");
  details.append(el("summary", "", "Read a measurement"));
  const step = Math.max(1, Math.ceil(points.length / 150));
  for (let i = 0; i < points.length; i += step) {
    const v = points[i];
    select.append(
      option(
        String(i),
        pointTime(v.time) +
          " · " +
          (Number.isFinite(v.hz) ? v.hz.toFixed(1) + " Hz" : "No estimate"),
      ),
    );
  }
  details.append(field(step > 1 ? "Sampled measurements" : "Measurements", select));
  target.append(details);
}

function poseResult(value, target) {
  const frames = value.frames;
  target.append(el("p", "", value.summary || plural(frames.length, "frame") + " checked."));
  const detected = frames.filter((f) => f.landmarks.length);
  if (!detected.length) return;
  const select = el("select");
  detected.forEach((f, i) => select.append(option(String(i), pointTime(f.time))));
  const canvas = graphElement("svg", {
    class: "plot pose",
    viewBox: "0 0 320 180",
    role: "img",
    "aria-label": "Estimated body landmarks at the selected time",
  });
  const draw = () => {
    canvas.replaceChildren();
    const frame = detected[Number(select.value)];
    const set = Array.isArray(frame.landmarks[0]) ? frame.landmarks[0] : frame.landmarks;
    const visible = (p) =>
      p &&
      Number.isFinite(p.x) &&
      Number.isFinite(p.y) &&
      (p.visibility == null || p.visibility > 0.45);
    for (const [a, b] of [
      [11, 12],
      [11, 13],
      [13, 15],
      [12, 14],
      [14, 16],
      [11, 23],
      [12, 24],
      [23, 24],
      [23, 25],
      [25, 27],
      [24, 26],
      [26, 28],
    ]) {
      if (visible(set[a]) && visible(set[b]))
        canvas.append(
          graphElement("line", {
            x1: set[a].x * 320,
            y1: set[a].y * 180,
            x2: set[b].x * 320,
            y2: set[b].y * 180,
            stroke: "#555897",
            "stroke-width": 2,
          }),
        );
    }
    for (const v of set)
      if (visible(v))
        canvas.append(
          graphElement("circle", { cx: v.x * 320, cy: v.y * 180, r: 2.5, fill: "#313e9f" }),
        );
  };
  select.addEventListener("change", draw);
  draw();
  target.append(field("View a frame", select), canvas);
}

function audioResult(value, target) {
  const length = value.samples.length / value.sampleRate;
  target.append(
    el("p", "", length.toFixed(1) + " seconds of sound · " + value.sampleRate / 1000 + " kHz"),
  );
  let source;
  const playback = action(
    "Listen to sound",
    "button",
    async () => {
      if (source) {
        source.stop();
        return;
      }
      if (audioContext) await audioContext.close().catch(() => {});
      const context = new AudioContext();
      audioContext = context;
      try {
        await context.resume();
        const buffer = context.createBuffer(1, value.samples.length, value.sampleRate);
        buffer.copyToChannel(value.samples, 0);
        source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        source.onended = () => {
          source = undefined;
          playback.textContent = "Listen to sound";
          if (audioContext === context) {
            audioContext = undefined;
            context.close().catch(() => {});
          }
        };
        source.start();
        playback.textContent = "Stop sound";
      } catch {
        playback.textContent = "Sound playback unavailable";
        playback.disabled = true;
        context.close().catch(() => {});
      }
    },
    "play",
  );
  target.append(playback);
}

function downloadFile(filename, type, content) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = link("Download", url);
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  // Some browsers start the actual download after the click handler returns.
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function recordingFor(source) {
  if (source?.value.url) return source;
  const id = source?.provenance?.["prov:wasDerivedFrom"]?.["@id"];
  return id && sourceArtifacts().find((s) => s.provenance?.["@id"] === id && s.value.url);
}

function lineage(node) {
  const history = [];
  let current = node;
  while (current) {
    if (current.output) history.unshift(current.output.provenance);
    current = nodeById(current.from);
  }
  const source = origin(node.id);
  if (source) history.unshift(source.provenance);
  const recording = recordingFor(source);
  if (recording && recording !== source) history.unshift(recording.provenance);
  return {
    "@context": { prov: "http://www.w3.org/ns/prov#", schema: "https://schema.org/" },
    "@graph": history,
  };
}

function exportActions(node) {
  const details = el("details", "details");
  details.append(el("summary", "", "Save result"));
  const actions = el("div", "dialog-actions");
  const items = node.output.value.turns || node.output.value.quotes || node.output.value.questions;
  if (
    items?.length &&
    items.every(
      (part) => Number.isFinite(part.start) && Number.isFinite(part.end) && part.end > part.start,
    )
  ) {
    const exp = action("Save for ELAN", "button", async () => {
      try {
        const { toElan } = await import("./elan.js");
        const recording = recordingFor(origin(node.id));
        const doc = toElan(node.output, recording?.value?.name);
        downloadFile(node.skillId + ".eaf", "application/xml", doc);
      } catch (e) {
        const msg = el("p", "notice", e.message || "This result could not be saved.");
        msg.setAttribute("role", "alert");
        details.append(msg);
      }
    });
    actions.append(exp);
  }
  if (
    items ||
    node.output.value.points ||
    typeof node.output.value.text === "string" ||
    isType(node.output, "PoseTrack")
  ) {
    actions.append(
      action("Save data", "button", () =>
        downloadFile(
          node.skillId + ".json",
          "application/json",
          JSON.stringify(node.output, null, 2),
        ),
      ),
    );
  }
  actions.append(
    action("Save run history", "button", () =>
      downloadFile(
        node.skillId + "-history.jsonld",
        "application/ld+json",
        JSON.stringify(lineage(node), null, 2),
      ),
    ),
  );
  details.append(actions);
  return details;
}

function outputCard(node, range) {
  const card = el("article", "result-card"),
    method = methodFor(node),
    value = node.output.value;
  card.append(el("h3", "", method.label), el("p", "result-source", "From " + labelOf(node.from)));
  if (value.turns) turnList(node, value.turns, card, "turns");
  else if (value.questions) turnList(node, value.questions, card, "questions");
  else if (value.quotes) turnList(node, value.quotes, card, "quotes");
  else if (value.points) pitchResult(node, card, range);
  else if (isType(node.output, "PoseTrack")) poseResult(value, card);
  else if (value.frames) {
    if (!value.frames.length)
      card.append(el("p", "muted", "No still pictures were returned. Try another video."));
    const gallery = el("div", "frame-list");
    for (const frame of value.frames) {
      const fig = el("figure"),
        img = el("img");
      img.alt = "Still frame at " + pointTime(frame.time);
      img.src = frame.url;
      img.loading = "lazy";
      fig.append(img, el("figcaption", "", pointTime(frame.time)));
      gallery.append(fig);
    }
    card.append(gallery);
  } else if (typeof value.text === "string") {
    card.append(
      el("pre", "", value.text.trim() || "No words were recognised. Try clearer speech."),
    );
  } else if (value.samples) audioResult(value, card);
  if (!(value.questions || value.quotes)) addSourceLink(node, card);
  card.append(exportActions(node), methodDetails(method));
  return card;
}

function renderResults(force = false) {
  const ready = completed();
  const key =
    ready.map((n) => n.id + "-" + n.output.id).join("/") + "/" + selected + "/" + comparison;
  if (!force && resultKey === key) return;
  resultKey = key;
  if (audioContext) {
    audioContext.close().catch(() => {});
    audioContext = undefined;
  }
  $("result-count").textContent = ready.length ? plural(ready.length, "result") : "";
  if (!ready.length) {
    const empty = el("p", "empty-result");
    empty.append(icon("text"), document.createTextNode("Run a brick to see what it found."));
    $("output").replaceChildren(empty);
    return;
  }
  const left = ready.find((n) => n.id === selected) || ready.at(-1);
  selected = left.id;
  const peers = ready.filter((n) => n.id !== left.id && n.output.type === left.output.type);
  const raw = origin(left.id);
  const reference =
    isType(left.output, "InterviewTranscript") &&
    raw &&
    sourceArtifacts().find(
      (s) =>
        isType(s, "InterviewTranscript") &&
        s.provenance?.["prov:wasDerivedFrom"]?.["@id"] === raw.provenance?.["@id"],
    );
  const comparingSource = !!reference && comparison === reference.id;
  const right = peers.find((n) => n.id === comparison);
  comparison = comparingSource ? reference.id : right?.id || null;
  const nav = el("div", "result-toolbar"),
    chooser = el("select");
  function resultTitle(n) {
    const peers = kit.nodes.filter((v) => v.skillId === n.skillId && v.from === n.from);
    const number = peers.length > 1 ? " (" + (peers.indexOf(n) + 1) + ")" : "";
    return methodFor(n).label + number + " · " + labelOf(n.from);
  }
  for (const n of ready) chooser.append(option(n.id, resultTitle(n)));
  chooser.value = selected;
  chooser.addEventListener("change", () => {
    selected = chooser.value;
    comparison = null;
    renderResults(true);
  });
  nav.append(field(right || comparingSource ? "First result" : "Show result", chooser));
  if (right) {
    const second = el("select");
    for (const n of peers) second.append(option(n.id, resultTitle(n)));
    second.value = right.id;
    second.addEventListener("change", () => {
      comparison = second.value;
      renderResults(true);
    });
    nav.append(
      field("Compare with", second),
      action("Close comparison", "plain", () => {
        comparison = null;
        renderResults(true);
      }),
    );
  } else if (comparingSource)
    nav.append(
      action("Close comparison", "plain", () => {
        comparison = null;
        renderResults(true);
      }),
    );
  else if (reference)
    nav.append(
      action(
        "Compare with supplied transcript",
        "button",
        () => {
          comparison = reference.id;
          renderResults(true);
        },
        "change",
      ),
    );
  else if (peers.length)
    nav.append(
      action(
        "Compare results",
        "button",
        () => {
          comparison = peers[0].id;
          renderResults(true);
        },
        "change",
      ),
    );
  else if (isType(left.output, "PitchTrack")) {
    const alternate = catalog.find((m) => m.output === left.output.type && m.id !== left.skillId);
    if (alternate)
      nav.append(
        action(
          "Try " + alternate.label,
          "button",
          () => {
            if (busy()) return;
            const existing = kit.nodes.find(
              (n) => n.skillId === alternate.id && n.from === left.from,
            );
            const id = existing?.id || kit.add(alternate.id, left.from);
            runDialog(dependencyList(id), left.id);
          },
          "change",
        ),
      );
  }
  const range = right && isType(left.output, "PitchTrack") ? rangeFor([left, right]) : null;
  const grid = el("div", "output-grid" + (right || comparingSource ? " compare" : ""));
  grid.append(outputCard(left, range));
  if (right) grid.append(outputCard(right, range));
  if (comparingSource) {
    const ref = el("article", "result-card");
    ref.append(
      el("h3", "", "Supplied transcript"),
      el("p", "result-source", "From " + reference.label),
      sourcePreview(reference),
    );
    grid.append(ref);
  }
  $("output").replaceChildren(nav, grid);
}

$("run").addEventListener("click", () => (queue ? stopRun() : runDialog(kit.nodes.slice())));
$("change-source").addEventListener("click", sourceDialog);
$("close").addEventListener("click", closeDialog);
$("dialog").addEventListener("close", () => {
  if (loading) loading.abort();
  for (const media of $("dialog-body").querySelectorAll("video,audio")) media.pause();
});
window.addEventListener("pagehide", (event) => {
  if (event.persisted) return;
  const sources = sourceArtifacts();
  loading?.abort();
  kit.dispose();
  sources.forEach(releaseSource);
  audioContext?.close().catch(() => {});
});
new ResizeObserver(scheduleWires).observe(document.querySelector(".grid-paper"));
document.fonts.ready.then(scheduleWires);
kit.subscribe(render);
drawShelf();
try {
  const sample = await loadSample();
  setMaterial(sample, "Station interview");
  $("app").hidden = false;
  $("boot").hidden = true;
  scheduleWires();
} catch (error) {
  $("boot").replaceChildren(el("p", "notice", error.message || "The sample could not open."));
  $("boot").append(
    action("Choose starting material", "button", () => {
      $("boot").hidden = true;
      $("app").hidden = false;
      startingName = "Choose material";
      render();
      sourceDialog();
    }),
  );
}
