#!/usr/bin/env python3
"""Exercise locally linked evidence, draft preservation, and manual speaker attributions in Chromium."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import sync_playwright

from board_controls import add_method, method_items, run_folder


class Site(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


SETUP = """async () => {
    const {namespace,runSkill} = await import('../engine.js');
    const {loadSample} = await import('../source.js');
    const {createCodingEditor} = await import('../coding-ui.js');
    const {createSpeakerEditor} = await import('../speaker-ui.js');
    const {renderArtifact,renderReview} = await import('../views.js');
    const {run:labelSpeakers} = await import('../skills/label-speakers/skill.js');
    const [video,caption] = await loadSample();
    const [turns,audio,frames] = await Promise.all([runSkill('turns',caption),runSkill('audio',video),runSkill('frames',video)]);
    const pitch = await runSkill('yin',audio);
    const codes = await runSkill('code-passages',turns,{options:{annotations:[
        {sourceId:turns.id,turnIndex:0,start:0,end:3,exact:'How',label:'Prompt'}
    ]}});
    const sourceId = turns.id;
    const assignments = [{turnIndex:2,speaker:'Moderator'}];
    const attr = await runSkill('label-speakers', turns, {options:{sourceId,assignments}});
    if (attr.provenance['prov:wasDerivedFrom']['@id'] !== turns.id) throw Error('Speaker layer lost its source version');
    const unrelated = {...video,provenance:{'@id':'urn:test:second-recording'}};
    const foreignPitch = {...pitch,id:'urn:test:foreign',label:'FOREIGN PITCH',
        provenance:{'@id':'urn:test:foreign','prov:wasDerivedFrom':{'@id':'urn:test:second-recording'}}};
    const otherKind = term => ({...codes,type:namespace+term, id:'urn:test:'+term,label:term,
        provenance:{'@id':'urn:test:'+term,'prov:wasDerivedFrom':{'@id':sourceId}}});
    const artifacts = [video,caption,turns,audio,pitch,frames,codes,attr,unrelated,foreignPitch,
        otherKind('CodeSuggestions'),otherKind('SupportingFile')];
    const opts = {artifacts,titleFor:a=>({[pitch.id]:'Pitch',[frames.id]:'Frames',[codes.id]:'Codes',[attr.id]:'Speakers'})[a.id] || a.label};
    document.head.querySelectorAll('link[rel="stylesheet"]').forEach(link=>link.remove());
    for (const style of ['studio.css','views.css','coding-ui.css']) {
        const link=document.createElement('link');link.rel='stylesheet';link.href='../'+style;document.head.append(link);
    }
    const dialog = document.createElement('dialog');dialog.id='dialog';dialog.setAttribute('aria-label','Code passages');
    document.body.replaceChildren(dialog);
    dialog.append(createCodingEditor(turns,{...opts,onSave: choices => window.savedCodes=choices}));
    dialog.showModal();
    window.speakerSheet = () => dialog.replaceChildren(createSpeakerEditor(turns,{...opts, assignments, onSave: rows=>{
        window.layer=labelSpeakers(turns,{options:{sourceId,assignments:rows}});
        dialog.replaceChildren(renderArtifact({...attr,value:layer},{artifacts}));
    }}));
    window.custom = panels => dialog.replaceChildren(renderReview(artifacts,{
      ...opts,panels,notes:false,onObserve:()=>{},onOpenSource:()=>{throw Error('Invisible media seek');}
    }));
    const empty = labelSpeakers(turns,{options:{sourceId,assignments:[]}});
    if (empty.attributions.length) throw Error('Empty choices guessed a label');
    for (const options of [{sourceId:'urn:test:other',assignments},{sourceId},{sourceId,assignments:[...assignments,...assignments]}]) {
        let rejected=false;try{labelSpeakers(turns,{options});}catch{rejected=true;}
        if(!rejected)throw Error('Accepted stale or invalid attributions');
    }
}"""


def exercise(page):
    page.evaluate(SETUP)
    assert page.get_by_role("checkbox").count() == 5
    assert all(not page.get_by_role("checkbox", name=s).count() for s in ["FOREIGN PITCH", "SupportingFile", "CodeSuggestions"])
    turn = page.get_by_label("Turn", exact=True)
    words = page.get_by_label("Passage", exact=True)
    player = page.locator("video")
    turn.select_option("1")
    page.wait_for_function("Math.abs(document.querySelector('video').currentTime-2.285)<.02")
    words.evaluate("e=>{e.focus();e.setSelectionRange(2,9);e.dispatchEvent(new Event('select'));}")
    page.get_by_label("Code label", exact=True).fill("Double-checking")
    page.get_by_label("Memo (optional)").fill("Read alongside the station board.")
    for name in ["Pitch", "Frames", "Codes", "Speakers"]:
        page.get_by_role("checkbox", name=name, exact=True).check()
    page.locator(".rv-frame").last.click()
    assert player.evaluate("v=>v.currentTime>10")
    assert words.evaluate("e=>e.value.slice(e.selectionStart,e.selectionEnd)") == "checked"
    assert page.get_by_label("Memo (optional)").input_value().startswith("Read alongside")
    turn.select_option("0")
    assert page.get_by_label("Code label", exact=True).input_value() == ""
    turn.select_option("1")
    assert words.evaluate("e=>e.value.slice(e.selectionStart,e.selectionEnd)") == "checked"
    assert page.get_by_label("Code label", exact=True).input_value() == "Double-checking"
    assert abs(player.evaluate("e=>e.currentTime") - 2.285) < .02
    page.get_by_role("checkbox", name="Recording").uncheck()
    assert not player.is_visible()
    page.get_by_role("button", name="Finish coding").click()
    code = page.evaluate("window.savedCodes[0]")
    assert (code["turnIndex"], code["start"], code["end"], code["exact"], code["memo"]) == (1, 2, 9, "checked", "Read alongside the station board.")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth && document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth")
    page.evaluate("speakerSheet()")
    speaker = page.get_by_label("Speaker label", exact=True)
    speaker.fill("Facilitator")
    page.get_by_role("button", name="Next turn", exact=True).click()
    assert speaker.input_value() == ""
    page.get_by_role("button", name="Next turn", exact=True).click()
    assert speaker.input_value() == "Moderator"
    speaker.fill("")
    page.get_by_role("button", name="Save speaker labels").click()
    rows = page.evaluate("layer.attributions")
    assert len(rows) == 1 and rows[0]["speaker"] == "Facilitator" and rows[0]["turnIndex"] == 0
    assert rows[0]["target"]["source"] == page.evaluate("layer.sourceId")
    assert rows[0]["target"]["selector"]["value"] == 0 and "text" not in rows[0]
    assert "How did you find your train?" in page.locator('[data-type="SpeakerAttributions"]').inner_text()
    page.evaluate("custom(['SpeakerAttributions','PitchTrack','SpeakerTurns'])")
    assert page.locator(".rv-layout > studio-artifact-view").evaluate_all("n=>n.map(x=>x.dataset.type)") == ["SpeakerAttributions","PitchTrack","SpeakerTurns"]
    assert page.locator("video, .rv-observations, button.rv-turn").count() == 0
    assert "How did you find" in page.locator('[data-type="SpeakerTurns"]').inner_text()
    assert page.get_by_role("slider", name="Inspect a pitch measurement").is_visible()
    page.evaluate("custom(['PitchTrack','InterviewRecording','InterviewVideo'])")
    assert page.locator(".rv-layout > studio-artifact-view").evaluate_all("n=>n.map(x=>x.dataset.type)") == ["PitchTrack","InterviewVideo"]
    page.evaluate("custom(['SupportingFile'])")
    assert "No material matches this view" in page.locator(".rv-review").inner_text()


def check_workbench(page):
    modal = page.locator("#dialog")
    add_method(page, "audio", "folder")
    add_method(page, "yin", "audio")
    add_method(page, "label-speakers", "turns")
    add_method(page, "code-passages", "turns")
    run_folder(page)
    if modal.get_by_role("button", name="Load and run", exact=True).is_visible():
        modal.get_by_role("button", name="Load and run", exact=True).click()
    modal.get_by_label("Speaker label", exact=True).fill("Platform guide")
    modal.get_by_role("button", name="Save speaker labels", exact=True).click()
    modal.get_by_role("checkbox", name="Label speakers", exact=True).check()
    modal.get_by_role("checkbox", name="Compare pitch with YIN", exact=True).check()
    assert "Platform guide" in modal.locator('[data-type="SpeakerAttributions"]').inner_text()
    modal.get_by_label("Turn", exact=True).select_option("1")
    modal.get_by_role("button", name="Use whole turn", exact=True).click()
    modal.get_by_label("Code label", exact=True).fill("Finding a platform")
    modal.get_by_role("button", name="Finish coding", exact=True).click()
    method_items(page, "code-passages").locator(".flow-state", has_text="Done").wait_for()


def main():
    directory = Path(__file__).resolve().parents[1] / "site"
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Site, directory=directory)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=which("chromium"))
                for width in [1280, 390]:
                    page = browser.new_page(viewport={"width": width, "height": 860})
                    errors = []
                    page.on("pageerror", lambda e: errors.append(str(e)))
                    page.goto(f"http://127.0.0.1:{server.server_port}/studio/vocab/")
                    exercise(page)
                    page.goto(f"http://127.0.0.1:{server.server_port}/studio/board.html")
                    check_workbench(page)
                    assert not errors, errors
                    page.close()
                    print(f"{width}px: five related evidence layers, turn seeks, draft selection, source isolation, speaker assignments passed.")
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
