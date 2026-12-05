# Reviewing a study in Brickbox Studio

This record describes the earlier tab-based experiment. The current Studio opens views from bricks and saves work automatically. [Current workbench](layer-workbench.md)

Can a researcher tell what happened in each interview, check a result before using it, and take a finding back to the original words? Studio offers three views of the same study. [Build a kit](https://bedrock-toolkit.github.io/studio/studio/#build) · [Review an interview](https://bedrock-toolkit.github.io/studio/studio/#review) · [See study findings](https://bedrock-toolkit.github.io/studio/studio/#findings)

## Walk through the station interview

1. Open **Review interview**. Select the participant’s line about platform four. Playback moves to 2.285 seconds. Start typing a note there and keep it. Open **Study findings** and follow the note back to the recording.
2. Open **Build kit** and choose **Run kit**. The first brick splits the supplied transcript into turns. The second flags questions. The source card identifies the supplied transcript before either brick runs. Open a completed brick to inspect its output and expand **How it works** for evidence and limitations.
3. Drop **Code passages** onto the finished **Split speaker turns** brick. The shelf button offers the same connection by keyboard or touch. Choose **Run kit**, select the participant’s words, give them a code and add a memo. Finish coding to continue. Add another label to the same passage if more than one idea applies.
4. Choose **Add interview**. Copy the first interview’s setup and provide different material. Add, disconnect or omit steps as the interview requires. Open **Study details** to compare interviews by method, record the study question and guide, and save the study.

## Interaction decisions

The header carries the product name. The workbench gets the first screen and a single main run control. Shelf families group related jobs by name, colour and symbol. Drag a brick onto a compatible output to connect it. Drop it on empty paper to leave it disconnected. Open a brick to change its input, disconnect it or put it in a named workbench section. A visual section groups bricks without changing what they use.

A normal run skips completed steps. **Check before continuing** pauses on a specific version of a result. Whisper drafts request a check by default. Opening the brick shows the same result component used in the review screen. Approving continues the work. Rejecting invalidates that result and dependent outputs. Studio retains the decision against the output identifier and time. A researcher can bring in a corrected transcript and reconnect the next step. A rerun creates a new result and requires its own check.

The overview and the coding sheet have different jobs. The overview keeps a transcript, pitch and stills aligned with the recording and lets the researcher keep observations. The coding sheet anchors a label and optional memo to an exact text selection. Both contribute to **Study findings**. Interview and code filters preserve access to the supporting material.

Each interview owns its inputs, connections, settings, review decisions and outputs. A copied kit starts fresh on the next interview. An unavailable input remains visible as a missing connection. Supplied captions can be explicitly associated with their recording. Untimed words stay readable. The viewer does not estimate timings for them.

## The interface belongs to Studio

The catalog declares the meaning of each input and output with an IRI. Bricks return values through the shared JavaScript runner. Studio selects the platform component for that result type. A click on a pitch brick and the pitch layer in interview review use the same chart. Unknown result types get a readable summary. A new measurement can use the existing viewer by returning its documented type and payload. For a new kind of value, register its IRI and payload checks in the runner. Add a dedicated Studio component when researchers need more than the fallback summary. [Renderer registry](../site/studio/views.js) · [Typed runner](../site/studio/engine.js) · [Catalog](../site/studio/catalog.json)

**Review interview** is also a callable brick. Its result lists the evidence available for one source at run time, with stable references. The live review tab follows current results. The **Code passages**, **Export CSV** and **Export JSON-LD** adapters accept plain input and options and can run without rendering a page. An agent can invoke them without emulating a text selection. A REST service and MCP server remain future integrations. [Review brick](../site/studio/skills/review/SKILL.md) · [Coding brick and example](../site/studio/skills/code-passages/SKILL.md)

## Take the data with you

| File | Contents and use |
| --- | --- |
| Study ZIP | Save and reopen the complete study. Extract it with a standard ZIP reader. The UTF-8 `study.json` contains the plan, interviews, graph, options, artifact identities, results and review decisions. Named attachments hold recording bytes and binary values such as mono Float32 little-endian samples. The manifest references each attachment. Keep this archive if you need to reproduce a finding. |
| Coded passages JSON-LD | Web Annotation bodies hold the tag and memo. A quote selector keeps the exact words plus surrounding context. A position selector keeps Unicode code-point offsets in the identified version of a turn. Media times describe the turn, whenever supplied. |
| Coded passages CSV | Carries one row per annotation with the code, memo, quote and source fields. An empty set includes the headings. Spreadsheet-sensitive text receives a protective apostrophe. |
| Study findings JSON-LD | Downloads the visible codes and notes across the selected interviews. Interview membership stays explicit. A timed review note points to a media fragment. An untimed note refers to its source. |
| REFI-QDA Project (.qdpx) | From a coding result, export the complete source turns, code labels, memos and text selections in the qualitative analysis exchange format. [Format and validation](refi-export.md) |
| ELAN EAF | Exports turns, questions and quotes with actual time bounds. The source media can be linked in ELAN. [Format and validation](elan-export.md) |

The study stays in browser memory until saved. The archive can contain identifying text and the full recording. It is an ordinary, unencrypted ZIP, so choose where to keep it. Large recordings and long sessions are limited by browser memory. [Study reader and writer](../site/studio/study.js) · [W3C Web Annotation](https://www.w3.org/TR/annotation-model/)

## Verification and limits

- Ran the real English Whisper model. The pipeline paused at the draft, retained the approval or rejection against its exact output, and resumed downstream work after approval. Reopening a saved pending check still required a decision.
- Dragged from the shelf to the source, to another brick and to an empty area. Rejected incompatible drops and cycles. Disconnected and reconnected using the keyboard. Checked that reconnecting invalidated derived results and preserved unrelated work.
- Compared Praat and the YIN-based estimator on the same extracted sound. Verified matching axes in comparison and synchronized playback in review. Selecting the second supplied cue moved playback to 2.285 seconds. Checked note timing, missing measurements, unknown result types and untimed text.
- Used the coding sheet and both export bricks. Checked selection after an emoji and a line break, two codes on one passage, exact text on reopen, a stale source, and an empty collection. Read CSV with Python’s standard parser and expanded a JSON-LD fixture with the W3C context.
- Validated three exported REFI-QDA projects against the official version 1.0 schema. An independent reader opened the fixture containing three source turns, two codes and four selections. Opening the file in desktop NVivo remains unverified.
- Copied a kit to another interview, including its connections and review flags. Opened the saved ZIP with Python’s standard library. Reopened it in Studio and verified artifacts, samples, approvals and notes. A malformed import left the current study intact.
- Reviewed the interface in Chromium 156 at desktop and 390px phone widths, and checked a 320px layout. The page fit its viewport. Keyboard tab navigation, visible focus, touch target size, validation states and automated WCAG A/AA checks were exercised. Axe reported zero violations on build, review, findings and expanded study details at desktop and phone widths.

[Desktop workbench](review/study-build-desktop.webp) · [Phone workbench](review/study-build-phone.webp) · [Desktop review](review/study-review-desktop.webp) · [Phone review](review/study-review-phone.webp) · [Desktop findings](review/study-findings-desktop.webp) · [Phone findings](review/study-findings-phone.webp)

These checks use synthetic material and a local browser. Physical touch devices, screen-reader speech, Safari, Firefox, long-session performance and researcher usability are unverified. A useful next test is to give a researcher two interviews with different starting material and ask them to show which transcript they checked and where one coded finding came from.

### Repeat the checks

Use a recent Node, Python Playwright and Chromium. Run from the repository root.

```sh
python tests/studio-browser.py
python tests/studio-checkpoints.py
python tests/studio-connections.py
python tests/studio-views.py
python tests/studio-coding-ui.py
node tests/studio-coding.mjs
python tests/studio-study.py
python tests/studio-findings.py
python tests/studio-media.py
python tests/studio-qdpx.py
```
