// Frames remember their bricks. Their bounds can then follow an entire flow
// without picking up unrelated objects merely because a frame grew over them.
import { place } from "./board-model.js";

export const isBrick = (entry) => ["flow-brick", "method"].includes(entry.kind);
const sections = (entries) =>
  [...entries.values()].filter((entry) => entry.kind === "section");
const containsCentre = (frame, box) => {
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  return (
    x >= frame.x &&
    x <= frame.x + frame.width &&
    y >= frame.y &&
    y <= frame.y + frame.height
  );
};

export function owningFrame(entries, key) {
  return sections(entries).find((frame) => frame.item.members?.includes(key));
}

export function assignFrame(entries, key, destination) {
  const current = owningFrame(entries, key);
  if (current === destination) return;
  if (current)
    current.item.members = current.item.members.filter((id) => id !== key);
  if (destination) {
    destination.item.members ||= [];
    destination.item.members.push(key);
  }
}

export function frameAt(entries, box) {
  return sections(entries)
    .filter((frame) => containsCentre(frame, box))
    .sort((a, b) => a.width * a.height - b.width * b.height)[0];
}

export function updateFrameMembers(entries, previousKeys) {
  const frames = sections(entries);
  const initializing = frames.filter((frame) => !frame.item.members);
  const bricks = [...entries.values()].filter(isBrick);
  for (const frame of frames) {
    frame.item.members = (frame.item.members || []).filter((key) =>
      entries.has(key),
    );
  }
  for (const brick of bricks) {
    if (owningFrame(entries, brick.key)) continue;
    const destination = frameAt(entries, brick);
    if (
      destination &&
      (!previousKeys.has(brick.key) || initializing.includes(destination))
    ) {
      destination.item.members.push(brick.key);
    }
  }
}

// Screen rectangles come back through the camera transform. Remove subpixel
// round-off at a grid boundary so zooming cannot grow a frame by a whole cell.
const gridFloor = (value) => Math.floor(Math.round(value * 100) / 1600) * 16;
const gridCeil = (value) => Math.ceil(Math.round(value * 100) / 1600) * 16;

export function fitFrames(board, entries, footprint, paint) {
  for (const frame of sections(entries)) {
    const members = frame.item.members
      .map((key) => entries.get(key))
      .filter(Boolean);
    if (!members.length) continue;
    const boxes = members.map(footprint);
    const x = gridFloor(Math.min(...boxes.map((b) => b.x)) - 24);
    const y = gridFloor(Math.min(...boxes.map((b) => b.y)) - 56);
    const right = gridCeil(Math.max(...boxes.map((b) => b.x + b.width)) + 24);
    const bottom = gridCeil(Math.max(...boxes.map((b) => b.y + b.height)) + 24);
    const size = { x, y, width: right - x, height: bottom - y };
    if (Object.keys(size).every((key) => frame[key] === size[key])) continue;
    place(board, frame.key, size);
    Object.assign(frame, size);
    paint(frame);
  }
}
