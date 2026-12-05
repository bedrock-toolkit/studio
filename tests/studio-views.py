#!/usr/bin/env python3
"""Check Studio's typed viewers with the bundled recording, text, frame and pitch bricks."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


class Site(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/studio/view-fixture":
            content = (b'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
                       b'<link rel="stylesheet" href="studio.css"><link rel="stylesheet" href="views.css">'
                       b'<main class="shell"></main>')
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(content)
        else:
            super().do_GET()

    def log_message(self, *args):
        pass


SETUP = """async () => {
    const {renderArtifact, renderReview, groupForReview} = await import('./views.js');
    const {loadSample, fromText} = await import('./source.js');
    const {runSkill} = await import('./engine.js');
    const [video, caption] = await loadSample();
    const [turns, sound, frames] = await Promise.all([
        runSkill('turns', caption), runSkill('audio', video), runSkill('frames', video)
    ]);
    const pitch = await runSkill('yin', sound);
    const other = fromText('Unrelated text');
    // Equal slot names and display names give no authority to open the first recording.
    const unrelated = {...video, label:video.label, provenance:{'@id':'urn:uuid:second'}};
    const foreign = {...turns, provenance:{'@id':'urn:uuid:third', 'prov:wasDerivedFrom':{'@id':'urn:uuid:second'}}};
    const artifacts = [video, caption, turns, sound, pitch, frames, unrelated, foreign, other];
    const groups = groupForReview(artifacts);
    if(groups.length !== 3 || !groups[1].artifacts.includes(foreign) || groups[0].artifacts.includes(foreign)) throw Error('Crossed source boundaries');
    const review = (await import('./skills/review/skill.js')).run(video, {options:{layers:
        [caption,pitch,foreign].map(v=>({id:v.provenance['@id'],label:v.label,type:v.type}))}});
    const reviewArt = {id:'urn:fixture:review',type:video.type.replace(/#.+$/,'#InterviewReview'),value:review};
    window.fixture = {renderArtifact, renderReview, artifacts, turns, pitch, frames, other, video, reviewArt, observed:[]};
    document.querySelector('main').append(renderReview(artifacts,{
        onObserve: n => {fixture.observed.push(n); return {...n,id:'urn:note:one'}; }
    }));
}"""


def checks(page):
    player = page.locator("video")
    page.wait_for_function("document.querySelector('video')?.readyState >= 1")
    captions = page.locator('[data-type="InterviewTranscript"]')
    captions.locator("button.rv-turn").nth(1).click()
    assert abs(player.evaluate("p=>p.currentTime") - 2.285) < .02
    assert "board" in captions.locator('[aria-current="time"]').inner_text()
    player.evaluate("p=>p.play()")
    page.wait_for_function("document.querySelector('video').currentTime > 2.7")
    player.evaluate("p=>p.pause()")
    expected = player.evaluate("p=>p.currentTime")
    page.get_by_label("What did you notice?").fill("Revisit the platform number.")
    captions.locator("button.rv-turn").last.click()
    page.get_by_role("button", name="Keep note at").click()
    note = page.evaluate("fixture.observed[0]")
    assert abs(note["start"] - expected) < .05 and note["sourceId"].endswith("#v1")
    page.locator(".rv-saved button").click()
    assert abs(player.evaluate("p=>p.currentTime") - expected) < .05

    curve = page.locator(".rv-curve")
    assert curve.get_attribute("d").count("M") >= 2, "Unvoiced gaps were joined"
    page.locator(".rv-scrub").focus()
    page.keyboard.press("ArrowRight")
    assert player.evaluate("p=>p.currentTime") > expected
    page.locator(".rv-display summary").click()
    page.get_by_role("checkbox", name="Voice pitch").uncheck()
    assert not curve.is_visible()
    page.get_by_role("checkbox", name="Voice pitch").check()
    last_time = page.evaluate("fixture.frames.value.frames.at(-1).time")
    page.locator("button.rv-frame").last.click()
    assert abs(player.evaluate("p=>p.currentTime") - last_time) < .02
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.get_by_label("Review source").select_option("1")
    assert not page.locator(".rv-saved li").count() and not page.locator(".rv-curve").count()
    page.get_by_label("Review source").select_option("2")
    assert "This text has no timestamps." in page.locator("main").inner_text()
    assert page.locator("video, .rv-scrub, button.rv-turn").count() == 0
    page.get_by_label("What did you notice?").fill("Untimed observation.")
    page.get_by_role("button", name="Keep note").click()
    assert page.evaluate("fixture.observed[1].start === null")

    # The same DOM component renders a single artifact and a saved review.
    page.evaluate("""() => {
      const {renderArtifact, artifacts, pitch, reviewArt} = fixture;
      document.querySelector('main').replaceChildren(
        renderArtifact(pitch, {pitchRange:{end:30,top:1200}}),
        renderArtifact(reviewArt,{artifacts}));
    }""")
    assert page.locator("main > studio-artifact-view").first.locator(".rv-axis").inner_text().startswith("1200 Hz")
    stored = page.locator('[data-type="InterviewReview"]')
    assert stored.locator("video, .rv-chart").count() == 2
    assert stored.locator('[data-type="SpeakerTurns"]').count() == 0
    assert "This study is missing" in stored.inner_text()
    assert stored.locator("studio-artifact-view").count() == 3
    page.evaluate("""() => {
      const {renderArtifact, other, turns} = fixture;
      const unknown = {...other, type:'https://example.org/PitchTrack',value:{text:'New kind'}};
      const missing = {...turns, value:{turns:[]}};
      document.querySelector('main').replaceChildren(renderArtifact(unknown),renderArtifact(missing));
    }""")
    assert "Studio has no viewer" in page.locator("main").inner_text() and "New kind" in page.locator("main").inner_text()
    assert "No speaker turns" in page.locator("main").inner_text()
    page.evaluate("""async () => {
      const {renderArtifact, turns} = fixture;
      const {runSkill} = await import('./engine.js');
      const code = await runSkill('code-passages', turns, {options:{annotations:[
        {sourceId:turns.id,turnIndex:1,start:0,end:1,exact:'I',label:'Wayfinding',memo:'Decision point'}
      ]}});
      const exported = await runSkill('export-csv',code);
      document.querySelector('main').replaceChildren(
        renderArtifact(code, {onOpenSource: (_,t) => window.clickedAt=t}),
        renderArtifact(exported)
      );
    }""")
    page.get_by_role("button", name="Wayfinding", exact=False).click()
    assert abs(page.evaluate("window.clickedAt") - 2.285) < .02, "Used character offsets for a recording time"
    with page.expect_download() as downloaded:
        page.get_by_role("button", name="Download coded-passages.csv").click()
    assert downloaded.value.suggested_filename == "coded-passages.csv"
    assert "Decision point" in Path(downloaded.value.path()).read_text()
    page.evaluate("""() => {
      const {renderReview, artifacts, video} = fixture;
      document.querySelector('main').replaceChildren(renderReview(artifacts,{startAt:{sourceId:video.provenance['@id'],time:5.5},
        onObserve(){throw Error('Storage unavailable');}}));
    }""")
    page.wait_for_function("Math.abs(document.querySelector('video').currentTime-5.5)<.05")
    page.get_by_label("What did you notice?").fill("Unsaved observation")
    page.get_by_role("button", name="Keep note at").click()
    assert "couldn’t be kept" in page.locator(".rv-form [role=status]").inner_text()
    assert page.get_by_label("What did you notice?").input_value() == "Unsaved observation"


def main():
    directory = Path(__file__).resolve().parents[1] / "site"
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Site, directory=directory)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = f"http://127.0.0.1:{server.server_port}"
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=which("chromium"))
                for width in [1280, 390]:
                    page = browser.new_page(viewport={"width": width, "height": 850})
                    errors = []
                    page.on("pageerror", lambda e: errors.append(str(e)))
                    page.on("request", lambda r: errors.append(r.url) if
                            urlsplit(r.url).scheme not in {"blob", "data"} and
                            (not r.url.startswith(origin + "/") or r.method != "GET") else None)
                    page.goto(origin + "/studio/view-fixture")
                    page.evaluate(SETUP)
                    checks(page)
                    assert not errors, errors
                    page.close()
                    print(f"{width}px: playback, provenance, pitch gaps, keyboard seek, frames, review index, notes, fallback passed")
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
