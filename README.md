# Bedrock studio

Bedrock is an experimental toolkit for making research methods reproducible and usable by researchers, applications and AI agents. Its first use case is multimodal interview analysis.

## Machines on the board

[Open the machines side by side](https://bedrock-toolkit.github.io/studio/studio/board.html#machines). Drop the station recording onto **Prepare an interview**, or click its inlet to choose the recording. As soon as the WAV appears, drag it onto **Trace voice pitch**. The pitch measurements land in the second tray. The audio stays in the first tray so you can listen to it, download it or use it again.

Move a machine by its title. **Add a machine** in the board toolbar places another copy. You can edit its bricks independently. For touch or keyboard, open an output file and choose **Send to** followed by the receiving machine’s name.

## Single-machine workbench

Drop the station recording onto **Prepare an interview**. Its two bricks take out the sound and transcribe the speech. The original stays in **My files**. Open the transcript in the **Output tray** to read it, drag it to an interview folder, or download the WebVTT file. Select **Keep the audio file** before the drop if you want the WAV as well. **Choose a file** gives you the same controls by touch or keyboard. [Open Brickbox Studio](https://bedrock-toolkit.github.io/studio/studio/)

The machine can be reused on another recording. Switch machines to use a result from the tray as the next input. **Edit bricks** changes a machine. **Build a machine** in the machine picker starts a new chain with compatible bricks. Folders, machines and waiting results are stored in this browser. Download the files you want to take elsewhere. [Design and verification](docs/machine-workbench.md)

## Freeform research board

The [freeform board](https://bedrock-toolkit.github.io/studio/studio/board.html) opens existing boards and supports the earlier interview workflow. Open the interview folder to find its recording and captions. Different methods can use the same material. For example, split the captions into speaker turns, or take the sound from the video and trace its pitch.

**Collected files** brings the interview’s originals and results back together. Open **Choose frames**, play the video and keep a still. A timed transcript or pitch trace from the same recording can take you to a moment worth another look. You choose which pictures to save.

Use the left toolbar to add methods, interview folders, stickies, text, titles, images and sections. **Fit board** shows every flow. The board saves on this device. Open the board name and choose **Study details and backups** to transfer a study ZIP.

[Whiteboard design and verification](docs/research-board.md) · [Reading a study outside Studio](docs/portable-layers.md) · [Earlier workbench experiment](docs/layer-workbench.md) · [First nine browser bricks](docs/studio-experiment.md) · [Linked-data vocabulary](site/studio/vocab/)

[Project direction and status](https://github.com/bedrock-toolkit/project) · [First executable skill](https://github.com/bedrock-toolkit/skills) · [Shared principles](https://github.com/bedrock-toolkit/skills/blob/main/docs/principles.md) · [Experiments](https://github.com/bedrock-toolkit/skills/blob/main/docs/experiments.md)

## Brickbox discovery preview

Brickbox explores how UX researchers and designers could connect research methods. The landing page illustrates a proposed interview workflow. The [technical field guide](site/field-guide/) explains method compatibility, evidence links and the browser implementation. The [working kit](site/preview/) splits a fictional transcript into speaker turns and lets you keep a quote with its source. All three pages are static files in [site](site/).

For a local review, run `python3 -m http.server 3000 --directory site` from the checkout and open <http://localhost:3000/>. The kit is at [/preview/](site/preview/). Visitors to the hosted site only need a browser.

GitHub Pages is configured for Actions. The [publication workflow](.github/workflows/pages.yml) publishes only `site/` on changes to that directory or the workflow on `main`. After a successful deployment, the landing page is at <https://bedrock-toolkit.github.io/studio/> and the kit is at <https://bedrock-toolkit.github.io/studio/preview/>. A maintainer can rerun the workflow on `main` using **Actions → Publish Brickbox discovery preview → Run workflow**.

[Design decisions, review evidence and concept-test guide](docs/discovery.md)
