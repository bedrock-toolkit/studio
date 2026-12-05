// EAF 3.0 interchange for the three text result types. This module runs in the browser.
import { namespace } from "./engine.js";

const types = new Map([
  [namespace + "SpeakerTurns", "turns"],
  [namespace + "QuoteCollection", "quotes"],
  [namespace + "QuestionNotes", "questions"],
]);
const mediaTypes = {
  mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mov: "video/quicktime",
  ogv: "video/ogg", wav: "audio/x-wav", mp3: "audio/mpeg", m4a: "audio/mp4",
  oga: "audio/ogg", ogg: "audio/ogg", flac: "audio/flac", aac: "audio/aac",
};

function xmlString(value) {
  // The XML serializer escapes markup, but XML 1.0 cannot represent all control characters.
  if (typeof value !== "string" ||
      /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(value)) {
    throw new Error("The text contains a character ELAN files cannot store.");
  }
  return value;
}

function milliseconds(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) {
    throw new Error("ELAN needs a start and end time for every part. Choose a result with both times.");
  }
  const value = seconds * 1000;
  const ms = Math.round(value);
  if (ms > 0xffffffff || Math.abs(value - ms) > 4 * Number.EPSILON * Math.max(1, value)) {
    throw new Error("These times cannot be stored exactly in ELAN 3.0's whole milliseconds.");
  }
  return ms;
}

function mediaDescriptor(header, mediaName, add) {
  if (!mediaName) return;
  // A file name may come from a file picker. Never serialize the caller's path, URL or query.
  if (typeof mediaName !== "string" || /^(blob:|data:|[a-z][a-z\d+.-]*:\/\/)/i.test(mediaName)) return;
  const name = mediaName.split(/[\\/]/).at(-1);
  if (!name || name === "." || name === "..") return;
  const path = "./" + encodeURIComponent(xmlString(name));
  const ext = name.split(".").at(-1).toLowerCase();
  const mime = Object.hasOwn(mediaTypes, ext) ? mediaTypes[ext] : "application/octet-stream";
  add(header, "MEDIA_DESCRIPTOR", { MEDIA_URL: path, RELATIVE_MEDIA_URL: path, MIME_TYPE: mime });
}

export function toElan(artifact, mediaName) {
  const key = types.get(artifact?.type);
  if (!key) throw new Error("Choose speaker turns, kept quotes or question notes for ELAN.");
  const parts = artifact.value?.[key];
  if (!Array.isArray(parts) || !parts.length) throw new Error("There are no parts to export yet.");

  const bounds = new Set();
  const rows = parts.map((part, index) => {
    const start = milliseconds(part?.start);
    const end = milliseconds(part?.end);
    if (end <= start) throw new Error("Each part needs an end time after its start.");
    const speaker = part.speaker == null ? null : xmlString(part.speaker);
    const note = key === "questions" ? xmlString(part.note) : null;
    bounds.add(start);
    bounds.add(end);
    return { start, end, speaker, note, text: xmlString(part.text), index };
  });
  rows.sort((a, b) => a.start - b.start || a.index - b.index);

  const doc = document.implementation.createDocument(null, "ANNOTATION_DOCUMENT");
  const root = doc.documentElement;
  root.setAttribute("AUTHOR", "Brickbox Studio");
  root.setAttribute("DATE", new Date().toISOString());
  root.setAttribute("FORMAT", "3.0");
  root.setAttribute("VERSION", "3.0");
  root.setAttributeNS("http://www.w3.org/2001/XMLSchema-instance", "xsi:noNamespaceSchemaLocation",
    "https://www.mpi.nl/tools/elan/EAFv3.0.xsd");
  const add = (parent, tag, attributes = {}) => {
    const child = doc.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) child.setAttribute(name, value);
    parent.appendChild(child);
    return child;
  };
  const header = add(root, "HEADER", { TIME_UNITS: "milliseconds" });
  mediaDescriptor(header, mediaName, add);
  const order = add(root, "TIME_ORDER");
  const slots = new Map();
  for (const ms of [...bounds].sort((a, b) => a - b)) {
    const id = "ts" + (slots.size + 1);
    add(order, "TIME_SLOT", { TIME_SLOT_ID: id, TIME_VALUE: ms });
    slots.set(ms, id);
  }

  // ELAN requires non-overlapping intervals within each top-level tier. Keep any overlap in a
  // separate tier for the same speaker. The order of the input is retained in annotation IDs.
  const groups = new Map();
  let tierCount = 0;
  function newTier(speaker) {
    const id = "Words " + ++tierCount + (speaker ? " - " + speaker : "");
    const attrs = { TIER_ID: id, LINGUISTIC_TYPE_REF: "words" };
    if (speaker != null) attrs.PARTICIPANT = speaker;
    const words = add(root, "TIER", attrs);
    const notes = key === "questions" ? add(root, "TIER", {
      TIER_ID: "Notes " + tierCount, PARENT_REF: id, LINGUISTIC_TYPE_REF: "review-note",
    }) : null;
    return { words, notes, end: 0 };
  }
  for (const row of rows) {
    let tiers = groups.get(row.speaker);
    if (!tiers) { tiers = []; groups.set(row.speaker, tiers); }
    let tier = tiers.find(item => item.end <= row.start);
    if (!tier) { tier = newTier(row.speaker); tiers.push(tier); }
    tier.end = row.end;
    const wordId = "a" + (row.index + 1);
    const word = add(add(tier.words, "ANNOTATION"), "ALIGNABLE_ANNOTATION", {
      ANNOTATION_ID: wordId, TIME_SLOT_REF1: slots.get(row.start), TIME_SLOT_REF2: slots.get(row.end),
    });
    add(word, "ANNOTATION_VALUE").textContent = row.text;
    if (tier.notes) {
      const note = add(add(tier.notes, "ANNOTATION"), "REF_ANNOTATION", {
        ANNOTATION_ID: "n" + (row.index + 1), ANNOTATION_REF: wordId,
      });
      add(note, "ANNOTATION_VALUE").textContent = row.note;
    }
  }
  add(root, "LINGUISTIC_TYPE", { LINGUISTIC_TYPE_ID: "words", TIME_ALIGNABLE: "true" });
  if (key === "questions") {
    add(root, "LINGUISTIC_TYPE", {
      LINGUISTIC_TYPE_ID: "review-note", TIME_ALIGNABLE: "false", CONSTRAINTS: "Symbolic_Association",
    });
    add(root, "CONSTRAINT", {
      STEREOTYPE: "Symbolic_Association", DESCRIPTION: "One question note linked to its source words",
    });
  }
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(doc);
}
