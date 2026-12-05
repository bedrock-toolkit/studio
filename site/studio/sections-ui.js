function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function namesFor(interview) {
  const { sectionNames = [], sections = {} } = interview.view;
  return [
    ...new Set(
      [...sectionNames, ...interview.kit.nodes.map((n) => sections[n.id])].filter(Boolean),
    ),
  ];
}

export function createSectionBoard({
  board,
  addButton,
  getInterview,
  createBlock,
  titleFor,
  openDialog,
  closeDialog,
  announce,
  changed,
  busy,
}) {
  let dragged = null;
  let over = null;
  function button(label, cls, handler) {
    const node = el("button", cls, label);
    node.type = "button";
    node.addEventListener("click", handler);
    return node;
  }
  function reset() {
    over?.classList.remove("section-over");
    over = null;
    dragged = null;
    board.classList.remove("moving-section-brick");
  }
  function move(id, section) {
    const interview = getInterview();
    if (!interview || busy() || !interview.kit.nodes.some((n) => n.id === id)) return;
    const names = namesFor(interview);
    if (section && !names.includes(section)) return;
    const view = interview.view;
    if ((view.sections?.[id] || "") === section) {
      closeDialog();
      return;
    }
    // Older study files stored only the section attached to each brick.
    view.sectionNames = names;
    view.sections ||= {};
    if (section) view.sections[id] = section;
    else delete view.sections[id];
    closeDialog();
    changed();
    announce("Moved " + titleFor(id) + " to " + (section || "Unsorted bricks") + ".");
    board.querySelector('[data-node="' + CSS.escape(id) + '"] .section-grip')?.focus();
  }
  function choose(id) {
    const select = el("select"),
      label = el("label", "field", "Move to section");
    select.append(new Option("Unsorted bricks", ""));
    for (const name of namesFor(getInterview())) select.append(new Option(name, name));
    select.value = getInterview().view.sections?.[id] || "";
    label.append(select);
    openDialog(
      "Move " + titleFor(id),
      label,
      button("Move brick", "button primary", () => move(id, select.value)),
    );
  }
  function edit(name) {
    const interview = getInterview();
    if (!interview || busy()) return;
    const form = el("form", "section-form"),
      label = el("label", "field", "Section name"),
      input = el("input");
    input.value = name || "";
    input.maxLength = 72;
    input.required = true;
    input.placeholder = "e.g. Prepare the recording";
    label.append(input);
    const error = el("p", "section-error");
    error.setAttribute("role", "alert");
    const submit = el("button", "button primary", name ? "Save name" : "Add section");
    submit.type = "submit";
    form.append(label, error, submit);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (busy() || getInterview() !== interview) return;
      const next = input.value.trim(),
        names = namesFor(interview);
      if (!next || names.some((n) => n !== name && n.toLowerCase() === next.toLowerCase())) {
        error.textContent = next
          ? "A section already has that name. Choose another."
          : "Enter a name for this section.";
        input.focus();
        return;
      }
      const view = interview.view;
      view.sectionNames = name ? names.map((n) => (n === name ? next : n)) : [...names, next];
      if (name)
        for (const [id, label] of Object.entries(view.sections || {}))
          if (label === name) view.sections[id] = next;
      closeDialog();
      changed();
      announce(name ? "Section renamed " + next + "." : next + " added. Move a brick into it.");
      const heading = [...board.querySelectorAll(".board-section")]
        .find((s) => s.dataset.section === next)
        ?.querySelector("h3");
      heading?.focus();
    });
    openDialog(name ? "Rename section" : "Add a section", form);
    input.focus();
  }
  addButton.addEventListener("click", () => edit());

  function block(node, grouped) {
    const row = createBlock(node),
      controls = el("div", "brick-controls");
    for (const child of [...row.children])
      if (!child.classList.contains("block")) controls.append(child);
    if (grouped) {
      const grip = button("Move", "section-grip", () => choose(node.id));
      grip.setAttribute("aria-label", "Move " + titleFor(node.id) + " to a section");
      grip.title = "Drag to a section or choose one";
      grip.draggable = true;
      controls.append(grip);
    }
    row.append(controls);
    return row;
  }
  function rows() {
    const interview = getInterview();
    if (!interview) return [];
    const nodes = interview.kit.nodes,
      names = namesFor(interview);
    const parents = new Map(),
      sections = [];
    for (const name of ["", ...names]) {
      const group = el("section", names.length ? "board-section" : "unsectioned");
      group.dataset.section = name;
      if (names.length) {
        const head = el("header", "section-heading"),
          h = el("h3", "", name || "Unsorted bricks");
        h.tabIndex = -1;
        head.append(h);
        if (name) head.append(button("Rename", "section-rename", () => edit(name)));
        group.append(head);
      }
      const list = el("div", "section-bricks");
      list.setAttribute("role", "list");
      list.setAttribute("aria-label", name || "Unsorted bricks");
      group.append(list);
      parents.set(name, list);
      sections.push(group);
    }
    for (const node of nodes)
      (parents.get(interview.view.sections?.[node.id]) || parents.get("")).append(
        block(node, names.length),
      );
    if (names.length)
      for (const [name, list] of parents)
        if (!list.childElementCount) {
          list.after(
            el(
              "p",
              "section-drop",
              name
                ? "Drop a brick here, or choose Move on a brick."
                : "Drop here to take a brick out of its section.",
            ),
          );
        }
    return sections;
  }

  board.addEventListener(
    "dragstart",
    (event) => {
      const grip = event.target.closest(".section-grip"),
        face = event.target.closest(".block");
      if (!grip && !face) return;
      const row = event.target.closest(".brick-line");
      if (!row || busy() || !namesFor(getInterview()).length) return;
      dragged = { id: row.dataset.node, grip: !!grip };
      if (grip) {
        event.stopPropagation();
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("application/x-brickbox-section-node", dragged.id);
        event.dataTransfer.setDragImage(row.querySelector(".block"), 16, 16);
        board.classList.add("moving-section-brick");
      }
    },
    true,
  );
  function zone(event) {
    if (!dragged || busy()) return null;
    if (!dragged.grip && !event.target.closest(".section-heading,.section-drop")) return null;
    return event.target.closest(".board-section");
  }
  board.addEventListener(
    "dragover",
    (event) => {
      const target = zone(event);
      if (target !== over) {
        over?.classList.remove("section-over");
        over = target;
        over?.classList.add("section-over");
      }
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "move";
    },
    true,
  );
  board.addEventListener(
    "drop",
    (event) => {
      const target = zone(event);
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      const id = dragged.id;
      board.dispatchEvent(new Event("brickbox-section-move", { bubbles: true }));
      reset();
      move(id, target.dataset.section);
    },
    true,
  );
  document.addEventListener("dragend", reset);
  return { rows };
}
