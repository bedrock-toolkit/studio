---
name: transcribe
description: Draft English words and rough segment times from a mono speech recording. Use when a researcher can listen back and correct the draft.
compatibility: A browser module context with Web Workers, WebAssembly SIMD and Web Audio. First use loads about 37 MB of assets from this site.
metadata:
  version: "1.0.0"
---

# Write down the words

Offer this brick when someone wants a draft of spoken English. Tell them the model download size and ask before starting it. Processing runs in the browser. Always give the researcher the original clip to check.

## Methodology

<ul prefix="schema: https://schema.org/ dct: http://purl.org/dc/terms/ bed: https://bedrock-toolkit.github.io/studio/studio/vocab#" about="#transcribe" typeof="schema:SoftwareApplication">
<li data-kind="Author" property="dct:description">OpenAI made Whisper. The whisper.cpp contributors and the whisper.node team provide the browser engine. Bedrock built this brick.</li>
<li data-kind="Use" property="schema:applicationSubCategory">Make a first draft of English speech. Play the original recording to check the words and timing.</li>
<li data-kind="Evidence" property="schema:description bed:evidence">The authors tested Whisper at several sizes and on different speech datasets. Accuracy varies with the model and recordings. <a rel="dct:source" href="https://proceedings.mlr.press/v202/radford23a.html">Radford et al., ICML 2023</a></li>
<li data-kind="Limit" property="schema:description bed:limitation">This small English model can miss words or add words nobody said. Background noise, overlapping voices, accents and specialist names need human review. <a rel="dct:source" href="https://github.com/openai/whisper/blob/main/model-card.md">Whisper model card</a></li>
<li data-kind="Limit" property="schema:description bed:limitation">Times mark approximate stretches of speech. This brick cannot identify speakers or establish exact turn boundaries.</li>
<li data-kind="Implementation" property="dct:description">The English-only tiny.en Q5_1 model runs locally on one CPU thread in whisper.cpp WebAssembly. <a rel="dct:references" href="https://github.com/mybigday/whisper.node/tree/b474a15d218825d2e8d5acecf5140680db760cab">Pinned runtime</a></li>
<li data-kind="Evidence" property="schema:description bed:evidence">In a Chromium check, this build recovered all 11 words of one short synthetic English sentence. This is a wiring check, not an estimate of interview accuracy. <a rel="dct:references" href="./EVALUATION.md">Fixture and result</a></li>
</ul>

## Input and result

<p prefix="schema: https://schema.org/ bed: https://bedrock-toolkit.github.io/studio/studio/vocab#" about="#run" typeof="schema:Action">
Input: <a rel="schema:object" href="../../vocab#AudioSamples">AudioSamples</a>.
Result: <a rel="schema:result" href="../../vocab#InterviewTranscript">InterviewTranscript</a>.
</p>

Supply an artifact with a `value` containing mono normalized PCM in `samples: Float32Array` and `sampleRate` in Hz. The brick resamples to 16 kHz when necessary. The caller must pass the original sound to a decoding brick first if it only has a video or encoded sound file.

The returned [InterviewTranscript](../../vocab#InterviewTranscript) payload contains `text` and an array of `segments`. Each segment has `start` and `end` in seconds from the beginning of the supplied signal and `text`. The output contains no speaker labels. A digitally silent clip yields an empty transcript. Keep the model identity, source recording revision and clip offset with the result.

## Run

Import `run` from `skill.js`. Pass the artifact plus an optional `{signal, onProgress}`. The callback receives a fraction from zero to one or `null` for an unmeasured phase, and a short message. Stop the run with an AbortController. The caller can release its own artifact when all dependent bricks have finished.

```js
const { run } = await import("./skill.js");
const result = await run({ value: { samples: pcm, sampleRate: 16000 } });
```

Record version 1.0.0, model `tiny.en-q5_1`, language English, CPU WASM, one thread, temperature 0 and temperature increment 0. No external runtime, remote inference call, speaker identification or model key is needed. See [asset provenance and licenses](vendor/ASSETS.md).
