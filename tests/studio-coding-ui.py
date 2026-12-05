"""Check the keyboard-accessible passage editor in Chromium, including UTF-16/LF conversion."""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import sync_playwright


class StaticSite(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


EDITOR = r"""async () => {
    const {createCodingEditor} = await import('../coding-ui.js');
    for (const href of ['../studio.css', '../coding-ui.css']) {
        const link = document.createElement('link');
        link.rel = 'stylesheet'; link.href = href; document.head.append(link);
    }
    const input = {
        id:'urn:example:keyboard-fixture',
        type:'https://bedrock-toolkit.github.io/studio/studio/vocab#SpeakerTurns',
        value:{turns:[{speaker:'Lee',text:'🌳 One\r\nTwo more.'}, {text:'Another idea.'}]},
    };
    const dialog = document.createElement('dialog');
    const heading = document.createElement('h2');
    heading.id='title'; heading.textContent='Code passages'; dialog.setAttribute('aria-labelledby','title');
    document.body.replaceChildren(dialog);
    window.openEditor = (annotations = []) => {
        dialog.replaceChildren(heading,createCodingEditor(input,{annotations,onSave(rows){window.saved=rows;dialog.close();}}));
        dialog.showModal();
    };
    window.openEditor();
}"""


def exercise(page):
    page.evaluate(EDITOR)
    turn = page.get_by_label("Turn", exact=True)
    words = page.get_by_label("Passage", exact=True)
    label = page.get_by_label("Code label")
    memo = page.get_by_label("Memo (optional)")
    add = page.get_by_role("button", name="Add passage", exact=True)
    finish = page.get_by_role("button", name="Finish coding")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert all(button.bounding_box()["height"] >= 44 for button in page.get_by_role("button").all())
    memo.fill('Keep this "memo".')
    add.press("Enter")
    assert "Select the exact words again" in page.get_by_role("status").inner_text()
    assert memo.input_value() == 'Keep this "memo".'
    words.focus()
    words.press("Control+End")
    for _ in range(9): words.press("Shift+ArrowLeft")
    assert words.evaluate("t => t.value.slice(t.selectionStart, t.selectionEnd)") == "Two more."
    page.wait_for_function('document.querySelector(".coding-selection").textContent.includes("Two more.")')
    label.fill("Next steps")
    add.press("Enter")
    assert page.get_by_role("heading", name="Coded passages (1)").is_visible()
    turn.select_option("1")
    page.get_by_role("button", name="Use whole turn").press("Enter")
    label.fill("New idea")
    add.press("Enter")
    page.get_by_role("button", name="Edit passage 1: Next steps").press("Enter")
    assert label.input_value() == "Next steps"
    assert words.evaluate("(t) => t.value.slice(t.selectionStart,t.selectionEnd)") == "Two more."
    label.fill("Invitation")
    page.get_by_role("button", name="Save changes").press("Enter")
    page.get_by_role("button", name="Remove passage 2: New idea").press("Enter")
    finish.press("Enter")
    rows = page.evaluate("window.saved")
    assert rows == [{"sourceId":"urn:example:keyboard-fixture","turnIndex":0,"start":7,"end":16,
                     "exact":"Two more.","label":"Invitation","memo":'Keep this "memo".'}]
    page.evaluate("window.openEditor(window.saved)")
    assert page.get_by_role("button", name="Edit passage 1: Invitation").is_visible()
    page.get_by_role("button", name="Remove passage 1: Invitation").press("Enter")
    finish.press("Enter")
    assert page.evaluate("window.saved") == []


def main():
    directory = Path(__file__).resolve().parents[1] / "site"
    handler = partial(StaticSite, directory=str(directory))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            for width in (390, 1280):
                page = browser.new_page(viewport={"width":width,"height":850})
                page.goto(f"http://127.0.0.1:{server.server_port}/studio/vocab/")
                exercise(page)
                page.close()
            browser.close()
        server.shutdown()
    print("Passed passage selection, retained errors, edit/remove/reopen, empty save and 44px controls at 390px and 1280px.")


if __name__ == "__main__":
    main()
