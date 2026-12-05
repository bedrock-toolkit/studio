"""Build, run, export, reimport and install an ordinary file-in/file-out brick."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from shutil import which
from threading import Thread
from tempfile import TemporaryDirectory
from zipfile import ZipFile
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import expect, sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def echo_wasm():
    """Compiled echo module with the Factory's file ABI, without a compiler dependency."""
    def section(tag, data):
        return bytes([tag, len(data)]) + data

    def export(name, kind, index):
        return bytes([len(name)]) + name.encode() + bytes([kind, index])

    exports = [export("memory", 2, 0), export("alloc", 0, 0), export("run", 0, 1),
               export("result_len", 0, 2)]
    return (b"\x00asm\x01\x00\x00\x00"
            + section(1, bytes.fromhex("03 60 01 7f 01 7f 60 02 7f 7f 01 7f 60 00 01 7f"))
            + section(3, bytes.fromhex("03 00 01 02"))
            + section(5, bytes.fromhex("01 00 01"))
            + section(6, bytes.fromhex("01 7f 01 41 00 0b"))
            + section(7, bytes([len(exports)]) + b"".join(exports))
            + section(10, bytes.fromhex("03 04 00 41 00 0b 08 00 20 01 24 00 20 00 0b 04 00 23 00 0b")))


def run_test(page):
    page.locator("#run").click()
    expect(page.locator("#result")).to_be_visible(timeout=20000)


def exercise(page, base, directory):
    page.goto(base + "/factory/?project=fieldwork")
    expect(page.locator("#test-heading")).to_be_visible()
    page.locator("#example").click()
    run_test(page)
    expect(page.locator("#result-text")).to_have_text("words\n10\n")

    page.locator("#edit-docs").click()
    manifest = json.loads(page.locator("#manifest").input_value())
    manifest["author"] = "Field research team"
    page.locator("#manifest").fill(json.dumps(manifest))
    original = page.locator("#markdown").input_value().replace("Author: Brickbox", "Author: Field research team")
    page.locator("#markdown").fill(original + "\nChecked with ten words.\n")
    page.locator("#apply").click()
    expect(page.locator("#result")).to_be_hidden()
    run_test(page)
    with page.expect_download() as downloading:
        page.locator("#download").click()
    archive = directory / "brick.zip"
    downloading.value.save_as(archive)
    with ZipFile(archive) as package:
        assert set(package.namelist()) == {"skill.js", "skill.json", "SKILL.md"}
        assert "Checked with ten words." in package.read("SKILL.md").decode()
        assert json.loads(package.read("skill.json"))["accepts"] == ["txt", "md"]
        assert json.loads(package.read("skill.json"))["author"] == "Field research team"
    # Exercise the directory writer through actual FileSystemDirectoryHandles.
    assert page.evaluate("""async () => {
      const {readPackage,writePackageFolder,downloadPackage}=await import('./package.js');
      const {buildFactoryBrick}=await import('../studio/factory-registry.js');
      const pkg=await buildFactoryBrick({name:'Save files',description:'Keep a file',accepts:['txt'],produces:'txt',runtime:'javascript'},new Blob(['export const run=f=>f']));
      const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle('factory-check',{create:true});
      const name=await writePackageFolder(pkg,dir), other=await writePackageFolder(pkg,dir);
      const folder=await dir.getDirectoryHandle(name);
      const code=await (await folder.getFileHandle('skill.js')).getFile();
      return name!==other && await code.text()==='export const run=f=>f' &&
        (await readPackage(await downloadPackage(pkg))).pkg.id===pkg.id &&
        (await readPackage(folder)).pkg.id===pkg.id;
    }""")
    page.locator("#code").set_input_files(archive)
    expect(page.locator("#drop-title")).to_have_text("brick.zip")
    page.locator("#sample").click()
    run_test(page)
    with page.expect_request(lambda req: req.is_navigation_request() and "/studio/board.html?" in req.url) as navigation:
        page.locator("#install").click()
    page.wait_for_url("**/studio/board.html*", wait_until="load")
    params = parse_qs(urlparse(navigation.value.url).query)
    assert params["project"] == ["fieldwork"] and params["brick"][0].startswith("factory-")
    page.goto(base + "/factory/")
    assert page.evaluate("""async id => {
      const {getFactoryBrick}=await import('../studio/factory-registry.js');
      return Boolean((await getFactoryBrick(id))?.code);
    }""", params["brick"][0])

    page.locator("#code").set_input_files({"name":"echo.wasm", "mimeType":"application/wasm", "buffer":echo_wasm()})
    page.get_by_label("What does it do?").fill("Return the input bytes.")
    page.get_by_label("Input extensions").fill("txt")
    page.get_by_label("Output extension").fill("txt")
    page.locator("#test-file").set_input_files({"name":"check.txt", "mimeType":"text/plain", "buffer":b"Three lines\nOnly two."})
    run_test(page)
    expect(page.locator("#result-text")).to_have_text("Three lines\nOnly two.")
    with page.expect_download() as downloading:
        page.locator("#download").click()
    with ZipFile(downloading.value.path()) as package:
        assert package.read("module.wasm") == echo_wasm()
        assert b"export async function run(" in package.read("skill.js")

    page.locator("#code").set_input_files({"name":"broken.js","mimeType":"text/javascript","buffer":b"export const value = 2;"})
    page.get_by_label("What does it do?").fill("Test a missing entry point.")
    page.get_by_label("Input extensions").fill("txt")
    page.get_by_label("Output extension").fill("txt")
    page.locator("#sample").click()
    page.locator("#run").click()
    expect(page.locator("#run-status")).to_contain_text("Export a function called run")
    expect(page.get_by_label("What does it do?")).to_have_value("Test a missing entry point.")
    expect(page.locator("#finish")).to_be_hidden()
    assert page.evaluate("""async () => {
      const {runFactoryBrick,buildFactoryBrick,verifyFactoryPackage}=await import('../studio/factory-registry.js');
      const fields={name:'Local check',description:'Read just the input',accepts:['txt'],produces:'txt',runtime:'javascript'};
      const code=new Blob([`export async function run(file) {
        let offline, storageUnavailable;
        try { await fetch('https://example.invalid'); offline=false; } catch { offline=true; }
        try { await navigator.storage.getDirectory(); storageUnavailable=false; } catch { storageUnavailable=true; }
        return [await file.text(),offline,storageUnavailable,typeof document].join('|');
      }`]);
      const pkg=await buildFactoryBrick(fields,code);
      const input=new File(['safe'],'input.txt');
      const output=await runFactoryBrick(pkg,input);
      let changed=false, stopped=false;
      try {await verifyFactoryPackage({...pkg,code:new Blob(['other'])})} catch {changed=true}
      const slow=await buildFactoryBrick(fields,new Blob(['export async function run(){return new Promise(()=>{})}']));
      const abort=new AbortController();
      const pending=runFactoryBrick(slow,input,{signal:abort.signal});
      setTimeout(()=>abort.abort(),60);
      try {await pending} catch(e) {stopped=e.name==='AbortError'}
      return (await output.text())==='safe|true|true|undefined' && changed && stopped &&
        !document.querySelector('iframe');
    }""")


def main():
    site = Path(__file__).resolve().parents[1] / "site"
    with TemporaryDirectory() as working, ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=site)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}"
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            page = browser.new_page(viewport={"width":1440,"height":920})
            exercise(page, base, Path(working))
            phone = browser.new_page(viewport={"width":390,"height":844}, has_touch=True, is_mobile=True)
            phone.goto(base + "/factory/")
            assert phone.evaluate("document.documentElement.scrollWidth===innerWidth")
            for control in phone.locator("button:visible, summary:visible, a:visible").all():
                assert control.bounding_box()["height"] >= 44
            phone.locator("#example").tap()
            run_test(phone)
            expect(phone.locator("#download-result")).to_have_text("field-notes.count-words.csv")
            assert phone.evaluate("document.documentElement.scrollWidth===innerWidth")
            browser.close()
        server.shutdown()
    print("Verified JavaScript and WebAssembly, portable package edits and round trips, installation, sandbox isolation, cancellation and 390px touch.")


if __name__ == "__main__":
    main()
