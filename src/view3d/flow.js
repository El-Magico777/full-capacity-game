// Read the rolling trail buffer from the newest tick, not its storage order.
// An older crossing must not paint over the path people are taking now.
export function recentTrails({ frames, tick }, limit = frames.length) {
  const end = tick % frames.length;
  return Array.from({ length: Math.min(frames.length, limit) },
    (_, age) => frames[(end - age + frames.length) % frames.length]);
}

// Reduce measured motion to a few directions, not an inferred route or a forecast.
// Bucket headings separately so counterflow never cancels itself into a stationary dot.
export function directions(frames, seconds) {
  const cells = new Map(), min = (0.25 * seconds) ** 2, max = (3 * seconds) ** 2;
  for (const { data, used } of frames) for (let i = 0; i < used * 5; i += 5) {
    const x = data[i + 2], y = data[i + 3], dx = x - data[i], dy = y - data[i + 1];
    const speed2 = dx * dx + dy * dy;
    if (!(speed2 >= min && speed2 <= max)) continue; // jitter and discontinuities
    const heading = (Math.round(Math.atan2(dy, dx) * 4 / Math.PI) + 8) % 8;
    const key = (Math.floor(x / 8) * 1024 + Math.floor(y / 8)) * 8 + heading;
    let c = cells.get(key);
    if (!c) cells.set(key, c = { x: 0, y: 0, dx: 0, dy: 0, count: 0 });
    c.x += x; c.y += y; c.dx += dx; c.dy += dy; c.count++;
  }
  const picks = [];
  for (const c of cells.values()) {
    if (c.count < 2) continue;
    const length = Math.hypot(c.dx, c.dy);
    picks.push({ x: c.x / c.count, y: c.y / c.count, dx: c.dx / length, dy: c.dy / length, weight: length });
  }
  return picks.sort((a, b) => b.weight - a.weight);
}

// The trace spans 20 seconds; arrows explain the last four. Pausing
// changes the glyph, never the observations used to infer its direction.
export function trailDirections(trails, seconds) {
  return favorOpposing(directions(recentTrails(trails, Math.round(4 / seconds)), seconds));
}

function favorOpposing(picks) {
  // Adjacent measured cells on the same axis get first pick together.
  // An unrelated turn near the junction must not hide half a counterflow.
  // Two candidates per 18 available signs bounds the work on large sites.
  const limit = Math.min(36, picks.length), paired = new Set();
  for (let i = 0; i < limit; i++) {
    const a = picks[i];
    if (paired.has(a)) continue;
    for (let j = i + 1; j < limit; j++) {
      const b = picks[j];
      if (b.weight < a.weight * 0.15) break;
      if (paired.has(b) || a.dx * b.dx + a.dy * b.dy > -0.95) continue;
      const x = b.x - a.x, y = b.y - a.y;
      // One adjacent 8 m cell, with room for a ~3 m lane separation.
      if (x * x + y * y > 100 || Math.abs(x * a.dx + y * a.dy) < 4) continue;
      if (Math.abs(x * a.dy - y * a.dx) > 3 || Math.abs(x * b.dy - y * b.dx) > 3) continue;
      paired.add(a); paired.add(b); break;
    }
  }
  return paired.size ? [...paired, ...picks.filter(p => !paired.has(p))] : picks;
}

// Local crowd photos only contain people inside the incident square. Keep
// measured arrows from the connected paths as well, including the split.
// No visitor objects are retained by a photo.
export function snapshotDirections(people, seconds) {
  const data = [];
  for (const p of people) {
    if (p.state === "walk" && !p.down) data.push(p.prevX, p.prevY, p.x, p.y, p.r);
  }
  return directions([{ data, used: data.length / 5 }], seconds);
}
