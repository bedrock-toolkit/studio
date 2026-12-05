import { runMediaWorker } from "../media-worker.js";

export async function run(input, context = {}) {
  if (input?.type !== "https://bedrock-toolkit.github.io/studio/studio/vocab#InterviewVideo" || !input.value) {
    throw new Error("Connect a video recording to take still frames.");
  }
  const { blob, duration } = input.value;
  if (!(blob instanceof Blob) || !blob.size || !Number.isFinite(duration) || duration <= 0) {
    throw new Error("Choose a video with a known length to take still frames.");
  }
  if (blob.size > 128 * 1024 * 1024) throw new Error("Choose a video smaller than 128 MiB for this brick.");
  const count = context.options?.frameCount ?? 3;
  if (!Number.isInteger(count) || count < 1 || count > 12)
    throw new Error("Choose between 1 and 12 still pictures.");
  return runMediaWorker(new URL("./worker.js", import.meta.url), { blob, duration, count }, context);
}
