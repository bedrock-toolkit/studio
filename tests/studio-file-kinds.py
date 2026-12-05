"""Classify ambiguous files, make captions from real times, and reopen their original bytes."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import expect, sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def check_data(page, url):
    page.goto(url + "source.js")
    page.evaluate("""async () => {
      const {importMachineFile, machineBlob} = await import('./machine-files.js');
      const {classifyFile, needsFileKind, fileKindLabel} = await import('./file-kinds.js');
      const {runSkill} = await import('./engine.js');
      const file = (text,name,mime='') => importMachineFile(new File([text],name,{type:mime}));
      const assert = (ok,note) => {if (!ok) throw Error(note)};
      const invalid = async (operation, expected) => {
        try { await operation(); } catch(error) { assert(error.message.includes(expected), error.message); return; }
        throw Error('Expected to reject invalid input');
      };
      for (const name of ['account.TXT','field.md','ideas.json','survey.CSV'])
        assert(needsFileKind(await file('ordinary notes', name, 'video/mp4')),name);
      assert(fileKindLabel(await file('x','Photo.webp','text/plain')) === 'Image file','WebP is an image');
      assert(fileKindLabel(await file('x','Visit.qdpx')) === 'Qualitative coding project','QDPX label');
      const {isRasterFile, previewMachineFile} = await import('./machine-files.js');
      const pixel = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl21CUAAAAASUVORK5CYII='),v=>v.charCodeAt(0));
      const image = await file(pixel,'still.png','image/png');
      const preview = previewMachineFile(image);
      document.body.append(preview);
      await preview.decode();
      assert(preview.naturalWidth===1 && isRasterFile(image), 'PNG preview');
      assert(!isRasterFile(await file('<svg/>','photo.png','image/svg+xml')), 'Active image MIME refused');
      const written = await classifyFile(await file('Participant: train', 'words.txt'), 'transcript');
      await invalid(()=>runSkill('caption-file',written),'start time');
      const table = await file('a,b\\n4,2','results.csv');
      await invalid(()=>classifyFile(table,'pitch'),'time_seconds,pitch_hz');
      assert(fileKindLabel(await classifyFile(table,'table')) === 'Data table','plain table');
      const pitch = await classifyFile(await file('time_seconds,pitch_hz\\n0.1,220\\n0.2,','p.csv'),'pitch');
      assert(pitch.value.points.length===2 && pitch.value.points[1].hz === null,'pitch rows');
      const turns = await classifyFile(await file('[{"text":"Hello","speaker":"Mo"}]', 't.json'),'json-turns');
      assert(turns.value.turns[0].speaker==='Mo','ordinary JSON without a vocabulary identifier');
      const bad = await file('[{}]','bad.json');
      await invalid(()=>classifyFile(bad,'json-turns'),'Speaker turns');
      async function parseSrt() {
        const srt=await file('1\\n00:00:02,005 --> 00:00:03,550\\nOn the platform.','timed.srt');
        const ready=await runSkill('caption-file',srt);
        const text=await (await machineBlob(ready)).text();
        assert(text.startsWith('WEBVTT') && text.includes('00:00:02.005 --> 00:00:03.550'),'SRT timing');
      }
      await parseSrt();
    }""")


def check_board(page, url):
    page.goto(url)
    desk = page.locator("#dialog")
    original_text = "1\n00:00:02,005 --> 00:00:03,550\nOn the platform."
    with page.expect_file_chooser() as picker:
        page.locator('[data-board-tool="file"]').click()
    picker.value.set_files({"name":"Visit.txt","mimeType":"text/plain","buffer": original_text.encode()})
    tile = page.get_by_role("button", name="Open Visit.txt", exact=True)
    expect(tile).to_contain_text("Unknown")
    tile.press("Enter")
    kind = desk.get_by_label("What’s in this file?")
    kind.select_option("transcript")
    desk.get_by_role("button", name="Use this type").click()
    desk.get_by_role("button", name="Make timed transcript file").click()
    converted = page.get_by_role("button", name="Open Visit.vtt", exact=True)
    expect(converted).to_contain_text("Transcript file")
    expect(tile).to_contain_text("Transcript file")
    expect(page.locator("#board-local-status")).to_have_attribute("data-state","saved")
    page.reload()
    expect(tile).to_contain_text("Transcript file")
    tile.press("Enter")
    with page.expect_download() as downloaded:
        desk.get_by_role("button", name="Download file").click()
    assert downloaded.value.path().read_bytes() == original_text.encode()
    page.keyboard.press("Escape")
    converted.press("Enter")
    with page.expect_download() as downloaded:
        desk.get_by_role("button", name="Download file").click()
    assert b"00:00:02.005 --> 00:00:03.550" in downloaded.value.path().read_bytes()


def check_inlet(page, url):
    page.goto(url)
    page.locator('[data-board-tool="method"]').click()
    page.locator('#board-library [data-skill="turns"]').click()
    brick = page.locator('#board-items [data-kind="flow-brick"][data-skill="turns"]')
    desk = page.locator("#dialog")
    source = {"name":"Speech.md","mimeType":"text/markdown","buffer":b"Mo: It was easy."}
    def choose_file():
        brick.locator(".nf-inlet").click()
        with page.expect_file_chooser() as picker:
            desk.get_by_role("button", name="Choose from device").click()
        picker.value.set_files(source)
        expect(desk.get_by_label("What’s in this file?")).to_be_visible()
    choose_file()
    page.keyboard.press("Escape")
    expect(desk).not_to_be_visible()
    expect(brick.locator(".nf-file")).to_have_count(0)
    choose_file()
    desk.get_by_label("What’s in this file?").select_option("transcript")
    desk.get_by_role("button", name="Use file", exact=True).click()
    expect(brick.locator(".nf-file").filter(has_text="Speech.turns.json")).to_be_visible()


if __name__ == "__main__":
    site = Path(__file__).resolve().parents[1] / "site"
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=site)) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}/studio/"
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            page = browser.new_page(viewport={"width":390,"height":844})
            check_data(page,url)
            check_board(page,url)
            check_inlet(browser.new_page(),url)
            browser.close()
        server.shutdown()
    print("Verified explicit file types, pitch validation, typed JSON, real caption times and saved original bytes at 390px.")
