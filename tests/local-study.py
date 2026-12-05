"""Exercise automatic IndexedDB saves, exact layer IDs, limited writes and competing tabs."""
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
import runpy
from shutil import which
from threading import Thread

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
PagesHandler = runpy.run_path(str(ROOT / "tests/studio-browser.py"))["PagesHandler"]
BOOT = """async () => {
  const {createStudy}=await import('./study.js');
  const {supportingFile,fromText}=await import('./source.js');
  const {openLocalStudy}=await import('./local-study.js');
  const study=createStudy();
  const local=await openLocalStudy(study,{createInitial:async()=>{
    study.addInterview({name:'Station',initial:true,sources:[
      fromText('Researcher: Did you see the train?'),
      supportingFile(new File([new Uint8Array([0,44,255])],'guide.pdf',{type:'application/pdf'}))]});
  }});
  Object.assign(window,{study,local});
}"""


def main():
    with ThreadingHTTPServer(("127.0.0.1",0),partial(PagesHandler,directory=ROOT/"site")) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            context = browser.new_context()
            url = f"http://127.0.0.1:{server.server_port}/studio/studio/source.js"
            def launch():
                p = context.new_page()
                p.goto(url)
                p.evaluate(BOOT)
                return p
            first=launch()
            old_id=first.evaluate("study.id")
            result_id=first.evaluate("""async()=>{
              const node=study.active.kit.nodes[0];
              return (await study.active.kit.run(node.id)).id;
            }""")
            first.wait_for_function("!study.dirty && study.storage.state==='saved'")
            first.evaluate("""() => {
              window.payloadWrites=0;
              const put=IDBObjectStore.prototype.put;
              IDBObjectStore.prototype.put=function(...args) {
                if(this.name==='values') payloadWrites++; return put.apply(this,args);
              };
              study.active.notes='Waiting by the platform';study.touch();
            }""")
            first.wait_for_function("!study.dirty && study.storage.state==='saved'")
            assert first.evaluate("payloadWrites")==0
            first.reload()
            first.evaluate(BOOT)
            assert first.evaluate("study.id")==old_id
            assert first.evaluate("study.active.notes")=="Waiting by the platform"
            assert first.evaluate("study.active.kit.nodes[0].output.id")==result_id
            assert first.evaluate("""async()=>[...new Uint8Array(await [...study.active.kit.sources.values()]
              .find(s=>s.type.endsWith('#SupportingFile')).value.blob.arrayBuffer())]""")==[0,44,255]
            other=launch()
            first.evaluate("study.active.notes='Tab A';study.touch()")
            first.wait_for_function("study.storage.state==='saved' && !study.dirty")
            other.evaluate("study.active.notes='Tab B';study.touch()")
            other.wait_for_function("study.storage.state==='conflict'")
            assert other.evaluate("study.active.notes")=="Tab B" and other.evaluate("study.dirty")
            latest=launch()
            assert latest.evaluate("study.active.notes")=="Tab A"
            latest.evaluate("""()=>{
              const put=IDBObjectStore.prototype.put;
              window.allowStorage=()=>IDBObjectStore.prototype.put=put;
              IDBObjectStore.prototype.put=function(){throw new DOMException('Full','QuotaExceededError')};
              study.active.notes='Waiting to save';study.touch();
            }""")
            latest.wait_for_function("study.storage.state==='error'")
            assert "out of storage" in latest.evaluate("study.storage.message")
            assert latest.evaluate("study.active.notes")=="Waiting to save"
            latest.evaluate("async()=>{allowStorage();await local.flush()}")
            assert latest.evaluate("study.storage.state")== "saved"
            pre_clear=launch()
            assert pre_clear.evaluate("study.active.notes")=="Waiting to save"
            # Inject an unreferenced orphan too; clear must discard the whole private value store.
            latest.evaluate("""async()=>{
              const db=await new Promise(r=>{const q=indexedDB.open('brickbox-studio-workspace');q.onsuccess=()=>r(q.result)});
              const tx=db.transaction('values','readwrite');tx.objectStore('values').put('private','orphan');
              await new Promise(r=>tx.oncomplete=r);db.close();
              study.active.notes='Last pending save';study.touch();const saving=local.flush();
              await study.clearLocal();await saving;
            }""")
            blank=launch()
            assert blank.evaluate("study.id")!=old_id
            assert blank.evaluate("study.active.kit.sources.size===0 && study.active.kit.nodes.length===0 && !study.active.notes")
            assert blank.evaluate("""async()=>{
              const db=await new Promise(r=>{const q=indexedDB.open('brickbox-studio-workspace');q.onsuccess=()=>r(q.result)});
              const n=await new Promise(r=>{const q=db.transaction('values').objectStore('values').count();q.onsuccess=()=>r(q.result)});
              db.close();return n;
            }""")==0
            pre_clear.evaluate("study.active.notes='Try to resurrect';study.touch()")
            pre_clear.wait_for_function("study.storage.state==='conflict'")
            assert launch().evaluate("study.active.kit.sources.size")==0
            browser.close()
        server.shutdown()
    print("Automatic persistence, reload, binary reuse, tab conflict and quota recovery and confirmed clearing passed.")


if __name__=="__main__":
    main()
