#!/usr/bin/env python3
"""Check ELAN exports against a local copy of MPI's EAFv3.0.xsd."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from lxml import etree
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


GENERATE = """async () => {
    const {namespace, runSkill} = await import('./engine.js');
    const {loadSample} = await import('./source.js');
    const {toElan} = await import('./elan.js');
    const [,sample] = await loadSample();
    const turns = await runSkill('turns', sample);
    const questions = await runSkill('questions', turns);
    const quotes = await runSkill('quotes', turns, {options:{index:1}});
    const custom = {type:namespace+'QuestionNotes', value:{questions:[
        {speaker:'M & N',start:3,end:5,text:'é<hi>?',note:'A & B'},
        {speaker:'M & N',start:2,end:4,text:'Which\\n<place> 你?',note:'<One> question.'},
        {speaker:null,start:0,end:2,text:'What?',note:'A third.'}
    ]}};
    for (const invalid of [[], [{start:1}], [{start:null,end:1}], [{start:1,end:1}],
                           [{start:1.0001,end:3}], [{start:0,end:4500000}],
                           [{start:1,end:2,text:String.fromCharCode(0)}]]) {
        const parts = invalid.map(row => ({text:'Example', ...row}));
        let rejected = false;
        try { toElan({type:namespace+'SpeakerTurns',value:{turns:parts}}); }
        catch { rejected = true; }
        if (!rejected) throw Error('Unsupported annotation passed');
    }
    return {
        turns:toElan(turns,'station-interview.webm'),
        questions:toElan(questions),
        quotes:toElan(quotes),
        overlap:toElan(custom,'/Users/Private Folder/a & b.mp4')
    };
}"""


def verify(filenames, schema):
    parsed = {}
    for kind, content in filenames.items():
        document = etree.fromstring(content.encode("utf-8"))
        schema.assertValid(document)
        parsed[kind] = document
        values = list(map(int, document.xpath("//TIME_SLOT/@TIME_VALUE")))
        assert values == sorted(set(values))

    assert len(parsed["turns"].xpath("//ALIGNABLE_ANNOTATION")) == 4
    assert parsed["turns"].xpath("//MEDIA_DESCRIPTOR/@MEDIA_URL") == ["./station-interview.webm"]
    assert parsed["quotes"].xpath("//TIME_SLOT/@TIME_VALUE") == ["2285", "5750"]
    assert parsed["quotes"].xpath("//ANNOTATION_VALUE/text()") == ["I checked the board. It said platform four."]
    assert len(parsed["questions"].xpath("//REF_ANNOTATION")) == 2
    assert len(parsed["questions"].xpath("//ALIGNABLE_ANNOTATION")) == 2
    assert not parsed["questions"].xpath("//MEDIA_DESCRIPTOR")
    overlap = parsed["overlap"]
    assert "Private Folder" not in filenames["overlap"]
    assert overlap.xpath("//MEDIA_DESCRIPTOR/@RELATIVE_MEDIA_URL") == ["./a%20%26%20b.mp4"]
    assert len(overlap.xpath('//TIER[@PARTICIPANT="M & N"]')) == 2
    assert overlap.xpath('//REF_ANNOTATION[@ANNOTATION_REF="a2"]/ANNOTATION_VALUE/text()') == ["<One> question."]
    assert overlap.xpath('//ALIGNABLE_ANNOTATION[@ANNOTATION_ID="a1"]/ANNOTATION_VALUE/text()') == ["é<hi>?"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("schema", type=Path)
    schema = etree.XMLSchema(etree.parse(str(parser.parse_args().schema)))
    directory = Path(__file__).resolve().parents[1] / "site"
    handler = partial(Quiet, directory=str(directory))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as driver:
                browser = driver.chromium.launch(executable_path=which("chromium"))
                page = browser.new_page()
                page.goto(f"http://127.0.0.1:{server.server_port}/studio/")
                verify(page.evaluate(GENERATE), schema)
                browser.close()
        finally:
            server.shutdown()
    print("Validated four EAF 3.0 exports and unsupported input handling.")


if __name__ == "__main__":
    main()
