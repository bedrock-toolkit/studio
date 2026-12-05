import {
  collectDiskEdits,
  inspectProjectFolder,
  readProjectFolder,
  writeProjectFolder,
} from "./project-directory.js";
import { createStudy } from "./study.js";
import { openLocalStudy } from "./local-study.js";

function result(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function catalog() {
  const request = indexedDB.open("brickbox-project-list", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("projects", { keyPath: "key" });
  const db = await result(request);
  return {
    all: () => result(db.transaction("projects").objectStore("projects").getAll()),
    get: (key) => result(db.transaction("projects").objectStore("projects").get(key)),
    put(record) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction("projects", "readwrite");
        tx.objectStore("projects").put(record);
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error || Error("The project list could not be saved."));
      });
    },
    close: () => db.close(),
  };
}

export async function projectSession(study, display) {
  let db;
  try {
    db = await catalog();
  } catch {
    /* The board can still run when IndexedDB is unavailable. */
  }
  const key = new URL(location.href).searchParams.get("project") || "default";
  let record = db && (await db.get(key));
  if (!record && key !== "default")
    throw Error(
      "This project is not saved in this browser. Open Studio and choose its folder or backup.",
    );
  record ||= { key, title: "Station interview study" };
  let local,
    active = false,
    inFlight,
    timer,
    blocked,
    lastLocal,
    written = -1;
  const writable = typeof window.showDirectoryPicker === "function";
  function show(state, message) {
    display(message, state);
  }
  async function remember() {
    if (db) await db.put({ ...record, title: study.title });
    record.title = study.title;
  }
  async function permission(ask) {
    if (!record.handle) return false;
    const mode = { mode: "readwrite" };
    if (!record.handle.queryPermission || (await record.handle.queryPermission(mode)) === "granted")
      return true;
    return ask && (await record.handle.requestPermission(mode)) === "granted";
  }
  function diskError(error) {
    blocked = error.name === "NotAllowedError" ? "permission" : "error";
    show(
      "error",
      blocked === "permission"
        ? "Saved in this browser. Allow folder access to sync."
        : "Folder sync paused. " + error.message,
    );
  }
  async function sync() {
    clearTimeout(timer);
    if (!record.handle || !active) return true;
    if (blocked) return false;
    if (inFlight) return inFlight;
    inFlight = (async () => {
      if (!(await permission(false)))
        throw new DOMException("Folder access is needed.", "NotAllowedError");
      while (written !== study.revision) {
        if (record.studyId !== study.id)
          throw Error("This is a different project. Choose its folder to save it.");
        if (!(await local.flush())) return false;
        const revision = study.revision;
        show("saving", "Saving to " + record.handle.name + "…");
        record.token = await writeProjectFolder(record.handle, study.capture(), record.token);
        written = revision;
        await remember();
      }
      show("saved", "Saved to " + record.handle.name);
      return true;
    })()
      .catch((error) => {
        diskError(error);
        return false;
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  }
  function localStatus(message, state) {
    lastLocal = { message, state };
    if (!active || state !== "saved") {
      show(state, message);
      return;
    }
    if (record.title !== study.title)
      void remember().catch(() => show("error", "Could not update the project list."));
    if (!record.handle) {
      show(state, message);
      return;
    }
    if (blocked) {
      if (blocked === "permission")
        show("error", "Saved in this browser. Allow folder access to sync.");
      else show("error", "Folder sync paused. Open Project to reconnect.");
      return;
    }
    show("saving", "Saving to " + record.handle.name + "…");
    clearTimeout(timer);
    timer = setTimeout(sync, 350);
  }
  async function readyToLeave() {
    if (document.querySelector('.nf-face[data-state="working"],.nf-face[data-state="waiting"]'))
      throw Error("Let the flow finish or stop it before switching projects.");
    if (!(await local.flush()))
      throw Error("Save a backup of this board before switching projects.");
    if (record.handle && !blocked) await sync();
  }
  function go(next) {
    const url = new URL(location.href);
    if (next === "default") url.searchParams.delete("project");
    else url.searchParams.set("project", next);
    url.hash = "";
    location.assign(url.href);
  }
  async function open(keyToOpen) {
    if (!db || !(await db.get(keyToOpen)))
      throw Error("This project is unavailable in this browser.");
    await readyToLeave();
    if (key !== keyToOpen) go(keyToOpen);
  }
  async function create(name) {
    if (!db) throw Error("Allow browser storage to create another project.");
    await readyToLeave();
    const next = { key: crypto.randomUUID(), title: name.trim() };
    if (!next.title) throw Error("Give your project a name.");
    await db.put(next);
    go(next.key);
  }
  async function linkFolder(handle) {
    const disk = await inspectProjectFolder(handle);
    if (disk)
      throw Error("This folder already contains a project. Choose Open project folder to use it.");
    if (!db || !(await local.flush()))
      throw Error("Allow browser storage before linking a folder.");
    clearTimeout(timer);
    await inFlight;
    const version = study.revision;
    const token = await writeProjectFolder(handle, study.capture(), null);
    record = { ...record, handle, token, studyId: study.id };
    blocked = null;
    written = version;
    await remember();
    await sync();
  }
  async function openFolder(handle) {
    if (!db) throw Error("Allow browser storage to open another project.");
    await readyToLeave();
    const { doc, token, files } = await readProjectFolder(handle);
    const others = [];
    for (const entry of await db.all())
      if (entry.handle && (await entry.handle.isSameEntry(handle))) others.push(entry);
    // Keep an independently editable browser copy if either the board or a file changed on disk.
    const next = { key: crypto.randomUUID(), title: doc.title, handle, token, studyId: doc.id };
    const imported = createStudy();
    let save;
    try {
      await imported.restore(doc);
      const edits = await collectDiskEdits(handle, imported, files);
      const known = others.find((record) => record.token === token);
      if (known && !edits) {
        if (known.key === key) {
          blocked = null;
          await sync();
        } else go(known.key);
        return;
      }
      save = await openLocalStudy(imported, {
        projectKey: next.key,
        createInitial: async () => {},
      });
      if (!(await save.flush())) throw Error("The project could not be saved in this browser.");
      await db.put(next);
      for (const other of others) {
        const { handle, token, studyId, ...browserCopy } = other;
        await db.put(browserCopy);
      }
    } finally {
      save?.dispose();
      imported.dispose();
    }
    go(next.key);
  }
  function pick() {
    if (!writable)
      throw Error("This browser cannot link a disk folder. Use a study ZIP to move your project.");
    return window.showDirectoryPicker({ id: "brickbox-project", mode: "readwrite" });
  }
  function clearLink() {
    const { handle, token, studyId, ...rest } = record;
    record = rest;
    blocked = null;
    written = -1;
  }
  return {
    key,
    get title() {
      return record.title;
    },
    get linked() {
      return record.handle?.name;
    },
    get blocked() {
      return blocked;
    },
    writable,
    available: Boolean(db),
    all: () => (db ? db.all() : Promise.resolve([])),
    localStatus,
    open,
    create,
    pick,
    linkFolder,
    openFolder,
    sync,
    async start(store) {
      local = store;
      active = true;
      if (
        db &&
        lastLocal?.state === "saved" &&
        (!(await db.get(key)) || record.title !== study.title)
      )
        await remember();
      if (lastLocal) localStatus(lastLocal.message, lastLocal.state);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden" && record.handle && !blocked) void sync();
      });
    },
    async resume() {
      if (!(await permission(true))) throw Error("Allow access to save changes to this folder.");
      blocked = null;
      written = -1;
      return sync();
    },
    async disconnect() {
      clearTimeout(timer);
      await inFlight;
      clearLink();
      await remember();
      show("saved", "Saved in this browser");
    },
  };
}
