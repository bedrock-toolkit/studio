import { accepts, catalog, typeLabel } from "./engine.js";
import { interviewArtifacts } from "./layers-ui.js";
import { boardFiles } from "./board-file-inputs.js";

const canonical = (artifact) => artifact.provenance?.["@id"] || artifact.id;

// Legacy review editors use an interview-local address. Keep that address
// separate from the file's stable identity, which follows it across the board.
function attachForReview(study, file) {
  const identity = canonical(file.artifact);
  const runs = study.board.items
    .filter((item) => item.kind === "flow-brick")
    .flatMap((item) => item.outputs);
  const byOutput = new Map(
    runs.map((output) => [canonical(output.artifact), output.run?.sourceId]),
  );
  const ancestors = new Set([identity]);
  let parent =
    byOutput.get(identity) ||
    file.artifact.provenance?.["prov:wasDerivedFrom"]?.["@id"];
  while (parent && !ancestors.has(parent)) {
    ancestors.add(parent);
    parent = byOutput.get(parent);
  }
  let related;
  for (const interview of study.interviews) {
    for (const entry of interviewArtifacts(interview)) {
      if (entry.canonical === identity && !entry.earlier)
        return { interview, from: entry.id };
      if (ancestors.has(entry.canonical)) related = interview;
    }
  }
  const root = [...ancestors].at(-1);
  related ||= study.interviews.find((record) => record.view.boardRoot === root);
  const input = {
    ...file.artifact,
    id: "board-source-" + crypto.randomUUID(),
    label: file.name,
  };
  if (
    input.value.blob instanceof Blob &&
    /#(InterviewVideo|AudioRecording)$/.test(input.type)
  ) {
    input.value = {
      ...input.value,
      url: URL.createObjectURL(input.value.blob),
    };
  }
  try {
    if (related)
      study.addMaterial([input], { interviewId: related.id, starter: false });
    else {
      related = study.addInterview({
        name: file.name,
        sources: [input],
        starter: false,
      });
      related.view.boardRoot = root;
    }
  } catch (error) {
    if (input.value.url && input.value.url !== file.artifact.value.url)
      URL.revokeObjectURL(input.value.url);
    throw error;
  }
  return { interview: related, from: input.id };
}

export function addReviewBrick({
  study,
  skillId,
  openDialog,
  closeDialog,
  announce,
  onAdded,
  input,
}) {
  const method = catalog.find((entry) => entry.id === skillId);
  const files = boardFiles(study).filter((file) =>
    accepts(method.inputs, file.artifact.type),
  );
  function add(file) {
    try {
      closeDialog();
      const { interview, from } = attachForReview(study, file);
      study.activate(interview.id);
      const id = interview.kit.add(skillId, from);
      onAdded(interview, id);
    } catch (error) {
      announce(error.message);
    }
  }
  const selected =
    input &&
    files.find((file) => canonical(file.artifact) === canonical(input));
  if (selected) return add(selected);
  const box = document.createElement("div");
  box.className = "board-choice-list";
  if (!files.length) {
    const hint = document.createElement("p");
    hint.textContent =
      "This brick needs " +
      method.inputs.map(typeLabel).join(" or ").toLowerCase() +
      ". Add a file or run a brick that makes one.";
    box.append(hint);
  }
  for (const file of files) {
    const pick = document.createElement("button");
    pick.type = "button";
    pick.className = "board-choice";
    const sameName =
      files.filter((other) => other.name === file.name).length > 1;
    pick.textContent = sameName ? file.name + " · " + file.group : file.name;
    pick.onclick = () => add(file);
    box.append(pick);
  }
  openDialog("Choose a file for " + method.label, box);
}
