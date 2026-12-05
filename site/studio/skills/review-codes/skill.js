import { codingSourceId, codingAnnotation, codingPage } from "../code-passages/skill.js";
import { isCodeSuggestions, verifyProposal, ns } from "../propose-codes/skill.js";

const nonblank = (text) => typeof text === "string" && text.trim().length > 0;
export function reviewedChoices(
  artifact,
  { proposalId, decisions } = {},
  { complete = true } = {},
) {
  const value = artifact?.value;
  if (artifact?.type !== ns + "CodeSuggestions" || !isCodeSuggestions(value)) {
    throw new Error("Choose a checked set of suggestions.");
  }
  if (codingSourceId(artifact) !== proposalId)
    throw new Error("These choices belong to a different set of suggestions.");
  if (!Array.isArray(decisions)) throw new Error("Review each suggestion before continuing.");
  const suggestions = new Map(value.suggestions.map((s) => [s.id, s]));
  const latest = new Map();
  for (const event of decisions) {
    if (
      !event ||
      !suggestions.has(event.suggestionId) ||
      !["accept", "edit", "reject"].includes(event.action) ||
      !nonblank(event.at) ||
      !Number.isFinite(Date.parse(event.at))
    ) {
      throw new Error("A review decision has an unknown suggestion, choice or date.");
    }
    if (event.action === "edit" && (!nonblank(event.label) || typeof event.memo !== "string")) {
      throw new Error("Give each edited suggestion a code label and a text memo.");
    }
    latest.set(event.suggestionId, event);
  }
  if (complete && latest.size !== suggestions.size)
    throw new Error("Choose Accept, Edit or Reject for every suggestion.");
  return latest;
}

export async function run(artifact, { options = {}, signal } = {}) {
  const latest = reviewedChoices(artifact, options);
  const { sourceId, suggestions } = artifact.value;
  await verifyProposal(artifact.value);
  const kept = new Map();
  for (const s of suggestions) {
    signal?.throwIfAborted();
    const decision = latest.get(s.id);
    if (decision.action === "reject") continue;
    const label = decision.action === "edit" ? decision.label.trim() : s.label;
    const memo = decision.action === "edit" ? decision.memo : s.memo;
    const key = JSON.stringify([s.turnIndex, s.start, s.end, label, memo]);
    if (!kept.has(key)) kept.set(key, { record: { ...s, label, memo }, from: [] });
    kept
      .get(key)
      .from.push({ "@id": options.proposalId + "#suggestion-" + encodeURIComponent(s.id) });
  }
  const items = [];
  for (const { record, from } of kept.values()) {
    const item = await codingAnnotation(structuredClone(record.target), record);
    item["http://www.w3.org/ns/prov#wasInfluencedBy"] = from;
    items.push(item);
  }
  signal?.throwIfAborted();
  return codingPage(sourceId, items);
}
