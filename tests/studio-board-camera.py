#!/usr/bin/env python3
"""Exercise pointer, wheel, keyboard and two-finger interaction against the real camera module."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import sync_playwright


class Fixture(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path != "/studio/camera-fixture":
            return super().do_GET()
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(b'''<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
        <style>*{box-sizing:border-box}body{margin:0}#view{margin:20px;position:relative;overflow:clip;
        width:calc(100vw - 40px);height:calc(100vh - 40px);border:2px solid}#world{position:absolute;inset:0 auto auto 0}
        .board-item{position:absolute;width:128px;height:80px;background:bisque}
        button{position:absolute;bottom:0;right:0}</style>
        <div id="view" tabindex="0" aria-label="Board"><div id="world">
        <article class="board-item" data-key="alpha" tabindex="0" style="left:65px;top:80px">Alpha<button data-board-control>Port</button></article>
        <article class="board-item" data-key="beta" tabindex="0" style="left:190px;top:225px"><span data-board-open>Beta</span></article>
        </div></div>''')

    def log_message(self, *args):
        pass


SETUP = """async () => {
    const {createBoardCamera} = await import('./board-camera.js');
    window.log = {move:[],select:[],open:[],change:[],control:0};
    window.camera = createBoardCamera({viewport:view,world,
      onMove:(key,pos,phase)=>log.move.push({key,...pos,...phase}),
      onSelect:key=>log.select.push(key),onOpen:key=>log.open.push(key),
      onChange:(s,p)=>log.change.push({...s,...p})});
    document.querySelector('[data-board-control]').onclick=()=>log.control++;
}"""


def state(page):
    return page.evaluate("camera.getState()")


def close(a, b, delta=.06):
    assert abs(a - b) <= delta, (a, b)


def gestures(page):
    alpha = page.locator('[data-key="alpha"]')
    port = page.locator('[data-board-control]')
    initial = state(page)
    port.click()
    assert page.evaluate("log.control===1 && !log.select.length && !log.move.length")
    alpha.click(position={"x": 20, "y": 20})
    assert page.evaluate("log.select.at(-1)==='alpha' && !log.open.length")
    alpha.press("Enter")
    assert page.evaluate("log.open.at(-1)==='alpha'")
    page.evaluate("log.open.length=0")
    # Leave the click pair window before exercising a double-click.
    page.wait_for_timeout(415)
    alpha.dblclick(position={"x": 20, "y": 20})
    assert page.evaluate("log.open.length===1 && log.open[0]==='alpha'")
    title = page.locator("[data-board-open]")
    title.click()
    assert page.evaluate("log.open.join(',') === 'alpha,beta'")
    page.wait_for_timeout(415)
    title.dblclick()
    assert page.evaluate("log.open.join(',') === 'alpha,beta,beta'")
    b = title.bounding_box()
    bx, by = b["x"] + 8, b["y"] + 8
    page.mouse.move(bx,by)
    page.mouse.down()
    page.mouse.move(bx+20,by+10,steps=4)
    page.mouse.up()
    assert page.evaluate("log.open.length===3 && log.move.at(-1).key==='beta' && log.move.at(-1).final")
    page.evaluate("camera.setMode('hand')")
    title.click()
    assert page.evaluate("log.open.length===3")
    page.evaluate("camera.setMode('select')")
    box = alpha.bounding_box()
    x, y = box["x"] + 20, box["y"] + 20
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x+50, y+34, steps=4)
    page.mouse.up()
    assert page.evaluate("log.move.some(m=>!m.final) && log.move.at(-1).final")
    assert page.evaluate("log.move.at(-1).x===115 && log.move.at(-1).y===114")
    alpha.press("Shift+ArrowLeft")
    assert page.evaluate("log.move.at(-1).x===105 && log.move.at(-1).final")
    # The same client distance at 2x zoom moves the brick by half as many world units.
    page.evaluate("camera.setState({x:-130,y:-140,zoom:2})")
    box = alpha.bounding_box()
    x, y = box["x"] + 15, box["y"] + 15
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x+80, y+20, steps=4)
    page.mouse.up()
    assert page.evaluate("log.move.at(-1).x===145 && log.move.at(-1).y===124")
    # Space over a brick and a hand tool both move the view, preserving the brick.
    before_moves = page.evaluate("log.move.length")
    box = alpha.bounding_box()
    x, y = box["x"] + 15, box["y"] + 15
    page.mouse.move(x, y)
    page.keyboard.down("Space")
    page.mouse.down()
    page.mouse.move(x-60, y+40)
    page.mouse.up()
    page.keyboard.up("Space")
    close(state(page)["x"], -190)
    close(state(page)["y"], -100)
    assert page.evaluate("log.move.length") == before_moves
    page.evaluate("camera.setMode('hand')")
    page.locator("#view").press("ArrowRight")
    close(state(page)["x"], -238)
    page.evaluate("camera.setMode('select'); camera.setState({x:0,y:0,zoom:1});log.change.length=0")
    # Even on a scrollable page, an ordinary wheel keeps the world point under the pointer.
    page.evaluate("document.body.style.minHeight='180vh'")
    anchor = page.evaluate("camera.toWorld(110,75)")
    page.mouse.move(110,75)
    page.mouse.wheel(27,38)
    page.wait_for_function("log.change.length===1")
    assert state(page)["zoom"] < 1 and page.evaluate("scrollY") == 0
    close(page.evaluate("camera.toWorld(110,75).x"), anchor["x"])
    close(page.evaluate("camera.toWorld(110,75).y"), anchor["y"])
    page.mouse.wheel(0,-38)
    page.wait_for_function("log.change.length===2")
    for coordinate, expected in initial.items():
        close(state(page)[coordinate], expected)
    # Pinch-wheel, horizontal-only devices, and line-based wheels use the same anchored zoom.
    for index, event in enumerate([{"deltaY":-110,"ctrlKey":True},
                                   {"deltaX":-18,"shiftKey":True},{"deltaY":-1,"deltaMode":1}],3):
        before_zoom = state(page)["zoom"]
        page.locator("#view").dispatch_event("wheel",{"clientX":110,"clientY":75,**event})
        page.wait_for_function(f"log.change.length==={index}")
        assert state(page)["zoom"] > before_zoom
        newer = page.evaluate("camera.toWorld(110,75)")
        close(newer["x"],anchor["x"])
        close(newer["y"],anchor["y"])
    # Inline editors own scrolling even though their elements live under the viewport.
    page.evaluate("""() => {
      const editor=document.createElement('div'); editor.id='editor'; editor.dataset.boardControl='';
      editor.style.cssText='position:absolute;right:4px;top:4px;width:95px;height:80px;overflow:auto;background:white';
      const text=document.createElement('div'); text.style.height='520px';text.textContent='Editor';
      editor.append(text);view.append(editor);
    }""")
    before = state(page)
    page.locator("#editor").hover()
    page.mouse.wheel(0,95)
    page.wait_for_function("document.querySelector('#editor').scrollTop > 0")
    assert state(page)==before and page.evaluate("scrollY")==0
    page.evaluate("document.querySelector('#editor').remove();document.body.style.minHeight=''")
    # A capture-phase placement handler can own a tap without selecting, opening or moving the brick.
    page.evaluate("camera.setState({x:0,y:0,zoom:1}); view.addEventListener('pointerdown', e => e.preventDefault(), {capture:true,once:true})")
    counts = page.evaluate("[log.select.length,log.open.length,log.move.length]")
    title.click()
    assert page.evaluate("[log.select.length,log.open.length,log.move.length]")==counts
    # Dragging empty space continues outside the initial surface with no camera bounds.
    page.evaluate("camera.setState({x:-2800,y:1900,zoom:1.75})")
    page.mouse.move(100, 100)
    page.mouse.down()
    page.mouse.move(188, 145)
    page.mouse.up()
    close(state(page)["x"], -2712)
    close(state(page)["y"], 1945)
    page.evaluate("camera.fit(null,{silent:true})")
    viewport = page.locator("#view").bounding_box()
    for box in [alpha.bounding_box(),page.locator('[data-key="beta"]').bounding_box()]:
        assert box["x"] >= viewport["x"] and box["x"]+box["width"] <= viewport["x"]+viewport["width"]+1
        assert box["y"] >= viewport["y"] and box["y"]+box["height"] <= viewport["y"]+viewport["height"]+1
    # A distant item must still fit, and that small fitted zoom must survive save/restore.
    page.evaluate("document.querySelector('[data-key=beta]').style.left='80000px'; camera.fit()")
    fitted = state(page)
    assert fitted["zoom"] < .1
    page.evaluate("s => camera.setState(s)", fitted)
    close(state(page)["zoom"], fitted["zoom"], .000001)
    far = page.locator('[data-key="beta"]').bounding_box()
    assert far["x"] + far["width"] <= viewport["x"] + viewport["width"] + 1
    page.evaluate("camera.destroy()")
    previous = state(page)
    page.mouse.wheel(0, 100)
    page.wait_for_timeout(180)
    assert state(page) == previous and initial["zoom"] == 1


def pinch(page, context):
    cdp = context.new_cdp_session(page)
    # Pinch distance doubles, and the pinch midpoint moves right and down.
    before = page.evaluate("camera.toWorld(170,170)")

    def touch(kind, points):
        cdp.send("Input.dispatchTouchEvent",{"type":kind,"touchPoints":[
            {"id":i+1,"x":x,"y":y,"radiusX":2,"radiusY":2} for i,(x,y) in enumerate(points)
        ]})
    touch("touchStart",[(120,170)])
    touch("touchStart",[(120,170),(220,170)])
    touch("touchMove",[(100,185),(300,185)])
    close(state(page)["zoom"], 2)
    midpoint = page.evaluate("camera.toWorld(200,185)")
    close(before["x"],midpoint["x"])
    close(before["y"],midpoint["y"])
    touch("touchEnd",[])
    assert page.evaluate("log.change.length===1 && log.change[0].final && !log.move.length")
    # A single touch can drag a brick without converting the tap into an open action.
    page.evaluate("camera.setState({x:0,y:0,zoom:1})")
    touch("touchStart",[(110,125)])
    touch("touchMove",[(164,152)])
    touch("touchEnd",[])
    assert page.evaluate("log.move.at(-1).final && !log.open.length")
    close(page.evaluate("log.move.at(-1).x"),119)
    close(page.evaluate("log.move.at(-1).y"),107)
    title = page.locator("[data-board-open]").bounding_box()
    t = (title["x"] + 7, title["y"] + 6)
    touch("touchStart", [t])
    touch("touchEnd", [])
    assert page.evaluate("log.open.join(',') === 'beta'")


def main():
    site = Path(__file__).resolve().parents[1] / "site"
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Fixture,directory=site)) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as pw:
                b = pw.chromium.launch(executable_path=which("chromium"))
                for width in [1280,390]:
                    page = b.new_page(viewport={"width":width,"height":780})
                    errors = []
                    page.on("pageerror",lambda e: errors.append(str(e)))
                    page.goto(f"http://127.0.0.1:{server.server_port}/studio/camera-fixture")
                    page.evaluate(SETUP)
                    gestures(page)
                    assert not errors,errors
                    page.close()
                touch = b.new_context(viewport={"width":390,"height":800},is_mobile=True,has_touch=True)
                page = touch.new_page()
                page.goto(f"http://127.0.0.1:{server.server_port}/studio/camera-fixture")
                page.evaluate(SETUP)
                pinch(page,touch)
                b.close()
        finally:
            server.shutdown()
    print("Desktop/390px: click, double-click, dragging at 1x and 2x, pan, keyboard, wheel anchor, fit, teardown, direct two-finger pinch and touch drag passed.")


if __name__ == "__main__":
    main()
