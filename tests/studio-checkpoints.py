"""Exercise human checkpoints, incremental runs and the local Whisper model in Chromium."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import expect, sync_playwright


class StaticSite(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


def exercise(page):
    modal = page.locator("#dialog")
    run = page.locator("#run")
    split = page.locator(".brick-line").filter(has_text="Split speaker turns").first
    questions = page.locator(".brick-line").filter(has_text="Review questions")

    def add(skill, source=None):
        page.locator(f'#bricks button[data-skill="{skill}"]').click()
        if source:
            modal.get_by_label("Connect to").select_option(label=source)
        modal.get_by_role("button", name="Add to workbench", exact=True).click()

    def approve():
        modal.get_by_role("button", name="Approve and continue", exact=True).click()

    # Each output is checked once. A rejected split cannot feed question review.
    split.get_by_role("switch", name="Check before continuing after Split speaker turns").check()
    run.click()
    expect(modal.get_by_text("How did you find your train?", exact=True)).to_be_visible()
    expect(modal.locator("#dialog-body > :first-child > :first-child")).to_have_text("Brickbox · turn parser")
    expect(modal.locator("#dialog-body > :first-child > :nth-child(2)")).to_have_js_property("tagName", "DETAILS")
    expect(modal.get_by_role("switch")).to_have_count(0)
    expect(questions.locator(".node-status")).to_have_text("Waiting for check")
    page.locator("#close").click()
    expect(run).to_have_text("Check result")
    run.click()
    modal.get_by_role("button", name="Reject result").click()
    expect(split.locator(".node-status")).to_have_text("Ready")
    expect(questions.locator(".node-status")).to_have_text("Not run yet")
    run.click()
    expect(modal.get_by_role("button", name="Approve and continue")).to_be_visible()
    page.locator("#close").click()

    # A pending result gate is tied to the artifact in the file, even after
    # closing the page loses the in-memory runner and its pause position.
    page.locator("#open-study").click()
    with page.expect_download() as downloaded:
        page.get_by_role("button", name="Export study ZIP", exact=True).click()
    archive = downloaded.value.path()
    page.reload()
    page.locator("#open-study").click()
    page.once("dialog", lambda prompt: prompt.accept())
    with page.expect_file_chooser() as picker:
        page.get_by_role("button", name="Import study ZIP", exact=True).click()
    picker.value.set_files(archive)
    expect(page.get_by_text("Study opened.", exact=True)).to_be_visible()
    if page.locator("#workspace-dialog").is_visible():
        page.keyboard.press("Escape")
    expect(run).to_have_text("Check result")
    run.click()
    approve()
    expect(run).to_have_text("Kit finished")
    expect(run).to_be_disabled()
    expect(questions.locator(".node-status")).to_have_text("Done")

    split.locator(".block").click()
    modal.get_by_text("Review history (2)").click()
    expect(modal.get_by_text("Approved", exact=True)).to_be_visible()
    expect(modal.get_by_text("Rejected", exact=True)).to_be_visible()
    page.locator("#close").click()

    # Adding a new brick reuses the approved split. The two human choices resume
    # the remaining plan and the export runs without a second click on Run.
    add("quotes")
    add("code-passages")
    add("export-csv")
    run.click()
    modal.get_by_label("Turn to keep", exact=True).select_option("1")
    modal.get_by_role("button", name="Keep turn and continue").click()
    modal.get_by_role("button", name="Use whole turn").click()
    modal.get_by_label("Code label", exact=True).fill("Route finding")
    modal.get_by_role("button", name="Finish coding").click()
    expect(run).to_have_text("Kit finished")
    expect(page.locator('.brick-line[data-skill-id="export-csv"]').locator(".node-status")).to_have_text("Done")
    expect(split.locator(".node-status")).to_have_text("Checked")

    # The unmodified, bundled Whisper adapter must stop at its default review
    # gate before a dependent split. Only an explicit load consents to the model.
    add("transcribe")
    add("turns", "Transcribe speech")
    run.click()
    expect(modal.get_by_role("heading", name="Load the tools?")).to_be_visible()
    modal.get_by_role("button", name="Load and run", exact=True).click()
    expect(modal.get_by_role("button", name="Approve and continue")).to_be_visible(timeout=120_000)
    expect(page.locator('.brick-line[data-skill-id="transcribe"] input[role="switch"]')).to_be_checked()
    expect(modal.locator("studio-artifact-view")).to_be_visible()
    modal.get_by_text("Listen to the source recording").click()
    expect(modal.locator("video")).to_be_visible()
    generated_turns = page.locator('.brick-line[data-skill-id="turns"]').last
    expect(generated_turns.locator(".node-status")).to_have_text("Waiting for check")
    approve()
    expect(generated_turns.locator(".node-status")).to_have_text("Done")
    expect(run).to_be_disabled()
    # The result remains accessible from the brick once review is over.
    page.locator('.brick-line[data-skill-id="transcribe"]').locator(".block").click()
    expect(modal.locator("studio-artifact-view")).to_be_visible()
    expect(modal.get_by_role("button", name="Approve and continue")).to_have_count(0)


def main():
    site = Path(__file__).resolve().parents[1] / "site"
    handler = partial(StaticSite, directory=site)
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=which("chromium"))
                page = browser.new_page()
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.goto(f"http://127.0.0.1:{server.server_port}/studio/")
                exercise(page)
                assert not errors, errors
                print(f"Chromium {browser.version}: verified review/rejection, unchanged results, "
                      "manual coding, quotes, CSV export and the real Whisper transcript checkpoint.")
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
