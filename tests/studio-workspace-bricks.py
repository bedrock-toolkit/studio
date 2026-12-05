"""Test customizable view bricks, local persistence, and opening their doors from the board."""
from functools import partial
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from shutil import which
from playwright.sync_api import sync_playwright,expect

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*_): pass

def exercise(page,url):
    page.goto(url,wait_until="networkidle")
    expect(page.locator("#app")).to_be_visible()
    assert not page.get_by_role("tab").count()
    assert not page.locator("#results").is_visible()
    assert not page.locator("#study-panel").is_visible()
    view = page.locator("#workspace-dialog")
    review = page.locator("#flow .block").filter(has_text="Review interview").first
    review.click()
    expect(view.get_by_role("heading",name="Review interview",exact=True)).to_be_visible()
    assert view.locator("summary").first.inner_text()=="Methodology"
    assert view.locator("video").count()==1
    view.get_by_role("button",name="Make a copy").click()
    view.get_by_label("Brick name").fill("Read the words")
    view.get_by_label("Video",exact=True).uncheck()
    view.get_by_label("Include research notes").uncheck()
    view.get_by_role("button",name="Add view brick",exact=True).click()
    expect(view.get_by_role("heading",name="Read the words",exact=True)).to_be_visible()
    assert not view.locator("video").count()
    expect(view.locator(".rv-turn").first).to_be_visible()
    view.get_by_role("button",name="Back to workbench").click()
    page.locator("#run").click()
    expect(page.locator("#run")).to_have_text("Kit finished")
    brick=page.locator("#flow .block").filter(has_text="Split speaker turns").first
    brick.click()
    dialog=page.locator("#dialog")
    expect(dialog.locator("summary").first).to_have_text("Methodology")
    assert not dialog.get_by_role("button",name="Run again").count()
    assert not dialog.get_by_label("Check before continuing").count()
    expect(dialog.get_by_text("How did you find your train?",exact=True)).to_be_visible()
    page.locator("#close").click()
    expect(page.locator("#local-status")).to_have_text("Saved on this device")
    page.reload(wait_until="networkidle")
    expect(page.locator("#flow .block").filter(has_text="Read the words")).to_have_count(1)
    expect(page.locator("#run")).to_have_text("Kit finished")
    expect(page.locator("#available-layers")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth===innerWidth")

if __name__=="__main__":
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=Path(__file__).resolve().parents[1]/"site")) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=which("chromium"))
            for width in [1440,390]:
                p=browser.new_page(viewport={"width":width,"height":920})
                errors=[];p.on("pageerror",lambda e: errors.append(str(e)))
                exercise(p,f"http://127.0.0.1:{server.server_port}/studio/")
                assert not errors,errors;p.close()
                print(f"{width}px: board-only start, editable UI bricks, metadata order and restored work passed.")
            browser.close()
        server.shutdown()
