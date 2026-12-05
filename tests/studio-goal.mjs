import assert from "node:assert/strict";
import {
  approveGoal,
  approvedGoal,
  importGoalReply,
  newGoal,
  restoreGoal,
  writingRequest,
} from "../site/studio/goal.js";
import { makeCodingRequest } from "../site/studio/skills/propose-codes/skill.js";

const study = { goal: newGoal("How do people pick a platform?"), touch() {} };
const turns = {
  id: "urn:example:turns",
  type: "https://bedrock-toolkit.github.io/studio/studio/vocab#SpeakerTurns",
  value: { turns: [{ text: "I followed the sign." }] },
};
assert.equal(approvedGoal(study), null);
const v1 = approveGoal(study);
const firstCoding = await makeCodingRequest(turns, {
  goal: approvedGoal(study),
});
study.goal.draft = "Explore what helps people find the right train platform";
const prompt = writingRequest(study);
assert.ok(prompt.includes(v1.text));
assert.ok(prompt.includes(study.goal.draft));
assert.ok(!prompt.includes(turns.value.turns[0].text));
assert.equal(
  writingRequest(study),
  prompt,
  "repeat download should preserve request identity",
);
const draftCopy = structuredClone(study.goal);
const reply = {
  kind: "brickbox.goal.reply/v1",
  requestId: study.goal.request.id,
  author: "Test fixture",
  text: "Understand how people find the platform for their train.",
};
assert.throws(
  () => importGoalReply(study, { ...reply, requestId: "another request" }),
  /different request/,
);
study.goal.draft += "?";
assert.throws(() => importGoalReply(study, reply), /draft changed/);
assert.ok(study.goal.draft.endsWith("?"));
study.goal = restoreGoal(draftCopy, "");
importGoalReply(study, reply);
assert.equal(study.goal.draft, reply.text);
assert.equal(approvedGoal(study).id, v1.id);
const beforeApproval = await makeCodingRequest(turns, {
  goal: approvedGoal(study),
});
assert.equal(firstCoding.requestId, beforeApproval.requestId);
study.goal.draft =
  "Understand how first-time travellers find the right platform.";
const v2 = approveGoal(study);
assert.equal(v2.version, 2);
assert.equal(v2.goalId, v1.goalId);
assert.notEqual(v2.id, v1.id);
assert.equal(v2.previousId, v1.id);
assert.equal(v2.origin.suggestedText, reply.text);
assert.equal(v2.origin.inputDraft, draftCopy.draft);
assert.equal(v2.origin.requestId, reply.requestId);
assert.equal(v2.origin.basedOn, v1.id);
const afterApproval = await makeCodingRequest(turns, {
  goal: approvedGoal(study),
});
assert.notEqual(afterApproval.requestId, firstCoding.requestId);
assert.deepEqual(firstCoding.goal, {
  id: v1.id,
  version: v1.version,
  text: v1.text,
  approvedAt: v1.approvedAt,
});
const copy = restoreGoal(structuredClone(study.goal), "ignored old field");
assert.deepEqual(copy, study.goal);
assert.throws(() => {
  copy.versions[0].text = "Changed";
}, TypeError);
const bad = structuredClone(copy);
bad.versions[1].previousId = null;
assert.throws(() => restoreGoal(bad, ""), /version history/);
const legacy = restoreGoal(undefined, "Preserve the old question.");
assert.equal(legacy.draft, "Preserve the old question.");
assert.deepEqual(legacy.versions, []);
console.log(
  "Passed stable goal identity, historical coding requests, manual/assisted approval, stale replies and legacy drafts.",
);
