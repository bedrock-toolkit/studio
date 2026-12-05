#!/usr/bin/env python3
"""Exercise collection ownership, automatic layout and saved board positions in Studio."""
import json
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

from board_controls import add_method, open_utility, run_folder, select_item


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def geometry(item):
    return item.evaluate("""item => Object.fromEntries(['left','top','width','height']
        .map(key => [key, parseFloat(item.style[key])]))""")


def exercise(page, url):
    page.goto(url)
    rows = page.locator('#board-items [data-kind="collection"]')
    folders = page.locator('#board-items [data-kind="folder"]')
    sample = rows.first
    desk = page.locator("#workspace-dialog")
    dialog = page.locator("#dialog")
    strip = page.locator("#board-actions")
    menu = page.get_by_role("menu")
    expect(rows).to_have_count(1)
    sample_id = folders.first.get_attribute("data-interview")
    sample_key = "collection:" + sample_id
    expect(sample).to_have_attribute("data-key", sample_key)
    expect(sample.locator(".board-port,.brick-run-handle,.brick-file-pile")).to_have_count(0)
    select_item(sample)
    expect(strip.get_by_role("button")).to_have_count(3)
    expect(strip.get_by_role("button", name="Open folder")).to_be_visible()
    expect(strip.get_by_role("button", name="Choose frames")).to_be_visible()
    sample.press("Delete")
    expect(dialog).to_be_hidden()
    expect(sample).to_be_attached()
    sample.press("Shift+F10")
    expect(menu.get_by_role("menuitem", name="Remove")).to_have_count(0)
    expect(menu.get_by_role("menuitem", name="Choose frames")).to_be_visible()
    menu.get_by_role("menuitem", name="Open folder").click()
    expect(desk.get_by_role("region", name="Source files", exact=True).get_by_role("listitem")).to_have_count(2)
    page.keyboard.press("Escape")

    before = sample.text_content()
    run_folder(page)
    expect(sample).not_to_have_text(before)
    sample.press("Enter")
    results = desk.get_by_role("region", name="Brick results", exact=True).locator("[data-result]")
    expect(results).not_to_have_count(0)
    result_ids = results.evaluate_all("(rows) => rows.map(row => row.dataset.result)")
    page.keyboard.press("Escape")
    original_positions = {
        row.get_attribute("data-key"): geometry(row)
        for row in page.locator('#board-items [data-kind="folder"],#board-items [data-kind="method"]').all()
    }
    start = geometry(sample)
    add_method(page, "code-passages", "turns")
    last = add_method(page, "export-csv", "code-passages")
    assert geometry(sample)["left"] > start["left"]
    assert geometry(sample)["left"] > geometry(last)["left"] + geometry(last)["width"]
    for key, position in original_positions.items():
        assert geometry(page.locator(f'[data-key="{key}"]')) == position

    page.get_by_role("button", name="Add folder", exact=True).click()
    dialog.get_by_label("Folder name").fill("Second interview")
    dialog.get_by_role("button", name="Add folder").click()
    expect(rows).to_have_count(2)
    second = rows.last
    select_item(second)
    expect(strip.get_by_role("button")).to_have_count(1)
    second.press("Enter")
    expect(desk.get_by_role("heading", name="Second interview", exact=True)).to_be_visible()
    desk.locator('input[type="file"]').first.set_input_files({
        "name": "second-only.txt", "mimeType": "text/plain", "buffer": b"Jo: I found the platform."
    })
    expect(desk.get_by_role("region", name="Source files", exact=True)).to_contain_text("second-only.txt")
    page.keyboard.press("Escape")
    select_item(second)
    expect(strip.get_by_role("button")).to_have_count(2)
    expect(strip.get_by_role("button", name="Choose frames")).to_have_count(0)
    # Drop on the first interview while the second one is selected.
    sample.focus()
    sample.drop({"files": {"name": "station-only.txt", "mimeType": "text/plain", "buffer": b"Jo: I used the sign."}})
    expect(sample).to_contain_text("3 originals")
    expect(folders).to_have_count(2)
    folders.first.press("Enter")
    sources = desk.get_by_role("region", name="Source files", exact=True)
    expect(sources).to_contain_text("station-only.txt")
    assert results.evaluate_all("(rows) => rows.map(row => row.dataset.result)") == result_ids
    page.keyboard.press("Escape")
    second.press("Enter")
    expect(sources).not_to_contain_text("station-only.txt")
    expect(sources).to_contain_text("second-only.txt")
    page.keyboard.press("Escape")
    sample.press("Enter")
    expect(desk.get_by_text("second-only.txt", exact=True)).to_have_count(0)
    page.keyboard.press("Escape")

    # Automatic positions are derived, so older studies need no migration.
    # An explicitly moved collection keeps its position across reload and ZIP.
    exact = geometry(second)
    second.press("Shift+ArrowDown")
    moved = geometry(second)
    assert moved["top"] > exact["top"]
    second_key = second.get_attribute("data-key")
    expect(page.locator("#board-local-status")).to_have_text("Saved on this device")
    page.reload()
    expect(rows).to_have_count(2)
    assert geometry(second) == moved
    sample.press("Enter")
    expect(sources).to_contain_text("station-only.txt")
    assert results.evaluate_all("(rows) => rows.map(row => row.dataset.result)") == result_ids
    page.keyboard.press("Escape")
    open_utility(page, "study")
    with page.expect_download() as downloaded:
        page.get_by_role("button", name="Export study ZIP", exact=True).click()
    archive = downloaded.value.path()
    with ZipFile(archive) as packed:
        positions = json.loads(packed.read("study.json"))["board"]["positions"]
        assert sample_key not in positions
        assert positions[second_key] == {"x": moved["left"], "y": moved["top"]}
    page.once("dialog", lambda prompt: prompt.accept())
    with page.expect_file_chooser() as picker:
        page.get_by_role("button", name="Import study ZIP", exact=True).click()
    picker.value.set_files(archive)
    expect(page.get_by_text("Study opened.", exact=True)).to_be_visible()
    page.keyboard.press("Escape")
    assert geometry(second) == moved
    for key, position in original_positions.items():
        assert geometry(page.locator(f'[data-key="{key}"]')) == position

    select_item(sample)
    strip.get_by_role("button", name="Choose frames", exact=True).click()
    expect(desk.get_by_role("heading", name="Choose frames", exact=True)).to_be_visible()
    desk.get_by_role("button", name="Keep this frame", exact=True).click()
    desk.get_by_label("Set name").fill("First platform sign")
    desk.get_by_role("button", name="Save frames", exact=True).click()
    saved = page.locator('#board-items [data-skill="select-frames"]')
    expect(saved).to_have_attribute("data-selected", "true")
    assert saved.get_attribute("data-interview") == sample_id
    assert geometry(saved)["left"] > geometry(sample)["left"] + geometry(sample)["width"]
    expect(sample).to_contain_text("First platform sign")


def phone(page, url):
    page.goto(url)
    sample = page.locator('#board-items [data-kind="collection"]').first
    sample.focus()
    title = sample.locator("[data-board-open]")
    title.tap()
    desk = page.locator("#workspace-dialog")
    expect(desk.get_by_role("region", name="Source files")).to_be_visible()
    page.keyboard.press("Escape")
    select_item(sample)
    action = page.locator("#board-actions").get_by_role("button", name="Choose frames", exact=True)
    size = action.bounding_box()
    assert size["width"] >= 44 and size["height"] >= 44
    action.tap()
    expect(desk.get_by_role("heading", name="Choose frames", exact=True)).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1] / "site"
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=root)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            page = browser.new_page(viewport={"width": 1440, "height": 900})
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            exercise(page, f"http://127.0.0.1:{server.server_port}/studio/board.html")
            mobile = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
            mobile.on("pageerror", lambda error: errors.append(str(error)))
            phone(mobile, f"http://127.0.0.1:{server.server_port}/studio/board.html")
            assert not errors, errors
            browser.close()
        server.shutdown()
    print("Verified per-interview collected files, frame-picker routing, protected actions, graph expansion, preserved positions and ZIP/device restoration.")
