"""Verify the bundled Praat and FFmpeg bricks with Python Playwright and local Chromium."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import sync_playwright


class StaticSite(SimpleHTTPRequestHandler):
    def end_headers(self):
        # Apply the same restrictions to worker scripts too, even on a plain local server.
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; "
                         "worker-src 'self'; media-src 'self' blob:; img-src 'self' data:")
        super().end_headers()

    def log_message(self, *args):
        pass


CHECK = """
async () => {
  const pitch = await import('./pitch/skill.js');
  const frames = await import('./frames/skill.js');
  const audio = await import('./audio/skill.js');
  const ns = 'https://bedrock-toolkit.github.io/studio/studio/vocab#';
  const sound = {type: ns+'AudioSamples', value: {
    samples: Float32Array.from({length: 16000}, (_, i) =>
      i < 8000 ? 0.4 * Math.sin(2 * Math.PI * 200 * i / 16000) : 0),
    sampleRate: 16000,
  }};
  const yin = await import('./yin/skill.js');
  const alternate = await yin.run(sound);
  const measured = await pitch.run(sound);
  const voiced = measured.points.filter(({time}) => time > 0.1 && time < 0.4);
  const silent = measured.points.filter(({time}) => time > 0.7);
  const blob = await (await fetch('../samples/station-interview.webm')).blob();
  const video = {type: ns+'InterviewVideo', value: {blob, duration:12.588}};
  const shots = (await frames.run(video)).frames;
  const sizes = await Promise.all(shots.map(async ({url}) => {
    const img = new Image(); img.src = url; await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  }));
  const pcm = await audio.run(video);
  const track = await pitch.run({type:ns+'AudioSamples', value:pcm});
  async function failure(task) {
    try { await task; return ''; } catch (error) { return error.name + ': ' + error.message; }
  }
  const controller = new AbortController();
  const pending = pitch.run(sound, {signal:controller.signal});
  controller.abort();
  return {
    yinVoiced: alternate.points.filter(p => p.time > 0.1 && p.time < 0.4).map(p => p.hz),
    yinSilent: alternate.points.filter(p => p.time > 0.7).map(p => p.hz),
    voiced: voiced.map(({hz}) => hz), silent: silent.map(({hz}) => hz),
    times: shots.map(({time}) => time), sizes,
    uniqueFrames: new Set(shots.map(({url}) => url)).size,
    pitchFrames: track.points.length, voicedFrames: track.points.filter(({hz}) => hz !== null).length,
    cancelled: await failure(pending), wrongType: await failure(frames.run(sound)),
    badMedia: await failure(frames.run({type: ns+'InterviewVideo',
        value: {blob:new Blob(['invalid']), duration:1}})),
  };
}
"""


def main():
    directory = Path(__file__).resolve().parents[1] / "site"
    handler = partial(StaticSite, directory=str(directory))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=which("chromium"))
                page = browser.new_page()
                page.goto(f"http://127.0.0.1:{server.server_port}/studio/skills/")
                result = page.evaluate(CHECK)
                assert result["voiced"] and all(abs(hz - 200) < 1 for hz in result["voiced"])
                assert result["silent"] and all(hz is None for hz in result["silent"])
                assert result["yinVoiced"] and all(abs(hz - 200) < 1 for hz in result["yinVoiced"])
                assert result["yinSilent"] and all(hz is None for hz in result["yinSilent"])
                expected = [0.007, 6.340, 10.757]
                assert len(result["times"]) == 3 and result["uniqueFrames"] == 3
                assert all(abs(a - b) < 0.001 for a, b in zip(result["times"], expected))
                assert result["sizes"] == [[480, 270]] * 3
                assert 0 < result["voicedFrames"] < result["pitchFrames"]
                assert result["cancelled"].startswith("AbortError:")
                assert "video recording" in result["wrongType"]
                assert "couldn’t read a video track" in result["badMedia"]
                print(f"Chromium {browser.version} passed. Frame times: {result['times']}; "
                      f"voiced pitch points: {result['voicedFrames']} of {result['pitchFrames']}.")
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
