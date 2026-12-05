---
name: label-speakers
description: Record a researcher's speaker labels against individual turns in a transcript. Use when someone can review who spoke or assign a pseudonym.
compatibility: JavaScript ES modules in a modern browser or Node.js 22+.
metadata:
  author: Bedrock Studio
  version: "0.1.0"
---

# Label speakers

Choose a turn and enter a name, role or pseudonym. Leave a turn unlabelled when the speaker is unclear. The supplied transcript stays intact. The output is a separate layer of manual assignments.

The semantic input is [SpeakerTurns](https://bedrock-toolkit.github.io/studio/studio/vocab#SpeakerTurns). Pass its absolute provenance identifier (or artifact identifier) as `options.sourceId`, plus `options.assignments`, an array of zero-based turn indexes and speaker labels. An empty array records a reviewed layer with zero assignments. A different source revision requires fresh choices.

```js
import { run } from "./skill.js";
const id = "urn:example:interview-7:turns-1";
const input = {id, type:"https://bedrock-toolkit.github.io/studio/studio/vocab#SpeakerTurns",
  value:{turns:[{text:"I checked the board.",start:1.2,end:3}]}};
const layer = run(input, {options:{sourceId:id, assignments:[{turnIndex:0,speaker:"Participant A"}]}});
```

[SpeakerAttributions](https://bedrock-toolkit.github.io/studio/studio/vocab#SpeakerAttributions) records each label with its source turn selector. A zero-based index applies only to the identified version of the turns. Known start and end times are copied in seconds. Resolving the turn text requires the original artifact.

## Methodology

<ul prefix="dct: http://purl.org/dc/terms/ studio: https://bedrock-toolkit.github.io/studio/studio/vocab#" about="#label-speakers">
<li data-kind="Author" property="dct:creator">Bedrock Studio wrote the manual speaker sheet and reference adapter.</li>
<li data-kind="Use" property="dct:description">Use field notes or a recording to label a turn with a speaker name, role or pseudonym. Revisit the source to check an assignment.</li>
<li data-kind="Evidence" property="studio:evidence">Bucholtz discusses how transcription choices shape a reader’s interpretation. Keeping labels as separate annotations lets a researcher inspect and revise those choices. <a rel="dct:source" href="https://doi.org/10.1016/S0378-2166(99)00094-6">The politics of transcription</a></li>
<li data-kind="Limit" property="studio:limitation">A researcher supplies each label. Unknown speakers, overlap and mixed-speaker turns may remain unresolved. The tool neither identifies voices nor separates speakers automatically.</li>
<li data-kind="Implementation" property="dct:description">JavaScript stores a Web Annotation SpecificResource and a Studio turn-index selector, which references one exact input revision. No audio analysis runs and no words are copied. <a rel="dct:source" href="https://www.w3.org/TR/annotation-model/#selectors">Web Annotation selectors</a></li>
</ul>
