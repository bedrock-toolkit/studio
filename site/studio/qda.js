import { checkArtifact, namespace } from "./engine.js";
import { codingRows, checkSelection, codingSourceId } from "./skills/code-passages/skill.js";
import { strToU8, zipSync } from "./vendor/fflate/browser.js";

const projectNamespace = "urn:QDA-XML:project:1.0";

function xmlText(value) {
  // Escaping markup isn't enough: XML 1.0 excludes some controls and lone surrogates.
  if (
    typeof value !== "string" ||
    /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(value)
  )
    throw new Error("This text contains a character the exchange format cannot store.");
  return value;
}

function append(parent, tag, attributes = {}, text) {
  const child = parent.ownerDocument.createElementNS(projectNamespace, tag);
  for (const [key, value] of Object.entries(attributes))
    child.setAttribute(key, xmlText(String(value)));
  if (text !== undefined) child.textContent = xmlText(text);
  parent.append(child);
  return child;
}

// One UTF-8 file per complete turn keeps the position selectors relative to the
// very same text used for coding, including in turns without any annotations.
export function toQdpx(coded, original, title) {
  if (coded?.type !== namespace + "CodedPassages" || original?.type !== namespace + "SpeakerTurns")
    throw new Error("Open coded passages with their original speaker turns to export a project.");
  checkArtifact(coded);
  checkArtifact(original);
  const sourceId = codingSourceId(original);
  const turns = original.value.turns;
  if (coded.value.belongsTo !== sourceId)
    throw new Error("These codes belong to different speaker turns.");
  if (!turns.length) throw new Error("This interview has no speaker turns to export.");
  const byTurn = new Map();
  const codes = new Map();
  for (const row of codingRows(coded.value)) {
    checkSelection(turns, sourceId, row);
    if (!codes.has(row.label)) codes.set(row.label, crypto.randomUUID());
    if (!byTurn.has(row.turnIndex)) byTurn.set(row.turnIndex, []);
    byTurn.get(row.turnIndex).push(row);
  }

  const doc = document.implementation.createDocument(projectNamespace, "Project", null);
  const root = doc.documentElement;
  root.setAttribute("name", xmlText(title || original.label || "Interview"));
  root.setAttribute("origin", "Brickbox Studio");
  if (codes.size) {
    const list = append(append(root, "CodeBook"), "Codes");
    for (const [label, guid] of codes)
      append(list, "Code", { guid, name: label, isCodable: "true" });
  }

  const sources = append(root, "Sources");
  const files = {};
  const width = String(turns.length).length;
  turns.forEach((turn, index) => {
    const guid = crypto.randomUUID();
    const filename = guid + ".txt";
    files["Sources/" + filename] = strToU8(xmlText(turn.text));
    const turnName = "Turn " + String(index + 1).padStart(width, "0");
    const text = append(sources, "TextSource", {
      guid,
      name: turn.speaker ? turnName + " · " + turn.speaker : turnName,
      plainTextPath: "internal://" + filename,
    });
    const details = ["Speaker turns: " + sourceId, "Turn index: " + index];
    if (turn.speaker) details.push("Speaker: " + turn.speaker);
    if (turn.start != null) details.push("Start: " + turn.start + " s");
    if (turn.end != null) details.push("End: " + turn.end + " s");
    append(text, "Description", {}, details.join("\n"));
    for (const row of byTurn.get(index) || []) {
      const selection = append(text, "PlainTextSelection", {
        guid: crypto.randomUUID(),
        startPosition: row.start,
        endPosition: row.end,
      });
      if (row.memo) append(selection, "Description", {}, row.memo);
      const coding = append(selection, "Coding", { guid: crypto.randomUUID() });
      append(coding, "CodeRef", { targetGUID: codes.get(row.label) });
    }
  });
  const xml = new XMLSerializer().serializeToString(doc);
  files["project.qde"] = strToU8('<?xml version="1.0" encoding="UTF-8"?>\n' + xml);
  return zipSync(files, { level: 4 });
}
