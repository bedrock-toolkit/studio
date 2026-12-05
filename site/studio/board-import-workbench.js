import { addFrameFlow, addItem, newBoard } from "./board-model.js";
import { emptyFolderSize, fileSize, reflowFileFolders } from "./board-file-layout.js";
import { openMachineFiles } from "./machine-files.js";
import { starterMachines } from "./machine-runner.js";
import { releaseSource } from "./source.js";

const databaseName = "brickbox-machine-workbench";
const receiptKey = "imported-to-freeform-board-v1";
const sampleId = new URL("./samples/station-interview.webm#v1", import.meta.url).href;
const artifactId = ({ artifact }) => artifact.provenance?.["@id"] || artifact.id;

function requestValue(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function existingWorkbench() {
  // A fresh Studio should never create the retired workbench's database.
  if (indexedDB.databases && !(await indexedDB.databases()).some((db) => db.name === databaseName))
    return null;
  const request = indexedDB.open(databaseName);
  let missing = false;
  request.onupgradeneeded = () => {
    missing = true;
    request.transaction.abort();
  };
  try {
    return await requestValue(request);
  } catch (error) {
    if (missing) return null;
    throw error;
  }
}

function writeReceipt(database, studyId) {
  return new Promise((resolve, reject) => {
    const tx = database.transaction("desk", "readwrite");
    tx.objectStore("desk").put(studyId, receiptKey);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || Error("Could not record the board import."));
  });
}

function isEdited(recipe) {
  const preset = starterMachines.find((item) => item.id === recipe.id);
  return (
    !preset ||
    preset.name !== recipe.name ||
    preset.steps.length !== recipe.steps.length ||
    preset.steps.some(
      (step, index) =>
        step.skillId !== recipe.steps[index].skillId ||
        Boolean(step.keep) !== Boolean(recipe.steps[index].keep),
    )
  );
}

function lastEdge(board, coordinate, size) {
  return Object.values(board.positions).reduce(
    (edge, position) => Math.max(edge, position[coordinate] + (position[size] || 240)),
    0,
  );
}

function stageWorkbench(board, previous) {
  const staged = newBoard();
  const x = 32;
  let y = Math.ceil((lastEdge(board, "y", "height") + 96) / 16) * 16;
  const byFolder = new Map(),
    byRecipe = new Map();
  const loose = [];
  const known = new Set();
  for (const item of board.items) {
    if (item.kind === "board-file") known.add(artifactId(item));
    if (item.kind === "flow-brick")
      for (const output of item.outputs) known.add(artifactId(output));
  }
  const sampleUsed = previous.files.some((file) => file.run?.sourceId === sampleId);
  for (const file of previous.files) {
    const key = artifactId(file);
    if (known.has(key) || (key === sampleId && file.folderId === "interviews" && !sampleUsed))
      continue;
    known.add(key);
    if (file.folderId && previous.folders.some((folder) => folder.id === file.folderId)) {
      if (!byFolder.has(file.folderId)) byFolder.set(file.folderId, []);
      byFolder.get(file.folderId).push(file);
    } else if (file.machineId && previous.machines.some((recipe) => recipe.id === file.machineId)) {
      if (!byRecipe.has(file.machineId)) byRecipe.set(file.machineId, []);
      byRecipe.get(file.machineId).push(file);
    } else loose.push(file);
  }

  for (const folder of previous.folders) {
    const files = byFolder.get(folder.id) || [];
    if (!files.length && folder.id === "interviews" && folder.name === "My interviews") continue;
    const frame = addItem(
      staged,
      { kind: "file-folder", title: folder.name, parentId: null },
      { x, y, ...emptyFolderSize },
    );
    for (const { name, artifact } of files) {
      addItem(
        staged,
        { kind: "board-file", name, artifact, parentId: frame.id },
        { x, y, ...fileSize },
      );
    }
    reflowFileFolders(staged);
    y = lastEdge(staged, "y", "height") + 64;
  }
  for (const { name, artifact } of loose) {
    addItem(staged, { kind: "board-file", name, artifact, parentId: null }, { x, y, ...fileSize });
    y += fileSize.height + 16;
  }
  for (const recipe of previous.machines) {
    const outputs = (byRecipe.get(recipe.id) || [])
      .reverse()
      .map(({ name, artifact, run }) => ({ name, artifact, ...(run && { run }) }));
    if (!outputs.length && !isEdited(recipe)) continue;
    addFrameFlow(staged, { name: recipe.name, steps: recipe.steps, outputs }, { x, y });
    y = lastEdge(staged, "y", "height") + 64;
  }
  return staged;
}

// A saved board flag handles interruption between the two IndexedDB transactions.
// The receipt, written only after the board commits, also survives clearing the study.
export async function migrateSingleWorkbench(study, flush) {
  const original = study.board;
  const database = await existingWorkbench();
  if (!database) return false;
  let legacy, previous;
  const retained = new Set();
  try {
    if (await requestValue(database.transaction("desk").objectStore("desk").get(receiptKey)))
      return false;
    const head = await requestValue(
      database.transaction("desk").objectStore("desk").get("current"),
    );
    if (!head || study.board !== original) return false;
    const sourceGeneration = head.generation;
    if (original.workbenchImported !== sourceGeneration) {
      legacy = await openMachineFiles();
      previous = await legacy.read();
      if (!previous || study.board !== original) return false;
      if (original.workbenchImported !== sourceGeneration) {
        const staged = stageWorkbench(original, previous);
        for (const item of staged.items) {
          original.items.push(item);
          if (item.kind === "board-file") retained.add(item.artifact);
          if (item.kind === "flow-brick")
            for (const output of item.outputs) retained.add(output.artifact);
        }
        Object.assign(original.positions, staged.positions);
        original.workbenchImported = sourceGeneration;
        study.touch();
      }
    }
    if (!(await flush()) || study.board !== original) return false;
    await writeReceipt(database, study.id);
    return true;
  } finally {
    for (const file of previous?.files || [])
      if (!retained.has(file.artifact)) releaseSource(file.artifact);
    legacy?.close();
    database.close();
  }
}
