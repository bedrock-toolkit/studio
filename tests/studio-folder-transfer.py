"""Drop a real directory, move and copy its files, and collect a frames result as pictures."""
import re
import runpy
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from shutil import which
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright
from inline_controls import blank_rect

shared = runpy.run_path(str(Path(__file__).with_name("studio-freeform.py")))
kind, brick, desktop_drop = (shared[n] for n in ("kind","brick","desktop_drop"))
site = Path(__file__).resolve().parents[1] / "site"


def exercise(page, base, temporary):
    page.goto(base + "/studio/")
    expect(brick(page,"audio")).to_be_visible()
    source = temporary / "Day one"
    sub = source / "Recordings"
    sub.mkdir(parents=True)
    (source / "Empty").mkdir()
    (source / "brief.pdf").write_bytes(b"%PDF-1.4\n%%EOF")
    (sub / "visit.webm").write_bytes((site / "studio/samples/station-interview.webm").read_bytes())
    # Place the folder in open workspace with room for it to expand.
    page.mouse.move(160,160)
    page.mouse.down(button="middle")
    page.mouse.move(1220,160,steps=10)
    page.mouse.up(button="middle")
    desktop_drop(page,{"x":200,"y":240},[source])
    folders = kind(page,"file-folder")
    outer = folders.filter(has=page.get_by_text("Day one",exact=True))
    recordings = folders.filter(has=page.get_by_text("Recordings",exact=True))
    expect(outer).to_be_attached()
    expect(recordings).to_have_attribute("data-parent-id",outer.get_attribute("data-key"))
    expect(folders.filter(has=page.get_by_text("Empty",exact=True))).to_have_count(1)
    clip = kind(page,"board-file").filter(has=page.get_by_text("visit.webm",exact=True))
    expect(clip).to_have_attribute("data-parent-id",recordings.get_attribute("data-key"))

    def open_brief():
        tile=kind(page,"board-file").filter(has=page.get_by_text("brief.pdf",exact=True)).first
        tile.focus()
        tile.locator(".bf-file").click()
        return page.locator("dialog[open]")

    dialog=open_brief()
    dialog.get_by_role("button",name="Copy to folder",exact=True).click()
    dialog.get_by_role("button",name="Day one / Recordings",exact=True).click()
    expect(kind(page,"board-file").filter(has=page.get_by_text("brief.pdf",exact=True))).to_have_count(2)
    dialog=open_brief()
    dialog.get_by_role("button",name="Move to folder",exact=True).click()
    dialog.get_by_role("button",name="Day one / Empty",exact=True).click()
    expect(kind(page,"board-file").filter(has=page.get_by_text("brief.pdf",exact=True))).to_have_count(2)

    # Dragging a tile moves it; Control-drag makes a separate tile.
    page.locator("#board-fit").click()
    tile = clip.locator(".bf-file")
    destination = outer.locator(".bf-head")
    page.keyboard.down("Control")
    try:
        tile.drag_to(destination)
    finally:
        page.keyboard.up("Control")
    expect(clip).to_have_count(2)
    copy = clip.locator('xpath=self::*[@data-parent-id="'+outer.get_attribute("data-key")+'"]')
    empty = folders.filter(has=page.get_by_text("Empty",exact=True))
    copy.locator(".bf-file").drag_to(empty.locator(".bf-head"))
    expect(clip).to_have_count(2)
    expect(clip.locator('xpath=self::*[@data-parent-id="'+empty.get_attribute("data-key")+'"]')).to_have_count(1)
    # Remove the test copy so that the next batch contains just one recording.
    moved = clip.locator('xpath=self::*[@data-parent-id="'+empty.get_attribute("data-key")+'"]')
    moved.press("Backspace")
    expect(clip).to_have_count(1)

    area=blank_rect(page)
    page.mouse.click(area["x"],area["y"])
    page.locator('[data-board-tool="method"]').click()
    page.locator('#board-library [data-skill="frames"]').click()
    frames=brick(page,"frames")
    page.locator("#board-fit").click()
    outer.locator(".bf-title").drag_to(frames.locator(".nf-inlet"))
    result=frames.locator(".nf-file").first
    expect(result).to_be_visible(timeout=60000)
    result.click()
    dialog=page.locator("dialog[open]")
    expect(dialog.locator(".nf-file")).to_have_count(3)
    expect(dialog.locator(".nf-file").first).to_contain_text(re.compile(r"frame-\d+\.png"))
    page.keyboard.press("Escape")
    frames.locator(".nf-send-folder").first.click()
    dialog.get_by_role("button",name="Day one",exact=True).click()
    frame_folder=folders.filter(has=page.get_by_text(re.compile(r"visit.*frames$")))
    expect(frame_folder).to_be_attached()
    images=kind(page,"board-file").filter(has_text=re.compile(r"frame-\d+\.png"))
    expect(images).to_have_count(3)
    expect(images.first).to_have_attribute("data-parent-id",frame_folder.get_attribute("data-key"))
    images.first.focus()
    images.first.locator(".bf-file").click()
    expect(dialog.locator("img")).to_be_visible()
    with page.expect_download() as downloaded:
        dialog.get_by_role("button",name="Download file").click()
    assert downloaded.value.path().read_bytes().startswith(b"\x89PNG")
    page.keyboard.press("Escape")
    shared["saved"](page)
    page.reload()
    expect(images).to_have_count(3)
    expect(frame_folder).to_have_attribute("data-parent-id",outer.get_attribute("data-key"))
    # A directory can also enter a flow directly from a desktop file manager.
    page.locator("#board-fit").click()
    inlet=frames.locator(".nf-inlet").bounding_box()
    desktop_drop(page, {"x":inlet["x"]+inlet["width"]/2, "y":inlet["y"]+inlet["height"]/2}, [source])
    expect(frames.locator(".nf-tray .nf-file")).to_have_count(2,timeout=60000)



def main():
    with TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1",0),partial(shared["Quiet"],directory=site)) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=which("chromium"))
            page=browser.new_page(viewport={"width":1440,"height":940})
            errors=[]
            page.on("pageerror",lambda e: errors.append(str(e)))
            exercise(page,f"http://127.0.0.1:{server.server_port}",Path(tmp))
            assert not errors,errors
            browser.close()
        server.shutdown()
    print("Verified directory drop, empty and nested folders, independent copies, moves, folder processing, PNG folder output and persistence.")

if __name__=="__main__":
    main()
