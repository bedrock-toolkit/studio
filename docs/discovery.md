# Brickbox discovery preview

**Question.** When a UX researcher or designer has just finished an interview, is the sorting work significant enough that they want a small tool for it? Does being able to inspect each step and keep the final choice make the tool more attractive? Time saved, demand and comprehension are open questions.

## Design decisions

“Less busywork. More discovery.” leads into a familiar moment after an interview. A timestamped field note makes the cost of losing context tangible. The first action is to try the same kind of task. Researchers can judge the payoff before learning any new terminology.

The original illustration gives each step a name, colour and shape. Rounded coupling keys suggest that another piece could fit. Coral marks starting material, lime marks the split, and cobalt marks review. The same names, icons and colours appear in the kit. The artwork was modelled and rendered for this experiment. Bricolage Grotesque supplies the display lettering, and DM Sans carries the longer text. Both are subsetted and served locally with their licenses. [Bricolage Grotesque license](../site/assets/display-license.txt) · [DM Sans license](../site/assets/body-license.txt)

## What visitors can do

Choose one of two fictional interviews and run **Split speaker turns**. The first-party script reads each timestamp and speaker label, groups continuation lines, and renders the turns in order. **Keep quote** carries one turn forward with its speaker, timestamp and interview title. **Return to source turn** takes the visitor back to the selected turn among its neighbours. Reset, switch samples, or reload to clear the result. [Kit implementation](../site/preview/kit.js)

The first meaningful action is running the split. Selecting a quote and locating it again gives us a stronger observation of whether visitors understand the benefit. The kit uses a fixed sequence and a single transcript convention. Choosing and saving new combinations is a design direction. Transcription, arbitrary input, automated interpretation and methodological validation are outside this experiment.

## Rendered review

Checked the [implementation at eccb71c](https://github.com/bedrock-toolkit/studio/commit/eccb71c74f7fd53a084eff9fd27bf99790d6631a) on 4 December 2026 in Chromium 156.0.8078.79, served from a static server at `/studio/`. Direct navigation and refresh worked at `/studio/preview/`.

| Evidence | Desktop, 1440 × 960 | Mobile, 390 × 844 |
| --- | --- | --- |
| Landing, full page | [Desktop landing](review/landing-desktop.webp) | [Mobile landing](review/landing-mobile.webp) |
| First-use viewport | [Desktop kit](review/kit-desktop.webp) | [Mobile kit](review/kit-mobile.webp) |
| Kept quote and source, full page | [Desktop result](review/quote-desktop.webp) | [Mobile result](review/quote-mobile.webp) |

- **Layout.** Inspected desktop and mobile renders. The first render clipped the base brick and crowded its caption. Reframed the stack, feathered its contact shadow, opened headline spacing and shortened the supporting copy. Both pages and the result fit at widths of 320, 390, 700, 768, 1024 and 1440 CSS pixels.
- **Interaction.** Navigated from the landing page to the kit, opened the method explanation, ran both samples and checked all four turns per sample. Verified that the multiline participant turn matched the kept quote, selecting a second turn replaced the first, and changing samples, resetting and reloading cleared the result. Browser logs showed zero console or page errors and zero failed asset responses.
- **Accessibility.** Exercised the skip link, visible keyboard focus, disclosure, run, keep, return-to-source and reset with reduced motion enabled. The result heading receives focus after running and the quote heading after keeping. Primary controls are at least 44 CSS pixels high. Axe-core 4.10.3 reported zero violations for the WCAG 2 A/AA and 2.1 A/AA rule tags on both target sizes across landing, initial kit and selected quote. Main body copy measured 7.42:1 on paper and white button text 7.04:1 on cobalt. Assistive-technology testing and physical-device testing remain open.
- **Privacy and load.** The cold landing page loaded approximately 166 KiB of uncompressed response bodies. The only requests were same-origin static GETs. Running the split, selecting or replacing a quote, returning to context and resetting made zero additional requests. Cookies, local/session storage, IndexedDB, Cache Storage and service worker registrations were empty. Hosting still requires ordinary requests for page assets. [Privacy boundary and document policy](../site/preview/index.html)
- **Publication.** Pages is configured for Actions and its deployment environment allows only `main`. The branch is ready for review. Merging the site and workflow into `main` triggers publication of `site/` to the [intended Pages address](https://bedrock-toolkit.github.io/studio/). At review time that address returned HTTP 404. Verification of the public URL and deployed privacy behaviour remains pending. [Workflow](../.github/workflows/pages.yml)

## First participant sessions

Recruit UX researchers and designers who have handled interview material recently. Use the same fictional sample for each session. Keep observation notes outside the public repository. Seek permission for any recording or verbatim attribution.

1. Show the landing page for five seconds, hide it, and ask “What was that? Who was it for? What would you expect to be able to do?” Record their own words before explaining the idea.
2. Ask “Tell me about the last interview you worked on. What happened after it ended?” Follow the actual sequence, tools, handoffs, rework and consequences. Find out which steps they deliberately do by hand.
3. Reopen the page. Invite them to explore without coaching. Observe their first action, where they hesitate, what they expect a brick to do and whether they keep a quote. If needed, separately prompt “Can you find the conversation that quote came from?” Distinguish prompted from spontaneous success.
4. Ask “What do you think happened to the text? Where did it go? What, if anything, would you want to do next?” Explore which step would earn a place in their last real workflow and what would rule it out.

Compare unaided descriptions, concrete prior behaviour and observed choices across sessions. If people understand the promise but their recent work contains little sorting friction, revisit the use case. If the task matters but people expect automatic interpretation or a freeform builder, revisit the copy and illustration. Participant validation is outstanding.
