"use strict";

// Which way a stage faces its field, and how wide and deep it is: the 3D view builds each stage from this.
function venueSpec(p) {
  const s = p.stage, f = p.field;
  const dx = f.x0 + f.x1 - s.x0 - s.x1, dy = f.y0 + f.y1 - s.y0 - s.y1;
  const side = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "east" : "west") : (dy > 0 ? "south" : "north");
  const across = side === "east" || side === "west";
  return { side, width: across ? s.y1 - s.y0 : s.x1 - s.x0, depth: across ? s.x1 - s.x0 : s.y1 - s.y0 };
}

// A movable stage can stand right against the fence. Fit the model, including its rear scaffold,
// inside the footprint the player sees while dragging. The performers and lights use the same deck.
function fitMovableStage({ group, deck }, { width, depth }, { min, max }) {
  const x = depth / (max.x - min.x), z = width / (max.z - min.z);
  group.scale.set(x, 1, z);
  group.position.x = -(min.x + max.x) * x / 2;
  deck.along = deck.along * x + group.position.x;
  deck.depth *= x;
  deck.width *= z;
}

// Optional kit beside a movable place needs open ground of its own.
function venueKitFits(terrain, x, y, r) {
  return x >= r && x <= W - r && y >= r && y <= H - r && !inWater(terrain, x, y, r) && !inBuilding(terrain, x, y, r)
    && !terrain.places.some(p => placeBoxes(p).some(b => x > b.x0 - r && x < b.x1 + r && y > b.y0 - r && y < b.y1 + r));
}
