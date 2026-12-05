import assert from "node:assert/strict";
import { namespace, runSkill } from "../../engine.js";

const split = async (value, settings) => (await runSkill("turns", {
  id: "urn:fixture:written-interview", type: namespace + "InterviewTranscript", value,
}, settings)).value;

assert.deepEqual(await split({ text:
  "\uFEFF[00:00] Interviewer: Tell me more.\r\n[00:05] Zoë: First line.\r\n  次の行" }),
  { basis: "written-labels", turns: [
    { start: 0, speaker: "Interviewer", text: "Tell me more." },
    { start: 5, speaker: "Zoë", text: "First line.\n  次の行" },
  ] });
assert.deepEqual((await split({ text: "[01:02:03.125] A: One\n[62:03,50] B: Two" })).turns.map(t => t.start),
                 [3723.125, 3723.5]);
assert.deepEqual((await split({ text: "Opening\nwords\n\nAnother part" })).turns, [
  { start: null, speaker: null, text: "Opening\nwords" },
  { start: null, speaker: null, text: "Another part" },
]);
assert.deepEqual((await split({ text: "A preface\nSpeaker B: No clock." })).turns, [
  { start: null, speaker: null, text: "A preface" },
  { start: null, speaker: "Speaker B", text: "No clock." },
]);
assert.deepEqual((await split({ text: "[00:60] A: Keep this line visible." })).turns[0],
                 { start: null, speaker: null, text: "[00:60] A: Keep this line visible." });
const segments = [{ start: 1, end: 3, speaker: "A", text: "First" }, { start: 2, end: 4, text: "Overlap" }];
assert.deepEqual(await split({ text: "Original", segments }), {
  basis: "supplied-segments", turns: [{ ...segments[0] }, { ...segments[1], speaker: null }],
});
assert.deepEqual((await split({ text: "", segments: [{ text: "No clock" }] })).turns[0],
                 { start: null, speaker: null, text: "No clock" });
await assert.rejects(split({ text: "  \n " }), /no words/);
await assert.rejects(split({ text: "", segments: [{ text: "Bad clock", start: 3, end: 2 }] }), /times/);
await assert.rejects(split({ text: "Words" }, { signal: AbortSignal.abort() }), { name: "AbortError" });
await assert.rejects(runSkill("turns", { type: namespace + "QuestionNotes", value: { text: "Words" } }), /needs/);
console.log("Passed turn fixtures through the Studio engine.");
