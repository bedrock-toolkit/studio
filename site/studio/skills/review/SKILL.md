---
name: review
description: Collect references to the available evidence about one interview. Use when a researcher needs to review a recording or transcript together with its derived results.
metadata:
  version: "0.1.0"
---

# Review interview

Run the adapter with an interview recording, written transcript, speaker turns or still frames. It returns an InterviewReview with a source identifier and a list of typed, named artifact references. The reference identifiers describe the evidence available at the time of the run. Supply the original files and results to resolve them. A caller can use the list from JavaScript without a browser interface.

## Methodology

<ul prefix="dct: http://purl.org/dc/terms/ studio: https://bedrock-toolkit.github.io/studio/studio/vocab#" about="#review">
<li data-kind="Author" property="dct:creator">Brickbox built the review index and its browser viewer.</li>
<li data-kind="Use" property="dct:description">Revisit different results from a single interview. Select a passage and listen to what was said at that time.</li>
<li data-kind="Evidence" property="studio:evidence">ELAN synchronizes viewers using a shared position in the recording. This is a design precedent. <a rel="dct:source" href="https://www.mpi.nl/corpus/html/elan/ch01s06.html">ELAN manual</a></li>
<li data-kind="Limit" property="studio:limitation">A shared clock allows navigation. It cannot establish that the transcript is accurate or that a pitch change has a particular meaning. Untimed text has no reliable playback position.</li>
<li data-kind="Implementation" property="dct:description">The adapter collects references. The caller supplies related layers and is responsible for matching their source. Studio checks interview lineage before gathering layers. The viewer lives in Studio.</li>
</ul>

## Invoke

Call the shared runner as `runSkill("review", input, { options: { sourceId, layers } })`. Each additional layer is an object with string fields `id`, `type` (an IRI) and `label`. With no options the output refers to the input alone. Group only evidence derived from the same material. Review notes are separate researcher observations.
