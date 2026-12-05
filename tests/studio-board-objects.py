"""Exercise authored board faces and their keyboard/touch editor with real local image files."""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from struct import pack
from threading import Thread
from zlib import compress, crc32

from playwright.sync_api import expect, sync_playwright


class StaticSite(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


def png(red):
    def chunk(tag, data):
        return pack(">I", len(data)) + tag + data + pack(">I", crc32(tag + data))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", compress(bytes([0, red, 64, 128]))) + chunk(b"IEND", b""))


SETUP = """async () => {
    const {newBoard}=await import('../board-model.js');
    const {renderBoardObject,editBoardObject,createBoardObject,boardObjectLabel}=await import('../board-objects.js');
    for (const href of ['../studio.css','../board-objects.css']) {
        const link=document.createElement('link');link.rel='stylesheet';link.href=href;document.head.append(link);
    }
    const study={board:newBoard(),touch(){window.touchCount++}};
    window.board=study.board;window.touchCount=0;window.moves=[];
    const opener=document.createElement('div'), content=document.createElement('div'), dialog=document.createElement('dialog');
    const props={study,openDialog(title,form){dialog.setAttribute('aria-label',title);dialog.replaceChildren(form);dialog.showModal()},
        closeDialog(){dialog.close();dialog.replaceChildren()},changed:render,
        moveSection(item,target){window.moves.push({id:item.id,target})}};
    function render() {
        content.replaceChildren();
        for(const item of study.board.items){
            const b=document.createElement('button');b.setAttribute('aria-label','Open '+boardObjectLabel(item));b.dataset.kind=item.kind;
            const box=study.board.positions[item.id];b.style.width=box.width+'px';b.style.height=box.height+'px';b.style.maxWidth='100%';
            b.append(renderBoardObject(item));b.onclick=()=>editBoardObject({...props,item});content.append(b);
        }
    }
    for (const kind of ['note','text','title','section','image','utility']){
        const b=document.createElement('button');b.textContent='Create '+kind;
        b.onclick=()=>createBoardObject({...props,kind,position:{x:-7,y:21.5}});opener.append(b);
    }
    document.body.replaceChildren(opener,content,dialog);
}"""


def exercise(page):
    page.evaluate(SETUP)
    dialog = page.get_by_role("dialog")
    add = dialog.get_by_role("button", name="Add to board")
    save = dialog.get_by_role("button", name="Save changes")
    page.get_by_role("button", name="Create note").press("Enter")
    dialog.get_by_label("Note", exact=True).fill("Where did the handoff stall?\nCompare both visits.")
    dialog.get_by_label("Mint", exact=True).check()
    add.press("Enter")
    note = page.locator('button[data-kind="note"]')
    expect(note.locator(".authored-words")).to_have_text("Where did the handoff stall?\nCompare both visits.")
    assert note.locator(".board-face").get_attribute("data-color") == "mint"
    section_button = page.get_by_role("button", name="Create section")
    if page.viewport_size["width"] == 390:
        section_button.tap()
    else:
        section_button.click()
    dialog.get_by_label("Section name").fill("Field visits")
    add.press("Enter")
    page.get_by_role("button", name="Open Field visits").press("Enter")
    dialog.locator("summary").press("Enter")
    dialog.get_by_label("Horizontal position").fill("-26.5")
    dialog.get_by_label("Width", exact=True).fill("0")
    save.press("Enter")
    expect(dialog.get_by_role("alert")).to_contain_text("greater than zero")
    assert dialog.get_by_label("Section name").input_value() == "Field visits"
    dialog.get_by_label("Width", exact=True).fill("640.5")
    assert all(button.bounding_box()["height"] >= 44 for button in dialog.get_by_role("button").all())
    save.press("Enter")
    assert page.evaluate("moves.length===1 && moves[0].target.x===-26.5 && board.positions[moves[0].id].width===640.5")
    for kind, value in [("title","Diary study"), ("text","<b>Verbatim</b> response")]:
        page.get_by_role("button",name="Create "+kind).click()
        dialog.get_by_label(kind.title(),exact=True).fill(value)
        add.click()
        face = page.locator(".authored-" + kind)
        expect(face).to_have_text(value)
        assert not face.locator("b").count()
    page.get_by_role("button",name="Create utility").click()
    dialog.get_by_label("Study tool").select_option("goal")
    add.click()
    expect(page.get_by_role("button",name="Open Research goal")).to_be_visible()
    page.get_by_role("button",name="Create image").click()
    picker = dialog.get_by_label("Image file")
    picker.set_input_files({"name":"bad.png","mimeType":"image/png","buffer":b"invalid image"})
    dialog.get_by_label("Image description").fill("The arrival hall")
    dialog.get_by_label("Caption (optional)").fill("First visit")
    add.click()
    expect(dialog.get_by_role("alert")).to_contain_text("PNG")
    assert dialog.get_by_label("Image description").input_value() == "The arrival hall"
    picker.set_input_files({"name":"visit.png","mimeType":"image/png","buffer":png(64)})
    add.click()
    photo = page.locator('button[data-kind="image"]')
    expect(photo.get_by_alt_text("The arrival hall")).to_be_visible()
    previous = photo.locator("img").get_attribute("src")
    assert page.evaluate("url=>fetch(url).then(r=>r.ok)",previous)
    image_id = page.evaluate("board.items.find(i=>i.kind==='image').id")
    photo.press("Enter")
    dialog.get_by_label("Replace image (optional)").set_input_files({"name":"visit2.png","mimeType":"image/png","buffer":png(210)})
    save.click()
    expect(dialog).to_have_count(0)
    assert page.evaluate("board.items.find(i=>i.kind==='image').id") == image_id
    assert page.evaluate("board.items.find(i=>i.kind==='image').name") == "visit2.png"
    assert not page.evaluate("url=>fetch(url).then(r=>r.ok,()=>false)",previous)
    photo.click()
    dialog.get_by_role("button",name="Remove from board").click()
    expect(photo).to_have_count(0)
    assert page.evaluate("id=>!Object.hasOwn(board.positions,id)",image_id)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")


def main():
    directory = Path(__file__).resolve().parents[1] / "site"
    handler = partial(StaticSite, directory=str(directory))
    with ThreadingHTTPServer(("127.0.0.1",0), handler) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            for width in (390,1280):
                page = browser.new_page(viewport={"width":width,"height":844},has_touch=width==390)
                page.goto(f"http://127.0.0.1:{server.server_port}/studio/vocab/")
                exercise(page)
                page.close()
            browser.close()
        server.shutdown()
    print("Authored board objects, keyboard/touch controls, exact section geometry, local image replacement and URL cleanup passed.")


if __name__ == "__main__":
    main()
