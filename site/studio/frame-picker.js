import { interviewArtifacts } from "./layers-ui.js";
import { sourceChoiceLabel } from "./board-materials.js";
import { groupForReview, renderArtifact } from "./views.js";

const maxFrames = 24;
const maxEncodedSize = 12 * 1024 * 1024;
const typeOf = (entry) => entry.artifact.type.split("#").at(-1);
function timeText(seconds) {
  const ms = Math.round(seconds * 1000);
  return Math.floor(ms / 60000) + ":" + ((ms % 60000) / 1000).toFixed(3).padStart(6, "0");
}

function el(tag, cls, text) {
  const element = document.createElement(tag);
  if (cls) element.className = cls;
  if (text) element.textContent = text;
  return element;
}
function button(label, fn, cls = "fp-action") {
  const b = el("button", cls, label);
  b.type = "button";
  b.onclick = fn;
  return b;
}
function selectField(label, entries, value, nameFor, change) {
  const field = el("label", "fp-select", label),
    select = el("select");
  select.setAttribute("aria-label", label);
  for (const entry of entries) select.add(new Option(nameFor(entry), entry.canonical));
  select.value = value;
  select.onchange = () => change(select.value);
  field.append(select);
  return field;
}

function measuredTime(points, time) {
  if (!points.length) return time;
  let lo = 0,
    hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].time < time) lo = mid + 1;
    else hi = mid;
  }
  const prev = points[Math.max(0, lo - 1)],
    next = points[lo];
  return Math.abs(prev.time - time) < Math.abs(next.time - time) ? prev.time : next.time;
}

function pitchChanges({ points, stepSeconds }, duration) {
  // A reported cadence distinguishes adjacent observations from missing frames.
  if (!Number.isFinite(stepSeconds) || stepSeconds <= 0) return [];
  const minRatio = 2 ** (3 / 12);
  const changes = [];
  for (let i = 1; i < points.length; i++) {
    const before = points[i - 1],
      after = points[i];
    const elapsed = after.time - before.time;
    if (
      !(before.hz > 0 && after.hz > 0) ||
      elapsed <= 0 ||
      elapsed > 1.5 * stepSeconds ||
      after.time > duration
    )
      continue;
    if (Math.max(before.hz, after.hz) / Math.min(before.hz, after.hz) >= minRatio)
      changes.push({ time: after.time, from: before.hz, to: after.hz });
  }
  return changes;
}

// Removal from the workspace also cancels pending frame notifications, including
// when another viewer replaces this one without a dialog close event.
class FramePicker extends HTMLElement {
  disconnectedCallback() {
    this.release?.();
  }
}
if (!customElements.get("studio-frame-picker"))
  customElements.define("studio-frame-picker", FramePicker);

export function createFramePicker({
  interview,
  recordingId,
  lockRecording = false,
  initial,
  onSave,
}) {
  const panel = el("studio-frame-picker", "frame-picker");
  const entries = interviewArtifacts(interview);
  const recordings = entries.filter((e) => typeOf(e) === "InterviewVideo" && e.kind === "file");
  const wanted = initial?.recordingId || recordingId;
  let recording = recordings.find((e) => e.id === wanted || e.canonical === wanted);
  if (!wanted) recording = recordings[0];
  if (!recording) {
    panel.append(
      el(
        "p",
        "fp-empty",
        wanted
          ? "This recording is unavailable. Reopen its interview folder to check the file."
          : "Add a video to this interview to choose frames.",
      ),
    );
    return panel;
  }
  const grouped = groupForReview(entries.map((e) => e.artifact));
  const drafts = new Map();
  if (initial)
    drafts.set(recording.canonical, {
      name: initial.name || "",
      frames: [...(initial.frames || [])],
      usedIds: initial.usedIds || [],
      time: initial.frames?.[0]?.requestedTime ?? initial.frames?.[0]?.time ?? 0,
    });
  let current,
    activeVideo,
    cancel = () => {},
    saving = false;
  const header = el("div", "fp-head");
  const body = el("div", "fp-body");
  const sheet = el("section", "fp-sheet");
  const message = el("p", "fp-message");
  message.setAttribute("role", "status");
  function report(text, error = false) {
    message.textContent = text;
    message.dataset.error = String(error);
  }
  function nameOf(entry) {
    return sourceChoiceLabel(interview, entry.artifact);
  }
  if (recordings.length > 1 && !lockRecording)
    header.append(
      selectField("Recording", recordings, recording.canonical, nameOf, (id) => {
        if (saving) return;
        recording = recordings.find((e) => e.canonical === id);
        drawRecording();
      }),
    );
  else header.append(el("p", "fp-file", nameOf(recording)));
  panel.append(header, body, message);
  panel.release = () => cancel();

  function drawSheet() {
    sheet.replaceChildren();
    const count = current.frames.length,
      heading = el("h3", "", "Kept frames" + (count ? " (" + count + ")" : ""));
    heading.tabIndex = -1;
    sheet.append(heading);
    if (!count) {
      sheet.append(el("p", "fp-empty", "Pause on a moment you want to keep."));
      return;
    }
    const list = el("ul", "fp-contact-sheet");
    for (const frame of current.frames) {
      const item = el("li"),
        img = el("img");
      img.src = frame.url;
      img.alt = "Still at " + timeText(frame.time);
      const when = button(
        timeText(frame.time),
        () => activeVideo.seek(frame.requestedTime ?? frame.time, null),
        "fp-jump",
      );
      when.setAttribute("aria-label", "Show frame at " + timeText(frame.time));
      when.title =
        frame.timeBasis === "presentation"
          ? "Decoded frame time: " + timeText(frame.time)
          : "Playback position: " + timeText(frame.time);
      const remove = button(
        "×",
        () => {
          const index = current.frames.indexOf(frame);
          current.frames.splice(index, 1);
          drawSheet();
          activeVideo.update();
          const remaining = sheet.querySelectorAll(".fp-remove");
          (
            remaining[Math.min(index, remaining.length - 1)] || body.querySelector(".fp-keep")
          ).focus();
          report("Frame removed.");
        },
        "fp-remove",
      );
      remove.setAttribute("aria-label", "Remove frame at " + timeText(frame.time));
      item.append(img, when, remove);
      list.append(item);
    }
    const form = el("form", "fp-save");
    const label = el("label", "", "Set name"),
      name = el("input");
    name.type = "text";
    name.maxLength = 100;
    name.required = true;
    name.value = current.name;
    label.append(name);
    const save = el("button", "fp-action fp-save-button", "Save frames");
    save.type = "submit";
    const originalFrames =
      initial &&
      recording.canonical === initial.recordingId &&
      initial.frames.length === current.frames.length &&
      current.frames.every((frame, index) => {
        const original = initial.frames[index];
        return (
          frame === original ||
          (frame.time === original.time &&
            frame.url === original.url &&
            frame.requestedTime === original.requestedTime &&
            frame.timeBasis === original.timeBasis &&
            JSON.stringify(frame.usedIds || []) === JSON.stringify(original.usedIds || []))
        );
      });
    function updateSave() {
      const unchanged = originalFrames && name.value.trim() === initial.name;
      save.disabled = saving || unchanged;
      save.title = unchanged ? "No changes to save" : "";
    }
    name.oninput = () => {
      current.name = name.value;
      updateSave();
    };
    updateSave();
    form.append(label, save);
    sheet.append(form, list);
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (save.disabled || !panel.isConnected) return;
      if (!name.value.trim()) {
        report("Give these frames a name.", true);
        name.focus();
        return;
      }
      const usedIds = new Set();
      for (const frame of current.frames) {
        for (const id of frame.usedIds || current.usedIds) usedIds.add(id);
      }
      saving = true;
      panel.setAttribute("aria-busy", "true");
      const controls = panel.querySelectorAll("button,input,select");
      const enabled = [...controls].filter((control) => !control.disabled);
      enabled.forEach((control) => {
        control.disabled = true;
      });
      try {
        await onSave({
          name: name.value.trim(),
          recordingId: recording.canonical,
          frames: current.frames.map((frame) => ({ ...frame })),
          usedIds: [...usedIds],
        });
        if (panel.isConnected) report("Saved “" + name.value.trim() + "”.");
      } catch (error) {
        if (panel.isConnected)
          report(error.message || "The frames could not be saved. Try again.", true);
      } finally {
        saving = false;
        panel.removeAttribute("aria-busy");
        enabled.forEach((control) => {
          control.disabled = false;
        });
        if (panel.isConnected) {
          activeVideo.update();
          updateSave();
        }
      }
    };
  }

  function drawRecording() {
    cancel();
    body.replaceChildren();
    report("");
    current = drafts.get(recording.canonical) || {
      name: "Selected frames",
      frames: [],
      usedIds: [],
      time: 0,
    };
    drafts.set(recording.canonical, current);
    const draft = current;
    const controller = new AbortController();
    const signal = controller.signal;
    let presented = null,
      callback = null,
      chosenAid = null,
      pendingTime = draft.time || null;
    const clockWatch = new Map();
    const stage = el("div", "fp-stage"),
      aides = el("aside", "fp-aides");
    aides.setAttribute("aria-label", "Find a moment");
    const recordingView = renderArtifact(recording.artifact, { hideHeading: true });
    const video = recordingView.querySelector("video");
    if (!video) {
      body.append(recordingView);
      sheet.replaceChildren();
      return;
    }
    const readout = el("output", "fp-time");
    readout.setAttribute("aria-label", "Playhead time");
    readout.setAttribute("aria-live", "off");
    const keep = button("Keep this frame", capture, "fp-action fp-keep");
    const strip = el("div", "fp-transport");
    const jump = button("", () => sheet.querySelector("h3").focus(), "fp-kept-link");
    strip.append(readout, jump, keep);
    stage.append(recordingView, strip);
    const workspace = el("div", "fp-work");
    workspace.append(stage, sheet);
    body.append(workspace, aides);
    function ready() {
      return (
        panel.isConnected &&
        !signal.aborted &&
        !video.error &&
        !video.seeking &&
        video.readyState >= 2 &&
        video.videoWidth > 0
      );
    }
    function update() {
      readout.textContent = timeText(Number.isFinite(video.currentTime) ? video.currentTime : 0);
      keep.disabled = saving || !ready() || draft.frames.length >= maxFrames;
      if (jump.dataset.count !== String(draft.frames.length)) {
        jump.dataset.count = String(draft.frames.length);
        jump.hidden = !draft.frames.length;
        jump.textContent = draft.frames.length + " kept";
        jump.setAttribute("aria-label", "View kept frames (" + draft.frames.length + ")");
      }
      if (video.readyState >= 1 && pendingTime == null) draft.time = video.currentTime;
      for (const watch of clockWatch.values()) watch(video.currentTime || 0);
    }
    function seek(time, aid) {
      if (signal.aborted || saving || !Number.isFinite(time)) return;
      if (time < 0 || time > recording.artifact.value.duration) {
        report("That timestamp falls outside this video. Choose another moment.", true);
        return;
      }
      chosenAid = aid ? { id: aid, time } : null;
      video.pause();
      if (video.readyState < 1) {
        pendingTime = time;
        return;
      }
      pendingTime = null;
      if (Math.abs(video.currentTime - time) > 0.0001) {
        presented = null;
        keep.disabled = true;
        video.currentTime = time;
      }
      update();
    }
    function trackFrame() {
      if (typeof video.requestVideoFrameCallback !== "function" || signal.aborted) return;
      callback = video.requestVideoFrameCallback((_, metadata) => {
        if (signal.aborted) return;
        if (!video.seeking && Number.isFinite(metadata.mediaTime)) presented = metadata.mediaTime;
        trackFrame();
      });
    }
    function capture() {
      if (saving || !ready() || draft.frames.length >= maxFrames) return;
      try {
        video.pause();
        const playback = video.currentTime;
        const frameTime = presented ?? playback;
        if (draft.frames.some((f) => Math.abs(f.time - frameTime) < 0.00001)) {
          report("You already kept this frame.");
          return;
        }
        const scale = Math.min(1, 960 / video.videoWidth, 540 / video.videoHeight);
        const canvas = el("canvas");
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const context = canvas.getContext("2d", { alpha: false });
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const url = canvas.toDataURL("image/png");
        if (!url.startsWith("data:image/png;base64,"))
          throw Error("The browser could not capture this frame.");
        if (
          draft.frames.reduce((bytes, f) => bytes + f.url.length, 0) + url.length >
          maxEncodedSize
        )
          throw Error(
            "This set is full. Remove a frame or save these before starting another set.",
          );
        const usedIds =
          chosenAid && Math.abs(chosenAid.time - playback) < 0.002 ? [chosenAid.id] : [];
        draft.frames.push({
          time: frameTime,
          requestedTime: playback,
          timeBasis: presented == null ? "playback" : "presentation",
          url,
          usedIds,
        });
        draft.frames.sort((a, b) => a.time - b.time);
        drawSheet();
        update();
        report(
          draft.frames.length === maxFrames
            ? "24 frames kept. Save this set or remove a frame."
            : "Frame kept at " + timeText(frameTime) + ".",
        );
      } catch (error) {
        report(error.message || "This frame could not be captured. Try another moment.", true);
      }
    }
    activeVideo = { seek, update };
    trackFrame();
    cancel = () => {
      controller.abort();
      if (callback != null) video.cancelVideoFrameCallback(callback);
      video.pause();
    };
    for (const event of ["pointerdown", "keydown", "play"])
      video.addEventListener(
        event,
        () => {
          chosenAid = null;
        },
        { signal },
      );
    video.addEventListener(
      "seeking",
      () => {
        presented = null;
        update();
      },
      { signal },
    );
    video.addEventListener(
      "loadedmetadata",
      () => {
        if (pendingTime != null) seek(pendingTime, chosenAid?.id);
        update();
      },
      { signal },
    );
    for (const event of ["loadeddata", "canplay", "timeupdate", "seeked", "pause", "error"])
      video.addEventListener(event, update, { signal });
    const group = grouped.find((g) => g.source === recording.artifact);
    const available = new Set(group?.artifacts || []);
    const related = entries.filter(
      (e) => available.has(e.artifact) && (!e.earlier || current.usedIds.includes(e.canonical)),
    );
    function addAid(label, matches, empty) {
      const area = el("section", "fp-aid");
      const heading = el("h3", "", label);
      area.append(heading);
      if (!matches.length) {
        area.append(el("p", "fp-empty", empty));
        aides.append(area);
        return;
      }
      const holder = el("div", "fp-aid-content");
      const named = (e) =>
        (e.kind === "file" ? nameOf(e) : e.method.label) +
        (e.earlier
          ? e.kind === "file"
            ? " · earlier file"
            : " · earlier version " + e.version
          : "");
      function show(id) {
        const entry = matches.find((e) => e.canonical === id);
        clockWatch.delete(label);
        const clock = {
          duration: recording.artifact.value.duration,
          get time() {
            return video.currentTime || 0;
          },
          seek: (t) =>
            seek(
              label === "Pitch" ? measuredTime(entry.artifact.value.points, t) : t,
              entry.canonical,
            ),
          watch: (fn) => {
            clockWatch.set(label, fn);
            fn(video.currentTime || 0);
          },
        };
        holder.replaceChildren(renderArtifact(entry.artifact, { clock, hideHeading: true }));
        if (label === "Pitch") {
          const changes = pitchChanges(entry.artifact.value, clock.duration);
          if (!changes.length) return;
          const guide = el("div", "fp-change-guide");
          const hint = el(
            "p",
            "fp-change-rule",
            "A rise or fall of at least 3 semitones between consecutive voiced readings.",
          );
          const extra = el(
            "span",
            "fp-sr",
            " Readings more than one and a half sampling intervals apart are skipped. After the last change, return to the first.",
          );
          hint.append(extra);
          hint.id = "pitch-change-" + crypto.randomUUID();
          let lastTime;
          const next = button(
            "Next pitch change",
            () => {
              const at =
                chosenAid?.id === entry.canonical && chosenAid.time === lastTime
                  ? lastTime
                  : (pendingTime ?? video.currentTime);
              const candidate = changes.find((change) => change.time > at + 0.000001);
              const change = candidate || changes[0];
              lastTime = change.time;
              seek(change.time, entry.canonical);
              const direction = change.to > change.from ? "rose" : "fell";
              report(
                (candidate ? "" : "Back to the first change. ") +
                  "Pitch " +
                  direction +
                  " from " +
                  change.from.toFixed(1) +
                  " to " +
                  change.to.toFixed(1) +
                  " Hz at " +
                  timeText(change.time) +
                  ".",
              );
            },
            "fp-change",
          );
          next.setAttribute("aria-describedby", hint.id);
          guide.append(next, hint);
          holder.append(guide);
        }
      }
      const selected =
        matches.find((e) => current.usedIds.includes(e.canonical)) ||
        matches.find((e) => !e.earlier) ||
        matches[0];
      if (matches.length > 1)
        area.append(selectField(label + " source", matches, selected.canonical, named, show));
      area.append(holder);
      show(selected.canonical);
      aides.append(area);
    }
    addAid(
      "Transcript",
      related.filter((e) => ["InterviewTranscript", "SpeakerTurns"].includes(typeOf(e))),
      "Link a timed transcript to this video to jump to a line.",
    );
    addAid(
      "Pitch",
      related.filter((e) => typeOf(e) === "PitchTrack"),
      "Run a pitch brick on this recording to see its measurements.",
    );
    drawSheet();
    update();
  }
  drawRecording();
  return panel;
}
