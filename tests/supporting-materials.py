"""Verify document intake, original-byte downloads and portable study reopening in Chromium."""
import io
import json
import runpy
import tempfile
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread
from zipfile import ZIP_STORED, ZipFile

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
PagesHandler = runpy.run_path(str(ROOT / "tests/studio-browser.py"))["PagesHandler"]
PPTX_TYPE = "application/vnd.openxmlformats-officedocument.presentationml.presentation"

# This fixture uses the original study.json + attachments layout.
def legacy_study():
    identity = "urn:uuid:242c9cbe-3441-4ae1-b44d-255a68096bab"
    old = {
        "format": 1, "title": "Original study", "question": "What stands out?", "guide": "",
        "active": "older", "interviews": [{
            "id": "older", "name": "Older interview", "notes": "", "phase": "",
            "sources": [{"id": "transcript", "label": "Supplied transcript",
                         "type": "https://bedrock-toolkit.github.io/studio/studio/vocab#InterviewTranscript",
                         "value": {"text": "Participant: The deck helped."}, "provenance": {"@id": identity}}],
            "nodes": [], "settings": [], "reviewFlags": [], "reviews": [], "observations": [],
            "view": {"sections": {}}, "pendingInputs": [],
        }],
    }
    buf = io.BytesIO()
    with ZipFile(buf, "w", ZIP_STORED) as archive:
        archive.writestr("study.json", json.dumps(old))
    return buf.getvalue()


def read_check():
    return """async () => {
      const {fromText,supportingFile,loadFile,revisedTranscript}=await import('./source.js');
      const {createStudy}=await import('./study.js');
      const assert=(test,msg)=>{if (!test) throw Error(msg)};
      const study=createStudy();
      const session=study.addInterview({name:'A',sources:[fromText('Researcher: Did you see it?')]});
      const [split]=session.kit.nodes;
      const starterIds=session.kit.nodes.map(n=>n.id).join();
      assert(session.kit.nodes.some(n=>n.skillId==="review"),"New interview has no view brick");
      const result=await session.kit.run(split.id);
      const note=new File(['Participant: Keep this exact text.'],'notes.txt',{type:'text/plain'});
      const doc=supportingFile(note), duplicate=supportingFile(note);
      assert((await loadFile(note)).id==='transcript','Transcript intake changed');
      assert(!doc.value.text && !doc.value.url && !doc.value.poster && !doc.value.html,'Document has an active preview');
      assert(duplicate.id!==doc.id && duplicate.provenance['@id']!==doc.provenance['@id'],'Same filename collided');
      const decisions=[{nodeId:split.id,skillId:split.skillId,outputId:result.id,decision:'approved',time:new Date().toISOString()}];
      session.view.decisions=decisions;
      session.reviewFlags.set(split.id,true); session.reviews.set(split.id,result.id);
      study.addMaterial([doc,duplicate]);
      assert(session.kit.artifact(split.id)===result && session.kit.nodes.map(n=>n.id).join()===starterIds &&
        session.view.decisions===decisions && session.reviews.get(split.id)===result.id,'Adding references altered analysis');
      assert(!session.kit.compatible('turns',doc.id),'Field note accepted as a transcript');
      const earlier=session.kit.sources.get('transcript');
      const revised=revisedTranscript(fromText('Researcher: Did you see the sign?'),earlier);
      study.addMaterial([revised]);
      assert(split.from==='transcript' && split.output===result && session.kit.sources.size===4,'Revision silently rewired an existing brick');
      const split2=session.kit.add('turns',revised.id);
      const corrected=await session.kit.run(split2);
      assert(corrected.provenance['prov:wasDerivedFrom']['@id']===revised.provenance['@id'],'Choice of revised source lost');
      const blank=study.addInterview({name:'Documents only',starter:false,sources:[doc]});
      study.addMaterial([duplicate]);
      assert(!blank.kit.nodes.length && blank.kit.sources.size===2,'Supporting files automatically started analysis');
      study.activate(session.id);
      const restored=createStudy(); await restored.load(await study.serialize());
      const a=restored.active;
      assert(a.kit.sources.size===4 && a.kit.sources.get(duplicate.id).provenance['@id']===duplicate.provenance['@id'],'Document identities lost on reopen');
      assert(restored.id===study.id && a.kit.sources.get(revised.id).provenance['prov:wasRevisionOf']['@id']===earlier.provenance['@id'],'Study/revision identity lost');
      assert(a.kit.artifact(split.id).id===result.id && a.reviews.get(split.id)===result.id,'Result IDs or approval changed');
      assert((await a.kit.sources.get(doc.id).value.blob.text())===(await note.text()),'Text bytes changed');
      study.dispose(); restored.dispose();
    }"""


def main():
    deck = io.BytesIO()
    with ZipFile(deck, "w", ZIP_STORED) as pptx:
        pptx.writestr("ppt/presentation.xml", '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>')
    documents = [
        {"name": "Interview deck.pptx", "mimeType": PPTX_TYPE, "buffer": deck.getvalue()},
        {"name": "Reference-" + ("a" * 170) + ".pdf", "mimeType": "application/pdf", "buffer": b"%PDF-1.6\n\x00\xCA\xFE\n%%EOF"},
        {"name": "Private notes.txt", "mimeType": "text/plain", "buffer": b"Original bytes\r\n"},
        {"name": "Prototype.html", "mimeType": "text/html", "buffer": b"<script>parent.executedFile = true</script><img src='/support-file-network-trap'>"},
    ]
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(PagesHandler, directory=ROOT/"site")) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw, tempfile.TemporaryDirectory() as temp:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            page = browser.new_page(viewport={"width":390, "height":844})
            seen = []
            page.on("request", lambda r: seen.append(r.url))
            page.goto(f"http://127.0.0.1:{server.server_port}/studio/studio/board.html")
            page.locator("#app").wait_for()
            page.evaluate(read_check())
            page.on("dialog", lambda dialog: dialog.accept())
            panel = page.locator("#study-panel")
            def open_folder():
                page.locator('[data-material-drop="folder"]').first.press("Enter")
                return page.locator(".material-folder")

            def open_study():
                page.locator("#board-file").click()
                page.get_by_role("button", name="Study details and backups").click()

            def close_workspace():
                page.get_by_role("button", name="Close", exact=True).click()

            folder = open_folder()
            with page.expect_file_chooser() as picker:
                folder.get_by_role("button", name="Add files", exact=True).press("Enter")
            picker.value.set_files(documents)
            folder.get_by_text("4 files added.", exact=True).wait_for()
            files = folder.locator('.material-entry[data-source^="file-"]')
            assert files.count() == 3   # .txt opens as a transcript with its original bytes.
            assert files.locator("object,embed,iframe,img,video,audio,script").count()==0
            assert folder.evaluate("(p) => p.scrollWidth <= p.clientWidth + 1")
            supplied=folder.locator('[data-source="transcript"]')
            supplied.locator("summary").click()
            supplied.get_by_role("button", name="Revise transcript", exact=True).click()
            editor=folder.locator(".folder-transcript-form")
            editor.get_by_label("Revise transcript",exact=True).fill("Revised: We found the sign.")
            editor.get_by_role("button",name="Save new version",exact=True).click()
            folder.get_by_text("New transcript version saved.",exact=True).wait_for()
            if page.locator("#workspace-dialog").is_visible():
                close_workspace()
            open_study()
            assert not page.evaluate("window.executedFile === true")
            assert not any("support-file-network-trap" in url for url in seen)
            assert page.evaluate("document.documentElement.scrollWidth <= 390")
            assert panel.evaluate("(p)=>p.scrollWidth <= p.clientWidth + 1")
            path = Path(temp)/"study.zip"
            with page.expect_download() as arrival:
                panel.get_by_role("button", name="Export study ZIP").click()
            arrival.value.save_as(path)
            with ZipFile(path) as archive:
                assert archive.testzip() is None
            page.reload()
            page.locator("#app").wait_for()
            open_study()
            picker = panel.locator("input[type=file][accept*=zip]")
            picker.set_input_files(path)
            panel.get_by_text("Study opened.",exact=True).wait_for()
            close_workspace()
            folder = open_folder()
            for item in documents:
                folder.get_by_label("More actions for "+item["name"],exact=True).click()
                with page.expect_download() as original:
                    folder.get_by_role("button", name="Download "+item["name"], exact=True).click()
                assert original.value.suggested_filename == item["name"]
                assert Path(original.value.path()).read_bytes() == item["buffer"]
            close_workspace()
            open_study()
            picker.set_input_files({"name":"legacy.zip","mimeType":"application/zip","buffer":legacy_study()})
            page.get_by_text("Original study", exact=True).first.wait_for()
            assert panel.get_by_role("region", name="Supporting files").get_by_role("button").count() == 0
            panel.get_by_role("button", name="Clear study from this device").click()
            panel.get_by_text("Local study cleared. A new, empty interview is open.",exact=True).wait_for()
            assert panel.get_by_label("Current interview",exact=True).locator("option:checked").inner_text()=="Interview 1"
            browser.close()
        server.shutdown()
    print("Supporting material intake, isolation, byte-exact download, ZIP reopening and legacy study reading passed.")


if __name__ == "__main__":
    main()
