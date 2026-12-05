export async function run(artifact, { signal } = {}) {
  signal?.throwIfAborted();
  if (artifact?.type !== "https://bedrock-toolkit.github.io/studio/studio/vocab#CodedPassages" ||
      !["AnnotationPage", "AnnotationCollection"].includes(artifact.value?.type) || !Array.isArray(artifact.value.items)) {
    throw new Error("Choose the coded passages you want to export.");
  }
  return { filename: "coded-passages.jsonld", mediaType: "application/ld+json",
    text: JSON.stringify(artifact.value, null, 2) + "\n" };
}
