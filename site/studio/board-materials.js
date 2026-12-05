import { catalog, namespace } from "./engine.js";
import { artifactAncestry, interviewArtifacts } from "./layers-ui.js";
import {
  downloadSupportingFile,
  fromText,
  revisedTranscript,
  isRecordingFile,
  loadFile,
  releaseSource,
  supportingFile,
} from "./source.js";

const image = /\.(?:png|jpe?g|gif|webp|bmp|avif|heic|heif|tiff?|svg)$/i;
const raster = /\.(?:png|jpe?g|gif|webp|bmp|avif)$/i;
const rasterMime = /^image\/(?:png|jpeg|gif|webp|bmp|avif)$/i;
const extension = (name) => (name.match(/\.([a-z0-9]+)$/i)?.[1] || "").toUpperCase();
const kindOf = (source) => source.type.slice(namespace.length);

export const folderSourceId = (interview) => "folder:" + interview.id;
export function isImageFile(file) {
  return /^image\//i.test(file.type) || image.test(file.name);
}

async function readFiles(files, signal) {
  const sources = [];
  let current;
  try {
    for (const file of files) {
      current = file;
      signal?.throwIfAborted();
      if (!(file instanceof Blob) || !file.name) throw Error("Choose a file from your device.");
      const ext = extension(file.name);
      const transcript =
        ext === "TXT" ||
        ext === "VTT" ||
        file.type === "text/vtt" ||
        (!ext && file.type === "text/plain");
      sources.push(
        transcript || isRecordingFile(file)
          ? await loadFile(file, { signal })
          : supportingFile(file),
      );
    }
    if (!sources.length) throw Error("Choose at least one file.");
    return sources;
  } catch (error) {
    sources.forEach(releaseSource);
    if (signal?.aborted) throw error;
    throw Error((current?.name ? current.name + " — " : "") + error.message);
  }
}

// Resolve the destination captured at the start of the gesture, even if a
// different folder becomes active while the browser is reading a long clip.
async function receive(study, files, options) {
  const { interview, name, signal } = options;
  const epoch = study.epoch;
  const sources = await readFiles([...files], signal);
  try {
    signal?.throwIfAborted();
    if (study.epoch !== epoch || (interview && !study.interviews.includes(interview)))
      throw Error("The study changed while opening these files. Choose a folder and try again.");
    return interview
      ? study.addMaterial(sources, { interviewId: interview.id, starter: false })
      : study.addInterview({ name, sources, starter: false });
  } catch (error) {
    sources.forEach(releaseSource);
    throw error;
  }
}
export function addInterviewFiles(study, files, { name, signal } = {}) {
  const items = [...files];
  const suggested = items[0]?.name.replace(/\.[^.]+$/, "");
  return receive(study, items, { name: name || suggested || "Interview", signal });
}

function intake({ study, interview, busy = () => false, onStatus = () => {}, onAdded = () => {} }) {
  let reading = false;
  return async (files) => {
    if (busy() || reading) {
      onStatus(
        reading ? "These files are still opening." : "Finish or stop the run before adding files.",
        "error",
      );
      return false;
    }
    reading = true;
    try {
      onStatus("Opening files…", "working");
      const sources = await receive(study, files, { interview });
      onAdded(sources);
      onStatus(
        sources.length === 1 ? sources[0].label + " added." : sources.length + " files added.",
        "ok",
      );
      return true;
    } catch (error) {
      onStatus(error.message || "These files could not be opened. Try again.", "error");
      return false;
    } finally {
      reading = false;
    }
  };
}

function dropFiles(element, add) {
  const over = (e) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
    element.classList.add("file-over");
  };
  const leave = (e) => {
    if (!element.contains(e.relatedTarget)) element.classList.remove("file-over");
  };
  const drop = (e) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    element.classList.remove("file-over");
    add([...e.dataTransfer.files]);
  };
  element.addEventListener("dragover", over);
  element.addEventListener("dragleave", leave);
  element.addEventListener("drop", drop);
  return () => {
    element.removeEventListener("dragover", over);
    element.removeEventListener("dragleave", leave);
    element.removeEventListener("drop", drop);
  };
}
export function attachMaterialDrop(element, options) {
  element.dataset.materialDrop = "folder";
  return dropFiles(element, intake(options));
}

function make(tag, cls, text) {
  const element = document.createElement(tag);
  if (cls) element.className = cls;
  if (text) element.textContent = text;
  return element;
}
function action(text, fn, label) {
  const button = make("button", "material-action", text);
  button.type = "button";
  if (label) button.setAttribute("aria-label", label);
  button.addEventListener("click", fn);
  return button;
}
export function sourceChoiceLabel(interview, source) {
  const name = source.value.name || source.label;
  const peers = [...interview.kit.sources.values()].filter(
    (item) => (item.value.name || item.label) === name,
  );
  return peers.length > 1
    ? name + " (" + (peers.findIndex((item) => item.id === source.id) + 1) + ")"
    : name;
}

export function fileRole(source) {
  switch (kindOf(source)) {
    case "InterviewVideo":
      return ["Video", "recording"];
    case "AudioRecording":
      return ["Audio", "pitch"];
    case "InterviewTranscript":
      return source.value.segments ? ["Captions", "text"] : ["Transcript", "text"];
    default: {
      const file = { type: source.value.mediaType || "", name: source.value.name };
      return isImageFile(file) ? ["Image", "frames"] : ["Document", "book"];
    }
  }
}
function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(ns, "use");
  use.setAttribute("href", "#i-" + name);
  svg.append(use);
  return svg;
}

const canPreviewImage = (value) =>
  rasterMime.test(value.mediaType) ||
  (!/^image\/svg/i.test(value.mediaType) && raster.test(value.name));

export function fileDownload(source) {
  const blob = source.value.originalBlob || source.value.blob;
  if (!blob) return null;
  return () =>
    downloadSupportingFile({
      type: namespace + "SupportingFile",
      value: { name: source.value.name || source.label, blob },
    });
}

export function previewFile(source) {
  const box = make("div", "material-preview");
  const { value } = source;
  if (kindOf(source) === "SupportingFile") {
    if (canPreviewImage(value)) {
      const img = make("img");
      img.alt = value.name;
      const url = URL.createObjectURL(value.blob);
      img.onload = () => URL.revokeObjectURL(url);
      img.onerror = () => {
        URL.revokeObjectURL(url);
        box.replaceChildren(
          make("p", "", "This image could not be opened here. Download the original to view it."),
        );
      };
      img.src = url;
      box.append(img);
    } else {
      box.append(make("p", "", "Download this file to open it in its own app."));
    }
  } else if (kindOf(source) === "InterviewTranscript") {
    const pre = make("pre", "", value.text);
    pre.tabIndex = 0;
    box.append(pre);
  } else {
    const player = make(kindOf(source) === "InterviewVideo" ? "video" : "audio");
    player.controls = true;
    player.preload = "metadata";
    player.src = value.url;
    if (value.poster) player.poster = value.poster;
    if (value.captions) {
      const track = make("track");
      track.kind = "captions";
      track.srclang = "en";
      track.label = "English";
      track.src = value.captions;
      player.append(track);
    }
    player.onerror = () => {
      box.append(
        make("p", "", "This recording could not be played here. Download the original to open it."),
      );
    };
    box.append(player);
  }
  return box;
}

// A closed folder can still be reading a dropped file when someone opens it.
// Subscribe only for as long as its file list is in the document.
class FolderFileList extends HTMLElement {
  connectedCallback() {
    this.unsubscribe = this.observe();
  }
  disconnectedCallback() {
    this.unsubscribe?.();
  }
}
customElements.define("brickbox-folder-files", FolderFileList);

export function createMaterialFolder({
  study,
  interview,
  section,
  nodeId,
  onInspect,
  onBranch,
  onChooseFrames,
  busy,
  onStatus = () => {},
}) {
  const panel = make("section", "material-folder");
  const files = make("brickbox-folder-files");
  const message = make("p", "material-message");
  message.setAttribute("role", "status");
  const pick = action("Add files", () => picker.click());
  const picker = make("input");
  picker.type = "file";
  picker.multiple = true;
  picker.hidden = true;
  const actions = make("div", "folder-intake");
  const chooseFrames = action("Choose frames", () => onChooseFrames(interview));
  chooseFrames.classList.add("folder-choose-frames");
  actions.append(
    pick,
    action("Paste text", () => openEditor()),
  );
  const editor = make("div", "folder-editor-host");
  const showFiles = !section || section === "files";
  const showResults = !section || section === "results";
  let fingerprint;
  function report(text, state) {
    message.textContent = text;
    message.dataset.state = state;
    pick.disabled = state === "working";
    onStatus(text, state);
  }
  function openEditor(previous) {
    editor.replaceChildren();
    const form = make("form", "folder-transcript-form");
    const text = make("textarea"),
      label = make("label", "", previous ? "Revise transcript" : "Paste transcript");
    text.required = true;
    text.rows = 6;
    text.value = previous?.value.text || "";
    label.append(text);
    const feedback = make("span", "material-message");
    feedback.setAttribute("role", "alert");
    const save = make(
      "button",
      "material-action",
      previous ? "Save new version" : "Save transcript",
    );
    save.type = "submit";
    const field = make("input");
    field.type = "file";
    field.accept = ".vtt,.txt,text/vtt,text/plain";
    field.hidden = true;
    const load = action("Read from file", () => field.click());
    let original = null;
    field.onchange = async () => {
      if (!field.files.length) return;
      save.disabled = true;
      try {
        const supplied = await loadFile(field.files[0]);
        if (kindOf(supplied) !== "InterviewTranscript") {
          releaseSource(supplied);
          throw Error("Choose a text or WebVTT transcript.");
        }
        original = supplied;
        text.value = supplied.value.text;
        feedback.textContent = "";
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        save.disabled = false;
      }
    };
    text.oninput = () => {
      original = null;
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      try {
        let source = original || fromText(text.value);
        if (previous) {
          if (!original) source.label = sourceChoiceLabel(interview, previous);
          source = revisedTranscript(source, previous);
        }
        study.addMaterial([source], { interviewId: interview.id, starter: false });
        editor.replaceChildren();
        refresh();
        report(previous ? "New transcript version saved." : "Transcript added.", "ok");
        pick.focus();
      } catch (error) {
        feedback.textContent = error.message;
      }
    };
    const controls = make("div", "folder-edit-actions");
    controls.append(
      save,
      load,
      action("Cancel", () => {
        editor.replaceChildren();
        pick.focus();
      }),
      field,
    );
    form.append(label, controls, feedback);
    editor.append(form);
    text.focus();
  }
  function rowOptions(entry, name, recordings, detailId) {
    const source = entry.artifact;
    const details = make("details", "material-options");
    const more = make("summary", "", "•••");
    more.setAttribute("aria-label", "More actions for " + name);
    more.title = "More actions";
    details.append(more);
    const menu = make("div", "material-options-body");
    const inputId = entry.inputId || entry.id;
    if (onBranch && catalog.some((m) => interview.kit.compatible(m.id, inputId))) {
      const connect = action("Connect a brick", () => onBranch(inputId), "Connect " + name);
      connect.setAttribute("aria-describedby", detailId);
      menu.append(connect);
    }
    const download = entry.kind === "file" && fileDownload(source);
    if (download) menu.append(action("Download original", download, "Download " + name));
    if (entry.kind === "file" && kindOf(source) === "InterviewTranscript") {
      menu.append(
        action("Revise transcript", () => {
          details.open = false;
          openEditor(source);
        }),
      );
      if (recordings.length) {
        const previous = source.provenance["prov:wasDerivedFrom"]?.["@id"];
        const choices = recordings.filter((r) => r.provenance["@id"] !== previous);
        const matching = recordings.find((r) => r.provenance["@id"] === previous);
        if (matching)
          menu.append(
            make("p", "paired-recording", "Linked to " + sourceChoiceLabel(interview, matching)),
          );
        if (choices.length) {
          const pair = make("form", "material-pair");
          const select = make("select"),
            label = make("label", "", "Recording for " + name);
          select.required = true;
          select.add(new Option("Choose a recording", ""));
          choices.forEach((r) => select.add(new Option(sourceChoiceLabel(interview, r), r.id)));
          const link = make("button", "material-action", "Link recording");
          link.type = "submit";
          link.disabled = true;
          select.onchange = () => {
            link.disabled = !select.value;
          };
          pair.onsubmit = (e) => {
            e.preventDefault();
            try {
              const linked = study.linkRecording(interview.id, source.id, select.value);
              refresh();
              report(
                linked.id === source.id
                  ? "Recording linked."
                  : "Linked a new transcript version. Earlier results keep their source.",
                "ok",
              );
              files
                .querySelector('[data-source="' + CSS.escape(linked.id) + '"] .material-open')
                ?.focus();
            } catch (error) {
              report(error.message, "error");
            }
          };
          label.append(select);
          pair.append(label, link);
          menu.append(pair);
        }
      }
    }
    if (!menu.children.length) return null;
    details.append(menu);
    return details;
  }
  // The graph edge can change on a rerun. Use the parents saved with each result
  // to identify the recording and earlier transcript versions it actually used.
  function row(entry, recordings, context) {
    const { byId, versionedNodes } = context;
    const source = entry.artifact,
      file = entry.kind === "file";
    const name = file ? sourceChoiceLabel(interview, source) : source.label;
    const [type, symbol] = file ? fileRole(source) : [entry.method.label, entry.method.id];
    const duration = source.value.duration;
    const frameSet = !file && kindOf(source) === "VideoFrames" ? source.value.frames : null;
    let detail = frameSet
      ? frameSet.length + (frameSet.length === 1 ? " frame" : " frames")
      : type;
    if (file && Number.isFinite(duration))
      detail +=
        " · " +
        Math.floor(duration / 60) +
        ":" +
        String(Math.floor(duration % 60)).padStart(2, "0");
    if (file && type === "Captions") detail += " · " + source.value.segments.length + " cues";
    const origin = artifactAncestry(entry, byId, "prov:wasDerivedFrom").at(-1);
    if (origin !== entry && origin.kind === "file")
      detail += " · From " + sourceChoiceLabel(interview, origin.artifact);
    const hasVersions = file
      ? entry.earlier || source.provenance["prov:wasRevisionOf"]
      : versionedNodes.has(entry.nodeId);
    if (hasVersions) {
      const version = file ? artifactAncestry(entry, byId, "prov:wasRevisionOf").length : entry.version;
      detail += " · Version " + version + (entry.earlier ? "" : " (current)");
    }
    const li = make("li", "material-entry");
    if (file) li.dataset.source = entry.id;
    else li.dataset.result = entry.canonical;
    const button = action(
      "",
      () => {
        if (onInspect) {
          onInspect(entry.canonical);
          return;
        }
        if (!file) return;
        const open = li.querySelector(".material-preview");
        if (open) {
          open.remove();
          button.setAttribute("aria-expanded", "false");
          return;
        }
        li.append(previewFile(source));
        button.setAttribute("aria-expanded", "true");
      },
      "Open " + name,
    );
    button.className = "material-open";
    if (!onInspect) button.setAttribute("aria-expanded", "false");
    const glyph = make("span", "material-glyph");
    const frame = frameSet?.[0]?.url;
    let thumbnail = file && type === "Video" && source.value.poster;
    if (typeof frame === "string" && /^data:image\/(?:png|jpeg);base64,/.test(frame))
      thumbnail = frame;
    if (thumbnail) {
      const poster = make("img");
      poster.alt = "";
      poster.src = thumbnail;
      glyph.append(poster);
    } else {
      const names = {
        audio: "pitch",
        yin: "pitch",
        "select-frames": "frames",
        "code-passages": "code",
        "export-csv": "export",
        "export-jsonld": "export",
      };
      glyph.append(icon(names[symbol] || symbol));
    }
    const text = make("span", "material-name");
    const description = make("small", "", detail);
    description.id = "material-" + crypto.randomUUID();
    text.append(make("strong", "", name), description);
    button.setAttribute("aria-describedby", description.id);
    button.append(glyph, text);
    li.append(button);
    const opts = rowOptions(entry, name, recordings, description.id);
    if (opts) li.append(opts);
    return li;
  }
  function group(title, entries, empty, recordings, context) {
    const g = make("section", "folder-group");
    g.setAttribute("aria-label", title);
    const head = make("header", "folder-group-head");
    head.append(make("h3", "", title));
    g.append(head);
    const list = make("ul", "material-list");
    for (const entry of entries) list.append(row(entry, recordings, context));
    if (!entries.length) list.append(make("li", "material-empty", empty));
    g.append(list);
    return g;
  }
  function signature(entries) {
    return JSON.stringify(
      entries.map((e) => [
        e.id,
        e.canonical,
        e.earlier,
        e.artifact.provenance["prov:wasDerivedFrom"]?.["@id"],
      ]),
    );
  }
  function refresh(entries = interviewArtifacts(interview)) {
    fingerprint = signature(entries);
    const oldHistory = files.querySelector(".folder-history")?.open;
    const all = nodeId ? entries.filter((e) => e.nodeId === nodeId) : entries;
    const current = all.filter((e) => !e.earlier);
    const recordings = [...interview.kit.sources.values()].filter((s) =>
      ["InterviewVideo", "AudioRecording"].includes(kindOf(s)),
    );
    const children = [];
    const context = {
      byId: new Map(entries.map((entry) => [entry.canonical, entry])),
      versionedNodes: new Set(entries.filter((entry) => entry.earlier).map((entry) => entry.nodeId)),
    };
    const ledger = make("div", "folder-contents");
    if (showFiles) {
      const hasVideo = recordings.some((s) => kindOf(s) === "InterviewVideo");
      if (!section && !nodeId && hasVideo && onChooseFrames) actions.prepend(chooseFrames);
      else chooseFrames.remove();
      children.push(actions, editor);
      ledger.append(
        group(
          "Source files",
          current.filter((e) => e.kind === "file"),
          "Drop a recording, transcript or document here.",
          recordings,
          context,
        ),
      );
    }
    if (showResults)
      ledger.append(
        group(
          "Brick results",
          current.filter((e) => e.kind === "result"),
          "Run a brick to see its result here.",
          recordings,
          context,
        ),
      );
    if (ledger.children.length) children.push(ledger);
    let past = all.filter(
      (e) =>
        e.earlier &&
        (!section || section === "history" || (e.kind === "file" ? showFiles : showResults)),
    );
    if (section === "history")
      children.push(
        group("Earlier versions", past.reverse(), "No earlier versions yet.", recordings, context),
      );
    else if (past.length) {
      const history = make("details", "folder-history");
      history.open = oldHistory ?? Boolean(nodeId);
      history.append(make("summary", "", "Earlier versions (" + past.length + ")"));
      const list = make("ul", "material-list");
      for (const entry of past.reverse()) list.append(row(entry, recordings, context));
      history.append(list);
      children.push(history);
    }
    files.replaceChildren(...children);
  }
  files.observe = () => {
    const changed = () => {
      const entries = interviewArtifacts(interview);
      if (signature(entries) !== fingerprint) refresh(entries);
    };
    changed();
    return study.subscribe(changed);
  };
  const add = intake({ study, interview, busy, onStatus: report, onAdded: () => refresh() });
  picker.onchange = async () => {
    if (picker.files.length && (await add(picker.files))) picker.value = "";
  };
  if (showFiles) dropFiles(panel, add);
  refresh();
  panel.append(message, picker, files);
  return panel;
}
