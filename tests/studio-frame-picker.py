"""Drive local video, real YIN pitch and timed words through the manual still picker."""
import base64
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


SETUP = """async raw => {
 const {createFramePicker}=await import('../frame-picker.js');
 const {createStudy}=await import('../study.js');
 const {loadFile,fromText}=await import('../source.js');
 const {createWorkspaceWindow}=await import('../workspace-bricks.js');
 for(const name of ['studio','views','desk','frame-picker']){
    const css=document.createElement('link'); css.rel='stylesheet';css.href='../'+name+'.css';document.head.append(css);
 }
 const clip=new File([Uint8Array.from(atob(raw),c=>c.charCodeAt(0))],'field.mp4',{type:'video/mp4'});
 async function transcript(name,words){
   return loadFile(new File(['WEBVTT\\n\\n00:00:01.100 --> 00:00:01.700\\n<v Jo>'+words+'</v>\\n'],name,{type:'text/vtt'}));
 }
 const study=createStudy();
 const interview=study.addInterview({name:'Test',starter:false,sources:[await loadFile(clip),await transcript('first.vtt','Blue scene')]});
 const {kit}=interview;
 study.linkRecording(interview.id,'transcript','video');
 const [video2,text2]=study.addMaterial([await loadFile(clip),await transcript('other.vtt','Other recording')],{starter:false});
 study.linkRecording(interview.id,text2.id,video2.id);
 study.addMaterial([fromText('Unpaired words')],{starter:false});
 const audio=kit.add('audio','video');await kit.run(audio);
 const pitch=kit.add('yin',audio);const measured=await kit.run(pitch);
 const old=measured.id;
 const desk=createWorkspaceWindow();
 window.test={interview,desk,old,pitch,videoId:kit.sources.get('video').provenance['@id'],wordsId:kit.sources.get('transcript').provenance['@id'],video2:video2.provenance['@id'],result:null, fail:false};
 window.openPicker=(initial)=>{
   const panel=createFramePicker({interview,initial,lockRecording:Boolean(initial),
     onSave:async payload=>{if(test.fail)throw Error('Storage unavailable');test.result=payload;}});
   desk.open('Choose frames',panel);
 };
 window.openPicker();
}"""


def exercise(page, media):
    page.evaluate(SETUP, base64.b64encode(media).decode())
    panel=page.locator("studio-frame-picker")
    picker=panel.get_by_label("Recording",exact=True)
    words=panel.get_by_role("button",name="0:01.1 · Jo Blue scene")
    keep=panel.get_by_role("button",name="Keep this frame",exact=True)
    expect(words).to_be_visible()
    assert not panel.get_by_text("Other recording",exact=True).count()
    words.click()
    expect(keep).to_be_enabled()
    keep.click()
    expect(panel.locator(".fp-contact-sheet img")).to_have_count(1)
    # This second video has a transcript with different words and no pitch result.
    picker.select_option(label="field.mp4 (2)")
    expect(panel.get_by_text("Other recording",exact=True)).to_be_visible()
    expect(panel.get_by_text("Run a pitch brick",exact=False)).to_be_visible()
    expect(panel.locator(".fp-contact-sheet img")).to_have_count(0)
    expect(keep).to_be_enabled()
    keep.click()
    expect(panel.locator(".fp-contact-sheet img")).to_have_count(1)
    picker.select_option(label="field.mp4 (1)")
    expect(panel.locator(".fp-contact-sheet img")).to_have_count(1)
    pitch=panel.get_by_role("slider",name="Seek in the recording using voice pitch")
    pitch.focus()
    pitch.press("Home")
    pitch.press("ArrowRight")
    expect(keep).to_be_enabled()
    keep.click()
    expect(panel.locator(".fp-contact-sheet img")).to_have_count(2)
    name=panel.get_by_label("Set name",exact=True)
    name.fill("Platform signs")
    save=panel.get_by_role("button",name="Save frames",exact=True)
    page.evaluate("test.fail=true")
    save.click()
    expect(panel.get_by_text("Storage unavailable")).to_be_visible()
    assert name.input_value()=="Platform signs"
    page.evaluate("test.fail=false")
    save.click()
    expect(panel.get_by_text("Saved “Platform signs”." )).to_be_visible()
    result=page.evaluate("""async () => {
      const r=test.result;
      const colors=await Promise.all(r.frames.map(async f=>{
        const i=new Image();i.src=f.url;await i.decode();
        const c=document.createElement('canvas');c.width=i.width;c.height=i.height;
        const x=c.getContext('2d');x.drawImage(i,0,0);
        return {size:[i.width,i.height],color:[...x.getImageData(10,10,1,1).data],time:f.time,
          requested:f.requestedTime,basis:f.timeBasis,ids:f.usedIds};
      }));
      return {right:r.recordingId===test.videoId && r.usedIds.length===2 &&
        r.usedIds.includes(test.wordsId) && r.usedIds.includes(test.old),colors};
    }""")
    assert result["right"], result
    red, blue=result["colors"]
    assert red["color"][0]>240 and red["color"][2]<15, red
    assert blue["color"][2]>240 and blue["color"][0]<15 and blue["size"]==[128,80], blue
    assert 1.0<=blue["time"]<1.2 and abs(blue["requested"]-1.1)<.01, blue
    assert blue["basis"] in ("presentation","playback") and len(blue["ids"])==1
    # A new pitch result replaces the current one. Reopening must keep the actual
    # older version alongside the captured images and remove its citation with its frame.
    page.evaluate("""async () => {await test.interview.kit.run(test.pitch);openPicker(test.result);}""")
    expect(save).to_be_disabled()
    name.fill("New name")
    expect(save).to_be_enabled()
    name.fill("Platform signs")
    expect(save).to_be_disabled()
    assert not panel.get_by_label("Recording",exact=True).count()
    assert panel.get_by_label("Pitch source").input_value()==page.evaluate("test.old")
    expect(panel.locator(".fp-contact-sheet img")).to_have_count(2)
    panel.get_by_role("button",name="Remove frame",exact=False).first.click()
    save.click()
    assert page.evaluate("test.result.usedIds.length===1 && test.result.usedIds[0]===test.wordsId")
    assert panel.evaluate("e=>e.closest('dialog').scrollWidth<=e.closest('dialog').clientWidth+1")
    assert panel.locator("button:visible,select:visible,input:visible").evaluate_all(
        "rows=>rows.every(e=>e.getBoundingClientRect().width>=44 && e.getBoundingClientRect().height>=44)")
    # A browser without decoded-frame notifications can still keep the displayed
    # picture. Its timestamp is explicitly the playhead time.
    page.evaluate("""async () => {
      Object.defineProperty(HTMLVideoElement.prototype,'requestVideoFrameCallback',{configurable:true,value:undefined});
      const {createFramePicker}=await import('../frame-picker.js');
      const {createStudy}=await import('../study.js');
      const single=createStudy().addInterview({sources:[test.interview.kit.sources.get('video')],starter:false});
      test.desk.open('Choose frames',createFramePicker({interview:single,onSave:p=>{test.fallback=p;}}));
    }""")
    expect(panel.get_by_text("Link a timed transcript",exact=False)).to_be_visible()
    expect(panel.get_by_text("Run a pitch brick",exact=False)).to_be_visible()
    expect(keep).to_be_enabled()
    panel.locator("video").evaluate("v=>v.currentTime=1.3")
    expect(keep).to_be_enabled()
    keep.click()
    save.click()
    assert page.evaluate("test.fallback.frames.length===1 && test.fallback.frames[0].timeBasis==='playback' && !test.fallback.usedIds.length")


def pitch_changes(page):
    # Explicit fixture with two qualifying intervals, an unvoiced boundary, a
    # missing-time boundary and a gradual change below the shortcut threshold.
    page.evaluate("""() => {
      const track=test.interview.kit.artifact(test.pitch);
      test.fixturePitch=track.id;
      track.value={stepSeconds:.04,points:[
        [0,100],[.04,100*2**(3/12)],[.08,125],[.12,null],
        [.16,65],[.20,66],[.52,200],[.56,100],[.60,null],[.64,400]
      ].map(([time,hz])=>({time,hz}))};
      openPicker();
    }""")
    panel=page.locator("studio-frame-picker")
    next_change=panel.get_by_role("button",name="Next pitch change",exact=True)
    expect(next_change).to_have_accessible_description(
        "A rise or fall of at least 3 semitones between consecutive voiced readings. Readings more than one and a half sampling intervals apart are skipped. After the last change, return to the first.")
    for time, direction in [(.04,"rose"),(.56,"fell"),(.04,"rose")]:
        next_change.press("Enter")
        expect(panel.locator(".fp-message")).to_contain_text("Pitch "+direction)
        assert abs(panel.locator("video").evaluate("v=>v.currentTime")-time)<.001
        assert panel.locator(".fp-contact-sheet img").count()==0
    expect(panel.locator(".fp-message")).to_contain_text("Back to the first change")
    panel.get_by_role("button",name="Keep this frame",exact=True).click()
    panel.get_by_role("button",name="Save frames",exact=True).click()
    assert page.evaluate("test.result.usedIds.length===1 && test.result.usedIds[0]===test.fixturePitch && test.result.frames[0].requestedTime===.04")
    assert panel.evaluate("e=>e.closest('dialog').scrollWidth<=e.closest('dialog').clientWidth+1")
    assert next_change.bounding_box()["height"]>=44
    # With no cadence or no qualifying movement the generic pitch scrubber
    # remains and the shortcut contributes no control or explanation.
    for change in ["delete track.value.stepSeconds", "track.value={stepSeconds:.04,points:[{time:0,hz:120},{time:.04,hz:121}]}"]:
        page.evaluate("() => {const track=test.interview.kit.artifact(test.pitch);"+change+";openPicker();}")
        expect(next_change).to_have_count(0)
        expect(panel.get_by_role("slider",name="Seek in the recording using voice pitch")).to_be_visible()



def main():
    site=Path(__file__).resolve().parents[1]/"site"
    with TemporaryDirectory() as temp, ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=str(site))) as server:
        clip=Path(temp)/"two-colours.mp4"
        subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i","color=red:s=128x80:r=10:d=1",
            "-f","lavfi","-i","color=blue:s=128x80:r=10:d=1","-f","lavfi","-i","sine=frequency=220:duration=2",
            "-filter_complex","[0:v][1:v]concat=n=2:v=1:a=0[v]","-map","[v]","-map","2:a",
            "-c:v","libx264","-pix_fmt","yuv420p","-c:a","aac","-movflags","+faststart",str(clip)],check=True)
        Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=which("chromium"))
            for width in [390,1280]:
                page=browser.new_page(viewport={"width":width,"height":870})
                page.goto(f"http://127.0.0.1:{server.server_port}/studio/skills/")
                exercise(page,clip.read_bytes())
                pitch_changes(page)
                page.close()
            browser.close()
        server.shutdown()
    print("Selected real H.264 frames using words and pitch; verified pixels, provenance, editing, measured pitch-change navigation and gap handling at 390 / 1280 px.")


if __name__=="__main__":
    main()
