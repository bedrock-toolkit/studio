---
name: caption-file
description: Make a timed transcript file from existing words and cue times.
metadata:
  author: Brickbox
  version: "1.0.0"
---

# Make a timed transcript file

This brick saves a transcript as a WebVTT caption file. Each passage needs text and a start and end time in seconds. The input may include a speaker name. Studio writes the returned segments with millisecond timestamps and escapes the spoken text.

## Methodology

<ul prefix="schema: https://schema.org/">
  <li data-kind="Author" property="schema:text">Brickbox maintains the caption writer.</li>
  <li data-kind="Use" property="schema:text">Use this brick to play words from a timed interview alongside its recording.</li>
  <li data-kind="Evidence" property="schema:text">The <a href="https://www.w3.org/TR/webvtt1/">WebVTT specification</a> defines caption cues. The Studio file test checks that start and end times survive conversion to the millisecond.</li>
  <li data-kind="Limit" property="schema:text">Each passage must last for at least one millisecond after rounding. The brick cannot estimate when someone spoke or identify speakers.</li>
  <li data-kind="Implementation" property="schema:text">The JavaScript writer preserves the supplied timing, words and speaker labels. It escapes caption text when writing the file.</li>
</ul>
