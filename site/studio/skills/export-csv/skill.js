import { codingRows } from "../code-passages/skill.js";

const columns = ["id", "sourceId", "turnId", "turnIndex", "speaker", "turnStart", "turnEnd",
  "start", "end", "exact", "prefix", "suffix", "label", "memo"];

// Neutralize spreadsheet formulas in user-authored text while retaining a
// reversible representation. A literal leading apostrophe is doubled.
function cell(value) {
  let text = String(value ?? "");
  if (typeof value === "string" && /^(?:'|[\t\r\n]|\s*[=+@-])/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export async function run(artifact, { signal } = {}) {
  signal?.throwIfAborted();
  if (artifact?.type !== "https://bedrock-toolkit.github.io/studio/studio/vocab#CodedPassages" ||
      !["AnnotationPage", "AnnotationCollection"].includes(artifact.value?.type) || !Array.isArray(artifact.value.items)) {
    throw new Error("Choose the coded passages you want to export.");
  }
  const lines = [columns.join(",")];
  for (const row of codingRows(artifact.value)) lines.push(columns.map(key => cell(row[key])).join(","));
  return { filename: "coded-passages.csv", mediaType: "text/csv;charset=utf-8",
    text: lines.join("\r\n") + "\r\n" };
}
