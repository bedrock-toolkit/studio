"""Public canvas gestures and accessible inline controls for browser regression tests."""
from playwright.sync_api import expect


def blank_rect(page, width=8, height=8):
    """Choose unobscured canvas space at a given screen size."""
    return page.locator("#board-viewport").evaluate("""(viewport, size) => {
        const [w,h]=size, r=viewport.getBoundingClientRect();
        const free=(x,y)=>{
            const target=document.elementFromPoint(x,y);
            return viewport.contains(target) && !target.closest('.board-item,[data-board-control],button,dialog');
        };
        for(let top=Math.ceil(r.top)+80; top+h<r.bottom-56; top+=12){
          for(let left=Math.ceil(r.left)+82; left+w<r.right-12; left+=12){
            if([[0,0],[w,0],[0,h],[w,h],[w/2,h/2]].every(([dx,dy])=>free(left+dx,top+dy)))
              return {x:left,y:top,width:w,height:h};
          }
        }
        throw Error('No empty canvas rectangle of the requested size is visible');
    }""", [width, height])


def place_point(page, *, touch=False):
    rect=blank_rect(page)
    point=(rect["x"],rect["y"])
    if touch:
        page.touchscreen.tap(*point)
    else:
        page.mouse.click(*point)
    return point


def editor(page):
    panel = page.locator("[data-board-inline]")
    expect(panel).to_be_visible()
    expect(page.locator("dialog[open]")).to_have_count(0)
    return panel


def write_inline(page, text):
    panel=editor(page)
    panel.get_by_role("textbox").fill(text)
    # Finish with the native keyboard exit; no extra click is required to save.
    expect(panel.get_by_role("button", name="Done", exact=True)).to_have_count(0)
    panel.get_by_role("textbox").press("Escape")
    expect(panel).to_be_hidden()
    expect(page.locator("dialog[open]")).to_have_count(0)


def rect(item):
    return item.evaluate("""e=>Object.fromEntries(['left','top','width','height']
      .map(k=>[k,parseFloat(e.style[k])]))""")


def world_point(page, x, y):
    return page.locator("#board-world").evaluate("""(world, p)=>{
      const r=world.getBoundingClientRect();
      const zoom=new DOMMatrix(getComputedStyle(world).transform).a;
      return [(p[0]-r.left)/zoom,(p[1]-r.top)/zoom,zoom];
    }""",[x,y])
