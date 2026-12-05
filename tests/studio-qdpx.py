"""Generate real QDPX in Chromium, validate the XML, then resolve each source and coding.
Requires Python Playwright, Chromium and lxml. Run with python tests/studio-qdpx.py.
"""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from shutil import which
from threading import Thread
from zipfile import ZipFile

from lxml import etree
from playwright.sync_api import sync_playwright


class StaticSite(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


GENERATE = r"""async () => {
    const {namespace} = await import('../engine.js');
    const {run:code} = await import('./code-passages/skill.js');
    const {toQdpx} = await import('../qda.js');
    const sourceId = 'urn:uuid:' + crypto.randomUUID();
    const turns = {type:namespace+'SpeakerTurns', id:sourceId, value:{turns:[
      {text:'😀 Go <left> then left.',speaker:'Alex & Kim',start:1.75},
      {text:'Only café?\nNo.',speaker:'Interviewer'},
      {text:'No changes.'},
    ]}};
    const selections = [
      {sourceId,turnIndex:0,start:6,end:10,exact:'left',label:'Direction & space',memo:'Compare <map>.'},
      {sourceId,turnIndex:0,start:2,end:11,exact:'Go <left>',label:'Place'},
      {sourceId,turnIndex:0,start:17,end:21,exact:'left',label:'Direction & space'},
      {sourceId,turnIndex:1,start:5,end:9,exact:'café',label:'Place'},
    ];
    const coded = {type:namespace+'CodedPassages',value:await code(turns,{options:{annotations:selections}})};
    const binary = toQdpx(coded,turns,'Wayfinding <study>');
    const none = {type:coded.type,value:await code(turns,{options:{annotations:[]}})};
    const empty = toQdpx(none,turns,'No codes yet');
    const failures = [];
    for (const action of [
      () => toQdpx(coded,{...turns,id:'urn:other'},'Wrong input'),
      () => toQdpx(coded,{...turns,value:{turns:[{text:'Changed transcript'}]}},'Stale codes'),
      () => toQdpx(coded,turns,'Invalid XML '+String.fromCharCode(0)),
    ]) {
      try {action()} catch (error) {failures.push(error.message);}
    }
    return {binary:[...binary], empty:[...empty],failures};
}"""


def verify(binary, schema, coded):
    ns = {"q": "urn:QDA-XML:project:1.0"}
    with ZipFile(BytesIO(binary)) as archive:
        assert archive.testzip() is None
        doc = etree.fromstring(archive.read("project.qde"))
        schema.assertValid(doc)
        sources = doc.xpath("//q:TextSource", namespaces=ns)
        labels = {c.get("guid"): c.get("name") for c in doc.xpath("//q:Code", namespaces=ns)}
        excerpts = []
        texts = []
        paths = []
        for src in sources:
            internal = src.get("plainTextPath")
            assert internal.startswith("internal://")
            path = "Sources/" + internal.removeprefix("internal://")
            paths.append(path)
            text = archive.read(path).decode("utf-8")
            texts.append(text)
            for selection in src.xpath("q:PlainTextSelection", namespaces=ns):
                exact = text[int(selection.get("startPosition")):int(selection.get("endPosition"))]
                ref, = selection.xpath("q:Coding/q:CodeRef", namespaces=ns)
                memo = selection.findtext("q:Description", namespaces=ns)
                excerpts.append((exact, labels[ref.get("targetGUID")], memo))
        assert set(archive.namelist()) == {"project.qde", *paths}
        assert texts == ["😀 Go <left> then left.", "Only café?\nNo.", "No changes."]
        assert "Start: 1.75 s" in sources[0].findtext("q:Description", namespaces=ns)
        assert "End:" not in sources[0].findtext("q:Description", namespaces=ns)
        if coded:
            assert doc.get("name") == "Wayfinding <study>"
            assert excerpts == [("left", "Direction & space", "Compare <map>."),
                                ("Go <left>", "Place", None),
                                ("left", "Direction & space", None), ("café", "Place", None)]
            assert len(labels) == 2
        else:
            assert not labels and not excerpts


def download_from_studio(page, schema):
    page.locator('#bricks [data-skill="code-passages"]').click()
    dialog = page.locator("dialog[open]")
    dialog.get_by_role("button", name="Add to workbench", exact=True).click()
    page.locator("#run").click()
    dialog.get_by_role("button", name="Open coding sheet").click()
    dialog.get_by_role("button", name="Use whole turn").click()
    dialog.get_by_label("Code label", exact=True).fill("Timing")
    dialog.get_by_role("button", name="Finish coding").click()
    page.locator("#output").get_by_text("Save result", exact=True).click()
    with page.expect_download() as downloaded:
        page.get_by_role("button", name="Save REFI-QDA Project (.qdpx)", exact=True).click()
    assert downloaded.value.suggested_filename == "coded-passages.qdpx"
    with ZipFile(downloaded.value.path()) as archive:
        root = etree.fromstring(archive.read("project.qde"))
        schema.assertValid(root)
        assert root.xpath("count(//*[local-name()='TextSource'])") == 4
        assert root.xpath("//*[local-name()='Code']/@name") == ["Timing"]


def main():
    directory = Path(__file__).resolve().parents[1]
    schema = etree.XMLSchema(etree.parse(directory / "tests/fixtures/refi/Project.xsd"))
    handler = partial(StaticSite, directory=str(directory / "site"))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=which("chromium"))
            page = browser.new_page()
            page.goto(f"http://127.0.0.1:{server.server_port}/studio/skills/")
            result = page.evaluate(GENERATE)
            page.goto(f"http://127.0.0.1:{server.server_port}/studio/")
            download_from_studio(page, schema)
            browser.close()
        server.shutdown()
    assert len(result["failures"]) == 3, result["failures"]
    verify(bytes(result["binary"]), schema, True)
    verify(bytes(result["empty"]), schema, False)
    print("Three QDPX archives passed the REFI v1.0 XSD, including the sample interview downloaded through Studio.")


if __name__ == "__main__":
    main()
