const ns = "https://bedrock-toolkit.github.io/studio/studio/vocab#";
const context = [
  "http://www.w3.org/ns/anno.jsonld",
  {
    studio: ns,
    belongsTo: { "@id": "http://purl.org/dc/terms/isPartOf", "@type": "@id" },
    turnIndex: "studio:turnIndex", speaker: "studio:speaker",
    turnStart: "studio:turnStart", turnEnd: "studio:turnEnd",
  },
];

export function codingSourceId(artifact) {
  const id = artifact?.provenance?.["@id"] || artifact?.id;
  if (typeof id !== "string" || !URL.canParse(id)) {
    throw new Error("The turns need an absolute source identifier before you can code them.");
  }
  return id;
}

export function checkSelection(turns, sourceId, selection) {
  if (!selection || selection.sourceId !== sourceId) {
    throw new Error("This selection belongs to another copy of the interview. Choose the words again.");
  }
  const { turnIndex, start, end, exact, label, memo } = selection;
  if (!Number.isInteger(turnIndex) || !turns[turnIndex]) throw new Error("Choose a turn from this interview.");
  const characters = Array.from(turns[turnIndex].text);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start ||
      end > characters.length || typeof exact !== "string" || !exact.trim() ||
      characters.slice(start, end).join("") !== exact) {
    throw new Error("Select the exact words again. The saved position must match this turn.");
  }
  if (typeof label !== "string" || !label.trim()) throw new Error("Give these words a code label.");
  if (memo != null && typeof memo !== "string") throw new Error("Use text for the memo.");
  return characters;
}

// RFC 6920 content names give repeat runs stable IDs without a server or a clock.
async function contentId(parts) {
  const bytes = new TextEncoder().encode(JSON.stringify(parts));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const base64url = btoa(String.fromCharCode(...digest)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  return "ni:///sha-256;" + base64url;
}

export async function codingTarget(sourceId, selection, turn, chars) {
  const { turnIndex, start, end, exact } = selection;
  const source = {
    id: await contentId(["turn", sourceId, turnIndex, turn.text]),
    type: "Text", format: "text/plain", belongsTo: sourceId, turnIndex,
  };
  if (turn.speaker != null) source.speaker = turn.speaker;
  if (turn.start != null) source.turnStart = turn.start;
  if (turn.end != null) source.turnEnd = turn.end;
  return { type: "SpecificResource", source, selector: [
    { type: "TextPositionSelector", start, end },
    { type: "TextQuoteSelector", exact, prefix: chars.slice(Math.max(start - 32, 0), start).join(""), suffix: chars.slice(end, end + 32).join("") },
  ] };
}

export async function codingAnnotation(target, selection) {
  const { sourceId, turnIndex, start, end, exact } = selection;
  const label = selection.label.trim();
  const memo = selection.memo || "";
  const id = await contentId(["annotation", sourceId, turnIndex, start, end, exact, label, memo]);
  const body = [{ type: "TextualBody", purpose: "tagging", format: "text/plain", value: label }];
  if (memo) body.push({ type: "TextualBody", purpose: "commenting", format: "text/plain", value: memo });
  return { id, type: "Annotation", motivation: "tagging", body, target };
}

export async function codingPage(sourceId, items) {
  const collectionId = await contentId(["collection", sourceId, items.map(item => item.id)]);
  if (!items.length) {
    return { "@context": context, id: collectionId, type: "AnnotationCollection", label: "Coded passages",
      belongsTo: sourceId, total: 0, items: [] };
  }
  const id = await contentId(["page", collectionId, 0]);
  return { "@context": context, id, type: "AnnotationPage", belongsTo: sourceId, startIndex: 0,
    partOf: { id: collectionId, type: "AnnotationCollection", label: "Coded passages", total: items.length, first: id, last: id },
    items };
}

export async function run(artifact, { signal, options = {} } = {}) {
  const turns = artifact?.value?.turns;
  if (artifact?.type !== ns + "SpeakerTurns" || !Array.isArray(turns)) throw new Error("Choose a set of speaker turns.");
  const sourceId = codingSourceId(artifact);
  const { annotations } = options;
  if (!Array.isArray(annotations)) throw new Error("Open the coding sheet to choose passages.");
  const items = [];
  const seen = new Set();
  for (const selection of annotations) {
    signal?.throwIfAborted();
    const chars = checkSelection(turns, sourceId, selection);
    const target = await codingTarget(sourceId, selection, turns[selection.turnIndex], chars);
    const annotation = await codingAnnotation(target, selection);
    if (seen.has(annotation.id)) throw new Error("This passage already has that label and memo.");
    seen.add(annotation.id);
    items.push(annotation);
  }
  signal?.throwIfAborted();
  return codingPage(sourceId, items);
}

export function codingRows(page) {
  return page.items.map(({ id, body, target }) => {
    const { source, selector } = target;
    const position = selector.find(item => item.type === "TextPositionSelector");
    const quote = selector.find(item => item.type === "TextQuoteSelector");
    return { id, sourceId: source.belongsTo, turnId: source.id, turnIndex: source.turnIndex,
      start: position.start, end: position.end, exact: quote.exact, prefix: quote.prefix, suffix: quote.suffix,
      label: body.find(item => item.purpose === "tagging").value,
      memo: body.find(item => item.purpose === "commenting")?.value || "",
      speaker: source.speaker ?? null, turnStart: source.turnStart ?? null, turnEnd: source.turnEnd ?? null };
  });
}
