"""Open real files and current or retained results straight from their board bricks."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import expect, sync_playwright


class StaticSite(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def exercise(page, url, touch):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    folder = page.locator('.board-item[data-kind="folder"]').first
    turns = page.locator('.board-item[data-skill="turns"]')
    questions = page.locator('.board-item[data-skill="questions"]')
    desk = page.locator("#workspace-dialog")
    modal = page.locator("#dialog")

    def pile(item):
        return item.locator(".brick-file-pile")

    def open_pile(item):
        # Navigating to the parent also pans a narrow canvas to that brick.
        item.focus()
        if touch:
            pile(item).tap()
        else:
            pile(item).focus()
            page.keyboard.press("Enter")
        expect(desk).to_be_visible()

    expect(pile(folder)).to_have_text("2 files")
    expect(pile(folder).locator("use")).to_have_attribute("href", "#i-recording")
    assert "station-interview.vtt" in pile(folder).get_attribute("title")
    open_pile(folder)
    expect(desk.locator(".material-entry")).to_have_count(2)
    page.keyboard.press("Escape")

    expect(pile(turns)).to_be_hidden()
    play = folder.locator(".brick-run-handle")
    expect(play).to_have_css("opacity", "1")
    play.click()
    expect(pile(turns)).to_have_text("1 result")
    expect(pile(turns).locator("use")).to_have_attribute("href", "#i-turns")
    open_pile(turns)
    expect(desk.get_by_text("How did you find your train?", exact=True)).to_be_visible()
    page.keyboard.press("Escape")

    turns.press("Shift+F10")
    page.get_by_role("menuitem", name="Rerun this brick…").click()
    modal.get_by_role("button", name="Rerun this brick", exact=True).click()
    expect(pile(turns)).to_have_text("Result · 2 versions")
    expect(pile(questions)).to_have_text("1 earlier result")
    open_pile(turns)
    expect(desk.get_by_text("How did you find your train?", exact=True)).to_be_visible()
    desk.get_by_role("button", name="Earlier versions", exact=True).click()
    expect(desk.locator(".folder-history .material-entry")).to_have_count(1)
    expect(desk.locator(".folder-group .material-entry")).to_have_count(1)
    page.keyboard.press("Escape")
    open_pile(questions)
    expect(desk.get_by_text("Earlier result · Version 1")).to_be_visible()
    page.keyboard.press("Escape")

    page.get_by_role("button", name="Add folder", exact=True).click()
    modal.get_by_label("Folder name").fill("Follow-up")
    modal.get_by_role("button", name="Add folder", exact=True).click()
    new_folder = page.locator('.board-item[data-kind="folder"]').last
    expect(pile(new_folder)).to_be_hidden()
    new_folder.press("Enter")
    desk.locator('input[type="file"]').first.set_input_files({
        "name": "follow-up.txt", "mimeType": "text/plain", "buffer": b"Jo: I checked again.",
    })
    expect(pile(new_folder)).to_have_text("1 file")
    expect(pile(new_folder).locator("use")).to_have_attribute("href", "#i-text")
    page.keyboard.press("Escape")
    open_pile(new_folder)
    expect(desk.get_by_text("Jo: I checked again.", exact=True)).to_be_visible()
    page.keyboard.press("Escape")
    box = pile(new_folder).bounding_box()
    assert box["height"] >= 44 and box["width"] >= 44
    assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
    assert not errors, errors


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1] / "site"
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(StaticSite, directory=str(root)))
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"), args=["--no-sandbox"])
            for width, height in [(1440, 940), (390, 844)]:
                touch = width == 390
                page = browser.new_page(viewport={"width": width, "height": height}, has_touch=touch)
                exercise(page, f"http://127.0.0.1:{server.server_port}/studio/board.html", touch)
                page.close()
            browser.close()
        print("Passed. Empty folders, single files, multiple files, current and archived brick results.")
    finally:
        server.shutdown()
