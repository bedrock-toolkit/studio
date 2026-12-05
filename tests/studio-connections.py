"""Exercise late connections and invalidation in the browser's real skill graph."""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import expect, sync_playwright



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
    page.set_default_timeout(10000)
    page.locator("#app").wait_for()
    cards=page.locator("#board-items .board-item")
    source=cards.locator("xpath=self::*[@data-skill='audio']")
    child=cards.locator("xpath=self::*[@data-skill='transcribe']")
    expect(child).to_be_attached()
    def edge(key):
        return page.locator(f'#board-edges .flow-edge[data-to="{key}"]')
    key=child.get_attribute("data-key")
    start=source.get_attribute("data-key")
    expect(edge(key)).to_have_attribute("data-from", start)
    # Detach a real edge with the keyboard. Both endpoint bricks stay on the canvas.
    edge(key).get_by_role("button").press("Enter")
    expect(edge(key)).to_have_count(0)
    expect(child.locator(".nf-inlet")).to_be_visible()
    expect(source.locator(".nf-tray")).to_be_visible()
    source.locator(".nf-output-port").press("Enter")
    page.locator("dialog[open]").get_by_role("button", name="Transcribe speech", exact=True).click()
    expect(edge(key)).to_have_attribute("data-from",start)
    expect(child.locator(".nf-inlet")).to_be_hidden()
    expect(source.locator(".nf-tray")).to_be_hidden()
    expect(page.locator("#board-local-status")).to_have_attribute("data-state", "saved")
    page.reload()
    expect(edge(key)).to_have_attribute("data-from",start)


def native_library_drop(page):
    page.get_by_role("button", name="Add a brick", exact=True).click()
    library=page.locator("#board-library")
    library.get_by_role("searchbox").fill("pitch")
    shelf=library.locator('[data-skill="pitch"]')
    parent=page.locator('.board-item[data-skill="audio"]')
    shelf.drag_to(parent.locator(".nf-face"))
    pitch=page.locator('.board-item[data-skill="pitch"]')
    expect(pitch).to_have_count(1)
    key=pitch.get_attribute("data-key")
    expect(page.locator(f'#board-edges .flow-edge[data-to="{key}"]')).to_have_attribute("data-from",parent.get_attribute("data-key"))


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
            page.goto(f"http://127.0.0.1:{server.server_port}/studio/board.html")
            exercise_board(page)
            drag = browser.new_page(viewport={"width":1440,"height":940})
            drag.goto(f"http://127.0.0.1:{server.server_port}/studio/board.html")
            native_library_drop(drag)
            drag.close()
            mobile = browser.new_page(viewport={"width":390, "height":844}, is_mobile=True, has_touch=True)
            mobile.goto(f"http://127.0.0.1:{server.server_port}/studio/board.html")
            mobile.locator("#board-fit").tap()
            cut=mobile.locator("#board-edges .flow-disconnect").first
            target=cut.locator("..").get_attribute("data-to")
            cut.tap()
            expect(mobile.locator(f'#board-edges [data-to="{target}"]')).to_have_count(0)
            expect(mobile.locator(f'.board-item[data-key="{target}"]')).to_be_attached()
            browser.close()
        server.shutdown()
    print("Verified graph validation, native shelf drag, saved connections and mobile touch removal.")


if __name__ == "__main__":
    main()
