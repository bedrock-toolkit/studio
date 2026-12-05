import { accepts, catalog, runSkill, typeLabel } from "./engine.js";

// These bricks run on a file alone. Bricks that ask a researcher to select
// passages or annotate a recording still open in the research board.
const automatic = [
  "audio",
  "transcribe",
  "pitch",
  "yin",
  "frames",
  "movement",
  "turns",
  "caption-file",
  "questions",
];
export const machineSkills = automatic.map((id) => catalog.find((skill) => skill.id === id));
const skills = new Map(machineSkills.map((skill) => [skill.id, skill]));

function recipe(id, name, sequence) {
  return { id, name, steps: sequence.map((skillId) => ({ skillId, keep: false })) };
}

export const starterMachines = [
  recipe("prepare", "Prepare an interview", ["audio", "transcribe"]),
  recipe("pitch", "Trace voice pitch", ["audio", "pitch"]),
  recipe("stills", "Take still frames", ["frames"]),
  recipe("questions", "Review interview questions", ["turns", "questions"]),
];

export function nextSkills(steps) {
  if (!steps.length) return machineSkills;
  const previous = skills.get(steps.at(-1)?.skillId);
  if (!previous) return [];
  return machineSkills.filter((skill) => accepts(skill.inputs, previous.output));
}

export function validateMachine(machine) {
  if (!machine || typeof machine.name !== "string" || !machine.name.trim())
    throw new Error("Give your machine a name.");
  if (!Array.isArray(machine.steps) || machine.steps.length === 0)
    throw new Error("Add a brick to your machine.");
  let previous;
  for (const step of machine.steps) {
    const current = skills.get(step?.skillId);
    if (!current) throw new Error("Choose a brick from the list.");
    if (previous && !accepts(current.inputs, previous.output)) {
      throw new Error(
        `${current.label} needs ${current.inputs.map(typeLabel).join(" or ").toLowerCase()}. ${previous.label} makes ${typeLabel(previous.output).toLowerCase()}.`,
      );
    }
    previous = current;
  }
}

// A sound file already made by the first brick can enter at the next brick.
export function entryIndex(machine, artifact) {
  if (!Array.isArray(machine?.steps)) return -1;
  return machine.steps.findIndex((step) => {
    const skill = skills.get(step?.skillId);
    return skill && accepts(skill.inputs, artifact?.type);
  });
}

export function acceptsFile(machine, artifact, startIndex = entryIndex(machine, artifact)) {
  const skill = skills.get(machine?.steps?.[startIndex]?.skillId);
  return Boolean(skill && accepts(skill.inputs, artifact?.type));
}

export async function runMachine(
  machine,
  input,
  {
    signal,
    startIndex = entryIndex(machine, input),
    onProgress = () => {},
    onOutput = () => {},
  } = {},
) {
  validateMachine(machine);
  if (!acceptsFile(machine, input, startIndex)) {
    const skill = skills.get(machine.steps[startIndex]?.skillId ?? machine.steps[0].skillId);
    throw new Error(
      `“${skill.label}” needs this kind of file: ${skill.inputs.map(typeLabel).join(" or ").toLowerCase()}.`,
    );
  }
  // The running copy keeps the choices the researcher made at the time of the drop.
  const steps = machine.steps.map(({ skillId, keep }) => ({ skillId, keep: keep === true }));
  let artifact = input;
  const lineage = [];
  for (let index = startIndex; index < steps.length; index++) {
    signal?.throwIfAborted();
    const { skillId, keep } = steps[index];
    const report = (fraction, message) => onProgress({ index, skillId, fraction, message });
    report(0, skills.get(skillId).label);
    artifact = await runSkill(skillId, artifact, { signal, onProgress: report });
    lineage.push(artifact.provenance);
    const final = index === steps.length - 1;
    if (keep || final) await onOutput({ index, skillId, artifact, final, lineage: [...lineage] });
  }
}
