import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { namespace, runSkill } from "../site/studio/engine.js";
import { codingRows } from "../site/studio/skills/code-passages/skill.js";

const sourceId = "urn:example:study-7:turns-1";
const text = '🌧️ café, "why?"\r\n🌧️ café, "why?"';
const exact = '🌧️ café, "why?"';
const first = Array.from(exact).length;
const start = first + 2;
const source = { id: "local-slot", provenance: { "@id": sourceId }, type: namespace + "SpeakerTurns",
  value: { turns: [{ start: 0, end: 4.25, speaker: "@Researcher", text }, { text: "=1+2", speaker: null, start: null }] } };
const annotations = [
  { sourceId, turnIndex: 0, start, end: start + first, exact, label: "'Surprise", memo: "Line 1\r\nLine 2, \"quoted\"" },
  { sourceId, turnIndex: 1, start: 0, end: 4, exact: "=1+2", label: "+Arithmetic" },
];
const code = list => runSkill("code-passages", source, { options: { annotations: list } });
const coded = await code(annotations);
assert.equal(coded.type, namespace + "CodedPassages");
assert.equal(coded.value.items.length, 2);
assert.equal(coded.value.partOf.first, coded.value.id);
assert.equal(coded.value.partOf.total, 2);
assert.equal(coded.provenance["prov:wasDerivedFrom"]["@id"], sourceId);
assert.deepEqual((await code(annotations)).value, coded.value, "repeat run changed document identity");
const rows = codingRows(coded.value);
assert.equal(rows[0].prefix, exact + "\r\n");
assert.equal(rows[0].suffix, "");
assert.equal(rows[0].speaker, "@Researcher");
assert.equal(rows[0].turnStart, 0);
assert.equal(rows[0].turnEnd, 4.25);
assert.equal(rows[1].turnStart, null);
assert.equal(rows[1].turnEnd, null);
assert.equal(rows[1].speaker, null);
assert.equal(rows[1].memo, "");
for (const [i, row] of rows.entries()) {
  for (const [key, val] of Object.entries(annotations[i])) assert.equal(row[key], val);
  assert.equal(Array.from(source.value.turns[row.turnIndex].text).slice(row.start, row.end).join(""), row.exact);
}
const json = await runSkill("export-jsonld", coded);
assert.equal(json.value.filename, "coded-passages.jsonld");
assert.deepEqual(JSON.parse(json.value.text), coded.value);

// Use a second implementation to read the CSV, including escaped quotes and embedded CRLF.
function parseCSV(data) {
  return JSON.parse(execFileSync("python3", ["-c", 'import csv, io, json, sys; print(json.dumps(list(csv.DictReader(io.StringIO(sys.stdin.buffer.read().decode(), newline="")))))'], {input:data, encoding:"utf8"}));
}
const csv = await runSkill("export-csv", coded);
assert.equal(csv.value.filename, "coded-passages.csv");
const parsed = parseCSV(csv.value.text);
assert.equal(parsed[1].exact, "'=1+2", "spreadsheet formula was not neutralized");
assert.equal(parsed[0].label, "''Surprise", "literal apostrophe is ambiguous");
assert.equal(parsed[0].speaker, "'@Researcher");
assert.equal(parsed[1].turnEnd, "");
for (const [i, row] of parsed.entries()) {
  for (const [name, value] of Object.entries(rows[i])) {
    const cell = row[name];
    const decoded = cell.startsWith("'") ? cell.slice(1) : cell;
    assert.equal(decoded, String(value ?? ""), "CSV lost " + name);
  }
}
const empty = await code([]);
assert.equal(empty.value.type, "AnnotationCollection");
assert.equal(empty.value.total, 0);
assert.deepEqual(empty.value.items, []);
assert.deepEqual(JSON.parse((await runSkill("export-jsonld", empty)).value.text), empty.value);
assert.deepEqual(parseCSV((await runSkill("export-csv", empty)).value.text), []);
for (const [patch, message] of [
  [{sourceId:"urn:example:other"}, /another copy/], [{exact:"wrong"}, /exact words/],
  [{start:-1}, /exact words/], [{end:99}, /exact words/], [{start:1.9}, /exact words/],
  [{label:"  "}, /label/], [{turnIndex:10}, /Choose a turn/], [{memo:12}, /text for the memo/],
]) await assert.rejects(() => code([{...annotations[0], ...patch}]), message);
await assert.rejects(() => code([annotations[0], annotations[0]]), /already/);
await assert.rejects(() => runSkill("code-passages", source), /coding sheet/);
const otherCode = await code([annotations[0], {...annotations[0], label:"Different reading"}]);
assert.equal(otherCode.value.items.length, 2, "one passage should support multiple codes");
assert.notEqual(otherCode.value.items[0].id, otherCode.value.items[1].id);
console.log("Passed coding and export checks: source identity, Unicode positions, exact words, time bounds, duplicates, empty collection, CSV/JSON-LD round trips.");
