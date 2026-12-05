# REFI-QDA Project export

Open a **Coded passages** result and expand **Save result** to download a REFI-QDA Project file (`.qdpx`). The archive includes the full text of every turn in that result’s speaker-turn input, including uncoded turns. NVivo documents REFI-QDA Project import on Windows. Studio’s export has been tested with the exchange schema and an independent reader. Opening it in NVivo Desktop remains unverified. [REFI-QDA Project](https://www.qdasoftware.org/project) · [NVivo 15 Windows support](https://community.lumivero.com/s/article/NV15Win-Content-projects-teamwork-refi-qda-standard)

## What travels with the codes

- Each original turn becomes a UTF-8 text file under `Sources/`. Its project entry records its order, original speaker-turn artifact identifier, and any supplied speaker name and times. Separate turn files preserve the original character positions without inserting speaker labels or joining lines.
- Each distinct researcher-assigned label becomes one code. Each annotation creates a selection with a reference to its code. An accompanying memo becomes the selection description. Two overlapping selections can carry different codes.
- The exporter checks the original artifact identifier and checks that every position still selects the saved words. Selections use zero-based Unicode code-point offsets and an exclusive end. The exchange contains the exact source text so an importer can verify its interpretation of character positions.
- A coding sheet saved with zero codes can export its source turns. An interview with zero turns produces a message to the researcher. Recordings, workbench layouts, approvals and other study settings belong in the Studio study file.

## Verification

Run `python tests/studio-qdpx.py` with Python Playwright, Chromium and lxml installed. The test creates two edge-case projects in Chromium, codes the station interview through the Studio interface and downloads its project from the result menu. All three XML manifests validate against the REFI-QDA 1.0 schema. It extracts every referenced file, checks its UTF-8 text and resolves every code and position back to its selected words. Cases cover a repeated word after an emoji, overlapping selections, diacritics, a multiline turn, a memo with XML punctuation, absent end times, uncoded turns and a project with no codes. The exporter rejects mismatched inputs and unrepresentable XML characters. [Browser test](../tests/studio-qdpx.py) · [Exporter](../site/studio/qda.js)

An independent import with `@skyloom/refi-qda` 1.0.0 opened the test project and found three turn sources, two codes, four selections and no missing external files. The schema fixture is the MIT-licensed REFI `Project.xsd`, dated 18 March 2019, reproduced unchanged from that reader’s repository. Its SHA-256 is `a2cc1ffb4ab1c07c51d6c78e69f2c9968458a9f0ad3b317ddde27f1e86f15a15`. [Official implementation files](https://www.qdasoftware.org/project-implementation-files) · [Pinned schema copy](https://github.com/sky-loom/refi-qda/blob/4e2f3b955dc4896d8e6efa38ae13d59c44409f65/src/Project.xsd)
