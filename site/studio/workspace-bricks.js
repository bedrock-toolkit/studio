// Display definitions live in Studio. The skill adapter still returns a portable value.
export const panels = new Map([
  ["InterviewVideo", "Video"],
  ["AudioRecording", "Audio recording"],
  ["InterviewTranscript", "Transcript"],
  ["SpeakerTurns", "Speaker turns"],
  ["SpeakerAttributions", "Speaker labels"],
  ["PitchTrack", "Voice pitch"],
  ["VideoFrames", "Still frames"],
  ["PoseTrack", "Body landmarks"],
  ["QuestionNotes", "Question notes"],
  ["CodedPassages", "Reviewed codes"],
  ["QuoteCollection", "Quotes"],
]);
export const defaultPresentation = {
  format: "brickbox.view/1",
  name: "Review interview",
  panels: [...panels.keys()],
  notes: true,
};
export function presentation(value) {
  if (
    value?.format !== defaultPresentation.format ||
    typeof value.name !== "string" ||
    !value.name.trim() ||
    value.name.trim().length > 72 ||
    typeof value.notes !== "boolean" ||
    !Array.isArray(value.panels) ||
    !value.panels.length ||
    value.panels.some((key) => !panels.has(key)) ||
    new Set(value.panels).size !== value.panels.length
  )
    throw Error("Choose a name and at least one item to show. Choose each item once.");
  return {
    format: value.format,
    name: value.name.trim(),
    panels: [...value.panels],
    notes: value.notes,
  };
}
export function readPresentation(study, node) {
  try {
    return presentation(study.active?.view.presentations?.[node.id]);
  } catch {
    return defaultPresentation;
  }
}

const make = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const button = (text, click, cls = "button") => {
  const b = make("button", text, cls);
  b.type = "button";
  b.addEventListener("click", click);
  return b;
};

export function closeButton(dismiss) {
  const close = button("", dismiss, "icon-button workspace-close");
  close.setAttribute("aria-label", "Close");
  close.title = "Close";
  const ns = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(ns, "svg");
  const use = document.createElementNS(ns, "use");
  icon.setAttribute("aria-hidden", "true");
  use.setAttribute("href", "#i-close");
  icon.append(use);
  close.append(icon);
  return close;
}

export function createWorkspaceWindow() {
  const box = make("dialog", "", "workspace-window");
  box.id = "workspace-dialog";
  box.setAttribute("aria-labelledby", "workspace-title");
  const header = make("header", "", "workspace-head"),
    title = make("h2");
  title.id = "workspace-title";
  title.tabIndex = -1;
  header.append(title, closeButton(() => box.close()));
  const body = make("div", "", "workspace-body");
  box.append(header, body);
  document.body.append(box);
  let onDismiss;
  const clear = () => {
    if (box.open) return;
    body.querySelectorAll("video,audio").forEach((m) => m.pause());
    body.replaceChildren();
    onDismiss?.();
    onDismiss = null;
  };
  box.addEventListener("close", clear);
  return {
    box,
    body,
    open(label, content, dismiss) {
      body.querySelectorAll("video,audio").forEach((m) => m.pause());
      title.textContent = label;
      body.replaceChildren(content);
      onDismiss = dismiss;
      if (!box.open) box.showModal();
      box.scrollTop = 0;
      title.focus({ preventScroll: true });
    },
    close() {
      if (box.open) box.close();
    },
  };
}

export function createViewEditor({ initial, inputs, from, save, download, editing = false }) {
  const form = make("form", "", "view-editor"),
    title = make("input"),
    name = make("label", "Brick name");
  title.required = true;
  title.maxLength = 72;
  title.value = initial.name;
  name.append(title);
  const inputLabel = make("label", "Connect this view to"),
    select = make("select");
  for (const [id, label] of inputs) select.append(new Option(label, id));
  if (from) select.value = from;
  inputLabel.append(select);
  const choices = make("fieldset");
  choices.append(make("legend", "Show in this view"));
  const checks = new Map();
  function draw(order) {
    choices.querySelectorAll("label").forEach((label) => label.remove());
    checks.clear();
    for (const key of order) {
      const label = make("label"),
        check = make("input");
      check.type = "checkbox";
      check.checked = initial.panels.includes(key);
      checks.set(key, check);
      label.append(check, document.createTextNode(panels.get(key)));
      choices.append(label);
    }
  }
  draw([...new Set([...initial.panels, ...panels.keys()])]);
  const notes = make("input");
  notes.type = "checkbox";
  notes.checked = initial.notes;
  const noteLabel = make("label");
  noteLabel.append(notes, document.createTextNode("Include research notes"));
  const pack = () =>
    presentation({
      format: "brickbox.view/1",
      name: title.value,
      panels: [...checks].filter(([, c]) => c.checked).map(([id]) => id),
      notes: notes.checked,
    });
  const message = make("p", "", "notice");
  message.hidden = true;
  message.setAttribute("role", "alert");
  function fail(err) {
    message.hidden = false;
    message.textContent = err.message || "This view could not be opened.";
  }
  const file = make("input");
  file.type = "file";
  file.accept = ".json,application/json";
  file.addEventListener("change", async () => {
    try {
      if (!file.files[0]) return;
      const spec = presentation(JSON.parse(await file.files[0].text()));
      initial = spec;
      title.value = spec.name;
      notes.checked = spec.notes;
      draw([...new Set([...spec.panels, ...panels.keys()])]);
      message.hidden = true;
    } catch (e) {
      fail(e instanceof SyntaxError ? Error("Choose a Brickbox view saved as a JSON file.") : e);
    }
  });
  const fileLabel = make("label", "Import view layout (.json)");
  fileLabel.append(file);
  const transfer = make("details", "", "details");
  transfer.append(
    make("summary", "Import or export layout"),
    fileLabel,
    button("Export layout", () => {
      try {
        download("view-brick.json", "application/json", JSON.stringify(pack(), null, 2) + "\n");
      } catch (e) {
        fail(e);
      }
    }),
  );
  form.append(name, inputLabel, choices, noteLabel, transfer, message);
  const submit = make("button", editing ? "Save view brick" : "Add view brick", "button primary");
  submit.type = "submit";
  form.append(submit);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    try {
      if (!select.value) throw Error("Add a recording or transcript first.");
      save(pack(), select.value);
    } catch (e) {
      fail(e);
    }
  });
  return form;
}
