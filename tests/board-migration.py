"""Upgrade legacy interview-local section names to persistent whiteboard frames."""
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
import runpy
from shutil import which
from threading import Thread

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
PagesHandler = runpy.run_path(str(ROOT / "tests/studio-browser.py"))["PagesHandler"]
CHECK = """async () => {
  const {createStudy}=await import('./study.js');
  const {openLocalStudy}=await import('./local-study.js');
  const {fromText}=await import('./source.js');
  const {migrateWorkbenchSections}=await import('./board-migration.js');
  const {removeItem}=await import('./board-model.js');
  const assert=(ok,message)=>{if(!ok) throw Error(message)};
  const original=createStudy();
  const a=original.addInterview({name:'One',sources:[fromText('Researcher: Hello?')]});
  const b=original.addInterview({name:'Two',sources:[fromText('Participant: Yes')]});
  const [a1,a2]=a.kit.nodes, a3=a.kit.add('quotes',a1.id);
  a.view.sectionNames=['First pass','Empty'];
  a.view.sections={[a1.id]:'First pass',[a3]:'First pass',[a2.id]:'Second pass'};
  b.view.sectionNames=['First pass'];b.view.sections={};
  const legacy=original.capture();delete legacy.board;
  const study=createStudy();await study.restore(legacy);
  assert(study.board.pendingSections.length===4,'Missing named or implicit section');
  assert(!study.board.items.some(item=>item.kind==='section'),'Migration guessed section geometry before the board was laid out');
  assert(study.board.items.filter(item=>item.kind==='file-folder').length===2 &&
    study.board.items.filter(item=>item.kind==='board-file').length===2,'Legacy interviews did not reopen as visible files');
  const ids=study.board.pendingSections.map(s=>s.id);
  const reopened=createStudy();await reopened.load(await study.serialize());
  assert(reopened.board.pendingSections.map(s=>s.id).join()===ids.join(),'Unpainted legacy sections lost stable IDs on export');
  const [one,two]=reopened.interviews;
  const entries=[
    {key:'folder-one',kind:'folder',interview:one,x:0,y:0,width:100,height:90},
    {key:'m-a',kind:'method',interview:one,node:one.kit.nodes[0],x:220,y:0,width:120,height:90},
    {key:'m-b',kind:'method',interview:one,node:one.kit.nodes[1],x:220,y:130,width:120,height:90},
    {key:'m-c',kind:'method',interview:one,node:one.kit.nodes.find(n=>n.id===a3),x:220,y:260,width:120,height:90},
    {key:'folder-two',kind:'folder',interview:two,x:700,y:0,width:100,height:90},
  ];
  const created=migrateWorkbenchSections(reopened,entries);
  assert(created.length===4 && !reopened.board.pendingSections,'Migration did not complete');
  const positions=reopened.board.positions,inside=(f,p)=>p.x+p.width/2>=f.x&&p.x+p.width/2<=f.x+f.width&&p.y+p.height/2>=f.y&&p.y+p.height/2<=f.y+f.height;
  assert(inside(positions[ids[0]],positions['m-a']) && inside(positions[ids[0]],positions['m-c']) &&
    !inside(positions[ids[0]],positions['m-b']),'Mixed unrelated methods inside a migrated section');
  assert(positions['m-c'].y-positions['m-a'].y===260 && positions['m-b'].x===220 && positions['m-b'].y===130,'Lost relative layout or moved an unrelated method');
  assert(created.filter(i=>i.title==='First pass').length===2,'Merged sections with same name across interviews');
  assert(one.view.sections[a1.id]==='First pass' && two.view.sectionNames[0]==='First pass','Lost original section provenance');
  removeItem(reopened.board,ids[0]);await study.load(await reopened.serialize());
  assert(!migrateWorkbenchSections(study,entries).length && !study.board.items.some(o=>o.id===ids[0]),'Deleted section was resurrected');

  // Simulate an existing IndexedDB workspace from the earlier workbench.
  let local=await openLocalStudy(original,{createInitial:async()=>{}});
  local.dispose();
  const db=await new Promise(r=>{const q=indexedDB.open('brickbox-studio-workspace');q.onsuccess=()=>r(q.result)});
  const deskTx=db.transaction('desk','readwrite'), store=deskTx.objectStore('desk');
  const req=store.get('current');
  req.onsuccess=()=>{const head=req.result;delete head.graph.board;store.put(head,'current')};
  await new Promise(r=>deskTx.oncomplete=r);
  const recovered=createStudy();
  local=await openLocalStudy(recovered,{createInitial:async()=>{throw Error('Missing old study')}});
  const head=await new Promise(r=>{const q=db.transaction('desk').objectStore('desk').get('current');q.onsuccess=()=>r(q.result)});
  assert(head.graph.board.pendingSections.length===4 && recovered.board.pendingSections[0].id===head.graph.board.pendingSections[0].id,'Not persisted before first paint');
  db.close();local.dispose();original.dispose();study.dispose();reopened.dispose();recovered.dispose();
}"""


def main():
    with ThreadingHTTPServer(("127.0.0.1",0),partial(PagesHandler,directory=ROOT/"site")) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            page=browser.new_page()
            page.goto(f"http://127.0.0.1:{server.server_port}/studio/studio/source.js")
            page.evaluate(CHECK)
            browser.close()
        server.shutdown()
    print("Verified legacy sections, preserved IDs and geometry, pre-render persistence and deletion.")


if __name__=="__main__":
    main()
