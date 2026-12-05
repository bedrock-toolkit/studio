---
name: yin
description: Estimate the pitch of one voice using a small YIN-based difference estimator. Use to compare another pitch track on the same mono audio.
compatibility: Browser with local module workers and WebAssembly.
metadata:
  version: "0.1.0"
---

# Try another pitch tool

Pass the same sound used by the Praat brick. An agent in a browser can import `run` from `./skill.js` and call `await run({value:{samples, sampleRate}}, {signal, onProgress})`. Input is a Float32Array of mono samples and an integer sample rate in Hz. The class is <https://bedrock-toolkit.github.io/studio/studio/vocab#AudioSamples>. The returned <https://bedrock-toolkit.github.io/studio/studio/vocab#PitchTrack> payload contains `points: [{time, hz}]`. Time is seconds from the start. A null pitch means the detector found no qualifying period in that window.

## Methodology

<ul about="https://bedrock-toolkit.github.io/studio/studio/skills/yin/" typeof="schema:SoftwareApplication" prefix="schema: https://schema.org/ dct: http://purl.org/dc/terms/ studio: https://bedrock-toolkit.github.io/studio/studio/vocab#">
<li id="authors" data-kind="Author" property="dct:creator">Alain de Cheveigné and Hideki Kawahara developed YIN. Brickbox implements a small estimator based on their difference function.</li>
<li id="use" data-kind="Use" property="dct:description">Look for changes in the pitch of a single voice. Compare the same stretch of sound with Praat.</li>
<li id="evidence" data-kind="Evidence" property="dct:description">The authors evaluated YIN against speech recorded with a laryngograph. They reported about three times fewer errors than their best comparison method on that dataset. Their result applies to their evaluated algorithm. <a rel="dct:source" href="https://doi.org/10.1121/1.1458024">Read the original 2002 study.</a></li>
<li id="limit" data-kind="Limit" property="studio:limitation">Two voices, noise and irregular speech can make the estimate jump or disappear. Differences between tools need a listener’s judgment. Neither curve measures emotion.</li>
<li id="implementation" data-kind="Implementation" property="dct:description">This experiment averages samples before measuring a normalized difference in small windows, seeks a trough below 0.1, and refines its location with a parabola. It reports 50–800 Hz every 40 ms and omits YIN’s later local search and other refinements. Interview accuracy has not been measured.</li>
</ul>

## Rebuild and verify

The worker calls a freestanding C kernel built with Zig 0.14.1’s Clang driver:

```sh
zig cc -target wasm32-freestanding -Oz -nostdlib -Wl,--no-entry -Wl,--strip-all -Wl,--export=measure -Wl,--export=frame_buffer -Wl,--export-memory period.c -o period.wasm
```

A two-second synthetic 200 Hz tone checks periodic input. Zeros check the low-energy branch. Both checks use this package’s actual binary and are recorded in the Studio experiment notes.
