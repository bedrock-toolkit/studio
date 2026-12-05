// The same commands power mouse, keyboard and touch actions. Keep the menu in
// viewport coordinates so it stays readable at any board zoom.
export function createBoardMenu(viewport, commandsFor) {
  const menu = document.createElement("div");
  menu.className = "board-context-menu";
  menu.id = "board-context-menu";
  menu.setAttribute("role", "menu");
  menu.tabIndex = -1;
  menu.hidden = true;
  document.body.append(menu);
  let returnTo = viewport;
  function close(restore = false) {
    if (menu.hidden) return;
    menu.hidden = true;
    menu.replaceChildren();
    if (restore) (returnTo.isConnected ? returnTo : viewport).focus({ preventScroll: true });
  }
  function show(target, x, y, trigger) {
    const commands = commandsFor(target, x, y);
    if (!commands?.actions.length) return false;
    returnTo = trigger || target.closest(".board-item,.flow-disconnect") || viewport;
    menu.setAttribute("aria-label", commands.title);
    const heading = document.createElement("div");
    heading.className = "board-menu-title";
    heading.textContent = commands.title;
    heading.setAttribute("aria-hidden", "true");
    menu.replaceChildren(heading);
    for (const command of commands.actions) {
      const row = document.createElement("button");
      row.type = "button";
      row.tabIndex = -1;
      row.setAttribute("role", command.checked === undefined ? "menuitem" : "menuitemcheckbox");
      if (command.checked !== undefined) row.setAttribute("aria-checked", String(command.checked));
      row.textContent = command.label;
      row.disabled = Boolean(command.disabled);
      if (command.destructive) row.className = "board-menu-remove";
      row.onclick = () => {
        close(true);
        command.run();
      };
      menu.append(row);
    }
    menu.hidden = false;
    menu.style.left =
      Math.max(6, Math.min(x, document.documentElement.clientWidth - menu.offsetWidth - 6)) + "px";
    menu.style.top = Math.max(6, Math.min(y, window.innerHeight - menu.offsetHeight - 6)) + "px";
    (menu.querySelector("button:enabled") || menu).focus({ preventScroll: true });
    return true;
  }
  function editable(target) {
    return target.closest(
      'input,textarea,select,[contenteditable="true"],[contenteditable="plaintext-only"],a[href]',
    );
  }
  viewport.addEventListener("contextmenu", (event) => {
    if (editable(event.target)) return;
    event.preventDefault();
    let x = event.clientX,
      y = event.clientY;
    if (!x && !y) {
      const box = event.target.getBoundingClientRect();
      x = box.left + box.width / 2;
      y = box.top + box.height / 2;
    }
    show(event.target, x, y);
  });
  viewport.addEventListener("keydown", (event) => {
    if (
      (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) ||
      editable(event.target)
    )
      return;
    event.preventDefault();
    const box = event.target.getBoundingClientRect();
    show(event.target, box.left + box.width / 2, box.top + box.height / 2, event.target);
  });
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (!menu.contains(event.target)) close();
    },
    true,
  );
  document.addEventListener("focusin", (event) => {
    if (!menu.contains(event.target)) close();
  });
  menu.addEventListener("contextmenu", (event) => event.preventDefault());
  menu.addEventListener("keydown", (event) => {
    const rows = [...menu.querySelectorAll("button:enabled")];
    const index = rows.indexOf(document.activeElement);
    if (event.key === "Tab" || event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    const next = {
      ArrowDown: (index + 1) % rows.length,
      ArrowUp: (index - 1 + rows.length) % rows.length,
      Home: 0,
      End: rows.length - 1,
    }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      rows[next]?.focus();
    }
  });
  window.addEventListener("resize", () => close());
  viewport.addEventListener("wheel", () => close(), { passive: true });
  return { close, show };
}
