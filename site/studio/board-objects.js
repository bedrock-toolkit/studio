import { catalog } from "./engine.js";
import { addItem, imageItem, place, removeItem, updateItem } from "./board-model.js";

const kinds = {
  note: "Sticky note",
  title: "Title",
  text: "Text",
  image: "Image",
  section: "Frame",
  utility: "Study tool",
  "flow-brick": "Brick",
  "file-folder": "Folder",
  "board-file": "File",
};
export function boardObjectKind(item) {
  return kinds[item.kind];
}
const tools = {
  study: { name: "Study book", symbol: "book" },
  goal: { name: "Research goal", symbol: "inspect" },
  findings: { name: "Study findings", symbol: "findings" },
  results: { name: "Compare results", symbol: "layers" },
};
export const boardColors = {
  gold: "Butter yellow",
  pink: "Rose",
  mint: "Mint",
  sky: "Sky blue",
  lavender: "Lavender",
};
const sizes = {
  note: [184, 148],
  title: [300, 76],
  text: [264, 112],
  image: [250, 198],
  section: [580, 320],
  utility: [215, 72],
  "flow-brick": [224,104],
  "file-folder": [240,160],
  "board-file": [208,80],
};
export function defaultObjectSize(kind) {
  const [width, height] = sizes[kind] || sizes.note;
  return { width, height };
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}
function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS(ns, "use");
  use.setAttribute("href", "#i-" + name);
  svg.append(use);
  return svg;
}

// An image can appear in the editor and on several boards. Each connected
// instance owns its URL and releases it as soon as its face leaves the DOM.
function localPhoto(blob, alt) {
  if (!customElements.get("brickbox-board-photo")) {
    customElements.define(
      "brickbox-board-photo",
      class extends HTMLElement {
        connectedCallback() {
          if (this.localURL || !(this.blob instanceof Blob)) return;
          const img = document.createElement("img");
          img.alt = this.description || "";
          img.draggable = false;
          this.localURL = URL.createObjectURL(this.blob);
          img.src = this.localURL;
          this.replaceChildren(img);
        }
        disconnectedCallback() {
          if (!this.localURL) return;
          URL.revokeObjectURL(this.localURL);
          this.localURL = null;
          this.replaceChildren();
        }
      },
    );
  }
  const image = el("brickbox-board-photo", "authored-image-frame");
  image.blob = blob;
  image.description = alt;
  return image;
}

export function boardObjectLabel(item) {
  if (item.kind === "flow-brick") return catalog.find(skill => skill.id === item.skillId)?.label || "Brick";
  if (item.kind === "board-file") return item.name;
  if (item.kind === "utility") return item.title || tools[item.utility]?.name || kinds.utility;
  if (item.kind === "image") return item.title || item.text || item.name || kinds.image;
  return item.title || item.text || kinds[item.kind];
}

// The canvas owns the button, drag handle and focus order. Faces contain
// only non-interactive content, so clicks anywhere on a face hit that button.
export function renderBoardObject(item) {
  const face = el("span", "board-face authored-face authored-" + item.kind);
  face.dataset.kind = item.kind;
  face.dataset.color = item.color || (item.kind === "section" ? "sky" : "gold");
  switch (item.kind) {
    case "image":
      face.append(localPhoto(item.blob, item.text || item.title || item.name || "Board image"));
      if (item.title) face.append(el("span", "authored-caption", item.title));
      break;
    case "section": {
      const label = el("span", "authored-section-heading");
      label.append(el("span", "", boardObjectLabel(item)));
      face.append(label);
      break;
    }
    case "utility": {
      const descriptor = tools[item.utility];
      const symbol = el("span", "authored-utility-icon");
      symbol.append(icon(descriptor?.symbol || "grid"));
      face.append(symbol, el("span", "authored-utility-label", boardObjectLabel(item)));
      break;
    }
    default:
      face.append(el("span", "authored-words", boardObjectLabel(item)));
  }
  return face;
}

function field(title, control) {
  const row = el("label", "board-object-field");
  const label = el("span", "", title);
  label.id = "board-field-" + crypto.randomUUID();
  control.setAttribute("aria-labelledby", label.id);
  row.append(label, control);
  return row;
}
function action(text, className, click) {
  const button = el("button", className, text);
  button.type = "button";
  button.addEventListener("click", click);
  return button;
}
function numeric(label, value) {
  const input = el("input");
  input.type = "number";
  input.step = "any";
  input.value = String(value);
  return { input, view: field(label, input) };
}
function dimensions(position) {
  const group = el("details", "board-object-position");
  const fields = el("div", "board-object-coordinates");
  const properties = [
    ["x", "Horizontal position"],
    ["y", "Vertical position"],
    ["width", "Width"],
    ["height", "Height"],
  ];
  const entries = properties.map(([key, name]) => [key, numeric(name, position[key])]);
  fields.append(...entries.map(([, entry]) => entry.view));
  group.append(el("summary", "", "Position and size"), fields);
  return {
    node: group,
    read() {
      const next = Object.fromEntries(
        entries.map(([key, entry]) => [key, entry.input.valueAsNumber]),
      );
      if (
        Object.values(next).some((value) => !Number.isFinite(value)) ||
        next.width <= 0 ||
        next.height <= 0
      ) {
        group.open = true;
        throw new Error(
          "Enter a number for each coordinate and a width and height greater than zero.",
        );
      }
      return next;
    },
  };
}

function palette(color) {
  const group = el("fieldset", "board-object-palette");
  group.append(el("legend", "", "Colour"));
  const name = "board-colour-" + crypto.randomUUID();
  const options = Object.entries(boardColors).map(([key, caption]) => {
    const label = el("label", "board-object-swatch");
    label.dataset.color = key;
    const radio = el("input");
    Object.assign(radio, { type: "radio", name, value: key, checked: key === color });
    const text = el("span", "", caption);
    label.append(radio, text);
    group.append(label);
    return radio;
  });
  return { element: group, read: () => options.find((radio) => radio.checked)?.value || "gold" };
}

function editor({
  study,
  item,
  kind = item?.kind,
  utility = item?.utility,
  position,
  openDialog,
  closeDialog,
  changed = () => {},
  moveSection,
  layoutOnly = false,
}) {
  if (!Object.hasOwn(kinds, kind)) throw new Error("Choose an object to place on the board.");
  const board = study.board;
  const initialPosition = {
    ...defaultObjectSize(kind),
    x: 0,
    y: 0,
    ...(item ? board.positions[item.id] : position),
  };
  const form = el("form", "board-object-editor");
  form.noValidate = true;
  const read = {};
  let preferredFocus;
  let imageFile;
  if (!layoutOnly && ["note", "text", "title", "section"].includes(kind)) {
    const heading = kind === "section" || kind === "title";
    const key = heading ? "title" : "text";
    const control = el(heading ? "input" : "textarea");
    if (!heading) control.rows = kind === "note" ? 4 : 5;
    control.value = item?.[key] || (heading ? item?.text : "") || "";
    const caption = { section: "Frame name", note: "Note", title: "Title", text: "Text" }[kind];
    read[key] = () => {
      if (!control.value.trim()) {
        control.focus();
        throw new Error("Enter " + (kind === "section" ? "a frame name." : "some text."));
      }
      return control.value.trim();
    };
    form.append(field(caption, control));
    preferredFocus = control;
  }
  if ((!layoutOnly && kind === "note") || kind === "section") {
    const choice = palette(item?.color || (kind === "section" ? "sky" : "gold"));
    form.append(choice.element);
    read.color = choice.read;
  }
  if (kind === "image") {
    imageFile = el("input");
    imageFile.type = "file";
    imageFile.accept = "image/png,image/jpeg,image/webp";
    const title = el("input"),
      alt = el("input");
    title.value = item?.title || "";
    alt.value = item?.text || "";
    if (item) form.append(localPhoto(item.blob, item.text || item.name));
    form.append(
      field(item ? "Replace image (optional)" : "Image file", imageFile),
      el("p", "board-object-hint", "Use a PNG, JPEG or WebP file."),
      field("Image description", alt),
      field("Caption (optional)", title),
    );
    read.title = () => title.value.trim();
    read.text = () => alt.value.trim();
    preferredFocus = item ? alt : imageFile;
  }
  if (kind === "utility") {
    const select = el("select");
    for (const [value, tool] of Object.entries(tools)) select.append(new Option(tool.name, value));
    select.value = Object.hasOwn(tools, utility) ? utility : "study";
    form.append(field("Study tool", select));
    const name = el("input");
    name.value = item?.title || "";
    form.append(field("Custom name (optional)", name));
    read.utility = () => select.value;
    read.title = () => name.value.trim();
    preferredFocus = select;
  }
  const layout = dimensions(initialPosition);
  const issue = el("p", "board-object-error");
  issue.setAttribute("role", "alert");
  const submit = el("button", "button primary", item ? "Save changes" : "Add to board");
  submit.type = "submit";
  const controls = el("div", "board-object-controls");
  controls.append(submit, action("Cancel", "plain", closeDialog));
  if (item && !layoutOnly)
    controls.append(
      action("Remove from board", "plain board-object-remove", () => {
        if (study.board !== board || !removeItem(board, item.id)) return;
        study.touch();
        closeDialog();
        changed(item, { action: "remove" });
      }),
    );
  form.append(layoutOnly ? layout.node.querySelector(".board-object-coordinates") : layout.node, issue, controls);
  const dialogTitle = layoutOnly
    ? kind === "section" ? "Frame layout" : "Size and position"
    : (item ? "Edit " : "Add ") + kinds[kind].toLowerCase();
  openDialog(dialogTitle, form);
  preferredFocus?.focus({ preventScroll: true });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      const next = layout.read();
      const values = Object.fromEntries(Object.entries(read).map(([key, get]) => [key, get()]));
      if (kind === "image") {
        const file = imageFile.files[0];
        if (!file && !item) throw new Error("Choose a local image to add.");
        if (file) {
          const image = await imageItem(file);
          values.blob = image.blob;
          values.name = image.name;
        }
      }
      if (!form.isConnected || form.closest("dialog")?.open === false || study.board !== board)
        return;
      let saved;
      if (item) {
        if (!board.items.some((current) => current.id === item.id))
          throw new Error("This object is no longer on the board.");
        if (
          kind === "section" &&
          moveSection &&
          (next.x !== initialPosition.x || next.y !== initialPosition.y)
        ) {
          moveSection(item, { ...initialPosition, x: next.x, y: next.y });
        }
        place(board, item.id, next);
        saved = updateItem(board, item.id, values);
      } else {
        saved = addItem(board, { kind, ...values }, next);
      }
      study.touch();
      closeDialog();
      changed(saved, { action: item ? "edit" : "add" });
    } catch (error) {
      issue.textContent = error.message || "This object could not be saved.";
    } finally {
      submit.disabled = false;
    }
  });
  return form;
}

export function createBoardObject(options) {
  return editor(options);
}
export function editBoardObject(options) {
  return editor(options);
}
