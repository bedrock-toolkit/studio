"""Run a configured brick and check that emptying its tray preserves filed pictures."""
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
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(base + "/studio/")
    expect(page.get_by_text("Whisper by OpenAI", exact=True)).to_be_visible()
    page.locator('[data-board-tool="method"]').click()
    page.locator('#board-library [data-skill="frames"]').click()
    item = page.locator('.board-item[data-skill="frames"]')
    item.locator(".nf-config").press("Enter")
    dialog = page.locator("dialog[open]")
    name = dialog.get_by_label("Output name")
    name.fill("unsafe/name")
    dialog.get_by_role("button", name="Save settings").click()
    expect(name).to_have_value("unsafe/name")
    name.fill("Field pictures")
    dialog.get_by_label("Number of pictures").fill("2")
    dialog.get_by_role("button", name="Save settings").click()
    page.locator('#board-fit').click()
    item.locator(".nf-inlet").click()
    dialog.get_by_role("button", name="station-interview.webm").click()
    folder = item.locator(".nf-file").first
    expect(folder).to_have_accessible_name("Open Field pictures", timeout=60000)
    expect(folder).to_contain_text("2 files")
    folder.click()
    expect(dialog.locator(".nf-file")).to_have_count(2)
    page.keyboard.press("Escape")
    page.locator('[data-board-tool="folder"]').click()
    dialog.get_by_label("Folder name").fill("Research")
    dialog.get_by_role("button", name="Create folder", exact=True).click()
    item.focus()
    item.locator(".nf-send-folder").click()
    dialog.get_by_role("button", name="Research", exact=True).click()
    filed = page.locator('.board-item[data-kind="file-folder"]').filter(has_text="Field pictures")
    expect(filed).to_be_attached()
    item.focus()
    item.locator(".nf-clear").click()
    dialog.get_by_role("button", name="Remove file", exact=True).click()
    expect(item.locator(".nf-file")).to_have_count(0)
    expect(filed).to_be_attached()
    expect(page.locator("#board-local-status")).to_have_attribute("data-state", "saved")
    page.reload()
    expect(filed).to_be_attached()
    expect(item.locator(".nf-file")).to_have_count(0)
    item.focus()
    item.locator(".nf-config").press("Enter")
    expect(dialog.get_by_label("Output name")).to_have_value("Field pictures")
    expect(dialog.get_by_label("Number of pictures")).to_have_value("2")
    assert not errors, errors


def shared_trays(page):
    # The same audio can be shown at the ends of two different branches.
    # Clearing one tray alone must leave the other branch's audio available.
    page.evaluate("""async () => {
      const {createNativeFlow} = await import('./board-native-flow.js');
      const source = {id:'root-audio', skillId:'audio', kind:'flow-brick', keep:true, outputs:[]};
      const makeLeaf = (id, skillId) => ({id, kind:'flow-brick', skillId, from:source.id, outputs:[]});
      const a = makeLeaf('a','transcribe'), b = makeLeaf('b','pitch');
      source.outputs.push({name:'speech.wav', artifact:{
        id:'urn:test:sample',type:'https://bedrock-toolkit.github.io/studio/studio/vocab#AudioSamples',
        value:{samples:new Float32Array(10),sampleRate:16000}, provenance:{'@id':'urn:test:sample'}
      }});
      const items = [source,a,b], panels=new Map();
      let confirm;
      const flow = createNativeFlow({study:{board:{items},touch(){}},
        openDialog(title, hint, action){ confirm = action; }, closeDialog(){}, announce(){},
        refresh(){items.forEach(item=>flow.refresh(item));}
      });
      for(const item of items) {
        const panel=document.createElement('div');
        panels.set(item.id,panel);
        flow.mount(panel,item);
      }
      const tray = id => panels.get(id).querySelector('.nf-files');
      const clear = id => {
        panels.get(id).querySelector('.nf-clear').click();
        confirm.click();
      };
      if (!tray('a').children.length || !tray('b').children.length) throw Error('Missing shared audio');
      clear('a');
      if (tray('a').children.length || tray('b').children.length !== 1 || source.outputs.length !== 1)
        throw Error('Clearing a tray also removed a sibling file');
      clear('b');
      if (source.outputs.length || a.hiddenOutputIds?.length || b.hiddenOutputIds?.length)
        throw Error('Unused audio still retained');
      flow.dispose();
    }""")


if __name__ == "__main__":
    site = Path(__file__).resolve().parents[1] / "site"
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=site)) as http:
        Thread(target=http.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which('chromium'))
            page = browser.new_page(viewport={"width":1440, "height":900})
            exercise(page, f"http://127.0.0.1:{http.server_port}")
            shared_trays(page)
            browser.close()
        http.shutdown()
    print("Verified configured FFmpeg frame count and name, folder results, durable settings and safe tray clearing.")
