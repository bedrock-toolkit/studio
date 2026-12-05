import { removeItem, setBoardTextStyle, updateItem } from "./board-model.js";
import { boardColors } from "./board-objects.js";

export const isBoardText = (kind) => ["note", "title", "text"].includes(kind);
const labels = { note: "Sticky note", title: "Title", text: "Text" };
const wordKey = (item) => (item.kind === "title" ? "title" : "text");

export function createBoardText({ study, select, refresh }) {
  const drafts = new WeakSet();
  function mount(wrapper, face, item) {
    const sheet = document.createElement("div");
    const words = document.createElement("textarea");
    words.className = "authored-words board-text-input";
    words.rows = 1;
    words.spellcheck = true;
    const tools = document.createElement("div");
    tools.className = "board-inline-tools board-text-tools";
    tools.dataset.boardControl = "";
    tools.setAttribute("role", "group");
    tools.setAttribute("aria-label", "Text controls");
    tools.hidden = true;
    function paint() {
      sheet.className = "authored-face authored-" + item.kind;
      sheet.dataset.color = item.color || "gold";
      const text = item[wordKey(item)] || "";
      if (words.value !== text) words.value = text;
      words.defaultValue = text;
      words.setAttribute("aria-label", labels[item.kind]);
      words.placeholder = labels[item.kind];
      for (const toggle of tools.querySelectorAll("[data-text-kind]")) {
        toggle.setAttribute(
          "aria-pressed",
          String(toggle.dataset.textKind === item.kind),
        );
      }
    }
    words.addEventListener("input", () => {
      updateItem(study.board, item.id, { [wordKey(item)]: words.value });
      words.defaultValue = words.value;
      study.touch();
    });
    if (item.kind === "note") {
      const color = document.createElement("select");
      color.setAttribute("aria-label", "Note colour");
      for (const [key, label] of Object.entries(boardColors))
        color.add(new Option(label, key));
      color.value = item.color || "gold";
      color.onchange = () => {
        updateItem(study.board, item.id, { color: color.value });
        paint();
        study.touch();
      };
      tools.append(color);
    } else
      for (const [kind, label] of [
        ["text", "Body text"],
        ["title", "Title"],
      ]) {
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.textContent = label;
        toggle.dataset.textKind = kind;
        toggle.onclick = () => {
          setBoardTextStyle(study.board, item.id, kind);
          wrapper.dataset.kind = kind;
          paint();
          study.touch();
          words.focus({ preventScroll: true });
        };
        tools.append(toggle);
      }
    sheet.append(words);
    face.append(sheet);
    wrapper.append(tools);
    wrapper.addEventListener("focusin", (event) => {
      if (event.target !== words && !tools.contains(event.target)) return;
      select(item.id);
      tools.hidden = false;
      wrapper.dataset.boardInline = "";
    });
    wrapper.addEventListener("focusout", (event) => {
      if (event.relatedTarget === words || tools.contains(event.relatedTarget))
        return;
      tools.hidden = true;
      delete wrapper.dataset.boardInline;
      if (drafts.has(item)) {
        drafts.delete(item);
        if (!words.value.trim()) {
          removeItem(study.board, item.id);
          study.touch();
          refresh();
        }
      }
    });
    wrapper.addEventListener("keydown", (event) => {
      if (event.target !== words || event.isComposing) return;
      if (
        event.key === "Escape" ||
        (event.key === "Enter" &&
          (event.ctrlKey ||
            event.metaKey ||
            (item.kind === "title" && !event.shiftKey)))
      ) {
        event.preventDefault();
        event.stopPropagation();
        wrapper.focus({ preventScroll: true });
      }
    });
    paint();
    return paint;
  }
  return {
    mount,
    draft: (item) => drafts.add(item),
    focus(item) {
      const field = document.querySelector(
        '.board-item[data-key="' + CSS.escape(item.id) + '"] .board-text-input',
      );
      if (!field) return false;
      field.focus({ preventScroll: true });
      return true;
    },
  };
}
