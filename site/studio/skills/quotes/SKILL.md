---
name: quotes
description: Keep a researcher-selected interview part with its source index, speaker and available times. Use to revisit the exact words behind a finding.
compatibility: Use the JavaScript module in a modern browser or Node.js 22+ with WebAssembly. Runtime needs no external services.
metadata:
  author: Bedrock Studio
  version: "0.1.0"
---

# Keep a quote

Give the brick a turns array and a zero-based options.index. The first part is selected if you omit the index. Show the candidate to a researcher before treating it as evidence.

The result has a quotes array with one unedited excerpt. It includes a textSelector, sourceIndex and any speaker and times from the selected input part. A timed selection also gets a media timeFragment when the times can be represented in milliseconds. Use it with the original recording identifier.

## Run it

Import the same router used by Studio from a browser or local Node.js ES module.

```js
import { run } from "./skill.js";
const type = "https://bedrock-toolkit.github.io/studio/studio/vocab#SpeakerTurns";
const result = await run({ type, value: { turns: [{ start: 5.25, end: 8, speaker: "Participant", text: "I saved the route." }] } }, { options: { index: 0 } });
// result.quotes[0].timeFragment is "t=npt:5.250,8.000".
```

The semantic input is [SpeakerTurns](https://bedrock-toolkit.github.io/studio/studio/vocab#SpeakerTurns) and the result is [QuoteCollection](https://bedrock-toolkit.github.io/studio/studio/vocab#QuoteCollection). Studio checks this link and records the input identifier. A standalone caller must carry the original source identity with the result.

## Methodology

<ul prefix="dct: http://purl.org/dc/terms/ schema: https://schema.org/" about="https://bedrock-toolkit.github.io/studio/studio/skills/quotes/" typeof="schema:SoftwareSourceCode">
  <li id="author" data-kind="Author" rel="schema:hasPart" resource="#author" typeof="schema:Claim"><span property="schema:text">This small browser tool was written for Bedrock Studio. Its time links follow the convention used by the Bedrock speech-gap example.</span> <a rel="dct:source" href="https://github.com/bedrock-toolkit/skills/tree/cc367d37089314511bfacbb5d2ee14f558ed23b9/speech-annotation-gaps">Bedrock speech annotation gaps</a></li>
  <li id="use" data-kind="Use" rel="schema:hasPart" resource="#use" typeof="schema:Claim"><span property="schema:text">Keep one exact passage so another reader can return to it. A known speaker and time stay with the words.</span></li>
  <li id="evidence" data-kind="Evidence" rel="schema:hasPart" resource="#evidence" typeof="schema:Claim"><span property="schema:text">Tong, Sainsbury and Craig (2007) included supporting quotations in the COREQ reporting checklist. A source link helps a reader inspect an excerpt. It does not establish that the interpretation or selection is representative.</span> <a rel="dct:source" href="https://doi.org/10.1093/intqhc/mzm042">COREQ reporting checklist</a></li>
  <li id="limits" data-kind="Limit" rel="schema:hasPart" resource="#limits" typeof="schema:Claim"><span property="schema:text">The researcher chooses the passage. Similar wording can occur more than once, so keep the input revision and source index. Missing speaker or time information stays missing. A start-only fragment is a seek target, not a measured duration.</span></li>
  <li id="implementation" data-kind="Implementation" rel="schema:hasPart" resource="#implementation" typeof="schema:Claim"><span property="schema:text">JavaScript copies the selected part. For timed parts a C/WebAssembly routine rounds the source bounds to milliseconds and writes a W3C media time fragment. It skips an interval too short for that precision. The exact text also appears in a Web Annotation TextQuoteSelector.</span> <a rel="dct:source" href="https://www.w3.org/TR/media-frags/">Media Fragments URI</a> <a rel="dct:source" href="https://www.w3.org/TR/annotation-model/#text-quote-selector">Web Annotation Data Model</a></li>
</ul>

## Check it

In a Studio checkout, run `node check.mjs` in this directory to test the shared engine and this router together. The fixture checks selection bounds, repeated wording with separate source indices, UTF-8 excerpts, zero and fractional times, unknown times and a start without an end. The small tests check implementation behavior on examples created for this experiment. They do not measure performance across languages, recording conditions or real studies.

The local Node.js v24.22.3 fixtures passed on 5 December 2026. In Chromium 156.0.8078.79 the second station part kept its original wording, Participant label, source index 1 and time fragment `t=npt:2.285,5.750`. Core WASM SHA-256: `f1bc59265ad9cd7ec5f85041ea5d74e30a6fca2a7188ab9c810095558673c530`.

## Rebuild

The supplied `core.wasm` has no runtime imports. Rebuild the module from the accompanying C source with Zig 0.14.1 (Clang/LLVM):

```sh
zig cc -target wasm32-freestanding -Oz -nostdlib -Wl,--no-entry -Wl,--export-memory -Wl,--export=__heap_base -Wl,--strip-all -Wl,--export=get_fragment -Wl,--export=make_fragment -o core.wasm core.c
```
