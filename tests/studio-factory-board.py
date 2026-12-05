"""Install a file-based brick, run it on the board, then reopen its code and output."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import expect, sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def exercise(page, base):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(base + "/studio/board.html")
    expect(page.locator(".nf-inlet:visible")).to_be_visible()
    brick_id = page.evaluate("""async () => {
      const {buildFactoryBrick,installFactoryBrick} = await import('./factory-registry.js');
      const code = new Blob(['export async function run(file) { return new File([(await file.text()).toUpperCase()], "notes.md"); }']);
      const brick = await buildFactoryBrick({name:'Capitalize notes', description:'Uppercase a note.',
        author:'Test author', accepts:['txt'],produces:'md', runtime:'javascript'}, code);
      await installFactoryBrick(brick);
      return brick.id;
    }""")
    page.goto(base + "/studio/board.html?brick=" + brick_id)
    brick = page.locator('#board-items [data-kind="flow-brick"][data-skill="' + brick_id + '"]')
    expect(brick).to_have_count(1)
    expect(brick).to_contain_text("Capitalize notes")
    brick.locator(".nf-inlet").click()
    page.locator("dialog[open] input[type=file]").set_input_files({
        "name":"interview.txt", "mimeType":"text/plain", "buffer":"Een café".encode()})
    output = brick.locator(".nf-file").filter(has_text="notes.md")
    expect(output).to_be_visible(timeout=30000)
    output.click()
    with page.expect_download() as arrival:
        page.get_by_role("button", name="Download file", exact=True).click()
    assert arrival.value.path().read_text() == "EEN CAFÉ"
    page.keyboard.press("Escape")
    page.reload()
    expect(output).to_be_attached()
    expect(brick).to_have_count(1)

    # A portable project carries the brick and its bytes across browser profiles.
    archive = page.evaluate("""async () => {
      const {openLocalStudy} = await import('./local-study.js');
      const {createStudy} = await import('./study.js');
      const study = createStudy();
      const session = await openLocalStudy(study, {createInitial(){throw Error('Missing saved board')}});
      const blob = await study.serialize();
      const reader = new FileReader();
      const encoded= await new Promise(resolve=>{reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(blob)});
      session.dispose(); study.dispose();
      return encoded;
    }""")
    other = page.context.browser.new_page()
    other.goto(base + "/studio/board.html")
    other.evaluate("""async encoded => {
      const {createStudy} = await import('./study.js');
      const study = createStudy();
      const blob = new Blob([Uint8Array.from(atob(encoded), c=>c.charCodeAt(0))]);
      await study.load(blob);
      const item = study.board.items.find(i=>i.factory);
      if(!(item.factory.code instanceof Blob) || (await item.outputs[0].artifact.value.blob.text()) !== 'EEN CAFÉ')
        throw Error('Factory code or output did not survive backup');
      const {runBoardBrick} = await import('./factory-board.js');
      const {importMachineFile,machineBlob} = await import('./machine-files.js');
      const file = await importMachineFile(new File(['fresh'], 'again.txt'));
      window.runImported = runBoardBrick(item,file,{filename:'again.txt'}).then(async output=>(await machineBlob(output)).text());
    }""", archive)
    other.get_by_role("button", name="Run brick", exact=True).click()
    assert other.evaluate("window.runImported") == "FRESH"
    other.close()
    assert not errors, errors


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=root/"site")) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            exercise(browser.new_page(), f"http://127.0.0.1:{server.server_port}")
            browser.close()
        server.shutdown()
    print("Verified a Factory brick on the board, its file download and running a backed-up copy in a fresh browser profile.")
