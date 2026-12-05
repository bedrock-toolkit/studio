import { makeCodingRequest, run as propose } from "./skills/propose-codes/skill.js";
import { reviewedChoices, run as review } from "./skills/review-codes/skill.js";

function canonical(value) {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((key) => [key, v[key]]),
        )
      : v,
  );
}

export async function validateCodingArchive(record, goal) {
  function checkGoal(snapshot) {
    if (
      !goal?.versions?.some((version) =>
        ["id", "version", "text", "approvedAt"].every((key) => version[key] === snapshot?.[key]),
      )
    ) {
      throw new Error("A coding request refers to a research goal outside this study.");
    }
  }
  for (const node of record.kit.nodes) {
    const isProposal = node.skillId === "propose-codes";
    if (!isProposal && node.skillId !== "review-codes") continue;
    const input = record.kit.artifact(node.from);
    const saved = record.settings.get(node.id);
    // A disconnected or changed input may retain a superseded editor draft;
    // the scheduler only reopens settings attached to the current input version.
    if (input && saved && (!saved.inputId || saved.inputId === input.id)) {
      if (isProposal && saved.goal) {
        checkGoal(saved.goal);
        await makeCodingRequest(input, saved);
        if (saved.response) await propose(input, { options: saved });
      } else if (!isProposal) {
        if (Array.isArray(saved.decisions)) reviewedChoices(input, saved);
        if (saved.draftReview) reviewedChoices(input, saved.draftReview, { complete: false });
      }
    }
    if (!node.output) continue;
    const props = node.output.provenance?.["prov:wasGeneratedBy"]?.["schema:additionalProperty"];
    if (!Array.isArray(props))
      throw new Error("The agent coding run is missing its original choices.");
    const options = Object.fromEntries(props.map((p) => [p["schema:name"], p["schema:value"]]));
    if (isProposal) checkGoal(options.goal);
    const rebuilt = await (isProposal ? propose : review)(input, { options });
    if (canonical(rebuilt) !== canonical(node.output.value)) {
      throw new Error(
        "A coding result no longer matches the original request, source or review decisions.",
      );
    }
  }
}
