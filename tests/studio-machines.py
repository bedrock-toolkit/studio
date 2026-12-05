"""Follow real files through a reusable machine in Chromium, including filing and reload."""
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


def drop_from_computer(target, name, mime_type, content):
    """Populate a genuine DataTransfer with a file, as dragging it from Finder would."""
    target.evaluate("""(element, {name, type, bytes}) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File([new Uint8Array(bytes)], name, {type}));
        for (const event of ['dragenter', 'dragover', 'drop']) {
            element.dispatchEvent(new DragEvent(event, {
                bubbles: true, cancelable: true, dataTransfer: transfer,
            }));
        }
    }""", {"name": name, "type": mime_type, "bytes": list(content)})


def silence():
    output = io.BytesIO()
    with wave.open(output, "wb") as stream:
        stream.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
        stream.writeframes(bytes(8000))
    return output.getvalue()


def exercise(page, url):
    page.goto(url)
    folder = page.locator("#folder-files [data-file-id]")
    tray = page.locator("#tray-files [data-file-id]")
    keep_audio = page.locator("#steps .keep input").first
    dialog = page.locator("#machine-dialog")
    input_slot = page.locator("#drop-file")

    expect(folder).to_have_count(1)
    expect(tray).to_have_count(0)
    expect(keep_audio).not_to_be_checked()
    sample_id = folder.first.get_attribute("data-file-id")

    # A name with a video extension and no contents must never start a machine.
    drop_from_computer(input_slot, "Empty interview.webm", "video/webm", b"")
    expect(page.locator("#notice")).to_contain_text(re.compile("empty", re.I))
    expect(tray).to_have_count(0)

    keep_audio.check()
    sample = page.locator(f'#folder-files [data-file-id="{sample_id}"]')
    sample.drag_to(page.locator('#steps .step[data-kind="audio"] .brick'))
    expect(tray).to_have_count(2, timeout=180000)
    expect(folder).to_have_count(1)
    expect(sample).to_be_visible()

    # An intermediate result is a portable WAV retaining the actual clip duration.
    audio = tray.filter(has=page.locator(".file-name", has_text=re.compile(r"\.wav$", re.I)))
    transcript = tray.filter(has=page.locator(".file-name", has_text=re.compile(r"\.vtt$", re.I)))
    expect(audio).to_have_count(1)
    expect(transcript).to_have_count(1)
    audio.locator(".file-open").click()
    expect(dialog.get_by_role("button", name="Listen to sound")).to_be_visible()
    with page.expect_download() as downloading:
        dialog.get_by_role("button", name=re.compile("Download")).click()
    with wave.open(str(downloading.value.path()), "rb") as stream:
        assert 12 < stream.getnframes() / stream.getframerate() < 13
    page.locator("#dialog-close").click()

    transcript_id = transcript.get_attribute("data-file-id")
    transcript.drag_to(page.locator("#folder"))
    filed = page.locator(f'#folder-files [data-file-id="{transcript_id}"]')
    expect(filed).to_have_count(1)
    expect(folder).to_have_count(2)
    expect(tray).to_have_count(1)

    # Reuse the same chain for a different interview, keeping only the final file.
    keep_audio.uncheck()
    drop_from_computer(input_slot, "Quiet interview.wav", "audio/wav", silence())
    expect(tray).to_have_count(2, timeout=30000)
    expect(audio).to_have_count(1)
    expect(sample).to_be_visible()
    quiet = tray.filter(has_text="Quiet interview.transcript.txt")
    quiet.locator(".file-open").click()
    expect(dialog).to_contain_text("No words were recognised")
    page.locator("#dialog-close").click()

    # This file enters directly at the pitch brick because it already contains sound.
    page.locator("#machine-select").select_option("pitch")
    audio.drag_to(page.locator('#steps .step[data-kind="pitch"] .brick'))
    expect(page.locator("#tray-files")).to_contain_text(re.compile(r"\.csv", re.I), timeout=60000)

    filed.drag_to(page.locator('#steps .step[data-kind="pitch"] .brick'))
    expect(page.locator("#notice")).to_contain_text(re.compile("sound|audio", re.I))
    expect(filed).to_be_visible()

    page.reload()
    expect(sample).to_be_visible()
    expect(filed).to_be_visible()
    expect(page.locator("#tray-files")).to_contain_text(re.compile(r"\.csv", re.I))
    filed.locator(".file-open").click()
    with page.expect_download() as downloading:
        dialog.get_by_role("button", name=re.compile("Download")).click()
    captions = downloading.value.path().read_text()
    assert captions.startswith("WEBVTT") and "-->" in captions
    page.locator("#dialog-close").click()

    # Build a new one-brick machine, save it, and use the previously filed transcript.
    selector = page.locator("#machine-select")
    selector.select_option(label="+ Build a machine")
    dialog.get_by_label("Machine name").fill("Read Sam’s interview")
    dialog.get_by_role("button", name="Save machine").click()
    expect(dialog.get_by_role("alert")).to_contain_text("Add a brick")
    expect(dialog.get_by_label("Machine name")).to_have_value("Read Sam’s interview")
    dialog.get_by_label("Add a brick").select_option("turns")
    dialog.get_by_role("button", name="Save machine").click()
    expect(page.locator("#machine-name")).to_have_text("Read Sam’s interview")
    expect(page.locator("#steps .step")).to_have_count(1)
    filed.drag_to(input_slot)
    expect(page.locator("#tray-files")).to_contain_text(re.compile(r"turns\.json", re.I))
    expect(filed).to_be_visible()


def check_phone(page, url):
    page.goto(url)
    expect(page.locator("#folder-files [data-file-id]")).to_have_count(1)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.locator("#drop-file").focus()
    page.keyboard.press("Enter")
    dialog = page.locator("#machine-dialog")
    expect(dialog).to_be_visible()
    expect(dialog.get_by_role("button", name=re.compile("station-interview", re.I))).to_be_enabled()
    page.keyboard.press("Escape")
    expect(dialog).to_be_hidden()
    for selector in ("#drop-file", "#add-files", "#edit-machine", "#new-folder"):
        bounds = page.locator(selector).bounding_box()
        assert bounds["width"] >= 44 and bounds["height"] >= 44, (selector, bounds)

    # Adding a second interview folder and filling it does not start any work.
    page.locator("#new-folder").click()
    dialog.get_by_label("Folder name").fill("Interview with Jo")
    dialog.get_by_role("button", name="Create folder").click()
    expect(page.locator("#folder-files [data-file-id]")).to_have_count(0)
    page.locator("#import-files").set_input_files({
        "name": "Jo.txt", "mimeType": "text/plain", "buffer": b"Jo: I found the platform.",
    })
    expect(page.locator("#folder-files")).to_contain_text("Jo.txt")
    expect(page.locator("#tray-files [data-file-id]")).to_have_count(0)
    page.locator("#folder-select").select_option(label="My interviews")
    expect(page.locator("#folder-files")).to_contain_text("station-interview.webm")


if __name__ == "__main__":
    site = Path(__file__).resolve().parents[1] / "site"
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=site)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}/studio/"
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            errors = []
            page = browser.new_page(viewport={"width": 1440, "height": 940})
            page.on("pageerror", lambda error: errors.append(str(error)))
            exercise(page, url)
            phone = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True)
            phone.on("pageerror", lambda error: errors.append(str(error)))
            check_phone(phone, url)
            assert not errors, errors
            browser.close()
        server.shutdown()
    print("Verified drop-to-process, two interviews, optional WAV, transcript and pitch files, "
          "drag-to-folder, reload, invalid input, and the 390px keyboard file picker.")
