// The shelf opens at the edge of the board so a brick can be dragged to a specific flow.
import { catalog } from "./engine.js";
import { starterMachines } from "./machine-runner.js";
import { canJoinBricks, installedBoardBricks } from "./factory-board.js";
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
  function open(origin, { interview, from, after, at, templates = false } = {}) {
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
    const methods = [...catalog, ...installedBoardBricks()].filter(method => {
      if (after) return canJoinBricks(after, {skillId:method.id});
      if (inputs) return catalog.includes(method) && inputs.some(id => interview.kit.compatible(method.id, id));
      return true;
    });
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
        glyph: catalog.includes(m) ? m.id : "build",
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
    if (!inputs && !after) {
      groups.set("Flow templates", starterMachines.map(recipe => ({
        id: "template/" + recipe.id, name: recipe.name,
        detail: recipe.steps.map(step => catalog.find(skill => skill.id === step.skillId).label).join(" → "),
        group: "templates", color: "study", glyph: "build",
      })));
    }
    let view = templates ? "templates" : "bricks";
    const tabs = el("div", "shelf-views");
    if (groups.has("Flow templates")) {
      tabs.setAttribute("role", "group");
      tabs.setAttribute("aria-label", "Show in library");
      for (const [key, name] of [["bricks", "Bricks"], ["templates", "Templates"]]) {
        const tab = el("button", "", name);
        tab.type = "button";
        tab.dataset.shelfView = key;
        tab.onclick = () => { view = key; draw(); };
        tabs.append(tab);
      }
    }
    function draw() {
      list.replaceChildren();
      for (const tab of tabs.children) tab.setAttribute("aria-pressed", String(tab.dataset.shelfView === view));
      searchLabel.textContent = view === "templates" ? "Find a template" : "Find a brick";
      const query = search.value.toLowerCase().trim();
      for (const [family, items] of groups) {
        if ((family === "Flow templates") !== (view === "templates")) continue;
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
            query ? (view === "templates" ? "No templates match this search." : "No bricks match this search.") : "No bricks can use this result yet.",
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
    const factory = el("a", "shelf-factory", "Open Brick Factory");
    const url = new URL("../factory/", location.href);
    const project = new URLSearchParams(location.search).get("project");
    if (project) url.searchParams.set("project", project);
    factory.href = url.href;
    host.replaceChildren(header, tabs, searchLabel, search, list, factory);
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
