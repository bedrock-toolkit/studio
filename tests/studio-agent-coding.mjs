import assert from "node:assert/strict";
import {
  makeCodingRequest,
  run as propose,
  ns,
  isCodeSuggestions,
} from "../site/studio/skills/propose-codes/skill.js";
import { run as review } from "../site/studio/skills/review-codes/skill.js";
import { codingRows } from "../site/studio/skills/code-passages/skill.js";
import { run as csv } from "../site/studio/skills/export-csv/skill.js";
import { run as jsonld } from "../site/studio/skills/export-jsonld/skill.js";

const sourceId = "urn:example:speaker-turns";
const turns = [
  { text: "Private turn omitted from handoff." },
  { text: "🌳 I stopped. Then I stopped.", speaker: "Pat", start: 0, end: 4 },
  { text: "Before sunrise." },
];
const input = { id: sourceId, type: ns + "SpeakerTurns", value: { turns } };
const goal = {
  id: "urn:example:goal-version-1",
  version: 1,
  text: "How do people describe the walk?",
  approvedAt: "2026-01-03T00:00:00Z",
};
const options = { goal, focus: "Hesitation and pauses", scope: { firstTurn: 1, lastTurn: 2 } };
const request = await makeCodingRequest(input, options);
assert.equal(request.protocol, "brickbox-coding/1");
assert.deepEqual(request.goal, goal);
assert.equal(request.turns[0].turnIndex, 1);
assert.ok(!JSON.stringify(request).includes("Private turn"));
const response = {
  protocol: request.protocol,
  sourceId,
  requestId: request.requestId,
  producer: "Example agent 1.2",
  suggestions: [
    {
      id: "a",
      sourceId,
      turnIndex: 1,
      start: 4,
      end: 11,
      exact: "stopped",
      label: "Paused",
      memo: "Describes stopping.",
    },
    { id: "b", sourceId, turnIndex: 1, start: 20, end: 27, exact: "stopped", label: "Fear" },
    { id: "c", sourceId, turnIndex: 2, start: 0, end: 6, exact: "Before", label: "Early" },
  ],
};
const proposals = await propose(input, { options: { ...options, response } });
const proposalId = "urn:example:proposal-result";
const artifact = { id: proposalId, type: ns + "CodeSuggestions", value: proposals };
assert.ok(isCodeSuggestions(proposals));
assert.ok(!("turns" in proposals));
assert.ok(!JSON.stringify(proposals).includes("Private turn"));
const at = "2026-01-03T10:00:00Z";
const decisions = [
  { suggestionId: "a", action: "accept", at },
  { suggestionId: "b", action: "accept", at },
  { suggestionId: "b", action: "reject", at },
  { suggestionId: "c", action: "edit", at, label: "Time reference", memo: "Sequence is explicit." },
];
const result = await review(artifact, { options: { proposalId, decisions } });
const rows = codingRows(result);
assert.deepEqual(
  rows.map((r) => [r.label, r.exact, r.memo, r.turnStart]),
  [
    ["Paused", "stopped", "Describes stopping.", 0],
    ["Time reference", "Before", "Sequence is explicit.", null],
  ],
);
assert.equal(rows[1].sourceId, sourceId);
assert.equal(
  result.items[0]["http://www.w3.org/ns/prov#wasInfluencedBy"][0]["@id"],
  proposalId + "#suggestion-a",
);
assert.equal(proposals.suggestions[2].label, "Early", "Review changed original proposal");
assert.equal(decisions.length, 4, "Review lost decision history");
const kept = { id: "urn:example:codes", type: ns + "CodedPassages", value: result };
assert.deepEqual(JSON.parse((await jsonld(kept)).text), result);
assert.ok(!(await csv(kept)).text.includes("Fear"));
await assert.rejects(
  () => review(artifact, { options: { proposalId, decisions: decisions.slice(0, 2) } }),
  /every suggestion/,
);
await assert.rejects(
  () => review(artifact, { options: { proposalId: "urn:example:other", decisions } }),
  /different set/,
);
await assert.rejects(
  () =>
    review(artifact, {
      options: {
        proposalId,
        decisions: [...decisions, { suggestionId: "x", action: "accept", at }],
      },
    }),
  /unknown/,
);
await assert.rejects(
  () =>
    review(artifact, {
      options: {
        proposalId,
        decisions: [...decisions, { suggestionId: "a", action: "edit", at, label: "  ", memo: "" }],
      },
    }),
  /edited/,
);
await assert.rejects(
  () => propose(input, { options: { ...options, goal: { ...goal, version: 2 }, response } }),
  /different request/,
);
await assert.rejects(
  () => propose(input, { options: { ...options, focus: "other", response } }),
  /different request/,
);
await assert.rejects(
  () => propose(input, { options: { ...options, scope: { firstTurn: 0, lastTurn: 2 }, response } }),
  /different request/,
);
await assert.rejects(
  () =>
    propose({ ...input, id: "urn:example:wrong-source" }, { options: { ...options, response } }),
  /different request/,
);
await assert.rejects(
  () => propose(input, { options: { ...options, response: { ...response, producer: "  " } } }),
  /agent/,
);
for (const [patch, message] of [
  [{ id: "b" }, /own ID/],
  [{ turnIndex: 0 }, /outside the chosen/],
  [{ sourceId: "urn:example:other" }, /another copy/],
  [{ exact: "modified" }, /exact words/],
  [{ start: 4.5 }, /exact words/],
  [{ end: 99 }, /exact words/],
]) {
  const suggestions = [{ ...response.suggestions[0], ...patch }, ...response.suggestions.slice(1)];
  await assert.rejects(
    () => propose(input, { options: { ...options, response: { ...response, suggestions } } }),
    message,
  );
}
const corrupt = structuredClone(artifact);
corrupt.value.suggestions[0].label += " changed";
await assert.rejects(
  () => review(corrupt, { options: { proposalId, decisions } }),
  /no longer match/,
);
const emptyProposals = await propose(input, {
  options: { ...options, response: { ...response, suggestions: [] } },
});
const empty = await review(
  { ...artifact, value: emptyProposals },
  { options: { proposalId, decisions: [] } },
);
assert.equal(empty.type, "AnnotationCollection");
const none = await review(artifact, {
  options: {
    proposalId,
    decisions: response.suggestions.map((s) => ({ suggestionId: s.id, action: "reject", at })),
  },
});
assert.equal(none.total, 0);
const dup = await propose(input, {
  options: {
    ...options,
    response: {
      ...response,
      suggestions: [response.suggestions[0], { ...response.suggestions[0], id: "d" }],
    },
  },
});
const merged = await review(
  { ...artifact, value: dup },
  {
    options: {
      proposalId,
      decisions: ["a", "d"].map((suggestionId) => ({ suggestionId, action: "accept", at })),
    },
  },
);
assert.equal(merged.items.length, 1);
assert.equal(merged.items[0]["http://www.w3.org/ns/prov#wasInfluencedBy"].length, 2);
await assert.rejects(() => makeCodingRequest(input, {}), /Approve a research goal/);
console.log(
  "Passed source and goal pinning, scope exclusion, proposal integrity, explicit review, revision history, empty and duplicate responses, exports.",
);
