"use strict";

// Inspect a location or event phase without changing the layout. Route totals always describe the whole site.
// done: the connected routes of a part are unfolded (a site with many routes).
const routeView = { place: null, flow: null, phase: null, done: false, hoverPhase: null, hoverFlow: null, path: null, hoverPath: null, hoverKey: "" };
let phasesCache = { key: "", list: [] }, phasesHtml = "";

function resetRoutes(phase = null) {
  routeView.place = routeView.flow = routeView.hoverPhase = routeView.hoverFlow = routeView.path = routeView.hoverPath = null;
  routeView.phase = phase;
  routeView.done = false;
  routeView.hoverKey = "";
  game.gap = null;
}
// With this many routes a list of the whole evening says too much at once: building starts at one part, on the map.
const manyRoutes = t => new Set(t.flows.map(routeKey)).size >= 8;
// The routes of an evening phase that have no path yet. open: the flows that do not connect.
const openRoutes = (phase, open) => new Set([...open].filter(f => overlapsPhase(f, phase)).map(routeKey)).size;
// Where building starts on such a site: the first part with a route to connect, or everything when nothing is left.
function firstOpenPhase() {
  const t = activeTerrain(), phases = eventPhases(t);
  if (phases.length < 2 || !manyRoutes(t)) return null;
  const open = t.flows.filter(f => !isConnected(f));
  return phases.find(p => openRoutes(p, open)) || null;
}
// On a site with many routes this leaves the place or route in hand, not the part the player is working on.
function clearRouteFilter() {
  resetRoutes(manyRoutes(activeTerrain()) ? routeView.phase : null);
  $("rlist").scrollTop = 0;
  renderPanels();
}
function inspectPlace(id) {
  routeView.flow = routeView.hoverFlow = routeView.path = routeView.hoverPath = null;
  routeView.hoverKey = "";
  game.gap = null;
  routeView.place = id || null;
  if (id) {
    game.sel = null;
    if (!$("routes").open) {
      $("routes").open = true;
      if (docked()) fitView();
    }
  }
  $("rlist").scrollTop = 0;
  renderPanels();
}
function viaName(f) {
  if (!f.via) return "";
  const gate = placeById(game.terrain, f.via);
  return f.outbound ? gate.name.replace(/ · Scanners$/, L(" · Exit", " · Uitgang")) : gate.name;
}
// Waves at different times can use the same route. A different mandatory gate makes a different route.
const routeKey = f => f.from + ">" + (f.via || "") + ">" + f.to;
const matchesPlace = f => !routeView.place || [f.from, f.to, f.via].includes(routeView.place);
const overlapsPhase = (f, phase) => !phase || (f.t0 < phase.t1 - 1e-6 && f.t1 > phase.t0 + 1e-6);
// A connection can carry several waves. Sum overlapping demand, not successive peaks.
function routeWaves(f, phase, flows = activeTerrain().flows) {
  const key = routeKey(f);
  return flows.filter(w => routeKey(w) === key && overlapsPhase(w, phase));
}
function peakRate(waves, phase) {
  let peak = 0;
  for (const w of waves) {
    if (!overlapsPhase(w, phase)) continue;
    const start = phase ? Math.max(w.t0, phase.t0) : w.t0;
    const rate = waves.reduce((sum, f) => sum + (f.t0 <= start && start < f.t1 ? f.rate : 0), 0);
    peak = Math.max(peak, rate);
  }
  return peak;
}
// A fractional visitor left at the end of one wave does not join the next one.
const volume = waves => waves.reduce((sum, w) => sum + Math.floor(w.rate * (w.t1 - w.t0) + 1e-8), 0);
const phaseVolume = (waves, phase) => !phase ? volume(waves) : waves.reduce((sum, w) => {
  const span = Math.max(0, Math.min(w.t1, phase.t1) - Math.max(w.t0, phase.t0));
  return sum + Math.floor(w.rate * span + 1e-8);
}, 0);

// The rows and the total refer to the same part of a wave. The full window is still useful on selection.
function waveWindow(f, phase) {
  const start = phase ? Math.max(f.t0, phase.t0) : f.t0, end = phase ? Math.min(f.t1, phase.t1) : f.t1;
  return `${clockText(start)}–${clockText(end)} · ~${heads(phaseVolume([f], phase))} ${L("people", "mensen")}`;
}

// Derive factual time phases from the site's real programme blocks and flow windows.
function eventPhases(t) {
  if (!t || !t.flows.length) return [];
  // A new play of an edited site can have identical ground and flows but a
  // different programme. The terrain itself stays fixed during each play.
  const key = t, authored = !!t.site?.program?.length;
  if (phasesCache.key === key) return phasesCache.list;
  const flows = t.flows, maxEnd = Math.max(...flows.map(f => f.t1));
  const shows = [...(t.shows || [])].sort((a, b) => a.t0 - b.t0 || a.t1 - b.t1);
  let maxOverlap = 0;
  for (let i = 0; i < shows.length; i++) {
    for (let j = i + 1; j < shows.length; j++) {
      maxOverlap = Math.max(maxOverlap, Math.min(shows[i].t1, shows[j].t1) - Math.max(shows[i].t0, shows[j].t0));
    }
  }
  const raw = [];
  const arrivalName = L("Arrival", "Aankomst"), changeName = L("Changeover", "Wissel"), departureName = L("Departure", "Vertrek");
  if (shows.length && (authored || maxOverlap <= 2.5)) {
    const firstStart = shows[0].t0;
    if (firstStart >= 2 || (authored && firstStart > 0)) raw.push({ name: arrivalName, t0: 0, t1: firstStart });
    let prevEnd = firstStart >= 2 ? firstStart : 0;
    for (let idx = 0; idx < shows.length; idx++) {
      const s = shows[idx];
      // the time between two acts: on a site with acts of its maker under a name no act is likely to carry
      if (idx > 0 && s.t0 > prevEnd + 1e-6) raw.push({ name: authored ? L("Between acts", "Tussen optredens") : changeName, t0: prevEnd, t1: s.t0 });
      raw.push({ name: s.name, t0: !authored && idx === 0 && firstStart < 2 ? 0 : s.t0, t1: s.t1, color: s.color });
      prevEnd = Math.max(prevEnd, s.t1);
    }
    if (maxEnd > prevEnd + 1e-6) {
      const after = flows.filter(f => f.t0 >= prevEnd - 1e-6);
      const depStart = after.length ? Math.min(...after.map(f => f.t0)) : prevEnd;
      raw.push({ name: departureName, t0: depStart, t1: maxEnd });
    }
  } else if (shows.length) {
    const lastEnd = Math.max(...shows.map(s => s.t1));
    const earlyEnds = shows.map(s => s.t1).filter(e => e < lastEnd - 1.5).sort((a, b) => a - b);
    const initFlows = flows.filter(f => f.t0 < 1);
    const arrEnd = initFlows.length ? Math.min(earlyEnds[0] || maxEnd, Math.max(...initFlows.map(f => Math.min(f.t1, 5)))) : Math.min(5, maxEnd);
    raw.push({ name: arrivalName, t0: 0, t1: arrEnd });
    if (earlyEnds.length) {
      const chStart = earlyEnds[0];
      const chFlows = flows.filter(f => f.t0 >= chStart - 0.5 && f.t0 < lastEnd - 2);
      const chEnd = chFlows.length ? Math.min(lastEnd - 1, Math.max(...chFlows.map(f => f.t1))) : Math.max(...earlyEnds) + 2;
      if (chEnd > chStart) raw.push({ name: changeName, t0: chStart, t1: chEnd });
    }
    const depStarts = flows.filter(f => f.t0 >= lastEnd - 1.5).map(f => f.t0);
    if (depStarts.length) {
      const depStart = Math.min(...depStarts);
      if (maxEnd > depStart) raw.push({ name: departureName, t0: depStart, t1: maxEnd });
    }
  } else {
    const arr = flows.filter(f => f.t0 < 5), mid = flows.filter(f => f.t0 >= 5 && f.t0 < 14), dep = flows.filter(f => f.t0 >= 14);
    if (arr.length) raw.push({ name: arrivalName, t0: Math.min(...arr.map(f => f.t0)), t1: Math.min(5, Math.max(...arr.map(f => f.t1))) });
    if (mid.length) raw.push({ name: L("Break", "Pauze"), t0: Math.min(...mid.map(f => f.t0)), t1: Math.min(14, Math.max(...mid.map(f => f.t1))) });
    if (dep.length) raw.push({ name: departureName, t0: Math.min(...dep.map(f => f.t0)), t1: maxEnd });
  }
  const active = [];
  for (const p of raw) {
    const hits = [];
    for (let i = 0; i < flows.length; i++) if (overlapsPhase(flows[i], p)) hits.push(i);
    if (!hits.length && !(authored && p.color)) continue;
    const fkey = hits.join(",");
    const prev = active[active.length - 1];
    if (!authored && prev && prev.fkey === fkey) {
      prev.t1 = Math.max(prev.t1, p.t1);
      if (prev.name === arrivalName || prev.name === changeName) { prev.name = p.name; prev.color = p.color; }
      continue;
    }
    active.push({ ...p, fkey, count: new Set(hits.map(i => routeKey(flows[i]))).size });
  }
  const totals = Object.create(null), seen = Object.create(null);
  for (const p of active) totals[p.name] = (totals[p.name] || 0) + 1;
  active.forEach((p, id) => {
    p.id = id;
    if (totals[p.name] > 1) { seen[p.name] = (seen[p.name] || 0) + 1; p.name = `${p.name} ${seen[p.name]}`; }
  });
  phasesCache = { key, list: active };
  return active;
}

function selectPhase(index) {
  const phases = eventPhases(activeTerrain());
  const next = index === null ? null : phases[index] || null;
  routeView.phase = routeView.phase && next && routeView.phase.id === next.id ? null : next;
  routeView.hoverPhase = null;
  routeView.done = false;
  if (routeView.flow) {
    // Keep the same connection selected even if another wave now leads the row.
    routeView.flow = routeWaves(routeView.flow, routeView.phase, shownFlows())[0] || null;
    routeView.path = game.gap = null;
  }
  $("rlist").scrollTop = 0;
  renderPanels();
}

// open: the flows that do not connect yet. With many routes each part says how many of its routes that leaves.
function renderPhases(open) {
  const bar = $("routePhases");
  if (!bar) return;
  const phases = game.mode === "build" ? eventPhases(activeTerrain()) : [];
  bar.hidden = phases.length < 2;
  if (bar.hidden) { phasesHtml = ""; return; }
  const many = manyRoutes(activeTerrain());
  const html = `<button type="button" data-phase="all" aria-pressed="true">${L("All", "Alles")}</button>`
    + phases.map(p => {
      const left = many && p.count ? openRoutes(p, open) : 0;
      return `<button type="button" data-phase="${p.id}" aria-pressed="false" title="${clockText(p.t0)}–${clockText(p.t1)} · ${p.count ? `${p.count} ${p.count === 1 ? L("route") : L("routes")}` : L("nobody sets off", "niemand vertrekt")}${left ? L(` · ${left} without a path`) : ""}"${p.count ? "" : " disabled"}>${p.color ? `<i style="background:${p.color}"></i>` : ""}${p.name}${left ? `<em>${left}</em>` : ""}</button>`;
    }).join("");
  if (html !== phasesHtml) { phasesHtml = html; bar.innerHTML = html; }
  const active = routeView.phase ? String(routeView.phase.id) : "all";
  for (const b of bar.children) b.setAttribute("aria-pressed", String(b.dataset.phase === active));
}

function syncPhasePreview() {
  const list = $("rlist"), phase = game.mode === "build" ? (routeView.hoverPhase || routeView.phase) : null;
  list.classList.toggle("phase-on", !!phase);
  if (phase) {
    const p0 = clamp(phase.t0 / EVENING_MINUTES * 100, 0, 100);
    const p1 = clamp(phase.t1 / EVENING_MINUTES * 100, 0, 100);
    list.style.setProperty("--p0", p0.toFixed(2) + "%");
    list.style.setProperty("--p1", Math.max(0, p1 - p0).toFixed(2) + "%");
  }
  const preview = game.mode === "build" && routeView.hoverPhase && !routeView.phase ? routeView.hoverPhase : null;
  const flows = activeTerrain()?.flows || [];
  let group = null, groupHit = false;
  const flush = () => { if (group) group.classList.toggle("pdim", !!preview && !groupHit); };
  for (const el of list.children) {
    if (el.classList.contains("from")) { flush(); group = el; groupHit = false; continue; }
    if (!el.classList.contains("to")) continue;
    const hit = !preview || (el.dataset.waves || el.dataset.f).split(",").some(idx => flows[+idx] && overlapsPhase(flows[+idx], preview));
    el.classList.toggle("pdim", !!preview && !hit);
    el.classList.toggle("pmatch", !!preview && hit);
    if (hit) groupHit = true;
  }
  flush();
}

function routeFocus() {
  const box = $("routeFocus"), { place, flow, phase } = routeView;
  box.hidden = game.mode !== "build" || (!place && !flow && !phase);
  if (box.hidden) return;
  const p = place && placeById(game.terrain, place);
  const title = flow ? flowName(flow)
    : p && phase ? `${p.name} · ${phase.name}`
    : p ? p.name
    : `${phase.name} · ${clockText(phase.t0)}–${clockText(phase.t1)}`;
  const waves = activeTerrain().flows.filter(f => matchesPlace(f) && overlapsPhase(f, phase));
  const detail = [];
  if (phase && !flow) {
    if (p) detail.push(`${clockText(phase.t0)}–${clockText(phase.t1)}`);
    const routeKeys = new Map();
    for (const w of waves) { const k = routeKey(w); if (!routeKeys.has(k)) routeKeys.set(k, w); }
    const totalRoutes = routeKeys.size, left = [...routeKeys.values()].filter(w => !isConnected(w)).length;
    const demand = heads(phaseVolume(waves, phase));
    detail.push(left ? L(`${totalRoutes - left} of ${totalRoutes} connected`, `${totalRoutes - left} van ${totalRoutes} verbonden`) : `${totalRoutes} ${totalRoutes === 1 ? "route" : "routes"}`);
    detail.push(L(`~${demand} people in this phase`, `~${demand} mensen in deze fase`));
  }
  if (p && !flow) {
    const svc = serviceOf(game.net, p);
    if (p.approach) detail.push(L("Scan on arrival. Leave through the same gate without scanning.", "Scan bij aankomst. Bij vertrek hoef je bij deze poort niet te scannen."));
    if (svc) {
      const noun = p.kind === "gate" ? (svc.servers === 1 ? "scanner" : "scanners") : (svc.servers === 1 ? L("counter", "balie") : L("counters", "balies"));
      detail.push(L(`${svc.servers} ${noun} · ${perHour(Math.floor(svc.servers * 60 / svc.time))}`));
      const pens = game.net.pens.filter(q => q.place === p.id);
      if (pens.length) detail.push(L(`${pens.length === 1 ? "queue pen" : pens.length + " queue pens"} for ${heads(pens.reduce((s, q) => s + penSize(q), 0))}`));
      const stalls = foodCourts(game.terrain).includes(p) ? game.net.toilets.filter(t => t.kind === "stall" && stallServes(game.terrain, game.net, t.id, p, routeGraphNow().graph)) : [];
      if (stalls.length) detail.push(L(`${stalls.length === 1 ? "food stall" : stalls.length + " food stalls"} · ${perHour(Math.floor(stalls.reduce((s, t) => { const o = serviceOf(game.net, game.net.nodes.get(t.id).place); return s + o.servers * 60 / o.time; }, 0)))} more`));
    }
    if (p.kind === "food" && !svc) detail.push(L("Open area. No staffed counters.", "Open terrein zonder bemande balies."));
    if (p.movable && game.mode === "build") detail.unshift(L("You choose where this stands. Pick Move, drag it, and press R to turn it."));
    if (p.maxDensity && (p.field || p.kind === "hall")) detail.push(L(`Room for ${heads(fieldRoom(p))}`));
    const screens = p.kind === "stage" ? screensFor(game).get(p.id) || [] : [];
    if (screens.length) detail.push(L(`${screens.length === 1 ? "big screen" : screens.length + " big screens"} for ${heads(screens.reduce((s, id) => s + fieldRoom(game.net.nodes.get(id).place), 0))} more`));
    if (p.field) {
      const count = openings(game.net, p.id), included = game.net.free.openings[p.id] || 1;
      detail.push(p.pitch ? L("Draw to the dotted stand edge to create an entrance.", "Teken een pad naar de stippellijn van de tribune om een ingang te maken.") : L("Draw to the field edge to open the fence.", "Teken een pad naar de rand van het veld om het hek te openen."));
      detail.push(L(`${count} open · next opening € ${fmt(count < included ? 0 : PRICES.entry)}`, `${count} open · volgende opening € ${fmt(count < included ? 0 : PRICES.entry)}`));
    }
    if (p.kind === "hall") detail.push(L("Connect paths to the door marked by the white dot.", "Sluit paden aan op de deur met de witte stip."));
    const starts = waves.filter(f => f.from === place), ends = waves.filter(f => f.to === place);
    if (starts.length) detail.push(`~${heads(phaseVolume(starts, phase))} ${L("leaving here", "vertrekken hier")}`);
    if (ends.length) detail.push(`~${heads(phaseVolume(ends, phase))} ${L("heading here", "komen hierheen")}`);
  }
  if (flow) {
    const group = routeWaves(flow, phase), multiple = group.length > 1;
    const counts = multiple ? `${group.length} ${L("waves", "golven")} · ~${heads(phaseVolume(group, phase))} ${L("people", "mensen")}` : waveWindow(flow, phase);
    detail.push((phase ? phase.name + ": " : "") + counts);
    if (multiple && flow.to !== "@shelter") detail.push(L("peak ", "piek ") + perHour(peakRate(group, phase)));
    if (phase && group.some(w => w.t0 < phase.t0 || w.t1 > phase.t1)) {
      detail.push(multiple ? L(`Full waves: ~${heads(volume(group))} people`, `Volledige golven: ~${heads(volume(group))} mensen`)
        : L("Full wave: ", "Hele golf: ") + waveWindow(flow));
    }
    if (!multiple && flow.to !== "@shelter") detail.push(perHour(flow.rate));
    if (isConnected(flow) && routeGraphNow().graph.net !== game.net) detail.push(L("Step-free route shown. Some visitors can take the stairs."));
    else detail.push(isConnected(flow) ? L("Shortest open path shown. Crowds and signs can change it.", "Het kortste open pad. Drukte en borden kunnen de route veranderen.") : L("Connection missing. Check the highlighted route.", "Verbinding ontbreekt. Bekijk de gemarkeerde route."));
  } else if (!phase) {
    detail.push(L("Select a route to trace it.", "Klik op een route om die te volgen."));
  }
  // a part by itself is left with the buttons above this box
  box.innerHTML = (p || flow ? "<button type=\"button\"></button>" : "") + "<strong></strong>";
  box.querySelector("strong").textContent = title;
  box.append(detail.join(" · "));
  const back = box.querySelector("button");
  if (!back) return;
  back.textContent = phase && manyRoutes(activeTerrain()) ? `← ${phase.name}` : L("All routes ×", "Alle routes ×");
  back.onclick = clearRouteFilter;
}

// Follow decreasing shortest-path costs, respecting one-way paths, separate field openings and mandatory gates.
function previewLeg(from, destinations) {
  const net = routeGraphNow().graph.net;
  // Include the time spent waiting for the boat when comparing a ferry with a walk.
  const length = e => e.kind === "service" ? Infinity : e.kind === "ferry" ? walkLength(e, edgeLength(net, e)) : edgeLength(net, e);
  const costs = costToTargets(net, destinations.flatMap(id => accessNodes(net, id)), length);
  let u = accessNodes(net, from).filter(id => costs.has(id)).sort((a, b) => costs.get(a) - costs.get(b))[0];
  const points = [];
  while (u !== undefined) {
    const n = net.nodes.get(u);
    points.push([n.x, n.y]);
    if (!costs.get(u)) break;
    let next;
    for (const e of edgesAt(net, u)) {
      if (!canWalk(e, u)) continue;
      const v = e.a === u ? e.b : e.a;
      if (costs.get(v) < costs.get(u) && Math.abs(costs.get(v) + length(e) - costs.get(u)) < 1e-6) {
        next = v; break;
      }
    }
    u = next;
  }
  return points;
}
function routePath(f) {
  const facilities = f.to === "@toilet" || f.to === "@shelter";
  const ids = facilities ? reachableFacilities(f).map(p => p.id) : [f.to];
  return f.via ? [previewLeg(f.from, [f.via]), previewLeg(f.via, ids)] : [previewLeg(f.from, ids)];
}

function bowedArc(a, b, opposing) {
  const l = dist(a[0], a[1], b[0], b[1]);
  if (l < 1) return [a, b];
  const nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
  const bow = opposing ? Math.min(13, l * 0.14) : Math.min(5.5, l * 0.055);
  const mx = (a[0] + b[0]) / 2 + nx * bow, my = (a[1] + b[1]) / 2 + ny * bow;
  const pts = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16, u = 1 - t;
    pts.push([u * u * a[0] + 2 * u * t * mx + t * t * b[0], u * u * a[1] + 2 * u * t * my + t * t * b[1]]);
  }
  return pts;
}

function flowArcPoints(f, opposing) {
  const t = game.terrain, from = placeById(t, f.from);
  if (!from) return null;
  let to = null;
  if (f.to === "@toilet" || f.to === "@shelter") {
    const blocks = reachableFacilities(f).map(b => game.net.nodes.get(b.id).place);
    if (!blocks.length) return { origin: from, missingFacility: true };
    to = blocks.reduce((best, p) => dist(from.x, from.y, p.x, p.y) < dist(from.x, from.y, best.x, best.y) ? p : best);
  } else {
    to = placeById(t, f.to);
  }
  if (!to) return null;
  const a = [from.x, from.y], b = [to.x, to.y];
  if (f.via) {
    const v = placeById(t, f.via);
    if (v) return { origin: from, dest: to, legs: [bowedArc(a, [v.x, v.y], opposing), bowedArc([v.x, v.y], b, opposing)] };
  }
  return { origin: from, dest: to, legs: [bowedArc(a, b, opposing)] };
}

// The routes of a part or a place as arcs, worked out once per change of the design or the choice.
let arcCache = {};
function flowArcs(phase) {
  const { gen, net, crowdScale } = game, { place } = routeView, c = arcCache;
  if (c.gen === gen && c.net === net && c.crowdScale === crowdScale && c.place === place && c.phase === phase) return c.items;
  const items = listFlowArcs(phase);
  arcCache = { gen, net, crowdScale, place, phase, items };
  return items;
}
function listFlowArcs(activePhase) {
  const t = activeTerrain(), matching = t.flows.filter(f => matchesPlace(f) && overlapsPhase(f, activePhase));
  const grouped = new Map(), directions = new Set();
  for (const f of matching) {
    directions.add(f.from + ">" + f.to);
    const k = routeKey(f);
    if (!grouped.has(k)) grouped.set(k, { f, waves: [] });
    grouped.get(k).waves.push(f);
  }
  for (const group of grouped.values()) group.rate = peakRate(group.waves, activePhase);
  const graph = routeGraphNow().graph;
  for (const group of grouped.values()) {
    const f = group.f, targets = f.to === "@toilet" || f.to === "@shelter" ? null : [f.to];
    group.geom = flowArcPoints(f, directions.has(f.to + ">" + f.from));
    group.linked = isConnected(f);
    // with a gate on the way, the walk to the gate can have its path while the rest has none
    group.legs = f.via && targets ? [graph.canReach([f.from], [f.via]), graph.canReach([f.via], targets)] : [group.linked];
  }
  // What still needs a path lies on top. Then the biggest routes first: where labels would cover each other, the
  // smaller ones give way (placeLabels).
  return [...grouped.values()].sort((p, q) => q.linked - p.linked || q.rate - p.rate);
}
// A line is broader for more people, and dashed while it has no path. Once it has one it turns pale and drops its
// number, so what stands out is what is left to build. With nothing left, or with a place selected, every route shows
// its number: then the question is how much each path has to carry.
function drawConcurrentFlows(activePhase, activeFlow) {
  const items = flowArcs(activePhase), all = !!routeView.place || items.every(r => r.linked), showLabels = !activeFlow;
  const dots = new Map();
  for (const { f, rate, waves, geom, linked, legs } of items) {
    if (!geom) continue;
    const col = geom.origin.color || AMBER;
    dots.set(geom.origin.id, [geom.origin.x, geom.origin.y, col]);
    if (geom.missingFacility) {
      markCircle(geom.origin.x, geom.origin.y, 11, ink(EDGE, 3.6));
      markCircle(geom.origin.x, geom.origin.y, 11, ink(col, 1.8, "4 3"));
      if (showLabels) markNote(toName(f), geom.origin.x, geom.origin.y, { prio: 1.5, color: col, prefer: [0, -16] });
      continue;
    }
    dots.set(geom.dest.id, [geom.dest.x, geom.dest.y, geom.dest.color || "#fff"]);
    const label = showLabels && (!linked || all) ? (f.to === "@shelter" ? `~${heads(phaseVolume(waves, activePhase))}` : perHour(rate)) : "";
    geom.legs.forEach((pts, idx) => {
      const opacity = activeFlow ? 0.28 : !legs[idx] ? 0.9 : all ? 0.7 : 0.35;
      drawFlowArc(pts, col, flowWidth(rate), !legs[idx], idx === geom.legs.length - 1 ? label : "", opacity, 1.5 + rate / 10000);
    });
  }
  for (const [x, y, col] of dots.values()) markCircle(x, y, 4.5, ink(EDGE, 2, "", col));
}

// 300 people an hour is a thin line, 4,000 or more the broadest.
const flowWidth = rate => 2.5 + 6.5 * Math.min(1, rate / 400);

function drawRoutePreview() {
  const { place, flow, phase, hoverPhase, hoverFlow } = routeView;
  const activePhase = hoverPhase || phase, focus = hoverFlow || flow;
  const waves = focus ? routeWaves(focus, activePhase) : [];
  const activeFlow = waves.length ? focus : null;
  if (activePhase || place) drawConcurrentFlows(activePhase, activeFlow);
  if (activeFlow) {
    let lines;
    if (activeFlow === flow) {
      routeView.path ||= routePath(flow);
      lines = routeView.path;
    } else {
      const hkey = game.gen + ":" + game.crowdScale + ":" + activeTerrain().flows.indexOf(activeFlow);
      if (routeView.hoverKey !== hkey) { routeView.hoverKey = hkey; routeView.hoverPath = routePath(activeFlow); }
      lines = routeView.hoverPath;
    }
    const label = activeFlow.to === "@shelter" ? `~${heads(phaseVolume(waves, activePhase))}` : perHour(peakRate(waves, activePhase));
    const connectedLine = lines.some(line => line.length > 1);
    if (connectedLine) {
      for (const line of lines) if (line.length > 1) {
        markLine(line, ink(EDGE, 5));
        markLine(line, ink(AMBER, 3, "9 5") + ` stroke-dashoffset="${(-performance.now() / 50).toFixed(1)}"`);
        for (const [x, y] of [line[0], line.at(-1)]) markCircle(x, y, 5, ink(EDGE, 2, "", AMBER));
      }
      // what it carries, at the middle of the walk: the label of the route in hand goes before the others
      const walk = lines.reduce((a, b) => b.length > a.length ? b : a), mid = walk[walk.length >> 1], origin = placeById(game.terrain, activeFlow.from);
      markNote(label, ...mid, { prio: 2, color: origin?.color || AMBER, prefer: [0, -16] });
    } else {
      const geom = flowArcPoints(activeFlow, false);
      if (geom && geom.legs) {
        geom.legs.forEach((pts, idx) => drawFlowArc(pts, AMBER, 3, true, idx === geom.legs.length - 1 ? label : "", 0.98, 2));
        markCircle(geom.origin.x, geom.origin.y, 5, ink(EDGE, 2, "", AMBER));
        markCircle(geom.dest.x, geom.dest.y, 5, ink(EDGE, 2, "", AMBER));
      }
    }
  } else if (place) {
    const p = placeById(game.terrain, place);
    drawHintRing([p.x, p.y]);
  }
}

function selectRoute(row) {
  const f = activeTerrain().flows[+row.dataset.f];
  if (!f || game.mode !== "build") return;
  game.sel = game.gap = routeView.path = null;
  routeView.flow = routeView.flow === f ? null : f;
  if (routeView.flow && !isConnected(f)) showFlowGap(f, flowName(f));
  renderPanels();
}

// Wire phase filter and route hover interactions once the DOM is ready.
{
  const bar = document.getElementById("routePhases"), list = document.getElementById("rlist");
  if (bar) {
    bar.onclick = e => {
      const b = e.target.closest("button[data-phase]");
      if (!b || game.mode !== "build") return;
      selectPhase(b.dataset.phase === "all" ? null : +b.dataset.phase);
    };
    bar.onmouseover = e => {
      const b = e.target.closest("button[data-phase]");
      if (!b || game.mode !== "build") return;
      const next = b.dataset.phase === "all" ? null : eventPhases(activeTerrain())[+b.dataset.phase] || null;
      if (routeView.hoverPhase !== next) { routeView.hoverPhase = next; syncPhasePreview(); }
    };
    bar.onpointerleave = () => {
      if (routeView.hoverPhase) { routeView.hoverPhase = null; syncPhasePreview(); }
    };
  }
  document.getElementById("short").onclick = e => {
    const b = e.target.closest("[data-loose]");
    if (b && game.mode === "build") showLoose(+b.dataset.loose);
  };
  if (list) {
    list.onmouseover = e => {
      if (game.mode !== "build") return;
      const row = e.target.closest("[data-f]");
      const f = row ? activeTerrain().flows[+row.dataset.f] : null;
      if (routeView.hoverFlow !== f) routeView.hoverFlow = f;
    };
    list.onpointerleave = () => { routeView.hoverFlow = null; };
  }
}

// A facility is shared by all fields that can walk there and back. Count each block once.
// The panel shows demand, not a promise that everyone will arrive in time.
function reachableFacilities(f) {
  const cache = routeGraphNow(), key = f.from + ">" + f.to;
  let list = cache.facilities.get(key);
  if (!list) {
    const kind = f.to.slice(1), graph = cache.graph;
    list = game.net.toilets.filter(t => (t.kind || "toilet") === kind &&
      graph.canReach([f.from], [t.id]) && graph.canReach([t.id], [f.from]));
    cache.facilities.set(key, list);
  }
  return list;
}
// ---------- Facilities that add nothing yet ----------
// looseFacilities (network.js) for the design as it stands, worked out once per change.
let looseCache = { gen: -1, net: null, list: [] };
function looseNow() {
  if (looseCache.gen !== game.gen || looseCache.net !== game.net) looseCache = { gen: game.gen, net: game.net, list: looseFacilities(game.terrain, game.net, routeGraphNow().graph) };
  return looseCache.list;
}
// For diagnosis: the toilet blocks, food stalls, big screens and shelter tents (records of game.net.toilets) that no route can use.
function unconnectedFacilities() {
  return looseNow().filter(f => f.kind !== "ehbo" && f.kind !== "pen").map(f => game.net.toilets.find(t => t.id === f.id));
}
const LOOSE_NAMES = { toilet: L("Toilet block"), shelter: L("Shelter tent"), stall: L("Food stall"), screen: L("Big screen"), pen: L("Queue pen"), ehbo: L("First-aid post") };
// Why a loose facility adds nothing, and what joins it.
function looseWhy(f) {
  const what = f.kind === "ehbo" ? L("the post") : f.kind === "shelter" ? L("the tent") : f.kind === "stall" ? L("the stall") : f.kind === "screen" ? L("the screen") : f.kind === "pen" ? L("the pen") : L("the block");
  if ((f.reason === "bare" || f.reason === "apart") && f.join?.blocked) return L(`No straight path fits between ${what} and the routes. Lead a path around what is in the way, or move ${what} closer to a path.`);
  return {
    none: L(`No route on this site goes to ${f.kind === "shelter" ? "a shelter" : f.kind === "stall" ? "a food court with counters" : f.kind === "screen" ? "a stage it can show" : "the toilets"}. Remove ${what} to get the money back.`),
    bare: f.kind === "screen" ? L("No path reaches it yet. Drag one from its white dot or the edge of its field to the path the dashed line points at.") : L("No path reaches its white dot yet. Drag a short path from the dot to the path the dashed line points at."),
    apart: f.kind === "ehbo" ? L("Its path joins no route. Connect that path where the dashed line points.") : L("Its path joins none of the routes that need it. Connect it where the dashed line points."),
    onward: L(`People at ${what} also walk on to ${f.next?.name}. No path leads there from ${what} yet.`),
    there: L(`One-way paths stop people from getting to ${what}. Turn one of them round or add a path.`, "Eenrichting blokkeert de heenweg. Draai een pijl om of voeg een pad toe."),
    back: L(`One-way paths stop people from getting back from ${what}. Turn one of them round or add a path.`, "Eenrichting blokkeert de terugweg. Draai een pijl om of voeg een pad toe."),
    pen: L("No path beside it leads to its counters any more. Move it next to a path, or remove it."),
    far: L("No path passes within 8 m, so the medics cannot set off. Move it next to a path."),
  }[f.reason];
}
// The headline: what it costs and that it adds nothing for that money.
function looseHead(f) {
  const t = f.kind !== "ehbo" && game.net.toilets.find(b => b.id === f.id), pen = f.kind === "pen" && game.net.pens.find(q => q.id === f.id), paid = !(t && t.given || pen && pen.given), price = pen ? penCost(pen) : PRICES[f.kind];
  const gives = f.kind === "ehbo" ? L("no first aid") : f.kind === "shelter" ? L("no shelter") : f.kind === "screen" ? L("no room to watch") : pen ? L("no room") : L("no capacity");
  return f.reason === "none" ? L(`${LOOSE_NAMES[f.kind]} not needed`)
    : L(`${LOOSE_NAMES[f.kind]} not connected`) + (paid ? L(`: its € ${fmt(price)} adds ${gives} yet`) : "");
}
function showLoose(i) {
  const f = looseNow()[i];
  if (!f) return;
  const at = [f.at, ...(f.join ? [f.join.to] : [])];
  bringIntoView(at.map(([x, y]) => ({ x, y })));
  game.gap = { at, until: performance.now() + 3500 };
  toast(`${looseHead(f)}. ${looseWhy(f)}`, true);
}
// On the map while building: a dashed outline round each loose facility, a label, and a dashed line to the path
// that would join it.
function drawLooseFacilities() {
  for (const f of looseNow()) {
    if (f.kind === "pen") { fine(markShape, AMBER, "4 4", penCorners(game.net.pens.find(q => q.id === f.id))); markLabel(L("Not beside a path"), ...f.at, AMBER, 12, 2.5); continue; }
    const [x, y] = f.at, p = f.kind !== "ehbo" && game.net.nodes.get(f.id)?.place;
    const box = p ? placeBounds(p) : { x0: x - 2.5, y0: y - 2, x1: x + 2.5, y1: y + 2 }, top = Math.min(box.y0, y);
    fine(markBox, AMBER, "4 4", { x0: box.x0 - 1, y0: box.y0 - 1, x1: box.x1 + 1, y1: box.y1 + 1 });
    if (f.join) {
      if (!f.join.blocked) fine(markLine, AMBER, "3 4", [f.join.from, f.join.to]);
      markCircle(...f.join.to, 4, ink(EDGE, 1.5, "", AMBER));
    }
    const label = f.reason === "none" ? L("Not needed here") : f.reason === "there" || f.reason === "back" ? L("One-way blocks it", "Eenrichting blokkeert dit pad") : L("Not connected");
    markLabel(label, (box.x0 + box.x1) / 2, top, AMBER, 12, 2.5);
  }
}

function facilitySummary(flows) {
  const lines = looseNow().map((f, i) => `<button type="button" class="loose" data-loose="${i}">${looseHead(f)}</button>`);
  for (const target of ["@shelter", "@toilet"]) {
    const requests = flows.filter(f => f.to === target);
    if (!requests.length) continue;
    const blocks = new Set(requests.flatMap(reachableFacilities));
    if (!blocks.size) continue;
    if (target === "@shelter") {
      lines.push(L(`Shelter · ${heads(blocks.size * SHELTER_CAP)} places across the site · about ${heads(volume(requests))} requested`, `Schuilen · ${heads(blocks.size * SHELTER_CAP)} plekken op het terrein · ongeveer ${heads(volume(requests))} nodig`));
    } else {
      let capacity = 0;
      for (const b of blocks) {
        const svc = serviceOf(game.net, game.net.nodes.get(b.id).place);
        capacity += svc.servers * 60 / svc.time;
      }
      const peak = peakRate(requests);
      if (peak > capacity) {
        const t = game.terrain;
        const end = t.train ? t.train.at : Math.max(...t.flows.map(f => f.t1)) + clearanceMinutes(t);
        const deadline = t.train ? L(`Train leaves at ${clockText(end)}.`, `De trein vertrekt om ${clockText(end)}.`) : L(`Everyone must be out by ${clockText(end)}.`, `Iedereen moet om ${clockText(end)} weg zijn.`);
        const span = requests.length === 1 ? L(` in ${eventDuration((requests[0].t1 - requests[0].t0) * 60)}`) : "";
        lines.push(L(`Toilets · ${heads(volume(requests))} visitors${span} · peak ${perHour(peak)} · service ${perHour(Math.floor(capacity))}. `, `Toiletten · ${heads(volume(requests))} bezoekers${span} · piek ${perHour(peak)} · capaciteit ${perHour(Math.floor(capacity))}. `) + deadline);
      }
    }
  }
  return lines.join("<br>");
}
