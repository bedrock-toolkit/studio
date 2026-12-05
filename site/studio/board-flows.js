import { setPileDrag } from "./board-file-inputs.js";
import { catalog } from "./engine.js";
import { interviewArtifacts } from "./layers-ui.js";
import { fileRole } from "./board-materials.js";

const methods = new Map(catalog.map((method) => [method.id, method]));
const svgNS = "http://www.w3.org/2000/svg";
const folderKey = (interview) => "folder:" + interview.id;
const collectionKey = (interview) => "collection:" + interview.id;
const methodKey = (interview, id) => "method:" + interview.id + ":" + id;
const sizes = {
  folder: 224,
  method: 240,
  height: 100,
  gapX: 88,
  gapY: 52,
  laneGap: 104,
};

function nameOf(entry) {
  if (entry.kind === "board-file") return entry.item.name;
  if (entry.kind === "file-folder") return entry.item.title;
  if (entry.kind === "flow-brick") return methods.get(entry.item.skillId).label;
  if (entry.kind === "folder") return entry.interview.name;
  if (entry.kind === "collection") return "Collected files";
  return (
    entry.interview.view?.presentations?.[entry.node.id]?.name ||
    methods.get(entry.node.skillId).label
  );
}

const resultName = (entry) =>
  (entry.method?.id === "select-frames" && entry.artifact.value.name) || entry.artifact.label;

function collectionSummary(interview) {
  const materials = interviewArtifacts(interview);
  const originals = materials.filter((entry) => entry.kind === "file" && !entry.earlier);
  const produced = materials.filter((entry) => entry.kind === "result");
  const current = produced.filter((entry) => !entry.earlier);
  // Node order can differ from execution order after a rerun or board edit.
  const finished = (entry) => entry.artifact.provenance["prov:wasGeneratedBy"]?.["prov:endedAtTime"] || "";
  const latest = current.reduce((last, entry) => !last || finished(entry) >= finished(last) ? entry : last, null);
  return {
    originals: originals.length,
    results: current.length,
    latest: latest ? resultName(latest) : "",
    earlier: produced.length - current.length,
    waiting: interview.kit.nodes.some((node) =>
      !methods.get(node.skillId).interface && !node.output && interview.kit.isAttached(node.id)),
  };
}

// Use the same rule for a fresh layout and a restored, hand-arranged flow.
export function collectionPosition(entries) {
  const sources = entries.filter((entry) => entry.kind === "folder" || (entry.kind === "method" && !entry.afterCollection));
  const producers = sources.filter((entry) => entry.node && !methods.get(entry.node.skillId).interface &&
    entry.interview.kit.isAttached(entry.node.id));
  const rows = producers.length ? producers : sources;
  return {
    x: Math.max(...sources.map((entry) => entry.x + entry.width)) + sizes.gapX,
    y: (Math.min(...rows.map((entry) => entry.y)) + Math.max(...rows.map((entry) => entry.y))) / 2,
  };
}

// Keep the first path straight. Each additional branch gets a row of its
// own, including loose bricks. Follow actual parent IDs even when a parent
// was added later. A new interview begins below every leaf of the last one.
export function describeFlows(study, { x = 0, y = 0 } = {}) {
  const entries = [];
  for (const interview of study.interviews) {
    const { nodes, sources } = interview.kit;
    const start = entries.length;
    entries.push({
      key: folderKey(interview),
      kind: "folder",
      interview,
      x,
      y,
      width: sizes.folder,
      height: sizes.height,
    });
    const children = new Map(nodes.map((node) => [node.id, []]));
    const connectedRoots = [],
      looseRoots = [];
    for (const node of nodes) {
      if (children.has(node.from)) children.get(node.from).push(node);
      else (sources.has(node.from) ? connectedRoots : looseRoots).push(node);
    }
    const queue = [...connectedRoots, ...looseRoots]
      .reverse()
      .map((node) => ({ node, depth: 0, afterCollection: node.skillId === "select-frames" }));
    const downstream = [];
    let leaves = 0;
    while (queue.length) {
      const { node, depth, afterCollection } = queue.pop();
      const entry = {
        key: methodKey(interview, node.id),
        kind: "method",
        interview,
        node,
        x: x + sizes.folder + sizes.gapX + depth * (sizes.method + sizes.gapX),
        y: y + leaves * (sizes.height + sizes.gapY),
        width: sizes.method,
        height: sizes.height,
        afterCollection,
      };
      entries.push(entry);
      if (afterCollection) downstream.push({ entry, depth });
      const branches = children.get(node.id);
      if (!branches.length) leaves++;
      for (let i = branches.length - 1; i >= 0; i--) {
        const child = branches[i];
        const fromCollection = child.skillId === "select-frames" && !afterCollection;
        queue.push({
          node: child,
          depth: fromCollection ? 0 : depth + 1,
          afterCollection: afterCollection || fromCollection,
        });
      }
    }
    const collection = {
      key: collectionKey(interview),
      kind: "collection",
      interview,
      ...collectionPosition(entries.slice(start)),
      width: 244,
      height: 110,
      summary: collectionSummary(interview),
    };
    entries.push(collection);
    for (const { entry, depth } of downstream) {
      entry.x = collection.x + collection.width + sizes.gapX + depth * (sizes.method + sizes.gapX);
    }
    y +=
      Math.max(1, leaves) * (sizes.height + sizes.gapY) +
      sizes.laneGap -
      sizes.gapY;
  }
  return entries;
}

// These are stored artifacts, including earlier results kept by the engine.
export function filePiles(study) {
  const piles = new Map();
  for (const interview of study.interviews) {
    for (const artifact of interviewArtifacts(interview)) {
      if (artifact.kind === "file" && artifact.earlier) continue;
      const key =
        artifact.kind === "file" ? folderKey(interview) : methodKey(interview, artifact.nodeId);
      if (!piles.has(key)) piles.set(key, []);
      piles.get(key).push(artifact);
    }
  }
  return piles;
}

function sourceKey(interview, node) {
  return interview.kit.sources.has(node.from)
    ? folderKey(interview)
    : methodKey(interview, node.from);
}

export function flowEdges(study) {
  return study.interviews.flatMap((interview) =>
    interview.kit.nodes
      .filter((node) => node.from)
      .map((node) => ({
        from: sourceKey(interview, node),
        to: methodKey(interview, node.id),
        inputId: node.from,
      })),
  );
}

function svgElement(tag, attributes = {}) {
  const element = document.createElementNS(svgNS, tag);
  for (const [name, value] of Object.entries(attributes))
    element.setAttribute(name, value);
  return element;
}

function textElement(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

export function brickGlyph(name) {
  const svg = svgElement("svg", {
    viewBox: "0 0 24 24",
    "aria-hidden": "true",
    focusable: "false",
  });
  if (name === "folder") {
    svg.append(
      svgElement("path", {
        d: "M3 8V5.8C3 4.8 3.8 4 4.8 4H10l2.2 2.5H19c1.1 0 2 .9 2 2V18c0 1.1-.9 2-2 2H5c-1.1 0-2-.9-2-2V8Zm0 .5h18",
      }),
    );
  } else
    svg.append(
      svgElement("use", {
        href: "#i-" + name,
      }),
    );
  return svg;
}

// These results describe the material differently from the tool that made it.
const resultIcons = { InterviewTranscript: "text", PitchTrack: "pitch", AudioSamples: "audio" };

export function updateFilePile(button, entry, pile) {
  button.hidden = !pile;
  const current = pile?.filter(item => !item.earlier) || [];
  setPileDrag(button, current.map(item => item.canonical));
  if (!pile) return;
  const count = pile.length;
  const folder = entry.kind === "folder";
  const front = pile.find((item) => !item.earlier) || pile.at(-1);
  const versions = !folder && !front.earlier && count > 1;
  const noun = folder ? "file" : front.earlier ? "earlier result" : "result";
  const label = versions
    ? "Result · " + count + " versions"
    : count + " " + noun + (count === 1 ? "" : "s");
  const action = versions
    ? "Open current result from " + nameOf(entry) + " (" + count + " versions)"
    : "Open " + label + (folder ? " in " : " from ") + nameOf(entry);
  const names = folder
    ? pile.slice(0, 3).map(({ artifact }) => artifact.value.name || artifact.label)
    : [resultName(front) + (count > 1 ? " · version " + front.version : "")];
  if (folder && count > names.length) names.push("and " + (count - names.length) + " more");
  const title = [action, ...names, ...(current.length ? ["Drag to a machine"] : [])].join("\n");
  const icon = folder
    ? fileRole(front.artifact)[1]
    : resultIcons[front.artifact.type.split("#").at(-1)] || front.method.id;
  if (button.title === title && button.dataset.icon === icon) return;
  button.dataset.depth = Math.min(count, 3);
  button.dataset.icon = icon;
  button.title = title;
  button.setAttribute("aria-label", action);
  const sheet = textElement("span", "pile-sheet", "");
  sheet.append(brickGlyph(icon), document.createTextNode(label));
  button.replaceChildren(sheet);
}

const choiceLabels = {
  "select-frames": "Choose frames",
  quotes: "Choose a turn",
  "code-passages": "Code passages",
  "label-speakers": "Label speakers",
  "propose-codes": "Request suggestions",
  "review-codes": "Review suggestions",
};

function pausesForReview(interview, node) {
  return !methods.get(node.skillId).interface &&
    (interview.reviewFlags.get(node.id) ?? node.skillId === "transcribe");
}

function methodState(interview, node) {
  const method = methods.get(node.skillId),
    { kit } = interview;
  if (method.interface) return ["view", "Open view"];
  if (node.status === "running")
    return [
      "running",
      Number.isFinite(node.fraction)
        ? Math.round(node.fraction * 100) + "% complete"
        : "Running",
    ];
  if (node.status === "error") return ["attention", "Needs attention"];
  if (node.output) {
    if (interview.reviews.get(node.id) === node.output.id)
      return ["done", "Checked"];
    if (pausesForReview(interview, node))
      return ["attention", "Check result"];
    return ["done", "Done"];
  }
  if (!node.from) return ["attention", "Connect input"];
  if (!kit.isAttached(node.id)) return ["waiting", "Missing connection"];
  const input = kit.artifact(node.from);
  if (!input) return ["waiting", "Waiting for input"];
  const parent = kit.nodes.find((candidate) => candidate.id === node.from);
  if (
    parent?.output &&
    pausesForReview(interview, parent) &&
    interview.reviews.get(parent.id) !== parent.output.id
  )
    return ["waiting", "Waiting for check"];
  const saved = interview.settings.get(node.id);
  const choice = !saved?.inputId || saved.inputId === input.id ? saved : null;
  let needsChoice = false;
  switch (node.skillId) {
    case "select-frames":
      needsChoice = true;
      break;
    case "quotes":
      needsChoice =
        input.value.turns.length > 0 && !Number.isInteger(choice?.index);
      break;
    case "code-passages":
      needsChoice = !Array.isArray(choice?.annotations);
      break;
    case "label-speakers":
      needsChoice = !Array.isArray(choice?.assignments);
      break;
    case "propose-codes":
      needsChoice = !choice?.response;
      break;
    case "review-codes":
      needsChoice =
        !Array.isArray(choice?.decisions) || choice.proposalId !== input.id;
      break;
  }
  return needsChoice
    ? ["action", choiceLabels[node.skillId]]
    : ["ready", "Ready"];
}

function materialType(source) {
  const kind = source.type.split("#").at(-1);
  return (
    {
      InterviewVideo: "Video",
      InterviewTranscript: "Transcript",
      AudioRecording: "Audio",
      SupportingFile: "Reference file",
    }[kind] || "Material"
  );
}

function folderSummary(kit) {
  const kinds = new Set([...kit.sources.values()].map(materialType));
  return [...kinds].join(" · ") || "Add interview material";
}

function collectionFace(entry) {
  const { originals, results, earlier, latest, waiting } = entry.summary;
  const face = document.createElement("span");
  face.className = "collection-face";
  const jacket = svgElement("svg", {
    class: "collection-jacket", viewBox: "0 0 244 110", "aria-hidden": "true", focusable: "false",
    preserveAspectRatio: "none",
  });
  jacket.append(svgElement("path", {
    class: "collection-back",
    d: "M1 106V10Q1 7 4 7h15l5-5h65l7 6h143q3 0 3 3v95z",
  }));
  if (originals || results || earlier) {
    jacket.append(svgElement("path", {
      class: "collection-paper", d: "M9 29V15l3-3 100 1 1-3 115 3 2 17z",
    }));
  }
  jacket.append(svgElement("path", {
    class: "collection-pocket",
    d: "M1 21q0-3 3-3h87l8-5h140q3 0 3 3v89q0 3-4 3H5q-4 0-4-4z",
  }));
  const counts = originals + (originals === 1 ? " original" : " originals") +
    " · " + results + (results === 1 ? " result" : " results");
  const detail = latest ? "Latest · " + latest
    : earlier ? earlier + (earlier === 1 ? " earlier result" : " earlier results")
    : waiting ? "Results arrive as bricks finish."
    : originals ? "No results yet." : "Open to add a file.";
  const title = textElement("strong", "flow-name", "Collected files");
  const summary = textElement("span", "collection-counts", counts);
  const preview = textElement("span", "collection-preview", detail);
  preview.title = detail;
  const contents = document.createElement("span");
  contents.className = "collection-contents";
  contents.append(title, summary, preview);
  face.append(jacket, contents);
  return face;
}

function frameMaterialSummary(interview, node) {
  if (!node.from) return "Choose an interview recording";
  const used = node.output?.value.usedIds || [];
  const kinds = new Set(interviewArtifacts(interview)
    .filter((e) => used.includes(e.canonical))
    .map((e) => ({
      InterviewTranscript: "transcript", SpeakerTurns: "speaker turns", PitchTrack: "pitch"
    })[e.artifact.type.split("#").at(-1)]).filter(Boolean));
  return ["Recording", ...kinds].join(" + ");
}

export function renderFlowFace(entry) {
  if (entry.kind === "collection") return collectionFace(entry);
  const { interview, node } = entry;
  const folder = entry.kind === "folder";
  const method = folder ? null : methods.get(node.skillId);
  const face = document.createElement("span");
  face.className = "flow-face";
  face.dataset.color = method?.color || "folder";
  const symbol = document.createElement("span");
  symbol.className = "flow-symbol";
  symbol.append(brickGlyph(folder ? "folder" : node.skillId));
  const title = textElement("strong", "flow-name", nameOf(entry));
  title.title = title.textContent;
  const implementation = textElement(
    "span",
    "flow-implementation",
    folder ? folderSummary(interview.kit) :
      node.skillId === "select-frames" ? frameMaterialSummary(interview, node) : method.tool || method.label,
  );
  implementation.title = implementation.textContent;
  face.append(symbol, title, implementation);
  if (folder) return face;
  const [kind, label] = methodState(interview, node);
  const state = textElement("span", "flow-state", label);
  state.dataset.state = kind;
  if (kind === "done" || kind === "attention")
    state.prepend(brickGlyph(kind === "done" ? "check" : "alert"));
  const statusLine = document.createElement("span");
  statusLine.className = "flow-status-line";
  statusLine.id = "flow-status-" + entry.key;
  statusLine.append(state);
  if (pausesForReview(interview, node)) {
    const setting = textElement("span", "flow-review-setting", "Pauses for review");
    setting.title = "Connected bricks wait until you approve this result.";
    statusLine.append(setting);
  }
  face.append(statusLine);
  if (kind === "running") {
    const progress = document.createElement("span");
    progress.className = "flow-progress";
    progress.setAttribute("aria-hidden", "true");
    if (Number.isFinite(node.fraction))
      progress.style.setProperty("--flow-progress", String(node.fraction));
    else progress.classList.add("indeterminate");
    face.append(progress);
  }
  return face;
}

const portInfo = new WeakMap();

function portCenter(port) {
  const face = port.parentElement.getBoundingClientRect();
  return {
    x: port.dataset.flowPort === "input" ? face.left : face.right,
    y: face.top + face.height / 2,
  };
}

function availableConnection(output, input) {
  if (output.interview !== input.interview || !input.node) return false;
  const { kit } = input.interview;
  if (output.node) return kit.canConnect(input.node.id, output.node.id);
  return [...kit.sources.keys()].some((id) =>
    kit.canConnect(input.node.id, id),
  );
}

function bezier(start, end) {
  const reach = Math.min(120, Math.max(0, (end.x - start.x) * 0.5));
  return (
    "M" +
    start.x +
    " " +
    start.y +
    " C" +
    (start.x + reach) +
    " " +
    start.y +
    " " +
    (end.x - reach) +
    " " +
    end.y +
    " " +
    end.x +
    " " +
    end.y
  );
}

// A tap or keyboard activation chooses an endpoint. Dragging uses the same
// callbacks, so the caller still owns input selection when a folder offers
// several compatible sources.
function addPort(entry, direction, chooseInput, chooseOutput) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "board-port";
  button.dataset.boardControl = "";
  button.dataset.flowPort = direction;
  const name =
    nameOf(entry) + (entry.node ? " in " + entry.interview.name : "");
  const label =
    direction === "input"
      ? "Connect an input to " + name
      : "Connect from " + name;
  button.setAttribute("aria-label", label);
  button.title = label;
  const choose = direction === "input" ? chooseInput : chooseOutput;
  portInfo.set(button, { entry, direction, choose });
  let suppressClick = false;
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    if (!suppressClick || !event.detail) choose?.(entry, event);
    suppressClick = false;
  });
  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.stopPropagation();
    const id = event.pointerId,
      startX = event.clientX,
      startY = event.clientY;
    let overlay,
      path,
      hovered,
      valid = false;
    function move(e) {
      if (e.pointerId !== id) return;
      if (!overlay && Math.hypot(e.clientX - startX, e.clientY - startY) < 6)
        return;
      if (!overlay) {
        overlay = svgElement("svg", {
          class: "flow-drag-line",
          "aria-hidden": "true",
        });
        path = svgElement("path");
        overlay.append(path);
        document.body.append(overlay);
      }
      const hit = document.elementFromPoint(e.clientX, e.clientY);
      const opposite = direction === "output" ? "input" : "output";
      const other =
        hit?.closest('[data-flow-port="' + opposite + '"]') ||
        hit
          ?.closest(".board-item")
          ?.querySelector('[data-flow-port="' + opposite + '"]');
      hovered?.classList.remove("flow-port-target", "flow-port-blocked");
      hovered = other && other !== button ? other : null;
      const target = hovered && portInfo.get(hovered);
      let end = { x: e.clientX, y: e.clientY };
      valid =
        !!target &&
        (direction === "output"
          ? availableConnection(entry, target.entry)
          : availableConnection(target.entry, entry));
      if (hovered) {
        hovered.classList.add(valid ? "flow-port-target" : "flow-port-blocked");
        end = portCenter(hovered);
      }
      const start = portCenter(button);
      path.setAttribute(
        "d",
        direction === "input" ? bezier(end, start) : bezier(start, end),
      );
      e.preventDefault();
    }
    function clear() {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", keydown);
      hovered?.classList.remove("flow-port-target", "flow-port-blocked");
      if (overlay) {
        suppressClick = true;
        setTimeout(() => {
          suppressClick = false;
        }, 0);
        overlay.remove();
      }
    }
    function cancel() {
      clear();
    }
    function keydown(e) {
      if (e.key === "Escape") cancel();
    }
    function finish(e) {
      if (e.pointerId !== id) return;
      if (e.type === "pointerup" && overlay) move(e);
      clear();
      if (e.type !== "pointerup" || !overlay || !valid || !hovered) return;
      const target = portInfo.get(hovered);
      if (direction === "output") {
        chooseOutput?.(entry, e);
        target.choose?.(target.entry, e);
      } else {
        target.choose?.(target.entry, e);
        chooseInput?.(entry, e);
      }
    }
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", keydown);
  });
  return button;
}

export function flowPorts(entry, { chooseInput, chooseOutput }) {
  const fragment = document.createDocumentFragment();
  if (entry.kind === "method")
    fragment.append(addPort(entry, "input", chooseInput, chooseOutput));
  if (entry.kind === "folder" || entry.kind === "method")
    fragment.append(addPort(entry, "output", chooseInput, chooseOutput));
  return fragment;
}

function wirePath(source, target) {
  const a = { x: source.x + source.width, y: source.y + source.height / 2 };
  const b = { x: target.x, y: target.y + target.height / 2 };
  const halfway = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  if (a.x <= b.x) return { path: bezier(a, b), handle: halfway };

  // With fixed left/right ports, a backward connection needs a turn. Use
  // the gap between rows whenever possible, instead of circling both rows.
  const sourceBottom = source.y + source.height, targetBottom = target.y + target.height;
  let lane;
  if (sourceBottom < target.y) lane = (sourceBottom + target.y) / 2;
  else if (targetBottom < source.y) lane = (targetBottom + source.y) / 2;
  else {
    const top = Math.min(source.y, target.y) - 20;
    const bottom = Math.max(sourceBottom, targetBottom) + 20;
    lane = halfway.y - top < bottom - halfway.y ? top : bottom;
  }
  const exit = a.x + 17, enter = b.x - 17;
  const points = [a, {x:exit, y:a.y}, {x:exit, y:lane}, {x:enter,y:lane}, {x:enter,y:b.y}, b];
  let path = 'M' + a.x + ' ' + a.y;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i-1], p = points[i], next = points[i+1];
    const radius = Math.min(8, Math.hypot(p.x-prev.x,p.y-prev.y)/2, Math.hypot(next.x-p.x,next.y-p.y)/2);
    const before = [p.x + Math.sign(prev.x-p.x)*radius, p.y + Math.sign(prev.y-p.y)*radius];
    const after = [p.x + Math.sign(next.x-p.x)*radius, p.y + Math.sign(next.y-p.y)*radius];
    path += ' L' + before.join(' ') + ' Q' + p.x + ' ' + p.y + ' ' + after.join(' ');
  }
  return { path: path + ' L' + b.x + ' ' + b.y, handle: { x: halfway.x, y: lane } };
}

const boards = new WeakMap();
function newWire(parent) {
  const group = svgElement("g", {
    class: "flow-edge",
    "data-board-control": "",
  });
  const line = svgElement("path", {
    class: "flow-wire",
    "aria-hidden": "true",
  });
  const activity = svgElement("path", {
    class: "flow-current",
    "aria-hidden": "true",
  });
  const hit = svgElement("path", {
    class: "flow-wire-hit",
    "aria-hidden": "true",
  });
  const handle = svgElement("g", {
    class: "flow-disconnect",
    role: "button",
    tabindex: "0",
  });
  const control = svgElement("circle", { r: "9", class: "flow-wire-disc" });
  const mark = svgElement("path", {
    d: "M-3 -3 3 3 M3 -3 -3 3",
    class: "flow-wire-cross",
  });
  const target = svgElement("circle", { r: "22", class: "flow-wire-touch" });
  const tooltip = svgElement("title");
  const marker = svgElement("g", { class: "flow-wire-marker" });
  marker.append(control, mark);
  handle.append(tooltip, marker, target);
  const caption = svgElement("g", {
    class: "flow-wire-label",
    "aria-hidden": "true",
  });
  const backing = svgElement("rect", { y: -9, height: 18, rx: 3 });
  const typeText = svgElement("text", { "text-anchor": "middle", y: 4 });
  caption.append(backing, typeText);
  const sourceTitle = svgElement("title");
  hit.append(sourceTitle);
  group.append(line, activity, caption, hit, handle);
  parent.append(group);
  const wire = {
    group,
    line,
    activity,
    hit,
    handle,
    tooltip,
    sourceTitle,
    caption,
    backing,
    typeText,
    labelWidth: 0,
  };
  hit.addEventListener("click", (e) => {
    e.stopPropagation();
    handle.focus({ preventScroll: true });
  });
  function disconnect(e) {
    e.stopPropagation();
    if (wire.handle.getAttribute("aria-disabled") !== "true")
      wire.remove(wire.entry.interview, wire.entry.node);
  }
  handle.addEventListener("click", disconnect);
  handle.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      disconnect(e);
    }
    if (e.key === "Escape") handle.blur();
  });
  return wire;
}

// A filing trail documents where an artifact appears. It has no graph
// input, port or disconnect action. Route it away from processing sockets.
function filingPath(source, folder, obstacles) {
  const sx = source.x + 29;
  const forward = folder.x + folder.width / 2 >= sx ? 1 : -1;
  const tx = forward === 1 ? folder.x + 1 : folder.x + folder.width - 1;
  const ty = folder.y + folder.height * 0.72;
  const trunk = tx - forward * 22;
  const lo = Math.min(sx, trunk), hi = Math.max(sx, trunk);
  function crossings(y) {
    return obstacles.filter((other) =>
      other !== source && other !== folder && other.kind !== "section" &&
      hi > other.x && lo < other.x + other.width && y > other.y - 5 && y < other.y + other.height + 5).length;
  }
  const below = source.y + source.height + 29;
  const above = source.y - 27;
  const under = crossings(below) <= crossings(above);
  const lane = under ? below : above;
  const sy = under ? source.y + source.height : source.y;
  // A separate arrowhead stays solid when the filing trail is dotted.
  return {
    path: "M" + sx + " " + sy + "V" + lane + "H" + trunk + "V" + ty + "H" + tx,
    arrow: "M" + (tx - forward * 5) + " " + (ty - 3) + "l" + (forward * 4) + " 3 " + (-forward * 4) + " 3",
  };
}

function drawCollections(board, entries, byKey) {
  const used = new Set();
  const producers = new Set();
  function draw(entry, collection, saved) {
    used.add(entry.key);
    let trail = board.trails.get(entry.key);
    if (!trail) {
      const group = svgElement("g", { class: "collection-trail", role: "img" });
      const path = svgElement("path", { class: "collection-route" });
      const arrow = svgElement("path", { class: "collection-arrow" });
      group.append(path, arrow);
      group.dataset.from = entry.key;
      group.dataset.to = collection.key;
      board.filing.append(group);
      trail = { group, path, arrow };
      board.trails.set(entry.key, trail);
    }
    const route = filingPath(entry, collection, entries);
    trail.path.setAttribute("d", route.path);
    trail.arrow.setAttribute("d", route.arrow);
    trail.group.dataset.state = saved ? "filed" : "expected";
    trail.group.setAttribute("aria-label", entry.kind === "folder"
      ? "Original files in " + entry.interview.name + " are in Collected files"
      : (saved ? entry.node.output.label + " from " + nameOf(entry) + " is" : nameOf(entry) + " will put its result") +
        " in Collected files for " + entry.interview.name);
  }
  for (const entry of entries) {
    if (entry.kind !== "method" || entry.afterCollection || methods.get(entry.node.skillId).interface) continue;
    if (!entry.node.output && !entry.interview.kit.isAttached(entry.node.id)) continue;
    const collection = byKey.get(collectionKey(entry.interview));
    if (collection) {
      producers.add(entry.interview);
      draw(entry, collection, Boolean(entry.node.output));
    }
  }
  for (const entry of entries) {
    if (entry.kind !== "collection" || producers.has(entry.interview) || !entry.summary.originals) continue;
    const folder = byKey.get(folderKey(entry.interview));
    if (folder) draw(folder, entry, true);
  }
  for (const [key, trail] of board.trails) {
    if (!used.has(key)) {
      trail.group.remove();
      board.trails.delete(key);
    }
  }
}

export function drawBoardEdges(svg, entries, remove) {
  let board = boards.get(svg);
  if (!board) {
    const layer = svgElement("g", { class: "flow-wires" });
    const filing = svgElement("g", { class: "collection-trails" });
    svg.append(filing, layer);
    svg.style.overflow = "visible";
    board = { layer, filing, wires: new Map(), trails: new Map() };
    boards.set(svg, board);
  }
  const byKey = new Map(entries.map((entry) => [entry.key, entry]));
  drawCollections(board, entries, byKey);
  const used = new Set();
  for (const entry of entries) {
    if (entry.kind !== "method" || !entry.node.from) continue;
    const source = byKey.get(entry.sourceFileKey || sourceKey(entry.interview, entry.node));
    if (!source) continue;
    used.add(entry.key);
    let wire = board.wires.get(entry.key);
    if (!wire) {
      wire = newWire(board.layer);
      board.wires.set(entry.key, wire);
    }
    const material =
      (entry.sourceFileKey || source.kind === "folder" || source.kind === "file-folder")
        ? entry.interview.kit.sources.get(entry.node.from)
        : null;
    const collected = material && entry.node.skillId === "select-frames"
      ? byKey.get(collectionKey(entry.interview)) : null;
    const type =
      material && (collected || entry.interview.kit.sources.size > 1)
        ? materialType(material)
        : "";
    if (wire.typeText.textContent !== type) {
      wire.typeText.textContent = type;
      wire.labelWidth = type
        ? Math.ceil(wire.typeText.getComputedTextLength()) + 10
        : 0;
      wire.backing.setAttribute("width", wire.labelWidth);
      wire.backing.setAttribute("x", -wire.labelWidth / 2);
    }
    const { path, handle } = wirePath(collected || source, entry);
    wire.caption.setAttribute("visibility", type ? "visible" : "hidden");
    wire.caption.setAttribute(
      "transform",
      "translate(" + handle.x + " " + (handle.y - 12) + ")",
    );
    wire.entry = entry;
    wire.remove = remove;
    wire.group.dataset.to = entry.key;
    wire.group.dataset.from = source.key;
    wire.group.classList.toggle("running", entry.node.status === "running");
    for (const element of [wire.line, wire.activity, wire.hit])
      element.setAttribute("d", path);
    wire.handle.setAttribute(
      "transform",
      "translate(" + handle.x + " " + handle.y + ")",
    );
    const sourceName =
      material?.value.name || material?.label || nameOf(source);
    const description = sourceName + (collected ? " from Collected files" : "") + " → " + nameOf(entry);
    wire.sourceTitle.textContent = description;
    const label = "Disconnect " + sourceName + " from " + nameOf(entry);
    wire.tooltip.textContent = label;
    wire.handle.setAttribute("aria-label", label);
    wire.handle.setAttribute(
      "aria-disabled",
      String(entry.node.status === "running" || !remove),
    );
  }
  for (const [key, wire] of board.wires)
    if (!used.has(key)) {
      wire.group.remove();
      board.wires.delete(key);
    }
}

// Free-positioned bricks use the same routing and keyboard-accessible disconnect controls.
const nativeLayers = new WeakMap();
export function drawNativeEdges(svg, entries, disconnect, locked) {
  let layer = nativeLayers.get(svg);
  if (!layer) {
    const group = svgElement("g", {class: "native-wires"});
    svg.append(group);
    layer = {group, wires: new Map()};
    nativeLayers.set(svg, layer);
  }
  const byId = new Map(Array.from(entries.values()).filter(e => e.kind === "flow-brick").map(e => [e.item.id, e]));
  const used = new Set();
  for (const [id, child] of byId) {
    const parent = byId.get(child.item.from);
    if (!parent) continue;
    used.add(id);
    let wire = layer.wires.get(id);
    if (!wire) {
      wire = newWire(layer.group);
      wire.caption.remove();
      layer.wires.set(id, wire);
    }
    const route = wirePath(parent, child);
    for (const element of [wire.line, wire.activity, wire.hit]) element.setAttribute("d",route.path);
    wire.handle.setAttribute("transform", "translate(" + route.handle.x + " " + route.handle.y + ")");
    wire.entry = {node:child.item};
    wire.remove = (_, item) => disconnect(item);
    const description = "Disconnect " + methods.get(parent.item.skillId).label + " from " + methods.get(child.item.skillId).label;
    wire.tooltip.textContent = description;
    wire.sourceTitle.textContent = description;
    wire.handle.setAttribute("aria-label",description);
    wire.handle.setAttribute("aria-disabled",String(locked(id)));
    wire.group.dataset.to = id;
    wire.group.dataset.from = parent.item.id;
  }
  for (const [id, wire] of layer.wires) if (!used.has(id)) {
    wire.group.remove(); layer.wires.delete(id);
  }
}
