---
name: export-jsonld
description: Write a W3C Web Annotation page to a JSON-LD file, retaining selectors, context, code labels and methodological notes.
compatibility: JavaScript ES modules in a modern browser or Node.js 22+.
metadata:
  author: Bedrock Studio
  version: "0.1.0"
---

# Export annotations

Call `run(codedPassagesArtifact)` from skill.js and save the returned JsonLdFile's text as UTF-8. The payload includes filename and mediaType. Parsing its text as JSON restores the original annotation document. Source and turn IDs refer to study material. Archive the transcript alongside the export to retain the full interview. Unknown speakers and times stay absent. An empty collection carries its source ID and an empty items array.

## Methodology

<ul prefix="dct: http://purl.org/dc/terms/ schema: https://schema.org/" about="https://bedrock-toolkit.github.io/studio/studio/skills/export-jsonld/" typeof="schema:SoftwareSourceCode">
  <li id="author" data-kind="Author" rel="schema:hasPart" resource="#author" typeof="schema:Claim"><span property="schema:text">Bedrock Studio wrote this JSON-LD file adapter.</span></li>
  <li id="use" data-kind="Use" rel="schema:hasPart" resource="#use" typeof="schema:Claim"><span property="schema:text">Carry passages into software that reads W3C Web Annotations while keeping links to the exact source.</span></li>
  <li id="evidence" data-kind="Evidence" rel="schema:hasPart" resource="#evidence" typeof="schema:Claim"><span property="schema:text">The W3C Web Annotation Data Model defines annotation bodies, specific resources, position and quote selectors, and annotation pages.</span> <a rel="dct:source" href="https://www.w3.org/TR/annotation-model/">Source</a></li>
  <li id="limit" data-kind="Limit" rel="schema:hasPart" resource="#limit" typeof="schema:Claim"><span property="schema:text">Receiving software may ignore the additional speaker and turn-time fields. This file contains selected words and their nearby context; store the source separately.</span></li>
  <li id="implementation" data-kind="Implementation" rel="schema:hasPart" resource="#implementation" typeof="schema:Claim"><span property="schema:text">The local JavaScript adapter serializes the annotation page directly. The standard context IRI identifies a vocabulary; the brick does not fetch it.</span></li>
</ul>

## Verification

Run `node tests/studio-coding.mjs` from the Studio repository to check annotation anchoring and both export formats. The fixtures test data handling, not the quality of a researcher’s codes.
