"use strict";

// The evening: every person is simulated on their own with a fixed 0.1 s step.
// People walk 1.1-1.5 m/s and slow down by how many people there are per m² of path just ahead of them (pace), so
// what a path carries goes with its width. Streams that cross share the ground where they cross, and streams that
// meet head-on on a path hinder each other on top of that (densityAhead). Where more people arrive than can go on,
// they press together, and that is what gets dangerous. At every junction each person picks the next path towards
// their destination; some of them walk around a jam.
// Fast-forward only runs more steps per frame.
const STEP = 0.1;
const ARRIVAL_EPS = 1e-7;
const BODY = 0.5;              // two people touch at this distance, centre to centre (m)
const PUSH = 1.8;              // how hard people push each other away (m/s² at touching distance)
const REACH = 0.25;            // how fast that push fades with distance (m)
const TAU = 0.5;               // how quickly people get back to the speed they want (s)
const AHEAD = 6;               // how far ahead on their path people steer for their lane (m)
// Everyone looks up once in LOOK steps, not all in the same one: the path ahead of them counts in columns of COLUMN
// metres wide, SEE metres deep for whoever is slower and twice that for whoever comes towards them (see lookAhead).
const LOOK = 5, COLUMN = 0.75, SEE = 4, STEER = 3.5, STICK = 1.5;   // and they steer STEER metres ahead to a side they chose, and keep to it for STICK seconds
const MET = 0.06;              // this many people per m² coming towards them, and they keep to the right
const TURN = 5;                // how fast someone turns their body at most (radians a second)
const MARGIN = 0.35;           // people keep this far from the edge of a path or a divider: whoever goes with them needs room too (m)
const EASE = 0.5;              // whoever is beside their path comes back to it by this share of each metre they walk
const EASE_MIN = 0.02;         // and by this much in a step of the evening while they hardly move (m)
const DANGER = 4;              // people per m², moving, counts as dangerous
const BUSY = 3;                // people per m² that shows amber on the map
// A spot that stays dangerous for DANGER_SECONDS is an incident: the few in the thick of it faint and lie where they
// fell, in everyone's way, until an ambulance has driven in over the paths and carried them off. The evening goes on,
// and a spot that stays dangerous has another incident. One incident fails the evening (ev.failed is the first).
// The first incident at a spot is one person, the next two, then FAINT. A first-aid post (net.posts) that stands at a
// path, with enough of its EHBO_TEAM free, sends them over the paths on foot when they can be there within EHBO_WITHIN
// seconds: they help the fainted up again, which costs FAINT_COST points each but keeps the evening safe. When no post
// can take it, or the team gets stuck in the crowd on its way, an ambulance comes, and that fails the evening.
const FAINT = 3, MEDICS_EACH = 2.5, MEDICS_MAX = 3;
// a first-aid team: how many it helps at a time, the seconds it has to get there, its speed on an empty path (m/s), the
// share of that left in the thickest crowd, and the seconds it takes to help one person up
const EHBO_TEAM = 2, EHBO_WITHIN = 45, EHBO_SPEED = 2.2, EHBO_SLOWEST = 0.25, EHBO_TREAT = 6, FAINT_COST = 250;
const AMB_SPEED = 5, AMB_SIDE = 1.7;   // an ambulance: metres per second on a free path, and the room it takes to either side
const DANGER_SECONDS = 60;     // this long dangerous in one spot fails the evening (12 minutes on the evening clock); see measure
const POINTS_PER_PERSON = 10;
// Life in the park (see stepLife): the share of a flow that still trickles in after it has ended and for how many
// minutes, the share of an audience that goes for a walk each minute and how far at most, how long before most of the
// audience moves on nobody leaves for a walk any more, the share of latecomers who take their time and their pace, and
// the share of beer tent visitors who linger on the way back.
const LATE_SHARE = 0.08, LATE_FOR = 8, RESTLESS = 0.012, STROLL_MAX = 130, STAY_PUT = 2.5, DAWDLERS = 0.3, DAWDLE = 0.6, TIPSY = 0.3;
const ADAPTIVE = 0.4;          // share of people who look at how busy the paths are
const REROUTE = 5;             // seconds between updates of how busy each path is
const SIGN_SHARE = 0.5;        // share of people who follow signs
// for them a signposted route feels shorter, once: SIGN_NEAR metres to all of them, up to SIGN_FAR to the most willing,
// in SIGN_STEPS equal groups. So a sign with a longer detour still works, on fewer people.
const SIGN_NEAR = 20, SIGN_FAR = 100, SIGN_STEPS = 5;
let GW = 160, GH = 90;         // 1 m grid cells over the terrain; set by newEvening
const cellOf = (x, y) => Math.min(GH - 1, Math.max(0, Math.floor(y))) * GW + Math.min(GW - 1, Math.max(0, Math.floor(x)));
// A 2 m cell as one number, for density, and back to the cell's middle. The grid starts 40 m outside the map, so the
// queues outside a gate get cells of their own.
// Keep the row and floor bits intact even for a coordinate outside the city fence.
const cell2 = (x, y) => Math.max(0, Math.min(999, Math.floor((x + 40) / 2))) +
  1000 * Math.max(0, Math.min(499, Math.floor((y + 40) / 2)));
const cellMid = key => [(key % 1000) * 2 + 1 - 40, Math.floor((key % 500000) / 1000) * 2 + 1 - 40];

const cellLevel = key => Math.floor(key / 500000);

function rng(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

const placeById = (terrain, id) => terrain.places.find(p => p.id === id);
// The ground of a place that people walk on: its audience field, hall, tent or court.
const groundOf = place => place.field || (place.kind !== "toilet" && place.look !== "stall" && place.area);
// How fast people walk, as a share of their own pace, with rho others per m² close ahead of them: freely up to
// CALM, and slower the busier it gets, in such a way that a busier path still carries a little more people a minute.
// So a path fills up gradually, and a jam shuffles on at about the most the path can carry instead of locking up.
const CALM = 0.55, SLOWING = 0.75;
const pace = rho => rho <= CALM ? 1 : Math.pow(CALM / rho, SLOWING);

// A random spot for someone arriving: in the audience field (more people near the stage) or at the food tables.
function spotIn(place, R) {
  if (place.kind === "hall" || place.kind === "shelter") { const a = place.area; return [a.x0 + 2 + R() * (a.x1 - a.x0 - 4), a.y0 + 2 + R() * (a.y1 - a.y0 - 4)]; }
  if (place.pitch) {
    const f = place.field, s = place.stage;
    for (;;) {
      const x = f.x0 + 1.5 + R() * (f.x1 - f.x0 - 3), y = f.y0 + 1.5 + R() * (f.y1 - f.y0 - 3);
      if (x < s.x0 - 2 || x > s.x1 + 2 || y < s.y0 - 2 || y > s.y1 + 2) return [x, y];
    }
  }
  // a food court: among the tables, in the strip on the side of its point (a court in a custom site may face east or west)
  if (place.kind === "food" && (place.x > place.area.x1 || place.x < place.area.x0)) { const a = place.area, x = place.x > a.x1 ? a.x1 - 4.5 : a.x0 + 1; return [x + R() * 3.5, a.y0 + 2 + R() * (a.y1 - a.y0 - 4)]; }
  if (place.kind === "food") { const a = place.area, y = place.y > a.y1 ? a.y1 - 4.5 : a.y0 + 1; return [a.x0 + 2 + R() * (a.x1 - a.x0 - 4), y + R() * 3.5]; }
  const f = place.field, s = place.stage, u = R() * R(), v = R();
  if (s.y1 <= f.y0) return [f.x0 + 1.5 + v * (f.x1 - f.x0 - 3), f.y0 + 1 + u * (f.y1 - f.y0 - 2)];
  if (s.x0 >= f.x1) return [f.x1 - 1 - u * (f.x1 - f.x0 - 2), f.y0 + 1.5 + v * (f.y1 - f.y0 - 3)];
  if (s.x1 <= f.x0) return [f.x0 + 1 + u * (f.x1 - f.x0 - 2), f.y0 + 1.5 + v * (f.y1 - f.y0 - 3)];
  return [f.x0 + 1.5 + v * (f.x1 - f.x0 - 3), f.y1 - 1 - u * (f.y1 - f.y0 - 2)];
}

// ---------- Queues ----------

// How many people a place helps at once and how long it takes each (seconds), or null if nobody queues there.
function serviceOf(net, place) {
  const extra = net.extra[place.id] || 0;
  if (place.kind === "gate" && place.scan) return { servers: place.lanes + extra, time: place.scan };
  if (place.kind === "food" && place.serve) return { servers: place.counters + extra, time: place.serve };
  if (place.kind === "toilet") return { servers: 6 + extra, time: 45 };
  return null;
}

// Where the counters of a place are and which way people come up to them. At a gate they queue in lanes outside the
// scan points (gateSlot); elsewhere, and in the pens of a ticket check, the queue has a track (queueTrack).
function queueShape(net, place) {
  const n = net.nodes.get(place.id);
  if (place.approach) {
    // Trace the shortest permitted approach backwards so the queue follows
    // bends and never runs along a path on the inside of the checkpoint.
    const costs = costToTargets(net, [place.id]), pts = [], len = [];
    let node = net.nodes.get(place.approach), width = 0;
    while (costs.has(node.id) && node !== n) {
      pts.unshift([node.x, node.y]); len.unshift(costs.get(node.id));
      const e = edgesAt(net, node.id).find(e => canWalk(e, node.id) &&
        costs.get(e.a === node.id ? e.b : e.a) + edgeLength(net, e) === costs.get(node.id));
      width = KINDS[e.kind].w;
      node = net.nodes.get(e.a === node.id ? e.b : e.a);
    }
    const dir = pts.length ? [(pts[0][0] - n.x) / len[0], (pts[0][1] - n.y) / len[0]] : gateOut(place);
    pts.unshift([n.x, n.y]); len.unshift(0);
    const side = [-dir[1], dir[0]], out = gateOut(place);
    // Keep the pen on the public side unless it would extend beyond the boundary.
    const roomOutside = Math.min(n.x, n.y, W - n.x, H - n.y) >= 8;
    if ((side[0] * out[0] + side[1] * out[1] > 0) !== roomOutside) { side[0] *= -1; side[1] *= -1; }
    return { gate: !net.pens.some(q => q.place === place.id), x: n.x, y: n.y, dir, side, width, line: width ? { pts, len } : null };
  }
  if (place.kind === "gate" && !place.checkIn) {
    const out = gateOut(place);
    return { gate: true, x: n.x, y: n.y, dir: out, side: [-out[1], out[0]] };
  }
  const e = edgesAt(net, place.id)[0];
  let dir;
  if (e) { const o = net.nodes.get(e.a === place.id ? e.b : e.a); dir = [o.x - n.x, o.y - n.y]; }
  else if (place.checkIn) dir = gateOut(place).map(v => -v);
  else { const a = place.field || place.area; dir = [n.x - (a.x0 + a.x1) / 2, n.y - (a.y0 + a.y1) / 2]; }
  const l = Math.hypot(...dir) || 1; dir = [dir[0] / l, dir[1] / l];
  let side = [-dir[1], dir[0]];
  const a = place.area;
  if (a && ((a.x0 + a.x1) / 2 - n.x) * side[0] + ((a.y0 + a.y1) / 2 - n.y) * side[1] > 0) side = [-side[0], -side[1]];
  return { gate: false, x: n.x, y: n.y, dir, side };
}

// ---------- The track of a queue ----------
// A queue stands in rows, from the counter outwards: first in the pens of the place, the nearest first, and then along
// the path. track.rows holds them: { x, y, dx, dy, n, s, line, level?, edge? }, n people side by side, the first at
// (x, y) and each next one (dx, dy) further; n 0 is only a point to walk past. track.first[i] counts the places before
// row i. Everybody keeps the file they start in, so the line stays first come, first served and nobody steps
// sideways. Someone walking up joins at the last row (joinsLine): that is s metres before the counter, along line.
const FILE = 1.2, FILE_EDGE = 0.45, ROW = 0.6, ROW_FRONT = 1.2;   // metres between files, from the edge of the path to the first, between rows, and before the first row

// How a queue for a place fills path e, which leads to it from node `far`: { n (files side by side), off, pitch }, in
// metres to the right of whoever walks outwards. That is negative: they stand on the right of the people walking up. On a path that others
// use too it takes a third of the width, or up to half where everybody walks the same way. On a path that leads only to this place it leaves a lane for the people who
// come back, and where nobody comes back that way it takes all of it.
function queueFiles(net, id, e, far) {
  const w = KINDS[e.kind].w, own = e.divided ? w / 2 - (far === e.a ? 1 : -1) * (e.shift || 0) : w;
  const alone = e.divided || e.oneway === far, seen = new Set([id]);
  let shared = false;
  for (const at of seen) for (const o of edgesAt(net, at)) {
    if (o === e || o.kind === "service") continue;
    const v = net.nodes.get(o.a === at ? o.b : o.a);
    if (v.place || v.access) shared ||= v.id !== id;
    seen.add(v.id);
  }
  const n = Math.max(1, shared ? Math.floor(own / (alone ? 2.2 : 3)) : Math.floor((own - (alone ? 0.3 : 2.4)) / FILE));
  const edge = !shared && alone ? (own - (n - 1) * FILE) / 2 : Math.min(FILE_EDGE, w / 2);
  return { n, off: edge - w / 2, pitch: FILE };
}

// The line a queue follows from place id outwards, as segments { e, a, b, near, s, l, ux, uy, files, ma, mb }: first the
// nodes in lead (the way in from a pen, or an approach), then on along the path that turns least at every junction, so a
// long queue stands on the paths (and blocks the junction it reaches) instead of on the grass. It ends at another place,
// or where it would double back; beyond that it carries on straight. ma and mb: which way the files lie at both ends.
function queueLine(net, id, lead = [id], closed = false, files = (e, far) => queueFiles(net, id, e, far)) {
  const ids = [...lead], seen = new Set(ids), segs = [];
  while (!closed) {
    const at = net.nodes.get(ids.at(-1)), from = ids.length > 1 && net.nodes.get(ids.at(-2));
    if (from && at.place) break;
    let best = null, bestTurn = Infinity;
    for (const e of edgesAt(net, at.id)) {
      if (e.kind === "service") continue;
      const o = net.nodes.get(e.a === at.id ? e.b : e.a);
      if (seen.has(o.id)) continue;
      const turn = from ? Math.abs(Math.atan2((o.y - at.y) * (at.x - from.x) - (o.x - at.x) * (at.y - from.y), (o.x - at.x) * (at.x - from.x) + (o.y - at.y) * (at.y - from.y)))
        : canWalk(e, o.id) ? 0 : 1;   // people come in along the first path that lets them
      if (turn < bestTurn) { bestTurn = turn; best = o; }
    }
    if (!best || bestTurn > 2) break;
    ids.push(best.id); seen.add(best.id);
  }
  for (let i = 1, s = 0; i < ids.length; i++) {
    const a = net.nodes.get(ids[i - 1]), b = net.nodes.get(ids[i]), e = edgeBetween(net, a.id, b.id), l = edgeLength(net, e) || 1;
    segs.push({ e, a, b, near: a.id, s, l, ux: (b.x - a.x) / l, uy: (b.y - a.y) / l, files: files(e, b.id), span: apart(e.kind) && crossingSpan(net, e) });
    s += l;
  }
  segs.forEach((g, i) => {
    const mitre = o => {
      const own = [-g.uy, g.ux];
      if (!o) return own;
      const x = own[0] - o.uy, y = own[1] + o.ux, k = 2 / Math.max(1, x * x + y * y);
      return [x * k, y * k];
    };
    g.ma = mitre(segs[i - 1]); g.mb = mitre(segs[i + 1]);
  });
  return segs;
}
// The row of a queue s metres along such a line.
function lineRow(segs, s, line) {
  let i = 0;
  while (i < segs.length - 1 && s >= segs[i].s + segs[i].l) i++;
  const g = segs[i], d = s - g.s, f = Math.min(1, d / g.l), { n, off, pitch } = g.files;
  const mx = g.ma[0] + (g.mb[0] - g.ma[0]) * f, my = g.ma[1] + (g.mb[1] - g.ma[1]) * f;
  const row = { x: g.a.x + g.ux * d + mx * off, y: g.a.y + g.uy * d + my * off, dx: mx * pitch, dy: my * pitch, n, s, line };
  if (g.span && d > g.span[g.near === g.e.a ? "a" : "b"].inset && d < g.span[g.near === g.e.a ? "a" : "b"].inset + g.span.l) { row.level = KINDS[g.e.kind].level; if (row.level === 1) row.edge = g.e; }
  return row;
}

function pushRow(track, row) { track.first.push(track.room); track.rows.push(row); track.room += row.n; }
// The rows along the path go on for as long as the queue needs them.
function growTrack(track, k) {
  while (track.room <= k) {
    const { segs, line, s } = track.tail, ring = track.plazas.find(z => z.line === line && s > z.s - z.r && s < z.s + z.r);
    if (!ring) { pushRow(track, lineRow(segs, s, line)); track.tail.s += ROW; continue; }
    // nobody waits on a plaza: they walk round its island, as everyone does
    const n = ring.node, r = (islandR(n) + plazaR(n)) / 2, g = segs[ring.i], h = segs[ring.i + 1];
    const a0 = Math.atan2(-g.uy, -g.ux), turn = h ? Math.atan2(h.uy, h.ux) - a0 : Math.PI, span = ((turn % 6.283) + 6.283) % 6.283;
    for (let k = 0, m = Math.max(1, Math.ceil(span / 0.6)); k <= m; k++) pushRow(track, { x: n.x + Math.cos(a0 + span * k / m) * r, y: n.y + Math.sin(a0 + span * k / m) * r, dx: 0, dy: 0, n: 0, s, line });
    track.tail.s = ring.s + ring.r;
  }
}

function queueTrack(net, place, svc) {
  const id = place.id, cost = costToTargets(net, [id]);
  const pens = pensOf(net, id, cost);
  const track = { rows: [], first: [], room: 0, lines: [], plazas: [], pens: pens.map(o => o.q.id), penned: 0, tail: null, onSite: 0 };
  // the nodes from the place to node u, by the shortest way in
  const wayTo = u => {
    const ids = [u];
    while (ids[0] !== id) {
      let best = null, least = Infinity;
      for (const e of edgesAt(net, ids[0])) {
        const v = e.a === ids[0] ? e.b : e.a, c = canWalk(e, ids[0]) && cost.has(v) && !ids.includes(v) ? cost.get(v) + edgeLength(net, e) : Infinity;
        if (c < least) { least = c; best = v; }
      }
      if (!best) return [id];
      ids.unshift(best);
    }
    return ids;
  };
  const lanes = place.approach && ((e) => { const pitch = Math.min(LANE, KINDS[e.kind].w / svc.servers); return { n: svc.servers, off: -(svc.servers - 1) / 2 * pitch, pitch }; });
  const addLine = lead => {
    const segs = queueLine(net, id, lead, !!place.approach, lanes || undefined), line = track.lines.length;
    if (!segs.length) {
      const { dir } = queueShape(net, place), n = net.nodes.get(id);   // no path yet
      segs.push({ e: { id: "" }, a: n, b: n, near: id, s: 0, l: 1e-3, ux: dir[0], uy: dir[1], files: { n: 1, off: 0, pitch: FILE }, ma: [-dir[1], dir[0]], mb: [-dir[1], dir[0]] });
    }
    track.lines.push({ segs, at: new Map(segs.map(g => [g.e.id, { near: g.near, s: g.s }])) });
    segs.forEach((g, i) => { if (g.b.plaza) track.plazas.push({ line, i, node: g.b, s: g.s + g.l, r: plazaR(g.b) }); });
    return { segs, line, end: segs.at(-1).s + segs.at(-1).l };
  };
  const leadOf = ({ edge, near }) => { const ids = wayTo(near), far = edge.a === near ? edge.b : edge.a; return ids.includes(far) ? ids : [...ids, far]; };
  let last = null;
  for (const { q, link } of pens) {
    const lead = leadOf(link.back), to = addLine(lead), { front, back } = link;
    if (!last && front.d > 6) {
      // the counters are some way from the pen: a short line stays with them, so nobody there has to wait for the walk
      const need = Math.ceil(svc.servers / Math.max(1, svc.time) * front.d) + svc.servers;
      for (let s = ROW_FRONT; s < front.d - 2 && track.room < need; s += ROW) pushRow(track, lineRow(to.segs, s, to.line));
      last = { lead, d: 0, x: track.rows.at(-1).x, y: track.rows.at(-1).y, s: track.rows.at(-1).s };
    }
    if (last && dist(last.x, last.y, front.x, front.y) > 4) {
      // from the front of this pen along the paths to the end of the line before it
      let k = 0;
      while (k < Math.min(lead.length, last.lead.length) && lead[k] === last.lead[k]) k++;
      const c = cost.get(lead[k - 1]) || 0, up = last.lead.slice(k).filter(u => cost.get(u) < last.s).reverse(), down = lead.slice(k).filter(u => cost.get(u) < front.d);
      const via = c > last.s ? lead.filter(u => cost.get(u) > last.s && cost.get(u) < front.d) : [...up, lead[k - 1], ...down];
      for (const p of [...(last.d ? [last] : []), ...via.map(u => net.nodes.get(u)), front]) pushRow(track, { x: p.x, y: p.y, dx: 0, dy: 0, n: 0, s: front.d, line: to.line });
    }
    const cols = penCols(q), lead0 = (q.len - (cols - 1) * PEN_STEP) / 2, flip = link.flip, [nx, ny] = penAt(q, 0, PEN_ROW);
    for (let r = 0; r < q.rows; r++) for (let c = 0; c < cols; c++) {
      const along = lead0 + (r % 2 ? cols - 1 - c : c) * PEN_STEP, [x, y] = penAt(q, flip ? q.len - along : along, (r + 0.5) * PEN_ROW);
      // people walk into the row nearest the path anywhere, into the others at the end where the row begins
      pushRow(track, { x, y, dx: 0, dy: 0, n: 1, s: !r ? front.d + (back.d - front.d) * along / q.len : r % 2 ? Math.max(0, front.d - 0.9) : back.d + 0.9, line: to.line, pen: r ? cols - 1 - c : 0, beyond: [nx - q.x, ny - q.y, q.rows - 1 - r] });
    }
    const end = q.rows % 2 ? back : front;
    last = { lead, d: end.d, x: end.x, y: end.y, s: end.d };
    track.penned += penSize(q);
    track.tail = { segs: to.segs, line: to.line, s: Math.max(ROW_FRONT, end.d + 0.9), end: to.end };
  }
  if (!track.tail) {
    const to = addLine(place.approach && cost.has(place.approach) ? wayTo(place.approach) : [id]);
    track.tail = { segs: to.segs, line: to.line, s: ROW_FRONT, end: to.end };
  }
  // what fits before the end of the paths: from there on the queue of a site from the builder waits outside
  const end = track.tail.end - (place.approach ? 3 : 0);
  while (track.tail.s <= end) growTrack(track, track.room);
  track.onSite = track.room;
  return track;
}
// The row of place k in the queue (0: next at the counter), looking onwards from row r.
function rowOf(track, k, r = 0) {
  if (k >= track.room) growTrack(track, k);
  const { first, rows } = track;
  while (first[r] + rows[r].n <= k) r++;
  return r;
}
const inRow = (row, p) => { const j = row.n ? p.qn % row.n : 0; return [row.x + row.dx * j, row.y + row.dy * j]; };

// Someone walking along their path to a place with a queue: do they step into line here? At the last row, or at the
// end of the row of the pen where it begins. s: how far along their path they are.
function joinsLine(ev, p, s) {
  const q = ev.queues.get(p.dest);
  if (!q || q.audience || p.exit) return false;
  if (!q.track) {
    // the lanes of a ticket check on an approach
    if (!p.onward || p.next !== p.dest || p.path.l - s > 1.2 + q.list.length * 0.6 / q.svc.servers) return false;
  } else {
    const row = q.track.rows[rowOf(q.track, q.list.length - q.out)], on = q.track.lines[row.line].at.get(p.edge.id);
    if (!on || on.near !== p.next) return false;
    const left = on.s + p.path.l - s;
    if (left > row.s + 0.8) return false;
    joinQueue(ev, p, p.dest, false, q, left);
    return true;
  }
  joinQueue(ev, p, p.dest);
  return true;
}
// Someone walks into the row of a pen at the end where it begins, spread over a few places, and over more of them in the
// last rows, where they cannot walk side by side (onTheWay); then from place to place up to theirs.
const PEN_MOUTH = 8, PEN_ABREAST = 4;
const rowFrom = (row, r, p) => !row.pen ? r : r + Math.max(0, row.pen - p.qn % (PEN_MOUTH * PEN_ABREAST / (1 + Math.min(row.beyond[2], PEN_ABREAST - 1)) | 0));
// The point someone walks to on their way to row r. In a pen they walk a few side by side, over the rows that are still
// empty, and step into their own at the end.
function onTheWay(rows, r, p) {
  const at = inRow(rows[p.qi], p), side = rows[p.qi].beyond;
  if (side) {
    const out = Math.min(p.qn % PEN_ABREAST, side[2]) * Math.max(0, Math.min(1, (p.qi - r - 3) / 6));
    at[0] += side[0] * out; at[1] += side[1] * out;
  }
  return at;
}
// Into the line at place k. Someone who comes from the other side (left: how far they are from the counter) walks out
// along the path to the end of the line first (p.way: { s }, how far out they are). They only count as standing in line
// once they get there, so whoever reaches the end of the line first is first.
function enterTrack(track, p, k, left) {
  const r = rowOf(track, k), row = track.rows[r];
  p.qi = rowFrom(row, r, p);
  p.way = row.s - left < 4 ? null : { s: left };
}
// Everyone in the queue aims for their row, or for the next one on the way to it.
function followTrack(ev, q) {
  const { track, list } = q, { rows } = track;
  let r = 0, arrived = false;
  q.out = 0;
  for (let k = 0; k < list.length; k++) {
    const p = list[k];
    r = rowOf(track, k, r);
    if (p.way) {
      const { segs } = track.lines[rows[r].line], end = rows[r].s;
      if (end > p.way.s + 1) {
        const g = segs.find(g => p.way.s < g.s + g.l - 0.1) || segs.at(-1), s = g === segs.at(-1) ? end : Math.min(end, g.s + g.l);
        p.tx = g.a.x + g.ux * (s - g.s); p.ty = g.a.y + g.uy * (s - g.s); p.qk = -1;   // still walking: at full pace (see walk)
        if (dist(p.x, p.y, p.tx, p.ty) < 1.2) p.way.s = s;
        q.out++;
        continue;
      }
      p.way = null; p.qi = rowFrom(rows[r], r, p); arrived = true;
    }
    if (p.qi > r && dist(p.x, p.y, ...onTheWay(rows, r, p)) < 0.8) p.qi--;
    const row = rows[p.qi];
    [p.tx, p.ty] = onTheWay(rows, r, p);
    p.level = row.level || 0;
    if (row.edge) { p.edge = row.edge; p.path = ev.paths.get(row.edge)[0]; } else p.edge = p.path = null;
    p.qk = p.qi === r ? r : -1;
    if (p.qi === r) {
      const next = r ? inRow(rows[r - 1], p) : [q.shape.x, q.shape.y];
      p.hd = Math.atan2(next[1] - p.y, next[0] - p.x);
    }
  }
  // the ones on their way come after the ones who stand
  if (arrived && q.out) q.list = [...list.filter(p => !p.way), ...list.filter(p => p.way)];
}

// Whether someone in the line has come up to its front.
const atFront = ({ track }, p) => !p.way && !p.qi && dist(p.x, p.y, track.rows[0].x, track.rows[0].y) <= 2.5;
// Someone held up on their way into the line loses their turn to whoever got further. Otherwise the line waits for
// them while the people standing in it are what keeps them from the front, and it never moves again.
function byRow(q) {
  const first = q.list[0];
  if (q.list.some(p => !p.way && p.qi < first.qi)) q.list.sort((a, b) => !!a.way - !!b.way || (a.way ? 0 : a.qi - b.qi));
}

// A point on the queue line s metres from the place, `out` metres to its right.
function onLine(line, s, out) {
  const { pts, len } = line;
  let i = 1;
  while (i < pts.length - 1 && len[i] < s) i++;
  const [ax, ay] = pts[i - 1], [bx, by] = pts[i], l = len[i] - len[i - 1] || 1, f = (s - len[i - 1]) / l;
  const dx = (bx - ax) / l, dy = (by - ay) / l;
  return [ax + (bx - ax) * f - dy * out, ay + (by - ay) * f + dx * out];
}
const LANE = 1.3;               // width of a scan lane at a gate (m)
const FUNNEL = 4.5;            // the lanes of an open gate draw together over this many metres, to the width of the path inside
const MOUTH_MAX = 13;           // the widest a gate lets people in (m): ten lanes, the outer ones within 6 m of its middle
// At a dosing gate (n.dose) the people held stand in rows on the path they came by: on its whole width when it is
// one-way towards the gate, else on their own half. Nobody waiting: straight through. Otherwise the gate lets them go
// a group at a time, DOSE_GROUP seconds of its rate. The rows close up when the path is too short for everyone.
const DOSE_GROUP = 20, DOSE_FRONT = 1.2, DOSE_ROW = 0.7, DOSE_LANE = 0.7;
const doseRows = (g, n) => { const rows = Math.ceil(n / g.lanes); return { rows, gap: Math.min(DOSE_ROW, (g.l - DOSE_FRONT - 0.5) / Math.max(1, rows)) }; };
function doseSlot(g, k, gap) {
  const along = DOSE_FRONT + Math.floor(k / g.lanes) * gap, out = g.lo + (k % g.lanes + 0.5) * g.lane;
  return [g.n.x - g.ux * along - g.uy * out, g.n.y - g.uy * along + g.ux * out];
}
// Walking up to a dosing gate: through when nobody waits and its group is not used up, else into the rows.
function heldAt(ev, p, g) {
  const { rows, gap } = doseRows(g, g.list.length + 1);
  // from the end of the rows, and before the point itself counts as reached (see walk)
  if (dist(p.x, p.y, g.n.x, g.n.y) > Math.max(DOSE_FRONT + rows * gap + 0.6, g.reach)) return false;
  if (!g.list.length && g.allow >= 1) { g.allow--; p.passed = g.n.id; return false; }
  p.state = "queue"; p.q = g.id; p.qi = p.qk = 0; g.list.push(p);
  return true;
}

// A point given as distance along the path (from the place's node) and distance out to the side.
const atShape = (shape, along, out) => [shape.x + shape.dir[0] * along + shape.side[0] * out, shape.y + shape.dir[1] * along + shape.side[1] * out];

function queueSlot(shape, k, lanes) {
  if (shape.columns) {
    const row = Math.floor(k / shape.columns), side = k % shape.columns - (shape.columns - 1) / 2;
    return onLine(shape.line, Math.min(1.2 + row * 0.6, shape.line.len[1]), side * LANE);
  }
  return gateSlot(shape, k % lanes, Math.floor(k / lanes), lanes);
}

function gateSlot(shape, lane, depth, lanes) {
  const along = 1 + depth * 0.6, offset = lane - (lanes - 1) / 2;
  return shape.line ? onLine(shape.line, along, offset * Math.min(LANE, shape.width / lanes)) : atShape(shape, along, offset * LANE * funnel(shape, along));
}
// Where someone waits to come in, place depth in their lane: people do not stand on one line.
const waitingSpot = (q, p, depth) => gateSlot(q.shape, p.lane + (p.c * 23 % 1 - 0.5) * 0.75, depth + (p.c * 57 % 1) * 0.5, q.svc.servers);
// How much of its full width an open gate has left, along metres outside it.
const funnel = (shape, along) => shape.throat ? shape.throat + (1 - shape.throat) * Math.max(0, Math.min(1, along / FUNNEL)) : 1;

// A physical line ends where the path ends. Keep the remaining demand off the walking
// grid in FIFO order, not on a made-up stretch beyond the site. Use an index rather
// than shifting the whole buffer on every tick, especially with 72,000 arrivals.
function openLine(q) {
  if (q.capacity) q.limit = q.capacity;   // purpose-built approach
  else if (q.track) q.limit = Math.max(1, q.track.onSite);
  else if (q.shape.gate) q.limit = 5 * q.svc.servers;   // short lanes at the fence
  q.hold = []; q.first = 0; q.peakHeld = 0; q.delayHeld = 0; q.totalHeld = 0;
}

const heldCount = q => q.lines ? q.outside : q.hold ? q.hold.length - q.first : 0;

function meanOutsideWait(ev, q) {
  let total = 0, count = 0;
  for (const line of q.lines ? q.lines.values() : [q]) {
    total += line.delayHeld;
    count += line.totalHeld;
    for (let i = line.first; i < line.hold.length; i++) total += ev.t - line.hold[i].heldSince;
  }
  return total / Math.max(1, count);
}

function admitHeld(ev, q, id) {
  // At closing, overflow that never fitted on the map is turned away in
  // place rather than releasing an artificial crowd on the last square.
  const closed = ev.sentHome && q.audience;
  while (q.first < q.hold.length && (closed || q.list.length < q.limit)) {
    const p = q.hold[q.first];
    q.hold[q.first++] = null;
    const wait = ev.t - p.heldSince;
    q.delayHeld += wait;
    ev.held--;
    p.gone = false;
    if (p.r >= 0) {
      (p.lost || (p.lost = [0, 0, 0, 0]))[0] += wait;
      ev.routes[p.r].heldTime += wait;
    }
    if (closed) {
      q.audience.missed++;
      if (p.r >= 0) ev.routes[p.r].turned++;
      continue;
    }
    joinQueue(ev, p, id, true, q, Infinity);
    // Stand at the last free place, never at the head of the line.
    if (q.track) { p.qi = rowOf(q.track, q.list.indexOf(p)); [p.x, p.y] = inRow(q.track.rows[p.qi], p); }
    else if (!p.entering) [p.x, p.y] = queueSlot(q.shape, q.list.length - 1, q.svc.servers);
    p.prevX = p.x; p.prevY = p.y;
    p.vx = p.vy = 0;
    ev.people.push(p);
  }
  if (q.first && q.first === q.hold.length) { q.first = 0; q.hold.length = 0; }
}

// Where someone stands while being helped: at a scan point, at a hatch of the food kiosk, or inside a cabin.
function counterSpot(place, shape, i, servers) {
  if (place.checkIn) {
    const [dx, dy] = gateOut(place), offset = (i - (servers - 1) / 2) * LANE;
    return [place.x + dx * 0.3 - dy * offset, place.y + dy * 0.3 + dx * offset];
  }
  if (place.approach) return onLine(shape.line, 0.3, (i - (servers - 1) / 2) * LANE);
  if (shape.gate) return atShape(shape, 0.3, (i - (servers - 1) / 2) * LANE);
  if (place.kind === "toilet") { const c = cabin(place, i, servers); return [(c.x0 + c.x1) / 2, c.y1 < place.y ? c.y1 - 1 : c.y0 + 1]; }
  const [ux, uy] = toKiosk(place, shape), s = (i - (servers - 1) / 2) * 1;
  return [shape.x + ux * 1.6 - uy * s, shape.y + uy * 1.6 + ux * s];
}

// The direction from a food place's node to its kiosk, which stands between the path and the food court.
function toKiosk(place, shape) {
  const a = place.area, cx = (a.x0 + a.x1) / 2, cy = (a.y0 + a.y1) / 2, l = dist(shape.x, shape.y, cx, cy) || 1;
  return [(cx - shape.x) / l, (cy - shape.y) / l];
}

// Cabin i of n in a toilet block, with its door on the side of the block's node.
function cabin(place, i, n) {
  const a = place.area, w = (a.x1 - a.x0) / n;
  return { x0: a.x0 + i * w, x1: a.x0 + (i + 1) * w, y0: a.y0, y1: a.y1 };
}

// ---------- The evening ----------

// Every path from each of its ends, whatever its kind or direction: { e, v: the other end, l: its length }.
function adjacency(net) {
  const adj = new Map();
  for (const e of net.edges.values()) {
    const l = edgeLength(net, e);
    for (const [u, v] of [[e.a, e.b], [e.b, e.a]]) { if (!adj.has(u)) adj.set(u, []); adj.get(u).push({ e, v, l }); }
  }
  return adj;
}

// The last spectators leave up to three minutes after closing. Allow a slow
// walker one crossing, or a return trip for late arrivals on large custom sites.
function clearanceMinutes(terrain) {
  const diagonal = Math.hypot(W, H);
  return terrain.custom && W > 280 ? 3 + 2 * diagonal / 60 : Math.max(8, 3 + diagonal / 54);
}

// An extra wave in another, disconnected part of a site must not reroll
// these visitors. Give each independent network the sequence it would
// have on its own. Never split the draws by flow: shared paths, fields,
// service points and even different entrances to one place stay together.
function separateSiteRolls(ev) {
  const { terrain, net } = ev, { flows } = terrain;
  if (!terrain.custom || !terrain.site?.fixed || flows.length < 2) return;
  // Keep the original stream if there may be a shared resource or cutoff.
  if (terrain.rain || terrain.train || ev.posts.length || flows.some(f => !ev.places.has(f.to))) return;
  if (net.pens.length || net.toilets.some(t => t.kind === "stall")) return;

  const rolls = new Map(), boxes = [];
  for (const f of flows) {
    if (rolls.has(f.from)) continue;
    const roll = rng(ev.seed), nodes = new Set([f.from]);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const id of nodes) {
      const n = net.nodes.get(id);
      if (!n) return;
      rolls.set(id, roll);
      for (const { v } of ev.adj.get(id) || []) nodes.add(v);
      if (n.access) nodes.add(n.access);
      for (const opening of ev.access.get(id) || []) nodes.add(opening);
      // Bound the entire path network, including plazas and audience areas.
      const r = n.plaza ? plazaR(n) : MOUTH_MAX / 2, field = groundOf(n.place || {});
      x0 = Math.min(x0, n.x - r, field?.x0 ?? Infinity);
      y0 = Math.min(y0, n.y - r, field?.y0 ?? Infinity);
      x1 = Math.max(x1, n.x + r, field?.x1 ?? -Infinity);
      y1 = Math.max(y1, n.y + r, field?.y1 ?? -Infinity);
    }
    // Disconnected paths can still put people within reach of one another.
    if (boxes.some(b => x0 <= b.x1 + AHEAD && b.x0 <= x1 + AHEAD &&
        y0 <= b.y1 + AHEAD && b.y0 <= y1 + AHEAD)) return;
    boxes.push({ x0, y0, x1, y1 });
  }
  if (boxes.length < 2) return;
  for (const f of flows) if (rolls.get(f.from) !== rolls.get(f.to) ||
      (f.via && rolls.get(f.via) !== rolls.get(f.from))) return;
  for (const wave of ev.actStarts?.values() || []) {
    const roll = rolls.get(flows[wave[0]].to);
    if (wave.some(i => rolls.get(flows[i].to) !== roll)) return;
  }
  ev.siteRolls = rolls;
  // and the order of the flows on other roads does not change who comes in (approachSeed)
  const counts = new Map();
  for (const r of ev.routes) { const roll = rolls.get(r.flow.from), n = counts.get(roll) || 0; r.tint = n; counts.set(roll, n + 1); }
}

const rollAt = (ev, id) => ev.siteRolls?.get(id) || ev.R;

function newEvening(terrain, net, seed = 7) {
  terrain = placedTerrain(terrain, net.spots);
  const places = new Map(allPlaces(terrain, net).map(p => [p.id, p]));
  const adj = adjacency(net), stepFree = stepFreeNetwork(net);
  GW = Math.ceil(W); GH = Math.ceil(H);
  const queues = new Map(), audiences = new Map();
  const { flows } = terrain;
  for (const p of places.values()) {
    // a gate people come in by: its mouth is as wide as the paths that start there, up to MOUTH_MAX, as the paths all
    // leave from one point. Without scan points they walk straight in, a lane for every LANE of that width, as long as
    // there is room inside (roomInside).
    const mouth = p.kind === "gate" ? Math.min(MOUTH_MAX, armsAt(net, p.id).reduce((w, e) => w + KINDS[e.kind].w, 0)) : 0;
    // Settling audiences take up space, but standing still voluntarily is not a walking jam.
    const box = (p.kind === "stage" || p.kind === "hall") && groundOf(p);
    let audience;
    if (box) {
      const area = (box.x1 - box.x0) * (box.y1 - box.y0);
      audience = { area, limit: p.maxDensity ? Math.floor(area * p.maxDensity / (terrain.heads || HEADS)) : Infinity,
        inside: 0, peak: 0, at: 0, held: 0, missed: 0 };
      audiences.set(p.id, audience);
    }
    const svc = (p.maxDensity && audience ? { servers: 1, time: 0 } : null) || serviceOf(net, p) || (mouth && flows.some(f => f.from === p.id) ? { servers: Math.max(1, Math.round(mouth / LANE)), time: 0 } : null);
    if (svc) {
      const shape = queueShape(stepFree, p);
      const q = { svc, shape, list: [], busy: 0, mouth };
      // paths that leave a gate together start on the same ground: that is as wide as the widest of them
      if (mouth && !svc.time) shape.throat = Math.max(...armsAt(net, p.id).map(e => KINDS[e.kind].w)) / mouth;
      if (!shape.gate && !audience) { q.track = queueTrack(stepFree, p, svc); q.joined = q.out = 0; }
      if (p.approach && shape.line) q.capacity = q.track ? Math.max(1, q.track.onSite) : Math.max(1, Math.floor((shape.line.len.at(-1) - 3) / 0.6)) * svc.servers;
      if (terrain.custom && (terrain.site.fixed || p.maxDensity || (p.checkIn && !p.approach))) openLine(q);
      if (audience) openAudience(net, p, q, audience);
      queues.set(p.id, q);
    }
  }
  const doses = new Map();
  for (const n of net.nodes.values()) {
    const e = n.dose && doseArm(net, n);
    if (!e) continue;
    const from = net.nodes.get(e.a === n.id ? e.b : e.a), l = dist(n.x, n.y, from.x, from.y), hw = KINDS[e.kind].w / 2;
    const lo = doseSide(e, from);
    const lanes = Math.max(1, Math.floor((hw - lo) / DOSE_LANE)), group = n.dose.rate * DOSE_GROUP / 60;
    doses.set(n.id, { id: "dose:" + n.id, n, e, l, ux: (n.x - from.x) / l, uy: (n.y - from.y) / l, lo, lanes, lane: (hw - lo) / lanes, reach: hw + 1.5, rate: n.dose.rate, group, allow: group, list: [] });
  }
  const ev = {
    terrain, net, seed, places, adj, queues, doses, audiences, held: 0, gatesByOrigin: new Map(),
    mix: visitorMix(terrain), profileRoll: rng(seed + 2000),
    access: new Map([...places.keys()].map(id => [id, accessNodes(net, id)])),
    blockWidth: Math.ceil(GW / 4), waiting: new Uint8Array(Math.ceil(GW / 4) * Math.ceil(GH / 4)),
    fieldCells: new Uint8Array(GW * GH), paths: new Map(), R: rng(seed), t: 0, done: false,
    L: rng(seed + 1000), extras: [], restless: new Map(),
    routes: flows.map((flow, ri) => ({ flow, tint: ri, heldTime: 0, onTime: 0, turned: 0, released: 0, acc: 0, late: 0, spawned: 0, arrived: 0, points: 0, delay: 0, lost: [0, 0, 0, 0],
      travel: 0, service: 0, lastArrival: 0, edgeUse: new Map() })),
    dangerMax: 0, showPeaks: (terrain.shows || []).map(show => ({ show, rho: 0 })),
    people: [], standing: [], standingByPlace: new Map(), standingVersion: 0, serving: [], boarded: 0,
    head: new Int32Array(GW * GH).fill(-1), cellCount: new Int32Array(GW * GH), next: new Int32Array(256), cell: new Int32Array(256), paved: pavedGrid(net, places, queues), crowd: [0, 1].map(() => new Float32Array(3 * GW * GH)),
    tables: new Map(), load: new Map(), nextReroute: 0, stalls: new Map(), screens: new Map(), coming: null, comingAt: -1,
    eatAt: new Map([...places.values()].filter(p => p.look === "stall").map(p => [p.id, stallSpots(terrain, net, p)])), lanes: new Map(), squares: new Map(),
    lastFlow: terrain.closeAt ?? Math.max(...flows.map(f => f.t1)),
    clearance: clearanceMinutes(terrain),
    pitches: [...places.values()].filter(q => q.pitch), fields: [...places.values()].filter(q => q.field).map(q => q.field),
    hot: new Map(), cells: new Map(), failed: null, incidents: [], medics: [], posts: net.posts.map(q => ({ ...q, free: EHBO_TEAM })), aid: [], penalty: 0, stuck: null, edgeUse: new Map(), booked: new Map(), mouths: new Set([...net.nodes.values()].filter(n => isMouth(net, n)).map(n => n.id)), spots: [], sentHome: false, peak: { rho: 0, t: 0, x: 0, y: 0 }, cellPeak: new Map(), log: [], logMax: 0,
  };
  // what the crowd is measured on (densityAhead): every path in pieces of 1 m, per direction, and the square of every
  // point where paths meet or end: the ground within reach of it, with how many m² of it is path or field
  for (const e of net.edges.values()) if (e.kind !== "service") ev.lanes.set(e.id, [0, 1].map(() => new Float32Array(Math.max(1, Math.ceil(edgeLength(net, e))))));
  for (const n of net.nodes.values()) {
    const arms = armsAt(net, n.id), ground = groundOf(n.place || places.get(n.access) || {});
    // not at a gate: there the people waiting outside are let in as there is room (roomInside)
    if (n.plaza || !arms.length || (n.place && n.place.kind === "gate")) continue;
    const r = Math.max(...arms.map(e => KINDS[e.kind].w / 2)) + 1.2;
    let on = 0, all = 0;
    for (let x = n.x - r + 0.125; x < n.x + r; x += 0.25) for (let y = n.y - r + 0.125; y < n.y + r; y += 0.25) {
      if (dist(x, y, n.x, n.y) > r) continue;
      all++;
      if ((ground && x > ground.x0 && x < ground.x1 && y > ground.y0 && y < ground.y1) || arms.some(e => { const o = net.nodes.get(e.a === n.id ? e.b : e.a); return projectOnSegment(x, y, n.x, n.y, o.x, o.y).d <= KINDS[e.kind].w / 2; })) on++;
    }
    ev.squares.set(n.id, { r, r2: r * r, area: Math.PI * r * r * on / all, n: 0 });
  }
  ev.laneList = [...ev.lanes.values()];
  let columns = 0;
  ev.squareList = [...ev.squares.values()];
  // Geometry and access points stay fixed until the next design. Cache both directions.
  for (const e of net.edges.values()) {
    const [a, b] = edgeEnds(net, e), w = KINDS[e.kind].w, lanes = ev.lanes.get(e.id);
    const span = apart(e.kind) && crossingSpan(net, e);
    const nc = Math.max(1, Math.floor(w / COLUMN)), rows = lanes ? lanes[0].length : 0, first = columns;
    columns += 2 * rows * nc;
    const direction = (from, to) => {
      const dx = to.x - from.x, dy = to.y - from.y, l2 = dx * dx + dy * dy, l = Math.sqrt(l2) || 1;
      return { a: from, b: to, dx, dy, l2, l, ux: dx / l, uy: dy / l, w, lanes, squares: [ev.squares.get(from.id), ev.squares.get(to.id)],
        span, inset: span && (from === a ? span.a : span.b).inset,
        // where the columns of whoever walks this way start in ev.columns, and of whoever comes the other way
        rows, nc, cw: w / nc, mine: first + (from === a ? 0 : rows * nc), theirs: first + (from === a ? rows * nc : 0) };
    };
    ev.paths.set(e, [direction(a, b), direction(b, a)]);
    if (e.kind === "ferry") openFerry(ev, e);
  }
  // how many people walk in each column of each metre of path, and their speeds along it added up
  ev.columns = { n: new Float32Array(columns), v: new Float32Array(columns) };
  // 1 means wholly in a field. Check the strict boundaries exactly for mixed cells (2).
  for (const f of ev.fields) for (let y = Math.max(0, Math.floor(f.y0)); y < Math.min(f.y1, GH); y++)
    for (let x = Math.max(0, Math.floor(f.x0)); x < Math.min(f.x1, GW); x++)
      ev.fieldCells[y * GW + x] = x > f.x0 && x + 1 <= f.x1 && y > f.y0 && y + 1 <= f.y1 ? 1 : 2;
  // Check only explicit arrival goals, on the last tick the score accepts.
  if (terrain.site?.fixed) flows.forEach((f, ri) => {
    if (!f.target) return;
    const tick = Math.floor((f.target.at * 60 + ARRIVAL_EPS) / STEP);
    const starts = ev.actStarts ||= new Map();
    if (!starts.has(tick)) starts.set(tick, []);
    starts.get(tick).push(ri);
  });
  separateSiteRolls(ev);
  ev.routeGraph = buildRouteGraph(ev);
  if (stepFree !== net) {
    // Same loads and destinations, but no steps in the route tables, signs or next turns.
    ev.stepFree = { net: stepFree, adj: adjacency(stepFree), places, access: ev.access, tables: new Map(), load: ev.load };
    ev.stepFree.routeGraph = buildRouteGraph(ev.stepFree);
  }
  reroute(ev);
  ev.stalls = stallsFor(ev); ev.screens = screensFor(ev);
  return ev;
}

// Compare walks in metres at normal speed.
const walkLength = (e, length) => e.kind === "stairs" ? length / KINDS.stairs.speed
  // Walking across the piers and deck, sailing and waiting half a round trip on average.
  : e.kind === "ferry" ? 2 * FERRY.pier + FERRY.length + 1.3 * (sailTime(length) + ferryLeg(length)) : length;
// Walkers who avoid a crowd judge a crossing by how many people share
// one boatload. A longer stretch of water gives them no extra room.
const routeArea = (e, length) => e.kind === "ferry" ? FERRY.rows * FERRY.files : length * KINDS[e.kind].w;
const routesFor = (ev, p) => p.stepFree ? ev.stepFree : ev;

// Precompute a contracted reverse-adjacency routing graph once per evening.
// Degree-2 curve nodes between junctions are collapsed into chains for Dijkstra
// and expanded back in O(V), preserving exact shortest-path costs.
function buildRouteGraph(ev) {
  const net = ev.net, ids = [...net.nodes.keys()], N = ids.length, idx = new Map();
  for (let i = 0; i < N; i++) idx.set(ids[i], i);
  const edges = [], edgeIdx = new Map(), inc = Array.from({ length: N }, () => []);
  for (const e of net.edges.values()) {
    if (e.kind === "service") continue;
    const a = idx.get(e.a), b = idx.get(e.b), l = edgeLength(net, e);
    const ei = edges.length;
    const rec = { id: e.id, a, b, l: walkLength(e, l), invArea: 1 / routeArea(e, l), fwd: !e.oneway || e.oneway === e.a, rev: !e.oneway || e.oneway === e.b };
    edges.push(rec);
    edgeIdx.set(e.id, ei);
    inc[a].push(ei); inc[b].push(ei);
  }
  const E = edges.length;
  const pinned = new Uint8Array(N);
  const canDir = (e, u, v) => e.a === u ? e.fwd : e.rev;
  for (let i = 0; i < N; i++) {
    const n = net.nodes.get(ids[i]);
    if (n.place || n.access || n.plaza || n.dose || inc[i].length !== 2) { pinned[i] = 1; continue; }
    const e0 = edges[inc[i][0]], e1 = edges[inc[i][1]];
    const u = e0.a === i ? e0.b : e0.a, v = e1.a === i ? e1.b : e1.a;
    if (u === v || canDir(e0, u, i) !== canDir(e1, i, v) || canDir(e0, i, u) !== canDir(e1, v, i)) pinned[i] = 1;
  }
  // Ensure any isolated cycle of unpinned degree-2 nodes has at least one pinned anchor.
  const seenNode = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (pinned[i] || seenNode[i]) continue;
    let u = i, prevE = -1, hitPinned = false;
    while (!seenNode[u]) {
      seenNode[u] = 1;
      const ei = inc[u][0] === prevE ? inc[u][1] : inc[u][0], e = edges[ei];
      const next = e.a === u ? e.b : e.a;
      if (pinned[next]) { hitPinned = true; break; }
      prevE = ei; u = next;
    }
    if (!hitPinned) pinned[i] = 1;
  }
  const pinToNode = [], nodeToPin = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) if (pinned[i]) { nodeToPin[i] = pinToNode.length; pinToNode.push(i); }
  const P = pinToNode.length;
  // Walk maximal chains between pinned endpoints.
  const seenEdge = new Uint8Array(E), chains = [];
  for (let pi = 0; pi < P; pi++) {
    const start = pinToNode[pi];
    for (const firstE of inc[start]) {
      if (seenEdge[firstE]) continue;
      const cNodes = [], cEdges = [];
      let cur = start, ei = firstE;
      const e0 = edges[ei], fwd = canDir(e0, start, e0.a === start ? e0.b : e0.a), rev = canDir(e0, e0.a === start ? e0.b : e0.a, start);
      for (;;) {
        seenEdge[ei] = 1;
        cEdges.push(ei);
        const e = edges[ei], next = e.a === cur ? e.b : e.a;
        if (pinned[next]) {
          chains.push({ a: pi, b: nodeToPin[next], nodes: cNodes, edges: cEdges, fwd, rev, cost: 0 });
          break;
        }
        cNodes.push(next);
        const nextE = inc[next][0] === ei ? inc[next][1] : inc[next][0];
        cur = next; ei = nextE;
      }
    }
  }
  // Build reverse CSR over the P pinned nodes (storing chain index for each directed entry).
  const deg = new Int32Array(P);
  for (let c = 0; c < chains.length; c++) {
    const ch = chains[c];
    if (ch.fwd) deg[ch.b]++;
    if (ch.rev) deg[ch.a]++;
  }
  const head = new Int32Array(P + 1);
  for (let i = 0; i < P; i++) head[i + 1] = head[i] + deg[i];
  const M = head[P], to = new Int32Array(M), chainOf = new Int32Array(M), wt = new Float64Array(M), cur = head.slice(0, P);
  for (let c = 0; c < chains.length; c++) {
    const ch = chains[c];
    if (ch.fwd) { const p = cur[ch.b]++; to[p] = ch.a; chainOf[p] = c; }
    if (ch.rev) { const p = cur[ch.a]++; to[p] = ch.b; chainOf[p] = c; }
  }
  const interiorChains = chains.filter(ch => ch.nodes.length > 0);
  const placeTargets = new Map();
  for (const id of ev.places.keys()) {
    const pins = [];
    for (const tid of ev.access.get(id)) {
      const ni = idx.get(tid);
      if (ni !== undefined && nodeToPin[ni] >= 0) pins.push(nodeToPin[ni]);
    }
    placeTargets.set(id, pins);
  }
  return {
    ids, N, idx, edges, edgeIdx, E, P, pinToNode, chains, interiorChains,
    head, to, chainOf, wt, placeTargets,
    edgeLoad: new Int32Array(E), edgeCost: new Float64Array(E),
    pinDist: new Float64Array(P), heap: makeHeap(P),
  };
}

function makeCostTable(ids, idx, dist) {
  return {
    _d: dist,
    has(id) { const i = idx.get(id); return i !== undefined && dist[i] < Infinity; },
    get(id) { const i = idx.get(id); if (i === undefined) return undefined; const v = dist[i]; return v < Infinity ? v : undefined; },
    *[Symbol.iterator]() { for (let i = 0; i < ids.length; i++) if (dist[i] < Infinity) yield [ids[i], dist[i]]; },
  };
}

function solveDistances(g, targetPins, outDist) {
  const { P, pinToNode, head, to, wt, pinDist, heap, interiorChains, edgeCost } = g;
  pinDist.fill(Infinity);
  heap.len = 0;
  for (let i = 0; i < targetPins.length; i++) {
    const ti = targetPins[i];
    if (pinDist[ti] > 0) { pinDist[ti] = 0; heapPush(heap, ti, 0); }
  }
  while (heap.len) {
    const ud = heap.d[0], u = heapPop(heap);
    if (ud > pinDist[u]) continue;
    for (let p = head[u], end = head[u + 1]; p < end; p++) {
      const v = to[p], nd = ud + wt[p];
      if (nd < pinDist[v]) { pinDist[v] = nd; heapPush(heap, v, nd); }
    }
  }
  outDist.fill(Infinity);
  for (let i = 0; i < P; i++) outDist[pinToNode[i]] = pinDist[i];
  for (let ci = 0; ci < interiorChains.length; ci++) {
    const ch = interiorChains[ci], dA = pinDist[ch.a], dB = pinDist[ch.b];
    if (dA === Infinity && dB === Infinity) continue;
    const nodes = ch.nodes, es = ch.edges, k = nodes.length;
    if (ch.rev && dA < Infinity) {
      let acc = dA;
      for (let i = 0; i < k; i++) { acc += edgeCost[es[i]]; outDist[nodes[i]] = acc; }
    }
    if (ch.fwd && dB < Infinity) {
      let acc = dB;
      for (let i = k - 1; i >= 0; i--) {
        acc += edgeCost[es[i + 1]];
        const ni = nodes[i];
        if (acc < outDist[ni]) outDist[ni] = acc;
      }
    }
  }
}

function updateGraphWeights(g, withCrowd) {
  const { edges, E, edgeLoad, edgeCost, chains, chainOf, wt } = g;
  for (let i = 0; i < E; i++) {
    const e = edges[i];
    edgeCost[i] = withCrowd ? e.l / pace(edgeLoad[i] * e.invArea) : e.l;
  }
  for (let c = 0; c < chains.length; c++) {
    const es = chains[c].edges;
    let sum = 0;
    for (let i = 0; i < es.length; i++) sum += edgeCost[es[i]];
    chains[c].cost = sum;
  }
  for (let p = 0; p < wt.length; p++) wt[p] = chains[chainOf[p]].cost;
}

// The places a destination stands for: one place, any toilet, any shelter with room, or any gate ("@exit").
function destPlaces(ev, to) {
  if (to === "@toilet") return [...ev.places.values()].filter(p => p.kind === "toilet").map(p => p.id);
  if (to === "@shelter") return [...ev.places.values()].filter(p => p.kind === "shelter" && (ev.booked.get(p.id) || 0) < p.cap).map(p => p.id);
  if (to === "@exit") return [...ev.places.values()].filter(p => homeGate(ev.terrain, p)).map(p => p.id);
  return [to];
}

// How far every node is from every destination: by length (habit), by length for people who follow signs, and
// counting the crowd.
function reroute(ev) {
  const load = ev.load, g = ev.routeGraph;
  load.clear();
  g.edgeLoad.fill(0);
  for (let i = 0; i < ev.people.length; i++) {
    const e = ev.people[i].edge;
    if (!e) continue;
    const ei = g.edgeIdx.get(e.id);
    if (ei !== undefined) g.edgeLoad[ei]++;
    load.set(e.id, (load.get(e.id) || 0) + 1);
  }
  refreshCosts(ev);
  if (ev.stepFree) {
    const graph = ev.stepFree.routeGraph;
    for (let i = 0; i < graph.E; i++) graph.edgeLoad[i] = load.get(graph.edges[i].id) || 0;
    refreshCosts(ev.stepFree);
  }
  ev.nextReroute = ev.t + REROUTE;
}

function refreshCosts(ev) {
  const net = ev.net, g = ev.routeGraph;
  if (!ev.tables.size) {
    const anySign = [...net.edges.values()].some(e => e.sign);
    updateGraphWeights(g, false);
    const tmp = new Float64Array(g.N);
    for (const id of ev.places.keys()) {
      solveDistances(g, g.placeTargets.get(id), tmp);
      const h = new Map();
      for (let i = 0; i < g.N; i++) if (tmp[i] < Infinity) h.set(g.ids[i], tmp[i]);
      const crowdDist = new Float64Array(g.N);
      ev.tables.set(id, { habit: h, follow: anySign ? SIGN_PULLS.map(pull => signedCosts(ev, h, pull)) : null, crowd: makeCostTable(g.ids, g.idx, crowdDist) });
    }
  }
  updateGraphWeights(g, true);
  for (const id of ev.places.keys()) {
    solveDistances(g, g.placeTargets.get(id), ev.tables.get(id).crowd._d);
  }
}

// Half of the people who walk by habit follow the signs, the one further out of their way than the other; the rest
// take the shortest way. Which group of sign followers someone is in, or -1.
const SIGN_PULLS = Array.from({ length: SIGN_STEPS }, (_, k) => SIGN_NEAR + (SIGN_FAR - SIGN_NEAR) * k / (SIGN_STEPS - 1));
const signGroup = p => {
  if (p.signChoice !== undefined) return p.signChoice;
  const u = (p.c * 7) % 1 * (1 - ADAPTIVE) / SIGN_SHARE;
  return p.adaptive || u >= 1 ? -1 : Math.floor(u * SIGN_STEPS);
};
const tableFor = (ev, p) => {
  const t = routesFor(ev, p).tables.get(p.dest);
  if (p.adaptive) return t.crowd;
  return t.follow?.[signGroup(p)]?.cost || t.habit;
};

// A sign can make one path feel shorter, but never by going out and coming
// back to take that same path in reverse. Keep the actual approach to the
// sign together with its price. A neighbour's discount is not a ticket for
// the opposite direction. After the sign, take the ordinary shortest path.
function signedCosts(ev, plain, pull) {
  const into = new Map(), signs = [], cost = new Map(plain), steps = new Map();
  const at = id => reachCost(plain, id);
  for (const [u, v, e, length] of walkSteps(ev.net)) {
    if (length === Infinity) continue;
    const l = walkLength(e, length);
    if (!into.has(v)) into.set(v, []);
    const leg = { e, v, l };
    into.get(v).push([u, leg]);
    if (e.sign && at(v) < at(u) && l - pull + at(v) < at(u))
      signs.push([u, leg, l - pull + at(v)]);
  }
  for (const [start, leg, price] of signs) {
    // The approach must not cross the walk AFTER the sign. Include the
    // far end itself, even when it is already an entrance at the goal.
    const suffix = new Set();
    for (let u = leg.v; u != null && !suffix.has(u);) {
      suffix.add(u);
      if (!at(u)) break;
      u = ordinaryLeg(ev, plain, u, null)?.v;
    }
    const own = new Map([[start, price]]), route = new Map([[start, { leg, next: null }]]);
    const open = new Set([start]);
    while (open.size) {
      let u = null;
      for (const n of open) if (u === null || own.get(n) < own.get(u)) u = n;
      open.delete(u);
      for (const [v, first] of into.get(u) || []) {
        const c = own.get(u) + first.l;
        if (suffix.has(v) || !at(v) || c >= at(v) || c >= reachCost(own, v)) continue;
        own.set(v, c);
        route.set(v, { leg: first, next: route.get(u) });
        open.add(v);
      }
    }
    for (const [id, c] of own) if (c < reachCost(cost, id)) {
      cost.set(id, c);
      steps.set(id, route.get(id));
    }
  }
  return { cost, steps };
}
const reachCost = (table, id) => table.has(id) ? table.get(id) : Infinity;

// Which of several destinations (toilets, exits) is best for someone at (x, y) who can set off from the
// given nodes: close by, and with a short queue once they get there, so whoever is on the way to it counts too.
function pickDest(ev, ids, starts, p) {
  const { x, y } = p, { tables } = routesFor(ev, p);
  const coming = new Map();
  for (const p of ev.people) if (p.state === "walk") coming.set(p.dest, (coming.get(p.dest) || 0) + 1);
  let best = ids[0], bc = Infinity;
  for (const id of ids) {
    const t = tables.get(id).habit, q = ev.queues.get(id);
    // A short approach can hide much of the queue. Those people arrived
    // first too; a full pen isn't a shortcut to a faster toilet or exit.
    const wait = q ? ((q.list.length + heldCount(q) + (coming.get(id) || 0)) / q.svc.servers) * q.svc.time * 1.3 : 0;
    for (const n of starts) {
      const node = ev.net.nodes.get(n), c = walkDist(ev, x, y, node.x, node.y) + reachCost(t, n) + wait;
      if (c < bc) { bc = c; best = id; }
    }
  }
  return best;
}

function newPerson(ev, r, x, y, R = ev.R) {
  const c0 = R() * 6.28;
  return { r, dest: "", home: "", x, y, prevX: x, prevY: y, stride: 0, vx: 0, vy: 0, v0: 1.1 + R() * 0.4, f: R() * 1.8 - 0.9, c: R(), state: "walk",
    stepFree: false, profile: "", partner: null, signChoice: undefined, signed: "", signSteps: null,
    node: "", next: "", edge: null, path: null, ring: null, ri: 0, adaptive: R() < ADAPTIVE, level: 0, born: ev.t, free: 0,
    rho: 0, hx: 0, hy: 0, square: false, ax: 0, ay: 0, meet: 0, q: "", until: 0, tx: 0, ty: 0, at: "", go: Infinity,
    gone: false, entering: false, slot: 0, lane: 0, around: null, ai: 0, qi: 0, qk: 0, qn: 0, way: null, court: "", hd: c0, lost: null,
    // sure: until when they keep to the side they chose; wake: when they move up in a queue; face: how they stood last step
    sure: 0, wake: 0, face: c0,
    // Walkers and extras share the same hot loops. Reserve every field that is set later on, so that all visitors keep
    // one object shape. With several shapes V8 keeps throwing away its compiled code: up to twice the work.
    extra: undefined, outing: undefined, hangAt: undefined, hang: undefined,
    friend: undefined, socialPace: undefined, waitingForFriend: undefined, spot: undefined,
    exit: undefined, onward: undefined, passed: undefined, back: undefined, down: undefined, aside: undefined, orderly: undefined,
    heldSince: undefined, order: undefined, serviceTime: undefined, serviceStart: undefined,
    twin: undefined, _trRun: 0, _trTick: 0, _trX: 0, _trY: 0, _recRun: 0, _rec: 0 };
}

// The best way out of a place for someone standing at (p.x, p.y): which access node, and how far it is in all.
function wayOut(ev, p, fromId, table = tableFor(ev, p)) {
  let best = fromId, bc = Infinity;
  for (const n of ev.access.get(fromId)) {
    const node = ev.net.nodes.get(n), c = walkDist(ev, p.x, p.y, node.x, node.y) + reachCost(table, n);
    if (c < bc) { bc = c; best = n; }
  }
  return [best, bc];
}

// ---------- Food stalls ----------
// Someone on their way to a food court weighs it against the stalls the player built: how long the walk is, and how
// long they will wait once there, counting everyone who is on the way to it already. Everybody weighs it a little
// differently (TASTE, seconds each way), so they do not all turn to the same place at once.
const TASTE = 15;
// How many people are on the way to each place, counted once per step.
function countComing(ev) {
  if (ev.comingAt === ev.t) return;
  ev.comingAt = ev.t; ev.coming = new Map();
  for (const o of ev.people) if (o.state === "walk") ev.coming.set(o.dest, (ev.coming.get(o.dest) || 0) + 1);
}
function chooseFood(ev, p, fromId) {
  countComing(ev);
  const court = p.dest, speed = ev.mix ? p.v0 : 1.3, walks = [];
  let best = court, least = Infinity;
  for (const id of [court, ...ev.stalls.get(court)]) {
    const walk = wayOut(ev, p, fromId, routesFor(ev, p).tables.get(id).habit)[1] / speed, { svc, list } = ev.queues.get(id);
    const ahead = list.length + heldCount(ev.queues.get(id)) + (ev.coming.get(id) || 0), wait = Math.max(0, ahead * svc.time / svc.servers - walk);
    walks.push(walk);
    const c = walk + wait + (p.c * 1013 * walks.length % 1 * 2 - 1) * TASTE;
    if (c < least) { least = c; best = id; p.dest = id; }
  }
  ev.coming.set(best, (ev.coming.get(best) || 0) + 1);
  if (best === court) return;
  p.court = court;
  // a stall close by is no head start: the walk they should have needed is the one to where they went
  const spared = walks[0] - walks[1 + ev.stalls.get(court).indexOf(best)];
  if (spared > 0 && spared < Infinity) p.free -= spared;
}
// ---------- Big screens ----------
// Someone on their way to a stage may watch a screen the player put up instead: that costs a detour or saves a walk, it
// is not the real thing (SCREEN_TOLL seconds), and a field that fills up puts people off. Whoever is on the way to a
// field counts as standing there. COMFY is how many people per m² a field without a limit of its own holds at ease.
const SCREEN_TOLL = 25, FULL_TOLL = 90, COMFY = 3;
// The visitors an audience field has room for: up to its limit, or as many as stand there at ease.
function fieldRoom(place) {
  const g = groundOf(place), area = (g.x1 - g.x0) * (g.y1 - g.y0);
  return Math.floor(area * (place.maxDensity || COMFY) / HEADS);
}
function chooseShow(ev, p, fromId) {
  countComing(ev);
  const stage = p.dest, speed = ev.mix ? p.v0 : 1.3, walks = [];
  let best = stage, least = Infinity;
  for (const id of [stage, ...ev.screens.get(stage)]) {
    const walk = wayOut(ev, p, fromId, routesFor(ev, p).tables.get(id).habit)[1] / speed, a = ev.audiences.get(id);
    const full = (a.inside + (ev.coming.get(id) || 0)) / Math.min(a.limit, a.area * COMFY / (ev.terrain.heads || HEADS));
    walks.push(walk);
    const c = walk + FULL_TOLL * full * full * full + (full >= 1 ? 1e4 : 0) + (id === stage ? 0 : SCREEN_TOLL) + (p.c * 1013 * walks.length % 1 * 2 - 1) * TASTE;
    if (c < least) { least = c; best = id; p.dest = id; }
  }
  ev.coming.set(best, (ev.coming.get(best) || 0) + 1);
  if (best === stage) return;
  p.court = stage;
  const spared = walks[0] - walks[1 + ev.screens.get(stage).indexOf(best)];
  if (spared > 0 && spared < Infinity) p.free -= spared;
}
function screensFor({ terrain, net }) {
  const out = new Map();
  for (const t of net.toilets) {
    if (t.kind !== "screen") continue;
    const stage = screenStage(terrain, t);
    if (stage && stallServes(terrain, net, t.id, stage)) out.set(stage.id, [...(out.get(stage.id) || []), t.id]);
  }
  return out;
}
// The stalls people can use instead of each food court.
function stallsFor({ terrain, net }) {
  const out = new Map(), stalls = net.toilets.filter(t => t.kind === "stall").map(t => t.id);
  if (stalls.length) for (const court of foodCourts(terrain)) {
    const good = stalls.filter(id => stallServes(terrain, net, id, court));
    if (good.length) out.set(court.id, good);
  }
  return out;
}
// People eat standing on the open ground round the stall, the first ones close to it: points a metre apart, off every
// path, pen and place.
function stallSpots(terrain, net, place) {
  const spots = [], front = place.area.y0 > place.y ? -1 : 1, near = [...net.edges.values()].map(e => [...edgeEnds(net, e), KINDS[e.kind].w / 2 + 0.7]);
  for (let i = -24; i <= 24; i++) for (let j = -24; j <= 24; j++) {
    const x = place.x + i + 0.3 * Math.sin(i * 7 + j * 3), y = place.y + j + 0.3 * Math.sin(i * 5 + j * 11), d = dist(x, y, place.x, place.y);
    // not right in front of the counters, where the queue comes up
    if (d > 24 || (Math.abs(x - place.x) < 5.5 && (y - place.y) * front > -2.5 && (y - place.y) * front < 5)) continue;
    if (x < 1 || y < 1 || x > W - 1 || y > H - 1 || inBuilding(terrain, x, y, 1) || inWater(terrain, x, y, 1) || penOver(net, x, y, 1)) continue;
    if (near.some(([a, b, m]) => projectOnSegment(x, y, a.x, a.y, b.x, b.y).d < m)) continue;
    if (allPlaces(terrain, net).some(p => [p.stage, p.field, p.area].some(r => r && x > r.x0 - 0.8 && x < r.x1 + 0.8 && y > r.y0 - 0.8 && y < r.y1 + 0.8) || dist(x, y, p.x, p.y) < 2.5)) continue;
    if ([...net.nodes.values()].some(n => n.plaza && dist(x, y, n.x, n.y) < plazaR(n) + 0.7)) continue;
    spots.push([d, x, y]);
  }
  return spots.sort((p, q) => p[0] - q[0]).map(s => s.slice(1));
}
function stallSpot(ev, place) {
  const spots = ev.eatAt.get(place.id), n = spots.eaten = (spots.eaten || 0) + 1;
  return spots.length ? spots[Math.floor(n * 0.618 % 1 * Math.min(spots.length, 25 + n))] : [place.x, place.y];
}

// Send someone on their way. They head straight for the first path out of the place, not for its access
// point itself, so people leaving and people arriving do not all aim at the same spot.
function setOff(ev, p, fromId) {
  if (p.r >= 0 && ev.stalls.has(p.dest)) chooseFood(ev, p, fromId);
  // before the show it waits for (terrain.screens.from, in minutes) a screen is dark
  else if (p.r >= 0 && ev.screens.has(p.dest) && ev.t >= (ev.terrain.screens?.from || 0) * 60) chooseShow(ev, p, fromId);
  p.signed = ""; p.signSteps = null;
  const [best, cost] = wayOut(ev, p, fromId);
  p.state = "walk"; p.node = ""; p.edge = null; p.ring = null; p.next = best;
  atNode(ev, p, best);
  return cost;
}

// Independent rolls keep the visitor mix stable when a route or the replay speed changes.
// A pair uses two consecutive scheduled arrivals, never an extra visitor.
function visitorMix(terrain) {
  if (terrain.custom) return null;
  switch (terrain.id) {
    case "dorpsfeest": case "kerstmarkt": case "strandfestival":
      return { pair: .16, relaxed: .16, hurried: .06, unfamiliar: .08 };
    case "beurs": case "expo":
      return { pair: .06, relaxed: .08, hurried: .16, unfamiliar: .18 };
    case "stadion": case "dubbele-wissel": case "protest":
      return { pair: .18, relaxed: .06, hurried: .14, unfamiliar: .08 };
    case "stadsloop": case "grachtengordel":
      return { pair: .08, relaxed: .06, hurried: .20, unfamiliar: .12 };
    default:
      // Only campaign sites have a chapter. Keep synthetic capacity tests neutral.
      return terrain.group ? { pair: .14, relaxed: .10, hurried: .10, unfamiliar: .10 } : null;
  }
}

function visitorProfile(ev, r, p, previous) {
  if (previous) {
    // Keep the walker's natural pace and preferences across programme changes.
    p.v0 = previous.v0;
    p.adaptive = previous.adaptive;
    p.signChoice = previous.signChoice;
    p.profile = previous.profile === "friends" ? "regular" : previous.profile;
    return;
  }
  const mix = ev.mix, roll = ev.profileRoll();
  const leader = r.leader;
  // two friends, and one group in three has a third: each keeps an eye on the next, all the way round
  r.leader = leader && !leader.partner && leader.c * 11 % 1 < 1 / 3 ? leader : null;
  if (leader && !leader.gone && (leader.onward || leader.dest) === p.dest) {
    p.partner = leader.partner || leader;
    leader.partner = p;
    p.profile = leader.profile = "friends";
    p.stepFree = leader.stepFree;
    p.v0 = leader.v0;
    p.adaptive = false;
    p.signChoice = leader.signChoice;
  } else if (roll < mix.pair && r.flow.rate >= 30) {
    // A shared, stable route preference keeps both on the same branch even
    // when the live congestion table changes between their decisions.
    r.leader = p;
    p.profile = "regular";
    p.adaptive = false;
    p.signChoice = signGroup(p);
  } else if (roll < mix.pair + mix.relaxed) {
    p.profile = "relaxed";
    p.v0 *= .85;
  } else if (roll < mix.pair + mix.relaxed + mix.hurried) {
    p.profile = "hurried";
    p.v0 *= 1.15;
    p.adaptive = true;
  } else if (roll < mix.pair + mix.relaxed + mix.hurried + mix.unfamiliar) {
    p.profile = "unfamiliar";
    p.adaptive = false;
    p.signChoice = SIGN_STEPS - 1;
  } else p.profile = "regular";
}

// Whoever ate at a stall counts as one of the food court they were on their way to: later flows from there take them along.
function addStanding(ev, p) {
  ev.standing.push(p);
  let list = ev.standingByPlace.get(p.court || p.at);
  if (!list) { list = []; ev.standingByPlace.set(p.court || p.at, list); }
  list.push(p);
  ev.standingVersion++;
}

function rebuildStandingIndex(ev) {
  ev.standingByPlace.clear();
  const s = ev.standing;
  for (let i = 0; i < s.length; i++) {
    const p = s[i];
    let list = ev.standingByPlace.get(p.court || p.at);
    if (!list) { list = []; ev.standingByPlace.set(p.court || p.at, list); }
    list.push(p);
  }
  ev.standingVersion++;
}

function compactGone(arr) {
  let w = 0;
  for (let i = 0; i < arr.length; i++) if (!arr[i].gone) arr[w++] = arr[i];
  arr.length = w;
}

// The looks and the side of visitor n of a flow, before and after they come in: the view draws them on their way.
const approachSeed = (r, n) => ((n + 1) * 0.61803399 + r.tint * 0.4389) % 1;

function spawn(ev, ri) {
  const r = ev.routes[ri], f = r.flow, R = rollAt(ev, f.from), from = ev.places.get(f.from);
  const p = newPerson(ev, ri, from.x, from.y, R), there = f.to === "@toilet" || f.to === "@shelter";
  let at = from.id;   // where they set off: the place itself, or the stall where they ate
  // toilets and shelters count only when there is a way back from them; with nowhere to go, nobody leaves
  const ids = destPlaces(ev, f.to).filter(id => !there || reachCost((ev.stepFree || ev).tables.get(f.from).habit, id) < Infinity);
  if (!ids.length) return;
  if (from.kind === "stage" || from.kind === "hall" || from.kind === "food") {
    // the people who leave a place are the ones standing or sitting there
    const mine = ev.standingByPlace.get(from.id);
    // nobody left there: nobody leaves
    if (!mine || !mine.length) return;
    const k = Math.floor(R() * mine.length), q = mine[k];
    p.x = q.x; p.y = q.y; p.c = q.c; p.stepFree = q.stepFree; p.hd = p.face = q.hd; at = q.at || at;
    mine.splice(k, 1);
    const si = ev.standing.indexOf(q);
    if (si >= 0) ev.standing.splice(si, 1);
    ev.standingVersion++;
    leaveAudience(ev, q);
    if (ev.mix) visitorProfile(ev, r, p, q);
  }
  // One visitor in five needs a step-free trip. Keep that choice on later walks
  // without drawing another random number or assigning a rule to a flow.
  if (ev.stepFree && from.kind === "gate") p.stepFree = approachSeed(r, r.spawned) * 13 % 1 < 0.2;
  p.dest = ids.length > 1 ? pickDest(ev, ids, ev.access.get(at), p) : ids[0];
  if (ev.mix && from.kind === "gate") visitorProfile(ev, r, p);
  if (f.rush) p.v0 *= f.rush;
  if (there) p.home = at;
  if (f.to === "@shelter") ev.booked.set(p.dest, (ev.booked.get(p.dest) || 0) + 1);
  const dq = ev.queues.get(p.dest);
  // the same visitor as the one drawn on their way to the gate (approachSeed)
  if (from.kind === "gate") p.c = approachSeed(r, r.spawned);
  // the time it takes without any crowd, by the shortest way: signs change choices, not this
  const { tables } = routesFor(ev, p), first = tables.get(f.via || p.dest).habit;
  let cost = from.kind === "gate" ? reachCost(first, from.id) : wayOut(ev, p, at, first)[1];
  if (f.via) {
    cost += reachCost(tables.get(p.dest).habit, f.via);
    if (f.outbound) p.exit = p.dest;
    else p.onward = p.dest;
    p.dest = f.via;
  }
  // a flow with a deadline (under cover within so many seconds) scores against that, however far it is
  p.free = f.within || cost / (ev.mix ? p.v0 : 1.3) + (dq ? dq.svc.time : 0);
  r.spawned++;
  const gq = from.kind === "gate" && ev.queues.get(from.id);
  if (gq) { p.entering = true; joinQueue(ev, p, from.id); }
  else setOff(ev, p, at);
  if (!p.gone) ev.people.push(p);
}

// Nobody is let in through a gate while it is packed just inside it: the others wait outside, calmly, in their lanes.
// So a path that is too thin for its gate shows as a crowd waiting outside, not as a crush at the gate.
const IN_REACH = 3;              // metres from the gate, and more at the sides of a wide one, from where people are let in
const MOUTH = 3, MOUTH2 = MOUTH * MOUTH, MOUTH_FULL = 1.5;   // metres from the gate that count as just inside, and people per m² of path there
function roomInside(ev, q) {
  if (q._mouthTick === ev.t) return q._mouthN < MOUTH_FULL * q.mouth * MOUTH;
  let n = 0;
  const qx = q.shape.x, qy = q.shape.y, people = ev.people;
  // the people still waiting outside the gate itself do not count: they are the ones to let in
  for (let i = 0; i < people.length; i++) {
    const p = people[i];
    if (p.state !== "walk" && (p.state !== "queue" || p.entering)) continue;
    const dx = p.x - qx, dy = p.y - qy;
    if (dx > -MOUTH && dx < MOUTH && dy > -MOUTH && dy < MOUTH && dx * dx + dy * dy < MOUTH2) n++;
  }
  return n < MOUTH_FULL * q.mouth * MOUTH;
}

function countGateMouths(ev) {
  const gates = [];
  for (const q of ev.queues.values()) {
    if (!q.audience && q.mouth > 0 && q.busy < q.svc.servers && (q.list.length || heldCount(q))) {
      q._mouthN = 0; q._mouthTick = ev.t;
      gates.push(q);
    }
  }
  if (!gates.length) return;
  const people = ev.people, gn = gates.length;
  for (let i = 0; i < people.length; i++) {
    const p = people[i];
    if (p.state !== "walk" && (p.state !== "queue" || p.entering)) continue;
    const px = p.x, py = p.y;
    for (let g = 0; g < gn; g++) {
      const q = gates[g], dx = px - q.shape.x, dy = py - q.shape.y;
      if (dx > -MOUTH && dx < MOUTH && dy > -MOUTH && dy < MOUTH && dx * dx + dy * dy < MOUTH2) q._mouthN++;
    }
  }
}

function joinQueue(ev, p, placeId, readmit = false, q = ev.queues.get(placeId), left = 0) {
  p.state = "queue"; p.q = placeId; p.edge = null; p.ring = null; p.wake = p.qk = 0;
  if (q.hold && !readmit && (q.list.length >= q.limit || heldCount(q))) {
    p.heldSince = ev.t; p.gone = true;
    q.hold.push(p); q.totalHeld++;
    ev.held++;
    if (heldCount(q) > q.peakHeld) { q.peakHeld = heldCount(q); q.atHeld = ev.t; }
    return;
  }
  if (q.track) {
    p.qn = q.joined++;
    enterTrack(q.track, p, q.list.length - q.out, left);
    if (p.way) { q.list.push(p); q.out++; } else q.list.splice(q.list.length - q.out, 0, p);
    return;
  }
  // at a gate everyone picks the shortest lane and keeps to it
  if (q.shape.gate) {
    const count = new Array(q.svc.servers).fill(0);
    for (const o of q.list) count[o.lane]++;
    // of the shortest lanes the nearest to the side they come from, so a quiet gate is used over its whole width
    const least = Math.min(...count), from = Math.floor(p.c * count.length);
    p.lane = from;
    for (let k = 1; count[p.lane] > least; k++) p.lane = (from + k) % count.length;
    // they come down the road, so they face the gate
    if (p.entering) { [p.x, p.y] = waitingSpot(q, p, count[p.lane]); p.hd = p.face = Math.atan2(-q.shape.dir[1], -q.shape.dir[0]); }
  }
  q.list.push(p);
}

// After the last flow of the evening everyone still standing somewhere leaves over the next few minutes, and anyone
// on their way back to a stage or hall goes home. They do not score.
function sendHome(ev) {
  ev.sentHome = true;
  // Reserve the closing decision now, before the crowd starts leaving. A
  // queue that cleared hours ago is not evidence that the field is still full.
  for (const q of ev.queues.values()) if (q.audience)
    q.audience.fullAtClose = q.audience.inside >= q.audience.limit || q.list.length + q.outside > 0;
  for (const p of ev.standing) p.go = ev.t + rollAt(ev, p.at)() * 180;
}

// A ticket check goes into another venue, not home. On an approach
// the scanner is an intermediate node: the fence is the exit. Preserve
// the destination choices of stock evenings and older shared sites.
function homeGate(terrain, p) {
  return p.kind === "gate" && (!terrain?.site?.fixed || (!p.checkIn && !p.approach));
}

function departureGates(terrain, from) {
  const gates = terrain.places.filter(p => homeGate(terrain, p)).map(p => p.id);
  const planned = terrain.flows.filter(f => f.from === from && gates.includes(f.to));
  return planned.length ? planned.map(f => f.to) : gates;
}

function goHome(ev, p, fromId) {
  const { tables } = routesFor(ev, p);
  const reachable = (id, at) => ev.access.get(at).some(n => reachCost(tables.get(id).habit, n) < Infinity);
  // the gates the people of a place leave by, as far as there is a path to them from there
  const gates = (at, origin = at) => {
    if (!ev.gatesByOrigin.has(origin)) ev.gatesByOrigin.set(origin, departureGates(ev.terrain, origin));
    return ev.gatesByOrigin.get(origin).filter(id => reachable(id, at));
  };
  // through a gate they can reach; with no path to any gate from here, via another stage or hall that has one
  const from = ev.access.get(fromId);
  let to = gates(fromId, p.court || fromId);
  p.court = "";
  if (!to.length) to = [...ev.places.values()].filter(q => q.id !== fromId && (q.kind === "stage" || q.kind === "hall") && reachable(q.id, fromId) && gates(q.id).length).map(q => q.id);
  p.r = -1; p.at = ""; p.gone = false; p.state = "walk";
  p.dest = to.length ? pickDest(ev, to, from, p) : destPlaces(ev, "@exit")[0];
  setOff(ev, p, fromId);
}

function score(ev, p) {
  if (p.r < 0) return;
  const r = ev.routes[p.r], took = ev.t - p.born;
  r.arrived++;
  r.travel += took;
  if (r.flow.target && ev.t + STEP <= r.flow.target.at * 60 + ARRIVAL_EPS) r.onTime++;
  r.service += p.serviceTime || 0;
  r.lastArrival = ev.t;
  r.points += POINTS_PER_PERSON * Math.min(1, p.free / Math.max(took, 0.1));
  r.delay += Math.max(0, took - p.free);
  if (p.lost) for (let k = 0; k < 4; k++) r.lost[k] += p.lost[k];
  p.lost = null;
}
function inField(ev, x, y) {
  if (x >= 0 && x < GW && y >= 0 && y < GH) {
    const cell = ev.fieldCells[Math.floor(y) * GW + Math.floor(x)];
    if (cell !== 2) return cell === 1;
  }
  for (const f of ev.fields) if (x > f.x0 && x < f.x1 && y > f.y0 && y < f.y1) return true;
  return false;
}
const LOST_AT = L(["in the queue", "at junctions and entrances", "in the field", "on the paths"], ["in de rij", "op kruisingen en ingangen", "in het veld", "op de paden"]);

function leaveAudience(ev, p) {
  const audience = ev.audiences.get(p.at);
  if (audience) audience.inside--;
}

function enterAudience(ev, p, place, audience) {
  if (!ev.sentHome) {
    audience.inside++;
    if (audience.inside > audience.peak) { audience.peak = audience.inside; audience.at = ev.t; }
  }
  score(ev, p);
  settle(ev, p, place);
}

// Release the next guest only when someone actually leaves. At closing a guest
// still waiting must go home without earning an arrival or meeting a deadline.
function turnAway(ev, p, a, place) {
  a.missed++;
  if (p.r >= 0) ev.routes[p.r].turned++;
  goHome(ev, p, place.id);
}

// A field may have several openings, or several paths into one opening. Each
// final approach has its own queue. A nine metre boulevard leaves room for
// three columns plus people walking out; a three metre path fits only one.
// All approaches draw on the SAME inventory of places on the field.
function openAudience(net, place, q, audience) {
  q.audience = audience;
  q.lines = new Map(); q.outside = 0; q.order = 0; q.limit = 0;
  for (const id of accessNodes(net, place.id)) for (const edge of edgesAt(net, id)) {
    const node = net.nodes.get(id), from = net.nodes.get(edge.a === id ? edge.b : edge.a);
    if (edge.kind === "service" || !canWalk(edge, from.id)) continue;
    const length = dist(node.x, node.y, from.x, from.y);
    const columns = Math.max(1, Math.floor(KINDS[edge.kind].w / KINDS.narrow.w));
    const shape = { x: node.x, y: node.y, columns, line: { pts: [[node.x, node.y], [from.x, from.y]], len: [0, length] } };
    const rows = Math.max(1, 1 + Math.floor((length - 2.4) / 0.6));
    const line = { shape, audience, list: [], svc: q.svc, capacity: columns * rows };
    openLine(line);
    q.lines.set(edge.id, line);
    q.limit += line.limit;
  }
}

function joinAudience(ev, q, p, place) {
  const line = q.lines.get(p.edge?.id) || q.lines.values().next().value;
  if (!line) { turnAway(ev, p, q.audience, place); return; }
  p.order = ++q.order;
  joinQueue(ev, p, place.id, false, line);
  if (!p.gone) {
    q.list.push(p);
    [p.tx, p.ty] = queueSlot(line.shape, line.list.length - 1);
  } else if (++q.outside > q.peakHeld) { q.peakHeld = q.outside; q.atHeld = ev.t; }
  q.audience.held = Math.max(q.audience.held, q.list.length + q.outside);
}

// Admit ready heads in arrival order. Distant guests on a long approach do
// not block a guest who has reached another opening. A returned place can
// only be spent once, even when two openings are ready on the same tick.
function advanceAudience(ev, q, place) {
  if (!q.list.length && !q.outside) return;
  const a = q.audience;
  for (const line of q.lines.values()) if (heldCount(line)) admitHeld(ev, line, place.id);
  while (ev.sentHome || a.inside < a.limit) {
    let next;
    for (const line of q.lines.values()) {
      const p = line.list[0], s = line.shape;
      if (!p || (!ev.sentHome && dist(p.x, p.y, s.x, s.y) > 4)) continue;
      if (!next || p.order < next.list[0].order) next = line;
    }
    if (!next) break;
    const p = next.list.shift(); p.q = "";
    if (ev.sentHome) turnAway(ev, p, a, place);
    else enterAudience(ev, p, place, a);
  }
  q.list.length = q.outside = 0;
  for (const line of q.lines.values()) {
    q.outside += heldCount(line);
    line.list.forEach((p, k) => {
      q.list.push(p);
      [p.tx, p.ty] = queueSlot(line.shape, k);
      p.hd = Math.atan2(line.shape.y - p.y, line.shape.x - p.x);
    });
  }
}

// Arrived at the destination place.
function reach(ev, p) {
  const place = ev.places.get(p.dest);
  // Departures pass the scanners without queueing. Only the transport stop counts as arrival.
  if (p.exit) {
    p.dest = p.exit; p.exit = "";
    setOff(ev, p, place.id);
    return;
  }
  // On a forecourt the walk comes first. The ticket check only scores after service.
  const queue = ev.queues.get(place.id);
  const a = ev.audiences.get(place.id);
  if (a) {
    if (ev.sentHome && a.fullAtClose) {
      // The doors are shut; arrivals after closing do not jump the waiting line.
      turnAway(ev, p, a, place);
    } else if (!ev.sentHome && (a.inside >= a.limit || queue && (queue.list.length || heldCount(queue)))) {
      joinAudience(ev, queue, p, place);
    } else enterAudience(ev, p, place, a);
    return;
  }
  if (p.onward || (queue && !queue.shape.gate && !place.approach)) { joinQueue(ev, p, place.id); return; }
  score(ev, p);
  settle(ev, p, place);
}

// Is someone on the surface of the path they are on?
function onPath(net, p) {
  if (!p.edge) return false;
  const [a, b] = edgeEnds(net, p.edge), pr = projectOnSegment(p.x, p.y, a.x, a.y, b.x, b.y);
  return pr.d <= KINDS[p.edge.kind].w / 2;
}

// Nobody walks across a pitch: whoever would, walks round it from corner to corner, the short way round.
// How far it is to walk from one point to another in the open: straight, or round the corners of a pitch in the way
// (the shorter way round), so people in a stand pick the opening they can really reach soonest.
function walkDist(ev, x, y, tx, ty) {
  for (const place of ev.pitches) {
    const s = place.stage, m = 1.5, inside = (a, b) => a > s.x0 - m && a < s.x1 + m && b > s.y0 - m && b < s.y1 + m;
    let blocked = false;
    for (let k = 1; k < 12 && !blocked; k++) blocked = inside(x + (tx - x) * k / 12, y + (ty - y) * k / 12);
    if (!blocked) continue;
    const o = 3, c = [[s.x0 - o, s.y0 - o], [s.x1 + o, s.y0 - o], [s.x1 + o, s.y1 + o], [s.x0 - o, s.y1 + o]];
    const near = (a, b) => c.reduce((bi, q, i) => dist(a, b, ...q) < dist(a, b, ...c[bi]) ? i : bi, 0);
    const i = near(x, y), j = near(tx, ty), way = step => {
      let l = dist(x, y, ...c[i]), k = i;
      while (k !== j) { const n = (k + step) % 4; l += dist(...c[k], ...c[n]); k = n; }
      return l + dist(...c[j], tx, ty);
    };
    return Math.min(way(1), way(3));
  }
  return dist(x, y, tx, ty);
}

function roundPitch(ev, p, tx, ty) {
  for (const place of ev.pitches) {
    const s = place.stage, m = 1.5, inside = (x, y) => x > s.x0 - m && x < s.x1 + m && y > s.y0 - m && y < s.y1 + m;
    // wholly to one side of it, as most people are
    if (Math.max(p.x, tx) < s.x0 - m || Math.min(p.x, tx) > s.x1 + m || Math.max(p.y, ty) < s.y0 - m || Math.min(p.y, ty) > s.y1 + m) { p.around = null; continue; }
    const clear = (ax, ay, bx, by) => { for (let k = 1; k < 12; k++) if (inside(ax + (bx - ax) * k / 12, ay + (by - ay) * k / 12)) return false; return true; };
    if (clear(p.x, p.y, tx, ty)) { p.around = null; continue; }
    if (!p.around) {
      // everyone takes the corners at their own distance from the pitch, so they do not all aim at one point
      const o = 2.5 + 3 * ((p.c * 13) % 1), c = [[s.x0 - o, s.y0 - o], [s.x1 + o, s.y0 - o], [s.x1 + o, s.y1 + o], [s.x0 - o, s.y1 + o]];
      const near = (x, y) => c.reduce((bi, q, i) => dist(x, y, ...q) < dist(x, y, ...c[bi]) ? i : bi, 0);
      const i = near(p.x, p.y), j = near(tx, ty), cw = [], ccw = [];
      for (let k = i; ; k = (k + 1) % 4) { cw.push(c[k]); if (k === j) break; }
      for (let k = i; ; k = (k + 3) % 4) { ccw.push(c[k]); if (k === j) break; }
      p.around = cw.length <= ccw.length ? cw : ccw; p.ai = 0;
    }
    // on to the next corner as soon as it is in sight
    if (p.ai < p.around.length - 1 && clear(p.x, p.y, ...p.around[p.ai + 1])) p.ai++;
    return p.around[p.ai];
  }
  return [tx, ty];
}

// Which way someone faces once they stand still: towards the stage, or anywhere at the food court.
function facing(place, p) {
  if (place.kind !== "stage") return p.hd;
  const s = place.stage;
  return Math.atan2((s.y0 + s.y1) / 2 - p.y, (s.x0 + s.x1) / 2 - p.x);
}

function settle(ev, p, place) {
  if (place.kind === "gate") {
    if (place.id === ev.terrain.train?.gate) ev.boarded++;
    p.gone = true;
    if (!ev.lifeless) walkOut(ev, Object.assign(extra(ev, p.x, p.y), { c: p.c, v0: p.v0, vx: p.vx, vy: p.vy, hd: p.hd, stride: p.stride, twin: p.twin }), place);
    return;
  }
  if (ev.sentHome && (place.kind === "stage" || place.kind === "hall")) { goHome(ev, p, place.id); return; }
  const R = rollAt(ev, place.id);
  [p.tx, p.ty] = place.look === "stall" ? stallSpot(ev, place) : spotIn(place, R);
  // in a stadium people take a seat on the side where they come in
  if (place.pitch) for (let k = 0; k < 3; k++) { const q = spotIn(place, R); if (dist(p.x, p.y, ...q) < dist(p.x, p.y, p.tx, p.ty)) [p.tx, p.ty] = q; }
  p.state = "settle"; p.at = place.id; p.edge = null;
}

// In through a gate: they set off for where they are going, on the side they come in on, so nobody has to cross the
// others just inside. Whoever did not have to wait walks on at their own pace.
function comeIn(ev, p, gateId) {
  const { shape, svc } = ev.queues.get(gateId), [dx, dy] = shape.dir, x = p.x - shape.x, y = p.y - shape.y;
  const half = svc.servers * LANE / 2 * funnel(shape, x * dx + y * dy), right = -(x * shape.side[0] + y * shape.side[1]);
  p.f = Math.max(-0.9, Math.min(0.9, right / half + p.f / svc.servers));
  p.entering = false; p.q = "";
  setOff(ev, p, gateId);
  if (p.edge && p.born === ev.t) { p.vx = -dx * p.v0; p.vy = -dy * p.v0; }
}

// Done at a counter: entering visitors walk in, eaters sit down, toilet visitors walk back.
function served(ev, p) {
  const place = ev.places.get(p.q);
  p.serviceTime = (p.serviceTime || 0) + ev.t - p.serviceStart;
  p.q = "";
  if (p.entering || p.onward) {
    if (p.onward) { p.dest = p.onward; p.onward = ""; }
    comeIn(ev, p, place.id); ev.people.push(p); return;
  }
  score(ev, p);
  if (place.kind === "toilet") {
    p.r = -1; p.dest = p.home; p.home = "";
    if (ev.sentHome) goHome(ev, p, place.id); else setOff(ev, p, place.id);
    ev.people.push(p);
    return;
  }
  settle(ev, p, place);
  if (!p.gone) ev.people.push(p);
}

// Where the barrier of the divided path p walks on stands, seen from p: metres to their right of the middle. Their
// side of the path starts there.
const ownSide = p => p.edge.divided && p.edge.shift ? (p.node === p.edge.a ? p.edge.shift : -p.edge.shift) : 0;
// Their lane on the path they walk: metres to their right of its middle. They keep right on a divided path, and on
// any path once people come towards them.
function laneOf(ev, p) {
  const f = p.edge.divided || p.meet > ev.t ? 0.55 + p.f / 3 : p.f;
  return f * p.path.w / 2 + ownSide(p) * (1 - f);
}

function ordinaryLeg(ev, table, u, previous, adaptive = false) {
  let best = null, bc = Infinity, back = null;
  for (const o of ev.adj.get(u) || []) {
    if (!canWalk(o.e, u)) continue;
    const l = walkLength(o.e, o.l);
    const c = (adaptive ? l / pace((ev.load.get(o.e.id) || 0) / routeArea(o.e, o.l)) : l) + reachCost(table, o.v);
    if (o.v === previous) { back = o; continue; }
    if (c < bc) { bc = c; best = o; }
  }
  return best || back;
}

function nextLeg(ev, p, u) {
  ev = routesFor(ev, p);
  const tables = ev.tables.get(p.dest);
  if (p.adaptive) return ordinaryLeg(ev, tables.crowd, u, p.node, true);
  if (tables.follow && p.signed !== p.dest) {
    const k = signGroup(p);
    if (k >= 0) {
      p.signed = p.dest;
      p.signSteps = tables.follow[k].steps.get(u);
    }
  }
  if (p.signSteps) {
    const { leg, next } = p.signSteps;
    p.signSteps = next;
    return leg;
  }
  return ordinaryLeg(ev, tables.habit, u, p.node);
}

// Compare sign followers at their first changed turn, including choosing
// a different exit from an audience field. No prediction of visitor numbers
// or congestion: take samples at the openings and across the occupied area.
function signEffect(terrain, net, edge) {
  const edges = new Map(net.edges);
  edges.set(edge.id, { ...edge, sign: true });
  const marked = { ...net, edges };
  const places = new Map(allPlaces(terrain, net).map(p => [p.id, p]));
  const city = { terrain, places, booked: new Map() };
  const access = new Map([...places.keys()].map(id => [id, accessNodes(net, id)]));
  const pitches = [...places.values()].filter(p => p.pitch);
  const make = n => ({ net: n, adj: adjacency(n), tables: new Map(), access, pitches });
  const before = make(net), after = make(marked), hasSigns = [...net.edges.values()].some(e => e.sign);
  const starts = new Map(), turns = new Map(), covered = new Set();
  const add = (from, to) => {
    if (!starts.has(to)) starts.set(to, new Set());
    starts.get(to).add(from);
  };
  for (const f of terrain.flows) {
    if (f.via) add(f.from, f.via);
    for (const to of destPlaces(city, f.to)) {
      add(f.via || f.from, to);
      if (f.to === "@toilet" || f.to === "@shelter") add(to, f.from);
    }
  }
  for (const f of terrain.homePlan || []) for (const to of departureGates(terrain, f.from)) add(f.from, to);
  for (const [dest, sources] of starts) {
    const targets = access.get(dest), habit = costToTargets(net, targets, e => e.kind === "service" ? Infinity : walkLength(e, edgeLength(net, e)));
    if (!habit.has(edge.a) && !habit.has(edge.b)) continue;
    before.tables.set(dest, { habit, follow: hasSigns ? SIGN_PULLS.map(p => signedCosts(before, habit, p)) : null });
    after.tables.set(dest, { habit, follow: SIGN_PULLS.map(p => signedCosts(after, habit, p)) });
    for (const from of sources) {
      const entrances = access.get(from).filter(id => habit.has(id));
      if (!entrances.length) continue;
      const probes = entrances.map(id => net.nodes.get(id)), field = groundOf(places.get(from));
      if (entrances.length > 1 && field) {
        const { x0, x1, y0, y1 } = field;
        probes.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 });
        for (const x of [x0, x1]) for (const y of [y0, y1]) probes.push({ x, y });
      }
      const seen = new Set();
      for (const { x, y } of probes) for (let k = 0; k < SIGN_STEPS; k++) {
        const a = { dest, signChoice: k, node: "", x, y }, b = { ...a };
        const oldStart = wayOut(before, a, from)[0], newStart = wayOut(after, b, from)[0];
        const key = oldStart + ":" + newStart + ":" + k;
        if (seen.has(key)) continue;
        seen.add(key);
        let passed = false, other = false, u = newStart;
        for (let step = 0; step < net.nodes.size && !targets.includes(u); step++) {
          const next = nextLeg(after, b, u);
          if (!next) break;
          const old = oldStart === newStart && nextLeg(before, a, u);
          if (!old || old.e.id !== next.e.id) {
            turns.set(u + ":" + next.v + ":" + dest, { node: net.nodes.get(u), toward: net.nodes.get(next.v), dest });
            break;
          }
          passed ||= next.e.id === edge.id;
          other ||= old.e.sign && reachCost(habit, next.v) < reachCost(habit, u);
          a.node = b.node = u; u = next.v;
          if (passed && other) covered.add(dest);
        }
      }
    }
  }
  return { turns: [...turns.values()], covered: [...covered] };
}

// A quay has boarding lanes on the right. Once they fill, people back up on the
// approach, where they slow other walkers and may need first aid like any crowd.
function openFerry(ev, e) {
  const line = ferryLine(...edgeEnds(ev.net, e));
  const docks = ev.paths.get(e).map((path, i) => {
    const files = boardingFiles(ev.net, path.a);
    return path.dock = { line, fromA: i === 0, files, room: Math.floor((FERRY.pier - 1) / 0.9) * files, waiting: [] };
  });
  (ev.ferries ||= []).push({ line, docks });
}

function quaySlot(p, k) {
  const { a, ux, uy, dock } = p.path;
  const s = FERRY.pier - 1 - 0.9 * Math.floor(k / dock.files), side = k % dock.files + 0.5;
  p.tx = a.x + ux * s - uy * side; p.ty = a.y + uy * s + ux * side;
  p.hd = Math.atan2(uy, ux);
}

// The last ten seconds at the landing are for boarding. Fill from the bow
// back. Leave anyone who cannot walk to their spot in those ten seconds in line.
function stepFerries(ev, now) {
  for (const { line, docks } of ev.ferries) {
    const at = ferryAt(line, now + STEP);
    line.center = at.center;
    if (now % line.half !== FERRY.unload) continue;
    const dock = docks[at.fromA ? 0 : 1], { files, waiting } = dock;
    let k = 0, left = 0;
    for (const p of waiting) {
      if (p.gone) continue;
      const { a, ux, uy } = p.path;
      const seat = (FERRY.rows - 1) / 2 - Math.floor(k / files), side = k % files + 0.5 - files / 2;
      const s = line.inset + seat, walk = dist(p.x, p.y, a.x + ux * s - uy * side, a.y + uy * s + ux * side);
      if (p.down || k >= files * FERRY.rows || walk > 1.5 * FERRY.load) {
        quaySlot(p, left); waiting[left++] = p;
        continue;
      }
      p.state = "board"; p.start = now; p.sx = p.x; p.sy = p.y;
      p.seat = seat; p.side = side; k++;
    }
    waiting.length = left;
  }
}

// Keep the same person in the evening, on the gangway and on deck. The landing
// stays put even when the boat leaves before the last person reaches the bank.
function crossWater(ev, p, tick) {
  const { a, ux, uy, l, dock } = p.path, { line, fromA } = dock;
  const age = tick * STEP + STEP - p.start, ashore = age - line.half + FERRY.unload;
  let s = (fromA ? line.center : l - line.center) + p.seat, side = p.side;
  if (ashore > 1e-8) {
    p.state = "land";
    s = l - line.inset + p.seat + 1.45 * ashore;
    side += FERRY.files / 2 * Math.min(1, ashore / 6) * Math.max(0, Math.min(1, (l - s) / 5));
  } else if (age > FERRY.load + 1e-8) p.state = "ride";
  const x = a.x + ux * s - uy * side, y = a.y + uy * s + ux * side;
  if (p.state === "board") {
    p.x = p.sx + (x - p.sx) * age / FERRY.load;
    p.y = p.sy + (y - p.sy) * age / FERRY.load;
  } else { p.x = x; p.y = y; }
  p.hd = p.face = Math.atan2(uy, ux);
  if (p.state !== "ride") p.stride += dist(p.x, p.y, p.prevX, p.prevY);
  if (s >= l) {
    p.state = "walk"; p.edge = null; p.vx = p.vy = p.ax = p.ay = p.rho = 0;
    atNode(ev, p, p.next);
  }
}

function noteQuays(ev) {
  for (const { docks } of ev.ferries) for (const dock of docks) {
    let peak;
    for (const p of dock.waiting) {
      const r = ev.routes[p.r], waiting = dock.waiting.length;
      if (!r || waiting <= (r.quayPeak?.waiting || 0)) continue;
      const { a, ux, uy } = p.path, x = a.x + ux * 10, y = a.y + uy * 10;
      peak ??= { t: ev.t, x, y, waiting, files: dock.files, shot: localShot(ev, x, y) };
      r.quayPeak = peak;
    }
  }
}

// At node u: arrived, or choose the next path.
function atNode(ev, p, u) {
  const net = ev.net;
  if (p.passed === u) p.passed = null;
  if (ev.access.get(p.dest).includes(u)) { if (p.extra) extraReach(ev, p); else reach(ev, p); return; }
  const best = p.atQuay || nextLeg(ev, p, u);
  if (best?.e.kind === "ferry") {
    const dock = ev.paths.get(best.e)[u === best.e.a ? 0 : 1].dock;
    if (dock.waiting.length >= dock.room) {
      // Keep the chosen turn, including a sign the visitor has already read.
      p.atQuay = best; p.vx = p.vy = 0;
      if (p.r >= 0) (p.lost ||= [0, 0, 0, 0])[0] += STEP;
      return;
    }
    p.atQuay = null;
  }
  // No way on: wait for a path to open.
  if (!best) { p.node = u; p.next = u; p.edge = null; p.ring = null; return; }
  if (!p.extra) {
    const id = best.e.id, route = ev.routes[p.r];
    ev.edgeUse.set(id, (ev.edgeUse.get(id) || 0) + 1);
    if (route) route.edgeUse.set(id, (route.edgeUse.get(id) || 0) + 1);
  }
  const n = net.nodes.get(u);
  p.node = u; p.next = best.v; p.edge = best.e; p.path = ev.paths.get(best.e)[u === best.e.a ? 0 : 1]; p.ring = null;
  if (p.path.dock) {
    p.state = "queue"; p.q = ""; p.qi = p.qk = p.level = 0;
    const line = p.path.dock.waiting;
    quaySlot(p, line.length); line.push(p);
    return;
  }
  if (n.plaza) {
    // a plaza works like a roundabout: everyone walks round the island anticlockwise, each in their own lane. They
    // leave it in the lane of the path they take, so a stream goes off as wide as it came on, and they ease from
    // where they came on into their lane on the ring and out of it again: nobody turns on the spot at the rim.
    const v = net.nodes.get(best.v), R = plazaR(n), a0 = Math.atan2(p.y - n.y, p.x - n.x), a1 = Math.atan2(v.y - n.y, v.x - n.x), side = laneOf(ev, p);
    const ox = n.x + Math.cos(a1) * R * 0.85 - Math.sin(a1) * side, oy = n.y + Math.sin(a1) * R * 0.85 + Math.cos(a1) * side;
    let span = a0 - Math.atan2(oy - n.y, ox - n.x); while (span < 0.3) span += Math.PI * 2;
    const lane = islandR(n) + 1.2 + (p.f + 0.9) / 1.8 * (R - islandR(n) - 2.2), r0 = dist(p.x, p.y, n.x, n.y), r1 = dist(ox, oy, n.x, n.y);
    const ease = x => Math.max(0, 1 - x / 0.9) ** 2, ring = [];
    for (let s = 0.4; s < span - 0.2; s += 0.4) {
      const r = Math.min(R - 0.5, lane + (r0 - lane) * ease(s) + (r1 - lane) * ease(span - s));
      ring.push([n.x + Math.cos(a0 - s) * r, n.y + Math.sin(a0 - s) * r]);
    }
    ring.push([ox, oy]);
    p.ring = ring; p.ri = 0;
  }
}

// Calculate a fixed site's departures through the end of this tick. Accumulating
// 0.1s steps can add or lose a whole group at either edge of a busy wave, which
// would make an exact arrival target depend on the clock rounding. A failed
// departure (e.g. nobody left at a stage) uses one slot too: do not retry it.
function releaseWave(ev, r, ri, now) {
  const f = r.flow, start = f.t0 * 60, end = f.t1 * 60;
  if (now + STEP <= start || now >= end) return;
  const demand = (Math.min(now + STEP, end) - start) * f.rate / 60;
  const until = Math.floor(demand + 1e-9);
  r.acc = Math.max(0, demand - until);
  while (r.released < until) { r.released++; spawn(ev, ri); }
}

function stepEvening(ev) {
  const dt = STEP, net = ev.net;
  // Retain original timings for the campaign and shared legacy sites.
  const fixed = ev.terrain.site?.fixed, now = Math.round(ev.t / dt) * dt;
  const minute = (fixed ? now : ev.t) / 60;
  if (ev.t >= ev.nextReroute) reroute(ev);

  if (ev.sentHome && ev.standing.length) {
    let w = 0, due = null;
    for (let i = 0; i < ev.standing.length; i++) {
      const p = ev.standing[i];
      if (p.go <= ev.t) (due || (due = [])).push(p);
      else ev.standing[w++] = p;
    }
    if (due) {
      ev.standing.length = w;
      rebuildStandingIndex(ev);
      for (const p of due) { const at = p.at; leaveAudience(ev, p); goHome(ev, p, at); ev.people.push(p); }
    }
  }
  // the shower is over: the people under the shelters walk back to where they came from
  if (ev.terrain.rain && ev.standing.length) {
    let w = 0, dry = null;
    for (let i = 0; i < ev.standing.length; i++) {
      const p = ev.standing[i];
      if (p.back <= ev.t) (dry || (dry = [])).push(p);
      else ev.standing[w++] = p;
    }
    if (dry) {
      ev.standing.length = w;
      rebuildStandingIndex(ev);
      for (const p of dry) {
        const at = p.at;
        // The sprint for shelter ends with the shower. Later trips inherit the usual pace.
        if (ev.mix && p.r >= 0) p.v0 /= ev.routes[p.r].flow.rush || 1;
        p.back = undefined; p.gone = false; p.r = -1; p.dest = p.home; p.home = "";
        if (ev.sentHome) goHome(ev, p, at); else setOff(ev, p, at);
        ev.people.push(p);
      }
    }
  }
  if (!ev.sentHome && minute >= ev.lastFlow) sendHome(ev);
  ev.routes.forEach((r, ri) => {
    const f = r.flow;
    if (fixed || f.target) return releaseWave(ev, r, ri, now);
    if (minute < f.t0 || minute >= f.t1) return;
    r.acc += f.rate / 60 * dt;
    while (r.acc >= 1) { r.acc--; spawn(ev, ri); }
  });

  // counters: take the next in line, finish the ones being helped
  countGateMouths(ev);
  for (const [id, q] of ev.queues) {
    if (q.audience) { advanceAudience(ev, q, ev.places.get(id)); continue; }
    if (heldCount(q)) admitHeld(ev, q, id);
    while (q.busy < q.svc.servers && q.list.length) {
      const free = [];
      for (let i = 0; i < q.svc.servers; i++) free.push(i);
      for (const s of ev.serving) if (s.q === id) free.splice(free.indexOf(s.slot), 1);
      // at a gate each scan point takes the front of its own lane
      const i = q.shape.gate ? q.list.findIndex(o => free.includes(o.lane)) : 0;
      if (i < 0 || (q.list[i].entering && (dist(q.list[i].x, q.list[i].y, q.shape.x, q.shape.y) > IN_REACH + q.mouth / 4 || !roomInside(ev, q)))) break;
      // When the approach is full, hold new arrivals at the transport stop.
      if (q.list[i].entering && q.list[i].onward) {
        const check = ev.queues.get(q.list[i].dest);
        if (check.list.length >= check.capacity) break;
      }
      // Do not feed another wave into a ticket line that has reached its source.
      if (q.list[i].entering && !q.list[i].onward) {
        const ticket = ev.queues.get(q.list[i].dest);
        if (ticket?.limit && ev.places.get(q.list[i].dest).checkIn && ticket.list.length >= ticket.limit) break;
      }
      // with a pen the counters call the front of the line, not someone still on the way to it
      if (q.track?.pens.length && !atFront(q, q.list[0])) {
        byRow(q);
        if (!atFront(q, q.list[0])) break;
      }
      const front = q.list[i];
      if (front.onward || ev.places.get(id).checkIn) {
        if (!q.track?.pens.length && dist(front.x, front.y, q.shape.x, q.shape.y) > 5) break;
      }
      const p = q.list.splice(i, 1)[0];
      // a gate without scan points: straight in
      if (!q.svc.time) {
        comeIn(ev, p, id);
        if (q._mouthTick === ev.t) {
          const dx = p.x - q.shape.x, dy = p.y - q.shape.y;
          if (dx * dx + dy * dy < MOUTH2) q._mouthN++;
        }
        continue;
      }
      p.serviceStart = ev.t;
      p.slot = q.shape.gate ? p.lane : free[0];
      [p.tx, p.ty] = counterSpot(ev.places.get(id), q.shape, p.slot, q.svc.servers);
      p.hd = Math.atan2(p.ty - p.y, p.tx - p.x);
      if (q.track) { p.level = 0; p.edge = p.path = p.way = null; }
      p.vx = p.vy = 0; p.until = ev.t + q.svc.time * (0.7 + 0.6 * rollAt(ev, id)());
      q.busy++; p.gone = true; ev.serving.push(p);
    }
    // everyone moves up a place, row by row
    if (q.track) { followTrack(ev, q); continue; }
    const depth = new Array(q.svc.servers).fill(0), inward = Math.atan2(-q.shape.dir[1], -q.shape.dir[0]);
    q.list.forEach((p, k) => {
      if (q.shape.gate) {
        const d = depth[p.lane]++;
        // thousands may wait outside: work out a place only for whoever gets another one
        if (!p.entering) [p.tx, p.ty] = gateSlot(q.shape, p.lane, d, q.svc.servers);
        else if (p.qk !== d + 1) { p.qk = d + 1; [p.tx, p.ty] = waitingSpot(q, p, d); }
        p.hd = inward;
        return;
      }
    });
  }
  // dosing gates: the group that may go sets off, the others move up
  for (const g of ev.doses.values()) {
    g.allow = Math.min(g.group, g.allow + g.rate / 60 * dt);
    if (g.list.length && g.allow >= Math.min(g.group, g.list.length)) {
      // whole rows, so nobody behind them has to change lanes
      const n = Math.floor(g.allow + 1e-6);
      for (const p of g.list.splice(0, n < g.list.length ? n - n % g.lanes : n)) { p.state = "walk"; p.q = ""; p.orderly = false; p.passed = g.n.id; g.allow--; }
    }
    // in rows with room to stand they wait as calmly as outside a gate: only rows that closed up count as a crowd
    const { gap } = doseRows(g, g.list.length);
    g.list.forEach((p, k) => { [p.tx, p.ty] = doseSlot(g, k, gap); p.hd = Math.atan2(g.uy, g.ux); p.orderly = gap >= DOSE_ROW; });
  }
  // the ones being helped walk the last steps to the counter
  for (const p of ev.serving) {
    p.prevX = p.x; p.prevY = p.y;
    const d = dist(p.x, p.y, p.tx, p.ty);
    if (d > 0.05) { const k = Math.min(1, 1.2 * dt / d); p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k; p.stride += k * d; }
  }
  if (ev.serving.some(p => p.until <= ev.t)) {
    const done = ev.serving.filter(p => p.until <= ev.t);
    ev.serving = ev.serving.filter(p => p.until > ev.t);
    for (const p of done) { ev.queues.get(p.q).busy--; p.gone = false; served(ev, p); }
  }

  if (ev.ferries) stepFerries(ev, now);
  walk(ev, ev.people);
  compactGone(ev.people);

  separate(ev);
  if (ev.incidents.length) stepMedics(ev, dt);
  keepOnPaths(ev, ev.people);
  if (!ev.lifeless) stepLife(ev);

  ev.t += dt;
  if (Math.round(ev.t * 10) % 10 === 0) measure(ev);
  const due = ev.actStarts?.get(Math.round(ev.t / dt));
  if (due) recordActStart(ev, due);
  const busy = ev.held > 0 || ev.people.length > 0 || ev.serving.length > 0 || (ev.sentHome && ev.standing.some(p => p.go < Infinity));
  const train = ev.terrain.train;
  if (train) {
    // At departure only people who have reached the station are aboard.
    if (!ev.done && ev.t + 1e-8 >= train.at * 60) { ev.t = train.at * 60; ev.done = true; }
    return;
  }
  if (minute >= ev.lastFlow && !busy) ev.done = true;
  // time is up while people are still on their way: note how many, and where most of them are stuck
  if (busy && minute >= ev.lastFlow + ev.clearance) {
    const cells = new Map();
    let top = 0, at = 0;
    for (const p of [...ev.people, ...ev.serving]) {
      const key = cell2(p.x, p.y), n = (cells.get(key) || 0) + 1;
      cells.set(key, n);
      if (n > top) { top = n; at = key; }
    }
    const stuck = ev.stuck = { n: ev.people.length + ev.serving.length + ev.held, x: cellMid(at)[0], y: cellMid(at)[1], t: ev.t, others: [] };
    // A long queue is spread over many cells. Point to the facility responsible.
    for (const [id, q] of ev.queues) {
      const waiting = q.list.length + heldCount(q);
      if (!waiting || waiting < top) continue;
      top = waiting;
      Object.assign(stuck, { place: id, waiting: top, x: q.shape.x, y: q.shape.y });
    }
    ev.done = true;
  }
}

// Math.hypot(x, y) to the last bit as V8 works it out, at a seventh of the time. The square root of the sum of the
// squares would be simpler, but it rounds differently, and that moves every score.
function hypot(x, y) {
  x = Math.abs(x); y = Math.abs(y);
  const most = x > y ? x : y;
  if (!most) return 0;
  x /= most; y /= most;
  return Math.sqrt(x * x + y * y) * most;
}

// One step for everyone in a list who is on their feet: towards the next point of their way, their spot or their
// place in a queue, at the speed the crowd allows.
function walk(ev, list) {
  const dt = STEP, net = ev.net, tick = Math.round(ev.t / STEP);
  for (const p of list) {
    if (p.gone || p.state === "stand") continue;
    p.prevX = p.x; p.prevY = p.y;
    if (p.down) { p.vx = p.vy = 0; continue; }
    if (p.state === "board" || p.state === "ride" || p.state === "land") { crossWater(ev, p, tick); continue; }
    let tx, ty;
    if (p.state === "walk") {
      const nx = p.edge ? p.path.b : net.nodes.get(p.next);
      if (p.ring) {
        [tx, ty] = p.ring[p.ri];
        if (dist(p.x, p.y, tx, ty) < 1.6 && ++p.ri >= p.ring.length) p.ring = null;
      } else if (!p.edge) {
        tx = nx.x; ty = nx.y;
        if (dist(p.x, p.y, tx, ty) < 2.2) { atNode(ev, p, p.next); continue; }
      } else {
        const gate = ev.doses.get(p.next);
        if (gate && gate.e === p.edge && p.passed !== p.next && !p.extra && heldAt(ev, p, gate)) continue;
        const { a, l, ux: dx, uy: dy, w } = p.path;
        const hw = w / 2, back = nx.plaza ? plazaR(nx) * 0.8 : 0;
        // they steer for their own lane a few metres ahead, not for the far end of the path: after a turn everyone is
        // back in their lane within a few steps, so a stream goes round a corner side by side. Whoever is not on the
        // path yet steers for where it starts.
        const s = (p.x - a.x) * dx + (p.y - a.y) * dy, end = l - back;
        if ((tick + Math.floor(p.c * 1000)) % LOOK === 0) lookAhead(ev, p, s);
        let on = Math.min(end, Math.max(0, s + (p.sure > ev.t ? STEER : AHEAD)));
        const side = laneOf(ev, p);
        // Whoever comes off a plaza beside their path goes to its mouth first. Steering for a point past the grass would
        // slide them along the rim, and two people who slide towards each other there hold each other up for good.
        if (a.plaza && dist(p.x, p.y, a.x, a.y) < plazaR(a) && Math.abs((p.y - a.y) * dx - (p.x - a.x) * dy) > hw) on = Math.min(end, Math.max(s, plazaR(a) * 0.85));
        tx = a.x + dx * on - dy * side; ty = a.y + dy * on + dx * side;
        // a junction is passed once you are on it, wherever on its width
        // at the end of a path into an audience field, a hall or an open food court people fan out to their spot;
        // nobody has to squeeze through the end point itself
        const wide = nx.access || (nx.place && (nx.place.kind === "stage" || nx.place.kind === "hall" || (nx.place.kind === "food" && !nx.place.serve))) ? 2.5 : 1.2;
        const dn = dist(p.x, p.y, nx.x, nx.y), near = nx.plaza ? dn < plazaR(nx) : dn < hw + wide;
        // Join the line at this opening instead of walking to the other side of a full field.
        if (!p.extra && (nx.access || nx.place?.maxDensity)) {
          const line = ev.queues.get(p.dest)?.lines?.get(p.edge.id);
          if (line?.list.length && end - s <= 1.2 + 0.6 * Math.floor(line.list.length / line.shape.columns)) {
            atNode(ev, p, p.next); continue;
          }
        }
        // Join the back of a queue instead of walking past it to the counter first.
        if (!p.extra && joinsLine(ev, p, s)) continue;
        if (near || s > end) { atNode(ev, p, p.next); continue; }
        // Step aside only on quiet stretches, clear of junctions, bridges and tunnels.
        if (p.hangAt < p.stride && p.level === 0 && p.rho < 1 && dn > 8 && s > 8) {
          p.hangAt = Infinity;
          p.hang = ev.t + (p.outing === "merry" ? 15 + ev.L() * 30 : 4 + ev.L() * 8);
        }
        if (p.hang > ev.t) {
          tx = a.x + dx * s - dy * (hw - 0.5); ty = a.y + dy * s + dx * (hw - 0.5);
        }
      }
    } else if (p.state === "settle") {
      tx = p.tx; ty = p.ty;
      // arrived at their spot: from now on they stand there, outside the walking simulation
      if (dist(tx, ty, p.x, p.y) < 0.6) {
        if (p.extra) { extraSettled(ev, p); continue; }
        const kind = ev.places.get(p.at).kind;
        if (ev.sentHome && (kind === "stage" || kind === "hall")) { leaveAudience(ev, p); goHome(ev, p, p.at); continue; }
        if (ev.sentHome) p.go = ev.t + 30 + rollAt(ev, p.at)() * 60;
        // under a shelter until the shower is over
        if (kind === "shelter") p.back = Math.max(ev.t, ev.terrain.rain.t1 * 60) + ev.R() * 40;
        p.hd = facing(ev.places.get(p.at), p); p.state = "stand"; p.gone = true; addStanding(ev, p); continue;
      }
    } else {
      tx = p.tx; ty = p.ty;
      if (p.state === "out" && dist(tx, ty, p.x, p.y) < 1) { p.gone = true; continue; }
      // standing at their place outside a gate, where nobody pushes them
      if (p.entering && !p.wake && p.vx === 0 && p.vy === 0 && Math.abs(p.hd - p.face) < 0.02 && Math.abs(tx - p.x) + Math.abs(ty - p.y) < 0.3) {
        p.hd = p.face;
        if (p.r >= 0) (p.lost || (p.lost = [0, 0, 0, 0]))[0] += dt;
        continue;
      }
    }
    if (ev.pitches.length && p.state !== "queue") [tx, ty] = roundPitch(ev, p, tx, ty);
    // social force: steer towards the target at the speed the crowd ahead allows, pushed by the people around you
    const ex = tx - p.x, ey = ty - p.y, d = hypot(ex, ey) || 1;
    // the crowd around them does not make anyone faster than the crowd ahead allows
    const queue = p.state === "queue";
    let v = queue ? movesUp(ev, p, d) ? p.entering ? Math.min(p.v0, 2 * d) : Math.min(p.path?.dock ? p.v0 : p.qi > p.qk ? 1.1 : 0.8, d) : 0 : p.v0 * pace(p.rho);
    if (p.state === "walk" && p.edge?.kind === "stairs") v *= KINDS.stairs.speed;
    // Ease off for a nearby friend on the same stretch. Never hold up a queue
    // or walk backwards to find a partner separated by a checkpoint.
    const partner = p.partner;
    if (partner && p.state === "walk" && partner.state === "walk" && p.edge && partner.edge === p.edge && p.next === partner.next && p.rho < 1) {
      const gap = ((p.x - partner.x) * ex + (p.y - partner.y) * ey) / d;
      if (gap > 1.5 && gap < 8) v *= Math.max(.65, 1 - (gap - 1.5) * .2);
      else if (gap < -1.5 && gap > -8) v *= 1.1;
    }
    if (tx !== p.x || ty !== p.y) { p.hx = ex / d; p.hy = ey / d; }
    p.vx += ((ex / d * v - p.vx) / TAU + p.ax) * dt; p.vy += ((ey / d * v - p.vy) / TAU + p.ay) * dt;
    // and nobody is pushed back the way they came
    const back = queue ? 0 : Math.min(0, p.vx * p.hx + p.vy * p.hy);
    p.vx -= back * p.hx; p.vy -= back * p.hy;
    if (queue && !v && p.vx * p.vx + p.vy * p.vy < 1e-4) p.vx = p.vy = 0;
    const s = hypot(p.vx, p.vy), top = queue ? p.v0 * 1.3 : v * 1.1;
    if (s > top) { p.vx *= top / s; p.vy *= top / s; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.stride += Math.min(s, top) * dt;
    turnBody(p, queue);
    // where the time goes that someone loses against walking freely, for the ticket (LOST_AT)
    if (p.r >= 0) {
      const lost = p.state === "queue" ? dt : dt * Math.max(0, 1 - s / p.v0);
      if (lost > 0) (p.lost || (p.lost = [0, 0, 0, 0]))[p.state === "queue" ? 0 : inField(ev, p.x, p.y) ? 2 : p.square ? 1 : 3] += lost;
    }
  }
}

// The body follows the feet, at the speed a body turns: where they go, and the slower they go the more where they want
// to go, or in a queue the way it faces (p.hd). So nobody spins or trembles when the crowd moves them about.
function turnBody(p, queue) {
  const x = p.vx + 0.35 * (queue ? Math.cos(p.hd) : p.hx), y = p.vy + 0.35 * (queue ? Math.sin(p.hd) : p.hy);
  let turn = Math.atan2(y, x) - p.face;
  if (turn > Math.PI) turn -= 2 * Math.PI; else if (turn < -Math.PI) turn += 2 * Math.PI;
  const most = TURN * STEP, ease = 0.1 + 0.4 * Math.min(1, Math.abs(p.vx) + Math.abs(p.vy));
  let hd = p.face + Math.max(-most, Math.min(most, turn * ease));
  if (hd > Math.PI) hd -= 2 * Math.PI; else if (hd < -Math.PI) hd += 2 * Math.PI;
  p.hd = p.face = hd;
}

// Whether someone in a queue is on their way to the place they now have in it. A queue closes up from the front: each
// notices the gap a moment after the one before them, and then walks until it is closed.
function movesUp(ev, p, d) {
  if (p.qi > p.qk) return true;
  if (d < 0.08) p.wake = 0;
  else if (!p.wake && d > 0.3) {
    const shape = ev.queues.get(p.q)?.shape;
    p.wake = ev.t + 0.1 + 0.5 * (p.c * 31 % 1) + (shape ? Math.min(3, 0.12 * dist(p.x, p.y, shape.x, shape.y)) : 0);
  }
  return p.wake > 0 && ev.t >= p.wake;
}

// Once in a while everyone on a path looks where they are going, s metres along it. When a stream comes towards them
// they keep to the right (laneOf). Whoever has someone slower or someone coming towards them in their own column, and
// room beside it, picks the clearest column close by, keeps to it for a while and takes it along to the next path.
// Friends walk next to each other while there is room.
function lookAhead(ev, p, s) {
  const { a, ux, uy, w, l, lanes, rows, nc, cw, mine, theirs } = p.path, at = Math.floor(s);
  if (s < 0 || at >= rows) return;
  const fromA = p.node === p.edge.a, divided = p.edge.divided, deep = Math.min(2 * SEE, rows - 1 - at);
  let coming = 0;
  if (!divided) {
    const other = lanes[fromA ? 1 : 0], from = fromA ? at : Math.max(0, Math.floor(l - s));
    for (let i = 1; i <= deep; i++) coming += other[fromA ? from + i : from - i] || 0;
    if (coming > MET * w * 2 * SEE) p.meet = ev.t + 4;
  }
  if (p.rho > 1.2 || p.sure > ev.t) return;
  const lat = (p.y - a.y) * ux - (p.x - a.x) * uy, hw = w / 2, partner = p.partner;
  if (partner && partner.edge === p.edge && partner.next === p.next && partner.state === "walk" && p.rho < 0.8) {
    const along = (partner.x - p.x) * ux + (partner.y - p.y) * uy, off = (partner.y - a.y) * ux - (partner.x - a.x) * uy - lat, apart = Math.abs(off);
    if (Math.abs(along) < 8 && (apart > 0.9 || apart < 0.5)) takeLane(ev, p, lat + off / 2 - (off < 0 ? -0.35 : 0.35));
  }
  const { n, v } = ev.columns, own = divided ? Math.ceil((ownSide(p) + hw) / cw) : 0;
  const now = Math.max(own, Math.min(nc - 1, Math.floor((lat + hw) / cw)));
  // how much is in the way in a column: the ones close by weigh most
  const inWay = c => {
    let sum = 0;
    for (let i = 1, k = mine + (at + 1) * nc + c; i <= deep && i <= SEE; i++, k += nc) if (n[k]) sum += (1.2 - i / SEE) * (Math.max(0, n[k] - v[k] / p.v0) + 0.15 * n[k]);
    if (coming) for (let i = 1, k = theirs + (rows - 2 - at) * nc + nc - 1 - c; i <= deep; i++, k -= nc) if (n[k]) sum += (1.2 - i / (2 * SEE)) * 1.5 * n[k];
    return sum;
  };
  const here = inWay(now);
  if (here < 0.35) return;
  let best = now, least = here - 0.3;
  for (let c = Math.max(own, now - 2); c <= now + 2 && c < nc; c++) {
    if (c === now) continue;
    // on the right when both sides are as good
    const cost = inWay(c) + 0.12 * Math.abs(c - now) + (c < now ? 0.05 : 0);
    if (cost < least) { least = cost; best = c; }
  }
  if (best !== now) { takeLane(ev, p, (best + 0.35 + 0.3 * (p.c * 17 % 1)) * cw - hw); p.sure = ev.t + STICK; }
}
// Make the lane of p (see laneOf) the one that lies lat metres right of the middle of their path.
function takeLane(ev, p, lat) {
  const own = ownSide(p), f = (lat - own) / (KINDS[p.edge.kind].w / 2 - own);
  p.f = Math.max(-0.9, Math.min(0.9, p.edge.divided || p.meet > ev.t ? (f - 0.55) * 3 : f));
}

// Nobody walks over the island of a plaza, and everybody stays on the surface of their path.
function keepOnPaths(ev, list) {
  const net = ev.net;
  for (const p of list) {
    if (p.state !== "walk") continue;
    const a = p.edge ? p.path.a : net.nodes.get(p.node), b = p.edge ? p.path.b : net.nodes.get(p.next);
    for (let i = 0; i < 2; i++) {
      const n = i ? b : a;
      if (!n || !n.plaza) continue;
      const d = dist(p.x, p.y, n.x, n.y);
      if (d < islandR(n) + 0.3) { const k = (islandR(n) + 0.3) / (d || 1e-3); p.x = n.x + (p.x - n.x) * k; p.y = n.y + (p.y - n.y) * k; }
      // and nobody is pushed off it onto the grass: off the plaza you stay on the path you take
      else if (d > plazaR(n) - 0.3 && d < plazaR(n) + 8 && !onPath(net, p)) { const k = (plazaR(n) - 0.3) / d; p.x = n.x + (p.x - n.x) * k; p.y = n.y + (p.y - n.y) * k; }
    }
    // Stay on the path surface, on your own side of a divider.
    // A plaza lies on the ground: whoever walks onto it off a bridge or out of a tunnel is on the ground from there.
    if (!p.edge || p.ring || p.aside > ev.t) { if (p.ring) p.level = 0; continue; }
    if ((a.plaza && dist(p.x, p.y, a.x, a.y) < plazaR(a)) || (b.plaza && dist(p.x, p.y, b.x, b.y) < plazaR(b))) { p.level = 0; continue; }
    const { dx, dy, l2, uy, ux, w } = p.path;
    const t = l2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2 : 0;
    const { span, inset, l } = p.path;
    p.level = span && t * l > inset && t * l < inset + span.l ? KINDS[p.edge.kind].level : 0;
    if (t <= 0 || t >= 1) { keepOnJunction(ev, p, t <= 0 ? a : b); continue; }
    const nx = -uy, ny = ux, hw = w / 2 - MARGIN;
    const s = (p.x - (a.x + t * dx)) * nx + (p.y - (a.y + t * dy)) * ny, lo = p.edge.divided ? MARGIN + ownSide(p) : -hw, c = Math.max(lo, Math.min(hw, s));
    if (c === s) continue;
    // the edge holds whoever was on the path; whoever was still beside it (just after a turn, or inside a gate) comes
    // onto it as they walk: nobody is set down on it in one go
    const was = (p.prevX - a.x) * nx + (p.prevY - a.y) * ny, beside = Math.max(0, lo - was, was - hw);
    const step = Math.sign(c - s) * Math.max(0, Math.abs(c - s) - stillBeside(p, beside));
    p.x += nx * step; p.y += ny * step;
    // and the edge stops them: whoever is pressed against it keeps walking along it
    const out = p.vx * nx + p.vy * ny;
    if (out * (c - s) < 0) { p.vx -= out * nx; p.vy -= out * ny; }
  }
}

// ---------- Life in the park ----------
// Late arrivals, groups of friends and people taking a break are extras: they feel the crowd,
// but the crowd does not feel them, they are counted nowhere and they draw from a random stream of their own (ev.L).
// An evening goes and scores exactly the same with them as without, so an evening computed to its end at once drops
// them (ev.lifeless): they take up to half of the time there.
function stepLife(ev) {
  const minute = ev.t / 60, L = ev.L, gate = id => ev.places.has(id) && ev.places.get(id).kind === "gate";
  if (!ev.sentHome) {
    ev.routes.forEach(r => {
      const f = r.flow, since = minute - f.t1;
      if (since < 0 || since >= LATE_FOR || f.rush || !gate(f.from) || !ev.places.has(f.to) || gate(f.to)) return;
      r.late += f.rate * LATE_SHARE * (1 - since / LATE_FOR) / 60 * STEP;
      for (; r.late >= 1; r.late--) {
        const from = ev.places.get(f.from), p = extra(ev, ...roadEnd(from, from.x, from.y));
        const pace = L();
        if (pace < DAWDLERS) p.v0 *= DAWDLE;
        else if (pace > 0.72) { p.outing = "late"; p.v0 *= 1.32; }
        else if (pace < 0.5) { p.outing = "directions"; p.hangAt = 12 + L() * 32; }
        p.dest = f.to; setOff(ev, p, f.from);
      }
    });
    // once a second: who of each audience goes for a walk
    if (Math.round(ev.t * 10) % 10 === 0) for (const place of ev.places.values()) {
      if (place.kind !== "stage" && place.kind !== "hall") continue;
      const mine = ev.standingByPlace.get(place.id);
      if (!mine || !mine.length) continue;
      // not when most of the audience is about to move on
      if (ev.routes.some(r => r.flow.from === place.id && minute > r.flow.t0 - STAY_PUT && minute < r.flow.t1 && r.flow.rate * (r.flow.t1 - r.flow.t0) > mine.length / 3)) continue;
      const acc = (ev.restless.get(place.id) || 0) + mine.length * RESTLESS / 60;
      ev.restless.set(place.id, acc % 1);
      for (let k = Math.floor(acc); k > 0; k--) stroll(ev, place, mine[Math.floor(L() * mine.length)]);
    }
  }
  // whoever has stood long enough moves on: back from a walk, or home
  for (const p of ev.extras) {
    if (p.state !== "stand" || p.go > ev.t) continue;
    const at = p.at, out = ev.access.get(at);
    if (p.home) {
      p.dest = p.home;
      if (ev.places.get(at).look === "beer" && !p.friend && L() < TIPSY) {
        p.outing = "merry"; p.hangAt = p.stride + 10 + L() * 50;
      } else if (p.outing === "snack") p.v0 *= 1.2;
    }
    else {
      const home = ev.terrain.site?.fixed ? departureGates(ev.terrain, at)
        : ev.routes.map(r => r.flow.to).filter((to, i) => ev.routes[i].flow.from === at && gate(to));
      p.dest = pickDest(ev, home.length ? home : destPlaces(ev, "@exit"), out, p);
    }
    p.at = ""; setOff(ev, p, at);
  }
  // Friends slow down for one another, then regroup at the destination even if their paths diverge.
  for (const p of ev.extras) if (p.friend && p.state === "walk") {
    const q = p.friend, gap = dist(p.x, p.y, q.x, q.y);
    const ahead = !q.gone && q.state === "walk" && (p.x - q.x) * p.vx + (p.y - q.y) * p.vy > 0;
    p.waitingForFriend = ahead && gap > 2;
    p.v0 = p.waitingForFriend ? 0.65 : p.socialPace;
  }
  walk(ev, ev.extras);
  compactGone(ev.extras);
  keepOnPaths(ev, ev.extras);
}

// Nobody appears or vanishes on the site itself. The point on the road outside a gate, straight out from (x, y) and
// GATE_ROAD metres and a little more past the edge of the site, where people come into sight and go out of it.
const GATE_ROAD = 10;
function roadEnd(gate, x, y, more = 0) {
  const [ux, uy] = gateOut(gate), d = Math.min(gate.x, W - gate.x, gate.y, H - gate.y) + GATE_ROAD + more - (x - gate.x) * ux - (y - gate.y) * uy;
  return [x + ux * d, y + uy * d];
}
// Out through a gate: they walk on under the arch and down the road, as an extra, not all equally far.
function walkOut(ev, p, gate) {
  p.state = "out"; p.edge = null; p.level = 0; [p.tx, p.ty] = roadEnd(gate, p.x, p.y, p.c * 8);
}

function extra(ev, x, y) {
  const p = newPerson(ev, -1, x, y, ev.L);
  p.extra = true;
  ev.extras.push(p);
  return p;
}

// Some visitors explore another venue even when a food stall is closer.
function stroll(ev, from, like) {
  const { tables } = routesFor(ev, like), out = ev.access.get(from.id), back = tables.get(from.id).habit;
  const near = [...ev.places.values()].filter(q => q !== from && (q.kind === "food" || q.kind === "stage" || q.kind === "hall")
    && out.some(n => reachCost(tables.get(q.id).habit, n) < STROLL_MAX) && ev.access.get(q.id).some(n => reachCost(back, n) < STROLL_MAX));
  if (!near.length) return;
  const food = near.filter(q => q.kind === "food"), venues = near.filter(q => q.kind !== "food");
  const to = venues.length && (!food.length || ev.L() < 0.32) ? venues : food;
  const p = extra(ev, like.x, like.y);
  p.c = like.c; p.stepFree = like.stepFree; p.home = from.id; p.spot = [like.x, like.y]; p.dest = to[Math.floor(ev.L() * to.length)].id;
  p.outing = to === venues ? "explore" : "snack";
  if (ev.L() < 0.28) {
    const q = extra(ev, like.x + 0.45, like.y);
    p.friend = q; q.friend = p;
    q.stepFree = p.stepFree; q.dest = p.dest; q.home = p.home; q.spot = [q.x, q.y];
    q.socialPace = p.socialPace = Math.min(p.v0, q.v0);
    q.outing = p.outing = "friends";
    setOff(ev, q, from.id);
  } else if (p.outing === "explore") {
    p.v0 *= 0.85; p.hangAt = 15 + ev.L() * 30;
  }
  setOff(ev, p, from.id);
}

// An extra at the place they were heading for: out through a gate, or on to a spot there.
function extraReach(ev, p) {
  const place = ev.places.get(p.dest);
  if (place.kind === "gate") { walkOut(ev, p, place); return; }
  [p.tx, p.ty] = p.dest === p.home ? p.spot : place.look === "stall" ? stallSpot(ev, place) : spotIn(place, ev.L);
  p.state = "settle"; p.at = place.id; p.edge = null;
}

// At their spot: back from a walk they are one of the audience again; anywhere else they stand about, a walker for a
// moment, a latecomer until the audience there goes home.
function extraSettled(ev, p) {
  if (p.at === p.home) { p.gone = true; return; }
  p.state = "stand"; p.vx = p.vy = 0; p.hd = facing(ev.places.get(p.at), p);
  if (p.home) {
    p.go = ev.t + (p.outing === "explore" ? 35 + ev.L() * 50 : 10 + ev.L() * 25);
    if (p.friend && !p.friend.gone) {
      if (p.friend.state === "stand" && p.friend.at === p.at) p.friend.go = p.go;
      else if (p.friend.dest === p.at) p.go = ev.t + 60;
    }
    return;
  }
  const out = ev.routes.map(r => r.flow).filter(f => f.from === p.at && ev.places.has(f.to) && ev.places.get(f.to).kind === "gate");
  const f = out[Math.floor(ev.L() * out.length)];
  p.go = Math.max(ev.t + 5, f ? (f.t0 + ev.L() * (f.t1 - f.t0)) * 60 : ev.lastFlow * 60 + ev.L() * 90);
}

// How far someone who was so many metres beside the ground they walk on may still be beside it after this step.
const stillBeside = (p, was) => was && Math.max(0, was - EASE_MIN - EASE * hypot(p.x - p.prevX, p.y - p.prevY));

// Past the end of your path, at a junction or in a gate: stay on one of the paths that meet there, or between the
// sides of the gate, so a crowd on a junction backs up along the paths instead of spreading over the grass.
function keepOnJunction(ev, p, n) {
  if (p.edge && p.node === n.id && (n.access || n.place?.field)) {
    // out of a field the crowd narrows towards the opening: by half a metre on each side for every metre they walk
    const { ux, uy, w } = p.path, off = (x, y) => Math.max(0, Math.abs((y - n.y) * ux - (x - n.x) * uy) - w / 2 + MARGIN - 0.5 * Math.max(0, (n.x - x) * ux + (n.y - y) * uy));
    const now = off(p.x, p.y), back = (n.x - p.x) * ux + (n.y - p.y) * uy;
    if (!now || back > 6) return;
    const step = Math.max(0, now - stillBeside(p, off(p.prevX, p.prevY))) * Math.sign((p.y - n.y) * ux - (p.x - n.x) * uy);
    p.x += uy * step; p.y -= ux * step;
    return;
  }
  const gate = n.place && n.place.kind === "gate" && ev.queues.get(n.id);
  if (n.plaza || n.access || (n.place && !gate)) return;
  const here = besideJunction(ev, p.x, p.y, n, gate);
  if (!here.d || here.d > 6) return;
  const step = here.d - stillBeside(p, besideJunction(ev, p.prevX, p.prevY, n, gate).d);
  if (step > 0) { p.x += here.x * step; p.y += here.y * step; }
}
// How far (x, y) is beside the ground of junction or gate n, and the way back to it.
function besideJunction(ev, x, y, n, gate) {
  const best = { d: Infinity, x: 0, y: 0 };
  for (const o of ev.adj.get(n.id) || []) {
    if (o.e.kind === "service") continue;
    const v = ev.net.nodes.get(o.v), q = projectOnSegment(x, y, n.x, n.y, v.x, v.y), d = q.d - (KINDS[o.e.kind].w / 2 - MARGIN);
    if (d <= 0) { best.d = 0; return best; }
    if (d < best.d) { best.d = d; best.x = (q.x - x) / q.d; best.y = (q.y - y) / q.d; }
  }
  if (gate) {
    const { dir, side } = gate.shape, along = (x - n.x) * dir[0] + (y - n.y) * dir[1], off = (x - n.x) * side[0] + (y - n.y) * side[1];
    const d = Math.abs(off) - gate.svc.servers * LANE / 2 * funnel(gate.shape, along) + MARGIN;
    if (along >= 0 && d < best.d) { best.d = Math.max(0, d); best.x = -Math.sign(off) * side[0]; best.y = -Math.sign(off) * side[1]; }
  }
  return best;
}

// The people around you: they push you away, from all sides alike, so a crowd that cannot go on presses together; and
// you step to the right for someone coming towards you. People going another way (oncoming or crossing: by where they are heading, not by
// how they happen to move) make you step aside but never push you back: streams slow each other down (densityAhead)
// and pass through each other, they do not lock. People behind a divider or on another level do not count.
// A 1 m grid as linked lists in typed arrays keeps this fast.
// The push between two people by distance, in steps of 1 cm up to NEAR; beyond that it is too small to matter.
const NEAR = 1.2;

// How much of every 1 m cell is ground to walk on, per level (ground, bridges, tunnels): the paths, the plazas
// round their island, and the fields, halls and courts. Nine sample points a cell.
function pavedGrid(net, places, queues) {
  const size = GW * GH, bits = new Uint16Array(3 * size), paved = new Float32Array(3 * size);
  const mark = (level, x0, y0, x1, y1, inside) => {
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(GH - 1, Math.floor(y1)); y++) for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(GW - 1, Math.floor(x1)); x++)
      for (let k = 0; k < 9; k++) if (inside(x + (k % 3 + 0.5) / 3, y + (Math.floor(k / 3) + 0.5) / 3)) bits[level * size + y * GW + x] |= 1 << k;
  };
  for (const e of net.edges.values()) {
    if (e.kind === "service") continue;
    const [a, b] = edgeEnds(net, e), r = KINDS[e.kind].w / 2;
    if (e.kind === "ferry") {
      const { ux, uy } = ferryLine(a, b);
      for (const [n, k] of [[a, 1], [b, -1]]) {
        const d = FERRY.pier + r;
        mark(0, n.x - d, n.y - d, n.x + d, n.y + d, (x, y) => {
          const s = ((x - n.x) * ux + (y - n.y) * uy) * k;
          return s >= 0 && s <= FERRY.pier && Math.abs((x - n.x) * uy - (y - n.y) * ux) < r;
        });
      }
      continue;
    }
    mark(KINDS[e.kind].level || 0, Math.min(a.x, b.x) - r, Math.min(a.y, b.y) - r, Math.max(a.x, b.x) + r, Math.max(a.y, b.y) + r, (x, y) => projectOnSegment(x, y, a.x, a.y, b.x, b.y).d <= r);
  }
  for (const n of net.nodes.values()) if (n.plaza) mark(0, n.x - plazaR(n), n.y - plazaR(n), n.x + plazaR(n), n.y + plazaR(n), (x, y) => { const d = dist(x, y, n.x, n.y); return d <= plazaR(n) && d >= islandR(n); });
  for (const p of places.values()) { const r = groundOf(p); if (r) mark(0, r.x0, r.y0, r.x1, r.y1, (x, y) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1); }
  // the entrance people come in by, from the edge of the site to the gate
  for (const { mouth, svc, shape: { x, y, dir } } of queues.values()) if (mouth && !svc.time) {
    const r = mouth / 2, m = Math.min(x, W - x, y, H - y), ex = x + dir[0] * m, ey = y + dir[1] * m, ox = dir[0] ? 0 : r, oy = dir[1] ? 0 : r;
    mark(0, Math.min(x, ex) - ox, Math.min(y, ey) - oy, Math.max(x, ex) + ox, Math.max(y, ey) + oy, (u, v) => u >= Math.min(x, ex) - ox && u <= Math.max(x, ex) + ox && v >= Math.min(y, ey) - oy && v <= Math.max(y, ey) + oy);
  }
  for (let k = 0; k < bits.length; k++) for (let b = bits[k]; b; b &= b - 1) paved[k] += 1 / 9;
  return paved;
}

// How busy it is for someone, in people per m² of the ground ahead of them. On a path: the people on the 3 m of it
// from just behind them onwards, over its whole width, so what a path carries goes with its width. Where two streams
// meet head-on there, everyone who has to squeeze past someone counts MEETING more: the smaller stream sets how many
// that are, so both streams slow down alike and neither can lock the other in. On a divided path only the people on
// their own side count, on their own part of the width. Where paths meet or end: everyone on the square of that point,
// so streams that cross there share its ground. On a plaza or a field: the people in the 3 x 3 m ahead of them.
// Someone standing in a queue counts STILL times.
const MEETING = 1.2, STILL = 1.5;
function densityAhead(ev, p) {
  const own = p.extra ? 0 : 1;
  let rho = -1, open = !!p.ring;
  if (p.state === "walk" && p.edge && !p.ring) {
    const { a, b, l, dx, dy, w, squares, lanes } = p.path, s = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l;
    const fromA = p.node === p.edge.a, divided = p.edge.divided;
    if (s >= 0 && s <= l) {
      // the pieces from half a metre behind them to 2.5 m ahead, counted from end a of the path
      const mine = lanes[fromA ? 0 : 1], theirs = lanes[fromA ? 1 : 0], at = Math.min(mine.length - 1, Math.floor(fromA ? s : l - s));
      const lo = Math.max(0, fromA ? s - 0.5 : l - s - 2.5), hi = Math.min(l, fromA ? s + 2.5 : l - s + 0.5);
      let same = 0, other = 0;
      for (let i = Math.floor(lo); i < hi && i < mine.length; i++) {
        const part = Math.min(i + 1, hi) - Math.max(i, lo);
        same += part * mine[i]; other += part * theirs[i];
        if (i === at) same -= part * own;
      }
      rho = (divided ? same : same + other + MEETING * Math.min(same + 1, other)) / ((hi - lo) * (divided ? w / 2 - ownSide(p) : w));
    }
    for (let j = 0; j < 2; j++) {
      const n = j ? b : a;
      if (n.plaza) { open = open || dist(p.x, p.y, n.x, n.y) < plazaR(n) + 3; continue; }
      const sq = squares[j];
      if (sq && dist(p.x, p.y, n.x, n.y) < sq.r) rho = Math.max(rho, (sq.n - own) / sq.area);
    }
  }
  // the 3 x 3 m ahead; a cell that lies partly in it counts for that part
  const [N, Q] = ev.crowd, base = p.level * GW * GH, x0 = p.x + p.hx - 1.5, y0 = p.y + p.hy - 1.5, px = Math.floor(p.x), py = Math.floor(p.y);
  // A 3 m box touches at most four 4 m blocks. On a path only waiting people
  // can add to the lane density. A mark on another level just causes an extra check.
  if (rho >= 0 && !open) {
    const x = Math.max(0, Math.floor(x0 / 4)), xx = Math.floor((x0 + 3) / 4);
    const y = Math.max(0, Math.floor(y0 / 4)) * ev.blockWidth, yy = Math.floor((y0 + 3) / 4) * ev.blockWidth;
    const q = ev.waiting;
    if (!(q[y + x] || q[y + xx] || q[yy + x] || q[yy + xx])) return rho;
  }
  let n = 0, still = 0, area = 0;
  const { paved } = ev, x1 = x0 + 3, y1 = y0 + 3, left = Math.max(0, Math.floor(x0)), right = Math.min(GW - 1, Math.floor(x1)), low = Math.min(GH - 1, Math.floor(y1));
  for (let y = Math.max(0, Math.floor(y0)); y <= low; y++) {
    const deep = Math.min(y + 1, y1) - Math.max(y, y0);
    for (let x = left; x <= right; x++) {
      const k = base + y * GW + x, part = (Math.min(x + 1, x1) - Math.max(x, x0)) * deep;
      area += part * paved[k]; n += part * N[k]; still += part * Q[k];
      // not themselves
      if (x === px && y === py) { if (p.state === "queue" || p.down) still -= part * own; else n -= part * own; }
    }
  }
  area = Math.max(3, area);
  if (rho < 0 || open) rho = Math.max(rho, n / area);
  return Math.max(0, rho) + STILL * Math.max(0, still) / area;
}
const PUSH_AT = Float64Array.from({ length: 121 }, (_, k) => PUSH * Math.exp((BODY - k / 100) / REACH));
const NEAR2 = NEAR * NEAR;
// Above 8 simulated agents per 1x1 m cell (16 p/m² displayed, double the danger threshold),
// subsample neighbors per cell and scale force to prevent O(k²) blowup in extreme crushes.
const CELL_PAIR_CAP = 8;

function separate(ev) {
  const people = ev.people, n = people.length, head = ev.head, cellCount = ev.cellCount;
  if (ev.next.length < n) { ev.next = new Int32Array(n * 2); ev.cell = new Int32Array(n * 2); }
  const next = ev.next, cell = ev.cell, [N, Q] = ev.crowd;
  const gw = GW, gh = GH, gridSize = gw * gh;
  ev.waiting.fill(0);
  const laneList = ev.laneList, squareList = ev.squareList;
  for (let i = 0; i < laneList.length; i++) { laneList[i][0].fill(0); laneList[i][1].fill(0); }
  for (let i = 0; i < squareList.length; i++) squareList[i].n = 0;
  const { n: inColumn, v: speeds } = ev.columns;
  inColumn.fill(0); speeds.fill(0);
  for (let i = 0; i < n; i++) {
    const p = people[i], px = p.x, py = p.y;
    p.ax = 0; p.ay = 0; p.square = false;
    // whoever waits in line outside the terrain is in nobody's way
    if (p.state === "ride" || p.state === "board" || p.state === "land" || px < 0 || py < 0 || px >= gw || py >= gh) { cell[i] = -1; continue; }
    const c = (py | 0) * gw + (px | 0);
    cell[i] = c; next[i] = head[c]; head[c] = i; cellCount[c]++;
    const k = p.level * gridSize + c;
    if (p.state === "queue" || p.down) { Q[k]++; ev.waiting[(py >> 2) * ev.blockWidth + (px >> 2)] = 1; } else N[k]++;
    if (p.state !== "walk" || !p.edge || p.ring) continue;
    const { a, b, l, dx, dy, ux, uy, w, squares, lanes, rows, nc, cw, mine } = p.path, s = ((px - a.x) * dx + (py - a.y) * dy) / l;
    // whoever is still on their way to the path, further than a metre beside it, is not part of the crowd on it
    const lat = (py - a.y) * ux - (px - a.x) * uy;
    if (s >= 0 && s <= l && Math.abs(lat) <= w / 2 + 1) {
      const lane = lanes[p.node === p.edge.a ? 0 : 1]; lane[Math.min(lane.length - 1, Math.floor(p.node === p.edge.a ? s : l - s))]++;
      const column = Math.floor((lat + w / 2) / cw), k = mine + Math.min(rows - 1, Math.floor(s)) * nc + (column < 0 ? 0 : column < nc ? column : nc - 1);
      inColumn[k]++; speeds[k] += p.vx * ux + p.vy * uy;
    }
    const sq0 = squares[0];
    if (sq0) { const sx = px - a.x, sy = py - a.y; if (sx * sx + sy * sy < sq0.r2) { sq0.n++; p.square = true; } }
    const sq1 = squares[1];
    if (sq1) { const sx = px - b.x, sy = py - b.y; if (sx * sx + sy * sy < sq1.r2) { sq1.n++; p.square = true; } }
  }
  // every pair once: the own cell, and the neighbouring cells to the right and below
  for (let i = 0; i < n; i++) {
    const ci = cell[i];
    if (ci < 0) continue;
    const p = people[i], gx = ci % gw, gy = (ci - gx) / gw;
    const ownCnt = cellCount[ci];
    if (ownCnt <= CELL_PAIR_CAP) {
      for (let j = next[i]; j >= 0; j = next[j]) pair(ev, p, people[j], 1);
    } else {
      const step = Math.ceil(ownCnt / CELL_PAIR_CAP);
      let j = next[i];
      for (let skip = i % step; skip > 0 && j >= 0; skip--) j = next[j];
      while (j >= 0) {
        pair(ev, p, people[j], step);
        for (let s = step; s > 0 && j >= 0; s--) j = next[j];
      }
    }
    for (let k = 0; k < 4; k++) {
      const ox = k === 0 ? 1 : k - 2, oy = k === 0 ? 0 : 1, cx = gx + ox, cy = gy + oy;
      if (cx < 0 || cx >= gw || cy >= gh) continue;
      const nc = cy * gw + cx, nCnt = cellCount[nc];
      if (!nCnt) continue;
      if (nCnt <= CELL_PAIR_CAP) {
        for (let j = head[nc]; j >= 0; j = next[j]) pair(ev, p, people[j], 1);
      } else {
        const step = Math.ceil(nCnt / CELL_PAIR_CAP);
        let j = head[nc];
        for (let skip = i % step; skip > 0 && j >= 0; skip--) j = next[j];
        while (j >= 0) {
          pair(ev, p, people[j], step);
          for (let s = step; s > 0 && j >= 0; s--) j = next[j];
        }
      }
    }
  }
  // the extras (see stepLife) feel the people around them and make way; nobody feels them
  for (let ei = 0; ei < ev.extras.length; ei++) {
    const g = ev.extras[ei];
    g.ax = 0; g.ay = 0;
    if (g.state === "stand") continue;
    const c = cellOf(g.x, g.y), gx = c % gw, gy = (c - gx) / gw;
    const y0 = gy > 0 ? gy - 1 : 0, y1 = gy + 1 < gh ? gy + 1 : gh - 1;
    const x0 = gx > 0 ? gx - 1 : 0, x1 = gx + 1 < gw ? gx + 1 : gw - 1;
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const nc = cy * gw + cx, nCnt = cellCount[nc];
      if (!nCnt) continue;
      const step = nCnt <= CELL_PAIR_CAP ? 1 : Math.ceil(nCnt / CELL_PAIR_CAP);
      let j = head[nc];
      while (j >= 0) {
        const q = people[j], dx = q.x - g.x, dy = q.y - g.y, d2 = dx * dx + dy * dy;
        if (q.level === g.level && d2 <= NEAR2) {
          const d = Math.sqrt(d2) || 1e-3;
          feel(ev, g, q, dx, dy, d, sameWay(g, q), step);
          if (d < 0.3 && d > 1e-3) { g.x -= dx * (0.3 - d) / d; g.y -= dy * (0.3 - d) / d; }
        }
        for (let s = step; s > 0 && j >= 0; s--) j = next[j];
      }
    }
    g.rho = densityAhead(ev, g);
  }
  // only walkers use it: whoever stands far back in the line outside a gate can do without
  for (let i = 0; i < n; i++) { const p = people[i]; if (!p.entering || p.qk < 13) p.rho = densityAhead(ev, p); }
  for (let i = 0; i < n; i++) {
    const ci = cell[i];
    if (ci < 0) continue;
    head[ci] = -1; cellCount[ci] = 0;
    const k = people[i].level * gridSize + ci; N[k] = Q[k] = 0;
  }
}

// How much two people are heading the same way: 1 the same, -1 towards each other.
const sameWay = (p, q) => (p.hx || p.hy) && (q.hx || q.hy) ? p.hx * q.hx + p.hy * q.hy : 1;

// Whether someone stands in line: whoever is still walking up to their place in it makes way for others like everyone else.
const inLine = p => p.state === "queue" && p.qi <= p.qk;

function pair(ev, p, q, scale = 1) {
  if (q.level !== p.level) return;
  const lined = p.state === "queue" && q.state === "queue", pStands = lined && inLine(p), qStands = lined && inLine(q);
  if (pStands && qStands) return;
  const dx = q.x - p.x, dy = q.y - p.y, d2 = dx * dx + dy * dy;
  if (d2 > NEAR2) return;
  const d = Math.sqrt(d2) || 1e-3, align = sameWay(p, q);
  if (!pStands) feel(ev, p, q, dx, dy, d, align, scale);
  if (!qStands) feel(ev, q, p, -dx, -dy, d, align, scale);
  // nobody stands in someone going the same way; whoever goes another way slips past
  if (d < 0.3 && d > 1e-3 && align >= 0.1) { const push = (0.3 - d) / d * 0.5; if (!p.entering && !pStands) { p.x -= dx * push; p.y -= dy * push; } if (!q.entering && !qStands) { q.x += dx * push; q.y += dy * push; } }
}

// What p feels of q at (dx, dy) from them.
function feel(ev, p, q, dx, dy, d, align, scale = 1) {
  if (p.entering) return;   // whoever waits outside a gate holds their place in line
  if (p.edge && p.edge.divided && p.edge === q.edge && align < -0.3) return;
  const ahead = (dx * p.hx + dy * p.hy) / d, other = align < 0.1;
  const force = PUSH_AT[(d * 100 + 0.5) | 0] * scale;
  let fx = -dx / d * force, fy = -dy / d * force;
  if (other) { const back = Math.min(0, fx * p.hx + fy * p.hy); fx -= back * p.hx; fy -= back * p.hy; }
  p.ax += fx; p.ay += fy;
  if (ahead > 0.5 && align < -0.3) { const w = (NEAR - d) / NEAR; p.ax -= p.hy * w * 1.5; p.ay += p.hx * w * 1.5; p.meet = ev.t + 4; }
}

// Once a second: where is it dangerously busy, and for how long. Everyone on their feet counts: walking, queueing or
// making their way to a spot; only whoever waits outside a gate to be let in, or in rows with room at a dosing gate,
// does not: they stand calmly in their lanes.
// A dangerous second adds one to a spot's clock, a calmer second takes three off, so a crowd that only breathes for a
// moment does not start from zero. ev.cellPeak keeps the fullest each 2 m cell got and when, for the card of a path,
// and ev.cells how many stand in each cell now, for the list of the busiest spots.
function measure(ev) {
  const cells = new Map(), hot = new Map(), DRAIN = 3, fresh = [];
  const queues = new Map();
  for (const p of ev.people) {
    if (p.state === "stand" || p.entering || p.orderly || p.state === "ride" || p.state === "board") continue;
    const key = cell2(p.x, p.y) + p.level * 500000;
    cells.set(key, (cells.get(key) || 0) + 1);
    // a counter or gate queue; the people a dosing gate holds wait there on purpose
    if (p.state === "queue" && ev.places.has(p.q)) queues.set(key, p.q);
  }
  // A slow walker sharing a cell with another destination's queue is an
  // observation. The queue need not be the only cause of the slowdown.
  if (queues.size) {
    const groups = new Map();
    for (const p of ev.people) {
      if (p.r < 0 || p.state !== "walk" || p.vx * p.vx + p.vy * p.vy >= p.v0 * p.v0 / 4) continue;
      const place = queues.get(cell2(p.x, p.y) + p.level * 500000);
      if (!place || place === p.dest) continue;
      const route = ev.routes[p.r], key = p.r + ":" + place;
      const n = (groups.get(key) || 0) + 1;
      groups.set(key, n);
      if (n > (ev.crossing?.n || 0)) {
        ev.crossing = { t: ev.t, n, place, route, x: p.x, y: p.y, shot: localShot(ev, p.x, p.y) };
      }
    }
  }
  let top = 0, topKey = 0;
  for (const [key, n] of cells) {
    const rho = n / 4, seen = ev.cellPeak.get(key);
    if (rho > top) { top = rho; topKey = key; }
    if (!seen || rho > seen[0]) ev.cellPeak.set(key, [rho, ev.t]);
    if (rho >= 2) busySpot(ev, rho, ...cellMid(key));
    if (rho >= DANGER) {
      const s = (ev.hot.get(key) || 0) + 1;
      if (s > ev.dangerMax) {
        ev.dangerMax = s;
        ev.dangerSpot = cellMid(key);
      }
      hot.set(key, s);
      const [x, y] = s >= DANGER_SECONDS ? cellMid(key) : [0, 0];
      // Density already separates levels. On fixed sites the incident, the
      // people caught in it and the cooling-off area must share that level.
      // Keep the original incident rules for stock and legacy challenges.
      const level = ev.terrain.site?.fixed ? cellLevel(key) : undefined;
      if (s >= DANGER_SECONDS && !fresh.some(i => i.level === level && dist(i.x, i.y, x, y) < 7)) {
        // when most people there stand in one queue, that queue is the cause
        const near = ev.people.filter(p => p.state !== "stand" && (level === undefined || p.level === level)
          && Math.abs(p.x - x) < 3 && Math.abs(p.y - y) < 3);
        const queued = near.filter(p => p.state === "queue");
        // the few in the thick of it faint
        const worse = Math.min(FAINT, 1 + ev.incidents.filter(i => i.level === level && dist(i.x, i.y, x, y) < 14).length);
        const down = near.filter(p => p.state === "walk" && !p.down).sort((a, b) => dist(a.x, a.y, x, y) - dist(b.x, b.y, x, y)).slice(0, worse);
        for (const p of down) p.down = true;
        const incident = { t: ev.t, rho, x, y, level, shot: localShot(ev, x, y), queue: queued.length > near.length * 0.4 ? queued[0].q : "", down, count: down.length, medic: null, aid: false };
        ev.incidents.push(incident); fresh.push(incident);
        // the post whose free team gets there soonest goes, when that is soon enough
        const call = ev.posts.filter(q => q.free >= down.length).map(post => ({ post, way: footRoute(ev, post, incident) }))
          .filter(c => c.way && c.way.eta <= EHBO_WITHIN).sort((a, b) => a.way.eta - b.way.eta)[0];
        if (down.length && call) {
          call.post.free -= down.length; incident.aid = true; ev.penalty += down.length * FAINT_COST;
          incident.aidPath = call.way.pts;
          ev.aid.push({ post: call.post, inc: incident, ...call.way, s: 0, state: "out", wait: 0, x: call.post.x, y: call.post.y, hd: 0 });
        } else ev.failed = ev.failed || incident;
      }
    }
  }
  for (const [key, s] of ev.hot) if (!hot.has(key) && s > DRAIN) hot.set(key, s - DRAIN);
  // round a new incident the clocks start again: a spot has one incident at a time
  for (const i of fresh) for (const key of hot.keys()) {
    if (i.level !== undefined && cellLevel(key) !== i.level) continue;
    const [x, y] = cellMid(key);
    if (dist(x, y, i.x, i.y) < 7) hot.set(key, 0);
  }
  ev.hot = hot; ev.cells = cells;
  if (ev.ferries) noteQuays(ev);
  // Keep the longest service queue each route encountered. Several routes can share the same snapshot.
  for (const [id, q] of ev.queues) {
    if (!q.svc.time || !q.list.length) continue;
    const { x, y } = q.shape, waiting = q.list.length + heldCount(q);
    let peak;
    for (const p of q.list) {
      const route = ev.routes[p.r];
      if (!route || waiting <= (route.queuePeak?.waiting || 0)) continue;
      peak ??= { t: ev.t, x, y, waiting, place: id, shot: localShot(ev, x, y) };
      route.queuePeak = peak;
    }
  }
  if (top > ev.peak.rho) {
    ev.peak = { rho: top, key: topKey, t: ev.t, x: cellMid(topKey)[0], y: cellMid(topKey)[1], shot: crowdShot(ev.people.filter(p => p.state !== "stand")) };
  }
  for (const phase of ev.showPeaks) {
    if (top > phase.rho && ev.t >= phase.show.t0 * 60 && ev.t < phase.show.t1 * 60) {
      phase.rho = top;
      phase.t = ev.t;
      [phase.x, phase.y] = cellMid(topKey);
    }
  }
  ev.logMax = Math.max(ev.logMax, top);
  if (Math.round(ev.t) % 15 === 0) { ev.log.push(ev.logMax); ev.logMax = 0; }
}

// The busy spots of the evening (2 p/m² or more), at least 12 m apart, each with its highest density, when that was,
// and the people on their feet within 20 m at that moment; the ticket names the worst three, so the next weak link
// shows even when the first one is fixed.
function busySpot(ev, rho, x, y) {
  let s = ev.spots.find(s => dist(x, y, s.x, s.y) < 12);
  if (s && rho <= s.rho) return;
  if (!s) ev.spots.push(s = {});
  Object.assign(s, { rho, t: ev.t, x, y, shot: localShot(ev, x, y) });
}

function localShot(ev, x, y) {
  return crowdShot(ev.people.filter(p => p.state !== "stand" && Math.abs(p.x - x) < 20 && Math.abs(p.y - y) < 20));
}

// Positions and clothing at the time of the measurement, for the result ticket.
function crowdShot(on) {
  const shot = new Float32Array(on.length * 3);
  on.forEach((p, i) => { shot[i * 3] = p.x; shot[i * 3 + 1] = p.y; shot[i * 3 + 2] = p.c; });
  return shot;
}

// A point s metres along a route { pts, len }, and the heading there.
function alongRoute(r, s) {
  let i = 1;
  while (i < r.len.length - 1 && r.len[i] < s) i++;
  const [ax, ay] = r.pts[i - 1], [bx, by] = r.pts[i], k = Math.max(0, Math.min(1, (s - r.len[i - 1]) / (r.len[i] - r.len[i - 1] || 1)));
  return [ax + (bx - ax) * k, ay + (by - ay) * k, Math.atan2(by - ay, bx - ax)];
}
const measured = (pts, short) => {
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + dist(...pts[i - 1], ...pts[i]));
  return { pts, len, stop: Math.max(0, len[len.length - 1] - short) };
};
// The emergency services use every path, their own routes (kind "service") by preference, whatever its direction.
const helpCost = (net, e) => e.kind === "ferry" ? Infinity : edgeLength(net, e) * (e.kind === "service" ? 0.4 : 1);
function helpWay(ev, fromId, table) {
  const pts = [];
  for (let u = fromId, n = 0; n < 300; n++) {
    const node = ev.net.nodes.get(u); pts.push([node.x, node.y]);
    if (!table.get(u)) break;
    let next = null, low = Infinity;
    for (const o of ev.adj.get(u) || []) { const c = helpCost(ev.net, o.e) + reachCost(table, o.v); if (c < low) { low = c; next = o.v; } }
    if (next === null) break;
    u = next;
  }
  return pts;
}
const nearestNode = (ev, x, y) => [...ev.net.nodes.values()].filter(n => (ev.adj.get(n.id) || []).length)
  .reduce((best, n) => !best || dist(n.x, n.y, x, y) < dist(best.x, best.y, x, y) ? n : best, null);

// The way in for an ambulance: from outside the nearest gate over the paths, as far as the point nearest to the spot.
function ambulanceRoute(ev, f) {
  const target = nearestNode(ev, f.x, f.y);
  const table = target ? costToTargets(ev.net, [target.id], e => helpCost(ev.net, { ...e, oneway: null })) : new Map();
  const gate = [...ev.places.values()].filter(g => g.kind === "gate" && table.has(g.id)).sort((a, b) => table.get(a.id) - table.get(b.id))[0];
  if (!gate) return measured([[f.x - 12, f.y], [f.x - 4, f.y]], 0);
  const out = gateOut(gate), pts = [[gate.x + out[0] * 14, gate.y + out[1] * 14], ...helpWay(ev, gate.id, table)];
  let last = 1, at = projectOnSegment(f.x, f.y, ...pts[0], ...pts[1]);
  for (let i = 2; i < pts.length; i++) { const q = projectOnSegment(f.x, f.y, ...pts[i - 1], ...pts[i]); if (q.d < at.d) { at = q; last = i; } }
  pts.length = last; pts.push([at.x, at.y]);
  return measured(pts, 4);
}

// First-aiders go on foot over the paths and the emergency routes, whatever their direction. A crowd slows them down:
// the share of their speed that is left at so many people per m².
const aidPace = rho => Math.max(EHBO_SLOWEST, pace(rho));
// From the point `from` on a path ({ edge, t }): the seconds to every node when edge e takes secs(e), and the node before it.
function aidTimes(adj, from, secs) {
  const time = new Map(), via = new Map(), open = new Set();
  for (const [id, part] of [[from.edge.a, from.t], [from.edge.b, 1 - from.t]]) { time.set(id, secs(from.edge) * part); open.add(id); }
  while (open.size) {
    let u = null;
    for (const n of open) if (u === null || time.get(n) < time.get(u)) u = n;
    open.delete(u);
    for (const o of adj.get(u) || []) {
      if (o.e.kind === "ferry") continue;
      const t = time.get(u) + secs(o.e);
      if (t < (time.has(o.v) ? time.get(o.v) : Infinity)) { time.set(o.v, t); via.set(o.v, u); open.add(o.v); }
    }
  }
  return { time, via };
}
// The nearest point of the network to (x, y): { edge, t, x, y, d }.
function nearestOnNetwork(net, x, y, level) {
  let best = null;
  for (const e of net.edges.values()) {
    if (e.kind === "ferry") continue;
    const [a, b] = edgeEnds(net, e), p = projectOnSegment(x, y, a.x, a.y, b.x, b.y);
    if (level !== undefined) {
      // The ramps meet the ground; the middle of a span does not.
      const span = apart(e.kind) && crossingSpan(net, e), along = p.t * edgeLength(net, e);
      const here = span && along > span.a.inset && along < span.a.inset + span.l ? KINDS[e.kind].level : 0;
      if (here !== level) continue;
    }
    if (!best || p.d < best.d) best = { edge: e, ...p };
  }
  return best;
}

// The way on foot from a first-aid post to a spot: onto the path or emergency route the post stands at, the quickest
// way over the network through the crowd as it is now, and off it at the point nearest to the spot. With the seconds
// that will take (eta); null for a post that stands at no path.
function footRoute(ev, post, f) {
  const net = ev.net, from = edgeAt(net, post.x, post.y, POST_LINK, true), to = nearestOnNetwork(net, f.x, f.y, f.level);
  if (!from || !to) return null;
  const secs = e => { const l = edgeLength(net, e); return l / (EHBO_SPEED * (e.kind === "service" ? 1 : aidPace((ev.load.get(e.id) || 0) / (l * KINDS[e.kind].w || 1)))); };
  const off = (from.d + to.d) / EHBO_SPEED, ends = [[post.x, post.y], [from.x, from.y]], tail = [[to.x, to.y], [f.x, f.y]];
  if (from.edge === to.edge) return { ...measured([...ends, ...tail], 1.5), eta: off + secs(to.edge) * Math.abs(from.t - to.t) };
  const { time, via } = aidTimes(ev.adj, from, secs), last = e => time.get(e[0]) + secs(to.edge) * e[1];
  const end = [[to.edge.a, to.t], [to.edge.b, 1 - to.t]].filter(e => time.has(e[0])).sort((a, b) => last(a) - last(b))[0];
  if (!end) return null;
  const mid = [];
  for (let u = end[0]; u !== undefined; u = via.get(u)) { const n = net.nodes.get(u); mid.unshift([n.x, n.y]); }
  return { ...measured([...ends, ...mid, ...tail], 1.5), eta: off + last(end) };
}

// For the builder: the stretches of path a team from a post at (x, y) reaches in time when nobody is in its way, each as
// [x0, y0, x1, y1]; none when no path passes the spot.
function aidReach(net, x, y) {
  const from = edgeAt(net, x, y, POST_LINK, true), out = [];
  if (!from) return out;
  const secs = e => edgeLength(net, e) / EHBO_SPEED, left = EHBO_WITHIN - from.d / EHBO_SPEED, { time } = aidTimes(adjacency(net), from, secs);
  for (const e of net.edges.values()) {
    if (e.kind === "ferry") continue;
    const [a, b] = edgeEnds(net, e), s = secs(e) || 1e-3, at = k => [a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k];
    // how far along it they get from either end, as a share of its length
    const fromA = Math.max(0, Math.min(1, (left - (time.has(e.a) ? time.get(e.a) : Infinity)) / s)), fromB = Math.max(0, Math.min(1, (left - (time.has(e.b) ? time.get(e.b) : Infinity)) / s));
    if (e === from.edge) out.push([...at(Math.max(0, from.t - left / s)), ...at(Math.min(1, from.t + left / s))]);
    if (fromA + fromB >= 1) out.push([a.x, a.y, b.x, b.y]);
    else { if (fromA) out.push([a.x, a.y, ...at(fromA)]); if (fromB) out.push([...at(1 - fromB), b.x, b.y]); }
  }
  return out;
}

// Ambulances are part of the evening: they drive in (slowly through a crowd), nobody can stand where they are, they
// take the fainted on board one by one and drive out again. At most MEDICS_MAX at a time; the rest wait their turn.
function stepMedics(ev, dt) {
  // first-aiders walk out, help the fainted up one by one, and walk back to their post
  for (const a of ev.aid) {
    [a.x, a.y, a.hd] = alongRoute(a, a.s);
    // the people right around them set their speed; and whoever is not helped in time fails the evening after all
    let near = 0;
    if (a.state !== "treat") for (const p of ev.people) if (Math.abs(p.x - a.x) < 2 && Math.abs(p.y - a.y) < 2 && p.state !== "stand") near++;
    const v = EHBO_SPEED * aidPace(near / 16);
    if (a.state === "out") {
      if ((a.s += v * dt) >= a.stop) {
        a.inc.aidArrival = ev.t;
        a.state = "treat";
      } else if (ev.t > a.inc.t + EHBO_WITHIN) ev.failed = ev.failed || a.inc;
    }
    else if (a.state === "treat") {
      if ((a.wait += dt) >= EHBO_TREAT) { a.wait = 0; const p = a.inc.down.find(p => p.down); if (p) p.down = false; else a.state = "back"; }
    } else if ((a.s -= v * dt) <= 0) { a.post.free += a.inc.count; a.gone = true; }
  }
  if (ev.aid.some(a => a.gone)) ev.aid = ev.aid.filter(a => !a.gone);
  for (const inc of ev.incidents) {
    if (inc.aid || inc.medic || !inc.down.some(p => !p.gone)) continue;
    const near = ev.medics.find(m => m.state !== "out" && dist(m.inc.x, m.inc.y, inc.x, inc.y) < 20);
    if (near) { near.inc.down.push(...inc.down); inc.medic = near; continue; }
    if (ev.medics.length >= MEDICS_MAX) break;
    inc.medic = { ...ambulanceRoute(ev, inc), inc, s: 0, state: "in", wait: 0, x: 0, y: 0, hd: 0 };
    ev.medics.push(inc.medic);
  }
  for (const m of ev.medics) {
    [m.x, m.y, m.hd] = alongRoute(m, m.s);
    if (m.state === "out") m.hd += Math.PI;
    // People make way: whoever is beside it or just ahead steps to the side, onto the verge if need be (p.aside
    // lets them off the path for a moment). It only drives on as fast as the way ahead has cleared. Where there is
    // no verge (a dam, a bridge, along a building) nobody can step aside, and it waits behind them.
    const cos = Math.cos(m.hd), sin = Math.sin(m.hd);
    let ahead = 0, hemmed = false;
    for (const p of ev.people) {
      if (p.down || p.edge?.kind === "ferry") continue;
      const dx = p.x - m.x, dy = p.y - m.y;
      if (Math.abs(dx) > 10 || Math.abs(dy) > 10) continue;
      const along = dx * cos + dy * sin, side = dy * cos - dx * sin;
      if (along < -2.8 || along > (m.state === "load" ? 2.8 : 9) || Math.abs(side) >= AMB_SIDE) continue;
      if (along > 2.8 && Math.abs(side) < 1.2) ahead++;
      // beside it at once, ahead of it at a walking pace
      const to = (side < 0 || (side === 0 && p.f < 0) ? -1 : 1) * AMB_SIDE, step = along <= 2.8 ? to - side : Math.sign(to - side) * Math.min(Math.abs(to - side), 2.2 * dt);
      const x = p.x - sin * (to - side), y = p.y + cos * (to - side);
      if (inWater(ev.terrain, x, y, 0) || inBuilding(ev.terrain, x, y, 0)) { if (along > 2.8 && along < 6 && Math.abs(side) < 1.2) hemmed = true; continue; }
      p.x -= sin * step; p.y += cos * step; p.aside = ev.t + 1.5;
    }
    const v = hemmed ? 0 : AMB_SPEED * Math.max(0.12, 1 - ahead / 6);
    if (m.state === "in") { m.s = Math.min(m.stop, m.s + v * dt); if (m.s >= m.stop) m.state = "load"; }
    else if (m.state === "load") {
      m.wait += dt;
      if (m.wait >= MEDICS_EACH) { m.wait = 0; const p = m.inc.down.find(p => !p.gone); if (p) p.gone = true; else m.state = "out"; }
    } else if ((m.s -= v * dt) <= 0) m.gone = true;
  }
  if (ev.medics.some(m => m.gone)) ev.medics = ev.medics.filter(m => !m.gone);
}

// Count people still in transit at a cutoff, not spectators who chose
// to stay. Rounding the running total keeps a legacy site's rows additive.
function cutoffCounts(ev) {
  // A train can leave while guests who already scored are finding a
  // spot. They still move but are no longer travelling to the venue.
  const train = ev.terrain?.site?.fixed && ev.terrain.train;
  let line = 0, settling = 0;
  for (const p of ev.people) {
    if (p.state === "queue") line++;
    else if (train && p.state === "settle") settling++;
  }
  let n = 0;
  function add(count) {
    const before = Math.round(n * HEADS);
    n += count;
    return Math.round(n * HEADS) - before;
  }
  const counts = { line: add(line), serving: add(ev.serving.length), outside: add(ev.held),
    moving: add(ev.people.length - line - settling), total: Math.round(n * HEADS) };
  if (settling) counts.settling = Math.round(settling * HEADS);
  return counts;
}

// A route can finish on a quiet field after missing a very busy start.
// Keep counts, not a second crowd, and scan just once for simultaneous goals.
function recordActStart(ev, due) {
  const missed = new Map();
  for (const ri of due) {
    const r = ev.routes[ri], target = r.flow.target;
    if (r.onTime >= target.minimum) continue;
    r.atStart = { later: target.planned - r.released, unfilled: r.released - r.spawned,
      checks: 0, queue: 0, walking: 0, turned: r.turned, other: r.spawned - r.onTime - r.turned };
    missed.set(ri, r.atStart);
  }
  if (!missed.size) return;
  const admission = new Map();
  function count(p) {
    const n = missed.get(p.r);
    if (!n) return;
    if (p.state === "queue") {
      // An unstaffed gate or a full venue is not a ticket check.
      if (ev.places.get(p.q)?.scan) n.checks++;
      else if (ev.queues.get(p.q)?.audience) {
        n.admission = (n.admission || 0) + 1;
        admission.set(p.q, ev.routes[p.r].flow.target.at);
      } else n.queue++;
    } else if (p.state === "walk" && !p.down) n.walking++;
    else return;  // already scored (settling), or interrupted
    n.other--;
  }
  for (const p of ev.people) count(p);
  for (const p of ev.serving) count(p);
  // Overflow is off the map. Admitted guests before first are already above.
  for (const q of ev.queues.values()) if (heldCount(q))
    for (const line of q.lines ? q.lines.values() : [q])
      for (let i = line.first; i < line.hold.length; i++) count(line.hold[i]);
  // One line snapshot per venue and time, including guests on other
  // routes. The number waiting for admission can exceed the line itself.
  for (const [id, at] of admission) {
    const q = ev.queues.get(id), beyond = heldCount(q);
    if (beyond) (ev.admissionLines ||= []).push({ id, at, line: q.list.length, beyond });
  }
}

const missedAct = ev => ev.routes?.find(r => r.flow.target && r.onTime < r.flow.target.minimum);
const missedField = ev => ev.audiences && [...ev.audiences].find(([, a]) => a.missed);
function targetCounts(r) {
  return { planned: r.flow.target.planned, onTime: r.onTime, late: r.arrived - r.onTime,
    pending: r.spawned - r.arrived - r.turned, turned: r.turned, absent: Math.max(0, r.flow.target.planned - r.spawned) };
}

function eveningPassed(ev) {
  const { train, goal } = ev.terrain;
  return ev.done && !ev.failed && !ev.stuck && !missedAct(ev) && !missedField(ev) &&
    (train ? ev.boarded >= train.minimum : !goal || eveningScore(ev) >= goal);
}

function eveningScore(ev) {
  return Math.round(ev.routes.reduce((s, r) => s + r.points, 0) - ev.penalty);
}

// Paths that hardly anyone chose during the evening (under 2% of the busiest one); none when the run has no tally.
function unusedEdges(net, ev) {
  if (!ev.edgeUse) return [];
  const use = e => ev.edgeUse.get(e.id) || 0, top = Math.max(0, ...[...net.edges.values()].map(use));
  return [...net.edges.values()].filter(e => e.kind !== "service" && use(e) < top * 0.02);
}

// Clock time for a minute of the compressed event.
const CLOCK_SCALE = 12;
function clockText(minute, startHour = typeof game === "undefined" ? 12 : game.terrain?.startHour ?? 12) {
  const m = startHour * 60 + minute * CLOCK_SCALE;
  return `${Math.floor(m / 60) % 24}:${String(Math.floor(m % 60)).padStart(2, "0")}`;
}
