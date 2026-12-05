import createFFmpeg from "./engine/ffmpeg-core.mjs";
import { loadEngineBytes, serveMediaWorker } from "../media-worker.js";

function pngUrl(bytes) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Couldn’t open the still frame."));
    reader.readAsDataURL(new Blob([bytes], { type: "image/png" }));
  });
}

serveMediaWorker(async ({ blob, duration }, progress) => {
  progress(null, "Loading FFmpeg…");
  const wasmBinary = await loadEngineBytes(new URL("./engine/ffmpeg-core.wasm.gz", import.meta.url));
  const ff = await createFFmpeg({ wasmBinary });
  const times = [];
  ff.setLogger(({ message }) => {
    // showinfo runs *after* selection and reports the presentation time of each retained frame.
    if (!message.includes("Parsed_showinfo")) return;
    const match = /\bn:\s*\d+\s+pts:\s*-?\d+\s+pts_time:\s*([-+.\deE]+)/.exec(message);
    if (match) times.push(Number(match[1]));
  });
  ff.setProgress(({ time }) => {
    if (Number.isFinite(time)) progress(Math.max(0, Math.min(0.99, time / (duration * 1_000_000))), "Reading video frames…");
  });
  ff.FS.writeFile("/clip", new Uint8Array(await blob.arrayBuffer()));
  progress(0, "Reading video frames…");
  const middle = duration * 0.5;
  const late = duration * 0.85;
  const select = `isnan(prev_selected_t)+gte(t,${middle})*lt(prev_selected_t,${middle})+gte(t,${late})*lt(prev_selected_t,${late})`;
  ff.setTimeout(120000);
  const status = ff.exec("-hide_banner", "-protocol_whitelist", "file", "-threads", "1",
    "-i", "/clip", "-map", "0:V:0", "-an", "-sn", "-dn", "-vf",
    `select='${select}',showinfo,scale=w='clip(round(360*dar),1,480)':h='clip(round(480/dar),1,360)',setsar=1`,
    "-fps_mode", "vfr", "-frames:v", "3", "-c:v", "png", "-threads", "1", "/still-%d.png");
  if (status !== 0 || !times.length) {
    throw new Error("FFmpeg couldn’t read a video track. Try a short MP4 or WebM recording.");
  }
  const frames = [];
  for (const [index, time] of times.slice(0, 3).entries()) {
    const png = ff.FS.readFile(`/still-${index + 1}.png`);
    frames.push({ time, url: await pngUrl(png) });
  }
  return { frames, engine: "FFmpeg 5.1.4", unit: "seconds" };
});
