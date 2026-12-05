import { zipSync, unzipSync } from "../studio/vendor/fflate/browser.js";
import {
  skillManifest,
  brickSlug,
  wasmAdapter,
  buildFactoryBrick,
} from "../studio/factory-registry.js";

export function readMarkdown(text, spec) {
  if (typeof text !== "string" || text.length > 65536)
    throw Error("Keep SKILL.md under 64,000 characters.");
  const parts = /^---\r?\n([\s\S]*?)\r?\n---\r?\n+([\s\S]+)$/.exec(text);
  if (!parts) throw Error("Start SKILL.md with a name and description between --- lines.");
  const name = parts[1].match(/^name:\s*(.+)$/m)?.[1]?.trim();
  if (name !== brickSlug(spec.name))
    throw Error("Set the SKILL.md name to " + brickSlug(spec.name) + " to match skill.json.");
  const desc = parts[1].match(/^description:\s*(.+)$/m)?.[1]?.trim();
  let description = desc;
  if (desc?.startsWith('"')) {
    try {
      description = JSON.parse(desc);
    } catch {
      throw Error("Check the description in SKILL.md.");
    }
  }
  if (description !== spec.description)
    throw Error("Use the same description in SKILL.md and skill.json.");
  if (!parts[2].trim()) throw Error("Add instructions to SKILL.md.");
  return parts[2].trim();
}
function packageFiles(pkg) {
  const members = new Map([
    ["SKILL.md", new Blob([pkg.markdown])],
    ["skill.json", new Blob([JSON.stringify(skillManifest(pkg), null, 2) + "\n"])],
    [pkg.entry, pkg.code],
  ]);
  if (pkg.runtime === "wasm") members.set("skill.js", new Blob([wasmAdapter()]));
  return members;
}
export async function downloadPackage(pkg) {
  const files = {};
  for (const [name, blob] of packageFiles(pkg))
    files[name] = new Uint8Array(await blob.arrayBuffer());
  return new Blob([zipSync(files, { level: 0 })], { type: "application/zip" });
}
export async function writePackageFolder(pkg, parent) {
  const slug = brickSlug(pkg.name);
  let name = slug,
    suffix = 2;
  for (;;) {
    try {
      await parent.getDirectoryHandle(name);
    } catch (error) {
      if (error.name === "NotFoundError") break;
      if (error.name !== "TypeMismatchError") throw error;
    }
    name = slug + "-" + suffix++;
  }
  const folder = await parent.getDirectoryHandle(name, { create: true });
  for (const [filename, blob] of packageFiles(pkg)) {
    const handle = await folder.getFileHandle(filename, { create: true });
    const stream = await handle.createWritable();
    try {
      await stream.write(blob);
      await stream.close();
    } catch (error) {
      try {
        await stream.abort();
      } catch {}
      throw error;
    }
  }
  return name;
}
const limits = {
  "skill.json": 16384,
  "SKILL.md": 256 * 1024,
  "skill.js": 8 * 1024 * 1024,
  "module.wasm": 8 * 1024 * 1024,
};
async function unpack(member) {
  const spec = JSON.parse(await (await member("skill.json")).text());
  if (spec.format !== 1 || spec.entry !== skillManifest(spec).entry)
    throw Error("Check the entry file in skill.json.");
  const body = readMarkdown(await (await member("SKILL.md")).text(), spec);
  const pkg = await buildFactoryBrick(spec, await member(spec.entry), body);
  return { pkg, body };
}
export async function readPackage(file) {
  if (file.kind === "directory") {
    return unpack(async (name) => {
      const handle = await file.getFileHandle(name);
      const entry = await handle.getFile();
      if (entry.size > limits[name]) throw Error(name + " is too large for a brick package.");
      return entry;
    });
  }
  if (file.size > 10 * 1024 * 1024) throw Error("Choose a brick package under 10 MB.");
  let members;
  const seen = new Set();
  try {
    members = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (entry) => {
        if (!Object.hasOwn(limits, entry.name)) return false;
        if (seen.has(entry.name) || entry.originalSize > limits[entry.name]) throw Error();
        seen.add(entry.name);
        return true;
      },
    });
  } catch {
    throw Error("This ZIP could not be read as a brick package.");
  }
  return unpack((name) => {
    if (!members[name]) throw Error("The brick package is missing " + name + ".");
    return new Blob([members[name]]);
  });
}
