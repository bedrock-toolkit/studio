# Brickbox discovery preview

**Discovery question.** Which research method did someone last leave unused because learning the tool, writing code or connecting its output took too much work? Would a reusable brick have changed that decision?

## What the visitor sees

The problem section follows a study across planning, recording and analysis. The landing page introduces bricks as tools people could try alone, combine and reuse. Comparing two transcripts against the same clip makes “best” specific to a recording and its language. Side-by-side transcription is a proposal. Visitors can already try two connected bricks on a written sample in the browser.

The hero arranges five front-facing method bricks in a straight stack. “Interview analysis” names the whole structure beneath it. The video feeds each brick on the left and results return on the right, so the stack can show a composition without implying five sequential operations. Each brick names an existing tool beneath its job. “Interview analysis example” identifies the proposed combination. The diagram respects reduced motion and can be stopped with Escape. A fifteen-second loop shows each method filling and sending its output when ready. Transcription takes longest in this illustration. The timings are illustrative. The same paths, directions and labels remain available without motion.

The technical field guide starts with the working speaker-turn method and follows its output into quote review. It shows a connection that would require more data, explains that a composition is itself a brick, and sketches coding, constant comparison and memo-writing as a possible starter for qualitative interviews in a grounded-theory study. It uses public-safe examples, a link to the public browser code and links to the relevant W3C specifications. The site uses locally hosted Bricolage Grotesque and DM Sans. [Field guide](../site/field-guide/) · [Display font license](../site/assets/display-license.txt) · [Body font license](../site/assets/body-license.txt)

## Tool examples in the diagram

These are possible connections. The browser kit processes bundled text locally. The product names describe specific jobs and do not imply endorsements or a popularity ranking.

| Job | Example |
| --- | --- |
| Record the interview | [Microsoft Teams meeting recording](https://support.microsoft.com/en-us/teams/meetings/start-stop-and-find-meeting-recordings-in-microsoft-teams) |
| Transcribe speech | [Whisper by OpenAI](https://github.com/openai/whisper) |
| Trace pitch for intonation | [Praat pitch analysis](https://praat.org/manual/how_to_choose_a_pitch_analysis_method.html) |
| Extract still frames | [FFmpeg](https://ffmpeg.org/ffmpeg.html) |
| Track body movement | [Google MediaPipe Pose Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker) |
| Find question wording for human review using custom phrase patterns | [spaCy rule-based matching](https://spacy.io/usage/rule-based-matching) |
| Review time-linked notes alongside audio or video | [ELAN](https://www.mpi.nl/tools/elan/docs/manual/Pref_Introduction.html) |

## What works today

The visitor can split one of two fictional transcripts into turns, keep a quote with its speaker and timestamp, return to its source, change the selection, switch samples, or reset. The code recognises the samples’ timestamp and speaker convention and attaches continuation lines. Running the split is the first meaningful action. Selecting a quote and finding it again tests whether the retained context is useful. Video analysis, external tool connections, automatic compatibility checks and saving custom bricks remain concept features. [Working kit](../site/preview/) · [Implementation](../site/preview/kit.js)

## Straight stack revision

Restored the compact brick faces, shallow top edges and paired studs from the earlier interview diagram. All five align along a common edge. A little space between bricks makes each input and return path visible. “Interview analysis” labels the composition below the stack. The flat closing illustration uses the same alignment. [Implementation](https://github.com/bedrock-toolkit/studio/commit/2eb5ace) · [Recorded animation](review/interview-flow.webp)

Reviewed desktop and mobile renders and checked the 15-second loop at 320, 390 and 1440 CSS pixels in Chromium. At 7.6 seconds, screenshots had finished and sent a result while transcription was half full. Verified this again in the second cycle, as well as rollover, keyboard pause and resume, and the static reduced-motion view. At 390 and 1440 pixels the landing, field guide and kit passed the existing keyboard, layout and contrast checks. How researchers interpret the stack at first glance still needs a participant test.

## Closing panel and accessibility review

The closing panel repeats the hero’s five method bricks as a flat drawing. Both illustrations use the same face colours, outline rule and method icons. The headline now introduces the product directly, and the supporting copy identifies its audience. “Try the kit” is the only filled action on the landing page. It opens the working two-step sample from either end of the page.

Checked [this revision](https://github.com/bedrock-toolkit/studio/commit/7290e8a) in Chromium at 390 × 844 and 1440 × 960 using the GitHub Pages path. [Mobile landing](review/landing-mobile.webp) · [Desktop landing](review/landing-desktop.webp) · [Mobile in grayscale](review/landing-grayscale.webp)

| Check | Result |
| --- | --- |
| First screen and phone layout | The headline, benefit and primary button fit before the first scroll at both sizes. On mobile the hero button measured 153 × 52 CSS pixels. Every visible interactive target measured at least 44 × 44 pixels, and the landing page, guide and kit had no horizontal overflow. |
| Readability and grayscale | The step descriptions render at 17px with 15.08:1 contrast. White on the blue primary button measured 7.04:1. The lowest measured text contrast across the tested pages and kit states was 5.76:1. Method icons, labels, arrows and button shapes remain legible in grayscale. A kept quote changes its button text. |
| Keyboard | Pressed Tab through every visible link and control on the landing page, in the guide, and in the kit before splitting, after splitting and after keeping a quote. Each control displayed a visible focus outline. Axe-core 4.10.3 reported zero violations for its WCAG 2 A/AA and 2.1 A/AA rules in those views. |
| Empty and error states | Checked initial guidance, switching samples, preserving a quote’s source and resetting. Simulated empty and unlabelled transcripts. The kit preserved the source and displayed recovery instructions. Disabling JavaScript or blocking the kit script displayed a reload message. |

The kit uses bundled, read-only interviews and has no form submission to test. Mobile checks used a simulated viewport. Five-second comprehension with researchers, physical-device use and screen-reader testing remain open.

## Rendered and functional review

The full-site checks below were run on [revision e1b7818](https://github.com/bedrock-toolkit/studio/commit/e1b7818063b83d9c18b3c8d48e4f57b840d3f484) on 4 December 2026 in Chromium 156.0.8078.79 on a local static server using the Pages base path `/studio/`. The [earlier design and review](https://github.com/bedrock-toolkit/studio/blob/8ee4841297a3c82d877a6d5f2e6c97ad4b22f946/docs/discovery.md) are preserved at their original revision.

| Rendered state | Desktop, 1440 × 960 | Mobile, 390 × 844 |
| --- | --- | --- |
| Landing, full page | [Desktop landing](review/landing-desktop.webp) | [Mobile landing](review/landing-mobile.webp) |
| Technical field guide | [Desktop guide](review/guide-desktop.webp) | [Mobile guide](review/guide-mobile.webp) |
| First-use viewport | [Desktop kit](review/kit-desktop.webp) | [Mobile kit](review/kit-mobile.webp) |
| Kept quote and source | [Desktop result](review/quote-desktop.webp) | [Mobile result](review/quote-mobile.webp) |

- **Layout and copy.** Inspected desktop and mobile renders. Shortened the calls to action to fit the 390 px layout, widened the final brick to fit its label, and removed a sentence that duplicated the tool examples in the adjacent figure. Checked all three pages at widths of 320, 390, 700, 768, 1024 and 1440 CSS pixels without horizontal overflow.
- **Tower revision.** Checked the [freestanding build and revised hero copy](https://github.com/bedrock-toolkit/studio/commit/114242b) on desktop and mobile. Verified that the benefit leads the supporting paragraph and that both tool labels fit their faces at 320, 390 and 1440 px. Reviewed the refreshed screenshots and animation and tested pause/resume, loop timing, reduced motion and the guide link to the tower.
- **Composition revision.** Reviewed the [cutaway and guide](https://github.com/bedrock-toolkit/studio/commit/0b47022) at desktop and mobile sizes. Checked guide navigation and access to the working kit at 320, 390, 768 and 1440 px, verified the speaker-turn and quote actions, and reran the loop checks. Automated WCAG A/AA rule checks on the guide found zero violations at 390 and 1440 px. Visitor comprehension of the grouping remains untested.
- **Animation.** For the [loop revision](https://github.com/bedrock-toolkit/studio/commit/c2ff8aa), checked automatic rollover at 1440, 390 and 320 px in Chromium. Sampled two cycles to verify that screenshots finished and sent their result while transcription was still half full. Verified keyboard pause/resume, the Miro row, layout width and switching to reduced motion during playback. The reduced-motion setting shows a static diagram. The same illustration and navigation are available with JavaScript disabled. [Rendered flow](review/interview-flow.webp)
- **Interaction and privacy.** Followed the field-guide link, refreshed its URL, navigated to the evidence section and opened the kit. Ran both samples, checked multiline quotes and source attribution, and exercised source return, replacement, reset, switching and reload. All page and asset requests were same-origin GETs. Kit interactions added zero requests. The kit left cookies, local/session storage, IndexedDB, Cache Storage and service worker registrations empty. The browser reported zero console errors, page errors or failed asset responses during the tested navigation.
- **Accessibility and load.** Exercised keyboard focus and the skip link. Axe-core 4.10.3 reported zero violations for its WCAG 2 A/AA and 2.1 A/AA tags on the landing page, guide, initial kit and selected quote at the two screenshot sizes. A cold landing loaded about 178 KiB of uncompressed response bodies in Chromium. Screen-reader sessions, physical-device testing and participant comprehension remain outstanding.
- **Publication.** The field guide and the preceding animation deployed to the [public Pages site](https://bedrock-toolkit.github.io/studio/). At review time GitHub permitted only `main` to deploy to Pages. Merging this revision into `main` triggers the existing [workflow](../.github/workflows/pages.yml). After publication, verify the automatic loop and the tool examples on the landing page.

## Test with researchers and designers

1. Show the landing page for five seconds and hide it. Ask “What was that? Who was it for? What would you expect to be able to do?”
2. Ask about the last study in which they used more than one tool. Ask which methods they considered and what shaped the choice. Follow one actual handoff. What moved? What changed? How did they check the result? Allow “nothing was difficult” as an answer.
3. Reopen the site and let the person explore. Record their first action, where they hesitate and what they think the animated lines represent. Ask “What does Interview analysis contain? What would you expect to get back if you used it in another study?” Then ask which parts they believe they could use today. Distinguish spontaneous actions from prompted ones.
4. Ask them to keep a quote and find its source. Ask which method, if any, they would swap into their last study and what would make a connection unacceptable. Listen for data-handling constraints, missing evidence, incompatible formats and work they prefer to do themselves.

Compare their descriptions and behaviour with their recent practice. If visitors remember only interview analysis, revisit the balance between the hero and the broader toolkit story. Keep research notes outside the public repository unless anonymised and explicitly authorised.
