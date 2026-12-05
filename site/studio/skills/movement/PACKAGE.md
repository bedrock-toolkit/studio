# Movement brick package

The worker loads Google's existing MediaPipe C++ graph as WebAssembly. Inference uses TensorFlow Lite with the CPU delegate and WebGL 2 for image handling. A classic worker runs the synchronous detector away from the interface. The browser decodes the uploaded video via a local Blob URL. The worker receives one transferable ImageBitmap at a time and closes it after each check. Exiting, aborting or failing a run terminates the worker and releases the temporary video URL.

## Files and rights

The ESM API, Emscripten loader and scalar WebAssembly binary are unmodified files from the same npm release. This adapter explicitly chooses the scalar runtime to avoid shipping a second binary. The Lite task archive contains the pose detector and pose landmark models. See the [package metadata](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/0.10.21), [MediaPipe source](https://github.com/google-ai-edge/mediapipe), [Google model release](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task), and [BlazePose GHUM model card](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20BlazePose%20GHUM%203D.pdf). MediaPipe code and the BlazePose model use Apache License 2.0. A copy is in [assets/LICENSE.txt](assets/LICENSE.txt).

To reproduce the assets, unpack `npm pack @mediapipe/tasks-vision@0.10.21` in a temporary directory. Copy `package/vision_bundle.mjs`, `package/wasm/vision_wasm_nosimd_internal.js` and `package/wasm/vision_wasm_nosimd_internal.wasm` into `assets/`. Download the pinned Lite v1 model above as `assets/pose_landmarker_lite.task`. Check the following SHA-256 digests before replacing a file.

| Asset | Bytes | SHA-256 |
| --- | ---: | --- |
| vision_bundle.mjs | 137735 | `40f4123dfcd75cfa58add046919cc6f52fde66f009ff582997c09ba54c6ba27c` |
| vision_wasm_nosimd_internal.js | 204137 | `927def7b465c51b86e4b3060f93646aca4e27121f4b8fc0483786e407ea9cf1f` |
| vision_wasm_nosimd_internal.wasm | 9448638 | `3821ea9b1f7fb8c549ef2a064ef5c85750bf375c545a49fd6eea0df44a95f1f4` |
| pose_landmarker_lite.task | 5777746 | `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a` |

The static files work on an HTTPS static host or localhost. This brick uses `script-src 'self' 'wasm-unsafe-eval'`, `worker-src 'self'`, `connect-src 'self'`, and `media-src blob:`. It needs no cross-origin isolation, SharedArrayBuffer, backend service, or external runtime request.

## Verification

A Chromium 156.0.8078.79 run used its software WebGL 2 implementation, the exact assets above, a same-origin HTTP server and a Blob as input. For the positive fixture, a two-second VP9 video was produced from Google's public [MediaPipe test image](https://storage.googleapis.com/mediapipe-assets/pose.jpg) with the source JPEG's SHA-256 `c8a830ed683c0276d713dd5aeda28f415f10cd6291972084a40d0d8b934ed62b`. The control video contained only black frames.

```sh
ffmpeg -loop 1 -framerate 10 -i pose.jpg -t 2 -vf 'scale=600:-2' -an -c:v libvpx-vp9 -b:v 500k -pix_fmt yuv420p pose.webm
ffmpeg -f lavfi -i color=c=black:s=320x240:r=8 -t 2 -an -c:v libvpx-vp9 -pix_fmt yuv420p blank.webm
```

| Check | Observed |
| --- | --- |
| Positive fixture | At 0.5 and 1.5 s, the model produced 33 landmarks per frame. Its first nose location was approximately x 0.467, y 0.421. |
| Black fixture | The same two sample times were retained with empty landmark arrays and an empty-state explanation. |
| Bundled station interview | Called through Studio’s shared runner at a 390px viewport. All 12 sampled illustrations had empty landmark arrays. The result retained the source ID, had the PoseTrack class and produced a visible empty-state message for callers. All five RDFa categories were read by the method viewer. |
| Cancellation | Aborting when the first picture was due raised AbortError. |
| Network | Only local GETs for the fixtures, adapter, worker, and the four assets appeared; no media upload was requested. |

This exercise checks wiring, sampling and output shapes. The static person fixture cannot establish tracking accuracy. Real interview performance, subgroup effects, desktop Safari, Firefox and physical mobile devices remain unmeasured.
