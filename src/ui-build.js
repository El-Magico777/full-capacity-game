"use strict";

// Building: the tool cards, hints, undo, the mouse on the map and the card of a path.

// Undo/redo history can reach ~1 MB on large curved networks; debounce its persistence and flush on navigation or mode change.
const STEPS_DEBOUNCE = 600;
let stepsTimer = 0, stepsDirty = false;
function flushSteps() {
  if (!stepsDirty) return;
  clearTimeout(stepsTimer); stepsTimer = 0; stepsDirty = false;
  if (!game.terrain || store.get(netKey(), null) === null) return;
  for (const cap of [40, 20, 10, 5]) {
    if (store.set("cc2-steps", { id: game.terrain.id, undo: game.undo.slice(-cap), redo: game.redo.slice(-cap) })) break;
  }
}
addEventListener("pagehide", flushSteps);
addEventListener("beforeunload", flushSteps);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushSteps(); });

function changed() {
  game.gap = routeView.path = null;
  matchPreviousPaths();
  store.set(netKey(), saveNetwork(game.net));
  stepsDirty = true;
  clearTimeout(stepsTimer);
  stepsTimer = setTimeout(flushSteps, STEPS_DEBOUNCE);
  game.gen++;   // the 3D site looks at the network again
  game.pend = null;
  renderPanels();
}

// What the path in hand or the point being moved would add to the bill, in the top bar before it is built: the amount
// beside what is spent, and a hatched piece on the bar.
function showPending(raw) {
  if (raw === game.pend) return;
  game.pend = raw;
  const budget = budgetOf(), ceil = barCeiling(), spent = networkCost(game.net), part = ceil && Number.isFinite(ceil) ? 100 / ceil : 0, cost = billDelta(raw, spent);
  $("pend").hidden = !cost;
  $("pend").textContent = `${cost > 0 ? "+" : "−"} ${fmt(Math.abs(cost))}`;
  $("pend").className = raw > 0 && spent + raw > budget ? "over" : cost < 0 ? "back" : "";
  $("barp").style.left = clamp(Math.min(spent, spent + cost) * part, 0, 100) + "%";
  $("barp").style.width = Math.min(100, Math.abs(cost) * part) + "%";
}

// Make a change if the budget allows it.
function edit(fn) {
  const beforeSnap = snapshotState(), before = parseSnapshot(beforeSnap).json, cost = networkCost(game.net);
  fn();
  // nothing changed: no step to undo, and no sound as if something was built
  if (saveNetwork({ ...game.net, next: JSON.parse(before).next }) === before) return;
  if (!avenueWhole(game.terrain, game.net)) { game.net = loadNetwork(game.terrain, before); refuse(avenueStays(), true); return; }
  const after = networkCost(game.net);
  if (after > cost && after > budgetOf()) { game.net = loadNetwork(game.terrain, before); refuse(tooDear(after - cost)); return; }
  game.undo.push(beforeSnap); game.redo = [];
  sound.play(after < cost ? "erase" : "place");
  $("toast").hidden = true;
  changed();
}

function undoRedo(from, to) {
  if (!from.length || game.mode !== "build") return;
  const { json, scale } = parseSnapshot(from.pop());
  const net = loadNetwork(game.terrain, json);
  if (!net) return;
  to.push(snapshotState());
  const prevHints = siteHints();
  game.net = net;
  if (scale && !game.terrain.custom) {
    game.crowdScale = clampCrowdScale(game.terrain, scale);
    resetRoutes(routeView.phase);
    renderParts();
    toolsChanged();
  }
  syncHints(prevHints);
  $("toast").hidden = true;
  sound.play("tick");
  changed();
}

const straightOnly = () => game.tool === "stairs" || game.tool === "ferry";
function setShape(shape) { if (straightOnly()) return; game.shape = shape; store.set("cc2-shape", shape); renderCards(); }
function setDose(rate) { game.dose = rate; store.set("cc2-dose", rate); renderCards(); }

function pickTool(tool, fold = false) {
  game.inspect = false;
  foldTray(fold);
  game.tool = tool; game.sel = null; game.pick = null; game.turn = null; game.picked[TOOL_GROUPS.find(g => g[1].includes(tool))[0]] = tool; renderCards();
}
$("inspect").onclick = () => {
  game.inspect = !game.inspect;
  game.sel = game.pick = null;
  foldTray(false);
  renderCards();
};

// The tile of tool k, the i-th of its tab: for a path a bar as thick as the path is wide, then its name, what it
// carries and costs, and the key that picks it. On a large screen (.cost) an icon stands for the bar.
function toolTile(k, tool, on, i, flag = "") {
  const icon = game.mode === "builder" ? "" : hudIcon(toolIcon[k] || k);
  const width = KINDS[k] && k !== "ferry" ? `${KINDS[k].w} m` : "";
  const size = width ? `<span class="size"> · ${width}</span>` : "";
  const flow = KINDS[k]?.cap ? `<small class="cost">${perHour(KINDS[k].cap)}</small>` : "";
  const cost = width && game.mode !== "builder" ? `${flow}<small class="cost">${width} · € ${KINDS[k].price}/m</small>` : "";
  const bar = KINDS[k] ? `<i style="height:${Math.round(KINDS[k].w * 1.5)}px"></i>` : "";
  return `<button class="card${on ? " on" : ""}" data-tool="${k}" aria-pressed="${on}">${icon}${bar}<span><b>${tool.name}${size}${flag}</b>${cost}<small>${tool.sub}</small></span>${i < 9 ? `<kbd>${i + 1}</kbd>` : ""}</button>`;
}

// The groups of this site that go to the toilets or to a shelter tent (tool k), or null without any. state is what the site
// says of that tool (SITE_TOOLS in terrains.js), and met whether every group gets there and back.
function facilityNeed(k) {
  const t = game.terrain, state = !t.custom && SITE_TOOLS[t.id][k], flows = state ? activeTerrain().flows.filter(f => f.to === "@" + k) : [];
  return flows.length ? { state, flows, met: flows.every(isConnected) } : null;
}
// The label in the corner of its tile.
function needFlag(k) {
  const need = facilityNeed(k);
  return need?.met ? '<em class="met">✓</em>' : need?.state === "required" ? `<em class="need">${L("NEEDED")}</em>` : "";
}
// Who needs it, and when. An event that brings it says so instead.
function needText(k) {
  const need = facilityNeed(k);
  if (!need) return "";
  if (need.state === "there") {
    const more = game.net.toilets.filter(b => b.given && (b.kind || "toilet") === k).length > 1 ? L("Another") : L("A second");
    return `<p class="need met">${k === "shelter" ? L(`Already here. ${more} tent makes room for more people.`) : L(`Already here. ${more} block shortens the walk and the queue.`)}</p>`;
  }
  const groups = need.flows.map(f => {
    const from = placeById(game.terrain, f.from), who = from.kind === "stage" ? L("fans") : L("visitors");
    return L(`${heads(Math.floor(f.rate * (f.t1 - f.t0) + 1e-8))} ${who} leave ${from.name} for a ${k === "shelter" ? "shelter tent" : "toilet"} between ${clockText(f.t0)} and ${clockText(f.t1)}.`);
  });
  return `<p class="need${need.met ? " met" : ""}">${L("Needed here:")} ${groups.join(" ")}</p>`;
}
// What the labels show now: a change to the design that alters it draws the tiles again (renderPanels).
const needsNow = () => ["toilet", "shelter"].map(needFlag).join();
let needsShown = "";

function renderCards() {
  needsShown = needsNow();
  document.body.classList.toggle("inspecting", !!game.inspect);
  $("inspect").ariaPressed = String(!!game.inspect);
  const tabs = toolTabs(), shown = openTab(tabs), isNew = k => game.index > 0 && toolset().added.includes(k);
  const bar = $("tabs");
  renderHand();
  bar.innerHTML = tabs.map(([name, tools]) => {
    const icon = tabIcon[TOOL_GROUPS.findIndex(g => g[0] === name)];
    const selected = tools === shown && !game.inspect;
    return `<button role="tab" aria-selected="${selected}"${!selected && tools.some(isNew) ? ' class="new"' : ""}>${hudIcon(icon)}<span>${name}</span></button>`;
  }).join("");
  [...bar.children].forEach((b, i) => { b.onclick = () => { const [name, tools] = tabs[i]; pickTool(tools.includes(game.picked[name]) ? game.picked[name] : tools[0]); }; });
  const shape = $("shape");
  shape.hidden = straightOnly() || (TOOLS[game.tool].kind !== "path" && game.tool !== "dose");
  shape.innerHTML = '<span class="label">' + (game.tool === "dose" ? L("Per hour", "Per uur") + "</span>" +DOSES.map(r => `<button data-dose="${r}" class="${game.dose === r ? "on" : ""}" aria-pressed="${game.dose === r}" title="${L(`The gate lets at most ${fmt(r * PER_HOUR)} people per hour through`, `Het hek laat hoogstens ${fmt(r * PER_HOUR)} mensen per uur door`)}">${fmt(r * PER_HOUR)}</button>`).join("") : L("Shape", "Vorm") + "</span>" + Object.entries(SHAPES).map(([k, [name, text, key]]) => `<button data-shape="${k}" class="${game.shape === k ? "on" : ""}" aria-pressed="${game.shape === k}" title="${text} (${key})">${name}</button>`).join(""));
  for (const b of shape.querySelectorAll("button")) {
    if (b.dataset.shape) b.insertAdjacentHTML("afterbegin", hudIcon({ recht: "line", boog: "arc", vrij: "free" }[b.dataset.shape]));
    b.onclick = () => b.dataset.dose ? setDose(+b.dataset.dose) : setShape(b.dataset.shape);
  }
  const box = $("cards"), tip = $("tip"), scrolled = box.scrollLeft;
  box.innerHTML = shown.map((k, i) => toolTile(k, TOOLS[k], !game.inspect && game.tool === k, i, needFlag(k) || (isNew(k) ? `<em>${L("NEW", "NIEUW")}</em>` : ""))).join("");
  // toilets the player has not learned yet: why there is no tile
  if (!game.terrain.custom && SITE_TOOLS[game.terrain.id].toilet === "later" && TOOL_GROUPS.find(g => g[1].includes("toilet"))[1].includes(shown[0]))
    box.insertAdjacentHTML("beforeend", `<p class="later"><b>${L("Not here yet")}</b>${TOOLS.toilet.name} · ${L(`from site ${TERRAINS.findIndex(t => t.tools.includes("toilet")) + 1}`)}</p>`);
  tip.hidden = true; box.scrollLeft = scrolled;
  box.querySelector(".card.on")?.scrollIntoView({ inline: "nearest", block: "nearest" });
  // the explanation of a tool shows above it while the pointer is on it
  box.querySelectorAll(".card").forEach((b, i) => {
    // the name from the list, not read back from the page: a string from the page is not interned, and paths built
    // with it made every look-up of their kind (KINDS[e.kind]) slow, so the evening ran several times slower
    b.onclick = () => pickTool(shown[i]);
    b.onmouseenter = () => {
      const tool = TOOLS[b.dataset.tool], r = b.getBoundingClientRect();
      const shows = b.dataset.tool === "screen" && game.terrain.screens && screenStage(game.terrain);
      tip.innerHTML = `<b>${tool.name}</b>${needText(b.dataset.tool)}<p>${shows ? L(`It shows ${shows.name}${screenTime()}. Part of the crowd on its way there watches here instead.`) : tool.tip}</p>`;
      tip.style.left = clamp(r.left + r.width / 2 - 140, 12, innerWidth - 292) + "px"; tip.hidden = false;
    };
    b.onmouseleave = () => { tip.hidden = true; };
  });
}

// Each terrain has a few hints, from a nudge to the answer. Asking shows the next one, with a ring on the map.
function siteHints() {
  const t = game.terrain;
  return !t.custom && (record(t.id).passed || game.crowdScale > 1) && t.hardHints ? t.hardHints : t.hints || [];
}
function showHint(next) {
  const hints = siteHints();
  if (!hints.length) { toast(L("This site has no hints", "Voor dit terrein zijn geen hints")); return; }
  if (next || !game.hints) game.hints = Math.min(hints.length, game.hints + 1);
  $("hnum").textContent = `Hint ${game.hints} ${L("of", "van")} ${hints.length}`;
  $("htext").textContent = hints[game.hints - 1].text;
  $("hmore").disabled = game.hints >= hints.length;
  $("hint").hidden = false;
}
function hintSpot() {
  if (!game.hints || $("hint").hidden) return null;
  const hint = siteHints()[game.hints - 1], spot = game.net.spots[hint.with];
  return spot ? turned(placeById(game.terrain.unplaced, hint.with), spot)(hint.at) : hint.at;
}

function worldAt(e) { return toW(e.clientX, e.clientY); }
// How far (metres) a point catches a path end: SNAP, and far off in a view from the side never less than 8 pixels.
// A finger is less exact than a mouse, so it reaches further (byFinger in ui-touch.js).
const snapReach = (x, y) => view.top && !byFinger() ? SNAP : Math.max(SNAP, (byFinger() ? 22 : 8) / scaleAt(x, y));

// How far a drag may stray before the path bends with it: a few metres, and never less than a clear move on screen.
const slack = () => Math.max(3, 16 / view.S);

// Where a drag starts or ends: a path snaps to what is there. A loose end of an emergency
// route helps nobody, so it reaches further for a path end or a path: SERVICE_REACH metres.
const SERVICE_REACH = 6;
// A path end that would lie loose just beside the white dot of a place joins that place: nobody means to stop a
// path a few metres short of it (DOT_REACH metres, and never less than a clear move on screen).
const DOT_REACH = 7;
// Whether a path joins the place at its white dot: an event stage has none, its field takes paths all along its edge.
const hasDot = p => p.kind !== "stage" || p.built;
function dragPoint(x, y, kind = game.tool) {
  const s = snapPoint(game.net, x, y, snapReach(x, y));
  if (!s.node && !s.edge && !s.access && kind !== "service") {
    const reach = Math.max(DOT_REACH, (byFinger() ? 28 : 16) / scaleAt(x, y));
    const dot = [...game.net.nodes.values()].filter(n => n.place && hasDot(n.place) && dist(n.x, n.y, x, y) < reach).sort((p, q) => dist(p.x, p.y, x, y) - dist(q.x, q.y, x, y))[0];
    if (dot) return { x: dot.x, y: dot.y, node: dot };
  }
  if (kind !== "service" || s.node || s.edge || s.access) return s;
  const n = nodeAt(game.net, x, y, SERVICE_REACH), hit = edgeAt(game.net, x, y, SERVICE_REACH - 1.5);
  return n ? { x: n.x, y: n.y, node: n } : hit && hit.t > 0.02 && hit.t < 0.98 ? { x: hit.x, y: hit.y, edge: hit.edge } : s;
}
// An emergency route dragged along a path begins where that path stops: end s moves along the path, point by point,
// as long as the next point lies on the line to the other end o.
function alongPath(s, o) {
  for (;;) {
    const ids = s.node ? edgesAt(game.net, s.node.id).map(e => e.a === s.node.id ? e.b : e.a) : s.edge ? [s.edge.a, s.edge.b] : [];
    const n = ids.map(id => game.net.nodes.get(id)).find(n => dist(n.x, n.y, s.x, s.y) > 0.5 && projectOnSegment(n.x, n.y, s.x, s.y, o.x, o.y).d < 1);
    if (!n) return s;
    s = { x: n.x, y: n.y, node: n };
  }
}

// The shape a dragged path takes (game.shape): straight; a smooth bend that leaves in the direction you set off in and
// runs on from the paths at its ends; or free, the line of the hand.
const SHAPES = {
  recht: L(["Straight", "A straight path. A loose end clicks to every 45°", "T"], ["Recht", "Een recht pad. Een los eind klikt vast op elke 45°", "R"]),
  boog: L(["Curve", "A smooth bend: it sets off in the direction you start dragging and flows on from the paths it joins", "C"], ["Boog", "Een vloeiende bocht: hij vertrekt in de richting waarin je begint te slepen en loopt door uit de paden waar hij op aansluit", "B"]),
  vrij: L(["Free", "The path follows your drag", "F"], ["Vrij", "Het pad volgt je sleepbeweging", "V"]),
};
const straightDrag = () => straightOnly() || game.shape === "recht";
function dragBends(d) {
  if (straightOnly()) return [];
  if (game.shape === "vrij") return bendPoints(d.a, d.b, d.trail, slack());
  const l = dist(d.a.x, d.a.y, d.b.x, d.b.y);
  if (game.shape === "recht" || l < 1) return [];
  const ux = (d.b.x - d.a.x) / l, uy = (d.b.y - d.a.y) / l, far = d.lead && dist(d.a.x, d.a.y, ...d.lead);
  const hand = far ? [(d.lead[0] - d.a.x) / far, (d.lead[1] - d.a.y) / far] : null, [gx, gy] = hand || [ux, uy];
  return curvePoints(d.a, d.b, flowDir(game.net, d.a, gx, gy, 1) || hand, flowDir(game.net, d.b, ux, uy, -1));
}
// Where the straight line from a to a point in an audience field comes in, or null when that is on the stage side.
function fieldEntry(place, a, x, y) {
  const f = place.field, dx = x - a.x, dy = y - a.y;
  const t = Math.max(dx ? ((dx > 0 ? f.x0 : f.x1) - a.x) / dx : 0, dy ? ((dy > 0 ? f.y0 : f.y1) - a.y) / dy : 0);
  const ex = a.x + t * dx, ey = a.y + t * dy;
  return t > 0 && t <= 1 && fieldEdge(place, ex, ey).d < 0.01 ? snapPoint(game.net, ex, ey) : null;
}
// Where the drag is now. A straight path with a loose end clicks to a direction of clickDirs.
function dragTo(d, x, y) {
  d.to = d.b = dragPoint(x, y); d.turn = null;
  // a place's point catches a pointer from a few metres away, also on the path right in front of it: a drag between
  // that point and that path lands on the path, whichever way it goes, instead of on the point at both ends
  if (d.b.node && d.b.node === d.from.node) {
    const onPath = ([px, py]) => { const hit = edgeAt(game.net, px, py, 0); return hit && hit.t > 0.02 && hit.t < 0.98 ? { x: hit.x, y: hit.y, edge: hit.edge } : null; };
    const end = onPath([x, y]), start = !end && onPath(d.start);
    if (end) d.to = d.b = end;
    else if (start) d.a = d.from = start;
    else {
      // On large sites the screen snap radius can cover both a facility and the nearby field edge.
      const target = snapPoint(game.net, x, y);
      if (target.access) d.to = d.b = target;
    }
  }
  // A point in the field clicks to its nearest edge. When the field itself is in the way there, the path ends where it comes in.
  if (d.b.access && straightDrag() && !planPath(game.net, game.terrain, d.a, d.b, game.tool).ok) {
    const entry = fieldEntry(d.b.access, d.a, x, y);
    if (entry && planPath(game.net, game.terrain, d.a, entry, game.tool).ok) d.to = d.b = entry;
  }
  if (game.tool === "service") { d.a = alongPath(d.from, d.b); d.b = alongPath(d.b, d.a); }
  const a = d.a, b = d.b, l = dist(a.x, a.y, b.x, b.y);
  // Across a 200 m harbour, a small angle can move the landing a long way.
  if (game.tool === "ferry" && Math.abs(a.y - b.y) > 3) return;
  if (!straightDrag() || b.node || b.edge || b.access || l < 3) return;
  const angle = Math.atan2(b.y - a.y, b.x - a.x), off = dir => Math.abs(Math.atan2(Math.sin(angle - dir), Math.cos(angle - dir)));
  const [ref, snapped] = clickDirs(a).reduce((best, c) => off(c[1]) < off(best[1]) ? c : best);
  if (off(snapped) > TURN_CLICK) return;
  const to = snapPoint(game.net, a.x + Math.cos(snapped) * l, a.y + Math.sin(snapped) * l);
  if (!to.node && !to.edge && !to.access) { d.b = to; d.turn = [ref, snapped]; }   // the angle shows (drawTurn)
}
// The directions a straight path from start a clicks to, each as [the line it turns from, the direction]: every 45°
// from each path at a, or from the sides of the map. A path within the click of the sides (a given path a degree or
// two askew) counts as square with them, and only straight on along it keeps its own skew: one askew path would
// otherwise tilt every path laid on from it, metres off course after a hundred metres.
const TURN_CLICK = 0.09, TURN_STEP = Math.PI / 4;
function clickDirs(a) {
  const arms = a.edge ? [a.edge] : a.node ? armsAt(game.net, a.node.id) : [], dirs = [];
  const every = ref => { for (let k = 0; k < 8; k++) dirs.push([ref, ref + k * TURN_STEP]); }, square = line => Math.round(line / TURN_STEP) * TURN_STEP;
  const lines = arms.map(e => { const [p, q] = edgeEnds(game.net, e); return Math.atan2(q.y - p.y, q.x - p.x); });
  const straight = lines.filter(line => Math.abs(line - square(line)) <= TURN_CLICK), askew = lines.filter(line => !straight.includes(line));
  if (straight.length || !lines.length) every(straight.length ? square(straight[0]) : 0);   // the turn shows from that path
  askew.forEach(every);
  for (const line of straight) dirs.push([line, line], [line, line + Math.PI]);
  return dirs;
}

// The point under the pointer that the move tool can pick up, and what moving it would do.
const movableAt = (x, y) => [...game.net.nodes.values()].filter(n => dist(n.x, n.y, x, y) < 4 && movable(game.net, n))
  .sort((p, q) => dist(p.x, p.y, x, y) - dist(q.x, q.y, x, y))[0];
function movePlan(d) {
  const arms = edgesAt(game.net, d.node.id);
  const target = arms.length === 1 && dist(d.x, d.y, d.node.x, d.node.y) >= 0.5 ? dragPoint(d.x, d.y, arms[0].kind) : null;
  let plan = planMove(game.net, game.terrain, d.node, d.x, d.y, target);
  if (plan.ok && plan.cost > 0 && networkCost(game.net) + plan.cost > budgetOf()) plan = { ...plan, ok: false, reason: tooDear(plan.cost) };
  return plan;
}

// A path laid on a copy of the design: what it really adds to the bill, or null when it lays nothing new (it runs
// along paths that lie there already). Kept while the drag stands still.
const tried = { key: "", cost: null };
function triedCost(d, plan) {
  const key = [game.gen, game.tool, d.a.x, d.a.y, d.b.x, d.b.y, JSON.stringify(plan.bends)].join();
  if (tried.key !== key) {
    const copy = loadNetwork(game.terrain, saveNetwork(game.net)), json = saveNetwork(copy);
    const at = s => s.node ? { ...s, node: copy.nodes.get(s.node.id) } : s.edge ? { ...s, edge: copy.edges.get(s.edge.id) } : s;
    // An upgrade points at a real edge. Keep even that write on the trial network.
    const trial = plan.upgrade ? { ...plan, upgrade: copy.edges.get(plan.upgrade.id) } : plan;
    commitPath(copy, game.terrain, at(d.a), at(d.b), trial, game.tool);
    copy.next = game.net.next;   // ids handed out for nothing do not make a change
    tried.key = key; tried.cost = saveNetwork(copy) === json ? null : networkCost(copy) - networkCost(game.net);
  }
  return tried.cost;
}
function currentPlan(d) {
  let plan = planPath(game.net, game.terrain, d.a, d.b, game.tool, dragBends(d));
  if (plan.upgrade && plan.ok && removesDivider(plan.upgrade, game.tool)) {
    plan = { ...plan, ok: false, reason: L("That would remove the divider. Click the path and choose Narrow.", "De scheiding zou verdwijnen. Klik op het pad en kies Smaller.") };
  }
  if (plan.ok) {
    const cost = triedCost(d, plan);
    plan = cost === null ? { ...plan, ok: false, reason: L("This path is already there: drag from or to another spot, or click the path to change it.", "Dit pad ligt er al. Sleep van of naar een ander punt, of klik op het pad om het aan te passen.") } : { ...plan, cost };
  }
  if (game.tool === "service" && (onePath(game.net, d.a, d.b) || (!plan.reason && plan.len < 2)) && dist(d.from.x, d.from.y, d.to.x, d.to.y) >= 2) plan = { ...plan, ok: false, reason: L("There is already a path there: drag the emergency route from its end, beside or between the paths.", "Daar ligt al een pad: trek de noodroute vanaf het uiteinde naast of tussen de paden.") };
  if (game.tool === "service" && plan.ok && [d.a, d.b].some(s => !s.node && !s.edge && !s.access)) plan = { ...plan, ok: false, reason: L("An emergency route starts and ends on a path: drag it further.", "Een noodroute begint en eindigt op een pad: trek hem verder door.") };
  const left = budgetOf() - networkCost(game.net) - plan.cost;
  if (plan.ok && left < 0) plan = { ...plan, ok: false, reason: tooDear(plan.cost) };
  // over water: the tool that crosses it, when this site has one
  const bridge = BRIDGES.find(k => k !== "stairs" && toolset().available.includes(k));
  const harbour = toolset().available.includes("ferry") && game.terrain.water?.find(w => w.channel);
  if (!plan.ok && plan.reason && PAVED.includes(game.tool) && harbour && Math.min(d.a.x, d.b.x) <= harbour.x0 && Math.max(d.a.x, d.b.x) >= harbour.x1)
    plan = { ...plan, reason: plan.reason + " " + L("Try Shuttle ferry on the Paths tab.") };
  else if (!plan.ok && plan.reason && game.tool !== "ferry" && !isBridge(game.tool) && bridge && [d.a, d.b].every(e => !inWater(game.terrain, e.x, e.y, 0.5)) && pathBlock(game.terrain, game.net, d.a, d.b, bridge) === null && pathBlock(game.terrain, game.net, d.a, d.b, game.tool) !== null)
    plan = { ...plan, reason: plan.reason + " " + L(`A ${KINDS[bridge].name.toLowerCase()} can cross here (Paths tab).`, `Een ${KINDS[bridge].name.toLowerCase()} kan hier oversteken (tab Paden).`) };
  return { ...plan, left, joins: joinText(d.b), near: plan.reason || game.tool === "service" ? null : nearMiss(d.b) };
}
// A path end that lies loose but close to something it could join: the nearest white dot, field edge or path within
// NEAR_MISS metres, as { x, y, text }; null when it joins something or nothing is near.
const NEAR_MISS = 10;
function nearMiss(s) {
  if (s.node || s.edge || s.access) return null;
  let best = null;
  const take = (x, y, what) => { const d = dist(s.x, s.y, x, y); if (d < NEAR_MISS && (!best || d < best.d)) best = { x, y, d, what }; };
  for (const n of game.net.nodes.values()) if (n.place && hasDot(n.place)) take(n.x, n.y, n.place.look === "screen" ? L("the white dot of the big screen") : n.place.kind === "toilet" ? L("the white dot of the toilets", "de witte stip van de toiletten") : n.place.kind === "shelter" ? L("the white dot of the tent", "de witte stip van de tent") : n.place.look === "stall" ? L("the white dot of the food stall") : L(`the white dot of ${n.place.name}`, `de witte stip van ${n.place.name}`));
  for (const p of allPlaces(game.terrain, game.net)) if (p.field) { const e = fieldEdge(p, s.x, s.y); take(e.x, e.y, p.built ? L("the field of the big screen") : L(`the edge of ${p.name}`, `de rand van ${p.name}`)); }
  const hit = edgeAt(game.net, s.x, s.y, NEAR_MISS, true);
  if (hit) take(hit.x, hit.y, L("a path", "een pad"));
  if (!best) return null;
  const metres = Math.max(1, Math.round(best.d));
  return { x: best.x, y: best.y, text: L(`This end joins nothing. Drag ${metres} m to ${best.what}.`, `Dit uiteinde is nog los. Sleep ${metres} m naar ${best.what}.`) };
}
// What the end of a path being drawn clicks onto, in words.
function joinText(s) {
  if (s.node && ferryLanding(game.net, s.node)) return L("Joins the ferry landing");
  const field = s.access || (s.node && s.node.access && game.net.nodes.get(s.node.access).place);
  if (field) return L(`Clicks onto the field of ${field.name}`, `Klikt vast op het veld van ${field.name}`);
  if (s.node && s.node.place) return L(`Clicks onto ${s.node.place.name}`, `Klikt vast op ${s.node.place.name}`);
  return s.node || s.edge ? L("Clicks onto a path", "Klikt vast op een pad") : "";
}

// The place (gate, food, toilets) under a point, for tools that work on places.
function placeAt(x, y) {
  const on = (r, m) => r && x > r.x0 - m && x < r.x1 + m && y > r.y0 - m && y < r.y1 + m;
  // the field of a big screen up to its edge and no further: a path that ends there is still a path
  return allPlaces(game.terrain, game.net).find(p => dist(x, y, p.x, p.y) < 4 || on(p.area, 1) || (p.built && (on(p.field, 0) || on(p.stage, 1))));
}
const junctionAt = (x, y) => { const n = nodeAt(game.net, x, y, 4); return n && !n.place && !n.access && edgesAt(game.net, n.id).length >= 2 ? n : null; };

function eraseAt(x, y) {
  const pen = penOver(game.net, x, y);
  if (pen) { edit(() => { game.net.pens = game.net.pens.filter(q => q !== pen); }); return; }
  const p = placeAt(x, y);
  if (p && game.net.extra[p.id]) {
    const free = game.net.extra[p.id] <= game.net.free.extra[p.id];
    edit(() => { game.net.extra[p.id]--; });
    if (free) toast(L("This lane was supplied by the venue. Removing it gives no refund."));
    return;
  }
  if (p && p.built) { if (game.net.toilets.find(t => t.id === p.id).given) refuse(L("This belongs to the event: it stays.", "Dit hoort bij het evenement: het blijft staan.")); else edit(() => removeToilet(game.net, p.id)); return; }
  const post = game.net.posts.find(q => dist(q.x, q.y, x, y) < 3.5);
  if (post) { edit(() => { game.net.posts = game.net.posts.filter(q => q !== post); }); return; }
  const n = nodeAt(game.net, x, y, 4);
  if (n && n.plaza) { edit(() => { n.plaza = false; }); return; }
  if (n && n.dose) { edit(() => removeDose(game.net, n)); return; }
  const hit = edgeAt(game.net, x, y);
  if (hit) removeRun(hit.edge);
}
// Whether the path under a point is the route of the event that stays (onAvenue).
const avenueAt = (x, y) => { const hit = edgeAt(game.net, x, y); return !!hit && onAvenue(game.terrain, game.net, hit.edge); };
const removeRun = edge => edit(() => { for (const o of runOf(game.net, edge)) removeEdge(game.net, o.e.id); });

// A toilet block about to be placed at (x, y): its doors face the nearest path, or with no path around the nearest
// place, so the cabins go on the other side. Where the block has no room on that side, it turns around.
// Over an existing block the probe is that block turned around.
function toiletProbe(x, y) {
  const t = toiletAt(x, y);
  if (t) return { ...toiletPlace({ ...t, flip: !t.flip }), flip: !t.flip };
  const flip = (edgeAt(game.net, x, y, 40) || nearestPlace(x, y)).y < y, kind = game.tool === "toilet" ? undefined : game.tool;
  const probe = flip => ({ ...toiletPlace({ id: "probe", x, y, flip, kind, serve: stallServe(game.terrain) }), flip }), first = probe(flip);
  return toiletBlock(first) && !toiletBlock(probe(!flip)) ? probe(!flip) : first;
}
const toiletAt = (x, y) => { const p = placeAt(x, y); return p && p.built ? game.net.toilets.find(t => t.id === p.id) : null; };

// Why a toilet block (a place with an area) cannot stand there, or null.
function toiletBlock(p, net = game.net) {
  const a = p.area, what = p.kind === "shelter" ? L("the shelter tent", "de schuiltent") : p.look === "stall" ? L("the food stall") : L("the toilets", "de toiletten");
  if ([[p.x, p.y], [a.x0, a.y0], [a.x1, a.y0], [a.x0, a.y1], [a.x1, a.y1]].some(([px, py]) => blockedBy(game.terrain, net, px, py, 0.5, false))) return L(`There is no room for ${what} here: pick an open patch of grass.`, `Hier is geen plek voor ${what}: kies een open stuk gras.`);
  if (net.pens.some(q => shapesOverlap(boxCorners(a), penCorners(q)))) return L(`A queue pen is in the way: put ${what} beside it.`);
  const onPath = p.look === "stall" && [...net.edges.values()].some(e => e.kind !== "tunnel" && shapesOverlap(boxCorners(a), pathCorners(...edgeEnds(net, e), KINDS[e.kind].w)));
  if (onPath || edgeAt(net, p.x, (a.y0 + a.y1) / 2, 0.5)) return L(`There is a path there: put ${what} beside it.`, `Daar ligt een pad: zet ${what} ernaast.`);
  // a white dot on a path looks joined but is not: leave room for the short path that joins it
  const hit = edgeAt(net, p.x, p.y, 1);
  return hit && hit.edge.a !== p.id && hit.edge.b !== p.id ? L(`The white dot would be on the path. Put ${what} a little further from it, then drag a short path to the dot.`, `De witte stip komt dan op het pad. Zet ${what} iets verder weg en sleep een kort pad naar de stip.`) : null;
}

// A big screen in hand with its white dot at (x, y): turned as the player chose with R, else with its open side towards
// the nearest path, or the nearest place while there is none, and else the turn closest to that which fits. Returns its
// place with its turn and the reason it cannot stand there, or null.
const screenTry = { key: "", net: null, probe: null };
function screenProbe(x, y) {
  const net = game.net, key = [game.gen, game.turn, budgetOf(), x.toFixed(2), y.toFixed(2)].join();
  if (screenTry.key === key && screenTry.net === net) return screenTry.probe;
  const at = turn => { const place = toiletPlace({ id: "probe", kind: "screen", x, y, turn }); return { ...place, turn, reason: placeBlock(game.terrain, net, place, new Set()) }; };
  let probe;
  if (game.turn !== null) probe = at(game.turn);
  else {
    const to = edgeAt(net, x, y, 40) || nearestPlace(x, y), towards = turn => { const [ux, uy] = [[0, -1], [1, 0], [0, 1], [-1, 0]][turn]; return (to.x - x) * ux + (to.y - y) * uy; };
    const turns = [0, 1, 2, 3].sort((a, b) => towards(a) - towards(b)).map(at);
    probe = turns.find(p => !p.reason) || turns[0];
  }
  if (networkCost(net) + PRICES.screen > budgetOf()) probe.reason ||= tooDear(PRICES.screen);
  Object.assign(screenTry, { key, net, probe });
  return probe;
}
// When the screens of this site come on, for after the name of the stage they show; nothing when they always do.
const screenTime = () => game.terrain.screens ? L(` from ${clockText(game.terrain.screens.from)}`) : "";
// R turns a big screen a quarter: the one being carried, the one whose card is open, or the one in hand. Returns
// whether it turned something, so the key can mean something else when it did not.
function turnInHand() {
  const d = game.drag;
  if (game.mode !== "build" || d && d.obj?.kind !== "screen") return false;
  if (d) {   // about the pointer, as a place of the event (turnSpot)
    const px = d.x + d.grab[0], py = d.y + d.grab[1];
    d.grab = [-d.grab[1], d.grab[0]]; d.x = px - d.grab[0]; d.y = py - d.grab[1]; d.turn = (d.turn + 1) % 4;
  }
  else if (picked()?.kind === "screen") { turnScreen(game.pick); return true; }
  else if (game.inspect || game.tool !== "screen") return false;
  else game.turn = ((game.hover ? screenProbe(...game.hover).turn : game.turn ?? 0) + 1) % 4;
  sound.play("tick");
  return true;
}

// Preview the same click we commit, including the direction chosen by the player when drawing.
// Cache the trial network's answers, not the network: moving along the same path costs no new search.
function cycleTraffic(net, edge, tool) {
  if (tool === "divider") return cycleDivider(net, edge);
  const next = !edge.oneway ? 1 : edge.oneway === edge.a ? -1 : 0;
  for (const { e, from } of runOf(net, edge)) e.oneway = next > 0 ? from : next < 0 ? (e.a === from ? e.b : e.a) : null;
}
function dividerProblem(edge) {
  const width = KINDS[edge.kind].w;
  if (width >= DIVIDABLE) return "";
  const wide = toolset().available.find(k => sameSort(k, edge.kind) && KINDS[k].w >= DIVIDABLE);
  return wide
    ? L(`Only ${width} m wide. Choose ${TOOLS[wide].name} (${KINDS[wide].w} m) and click this path first.`,
        `Nu ${width} m breed. Kies ${TOOLS[wide].name} (${KINDS[wide].w} m) en klik eerst op dit pad.`)
    : L(`Only ${width} m wide. Pick a path at least ${DIVIDABLE} m wide.`, `Nu ${width} m breed. Kies een pad van minstens ${DIVIDABLE} m.`);
}
let trafficCache = null;
function trafficPlan(edge, tool) {
  if (onAvenue(game.terrain, game.net, edge)) return { reason: avenueStays() };
  if (edge.kind === "ferry") return { reason: L("The boat always goes both ways. Set traffic on the paths to the landing.") };
  const net = game.net, budget = budgetOf();
  if (trafficCache?.edge === edge && trafficCache.gen === game.gen && trafficCache.tool === tool && trafficCache.budget === budget) return trafficCache;
  const bad = tool === "divider" && dividerProblem(edge);
  if (bad) return { reason: bad };
  const run = runOf(net, edge), [, , sign] = canonicalEnds(net, run), [toB, toA] = dividerLabels(net, run);
  const copy = loadNetwork(game.terrain, saveNetwork(net)), trial = copy.edges.get(edge.id);
  cycleTraffic(copy, trial, tool);
  const direction = e => !e.oneway ? L("Both ways", "Beide kanten") : L("To ", "Naar ") + ((e.oneway === e.a ? 1 : -1) * sign > 0 ? toB : toA);
  const describe = e => {
    if (tool === "oneway") return direction(e);
    const total = KINDS[e.kind].w / STRIP, out = total / 2 - sign * (e.shift || 0) / STRIP;
    if (!e.divided) return L(`${total} shared lanes`, `${total} gedeelde stroken`);
    return L(`${out} to ${toB} · ${total - out} to ${toA}`, `${out} naar ${toB} · ${total - out} naar ${toA}`);
  };
  const after = networkCost(copy), cost = after - networkCost(net);
  const reason = cost > 0 && after > budget ? tooDear(cost) : "";
  // Only a connectivity fact, never a crowd or score prediction. Count repeated waves just once.
  const lost = new Set();
  if (tool === "oneway" && trial.oneway && !reason) {
    for (const f of game.terrain.flows) if (isConnected(f) && !routeConnected(copy, f)) lost.add(flowName(f));
  }
  const note = lost.size ? L("Closes: ", "Sluit af: ") + lost.values().next().value + (lost.size > 1 ? ` (+${lost.size - 1})` : "")
    : tool === "divider" && trial.oneway ? TOOLS.oneway.name + ": " + direction(trial) : "";
  return trafficCache = { gen: game.gen, edge, tool, budget, cost, reason, note, now: describe(edge), next: describe(trial), run, sign };
}
const buildText = s => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
function drawTraffic(hit, tool) {
  const e = hit.edge, plan = trafficPlan(e, tool), height = isBridge(e.kind) ? 2.65 : 0.08;
  const title = `<b class="k">${TOOLS[tool].name} · ${KINDS[e.kind].w} m</b>`, at = toS(hit.x, hit.y, height);
  if (plan.reason) { drawCard(title + `<p class="why">${buildText(plan.reason)}</p>`, at, false); return; }
  if (tool === "divider") drawLaneArrows(game.net, plan.run, plan.sign);
  if (tool === "oneway" && e.oneway) {
    const [a, b] = edgeEnds(game.net, e), len = edgeLength(game.net, e), way = e.oneway === e.a ? 1 : -1;
    markArrowHead(hit.x, hit.y, way * (b.x - a.x) / len, way * (b.y - a.y) / len, 16, AMBER, height);
  }
  const price = plan.cost ? " · " + money(billDelta(plan.cost)) : "";
  drawCard(title + `<p class="why"><b>${L("Now", "Nu")}:</b> ${buildText(plan.now)}</p>`
    + `<hr><p class="why">${L("After click", "Na klik")}: ${buildText(plan.next)}${price}</p>`
    + (plan.note ? `<p class="near">${buildText(plan.note)}</p>` : ""), at, true);
}

// A click with a tool that works on what is already there.
function clickTool(x, y) {
  const net = game.net, tool = game.tool, hit = edgeAt(net, x, y);
  if (tool === "oneway" || tool === "divider") {
    if (!hit) { refuse(L("Click a path to set traffic.", "Klik op een pad om het verkeer in te stellen.")); return; }
    const plan = trafficPlan(hit.edge, tool);
    if (plan.reason) { refuse(plan.reason, onAvenue(game.terrain, net, hit.edge)); return; }
    edit(() => cycleTraffic(net, hit.edge, tool));
    if (game.net === net) toast(TOOLS[tool].name + ": " + plan.next);
  } else if (tool === "sign") {
    if (hit?.edge.kind === "ferry") { refuse(L("Put the sign on a path to the landing.")); return; }
    if (hit) edit(() => { hit.edge.sign = !hit.edge.sign; });
  } else if (tool === "dose") {
    // on a gate: the rate picked now, or with that rate already the other way round, and after that it goes
    const gate = nodeAt(net, x, y, 3);
    if (gate && gate.dose) { edit(() => { if (gate.dose.rate !== game.dose) gate.dose.rate = game.dose; else if (gate.dose.turned) removeDose(net, gate); else gate.dose = { rate: game.dose, dir: gate.dose.dir.map(v => -v), turned: true }; }); return; }
    if (!hit || hit.edge.kind === "service") { refuse(L("A metering gate stands on a path: click a path.", "Een doseerhek staat op een pad: klik op een pad.")); return; }
    if (hit.edge.kind === "ferry") { refuse(L("Put the metering gate on the path before the landing.")); return; }
    if (hit.edge.kind === "stairs") { refuse(L("Place the metering gate on the path before the stairs.")); return; }
    const [a, b] = edgeEnds(net, hit.edge), l = dist(a.x, a.y, b.x, b.y), at = projectOnSegment(x, y, a.x, a.y, b.x, b.y);
    if (Math.min(at.t, 1 - at.t) * l < 5) { refuse(L("Put the gate some way from the end of the path: people wait on the path before it.", "Zet het hek een stuk van het eind van het pad af: de mensen wachten op het pad ervoor.")); return; }
    // towards the end it stands nearest to: the stretch you want to spare is usually right behind it
    const way = at.t < 0.5 ? -1 : 1;
    edit(() => { net.nodes.get(splitEdge(net, hit.edge, at.x, at.y)).dose = { rate: game.dose, dir: [(b.x - a.x) / l * way, (b.y - a.y) / l * way] }; });
  } else if (TOOLS[tool].size) {
    const n = junctionAt(x, y), size = TOOLS[tool].size;
    if (!n) { refuse(L("No paths meet here: click a junction or a corner.", "Hier komen geen paden samen: klik op een kruising of een hoek.")); return; }
    if (ferryLanding(net, n)) { refuse(L("Leave the ferry landing clear. Put the plaza farther back.")); return; }
    if (n.plaza !== size && !plazaFits(game.terrain, net, n, size)) { refuse(L("This plaza does not fit here: a building, a queue pen or water is in the way. Pick a smaller plaza or another junction.", "Een groot plein past hier niet: er staat een gebouw of water in de weg. Kies een kleiner plein of een andere kruising.")); return; }
    // the size in hand; with that size already, the plaza goes
    edit(() => { n.plaza = n.plaza === size ? false : size; });
  } else if (tool === "ehbo") {
    if (blockedBy(game.terrain, net, x, y, 2.5, false)) { refuse(L("There is no room for a first-aid post here: pick an open spot.", "Hier is geen plek voor een EHBO-post: kies een open plek.")); return; }
    if (edgeAt(net, x, y, 2.5)) { refuse(L("There is a path there: put the first-aid post beside it.", "Daar ligt een pad: zet de EHBO-post ernaast.")); return; }
    if (!edgeAt(net, x, y, POST_LINK, true)) { refuse(L("A first-aid post must stand by a path or emergency route: put it right beside one.", "Een EHBO-post moet aan een pad of noodroute staan: zet hem er vlak naast.")); return; }
    if (!net.posts.some(q => dist(q.x, q.y, x, y) < 6)) edit(() => { net.posts.push({ x, y }); });
    if (!looseNow().some(f => f.kind === "ehbo" && f.at[0] === x && f.at[1] === y)) return;
    toast(L("This post stands by a path that joins no route yet. Connect that path, or the medics cannot reach anyone."), true);
  } else if (tool === "toilet" || tool === "shelter" || tool === "stall") {
    const probe = toiletProbe(x, y), reason = toiletBlock(probe), t = toiletAt(x, y);
    if (reason) { refuse(reason); return; }
    edit(() => { if (t) { t.flip = probe.flip; net.nodes.get(t.id).place = toiletPlace(t); } else addToilet(net, x, y, probe.flip, tool === "toilet" ? undefined : tool, tool === "stall" ? stallServe(game.terrain) : undefined); });
    // until a path joins it, it adds nothing: say so at once (the map and the routes keep saying it)
    if (!t && game.net.toilets.some(b => b.x === x && b.y === y)) toast(L(`Now drag a short path from its white dot to a path. Until then the ${{ shelter: "tent", stall: "stall" }[tool] || "block"} adds nothing.`), true);
  } else if (tool === "screen") {
    const t = toiletAt(x, y);
    if (t?.kind === "screen") { pickObject({ kind: "screen", id: t.id }); return; }
    game.pick = null;
    const { turn, reason } = screenProbe(x, y);
    if (reason) { refuse(reason); return; }
    edit(() => addToilet(net, x, y, false, "screen", undefined, turn));
    toast(L("Now drag a path to its white dot or to the edge of its field. Until then nobody can watch here."), true);
  } else if (tool === "zigzag") {
    const pen = penOver(net, x, y);
    if (pen) { pickObject({ kind: "pen", id: pen.id }); return; }
    placePen(penClick(x, y));
  } else if (tool === "counter") {
    const p = placeAt(x, y), svc = p && serviceOf(net, p);
    if (p?.kind === "food" && !svc) { refuse(L("This is an open picnic area. There is no counter or queue here.")); return; }
    if (p && game.terrain.places.some(g => g.approach === p.id)) { refuse(L("Use this tool at the ticket check, not at the transport stop.")); return; }
    if (!svc) { refuse(L("No counter can go here: click an entrance with scan gates, a food court or toilets.", "Hier kan geen balie bij: klik op een ingang met scanpoorten, een eetplein of toiletten.")); return; }
    if (net.extra[p.id] >= MAX_EXTRA) refuse(L("No more than three extra fit here. Remove (or right-click) takes one away.", "Meer dan drie erbij past hier niet. Weghalen (of rechtsklik) haalt er één weg."));
    else edit(() => { net.extra[p.id] = (net.extra[p.id] || 0) + 1; });
  } else {
    // Keep the quick width change, except when it would erase the lane split.
    // In that case select first; only Narrow on the card can discard the divider.
    const o = objectAt(x, y);
    if (o) { pickObject(o); return; }
    game.pick = null;
    if (hit && hit.edge.kind !== tool && sameSort(tool, hit.edge.kind) && !removesDivider(hit.edge, tool)) {
      changeKind(hit.edge, tool);
    }
    game.sel = hit ? hit.edge.id : null;
  }
}

// ---------- Queue pens ----------
// What a pen (from network.js, or null) would do: { ok, reason, pen, cost, left }. moved: the pen that goes there.
function penPlan(pen, moved) {
  if (!pen) return { ok: false, reason: L("A queue pen stands beside a path: start next to one."), pen, cost: 0 };
  if (moved) pen = { ...moved, x: pen.x, y: pen.y, ux: pen.ux, uy: pen.uy, side: pen.side, place: pen.place };
  const cost = moved ? 0 : penCost(pen), left = budgetOf() - networkCost(game.net) - cost;
  const reason = penBlock(game.terrain, game.net, pen) || (!pen.place && L(`No counters near. Put it beside a path to a food court, toilets or a ticket check, at most ${PEN_REACH} m from them.`)) || (cost && left < 0 ? tooDear(cost) : null);
  return { ok: !reason, reason, pen, cost, left };
}
// The pen in hand, kept while the pointer stands still. A drag draws its size.
const penPlans = { key: "", plan: null };
function penKept(key, make) {
  key = [game.gen, budgetOf(), ...key].join();
  if (penPlans.key !== key) { penPlans.plan = penPlan(make()); penPlans.key = key; }
  return penPlans.plan;
}
const penDrawn = d => penKept([...d.start, d.x, d.y], () => dragPen(game.terrain, game.net, d.start, [d.x, d.y]));
// A click puts down a pen of the usual size: on a place with counters where it fits best for that place, else here.
function penClick(x, y) {
  const p = placeAt(x, y), serves = p && penPlaces(game.terrain, game.net).some(q => q.id === p.id);
  if (p && !serves && p.kind === "gate") return { ok: false, reason: L("People line up outside this entrance. Add an extra counter to open another lane."), pen: null, cost: 0 };
  if (!serves) return penKept([x, y], () => penHere(game.terrain, game.net, x, y));
  const plan = penKept([p.id], () => standardPen(game.terrain, game.net, p.id));
  return plan.pen ? plan : { ...plan, reason: L(`No pen of the usual size fits near ${p.name}. Join it to a path first, or drag a smaller pen beside its path.`) };
}
function placePen(plan) {
  if (!plan.ok) { refuse(plan.reason); return; }
  const net = game.net;
  edit(() => addPen(net, plan.pen));
  if (game.net !== net || !net.pens.length) return;
  const held = pensOf(net, plan.pen.place).map(o => o.q);
  if (held.length > 1) toast(L(`${net.nodes.get(plan.pen.place).place.name}: ${held.length} pens, room for ${heads(held.reduce((s, q) => s + penSize(q), 0))} people.`));
}
// The way from a pen to the counters it serves: a dashed line and a ring round them.
function drawPenLink(q, color) {
  const place = q.place && game.net.nodes.get(q.place);
  if (!place) return;
  const link = penLink(game.net, q), from = link ? [link.front.x, link.front.y] : penMid(q);
  fine(markLine, color, "3 5", [penMid(q), from, [place.x, place.y]]);
  fine(markRound, color, "", place.x, place.y, 3);
}
// The pen in hand: its rows where they would stand, the counters it serves, and a card with what it holds and costs.
function drawPenGhost(plan, at) {
  const { pen, ok, reason } = plan, color = ok ? AMBER : RED, title = name => `<b class="k">${name}</b>`;
  if (!pen) { drawCard(title(L("Queue pen")) + `<p class="why">${buildText(reason)}</p>`, toS(...at), false); return; }
  const mid = r => penAt(pen, 0, (r + 0.5) * PEN_ROW).concat(penAt(pen, pen.len, (r + 0.5) * PEN_ROW));
  markBands(Array.from({ length: pen.rows }, (_, r) => { const [ax, ay, bx, by] = mid(r); return [[ax, ay], [bx, by]]; }), PEN_ROW * 0.7, TINT[color]);
  fine(markShape, color, "", penCorners(pen));
  markSegments(penTapes(pen), ink(color, 1.2));
  if (pen.place) drawPenLink(pen, color);
  const place = pen.place && game.net.nodes.get(pen.place).place, rest = pen.place ? pensOf(game.net, pen.place).map(o => o.q).filter(q => q.id !== pen.id) : [];
  const row = (label, value) => `<div><span>${label}</span><b>${value}</b></div>`;
  drawCard(title(place ? L(`Queue pen for ${buildText(place.name)}`) : L("Queue pen")) + (reason ? `<p class="why">${buildText(reason)}</p>`
    : row(L("Room for"), L(`${heads(penSize(pen))} people`)) + (rest.length ? row(L("With its other pens"), L(`${heads(rest.reduce((s, q) => s + penSize(q), penSize(pen)))} people`)) : "")
      + (plan.cost ? row(L("Cost"), `€ ${fmt(billDelta(plan.cost))}`) : "")), toS(...at), ok, toS(...penMid(pen)));
}
// With the pen in hand: every pen with the place it serves and how many it holds.
function drawPens() {
  for (const q of game.net.pens) {
    if (game.drag?.obj?.id === q.id) continue;
    fine(markShape, "#fff", "2 4", penCorners(q));
    markLabel(`${game.net.nodes.get(q.place).place.name} · ${fmt(penSize(q) * HEADS)}`, ...penMid(q), "#fff", 0);
  }
}

// A click on a path with a path in hand selects it: game.sel is the id of one of its pieces. It then shows its card:
// wider, narrower or gone in one click, each with what it does to the bill, and how busy it got there in the evening
// last played. The ends that can move carry a square to drag.
const setKind = (net, ids, kind) => changeKinds(game.terrain, net, ids.map(id => net.edges.get(id)), kind);
const removesDivider = (edge, kind) => KINDS[kind].w < DIVIDABLE && runOf(game.net, edge).some(o => o.e.divided);
// Why paths cannot become another kind, as { reason }: the first one that has no room for it, or a pen beside them.
function kindBlock(net, edges, kind) {
  const bad = edges.map(e => planPath(net, game.terrain, ...edgeEnds(net, e).map(n => ({ x: n.x, y: n.y, node: n })), kind)).find(p => !p.ok), pens = shiftPens(game.terrain, net, edges, kind);
  return bad || (pens.reason ? pens : null);
}
function changeKind(edge, kind) {
  const run = runOf(game.net, edge).map(o => o.e), bad = kindBlock(game.net, run, kind);
  if (bad) { refuse(bad.reason, onAvenue(game.terrain, game.net, edge)); return; }
  const spent = networkCost(game.net);
  edit(() => setKind(game.net, run.map(e => e.id), kind));
  if (game.net.edges.get(edge.id)?.kind !== kind) return;
  const delta = billDelta(networkCost(game.net) - spent, spent);
  toast(`${KINDS[kind].name} · ${KINDS[kind].w} m · ${money(delta)}. ${L("Ctrl+Z to undo.", "Ctrl+Z om te herstellen.")}`, true);
}
const selected = () => { const e = game.sel && game.net.edges.get(game.sel); if (!e) game.sel = null; return e; };
// The points a run (runOf) passes, from one end to the other.
function runNodes(net, run) {
  const last = run[run.length - 1];
  return [...run.map(o => o.from), last.e.a === last.from ? last.e.b : last.e.a].map(id => net.nodes.get(id));
}
// The ends of a run that can be dragged, and whether a page point is on the square of one.
const grips = (net, run) => { const nodes = runNodes(net, run); return [nodes[0], nodes[nodes.length - 1]].filter(n => movable(net, n)); };
const onGrip = (n, sx, sy) => { const p = toS(n.x, n.y), r = byFinger() ? 24 : 10; return !!p && Math.abs(p[0] - sx) < r && Math.abs(p[1] - sy) < r; };
function gripAt(sx, sy) {
  const edge = selected();
  return edge && grips(game.net, runOf(game.net, edge)).find(n => onGrip(n, sx, sy));
}
// Sample the same 2 m cells under a path in a paused event and after the last run.
function pathPeak(edges, cells, densityOf) {
  let best = null;
  for (const e of edges) {
    const [a, b] = edgeEnds(game.net, e), l = dist(a.x, a.y, b.x, b.y), ux = (b.x - a.x) / l, uy = (b.y - a.y) / l, w = KINDS[e.kind].w, level = (KINDS[e.kind].level || 0) * 500000;
    for (let s = 0; s <= l; s++) for (let o = 0.5 - w / 2; o < w / 2; o++) {
      const key = cell2(a.x + ux * s - uy * o, a.y + uy * s + ux * o) + level;
      const seen = cells.get(key);
      if (seen && (!best || densityOf(seen) > densityOf(best))) best = seen;
    }
  }
  return best;
}
// Keep the labels of each direction stable even when the path was drawn in reverse.
function canonicalEnds(net, run) {
  const nodes = runNodes(net, run), first = nodes[0], last = nodes[nodes.length - 1];
  const swap = Math.abs(last.x - first.x) >= Math.abs(last.y - first.y) ? last.x < first.x : last.y < first.y;
  return swap ? [last, first, -1] : [first, last, 1];
}
function dividerState(net, edge, run) {
  if (!edge.divided) return null;
  const [, , sign] = canonicalEnds(net, run), o = run.find(x => x.e === edge);
  const way = (o.e.a === o.from ? 1 : -1) * sign;
  return Math.round((edge.shift || 0) * way / STRIP) * STRIP;
}
function dividerLabels(net, run) {
  const [a, b] = canonicalEnds(net, run);
  const loose = n => !n.place && !n.access && edgesAt(net, n.id).length === 1;
  const pA = !loose(a) && placeBeyond(a, b), pB = !loose(b) && placeBeyond(b, a);
  if (pA && pB && pA.id !== pB.id) return [pB.name, pA.name];
  const horiz = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  return horiz ? [L("East", "Oost"), L("West")] : [L("South", "Zuid"), L("North", "Noord")];
}
function applyDivider(net, ids, shift, sign) {
  const first = net.edges.get(ids[0]);
  if (!first) return;
  for (const o of runOf(net, first)) {
    const way = (o.e.a === o.from ? 1 : -1) * sign;
    o.e.divided = shift !== null;
    o.e.shift = shift === null ? 0 : shift * way;
  }
}
function setDivider(edge, shift) {
  const run = runOf(game.net, edge), [, , sign] = canonicalEnds(game.net, run);
  if (dividerState(game.net, edge, run) === shift) return;
  const ids = run.map(o => o.e.id);
  edit(() => applyDivider(game.net, ids, shift, sign));
}
function pathHeading(edge) {
  const k = KINDS[edge.kind];
  return `<div class="head path">${hudIcon(toolIcon[edge.kind] || edge.kind)}<b>${k.name}</b><button data-close aria-label="${L("Close")}" title="${L("Close")} (Esc)">${hudIcon("close")}</button></div>`;
}
function pathFacts(edge, run, len) {
  const k = KINDS[edge.kind];
  const fact = (name, value) => `<div class="fact"><span>${name}</span><b>${value}</b></div>`;
  const length = fact(L("Length"), Math.round(len) + " m");
  if (edge.kind === "ferry") return length + fact(L("Crossing"), ferryFrequency(len));
  let facts = fact(L("Width"), k.w + " m") + length;
  if (k.cap) facts += fact(edge.oneway ? L("Capacity") : L("Capacity per direction"), perHour(k.cap));
  if (edge.oneway) {
    const [, , sign] = canonicalEnds(game.net, run), [toB, toA] = dividerLabels(game.net, run);
    facts += fact(L("One-way"), L("To ") + buildText((edge.oneway === edge.a ? 1 : -1) * sign > 0 ? toB : toA));
  }
  return facts;
}
function pathCard(edge, run) {
  const net = game.net, edges = run.map(o => o.e), ids = edges.map(e => e.id), k = KINDS[edge.kind], json = saveNetwork(net), spent = networkCost(net), left = budgetOf() - spent;
  // what a change would do to the bill: tried on a copy
  const priced = change => { const copy = loadNetwork(game.terrain, json); change(copy); return networkCost(copy) - spent; };
  const price = cost => money(billDelta(cost, spent));
  // the kinds this path can be: its own sort, as far as this terrain has them
  const sort = [PAVED, BRIDGES].find(s => s.includes(edge.kind)) || [], kinds = sort.filter(kind => kind === edge.kind || toolset().available.includes(kind)), i = kinds.indexOf(edge.kind);
  const turn = (kind, label, none) => {
    if (!kind || kindBlock(net, edges, kind)) return `<button disabled>${label}<small>${kind ? L("no room", "geen ruimte") : none}</small></button>`;
    const cost = priced(copy => setKind(copy, ids, kind));
    return `<button data-kind="${kind}" data-cost="${cost}"${cost > left ? ' class="dear"' : ""} title="${KINDS[kind].name} · ${KINDS[kind].w} m · ${perHour(KINDS[kind].cap)}">${label}<small>${price(cost)}</small></button>`;
  };
  const one = kinds.length < 2 && L("one width", "één breedte"), back = priced(copy => { for (const id of ids) removeEdge(copy, id); });
  const stays = onAvenue(game.terrain, net, edge);
  let lanesHtml = "";
  if (!stays && edge.kind !== "ferry" && k.w >= DIVIDABLE && toolset().available.includes("divider")) {
    const [, , sign] = canonicalEnds(net, run), cur = dividerState(net, edge, run), [toB, toA] = dividerLabels(net, run).map(buildText);
    const total = k.w / STRIP, half = total / 2, nB = half - (cur ?? 0) / STRIP, nA = total - nB;
    const splitBtn = (key, shift, sub) => {
      const active = cur === shift, cost = priced(copy => applyDivider(copy, ids, shift, sign));
      const b = half - (shift ?? 0) / STRIP, a = total - b;
      const label = shift === null ? L("Shared", "Gedeeld") : `${b}/${a}`;
      const tip = shift === null ? L(`${total} shared lanes, no divider`, `${total} gedeelde stroken, geen scheiding`)
        : L(`${b} to ${toB}, ${a} to ${toA}`, `${b} naar ${toB}, ${a} naar ${toA}`);
      const detail = active ? L("active", "actief") : cost ? price(cost) : sub;
      return `<button data-split="${key}" data-cost="${cost}" class="${active ? "on" : ""}${cost > left ? " dear" : ""}" aria-pressed="${active}" title="${tip.replaceAll('"', "&quot;")}">${label}<small>${detail}</small></button>`;
    };
    const legend = cur === null
      ? `<span class="ldir"><i class="da"></i>→ ${toB} <i class="db"></i>→ ${toA}</span>`
      : `<span class="ldir"><i class="da"></i><b>${nB}</b> → ${toB} · <i class="db"></i><b>${nA}</b> → ${toA}</span>`;
    lanesHtml = `<div class="lanes"><div class="lhead"><span class="label">${L("Lanes", "Stroken")}</span>${legend}</div><div class="lbtns">`
      + splitBtn("off", null, L(`${total} shared`, `${total} gedeeld`))
      + splitBtn("0", 0, L("equal", "gelijk"))
      + splitBtn("-1", -STRIP, `→ ${toB}`)
      + splitBtn("1", STRIP, `→ ${toA}`)
      + `</div></div>`;
  }
  const measured = edges.every(e => game.pathCounts.has(e.id));
  const peak = measured && pathPeak(edges, game.peaks, p => p[0]), len = edges.reduce((s, e) => s + edgeLength(net, e), 0);
  const narrow = kinds[i - 1], warning = narrow && removesDivider(edge, narrow)
    ? `<p class="state bad">${L(`Narrow: ${k.w} → ${KINDS[narrow].w} m. Removes the divider.`, `Smaller: ${k.w} → ${KINDS[narrow].w} m. De scheiding vervalt.`)}</p>` : "";
  let header = pathHeading(edge) + pathFacts(edge, run, len);
  if (stays) header += `<p class="state">${avenueStays()}</p>`;
  else if (edge.kind === "ferry") {
    const [west, east] = edgeEnds(net, edge).sort((a, b) => a.x - b.x);
    const landing = (node, label) => {
      const files = boardingFiles(net, node);
      return `<span>${label}<small>${files ? L(`${heads(files * FERRY.rows)}/trip`) : L("No way in")}</small></span>`;
    };
    header += '<div class="acts">'
      + landing(west, L("West")) + landing(east, L("East"));
  } else {
    header += `${warning}<div class="acts">`
      + turn(kinds[i + 1], edge.kind === "stairs" ? L("Use ramps") : L("Widen", "Breder"), one || L("widest", "breedst"))
      + turn(narrow, narrow === "stairs" ? L("Add steps") : L("Narrow", "Smaller"), one || L("narrowest", "smalst"));
  }
  return header
    + (stays ? "" : `<span>${L("Move", "Verplaats")}<small>${grips(net, run).length ? L("drag a square", "sleep een vierkantje") : L("ends are fixed", "einden liggen vast")}</small></span>`
    + `<button data-cost="${back}" title="${L("Remove this path (Del)", "Haal dit pad weg (Del)")}">${L("Remove", "Weg")}<small>${price(back)}</small></button></div>`)
    + lanesHtml
    + (!measured ? "" : `<div class="last">${L("Last run", "Vorige avond")}` + (!peak ? `<span>${L("No density recorded")}</span></div>`
      : `<i><u${peak[0] >= DANGER ? ' class="bad"' : peak[0] >= CROWDED ? ' class="busy"' : ""} style="width:${Math.min(100, peak[0] / DANGER * 80).toFixed(0)}%"></u><s></s></i><b>${rhoText(peak[0])}</b><span>${L("at", "om")} ${clockText(peak[1] / 60)}</span></div>`));
}
const pcard = $("pcard"), pcardShown = { key: "", w: 0, h: 0 };
// The card under the selected path, or above it where there is no room below. line: the path's points on the site.
function placeCard(edge, run, line, w) {
  const key = [game.gen, edge.id, budgetOf(), PHONE.matches].join();
  if (key !== pcardShown.key) { pcard.innerHTML = pathCard(edge, run); Object.assign(pcardShown, { key, w: pcard.offsetWidth, h: pcard.offsetHeight }); }
  placeCardOver(line, w / 2 * scaleAt(...line[line.length >> 1]) + 14);
}
// The card (already filled) under points of the site, or above them where there is no room below; pad: pixels
// between them and the card.
function placeCardOver(line, pad) {
  const on = line.map(p => toS(...p));
  if (on.includes(null)) { pcard.hidden = true; return; }   // partly behind the eye
  const r = room(), xs = on.map(p => p[0]), ys = on.map(p => p[1]), lo = r.t + 8;
  const hi = innerHeight - r.b - (PHONE.matches ? 50 : 10) - pcardShown.h;
  if (!PHONE.matches) {
    // Keep the entire selection in sight when the card fits beside it.
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const min = r.l + 14, max = innerWidth - r.r - pcardShown.w - 14;
    const left = x0 - pad - pcardShown.w, right = x1 + pad;
    const x = left >= min ? left : right <= max ? right : (x0 + x1 - pcardShown.w) / 2;
    // Leave the continuation across a junction clickable when widening successive paths.
    const above = y0 - pad - pcardShown.h, below = y1 + pad;
    const y = above >= lo || below > hi ? above : below;
    pcard.style.transform = `translate(${Math.round(clamp(x, min, max))}px, ${Math.round(clamp(y, lo, hi))}px)`;
    return;
  }
  const below = Math.max(...ys) + pad, above = Math.min(...ys) - pad - pcardShown.h, up = below > hi && above >= lo;
  const mid = (Math.min(...xs) + Math.max(...xs)) / 2, left = clamp(mid - pcardShown.w / 2, r.l + 8, innerWidth - r.r - 8 - pcardShown.w);
  pcard.classList.toggle("up", up);
  pcard.style.setProperty("--ax", clamp(mid - left, 14, pcardShown.w - 14).toFixed(1) + "px");
  pcard.style.transform = `translate(${left.toFixed(1)}px, ${clamp(up ? above : below, lo, hi).toFixed(1)}px)`;
}
function highlightPath(line, width, run) {
  const corners = markOutline(line, width, ink("#e0efff", 1.65, "", "rgba(70,150,230,.46)"));
  for (const p of corners) markCircle(...p, 3.8, ink("#fff", 2, "", "#263544"));
  for (const { e } of run) if (e.oneway) {
    const start = game.net.nodes.get(e.oneway), end = game.net.nodes.get(e.a === e.oneway ? e.b : e.a);
    markDirection(start, end);
  }
}
// The selected path on the map: a blue outline, a square on each end that can move, and its card. Returns whether
// the pointer is on a square.
function drawSelected() {
  const edge = selected(), net = game.net;
  if (!edge && drawPicked()) { set(stage.style, "cursor", ""); return false; }
  pcard.hidden = !edge || !!(game.drag && game.drag.node);
  if (!edge) { set(stage.style, "cursor", ""); pcardShown.key = ""; return false; }
  const run = runOf(net, edge), line = runNodes(net, run).map(n => [n.x, n.y]), w = KINDS[edge.kind].w + 5 / view.S, ends = grips(net, run);
  highlightPath(line, w, run);
  for (const n of ends) markSquare(n.x, n.y, 9, ink("#fff", 1.5, "", "#0c1110"));
  const held = !!game.pointer && ends.some(n => onGrip(n, ...game.pointer));
  set(stage.style, "cursor", held ? "grab" : "");
  if (!pcard.hidden) placeCard(edge, run, line, w);
  if (edge.kind !== "ferry" && KINDS[edge.kind].w >= DIVIDABLE && toolset().available.includes("divider")) {
    const [, , sign] = canonicalEnds(net, run);
    drawLaneArrows(net, run, sign);
  }
  return held;
}
pcard.onclick = e => {
  const b = e.target.closest("button"), edge = selected();
  if (b?.hasAttribute("data-close")) { game.sel = null; pcard.hidden = true; return; }
  if (game.mode !== "build") return;
  if (b && !edge && picked()) { objectAction(b); return; }
  if (!b || !edge) return;
  if (b.dataset.split) { setDivider(edge, b.dataset.split === "off" ? null : +b.dataset.split * STRIP); return; }
  // the kind from the list, not the string read back from the page: that one makes every KINDS[e.kind] slow (see renderCards)
  const kind = Object.keys(KINDS).find(k => k === b.dataset.kind);
  if (kind) changeKind(edge, kind); else removeRun(edge);
};
// What the action of the card under the pointer would do to the bill, for the top bar (showPending).
const offered = () => { const b = !pcard.hidden && pcard.querySelector("button[data-cost]:hover"); return b ? +b.dataset.cost : 0; };

// The pointer on the site while building; during the evening the 3D view takes it (view3d.js), in the site builder
// builder.js. The site is under the pointer at toW: the 3D view uses the same camera (camera.js).
// In every mode a drag with the right button moves the map, and one with the middle button turns and tilts it (cameraDrag).
// The left button builds; with no tool in hand it moves the map too.
const stage = $("v3");
// The rim of the window scrolls the map. While something is dragged every edge of the map does, also along the bars:
// without a drag the pointer is only on its way to them.
// Outside the window, hold the exit direction until the pointer returns or focus is lost.
let edgePointer = null;
const isWatching = () => document.body.classList.contains("watching");
const carrying = () => game.drag || game.mode === "builder" && builder.drag && !builder.drag.pan;
function trackEdge(e, leaving) {
  const previous = edgePointer;
  edgePointer = null;
  if (!document.hasFocus() || e.pointerType !== "mouse" || e.buttons && (!carrying() || e.buttons !== 1)) return;
  if (!["build", "builder", "evening"].includes(game.mode) && !(game.mode === "title" && isWatching()) || !$("sites").hidden || !$("how").hidden) return;
  const x = e.clientX, y = e.clientY;
  const map = !leaving && (e.target === stage || (e.target.tagName === "CANVAS" && stage.contains(e.target)));
  if (!leaving && !map && e.target.closest("button, input, summary, #top, #tools, #hud, #cam, #side, #pcard")) return;
  const r = map ? stage.getBoundingClientRect() : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  // The wide map extends behind the controls. A captured drag should scroll at their visible edges.
  let { top, bottom } = r;
  if (map && carrying() && game.mode === "build" && !PHONE.matches) {
    top = $("top").getBoundingClientRect().bottom;
    const bar = ($("tools").classList.contains("folded") ? $("tools") : $("tray")).getBoundingClientRect();
    if (x >= bar.left && x <= bar.right) bottom = bar.top;
  }
  const band = map ? 44 : 26, all = !map || carrying();
  const edge = (d, rim) => all || rim ? clamp((band - d) / (band - 12), 0, 1) : 0;
  const dx = edge(x - r.left, r.left <= 0) - edge(r.right - 1 - x, r.right >= innerWidth);
  const dy = edge(y - top, top <= 0) - edge(bottom - 1 - y, bottom >= innerHeight);
  if (!dx && !dy) return;
  // Ignore passing through the strip on the way to a toolbar.
  const now = performance.now(), start = leaving || carrying() ? now : previous?.start ?? now + 80;
  edgePointer = { dx, dy, start };
}
addEventListener("pointermove", e => trackEdge(e, false));
addEventListener("pointerdown", () => { edgePointer = null; }, true);
addEventListener("pointerup", () => { edgePointer = null; }, true);
document.documentElement.addEventListener("pointerleave", e => trackEdge(e, true));
document.documentElement.addEventListener("pointerenter", () => { edgePointer = null; });
stage.addEventListener("pointercancel", () => { edgePointer = game.pan = game.drag = null; });
// Moving the map ends the following of a visitor or the crowds. Turning it does not, and nor does zooming on a visitor.
function takeCamera() {
  if (game.mode !== "evening") return;
  if (!view3d.api || (!pilot.follow && !view3d.api.cam.follow && !view3d.api.cam.fly)) return;
  setCrowdCamera(false);
  view3d.api.manual();
}
function navigate(real) {
  const keys = game.keys;
  let x = Number(keys.has("a") || keys.has("arrowleft")) - Number(keys.has("d") || keys.has("arrowright"));
  let y = Number(keys.has("w") || keys.has("arrowup")) - Number(keys.has("s") || keys.has("arrowdown"));
  const turn = Number(keys.has("q")) - Number(keys.has("e"));   // E looks further right, as a drag to the right does
  if (edgePointer) {
    if (!$("sites").hidden || !$("how").hidden) edgePointer = null;
    else if (performance.now() >= edgePointer.start) {
      x ||= edgePointer.dx;
      y ||= edgePointer.dy;
    }
  }
  if (x || y) takeCamera();
  const speed = (keys.has("shift") ? 1400 : 700) / Math.max(1, Math.hypot(x, y));
  moveView(real, x * speed, y * speed, turn * 1.6);
}
// the middle button turns the view, it does not scroll the page
stage.addEventListener("mousedown", e => { if (e.button === 1) e.preventDefault(); });
// The drag that moves the camera now, { button, sx, sy, moved } with the speed (px/s) it goes at.
let cameraHeld = null;
function cameraDrag(drag, e) {
  const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
  if (!drag.moved) {
    if (Math.hypot(dx, dy) <= (byFinger() ? 10 : 4)) return;
    stopMotion();
    Object.assign(drag, { moved: true, lift: nearGround(drag.sy) - drag.sy, vx: 0, vy: 0, at: e.timeStamp });
    cameraHeld = drag;
    document.body.classList.add("panning");
  }
  if (drag.button === 1 || e.shiftKey) {
    view3d.api.hold();
    rig().turn(-dx * 0.006, dy * 0.005);
    drag.vx = drag.vy = 0;
  } else {
    takeCamera();
    const height = y => onMap() ? nearGround(y + drag.lift) : y;
    rig().drag(drag.sx, height(drag.sy), e.clientX, height(e.clientY));
    const ms = Math.max(8, e.timeStamp - drag.at);
    drag.vx += (dx / ms * 1000 - drag.vx) / 2; drag.vy += (dy / ms * 1000 - drag.vy) / 2;
  }
  drag.at = e.timeStamp; drag.sx = e.clientX; drag.sy = e.clientY;
}
// Let go of the map in full swing and it glides on for a moment; hold still first and it stays put.
function endCameraDrag(e) {
  const drag = cameraHeld;
  cameraHeld = null;
  document.body.classList.remove("panning");
  if (!drag || e.type !== "pointerup" || e.timeStamp - drag.at > 50) return;
  const part = Math.min(1, FLING / (Math.hypot(drag.vx, drag.vy) || 1));
  motion.x = drag.vx * part; motion.y = drag.vy * part;
}
for (const end of ["pointerup", "pointercancel", "blur"]) addEventListener(end, endCameraDrag, true);
// On a visitor the zoom stays with them. The camera that follows the crowds picks its own distance, so there it ends.
function zoomView(amount, sx, sy) {
  if (view3d.api.cam.follow) { view3d.api.hold(); zoomBy(amount, midX(), midY()); return; }
  takeCamera(); zoomBy(amount, sx, sy);
}
// Two fingers on a trackpad move the map and a pinch zooms, as in a map in the browser. The browser does not say what
// scrolls: a mouse wheel turns in whole notches (wheelDelta 120), a trackpad sends small steps and goes sideways too.
const scroll = { pad: false, at: 0 };
function fromTrackpad(e) {
  const fresh = e.timeStamp - scroll.at > 200, notch = e.deltaMode !== 0 || Math.max(Math.abs(e.deltaX), Math.abs(e.deltaY)) >= 40 && (e.wheelDeltaX || e.wheelDeltaY) % 120 === 0;
  scroll.at = e.timeStamp;
  if (notch) { if (fresh) scroll.pad = false; }
  else if (!e.shiftKey && (e.deltaX || Math.abs(e.deltaY) < 4)) scroll.pad = true;
  return scroll.pad;
}
// Inspect: what the player built there (a facility, a plaza, a metering gate) shows its card; else a place, else a path.
function inspectAt(x, y) {
  const built = objectAt(x, y);
  if (built) { pickObject(built); inspectPlace(); return; }
  game.pick = null;
  const p = game.terrain.places.find(p => dist(p.x, p.y, x, y) < Math.max(3, 10 / view.S) ||
    [p.area, p.field, p.stage].some(b => b && x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1));
  game.sel = p ? null : edgeAt(game.net, x, y)?.edge.id;
  inspectPlace(p?.id);
}
stage.addEventListener("pointerdown", e => {
  if (game.mode !== "build") return;
  const [x, y] = worldAt(e);
  game.pointer = [e.clientX, e.clientY];
  if (!docked()) $("routes").open = false;
  const label = e.button === 0 && e.target.closest(".t3.place[data-id]");
  if (label) { inspectPlace(label.dataset.id); return; }
  if (e.button === 1 || e.button === 2 || e.button === 0 && game.inspect) {
    game.pan = { sx: e.clientX, sy: e.clientY, moved: false, button: e.button };
    stage.setPointerCapture(e.pointerId);
    return;
  }
  if (e.button !== 0) return;
  // a point picked up keeps its place under the pointer (grab), so it does not jump
  const pickUp = node => { game.drag = { node, x: node.x, y: node.y, grab: [x - node.x, y - node.y] }; stage.setPointerCapture(e.pointerId); };
  // a square on an end of the selected path: that end moves, whatever tool is in hand
  const grip = gripAt(e.clientX, e.clientY);
  if (grip) { pickUp(grip); return; }
  // a facility with Move, or the one whose card is open: it goes where the pointer goes
  if (grabObject(e, x, y)) return;
  // a finger that has nothing to draw or drag here moves the map, and a tap does what a click does (see pointerup)
  if (byFinger() && !fingerBuilds(x, y)) { game.pan = { sx: e.clientX, sy: e.clientY, moved: false, button: 0 }; stage.setPointerCapture(e.pointerId); return; }
  // Remove: a click removes what is there; a drag marks an area to clear (see pointerup)
  if (game.tool === "erase") { game.drag = { box: true, s0: [e.clientX, e.clientY], s1: [e.clientX, e.clientY], start: [x, y] }; stage.setPointerCapture(e.pointerId); return; }
  if (game.tool === "move") {
    const node = movableAt(x, y);
    if (node) pickUp(node);
    else if (grabSpot(e, x, y)) return;
    else if (avenueAt(x, y)) refuse(avenueStays(), true);
    else refuse(L("There is no point here that can move: grab a junction, corner or end of a path you laid yourself.", "Hier ligt geen punt dat mee kan: pak een kruising, hoek of eind van een pad dat je zelf hebt gelegd."));
    return;
  }
  // a queue pen: a click puts one down, a drag draws its size (see pointerup)
  if (game.tool === "zigzag") { game.drag = { pen: true, start: [x, y], x, y }; stage.setPointerCapture(e.pointerId); return; }
  if (TOOLS[game.tool].kind !== "path") { clickTool(x, y); return; }
  const a = dragPoint(x, y);
  game.drag = { a, from: a, b: a, to: a, start: [x, y], trail: [], hold: a.node || a.edge || a.access };
  stage.setPointerCapture(e.pointerId);
});

stage.addEventListener("pointermove", e => {
  if (game.mode !== "build") return;
  if (game.pan) cameraDrag(game.pan, e);
  if (game.pan && byFinger()) return;   // a finger that moves the map points at nothing
  // the right button during a drag: never mind
  if (game.drag && e.button === 2 && e.buttons & 2) { game.drag = null; return; }
  game.pointer = [e.clientX, e.clientY];
  pointTo(e.clientX, e.clientY);
});
const penPulled = d => d.pulled || dist(d.x, d.y, ...d.start) >= 1.5;
// The pointer at a page point: what it hovers, and where a drag goes. Also when the view moves under a still pointer.
function pointTo(sx, sy) {
  const [x, y] = toW(sx, sy);
  game.hover = [x, y];
  const d = game.drag;
  if (d && (d.node || d.obj || d.spot)) { d.x = x - d.grab[0]; d.y = y - d.grab[1]; }
  else if (d && d.box) d.s1 = [sx, sy];
  else if (d && d.pen) { d.x = x; d.y = y; if (penPulled(d)) { d.pulled = true; game.pick = null; } }
  else if (d) {
    if (dist(x, y, d.start[0], d.start[1]) >= 1.5) game.sel = null;   // a path is being drawn: the card of another one goes
    dragTo(d, x, y);
    // a tick when the end clicks onto something
    const hold = d.b.node || d.b.edge || d.b.access;
    if (hold && hold !== d.hold) sound.play("tick");
    d.hold = hold;
    if (!d.lead && dist(x, y, d.start[0], d.start[1]) > Math.max(5, slack())) d.lead = [x, y];
    // the trail the path will follow; coming back over it takes the loop out again
    const back = d.trail.findIndex(p => dist(p[0], p[1], x, y) < slack());
    if (back >= 0 && back < d.trail.length - 3) d.trail.length = back + 1;
    const last = d.trail[d.trail.length - 1] || d.start;
    if (dist(last[0], last[1], x, y) > 1) d.trail.push([x, y]);
  }
}

stage.addEventListener("pointerup", e => {
  if (game.mode !== "build") return;
  const pan = game.pan;
  if (pan) {
    game.pan = null;
    if (!pan.moved && pan.button === 2) eraseAt(...worldAt(e));
    if (!pan.moved && pan.button === 0) { if (game.inspect) inspectAt(...tapAt(...worldAt(e))); else tapTool(...worldAt(e)); }
    return;
  }
  const d = game.drag;
  if (!d) return;
  game.drag = null;
  const [x, y] = worldAt(e);
  if (d.box) {
    d.s1 = [e.clientX, e.clientY];
    if (Math.hypot(d.s1[0] - d.s0[0], d.s1[1] - d.s0[1]) < 6) eraseAt(...d.start); else applyBox(d);
    return;
  }
  if (d.pen) {
    d.x = x; d.y = y;
    if (penPulled(d)) placePen(penDrawn(d)); else clickTool(...d.start);
    return;
  }
  if (d.obj) {
    d.x = x - d.grab[0]; d.y = y - d.grab[1];
    // a click on it, not a move: what the tool in hand does with a click (Move keeps its card open)
    if (dist(x, y, d.start[0], d.start[1]) < 0.5 && !turnedInHand(d)) { if (game.tool === "move") pickObject(d.obj); else clickTool(x, y); return; }
    const plan = objectMovePlan(d);
    if (plan.ok) { applyObjectMove(d, plan); pickObject(d.obj); } else refuse(plan.reason);
    return;
  }
  if (d.spot) { d.x = x - d.grab[0]; d.y = y - d.grab[1]; dropSpot(d); return; }
  if (d.node) {
    d.x = x - d.grab[0]; d.y = y - d.grab[1];
    if (dist(d.x, d.y, d.node.x, d.node.y) < 0.5) return;   // a click on a point moves nothing
    const plan = movePlan(d);
    if (plan.ok) edit(() => applyMove(game.net, plan)); else refuse(plan.reason);
    return;
  }
  if (dist(x, y, d.start[0], d.start[1]) < (byFinger() ? Math.max(1.5, 10 / scaleAt(x, y)) : 1.5)) { if (byFinger()) tapTool(x, y); else clickTool(x, y); return; }
  dragTo(d, x, y);
  const p = currentPlan(d);
  if (p.ok) edit(() => commitPath(game.net, game.terrain, d.a, d.b, p, game.tool));
  else if (p.reason) refuse(p.reason);
});

// off the site the pointer acts on nothing there
stage.addEventListener("pointerleave", () => { game.hover = game.pointer = null; });
stage.addEventListener("contextmenu", e => e.preventDefault());
stage.addEventListener("wheel", e => {
  e.preventDefault();
  if (!view3d.api) return;
  const pad = fromTrackpad(e), x = e.clientX, y = e.clientY;
  if (!pad) zoomView(-e.deltaY * (e.deltaMode ? 33 : 1) * 0.0016, x, y);
  else if (e.ctrlKey) zoomView(-e.deltaY * 0.01, x, y);
  else { stopMotion(); takeCamera(); rig().drag(x, y, x - e.deltaX, y - e.deltaY); }
}, { passive: false });

$("undo").onclick = () => undoRedo(game.undo, game.redo);
$("hintb").onclick = () => showHint(false);
$("hmore").onclick = () => showHint(true);
$("hclose").onclick = () => { $("hint").hidden = true; };
$("redo").onclick = () => undoRedo(game.redo, game.undo);
// Clear the whole terrain in one step, which undo brings back.
$("clear").onclick = () => {
  if (game.mode !== "build") return;
  edit(() => { game.net = newNetwork(game.terrain.unplaced || game.terrain); });
  toast(L("Everything is removed. Undo brings it back.", "Alles is weggehaald. Ongedaan maken zet het terug."), true);
};

// Crowd scale controls and medal breakdown popover while building.
function toggleMedals() {
  if (game.terrain?.custom || game.mode !== "build") return;
  $("levels").hidden = !$("levels").hidden;
}
$("budget").onclick = toggleMedals;
$("cscale").onclick = toggleMedals;
$("cdown").onclick = () => {
  const scales = crowdScalesFor(game.terrain), i = scales.indexOf(game.crowdScale);
  if (i > 0) { sound.play("tick"); setCrowdScale(scales[i - 1]); }
};
$("cup").onclick = () => {
  const scales = crowdScalesFor(game.terrain), i = scales.indexOf(game.crowdScale);
  if (i >= 0 && i < scales.length - 1) { sound.play("tick"); setCrowdScale(scales[i + 1]); }
};
addEventListener("pointerdown", e => { if (!e.target.closest("#levels, #budget, #crowd")) $("levels").hidden = true; }, true);
$("levels").onclick = e => {
  const b = e.target.closest("button[data-sc]");
  if (!b) return;
  sound.play("tick");
  setCrowdScale(+b.dataset.sc);
};

// A preview belongs to one design and one hovered edge. Moving along the
// same path only redraws the arrows; it never runs the route search again.
let signCache;
function suggestedSign(edge) {
  if (signCache?.edge !== edge || signCache.gen !== game.gen)
    signCache = { edge, gen: game.gen, ...signEffect(game.terrain, game.net, edge) };
  return signCache;
}

function signCaption(hit) {
  if (hit.edge.kind === "ferry") return L("Put the sign on a path to the landing.");
  if (hit.edge.sign) return L("Remove sign");
  const { turns, covered } = suggestedSign(hit.edge);
  if (!turns.length) return covered.length ? L("Already signed · no extra pull") : L("No changed turn on planned routes");
  const names = [...new Set(turns.map(t => t.dest))].map(id => game.net.nodes.get(id).place?.name || L("facility"));
  const shown = names.length > 1 && names[0].length + names[1].length <= 40 ? 2 : 1;
  return L(`Sign → ${names.slice(0, shown).join(" · ")}${names.length > shown ? " +" + (names.length - shown) : ""}`)
    + (covered.some(id => !turns.some(t => t.dest === id)) ? L(" · another route already signed") : "");
}

function drawSignEffect(edge) {
  if (edge.sign || edge.kind === "ferry") return;
  for (const { node, toward } of suggestedSign(edge).turns) {
    const dx = toward.x - node.x, dy = toward.y - node.y, length = Math.hypot(dx, dy) || 1;
    const r = Math.max(8 / scaleAt(node.x, node.y), 2.5), arrow = Math.min(length, 2 * r);
    fine(markRound, AMBER, "", node.x, node.y, r);
    markArrowHead(node.x + dx / length * arrow, node.y + dy / length * arrow, dx / length, dy / length, 11, AMBER);
  }
}

// A dashed return path is an estimate, never an extra wave in the simulation.
// Sample the shortest open way home; a real visitor may follow a different exit.
let homeCache;
function drawAutomaticDepartures() {
  const plan = game.terrain.homePlan;
  if (!plan?.length || game.drag || (!game.inspect && game.tool === "sign") || game.sel || routeView.flow || routeView.hoverFlow) return;
  if (homeCache?.plan !== plan || homeCache.gen !== game.gen) {
    const paths = plan.map(f => {
      const points = previewLeg(f.from, departureGates(game.terrain, f.from));
      if (points.length === 2) points.splice(1, 0, points[0].map((x, i) => (x + points[1][i]) / 2));
      return { f, points };
    });
    homeCache = { plan, gen: game.gen, paths };
  }
  const phase = routeView.hoverPhase || routeView.phase;
  for (const { f, points } of homeCache.paths) {
    if (routeView.place && routeView.place !== f.from || phase && (f.at < phase.t0 || f.at > phase.t1)) continue;
    if (points.length > 1) drawFlowArc(points, "#8fd3ff", 1.8, true, L(`Home · ${clockText(f.at)}`), 0.78);
  }
}

// Do not surprise someone who is trying to select a path with another width in hand.
function drawWidthChange(hit, edges, kind) {
  const edge = hit.edge, w = KINDS[edge.kind].w, next = KINDS[kind].w;
  if (edge.kind === kind || !sameSort(edge.kind, kind) || edges.some(e => e.id === game.sel)) return;
  const at = toS(hit.x, hit.y, isBridge(edge.kind) ? 2.65 : 0.08);
  if (removesDivider(edge, kind)) {
    drawTag(L("Click: keep divider", "Klik: behoud scheiding"), at, true);
    return;
  }
  const net = game.net, bad = kindBlock(net, edges, kind);
  const delta = edges.reduce((sum, e) => sum + edgeLength(net, e) * (pathPrice(e, kind) - pathPrice(e)), 0);
  const reason = bad?.reason || (delta > 0 && networkCost(net) + delta > budgetOf() && tooDear(delta));
  const change = kind === "stairs" ? L("Add steps") : edge.kind === "stairs" ? L("Use ramps") : `${w} → ${next} m`;
  const title = `<b class="k">${L("Click", "Klik")}: ${change}</b>`;
  drawCard(title + `<p class="why">${reason ? buildText(reason) : money(billDelta(delta))}</p>`
    + `<p class="note">${L("Inspect (I) to select without edits.", "Inspecteren (I) om alleen te kijken.")}</p>`, at, !reason);
}

// What the hovered tool would act on.
function drawHover() {
  const [x, y] = game.hover, tool = game.tool, kind = TOOLS[tool].kind;
  if (game.inspect) {
    const hit = edgeAt(game.net, x, y);
    if (hit) drawEdgeHighlight(game.net, runOf(game.net, hit.edge).map(o => o.e), TINT["#fff"]);
    return;
  }
  if (kind === "facility") { const p = placeAt(x, y); if (p) fine(markRound, AMBER, "", p.x, p.y, 4); return; }
  if (kind === "node") { const n = junctionAt(x, y); if (n) fine(markRound, AMBER, "", n.x, n.y, PLAZAS[TOOLS[tool].size].r); return; }
  if (kind === "move") { const n = movableAt(x, y); if (n) fine(markRound, AMBER, "", n.x, n.y, Math.max(8 / scaleAt(n.x, n.y), 2.5)); else for (const r of [spotAt(x, y)].filter(Boolean).flatMap(p => [p.stage, p.field, p.area])) if (r) fine(markBox, AMBER, "", r); return; }
  if (kind === "post") {   // the tent, and the paths its first-aiders reach in time
    markBands(aidReach(game.net, x, y).map(([x0, y0, x1, y1]) => [[x0, y0], [x1, y1]]), Math.max(3 / view.S, 2), "rgba(240,180,76,.6)");
    fine(markBox, AMBER, "5 4", { x0: x - 2.5, y0: y - 2, x1: x + 2.5, y1: y + 2 });
    return;
  }
  if (kind === "pen") {
    if (!penOver(game.net, x, y)) drawPenGhost(penClick(x, y), [x, y]);
    return;
  }
  if (tool === "screen") {
    if (toiletAt(x, y)?.kind === "screen") return;   // a click opens its card
    const probe = screenProbe(x, y), row = (label, value) => `<div><span>${label}</span><b>${value}</b></div>`, shows = screenStage(game.terrain, probe);
    drawScreenGhost(probe, !probe.reason);
    drawCard(`<b class="k">${TOOLS.screen.name}</b>` + (probe.reason ? `<p class="why">${buildText(probe.reason)}</p>`
      : (shows ? row(L("Shows"), buildText(shows.name) + screenTime()) : "") + row(L("Room for"), heads(fieldRoom(probe))) + row(L("Cost"), `€ ${fmt(PRICES.screen)}`)), toS(x, y), !probe.reason, toS((probe.field.x0 + probe.field.x1) / 2, (probe.field.y0 + probe.field.y1) / 2));
    return;
  }
  if (kind === "ground") {
    // the footprint, crossed out where it cannot stand
    const probe = toiletProbe(x, y), a = probe.area, bad = toiletBlock(probe);
    fine(markBox, bad ? RED : AMBER, "5 4", a);
    if (bad) fine(markSegments, RED, "", [[[a.x0, a.y0], [a.x1, a.y1]], [[a.x1, a.y0], [a.x0, a.y1]]]);
    return;
  }
  const hit = edgeAt(game.net, x, y), run = hit && runOf(game.net, hit.edge).map(o => o.e);
  if (hit && (tool === "oneway" || tool === "divider")) drawTraffic(hit, tool);
  if (hit && kind === "path" && !objectAt(x, y)) drawWidthChange(hit, run, tool);
  if (hit && tool === "sign") drawSignEffect(hit.edge);
  if (hit && !run.some(e => e.id === game.sel)) drawEdgeHighlight(game.net, run, TINT[tool === "erase" ? RED : "#fff"]);
  // where a path would start, when that is on something
  const s = kind === "path" && snapPoint(game.net, x, y, snapReach(x, y));
  if (s && (s.node || s.edge || s.access)) drawSnap(s);
}

// The keys that act now, bottom left over the map: they change with the tool in hand and with what is going on.
let keysHtml = "";
function keyStrip() {
  const d = game.drag, kind = TOOLS[game.tool].kind, key = (keys, text) => `<span>${keys.map(k => `<kbd>${k}</kbd>`).join("")}${text}</span>`;
  const shapes = straightOnly() ? "" : key(Object.values(SHAPES).map(s => s[2]), L("Shape", "Vorm")), click = L("Click", "Klik"), drag = L("Drag", "Sleep");
  const cancel = key(["Esc"], L("Cancel", "Annuleer")) + key([L("Right-click", "Rechtsklik")], L("Cancel", "Annuleer"));
  const turn = key(["R"], L("Turn"));
  if (d) return (d.spot || d.obj?.kind === "screen" ? turn : "") + cancel + (d.node || d.obj || d.box || d.pen || d.spot ? "" : shapes);
  if (kind === "move" && !game.inspect && game.hover && spotAt(...game.hover)) return key([drag], L("Move it")) + turn;
  if (game.sel) return key(["Del"], L("Remove", "Weg")) + key(["Esc"], L("Close", "Sluit")) + (game.undo.length ? key(["Ctrl", "Z"], L("Undo", "Ongedaan")) : "");
  if (game.pick) return (isFacility(game.pick) ? key([drag], L("Move it")) : "") + (game.pick.kind === "screen" ? turn : "") + key(["Del"], L("Remove", "Weg")) + key(["Esc"], L("Close", "Sluit")) + (game.undo.length ? key(["Ctrl", "Z"], L("Undo", "Ongedaan")) : "");
  if (game.inspect) return key([click], L("Inspect a path or place", "Bekijk een pad of plek")) + key([drag], L("Move the map")) + key(["I"], L("Back to tools", "Terug naar bouwen")) + key(["H"], L("Hint"));
  if (game.tool === "sign" && game.hover) {
    const hit = edgeAt(game.net, ...game.hover);
    if (hit) return key([click], signCaption(hit)) + key(["Esc"], L("Cancel"));
  }
  return (kind === "pen" ? key([drag], L("Draw a pen beside a path")) + key([click], L("Usual size, or a pen to change it")) : kind === "path" ? key([drag], L("Draw", "Teken")) + key([click], L("a path to change it", "op een pad om het aan te passen")) + shapes
    : kind === "move" ? key([drag], L("a point or facility")) : kind === "erase" ? key([click], L("Remove", "Weg")) + key([drag], L("Remove an area")) : key([click], L("Place", "Plaats")) + (game.tool === "screen" ? turn : ""))
    + (kind === "erase" ? "" : key([L("Right-click", "Rechtsklik")], L("Remove", "Weg")))
    + (game.undo.length ? key(["Ctrl", "Z"], L("Undo", "Ongedaan")) : "")
    + ((game.terrain.hints || []).length ? key(["H"], "Hint") : "")
    + key([L("Right-drag")], L("Move the map")) + key([L("Wheel-drag"), "Q", "E"], L("Turn view", "Draai beeld")) + key(["?"], L("How to play", "Zo speel je"));
}

// What the tools show while building (marks.js), over the site.
function drawBuild(now) {
  drawPreviousPaths();
  drawAutomaticDepartures();
  if (game.inspect || TOOLS[game.tool].kind === "path") drawAnchors(game.net, game.terrain);
  drawLoose(game.net);
  drawLooseFacilities();
  if (!game.inspect && game.tool === "zigzag") drawPens();
  // on a square of the selected path the pointer picks up that end, so nothing else lights up under it
  if (!drawSelected() && !game.drag && game.hover) drawHover();
  const d = game.drag, plan = d && (d.box ? boxPlan(d) : d.pen ? penPulled(d) ? penDrawn(d) : penClick(d.x, d.y) : d.obj ? objectMovePlan(d) : d.spot ? spotPlan(d) : d.node ? movePlan(d) : currentPlan(d));
  if (d && d.box) drawBox(d, plan);
  else if (d && d.pen) drawPenGhost(plan, [d.x, d.y]);
  else if (d && d.obj) drawObjectMove(d, plan);
  else if (d && d.spot) drawSpot(d, plan);
  else if (d && d.node) drawMove(game.net, plan);
  else if (d) { drawGhost(d.a, d.b, game.tool, plan); if (d.turn) drawTurn(d.a, ...d.turn); }
  // A valid preview supersedes the last rejection, not confirmations or the current warning.
  if (marked.tag?.ok && !$("toast").hidden && $("toast").hasAttribute("data-refusal")) $("toast").hidden = true;
  // what it would cost shows in the top bar: when it can be built, and when only the money stands in the way
  showPending(!plan ? offered() : d.box || plan.ok || plan.left < 0 ? plan.cost : 0);
  const keys = keyStrip();
  if (keys !== keysHtml) $("keys").innerHTML = keysHtml = keys;
  const at = hintSpot();
  if (at) drawHintRing(at);
  drawRoutePreview();
  if (game.gap && now < game.gap.until) game.gap.at.forEach(drawHintRing);
  if (game.failMark) drawFailMark(game.failMark);
}
