"""Save and reopen a pending writing request, then import and approve a goal at phone width."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from shutil import which
from tempfile import TemporaryDirectory
from threading import Thread
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

from board_controls import open_utility


class StaticSite(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


def exercise(page, folder):
    goal = page.locator("studio-goal-editor")
    draft = goal.get_by_label("Research question draft")
    statuses = page.locator("#board-items [data-kind=method] .flow-state")
    page.locator("#app").wait_for()
    original_steps = statuses.all_text_contents()

    def save(name):
        page.keyboard.press("Escape")
        open_utility(page, "study")
        with page.expect_download() as downloaded:
            page.locator("#study-panel").get_by_role("button", name="Export study ZIP", exact=True).click()
        dest = folder / name
        downloaded.value.save_as(dest)
        with ZipFile(dest) as archive:
            saved = json.loads(archive.read("study.json"))
        return dest, saved

    def import_reply(payload):
        with page.expect_file_chooser() as picker:
            goal.get_by_role("button", name="Import writing reply").click()
        picker.value.set_files({"name":"goal-reply.json", "mimeType":"application/json",
                                "buffer":json.dumps(payload).encode()})

    open_utility(page, "goal")
    draft.fill("How do travellers find their train?")
    goal.get_by_role("button", name="Approve goal").click()
    expect(goal.get_by_text("Approved · Version 1")).to_be_visible()
    draft.fill("What helps a first-time visitor find the platform?")
    goal.get_by_text("Get writing help", exact=True).click()
    with page.expect_download() as writing:
        goal.get_by_role("button", name="Download writing request").click()
    text = Path(writing.value.path()).read_text()
    assert "How do travellers find their train?" in text
    assert "What helps a first-time visitor find the platform?" in text

    archive, before = save("draft.zip")
    assert before["goal"]["versions"][0]["text"] == "How do travellers find their train?"
    request = before["goal"]["request"]
    assert request and request["id"] in text
    expect(page.locator("#board-local-status")).to_have_attribute("data-state", "saved")
    page.reload()
    open_utility(page, "goal")
    expect(draft).to_have_value(request["draft"])
    expect(goal.get_by_text("Approved · Version 1")).to_be_visible()
    page.keyboard.press("Escape")
    open_utility(page, "study")
    page.once("dialog", lambda prompt: prompt.accept())
    with page.expect_file_chooser() as open_picker:
        page.get_by_role("button", name="Import study ZIP", exact=True).click()
    open_picker.value.set_files(archive)
    expect(page.get_by_text("Study opened.", exact=True)).to_be_visible()
    page.keyboard.press("Escape")
    open_utility(page, "goal")
    expect(draft).to_have_value(request["draft"])
    goal.get_by_text("Get writing help", exact=True).click()
    reply = {"kind":"brickbox.goal.reply/v1", "author":"Fixture assistant",
             "text":"Understand how first-time visitors find their train’s platform."}
    import_reply({**reply, "requestId":"wrong request"})
    expect(goal.get_by_role("status")).to_contain_text("different request")
    expect(draft).to_have_value(request["draft"])
    import_reply({**reply, "requestId":request["id"]})
    expect(draft).to_have_value(reply["text"])
    expect(goal.get_by_text("Approved · Version 1")).to_be_visible()
    draft.fill(reply["text"].replace("visitors", "travellers"))
    goal.get_by_role("button", name="Approve goal").click()
    expect(goal.get_by_text("Approved · Version 2")).to_be_visible()
    goal.get_by_text("Goal history (2)").click()
    expect(goal.get_by_text("Approved by researcher · Draft assistance from Fixture assistant")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= 390")
    _, after = save("approved.zip")
    v1, v2 = after["goal"]["versions"]
    assert v1 == before["goal"]["versions"][0]
    assert v2["previousId"] == v1["id"] and v1["goalId"] == v2["goalId"]
    assert v2["origin"]["suggestedText"] == reply["text"]
    assert v2["origin"]["inputDraft"] == request["draft"]
    assert after["goal"]["request"] is None
    assert statuses.all_text_contents() == original_steps, "Approving the goal ran a workbench brick"


def main():
    site = Path(__file__).resolve().parents[1] / "site"
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(StaticSite, directory=site)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw, TemporaryDirectory() as temp:
                browser = pw.chromium.launch(executable_path=which("chromium"))
                page = browser.new_page(viewport={"width":390, "height":844})
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(f"http://127.0.0.1:{server.server_port}/studio/board.html")
                exercise(page, Path(temp))
                assert not errors, errors
                print(f"Chromium {browser.version}: verified goal brick, writing-file handoff, "
                      "ZIP save/reopen, unchanged workbench, version history and 390px layout.")
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
