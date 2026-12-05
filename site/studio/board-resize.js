// Resizing a frame changes its boundary. Only moving a frame carries its contents.
export function resizeHandle({ item, camera, position, preview, commit }) {
  const grip = document.createElement("button");
  grip.type = "button";
  grip.className = "canvas-resize";
  grip.dataset.boardControl = "";
  grip.title = "Resize " + item.kind;
  grip.setAttribute("aria-label", "Resize " + item.kind);
  grip.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const id = event.pointerId,
      start = camera.toWorld(event.clientX, event.clientY),
      original = position();
    let next = original;
    grip.setPointerCapture(id);
    const drag = new AbortController();
    function stop(keep) {
      drag.abort();
      if (grip.hasPointerCapture(id)) grip.releasePointerCapture(id);
      if (keep) commit(next);
      else preview(original);
    }
    grip.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerId !== id) return;
        const p = camera.toWorld(e.clientX, e.clientY);
        next = {
          width: Math.max(72, original.width + p.x - start.x),
          height: Math.max(48, original.height + p.y - start.y),
        };
        preview(next);
      },
      { signal: drag.signal },
    );
    grip.addEventListener(
      "pointerup",
      (e) => {
        if (e.pointerId === id) stop(true);
      },
      { signal: drag.signal },
    );
    grip.addEventListener("lostpointercapture", () => stop(false), { signal: drag.signal });
    grip.addEventListener("pointercancel", () => stop(false), { signal: drag.signal });
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          stop(false);
        }
      },
      { signal: drag.signal },
    );
  });
  grip.addEventListener("keydown", (e) => {
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      e.key
    ];
    if (!delta) return;
    e.preventDefault();
    e.stopPropagation();
    const size = position(),
      n = e.shiftKey ? 32 : 8;
    commit({
      width: Math.max(72, size.width + delta[0] * n),
      height: Math.max(48, size.height + delta[1] * n),
    });
  });
  return grip;
}
