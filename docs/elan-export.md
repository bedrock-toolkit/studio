# Open timed Studio results in ELAN

The Studio download writes an ELAN Annotation Format 3.0 file in the browser. Speaker turns and kept quotes become timed annotations on one tier per speaker. If one speaker has overlapping intervals, Studio keeps both and puts the overlap on a separate tier. Question notes are linked annotations on a child tier, so the reviewer can see the exact words and the review prompt separately. [ELAN format description](https://www.mpi.nl/tools/elan/EAF_Annotation_Format_3.0_and_ELAN.pdf) · [EAF 3.0 schema](https://www.mpi.nl/tools/elan/EAFv3.0.xsd)

The export requires a nonempty result and both source times for **every** part. ELAN 3.0 uses whole, unsigned 32-bit milliseconds. Studio rejects finer times, missing bounds and zero-length intervals. It never uses the next person’s start time as a guessed end. Ordinary text with only a speaker’s name or a start time remains useful in Studio.

Save the EAF next to the original recording. If Studio knows the corresponding media filename, the EAF stores a relative link using just that name. Otherwise you can link the media yourself in ELAN. The file contains the selected text and speaker labels, including any identifying words present in the source. It contains no recording. The export runs a browser XML writer; ELAN itself is a separate application.

## Verification

On 5 December 2026, Chromium 156.0.8078.79 ran the shared skill engine on the bundled station interview. Exported turns, quotes and question notes all validated against MPI’s EAF 3.0 schema using lxml 6.1.1. The second sample quote retained its Participant label, words and range from 2,285 through 5,750 milliseconds. A fourth fixture checked overlapping speech by one speaker, linked notes, Unicode, escaped punctuation and a relative media path. All four files also opened in pympi-ling 1.71. The desktop ELAN application was not run.

To repeat the schema and source checks, install Python Playwright, lxml and Chromium, download the official XSD to a local file, then run:

```sh
python tests/studio-elan.py /path/to/EAFv3.0.xsd
```

The XSD used for this check had SHA-256 `59e76f90d5840813314b1e635480d044287b811ebd63a40e25cb4e73c6ad72bb`. The app needs neither the schema download nor an external service at runtime.
