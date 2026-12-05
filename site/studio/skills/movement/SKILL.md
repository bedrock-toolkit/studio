---
name: movement
description: Find body landmarks in sampled frames of a single-person video. Use to locate moments to review alongside the video, including frames where the detector misses the person.
compatibility: Requires a browser with WebAssembly, WebGL 2, workers, OffscreenCanvas, createImageBitmap, and a decoder for the supplied video.
license: See assets/LICENSE.txt for the bundled MediaPipe runtime and model.
metadata:
  version: "0.1.0"
---

# Look for body movement

Pick this brick when a recording shows one person and you want to inspect their posture at particular moments. Obtain permission to process the video. The tool reads the video locally.

## Run

Import `run` from `./skill.js` in a browser page. Pass `{type: "https://bedrock-toolkit.github.io/studio/studio/vocab#InterviewVideo", value: {blob: file, name: file.name}}`, where `file` is a local video File. Studio passes the signal for cancellation and an optional `onProgress(fraction, message)` callback. A null fraction means work is in progress with no measured total.

The first run loads about 15 MB of application assets from the Studio site. Inference uses Google's worker-local WebAssembly runtime. Browser video timestamps are seconds from the start. The adapter samples the middle of evenly spaced time windows, up to 12 pictures per clip, and checks each independently. Frame times identify the requested playback positions. A positive detection returns 33 body landmarks in Google's published order, including their estimated visibility. Horizontal and vertical positions are relative to the image, with the origin at its top left. An empty landmarks list means the model did not find a pose at that time. A caller should keep missed frames and open the source before interpreting a change.

The return value is the payload of `https://bedrock-toolkit.github.io/studio/studio/vocab#PoseTrack`. It includes `frames` with `time` and `landmarks`, `sampled`, `detected`, `summary`, the runtime and model versions, and the sampling rule. A zero-detection clip still returns a complete result.

## Methodology

<ul about="https://bedrock-toolkit.github.io/studio/studio/skills/movement/" typeof="schema:SoftwareApplication" prefix="schema: https://schema.org/ dct: http://purl.org/dc/terms/ studio: https://bedrock-toolkit.github.io/studio/studio/vocab#">
<li id="author" data-kind="Author" property="dct:creator">Google built MediaPipe and the BlazePose model. Bedrock built this browser adapter.</li>
<li id="use" data-kind="Use" property="schema:applicationSubCategory">Find the position of one person’s body in a picture and revisit that moment in the video.</li>
<li id="evidence" data-kind="Evidence" property="dct:description">Google’s Lite model averaged 87% detected joints on its 1,400-picture evaluation. A joint counted as correct within a distance equal to 20% of torso diameter. This was an image benchmark. Interview accuracy is unmeasured. <a rel="dct:source" href="https://storage.googleapis.com/mediapipe-assets/Model%20Card%20BlazePose%20GHUM%203D.pdf">Model card, pages 5–6</a>.</li>
<li id="limit" data-kind="Limit" property="studio:limitation">A close-up, a hidden arm, or two people in the frame can produce missing points or wrong guesses. Sparse samples can miss a whole gesture. These points cannot tell you what anyone felt or intended. <a rel="dct:source" href="https://arxiv.org/abs/2006.10204">BlazePose method paper</a>.</li>
<li id="implementation" data-kind="Implementation" property="dct:description">MediaPipe Tasks Vision 0.10.21 runs the Lite v1 model on the CPU. Twelve snapshots at most. Each check starts fresh and considers one pose. <a rel="dct:source" href="https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker">Google Pose Landmarker guide</a>.</li>
</ul>

## Check the files

[Asset origins and verification](PACKAGE.md).
