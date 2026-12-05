import { addFrameFlow, addItem } from "./board-model.js";
import { fileSize, reflowFileFolders, snapFilePoint } from "./board-file-layout.js";
import { interviewArtifacts } from "./layers-ui.js";

export function seedFileBoard(study, recording) {
  const board = study.board;
  board.openFiles = true;
  if (recording) {
    addItem(
      board,
      { kind: "board-file", name: recording.value.name, artifact: recording },
      { x: 0, y: 112, ...fileSize },
    );
  }
  addFrameFlow(
    board,
    {
      name: "Prepare an interview",
      steps: [
        { skillId: "audio", keep: true },
        { skillId: "transcribe", keep: false },
      ],
    },
    { x: 256, y: 0 },
  );
  study.touch();
}

const fileExtensions = {
  AudioSamples: "wav",
  InterviewTranscript: "txt",
  PitchTrack: "csv",
  VideoFrames: "zip",
  CsvFile: "csv",
  JsonLdFile: "jsonld",
};
function restoredFilename(entry) {
  const { artifact } = entry;
  if (artifact.value.name || artifact.value.filename)
    return artifact.value.name || artifact.value.filename;
  const term = artifact.type.split("#").at(-1);
  const suffix =
    term === "InterviewTranscript" && artifact.value.segments?.length
      ? "vtt"
      : fileExtensions[term] || "json";
  const version = entry.earlier ? "-v" + entry.version : "";
  return (artifact.label || term) + version + "." + suffix;
}

// Preserve the original interview data used by the review tools. The tiles give
// each existing file an address on the board, including results of previous runs.
export function openInterviewFolders(board, interviews) {
  if (board.openFiles) return;
  let nextY = 0;
  for (const interview of interviews) {
    const files = interviewArtifacts(interview);
    if (!files.length) continue;
    const id = "folder:" + interview.id;
    if (board.items.some((item) => item.id === id)) continue;
    const anchor = board.positions[id] || { x: 0, y: nextY };
    delete board.positions[id];
    const folder = addItem(
      board,
      { kind: "file-folder", id, title: interview.name },
      snapFilePoint(anchor),
    );
    for (const entry of files) {
      // The board owns its own object URL even when the interview material is removed.
      let artifact = entry.artifact;
      if (artifact.value.blob instanceof Blob && artifact.value.url) {
        artifact = {
          ...artifact,
          value: { ...artifact.value, url: URL.createObjectURL(artifact.value.blob) },
        };
      }
      addItem(
        board,
        { kind: "board-file", parentId: folder.id, name: restoredFilename(entry), artifact },
        { ...anchor, ...fileSize },
      );
    }
    reflowFileFolders(board);
    // Keep the output edge in the original place; grow a wide folder to the left.
    const pos = board.positions[id];
    pos.x = Math.round((anchor.x + 224 - pos.width) / 16) * 16;
    nextY = Math.max(nextY, pos.y + pos.height + 64);
  }
  reflowFileFolders(board);
  board.openFiles = true;
}
