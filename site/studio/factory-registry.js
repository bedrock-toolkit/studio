import { workerSource, runWasm } from "../factory/runtime.js";

const runner = new URL("../factory/runner.html", import.meta.url);
const mib = 1024 * 1024;
const extension = /^[a-z0-9][a-z0-9_-]{0,15}$/;
const mime = {
  txt: "text/plain",
  md: "text/markdown",
  vtt: "text/vtt",
  json: "application/json",
  csv: "text/csv",
  png: "image/png",
  webp: "image/webp",
  wav: "audio/wav",
};
const word = (value, limit) => (typeof value === "string" ? value.trim().slice(0, limit) : "");

export function brickSlug(name) {
  return (
    name
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 64)
      .replace(/-$/, "") || "custom-brick"
  );
}
export function normalizeFactoryFields(fields) {
  const name = word(fields.name, 90),
    description = word(fields.description, 1000);
  const author = word(fields.author, 120),
    limitations = word(fields.limitations, 3000);
  const accepts = [
    ...new Set(
      (Array.isArray(fields.accepts)
        ? fields.accepts
        : String(fields.accepts || "").split(/[,\s]+/)
      )
        .map((ext) => String(ext).trim().toLowerCase().replace(/^\./, ""))
        .filter(Boolean),
    ),
  ];
  const produces = word(fields.produces, 40).toLowerCase().replace(/^\./, "");
  const runtime = fields.runtime;
  if (!name || !description) throw Error("Give your brick a name and describe what it does.");
  if (!accepts.length || accepts.some((ext) => !extension.test(ext)) || !extension.test(produces))
    throw Error("Enter file extensions such as txt, csv or webp.");
  if (!["javascript", "wasm"].includes(runtime))
    throw Error("Choose a JavaScript module or a compiled WebAssembly file.");
  return {
    name,
    description,
    author,
    accepts,
    produces,
    runtime,
    limitations,
    reference: word(fields.reference, 1500),
  };
}
export function skillManifest(fields) {
  const spec = normalizeFactoryFields(fields);
  return { format: 1, ...spec, entry: spec.runtime === "wasm" ? "module.wasm" : "skill.js" };
}
export function skillBody(spec) {
  return [
    "# " + spec.name,
    "",
    spec.description,
    "",
    "## Run",
    "",
    spec.runtime === "wasm"
      ? "Import run from skill.js and pass a File plus the bytes of module.wasm. The adapter returns the output bytes."
      : "Import the named run function from skill.js. Pass a File and await the result.",
    "",
    "Input: " + spec.accepts.map((ext) => "*." + ext).join(", "),
    "Output: *." + spec.produces,
    "",
    "## Methodology",
    "",
    "Author: " + (spec.author || "Not recorded."),
    "",
    "Limitations: " + (spec.limitations || "Not documented."),
    "",
    ...(spec.reference ? ["Reference: " + spec.reference, ""] : []),
  ].join("\n");
}
export function skillMarkdown(spec, body = skillBody(spec)) {
  return [
    "---",
    "name: " + brickSlug(spec.name),
    "description: " + JSON.stringify(spec.description),
    "---",
    "",
    body.trim(),
    "",
  ].join("\n");
}
export function wasmAdapter() {
  return (
    runWasm.toString() +
    "\n\nexport async function run(file, moduleBytes) {\n  return runWasm(moduleBytes, file);\n}\n"
  );
}
export async function buildFactoryBrick(fields, code, body) {
  const spec = skillManifest(fields);
  if (!(code instanceof Blob) || !code.size || code.size > 8 * mib)
    throw Error("Choose a non-empty code file up to 8 MB.");
  const markdown = skillMarkdown(spec, body);
  const pkg = { ...spec, markdown, code };
  pkg.id = await contentId(pkg);
  return validateFactoryPackageShape(pkg);
}
async function contentId(pkg) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    await new Blob([
      JSON.stringify(skillManifest(pkg)),
      "\n",
      pkg.markdown,
      "\n",
      pkg.code,
    ]).arrayBuffer(),
  );
  const hash = [...new Uint8Array(digest)].map((n) => n.toString(16).padStart(2, "0")).join("");
  return "factory-" + brickSlug(pkg.name) + "-" + hash.slice(0, 16);
}
export function validateFactoryPackageShape(pkg) {
  if (
    !pkg ||
    typeof pkg !== "object" ||
    !/^factory-[a-z0-9-]{1,64}-[a-f0-9]{16}$/.test(pkg.id) ||
    !(pkg.code instanceof Blob) ||
    !pkg.code.size ||
    pkg.code.size > 8 * mib ||
    typeof pkg.markdown !== "string" ||
    pkg.markdown.length > 65536 ||
    !Array.isArray(pkg.accepts) ||
    !pkg.accepts.length ||
    pkg.accepts.length > 32 ||
    pkg.accepts.some((ext) => typeof ext !== "string" || !extension.test(ext))
  )
    throw Error("This brick package is incomplete.");
  const clean = skillManifest(pkg);
  for (const [field, value] of Object.entries(clean)) {
    if (JSON.stringify(value) !== JSON.stringify(pkg[field]))
      throw Error("The brick has invalid " + field + ".");
  }
  return pkg;
}
export async function verifyFactoryPackage(pkg) {
  validateFactoryPackageShape(pkg);
  if (pkg.id !== (await contentId(pkg)))
    throw Error("The code or description of this brick has changed. Test it again in the Factory.");
  return pkg;
}
async function shelf(operation, mode = "readonly") {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("brickbox-factory", 1);
    open.onerror = () => reject(open.error);
    open.onupgradeneeded = () => open.result.createObjectStore("bricks", { keyPath: "id" });
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("bricks", mode);
      const request = operation(tx.objectStore("bricks"));
      tx.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      tx.onabort = tx.onerror = () => {
        db.close();
        reject(tx.error || Error("Could not save your brick in this browser."));
      };
    };
  });
}
export async function installFactoryBrick(pkg) {
  await verifyFactoryPackage(pkg);
  return shelf((store) => store.put(pkg), "readwrite");
}
export async function listFactoryBricks() {
  return (await shelf((store) => store.getAll())).map(
    ({ code, markdown, ...metadata }) => metadata,
  );
}
export function getFactoryBrick(id) {
  return shelf((store) => store.get(id));
}

export async function runFactoryBrick(pkgOrId, file, { signal } = {}) {
  const pkg = typeof pkgOrId === "string" ? await getFactoryBrick(pkgOrId) : pkgOrId;
  if (!pkg || !(pkg.code instanceof Blob))
    throw Error("Install this brick in this browser or open its saved package.");
  await verifyFactoryPackage(pkg);
  const spec = normalizeFactoryFields(pkg);
  if (
    !(file instanceof File) ||
    !spec.accepts.includes(file.name.match(/\.([^.]+)$/)?.[1]?.toLowerCase())
  )
    throw Error("Choose a " + spec.accepts.map((ext) => "." + ext).join(" or ") + " file.");
  if (file.size > 32 * mib || pkg.code.size > 8 * mib)
    throw Error("Factory bricks accept input files up to 32 MB and code up to 8 MB.");
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.sandbox = "allow-scripts";
    frame.hidden = true;
    frame.title = "Brick test runner";
    const channel = new MessageChannel();
    const timer = setTimeout(
      () =>
        finish(
          null,
          Error("This brick took longer than 15 seconds. Try a smaller file or check your code."),
        ),
      15000,
    );
    function finish(value, error) {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      frame.remove();
      channel.port1.close();
      channel.port2.close();
      if (error) reject(error);
      else resolve(value);
    }
    const cancel = () => finish(null, signal.reason || new DOMException("Stopped", "AbortError"));
    signal?.addEventListener("abort", cancel, { once: true });
    channel.port1.onmessage = ({ data }) => {
      if (!(data?.blob instanceof Blob) || data.blob.size > 32 * mib)
        return finish(
          null,
          Error(String(data?.error || "The brick did not return a file.").slice(0, 800)),
        );
      const suggested =
        typeof data.filename === "string"
          ? data.filename
              .split(/[\\/]/)
              .at(-1)
              .replace(/[\x00-\x1f<>:"|?*]/g, "_")
              .slice(0, 200)
          : "";
      const stem = file.name.replace(/\.[^.]*$/, "") || "result";
      const name =
        suggested && suggested.toLowerCase().endsWith("." + spec.produces)
          ? suggested
          : stem + "." + brickSlug(spec.name) + "." + spec.produces;
      finish(
        new File([data.blob], name, { type: mime[spec.produces] || "application/octet-stream" }),
      );
    };
    frame.onload = () =>
      frame.contentWindow.postMessage(
        { worker: workerSource(), payload: { runtime: spec.runtime, code: pkg.code, file } },
        "*",
        [channel.port2],
      );
    frame.src = runner.href;
    document.body.append(frame);
  });
}
