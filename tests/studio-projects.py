"""Use actual directory handles for project save, conflict detection and folder reopen."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import expect, sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def main():
    site = Path(__file__).resolve().parents[1] / "site"
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=site)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True)
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            # Only the OS picker is substituted. Directory/file methods, writable
            # streams, handle persistence and the open/save UI are the browser's own.
            page.add_init_script("""Object.defineProperty(window,'showDirectoryPicker',{value:async () =>
                (await navigator.storage.getDirectory()).getDirectoryHandle('Research',{create:true})})""")
            page.goto(f"http://127.0.0.1:{server.server_port}/studio/board.html")
            status = page.locator("#board-local-status")
            menu = page.locator("#board-file")
            modal = page.locator("dialog[open]")
            expect(status).to_have_text("Saved in this browser")
            menu.click()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            modal.get_by_role("button", name="Save to folder…", exact=True).click()
            expect(status).to_have_text("Saved to Research", timeout=20000)
            read = """async name => {
                let folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('Research');
                const parts=name.split('/'), file=parts.pop();
                for (const n of parts) folder=await folder.getDirectoryHandle(n);
                return await (await (await folder.getFileHandle(file)).getFile()).text();
            }"""
            assert 'station-interview.webm' in page.evaluate(read, 'brickbox.project.json')
            assert page.evaluate("""async() => {
                const f=await (await navigator.storage.getDirectory()).getDirectoryHandle('Research');
                const files=await f.getDirectoryHandle('Files');
                return (await (await files.getFileHandle('station-interview.webm')).getFile()).size;
            }""") > 10000
            menu.click()
            modal.get_by_role("button",name="Rename project").click()
            modal.get_by_label("Project name").fill("Field visits")
            modal.get_by_role("button",name="Save name").click()
            expect(status).to_have_text("Saved to Research")
            page.wait_for_function("""async () => {
                const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('Research');
                const file=await (await dir.getFileHandle('brickbox.project.json')).getFile();
                return JSON.parse(await file.text()).state.title==='Field visits';
            }""")
            menu.click()
            modal.get_by_role("button",name="New project").click()
            modal.get_by_label("Project name").fill("Design interviews")
            modal.get_by_role("button",name="Create project").click()
            expect(page.locator("#board-name")).to_have_text("Design interviews")
            expect(page.locator(".board-item")).to_have_count(0)
            menu.click()
            modal.get_by_label("Switch project").select_option(label="Field visits")
            expect(page.locator("#board-name")).to_have_text("Field visits")
            expect(status).to_have_text("Saved to Research")
            assert page.locator(".board-item").count() > 0
            # A different valid disk copy must hydrate a new editable project.
            page.evaluate("""async()=>{
                const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle('Research');
                const fh=await dir.getFileHandle('brickbox.project.json');
                const data=JSON.parse(await (await fh.getFile()).text());
                data.state.title='Edited on disk';
                const w=await fh.createWritable(); await w.write(JSON.stringify(data)); await w.close();
            }""")
            menu.click()
            modal.get_by_role("button",name="Rename project").click()
            modal.get_by_label("Project name").fill("My browser edits")
            modal.get_by_role("button",name="Save name").click()
            expect(status).to_contain_text("Folder sync paused")
            assert 'Edited on disk' in page.evaluate(read, 'brickbox.project.json')
            menu.click()
            modal.get_by_role("button",name="Open project folder…").click()
            expect(page.locator("#board-name")).to_have_text("Edited on disk",timeout=12000)
            expect(status).to_have_text("Saved to Research")
            page.reload()
            expect(page.locator("#board-name")).to_have_text("Edited on disk")
            expect(status).to_have_text("Saved to Research")
            menu.click()
            expect(modal.get_by_label("Switch project").locator("option").filter(has_text="My browser edits")).to_have_count(1)
            page.keyboard.press("Escape")
            async_write = """async ([name,body])=>{
                const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle('Research');
                const files=await dir.getDirectoryHandle('Files');
                const fh=await files.getFileHandle(name,{create:true}), writer=await fh.createWritable();
                await writer.write(body); await writer.close();
            }"""
            for content in ("Original note","Revised note from desktop"):
                await_url=page.url
                page.evaluate(async_write,["notes.txt",content])
                menu.click()
                modal.get_by_role("button",name="Open project folder…").click()
                page.wait_for_function("old => location.href !== old",arg=await_url)
                expect(status).to_have_text("Saved to Research",timeout=12000)
                expect(page.locator(".bf-name").filter(has_text="notes.txt")).to_have_count(1)
            assert page.evaluate(read, "Files/notes.txt")=="Revised note from desktop"
            assert page.evaluate(read, "Files/notes (previous).txt")=="Original note"
            # Folders made by a brick contain individual images on disk. A board
            # copy remains after clearing the tray; external changes are preserved.
            page.evaluate("""async() => {
                const {writeProjectFolder,readProjectFolder,collectDiskEdits} = await import('./project-directory.js');
                const {addItem}=await import('./board-model.js');
                const {createStudy} = await import('./study.js');
                const {loadSampleRecording} = await import('./source.js');
                const {runSkill} = await import('./engine.js');
                const study=createStudy();
                await study.restore(study.emptySnapshot());
                const recording=await loadSampleRecording();
                const frames=await runSkill('frames',recording,{options:{frameCount:1}});
                const out={name:'Stills',artifact:frames};
                const doc=study.capture();
                addItem(doc.board,{kind:'flow-brick',skillId:'frames',outputs:[out]},{x:0,y:0});
                const root=await (await navigator.storage.getDirectory()).getDirectoryHandle('Folder results',{create:true});
                let token=await writeProjectFolder(root,doc,null);
                const outputs=await root.getDirectoryHandle('Outputs'), group=await outputs.getDirectoryHandle('frames');
                const stills=await group.getDirectoryHandle('Stills'), images=[];
                for await(const f of stills.values()) images.push(f);
                if(images.length!==1 || !(await images[0].getFile()).size) throw Error('Missing still on disk');
                // Reopen an externally changed generated still on another project copy.
                const branch=await (await navigator.storage.getDirectory()).getDirectoryHandle('Edited outputs',{create:true});
                const start=await writeProjectFolder(branch,doc,null);
                const fromBrick=await (await (await branch.getDirectoryHandle('Outputs')).getDirectoryHandle('frames')).getDirectoryHandle('Stills');
                const imageHandle=await fromBrick.getFileHandle(images[0].name);
                const edit=await imageHandle.createWritable(); await edit.write('hand-edited'); await edit.close();
                const opened=await readProjectFolder(branch), peer=createStudy();
                await peer.restore(opened.doc);
                if(!await collectDiskEdits(branch,peer,opened.files)) throw Error('Missed hand-edited output');
                await writeProjectFolder(branch,peer.capture(),start);
                if(await (await imageHandle.getFile()).text()!=='hand-edited') throw Error('Overwrote edited output');
                const copies=await (await branch.getDirectoryHandle('Files')).getDirectoryHandle('From disk');
                if(await (await (await copies.getFileHandle(images[0].name)).getFile()).text()!=='hand-edited') throw Error('Edited output unavailable on board');
                // Some external editors preserve the original timestamp and size.
                // Force that on a real handle, prime the read cache, then retry a write.
                const probe=await (await navigator.storage.getDirectory()).getDirectoryHandle('Timestamp test',{create:true});
                const {importMachineFile}=await import('./machine-files.js');
                const stampBoard=createStudy(); await stampBoard.restore(stampBoard.emptySnapshot());
                const textArtifact=async body=>importMachineFile(new File([body],'note.txt',{type:'text/plain'}));
                const item=addItem(stampBoard.board,{kind:'board-file',name:'note.txt',artifact:await textArtifact('aaaa')},{x:0,y:0});
                const getter=Object.getOwnPropertyDescriptor(File.prototype,'lastModified');
                Object.defineProperty(File.prototype,'lastModified',{get:()=>42,configurable:true});
                try {
                    let before=await writeProjectFolder(probe,stampBoard.capture(),null);
                    before=await writeProjectFolder(probe,stampBoard.capture(),before);
                    const note=await (await probe.getDirectoryHandle('Files')).getFileHandle('note.txt');
                    const write=await note.createWritable();await write.write('bbbb');await write.close();
                    item.artifact=await textArtifact('cccc');
                    try {await writeProjectFolder(probe,stampBoard.capture(),before);throw Error('Overwrote timestamp-preserving edit');}
                    catch(e){if(e.name!=='InvalidStateError')throw e;}
                    if(await (await note.getFile()).text()!=='bbbb')throw Error('Lost timestamp-preserving edit');
                } finally {Object.defineProperty(File.prototype,'lastModified',getter);stampBoard.dispose();}
                peer.dispose();
                addItem(doc.board,{kind:'board-file',name:'Stills',artifact:frames},{x:64,y:64});
                doc.board.items[0].outputs=[];
                token=await writeProjectFolder(root,doc,token);
                if(await Array.fromAsync(outputs.values()).then(handles=>handles.length)) throw Error('An empty tray still has output on disk');
                const folder=await (await root.getDirectoryHandle('Files')).getDirectoryHandle('Stills');
                const picture=await folder.getFileHandle(images[0].name), writer=await picture.createWritable();
                await writer.write('external edit'); await writer.close();
                try {await writeProjectFolder(root,doc,token); throw Error('Overwrote external file');}
                catch(e){if(e.name!=='InvalidStateError') throw e;}
                if(await (await picture.getFile()).text()!=='external edit') throw Error('Lost external edit');
                const saved=await readProjectFolder(root);
                if(saved.doc.board.items[1].artifact.value.frames.length!==1) throw Error('Lost frame in project snapshot');
                study.dispose();
            }""")
            assert not errors, errors
            browser.close()
        server.shutdown()
    print("Verified project creation, switch, rename, actual directory autosave and reopen, external edit protection, and 390px project menu.")


if __name__ == "__main__":
    main()
