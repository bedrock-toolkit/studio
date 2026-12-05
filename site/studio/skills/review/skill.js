// A review is an index of evidence. A caller chooses how to present the indexed artifacts.
export function run(input, { options = {}, signal } = {}) {
  signal?.throwIfAborted();
  const id = input.provenance?.["@id"] || input.id;
  const sourceId = options.sourceId || id;
  if (typeof sourceId !== "string" || !sourceId.trim() || !id)
    throw new Error("Choose material with a source identifier.");
  const entries = [
    { id, type: input.type, label: input.label || "Starting material" },
    ...(options.layers || []),
  ];
  const layers = new Map();
  for (const layer of entries) {
    if (
      !layer ||
      !["id", "type", "label"].every((key) => typeof layer[key] === "string" && layer[key].trim())
    )
      throw new Error("Each review layer needs its result identifier, type and name.");
    layers.set(layer.id, { id: layer.id, type: layer.type, label: layer.label });
  }
  return { sourceId, layers: [...layers.values()] };
}

export function referencedInputs(review) {
  return [review.sourceId, ...review.layers.map((layer) => layer.id)];
}
