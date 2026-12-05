"""Start the next step from files produced by independent branches of a real interview."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from board_controls import method_items, run_item, select_item


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def exercise(page, url):
    page.goto(url, wait_until="networkidle")
    collection = page.locator('.board-item[data-kind="collection"]').first
    strip = page.locator("#board-actions")
    shelf = page.locator("#board-library")
    dialog = page.locator("#workspace-dialog")
    ask = page.locator("#dialog")
    video_folder = page.locator('.board-item[data-kind="folder"]').first

    def choose_method(skill):
        select_item(collection)
        strip.get_by_role("button", name="Add a brick", exact=True).click()
        shelf.locator(f'[data-skill="{skill}"]').click()
        return method_items(page, skill).last

    select_item(collection)
    strip.get_by_role("button", name="Add a brick", exact=True).click()
    expect(shelf.locator('[data-skill="audio"]')).to_be_visible()
    expect(shelf.locator('[data-skill="pitch"]')).to_have_count(0)
    shelf.get_by_role("button", name="Close brick library").click()

    audio = choose_method("audio")
    run_item(page, audio)
    expect(audio.locator(".flow-state")).to_have_text("Done", timeout=25000)
    pitch = choose_method("pitch")
    run_item(page, pitch)
    if ask.get_by_role("button", name="Load and run").is_visible():
        ask.get_by_role("button", name="Load and run").click()
    expect(pitch.locator(".flow-state")).to_have_text("Done", timeout=40000)
    expect(page.locator('.flow-edge').filter(has=page.get_by_role("button", name="Disconnect Take out the sound from Trace the pitch"))).to_have_count(1)

    pitch.press("Shift+F10")
    page.get_by_role("menuitem", name="Show collected files").click()
    expect(collection).to_have_attribute("data-selected", "true")
    strip.get_by_role("button", name="Choose frames", exact=True).click()
    keep = dialog.get_by_role("button", name="Keep this frame")
    dialog.locator(".fp-aid .rv-turn").nth(1).click()
    expect(keep).to_be_enabled()
    keep.click()
    slider = dialog.get_by_role("slider", name="Seek in the recording using voice pitch")
    slider.press("End")
    slider.press("ArrowLeft")
    expect(keep).to_be_enabled()
    keep.click()
    dialog.get_by_label("Set name").fill("Platform changes")
    dialog.get_by_role("button", name="Save frames").click()
    expect(dialog).to_be_hidden()
    saved = method_items(page, "select-frames")
    expect(saved).to_have_count(1)
    saved.locator(".brick-file-pile").click()
    expect(dialog).to_contain_text("Platform changes")
    expect(dialog.locator(".rv-frames img")).to_have_count(2)
    expect(dialog.locator(".file-origin").filter(has_text="Also used")).to_have_count(2)
    expect(dialog.locator(".file-origin").filter(has_text="Also used")).to_contain_text(["station-interview.vtt", "pitch"], ignore_case=True)
    dialog.get_by_role("button",name="Close",exact=True).click()
    expect(video_folder).to_be_attached()
    expect(page.locator("#board-local-status")).to_have_text("Saved on this device")
    page.reload(wait_until="networkidle")
    select_item(collection)
    strip.get_by_role("button", name="Add a brick", exact=True).click()
    shelf.locator('[data-skill="review"]').click()
    # Several inputs fit. Select the saved frames, not the original video.
    ask.get_by_role("button",name="Platform changes",exact=False).click()
    expect(page.locator('.flow-edge[data-from="' + saved.get_attribute("data-key") + '"]')).to_have_count(1)


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(Path(__file__).resolve().parents[1] / "site"))) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            page = browser.new_page(viewport={"width":1440, "height":940})
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            exercise(page, f"http://127.0.0.1:{server.server_port}/studio/board.html")
            assert not errors, errors
            browser.close()
        server.shutdown()
    print("Collected audio and pitch, selected frames using real captions and pitch, traced both inputs, and reused the saved set after reload.")
