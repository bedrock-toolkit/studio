---
name: propose-codes
description: Prepare a scoped transcript-coding request for an external agent. Check returned exact quotes and import its suggestions separately from researcher-approved codes.
compatibility: JavaScript ES modules, Web Crypto, browser or Node.js 22+.
metadata:
  author: Bedrock Studio
  version: "0.1.0"
---

# Request code suggestions

This handoff works with an agent of the researcher's choice. Studio prepares and checks JSON locally. Model selection, sending the material and generating the response happen outside Studio.

1. Pass a SpeakerTurns artifact, the approved goal snapshot, optional focus, and an inclusive range of original, zero-based turn indices to `makeCodingRequest`. Omit scope to include every turn. Its return value is portable JSON with exact turn text, available speakers and times, instructions and a JSON Schema for the response.
2. Give the request to an agent with permission to read those turns. Ask it to return the schema it was given. This handoff has no built-in provider or network client.
3. Import the response with `run` and the same options. The resulting CodeSuggestions artifact records the self-reported producer, pinned goal, scope and unapproved proposals. The artifact keeps a W3C target for each suggested passage, with its source ID, code-point bounds, known speaker and times, and up to 32 adjacent code points on either side. It carries no copy of the full transcript. Only the selected turns appear in the external request.

```js
import { makeCodingRequest, run } from "./skill.js";
const options = { goal: approvedVersion, focus: "Moments of uncertainty", scope: { firstTurn: 2, lastTurn: 4 } };
const request = await makeCodingRequest(turnsArtifact, options);
// Send JSON.stringify(request) to the chosen agent using your own workflow.
const proposals = await run(turnsArtifact, { options: { ...options, response: agentReply } });
```

The versioned `brickbox-coding/1` profile requires both sourceId and requestId on a response. Each suggestion carries a unique local id, sourceId, original turnIndex, Unicode code-point offsets start and end (end exclusive), exact text, a code label, and an optional memo. A response must include a producer string even when no passages qualify. Studio recomputes the SHA-256 request fingerprint from the protocol, source, pinned goal, focus and included turns. It checks every excerpt before the proposal artifact exists. The fingerprint detects mismatches; it does not authenticate the producer.

## Methodology

<ul prefix="schema: https://schema.org/ dct: http://purl.org/dc/terms/" about="https://bedrock-toolkit.github.io/studio/studio/skills/propose-codes/" typeof="schema:SoftwareSourceCode">
  <li data-kind="Author" property="schema:author">Bedrock Studio wrote the handoff and validation adapter. The response names its own producer.</li>
  <li data-kind="Use" property="schema:description">Ask an agent to suggest excerpts for a particular research goal, then inspect the original words before deciding what to keep.</li>
  <li data-kind="Evidence" property="schema:citation">Braun and Clarke describe coding as interpretive work within thematic analysis. The article provides methodological context for researcher review; it does not validate automated coding. <a rel="dct:source" href="https://doi.org/10.1191/1478088706qp063oa">Using thematic analysis in psychology</a></li>
  <li data-kind="Limit" property="schema:description">An exact passage match checks where a suggestion points. It cannot establish that the label is supported, complete or appropriate for the study.</li>
  <li data-kind="Implementation" property="schema:description">JavaScript exports a JSON request with a response schema. No model runs in this brick. Sharing the downloaded request discloses the selected words and goal to its recipient.</li>
</ul>

Run `node tests/studio-agent-coding.mjs` to check version binding, scoped turn export, exact matching and the review-to-export workflow.

Run `python tests/studio-agent-coding.py` for the desktop and 390px browser exercise, including the actual downloaded request and a generated test response. The exercise reopens a study after a goal change and rejects altered proposal evidence. No live model or provider was used to generate the fixture.
