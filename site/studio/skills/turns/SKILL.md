---
name: turns
description: Split an interview transcript into readable parts. Use for written speaker labels, plain paragraphs or timed transcript segments when a researcher needs to review who said what.
compatibility: Use the JavaScript module in a modern browser or Node.js 22+ with WebAssembly. Runtime needs no external services.
metadata:
  author: Bedrock Studio
  version: "0.1.0"
---

# Split a transcript

Give the brick an object with a text string. If you have timed segments, include a segments array with text, optional speaker and start/end in seconds.

The result contains turns in source order. Each part has text, a speaker and a start time. Unknown speakers and start times are null. An end time appears only when supplied. The basis field says how the boundaries were chosen.

## Run it

Import the same router used by Studio from a browser or local Node.js ES module.

```js
import { run } from "./skill.js";
const type = "https://bedrock-toolkit.github.io/studio/studio/vocab#InterviewTranscript";
const result = await run({ type, value: { text: "[00:05] Participant: I saved the route.\nIt helped on the stairs." } });
// result.turns[0] has start 5, speaker "Participant", and both lines.
```

The semantic input is [InterviewTranscript](https://bedrock-toolkit.github.io/studio/studio/vocab#InterviewTranscript) and the result is [SpeakerTurns](https://bedrock-toolkit.github.io/studio/studio/vocab#SpeakerTurns). Studio checks this link and records the input identifier. A standalone caller must carry the original source identity with the result.

## Methodology

<ul prefix="dct: http://purl.org/dc/terms/ schema: https://schema.org/" about="https://bedrock-toolkit.github.io/studio/studio/skills/turns/" typeof="schema:SoftwareSourceCode">
  <li id="author" data-kind="Author" rel="schema:hasPart" resource="#author" typeof="schema:Claim"><span property="schema:text">This browser brick was written for Bedrock Studio. It builds on the original interview-kit splitter.</span> <a rel="dct:source" href="https://github.com/bedrock-toolkit/studio/blob/34cebfc785238a7e6e2cd0992264d3bed3f6f2b5/site/preview/kit.js">Original splitter</a></li>
  <li id="use" data-kind="Use" rel="schema:hasPart" resource="#use" typeof="schema:Claim"><span property="schema:text">Keep track of marked speaker changes. Other bricks can use the resulting parts to find a question or keep an excerpt.</span></li>
  <li id="evidence" data-kind="Evidence" rel="schema:hasPart" resource="#evidence" typeof="schema:Claim"><span property="schema:text">Oliver, Serovich and Mason (2005) describe how transcription choices change what an analyst can examine. Retaining wording and labels helps a reader inspect those choices. Their paper provides methodological context, not a test of this splitter.</span> <a rel="dct:source" href="https://doi.org/10.1353/sof.2006.0023">Constraints and Opportunities with Interview Transcription</a></li>
  <li id="limits" data-kind="Limit" rel="schema:hasPart" resource="#limits" typeof="schema:Claim"><span property="schema:text">A timestamp labels a position supplied by the transcript. A paragraph, caption or model segment can contain several voices. This brick does not identify a speaker, measure silence or infer a missing end time.</span></li>
  <li id="implementation" data-kind="Implementation" rel="schema:hasPart" resource="#implementation" typeof="schema:Claim"><span property="schema:text">C compiled to WebAssembly reads [mm:ss] or [hh:mm:ss] and a speaker name followed by a colon. Wrapped lines stay together. For text with no labels, blank lines divide paragraphs. When a caller supplies segments, JavaScript checks and preserves those boundaries directly.</span></li>
</ul>

## Check it

In a Studio checkout, run `node check.mjs` in this directory to test the shared engine and this router together. The fixture covers a wrapped quote, accented names, hour and millisecond stamps, plain paragraphs, untimed labels, and repeated or overlapping supplied segments. Time values are seconds, matching browser media playback. The small tests check implementation behavior on examples created for this experiment. They do not measure performance across languages, recording conditions or real studies.

The local Node.js v24.22.3 fixtures passed on 5 December 2026. In Chromium 156.0.8078.79, the bundled station captions produced four ordered parts. A pasted transcript preserved an Arabic speaker name and a wrapped Japanese line. Core WASM SHA-256: `ee542c5f16e48e8d233cf5eccfc9257d5bfc7b7965386c244adc182201828465`.

## Rebuild

The supplied `core.wasm` has no runtime imports. Rebuild the module from the accompanying C source with Zig 0.14.1 (Clang/LLVM):

```sh
zig cc -target wasm32-freestanding -Oz -nostdlib -Wl,--no-entry -Wl,--export-memory -Wl,--export=__heap_base -Wl,--strip-all -Wl,--export=header -Wl,--export=get_speaker_begin -Wl,--export=get_speaker_end -Wl,--export=get_words_begin -Wl,--export=get_seconds -o core.wasm core.c
```
