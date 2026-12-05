function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}
export function projectMenu(study, { openDialog, closeDialog, backup, controls }) {
  const projects = study.projects;
  const panel = element("div", null, "project-menu");
  const error = element("p", null, "project-message");
  error.setAttribute("role", "alert");
  function action(label, fn, cls = "button") {
    const b = element("button", label, cls);
    b.type = "button";
    b.onclick = async () => {
      error.textContent = "";
      b.disabled = true;
      try {
        await fn();
      } catch (e) {
        if (e.name !== "AbortError") error.textContent = e.message;
      } finally {
        b.disabled = false;
      }
    };
    return b;
  }
  function changeName(create) {
    const form = element("form", null, "study-form"),
      label = element("label", "Project name", "field");
    const input = element("input"),
      submit = element("button", create ? "Create project" : "Save name", "button primary");
    input.required = true;
    input.maxLength = 120;
    input.value = create ? "" : study.title;
    label.append(input);
    submit.type = "submit";
    form.append(label, submit, error);
    form.onsubmit = async (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) {
        error.textContent = "Give your project a name.";
        input.focus();
        return;
      }
      submit.disabled = true;
      try {
        if (create) await projects.create(name);
        else {
          study.title = name;
          study.touch();
          closeDialog();
        }
      } catch (e) {
        error.textContent = e.message;
      } finally {
        submit.disabled = false;
      }
    };
    openDialog(create ? "New project" : "Rename project", form);
    input.focus();
    input.select();
  }
  function row(...children) {
    const r = element("div", null, "project-actions");
    r.append(...children);
    return r;
  }
  panel.append(
    row(
      action("New project", () => changeName(true)),
      action("Rename project", () => changeName(false)),
    ),
  );
  const picker = element("div", null, "project-list");
  panel.append(picker);
  void projects
    .all()
    .then((records) => {
      const others = records
        .filter((r) => r.key !== projects.key)
        .sort((a, b) => a.title.localeCompare(b.title));
      if (!others.length) return;
      const label = element("label", "Switch project", "field"),
        select = element("select");
      const current = element("option", study.title);
      current.value = projects.key;
      select.append(current);
      for (const entry of others) {
        const o = element("option", entry.title);
        o.value = entry.key;
        select.append(o);
      }
      select.onchange = async () => {
        try {
          await projects.open(select.value);
        } catch (e) {
          error.textContent = e.message;
          select.value = projects.key;
        }
      };
      label.append(select);
      picker.append(label);
    })
    .catch((e) => {
      error.textContent = e.message;
    });
  if (projects.writable) {
    const disk = element("section", null, "project-disk");
    disk.append(element("h3", projects.linked || "Project folder"));
    if (projects.blocked)
      disk.append(
        action(
          "Reconnect folder",
          async () => {
            if (await projects.resume()) closeDialog();
            else error.textContent = "Choose a different folder to save this copy.";
          },
          "button primary",
        ),
      );
    disk.append(
      row(
        action(projects.linked ? "Save to another folder…" : "Save to folder…", async () => {
          await projects.linkFolder(await projects.pick());
          closeDialog();
        }),
        action("Open project folder…", async () => {
          await projects.openFolder(await projects.pick());
        }),
      ),
    );
    if (projects.linked)
      disk.append(
        action(
          "Unlink folder",
          async () => {
            await projects.disconnect();
            closeDialog();
          },
          "plain",
        ),
      );
    panel.append(disk);
  } else
    panel.append(
      element(
        "p",
        "This browser saves projects here. Use a ZIP backup to move your work to another device.",
      ),
    );
  const guide = element("a", "Field guide", "plain");
  guide.href = "../field-guide/";
  const factory = element("a", "Brick Factory", "plain");
  const factoryURL = new URL("../factory/", location.href);
  if (projects.key !== "default") factoryURL.searchParams.set("project", projects.key);
  factory.href = factoryURL.href;
  panel.append(
    error,
    row(
      action("Study details and backups", backup, "plain"),
      action("Canvas controls", controls, "plain"),
    ),
    row(guide, factory),
  );
  openDialog("Project", panel);
}
