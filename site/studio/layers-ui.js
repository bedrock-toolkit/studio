import { catalog } from "./engine.js";

const methods = new Map(catalog.map((method) => [method.id, method]));
const identity = (artifact) => artifact?.provenance?.["@id"] || artifact?.id;

// Keep a version's graph address (for wiring) separate from the canonical
// identifier cited by its descendants. Each archived run keeps its own parents.
export function interviewArtifacts(interview) {
  const { sources, nodes, history } = interview.kit;
  const superseded = new Set(
    [...sources.values()].map((s) => s.provenance?.["prov:wasRevisionOf"]?.["@id"]),
  );
  const entries = [];
  const archivedInputs = new Map();
  for (const artifact of sources.values()) {
    // Older kits also exposed a saved result as a named source for another brick.
    // Keep that graph address available without listing the result as an uploaded file.
    const canonical = identity(artifact);
    if (history.has(artifact.id) || history.has(canonical)) {
      archivedInputs.set(history.has(canonical) ? canonical : artifact.id, artifact.id);
      continue;
    }
    entries.push({
      kind: "file",
      id: artifact.id,
      canonical: identity(artifact),
      artifact,
      earlier: superseded.has(identity(artifact)),
    });
  }
  const versions = new Map();
  function addResult(id, nodeId, skillId, artifact, earlier) {
    const version = (versions.get(nodeId) || 0) + 1;
    versions.set(nodeId, version);
    entries.push({
      kind: "result",
      id,
      nodeId,
      canonical: identity(artifact),
      inputId: archivedInputs.get(id),
      artifact,
      method: methods.get(skillId),
      earlier,
      version,
    });
  }
  for (const run of history.values())
    addResult(run.id, run.nodeId, run.skillId, run.artifact, true);
  for (const node of nodes) {
    if (node.output) addResult(node.id, node.id, node.skillId, node.output, false);
  }
  return entries;
}

export function artifactAncestry(entry, byId, relation) {
  const chain = [];
  const seen = new Set();
  while (entry && !seen.has(entry.canonical)) {
    chain.push(entry);
    seen.add(entry.canonical);
    entry = byId.get(entry.artifact.provenance[relation]?.["@id"]);
  }
  return chain;
}

export function provenanceGraph(entries, chosen) {
  const byId = new Map(entries.map((entry) => [entry.canonical, entry]));
  const seen = new Set();
  const graph = [];
  function visit(entry) {
    if (!entry || seen.has(entry.canonical)) return;
    seen.add(entry.canonical);
    const p = entry.artifact.provenance;
    for (const ref of [
      p["prov:wasDerivedFrom"],
      p["prov:wasRevisionOf"],
      ...(p["prov:wasGeneratedBy"]?.["prov:used"] || []),
    ]) {
      visit(byId.get(ref?.["@id"]));
    }
    graph.push(p);
  }
  visit(chosen);
  return {
    "@context": { prov: "http://www.w3.org/ns/prov#", schema: "https://schema.org/" },
    "@graph": graph,
  };
}
