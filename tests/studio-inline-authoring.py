"""Use the live palette and text tools to place, revise and persist native canvas objects."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from board_controls import open_item
from inline_controls import blank_rect, editor, rect, world_point, write_inline


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def pointer_drag(page, start, end, touch=False):
    if not touch:
        page.mouse.move(*start)
        page.mouse.down()
        page.mouse.move(*end,steps=12)
        page.mouse.up()
        return
    session=page.context.new_cdp_session(page)
    def event(kind, points):
        session.send("Input.dispatchTouchEvent",{"type":kind,"touchPoints":points})
    def point(fraction):
        return {"x":start[0]+(end[0]-start[0])*fraction,
                "y":start[1]+(end[1]-start[1])*fraction,
                "radiusX":3,"radiusY":3,"id":1}
    try:
        event("touchStart",[point(0)])
        for k in range(1,9):
            event("touchMove",[point(k/8)])
        event("touchEnd",[])
    finally:
        session.detach()


def exercise(page,url,touch):
    page.goto(url)
    expect(page.locator("#app")).to_be_visible()
    board=page.locator("#board-items")
    viewport=page.locator("#board-viewport")
    toolbar=page.locator("#board-tools")
    note_tool=toolbar.locator('[data-board-tool="note"]')
    textbox_tool=toolbar.locator('[data-board-tool="text"]')
    assert not toolbar.locator('[data-board-tool="title"]').count()
    palette=page.locator('[data-note-palette]')
    items=board.locator('.board-item')
    def item(key):
        return items.locator(f'xpath=self::*[@data-key="{key}"]')
    def notes():
        return board.locator('.board-item[data-kind="note"]')
    def tap_or_click(element):
        if touch: element.tap()
        else: element.click()
    def click_away():
        # A touchscreen can retarget a tap within a finger width of a text field.
        # Sample a free patch and tap its centre, as a person would.
        area = blank_rect(page, width=48, height=48)
        click_at((area["x"] + 24, area["y"] + 24))
    def click_at(point):
        if touch: page.touchscreen.tap(*point)
        else: page.mouse.click(*point)

    original=notes().count()
    # Opening the sticky palette does not put a note on the canvas yet.
    tap_or_click(note_tool)
    expect(palette).to_be_visible()
    expect(notes()).to_have_count(original)
    expect(page.locator("dialog[open]")).to_have_count(0)
    for color in ["gold","pink","mint","sky","lavender"]:
        expect(palette.locator(f'[data-note-color="{color}"]')).to_be_visible()

    # Real hardware-style pointer drag, including a touch pointer on the 390px canvas.
    swatch=palette.locator('[data-note-color="lavender"]')
    area=swatch.bounding_box()
    start=(area["x"]+area["width"]/2,area["y"]+area["height"]/2)
    blank=blank_rect(page)
    target=(blank["x"],blank["y"])
    wx,wy,_=world_point(page,*target)
    pointer_drag(page,start,target,touch=touch)
    write_inline(page,"Route choice")
    expect(notes()).to_have_count(original+1)
    first=notes().filter(has_text="Route choice")
    expect(first.locator(".authored-face")).to_have_attribute("data-color","lavender")
    a=rect(first)
    assert a["left"] == round(wx/16)*16 and a["top"] == round(wy/16)*16, (a, wx, wy)
    first_id=first.get_attribute("data-key")

    # The same palette supports a two-tap placement path.
    tap_or_click(note_tool)
    tap_or_click(palette.locator('[data-note-color="mint"]'))
    expect(notes()).to_have_count(original+1)
    empty=blank_rect(page, width=48, height=48)
    click_at((empty["x"]+24,empty["y"]+24))
    write_inline(page,"Missing sign")
    second=notes().filter(has_text="Missing sign")
    expect(second.locator(".authored-face")).to_have_attribute("data-color","mint")

    tap_or_click(textbox_tool)
    empty=blank_rect(page, width=48, height=48)
    click_at((empty["x"]+24,empty["y"]+24))
    panel=editor(page)
    panel.get_by_role("textbox").fill("Transfer station")
    tap_or_click(panel.locator('[data-text-kind="title"]'))
    write_inline(page,"Transfer station")
    title=board.locator('.board-item[data-kind="title"]').filter(has_text="Transfer station")
    title_id=title.get_attribute("data-key")
    open_item(title)
    tap_or_click(editor(page).locator('[data-text-kind="text"]'))
    write_inline(page,"Transfer station body")
    expect(item(title_id)).to_have_attribute("data-kind","text")
    expect(item(title_id)).to_contain_text("Transfer station body")

    # Keyboard placement lets someone author without pointing at empty space.
    text_count=board.locator('.board-item[data-kind="text"]').count()
    textbox_tool.press("Enter")
    viewport.press("Enter")
    input_box=editor(page).get_by_role("textbox")
    input_box.fill("Temporary draft")
    input_box.press("Control+a")
    input_box.press("Backspace")
    input_box.press("Escape")
    expect(board.locator('.board-item[data-kind="text"]')).to_have_count(text_count)

    # Deletion edits the text through the browser, never the selected object.
    open_item(item(first_id))
    panel=editor(page)
    input_box=panel.get_by_role("textbox")
    input_box.press("Home")
    input_box.press("Delete")
    input_box.press("End")
    input_box.press("Backspace")
    expect(input_box).to_have_value("oute choic")
    expect(item(first_id)).to_contain_text("oute choic")
    input_box.press("Escape")
    expect(panel).to_be_hidden()
    expect(item(first_id)).to_contain_text("oute choic")

    # Clearing a previously saved note preserves its object, not its old words.
    open_item(item(first_id))
    panel=editor(page)
    input_box=panel.get_by_role("textbox")
    input_box.press("Control+a")
    input_box.press("Delete")
    click_away()
    expect(panel).to_be_hidden()
    expect(item(first_id).get_by_role("textbox")).to_have_attribute("placeholder", "Sticky note")

    # A click or touch outside keeps multiline changes without a save button.
    open_item(item(first_id))
    panel=editor(page)
    input_box=panel.get_by_role("textbox")
    input_box.fill("New route")
    input_box.press("End")
    input_box.press("Enter")
    input_box.press("N")
    expect(input_box).to_have_value("New route\nN")
    click_away()
    expect(panel).to_be_hidden()
    expect(item(first_id)).to_contain_text("New route N")

    section=board.locator('.board-item[data-kind="section"]').first
    open_item(section)
    panel=editor(page)
    expect(panel.locator(".board-inline-tools")).to_have_count(0)
    section_name=panel.get_by_role("textbox",name="Frame name")
    section_name.fill("Station interviews")
    section_name.press("Enter")
    expect(panel).to_be_hidden()
    expect(section).to_contain_text("Station interviews")

    # Typed changes also persist across reload while the input still has focus.
    open_item(item(first_id))
    panel=editor(page)
    panel.get_by_role("textbox").fill("Route choice at night")
    expect(page.locator("#board-local-status")).to_have_text("Saved in this browser")
    page.reload()
    expect(item(first_id)).to_contain_text("Route choice at night")
    expect(item(title_id)).to_contain_text("Transfer station body")
    expect(second).to_be_attached()
    expect(page.locator("dialog[open]")).to_have_count(0)
    assert page.evaluate("document.documentElement.scrollWidth===innerWidth")


def main():
    directory=Path(__file__).resolve().parents[1]/"site"
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=directory)) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=which("chromium"))
            for width in [1380,390]:
                touch=width==390
                page=browser.new_page(viewport={"width":width,"height":920},has_touch=touch,is_mobile=touch)
                page.set_default_timeout(10000)
                errors=[]
                page.on("pageerror",lambda e: errors.append(str(e)))
                exercise(page,f"http://127.0.0.1:{server.server_port}/studio/board.html",touch)
                assert not errors,errors
                page.close()
            browser.close()
        server.shutdown()
    print("Desktop and 390px touch: palette drag, tap placement, inline style change, native deletion, click-away, keyboard exit and reload passed.")


if __name__=="__main__":
    main()
