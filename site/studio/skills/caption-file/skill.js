export function hasTimedWords({ segments }) {
  return (
    Array.isArray(segments) &&
    segments.length > 0 &&
    segments.every(
      (row) =>
        Number.isFinite(row?.start) &&
        Number.isFinite(row.end) &&
        row.start >= 0 &&
        Math.round(row.end * 1000) > Math.round(row.start * 1000) &&
        typeof row.text === "string" &&
        row.text.trim().length > 0,
    )
  );
}

export async function run(input) {
  const { segments, name } = input.value;
  if (!hasTimedWords(input.value))
    throw Error(
      "Each passage needs words, a start time and an end time. Use the plain transcript for untimed text.",
    );
  const filename = (name || "transcript").replace(/\.[^.]+$/, "") + ".vtt";
  return { segments, text: segments.map((row) => row.text).join("\n"), filename };
}
