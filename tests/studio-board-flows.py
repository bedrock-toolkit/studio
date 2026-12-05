"""Five independent interview trees, live SVG wires, and keyboard/pointer connection edits."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import expect, sync_playwright


class StaticSite(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


SETUP = """async () => {
    const {createStudio,namespace}=await import('../engine.js');
    const {describeFlows,flowEdges,renderFlowFace,flowPorts,drawBoardEdges}=await import('../board-flows.js');
    const assert=(test,why)=>{if(!test)throw Error(why)};
    const {loadSample} = await import('../source.js');
    const [video] = await loadSample();
    const study={interviews:[]};
    for(let i=0;i<5;i++){
      const kit=createStudio();
      kit.addSource({id:'script',type:namespace+'InterviewTranscript',label:'Transcript '+i,value:{text:'What happened?'}});
      kit.add('questions',null,'questions'); // Insert the child before its parent.
      kit.add('turns','script','turns');kit.connect('questions','turns');
      kit.add('quotes','turns','quote');
      if(i===0)kit.addSource(video);
      kit.add('review',i===0?video.id:'script','review');
      kit.add('frames',null,'loose');
      study.interviews.push({id:'i'+i,name:'Interview '+(i+1),kit,settings:new Map(),reviews:new Map(),reviewFlags:new Map(),view:{}});
    }
    const entries=describeFlows(study), edges=flowEdges(study);
    assert(entries.length===35 && edges.length===20,'Missing interview trees or edges');
    const byKey=new Map(entries.map(e=>[e.key,e]));
    assert(byKey.size===entries.length,'Node IDs collided across interviews');
    for(let i=0;i<entries.length;i++)for(let j=i+1;j<entries.length;j++){
      const a=entries[i],b=entries[j];
      assert(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y,'Overlapping default cards');
    }
    for(const edge of edges){
      const a=byKey.get(edge.from),b=byKey.get(edge.to);
      assert(a.interview===b.interview && b.node.from===edge.inputId,'A wire crossed interviews or lost its source');
      assert(b.x-a.x-a.width>=64,'No room to inspect the wire');
      if(!a.node)assert(a.interview.kit.sources.has(edge.inputId),'Folder wire lost material identity');
    }
    const collections=entries.filter(e=>e.kind==="collection");
    assert(collections.length===5 && collections.every(e=>e.summary.results===0),"Invented or missing collection");
    for(const box of collections){
      const own=entries.filter(e=>e.interview===box.interview && e!==box);
      assert(own.every(e=>box.x>=e.x+e.width+64),"Collection is not at the output end of its interview");
    }
    assert(!edges.some(e=>e.to.endsWith(':loose')),'Invented wire to disconnected step');
    for(let i=1;i<5;i++){
      const prior=entries.filter(e=>e.interview===study.interviews[i-1]);
      const current=entries.filter(e=>e.interview===study.interviews[i]);
      assert(Math.max(...prior.map(e=>e.y+e.height))<Math.min(...current.map(e=>e.y)),'Interview lanes overlap');
    }

    document.body.replaceChildren();
    for(const name of ['studio.css','board.css','board-flows.css']){
      const link=document.createElement('link');link.rel='stylesheet';link.href='../'+name;document.head.append(link);
    }
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.id='board-edges';
    document.body.append(svg);
    const demo={interviews:[study.interviews[0]]};
    const cards=describeFlows(demo,{x:60,y:64});
    const owners=new Map(cards.map(e=>[e.key,e]));
    const actions=[];
    let pending;
    const methods=demo.interviews[0].kit;
    const draw=()=>drawBoardEdges(svg,cards,(owner,node)=>{
      actions.push('remove:'+node.id);owner.kit.connect(node.id,null);draw();
    });
    function chooseOutput(entry){pending=entry;actions.push('output:'+entry.key);}
    function chooseInput(entry){
      actions.push('input:'+entry.key);
      if(!pending)return;
      const source=pending.node?.id||[...pending.interview.kit.sources.keys()].find(id=>methods.canConnect(entry.node.id,id));
      methods.connect(entry.node.id,source);pending=null;draw();
    }
    for(const entry of cards){
      const card=document.createElement('div');card.className='board-item';card.dataset.key=entry.key;
      Object.assign(card.style,{left:entry.x+'px',top:entry.y+'px',width:entry.width+'px',height:entry.height+'px'});
      const face=document.createElement('button');face.className='board-face';face.append(renderFlowFace(entry));
      card.append(face,flowPorts(entry,{chooseInput,chooseOutput}));document.body.append(card);
    }
    draw();
    window.flowTest={actions,reroute(){
      const entry=owners.get('method:i0:questions');entry.x=-380;entry.y=-220;
      draw();
      const p=svg.querySelector('[data-to="method:i0:questions"] .flow-wire').getBBox();
      assert(p.x<0&&p.y<0,'Negative or backward edges were clipped');
    }};
}"""


def main():
    site = Path(__file__).resolve().parents[1] / "site"
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(StaticSite, directory=site)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=which("chromium"))
                page = browser.new_page(viewport={"width":1200,"height":920})
                page.goto(f"http://127.0.0.1:{server.server_port}/studio/samples/")
                page.evaluate(SETUP)
                output = page.locator('[data-key="method:i0:turns"] [data-flow-port="output"]')
                input_port = page.locator('[data-key="method:i0:questions"] [data-flow-port="input"]')
                wire = page.locator('[data-to="method:i0:questions"]')
                expect(page.locator(".flow-edge")).to_have_count(4)
                trails = page.locator(".collection-trail")
                expect(trails).to_have_count(3)  # turns, questions and quotes. The viewer produces no artifact.
                expect(trails.locator('[tabindex], [role="button"], .flow-disconnect')).to_have_count(0)
                expect(page.locator('.collection-trail[data-from="method:i0:loose"]')).to_have_count(0)
                labels = page.locator('.flow-wire-label[visibility="visible"] text')
                assert sorted(labels.all_text_contents()) == ["Transcript", "Video"]
                expect(page.locator('[data-to="method:i0:review"] .flow-wire-hit title')).to_have_text(
                    "station-interview.webm → Review interview")
                sample_wire = page.locator('[data-to="method:i0:turns"]')
                sample_wire.get_by_role("button").focus()
                expect(sample_wire.locator(".flow-wire-label")).to_have_css("opacity","0")
                sample_wire.get_by_role("button").evaluate("b=>b.blur()")
                expect(sample_wire.locator(".flow-wire-label")).to_have_css("opacity","1")
                # A horizontal SVG path has zero geometric height. Click inside
                # its actual hit stroke, away from the midpoint remove button.
                x, y = wire.locator(".flow-wire-hit").evaluate("""p => {
                    const point = p.getPointAtLength(p.getTotalLength() * .76).matrixTransform(p.getScreenCTM());
                    return [point.x, point.y];
                }""")
                page.mouse.click(x, y)
                expect(wire.get_by_role("button")).to_be_focused()
                page.keyboard.press("Enter")
                expect(wire).to_have_count(0)
                output.focus()
                page.keyboard.press("Space")
                input_port.focus()
                page.keyboard.press("Enter")
                expect(wire).to_have_count(1)
                wire.get_by_role("button").focus()
                page.keyboard.press("Space")
                source_box, target_box = output.bounding_box(), input_port.bounding_box()
                page.mouse.move(source_box["x"]+source_box["width"]/2,source_box["y"]+source_box["height"]/2)
                page.mouse.down()
                page.mouse.move(target_box["x"]+target_box["width"]/2,target_box["y"]+target_box["height"]/2,steps=6)
                expect(page.locator(".flow-drag-line")).to_be_visible()
                page.mouse.up()
                expect(wire).to_have_count(1)
                expect(page.locator(".flow-drag-line")).to_have_count(0)
                assert page.evaluate("flowTest.actions") == [
                    "remove:questions", "output:method:i0:turns", "input:method:i0:questions",
                    "remove:questions", "output:method:i0:turns", "input:method:i0:questions"]
                page.evaluate("flowTest.reroute()")
                print(f"Chromium {browser.version}: verified five interview lanes, late parents, branching, loose nodes, negative world coordinates, wire selection, drag and keyboard connection edits.")
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
