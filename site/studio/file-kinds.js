import { accepts, checkArtifact, namespace, runSkill, typeLabel } from "./engine.js";
import { hasTimedWords } from "./skills/caption-file/skill.js";
import { fromText } from "./source.js";

const extension = (name = "") => name.toLowerCase().split(".").at(-1);
const term = (artifact) => artifact.type.split("#").at(-1);
const formats = {
  txt: ["transcript", "reference"],
  md: ["transcript", "reference"],
  markdown: ["transcript", "reference"],
  csv: ["table", "pitch", "reference"],
  json: ["json-result", "json-turns", "reference"],
};
const roles = {
  transcript: "Transcript file",
  reference: "Reference document",
  table: "Data table",
  pitch: "Voice pitch measurements",
  "json-result": "Brickbox result",
  "json-turns": "Speaker turns",
};
const savedJson = [
  "SpeakerTurns",
  "QuestionNotes",
  "PoseTrack",
  "QuoteCollection",
  "SpeakerAttributions",
  "PitchTrack",
];
const knownLabels = {
  mp4: "Video file",
  webm: "Video file",
  mov: "Video file",
  m4v: "Video file",
  wav: "Audio file",
  mp3: "Audio file",
  m4a: "Audio file",
  flac: "Audio file",
  png: "Image file",
  webp: "Image file",
  jpg: "Image file",
  jpeg: "Image file",
  gif: "Image file",
  avif: "Image file",
  svg: "Image file",
  tif: "Image file",
  tiff: "Image file",
  vtt: "Transcript file",
  srt: "Transcript file",
  qdpx: "Qualitative coding project",
  pdf: "PDF document",
  pptx: "Slide deck",
  ppt: "Slide deck",
  docx: "Word document",
};
const knownTypes = {
  InterviewTranscript: "Transcript file",
  AudioSamples: "Audio file",
  AudioRecording: "Audio file",
  InterviewVideo: "Video file",
  VideoFrames: "Still frames folder",
  CsvFile: "Data table",
};
const blobOf = (artifact) => artifact.value.originalBlob || artifact.value.blob;
function choices(artifact) {
  return (blobOf(artifact) instanceof Blob && formats[extension(artifact.value.name)]) || [];
}
export function needsFileKind(artifact) {
  return (
    term(artifact) === "SupportingFile" && !artifact.value.fileRole && choices(artifact).length > 0
  );
}
export function fileKindLabel(artifact, name = artifact.value.name) {
  if (needsFileKind(artifact)) return "Unknown · choose type";
  if (artifact.value.fileRole === "reference" || artifact.value.fileRole === "table")
    return roles[artifact.value.fileRole];
  const type = term(artifact);
  if (type !== "SupportingFile") return knownTypes[type] || typeLabel(artifact.type);
  return knownLabels[extension(name)] || "File";
}
export function candidateFileKinds(artifact, inputs) {
  const possible = {
    transcript: ["InterviewTranscript"],
    pitch: ["PitchTrack"],
    table: ["SupportingFile"],
    "json-turns": ["SpeakerTurns"],
    "json-result": savedJson,
    reference: ["SupportingFile"],
  };
  return (
    needsFileKind(artifact) &&
    choices(artifact).some((role) =>
      possible[role].some((type) => accepts(inputs, namespace + type)),
    )
  );
}

// Preserve the source's actual start AND end times. SubRip uses a comma before milliseconds.
export function readTranscriptText(content) {
  const text = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (text.startsWith("WEBVTT") || !/^\s*(?:\d+\s*\n)?\d[\d:.,]*\s+-->\s+/m.test(text))
    return fromText(text);
  const cues = text
    .trim()
    .split(/\n[\t ]*\n/)
    .map((block) => {
      const lines = block.split("\n");
      if (/^\d+$/.test(lines[0].trim())) lines.shift();
      const timing = /^(\d[\d:,\.]+)\s+-->\s+(\d[\d:,\.]+)$/.exec(lines.shift().trim());
      if (!timing || !lines.join("\n").trim())
        throw Error("Each caption needs a start time, an end time and some words.");
      return (
        timing[1].replace(",", ".") +
        " --> " +
        timing[2].replace(",", ".") +
        "\n" +
        lines.join("\n")
      );
    });
  return fromText("WEBVTT\n\n" + cues.join("\n\n"));
}

function pitchValues(text) {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  if (header.trim() !== "time_seconds,pitch_hz" || !lines.length)
    throw Error("Pitch measurements need the columns time_seconds,pitch_hz and at least one row.");
  const points = lines.map((line, i) => {
    const columns = line.split(",").map((value) => value.trim());
    const time = Number(columns[0]),
      hz = columns[1] === "" ? null : Number(columns[1]);
    if (
      columns.length !== 2 ||
      !columns[0] ||
      !Number.isFinite(time) ||
      time < 0 ||
      (hz !== null && (!Number.isFinite(hz) || hz <= 0))
    )
      throw Error(
        "Check row " + (i + 2) + ". Use seconds and a positive pitch, or leave pitch blank.",
      );
    return { time, hz };
  });
  return { points, unit: "Hz" };
}

export async function classifyFile(artifact, role) {
  if (!choices(artifact).includes(role)) throw Error("Choose a type offered for this file.");
  const blob = blobOf(artifact);
  const name = artifact.value.name;
  let kind = "SupportingFile",
    value;
  if (role === "reference" || role === "table") {
    value = { blob, name, size: blob.size, mediaType: blob.type || "application/octet-stream" };
  } else {
    const text = await blob.text();
    if (role === "transcript") {
      kind = "InterviewTranscript";
      value = readTranscriptText(text).value;
    } else if (role === "pitch") {
      kind = "PitchTrack";
      value = pitchValues(text);
    } else {
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        throw Error(
          "This file contains invalid JSON. Check the original or keep it as a reference document.",
        );
      }
      if (role === "json-turns") {
        kind = "SpeakerTurns";
        value = { turns: Array.isArray(data) ? data : data?.turns };
      } else {
        kind = typeof data?.type === "string" ? data.type.split("#").at(-1) : "";
        if (!savedJson.includes(kind) || !data.value)
          throw Error(
            "Choose a result exported by a Brickbox analysis brick, or keep this JSON as a reference document.",
          );
        value = data.value;
      }
    }
    value = {
      ...value,
      originalBlob: blob,
      name,
      mediaType: blob.type || "application/octet-stream",
    };
  }
  const type = namespace + kind;
  // Earlier runs retain their own interpretation when the file is reclassified.
  const id = "urn:uuid:" + crypto.randomUUID();
  const result = {
    ...artifact,
    id,
    type,
    value: { ...value, fileRole: role },
    provenance: {
      ...artifact.provenance,
      "@id": id,
      "@type": [type, "prov:Entity"],
      "prov:wasDerivedFrom": { "@id": artifact.provenance["@id"] },
    },
  };
  checkArtifact(result);
  return result;
}

function el(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}
function roleForm(item, onChange, submitLabel) {
  const form = el("form");
  form.className = "bf-form";
  const label = el("label", "What’s in this file?");
  const select = el("select");
  select.required = true;
  select.append(new Option("Choose a type", ""));
  for (const role of choices(item.artifact)) select.append(new Option(roles[role], role));
  select.value = item.artifact.value.fileRole || "";
  label.append(select);
  const submit = el("button", submitLabel);
  submit.className = "button";
  submit.type = "submit";
  const error = el("p");
  error.className = "bf-feedback";
  error.setAttribute("role", "alert");
  form.append(label, submit, error);
  form.onsubmit = async (event) => {
    event.preventDefault();
    submit.disabled = true;
    try {
      const result = await classifyFile(item.artifact, select.value);
      if (form.isConnected) await onChange(result);
    } catch (failure) {
      error.textContent = failure.message;
    } finally {
      submit.disabled = false;
    }
  };
  return form;
}

function previewStart(blob) {
  const block = el("figure");
  block.className = "bf-file-start";
  const caption = el("figcaption", "File contents");
  const excerpt = el("pre", "Reading…");
  block.append(caption, excerpt);
  // Only render text. Reading the first few KiB also keeps a large CSV cheap to open.
  blob
    .slice(0, 4096)
    .text()
    .then((text) => {
      if (text.includes("\0")) excerpt.textContent = "This file contains binary data.";
      else if (!text.trim()) excerpt.textContent = "No text in this part of the file.";
      else {
        const truncated = blob.size > 4096 || text.length > 700;
        excerpt.textContent = text.slice(0, 700) + (truncated ? "…" : "");
        if (truncated) caption.textContent = "Start of file";
      }
    })
    .catch(() => {
      excerpt.textContent = "Couldn’t read this file.";
    });
  return block;
}

export function fileRolePanel(item, { change, convert }) {
  const options = choices(item.artifact);
  const unknown = needsFileKind(item.artifact);
  const canConvert =
    term(item.artifact) === "InterviewTranscript" && extension(item.name) !== "vtt";
  if (!options.length && !canConvert) return null;
  const panel = el("div");
  panel.className = "bf-form";
  if (options.length) {
    const form = roleForm(item, change, "Use this type");
    if (unknown) panel.append(previewStart(blobOf(item.artifact)), form);
    else {
      const details = el("details");
      details.append(el("summary", "Change file type"), form);
      panel.append(details);
    }
  }
  if (canConvert && hasTimedWords(item.artifact.value)) {
    const action = el("button", "Make timed transcript file");
    action.type = "button";
    action.className = "button";
    const error = el("p");
    error.className = "bf-feedback";
    error.setAttribute("role", "alert");
    action.onclick = async () => {
      action.disabled = true;
      try {
        const output = await runSkill("caption-file", item.artifact);
        if (panel.isConnected) await convert(output);
      } catch (failure) {
        error.textContent = failure.message;
      } finally {
        action.disabled = false;
      }
    };
    panel.append(action, error);
  } else if (canConvert) {
    panel.append(
      el(
        "p",
        "Use this transcript with text bricks. Making a timed transcript also needs a start and end time for each passage.",
      ),
    );
  }
  return panel;
}

export function askFileKind(file, { openDialog, closeDialog, signal, accepts: compatible }) {
  if (signal?.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    let dialog;
    const finish = (value) => {
      dialog?.removeEventListener("close", closed);
      signal?.removeEventListener("abort", cancel);
      resolve(value);
    };
    const closed = () => {
      if (!dialog.open) finish(null);
    };
    const cancel = () => {
      finish(null);
      if (form.isConnected) closeDialog();
    };
    const form = roleForm(
      file,
      (artifact) => {
        if (compatible && !compatible(artifact))
          throw Error("This brick needs a different kind of file.");
        finish(artifact);
        closeDialog();
      },
      "Use file",
    );
    openDialog(file.name, previewStart(blobOf(file.artifact)), form);
    dialog = form.closest("dialog");
    dialog?.addEventListener("close", closed);
    signal?.addEventListener("abort", cancel, { once: true });
  });
}
