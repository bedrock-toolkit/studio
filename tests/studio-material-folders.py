"""Use the folder picker and drop zone to add real media, captions, text, an image and a document."""
import base64
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import io
import json
from pathlib import Path
from shutil import which
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread
import wave
from zipfile import ZipFile

from playwright.sync_api import sync_playwright


class StaticSite(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


SETUP = """async () => {
    const {createStudy} = await import('../study.js');
    const {fromText} = await import('../source.js');
    const {createMaterialFolder, attachMaterialDrop, folderSourceId, addInterviewFiles} = await import('../board-materials.js');
    const study = createStudy();
    const first = study.addInterview({name:'First folder', sources:[fromText('Lee: one fact')], initial:true});
    const split = first.kit.nodes[0];
    const output = await first.kit.run(split.id);
    const second = study.addInterview({name:'Other folder', sources:[], starter:false});
    const statuses=[];
    const callbacks = {
      study,interview:first,onBranch(id){window.picked=id;},
      onChooseFrames(interview){window.framesInterview=interview.id;},
      onStatus(text,state){statuses.push({text,state});},
    };
    const folder = createMaterialFolder(callbacks);
    const target = document.createElement('button');
    target.id='closed-folder'; target.textContent='Folder brick'; target.dataset.folder=folderSourceId(first);
    attachMaterialDrop(target,callbacks);
    const style=document.createElement('link');style.rel='stylesheet';style.href='../board-materials.css';document.head.append(style);
    document.body.replaceChildren(target,folder);
    window.session={study,first,second,output,split,folder,statuses, addInterviewFiles};
}"""

DROP = """async ([selector, files]) => {
    const transfer=new DataTransfer();
    for(const f of files) transfer.items.add(new File([Uint8Array.from(atob(f.data),c=>c.charCodeAt(0))],f.name,{type:f.type}));
    const target=document.querySelector(selector);
    for(const type of ['dragover','drop']) target.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:transfer}));
}"""


def transfer(name, mime, data):
    return {"name": name, "type": mime, "data": base64.b64encode(data).decode()}


def exercise(page, media):
    page.evaluate(SETUP)
    folder = page.locator(".material-folder")
    target = "#closed-folder"
    assert folder.get_by_role("button", name="Choose frames").count() == 0
    caption = b"\xef\xbb\xbfWEBVTT\r\n\r\n00:00:00.010 --> 00:00:00.090\r\n<v Jo>Hello.</v>\r\n"
    through_drop = [
        transfer("station.mp4", "", media),
        transfer("station.mp4", "video/mp4", media),
        transfer("notes.vtt", "text/vtt", caption),
    ]
    page.evaluate(DROP, [target, through_drop])
    page.wait_for_function("session.first.kit.sources.size===4")
    folder.get_by_role("button", name="Choose frames", exact=True).press("Enter")
    assert page.evaluate("framesInterview === session.first.id && session.study.active === session.second")
    sample = Path(__file__).resolve().parents[1] / "site/studio/samples/station-poster.webp"
    pcm = io.BytesIO()
    with wave.open(pcm, "wb") as w:
        w.setparams((1, 2, 8000, 0, "NONE", "not compressed"))
        w.writeframes(b"\0\0" * 800)
    with page.expect_file_chooser() as picker:
        folder.get_by_role("button", name="Add files").press("Enter")
    picker.value.set_files([
        {"name": "speech.wav", "mimeType": "audio/wav", "buffer": pcm.getvalue()},
        {"name": "more.txt", "mimeType": "text/plain", "buffer": b"Jo: more words."},
        {"name": "diagram.webp", "mimeType": "image/webp", "buffer": sample.read_bytes()},
        {"name": "field.pdf", "mimeType": "application/pdf", "buffer": b"%PDF-1.4 fixture document"},
    ])
    page.wait_for_function("session.first.kit.sources.size===8")
    folder.get_by_label("More actions for station.mp4 (2)",exact=True).click()
    page.get_by_role("button", name="Connect station.mp4 (2)", exact=True).click()
    assert page.evaluate("picked.startsWith('video-')")
    page.get_by_role("button", name="Open diagram.webp").click()
    page.wait_for_function("document.querySelector('.material-preview img')?.naturalWidth > 0")
    folder.get_by_label("More actions for field.pdf",exact=True).click()
    assert folder.get_by_role("button", name="Download field.pdf").is_visible()
    assert page.evaluate("session.first.kit.artifact(session.split.id).id===session.output.id")
    # Old kits sometimes also exposed a historical result as a named input.
    assert page.evaluate("""async () => {
      const {interviewArtifacts,provenanceGraph}=await import('../layers-ui.js');
      const {first,output,split}=session;
      const archived={id:output.id,nodeId:split.id,skillId:'turns',artifact:output};
      const historical={kit:{nodes:[],history:new Map([[archived.id,archived]]),
        sources:new Map([...first.kit.sources,['earlier-turns',{...output,id:'earlier-turns'}]])}};
      const entries=interviewArtifacts(historical);
      const matches=entries.filter(e=>e.canonical===output.id);
      return matches.length===1 && matches[0].kind==='result' && matches[0].earlier &&
        matches[0].inputId==='earlier-turns' && provenanceGraph(entries,matches[0])['@graph'][0]['@id']===
        first.kit.sources.get('transcript').provenance['@id'];
    }""")
    # Batch errors retain the current folder and don't consume the valid first entry.
    page.evaluate(DROP, [".material-folder", [transfer("good.txt","text/plain",b"OK"),
                          transfer("bad.vtt","text/vtt",b"WEBVTT\n\nno times")]])
    page.wait_for_function("session.statuses.at(-1)?.state==='error'")
    assert "bad.vtt" in folder.locator(".material-message").inner_text()
    assert page.evaluate("session.first.kit.sources.size") == 8
    # Reassigning the recording of a cited transcript saves a new version.
    def pair(transcript_id, recording_id):
        row = folder.locator(f'[data-source="{transcript_id}"]')
        row.locator("summary").click()
        row.get_by_role("combobox").select_option(recording_id)
        row.get_by_role("button",name="Link recording",exact=True).click()

    pair("transcript",page.evaluate("picked"))
    page.wait_for_function("session.first.kit.sources.size===9")
    first_revision = page.evaluate("[...session.first.kit.sources.keys()].at(-1)")
    pair(first_revision, "video")
    page.wait_for_function("session.first.kit.sources.size===10")
    # Reconnect one brick to the other same-name recording's transcript. Both versions
    # must continue to identify the recording they actually used.
    versions = page.evaluate("""async ([earlier, current]) => {
      const {study,first}=session;
      const node=first.kit.add('turns',earlier);
      const older=await first.kit.run(node);
      first.kit.connect(node,current);
      const newer=await first.kit.run(node);
      study.touch();
      return {older:older.id,newer:newer.id,node};
    }""", [first_revision,page.evaluate("[...session.first.kit.sources.keys()].at(-1)")])
    current = folder.locator(f'[data-result="{versions["newer"]}"]')
    assert "From station.mp4 (1) · Version 2 (current)" in current.inner_text()
    history = folder.locator(".folder-history")
    history.locator("summary").first.click()
    older = history.locator(f'[data-result="{versions["older"]}"]')
    assert "From station.mp4 (2) · Version 1" in older.inner_text()
    # Don't turn an archived result into an input on the live graph.
    assert older.get_by_role("button",name="Connect Speaker turns",include_hidden=True).count()==0
    recording = page.evaluate("picked")
    current.locator("summary").click()
    current.get_by_role("button",name="Connect Speaker turns",exact=True).click()
    assert page.evaluate("picked") == versions["node"]
    page.evaluate("id=>window.picked=id",recording)
    # Reopen through actual ZIP reader. The caption and original bytes, all graph IDs,
    # selection and recording metadata survive; an explicit second folder can then be created.
    result = page.evaluate("""async () => {
      const {study,first,output,split,addInterviewFiles} = session;
      const snapshot=await study.serialize();
      const {createStudy}=await import('../study.js');
      const copy=createStudy(); await copy.load(snapshot); copy.activate(first.id);
      const sources=copy.active.kit.sources;
      const caption=[...sources.values()].find(s=>s.label==='notes.vtt');
      const ids=[...sources.keys()];
      const video=sources.get(picked);
      const original=sources.get('transcript');
      const [oldVersion,newVersion]=[...sources.values()].filter(s=>s.id.startsWith('transcript-'));
      const parent=s=>s.provenance['prov:wasDerivedFrom']?.['@id'];
      const version=s=>s.provenance['prov:wasRevisionOf']?.['@id'];
      const chain=!parent(original) && version(oldVersion)===original.provenance['@id'] &&
        parent(oldVersion)===video.provenance['@id'] && version(newVersion)===oldVersion.provenance['@id'] &&
        parent(newVersion)===sources.get('video').provenance['@id'] &&
        parent(copy.active.kit.artifact(split.id))===original.provenance['@id'];
      const bytes=new Uint8Array(await caption.value.originalBlob.arrayBuffer());
      const extra=await addInterviewFiles(copy,[new File(['One'],'A.txt'),new File(['Two'],'B.txt')],{name:'Drop on board'});
      return {ids, chain, source:first.kit.sources.size, got:sources.size, dimensions:[video.value.width,video.value.height],
        caption:caption.value.segments[0],bom:[...bytes.slice(0,3)], kept:copy.interviews[0].kit.artifact(split.id).id===output.id,
        extra:extra.name,extraCount:extra.kit.sources.size,extraBricks:extra.kit.nodes.length,
        overflow:document.documentElement.scrollWidth>innerWidth};
    }""")
    assert result["got"] == result["source"] == 10 and result["chain"] and result["dimensions"] == [64, 48]
    assert result["bom"] == [239,187,191] and result["caption"]["speaker"] == "Jo"
    assert result["kept"] and result["extraCount"] == 2 and result["extraBricks"] == 0
    assert result["extra"] == "Drop on board" and not result["overflow"]


def live_board(page, media):
    page.locator("#app").wait_for()
    folder = page.locator('[data-material-drop="folder"]').first
    file_a = transfer("second-session.mp4", "video/mp4", media)
    page.evaluate(DROP, ['[data-material-drop="folder"]', [file_a, file_a]])
    folder.press("Enter")
    panel = page.locator(".material-folder")
    # File reading is asynchronous. Opening a folder immediately after dropping
    # should include the new files, even if its first render was earlier.
    # Open the collected folder's primary action, save frames from the second
    # recording, and find the named result alongside the exact original file.
    from playwright.sync_api import expect
    desk = page.locator("#workspace-dialog")
    expect(panel.get_by_role("button", name="Open second-session.mp4 (2)",exact=True)).to_be_visible()
    panel.get_by_role("button", name="Choose frames",exact=True).click()
    selector = desk.get_by_role("combobox", name="Recording",exact=True)
    selector.select_option(label="second-session.mp4 (2)")
    chosen_recording = selector.input_value()
    desk.get_by_role("button", name="Keep this frame",exact=True).click()
    desk.get_by_label("Set name").fill("Platform departure")
    desk.get_by_role("button", name="Save frames",exact=True).click()
    expect(desk).to_be_hidden()
    page.locator('.board-item[data-kind="collection"]').first.press("Enter")
    selected = panel.get_by_role("region",name="Brick results").locator(".material-entry").filter(has_text="Platform departure")
    expect(selected).to_contain_text("1 frame · From second-session.mp4 (2)")
    assert selected.locator("img").evaluate("async img => {await img.decode(); return img.naturalWidth===64;}")
    expect(panel.get_by_role("region",name="Source files")).to_contain_text("second-session.mp4 (1)")
    panel.get_by_label("More actions for second-session.mp4 (2)",exact=True).click()
    connect = panel.get_by_role("button", name="Connect second-session.mp4 (2)",exact=True)
    connect.wait_for(timeout=4000)
    second_id = connect.locator("xpath=ancestor::li").get_attribute("data-source")
    created = page.locator('#board-items [data-skill="audio"]')
    count = created.count()
    connect.click()
    page.locator('#board-library [data-skill="audio"]').click()
    page.wait_for_function("(count)=>document.querySelectorAll('#board-items [data-skill=audio]').length===count+1", arg=count)
    page.locator("#board-file").click()
    page.get_by_role("button",name="Study details and backups").click()
    with page.expect_download() as arrival:
        page.locator("#study-panel").get_by_role("button",name="Export study ZIP").click()
    with ZipFile(arrival.value.path()) as archive:
        interview=json.loads(archive.read("study.json"))["interviews"][0]
    siblings=[s for s in interview["sources"] if s["value"].get("name")=="second-session.mp4"]
    assert len(siblings)==2 and siblings[1]["id"]==second_id
    matched=[n for n in interview["nodes"] if n["skillId"]=="audio" and n["from"]==second_id]
    assert len(matched)==1 and siblings[0]["id"]!=second_id
    frame = next(n for n in interview["nodes"] if n["skillId"]=="select-frames")
    assert frame["from"] == second_id and chosen_recording == siblings[1]["provenance"]["@id"]
    assert frame["output"]["provenance"]["prov:wasDerivedFrom"]["@id"]==chosen_recording


def earlier_evidence(page):
    from board_controls import method_items, run_folder
    from playwright.sync_api import expect

    folder = page.locator('[data-material-drop="folder"]').first
    run_folder(page)
    turns = method_items(page, "turns").first
    questions = method_items(page, "questions").first
    expect(questions.locator(".flow-state")).to_have_text("Done")
    # Capture the original canonical turn set, then replace it with a new run.
    desk = page.locator("#workspace-dialog")
    folder.press("Enter")
    turn_row = desk.locator(".material-entry").filter(has=page.get_by_role("button", name="Open Speaker turns"))
    original_turns = turn_row.get_attribute("data-result")
    page.keyboard.press("Escape")
    turns.press("Shift+F10")
    page.get_by_role("menuitem",name="Rerun this brick…").click()
    page.locator("#dialog").get_by_role("button",name="Rerun this brick",exact=True).click()
    expect(questions.locator(".flow-state")).to_have_text("Ready")
    folder.press("Enter")
    desk.locator(".folder-history summary").first.click()
    desk.locator(".folder-history").get_by_role("button",name="Open Question notes",exact=True).click()
    expect(desk.get_by_text("Earlier result · Version 1",exact=True)).to_be_visible()
    desk.get_by_role("button",name="Speaker turns",exact=True).click()
    expect(desk.get_by_text("Earlier result · Version 1",exact=True)).to_be_visible()
    desk.get_by_text("Result details",exact=True).click()
    with page.expect_download() as downloaded:
        desk.get_by_role("button",name="Download history (.jsonld)",exact=True).click()
    graph = json.loads(downloaded.value.path().read_text())["@graph"]
    assert graph[-1]["@id"] == original_turns
    assert graph[-1]["prov:wasDerivedFrom"]["@id"] == graph[-2]["@id"]
    assert graph[-2]["prov:wasDerivedFrom"]["@id"] == graph[-3]["@id"]
    desk.get_by_role("button",name="station-interview.vtt",exact=True).click()
    expect(desk.get_by_text("I checked the board. It said platform four.",exact=True)).to_be_visible()
    desk.locator(".rv-turn").nth(1).click()
    video = desk.locator("video")
    expect(video).to_be_visible()
    video.evaluate("async e=>{if(e.readyState<1)await new Promise(r=>e.addEventListener('loadedmetadata',r,{once:true}))}")
    assert abs(video.evaluate("e=>e.currentTime") - 2.285) < .02
    assert desk.evaluate("d=>d.scrollWidth <= d.clientWidth + 1")
    desk.get_by_role("button",name="Back to station-interview.vtt",exact=True).click()
    expect(desk.locator(".rv-turn")).to_have_count(4)



def main():
    directory = Path(__file__).resolve().parents[1] / "site"
    handler = partial(StaticSite, directory=str(directory))
    with TemporaryDirectory() as temp, ThreadingHTTPServer(("127.0.0.1",0),handler) as server:
        clip = Path(temp)/"station.mp4"
        subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i","color=size=64x48:duration=0.25",
                        "-c:v","libx264","-pix_fmt","yuv420p","-movflags","+faststart",str(clip)],check=True)
        Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            page = browser.new_page(viewport={"width":390,"height":844})
            page.goto(f"http://127.0.0.1:{server.server_port}/studio/skills/")
            exercise(page, clip.read_bytes())
            page.goto(f"http://127.0.0.1:{server.server_port}/studio/board.html")
            live_board(page, clip.read_bytes())
            history = browser.new_page(viewport={"width":390,"height":844})
            history.goto(f"http://127.0.0.1:{server.server_port}/studio/board.html")
            earlier_evidence(history)
            browser.close()
        server.shutdown()
    print("Folder picker/drop, manual frames from a named duplicate, version lineage, exact-source branching, originals, error recovery and ZIP round-trip passed.")


if __name__ == "__main__":
    main()
