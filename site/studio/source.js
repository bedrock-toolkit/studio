import { namespace } from "./engine.js";

const sampleClip = new URL("./samples/station-interview.webm", import.meta.url).href;
const sampleCaptions = new URL("./samples/station-interview.vtt", import.meta.url).href;
const samplePoster = new URL("./samples/station-poster.webp", import.meta.url).href;
const mediaExtension = /\.(?:webm|mp4|m4v|mov|ogv|mpeg|mpg|mp3|wav|m4a|ogg|oga|opus|aac|flac)$/i;

function makeSource(id, term, label, value, identity = `urn:uuid:${crypto.randomUUID()}`) {
  const type = namespace + term;
  return {
    id, type, label, value,
    provenance: {
      "@context": { prov: "http://www.w3.org/ns/prov#", schema: "https://schema.org/" },
      "@id": identity, "@type": [type, "prov:Entity"], "schema:name": label,
    },
  };
}

function timestamp(value) {
  const match = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/.exec(value);
  if (!match) return NaN;
  return Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4]) / 1000;
}

// Only WebVTT cue tags are markup here. Keep the actual words and line breaks.
function cueText(value) {
  const entities = { amp: "&", lt: "<", gt: ">", nbsp: " ", lrm: "\u200e", rlm: "\u200f" };
  return value
    .replace(/<\/?(?:v|b|i|u|c|ruby|rt|lang)(?:[.\s][^>]*)?>|<\d[\d:.]*>/gi, "")
    .replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g, (_, name) => entities[name])
    .trim();
}

function readVtt(text) {
  const blocks = text.replace(/\r\n?/g, "\n").trim().split(/\n[\t ]*\n/);
  if (!/^WEBVTT(?:[\t ].*)?(?:\n|$)/.test(blocks.shift())) {
    throw new Error("This caption file needs a WEBVTT header.");
  }
  const segments = [];
  for (const block of blocks) {
    if (/^(?:NOTE|STYLE|REGION)(?:[ \t\n]|$)/.test(block)) continue;
    const lines = block.split("\n");
    if (!lines[0].includes("-->")) lines.shift(); // Optional cue identifier.
    const timing = /^(\S+)\s+-->\s+(\S+)(?:\s+.*)?$/.exec(lines.shift() || "");
    const start = timing ? timestamp(timing[1]) : NaN;
    const end = timing ? timestamp(timing[2]) : NaN;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      throw new Error("A caption has a missing or invalid time. Check its start and end times.");
    }
    const raw = lines.join("\n").trim();
    if (!raw) continue;
    // A named speaker applies to the whole cue only when it has a single voice span.
    const voices = [...raw.matchAll(/<v(?:\.[^\s.>]+)*\s+([^>]+)>/gi)];
    const segment = { start, end, text: cueText(raw) };
    if (voices.length === 1 && voices[0].index === 0 && !/<\/v>\s*\S/i.test(raw)) {
      segment.speaker = cueText(voices[0][1]);
    }
    if (segment.text) segments.push(segment);
  }
  if (!segments.length) throw new Error("This caption file has no spoken words. Try a transcript with at least one caption.");
  return segments;
}

function transcriptSource(content, label, requireVtt = false, identity) {
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("Add some interview text first.");
  }
  const text = content.replace(/^\uFEFF/, "");
  const captioned = requireVtt || /^WEBVTT(?:[\t \r\n]|$)/.test(text);
  const value = captioned ? { text, segments: readVtt(text) } : { text };
  return makeSource("transcript", "InterviewTranscript", label, value, identity);
}

export function fromText(text) {
  return transcriptSource(text, "Pasted interview");
}

async function fetchSample(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("The sample could not load. Try again or choose a file.");
  return response;
}

export async function loadSampleRecording({ signal } = {}) {
  const blob = await (await fetchSample(sampleClip, signal)).blob();
  return makeSource("video", "InterviewVideo", "Finding the platform", {
    blob, url: sampleClip, name: "station-interview.webm", duration: 12.588,
    width: 640, height: 360, poster: samplePoster,
  }, sampleClip + "#v1");
}

export async function loadSample({ signal } = {}) {
  const [video, captionFile] = await Promise.all([
    loadSampleRecording({ signal }),
    fetchSample(sampleCaptions, signal).then(r => r.blob()),
  ]);
  signal?.throwIfAborted();
  video.value.captions = sampleCaptions;
  const transcript = transcriptSource(await captionFile.text(), "Station interview transcript", true, sampleCaptions + "#v1");
  Object.assign(transcript.value, {
    originalBlob: captionFile,
    name: "station-interview.vtt",
    mediaType: "text/vtt",
  });
  transcript.provenance["prov:wasDerivedFrom"] = { "@id": video.provenance["@id"] };
  return [video, transcript];
}

// Use the browser's parser to distinguish video from audio-only containers such as MP4.
function readMedia(url, signal) {
  const element = document.createElement("video");
  element.preload = "metadata";
  return new Promise((resolve, reject) => {
    const clean = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      element.onloadedmetadata = element.ondurationchange = element.onseeked = element.onerror = null;
      element.removeAttribute("src");
      element.load();
    };
    const fail = message => {
      clean();
      reject(new Error(message));
    };
    const abort = () => { clean(); reject(signal.reason); };
    const timer = setTimeout(() => fail("This file did not open. Try a shorter clip or export an MP4, WebM, or WAV file."), 15000);
    if (signal?.aborted) { abort(); return; }
    signal?.addEventListener("abort", abort, { once: true });
    const finish = () => {
      const { duration, videoWidth: width, videoHeight: height } = element;
      if (!Number.isFinite(duration) || duration <= 0) return false;
      clean();
      resolve({ duration, width, height });
      return true;
    };
    element.onloadedmetadata = () => {
      if (finish()) return;
      // Some browser-recorded WebM files omit the duration header. Seeking to the
      // end lets the media parser discover the actual end timestamp from the file.
      element.ondurationchange = finish;
      element.onseeked = () => {
        if (!finish()) fail("This recording has no readable duration. Export a finished clip and try again.");
      };
      try {
        element.currentTime = Number.MAX_SAFE_INTEGER;
      } catch {
        fail("This recording has no readable duration. Export a finished clip and try again.");
      }
    };
    element.onerror = () => fail("Your browser could not read this recording. Try an MP4, WebM, or WAV file it can play.");
    element.src = url;
  });
}

export function isRecordingFile(file) {
  return /^(?:audio|video)\//i.test(file.type) || mediaExtension.test(file.name);
}

export async function loadFile(file, { signal } = {}) {
  if (!file?.size) throw new Error("This file is empty. Choose another file.");
  signal?.throwIfAborted();
  const isVtt = file.type === "text/vtt" || /\.vtt$/i.test(file.name);
  if (isVtt || /\.txt$/i.test(file.name) || file.type === "text/plain") {
    const text = await file.text();
    signal?.throwIfAborted();
    const source = transcriptSource(text, file.name, isVtt);
    Object.assign(source.value, {
      originalBlob: file,
      name: file.name,
      mediaType: file.type || (isVtt ? "text/vtt" : "text/plain"),
    });
    return source;
  }
  if (!isRecordingFile(file)) {
    throw new Error("Choose an audio or video recording, a .txt transcript, or a .vtt caption file.");
  }
  const url = URL.createObjectURL(file);
  try {
    const meta = await readMedia(url, signal);
    signal?.throwIfAborted();
    const isVideo = meta.width > 0 && meta.height > 0;
    return makeSource(isVideo ? "video" : "audio", isVideo ? "InterviewVideo" : "AudioRecording", file.name, {
      blob: file, url, name: file.name, ...meta,
    });
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

export function revisedTranscript(source, previous) {
  const type = namespace + "InterviewTranscript";
  if (source?.type !== type || previous?.type !== type || !previous.provenance?.["@id"]) {
    throw new Error("Choose an earlier transcript and supply its revised words.");
  }
  const revised = makeSource("transcript-" + crypto.randomUUID(), "InterviewTranscript", source.label + " (revised)", source.value);
  const recording = previous.provenance["prov:wasDerivedFrom"];
  if (recording) revised.provenance["prov:wasDerivedFrom"] = { "@id": recording["@id"] };
  revised.provenance["prov:wasRevisionOf"] = { "@id": previous.provenance["@id"] };
  return revised;
}

// Supporting files are retained as opaque bytes. A paper, slide deck or field
// note never enters a transcript or media reader just because of its extension.
export function supportingFile(file) {
  if (!(file instanceof Blob) || typeof file.name !== "string" || !file.name.trim()) {
    throw new Error("Choose a named file from your device.");
  }
  return makeSource("file-" + crypto.randomUUID(), "SupportingFile", file.name, {
    blob: file,
    name: file.name,
    mediaType: file.type || "application/octet-stream",
    size: file.size,
  });
}

export function downloadSupportingFile(source) {
  if (source?.type !== namespace + "SupportingFile" || !(source.value?.blob instanceof Blob)) {
    throw new Error("Choose a supporting file to download.");
  }
  const {blob, name} = source.value;
  // No document is embedded or navigated to. The download copy carries an inert MIME type.
  const url = URL.createObjectURL(blob.slice(0, blob.size, "application/octet-stream"));
  const link = document.createElement("a");
  link.download = name;
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// The workspace owns imported URLs until their source is replaced or removed.
export function releaseSource(source) {
  const url = source?.value?.url;
  if (typeof url === "string" && url.startsWith("blob:")) URL.revokeObjectURL(url);
}
