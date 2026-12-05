# Sound extraction checks

Verified in Chromium 156.0.8078.79 on Debian, serving the static Studio under its own Content Security Policy on 5 December 2026.

- The bundled 640 × 360 VP9/Opus interview decoded to 201,272 Float32 mono samples at 16,000 Hz. The decoded sound lasts 12.5795 seconds. The media container reports 12.588 seconds. The recorded maximum amplitude in the second second was 0.396. This exercises the full media-to-samples route, including more than one mixer block.
- A generated little-endian PCM WAV (16 kHz, 0.2 seconds, stereo) alternated opposite values, +10,000 and −10,000, in its channels. After browser decoding and WASM mixing, all 3,200 outputs matched an independent sample-by-sample arithmetic mean. The largest residual was 0.00000465, within one 16-bit PCM quantization step.
- File imports distinguished an audio-only WAV from a WebM with images. The WebVTT path read timestamps, named speakers, escaped ampersands and overlapping cues; it left an unnamed speaker unknown. Plain text retained indentation and line breaks. Empty files, unsupported types, broken video data, backwards caption times and pre-aborted imports were rejected.
- A Chromium MediaRecorder canvas produced a silent WebM without a finite duration header. The source loader recovered a duration of 0.702 seconds. Running the audio brick returned a readable missing-track message. All seven RDFa methodology claims loaded through the Studio method-card reader.

These fixtures check decoding and channel arithmetic. They do not measure intelligibility, transcription accuracy, research validity or portability across browser codecs.

The bundled WebM SHA-256 is `e30d7442c467299f474a98fbfe15e222f4f4648ba384db69e6c8b8753dfccfcf`. The WABT 1.0.39 mixer SHA-256 is `7e0f343c5efa2cdc7fc9f970eef88ff25fe91f51591f3dd762e35b0e72759fa4`.
