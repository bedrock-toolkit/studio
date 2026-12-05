import { machineSkills, nextSkills, validateMachine } from "./machine-runner.js";

const skillById = new Map(machineSkills.map((skill) => [skill.id, skill]));
function el(tag, text = "", cls = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = cls;
  return node;
}
function makeButton(label, fn) {
  const button = el("button", label, "button");
  button.type = "button";
  button.onclick = fn;
  return button;
}

export function createMachineEditor(recipe, { onSave, extraAction }) {
  const draft = structuredClone(recipe);
  const form = el("form");
  form.className = "machine-editor";
  const field = el("label", "Machine name");
  const name = el("input");
  name.required = true;
  name.maxLength = 100;
  name.value = draft.name;
  field.append(name);
  form.append(field);
  const chain = el("div", "", "recipe-chain"),
    add = el("select");
  const addLabel = el("label", "Add a brick");
  addLabel.append(add);
  const error = el("p");
  error.setAttribute("role", "alert");
  const done = el("button", "Save machine", "button primary");
  done.type = "submit";
  function update() {
    chain.replaceChildren(
      ...draft.steps.map((step, index) => {
        const row = el("div", "", "recipe-step");
        row.append(el("strong", skillById.get(step.skillId).label));
        if (index === draft.steps.length - 1)
          row.append(
            makeButton("Remove last brick", () => {
              draft.steps.pop();
              update();
            }),
          );
        return row;
      }),
    );
    const choices = nextSkills(draft.steps);
    add.replaceChildren(
      new Option(choices.length ? "Choose a brick…" : "This brick finishes the chain", ""),
      ...choices.map((skill) => new Option(skill.label, skill.id)),
    );
    add.disabled = !choices.length;
  }
  add.onchange = () => {
    if (add.value) draft.steps.push({ skillId: add.value, keep: false });
    update();
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    draft.name = name.value.trim();
    try {
      validateMachine(draft);
    } catch (failure) {
      error.textContent = failure.message;
      return;
    }
    onSave(draft, event.submitter?.value === "extra");
  };
  form.append(chain, addLabel, error, done);
  if (extraAction) {
    const extra = el("button", extraAction, "button");
    extra.type = "submit";
    extra.value = "extra";
    form.append(extra);
  }
  update();
  return form;
}
