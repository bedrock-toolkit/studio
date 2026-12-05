# Drop a file into a machine

The [machine workbench](https://bedrock-toolkit.github.io/studio/studio/) asks whether a researcher can tell what will run, what came out, and which files they have chosen to keep. Dropping a file starts one pass through a reusable chain. The file picker on the inlet does the same job with a keyboard or touch screen. Only a deliberate choice of input starts processing.

## Where the files go

A folder holds the original material. A machine holds a sequence of typed bricks. Arrows mark the order in which those bricks use each other’s results. When a file arrives at a specific brick, processing starts there if its type fits. The inlet finds the first brick that accepts it.

The last brick delivers a file to a shared output tray. An earlier brick can deliver a file as well if its **Keep** box was selected. Otherwise its result is passed along in memory. The tray stays visible when switching machines, so a researcher can listen to an extracted WAV, drop it directly onto the pitch brick, then collect either result. Selecting a result opens its contents and the names of the source and bricks used. Filing the result in a folder keeps its identity. Downloading gives the researcher an ordinary file.

The tray survives a page reload in the same browser. Browser storage and device capacity set the practical limit. Downloading is how a researcher keeps a copy outside Studio. Existing studies and the manual review, coding and study archive tools remain available on the [freeform board](https://bedrock-toolkit.github.io/studio/studio/board.html). The two workspaces keep separate browser storage.

## Checks

The [browser test](../tests/studio-machines.py) exercises the default page with the bundled 12.588-second fictional station video. It runs the audio and Whisper bricks, checks the WAV duration and the timed WebVTT download, files the transcript, reuses the same machine on a second recording, and sends an unfiled audio result to the pitch brick. It also checks reload, a custom machine, empty and incompatible files, and the 390px file picker. The authored sample captions are separate from the machine’s Whisper output.

Desktop and phone checks used Chromium. The first screen was also checked for keyboard operation, touch target size, horizontal overflow, and automated accessibility findings. The workflow demonstrates file handling. The synthetic interview cannot establish transcription quality on participant recordings. This iteration has not been tested with researchers or on physical phones.
