# Brick Factory

A brick takes a file and returns a file. Choose **Use the word-count example** to test a complete JavaScript brick on a short field note. Replace the code, give the brick its name and file extensions, then test it on your own file. **Add to board** installs that tested version in this browser.

## Package files

The Factory generates an Agent Skills `SKILL.md` and a Brickbox `skill.json`. The latter records the runtime, entry file, author, accepted extensions and output extension. Add a reference and limitations before sharing a research method. The **Edit SKILL.md and skill.json** control lets you edit both documents. Validation checks their names and descriptions agree.

Download a ZIP, or choose **Save to folder** in browsers supporting directory write access. Saving makes a new subfolder and keeps existing packages. To revise a package, drop its folder or downloaded ZIP back into the Factory. Folder drops use browser directory access.

A self-contained JavaScript module exports `run(file)`. It can return text, bytes, a Blob or a File. A standalone precompiled WebAssembly module exports a memory, `alloc(size)`, `run(pointer, size)` and `result_len()`. The function receives input bytes in that memory and returns the output address. `result_len()` gives the number of output bytes. The companion JavaScript file in the package lets applications call the module outside Studio. Modules using external imports, including WASI, need a compatible build. The Factory does not compile source languages.

## Execution

Both the Factory and the board run the same package in a worker inside a sandboxed, opaque-origin iframe. Only the chosen file and code enter the runner. Its content security policy blocks network access. The host can stop the run, limits code to 8 MiB and input/output files to 32 MiB, and stops waiting after 15 seconds. The browser manages worker memory. Each installation is identified by its content, including the code and method description. The file test establishes that a brick ran on the chosen input. Scientific validation belongs in the method documentation.

Run `python tests/studio-factory.py` from the repository root to exercise JavaScript, the compiled echo fixture, editing both files, package round trips, sandbox isolation and mobile controls.
