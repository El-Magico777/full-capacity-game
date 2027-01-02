"use strict";

// The result ticket: what went wrong where, the replay of a spot, attempts and records.

const nearestPlace = (x, y, net = game.net) => allPlaces(game.terrain, net).reduce((best, p) => dist(x, y, p.x, p.y) < dist(x, y, best.x, best.y) ? p : best);

// The place at the end of a path: walk the network away from the other end, shortest way first, until a place node turns up.
function placeBeyond(end, other, net = game.net) {
  const cost = new Map([[end.id, 0]]), done = new Set([other.id]);
  for (;;) {
    let u = null;
    for (const [id, c] of cost) if (!done.has(id) && (u === null || c < cost.get(u))) u = id;
    if (u === null) return nearestPlace(end.x, end.y, net);
    done.add(u);
    const n = net.nodes.get(u), p = n.place || (n.access && net.nodes.get(n.access).place);
    if (p) return p;
    for (const e of edgesAt(net, u)) {
      const v = e.a === u ? e.b : e.a, c = cost.get(u) + edgeLength(net, e);
      if (!done.has(v) && c < (cost.get(v) ?? Infinity)) cost.set(v, c);
    }
  }
}

// Where a spot is, as a short name for a list and as words for a sentence: at a place, on a bridge or plaza, on a
// crossing named by where its paths lead, on a path from a crossing named by where it leads, or on a path named by
// the places at its two ends.
function whereAt(x, y, net = game.net) {
  const near = nearestPlace(x, y, net), hit = edgeAt(net, x, y, 3);
  if (dist(x, y, near.x, near.y) < 8) return [near.name, L(`at ${near.name}`, `bij ${near.name}`)];
  if (hit?.edge.kind === "ferry") {
    const [a, b] = edgeEnds(net, hit.edge);
    if (Math.min(dist(x, y, a.x, a.y), dist(x, y, b.x, b.y)) > FERRY.pier + 1) return [KINDS.ferry.name, L("on the boat")];
    return x < (a.x + b.x) / 2 ? [L("West landing"), L("at the west landing")] : [L("East landing"), L("at the east landing")];
  }
  if (hit?.edge.kind === "stairs") return [KINDS.stairs.name, L("on the stair bridge")];
  if (hit && isBridge(hit.edge.kind)) return [L("Footbridge", "Loopbrug"), L("on the footbridge", "op de loopbrug")];
  if ([...net.nodes.values()].some(n => n.plaza && dist(x, y, n.x, n.y) < plazaR(n))) return [L("Plaza", "Plein"), L("on the plaza", "op het plein")];
  const cross = [...net.nodes.values()].find(n => dist(x, y, n.x, n.y) < 4 && edgesAt(net, n.id).length >= 3);
  if (cross) {
    const names = [...new Set(edgesAt(net, cross.id).map(e => placeBeyond(net.nodes.get(e.a === cross.id ? e.b : e.a), cross, net).name))];
    const all = names.length > 1 ? L(`${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`, `${names.slice(0, -1).join(", ")} en ${names[names.length - 1]}`) : names[0];
    return names.length > 1 ? [L(`Junction to ${all}`, `Kruising naar ${all}`), L(`at the junction to ${all}`, `op de kruising naar ${all}`)] : [L(`Junction by ${all}`, `Kruising bij ${all}`), L(`at the junction by ${all}`, `op de kruising bij ${all}`)];
  }
  if (!hit) return [L(`Near ${near.name}`, `Bij ${near.name}`), L(`near ${near.name}`, `in de buurt van ${near.name}`)];
  const [a, b] = edgeEnds(net, hit.edge), junction = n => !n.place && !n.access && edgesAt(net, n.id).length >= 3;
  if (junction(a) !== junction(b)) { const to = (junction(a) ? placeBeyond(b, a, net) : placeBeyond(a, b, net)).name; return [L(`Path to ${to}`, `Pad naar ${to}`), L(`on the path from the junction to ${to}`, `op het pad van de kruising naar ${to}`)]; }
  const p = placeBeyond(a, b, net), q = placeBeyond(b, a, net);
  return p.id === q.id ? [L(`Path by ${p.name}`, `Pad bij ${p.name}`), L(`on the path by ${p.name}`, `op het pad bij ${p.name}`)]
    : [L(`Path ${p.name} – ${q.name}`, `Pad ${p.name} – ${q.name}`), L(`on the path between ${p.name} and ${q.name}`, `op het pad tussen ${p.name} en ${q.name}`)];
}
const whereText = (x, y) => whereAt(x, y)[1];

// Whether the people on these routes had another way than over this path (and the rest of its run).
function otherWay(net, edge, routes) {
  const run = new Set(runOf(net, edge).map(o => o.e));
  return routes.some(r => {
    const f = game.ev.routes[r].flow, to = f.via || f.to;
    if (!game.ev.places.has(to) || !game.ev.places.has(f.from)) return false;
    const d = costToTargets(net, accessNodes(net, to), e => run.has(e) || e.kind === "service" ? Infinity : edgeLength(net, e));
    return accessNodes(net, f.from).some(n => d.has(n));
  });
}

function meteringAdvice(net, cause) {
  const gate = approachGate(net, cause);
  if (gate) {
    const rate = perHour(gate.rate);
    if (gate.reversed) {
      return L(`The gate on the approach is set to ${rate} in the opposite direction. Check its arrow before changing the rate.`,
        `Het doseerhek op de aanloop staat op ${rate} in de andere richting. Controleer eerst de pijl, dan het tempo.`);
    }
    if (gate.rate === DOSES[0]) {
      return L(`The gate on the approach is already at its lowest setting (${rate}). Check where the queue has room to wait.`,
        `Het doseerhek op de aanloop staat al op de laagste stand (${rate}). Kijk waar de rij ruimte heeft om te wachten.`);
    }
    return L(`The gate on the approach is set to ${rate}. Try a lower rate. Compare the danger timer here and the queue at the gate.`,
      `Het doseerhek op de aanloop staat op ${rate}. Probeer een lagere stand. Vergelijk hier de gevarenteller en bij het hek de rij.`);
  }
  if ([...net.nodes.values()].some(n => n.dose)) {
    return L("Check whether this crowd passes a gate before it reaches the narrow path. Does the arrow match its direction?",
      "Kijk of deze stroom vóór het smalle pad langs een doseerhek komt. Wijst de pijl met de stroom mee?");
  }
  return L("Try a metering gate before the narrow path. Check the danger timer beyond it and leave room for the queue.",
    "Probeer een doseerhek vóór het smalle pad. Controleer de gevarenteller erachter en laat ruimte voor de rij.");
}

// The trade fair: what the passage between Conference hall and Food court still lacks for the lunch wave.
function passageAdvice() {
  const passage = [...game.net.edges.values()].filter(e => { const [p, q] = edgeEnds(game.net, e), x = (p.x + q.x) / 2; return x > 80 && x < 130 && Math.abs((p.y + q.y) / 2 - 84) < 8; });
  if (passage.length && !passage.some(e => e.oneway || e.divided))
    return L("Visitors walking back met the lunch wave head-on in the passage between Conference hall and Food court. Put a divider on that path and click it until three lanes go east.", "In de passage tussen Conference hall en Food court ontmoetten terugkerende bezoekers de lunchdrukte. Stel de scheiding zo in dat drie stroken naar het oosten gaan.");
  if (passage.some(e => e.divided && !e.shift))
    return L("Two lanes were too few for the lunch wave heading east. Click the divider again until three lanes go east and one goes west.", "Twee stroken naar het oosten waren te weinig voor de lunchdrukte. Klik op de scheiding tot drie stroken oostwaarts gaan en één westwaarts.");
}

// Two stages: why the walk between the fields still jammed. It names the reason and leaves the choice, tempt or force, to the player.
function alleyAdvice(cause) {
  const net = game.net, edges = [...net.edges.values()], alley = edges.filter(e => e.given === "alley");
  const around = costToTargets(net, accessNodes(net, "rechts"), e => alley.includes(e) || e.kind === "service" ? Infinity : edgeLength(net, e));
  if (!accessNodes(net, "links").some(n => around.has(n)))
    return L("The alley is the only way between the two stages. There is water on both sides, so it cannot be wider.");
  if (!alley.length) return L("With the alley gone, everyone took the longer way. It could not carry them all at once.");
  const spot = [...game.ev.incidents, game.ev.peak].find(i => i.cause === cause), oneway = alley.some(e => e.oneway);
  const inAlley = cause.edge?.given === "alley" || (spot && alley.some(e => edgeEnds(net, e).some(n => dist(n.x, n.y, spot.x, spot.y) < 8)));
  if (!inAlley) return oneway ? L("Everyone who may not use the alley took the longer way. It could not carry them all at once.")
    : L("The longer way could not carry everyone who took it.");
  if (oneway) return L("The alley is one-way now, but the crowd that may still use it filled it.");
  if (!edges.some(e => e.sign)) return L("There is a longer way now, but most people still squeezed into the alley. It is shorter and open to everyone, so they take it even when it is jammed.");
  return L("Some people followed the sign. The rest still took the alley, and they were too many. A sign never moves everyone.");
}

function foodQueueAdvice() {
  if (game.terrain.id !== "de-rij" || game.net.pens.some(q => q.place === "eten") || edgesAt(game.net, "eten").some(e => edgeLength(game.net, e) > 15)) return "";
  return L("Click Food court with Queue pen, or give the queue a long side path of its own.");
}

// On the first site the ticket says what went wrong and leaves the repair to the player. The advice comes with the fourth attempt.
const findItYourself = () => game.terrain.id === "eerste-avond" && !game.terrain.week && !record(game.terrain.id).passed && record(game.terrain.id).tries.length < 4;

// The beach: whoever changes banks shares what lies across the creek. When those crowds lost most of the points, the ticket
// names that crossing, at its busiest moment, and what it still lacks.
function creekAdvice(ev) {
  const net = ev.net, w = e => KINDS[e.kind].w;
  const over = [...net.edges.values()].filter(e => { const [p, q] = edgeEnds(net, e); return isBridge(e.kind) && (p.x - 120) * (q.x - 120) < 0; });
  const across = ev.routes.filter(r => over.some(e => r.edgeUse.has(e.id))), lost = rs => rs.reduce((sum, r) => sum + lossOf(r), 0);
  if (!over.length || lost(across) < lost(ev.routes) / 2) return;
  const thin = over.reduce((sum, e) => sum + w(e), 0) < KINDS.widebridge.w;
  if (!thin && over.every(e => edgeEnds(net, e).every(n => edgesAt(net, n.id).some(o => o !== e && w(o) >= w(e))))) return;
  let spot = null;
  for (const [key, [rho, t]] of ev.cellPeak) {
    const [x, y] = cellMid(key);
    if (!(rho <= spot?.rho) && over.some(e => edgeEnds(net, e).some(n => dist(n.x, n.y, x, y) < 8))) spot = { x, y, t, rho };
  }
  return { spot, text: L(`People who changed banks lost ${fmt(lost(across))} points at the creek. `) + (thin
    ? L("Both crowds shared one footbridge. Lay a second one, or a wide footbridge with wide paths at both ends.")
    : L("The path to the bridge is narrower than the bridge. Widen it at both ends.")) };
}

// Use the paths these crowds actually took. A place can work in more than one spot.
function placementAdvice(ev, worst) {
  if (ev.terrain.id === "strandfestival" && !ev.failed) return creekAdvice(ev);
  if (ev.terrain.id === "de-pont" && worst) {
    if (worst.quayPeak) return { spot: worst.quayPeak, text: quayAdvice(worst.quayPeak) };
    if ([...worst.edgeUse.keys()].some(id => edgeLength(ev.net, ev.net.edges.get(id)) > 200))
      return { text: L("The walk across the harbour took too long. Give this crowd a shuttle ferry between the two banks.") };
    if (["tram", "market"].includes(worst.flow.from) && ["tram", "market"].includes(worst.flow.to))
      return { text: L("The walk between the tram and the market took too long. Try a short footbridge over the inlet.") };
  }
  // The river: whatever lies on the ground, the crossing itself is the limit
  if (ev.terrain.id === "de-brug" && !ev.terrain.week) {
    const spot = ev.blame || ev.peak, net = ev.net, west = n => n.x < 92;
    const crossing = spot.cause?.why === "cross" || [...net.nodes.values()].some(n => n.plaza && dist(n.x, n.y, spot.x, spot.y) < plazaR(n) + 2);
    if (west(spot) && crossing && ![...net.edges.values()].some(e => apart(e.kind) && edgeEnds(net, e).every(west)))
      return { spot, text: L("Fans and campers crossed at the same level. That is too many people for one junction, even with a plaza. Take the campers over the main path on a footbridge, or under it in a tunnel.") };
  }
  // Closing night: the avenue and the gate in the wall cannot be wider, so that advice would be of no use
  if (ev.terrain.id === "driedaags" && !ev.terrain.week) {
    const spot = ev.blame || ev.peak, { net } = ev;
    if (spot.t >= 9 * 60 && spot.t < 15 * 60 && spot.x > 170 && spot.x < 262 && spot.y < 90) {
      const tried = [...net.nodes.values()].some(n => n.dose && n.x < 247 && n.y < 90) || net.toilets.some(t => t.kind === "screen" && ev.audiences.get(t.id)?.peak);
      return { spot, text: L("The avenue brings the fans faster than the opening in the town wall can take them. ") + (tried ? L("Too many still arrived there at once. Let fewer through at a time, or let more of them watch a big screen on the west bank.")
        : L("Neither can be wider. Hold the fans with a metering gate on the avenue, or let some of them watch a big screen on the west bank.")) };
    }
  }
  if (ev.terrain.id === "dorpsfeest") {
    const fries = ev.routes.find(r => r.flow.to === "friet");
    const late = ev.routes.find(r => r.flow.from === "west" && r.flow.t0 === fries.flow.t0);
    const queue = ev.crossing?.place === "friet" && ev.crossing.route === late;
    if (!ev.blame && !queue && worst !== late && worst !== fries) return;
    const shared = [...fries.edgeUse.keys()].some(id => late.edgeUse.has(id) && KINDS[ev.net.edges.get(id).kind].w < KINDS.wide.w
      && (!ev.blame || ev.blame.cause.edge?.id === id));
    if (shared) return { spot: queue ? ev.crossing : ev.peak,
      text: L(`Late arrivals from Village Street lost ${fmt(lossOf(late))} points. They shared a narrow path with fans going for fries. Use Move to put the fries stand by another field exit, or widen the shared path.`) };
  }
}

// The cause in words, with the kind of change that helps, naming only tools this terrain has and what its budget
// allows. at: when it happened, in simulation seconds. The advice never asks for what is already built.
function causeText(cause, at) {
  const has = tool => toolset().available.includes(tool), name = id => game.ev.places.get(id).name, own = game.terrain.tools;
  // Its campaign advice assumes the original mix of crowds and tools.
  const campaign = !game.terrain.week && game.terrain.id;
  if (cause?.ferryFiles !== undefined) return cause.ferryFiles < FERRY.files
    ? L("The ferry queue backed up onto the path. Widen the path into the landing to let more people board.")
    : L("The ferry queue backed up onto the path. Give some of this crowd a second crossing.");
  if (campaign === "eerste-hulp" && game.ev.failed?.y > 68)
    return L("Both quays empty towards the same tram stop. Widen the final approach or split the crowd before it reaches the junction.", "Beide kades lopen leeg naar dezelfde tramhalte. Verbreed het laatste stuk of verdeel de drukte al vóór de kruising.");
  if (campaign === "eerste-hulp" && game.ev.failed)
    return L("The old gates cannot be widened. Check how far the medics can walk from one post. A short emergency route can save a detour around the pond.", "De oude poorten kunnen niet breder. Bekijk hoe ver de EHBO kan lopen vanaf één post. Een korte noodroute kan de omweg om de vijver besparen.");
  if (campaign === "eerste-avond" && findItYourself()) {
    if (at < 14 * 60) return L("The queue for fries filled the path.");
    return openings(game.net, "weide") > 1 ? L("Everyone went home at once, and most of them took the same narrow path.")
      : L("Everyone went home at once, through one opening and over one narrow path.");
  }
  if (campaign === "oude-straat") {
    const around = [...game.net.edges.values()].filter(e => { const [p, q] = edgeEnds(game.net, e); return !e.given && Math.min(p.x, q.x) <= 76 && Math.max(p.x, q.x) > 76; });
    if (around.some(e => edgeEnds(game.net, e).every(n => n.y < 45)))
      return L("Too many fans still took Old Street. Shorten the route north of the houses. Start closer to Station and go straight to Rock stage.");
    return around.length ? L("Fewer people walk through Old Street now, but it is still too full. The largest crowd is Station to Rock stage. Give them the route around the houses.")
      : L("Everyone shares Old Street, and it cannot get wider. Give the largest crowd a route around the houses.");
  }
  if (campaign === "twee-kanten-op") {
    const paths = [...game.net.edges.values()];
    if (cause.edge?.shift || (cause.why === "entrance" && paths.some(e => e.shift)))
      return L("One lane was too few for the crowd going that way. Click each uneven divider until both directions have two lanes.");
    if (cause.why === "twoway" && paths.some(e => e.divided))
      return L("People still meet on the stretch without a divider. Use Divider on every stretch between Stage and Picnic area. Widen any narrow stretches first.");
  }
  // the crowds between the stages; on the way home everyone uses the path to North entrance
  if (campaign === "twee-podia" && at >= 8 * 60 && at < 16 * 60) return alleyAdvice(cause);
  const queueTip = foodQueueAdvice();
  if (queueTip) return L("The queue for Food court blocked the way to Quay stage.") + " " + queueTip;
  // the march advice is for the march: trouble when everyone goes home has other causes
  if (campaign === "protest" && !(at >= Math.min(...game.terrain.flows.filter(f => f.from === "eind").map(f => f.t0)) * 60)) {
    const edges = [...game.net.edges.values()], mid = e => { const [p, q] = edgeEnds(game.net, e); return [(p.x + q.x) / 2, (p.y + q.y) / 2]; };
    const street = south => edges.some(e => (e.kind === "wide" || e.kind === "boulevard") && mid(e)[0] > 110 && mid(e)[0] < 210 && (south ? mid(e)[1] > 120 : mid(e)[1] < 60));
    if (street(false) && street(true) && !edges.some(e => e.sign && mid(e)[0] < 100 && mid(e)[1] > 110))
      return L("Most marchers took the short northern street, and the crowd from Central Station joined them there. Put a sign on the south exit of Start Square to send more of the march along the southern street.", "De meeste demonstranten namen de korte noordelijke straat. Daar kwamen de mensen vanaf Central Station bij. Wijs bij de zuiduitgang van Start Square op de zuidelijke route.");
  }
  if (campaign === "beurs" && game.ev.failed && game.ev.failed.x > 60 && game.ev.failed.x < 150 && Math.abs(game.ev.failed.y - 84) < 10) {
    const advice = passageAdvice();
    if (advice) return advice;
  }
  if (cause.why === "queue" && game.ev.places.get(cause.place)?.approach)
    return L(`The line at ${name(cause.place)} spilled onto the public path. Make room for a queue and keep a way through for departing visitors.`, `De rij bij ${name(cause.place)} liep door tot op het openbare pad. Geef de rij ruimte en houd een doorgang vrij voor vertrekkende mensen.`);
  if (campaign === "de-huldiging" && !screensFor(game).size)
    return L("Old Square was full, so the late crowd had to wait on the paths. Wider paths and extra openings do not make the square any bigger. Place a Big screen in the park, on their side of the square, and join a path to it.");
  if (campaign === "het-fort") {
    const { x, y } = game.ev.places.get("eten");
    if (x > 45 && x < 118 && y < 60) return L("The campers go through the gate of the fort to eat, and so do the fans on their way to the stage. The gate cannot be wider. Choose Move and drag the picnic area out of the fort, close to the campsite.");
    if (x < 144) return L("The campers had to cross the narrow dam to eat, and again on the way back. The dam cannot be wider. Choose Move and drag the picnic area closer to the campsite.");
  }
  // a crowd with no path to name: on a plaza, a field or a square
  if (cause.why === "full" && !cause.edge) return L("Give people more room here, or make a second way through.", "Geef de mensen hier meer ruimte of maak een tweede doorgang.");
  // who shared the narrow stretch, when more than one route did
  const groups = (cause.shared || []).slice(0, 3), narrow = L(`The narrow path there could not carry so many people at once${groups.length > 1 ? `: ${groups.slice(0, -1).join(", ")} and ${groups[groups.length - 1]} shared it` : ""}.`, `Het smalle pad daar kon zoveel mensen tegelijk niet aan${groups.length > 1 ? `: ${groups.slice(0, -1).join(", ")} en ${groups[groups.length - 1]} liepen er samen over` : ""}.`);
  switch (cause.why) {
    case "queue": return L(`The queue for ${name(cause.place)} stood on the walkway: whoever wanted to get past got stuck. ${game.ev.places.get(cause.place).kind === "gate" ? "Serve more people at once with an extra counter." : `Give the queue its own side path${has("counter") ? ", or serve more people at once with an extra counter" : ""}.`}`, `De rij voor ${name(cause.place)} stond op de looproute: wie erlangs wilde, kwam vast te zitten. ${game.ev.places.get(cause.place).kind === "gate" ? "Help meer mensen tegelijk met een extra balie." : `Geef de rij een eigen zijpad${has("counter") ? ", of help meer mensen tegelijk met een extra balie" : ""}.`}`);
    case "dose": return L("The queue at the metering gate got too crowded. Give people room to wait. If you raise the hourly limit, check the danger timer beyond the gate too.", "De rij bij het doseerhek werd te druk. Geef de rij meer ruimte. Verhoog je het aantal per uur, controleer dan ook de gevarenteller achter het hek.");
    case "cross": {
      // one advice and at most one other way; the plaza first only where it is the lesson: with big flows an own way round does more
      const round = L(`ive one flow its own path around the junction${own.includes("bridge") ? ", with a footbridge if need be" : ""}.`, `eef één stroom een eigen pad buiten de kruising om${own.includes("bridge") ? ", desnoods met een loopbrug" : ""}.`);
      return L(`Flows crossed right through each other there. ${own.includes("plaza") ? `A plaza lets them go round and merge. Or g${round}` : `G${round}${has("plaza") ? " If only a few cross, a plaza helps too." : ""}`}`, `Daar liepen stromen dwars door elkaar. ${own.includes("plaza") ? `Een plein laat ze rondlopen en invoegen. Of g${round}` : `G${round}${has("plaza") ? " Kruisen er maar weinig, dan helpt een plein ook." : ""}`}`);
    }
    case "twoway": return apart(cause.edge.kind) ? L(`${isBridge(cause.edge.kind) ? "On the footbridge" : "In the tunnel"}, people walked there and back at once and kept bumping into each other. Lay a second one beside it and make both one-way, or send one direction another way.`, `Op de ${isBridge(cause.edge.kind) ? "loopbrug" : "tunnel"} liepen mensen heen en terug tegelijk en botsten ze steeds op elkaar. Leg er een tweede naast en maak ze allebei eenrichting, of laat één richting een andere weg nemen.`) : L(`On that path, people walked there and back at once and kept bumping into each other. ${has("divider") ? "Put a divider on a wide path, or give" : has("oneway") ? "Give" : "Make the path wide, or give"} each direction its own path${has("oneway") ? ", one-way" : ""}.`, `Op dat pad liepen mensen heen en terug tegelijk en botsten ze steeds op elkaar. ${has("divider") ? "Zet een scheiding op een breed pad, of geef" : has("oneway") ? "Geef" : "Maak het pad breed, of geef"} elke richting een eigen pad${has("oneway") ? " met eenrichting" : ""}.`);
    case "entrance": return L(`The whole crowd of ${name(cause.place)} went on and off the field through one opening. End another path on a different edge of the field: every extra entrance spreads the crowd.`, `Het hele publiek van ${name(cause.place)} ging door één opening het veld op en af. Laat nog een pad op een andere rand van het veld eindigen: elke ingang erbij verdeelt de drukte.`);
    case "narrow": {
      if (cause.edge.kind === "stairs") return L("People slowed down on the steps. Switch to a footbridge with ramps or give them another way across.");
      if (cause.edge.kind === "bridge" && has("widebridge")) return L("The footbridge could not carry so many people at once. Make it a wide footbridge, or lay a second one beside it.", "De loopbrug kon zoveel mensen tegelijk niet aan. Maak er een brede loopbrug van, of leg er een tweede naast.");
      if (apart(cause.edge.kind)) return L(`A ${isBridge(cause.edge.kind) ? "footbridge" : "tunnel"} is narrow and cannot be wider. Lay a second one beside it, or send some of the people another way.`, `Een ${isBridge(cause.edge.kind) ? "loopbrug" : "tunnel"} is smal en kan niet breder. Leg er een tweede naast, of laat een deel van de mensen een andere weg nemen.`);
      // can it be made broader there, as that tool would (water, a building or a bridge may be in the way)?
      const wider = PAVED.slice(PAVED.indexOf(cause.edge.kind) + 1).find(has);
      const net = game.net, plans = wider ? runOf(net, cause.edge).map(o => planPath(net, game.terrain, ...edgeEnds(net, o.e).map(n => ({ x: n.x, y: n.y, node: n })), wider)) : [];
      const widen = wider && plans.every(p => p.ok) && plans.reduce((sum, p) => sum + p.cost, 0) <= budgetOf() - networkCost(net);
      // another way is there already: it was not taken
      if (!widen && !cause.plaza && otherWay(net, cause.edge, cause.routes || []))
        return narrow + " " + (has("sign") && !runOf(net, cause.edge).some(o => o.e.sign) ? L("There is another way, but too few people took it. A sign on the other way, where it leaves the junction, sends more of them there.", "Te weinig mensen namen de andere route. Een bord aan het begin van die route bij de kruising stuurt er meer mensen heen.") : L("There is another way, but too few people took it. Make it wider or shorter, so more people choose it.", "Te weinig mensen namen de andere route. Maak die breder of korter zodat meer mensen die kant kiezen."));
      if (!widen && own.includes("dose")) return narrow + " " + meteringAdvice(net, cause);
      return L(`${cause.plaza ? "The plaza could not get people away over the narrow path most of them leave by." : narrow} ${widen ? wider === "wide" && cause.edge.kind === "narrow" ? "Make it wide: then twice as many can get across." : `Make it a ${TOOLS[wider].name.toLowerCase()}: more can get across.`
        : !own.includes("ehbo") && !net.posts.length ? `It cannot be wider there: give some of the people a second route${has("bridge") ? ", with a footbridge if need be" : ""}${has("sign") ? ". A sign at the junction sends them that way" : ""}.`
        : net.posts.length ? "It cannot be wider there, and first aid did not get there in time. Move the post closer or lay an emergency route, so the crew gets there and back faster."
        : "It cannot be wider there: give some of the people a second route, or cover it with a first-aid post nearby."}`,
        `${cause.plaza ? "Het plein kon de mensen niet kwijt over het smalle pad waar de meesten eraf gaan." : narrow} ${widen ? wider === "wide" && cause.edge.kind === "narrow" ? "Maak het breed: dan kan er twee keer zoveel over." : `Maak er een ${TOOLS[wider].name.toLowerCase()} van: daar kan meer over.`
        : !own.includes("ehbo") && !net.posts.length ? `Breder kan het daar niet: geef een deel van de mensen een tweede route${has("bridge") ? ", desnoods met een loopbrug" : ""}${has("sign") ? ". Een bord op de kruising stuurt ze die kant op" : ""}.`
        : net.posts.length ? "Breder kan het daar niet, en de EHBO was er niet op tijd bij. Zet de post dichterbij of leg een noodroute, zodat de ploeg sneller heen en terug is."
        : "Breder kan het daar niet: geef een deel van de mensen een tweede route, of vang het op met een EHBO-post in de buurt."}`);
    }
    default: return cause.field ? L(`Even the wide path there could not carry the flow of ${name(cause.field)}. Spread the crowd over more openings: end another path on a different edge of the field, or remove a path that sends extra people to this opening.`, `Zelfs het brede pad daar kon de stroom van ${name(cause.field)} niet aan. Verdeel het publiek over meer openingen: laat nog een pad op een andere rand van het veld eindigen, of haal een pad weg dat extra mensen naar deze opening stuurt.`) : L(`Even the wide path there could not carry the flow. ${cause.edge.kind === "wide" && has("boulevard") ? "Make it a boulevard, or lay" : "Lay"} a second path beside it, so people spread out.`, `Zelfs het brede pad daar kon de stroom niet aan. ${cause.edge.kind === "wide" && has("boulevard") ? "Maak er een boulevard van, of leg" : "Leg"} er een tweede pad naast, zodat de mensen zich verdelen.`);
  }
}

// The orders in which the ticket shows the best runs, and how many it shows. Only runs that one of them shows are kept.
const BOARD_SHOWN = 5, BOARD_ORDERS = {
  eff: (a, b) => (a.eff ?? a.cost) - (b.eff ?? b.cost) || (b.scale || 1) - (a.scale || 1) || b.score - a.score,
  crowd: (a, b) => (b.scale || 1) - (a.scale || 1) || (a.eff ?? a.cost) - (b.eff ?? b.cost),
  score: (a, b) => b.score - a.score,
  calm: (a, b) => a.rho - b.rho,
};
const bestRuns = (board, order) => [...board].sort(BOARD_ORDERS[order]).slice(0, BOARD_SHOWN);
function shownRuns(board) {
  const shown = new Set(Object.keys(BOARD_ORDERS).flatMap(order => bestRuns(board, order)));
  return board.filter(b => shown.has(b));
}

// Deduplicate identical network JSON strings inside r.nets so records sharing a design store it once.
function dedupRecordNets(r) {
  if (!r.nets) return;
  const seen = new Map(), next = {};
  for (const k of Object.keys(r.nets)) {
    const resolved = recordNet(r, k);
    if (!resolved) continue;
    const owner = seen.get(resolved.net);
    if (owner) next[k] = { ref: owner, scale: resolved.scale };
    else { seen.set(resolved.net, k); next[k] = { net: resolved.net, scale: resolved.scale }; }
  }
  r.nets = next;
}

// The records of a campaign site; fresh are the keys of the new ones.
function renderRecords(base, r, fresh) {
  const rec = (key, label, value, sub) => `<button class="rec${fresh.includes(key) ? " new" : ""}" data-k="${key}" ${r.nets?.[key] || key === "limit" ? `title="${L("Open this design", "Open dit ontwerp")}"` : "disabled"}><span>${label}${sub ? `<small>${sub}</small>` : ""}</span><b>${value}</b></button>`;
  const par = (mine, target, text) => (mine <= target ? "✓ par " : "par ") + text;
  $("rtries").innerHTML = `<div class="kicker">${L("Site records")}${r.passed ? L(" · Open a design") : ""}</div>` + (r.passed
    ? (r.eff != null ? rec("eff", L("Lowest €/visitor"), fmtPerVisitor(costPerVisitor(r.effCost, base, r.effScale)), `€ ${fmt(r.effCost)} · ${scaleText(r.effScale)}`) : "")
      + (testedMost(r) ? rec("limit", L("Most people held"), fmt(r.holds.people), `€ ${fmt(r.holds.cost)} · ${scaleText(r.holds.scale)}`)
        : r.crowd != null ? rec("crowd", L("Biggest crowd"), scaleText(r.crowd), `${fmt(plannedVisitors(base, r.crowd))} ${L("visitors")}`) : "")
      + (r.calm != null ? rec("calm", L("Calmest", "Rustigst"), rhoText(r.calm), par(r.calm, base.par.calm, rhoText(base.par.calm))) : "")
      + rec("best", L("Highest score", "Hoogste score"), fmt(r.best))
    : `<span class="best">${L("Best attempt", "Beste poging")} · ${fmt(r.best)}</span>`);
}

function showResult() {
  if (game.replay) { finishReplay(); return; }
  const base = game.terrain, ev = game.ev, t = ev.terrain, score = eveningScore(ev), train = t.train;
  const scale = t.crowdScale || 1;
  const actMiss = missedAct(ev), fieldMiss = missedField(ev);
  const arrival = (t.custom && !train && !t.goal) && arrivalMeter(ev.routes, HEADS);
  const valid = !ev.failed && !ev.stuck && !actMiss && !fieldMiss;
  const passed = eveningPassed(ev), ladder = passed && !base.custom && !challenge;   // ladder: the ticket is about more people (showMore)
  sound.play(passed ? "win" : "fail");
  const r = { ...record(base.id) }, spent = designCost(game.net), rho = ev.peak.rho;
  const visitors = base.custom ? 0 : plannedVisitors(base, scale);
  const simVis = base.custom ? 1 : Math.max(1, plannedSimVisitors(base, scale));
  const eff = spent / simVis, epv = base.custom ? 0 : costPerVisitor(spent, base, scale);
  const earned = passed && !base.custom && !base.week ? medalFor(base, spent, scale) : null;
  const prevMedalRank = medalRank(r.medal), newMedal = !!earned && medalRank(earned.id) > prevMedalRank;
  const prevHints = siteHints();
  // The card is about the spot where most people fainted without help: the first incident may be a lesser one elsewhere.
  const unhelped = s => ev.incidents.reduce((n, i) => n + ((!i.aid || i === ev.failed) && dist(i.x, i.y, s.x, s.y) < 14 ? i.count : 0), 0);
  const main = ev.blame = ev.failed && ev.incidents.reduce((a, b) => unhelped(b) > unhelped(a) ? b : a, ev.failed);
  const fail = main && [main.cause.why, Math.round(main.x), Math.round(main.y)];
  const last = r.tries.at(-1), before = (last?.scale || 1) === scale ? last : null;
  const fresh = [], had = r.passed;
  rememberPaths(ev);
  // A custom site has its own versioned records.
  if (!base.custom) {
    compareRoutes(ev, r);
    r.tries = [...r.tries, { score, cost: spent, scale, eff, rho, passed, medal: earned?.id || null, fail, boarded: train ? ev.boarded : undefined }].slice(-12);
    // The site's best safe runs: unique (design, scale) pairs.
    const board = boardOf(base.id);
    const netJson = valid ? saveNetwork(game.net) : null;
    if (valid) {
      const entry = { score, cost: spent, scale, eff, rho, medal: earned?.id || null, net: netJson };
      const same = board.find(b => b.net === netJson && (b.scale || 1) === scale);
      if (!same) store.set(`cc2-brd-${base.id}`, shownRuns([...board, entry]));
    }
    // Unified records per site: lowest €/visitor, biggest safe crowd, calmest, and highest score.
    if (passed) {
      const saved = { net: netJson, scale };
      // Expand any deduplicated references before mutating so overwritten keys never leave dangling refs.
      const nets = {};
      if (r.nets) for (const k of Object.keys(r.nets)) { const got = recordNet(r, k); if (got) nets[k] = got; }
      r.nets = nets;
      if (newMedal) { r.medal = earned.id; r.nets.medal = saved; }
      if (!(r.eff <= eff)) { r.eff = eff; r.effCost = spent; r.effScale = scale; fresh.push("eff"); }
      if (!r.crowd || scale > r.crowd || (scale === r.crowd && eff < (r.crowdEff ?? Infinity))) {
        r.crowd = scale; r.crowdEff = eff; fresh.push("crowd");
      }
      if (!(r.calm <= rho)) { r.calm = rho; fresh.push("calm"); }
      if (!r.passed || score > r.best) { r.best = score; fresh.push("best"); }
      for (const k of fresh) r.nets[k] = saved;
      dedupRecordNets(r);
    } else if (!r.passed && valid) r.best = Math.max(r.best, Math.round(score / goalGrowth(base, scale)));
    r.passed = r.passed || passed;
    store.set(`cc2-rec-${base.id}`, r);
    syncHints(prevHints);
  }
  playStats.result(base, scale, { passed, first: passed && !had && !base.custom, tries: r.tries?.length ?? 0, medal: earned?.id ?? null,
    share: train ? Math.round(100 * ev.boarded / train.minimum) : t.goal ? Math.round(100 * score / t.goal) : null,
    why: passed ? null : main ? main.cause.why : ev.failed ? "unsafe" : ev.stuck ? "stuck" : actMiss ? "act" : fieldMiss ? "field" : train ? "train" : "points" });

  $("result").classList.remove("part"); $("result").classList.toggle("fail", !passed); $("result").classList.toggle("unsafe", !!ev.failed);
  $("result").classList.toggle("fullcap", !!(earned && earned.stamp));
  $("report").open = false;
  $("result").scrollTop = 0;
  // an unsafe evening is told by who fainted, not by its points: those do not count
  const fainted = ev.incidents.reduce((n, i) => n + i.count, 0), helped = ev.incidents.reduce((n, i) => n + (i.aid ? i.count : 0), 0);
  const incidents = ev.incidents.length === 1 ? "1 incident" : L(`${ev.incidents.length} incidents`, `${ev.incidents.length} incidenten`);
  $("rscore").textContent = ev.failed ? incidents + (fainted ? L(` · ${heads(fainted)} fainted`, ` · ${heads(fainted)} flauwgevallen`) : "")
    : base.custom ? base.name : ladder ? L(`${base.name} · ${fmt(visitors)} people`) : `${base.name} · ${scaleText(scale)} ${L("crowd")} (${fmt(visitors)})`;
  $("rspent").textContent = base.custom
    ? L(`${train || arrival ? `${fmt(score)} points · ` : ""}€ ${fmt(spent)} spent · peak ${rhoText(rho)}`, `${train || arrival ? `${fmt(score)} punten · ` : ""}€ ${fmt(spent)} uitgegeven · piek ${rhoText(rho)}`)
    : L(`€ ${fmt(spent)} spent · ${fmtPerVisitor(epv)}/visitor · ${scaleText(scale)} crowd (${fmt(visitors)}) · peak ${rhoText(rho)}`);
  // every result against the goal: what you have, what was needed, and the difference
  const have = train ? Math.round(ev.boarded * HEADS) : arrival ? arrival.have : score;
  const need = train ? Math.round(train.minimum * HEADS) : arrival ? arrival.need : t.goal;
  const gap = have - need, timed = train || arrival?.route;
  const countable = valid || (arrival && !ev.failed && !ev.stuck && !fieldMiss);
  $("rgoalv").innerHTML = arrival && !arrival.route
    ? L(`<b>${have}</b> of ${need} arrival goals`, `<b>${have}</b> van ${need} aankomstdoelen`)
    : L(`<b>${fmt(have)}</b> of ${timed ? "at least " : ""}${fmt(need)} ${timed ? "on time" : "points"}`, `<b>${fmt(have)}</b> van ${timed ? "minstens " : ""}${fmt(need)} ${timed ? "op tijd" : "punten"}`);
  $("rgap").textContent = !countable ? L("does not count", "telt niet")
    : arrival && gap === 0 ? L("goal met", "doel gehaald")
    : gap >= 0 ? L(`${fmt(gap)} above the goal`, `${fmt(gap)} boven het doel`) : L(`${fmt(-gap)} short`, `${fmt(-gap)} tekort`);
  $("rgoalbar").style.width = Math.max(0, Math.min(100, have / need * 100)) + "%";
  if (!need) { $("rgoalv").innerHTML = L(`<b>${fmt(score)}</b> points`, `<b>${fmt(score)}</b> punten`); $("rgap").textContent = !valid ? L("does not count", "telt niet") : L("no goal yet", "nog geen doel"); $("rgoalbar").style.width = !valid ? "0%" : "100%"; }
  // A won evening says that it works and what it cost. Its points are in the report.
  if (ladder) {
    $("rspent").textContent = L(`${$("rgoalv").textContent} · `) + $("rspent").textContent;
    $("rgoalv").innerHTML = `<b>✓</b> ${helped ? L("Safe, thanks to first aid") : train ? L("Safe and on time") : L("Safe and smooth")}`;
    $("rgap").textContent = L(`€\u00a0${fmt(spent)} spent`);
  }
  $("rchange").hidden = base.custom || before?.rho === undefined;
  if (!$("rchange").hidden) {
    const change = (better, text) => `<b${better ? ' class="better"' : ""}>${text}</b>`;
    const sign = n => n > 0 ? "+" : "−";
    const points = score - before.score, cost = spent - before.cost, peak = rho - before.rho;
    const outcome = ev.failed ? change(false, before.fail ? L("Still unsafe", "Nog niet veilig") : L("Now unsafe", "Nu onveilig"))
      : ev.stuck ? change(false, L("Incomplete", "Onvolledig"))
      : before.fail ? change(true, L("Now safe", "Nu veilig")) : change(points > 0, points ? L(`${sign(points)}${fmt(Math.abs(points))} pts`, `${sign(points)}${fmt(Math.abs(points))} punten`) : L("Same score", "Zelfde score"));
    const riders = train && before.boarded !== undefined ? ev.boarded - before.boarded : 0;
    $("rchange").innerHTML = L("Vs last try", "Vorige poging") + outcome
      + (riders ? change(riders > 0, L(`${sign(riders)}${heads(Math.abs(riders))} aboard`, `${sign(riders)}${heads(Math.abs(riders))} ingestapt`)) : "")
      + (cost ? change(cost < 0, `${sign(cost)}€${fmt(Math.abs(cost))}`) : "")
      + (peak ? change(peak < 0, L(`Peak ${sign(peak)}${rhoText(Math.abs(peak))}`, `Piek ${sign(peak)}${rhoText(Math.abs(peak))}`)) : "");
  }
  $("rlesson").hidden = !base.lesson;
  if (base.lesson) {
    const lesson = measuredLesson(ev, passed) || (passed && designLesson(ev)) || base.lesson.text;
    const title = document.createElement("b"), body = document.createElement("p");
    title.textContent = base.lesson.title; body.textContent = lesson;
    $("rlesson").replaceChildren(title, body);
  }
  renderRecords(base, r, had ? fresh : []);
  boardSort = "eff"; renderBoard(); renderTries(r.tries, base);
  if (base.custom) $("rtries").innerHTML = $("rplot").innerHTML = $("rboard").innerHTML = "";
  $("rterrain").textContent = base.custom ? base.name : `${L("Site", "Terrein")} ${game.index + 1} · ${base.name} · ${scaleText(scale)}`;
  const next = TERRAINS.slice(game.index + 1).find(x => !passedAny(x.id)) || TERRAINS.find(x => !passedAny(x.id));
  $("rtitle").textContent = passed && base.custom && !t.goal && !t.train && !arrival ? L("Safe!", "Veilig!") : passed ? (earned?.id && earned.id !== "passed" ? `${earned.name}!` : L("Passed!", "Gehaald!")) : ev.failed ? L("Not safe!", "Niet veilig!") : ev.stuck ? L("Still on site", "Nog op het terrein") : actMiss ? actMiss.flow.to === "@shelter" ? L("Caught in the rain!") : L("Missed the act", "Act gemist") : fieldMiss ? L("No room left", "Geen plaats") : L("Too late!", "Te laat!");
  game.failMark = main || ev.stuck;
  // what each part scored, against its share of the goal. The part to try again by itself is the one that went wrong,
  // or fell furthest short; on a train level the last one, where the train leaves.
  const parts = partsOf(t), stats = partStats(ev), goals = partGoals(t), short = k => goals ? goals[k] - stats[k].points : 0;
  game.partPoints = stats.map(x => ({ scale, points: x.points }));
  game.weak = passed || parts.length < 2 ? null : main ? parts.findLastIndex(p => main.t >= p.t0 * 60) : train ? parts.length - 1 : goals ? parts.reduce((a, p, k) => short(k) > short(a) ? k : a, 0) : null;
  $("rparts").innerHTML = parts.length < 2 ? "" : parts.map((p, k) => {
    const hurt = stats[k].hurt.length, under = !hurt && short(k) > 0;
    const status = hurt ? L("not safe", "niet veilig") : goals ? L(`Guide ${fmt(goals[k])}`, `Richtscore ${fmt(goals[k])}`) : "";
    return `<span class="${hurt || (under && !passed) ? "bad" : ""}${game.weak === k ? " worst" : ""}" title="${p.name} · ${clockText(p.t0)}"><small>${p.name}</small><b>${fmt(stats[k].points)}</b>${status ? `<small>${status}</small>` : ""}</span>`;
  }).join("");
  // Efficiency and calm summary against par on a passing run.
  const chip = (ok, mine, target) => `<span class="${ok ? "ok" : ""}">${ok ? "✓ " : ""}${mine} <small>${target}</small></span>`;
  $("rpar").hidden = !passed || base.custom;
  if (passed && !base.custom) {
    const parCap = medalBudget(base, "platinum", scale);
    const parEpv = costPerVisitor(parCap, base, scale);
    $("rpar").innerHTML = chip(spent <= parCap, fmtPerVisitor(epv) + "/p", `par ${fmtPerVisitor(parEpv)}/p`)
      + chip(rho <= base.par.calm, rhoText(rho), `par ${rhoText(base.par.calm)}`);
  }
  // time lost on the way has a place and a cause: the densest spot of the evening, marked on the map like a failure
  const densest = () => { game.failMark = { ...ev.peak, others: [] }; return L(` It was busiest ${whereText(ev.peak.x, ev.peak.y)}. ${causeText(ev.peak.cause, ev.peak.t)}`, ` Het drukst was het ${whereText(ev.peak.x, ev.peak.y)}. ${causeText(ev.peak.cause, ev.peak.t)}`); };
  if (ev.failed) {
    const where = whereText(main.x, main.y);
    const spots = ev.incidents.filter((i, k) => !ev.incidents.slice(0, k).some(o => dist(o.x, o.y, i.x, i.y) < 14));
    main.others = spots.filter(i => dist(i.x, i.y, main.x, main.y) >= 14);
    const more = main.others.length, what = L(`It got too crowded ${where}${more === 1 ? " and at one other spot" : more > 1 ? ` and at ${more} other spots` : ""}`, `Het werd te druk ${where}${more === 1 ? " en op één andere plek" : more > 1 ? ` en op ${more} andere plekken` : ""}`);
    // where it first went wrong, when that was elsewhere and earlier than the spot the card is about
    const first = ev.incidents[0], earlier = first && first.t < main.t && dist(first.x, first.y, main.x, main.y) >= 14;
    $("rwhy").textContent = `${what}. ${placementAdvice(ev)?.text || causeText(main.cause, main.t)}` + (earlier ? L(` It first went wrong ${whereText(first.x, first.y)}, at ${clockText(first.t / 60)}.`,
      ` Het ging eerder al mis ${whereText(first.x, first.y)}, om ${clockText(first.t / 60)}.`) : "");
    // The chosen incident represents a place across the whole evening, not the first or the peak.
    if (main !== first) {
      const index = ev.incidents.indexOf(main) + 1;
      $("rwhy").textContent += ev.incidents.some(i => i.aid)
        ? L(` Incident ${index} marks the area where the most people fainted without timely first aid.`,
          ` Incident ${index} markeert de plek waar de meeste mensen flauwvielen zonder tijdige hulp.`)
        : L(` Incident ${index} marks the area where the most people fainted over the whole event (${heads(unhelped(main))}).`,
          ` Rond incident ${index} vielen over de hele avond de meeste mensen flauw (${heads(unhelped(main))}).`);
    }
    // the same cause on the same spot as the evening before: the advice alone did not get the player there
    if (before && before.fail && before.fail[0] === fail[0] && dist(before.fail[1], before.fail[2], fail[1], fail[2]) < 10 && game.hints < siteHints().length)
      $("rwhy").textContent += L(" It went wrong there on your previous attempt. The bulb at the top right gives a hint for this site.", " Daar ging het de vorige avond ook mis. Het lampje rechtsboven geeft een aanwijzing voor dit terrein.");
  } else if (ev.stuck) {
    $("rwhy").textContent = clearanceReport(ev, budgetOf() - spent);
  } else if (actMiss?.flow.to === "@shelter") {
    const { flow, released, spawned, onTime } = actMiss;
    $("rwhy").textContent = L(`${heads(released - onTime)} of the ${heads(released)} people who left ${ev.places.get(flow.from).name} for shelter were still in the rain when it stopped at ${clockText(flow.target.at)}. `)
      + (spawned < released ? L("Every tent they could reach was full. Place another tent beside that field.") : L("Their tent was too far away. Place one beside that field, so they do not have to cross the creek."));
  } else if (actMiss) {
    const target = actMiss.flow.target;
    $("rwhy").textContent = actMiss.atStart ? missedStartText(ev, actMiss) : L(`${waveName(ev, actMiss.flow)}: ${heads(actMiss.onTime)} of the required ${fmt(target.people)} arrived by ${target.name} at ${clockText(target.at)}.`,
      `${waveName(ev, actMiss.flow)}: ${heads(actMiss.onTime)} van de vereiste ${fmt(target.people)} waren op tijd voor ${target.name} om ${clockText(target.at)}.`);
  } else if (fieldMiss) {
    const [id, a] = fieldMiss;
    $("rwhy").textContent = L(`${ev.places.get(id).name} closed with ${heads(a.missed)} visitors unable to enter. The audience limit was ${heads(a.limit)}.`)
      + (toolset().available.includes("screen") ? " " + L("A big screen elsewhere takes part of that crowd.") : "");
  } else if (train) {
    // whoever is still on the way to the train, or stands at its gate, when it leaves
    const missed = ev.routes.filter(r => r.flow.to === train.gate).reduce((n, r) => n + r.spawned - r.arrived, 0);
    $("rwhy").textContent = missed ? L(`When the ${clockText(train.at)} train left, ${heads(missed)} people were still on their way to the station.`, `Toen de trein van ${clockText(train.at)} vertrok, waren ${heads(missed)} mensen nog onderweg naar het station.`)
      : L(`All ${heads(ev.boarded)} passengers reached the station by ${clockText(train.at)}.`, `Alle ${heads(ev.boarded)} reizigers bereikten het station vóór ${clockText(train.at)}.`);
    if (!passed) {
      const late = ev.routes.filter(r => r.flow.to === train.gate && r.spawned > r.arrived)
        .sort((a, b) => (b.spawned - b.arrived) - (a.spawned - a.arrived))[0];
      if (late) $("rwhy").textContent += L(` Most still travelling on ${waveName(ev, late.flow)} · ${heads(late.spawned - late.arrived)}.`, ` De meesten waren nog onderweg op ${waveName(ev, late.flow)} · ${heads(late.spawned - late.arrived)}.`);
      else if (ev.peak.cause) $("rwhy").textContent += densest();
    }
  } else if (!passed) {
    // where to look first: the route that lost the most points, and the one where each visitor waited longest
    const wait = x => x.delay / Math.max(1, x.arrived), name = x => waveName(ev, x.flow).replace(" → ", " → ");
    const delay = x => L(`on average ${delayTime(delayPerArrival(x))} delay per visitor, mostly ${LOST_AT[x.lost.indexOf(Math.max(...x.lost))]}`, `gemiddeld ${delayTime(delayPerArrival(x))} vertraging per bezoeker, vooral ${LOST_AT[x.lost.indexOf(Math.max(...x.lost))]}`);
    const routes = ev.routes.filter(x => x.spawned), worst = routes.sort((a, b) => lossOf(b) - lossOf(a))[0];
    const slowest = routes.filter(x => x.arrived).sort((a, b) => wait(b) - wait(a))[0], away = worst.spawned - worst.arrived;
    const queue = worst.lost[0] > 0 && worst.lost[0] === Math.max(...worst.lost) && worst.queuePeak, passage = !base.week && base.id === "beurs" && passageAdvice();
    const advice = placementAdvice(ev, worst);
    if (advice) {
      if (advice.spot) game.failMark = { ...advice.spot, others: [] };
      $("rwhy").textContent = advice.text;
    } else if (queue) {
      game.failMark = { ...queue, others: [] };
      const place = ev.places.get(queue.place), left = budgetOf() - spent;
      $("rwhy").textContent = L(`${name(worst)} lost ${fmt(lossOf(worst))} points. At ${clockText(queue.t / 60)}, ${heads(queue.waiting)} people were waiting at ${place.name}.`, `${name(worst)} kostte ${fmt(lossOf(worst))} punten. Om ${clockText(queue.t / 60)} wachtten ${heads(queue.waiting)} mensen bij ${place.name}.`);
      $("rwhy").textContent += " " + queueAdvice(place, left);
    } else if (ev.crossing?.route === worst) {
      // The density record can be on a different route, or at a different
      // time. Open the measured interaction rather than inferring a cause.
      const c = ev.crossing, place = ev.places.get(c.place).name;
      game.failMark = { ...c, others: [] };
      $("rwhy").textContent = L(`${name(worst)} lost ${fmt(lossOf(worst))} points. At ${clockText(c.t / 60)}, ${heads(c.n)} people on that route slowed beside the queue at ${place}.`,
        `${name(worst)} kostte ${fmt(lossOf(worst))} punten. Om ${clockText(c.t / 60)} vertraagden daar ${heads(c.n)} mensen naast de rij bij ${place}.`);
      const tip = c.place === "eten" && foodQueueAdvice();
      if (tip) $("rwhy").textContent += " " + tip;
    } else $("rwhy").textContent =
      L(`Most points were lost on ${name(worst)}: ${worst.arrived ? delay(worst) : "nobody arrived"}${worst.arrived && away > worst.spawned * 0.05 ? `, and ${heads(away)} did not arrive` : ""}.`, `De meeste punten gingen verloren op ${name(worst)}: ${worst.arrived ? delay(worst) : "niemand kwam aan"}${worst.arrived && away > worst.spawned * 0.05 ? `, en ${heads(away)} kwamen niet aan` : ""}.`)
      + (slowest && slowest !== worst && wait(slowest) > wait(worst) * 1.5 ? L(` Your crowd waited longest on ${name(slowest)}: ${delay(slowest)}.`, ` Het langst wachtte je publiek op ${name(slowest)}: ${delay(slowest)}.`) : "")
      + (passage ? " " + passage : ev.peak.cause ? densest() : "");
  } else if (arrival) {
    const r = arrival.route, target = r?.flow.target;
    $("rwhy").textContent = !r
      ? L(`All ${arrival.need} arrival goals met.`, `Alle ${arrival.need} aankomstdoelen gehaald.`)
      : L(`${heads(r.onTime)} on time for ${target.name} at ${clockText(target.at)}. Goal: ${fmt(target.people)}.`,
          `${heads(r.onTime)} op tijd voor ${target.name} om ${clockText(target.at)}. Doel: ${fmt(target.people)}.`);
  } else if (base.custom) {
    $("rwhy").textContent = t.goal ? L("You beat the goal of this site.", "Je haalde het doel van dit terrein.") : L("Everyone got where they were going, and nobody fainted. Make your score the goal, so whoever plays your site must beat it.", "Iedereen kwam aan, en niemand viel flauw. Maak je score het doel: wie je terrein speelt, moet hem dan verslaan.");
  } else if (next) {
    $("rwhy").textContent = "";   // the boxes say what is next
  } else {
    const golds = TERRAINS.filter(x => medalRank(record(x.id).medal) >= medalRank("gold")).length;
    $("rwhy").textContent = L(`All ${TERRAINS.length} sites done. Gold or better: ${golds}/${TERRAINS.length}.`);
    if (golds) {
      const fulls = TERRAINS.filter(x => record(x.id).medal === "full").length;
      $("rwhy").textContent += L(` Full Capacity: ${fulls}/${TERRAINS.length}.`);
    }
  }
  if (helped && !ev.failed) $("rwhy").textContent += L(` First aid helped ${heads(helped)} visitors: −${fmt(ev.penalty)} points.`, ` De EHBO hielp ${heads(helped)} bezoekers: −${fmt(ev.penalty)} punten.`);
  const wasted = unusedEdges(game.net, ev).reduce((s, e) => s + edgeCost(game.net, e), 0);
  $("runused").hidden = wasted < 1; $("runused").textContent = L(`€ ${fmt(Math.round(wasted))} of paths was hardly used`, `€ ${fmt(Math.round(wasted))} aan paden werd nauwelijks gebruikt`);
  renderReview(ev);
  allRoutes = false; renderFlows();
  renderSpark(ev);
  $("next").textContent = next ? L("Next site", "Volgend terrein") : L("Pick a site", "Kies een terrein");
  $("next").onclick = () => next ? openTerrain(TERRAINS.indexOf(next)) : renderSites();
  $("next").hidden = base.custom || !passedAny(base.id);
  // a custom site: a safe evening that beats the goal can become the goal, and the site is one click away
  $("rgoalset").hidden = !base.custom || !valid || score <= (t.goal || 0);
  $("redit").hidden = !base.custom;
  if (base.custom) siteResult(ev, { score, spent, rho, passed, valid });
  // A won campaign evening keeps the ticket for the bigger crowds: the comparison, the parts, par and the clip go to the report.
  $(ladder ? "rspent" : "rgoal").after(...["rchange", "routeChange", "rparts", "rwhy", "rpar"].map($));
  if (ladder && !next) $("rgoal").after($("rwhy"));   // the last site: what the whole campaign came to
  (ladder ? $("useb") : $("next").parentElement).after($("rclip"));
  $(base.custom && passed ? "rpar" : "rplot").before($("rtries"));
  showMore(base, passed);
  showChallengeTicket(passed);
  const primary = ladder ? $("next").parentElement.firstElementChild : $(base.custom ? (!$("rgoalset").hidden ? "rgoalset" : "again") : passed ? "next" : "again");
  primary.parentElement.prepend(primary);
  const mark = game.failMark;
  if (mark) {
    $("again").after($("lookb"));
    const number = ev.incidents.indexOf(mark) + 1;
    const label = number ? L(`See incident ${number}`, `Bekijk incident ${number}`)
      : mark.waiting ? L("See queue", "Bekijk de rij")
      : mark.route && mark.n ? L("See delay", "Bekijk de vertraging") : L("See crowd", "Bekijk de drukte");
    $("lookb").textContent = label + " · " + clockText(mark.t / 60);
  } else {
    $("useb").before($("lookb"));
    $("lookb").textContent = L("See the spot", "Bekijk de plek");
  }
  setMode("result");
  // the spot the card names is on screen: a player who zoomed in elsewhere is taken there
  if (mark) {
    const { x, y } = mark, at = onScreen(x, y);
    const nearEdge = !at || at[0] < 100 || at[1] < 110 || at[0] > innerWidth - 100 || at[1] > innerHeight - 100;
    if (mark.waiting || mark === ev.stuck || nearEdge || view3d.api.cam.dist < 65) view3d.api.aim(x, y, 85);
  } else {
    view3d.api.overview();
  }
  placeTicket(mark);
  primary.focus({ preventScroll: true });
}

// A part tried by itself: how that part went, on the same ticket. It is practice, so nothing is kept.
function showPart() {
  const ev = game.ev, parts = partsOf(game.terrain), k = game.part, p = parts[k], stat = partStats(ev)[k], last = game.partPoints[k];
  const scale = ev.terrain.crowdScale || 1;
  const main = stat.hurt[0], fainted = stat.hurt.reduce((n, i) => n + i.count, 0), clock = s => clockText(s / 60);
  // too slow: the part stayed under what it is held against
  const { have, need, train } = partScore(ev, k), slow = !main && !!need && have < need;
  sound.play(main || slow ? "fail" : "win");
  $("result").classList.add("part"); $("result").classList.toggle("fail", !!main || slow); $("result").classList.toggle("unsafe", !!main);
  $("result").classList.remove("fullcap");
  showMore(game.terrain, false);
  $("report").open = false;
  $("result").scrollTop = 0;
  $("rtitle").textContent = main ? L("Not safe!", "Niet veilig!") : slow ? L("Too slow!", "Te langzaam!") : need ? L("Safe and smooth", "Veilig en vlot") : L("Safe", "Veilig");
  $("rscore").textContent = L(`${p.name} · practice, does not count`, `${p.name} · oefening, telt niet mee`);
  $("rgoalv").innerHTML = !need ? L(`<b>${fmt(have)}</b> points`, `<b>${fmt(have)}</b> punten`)
    : L(`<b>${fmt(have)}</b> of ${train ? "at least " : ""}${fmt(need)} ${train ? "on time" : "points"}`,
      `<b>${fmt(have)}</b> van ${train ? "minstens " : ""}${fmt(need)} ${train ? "op tijd" : "punten"}`);
  $("rgap").textContent = main ? L("does not count", "telt niet") : !need ? "" : have >= need
    ? L(`${fmt(have - need)} above ${train ? "the goal" : "the guide score"}`, `${fmt(have - need)} boven ${train ? "het doel" : "de richtscore"}`)
    : L(`${fmt(need - have)} short`, `${fmt(need - have)} tekort`);
  $("rgoalbar").style.width = need ? Math.max(0, Math.min(100, have / need * 100)) + "%" : main ? "0%" : "100%";
  game.partPoints[k] = { scale, points: stat.points };
  const busy = ev.peak.rho >= JAM && ev.peak.cause;
  let why;
  if (main) {
    main.others = stat.hurt.filter(i => dist(i.x, i.y, main.x, main.y) >= 14);
    why = L(`At ${clock(main.t)} it got too crowded ${whereText(main.x, main.y)}.`,
      `Om ${clock(main.t)} werd het te druk ${whereText(main.x, main.y)}.`)
      + (fainted ? L(` This phase: ${heads(fainted)} fainted.`, ` Deze fase: ${heads(fainted)} flauwgevallen.`) : "") + " " + causeText(main.cause, main.t);
  } else {
    // the busiest spot of a slow part gets the advice a failed evening gets, and its mark on the map
    why = busy ? L(`${slow ? "It" : "Nobody fainted. It"} was busiest ${whereText(ev.peak.x, ev.peak.y)}: ${rhoText(ev.peak.rho)} at ${clock(ev.peak.t)}.`,
      `${slow ? "Het" : "Niemand viel flauw. Het"} was het drukst ${whereText(ev.peak.x, ev.peak.y)}: ${rhoText(ev.peak.rho)} om ${clock(ev.peak.t)}.`) + (slow ? " " + causeText(ev.peak.cause, ev.peak.t) : "")
      : slow ? L("Nobody fainted, but people lost time on the way. The routes show where.", "Niemand viel flauw, maar onderweg ging tijd verloren. De routes laten zien waar.") : L("Nobody fainted, and it never got busy.", "Niemand viel flauw en het werd nergens druk.");
  }
  if (!train && last?.scale === scale && last.points !== stat.points) why = L(`Last time this part scored ${fmt(last.points)} points. `, `Dit onderdeel leverde vorige keer ${fmt(last.points)} punten op. `) + why;
  // what the part does not show: trouble from before it
  if (ev.failed && ev.failed.t < p.t0 * 60) why = L(`Mind: before this part, at ${clock(ev.failed.t)}, people already fainted ${whereText(ev.failed.x, ev.failed.y)}. `, `Let op: vóór dit onderdeel vielen om ${clock(ev.failed.t)} al mensen flauw ${whereText(ev.failed.x, ev.failed.y)}. `) + why;
  $("rwhy").textContent = why;
  const mark = game.failMark = main || (busy && slow ? { ...ev.peak, others: [] } : null);
  if (main || slow) game.weak = k; else if (game.weak === k) game.weak = null;
  const next = parts[k + 1];
  $("pnext").hidden = !next || !!main;
  if (next) $("pnext").textContent = L(`Play on: ${next.name}`, `Speel verder: ${next.name}`);
  const primary = $(main || slow ? "again" : next ? "pnext" : "whole");
  primary.parentElement.prepend(primary);
  setMode("result");
  if (mark) view3d.api.aim(mark.x, mark.y, 85); else view3d.api.overview();
  placeTicket(mark);
  primary.focus({ preventScroll: true });
}

// Where a point of the site is on the screen, or null when it is behind the camera.
const onScreen = (x, y) => view3d.api.screen(x, y);
// Keep the ticket off the spots where the evening failed, and off the design: at the side farthest from the spot when
// that leaves every spot free, else in the middle, at the far edge or at the near side. With the report open it goes back to the middle (see the stylesheet).
function placeTicket(spot, card = $("result")) {
  const at = spot && onScreen(spot.x, spot.y);
  card.dataset.side = "";
  if (!at) return;
  const [sx, sy] = at, edge = onScreen(spot.x + 5, spot.y), r = (edge ? Math.hypot(edge[0] - sx, edge[1] - sy) : 0) + 14, { width: w, height: h } = card.getBoundingClientRect(), m = 16;
  const free = (x, y) => [spot, ...spot.others].every(o => { const p = onScreen(o.x, o.y); return !p || p[0] + r < x || p[0] - r > x + w || p[1] + r < y || p[1] - r > y + h; });
  const cx = (innerWidth - w) / 2, cy = (innerHeight - h) / 2;
  const right = ["right", innerWidth - w - m, cy], left = ["left", m, cy], [far, near] = sx < innerWidth / 2 ? [right, left] : [left, right];
  const spots = [far, ["", cx, cy], sy < innerHeight / 2 ? ["bottom", cx, innerHeight - h - m] : ["top", cx, room().t + m], near];
  card.dataset.side = (spots.find(([, x, y]) => free(x, y)) || spots[1])[0];
}

// "Bekijk de plek": hide the ticket and zoom in on where it went wrong, where people got stuck, or on the busiest spot.
// The ticket and its close-up show the same crowd at the time of the measurement.
let look = null, usage = false;
function lookAtSpot(on, spot) {
  const ev = game.ev;
  look = on ? spot || game.failMark || ev.stuck || ev.peak : null;
  $("result").hidden = on; $("look").hidden = !on;
  usage = false;
  if (on) {
    $("nextspot").hidden = !look.down || !ev.blame?.others?.length;
    $("leadup").hidden = !look.t;
    $("editspot").hidden = false;
    $("lookwhat").textContent = look === ev.stuck && !look.waiting ? L("The last people were still walking here", "Hier liepen de laatste mensen nog")
      : look.route && look.n ? crossingText(ev)
      : look.files ? L(`${clockText(look.t / 60)} · ${heads(look.waiting)} waiting ${whereText(look.x, look.y)}`)
      : look.waiting ? L(`${clockText(look.t / 60)} · ${heads(look.waiting)} waiting at ${ev.places.get(look.place).name}`, `${clockText(look.t / 60)} · ${heads(look.waiting)} wachtenden bij ${ev.places.get(look.place).name}`)
      : look.shot ? `${clockText(look.t / 60)} · ${look.down ? L("Dangerous crowding", "Gevaarlijke drukte") : L("Crowd density", "Drukte")} · ${rhoText(look.rho)}` : L("The busiest spot of the event", "De drukste plek van de avond");
    if (look === ev.blame && look !== ev.incidents[0]) {
      const number = ev.incidents.indexOf(look) + 1;
      const first = clockText(ev.incidents[0].t / 60), peak = clockText(ev.peak.t / 60);
      $("lookwhat").textContent = `Incident ${number} · ${clockText(look.t / 60)} · ${rhoText(look.rho)}`
        + L(` · First incident ${first} · Peak density ${peak}`, ` · Eerste incident ${first} · Piekdrukte ${peak}`);
    }
    view3d.api.aim(look.x, look.y, look.waiting || look === ev.stuck ? 76 : 55);
  } else {
    view3d.api.overview();
    placeTicket(game.failMark);
  }
}
$("more").onclick = () => { allRoutes = !allRoutes; renderFlows(); };
$("lookb").onclick = () => lookAtSpot(true);
$("nextspot").onclick = () => {
  const { blame } = game.ev, spots = [blame, ...blame.others];
  lookAtSpot(true, spots[(spots.indexOf(look) + 1) % spots.length]);
};
$("spots").onclick = e => { const b = e.target.closest("button"); if (b) lookAtSpot(true, sparkSpots[+b.dataset.i]); };
// "Padgebruik": the whole terrain with every path drawn by how often it was walked.
$("useb").onclick = () => showPathUse(game.ev);
$("flows").onclick = e => {
  const b = e.target.closest("[data-route]");
  if (b) showPathUse(game.ev.routes[Number(b.dataset.route)]);
};
function showPathUse(source) {
  usage = source; look = null;
  $("leadup").hidden = true;
  $("nextspot").hidden = true;
  $("editspot").hidden = true;
  $("result").hidden = true; $("look").hidden = false;
  $("lookwhat").textContent = source.flow ? waveName(game.ev, source.flow) + " · " + L("path crossings", "keer over dit pad") : L("How often each path was chosen", "Hoe vaak elk pad gekozen werd");
  view3d.api.overview();
}
$("lastUse").onclick = () => {
  const button = $("lastUse");
  button.setAttribute("aria-pressed", button.getAttribute("aria-pressed") !== "true" ? "true" : "false");
};
// The evening again from shortly before that moment. It starts slowly whatever pace the player uses, because Auto and Fast
// rush through it. About half of the crowd at a dangerous spot arrives in these 90 seconds, 18 minutes on the evening clock.
const LEAD_UP = 90;
$("leadup").onclick = () => {
  const event = game.ev, spot = look, mark = game.failMark;
  const cam = { cx: view.cx, cy: view.cy, zoom: view.zoom, yaw: view.yaw, tilt: view.tilt };
  startEvening(null);
  if (game.mode !== "evening") return;
  game.replay = { event, spot, mark, cam };
  view.cx = spot.x; view.cy = spot.y;
  view.zoom = Math.max(view.zoom, 12 / view.S0);
  applyCamera();
  setSpeed("slow", false);
  seekTo(spot.t - LEAD_UP);
};
// Return to the original event whether the replay finishes or the player stops it.
function restoreAfterReplay() {
  const { event, mark, cam } = game.replay;
  Object.assign(view, cam);
  applyCamera();
  game.ev = event;
  game.failMark = mark;
}
function finishReplay() {
  if (game.replay.broke) { showBreak(); return; }
  const { spot } = game.replay;
  restoreAfterReplay();
  setMode("result");
  lookAtSpot(true, spot);
}
$("lookback").onclick = () => lookAtSpot(false);
$("editspot").onclick = () => {
  const { x, y } = look;
  if (look !== game.failMark && !game.failMark?.others?.includes(look)) {
    game.failMark = { ...look, others: [] };
  } else if (game.failMark?.others?.includes(look)) {
    const { others, ...first } = game.failMark;
    game.failMark = { ...look, others: [first, ...others.filter(o => o !== look)] };
  }
  stopEvening();
  view.cx = x; view.cy = y;
  view.zoom = Math.max(view.zoom, 14 / view.S0);
  applyCamera();
};

const HALO = 'stroke="#f6f0e4" stroke-width="3" paint-order="stroke"';   // keeps chart labels readable over the line
// The busiest cell every 15 s, with the three busiest spots numbered on the line and listed below it. A failed evening
// puts the failure spot first; its last window (the one still filling when the evening ended) is part of the line.
let sparkSpots = [];
function renderSpark(ev) {
  const SW = 496, all = ev.failed ? [...ev.log, ev.logMax] : ev.log, d = all.length > 1 ? all : [0, 0], top = Math.max(4.5, ...d);
  const x = i => i / (d.length - 1) * SW, y = v => 66 - v / top * 52;
  const line = d.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const first = ev.blame || ev.peak;
  sparkSpots = [first, ...ev.spots.filter(s => dist(s.x, s.y, first.x, first.y) >= 12).sort((a, b) => b.rho - a.rho)].slice(0, 3);
  const dots = sparkSpots.map((s, i) => { const px = x(Math.min(d.length - 1, s.t / 15)), py = y(s.rho);
    return `<circle cx="${px}" cy="${py}" r="7" fill="${i ? "#f6f0e4" : "#ff5a3c"}" stroke="#17191e" stroke-width="1.5"/><text x="${px}" y="${py + 3.5}" text-anchor="middle" font-size="10" font-weight="800" fill="#17191e">${i + 1}</text>`; }).join("");
  $("spots").innerHTML = sparkSpots.map((s, i) => `<button data-i="${i}"><b>${i + 1}</b>${whereText(s.x, s.y)} · ${clockText(s.t / 60)} · ${rhoText(s.rho)}</button>`).join("");
  const dangerText = L(`dangerous · ${DANGER * ROOM} p/m² · for 12 min`, `gevaarlijk · ${DANGER * ROOM} p/m² · 12 min lang`);
  // the programme under the line: each show as a bar, named when there is room; a show's end is when its audience moves
  const xm = m => Math.min(SW, m * 4 / (d.length - 1) * SW);
  const shows = game.terrain.shows.filter(sh => sh.t0 * 4 < d.length).map(sh => {
    const x0 = xm(sh.t0), w = xm(sh.t1) - x0, cut = sh.t1 * 4 >= d.length - 1, name = (cut || sh.name.length * 5.2 < w - 4) && x0 > 30 && x0 + w < SW - 30 + (cut ? 30 : 0);
    return `<rect x="${x0}" y="68" width="${w}" height="4" rx="2" fill="${sh.color || "#e0457b"}" opacity=".8"/>${name ? `<text x="${cut ? x0 : x0 + w / 2}" y="82" text-anchor="${cut ? "start" : "middle"}" font-size="9" fill="#6d6658">${sh.name}</text>` : ""}`;
  }).join("");
  $("spark").innerHTML = `<line x1="0" x2="${SW}" y1="${y(DANGER)}" y2="${y(DANGER)}" stroke="#d63d20" stroke-dasharray="4 4" stroke-width="1.5"/>
    <text x="0" y="${y(DANGER) - 4}" font-size="10" fill="#d63d20" ${HALO}>${dangerText}</text>
    <polygon points="0,66 ${line} ${SW},66" fill="rgba(255,90,60,.2)"/>
    <polyline points="${line}" fill="none" stroke="#17191e" stroke-width="2"/>
    ${dots}
    ${shows}
    <text x="0" y="82" font-size="10" fill="#6d6658">${clockText(0)}</text><text x="${SW}" y="82" text-anchor="end" font-size="10" fill="#6d6658">${clockText(ev.t / 60)}</text>`;
}

// A record opens the layout (and crowd scale) that set it, as one step you can undo: from the ticket or from the terrain list.
function openRecord(k) {
  const saved = k === "limit" ? bestLimit(game.terrain.id) : recordNet(record(game.terrain.id), k);
  const json = typeof saved === "string" ? saved : saved?.net;
  const scale = typeof saved === "object" && saved?.scale ? saved.scale : 1;
  openDesign(json, L(`The design of your "${RECORD_NAMES[k]}" record is back. You can undo this.`, `Het ontwerp van je record "${RECORD_NAMES[k]}" ligt er weer. Ongedaan maken kan.`), scale);
}
function openDesign(json, text, scale = null) {
  const net = loadNetwork(game.terrain, json);
  if (!net) { refuse(L("This saved design no longer fits this site.", "Dit opgeslagen ontwerp past niet meer op dit terrein.")); return; }
  game.undo.push(snapshotState()); game.redo = [];
  const prevHints = siteHints();
  game.net = net;
  if (scale && !game.terrain.custom) game.crowdScale = clampCrowdScale(game.terrain, scale);
  syncHints(prevHints);
  game.ev = null; setMode("build"); changed();
  toast(text, true);
}
$("rtries").onclick = e => { const b = e.target.closest("button.rec"); if (b && !b.disabled) openRecord(b.dataset.k); };
// Your last attempts at this site as dots: cost normalised against par at each run's crowd scale across,
// normalised score up, a bigger dot for a calmer evening, filled when it passed.
function renderTries(tries, t) {
  const pts = tries.filter(x => x.cost !== undefined).map(x => {
    const s = x.scale || 1, parAt = medalBudget(t, "platinum", s) || t.par.cost;
    return { ...x, nx: x.cost * t.par.cost / parAt, ny: x.score / goalGrowth(t, s) };
  });
  if (pts.length < 2) { $("rplot").innerHTML = ""; return; }
  const PW = 186, PH = 74, costs = [...pts.map(x => x.nx), t.par.cost], scores = pts.map(x => x.ny);
  if (t.goal) scores.push(t.goal);
  const c0 = Math.min(...costs) * 0.95, c1 = Math.max(...costs) * 1.05, s0 = Math.min(...scores) * 0.95, s1 = Math.max(...scores) * 1.03;
  const x = c => 4 + (c - c0) / (c1 - c0 || 1) * (PW - 8), y = s => PH - 4 - (s - s0) / (s1 - s0 || 1) * (PH - 8);
  const dots = pts.map((p, i) => { const last = i === pts.length - 1, r = 2.5 + 3 * Math.max(0, Math.min(1, (6 - p.rho) / 4));
    return `<circle cx="${x(p.nx).toFixed(1)}" cy="${y(p.ny).toFixed(1)}" r="${r.toFixed(1)}" fill="${last ? "#f6f0e4" : p.passed ? "#17191e" : "none"}" stroke="#17191e" stroke-width="1.3"/>`; }).join("");
  $("rplot").innerHTML = `<div class="kicker">${L("Attempts", "Pogingen")} · ${L("Cost vs par → scaled score")}</div><svg viewBox="0 0 ${PW} ${PH}">
    ${t.goal ? `<line x1="0" x2="${PW}" y1="${y(t.goal)}" y2="${y(t.goal)}" stroke="rgba(23,25,30,.45)" stroke-dasharray="3 3"/><text x="${PW - 2}" y="${y(t.goal) - 3}" font-size="8" fill="#17191e" text-anchor="end">${L("goal", "doel")}</text>` : ""}
    <line x1="${x(t.par.cost)}" x2="${x(t.par.cost)}" y1="0" y2="${PH}" stroke="rgba(23,25,30,.45)" stroke-dasharray="3 3"/>
    <text x="${x(t.par.cost) + 3}" y="${t.goal && y(t.goal) < PH / 2 ? PH - 3 : 9}" font-size="8" fill="#17191e">par</text>${dots}</svg>`;
}

// The site's best safe evenings on the ticket, sorted by €/visitor, crowd, score or calm; each reopens its design and scale.
let boardSort = "eff", boardView = [];
function renderBoard() {
  boardView = bestRuns(boardOf(game.terrain.id), boardSort);
  const sorts = [["eff", "€/p"], ["crowd", "%"], ["score", "score"], ["calm", L("calm", "rust")]].map(([k, label]) => `<button data-s="${k}" class="${k === boardSort ? "on" : ""}">${label}</button>`).join("");
  $("rboard").innerHTML = boardView.length
    ? `<div class="kicker">${L("Best runs", "Beste avonden")} <span class="sorts">${sorts}</span></div>` + boardView.map((b, i) => {
      const sc = b.scale || 1, m = b.medal && medalOf(b.medal);
      const epv = fmtPerVisitor(costPerVisitor(b.cost, game.terrain, sc));
      return `<button class="rec" data-b="${i}" title="${L("Open this design", "Open dit ontwerp")}"><span>${i + 1}. € ${fmt(b.cost)} · ${scaleText(sc)}<small>${m ? m.name + " · " : ""}${rhoText(b.rho)}</small></span><b>${epv}</b></button>`;
    }).join("")
    : "";
}
$("rboard").onclick = e => {
  const s = e.target.closest("button[data-s]"), b = e.target.closest("button[data-b]");
  if (s) { boardSort = s.dataset.s; renderBoard(); }
  else if (b) {
    const entry = boardView[+b.dataset.b];
    openDesign(entry.net, L("That design is back. You can undo this.", "Dat ontwerp ligt er weer. Ongedaan maken kan."), entry.scale || 1);
  }
};
