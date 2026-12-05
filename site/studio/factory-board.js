import { accepts, namespace, runSkill } from "./engine.js";
import { supportingFile } from "./source.js";
import { machineSkills } from "./machine-runner.js";
import { importMachineFile, machineBlob, machineFilename } from "./machine-files.js";
import { getFactoryBrick, listFactoryBricks, runFactoryBrick } from "./factory-registry.js";

// The shelf describes files by extension. Built-in readers still check the
// actual contents before using a transcript, a recording or a table.
const stored = new Map();
const builtins = new Map(machineSkills.map((skill) => [skill.id, skill]));
const exported = {
  AudioSamples: ["wav"],
  InterviewTranscript: ["vtt", "txt"],
  SpeakerTurns: ["json"],
  PitchTrack: ["csv"],
  QuestionNotes: ["json"],
  PoseTrack: ["json"],
};
const video = ["mp4", "webm", "mov", "m4v", "ogv", "mpeg", "mpg"];
const audio = ["wav", "mp3", "m4a", "flac", "aac", "oga", "opus", "ogg"];
const term = (type) => type?.split("#").at(-1);
const soundInput = (skill) => skill?.inputs.includes(namespace + "AudioSamples");

export async function loadFactoryShelf() {
  const bricks = await listFactoryBricks();
  stored.clear();
  for (const brick of bricks) stored.set(brick.id, brick);
}

function customMethod(pkg) {
  return {
    id: pkg.id,
    label: pkg.name,
    tool: pkg.author || "Brick Factory",
    author: pkg.author,
    description: pkg.description,
    family: "Your bricks",
    color: "mint",
    inputs: pkg.accepts.map((ext) => "." + ext),
    output: "." + pkg.produces,
  };
}

export const installedBoardBricks = () => [...stored.values()].map(customMethod);
export const isInstalledBrick = (id) => stored.has(id);
export { getFactoryBrick };

export function brickMethod(item) {
  const pkg = item.factory || stored.get(item.skillId);
  return pkg ? customMethod(pkg) : builtins.get(item.skillId);
}

function readsExtension(skill, extension) {
  const types = [];
  if (video.includes(extension)) types.push("InterviewVideo");
  if (audio.includes(extension)) types.push("AudioRecording", "AudioSamples");
  if (extension === "vtt" || extension === "srt") types.push("InterviewTranscript");
  return types.some((type) => accepts(skill.inputs, namespace + type));
}

export function canJoinBricks(parent, child) {
  const source = parent.factory || stored.get(parent.skillId);
  const target = child.factory || stored.get(child.skillId);
  const before = brickMethod(parent),
    after = brickMethod(child);
  if (!before || !after) return false;
  if (target) {
    const extensions = source ? [source.produces] : exported[term(before.output)] || [];
    return extensions.some((ext) => target.accepts.includes(ext));
  }
  return source ? readsExtension(after, source.produces) : accepts(after.inputs, before.output);
}

export function brickAccepts(item, artifact, name) {
  const pkg = item.factory || stored.get(item.skillId);
  if (pkg) {
    if (term(artifact.type) === "VideoFrames") return false;
    const filename = name || machineFilename(artifact);
    return pkg.accepts.includes(filename.match(/\.([^./\\]+)$/)?.[1]?.toLowerCase());
  }
  const skill = brickMethod(item);
  return Boolean(
    skill &&
      (accepts(skill.inputs, artifact.type) ||
        (soundInput(skill) && artifact.type === namespace + "AudioRecording")),
  );
}

const allowed = new Set();
function confirmEmbeddedBrick(pkg, signal) {
  if (stored.has(pkg.id) || allowed.has(pkg.id)) return;
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const dialog = document.createElement("dialog");
    dialog.className = "factory-consent";
    const title = document.createElement("h2");
    title.textContent = "Run " + pkg.name + "?";
    dialog.setAttribute("aria-label", title.textContent);
    const text = document.createElement("p");
    text.textContent =
      "This project includes a custom brick" +
      (pkg.author ? " by " + pkg.author : "") +
      ". Running it gives its code the file you chose.";
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Read the brick’s instructions";
    const dossier = document.createElement("pre");
    dossier.textContent = pkg.markdown;
    details.append(summary, dossier);
    const cancel = document.createElement("button"),
      run = document.createElement("button");
    cancel.textContent = "Cancel";
    run.textContent = "Run brick";
    cancel.className = "button";
    run.className = "button primary";
    dialog.append(title, text, details, cancel, run);
    const abort = () => dialog.close();
    signal?.addEventListener("abort", abort, { once: true });
    cancel.onclick = abort;
    run.onclick = () => dialog.close("run");
    dialog.addEventListener(
      "close",
      () => {
        signal?.removeEventListener("abort", abort);
        dialog.remove();
        if (dialog.returnValue !== "run" || signal?.aborted)
          return reject(new Error("Brick stopped."));
        allowed.add(pkg.id);
        resolve();
      },
      { once: true },
    );
    document.body.append(dialog);
    dialog.showModal();
  });
}

export async function runBoardBrick(item, input, context = {}) {
  const pkg = item.factory;
  if (!pkg) {
    // A disk WAV and an in-memory sound result can enter the same audio brick.
    // Decode at the boundary, keeping the original file as the recorded input.
    if (soundInput(brickMethod(item)) && input.type === namespace + "AudioRecording") {
      const decoded = await runSkill("audio", input, {
        signal: context.signal,
        onProgress: context.onProgress,
      });
      return runSkill(item.skillId, { ...decoded, provenance: input.provenance }, context);
    }
    return runSkill(item.skillId, input, context);
  }
  await confirmEmbeddedBrick(pkg, context.signal);
  const name = context.filename || machineFilename(input);
  const bytes = await machineBlob(input);
  const file = new File([bytes], name, { type: bytes.type });
  context.onProgress?.(0, "Reading file…");
  const started = new Date().toISOString();
  const result = await runFactoryBrick(pkg, file, context);
  // An empty result (for example, no matches) is still a file the user can keep.
  const artifact = result.size ? await importMachineFile(result) : supportingFile(result);
  artifact.id = artifact.provenance["@id"];
  artifact.provenance["prov:wasDerivedFrom"] = { "@id": input.provenance?.["@id"] || input.id };
  artifact.provenance["prov:wasGeneratedBy"] = {
    "@id": "urn:uuid:" + crypto.randomUUID(),
    "prov:used": [{ "@id": "urn:brickbox:" + pkg.id }],
    "prov:startedAtTime": started,
    "prov:endedAtTime": new Date().toISOString(),
  };
  context.onProgress?.(1, "File ready");
  return artifact;
}
