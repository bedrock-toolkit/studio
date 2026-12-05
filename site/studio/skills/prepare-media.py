"""Reproduce the two bundled media engines with Python 3 and Node.js 20+."""
import gzip
import hashlib
import io
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile
import urllib.request

ROOT = Path(__file__).resolve().parent


def package_files(url, digest, names):
    with urllib.request.urlopen(url) as response:
        archive = response.read()
    if hashlib.sha256(archive).hexdigest() != digest:
        raise ValueError(f"Package checksum mismatch: {url}")
    with tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz") as tar:
        return [tar.extractfile(f"package/{name}").read() for name in names]


def compress(path, data):
    with path.open("wb") as file, gzip.GzipFile(filename="", fileobj=file, mode="wb", mtime=0) as writer:
        writer.write(data)


def static_praat_bindings(source, wasm):
    # Embind registers a finite set of signatures for this exact binary. Capture the
    # upstream factories at packaging time so browsers never need eval / new Function.
    signature = """[isClassMethodFunc, returns, isAsync, ...argTypes.map(t =>
        !t ? "-" : t.destructorFunction === null ? "n" : t.destructorFunction === undefined ? "s" : "d"
      )].join("/")"""
    instrument = "return new Function(args1, invokerFnBody);"
    if source.count(instrument) != 1:
        raise ValueError("Unexpected upstream Embind glue")
    logger = f"globalThis.factories.set({signature}, 'function (' + args1.join(',') + ') {{' + invokerFnBody + '}}');"
    with tempfile.TemporaryDirectory() as work:
        tmp = Path(work)
        (tmp / "praat.mjs").write_text(source.replace(instrument, logger + instrument))
        (tmp / "praat.wasm").write_bytes(wasm)
        (tmp / "capture.mjs").write_text("""
import create from "./praat.mjs";
globalThis.factories = new Map();
(await create()).praatInit();
console.log(JSON.stringify([...factories]));
""")
        entries = json.loads(subprocess.check_output(["node", str(tmp / "capture.mjs")], text=True))
    start = source.index("  function createJsInvoker(")
    end = source.index("  function getRequiredArgCount(", start)
    factories = ",\n".join(f"{json.dumps(k)}: {fn}" for k, fn in entries)
    patch = f"""
  // Brickbox: ahead-of-time Emscripten invokers for this pinned Praat build.
  const staticInvokers = {{{factories}}};
  function createJsInvoker(argTypes, isClassMethodFunc, returns, isAsync) {{
    return staticInvokers[{signature}];
  }}
"""
    return source[:start] + patch + source[end:]


if __name__ == "__main__":
    praat_glue, praat_binary = package_files(
        "https://registry.npmjs.org/praat-wasm/-/praat-wasm-6.4.6200.tgz",
        "2b03b33177c65ad897e5061cfb2319d6378bb03840dab68d65469baf7feccacc",
        ["dist/praat.mjs", "dist/praat.wasm"],
    )
    praat_dir = ROOT / "pitch" / "engine"
    praat_dir.mkdir(exist_ok=True)
    (praat_dir / "praat.mjs").write_text(static_praat_bindings(praat_glue.decode(), praat_binary))
    compress(praat_dir / "praat.wasm.gz", praat_binary)
    ff_glue, ff_binary = package_files(
        "https://registry.npmjs.org/@ffmpeg/core/-/core-0.12.10.tgz",
        "d00089ce82e1bdf637ddbe42e0c3d41a1ba8cf4c9e825e7fa4d0bb970e844bd4",
        ["dist/esm/ffmpeg-core.js", "dist/esm/ffmpeg-core.wasm"],
    )
    ff_dir = ROOT / "frames" / "engine"
    ff_dir.mkdir(exist_ok=True)
    (ff_dir / "ffmpeg-core.mjs").write_bytes(ff_glue)
    compress(ff_dir / "ffmpeg-core.wasm.gz", ff_binary)
