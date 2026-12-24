"use strict";

// Building beyond laying paths: a card for a facility, plaza or metering gate the player clicks, to change it in
// place; picking up a toilet block, shelter tent or first-aid post and setting it down elsewhere; and clearing an
// area with one drag of the Remove tool. Every change goes through edit (ui-build.js), so one undo takes it back whole.
// game.pick is what the card is about: { kind (toilet, shelter, stall, screen, pen, ehbo, plaza, dose), id } with id the
// toilet's or the pen's id, the node's id, or the post itself.

// ---------- What is under the pointer ----------
function objectAt(x, y) {
  const net = game.net;
  const gate = [...net.nodes.values()].find(n => n.dose && dist(n.x, n.y, x, y) < 3);
  if (gate) return { kind: "dose", id: gate.id };
  const pen = penOver(net, x, y);
  if (pen) return { kind: "pen", id: pen.id };
  const t = toiletAt(x, y);
  if (t) return { kind: t.kind || "toilet", id: t.id };
  const post = net.posts.find(q => dist(q.x, q.y, x, y) < 3.5);
  if (post) return { kind: "ehbo", id: post };
  const plaza = [...net.nodes.values()].find(n => n.plaza && dist(n.x, n.y, x, y) < plazaR(n));
  if (plaza) return { kind: "plaza", id: plaza.id };
  return null;
}
const isFacility = o => o.kind !== "plaza" && o.kind !== "dose";
const penOf = o => game.net.pens.find(q => q.id === o.id);
const penMid = q => penAt(q, q.len / 2, q.rows * PEN_ROW / 2);
const toiletOf = o => game.net.toilets.find(t => t.id === o.id);
// The picked object, or null once it is gone (removed, or the design was undone or reloaded).
function picked() {
  const o = game.pick, net = game.net;
  if (!o) return null;
  const there = o.kind === "ehbo" ? net.posts.includes(o.id) : o.kind === "pen" ? !!penOf(o) : isFacility(o) ? !!toiletOf(o) : !!net.nodes.get(o.id)?.[o.kind === "dose" ? "dose" : "plaza"];
  if (!there) game.pick = null;
  return game.pick;
}
const objectWhere = o => o.kind === "ehbo" ? [o.id.x, o.id.y] : o.kind === "pen" ? penMid(penOf(o)) : [game.net.nodes.get(o.id).x, game.net.nodes.get(o.id).y];
function pickObject(o) { game.pick = o; game.sel = null; }

// ---------- Moving a facility ----------
// Why the object cannot be picked up, or null when it can.
function fixedReason(o) {
  if (o.kind === "plaza") return L("A plaza stays on its junction. Use the card to change its size.");
  if (o.kind === "dose") return L("A metering gate stays on its path. Remove it and place it again elsewhere.");
  if (o.kind === "ehbo" || o.kind === "pen") return null;
  const t = toiletOf(o);
  return t.given || edgesAt(game.net, t.id).some(e => e.given) ? L("This belongs to the event: it stays.", "Dit hoort bij het evenement: het blijft staan.") : null;
}
// What setting the object down at (x, y) would do: { ok, reason, cost, move (planMove for the paths that end at it),
// area (its footprint there) }. Tried on copies of the design: one without it, for the room it needs, and one with
// it at its new spot, for the paths that stretch along.
const movePlans = { key: "", plan: null };
function objectMovePlan(d) {
  const key = [game.gen, d.x.toFixed(2), d.y.toFixed(2), d.turn].join();
  if (movePlans.key === key) return movePlans.plan;
  const net = game.net, o = d.obj, x = d.x, y = d.y;
  let plan;
  if (o.kind === "ehbo") {
    const area = { x0: x - 2.5, y0: y - 2, x1: x + 2.5, y1: y + 2 };
    const reason = blockedBy(game.terrain, net, x, y, 2.5, false) ? L("There is no room for a first-aid post here: pick an open spot.", "Hier is geen plek voor een EHBO-post: kies een open plek.")
      : edgeAt(net, x, y, 2.5) ? L("There is a path there: put the first-aid post beside it.", "Daar ligt een pad: zet de EHBO-post ernaast.")
      : !edgeAt(net, x, y, POST_LINK) ? L("A first-aid post must stand by a path or emergency route: put it right beside one.", "Een EHBO-post moet aan een pad of noodroute staan: zet hem er vlak naast.")
      : net.posts.some(q => q !== o.id && dist(q.x, q.y, x, y) < 6) ? L("Another first-aid post stands there.") : null;
    const copy = { ...net, posts: net.posts.map(q => q === o.id ? { x, y } : q) };
    plan = { ok: !reason, reason, cost: 0, move: null, area, loose: !reason && looseFacilities(game.terrain, copy).some(f => f.kind === "ehbo" && f.at[0] === x && f.at[1] === y) };
  } else if (o.kind === "pen") plan = penPlan(penHere(game.terrain, net, x, y, penOf(o)), penOf(o));
  else if (o.kind === "screen") plan = screenMovePlan(o, x, y, d.turn);
  else {
    const json = saveNetwork(net), t = toiletOf(o);
    const without = loadNetwork(game.terrain, json);
    removeToilet(without, t.id);
    const probe = toiletPlace({ ...t, x, y });
    let reason = toiletBlock(probe, without);
    const after = loadNetwork(game.terrain, json), node = after.nodes.get(t.id);
    node.place = toiletPlace({ ...t, x, y });
    const move = planMove(after, game.terrain, node, x, y);
    reason = reason || move.reason;
    if (!reason && move.cost > 0 && networkCost(net) + move.cost > budgetOf()) reason = tooDear(move.cost);
    // whether routes can still use it there: the paths that end at it go along
    let loose = null;
    if (!reason) { const t2 = after.toilets.find(b => b.id === t.id); t2.x = x; t2.y = y; applyMove(after, move); loose = looseFacilities(game.terrain, after).some(f => f.id === t.id); }
    plan = { ok: !reason, reason, cost: move.cost, move, area: probe.area, loose };
  }
  movePlans.key = key; movePlans.plan = plan;
  return plan;
}
// A big screen set down at (x, y), turned so many quarters: the paths to its dot and to the edge of its field go along,
// and one that no longer fits goes (movePlace). As objectMovePlan, with place (it at its new spot), net (the design with
// it there) and lost (how many paths go).
function screenMovePlan(o, x, y, turn) {
  const net = game.net, t = toiletOf(o), to = movePlace(game.terrain, net, t.id, x, y, turn), cost = to.net ? networkCost(to.net) - networkCost(net) : 0;
  const reason = to.reason || (cost > 0 && networkCost(net) + cost > budgetOf() ? tooDear(cost) : null);
  return { ok: !reason, reason, cost, turn, place: toiletPlace({ ...t, x, y, turn }), net: to.net, lost: to.lost, loose: !reason && looseFacilities(game.terrain, to.net).some(f => f.id === t.id) };
}
const turnedInHand = d => d.obj.kind === "screen" && d.turn !== (toiletOf(d.obj).turn || 0);
const lostText = n => L(`${n} ${n === 1 ? "path no longer fits and goes" : "paths no longer fit and go"}`);
// The next quarter turn on its own spot that fits, as a move plan, or null.
function turnPlan(o) {
  const t = toiletOf(o);
  if (t.given) return null;
  for (let k = 1; k < 4; k++) { const plan = screenMovePlan(o, t.x, t.y, ((t.turn || 0) + k) % 4); if (plan.ok) return plan; }
  return null;
}
function turnScreen(o) {
  const plan = turnPlan(o);
  if (!plan) { refuse(L("There is no room to turn it here. Move it to a more open spot.")); return; }
  edit(() => { game.net = plan.net; });
  if (plan.lost) toast(L(`Turned. ${lostText(plan.lost)}. Ctrl+Z brings it back.`), true);
}
// A big screen where it would stand: its field, the wall as high as it gets, and its white dot.
function drawScreenGhost(place, ok) {
  const color = ok ? AMBER : RED, { field: f, stage: s } = place, wide = s.x1 - s.x0 > s.y1 - s.y0, mx = (s.x0 + s.x1) / 2, my = (s.y0 + s.y1) / 2;
  markBox(f, ink(EDGE, 3.4)); markBox(f, ink(color, 1.4, "5 4", TINT[color]));
  fine(markBox, color, "", s);
  const ends = wide ? [[s.x0, my], [s.x1, my]] : [[mx, s.y0], [mx, s.y1]];
  const wall = [toS(...ends[0], 1.8), toS(...ends[1], 1.8), toS(...ends[1], 8.6), toS(...ends[0], 8.6)];
  if (wall.every(Boolean)) marked.out.push(`<path d="M${wall.map(onPage).join("L")}Z" stroke-linejoin="round" ${ink(color, 1.4, "", "rgba(12,17,16,.55)")}/>`);
  if (!ok) fine(markSegments, RED, "", [[[f.x0, f.y0], [f.x1, f.y1]], [[f.x1, f.y0], [f.x0, f.y1]]]);
  markCircle(place.x, place.y, 4.5, ink(color, 2, "", "#fff"));
}
function applyObjectMove(d, plan) {
  const o = d.obj;
  if (o.kind === "screen") { edit(() => { game.net = plan.net; }); return; }
  if (o.kind === "ehbo") { edit(() => { o.id.x = d.x; o.id.y = d.y; }); return; }
  if (o.kind === "pen") { edit(() => { const { x, y, ux, uy, side, place } = plan.pen; Object.assign(penOf(o), { x, y, ux, uy, side, place }); }); return; }
  edit(() => {
    const t = toiletOf(o);
    t.x = d.x; t.y = d.y;
    applyMove(game.net, plan.move);
    game.net.nodes.get(t.id).place = toiletPlace(t);
  });
}
// The object being carried: its footprint where it would stand, the paths that stretch along, and a tag.
function drawObjectMove(d, plan) {
  if (d.obj.kind === "pen") { drawPenGhost(plan, [d.x, d.y]); return; }
  const color = plan.ok ? AMBER : RED, a = plan.area;
  if (plan.place) {
    drawScreenGhost(plan.place, plan.ok);
    for (const e of plan.net ? accessNodes(plan.net, d.obj.id).flatMap(id => edgesAt(plan.net, id)) : []) {
      const ends = edgeEnds(plan.net, e).map(n => [n.x, n.y]);
      markBands([ends], KINDS[e.kind].w, TINT[color]);
      fine(markLine, color, "7 6", ends);
    }
  }
  if (plan.move) for (const e of game.net.edges.values()) {
    if (!plan.move.at.has(e.a) && !plan.move.at.has(e.b)) continue;
    const where = id => plan.move.at.get(id) || [game.net.nodes.get(id).x, game.net.nodes.get(id).y];
    markBands([[where(e.a), where(e.b)]], KINDS[e.kind].w, TINT[color]);
    fine(markLine, color, "7 6", [where(e.a), where(e.b)]);
  }
  if (a) {
    fine(markBox, color, "5 4", a);
    if (!plan.ok) fine(markSegments, RED, "", [[[a.x0, a.y0], [a.x1, a.y1]], [[a.x1, a.y0], [a.x0, a.y1]]]);
    markCircle(d.x, d.y, 4.5, ink(color, 2, "", "#0c1110"));
  }
  const text = plan.reason || (Math.abs(plan.cost) < 1 ? L("Move here", "Hierheen") : `${plan.cost > 0 ? "+" : "−"} € ${fmt(Math.abs(plan.cost))}`) + (plan.lost ? " · " + lostText(plan.lost) : plan.loose ? L(" · not connected there") : L(" · connected"));
  drawTag(text, toS(d.x, d.y), plan.ok);
}

// A press on the site: with Move, or on the picked object with any tool, a facility is picked up. Returns whether
// it was.
function grabObject(e, x, y) {
  const o = objectAt(x, y), mine = o && picked() && game.pick.id === o.id;
  if (!o || !isFacility(o) || (game.tool !== "move" && !mine)) return false;
  const why = fixedReason(o);
  if (why) { if (game.tool === "move") { refuse(why); return true; } return false; }
  const [ox, oy] = objectWhere(o);
  game.drag = { obj: o, x: ox, y: oy, grab: [x - ox, y - oy], start: [x, y], ...(o.kind === "screen" && { turn: toiletOf(o).turn || 0 }) };
  stage.setPointerCapture(e.pointerId);
  return true;
}

// ---------- Placing a place of the event ----------
// Some sites leave it to the player where the stage or a food court stands (movable in terrains.js). With Move it is
// dragged there by anything it covers, and R turns it a quarter, in the hand or where it stands. game.drag then holds
// { spot: its id, x, y, turn (where its point goes), grab (from its point to the pointer) }.
const spotAt = (x, y) => game.terrain.places.find(p => p.movable && placeBoxes(p).some(r => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1));
const spotTurn = id => game.net.spots[id]?.turn || 0;
function grabSpot(e, x, y) {
  const p = game.tool === "move" && spotAt(x, y);
  if (!p) return false;
  game.drag = { spot: p.id, x: p.x, y: p.y, turn: spotTurn(p.id), grab: [x - p.x, y - p.y], start: [x, y] };
  stage.setPointerCapture(e.pointerId);
  return true;
}
const spotPlans = { key: "", plan: null };
function spotPlan(d) {
  const x = half(d.x), y = half(d.y), key = [game.gen, d.spot, x, y, d.turn].join();
  if (spotPlans.key === key) return spotPlans.plan;
  const old = placeById(game.terrain, d.spot), place = movedPlace(old, turned(old, { x, y, turn: (d.turn - spotTurn(d.spot) + 4) % 4 }));
  const still = x === old.x && y === old.y && d.turn === spotTurn(d.spot), move = still ? { net: game.net, lost: 0 } : movePlace(game.terrain, game.net, d.spot, x, y, d.turn);
  const cost = move.net ? networkCost(move.net) - networkCost(game.net) : 0, dear = cost > 0 && networkCost(game.net) + cost > budgetOf();
  spotPlans.key = key;
  return spotPlans.plan = { ok: !move.reason && !dear, reason: move.reason || (dear ? tooDear(cost) : null), cost, still, lost: move.lost, net: move.net, place };
}
function dropSpot(d) {
  const plan = spotPlan(d), name = placeById(game.terrain, d.spot).name;
  if (!plan.ok) { refuse(plan.reason); return; }
  if (plan.still) return;
  edit(() => { game.net = plan.net; });
  if (plan.lost) toast(L(`${plan.lost === 1 ? "One path" : plan.lost + " paths"} to ${name} did not fit there and went. Lay a new one.`));
}
// R: the place in the hand turns about the pointer; one under the pointer turns about its own middle, at once.
function turnSpot() {
  const d = game.drag, step = ([x, y]) => [-y, x];
  if (d?.spot) {
    const px = d.x + d.grab[0], py = d.y + d.grab[1];
    d.grab = step(d.grab); d.x = px - d.grab[0]; d.y = py - d.grab[1]; d.turn = (d.turn + 1) % 4;
    return true;
  }
  const p = !d && !game.inspect && game.tool === "move" && game.hover && spotAt(...game.hover);
  if (!p) return false;
  const boxes = [p.stage, p.field, p.area].filter(Boolean), mid = (a, b) => (Math.min(...boxes.map(r => r[a])) + Math.max(...boxes.map(r => r[b]))) / 2;
  const cx = mid("x0", "x1"), cy = mid("y0", "y1"), [dx, dy] = step([p.x - cx, p.y - cy]);
  dropSpot({ spot: p.id, x: cx + dx, y: cy + dy, turn: (spotTurn(p.id) + 1) % 4 });
  return true;
}
// The place in the hand: what it would cover, its white dot, and the paths that come along.
function drawSpot(d, plan) {
  const p = plan.place, color = plan.ok ? AMBER : RED;
  for (const r of [p.field, p.stage, p.area]) if (r) {
    markBox(r, ink(EDGE, 3.4)); markBox(r, ink(color, 1.4, r === p.stage ? "" : "5 4", TINT[color]));
  }
  if (plan.net && !plan.still) for (const e of plan.net.edges.values()) {
    const old = game.net.edges.get(e.id), [a, b] = edgeEnds(plan.net, e), at = id => game.net.nodes.get(id);
    if (old && old.a === e.a && old.b === e.b && at(e.a).x === a.x && at(e.a).y === a.y && at(e.b).x === b.x && at(e.b).y === b.y) continue;
    fine(markLine, color, "7 6", [[a.x, a.y], [b.x, b.y]]);
  }
  markCircle(p.x, p.y, 4.5, ink(color, 2, "", "#0c1110"));
  const paths = plan.lost && L(`${plan.lost === 1 ? "one path goes" : plan.lost + " paths go"}`), delta = billDelta(plan.cost);
  drawTag(plan.reason || [plan.still ? p.name : L("Put it here"), delta && money(delta), paths].filter(Boolean).join(" · "), toS(p.x, p.y), plan.ok);
}

// ---------- The card of a facility, plaza or metering gate ----------
// What a change would do to the bill, tried on a copy of the design (as pathCard does).
function pricedChange(change) {
  const copy = loadNetwork(game.terrain, saveNetwork(game.net));
  change(copy);
  return Math.round(networkCost(copy) - networkCost(game.net));
}
// The same object in a copy of the design.
const objectIn = (net, o) => o.kind === "pen" ? net.pens.find(q => q.id === o.id) : o.kind === "ehbo" ? net.posts.find(q => q.x === o.id.x && q.y === o.id.y) : o.kind === "dose" || o.kind === "plaza" ? net.nodes.get(o.id) : net.toilets.find(t => t.id === o.id);
const CHANGES = {
  remove: (net, o) => {
    if (o.kind === "ehbo") net.posts = net.posts.filter(q => q !== objectIn(net, o));
    else if (o.kind === "dose") removeDose(net, objectIn(net, o));
    else if (o.kind === "plaza") objectIn(net, o).plaza = false;
    else if (o.kind === "pen") net.pens = net.pens.filter(q => q.id !== o.id);
    else removeToilet(net, o.id);
  },
  flip: (net, o) => { const t = objectIn(net, o); t.flip = !t.flip; net.nodes.get(t.id).place = toiletPlace(t); },
  turn: (net, o) => { const n = objectIn(net, o); n.dose = { ...n.dose, dir: n.dose.dir.map(v => -v), turned: !n.dose.turned }; },
  // the next place whose queue the pen can hold
  place: (net, o) => { const q = objectIn(net, o), near = penChoices(game.terrain, net, q); q.place = near[(near.findIndex(p => p.id === q.place) + 1) % near.length].id; },
  cabin: (net, o) => { net.extra[o.id] = (net.extra[o.id] || 0) + 1; },
};
const money = c => c ? `${c > 0 ? "+" : "−"} € ${fmt(Math.abs(c))}` : "€ 0";
function objectCard(o) {
  const net = game.net, left = budgetOf() - networkCost(net);
  const act = (key, label, cost, extra = "") => `<button data-act="${key}" data-cost="${cost}"${cost > left ? ' class="dear"' : ""}${extra}>${label}<small>${money(cost)}</small></button>`;
  const off = (label, why) => `<button disabled>${label}<small>${why}</small></button>`;
  const acts = list => `<div class="acts" style="grid-template-columns:repeat(${list.length}, 1fr)">${list.join("")}</div>`;
  const remove = act("remove", L("Remove", "Weg"), pricedChange(copy => CHANGES.remove(copy, o)), ` title="${L("Remove it (Del)")}"`);
  const loose = looseNow().find(f => f.id === o.id);
  if (o.kind === "pen") {
    const q = penOf(o), place = net.nodes.get(q.place).place, mine = pensOf(net, q.place).map(p => p.q), nth = mine.indexOf(q), other = penChoices(game.terrain, net, q).filter(p => p.id !== q.place);
    const text = loose ? "" : mine.length > 1 ? L(`Pen ${nth + 1} of ${mine.length}. Together they hold ${heads(mine.reduce((s, p) => s + penSize(p), 0))} people.`) : L("The line goes on along the path when the pen is full.");
    const list = [`<span>${L("Move")}<small>${L("drag it")}</small></span>`];
    if (other.length) list.push(act("place", L("Other queue"), 0, ` title="${L("Let it hold the queue of another place near it")}"`));
    return `<div class="head"><b>${L(`Queue pen · ${place.name}`)}</b><span>${L(`room for ${heads(penSize(q))} people`)}</span></div>` + (loose ? `<p class="state bad">${looseWhy(loose)}</p>` : `<p class="state">${text}</p>`) + acts([...list, remove]);
  }
  if (o.kind === "screen") {
    const place = net.nodes.get(o.id).place, shows = screenStage(game.terrain, place), turned = turnPlan(o);
    const text = loose ? `<p class="state bad">${looseWhy(loose)}</p>` : `<p class="state">${L(`Shows ${shows.name}. Part of its crowd watches here.`)}</p>`;
    return `<div class="head"><b>${LOOSE_NAMES.screen}</b><span>${L(`room for ${heads(fieldRoom(place))}`)}</span></div>${text}`
      + acts([turned ? act("quarter", L("Turn"), Math.round(turned.cost), ` title="${L("Turn it a quarter (R)")}"`) : off(L("Turn"), L("no room")), `<span>${L("Move")}<small>${L("drag it")}</small></span>`, remove]);
  }
  const state = !isFacility(o) ? "" : loose ? `<p class="state bad">${looseWhy(loose)}</p>`
    : `<p class="state">${o.kind === "ehbo" ? L("Stands by a path: medics can set off from here.") : o.kind === "stall" ? L("Connected: people on the way to a food court eat here when that is quicker.") : L("Connected: people can get there and back.")}</p>`;
  if (o.kind === "toilet" || o.kind === "shelter" || o.kind === "stall") {
    const t = toiletOf(o), place = net.nodes.get(t.id).place, svc = o.kind !== "shelter" && serviceOf(net, place), more = o.kind === "stall" ? L("Counters +") : L("Cabins +");
    const sub = svc ? `${svc.servers} ${o.kind === "stall" ? L("counters") : L("cabins")} · ${perHour(Math.floor(svc.servers * 60 / svc.time))}` : L(`room for ${heads(SHELTER_CAP)}`);
    // turned round, it must not stand on anything, its own paths included
    const flipped = toiletPlace({ ...t, flip: !t.flip }), blocked = (() => { const c = loadNetwork(game.terrain, saveNetwork(net)); c.toilets = c.toilets.filter(b => b.id !== t.id); return toiletBlock(flipped, c); })();
    const list = [blocked ? off(L("Turn round"), L("no room")) : act("flip", L("Turn round"), 0),
      t.given ? `<span>${L("Move")}<small>${L("fixed")}</small></span>` : `<span>${L("Move")}<small>${L("drag it")}</small></span>`];
    if (svc && toolset().available.includes("counter")) list.push((net.extra[t.id] || 0) >= MAX_EXTRA ? off(more, L("full")) : act("cabin", more, pricedChange(copy => CHANGES.cabin(copy, o))));
    list.push(t.given ? off(L("Remove", "Weg"), L("fixed")) : remove);
    return `<div class="head"><b>${LOOSE_NAMES[o.kind]}</b><span>${sub}</span></div>${state}${acts(list)}`;
  }
  if (o.kind === "ehbo") return `<div class="head"><b>${LOOSE_NAMES.ehbo}</b><span>${L("two medics")}</span></div>${state}${acts([`<span>${L("Move")}<small>${L("drag it")}</small></span>`, remove])}`;
  const n = net.nodes.get(o.id);
  if (o.kind === "plaza") {
    const sizes = [["small", "smallplaza", L("Small")], ["medium", "plaza", L("Medium")], ["large", "largeplaza", L("Large")]].filter(([, tool]) => toolset().available.includes(tool));
    const list = sizes.map(([size, , label]) => size === n.plaza ? `<button class="on" disabled>${label}<small>${L("active")}</small></button>`
      : !plazaFits(game.terrain, net, n, size) ? off(label, L("no room")) : act("size:" + size, label, pricedChange(copy => { copy.nodes.get(o.id).plaza = size; })));
    return `<div class="head"><b>${L("Plaza")}</b><span>${PLAZAS[n.plaza].r * 2} m · ${perHour(PLAZAS[n.plaza].cap)}</span></div>${acts([...list, remove])}`;
  }
  // a metering gate: the rate it lets through, and the side it holds
  const ahead = edgesAt(net, n.id).find(e => e !== doseArm(net, n)), far = ahead && net.nodes.get(ahead.a === n.id ? ahead.b : ahead.a);
  const to = far ? placeBeyond(far, n).name : "";
  const rates = DOSES.map(r => `<button data-act="rate:${r}" data-cost="0" class="${n.dose.rate === r ? "on" : ""}" aria-pressed="${n.dose.rate === r}">${fmt(r * PER_HOUR)}<small>${L("per hour")}</small></button>`).join("");
  return `<div class="head"><b>${L("Metering gate")}</b><span>${to ? L(`holds people walking to ${to}`) : ""}</span></div>`
    + `<div class="lanes"><div class="lhead"><span class="label">${L("Lets through at most")}</span></div><div class="lbtns" style="grid-template-columns:repeat(${DOSES.length}, minmax(0, 1fr))">${rates}</div></div>`
    + acts([act("turn", L("Turn round"), 0, ` title="${L("Hold the people walking the other way")}"`), remove]);
}
function objectAction(b) {
  const o = picked(), key = b.dataset.act;
  if (!o || !key) return;
  const n = o.kind === "dose" || o.kind === "plaza" ? game.net.nodes.get(o.id) : null;
  if (key.startsWith("rate:")) { const rate = DOSES.find(r => r === +key.slice(5)); if (rate !== n.dose.rate) edit(() => { n.dose.rate = rate; }); return; }
  if (key.startsWith("size:")) { const size = Object.keys(PLAZAS).find(s => s === key.slice(5)); edit(() => { n.plaza = size; }); return; }
  if (key === "quarter") turnScreen(o);
  else if (CHANGES[key]) edit(() => CHANGES[key](game.net, o));
}
// The picked object on the map: a dashed outline, and its card beside it.
function drawPicked() {
  const o = picked();
  if (!o) return false;
  const [x, y] = objectWhere(o), carried = game.drag && game.drag.obj;
  if (o.kind === "pen") {
    const q = penOf(o);
    fine(markShape, "#fff", "5 4", penCorners({ ...q, ...Object.fromEntries(["x", "y"].map((k, i) => [k, penAt(q, -0.8, -0.8)[i]])), len: q.len + 1.6, rows: q.rows + 1.6 / PEN_ROW }));
    if (!carried) drawPenLink(q, "#fff");
  } else if (o.kind === "plaza") fine(markRound, "#fff", "5 4", x, y, plazaR(game.net.nodes.get(o.id)) + 1);
  else if (o.kind === "dose") {
    const n = game.net.nodes.get(o.id);
    fine(markRound, "#fff", "5 4", x, y, Math.max(3, 10 / scaleAt(x, y)));
    markArrowHead(x + n.dose.dir[0] * 3, y + n.dose.dir[1] * 3, n.dose.dir[0], n.dose.dir[1], 11, AMBER);
  } else {
    const a = o.kind === "ehbo" ? { x0: x - 2.5, y0: y - 2, x1: x + 2.5, y1: y + 2 } : placeBounds(game.net.nodes.get(o.id).place);
    fine(markBox, "#fff", "5 4", { x0: a.x0 - 1.5, y0: a.y0 - 1.5, x1: a.x1 + 1.5, y1: a.y1 + 1.5 });
  }
  if (carried) { pcard.hidden = true; return true; }
  const key = ["o", game.gen, o.kind, o.kind === "ehbo" ? x + ":" + y : o.id, budgetOf()].join();
  if (key !== pcardShown.key) { pcard.innerHTML = objectCard(o); Object.assign(pcardShown, { key, w: pcard.offsetWidth, h: pcard.offsetHeight }); }
  pcard.hidden = false;
  const r = o.kind === "plaza" ? plazaR(game.net.nodes.get(o.id)) : o.kind === "dose" ? 3 : o.kind === "ehbo" ? 3 : 7;
  placeCardOver(o.kind === "pen" ? penCorners(penOf(o)) : o.kind === "screen" ? boxCorners(placeBounds(game.net.nodes.get(o.id).place)) : [[x - r, y - r], [x + r, y + r]], 10);
  return true;
}

// ---------- Clearing an area ----------
// A drag of the Remove tool marks a rectangle on the page: whatever the player built that lies wholly inside it
// goes. What belongs to the event stays.
function boxInside(d) {
  const l = Math.min(d.s0[0], d.s1[0]), r = Math.max(d.s0[0], d.s1[0]), t = Math.min(d.s0[1], d.s1[1]), b = Math.max(d.s0[1], d.s1[1]);
  return (x, y) => { const p = toS(x, y); return !!p && p[0] >= l && p[0] <= r && p[1] >= t && p[1] <= b; };
}
// A big screen is too big to go by its white dot alone: its whole field has to lie inside.
const blockInside = (net, t, inside) => inside(t.x, t.y) && (t.kind !== "screen" || boxCorners(placeBounds(net.nodes.get(t.id).place)).every(p => inside(...p)));
function clearBox(net, inside) {
  const at = id => { const n = net.nodes.get(id); return inside(n.x, n.y); };
  for (;;) {
    const e = [...net.edges.values()].find(e => !e.given && at(e.a) && at(e.b));
    if (!e) break;
    removeEdge(net, e.id);
  }
  net.pens = net.pens.filter(q => !penCorners(q).every(p => inside(...p)));
  for (const t of [...net.toilets]) if (!t.given && blockInside(net, t, inside)) removeToilet(net, t.id);
  net.posts = net.posts.filter(q => !inside(q.x, q.y));
  for (const n of net.nodes.values()) if (inside(n.x, n.y)) { if (n.plaza) n.plaza = false; if (n.dose) removeDose(net, n); }
}
const boxPlans = { key: "", plan: null };
function boxPlan(d) {
  const key = [game.gen, ...d.s0, ...d.s1, view.cx, view.cy, view.zoom, view.yaw].join();
  if (boxPlans.key === key) return boxPlans.plan;
  const net = game.net, inside = boxInside(d), at = id => { const n = net.nodes.get(id); return inside(n.x, n.y); };
  const edges = [...net.edges.values()].filter(e => !e.given && at(e.a) && at(e.b));
  const toilets = net.toilets.filter(t => !t.given && blockInside(net, t, inside)), posts = net.posts.filter(q => inside(q.x, q.y));
  const nodes = [...net.nodes.values()].filter(n => (n.plaza || n.dose) && inside(n.x, n.y));
  const runs = new Set(edges.map(e => e.curve || e.id)).size;
  const cost = pricedChange(copy => clearBox(copy, inside));
  const pens = net.pens.filter(q => penCorners(q).every(p => inside(...p)));
  const [blocks, tents, stalls, screens] = ["toilet", "shelter", "stall", "screen"].map(kind => toilets.filter(t => (t.kind || "toilet") === kind).length);
  const parts = [runs && L(`${runs} ${runs === 1 ? "path" : "paths"}`), blocks && L(`${blocks} toilet ${blocks === 1 ? "block" : "blocks"}`), tents && L(`${tents} ${tents === 1 ? "tent" : "tents"}`), stalls && L(`${stalls} food ${stalls === 1 ? "stall" : "stalls"}`), screens && L(`${screens} big ${screens === 1 ? "screen" : "screens"}`), pens.length && L(`${pens.length} queue ${pens.length === 1 ? "pen" : "pens"}`),
    posts.length && L(`${posts.length} first-aid ${posts.length === 1 ? "post" : "posts"}`), nodes.length && L(`${nodes.length} ${nodes.length === 1 ? "plaza or gate" : "plazas and gates"}`)].filter(Boolean);
  boxPlans.key = key;
  return boxPlans.plan = { edges, toilets, posts, nodes, pens, cost, inside, text: parts.length ? L(`Remove ${parts.join(", ")}`) + ` · ${money(cost)}` : L("Nothing you built lies wholly inside") };
}
function drawBox(d, plan) {
  const l = Math.min(d.s0[0], d.s1[0]), t = Math.min(d.s0[1], d.s1[1]), w = Math.abs(d.s1[0] - d.s0[0]), h = Math.abs(d.s1[1] - d.s0[1]);
  marked.out.push(`<rect x="${l}" y="${t}" width="${w}" height="${h}" ${ink(EDGE, 3.4)}/><rect x="${l}" y="${t}" width="${w}" height="${h}" ${ink(RED, 1.4, "6 4", "rgba(232,96,76,.08)")}/>`);
  if (plan.edges.length) markBands(plan.edges.map(e => edgeEnds(game.net, e).map(n => [n.x, n.y])), 4, TINT[RED]);
  for (const tb of plan.toilets) fine(markBox, RED, "", placeBounds(game.net.nodes.get(tb.id).place));
  for (const q of plan.pens) fine(markShape, RED, "", penCorners(q));
  for (const q of plan.posts) fine(markBox, RED, "", { x0: q.x - 2.5, y0: q.y - 2, x1: q.x + 2.5, y1: q.y + 2 });
  for (const n of plan.nodes) fine(markRound, RED, "", n.x, n.y, n.plaza ? plazaR(n) : 3);
  drawTag(plan.text, d.s1, true);
}
function applyBox(d) {
  const plan = boxPlan(d);
  if (!plan.edges.length && !plan.toilets.length && !plan.posts.length && !plan.nodes.length && !plan.pens.length) { toast(plan.text); return; }
  edit(() => clearBox(game.net, plan.inside));
  toast(L("Removed. Ctrl+Z brings it all back."));
}
