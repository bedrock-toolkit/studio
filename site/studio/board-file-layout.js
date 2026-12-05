// A folder's children are ordinary canvas objects with absolute positions. Only
// their arrangement inside a folder is automatic; loose files keep their places.
export const fileSize = { width: 208, height: 80 };
export const emptyFolderSize = { width: 240, height: 160 };
export { snapPoint as snapFilePoint } from "./board-grid.js";

export function folderTrail(board, item) {
  const trail = [];
  const seen = new Set();
  for (let folder = item; folder && !seen.has(folder.id); ) {
    seen.add(folder.id);
    if (folder.kind === "file-folder") trail.unshift(folder);
    folder = folder.parentId && board.items.find((other) => other.id === folder.parentId);
  }
  return trail;
}

export function folderAt(board, point, excludedId = null) {
  const hits = board.items.filter((item) => {
    if (item.kind !== "file-folder") return false;
    const pos = board.positions[item.id];
    return (
      pos &&
      point.x >= pos.x &&
      point.x < pos.x + pos.width &&
      point.y >= pos.y &&
      point.y < pos.y + pos.height &&
      (!excludedId || !folderTrail(board, item).some((folder) => folder.id === excludedId))
    );
  });
  return hits.sort((a, b) => folderTrail(board, b).length - folderTrail(board, a).length)[0];
}

export function reflowFileFolders(board) {
  const children = new Map();
  for (const item of board.items) {
    if (!item.parentId || !["board-file", "file-folder"].includes(item.kind)) continue;
    if (!children.has(item.parentId)) children.set(item.parentId, []);
    children.get(item.parentId).push(item);
  }
  const pad = 16,
    top = 64;
  function arrange(folder, x, y) {
    const list = children.get(folder.id) || [];
    const files = list.filter((child) => child.kind === "board-file");
    const columns = Math.min(2, files.length);
    let width = Math.max(emptyFolderSize.width, columns * (fileSize.width + pad) + pad);
    let cursor = y + top;
    for (const [index, file] of files.entries()) {
      board.positions[file.id] = {
        x: x + pad + (index % columns) * (fileSize.width + pad),
        y: cursor + Math.floor(index / columns) * (fileSize.height + pad),
        ...fileSize,
      };
    }
    if (files.length) cursor += Math.ceil(files.length / columns) * (fileSize.height + pad);
    for (const child of list.filter((child) => child.kind === "file-folder")) {
      arrange(child, x + pad, cursor);
      const size = board.positions[child.id];
      width = Math.max(width, size.width + 2 * pad);
      cursor += size.height + pad;
    }
    board.positions[folder.id] = {
      x,
      y,
      width,
      height: Math.max(cursor - y, emptyFolderSize.height),
    };
  }
  for (const folder of board.items.filter(
    (item) => item.kind === "file-folder" && !item.parentId,
  )) {
    const { x, y } = board.positions[folder.id];
    arrange(folder, x, y);
  }
}
