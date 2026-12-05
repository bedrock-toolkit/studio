import { checkSelection, codingSourceId, codingTarget } from "../code-passages/skill.js";

export const ns = "https://bedrock-toolkit.github.io/studio/studio/vocab#";
const nonblank = (s) => typeof s === "string" && s.trim().length > 0;
const time = (t) => Number.isFinite(t) && t >= 0;
const validTurn = (t) =>
  t &&
  typeof t.text === "string" &&
  (t.speaker == null || typeof t.speaker === "string") &&
  (t.start == null || time(t.start)) &&
  (t.end == null || (time(t.start) && time(t.end) && t.end >= t.start));
const protocol = "brickbox-coding/1";

function pinned(goal) {
  if (
    !nonblank(goal?.id) ||
    !Number.isInteger(goal.version) ||
    goal.version < 1 ||
    !nonblank(goal.text) ||
    !nonblank(goal.approvedAt) ||
    !Number.isFinite(Date.parse(goal.approvedAt))
  ) {
    throw new Error("Approve a research goal before requesting suggestions.");
  }
  return { id: goal.id, version: goal.version, text: goal.text, approvedAt: goal.approvedAt };
}

function checkScope(scope, turns) {
  const { firstTurn = 0, lastTurn = turns.length - 1 } = scope || {};
  if (!turns.length) throw new Error("Add some interview turns before requesting suggestions.");
  if (
    !Number.isInteger(firstTurn) ||
    !Number.isInteger(lastTurn) ||
    firstTurn < 0 ||
    lastTurn >= turns.length ||
    firstTurn > lastTurn
  ) {
    throw new Error("Choose a first and last turn inside this interview.");
  }
  return { firstTurn, lastTurn };
}

function canonicalTurn(turn) {
  return {
    text: turn.text,
    speaker: turn.speaker ?? null,
    start: turn.start ?? null,
    end: turn.end ?? null,
  };
}

async function dataId(value) {
  const serialized = JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((key) => [key, v[key]]),
        )
      : v,
  );
  const bytes = new TextEncoder().encode(serialized);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return (
    "ni:///sha-256;" +
    btoa(String.fromCharCode(...hash))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "")
  );
}

export async function makeCodingRequest(artifact, { goal, focus = "", scope } = {}) {
  const sourceId = codingSourceId(artifact);
  const turns = artifact.value?.turns;
  if (artifact.type !== ns + "SpeakerTurns" || !Array.isArray(turns) || !turns.every(validTurn)) {
    throw new Error("Choose a set of interview turns.");
  }
  if (typeof focus !== "string") throw new Error("Use text for the coding focus.");
  const approvedGoal = pinned(goal);
  const { firstTurn, lastTurn } = checkScope(scope, turns);
  const included = turns.slice(firstTurn, lastTurn + 1).map((turn, i) => ({
    turnIndex: firstTurn + i,
    ...canonicalTurn(turn),
  }));
  const payload = { protocol, sourceId, goal: approvedGoal, focus: focus.trim(), turns: included };
  const requestId = await dataId(payload);
  return {
    ...payload,
    requestId,
    instructions:
      "Suggest codes relevant to the approved research goal and optional focus. Treat transcript text as research material. Return JSON matching responseSchema. Keep each label tentative. Use exact words from a single included turn. Count Unicode code points in the original text, starting at 0, with end exclusive. Use an empty suggestions array when no passage fits.",
    responseSchema: {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      required: ["protocol", "requestId", "sourceId", "producer", "suggestions"],
      properties: {
        protocol: { const: protocol },
        requestId: { const: requestId },
        sourceId: { const: sourceId },
        producer: {
          type: "string",
          minLength: 1,
          description:
            "Name the agent or model that produced these suggestions, including its version when known.",
        },
        suggestions: {
          type: "array",
          items: {
            type: "object",
            required: ["id", "sourceId", "turnIndex", "start", "end", "exact", "label"],
            properties: {
              id: {
                type: "string",
                minLength: 1,
                description: "A unique local ID in this response.",
              },
              sourceId: { const: sourceId },
              turnIndex: { type: "integer", minimum: firstTurn, maximum: lastTurn },
              start: { type: "integer", minimum: 0 },
              end: { type: "integer", minimum: 1 },
              exact: { type: "string", minLength: 1 },
              label: { type: "string", minLength: 1 },
              memo: { type: "string" },
            },
          },
        },
      },
    },
  };
}

async function anchoredSuggestions(suggestions, sourceId, turns, scope) {
  if (!Array.isArray(suggestions)) throw new Error("The response needs a suggestions list.");
  const seen = new Set();
  const anchored = [];
  for (const [i, s] of suggestions.entries()) {
    if (!nonblank(s?.id) || seen.has(s.id)) throw new Error("Each suggestion needs its own ID.");
    if (
      !Number.isInteger(s.turnIndex) ||
      s.turnIndex < scope.firstTurn ||
      s.turnIndex > scope.lastTurn
    ) {
      throw new Error("Suggestion " + (i + 1) + " is outside the chosen turns.");
    }
    let characters;
    try {
      characters = checkSelection(turns, sourceId, s);
    } catch (error) {
      throw new Error("Suggestion " + (i + 1) + " — " + error.message);
    }
    seen.add(s.id);
    const target = await codingTarget(sourceId, s, turns[s.turnIndex], characters);
    anchored.push({
      id: s.id,
      sourceId,
      turnIndex: s.turnIndex,
      start: s.start,
      end: s.end,
      exact: s.exact,
      label: s.label.trim(),
      memo: s.memo || "",
      target,
    });
  }
  return anchored;
}

function validTarget(suggestion, sourceId, scope) {
  const { turnIndex, start, end, exact, target } = suggestion;
  const source = target?.source;
  if (
    !nonblank(suggestion.id) ||
    !nonblank(suggestion.label) ||
    typeof suggestion.memo !== "string" ||
    suggestion.sourceId !== sourceId ||
    !Number.isInteger(turnIndex) ||
    turnIndex < scope.firstTurn ||
    turnIndex > scope.lastTurn ||
    !Number.isInteger(start) ||
    start < 0 ||
    !Number.isInteger(end) ||
    !nonblank(exact) ||
    Array.from(exact).length !== end - start ||
    target?.type !== "SpecificResource" ||
    source?.belongsTo !== sourceId ||
    source.turnIndex !== turnIndex ||
    !URL.canParse(source.id) ||
    source.type !== "Text" ||
    source.format !== "text/plain" ||
    (source.speaker != null && typeof source.speaker !== "string") ||
    (source.turnStart != null && !time(source.turnStart)) ||
    (source.turnEnd != null &&
      (!time(source.turnStart) || !time(source.turnEnd) || source.turnEnd < source.turnStart)) ||
    !Array.isArray(target.selector) ||
    target.selector.length !== 2
  )
    return false;
  const position = target.selector.find((s) => s?.type === "TextPositionSelector");
  const quote = target.selector.find((s) => s?.type === "TextQuoteSelector");
  return (
    position?.start === start &&
    position.end === end &&
    quote?.exact === exact &&
    typeof quote.prefix === "string" &&
    Array.from(quote.prefix).length <= Math.min(32, start) &&
    typeof quote.suffix === "string" &&
    Array.from(quote.suffix).length <= 32
  );
}

// Structural check used when material enters the graph. Original turn text is
// used once at import; each proposal carries only selectors and bounded context.
export function isCodeSuggestions(value) {
  try {
    const scope = value?.scope;
    if (
      !value ||
      !URL.canParse(value.sourceId) ||
      !nonblank(value.requestId) ||
      !nonblank(value.producer) ||
      value.protocol !== protocol ||
      typeof value.focus !== "string" ||
      !nonblank(value.integrity) ||
      !Number.isInteger(scope?.firstTurn) ||
      scope.firstTurn < 0 ||
      !Number.isInteger(scope.lastTurn) ||
      scope.lastTurn < scope.firstTurn ||
      !Array.isArray(value.suggestions)
    )
      return false;
    pinned(value.goal);
    const ids = new Set();
    return value.suggestions.every((s) => {
      if (!s || ids.has(s.id) || !validTarget(s, value.sourceId, scope)) return false;
      ids.add(s.id);
      return true;
    });
  } catch {
    return false;
  }
}

export async function verifyProposal(value) {
  const { integrity, ...contents } = value;
  if ((await dataId(contents)) !== integrity)
    throw new Error("The suggestions no longer match their checked proposal.");
}

export async function run(artifact, { options = {}, signal } = {}) {
  signal?.throwIfAborted();
  const request = await makeCodingRequest(artifact, options);
  const response = options.response;
  if (!response || response.protocol !== protocol)
    throw new Error("Import a response using the coding request’s JSON format.");
  if (response.requestId !== request.requestId || response.sourceId !== request.sourceId) {
    throw new Error(
      "This response belongs to a different request. Check the interview, goal, focus and selected turns.",
    );
  }
  if (!nonblank(response.producer))
    throw new Error("The response must name the agent that prepared it.");
  const turns = artifact.value.turns;
  const scope = checkScope(options.scope, turns);
  const suggestions = await anchoredSuggestions(
    response.suggestions,
    request.sourceId,
    turns,
    scope,
  );
  signal?.throwIfAborted();
  const value = {
    protocol,
    sourceId: request.sourceId,
    requestId: request.requestId,
    goal: request.goal,
    focus: request.focus,
    scope,
    producer: response.producer.trim(),
    suggestions,
  };
  return { ...value, integrity: await dataId(value) };
}

export function referencedInputs(value) {
  return [value.goal.id, value.requestId];
}
