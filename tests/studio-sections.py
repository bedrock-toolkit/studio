"""Move and rename a live whiteboard section without changing its children or their wires."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import expect, sync_playwright
from board_controls import open_item
from inline_controls import blank_rect, write_inline, world_point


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
            page.goto(f"http://127.0.0.1:{server.server_port}/studio/board.html")
            board = page.locator("#board-items")
            section = board.locator('.board-item[data-kind="section"]').filter(has_text="Prepare an interview")
            expect(section).to_be_attached()
            key=section.get_attribute("data-key")
            section=board.locator(f'[data-key="{key}"]')
            def methods():
                return board.locator('.board-item[data-kind="flow-brick"]').evaluate_all("els=>Object.fromEntries(els.map(e=>[e.dataset.key,[parseFloat(e.style.left),parseFloat(e.style.top)]]))")
            def edges():
                return page.locator("#board-edges .flow-edge").evaluate_all("els=>els.map(e=>[e.dataset.from,e.dataset.to]).sort()")
            original=rectangle(section); before=methods(); wires=edges()
            assert len(before)>=2 and len(wires)==1
            open_item(section)
            write_inline(page,"Listen and observe")
            expect(section).to_contain_text("Listen and observe")
            expect(section).to_have_attribute("data-selected","true")
            # Move the selected frame. Children travel by the same world delta.
            section.press("Shift+ArrowRight")
            section.press("Shift+ArrowDown")
            moved=rectangle(section)
            dx=moved["left"]-original["left"]; dy=moved["top"]-original["top"]
            assert dx>0 and dy>0
            assert all(methods()[n]==[x+dx,y+dy] for n,(x,y) in before.items())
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
            assert all(methods()[n]==[x+dx,y+dy] for n,(x,y) in before.items())

            # Draw another section directly using screen coordinates at a non-unit zoom.
            page.locator("#board-zoom-out").click()
            box=blank_rect(page,176,112)
            start=(box["x"]+box["width"],box["y"]+box["height"])
            end=(box["x"],box["y"])
            wx,wy,zoom=world_point(page,*end)
            assert abs(zoom-1)>.01
            page.locator('[data-board-tool="section"]').click()
            page.mouse.move(*start);page.mouse.down();page.mouse.move(*end,steps=9);page.mouse.up()
            write_inline(page,"Later")
            empty=board.locator('.board-item[data-kind="section"]').filter(has_text="Later")
            expect(empty).to_have_attribute("data-selected","true")
            drawn=rectangle(empty)
            assert drawn["left"] == round(wx/16)*16 and drawn["top"] == round(wy/16)*16
            assert abs(drawn["width"]-box["width"]/zoom)<=2 and abs(drawn["height"]-box["height"]/zoom)<=2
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
