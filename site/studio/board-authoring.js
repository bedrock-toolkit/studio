import { addItem, removeItem, updateItem } from "./board-model.js";
import { snapPoint } from "./board-grid.js";
import { boardColors, defaultObjectSize } from "./board-objects.js";

const kinds = ["note", "text", "title", "section"];
const hintFor = (kind) =>
  kind === "section"
    ? "Drag to draw a frame"
    : kind === "note"
      ? "Place your sticky note"
      : "Click to write";

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}
function button(label, fn) {
  const control = make("button", "", label);
  control.type = "button";
  control.addEventListener("click", fn);
  return control;
}
function locate(node, box) {
  for (const [style, key] of [
    ["left", "x"],
    ["top", "y"],
    ["width", "width"],
    ["height", "height"],
  ]) {
    node.style[style] = box[key] + "px";
  }
}
function stop(event) {
  event.preventDefault();
  event.stopImmediatePropagation();
}

export function createBoardAuthoring({
  study,
  boardText,
  viewport,
  world,
  camera,
  toolRail,
  selectVisible,
  sync,
  refresh,
}) {
  const controller = new AbortController();
  const rail = toolRail || document.getElementById("board-tools");
  let armed, palette, instruction, gesture, preview, editor;
  let board = study.board;
  function listen(node, type, callback, options) {
    node.addEventListener(type, callback, { ...options, signal: controller.signal });
  }
  function toolFor(kind) {
    return rail?.querySelector('[data-board-tool="' + (kind === "title" ? "text" : kind) + '"]');
  }
  function focusBoard() {
    viewport.focus({ preventScroll: true });
  }
  function clearPreview() {
    preview?.remove();
    preview = null;
  }
  function showPreview(kind, color, box) {
    if (!preview) {
      preview = make("div", "board-author-shadow");
      preview.setAttribute("aria-hidden", "true");
      world.append(preview);
    }
    preview.dataset.kind = kind;
    preview.dataset.color = color || "sky";
    locate(preview, box);
  }
  function endGesture() {
    if (gesture && gesture.owner.hasPointerCapture(gesture.pointerId)) {
      gesture.owner.releasePointerCapture(gesture.pointerId);
    }
    gesture = null;
    clearPreview();
  }
  function closePalette() {
    palette?.remove();
    palette = null;
    toolFor("note")?.setAttribute("aria-expanded", "false");
  }
  function disarm() {
    if (armed) toolFor(armed.kind)?.setAttribute("aria-pressed", "false");
    armed = null;
    delete viewport.dataset.authoring;
    instruction?.remove();
    instruction = null;
    closePalette();
    endGesture();
  }
  function defaultBox(kind) {
    const rect = viewport.getBoundingClientRect(),
      size = defaultObjectSize(kind);
    const center = camera.toWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return { x: center.x - size.width / 2, y: center.y - size.height / 2, ...size };
  }
  function arm(kind, color) {
    disarm();
    armed = { kind, color, board: study.board };
    toolFor(kind)?.setAttribute("aria-pressed", "true");
    viewport.dataset.authoring = kind;
    instruction = make("div", "board-author-instruction");
    instruction.dataset.boardControl = "";
    const hint = make("span", "", hintFor(kind));
    hint.setAttribute("role", "status");
    const centered = button("Place in centre", () => begin(kind, defaultBox(kind), color));
    const exit = button("Cancel", () => {
      disarm();
      toolFor(kind)?.focus();
    });
    instruction.append(hint, centered, exit);
    viewport.parentElement.append(instruction);

    focusBoard();
  }

  function revealFrameName() {
    const field = editor.input.getBoundingClientRect();
    const visible = viewport.getBoundingClientRect();
    const left = visible.left + Math.min(72, visible.width / 5);
    const top = visible.top + Math.min(74, visible.height / 5);
    const x = Math.max(left, Math.min(field.left, visible.right - Math.min(field.width, visible.width - 90) - 12));
    const y = Math.max(top, Math.min(field.top, visible.bottom - field.height - 66));
    if (Math.abs(x - field.left) > 0.5 || Math.abs(y - field.top) > 0.5)
      camera.panBy(x - field.left, y - field.top);
  }
  function persistText() {
    const e = editor;
    if (!e || study.board !== e.board) return;
    const typed = e.input.value;
    const value = typed.trim() ? typed : "";
    if (!value && e.isNew) {
      // A new, empty draft has no board footprint, even if the page reloads.
      if (e.item) {
        removeItem(e.board, e.item.id);
        e.item = null;
        delete e.host.dataset.itemId;
        study.touch();
        refresh?.();
      }
      return;
    }
    const data = { title: value };
    if (e.color) data.color = e.color;
    if (!e.item) {
      e.item = addItem(e.board, { id: e.id, kind: e.kind, ...data }, e.box);
      e.host.dataset.itemId = e.item.id;
    } else {
      if (e.item.title === value && (!e.color || e.item.color === e.color)) return;
      updateItem(e.board, e.item.id, data);
    }
    study.touch();
    refresh?.();
  }
  function closeEditor({ focus = false, detached = false } = {}) {
    const e = editor;
    if (!e) return;
    if (!detached) persistText();
    editor = null;
    e.host.remove();
    sync?.();
    if (focus && !detached) {
      if (e.item && e.board === study.board) selectVisible?.(e.item.id);
      else focusBoard();
    }
  }
  function begin(kind, position, color, item) {
    if (!kinds.includes(kind)) return false;
    disarm();
    closeEditor();
    const box = item ? { ...defaultObjectSize(kind), ...position } : snapPoint({ ...defaultObjectSize(kind), ...position });
    if (kind !== "section") {
      const created = item || addItem(study.board, {kind, ...(color ? {color} : {})}, box);
      if (!item) boardText.draft(created);
      sync();
      selectVisible(created.id);
      return boardText.focus(created);
    }
    const host = make("div", "board-inline-editor");
    host.dataset.boardInline = "";
    host.dataset.boardControl = "";
    if (item) host.dataset.itemId = item.id;
    locate(host, box);
    const input = make("input", "board-inline-input");
    input.value = item?.title || "";
    input.setAttribute("aria-label", "Frame name");
    input.placeholder = "Frame name";
    input.enterKeyHint = "done";
    host.dataset.kind = kind;
    host.dataset.color = color || "sky";
    input.autocomplete = "off";
    input.setAttribute("aria-keyshortcuts", "Escape Control+Enter Meta+Enter");
    input.spellcheck = true;
    const e = {
      host,
      input,
      item,
      id: item?.id || crypto.randomUUID(),
      isNew: !item,
      kind,
      color,
      board: study.board,
      box,
    };
    editor = e;
    host.append(input);
    world.append(host);
    input.addEventListener("input", persistText);
    host.addEventListener("keydown", (event) => {
      if (event.target === input && ["Backspace", "Delete"].includes(event.key)) {
        // Keep the browser's native text operation inside the editor.
        event.stopPropagation();
        return;
      }
      if (event.isComposing) return;
      if (event.key === "Escape") {
        stop(event);
        closeEditor({ focus: true });
      } else if (
        event.target === input &&
        event.key === "Enter" &&
        !event.shiftKey
      ) {
        stop(event);
        closeEditor({ focus: true });
      }
    });
    input.focus({ preventScroll: true });
    if (item) input.setSelectionRange(input.value.length, input.value.length);
    revealFrameName();
    return true;
  }
  function edit(item) {
    if (!item || !kinds.includes(item.kind) || !study.board.positions[item.id]) return false;
    if (item.kind !== "section") return boardText.focus(item);
    if (editor?.item?.id === item.id) {
      editor.input.focus({ preventScroll: true });
      return true;
    }
    return begin("section", study.board.positions[item.id], item.color || "sky", item);
  }

  function paletteForNotes() {
    const anchor = toolFor("note");
    if (!anchor) {
      arm("note", "gold");
      return;
    }
    palette = make("div", "board-note-palette");
    palette.dataset.notePalette = "";
    palette.dataset.boardControl = "";
    palette.setAttribute("role", "group");
    palette.setAttribute("aria-label", "Sticky note colour");
    palette.append(make("span", "board-palette-label", "Sticky notes"));
    for (const [color, label] of Object.entries(boardColors)) {
      const swatch = button(label, () => arm("note", color));
      swatch.dataset.noteColor = color;
      swatch.dataset.color = color;
      swatch.setAttribute("aria-label", label);
      swatch.title = label;
      swatch.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        gesture = {
          owner: swatch,
          pointerId: event.pointerId,
          clientX: event.clientX,
          clientY: event.clientY,
          color,
          fromPalette: true,
        };
        swatch.setPointerCapture(event.pointerId);
      });
      palette.append(swatch);
    }
    viewport.parentElement.append(palette);
    anchor.setAttribute("aria-expanded", "true");
    const r = anchor.getBoundingClientRect();
    const root = viewport.parentElement.getBoundingClientRect();
    palette.style.left =
      Math.max(8, Math.min(r.right - root.left + 8, root.width - palette.offsetWidth - 8)) + "px";
    palette.style.top =
      Math.max(8, Math.min(r.top - root.top, root.height - palette.offsetHeight - 8)) + "px";
    palette.querySelector("button")?.focus({ preventScroll: true });
  }
  function activate(kind, { at, color } = {}) {
    if (!kinds.includes(kind)) return false;
    const repeatPalette = kind === "note" && palette && !at;
    closeEditor();
    disarm();
    if (repeatPalette) return true;
    if (at)
      return begin(
        kind,
        at,
        color || (kind === "note" ? "gold" : kind === "section" ? "sky" : undefined),
      );
    if (kind === "note" && !color) paletteForNotes();
    else arm(kind, color || (kind === "section" ? "sky" : undefined));
    return true;
  }

  function drawingBox(g, x, y) {
    const end = camera.toWorld(x, y);
    if (g.kind !== "section" || Math.hypot(x - g.clientX, y - g.clientY) < 5) {
      return { ...defaultObjectSize(g.kind), ...g.start };
    }
    return {
      x: Math.min(g.start.x, end.x),
      y: Math.min(g.start.y, end.y),
      width: Math.max(1, Math.abs(end.x - g.start.x)),
      height: Math.max(1, Math.abs(end.y - g.start.y)),
    };
  }
  function isCanvasPoint(x, y) {
    const hit = document.elementFromPoint(x, y);
    return hit && viewport.contains(hit);
  }
  listen(
    viewport,
    "pointerdown",
    (event) => {
      if (!armed || !event.isPrimary || event.button !== 0) return;
      const start = camera.toWorld(event.clientX, event.clientY);
      gesture = {
        owner: viewport,
        pointerId: event.pointerId,
        kind: armed.kind,
        color: armed.color,
        start,
        clientX: event.clientX,
        clientY: event.clientY,
      };
      viewport.setPointerCapture(event.pointerId);
      stop(event);
    },
    { capture: true },
  );
  listen(
    window,
    "pointermove",
    (event) => {
      const g = gesture;
      if (!g || g.pointerId !== event.pointerId) return;
      if (g.fromPalette) {
        if (Math.hypot(event.clientX - g.clientX, event.clientY - g.clientY) < 6 && !g.moved)
          return;
        g.moved = true;
        palette?.classList.add("dragging-swatch");
        if (isCanvasPoint(event.clientX, event.clientY)) {
          showPreview("note", g.color, {
            ...defaultObjectSize("note"),
            ...camera.toWorld(event.clientX, event.clientY),
          });
        } else clearPreview();
      } else if (g.kind === "section") {
        showPreview(g.kind, g.color, drawingBox(g, event.clientX, event.clientY));
      }
      stop(event);
    },
    { capture: true },
  );
  listen(
    window,
    "pointerup",
    (event) => {
      const g = gesture;
      if (!g || g.pointerId !== event.pointerId) return;
      if (g.fromPalette) {
        if (!g.moved) {
          endGesture();
          if (event.pointerType === "touch") {
            stop(event);
            arm("note", g.color);
          }
          return;
        } // Click/Enter on a swatch arms placement.
        stop(event);
        if (isCanvasPoint(event.clientX, event.clientY))
          begin("note", camera.toWorld(event.clientX, event.clientY), g.color);
        else {
          endGesture();
          palette?.classList.remove("dragging-swatch");
        }
      } else {
        const box = drawingBox(g, event.clientX, event.clientY);
        stop(event);
        begin(g.kind, box, g.color);
      }
    },
    { capture: true },
  );
  listen(
    window,
    "pointercancel",
    (event) => {
      if (gesture?.pointerId !== event.pointerId) return;
      endGesture();
      palette?.classList.remove("dragging-swatch");
    },
    { capture: true },
  );
  listen(
    document,
    "pointerdown",
    (event) => {
      if (editor && !editor.host.contains(event.target)) closeEditor();
      if (palette && !palette.contains(event.target) && !toolFor("note")?.contains(event.target))
        closePalette();
    },
    { capture: true },
  );
  listen(document, "focusin", (event) => {
    if (editor && !editor.host.contains(event.target)) closeEditor();
  });
  listen(
    document,
    "keydown",
    (event) => {
      if (event.isComposing) return;
      if (event.key === "Escape" && (armed || palette)) {
        const trigger = toolFor(armed?.kind || "note");
        stop(event);
        disarm();
        trigger?.focus({ preventScroll: true });
      } else if (armed && event.key === "Enter" && event.target === viewport) {
        stop(event);
        begin(armed.kind, defaultBox(armed.kind), armed.color);
      }
    },
    { capture: true },
  );
  // Touch input may omit the compatibility click immediately after a drag.
  // Handle a complete, stationary tap without also running its delayed click.
  const owner = viewport.parentElement;
  let touch, handledTap;
  listen(
    owner,
    "pointerdown",
    (event) => {
      handledTap = null;
      if (event.pointerType !== "touch" || !event.isPrimary) return;
      const control = event.target.closest("button");
      if (
        control &&
        (kinds.includes(control.dataset.boardTool) ||
          control.closest(".board-inline-tools,.board-author-instruction"))
      ) {
        touch = { control, id: event.pointerId, x: event.clientX, y: event.clientY };
      }
    },
    { capture: true },
  );
  listen(
    owner,
    "pointerup",
    (event) => {
      const prev = touch;
      touch = null;
      if (
        !prev ||
        prev.id !== event.pointerId ||
        !prev.control.contains(event.target) ||
        Math.hypot(event.clientX - prev.x, event.clientY - prev.y) > 8
      )
        return;
      handledTap = { at: performance.now() };
      stop(event);
      prev.control.click();
    },
    { capture: true },
  );
  listen(
    owner,
    "click",
    (event) => {
      // The tap may have opened a panel under the finger. Its compatibility
      // click belongs to the previous control even if the browser retargets it.
      if (
        handledTap &&
        event.detail > 0 &&
        (event.pointerType === "touch" || event.sourceCapabilities?.firesTouchEvents || !event.pointerType) &&
        performance.now() - handledTap.at < 750
      ) {
        handledTap = null;
        stop(event);
      }
    },
    { capture: true },
  );
  listen(owner, "pointercancel", () => {
    touch = null;
  });
  function cancel() {
    disarm();
    closeEditor();
  }
  function syncState() {
    if (study.board !== board) {
      board = study.board;
      disarm();
      if (editor) closeEditor({ detached: true });
    } else if (editor?.item && !board.items.some((item) => item.id === editor.item.id)) {
      closeEditor({ detached: true });
    }
  }
  return {
    activate,
    edit,
    cancel,
    sync: syncState,
    destroy() {
      cancel();
      controller.abort();
    },
  };
}
