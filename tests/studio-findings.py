"""Check an interview finding across coding, study filters, review notes and JSON-LD export."""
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
    const {createStudy} = await import('./study.js');
    const {fromText} = await import('./source.js');
    const {renderFindings} = await import('./findings.js');
    const s = createStudy();
    const a = s.addInterview({name: 'Platform 1', sources: [fromText('[00:01] P: I checked twice.')]});
    const b = s.addInterview({name: 'Platform 2', sources: [fromText('[00:02] P: I asked for help.')], copyFrom: a.id});
    for (const [interview, exact, label] of [[a, 'checked', 'Double-checking'],[b, 'asked', 'Asking for help']]) {
      const turns = interview.kit.nodes.find(n=>n.skillId === 'turns');
      const res = await interview.kit.run(turns.id);
      const code = interview.kit.add('code-passages', turns.id);
      await interview.kit.run(code, {annotations:[{sourceId: res.id, turnIndex:0, start:2, end:2+exact.length, exact, label, memo:'Check in context.'}]});
    }
    const reviewedSource = [...a.kit.sources.values()][0].provenance['@id'];
    a.observations.push({id:'urn:test:note', sourceId:reviewedSource, start:null, text:'Check this later'});
    let selected, exported;
    const node=renderFindings(s, {openEvidence:r=>selected=r, download:(_name,_type,content)=>exported=JSON.parse(content)});
    const assert=(condition,msg)=>{if(!condition)throw Error(msg)};
    const filters=node.querySelectorAll('select');
    assert(node.querySelectorAll('li').length===3,'Collect exactly three findings');
    filters[0].value=b.id; filters[0].dispatchEvent(new Event('change'));
    assert(node.querySelectorAll('li').length===1,'Interview filter');
    node.querySelector('li button').click();
    assert(selected.interview.id===b.id && selected.quote==='asked' && selected.start===2,'Exact interview and source');
    node.querySelector('.button').click();
    const annotation=exported['@graph'].find(r=>r.type==='Annotation');
    assert(annotation.target.selector.some(x=>x.exact==='asked'),'Exact quote selector preserved');
    assert(annotation.target.source.belongsTo === selected.sourceId,'Source preserved');
    assert(annotation['https://schema.org/isPartOf'][0]['@id'].includes(b.id),'Interview membership');
    filters[0].value='';filters[1].value='Review note';filters[1].dispatchEvent(new Event('change'));
    node.querySelector('.button').click();
    assert(exported['@graph'][0].target.source===reviewedSource && !exported['@graph'][0].target.selector, 'Untimed note');
    s.dispose();
    return 'Two interviews, three findings, filters, source identity and linked-data export passed';
}"""


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=Path(__file__).resolve().parents[1] / "site")) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            page = browser.new_page()
            page.goto(f"http://127.0.0.1:{server.server_port}/studio/")
            print(page.evaluate(CHECK))
            browser.close()
        server.shutdown()
