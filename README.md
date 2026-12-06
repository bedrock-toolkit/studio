# Brickbox Studio

Brickbox is an experimental **desktop for research**: a file-first workspace for UX and behavioral researchers. Organize files and folders, open material in an appropriate viewer, and use research tools directly or in automated flows, without installing separate applications for supported operations. Bedrock is the underlying project for reproducible methods that researchers, applications and AI agents can share. Multimodal interview analysis is the first setting.

The product direction is to keep the everyday interaction familiar and playful. Files and their contents are central; a flow is an optional way to automate a recurring task, not a required first step. A brick represents a recognizable job, with appropriate implementations or input/output formats selectable where useful. Content previews can aid recognition; opening a file provides a suitable interactive view. These are design goals, not claims of universal format or viewer support.

## Freeform research board

[Open Brickbox Studio](https://bedrock-toolkit.github.io/studio/studio/board.html). Drop the station recording on the left side of the sample flow. The first brick extracts the audio and the second transcribes it. Their files arrive in the tray on the right. You can drag the audio straight into a pitch brick.

Open the brick shelf and choose **Templates** to place a connected flow. Each brick has its own settings. Drop a file or a folder to run the flow. When a file’s meaning is unclear, open its tile and choose what it contains. The still-frames brick returns a folder of pictures you can use individually.

Click the project name to create, rename or switch projects. In browsers with local folder access, **Save to folder…** links your board to a folder on disk and **Open project folder…** reopens it. The status shows where the latest save went. A study ZIP can travel to another browser.

## Brick Factory

[Open Brick Factory](https://bedrock-toolkit.github.io/studio/factory/). Start with your own JavaScript, a compatible compiled WebAssembly module, or the word-count example. Describe the files it reads and writes, add the method’s limitations, and try it with a real file. Install the tested brick on your board or download its code, `SKILL.md` and `skill.json`.

[Board design and verification](docs/board-files-and-flows.md) · [Reading a study outside Studio](docs/portable-layers.md) · [First nine browser bricks](docs/studio-experiment.md)

[Project direction and status](https://github.com/bedrock-toolkit/project) · [First executable skill](https://github.com/bedrock-toolkit/skills) · [Shared principles](https://github.com/bedrock-toolkit/skills/blob/main/docs/principles.md) · [Experiments](https://github.com/bedrock-toolkit/skills/blob/main/docs/experiments.md)

## Brickbox discovery preview

Brickbox explores how UX researchers and designers could organize, inspect and process research material in one workspace, including connecting research methods when useful. The landing page illustrates a proposed interview workflow. The [technical field guide](site/field-guide/) explains method compatibility, evidence links and the browser implementation. The [working kit](site/preview/) splits a fictional transcript into speaker turns and lets you keep a quote with its source. All three pages are static files in [site](site/).

For a local review, run `python3 -m http.server 3000 --directory site` from the checkout and open <http://localhost:3000/>. The kit is at [/preview/](site/preview/). Visitors to the hosted site only need a browser.

GitHub Pages is configured for Actions. The [publication workflow](.github/workflows/pages.yml) publishes only `site/` on changes to that directory or the workflow on `main`. After a successful deployment, the landing page is at <https://bedrock-toolkit.github.io/studio/> and the kit is at <https://bedrock-toolkit.github.io/studio/preview/>. A maintainer can rerun the workflow on `main` using **Actions → Publish Brickbox discovery preview → Run workflow**.

[Design decisions, review evidence and concept-test guide](docs/discovery.md)
