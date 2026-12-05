"""Read the portable layer index independently, and exercise both versions of the study importer."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import sync_playwright


class StaticSite(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


CHECK = r"""async () => {
    const {createStudy} = await import('../study.js');
    const {loadSample, supportingFile, fromText, revisedTranscript} = await import('../source.js');
    const {unzipSync, zipSync} = await import('../vendor/fflate/browser.js');
    const {unpackStudy} = await import('../layer-archive.js');
    const {approveGoal} = await import('../goal.js');
    const encode = text => new TextEncoder().encode(text), decode=bytes=>new TextDecoder().decode(bytes);
    const assert=(ok,message)=>{if (!ok) throw Error(message)};
    const open=(files)=>unpackStudy(new Blob([zipSync(files,{level:0})]));
    async function rejects(action) {
      try { await action(); } catch { return; }
      throw Error('Accepted an unsafe, missing or corrupted member');
    }
    const study = createStudy();
    study.goal.draft='How do travellers find their train?';
    const goal=approveGoal(study);
    const inputs=await loadSample();
    const [video, transcript] = inputs;
    const first=study.addInterview({name:'First conversation',sources:inputs,initial:true});
    const kit=first.kit, split=kit.nodes[0];
    const parts=await kit.run(split.id);
    const coded=kit.add('code-passages',split.id);
    const selection={sourceId:parts.id,turnIndex:0,start:0,end:3,exact:parts.value.turns[0].text.slice(0,3),label:'route'};
    const code=await kit.run(coded,{annotations:[selection]});
    const frames=await kit.run(kit.add('frames','video'));
    await kit.run(kit.add('audio','video'));
    await kit.run(split.id); // Save both the previous turn set and its coding as earlier results.
    const revised=revisedTranscript(fromText('Interviewer: What was different?'), transcript);
    study.addMaterial([revised]);
    const second=study.addInterview({name:'Second conversation',sources:[video,transcript]});
    const expected=zipSync({'[Content_Types].xml':encode('<Types/>'), 'ppt/presentation.xml':encode('<presentation/>')});
    const deck=supportingFile(new File([expected],'../station slides.pptx',{type:'application/vnd.openxmlformats-officedocument.presentationml.presentation'}));
    study.addMaterial([deck]);
    const archive=await study.serialize(), files=unzipSync(new Uint8Array(await archive.arrayBuffer()));
    const index=JSON.parse(decode(files['index.jsonld']));
    assert(index['@id']===study.id && decode(files['README.md']).includes('index.jsonld'),'Missing entry point');
    assert(index.goal.versions[0]['@id']===goal.id && decode(files[index.goal.versions[0].path])===goal.text,'Lost approved goal');
    const [one,two]=index.interviews.map(i=>i.artifacts);
    const v1=one.find(a=>a.graphId==='video'), v2=two.find(a=>a.graphId==='video');
    const original=a=>a.files.find(f=>f.role==='original').path;
    assert(v1.canonicalId===v2.canonicalId && v1['@id']!==v2['@id'] && original(v1)===original(v2),'Shared recording lost identity or duplicated');
    assert(Object.keys(files).filter(k=>k.endsWith('.webm')).length===1,'Duplicated media');
    const deckRecord=two.find(a=>a.graphId===deck.id), deckBytes=files[original(deckRecord)];
    assert(deckBytes.length===expected.length && deckBytes.every((v,i)=>v===expected[i]),'Changed deck bytes');
    assert(!original(deckRecord).includes('..'+'/'),'Unsafe deck filename');
    const previousTurns=one.find(a=>a.canonicalId===parts.id), annotation=one.find(a=>a.canonicalId===code.id);
    assert(previousTurns.state==='earlier' && annotation.state==='earlier' && annotation.derivedFrom[0]===previousTurns['@id'],'Lost historical derivation');
    assert(annotation.evidenceTargets[0]===previousTurns['@id'],'Lost annotation source');
    const data=JSON.parse(decode(files[annotation.files.find(f=>f.role==='annotations').path]));
    assert(data.items[0].target.source.belongsTo===parts.id,'Changed standard annotation');
    const originalText=one.find(a=>a.graphId==='transcript'),revision=one.find(a=>a.graphId===revised.id);
    assert(revision.revisionOf[0]===originalText['@id'],'Lost revision');
    const shots=one.find(a=>a.canonicalId===frames.id);
    const shot=shots.files.find(f=>f.role==='image');
    assert(files[shot.path][0]===137 && decode(files['study.json']).indexOf('data:image')<0,'Duplicated a scene or lost the PNG');
    const saved=createStudy(); await saved.load(archive);
    saved.activate(first.id);
    assert(saved.active.kit.artifact(saved.active.kit.nodes.find(n=>n.skillId==='frames').id).value.frames[0].url===frames.value.frames[0].url,'Failed to reconstruct a frame');
    // Save again after a normal title edit. Logical IDs and layer paths remain stable.
    saved.title='Changed study title';
    const again=unzipSync(new Uint8Array(await (await saved.serialize()).arrayBuffer()));
    const againIndex=JSON.parse(decode(again['index.jsonld']));
    const againCode=againIndex.interviews[0].artifacts.find(a=>a.canonicalId===code.id);
    assert(againCode['@id']===annotation['@id'] && JSON.stringify(againCode.files)===JSON.stringify(annotation.files),'Layer URL changed across reopen');
    const bad=structuredClone(index);
    bad.interviews[0].artifacts[0].files[0].path='../private.txt';
    await rejects(()=>open({...files,'index.jsonld':encode(JSON.stringify(bad))}));
    const altered={...files,[original(deckRecord)]:new Uint8Array(deckBytes.length).fill(1)};
    await rejects(()=>open(altered));
    await rejects(()=>open({...files,'../../rogue':new Uint8Array(0)}));
    const missing={...files};delete missing[original(deckRecord)]; await rejects(()=>open(missing));
    const legacy={format:1,body:{$attachment:'attachments/1-old.pptx',kind:'blob',mediaType:deck.value.mediaType,size:expected.length}};
    const restored=await open({'study.json':encode(JSON.stringify(legacy)),'attachments/1-old.pptx':expected});
    assert(restored.body.size===expected.length,'Old attachment could not be restored');
    // A review opened from a board file keeps its source address after a ZIP round trip.
    const {addItem} = await import('../board-model.js');
    const {addReviewBrick} = await import('../board-review-intake.js');
    const reviewStudy = createStudy();
    addItem(reviewStudy.board, {kind:'board-file', name:'turns.json', artifact:parts}, {x:0, y:0});
    let reviewRecord, reviewId;
    addReviewBrick({
      study:reviewStudy, skillId:'code-passages', input:parts, closeDialog(){},
      openDialog(){throw Error('Selected board file was not used')},
      announce(message){throw Error(message)},
      onAdded(record,id){reviewRecord=record; reviewId=id},
    });
    const manual = await reviewRecord.kit.run(reviewId, {annotations:[selection]});
    const from = reviewRecord.kit.nodes.find(n=>n.id===reviewId).from;
    const reopened = createStudy();
    await reopened.load(await reviewStudy.serialize());
    const restoredKit = reopened.interviews.find(record=>record.id===reviewRecord.id).kit;
    assert(restoredKit.artifact(from).provenance['@id']===parts.id &&
      restoredKit.artifact(reviewId).id===manual.id, 'Lost the link between a board file and its coding');
    reviewStudy.dispose(); reopened.dispose();
    study.dispose(); saved.dispose();
    return {artifacts:one.length+two.length,files:Object.keys(files).length};
}"""


def main():
    directory = Path(__file__).resolve().parents[1] / "site"
    handler = partial(StaticSite, directory=str(directory))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            page = browser.new_page()
            page.goto(f"http://127.0.0.1:{server.server_port}/studio/skills/")
            result = page.evaluate(CHECK)
            browser.close()
        server.shutdown()
    print(f"Verified {result['artifacts']} layers in {result['files']} ZIP members, including earlier results, shared binaries, a deck and source revisions.")


if __name__ == "__main__":
    main()
