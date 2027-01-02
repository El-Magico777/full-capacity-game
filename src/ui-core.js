"use strict";

// State, storage, tools, medals and crowd scaling, and switching site and screen.

const $ = id => document.getElementById(id);
const ICON_PLAY = '<svg class="ico" viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>';
const ICON_PAUSE = '<svg class="ico" viewBox="0 0 24 24"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
const SPEED_BASE = 3;          // simulated seconds per real second at 1×

// The page is written in English. In Dutch every element takes its data-nl text, data-nl-title and data-nl-label.
document.documentElement.lang = LANG;
if (LANG === "nl") for (const el of document.querySelectorAll("[data-nl], [data-nl-title], [data-nl-label]")) {
  if (el.dataset.nl) el.innerHTML = el.dataset.nl;
  if (el.dataset.nlTitle) el.title = el.dataset.nlTitle;
  if (el.dataset.nlLabel) el.setAttribute("aria-label", el.dataset.nlLabel);
}

const store = (() => {
  const MISSING = Symbol("missing");
  const cache = new Map();
  let cacheLen = -1;
  const sync = () => {
    try {
      const len = localStorage.length;
      if (len !== cacheLen) { cache.clear(); cacheLen = len; }
    } catch { cache.clear(); cacheLen = -1; }
  };
  if (typeof addEventListener === "function") {
    addEventListener("storage", () => { cache.clear(); cacheLen = -1; });
  }
  const isQuotaError = e => !!e && (e.name === "QuotaExceededError" || e.name === "NS_ERROR_DOM_QUOTA_REACHED" || e.code === 22 || e.code === 1014);
  const isExpendable = k => k === "cc2-steps" || k.startsWith("cc2-brd-");
  const removeKey = k => {
    try { localStorage.removeItem(k); cache.delete(k); cacheLen = localStorage.length; } catch {}
  };
  const writeRaw = (k, raw) => {
    localStorage.setItem(k, raw);
    cacheLen = localStorage.length;
  };
  const tryEvictAndWrite = (key, realKey, raw) => {
    // Never evict anything to save expendable history (undo steps or run boards).
    if (isExpendable(key) || isExpendable(realKey)) return false;
    // 1. Evict undo/redo history first (largest single expendable key).
    if (localStorage.getItem("cc2-steps") !== null) {
      removeKey("cc2-steps");
      try { writeRaw(realKey, raw); return true; } catch (e) { if (!isQuotaError(e)) return false; }
    }
    // 2. Trim or evict run boards (cc2-brd-*): other sites first (largest first), current site last.
    let curBrd = "";
    try { if (game.terrain) curBrd = `cc2-brd-${game.terrain.id}`; } catch {}
    const boards = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("cc2-brd-") && k !== realKey) {
        boards.push({ k, size: (localStorage.getItem(k) || "").length, current: k === curBrd });
      }
    }
    boards.sort((a, b) => (a.current - b.current) || (b.size - a.size));
    // First trim large boards down to their top 3 entries; if still short of space, remove them.
    for (const b of boards) {
      try {
        const arr = JSON.parse(localStorage.getItem(b.k) || "null");
        if (Array.isArray(arr) && arr.length > 3) {
          writeRaw(b.k, JSON.stringify(arr.slice(0, 3)));
          cache.delete(b.k);
          try { writeRaw(realKey, raw); return true; } catch (e) { if (!isQuotaError(e)) return false; }
        }
      } catch {}
    }
    for (const b of boards) {
      removeKey(b.k);
      try { writeRaw(realKey, raw); return true; } catch (e) { if (!isQuotaError(e)) return false; }
    }
    return false;
  };
  return {
    aside: null,   // while a challenge is played: where what is kept of its site goes instead, by key (ui-challenge.js)
    get(key, fallback) {
      try {
        sync();
        const realKey = this.aside?.[key] || key;
        if (cache.has(realKey)) {
          const hit = cache.get(realKey);
          return hit === MISSING ? fallback : hit;
        }
        const v = localStorage.getItem(realKey);
        if (!v) { cache.set(realKey, MISSING); return fallback; }
        const parsed = JSON.parse(v);
        cache.set(realKey, parsed);
        return parsed;
      } catch { return fallback; }
    },
    set(key, value) {
      try {
        sync();
        const realKey = this.aside?.[key] || key, raw = JSON.stringify(value);
        try { writeRaw(realKey, raw); }
        catch (e) { if (this.aside || !isQuotaError(e) || !tryEvictAndWrite(key, realKey, raw)) return false; }
        // Cache immutable primitives directly; invalidate objects/arrays so caller mutations never alias the cache.
        if (value === null || typeof value !== "object") cache.set(realKey, value);
        else cache.delete(realKey);
        return true;
      } catch { return false; }
    },
  };
})();

// A plaza is a tool per size, like the widths of a path: its tile shows what that size takes and costs.
const plazaTool = (size, name) => ({ name, size, sub: `${perHour(PLAZAS[size].cap)} · € ${fmt(PLAZAS[size].price)}`, kind: "node",
  tip: L(`Click a junction: a round plaza of ${PLAZAS[size].r * 2} m where everyone walks anticlockwise around the island, like on a roundabout. Crossing flows no longer run into each other. This size carries about ${fmt(PLAZAS[size].cap * PER_HOUR)} people per hour.`, `Klik op een kruising: een rond plein van ${PLAZAS[size].r * 2} m waar iedereen tegen de klok in om het eiland loopt, net als op een rotonde. Kruisende stromen lopen niet meer tegen elkaar op. Deze maat kan zo'n ${fmt(PLAZAS[size].cap * PER_HOUR)} mensen per uur aan.`) });
// The tiles quote numbers of people, so they are made again when the crowd scale changes (useHeads).
const makeTools = () => ({
  alley: { name: L("Alley", "Steeg"), sub: perHour(KINDS.alley.cap) + " · € 25/m", kind: "path", tip: L("2 m wide: cheap, and it fits where a path does not. Over " + fmt(KINDS.alley.cap * PER_HOUR) + " people per hour in one direction; people coming the other way only just get past. Click a path to make it an alley.", "2 m breed: goedkoop, en het past waar een pad niet tussen past. Ruim " + fmt(KINDS.alley.cap * PER_HOUR) + " mensen per uur in één richting; tegenliggers komen er maar net langs elkaar. Klik op een pad om er een steeg van te maken.") },
  narrow: { name: L("Path", "Pad"), sub: perHour(KINDS.narrow.cap) + " · € 40/m", kind: "path", tip: L("3 m wide: about " + fmt(KINDS.narrow.cap * PER_HOUR) + " people per hour in one direction. Drag from an entrance to a destination. Where paths touch, a junction appears by itself. Click to narrow a path. If it has a divider, confirm with Narrow.", "3 m breed: zo'n " + fmt(KINDS.narrow.cap * PER_HOUR) + " mensen per uur in één richting. Sleep van een ingang naar een bestemming. Waar paden elkaar raken, ontstaat vanzelf een kruising. Klik om een pad smaller te maken. Staat er een scheiding, bevestig dan met Smaller.") },
  wide: { name: L("Wide path", "Breed pad"), sub: perHour(KINDS.wide.cap) + " · € 90/m", kind: "path", tip: L("6 m wide, so twice as many people at once: about " + fmt(KINDS.wide.cap * PER_HOUR) + " per hour in one direction. Click a path to make it wide.", "6 m breed, dus twee keer zoveel mensen tegelijk: zo'n " + fmt(KINDS.wide.cap * PER_HOUR) + " per uur in één richting. Klik op een pad om het breed te maken.") },
  boulevard: { name: "Boulevard", sub: perHour(KINDS.boulevard.cap) + " · € 150/m", kind: "path", tip: L("9 m wide: about " + fmt(KINDS.boulevard.cap * PER_HOUR) + " people per hour in one direction, or " + fmt(150 * PER_HOUR) + " there and " + fmt(150 * PER_HOUR) + " back, mixed. Click a path to make it a boulevard.", "9 m breed: zo'n " + fmt(KINDS.boulevard.cap * PER_HOUR) + " mensen per uur in één richting, of " + fmt(150 * PER_HOUR) + " heen en " + fmt(150 * PER_HOUR) + " terug door elkaar. Klik op een pad om er een boulevard van te maken.") },
  shelter: { name: L("Shelter tent", "Schuiltent"), sub: "€ " + fmt(3500), kind: "ground", tip: L("Click an open spot near a path. Then drag a short path to the white dot of the tent. A tent holds " + heads(120) + " people. When it starts to rain, the crowd runs to the nearest tent with room left. Whoever finds no room stays in the rain and does not count.", "Klik op een open plek bij een pad. Sleep dan een kort pad naar de witte stip van de tent. Een tent biedt plek aan " + heads(120) + " mensen. Begint het te regenen, dan rent het publiek naar de dichtstbijzijnde tent waar nog plek is. Wie nergens terechtkan, blijft in de regen staan en telt niet mee.") },
  toilet: { name: L("Toilets", "Toiletten"), sub: "€ " + fmt(2500) + L(" · 6 toilets", " · 6 wc's"), kind: "ground", tip: L("Click an open spot near a path. Then drag a short path to the white dot. Click a toilet block to turn it round. People go to the toilets they can reach fastest, queue included.", "Klik op een open plek bij een pad. Sleep dan een kort pad naar de witte stip. Klik op een toiletblok om het om te draaien. Mensen gaan naar de toiletten die het snelst te bereiken zijn, rij meegerekend.") },
  stall: { name: L("Food stall"), sub: "€ " + fmt(PRICES.stall) + L(` · ${STALL_COUNTERS} counters`), kind: "ground", tip: L("Click an open spot near a path. Then drag a short path to the white dot. Whoever is on the way to a food court eats here instead when that is quicker, queue included. It takes extra counters and queue pens too.") },
  screen: { name: L("Big screen"), sub: "€ " + fmt(PRICES.screen) + ` · ${SCREEN_FIELD.across} × ${SCREEN_FIELD.deep} m`, kind: "ground", tip: L("It shows the nearest stage, so part of that crowd can watch here instead. Use it when the field at the stage gets too full.") },
  counter: { name: L("Extra counter", "Extra balie"), sub: "€ 900", kind: "facility", tip: L("Click an entrance, food court or toilet block: one more counter, scan gate or cabin, up to three. Remove (or right-click) takes one away.", "Klik op een ingang, eetplein of toiletblok: een balie, scanpoort of cabine erbij, tot drie. Weghalen (of rechtsklik) haalt er één weg.") },
  zigzag: { name: L("Queue pen"), sub: "€ " + fmt(PRICES.pen / HEADS * 100) + L(" per 100 people"), kind: "pen", tip: L("Drag beside a path: the longer and deeper the pen, the more people it holds. Click for a pen of the usual size. It takes the queue of the nearest counters off the path. Put a second pen behind it when it fills up: the line goes on in there.") },
  oneway: { name: L("One-way", "Eenrichting"), sub: "€ 6/m", kind: "edge", tip: L("The arrow shows which way stays open. Click to set it, reverse it or allow both ways again.", "De pijl laat zien welke kant openblijft. Klik om die richting te kiezen, om te keren of weer beide kanten toe te staan.") },
  divider: { name: L("Divider", "Scheiding"), sub: "€ 30/m", kind: "edge", tip: L("Click a path of 6 m or wider: crowd barriers along its length. Everyone keeps right; oncoming people no longer get in the way. But each direction only has its own side. Click again to shift the divider one lane. Check the split before you click.", "Klik op een pad van 6 m of breder: dranghekken in de lengte. Iedereen houdt rechts; tegenliggers hinderen niet meer. Maar elke richting heeft alleen zijn eigen kant. Klik nog eens om het hek een strook te verplaatsen. Bekijk de verdeling vóór je klikt.") },
  smallplaza: plazaTool("small", L("Small plaza", "Klein plein")), plaza: plazaTool("medium", L("Plaza", "Plein")), largeplaza: plazaTool("large", L("Large plaza", "Groot plein")),
  dose: { name: L("Metering gate", "Doseerhek"), sub: "€ " + fmt(1200), kind: "edge", tip: L("Choose a rate per hour and click a path. Check the arrow. A high setting can overload the stretch ahead. A low one can fill the waiting area. To change the rate, select another and click the gate. Click with the same rate to reverse it, then again to remove it.", "Kies het aantal per uur en klik op een pad. Controleer de pijl. Een hoge stand kan het pad erna overbelasten. Bij een lage stand kan de wachtrij vollopen. Kies een ander tempo en klik op het hek om het aan te passen. Klik bij hetzelfde tempo om het hek te keren en nog eens om het weg te halen.") },
  sign: { name: L("Sign", "Bord"), sub: "€ 400", kind: "edge", tip: L("Click a path: a sign that points out this route. People choose it sooner, even if it is a bit longer.", "Klik op een pad: een bord dat deze route aanwijst. Mensen kiezen hem eerder, ook als hij wat langer is.") },
  bridge: { name: L("Footbridge", "Loopbrug"), sub: perHour(KINDS.bridge.cap) + " · € 220/m", kind: "path", tip: L("Drag over water or over another path. Whoever walks under it hinders nobody walking over it. 3 m wide: about " + fmt(KINDS.bridge.cap * PER_HOUR) + " people per hour in one direction.", "Sleep over water of over een ander pad heen. Wie eronder loopt, hindert niemand die erover loopt. 3 m breed: zo'n " + fmt(KINDS.bridge.cap * PER_HOUR) + " mensen per uur in één richting.") },
  widebridge: { name: L("Wide bridge", "Brede brug"), sub: perHour(KINDS.widebridge.cap) + " · € 420/m", kind: "path", tip: L("A footbridge of 6 m: twice as many people as over a plain one, and a divider fits on it. Click a footbridge to make it wide.", "Een loopbrug van 6 m: twee keer zoveel mensen als over een gewone, en er past een scheiding op. Klik op een loopbrug om hem breed te maken.") },
  ferry: { name: KINDS.ferry.name, sub: L(`${heads(FERRY.rows * FERRY.files)}/trip · € ${KINDS.ferry.price}/m`), kind: "path", tip: L("Drag across the harbour. The boat stops at both ends. A wide path lets up to 80 people board at once. A 3 m path lets 32 aboard.") },
  stairs: { name: KINDS.stairs.name, sub: perHour(KINDS.stairs.cap) + " · € " + KINDS.stairs.price + "/m", kind: "path", tip: L("Drag 10 to 25 m over water or another path. Steps slow people down. One in five visitors needs a route without steps, for example to push a pram.") },
  tunnel: { name: "Tunnel", sub: perHour(KINDS.tunnel.cap) + " · € 320/m", kind: "path", tip: L("Drag under a building, an audience field, water or another path. Expensive, but you get where no path can. Whoever walks in only shows again at the exit.", "Sleep onder een gebouw, een publieksveld, water of een ander pad door. Duur, maar je komt waar geen pad kan komen. Wie erin loopt zie je pas weer bij de uitgang.") },
  ehbo: { name: L("First-aid post", "EHBO-post"), sub: "€ " + fmt(2000), kind: "post", tip: L("Click right beside a path or emergency route. If someone faints, two medics run there along the paths: slowly through a crowd, fast along an emergency route. If they are in time, the event stays safe; it does cost points. The light paths are within reach.", "Klik vlak naast een pad of noodroute. Valt er iemand flauw, dan rennen twee hulpverleners er over de paden heen: door een menigte gaat dat traag, over een noodroute snel. Zijn ze er op tijd, dan blijft de avond veilig; het kost wel punten. De lichte paden zijn binnen bereik.") },
  service: { name: L("Emergency route", "Noodroute"), sub: "€ 15/m", kind: "path", tip: L("Drag a route that only the ambulance and first aid use. That way they go round the crowd instead of through it. Visitors do not walk it.", "Sleep een route die alleen de ambulance en de EHBO gebruiken. Zo komen ze om de menigte heen in plaats van erdoor. Bezoekers lopen er niet.") },
  move: { name: L("Move", "Verplaats"), sub: L("drag a point", "sleep een punt"), kind: "move", tip: L("Drag a junction, a corner or the end of a path to another spot. Drag a loose end onto an entrance or another path to connect it. Drag a facility to move it with its paths. What belongs to the event stays put, unless its label says Movable: press R to turn that.", "Sleep een kruising, een hoek of het eind van een pad naar een andere plek. Sleep een los uiteinde op een ingang of een ander pad om het aan te sluiten. Wat bij het evenement hoort blijft liggen.") },
  erase: { name: L("Remove", "Weghalen"), sub: L("or right-click", "of rechtsklik"), kind: "erase", tip: L("Click a path, plaza or toilet block to remove it. Drag a box to remove everything you built inside it. You get the money back, and Ctrl+Z brings it back.", "Klik op een pad, plein of toiletblok om het weg te halen. Je krijgt het geld terug.") },
});
const TOOLS = makeTools();
// How many people every simulated visitor stands for: two, or the scale of a custom site.
function useHeads(n) { setHeads(n); Object.assign(TOOLS, makeTools()); }

// The tools on the bar: every group is a tab.
const TOOL_GROUPS = [[L("Paths", "Paden"), ["alley", "narrow", "wide", "boulevard", "ferry", "bridge", "widebridge", "tunnel", "service", "stairs"]], [L("Traffic", "Verkeer"), ["oneway", "divider", "smallplaza", "plaza", "largeplaza", "sign", "dose"]],
  [L("Facilities", "Voorzieningen"), ["toilet", "stall", "screen", "counter", "zigzag", "shelter", "ehbo"]], [L("Edit", "Aanpassen"), ["move", "erase"]]];
// A big screen helps where the field of a stage is limited: with room for everyone, nobody needs to watch elsewhere.
const liveStages = t => t.places.filter(p => p.kind === "stage" && !p.pitch), limitedStage = t => liveStages(t).some(p => p.maxDensity);
const TOOLSETS = (() => {
  const learned = new Set();
  return TERRAINS.map(t => {
    const { tools, lends = [] } = t, states = SITE_TOOLS[t.id];
    // The table says it for the tools that matter on some sites only. Of the others, a stall stays in the shed without a
    // food court, and sites opt in to stair bridges.
    const idle = tool => (tool === "stairs" && !tools.includes(tool)) || (tool === "stall" && !foodCourts(t).length);
    const added = tools.filter(tool => !learned.has(tool));
    for (const tool of added) learned.add(tool);
    const order = TOOL_GROUPS.flatMap(g => g[1]), always = tool => tool === "erase" || tool === "move";
    return { available: order.filter(tool => always(tool) || (states[tool] ? states[tool] !== "later" && states[tool] !== "none" : (learned.has(tool) && !idle(tool)) || lends.includes(tool))), added };
  });
})();
// A custom site brings its own toolset (site.js), with the shelter tent when it has rain.
const SITE_TOOLSET = { available: TOOL_GROUPS.flatMap(g => g[1]).filter(tool => tool !== "shelter" && tool !== "stairs" && tool !== "ferry"), added: [] };
// A bigger crowd than planned outgrows any food court and any field, so from then on every site with one offers what
// holds its queue, and every site with a stage the big screen. So does a site where the player tested how many it holds
// (ui-limit.js): the design is back at the planned crowd, but the spot to repair broke at a bigger one.
const toolset = () => {
  const t = game.terrain, set = t.toolset || (t.custom ? SITE_TOOLSET : TOOLSETS[game.index]);
  if (t.custom) return set;
  const net = game.net, built = kind => net?.toilets.some(b => b.kind === kind), big = game.crowdScale > 1 || game.tested || !!challenge, more = [];
  if (foodCourts(t).length && (big || net?.pens.length || built("stall"))) more.push("stall", "zigzag");
  if (limitedStage(t) || liveStages(t).length && (big || built("screen"))) more.push("screen");
  if (more.every(k => set.available.includes(k))) return set;
  return (set.crowded ||= {})[more] ||= { ...set, available: TOOL_GROUPS.flatMap(g => g[1]).filter(k => set.available.includes(k) || more.includes(k)) };
};
// The tabs of this terrain, each with its tools. The open tab is the one of the tool in hand.
const toolTabs = () => TOOL_GROUPS.map(([name, tools]) => [name, tools.filter(k => toolset().available.includes(k))]).filter(g => g[1].length);
const openTab = tabs => tabs.find(g => g[1].includes(game.tool))[1];

// picked: the tool last used in each tab, which a click on the tab brings back
const game = { terrain: null, index: 0, mode: "intro", tool: "narrow", picked: { [TOOL_GROUPS[0][0]]: "narrow" }, shape: "recht", undo: [], redo: [],
  drag: null, pan: null, keys: new Set(), hover: null, openCount: -1, ev: null, speed: 2, paused: false, acc: 0, last: 0,
  toastTimer: 0, hints: 0, seek: null, scrub: false, gen: 0, sel: null, peaks: null, busy: [], crowdScale: 1, holds: 0,
  // turn: how the player turned the big screen in hand (0 to 3), or null while it turns by itself
  turn: null,
  // part: the part of the evening being tried by itself, or null; weak: the part where the last evening went wrong;
  // partPoints: what each part scored when it was last played
  part: null, weak: null, partPoints: [],
  // A design may put places of the event elsewhere (net.spots): the terrain always follows the design in hand.
  _net: null,
  get net() { return this._net; },
  set net(net) { this._net = net; if (net && this.terrain) this.terrain = placedTerrain(this.terrain, net.spots); } };

// The challenge being played, or null (ui-challenge.js). It is played apart from the player's own game on its site.
let challenge = null;

// Campaign sites build freely and award medals by cost per visitor and crowd scale.
// A higher medal always includes every lower medal. Platinum and Full Capacity require
// pushing the crowd above 100%.
const CROWD_STEPS = [1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
const MEDALS = [
  { id: "passed", name: L("Passed"), minScale: 1 },
  { id: "bronze", name: L("Bronze"), minScale: 1 },
  { id: "silver", name: L("Silver"), minScale: 1 },
  { id: "gold", name: L("Gold"), minScale: 1 },
  { id: "platinum", name: L("Platinum"), minScale: 1.25 },
  { id: "full", name: L("Full Capacity"), minScale: 1.5, stamp: true },
];
const medalOf = id => MEDALS.find(m => m.id === id) || null;
const medalRank = id => MEDALS.findIndex(m => m.id === id);
const scaleText = s => Math.round(s * 100) + "%";
const fmtPerVisitor = v => "€ " + v.toFixed(2).replace(".", L(".", ","));
const designCost = (net = game.net) => Math.round(networkCost(net));
// Unique incoming visitors (departing from entrance gates), matching siteCrowd in site.js. Who goes from an entrance to the
// toilets and back came in with another flow.
function plannedSimVisitors(t, scale = 1) {
  const gates = new Set(t.places.filter(p => p.kind === "gate").map(p => p.id));
  let sum = 0;
  for (const f of t.flows) if (gates.has(f.from) && f.to !== "@toilet") sum += Math.floor(f.rate * scale * (f.t1 - f.t0) + 1e-8);
  return sum;
}
function plannedSimLegs(t, scale = 1) {
  let sum = 0;
  for (const f of t.flows) sum += Math.floor(f.rate * scale * (f.t1 - f.t0) + 1e-8);
  return sum;
}
// Use canonical ROOM (2) so the HEADS of a custom site never alters campaign visitor counts, caps, or €/visitor medals.
const plannedVisitors = (t, scale = 1) => Math.round(plannedSimVisitors(t, scale) * ROOM);
const costPerVisitor = (cost, t, scale = game.crowdScale) => cost / Math.max(1, plannedVisitors(t, scale));
// The biggest crowd a computer can still work out.
const crowdFits = (t, s) => s === 1 || (plannedVisitors(t, s) <= 50000 && plannedSimLegs(t, s) <= 25000);
// The crowds to choose from: the fixed steps, the one the last limit test ended on (game.holds) and the one chosen now.
function crowdScalesFor(t) {
  if (!t || t.custom || t.week) return [1];
  const steps = CROWD_STEPS.filter(s => crowdFits(t, s)), own = t.id === game.terrain?.id ? [game.holds, game.crowdScale] : [];
  return [...new Set([...steps, ...own.filter(Boolean)])].sort((a, b) => a - b);
}
// A limit test can end on every 5% up to the last step, so a record may be set there too.
function clampCrowdScale(t, scale) {
  const allowed = crowdScalesFor(t), tested = !t.custom && !t.week && scale > 1 && scale < Math.max(...allowed) && Math.round(scale * 100) % 5 === 0;
  return tested || allowed.includes(scale) ? scale : allowed.reduce((best, s) => Math.abs(s - scale) < Math.abs(best - scale) ? s : best, 1);
}
const givenCache = new WeakMap();
// Campaign-only facilities and their paths are outside both the weekly puzzles and the upgrade allowance.
function baseGiven(t) {
  const extra = t.given?.findIndex(g => g.campaign) ?? -1;
  return extra < 0 ? t.given : t.given.slice(0, extra);
}
function givenValue(t) {
  if (!t || !t.given?.length) return 0;
  if (givenCache.has(t)) return givenCache.get(t);
  const oldW = W, oldH = H;
  const net = newNetwork({ ...t, given: baseGiven(t) });
  W = oldW; H = oldH;
  let sum = 0;
  for (const e of net.edges.values()) sum += edgeLength(net, e) * KINDS[e.kind].price;
  for (const b of net.toilets) sum += PRICES[b.kind || "toilet"];
  givenCache.set(t, sum);
  return sum;
}
function medalBudget(t, id, scale = 1) {
  if (id === "passed") return Infinity;
  const goldBase = Math.ceil(t.par.cost * 1.05 / 100) * 100;
  const silverBase = Math.max(goldBase + 200, Math.round(t.budget * 1.2 / 500) * 500);
  const bronzeBase = Math.max(silverBase + 500, Math.round(t.budget * 1.45 / 500) * 500);
  // Pre-built free paths are a fixed 100% subsidy; cap the extra allowance so heavily pre-built
  // city maps stay tight rather than inflating €/visitor ceilings above 100%.
  const extra = Math.min(givenValue(t), t.par.cost * 1.5) * Math.max(0, scale - 1);
  if (id === "bronze") return Math.round((bronzeBase * scale + extra) / 100) * 100;
  if (id === "silver") return Math.round((silverBase * scale + extra) / 100) * 100;
  if (id === "gold") return Math.ceil((t.par.cost * 1.05 * scale + extra) / 100) * 100;
  if (id === "platinum") return Math.ceil((t.par.cost * 1.0 * scale + extra * 0.95) / 100) * 100;
  if (id === "full") return Math.ceil((t.par.cost * 0.9 * scale + extra * 0.9) / 100) * 100;
  return Infinity;
}
function medalFor(t, cost, scale = 1) {
  const rounded = Math.round(cost);
  for (let i = MEDALS.length - 1; i >= 0; i--) {
    const m = MEDALS[i];
    if (scale >= m.minScale && rounded <= medalBudget(t, m.id, scale)) return m;
  }
  return MEDALS[0];
}
// The Full Capacity medal stays hidden until the site is won once: the ticket of that evening shows it.
function fullRevealed(t) {
  return !!(t && !t.custom && record(t.id).passed);
}

let scaledCache = { t: null, scale: 1, value: null };
// How much higher the points goal is at a bigger crowd: two thirds of the extra crowd, so ×1.17 at 125% and ×1.33 at 150%.
// The same paths are slower with more people, and this leaves room for that. What counts people (the train, an act) grows
// with the whole crowd: otherwise a design that skips the lesson of The city run wins there. So does the goal of a site with
// wholeGoal: a design that fails there by a long way round loses as much per visitor in any crowd, and would win a big one.
const goalGrowth = (t, scale) => 1 + (t.wholeGoal ? 1 : 2 / 3) * (scale - 1);
function scaledTerrain(t, scale = game.crowdScale) {
  if (!t || t.custom || scale === 1) return t;
  if (scaledCache.t === t && scaledCache.scale === scale) return scaledCache.value;
  const flows = t.flows.map(f => {
    const scaled = { ...f, rate: f.rate * scale };
    if (f.target) scaled.target = { ...f.target, minimum: Math.round(f.target.minimum * scale), people: Math.round(f.target.people * scale) };
    return scaled;
  });
  const value = {
    ...t,
    flows,
    goal: t.goal ? Math.round(t.goal * goalGrowth(t, scale)) : t.goal,
    train: t.train ? { ...t.train, minimum: Math.round(t.train.minimum * scale) } : t.train,
    crowdScale: scale,
  };
  scaledCache = { t, scale, value };
  return value;
}
// The crowd that walks: the one the player chose, or that of the evening being watched (watchBreak in ui-limit.js), which
// can lie between the sizes of the crowd buttons.
const walkingCrowd = () => game.replay?.scale || game.crowdScale;
const activeTerrain = () => scaledTerrain(game.terrain, walkingCrowd());
function syncHints(prev) {
  if (typeof siteHints === "function" && siteHints() !== prev) {
    game.hints = 0;
    $("hint").hidden = true;
  }
}
function setCrowdScale(scale) {
  if (!game.terrain || game.terrain.custom) return;
  const next = clampCrowdScale(game.terrain, scale);
  if (next === game.crowdScale) return;
  const prevHints = typeof siteHints === "function" ? siteHints() : null;
  game.crowdScale = next;
  syncHints(prevHints);
  resetRoutes(routeView.phase);
  if (game.mode === "build") { renderParts(); toolsChanged(); renderPanels(); }
}
// The tools on offer can change with the crowd (toolset): put down the one that is no longer there.
function toolsChanged() {
  if (!toolset().available.includes(game.tool)) game.tool = game.picked[TOOL_GROUPS[0][0]] = "narrow";
  renderCards();
}
// Undo/redo snapshots keep crowdScale alongside the network on campaign sites.
const snapshotState = () => game.terrain.custom ? saveNetwork(game.net) : { net: saveNetwork(game.net), scale: game.crowdScale };
function parseSnapshot(entry) {
  return typeof entry === "string" ? { json: entry, scale: null } : { json: entry?.net, scale: entry?.scale ?? null };
}

// Campaign sites build freely. Custom sites and weekly puzzles have a fixed budget.
const budgetOf = () => game.terrain.custom || game.terrain.week ? game.terrain.budget : Infinity;
const record = id => store.get(`cc2-rec-${id}`, { best: 0, tries: [], passed: false, medal: null });
// Resolve a saved record network (supports legacy strings, { net, scale }, and deduplicated { ref, scale } entries).
function recordNet(r, k) {
  const entry = r?.nets?.[k];
  if (!entry) return null;
  if (typeof entry === "string") return { net: entry, scale: 1 };
  if (entry.ref) {
    const target = r.nets?.[entry.ref], net = typeof target === "string" ? target : target?.net;
    return net ? { net, scale: entry.scale || 1 } : null;
  }
  return entry.net ? { net: entry.net, scale: entry.scale || 1 } : null;
}
const boardOf = id => store.get(`cc2-brd-${id}`, []);
const passedAny = id => record(id).passed;
const netKey = () => `cc2-net-${game.terrain.id}`;
const RECORD_NAMES = L({ eff: "lowest €/visitor", crowd: "biggest crowd", calm: "calmest", best: "highest score", cheap: "cheapest", limit: "most people held" },
  { eff: "laagste €/bezoeker", crowd: "meeste publiek", calm: "rustigst", best: "hoogste score", cheap: "goedkoopst", limit: "most people held" });
const density = rho => (rho * ROOM).toFixed(1).replace(".", L(".", ",")), rhoText = rho => density(rho) + " p/m²";
// The new harbour and the original next site both open after the quay parade.
function unlocked(i, records) {
  const passed = j => records ? records[j].passed : passedAny(TERRAINS[j].id);
  return i === 0 || passed(i - 1) || (TERRAINS[i - 1].id === "de-pont" && passed(i - 2))
    || passed(i) || !!store.get("cc2-net-" + TERRAINS[i].id, null);
}
const goalText = t => t.custom && !t.goal && !t.train ? arrivalGoal(t.site) || L("No goal: keep everyone safe", "Geen doel: hou iedereen veilig") : t.train ? L(`At least ${heads(t.train.minimum)} on time`, `Minstens ${heads(t.train.minimum)} op tijd`) : L(`Goal ${fmt(t.goal)} points`, `Doel ${fmt(t.goal)} punten`);

function toast(text, long, refusal = false) {
  $("toast").toggleAttribute("data-refusal", refusal);
  $("toast").textContent = text; $("toast").hidden = false;
  clearTimeout(game.toastTimer); game.toastTimer = setTimeout(() => { $("toast").hidden = true; }, long ? 5000 : 2600);
}

// Something the game does not allow: say why, with a sound.
const refuse = (text, long) => { sound.play("deny"); toast(text, long, true); };
// Display the difference of the two totals the player sees. Keep raw prices for every budget decision.
const billDelta = (cost, spent = networkCost(game.net)) => Math.round(spent + cost) - Math.round(spent);
function tooDear(raw) {
  const spent = networkCost(game.net), room = Math.round(budgetOf()) - Math.round(spent), cost = billDelta(raw, spent);
  if (room <= 0) return L("Your budget is used up: remove something first.", "Je budget is op: haal eerst iets weg.");
  if (cost === room) return L("Over budget by less than € 1. Build smaller or remove something.", "Minder dan € 1 boven budget. Bouw kleiner of haal iets weg.");
  return L(`Too expensive: € ${fmt(cost)}, and you have € ${fmt(room)} left. Build smaller or remove something.`,
    `Te duur: € ${fmt(cost)}, je hebt nog € ${fmt(room)}. Bouw kleiner of haal iets weg.`);
}

// A fresh draft on large sites that have an easyStart layout. Built after the given
// paths so every segment costs normal price and one Undo removes it cleanly.
function easyDraft(t, paths = t.easyStart.paths) {
  const net = newNetwork(t);
  for (const [from, to] of paths) {
    const a = snapPoint(net, ...from), b = snapPoint(net, ...to);
    const plan = planPath(net, t, a, b, "narrow");
    if (!plan.ok) return null;
    commitPath(net, t, a, b, plan, "narrow");
  }
  return networkCost(net) <= medalBudget(t, "bronze", 1) ? net : null;
}

// A custom site from the builder is not in TERRAINS: it comes as t, with index -1. With a challenge from a link (ui-challenge.js)
// the site opens apart from the player's own game on it.
function openTerrain(i, t = TERRAINS[i], from = null) {
  setChallenge(from);
  game.index = i; game.terrain = t; game.crowdScale = 1; game.holds = 0; game.tested = !t.custom && !!bestLimit(t.id);
  useHeads(t.heads || 2);
  document.body.classList.toggle("custom", !!t.custom);
  const saved = loadNetwork(t, store.get(netKey(), null));
  game.net = saved || newNetwork(t);
  // the steps of the terrain that was open last come back with it, so undo still works after a reload
  const steps = store.get("cc2-steps", {}), mine = saved && steps.id === t.id;
  game.undo = mine ? [...steps.undo] : []; game.redo = mine ? [...steps.redo] : []; game.ev = null;
  const draft = !saved && !challenge && !t.custom && t.easyStart && easyDraft(t);
  if (draft) { game.undo.push(snapshotState()); game.net = draft; }
  openFirst(saved);
  // Fit once the route panel has taken its place in the new mode.
  game.hints = 0; $("hint").hidden = true; game.failMark = null; game.peaks = null; game.weak = null; game.partPoints = [];
  game.previousPaths = null;
  matchPreviousPaths();
  // Start the harbour with the banks highlighted and the new tool in view, even on a phone.
  game.tool = !saved && t.tools.includes("ferry") ? "ferry" : t.tools.includes("narrow") ? "narrow" : t.tools[0];
  game.inspect = !!saved;
  resetRoutes();
  if (!t.custom && !challenge) store.set("cc2-terrain", game.terrain.id);
  playStats.open(t);
  $("tname").textContent = game.terrain.name;
  setMode(saved && !challenge ? "build" : "intro");
  renderCards();  // the toolbar must be visible to scroll the selected tool into view
  if (game.first) showFirstCard();
  if (draft && !game.first) $("istory").textContent += " " + t.easyStart.note + " " + L(`Undo once to get € ${fmt(networkCost(draft))} back.`);
  wholeView();
}

// renderPanels runs four times a second in the evening, so it writes only what changed.
const set = (obj, key, value) => { if (obj[key] !== value) obj[key] = value; };

function setMode(mode) {
  if (game.mode === "build" && mode !== "build") flushSteps();
  const betweenParts = mode === "result" && game.part !== null && !game.ev.done;
  if (mode !== "evening" && mode !== "computing" && !betweenParts) closePlayback();
  resetRoutes();
  edgePointer = null; game.pan = game.drag = null;
  game.mode = mode; game.modeAt = performance.now(); endSeek();
  if (mode !== "evening" && mode !== "computing") game.replay = null;
  $("lastUse").hidden = mode !== "build" || !game.pathCounts?.size;
  $("lastUse").setAttribute("aria-pressed", "false");
  game.sel = null; game.pick = null; $("pcard").hidden = true; $("v3").style.cursor = "";
  showView();
  document.body.classList.remove("watching");
  look = null; usage = false; $("look").hidden = true; $("toast").hidden = true;
  if (mode !== "builder") $("mysites").hidden = $("bsharebox").hidden = true;
  $("intro").hidden = mode !== "intro";
  $("title").hidden = mode !== "title";
  document.body.classList.toggle("titled", mode === "title");
  document.body.dataset.mode = mode;
  layoutHud();
  cameraPanel(false);
  busyPanel(false);
  inspectEvening(false);
  toggleHeat(false);
  if (mode === "intro" || mode === "build") foldTray(false);
  $("tools").hidden = mode !== "build" && mode !== "intro" && mode !== "builder";
  $("keys").hidden = mode !== "build";
  $("hud").hidden = mode !== "evening" && mode !== "computing"; $("hud").inert = mode === "computing";
  $("busy").hidden = mode !== "computing";
  $("result").hidden = mode !== "result";
  closeLimit();
  $("levels").hidden = $("partmenu").hidden = true;
  if (mode === "build") renderParts();
  if (mode === "build" || mode === "intro") routeView.phase = firstOpenPhase();
  if (mode !== "build") $("hint").hidden = true;
  showRoutes(); game.openCount = -1;
  if (mode === "evening" || mode === "build") fitView();
  if (mode === "intro") {
    const t = game.terrain;
    $("ilvl").textContent = t.custom ? L("Custom site", "Eigen terrein") : L(`Site ${game.index + 1} of ${TERRAINS.length}`, `Terrein ${game.index + 1} van ${TERRAINS.length}`);
    $("igoal").textContent = `${clockText(0)} · ` + (t.train ? L(`Train at ${clockText(t.train.at)}`, `Trein om ${clockText(t.train.at)}`) : goalText(t));
    $("ititle").textContent = t.name;
    $("istory").textContent = t.train ? `${t.story} ${goalText(t)}.` : t.story;
    $("itoolname").parentElement.open = false;
    $("itoolname").textContent = L("Building tip", "Bouwtip");
    $("itooltext").textContent = t.tool.text;
    showChallenge();
  }
  if (mode === "evening") { renderTimeline(); showBusiest(game.ev); }
  renderPanels();
}

// The site in 3D (src/view3d/): while building seen through the camera of camera.js, from above or at an angle, with what the
// tools show over it (marks.js); during the evening, its result and behind the title as the evening itself. Three.js
// and the figures load once, at the start; until then the frame stands still.
const view3d = { api: null };
// from above: building, its introduction and the site builder; the rest is the evening
const ABOVE = ["build", "intro", "builder"];
function showView() {
  const above = ABOVE.includes(game.mode);
  document.body.classList.toggle("v3", !above);
  document.body.classList.toggle("b3", above);
  if (!view3d.api || !game.terrain) return;
  if (above) view3d.api.showBuild(); else view3d.api.show(game.terrain, game.net);
}
