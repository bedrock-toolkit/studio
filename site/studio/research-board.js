import { catalog, namespace, typeLabel } from "./engine.js";
import { resizeHandle } from "./board-resize.js";
import { createBoardMenu } from "./board-menu.js";
import { createBoardAuthoring } from "./board-authoring.js";
import { createBoardMachines } from "./board-machines.js";
import { chooseBoardRecipes } from "./board-machine-presets.js";
import { starterMachines } from "./machine-runner.js";
import { createBoardCamera } from "./board-camera.js";
import {
  collectionPosition,
  describeFlows,
  drawBoardEdges,
  filePiles,
  flowPorts,
  renderFlowFace,
  updateFilePile,
} from "./board-flows.js";
import { addItem, imageItem, place, removeItem, setCamera } from "./board-model.js";
import { migrateWorkbenchSections } from "./board-migration.js";
import {
  boardObjectLabel,
  boardObjectKind,
  createBoardObject,
  defaultObjectSize,
  editBoardObject,
  renderBoardObject,
} from "./board-objects.js";
import { attachMaterialDrop, addInterviewFiles, sourceChoiceLabel } from "./board-materials.js";
import { artifactAncestry, interviewArtifacts } from "./layers-ui.js";
import { createLibrary } from "./board-library.js";

const methods = new Map(catalog.map((m) => [m.id, m]));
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
function nextSpace(candidate, others) {
  const position = { ...candidate };
  while (others.some((other) => overlaps(position, other))) position.y += position.height + 24;
  return position;
}
export function seedInterviewBoard(study) {
  const entries = describeFlows(study),
    area = bounds(entries);
  if (!area) return;
  const methodsArea = bounds(
    entries.filter((entry) => entry.kind !== "collection" && !entry.afterCollection),
  );
  addItem(
    study.board,
    { kind: "section", title: "Interview analysis", color: "mint" },
    { x: area.x - 32, y: area.y - 62, width: area.width + 64, height: area.height + 94 },
  );
  addItem(
    study.board,
    { kind: "note", text: "What happens when the platform number changes?", color: "gold" },
    { x: methodsArea.x + methodsArea.width - 205, y: methodsArea.y + 150, width: 205, height: 128 },
  );
  study.touch();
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
  const machines = createBoardMachines({
    study,
    openDialog,
    closeDialog,
    announce: message,
    reveal: (id) => selectVisible(id),
  });

  // Position the whole pair together; avoid shifting one card away from its neighbour.
  function machineOrigin(count) {
    const size = defaultObjectSize("machine");
    const existing = [...entries.values()].filter((e) => e.kind === "machine");
    if (existing.length) {
      const area = bounds(existing);
      return nextSpace({ x: area.x + area.width + 44, y: area.y, ...size }, [...entries.values()]);
    }
    const area = bounds(entries.values());
    return area
      ? { x: area.x, y: area.y - size.height - 260, ...size }
      : center({ width: count * size.width + (count - 1) * 44, height: size.height });
  }
  function putMachine(recipe, position) {
    return addItem(
      study.board,
      { kind: "machine", recipe, outputs: [] },
      {
        x: position.x,
        y: position.y,
        ...defaultObjectSize("machine"),
      },
    );
  }
  function showMachines(cards) {
    sync();
    const visible = cards.map((card) => entries.get(card.id)).filter(Boolean);
    if (!visible.length) return;
    if (viewport.clientWidth < 650) {
      // Keep the drop target and file actions full size on touch screens.
      camera.fit(bounds(visible.slice(0, 1)), { padding: 8 });
    } else camera.fit(bounds(visible), { padding: 82 });
  }
  async function pickMachine(at) {
    const original = study.board;
    try {
      const recipes = await chooseBoardRecipes();
      if (study.board !== original) return;
      choiceList(
        "Add a machine",
        recipes.map((recipe) => [recipe, recipe.name]),
        (recipe) => {
          if (study.board !== original) return;
          const position = at || machineOrigin(1);
          const neighbour = [...entries.values()].find(
            (entry) =>
              entry.kind === "machine" &&
              entry.y === position.y &&
              Math.abs(entry.x + entry.width + 44 - position.x) < 1,
          );
          const item = putMachine(recipe, position);
          study.touch();
          showMachines(neighbour ? [item, neighbour.item] : [item]);
          rendered.get(item.id)?.wrapper.focus({ preventScroll: true });
        },
      );
    } catch (error) {
      message(error.message);
    }
  }
  async function openMachineLink() {
    const hash = location.hash;
    if (hash !== "#machines" && !hash.startsWith("#machine=")) return;
    const original = study.board;
    let cards = board.items.filter((item) => item.kind === "machine");
    try {
      if (hash === "#machines" && !cards.length) {
        const pair = ["prepare", "pitch"].map((id) =>
          structuredClone(starterMachines.find((recipe) => recipe.id === id)),
        );
        pair[0].steps.find((step) => step.skillId === "audio").keep = true;
        const origin = machineOrigin(pair.length);
        const size = defaultObjectSize("machine");
        cards = pair.map((recipe, i) =>
          putMachine(recipe, { ...origin, x: origin.x + i * (size.width + 44) }),
        );
        study.touch();
      } else if (hash !== "#machines") {
        const id = decodeURIComponent(hash.slice(9));
        const recipes = await chooseBoardRecipes();
        if (study.board !== original || location.hash !== hash) return;
        const recipe = recipes.find((recipe) => recipe.id === id);
        if (!recipe) {
          message("This machine could not be found. Choose Add a machine to pick another.");
          return;
        }
        const same = cards.find(
          (card) =>
            card.recipe.id === id &&
            card.recipe.name === recipe.name &&
            card.recipe.steps.length === recipe.steps.length &&
            card.recipe.steps.every(
              (step, index) =>
                step.skillId === recipe.steps[index].skillId &&
                step.keep === (recipe.steps[index].keep === true),
            ),
        );
        if (same) cards = [same];
        else {
          cards = [putMachine(recipe, machineOrigin(1))];
          study.touch();
        }
      }
      showMachines(cards);
      // Reload should restore the saved camera, including any pan after opening the link.
      history.replaceState(history.state, "", location.pathname + location.search);
    } catch (error) {
      message(error.message);
    }
  }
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
    if (entries.get(key)?.kind === "collection") pending = null;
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
    return { x: Math.round(p.x - size.width / 2), y: Math.round(p.y - size.height / 2), ...size };
  }
  function vacant(size) {
    return nextSpace(
      center(size),
      [...entries.values()].filter((e) => e.kind !== "section"),
    );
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
    if (entry.kind === "collection") return "Collected files · " + entry.interview.name;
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
    if (entry.kind === "machine") machines.choose(entry.item);
    else if (entry.node) api.openBrick(entry.node);
    else if (entry.kind === "folder" || entry.kind === "collection") {
      const interview = entry.interview;
      api.openFolder(interview);
    } else if (entry.kind === "utility") {
      if (entry.item.utility === "results" && study.interviews.length > 1)
        pickInterview("Compare results from an interview", () => api.utility.results());
      else api.utility[entry.item.utility]();
    } else if (!authoring.edit(entry.item)) addOrEdit(entry.kind, null, entry.item);
  }
  function collectedInputs(interview) {
    return interviewArtifacts(interview).filter((entry) => !entry.earlier);
  }
  function openCollectionLibrary(interview) {
    if (busy() || !activate(interview)) return;
    desk.close();
    library.open(shelfButton, {
      interview,
      collected: collectedInputs(interview).map((entry) => entry.id),
    });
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
      api.openFolder(entry.interview, {
        section: entry.node ? "results" : "files",
        nodeId: entry.node?.id,
      });
    }
  }
  function graphSources(interview, method, node, base) {
    const kit = interview.kit;
    const sourceIds =
      base?.kind === "folder"
        ? [...kit.sources.keys()]
        : base?.node
          ? [base.node.id]
          : [...kit.sources.keys(), ...kit.nodes.map((n) => n.id)];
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
  const drawEdges = () =>
    drawBoardEdges(
      $("board-edges"),
      [...entries.values()].filter((e) => e.interview),
      disconnect,
    );
  function move(key, to, { final }) {
    const e = entries.get(key);
    if (!e) return;
    if (e.kind === "section" && !groupMove) {
      const members = [...entries.values()].filter(
        (n) =>
          n.key !== key &&
          n.x >= e.x - 1 &&
          n.y >= e.y - 1 &&
          n.x + n.width <= e.x + e.width + 1 &&
          n.y + n.height <= e.y + e.height + 1,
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
  const authoring = createBoardAuthoring({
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
  function resetView() {
    if (study.board.camera) camera.setState(study.board.camera);
    else if (viewport.clientWidth < 600) {
      const first = entries.get("folder:" + study.active?.id);
      if (!first) camera.fit(null, { silent: true });
      else
        camera.setState({
          x: 84 - first.x * 0.9,
          y: viewport.clientHeight * 0.34 - first.y * 0.9,
          zoom: 0.9,
        });
    } else camera.fit(null, { silent: true, padding: 100 });
    $("board-zoom-label").textContent = Math.round(camera.getState().zoom * 100) + "%";
  }
  function makeShell(entry) {
    const wrapper = el("div", null, "board-item");
    wrapper.tabIndex = 0;
    wrapper.dataset.key = entry.key;
    wrapper.dataset.kind = entry.kind;
    wrapper.setAttribute("role", "group");
    if (entry.kind === "machine") {
      wrapper.dataset.recipe = entry.item.recipe.id;
      wrapper.setAttribute("aria-label", entry.item.recipe.name);
      items.append(wrapper);
      machines.mount(wrapper, entry.item);
      return { wrapper, cleanup: () => machines.remove(entry.key) };
    }
    const face = el("button", null, "board-face");
    face.type = "button";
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
    if (entry.interview) wrapper.dataset.interview = entry.interview.id;
    if (entry.node || entry.kind === "folder") {
      if (entry.node) wrapper.dataset.skill = entry.node.skillId;
      wrapper.append(
        flowPorts(entry, {
          chooseInput: (e) => chooseInput(e.interview, e.node),
          chooseOutput: startOutput,
        }),
      );
      if (entry.kind === "folder" || !methods.get(entry.node.skillId).interface) {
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
    if (entry.kind === "folder" || entry.kind === "collection")
      record.cleanup = attachMaterialDrop(wrapper, {
        study,
        interview: entry.interview,
        busy,
        onStatus: message,
        onAdded: refresh,
      });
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
    const graph = describeFlows(study);
    const flowItems = graph.filter((e) => e.kind !== "collection");
    const collections = graph.filter((e) => e.kind === "collection");
    migrateWorkbenchSections(study, flowItems);
    const next = new Map();
    const occupied = graph
      .filter((e) => board.positions[e.key])
      .map((e) => ({ ...e, ...board.positions[e.key] }));
    const arranged = new Set(occupied.map((e) => e.interview));
    for (const item of board.items) {
      if (item.kind !== "section")
        occupied.push({ ...defaultObjectSize(item.kind), ...board.positions[item.id] });
    }
    function placeMethod(entry) {
      if (!board.positions[entry.key]) {
        const parentKey =
          entry.node &&
          (entry.interview.kit.sources.has(entry.node.from)
            ? "folder:" + entry.interview.id
            : lookup(entry.interview, entry.node.from));
        let parent =
          parentKey && (next.get(parentKey) || occupied.find((e) => e.key === parentKey));
        if (entry.afterCollection && !parent?.afterCollection)
          parent = next.get("collection:" + entry.interview.id);
        const proposal =
          parent && (entry.afterCollection || arranged.has(entry.interview))
            ? { ...entry, x: parent.x + parent.width + 88, y: parent.y }
            : entry;
        const position = nextSpace(proposal, occupied);
        place(board, entry.key, { x: position.x, y: position.y });
        occupied.push(position);
      }
      Object.assign(entry, board.positions[entry.key]);
      next.set(entry.key, entry);
    }
    const flowByInterview = new Map();
    for (const entry of flowItems) {
      if (entry.afterCollection) continue;
      placeMethod(entry);
      if (!flowByInterview.has(entry.interview)) flowByInterview.set(entry.interview, []);
      flowByInterview.get(entry.interview).push(entry);
    }
    // Automatic outlets follow the actual, possibly hand-arranged flow. A drag
    // saves a position just for that outlet, and its interview's other bricks stay put.
    for (const entry of collections) {
      const pinned = board.positions[entry.key];
      if (pinned) Object.assign(entry, pinned);
      else {
        const anchor = collectionPosition(flowByInterview.get(entry.interview));
        const position = nextSpace({ ...entry, ...anchor }, occupied);
        Object.assign(entry, position);
        occupied.push(entry);
      }
      next.set(entry.key, entry);
    }
    for (const entry of flowItems) if (entry.afterCollection) placeMethod(entry);
    for (const item of board.items) {
      next.set(item.id, {
        key: item.id,
        kind: item.kind,
        item,
        ...defaultObjectSize(item.kind),
        ...board.positions[item.id],
      });
    }
    entries = next;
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
      if (entry.kind === "machine") {
        row.wrapper.setAttribute("aria-label", item.recipe.name);
        machines.refresh(item);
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
        : entry.kind === "collection"
          ? JSON.stringify([interview.name, entry.summary])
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
        if (entry.kind === "collection") {
          const description = [
            ...row.face.querySelectorAll(".collection-counts,.collection-preview"),
          ]
            .map((part) => part.textContent)
            .join(". ");
          row.wrapper.setAttribute("aria-description", description);
          row.face.setAttribute("aria-description", description);
        }
      }
      if (row.runButton) paintRunHandle(row.runButton, entry);
      if (row.pileButton) updateFilePile(row.pileButton, entry, piles.get(entry.key));
      if (entry.key === selected) row.wrapper.dataset.selected = "true";
      else delete row.wrapper.dataset.selected;
    }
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
  function addMethod(id, { interview, from, fromCollection, target, at, drop = false } = {}) {
    if (busy()) {
      message("Finish or stop the current run first.");
      return;
    }
    if (!study.interviews.length && !id.startsWith("utility/")) {
      message("Add an interview folder to use a research method.");
      newFolder(at);
      return;
    }
    const context = target || (!drop && current());
    if (
      !id.startsWith("utility/") &&
      !interview &&
      !context?.interview &&
      study.interviews.length > 1
    ) {
      pickInterview("Add a brick to an interview", (r) =>
        addMethod(id, { interview: r, from, target, at, drop }),
      );
      return;
    }
    interview = target?.interview || interview || context?.interview || study.active;
    if (!activate(interview)) return;
    pending = null;
    if (id.startsWith("utility/")) {
      if (fromCollection) {
        message("Drop study tools on empty board space.");
        return;
      }
      const utility = id.slice(8);
      const box = at || vacant(defaultObjectSize("utility"));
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
    if (fromCollection && (!target || target.kind === "collection")) {
      const entries = interviewArtifacts(interview);
      const byId = new Map(entries.map((entry) => [entry.canonical, entry]));
      const seenLabels = new Map();
      const choices = entries
        .filter((entry) => !entry.earlier && kit.compatible(id, entry.id))
        .map((entry) => {
          if (entry.kind === "file")
            return [entry.id, sourceChoiceLabel(interview, entry.artifact)];
          const origin = artifactAncestry(entry, byId, "prov:wasDerivedFrom").at(-1);
          const label = [entry.artifact.label, entry.method.label];
          if (origin?.kind === "file") label.push(sourceChoiceLabel(interview, origin.artifact));
          const text = label.join(" · ");
          const number = (seenLabels.get(text) || 0) + 1;
          seenLabels.set(text, number);
          return [entry.id, number === 1 ? text : text + " (" + number + ")"];
        });
      chooseFrom("Choose an input for " + method.label, choices, create);
      return;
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
    if (!entries.has(entry.key) || entry.kind === "collection") return;
    if (entry.kind === "machine" && entry.item.outputs.length) {
      openDialog(
        "Remove " + entryLabel(entry) + "?",
        el(
          "p",
          "This removes the machine and its output tray. Download any files you want to keep.",
        ),
        button("Cancel", closeDialog, "plain"),
        button("Remove machine", () => {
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
        ? "Section removed. Its contents are still on the board."
        : "Removed from board.",
    );
  }
  function removeGraphEntry(entry) {
    if (busy() || !activate(entry.interview)) return;
    const folder = entry.kind === "folder";
    const dependents = folder ? 0 : entry.interview.kit.descendants(entry.node.id).size - 1;
    const impacts = folder
      ? "Its files, bricks, results and findings will be removed from this study."
      : dependents
        ? `This also removes ${dependents} connected ${dependents === 1 ? "brick" : "bricks"}. Saved results stay in the interview folder.`
        : "Saved results stay in the interview folder.";
    openDialog(
      "Remove " + entryLabel(entry) + "?",
      el("p", impacts),
      button(
        "Remove",
        () => {
          if (busy() || !study.interviews.includes(entry.interview)) return;
          if (folder) {
            study.removeInterview(entry.interview.id);
            closeDialog();
            message("Interview folder removed.");
          } else api.removeNode(entry.node.id);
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
    if (e.kind === "machine")
      return [
        { label: "Choose a file", run: () => machines.choose(e.item), primary: true },
        { label: "Remove", run: () => removeEntry(e), destructive: true, secondary: true },
      ];
    if (e.kind === "collection") {
      const actions = [{ label: "Open folder", run: () => open(e.key), primary: true }];
      if (e.summary.originals || e.summary.results)
        actions.push({
          label: "Add a brick",
          run: () => openCollectionLibrary(e.interview),
          disabled: busy(),
        });
      if (
        [...e.interview.kit.sources.values()].some(
          (source) => source.type === namespace + "InterviewVideo",
        )
      ) {
        actions.push({
          label: "Choose frames",
          run: () => {
            if (!busy() && activate(e.interview)) api.openFramePicker(e.interview);
          },
          disabled: busy(),
        });
      }
      return actions;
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
      if (e.kind === "folder" || e.node?.output) {
        commands.push({
          label: "Show collected files",
          run: () => selectVisible("collection:" + e.interview.id),
          secondary: true,
        });
      }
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
    } else if (e.kind === "utility" || ["note", "text", "title", "section"].includes(e.kind)) {
      commands.push({
        label:
          e.kind === "utility"
            ? "Edit study tool"
            : e.kind === "section"
              ? "Section layout"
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
            run: () => disconnect(child.interview, child.node),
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
        { label: "Add a machine here", run: () => pickMachine(at) },
        { label: "Add text here", run: () => authoring.activate("text", { at }) },
        { label: "Fit board", run: () => fitBoard() },
      ],
    };
  });
  function newFolder(at) {
    const form = el("form", null, "study-form"),
      name = el("input");
    name.required = true;
    name.pattern = ".*\\S.*";
    name.title = "Enter a name with at least one visible character.";
    name.maxLength = 100;
    name.value = "Interview " + (study.interviews.length + 1);
    const copy = el("select");
    copy.append(new Option("Empty folder", ""));
    for (const r of study.interviews) copy.append(new Option("Copy flow from " + r.name, r.id));
    const submit = el("button", "Add folder", "button primary");
    submit.type = "submit";
    form.append(field("Folder name", name), field("Starting flow", copy), submit);
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!name.value.trim()) return;
      try {
        const r = study.addInterview({
          name: name.value.trim(),
          sources: [],
          copyFrom: copy.value || undefined,
          starter: false,
        });
        positionFlow(r, at);
        closeDialog();
        selectVisible("folder:" + r.id);
      } catch (err) {
        message(err.message);
      }
    };
    openDialog("Add an interview folder", form);
    name.select();
  }
  function positionFlow(interview, at) {
    const group = describeFlows(study).filter((e) => e.interview === interview),
      folder = group.find((e) => e.kind === "folder");
    if (!at) {
      const earlier = study.interviews.filter((r) => r !== interview);
      const content = [...entries.values()].filter(
        (e) => e.interview !== interview && e.kind !== "section",
      );
      const previous = earlier.at(-1),
        previousRow = earlier.at(-2);
      const previousArea = bounds(content.filter((e) => e.interview === previous));
      const rowArea = bounds(
        content.filter((e) => e.interview === previousRow || e.interview === previous),
      );
      const first = entries.get("folder:" + earlier[0]?.id);
      const candidate =
        earlier.length % 2 && previousArea
          ? { x: previousArea.x + previousArea.width + 146, y: previousArea.y }
          : { x: first?.x || 0, y: rowArea ? rowArea.y + rowArea.height + 110 : 0 };
      at = nextSpace({ ...bounds(group), ...candidate }, content);
    }
    for (const e of group) {
      if (e.kind !== "collection")
        place(study.board, e.key, { x: at.x + e.x - folder.x, y: at.y + e.y - folder.y });
    }
    study.touch();
  }
  function fileMenu() {
    const form = el("form", null, "study-form"),
      name = el("input");
    name.required = true;
    name.pattern = ".*\\S.*";
    name.title = "Enter a name with at least one visible character.";
    name.maxLength = 120;
    name.value = study.title;
    const save = el("button", "Rename board", "button");
    save.type = "submit";
    form.append(
      field("Board name", name),
      save,
      button("Study details and backups", () => {
        closeDialog();
        api.utility.study();
      }),
      button("Canvas controls", () =>
        openDialog(
          "Canvas controls",
          el("p", "Scroll or pinch to zoom. Drag empty space to pan."),
          el(
            "p",
            "Drag a brick to move it. Click its name to open it. For more actions, right-click or press Shift+F10.",
          ),
          el(
            "p",
            "Tab to a brick, press Enter to open it or use the arrow keys to move it. Delete or Backspace removes a brick or disconnects a focused wire.",
          ),
        ),
      ),
    );
    const guide = el("a", "Field guide", "plain");
    guide.href = "../field-guide/";
    form.append(guide);
    form.onsubmit = (e) => {
      e.preventDefault();
      if (name.value.trim()) {
        study.title = name.value.trim();
        study.touch();
        closeDialog();
        sync();
      }
    };
    openDialog("Board settings", form);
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
      else library.open(shelfButton, { interview: current()?.interview });
      return;
    }
    library.close();
    if (authoring.activate(kind, { at })) return;
    if (kind === "machine") pickMachine(at);
    else if (kind === "folder") newFolder(at);
    else addOrEdit(kind, at);
  }
  for (const control of document.querySelectorAll("[data-board-tool]")) {
    const kind = control.dataset.boardTool;
    control.onclick = () => tool(kind);
    if (["image", "folder", "machine"].includes(kind)) {
      control.draggable = true;
      control.ondragstart = (e) => e.dataTransfer.setData("application/x-brickbox-object", kind);
    }
  }
  $("board-file").onclick = fileMenu;
  $("board-zoom-out").onclick = () => camera.zoomBy(0.8);
  $("board-zoom-in").onclick = () => camera.zoomBy(1.25);
  const fitBoard = () => camera.fit(null, { padding: viewport.clientWidth < 600 ? 28 : 100 });
  $("board-fit").onclick = fitBoard;
  function supported(e) {
    return [...e.dataTransfer.types].some((type) =>
      ["Files", "application/x-brickbox-method", "application/x-brickbox-object"].includes(type),
    );
  }
  viewport.addEventListener("dragover", (e) => {
    if (supported(e)) e.preventDefault();
  });
  viewport.addEventListener("drop", async (e) => {
    if (!supported(e)) return;
    e.preventDefault();
    if (busy()) return;
    const at = camera.toWorld(e.clientX, e.clientY),
      where = entries.get(e.target.closest(".board-item")?.dataset.key);
    const method = e.dataTransfer.getData("application/x-brickbox-method"),
      kind = e.dataTransfer.getData("application/x-brickbox-object");
    if (where?.kind === "collection") {
      dragSource = null;
      if (method) {
        library.close();
        addMethod(method, {
          interview: where.interview,
          target: where,
          fromCollection: true,
          drop: true,
        });
        return;
      }
      message("Drop this on empty space.");
      return;
    }
    if (method) {
      library.close();
      addMethod(method, {
        ...dragSource,
        target: where?.interview ? where : null,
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
    const files = [...e.dataTransfer.files],
      input = [],
      photos = [];
    for (const f of files)
      (/\.(png|jpe?g|webp)$/i.test(f.name) ||
      ["image/png", "image/jpeg", "image/webp"].includes(f.type)
        ? photos
        : input
      ).push(f);
    const original = study.board;
    try {
      const images = await Promise.all(photos.map(imageItem));
      if (original !== study.board) return;
      let key;
      if (input.length) {
        const r = await addInterviewFiles(study, input);
        positionFlow(r, at);
        key = "folder:" + r.id;
      }
      let x = at.x + (input.length ? 265 : 0);
      for (const photo of images) {
        const size = defaultObjectSize("image"),
          item = addItem(study.board, photo, { ...size, x, y: at.y });
        key = item.id;
        x += size.width + 24;
      }
      if (key) {
        study.touch();
        selectVisible(key);
      }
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
      disconnect(child.interview, child.node);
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
      openMachineLink();
      window.addEventListener("hashchange", openMachineLink);
    },
  };
}
