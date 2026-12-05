---
name: questions
description: Find interview parts with question marks or a short English invitation. Use to inspect exact wording and possible follow-up issues before a researcher interprets the exchange.
compatibility: Use the JavaScript module in a modern browser or Node.js 22+ with WebAssembly. Runtime needs no external services.
metadata:
  author: Bedrock Studio
  version: "0.1.0"
---

# Review questions

Give the brick an object with a turns array from the transcript splitter. Each part has text and carries its source speaker and time when known.

Read questions in source order. Each entry keeps the original part, its zero-based sourceIndex and a short note explaining the match. An empty questions list means the rules found no candidates.

## Run it

Import the same router used by Studio from a browser or local Node.js ES module.

```js
import { run } from "./skill.js";
const type = "https://bedrock-toolkit.github.io/studio/studio/vocab#SpeakerTurns";
const result = await run({ type, value: { turns: [{ start: 5, speaker: "Interviewer", text: "Was it easy to find?" }] } });
// result.questions[0] has the exact words plus a prompt to review the wording.
```

The semantic input is [SpeakerTurns](https://bedrock-toolkit.github.io/studio/studio/vocab#SpeakerTurns) and the result is [QuestionNotes](https://bedrock-toolkit.github.io/studio/studio/vocab#QuestionNotes). Studio checks this link and records the input identifier. A standalone caller must carry the original source identity with the result.

## Methodology

<ul prefix="dct: http://purl.org/dc/terms/ schema: https://schema.org/" about="https://bedrock-toolkit.github.io/studio/studio/skills/questions/" typeof="schema:SoftwareSourceCode">
  <li id="author" data-kind="Author" rel="schema:hasPart" resource="#author" typeof="schema:Claim"><span property="schema:text">Bedrock Studio wrote this English wording screen. It is an original rule set implemented in C/WebAssembly.</span></li>
  <li id="use" data-kind="Use" rel="schema:hasPart" resource="#use" typeof="schema:Claim"><span property="schema:text">Find marked questions and invitations in a transcript. Reopen each part with its neighbour to judge what happened.</span></li>
  <li id="evidence" data-kind="Evidence" rel="schema:hasPart" resource="#evidence" typeof="schema:Claim"><span property="schema:text">DeJonckheere and Vaughn (2019) recommend open, neutral wording and follow-up questions suited to the participant’s response. Their methods article describes interview practice. It does not evaluate these software rules.</span> <a rel="dct:source" href="https://doi.org/10.1136/fmch-2018-000057">Semistructured interviewing in primary care research</a></li>
  <li id="limits" data-kind="Limit" rel="schema:hasPart" resource="#limits" typeof="schema:Claim"><span property="schema:text">English text only. Questions without a question mark may be missed. Participants can ask questions too, and quoted speech can trigger a match. A match does not establish bias, intent or interviewer quality.</span></li>
  <li id="implementation" data-kind="Implementation" rel="schema:hasPart" resource="#implementation" typeof="schema:Claim"><span property="schema:text">A question mark or an opening such as “tell me” triggers review. Selected phrases such as “was it easy” invite a wording check. Multiple question marks in separate prompts invite a check for unanswered questions. This local screen runs without a language model.</span></li>
</ul>

## Check it

In a Studio checkout, run `node check.mjs` in this directory to test the shared engine and this router together. The fixture checks every supported invitation, English cue phrases, Unicode apostrophes, repeated punctuation, multiple prompts, untouched excerpts and a no-match result. Precision and recall on natural interviews remain unmeasured. The small tests check implementation behavior on examples created for this experiment. They do not measure performance across languages, recording conditions or real studies.

The local Node.js v24.22.3 fixtures passed on 5 December 2026. In Chromium 156.0.8078.79 the four-part station example returned two questions, including the “Was it easy” wording check. Core WASM SHA-256: `6a581d6689f8310e382d732dd5988b464db97db44b69501b8525ca3e64b22b6b`.

## Rebuild

The supplied `core.wasm` has no runtime imports. Rebuild the module from the accompanying C source with Zig 0.14.1 (Clang/LLVM):

```sh
zig cc -target wasm32-freestanding -Oz -nostdlib -Wl,--no-entry -Wl,--export-memory -Wl,--export=__heap_base -Wl,--strip-all -Wl,--export=review -o core.wasm core.c
```
