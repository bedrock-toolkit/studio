---
name: select-frames
description: Keep the video frames a researcher chooses, with their times and the transcript or pitch track used to find them.
metadata:
  version: "0.1.0"
  input: "https://bedrock-toolkit.github.io/studio/studio/vocab#InterviewVideo"
  output: "https://bedrock-toolkit.github.io/studio/studio/vocab#VideoFrames"
---

# Choose frames

Pause a video and keep up to 24 frames. Each picture retains its full timestamp and the identity of the source recording. When a transcript or pitch track helps locate a picture, its saved version stays attached to the selection.

**Next pitch change** seeks to the later of two adjacent measured points when their frequencies differ by at least three semitones (a ratio of at least 2 raised to the power 3/12). Both readings must be voiced and at most 1.5 reported sampling intervals apart. Missing estimates break the sequence. The control appears only when a track reports its sampling interval and contains a qualifying change. It advances from the playhead and wraps to the first change. Keeping a frame remains a separate choice.

## Methodology

<ul prefix="dct: http://purl.org/dc/terms/ studio: https://bedrock-toolkit.github.io/studio/studio/vocab#" about="#select-frames">
<li data-kind="Author" property="dct:creator">The researcher chooses the moments. Brickbox saves the pictures and links to the evidence used.</li>
<li data-kind="Use" property="dct:description">Keep a visual example of an event and return to the recording to check its context.</li>
<li data-kind="Evidence" property="studio:evidence">The browser can report the presentation time for a displayed video frame. <a rel="dct:source" href="https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback">Read the browser timing reference.</a></li>
<li data-kind="Limit" property="studio:limitation">A chosen picture shows one moment. Choosing it does not establish how often an event happened or what a participant felt. Playback time on a browser without displayed-frame timing can differ from the frame’s presentation time.</li>
<li data-kind="Limit" property="studio:limitation">A jump in estimated pitch can reflect a different speaker, overlapping speech or an estimator error. The three-semitone shortcut can miss gradual changes. Listen to the surrounding recording before interpreting a change.</li>
<li data-kind="Implementation" property="dct:description">The picker captures local PNG pixels. Stored selections retain those pixels when the study is reopened, exported or shared.</li>
</ul>

## Invoke

Call the shared runner as `runSkill("select-frames", video, {options, artifacts})`. Supply a name, the canonical recordingId, a frames array of {time, url}, and usedIds listing the canonical identifiers of any transcript, speaker-turn or pitch layers consulted. An individual frame may also carry requestedTime, timeBasis (presentation or playback) and its own usedIds. Supply the cited artifacts and their derivation chain in artifacts. Time is in seconds. Pictures must be PNG data URLs with a combined encoded length of at most 12 MiB.

The result is a VideoFrames collection. Its generating activity identifies the source video, skill and cited layers. Editing creates another version. A deliberate rerun uses the saved pixels and times. The picker supplies new frames only when the researcher chooses them.

## Verification

In Chromium 156, seeking to 2.285 seconds in the station interview produced a frame with a presentation time of 2.25 seconds. Both times survived ZIP export and import with identical PNG pixels. Tests also cover a pitch track that was rerun after selection, rejecting a transcript from another recording, and keeping the last saved version after a canceled or invalid edit. [Storage and provenance checks](https://github.com/bedrock-toolkit/studio/blob/main/tests/studio-frame-selection.py)
