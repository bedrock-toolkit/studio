#!/usr/bin/env python3
"""Exercise board grouping without changing a brick's input or losing empty sections."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def main():
    site = Path(__file__).resolve().parents[1] / "site"
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(site)))
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw, TemporaryDirectory() as scratch:
            browser = pw.chromium.launch(executable_path=which("chromium"), args=["--no-sandbox"])
            page = browser.new_page(viewport={"width": 390, "height": 844})
            page.goto(f"http://127.0.0.1:{server.server_port}/studio/")
            flow = page.locator("#flow")
            dialog = page.locator("#dialog[open]")
            for name in ("Listen", "Later"):
                page.locator("#add-section").click()
                dialog.get_by_label("Section name").fill(name)
                dialog.get_by_role("button", name="Add section", exact=True).click()
            listen = flow.locator('.board-section[data-section="Listen"]')
            later = flow.locator('.board-section[data-section="Later"]')
            unsorted = flow.locator('.board-section[data-section=""]')
            items = unsorted.locator(".brick-line")
            first, second = [node.get_attribute("data-node") for node in items.all()[:2]]
            # Move by keyboard/touch, then drag an actual brick face onto the heading.
            items.first.locator(".section-grip").click()
            dialog.get_by_label("Move to section").select_option("Listen")
            dialog.get_by_role("button", name="Move brick").click()
            items.first.locator(".block").drag_to(listen.locator(".section-heading"))
            assert listen.locator('.brick-line').evaluate_all("els => els.map(el => el.dataset.node)") == [first, second]
            assert later.locator(".section-drop").is_visible()
            assert not page.locator(".dragging-brick,.moving-section-brick").count()
            assert page.evaluate("innerWidth === document.documentElement.scrollWidth")
            # After a move the same source still feeds each brick, so the starter kit runs.
            page.locator("#run").click()
            page.locator("#available-layers .layer-card").nth(3).wait_for(state="attached")
            assert page.locator('#available-layers [data-layer="video"]').count() == 1
            page.locator("#open-study").click()
            with page.expect_download() as downloaded:
                page.get_by_role("button", name="Export study ZIP", exact=True).click()
            archive = Path(scratch) / downloaded.value.suggested_filename
            downloaded.value.save_as(archive)
            page.reload()
            page.locator("#open-study").click()
            page.once("dialog", lambda confirmation: confirmation.accept())
            page.locator('#study-panel input[type="file"]').set_input_files(archive)
            page.locator("#study-panel .study-message", has_text="Study opened.").wait_for()
            page.keyboard.press("Escape")
            assert listen.locator('.brick-line').count() == 2
            assert later.locator('.section-drop').is_visible()
            browser.close()
    finally:
        server.shutdown()
    print("Board moves, preserved inputs, empty sections, source retention and study reopen passed.")


if __name__ == "__main__":
    main()
