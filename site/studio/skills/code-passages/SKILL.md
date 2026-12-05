---
name: code-passages
description: Apply human-supplied code labels and optional memos to exact transcript text. Use when a researcher needs to carry an interpretation back to the source turn.
compatibility: JavaScript ES modules in a modern browser or Node.js 22+.
metadata:
  author: Bedrock Studio
  version: "0.1.0"
---

# Code passages

Give the adapter a SpeakerTurns artifact with an absolute source IRI (artifact.provenance["@id"] or artifact.id) and `options.annotations`. Each selection contains the same sourceId, a zero-based turnIndex, Unicode code-point offsets start and end, the exact selected text, a label, and an optional memo. End is exclusive. An explicitly empty array produces a W3C AnnotationCollection with zero members. Missing human input stops the brick.

```js
import { run } from "./skill.js";
const sourceId = "urn:example:study-7:turns-1";
const input = { id: sourceId, type: "https://bedrock-toolkit.github.io/studio/studio/vocab#SpeakerTurns",
  value: { turns: [{ speaker: "Pat", text: "I checked twice.", start: 5, end: 9 }] } };
const annotations = [{ sourceId, turnIndex: 0, start: 2, end: 9, exact: "checked", label: "Double-checking" }];
const page = await run(input, { options: { annotations } });
```

The CodedPassages payload is a W3C AnnotationPage. Each annotation has a tagging TextualBody and an optional commenting TextualBody. Its target identifies the exact version of an individual text turn; belongsTo identifies its parent SpeakerTurns artifact. A TextPositionSelector and a TextQuoteSelector point to the same selection. Prefix and suffix retain up to 32 adjacent code points. Times are the source turn's bounds, in seconds, when supplied. No word-level timing is estimated. Content-derived identifiers are repeatable for the same source and annotation. A changed artifact needs a fresh human selection.

## Methodology

<ul prefix="dct: http://purl.org/dc/terms/ schema: https://schema.org/" about="https://bedrock-toolkit.github.io/studio/studio/skills/code-passages/" typeof="schema:SoftwareSourceCode">
  <li id="author" data-kind="Author" rel="schema:hasPart" resource="#author" typeof="schema:Claim"><span property="schema:text">Bedrock Studio wrote the selection adapter and the separate browser editor.</span></li>
  <li id="use" data-kind="Use" rel="schema:hasPart" resource="#use" typeof="schema:Claim"><span property="schema:text">Choose the words that support a code. Add a memo to record why you chose that label.</span></li>
  <li id="evidence" data-kind="Evidence" rel="schema:hasPart" resource="#evidence" typeof="schema:Claim"><span property="schema:text">Braun and Clarke describe coding as a researcher’s interpretive activity in thematic analysis. This brick records that activity.</span> <a rel="dct:source" href="https://doi.org/10.1191/1478088706qp063oa">Source</a></li>
  <li id="limit" data-kind="Limit" rel="schema:hasPart" resource="#limit" typeof="schema:Claim"><span property="schema:text">A code records one reading of a passage. Keep the surrounding interview available when interpreting it. The brick does not establish agreement between researchers.</span></li>
  <li id="implementation" data-kind="Implementation" rel="schema:hasPart" resource="#implementation" typeof="schema:Claim"><span property="schema:text">The adapter checks the source, selected words and offsets before creating a W3C Web Annotation page. It runs locally in JavaScript.</span> <a rel="dct:source" href="https://www.w3.org/TR/annotation-model/">Source</a></li>
</ul>

## Verification

Run `node tests/studio-coding.mjs` from the Studio repository to check annotation anchoring and both export formats. The fixtures test data handling, not the quality of a researcher’s codes.

At 390px and 1280px in desktop Chromium, the editor passed keyboard substring selection across an emoji and a CRLF break, edit, remove, reopen, empty save and validation with retained input. All editor buttons measured at least 44px tall. Repeat with `python tests/studio-coding-ui.py` (Python Playwright and Chromium). Native mobile selection handles and screen-reader speech were not tested.

A one-code fixture with a memo and turn times expanded through PyLD with the official W3C JSON-LD context. The 43 RDF statements included both selectors, the parent source IRI, tagging and commenting purposes, and the turn end. This checks the vocabulary mapping on the fixture; receiving tools may support different parts of the model.
