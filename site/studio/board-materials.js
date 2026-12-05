import { catalog, namespace } from "./engine.js";
import {
  downloadSupportingFile,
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

function role(source) {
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

function preview(source, element) {
  const value = source.value,
    kind = kindOf(source);
  if (kind === "InterviewTranscript") {
    const pre = make("pre", "", value.text);
    pre.tabIndex = 0;
    element.replaceChildren(pre);
  } else if (kind === "InterviewVideo" || kind === "AudioRecording") {
    const player = make(kind === "InterviewVideo" ? "video" : "audio");
    player.controls = true;
    player.preload = "metadata";
    player.src = value.url;
    if (value.poster && kind === "InterviewVideo") player.poster = value.poster;
    if (value.captions) {
      const track = make("track");
      track.kind = "captions";
      track.srclang = "en";
      track.label = "English";
      track.src = value.captions;
      player.append(track);
    }
    element.replaceChildren(player);
  } else if (
    rasterMime.test(value.mediaType) ||
    (!/^image\/svg/i.test(value.mediaType) && raster.test(value.name))
  ) {
    const img = make("img");
    img.alt = value.name;
    const url = URL.createObjectURL(value.blob);
    img.addEventListener("load", () => URL.revokeObjectURL(url), { once: true });
    img.addEventListener(
      "error",
      () => {
        URL.revokeObjectURL(url);
        element.replaceChildren(
          make("p", "", "This image could not be previewed. Download it to inspect the original."),
        );
      },
      { once: true },
    );
    img.src = url;
    element.replaceChildren(img);
  }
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
  openSource,
  onBranch,
  busy,
  onStatus = () => {},
}) {
  const panel = make("section", "material-folder");
  const drop = make("div", "material-intake");
  const picker = make("input");
  picker.type = "file";
  picker.multiple = true;
  picker.hidden = true;
  const pick = action("Add files", () => picker.click());
  drop.append(pick, make("span", "", "or drop files here"), picker);
  const files = make("brickbox-folder-files");
  const list = make("ul", "material-list");
  files.append(list);
  let displayedCount;
  list.setAttribute("aria-label", "Files in " + interview.name);
  const message = make("p", "material-message");
  message.setAttribute("role", "status");
  function report(text, state) {
    message.textContent = text;
    message.dataset.state = state;
    pick.disabled = state === "working";
    onStatus(text, state);
  }
  function recordingLink(source, recordings) {
    const linked = source.provenance["prov:wasDerivedFrom"]?.["@id"];
    const previous = recordings.find((r) => r.provenance["@id"] === linked);
    const available = recordings.filter((r) => r !== previous);
    const title = previous
      ? "Recording: " + sourceChoiceLabel(interview, previous)
      : "Link a recording";
    if (!available.length) return make("p", "folder-paired", title);
    const details = make("details", "material-pair");
    details.append(make("summary", "", title));
    const label = make("label", "", "Recording for " + sourceChoiceLabel(interview, source));
    const select = make("select");
    select.add(new Option("Choose a recording", ""));
    for (const candidate of available)
      select.add(new Option(sourceChoiceLabel(interview, candidate), candidate.id));
    label.append(select);
    const save = action("Link recording", () => {
      if (!select.value) return;
      try {
        const result = study.linkRecording(interview.id, source.id, select.value);
        report(
          result.id === source.id
            ? "Recording linked."
            : "Linked a new transcript version. Earlier results keep their source.",
          "ok",
        );
        refresh();
        list.querySelector('[data-source="' + CSS.escape(result.id) + '"] summary')?.focus();
      } catch (error) {
        report(error.message, "error");
      }
    });
    save.disabled = true;
    select.addEventListener("change", () => {
      save.disabled = !select.value;
    });
    details.append(label, save);
    return details;
  }
  files.observe = () => {
    const changed = () => {
      if (displayedCount !== interview.kit.sources.size) refresh();
    };
    changed();
    return study.subscribe(changed);
  };
  function refresh() {
    displayedCount = interview.kit.sources.size;
    list.replaceChildren();
    const recordings = [...interview.kit.sources.values()].filter((s) =>
      ["InterviewVideo", "AudioRecording"].includes(kindOf(s)),
    );
    for (const source of interview.kit.sources.values()) {
      const value = source.value,
        name = sourceChoiceLabel(interview, source),
        [type, symbol] = role(source);
      const originalName = value.name || source.label;
      const row = make("li", "material-entry");
      row.dataset.source = source.id;
      const badge = make("span", "material-glyph");
      badge.append(icon(symbol));
      const title = make("div", "material-name");
      const detail =
        type === "Captions"
          ? value.segments.length + (value.segments.length === 1 ? " cue" : " cues")
          : Number.isFinite(value.duration)
            ? (value.duration < 1 ? "<1" : Math.round(value.duration)) + " s"
            : extension(originalName);
      title.append(
        make("strong", "", name),
        make("small", "", type + (detail ? " · " + detail : "")),
      );
      const actions = make("div", "material-row-actions"),
        holder = make("div", "material-preview");
      holder.hidden = true;
      const supporting = kindOf(source) === "SupportingFile";
      if (
        !supporting ||
        (type === "Image" && (rasterMime.test(value.mediaType) || raster.test(originalName)))
      ) {
        const inspect = action(
          "Open",
          () => {
            if (openSource && !supporting) {
              openSource(source);
              return;
            }
            holder.hidden = !holder.hidden;
            inspect.setAttribute("aria-expanded", String(!holder.hidden));
            inspect.textContent = holder.hidden ? "Open" : "Close";
            if (holder.hidden) holder.replaceChildren();
            else preview(source, holder);
          },
          "Open " + name,
        );
        if (!openSource || supporting) inspect.setAttribute("aria-expanded", "false");
        actions.append(inspect);
      }
      if (onBranch && catalog.some((method) => interview.kit.compatible(method.id, source.id)))
        actions.append(action("Connect", () => onBranch(source.id), "Connect " + name));
      if (supporting || value.blob || value.originalBlob) {
        const blob = value.blob || value.originalBlob;
        actions.append(
          action(
            "Download",
            () =>
              downloadSupportingFile({
                type: namespace + "SupportingFile",
                value: { name: originalName, blob },
              }),
            "Download " + name,
          ),
        );
      }
      row.append(badge, title, actions, holder);
      if (kindOf(source) === "InterviewTranscript" && recordings.length)
        row.append(recordingLink(source, recordings));
      list.append(row);
    }
    if (!list.children.length)
      list.append(
        make(
          "li",
          "material-empty",
          "Add a recording, transcript or reference file to this interview.",
        ),
      );
  }
  const add = intake({ study, interview, busy, onStatus: report, onAdded: refresh });
  picker.addEventListener("change", async () => {
    if (picker.files.length && (await add(picker.files))) picker.value = "";
  });
  dropFiles(panel, add);
  refresh();
  panel.append(drop, message, files);
  return panel;
}
