import { createEvidenceLayers, attachEvidence } from "./views.js";
import { run as validateLabels } from "./skills/label-speakers/skill.js";

function make(tag, text = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
function control(text, click, className = "button") {
  const node = make("button", text);
  node.type = "button";
  node.className = className;
  node.addEventListener("click", click);
  return node;
}
function field(name, input) {
  const label = make("label");
  label.className = "coding-field";
  label.append(make("span", name), input);
  return label;
}
export function createSpeakerEditor(
  input,
  { artifacts = [], titleFor, assignments = [], onSave, onCancel } = {},
) {
  const sourceId = input.provenance?.["@id"] || input.id;
  const turns = input.value.turns;
  const labels = new Map(assignments.map((row) => [row.turnIndex, row.speaker]));
  const evidence = createEvidenceLayers(input, { artifacts, titleFor });
  const sheet = make("section");
  sheet.className = "coding-sheet";
  const form = make("div");
  form.className = "coding-form";
  const pick = make("select"),
    words = make("blockquote");
  words.className = "speaker-words";
  const name = make("input"),
    suggestions = make("datalist");
  suggestions.id = "speakers-" + crypto.randomUUID();
  name.setAttribute("list", suggestions.id);
  name.placeholder = "e.g. Participant A";
  const existing = make("p");
  existing.className = "coding-context";
  const status = make("p");
  status.setAttribute("role", "status");
  status.className = "coding-message";
  const previous = control("Previous turn", () => select(Number(pick.value) - 1));
  const next = control("Next turn", () => select(Number(pick.value) + 1));
  const nav = make("div");
  nav.className = "coding-actions";
  nav.append(previous, next);
  const count = make("p");
  function summary() {
    count.textContent = labels.size + " of " + turns.length + " turns labelled.";
    const known = new Set([...turns.map((t) => t.speaker), ...labels.values()].filter(Boolean));
    suggestions.replaceChildren(
      ...[...known].map((value) => {
        const option = make("option");
        option.value = value;
        return option;
      }),
    );
  }
  function select(index) {
    pick.value = index;
    const turn = turns[index];
    words.textContent = turn.text;
    existing.textContent = turn.speaker
      ? "Transcript label: " + turn.speaker
      : "The transcript has no speaker label for this turn.";
    name.value = labels.get(index) || "";
    previous.disabled = !index;
    next.disabled = index === turns.length - 1;
    evidence.seek(turn.start);
    status.textContent = "";
  }
  turns.forEach((turn, i) => {
    const item = make("option", i + 1 + ". " + turn.text.slice(0, 70));
    item.value = i;
    pick.append(item);
  });
  name.addEventListener("input", () => {
    if (name.value.trim()) labels.set(Number(pick.value), name.value.trim());
    else labels.delete(Number(pick.value));
    summary();
  });
  pick.addEventListener("change", () => select(Number(pick.value)));
  form.append(
    make("p", "Name the speaker for each turn you can identify. Leave uncertain turns blank."),
  );
  if (turns.length) {
    form.append(
      field("Turn", pick),
      words,
      existing,
      field("Speaker label", name),
      suggestions,
      nav,
      count,
    );
    select(0);
    summary();
  } else form.append(make("p", "There are no turns to label."));
  const finish = control(
    "Save speaker labels",
    () => {
      const choices = [...labels].map(([turnIndex, speaker]) => ({ turnIndex, speaker }));
      try {
        validateLabels(input, { options: { sourceId, assignments: choices } });
        onSave?.(choices);
      } catch (error) {
        status.textContent = error.message;
      }
    },
    "button primary",
  );
  const actions = make("div");
  actions.className = "coding-actions";
  actions.append(finish);
  if (onCancel) actions.append(control("Cancel", onCancel, "link-button"));
  form.append(status, actions);
  sheet.append(form);
  if (evidence.element) {
    attachEvidence(sheet, form, evidence.element, "Back to speaker labels");
  }
  return sheet;
}
