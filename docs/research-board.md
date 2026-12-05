# A canvas for interview research

Studio opens on a fictional station interview. The folder holds the original recording and captions. Follow the caption wire to the turn parser, then to the questions it found. The separate interview viewer opens the video and the words together. The yellow note poses a question about the example. [Open Studio](https://bedrock-toolkit.github.io/studio/studio/)

## Working on the board

| To do this | Use this interaction |
| --- | --- |
| Read or move a brick | Click its name to open it. Drag the card to move it. Selecting the card shows actions for that object. |
| Connect two methods | Drag between their round ports, or activate the output and then the input. When two files fit, pick the exact file. Hover or focus a wire to disconnect it. |
| Check a result | Select a processing brick and turn on **Review stop**. The next step waits for approval of that result. |
| Work on another interview | Add a folder from the left toolbar. Start it empty or copy another interview’s flow. Each folder and all of its bricks stay visible on the same canvas. |
| Attach evidence | Drop files onto the intended folder or open it and choose files. Each recording and transcript has its own identity, including files with identical names. **Evidence layers** also shows earlier results. |
| Annotate a process | Add a sticky, title, text, image or section from the toolbar. Move a section by its heading to carry the objects inside. Drag a selected section’s corner to resize its boundary. |
| Add a study tool | Open **Add a brick** and choose **Research goal**, **Study findings**, **Compare results** or **Study book**. The goal and findings belong to the study. Comparison operates on one interview’s evidence. |
| Explore a large study | Drag empty space, scroll in two dimensions, or hold Space and drag. Use pinch or the zoom buttons for detail. **Fit board** brings every object back into view. |
| Use the keyboard | Tab to a brick. Enter opens it, Space selects it, and arrow keys move it. Shift increases the movement. Ports, wire removal, zoom and object actions also accept keyboard input. |
| Take a copy | Click the board name, then **Study details and backups → Export study ZIP**. The board, its original files, research results and camera are included. |

Dropping a PNG, JPEG or WebP on empty canvas creates a visible image. Dropping recordings, transcripts or documents there creates a new interview folder. Dropping onto an existing folder attaches the original files to that interview. Attaching a reference document keeps earlier analysis results intact. Researcher decisions and source revisions remain traceable. [Portable study format](portable-layers.md)

## Design references

Miro’s board screenshots show how a small creation toolbar, a named board and navigation controls can leave most of the window to the work. We used those placements and kept Brickbox’s type, colours and method cards. The upper right reports local saving and offers the run action. The prototype operates in one browser profile. [Miro board screenshot](https://help.miro.com/hc/en-us/articles/360017571974-How-to-Create-a-Miro-Board) · [Miro toolbar guide](https://help.miro.com/hc/en-us/articles/360017730553-Toolbars)

React Flow’s viewport documentation and Excalidraw’s open-source editor informed the separation between an object’s position and the camera through which a researcher sees it. Studio implements this with positioned HTML, SVG wires and browser pointer events. That let it keep the existing research tools, media players and keyboard-accessible controls. [React Flow viewport](https://reactflow.dev/learn/concepts/the-viewport) · [Excalidraw](https://github.com/excalidraw/excalidraw) · [Studio camera](../site/studio/board-camera.js)

Positions belong to the study. Results and connections belong to individual interviews. A move, a zoom or a section resize changes the presentation without recomputing any research. When an older study opens, named workbench sections become frames around the corresponding bricks. [Persistent board model](../site/studio/board-model.js) · [Migration checks](../tests/board-migration.py)

## What was checked

- In Chromium 156, five named interview flows were visible at once. Two ran, the three others kept their previous state, and a reload restored the five folders and the camera. A ZIP export included all five graphs, their connections and the section. [Five-interview overview](review/canvas-five-interviews.webp) · [Wire and multi-interview tests](../tests/studio-connections.py)
- Desktop and 390px checks covered dragging a brick by its face, opening it by its title, moving a section with its contents, two-finger pinch, mouse wheel zoom, keyboard positioning, image replacement and restored layouts. Automated WCAG A/AA scans of the open library and selected brick reported zero violations at 320px, 390px, landscape phone and desktop sizes. [Desktop board](review/canvas-desktop.webp) · [Phone board](review/canvas-phone.webp) · [Camera tests](../tests/studio-board-camera.py) · [Object and view tests](../tests/studio-workspace-bricks.py)
- Two identically named MP4 files, WebVTT captions, audio, an image and a reference document retained distinct identities in one folder. A branch used the selected recording. The caption’s original bytes survived ZIP export and import. Tests also exercised real Whisper, human checkpoints and the CSV and REFI-QDA exports through the new board. [Material folder tests](../tests/studio-material-folders.py) · [Checkpoint tests](../tests/studio-checkpoints.py) · [QDPX export tests](../tests/studio-qdpx.py)

Physical phones, screen readers, Safari, Firefox and sessions with practising UX researchers remain untested. At distant zoom levels, fit provides an overview; zoom back in to read small text and pick closely spaced ports. Browser storage limits apply to uploaded media. An exported ZIP is the portable backup. Live collaboration and remote sync are outside this prototype.
