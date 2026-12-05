# Reading a study outside Studio

**Export study ZIP** downloads a file that a researcher or agent can read with ordinary file tools. Start with `README.md`, then open `index.jsonld`. Choose an interview, choose an artifact and follow its `files` entries. Every path is relative to the ZIP root. A paragraph of transcript text, a code attached to that paragraph and a pitch track each retain their own identifier. [Study archive writer and reader](../site/studio/layer-archive.js)

| Entry | Contents |
| --- | --- |
| `index.jsonld` | Study and interview names, goal versions, notes, observations and an inventory of sources, current results and earlier results. Each entry names its type, input relationships, optional method and files. |
| `goals/` | The current draft and the text of each approved version. The version entries keep their IDs, approval times, origins and preceding version IDs. |
| `layers/` | One directory per artifact inside its interview. Transcripts have plain text. Structured outputs use readable JSON or JSON-LD. Coded passages retain their W3C Web Annotation selectors. CSV and JSON-LD export bricks keep their native files. Each artifact with a provenance record includes that record as JSON-LD. |
| `attachments/` | Original recordings and supporting files, frame images, and decoded audio samples. Matching bytes share one member even across interviews. Each binary filename begins with its SHA-256 digest. The index retains the supplied filename and media type. |
| `study.json` | Studio’s editable workbench, including graph connections, board coordinates, camera, sections, notes and references to original image bytes. Open the whole ZIP in Studio to resume work. |

**Which result did this code come from?** Find the annotation artifact and follow its `evidenceTargets` to the exact turn set it addresses. The W3C file’s `target.source.belongsTo` is the canonical identifier of those turns. A span’s text-position selector counts Unicode code points and its text-quote selector preserves the exact selected words. `derivedFrom` records the immediate computational input, which can differ from the evidence a reviewed code addresses. `revisionOf` links revised transcripts to their earlier source.

The index gives each record a scoped `@id` and a `canonicalId`. Two interviews can use the same recording and share its canonical identifier while retaining distinct records in the study. `graphId` identifies the local source slot or brick. A rerun creates a new canonical output. Its predecessor keeps its ID and file paths under state `earlier`. Use the scoped identifier to cite a particular interview’s layer.

This Python example reads annotation files and follows the original evidence without extracting the archive.

```python
import json
from zipfile import ZipFile

with ZipFile("study.zip") as archive:
    index = json.loads(archive.read("index.jsonld"))
    for interview in index["interviews"]:
        records = {layer["@id"]: layer for layer in interview["artifacts"]}
        for layer in records.values():
            for file in layer["files"]:
                if file["role"] == "annotations":
                    annotations = json.loads(archive.read(file["path"]))
                    for target_id in layer.get("evidenceTargets", []):
                        target = records.get(target_id)
                        if target:
                            print(interview["name"], target["canonicalId"], len(annotations["items"]))
```

The importer opens earlier `study.json` archives with numbered attachments as well as the indexed format. It checks member names, byte lengths and binary digests before restoring new archives. It resolves local file references inside the ZIP. It does not retrieve remote JSON-LD contexts, load embedded documents or follow external paths. The original bytes of a supporting presentation travel with the study. Its slides do not become extracted text layers automatically.

RDFLib 7.6.0 independently read the generated index as 295 RDF triples, including seven direct provenance links and the annotation target. The Chromium test exports two interviews that share a recording. It checks earlier results, annotation targets, a revised source, a slide-deck attachment, scene images, raw audio and an approved goal, then reopens and saves the study. The test also checks a legacy attachment and rejects altered bytes, missing files and paths outside the archive. [Portable archive test](../tests/studio-layer-archive.py)
