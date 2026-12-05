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
        : label + " has no input. Choose Connect input to attach it.",
    );
    closeDialog();
    const target = boardButton(id);
    (from
      ? target
      : target?.closest("[data-node]")?.querySelector(".brick-connect") || target
    )?.focus();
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
  function inputControl(node) {
    return button("Connect input", "brick-connect", () => {
      if (busy() || node.from) return;
      const brick = { skillId: node.skillId, nodeId: node.id };
      const ids = options(brick);
      if (ids.length) return picker(brick, ids);
      const note = document.createElement("p");
      note.textContent =
        "This brick needs " +
        methods
          .get(node.skillId)
          .inputs.map((type) => typeLabel(type).toLowerCase())
          .join(" or ") +
        ". Add matching material or a brick that makes it.";
      openDialog(
        "Connect " + methods.get(node.skillId).label,
        note,
        button("Back to the board", "button", closeDialog),
      );
    });
  }
  const wireLayer = document.createElement("div");
  wireLayer.className = "wire-controls";
  const hitMap = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  hitMap.setAttribute("class", "wires wire-hit-map");
  hitMap.setAttribute("aria-hidden", "true");
  board.append(hitMap, wireLayer);
  const links = new Map();
  function drawWireControls(specs) {
    const current = new Set(specs.map((spec) => spec.node.id));
    for (const [id, pair] of links)
      if (!current.has(id)) {
        pair.control.remove();
        pair.hit.remove();
        links.delete(id);
      }
    for (const { node, x, y, path } of specs) {
      let pair = links.get(node.id);
      if (!pair) {
        const control = button("×", "wire-disconnect", () =>
          attach({ skillId: node.skillId, nodeId: node.id }, null),
        );
        control.dataset.wire = node.id;
        const face = document.createElement("span");
        face.textContent = "×";
        control.replaceChildren(face);
        const hit = document.createElementNS("http://www.w3.org/2000/svg", "path");
        hit.setAttribute("class", "wire-pick");
        hit.addEventListener("pointerenter", () => control.classList.add("near-wire"));
        hit.addEventListener("pointerleave", () => control.classList.remove("near-wire"));
        hitMap.append(hit);
        wireLayer.append(control);
        pair = { hit, control };
        links.set(node.id, pair);
      }
      const label = "Disconnect " + displayName(node.from) + " from " + displayName(node.id);
      pair.control.title = label;
      pair.control.setAttribute("aria-label", label);
      pair.control.disabled = node.status === "running";
      pair.control.style.left = Math.max(22, x - 22) + "px";
      pair.control.style.top = y + "px";
      pair.hit.setAttribute("d", path);
    }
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
    pressed = event.target.closest("[data-skill], .block");
  }
  function start(event) {
    if (
      event.target.closest(".section-grip") ||
      event.dataTransfer.types.includes("application/x-brickbox-section-node")
    )
      return;
    if (busy()) {
      event.preventDefault();
      return;
    }
    const origin = pressed?.isConnected ? pressed : event.target;
    const tool = origin.closest("[data-skill]");
    const row = origin.closest(".block")?.closest("[data-node]");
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
  document.addEventListener("pointerup", () => {
    pressed = null;
  });
  shelf.addEventListener("dragstart", start);
  board.addEventListener("dragstart", start);
  document.addEventListener("dragend", clearMarks);
  board.addEventListener("brickbox-section-move", clearMarks);
  board.addEventListener("dragover", over);
  board.addEventListener("drop", drop);
  return { inputControl, drawWireControls };
}
