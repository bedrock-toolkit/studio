"""Whiteboard objects, images, archive validation and IndexedDB round trips in Chromium."""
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
  const B=await import('./board-model.js');
  const {createStudy}=await import('./study.js');
  const {openLocalStudy}=await import('./local-study.js');
  const {unzipSync}=await import('./vendor/fflate/browser.js');
  const assert=(ok,message)=>{if(!ok) throw Error(message)};
  const rejects=async fn=>{try {await fn()}catch{return}throw Error('Expected invalid board input to be rejected')};
  const boot=async()=>{
    const study=createStudy();
    const local=await openLocalStudy(study,{createInitial:async()=>study.addInterview({name:'First',starter:false})});
    return {study,local};
  };
  const makeFile=async color=>{
    const canvas=document.createElement('canvas');canvas.width=2;canvas.height=2;
    const ctx=canvas.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,2,2);
    return new File([await new Promise(r=>canvas.toBlob(r,'image/png'))],'Platform.png',{type:'image/png'});
  };
  const {study,local}=await boot(), b=study.board, first=study.active.id;
  assert(b.camera===null && !b.items.length,'New board is pre-populated');
  const second=study.addInterview({name:'Second',starter:false}).id;
  const note=B.addItem(b,{kind:'note',color:'mint',text:'Wayfinding'}, {x:-40.5,y:12,width:170});
  B.addItem(b,{kind:'title',text:'Fieldwork'},{x:-210,y:1});
  B.addItem(b,{kind:'section',title:'Station study',color:'lavender'},{x:-100,y:1,width:480,height:240});
  for(const utility of ['goal','study','findings','results']) B.addItem(b,{kind:'utility',utility},{x:20,y:20});
  const image=B.addItem(b,await B.imageItem(await makeFile('red')),{x:220,y:18});
  const copy=B.addItem(b,{kind:'image',blob:image.blob,name:image.name},{x:10,y:15});
  B.updateItem(b,note.id,{text:'The sign was visible'});
  B.place(b,note.id,{x:-58,y:6});
  assert(b.positions[note.id].width===170,'Drag discarded width');
  B.place(b,first+':source/video',{x:42,y:16});
  B.setCamera(b,{x:230,y:-58,zoom:.8});
  study.touch();await local.flush();
  assert(study.interviews.length===2 && study.board===b,'Each interview got a separate board');
  study.activate(first);assert(study.board===b && b.items.includes(image),'Changing interview replaced board');
  let payloadWrites=0;const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(...args){if(this.name==='values')payloadWrites++;return put.apply(this,args)};
  B.place(b,image.id,{x:-60,y:500});B.updateItem(b,image.id,{title:'Platform four',text:'Station sign'});
  study.touch();await local.flush();
  assert(payloadWrites===0,'Moving/captioning rewrote unchanged image bytes');
  const replacement=await B.imageItem(await makeFile('blue'));
  B.updateItem(b,image.id,{blob:replacement.blob,name:replacement.name});study.touch();await local.flush();
  assert(payloadWrites===1 && image.assetId!==copy.assetId,'Replacement reused stale bytes or rewrote unrelated content');
  IDBObjectStore.prototype.put=put;
  assert(B.removeItem(b,copy.id) && !Object.hasOwn(b.positions,copy.id),'Object removal left stale layout');
  await rejects(()=>B.place(b,'__proto__',{x:2,y:3}));
  await rejects(()=>B.setCamera(b,{x:0,y:0,zoom:0}));
  await rejects(()=>B.imageItem(new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'],'sneaky.png',{type:'image/png'})));
  await rejects(()=>B.addItem(b,{kind:'image',name:'remote',url:'https://example.test/a.png'},{x:1,y:2}));
  study.activate(second);study.touch();await local.flush();
  const values=await boot();
  assert(values.study.board.items.find(i=>i.kind==='image').assetId===image.assetId && values.study.board.camera.zoom===.8,'Local reload lost layout or image');
  const archive=await study.serialize(); const files=unzipSync(new Uint8Array(await archive.arrayBuffer()));
  const saved=JSON.parse(new TextDecoder().decode(files['study.json'])), picture=saved.board.items.find(i=>i.kind==='image');
  assert(files[picture.blob.$attachment] && picture.title==='Platform four','ZIP lacks named local image');
  const fresh=createStudy();await fresh.load(archive);
  const reopened=fresh.board.items.find(i=>i.kind==='image');
  assert(fresh.active.id===second && fresh.board.positions[image.id].y===500,'Lost active interview or placement');
  assert(reopened.assetId===image.assetId && reopened.blob.size===replacement.blob.size,'ZIP returned different image bytes');
  const sourceBytes=new Uint8Array(await replacement.blob.arrayBuffer()), restoredBytes=new Uint8Array(await reopened.blob.arrayBuffer());
  assert(sourceBytes.every((v,i)=>restoredBytes[i]===v),'Image bytes changed in transit');
  const malformed=structuredClone(study.capture());malformed.board.camera.zoom=-5;
  await rejects(()=>fresh.restore(malformed));assert(fresh.board.items.includes(reopened),'Invalid import replaced the active board');
  const swapped=structuredClone(study.capture());swapped.board.items.find(i=>i.kind==='image').assetId='invalid';
  await rejects(()=>fresh.restore(swapped));
  const legacy=study.capture();delete legacy.board;await fresh.restore(legacy);
  assert(fresh.board.camera===null && !fresh.board.items.length && fresh.interviews.length===2,'Legacy study upgrade failed');
  await study.clearLocal();assert(!study.board.items.length && study.board.camera===null,'Cleared study retained board data');
  local.dispose();values.local.dispose();study.dispose();values.study.dispose();fresh.dispose();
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
    print("Verified shared board, placement, safe image replacement, ZIP portability, legacy upgrade and local saving.")


if __name__=="__main__":
    main()
