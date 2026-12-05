# The workbench and its bricks

This record describes the workbench before the shared canvas. [Current research board](research-board.md)

**Review interview** opens a workspace attached to one source. The recording plays alongside the available transcript, measurements and annotations. Close it to return to the same bricks. Click a processing brick to see its title, the exact tool, a **Methodology** disclosure and what the tool produced. Method cards identify the implementation, evidence and known limitations. [Open the research board](https://bedrock-toolkit.github.io/studio/studio/board.html)

## Try it on the station interview

1. Open **Review interview** before running anything. Click a caption to seek the supplied recording. Use **Make a copy** to make a second view showing only the transcript.
2. On the workbench, enable **Check** on **Split speaker turns** and choose **Run kit**. Inspect the turns, approve the result and continue. A completed step keeps its result. A rerun creates another version.
3. Drop **Code passages** on **Split speaker turns**. Choose **Run kit**, select words, add a code and finish coding. The code refers to those words in that version of the turns.
4. Under **Available layers**, expand the original video and add **Take still frames**. It uses the same video even though the transcript has already been coded. A supporting file added in **Study book** stays with that interview. Adding a slide deck leaves existing results intact.
5. Refresh after **Saved on this device** appears. Open a finished brick to inspect its result. **Study book → Export study ZIP** makes a portable copy. A local study can be cleared from the same brick after confirmation.

## Where each interaction lives

| Researcher’s task | Place |
| --- | --- |
| Connect a method | Drop it from the shelf onto compatible material or use its input control. |
| Disconnect a method | Use the × on its wire. The control appears on hover or keyboard focus and is available directly on touch screens. |
| Organize phases | Choose **Add section** on the workbench. Drag a brick into it or use its move control. Moving it keeps the input and results. |
| Stop for a human check | Use the **Check** switch on the processing brick. The decision records the particular output reviewed. |
| Work on another interview | Open **Study book**. Copy a kit’s wiring and views, then choose the next interview’s own material. |
| Compare results or export them | Open **Compare results**. A file export makes a copy of work already kept by Studio. |
| Review findings across interviews | Open **Study findings** and follow a note or accepted code to its evidence. |

## Building a different review screen

A skill returns typed data. The Studio catalog can also name an interface module for a view brick. The host resolves the brick’s input and gathers layers tied to that source. The interview-review module then draws the selected panels using Studio’s shared renderers. Opening the view does not run any processing skills. [Catalog](../site/studio/catalog.json) · [Interview view module](../site/studio/interfaces/interview-review.js) · [Typed renderers](../site/studio/views.js)

Choose **Make a view brick** on the shelf to select a source, choose panels and give the view a name. The editor can import and export a small JSON definition. For example, this view shows a video, its transcript and measured pitch, with a place to keep notes.

```json
{
  "format": "brickbox.view/1",
  "name": "Listen with the transcript",
  "panels": ["InterviewVideo", "InterviewTranscript", "PitchTrack"],
  "notes": true
}
```

A definition uses the available Studio components. To introduce a new visual interaction, a developer supplies a Studio interface module through the catalog. Study archives contain data and display choices. Each interview retains its own view definitions and input connections. [View definition and editor](../site/studio/workspace-bricks.js)

## Sources, revisions and human decisions

Original media, revised transcripts, speaker labels, codes and suggestions have distinct identities. Correcting a transcript adds a revision. Earlier results still identify the source version used to produce them. Human speaker labels refer to individual turns. They can support a researcher’s own attribution without claiming the software recognized a voice. [Readable file layout, selectors and provenance](portable-layers.md)

The **Research goal** brick keeps drafts and approved versions. A request to an external coding agent contains the selected passages and the approved goal version. A researcher downloads the request, supplies it to their chosen agent, and imports the reply. Accept, edit or reject each suggestion. Only accepted codes appear in findings. The browser does not call an AI provider. [Proposal skill](../site/studio/skills/propose-codes/SKILL.md) · [Review skill](../site/studio/skills/review-codes/SKILL.md)

## Verification and limits

- Chromium 156 at 1440px and 390px opened the board first, opened and copied a view brick, displayed methodology above results, ran the kit, and restored its results and copied view after refresh. A visual review and axe WCAG A/AA scan covered the board, review and inspector at both widths. These checks found no horizontal overflow or automated accessibility violations. [Browser test](../tests/studio-workspace-bricks.py) · [Desktop board](review/layers-workbench-desktop.webp) · [Phone board](review/layers-workbench-phone.webp) · [Desktop review](review/layers-review-desktop.webp) · [Phone review](review/layers-review-phone.webp) · [Desktop inspector](review/layers-brick-desktop.webp) · [Phone inspector](review/layers-brick-phone.webp)
- Browser checks exercised section moves, wire removal with mouse, keyboard and touch, check-and-resume with a real Whisper output, handwritten codes, synchronized source navigation and independently reviewed agent suggestions. Agent coding was checked with fixture replies. [Connections](../tests/studio-connections.py) · [Sections](../tests/studio-sections.py) · [Checkpoints](../tests/studio-checkpoints.py) · [Coding layers](../tests/studio-layered-coding.py) · [Agent handoff](../tests/studio-agent-coding.py)
- Storage checks covered reload, conflict between tabs, simulated quota exhaustion, confirmed deletion and ZIP reopening. A supporting document survived byte-for-byte, and attaching it preserved previous results. Three exported QDPX fixtures passed the REFI schema. [Automatic local saves](../tests/local-study.py) · [Supporting files and revisions](../tests/supporting-materials.py) · [Exchange format](../tests/studio-qdpx.py)
- Local storage belongs to this browser profile and device. An export is needed to move the study or keep a separate backup. Real hardware storage exhaustion, physical phones, screen-reader use, Safari, Firefox, native NVivo import and usability with researchers remain unverified. The synthetic interview cannot establish the accuracy of a method on a research population.
