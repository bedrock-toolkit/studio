"""Exercise human checkpoints, incremental runs and the local Whisper model in Chromium."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from board_controls import add_method, method_items, open_item, open_utility, run_control, run_folder, run_item, select_item


class StaticSite(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


def exercise(page):
    modal = page.locator("#dialog")
    folder = page.locator('#board-items [data-kind="folder"]').first
    run = page.locator('#board-actions [data-run-scope="folder"]')
    split = method_items(page, "turns").first
    questions = method_items(page, "questions")

    def approve():
        modal.get_by_role("button", name="Approve and continue", exact=True).click()

    # Each output is checked once. A rejected split cannot feed question review.
    select_item(split)
    checkpoint = page.locator("#board-actions").get_by_role("button", name="Review stop", exact=True)
    checkpoint.click()
    expect(checkpoint).to_have_attribute("aria-pressed", "true")
    run_folder(page)
    expect(modal.get_by_text("How did you find your train?", exact=True)).to_be_visible()
    expect(modal.locator("#dialog-body > :first-child > :first-child")).to_have_text("Brickbox · turn parser")
    expect(modal.locator("#dialog-body > :first-child > :nth-child(2)")).to_have_js_property("tagName", "DETAILS")
    expect(modal.get_by_role("switch")).to_have_count(0)
    expect(questions.locator(".flow-state")).to_have_text("Waiting for check")
    page.locator("#close").click()
    expect(run_control(page,folder,"folder")).to_have_text("Check result")
    run_folder(page)
    modal.get_by_role("button", name="Reject result").click()
    expect(split.locator(".flow-state")).to_have_text("Ready")
    expect(questions.locator(".flow-state")).to_have_text("Waiting for input")
    run_folder(page)
    expect(modal.get_by_role("button", name="Approve and continue")).to_be_visible()
    page.locator("#close").click()

    # A pending result gate is tied to the artifact in the file, even after
    # closing the page loses the in-memory runner and its pause position.
    open_utility(page,"study")
    with page.expect_download() as downloaded:
        page.get_by_role("button", name="Export study ZIP", exact=True).click()
    archive = downloaded.value.path()
    page.reload()
    open_utility(page,"study")
    page.once("dialog", lambda prompt: prompt.accept())
    with page.expect_file_chooser() as picker:
        page.get_by_role("button", name="Import study ZIP", exact=True).click()
    picker.value.set_files(archive)
    expect(page.get_by_text("Study opened.", exact=True)).to_be_visible()
    if page.locator("#workspace-dialog").is_visible():
        page.keyboard.press("Escape")
    expect(run_control(page,folder,"folder")).to_have_text("Check result")
    run_folder(page)
    approve()
    expect(run).to_have_text("Flow finished")
    expect(run).to_be_disabled()
    expect(questions.locator(".flow-state")).to_have_text("Done")

    open_item(split)
    modal.get_by_text("Review history (2)").click()
    expect(modal.get_by_text("Approved", exact=True)).to_be_visible()
    expect(modal.get_by_text("Rejected", exact=True)).to_be_visible()
    page.locator("#close").click()

    # Adding a new brick reuses the approved split. The two human choices resume
    # the remaining plan and the export runs without a second click on Run.
    add_method(page, "quotes", "turns")
    add_method(page, "code-passages", "turns")
    add_method(page, "export-csv", "code-passages")
    run_folder(page)
    modal.get_by_label("Turn to keep", exact=True).select_option("1")
    modal.get_by_role("button", name="Keep turn and continue").click()
    modal.get_by_role("button", name="Use whole turn").click()
    modal.get_by_label("Code label", exact=True).fill("Route finding")
    modal.get_by_role("button", name="Finish coding").click()
    expect(run).to_have_text("Flow finished")
    expect(method_items(page,"export-csv").locator(".flow-state")).to_have_text("Done")
    expect(split.locator(".flow-state")).to_have_text("Checked")

    # The unmodified, bundled Whisper adapter must stop at its default review
    # gate before a dependent split. Only an explicit load consents to the model.
    add_method(page, "audio", "folder")
    transcribe = add_method(page, "transcribe", "audio")
    select_item(transcribe)
    expect(checkpoint).to_have_attribute("aria-pressed", "true")
    add_method(page, "turns", "transcribe")
    run_folder(page)
    expect(modal.get_by_role("heading", name="Load the tools?")).to_be_visible()
    modal.get_by_role("button", name="Load and run", exact=True).click()
    expect(modal.get_by_role("button", name="Approve and continue")).to_be_visible(timeout=120_000)
    expect(transcribe.locator(".flow-state")).to_have_text("Check result")
    expect(modal.locator("studio-artifact-view")).to_be_visible()
    modal.get_by_text("Listen to the source recording").click()
    expect(modal.locator("video")).to_be_visible()
    generated_turns = method_items(page,"turns").last
    expect(generated_turns.locator(".flow-state")).to_have_text("Waiting for check")
    approve()
    expect(generated_turns.locator(".flow-state")).to_have_text("Done")
    expect(run).to_be_disabled()
    # The result remains accessible from the brick once review is over.
    open_item(method_items(page, "transcribe"))
    expect(modal.locator("studio-artifact-view")).to_be_visible()
    expect(modal.get_by_role("button", name="Approve and continue")).to_have_count(0)


def scoped_runs(page):
    # Build two real interviews on the same board. The audio branch deliberately
    # sits outside the prerequisite chain for the question brick.
    folders = page.locator('#board-items [data-kind="folder"]')
    sample = folders.first
    unrelated = add_method(page, "audio", "folder")
    transcribe = add_method(page, "transcribe", "audio")
    open_utility(page, "study")
    book = page.locator("#study-panel")
    book.get_by_role("button", name="Add interview", exact=True).click()
    form = page.get_by_role("dialog", name="Add interview", exact=True)
    form.get_by_label("Interview name").fill("Second interview")
    form.get_by_label("Brick setup").select_option("")
    form.get_by_label("Or paste a transcript").fill("Q: Which sign helped?\nA: The blue one.")
    form.get_by_role("button", name="Add interview", exact=True).click()
    expect(form).to_have_count(0)
    if page.locator("#workspace-dialog").is_visible():
        page.get_by_role("button", name="Back to workbench", exact=True).click()
    expect(folders).to_have_count(2)

    def brick(folder, skill):
        interview_id = folder.get_attribute("data-interview")
        return method_items(page, skill).and_(page.locator(f'[data-interview="{interview_id}"]'))

    def status(node):
        return node.locator(".flow-state")

    other = folders.nth(1)
    first_question, first_turns = brick(sample, "questions"), brick(sample, "turns")
    other_question, other_turns = brick(other, "questions"), brick(other, "turns")
    select_item(first_turns)
    page.locator("#board-actions").get_by_role("button", name="Review stop").click()
    run_item(page, first_question)
    review = page.locator("#dialog")
    expect(review.get_by_role("button", name="Approve and continue")).to_be_visible()
    expect(status(unrelated)).to_have_text("Ready")
    expect(status(other_turns)).to_have_text("Ready")
    expect(status(first_question)).to_have_text("Waiting for check")
    review.get_by_role("button", name="Approve and continue").click()
    expect(status(first_question)).to_have_text("Done")
    expect(status(first_turns)).to_have_text("Checked")
    expect(status(other_question)).to_have_text("Waiting for input")
    expect(status(unrelated)).to_have_text("Ready")
    run_item(page, other, "folder")
    expect(status(other_question)).to_have_text("Done")
    expect(status(unrelated)).to_have_text("Ready")

    # Simulate a recoverable package outage, then hold the retry's download so
    # Stop can be exercised deterministically before allowing an ordinary run.
    wasm = "**/skills/audio/downmix.wasm"
    page.route(wasm, lambda route: route.fulfill(status=503, body="Unavailable"))
    run_item(page, unrelated)
    expect(status(unrelated)).to_have_text("Needs attention")
    page.unroute(wasm)
    held = []
    page.route(wasm, lambda route: held.append(route))
    with page.expect_request(wasm):
        run_item(page, unrelated)
    action = page.locator('#board-actions [data-run-scope="method"]')
    expect(action).to_have_text("Stop run")
    action.click()
    expect(status(unrelated)).to_have_text("Ready")
    if held:
        held[0].abort()
    page.unroute(wasm)
    run_item(page, unrelated)
    expect(status(unrelated)).to_have_text("Done")
    expect(status(transcribe)).to_have_text("Ready")
    expect(status(other_question)).to_have_text("Done")
    expect(status(first_turns)).to_have_text("Checked")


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
                page.close()
                page = browser.new_page(viewport={"width":390, "height":844})
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.goto(f"http://127.0.0.1:{server.server_port}/studio/")
                scoped_runs(page)
                assert not errors, errors
                print(f"Chromium {browser.version}: verified review/rejection, unchanged results, "
                      "manual coding, CSV, Whisper, isolated folder/brick runs, prerequisite reviews, stop and retry.")
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
