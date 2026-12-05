import assert from "node:assert/strict";
import { namespace, runSkill } from "../../engine.js";

const parts = [
  "Was it easy to find the platform?", "Surely.", "Wouldn’t you agree?", "How did that feel?",
  "Really?!?", "What happened? Who came?", "Tell me about the route.", "Walk me through that.",
  "Talk me through that.", "Describe a place you know.", "She retells stories.", "A playground.",
];
const turns = parts.map((text, index) => ({ text, start: index + 0.25, speaker: "Speaker" }));
const input = { id: "urn:fixture:english-interview", type: namespace + "SpeakerTurns", value: { turns } };
const output = await runSkill("questions", input);
assert.equal(output.value.checked, parts.length);
assert.deepEqual(output.value.questions.map(row => row.sourceIndex), [0, 2, 3, 4, 5, 6, 7, 8, 9]);
for (const row of output.value.questions) {
  assert.equal(row.text, parts[row.sourceIndex]);
  assert.equal(row.start, turns[row.sourceIndex].start);
}
assert.match(output.value.questions[0].note, /suggest an answer/);
assert.match(output.value.questions[1].note, /suggest an answer/);
assert.doesNotMatch(output.value.questions[3].note, /several/);
assert.match(output.value.questions[4].note, /several/);
assert.match(output.value.questions[5].note, /invitation/);
assert.deepEqual((await runSkill("questions", { ...input, value: { turns: [] } })).value.questions, []);
await assert.rejects(runSkill("questions", { ...input, type: namespace + "InterviewTranscript" }), /needs/);
await assert.rejects(runSkill("questions", input, { signal: AbortSignal.abort() }), { name: "AbortError" });
console.log("Passed English prompt fixtures through the Studio engine.");
