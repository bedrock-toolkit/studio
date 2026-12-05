---
name: pitch
description: Measure the estimated pitch of a sound track over time. Use this brick when a researcher wants to inspect rises and falls in a voice.
compatibility: Runs locally in a modern browser with WebAssembly, module workers and gzip decompression.
metadata:
  version: "0.1.0"
  input: "https://bedrock-toolkit.github.io/studio/studio/vocab#AudioSamples"
  output: "https://bedrock-toolkit.github.io/studio/studio/vocab#PitchTrack"
---

# Trace the pitch

Use the **Take out the sound** brick first. Listen to the recording while looking at the curve. A point gives a time in seconds and a pitch estimate in hertz. An empty point means Praat did not find a voiced period at that time.

## Run

Import `run` from [skill.js](./skill.js) in a browser. Supply an artifact with the exact input IRI above as `type` and `value: {samples, sampleRate}`. The samples must be one `Float32Array` channel (normalized from −1 to 1). The integer sample rate is in hertz. Read `points: [{time, hz}]` on the returned value. Unvoiced points have `hz: null`. A caller may pass `{signal, onProgress}` as the second argument. Cancel the signal to release the worker. Studio’s shared runner attaches the source and method versions to the result.

The fixed settings are a 20 ms step, 50 Hz floor and 800 Hz ceiling. Other parameters are in the [worker](./worker.js). The adapter converts input to mono PCM16 and clamps samples outside the normalized range. It accepts at least 0.1 seconds and at most 16 million samples, at 2–192 kHz. A background worker loads the saved build when you run this brick.

## Methodology

<ul prefix="schema: https://schema.org/ dct: http://purl.org/dc/terms/ bed: https://bedrock-toolkit.github.io/studio/studio/vocab#" about="https://bedrock-toolkit.github.io/studio/studio/skills/pitch/" typeof="schema:SoftwareApplication">
<li id="author" data-kind="Author" property="dct:creator">Paul Boersma and David Weenink made <a href="https://praat.org/">Praat</a>. Brickbox supplies the input, settings and results view.</li>
<li id="use" data-kind="Use" property="dct:description">Look for rises and falls in the pitch of one clear voice. Listen at the same time to check what the curve follows.</li>
<li id="evidence-1" data-kind="Evidence" property="dct:description">Boersma tested an earlier autocorrelation method on periodic signals with noise and jitter. <a property="dct:references" href="https://uvafon.hum.uva.nl/archive/1993/Proc17Boersma.pdf">Read the 1993 paper.</a></li>
<li id="evidence-2" data-kind="Evidence" property="dct:description">This brick uses Praat’s newer filtered autocorrelation method. It filters the sound before finding a repeating period. <a property="dct:references" href="https://praat.org/manual/pitch_analysis_by_filtered_autocorrelation.html">Praat’s method and settings.</a></li>
<li id="limit" data-kind="Limit" property="bed:limitation">Two people speaking together, background noise and irregular voices can give gaps or the wrong pitch. Pitch alone cannot tell you what someone felt or meant.</li>
<li id="implementation" data-kind="Implementation" property="dct:description">Praat 6.4.62 runs locally as WebAssembly. <a property="dct:source" href="./engine/SOURCE.md">Engine source and licence.</a></li>
</ul>

## Verification

Run [the browser fixtures](https://github.com/bedrock-toolkit/studio/blob/main/tests/studio-media.py) with Python Playwright. On 5 December 2026 in Chromium 156, a 200 Hz, 16 kHz sampled tone followed by silence yielded 200 Hz in the steady middle of the tone and null in the silent section. The 12.588-second station fixture produced 626 pitch estimates with 329 voiced frames. Cancellation stopped a worker. These checks cover known signals and package execution. They do not measure error rates on natural interview speech.
