export async function saveFrameSelection(interview, selection, nodeId) {
  const source = [...interview.kit.sources.values()].find(
    (item) => item.provenance?.["@id"] === selection?.recordingId,
  );
  if (!source) throw Error("Choose a video from this interview.");
  const { id } = await interview.kit.saveSelectedFrames(source.id, selection, nodeId);
  return id;
}
