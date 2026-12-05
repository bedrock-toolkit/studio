import { codingSourceId } from "./skills/code-passages/skill.js";
import { makeCodingRequest, run as importResponse } from "./skills/propose-codes/skill.js";
import { reviewedChoices } from "./skills/review-codes/skill.js";

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function action(text, fn, primary = false) {
  const node = el("button", text, primary ? "button primary" : "button");
  node.type = "button";
  node.addEventListener("click", fn);
  return node;
}
function field(name, control) {
  const label = el("label", "", "coding-field");
  const caption = el("span", name);
  caption.id = "coding-" + crypto.randomUUID();
  control.setAttribute("aria-labelledby", caption.id);
  label.append(caption, control);
  return label;
}
function status() {
  const box = el("p", "", "coding-message");
  box.setAttribute("role", "status");
  return box;
}
function downloadJson(name, data) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2) + "\n"], { type: "application/json" }),
  );
  const anchor = el("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}
function rangeField(title, min, max, current) {
  const input = el("input");
  Object.assign(input, {
    type: "number",
    min: String(min),
    max: String(max),
    step: "1",
    value: String(current),
  });
  return { input, label: field(title, input) };
}

export function createProposalEditor(
  artifact,
  { goal, initial = {}, onRequest, onSave, onCancel } = {},
) {
  const sheet = el("section", "", "coding-sheet");
  const message = status();
  const pinnedGoal = initial.goal || goal;
  const count = artifact.value.turns.length;
  if (!pinnedGoal || !count) {
    sheet.append(
      el(
        "p",
        !pinnedGoal
          ? "Approve a research goal in the study before you request suggestions."
          : "Add a transcript with at least one turn to request suggestions.",
      ),
    );
    if (onCancel) sheet.append(action("Back", onCancel));
    return sheet;
  }
  sheet.append(el("h3", "Research goal · version " + pinnedGoal.version), el("p", pinnedGoal.text));
  const focus = el("textarea");
  focus.rows = 2;
  focus.value = initial.focus || "";
  const from = rangeField("First turn to include", 1, count, (initial.scope?.firstTurn ?? 0) + 1);
  const to = rangeField(
    "Last turn to include",
    1,
    count,
    (initial.scope?.lastTurn ?? count - 1) + 1,
  );
  if (initial.goal && goal && initial.goal.id !== goal.id) {
    focus.readOnly = from.input.readOnly = to.input.readOnly = true;
    sheet.append(
      el(
        "p",
        "This request keeps its original goal and turns. You can still import the matching response.",
      ),
    );
  }
  const range = el("div", "", "coding-agent-range");
  range.append(from.label, to.label);
  const scopeOptions = () => ({
    goal: pinnedGoal,
    focus: focus.value,
    scope: { firstTurn: from.input.valueAsNumber - 1, lastTurn: to.input.valueAsNumber - 1 },
  });
  const download = action("Download agent request", async () => {
    try {
      const options = scopeOptions();
      const request = await makeCodingRequest(artifact, options);
      onRequest?.(options);
      downloadJson("coding-request.json", request);
      message.textContent =
        "Request saved. Give it to your chosen agent, then import its JSON response here.";
    } catch (error) {
      message.textContent = error.message;
    }
  });
  const reply = el("textarea");
  reply.rows = 5;
  reply.spellcheck = false;
  if (initial.response) reply.value = JSON.stringify(initial.response, null, 2);
  const file = el("input");
  file.type = "file";
  file.accept = ".json,application/json";
  file.addEventListener("change", async () => {
    try {
      if (!file.files[0]) return;
      const text = await file.files[0].text();
      // Keep pasted material intact when a selected file can't be read as JSON.
      JSON.parse(text);
      reply.value = text;
      message.textContent = "Response loaded. Import it to check the source and selected words.";
    } catch {
      message.textContent =
        "That file could not be read as JSON. Choose the agent’s response file.";
    }
  });
  const save = action(
    "Import suggestions",
    async () => {
      try {
        let response;
        try {
          response = JSON.parse(reply.value);
        } catch {
          throw new Error("Choose a JSON response file or paste valid JSON below.");
        }
        const options = { ...scopeOptions(), response };
        await importResponse(artifact, { options });
        onSave?.(options);
      } catch (error) {
        message.textContent = error.message;
      }
    },
    true,
  );
  sheet.append(
    field("Coding focus (optional)", focus),
    range,
    el(
      "p",
      "The request contains the goal and exact words from these turns. You decide which agent receives the file.",
    ),
    download,
    el("h3", "Bring back the response"),
    field("Choose response file", file),
    field("Or paste response JSON", reply),
    message,
    save,
  );
  if (onCancel) sheet.append(action("Back", onCancel));
  return sheet;
}

function sourcePassage(turn, suggestion) {
  const quote = el("blockquote", "", "coding-agent-passage");
  const selector = suggestion.target.selector.find((s) => s.type === "TextQuoteSelector");
  const chars = turn && Array.from(turn.text);
  const original =
    chars && chars.slice(suggestion.start, suggestion.end).join("") === suggestion.exact;
  const before = original ? chars.slice(0, suggestion.start).join("") : selector.prefix;
  const after = original ? chars.slice(suggestion.end).join("") : selector.suffix;
  quote.append(before, el("mark", suggestion.exact), after);
  return quote;
}

export function createProposalSummary(artifact) {
  const value = artifact.value;
  const panel = el("section", "", "coding-sheet");
  panel.append(
    el(
      "h3",
      value.suggestions.length + (value.suggestions.length === 1 ? " suggestion" : " suggestions"),
    ),
    el("p", "Response from " + value.producer + " · Goal v" + value.goal.version),
    el("p", value.goal.text),
  );
  if (value.focus) panel.append(el("p", "Coding focus · " + value.focus));
  if (!value.suggestions.length) {
    panel.append(el("p", "The response contained no suggested passages."));
    return panel;
  }
  const list = el("ul", "", "coding-list");
  for (const s of value.suggestions) {
    const row = el("li", "", "coding-entry");
    row.append(el("strong", s.label), el("q", s.exact), el("span", "Turn " + (s.turnIndex + 1)));
    if (s.memo) row.append(el("p", s.memo));
    list.append(row);
  }
  panel.append(list);
  return panel;
}

export function createProposalReview(
  artifact,
  { source, initial = {}, onDraft, onSave, onCancel } = {},
) {
  const value = artifact.value;
  const proposalId = codingSourceId(artifact);
  const events =
    initial.proposalId === proposalId && Array.isArray(initial.decisions)
      ? initial.decisions.map((e) => ({ ...e }))
      : [];
  const picks = new Map(events.map((e) => [e.suggestionId, e]));
  const edits = new Set();
  const sheet = el("section", "", "coding-sheet");
  const message = status();
  const counter = el("p", "", "coding-review-count");
  function count() {
    counter.textContent = picks.size + " of " + value.suggestions.length + " reviewed";
  }
  count();
  sheet.append(
    el(
      "p",
      "Suggested by " +
        value.producer +
        " for goal v" +
        value.goal.version +
        " · " +
        value.goal.text,
    ),
  );
  if (value.focus) sheet.append(el("p", "Focus · " + value.focus));
  sheet.append(counter);
  const list = el("ol", "", "coding-list");
  for (const suggestion of value.suggestions) {
    const row = el("li", "", "coding-agent-row");
    const id = suggestion.id;
    const turn =
      source && codingSourceId(source) === value.sourceId
        ? source.value.turns?.[suggestion.turnIndex]
        : null;
    const decision = el("p", "", "coding-verdict");
    const form = el("div", "", "coding-sheet");
    const title = el("input");
    const memo = el("textarea");
    memo.rows = 2;
    const controls = el("div", "", "coding-actions");
    function refresh() {
      const latest = picks.get(id);
      const names = { accept: "Accepted", reject: "Rejected", edit: "Edited" };
      decision.textContent = latest
        ? names[latest.action] +
          (latest.action === "edit"
            ? " · " + latest.label + (latest.memo ? " · " + latest.memo : "")
            : "")
        : "Needs your decision";
      form.hidden = !edits.has(id);
      count();
    }
    function choose(action, extra = {}) {
      const event = { suggestionId: id, action, at: new Date().toISOString(), ...extra };
      events.push(event);
      picks.set(id, event);
      onDraft?.({ proposalId, decisions: events.map((item) => ({ ...item })) });
      edits.delete(id);
      refresh();
      message.textContent = decision.textContent;
      if (history.open) redrawHistory();
    }
    const edit = action("Edit", () => {
      const latest = picks.get(id);
      title.value = latest?.action === "edit" ? latest.label : suggestion.label;
      memo.value = latest?.action === "edit" ? latest.memo : suggestion.memo;
      edits.add(id);
      refresh();
      title.focus();
    });
    controls.append(
      action("Accept", () => choose("accept")),
      edit,
      action("Reject", () => choose("reject")),
    );
    form.append(
      field("Edited code label", title),
      field("Edited memo", memo),
      action("Keep edited code", () => {
        if (!title.value.trim()) {
          message.textContent = "Give the edited suggestion a code label.";
          title.focus();
          return;
        }
        choose("edit", { label: title.value.trim(), memo: memo.value });
        edit.focus();
      }),
    );
    row.append(
      el("h4", suggestion.label),
      el(
        "p",
        [suggestion.target.source.speaker, "Turn " + (suggestion.turnIndex + 1)]
          .filter(Boolean)
          .join(" · "),
      ),
      sourcePassage(turn, suggestion),
    );
    if (suggestion.memo) row.append(el("p", "Agent memo · " + suggestion.memo));
    row.append(decision, controls, form);
    list.append(row);
    refresh();
  }
  if (!value.suggestions.length)
    sheet.append(el("p", "The response has no suggestions. Finish to keep an empty set of codes."));
  sheet.append(
    list,
    message,
    action(
      "Finish review",
      () => {
        if (edits.size) {
          message.textContent = "Save each edited code or choose Accept or Reject.";
          return;
        }
        try {
          const options = { proposalId, decisions: events.map((e) => ({ ...e })) };
          reviewedChoices(artifact, options);
          onSave?.(options);
        } catch (error) {
          message.textContent = error.message;
        }
      },
      true,
    ),
  );
  const history = el("details", "", "details");
  const ledger = el("ol", "", "coding-list");
  history.append(el("summary", "Decision history"), ledger);
  function redrawHistory() {
    if (!history.open) return;
    ledger.replaceChildren();
    for (const event of events) {
      const item = value.suggestions.find((s) => s.id === event.suggestionId);
      ledger.append(
        el(
          "li",
          (item?.label || event.suggestionId) +
            " · " +
            event.action +
            " · " +
            event.at +
            (event.action === "edit"
              ? " · " + event.label + (event.memo ? " · " + event.memo : "")
              : ""),
        ),
      );
    }
    if (!events.length) ledger.append(el("li", "Your decisions will appear here."));
  }
  history.addEventListener("toggle", redrawHistory);
  sheet.append(history);
  if (onCancel) sheet.append(action("Back", onCancel));
  return sheet;
}
