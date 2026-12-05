# Drop a file into a machine

> Historical design notes. The [current board](board-files-and-flows.md) replaced both machine interfaces.

The machine workbench asks whether a researcher can tell what will run, what came out, and which files they have chosen to keep. Dropping a file starts one pass through a reusable chain. The file picker on the inlet does the same job with a keyboard or touch screen. Only a deliberate choice of input starts processing.

## Two machines on one board

The [freeform board](https://bedrock-toolkit.github.io/studio/studio/board.html#machines) opens the two starter machines side by side the first time you follow the link. The interview machine keeps its intermediate WAV so you can use the pitch machine as soon as the audio is ready. This handoff is a deliberate action each time. Moving or editing a machine never reprocesses a recording.

Each machine owns its tray. Dropping a result onto another machine passes that exact result along with its source identity. The receiving machine starts at the first brick that accepts it. Its new file appears in its own tray. On touch screens the board opens at a readable scale on the first machine. Opening a result also offers **Send to** for compatible machines, including those outside the current view.

A machine’s position, recipe and files belong to the study and travel in its ZIP backup. The board’s **Add a machine** picker also offers recipes saved in the single-machine workbench. A copy placed on the board can be changed independently. Files already saved in the single-machine workbench remain there.

## Files in the single-machine workbench

A folder holds the original material. A machine holds a sequence of typed bricks. Arrows mark the order in which those bricks use each other’s results. When a file arrives at a specific brick, processing starts there if its type fits. The inlet finds the first brick that accepts it.

The last brick delivers a file to a shared output tray. An earlier brick can deliver a file as well if its **Keep** box was selected. Otherwise its result is passed along in memory. The tray stays visible when switching machines, so a researcher can listen to an extracted WAV, drop it directly onto the pitch brick, then collect either result. Selecting a result opens its contents and the names of the source and bricks used. Filing the result in a folder keeps its identity. Downloading gives the researcher an ordinary file.

The tray survives a page reload in the same browser. Browser storage and device capacity set the practical limit. Downloading is how a researcher keeps a copy outside Studio. Existing studies and the manual review, coding and study archive tools remain available on the [freeform board](https://bedrock-toolkit.github.io/studio/studio/board.html). The two workspaces keep separate browser storage.

## Checks

The [board handoff test](https://github.com/bedrock-toolkit/studio/blob/3f7512e/tests/studio-board-machines.py) runs the station recording through the first machine in Chromium and drags the emitted WAV directly into the second. It checks the pitch CSV contents, distinct trays, saved positions after reload, and the touch and keyboard alternatives. Archive checks cover restoring the audio samples and the pitch file’s source link. Desktop and 390px reviews used Chromium. First-use comprehension and physical-device behavior remain open questions.

The [single-machine browser test](https://github.com/bedrock-toolkit/studio/blob/3f7512e/tests/studio-machines.py) exercises the default page with the bundled 12.588-second fictional station video. It runs the audio and Whisper bricks, checks the WAV duration and the timed WebVTT download, files the transcript, reuses the same machine on a second recording, and sends an unfiled audio result to the pitch brick. It also checks reload, a custom machine, empty and incompatible files, and the 390px file picker. The authored sample captions are separate from the machine’s Whisper output.

Desktop and phone checks used Chromium. The first screen was also checked for keyboard operation, touch target size, horizontal overflow, and automated accessibility findings. The workflow demonstrates file handling. The synthetic interview cannot establish transcription quality on participant recordings. This iteration has not been tested with researchers or on physical phones.
