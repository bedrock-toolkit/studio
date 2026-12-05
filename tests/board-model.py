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
  const {starterMachines}=await import('./machine-runner.js');
  const {loadSampleRecording}=await import('./source.js');
  const {runSkill}=await import('./engine.js');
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
  const firstMachine=B.addItem(b,{kind:'flow-brick',skillId:'audio',keep:true},{x:0,y:-800});
  const secondMachine=B.addItem(b,{kind:'flow-brick',skillId:'pitch',from:firstMachine.id},{x:550,y:-800});
  const folder=B.addItem(b,{kind:'file-folder',title:'Interviews'},{x:0,y:500});
  const sub=B.addItem(b,{kind:'file-folder',title:'Station',parentId:folder.id},{x:12,y:512});
  await rejects(()=>B.updateItem(b,folder.id,{parentId:sub.id}));
  const video=await loadSampleRecording();
  const tile=B.addItem(b,{kind:'board-file',name:video.value.name,artifact:video,parentId:sub.id},{x:16,y:560});
  const audio=await runSkill('audio', await loadSampleRecording());
  const pitch=await runSkill('pitch', audio);
  firstMachine.outputs.push({name:'Station.wav',artifact:audio});
  secondMachine.outputs.push({name:'Station.pitch.csv',artifact:pitch});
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
  const savedMachine=values.study.board.items.find(i=>i.id===firstMachine.id);
  assert(savedMachine.keep && savedMachine.outputs[0].artifact.value.samples.length===audio.value.samples.length,
    'Local reload lost the audio or the machine’s settings');
  const archive=await study.serialize(); const files=unzipSync(new Uint8Array(await archive.arrayBuffer()));
  const saved=JSON.parse(new TextDecoder().decode(files['study.json'])), picture=saved.board.items.find(i=>i.kind==='image');
  assert(files[picture.blob.$attachment] && picture.title==='Platform four','ZIP lacks named local image');
  const index=JSON.parse(new TextDecoder().decode(files['index.jsonld']));
  const [audioGroup,pitchGroup]=index.board.bricks;
  assert(index.board.artifacts.find(a=>a.id===tile.id).parentId===sub.id,'Filed video missing from index');
  assert(audioGroup.artifacts[0].canonicalId===audio.id && pitchGroup.artifacts[0].derivedFrom.includes(audio.id), 'Machine handoff lost its source');
  const fresh=createStudy();await fresh.load(archive);
  const reopenedMachines=fresh.board.items.filter(i=>i.kind==='flow-brick');
  assert(reopenedMachines.length===2 && reopenedMachines[0].outputs[0].name==='Station.wav' && reopenedMachines[1].outputs[0].name==='Station.pitch.csv',
    'Reopened machine trays have the wrong contents');
  await rejects(()=>B.addItem(fresh.board,{kind:'flow-brick',skillId:'audio',
    outputs:reopenedMachines[0].outputs},{x:0,y:0}));
  const recovered=fresh.board.items.find(i=>i.id===tile.id);
  assert(recovered.parentId===sub.id && recovered.artifact.value.url.startsWith('blob:') &&
    (await (await fetch(recovered.artifact.value.url)).blob()).size===video.value.blob.size,'Filed video failed to reopen');
  const samples=reopenedMachines[0].outputs[0].artifact.value.samples;
  assert(samples instanceof Float32Array && samples.every((sample,i)=>sample===audio.value.samples[i]), 'Audio changed on export');
  const corrupt=structuredClone(study.capture());
  corrupt.board.items.find(i=>i.kind==='flow-brick').outputs[0].artifact.value.samples=[];
  await rejects(()=>fresh.restore(corrupt));
  assert(fresh.board.items.includes(reopenedMachines[0]), 'Invalid machine file replaced an open board');
  const reopened=fresh.board.items.find(i=>i.kind==='image');
  assert(fresh.active.id===second && fresh.board.positions[image.id].y===500,'Lost active interview or placement');
  assert(reopened.assetId===image.assetId && reopened.blob.size===replacement.blob.size,'ZIP returned different image bytes');
  const sourceBytes=new Uint8Array(await replacement.blob.arrayBuffer()), restoredBytes=new Uint8Array(await reopened.blob.arrayBuffer());
  assert(sourceBytes.every((v,i)=>restoredBytes[i]===v),'Image bytes changed in transit');
  const malformed=structuredClone(study.capture());malformed.board.camera.zoom=-5;
  await rejects(()=>fresh.restore(malformed));assert(fresh.board.items.includes(reopened),'Invalid import replaced the active board');
  const swapped=structuredClone(study.capture());swapped.board.items.find(i=>i.kind==='image').assetId='invalid';
  await rejects(()=>fresh.restore(swapped));
  const oldDoc={...study.capture(),board:{version:1,items:[{id:'old',kind:'machine',recipe:starterMachines[0],
    outputs:[{name:'Station.wav',artifact:audio}]}],positions:{old:{x:0,y:0}},camera:null}};
  const {packStudy}=await import('./layer-archive.js');
  const older=createStudy();await older.load(await packStudy(oldDoc));const legacyCard=older.board;
  const converted=legacyCard.items.filter(i=>i.kind==='flow-brick');
  assert(legacyCard.items.some(i=>i.kind==='section' && i.id==='old') && converted.length===2 &&
    converted[1].from===converted[0].id && converted[0].outputs[0].artifact.id===audio.id,'Legacy card lost a result or connection');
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
