# Finding the platform

This fictional interview follows a traveller finding a train. The sample contains two English synthetic voices and four illustrated station signs. The board initially shows Westport on platform 4, then changes to 6. The clip has no people on screen. A pose detector can legitimately return no body landmarks.

The Brickbox Studio contributors wrote the questions, replies and signs for this experiment. FFmpeg’s Flite speech filter generated the interviewer with the SLT voice and the participant with RMS. The authored WebVTT captions use the utterance boundaries from the synthesized audio. They are an expected transcript for this fixture, not the output of a speech model.

| File | Contents |
| --- | --- |
| `station-interview.webm` | 640 × 360 video, 12 frames/s, VP9 / Opus mono, 12.588 seconds |
| `station-interview.vtt` | Four timestamped cues with named speakers |
| `station-poster.webp` | The departures sign in the clip |

The fixture supports tests of decoding, timestamp handling, question review and result inspection. Synthesized, clean speech and drawn signs do not establish accuracy on participant recordings, accents, gestures or overlapping speakers. [FFmpeg Flite filter](https://ffmpeg.org/ffmpeg-filters.html#flite) · [WebVTT cue voice spans](https://www.w3.org/TR/webvtt1/#webvtt-cue-voice-span)
