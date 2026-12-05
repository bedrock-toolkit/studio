import { outputChildren } from "./board-directories.js";
import { interviewArtifacts } from "./layers-ui.js";
import { folderTrail } from "./board-file-layout.js";

export const boardFileDragType = "application/x-brickbox-board-file";
export const boardFolderDragType = "application/x-brickbox-board-folder";
export const tileDragType = "application/x-brickbox-board-file-tile";

export function filesInBoardFolder(study, id) {
  return study.board.items
    .filter(
      (item) =>
        item.kind === "board-file" &&
        folderTrail(study.board, item).some((folder) => folder.id === id),
    )
    .map((item) => ({ key: fileKey(item.artifact), name: item.name, artifact: item.artifact }));
}

export function fileKey(artifact) {
  return artifact.provenance?.["@id"] || artifact.id;
}

// The drag identifies the exact artifact. A graph input slot such as "video"
// may be reused in another interview.
export function boardFiles(study) {
  const available = new Map();
  function include(artifact, name, group, run) {
    const key = fileKey(artifact);
    if (!available.has(key)) available.set(key, { key, artifact, name, group, run });
    else if (run) available.get(key).run = run;
  }
  for (const item of study.board.items) {
    if (item.kind === "board-file") {
      const group = folderTrail(study.board, item)
        .map((folder) => folder.title)
        .join(" / ");
      include(item.artifact, item.name, group || "On the board");
    }
  }
  for (const item of study.board.items) {
    if (!["flow-brick", "machine"].includes(item.kind)) continue;
    for (const output of item.outputs || []) {
      include(
        output.artifact,
        output.name,
        item.title || item.recipe?.name || "Output tray",
        output.run,
      );
      for (const child of outputChildren(output))
        include(child.artifact, child.name, output.name, output.run);
    }
  }
  for (const interview of study.interviews) {
    for (const entry of interviewArtifacts(interview)) {
      if (!entry.earlier && (entry.kind === "result" || !study.board.openFiles))
        include(entry.artifact, entry.artifact.value.name || entry.artifact.label, interview.name);
    }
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
        event.dataTransfer.effectAllowed = "copyMove";
      }
    : null;
}
