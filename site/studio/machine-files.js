import { hasTimedWords } from "./skills/caption-file/skill.js";
import { namespace } from "./engine.js";
import { readTranscriptText } from "./file-kinds.js";
import { isRecordingFile, loadFile, supportingFile } from "./source.js";
import { renderArtifact } from "./views.js";
import { zipSync } from "./vendor/fflate/browser.js";

const kind = (artifact) => artifact.type.slice(namespace.length);
const suffix = {
  AudioSamples: "audio.wav",
  VideoFrames: "frames",
  PitchTrack: "pitch.csv",
  SpeakerTurns: "turns.json",
  QuestionNotes: "questions.json",
  PoseTrack: "movement.json",
};
const encoder = new TextEncoder();
const typed = (artifact) =>
  artifact?.type?.startsWith?.(namespace) && artifact.value && artifact.provenance;

export async function importMachineFile(file) {
  if (!file?.size) throw new Error("This file is empty. Choose another file.");
  const ext = file.name.toLowerCase().split(".").at(-1);
  let artifact;
  // Extensions determine the first reader. Text, tables and JSON deliberately
  // keep their original bytes until the researcher identifies their contents.
  if (ext === "vtt" || ext === "srt") {
    const text = await file.text();
    if (ext === "vtt" && !/^\uFEFF?WEBVTT(?:[ \t\n\r]|$)/.test(text))
      throw Error("This transcript file is missing its WEBVTT header.");
    artifact = readTranscriptText(text);
    if (!artifact.value.segments?.length) throw Error("This transcript file needs timed captions.");
    Object.assign(artifact.value, {
      originalBlob: file,
      name: file.name,
      mediaType: file.type || "text/plain",
    });
    artifact.label = file.name;
  } else if (
    /^(?:mp4|webm|mov|m4v|ogv|mpeg|mpg|mp3|wav|m4a|ogg|oga|opus|aac|flac)$/.test(ext) ||
    (!file.name.includes(".") && isRecordingFile(file))
  ) {
    // Operating systems can supply a stale text MIME type for a media file.
    const media = /^text\//i.test(file.type)
      ? new File([file], file.name, { lastModified: file.lastModified })
      : file;
    artifact = await loadFile(media);
  } else {
    artifact = supportingFile(file);
  }
  artifact.id = artifact.provenance["@id"];
  return artifact;
}

export function machineFilename(artifact, sourceName = "") {
  const { value } = artifact;
  if (
    value.originalBlob ||
    ["InterviewVideo", "AudioRecording", "SupportingFile"].includes(kind(artifact))
  ) {
    return value.name || artifact.label;
  }
  if (value.filename) return value.filename;
  const stem = String(sourceName || "")
    .replace(/^.*[\\/]/, "")
    .replace(/\.[^.]+$/, "");
  const extension =
    kind(artifact) === "InterviewTranscript"
      ? hasTimedWords(value)
        ? "transcript.vtt"
        : "transcript.txt"
      : suffix[kind(artifact)] || "result.json";
  return stem ? stem + "." + extension : extension;
}

function waveBlob({ samples, sampleRate }) {
  // Mono PCM16 plays in standard audio players and can be re-imported as a recording.
  const pcm = new ArrayBuffer(44 + samples.length * 2);
  const bytes = new Uint8Array(pcm);
  const view = new DataView(pcm);
  bytes.set(encoder.encode("RIFF"), 0);
  bytes.set(encoder.encode("WAVEfmt "), 8);
  bytes.set(encoder.encode("data"), 36);
  view.setUint32(4, pcm.byteLength - 8, true);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((value, i) => {
    const sample = Math.max(-1, Math.min(1, value));
    view.setInt16(44 + i * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
  });
  return new Blob([pcm], { type: "audio/wav" });
}

function timestamp(time) {
  const ms = Math.round(time * 1000);
  const pad = (value, digits = 2) => String(value).padStart(digits, "0");
  return (
    pad(Math.floor(ms / 3600000)) +
    ":" +
    pad(Math.floor(ms / 60000) % 60) +
    ":" +
    pad(Math.floor(ms / 1000) % 60) +
    "." +
    pad(ms % 1000, 3)
  );
}
const escapeCue = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

function framesBlob(artifact) {
  const members = {};
  const frames = artifact.value.frames.map(({ url, ...frame }, i) => {
    const match = /^data:image\/(png|jpeg|webp);base64,(.+)$/i.exec(url);
    if (!match) throw Error("This picture is missing. Make the frames again before downloading.");
    const filename =
      "frame-" + String(i + 1).padStart(3, "0") + "." + (match[1] === "jpeg" ? "jpg" : match[1]);
    members[filename] = Uint8Array.from(atob(match[2]), (ch) => ch.charCodeAt(0));
    return { ...frame, filename };
  });
  members["frames.json"] = encoder.encode(
    JSON.stringify(
      {
        ...artifact,
        value: { ...artifact.value, frames },
      },
      null,
      2,
    ),
  );
  return new Blob([zipSync(members, { level: 0 })], { type: "application/zip" });
}

export async function machineBlob(artifact) {
  const { value } = artifact;
  if (value.originalBlob instanceof Blob) return value.originalBlob;
  if (value.blob instanceof Blob) return value.blob;
  switch (kind(artifact)) {
    case "AudioSamples":
      return waveBlob(value);
    case "InterviewTranscript": {
      if (!hasTimedWords(value))
        return new Blob([value.text], { type: "text/plain;charset=utf-8" });
      const cues = value.segments.map(
        ({ start, end, speaker, text }) =>
          timestamp(start) +
          " --> " +
          timestamp(end) +
          "\n" +
          (speaker ? "<v " + escapeCue(speaker) + ">" + escapeCue(text) + "</v>" : escapeCue(text)),
      );
      return new Blob(["WEBVTT\n\n" + cues.join("\n\n") + "\n"], {
        type: "text/vtt;charset=utf-8",
      });
    }
    case "PitchTrack":
      return new Blob(
        [
          "time_seconds,pitch_hz\r\n" +
            value.points.map(({ time, hz }) => time + "," + (hz ?? "")).join("\r\n") +
            "\r\n",
        ],
        { type: "text/csv;charset=utf-8" },
      );
    case "VideoFrames":
      return framesBlob(artifact);
    case "CsvFile":
    case "JsonLdFile":
      return new Blob([value.text], { type: value.mediaType });
    default:
      return new Blob([JSON.stringify(artifact, null, 2)], { type: "application/json" });
  }
}

export async function downloadMachineFile(artifact, filename = machineFilename(artifact)) {
  const blob = await machineBlob(artifact);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.download = filename;
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

const rasterTypes = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
};
function rasterMime(artifact) {
  const blob = artifact.value.blob;
  if (!(blob instanceof Blob)) return "";
  const type = blob.type.toLowerCase();
  if (Object.values(rasterTypes).includes(type)) return type;
  if (!type || type === "application/octet-stream") {
    const ext = artifact.value.name?.toLowerCase().split(".").at(-1);
    if (Object.hasOwn(rasterTypes, ext)) return rasterTypes[ext];
  }
  return "";
}
export function isRasterFile(artifact) {
  return Boolean(rasterMime(artifact));
}

export function previewMachineFile(artifact) {
  if (kind(artifact) === "SupportingFile") {
    const mime = rasterMime(artifact);
    if (mime) {
      const image = document.createElement("img");
      image.className = "bf-photo";
      image.alt = artifact.value.name;
      const blob = artifact.value.blob;
      const url = URL.createObjectURL(blob.type === mime ? blob : blob.slice(0, blob.size, mime));
      image.onload = () => URL.revokeObjectURL(url);
      image.onerror = () => {
        URL.revokeObjectURL(url);
        const info = document.createElement("p");
        info.textContent = "This image couldn’t be opened. You can still download the file.";
        image.replaceWith(info);
      };
      image.src = url;
      return image;
    }
    const info = document.createElement("p");
    info.textContent = "Download this file to open it on your device.";
    return info;
  }
  return renderArtifact(artifact, { hideHeading: true });
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Keep the small, mutable desk in a different store from immutable file contents.
function mapTree(value, mapFile) {
  if (Array.isArray(value)) return value.map((v) => mapTree(v, mapFile));
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    if (typed(value) || Object.hasOwn(value, "$machineFile")) return mapFile(value);
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapTree(v, mapFile)]));
  }
  return value;
}

export async function openMachineFiles() {
  const request = indexedDB.open("brickbox-machine-workbench", 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore("desk");
    request.result.createObjectStore("files");
  };
  const db = await requestResult(request);
  db.onversionchange = () => db.close();
  let generation = null;

  async function read() {
    const tx = db.transaction(["desk", "files"]);
    const record = await requestResult(tx.objectStore("desk").get("current"));
    if (!record) return null;
    const table = new Map(
      await Promise.all(
        record.keys.map(async (key) => {
          const artifact = await requestResult(tx.objectStore("files").get(key));
          if (!artifact) throw Error("A saved file is missing. Reload the workbench to try again.");
          if (artifact.value.blob instanceof Blob && artifact.value.url?.startsWith("blob:")) {
            artifact.value.url = URL.createObjectURL(artifact.value.blob);
          }
          return [key, artifact];
        }),
      ),
    );
    generation = record.generation;
    return mapTree(record.graph, (ref) => table.get(ref.$machineFile));
  }

  function write(state) {
    const files = new Map();
    const graph = mapTree(state, (artifact) => {
      const key = artifact.provenance["@id"] || artifact.id;
      files.set(key, artifact);
      return { $machineFile: key };
    });
    return new Promise((resolve, reject) => {
      const tx = db.transaction(["desk", "files"], "readwrite");
      const desk = tx.objectStore("desk");
      const store = tx.objectStore("files");
      const head = desk.get("current");
      const next = crypto.randomUUID();
      let error;
      head.onsuccess = () => {
        if ((head.result?.generation ?? null) !== generation) {
          error = Error(
            "This workbench changed in another tab. Download your files before reloading.",
          );
          tx.abort();
          return;
        }
        try {
          const oldKeys = new Set(head.result?.keys);
          for (const [k, file] of files) if (!oldKeys.has(k)) store.put(file, k);
          for (const k of oldKeys) if (!files.has(k)) store.delete(k);
          desk.put({ graph, keys: [...files.keys()], generation: next }, "current");
        } catch (failure) {
          error = failure;
          tx.abort();
        }
      };
      tx.oncomplete = () => {
        generation = next;
        resolve();
      };
      tx.onabort = () =>
        reject(
          error ||
            tx.error ||
            Error("Your browser could not save these files. Download them to keep a copy."),
        );
    });
  }

  // The board's recipe picker only needs names and steps. Keep large media in its store.
  async function recipes() {
    const tx = db.transaction("desk");
    const saved = await requestResult(tx.objectStore("desk").get("current"));
    return saved?.graph.machines || [];
  }
  return { read, write, recipes, close: () => db.close() };
}
