import {
  brickSlug,
  buildFactoryBrick,
  installFactoryBrick,
  runFactoryBrick,
  skillBody,
  skillManifest,
  skillMarkdown,
} from "../studio/factory-registry.js";
import { downloadPackage, readMarkdown, readPackage, writePackageFolder } from "./package.js";

const el = (id) => document.getElementById(id);
const form = el("form");
const boardURL = new URL("../studio/board.html", location.href);
const project = new URL(location.href).searchParams.get("project");
if (project) boardURL.searchParams.set("project", project);
document.querySelector(".navigation a:last-child").href = boardURL.href;
let code,
  runtime,
  body,
  testFile,
  tested,
  controller,
  resultURL,
  generation = 0,
  loading = 0;
const example = {
  name: "Count words",
  author: "Brickbox",
  description: "Count the words in a text file.",
  accepts: ["txt", "md"],
  produces: "csv",
  runtime: "javascript",
  limitations:
    "Counts words separated by whitespace. Punctuation stays with the word. Languages without word spaces need another method.",
  reference: "",
};
const sample = new File(
  ["The platform sign changed twice.\nI checked the board again.\n"],
  "field-notes.txt",
  { type: "text/plain" },
);
const exampleCode = [
  "export async function run(file) {",
  "  const text = (await file.text()).trim();",
  "  const words = text ? text.split(/\\s+/u).length : 0;",
  '  return "words\\n" + words + "\\n";',
  "}",
  "",
].join("\n");
function fields() {
  return { ...Object.fromEntries(new FormData(form)), runtime };
}
function setFields(spec) {
  for (const [key, value] of Object.entries(spec)) {
    const field = form.elements.namedItem(key);
    if (field) field.value = Array.isArray(value) ? value.join(", ") : value;
  }
}
function status(id, message, error = false) {
  const box = el(id);
  box.textContent = message;
  box.classList.toggle("error", error);
}
function clearTest() {
  generation++;
  controller?.abort();
  controller = null;
  tested = null;
  if (resultURL) {
    URL.revokeObjectURL(resultURL);
    resultURL = null;
  }
  el("result").hidden = el("finish").hidden = el("cancel").hidden = true;
  el("preview").classList.remove("working");
  status("run-status", "");
}
function redraw() {
  const values = fields();
  el("form").hidden = !code;
  el("brick-name").textContent = values.name?.trim() || "Your brick";
  el("brick-by").textContent = values.author?.trim()
    ? "By " + values.author.trim()
    : code
      ? runtime === "wasm"
        ? "WebAssembly"
        : "JavaScript"
      : "Choose code to get started";
  el("test-label").textContent = testFile ? testFile.name : "Test file";
  el("file-hint").textContent = testFile
    ? testFile.size.toLocaleString() + " bytes"
    : !code
      ? "Add your code first."
      : "Drop a file here to try this brick.";
  el("choose-test").disabled = !code;
  el("choose-test").textContent = testFile ? "Change test file" : "Choose test file";
  el("run").disabled = !code || !testFile || Boolean(controller);
  el("run").classList.toggle("primary", !tested);
  el("run").textContent = tested ? "Run again" : "Run test";
  el("sample").hidden =
    !code ||
    !String(values.accepts)
      .split(/[,\s]+/)
      .some((ext) => /^\.?txt$/i.test(ext)) ||
    testFile === sample;
}
function use(spec, source, filename, customBody, sampleFile) {
  clearTest();
  code = source;
  runtime = spec.runtime;
  body = customBody;
  testFile = sampleFile;
  form.reset();
  setFields(spec);
  el("drop-title").textContent = filename;
  el("drop-detail").textContent =
    runtime === "wasm" ? "Compiled WebAssembly module" : "JavaScript module";
  el("browse").textContent = "Change file";
  el("browse").classList.remove("primary");
  status("code-status", "");
  redraw();
}
function chooseTest(file) {
  if (!file) return;
  clearTest();
  testFile = file;
  redraw();
}
async function load(file) {
  if (!file) return;
  const seq = ++loading;
  try {
    if (file.kind === "directory" || /\.zip$/i.test(file.name)) {
      const loaded = await readPackage(file);
      if (seq === loading) {
        const custom = loaded.body === skillBody(loaded.pkg).trim() ? undefined : loaded.body;
        use(loaded.pkg, loaded.pkg.code, file.name, custom);
      }
      return;
    }
    const kind = /\.wasm$/i.test(file.name)
      ? "wasm"
      : /\.(m?js)$/i.test(file.name)
        ? "javascript"
        : "";
    if (!kind || !file.size || file.size > 8 * 1024 * 1024)
      throw Error("Choose a JavaScript or compiled WebAssembly file up to 8 MB, or a brick ZIP.");
    if (kind === "wasm" && !WebAssembly.validate(await file.arrayBuffer()))
      throw Error("This file is not a valid compiled WebAssembly module.");
    if (seq !== loading) return;
    if (code && runtime === kind && el("drop-title").textContent === file.name) {
      use(fields(), file, file.name, body, testFile);
      return;
    }
    const label = file.name.replace(/\.[^.]*$/, "").replace(/[-_]+/g, " ");
    use({ name: label.charAt(0).toUpperCase() + label.slice(1), runtime: kind }, file, file.name);
  } catch (error) {
    if (seq === loading) status("code-status", error.message, true);
  }
}
function drop(target, handler) {
  for (const name of ["dragover", "dragleave", "drop"])
    target.addEventListener(name, (event) => {
      event.preventDefault();
      target.classList.toggle("over", name === "dragover");
      if (name === "drop") handler(event.dataTransfer.files[0], event.dataTransfer);
    });
}
el("browse").onclick = () => el("code").click();
el("code").onchange = (e) => {
  load(e.target.files[0]);
  e.target.value = "";
};
drop(el("code-drop"), async (file, transfer) => {
  try {
    const handle = await transfer.items[0]?.getAsFileSystemHandle?.();
    await load(handle?.kind === "directory" ? handle : file);
  } catch (error) {
    status("code-status", error.message, true);
  }
});
el("example").onclick = () => {
  loading++;
  use(
    example,
    new File([exampleCode], "count-words.js", { type: "text/javascript" }),
    "count-words.js",
    undefined,
    sample,
  );
  el("run").focus();
};
el("choose-test").onclick = () => el("test-file").click();
el("test-file").onchange = (e) => {
  chooseTest(e.target.files[0]);
  e.target.value = "";
};
drop(el("test-drop"), (file) => {
  if (code) chooseTest(file);
});
el("sample").onclick = () => chooseTest(sample);
form.oninput = () => {
  if (body) status("code-status", "You edited SKILL.md. Check the instructions against these changes.");
  clearTest();
  redraw();
};
form.onsubmit = (e) => e.preventDefault();
el("run").onclick = async () => {
  if (!form.reportValidity() || !testFile) return;
  clearTest();
  const version = generation;
  const abort = new AbortController();
  controller = abort;
  el("preview").classList.add("working");
  el("cancel").hidden = false;
  status("run-status", "Running on " + testFile.name + "…");
  redraw();
  try {
    const pkg = await buildFactoryBrick(fields(), code, body);
    const result = await runFactoryBrick(pkg, testFile, { signal: abort.signal });
    if (version !== generation) return;
    tested = pkg;
    resultURL = URL.createObjectURL(result);
    const link = el("download-result");
    link.href = resultURL;
    link.download = result.name;
    link.textContent = result.name;
    const preview = el("result-text");
    preview.hidden = true;
    if (["txt", "md", "json", "csv", "vtt"].includes(pkg.produces)) {
      const excerpt = await result.slice(0, 2000).text();
      if (version !== generation) return;
      preview.textContent = excerpt || "This file is empty.";
      if (result.size > 2000) preview.textContent += "\n…";
      preview.hidden = false;
    }
    el("result").hidden = el("finish").hidden = false;
    status("run-status", "Test complete. Open the result to check it.");
  } catch (error) {
    if (version === generation)
      status(
        "run-status",
        abort.signal.aborted ? "Test stopped." : error.message,
        !abort.signal.aborted,
      );
  } finally {
    if (version === generation) {
      controller = null;
      el("cancel").hidden = true;
      el("preview").classList.remove("working");
      redraw();
    }
  }
};
el("cancel").onclick = () => controller?.abort();
el("edit-docs").onclick = () => {
  if (!form.reportValidity()) return;
  try {
    const spec = skillManifest(fields());
    el("manifest").value = JSON.stringify(spec, null, 2);
    el("markdown").value = skillMarkdown(spec, body);
    status("docs-error", "");
    el("documents").showModal();
  } catch (error) {
    status("code-status", error.message, true);
  }
};
el("dismiss").onclick = () => el("documents").close();
el("apply").onclick = () => {
  try {
    const raw = JSON.parse(el("manifest").value);
    const spec = skillManifest(raw);
    if (raw.format !== 1 || spec.runtime !== runtime || spec.entry !== raw.entry)
      throw Error("Keep the format, runtime and entry for the code file you chose.");
    const edited = readMarkdown(el("markdown").value, spec);
    clearTest();
    body = edited === skillBody(spec).trim() ? undefined : edited;
    setFields(spec);
    el("documents").close();
    status("code-status", "Package files updated.");
    redraw();
  } catch (error) {
    status("docs-error", error.message, true);
  }
};
el("download").onclick = async () => {
  try {
    const pkg = tested;
    if (!pkg) return;
    const blob = await downloadPackage(pkg);
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = brickSlug(pkg.name) + ".brick.zip";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch (error) {
    status("run-status", error.message, true);
  }
};
el("save-folder").hidden = !window.showDirectoryPicker;
el("save-folder").onclick = async () => {
  const pkg = tested;
  if (!pkg) return;
  const control = el("save-folder");
  control.disabled = true;
  try {
    const parent = await showDirectoryPicker({ mode: "readwrite", id: "brickbox-factory" });
    const folder = await writePackageFolder(pkg, parent);
    status("run-status", "Brick saved in " + parent.name + "/" + folder + ".");
  } catch (error) {
    if (error.name !== "AbortError")
      status("run-status", "Could not finish saving the brick. " + error.message, true);
  } finally {
    control.disabled = false;
  }
};
el("install").onclick = async () => {
  try {
    const pkg = tested;
    if (!pkg) return;
    await installFactoryBrick(pkg);
    const target = new URL(boardURL);
    target.searchParams.set("brick", pkg.id);
    location.href = target.href;
  } catch (error) {
    status("run-status", error.message, true);
  }
};
redraw();
