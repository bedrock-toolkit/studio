import { createResearchBoard, seedInterviewBoard } from "./research-board.js";
import { approvedGoal, mountGoalEditor } from "./goal.js";
import { createSpeakerEditor } from "./speaker-ui.js";
import {
  createProposalEditor,
  createProposalReview,
  createProposalSummary,
} from "./agent-coding-ui.js";
import { createCodingEditor } from "./coding-ui.js";
import { catalog, createStudio, readMethod } from "./engine.js";
import { loadSample, downloadSupportingFile } from "./source.js";

import { createStudy, mountStudy, materialDialog } from "./study.js";
import { renderArtifact } from "./views.js";
import { renderFindings } from "./findings.js";
import { openLocalStudy } from "./local-study.js";
import {
  createWorkspaceWindow,
  createViewEditor,
  defaultPresentation,
  readPresentation,
} from "./workspace-bricks.js";
import { createLayersRail } from "./layers-ui.js";

let kit = createStudio();
let unsubscribeKit;
let checks = new Map(),
  approvals = new Map();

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
let queue = null;
let paused = null;
let selected = null;
let comparison = null;
let resultKey = "";
let boardUI;
let settings = new Map();
let controlId = 0;
const sourceArtifacts = () => [...kit.sources.values()];
const completed = () => kit.nodes.filter((node) => node.output);
const busy = () => !!queue;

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

let statusTimer;
function announce(message) {
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    $("status").textContent = "";
  }, 6500);
  $("status").textContent = message;
}

function methodDetails(method) {
  const details = el("details", "details");
  const summary = el("summary", "", "Methodology");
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
  openResultsDesk();
}

function time(seconds) {
  if (!Number.isFinite(seconds)) return "";
  const n = Math.floor(seconds);
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
}

function choiceFor(node, interview = study.active) {
  const saved = interview.settings.get(node.id);
  if (saved?.inputId && saved.inputId !== interview.kit.artifact(node.from)?.id) return;
  return saved;
}

function wantsCheck(node, interview = study.active) {
  return (
    !methodFor(node).interface &&
    (interview.reviewFlags.get(node.id) ?? node.skillId === "transcribe")
  );
}

function awaitsReview(node, interview = study.active) {
  return (
    node.output && wantsCheck(node, interview) && interview.reviews.get(node.id) !== node.output.id
  );
}

function pendingAncestor(node, interview = study.active) {
  const findParent = (id) => interview.kit.nodes.find((n) => n.id === id);
  let parent = findParent(node.from);
  while (parent) {
    if (awaitsReview(parent, interview)) return parent;
    parent = findParent(parent.from);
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

const choiceLabels = {
  quotes: "Choose a turn",
  "code-passages": "Code passages",
  "label-speakers": "Label speakers",
  "propose-codes": "Request suggestions",
  "review-codes": "Review suggestions",
};

function needsChoice(node, interview = study.active) {
  const input = interview.kit.artifact(node.from);
  if (!input || node.output || pendingAncestor(node, interview)) return false;
  const choice = choiceFor(node, interview);
  switch (node.skillId) {
    case "quotes":
      return !!input.value.turns?.length && !Number.isInteger(choice?.index);
    case "code-passages":
      return !Array.isArray(choice?.annotations);
    case "label-speakers":
      return !Array.isArray(choice?.assignments);
    case "propose-codes":
      return !choice?.response;
    case "review-codes":
      return !Array.isArray(choice?.decisions) || choice.proposalId !== identity(input);
    default:
      return false;
  }
}

function graphSignature() {
  return JSON.stringify(kit.nodes.map((node) => [node.id, node.from]));
}

function pauseForCurrentKit() {
  if (paused?.owner !== kit || paused.graph !== graphSignature()) return null;
  const node = nodeById(paused.at);
  return node && (awaitsReview(node) || needsChoice(node)) ? paused : null;
}

function runControl(entry) {
  const { interview, node, kind } = entry || {};
  if (!interview || (kind !== "folder" && kind !== "method") || (node && methodFor(node).interface))
    return null;
  const owner = interview.kit;
  const name = node ? methodFor(node).label : interview.name;
  const scope = node ? "“" + name + "”" : "the “" + name + "” flow";
  const control = (label, run, title = label + " · " + name) => ({
    label,
    title,
    disabled: !run,
    run,
  });
  const targets = node ? [node] : owner.nodes.filter((n) => !methodFor(n).interface);
  if (!targets.length) return control("No methods to run", null);
  const base = !node ? "Run flow" : node.output ? "Run again" : "Run brick";
  if (queue) {
    if (queue.owner === owner && (!node || queue.ids.includes(node.id)))
      return control("Stop run", stopRun, "Stop running " + queue.scope);
    return control(base, null, "Another run is in progress");
  }
  for (const target of targets) {
    let source = target;
    while (source?.from) source = owner.nodes.find((n) => n.id === source.from);
    if (source)
      return control(
        "Connect input",
        () => boardUI.chooseInput(interview, source),
        "Connect input to " + methodFor(source).label,
      );
  }
  const ordered = owner.ordered(targets);
  const next = ordered.find((n) => !n.output || awaitsReview(n, interview));
  if (!node && !next) return control("Flow finished", null);
  let label = base;
  if (next && awaitsReview(next, interview)) label = "Check result";
  else if (next && needsChoice(next, interview)) label = choiceLabels[next.skillId];
  const forceId = node?.output && !next ? node.id : null;
  const run = () => {
    if (kit === owner) runDialog(targets, null, forceId, scope);
  };
  return control(label, run, (base === "Run again" && forceId ? "Rerun " : "Run ") + scope);
}

function render() {
  if (resultWindow.open) renderResults();
  boardUI?.refresh();
}

function dependencyList(id) {
  return [nodeById(id)].filter(Boolean);
}

function runDialog(nodes, compareTo, forceId, scope) {
  if (busy()) return;
  const targets = nodes.filter((n) => !methodFor(n).interface);
  if (!targets.length) return;
  let ordered;
  try {
    ordered = kit.ordered(targets);
  } catch (error) {
    announce(error.message);
    return;
  }
  const job = {
    owner: kit,
    ids: ordered.map((n) => n.id),
    compareTo,
    forceId,
    graph: graphSignature(),
    scope: scope || "“" + methodFor(targets.at(-1)).label + "”",
  };
  execute(job);
}

function requestRunConsent(job) {
  const recomputed = job.forceId ? kit.descendants(job.forceId) : new Set();
  const packages = new Set(
    job.ids
      .map(nodeById)
      .filter((n) => n && (!n.output || recomputed.has(n.id)))
      .map(methodFor)
      .filter((method) => method.downloadMB),
  );
  const list = el("ul", "claims");
  for (const m of packages) list.append(el("li", "", m.label + " · about " + m.downloadMB + " MB"));
  const actions = el("div", "dialog-actions");
  actions.append(
    action(
      "Load and run",
      "button primary",
      () => {
        closeDialog();
        if (kit !== job.owner || job.graph !== graphSignature()) return;
        job.consented = true;
        execute(job);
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
      "To run " +
        job.scope +
        ", these tools may need to download software. Your material stays on this device.",
    ),
    list,
    actions,
  );
}

function waitForResearcher(job, node) {
  queue = null;
  paused = { ...job, at: node.id };
  render();
  nodeDialog(node.id);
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
      if (!node) return;
      if (awaitsReview(node) || needsChoice(node)) return waitForResearcher(job, node);
      if (!node.output || job.forceId === id) {
        if (methodFor(node).downloadMB && !job.consented) {
          queue = null;
          requestRunConsent(job);
          return;
        }
        if (job.forceId === id) job.forceId = null;
        await kit.run(id, optionsFor(node));
      }
      if (queue !== job) return;
      if (awaitsReview(node)) return waitForResearcher(job, node);
    }
    const last = job.ids.at(-1);
    selected = job.compareTo || last;
    comparison = job.compareTo ? last : null;
    announce("Finished running " + job.scope + ".");
    renderResults(true);
    if (job.compareTo) openResultsDesk();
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
  else runDialog(dependencyList(id));
}

function inputEditor(node, input) {
  const job = pauseForCurrentKit();
  const saved = choiceFor(node) || {};
  function finish(options) {
    if (node.output) kit.invalidate(node.id);
    settings.set(node.id, { ...options, inputId: input.id });
    study.touch();
    resumeAfterChoice(job, node.id);
  }
  switch (node.skillId) {
    case "code-passages":
      return createCodingEditor(input, {
        annotations: saved.annotations,
        artifacts: allArtifacts(),
        titleFor: layerName,
        onSave: (annotations) => finish({ annotations }),
        onCancel: closeDialog,
      });
    case "label-speakers":
      return createSpeakerEditor(input, {
        assignments: saved.assignments,
        artifacts: allArtifacts(),
        titleFor: layerName,
        onSave: (assignments) => finish({ sourceId: identity(input), assignments }),
        onCancel: closeDialog,
      });
    case "propose-codes": {
      if (node.output) {
        const panel = createProposalSummary(node.output);
        panel.append(
          action("Start another request", "button", () => {
            const next = kit.add("propose-codes", node.from);
            nodeDialog(next);
          }),
        );
        return panel;
      }
      const goal = approvedGoal(study);
      const panel = createProposalEditor(input, {
        goal,
        initial: saved,
        onRequest(options) {
          settings.set(node.id, { ...options, inputId: input.id });
          study.touch();
        },
        onSave: finish,
        onCancel: closeDialog,
      });
      if (!goal)
        panel.append(
          action("Open research goal", "button", () => {
            closeDialog();
            openGoal();
          }),
        );
      else if (saved.goal && saved.goal.id !== goal.id)
        panel.append(
          action("Start with goal v" + goal.version, "button", () => {
            settings.delete(node.id);
            study.touch();
            nodeDialog(node.id);
          }),
        );
      return panel;
    }
    case "review-codes":
      return createProposalReview(input, {
        initial: saved.draftReview || saved,
        source: allArtifacts().find(
          (a) => isType(a, "SpeakerTurns") && identity(a) === input.value.sourceId,
        ),
        onDraft(draftReview) {
          settings.set(node.id, { ...saved, draftReview, inputId: input.id });
          study.touch();
        },
        onSave: finish,
        onCancel: closeDialog,
      });
    default:
      return null;
  }
}

function openBrickDialog(node, ...content) {
  const method = methodFor(node);
  openDialog(
    method.label,
    brickIntroduction(method.tool || method.label, methodDetails(method)),
    ...content,
  );
}

function nodeDialog(id) {
  const node = nodeById(id);
  if (!node) return;
  const method = methodFor(node);
  if (method.interface) return openViewBrick(node);
  const input = kit.artifact(node.from);
  const pending = pendingAncestor(node);
  const interactive = choiceLabels[node.skillId] && node.skillId !== "quotes";
  const editor =
    interactive && input && !busy() && !pending && !awaitsReview(node)
      ? inputEditor(node, input)
      : null;
  const children = editor ? [editor] : [];
  const pausedJob = pauseForCurrentKit();
  if (pausedJob?.at === id)
    children.unshift(el("p", "muted", "Paused while running " + pausedJob.scope + "."));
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
  if (node.output) {
    if (editor) {
      if (node.skillId !== "propose-codes") {
        const previous = el("details", "details");
        previous.append(el("summary", "", "Current result"), previewOutput(node));
        children.push(previous);
      }
    } else children.push(previewOutput(node));
  } else if (!editor) {
    children.push(el("p", "", method.description));
    if (interactive && !input)
      children.push(
        el(
          "p",
          "muted",
          node.from
            ? "Run this brick to prepare its input from " + labelOf(node.from) + "."
            : "Connect an input on the workbench to open the editor.",
        ),
      );
  }
  if (node.status === "error") children.push(el("p", "notice", node.message));
  const controls = el("div", "dialog-actions");
  if (!busy()) {
    const job = pauseForCurrentKit();
    if (awaitsReview(node)) {
      controls.append(
        action(
          job?.at === id ? "Approve and continue" : "Approve result",
          "button primary",
          () => {
            recordDecision(node, "approved");
            approvals.set(id, node.output.id);
            study.touch();
            if (job?.at === id) resumeAfterChoice(job, id);
            else {
              closeDialog();
              render();
            }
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
          boardUI.revealMethod(study.active, id);
        }),
      );
    }
    if (pending) {
      controls.append(
        action("Check " + methodFor(pending).label, "button", () => nodeDialog(pending.id)),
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
    if (controls.childElementCount) children.push(controls);
  }
  const history = decisionHistory(node);
  if (history) children.push(history);
  openBrickDialog(node, ...children);
}

function removeNode(id) {
  const branch = kit.descendants(id);
  kit.remove(id);
  for (const removed of branch)
    delete study.board.positions["method:" + study.active.id + ":" + removed];
  for (const map of [settings, approvals, checks]) {
    for (const key of map.keys()) if (!nodeById(key)) map.delete(key);
  }
  study.touch();
  closeDialog();
  announce("Brick removed.");
  $("board-viewport").focus({ preventScroll: true });
}

function sourcePreview(source) {
  const box = el("div", "source-preview");
  if (isType(source, "SupportingFile")) {
    box.append(
      el("p", "", source.value.mediaType + " · " + source.value.size.toLocaleString() + " bytes"),
      action("Download original file", "button", () => downloadSupportingFile(source)),
    );
    return box;
  }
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

function activateInterview(interview) {
  unsubscribeKit?.();
  paused = null;
  closeDialog();
  kit = interview?.kit || createStudio();
  settings = interview?.settings || new Map();
  checks = interview?.reviewFlags || new Map();
  approvals = interview?.reviews || new Map();
  startingName = interview?.name || "";
  selected = comparison = null;
  resultKey = "";
  if (desk.box.open && !desk.body.contains(studyHost)) desk.close();
  if (resultWindow.open) resultWindow.close();
  renderResults(true);
  unsubscribeKit = interview ? kit.subscribe(render) : null;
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
  details.append(el("summary", "", "Export files"));
  const actions = el("div", "dialog-actions");
  const items = isType(node.output, "SpeakerTurns")
    ? node.output.value.turns
    : isType(node.output, "QuoteCollection")
      ? node.output.value.quotes
      : isType(node.output, "QuestionNotes")
        ? node.output.value.questions
        : undefined;
  if (
    items?.length &&
    items.every(
      (part) => Number.isFinite(part.start) && Number.isFinite(part.end) && part.end > part.start,
    )
  ) {
    const exp = action("Export for ELAN (.eaf)", "button", async () => {
      try {
        const { toElan } = await import("./elan.js");
        const recording = recordingFor(origin(node.id));
        const doc = toElan(node.output, recording?.value?.name);
        downloadFile(node.skillId + ".eaf", "application/xml", doc);
      } catch (e) {
        const msg = el("p", "notice", e.message || "This result could not be exported.");
        msg.setAttribute("role", "alert");
        details.append(msg);
      }
    });
    actions.append(exp);
  }
  if (isType(node.output, "CodedPassages")) {
    actions.append(
      action("Export coded passages (.jsonld)", "button", () =>
        downloadFile(
          "coded-passages.jsonld",
          "application/ld+json",
          JSON.stringify(node.output.value, null, 2),
        ),
      ),
    );
  }
  const codedSource =
    isType(node.output, "CodedPassages") &&
    [...allArtifacts(), ...[...kit.history.values()].map((entry) => entry.artifact)].find(
      (a) => isType(a, "SpeakerTurns") && identity(a) === node.output.value.belongsTo,
    );
  if (codedSource) {
    actions.append(
      action("Export REFI-QDA Project (.qdpx)", "button", async () => {
        try {
          const { toQdpx } = await import("./qda.js");
          const bytes = toQdpx(node.output, codedSource, startingName);
          downloadFile("coded-passages.qdpx", "application/zip", bytes);
        } catch (error) {
          const notice = el(
            "p",
            "notice",
            error.message || "This exchange file could not be exported.",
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
      action("Export data (.json)", "button", () =>
        downloadFile(
          node.skillId + ".json",
          "application/json",
          JSON.stringify(node.output, null, 2),
        ),
      ),
    );
  }
  actions.append(
    action("Export run history (.jsonld)", "button", () =>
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

function identity(artifact) {
  return artifact?.provenance?.["@id"] || artifact?.id;
}

function allArtifacts() {
  return [...sourceArtifacts(), ...completed().map((node) => node.output)];
}

function rootMaterial(artifact) {
  if (!artifact) return null;
  const producer = kit.nodes.find((node) => node.output === artifact);
  const source = producer ? origin(producer.id) : artifact;
  return recordingFor(source) || source;
}

function layerName(artifact) {
  const node = kit.nodes.find((n) => n.output === artifact);
  return node ? methodFor(node).label : artifact.label;
}

function optionsFor(node) {
  if (node.skillId !== "review") {
    const { inputId, draftReview, ...methodOptions } = choiceFor(node) || {};
    return methodOptions;
  }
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
  desk.close();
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
    openMatchingReview(media, at);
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
    openMatchingReview(media, row.start);
  } else if (row.node) {
    desk.close();
    const input =
      allArtifacts().find((a) => identity(a) === row.sourceId) || kit.artifact(row.node.from);
    const excerpt = el("blockquote", "finding-excerpt", row.quote);
    const elements = [excerpt];
    if (input) elements.push(renderArtifact(input));
    openDialog(row.interview.name + " · " + row.label, ...elements);
  } else {
    const target = source || sourceArtifacts()[0];
    if (target) openMatchingReview(target, null);
  }
}

function viewDefinition(node) {
  return readPresentation(study, node);
}

function editViewBrick(node, copy = false) {
  if (busy()) return;
  const choices = [
    ...sourceArtifacts().map((a) => [a.id, a.label]),
    ...kit.nodes.filter((n) => !methodFor(n).interface).map((n) => [n.id, methodFor(n).label]),
  ].filter(
    ([id]) => kit.compatible("review", id) && (!node || copy || kit.canConnect(node.id, id)),
  );
  const initial = node
    ? { ...viewDefinition(node) }
    : { ...defaultPresentation, name: "My interview view" };
  if (copy) initial.name = (initial.name + " copy").slice(0, 72);
  desk.open(
    node && !copy ? "Edit view brick" : "Make a view brick",
    createViewEditor({
      initial,
      inputs: choices,
      from: node?.from,
      editing: node && !copy,
      download: downloadFile,
      save(spec, from) {
        let id = node?.id;
        if (!id || copy) id = kit.add("review", from);
        else if (node.from !== from) kit.connect(id, from);
        study.active.view.presentations ||= {};
        study.active.view.presentations[id] = spec;
        study.touch();
        render();
        openViewBrick(nodeById(id));
      },
    }),
  );
}

function brickIntroduction(tool, method) {
  const block = el("div", "brick-intro");
  block.append(el("p", "tool-credit", tool), method);
  return block;
}
let screenSequence = 0;
async function openViewBrick(node, startAt) {
  const skill = methodFor(node);
  const loader = skill.interface;
  if (!/^[a-z][a-z0-9-]*$/.test(loader || "")) return;
  const source = kit.artifact(node.from);
  const root = source && rootMaterial(source);
  const spec = viewDefinition(node);
  const content = el("div", "view-brick");
  const hint = el("p", "muted", "Opening view…");
  const seq = ++screenSequence;
  content.append(brickIntroduction(skill.tool, methodDetails(skill)), hint);
  desk.open(spec.name, content);
  if (!root) {
    hint.textContent =
      "Connect this view to material on the workbench, then run any brick that produces its input.";
    return;
  }
  try {
    const view = await import("./interfaces/" + loader + ".js");
    if (seq !== screenSequence || !content.isConnected || !desk.box.open) return;
    const available = allArtifacts().filter(
      (a) => rootMaterial(a) === root && !isType(a, "InterviewReview"),
    );
    hint.replaceWith(
      await view.open({
        source,
        artifacts: available,
        presentation: spec,
        reviewOptions: reviewOptions(startAt),
      }),
    );
    const tools = el("div", "view-tools");
    tools.append(
      action("Edit view brick", "button", () => editViewBrick(node)),
      action("Make a copy", "button", () => editViewBrick(node, true)),
    );
    content.append(tools);
  } catch (error) {
    hint.textContent = error.message || "This view could not open.";
  }
}

function deskIntro(name, tool, description, body) {
  const about = el("details", "details"),
    inner = el("div", "desk-content");
  about.append(el("summary", "", "Methodology"), el("p", "muted", description));
  inner.append(brickIntroduction(tool, about), body);
  desk.open(name, inner);
}
function openResultsDesk() {
  renderResults(true);
  if (!resultWindow.open) resultWindow.showModal();
}
function openStudyBook() {
  deskIntro(
    "Study book",
    "Brickbox · study management",
    "This brick organizes materials and interview kits. Its comparison reports what ran in each interview.",
    studyHost,
  );
  $("study-panel").querySelector("select")?.focus({ preventScroll: true });
}
function openStudyFindings() {
  deskIntro(
    "Study findings",
    "Brickbox · cross-interview findings",
    "Each finding comes from a kept note or an accepted code. Open its source to check the surrounding evidence.",
    renderFindings(study, { openEvidence: openFinding, download: downloadFile }),
  );
}
function openMatchingReview(source, at) {
  const entry = kit.nodes.find(
    (n) => methodFor(n).interface && rootMaterial(kit.artifact(n.from)) === source,
  );
  if (entry) openViewBrick(entry, { sourceId: identity(source), time: at || 0 });
  else {
    const content = renderArtifact(source);
    desk.open(source.label, content);
    const player = content.querySelector("video,audio");
    if (player && Number.isFinite(at)) {
      if (player.readyState >= 1) player.currentTime = at;
      else
        player.addEventListener(
          "loadedmetadata",
          () => {
            player.currentTime = at;
          },
          { once: true },
        );
    }
  }
}

function inspectLayer(id) {
  const source = kit.sources.get(id);
  if (source) {
    desk.open(source.label, sourcePreview(source));
    return;
  }
  const earlier = kit.history.get(id);
  const node = earlier || nodeById(id);
  if (!earlier && !node?.output) return;
  const method = methodFor(node);
  const content = el("div", "desk-content");
  content.append(brickIntroduction(method.tool, methodDetails(method)));
  if (earlier) {
    const artifacts = [...kit.history.values()]
      .map((entry) => entry.artifact)
      .concat(allArtifacts());
    content.append(renderArtifact(earlier.artifact, { artifacts }));
  } else {
    content.append(previewOutput(node));
  }
  desk.open(method.label + (earlier ? " · earlier result" : ""), content);
}

function outputCard(node, range) {
  const method = methodFor(node);
  const card = el("article", "result-card");
  card.append(
    el("h3", "", method.label),
    brickIntroduction(method.tool, methodDetails(method)),
    el("p", "result-source", "From " + labelOf(node.from)),
    previewOutput(node, range),
  );
  addSourceLink(node, card);
  card.append(exportActions(node));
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
    empty.append(
      icon("text"),
      document.createTextNode(
        study.active
          ? "Run a brick to see what it found."
          : "Add an interview folder and material to start a flow.",
      ),
    );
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

$("close").addEventListener("click", closeDialog);
$("dialog").addEventListener("close", () => {
  for (const media of $("dialog-body").querySelectorAll("video,audio")) media.pause();
});
const study = createStudy({ canSwitch: () => !busy(), onActivate: activateInterview });
const desk = createWorkspaceWindow();
const resultWindow = el("dialog", "workspace-window");
resultWindow.id = "result-window";
resultWindow.setAttribute("aria-label", "Compare and export results");
const resultHeader = el("header", "workspace-head");
resultHeader.append(
  el("h2", "", "Compare results"),
  action("Back to workbench", "plain", () => resultWindow.close()),
);
const resultBody = el("div", "workspace-body");
const resultMethod = el("details", "details");
resultMethod.append(
  el("summary", "", "Methodology"),
  el("p", "", "Compare results from the same input and reopen the supporting source."),
);
resultBody.append(brickIntroduction("Brickbox · result comparison", resultMethod), $("results"));
resultWindow.append(resultHeader, resultBody);
document.body.append(resultWindow);
resultWindow.addEventListener("close", () =>
  resultWindow.querySelectorAll("video,audio").forEach((m) => m.pause()),
);
const studyHost = el("div");
studyHost.id = "study-panel";
mountStudy(studyHost, study, { openDetails: true });
function openGoal() {
  const panel = mountGoalEditor(study).element;
  const guide = link("Research goal method card", "./skills/research-goal/SKILL.md");
  const notes = el("details", "details");
  notes.append(
    el("summary", "", "Methodology"),
    el(
      "p",
      "",
      "Name the people, the situation and what you want to understand. Check that the question leaves room for an unexpected answer.",
    ),
    guide,
  );
  const inner = el("div", "desk-content");
  inner.append(brickIntroduction("Researcher · versioned study goal", notes), panel);
  desk.open("Research goal", inner);
}
function openLayers(interview) {
  const host = el("div", "layer-body");
  const count = el("span", "count"),
    list = el("div");
  count.id = "layers-count";
  list.id = "layers-list";
  host.append(count, list);
  createLayersRail(host, {
    inspect: inspectLayer,
    branch(from, skillId) {
      if (busy() || !kit.compatible(skillId, from)) return;
      const id = kit.add(skillId, from);
      desk.close();
      boardUI.revealMethod(interview, id);
    },
  }).update(kit, { busy: busy(), history: [...kit.history.values()] });
  desk.open(interview.name + " · Evidence layers", host);
}
function rewire(interview, node, from) {
  const affected = interview.kit.connect(node.id, from);
  for (const id of affected) {
    interview.settings.delete(id);
    interview.reviews.delete(id);
  }
  comparison = null;
  study.touch();
  render();
}
boardUI = createResearchBoard({
  study,
  busy,
  openDialog,
  closeDialog,
  desk,
  announce,
  openLayers,
  runControl,
  openBrick: (node) => nodeDialog(node.id),
  rewire,
  removeNode,
  openSource: (source) => desk.open(source.label, sourcePreview(source)),
  reviseMaterial: () => materialDialog(document.body, study, true),
  utility: {
    goal: openGoal,
    findings: openStudyFindings,
    results: openResultsDesk,
    study: openStudyBook,
  },
  checkpoint: (node) => wantsCheck(node),
  toggleCheckpoint(node) {
    checks.set(node.id, !wantsCheck(node));
    study.touch();
    render();
  },
});
study.subscribe(() => boardUI.refresh());
try {
  const storageStatus = $("board-local-status");
  await openLocalStudy(study, {
    createInitial: async () => {
      study.title = "Station interview study";
      study.addInterview({ name: "Station interview", sources: await loadSample(), initial: true });
      seedInterviewBoard(study);
    },
    onStatus(message, state) {
      storageStatus.dataset.state = state;
      storageStatus.textContent = message;
      if (state === "error" || state === "conflict") storageStatus.setAttribute("role", "alert");
      else storageStatus.removeAttribute("role");
    },
  });
  $("app").hidden = false;
  $("boot").hidden = true;
  boardUI.start();
  const openLinkedPane = () => {
    const name = location.hash.slice(1);
    if (name === "findings") openStudyFindings();
    if (name === "review") {
      const node = kit.nodes.find((n) => methodFor(n).interface);
      if (node) openViewBrick(node);
      else editViewBrick();
    }
  };
  openLinkedPane();
  window.addEventListener("hashchange", openLinkedPane);
} catch (error) {
  $("boot").replaceChildren(
    el("p", "notice", error.message || "Studio could not open this board."),
    action("Try again", "button", () => location.reload()),
  );
}
