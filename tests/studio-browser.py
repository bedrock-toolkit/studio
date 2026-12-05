#!/usr/bin/env python3
"""Exercise the browser skill graph without downloading external models.

Requires Python Playwright and Chromium. Install them with
`python -m pip install playwright` and `python -m playwright install chromium`
if a system Chromium is unavailable. Run with `python tests/studio-browser.py`.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


class PagesHandler(SimpleHTTPRequestHandler):
    """Expose the checkout under a GitHub Pages project prefix."""

    def do_GET(self):
        if not self.path.startswith("/studio/"):
            self.send_error(404)
            return
        self.path = self.path[len("/studio"):]
        super().do_GET()

    def log_message(self, fmt, *args):
        pass


GRAPH_CHECK = """async () => {
    const {catalog, createStudio, namespace, readMethod, runSkill} = await import('./engine.js');
    const {fromText, loadSample} = await import('./source.js');
    const assert = (condition, message) => { if (!condition) throw Error(message); };
    async function rejects(action, fragment) {
        try {
            await action();
        } catch (error) {
            assert(error.message.includes(fragment), error.message);
            return;
        }
        throw Error('Expected rejection containing ' + fragment);
    }

    const graph = createStudio();
    const [video, transcript] = await loadSample();
    graph.setSources([video, transcript]);
    const split = graph.add('turns', transcript.id);
    const questions = graph.add('questions', split);
    const quotes = graph.add('quotes', split);
    const audio = graph.add('audio', video.id); // InterviewVideo is an InterviewRecording.
    assert(!graph.compatible('questions', transcript.id), 'Review needs turns, even when both contain text');
    await rejects(() => graph.add('frames', split), 'cannot use');
    await rejects(() => graph.run(quotes), 'first');
    await rejects(() => runSkill('turns', {...transcript, type: namespace + 'QuestionNotes'}), 'needs');
    await rejects(() => runSkill('turns', {...transcript, value: {text: 4}}), 'format');

    const splitResult = await graph.run(split);
    assert(splitResult.value.turns.length === 4, 'Expected all four sample turns');
    const quote = await graph.run(quotes, {index: 1});
    const selected = quote.value.quotes[0];
    assert(selected.text === 'I checked the board. It said platform four.', 'Wrong sample quote');
    assert(selected.speaker === 'Participant' && selected.start === 2.285, 'Lost quote context');
    assert(quote.provenance['prov:wasDerivedFrom']['@id'] === splitResult.id, 'Broken result lineage');
    assert(splitResult.provenance['prov:wasDerivedFrom']['@id'] === transcript.provenance['@id'], 'Broken source lineage');

    const notes = await graph.run(questions);
    assert(notes.value.questions.length === 2, 'Expected the two sample questions');
    const pcm = await graph.run(audio);
    assert(pcm.value.samples instanceof Float32Array && pcm.value.sampleRate > 0, 'Missing decoded sound');
    assert(pcm.value.samples.length / pcm.value.sampleRate > 12, 'Truncated sound');

    // Changing an upstream result invalidates its descendants, including while a retry is pending.
    const interrupted = graph.run(split).then(() => 'completed', error => error.name);
    graph.cancel();
    const replacement = await graph.run(split);
    assert(await interrupted === 'AbortError', 'Cancelled run overwrote a newer result');
    assert(graph.artifact(split).id === replacement.id, 'Lost the retry result');
    assert(!graph.artifact(questions) && !graph.artifact(quotes), 'Stale descendants survived');
    assert(graph.artifact(audio).id === pcm.id, 'Unrelated branch was invalidated');

    graph.remove(split);
    assert(graph.nodes.length === 1 && graph.nodes[0].id === audio, 'Removing a branch lost independent work');
    const paste = fromText('[00:02] Reviewer: A different source');
    graph.setSources([paste]);
    assert(graph.nodes.length === 0 && !graph.artifact(video.id), 'Source replacement left stale work');
    const parsed = await graph.run(graph.add('turns', paste.id));
    assert(parsed.value.turns[0].speaker === 'Reviewer' && parsed.value.turns[0].start === 2, 'Local pasted text was not parsed');
    graph.dispose();

    for (const skill of catalog) {
        const card = await readMethod(skill.id);
        const kinds = new Set(card.claims.map(claim => claim.kind));
        for (const kind of ['Author', 'Use', 'Evidence', 'Limit', 'Implementation']) {
            assert(kinds.has(kind), skill.id + ' missing ' + kind);
        }
        const text = await (await fetch(card.url)).text();
        assert(text.startsWith('---') && text.includes('name: ' + skill.id), skill.id + ' has no matching skill name');
        const html = new DOMParser().parseFromString(text, 'text/html');
        for (const bullet of html.querySelectorAll('li[data-kind]')) {
            assert(bullet.closest('[prefix]') && (bullet.hasAttribute('property') || bullet.querySelector('[property]')),
                   skill.id + ' has an unannotated claim');
        }
    }
    return {skills: catalog.length, sampleTurns: splitResult.value.turns.length};
}"""


def main():
    site = Path(__file__).resolve().parents[1] / "site"
    handler = partial(PagesHandler, directory=site)
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}"
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=which("chromium"))
                context = browser.new_context(service_workers="block")
                violations = []
                errors = []

                def local_reads_only(route):
                    req = route.request
                    dest = urlsplit(req.url)
                    if dest.scheme in ("blob", "data") or (
                        dest.netloc == urlsplit(base).netloc and req.method in ("GET", "HEAD")
                    ):
                        route.continue_()
                    else:
                        violations.append(f"{req.method} {req.url}")
                        route.abort()

                context.route("**/*", local_reads_only)
                page = context.new_page()
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.goto(base + "/studio/studio/")
                result = page.evaluate(GRAPH_CHECK)
                assert not violations, violations
                assert not errors, errors
                print(f"Chromium {browser.version}: checked {result['skills']} method cards, "
                      f"{result['sampleTurns']} sample turns, typed graph, cancellation and local reads.")
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
