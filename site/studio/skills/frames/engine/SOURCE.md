# FFmpeg WebAssembly engine

This directory distributes the single-thread ESM loader and gzip-compressed binary from `@ffmpeg/core@0.12.10`. FFmpeg and its codecs execute locally as WebAssembly compiled from C and C++. The checked-in binary is only repacked with gzip. The JS loader is byte-identical to the package’s ESM loader. Only the engine files are third-party distribution artifacts.

- [Complete ffmpeg.wasm build sources at the release revision](https://github.com/ffmpegwasm/ffmpeg.wasm/tree/71aa99d37c02a7b4c435275ca9ef50e612f6efa1) include the build scripts, JS/WASM bindings and [Dockerfile with source locations and revisions for FFmpeg and each library](https://github.com/ffmpegwasm/ffmpeg.wasm/blob/71aa99d37c02a7b4c435275ca9ef50e612f6efa1/Dockerfile). The build uses FFmpeg n5.1.4 and Emscripten 3.1.40.
- [Corresponding FFmpeg source](https://github.com/FFmpeg/FFmpeg/tree/n5.1.4). The [upstream release archive](https://github.com/ffmpegwasm/ffmpeg.wasm/archive/71aa99d37c02a7b4c435275ca9ef50e612f6efa1.tar.gz) contains the instructions for obtaining its component sources.
- [Versioned npm bundle](https://registry.npmjs.org/@ffmpeg/core/-/core-0.12.10.tgz). The npm package declares [GPL-2.0-or-later](./COPYING). Copyright belongs to the contributing FFmpeg, ffmpeg.wasm and codec authors.
- [Recreate the Studio bundle](../../prepare-media.py) with Python 3 and Node.js. The script checks the upstream package hash before copying files. It does not rebuild FFmpeg from C.
