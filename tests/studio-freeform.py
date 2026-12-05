"""Follow a desktop file through loose bricks and into a visible nested folder."""
import csv
import re
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from inline_controls import blank_rect, rect


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def desktop_drop(page, point, paths):
    # Chromium supplies real disk-backed File objects to the same input path as Explorer.
    session = page.context.new_cdp_session(page)
    try:
        for event in ("dragEnter", "dragOver", "drop"):
            session.send("Input.dispatchDragEvent", {
                "type": event, "x": point["x"], "y": point["y"],
                "data": {"items": [], "files": [str(path) for path in paths], "dragOperationsMask": 1},
            })
    finally:
        session.detach()


def kind(page, name):
    return page.locator(f'#board-items .board-item[data-kind="{name}"]')


def brick(page, skill):
    return page.locator(f'#board-items .board-item[data-kind="flow-brick"][data-skill="{skill}"]')


def loose_file(page, name):
    return kind(page, "board-file").filter(has_text=name)


def saved(page):
    expect(page.locator("#board-local-status")).to_have_attribute("data-state", "saved", timeout=25000)


def assert_inside(child, parent):
    c, p = rect(child), rect(parent)
    assert c["left"] >= p["left"] and c["top"] > p["top"], (c, p)
    assert c["left"] + c["width"] <= p["left"] + p["width"] + 1, (c, p)
    assert c["top"] + c["height"] <= p["top"] + p["height"] + 1, (c, p)


def assert_endpoints(first, last):
    inlet, start = first.locator(".nf-inlet").bounding_box(), first.locator(".nf-face").bounding_box()
    finish, tray = last.locator(".nf-face").bounding_box(), last.locator(".nf-tray").bounding_box()
    assert inlet and tray and start and finish
    assert inlet["x"] + inlet["width"] <= start["x"] + 1, (inlet, start)
    assert tray["x"] >= finish["x"] + finish["width"] - 1, (finish, tray)
    for endpoint, face in ((inlet, start), (tray, finish)):
        assert abs(endpoint["y"] + endpoint["height"]/2 - face["y"] - face["height"]/2) <= 1


def create_folder(page, name, parent=None):
    if parent:
        parent.focus()
        parent.get_by_role("button", name=re.compile("New subfolder", re.I)).click()
    else:
        page.locator('[data-board-tool="folder"]').click()
    dialog = page.locator("dialog[open]")
    dialog.get_by_label("Folder name").fill(name)
    dialog.get_by_role("button", name="Create folder", exact=True).click()
    item = kind(page, "file-folder").filter(has_text=name)
    expect(item).to_be_attached()
    return item


def exercise(page, base, site, directory):
    page.goto(base + "/studio/")
    audio, transcribe = brick(page, "audio"), brick(page, "transcribe")
    expect(audio).to_be_visible()
    expect(transcribe).to_be_visible()
    expect(page.locator(".bm-card, #machine-select, [data-board-tool=machine]")).to_have_count(0)
    expect(audio.locator(".nf-inlet")).to_be_visible()
    expect(transcribe.locator(".nf-inlet")).to_be_hidden()
    expect(transcribe.locator(".nf-tray")).to_be_visible()

    assert_endpoints(audio, transcribe)

    # Each file lands on the canvas in its own tile. A slide deck and an interview
    # arriving together must not become one folder, nor start any processing.
    clip = directory / "Field interview.webm"
    clip.write_bytes((site / "studio/samples/station-interview.webm").read_bytes())
    paper = directory / "Research brief.pdf"
    paper.write_bytes(b"%PDF-1.4\n%%EOF\n")
    folder_count = kind(page, "file-folder").count()
    desktop_drop(page, blank_rect(page), [clip, paper])
    recording, brief = loose_file(page, clip.name), loose_file(page, paper.name)
    expect(recording).to_be_attached()
    expect(brief).to_be_attached()
    expect(kind(page, "file-folder")).to_have_count(folder_count)
    expect(page.locator(".nf-file")).to_have_count(0)
    for tile in (recording, brief):
        pos = rect(tile)
        assert pos["left"] % 16 == pos["top"] % 16 == 0, pos

    # Passing a file on does not move its source away. The real sample yields timed words.
    page.locator("#board-fit").click()
    audio.locator(".nf-keep input").check()
    recording.locator(".bf-file").drag_to(audio.locator(".nf-inlet"))
    wav = transcribe.locator(".nf-file").filter(has_text=re.compile(r"\.wav\b", re.I))
    vtt = transcribe.locator(".nf-file").filter(has_text=re.compile(r"\.vtt\b", re.I))
    expect(wav).to_be_visible(timeout=60000)
    expect(audio.locator(".nf-tray")).to_be_hidden()
    expect(vtt).to_be_visible(timeout=180000)
    expect(recording).to_be_visible()

    area = blank_rect(page)
    page.mouse.click(area["x"], area["y"])
    page.locator('[data-board-tool="method"]').click()
    page.locator('#board-library [data-skill="pitch"]').click()
    pitch = brick(page, "pitch")
    expect(pitch.locator(".nf-inlet")).to_be_attached()
    page.locator("#board-fit").click()
    assert_endpoints(pitch, pitch)
    wav.drag_to(pitch.locator(".nf-inlet"))
    trace = pitch.locator(".nf-file").filter(has_text=re.compile(r"\.csv\b", re.I))
    expect(trace).to_be_visible(timeout=90000)
    expect(wav).to_be_attached()
    trace.click()
    dialog = page.locator("dialog[open]")
    with page.expect_download() as downloading:
        dialog.get_by_role("button", name=re.compile("Download")).click()
    with downloading.value.path().open(newline="") as stream:
        points = list(csv.DictReader(stream))
    assert len(points) > 100 and any(float(row["pitch_hz"] or 0) > 0 for row in points)
    page.keyboard.press("Escape")

    outer = create_folder(page, "Fieldwork")
    inner = create_folder(page, "Visit 2", parent=outer)
    assert_inside(inner, outer)
    pitch.focus()
    result_name = trace.locator(".nf-file-caption > span").inner_text()
    pitch.locator(".nf-send-folder").first.click()
    page.locator("dialog[open]").get_by_role("button", name="Fieldwork / Visit 2").click()
    filed = loose_file(page, result_name)
    expect(filed).to_be_attached()
    assert_inside(filed, inner)

    # Move the containing folder with the keyboard. Its subfolder and file travel together.
    before = [rect(item) for item in (outer, inner, filed)]
    outer.press("Shift+ArrowRight")
    after = [rect(item) for item in (outer, inner, filed)]
    dx = after[0]["left"] - before[0]["left"]
    assert dx > 0 and dx % 16 == 0, (before, after)
    assert all(a["left"]-b["left"] == dx for a, b in zip(after, before)), (before, after)

    saved(page)
    page.reload()
    expect(recording).to_be_attached()
    expect(trace).to_be_attached()
    expect(filed).to_be_attached()
    assert_inside(filed, inner)
    assert_inside(inner, outer)
    assert [rect(item) for item in (outer, inner, filed)] == after
    recording.focus()
    recording.locator(".bf-file").press("Enter")
    dialog = page.locator("dialog[open]")
    expect(dialog.locator("video")).to_be_visible()
    assert dialog.locator("video").evaluate("""video => new Promise(resolve => {
        if (video.readyState >= 1) resolve(video.duration);
        else { video.onloadedmetadata = () => resolve(video.duration); video.onerror = () => resolve(0); }
    })""") > 12
    page.keyboard.press("Escape")


def phone_check(page, base):
    # Both the old bookmark and Studio's ordinary entry lead to the same board.
    page.goto(base + "/studio/board.html#machines")
    audio = brick(page, "audio")
    expect(audio).to_be_visible()
    expect(page.locator("#machine-select, .bm-card")).to_have_count(0)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert_endpoints(audio, brick(page, "transcribe"))
    audio.focus()
    audio.locator(".nf-inlet").tap()
    picker = page.locator("dialog[open]")
    expect(picker.get_by_role("button", name=re.compile(r"station-interview\.webm", re.I))).to_be_visible()
    page.keyboard.press("Escape")
    expect(picker).to_have_count(0)


def main():
    site = Path(__file__).resolve().parents[1] / "site"
    handler = partial(Quiet, directory=site)
    with TemporaryDirectory() as working, ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            base = f"http://127.0.0.1:{server.server_port}"
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=which("chromium"))
                errors = []
                desktop = browser.new_page(viewport={"width": 1440, "height": 940})
                desktop.on("pageerror", lambda e: errors.append(str(e)))
                exercise(desktop, base, site, Path(working))
                phone = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True)
                phone.on("pageerror", lambda e: errors.append(str(e)))
                phone_check(phone, base)
                assert not errors, errors
                browser.close()
        finally:
            server.shutdown()
    print("Verified loose desktop file drop, native connected bricks, two-stage WAV handoff, "
          "timed transcript and pitch CSV, nested folder filing, snap, persisted files, and touch picker.")


if __name__ == "__main__":
    main()
