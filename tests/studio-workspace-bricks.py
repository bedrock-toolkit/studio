"""Public canvas controls, editable objects, custom views and reopening a saved board."""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from struct import pack
from threading import Thread
from zlib import compress, crc32

from playwright.sync_api import expect, sync_playwright

from board_controls import choose_from_library, method_items, open_item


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
    folder = board.locator('[data-kind="folder"].board-item').first
    dialog = page.locator("#dialog")
    tools = page.locator("#board-tools")
    expect(section).to_have_count(1)
    expect(sample).to_have_count(1)
    expect(section).to_contain_text("Interview analysis")
    expect(sample).to_contain_text("platform number")
    positions = [geometry(obj) for obj in [section, sample, folder]]
    open_item(section)
    dialog.get_by_text("Position and size", exact=True).click()
    dialog.get_by_label("Horizontal position").fill(str(positions[0]["left"] + 64))
    dialog.get_by_label("Width", exact=True).fill(str(positions[0]["width"] + 100))
    dialog.get_by_role("button", name="Save changes").click()
    for before, item in zip(positions, [section, sample, folder]):
        assert geometry(item)["left"] == before["left"] + 64, "Contained object did not travel with section"
    assert geometry(section)["width"] == positions[0]["width"] + 100

    note_button = tools.get_by_role("button", name="Add sticky note")
    if width == 390:
        note_button.tap()
    else:
        note_button.press("Enter")
    dialog.get_by_label("Note", exact=True).fill("Check this with the field team")
    dialog.get_by_label("Lavender", exact=True).check()
    dialog.get_by_role("button", name="Add to board").click()
    note = board.locator('.board-item[data-kind="note"]').filter(has_text="Check this with")
    open_item(note)
    dialog.get_by_label("Note", exact=True).fill("Check accessibility with the field team")
    dialog.get_by_role("button", name="Save changes").click()
    note = board.locator('.board-item[data-kind="note"]').filter(has_text="Check accessibility")
    expect(note.locator(".authored-face")).to_have_attribute("data-color", "lavender")

    viewport = page.locator("#board-viewport")
    title = tools.get_by_role("button", name="Add title")
    if width >= 1000:
        area = viewport.bounding_box()
        title.drag_to(viewport, target_position={"x": area["width"] * .71, "y": area["height"] * .76})
    else:
        title.tap()
    dialog.get_by_label("Title", exact=True).fill("Navigation study")
    dialog.get_by_role("button", name="Add to board").click()
    expect(board.locator('.board-item[data-kind="title"]')).to_contain_text("Navigation study")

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
    page.locator("#workspace-dialog").get_by_role("button", name="Back to workbench").click()
    return {item.get_attribute("data-key"):geometry(item) for item in [section, folder, note, photo, goal]}


def exercise(page, url, width):
    page.goto(url, wait_until="networkidle")
    expect(page.locator("#app")).to_be_visible()
    assert page.get_by_role("tab").count() == 0
    assert not page.locator("#results").is_visible()
    assert not page.locator("#study-panel").is_visible()
    locations = authored_objects(page, width)
    view = page.locator("#workspace-dialog")
    review = method_items(page, "review").filter(has_text="Review interview").first
    open_item(review)
    expect(view.get_by_role("heading", name="Review interview", exact=True)).to_be_visible()
    expect(view.locator("summary").first).to_have_text("Methodology")
    expect(view.locator("video")).to_have_count(1)
    view.get_by_role("button", name="Make a copy").click()
    view.get_by_label("Brick name").fill("Read the words")
    view.get_by_label("Video", exact=True).uncheck()
    view.get_by_label("Include research notes").uncheck()
    view.get_by_role("button", name="Add view brick", exact=True).click()
    expect(view.get_by_role("heading", name="Read the words", exact=True)).to_be_visible()
    expect(view.locator("video")).to_have_count(0)
    expect(view.locator(".rv-turn").first).to_be_visible()
    view.get_by_role("button", name="Back to workbench").click()

    page.locator("#run").click()
    expect(page.locator("#run")).to_have_text("Kit finished")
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
    expect(page.locator("#run")).to_have_text("Kit finished")
    for key, before in locations.items():
        assert geometry(page.locator(f'#board-items .board-item[data-key="{key}"]')) == before
    assert pixel(page.locator('#board-items .board-item[data-kind="image"]')) == 190
    expect(page.locator(".authored-words").filter(has_text="Check accessibility")).to_be_attached()
    open_item(copied_view)
    expect(view.locator(".rv-turn").first).to_be_visible()
    expect(view.locator("video")).to_have_count(0)
    view.get_by_role("button",name="Back to workbench").click()
    open_item(method_items(page,"review").filter(has_text="Review interview").first)
    expect(view.locator("video")).to_have_count(1)
    view.get_by_role("button",name="Back to workbench").click()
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
                exercise(page,f"http://127.0.0.1:{server.server_port}/studio/",width)
                assert not errors,errors
                page.close()
                print(f"{width}px: authored objects, group move, local image replacement, custom review, run and reload passed.")
            browser.close()
        server.shutdown()
