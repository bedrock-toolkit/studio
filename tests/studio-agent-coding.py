"""Exercise the agent handoff, human decisions and archived evidence with the real local skill graph."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import expect, sync_playwright


class StaticSite(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


SETUP = """async () => {
    const {createStudy}=await import('../study.js');
    const {fromText}=await import('../source.js');
    const {approveGoal}=await import('../goal.js');
    const {createProposalEditor,createProposalReview}=await import('../agent-coding-ui.js');
    const {renderFindings}=await import('../findings.js');
    for (const href of ['../studio.css','../coding-ui.css']) {
        const link=document.createElement('link');link.rel='stylesheet';link.href=href;document.head.append(link);
    }
    const study=createStudy();
    study.question='What helps people find their platform?';
    const goal=approveGoal(study);
    const interview=study.addInterview({name:'Station',sources:[fromText('Ali: 🌳 I looked up.\\nBob: I found the sign.')],starter:false});
    const kit=interview.kit;
    const split=kit.add('turns','transcript'), turns=await kit.run(split);
    const proposed=kit.add('propose-codes',split), reviewed=kit.add('review-codes',proposed);
    const dialog=document.createElement('dialog');
    const mount=(title,node)=>{
        const h=document.createElement('h2');h.textContent=title;
        dialog.replaceChildren(h,node);
        if (!dialog.open) dialog.showModal();
    };
    document.body.replaceChildren(dialog);
    window.testState={study,interview,kit,turns,proposed,reviewed,goal};
    window.openProposal=()=>mount('Request code suggestions',createProposalEditor(turns,{
        goal,initial:interview.settings.get(proposed),onRequest(o){interview.settings.set(proposed,{...o,inputId:turns.id});},
        async onSave(o){
            interview.settings.set(proposed,{...o,inputId:turns.id});await kit.run(proposed,o);
            window.openReview();
        }
    }));
    window.openReview=()=>{
        const proposal=kit.artifact(proposed);
        const settings=interview.settings.get(reviewed);
        mount('Review suggested codes',createProposalReview(proposal,{
            initial:settings?.draftReview || settings,
            onDraft(draftReview){interview.settings.set(reviewed,{inputId:proposal.id,draftReview});},
            async onSave(o){
                interview.settings.set(reviewed,{...o,inputId:proposal.id});await kit.run(reviewed,o);
                dialog.close();
                document.body.append(renderFindings(study,{openEvidence(){},download(){}}));
            }
        }));
    };
    window.openProposal();
}"""

ARCHIVE = """async () => {
    const {study,interview,kit,proposed,reviewed,goal}=window.testState;
    const {createStudy}=await import('../study.js');
    const {approveGoal}=await import('../goal.js');
    const {zipSync,unzipSync}=await import('../vendor/fflate/browser.js');
    const check=(c,msg)=>{if (!c) throw new Error(msg);};
    study.question='What changes after signage improves?';
    approveGoal(study);
    const second=study.addInterview({name:'New interview',sources:[],copyFrom:interview.id});
    check(second.kit.nodes.filter(n=>['propose-codes','review-codes'].includes(n.skillId)).every(n=>!second.settings.has(n.id)),'a second interview copied suggestions or choices');
    study.activate(interview.id);
    const opened=createStudy(), blob=await study.serialize();await opened.load(blob);
    const r=opened.active, p=r.kit.artifact(proposed), c=r.kit.artifact(reviewed);
    check(p.value.goal.id===goal.id && p.value.goal.version===1 && p.value.producer==='Test agent 1','producer or original goal lost');
    check(r.settings.get(reviewed).decisions.length===4,'revision history lost');
    check(c.value.items.length===2 && c.value.items[1].body[0].value==='Wayfinding','accepted result lost');
    check(p.value.suggestions[2].label==='Direction','original response overwritten');
    const files=unzipSync(new Uint8Array(await blob.arrayBuffer()));
    for (const change of [
        node=>node.find(n=>n.id===proposed).output.value.suggestions[0].label='Changed after import',
        node=>node.find(n=>n.id===reviewed).output.value.items[0].body[0].value='Unsupported code',
        node=>node.find(n=>n.id===reviewed).output.provenance['prov:wasGeneratedBy']['schema:additionalProperty']
            .find(p=>p['schema:name']==='decisions')['schema:value'][0].suggestionId='foreign',
    ]) {
        const data=JSON.parse(new TextDecoder().decode(files['study.json']));change(data.interviews[0].nodes);
        const corrupt=zipSync({...files,'study.json':new TextEncoder().encode(JSON.stringify(data))},{level:0});
        let rejected=false;try {await opened.load(new Blob([corrupt]));} catch {rejected=true;}
        check(rejected && opened.active===r,'changed coding evidence replaced the active study');
    }
    opened.dispose();study.dispose();
}"""


def exercise(page):
    page.evaluate(SETUP)
    dialog=page.get_by_role("dialog")
    dialog.get_by_label("Coding focus (optional)").fill("Signs and landmarks")
    with page.expect_download() as job:
        dialog.get_by_role("button",name="Download agent request").click()
    request=json.loads(job.value.path().read_text())
    first,second=request["turns"]
    response={key:request[key] for key in ["protocol","requestId","sourceId"]}
    response.update(producer="Test agent 1",suggestions=[])
    for id_,turn,quote,label in [("s1",first,"looked","Orientation"),("s2",first,"up","Surprise"),("s3",second,"sign","Direction")]:
        start=turn["text"].index(quote)
        response["suggestions"].append({"id":id_,"sourceId":request["sourceId"],"turnIndex":turn["turnIndex"],
            "start":start,"end":start+len(quote),"exact":quote,"label":label})
    reply=dialog.get_by_label("Or paste response JSON")
    bad=json.dumps({**response,"sourceId":"urn:example:different-source"})
    reply.fill(bad)
    dialog.get_by_role("button",name="Import suggestions").click()
    expect(dialog.get_by_role("status")).to_contain_text("different request")
    assert reply.input_value()==bad
    dialog.get_by_label("Choose response file").set_input_files({"name":"response.json","mimeType":"application/json","buffer":json.dumps(response).encode()})
    dialog.get_by_role("button",name="Import suggestions").click()
    rows=dialog.locator(".coding-agent-row")
    expect(rows).to_have_count(3)
    dialog.get_by_role("button",name="Finish review").click()
    expect(dialog.get_by_role("status")).to_contain_text("every suggestion")
    rows.nth(0).get_by_role("button",name="Accept").press("Enter")
    rows.nth(1).get_by_role("button",name="Accept").press("Enter")
    page.evaluate("window.openReview()")
    expect(dialog.locator(".coding-review-count")).to_have_text("2 of 3 reviewed")
    rows.nth(1).get_by_role("button",name="Reject").press("Enter")
    rows.nth(2).get_by_role("button",name="Edit",exact=True).press("Enter")
    rows.nth(2).get_by_label("Edited code label").fill("Wayfinding")
    rows.nth(2).get_by_label("Edited memo").fill("The sign provided direction.")
    rows.nth(2).get_by_role("button",name="Keep edited code").click()
    dialog.get_by_text("Decision history",exact=True).click()
    expect(dialog.locator("details li")).to_have_count(4)
    dialog.get_by_role("button",name="Finish review").click()
    expect(page.locator(".finding-list li")).to_have_count(2)
    assert "Surprise" not in page.locator(".finding-list").inner_text()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.evaluate(ARCHIVE)


def exercise_board(page):
    panel = page.locator("dialog[open]")
    page.locator("#open-goal").click()
    panel.locator("textarea").first.fill("How do travellers find their train?")
    panel.get_by_role("button", name="Approve goal", exact=True).click()
    panel.get_by_role("button", name="Back to workbench").click()
    for method in ["propose-codes", "review-codes", "export-csv"]:
        page.locator(f'#shelf [data-skill="{method}"]').click()
        if method == "export-csv":
            choices = panel.locator("select").first
            upstream = next(name for name in choices.locator("option").all_text_contents()
                            if name.startswith("Review suggested codes"))
            choices.select_option(label=upstream)
        panel.get_by_role("button", name="Add to workbench").click()
    page.locator("#run").click()
    with page.expect_download() as job:
        panel.get_by_role("button", name="Download agent request").click()
    request = json.loads(job.value.path().read_text())
    turn = request["turns"][0]
    response = {key: request[key] for key in ["sourceId", "requestId", "protocol"]}
    response.update(
        producer="Workflow test fixture",
        suggestions=[{"id": "first", "sourceId": request["sourceId"], "turnIndex": turn["turnIndex"],
                      "start": 0, "end": len(turn["text"]), "exact": turn["text"], "label": "Finding a route"}],
    )
    panel.get_by_label("Or paste response JSON").fill(json.dumps(response))
    panel.get_by_role("button", name="Import suggestions").click()
    panel.get_by_role("button", name="Accept", exact=True).click()
    panel.get_by_role("button", name="Finish review").click()
    page.locator("#flow .block").filter(has_text="Export a table").click()
    with page.expect_download() as job:
        panel.get_by_role("button", name="Download coded-passages.csv").click()
    assert "Finding a route" in job.value.path().read_text()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")


def main():
    directory=Path(__file__).resolve().parents[1]/"site"
    with ThreadingHTTPServer(("127.0.0.1",0),partial(StaticSite,directory=str(directory))) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=which("chromium"))
            for width in (390,1280):
                page=browser.new_page(viewport={"width":width,"height":850})
                page.goto(f"http://127.0.0.1:{server.server_port}/studio/vocab/")
                exercise(page)
                if width == 390:
                    page.goto(f"http://127.0.0.1:{server.server_port}/studio/")
                    exercise_board(page)
                page.close()
            browser.close()
        server.shutdown()
    print("Agent request download and import, individual decisions, saved drafts, findings and archive integrity passed at 390px / 1280px.")


if __name__=="__main__":
    main()
