# Building an interview kit in Brickbox Studio

This record describes the first nine-brick workbench. The [study workspace experiment](study-workbench.md) covers the subsequent release, including review checkpoints, multi-interview projects, coding and portable study files.

Can a researcher start with a recording, choose a method and check what it found against the original material? The workbench runs nine bricks locally. To try the shortest path, open Studio and choose **Run kit**. Review the two questions from the fictional station interview, then choose **Open source recording** to hear how one was asked. [Open the research board](https://bedrock-toolkit.github.io/studio/studio/board.html)

## What the researcher sees

The workbench starts with material and two connected bricks. One splits the supplied captions into turns. The other finds questions to read in context. This first run uses a small recording and no model download. Change the starting material to use a local recording, plain text, WebVTT captions or pasted words. Refreshing clears the session. Timed text results can be downloaded for ELAN, and each result has downloadable provenance. [Sample and caption credits](../site/studio/samples/README.md) · [ELAN export and checks](elan-export.md)

The shelf names jobs in everyday language. A researcher can select a result as the starting point for another brick. If a method needs an intermediate step, Studio shows the proposed connection before adding it. For example, pitch needs sound, so the path from a video includes **Take out the sound**. Add both pitch bricks to that same sound and the results can be compared on matching axes. The workbench runs branches in order to limit peak memory.

A line shows where each brick gets its material. Fill and a status label show measured progress. An unmeasured phase has its own moving indicator. A brick that needs attention moves briefly, pauses and repeats. State labels, visible focus, and reduced-motion styling keep the same information available without animation.

## What runs

| Job | Implementation | What a result can tell you |
| --- | --- | --- |
| [Take out the sound](../site/studio/skills/audio/SKILL.md) | Browser audio decoder and a WebAssembly mixer | Produces mono 16 kHz samples. Mixing drops distinctions between channels. |
| [Transcribe speech](../site/studio/skills/transcribe/SKILL.md) | Single-thread whisper.cpp with OpenAI’s quantized tiny.en | Draft English words with approximate times. Check names and wording against the source. |
| [Split speaker turns](../site/studio/skills/turns/SKILL.md) | Brickbox C/WebAssembly parser | Preserves supplied labels and times. Unknown speakers stay unknown. |
| [Review questions](../site/studio/skills/questions/SKILL.md) | Brickbox C/WebAssembly wording rules | Flags English questions and phrases for human review. A flag alone cannot establish interviewer bias. |
| [Keep a quote](../site/studio/skills/quotes/SKILL.md) | Brickbox C/WebAssembly selector | Keeps the selected words, speaker and available time bounds. |
| [Trace the pitch](../site/studio/skills/pitch/SKILL.md) | Praat C++/WebAssembly | Estimates fundamental frequency when it detects voicing. |
| [Compare pitch with YIN](../site/studio/skills/yin/SKILL.md) | Small C/WebAssembly estimator using YIN’s difference function | Offers a second estimate on the same samples. It implements a subset of the published algorithm. |
| [Take still frames](../site/studio/skills/frames/SKILL.md) | FFmpeg C/WebAssembly | Extracts three pictures and their source times. These samples can miss important moments. |
| [Track movement](../site/studio/skills/movement/SKILL.md) | Google MediaPipe Pose Landmarker Lite | Samples up to twelve video frames and reports visible body landmarks. Inferring emotion or intent is outside the method’s scope. |

The browser asks before loading the larger tools. The English transcription engine and model total about 37 MB, Praat 5.7 MB, FFmpeg 10.4 MB and MediaPipe 15.6 MB. The files are served from the same origin. Execution uses local workers, with browser decoding and graphics support where needed. Studio accepts exported meeting recordings that its decoders can read. Connecting a Teams account is outside this experiment.

## Use the same brick from code

Each package pairs a SKILL.md file with a JavaScript adapter and its executable assets. The frontmatter identifies the skill for an agent. The methodology bullets carry RDFa properties and source links. Open a brick’s **How it works** section to inspect authorship, use, evidence, limitations and implementation. An upstream paper and a local fixture answer different questions. [Agent Skills specification](https://agentskills.io/specification) · [Catalog](../site/studio/catalog.json)

The catalog declares each input and output as a linked-data class. An interview video is a kind of recording, so either can feed sound extraction. A question reviewer needs speaker turns. Handing it a transcript or a pitch track fails before running the adapter. The runner also checks the payload against the class. These checks cover known formats. A researcher still decides whether the method suits the study. [Vocabulary](../site/studio/vocab/index.html) · [Runner](../site/studio/engine.js)

This example runs from a browser module on the Studio page. A programmatic caller can use the same runner without constructing the visual workbench.

```js
const { fromText } = await import("./source.js");
const { runSkill } = await import("./engine.js");

const interview = fromText("Researcher: How did you find the platform?\nTraveller: I checked the board.");
const turns = await runSkill("turns", interview);
const review = await runSkill("questions", turns);
console.log(review.value.questions, review.provenance);
```

The runner accepts an AbortSignal, a progress callback and method options. Every output identifies its input, skill, version, settings and run times in PROV-O JSON-LD. The Studio download follows the result back through the kit to the source. A downloaded provenance record identifies the run and its inputs. Keep the original material separately to reproduce it. The text adapters also run in Node. Browser media skills depend on host facilities such as Web Audio, workers or WebGL 2. A REST service, MCP server and autonomous agent workflow have yet to be tested.

## What we checked

The reproducible example is a 12.6-second illustrated video with two synthetic voices and four hand-timed turns. The following observations came from Chromium 156 on Linux, using the GitHub Pages project path and the bundled binaries.

| Check | Observation |
| --- | --- |
| English transcription | Four timestamped segments. Whisper heard “it set platform 4” where the supplied words were “It said platform four.” It returned no speaker identities. [Transcription evaluation](../site/studio/skills/transcribe/EVALUATION.md) |
| Text pipeline | Four turns, two question notes. The selected participant quote retained the original wording and its interval from 2.285 to 5.750 seconds. Its source link reopened the video at 2.285 seconds. |
| Audio and tool comparison | Extracted 201,272 mono samples. Praat marked 329 of 626 points voiced. The YIN-based estimator marked 131 of 314. Sampling intervals differ. On a clean 200 Hz tone the latter returned 200.06 Hz and on silent windows it returned no pitch. The counts measure outputs on this fixture, not accuracy. |
| Stills and landmarks | FFmpeg returned three distinct 480 × 270 images at 0.007, 6.340 and 10.757 seconds. MediaPipe found no people in the twelve station illustrations. A separate person fixture produced 33 landmarks in each of two frames. [Pose fixtures](../site/studio/skills/movement/PACKAGE.md) |
| Connections and failures | Rejected incompatible material and malformed times. Tested cancellation and retry, invalidation of downstream results, an unreadable media file, zero detections, and missing time bounds. Replacing the source clears the old graph. |
| Exports and privacy | An exported provenance graph linked the quote back through its sources. Four EAF 3.0 fixtures passed the official schema and an independent reader. The text, media and model paths issued same-origin or local reads. No media upload or remote execution service was involved. |
| Interface | Reviewed the starter and results at 1440 × 960 and 390 × 844. Both widths fit without horizontal scrolling. At 390 px every visible starter action was reachable by Tab and measured at least 44 × 44 px. An invalid paste kept its text and displayed an error. A transcript with no matching questions produced a readable empty state. Axe-core found zero WCAG A/AA violations on both initial and results screens and on the desktop comparison. |

[Desktop starter](review/studio-initial-desktop.webp) · [Desktop result](review/studio-result-desktop.webp) · [Phone starter](review/studio-initial-mobile.webp) · [Phone result](review/studio-result-mobile.webp) · [Pitch comparison](review/studio-pitch.webp)

Run the site locally with `python3 -m http.server 3000 --directory site`. Open <http://localhost:3000/studio/>. With Python Playwright, Chromium and a recent Node installed, run the checks from the repository root.

```sh
python tests/studio-browser.py
python tests/studio-media.py
node site/studio/skills/turns/check.mjs
node site/studio/skills/questions/check.mjs
node site/studio/skills/quotes/check.mjs
```

A separate packaging trial ran spaCy 3.4.0’s English Matcher locally. Its Pyodide 0.21 runtime needed a compatibility change for the page’s script policy. One three-token rule required 30 Python wheels and nearly 30 MB of runtime files. Studio ships the small, inspectable question rules. The spaCy trial established that a Python tool can be packaged, without establishing a benefit for this task. [Community port](https://github.com/SyedAhkam/spacy-wasm/tree/297e086c292aa4b9a2bcf1bcb71b81725ffba029)

Physical phones, Safari, Firefox, long interviews, and researcher usability have not been evaluated. These fixtures establish that the components connect and run. They supply no accuracy benchmark for participant interviews. A useful next discovery test is to ask a researcher to build a two-method kit with a short recording, compare the outputs and locate the original moment behind a result.
