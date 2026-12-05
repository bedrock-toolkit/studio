export const gridSize = 16;

export function snapPoint(position) {
  return {
    ...position,
    x: Math.round(position.x / gridSize) * gridSize,
    y: Math.round(position.y / gridSize) * gridSize,
  };
}
