# Transcription check

Tested 5 December 2026 in Chromium 156.0.8078.79 on Linux, over a local static HTTP server. The page had ordinary GitHub Pages isolation (one CPU thread, no shared memory) and allowed only same-origin scripts, workers and connections with WASM compilation. The pinned engine and model in [ASSETS.md](vendor/ASSETS.md) ran with English decoding, temperature 0 and no temperature fallback.

## Single voice

Reference: “I take a screenshot so I can find the platform again.”

The fixture is a 4.145-second fictional utterance generated with the SLT voice in FFmpeg's Flite filter. SHA-256: `c94630ef93e4eaa040c64ce1481e21af623aad301cdfbc777174c573fd152921`. No participant data was used.

The returned transcript matched the reference, with a single segment from 0.000 to 4.000 seconds. The first run took about 9.5 seconds on the test machine and requested only static same-origin files with GET. Importing the skill router did not fetch the model.

To repeat, serve `site/` over HTTP. Open the Studio page and run the following in the browser console. This explicitly loads the 37 MB transcription assets. The check compares the text with its expected wording, checks segment bounds, verifies a silent clip has no words, and stops a second run with an abort signal.

```js
await (await import("./skills/transcribe/fixtures/verify.js")).check()
```

The fixture can be rebuilt with FFmpeg 7.1.5 and libflite.

```sh
ffmpeg -f lavfi -i "flite=text='I take a screenshot so I can find the platform again.':voice=slt" -af 'adelay=300,apad=pad_dur=0.4' -ar 16000 -ac 1 -c:a pcm_s16le platform.wav
```

## Two voices

The bundled [station interview](../../samples/station-interview.webm) was also decoded to a 48 kHz mono signal, resampled to 16 kHz by the router, and transcribed using the same build. The output contained four segments, without names. Compared with the [reference captions](../../samples/station-interview.vtt), the second sentence included “it set platform 4” in place of “It said platform four.” The approximate second segment ran from 2.44 to 6.40 seconds; the reference cue runs from 2.285 to 5.750 seconds. The other turns preserved their words with differences in punctuation.

These synthetic, scripted examples check the path from samples to source-relative text. They provide no accuracy estimate for spontaneous interviews, multiple accents, background noise or simultaneous speakers. Review a passage by listening before attributing or quoting it.
