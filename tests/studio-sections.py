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

            # The rightmost brick pushes the boundary outward, then draws it back.
            page.locator("#board-fit").click()
            expect(section.get_by_role("button", name="Resize section")).to_have_count(0)
            rightmost=max(methods(),key=lambda key: methods()[key][0])
            brick=board.locator(f'[data-key="{rightmost}"]')
            brick.press("Shift+ArrowRight")
            assert rectangle(section)["width"] > moved["width"]
            brick.press("Shift+ArrowLeft")
            # Tap targets can grow in world space when zoomed out.
            assert all(rectangle(section)[k]==moved[k] for k in ("left", "top", "width"))
            moved=rectangle(section)
            assert edges()==wires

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
            # A frame without bricks can still be resized manually.
            handle=empty.get_by_role("button", name="Resize section")
            handle.press("ArrowRight")
            assert rectangle(empty)["width"] == drawn["width"] + 8
            after=methods()
            empty.press("Shift+ArrowLeft")
            assert methods()==after and edges()==wires
            assert page.evaluate("document.documentElement.scrollWidth===390")
            expect(page.locator("#board-local-status")).to_have_attribute("data-state","saved")
            page.reload()
            expect(board.locator(f'[data-key="{empty_key}"]')).to_contain_text("Later")
            expect(section).to_contain_text("Listen and observe")
            assert all(rectangle(section)[k]==moved[k] for k in ("left", "top", "width"))
            assert methods()==after and edges()==wires
            # Each drop of the same template creates independent, editable bricks.
            templates=board.locator('.board-item[data-kind="section"]').filter(has_text="Trace voice pitch")
            for count in (1, 2):
                page.locator('[data-board-tool="method"]').click()
                page.locator('[data-shelf-view="templates"]').click()
                page.locator('[data-skill="template/pitch"]').click()
                expect(templates).to_have_count(count)
                assert len(edges()) == len(wires) + count
            first, second = [rectangle(frame) for frame in templates.all()]
            assert (first["top"] + first["height"] <= second["top"]
                    or second["top"] + second["height"] <= first["top"]
                    or first["left"] + first["width"] <= second["left"]
                    or second["left"] + second["width"] <= first["left"])
            pitch=board.locator('.board-item[data-skill="pitch"]').last
            pitch.press("Shift+ArrowRight")
            assert rectangle(templates.first)==first and rectangle(templates.last)["width"] > second["width"]
            pitch.press("Delete")
            expect(board.locator('.board-item[data-skill="pitch"]')).to_have_count(1)
            assert rectangle(templates.last)["width"] < second["width"]
            expect(page.locator("#board-local-status")).to_have_attribute("data-state","saved")
            page.reload()
            expect(templates).to_have_count(2)
            expect(board.locator('.board-item[data-skill="pitch"]')).to_have_count(1)
            browser.close()
        server.shutdown()
    print("Verified automatic frame fitting, manual empty frames, repeated templates, independent edits and local reload.")


if __name__=="__main__":
    main()
