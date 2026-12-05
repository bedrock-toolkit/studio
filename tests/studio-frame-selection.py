"""Verify manual frame selection, exact references and immutable pixels through Studio's real archive."""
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
    const {loadSample,fromText} = await import('../source.js');
    const {saveFrameSelection} = await import('../frame-selection.js');
    const {unzipSync} = await import('../vendor/fflate/browser.js');
    const study = createStudy(), backup = createStudy(), sources = await loadSample();
    const [video, caption] = sources;
    const record = study.addInterview({name:'Station',sources,initial:true}), kit = record.kit;
    const other = study.addInterview({name:'Second interview',sources});
    const split = kit.nodes.find(n=>n.skillId==='turns');
    const turns = await kit.run(split.id);
    const foreign = await other.kit.run(other.kit.nodes.find(n=>n.skillId==='turns').id);
    study.activate(record.id);
    const audio = kit.add('audio',video.id), pitch = kit.add('yin',audio);
    await kit.run(audio);
    const track = await kit.run(pitch);
    const assert=(ok,message)=>{if(!ok) throw Error(message)};
    async function rejects(action, message) {
      try { await action(); } catch { return; }
      throw Error(message);
    }
    const player=document.createElement('video'); player.muted=true;
    const loaded=new Promise((ok,no)=>{player.onloadeddata=ok;player.onerror=no;});
    player.src=video.value.url; await loaded;
    async function capture(at,usedIds) {
      const shown=new Promise(resolve=>player.requestVideoFrameCallback((_,frame)=>resolve(frame.mediaTime)));
      const sought=new Promise(resolve=>player.onseeked=resolve);
      player.currentTime=at;await sought;
      const time=await shown;
      const canvas=document.createElement('canvas');
      canvas.width=320;canvas.height=180;canvas.getContext('2d').drawImage(player,0,0,320,180);
      return {time,requestedTime:at,timeBasis:'presentation',url:canvas.toDataURL(),usedIds};
    }
    const capId=caption.provenance['@id'], videoId=video.provenance['@id'];
    const first=await capture(2.285,[capId]), second=await capture(5.847,[track.id,turns.id]);
    player.removeAttribute('src');player.load();
    const selection={name:'Station board',recordingId:videoId,frames:[first,second],usedIds:[capId,track.id,turns.id]};
    const altRecordingId='urn:uuid:'+crypto.randomUUID();
    const altCaption=fromText('Researcher: Another conversation.');
    altCaption.provenance['prov:wasDerivedFrom']={'@id':altRecordingId};
    study.addMaterial([{...video,provenance:{...video.provenance,'@id':altRecordingId}},altCaption]);
    const unrelatedId=altCaption.provenance['@id'];
    await rejects(()=>saveFrameSelection(record,{...selection,usedIds:[unrelatedId],frames:[{...first,usedIds:[unrelatedId]}]}),'Cited a different video in this interview');
    const size=kit.nodes.length;
    await rejects(()=>saveFrameSelection(record,{...selection,usedIds:[foreign.id]}),'Cited another interview');
    await rejects(()=>saveFrameSelection(record,{...selection,frames:[{...first,time:1000}]}),'Saved past duration');
    assert(kit.nodes.length===size,'Failed save created a brick');
    const id=await saveFrameSelection(record,selection);
    const result=kit.artifact(id);
    assert(result.type.endsWith('#VideoFrames') && kit.nodes.at(-1).from===video.id,'Lost primary wire or type');
    assert(result.label===selection.name && result.value.frames[0].time===first.time,'Lost exact time or name');
    const activity=result.provenance['prov:wasGeneratedBy'], used=activity['prov:used'].map(ref=>ref['@id']);
    assert([capId,track.id,turns.id,videoId].every(i=>used.includes(i)) && used.length===5,'Missing or invented inputs');
    assert(!JSON.stringify(activity).includes('data:image/'),'Copied image data into activity');
    // Keep references to frozen layer versions even after their unrelated producing tool is rerun.
    await kit.run(pitch);
    assert(kit.history.has(track.id) && kit.artifact(id)===result,'Rerunning pitch changed saved selection');
    const child=kit.add('review',id);
    const view=await kit.run(child);
    assert(view.value.layers[0].id===result.id,'Could not branch from selected frames');
    const bad={...selection,frames:[{...first,url:'https://example.com/image.png'}]};
    await rejects(()=>saveFrameSelection(record,bad,id),'Stored an external URL');
    assert(kit.artifact(id)===result && kit.artifact(child)===view,'Failed edit discarded work');
    const paused=kit.run(id);
    kit.cancel();
    await rejects(()=>paused,'Cancelled update committed the new result');
    assert(kit.artifact(id)===result && kit.artifact(child)===view,'Stopping an edit discarded old versions');
    const repeated=await kit.run(id);
    assert(repeated.id!==result.id && repeated.value.frames[1].url===second.url &&
      repeated.value.frames[1].requestedTime===second.requestedTime,'Rerun changed captured pixels or seek');
    assert(!kit.artifact(child) && kit.history.has(view.id),'Kept stale child current');
    const edited={...selection,name:'Station sign',frames:[second],usedIds:[track.id,turns.id]};
    await saveFrameSelection(record,edited,id);
    const final=kit.artifact(id);
    assert(final.value.frames.length===1 && result.value.frames.length===2,'Edited an earlier frame set');
    const zip=await study.serialize();
    const files=unzipSync(new Uint8Array(await zip.arrayBuffer()));
    const read=path=>JSON.parse(new TextDecoder().decode(files[path]));
    const index=read('index.jsonld').interviews.find(i=>i.graphId===record.id).artifacts;
    const entry=index.find(e=>e.canonicalId===final.id);
    assert(entry.usedLayers.includes(index.find(e=>e.canonicalId===track.id)['@id']),'ZIP lost historical pitch version');
    const frames=read(entry.files.find(f=>f.role==='data').path);
    assert(frames.frames[0].time===second.time && files[frames.frames[0].path][0]===137,'ZIP lost PNG or time');
    assert(!JSON.stringify(read('study.json')).includes('data:image/'),'ZIP contains inline copies of pixels');
    await backup.load(zip);
    const restored=backup.active.kit;
    assert(restored.artifact(id).value.frames[0].url===second.url && restored.history.get(result.id).artifact.label==='Station board','Reload lost current or historical selections');
    await restored.run(child);
    const doc=structuredClone(study.capture());
    doc.interviews.find(i=>i.id===record.id).nodes.find(n=>n.id===id).output.provenance['prov:wasGeneratedBy']['prov:used'].pop();
    await rejects(()=>backup.restore(doc),'Accepted incomplete provenance on restore');
    assert(backup.active.kit.artifact(id).id===final.id,'Invalid import replaced the open study');
    const copy=study.addInterview({name:'Copy',sources,copyFrom:record.id});
    const empty=copy.kit.nodes.find(n=>n.skillId==='select-frames');
    assert(empty && !empty.output && !copy.settings.has(empty.id),'Copied personal evidence into another interview');
    study.dispose();backup.dispose();
    return {selectedFrames:2, firstPresentationTime:first.time, requestedTime:first.requestedTime};
}"""


def main():
    site = Path(__file__).resolve().parents[1] / "site"
    handler = partial(StaticSite, directory=site)
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=which("chromium"))
                page = browser.new_page()
                page.goto(f"http://127.0.0.1:{server.server_port}/studio/samples/")
                print(f"Chromium {browser.version} verified", page.evaluate(CHECK))
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
