// Take references while the drop event is active. Browsers close the data
// transfer store as soon as the event returns, even if a directory is still reading.
export async function readDropEntries(transfer) {
  const sources = [...(transfer.items || [])]
    .filter((item) => item.kind === "file")
    .map((item) => {
      const handle = item.getAsFileSystemHandle?.()?.catch(() => null);
      return { handle, entry: item.webkitGetAsEntry?.(), file: item.getAsFile() };
    });
  const loose = [...transfer.files];
  if (!sources.length) return entriesFromFiles(loose);
  const entries = [];
  for (const source of sources) {
    const handle = await source.handle;
    if (source.file && !source.entry?.isDirectory && handle?.kind !== "directory") {
      entries.push({ parts: [source.file.name], file: source.file });
      continue;
    }
    if (source.entry) {
      try {
        const batch = [];
        await visitEntry(source.entry, [], batch);
        for (const entry of batch) entries.push(entry);
        continue;
      } catch (error) {
        if (!handle) throw error;
      }
    }
    if (handle) await visitHandle(handle, [], entries);
    else throw Error("This folder could not be opened. Choose it from your device.");
  }
  return entries;
}

export function entriesFromFiles(files) {
  return [...files].map((file) => ({
    parts: (file.webkitRelativePath || file.name).split("/"),
    file,
  }));
}

async function visitHandle(handle, path, entries) {
  const parts = [...path, handle.name];
  if (handle.kind === "file") {
    entries.push({ parts, file: await handle.getFile() });
    return;
  }
  entries.push({ parts });
  for await (const child of handle.values()) await visitHandle(child, parts, entries);
}

async function visitEntry(entry, path, entries) {
  const parts = [...path, entry.name];
  if (entry.isFile) {
    const file = await new Promise((ok, fail) => entry.file(ok, fail));
    entries.push({ parts, file });
    return;
  }
  entries.push({ parts });
  const reader = entry.createReader();
  // Chromium returns a directory in batches of at most 100 entries.
  for (;;) {
    const batch = await new Promise((ok, fail) => reader.readEntries(ok, fail));
    if (!batch.length) return;
    for (const child of batch) await visitEntry(child, parts, entries);
  }
}

export function pickDirectoryFiles() {
  const input = document.createElement("input");
  input.type = "file";
  input.webkitdirectory = true;
  input.multiple = true;
  return new Promise((resolve) => {
    input.onchange = () => resolve([...input.files]);
    input.oncancel = () => resolve([]);
    input.click();
  });
}

export const folderOutput = (artifact) => artifact?.type?.endsWith("#VideoFrames") === true;
export const outputFolderName = (file) => file.name.replace(/\.zip$/i, "");

// A single frames result still describes the times and recording it came from.
// Its individual images are ordinary files with stable identities across reloads.
const frameFiles = new WeakMap();
export function outputChildren(file) {
  const { artifact } = file;
  if (!folderOutput(artifact)) return [];
  let children = frameFiles.get(artifact);
  if (children) return children;
  const source = artifact.provenance?.["@id"] || artifact.id;
  children = artifact.value.frames.map((frame, i) => {
    const match = /^data:image\/(png|jpeg|webp);base64,([a-z0-9+/=\s]+)$/i.exec(frame.url);
    if (!match) throw Error("A still image could not be read. Run the brick again.");
    const extension = match[1].toLowerCase();
    const name =
      "frame-" + String(i + 1).padStart(3, "0") + "." + (extension === "jpeg" ? "jpg" : extension);
    const key = source + "/images/" + name;
    const type = artifact.type.replace(/#VideoFrames$/, "#SupportingFile");
    const mime = "image/" + extension;
    const bytes = Uint8Array.from(atob(match[2]), (char) => char.charCodeAt(0));
    const blob = new File([bytes], name, { type: mime });
    return {
      key,
      name,
      artifact: {
        id: key,
        type,
        label: name,
        value: { blob, name, mediaType: mime, size: blob.size },
        provenance: {
          "@id": key,
          "@type": [type, "prov:Entity"],
          "prov:wasDerivedFrom": { "@id": source },
          time: frame.time,
        },
      },
    };
  });
  frameFiles.set(artifact, children);
  return children;
}
