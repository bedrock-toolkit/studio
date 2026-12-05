"""Round-trip an interview study through its ZIP and exercise the real 390px UI."""
from functools import partial
from http.server import ThreadingHTTPServer
import importlib.util
import sys
from pathlib import Path
from shutil import which
from threading import Thread
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

from board_controls import open_saved_interview

root = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("browser", root / "tests/studio-browser.py")
browser_test = importlib.util.module_from_spec(spec)
previous = sys.dont_write_bytecode
sys.dont_write_bytecode = True
try:
    spec.loader.exec_module(browser_test)
finally:
    sys.dont_write_bytecode = previous

CHECK = """async () => {
  const {createStudy} = await import('./study.js');
  const {fromText,loadSample} = await import('./source.js');
  const {zipSync,unzipSync}=await import('./vendor/fflate/browser.js');
  const assert = (ok,msg) => {if (!ok) throw Error(msg);};
  const study=createStudy();
  const inputs=await loadSample(), first=study.addInterview({name:'First',sources:inputs,initial:true});
  assert(!study.dirty,'Starter marked unsaved');
  const kit=first.kit, [split,questions]=kit.nodes;
  const output=await kit.run(split.id);
  const audio=kit.add('audio','video'), pcm=await kit.run(audio);
  const quote=kit.add('quotes',split.id), coded=kit.add('code-passages',split.id);
  const selection={sourceId:output.id,turnIndex:0,start:0,end:3,exact:output.value.turns[0].text.slice(0,3),label:'route'};
  first.settings.set(quote,{index:2});
  first.settings.set(coded,{annotations:[selection]});
  await kit.run(coded,{annotations:[selection]});
  first.settings.set(questions.id,{mode:'quick'});
  first.view.sections={[split.id]:'Orientation'};
  first.reviewFlags.set(split.id,true); first.reviews.set(split.id,output.id);
  first.notes='Check the timetable.'; first.phase='Reviewed';
  first.observations.push({id:'urn:test:note1',sourceId:inputs[0].provenance['@id'],start:4,text:'Look up'});
  study.question='How do travellers find their train?'; study.guide='Walk me through your trip.';
  const second=study.addInterview({name:'Second',sources:[],copyFrom:first.id});
  const [split2,q2,a2,quote2,c2]=['turns','questions','audio','quotes','code-passages'].map(id=>second.kit.nodes.find(n=>n.skillId===id));
  assert(second.kit.nodes.every(n=>!n.output) && !second.reviews.size,'Copied evidence');
  assert(second.reviewFlags.get(split2.id) && second.view.sections[split2.id]==='Orientation','Template lost section/review');
  assert(!second.settings.has(c2.id) && !second.settings.has(quote2.id) && second.settings.get(q2.id).mode==='quick','Copied old selections or lost settings');
  assert(!split2.from && !a2.from && second.pendingInputs.size===3,'Lost pending connections');
  const provided=fromText('Researcher: What happened?');
  study.addMaterial([provided]); const secondOutput=await second.kit.run(split2.id);
  study.addMaterial([inputs[0]],{pair:true});
  const paired=[...second.kit.sources.values()].find(s=>s.provenance['prov:wasRevisionOf']?.['@id']===provided.provenance['@id']);
  assert(paired?.provenance['prov:wasDerivedFrom']['@id']===inputs[0].provenance['@id'] &&
    !second.kit.sources.get('transcript').provenance['prov:wasDerivedFrom'] &&
    secondOutput.provenance['prov:wasDerivedFrom']['@id']===provided.provenance['@id'], 'Pairing altered earlier evidence');
  assert(split2.output===secondOutput && !second.pendingInputs.size,'Adding recording cleared interview work');
  // Exercise an upstream node that occurs later in the saved node array.
  const forward=second.kit.add('questions'), later=second.kit.add('turns','transcript');
  second.kit.connect(forward,later); await second.kit.run(later); await second.kit.run(forward);
  const archive=await study.serialize(), files=unzipSync(new Uint8Array(await archive.arrayBuffer()));
  const decode=()=>JSON.parse(new TextDecoder().decode(files['study.json']));
  assert(Object.keys(files).some(s=>s.endsWith('.webm')),'Recording missing from archive');
  const json=decode();
  assert(json.interviews[0].sources[0].value.url===undefined,'Player URL leaked into ZIP');
  const loaded=createStudy(); await loaded.load(archive);
  assert(loaded.active.id===second.id && !loaded.dirty,'Did not reopen active interview');
  assert(loaded.active.kit.artifact(forward).value.questions.length===1,'Lost forward edge');
  loaded.activate(first.id); const a=loaded.active;
  assert(a.notes===first.notes && a.phase===first.phase && a.observations[0].start===4 && loaded.guide===study.guide && loaded.question===study.question,'Notes/plan lost');
  assert(a.reviews.get(split.id)===output.id && a.kit.artifact(coded).value.items[0].target.source.belongsTo===output.id,'Lost reviewed evidence identities');
  assert(a.kit.artifact(audio).value.samples instanceof Float32Array && a.kit.artifact(audio).value.samples[4096]===pcm.value.samples[4096],'Lost PCM');
  assert(a.kit.sources.get('video').value.url.startsWith('blob:') && (await fetch(a.kit.sources.get('video').value.url)).ok,'Recording did not reopen');
  for(const edit of [
    d=>d.interviews[0].nodes[0].skillId='no-such-method',
    d=>d.interviews[0].nodes[0].output.provenance['prov:wasDerivedFrom']['@id']='unrelated',
    d=>d.interviews[0].observations[0].sourceId='foreign',
    d=>d.interviews[0].view.sections[split.id]=42,
    d=>d.interviews[0].nodes[0].from=d.interviews[0].nodes[1].id,
  ]) {
    const changed=decode(); edit(changed);
    const bad=zipSync({...files,'study.json':new TextEncoder().encode(JSON.stringify(changed))},{level:0});
    let rejected=false; try {await loaded.load(new Blob([bad]));} catch {rejected=true;}
    assert(rejected && loaded.active===a && loaded.active.kit.artifact(coded),'Invalid import replaced the active study');
  }
  study.dispose(); loaded.dispose();
}"""


def open_study(page):
    page.locator("#board-file").click()
    page.get_by_role("button", name="Study details and backups").click()


def main():
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(browser_test.PagesHandler, directory=root/"site")) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw, TemporaryDirectory() as temp:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            page = browser.new_page(viewport={"width":390,"height":844})
            open_saved_interview(page, f"http://127.0.0.1:{server.server_port}/studio/studio/board.html")
            page.locator("#app").wait_for()
            page.evaluate(CHECK)
            page.on("dialog", lambda dialog: dialog.accept())
            panel = page.locator("#study-panel")
            open_study(page)
            panel.get_by_role("button", name="Add interview", exact=True).click()
            dialog = page.get_by_role("dialog",name="Add interview",exact=True)
            dialog.get_by_label("Interview name").fill("Second interview")
            dialog.get_by_label("Or paste a transcript").fill("Participant: The signs helped.")
            pair = dialog.get_by_label("The transcript belongs")
            pair.check()
            dialog.get_by_role("button", name="Add interview", exact=True).click()
            assert "one recording" in dialog.get_by_role("alert").inner_text()
            assert dialog.get_by_label("Or paste a transcript").input_value().endswith("helped.")
            pair.uncheck()
            dialog.get_by_role("button", name="Add interview", exact=True).click()
            if not panel.is_visible():
                open_study(page)
            panel.get_by_label("Interview notes").fill("Find the right platform.")
            assert panel.get_by_role("columnheader", name="Second interview").is_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= 390")
            with page.expect_download() as arrival:
                panel.get_by_role("button",name="Export study ZIP").click()
            path = Path(temp)/"study.zip"
            arrival.value.save_as(path)
            with ZipFile(path) as archive:
                assert archive.testzip() is None and "study.json" in archive.namelist()
            page.reload()
            page.locator("#app").wait_for()
            open_study(page)
            panel.locator("input[type=file]").set_input_files(path)
            panel.get_by_text("Study opened.",exact=True).wait_for()
            assert panel.get_by_label("Interview notes").input_value()=="Find the right platform."
            panel.get_by_label("Current interview",exact=True).select_option(label="Station interview")
            assert panel.get_by_label("Interview notes").input_value()==""
            browser.close()
        server.shutdown()
    print("Study ZIP, source pairing, graph copy, archive validation and 390px browser controls passed.")


if __name__ == "__main__":
    main()
