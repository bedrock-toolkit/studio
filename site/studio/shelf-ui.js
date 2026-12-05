const families = new Map([
  ["transcript", { title: "Transcript", icon: "text" }],
  ["sound", { title: "Sound", icon: "pitch" }],
  ["video", { title: "Video", icon: "recording" }],
  ["review", { title: "Review and coding", icon: "code" }],
  ["export", { title: "Export", icon: "export" }],
  ["other", { title: "Other methods", icon: "build" }],
]);

function shelfSection(family, color, buttons) {
  const section = document.createElement("section");
  section.className = "shelf-family";
  section.dataset.color = color;
  const title = document.createElement("h3");
  title.id = "family-" + family.icon;
  section.setAttribute("aria-labelledby", title.id);
  const ns = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(ns, "svg");
  icon.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(ns, "use");
  use.setAttribute("href", "#i-" + family.icon);
  icon.append(use);
  title.append(icon, document.createTextNode(family.title));
  section.append(title, ...buttons);
  return section;
}

export function groupShelf(buttons, catalog) {
  const groups = new Map();
  catalog.forEach((method, index) => {
    const key = families.has(method.family) ? method.family : "other";
    if (!groups.has(key)) groups.set(key, { color: method.color, buttons: [] });
    groups.get(key).buttons.push(buttons[index]);
  });
  const shelf = document.createDocumentFragment();
  for (const [key, family] of families) {
    const group = groups.get(key);
    if (group) shelf.append(shelfSection(family, group.color, group.buttons));
  }
  return shelf;
}
