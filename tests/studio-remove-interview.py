#!/usr/bin/env python3
"""Exercise folder deletion, binary cleanup, empty archives and device-local restoration."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import sync_playwright


class Site(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


BOOT = """async () => {
    const {createStudy}=await import('./study.js');
    const {openLocalStudy}=await import('./local-study.js');
    const {fromText,loadSample,supportingFile}=await import('./source.js');
    const {place,addItem,imageItem}=await import('./board-model.js');
    const {approveGoal}=await import('./goal.js');
    const {unzipSync}=await import('./vendor/fflate/browser.js');
    window.assert=(pass,why)=>{if(!pass)throw Error(why)};
    window.activations=[]; window.allowed=true;
    const study=createStudy({canSwitch:()=>window.allowed,onActivate:(next,previous)=>{
      activations.push([next?.id ?? null,previous?.id ?? null]);
    }});
    const local=await openLocalStudy(study,{createInitial:async()=>{
      sessionStorage.seeds=String(Number(sessionStorage.seeds || 0)+1);
      const [sample]=await loadSample();
      const shared=URL.createObjectURL(sample.value.blob);
      const media=n=>({...sample,provenance:{...sample.provenance,'@id':'urn:test:recording:'+n}, value:{...sample.value,url:shared}});
      const file=n=>supportingFile(new File([n],n+'.txt',{type:'text/plain'}));
      const first=study.addInterview({name:'North',sources:[media(1),fromText('Researcher: Do you recognize the route?'),file('north-only')]});
      const second=study.addInterview({name:'South',sources:[media(2),fromText('Researcher: Where did you go?'),file('south-only')]});
      const third=study.addInterview({name:'Unstarted'});
      study.activate(first.id);study.title='Station study';study.guide='Look at platform signs.';
      study.question='How do people find the right platform?';approveGoal(study);
      const note=addItem(study.board,{kind:'note',text:'Keep this study note.'},{x:31,y:-92});
      const photo=await (await fetch('./samples/station-poster.webp')).blob();
      const image=addItem(study.board,await imageItem(new File([photo],'sign.webp',{type:'image/webp'})),{x:80,y:8});
      for (const [i,r] of study.interviews.entries()){
        place(study.board,'folder:'+r.id,{x:300*i,y:60});
        place(study.board,'collection:'+r.id,{x:300*i+540,y:64});
        for (const n of r.kit.nodes) place(study.board,'method:'+r.id+':'+n.id,{x:300*i+260,y:80});
      }
      study.board.pendingSections=[{id:crypto.randomUUID(),title:'Old section',interviewId:first.id,members:[first.kit.nodes[0].id]}];
      await second.kit.run(second.kit.nodes[0].id);
      Object.assign(window,{first,second,third,shared,note,image});
      study.touch();
    }});
    Object.assign(window,{study,local,fromText});
    window.inspectZip=async()=> {
      const file=await study.serialize(),members=unzipSync(new Uint8Array(await file.arrayBuffer()));
      const read=name=>JSON.parse(new TextDecoder().decode(members[name]));
      return {file,json:read('study.json'),index:read('index.jsonld')};
    };
    window.disk=async()=> {
      const get=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
      const db=await get(indexedDB.open('brickbox-studio-workspace',1));
      try {
        const tx=db.transaction(['desk','values']);
        const [head,keys]=await Promise.all([get(tx.objectStore('desk').get('current')),get(tx.objectStore('values').getAllKeys())]);
        return {head,keys};
      } finally {db.close();}
    };
}"""

REMOVE = """async () => {
    const before=await disk();
    assert(before.keys.some(k=>k.includes(first.id)) && before.keys.some(k=>k.includes(second.id)),'Missing saved source values');
    const version=study.revision, calls=activations.length;
    assert(!study.removeInterview('unknown') && study.revision===version,'Absent folder changed the study');
    allowed=false;
    try{study.removeInterview(first.id);}catch{}
    assert(study.interviews.length===3 && study.active===first,'Removed a folder during a guarded run');
    allowed=true;
    const revoked=[], revoke=URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL=url=>{revoked.push(url);revoke(url);};
    const keptOutput=second.kit.nodes[0].output.id;
    assert(study.removeInterview(first.id) && study.active===second,'Wrong next active interview');
    assert(first.kit.sources.size===0 && !first.kit.nodes.length && !first.kit.history.size,'Retained deleted graph');
    assert(!study.board.pendingSections && !Object.keys(study.board.positions).some(k=>k.includes(first.id)), 'Retained deleted positions');
    assert(study.board.positions['folder:'+second.id] && study.board.positions['collection:'+second.id].x===840 && second.kit.nodes[0].output.id===keptOutput,'Touched sibling steps or collected files');
    assert(!revoked.includes(shared) && (await fetch(shared)).ok,'Revoked a sibling recording');
    const changed=activations.length;
    assert(changed===calls+1 && study.removeInterview(third.id) && activations.length===changed,'Deleting an inactive folder switched interviews');
    await local.flush();
    const after=await disk();
    assert(!after.keys.some(k=>k.includes(first.id)) && after.keys.some(k=>k.includes(second.id)),'Retained deleted data on disk');
    const single=await inspectZip();
    assert(single.index.interviews.length===1 && single.json.interviews[0].id===second.id && single.json.interviews[0].nodes[0].output.id===keptOutput,'ZIP lost sibling evidence');
    const approved=study.goal.versions[0].id;
    const boardId=study.id;
    second.notes='Final pending write'; study.touch();
    const inFlight=local.flush();
    assert(study.removeInterview(second.id) && study.active===null && study.interviews.length===0,'Created a replacement interview');
    assert(activations.at(-1)[0]===null && revoked.includes(shared),'Final folder did not release its recording or active editor');
    await inFlight;
    const empty=await disk();
    assert(empty.head.graph.active===null && empty.head.graph.interviews.length===0,'Final write restored the removed folder');
    assert(empty.keys.length===1 && JSON.parse(empty.keys[0])[0]==='board-image','Orphaned an interview value or lost board image');
    const {file,json,index}=await inspectZip();
    assert(json.active===null && !json.interviews.length && !index.interviews.length,'Export omitted deliberate empty state');
    assert(json.goal.versions[0].id===approved && json.guide===study.guide && json.title===study.title,'Changed retained study fields');
    assert(json.board.items.length===2 && json.board.positions[note.id].y===-92,'Changed board objects');
    const {createStudy}=await import('./study.js');
    const imported=createStudy();
    await imported.load(file);
    assert(imported.active===null && imported.interviews.length===0 && imported.board.items.find(i=>i.kind==='image').blob.size>0,'Empty ZIP failed to open');
    let rejected=false;try{await imported.restore({...imported.capture(),active:'missing-folder'});}catch{rejected=true;}
    assert(rejected && imported.id===boardId && !imported.interviews.length,'Accepted a missing active interview');
    return {boardId,approved,note:note.id};
}"""


def main():
    directory = Path(__file__).resolve().parents[1] / "site"
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Site,directory=directory)) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as pw:
                b=pw.chromium.launch(executable_path=which("chromium"))
                p=b.new_page()
                p.goto(f"http://127.0.0.1:{server.server_port}/studio/source.js")
                p.evaluate(BOOT)
                saved=p.evaluate(REMOVE)
                p.reload();p.evaluate(BOOT)
                assert p.evaluate("study.active === null && study.interviews.length===0 && sessionStorage.seeds==='1'")
                assert p.evaluate("study.id") == saved["boardId"]
                assert p.evaluate("study.goal.versions[0].id") == saved["approved"]
                assert p.evaluate("id=>study.board.positions[id].y",saved["note"]) == -92
                p.evaluate("""async()=>{
                  study.board.items[0].text='Edited with no interviews'; study.touch();
                  assert(await local.flush() && (await disk()).head.graph.board.items[0].text==='Edited with no interviews','Empty board edits were not saved');
                  study.addInterview({name:'New interview',sources:[fromText('Speaker: A new route.')]});
                  assert(study.active.name==='New interview' && study.active.kit.nodes.length>0,'Could not start a new flow');
                  await local.flush();
                }""")
                p.reload();p.evaluate(BOOT)
                assert p.evaluate("study.interviews.length===1 && study.active.name==='New interview' && study.board.items.length===2")
                b.close()
        finally:
            server.shutdown()
    print("Folder removal, sibling URL and file retention, last-folder archive and IndexedDB round trips, empty board edits and subsequent interview passed.")


if __name__=="__main__":
    main()
