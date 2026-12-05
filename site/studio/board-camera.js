// The board stores brick positions in world units. The camera's translation is in
// viewport CSS pixels. Keeping the two spaces separate lets the same point stay
// under the pointer during a zoom, an edge pan, or a two-finger gesture.
const itemSelector = ".board-item[data-key]";
const controlSelector =
  "[data-board-control],input,textarea,select,a[href],summary,[contenteditable=true]";
const minZoom = 0.1,
  maxZoom = 16;
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const point = (event) => ({ x: event.clientX, y: event.clientY });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export function createBoardCamera({ viewport, world, onMove, onSelect, onChange, onOpen }) {
  const events = new AbortController();
  const pointers = new Map();
  let state = { x: 0, y: 0, zoom: 1 };
  let mode = "select",
    holdingSpace = false,
    spaceSelection = null,
    motion = null,
    lastTap = null;
  let wheelTimer = 0,
    edgeFrame = 0,
    edgeTick = 0;
  let dirty = false;
  let zoomFloor = minZoom;
  const oldTouch = viewport.style.touchAction;
  viewport.style.touchAction = "none";
  world.style.transformOrigin = "0 0";
  viewport.dataset.boardMode = mode;
  function listen(element, type, fn, options = {}) {
    element.addEventListener(type, fn, { ...options, signal: events.signal });
  }
  function rect() {
    const box = viewport.getBoundingClientRect();
    const x = box.left + viewport.clientLeft,
      y = box.top + viewport.clientTop;
    return { x, y, width: viewport.clientWidth, height: viewport.clientHeight };
  }
  function toWorld(clientX, clientY) {
    const r = rect();
    return { x: (clientX - r.x - state.x) / state.zoom, y: (clientY - r.y - state.y) / state.zoom };
  }
  function getState() {
    return { ...state };
  }
  function paint() {
    world.style.transform = "translate(" + state.x + "px," + state.y + "px) scale(" + state.zoom + ")";
    // The dot-grid or zoom readout can follow live movement without saving every frame.
    viewport.style.setProperty("--board-zoom", state.zoom);
    viewport.style.setProperty("--board-pan-x", state.x + "px");
    viewport.style.setProperty("--board-pan-y", state.y + "px");
  }
  function change(x, y, zoom) {
    if (![x, y, zoom].every(Number.isFinite) || zoom <= 0) return;
    if (x === state.x && y === state.y && zoom === state.zoom) return;
    state = { x, y, zoom };
    dirty = true;
    paint();
  }
  function commit({ silent = false } = {}) {
    clearTimeout(wheelTimer);
    if (!dirty) return;
    dirty = false;
    if (!silent) onChange?.(getState(), { final: true });
  }
  function setState(next, { silent = true } = {}) {
    if (!next || ![next.x, next.y, next.zoom].every(Number.isFinite) || next.zoom <= 0) return;
    zoomFloor = Math.min(minZoom, next.zoom);
    change(next.x, next.y, Math.min(next.zoom, maxZoom));
    commit({ silent });
  }
  function panBy(dx, dy) {
    if ([dx, dy].every(Number.isFinite)) {
      change(state.x + dx, state.y + dy, state.zoom);
      commit();
    }
  }
  function zoomAt(zoom, p, anchor = toWorld(p.x, p.y)) {
    const r = rect(),
      z = clamp(zoom, zoomFloor, maxZoom);
    change(p.x - r.x - anchor.x * z, p.y - r.y - anchor.y * z, z);
  }
  function zoomBy(factor, clientPoint) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    const r = rect(),
      center = clientPoint || { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    zoomAt(state.zoom * factor, center);
    commit();
  }
  function itemAt(key) {
    return world.querySelector('.board-item[data-key="' + CSS.escape(key) + '"]');
  }
  function position(item) {
    const x = parseFloat(item.style.left),
      y = parseFloat(item.style.top);
    return { x: Number.isFinite(x) ? x : item.offsetLeft, y: Number.isFinite(y) ? y : item.offsetTop };
  }
  function fit(bounds, { silent = false, padding = 44 } = {}) {
    const r = rect();
    if (!r.width || !r.height) return;
    if (!bounds) {
      let left = Infinity,
        top = Infinity,
        right = -Infinity,
        bottom = -Infinity;
      for (const item of world.querySelectorAll(itemSelector)) {
        if (!item.getClientRects().length) continue;
        const { x, y } = position(item);
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x + item.offsetWidth);
        bottom = Math.max(bottom, y + item.offsetHeight);
      }
      bounds = Number.isFinite(left)
        ? { x: left, y: top, width: right - left, height: bottom - top }
        : null;
    }
    if (!bounds) return setState({ x: r.width / 2, y: r.height / 2, zoom: 1 }, { silent });
    const x = bounds.x ?? bounds.left,
      y = bounds.y ?? bounds.top;
    const w = bounds.width ?? bounds.right - x,
      h = bounds.height ?? bounds.bottom - y;
    if (![x, y, w, h].every(Number.isFinite) || w < 0 || h < 0) return;
    const pad = Math.max(0, Math.min(padding, r.width / 5, r.height / 5));
    // Fit also works for a board whose objects are much farther apart than the normal zoom range.
    const zoom = Math.min(
      1,
      (r.width - 2 * pad) / Math.max(w, 1),
      (r.height - 2 * pad) / Math.max(h, 1),
    );
    zoomFloor = Math.min(minZoom, zoom);
    change((r.width - w * zoom) / 2 - x * zoom, (r.height - h * zoom) / 2 - y * zoom, zoom);
    commit({ silent });
  }
  function ensureVisible(key) {
    const item = itemAt(key);
    if (!item || !item.getClientRects().length) return;
    const r = rect(),
      pos = position(item),
      margin = 18;
    const shift = (start, size, limit) => {
      if (size + 2 * margin > limit) return (limit - size) / 2 - start;
      if (start < margin) return margin - start;
      if (start + size > limit - margin) return limit - margin - start - size;
      return 0;
    };
    panBy(
      shift(state.x + pos.x * state.zoom, item.offsetWidth * state.zoom, r.width),
      shift(state.y + pos.y * state.zoom, item.offsetHeight * state.zoom, r.height),
    );
  }
  function setMode(next) {
    if (!["select", "hand"].includes(next)) return;
    mode = next;
    viewport.dataset.boardMode = holdingSpace ? "hand" : mode;
  }
  function setMotion(value) {
    motion = value;
    if (motion && motion.kind !== "pending") viewport.dataset.boardGesture = motion.kind;
    else delete viewport.dataset.boardGesture;
  }
  function moveItem(key, pos, final) {
    const item = itemAt(key);
    if (item) {
      item.style.left = pos.x + "px";
      item.style.top = pos.y + "px";
    }
    onMove?.(key, { ...pos }, { final });
  }
  function dragTo(p) {
    const v = toWorld(p.x, p.y);
    const pos = { x: v.x - motion.grab.x, y: v.y - motion.grab.y };
    if (pos.x === motion.last.x && pos.y === motion.last.y) return;
    motion.last = pos;
    moveItem(motion.key, pos, false);
  }
  function stopEdge() {
    cancelAnimationFrame(edgeFrame);
    edgeFrame = 0;
    edgeTick = 0;
  }
  function edgePan(now) {
    edgeFrame = 0;
    if (motion?.kind !== "move") return;
    const p = pointers.get(motion.id)?.point;
    if (!p) return;
    const r = rect();
    const drive = (coord, low, span) => {
      const strip = Math.min(32, span / 5);
      if (!strip) return 0;
      if (coord < low + strip) return clamp((low + strip - coord) / strip, 0, 1);
      if (coord > low + span - strip) return -clamp((coord - low - span + strip) / strip, 0, 1);
      return 0;
    };
    const vx = drive(p.x, r.x, r.width),
      vy = drive(p.y, r.y, r.height);
    if (!vx && !vy) {
      edgeTick = 0;
      return;
    }
    const amount = Math.min(32, edgeTick ? now - edgeTick : 16) * 0.55;
    edgeTick = now;
    change(state.x + vx * amount, state.y + vy * amount, state.zoom);
    dragTo(p);
    edgeFrame = requestAnimationFrame(edgePan);
  }
  function finishMove() {
    stopEdge();
    if (motion?.kind === "move") moveItem(motion.key, motion.last, true);
  }
  function startPinch() {
    finishMove();
    const [[a, one], [b, two]] = [...pointers].slice(0, 2);
    const center = midpoint(one.point, two.point);
    setMotion({
      kind: "pinch",
      ids: [a, b],
      anchor: toWorld(center.x, center.y),
      zoom: state.zoom,
      distance: Math.max(1, distance(one.point, two.point)),
    });
    lastTap = null;
  }
  function targetItem(target) {
    return target instanceof Element ? target.closest(itemSelector) : null;
  }
  function isControl(target) {
    if (!(target instanceof Element)) return false;
    return (
      !!target.closest(controlSelector) ||
      (!!target.closest("button,[role=button]") && !targetItem(target))
    );
  }
  function capture(id) {
    try {
      viewport.setPointerCapture(id);
    } catch {
      /* The browser may already have cancelled a touch. */
    }
  }
  listen(viewport, "pointerdown", (e) => {
    if (e.defaultPrevented || (e.button !== 0 && e.button !== 1) || isControl(e.target)) return;
    if (pointers.size && !pointers.has(e.pointerId) && e.pointerType !== "touch") return;
    commit(); // End any previous wheel gesture before this pointer sequence.
    if (holdingSpace) spaceSelection = null;
    const p = point(e),
      item = targetItem(e.target);
    pointers.set(e.pointerId, { point: p, type: e.pointerType });
    if (pointers.size >= 2) {
      if (pointers.size === 2) {
        for (const id of pointers.keys()) capture(id);
        startPinch();
      }
      e.preventDefault();
      return;
    }
    const pan = mode === "hand" || holdingSpace || e.button === 1;
    const key = item?.dataset.key;
    // Keep focus on the touched brick. Its rerender can follow selection without a page jump.
    if (!pan && item) item.focus({ preventScroll: true });
    else if (!pan) viewport.focus({ preventScroll: true });
    if (e.button === 1) e.preventDefault();
    const worldPoint = toWorld(p.x, p.y),
      pos = item && position(item);
    setMotion({
      kind: "pending",
      id: e.pointerId,
      start: p,
      camera: getState(),
      key,
      directTitle: !!e.target.closest("[data-board-open]"),
      intendsPan: pan || !item,
      hand: pan,
      pos,
      grab: pos && { x: worldPoint.x - pos.x, y: worldPoint.y - pos.y },
    });
  });
  listen(
    window,
    "pointermove",
    (e) => {
      const tracked = pointers.get(e.pointerId);
      if (!motion || !tracked) return;
      const p = point(e);
      tracked.point = p;
      if (motion.kind === "pinch") {
        if (!motion.ids.includes(e.pointerId)) return;
        const [a, b] = motion.ids.map((id) => pointers.get(id).point);
        zoomAt((motion.zoom * distance(a, b)) / motion.distance, midpoint(a, b), motion.anchor);
        e.preventDefault();
        return;
      }
      if (e.pointerId !== motion.id) return;
      if (motion.kind === "pending") {
        if (distance(motion.start, p) < (e.pointerType === "touch" ? 7 : 4)) return;
        lastTap = null;
        capture(e.pointerId);
        if (motion.intendsPan) setMotion({ ...motion, kind: "pan" });
        else {
          setMotion({ ...motion, kind: "move", last: motion.pos });
          onSelect?.(motion.key);
        }
      }
      e.preventDefault();
      if (motion.kind === "pan")
        change(
          motion.camera.x + p.x - motion.start.x,
          motion.camera.y + p.y - motion.start.y,
          state.zoom,
        );
      else if (motion.kind === "move") {
        dragTo(p);
        if (!edgeFrame) edgeFrame = requestAnimationFrame(edgePan);
      }
    },
    { passive: false },
  );
  function tap(e) {
    if (motion.hand) return;
    const key = motion.key || null,
      p = point(e),
      now = performance.now();
    if (distance(motion.start, p) >= (e.pointerType === "touch" ? 7 : 4)) return;
    const atRelease = document.elementFromPoint(p.x, p.y);
    const title =
      !!key &&
      motion.directTitle &&
      !!atRelease?.closest("[data-board-open]") &&
      targetItem(atRelease)?.dataset.key === key;
    const previous = lastTap;
    const double =
      !!key &&
      previous?.key === key &&
      previous.type === e.pointerType &&
      now - previous.at < 400 &&
      distance(previous, p) < 12;
    // A title opens on the first tap. Its second click must not open another editor.
    lastTap = key && !double ? { ...p, key, at: now, type: e.pointerType, opened: title } : null;
    onSelect?.(key);
    if (double ? !previous.opened : title) onOpen?.(key);
  }
  function release(e) {
    if (!pointers.has(e.pointerId)) return;
    const wasPinch = motion?.kind === "pinch";
    if (motion?.kind === "pending" && e.type === "pointerup") tap(e);
    pointers.delete(e.pointerId);
    if (wasPinch && pointers.size >= 2) startPinch();
    else if (wasPinch && pointers.size === 1) {
      const [[id, remaining]] = pointers;
      setMotion({ kind: "pan", id, start: remaining.point, camera: getState() });
    } else if (!pointers.size) {
      finishMove();
      setMotion(null);
      commit();
    }
  }
  listen(window, "pointerup", release);
  listen(window, "pointercancel", release);
  // A click produced by a screen reader has no preceding pointer sequence.
  listen(viewport, "click", (e) => {
    if (e.defaultPrevented || e.detail !== 0 || isControl(e.target)) return;
    const item = targetItem(e.target);
    if (item) onSelect?.(item.dataset.key);
  });
  listen(viewport, "dragstart", (e) => {
    if (!isControl(e.target)) e.preventDefault();
  });
  listen(viewport, "selectstart", (e) => {
    if (!isControl(e.target)) e.preventDefault();
  });
  listen(
    viewport,
    "wheel",
    (e) => {
      if (e.defaultPrevented || isControl(e.target)) return;
      e.preventDefault();
      if (pointers.size) return;
      lastTap = null;
      const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? viewport.clientHeight : 1;
      // Trackpads may report horizontal-only wheel events. Anchor either axis to the pointer.
      const distance = (e.deltaY || e.deltaX) * scale;
      if (!distance) return;
      zoomAt(state.zoom * Math.exp(clamp(-distance * 0.002, -2, 2)), point(e));
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(commit, 140);
    },
    { passive: false },
  );
  function resetPointers(cancelMove = false) {
    if (cancelMove && motion?.kind === "move") motion.last = motion.pos;
    finishMove();
    for (const id of pointers.keys()) {
      try {
        viewport.releasePointerCapture(id);
      } catch {}
    }
    pointers.clear();
    setMotion(null);
    holdingSpace = false;
    spaceSelection = null;
    viewport.dataset.boardMode = mode;
    lastTap = null;
    commit();
  }
  listen(window, "blur", () => resetPointers());
  listen(window, "keydown", (e) => {
    if (e.defaultPrevented) return;
    if (e.key === "Escape" && motion) {
      e.preventDefault();
      resetPointers(true);
      return;
    }
    const boardFocus = viewport.contains(e.target);
    if (
      (!boardFocus && !(document.activeElement === document.body && viewport.matches(":hover"))) ||
      isControl(e.target)
    )
      return;
    if (e.code === "Space" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (!holdingSpace) spaceSelection = targetItem(e.target)?.dataset.key || null;
      holdingSpace = true;
      viewport.dataset.boardMode = "hand";
      return;
    }
    if (!boardFocus || e.ctrlKey || e.metaKey || e.altKey || motion) return;
    const item = targetItem(e.target),
      key = item?.dataset.key;
    if (e.key === "Enter" && item) {
      e.preventDefault();
      if (!e.repeat) {
        onSelect?.(key);
        onOpen?.(key);
      }
      return;
    }
    const axes = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (axes[e.key]) {
      e.preventDefault();
      const [dx, dy] = axes[e.key];
      if (item && !holdingSpace && mode !== "hand") {
        const pos = position(item),
          step = e.shiftKey ? 64 : 16;
        moveItem(key, { x: pos.x + dx * step, y: pos.y + dy * step }, true);
        onSelect?.(key);
        ensureVisible(key);
      } else {
        const step = e.shiftKey ? 160 : 48;
        panBy(-dx * step, -dy * step);
      }
    } else if (["=", "+", "-", "_"].includes(e.key)) {
      e.preventDefault();
      zoomBy(["=", "+"].includes(e.key) ? 1.2 : 1 / 1.2);
    } else if (e.key === "Home" || e.key === "0") {
      e.preventDefault();
      fit();
    }
  });
  listen(window, "keyup", (e) => {
    if (e.code === "Space" && holdingSpace) {
      holdingSpace = false;
      viewport.dataset.boardMode = mode;
      if (spaceSelection) onSelect?.(spaceSelection);
      spaceSelection = null;
    }
  });
  listen(viewport, "focusin", (e) => {
    const item = targetItem(e.target);
    if (item && !pointers.size) ensureVisible(item.dataset.key);
  });
  paint();
  return {
    getState,
    setState,
    setMode,
    panBy,
    zoomBy,
    fit,
    toWorld,
    ensureVisible,
    destroy() {
      resetPointers();
      events.abort();
      clearTimeout(wheelTimer);
      stopEdge();
      viewport.style.touchAction = oldTouch;
      delete viewport.dataset.boardMode;
      delete viewport.dataset.boardGesture;
    },
  };
}
