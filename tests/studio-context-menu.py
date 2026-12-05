"""Use the browser's real secondary button and keyboard to work with boards."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import expect, sync_playwright

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_): pass

def exercise(page, url):
    page.goto(url, wait_until="networkidle")
    viewport=page.locator("#board-viewport")
    menu=page.get_by_role("menu")
    section=page.locator('.board-item[data-kind="section"]')
    folder=page.locator('.board-item[data-kind="folder"]')
    notes=page.locator('.board-item[data-kind="note"]')
    nodes=page.locator('.board-item[data-kind="method"]')
    expect(nodes).to_have_count(3)
    # Right-clicking an unselected object targets that object, without opening it.
    notes.first.locator(".authored-words").click(button="right")
    expect(menu).to_be_visible()
    expect(notes.first).to_have_attribute("data-selected","true")
    expect(menu.get_by_role("menuitem",name="Edit",exact=True)).to_be_focused()
    page.keyboard.press("End")
    expect(menu.get_by_role("menuitem",name="Remove",exact=True)).to_be_focused()
    page.keyboard.press("Escape")
    expect(menu).to_be_hidden()
    expect(notes.first).to_be_focused()
    notes.first.press("Shift+F10")
    menu.get_by_role("menuitem",name="Remove",exact=True).click()
    expect(notes).to_have_count(0)
    # The section is a visual group. Removing it keeps its contents and connections.
    link_count=page.locator(".flow-edge").count()
    section.locator(".authored-section-heading").click(button="right")
    menu.get_by_role("menuitem",name="Remove",exact=True).click()
    expect(section).to_have_count(0)
    expect(nodes).to_have_count(3)
    expect(page.locator(".flow-edge")).to_have_count(link_count)
    # Create and edit at the context point. Native text editing keeps its own menu.
    viewport.click(position={"x":360,"y":110},button="right")
    menu.get_by_role("menuitem",name="Add text here").click()
    text=page.get_by_role("textbox",name="Text",exact=True)
    text.fill("Revisit the timing.")
    assert text.evaluate("(e)=>e.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))")
    page.get_by_role("button",name="Done",exact=True).click()
    expect(page.locator('.board-item[data-kind="text"]')).to_contain_text("Revisit the timing.")
    # Wire targeting through the focused disconnect control preserves both endpoints.
    wire=page.locator(".flow-edge").first
    wire.locator(".flow-disconnect").press("Shift+F10")
    expect(menu.get_by_role("menuitem",name="Disconnect")).to_be_focused()
    page.keyboard.press("Escape")
    point = wire.locator(".flow-wire-hit").evaluate("""path => {
        const p = path.getPointAtLength(path.getTotalLength() * .5).matrixTransform(path.getScreenCTM());
        return [p.x, p.y];
    }""")
    page.mouse.click(*point, button="right")
    menu.get_by_role("menuitem",name="Disconnect").click()
    expect(page.locator(".flow-edge")).to_have_count(link_count-1)
    expect(nodes).to_have_count(3)
    # A branch or interview requires explicit confirmation. Cancel preserves it.
    nodes.first.press("Shift+F10")
    menu.get_by_role("menuitem",name="Remove",exact=True).click()
    page.locator("#dialog").get_by_role("button",name="Cancel").click()
    expect(nodes).to_have_count(3)
    folder.press("Shift+F10")
    menu.get_by_role("menuitem",name="Remove",exact=True).click()
    page.locator("#dialog").get_by_role("button",name="Remove",exact=True).click()
    expect(folder).to_have_count(0)
    expect(nodes).to_have_count(0)
    expect(page.locator("#board-local-status")).to_have_text("Saved on this device")
    page.reload(wait_until="networkidle")
    expect(folder).to_have_count(0)
    expect(page.locator('.board-item[data-kind="text"]')).to_contain_text("Revisit the timing.")
    page.get_by_role("button",name="Add folder",exact=True).click()
    page.get_by_label("Folder name").fill("Interview two")
    page.locator("#dialog").get_by_role("button",name="Add folder").click()
    expect(folder).to_contain_text("Interview two")

if __name__=="__main__":
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=str(Path(__file__).resolve().parents[1]/"site"))) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=which("chromium"))
            p=browser.new_page(viewport={"width":1440,"height":920})
            errors=[];p.on("pageerror",lambda e: errors.append(str(e)))
            exercise(p,f"http://127.0.0.1:{server.server_port}/studio/")
            assert not errors,errors
            browser.close()
        server.shutdown()
    print("Verified secondary click, keyboard menu navigation, canvas text insertion, wire disconnect, confirmed folder removal and empty-board reload.")
