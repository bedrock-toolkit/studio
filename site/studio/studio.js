import { createCodingEditor } from "./coding-ui.js";
import { accepts, catalog, createStudio, readMethod, typeLabel } from "./engine.js";
import { fromText, loadFile, loadSample, releaseSource } from "./source.js";

import { createStudy, mountStudy, materialDialog } from "./study.js";
import { groupShelf } from "./shelf-ui.js";
import { setupConnections } from "./connections.js";
import { renderArtifact, renderReview } from "./views.js";
import { renderFindings } from "./findings.js";

let kit = createStudio();
let unsubscribeKit;
let checks = new Map(),
  approvals = new Map();
let activePane = "build";
let workspaceKey = "";
const methods = new Map(catalog.map((method) => [method.id, method]));
const $ = (id) => document.getElementById(id);
const svgNS = "http://www.w3.org/2000/svg";
const names = {
  audio: "pitch",
  yin: "pitch",
  "code-passages": "code",
  "export-csv": "export",
  "export-jsonld": "export",
  review: "review",
};
const nodeById = (id) => kit.nodes.find((node) => node.id === id);
const methodFor = (node) => methods.get(node.skillId);
const labelOf = (id) =>
  kit.sources.get(id)?.label || methods.get(nodeById(id)?.skillId)?.label || "No input";
const plural = (n, term) => n + " " + term + (n === 1 ? "" : "s");
const isType = (a, type) => a?.type.endsWith("#" + type);
let startingName = "";
let lastMessage = "";
let queue = null;
let paused = null;
let loading = null;
let selected = null;
let comparison = null;
let resultKey = "";
let graphKey = "";
let wireFrame = 0;
let originalText = "";
let sourceVersion = 0;
let settings = new Map();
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
  const review = kit.nodes.find(awaitsReview);
  if (review) return "Check the result from " + methodFor(review).label + " before continuing.";
  const waiting = pauseForCurrentKit();
  if (waiting) return choiceMessage(nodeById(waiting.at));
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
  return paths.sort(
    (a, b) =>
      Number(kit.isAttached(b.from)) - Number(kit.isAttached(a.from)) ||
      a.steps.length - b.steps.length,
  );
}

function addDialog(method) {
  if (busy()) return;
  const paths = methodPaths(method);
  const intro = el("p", "", method.description);
  const details = methodDetails(method);
  const loose = () => {
    const id = kit.add(method.id);
    closeDialog();
    announce(method.label + " added. Open the brick to connect an input.");
    document.querySelector('[data-node="' + CSS.escape(id) + '"] .block')?.focus();
  };
  if (!paths.length) {
    const inputs = method.inputs.map(typeLabel).join(" or ");
    openDialog(
      method.label,
      intro,
      el("p", "notice", "This brick needs " + inputs.toLowerCase() + ". You can connect it later."),
      action("Add without an input", "button primary", loose),
      action("Change material", "plain", sourceDialog),
      details,
    );
    return;
  }
  const select = el("select");
  for (const [i, path] of paths.entries()) {
    const via = path.steps.length ? " + " + plural(path.steps.length, "connecting brick") : "";
    const pending = kit.isAttached(path.from) ? "" : " · needs an input";
    select.append(option(String(i), labelOf(path.from) + via + pending));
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
  openDialog(
    method.label,
    ...children,
    add,
    action("Add without an input", "plain", loose),
    details,
  );
}

function drawShelf() {
  $("shelf-count").textContent = plural(catalog.length, "brick");
  const buttons = catalog.map((method) => {
    const button = action("", "shelf-row", () => addDialog(method));
    button.dataset.skill = method.id;
    button.draggable = true;
    button.setAttribute("aria-label", "Add " + method.label);
    const piece = el("span", "shelf-piece");
    piece.dataset.color = method.color;
    piece.append(icon(method.id));
    const copy = el("span", "shelf-copy");
    copy.append(el("strong", "", method.label), el("small", "", typeLabel(method.output)));
    button.replaceChildren(piece, copy, icon("plus"));
    return button;
  });
  $("bricks").replaceChildren(groupShelf(buttons, catalog));
}

function createBlock(node) {
  const method = methodFor(node);
  const row = el("div", "brick-line");
  row.dataset.node = node.id;
  row.setAttribute("role", "listitem");
  const button = action("", "block", () => nodeDialog(node.id));
  button.dataset.color = method.color;
  button.draggable = true;
  button.setAttribute("aria-label", method.label + ", brick details");
  const fill = el("span", "block-progress");
  const copy = el("span", "block-copy");
  copy.append(
    el("strong", "", method.label),
    el("small", "", node.from ? "From " + labelOf(node.from) : "Choose an input"),
  );
  button.replaceChildren(
    fill,
    el("i", "peg"),
    el("i", "peg second"),
    icon(method.id, "block-icon"),
    copy,
    icon("arrow", "inspect"),
    el("span", "drop-chip"),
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
    if (!to || !node.from) continue;
    const from = layout.get(node.from) || (kit.sources.has(node.from) && source);
    if (!from) continue;
    const targetX = to.left - area.left;
    const targetY = to.top - area.top + to.height / 2;
    const left = Math.min(from.left - area.left + 15, targetX - 16);
    const sourceX = from.left - area.left + (from === source ? 16 : 12);
    const sourceY = from.bottom - area.top;
    const bendY = sourceY + 9;
    const path = document.createElementNS(svgNS, "path");
    if (to.top < from.top) {
      // A brick placed first may be connected to a later brick. Return through
      // the outer gutter so the wire stays out of the faces between them.
      const gutter = Math.max(4, source.left - area.left - 10);
      path.setAttribute(
        "d",
        `M ${from.left - area.left} ${from.top - area.top + from.height / 2} H ${gutter} V ${targetY} H ${targetX - 1}`,
      );
    } else {
      path.setAttribute(
        "d",
        `M ${sourceX} ${sourceY} V ${bendY} H ${left} V ${targetY - 5} Q ${left} ${targetY} ${left + 5} ${targetY} H ${targetX - 1}`,
      );
    }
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

function choiceFor(node) {
  const saved = settings.get(node.id);
  if (saved?.inputId && saved.inputId !== kit.artifact(node.from)?.id) return;
  return saved;
}

function wantsCheck(node) {
  return checks.get(node.id) ?? node.skillId === "transcribe";
}

function awaitsReview(node) {
  return node.output && wantsCheck(node) && approvals.get(node.id) !== node.output.id;
}

function pendingAncestor(node) {
  let parent = nodeById(node.from);
  while (parent) {
    if (awaitsReview(parent)) return parent;
    parent = nodeById(parent.from);
  }
  return null;
}

function recordDecision(node, decision) {
  const view = study.active.view;
  if (!Array.isArray(view.decisions)) view.decisions = [];
  view.decisions.push({
    nodeId: node.id,
    skillId: node.skillId,
    outputId: node.output.id,
    decision,
    time: new Date().toISOString(),
  });
}

function decisionHistory(node) {
  const decisions = study.active.view.decisions;
  if (!Array.isArray(decisions)) return null;
  const entries = decisions.filter((d) => d?.nodeId === node.id);
  if (!entries.length) return null;
  const details = el("details", "details");
  const history = el("ol", "claims");
  for (const entry of entries.slice().reverse()) {
    const row = el("li");
    const timestamp = new Date(entry.time);
    const date = el(
      "time",
      "",
      Number.isFinite(timestamp.valueOf()) ? timestamp.toLocaleString() : "Time unavailable",
    );
    if (Number.isFinite(timestamp.valueOf())) date.dateTime = timestamp.toISOString();
    row.append(
      el("strong", "", entry.decision === "approved" ? "Approved" : "Rejected"),
      " · ",
      date,
    );
    if (entry.outputId === node.output?.id) row.append(" · Current result");
    history.append(row);
  }
  details.append(el("summary", "", "Review history (" + entries.length + ")"), history);
  return details;
}

function needsChoice(node) {
  const input = kit.artifact(node.from);
  if (!input || node.output || pendingAncestor(node)) return false;
  const choice = choiceFor(node);
  return (
    (node.skillId === "quotes" && input.value.turns?.length && !Number.isInteger(choice?.index)) ||
    (node.skillId === "code-passages" && !Array.isArray(choice?.annotations))
  );
}

function choiceMessage(node) {
  return node.skillId === "code-passages"
    ? "Choose passages and give them codes, then continue."
    : "Choose the turn you want to keep, then continue.";
}

function graphSignature() {
  return JSON.stringify(kit.nodes.map((node) => [node.id, node.from]));
}

function pauseForCurrentKit() {
  if (paused?.owner !== kit || paused.graph !== graphSignature()) return null;
  const node = nodeById(paused.at);
  return node && (awaitsReview(node) || needsChoice(node)) ? paused : null;
}

function stepStatus(node) {
  if (node.status === "running")
    return node.fraction === null ? "Running…" : Math.round(node.fraction * 100) + "%";
  if (!node.from) return "Connect input";
  if (node.status === "error") return "Needs attention";
  if (awaitsReview(node)) return "Check result";
  if (node.output) return approvals.get(node.id) === node.output.id ? "Checked" : "Done";
  if (pendingAncestor(node)) return "Waiting for check";
  if (needsChoice(node)) return node.skillId === "quotes" ? "Choose a turn" : "Code passages";
  if (!kit.isAttached(node.id)) return "Missing connection";
  return kit.artifact(node.from) ? "Ready" : "Not run yet";
}

function render() {
  const allSources = sourceArtifacts();
  const key = String(sourceVersion) + "/" + kit.nodes.map((n) => n.id + ":" + n.from).join("/");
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
            ? "Supplied transcript"
            : "Audio",
      )
      .join(" + ");
    $("source-icon").replaceChildren(preview);
    $("flow").replaceChildren(...boardRows());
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
    const value = stepStatus(node);
    const attention = !node.from || awaitsReview(node) || needsChoice(node);
    block.dataset.state = attention ? "attention" : node.status;
    block.setAttribute("aria-label", methodFor(node).label + ", " + value + ", brick details");
    const fill = row.querySelector(".block-progress");
    fill.classList.toggle("indeterminate", node.status === "running" && node.fraction === null);
    fill.style.setProperty("--progress", node.status === "running" ? node.fraction || 0 : 0);
    const status = row.querySelector(".node-status");
    status.dataset.state = block.dataset.state;
    if (value !== status.textContent) {
      status.replaceChildren();
      if (attention || node.status === "error") status.append(icon("alert"));
      else if (node.output) status.append(icon("check"));
      status.append(document.createTextNode(value));
    }
  }
  const run = $("run");
  const waiting = pauseForCurrentKit();
  const review = kit.nodes.find(awaitsReview);
  const loose = kit.nodes.find((n) => !n.from);
  const finished = kit.nodes.length && kit.nodes.every((n) => n.output);
  const runLabel = queue
    ? "Stop run"
    : waiting
      ? stepStatus(nodeById(waiting.at))
      : review
        ? "Check result"
        : loose
          ? "Connect input"
          : finished
            ? "Kit finished"
            : "Run kit";
  run.disabled = !kit.nodes.length || !!loading || runLabel === "Kit finished";
  if (run.dataset.label !== runLabel) {
    run.dataset.label = runLabel;
    run.replaceChildren(icon(queue ? "stop" : "play"), document.createTextNode(runLabel));
  }
  $("change-source").disabled = busy();
  for (const button of $("bricks").querySelectorAll("button")) button.disabled = busy();
  const message = headline();
  if (message !== $("status").textContent) $("status").textContent = message;
  const wireKey = key + "/" + (active?.id || "");
  if (wires.dataset.key !== wireKey) {
    wires.dataset.key = wireKey;
    scheduleWires();
  }
  renderResults();
}

function dependencyList(id) {
  return [nodeById(id)].filter(Boolean);
}

function runDialog(nodes, compareTo, forceId) {
  if (busy() || !nodes.length) return;
  let ordered;
  try {
    ordered = kit.ordered(nodes);
  } catch (error) {
    announce(error.message);
    return;
  }
  const job = { owner: kit, ids: ordered.map((n) => n.id), compareTo, graph: graphSignature() };
  const recomputed = forceId ? kit.descendants(forceId) : new Set();
  const packages = [
    ...new Set(
      ordered
        .filter((n) => !n.output || recomputed.has(n.id))
        .map((n) => methodFor(n))
        .filter((m) => m.downloadMB),
    ),
  ];
  function start() {
    closeDialog();
    if (forceId) kit.invalidate(forceId);
    paused = null;
    execute(job);
  }
  if (!packages.length) return start();
  const list = el("ul", "claims");
  for (const m of packages) list.append(el("li", "", m.label + " · about " + m.downloadMB + " MB"));
  const actions = el("div", "dialog-actions");
  actions.append(
    action("Load and run", "button primary", start, "play"),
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

async function execute(job) {
  if (busy() || kit !== job.owner) return;
  queue = job;
  paused = null;
  render();
  try {
    for (const id of job.ids) {
      if (queue !== job) return;
      const node = nodeById(id);
      if (!node) break;
      if (!node.output && !needsChoice(node)) await kit.run(id, optionsFor(node));
      if (queue !== job) return;
      if (awaitsReview(node) || needsChoice(node)) {
        queue = null;
        paused = { ...job, at: id };
        render();
        nodeDialog(id);
        return;
      }
    }
    const last = job.ids.at(-1);
    selected = job.compareTo || last;
    comparison = job.compareTo ? last : null;
    announce(
      kit.nodes.every((n) => n.output)
        ? "Finished. Your results are ready."
        : "Brick finished. Run the kit to continue.",
    );
    renderResults(true);
    $("results").focus();
  } catch (error) {
    if (queue === job) announce(error.message || "This run stopped. Open the brick to try again.");
  } finally {
    if (queue === job) queue = null;
    render();
  }
}

function stopRun() {
  paused = queue = null;
  kit.cancel();
  announce("Run stopped. Completed results are still here.");
  render();
}

function resumeAfterChoice(job, id) {
  closeDialog();
  render();
  if (job?.at === id && job.owner === kit) execute(job);
  else runDialog(kit.nodes);
}

function primaryAction() {
  if (queue) return stopRun();
  const waiting = pauseForCurrentKit();
  const next = waiting
    ? nodeById(waiting.at)
    : kit.nodes.find(awaitsReview) || kit.nodes.find((n) => !n.from);
  if (next) nodeDialog(next.id);
  else runDialog(kit.nodes);
}

function codingDialog(node) {
  const input = kit.artifact(node.from);
  if (!input || busy()) return;
  const job = pauseForCurrentKit();
  const editor = createCodingEditor(input, {
    annotations: choiceFor(node)?.annotations || [],
    onSave(annotations) {
      if (node.output) kit.invalidate(node.id);
      settings.set(node.id, { annotations, inputId: input.id });
      study.touch();
      resumeAfterChoice(job, node.id);
    },
    onCancel: () => nodeDialog(node.id),
  });
  openDialog("Code passages", editor);
}

function nodeDialog(id) {
  const node = nodeById(id);
  if (!node) return;
  const method = methodFor(node);
  const children = [];
  if (awaitsReview(node))
    children.push(
      el(
        "p",
        "notice",
        node.skillId === "transcribe"
          ? "Check the words against the recording before using this transcript."
          : "Check this result before the next brick uses it.",
      ),
    );
  if (node.skillId === "transcribe" && node.output) {
    const recording = recordingFor(origin(node.id));
    if (recording) {
      const listen = el("details", "details");
      listen.append(el("summary", "", "Listen to the source recording"));
      listen.addEventListener("toggle", () => {
        if (listen.open && listen.childElementCount === 1) listen.append(renderArtifact(recording));
        if (!listen.open) listen.querySelector("audio,video")?.pause();
      });
      children.push(listen);
    }
  }
  if (node.output) children.push(previewOutput(node), exportActions(node));
  else children.push(el("p", "", method.description));
  if (node.status === "error") children.push(el("p", "notice", node.message));
  const controls = el("div", "dialog-actions");
  if (!busy()) {
    const job = pauseForCurrentKit();
    if (awaitsReview(node)) {
      controls.append(
        action(
          "Approve and continue",
          "button primary",
          () => {
            recordDecision(node, "approved");
            approvals.set(id, node.output.id);
            study.touch();
            resumeAfterChoice(job, id);
          },
          "check",
        ),
        action("Reject result", "button", () => {
          paused = null;
          recordDecision(node, "rejected");
          approvals.delete(id);
          kit.invalidate(id);
          study.touch();
          closeDialog();
          announce(
            node.skillId === "transcribe"
              ? "Transcript rejected. Running Whisper again may return the same words. Use a corrected transcript as the next brick’s input."
              : "Result rejected. Run the brick again when you’re ready.",
          );
          $("run").focus();
        }),
      );
    }
    const pending = pendingAncestor(node);
    const input = kit.artifact(node.from);
    if (pending) {
      controls.append(
        action("Check " + methodFor(pending).label, "button", () => nodeDialog(pending.id)),
      );
    } else if (node.skillId === "code-passages" && input) {
      controls.append(
        action(
          node.output ? "Edit codes" : "Open coding sheet",
          node.output ? "button" : "button primary",
          () => codingDialog(node),
        ),
      );
    } else if (node.skillId === "quotes" && input?.value.turns?.length) {
      const pick = el("select");
      pick.append(option("", "Choose a turn"));
      input.value.turns.forEach((v, index) =>
        pick.append(
          option(
            String(index),
            [time(v.start), v.speaker, v.text].filter(Boolean).join(" · ").slice(0, 115),
          ),
        ),
      );
      pick.value = String(choiceFor(node)?.index ?? "");
      const keep = action(
        "Keep turn and continue",
        node.output ? "button" : "button primary",
        () => {
          if (node.output) kit.invalidate(id);
          settings.set(id, { index: Number(pick.value), inputId: input.id });
          study.touch();
          resumeAfterChoice(job, id);
        },
      );
      keep.disabled =
        pick.value === "" || (node.output && Number(pick.value) === choiceFor(node)?.index);
      pick.addEventListener("change", () => {
        keep.disabled =
          pick.value === "" || (node.output && Number(pick.value) === choiceFor(node)?.index);
      });
      children.push(field("Turn to keep", pick));
      controls.append(keep);
    }
    if (node.output)
      controls.append(
        action(
          "Run again",
          "button",
          () =>
            runDialog(
              job?.at === id ? job.ids.map(nodeById) : dependencyList(id),
              job?.compareTo,
              id,
            ),
          "play",
        ),
      );
    const check = el("input");
    check.type = "checkbox";
    check.checked = wantsCheck(node);
    check.addEventListener("change", () => {
      checks.set(id, check.checked);
      study.touch();
      render();
      nodeDialog(id);
      $("dialog-body").querySelector(".checkpoint-option input")?.focus();
    });
    const checkLabel = el("label", "checkpoint-option");
    checkLabel.append(check, document.createTextNode("Check before continuing"));
    if (controls.childElementCount) children.push(controls);
    children.push(checkLabel, connections.controls(node), sectionSettings(node));
    const count = kit.descendants(id).size;
    children.push(
      action(count === 1 ? "Remove brick" : "Remove branch", "plain", () => {
        if (count === 1) return removeNode(id);
        openDialog(
          "Remove this branch?",
          el("p", "", "This also removes the bricks connected after it and their results."),
          action("Remove " + plural(count, "brick"), "button", () => removeNode(id)),
          action("Keep branch", "plain", () => nodeDialog(id)),
        );
      }),
    );
  }
  const history = decisionHistory(node);
  if (history) children.push(history);
  children.push(methodDetails(method));
  openDialog(method.label, ...children);
}

function removeNode(id) {
  kit.remove(id);
  for (const map of [settings, approvals, checks]) {
    for (const key of map.keys()) if (!nodeById(key)) map.delete(key);
  }
  study.touch();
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
      panel.append(
        action("Add material to this interview", "button", () => {
          closeDialog();
          materialDialog($("study-panel"), study, true);
        }),
      );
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
    if (sourceArtifacts().length)
      panel.append(
        el("p", "muted", "This opens a new interview. Your current interview stays in the study."),
      );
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
        loading = null;
        if (study.active && kit.sources.size === 0) study.addMaterial(inputs);
        else study.addInterview({ name: title, sources: inputs });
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

function activateInterview(interview) {
  unsubscribeKit?.();
  closeDialog();
  kit = interview.kit;
  settings = interview.settings;
  checks = interview.reviewFlags;
  approvals = interview.reviews;
  startingName = interview.name;
  originalText = "";
  sourceVersion++;
  lastMessage = "";
  selected = comparison = null;
  graphKey = resultKey = workspaceKey = "";
  $("review-pane").replaceChildren();
  $("findings-pane").replaceChildren();
  unsubscribeKit = kit.subscribe(() => {
    render();
    refreshWorkspace();
  });
  render();
  refreshWorkspace();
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
  if (isType(node.output, "CodedPassages")) {
    actions.append(
      action("Save coded passages (.jsonld)", "button", () =>
        downloadFile(
          "coded-passages.jsonld",
          "application/ld+json",
          JSON.stringify(node.output.value, null, 2),
        ),
      ),
    );
  }
  if (isType(node.output, "CodedPassages") && kit.artifact(node.from)) {
    actions.append(
      action("Save REFI-QDA Project (.qdpx)", "button", async () => {
        try {
          const { toQdpx } = await import("./qda.js");
          const bytes = toQdpx(node.output, kit.artifact(node.from), startingName);
          downloadFile("coded-passages.qdpx", "application/zip", bytes);
        } catch (error) {
          const notice = el(
            "p",
            "notice",
            error.message || "This exchange file could not be saved.",
          );
          notice.setAttribute("role", "alert");
          details.append(notice);
        }
      }),
    );
  }
  if (
    items ||
    node.output.value.points ||
    typeof node.output.value.text === "string" ||
    isType(node.output, "PoseTrack") ||
    isType(node.output, "InterviewReview")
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

function boardRows() {
  const sections = study.active?.view.sections || {};
  const groups = new Map();
  for (const node of kit.nodes) {
    const name = typeof sections[node.id] === "string" ? sections[node.id] : "";
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(createBlock(node));
  }
  if (groups.size === 1 && groups.has("")) return groups.get("");
  return [...groups].flatMap(([name, rows]) => [
    el("h3", "phase-heading", name || "Other bricks"),
    ...rows,
  ]);
}

function sectionSettings(node) {
  const details = el("details", "details");
  details.append(el("summary", "", "Workbench section"));
  const value = el("input");
  value.maxLength = 72;
  value.value = study.active.view.sections?.[node.id] || "";
  value.placeholder = "e.g. Prepare the recording";
  const save = action("Save section", "button", () => {
    const view = study.active.view;
    view.sections ||= {};
    if (value.value.trim()) view.sections[node.id] = value.value.trim();
    else delete view.sections[node.id];
    graphKey = "";
    study.touch();
    closeDialog();
    render();
    announce(
      value.value.trim() ? "Brick moved to " + value.value.trim() + "." : "Section removed.",
    );
    document.querySelector('[data-node="' + CSS.escape(node.id) + '"] .block')?.focus();
  });
  details.append(field("Section name", value), save);
  return details;
}

function identity(artifact) {
  return artifact?.provenance?.["@id"] || artifact?.id;
}

function allArtifacts() {
  return [...sourceArtifacts(), ...completed().map((node) => node.output)];
}

function rootMaterial(artifact) {
  const producer = kit.nodes.find((node) => node.output === artifact);
  const source = producer ? origin(producer.id) : artifact;
  return recordingFor(source) || source;
}

function layerName(artifact) {
  const node = kit.nodes.find((n) => n.output === artifact);
  return node ? methodFor(node).label : artifact.label;
}

function optionsFor(node) {
  if (node.skillId !== "review") return settings.get(node.id) || {};
  const root = rootMaterial(kit.artifact(node.from));
  const layers = allArtifacts().filter(
    (a) => rootMaterial(a) === root && !isType(a, "InterviewReview"),
  );
  return {
    sourceId: identity(root),
    layers: layers.map((a) => ({ id: identity(a), type: a.type, label: layerName(a) })),
  };
}

function keepQuote(artifact, index) {
  if (busy()) return;
  const from = kit.nodes.find((n) => n.output === artifact);
  if (!from || !kit.compatible("quotes", from.id)) return;
  const existing = kit.nodes.find(
    (n) =>
      n.skillId === "quotes" &&
      n.from === from.id &&
      settings.get(n.id)?.index === index &&
      n.output,
  );
  closeDialog();
  showPane("build");
  if (existing) {
    focusResults(existing.id);
    return;
  }
  const id = kit.add("quotes", from.id);
  settings.set(id, { index, inputId: artifact.id });
  study.touch();
  runDialog([nodeById(id)]);
}

function reviewOptions(startAt) {
  const interview = study.active;
  return {
    titleFor: layerName,
    startAt,
    onKeepQuote: keepQuote,
    observations: interview?.observations || [],
    onObserve(observation) {
      if (!interview || interview !== study.active) return;
      const saved = { ...observation, id: "urn:uuid:" + crypto.randomUUID() };
      interview.observations.push(saved);
      study.touch();
      return saved;
    },
  };
}

function reviewSurface(artifacts, startAt) {
  return renderReview(artifacts, reviewOptions(startAt));
}

function previewOutput(node, pitchRange) {
  if (!node.output) return el("p", "muted", "Run this brick to see its result.");
  const source = origin(node.id);
  return renderArtifact(node.output, {
    ...reviewOptions(),
    artifacts: allArtifacts(),
    pitchRange,
    onKeepQuote:
      isType(node.output, "SpeakerTurns") || isType(node.output, "InterviewReview")
        ? keepQuote
        : undefined,
    onOpenSource: recordingFor(source) ? (_, at) => openSourceAt(node, at) : undefined,
  });
}

function openSourceAt(node, at) {
  const source = origin(node.id);
  if (!source) return;
  const media = recordingFor(source);
  if (media) {
    closeDialog();
    showPane("review", { sourceId: identity(media), time: Number.isFinite(at) ? at : 0 });
  } else openDialog(source.label, renderArtifact(source));
}

function openFinding(row) {
  if (busy()) {
    announce("Finish or stop the run before opening another interview.");
    return;
  }
  if (study.active !== row.interview) study.activate(row.interview.id);
  const source = row.node
    ? origin(row.node.id)
    : sourceArtifacts().find((s) => identity(s) === row.sourceId);
  const media = recordingFor(source);
  if (media && Number.isFinite(row.start)) {
    showPane("review", { sourceId: identity(media), time: row.start });
  } else if (row.node) {
    showPane("build");
    const input = kit.artifact(row.node.from);
    const excerpt = el("blockquote", "finding-excerpt", row.quote);
    const elements = [excerpt];
    if (input) elements.push(renderArtifact(input));
    openDialog(row.interview.name + " · " + row.label, ...elements);
  } else {
    showPane("review");
  }
}

function refreshWorkspace(startAt) {
  if (!study.active) return;
  if (activePane === "build") {
    scheduleWires();
    return;
  }
  if (activePane === "findings") {
    $("findings-pane").replaceChildren(
      renderFindings(study, { openEvidence: openFinding, download: downloadFile }),
    );
    return;
  }
  const artifacts = allArtifacts();
  const key = study.active.id + ":" + artifacts.map(identity).join("/");
  if (!startAt && workspaceKey === key) return;
  workspaceKey = key;
  $("review-pane").replaceChildren(reviewSurface(artifacts, startAt));
}

function showPane(name, startAt) {
  const panes = ["build", "review", "findings"];
  if (!panes.includes(name)) return;
  if (name !== activePane) {
    for (const player of $(activePane + "-pane").querySelectorAll("video,audio")) player.pause();
    workspaceKey = "";
  }
  activePane = name;
  if (location.hash !== "#" + name) {
    history.replaceState(history.state, "", "#" + name);
  }
  for (const pane of panes) {
    const tab = $("tab-" + pane),
      selected = pane === name;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    $(pane + "-pane").hidden = !selected;
  }
  refreshWorkspace(startAt);
}

function wireWorkspaceTabs() {
  const names = ["build", "review", "findings"];
  names.forEach((name, i) => {
    const tab = $("tab-" + name);
    tab.addEventListener("click", () => showPane(name));
    tab.addEventListener("keydown", (event) => {
      const index = { ArrowRight: (i + 1) % 3, ArrowLeft: (i + 2) % 3, Home: 0, End: 2 }[event.key];
      if (index === undefined) return;
      event.preventDefault();
      showPane(names[index]);
      $("tab-" + names[index]).focus();
    });
  });
}

function outputCard(node, range) {
  const card = el("article", "result-card");
  card.append(
    el("h3", "", methodFor(node).label),
    el("p", "result-source", "From " + labelOf(node.from)),
  );
  card.append(previewOutput(node, range));
  addSourceLink(node, card);
  card.append(exportActions(node), methodDetails(methodFor(node)));
  return card;
}

function renderResults(force = false) {
  const ready = completed();
  const key =
    ready.map((n) => n.id + "-" + n.output.id).join("/") + "/" + selected + "/" + comparison;
  if (!force && resultKey === key) return;
  resultKey = key;
  $("result-count").textContent = ready.length ? plural(ready.length, "result") : "";
  if (!ready.length) {
    const empty = el("p", "empty-result");
    empty.append(icon("text"), document.createTextNode("Run a brick to see what it found."));
    $("output").replaceChildren(empty);
    return;
  }
  const left = ready.find((n) => n.id === selected) || ready.at(-1);
  selected = left.id;
  const peers = ready.filter(
    (n) => n.id !== left.id && n.output.type === left.output.type && n.from === left.from,
  );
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
      renderArtifact(reference),
    );
    grid.append(ref);
  }
  $("output").replaceChildren(nav, grid);
}

$("run").addEventListener("click", primaryAction);
$("change-source").addEventListener("click", sourceDialog);
$("close").addEventListener("click", closeDialog);
$("dialog").addEventListener("close", () => {
  if (loading) loading.abort();
  for (const media of $("dialog-body").querySelectorAll("video,audio")) media.pause();
});
window.addEventListener("pagehide", (event) => {
  if (event.persisted) return;
  loading?.abort();
  unsubscribeKit?.();
  study.dispose();
});
new ResizeObserver(scheduleWires).observe(document.querySelector(".grid-paper"));
document.fonts.ready.then(scheduleWires);
const study = createStudy({ canSwitch: () => !busy(), onActivate: activateInterview });
const connections = setupConnections({
  kit: new Proxy({}, { get: (_, prop) => kit[prop] }),
  methods,
  busy,
  announce,
  openDialog,
  closeDialog,
  nodeDialog,
  labelOf,
  onRewire(ids) {
    for (const id of ids) {
      settings.delete(id);
      approvals.delete(id);
    }
    comparison = null;
    render();
    renderResults(true);
    study.touch();
  },
});
mountStudy($("study-panel"), study);
let materialKey = "";
study.subscribe(() => {
  const current = study.active;
  if (!current || current.kit !== kit) return;
  const key = JSON.stringify([current.id, current.name, ...sourceArtifacts().map(identity)]);
  if (key !== materialKey) {
    materialKey = key;
    startingName = current.name;
    sourceVersion++;
    render();
    refreshWorkspace();
  }
});
wireWorkspaceTabs();
drawShelf();
try {
  const sample = await loadSample();
  study.addInterview({ name: "Station interview", sources: sample, initial: true });
  $("app").hidden = false;
  $("boot").hidden = true;
  const openLinkedPane = () => {
    const name = location.hash.slice(1);
    if (["review", "findings", "build"].includes(name)) showPane(name);
  };
  openLinkedPane();
  window.addEventListener("hashchange", openLinkedPane);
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
