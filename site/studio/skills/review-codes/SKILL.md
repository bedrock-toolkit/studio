---
name: review-codes
description: Review every imported code suggestion in context and convert human-accepted or edited passages to exportable W3C Web Annotations.
compatibility: JavaScript ES modules, Web Crypto, browser or Node.js 22+.
metadata:
  author: Bedrock Studio
  version: "0.1.0"
---

# Review suggested codes

Give this brick the CodeSuggestions artifact produced by Request code suggestions. The browser highlights the exact words. It shows the full turn when the original is available, or bounded surrounding text from the checked selector when used on its own. Each suggestion needs one explicit decision. Accept preserves the agent's wording. Edit replaces its label and memo. Reject leaves it out of the accepted codes.

```js
import { run } from "./skill.js";
const proposalId = proposals.provenance?.["@id"] || proposals.id;
const decisions = [
  { suggestionId: "s1", action: "edit", label: "Checking directions", memo: "Names a specific action.", at: new Date().toISOString() },
  { suggestionId: "s2", action: "reject", at: new Date().toISOString() }
];
const accepted = await run(proposals, { options: { proposalId, decisions } });
```

Use the original suggestion IDs. Append a new event when revising a decision; the last event per suggestion controls the output. An empty proposal set accepts an explicitly empty decision list. Missing choices and another proposal's decisions stop the run. The resulting CodedPassages payload uses the same W3C annotation profile as manual passage coding. Each kept annotation links back to the proposal artifact and local suggestion fragment through PROV's wasInfluencedBy. Identical accepted annotations are combined with links to each contributing suggestion. The annotation target remains the actual transcript turn.

Studio saves the original proposals as their own artifact and stores the complete decision list in the review brick's settings and run provenance. Opening the saved review sheet shows its history. Standalone callers should retain the input proposal artifact and decision list alongside the accepted annotation page.

## Methodology

<ul prefix="schema: https://schema.org/ dct: http://purl.org/dc/terms/" about="https://bedrock-toolkit.github.io/studio/studio/skills/review-codes/" typeof="schema:SoftwareSourceCode">
  <li data-kind="Author" property="schema:author">Bedrock Studio wrote the review adapter. The researcher makes each decision.</li>
  <li data-kind="Use" property="schema:description">Read the selected words in their original turn, consider their fit with the goal, and accept, revise or reject the proposed interpretation.</li>
  <li data-kind="Evidence" property="schema:citation">The W3C Web Annotation Data Model defines the quote selector, position selector and textual bodies used for accepted passages. <a rel="dct:source" href="https://www.w3.org/TR/annotation-model/">Web Annotation Data Model</a></li>
  <li data-kind="Limit" property="schema:description">Review covers only passages the agent returned. A second reading of the full transcript can reveal omissions. A decision by one researcher does not establish agreement.</li>
  <li data-kind="Implementation" property="schema:description">The adapter checks the integrity of the imported source selectors, applies the latest explicit decision and reuses the manual coding adapter to produce exact, source-linked annotations.</li>
</ul>

Run `node tests/studio-agent-coding.mjs` to check explicit decisions, rejected and edited suggestions, past decisions, stable source references, duplicate accepted passages and export compatibility.

Run `python tests/studio-agent-coding.py` to exercise individual decisions in Chromium, reopen an unfinished review, and inspect both findings and reopened study data. Altered decisions or accepted codes are rejected on archive load.
