"use strict";

// The top bar and the routes card.

// Shared reachability cache for the current build network, invalidated whenever game.gen or game.net changes.
let routeGraphCache = { gen: -1, net: null, graph: null, routes: null, facilities: null };
function routeGraphNow() {
  if (routeGraphCache.gen !== game.gen || routeGraphCache.net !== game.net) {
    routeGraphCache = { gen: game.gen, net: game.net, graph: buildConnectivity(game.net), routes: new Map(), facilities: new Map() };
  }
  return routeGraphCache;
}

// A toilet route only counts once people can get there and back.
function routeConnected(net, f, graph = null) {
  const reach = graph ? (a, b, v) => graph.canReach(a, b, v) : (a, b, v) => connected(net, a, b, v);
  return f.to === "@toilet" || f.to === "@shelter"
    ? net.toilets.some(t => (t.kind || "toilet") === f.to.slice(1) && reach([f.from], [t.id]) && reach([t.id], [f.from]))
    : reach([f.from], [f.to], f.via);
}
function isConnected(f) {
  const cache = routeGraphNow(), key = routeKey(f);
  let ok = cache.routes.get(key);
  if (ok === undefined) {
    ok = routeConnected(game.net, f, cache.graph);
    cache.routes.set(key, ok);
  }
  return ok;
}
function showFlowGap(f, label) {
  if (f.via && !connected(game.net, [f.from], [f.via])) showGap([f.from], f.via, label);
  else showGap([f.via || f.from], f.to, label);
}
const toName = f => f.to === "@toilet" ? L("Toilets", "Toiletten") : f.to === "@shelter" ? L("Shelter", "Schuilen") : placeById(game.terrain, f.to).name;
const flowName = f => [placeById(game.terrain, f.from).name, viaName(f), toName(f)].filter(Boolean).join(" → ");
// the biggest groups first: on a large terrain the list does not fit, and those are the ones that decide the evening
const shownFlows = (t = activeTerrain()) => [...t.flows].sort((a, b) => b.rate * (b.t1 - b.t0) - a.rate * (a.t1 - a.t0));

// A route that does not connect yet: show where it breaks off, with rings on the two ends that come nearest each other
// or on the place no path reaches yet. The camera goes there when that is out of sight.
function showGap(from, to, label) {
  const net = routeGraphNow().graph.net, targets = to === "@toilet" || to === "@shelter" ? net.toilets.filter(b => (b.kind || "toilet") === to.slice(1)).map(b => b.id) : [to];
  if (!targets.length) { toast(L(`${label}: first place ${to === "@shelter" ? "a shelter tent" : "toilets"}.`, `${label}: zet eerst ${to === "@shelter" ? "een schuiltent" : "toiletten"} neer.`), true); return; }
  // every point a set of places reaches over the paths, whichever way they run
  const reach = ids => {
    const seen = new Set(ids.flatMap(id => accessNodes(net, id))), todo = [...seen];
    while (todo.length) {
      const u = todo.pop();
      for (const e of edgesAt(net, u)) { const v = e.a === u ? e.b : e.a; if (e.kind !== "service" && !seen.has(v)) { seen.add(v); todo.push(v); } }
    }
    return [...seen].map(id => net.nodes.get(id));
  };
  const a = reach(from), b = reach(targets), bare = nodes => nodes.every(n => !edgesAt(net, n.id).length);
  const name = id => { const p = net.nodes.get(id).place; return p.kind === "toilet" ? L("the toilets", "de toiletten") : p.kind === "shelter" ? L("the shelter tent", "de schuiltent") : p.name; };
  let at = [], text;
  if (net !== game.net && routeConnected(game.net, { from: from[0], to }, buildConnectivity(game.net, true))) {
    text = L("One in five visitors needs a route without steps. Add a path or change the stairs to a footbridge with ramps.");
    const stairs = [...game.net.edges.values()].find(e => e.kind === "stairs" && edgeEnds(net, e).some(n => a.includes(n)) && edgeEnds(net, e).some(n => b.includes(n)));
    if (stairs) at = edgeEnds(net, stairs);
  }
  else if (a.some(n => b.includes(n))) text = L("one-way blocks this route. Reverse the arrow or allow both ways.", "eenrichting blokkeert deze route. Keer de pijl om of sta beide kanten toe.");
  else if (bare(a)) { at = [net.nodes.get(from[0])]; text = L(`no path leaves ${name(from[0])} yet.`, `vanaf ${name(from[0])} loopt nog geen pad.`); }
  else if (bare(b)) { at = [net.nodes.get(targets[0])]; text = L(`no path leads to ${name(targets[0])} yet.`, `naar ${name(targets[0])} loopt nog geen pad.`); }
  else {
    let best = Infinity;
    for (const p of a) for (const q of b) { const d = dist(p.x, p.y, q.x, q.y); if (d < best) { best = d; at = [p, q]; } }
    // the gap can also end halfway along a path: an end on one side that stops just short of a path on the other
    for (const [ps, qs] of [[a, b], [b, a]]) for (const p of ps) for (const e of net.edges.values()) {
      if (e.kind === "service" || !qs.includes(net.nodes.get(e.a))) continue;
      const [c, d] = edgeEnds(net, e), q = projectOnSegment(p.x, p.y, c.x, c.y, d.x, d.y);
      if (q.d < best) { best = q.d; at = [p, q]; }
    }
    text = L("a piece of path is still missing between the two rings.", "tussen de twee ringen ontbreekt nog een stuk pad.");
  }
  toast(`${label}: ${text}`, true);
  if (!at.length) return;
  bringIntoView(at);
  game.gap = { at: at.map(n => [n.x, n.y]), until: performance.now() + 3500 };
}
// The camera goes to points of the site ({ x, y } each) when one of them is out of sight.
function bringIntoView(at) {
  const r = room(), pad = 70, xs = at.map(n => n.x), ys = at.map(n => n.y);
  const inSight = at.every(n => { const p = toS(n.x, n.y); return p && p[0] > r.l + pad && p[0] < innerWidth - r.r - pad && p[1] > r.t + pad && p[1] < innerHeight - r.b - pad; });
  if (!inSight) {
    const wide = Math.max(...xs) - Math.min(...xs), high = Math.max(...ys) - Math.min(...ys);
    fly(() => {
      view.zoom = Math.min(view.zoom, (freeW() - 2 * pad) / view.S0 / (wide || 1), (freeH() - 2 * pad) / view.S0 / (high || 1));
      view.cx = (Math.min(...xs) + Math.max(...xs)) / 2; view.cy = (Math.min(...ys) + Math.max(...ys)) / 2; applyCamera();
    });
  }
}
$("rlist").onclick = e => {
  const row = e.target.closest("[data-f]");
  if (row) selectRoute(row);
  if (e.target.closest(".done")) { routeView.done = !routeView.done; renderPanels(); }
};
$("rhint").onclick = e => { const next = e.target.closest("[data-next]"); if (next) selectPhase(+next.dataset.next); };

let routesHtml = "";

// A short, optional goal in the existing route card. Count connections, not
// particular paths. Starting elsewhere, or choosing a later part or a place, keeps the usual help.
function warmupHint(t, lines, open) {
  const part = t.easyStart?.warmup;
  if (!part || game.mode !== "build" || routeView.phase?.id || routeView.place || routeView.flow) return "";
  if (![...game.net.edges.values()].some(e => !e.given)) return "";
  let total = 0, linked = 0;
  for (const [f] of lines.values()) {
    if (part.stops.includes(f.from) && part.stops.includes(f.to)) {
      total++;
      if (!open.has(f)) linked++;
    } else if (!open.has(f)) return "";
  }
  if (!total) return "";
  const count = L(`${linked}/${total} local routes.`, `${linked}/${total} lokale routes.`);
  return count + " " + (linked === total ? part.next : part.start);
}

// The goal as a number, with the rest and how it went before (note) on a line under it.
function goalFacts(t, note) {
  const small = text => text ? `<small>${text}</small>` : "";
  if (t.custom && !t.goal && !t.train) return (arrivalGoal(t.site) || L("No goal yet", "Nog geen doel") + small(L("keep everyone safe", "hou iedereen veilig")));
  if (t.train) return L(`${heads(t.train.minimum)} people`, `${heads(t.train.minimum)} mensen`) + small([L(`on the ${clockText(t.train.at)} train`, `op de trein van ${clockText(t.train.at)}`), note].filter(Boolean).join(" · "));
  return L(`${fmt(t.goal)} points`, `${fmt(t.goal)} punten`) + small(note);
}

// Budget bar reference ceiling: the budget of a custom site, Gold in a challenge, or Bronze threshold on campaign sites.
function barCeiling(t = game.terrain) {
  return t.custom || t.week ? budgetOf() : challenge ? limitBudget(t) : medalBudget(t, "bronze", game.crowdScale);
}

// The bar under the cost ends at the Bronze limit. This marks the limits of the better medals this crowd can win.
function medalLimits(t, scale) {
  const wins = m => m.id !== "passed" && m.id !== "bronze" && scale >= m.minScale && (m.id !== "full" || fullRevealed(t));
  return MEDALS.filter(wins).map(m => `<s style="left:${medalBudget(t, m.id, scale) / barCeiling(t) * 100}%"></s>`).join("");
}

// Beside the medal: the limit of the next one, or what is left when only more people give a better one.
function nextMedalNote(t, spent, scale, current, ready) {
  const showFull = fullRevealed(t);
  const toSpare = id => L(`€ ${fmt(medalBudget(t, id, scale) - Math.round(spent))} to spare`);
  const perVis = fmtPerVisitor(costPerVisitor(spent, t, scale)) + L("/visitor");
  if (!ready) {
    const cap = scale >= 1.5 && showFull ? L(`Full Capacity ≤ € ${fmt(medalBudget(t, "full", scale))}`)
      : scale >= 1.25 ? L(`Platinum ≤ € ${fmt(medalBudget(t, "platinum", scale))}`)
      : L(`Gold ≤ € ${fmt(medalBudget(t, "gold", scale))}`);
    return cap;
  }
  if (current.id === "passed") return L(`Bronze ≤ € ${fmt(medalBudget(t, "bronze", scale))}`);
  if (current.id === "bronze") return L(`Silver ≤ € ${fmt(medalBudget(t, "silver", scale))}`);
  if (current.id === "silver") return L(`Gold ≤ € ${fmt(medalBudget(t, "gold", scale))}`);
  if (current.id === "gold") {
    return scale < 1.25
      ? toSpare("gold")
      : L(`Platinum ≤ € ${fmt(medalBudget(t, "platinum", scale))}`);
  }
  if (current.id === "platinum") {
    if (!showFull) return perVis;
    return scale < 1.5
      ? toSpare("platinum")
      : L(`Full Capacity ≤ € ${fmt(medalBudget(t, "full", scale))}`);
  }
  return perVis;
}

// Popover content: quick crowd scale buttons + live medal ladder at the active crowd size.
function medalPopoverHtml(t, spent, scale, ready) {
  const scales = crowdScalesFor(t), r = record(t.id), earnedRank = medalRank(r.medal);
  const showFull = fullRevealed(t), raw = medalFor(t, spent, scale);
  const current = !showFull && raw.id === "full" ? medalOf("platinum") : raw;
  const scaleBtns = scales.map(s =>
    `<button type="button" data-sc="${s}" class="${s === scale ? "on" : ""}" aria-pressed="${s === scale}">${scaleText(s)}</button>`
  ).join("");
  const tiers = MEDALS.filter(m => m.id !== "passed" && (m.id !== "full" || showFull));
  const rows = tiers.map(m => {
    const cap = medalBudget(t, m.id, scale);
    const epv = fmtPerVisitor(costPerVisitor(cap, t, scale));
    const earned = earnedRank >= medalRank(m.id);
    const active = ready && current.id === m.id;
    const needCrowd = scale < m.minScale;
    const gap = spent - cap;
    const right = needCrowd ? L(`needs ${scaleText(m.minScale)}+`)
      : gap > 0 ? L(`trim € ${fmt(gap)}`)
      : L(`≤ € ${fmt(cap)}`);
    const sub = m.minScale > 1
      ? L(`From ${scaleText(m.minScale)} crowd · ≤ ${epv}/visitor`)
      : L(`≤ € ${fmt(cap)} · ≤ ${epv}/visitor`);
    return `<div class="mrow${active ? " on" : ""}${earned ? " won" : ""}" data-m="${m.id}">`
      + `<b><i class="mdot m-${m.id}"></i>${m.name}</b>`
      + `<small>${sub}</small>`
      + `<span class="${needCrowd || gap > 0 ? "trim" : "ok"}">${right}${earned ? `<small>${L("✓ earned")}</small>` : ""}</span>`
      + `</div>`;
  }).join("");
  return `<div class="mpop-sec"><span class="label">${L("Crowd size")} · ${fmt(plannedVisitors(t, scale))} ${L("visitors")}</span><div class="mscales">${scaleBtns}</div></div>`
    + `<div class="mpop-sec"><span class="label">${L("Medals at")} ${scaleText(scale)} · ${fmtPerVisitor(costPerVisitor(spent, t, scale))}${L("/visitor")}</span><div class="mlist">${rows}</div></div>`
    + `<p>${L("Build freely. Higher medals include every lower medal. Raise the crowd above 100% for Platinum.")}</p>`;
}

function renderPanels() {
  const base = game.terrain, ev = game.ev, t = ev ? ev.terrain : activeTerrain(), inEvening = game.mode === "evening";
  const flows = shownFlows(t), open = new Set(ev ? [] : flows.filter(f => !isConnected(f)));
  if (!inEvening) {
    const rawSpent = networkCost(game.net), spent = designCost(game.net), budget = budgetOf();
    const visitors = n => `${fmt(n)}<small> ${L("visitors")}</small>`;
    $("crowd").classList.toggle("fixed", !!(base.custom || base.week));   // no other crowd to choose
    set($("crowd"), "hidden", false);
    if (base.custom || base.week) {
      const room = budget - rawSpent;
      set($("cvis"), "innerHTML", visitors(crowdPeople(base, 1)));
      set($("limits"), "innerHTML", "");
      set($("blabel"), "textContent", "Budget");
      set($("spent"), "textContent", `€ ${fmt(spent)}`);
      set($("cap"), "textContent", budget === Infinity ? L("unlimited", "onbeperkt") : room >= 0 ? L(`of € ${fmt(budget)}`, `van € ${fmt(budget)}`) : L(`€ ${fmt(-room)} too much`, `€ ${fmt(-room)} te veel`));
      set($("bar").style, "width", rawSpent && Number.isFinite(budget) ? Math.min(100, rawSpent / budget * 100) + "%" : "0%");
      set($("budget"), "className", room < 0 ? "cell over" : "cell");
      set($("budget"), "title", budget === Infinity ? L("Build what you like", "Bouw wat je wilt") : room >= 0 ? L(`€ ${fmt(Math.round(budget) - spent)} left`, `€ ${fmt(Math.round(budget) - spent)} over`) : L("Over site budget"));
      set($("lvl"), "textContent", base.week ? L(`Weekly puzzle · ${fmt(crowdPeople(base, 1))} people`) : L("Custom site", "Eigen terrein"));
      set($("levels"), "innerHTML", "");
    } else {
      const scale = game.crowdScale, scales = crowdScalesFor(base), si = scales.indexOf(scale);
      const ready = spent > 0 && !open.size, showFull = fullRevealed(base);
      const rawMedal = medalFor(base, spent, scale);
      const current = !showFull && rawMedal.id === "full" ? medalOf("platinum") : rawMedal;
      const ceil = barCeiling(base), canEdit = game.mode === "build";
      const r = record(base.id), bestMedal = r.medal && medalOf(r.medal);
      set($("cscale"), "textContent", scaleText(scale));
      set($("cvis"), "innerHTML", visitors(plannedVisitors(base, scale)));
      set($("limits"), "innerHTML", challenge ? "" : medalLimits(base, scale));
      set($("cdown"), "disabled", !canEdit || si <= 0);
      set($("cup"), "disabled", !canEdit || si < 0 || si >= scales.length - 1);
      set($("cscale"), "disabled", !canEdit);
      set($("blabel"), "textContent", !ready ? L("Cost") : current.id === "passed" ? L("Free build") : current.name);
      set($("spent"), "textContent", `€ ${fmt(spent)}`);
      set($("cap"), "textContent", nextMedalNote(base, spent, scale, current, ready));
      set($("bar").style, "width", spent && ceil ? Math.min(100, spent / ceil * 100) + "%" : "0%");
      set($("budget"), "className", `cell${canEdit ? " clickable" : ""}${ready ? ` m-${current.id}` : ""}`);
      set($("budget"), "title", canEdit ? L("Click to view all medal targets and crowd sizes") : "");
      set($("lvl"), "textContent", `${L("Site", "Terrein")} ${game.index + 1}` + (bestMedal ? ` · ${bestMedal.name}` : ""));
      set($("levels"), "innerHTML", medalPopoverHtml(base, spent, scale, ready));
    }
    const r = base.custom ? siteRecord(base.site) : record(base.id);
    const note = !r.passed || base.week && challengeNote("own") ? ""
      : base.custom || base.week ? L(`passed${t.train ? "" : ` with ${fmt(r.best)}`}`, `gehaald${t.train ? "" : ` met ${fmt(r.best)}`}`)
      : (r.medal ? L(`${medalOf(r.medal).name} won`) : L("passed")) + (r.holds ? L(` · holds ${fmt(r.holds.people)}`) : r.crowd > 1 ? L(` · ${scaleText(r.crowd)} max`) : "");
    set($("goalv"), "innerHTML", goalFacts(t, note));
    if (challenge) showChallengeBar(designCost(game.net));
    set($("undo"), "disabled", !game.undo.length); set($("redo"), "disabled", !game.redo.length);
    set($("clear"), "disabled", game.mode !== "build" || (!game.net.edges.size && !game.net.toilets.length && !Object.keys(game.net.spots).length));
  } else {
    if (!base.custom && walkingCrowd() > 1) set($("lvl"), "textContent", `${L("Site", "Terrein")} ${game.index + 1} · ${scaleText(walkingCrowd())} ${L("crowd")}`);
    set($("pause"), "ariaLabel", game.paused ? L("Resume", "Verder") : L("Pause", "Pauze"));
    set($("pause"), "title", game.paused ? L("Resume (space)") : L("Pause (space)"));
    if (!$("routes").open) return;
  }

  // on a small screen the card covers the map: it folds itself once everything is connected
  if (game.mode === "build" && open.size !== game.openCount && !open.size && !docked()) $("routes").open = false;
  game.openCount = open.size;
  if (game.mode === "build" && needsNow() !== needsShown) renderCards();
  renderPhases(open);
  routeFocus();
  // Group waves on the same route.
  const lines = new Map();
  for (const f of flows) { const k = routeKey(f); lines.set(k, [...(lines.get(k) || []), f]); }
  // the routes by where people come from, the place people leave first at the top
  const activePhase = inEvening ? null : routeView.phase;
  // One part of a site with many routes: what is left to connect, one line per route. The rest folds under a count.
  const lean = !!activePhase && !routeView.place && manyRoutes(t);
  const groups = new Map(), first = list => Math.min(...list.flat().map(w => w.t0));
  const startsIn = list => activePhase && list.flat().some(w => w.t0 >= activePhase.t0 - 1e-6);
  const groupRank = list => activePhase ? (startsIn(list) ? 0 : 1) : 0;
  for (const waves of lines.values()) {
    if (!matchesPlace(waves[0])) continue;
    const shown = activePhase ? waves.filter(w => overlapsPhase(w, activePhase)) : waves;
    if (shown.length) groups.set(waves[0].from, [...(groups.get(waves[0].from) || []), shown]);
  }
  const sorted = [...groups].sort((a, b) => groupRank(a[1]) - groupRank(b[1]) || first(a[1]) - first(b[1]));
  const groupRows = groups => groups.map(([from, list]) => `<div class="from" style="--c:${placeById(t, from).color}">${placeById(t, from).name}</div>` + list.map(waves => {
    const f = waves[0], i = t.flows.indexOf(f), rate = peakRate(waves, activePhase), off = open.has(f);
    const selected = routeView.flow === f;
    const demand = f.to === "@shelter" ? `~${heads(phaseVolume(waves, activePhase))} ${L("people", "mensen")}` : (waves.length > 1 ? L("peak ", "piek ") : "") + perHour(rate);
    // In playback show actual arrivals and delay.
    const routes = ev ? waves.map(w => ev.routes[t.flows.indexOf(w)]) : [], arrived = routes.reduce((n, r) => n + r.arrived, 0), late = delayPerArrival({ arrived, delay: routes.reduce((n, r) => n + r.delay, 0) });
    const right = ev ? `${late >= 20 ? `<em class="late${late >= 60 ? " bad" : ""}" title="${L(`Average ${delayTime(late)} delay per visitor who arrived`, `Gemiddeld ${delayTime(late)} vertraging per bezoeker die er is`)}">+${delayTime(late)}</em>` : ""}${heads(arrived)} ${L("in", "binnen")}` : (off && !lean ? `<small>${L("no path", "geen pad")}</small>` : "") + demand;
    // when in the evening this flow walks, so the peaks show before playing: where windows overlap, it gets busy
    const span = waves.map(w => [w.t0, w.t1, w.rate]);
    const scope = activePhase ? L("Full schedule: ", "Hele programma: ") : "";
    const win = lean ? "" : `<i class="win" title="${scope}${clockText(Math.min(...span.map(s => s[0])))}–${clockText(Math.max(...span.map(s => s[1])))}">${span.map(([t0, t1, r]) => `<b style="left:${t0 / EVENING_MINUTES * 100}%;width:${(t1 - t0) / EVENING_MINUTES * 100}%;opacity:${0.35 + 0.65 * Math.min(1, r / 150)}"></b>`).join("")}</i>`;
    const minute = ev ? ev.t / 60 : 0, phase = !ev ? "" : span.some(([t0, t1]) => minute >= t0 && minute < t1) ? " live" : span.every(([, t1], k) => minute >= t1 && routes[k].arrived >= routes[k].spawned) ? " over" : "";
    const via = f.via ? `<small class="via">${L("via")} ${viaName(f)}</small>` : "";
    const times = selected || routeView.place || activePhase && !lean ? `<small class="times">${waves.map(w => waveWindow(w, activePhase) + (waves.length > 1 && w.to !== "@shelter" ? ` · ${perHour(w.rate)}` : "")).join("<br>")}</small>` : "";
    const goals = waves.flatMap((w, j) => {
      const target = routes[j]?.flow.target || w.target;
      return target ? [L(`${target.name} · ${ev ? heads(routes[j].onTime) + " / " : ""}${fmt(target.people)} by ${clockText(target.at)}`)] : [];
    });
    const goal = goals.length ? `<small class="times">${goals.join("<br>")}</small>` : "";
    const waveIds = waves.map(w => t.flows.indexOf(w)).join(",");
    return `<div class="to${phase}${off ? " off" : ""}${selected ? " selected" : ""}" data-f="${i}" data-waves="${waveIds}"><span>→ ${toName(f)}${f.note ? " " + f.note : ""}${via}</span>${win}<span>${right}</span>${times}${goal}</div>`;
  }).join("")).join("");
  const only = off => sorted.map(([from, list]) => [from, list.filter(waves => open.has(waves[0]) === off)]).filter(([, list]) => list.length);
  const linked = lean ? only(false) : [], n = linked.reduce((sum, [, list]) => sum + list.length, 0);
  const rows = !lean || n === [...groups.values()].flat().length ? groupRows(sorted) : groupRows(only(true))
    + (n ? `<button type="button" class="done" aria-expanded="${routeView.done}">${L(`${n} connected`, `${n} verbonden`)}</button>` + (routeView.done ? groupRows(linked) : "") : "");
  const todo = [...lines.values()].filter(waves => open.has(waves[0])).length;
  set($("routeTitle"), "textContent", activePhase || routeView.place ? L("Site routes", "Alle routes") : L("Routes"));
  $("rsum").dataset.count = ev ? String(lines.size) : `${lines.size - todo} / ${lines.size}`;
  // An event starts only when all of them are connected, so during playback the number is enough.
  if (!ev) set($("liveRoutes").firstElementChild, "textContent", lines.size === 1 ? L("1 route") : L(`${lines.size} routes`));
  $("rsum").classList.toggle("ready", !todo);
  set($("rsum"), "textContent", ev ? String(lines.size) : L(`${lines.size - todo} of ${lines.size} connected`, `${lines.size - todo} van ${lines.size} verbonden`));
  const lacks = ev ? "" : facilitySummary(flows);
  const extras = siteDemandRows(t, ev, activePhase);
  if (lacks + rows + extras !== routesHtml) { routesHtml = lacks + rows + extras; $("short").innerHTML = lacks; $("rlist").innerHTML = rows + extras; }
  syncPhasePreview();
  $("rlist").classList.toggle("lean", lean);
  if (ev) $("rlist").style.setProperty("--now", Math.min(100, ev.t / 60 / EVENING_MINUTES * 100) + "%");   // the clock, as a line through the route's window
  set($("rhint"), "textContent", game.mode === "evening" ? L("Numbers count as soon as someone arrives.", "Aantallen tellen mee zodra iemand aankomt.")
    : !open.size ? L("All routes connected. Start the event to test crowd safety.", "Alle routes zijn verbonden. Start de avond om de veiligheid te testen.")
    : warmupHint(t, lines, open)
      || (lean && !openRoutes(activePhase, open) ? L(`${activePhase.name}: every route is connected.`, `${activePhase.name}: alle routes zijn verbonden.`) : "")
      || (lean ? ([...open].some(f => overlapsPhase(f, activePhase) && f.to[0] !== "@") ? L("A dashed line still needs a path.", "Een stippellijn heeft nog een pad nodig.") + " " : "")
        + L("Select a route to find the gap.", "Klik op een route om te zien wat ontbreekt.") : "")
      || L("Select a route to find the gap. Use Inspect (I) on a map label to filter routes.", "Klik op een route om te zien wat ontbreekt. Klik met Inspecteren (I) op een naam om de routes te filteren."));
  // on to the part that follows, connected or not: it shows how many people walk where by then
  const next = lean && !openRoutes(activePhase, open) && (eventPhases(t)[activePhase.id + 1] || firstOpenPhase());
  if (next) {
    const b = document.createElement("button");
    b.type = "button"; b.dataset.next = next.id; b.textContent = L(`Next: ${next.name} →`, `Nu: ${next.name} →`);
    $("rhint").append(b);
  }
  set($("pause"), "ariaLabel", game.paused ? L("Resume", "Verder") : L("Pause", "Pauze"));
}

// The audience fields worth counting, as [id, audience, room]: every one on a site of the player's own; elsewhere those
// with a limit, the big screens and the stages they show. room: how many visitors fit, or 0 when nothing says so.
function countedFields(ev) {
  const screens = [...ev.places.values()].filter(p => p.look === "screen"), shown = new Set(screens.map(p => screenStage(ev.terrain, p)?.id));
  return [...ev.audiences].map(([id, a]) => [id, a, ev.places.get(id)]).filter(([id, , p]) => ev.terrain.custom || p.maxDensity || p.look === "screen" || shown.has(id))
    .map(([id, a, p]) => [id, a, p.maxDensity || p.look === "screen" ? fieldRoom(p) : 0]);
}
// With several big screens, each is named by the place it stands nearest to.
function fieldName(ev, id) {
  const p = ev.places.get(id);
  if (p.look !== "screen" || [...ev.places.values()].filter(q => q.look === "screen").length < 2) return p.name;
  const near = ev.terrain.places.reduce((a, b) => dist(b.x, b.y, p.x, p.y) < dist(a.x, a.y, p.x, p.y) ? b : a);
  return L(`${p.name} near ${near.name}`);
}

// Only demand, not a predicted route or score. Automatic departure is the
// unscheduled remainder, so it is deliberately not another connection to build.
function siteDemandRows(t, ev, phase) {
  if (!t.custom && !ev) return "";
  const rows = [];
  if (!ev && t.site && !t.site.fixed && !phase && !routeView.place) rows.push(siteScale(t.site));
  if (!ev) for (const f of t.homePlan || []) {
    if (routeView.place && routeView.place !== f.from || phase && (f.at < phase.t0 || f.at > phase.t1)) continue;
    rows.push(L(`${f.name} → exit · ≈ ${fmt(f.people)}<br>Automatic from ${clockText(f.at)}`));
  }
  if (ev) {
    if (t.custom) for (const [id, q] of ev.queues) if (heldCount(q))
      rows.push(L(`${ev.places.get(id).name} · ${heads(heldCount(q))} waiting outside the line`));
    for (const [id, a, room] of countedFields(ev)) if (a.inside || a.held)
      rows.push(L(`${fieldName(ev, id)} · ${heads(a.inside)}${room ? " / " + heads(room) : ""} inside`));
  }
  return rows.map(text => `<div class="bnote" style="border-top:1px dashed var(--mute);padding:6px 0">${text}</div>`).join("");
}

function pressureRows(ev) {
  const change = ev.hotspots;
  if (!change) return [];
  const { old, next, was, now, here, there, moved } = change;
  // A quiet trickle has a maximum too. Show only meaningful differences.
  if (Math.max(was, now) < 2 || (was === here && now === there)) return [];
  const title = moved ? L("Busiest spot moved") : L("Local pressure");
  const area = L("Peak in each 6 × 6 m patch · previous → now");
  const first = `${old.place} · ${density(was)} → ${rhoText(here)}`;
  const second = here === now && there === was ? "" : `<br>${next.place} · ${density(there)} → ${rhoText(now)}`;
  return [`<b>${title}</b> · ${old.time} → ${next.time}<br>${area}<br>${first}${second}`];
}

function cutoffRow(ev) {
  const train = ev.terrain.train;
  if (!train && !ev.stuck) return "";
  const n = cutoffCounts(ev);
  const title = train
    ? L(`Train at ${clockText(train.at)} · ${heads(ev.boarded)} aboard (goal ${heads(train.minimum)})`)
    : L(`Cutoff at ${clockText(ev.t / 60)}`);
  const arrived = n.settling ? "<br>" + L(`Already at their destination: ${fmt(n.settling)} finding a spot`) : "";
  if (!n.total) return title + arrived;
  const detail = [
    n.line && L(`${fmt(n.line)} in line`), n.serving && L(`${fmt(n.serving)} being served`),
    n.outside && L(`${fmt(n.outside)} waiting outside`), n.moving && L(`${fmt(n.moving)} in transit`)
  ].filter(Boolean);
  return title + "<br>" + L(`${fmt(n.total)} still on trips across the site: ${detail.join(" · ")}`) + arrived;
}

// This is the state at the scheduled start, not a guess about why someone
// was late. The same breakdown appears for each missed goal in the report.
function missedStartText(ev, r) {
  const a = r.atStart, t = r.flow.target, detail = [];
  if (a.later) detail.push(L(`${heads(a.later)} scheduled to leave later`));
  if (a.unfilled) detail.push(L(`${heads(a.unfilled)} could not start`));
  if (a.checks) detail.push(L(`${heads(a.checks)} at ticket checks`));
  if (a.admission) detail.push(L(`${heads(a.admission)} waiting for admission`));
  if (a.queue) detail.push(L(`${heads(a.queue)} waiting elsewhere`));
  if (a.walking) detail.push(L(`${heads(a.walking)} on the way`));
  if (a.turned) detail.push(L(`${heads(a.turned)} turned away`));
  if (a.other) detail.push(L(`${heads(a.other)} other unfinished trips`));
  return L(`${waveName(ev, r.flow)}: ${heads(r.onTime)} of ${heads(t.planned)} arrived by ${t.name} at ${clockText(t.at)} (goal ${fmt(t.people)}).`)
    + " " + detail.join(" · ") + ".";
}

// Keep occupancy apart from walking density and waiting outside a finite
// queue apart from a group on the path. Never add either peak to the other.
function siteMeasurements(ev) {
  const rows = pressureRows(ev);
  if (ev.terrain.custom && (ev.stuck || ev.terrain.train)) rows.push(cutoffRow(ev));
  const audiences = countedFields(ev).filter(([, a]) => a.peak || a.missed).map(([id, a, room]) => {
    const density = (a.peak * HEADS / a.area).toFixed(2);
    return L(`${fieldName(ev, id)} · ${clockText(a.at / 60)}<br>Peak audience ${heads(a.peak)}${room ? " / " + heads(room) : ""} · ${density} people/m² over ${fmt(a.area)} m²`)
      + (a.held ? L(` · up to ${heads(a.held)} waiting`) : "") + (a.missed ? L(` · ${heads(a.missed)} turned away`) : "");
  });
  if (!ev.terrain.custom) return [...rows, ...audiences].map(text => `<div class="bnote">${text}</div>`).join("");
  for (const r of ev.routes) if (r.flow.target) {
    const target = r.flow.target, n = targetCounts(r);
    const status = n.onTime >= target.minimum ? "✓" : "×";
    const headline = r.atStart
      ? status + " " + missedStartText(ev, r) + "<br>" + L(`By the end: ${heads(n.late)} late · ${heads(n.absent)} never started`)
      : L(`${status} ${waveName(ev, r.flow)} · ${target.name} ${clockText(target.at)}<br>${heads(n.onTime)} on time (goal ${fmt(target.people)}) · ${heads(n.late)} late · ${heads(n.absent)} never started · ${heads(n.planned)} planned`);
    rows.push(headline
      + (n.turned ? L(` · ${heads(n.turned)} turned away`) : "") + (n.pending ? L(` · ${heads(n.pending)} not arrived`) : ""));
  }
  for (const { id, at, line, beyond } of ev.admissionLines || []) {
    rows.push(L(`${ev.places.get(id).name} · ${clockText(at)} · All routes<br>${heads(line + beyond)} waiting for admission: ${heads(line)} in line · ${heads(beyond)} beyond it`));
  }
  rows.push(...audiences);
  for (const [id, q] of ev.queues) if (q.peakHeld) {
    const still = heldCount(q), peak = heads(q.peakHeld);
    rows.push(L(`${ev.places.get(id).name} · ${clockText(q.atHeld / 60)}<br>${heads(q.limit)} fit in line · up to ${peak} waiting beyond it · ${eventDuration(meanOutsideWait(ev, q))} average outside`)
      + (still ? L(` · ${heads(still)} still waiting`) : ""));
  }
  return rows.map(text => `<div style="font-size:12px;color:var(--ink);padding:5px 0;line-height:1.45">${text}</div>`).join("");
}

// The routes on the ticket, the ones that lost the most points first (10 per person). With more than 8 only the 6 worst
// show, the rest sit behind a toggle.
let allRoutes = false;
const lossOf = x => Math.max(0, x.spawned * POINTS_PER_PERSON - x.points);
// An ambulance can collect people from several incidents. Count each walker only
// once, on their unfinished journey. People helped back to their feet can arrive.
function incidentLosses(ev) {
  const people = new Set(ev.incidents.flatMap(i => i.down));
  const counts = ev.routes.map(() => 0);
  for (const p of people) if (p.down && p.r >= 0) counts[p.r]++;
  return counts;
}

// Subtract the displayed totals: a visitor on a large custom site can represent
// a fractional number of people. Keep the sum exact at the displayed precision.
function missingTrips(ev, r, down) {
  const missing = Math.round(r.spawned * HEADS) - Math.round(r.arrived * HEADS);
  const out = Math.min(missing, Math.round(down * HEADS));
  const turned = Math.min(missing - out, Math.round((r.turned || 0) * HEADS)), rest = missing - out - turned;
  let text = out ? L(` · ${fmt(out)} lost to incidents`, ` · ${fmt(out)} uitgevallen door incidenten`) : "";
  if (turned) text += L(` · ${fmt(turned)} turned away`, ` · ${fmt(turned)} geweigerd`);
  if (rest) text += ev.terrain.train?.gate === r.flow.to
    ? L(` · ${fmt(rest)} late`, ` · ${fmt(rest)} te laat`)
    : L(` · ${fmt(rest)} not arrived`, ` · ${fmt(rest)} niet aangekomen`);
  return text;
}

// The game rounds the score once, after all routes and first aid. Reconcile
// the visible whole numbers, including any rows behind the "more" button.
function routeBalance(ev) {
  const gross = ev.routes.reduce((sum, r) => sum + Math.round(r.points), 0);
  const score = eveningScore(ev), rounding = score + ev.penalty - gross;
  const delta = rounding > 0 ? "+" + rounding : "−" + (-rounding);
  const terms = [L(`All routes ${fmt(gross)}`, `Alle routes ${fmt(gross)}`)];
  if (rounding) terms.push(L(`rounding ${delta}`, `afronding ${delta}`));
  if (ev.penalty) terms.push(L(`first aid −${fmt(ev.penalty)}`, `EHBO −${fmt(ev.penalty)}`));
  return terms.join(" · ") + (terms.length > 1 ? ` = ${fmt(score)}` : "") + L(" points", " punten");
}

function renderFlows() {
  const t = game.terrain, routes = game.ev.routes.filter(x => x.spawned)
    .map(x => ({ x, d: delayPerArrival(x), lost: lossOf(x) }))
    .sort((a, b) => b.lost - a.lost);
  const many = routes.length > 8, shown = many ? routes.slice(0, allRoutes ? routes.length : 6) : routes;
  const maxPts = Math.max(1, ...routes.map(r => r.x.points));
  const down = incidentLosses(game.ev);
  $("routeBalance").textContent = routeBalance(game.ev);
  $("flows").innerHTML = siteMeasurements(game.ev) + L('<div class="flow cols"><span>Route</span><span>Points</span><span>Lost</span></div>', '<div class="flow cols"><span>Route</span><span>Punten</span><span>Verlies</span></div>') + shown.map(({ x, d, lost }) => {
    const from = placeById(t, x.flow.from), unfinished = x.arrived < x.spawned;
    const left = missingTrips(game.ev, x, down[game.ev.routes.indexOf(x)]);
    const loss = x.spawned * POINTS_PER_PERSON - Math.round(x.points);
    return `<div class="flow"><i style="background:${from ? from.color : "#c81e1e"};height:${3 + x.points / maxPts * 9}px"></i><span><button data-route="${game.ev.routes.indexOf(x)}">${waveName(game.ev, x.flow)}</button><small class="trips${unfinished ? " open" : ""}">${heads(x.arrived)} ${L("of", "van")} ${heads(x.spawned)}${unfinished ? left : ""}<em class="${d > 20 ? "slow" : ""}">${x.arrived ? ` · ${delayTime(d)} ${L("delay", "vertraging")}${d > 20 ? L(", mostly ", ", vooral ") + LOST_AT[x.lost.indexOf(Math.max(...x.lost))] : ""}` : ""}</em></small></span><b>${fmt(x.points)}</b><small class="${lost > x.spawned * 2 ? "slow" : ""}">${loss ? "−" + fmt(loss) : "0"}</small>${x.arrived ? `<span class="times">${routeTimes(x)}</span>` : ""}</div>`;
  }).join("");
  // Detailed rows keep each time slot and its own score. Do not call them extra routes.
  const count = new Set(routes.map(r => routeKey(r.x.flow))).size;
  const more = count === routes.length ? L(`show all ${count} routes`, `toon alle ${count} routes`)
    : L(`show all ${routes.length} waves on ${count} ${count === 1 ? "route" : "routes"}`,
      `toon alle ${routes.length} golven op ${count} ${count === 1 ? "route" : "routes"}`);
  $("more").hidden = !many; $("more").textContent = allRoutes ? L("show less", "toon minder") : more;
}

// Routes start folded. On desktop we remember the player's choice and fit the site beside an open list.
// On smaller screens and during playback the list floats over the map.
function showRoutes() { $("routes").open = DESKTOP.matches && game.mode !== "evening" && !routesFolded(); }
const refit = () => { showRoutes(); fitView(); };
// turning a phone shows the whole site again, the way it fits best now
UPRIGHT.addEventListener("change", () => { if (game.terrain && (ABOVE.includes(game.mode) || game.mode === "evening")) wholeView(); });
$("rhead").onclick = e => {
  if (!DESKTOP.matches || game.mode === "evening") return;
  e.preventDefault();
  store.set("cc2-fold", docked()); refit(); renderPanels();
};
$("routes").addEventListener("toggle", () => {
  if (game.mode !== "evening") return;
  busyPanel($("side").classList.contains("show-busy"));
  if ($("routes").open) renderPanels();
});
addEventListener("resize", refit);
