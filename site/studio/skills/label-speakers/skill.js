const ns = "https://bedrock-toolkit.github.io/studio/studio/vocab#";

export function run(input, { options = {}, signal } = {}) {
  signal?.throwIfAborted();
  const turns = input?.value?.turns;
  if (input?.type !== ns + "SpeakerTurns" || !Array.isArray(turns))
    throw new Error("Choose speaker turns before adding labels.");
  const sourceId = input.provenance?.["@id"] || input.id;
  if (!sourceId || !URL.canParse(sourceId) || sourceId !== options.sourceId)
    throw new Error("These labels need the same version of the turns. Open the speaker sheet again.");
  if (!Array.isArray(options.assignments))
    throw new Error("Choose which turns to label in the speaker sheet.");
  const seen = new Set();
  const attributions = options.assignments.map(({ turnIndex, speaker }) => {
    const turn = turns[turnIndex];
    if (!Number.isInteger(turnIndex) || turnIndex < 0 || !turn)
      throw new Error("Choose a turn from this transcript.");
    if (seen.has(turnIndex)) throw new Error("Choose one speaker label per turn.");
    seen.add(turnIndex);
    if (typeof speaker !== "string" || !speaker.trim())
      throw new Error("Enter a speaker name or leave the turn unlabelled.");
    const attribution = {
      turnIndex,
      speaker: speaker.trim(),
      target: {
        type: "SpecificResource",
        source: sourceId,
        selector: { type: ns + "TurnIndexSelector", value: turnIndex },
      },
    };
    if (Number.isFinite(turn.start) && turn.start >= 0) {
      attribution.start = turn.start;
      if (Number.isFinite(turn.end) && turn.end >= turn.start) attribution.end = turn.end;
    }
    return attribution;
  });
  return {
    "@context": {
      oa: "http://www.w3.org/ns/oa#",
      studio: ns,
      type: "@type",
      SpecificResource: "oa:SpecificResource",
      target: "oa:hasTarget",
      selector: "oa:hasSelector",
      value: "http://www.w3.org/1999/02/22-rdf-syntax-ns#value",
      source: { "@id": "oa:hasSource", "@type": "@id" },
      sourceId: { "@id": "http://purl.org/dc/terms/isPartOf", "@type": "@id" },
      attributions: { "@id": "studio:attributions", "@container": "@set" },
      turnIndex: "studio:turnIndex",
      speaker: "studio:speaker",
      start: "studio:turnStart",
      end: "studio:turnEnd",
    },
    type: ns + "SpeakerAttributions",
    sourceId,
    attributions: attributions.sort((a, b) => a.turnIndex - b.turnIndex),
  };
}
