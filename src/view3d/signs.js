// Screen-space layout for the 3D view. A queue and its sign move together.
// All coordinates are relative to the map, including the floating controls.
const gapX = 5, gapY = 4;
const overlaps = (a, b) => a.l < b.r + gapX && a.r > b.l - gapX && a.t < b.b + gapY && a.b > b.t - gapY;
const rect = (l, t, w, h) => ({ l, t, r: l + w, b: t + h });
const priority = ({ kind, queue }) => {
  if (kind === "say") return 5;
  if (kind.startsWith("wall")) return 4;
  if (kind === "flow") return 3;
  if (kind === "tag") return 2;
  if (kind === "place") return queue ? 0 : 1;
  return 0; // crowd numbers and countdowns
};

// Use the full pulse, not its current phase. Otherwise the arrows nearest an
// incident flicker in and out even though the game is paused.
export function markerFootprint(x, y, size, project) {
  const center = project(x, y);
  if (center.front === false) return null;
  let radius = 0;
  for (let i = 0; i < 8; i++) {
    const u = size * Math.cos(i * Math.PI / 4), v = size * Math.sin(i * Math.PI / 4);
    const rim = project(x + u, y + v);
    if (rim.front !== false) radius = Math.max(radius, Math.hypot(rim.x - center.x, rim.y - center.y));
  }
  return { x: center.x, y: center.y, radius };
}

export function positionTags(tags, hud, view, markers = []) {
  const covers = b => markers.some(c => {
    const dx = Math.max(b.l - c.x, c.x - b.r, 0), dy = Math.max(b.t - c.y, c.y - b.b, 0);
    return dx * dx + dy * dy < (c.radius + 3) ** 2;
  });
  // Keep the whole measured stream clear of building names, including
  // positions between the sparse arrows selected for display.
  const flows = tags.filter(t => t.kind === "flow");
  const inFlow = r => flows.some(t => t.x >= r.l - 5 && t.x <= r.r + 5 && t.y >= r.t - 5 && t.y <= r.b + 5);
  const signs = new Map(tags.filter(a => a.kind === "place").map(a => [a.id, a]));
  for (const a of tags) if (a.owner && signs.has(a.owner)) signs.get(a.owner).queue = a;
  // Reserve the short stems too. A perfectly separate Transit board can still
  // draw its pole straight through the Gate text (the stadium's tram stop).
  const stems = [...signs.values()].map(s => ({ ...rect(s.x - 1, s.y - 28, 2, 29), id: s.id }));
  const boxes = hud.slice(), arrows = [], spacing = Math.max(90, Math.min(156, view.w / 13));
  const free = b => b.l >= 1 && b.t >= 1 && b.r < view.w && b.b < view.h && !boxes.some(o => overlaps(o, b));
  for (const a of tags.sort((p, q) => priority(p) - priority(q))) {
    if (a.owner && signs.has(a.owner)) continue;
    const { x, y, w, h, kind, queue } = a;
    if (kind === "flow") {
      // Only a *visible* arrow reserves space. A hidden one behind a sign must not
      // suppress the next arrow on the same approach.
      if (arrows.length === 18) continue;
      const r = rect(Math.round(x - w / 2), Math.round(y - h / 2), w, h);
      if (!free(r) || covers(r)) continue;
      if (arrows.some(s => {
        const dot = Math.cos(a.angle - s.angle);
        const distance = Math.hypot(s.x - x, s.y - y);
        // Opposite arrows can sit a little closer on a short bridge.
        // free(r) still enforces the full box and its clearance.
        if (distance < 36 && dot > -0.95) return true;
        if (dot < -0.75 || distance >= (dot < 0.6 ? 56 : spacing)) return false;
        // Space repeated arrows out along the same arm. On opposite sides of a
        // marked junction that rule can erase the entire short outgoing arm.
        return !markers.some(m => {
          const ax = x - m.x, ay = y - m.y, bx = s.x - m.x, by = s.y - m.y;
          const da = Math.hypot(ax, ay), db = Math.hypot(bx, by);
          return Math.max(da, db) < m.radius + spacing * 0.65 && ax * bx + ay * by < da * db * 0.5;
        });
      })) continue;
      arrows.push(a); a.box = r; boxes.push(r);
      continue;
    }
    const spot = kind.startsWith("spot");
    if (kind !== "place" && !spot) {
      // Leave space for the point under a speech bubble. Never move it to a different visitor.
      const speech = kind === "say";
      // A building can use a second spot on its own roof before giving up
      // its name to a direction arrow. Never displace the arrow or a warning.
      for (const at of a.anchors ? [a, ...a.anchors] : [a]) {
        const r = rect(Math.round(at.x - w / 2), Math.round(at.y - h / 2) - (speech ? 10 : 0), w, h);
        if (speech) r.b += 6;
        if (!free(r) || ((speech || kind.startsWith("wall")) && covers(r)) || (a.anchors && inFlow(r))) continue;
        a.box = r; boxes.push(r); break;
      }
      continue;
    }

    const width = Math.max(w, queue?.w || 0), height = h + (queue ? queue.h + 1 : 0);
    // Try the usual side of the pole, then its other side, before adding height.
    // Negative lifts place the sign below its anchor (e.g. at the top edge of the screen).
    const lifts = spot ? [-22, -6, 22, -48, 48] : [28, 6, 54, -15, 80, -42, 106];
    const sides = [x - 1, x - width + 3, x - width / 2];
    if (spot) {
      // A badge just below a junction can cover an entire branch. Prefer
      // whichever close-by position cuts across the fewest moving groups.
      const below = (a.occupied || flows).filter(t => t.y >= y + 11 && t.y < y + 33 + height);
      if (below.length) {
        const cost = left => below.reduce((n, t) => n + (t.x > left - 16 && t.x < left + width + 16 ? 1 : 0), 0);
        sides.push(x + 46, x - width - 46);
        sides.sort((a, b) => cost(a) - cost(b));
      }
    }
    // A pin can be behind a panel. Allow a short angled leader at its edge.
    const extra = [];
    for (const p of hud) {
      if (x < p.l || x > p.r) continue;
      // The result card can cover the entire venue on a narrower screen.
      // Dock to its inside edge only if the pin is actually hidden: the card
      // itself masks the long part of the leader, never the open playing field.
      const hidden = p.card && kind === "place" && y >= p.t && y <= p.b;
      if (x - p.l <= 94 || (hidden && p.l > view.w - p.r)) extra.push(p.l - width - gapX - 1);
      if (p.r - x <= 94 || (hidden && p.l < view.w - p.r)) extra.push(p.r + gapX + 1);
    }
    // The marker takes precedence over a pole. If a location is boxed in
    // on all sides, do not lose the name or its queue altogether.
    search: for (const pass of (markers.length ? [0, 1, 2] : [0, 1])) for (const choices of [sides, extra]) for (const lift of lifts) {
      const t = Math.round(lift > 0 ? y - lift - height : y - lift);
      for (const left of choices) {
        const l = Math.round(Math.max(2, Math.min(left, view.w - width - 2)));
        const group = rect(l, t, width, height);
        if (!free(group) || (pass < 2 && covers(group))) continue;
        if (pass === 0 && stems.some(s => s.id !== a.id && overlaps(s, group))) continue;
        boxes.push(group);
        const align = size => Math.min(group.r - size, Math.max(l, Math.round(x - size / 2)));
        const top = lift > 0 ? group.b - h : t;
        if (queue) queue.box = rect(align(queue.w), lift > 0 ? t : t + h + 1, queue.w, queue.h);
        a.box = rect(align(w), top, w, h);
        const pin = Math.round(Math.min(w - 3, Math.max(1, x - a.box.l)));
        const dx = x - a.box.l - pin, dy = y - (lift > 0 ? top + h : top);
        a.leader = { pin, below: lift < 0, length: Math.round(Math.hypot(dx, dy)), angle: Math.atan2(-dx, dy) };
        break search;
      }
    }
  }
}
