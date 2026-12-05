"""Exercise late connections and invalidation in the browser's real skill graph."""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import sync_playwright


class StaticSite(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


GRAPH_CHECK = """async () => {
    const {createStudio, namespace, checkArtifact} = await import('../engine.js');
    const kit = createStudio();
    const text = (id, value) => ({id, type:namespace+'InterviewTranscript', value:{text:value}});
    const equal = (actual, expected) => {
        if (JSON.stringify(actual) !== JSON.stringify(expected)) throw Error(JSON.stringify(actual));
    };
    const rejects = (fn, clue) => {
        try { fn(); } catch(error) { if (error.message.includes(clue)) return; throw error; }
        throw Error('Expected error about ' + clue);
    };
    kit.setSources([text('a', 'Sue: Really?')]);
    const q = kit.add('questions'); // Child is placed before either of its possible parents.
    const s = kit.add('turns', 'a', 'original-split');
    const s2 = kit.add('turns', 'a');
    equal(kit.isAttached(q), false);
    rejects(() => kit.ordered(), 'Connect an input');
    kit.connect(q,s);
    equal(kit.ordered([q]).map(n=>n.id), [s,q]);
    rejects(() => kit.connect(s,q), 'loop');
    rejects(() => kit.connect(q,q), 'loop');
    rejects(() => kit.connect(q,'a'), 'cannot use');
    await kit.run(s);
    await kit.run(s2);
    await kit.run(q);
    const oldOutput = kit.artifact(q).id;
    const retained = kit.artifact(s2).id;
    const qOutput = kit.artifact(q);
    equal(kit.connect(q,s).size, 0);
    equal(kit.artifact(q).id, oldOutput);
    kit.addSource(text('b','Bo: Why?'));
    rejects(() => kit.addSource(text('a','Overwritten')), 'own name');
    rejects(() => kit.add('turns','b',s), 'own ID');
    kit.connect(s,'b');
    equal(kit.artifact(s), null); equal(kit.artifact(q),null);
    equal(kit.history.get(oldOutput).artifact.id,oldOutput);
    equal(kit.artifact(s2).id,retained);
    kit.connect(q,s2); await kit.run(q);
    if (kit.artifact(q).id === qOutput.id) throw Error('Reused stale output');
    kit.connect(s2,null);
    equal(kit.isAttached(q),false);
    equal(kit.artifact(q),null);
    kit.remove(s2);
    equal(kit.nodes.map(n => n.id), [s]);
    const invalid = [
        {type:namespace+'InterviewReview', value:{sourceId:'',layers:[]}},
        {type:namespace+'CodedPassages', value:{type:'AnnotationPage',items:[{}]}},
        {type:namespace+'CsvFile', value:{filename:'file',text:'words',mediaType:'text/html'}},
        {type:123, value:{}},
    ];
    for (const artifact of invalid) rejects(()=>checkArtifact(artifact),'format');
    kit.dispose();
}"""


def exercise_board(page):
    page.locator("#app").wait_for(state="visible", timeout=15000)
    flow = page.locator("#flow")
    shelf = page.locator("#bricks")
    def drag(origin, target, offset=None):
        # Start dragging before scrolling to a distant target. The shelf can be
        # taller than the viewport and Playwright's one-hop drag can miss it.
        origin.scroll_into_view_if_needed()
        box = origin.bounding_box()
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + 10, y, steps=4)
        target.scroll_into_view_if_needed()
        box = target.bounding_box()
        dx, dy = offset or (box["width"] / 2, box["height"] / 2)
        x, y = box["x"] + dx, box["y"] + dy
        page.mouse.move(x, y, steps=5)
        page.mouse.move(x + 1, y)
        page.mouse.up()
    def ids():
        return set(flow.locator(".brick-line").evaluate_all("rows => rows.map(row => row.dataset.node)"))
    def new_brick(before):
        added = ids() - before
        assert len(added) == 1
        return flow.locator('[data-node="' + added.pop() + '"]')
    before = ids()
    initial = len(before)
    drag(shelf.locator('[data-skill="turns"]'), page.locator(".source-row"))
    assert flow.locator(".brick-line").count() == initial + 1
    split_row = new_brick(before)
    split = split_row.locator(".block")
    split_id = split_row.get_attribute("data-node")
    before = ids()
    drag(shelf.locator('[data-skill="questions"]'), split)
    assert flow.locator(".brick-line").count() == initial + 2
    wire = page.locator('.wire-disconnect[data-wire="' + new_brick(before).get_attribute("data-node") + '"]')
    wire.wait_for()
    assert "Split speaker turns" in wire.get_attribute("aria-label")

    # Directly dropping onto an incompatible input must leave the graph alone.
    drag(shelf.locator('[data-skill="pitch"]'), page.locator(".source-row"))
    assert flow.locator(".brick-line").count() == initial + 2

    # Place a brick on blank paper, then use its dialog entirely by keyboard.
    before = ids()
    drag(shelf.locator('[data-skill="questions"]'), page.locator(".loose-drop"))
    assert flow.locator(".brick-line").count() == initial + 3
    loose = new_brick(before)
    connector = loose.get_by_role("button", name="Connect input", exact=True)
    connector.press("Enter")
    dialog = page.locator("dialog[open]")
    dialog.get_by_label("Use material from").select_option(split_id)
    dialog.get_by_role("button", name="Connect input", exact=True).press("Enter")
    wire = page.locator('.wire-disconnect[data-wire="' + loose.get_attribute("data-node") + '"]')
    wire.wait_for()
    assert "Split speaker turns" in wire.get_attribute("aria-label")
    wire.hover()
    assert wire.locator("span").evaluate("face => getComputedStyle(face).opacity") == "1"
    assert wire.bounding_box()["width"] >= 44 and wire.bounding_box()["height"] >= 44
    wire.press("Enter")
    connector.wait_for()
    assert flow.locator(".brick-line").count() == initial + 3
    assert wire.count() == 0

    # A non-drag shelf path must offer the same disconnected placement.
    before = ids()
    shelf.locator('[data-skill="quotes"]').press("Enter")
    dialog.get_by_role("button", name="Add without an input", exact=True).press("Enter")
    assert flow.locator(".brick-line").count() == initial + 4
    assert new_brick(before).get_by_role("button", name="Connect input", exact=True).is_visible()


def main():
    directory = Path(__file__).resolve().parents[1] / "site"
    handler = partial(StaticSite, directory=str(directory))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            page = browser.new_page()
            page.goto(f"http://127.0.0.1:{server.server_port}/studio/skills/")
            page.evaluate(GRAPH_CHECK)
            page.goto(f"http://127.0.0.1:{server.server_port}/studio/")
            exercise_board(page)
            mobile = browser.new_page(viewport={"width":390, "height":844}, is_mobile=True, has_touch=True)
            mobile.goto(f"http://127.0.0.1:{server.server_port}/studio/")
            cut = mobile.locator(".wire-disconnect").first
            cut.wait_for()
            target = cut.get_attribute("data-wire")
            assert cut.locator("span").evaluate("face => getComputedStyle(face).opacity") == "1"
            cut.tap()
            assert mobile.locator('[data-node="' + target + '"] .brick-connect').is_visible()
            browser.close()
        server.shutdown()
    print("Passed deferred connections, cycle rejection, ordering, invalidation and artifact checks; native drag, keyboard reconnection and touch wire controls.")


if __name__ == "__main__":
    main()
