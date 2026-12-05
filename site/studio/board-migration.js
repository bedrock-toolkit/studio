// The former workbench grouped method IDs under interview-local section names.
// Stage those groups before the renderer knows the methods' world coordinates.
import { addItem, place } from "./board-model.js";

export function prepareWorkbenchSections(board, interviews, savedBoard) {
  if (savedBoard === undefined) {
    const groups = [];
    for (const interview of interviews) {
      const byName = new Map();
      for (const name of interview.view.sectionNames || [])
        if (name && !byName.has(name)) byName.set(name, []);
      for (const node of interview.kit.nodes) {
        const name = interview.view.sections?.[node.id];
        if (!name) continue;
        if (!byName.has(name)) byName.set(name, []);
        byName.get(name).push(node.id);
      }
      for (const [title, members] of byName)
        groups.push({
          id: crypto.randomUUID(),
          interviewId: interview.id,
          title,
          members,
        });
    }
    if (groups.length) board.pendingSections = groups;
    return;
  }
  if (savedBoard.pendingSections === undefined) return;
  const fail = () => {
    throw new Error("These saved workbench sections could not be opened.");
  };
  if (!Array.isArray(savedBoard.pendingSections)) fail();
  const ids = new Set(board.items.map((item) => item.id)),
    groups = [];
  for (const group of savedBoard.pendingSections) {
    const interview = interviews.find((i) => i.id === group?.interviewId);
    if (
      !interview ||
      typeof group.id !== "string" ||
      !group.id.trim() ||
      ["__proto__", "prototype", "constructor"].includes(group.id) ||
      ids.has(group.id) ||
      Object.hasOwn(board.positions, group.id) ||
      typeof group.title !== "string" ||
      !group.title ||
      !Array.isArray(group.members) ||
      !group.members.every((id) => typeof id === "string")
    )
      fail();
    ids.add(group.id);
    const members = new Set(group.members);
    groups.push({
      id: group.id,
      interviewId: interview.id,
      title: group.title,
      members: interview.kit.nodes
        .filter((n) => members.has(n.id))
        .map((n) => n.id),
    });
  }
  if (groups.length) board.pendingSections = groups;
}

function covers(frame, bounds) {
  const x = bounds.x + bounds.width / 2,
    y = bounds.y + bounds.height / 2;
  return (
    x >= frame.x &&
    x <= frame.x + frame.width &&
    y >= frame.y &&
    y <= frame.y + frame.height
  );
}

export function migrateWorkbenchSections(study, entries) {
  const board = study.board,
    pending = board.pendingSections;
  if (!pending?.length) return [];
  const placements = new Map(),
    sections = [],
    remaining = [];
  for (const entry of entries) {
    const stored = board.positions[entry.key] || {};
    const { x, y, width, height } = { ...entry, ...stored };
    if ([x, y, width, height].every(Number.isFinite) && width > 0 && height > 0)
      placements.set(entry.key, { x, y, width, height });
  }
  // Existing placed objects also occupy space if a migration was exported
  // between staging and the first paint.
  for (const item of board.items) {
    const { x, y, width = 240, height = 160 } = board.positions[item.id];
    placements.set(item.id, { x, y, width, height });
  }
  function freeY() {
    let bottom = 0;
    for (const p of placements.values())
      bottom = Math.max(bottom, p.y + p.height);
    return bottom + 48;
  }
  for (const group of pending) {
    const interviewEntries = entries.filter(
      (entry) => entry.interview.id === group.interviewId,
    );
    const interview = study.interviews.find(
      (record) => record.id === group.interviewId,
    );
    const expected = new Set(
      (interview?.kit.nodes || [])
        .filter((node) => group.members.includes(node.id))
        .map((node) => node.id),
    );
    const members = new Map();
    for (const entry of interviewEntries) {
      if (
        entry.kind === "method" &&
        expected.has(entry.node.id) &&
        placements.has(entry.key)
      )
        members.set(entry.key, placements.get(entry.key));
    }
    if (!interviewEntries.length || members.size !== expected.size) {
      remaining.push(group);
      continue;
    }
    const folder = interviewEntries.find((e) => e.kind === "folder");
    let frame;
    if (members.size) {
      let left = Infinity,
        top = Infinity,
        right = -Infinity,
        bottom = -Infinity;
      for (const p of members.values()) {
        left = Math.min(left, p.x);
        top = Math.min(top, p.y);
        right = Math.max(right, p.x + p.width);
        bottom = Math.max(bottom, p.y + p.height);
      }
      frame = {
        x: left - 24,
        y: top - 52,
        width: right - left + 48,
        height: bottom - top + 76,
      };
      // An old named group may interleave with other branches of the new
      // canvas. Translate the group intact so moving its frame won't collect
      // unrelated methods. Otherwise the original coordinates stay intact.
      const collision = [...placements].some(
        ([key, p]) => !members.has(key) && covers(frame, p),
      );
      const dy = collision ? freeY() - frame.y : 0;
      frame.y += dy;
      for (const [key, p] of members)
        placements.set(key, place(board, key, { ...p, y: p.y + dy }));
    } else {
      frame = {
        x: placements.get(folder?.key)?.x || 0,
        y: freeY(),
        width: 360,
        height: 160,
      };
    }
    const section = addItem(
      board,
      { id: group.id, kind: "section", title: group.title, color: "sky" },
      frame,
    );
    placements.set(section.id, frame);
    sections.push(section);
  }
  if (remaining.length) board.pendingSections = remaining;
  else delete board.pendingSections;
  if (sections.length) study.touch();
  return sections;
}
