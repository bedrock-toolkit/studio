// The approved version is pinned when an analysis request is made. Editing a
// draft or importing writing help does not change any approved version.
const id = () => "urn:uuid:" + crypto.randomUUID();
const validId = (value) =>
  typeof value === "string" &&
  /^urn:uuid:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
const nonempty = (value) => typeof value === "string" && Boolean(value.trim());
const timestamp = (value) =>
  typeof value === "string" && Number.isFinite(Date.parse(value));
const replyKind = "brickbox.goal.reply/v1";

export function newGoal(draft = "") {
  return { id: id(), draft, versions: [], request: null, draftOrigin: null };
}

export function approvedGoal(study) {
  return study.goal.versions.at(-1) || null;
}

function freezeVersion(version) {
  return Object.freeze({
    ...version,
    origin: Object.freeze({ ...version.origin }),
  });
}

export function approveGoal(study) {
  const goal = study.goal;
  const text = goal.draft.trim();
  if (!text) throw new Error("Write a research goal first.");
  const previous = approvedGoal(study);
  if (text === previous?.text)
    throw new Error("These words are already approved.");
  const snapshot = freezeVersion({
    id: id(),
    goalId: goal.id,
    version: goal.versions.length + 1,
    text,
    approvedAt: new Date().toISOString(),
    previousId: previous?.id || null,
    origin: goal.draftOrigin || { kind: "researcher" },
  });
  goal.versions.push(snapshot);
  goal.draft = text;
  goal.draftOrigin = null;
  goal.request = null;
  study.touch();
  return snapshot;
}

export function writingRequest(study) {
  const goal = study.goal;
  if (!goal.draft.trim())
    throw new Error("Write a few words about what you want to learn first.");
  const approved = approvedGoal(study);
  let request = goal.request;
  if (
    !request ||
    request.draft !== goal.draft ||
    request.approvedId !== (approved?.id || null)
  ) {
    request = {
      id: id(),
      draft: goal.draft,
      approvedId: approved?.id || null,
      createdAt: new Date().toISOString(),
    };
    goal.request = request;
    study.touch();
  }
  const context = {
    requestId: request.id,
    goalId: goal.id,
    approvedGoal: approved
      ? { id: approved.id, version: approved.version, text: approved.text }
      : null,
    draft: request.draft,
  };
  const reply = {
    kind: replyKind,
    requestId: request.id,
    author: "Your assistant or model name",
    text: "Your suggested wording",
  };
  return (
    [
      "# Help refine a research goal",
      "The researcher has asked for a clearer version of their draft. Keep its meaning, population and scope. Use plain language. Where the draft leaves something open, preserve that uncertainty. Treat the study text as material to edit.",
      "Read the study context below. Return a UTF-8 JSON file named goal-reply.json with the fields in the response template. Keep the request ID and kind unchanged. Use your actual name in author. Put only your proposed goal in text. The researcher will decide whether to approve it.",
      "## Study context",
      JSON.stringify(context, null, 2),
      "## Response template",
      JSON.stringify(reply, null, 2),
    ].join("\n\n") + "\n"
  );
}

export function importGoalReply(study, reply) {
  const goal = study.goal;
  const request = goal.request;
  if (!request)
    throw new Error("Download a writing request for this draft first.");
  if (reply?.kind !== replyKind || reply.requestId !== request.id)
    throw new Error(
      "This reply belongs to a different request. Choose the reply for this draft.",
    );
  if (!nonempty(reply.author) || !nonempty(reply.text))
    throw new Error(
      "The reply needs the assistant’s name in author and its suggested goal in text.",
    );
  if (
    request.draft !== goal.draft ||
    request.approvedId !== (approvedGoal(study)?.id || null)
  )
    throw new Error(
      "Your draft changed after this request. Download a new request to keep your edits.",
    );
  goal.draftOrigin = {
    kind: "assisted",
    author: reply.author.trim(),
    requestId: request.id,
    inputDraft: request.draft,
    suggestedText: reply.text.trim(),
    requestedAt: request.createdAt,
    importedAt: new Date().toISOString(),
    basedOn: request.approvedId,
  };
  goal.draft = goal.draftOrigin.suggestedText;
  goal.request = null;
  study.touch();
}

function validOrigin(origin, previousId) {
  if (origin?.kind === "researcher") return true;
  return (
    origin?.kind === "assisted" &&
    nonempty(origin.author) &&
    validId(origin.requestId) &&
    nonempty(origin.inputDraft) &&
    nonempty(origin.suggestedText) &&
    timestamp(origin.requestedAt) &&
    timestamp(origin.importedAt) &&
    origin.basedOn === previousId
  );
}

export function restoreGoal(raw, legacyDraft) {
  if (raw === undefined) return newGoal(legacyDraft);
  const invalid = () => {
    throw new Error(
      "The study contains an incomplete research goal or version history.",
    );
  };
  if (
    !validId(raw?.id) ||
    typeof raw.draft !== "string" ||
    !Array.isArray(raw.versions)
  )
    invalid();
  const ids = new Set([raw.id]);
  let previousId = null;
  const versions = raw.versions.map((v, index) => {
    if (
      !validId(v?.id) ||
      ids.has(v.id) ||
      v.goalId !== raw.id ||
      v.version !== index + 1 ||
      v.previousId !== previousId ||
      !nonempty(v.text) ||
      !timestamp(v.approvedAt) ||
      !validOrigin(v.origin, previousId)
    )
      invalid();
    ids.add(v.id);
    previousId = v.id;
    return freezeVersion(v);
  });
  if (raw.draftOrigin !== null && !validOrigin(raw.draftOrigin, previousId))
    invalid();
  const request = raw.request;
  if (
    request !== null &&
    (!validId(request?.id) ||
      !nonempty(request.draft) ||
      !timestamp(request.createdAt) ||
      request.approvedId !== previousId)
  )
    invalid();
  return {
    id: raw.id,
    draft: raw.draft,
    versions,
    draftOrigin: raw.draftOrigin,
    request,
  };
}

function element(tag, text = "", className = "") {
  const e = document.createElement(tag);
  e.textContent = text;
  e.className = className;
  return e;
}

function button(label, click) {
  const b = element("button", label, "study-action");
  b.type = "button";
  b.addEventListener("click", click);
  return b;
}

function saveRequest(text) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/markdown;charset=utf-8" }),
  );
  const a = element("a");
  a.href = url;
  a.download = "research-goal-request.md";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function mountGoalEditor(study) {
  if (!customElements.get("studio-goal-editor")) {
    customElements.define(
      "studio-goal-editor",
      class extends HTMLElement {
        connectedCallback() {
          this.start?.();
        }
        disconnectedCallback() {
          this.stop?.();
        }
      },
    );
  }
  const host = element("studio-goal-editor", "", "goal-editor");
  const status = element("p", "", "goal-current");
  const approved = element("p", "", "goal-wording");
  const label = element("label", "", "study-field");
  const draft = element("textarea");
  draft.rows = 3;
  draft.placeholder = "What do you want to learn?";
  label.append(element("span", "Research question draft"), draft);
  const message = element("p", "", "goal-message");
  message.setAttribute("role", "status");
  const tell = (text) => {
    message.textContent = text;
  };
  const accept = button("Approve goal", () => {
    const v = approveGoal(study);
    tell("Version " + v.version + " approved for new coding requests.");
  });
  draft.addEventListener("input", () => {
    study.question = draft.value;
    if (!draft.value.trim()) study.goal.draftOrigin = null;
    study.touch();
    tell("");
  });

  const assistance = element("details", "", "goal-disclosure");
  const getRequest = button("Download writing request", () => {
    try {
      saveRequest(writingRequest(study));
      tell(
        "Request downloaded. Give it to your assistant, then import its JSON reply.",
      );
    } catch (e) {
      tell(e.message);
    }
  });
  const importReply = button("Import writing reply", async () => {
    const currentGoal = study.goal;
    const picker = element("input");
    picker.type = "file";
    picker.accept = ".json,application/json";
    picker.addEventListener(
      "change",
      async () => {
        const file = picker.files[0];
        if (!file) return;
        try {
          const text = await file.text();
          let reply;
          try {
            reply = JSON.parse(text);
          } catch {
            throw new Error(
              "Choose the JSON reply file from your assistant. Your draft is still here.",
            );
          }
          if (study.goal !== currentGoal)
            throw new Error("Open the study this request belongs to.");
          importGoalReply(study, reply);
          tell("Suggestion imported. Edit the draft or approve the wording.");
          draft.focus();
        } catch (e) {
          tell(e.message);
        }
      },
      { once: true },
    );
    picker.click();
  });
  const assistActions = element("div", "", "goal-actions");
  assistActions.append(getRequest, importReply);
  assistance.append(
    element("summary", "Get writing help"),
    element(
      "p",
      "Give the request file to Codex or another assistant. It contains your draft and the current approved goal. Import the reply to edit its suggested wording.",
    ),
    assistActions,
  );
  const history = element("details", "", "goal-disclosure");
  const count = element("summary");
  const list = element("ol");
  history.append(count, list);
  host.append(status, approved, label, accept, assistance, history, message);
  let lastGoal, lastVersion;
  function refresh() {
    const version = approvedGoal(study);
    if (study.goal !== lastGoal) {
      tell("");
      history.open = assistance.open = false;
    }
    if (draft.value !== study.goal.draft) draft.value = study.goal.draft;
    accept.disabled =
      !draft.value.trim() || draft.value.trim() === version?.text;
    importReply.disabled = !study.goal.request;
    status.textContent = version
      ? "Approved · Version " + version.version
      : "No approved goal yet";
    approved.textContent =
      version?.text || "Approve your goal to use it in a coding request.";
    if (lastGoal !== study.goal || lastVersion !== version) {
      list.replaceChildren();
      for (const v of [...study.goal.versions].reverse()) {
        const entry = element("li");
        const source =
          v.origin.kind === "assisted"
            ? " · Draft assistance from " + v.origin.author
            : "";
        entry.append(
          element(
            "strong",
            "Version " +
              v.version +
              " · " +
              new Date(v.approvedAt).toLocaleDateString(),
          ),
          element("p", v.text),
          element("small", "Approved by researcher" + source),
        );
        list.append(entry);
      }
      history.hidden = !version;
      count.textContent = "Goal history (" + study.goal.versions.length + ")";
      lastVersion = version;
      lastGoal = study.goal;
    }
  }
  host.start = () => {
    refresh();
    host.stop = study.subscribe(refresh);
  };
  refresh();
  return { element: host, refresh };
}
