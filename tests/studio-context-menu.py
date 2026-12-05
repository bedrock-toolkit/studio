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
    text.fill("Revisit the timing.x")
    text.press("End")
    text.press("Backspace")
    text.press("Home")
    text.press("Delete")
    text.press("Home")
    text.press("R")
    expect(text).to_have_value("Revisit the timing.")
    assert text.evaluate("(e)=>e.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))")
    text.press("Escape")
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
    if link_count > 1:
        page.locator(".flow-disconnect").first.press("Delete")
        expect(page.locator(".flow-edge")).to_have_count(link_count-2)
        expect(nodes).to_have_count(3)
        expect(viewport).to_be_focused()
    # A branch or interview requires explicit confirmation. Cancel preserves it.
    nodes.first.press("Delete")
    page.locator("#dialog").get_by_role("button",name="Cancel").click()
    expect(nodes).to_have_count(3)
    folder.press("Shift+F10")
    expect(menu.get_by_role("menuitem",name="Evidence layers")).to_have_count(0)
    page.keyboard.press("Escape")
    folder.press("Backspace")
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
    # A direct key press on a selected plain object removes that object only.
    written = page.locator('.board-item[data-kind="text"]')
    written.press("Space")
    viewport.press("Backspace")
    expect(written).to_have_count(0)
    expect(folder).to_have_count(1)
    expect(page).to_have_url(url)


def touch_actions(page, url):
    page.goto(url, wait_until="networkidle")
    def select_by_touch(item):
        item.focus()  # Bring the object into the phone's viewport.
        # A floating toolbar may overlap part of the face at this zoom.
        point = item.evaluate("""item => {
            const r = item.querySelector('button.board-face').getBoundingClientRect();
            for(let y=Math.max(2,r.top+3);y<Math.min(innerHeight,r.bottom)-2;y+=5)
              for(let x=Math.max(2,r.left+3);x<Math.min(innerWidth,r.right)-2;x+=5){
                const hit=document.elementFromPoint(x,y);
                if(hit?.closest('.board-item')===item && !hit.closest('[data-board-control],[data-board-open]'))
                  return [x,y];
              }
            throw Error('No visible part of the object can be selected.');
        }""")
        page.touchscreen.tap(*point)
        expect(item).to_have_attribute("data-selected", "true")
    note = page.locator('.board-item[data-kind="note"]').first
    select_by_touch(note)
    more = page.get_by_role("button", name="More actions", exact=True)
    expect(more).to_be_visible()
    more.tap()
    menu = page.get_by_role("menu")
    expect(menu).to_be_visible()
    expect(more).to_have_attribute("aria-expanded", "true")
    for row in menu.get_by_role("menuitem").all():
        bounds = row.bounding_box()
        assert bounds["height"] >= 44 and bounds["width"] >= 44
    menu.get_by_role("menuitem", name="Size and position").tap()
    modal = page.locator("#dialog")
    expect(modal.get_by_label("Note", exact=True)).to_have_count(0)
    expect(modal.get_by_label("Width", exact=True)).to_be_visible()
    initial = note.text_content()
    modal.get_by_label("Width", exact=True).fill("245")
    modal.get_by_role("button", name="Save changes").tap()
    expect(note).to_have_css("width", "245px")
    expect(note).to_have_text(initial)
    more.tap()
    menu.get_by_role("menuitem", name="Remove").tap()
    expect(note).to_have_count(0)
    folder = page.locator('.board-item[data-kind="folder"]').first
    select_by_touch(folder)
    more.tap()
    expect(menu.get_by_role("menuitem", name="Evidence layers")).to_have_count(0)
    menu.get_by_role("menuitem", name="Remove").tap()
    modal.get_by_role("button", name="Cancel").tap()
    expect(folder).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

if __name__=="__main__":
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=str(Path(__file__).resolve().parents[1]/"site"))) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=which("chromium"))
            p=browser.new_page(viewport={"width":1440,"height":920})
            errors=[];p.on("pageerror",lambda e: errors.append(str(e)))
            exercise(p,f"http://127.0.0.1:{server.server_port}/studio/board.html")
            phone=browser.new_page(viewport={"width":390,"height":844},has_touch=True,is_mobile=True)
            phone.on("pageerror",lambda e: errors.append(str(e)))
            touch_actions(phone,f"http://127.0.0.1:{server.server_port}/studio/board.html")
            assert not errors,errors
            browser.close()
        server.shutdown()
    print("Verified mouse, keyboard and 390px touch actions, native text deletion, wire disconnect, confirmed folder removal and empty-board reload.")
