import { createEvidenceLayers, attachEvidence } from "./views.js";
import { checkSelection, codingSourceId } from "./skills/code-passages/skill.js";

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}
function button(text, onClick, className = "button") {
  const node = element("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}
function field(name, control) {
  const label = element("label", "coding-field");
  const caption = element("span", "", name);
  caption.id = "coding-" + crypto.randomUUID();
  control.setAttribute("aria-labelledby", caption.id);
  label.append(caption, control);
  return label;
}

// Textarea offsets use UTF-16 and an LF-normalized value. Selectors use
// Unicode code points in the unmodified source, even for imported CRLF text.
function selectionOffsets(text) {
  const offsets = [0];
  const chars = Array.from(text);
  let normalized = 0;
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] === "\r" && chars[i + 1] === "\n") i++;
    normalized += chars[i].length;
    offsets[normalized] = i + 1;
  }
  return offsets;
}

export function createCodingEditor(
  artifact,
  { annotations = [], turnIndex = 0, artifacts = [], titleFor, onSave, onCancel } = {},
) {
  const turns = artifact.value.turns;
  const sourceId = codingSourceId(artifact);
  const saved = annotations.map((row) => ({ ...row }));
  let editing = null;
  let boundaries = [0];
  let activeIndex = null;
  let seekSelection = "";
  const drafts = new Map();
  const evidence = createEvidenceLayers(artifact, { artifacts, titleFor });

  const sheet = element("section", "coding-sheet");
  const turn = document.createElement("select");
  turns.forEach((item, index) => {
    const option = element(
      "option",
      "",
      `${index + 1}. ${item.speaker || "Speaker unknown"} · ${item.text.slice(0, 60)}`,
    );
    option.value = String(index);
    turn.append(option);
  });
  const passage = element("textarea", "coding-source");
  passage.readOnly = true;
  passage.rows = 4;
  const label = document.createElement("input");
  label.type = "text";
  label.placeholder = "e.g. Finding the platform";
  const memo = document.createElement("textarea");
  memo.rows = 2;
  const selectionStatus = element("p", "coding-selection");
  const message = element("p", "coding-message");
  message.setAttribute("role", "status");
  const savedTitle = element("h3");
  const list = element("ul", "coding-list");
  const add = button("Add passage", () => {
    try {
      commitDraft();
      message.textContent = "Passage saved. You can label more words or finish coding.";
      passage.focus();
    } catch (error) {
      message.textContent = error.message;
    }
  });
  const whole = button(
    "Use whole turn",
    () => {
      passage.focus();
      passage.select();
      updateSelection();
    },
    "link-button",
  );
  const clearEdit = button(
    "Discard draft",
    () => {
      const wasEditing = editing !== null;
      resetDraft();
      message.textContent = wasEditing ? "Original passage kept." : "Draft cleared.";
      redraw();
    },
    "link-button",
  );
  const draftActions = element("div", "coding-actions");
  draftActions.append(add, clearEdit);

  function setTurn(index, start = 0, end = 0) {
    activeIndex = index;
    seekSelection = "";
    turn.value = String(index);
    const text = turns[index]?.text || "";
    passage.value = text;
    // Some browsers leave the caret fixed in a readonly textarea. Keep native
    // pointer/touch selection, and supply character movement for the keyboard.
    const normalized = passage.value;
    const runs = new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(normalized);
    boundaries = [...Array.from(runs, (run) => run.index), normalized.length];
    const offsets = selectionOffsets(text);
    passage.setSelectionRange(Math.max(0, offsets.indexOf(start)), Math.max(0, offsets.indexOf(end)));
    evidence.seek(turns[index]?.start);
    updateSelection();
  }
  function updateSelection() {
    const selected = passage.value.slice(passage.selectionStart, passage.selectionEnd);
    const pos = activeIndex + "/" + passage.selectionStart + "/" + passage.selectionEnd;
    if (selected && pos !== seekSelection) evidence.seek(turns[activeIndex]?.start);
    seekSelection = pos;
    clearEdit.hidden = !(selected || label.value || memo.value || editing !== null);
    clearEdit.textContent = editing === null ? "Discard draft" : "Cancel edit";
    selectionStatus.textContent = selected
      ? `Selected: “${selected}”`
      : "Select words in the turn, or use the whole turn.";
  }
  function resetDraft() {
    editing = null;
    drafts.delete(activeIndex);
    refreshTurnLabels();
    label.value = "";
    memo.value = "";
    passage.setSelectionRange(0, 0);
    add.textContent = "Add passage";
    clearEdit.hidden = true;
    updateSelection();
  }
  function refreshTurnLabels() {
    Array.from(turn.options).forEach((option, i) => {
      if (!option.dataset.base) option.dataset.base = option.textContent;
      option.textContent = option.dataset.base + (drafts.has(i) ? " · Draft" : "");
    });
  }
  function switchTurn(index) {
    if (editing !== null) {
      turn.value = String(activeIndex);
      message.textContent = "Save or cancel this edit before changing turns.";
      return;
    }
    const selected = passage.selectionEnd !== passage.selectionStart;
    if (activeIndex !== null && (label.value || memo.value || selected)) {
      const offsets = selectionOffsets(turns[activeIndex].text);
      drafts.set(activeIndex, {
        label: label.value,
        memo: memo.value,
        start: offsets[passage.selectionStart],
        end: offsets[passage.selectionEnd],
      });
    } else drafts.delete(activeIndex);
    const draft = drafts.get(index);
    drafts.delete(index);
    label.value = draft?.label || "";
    memo.value = draft?.memo || "";
    setTurn(index, draft?.start, draft?.end);
    refreshTurnLabels();
    message.textContent = draft ? "Draft restored." : "";
  }
  function commitDraft() {
    const index = Number(turn.value);
    const text = turns[index]?.text || "";
    const offsets = selectionOffsets(text);
    const start = offsets[passage.selectionStart];
    const end = offsets[passage.selectionEnd];
    const record = {
      sourceId,
      turnIndex: index,
      start,
      end,
      exact: Array.from(text).slice(start, end).join(""),
      label: label.value.trim(),
      memo: memo.value,
    };
    checkSelection(turns, sourceId, record);
    if (
      saved.some(
        (r, i) =>
          i !== editing &&
          r.sourceId === sourceId &&
          r.turnIndex === index &&
          r.start === start &&
          r.end === end &&
          r.label === record.label &&
          (r.memo || "") === record.memo,
      )
    ) {
      throw new Error("You already saved these words with this label and memo.");
    }
    if (editing === null) saved.push(record);
    else saved[editing] = record;
    resetDraft();
    redraw();
  }
  function redraw() {
    savedTitle.textContent = `Coded passages (${saved.length})`;
    list.replaceChildren();
    if (!saved.length)
      list.append(element("li", "coding-empty", "Your saved passages will appear here."));
    saved.forEach((row, i) => {
      const entry = element("li");
      const content = element("div", "coding-entry");
      content.append(element("strong", "", row.label), element("q", "", row.exact));
      if (row.memo) content.append(element("p", "coding-entry-memo", row.memo));
      const actions = element("div", "coding-actions");
      const edit = button(
        "Edit",
        () => {
          if (
            editing !== null ||
            label.value ||
            memo.value ||
            passage.selectionEnd !== passage.selectionStart
          ) {
            message.textContent = "Save your current passage before editing another.";
            return;
          }
          if (drafts.has(row.turnIndex)) {
            switchTurn(row.turnIndex);
            message.textContent = "Finish this turn’s draft before editing its saved passage.";
            return;
          }
          try {
            checkSelection(turns, sourceId, row);
          } catch (error) {
            message.textContent = error.message + " Remove the old selection to replace it.";
            return;
          }
          editing = i;
          setTurn(row.turnIndex, row.start, row.end);
          label.value = row.label;
          memo.value = row.memo || "";
          add.textContent = "Save changes";
          clearEdit.hidden = false;
          label.focus();
          message.textContent = "Editing saved passage.";
        },
        "link-button",
      );
      edit.setAttribute("aria-label", `Edit passage ${i + 1}: ${row.label}`);
      const remove = button(
        "Remove",
        () => {
          saved.splice(i, 1);
          if (editing === i) resetDraft();
          else if (editing !== null && editing > i) editing--;
          redraw();
          (
            list.querySelectorAll("button")[
              Math.min(i * 2, list.querySelectorAll("button").length - 1)
            ] || finish
          ).focus();
          message.textContent = "Passage removed.";
        },
        "link-button",
      );
      remove.setAttribute("aria-label", `Remove passage ${i + 1}: ${row.label}`);
      actions.append(edit, remove);
      entry.append(content, actions);
      list.append(entry);
    });
  }
  const finish = button(
    "Finish coding",
    () => {
      try {
        if (
          editing !== null ||
          label.value ||
          memo.value ||
          passage.selectionEnd !== passage.selectionStart
        )
          commitDraft();
        if (drafts.size) {
          switchTurn(drafts.keys().next().value);
          message.textContent =
            "One more draft to review. Add this passage or discard its draft before finishing.";
          return;
        }
        for (const row of saved) checkSelection(turns, sourceId, row);
        onSave?.(saved.map((row) => ({ ...row })));
      } catch (error) {
        message.textContent = error.message;
      }
    },
    "button primary",
  );
  const finishActions = element("div", "coding-actions");
  finishActions.append(finish);
  if (onCancel) finishActions.append(button("Cancel", onCancel, "link-button"));
  turn.addEventListener("change", () => switchTurn(Number(turn.value)));
  label.addEventListener("input", updateSelection);
  memo.addEventListener("input", updateSelection);
  passage.addEventListener("select", updateSelection);
  passage.addEventListener("keydown", (event) => {
    const { key, shiftKey, ctrlKey, metaKey, altKey } = event;
    if (altKey || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
    if ((ctrlKey || metaKey) && (key === "ArrowLeft" || key === "ArrowRight")) return;
    event.preventDefault();
    const begin = passage.selectionStart;
    const end = passage.selectionEnd;
    const backwards = passage.selectionDirection === "backward";
    const anchor = backwards ? end : begin;
    const caret = backwards ? begin : end;
    const text = passage.value;
    let next;
    if (key === "Home")
      next = ctrlKey || metaKey || caret === 0 ? 0 : text.lastIndexOf("\n", caret - 1) + 1;
    if (key === "End") {
      const lineEnd = text.indexOf("\n", caret);
      next = ctrlKey || metaKey || lineEnd < 0 ? text.length : lineEnd;
    }
    if (key === "ArrowLeft")
      next = !shiftKey && begin !== end ? begin : (boundaries.findLast((i) => i < caret) ?? 0);
    if (key === "ArrowRight")
      next = !shiftKey && begin !== end ? end : (boundaries.find((i) => i > caret) ?? text.length);
    const fixed = shiftKey ? anchor : next;
    passage.setSelectionRange(
      Math.min(fixed, next),
      Math.max(fixed, next),
      next < fixed ? "backward" : "forward",
    );
    updateSelection();
  });
  if (turns.length) {
    sheet.append(
      field("Turn", turn),
      field("Passage", passage),
      whole,
      selectionStatus,
      field("Code label", label),
      field("Memo (optional)", memo),
      draftActions,
    );
    setTurn(turns[turnIndex] ? turnIndex : 0);
  } else {
    sheet.append(element("p", "", "There are no turns to code. Add a transcript to select passages."));
  }
  clearEdit.hidden = true;
  sheet.append(message, savedTitle, list, finishActions);
  if (evidence.element) {
    const form = element("div", "coding-form");
    form.append(...sheet.childNodes);
    if (evidence.timed)
      form.prepend(
        element(
          "p",
          "coding-context",
          "Select words to jump to the start of a timed turn.",
        ),
      );
    attachEvidence(sheet, form, evidence.element, "Back to passage");
  }
  redraw();
  return sheet;
}
