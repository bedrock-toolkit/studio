// The shelf opens at the edge of the board so a brick can be dragged to a specific flow.
import { accepts, catalog } from "./engine.js";
import { machineSkills } from "./machine-runner.js";
import { brickGlyph } from "./board-flows.js";

const utilities = {
  goal: ["Research goal", "inspect"],
  findings: ["Study findings", "findings"],
  results: ["Compare results", "layers"],
  study: ["Study book", "book"],
};
const familyNames = {
  transcript: "Transcript",
  sound: "Sound",
  video: "Video",
  review: "Review and coding",
  export: "Export",
};
const el = (tag, cls, label) => {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = label || "";
  return node;
};
export function createLibrary(host, { choose, drag }) {
  let anchor = null;
  function close() {
    host.hidden = true;
    host.classList.remove("placing-brick");
    anchor?.setAttribute("aria-expanded", "false");
  }
  function open(origin, { interview, from, after, at } = {}) {
    anchor = origin;
    origin?.setAttribute("aria-expanded", "true");
    const header = el("div", "board-library-head");
    const title = el("h2", "", "Add a brick");
    const dismiss = el("button", "plain", "×");
    dismiss.type = "button";
    dismiss.setAttribute("aria-label", "Close brick library");
    dismiss.onclick = () => {
      close();
      anchor?.focus();
    };
    header.append(title, dismiss);
    const search = el("input", "board-search");
    search.type = "search";
    search.id = "brick-search";
    const searchLabel = el("label", "brick-search-label", "Find a brick");
    searchLabel.htmlFor = search.id;
    const list = el("div", "board-library-list");
    const context = { interview, from, after, at };
    const inputs = from ? [from] : null;
    const parentType = after && catalog.find((method) => method.id === after.skillId)?.output;
    const methods = catalog.filter((method) =>
      parentType
        ? machineSkills.some((skill) => skill.id === method.id) &&
          accepts(method.inputs, parentType)
        : !inputs || inputs.some((id) => interview.kit.compatible(method.id, id)),
    );
    const groups = new Map(Object.values(familyNames).map((name) => [name, []]));
    for (const m of methods) {
      const name = familyNames[m.family] || m.family;
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push({
        id: m.id,
        name: m.label,
        detail: m.tool,
        group: m.family,
        color: m.color,
        glyph: m.id,
      });
    }
    if (!inputs && !after)
      groups.set(
        "Study tools",
        Object.entries(utilities).map(([utility, [name, glyph]]) => ({
          id: "utility/" + utility,
          name,
          detail: "",
          group: "study",
          color: "study",
          glyph,
        })),
      );
    function draw() {
      list.replaceChildren();
      const query = search.value.toLowerCase().trim();
      for (const [family, items] of groups) {
        const matches = items.filter((m) =>
          [m.name, m.detail, family].join(" ").toLowerCase().includes(query),
        );
        if (!matches.length) continue;
        const group = el("section", "board-pick-group");
        group.append(el("h3", "", family));
        for (const m of matches) {
          const b = el("button", "board-pick");
          b.type = "button";
          b.draggable = true;
          b.dataset.skill = m.id;
          b.dataset.family = m.group;
          b.dataset.color = m.color;
          const copy = el("span", "");
          copy.append(el("strong", "", m.name));
          if (m.detail) copy.append(el("small", "", m.detail));
          const plus = el("span", "pick-plus", "+");
          plus.setAttribute("aria-hidden", "true");
          b.append(brickGlyph(m.glyph), copy, plus);
          b.onclick = () => {
            close();
            choose(m.id, context);
          };
          b.ondragstart = (e) => {
            drag(e, m.id, context);
            requestAnimationFrame(() => host.classList.add("placing-brick"));
          };
          b.ondragend = () => host.classList.remove("placing-brick");
          group.append(b);
        }
        list.append(group);
      }
      if (!list.children.length) {
        list.append(
          el(
            "p",
            "muted",
            query ? "No bricks match this search." : "No bricks can use this result yet.",
          ),
        );
        if (query) {
          const clear = el("button", "plain", "Clear search");
          clear.type = "button";
          clear.onclick = () => {
            search.value = "";
            draw();
            search.focus();
          };
          list.append(clear);
        }
      }
    }
    search.oninput = draw;
    draw();
    host.replaceChildren(header, searchLabel, search, list);
    host.hidden = false;
    search.focus({ preventScroll: true });
  }
  host.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      close();
      anchor?.focus();
    }
  });
  document.addEventListener("pointerdown", (e) => {
    if (!host.hidden && !host.contains(e.target) && !anchor?.contains(e.target)) close();
  });
  return { open, close };
}
