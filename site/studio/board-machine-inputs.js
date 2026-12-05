import { interviewArtifacts } from "./layers-ui.js";

export const boardFileDragType = "application/x-brickbox-board-file";

// Graph input slots like "video" can occur in every interview. A drag refers to
// the exact saved artifact, so changing the selection cannot change its contents.
export function boardMachineFiles(study) {
  const available = new Map();
  function include(artifact, name, group) {
    const key = artifact.provenance?.["@id"] || artifact.id;
    if (!available.has(key)) available.set(key, { key, artifact, name, group });
  }
  for (const interview of study.interviews) {
    for (const entry of interviewArtifacts(interview)) {
      if (!entry.earlier)
        include(entry.artifact, entry.artifact.value.name || entry.artifact.label, interview.name);
    }
  }
  for (const item of study.board.items) {
    if (item.kind !== "machine") continue;
    for (const output of item.outputs) include(output.artifact, output.name, item.recipe.name);
  }
  return [...available.values()];
}

export function setPileDrag(button, keys) {
  button.draggable = keys.length > 0;
  button.ondragstart = keys.length
    ? (event) => {
        event.dataTransfer.setData(
          boardFileDragType,
          keys.length === 1 ? keys[0] : JSON.stringify(keys),
        );
        event.dataTransfer.effectAllowed = "copy";
      }
    : null;
}
