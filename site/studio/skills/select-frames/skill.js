const ns = "https://bedrock-toolkit.github.io/studio/studio/vocab#";
const aidTypes = new Set(
  ["InterviewTranscript", "SpeakerTurns", "PitchTrack"].map((type) => ns + type),
);
const identity = (a) => a?.provenance?.["@id"] || a?.id;
const time = (t, duration) => Number.isFinite(t) && t >= 0 && t <= duration;
const ids = (value) =>
  Array.isArray(value) &&
  value.every((id) => typeof id === "string" && id.length > 0) &&
  new Set(value).size === value.length;
const maxEncodedSize = 12 * 1024 * 1024;

function capturedPng(url) {
  const prefix = "data:image/png;base64,";
  if (!url.startsWith(prefix)) return false;
  const data = url.slice(prefix.length);
  if (
    data.length < 60 ||
    data.length % 4 !== 0 ||
    !/^iVBORw0KGgoAAAANSUhEUg[A-Za-z0-9+/]*={0,2}$/.test(data)
  )
    return false;
  // Validate both ends without decoding each picture again on every study reload.
  return atob(data.slice(-20)).endsWith("\x00\x00\x00\x00IEND\xae\x42\x60\x82");
}

function belongsTo(id, recordingId, byId) {
  const seen = new Set();
  while (id && !seen.has(id)) {
    if (id === recordingId) return true;
    seen.add(id);
    id = byId.get(id)?.provenance?.["prov:wasDerivedFrom"]?.["@id"];
  }
  return false;
}

// Only stored PNG pixels and named, same-recording evidence may enter the result.
export function checkSelection(input, selection, artifacts) {
  const { recordingId, name, frames, usedIds } = selection || {};
  if (input?.type !== ns + "InterviewVideo" || !recordingId || recordingId !== identity(input))
    throw Error("Connect the video used to choose these frames.");
  if (typeof name !== "string" || !name.trim() || name.trim().length > 120)
    throw Error("Give this frame selection a name of up to 120 characters.");
  if (!Array.isArray(frames) || !frames.length || frames.length > 24)
    throw Error("Choose between 1 and 24 frames.");
  const byId = new Map(artifacts.map((a) => [identity(a), a]));
  if (
    !ids(usedIds) ||
    usedIds.some((id) => !aidTypes.has(byId.get(id)?.type) || !belongsTo(id, recordingId, byId))
  )
    throw Error("Each transcript or pitch track must belong to this video in this interview.");
  const duration = input.value.duration;
  const perFrame = new Set();
  let encodedSize = 0;
  for (const f of frames) {
    if (
      !f ||
      !time(f.time, duration) ||
      (f.requestedTime != null && !time(f.requestedTime, duration))
    )
      throw Error("A selected time falls outside the video.");
    if (f.timeBasis != null && !["presentation", "playback"].includes(f.timeBasis))
      throw Error("Choose a video frame with a known time basis.");
    if (typeof f.url !== "string" || (encodedSize += f.url.length) > maxEncodedSize)
      throw Error("Keep the saved pictures under 12 MiB.");
    if (!capturedPng(f.url)) throw Error("Capture each selected frame as a local PNG.");
    if (f.usedIds != null) {
      if (!ids(f.usedIds) || f.usedIds.some((id) => !usedIds.includes(id)))
        throw Error("A frame cites an unknown transcript or pitch track.");
      f.usedIds.forEach((id) => perFrame.add(id));
    }
  }
  if (frames.every((f) => f.usedIds != null) && perFrame.size !== usedIds.length)
    throw Error("Only cite aids used to select a saved frame.");
}

export function run(input, { options, artifacts = [], signal } = {}) {
  signal?.throwIfAborted();
  checkSelection(input, options, artifacts);
  const { name, recordingId, usedIds, frames } = options;
  return {
    name: name.trim(),
    sourceId: recordingId,
    recordingId,
    usedIds: [...usedIds],
    unit: "seconds",
    frames: frames.map(({ time, requestedTime, timeBasis, url, usedIds }) => ({
      time,
      url,
      ...(requestedTime != null ? { requestedTime } : {}),
      ...(timeBasis ? { timeBasis } : {}),
      ...(usedIds ? { usedIds: [...usedIds] } : {}),
    })),
  };
}

export const referencedInputs = (value) => value.usedIds;
export const provenanceParameters = (value) => ({
  name: value.name,
  selectedTimes: value.frames.map((frame) => frame.time),
});
export const resultLabel = (value) => value.name;
