# Files and flows on the board

The sample starts with a recording beside two connected bricks, **Take out the sound** and **Transcribe speech**. Drop the recording onto the inlet on the left. The original stays in place. The transcript appears in the tray on the right. With **Keep audio file** checked, the WAV arrives in that same tray as soon as the first brick finishes. You can drag it into another flow while transcription continues.

## What the shapes mean

- A file tile shows something you can open or use. Dropping several files from your computer onto empty canvas makes one tile per file.
- A brick does a job. Connect its output port to a compatible input port. Each first brick gets a drop area on its left, and each last brick gets a tray on its right. A single brick has both. Disconnecting a wire restores the inlet and tray at the new ends.
- A frame gives nearby steps a name and moves them together. Processing follows the wires. You can move a brick outside its frame and keep the connection.
- A folder holds files. Its title and contents stay visible together, including any folders inside it. Use **Send to folder** on a result, or drag a file tile into the folder. Moving the folder moves its contents. Loose tiles and bricks snap to the board grid.
- You decide when a flow runs by dropping or choosing a file. You can inspect a result before using it again, and download it in its own format.

Studio saves in the current browser. A study ZIP carries the board, files, method connections and results. Its linked-data index includes folder memberships and source identifiers. On first opening an older workbench, Studio brings its files and saved recipes onto the board. The recipes become frames with individual bricks.

## Verification

The [freeform browser test](../tests/studio-freeform.py) drops two disk-backed files onto the canvas in Chromium, sends the video through the sample flow, and drags the resulting WAV directly into a pitch brick. It reads the downloaded pitch CSV, files that result in a nested folder and reloads the board. It also checks the placement of the inlet and tray on desktop and at 390px. The [import test](../tests/studio-import-workbench.py) covers older data and interrupted saves. The [board model tests](../tests/board-model.py) cover relationships and archive round trips.

The initial board also passed axe’s automated WCAG A and AA checks at 1440px and 390px. The phone check uses browser emulation. The desktop drop uses Chromium's operating-system file event path. Neither check exercises Windows Explorer itself or a physical phone. Folders organize this browser's copies of files. They do not sync changes back to folders on disk.
