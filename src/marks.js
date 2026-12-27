"use strict";

// What the tools show over the site while building: a path being dragged with what it costs and carries at the pointer,
// where it snaps, what the pointer would act on, loose ends, hint rings and where the last evening went wrong. What has a size
// on the site (a path's width, a plaza, a footprint) lies on the ground as bands, which the 3D view draws in the scene,
// so buildings hide them (markBands). The rest is an SVG layer over the 3D view in page pixels: toS and clipS
// (camera.js) put a point of the site exactly where the 3D camera shows it, from above or from the side; dots and rings
// that only point at something keep their size on the page. A frame starts with clearMarks(), adds what it shows, and
// ends with showMarks(), which writes the layer only when it changed.
const markLayer = document.getElementById("marks"), priceTag = document.getElementById("ptag");
const marked = { out: [], bands: [], labels: [], blocks: [], svg: "", tag: null, key: "", w: 0, h: 0 };

function clearMarks() { marked.out.length = 0; marked.bands.length = 0; marked.labels.length = 0; marked.blocks.length = 0; marked.tag = null; }

// Words on the map never cover each other, an arrowhead or the name of a place. Each label waits until the frame
// ends; then the most important go first (prio: 3 what is in hand or went wrong, 2 what the player selected, 1 the
// rest, 0 counts on paths), each at the first spot near its point that is still free. A label with prio 2 or more
// always shows, at its own point if nothing is free; a lesser one that finds no room is left out: selecting its
// route brings it back.
const textWidth = (() => {
  const ctx = document.createElement("canvas").getContext("2d"), seen = new Map();
  return (text, font) => {
    const key = font + text;
    if (!seen.has(key)) { ctx.font = font; seen.set(key, ctx.measureText(text).width); }
    return seen.get(key);
  };
})();
const LABEL_FONT = { mlabel: "600 12px Inter, system-ui, sans-serif", mnote: "600 11px Inter, system-ui, sans-serif" };
// A box on the page that labels keep clear of.
const blockBox = (x, y, half) => marked.blocks.push({ l: x - half, t: y - half, r: x + half, b: y + half });
function placeLabels() {
  if (!marked.labels.length) return "";
  const taken = [...marked.blocks];
  // the names of the places on their signs (view3d.js), as they stand now
  for (const el of document.querySelectorAll(".t3.place, .t3.wall, .t3.spot, .t3.tag")) {
    if (el.hidden || el.style.visibility === "hidden") continue;
    const r = el.getBoundingClientRect();
    if (r.width) taken.push({ l: r.left, t: r.top, r: r.right, b: r.bottom });
  }
  const free = b => !taken.some(o => b.l < o.r + 2 && b.r > o.l - 2 && b.t < o.b + 1 && b.b > o.t - 1);
  const out = [];
  marked.labels.map((l, i) => [l, i]).sort((p, q) => q[0].prio - p[0].prio || p[1] - q[1]).forEach(([l]) => {
    const w = textWidth(l.text, LABEL_FONT[l.cls]) + (l.color ? 12 : 0) + 6, h = l.cls === "mlabel" ? 16 : 15;
    const step = h + 2, side = w / 2 + 8, [px, py] = l.prefer || [0, 0];
    // A short spur can sit between a sign and a busy path. Try small offsets before leaving the spur.
    const near = l.prio === 0 ? [[0, -5], [0, 5], [0, -10], [0, 10]] : [[0, 0]];
    const tries = [[px, py], ...near, [px, py - step], [px, py + step], [px + side, py], [px - side, py], [px, py - 2 * step], [px, py + 2 * step], [px + side, py - step], [px - side, py - step], [px + side, py + step], [px - side, py + step]];
    let at = null;
    for (const [dx, dy] of tries) {
      const x = l.x + dx, y = l.y + dy, b = { l: x - w / 2, t: y - h / 2, r: x + w / 2, b: y + h / 2 };
      if (free(b)) { at = [x, y, b]; break; }
    }
    if (!at && l.prio >= 2) { const [dx, dy] = tries[0], x = l.x + dx, y = l.y + dy; at = [x, y, { l: x - w / 2, t: y - h / 2, r: x + w / 2, b: y + h / 2 }]; }
    if (!at) return;
    taken.push(at[2]);
    const square = l.color ? `<tspan fill="${l.color}">■ </tspan>` : "";
    out.push(`<text x="${at[0].toFixed(1)}" y="${at[1].toFixed(1)}" text-anchor="middle" dominant-baseline="central" class="${l.cls}">${square}${l.text}</text>`);
  });
  return out.join("");
}

function showMarks() {
  const svg = marked.out.join("") + placeLabels();
  if (svg !== marked.svg) markLayer.innerHTML = marked.svg = svg;
  view3d.api?.groundMarks(marked.bands);
  const t = marked.tag;
  priceTag.hidden = !t;
  if (!t) return;
  const key = t.html ? "c" + t.html : "t" + t.text;
  if (key !== marked.key) {
    marked.key = key;
    if (t.html) priceTag.innerHTML = t.html; else priceTag.textContent = t.text;
    priceTag.classList.toggle("line", !t.html);
    marked.w = priceTag.offsetWidth; marked.h = priceTag.offsetHeight;
  }
  priceTag.classList.toggle("no", !t.ok);
  // beside the point, on the side the path does not come from; it goes to the other side rather than run under a panel
  const r = room(), gap = 18;
  const beside = (at, size, lo, hi, after) => {
    let v = after ? at + gap : at - gap - size;
    if (v + size > hi) v = at - gap - size;
    return v < lo ? Math.min(at + gap, hi - size) : v;
  };
  // on a phone a finger covers the point: the card stands still at the top of the map, or at the bottom while the finger is up there
  if (PHONE.matches) { priceTag.style.transform = `translate(8px, ${t.y < (r.t + innerHeight - r.b) / 2 ? innerHeight - r.b - (UPRIGHT.matches ? 64 : 8) - marked.h : r.t + 8}px)`; return; }
  const left = beside(t.x, marked.w, r.l + 6, innerWidth - r.r - 6, !t.from || t.from[0] <= t.x);
  const top = beside(t.y, marked.h, r.t + 6, innerHeight - r.b - 6, !t.from || t.from[1] <= t.y);
  priceTag.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
}

// A stroke: colour, width in pixels, dashes ("8 6") and a fill.
const ink = (stroke, width, dash, fill = "none") => `fill="${fill}" stroke="${stroke}" stroke-width="${width}"${dash ? ` stroke-dasharray="${dash}"` : ""}`;

const onPage = p => p[0].toFixed(1) + " " + p[1].toFixed(1);
// The pieces of a line through points of the site ([x, y] each) as SVG path data; with closed, a shape.
const pathData = (points, closed) => clipS(points, closed).map(run => "M" + run.map(onPage).join("L") + (closed ? "Z" : "")).join("");
// A line through points of the site, and separate lines ([[a, b], ...]).
function markLine(points, style) { const d = pathData(points); if (d) marked.out.push(`<path d="${d}" stroke-linecap="round" stroke-linejoin="round" ${style}/>`); }
function markSegments(segments, style) { const d = segments.map(s => pathData(s)).join(""); if (d) marked.out.push(`<path d="${d}" stroke-linecap="round" ${style}/>`); }
// A circle round a point of the site, its radius in pixels.
function markCircle(x, y, r, style) { const at = toS(x, y); if (at) marked.out.push(`<circle cx="${at[0].toFixed(1)}" cy="${at[1].toFixed(1)}" r="${r.toFixed(1)}" ${style}/>`); }
// A square round a point of the site, its side in pixels.
function markSquare(x, y, side, style) { const at = toS(x, y); if (at) marked.out.push(`<rect x="${(at[0] - side / 2).toFixed(1)}" y="${(at[1] - side / 2).toFixed(1)}" width="${side}" height="${side}" ${style}/>`); }
// Shapes on the ground, in metres. From above they are plain SVG shapes.
function markShape(points, style) { const d = pathData(points, true); if (d) marked.out.push(`<path d="${d}" ${style}/>`); }
const ring = (x, y, rx, ry, n) => Array.from({ length: n }, (_, i) => { const a = i / n * 2 * Math.PI; return [x + Math.cos(a) * rx, y + Math.sin(a) * ry]; });
function markEllipse(x, y, rx, ry, style) {
  if (!view.top) { markShape(ring(x, y, rx, ry, 48), style); return; }
  const [sx, sy] = toS(x, y);
  marked.out.push(`<ellipse cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" rx="${(rx * view.S).toFixed(1)}" ry="${(ry * view.S).toFixed(1)}" ${style}/>`);
}
function markRound(x, y, r, style) { if (view.top) markCircle(x, y, r * view.S, style); else markEllipse(x, y, r, r, style); }
function markBox(b, style) {
  if (!view.top) { markShape([[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]], style); return; }
  const [x0, y0] = toS(b.x0, b.y0), [x1, y1] = toS(b.x1, b.y1);
  marked.out.push(`<rect x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" width="${(x1 - x0).toFixed(1)}" height="${(y1 - y0).toFixed(1)}" ${style}/>`);
}
// The outline of a band w metres wide along a line on the ground, square at its ends.
function markOutline(points, w, style) {
  const last = points.length - 1, side = k => points.map((p, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(last, i + 1)], l = dist(a[0], a[1], b[0], b[1]);
    return [p[0] - (b[1] - a[1]) / l * k, p[1] + (b[0] - a[0]) / l * k];
  });
  const a = side(w / 2), b = side(-w / 2).reverse();
  markShape([...a, ...b], style);
  return [a[0], a[last], b[0], b[last]];
}
// Bands w metres wide along lines on the ground, round at their ends and bends, in one colour (fill, "rgba(...)").
// They lie in the 3D scene (groundMarks in view3d.js), so a building in front of them hides them.
function markBands(lines, w, fill) { marked.bands.push([lines, w, fill]); }
// Words on the site, lift pixels above a point, with a halo so they read on any ground and a square in the colour of
// what they are about.
// It is about something that went wrong or is in hand, so it goes before other labels (placeLabels).
function markLabel(text, x, y, color, lift, prio = 3) {
  const at = toS(x, y);
  if (at) marked.labels.push({ text, x: at[0], y: at[1] - lift, cls: "mlabel", color, prio });
}

// A few words on the site at a point, small and white with a dark edge. opts: prio (see placeLabels, 1 by default),
// color (a square in the colour of what it is about) and prefer ([dx, dy] in pixels: the spot to try first).
function markNote(text, x, y, opts = {}) {
  const at = toS(x, y);
  if (at) marked.labels.push({ text, x: at[0], y: at[1], cls: "mnote", prio: opts.prio ?? 1, color: opts.color, prefer: opts.prefer });
}

// The tag beside the pointer while dragging: a line of words (drawTag), or a card with rows (drawCard) that keeps
// clear of the page point `from`. at: the page point, or null.
function drawTag(text, at, ok) { if (at) marked.tag = { text, x: at[0], y: at[1], ok }; }
function drawCard(html, at, ok, from) { if (at) marked.tag = { html, x: at[0], y: at[1], ok, from }; }

// The end of a path being drawn: a ring when it clicks onto a point, a path or the edge of a field, a small dot when
// it lies loose.
// The colours of the marks: amber for what is in hand or pointed at, red for what cannot be, white for what is
// there; TINT is the band on the ground that goes with each, and EDGE the dark edge under a thin line, so it reads on
// any ground.
const AMBER = "#f0b44c", RED = "#e8604c", EDGE = "rgba(10,14,13,.6)";
const TINT = { [AMBER]: "rgba(240,180,76,.32)", [RED]: "rgba(232,96,76,.3)", "#fff": "rgba(255,255,255,.2)" };
// A fine line: a mark drawn twice, the dark edge and the colour over it. mark is one of the mark functions above;
// they take their style last.
function fine(mark, color, dash, ...at) { mark(...at, ink(EDGE, 3.4)); mark(...at, ink(color, 1.4, dash)); }
function drawSnap(s, color = AMBER) {
  const r = byFinger() ? 34 : 12;   // wide enough to show round a finger
  if (s.node || s.edge || s.access) { markCircle(s.x, s.y, r, ink(EDGE, 4)); markCircle(s.x, s.y, r, ink(color, 1.5)); markCircle(s.x, s.y, 3.5, ink(EDGE, 1.5, "", color)); }
  else markCircle(s.x, s.y, 4.5, ink(color, 2, "", "#0c1110"));
}

// With a path tool: the points where a path joins a gate, a food court, toilets or a hall. A field takes a path
// anywhere along its edge.
function drawAnchors(net, terrain) {
  if (terrain.tools?.includes("ferry")) {
    if (game.tool === "ferry" && !game.inspect) {
      const { x0, x1 } = terrain.water.find(w => w.channel);
      const half = FERRY.pier / 2;
      markBands([x0 - half, x1 + half].map(x => [[x, 6], [x, H - 6]]), FERRY.pier - 1, "rgba(50,232,206,.48)");
    }
    for (const e of net.edges.values()) if (e.kind === "ferry") {
      const line = edgeEnds(net, e).map(n => [n.x, n.y]);
      markLine(line, ink("rgba(255,255,255,.7)", 1.4, "3 10"));
      for (const [x, y] of line) markCircle(x, y, 4, ink(EDGE, 1.5, "", "#fff"));
    }
  }
  // Tall city blocks hide the connecting alleys and the railway hides the underpass.
  if (terrain.id === "kerstmarkt" || terrain.id === "de-onderdoorgang" || terrain.id === "eerste-hulp") {
    for (const e of net.edges.values()) if (e.given && (e.kind === "alley" || e.kind === "narrow")) {
      const points = edgeEnds(net, e).map(n => [n.x, n.y]);
      fine(markLine, "#ffdf9a", "5 4", points);
    }
  }
  for (const n of net.nodes.values()) if (n.place && hasDot(n.place)) markCircle(n.x, n.y, 4, ink(EDGE, 1.5, "", "#fff"));
  // the edge of an audience field: dotted, so it shows that a path may end anywhere on it
  for (const p of allPlaces(terrain, net)) if (p.field) {
    fine(markBox, "rgba(255,255,255,.9)", "2 5", p.field);
    for (const id of accessNodes(net, p.id)) {
      const n = net.nodes.get(id);
      if (edgesAt(net, id).length) markCircle(n.x, n.y, 4, ink(EDGE, 1.5, "", "#86edca"));
    }
  }
}

// While building: every loose end, where a path stops on nothing. A calm open ring, not an alarm: the player may be
// halfway.
function drawLoose(net) {
  const ends = new Map();
  for (const e of net.edges.values()) for (const id of [e.a, e.b]) ends.set(id, (ends.get(id) || 0) + 1);
  for (const [id, k] of ends) {
    const n = net.nodes.get(id);
    if (k !== 1 || n.place || n.access) continue;
    const r = Math.max(7, scaleAt(n.x, n.y) * 1.6);
    fine(markCircle, AMBER, "3 3", n.x, n.y, r);
  }
}

const ferryFrequency = length => L(`Every ${Math.round(2 * ferryLeg(length) * CLOCK_SCALE / 60)} min`);

// A path being dragged: as wide as it will be, amber when it can be built and red when not. At its end a card says
// what it is, costs and carries, or why it cannot be built; and when the plan knows them, what is left of the budget
// after it (plan.left), what its end clicks onto (plan.joins), or what lies near an end that joins nothing
// (plan.near: a thin line to it). A plan without a cost is free (the site builder).
function drawGhost(a, b, kind, plan) {
  const ok = plan.ok, points = [[a.x, a.y], ...(plan.bends || []), [b.x, b.y]], k = KINDS[kind], color = ok ? AMBER : RED;
  if (kind === "ferry" && plan.len > 0) {
    const { ux, uy } = ferryLine(a, b), pier = Math.min(FERRY.pier, plan.len / 2);
    markBands([[points[0], [a.x + ux * pier, a.y + uy * pier]], [points[1], [b.x - ux * pier, b.y - uy * pier]]], k.w, TINT[color]);
  } else markBands([points], k.w, TINT[color]);
  fine(markLine, color, "7 6", points);
  drawSnap(a, color); drawSnap(b, color);
  if (plan.near) { fine(markLine, "#fff", "2 3", [[b.x, b.y], [plan.near.x, plan.near.y]]); markCircle(plan.near.x, plan.near.y, 7, ink("#fff", 1.5, "3 2")); }
  if (plan.len < 2 && !plan.reason) return;
  const cost = plan.cost === undefined ? undefined : billDelta(plan.cost);
  const row = (label, value) => `<div><span>${label}</span><b>${value}</b></div>`;
  drawCard(`<b class="k">${k.name} · ${k.w} m ${L("wide", "breed")}</b>` + (plan.reason ? `<p class="why">${plan.reason}</p>`
    : row(L("Length", "Lengte"), `${Math.round(plan.len)} m`) + (cost === undefined ? "" : row(cost < 0 ? L("Refund", "Terug") : L("Cost", "Prijs"), `€ ${fmt(Math.abs(cost))}`)
      + (plan.opens ? `<p class="note">${L(`incl. € ${fmt(plan.opens * PRICES.entry)} for a new opening`, `incl. € ${fmt(plan.opens * PRICES.entry)} voor een nieuwe opening`)}</p>` : ""))
      + (kind === "ferry" ? row(L("Each bank"), ferryFrequency(plan.len)) : k.cap ? row(L("Carries", "Kan aan"), perHour(k.cap)) : "")
      + (plan.left < Infinity ? "<hr>" + row(L("Budget left after", "Budget over daarna"), `€ ${fmt(Math.round(budgetOf()) - Math.round(networkCost(game.net) + plan.cost))}`) : "")
      + (plan.joins ? `<p class="snap">${plan.joins}</p>` : plan.near ? `<p class="near">${plan.near.text}</p>` : "")), toS(b.x, b.y), ok, toS(a.x, a.y));
}

// A straight path that clicked onto an angle: the line it is measured from (ref, radians), the arc from there to the
// path (dir) and the angle between them.
function drawTurn(a, ref, dir) {
  let turn = Math.atan2(Math.sin(dir - ref), Math.cos(dir - ref));
  if (Math.abs(turn) > Math.PI / 2 + 1e-6) { ref += Math.PI; turn -= Math.sign(turn) * Math.PI; }
  const r = 46 / scaleAt(a.x, a.y), at = (angle, k) => [a.x + Math.cos(angle) * r * k, a.y + Math.sin(angle) * r * k], deg = Math.round(Math.abs(turn) * 180 / Math.PI);
  if (!deg) { markNote("0°", a.x + (Math.cos(dir) - Math.sin(dir) * 0.4) * r, a.y + (Math.sin(dir) + Math.cos(dir) * 0.4) * r, { prio: 3 }); return; }
  markLine([[a.x, a.y], at(ref, 1.5)], ink("rgba(255,255,255,.6)", 1, "3 5"));
  markLine(Array.from({ length: 13 }, (_, i) => at(ref + turn * i / 12, 1)), ink("rgba(255,255,255,.85)", 1));
  markNote(deg + "°", ...at(ref + turn / 2, 1.42), { prio: 3 });
}

// A point being moved: the paths that go with it, where they would lie.
function drawMove(net, plan) {
  const ok = plan.ok, color = ok ? AMBER : RED, where = id => plan.at.get(id) || [net.nodes.get(id).x, net.nodes.get(id).y];
  for (const e of net.edges.values()) {
    if (!plan.at.has(e.a) && !plan.at.has(e.b)) continue;
    markBands([[where(e.a), where(e.b)]], KINDS[e.kind].w, TINT[color]);
    fine(markLine, color, "7 6", [where(e.a), where(e.b)]);
  }
  const [id] = plan.at.keys(), [x, y] = where(id);
  const action = plan.join ? joinText(plan.join) : L("Move", "Verplaatsen");
  if (plan.join) drawSnap(plan.join, color);
  else markCircle(x, y, 4.5, ink(color, 2, "", "#0c1110"));
  const delta = billDelta(plan.cost);
  drawTag(plan.reason || (!delta ? action : action + " · " + money(delta)), toS(x, y), ok);
}

function drawEdgeHighlight(net, edges, color) {
  markBands(edges.map(e => edgeEnds(net, e).map(n => [n.x, n.y])), KINDS[edges[0].kind].w + 4 / view.S, color);
}

// Double chevrons keep the walking direction visible through the blue selection.
function markDirection(a, b) {
  const p = toS(a.x, a.y), q = toS(b.x, b.y);
  if (!p || !q) return;
  const dx = q[0] - p[0], dy = q[1] - p[1], length = Math.hypot(dx, dy);
  if (length < 24) return;
  const tilt = Math.atan2(dy, dx) * 180 / Math.PI, count = Math.max(1, Math.round(length / 110));
  for (let i = 0; i < count; i++) {
    const f = (i + .5) / count, x = p[0] + f * dx, y = p[1] + f * dy;
    marked.out.push(`<path d="M-6 -5l5 5-5 5M1 -5l5 5-5 5" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${tilt.toFixed(1)})" ${ink("#d6edff", 2.5)}/>`);
  }
}

// A screen-sized arrowhead at world point (x, y) pointing along (tx, ty), lifted h metres off the ground.
function markArrowHead(x, y, tx, ty, size, color, h = 0, opacity = 1) {
  const p = toS(x, y, h), q = toS(x + tx, y + ty, h);
  if (!p || !q) return;
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (l < 0.01) return;
  const ux = (q[0] - p[0]) / l, uy = (q[1] - p[1]) / l, nx = -uy, ny = ux;
  const tip = [p[0] + ux * size * 0.65, p[1] + uy * size * 0.65];
  const base = [p[0] - ux * size * 0.55, p[1] - uy * size * 0.55];
  const wing = size * 0.52;
  const d = `M${tip[0].toFixed(1)} ${tip[1].toFixed(1)}L${(base[0] + nx * wing).toFixed(1)} ${(base[1] + ny * wing).toFixed(1)}L${(base[0] - nx * wing).toFixed(1)} ${(base[1] - ny * wing).toFixed(1)}Z`;
  const op = opacity < 1 ? ` opacity="${opacity}"` : "";
  marked.out.push(`<path d="${d}" fill="${color}" stroke="${EDGE}" stroke-width="1.6" stroke-linejoin="round"${op}/>`);
  if (opacity > 0.5) blockBox(p[0], p[1], size * 0.65);
}

// A curved desire line for a scheduled flow while building: coloured by origin, with an arrowhead and optional rate.
// The rate stands on the outside of the bow, so the labels of two routes in opposite directions part; prio: see
// placeLabels.
function drawFlowArc(points, color, width, dashed, label, opacity = 0.92, prio = 1) {
  const d = pathData(points);
  if (!d) return;
  const op = opacity < 1 ? ` opacity="${opacity}"` : "";
  marked.out.push(`<path d="${d}" stroke-linecap="round" stroke-linejoin="round" ${ink(EDGE, width + 2.4)}${op}/>`);
  marked.out.push(`<path d="${d}" stroke-linecap="round" stroke-linejoin="round" ${ink(color, width, dashed ? `7 ${(width + 3).toFixed(1)}` : "")}${op}/>`);
  const mid = Math.floor(points.length * 0.54), a = points[Math.max(0, mid - 1)], b = points[Math.min(points.length - 1, mid + 1)];
  const l = dist(a[0], a[1], b[0], b[1]);
  if (l > 0.1) markArrowHead(points[mid][0], points[mid][1], (b[0] - a[0]) / l, (b[1] - a[1]) / l, Math.max(8, width * 2.6), color, 0, opacity);
  if (!label) return;
  const at = toS(...points[mid]), chord = toS((points[0][0] + points.at(-1)[0]) / 2, (points[0][1] + points.at(-1)[1]) / 2);
  const ox = at && chord ? at[0] - chord[0] : 0, oy = at && chord ? at[1] - chord[1] : 0, ol = Math.hypot(ox, oy);
  markNote(label, points[mid][0], points[mid][1], { prio, color, prefer: ol > 2 ? [ox / ol * 14, oy / ol * 12] : [0, -14] });
}

// The deck shows only the installed lanes. Previewing a different choice belongs on the card.
function drawLaneArrows(net, run, sign) {
  const width = KINDS[run[0].e.kind].w, COL_A = AMBER, COL_B = "#8fd3ff";
  const ordered = sign > 0 ? run : [...run].reverse();
  for (const o of ordered) {
    const e = o.e, fromId = sign > 0 ? o.from : (e.a === o.from ? e.b : e.a), toId = e.a === fromId ? e.b : e.a;
    if (!e.divided || e.oneway) continue;
    const shift = (e.shift || 0) * (e.a === fromId ? 1 : -1);
    const a = net.nodes.get(fromId), b = net.nodes.get(toId), l = dist(a.x, a.y, b.x, b.y);
    if (l < 3) continue;
    const ux = (b.x - a.x) / l, uy = (b.y - a.y) / l, nx = -uy, ny = ux;
    const bridge = isBridge(e.kind), h = bridge ? 2.65 : 0.08;
    const span = bridge ? crossingSpan(net, e) : null;
    const ramp = span ? Math.min(6, span.l / 3) : 0;
    const s0 = span ? Math.min(l * 0.35, (fromId === e.a ? span.a.inset : span.b.inset) + ramp) : Math.min(l * 0.2, 2);
    const s1 = l - (span ? Math.min(l * 0.35, (fromId === e.a ? span.b.inset : span.a.inset) + ramp) : Math.min(l * 0.2, 2));
    if (s1 - s0 < 2) continue;
    const pt = (s, off) => [a.x + ux * s + nx * off, a.y + uy * s + ny * off];
    const lineAt = (p0, p1, style) => {
      const sA = toS(p0[0], p0[1], h), sB = toS(p1[0], p1[1], h);
      if (sA && sB) marked.out.push(`<path d="M${onPage(sA)}L${onPage(sB)}" stroke-linecap="round" ${style}/>`);
    };
    const count = Math.max(1, Math.min(3, Math.round((s1 - s0) / 18)));
    const stem = Math.min(5.5, (s1 - s0) / (count * 2.2));
    for (let lane = (STRIP - width) / 2; lane < width / 2; lane += STRIP) {
      const forward = lane > shift, dir = forward ? 1 : -1, col = forward ? COL_A : COL_B;
      for (let k = 0; k < count; k++) {
        const sc = s0 + (s1 - s0) * (k + 0.5) / count;
        const p0 = pt(sc - dir * stem * 0.5, lane), p1 = pt(sc + dir * stem * 0.5, lane);
        lineAt(p0, p1, ink(EDGE, 4.2));
        lineAt(p0, p1, ink(col, 2));
        markArrowHead(p1[0], p1[1], ux * dir, uy * dir, 8.5, col, h);
      }
    }
  }
}

// Where a hint points: a slowly turning dashed ring on the ground.
function drawHintRing([x, y]) {
  const r = Math.max(26 / scaleAt(x, y), 7);
  markRound(x, y, r, ink(EDGE, 3.6)); markRound(x, y, r, ink(AMBER, 1.6, "9 6") + ` stroke-dashoffset="${(-performance.now() / 50).toFixed(1)}"`);
}

// Back at building after a failed evening: where it went wrong, until the next evening starts.
function drawFailMark(f) {
  const s = scaleAt(f.x, f.y), r = Math.max(14 / s, 4);
  markRound(f.x, f.y, r, ink("none", 0, "", "rgba(232,96,76,.16)")); fine(markRound, RED, "6 4", f.x, f.y, r);
  const detail = f.scale ? L(`breaks at ${scaleText(f.scale)} crowd`) : f.waiting ? L(`${heads(f.waiting)} waiting`, `${heads(f.waiting)} wachtenden`)
    : f.n && f.route ? L(`${heads(f.n)} slowed`, `${heads(f.n)} vertraagd`)
    : Number.isFinite(f.rho) ? rhoText(f.rho) : L("Last walkers", "Laatste lopers");
  const at = toS(f.x, f.y);
  if (at) blockBox(at[0], at[1], r * s);
  markLabel(`${clockText(f.t / 60)} · ${detail}`, f.x, f.y, RED, r * s + 16);
  for (const o of f.others) {
    const so = scaleAt(o.x, o.y), ro = Math.max(14 / so, 4) * 0.75;
    fine(markRound, RED, "4 4", o.x, o.y, ro);
    markLabel(L("Here too", "Ook hier"), o.x, o.y, RED, ro * so + 14);
  }
}
