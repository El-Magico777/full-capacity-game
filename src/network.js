"use strict";

// The path network: nodes (places, junctions, path ends) joined by straight edges, plus what the player builds on it.
// Edge: { id, a, b, kind, oneway (id of the node it leaves from, or null), divided, shift? (how far the barrier of a
// divided path stands off the middle, in metres to the right of a → b: who walks a → b keeps the part right of it), sign, curve? (id of its bend),
// given? (the kind it was when the event already stood: that much of it is free) }.
// Node: { id, x, y, place?, access? (place id of an audience field it opens onto), plaza? }.
let W = 160, H = 90;        // size of the open terrain in metres; set by newNetwork
// level: 1 for a deck over the ground, 2 for a tube under it; cap: about how many people a minute it carries in one
// direction (measured, see tools/lab)
const KINDS = {
  alley: { w: 2, price: 25, cap: 100, name: L("Alley", "Steeg") },
  narrow: { w: 3, price: 40, cap: 150, name: L("Path", "Pad") },
  wide: { w: 6, price: 90, cap: 290, name: L("Wide path", "Breed pad") },
  boulevard: { w: 9, price: 150, cap: 430, name: "Boulevard" },
  ferry: { w: 11, price: 30, name: L("Shuttle ferry") },
  stairs: { w: 2.5, price: 95, cap: 80, name: L("Stair bridge"), level: 1, speed: 0.65 },
  bridge: { w: 3, price: 220, cap: 150, name: L("Footbridge", "Loopbrug"), level: 1 },
  widebridge: { w: 6, price: 420, cap: 290, name: L("Wide footbridge", "Brede loopbrug"), level: 1 },
  tunnel: { w: 3, price: 320, cap: 150, name: "Tunnel", level: 2 },    // under everything: buildings, fields, water, other paths
  service: { w: 3, price: 15, name: L("Emergency route", "Noodroute") },   // for the emergency services only: visitors never walk it
};
// The plain paths on the ground, thin to broad: a click with one of them turns a path into that kind.
const PAVED = ["alley", "narrow", "wide", "boulevard"], BRIDGES = ["stairs", "bridge", "widebridge"];
const sameSort = (a, b) => [PAVED, BRIDGES].some(sort => sort.includes(a) && sort.includes(b));
const DIVIDABLE = 6;   // metres of width from which a barrier down the middle fits
const SHELTER_CAP = 120;    // people who fit under one shelter tent
const PRICES = { shelter: 3500, ehbo: 2000, entry: 1500, oneway: 6, divider: 30, sign: 400, lane: 700, counter: 900, pen: 25, toilet: 2500, dose: 1200, stall: 4500, screen: 6000 };
// A dosing gate stands on a point of a path (n.dose = { rate, dir }): stewards hold whoever walks up to it in the
// direction dir and let through at most rate people a minute. The player picks the rate from DOSES.
const DOSES = [80, 100, 150, 200, 300];
const MAX_EXTRA = 3;           // extra counters per place
// Every simulated visitor stands for HEADS people: the crowd is drawn (see twinsOf in view3d.js) and counted that much
// fuller than it is computed. The simulation knows nothing of it; every number of people or density the player reads
// is multiplied by it (heads, PER_HOUR), but not a density (ROOM). Two by default; a custom site with a large crowd sets it higher.
// What the player reads is per hour of the evening clock: one simulated minute is twelve minutes on it.
// A huge crowd on a site of the builder stands for more people still; it is drawn with at most six figures to a
// visitor (TWINS beside each), or drawing it would make the evening crawl.
let HEADS = 2, PER_HOUR = 60 / 12 * HEADS, TWINS = HEADS - 1;
// A density the player reads is per real m² of ground: a simulated visitor takes the room of two people, whatever
// crowd it stands for, so the danger line reads 8 p/m² on every site (rhoText).
const ROOM = 2;
function setHeads(n) { HEADS = n; PER_HOUR = 60 / 12 * n; TWINS = Math.round(Math.min(n, 6)) - 1; }   // n need not be whole
const perHour = rate => (rate * PER_HOUR).toLocaleString(LOCALE) + L("/hour", "/uur");
const fmt = n => Math.round(n).toLocaleString(LOCALE);
const heads = n => fmt(n * HEADS);   // a number of simulated visitors as the player reads it
// The path the people a dosing gate holds come in by.
function doseArm(net, n) {
  let arm = null, least = Infinity;
  for (const e of armsAt(net, n.id)) {
    const o = net.nodes.get(e.a === n.id ? e.b : e.a), along = ((o.x - n.x) * n.dose.dir[0] + (o.y - n.y) * n.dose.dir[1]) / (dist(n.x, n.y, o.x, o.y) || 1);
    if (along < least) { least = along; arm = e; }
  }
  return arm;
}
// Where the people it holds stand, seen walking towards the gate from the point "from": from this many metres right
// of the middle of the path to its edge. The whole width when the path is one-way towards the gate, else their half.
const doseSide = (e, from) => e.oneway === from.id ? -KINDS[e.kind].w / 2 : e.divided && e.shift ? (from.id === e.a ? e.shift : -e.shift) : 0;
function removeDose(net, n) { delete n.dose; rejoin(net, n.id); }
// A plaza comes in three sizes (n.plaza names one): its radius, the planted island in its middle, its price and
// about how many people a minute it takes from all sides together (measured, see tools/lab/crossing.cjs).
const PLAZAS = {
  small: { r: 8, island: 1, price: 1800, cap: 400 },
  medium: { r: 11, island: 3, price: 3000, cap: 500 },
  large: { r: 15, island: 4, price: 5000, cap: 600 },
};
// Everyone asks for these every step, so they are kept apart from PLAZAS: reading them from those objects made V8 throw
// away its compiled code hundreds of times, and an evening with a plaza took several times as long.
const PLAZA_R = new Map(Object.entries(PLAZAS).map(([size, p]) => [size, p.r]));
const ISLAND_R = new Map(Object.entries(PLAZAS).map(([size, p]) => [size, p.island]));
const plazaR = n => PLAZA_R.get(n.plaza), islandR = n => ISLAND_R.get(n.plaza);
// The small and the middle size go wherever paths meet, as a plaza always did; the large one needs open ground: it
// fits on point n when it stays clear of buildings and water.
const plazaFits = (terrain, net, n, size) => !ferryLanding(net, n) && !net.pens.some(q => penReach(q, n.x, n.y) < PLAZAS[size].r) && (size !== "large" || (!inBuilding(terrain, n.x, n.y, PLAZAS[size].r - 0.5) && !inWater(terrain, n.x, n.y, PLAZAS[size].r - 0.5)));
const SNAP = 3;
const STRIP = 1.5;          // a wide path is four of these; its barrier stands between two of them

// On a level of its own: a bridge passes over other paths, a tunnel under them, without a junction.
const apart = kind => !!KINDS[kind].level;
const isBridge = kind => KINDS[kind].level === 1;
const dist = (ax, ay, bx, by) => Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));

// A double-ended launch runs to the same timetable whichever way it was drawn.
// Its bow meets the tip of a pier at each stop. The centre travels the distance in between.
const FERRY = { pier: 20, length: 10, files: 5, rows: 8, speed: 8, ease: 3, unload: 8, load: 10 };
const sailTime = length => Math.ceil((length - 2 * FERRY.pier - FERRY.length) / FERRY.speed) + FERRY.ease;
const ferryLeg = length => FERRY.unload + FERRY.load + sailTime(length);
function ferryLine(a, b) {
  const l = dist(a.x, a.y, b.x, b.y), inset = FERRY.pier + FERRY.length / 2;
  return { a, b, ux: (b.x - a.x) / l, uy: (b.y - a.y) / l, l, inset, travel: l - 2 * inset, half: ferryLeg(l) };
}
// Distance along the crossing at simulation time t, including acceleration and braking.
// Both views, recorded attempts and passengers use this same clock.
function ferryAt(line, t) {
  const { ease, load, unload } = FERRY, { half, inset, travel } = line;
  const fromA = (Math.floor(t / half) % 2 === 0) === (line.a.x < line.b.x);
  const s = Math.max(0, t % half - unload - load), sail = half - unload - load;
  const k = s < ease ? s * s / (2 * ease) : s > sail - ease ? sail - ease - (sail - s) ** 2 / (2 * ease) : s - ease / 2;
  const f = k / (sail - ease);
  return { fromA, center: inset + travel * (fromA ? f : 1 - f) };
}
// The widest approach feeds the boarding lanes. On a divided path only the arriving side counts.
function boardingFiles(net, node) {
  // A wide spur reached only from the landing cannot feed it. Trace each
  // approach back to an entrance without going through this landing.
  const gates = [...net.nodes.values()].filter(n => n.place?.kind === "gate").map(n => n.id);
  const edges = new Map([...net.edges].filter(([, e]) => e.a !== node.id && e.b !== node.id));
  const approaches = buildConnectivity({ ...net, edges });
  let width = 0;
  for (const e of armsAt(net, node.id)) {
    const far = e.a === node.id ? e.b : e.a;
    if (e.kind === "ferry" || !canWalk(e, far) || !approaches.canReach(gates, [far])) continue;
    const w = KINDS[e.kind].w;
    width = Math.max(width, e.divided ? w / 2 - doseSide(e, net.nodes.get(far)) : w);
  }
  return Math.min(FERRY.files, Math.floor(width / 1.2));
}
const ferryLanding = (net, n) => n && edgesAt(net, n.id).some(e => e.kind === "ferry");

// Some sites let the player choose where a place stands (movable: true on the place). net.spots holds those choices:
// { <place id>: { x, y (its point), turn (quarter turns to the right) } }. Everything reads its places from the terrain,
// so a choice makes a terrain of its own: the same site with that place, and the decor that goes with it (with: its id),
// moved and turned. The same choices give the same object again, as caches go by it.
const placedSites = new WeakMap();
function placedTerrain(terrain, spots) {
  const key = spots && Object.keys(spots).length ? JSON.stringify(spots) : "";
  if ((terrain.spotKey || "") === key) return terrain;
  const base = terrain.unplaced || terrain;
  if (!key) return base;
  if (!placedSites.has(base)) placedSites.set(base, new Map());
  const known = placedSites.get(base);
  if (!known.has(key)) {
    if (known.size > 40) known.delete(known.keys().next().value);   // a drag tries many spots
    const moves = new Map(base.places.filter(p => spots[p.id]).map(p => [p.id, turned(p, spots[p.id])]));
    known.set(key, { ...base, unplaced: base, spotKey: key,
      places: base.places.map(p => moves.has(p.id) ? movedPlace(p, moves.get(p.id)) : p),
      decor: (base.decor || []).map(d => !moves.has(d.with) ? d : d.points ? { ...d, points: d.points.map(moves.get(d.with)) } : { ...d, ...turnedBox(d, moves.get(d.with)) }) });
  }
  return known.get(key);
}
// Where a point that stands beside p goes when p moves to the spot: a function from [x, y] to [x, y].
const turned = (p, { x, y, turn = 0 }) => ([px, py]) => {
  let dx = px - p.x, dy = py - p.y;
  for (let k = 0; k < turn; k++) [dx, dy] = [-dy, dx];
  return [x + dx, y + dy];
};
function turnedBox(r, to) {
  const [ax, ay] = to([r.x0, r.y0]), [bx, by] = to([r.x1, r.y1]);
  return { x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by) };
}
function movedPlace(p, to) {
  const [x, y] = to([p.x, p.y]), out = { ...p, x, y };
  if (p.label) out.label = to(p.label);
  for (const part of ["stage", "field", "area"]) if (p[part]) out[part] = turnedBox(p[part], to);
  return out;
}

function newNetwork(terrain) {
  W = terrain.w || 160; H = terrain.h || 90;
  const net = { nodes: new Map(), edges: new Map(), next: 1, toilets: [], extra: {}, pens: [], posts: [], spots: terrain.spotKey ? JSON.parse(terrain.spotKey) : {} };
  for (const p of terrain.places) net.nodes.set(p.id, { id: p.id, x: p.x, y: p.y, place: p });
  // An event that already stands (terrain.given: { tool } switches, [from, to] paths, { toilet: [x, y] } blocks,
  // { counter: place }, and { pen: [from, to] } drawn as by a drag, see dragPen): what it cost is not the player's bill (its paths: see pathPrice, the
  // rest: net.free).
  let tool = "narrow";
  const penned = [];
  for (const g of terrain.given || []) {
    if (g.tool) tool = g.tool;
    else if (g.toilet) addToilet(net, ...g.toilet);
    else if (g.counter) net.extra[g.counter] = (net.extra[g.counter] || 0) + 1;
    else if (g.pen) penned.push(g.pen);
    else {
      // a given path that cannot be laid (too short, or already there: a site from the builder after a move) is left out
      const a = snapPoint(net, ...g[0]), b = snapPoint(net, ...g[1]), plan = planPath(net, terrain, a, b, tool);
      if (plan.bends || plan.upgrade) commitPath(net, terrain, a, b, plan, tool);
    }
  }
  for (const e of net.edges.values()) e.given = e.kind;
  for (const t of net.toilets) t.given = true;
  // a pen stands beside a path, so the paths come first
  for (const drag of penned) { const pen = dragPen(terrain, net, ...drag); if (pen?.place) addPen(net, { ...pen, given: true }); }
  // Removing free equipment must not pay for work elsewhere on the site.
  net.free = { extra: { ...net.extra }, openings: {} };
  for (const p of terrain.places) if (p.field) net.free.openings[p.id] = openings(net, p.id);
  return net;
}

function saveNetwork(net) {
  return JSON.stringify({
    nodes: [...net.nodes.values()].filter(n => !n.place || n.place.built).map(({ id, x, y, access, plaza, dose }) => ({ id, x, y, access, plaza, dose })),
    edges: [...net.edges.values()],
    next: net.next, toilets: net.toilets, extra: net.extra, pens: net.pens, posts: net.posts, spots: net.spots,
  });
}

// Cache the free baseline (extra counters and field openings from terrain.given) per terrain so
// loadNetwork does not re-run newNetwork's path planning and ray-marching only to discard the edges.
const freeCache = new WeakMap();
function freeOf(terrain) {
  let free = freeCache.get(terrain);
  if (!free) {
    if (!terrain.given?.length) {
      free = { extra: {}, openings: {} };
      for (const p of terrain.places) if (p.field) free.openings[p.id] = 0;
    } else {
      const oldW = W, oldH = H;
      free = newNetwork(terrain).free;
      W = oldW; H = oldH;
    }
    freeCache.set(terrain, free);
  }
  return { extra: { ...free.extra }, openings: { ...free.openings } };
}

// Some sites have a main route of the event that stays as it is: terrain.avenue, the points it passes. The player may
// only add to it: a metering gate, a sign, a plaza or a side path. Whether path e is a piece of it:
function onAvenue(terrain, net, e) {
  if (!terrain.avenue || !e.given) return false;
  const on = (n, a, b) => projectOnSegment(n.x, n.y, ...a, ...b).d < 0.05, [p, q] = edgeEnds(net, e);
  return terrain.avenue.some((a, i) => i && on(p, terrain.avenue[i - 1], a) && on(q, terrain.avenue[i - 1], a));
}
const avenueStays = () => L("The avenue from Hangar to Main stage belongs to the event: it stays as it is. You can add a metering gate, a sign, a plaza or a side path.");
// Its pieces as the event left them: { a, b, kind } and where the points a and b lie (ends).
const avenuePieces = new WeakMap();
function avenueOf(terrain) {
  if (!avenuePieces.has(terrain)) {
    const start = newNetwork(terrain);
    avenuePieces.set(terrain, [...start.edges.values()].filter(e => onAvenue(terrain, start, e)).map(e => ({ a: e.a, b: e.b, kind: e.kind, ends: edgeEnds(start, e) })));
  }
  return avenuePieces.get(terrain);
}
// A second bridge over or beside the one of the avenue would widen it. Whether a bridge of this kind from a to b does that:
const overAvenueBridge = (terrain, net, a, b, kind) => isBridge(kind) && !!terrain.avenue &&
  [...net.edges.values()].some(e => isBridge(e.kind) && onAvenue(terrain, net, e) && shapesOverlap(pathCorners(a, b, KINDS[kind].w), pathCorners(...edgeEnds(net, e), KINDS[e.kind].w)));
// Whether all of it still lies there like that. The player may split a piece with a junction, so the paths on each piece
// have to lead from its one end to the other, each as it was, and no other path may run along it, also not one that goes on
// beyond it. A path that joins or crosses it has at most one point in common with it.
function avenueWhole(terrain, net) {
  return !terrain.avenue || avenueOf(terrain).every(({ a, b, kind, ends: [p, q] }) => {
    const there = (id, n) => dist(net.nodes.get(id)?.x, net.nodes.get(id)?.y, n.x, n.y) < 0.05, on = (n, c, d) => projectOnSegment(n.x, n.y, c.x, c.y, d.x, d.y).d < 0.05;
    const here = [...net.edges.values()].filter(e => {
      const [c, d] = edgeEnds(net, e), shared = [...[c, d].filter(n => on(n, p, q)), ...[p, q].filter(n => on(n, c, d))];
      return shared.some(n => dist(n.x, n.y, shared[0].x, shared[0].y) > 0.1) || !onAvenue(terrain, net, e) && overAvenueBridge(terrain, net, c, d, e.kind);
    });
    if (!there(a, p) || !there(b, q) || here.some(e => e.kind !== kind || e.given !== kind || e.oneway || e.divided)) return false;
    for (let at = a; at !== b;) {
      const i = here.findIndex(e => e.a === at || e.b === at);
      if (i < 0) return false;
      const [e] = here.splice(i, 1);
      at = e.a === at ? e.b : e.a;
    }
    return !here.length;
  });
}

// A saved design comes back only when it still fits this site and this game: from storage, a record or an undo step.
// Anything else (broken text, kinds or places that are gone) gives null, and the caller starts afresh.
function loadNetwork(terrain, json) {
  if (typeof json !== "string") return null;
  let data;
  try { data = JSON.parse(json); } catch { return null; }
  const record = v => v && typeof v === "object" && !Array.isArray(v), spots = data?.spots || {};
  if (!record(spots) || !Object.entries(spots).every(([id, s]) => (terrain.unplaced || terrain).places.some(p => p.id === id && p.movable) &&
      record(s) && Number.isFinite(s.x) && Number.isFinite(s.y) && [0, 1, 2, 3].includes(s.turn))) return null;
  terrain = placedTerrain(terrain, spots);
  W = terrain.w || 160; H = terrain.h || 90;
  const point = p => record(p) && Number.isFinite(p.x) && Number.isFinite(p.y), known = (table, key) => typeof key === "string" && Object.hasOwn(table, key);
  if (!record(data) || ![data.nodes, data.edges, data.toilets, data.posts, data.pens].every(Array.isArray) || !Number.isSafeInteger(data.next) ||
      !record(data.extra) || !data.posts.every(point)) return null;
  const places = new Set(terrain.places.map(p => p.id)), nodes = new Set(places), edges = new Set();
  const fields = new Set([...places, ...data.toilets.filter(t => t?.kind === "screen").map(t => t.id)]);
  for (const n of data.nodes) {
    if (!point(n) || typeof n.id !== "string" || nodes.has(n.id) || (n.access !== undefined && !fields.has(n.access)) ||
        (n.plaza !== undefined && n.plaza !== false && !known(PLAZAS, n.plaza)) || (n.dose !== undefined && !(record(n.dose) && DOSES.includes(n.dose.rate)))) return null;
    nodes.add(n.id);
  }
  if (!data.toilets.every(t => point(t) && nodes.has(t.id) && !places.has(t.id))) return null;
  for (const e of data.edges) {
    if (!record(e) || typeof e.id !== "string" || edges.has(e.id) || !nodes.has(e.a) || !nodes.has(e.b) || e.a === e.b || !known(KINDS, e.kind) ||
        (e.given !== undefined && !known(KINDS, e.given)) || (e.oneway && e.oneway !== e.a && e.oneway !== e.b)) return null;
    edges.add(e.id);
  }
  if (!data.pens.every(q => point(q) && typeof q.id === "string" && nodes.has(q.place) && [q.ux, q.uy, q.len].every(Number.isFinite) && Math.abs(Math.hypot(q.ux, q.uy) - 1) < 0.01 &&
      q.len >= PEN_LEN[0] - 0.01 && q.len <= PEN_LEN[1] + 0.01 && Number.isInteger(q.rows) && q.rows >= 1 && q.rows <= PEN_ROWS && Math.abs(q.side) === 1)) return null;
  const net = { nodes: new Map(), edges: new Map(), next: data.next, toilets: data.toilets, extra: data.extra, pens: data.pens, posts: data.posts,
    spots: terrain.spotKey ? JSON.parse(terrain.spotKey) : {}, free: freeOf(terrain) };
  for (const p of terrain.places) net.nodes.set(p.id, { id: p.id, x: p.x, y: p.y, place: p });
  for (const { id, x, y, access, plaza, dose } of data.nodes) net.nodes.set(id, { id, x, y, access, plaza, dose });
  for (const t of net.toilets) { if (t.kind === "stall") t.serve = stallServe(terrain); net.nodes.get(t.id).place = toiletPlace(t); }
  for (const e of data.edges) net.edges.set(e.id, { oneway: null, divided: false, sign: false, ...e });
  for (const e of net.edges.values()) if (e.kind === "ferry") {
    const [a, b] = edgeEnds(net, e).map(node => ({ x: node.x, y: node.y, node }));
    if (e.curve || e.divided || e.oneway || e.sign || ferryBlock(terrain, net, a, b) || blocksSailing(net, a, b, e.kind, e)) return null;
  }
  if (!avenueWhole(terrain, net)) return null;
  return net;
}

// A toilet block the player built: the node in front, the cabins behind it, above the node or (flip) below it.
// With kind "shelter" it is a tent to wait out the rain under (a flow to "@shelter"), with kind "stall" a food stall:
// whoever is on their way to a food court with counters may eat there instead (see chooseFood in crowd.js).
// With kind "screen" it is a big screen with a field in front, turned t.turn quarters: part of the audience of the
// stage it shows (screenStage) watches there (see chooseShow in crowd.js).
const SCREEN_FIELD = { across: 24, deep: 15 };
function screenPlace(t) {
  const { across, deep } = SCREEN_FIELD, up = { x: 0, y: 0, stage: { x0: -7, y0: -deep - 7, x1: 7, y1: -deep - 5 }, field: { x0: -across / 2, y0: -deep - 4, x1: across / 2, y1: -4 }, label: [0, -deep - 10] };
  return { id: t.id, kind: "stage", look: "screen", name: L("Big screen"), color: "#7c3aed", built: true, ...movedPlace(up, turned(up, t)) };
}
function toiletPlace(t) {
  if (t.kind === "screen") return screenPlace(t);
  if (t.kind === "stall") {
    const area = t.flip ? { x0: t.x - 5, y0: t.y + 2.2, x1: t.x + 5, y1: t.y + 7.2 } : { x0: t.x - 5, y0: t.y - 7.2, x1: t.x + 5, y1: t.y - 2.2 };
    return { id: t.id, kind: "food", look: "stall", name: L("Food stall"), x: t.x, y: t.y, color: "#c2570c", built: true, area, serve: t.serve, counters: STALL_COUNTERS, label: [t.x, t.flip ? t.y + 9 : t.y - 9] };
  }
  if (t.kind === "shelter") {
    const area = t.flip ? { x0: t.x - 7, y0: t.y + 1.5, x1: t.x + 7, y1: t.y + 10.5 } : { x0: t.x - 7, y0: t.y - 10.5, x1: t.x + 7, y1: t.y - 1.5 };
    return { id: t.id, kind: "shelter", name: L("Shelter tent", "Schuiltent"), x: t.x, y: t.y, color: "#0e7490", built: true, area, cap: SHELTER_CAP, label: [t.x, t.flip ? t.y + 13 : t.y - 13] };
  }
  const area = t.flip ? { x0: t.x - 4, y0: t.y + 1.5, x1: t.x + 4, y1: t.y + 6 } : { x0: t.x - 4, y0: t.y - 6, x1: t.x + 4, y1: t.y - 1.5 };
  return { id: t.id, kind: "toilet", name: L("Toilets", "Toiletten"), x: t.x, y: t.y, color: "#475569", built: true, area, label: [t.x, t.flip ? t.y + 8 : t.y - 8] };
}

const allPlaces = (terrain, net) => [...terrain.places, ...net.toilets.map(t => net.nodes.get(t.id).place)];

// The food courts of a site where people queue at a counter; a bag drop is not food.
const foodCourts = terrain => terrain.places.filter(p => p.kind === "food" && p.serve && p.look !== "bagdrop");
// A stall has four counters and works as fast as the food courts of the site do on average (seconds a visitor).
const STALL_COUNTERS = 4;
function stallServe(terrain) {
  const courts = foodCourts(terrain);
  return courts.length ? Math.round(courts.reduce((s, p) => s + p.serve, 0) / courts.length * 10) / 10 : 10;
}

function addToilet(net, x, y, flip = false, kind, serve, turn) {
  const id = "t" + net.next++, t = { id, x, y, flip, kind, serve, turn };
  net.toilets.push(t);
  net.nodes.set(id, { id, x, y, place: toiletPlace(t) });
}

function removeToilet(net, id) {
  const access = new Set(accessNodes(net, id));
  for (let e; (e = [...net.edges.values()].find(e => access.has(e.a) || access.has(e.b)));) removeEdge(net, e.id);
  for (const n of net.nodes.values()) if (n.access === id) net.nodes.delete(n.id);
  net.toilets = net.toilets.filter(t => t.id !== id);
  net.nodes.delete(id);
  delete net.extra[id];
  net.pens = net.pens.filter(q => q.place !== id);
}

// ---------- Queue pens ----------
// A pen folds the queue of a place into rows beside a path: { id, place (whose queue), x, y (a corner on the side of
// the path), ux, uy (the direction it runs from there), len (metres), rows, side (1: it lies right of that direction,
// -1: left), given? }. A place can have several; its queue fills them from the place outwards.
const PEN_STEP = 0.55, PEN_ROW = 1.1, PEN_ENDS = 1, PEN_LEN = [3.2, 45], PEN_ROWS = 12;   // metres a person, metres a row, free at the two ends together, shortest and longest, most rows
const PEN_GAP = 0.4;           // between the pen and the edge of the path
const PEN_NEAR = 3.6;          // a pen this close to the edge of a path is beside it
const PEN_REACH = 80;          // the furthest a pen can be along the paths from its place (m)
const penCols = q => Math.floor((q.len - PEN_ENDS) / PEN_STEP + 1e-6) + 1;
// A pen for 48 visitors: what a click puts down. Beside a building it may have to be shorter and deeper.
const PEN_STANDARD = [[16, 3], [12, 4], [8, 6], [6, 8]].map(([cols, rows]) => ({ len: PEN_ENDS + (cols - 1) * PEN_STEP, rows }));
const penSize = q => penCols(q) * q.rows;
const penCost = q => q.given ? 0 : penSize(q) * PRICES.pen;
// A point of the pen: metres along it from its corner, and metres away from the path.
const penAt = (q, along, deep) => [q.x + q.ux * along - q.uy * q.side * deep, q.y + q.uy * along + q.ux * q.side * deep];
const penCorners = q => [penAt(q, 0, 0), penAt(q, q.len, 0), penAt(q, q.len, q.rows * PEN_ROW), penAt(q, 0, q.rows * PEN_ROW)];
// The barriers, as lines [[x, y], [x, y]]: along the rows, open at the ends where people turn or walk in.
function penTapes(q) {
  const tapes = [];
  for (let r = 0; r <= q.rows; r++) tapes.push([penAt(q, r && r < q.rows ? 1 : 0, r * PEN_ROW), penAt(q, r && r < q.rows ? q.len - 1 : q.len, r * PEN_ROW)]);
  return tapes;
}
const penOver = (net, x, y, margin = 0) => net.pens.find(q => {
  const dx = x - q.x, dy = y - q.y, along = dx * q.ux + dy * q.uy, deep = (dy * q.ux - dx * q.uy) * q.side;
  return along > -margin && along < q.len + margin && deep > -margin && deep < q.rows * PEN_ROW + margin;
});
// How far a point lies from the pen (m), 0 on it.
function penReach(q, x, y) {
  const deep = q.rows * PEN_ROW / 2, [cx, cy] = penAt(q, q.len / 2, deep), dx = x - cx, dy = y - cy;
  return Math.hypot(Math.max(0, Math.abs(dx * q.ux + dy * q.uy) - q.len / 2), Math.max(0, Math.abs(dy * q.ux - dx * q.uy) - deep));
}
function addPen(net, pen) { const id = "q" + net.next++; net.pens.push({ ...pen, id }); return id; }

// The places a pen can serve: everything with counters, but at a plain entrance people line up outside the fence.
const penPlaces = (terrain, net) => allPlaces(terrain, net).filter(p => (p.kind !== "gate" || p.checkIn || p.approach) && serviceOf(net, p));
// How far it is to walk to a place from beside the point (x, y), along the nearest path that leads there: { d, edge,
// near (the end of the path to walk to first), x, y (the point on the path) }, or null. cost: costToTargets of it.
function besidePath(net, cost, x, y) {
  let best = null;
  for (const e of net.edges.values()) {
    if (e.kind === "service" || e.kind === "ferry" || apart(e.kind)) continue;
    const [a, b] = edgeEnds(net, e), p = projectOnSegment(x, y, a.x, a.y, b.x, b.y), off = p.d - KINDS[e.kind].w / 2;
    if (off > PEN_NEAR || (best && off > best.off)) continue;
    const l = edgeLength(net, e), toA = canWalk(e, e.b) && cost.has(e.a) ? cost.get(e.a) + p.t * l : Infinity, toB = canWalk(e, e.a) && cost.has(e.b) ? cost.get(e.b) + (1 - p.t) * l : Infinity;
    if (Math.min(toA, toB) < Infinity) best = { off, d: Math.min(toA, toB), edge: e, near: toA <= toB ? e.a : e.b, x: p.x, y: p.y };
  }
  return best;
}
// Where a pen touches the paths to its place: { front, back } (each from besidePath) of its end nearest the place and
// its far end, and flip when the front is the far end of the pen. null when no path beside it leads there.
function penLink(net, pen, cost = costToTargets(net, [pen.place])) {
  const ends = [0, pen.len].map(s => besidePath(net, cost, ...penAt(pen, s, 0)));
  if (!ends[0] && !ends[1]) return null;
  // one end past the end of its path: that end counts as lying straight on from the other
  if (!ends[0]) ends[0] = { ...ends[1], d: ends[1].d + pen.len };
  if (!ends[1]) ends[1] = { ...ends[0], d: ends[0].d + pen.len };
  const flip = ends[1].d < ends[0].d;
  return { front: ends[flip ? 1 : 0], back: ends[flip ? 0 : 1], flip };
}
// The pens of a place in the order its queue fills them, each as { q, link }. A loose pen is not among them.
const pensOf = (net, id, cost = costToTargets(net, [id])) => net.pens.filter(q => q.place === id).map(q => ({ q, link: penLink(net, q, cost) })).filter(o => o.link).sort((a, b) => a.link.front.d - b.link.front.d);
// The places whose queue a pen standing there could hold, the nearest along the paths first.
function penChoices(terrain, net, pen) {
  return penPlaces(terrain, net).map(p => ({ p, d: penLink(net, { ...pen, place: p.id })?.front.d ?? Infinity })).filter(o => o.d < PEN_REACH).sort((a, b) => a.d - b.d).map(o => o.p);
}

// Whether two convex shapes (lists of corners) overlap, by the separating axis.
function shapesOverlap(p, q) {
  for (const s of [p, q]) for (let i = 0; i < s.length; i++) {
    const [ax, ay] = s[i], [bx, by] = s[(i + 1) % s.length], nx = by - ay, ny = ax - bx, on = pts => { const d = pts.map(([x, y]) => x * nx + y * ny); return [Math.min(...d), Math.max(...d)]; };
    const [p0, p1] = on(p), [q0, q1] = on(q), eps = Math.hypot(nx, ny) * 0.05;
    if (p1 <= q0 + eps || q1 <= p0 + eps) return false;
  }
  return true;
}
const boxCorners = r => [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]];
const pathCorners = (a, b, w) => { const l = dist(a.x, a.y, b.x, b.y) || 1, nx = (a.y - b.y) / l * w / 2, ny = (b.x - a.x) / l * w / 2; return [[a.x + nx, a.y + ny], [b.x + nx, b.y + ny], [b.x - nx, b.y - ny], [a.x - nx, a.y - ny]]; };

// Why a pen cannot stand there, or null when it can. The pen itself, when it is in the network already, does not count.
function penBlock(terrain, net, pen) {
  const corners = penCorners(pen), deep = pen.rows * PEN_ROW;
  if (corners.some(([x, y]) => x < 0 || y < 0 || x > W || y > H)) return L("That is outside the site: stay within the edge.");
  for (let s = 0; ; s = Math.min(pen.len, s + 0.5)) {
    for (let d = 0; ; d = Math.min(deep, d + 0.5)) {
      const [x, y] = penAt(pen, s, d);
      if (inBuilding(terrain, x, y, 0)) return L("A building is in the way.");
      if (inWater(terrain, x, y, 0)) return L("Water is in the way.");
      if (d === deep) break;
    }
    if (s === pen.len) break;
  }
  for (const p of allPlaces(terrain, net)) {
    if ([p.stage, p.field, p.area].some(r => r && shapesOverlap(corners, boxCorners(r)))) return L(`${p.name} is in the way.`);
    // people stand at the counters between the white dot and the hatches
    const n = net.nodes.get(p.id), svc = p.kind === "food" && serviceOf(net, p);
    if (svc) {
      const [ux, uy] = toKiosk(p, n);
      if (shapesOverlap(corners, pathCorners({ x: n.x + ux * 1.4, y: n.y + uy * 1.4 }, { x: n.x + ux * 3.9, y: n.y + uy * 3.9 }, svc.servers + 1))) return L(`Leave the counters of ${p.name} free.`);
    }
  }
  for (const q of net.pens) if (q.id !== pen.id && shapesOverlap(corners, penCorners(q))) return L("Another queue pen is there.");
  for (const e of net.edges.values()) {
    if (e.kind === "tunnel") continue;
    const [a, b] = edgeEnds(net, e);
    if (shapesOverlap(corners, pathCorners(a, b, KINDS[e.kind].w))) return L("A path is in the way: put the pen beside it.");
  }
  for (const n of net.nodes.values()) if (n.plaza && penReach(pen, n.x, n.y) < plazaR(n)) return L("The plaza is in the way.");
  for (const q of net.posts) if (penReach(pen, q.x, q.y) < 2.2) return L("A first-aid post is in the way.");
  return null;
}
// A pen of the standard size for a place: beside the paths that lead to it, as close to its counters as it fits, or null.
function standardPen(terrain, net, placeId) {
  const cost = costToTargets(net, [placeId]), node = net.nodes.get(placeId), a = node.place.area, tries = [];
  for (const e of net.edges.values()) {
    if (e.kind === "service" || e.kind === "ferry" || apart(e.kind)) continue;
    for (const from of [e.b, e.a]) {
      const near = net.nodes.get(from === e.b ? e.a : e.b), far = net.nodes.get(from);
      if (!canWalk(e, from) || !cost.has(near.id) || cost.get(near.id) > PEN_REACH - 10) continue;
      const l = edgeLength(net, e), ux = (far.x - near.x) / l, uy = (far.y - near.y) / l, off = KINDS[e.kind].w / 2 + PEN_GAP;
      PEN_STANDARD.forEach((size, less) => { for (let s = -1.4; s <= Math.max(0, l - size.len / 2); s++) for (const side of [1, -1]) {
        const pen = { place: placeId, x: near.x + ux * s - uy * side * off, y: near.y + uy * s + ux * side * off, ux, uy, side, ...size };
        // rather on the side away from the counters and the tables
        const behind = a && ((a.x0 + a.x1) / 2 - near.x) * -uy * side + ((a.y0 + a.y1) / 2 - near.y) * ux * side > 0;
        tries.push([cost.get(near.id) + s + (behind ? 0.5 : 0) + less * 3, pen]);
      } });
    }
  }
  return tries.sort((p, q) => p[0] - q[0]).map(t => t[1]).find(pen => !penBlock(terrain, net, pen) && penLink(net, pen, cost)) || null;
}
// The path nearest to (x, y) that a pen can stand beside: { edge, pts (its whole bend), len (metres up to each point), w },
// or null.
function pathBeside(net, x, y) {
  let edge = null, least = 16;
  for (const e of net.edges.values()) {
    if (e.kind === "service" || e.kind === "ferry" || apart(e.kind)) continue;
    const [a, b] = edgeEnds(net, e), d = projectOnSegment(x, y, a.x, a.y, b.x, b.y).d - KINDS[e.kind].w / 2;
    if (d < least) { least = d; edge = e; }
  }
  if (!edge) return null;
  const run = runOf(net, edge), last = run.at(-1), pts = [...run.map(o => o.from), last.e.a === last.from ? last.e.b : last.e.a].map(id => net.nodes.get(id)), len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + dist(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y));
  return { edge, pts, len, w: KINDS[edge.kind].w };
}
// How far along such a path a point lies, also past its ends, and how far to the right of it.
function alongLine({ pts, len }, x, y) {
  let best = null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], l = len[i] - len[i - 1], ux = (b.x - a.x) / l, uy = (b.y - a.y) / l;
    const d = projectOnSegment(x, y, a.x, a.y, b.x, b.y).d, s = (x - a.x) * ux + (y - a.y) * uy;
    if (!best || d < best.d - 1e-6) best = { d, s: len[i - 1] + (i > 1 ? Math.max(0, s) : s), off: (y - a.y) * ux - (x - a.x) * uy };
    if (best.d === d && i < pts.length - 1) best.s = Math.min(best.s, len[i]);
  }
  return best;
}
// The pen of so many rows beside that path from s0 to s1 metres along it. Beside a bend it is a straight piece that
// just clears the path.
function penBeside(net, line, s0, s1, side, rows) {
  const at = s => {
    let i = 1;
    while (i < line.pts.length - 1 && line.len[i] < s) i++;
    const a = line.pts[i - 1], b = line.pts[i], l = line.len[i] - line.len[i - 1], f = (s - line.len[i - 1]) / l;
    return [a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f];
  };
  const [ax, ay] = at(s0), [bx, by] = at(s1), l = dist(ax, ay, bx, by) || 1, ux = (bx - ax) / l, uy = (by - ay) / l, len = Math.min(PEN_LEN[1], Math.max(PEN_LEN[0], l));
  const near = runOf(net, line.edge).map(o => pathCorners(...edgeEnds(net, o.e), line.w));
  let pen;
  for (let extra = 0; extra < 6; extra += 0.2) {
    const off = line.w / 2 + PEN_GAP + extra;
    pen = { place: null, x: ax - uy * side * off, y: ay + ux * side * off, ux, uy, len, rows, side };
    if (!near.some(c => shapesOverlap(penCorners(pen), c))) break;
  }
  return pen;
}
// The pen a drag from one point to another draws: as long as the drag along the path, as deep as it reaches away from
// it. An end that just runs into something is cut off (PEN_TRIM metres at most).
const PEN_TRIM = 6;
function dragPen(terrain, net, from, to) {
  const line = pathBeside(net, ...from);
  if (!line) return null;
  const a = alongLine(line, ...from), b = alongLine(line, ...to), deep = Math.abs(b.off) < Math.abs(a.off) ? a.off : b.off, side = deep < 0 ? -1 : 1;
  const rows = Math.min(PEN_ROWS, Math.max(1, Math.round((Math.abs(deep) - line.w / 2 - PEN_GAP) / PEN_ROW)));
  const way = b.s < a.s ? -1 : 1, s1 = Math.abs(b.s - a.s) < PEN_LEN[0] ? a.s + way * PEN_LEN[0] : b.s;
  const s0 = Math.min(a.s, s1), end = Math.max(a.s, s1), cut = [[s0, end]];
  for (let c = PEN_STEP; c <= PEN_TRIM && end - s0 - c >= PEN_LEN[0]; c += PEN_STEP) cut.push([s0 + c, end], [s0, end - c]);
  const pens = cut.map(([from, to]) => penBeside(net, line, from, to, side, rows)), pen = pens.find(q => !penBlock(terrain, net, q)) || pens[0];
  return { ...pen, place: penChoices(terrain, net, pen)[0]?.id ?? null };
}
// A pen beside the path at a point: of the standard size, or as large as the one being moved.
function penHere(terrain, net, x, y, { len, rows } = PEN_STANDARD[0]) {
  const line = pathBeside(net, x, y);
  if (!line) return null;
  const { s, off } = alongLine(line, x, y), pen = penBeside(net, line, s - len / 2, s + len / 2, off < 0 ? -1 : 1, rows);
  return { ...pen, len, place: penChoices(terrain, net, pen)[0]?.id ?? null };
}
// Making paths (edges) into another kind pushes the pens beside them outwards: { reason } when one has no room there,
// else { moves: [[pen, x, y], ...] }.
function shiftPens(terrain, net, edges, kind) {
  const moves = [], wider = new Map(edges.map(e => [e.id, { ...e, kind }])), after = { ...net, edges: new Map([...net.edges].map(([id, e]) => [id, wider.get(id) || e])), pens: net.pens.map(q => ({ ...q })) };
  for (const q of after.pens) {
    let push = 0;
    for (const e of edges) {
      const [a, b] = edgeEnds(net, e), grow = (KINDS[kind].w - KINDS[e.kind].w) / 2;
      if (shapesOverlap(penCorners(q), pathCorners(a, b, KINDS[kind].w))) push = Math.max(push, grow);
    }
    if (!push) continue;
    const pen = net.pens.find(o => o.id === q.id);
    [q.x, q.y] = penAt(pen, 0, push);
    moves.push([pen, q.x, q.y]);
  }
  for (const [pen] of moves) { const why = penBlock(terrain, after, after.pens.find(q => q.id === pen.id)); if (why) return { reason: L("The queue pen beside this path has no room to move over: move or remove it first.") }; }
  return { moves };
}

// The way out through a gate: towards the nearest edge of the terrain.
function gateOut(p) {
  return [[p.x, [-1, 0]], [W - p.x, [1, 0]], [p.y, [0, -1]], [H - p.y, [0, 1]]].reduce((a, b) => (b[0] < a[0] ? b : a))[1];
}

const POST_LINK = 8;   // a first-aid post works when a path or an emergency route passes within this many metres of it
const edgeEnds = (net, e) => [net.nodes.get(e.a), net.nodes.get(e.b)];
function edgeLength(net, e) { const [a, b] = edgeEnds(net, e); return dist(a.x, a.y, b.x, b.y); }
// What a metre of path e costs as the kind given (its own by default). A path of the event is free as it was: only
// making it wider costs, and making it narrower or taking it away gives nothing back.
const pathPrice = (e, kind = e.kind) => Math.max(0, KINDS[kind].price - (e.given ? KINDS[e.given].price : 0));
function edgeCost(net, e) {
  const l = edgeLength(net, e);
  return l * (pathPrice(e) + (e.oneway ? PRICES.oneway : 0) + (e.divided ? PRICES.divider : 0)) + (e.sign ? PRICES.sign : 0);
}
function networkCost(net) {
  let s = 0;
  for (const e of net.edges.values()) s += edgeCost(net, e);
  for (const n of net.nodes.values()) s += (n.plaza ? PLAZAS[n.plaza].price : 0) + (n.dose ? PRICES.dose : 0);
  for (const [id, n] of Object.entries(net.extra)) s += Math.max(0, n - (net.free.extra[id] || 0)) * PRICES.counter;
  for (const q of net.pens) s += penCost(q);
  for (const t of net.toilets) if (!t.given) s += PRICES[t.kind || "toilet"];
  for (const n of net.nodes.values()) if (n.place && n.place.field) s += Math.max(0, openings(net, n.id) - (net.free.openings[n.id] || 1)) * PRICES.entry;
  s += net.posts.length * PRICES.ehbo;
  return s;
}

// The openings of an audience field that a path reaches: its own point and every path built onto its edge. The first
// is free; every other one needs a gap in the fence and stewards (PRICES.entry).
const openings = (net, placeId) => accessNodes(net, placeId).filter(id => edgesAt(net, id).length).length;

function projectOnSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  const x = ax + t * dx, y = ay + t * dy;
  return { t, x, y, d: dist(px, py, x, y) };
}

// The nearest edge whose surface (plus a margin) contains the point; a bridge deck under the point wins, as it is drawn on top.
function edgeAt(net, x, y, margin = 1, onFoot = false) {
  let best = null;
  for (const e of net.edges.values()) {
    if (onFoot && e.kind === "ferry") continue;
    const [a, b] = edgeEnds(net, e), p = projectOnSegment(x, y, a.x, a.y, b.x, b.y), w = KINDS[e.kind].w / 2;
    if (p.d > w + margin) continue;
    if (apart(e.kind)) {
      const span = crossingSpan(net, e), along = p.t * edgeLength(net, e);
      if (along < span.a.inset || along > span.a.inset + span.l) continue;
    }
    const top = isBridge(e.kind) && p.d <= w;
    if (!best || (top && !best.top) || (top === best.top && p.d < best.d)) best = { edge: e, top, ...p };
  }
  return best;
}

function nodeAt(net, x, y, r = SNAP) {
  let best = null, bd = Infinity;
  for (const n of net.nodes.values()) {
    const d = dist(x, y, n.x, n.y), rr = n.plaza ? plazaR(n) : n.place ? r * 1.6 : r;
    if (d < rr && d < bd) { best = n; bd = d; }
  }
  return best;
}

// The nearest point on the edge of an audience field, on any side but the stage side.
function fieldEdge(place, x, y) {
  const f = place.field, s = place.stage, sides = [];
  if (s.y1 > f.y0) sides.push([f.x0, f.y0, f.x1, f.y0]);
  if (s.y0 < f.y1) sides.push([f.x0, f.y1, f.x1, f.y1]);
  if (s.x1 > f.x0) sides.push([f.x0, f.y0, f.x0, f.y1]);
  if (s.x0 < f.x1) sides.push([f.x1, f.y0, f.x1, f.y1]);
  return sides.map(([ax, ay, bx, by]) => projectOnSegment(x, y, ax, ay, bx, by)).reduce((a, b) => (b.d < a.d ? b : a));
}

// Every node where people can enter or leave a place: its own point, plus paths built onto an audience field.
const accessNodes = (net, placeId) => [...net.nodes.values()].filter(n => n.id === placeId || n.access === placeId).map(n => n.id);

// Where a path end lands: on a place or node, on an existing path, on the edge of an audience field, or free.
// Pointing at the stalls, the cabins or the hall itself lands on the point in front of them. r: how far (metres) a
// point or the edge of a field catches it.
function snapPoint(net, x, y, r = SNAP) {
  const node = nodeAt(net, x, y, r);
  if (node) return { x: node.x, y: node.y, node };
  const hit = edgeAt(net, x, y, 1);
  // A path aimed at the deck of a pier joins it at its dry end.
  if (hit?.edge.kind === "ferry") {
    const landing = edgeEnds(net, hit.edge).find(n => dist(n.x, n.y, x, y) <= FERRY.pier && hit.d <= KINDS.ferry.w / 2);
    if (landing) return { x: landing.x, y: landing.y, node: landing };
  }
  if (hit && hit.t > 0.02 && hit.t < 0.98) return { x: hit.x, y: hit.y, edge: hit.edge };
  for (const n of net.nodes.values()) {
    const p = n.place;
    if (p && p.area && x > p.area.x0 && x < p.area.x1 && y > p.area.y0 && y < p.area.y1) return { x: n.x, y: n.y, node: n };
    if (!p || p.kind !== "stage") continue;
    const e = fieldEdge(p, x, y), inside = x > p.field.x0 && x < p.field.x1 && y > p.field.y0 && y < p.field.y1;
    if (inside || e.d < Math.max(r, p.field.reach || 0)) {
      // With extra reach a drag can land several metres beyond an existing opening. Reuse it at the fence.
      const opening = p.field.reach && nodeAt(net, e.x, e.y, r);
      if (opening?.place === p || opening?.access === p.id) return { x: opening.x, y: opening.y, node: opening };
      return { x: e.x, y: e.y, access: p };
    }
  }
  return { x, y };
}

function inWater(terrain, x, y, margin) {
  for (const w of terrain.water) {
    if (w.kind === "ellipse" && Math.hypot((x - w.x) / (w.rx + margin), (y - w.y) / (w.ry + margin)) < 1) return true;
    if (w.kind === "rect" && x > w.x0 - margin && x < w.x1 + margin && y > w.y0 - margin && y < w.y1 + margin) return true;
  }
  return false;
}

// Buildings in a city or round a venue: nobody builds through them, not even a bridge.
const buildingAt = (terrain, x, y, margin) => (terrain.walls || []).find(w => x > w.x0 - margin && x < w.x1 + margin && y > w.y0 - margin && y < w.y1 + margin);
const inBuilding = (terrain, x, y, margin) => !!buildingAt(terrain, x, y, margin);

function blockedBy(terrain, net, x, y, margin, overWater, overPens) {
  if (x < 0 || y < 0 || x > W || y > H) return L("That is outside the site: stay within the edge.", "Dat is buiten het terrein: blijf binnen de rand.");
  if (buildingAt(terrain, x, y, margin)?.look === "fence") return L("The festival fence is in the way: nobody builds through it.");
  if (inBuilding(terrain, x, y, margin)) return L("There is a building there: lay the path around it.", "Daar staat een gebouw: leg het pad eromheen.");
  if (!overWater && inWater(terrain, x, y, margin)) return L("There is water there: lay the path around it.", "Daar ligt water: leg het pad eromheen.");
  if (!overPens && penOver(net, x, y, margin)) return L("A queue pen is there: go around it, or remove it first.");
  for (const p of allPlaces(terrain, net)) {
    for (const r of [p.stage, p.field, p.area]) {
      if (r && x > r.x0 - 0.5 && x < r.x1 + 0.5 && y > r.y0 - 0.5 && y < r.y1 + 0.5 && dist(x, y, p.x, p.y) > 4) return p.field ? L(`${p.name} is there: connect to the edge of the field or go around it.`, `Daar staat ${p.name}: sluit aan op de rand van het veld of ga eromheen.`)
        // also a path from its own white dot that runs along its side lands here
        : L(`${p.name} is in the way: lay the path around it. A path joins it at the white dot, from the open side.`, `${p.name} staat in de weg: leg het pad eromheen. Een pad sluit aan op de witte stip, aan de open kant.`);
    }
  }
  return null;
}

const edgeBetween = (net, a, b) => [...net.edges.values()].find(e => (e.a === a && e.b === b) || (e.a === b && e.b === a));
// The one path both snap results lie on, if there is one: a straight line between them lays nothing new.
function onePath(net, a, b) {
  const on = s => s.edge ? [s.edge.id] : s.node ? edgesAt(net, s.node.id).map(e => e.id) : [];
  return on(a).some(id => on(b).includes(id));
}

// The harbour is an open channel between two straight quays. Keep both loading
// platforms on site and leave enough open water for the whole hull at either end.
function ferryBlock(terrain, net, a, b) {
  const water = terrain.water?.find(w => w.channel);
  if (!water || !terrain.tools?.includes("ferry")) return L("There is no ferry crossing here.");
  if ([a, b].some(s => s.access || s.node?.place || s.node?.access || s.node?.dose || s.node?.plaza || s.edge && apart(s.edge.kind)))
    return L("Put the landing on open ground. Link it to the entrance with a path.");
  const [west, east] = a.x < b.x ? [a, b] : [b, a];
  if (inWater(terrain, west.x, west.y, 0.5) || inWater(terrain, east.x, east.y, 0.5)) return L("Start and end on dry land beside the water.");
  if (west.x > water.x0 || east.x < water.x1) return L("Drag across the harbour from one bank to the other.");
  const { ux, uy } = ferryLine(west, east), reach = FERRY.pier * ux - Math.abs(uy) * KINDS.ferry.w / 2;
  if (west.x + reach < water.x0 || east.x - reach > water.x1) return L("Move the landings closer to the water. Each pier is 20 m long.");
  if ([a, b].some(p => p.y < 6 || p.y > H - 6)) return L("Leave 6 m beside the landing for the pier.");
  const half = KINDS.ferry.w / 2;
  for (const p of [a, b]) {
    const reason = blockedBy(terrain, net, p.x, p.y, half, true);
    if (reason) return reason;
  }
  if (net.posts.some(p => projectOnSegment(p.x, p.y, a.x, a.y, b.x, b.y).d < half + 2.5)) return L("A first-aid post is in the way of the pier.");
  return null;
}

// A shuttle needs a clear strip of water. Its wheelhouse cannot pass under a footbridge.
function blocksSailing(net, a, b, kind, moving) {
  for (const e of net.edges.values()) {
    if (e === moving || !(e.kind === "ferry" || kind === "ferry" && isBridge(e.kind))) continue;
    const [c, d] = edgeEnds(net, e), room = (KINDS[kind].w + KINDS[e.kind].w) / 2 + 1;
    const near = (p, q, r) => projectOnSegment(p.x, p.y, q.x, q.y, r.x, r.y).d < room;
    if (segmentCross(a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y) || near(a, c, d) || near(b, c, d) || near(c, a, b) || near(d, a, b))
      return L("Leave a clear channel for each boat. Move the crossings farther apart.");
  }
  return null;
}

// Why a path of this kind from a to b (both snap results) cannot be built, or null when it can.
// Only a bridge may cross water; the same check applies to a new path and to an upgrade of an existing one.
// A bridge ends on land but its deck reaches over the bank, so a path that joins a bridge end may start over water.
// upgrade: the path lies there already, so the pens beside it move over (shiftPens).
function pathBlock(terrain, net, a, b, kind, upgrade, moving) {
  if (kind === "ferry") return ferryBlock(terrain, net, a, b) || blocksSailing(net, a, b, kind, moving);
  if (isBridge(kind) && terrain.tools?.includes("ferry")) {
    const blocked = blocksSailing(net, a, b, kind);
    if (blocked) return blocked;
  }
  const len = dist(a.x, a.y, b.x, b.y), w = KINDS[kind].w, bridge = isBridge(kind);
  if (overAvenueBridge(terrain, net, a, b, kind))
    return L("The footbridge of the avenue is there: no other bridge fits beside it.");
  const steps = Math.ceil(len / 0.5), entry = s => s.access || (s.node && (s.node.place || s.node.access || s.node.plaza));
  const deck = (s, x, y) => s.node && dist(x, y, s.x, s.y) < w / 2 + 1.5 && edgesAt(net, s.node.id).some(e => isBridge(e.kind) || e.kind === "ferry");
  for (let i = 0; i <= steps; i++) {
    const x = a.x + (b.x - a.x) * i / steps, y = a.y + (b.y - a.y) * i / steps;
    if ((entry(a) && dist(x, y, a.x, a.y) < w / 2 + (a.node && a.node.plaza ? plazaR(a.node) : 1.5)) || (entry(b) && dist(x, y, b.x, b.y) < w / 2 + (b.node && b.node.plaza ? plazaR(b.node) : 1.5))) continue;
    const reason = kind === "tunnel" ? (x < 0 || y < 0 || x > W || y > H ? L("That is outside the site: stay within the edge.", "Dat is buiten het terrein: blijf binnen de rand.") : null) : blockedBy(terrain, net, x, y, w / 2 - 0.3, bridge || deck(a, x, y) || deck(b, x, y), upgrade);
    if (reason) return reason;
  }
  return null;
}

// A bend is laid as a chain of straight pieces of about CURVE_STEP m: the points between the ends of a line, at
// equal distances along it.
const CURVE_STEP = 6;
function resample(line) {
  const mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], len = [0];
  for (let i = 1; i < line.length; i++) len.push(len[i - 1] + dist(...line[i - 1], ...line[i]));
  const total = len[len.length - 1], n = Math.max(2, Math.round(total / CURVE_STEP)), out = [];
  for (let k = 1, i = 1; k < n; k++) {
    const s = total * k / n;
    while (len[i] < s) i++;
    out.push(mix(line[i - 1], line[i], (s - len[i - 1]) / (len[i] - len[i - 1] || 1)));
  }
  return out;
}

// A smooth bend from a to b that leaves a in direction ta and arrives at b in direction tb (unit vectors; one of
// them may be missing): the points between a and b, none when it comes out straight.
function curvePoints(a, b, ta, tb) {
  if (!ta && !tb) return [];
  const d = dist(a.x, a.y, b.x, b.y);
  let p, q;
  if (ta && tb) { p = [a.x + ta[0] * d * 0.4, a.y + ta[1] * d * 0.4]; q = [b.x - tb[0] * d * 0.4, b.y - tb[1] * d * 0.4]; }
  else {
    // one direction: the roundest arc, its corner on the line of that direction
    const [o, t, s] = ta ? [a, ta, 1] : [b, tb, -1], along = (b.x - a.x) * t[0] + (b.y - a.y) * t[1];
    const reach = Math.min(d * 1.2, Math.max(d * 0.3, along > 0 ? d * d / (2 * along) : Infinity));
    const cx = o.x + s * t[0] * reach, cy = o.y + s * t[1] * reach;
    p = [a.x + (cx - a.x) * 2 / 3, a.y + (cy - a.y) * 2 / 3]; q = [b.x + (cx - b.x) * 2 / 3, b.y + (cy - b.y) * 2 / 3];
  }
  const line = [];
  for (let i = 0; i <= 48; i++) {
    const t = i / 48, u = 1 - t;
    line.push([u * u * u * a.x + 3 * u * u * t * p[0] + 3 * u * t * t * q[0] + t * t * t * b.x, u * u * u * a.y + 3 * u * u * t * p[1] + 3 * u * t * t * q[1] + t * t * t * b.y]);
  }
  return line.some(([x, y]) => projectOnSegment(x, y, a.x, a.y, b.x, b.y).d > 0.5) ? resample(line) : [];
}

// The direction in which a path through s (a point from snapPoint) runs on smoothly along one of the paths that
// meet there: the one nearest to direction (dx, dy), within about 55°. sign 1: leaving s, away from that path;
// -1: arriving at s and going on into it.
function flowDir(net, s, dx, dy, sign) {
  const dirs = [];
  if (s.node) for (const e of armsAt(net, s.node.id)) {
    const o = net.nodes.get(e.a === s.node.id ? e.b : e.a), l = dist(s.x, s.y, o.x, o.y);
    dirs.push([(s.x - o.x) / l * sign, (s.y - o.y) / l * sign]);
  }
  if (s.edge) { const [p, q] = edgeEnds(net, s.edge), l = dist(p.x, p.y, q.x, q.y); dirs.push([(q.x - p.x) / l, (q.y - p.y) / l], [(p.x - q.x) / l, (p.y - q.y) / l]); }
  let best = null, most = 0.57;
  for (const u of dirs) { const dot = u[0] * dx + u[1] * dy; if (dot > most) { most = dot; best = u; } }
  return best;
}

// A path in the free shape follows the hand. When the trail of the pointer strays more than `slack` metres from the
// straight line it becomes a bend: the corners that matter (Douglas-Peucker), rounded off (Chaikin) and cut into
// equal pieces. Returns the points between a and b; none for a straight path.
function bendPoints(a, b, trail, slack) {
  const far = trail.filter(([x, y]) => dist(x, y, a.x, a.y) > slack && dist(x, y, b.x, b.y) > slack);
  if (!far.some(([x, y]) => projectOnSegment(x, y, a.x, a.y, b.x, b.y).d > slack)) return [];
  const simplify = pts => {
    const p = pts[0], q = pts[pts.length - 1];
    let most = 0, at = 0;
    for (let i = 1; i < pts.length - 1; i++) { const d = projectOnSegment(pts[i][0], pts[i][1], p[0], p[1], q[0], q[1]).d; if (d > most) { most = d; at = i; } }
    return most < slack * 0.7 ? [p, q] : [...simplify(pts.slice(0, at + 1)).slice(0, -1), ...simplify(pts.slice(at))];
  };
  let line = simplify([[a.x, a.y], ...far, [b.x, b.y]]);
  const mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  for (let k = 0; k < 3; k++) line = [line[0], ...line.slice(0, -1).flatMap((p, i) => [mix(p, line[i + 1], 0.25), mix(p, line[i + 1], 0.75)]), line[line.length - 1]];
  return resample(line);
}

// The pieces of a bend that belong together: the chain through the points where nothing else joins it. Each comes
// with the node it is walked from, in one direction along the whole chain. A straight path is its own run.
function runOf(net, e) {
  if (!e.curve) return [{ e, from: e.a }];
  const grow = start => {
    const out = [];
    for (let edge = e, far = start; ;) {
      const n = net.nodes.get(far), es = edgesAt(net, far), next = es.find(x => x !== edge);
      if (es.length !== 2 || n.place || n.access || n.plaza || next.curve !== e.curve || next === e || out.some(o => o.e === next)) return out;
      const on = next.a === far ? next.b : next.a;
      out.push({ e: next, from: far, to: on }); edge = next; far = on;
    }
  };
  return [...grow(e.a).map(o => ({ e: o.e, from: o.to })).reverse(), { e, from: e.a }, ...grow(e.b)];
}

// Each click cycles the whole path through centre, one lane each way and no divider.
function cycleDivider(net, edge) {
  const run = runOf(net, edge), way = o => o.e.a === o.from ? 1 : -1;
  const now = edge.divided ? (edge.shift || 0) * way(run.find(o => o.e === edge)) : null;
  const next = now === null ? 0 : now === 0 ? STRIP : now > 0 ? -STRIP : null;
  for (const o of run) { o.e.divided = next !== null; o.e.shift = (next || 0) * way(o); }
}

// What dragging from a to b (both snap results) would build, and what it costs; `bends` are the points of a bend
// in between (see bendPoints).
// Where a bridge or a tunnel may not begin or end.
function endsBlock(terrain, net, a, b, kind) {
  if (a.edge?.kind === "ferry" || b.edge?.kind === "ferry") return L("Join the ferry at a landing on the bank.");
  if (a.edge?.kind === "stairs" || b.edge?.kind === "stairs") return L("Join the path at the foot of the stairs.");
  if (kind === "stairs") {
    const span = dist(a.x, a.y, b.x, b.y);
    if (span < 10) return L("Allow at least 10 m for the two flights of stairs.");
    if (span > 25) return L("A stair bridge spans up to 25 m. Use paths to reach the ends or build a footbridge with ramps.");
  }
  if (isBridge(kind) && (inWater(terrain, a.x, a.y, 0.5) || inWater(terrain, b.x, b.y, 0.5))) return L("A footbridge starts and ends on land: drag it further.", "Een loopbrug begint en eindigt op het land: trek hem verder door.");
  if (kind === "tunnel" && [a, b].map(s => blockedBy(terrain, net, s.x, s.y, 1.2, false)).find(Boolean)) return L("A tunnel starts and ends on open ground: drag it further.", "Een tunnel begint en eindigt op open grond: trek hem verder door.");
  return null;
}

// A point of the network you can pick up and move: a junction, a corner or a loose end the player laid, not a place,
// a plaza, a point inside a bend or anything that belongs to the event.
function movable(net, n) {
  const es = edgesAt(net, n.id);
  return !n.place && !n.access && !n.plaza && es.length > 0 && !es.some(e => e.given) && !(es.length === 2 && es[0].curve && es[0].curve === es[1].curve);
}
// Moving point n to (x, y): the paths that end there go with it, and a bend that ends there turns and stretches with
// it. Only a player dragging a loose end supplies a snap target. Moving a facility, moving a
// junction or aligning a point while laying a new path must never merge nodes.
function planMove(net, terrain, n, x, y, target = null) {
  const arms = edgesAt(net, n.id);
  const join = target && arms.length === 1 && movable(net, n) && !n.dose &&
    (target.node && target.node !== n || target.edge && target.edge !== arms[0] || target.access) ? target : null;
  if (join) { x = join.x; y = join.y; }
  const at = new Map([[n.id, [x, y]]]), where = id => at.get(id) || [net.nodes.get(id).x, net.nodes.get(id).y];
  for (const e of arms) {
    if (!e.curve) continue;
    const run = runOf(net, e), last = run[run.length - 1], ends = [run[0].from, last.e.a === last.from ? last.e.b : last.e.a];
    const f = net.nodes.get(ends[0] === n.id ? ends[1] : ends[0]);
    if (f === n) continue;
    // turn and scale about the far end f, so that n lands on (x, y)
    const ox = n.x - f.x, oy = n.y - f.y, nx = x - f.x, ny = y - f.y, l = ox * ox + oy * oy, re = (nx * ox + ny * oy) / l, im = (ny * ox - nx * oy) / l;
    for (const o of run.slice(1)) { const p = net.nodes.get(o.from); if (p !== n && p !== f) at.set(p.id, [f.x + (p.x - f.x) * re - (p.y - f.y) * im, f.y + (p.x - f.x) * im + (p.y - f.y) * re]); }
  }
  let reason = null, cost = 0;
  if (join) {
    const e = arms[0], other = e.a === n.id ? e.b : e.a;
    if (join.node && (at.has(join.node.id) || join.node.id === other) || join.edge && (at.has(join.edge.a) || at.has(join.edge.b)))
      reason = L("This is the same path. Drag the loose end to a different point.", "Dit is hetzelfde pad. Sleep het losse uiteinde naar een ander punt.");
    else if (join.node && edgeBetween(net, other, join.node.id) || join.edge && (join.edge.a === other || join.edge.b === other))
      reason = L("A path already connects those points. Choose another point.", "Er ligt al een pad tussen deze punten. Kies een ander punt.");
    // Connecting a second, unused entrance to a field costs the same as drawing up to it.
    const field = join.access?.id || (join.node?.place?.field ? join.node.id : join.node?.access);
    if (field && (!join.node || !edgesAt(net, join.node.id).length) && openings(net, field) >= (net.free.openings[field] || 1)) cost += PRICES.entry;
  }
  for (const o of net.nodes.values()) if (o !== join?.node && !at.has(o.id) && dist(o.x, o.y, x, y) < SNAP) reason ||= L("There is already a point there: pick a spot next to it.", "Daar ligt al een punt: kies een plek ernaast.");
  const moved = [...net.edges.values()].filter(e => at.has(e.a) || at.has(e.b));
  for (const e of moved) {
    const [ax, ay] = where(e.a), [bx, by] = where(e.b), len = dist(ax, ay, bx, by);
    const a = join && e.a === n.id ? join : { x: ax, y: ay, node: net.nodes.get(e.a) };
    const b = join && e.b === n.id ? join : { x: bx, y: by, node: net.nodes.get(e.b) };
    cost += (len - edgeLength(net, e)) * (edgeCost(net, e) - (e.sign ? PRICES.sign : 0)) / edgeLength(net, e);
    reason = reason || (len < 2 ? L("That makes a path too short: pick a spot further away.", "Dan wordt een pad te kort: kies een plek verder weg.") : null) || endsBlock(terrain, net, a, b, e.kind) || pathBlock(terrain, net, a, b, e.kind, false, e);
    if (!apart(e.kind) && e.kind !== "ferry") for (const o of net.edges.values()) {
      if (o === e || o.kind === "ferry" || apart(o.kind) || o.a === e.a || o.a === e.b || o.b === e.a || o.b === e.b) continue;
      if (join && e === arms[0] && (o === join.edge || o.a === join.node?.id || o.b === join.node?.id)) continue;
      const [cx, cy] = where(o.a), [dx, dy] = where(o.b);
      if (segmentCross(ax, ay, bx, by, cx, cy, dx, dy)) reason = reason || L("Then it crosses another path: pick a spot where it does not.", "Dan kruist het een ander pad: kies een plek waar dat niet gebeurt.");
    }
  }
  return { ok: !reason, reason, cost, at, join, from: n.id };
}
function applyMove(net, plan) {
  for (const [id, [x, y]] of plan.at) { const n = net.nodes.get(id); n.x = x; n.y = y; }
  const { join, from } = plan;
  if (!join) return;
  if (join.access) { net.nodes.get(from).access = join.access.id; return; }
  // Keep the moved edge's identity, direction and lane split. Only its old loose node disappears.
  const to = join.node ? join.node.id : splitEdge(net, join.edge, join.x, join.y);
  const [e] = edgesAt(net, from);
  if (e.a === from) e.a = to; else e.b = to;
  if (e.oneway === from) e.oneway = to;
  net.nodes.delete(from);
}

// The box of a facility the player built: its cabins, stalls or tent, or the field and the wall of a big screen.
function placeBounds(p) {
  if (p.area) return p.area;
  const { field: f, stage: s } = p;
  return { x0: Math.min(f.x0, s.x0), y0: Math.min(f.y0, s.y0), x1: Math.max(f.x1, s.x1), y1: Math.max(f.y1, s.y1) };
}

// ---------- Placing a place ----------
// What a place covers, for keeping it clear of everything else: its field, stage and stalls, and room round its point.
const placeBoxes = p => [p.stage, p.field, p.area, { x0: p.x - 2, y0: p.y - 2, x1: p.x + 2, y1: p.y + 2 }].filter(Boolean);
// Why place p cannot stand where it is, or null. own: the paths that end at it, which move along with it.
function placeBlock(terrain, net, p, own) {
  const boxes = placeBoxes(p), clash = (corners, gap = 1) => boxes.some(r => shapesOverlap(boxCorners({ x0: r.x0 - gap, y0: r.y0 - gap, x1: r.x1 + gap, y1: r.y1 + gap }), corners));
  for (const r of boxes) {
    if (r.x0 < 0 || r.y0 < 0 || r.x1 > W || r.y1 > H) return L("That is outside the site: stay within the edge.", "Dat is buiten het terrein: blijf binnen de rand.");
    const nx = Math.ceil(r.x1 - r.x0), ny = Math.ceil(r.y1 - r.y0);
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) {
      const x = r.x0 + (r.x1 - r.x0) * i / nx, y = r.y0 + (r.y1 - r.y0) * j / ny;
      if (inBuilding(terrain, x, y, 0.5)) return L("A building is in the way.");
      if (inWater(terrain, x, y, 0.5)) return L("Water is in the way.");
    }
  }
  for (const q of allPlaces(terrain, net)) if (q.id !== p.id && placeBoxes(q).some(r => clash(boxCorners(r)))) return L(`${q.name} is in the way.`);
  for (const q of net.pens) if (q.place !== p.id && clash(penCorners(q))) return L("A queue pen is in the way.");
  for (const n of net.nodes.values()) if (n.plaza && boxes.some(r => Math.hypot(Math.max(r.x0 - n.x, 0, n.x - r.x1), Math.max(r.y0 - n.y, 0, n.y - r.y1)) < plazaR(n))) return L("A plaza is in the way.");
  if (net.posts.some(q => boxes.some(r => q.x > r.x0 && q.x < r.x1 && q.y > r.y0 && q.y < r.y1))) return L("A first-aid post is in the way.");
  for (const e of net.edges.values()) if (e.kind !== "tunnel" && !own.has(e.id) && clash(pathCorners(...edgeEnds(net, e), KINDS[e.kind].w), 0)) return L("A path is in the way: move it or remove it first.");
  return null;
}
// Moving a place of the event, or a screen, to (x, y) with `turn` quarter turns: { reason } when it cannot stand there,
// else { net (a new network, this one stays as it is), lost (how many paths no longer fitted and went) }. The paths
// that end at it stretch along where they can, and so do the ones on the edge of its field. Its queue pens go.
function movePlace(terrain, net, id, x, y, turn = 0) {
  const screen = net.toilets.find(t => t.id === id && t.kind === "screen");
  const spots = screen ? net.spots : { ...net.spots, [id]: { x, y, turn } }, base = (terrain.unplaced || terrain).places.find(p => p.id === id);
  if (!screen && !base?.movable) return { reason: L("This place cannot be moved.") };
  const old = net.nodes.get(id).place, was = (screen || net.spots[id])?.turn || 0;
  if (!screen && base.x === x && base.y === y && !turn) delete spots[id];
  const there = placedTerrain(terrain, spots), place = screen ? toiletPlace({ ...screen, x, y, turn }) : there.places.find(p => p.id === id), out = loadNetwork(terrain, saveNetwork(net));
  const mine = accessNodes(net, id), own = new Set(mine.flatMap(n => edgesAt(net, n)).flatMap(e => runOf(net, e).map(o => o.e.id)));
  const reason = placeBlock(there, net, place, own);
  if (reason) return { reason };
  out.spots = spots;
  if (screen) Object.assign(out.toilets.find(t => t.id === id), { x, y, turn });
  out.pens = out.pens.filter(q => q.place !== id);
  out.nodes.get(id).place = place;
  for (const p of there.places) out.nodes.get(p.id).place = p;
  const to = turned(old, { x, y, turn: (turn - was + 4) % 4 });
  const spot = n => n.id === id ? [x, y] : to([n.x, n.y]);
  let lost = 0, still = mine.filter(nid => nid === id || edgesAt(out, nid).length || !out.nodes.delete(nid));
  // a path that has yet to move can be in the way of another one: go round again as long as one of them fits
  for (let before = 0; still.length !== before;) {
    before = still.length;
    still = still.filter(nid => { const plan = planMove(out, there, out.nodes.get(nid), ...spot(out.nodes.get(nid))); if (plan.ok) applyMove(out, plan); return !plan.ok; });
  }
  for (const nid of still) {
    const n = out.nodes.get(nid);
    if (!n) continue;   // it went with the path before it
    [n.x, n.y] = spot(n);
    for (let e; out.nodes.has(nid) && (e = edgesAt(out, nid)[0]); lost++) for (const o of runOf(out, e)) if (out.edges.has(o.e.id)) removeEdge(out, o.e.id);
  }
  return { net: out, lost };
}

function planPath(net, terrain, a, b, kind, bends = []) {
  const len = dist(a.x, a.y, b.x, b.y);
  if (a.node && b.node && !bends.length) {
    const e = edgeBetween(net, a.node.id, b.node.id);
    if (e) {
      if (kind === "ferry" || e.kind === "ferry") return { ok: false, len, cost: 0, reason: L("Remove the existing crossing first.") };
      if (kind === "stairs") {
        const reason = e.curve ? L("A stair bridge needs a straight span.") : endsBlock(terrain, net, a, b, kind);
        if (reason) return { ok: false, len, cost: 0, reason };
      }
      const extra = Math.max(0, (pathPrice(e, kind) - pathPrice(e)) * edgeLength(net, e));
      const reason = onAvenue(terrain, net, e) ? avenueStays() : e.kind === kind ? L("This path is already there: click it with another kind of path to change it.", "Dit pad ligt er al: klik erop met een ander soort pad om het te veranderen.") : apart(e.kind) && !sameSort(kind, e.kind) ? L(`There is a ${isBridge(e.kind) ? "footbridge" : "tunnel"} here: remove it first.`, `Hier ligt een ${isBridge(e.kind) ? "loopbrug" : "tunnel"}: haal die eerst weg.`) : pathBlock(terrain, net, a, b, kind, true) ? L("There is no room to make this path wider.", "Er is geen ruimte om dit pad breder te maken.") : shiftPens(terrain, net, [e], kind).reason;
      return { ok: !reason, upgrade: e, len, cost: extra, reason };
    }
  }
  if (kind === "ferry" && bends.length) return { ok: false, len, cost: 0, reason: L("A ferry sails in a straight line.") };
  if (len < 2 && !bends.length) return { ok: false, len, cost: 0, reason: null };
  if (!bends.length && onePath(net, a, b)) return { ok: false, len, cost: 0, reason: L("This path is already there: click it with another kind of path to change it.", "Dit pad ligt er al: klik erop met een ander soort pad om het te veranderen.") };
  const pts = [a, ...bends.map(([x, y]) => ({ x, y })), b];
  let run = 0, reason = endsBlock(terrain, net, a, b, kind);
  for (let i = 1; i < pts.length; i++) {
    run += dist(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y);
    reason = reason || pathBlock(terrain, net, pts[i - 1], pts[i], kind);
  }
  // a new opening onto a field that already has one: a new point on its edge, or its own point or an edge point
  // that no path reaches yet
  const field = s => s.access ? s.access.id : s.node && (s.node.place && s.node.place.field ? s.node.id : s.node.access);
  const opens = [a, b].filter(s => field(s) && (!s.node || !edgesAt(net, s.node.id).length) &&
    openings(net, field(s)) >= (net.free?.openings[field(s)] || 1)).length;
  return { ok: !reason, len: run, cost: run * KINDS[kind].price + opens * PRICES.entry, reason, bends, opens };
}

function addNode(net, x, y) {
  const id = "n" + net.next++;
  net.nodes.set(id, { id, x, y });
  return id;
}

function addEdge(net, a, b, kind, from) {
  const old = edgeBetween(net, a, b);
  if (old) { old.kind = kind; return; }
  const id = "e" + net.next++;
  net.edges.set(id, { id, a, b, kind, oneway: null, divided: false, sign: false, ...from });
}

function splitEdge(net, e, x, y) {
  const n = addNode(net, x, y), keep = { oneway: e.oneway, divided: e.divided, shift: e.shift, sign: false, curve: e.curve, given: e.given };
  net.edges.delete(e.id);
  addEdge(net, e.a, n, e.kind, { ...keep, oneway: e.oneway ? (e.oneway === e.a ? e.a : n) : null, sign: e.sign });
  addEdge(net, n, e.b, e.kind, { ...keep, oneway: e.oneway ? (e.oneway === e.a ? n : e.b) : null });
  return n;
}

const armsAt = (net, id) => edgesAt(net, id).filter(e => e.kind !== "service");
function segmentCross(ax, ay, bx, by, cx, cy, dx, dy) {
  const r = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (Math.abs(r) < 1e-9) return null;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / r;
  const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / r;
  return t > 0 && t < 1 && u > 0 && u < 1 ? { t, x: ax + t * (bx - ax), y: ay + t * (by - ay) } : null;
}

// A path that becomes narrower than a divider needs loses its divider.
function changePathKind(edge, kind) {
  edge.kind = kind;
  if (KINDS[kind].w < DIVIDABLE) { edge.divided = false; edge.shift = 0; }
}

function changeKinds(terrain, net, edges, kind) {
  for (const [pen, x, y] of shiftPens(terrain, net, edges, kind).moves || []) { pen.x = x; pen.y = y; }
  for (const e of edges) changePathKind(e, kind);
}

function commitPath(net, terrain, a, b, plan, kind) {
  if (plan.upgrade) { changeKinds(terrain, net, [plan.upgrade], kind); return; }
  const curve = plan.bends.length ? { curve: "c" + net.next++ } : undefined;
  let from = a;
  for (const [x, y] of plan.bends) from = { node: net.nodes.get(layPath(net, terrain, from, { x, y }, kind, curve)) };
  layPath(net, terrain, from, b, kind, curve);
}

// One straight piece from a to b; returns the node it ends on.
// A bridge passes over other paths; any other path gets a junction where it crosses one, and at every point it
// runs over. A point the player laid clicks onto the new path where it can, as it would have done had the new path
// lain there first: the same paths give the same network in whatever order they are laid.
function layPath(net, terrain, a, b, kind, curve) {
  const nodeFor = s => {
    if (s.node) return s.node.id;
    // a bend that comes back to the path it left: the first end has split that path already
    if (s.edge) return splitEdge(net, net.edges.get(s.edge.id) || edgeAt(net, s.x, s.y).edge, s.x, s.y);
    const id = addNode(net, s.x, s.y);
    if (s.access) net.nodes.get(id).access = s.access.id;
    return id;
  };
  const A = nodeFor(a), B = nodeFor(b);
  const pa = net.nodes.get(A), pb = net.nodes.get(B);
  const crossings = [], ends = new Set([A, B]);
  if (!apart(kind) && kind !== "ferry") {
    for (const n of net.nodes.values()) {
      if (ends.has(n.id)) continue;
      const p = projectOnSegment(n.x, n.y, pa.x, pa.y, pb.x, pb.y);
      if (p.t <= 0 || p.t >= 1 || p.d >= KINDS[kind].w / 2) continue;
      if (movable(net, n)) { const move = planMove(net, terrain, n, p.x, p.y); if (move.ok) applyMove(net, move); }
      crossings.push({ t: p.t, node: n.id });
    }
    for (const c of crossings) ends.add(c.node);
    for (const e of net.edges.values()) {
      if (e.kind === "ferry" || apart(e.kind) || ends.has(e.a) || ends.has(e.b)) continue;
      const [c, d] = edgeEnds(net, e), hit = segmentCross(pa.x, pa.y, pb.x, pb.y, c.x, c.y, d.x, d.y);
      if (hit) crossings.push({ ...hit, e });
    }
  }
  crossings.sort((p, q) => p.t - q.t);
  let prev = A;
  for (const c of [...crossings, { node: B }]) {
    const n = c.node || splitEdge(net, net.edges.get(c.e.id), c.x, c.y);
    // a stretch that runs along a path that lies there already leaves that path as it is
    if (!edgeBetween(net, prev, n)) addEdge(net, prev, n, kind, curve);
    prev = n;
  }
  return B;
}

const edgesAt = (net, id) => [...net.edges.values()].filter(e => e.a === id || e.b === id);
// Keep the junction at ground level. At an oblique turn the near railing needs
// more clearance than the centre of the ramp. Leave a span even on short links.
function crossingSpan(net, e) {
  const [a, b] = edgeEnds(net, e), l = edgeLength(net, e);
  const end = (n, to) => {
    const ux = (to.x - n.x) / l, uy = (to.y - n.y) / l;
    let inset = n.plaza ? plazaR(n) : 0;
    for (const arm of edgesAt(net, n.id)) {
      if (!PAVED.includes(arm.kind)) continue;
      const m = net.nodes.get(arm.a === n.id ? arm.b : arm.a), d = edgeLength(net, arm);
      const cos = ((m.x - n.x) * ux + (m.y - n.y) * uy) / d;
      const half = KINDS[arm.kind].w / 2;
      const clearance = cos > 0 ? (half + cos * KINDS[e.kind].w / 2) / Math.sqrt(Math.max(0.01, 1 - cos * cos)) : half;
      inset = Math.max(inset, Math.min(half * 3, clearance));
    }
    inset = Math.min(inset, l * 0.4);
    return { x: n.x + ux * inset, y: n.y + uy * inset, inset };
  };
  const start = end(a, b), finish = end(b, a);
  return { a: start, b: finish, l: l - start.inset - finish.inset };
}
// Where a tunnel comes up: at a place, at its loose end, or where a path above ground joins it.
const isMouth = (net, n) => { const es = edgesAt(net, n.id); return es.some(e => e.kind === "tunnel") && (!!n.place || es.length === 1 || es.some(e => e.kind !== "tunnel")); };

// Remove an edge, then tidy: drop loose ends and rejoin a straight path that a removed crossing had split.
function removeEdge(net, id) {
  const e = net.edges.get(id);
  net.edges.delete(id);
  for (const nid of [e.a, e.b]) {
    const n = net.nodes.get(nid);
    if (!n || n.place) continue;
    const es = edgesAt(net, nid);
    if (es.length === 0) net.nodes.delete(nid);
    if (es.length < 2) delete n.dose;
    rejoin(net, nid);
  }
}

// A point in the middle of a straight path that nothing else meets: the two halves become one path again.
function rejoin(net, nid) {
  const n = net.nodes.get(nid), es = edgesAt(net, nid);
  if (!n || n.place || es.length !== 2 || es[0].kind !== es[1].kind || es[0].given !== es[1].given || n.access || n.plaza || n.dose || es[0].oneway || es[1].oneway) return;
  const o0 = es[0].a === nid ? es[0].b : es[0].a, o1 = es[1].a === nid ? es[1].b : es[1].a;
  const p0 = net.nodes.get(o0), p1 = net.nodes.get(o1);
  if (projectOnSegment(n.x, n.y, p0.x, p0.y, p1.x, p1.y).d >= 0.3) return;
  // a sign or a curve on one half only would be lost or spread over the whole path
  if (es[0].sign !== es[1].sign || es[0].curve !== es[1].curve) return;
  net.edges.delete(es[0].id); net.edges.delete(es[1].id); net.nodes.delete(nid);
  const s0 = (es[0].shift || 0) * (es[0].a === o0 ? 1 : -1), s1 = (es[1].shift || 0) * (es[1].a === nid ? 1 : -1);
  addEdge(net, o0, o1, es[0].kind, { divided: es[0].divided && es[1].divided, shift: s0 === s1 ? s0 : 0, given: es[0].given, sign: es[0].sign, curve: es[0].curve });
}

// May you walk along e starting at node u?
const canWalk = (e, u) => e.kind !== "service" && (!e.oneway || e.oneway === u);

// Every step you can take along an open path, as [from, to, edge, cost]; costOf(e) gives the cost of an edge, by
// default its length.
function walkSteps(net, costOf) {
  const steps = [];
  for (const e of net.edges.values()) {
    const c = costOf ? costOf(e) : e.kind === "service" ? Infinity : edgeLength(net, e);
    if (!e.oneway || e.oneway === e.a) steps.push([e.a, e.b, e, c]);
    if (!e.oneway || e.oneway === e.b) steps.push([e.b, e.a, e, c]);
  }
  return steps;
}

// Binary min-heap Dijkstra on a compact reverse-adjacency graph (CSR arrays).
function makeHeap(cap) {
  return { n: new Int32Array(Math.max(16, cap)), d: new Float64Array(Math.max(16, cap)), len: 0 };
}
function heapPush(h, node, distVal) {
  let i = h.len++;
  if (i >= h.n.length) {
    const nn = new Int32Array(h.n.length * 2), nd = new Float64Array(h.d.length * 2);
    nn.set(h.n); nd.set(h.d); h.n = nn; h.d = nd;
  }
  const hn = h.n, hd = h.d;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (hd[p] <= distVal) break;
    hn[i] = hn[p]; hd[i] = hd[p]; i = p;
  }
  hn[i] = node; hd[i] = distVal;
}
function heapPop(h) {
  const hn = h.n, hd = h.d, top = hn[0], last = --h.len;
  if (last > 0) {
    const ln = hn[last], ld = hd[last];
    let i = 0;
    for (;;) {
      const l = (i << 1) + 1, r = l + 1;
      if (l >= last) break;
      const c = r < last && hd[r] < hd[l] ? r : l;
      if (ld <= hd[c]) break;
      hn[i] = hn[c]; hd[i] = hd[c]; i = c;
    }
    hn[i] = ln; hd[i] = ld;
  }
  return top;
}

// Cost of every node to reach one of the targets, walking forward along allowed edges.
function costToTargets(net, targets, costOf) {
  const ids = [...net.nodes.keys()], n = ids.length, idx = new Map();
  for (let i = 0; i < n; i++) idx.set(ids[i], i);
  const steps = walkSteps(net, costOf), deg = new Int32Array(n);
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (s[3] < Infinity) deg[idx.get(s[1])]++;
  }
  const head = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) head[i + 1] = head[i] + deg[i];
  const m = head[n], to = new Int32Array(m), wt = new Float64Array(m), cur = head.slice(0, n);
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i], c = s[3];
    if (c < Infinity) { const p = cur[idx.get(s[1])]++; to[p] = idx.get(s[0]); wt[p] = c; }
  }
  const distArr = new Float64Array(n).fill(Infinity), h = makeHeap(n);
  for (const t of targets) {
    const ti = idx.get(t);
    if (ti !== undefined && distArr[ti] > 0) { distArr[ti] = 0; heapPush(h, ti, 0); }
  }
  while (h.len) {
    const ud = h.d[0], u = heapPop(h);
    if (ud > distArr[u]) continue;
    for (let p = head[u], end = head[u + 1]; p < end; p++) {
      const v = to[p], nd = ud + wt[p];
      if (nd < distArr[v]) { distArr[v] = nd; heapPush(h, v, nd); }
    }
  }
  const d = new Map();
  for (let i = 0; i < n; i++) if (distArr[i] < Infinity) d.set(ids[i], distArr[i]);
  return d;
}

// Every required trip needs a route without steps, including the way back.
// Share the nodes and edges so both groups walk in the very same crowd.
function stepFreeNetwork(net) {
  for (const e of net.edges.values()) if (e.kind === "stairs")
    return { ...net, edges: new Map([...net.edges].filter(([, edge]) => edge.kind !== "stairs")) };
  return net;
}

// Lightweight read-only graph index for unweighted reachability and undirected component queries
// on a fixed network snapshot (built once per looseFacilities pass or cached per game.gen in build mode).
function buildConnectivity(net, allowSteps = false) {
  if (!allowSteps) net = stepFreeNetwork(net);
  const access = new Map(), rev = new Map(), reachTo = new Map();
  let undir = null, deg = null;
  const push = (map, k, v) => { let a = map.get(k); if (!a) map.set(k, a = []); a.push(v); };
  for (const n of net.nodes.values()) {
    push(access, n.id, n.id);
    if (n.access) push(access, n.access, n.id);
  }
  for (const e of net.edges.values()) {
    if (e.kind === "service") continue;
    if (!e.oneway || e.oneway === e.a) push(rev, e.b, e.a);
    if (!e.oneway || e.oneway === e.b) push(rev, e.a, e.b);
  }
  function ensureUndir() {
    if (undir) return;
    undir = new Map(); deg = new Map();
    for (const e of net.edges.values()) {
      deg.set(e.a, (deg.get(e.a) || 0) + 1);
      deg.set(e.b, (deg.get(e.b) || 0) + 1);
      if (e.kind === "service") continue;
      push(undir, e.a, e.b);
      push(undir, e.b, e.a);
    }
  }
  function reachSet(toIds) {
    const key = toIds.length === 1 ? toIds[0] : toIds.join("\0");
    let seen = reachTo.get(key);
    if (seen) return seen;
    seen = new Set();
    const todo = [];
    for (let i = 0; i < toIds.length; i++) {
      const list = access.get(toIds[i]);
      if (list) for (let j = 0; j < list.length; j++) {
        const nid = list[j];
        if (!seen.has(nid)) { seen.add(nid); todo.push(nid); }
      }
    }
    while (todo.length) {
      const u = todo.pop(), prev = rev.get(u);
      if (prev) for (let i = 0; i < prev.length; i++) {
        const v = prev[i];
        if (!seen.has(v)) { seen.add(v); todo.push(v); }
      }
    }
    reachTo.set(key, seen);
    return seen;
  }
  function canReach(fromIds, toIds, via) {
    if (via) return canReach(fromIds, [via]) && canReach([via], toIds);
    const seen = reachSet(toIds);
    for (let i = 0; i < fromIds.length; i++) {
      const list = access.get(fromIds[i]);
      if (list) for (let j = 0; j < list.length; j++) if (seen.has(list[j])) return true;
    }
    return false;
  }
  function over(starts) {
    ensureUndir();
    const seen = new Set(starts), todo = [...seen];
    while (todo.length) {
      const u = todo.pop(), next = undir.get(u);
      if (next) for (let i = 0; i < next.length; i++) {
        const v = next[i];
        if (!seen.has(v)) { seen.add(v); todo.push(v); }
      }
    }
    return seen;
  }
  const hasEdge = id => { ensureUndir(); return (deg.get(id) || 0) > 0; };
  const accessOf = id => access.get(id) || [];
  return { net, access, hasEdge, canReach, over, accessOf };
}

// Every node the paths join to the given nodes, whichever way they run; emergency routes do not count.
function reachOver(net, starts) {
  return buildConnectivity(net).over(starts);
}
// Where a short straight path joins one of the nodes `from` (node ids) to the paths among `nodes` (a set of node
// ids): { from: [x, y], to: [x, y], d }, the nearest such path that can be built, or else the nearest of all with
// blocked: true. null when those nodes have no path.
function nearestJoin(terrain, net, nodes, from) {
  const tries = [];
  for (const e of net.edges.values()) {
    if (e.kind === "service" || e.kind === "stairs" || !nodes.has(e.a)) continue;
    const [c, d] = edgeEnds(net, e), l = dist(c.x, c.y, d.x, d.y), n = Math.max(1, Math.ceil(l / 4));
    for (const id of from) {
      const o = net.nodes.get(id), q = projectOnSegment(o.x, o.y, c.x, c.y, d.x, d.y);
      // the nearest point of the path, and points every few metres along it, in case a building is in the way
      for (const t of [q.t, ...Array.from({ length: n + 1 }, (_, i) => i / n)]) {
        const x = c.x + (d.x - c.x) * t, y = c.y + (d.y - c.y) * t;
        tries.push({ o, e, t, x, y, d: dist(o.x, o.y, x, y) });
      }
    }
  }
  if (!tries.length) return null;
  tries.sort((p, q) => p.d - q.d);
  for (const c of tries.slice(0, 60)) {
    // a drag that ends there joins what it snaps to: a white dot or junction close by rather than the path itself
    const end = snapPoint(net, c.x, c.y, SNAP * 2);
    if (!nodes.has(end.node ? end.node.id : end.edge ? end.edge.a : null)) continue;
    if (!pathBlock(terrain, net, { x: c.o.x, y: c.o.y, node: c.o }, end, "narrow")) return { from: [c.o.x, c.o.y], to: [end.x, end.y], d: dist(c.o.x, c.o.y, end.x, end.y) };
  }
  return { from: [tries[0].o.x, tries[0].o.y], to: [tries[0].x, tries[0].y], d: tries[0].d, blocked: true };
}

// Whether people bound for a food court can use a stall instead: a flow to the court can walk there, and from there they
// can reach everywhere the people of the court go afterwards, and a way home.
// The same holds for a screen: whoever watches there can go where the audience of the stage goes afterwards.
function stallServes(terrain, net, id, court, graph = null) {
  const reach = graph ? (a, b) => graph.canReach(a, b) : (a, b) => connected(net, a, b);
  return terrain.flows.some(f => f.to === court.id && reach([f.via || f.from], [id])) &&
    nextFrom(terrain, net, court).every(to => reach([id], [to])) && reach([id], departureGates(terrain, court.id));
}
// The places the people of a food court or stage walk on to.
const nextFrom = (terrain, net, court) => terrain.flows.filter(f => f.from === court.id && net.nodes.has(f.to)).map(f => f.via || f.to);

// The stage a screen shows: the one the site names (terrain.screens: { stage, from }), else the nearest one that is no pitch.
const screenStage = (terrain, place) => terrain.screens ? terrain.places.find(p => p.id === terrain.screens.stage) : terrain.places.filter(p => p.kind === "stage" && !p.pitch).reduce((a, b) => !a || dist(b.x, b.y, place.x, place.y) < dist(a.x, a.y, place.x, place.y) ? b : a, null);

// Built facilities that add nothing yet. A toilet block or shelter tent counts once a route that asks for one
// can walk there and back (as in spawn, crowd.js); a food stall once it can stand in for a food court (stallServes),
// and a big screen for the stage it shows;
// a queue pen when it stands beside a path to its place; a first-aid post once a path that joins a place passes within
// POST_LINK. Each comes as { id (the toilet's or pen's id, or the post), kind (toilet, shelter, stall, screen, pen, ehbo), reason, at: [x, y],
// join: { from, to } | null (where a short path would connect it) }. reason: none (no route on this site asks for
// it), bare (no path at its white dot), apart (its paths join no route), there or back (one-way paths block that
// way), onward (no path to a place its people walk on to, next: that place), far (a post with no path near), pen (no path beside the pen leads to its place).
function looseFacilities(terrain, net, graph = null) {
  const out = [], reached = new Map();
  graph ||= buildConnectivity(net);
  const courts = foodCourts(terrain);
  for (const kind of ["toilet", "shelter", "stall", "screen"]) {
    for (const t of net.toilets) {
      if ((t.kind || "toilet") !== kind) continue;
      // the places it stands in for: any food court, or the stage it shows
      const hosts = kind === "stall" ? courts : kind === "screen" ? [screenStage(terrain, t)].filter(Boolean) : null, key = kind + (hosts || []).map(p => p.id);
      if (!reached.has(key)) {
        const origins = [...new Set(hosts ? terrain.flows.filter(f => hosts.some(c => c.id === f.to)).map(f => f.via || f.from) : terrain.flows.filter(f => f.to === "@" + kind).map(f => f.from))];
        reached.set(key, [origins, graph.over(origins.flatMap(id => graph.accessOf(id)))]);
      }
      const [origins, area] = reached.get(key), own = graph.accessOf(t.id);
      if (hosts ? hosts.some(c => stallServes(terrain, net, t.id, c, graph)) : origins.some(o => graph.canReach([o], [t.id]) && graph.canReach([t.id], [o]))) continue;
      let reason, join = null, next;
      const about = graph.over(own), cut = (hosts || []).map(c => nextFrom(terrain, net, c).find(id => !graph.accessOf(id).some(n => about.has(n))));
      if (!origins.length) reason = "none";
      else if (own.some(id => area.has(id)) && cut.length && cut.every(Boolean)) {
        reason = "onward"; next = net.nodes.get(cut[0]).place;
        join = nearestJoin(terrain, net, graph.over(graph.accessOf(cut[0])), [...about]);
      }
      else if (own.some(id => area.has(id))) reason = origins.some(o => graph.canReach([o], [t.id])) ? "back" : "there";
      else {
        reason = own.some(id => graph.hasEdge(id)) ? "apart" : "bare";
        join = nearestJoin(terrain, net, area, [...about]);
        if (!join) { const p = origins.map(id => net.nodes.get(id)).sort((p, q) => dist(p.x, p.y, t.x, t.y) - dist(q.x, q.y, t.x, t.y))[0]; join = { from: [t.x, t.y], to: [p.x, p.y] }; }
      }
      out.push({ id: t.id, kind, reason, at: [t.x, t.y], join, next });
    }
  }
  if (net.pens.length) {
    const penCosts = new Map();
    for (const q of net.pens) {
      let cost = penCosts.get(q.place);
      if (!cost) penCosts.set(q.place, cost = costToTargets(net, [q.place]));
      if (!penLink(net, q, cost)) out.push({ id: q.id, kind: "pen", reason: "pen", at: penAt(q, q.len / 2, q.rows * PEN_ROW / 2), join: null });
    }
  }
  if (net.posts.length) {
    const placed = graph.over(terrain.places.flatMap(p => graph.accessOf(p.id)));
    for (const q of net.posts) {
      const link = edgeAt(net, q.x, q.y, POST_LINK, true);
      if (link && (link.edge.kind === "service" || placed.has(link.edge.a))) continue;
      // a post is not joined by a path of its own: the line shows the path it should stand by
      let join = null;
      for (const e of net.edges.values()) {
        if (e.kind === "service" || e.kind === "ferry" || !placed.has(e.a)) continue;
        const [c, d] = edgeEnds(net, e), p = projectOnSegment(q.x, q.y, c.x, c.y, d.x, d.y);
        if (!join || p.d < join.d) join = { from: [q.x, q.y], to: [p.x, p.y], d: p.d };
      }
      out.push({ id: q, kind: "ehbo", reason: link ? "apart" : "far", at: [q.x, q.y], join });
    }
  }
  return out;
}

// Can people get from place `from` to (any of) the places in `to`?
function connected(net, fromIds, toIds, via) {
  return buildConnectivity(net).canReach(fromIds, toIds, via);
}
