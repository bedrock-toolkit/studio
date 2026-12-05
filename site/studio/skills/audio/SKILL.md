---
name: audio
description: Extract one 16 kHz mono sound track from an interview recording. Use before transcription or pitch analysis on a browser-readable audio or video file.
compatibility: Requires a browser with Web Audio, WebAssembly and a decoder for the supplied container and audio codec.
metadata:
  version: "0.1.0"
---

# Take out the sound

Give this brick a recording. It returns a single sound track for the next brick. If speakers were recorded on separate microphones, keep the original file so you can still listen to those channels separately.

## Run

Import `run` from [skill.js](./skill.js). Give it an artifact whose type is `https://bedrock-toolkit.github.io/studio/studio/vocab#InterviewVideo` or `https://bedrock-toolkit.github.io/studio/studio/vocab#AudioRecording`. Its `value.blob` must hold the original recording bytes. Optional `signal` and `onProgress(fraction, message)` arguments support cancellation and progress. A null fraction means the browser cannot report progress for that stage.

The result payload has `samples` (Float32Array) and `sampleRate` (16000 samples per second). The Studio runner attaches the `AudioSamples` linked-data type and the input’s identity. An empty recording, an unsupported codec or a file without an audio track produces an error.

## Methodology

<ul prefix="schema: https://schema.org/ dct: http://purl.org/dc/terms/">
  <li data-kind="Author" about="#author" typeof="schema:Claim"><span property="schema:text">Brickbox Studio contributors wrote this brick and its channel mixer.</span> <a rel="dct:source" href="https://github.com/bedrock-toolkit/studio/tree/main/site/studio/skills/audio">Source code</a></li>
  <li data-kind="Use" about="#use" typeof="schema:Claim"><span property="schema:text">Use these samples to listen to speech or feed a brick that expects one sound track. Recording time starts at zero seconds.</span></li>
  <li data-kind="Implementation" about="#implementation" typeof="schema:Claim"><span property="schema:text">The browser decodes and resamples the audio to 16 kHz. A WebAssembly module averages the channels with equal weight. The file stays in this tab.</span> <a rel="dct:source" href="https://www.w3.org/TR/webaudio-1.0/#dom-baseaudiocontext-decodeaudiodata">Web Audio decoding specification</a></li>
  <li data-kind="Evidence" about="#evidence" typeof="schema:Claim"><span property="schema:text">In Chromium, the sample produced 201,272 mono samples. On a two-channel WAV fixture, all 3,200 results matched the mean of the decoded channels.</span> <a rel="dct:source" href="./checks.md">Fixture checks</a></li>
  <li data-kind="Limit" about="#channel-loss" typeof="schema:Claim"><span property="schema:text">Mixing loses the separation between microphones. Sounds on opposite channels can cancel. Use the original when speaker separation matters.</span></li>
  <li data-kind="Limit" about="#bandwidth" typeof="schema:Claim"><span property="schema:text">At 16 kHz, sound above 8 kHz cannot be represented. This brick does not identify speakers or recover timing lost in the original recording.</span></li>
  <li data-kind="Limit" about="#memory" typeof="schema:Claim"><span property="schema:text">The browser decodes the whole file in memory. Long recordings may exceed the device’s memory. Codec support depends on the browser.</span></li>
</ul>

## Rebuild the portable mixer

[downmix.wat](./downmix.wat) is the original WebAssembly text source; [downmix.wasm](./downmix.wasm) is the complete compiled module. From this folder, build with WABT 1.0.39:

```sh
npx --yes --package wabt@1.0.39 wat2wasm downmix.wat -o downmix.wasm
```

The module imports nothing. It exports two memory pages and `addChannel(count, weight)`. Clear the output samples at byte 0, put up to 16,384 float32 input samples at byte 65,536, then call once per channel with weight 1 / channel count. A host with another decoder can run the same mixer.
