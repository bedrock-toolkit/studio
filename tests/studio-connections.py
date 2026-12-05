"""Exercise late connections and invalidation in the browser's real skill graph."""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from board_controls import choose_from_library, open_item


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
    folders=cards.locator("xpath=self::*[@data-kind='folder']")
    first=folders.first
    expect(first).to_be_visible()
    original=first.get_attribute("data-interview")
    def edge(key):
        return page.locator(f'#board-edges .flow-edge[data-to="{key}"]')
    source=page.locator(f'.board-item[data-interview="{original}"][data-skill="turns"]')
    questions=page.locator(f'.board-item[data-interview="{original}"][data-skill="questions"]')
    qkey=questions.get_attribute("data-key")
    skey=source.get_attribute("data-key")
    expect(edge(qkey)).to_have_attribute("data-from",skey)
    # Detach a real edge with the keyboard. Both endpoint bricks stay on the canvas.
    handle=edge(qkey).get_by_role("button")
    handle.press("Enter")
    expect(edge(qkey)).to_have_count(0)
    expect(questions).to_be_attached()
    source.locator('[data-flow-port="output"]').press("Enter")
    questions.locator('[data-flow-port="input"]').press("Enter")
    expect(edge(qkey)).to_have_attribute("data-from",skey)

    # Adding without a wire and connecting after placement is a separate path.
    page.keyboard.press("Escape")
    choose_from_library(page,"quotes")
    d=page.locator("#dialog[open]")
    d.get_by_role("button", name="Connect later").click()
    quote=page.locator(f'.board-item[data-interview="{original}"][data-skill="quotes"]').last
    key=quote.get_attribute("data-key")
    expect(edge(key)).to_have_count(0)
    quote.locator('[data-flow-port="input"]').press("Enter")
    # The only compatible method connects immediately. If a folder file also fits,
    # choosing the method itself is the entire action.
    if d.is_visible():
        d.get_by_role("button", name="Split speaker turns", exact=True).click()
    expect(edge(key)).to_have_attribute("data-from",skey)

    # Create four additional interviews with independent, functioning method trees.
    for index in range(2,6):
        page.locator('[data-board-tool="folder"]').click()
        d.get_by_label("Folder name").fill("Interview "+str(index))
        d.get_by_label("Starting flow").select_option(label="Copy flow from Station interview")
        d.get_by_role("button",name="Add folder").click()
        folder=folders.filter(has_text="Interview "+str(index)).first
        open_item(folder)
        page.locator(".material-folder input[type=file]").set_input_files({
          "name":f"Interview-{index}.txt","mimeType":"text/plain","buffer":f"Researcher: What happened on trip {index}?".encode()})
        expect(page.get_by_role("region",name="Source files",exact=True).locator(".material-list")).to_contain_text(f"Interview-{index}.txt")
        page.keyboard.press("Escape")
    expect(folders).to_have_count(5)
    ids=folders.evaluate_all("els=>els.map(e=>e.dataset.interview)")
    assert len(set(ids))==5 and ids[0]==original
    for i in ids:
        split=page.locator(f'.board-item[data-interview="{i}"][data-skill="turns"]')
        q=page.locator(f'.board-item[data-interview="{i}"][data-skill="questions"]')
        expect(edge(q.get_attribute("data-key"))).to_have_attribute("data-from",split.get_attribute("data-key"))
        expect(edge(split.get_attribute("data-key"))).to_have_attribute("data-from","folder:"+i)

    # A port on another interview must not silently change its input.
    unrelated=page.locator(f'.board-item[data-interview="{ids[-1]}"][data-skill="questions"]')
    old=edge(unrelated.get_attribute("data-key")).get_attribute("data-from")
    source.locator('[data-flow-port="output"]').press("Enter")
    unrelated.locator('[data-flow-port="input"]').press("Enter")
    expect(page.locator("#status")).to_contain_text("same interview")
    expect(edge(unrelated.get_attribute("data-key"))).to_have_attribute("data-from",old)
    page.keyboard.press("Escape")
    expect(page.locator("#board-local-status")).to_have_attribute("data-state","saved")
    page.reload()
    expect(folders).to_have_count(5)
    expect(edge(qkey)).to_have_attribute("data-from",skey)
    expect(edge(key)).to_have_attribute("data-from",skey)


def native_library_drop(page):
    page.get_by_role("button", name="Add a brick", exact=True).click()
    library=page.locator("#board-library")
    library.get_by_role("searchbox").fill("still frames")
    origin=library.locator('[data-skill="frames"]').bounding_box()
    folder=page.locator('.board-item[data-kind="folder"]').first
    target=folder.bounding_box()
    x,y=origin["x"]+origin["width"]/2,origin["y"]+origin["height"]/2
    tx,ty=target["x"]+target["width"]/2,target["y"]+target["height"]/2
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x+16,y+4,steps=4)
    page.wait_for_function("([x,y])=>!!document.elementFromPoint(x,y)?.closest('[data-kind=folder]')",arg=[tx,ty])
    page.mouse.move(tx,ty,steps=12)
    page.mouse.move(tx+1,ty)
    page.mouse.up()
    frames=page.locator('.board-item[data-skill="frames"]')
    expect(frames).to_have_count(1)
    key=frames.get_attribute("data-key")
    expect(page.locator(f'#board-edges .flow-edge[data-to="{key}"]')).to_have_attribute("data-from",folder.get_attribute("data-key"))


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
            # The incoming material wire is on screen at the initial mobile zoom.
            cut=mobile.locator("#board-edges .flow-disconnect").first
            target=cut.locator("..").get_attribute("data-to")
            cut.tap()
            expect(mobile.locator(f'#board-edges [data-to="{target}"]')).to_have_count(0)
            expect(mobile.locator(f'.board-item[data-key="{target}"]')).to_be_attached()
            browser.close()
        server.shutdown()
    print("Passed graph validation, deferred connections, five independent interview trees, restored wires and mobile touch removal.")


if __name__ == "__main__":
    main()
