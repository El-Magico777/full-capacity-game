"use strict";

// Which way a stage faces its field, and how wide and deep it is: the 3D view builds each stage from this.
function venueSpec(p) {
  const s = p.stage, f = p.field;
  const dx = f.x0 + f.x1 - s.x0 - s.x1, dy = f.y0 + f.y1 - s.y0 - s.y1;
  const side = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "east" : "west") : (dy > 0 ? "south" : "north");
  const across = side === "east" || side === "west";
  return { side, width: across ? s.y1 - s.y0 : s.x1 - s.x0, depth: across ? s.x1 - s.x0 : s.y1 - s.y0 };
}
