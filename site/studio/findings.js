import { codingRows } from "./skills/code-passages/skill.js";

function localId(value) {
  return typeof value === "string" && value.startsWith("urn:") ? value : "urn:uuid:" + value;
}

function clock(seconds) {
  if (!Number.isFinite(seconds)) return "";
  return Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
}

function entries(study) {
  const rows = [];
  for (const interview of study.interviews) {
    const seen = new Set();
    for (const node of interview.kit.nodes) {
      if (!node.output?.type.endsWith("#CodedPassages")) continue;
      for (const item of codingRows(node.output.value)) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        rows.push({
          interview,
          node,
          sourceId: item.sourceId,
          start: item.turnStart,
          label: item.label,
          memo: item.memo,
          quote: item.exact,
          annotationId: item.id,
        });
      }
    }
    for (const observation of interview.observations) {
      rows.push({
        interview,
        sourceId: observation.sourceId,
        start: observation.start,
        label: "Review note",
        memo: observation.text,
        quote: "",
        observation,
      });
    }
  }
  return rows;
}

function graphFor(rows) {
  const graph = [],
    byId = new Map();
  for (const row of rows) {
    const membership = { "@id": localId(row.interview.id) };
    const memberKey = "https://schema.org/isPartOf";
    if (row.node) {
      const match = row.node.output.value.items.find(
        (item) => (item.id || item["@id"]) === row.annotationId,
      );
      const previous = byId.get(row.annotationId);
      if (previous) previous[memberKey].push(membership);
      else {
        const annotation = {
          "@context": row.node.output.value["@context"],
          ...match,
          [memberKey]: [membership],
        };
        byId.set(row.annotationId, annotation);
        graph.push(annotation);
      }
      continue;
    }
    const target = { type: "SpecificResource", source: row.sourceId };
    if (Number.isFinite(row.start))
      target.selector = {
        type: "FragmentSelector",
        conformsTo: "http://www.w3.org/TR/media-frags/",
        value:
          "t=npt:" +
          row.start +
          (Number.isFinite(row.observation.end) ? "," + row.observation.end : ""),
      };
    graph.push({
      id: row.observation.id,
      type: "Annotation",
      motivation: "commenting",
      target,
      body: { type: "TextualBody", value: row.memo },
      [memberKey]: [membership],
    });
  }
  const interviews = new Map(rows.map((row) => [row.interview.id, row.interview.name]));
  for (const [id, name] of interviews)
    graph.push({ "@id": localId(id), "@type": "schema:CreativeWork", "schema:name": name });
  return {
    "@context": ["http://www.w3.org/ns/anno.jsonld", { schema: "https://schema.org/" }],
    "@graph": graph,
  };
}

const make = (tag, text, cls) => {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (cls) element.className = cls;
  return element;
};

export function renderFindings(study, { openEvidence, download }) {
  const panel = make("section", "", "study-findings");
  const rows = entries(study);
  panel.append(make("h2", "Study findings"));
  if (!rows.length) {
    panel.append(
      make(
        "p",
        "Keep a note in Review interview or code a passage in a transcript. Your findings will appear here with their sources.",
      ),
    );
    return panel;
  }
  const filters = make("div", "", "findings-filters");
  function chooser(title, all, values) {
    const label = make("label", title),
      select = make("select");
    select.append(new Option(all, ""));
    for (const [value, name] of values) select.append(new Option(name, value));
    label.append(select);
    filters.append(label);
    return select;
  }
  const interview = chooser(
    "Interview",
    "All interviews",
    study.interviews.map((i) => [i.id, i.name]),
  );
  const labels = [...new Set(rows.map((r) => r.label))].sort();
  const code = chooser(
    "Code or note",
    "All codes and notes",
    labels.map((l) => [l, l]),
  );
  const list = make("ul", "", "finding-list"),
    count = make("p", "", "muted");
  count.setAttribute("role", "status");
  const save = make("button", "Export shown findings (.jsonld)", "button");
  let shown = [];
  function filter() {
    shown = rows.filter(
      (r) =>
        (!interview.value || r.interview.id === interview.value) &&
        (!code.value || r.label === code.value),
    );
    count.textContent = shown.length
      ? shown.length + (shown.length === 1 ? " finding" : " findings")
      : "No findings match these filters.";
    list.replaceChildren();
    save.disabled = !shown.length;
    for (const row of shown) {
      const item = make("li"),
        heading = make("div", "", "finding-head");
      heading.append(make("strong", row.label), make("span", row.interview.name));
      item.append(heading);
      if (row.quote) item.append(make("blockquote", row.quote));
      if (row.memo) item.append(make("p", row.memo));
      const time = clock(row.start);
      const open = make("button", time ? "Open source at " + time : "Open source", "link-button");
      open.type = "button";
      open.addEventListener("click", () => openEvidence(row));
      item.append(open);
      list.append(item);
    }
  }
  save.type = "button";
  save.addEventListener("click", () =>
    download(
      "study-findings.jsonld",
      "application/ld+json",
      JSON.stringify(graphFor(shown), null, 2),
    ),
  );
  interview.addEventListener("change", filter);
  code.addEventListener("change", filter);
  panel.append(filters, count, list, save);
  filter();
  return panel;
}
