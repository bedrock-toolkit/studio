# Bedrock studio

Bedrock is an experimental toolkit for making research methods reproducible and usable by researchers, applications and AI agents. Its first use case is multimodal interview analysis.

## Research board

[Open Brickbox Studio](https://bedrock-toolkit.github.io/studio/studio/) to try the fictional station interview. Open the interview folder to find its recording and captions. Different methods can use the same material. For example, split the captions into speaker turns, or take the sound from the video and trace its pitch.

**Collected files** brings the interview’s originals and results back together. Open **Choose frames**, play the video and keep a still. A timed transcript or pitch trace from the same recording can take you to a moment worth another look. You choose which pictures to save.

Use the left toolbar to add methods, interview folders, stickies, text, titles, images and sections. **Fit board** shows every flow. The board saves on this device. Open the board name and choose **Study details and backups** to transfer a study ZIP.

[Whiteboard design and verification](docs/research-board.md) · [Reading a study outside Studio](docs/portable-layers.md) · [Earlier workbench experiment](docs/layer-workbench.md) · [First nine browser bricks](docs/studio-experiment.md) · [Linked-data vocabulary](site/studio/vocab/)

[Project direction and status](https://github.com/bedrock-toolkit/project) · [First executable skill](https://github.com/bedrock-toolkit/skills) · [Shared principles](https://github.com/bedrock-toolkit/skills/blob/main/docs/principles.md) · [Experiments](https://github.com/bedrock-toolkit/skills/blob/main/docs/experiments.md)

## Brickbox discovery preview

Brickbox explores how UX researchers and designers could connect research methods. The landing page illustrates a proposed interview workflow. The [technical field guide](site/field-guide/) explains method compatibility, evidence links and the browser implementation. The [working kit](site/preview/) splits a fictional transcript into speaker turns and lets you keep a quote with its source. All three pages are static files in [site](site/).

For a local review, run `python3 -m http.server 3000 --directory site` from the checkout and open <http://localhost:3000/>. The kit is at [/preview/](site/preview/). Visitors to the hosted site only need a browser.

GitHub Pages is configured for Actions. The [publication workflow](.github/workflows/pages.yml) publishes only `site/` on changes to that directory or the workflow on `main`. After a successful deployment, the landing page is at <https://bedrock-toolkit.github.io/studio/> and the kit is at <https://bedrock-toolkit.github.io/studio/preview/>. A maintainer can rerun the workflow on `main` using **Actions → Publish Brickbox discovery preview → Run workflow**.

[Design decisions, review evidence and concept-test guide](docs/discovery.md)
