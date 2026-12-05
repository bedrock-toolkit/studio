"""Recover the former workbench once, even if the browser closed between its two writes."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


CHECK = """async () => {
    const {openMachineFiles, importMachineFile} = await import('./machine-files.js');
    const {starterMachines} = await import('./machine-runner.js');
    const {runSkill} = await import('./engine.js');
    const {loadFile,loadSampleRecording} = await import('./source.js');
    const {createStudy} = await import('./study.js');
    const {openLocalStudy} = await import('./local-study.js');
    const {migrateSingleWorkbench} = await import('./board-import-workbench.js');
    const {removeItem} = await import('./board-model.js');
    const assert = (ok, message) => {if (!ok) throw Error(message)};
    async function boot() {
        const study = createStudy();
        const local = await openLocalStudy(study, {createInitial: async () => {
            study.addInterview({name:'Existing study', sources:[], starter:false, initial:true});
        }});
        return {study,local};
    }
    const first = await boot();
    assert(!await migrateSingleWorkbench(first.study, first.local.flush), 'Fresh board imported data');
    assert(!(await indexedDB.databases()).some(db=>db.name==='brickbox-machine-workbench'), 'Fresh board created the retired database');
    const sample = await loadSampleRecording();
    // The retired workbench interpreted .txt uploads as transcripts on arrival.
    const transcript = await loadFile(new File(['Researcher: Hello!'], 'Sam.txt', {type:'text/plain'}));
    transcript.id = transcript.provenance['@id'];
    const guide = await importMachineFile(new File([new Uint8Array([5,12,255])], 'Guide.pdf', {type:'application/pdf'}));
    const turns = await runSkill('turns', transcript);
    const files = [
        {artifact:sample, name:'station-interview.webm', folderId:'interviews'},
        {artifact:transcript, name:'Sam.txt', folderId:'sam'},
        {artifact:guide, name:'Guide.pdf', folderId:'sam'},
        {artifact:turns, name:'Sam.turns.json', folderId:null, machineId:'notes', run:{source:'Sam.txt'}},
    ];
    const legacy = await openMachineFiles();
    await legacy.write({
        folders:[{id:'interviews',name:'My interviews'},{id:'sam',name:'Sam'},{id:'next',name:'Next session'}],
        files, machines:[...starterMachines,{id:'notes',name:'Find turns',steps:[{skillId:'turns',keep:false}]}],
    });
    legacy.close();
    // A ZIP created on another device cannot consume this device's pending import.
    first.study.board.workbenchImported = crypto.randomUUID();
    assert(!await migrateSingleWorkbench(first.study, async () => false), 'Acknowledged without a durable destination');
    const b = first.study.board;
    const folders = b.items.filter(i=>i.kind==='file-folder');
    const copied = b.items.filter(i=>i.kind==='board-file');
    assert(folders.length===2 && folders.some(f=>f.title==='Next session'), 'Empty custom folder was lost');
    assert(copied.length===2 && copied.every(f=>f.parentId===folders.find(f=>f.title==='Sam').id), 'Wrong file membership or repeated fixture');
    assert(b.items.filter(i=>i.kind==='section').length===1 && b.items.some(i=>i.title==='Find turns'), 'Unused presets or missing custom recipe');
    assert(b.items.find(i=>i.kind==='flow-brick').outputs[0].artifact.id===turns.id,'Result identity or tray lost');
    assert(await first.local.flush(),"Destination failed to save: "+first.study.storage.message);
    first.local.dispose();
    const second = await boot();
    assert(second.study.board.workbenchImported, 'Interrupted checkpoint not persisted: '+second.study.storage.message);
    const restoredGuide = second.study.board.items.find(i=>i.name==='Guide.pdf');
    assert((await restoredGuide.artifact.value.blob.arrayBuffer()).byteLength===3,'File bytes missing');
    removeItem(second.study.board, restoredGuide.id);
    second.study.touch();
    await second.local.flush();
    await migrateSingleWorkbench(second.study,second.local.flush);
    assert(!second.study.board.items.some(i=>i.name==='Guide.pdf'),'Deleted file silently reimported');
    await second.study.clearLocal();
    assert(!await migrateSingleWorkbench(second.study,second.local.flush), 'Originals resurfaced after starting a new study');
    assert(!second.study.board.items.some(item=>item.name==='Sam.txt' || item.title==='Sam' || item.title==='Find turns'), 'Cleared board repopulated');
    const source = await openMachineFiles();
    assert((await source.read()).files.length===4,'Previous workbench contents were modified');
    source.close(); second.local.dispose();
}"""


if __name__ == "__main__":
    site = Path(__file__).resolve().parents[1] / "site"
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=site)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            page = browser.new_page()
            page.goto(f"http://127.0.0.1:{server.server_port}/studio/source.js")
            page.evaluate(CHECK)
            browser.close()
        server.shutdown()
    print("Verified one-time workbench import, intact folders, bytes and flow results, and recovery after interruption.")
