---
name: export-csv
description: Write coded passages to a UTF-8 CSV table with source identifiers, Unicode positions, excerpts, code labels and memos.
compatibility: JavaScript ES modules in a modern browser or Node.js 22+.
metadata:
  author: Bedrock Studio
  version: "0.1.0"
---

# Export a table

Call `run(codedPassagesArtifact)` from skill.js. It returns a CsvFile payload with filename, mediaType and text. Save the text as UTF-8. Each annotation becomes one row with its annotation ID, source and turn IDs, zero-based turn index, speaker, source-turn start/end in seconds, code-point start/end, selected words, surrounding context, label and memo. Unknown speakers and times produce empty fields. An empty collection still produces column headings.

To reverse spreadsheet protection during machine import, remove **one leading apostrophe from any escaped text cell that begins with an apostrophe**. Fields beginning with an apostrophe are always escaped; so are potential formula prefixes. Numeric offsets and times are plain decimal text. Parse the CSV with a quoted-field-aware reader before decoding cells. CSV has no native distinction between absent and empty text. For the original typed document, use Export annotations.

## Methodology

<ul prefix="dct: http://purl.org/dc/terms/ schema: https://schema.org/" about="https://bedrock-toolkit.github.io/studio/studio/skills/export-csv/" typeof="schema:SoftwareSourceCode">
  <li id="author" data-kind="Author" rel="schema:hasPart" resource="#author" typeof="schema:Claim"><span property="schema:text">Bedrock Studio wrote this CSV adapter for coded passages.</span></li>
  <li id="use" data-kind="Use" rel="schema:hasPart" resource="#use" typeof="schema:Claim"><span property="schema:text">Take your labels and source references into a spreadsheet for sorting or discussion.</span></li>
  <li id="evidence" data-kind="Evidence" rel="schema:hasPart" resource="#evidence" typeof="schema:Claim"><span property="schema:text">The adapter quotes cells, doubles embedded quotes and uses CRLF record boundaries following the common CSV format.</span> <a rel="dct:source" href="https://www.rfc-editor.org/rfc/rfc4180">Source</a></li>
  <li id="limit" data-kind="Limit" rel="schema:hasPart" resource="#limit" typeof="schema:Claim"><span property="schema:text">Turn times describe the whole turn. Open the source transcript to read the words around a passage. Text that resembles a spreadsheet formula receives a protective apostrophe.</span></li>
  <li id="implementation" data-kind="Implementation" rel="schema:hasPart" resource="#implementation" typeof="schema:Claim"><span property="schema:text">JavaScript writes one UTF-8 CSV row per annotation. No spreadsheet application is required to create the file.</span></li>
</ul>

## Verification

Run `node tests/studio-coding.mjs` from the Studio repository to check annotation anchoring and both export formats. The fixtures test data handling, not the quality of a researcher’s codes.
