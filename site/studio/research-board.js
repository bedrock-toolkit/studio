import { projectMenu } from "./project-menu.js";
import { getFactoryBrick, isInstalledBrick, loadFactoryShelf } from "./factory-board.js";
import { catalog, typeLabel } from "./engine.js";
import { resizeHandle } from "./board-resize.js";
import { createBoardMenu } from "./board-menu.js";
import { createBoardText, isBoardText } from "./board-text.js";
import { createBoardAuthoring } from "./board-authoring.js";
import { createNativeFlow } from "./board-native-flow.js";
import { createBoardFileSpace } from "./board-file-space.js";
import { boardFileDragType, boardFolderDragType, tileDragType } from "./board-file-inputs.js";
import { addReviewBrick } from "./board-review-intake.js";
import { machineSkills, starterMachines } from "./machine-runner.js";
import { assignFrame, fitFrames, frameAt, isBrick, owningFrame, updateFrameMembers } from "./board-frames.js";
import { snapPoint } from "./board-grid.js";
import { createBoardCamera } from "./board-camera.js";
import {
  describeFlows,
  drawBoardEdges,
  filePiles,
  flowPorts,
  renderFlowFace,
  updateFilePile,
} from "./board-flows.js";
import { addFrameFlow, addItem, place, removeItem, setCamera } from "./board-model.js";
import { migrateWorkbenchSections } from "./board-migration.js";
import {
  boardObjectLabel,
  boardObjectKind,
  createBoardObject,
  defaultObjectSize,
  editBoardObject,
  renderBoardObject,
} from "./board-objects.js";
import { sourceChoiceLabel } from "./board-materials.js";
import { createLibrary } from "./board-library.js";

const methods = new Map(catalog.map((m) => [m.id, m]));
const looseSkills = new Set(machineSkills.map((skill) => skill.id));
const isFileItem = (item) => item && ["board-file", "file-folder"].includes(item.kind);
const $ = (id) => document.getElementById(id);
const lookup = (interview, id) => "method:" + interview.id + ":" + id;
const el = (tag, text, cls) => {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (cls) n.className = cls;
  return n;
};
function button(label, fn, cls = "button") {
  const b = el("button", label, cls);
  b.type = "button";
  b.onclick = fn;
  return b;
}
function field(name, input) {
  const l = el("label", null, "field");
  l.append(el("span", name), input);
  return l;
}
function bounds(entries) {
  const a = [...entries];
  if (!a.length) return null;
  const x = Math.min(...a.map((v) => v.x)),
    y = Math.min(...a.map((v) => v.y));
  return {
    x,
    y,
    width: Math.max(...a.map((v) => v.x + v.width)) - x,
    height: Math.max(...a.map((v) => v.y + v.height)) - y,
  };
}
const overlaps = (a, b) =>
  a.x < b.x + b.width + 16 &&
  a.x + a.width + 16 > b.x &&
  a.y < b.y + b.height + 16 &&
  a.y + a.height + 16 > b.y;
function nextSpace(candidate, others, margins = {}) {
  const { left = 0, right = 0, top = 0, bottom = 0 } = margins;
  const position = snapPoint(candidate);
  const footprint = {
    x: position.x - left,
    y: position.y - top,
    width: position.width + left + right,
    height: position.height + top + bottom,
  };
  let collision;
  while ((collision = others.find((other) => overlaps(footprint, other)))) {
    const nextY = Math.ceil((collision.y + collision.height + 16) / 16) * 16;
    position.y += nextY - footprint.y;
    footprint.y = nextY;
  }
  return snapPoint(position);
}

export function createResearchBoard(api) {
  const { study, busy, openDialog, closeDialog, desk } = api;
  const viewport = $("board-viewport"),
    world = $("board-world"),
    items = $("board-items"),
    actions = $("board-actions");
  const toolRail = $("board-tools"),
    shelfButton = toolRail.querySelector('[data-board-tool="method"]');
  let entries = new Map(),
    rendered = new Map(),
    selected = null,
    pending = null,
    groupMove = null;
  let board = null,
    started = false,
    frame = 0,
    actionKey = "",
    dragSource = null;
  const current = () => entries.get(selected);
  function message(text) {
    api.announce(text);
    $("status").textContent = text;
  }
  const files = createBoardFileSpace({
    study,
    openDialog,
    closeDialog,
    announce: message,
    refresh,
    reveal: selectVisible,
    toWorld: (x, y) => camera.toWorld(x, y),
    sendToFlow: (file) => flow.sendFile(file),
  });
  const flow = createNativeFlow({
    study,
    openDialog,
    closeDialog,
    announce: message,
    refresh,
    sendToFolder: (...args) => files.sendToFolder(...args),
    reveal: selectVisible,
    addNext: (item) => library.open(shelfButton, { after: item }),
  });
  function activate(interview) {
    if (!interview || study.active === interview) return true;
    if (busy()) {
      message("Finish or stop the running flow first.");
      return false;
    }
    study.activate(interview.id);
    return true;
  }
  function select(key) {
    if (key && !entries.has(key)) return;
    if (key && !activate(entries.get(key).interview)) return;
    if (selected !== key) {
      if (selected) rendered.get(selected)?.wrapper.removeAttribute("data-selected");
      selected = key || null;
      if (selected) rendered.get(selected)?.wrapper.setAttribute("data-selected", "true");
    }
    updateActions();
  }
  function selectVisible(key) {
    sync();
    select(key);
    camera.ensureVisible(key);
    rendered.get(key)?.wrapper.focus({ preventScroll: true });
  }
  function revealMethod(interview, id) {
    selectVisible(lookup(interview, id));
  }
  function center(size) {
    const rect = viewport.getBoundingClientRect();
    const p = camera.toWorld(rect.left + rect.width * 0.53, rect.top + rect.height * 0.5);
    return snapPoint({ x: p.x - size.width / 2, y: p.y - size.height / 2, ...size });
  }
  function footprint(entry) {
    if (entry.kind !== "flow-brick") return entry;
    const wrapper = rendered.get(entry.key)?.wrapper;
    if (!wrapper) return entry;
    const body = wrapper.getBoundingClientRect();
    const zoom = camera.getState().zoom;
    const parts = [...wrapper.querySelectorAll(".nf-inlet,.nf-tray,.nf-keep,.nf-port")]
      .filter((part) => !part.hidden)
      .map((part) => {
        const rect = part.getBoundingClientRect();
        return {
          x: entry.x + (rect.left - body.left) / zoom,
          y: entry.y + (rect.top - body.top) / zoom,
          width: rect.width / zoom,
          height: rect.height / zoom,
        };
      });
    return bounds([entry, ...parts]);
  }
  function occupied(except) {
    return [...entries.values()]
      .filter((entry) => entry.kind !== "section" && entry.key !== except)
      .map(footprint);
  }
  function vacant(size) {
    return nextSpace(center(size), occupied());
  }
  function addOrEdit(kind, at, item, layoutOnly = false) {
    const options = {
      study,
      kind,
      item,
      layoutOnly,
      position:
        at ||
        (kind === "section" ? center(defaultObjectSize(kind)) : vacant(defaultObjectSize(kind))),
      openDialog,
      closeDialog,
      moveSection: (section, to) => move(section.id, to, { final: true }),
      changed(saved, { action }) {
        if (action === "remove") {
          select(null);
          sync();
        } else selectVisible(saved.id);
      },
    };
    (item ? editBoardObject : createBoardObject)(options);
  }
  function entryLabel(entry) {
    if (entry.item) return boardObjectLabel(entry.item);
    return entry.node
      ? entry.interview.view?.presentations?.[entry.node.id]?.name ||
          methods.get(entry.node.skillId).label
      : entry.interview.name;
  }
  function menuLabel(entry) {
    return entry.item && entry.kind !== "utility" ? boardObjectKind(entry.item) : entryLabel(entry);
  }
  function choiceList(title, options, choose) {
    const list = el("div", null, "board-choice-list");
    for (const [value, label] of options) {
      list.append(
        button(
          label,
          () => {
            closeDialog();
            choose(value);
          },
          "board-choice",
        ),
      );
    }
    openDialog(title, list);
  }
  function pickInterview(title, run) {
    choiceList(
      title,
      study.interviews.map((r) => [r, r.name]),
      (interview) => {
        if (!activate(interview)) return;
        selectVisible("folder:" + interview.id);
        run(interview);
      },
    );
  }
  function open(key) {
    const entry = entries.get(key);
    if (!entry || !activate(entry.interview)) return;
    pending = null;
    updateActions();
    if (entry.kind === "flow-brick") flow.inspect(entry.item);
    else if (isFileItem(entry.item)) files.open(entry.item);
    else if (entry.node) api.openBrick(entry.node);
    else if (entry.kind === "utility") {
      if (entry.item.utility === "results" && study.interviews.length > 1)
        pickInterview("Compare results from an interview", () => api.utility.results());
      else api.utility[entry.item.utility]();
    } else if (!authoring.edit(entry.item)) addOrEdit(entry.kind, null, entry.item);
  }
  function branchFrom(interview, from) {
    if (!activate(interview)) return;
    desk.close();
    library.open(shelfButton, { interview, from });
  }
  function openPile(key) {
    const entry = entries.get(key);
    if (!entry || !activate(entry.interview)) return;
    const pile = filePiles(study).get(key);
    if (!pile) return;
    select(key);
    if (entry.node?.output || pile.length === 1) {
      api.openArtifact(entry.interview, entry.node?.output ? entry.node.id : pile[0].id);
    } else {
      choiceList(
        "Choose a result",
        pile.map((result) => [
          result.canonical,
          result.artifact.label + " · Version " + result.version,
        ]),
        (id) => api.openArtifact(entry.interview, id),
      );
    }
  }
  function graphSources(interview, method, node, base) {
    const kit = interview.kit;
    const sourceIds = base?.node
      ? [base.node.id]
      : [...kit.sources.keys(), ...kit.nodes.map((node) => node.id)];
    return sourceIds
      .filter((id) => (node ? kit.canConnect(node.id, id) : kit.compatible(method.id, id)))
      .map((id) => {
        const source = kit.sources.get(id);
        const n = kit.nodes.find((n) => n.id === id);
        return [
          id,
          source
            ? sourceChoiceLabel(interview, source) + " · " + typeLabel(source.type)
            : methods.get(n.skillId).label,
        ];
      });
  }
  function chooseFrom(label, options, submit, { loose = false } = {}) {
    if (!options.length) {
      if (loose) submit(null);
      else message("This brick needs a different kind of file or result.");
      return;
    }
    if (!loose && options.length === 1) {
      submit(options[0][0]);
      return;
    }
    choiceList(label, loose ? [...options, [null, "Connect later"]] : options, submit);
  }
  function connect(entry, source) {
    if (busy() || !activate(entry.interview)) return;
    pending = null;
    try {
      api.rewire(entry.interview, entry.node, source);
      message(source ? "Bricks connected." : "Connection removed.");
    } catch (e) {
      message(e.message);
    }
    sync();
  }
  function chooseInput(interview, node) {
    const entry = entries.get(lookup(interview, node.id));
    if (!entry) return;
    const base = entries.get(pending);
    if (base && base.interview !== interview) {
      message("Connect material from the same interview.");
      return;
    }
    const opts = graphSources(interview, methods.get(node.skillId), node, base);
    if (base && opts.length === 1) {
      connect(entry, opts[0][0]);
      return;
    }
    chooseFrom("Choose an input for " + entryLabel(entry), opts, (id) => connect(entry, id));
  }
  function startOutput(entry) {
    if (busy()) return;
    select(entry.key);
    pending = entry.key;
    updateActions();
    message("Choose an input port, or add a new brick.");
  }
  function disconnect(interview, node) {
    if (!busy()) connect(entries.get(lookup(interview, node.id)), null);
  }
  function drawEdges() {
    const all = [...entries.values()];
    drawBoardEdges($("board-edges"), all, disconnect);
    flow.drawEdges($("board-edges"), entries);
  }
  function move(key, position, { final }) {
    const e = entries.get(key);
    if (!e) return;
    const to = final ? snapPoint(position) : position;
    if (isFileItem(e.item)) {
      files.move(e.item, to, final);
      if (final) sync();
      return;
    }
    if (e.kind === "section" && !groupMove) {
      const members = [...entries.values()].filter(
        (n) =>
          n.key !== key && (isBrick(n) ? e.item.members?.includes(n.key) :
          n.x >= e.x - 1 &&
          n.y >= e.y - 1 &&
          n.x + n.width <= e.x + e.width + 1 &&
          n.y + n.height <= e.y + e.height + 1),
      );
      groupMove = {
        key,
        from: { x: e.x, y: e.y },
        members: members.map((n) => ({ key: n.key, x: n.x, y: n.y })),
      };
    }
    function reposition(k, x, y) {
      const n = entries.get(k);
      if (!n) return;
      n.x = x;
      n.y = y;
      const box = rendered.get(k)?.wrapper;
      if (box) {
        box.style.left = x + "px";
        box.style.top = y + "px";
      }
      if (final) place(study.board, k, { x, y });
    }
    if (groupMove?.key === key)
      for (const m of groupMove.members)
        reposition(m.key, m.x + to.x - groupMove.from.x, m.y + to.y - groupMove.from.y);
    reposition(key, to.x, to.y);
    if (isBrick(e)) {
      if (final) {
        const target = frameAt(entries, e);
        if (target) assignFrame(entries, key, target);
      }
      fitVisibleFrames();
    }
    drawEdges();
    if (final) {
      groupMove = null;
      study.touch();
    }
  }
  const camera = createBoardCamera({
    viewport,
    world,
    onMove: move,
    onSelect: select,
    onOpen: open,
    onChange(state) {
      $("board-zoom-label").textContent = Math.round(state.zoom * 100) + "%";
      if (started && board === study.board) {
        setCamera(board, state);
        study.touch();
      }
    },
  });
  const boardText = createBoardText({ study, select, refresh });
  const authoring = createBoardAuthoring({
    boardText,
    study,
    viewport,
    world,
    camera,
    toolRail,
    selectVisible,
    refresh,
    sync,
    announce: message,
  });
  function fitVisibleFrames() {
    fitFrames(board, entries, footprint, entry => {
      const row = rendered.get(entry.key);
      if (row) Object.assign(row.wrapper.style, {
        left: entry.x + "px", top: entry.y + "px",
        width: entry.width + "px", height: entry.height + "px",
      });
    });
  }
  function canvasBounds() {
    return bounds([...entries.values()].map(footprint));
  }
  function resetView() {
    if (study.board.camera) camera.setState(study.board.camera);
    else if (viewport.clientWidth < 600) {
      const first =
        [...entries.values()].find((entry) => entry.kind === "flow-brick" && !entry.item.from) ||
        [...entries.values()].find((entry) => entry.kind === "board-file");
      if (!first) camera.fit(canvasBounds(), { silent: true });
      else {
        const section = [...entries.values()].find(
          (entry) =>
            entry.kind === "section" &&
            entry.x <= first.x &&
            entry.y <= first.y &&
            entry.x + entry.width >= first.x + first.width &&
            entry.y + entry.height >= first.y + first.height,
        );
        const firstEdge = footprint(first).x;
        const left = section ? Math.max(section.x, firstEdge - 48) : firstEdge;
        camera.setState({
          x: 16 - left,
          y: viewport.clientHeight * 0.39 - first.y,
          zoom: 1,
        });
      }
    } else camera.fit(canvasBounds(), { silent: true, padding: 100 });
    $("board-zoom-label").textContent = Math.round(camera.getState().zoom * 100) + "%";
  }
  function makeShell(entry) {
    const wrapper = el("div", null, "board-item");
    wrapper.tabIndex = 0;
    wrapper.dataset.key = entry.key;
    wrapper.dataset.kind = entry.kind;
    wrapper.setAttribute("role", "group");
    if (entry.kind === "flow-brick" || isFileItem(entry.item)) {
      if (entry.kind === "flow-brick") wrapper.dataset.skill = entry.item.skillId;
      wrapper.setAttribute("aria-label", entryLabel(entry));
      items.append(wrapper);
      if (entry.kind === "flow-brick") {
        flow.mount(wrapper, entry.item);
        return { wrapper, cleanup: () => flow.remove(entry.key) };
      }
      files.mount(wrapper, entry.item);
      return { wrapper };
    }
    const plainText = isBoardText(entry.kind);
    const face = el(plainText ? "div" : "button", null, "board-face");
    if (!plainText) face.type = "button";
    face.tabIndex = -1;
    // Pointer gestures select and move. Native screen-reader activation opens immediately.
    face.addEventListener("click", (event) => {
      if (!event.detail && !event.pointerType) open(entry.key);
    });
    wrapper.append(face);
    if (["section", "image", "note", "text", "title"].includes(entry.kind)) {
      const position = () => ({ ...board.positions[entry.key] });
      const preview = (size) => {
        wrapper.style.width = size.width + "px";
        wrapper.style.height = size.height + "px";
      };
      wrapper.append(
        resizeHandle({
          item: entry.item,
          camera,
          position,
          preview,
          commit(size) {
            place(board, entry.key, size);
            preview(size);
            study.touch();
            refresh();
          },
        }),
      );
    }
    const record = { wrapper, face, signature: null, cleanup: null };
    if (plainText) record.refreshText = boardText.mount(wrapper, face, entry.item);
    if (entry.interview) wrapper.dataset.interview = entry.interview.id;
    if (entry.node) {
      wrapper.dataset.skill = entry.node.skillId;
      wrapper.append(
        flowPorts(entry, {
          chooseInput: (e) => chooseInput(e.interview, e.node),
          chooseOutput: startOutput,
        }),
      );
      if (!methods.get(entry.node.skillId).interface) {
        const run = button("", () => runEntry(entry.key), "brick-run-handle");
        run.dataset.boardControl = "";
        const glyph = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        glyph.setAttribute("aria-hidden", "true");
        glyph.setAttribute("viewBox", "0 0 24 24");
        glyph.append(document.createElementNS("http://www.w3.org/2000/svg", "use"));
        run.append(glyph);
        wrapper.append(run);
        record.runButton = run;
      }
      const pile = button("", () => openPile(entry.key), "brick-file-pile");
      pile.dataset.boardControl = "";
      pile.hidden = true;
      wrapper.append(pile);
      record.pileButton = pile;
    }
    items.append(wrapper);
    return record;
  }
  function sync() {
    if (!started || viewport.dataset.boardGesture === "move") return;
    const replaced = board !== study.board;
    if (replaced) {
      contextMenu.close();
      for (const row of rendered.values()) {
        row.cleanup?.();
        row.wrapper.remove();
      }
      rendered.clear();
      selected = pending = null;
      board = study.board;
      actionKey = "";
    }
    const graph = describeFlows(study).filter((entry) => entry.node);
    migrateWorkbenchSections(study, graph);
    const next = new Map();
    const fileKeys = new Map();
    const canonical = (artifact) => artifact.provenance?.["@id"] || artifact.id;
    for (const item of board.items) {
      if (item.kind === "flow-brick") {
        for (const output of item.outputs) fileKeys.set(canonical(output.artifact), item.id);
      }
    }
    // A filed copy is the clearest source. Otherwise the file lives on its output brick.
    for (const item of board.items) {
      if (item.kind === "board-file") fileKeys.set(canonical(item.artifact), item.id);
    }
    for (const entry of graph) {
      if (!board.positions[entry.key])
        place(board, entry.key, snapPoint({ x: entry.x, y: entry.y }));
      const source = entry.interview.kit.sources.get(entry.node.from);
      if (source) entry.sourceFileKey = fileKeys.get(canonical(source));
      Object.assign(entry, board.positions[entry.key]);
      next.set(entry.key, entry);
    }
    for (const item of board.items) {
      next.set(item.id, {
        key: item.id,
        kind: item.kind,
        item,
        ...defaultObjectSize(item.kind),
        ...board.positions[item.id],
      });
    }
    // Restored member lists are authoritative, including a deliberately empty list.
    const previousKeys = replaced ? new Set(next.keys()) : new Set(entries.keys());
    entries = next;
    $("board-empty").hidden = entries.size > 0;
    updateFrameMembers(entries, previousKeys);
    for (const [key, row] of rendered)
      if (!next.has(key)) {
        row.cleanup?.();
        row.wrapper.remove();
        rendered.delete(key);
      }
    const piles = filePiles(study);
    if (!entries.has(selected)) selected = null;
    for (const entry of entries.values()) {
      let row = rendered.get(entry.key);
      if (!row) {
        row = makeShell(entry);
        rendered.set(entry.key, row);
      }
      const { x, y, width, height, item, node, interview } = entry;
      row.wrapper.dataset.kind = entry.kind;
      Object.assign(row.wrapper.style, {
        left: x + "px",
        top: y + "px",
        width: width + "px",
        height: height + "px",
      });
      if (entry.kind === "section") row.wrapper.querySelector(".canvas-resize").hidden = !!item.members?.length;
      if (row.refreshText) {
        row.refreshText();
        row.wrapper.setAttribute("aria-label", entryLabel(entry));
        continue;
      }
      if (entry.kind === "flow-brick" || isFileItem(item)) {
        row.wrapper.setAttribute("aria-label", entryLabel(entry));
        if (entry.kind === "flow-brick") flow.refresh(item);
        else files.refresh(item);
        continue;
      }
      const signature = item
        ? JSON.stringify([
            item.kind,
            item.title,
            item.text,
            item.color,
            item.utility,
            item.assetId,
            item.name,
          ])
        : JSON.stringify([
            interview.name,
            interview.kit.sources.size,
            node?.status,
            node?.fraction,
            node?.from,
            node && interview.kit.isAttached(node.id),
            node?.output?.id,
            interview.kit.artifact(node?.from)?.id,
            interview.reviews.get(node?.from),
            interview.reviewFlags.get(node?.from),
            interview.reviews.get(node?.id),
            interview.reviewFlags.get(node?.id),
            entryLabel(entry),
            interview.settings.has(node?.id),
          ]);
      if (signature !== row.signature || row.blob !== item?.blob) {
        row.blob = item?.blob;
        row.face.replaceChildren(item ? renderBoardObject(item) : renderFlowFace(entry));
        row.signature = signature;
        const openLabel = row.face.querySelector(
          ".flow-name,.authored-utility-label,.authored-words,.authored-section-heading",
        );
        if (openLabel) {
          openLabel.dataset.boardOpen = "";
          openLabel.title =
            item && item.kind !== "utility" ? "Edit " + entry.kind : "Open " + entryLabel(entry);
        }
        row.wrapper.setAttribute("aria-label", entryLabel(entry));
        row.face.setAttribute("aria-label", entryLabel(entry));
        if (node) row.wrapper.setAttribute("aria-describedby", "flow-status-" + entry.key);
      }
      if (row.runButton) paintRunHandle(row.runButton, entry);
      if (row.pileButton) updateFilePile(row.pileButton, entry, piles.get(entry.key));
      if (entry.key === selected) row.wrapper.dataset.selected = "true";
      else delete row.wrapper.dataset.selected;
    }
    fitVisibleFrames();
    drawEdges();
    updateActions();
    $("board-name").textContent = study.title;
    if (replaced) resetView();
    authoring.sync();
  }
  function refresh() {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        sync();
      });
  }
  async function addMethod(id, { interview, from, target, after, at, drop = false } = {}) {
    if (busy()) {
      message("Finish or stop the current run first.");
      return;
    }
    const context = target || (!drop && current());
    if (id.startsWith("template/")) {
      const recipe = starterMachines.find(recipe => recipe.id === id.slice(9));
      if (!recipe) return;
      const size = {width: 720 + (recipe.steps.length - 1) * 288, height: 320};
      const position = nextSpace({ ...size, ...(at || center(size)) }, [...entries.values()].map(footprint));
      const {frame, bricks} = addFrameFlow(board, {name: recipe.name, steps: recipe.steps}, position);
      frame.members = bricks.map(brick => brick.id);
      study.touch();
      sync();
      select(frame.id);
      if (viewport.clientWidth >= 650) camera.fit(entries.get(frame.id), {padding: 80});
      else selectVisible(bricks[0].id);
      message(recipe.name + " added.");
      return;
    }
    const custom = isInstalledBrick(id);
    if ((custom || looseSkills.has(id)) && !interview && !target?.node && !from) {
      const parent = target?.kind === "flow-brick" ? target : after && entries.get(after.id);
      const frame = context?.kind === "section" ? context : null;
      const size = defaultObjectSize("flow-brick");
      const anchor = parent
        ? { x: parent.x + parent.width + 96, y: parent.y }
        : frame
          ? { x: frame.x + 208, y: frame.y + 64 }
          : center(size);
      // A new root has an inlet on its left. Every new end has a tray on its right.
      const margins = { left: parent ? 22 : 184, right: 232, top: 8, bottom: 8 };
      const position =
        !parent && at ? at : nextSpace({ ...size, ...anchor }, occupied(parent?.key), margins);
      const destination = board;
      let factory;
      if (custom) {
        try {
          factory = await getFactoryBrick(id);
          if (!factory) throw Error("Open Brick Factory and install this brick again.");
        } catch (error) { message(error.message); return; }
        if (study.board !== destination) return;
      }
      const item = addItem(
        board,
        { kind: "flow-brick", skillId: id, from: null, keep: false, outputs: [], ...(factory ? {factory} : {}) },
        snapPoint({ ...size, ...position }),
      );
      const owner = parent ? owningFrame(entries, parent.key) : frame;
      if (owner) assignFrame(entries, item.id, owner);
      if (parent) {
        try {
          flow.connect(parent.item, item);
        } catch (error) {
          message(error.message);
        }
      }
      study.touch();
      selectVisible(item.id);
      return;
    }
    if (!id.startsWith("utility/") && !interview && !target?.node && !from) {
      addReviewBrick({
        study,
        skillId: id,
        openDialog,
        closeDialog,
        announce: message,
        input: context?.kind === "board-file" ? context.item.artifact : null,
        onAdded(record, nodeId) {
          const key = lookup(record, nodeId);
          place(board, key, snapPoint(at || vacant(defaultObjectSize("flow-brick"))));
          study.touch();
          selectVisible(key);
        },
      });
      return;
    }
    interview = target?.interview || interview || context?.interview || study.active;
    if (!activate(interview)) return;
    pending = null;
    if (id.startsWith("utility/")) {
      const utility = id.slice(8);
      const box = snapPoint(at || vacant(defaultObjectSize("utility")));
      const item = addItem(board, { kind: "utility", utility }, box);
      study.touch();
      selectVisible(item.id);
      return;
    }
    const method = methods.get(id);
    if (!method) return;
    const kit = interview.kit;
    function create(input) {
      if (busy() || !study.interviews.includes(interview)) return;
      try {
        const key = kit.add(id, input);
        if (at) place(board, lookup(interview, key), at);
        study.touch();
        revealMethod(interview, key);
      } catch (e) {
        message(e.message);
      }
    }
    if (from && !target) {
      if (kit.compatible(id, from)) create(from);
      else message("This brick needs different material.");
      return;
    }
    const base = context?.interview === interview ? context : null;
    const choices = graphSources(interview, method, null, base);
    if (base && choices.length === 1) {
      create(choices[0][0]);
      return;
    }
    if (drop && !base) {
      create(null);
      return;
    }
    if (base && !choices.length && drop) {
      message(method.label + " cannot use this output.");
      return;
    }
    chooseFrom("Choose an input for " + method.label, choices, create, { loose: true });
  }
  const library = createLibrary($("board-library"), {
    choose: addMethod,
    drag(e, id, context) {
      e.dataTransfer.setData("application/x-brickbox-method", id);
      e.dataTransfer.effectAllowed = "copy";
      dragSource = context;
    },
  });
  $("empty-files").onclick = () => files.chooseFiles();
  $("empty-template").onclick = () => library.open(shelfButton, {templates:true});
  function showLibrary(entry) {
    const from = entry?.node?.id;
    library.open(shelfButton, { interview: entry?.interview, from });
  }
  function runEntry(key) {
    const entry = entries.get(key);
    if (!entry || !activate(entry.interview)) return;
    select(key);
    const control = api.runControl(entry);
    if (control && !control.disabled) control.run();
  }
  function paintRunHandle(button, entry) {
    const command = api.runControl(entry);
    if (!command) return;
    const glyph =
      command.label === "Stop run" ? "stop" : command.label === "Check result" ? "check" : "play";
    button.querySelector("use").setAttribute("href", "#i-" + glyph);
    button.disabled = command.disabled;
    button.title = command.title;
    button.setAttribute("aria-label", command.label + " · " + entryLabel(entry));
  }
  function removeEntry(entry) {
    if (!entries.has(entry.key)) return;
    if (isFileItem(entry.item)) {
      files.remove(entry.item);
      return;
    }
    if (entry.kind === "flow-brick" && entry.item.outputs.length) {
      openDialog(
        "Remove " + entryLabel(entry) + "?",
        el(
          "p",
          "This removes the brick and its output tray. Files you sent to a folder stay on the board.",
        ),
        button("Cancel", closeDialog, "plain"),
        button("Remove brick", () => {
          closeDialog();
          removeObject(entry);
        }),
      );
      return;
    }
    if (entry.item) {
      removeObject(entry);
      return;
    }
    removeGraphEntry(entry);
  }
  function removeObject(entry) {
    authoring.cancel();
    removeItem(board, entry.key);
    study.touch();
    select(null);
    sync();
    viewport.focus({ preventScroll: true });
    message(
      entry.kind === "section"
        ? "Frame removed. Its contents are still on the board."
        : "Removed from board.",
    );
  }
  function removeGraphEntry(entry) {
    if (busy() || !activate(entry.interview)) return;
    const dependents = entry.interview.kit.descendants(entry.node.id).size - 1;
    const impacts = dependents
      ? `This also removes ${dependents} connected ${dependents === 1 ? "brick" : "bricks"}. Saved results stay in the study.`
      : "Saved results stay in the study.";
    openDialog(
      "Remove " + entryLabel(entry) + "?",
      el("p", impacts),
      button(
        "Remove",
        () => {
          if (busy() || !study.interviews.includes(entry.interview)) return;
          api.removeNode(entry.node.id);
          pending = null;
          select(null);
          sync();
          viewport.focus({ preventScroll: true });
        },
        "button",
      ),
      button("Cancel", closeDialog, "plain"),
    );
  }
  function entryActions(e) {
    if (e.kind === "flow-brick") {
      const commands = [
        { label: "About this brick", run: () => flow.inspect(e.item), secondary: true },
        {
          label: "Add next brick",
          run: () => library.open(shelfButton, { after: e.item }),
          primary: true,
        },
        { label: "Remove", run: () => removeEntry(e), destructive: true, secondary: true },
      ];
      if (owningFrame(entries, e.key)) commands.push({
        label: "Leave frame", secondary: true,
        run: () => { assignFrame(entries, e.key, undefined); study.touch(); sync(); },
      });
      if (!e.item.from)
        commands.unshift({ label: "Choose a file", run: () => flow.choose(e.item) });
      return commands;
    }
    if (isFileItem(e.item)) {
      const commands =
        e.kind === "board-file"
          ? [
              { label: "Open file", run: () => files.open(e.item) },
              { label: "Move to folder", run: () => files.sendToFolder(e.item, "move") },
              { label: "Copy to folder", run: () => files.sendToFolder(e.item, "copy"), secondary: true },
            ]
          : [
              { label: "Add files", run: () => files.chooseFiles(e, e.key) },
              { label: "Import folder", run: () => files.chooseFolder(e,e.key), secondary: true },
              { label: "New folder inside", run: () => files.newFolder(e, e.key) },
              { label: "Rename", run: () => files.open(e.item), secondary: true },
            ];
      return [
        ...commands,
        { label: "Remove", run: () => removeEntry(e), destructive: true, secondary: true },
      ];
    }
    const editing = Boolean(e.item && e.kind !== "utility");
    const run = api.runControl(e);
    const commands = [
      { label: editing ? "Edit" : "Open", run: () => open(e.key), primary: !run || run.disabled },
    ];
    if (run)
      commands.push({ ...run, run: () => runEntry(e.key), scope: e.kind, primary: !run.disabled });
    if (e.interview) {
      commands.push({ label: "Add brick", run: () => showLibrary(e), disabled: busy() });
      const rerun = api.rerunControl?.(e);
      if (rerun) commands.push({ ...rerun, secondary: true });
      if (e.node && !methods.get(e.node.skillId).interface) {
        commands.push({
          label: "Pause for review",
          run: () => api.toggleCheckpoint(e.node),
          checked: api.checkpoint(e.node),
          secondary: true,
          disabled: busy(),
          title: "Wait for your approval before running connected bricks.",
        });
      }
    } else if (e.kind === "utility" || ["note", "text", "title"].includes(e.kind) || (e.kind === "section" && !e.item.members?.length)) {
      commands.push({
        label:
          e.kind === "utility"
            ? "Edit study tool"
            : e.kind === "section"
              ? "Frame layout"
              : "Size and position",
        run: () => addOrEdit(e.kind, null, e.item, e.kind !== "utility"),
        secondary: true,
      });
    }
    commands.push({
      label: "Remove",
      run: () => removeEntry(e),
      destructive: true,
      secondary: true,
      disabled: !!e.interview && busy(),
    });
    return commands;
  }
  function updateActions() {
    const e = current(),
      commands = e ? entryActions(e) : [];
    if (pending && e)
      commands.push({
        label: "Cancel connection",
        run: () => {
          pending = null;
          updateActions();
        },
      });
    const signature = JSON.stringify([
      selected,
      commands.map((c) => [c.label, c.title, c.disabled, c.checked, c.primary]),
    ]);
    if (signature === actionKey) return;
    actionKey = signature;
    actions.hidden = !e;
    actions.replaceChildren(
      ...commands
        .filter((c) => !c.secondary)
        .map((c) => {
          const b = button(c.label, c.run, c.primary ? "board-action-primary" : "plain");
          if (c.scope) b.dataset.runScope = c.scope;
          if (c.title) b.title = c.title;
          if (c.checked !== undefined) b.setAttribute("aria-pressed", String(c.checked));
          b.disabled = !!c.disabled;
          return b;
        }),
    );
    if (commands.some((command) => command.secondary)) {
      const more = button(
        "More actions",
        () => {
          const latest = current();
          if (!latest) return;
          contextMenu.show(more, 0, 0, more, {
            title: menuLabel(latest),
            actions: entryActions(latest).filter((command) => command.secondary),
          });
        },
        "plain",
      );
      more.setAttribute("aria-haspopup", "menu");
      more.setAttribute("aria-controls", "board-context-menu");
      more.setAttribute("aria-expanded", "false");
      actions.append(more);
    }
  }
  const contextMenu = createBoardMenu(viewport, (target, x, y) => {
    library.close();
    authoring.cancel();
    const at = camera.toWorld(x, y);
    const edge = target.closest(".flow-edge"),
      child = edge && entries.get(edge.dataset.to);
    if (child)
      return {
        title: "Connection to " + entryLabel(child),
        actions: [
          {
            label: "Disconnect",
            destructive: true,
            disabled: busy(),
            run: () =>
              child.kind === "flow-brick"
                ? flow.disconnect(child.item)
                : disconnect(child.interview, child.node),
          },
        ],
      };
    const hit = target.closest(".board-item");
    const e = hit
      ? entries.get(hit.dataset.key)
      : [...entries.values()]
          .filter(
            (n) =>
              n.kind === "section" &&
              at.x >= n.x &&
              at.y >= n.y &&
              at.x <= n.x + n.width &&
              at.y <= n.y + n.height,
          )
          .sort((a, b) => a.width * a.height - b.width * b.height)[0];
    if (e) {
      if (!activate(e.interview))
        return { title: entryLabel(e), actions: [{ label: "Run in progress", disabled: true }] };
      select(e.key);
      return { title: menuLabel(e), actions: entryActions(e) };
    }
    select(null);
    return {
      title: "Board",
      actions: [
        {
          label: "Add sticky note here",
          run: () => authoring.activate("note", { at, color: "gold" }),
        },
        { label: "Add files here", run: () => files.chooseFiles(snapPoint(at)) },
        { label: "Add folder here", run: () => files.newFolder(snapPoint(at)) },
        { label: "Add a brick here", run: () => library.open(shelfButton, { at }) },
        { label: "Add text here", run: () => authoring.activate("text", { at }) },
        { label: "Fit board", run: () => fitBoard() },
      ],
    };
  });
  function fileMenu() {
    if (!study.projects) return;
    projectMenu(study, {
      openDialog, closeDialog,
      backup() { closeDialog(); api.utility.study(); },
      controls() {
        openDialog("Canvas controls",
          el("p", "Scroll or pinch to zoom. Drag empty space to pan."),
          el("p", "Drag a brick to move it. Right-click or press Shift+F10 for more actions."),
          el("p", "Tab to a brick. Press Enter to open it, use the arrows to move it, or press Delete to remove it."));
      },
    });
  }
  function setMode(hand) {
    camera.setMode(hand ? "hand" : "select");
    for (const mode of ["select", "pan"])
      document
        .querySelector('[data-board-tool="' + mode + '"]')
        .setAttribute("aria-pressed", String(mode === (hand ? "pan" : "select")));
  }
  function tool(kind, at) {
    contextMenu.close();
    if (!["note", "text", "title", "section"].includes(kind)) authoring.cancel();
    if (kind === "select" || kind === "pan") {
      library.close();
      setMode(kind === "pan");
      return;
    }
    if (busy()) return;
    setMode(false);
    if (kind === "method") {
      if (!$("board-library").hidden) library.close();
      else library.open(shelfButton, { at });
      return;
    }
    library.close();
    if (authoring.activate(kind, { at })) return;
    const parentId = current()?.kind === "file-folder" ? current().key : null;
    if (kind === "file")
      files.chooseFiles(snapPoint(at || vacant(defaultObjectSize("board-file"))), parentId);
    else if (kind === "folder")
      files.newFolder(snapPoint(at || vacant(defaultObjectSize("file-folder"))), parentId);
    else addOrEdit(kind, at);
  }
  for (const control of document.querySelectorAll("[data-board-tool]")) {
    const kind = control.dataset.boardTool;
    control.onclick = () => tool(kind);
    if (kind === "folder") {
      control.draggable = true;
      control.ondragstart = (e) => e.dataTransfer.setData("application/x-brickbox-object", kind);
    }
  }
  $("board-file").onclick = fileMenu;
  $("board-zoom-out").onclick = () => camera.zoomBy(0.8);
  $("board-zoom-in").onclick = () => camera.zoomBy(1.25);
  const fitBoard = () =>
    camera.fit(canvasBounds(), { padding: viewport.clientWidth < 600 ? 28 : 100 });
  $("board-fit").onclick = fitBoard;
  function supported(e) {
    return [...e.dataTransfer.types].some((type) =>
      [
        "Files",
        boardFileDragType,
        boardFolderDragType,
        "application/x-brickbox-method",
        "application/x-brickbox-object",
      ].includes(type),
    );
  }
  viewport.addEventListener("dragover", (e) => {
    if (supported(e)) {
      e.preventDefault();
      if (e.dataTransfer.types.includes(tileDragType))
        e.dataTransfer.dropEffect = e.ctrlKey || e.altKey ? "copy" : "move";
      else if (e.dataTransfer.types.includes(boardFolderDragType)) e.dataTransfer.dropEffect = "move";
    }
  });
  viewport.addEventListener("drop", async (e) => {
    if (!supported(e)) return;
    e.preventDefault();
    if (busy()) return;
    const at = snapPoint(camera.toWorld(e.clientX, e.clientY)),
      where = entries.get(e.target.closest(".board-item")?.dataset.key);
    const method = e.dataTransfer.getData("application/x-brickbox-method"),
      kind = e.dataTransfer.getData("application/x-brickbox-object");
    if (method) {
      library.close();
      addMethod(method, {
        ...dragSource,
        target: where?.interview || where?.kind === "flow-brick" ? where : null,
        at: where?.interview ? null : at,
        drop: true,
      });
      dragSource = null;
      return;
    }
    if (kind) {
      tool(kind, at);
      return;
    }
    try {
      await files.drop(e, at, where?.kind === "file-folder" ? where.key : undefined);
    } catch (error) {
      message(error.message);
    }
  });
  function removeByKey(event) {
    if (
      (event.key !== "Backspace" && event.key !== "Delete") ||
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.target.isContentEditable ||
      event.target.closest("input,textarea,select,[data-board-inline]")
    )
      return;
    event.preventDefault();
    if (
      event.repeat ||
      viewport.dataset.authoring ||
      viewport.dataset.boardGesture ||
      document.querySelector("dialog[open]")
    )
      return;
    const wire = event.target.closest(".flow-disconnect");
    if (wire) {
      const child = entries.get(wire.closest(".flow-edge").dataset.to);
      if (!child || busy() || wire.getAttribute("aria-disabled") === "true") return;
      if (child.kind === "flow-brick") flow.disconnect(child.item);
      else disconnect(child.interview, child.node);
      select(null);
      viewport.focus({ preventScroll: true });
    } else {
      const item = event.target.closest(".board-item");
      // Connections, resize handles and other controls have their own focus.
      if (
        !actions.contains(event.target) &&
        event.target !== viewport &&
        (!item || event.target.closest("[data-board-control]"))
      )
        return;
      const entry = item ? entries.get(item.dataset.key) : current();
      if (entry) removeEntry(entry);
    }
  }
  viewport.addEventListener("keydown", removeByKey);
  actions.addEventListener("keydown", removeByKey);
  document.addEventListener("keydown", (event) => {
    if (
      !event.defaultPrevented &&
      event.key === "Escape" &&
      !document.querySelector("dialog[open]")
    ) {
      pending = null;
      select(null);
      library.close();
    }
  });
  return {
    refresh,
    chooseInput,
    branchFrom,
    revealMethod,
    start() {
      started = true;
      sync();
      loadFactoryShelf().then(() => {
        const url = new URL(location.href);
        const id = url.searchParams.get("brick");
        if (!id) return;
        url.searchParams.delete("brick");
        history.replaceState(null, "", url);
        if (isInstalledBrick(id)) addMethod(id, {drop:true});
        else message("Open Brick Factory to install this brick in this browser.");
      }).catch(() => message("The custom brick shelf could not be opened in this browser."));
    },
  };
}
