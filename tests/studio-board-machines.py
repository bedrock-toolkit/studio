"""Use reusable machines on the same board with real files, pointer dragging and keyboard input."""
import csv
import io
import re
import wave
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import expect, sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def wrapper(page, recipe):
    return page.locator(f'.board-item[data-kind="machine"][data-recipe="{recipe}"]')


def results(machine, extension):
    return machine.locator(".bm-tray .bm-file").filter(has_text=re.compile(r"\." + extension + r"\b", re.I))


def position(item):
    return item.evaluate("node => [node.style.left, node.style.top]")


def saved(page):
    expect(page.locator("#board-local-status")).to_have_attribute("data-state", "saved", timeout=20000)


def drop_recording(page, inlet):
    # A Chromium file drag uses the same DataTransfer.files path as a drag from the desktop.
    video = Path(__file__).resolve().parents[1] / "site/studio/samples/station-interview.webm"
    box = inlet.bounding_box()
    drag = {
        "x": box["x"] + box["width"] / 2,
        "y": box["y"] + box["height"] / 2,
        "data": {"items": [], "files": [str(video)], "dragOperationsMask": 1},
    }
    session = page.context.new_cdp_session(page)
    try:
        for event in ("dragEnter", "dragOver", "drop"):
            session.send("Input.dispatchDragEvent", {"type": event, **drag})
    finally:
        session.detach()


def exercise(page, url):
    # Change an existing board first. Visiting the machines entry must preserve its objects.
    page.goto(url)
    note = page.locator('.board-item[data-kind="note"]').first
    expect(note).to_be_attached()
    before = position(note)
    note.press("ArrowRight")
    assert position(note) != before
    note_position = position(note)
    saved(page)
    page.goto(url + "#machines")

    cards = page.locator('.board-item[data-kind="machine"]')
    prepare, pitch = wrapper(page, "prepare"), wrapper(page, "pitch")
    expect(cards).to_have_count(2)
    assert position(note) == note_position
    expect(prepare.locator(".bm-tray .bm-file")).to_have_count(0)
    expect(pitch.locator(".bm-tray .bm-file")).to_have_count(0)
    left, right = prepare.bounding_box(), pitch.bounding_box()
    assert left["x"] + left["width"] <= right["x"] + 1, (left, right)
    assert abs(left["y"] - right["y"]) <= 2, (left, right)
    for card in (prepare, pitch):
        expect(card.locator(".bm-inlet")).to_be_in_viewport(ratio=1)

    drop_recording(page, prepare.locator(".bm-inlet"))
    audio = results(prepare, "wav")
    expect(audio).to_have_count(1, timeout=60000)
    # This is a real pointer drag between on-screen DOM elements; neither graph is wired.
    audio.drag_to(pitch.locator(".bm-inlet"))
    trace = results(pitch, "csv")
    expect(trace).to_have_count(1, timeout=90000)
    expect(results(prepare, "vtt")).to_have_count(1, timeout=180000)
    expect(prepare.locator(".bm-tray .bm-file")).to_have_count(2)
    expect(pitch.locator(".bm-tray .bm-file")).to_have_count(1)

    audio.press("Enter")
    dialog = page.get_by_role("dialog").filter(has=page.get_by_role("button", name=re.compile("Send to .*pitch", re.I)))
    dialog.get_by_role("button", name=re.compile("Send to .*pitch", re.I)).press("Enter")
    expect(trace).to_have_count(2, timeout=90000)
    expect(audio).to_have_count(1)
    expect(results(prepare, "csv")).to_have_count(0)

    trace.first.click()
    dialog = page.get_by_role("dialog").filter(has=page.get_by_role("button", name=re.compile("Download", re.I)))
    with page.expect_download() as downloaded:
        dialog.get_by_role("button", name=re.compile("Download", re.I)).click()
    with downloaded.value.path().open(newline="") as stream:
        points = list(csv.DictReader(stream))
    assert len(points) > 100 and any(float(row["pitch_hz"] or 0) > 0 for row in points)
    page.keyboard.press("Escape")

    before = position(pitch)
    pitch.press("ArrowRight")
    assert position(pitch) != before
    positions = [position(prepare), position(pitch)]
    saved(page)
    page.reload()
    expect(cards).to_have_count(2)
    expect(results(prepare, "vtt")).to_have_count(1)
    expect(audio).to_have_count(1)
    expect(trace).to_have_count(2)
    assert [position(prepare), position(pitch)] == positions
    assert position(note) == note_position

    # A second instance of the same recipe has its own settings and an empty tray.
    page.get_by_role("button", name="Add a machine", exact=True).click()
    page.get_by_role("dialog").get_by_role("button", name="Prepare an interview", exact=True).click()
    expect(cards).to_have_count(3)
    copies = wrapper(page, "prepare")
    added = copies.last
    added.get_by_role("button", name="Edit bricks").click()
    editor = page.get_by_role("dialog", name="Edit bricks")
    editor.get_by_label("Machine name").fill("Take interview audio")
    editor.get_by_role("button", name="Remove last brick").click()
    editor.get_by_role("button", name="Save machine").click()
    expect(added).to_contain_text("Take interview audio")
    expect(added.locator(".bm-step")).to_have_count(1)
    expect(added.locator(".bm-file")).to_have_count(0)
    expect(copies.first.locator(".bm-step")).to_have_count(2)
    expect(results(copies.first, "vtt")).to_have_count(1)
    saved(page)
    page.reload()
    expect(added).to_contain_text("Take interview audio")
    expect(added.locator(".bm-step")).to_have_count(1)
    expect(copies.first.locator(".bm-tray .bm-file")).to_have_count(2)


def phone_fallback(page, url):
    page.goto(url + "#machines")
    prepare = wrapper(page, "prepare")
    expect(prepare).to_be_attached()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    prepare.focus()
    inlet = prepare.locator(".bm-inlet")
    inlet.tap()
    picker = page.get_by_role("dialog").filter(has=page.get_by_role("button", name=re.compile(r"station-interview\.webm", re.I)))
    expect(picker.get_by_role("button", name=re.compile(r"station-interview\.webm", re.I))).to_be_visible()
    page.keyboard.press("Escape")
    expect(picker).to_have_count(0)
    expect(prepare.locator(".bm-file")).to_have_count(0)

    # Touch users can hand a result to the next machine through the preview.
    # Silence keeps this second run short and exercises a legitimate empty transcript.
    wav = io.BytesIO()
    with wave.open(wav, "wb") as stream:
        stream.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
        stream.writeframes(bytes(32000))
    inlet.tap()
    with page.expect_file_chooser() as chosen:
        picker.get_by_role("button", name="Choose from device").tap()
    chosen.value.set_files({"name": "Empty room.wav", "mimeType": "audio/wav", "buffer": wav.getvalue()})
    audio = results(prepare, "wav")
    expect(audio).to_have_count(1)
    audio.tap()
    page.get_by_role("button", name=re.compile("Send to .*pitch", re.I)).tap()
    trace = results(wrapper(page, "pitch"), "csv")
    expect(trace).to_have_count(1, timeout=60000)
    expect(trace).to_be_in_viewport()
    expect(audio).to_have_count(1)


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1] / "site"
    handler = partial(Quiet, directory=root)
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            url = f"http://127.0.0.1:{server.server_port}/studio/board.html"
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=which("chromium"))
                errors = []
                desktop = browser.new_page(viewport={"width": 1440, "height": 940})
                desktop.on("pageerror", lambda error: errors.append(str(error)))
                exercise(desktop, url)
                phone = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True)
                phone.on("pageerror", lambda error: errors.append(str(error)))
                phone_fallback(phone, url)
                assert not errors, errors
                browser.close()
        finally:
            server.shutdown()
    print("Verified side-by-side board machines, real WAV handoff and pitch CSV, keyboard reuse, saved positions, and the touch file picker.")
