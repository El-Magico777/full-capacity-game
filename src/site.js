"use strict";

// A site of your own as plain data: what the builder (builder.js) edits, a link carries and siteTerrain turns into a
// terrain like the ones in terrains.js. Nothing here touches the page, so tools/site.cjs can check it in Node.

// ---------- A site ----------
// { id, name, size (index in SITE_SIZES), budget (euros, null: unlimited), goal (points, null: none yet),
//   places: [{ id, kind (gate, stage, food, hall), x, y, face (n, e, s, w), size (0 to 2), name? }],
//   water: [{ kind: "rect", x0, y0, x1, y1 } or { kind: "ellipse", x, y, rx, ry }], walls: [{ x0, y0, x1, y1 }],
//   paths: [{ kind, a: [x, y], b: [x, y] }]: there already when the evening starts, free for the player,
//   flows: [{ from, to, people, t0, t1 }]: people per hour of the evening clock, from minute t0 to t1 as in terrains.js }
// and, each optional, so a site from before them plays as it did:
//   startHour: the clock at minute 0 (12 without it),
//   fixed: true keeps capacity independent of crowd size. An old link keeps its original scale.
//   program: [{ name, t0, t1 }]; flow.target: { act: index, people: minimum arrivals at its start },
//   maxDensity on a stage or hall: optional audience limit in people/m²; closeAt: send the remainder home then,
//   rain: { t0, t1, seek: [{ from, people }] }: a shower, and how many people at a place run for a shelter tent,
//   train: { gate, at, people }: the last train leaves gate at minute at; people must be on it,
//   a gate's check ("fence", "approach" or "ticket") with lanes, scan (seconds per visitor) and for an approach its depth,
//   par: { cost, calm }: what one passed evening reached, a target for whoever plays the site.
//   crowd: { people, pattern }: the flows follow from these and the places (crowdFlows); without it they are set by hand.
// A gate's (x, y) is its point by the fence and face the side of the fence. Any other place's (x, y) is the middle of
// its footprint and face the side where paths join it: a stage stands on the far side of its field.
// Keep existing indices stable in saved sites and links. Place sizes are independent of map sizes.
const SITE_SIZES = [[160, 90], [220, 124], [280, 158], [480, 270], [720, 405], [1000, 562]];
const SITE_SIZE_NAMES = SITE_SIZES.map(([w, h]) => `${w} × ${h} m`);
const PLACE_SIZE_NAMES = [L("Small", "Klein"), L("Medium", "Middel"), L("Large", "Groot")];
// per kind and size: across (along the stage, the stalls or the front of the hall) and deep, in metres
const SITE_FOOTPRINTS = { stage: [[26, 20], [40, 28], [56, 40]], food: [[20, 9], [28, 11], [36, 14]], hall: [[30, 22], [44, 30], [56, 38]] };
const SITE_FACES = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
const SITE_COLORS = { gate: ["#2f6fdc", "#12a0a0", "#64748b", "#0f766e", "#4f46e5"], stage: ["#e0457b", "#8b5cf6", "#f59e0b", "#0ea5e9"],
  food: ["#e8833a", "#ca8a04"], hall: ["#e0457b", "#8b5cf6", "#f59e0b", "#0ea5e9"] };
const PROGRAM_COLORS = ["#e0457b", "#8b5cf6", "#f59e0b", "#0ea5e9", "#10b981", "#ef4444", "#6366f1", "#14b8a6"], RAIN_COLOR = "#5b8fb0";
const PROGRAM_MAX = 8;
// A new site uses fixed capacity: one simulated walker is always two people.
// Sites shared before this option keep their original scale until the maker opts in:
// on a crowd past
// SITE_SMOOTH simulated visitors exactly as many as keeps the evening at that number, so a huge crowd still plays.
// The scale grows evenly with the crowd: a few people more never make the same path carry a step more. A site holds
// SITE_MOST people at most: past that a jam takes many minutes to work out, as the simulation slows down with every
// visitor that stands in it.
const SITE_HEADS_MIN = 2, SITE_HEADS_MAX = 24, SITE_SMOOTH = 3000, SITE_MOST = SITE_SMOOTH * SITE_HEADS_MAX;
const PEOPLE_MAX = 500000;   // per hour: what a flow may hold
// Ticket scans at a gate: at the fence (queue outside it), after an approach from the stop (queue on the approach) or
// as a ticket check at the end of a route (queue on the player's paths). The numbers a new check starts with.
const GATE_CHECKS = ["fence", "approach", "ticket"];
const CHECK_START = { lanes: 4, scan: 2, depth: 30 }, LANES_MAX = 10, SCAN_RANGE = [0.5, 8], DEPTH_RANGE = [12, 80];
const SHELTER_WINDOW = 0.5;   // minutes of the evening in which the people who seek shelter set off

const half = v => Math.round(v * 2) / 2, tenth = v => Math.round(v * 10) / 10;
const cleanName = text => text.replace(/[<>&"']/g, "").slice(0, 40);
const siteSize = site => SITE_SIZES[site.size];
// On larger sites leave room for a wide path spanning the map.
const siteBudget = size => size < 3 ? 15000 : Math.ceil(SITE_SIZES[size][0] * KINDS.wide.price / 500) * 500;
const placeIn = (site, id) => site.places.find(p => p.id === id);
// how many people come in over the evening: whoever walks in through a gate
const siteCrowd = site => site.flows.reduce((n, f) => n + ((placeIn(site, f.from) || {}).kind === "gate" ? f.people * (f.t1 - f.t0) / 5 : 0), 0);
const siteHeads = site => site.fixed ? SITE_HEADS_MIN : Math.min(SITE_HEADS_MAX, Math.max(SITE_HEADS_MIN, siteCrowd(site) / SITE_SMOOTH));
const perHourAt = heads => 60 / 12 * heads;   // PER_HOUR at that scale
// people who walk a flow between minutes t0 and t1 of the evening
const flowPeople = (f, t0 = 0, t1 = EVENING_MINUTES) => f.people * Math.max(0, Math.min(f.t1, t1) - Math.max(f.t0, t0)) / 5;
const TRAIN_EPS = 1e-9;
// Smallest simulated-visitor count that represents at least `people` visitors at scale `heads`.
const trainMinimum = (people, heads) => Math.max(1, Math.ceil(people / heads - TRAIN_EPS));
// Effective train minimum in displayed people, matching heads(train.minimum) in goalText (ui-core.js).
const trainEffective = (people, heads) => Math.round(trainMinimum(people, heads) * heads);
// Smallest valid integer train minimum at scale `heads` (keeps one simulated visitor reachable on non-integer scales).
const trainFloor = heads => Math.floor(heads + TRAIN_EPS);
// People and simulated visitors heading to the train gate before departure.
function trainComing(site, gate, leaves, heads = siteHeads(site)) {
  let people = 0, visitors = 0;
  for (const f of site.flows) {
    if (f.to !== gate || f.from === gate || f.people <= 0 || f.t1 <= f.t0) continue;
    const from = placeIn(site, f.from);
    if (!from || isTicket(from)) continue;
    const n = flowPeople(f, 0, leaves);
    people += n;
    visitors += Math.floor(n / heads + TRAIN_EPS);
  }
  return { people, visitors };
}
// people a gate with this check lets through per hour on the evening clock: lanes × visitors per scan, at this scale
const scanPerHour = (g, heads) => g.lanes * 300 * heads / g.scan;
const isTicket = p => p && p.kind === "gate" && p.check === "ticket";
const clockOf = site => minute => clockText(minute, site.startHour ?? 12);

// The side of the fence nearest to (x, y), and the gate's point there: 4 m inside, as on the sites of the game.
function gateSpot(x, y, w, h) {
  const face = [["w", x], ["e", w - x], ["n", y], ["s", h - y]].reduce((a, b) => b[1] < a[1] ? b : a)[0];
  const along = (v, max) => half(Math.max(8, Math.min(max - 8, v)));
  return { face, x: face === "w" ? 4 : face === "e" ? w - 4 : along(x, w), y: face === "n" ? 4 : face === "s" ? h - 4 : along(y, h) };
}

// A place's own name, or one from its kind: entrances by their side of the site.
function siteName(site, p) {
  if (p.name) return p.name;
  const same = site.places.filter(q => q.kind === p.kind && (p.kind !== "gate" || q.face === p.face)), n = same.indexOf(p) + 1, more = n > 1 ? ` ${n}` : "";
  if (p.kind === "gate") return L(`${{ n: "North", e: "East", s: "South", w: "West" }[p.face]} entrance${more}`, `Ingang ${{ n: "noord", e: "oost", s: "zuid", w: "west" }[p.face]}${more}`);
  if (p.kind === "stage") return n === 1 ? L("Main stage", "Hoofdpodium") : L(`Stage ${n}`, `Podium ${n}`);
  if (p.kind === "food") return L(`Food court${more}`, `Eetplein${more}`);
  return L(`Hall ${n}`, `Hal ${n}`);
}

// A rectangle round (x, y): `along` metres in the direction of face d, `across` metres the other way.
const rectAt = (x, y, [dx], along, across) => dx ? { x0: x - along / 2, y0: y - across / 2, x1: x + along / 2, y1: y + across / 2 } : { x0: x - across / 2, y0: y - along / 2, x1: x + across / 2, y1: y + along / 2 };

// The place of the terrain for a place of the site. A gate with an approach stands `depth` metres inside the fence,
// with the stop where people arrive at the fence (stop) and the strip the approach path covers (lead).
function placeOf(site, p) {
  const same = site.places.filter(q => q.kind === p.kind), colors = SITE_COLORS[p.kind], d = SITE_FACES[p.face], [dx, dy] = d;
  const place = { id: p.id, kind: p.kind, name: siteName(site, p), color: colors[same.indexOf(p) % colors.length] };
  if (p.maxDensity) place.maxDensity = p.maxDensity;
  if (p.kind === "gate") {
    const scans = p.check ? { scan: p.scan, lanes: p.lanes, ...(p.check === "ticket" ? { checkIn: true } : {}) } : {};
    if (p.check !== "approach") return { ...place, ...scans, x: p.x, y: p.y, label: dx ? [p.x - dx * 7, p.y - 7] : [p.x + 13, p.y - dy * 3] };
    const x = tenth(p.x - dx * p.depth), y = tenth(p.y - dy * p.depth), lead = rectAt((p.x + x) / 2, (p.y + y) / 2, d, p.depth, 8);
    return { ...place, ...scans, name: L(`${place.name} · Scanners`), x, y, label: dx ? [x - dx * 7, y - 7] : [x + 13, y - dy * 3], stop: [p.x, p.y], lead };
  }
  const [across, deep] = SITE_FOOTPRINTS[p.kind][p.size], box = rectAt(p.x, p.y, d, deep, across);
  const out = gap => [p.x + dx * (deep / 2 + gap), p.y + dy * (deep / 2 + gap)], [x, y] = out(p.kind === "food" ? 3 : 4);
  if (p.kind === "stage") return { ...place, x, y, label: [p.x, p.y], field: box, stage: rectAt(...out(-7 - deep), d, 8, across + 4) };
  return { ...place, x, y, label: out(-4 - deep), area: box, ...(p.kind === "food" ? { serve: 6, counters: 3 } : {}) };
}
// What a place covers, with a little room round its point (and its stop).
const pointBox = ([x, y]) => ({ x0: x - 2, y0: y - 2, x1: x + 2, y1: y + 2 });
const footprint = q => [q.field, q.stage, q.area, q.lead, pointBox([q.x, q.y]), q.stop && pointBox(q.stop)].filter(Boolean);
// points every two metres or less over a rectangle, edges included
function samples(r) {
  const nx = Math.max(1, Math.ceil((r.x1 - r.x0) / 2)), ny = Math.max(1, Math.ceil((r.y1 - r.y0) / 2)), pts = [];
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) pts.push([r.x0 + (r.x1 - r.x0) * i / nx, r.y0 + (r.y1 - r.y0) * j / ny]);
  return pts;
}
const overlap = (a, b, m) => a.x0 < b.x1 + m && b.x0 < a.x1 + m && a.y0 < b.y1 + m && b.y0 < a.y1 + m;

// Why a place cannot stand where it is, or null.
function placeTrouble(site, p) {
  const [w, h] = siteSize(site), q = placeOf(site, p), rects = footprint(q), pts = rects.flatMap(samples);
  if (rects.some(r => r.x0 < 0 || r.y0 < 0 || r.x1 > w || r.y1 > h)) return L(`${q.name} is outside the site.`, `${q.name} staat buiten het terrein.`);
  if (pts.some(([x, y]) => inWater(site, x, y, 0.5))) return L(`${q.name} is in the water.`, `${q.name} staat in het water.`);
  if (pts.some(([x, y]) => inBuilding(site, x, y, 0.5))) return L(`${q.name} is on a building.`, `${q.name} staat op een gebouw.`);
  const other = site.places.find(o => o !== p && footprint(placeOf(site, o)).some(a => rects.some(b => overlap(a, b, 2))));
  return other ? L(`${q.name} is in the way of ${siteName(site, other)}.`, `${q.name} staat in de weg van ${siteName(site, other)}.`) : null;
}

// Why a laid path cannot be like this, or null: at its width it may not run into water or a building.
function pathTrouble(site, { kind, a, b }) {
  const n = Math.max(1, Math.ceil(dist(...a, ...b))), m = KINDS[kind].w / 2;
  for (let k = 0; k <= n; k++) {
    const x = a[0] + (b[0] - a[0]) * k / n, y = a[1] + (b[1] - a[1]) * k / n;
    if (inWater(site, x, y, m)) return L("That path would run into the water.");
    if (inBuilding(site, x, y, m)) return L("That path would run into a building.");
  }
  return null;
}

// Why water or a building cannot go there, or null: it may not cover a place or a path.
function shapeTrouble(site, shape) {
  const probe = shape.kind ? { water: [shape], walls: [] } : { water: [], walls: [shape] }, hit = (x, y, m) => inWater(probe, x, y, m) || inBuilding(probe, x, y, m);
  for (const p of site.places) {
    const q = placeOf(site, p);
    if (footprint(q).flatMap(samples).some(([x, y]) => hit(x, y, 0.5))) return L(`${q.name} is in the way.`, `${q.name} staat in de weg.`);
  }
  for (const { kind, a, b } of site.paths) {
    const n = Math.ceil(dist(...a, ...b));
    for (let k = 0; k <= n; k++) if (hit(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, KINDS[kind].w / 2)) return L("A path runs there: remove it first, or go around it.", "Daar loopt een pad: haal het eerst weg, of ga eromheen.");
  }
  return null;
}

// FNV-1a of a text, short.
function hashText(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
// The ground a player's paths lie on: they stay with the site as long as this stays the same. An approach is ground:
// its path is there when the evening starts.
const groundKey = site => hashText(JSON.stringify([site.size, site.places.map(({ id, kind, x, y, face, size, check, depth }) => [id, kind, x, y, face, size, ...(check === "approach" ? [depth] : [])]), site.water, site.walls, site.paths]));
// One version of a site: everything that decides how an evening on it goes and whether it passes. Names and par do not
// count, nor where the site came from, so the same site from a link is the same version.
const siteVersion = site => hashText(JSON.stringify([groundKey(site), site.places.map(p => [p.check || "", p.lanes || 0, p.scan || 0]),
  site.flows.map(f => [f.from, f.to, f.people, f.t0, f.t1]), site.startHour ?? 12, (site.program || []).map(s => [s.t0, s.t1]),
  site.rain || null, site.train || null, site.budget, site.goal, ...(site.fixed ? ["fixed"] : []),
  ...site.places.flatMap(p => p.maxDensity ? [[p.id, p.maxDensity]] : []),
  ...site.flows.flatMap((f, i) => f.target ? [[i, f.target.act, f.target.people]] : []),
  ...(site.closeAt == null ? [] : [["close", site.closeAt]])]));

// A scheduled departure is not a second audience. Only the remaining crowd
// goes home automatically. Toilet and shelter visits are round trips.
const lastPlanned = site => Math.max(0, ...site.flows.filter(f => f.people > 0).map(f => f.t1),
  site.rain?.seek.some(s => s.people > 0) ? site.rain.t0 + SHELTER_WINDOW : 0);
// Do not send spectators home before a programmed performance on a new site.
// The maker can still override the time; old links retain their timing.
const closingAt = site => Math.max(lastPlanned(site), site.closeAt ??
  (site.fixed && site.program?.length ? Math.max(...site.program.map(a => a.t1)) : 0));
function homePlan(site) {
  const close = closingAt(site);
  if (site.train && close >= site.train.at) return [];
  return site.places.filter(p => p.kind !== "gate").map(p => ({
    from: p.id, name: siteName(site, p), at: close,
    people: Math.round(site.flows.reduce((n, f) => n + (f.to === p.id ? flowPeople(f)
      : f.from === p.id && f.to !== "@toilet" ? -flowPeople(f) : 0), 0)),
  })).filter(f => f.people > 0);
}

// The program on the timeline: the maker's acts, the lineup of the crowd, or one show from when the first crowd has
// arrived until people leave. A shower stands on it too.
function siteShows(site, places, flows) {
  const rain = site.rain ? [{ name: L("Rain", "Bui"), t0: site.rain.t0, t1: site.rain.t1, color: RAIN_COLOR }] : [];
  if (site.program?.length) return [...site.program.map((s, i) => ({ name: s.name, t0: s.t0, t1: s.t1, color: PROGRAM_COLORS[i % PROGRAM_COLORS.length] })), ...rain];
  // the lineup the crowd made: a headliner plays only on its stage
  if (site.crowd && flows.length) return [...crowdActs(site), ...rain];
  const stages = new Set(places.filter(p => p.kind === "stage" || p.kind === "hall").map(p => p.id));
  const into = flows.filter(f => stages.has(f.to)), t0 = Math.max(0, Math.min(...into.map(f => f.t1)) - 0.5);
  if (!into.length) return rain;
  const after = flows.filter(f => stages.has(f.from) && f.t0 > t0).map(f => f.t0);
  return [{ name: L("Main act", "Hoofdact"), t0, t1: after.length ? Math.min(...after) : Math.max(t0 + 0.25, closingAt(site)) }, ...rain];
}

// The tools of a custom site: all of them, and the shelter tent when it rains.
const siteTools = site => ["narrow", ...SITE_TOOLSET.available.filter(k => k !== "narrow" && (k !== "stall" || site.places.some(p => p.kind === "food")) && (k !== "screen" || site.places.some(p => p.kind === "stage"))), ...(site.rain ? ["shelter"] : [])];

// Count complete simulated visitors, just as release and the result do.
// This is an upper bound on departures, not a promise of on-time arrivals.
function arrivalWindow(site, f, heads = siteHeads(site)) {
  const act = f.target && site.program?.[f.target.act];
  if (!act) return null;
  const available = Math.floor(flowPeople(f, 0, act.t0) / heads + TRAIN_EPS);
  const minimum = trainMinimum(f.target.people, heads);
  // A transfer can only use groups actually supplied by earlier waves.
  // Ignore walking time and other exits: this is deliberately optimistic.
  // Keep old links' timings, which weren't released in complete waves.
  const until = Math.min(f.t1, act.t0);
  const supply = site.fixed && placeIn(site, f.from)?.kind !== "gate"
    ? site.flows.reduce((n, g) => n + (g.to === f.from ? Math.floor(flowPeople(g, 0, until) / heads + TRAIN_EPS) : 0), 0)
    : available;
  return { act, available, minimum, supply, limit: Math.round(Math.min(available, supply) * heads), need: Math.round(minimum * heads) };
}

function siteScale(site) {
  const heads = siteHeads(site);
  const capacity = n => fmt(KINDS.wide.cap * perHourAt(n));
  if (site.fixed) return L(`Fixed capacity: ${fmt(KINDS.narrow.cap * perHourAt(heads))} people/hour on a path, ${capacity(heads)} on a wide path. Adding people does not add space.`);
  return heads > SITE_HEADS_MIN
    ? L(`Legacy scale · wide path ${capacity(heads)}/hour. Fixed capacity would keep it at ${capacity(SITE_HEADS_MIN)}/hour.`)
    : L(`Legacy scale · wide path ${capacity(heads)}/hour. Above ${fmt(SITE_SMOOTH * SITE_HEADS_MIN)} visitors, capacity grows with the crowd.`);
}

// The builder, opening card and HUD all need to recognise a standalone
// act goal, even when the maker has not set a score to beat.
function arrivalGoal(site) {
  if (!site) return "";
  const targets = site.flows.filter(f => f.target);
  if (!targets.length) return "";
  if (targets.length > 1) return L(`${targets.length} arrival goals`, `${targets.length} aankomstdoelen`);
  const target = targets[0].target, act = site.program?.[target.act];
  if (!act) return "";
  const time = clockText(act.t0, site.startHour ?? 12);
  const need = fmt(trainEffective(target.people, siteHeads(site)));
  return L(`${need} by ${time}`, `${need} uiterlijk ${time}`);
}

// Scores still count as feedback, but the arrival meter must show the
// condition that decided the outcome. Never add visitors across two acts.
function arrivalMeter(routes, heads) {
  const targets = routes.filter(r => r.flow.target);
  if (!targets.length) return null;
  if (targets.length > 1) return {
    have: targets.filter(r => r.onTime >= r.flow.target.minimum).length, need: targets.length,
  };
  const route = targets[0];
  return { have: Math.round(route.onTime * heads), need: route.flow.target.people, route };
}

function siteTerrain(site) {
  const [w, h] = siteSize(site), heads = siteHeads(site), places = site.places.map(p => placeOf(site, p)), ids = new Set(places.map(p => p.id)), clock = clockOf(site);
  const flows = site.flows.filter(f => ids.has(f.from) && (ids.has(f.to) || f.to === "@toilet") && f.from !== f.to && f.people > 0 && f.t1 > f.t0)
    .map(f => {
      const flow = { from: f.from, to: f.to, rate: f.people / perHourAt(heads), t0: f.t0, t1: f.t1 };
      const act = f.target && site.program?.[f.target.act];
      if (act) flow.target = { name: act.name, at: act.t0, people: trainEffective(f.target.people, heads),
        planned: Math.floor(flowPeople(f) / heads + TRAIN_EPS), minimum: trainMinimum(f.target.people, heads) };
      return flow;
    });
  const shows = siteShows(site, places, flows);
  // whoever seeks shelter sets off when the rain starts, and is scored against a short dash on a site of this size
  const rain = site.rain && { t0: site.rain.t0, t1: site.rain.t1 }, within = Math.max(16, Math.round(w / 8));
  if (rain) for (const s of site.rain.seek) if (ids.has(s.from) && s.people > 0)
    flows.push({ from: s.from, to: "@shelter", rate: s.people / heads / SHELTER_WINDOW, t0: rain.t0, t1: rain.t0 + SHELTER_WINDOW, within });
  // an approach: the stop at the fence is where people arrive and leave, the scanners stand at its far end
  const given = [], stops = [];
  for (const q of places) if (q.stop) {
    const id = q.id + "-arrival";
    stops.push({ id, kind: "gate", name: siteName(site, placeIn(site, q.id)), x: q.stop[0], y: q.stop[1], color: q.color, label: [q.stop[0], q.stop[1]] });
    q.approach = id;
    given.push({ tool: "wide" }, [q.stop, [q.x, q.y]]);
    for (const [i, f] of flows.entries()) flows[i] = f.from === q.id ? { ...f, from: id, via: q.id } : f.to === q.id ? { ...f, to: id, via: q.id, outbound: true } : f;
  }
  const train = site.train && placeIn(site, site.train.gate)?.kind === "gate" && !isTicket(placeIn(site, site.train.gate)) && { gate: placeOf(site, placeIn(site, site.train.gate)).stop ? site.train.gate + "-arrival" : site.train.gate, at: site.train.at, minimum: trainMinimum(site.train.people, heads) };
  const all = [...places, ...stops];
  if (train) { const i = all.findIndex(p => p.id === train.gate); all[i] = { ...all[i], transport: "station" }; }
  const crowd = fmt(siteCrowd(site)), gates = places.filter(p => p.kind === "gate" && !p.checkIn).length, tools = siteTools(site);
  const story = [site.about || L(`A site someone built. ${crowd} people come in through ${gates === 1 ? "one entrance" : `${gates} entrances`}. Lay the paths so everyone gets where they are going, and nobody faints.`,
    `Een terrein dat iemand zelf maakte. ${crowd} mensen komen binnen door ${gates === 1 ? "één ingang" : `${gates} ingangen`}. Leg de paden zo dat iedereen aankomt en niemand flauwvalt.`)];
  if (site.program?.length) story.push(L(`On the program: ${site.program.map(s => `${s.name} at ${clock(s.t0)}`).join(", ")}.`));
  for (const f of flows) if (f.target) {
    const target = f.target;
    story.push(L(`${fmt(target.people)} from ${all.find(p => p.id === f.from).name} must reach ${all.find(p => p.id === f.to).name} by ${target.name} at ${clock(target.at)}.`));
  }
  if (rain) story.push(L(`Rain falls from ${clock(rain.t0)} to ${clock(rain.t1)}. People run for the nearest shelter tent with room.`));
  if (train) story.push(L(`The last train leaves ${siteName(site, placeIn(site, site.train.gate))} at ${clock(site.train.at)}.`));
  return {
    id: `site-${site.id}-${groundKey(site)}`, custom: true, site, name: site.name, w, h, heads, startHour: site.startHour ?? 12,
    budget: site.budget ?? Infinity, goal: site.goal, tools, toolset: { available: tools, added: [] }, hints: [],
    places: all, water: site.water, walls: site.walls, given: [...given, ...site.paths.flatMap(p => [{ tool: p.kind }, [p.a, p.b]])],
    flows, shows, closeAt: closingAt(site), homePlan: homePlan(site), ...(rain ? { rain } : {}), ...(train ? { train } : {}),
    story: story.join(" "),
    tool: { text: L("Every tool is there. The paths that are already there are free; making them wider costs money.", "Al het gereedschap is er. De paden die er al liggen zijn gratis; breder maken kost geld.") },
  };
}

// About how many people stand at a place at minute t: who walked to it before then, less who left it.
const standingAt = (site, id, t) => site.flows.reduce((n, f) => n + (f.to === id ? flowPeople(f, 0, t) : f.from === id ? -flowPeople(f, 0, t) : 0), 0);

// ---------- The crowd in one number ----------
// site.crowd: { people, pattern } makes the flows of a festival day from the places. People come in through the
// entrance nearest where they head first; stages, halls and ticket checks draw them by size, and every entrance gets
// someone. The day is a lineup of acts on every stage. At each changeover part of every audience walks on to another
// stage or hall, and food courts draw a share that comes back to the same stage or another one. The last act is the
// headliner on the biggest stage, where most of the crowd wants to be once. Some people leave halfway. A bigger crowd
// gets a fuller lineup: more acts, so more changeovers to walk. The maker's own program, if any, gives the acts instead.
// The pattern decides when people come and go and how restless they are. Without site.crowd the maker sets every flow
// by hand. The same site always gets the same flows, so a link only needs site.crowd.
// Per pattern, in minutes of the evening: arrive, the span of the acts and leave; as shares of an audience at a
// changeover: hop to another stage, run for food, follow the headliner; and who leaves halfway (early).
const CROWD_PATTERNS = {
  steady: { name: L("Steady"), text: L("People drift in all afternoon. At each changeover some switch stage or get food, and a few go home early."),
    arrive: [0, 9], show: [2, 15], leave: [14, 19.5], hop: 0.25, food: 0.2, headliner: 0.35, early: 0.12 },
  peaks: { name: L("Peaks"), text: L("Everyone comes early. Each changeover is a rush: many switch stage or run for food at once, and all leave together."),
    arrive: [0.5, 4], show: [4, 16], leave: [16, 17.5], hop: 0.45, food: 0.35, headliner: 0.6, early: 0.03 },
  late: { name: L("Late"), text: L("Nobody is early: the crowd turns up just before the first act and leaves in one go after the headliner."),
    arrive: [4.5, 6.5], show: [6.5, 17], leave: [17, 18], hop: 0.3, food: 0.25, headliner: 0.5, early: 0 },
  hop: { name: L("Stage hop"), text: L("Restless fans: at every changeover most of each audience moves on to another stage, a hall or a food court."),
    arrive: [0, 6], show: [3, 16], leave: [15, 19], hop: 0.6, food: 0.25, headliner: 0.45, early: 0.08 },
};
const CROWD_START = { people: 4000, pattern: "steady" };
// A bigger crowd gets a fuller lineup.
const crowdActCount = people => people < 5000 ? 2 : people < 20000 ? 3 : people < 45000 ? 4 : 5;
const crowdWeight = p => isTicket(p) ? 2 : [1, 2, 4][p.size] || 1;
// The stage or hall people stay at, and of those the biggest: the stage of the headliner.
const crowdStays = site => site.places.filter(p => p.kind === "stage" || p.kind === "hall");
const headlinerStage = site => crowdStays(site).reduce((a, b) => !a || crowdWeight(b) > crowdWeight(a) || (crowdWeight(b) === crowdWeight(a) && a.kind === "hall" && b.kind === "stage") ? b : a, null);
// The acts of the day: the maker's program, or as many acts as the crowd gets, evenly over the show. The last is the
// headliner: only the biggest stage plays it.
function crowdActs(site) {
  if (site.program?.length) return [...site.program].sort((a, b) => a.t0 - b.t0);
  const [s0, s1] = CROWD_PATTERNS[site.crowd.pattern].show, n = crowdActCount(site.crowd.people), span = (s1 - s0) / n;
  const quarter = v => Math.round(v * 4) / 4, main = headlinerStage(site);
  return Array.from({ length: n }, (_, i) => ({ name: i === n - 1 && main ? L("Headliner") : L(`Act ${i + 1}`),
    t0: quarter(s0 + i * span), t1: quarter(s0 + (i + 1) * span - 0.5), ...(i === n - 1 && main ? { color: placeOf(site, main).color } : {}) }));
}
function crowdFlows(site) {
  const { people, pattern } = site.crowd, plan = CROWD_PATTERNS[pattern];
  const gates = site.places.filter(p => p.kind === "gate" && !isTicket(p));
  let mains = site.places.filter(p => p.kind === "stage" || p.kind === "hall" || isTicket(p));
  let foods = site.places.filter(p => p.kind === "food");
  if (!mains.length) [mains, foods] = [foods, []];
  if (!gates.length || !mains.length || people <= 0) return [];
  const away = p => (a, b) => dist(p.x, p.y, a.x, a.y) - dist(p.x, p.y, b.x, b.y);
  const nearest = (p, list) => list.filter(q => q !== p).sort(away(p));
  const total = mains.reduce((n, p) => n + crowdWeight(p), 0);
  const come = new Map(mains.map(p => [p.id, people * crowdWeight(p) / total]));
  const via = new Map(mains.map(p => [p.id, [nearest(p, gates)[0]]]));
  for (const g of gates) if (![...via.values()].some(list => list.includes(g))) via.get(nearest(g, mains)[0].id).push(g);
  // one flow per route and window: what walks the same way at the same time adds up
  const flows = [], same = new Map(), end = EVENING_MINUTES;
  const walk = (from, to, n, [t0, t1]) => {
    t0 = Math.min(t0, end - 0.25); t1 = Math.min(Math.max(t1, t0 + 0.25), end);
    const rate = Math.floor(n * 5 / (t1 - t0)), key = [from, to, t0, t1].join();
    if (from === to || rate <= 0) return;
    if (same.has(key)) same.get(key).people += rate;
    else { const f = { from, to, people: rate, t0, t1 }; same.set(key, f); flows.push(f); }
  };
  const [a0, a1] = plan.arrive;
  for (const p of mains) for (const g of via.get(p.id)) walk(g.id, p.id, come.get(p.id) / via.get(p.id).length, plan.arrive);
  const stay = mains.filter(p => !isTicket(p));
  if (!stay.length) return flows;
  // who stands at a place at minute t: whoever has come by then, and what the day has moved there so far
  const moved = new Map(stay.map(p => [p.id, 0]));
  const present = (p, t) => Math.max(0, come.get(p.id) * Math.min(1, Math.max(0, (t - a0) / (a1 - a0))) + moved.get(p.id));
  const shift = (from, to, n) => { moved.set(from.id, moved.get(from.id) - n); moved.set(to.id, moved.get(to.id) + n); };
  const acts = crowdActs(site), main = stay.includes(headlinerStage(site)) ? headlinerStage(site) : null;
  const weight = foods.reduce((n, f) => n + crowdWeight(f), 0), rounds = Math.max(1, acts.length - 1);
  // halfway through the show some go home
  const halfway = (acts[0].t0 + acts.at(-1).t1) / 2;
  let gone = !(plan.early > 0);
  const goHome = () => {
    gone = true;
    for (const p of stay) { const n = present(p, halfway) * plan.early; walk(p.id, via.get(p.id)[0].id, n, [halfway, halfway + 3]); moved.set(p.id, moved.get(p.id) - n); }
  };
  for (let i = 0; i < acts.length - 1; i++) {
    const over = acts[i].t1, next = acts[i + 1].t1;
    if (!gone && over > halfway) goHome();
    const at = new Map(stay.map(p => [p.id, present(p, over)])), headliner = main && i === acts.length - 2;
    const share = headliner ? plan.headliner : plan.hop, hop = [over - 0.25, over + 0.75];
    // the changeover: to the headliner, or on to another stage, a different one each time
    if (stay.length > 1) for (const p of stay) {
      const to = headliner ? main : nearest(p, stay)[i % (stay.length - 1)];
      if (to === p) continue;
      walk(p.id, to.id, at.get(p.id) * share, hop); shift(p, to, at.get(p.id) * share);
    }
    // food between the acts, from the nearest stage or hall whose audience still has room to go out; back to the same
    // stage, to the next nearest one, or to the headliner. With several changeovers the food courts take turns.
    const sent = new Map(), out = [over - 0.5, over + 0.5], back = [over + 0.75, Math.max(over + 1, Math.min(over + 1.75, next - 0.5))];
    const turns = rounds > 1 && foods.length > 1 ? 2 : 1;
    for (const [k, f] of foods.entries()) {
      if (turns > 1 && (k + i) % 2) continue;
      const list = nearest(f, stay), room = p => at.get(p.id) * (1 - share) * 0.5 - (sent.get(p.id) || 0);
      const from = list.find(p => room(p) >= 1);
      const n = from ? Math.min(room(from), people * plan.food * turns / rounds * crowdWeight(f) / weight) : 0;
      if (n < 1) continue;
      sent.set(from.id, (sent.get(from.id) || 0) + n);
      const to = headliner ? main : (i % 2 && list[1]) || from;
      walk(from.id, f.id, n, out); walk(f.id, to.id, n, back); shift(from, to, n);
    }
  }
  if (!gone) goHome();
  // after the last act everyone left goes home through the entrance they came in by
  const last = acts.at(-1).t1, [l0, l1] = plan.leave, leave = [Math.max(l0, last), Math.max(l1, last + 1.5)];
  for (const p of stay) walk(p.id, via.get(p.id)[0].id, present(p, leave[0]), leave);
  return flows;
}

// What stops the site from being played (block) or would make it play oddly, each with where it is.
function siteProblems(site) {
  const out = [], kind = id => (placeIn(site, id) || {}).kind, at = id => { const q = placeOf(site, placeIn(site, id)); return [q.x, q.y]; };
  const name = id => siteName(site, placeIn(site, id)), clock = clockOf(site), heads = siteHeads(site);
  for (const p of site.places) { const text = placeTrouble(site, p); if (text) out.push({ text, at: at(p.id), block: true }); }
  if (!site.places.some(p => p.kind === "gate" && !isTicket(p))) out.push({ text: L("Place an entrance at the edge: that is where people come in.", "Zet een ingang aan de rand: daar komen mensen binnen."), block: true });
  else if (!site.places.some(p => p.kind !== "gate" || isTicket(p))) out.push({ text: L("Place a stage, a food court or a hall: somewhere people go.", "Zet een podium, eetplein of hal neer: een plek waar mensen heen gaan."), block: true });
  else if (!site.flows.length) out.push({ text: site.crowd ? L("Turn the crowd up: nobody comes yet.") : L("Add a flow: who walks where, and when.", "Voeg een stroom toe: wie loopt waarheen, en wanneer."), block: true });
  else if (!site.flows.some(f => kind(f.from) === "gate" && !isTicket(placeIn(site, f.from)) && f.people > 0)) out.push({ text: L("Nobody comes in: add a flow from an entrance.", "Er komt niemand binnen: voeg een stroom toe vanaf een ingang."), block: true });
  if (siteCrowd(site) > SITE_MOST) out.push({ text: L(`Too many people: a site holds at most ${fmt(SITE_MOST)} in an evening. Turn a flow down.`, `Te veel mensen: er passen hoogstens ${fmt(SITE_MOST)} op een avond. Zet een stroom lager.`), block: true });
  for (const f of site.flows) {
    if (!kind(f.from) || (!kind(f.to) && f.to !== "@toilet")) out.push({ text: L("A flow is missing where it starts or where it goes.", "Een stroom mist waar hij begint of waar hij heen gaat."), block: true });
    else if (f.from === f.to) out.push({ text: L(`A flow goes from ${name(f.from)} to itself.`, `Een stroom gaat van ${name(f.from)} naar zichzelf.`), at: at(f.from), block: true });
    else if (f.t1 <= f.t0) out.push({ text: L(`The flow from ${name(f.from)} must end after it starts.`), at: at(f.from), block: true });
    else if (f.target) {
      const window = arrivalWindow(site, f, heads);
      const issue = !window || !["stage", "hall"].includes(kind(f.to))
        ? L("Pick an act and a stage or hall.")
        : site.train && site.train.at < window.act.t0 ? L("The train ends the evening before this act starts.")
        : window.minimum > window.available || window.act.t0 <= f.t0
          ? L(`At most ${fmt(window.limit)} can leave ${name(f.from)} by ${clock(window.act.t0)}; ${fmt(window.need)} are needed.`) : "";
      if (issue) out.push({ text: L(`The arrival goal for ${name(f.to)} cannot be met. `) + issue, at: at(f.to), block: true });
      else if (window.supply < window.minimum)
        out.push({ text: L(`Only ${fmt(window.limit)} people can reach ${name(f.from)} in time to leave for ${name(f.to)}. You need ${fmt(window.need)}. Bring people in earlier or lower the goal.`), at: at(f.from), block: false });
    }
    // a ticket check is a way in to something beyond the site: nobody comes out of it
    if (kind(f.from) && isTicket(placeIn(site, f.from))) out.push({ text: L(`Nobody comes out of ${name(f.from)}: it is a ticket check. Start the flow at an entrance.`), at: at(f.from), block: true });
    // people leave a place only when they are there: someone must walk to it first
    else if (kind(f.from) && kind(f.from) !== "gate" && !site.flows.some(g => g.to === f.from && g.t0 < f.t0 && g.people > 0))
      out.push({ text: L(`Nobody walks to ${name(f.from)} before people leave it. Add a flow to it first.`, `Niemand loopt naar ${name(f.from)} voordat er mensen vertrekken. Voeg eerst een stroom ernaartoe toe.`), at: at(f.from), block: false });
  }
  if (site.rain) {
    const { t0, t1, seek } = site.rain, asked = seek.filter(s => s.people > 0);
    if (!asked.length) out.push({ text: L(`Rain falls from ${clock(t0)}, but nobody seeks shelter. Say how many people run for cover.`), block: false });
    for (const s of asked) {
      if (!kind(s.from) || kind(s.from) === "gate") { out.push({ text: L("People seek shelter from a place that is not there."), block: true }); continue; }
      const there = standingAt(site, s.from, t0);
      if (there < 1) out.push({ text: L(`Nobody stands at ${name(s.from)} when the rain starts at ${clock(t0)}. Add a flow to it before then.`), at: at(s.from), block: true });
      else if (s.people > there * 1.05) out.push({ text: L(`About ${fmt(there)} people stand at ${name(s.from)} when the rain starts, fewer than the ${fmt(s.people)} who seek shelter. The rest stay where they are.`), at: at(s.from), block: false });
    }
    if (t1 <= t0 + SHELTER_WINDOW) out.push({ text: L("The rain is too short: let it last longer than the dash for cover."), block: true });
  }
  if (site.train) {
    const { gate, at: leaves, people } = site.train, g = placeIn(site, gate);
    const coming = trainComing(site, gate, leaves, heads), minPeople = trainFloor(heads);
    const minimum = trainMinimum(people, heads), effective = trainEffective(people, heads);
    if (!g || g.kind !== "gate" || isTicket(g)) out.push({ text: L("The last train needs an entrance as its station."), block: true });
    else if (coming.people < 1) out.push({ text: L(`Nobody heads for the train at ${name(gate)} before it leaves at ${clock(leaves)}. Add a flow to it.`), at: at(gate), block: true });
    else if (coming.visitors < 1) out.push({ text: L(`At this scale, nobody reaches ${name(gate)} before ${clock(leaves)}. Raise the flow to it.`), at: at(gate), block: true });
    else if (!(people >= minPeople)) out.push({ text: L(`Ask for at least ${fmt(minPeople)} people on the train.`), at: at(gate), block: true });
    else if (people > Math.round(coming.people)) out.push({ text: L(`The train asks for ${fmt(people)} people, but only about ${fmt(coming.people)} head for ${name(gate)} before ${clock(leaves)}.`), at: at(gate), block: true });
    else if (minimum > coming.visitors) out.push({ text: L(`At this scale the train needs at least ${fmt(effective)} people, but only about ${fmt(coming.visitors * heads)} head for ${name(gate)} before ${clock(leaves)}.`), at: at(gate), block: true });
    if (site.flows.some(f => f.t0 >= leaves)) out.push({ text: L(`The evening ends when the train leaves at ${clock(leaves)}. A flow that starts later never walks.`), block: false });
  }
  for (const s of site.program || []) if (s.t1 <= s.t0) out.push({ text: L(`${s.name} ends before it starts.`), block: true });
  // the same problem twice, for two flows, is one thing to do
  return out.filter((p, i) => out.findIndex(q => q.text === p.text) === i);
}

// ---------- Examples ----------
// Small sites that each show one thing: a shower, a last train, a ticket check or a showtime, with what it
// is about (about) as the story a player reads first. The builder lists them under My sites, to play or to change as a
// copy. tools/site.cjs plays each with a design that makes it and one that does not.
const exampleField = () => ({
  size: 0, places: [{ id: "p1", kind: "gate", x: 4, y: 45, face: "w", size: 0 }, { id: "p2", kind: "stage", x: 130, y: 45, face: "w", size: 1 }, { id: "p3", kind: "food", x: 60, y: 12, face: "s", size: 0 }],
  water: [{ kind: "ellipse", x: 60, y: 70, rx: 12, ry: 8 }], walls: [], paths: [{ kind: "narrow", a: [4, 45], b: [40, 45] }],
});
const exampleArrivals = () => [{ from: "p1", to: "p2", people: 1500, t0: 0, t1: 7 }, { from: "p1", to: "p3", people: 600, t0: 1, t1: 5 }, { from: "p3", to: "p2", people: 400, t0: 4, t1: 9 }];
const SITE_EXAMPLES = [
  { about: L("Rain falls during the headliner and 480 people run for cover. Build shelter tents close to the audience."),
    id: "examplerain", name: L("Shower at the stage"), ...exampleField(), budget: 20000, goal: 16500, startHour: 18,
    flows: [...exampleArrivals(), { from: "p2", to: "p1", people: 1800, t0: 15, t1: 19 }],
    program: [{ name: L("Support act"), t0: 5, t1: 9 }, { name: L("Headliner"), t0: 10.5, t1: 15 }],
    rain: { t0: 11, t1: 13.5, seek: [{ from: "p2", people: 480 }] } },
  { about: L("The last train leaves 42 minutes after the show. 480 people must be on it: lay a wide, straight way to the station."),
    id: "exampletrain", name: L("Last train home"), ...exampleField(), budget: 15000, goal: null, startHour: 19,
    flows: [...exampleArrivals(), { from: "p2", to: "p1", people: 1500, t0: 15, t1: 17 }],
    program: [{ name: L("Doors"), t0: 0, t1: 6 }, { name: L("Headliner"), t0: 9, t1: 15 }],
    train: { gate: "p1", at: 18.5, people: 480 } },
  { about: L("Arrivals queue for the ticket check, and the queue fills the path. Add a scanner, or make room for the people who walk on to the metro."),
    id: "examplegates", name: L("Before the gates"), size: 0, budget: 15000, goal: 6100, startHour: 17,
    places: [{ id: "p1", kind: "gate", x: 4, y: 45, face: "w", size: 0, name: L("Station") }, { id: "p2", kind: "gate", x: 132, y: 86, face: "s", size: 0, name: L("Metro") },
      { id: "p3", kind: "gate", x: 156, y: 45, face: "e", size: 0, check: "ticket", lanes: 3, scan: 3, name: L("Arena") }],
    water: [], walls: [{ x0: 40, y0: 60, x1: 110, y1: 90 }], paths: [],
    flows: [{ from: "p1", to: "p3", people: 1200, t0: 0, t1: 4 }, { from: "p1", to: "p2", people: 1200, t0: 1, t1: 5 }] },
  { about: L("The buses arrive together. Can the audience get through the gap before the curtain rises?"),
    id: "examplecurtain", name: L("Curtain call"), fixed: true, size: 0, budget: 12000, goal: null, startHour: 13,
    places: [{ id: "p1", kind: "gate", x: 4, y: 45, face: "w", size: 0, name: L("Bus stop") },
      { id: "p2", kind: "hall", x: 134, y: 45, face: "w", size: 1, name: L("Theatre") }],
    water: [], walls: [{ x0: 41, y0: 0, x1: 89, y1: 30 }, { x0: 41, y0: 60, x1: 89, y1: 90 }], paths: [],
    flows: [{ from: "p1", to: "p2", people: 1550, t0: 0, t1: 3, target: { act: 0, people: 770 } }],
    program: [{ name: L("Matinee"), t0: 4, t1: 9 }] },
];

// ---------- In a link ----------
const newId = () => Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);

// Only send the map and its goals, not a solution, previous attempts or other browser data.
// A portable file works between different hosts too, including two local installations.
const SITE_FILE_LIMIT = 256 * 1024;
function siteFile(site) {
  return JSON.stringify({ format: "full-capacity/site-1", site: parseSite(site) });
}
function readSiteFile(text) {
  if (text.length > SITE_FILE_LIMIT) throw new Error("file too large");
  const file = JSON.parse(text);
  if (file?.format !== "full-capacity/site-1") throw new Error("not a site file");
  const site = parseSite(file.site);
  if (siteProblems(site).some(p => p.block)) throw new Error("unplayable site");
  return site;
}

// The whole site in the link, compressed: no server needed. Only the site goes in, never what was played on it.
async function siteCode(site) {
  const { at, ...data } = site;
  const zipped = await new Response(new Blob([JSON.stringify(data)]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer();
  let bin = "";
  for (const b of new Uint8Array(zipped)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function readSiteCode(code) {
  const bytes = Uint8Array.from(atob(code.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
  return parseSite(JSON.parse(text));
}
// A link comes from anywhere: take only what a site can hold, and names without markup. What a site may leave out
// stays out, so an older link reads as the site it was.
function parseSite(d) {
  const num = (v, lo, hi) => { if (typeof v !== "number" || !Number.isFinite(v)) throw new Error("not a number"); return Math.max(lo, Math.min(hi, v)); };
  const pick = (v, list) => { if (!list.includes(v)) throw new Error("unknown value"); return v; };
  const id = v => { if (typeof v !== "string" || !/^p\d{1,5}$/.test(v)) throw new Error("bad id"); return v; };
  const name = v => typeof v === "string" && cleanName(v) ? { name: cleanName(v) } : {};
  const minute = v => num(v, 0, EVENING_MINUTES), list = v => { if (!Array.isArray(v)) throw new Error("not a list"); return v; };
  const size = pick(d.size, SITE_SIZES.map((_, i) => i)), [w, h] = SITE_SIZES[size], x = v => num(v, -20, w + 20), y = v => num(v, -20, h + 20);
  const check = p => p.kind !== "gate" || p.check === undefined ? {} : { check: pick(p.check, GATE_CHECKS), lanes: Math.round(num(p.lanes, 1, LANES_MAX)), scan: tenth(num(p.scan, ...SCAN_RANGE)),
    ...(p.check === "approach" ? { depth: Math.round(num(p.depth, ...DEPTH_RANGE)) } : {}) };
  const places = list(d.places).slice(0, 80).map(p => ({ id: id(p.id), kind: pick(p.kind, ["gate", "stage", "food", "hall"]), x: x(p.x), y: y(p.y), face: pick(p.face, ["n", "e", "s", "w"]), size: pick(p.size, [0, 1, 2]), ...name(p.name), ...check(p),
    ...(p.maxDensity != null && ["stage", "hall"].includes(p.kind) ? { maxDensity: tenth(num(p.maxDensity, 0.1, 10)) } : {}) }));
  const ids = places.map(p => p.id), gates = places.filter(p => p.kind === "gate").map(p => p.id);
  if (new Set(ids).size !== ids.length) throw new Error("two places with one id");
  const site = {
    id: typeof d.id === "string" && /^[a-z0-9]{1,16}$/.test(d.id) ? d.id : newId(), name: (name(d.name).name) || L("Shared site", "Gedeeld terrein"), size,
    budget: d.budget === null ? null : num(d.budget, 0, 1e8), goal: d.goal === null ? null : num(d.goal, 1, 1e9), places,
    water: list(d.water).slice(0, 80).map(o => o.kind === "ellipse" ? { kind: "ellipse", x: x(o.x), y: y(o.y), rx: num(o.rx, 1, w), ry: num(o.ry, 1, h) } : { kind: "rect", x0: x(o.x0), y0: y(o.y0), x1: x(o.x1), y1: y(o.y1) }),
    walls: list(d.walls).slice(0, 80).map(o => ({ x0: x(o.x0), y0: y(o.y0), x1: x(o.x1), y1: y(o.y1) })),
    paths: list(d.paths).slice(0, 400).map(p => ({ kind: pick(p.kind, PAVED), a: [x(p.a[0]), y(p.a[1])], b: [x(p.b[0]), y(p.b[1])] })),
    flows: list(d.flows).slice(0, 400).map(f => ({ from: pick(f.from, ids), to: pick(f.to, [...ids, "@toilet"]), people: Math.round(num(f.people, 0, PEOPLE_MAX)), t0: minute(f.t0), t1: minute(f.t1) })),
  };
  if (d.fixed === true) site.fixed = true;
  if (d.startHour !== undefined) site.startHour = Math.round(num(d.startHour, 0, 23));
  const acts = d.program === undefined ? [] : list(d.program).slice(0, PROGRAM_MAX)
    .map(s => ({ name: name(s.name).name || L("Act"), t0: minute(s.t0), t1: minute(s.t1) }));
  if (d.program !== undefined) site.program = acts.filter(s => s.t1 > s.t0);
  if (d.closeAt != null) site.closeAt = minute(d.closeAt);
  for (const [i, f] of site.flows.entries()) {
    const target = d.flows[i].target;
    if (target) {
      // A discarded act must not shift a goal onto a different performance.
      const act = acts[pick(target.act, acts.map((s, j) => j))], index = site.program.indexOf(act);
      if (index < 0) throw new Error("empty act");
      f.target = { act: index, people: Math.round(num(target.people, 1, SITE_MOST)) };
    }
  }
  if (d.rain) site.rain = { t0: minute(d.rain.t0), t1: minute(d.rain.t1), seek: list(d.rain.seek).slice(0, 80).map(s => ({ from: pick(s.from, ids), people: Math.round(num(s.people, 0, SITE_MOST)) })) };
  if (d.train) site.train = { gate: pick(d.train.gate, gates), at: num(d.train.at, 0.25, EVENING_MINUTES), people: Math.round(num(d.train.people, 0, SITE_MOST)) };
  if (d.par) site.par = { cost: Math.round(num(d.par.cost, 0, 1e8)), calm: num(d.par.calm, 0, 50) };
  if (d.crowd) {
    site.crowd = { people: Math.round(num(d.crowd.people, 0, SITE_MOST)), pattern: pick(d.crowd.pattern, Object.keys(CROWD_PATTERNS)) };
    site.flows = crowdFlows(site);
  }
  return site;
}
