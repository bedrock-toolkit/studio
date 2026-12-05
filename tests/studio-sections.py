"""Move and rename a live whiteboard section without changing its children or their wires."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import expect, sync_playwright
from board_controls import open_item


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def rectangle(card):
    return card.evaluate("(e)=>Object.fromEntries(['left','top','width','height'].map(k=>[k,parseFloat(e.style[k])]))")


def main():
    site = Path(__file__).resolve().parents[1] / "site"
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=str(site))) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            page = browser.new_page(viewport={"width":390,"height":844})
            page.goto(f"http://127.0.0.1:{server.server_port}/studio/")
            board = page.locator("#board-items")
            section = board.locator('.board-item[data-kind="section"]').filter(has_text="Interview analysis")
            expect(section).to_be_attached()
            key=section.get_attribute("data-key")
            section=board.locator(f'[data-key="{key}"]')
            def methods():
                return board.locator('.board-item[data-kind="method"]').evaluate_all("els=>Object.fromEntries(els.map(e=>[e.dataset.key,[parseFloat(e.style.left),parseFloat(e.style.top)]]))")
            def edges():
                return page.locator("#board-edges .flow-edge").evaluate_all("els=>els.map(e=>[e.dataset.from,e.dataset.to]).sort()")
            original=rectangle(section); before=methods(); wires=edges()
            assert len(before)>=2 and len(wires)>=2
            open_item(section)
            dialog=page.locator("#dialog[open]")
            dialog.get_by_label("Section name").fill("Listen and observe")
            dialog.locator("summary",has_text="Position and size").click()
            dialog.get_by_label("Horizontal position").fill(str(original["left"]+160))
            dialog.get_by_label("Vertical position").fill(str(original["top"]+75))
            dialog.get_by_role("button",name="Save changes").click()
            expect(section).to_contain_text("Listen and observe")
            expect(section).to_have_attribute("data-selected","true")
            for node,(x,y) in before.items():
                assert methods()[node]==[x+160,y+75]
            assert edges()==wires
            # Keyboard movement must move the selected section and all its children together.
            section.press("Shift+ArrowRight")
            moved=rectangle(section); delta=moved["left"]-(original["left"]+160)
            assert delta>0
            assert all(methods()[n]==[x+160+delta,y+75] for n,(x,y) in before.items())
            expect(section).to_have_attribute("data-selected","true")
            assert edges()==wires

            # Resizing the selected frame keeps the research bricks in place.
            page.locator("#board-fit").click()
            corner=section.get_by_role("button",name="Resize section")
            old_size=rectangle(section)
            corner.press("ArrowRight")
            expect(section).to_have_css("width",str(int(old_size["width"])+8)+"px")
            handle=corner.bounding_box()
            start=(handle["x"]+handle["width"]/2,handle["y"]+handle["height"]/2)
            page.mouse.move(*start)
            page.mouse.down()
            page.mouse.move(start[0]-10,start[1]+18,steps=6)
            page.mouse.up()
            moved=rectangle(section)
            assert moved["height"]>old_size["height"] and edges()==wires
            assert all(methods()[n]==[x+160+delta,y+75] for n,(x,y) in before.items())

            page.locator('[data-board-tool="section"]').click()
            dialog.get_by_label("Section name").fill("Later")
            dialog.locator("summary",has_text="Position and size").click()
            dialog.get_by_label("Horizontal position").fill("3200")
            dialog.get_by_label("Vertical position").fill("-600")
            dialog.get_by_role("button",name="Add to board").click()
            empty=board.locator('.board-item[data-kind="section"]').filter(has_text="Later")
            expect(empty).to_have_attribute("data-selected","true")
            empty_key=empty.get_attribute("data-key")
            after=methods()
            empty.press("Shift+ArrowLeft")
            assert methods()==after and edges()==wires
            assert page.evaluate("document.documentElement.scrollWidth===390")
            expect(page.locator("#board-local-status")).to_have_attribute("data-state","saved")
            page.reload()
            expect(board.locator(f'[data-key="{empty_key}"]')).to_contain_text("Later")
            expect(section).to_contain_text("Listen and observe")
            assert rectangle(section)==moved and methods()==after and edges()==wires
            browser.close()
        server.shutdown()
    print("Verified section naming, grouped moves, empty sections, selection, preserved wires and local reload.")


if __name__=="__main__":
    main()
