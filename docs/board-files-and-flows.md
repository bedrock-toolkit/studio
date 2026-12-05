# Files and flows on the board

Drop the station recording onto the left of **Take out the sound**. With **Also output audio** selected, the WAV appears in the tray as soon as the first brick finishes. Drag it into a pitch brick while the interview is being transcribed. The transcript arrives in the same tray.

## On the board

- Drop files or a directory from your computer onto the canvas. A directory keeps its hierarchy, including empty folders. Drop it on a brick instead to process its compatible files.
- Choose **Templates** on the shelf to add a framed flow. Its individual bricks can be moved, connected and removed. The frame fits the steps and their trays. Type straight onto a note or title.
- Use the settings on a brick to name its output. On **Take still frames**, choose how many pictures to extract. The result is a folder. You can open or file the pictures individually.
- Use **Move to folder** to relocate a result or **Copy to folder** to keep both. Dragging a loose file moves it, and Ctrl-dragging copies it. **Empty tray** clears the results in that tray. Copies already filed elsewhere survive.
- The extension usually identifies a recording or image. Open an **Unknown** text, Markdown, JSON or CSV file to say what it contains. The original bytes stay available. A timestamped transcript can be converted to a transcript file with captions. Plain speech without timings cannot supply real cue times.

## Projects

Click the project name to start a new board, rename this one or switch to another. **Saved in this browser** identifies a local browser copy. On browsers that support directory access, choose **Save to folder…** to link a directory. The status names the directory after a successful write. Use **Open project folder…** to reopen a saved project. A study ZIP remains available for transferring work between browsers.

A linked directory contains the project manifest, the files on the board and the output files. Still frames appear as ordinary image files in a folder. Retain the manifest and the Brickbox data directory to reopen the entire board, including its wiring. Use **Open project folder…** after editing files outside Studio. New files under `Files/` appear on the board. An edited input keeps its earlier version, while an edited output becomes a separate file under **From disk** and the brick retains its original result. Existing studies retain their identifiers and source links. Factory bricks declare their input and output extensions in plain JSON.

## Verification

- [Board interaction](../tests/studio-freeform.py) covers a desktop file drop, audio-to-transcript and audio-to-pitch runs, nested filing, and a 390px touch viewport.
- [Folders](../tests/studio-folder-transfer.py), [trays](../tests/studio-brick-trays.py) and [file types](../tests/studio-file-kinds.py) exercise real folders and image results, copy and move, shared outputs, empty trays, file interpretation and timed captions.
- [Projects](../tests/studio-projects.py) exercises independent projects, disk reads and writes with browser directory handles, including conflicting changes. The test substitutes a browser-private directory for the native folder picker.
- [Factory](../tests/studio-factory.py) and [Factory on the board](../tests/studio-factory-board.py) cover JavaScript and WebAssembly, downloadable packages, a real file handoff and running a backed-up brick in a fresh browser profile.
- [Older workbenches](../tests/studio-import-workbench.py) and [board archives](../tests/board-model.py) cover migration and portable copies.

The initial board, Factory, home page and field guide passed automated axe WCAG A/AA checks at 390px and 1440px with no horizontal page overflow. The phone checks use browser emulation. The desktop drag checks use Chromium’s operating-system file event path. The button-based directory picker supplies files and their paths. To include empty subfolders as well, drag the directory onto the board. Native Windows Explorer and physical phones remain untested.
