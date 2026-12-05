import { catalog, typeLabel } from "./engine.js";

const methods = new Map(catalog.map((method) => [method.id, method]));
const types = {
  SupportingFile: ["text", "sky"],
  CodeSuggestions: ["propose-codes", "pink"],
  InterviewVideo: ["recording", "lavender"],
  AudioRecording: ["pitch", "butter"],
  InterviewTranscript: ["text", "mint"],
  SpeakerTurns: ["turns", "mint"],
  SpeakerAttributions: ["label-speakers", "mint"],
  AudioSamples: ["pitch", "butter"],
  PitchTrack: ["pitch", "butter"],
  VideoFrames: ["frames", "lavender"],
  PoseTrack: ["movement", "lavender"],
  CodedPassages: ["code", "pink"],
  QuestionNotes: ["questions", "pink"],
  QuoteCollection: ["quotes", "pink"],
  InterviewReview: ["review", "pink"],
  CsvFile: ["export", "sky"],
  JsonLdFile: ["export", "sky"],
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(ns, "use");
  use.setAttribute("href", "#i-" + name);
  svg.append(use);
  return svg;
}

function identity(artifact) {
  return artifact.provenance?.["@id"] || artifact.id;
}

function groupedLayers(kit, history) {
  const archived = new Set(history.map((item) => item.id));
  const seen = new Set();
  const revisionParents = new Set(
    [...kit.sources.values()]
      .map((item) => item.provenance?.["prov:wasRevisionOf"]?.["@id"])
      .filter(Boolean),
  );
  const groups = { sources: [], outputs: [], history: [] };
  function add(group, id, artifact, caption) {
    if (!artifact || seen.has(identity(artifact))) return;
    seen.add(identity(artifact));
    groups[group].push({ id, artifact, caption });
  }
  for (const [id, source] of kit.sources) {
    // Archived sources can also be available as named inputs in the engine.
    if (archived.has(id)) continue;
    if (revisionParents.has(identity(source)))
      add("history", id, source, "Earlier source · " + source.label);
    else add("sources", id, source, source.label);
  }
  for (const node of kit.nodes) {
    if (node.output)
      add("outputs", node.id, node.output, "From " + methods.get(node.skillId).label);
  }
  const versions = new Map();
  for (const item of history) {
    const producer = methods.get(item.skillId);
    const key = item.nodeId || item.skillId || item.label;
    const version = (versions.get(key) || 0) + 1;
    versions.set(key, version);
    const producerLabel = producer ? "From " + producer.label : item.label || item.artifact?.label;
    add("history", item.id, item.artifact, "Version " + version + " · " + producerLabel);
  }
  return groups;
}

function section(title, emptyMessage) {
  const group = el("section", "layer-group");
  const list = el("div", "layer-items");
  const empty = el("p", "layer-empty", emptyMessage);
  group.append(el("h3", "", title), list, empty);
  return { group, list, empty };
}

function layerCard(layer, compatible, callbacks) {
  const { id, artifact, caption } = layer;
  const type = artifact.type.split("#").pop();
  const title = typeLabel(artifact.type);
  const [glyph, color] = types[type] || ["layers", "sky"];
  const card = el("details", "layer-card");
  card.dataset.layer = id;
  const summary = el("summary");
  const drawing = el("span", "layer-symbol");
  drawing.dataset.color = color;
  drawing.append(icon(glyph));
  const label = el("span", "layer-caption");
  label.append(el("strong", "", title), el("small", "", caption));
  const arrow = icon("arrow");
  arrow.classList.add("layer-chevron");
  summary.append(drawing, label, arrow);

  const controls = el("div", "layer-actions");
  const inspect = el("button", "layer-inspect", "Inspect layer");
  inspect.type = "button";
  inspect.setAttribute("aria-label", "Inspect layer: " + title + ", " + caption);
  inspect.prepend(icon("inspect"));
  inspect.addEventListener("click", () => callbacks.inspect(id));
  controls.append(inspect);
  if (compatible.length) {
    const form = el("form", "layer-branch");
    const select = el("select");
    select.setAttribute("aria-label", "Choose a brick for " + title + ", " + caption);
    select.append(new Option("Choose a brick…", ""));
    for (const method of compatible) select.append(new Option(method.label, method.id));
    const add = el("button", "layer-add", "Add");
    add.type = "submit";
    add.disabled = true;
    add.setAttribute("aria-label", "Add brick using " + title);
    select.addEventListener("change", () => {
      add.disabled = !select.value || select.disabled;
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!select.disabled && select.value) callbacks.branch(id, select.value);
    });
    const hint = el("label", "layer-branch-label", "Use as input");
    hint.append(select);
    form.append(hint, add);
    controls.append(form);
  }
  card.append(summary, controls);
  return card;
}

// The engine's IDs are used for actions. The provenance identity distinguishes versions.
export function createLayersRail(host, callbacks) {
  const root = host.querySelector("#layers-list");
  const count = host.querySelector("#layers-count");
  const sources = section("Source material", "Add a recording or transcript to start.");
  const outputs = section("Brick outputs", "Run a brick to add its result here.");
  const earlier = el("details", "layer-history");
  const historyTitle = el("summary");
  const historyList = el("div", "layer-items");
  earlier.append(historyTitle, historyList);
  earlier.hidden = true;
  root.replaceChildren(sources.group, outputs.group, earlier);
  let previousKit;
  let previousKey;
  let previousBusy;
  const cards = new Map();

  function update(kit, { busy = false, history = [] } = {}) {
    const groups = groupedLayers(kit, history);
    const key = JSON.stringify(
      Object.values(groups).map((rows) =>
        rows.map(({ id, artifact, caption }) => [id, identity(artifact), caption]),
      ),
    );
    if (kit !== previousKit || key !== previousKey) {
      if (kit !== previousKit) {
        cards.clear();
        earlier.open = false;
      }
      const entries = new Set();
      function sync(list, rows) {
        rows.forEach((layer, index) => {
          const material = identity(layer.artifact);
          const fits = catalog.filter((method) => kit.compatible(method.id, layer.id));
          const version = JSON.stringify([
            layer.id,
            material,
            layer.caption,
            fits.map((method) => method.id),
          ]);
          entries.add(version);
          let card = cards.get(version);
          if (!card) {
            card = layerCard(layer, fits, callbacks);
            cards.set(version, card);
          }
          if (list.children[index] !== card) list.insertBefore(card, list.children[index] || null);
        });
        while (list.children.length > rows.length) list.lastElementChild.remove();
      }
      sync(sources.list, groups.sources);
      sync(outputs.list, groups.outputs);
      sync(historyList, groups.history);
      for (const key of cards.keys()) if (!entries.has(key)) cards.delete(key);
      const current = groups.sources.length + groups.outputs.length;
      count.textContent = current + (current === 1 ? " layer" : " layers");
      sources.empty.hidden = groups.sources.length > 0;
      outputs.empty.hidden = groups.outputs.length > 0;
      earlier.hidden = groups.history.length === 0;
      historyTitle.textContent = "Earlier versions (" + groups.history.length + ")";
      previousKit = kit;
      previousKey = key;
      previousBusy = undefined;
    }
    if (previousBusy !== busy) {
      for (const select of root.querySelectorAll("select")) {
        select.disabled = busy;
        select.form.querySelector("button").disabled = busy || !select.value;
      }
      previousBusy = busy;
    }
  }
  return { update };
}
