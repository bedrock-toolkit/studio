// Both interaction paths edit the same typed graph. A pointer drop never adds
// intermediate tools in the background. The shelf picker can offer that choice.
import { typeLabel } from "./engine.js";

export function setupConnections({
  kit,
  methods,
  busy,
  announce,
  openDialog,
  closeDialog,
  labelOf,
  onRewire,
}) {
  const board = document.querySelector(".grid-paper");
  const source = board.querySelector(".source-row");
  const shelf = document.getElementById("bricks");
  const dropZone = document.createElement("div");
  dropZone.className = "loose-drop";
  dropZone.textContent = "Drop here without an input";
  dropZone.hidden = true;
  board.append(dropZone);
  let pressed = null;
  let dragged = null;
  let hovered = null;
  const nodeOf = (id) => kit.nodes.find((node) => node.id === id);
  const boardButton = (id) => board.querySelector('[data-node="' + CSS.escape(id) + '"] .block');
  function button(label, className, click) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = className;
    b.textContent = label;
    b.addEventListener("click", click);
    return b;
  }
  function options({ skillId, nodeId }, sourceOnly = false) {
    const ids = [...kit.sources.keys()];
    if (!sourceOnly) ids.push(...kit.nodes.map((node) => node.id));
    return ids.filter((id) => (nodeId ? kit.canConnect(nodeId, id) : kit.compatible(skillId, id)));
  }
  function attach(brick, from) {
    if (busy()) return;
    let id = brick.nodeId;
    if (id) {
      const changed = kit.connect(id, from);
      if (changed.size) onRewire(changed);
    } else id = kit.add(brick.skillId, from);
    const label = methods.get(brick.skillId).label;
    announce(
      from
        ? label + " connected to " + labelOf(from) + "."
        : label + " has no input. Open the brick to connect it.",
    );
    closeDialog();
    boardButton(id)?.focus();
  }
  function displayName(id) {
    const node = nodeOf(id);
    if (!node) return labelOf(id);
    // Duplicate tools can have different inputs and results on the same board.
    const peers = kit.nodes.filter((peer) => peer.skillId === node.skillId);
    return labelOf(id) + (peers.length > 1 ? " (" + (peers.indexOf(node) + 1) + ")" : "");
  }
  function picker(brick, ids) {
    if (!ids.length) return;
    const label = document.createElement("label");
    label.className = "field";
    const caption = document.createElement("span");
    caption.textContent = "Use material from";
    const select = document.createElement("select");
    for (const id of ids) select.add(new Option(displayName(id), id));
    label.append(caption, select);
    openDialog(
      "Connect " + methods.get(brick.skillId).label,
      label,
      button("Connect input", "button primary", () => attach(brick, select.value)),
    );
  }
  function controls(node) {
    const area = document.createElement("div");
    area.className = "input-controls";
    const brick = { skillId: node.skillId, nodeId: node.id };
    const ids = options(brick).filter((id) => id !== node.from);
    if (ids.length)
      area.append(
        button(node.from ? "Change input" : "Connect input", "button", () => picker(brick, ids)),
      );
    else if (!node.from) {
      const tip = document.createElement("p");
      tip.className = "muted";
      tip.textContent =
        "Add a brick that makes " +
        methods
          .get(node.skillId)
          .inputs.map((type) => typeLabel(type).toLowerCase())
          .join(" or ") +
        ", or change your starting material.";
      area.append(tip);
    }
    if (node.from) area.append(button("Disconnect input", "plain", () => attach(brick, null)));
    return area;
  }
  function clearMarks() {
    for (const target of board.querySelectorAll("[data-drop-choice]")) {
      delete target.dataset.dropChoice;
      target.classList.remove("drop-over");
    }
    hovered = null;
    dropZone.hidden = true;
    board.classList.remove("dragging-brick");
    dragged = null;
  }
  function rememberPress(event) {
    // Scrolling can move another shelf row under the pointer before the native
    // drag starts. Preserve the brick that the researcher actually picked up.
    pressed = event.target.closest("[data-skill], [data-node]");
  }
  function start(event) {
    if (busy()) {
      event.preventDefault();
      return;
    }
    const origin = pressed?.isConnected ? pressed : event.target;
    const tool = origin.closest("[data-skill]");
    const row = origin.closest("[data-node]");
    const node = row && nodeOf(row.dataset.node);
    if (!tool && !node) return;
    clearMarks();
    dragged = {
      skillId: node?.skillId || tool.dataset.skill,
      nodeId: node?.id,
    };
    event.dataTransfer.effectAllowed = node ? "move" : "copy";
    event.dataTransfer.setData("application/x-brickbox-tool", dragged.skillId);
    const eligible = new Set(options(dragged));
    source.dataset.dropChoice = options(dragged, true).length ? "fits" : "blocked";
    for (const block of board.querySelectorAll(".brick-line .block")) {
      const id = block.closest("[data-node]").dataset.node;
      block.dataset.dropChoice = eligible.has(id) ? "fits" : "blocked";
    }
    dropZone.dataset.dropChoice = "loose";
    dropZone.hidden = false;
    board.classList.add("dragging-brick");
  }
  function over(event) {
    if (!dragged || busy()) return;
    event.preventDefault();
    const target = event.target.closest("[data-drop-choice]") || dropZone;
    event.dataTransfer.dropEffect =
      target.dataset.dropChoice === "blocked" ? "none" : dragged.nodeId ? "move" : "copy";
    if (target === hovered) return;
    hovered?.classList.remove("drop-over");
    hovered = target;
    hovered.classList.add("drop-over");
  }
  function drop(event) {
    if (!dragged) return;
    event.preventDefault();
    const brick = dragged;
    const target = event.target.closest("[data-drop-choice]");
    const blocked = target?.dataset.dropChoice === "blocked";
    clearMarks();
    if (busy()) return;
    if (blocked) {
      announce("These bricks do not connect. Choose an input marked Fits.");
      return;
    }
    if (target === source) {
      const ids = options(brick, true);
      if (ids.length > 1) picker(brick, ids);
      else if (ids.length) attach(brick, ids[0]);
    } else attach(brick, target?.closest("[data-node]")?.dataset.node || null);
  }
  document.addEventListener("pointerdown", rememberPress);
  document.addEventListener("pointerup", () => { pressed = null; });
  shelf.addEventListener("dragstart", start);
  board.addEventListener("dragstart", start);
  document.addEventListener("dragend", clearMarks);
  board.addEventListener("dragover", over);
  board.addEventListener("drop", drop);
  return { controls };
}
