# Praat WebAssembly engine

The pitch brick uses Praat 6.4.62, by Paul Boersma and David Weenink. The `praat-wasm@6.4.6200` port compiles the C++ application engine and bindings to single-thread WebAssembly. Copyright belongs to the contributing Praat, port and library authors.

- [Complete corresponding source](https://github.com/reynoldsnlp/praat.github.io/tree/f2da7c33e1ae99cb134251cbd90b5e5fecf2e4cc), including the bundled third-party source, [WebAssembly build script](https://github.com/reynoldsnlp/praat.github.io/blob/f2da7c33e1ae99cb134251cbd90b5e5fecf2e4cc/Makefile.wasm), and [downloadable source archive](https://github.com/reynoldsnlp/praat.github.io/archive/f2da7c33e1ae99cb134251cbd90b5e5fecf2e4cc.tar.gz).
- [Original npm package](https://registry.npmjs.org/praat-wasm/-/praat-wasm-6.4.6200.tgz). The package declares [GPL-3.0-or-later](./COPYING).
- Studio modification (5 December 2026): the shipped JS replaces runtime code generation for Embind function signatures with the same factories emitted ahead of time. This allows strict Content Security Policy. The WASM bytes are unchanged after decompression. [Recreate these files](../../prepare-media.py) with Python 3 and Node.js. The packaging script verifies the upstream archive digest. It does not recompile Praat from C++.
