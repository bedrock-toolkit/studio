"""Public canvas controls, editable objects, custom views and reopening a saved board."""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from struct import pack
from threading import Thread
from zlib import compress, crc32

from playwright.sync_api import expect, sync_playwright

from board_controls import open_saved_interview, choose_from_library, method_items, open_item, run_method
from inline_controls import place_point, write_inline


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def png(red):
    def chunk(tag, data):
        return pack(">I", len(data)) + tag + data + pack(">I", crc32(tag + data))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", compress(bytes([0, red, 64, 128]))) + chunk(b"IEND", b""))


def pixel(photo):
    return photo.locator("img").evaluate("""async img => {
        await img.decode();
        const canvas=document.createElement('canvas');
        canvas.width=1;canvas.height=1;
        const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
        return ctx.getImageData(0,0,1,1).data[0];
    }""")


def geometry(item):
    return item.evaluate("""e=>Object.fromEntries(['left','top','width','height']
        .map(k=>[k,parseFloat(e.style[k])]))""")


def authored_objects(page, width):
    board = page.locator("#board-items")
    section = board.locator('[data-kind="section"].board-item')
    sample = board.locator('[data-kind="note"].board-item')
    folder = board.locator('[data-kind="file-folder"].board-item').first
    dialog = page.locator("#dialog")
    tools = page.locator("#board-tools")
    expect(section).to_have_count(1)
    expect(sample).to_have_count(1)
    expect(section).to_contain_text("Interview analysis")
    expect(sample).to_contain_text("platform number")
    open_item(sample)
    write_inline(page,"Check accessibility with the field team")
    note = board.locator('.board-item[data-kind="note"]').filter(has_text="Check accessibility")
    text_tool = tools.locator('[data-board-tool="text"]')
    if width == 390:
        text_tool.tap()
    else:
        text_tool.click()
    place_point(page,touch=width==390)
    write_inline(page,"Meet at platform four")
    expect(board.locator('.board-item[data-kind="text"]')).to_contain_text("Meet at platform four")

    tools.get_by_role("button", name="Add image").click()
    dialog.get_by_label("Image file").set_input_files({"name":"platform.png", "mimeType":"image/png", "buffer":png(64)})
    dialog.get_by_label("Image description").fill("A station sign")
    dialog.get_by_label("Caption (optional)").fill("Field observation")
    dialog.get_by_role("button", name="Add to board").click()
    photo = board.locator('.board-item[data-kind="image"]')
    expect(photo.get_by_alt_text("A station sign")).to_be_attached()
    assert pixel(photo) == 64
    key = photo.get_attribute("data-key")
    open_item(photo)
    dialog.get_by_label("Replace image (optional)").set_input_files({"name":"platform.png", "mimeType":"image/png", "buffer":png(190)})
    dialog.get_by_role("button", name="Save changes").click()
    expect(dialog).to_be_hidden()
    assert photo.get_attribute("data-key") == key
    assert pixel(photo) == 190, "Board kept the previous same-name image"
    choose_from_library(page, "utility/goal")
    goal = board.locator('.board-item[data-kind="utility"]').filter(has_text="Research goal")
    expect(goal).to_have_count(1)
    open_item(goal)
    expect(page.get_by_label("Research question draft")).to_be_visible()
    page.locator("#workspace-dialog").get_by_role("button", name="Close", exact=True).click()
    return {item.get_attribute("data-key"):geometry(item) for item in [section, folder, note, photo, goal]}


def exercise(page, url, width):
    open_saved_interview(page, url)
    expect(page.locator("#app")).to_be_visible()
    assert page.get_by_role("tab").count() == 0
    assert not page.locator("#results").is_visible()
    assert not page.locator("#study-panel").is_visible()
    locations = authored_objects(page, width)
    view = page.locator("#workspace-dialog")
    review = method_items(page, "review").filter(has_text="Review interview").first
    open_item(review)
    expect(view.get_by_role("heading", name="Review interview", exact=True)).to_be_visible()
    expect(view.locator("summary", has_text="Methodology")).to_have_count(1)
    close = view.get_by_role("button", name="Close", exact=True)
    view.locator("h2").press("Tab")
    expect(close).to_be_focused()
    view.evaluate("d => d.scrollTop = d.scrollHeight")
    box = close.bounding_box()
    assert box["height"] >= 44 and box["width"] >= 44 and box["y"] < 100
    if width == 390:
        close.tap()
    else:
        page.keyboard.press("Escape")
    expect(review).to_be_focused()
    open_item(review)
    expect(view.locator("video")).to_have_count(1)
    view.get_by_role("button", name="Make a copy").click()
    view.get_by_label("Brick name").fill("Read the words")
    view.locator("summary", has_text="Import or export layout").click()
    view.get_by_label("Import view layout").set_input_files({
        "name":"layout.json", "mimeType":"application/json", "buffer":b"{broken"
    })
    expect(view.get_by_role("alert")).to_have_text("Choose a Brickbox view saved as a JSON file.")
    expect(view.get_by_label("Brick name")).to_have_value("Read the words")
    view.get_by_label("Video", exact=True).uncheck()
    view.get_by_label("Include research notes").uncheck()
    view.get_by_role("button", name="Add view brick", exact=True).click()
    expect(view.get_by_role("heading", name="Read the words", exact=True)).to_be_visible()
    expect(view.locator("video")).to_have_count(0)
    expect(view.locator(".rv-turn").first).to_be_visible()
    view.locator(".rv-display summary").click()
    transcript = view.locator(".rv-display").get_by_role("checkbox").first
    transcript.uncheck()
    expect(view.get_by_text("Choose an item above to show it here.")).to_be_visible()
    transcript.check()
    expect(view.locator(".rv-turn").first).to_be_visible()
    view.get_by_role("button", name="Close", exact=True).click()

    run_method(page,"turns")
    expect(method_items(page,"turns").first.locator(".flow-state")).to_have_attribute("data-state","done")
    expect(method_items(page,"questions").first.locator(".flow-state")).to_have_attribute("data-state","done")
    open_item(method_items(page, "turns").first)
    dialog = page.locator("#dialog")
    expect(dialog.locator("summary").first).to_have_text("Methodology")
    assert not dialog.get_by_role("button",name="Run again").count()
    assert not dialog.get_by_label("Check before continuing").count()
    expect(dialog.get_by_text("How did you find your train?",exact=True)).to_be_visible()
    page.locator("#close").click()
    expect(page.locator("#board-local-status")).to_have_text("Saved on this device")
    page.reload(wait_until="networkidle")
    copied_view = method_items(page, "review").filter(has_text="Read the words")
    expect(copied_view).to_have_count(1)
    expect(method_items(page, "review")).to_have_count(2)
    expect(method_items(page,"turns").first.locator(".flow-state")).to_have_attribute("data-state","done")
    for key, before in locations.items():
        assert geometry(page.locator(f'#board-items .board-item[data-key="{key}"]')) == before
    assert pixel(page.locator('#board-items .board-item[data-kind="image"]')) == 190
    expect(page.locator(".authored-words").filter(has_text="Check accessibility")).to_be_attached()
    open_item(copied_view)
    expect(view.locator(".rv-turn").first).to_be_visible()
    expect(view.locator("video")).to_have_count(0)
    view.get_by_role("button",name="Close", exact=True).click()
    open_item(method_items(page,"review").filter(has_text="Review interview").first)
    expect(view.locator("video")).to_have_count(1)
    view.get_by_role("button",name="Close", exact=True).click()
    assert page.evaluate("document.documentElement.scrollWidth===innerWidth")


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=Path(__file__).resolve().parents[1]/"site")) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            for width in [1440,390]:
                page = browser.new_page(viewport={"width":width,"height":920},has_touch=width==390)
                errors=[]
                page.on("pageerror",lambda e: errors.append(str(e)))
                exercise(page,f"http://127.0.0.1:{server.server_port}/studio/board.html",width)
                assert not errors,errors
                page.close()
                print(f"{width}px: inline text, local image replacement, custom review, contextual run and reload passed.")
            browser.close()
        server.shutdown()
