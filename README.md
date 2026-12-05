# Bedrock studio

Bedrock is an experimental toolkit for making research methods reproducible and usable by researchers, applications and AI agents. Its first use case is multimodal interview analysis.

## Freeform research board

[Open Brickbox Studio](https://bedrock-toolkit.github.io/studio/studio/board.html). Drag a file from your computer onto empty board space. It appears where you drop it. To try the example, drag the station recording onto **Drop or choose a file** on the left of the first brick. The bricks extract the sound and transcribe it. The transcript appears in the tray on the right of the last brick.

Use the brick shelf to add a method. Drag bricks into position and connect their ports. The first brick gets an inlet and the last gets a tray automatically. Draw a frame around any steps you want to name together. Choose which intermediate results to keep if you want to use them elsewhere.

Open a result to inspect it or download it. Drag it to another flow, or use **Send to folder** to file it. Folders show their contents directly on the board and can contain other folders. The board saves in this browser. Use **Study details and backups** under the board name to download a study ZIP.

[Board design and verification](docs/board-files-and-flows.md) · [Reading a study outside Studio](docs/portable-layers.md) · [First nine browser bricks](docs/studio-experiment.md) · [Linked-data vocabulary](site/studio/vocab/)

[Project direction and status](https://github.com/bedrock-toolkit/project) · [First executable skill](https://github.com/bedrock-toolkit/skills) · [Shared principles](https://github.com/bedrock-toolkit/skills/blob/main/docs/principles.md) · [Experiments](https://github.com/bedrock-toolkit/skills/blob/main/docs/experiments.md)

## Brickbox discovery preview

Brickbox explores how UX researchers and designers could connect research methods. The landing page illustrates a proposed interview workflow. The [technical field guide](site/field-guide/) explains method compatibility, evidence links and the browser implementation. The [working kit](site/preview/) splits a fictional transcript into speaker turns and lets you keep a quote with its source. All three pages are static files in [site](site/).

For a local review, run `python3 -m http.server 3000 --directory site` from the checkout and open <http://localhost:3000/>. The kit is at [/preview/](site/preview/). Visitors to the hosted site only need a browser.

GitHub Pages is configured for Actions. The [publication workflow](.github/workflows/pages.yml) publishes only `site/` on changes to that directory or the workflow on `main`. After a successful deployment, the landing page is at <https://bedrock-toolkit.github.io/studio/> and the kit is at <https://bedrock-toolkit.github.io/studio/preview/>. A maintainer can rerun the workflow on `main` using **Actions → Publish Brickbox discovery preview → Run workflow**.

[Design decisions, review evidence and concept-test guide](docs/discovery.md)
