// One atomic local workspace. The lightweight graph and immutable artifact values
// live in separate stores, so editing a note never re-copies its interview video.
const DB_NAME = "brickbox-studio-workspace";
const HEAD = "current";
const CONFLICT =
  "Another tab saved this study first. Export this tab’s work before reloading.";
function openDatabase(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("desk");
      request.result.createObjectStore("values");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function requestValue(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function mapArtifacts(doc, transform) {
  const board = doc.board && {
    ...doc.board,
    items: doc.board.items.map(item => {
      if (item.kind === "board-file") return {...item, artifact: transform(item.artifact, "board-files")};
      if (item.kind !== "machine" && item.kind !== "flow-brick") return item;
      return {
        ...item,
        outputs: item.outputs.map(output => ({
          ...output,
          artifact: transform(output.artifact, item.kind === "machine" ? ["board-machine", item.id] : "board-files"),
        })),
      };
    }),
  };
  return {
    ...doc,
    ...(board && { board }),
    interviews: doc.interviews.map((interview) => {
      const convert = (artifact) => transform(artifact, interview.id);
      return {
        ...interview,
        sources: interview.sources.map(convert),
        nodes: interview.nodes.map((n) =>
          n.output ? { ...n, output: convert(n.output) } : n,
        ),
        history: (interview.history || []).map((h) => ({
          ...h,
          artifact: convert(h.artifact),
        })),
      };
    }),
  };
}
function dehydrate(doc) {
  const values = new Map();
  const graph = mapArtifacts(doc, (a, interviewId) => {
    const { value, ...metadata } = a;
    const ref = JSON.stringify([doc.id, interviewId, a.provenance["@id"]]);
    values.set(ref, value);
    return { ...metadata, valueRef: ref };
  });
  if (doc.board) {
    graph.board = {
      ...graph.board,
      positions: structuredClone(doc.board.positions),
      items: graph.board.items.map((item) => {
        if (item.kind !== "image") return { ...item };
        const { blob, ...metadata } = item;
        // Changing a caption or dragging an image leaves its immutable bytes untouched.
        const blobRef = JSON.stringify(["board-image", doc.id, item.assetId]);
        values.set(blobRef, blob);
        return { ...metadata, blobRef };
      }),
    };
  }
  return { graph, values };
}
async function readWorkspace(db) {
  const tx = db.transaction(["desk", "values"], "readonly");
  const head = await requestValue(tx.objectStore("desk").get(HEAD));
  if (!head) return null;
  try {
    const store = tx.objectStore("values"),
      values = new Map();
    await Promise.all(
      head.keys.map(async (key) => {
        const value = await requestValue(store.get(key));
        if (value === undefined) throw Error("A saved material is missing.");
        values.set(key, value);
      }),
    );
    const doc = mapArtifacts(head.graph, (a, interviewId) => {
      const { valueRef, ...artifact } = a;
      const expected = JSON.stringify([
        head.graph.id,
        interviewId,
        a.provenance["@id"],
      ]);
      if (valueRef !== expected || !values.has(valueRef))
        throw Error("A saved material is missing.");
      return { ...artifact, value: values.get(valueRef) };
    });
    if (doc.board) {
      doc.board = {
        ...doc.board,
        items: doc.board.items.map((item) => {
          if (item.kind !== "image") return item;
          const { blobRef, ...metadata } = item;
          const expected = JSON.stringify([
            "board-image",
            doc.id,
            item.assetId,
          ]);
          if (blobRef !== expected || !(values.get(blobRef) instanceof Blob))
            throw Error("A saved board image is missing.");
          return { ...metadata, blob: values.get(blobRef) };
        }),
      };
    }
    return { head, doc };
  } catch (error) {
    // Preserve the last disk generation for a later explicit import after a read failure.
    return { head, error };
  }
}
function writeWorkspace(db, base, graph, values, replace, erase = false) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["desk", "values"], "readwrite"),
      desk = tx.objectStore("desk"),
      files = tx.objectStore("values");
    let conflict = false,
      generation,
      failure;
    const get = desk.get(HEAD);
    get.onsuccess = () => {
      const previous = get.result;
      if ((previous?.generation || null) !== base) {
        conflict = true;
        tx.abort();
        return;
      }
      try {
        if (erase) files.clear();
        const oldKeys = new Set(erase ? [] : previous?.keys || []);
        for (const [key, value] of values)
          if (replace || !oldKeys.has(key)) files.put(value, key);
        for (const key of oldKeys) if (!values.has(key)) files.delete(key);
        generation = crypto.randomUUID();
        desk.put({ generation, graph, keys: [...values.keys()] }, HEAD);
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
    tx.oncomplete = () => resolve(generation);
    tx.onabort = () =>
      reject(
        conflict
          ? new DOMException(CONFLICT, "VersionError")
          : failure ||
              tx.error ||
              new Error("The browser could not store this study."),
      );
  });
}

export async function openLocalStudy(
  study,
  { createInitial, onStatus = () => {}, projectKey = "default" },
) {
  let db,
    generation = null,
    previousEpoch,
    last = -1,
    timer,
    inFlight;
  let disposed = false,
    conflict = false,
    clearing = false,
    blockedEpoch,
    observed = -1;
  function status(state, message) {
    study.setStorage(state, message);
    onStatus(message, state);
  }
  async function startInterview() {
    try {
      await createInitial();
      return true;
    } catch (error) {
      if (study.active) throw error;
      await study.restore(study.emptySnapshot());
      return false;
    }
  }
  try {
    db = await openDatabase(projectKey === "default" ? DB_NAME : DB_NAME + "-" + projectKey);
  } catch {
    await startInterview();
    status(
      "error",
      "Local storage is unavailable. Export a study ZIP to keep your work.",
    );
    return { flush: async () => false, dispose() {} };
  }
  let restored = false,
    boardUpgraded = false;
  try {
    const saved = await readWorkspace(db);
    if (saved) {
      generation = saved.head.generation;
      if (saved.error) throw saved.error;
      await study.restore(saved.doc);
      boardUpgraded =
        !saved.doc.board ||
        (study.board.openFiles && !saved.doc.board.openFiles) ||
        saved.doc.board.items.some(item => item.kind === "machine") ||
        (saved.doc.board.pendingSections?.length || 0) !==
          (study.board.pendingSections?.length || 0);
      restored = true;
    }
  } catch {
    status(
      "error",
      "The saved study could not reopen. Its local copy is intact. Import a study ZIP to replace it.",
    );
    blockedEpoch = study.epoch;
  }
  let sampleLoaded = true;
  if (!restored) {
    try {
      sampleLoaded = await startInterview();
      if (blockedEpoch !== undefined) blockedEpoch = study.epoch;
    } catch (error) {
      db.close();
      throw error;
    }
  }
  previousEpoch = study.epoch;
  if (restored && !boardUpgraded) {
    last = study.revision;
    status("saved", "Saved in this browser");
  }
  async function write() {
    do {
      const version = study.revision,
        epoch = study.epoch;
      try {
        status("saving", "Saving in this browser…");
        const { graph, values } = dehydrate(study.capture());
        generation = await writeWorkspace(
          db,
          generation,
          graph,
          values,
          epoch !== previousEpoch,
        );
        previousEpoch = epoch;
        last = version;
        study.markSaved(version);
      } catch (error) {
        conflict = error.name === "VersionError";
        status(
          conflict ? "conflict" : "error",
          conflict
            ? CONFLICT
            : error.name === "QuotaExceededError"
              ? "This device is out of storage. Export a study ZIP to keep your work."
              : "Local saving failed. Your work is still open. Export a study ZIP to keep a copy.",
        );
        return false;
      }
    } while (!disposed && !study.disposed && last !== study.revision);
    status("saved", "Saved in this browser");
    return true;
  }
  function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (
      disposed ||
      conflict ||
      clearing ||
      blockedEpoch === study.epoch ||
      study.disposed
    )
      return Promise.resolve(false);
    if (last === study.revision) return Promise.resolve(true);
    if (!inFlight)
      inFlight = write().finally(() => {
        inFlight = undefined;
      });
    return inFlight;
  }
  function changed() {
    if (disposed || clearing || observed === study.revision) return;
    observed = study.revision;
    if (last === observed || conflict || blockedEpoch === study.epoch) return;
    status("saving", "Saving in this browser…");
    // Coalesce a typing burst while bounding the interval before the next write.
    if (!inFlight && timer === undefined) timer = setTimeout(flush, 150);
  }
  function hidden() {
    if (document.visibilityState === "hidden") void flush();
  }
  study.clearLocal = async () => {
    if (clearing || disposed)
      throw new Error("The local study is already closing.");
    if (conflict)
      throw new Error(
        "Another tab changed the saved study. Reload Studio before clearing it.",
      );
    clearing = true;
    clearTimeout(timer);
    timer = undefined;
    try {
      await inFlight;
      if (conflict)
        throw new Error(
          "Another tab changed the saved study. Reload Studio before clearing it.",
        );
      const empty = study.emptySnapshot(); // Recheck the run guard after an earlier disk write.
      generation = await writeWorkspace(
        db,
        generation,
        empty,
        new Map(),
        true,
        true,
      );
      await study.restore(empty);
      previousEpoch = study.epoch;
      blockedEpoch = undefined;
      last = observed = study.revision;
      study.markSaved(last);
      status("saved", "Saved in this browser");
    } catch (error) {
      if (error.name === "VersionError") {
        conflict = true;
        status("conflict", CONFLICT);
      }
      throw error;
    } finally {
      clearing = false;
      changed();
    }
  };
  const unsubscribe = study.subscribe(changed);
  document.addEventListener("visibilitychange", hidden);
  window.addEventListener("pagehide", flush, { capture: true });
  db.onversionchange = () => {
    conflict = true;
    db.close();
    status(
      "conflict",
      "Storage changed in another tab. Export this tab’s work and reopen Studio.",
    );
  };
  if ((!restored || boardUpgraded) && blockedEpoch === undefined) {
    const saved = await flush();
    if (saved && !sampleLoaded)
      status(
        "saved",
        "The sample could not open. Your empty interview is saved in this browser.",
      );
  }
  return {
    flush,
    dispose() {
      disposed = true;
      delete study.clearLocal;
      unsubscribe();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", flush, { capture: true });
      db.close();
    },
  };
}
