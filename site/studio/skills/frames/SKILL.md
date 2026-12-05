---
name: frames
description: Take still pictures from an interview video. Use this brick when someone wants a quick way to find moments in the recording.
compatibility: Runs locally in a modern browser with WebAssembly, module workers and gzip decompression.
metadata:
  version: "0.1.0"
  input: "https://bedrock-toolkit.github.io/studio/studio/vocab#InterviewVideo"
  output: "https://bedrock-toolkit.github.io/studio/studio/vocab#VideoFrames"
---

# Take still frames

With the default setting, choose a video to see up to three pictures: its first frame, a frame at or after halfway through, and one at or after 85% of its length. The time shown is the chosen frame’s actual presentation time. Open the source video around a frame to see what happened before and after.

## Run

Import `run` from [skill.js](./skill.js) in a browser. Pass an artifact with the exact input IRI above as `type` and `value: {blob, duration}`. The Blob contains a video of up to 128 MiB. The duration is the finite positive number of seconds on the source timeline. The skill returns `frames: [{time, url}]` with time in seconds and an in-memory PNG data URL. Choose 1–12 pictures in the brick settings. Other counts sample at regular intervals starting at the first frame. A caller may pass `{signal, onProgress, options: {frameCount}}` as the second argument. Abort the signal to release the worker. Studio’s shared runner attaches the source and method versions to the result.

## Methodology

<ul prefix="schema: https://schema.org/ dct: http://purl.org/dc/terms/ bed: https://bedrock-toolkit.github.io/studio/studio/vocab#" about="https://bedrock-toolkit.github.io/studio/studio/skills/frames/" typeof="schema:SoftwareApplication">
<li id="author" data-kind="Author" property="dct:creator">The FFmpeg developers made the video tool. Brickbox chose the default sampling times and display size.</li>
<li id="use" data-kind="Use" property="dct:description">Use the pictures as bookmarks in a recording. The timestamps take you back to the full scene.</li>
<li id="evidence-1" data-kind="Evidence" property="dct:description">The FFmpeg manual documents selecting frames by their presentation time. <a property="dct:references" href="https://ffmpeg.org/ffmpeg-filters.html#select_002c-aselect">Read how frame selection works.</a></li>
<li id="limit" data-kind="Limit" property="bed:limitation">A brief gesture may happen between pictures. These time-based samples do not find important events, explain body language or show how a person felt. Very short videos may yield fewer pictures.</li>
<li id="implementation" data-kind="Implementation" property="dct:description">FFmpeg 5.1.4 runs locally as WebAssembly in its own worker. Pictures fit inside 480 × 360 pixels. <a property="dct:source" href="./engine/SOURCE.md">Engine source and licence.</a></li>
</ul>

## Verification

Run [the browser fixtures](https://github.com/bedrock-toolkit/studio/blob/main/tests/studio-media.py) with Python Playwright. On 5 December 2026 in Chromium 156, the 12.588-second, 12 fps VP9 station video produced three distinct, readable 480 × 270 PNGs at 0.007, 6.340 and 10.757 seconds. A malformed video produced a readable error. This checks decoding, selection and timestamp handling for this clip. It does not evaluate whether a particular picture is useful evidence in a study.
