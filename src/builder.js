"use strict";

// The site builder: make a site of your own, say who comes when and how many, play it and share it as a link.
// A site is plain data (site.js); siteTerrain turns it into a terrain like the ones in terrains.js, and the game plays that.

const SLIDER_MAX = 60000;   // per hour: the end of a flow's slider
// when a flow walks, in minutes of the evening: before the show, a break in it, after it
const WHEN = [["arrive", L("Arrive", "Aankomst"), 0, 7], ["break", L("Break", "Pauze"), 8, 10.5], ["leave", L("Leave", "Vertrek"), 15, 19]];
const CHECK_NAMES = [["", L("None")], ["fence", L("At gate")], ["approach", L("Approach")], ["ticket", L("Ticket check")]];
const CHECK_TEXT = {
  "": L("People walk straight in and out."),
  fence: L("Arrivals queue outside the fence for the scanners. Whoever leaves walks out without a scan."),
  approach: L("People get off at a stop by the fence and walk a wide approach to the scanners. The queue stands on the approach. Whoever leaves walks out without a scan."),
  ticket: L("The way into a venue beyond the site. Whoever walks here queues on the player's paths for the scanners. Nobody comes out."),
};

// ---------- Keeping and sharing ----------
// A crowd's flows follow from the site as the game makes them now, not as they were saved.
const rawSites = () => store.get("cc2-sites", []);
const storedSite = s => s.crowd ? { ...s, flows: [] } : s;
let ownCache = { raw: null, sites: [] };
function ownSites() {
  const raw = store.get("cc2-sites", null);
  if (!raw) return [];
  if (ownCache.raw !== raw) {
    ownCache = { raw, sites: raw.map(s => s.crowd ? { ...s, flows: crowdFlows(s) } : s) };
  }
  return ownCache.sites.slice();
}
const SITE_SAVE_DEBOUNCE = 400;
let siteSaveTimer = 0, siteSavePending = null;
function saveSite(site) {
  if (siteSavePending && siteSavePending.id === site.id) { clearTimeout(siteSaveTimer); siteSaveTimer = 0; siteSavePending = null; }
  const list = rawSites().filter(s => s.id !== site.id).map(storedSite);
  list.push(storedSite({ ...site, at: Date.now() }));
  const saved = store.set("cc2-sites", list);
  if (saved) store.set("cc2-site", site.id);
  if (builder.site === site) saveStatus(saved);
  if (!saved) refuse(L("Not saved in this browser. Download a site file to keep a copy."), true);
  return saved;
}
function deferSiteSave(site) {
  siteSavePending = site;
  if (builder.site === site) { $("bsave").classList.remove("unsaved"); $("bsave").textContent = L("Saving…"); }
  clearTimeout(siteSaveTimer);
  siteSaveTimer = setTimeout(flushSiteSave, SITE_SAVE_DEBOUNCE);
}
function flushSiteSave() {
  if (!siteSavePending) return;
  const site = siteSavePending;
  clearTimeout(siteSaveTimer); siteSaveTimer = 0; siteSavePending = null;
  saveSite(site);
}
addEventListener("pagehide", flushSiteSave);
addEventListener("beforeunload", flushSiteSave);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushSiteSave(); });
function saveStatus(saved) {
  $("bsave").textContent = saved ? L("Saved in this browser") : L("Not saved");
  $("bsave").classList.toggle("unsaved", !saved);
}
const newSite = () => ({ id: newId(), fixed: true, name: L("My site", "Mijn terrein"), size: 0, budget: 15000, goal: null, places: [], water: [], walls: [], paths: [], flows: [], crowd: { ...CROWD_START } });
const lastSite = () => ownSites().find(s => s.id === store.get("cc2-site", "")) || newSite();
const siteLink = async site => `${location.origin}${location.pathname}#site=${await siteCode(site)}`;

// ---------- Records ----------
// Each version of a site keeps its own records in this browser, apart from the campaign: the highest score, the
// cheapest and the calmest passed evening, each with its design. The same site from a link finds the same records;
// a change to the ground, the program, the budget or the goal starts a new version (siteVersion in site.js).
const siteRecordKey = site => `cc2-siterec-${siteVersion(site)}`;
const siteRecord = site => store.get(siteRecordKey(site), { best: 0, passed: false, tries: 0 });
function keepEvening(site, { score, cost, rho, passed, valid, net }) {
  const prev = siteRecord(site), r = { ...prev, nets: prev.nets ? { ...prev.nets } : undefined }, fresh = [], had = r.passed;
  r.tries++;
  if (passed) {
    if (!r.passed || score > r.best) { r.best = score; fresh.push("best"); }
    if (!(r.cheap <= cost)) { r.cheap = cost; fresh.push("cheap"); }
    if (!(r.calm <= rho)) { r.calm = rho; fresh.push("calm"); }
    r.nets = r.nets || {};
    for (const k of fresh) r.nets[k] = net;
  } else if (!r.passed && valid) r.best = Math.max(r.best, score);
  r.passed = r.passed || passed;
  store.set(siteRecordKey(site), r);
  return { r, fresh, had };
}

// The result ticket of a custom site (called from showResult in ui-result.js): its records for this version, and par once a
// passed evening set it.
function siteResult(ev, { score, spent, rho, passed, valid }) {
  const kept = keepEvening(game.terrain.site, { score, cost: spent, rho, passed, valid, net: saveNetwork(game.net) });
  renderSiteRecords({ ...kept, passed, spent, rho });
  // on a train site the train decides, not the points
  if (game.terrain.train) $("rgoalset").hidden = true;
}
let siteShown = null;   // the records on the ticket, again when par changes
function renderSiteRecords(shown) {
  const { r, fresh, had, passed, spent, rho } = siteShown = shown, site = game.terrain.site;
  const par = site.par, vs = (mine, target, text) => (mine <= target ? "✓ par " : "par ") + text;
  const rec = (k, label, value, note) => `<button class="rec${had && fresh.includes(k) ? " new" : ""}" data-k="${k}" ${r.nets?.[k] ? `title="${L("Open this design", "Open dit ontwerp")}"` : "disabled"}><span>${label}${note ? `<small>${note}</small>` : ""}</span><b>${value}</b></button>`;
  $("rtries").innerHTML = `<div class="kicker">${L("Your records · this version")}</div>` + (r.passed
    ? rec("best", L("Highest score", "Hoogste score"), fmt(r.best)) + rec("cheap", L("Cheapest", "Goedkoopst"), "€ " + fmt(r.cheap), par && vs(r.cheap, par.cost, "€ " + fmt(par.cost)))
      + rec("calm", L("Calmest", "Rustigst"), rhoText(r.calm), par && vs(r.calm, par.calm, rhoText(par.calm)))
    : `<span class="best">${L("Best attempt", "Beste poging")} · ${fmt(r.best)}</span>`)
    + (passed ? `<button class="rec" data-k="setpar" title="${L("Whoever plays your site sees how close they come to it.")}"><span>${L(par ? "Make this evening the par" : "Set par from this evening")}<small>${L("a target for cost and calm")}</small></span><b>€ ${fmt(spent)} · ${rhoText(rho)}</b></button>` : "");
  if (passed) $("rtries").querySelector(".kicker").textContent += L(" · Open a design");
  sitePar(passed, spent, rho);
}
function sitePar(passed, spent, rho) {
  const par = game.terrain.site.par, chip = (ok, mine, target) => `<span class="${ok ? "ok" : ""}">${ok ? "✓ " : ""}${mine} <small>par ${target}</small></span>`;
  $("rpar").hidden = !passed || !par;
  if (passed && par) $("rpar").innerHTML = chip(spent <= par.cost, "€ " + fmt(spent), "€ " + fmt(par.cost)) + chip(rho <= par.calm, rhoText(rho), rhoText(par.calm));
}
// Caught before the campaign's records (ui-result.js) see the click.
$("rtries").addEventListener("click", e => {
  if (!game.terrain?.custom) return;
  e.stopPropagation();
  const b = e.target.closest("button.rec"), site = game.terrain.site;
  if (!b || b.disabled) return;
  if (b.dataset.k === "setpar") {
    const spent = Math.round(networkCost(game.net)), rho = game.ev.peak.rho;
    const previous = site.par;
    site.par = { cost: spent, calm: rho };
    if (!keepSite()) { if (previous) site.par = previous; else delete site.par; return; }
    renderSiteRecords(siteShown);
    toast(L(`Par is now € ${fmt(spent)} and ${rhoText(rho)}. Share the site: whoever plays it sees how close they come.`), true);
    return;
  }
  openDesign(siteRecord(site).nets[b.dataset.k], L(`The design of your "${RECORD_NAMES[b.dataset.k]}" record is back. You can undo this.`, `Het ontwerp van je record "${RECORD_NAMES[b.dataset.k]}" ligt er weer. Ongedaan maken kan.`));
}, true);

// ---------- The builder ----------
const builder = { site: null, undo: [], redo: [], held: false, tool: "gate", size: 1, picked: {}, sel: null, drag: null, hover: null, ring: null };

const BUILD_TOOLS = {
  gate: { kind: "place", name: L("Entrance", "Ingang"), sub: L("at the edge", "aan de rand"), tip: L("Click near the edge of the site: people come in and leave there. Select it to give it ticket scanners.", "Klik bij de rand van het terrein: daar komen mensen binnen en gaan ze weer weg.") },
  stage: { kind: "place", name: L("Stage", "Podium"), sub: L("stage and field", "podium en veld"), tip: L("Click to place a stage with its audience field. Paths join the field anywhere on its edge. Turn it in the panel on the right.", "Klik om een podium met publieksveld neer te zetten. Paden sluiten overal op de rand van het veld aan. Draai het in het paneel rechts.") },
  food: { kind: "place", name: L("Food court", "Eetplein"), sub: L("stalls with a queue", "kraampjes met een rij"), tip: L("Click to place a food court. Its counters serve one customer at a time each, so a queue can form.", "Klik om een eetplein neer te zetten. Elke balie helpt één klant tegelijk, dus er kan een rij ontstaan.") },
  hall: { kind: "place", name: L("Hall", "Hal"), sub: L("indoors", "binnen"), tip: L("Click to place a hall: people walk in and stand inside.", "Klik om een hal neer te zetten: mensen lopen naar binnen en staan daar.") },
  pond: { kind: "shape", name: L("Pond", "Vijver"), sub: L("drag", "slepen"), tip: L("Drag to dig a round pond. Nobody walks through water; a footbridge goes over it.", "Sleep om een ronde vijver te graven. Door water loopt niemand; een loopbrug gaat eroverheen.") },
  water: { kind: "shape", name: L("Canal", "Gracht"), sub: L("drag", "slepen"), tip: L("Drag a straight stretch of water: a canal, a river or a lake. It may run past the edge.", "Sleep een recht stuk water: een gracht, een rivier of een meer. Het mag over de rand lopen.") },
  building: { kind: "shape", name: L("Building", "Gebouw"), sub: L("drag", "slepen"), tip: L("Drag a building. No path goes through it, not even a bridge; only a tunnel goes under it.", "Sleep een gebouw. Er gaat geen pad doorheen, ook geen brug; alleen een tunnel gaat eronder door.") },
  ...Object.fromEntries(PAVED.map(k => [k, { kind: "path", name: KINDS[k].name, sub: L("there already, free", "ligt er al, gratis"),
    tip: L("Drag a path that is there when the evening starts. The player gets it free; making it wider costs money. Click a path to make it this kind.", "Sleep een pad dat er al ligt als de avond begint. De speler krijgt het gratis; breder maken kost geld. Klik op een pad om het deze soort te maken.") }])),
  select: { kind: "edit", name: L("Select", "Selecteer"), sub: L("click, drag to move", "klik, sleep om te verplaatsen"), tip: L("Click something to name, size or turn it on the right. Drag it to move it.", "Klik iets aan om het rechts een naam, maat of richting te geven. Sleep het om het te verplaatsen.") },
  erase: { kind: "edit", name: L("Remove", "Weghalen"), sub: L("or right-click", "of rechtsklik"), tip: L("Click something to remove it. A place takes its flows with it.", "Klik iets aan om het weg te halen. Een plek neemt zijn stromen mee.") },
};
const BUILD_GROUPS = [[L("Places", "Plekken"), ["gate", "stage", "food", "hall"]], [L("Ground", "Grond"), ["pond", "water", "building"]],
  [L("Paths", "Paden"), [...PAVED]], [L("Edit", "Aanpassen"), ["select", "erase"]]];
const buildTab = () => BUILD_GROUPS.find(g => g[1].includes(builder.tool));

function openBuilder(site = lastSite()) {
  flushSiteSave();
  setChallenge(null);
  site = structuredClone(site);
  const saved = rawSites().some(s => s.id === site.id);
  if (saved) saveStatus(true);
  else { $("bsave").classList.remove("unsaved"); $("bsave").textContent = L("Edits save in this browser"); }
  showSiteSection("flows");
  Object.assign(builder, { site, undo: [], redo: [], held: false, sel: null, drag: null, ring: null });
  game.ev = null; game.failMark = null;
  $("mysites").hidden = $("bsharebox").hidden = true;
  document.body.classList.remove("custom");
  setMode("builder");
  refreshSite(true);
}

// The map after a change: the terrain and its network again, and with ground the picture too.
function refreshSite(ground) {
  const t = siteTerrain(builder.site), size = [W, H];
  game.terrain = t; game.index = -1;
  if (ground) {
    game.net = newNetwork(t);
    if (ground === true || W !== size[0] || H !== size[1]) wholeView();
  }
  renderBuilder();
}

// Every change to the site goes through here: one step to undo, kept in this browser. A slider or a field that is
// being changed (held) stays one step until it is let go. A change that alters the evening clears the goal and par:
// they were reached on the site as it was.
function siteEdit(fn, { ground = "", held = false, keepGoal = false } = {}) {
  const before = JSON.stringify(builder.site);
  fn(builder.site);
  if (builder.site.crowd) builder.site.flows = crowdFlows(builder.site);
  const after = JSON.stringify(builder.site);
  if (after === before) return;
  $("bsharebox").hidden = true;
  delete builder.site.about;   // an example that is changed is a site of its own: what it said of itself no longer holds
  if (!builder.held) { builder.undo.push(before); builder.redo = []; }
  builder.held = held;
  if (!keepGoal && builder.site.par) delete builder.site.par;
  if (!keepGoal && builder.site.goal) { builder.site.goal = null; toast(L("The site changed, so its goal is gone. Play it again to set a new one.", "Het terrein is veranderd, dus het doel is weg. Speel het opnieuw om een nieuw doel te zetten."), true); }
  if (!held) sound.play(after.length < before.length ? "erase" : "place");
  if (held) { deferSiteSave(builder.site); game.terrain = siteTerrain(builder.site); renderSiteNumbers(); }
  else { saveSite(builder.site); refreshSite(ground); }
}

function siteUndo(from, to) {
  if (!from.length) return;
  if (siteSavePending) { clearTimeout(siteSaveTimer); siteSaveTimer = 0; siteSavePending = null; }
  $("bsharebox").hidden = true;
  to.push(JSON.stringify(builder.site));
  builder.site = JSON.parse(from.pop()); builder.sel = null; builder.held = false;
  sound.play("tick");
  saveSite(builder.site);
  refreshSite("again");
}

function pickBuildTool(tool) {
  builder.tool = tool; builder.picked[buildTab()[0]] = tool;
  renderBuildTools();
}

// ---------- Panels ----------
function renderBuilder() {
  renderBuildTools();
  renderSide();
  const s = builder.site;
  if ($("bname") !== document.activeElement) $("bname").value = s.name;
  $("bsizes").innerHTML = SITE_SIZE_NAMES.map((n, i) => `<button data-size="${i}" aria-pressed="${s.size === i}">${n}</button>`).join("");
  $("bundo").disabled = !builder.undo.length; $("bredo").disabled = !builder.redo.length;
  renderSiteNumbers();
}

function renderBuildTools() {
  const tabs = BUILD_GROUPS, open = buildTab();
  $("tabs").innerHTML = tabs.map(g => `<button role="tab" aria-selected="${g === open}">${g[0]}</button>`).join("");
  [...$("tabs").children].forEach((b, i) => { b.onclick = () => pickBuildTool(builder.picked[tabs[i][0]] || tabs[i][1][0]); });
  const sized = builder.tool === "stage" || builder.tool === "food" || builder.tool === "hall";
  $("shape").hidden = !sized;
  $("shape").innerHTML = `<span class="label">${L("Size", "Maat")}</span>` + PLACE_SIZE_NAMES.map((n, i) => `<button data-size="${i}" class="${builder.size === i ? "on" : ""}" aria-pressed="${builder.size === i}">${n}</button>`).join("");
  for (const b of $("shape").querySelectorAll("button")) b.onclick = () => { builder.size = +b.dataset.size; renderBuildTools(); };
  const tip = $("tip");
  $("cards").innerHTML = open[1].map((k, i) => toolTile(k, BUILD_TOOLS[k], builder.tool === k, i)).join("");
  tip.hidden = true;
  for (const b of $("cards").children) {
    b.onclick = () => pickBuildTool(b.dataset.tool);
    b.onmouseenter = () => {
      const tool = BUILD_TOOLS[b.dataset.tool], bar = $("tools").getBoundingClientRect(), r = b.getBoundingClientRect();
      tip.innerHTML = `<b>${tool.name}</b><p>${tool.tip}</p>`;
      tip.style.left = Math.max(12, Math.min(r.left + r.width / 2 - 140, bar.width - 292)) + "px"; tip.hidden = false;
    };
    b.onmouseleave = () => { tip.hidden = true; };
  }
}

const peopleText = n => L(`${fmt(n)} people`, `${fmt(n)} mensen`);
const toSlider = n => Math.round(Math.sqrt(Math.min(n, SLIDER_MAX) / SLIDER_MAX) * 1000);
const fromSlider = v => Math.round(SLIDER_MAX * (v / 1000) ** 2 / 100) * 100;
const toCrowd = n => Math.round(Math.sqrt(Math.min(n, SITE_MOST) / SITE_MOST) * 1000);
const fromCrowd = v => Math.round(SITE_MOST * (v / 1000) ** 2 / 100) * 100;
const siteClock = minute => clockOf(builder.site)(minute);
const flowTotal = f => L(`≈ ${fmt(flowPeople(f))} people over ${siteClock(f.t0)}–${siteClock(f.t1)}`, `≈ ${fmt(flowPeople(f))} mensen van ${siteClock(f.t0)} tot ${siteClock(f.t1)}`);
// two sliders for a span of the evening, in quarters of a minute, with the clock beside them
const spanRow = (k, t0, t1) => `<div class="brow btimes"><input type="range" data-k="${k}0" min="0" max="${EVENING_MINUTES * 4}" value="${t0 * 4}" aria-label="${L("Starts", "Begint")}"><input type="range" data-k="${k}1" min="0" max="${EVENING_MINUTES * 4}" value="${t1 * 4}" aria-label="${L("Ends", "Eindigt")}"></div>`;
const spanText = (t0, t1) => `${siteClock(t0)}–${siteClock(t1)}`;
// a span moved by one of its sliders: start before end, at least a quarter of a minute apart
function moveSpan(o, end, v) {
  if (end === "0") { o.t0 = Math.min(v / 4, EVENING_MINUTES - 0.25); o.t1 = Math.max(o.t1, o.t0 + 0.25); }
  else { o.t1 = Math.max(v / 4, 0.25); o.t0 = Math.min(o.t0, o.t1 - 0.25); }
}

// An act is descriptive unless the maker explicitly links an arrival goal to it.
function arrivalHtml(site, f) {
  if (!site.program?.length || !["stage", "hall"].includes(placeIn(site, f.to)?.kind)) return "";
  const options = site.program.map((a, i) => `<option value="${i}"${f.target?.act === i ? " selected" : ""}>${a.name} · ${siteClock(a.t0)}</option>`).join("");
  return `<div class="brow"><small>${L("Arrive by")}</small><select data-k="arrivalAct" aria-label="${L("Arrival deadline")}"><option value="-1">${L("No deadline")}</option>${options}</select></div>`
    + (f.target ? `<div class="brow"><small>${L("At least")}</small><input type="number" min="1" max="${SITE_MOST}" step="1" data-k="arrivalPeople" value="${f.target.people}" aria-label="${L("Arrivals required")}"><small>${L("people")}</small></div><p class="bnote" data-v="arrival"></p>` : "");
}

// The crowd in one number and a pattern; the flows follow (crowdFlows in site.js).
function crowdHtml(site) {
  const c = site.crowd, people = c ? c.people : Math.round(siteCrowd(site));
  const count = test => site.places.filter(test).length, gates = count(p => p.kind === "gate" && !isTicket(p));
  const goals = count(p => p.kind === "stage" || p.kind === "hall" || isTicket(p)) || count(p => p.kind === "food");
  const patterns = Object.entries(CROWD_PATTERNS).map(([k, p]) => `<button data-k="pattern" data-v="${k}" aria-pressed="${c?.pattern === k}">${p.name}</button>`).join("");
  const where = gates && goals ? L(` They come in through ${gates} ${gates === 1 ? "entrance" : "entrances"} and spread over ${goals} ${goals === 1 ? "place" : "places"} by size.`) : "";
  const main = c && headlinerStage(site), acts = c && crowdActs(site).length;
  const lineup = !main ? "" : site.program?.length ? L(` Your ${acts} acts under Program set the changeovers. The last is the headliner on ${siteName(site, main)}.`)
    : L(` A bigger crowd gets more acts: now ${acts}, the last a headliner on ${siteName(site, main)}.`);
  return `<div class="brow"><input type="range" data-k="crowd" min="0" max="1000" value="${toCrowd(people)}" aria-label="${L("People in the evening")}"><input type="number" data-k="crowdn" min="0" max="${SITE_MOST}" step="500" value="${people}" aria-label="${L("People in the evening")}"><small>${L("people")}</small></div>
    <div class="brow bwhen bpattern">${patterns}</div>
    <p class="bnote">${c ? CROWD_PATTERNS[c.pattern].text + where + lineup : L("Your flows are set by hand under Advanced. The slider or a pattern replaces them.")}</p>`;
}

function flowRow(site, f, i) {
  const opt = (id, label) => `<option value="${id}"${id === f.to || id === f.from ? " selected" : ""}>${label}</option>`, from = placeIn(site, f.from);
  const froms = site.places.map(p => `<option value="${p.id}"${p.id === f.from ? " selected" : ""}>${siteName(site, p)}</option>`).join("");
  const tos = site.places.filter(p => p.id !== f.from).map(p => opt(p.id, siteName(site, p))).join("") + (from && from.kind !== "gate" ? opt("@toilet", L("Toilets (and back)", "Toiletten (en terug)")) : "");
  const when = WHEN.map(([k, name, t0, t1]) => `<button data-k="when" data-w="${k}" aria-pressed="${f.t0 === t0 && f.t1 === t1}">${name}</button>`).join("");
  return `<div class="bflow" data-i="${i}" style="--c:${from ? placeOf(site, from).color : "#888"}">
    <div class="brow"><select data-k="from" aria-label="${L("From", "Van")}">${froms}</select><span class="arr">→</span><select data-k="to" aria-label="${L("To", "Naar")}">${tos}</select><button class="bx" data-k="del" title="${L("Remove this flow", "Haal deze stroom weg")}">×</button></div>
    <div class="brow"><input type="range" data-k="slide" min="0" max="1000" value="${toSlider(f.people)}" aria-label="${L("People per hour", "Mensen per uur")}"><input type="number" data-k="people" min="0" max="${PEOPLE_MAX}" step="100" value="${f.people}"><small>${L("/hour", "/uur")}</small></div>
    <div class="brow bwhen">${when}</div>
    ${spanRow("t", f.t0, f.t1)}
    <small class="btotal">${flowTotal(f)}</small>
    ${arrivalHtml(site, f)}
  </div>`;
}

// A selected gate's ticket scan: none, at the gate, after an approach or as a ticket check, and how fast it goes.
function checkHtml(site, p) {
  const c = p.check || "", heads = siteHeads(site);
  return `<div class="label bsub">${L("Ticket scan")}</div><div class="brow bseg bchecks">${CHECK_NAMES.map(([k, n]) => `<button data-k="check" data-v="${k}" aria-pressed="${c === k}">${n}</button>`).join("")}</div>`
    + (c ? `<div class="brow"><input type="number" data-k="lanes" min="1" max="${LANES_MAX}" step="1" value="${p.lanes}" aria-label="${L("Scanners")}"><small>${L("scanners")}</small><input type="number" data-k="scan" min="${SCAN_RANGE[0]}" max="${SCAN_RANGE[1]}" step="0.1" value="${p.scan}" aria-label="${L("Seconds per visitor")}"><small>${L("s each")}</small></div>` : "")
    + (c === "approach" ? `<div class="brow"><small>${L("Approach")}</small><input type="range" data-k="depth" min="${DEPTH_RANGE[0]}" max="${DEPTH_RANGE[1]}" value="${p.depth}" aria-label="${L("Length of the approach")}"><small class="bval">${p.depth} m</small></div>` : "")
    + `<p class="bnote">${CHECK_TEXT[c]}${c ? ` <span class="bscan">${L(`Together they scan about ${fmt(scanPerHour(p, heads))} people per hour.`)}</span>` : ""}</p>`;
}

function placeLimitHtml(site, p) {
  if (!["stage", "hall"].includes(p.kind)) return "";
  const b = groundOf(placeOf(site, p)), area = (b.x1 - b.x0) * (b.y1 - b.y0), heads = siteHeads(site);
  const capacity = p.maxDensity ? Math.floor(area * p.maxDensity / heads) * heads : null;
  return `<div class="brow"><small>${L("Audience limit")}</small><input type="number" min="0.1" max="10" step="0.1" data-k="density" value="${p.maxDensity || ""}" placeholder="${L("None")}" aria-label="${L("Audience limit in people per square metre")}"><small>${L("people/m²")}</small></div>`
    + `<p class="bnote">${capacity == null ? L(`${fmt(area)} m² · leave blank for no limit.`) : L(`${fmt(area)} m² · ${fmt(capacity)} places. The rest wait for space.`)}</p>`;
}

function selectedHtml(site) {
  const sel = builder.sel, remove = `<button class="bbtn" data-k="remove">${L("Remove", "Weghalen")}</button>`;
  if (!sel) return "";
  if (sel.kind !== "place") return `<div class="bsec"><div class="label">${{ path: L("Path", "Pad"), wall: L("Building", "Gebouw"), water: L("Water", "Water") }[sel.kind]}</div><div class="brow">${remove}</div></div>`;
  const p = placeIn(site, sel.id), sizes = p.kind === "gate" ? "" : `<div class="brow bseg">${PLACE_SIZE_NAMES.map((n, i) => `<button data-k="psize" data-v="${i}" aria-pressed="${p.size === i}">${n}</button>`).join("")}</div>`;
  return `<div class="bsec"><div class="label">${BUILD_TOOLS[p.kind].name}</div>
    <div class="brow"><input type="text" data-k="pname" maxlength="40" value="${p.name || ""}" placeholder="${p.name ? "" : siteName(site, p)}" aria-label="${L("Name", "Naam")}" spellcheck="false"></div>
    ${sizes}<div class="brow">${p.kind === "gate" ? "" : `<button class="bbtn" data-k="turn" title="R">${L("Turn", "Draai")}</button>`}${remove}</div>
    ${p.kind === "gate" ? checkHtml(site, p) : placeLimitHtml(site, p)}</div>`;
}

// The last train note and goal summary in the builder, using the same effective minimum as the game.
function trainNote(site, heads = siteHeads(site)) {
  const train = site.train, coming = trainComing(site, train.gate, train.at, heads);
  const effective = trainEffective(train.people, heads), minPeople = trainFloor(heads);
  const step = train.people >= minPeople && effective !== train.people
    ? L(` At this scale, the train needs at least ${fmt(effective)} people.`)
    : "";
  return L(`About ${fmt(coming.people)} people head for it before it leaves.${step} The evening ends when it leaves, and the train decides whether it passes.`);
}
function trainGoalHtml(site, heads = siteHeads(site)) {
  const people = site.train.people, effective = trainEffective(people, heads), minPeople = trainFloor(heads);
  if (people < minPeople) return L(`The train decides: at least <b>${fmt(people)}</b> people on it.`);
  return effective === people
    ? L(`At least <b>${fmt(effective)}</b> on the train.`)
    : L(`At least <b>${fmt(effective)}</b> on the train (${fmt(people)} rounds up at this scale).`);
}

// The program, the rain and the last train: each a section of the column, off until the maker adds it.
function closingText(site) {
  const planned = homePlan(site), when = siteClock(closingAt(site));
  if (!planned.length) return site.train && site.train.at <= closingAt(site)
    ? L("The train leaves before automatic departures.") : L(`Anyone still here heads home from ${when}.`);
  return L(`From ${when} · `) + planned.map(f => `${f.name} → ${L("exit")} ≈ ${fmt(f.people)}`).join(" · ");
}

function extrasHtml(site) {
  const hours = Array.from({ length: 24 }, (_, h) => `<option value="${h}"${(site.startHour ?? 12) === h ? " selected" : ""}>${h}:00</option>`).join("");
  const acts = (site.program || []).map((s, i) => `<div class="bact" data-i="${i}" style="--c:${PROGRAM_COLORS[i % PROGRAM_COLORS.length]}">
    <div class="brow"><input type="text" data-k="pgname" maxlength="40" value="${s.name}" aria-label="${L("Name of the act")}" spellcheck="false"><small class="bval">${spanText(s.t0, s.t1)}</small><button class="bx" data-k="pgdel" title="${L("Remove this act")}">×</button></div>
    ${spanRow("pg", s.t0, s.t1)}</div>`).join("");
  const program = `<div class="bsec"><div class="bhead"><span class="label">${L("Program")}</span>${(site.program || []).length < PROGRAM_MAX ? `<button class="bbtn" data-k="pgadd">${L("+ Act")}</button>` : ""}</div>
    <div class="brow"><small>${L("Starts at")}</small><select data-k="hour" aria-label="${L("Start of the evening")}">${hours}</select></div>
    ${acts || `<p class="bnote">${site.crowd ? L("Without a program, the crowd brings its own lineup (see Flows). Add acts to set the changeovers yourself.") : L("Without a program, one main act plays from when the first crowd has arrived until people leave. Name the acts to show them on the timeline and in the result.")}</p>`}
    <p class="bnote">${L("An act alone has no arrival goal. Under a flow to a stage or hall, choose Arrive by to set one.")}</p></div>`;
  const rain = site.rain, heads = siteHeads(site), spots = site.places.filter(p => p.kind === "stage" || p.kind === "food");
  const seeking = rain ? rain.seek.reduce((n, s) => n + s.people, 0) : 0, tent = SHELTER_CAP * heads;
  const rainHtml = `<div class="bsec"><div class="bhead"><span class="label">${L("Rain")}</span><label class="bcheck"><input type="checkbox" data-k="rain"${rain ? " checked" : ""}><span>${L("A shower")}</span></label></div>`
    + (rain ? `<div class="brow"><small>${L("Falls")}</small><small class="bval" data-v="rain">${spanText(rain.t0, rain.t1)}</small></div>${spanRow("r", rain.t0, rain.t1)}
      <div class="label bsub">${L("People who run for shelter")}</div>`
      + (spots.map(p => `<div class="brow bseek"><span>${siteName(site, p)}</span><input type="number" data-k="seek" data-from="${p.id}" min="0" max="${SITE_MOST}" step="50" value="${(rain.seek.find(s => s.from === p.id) || {}).people || 0}" aria-label="${L(`People at ${siteName(site, p)} who seek shelter`)}"></div>`).join("")
        || `<p class="bnote">${L("Place a stage or a food court: people there run for cover.")}</p>`)
      + `<p class="bnote bshelter">${L(`${fmt(seeking)} people seek shelter. A tent holds ${fmt(tent)}, so the player needs at least ${Math.ceil(seeking / tent)} ${Math.ceil(seeking / tent) === 1 ? "tent" : "tents"}. They walk back when the rain stops.`)}</p>`
    : `<p class="bnote">${L("Rain sends the crowd at the stages to shelter tents that the player places.")}</p>`) + `</div>`;
  const train = site.train, gates = site.places.filter(p => p.kind === "gate" && !isTicket(p));
  const trainHtml = `<div class="bsec"><div class="bhead"><span class="label">${L("Last train")}</span><label class="bcheck"><input type="checkbox" data-k="train"${train ? " checked" : ""}><span>${L("A train")}</span></label></div>`
    + (train ? `<div class="brow"><small>${L("From")}</small><select data-k="tgate" aria-label="${L("Station")}">${gates.map(p => `<option value="${p.id}"${p.id === train.gate ? " selected" : ""}>${siteName(site, p)}</option>`).join("")}</select></div>
      <div class="brow"><small>${L("Leaves")}</small><input type="range" data-k="tat" min="1" max="${EVENING_MINUTES * 4}" value="${train.at * 4}" aria-label="${L("Departure")}"><small class="bval" data-v="tat">${siteClock(train.at)}</small></div>
      <div class="brow"><small>${L("At least")}</small><input type="number" data-k="tpeople" min="0" max="${SITE_MOST}" step="50" value="${train.people}" aria-label="${L("People who must catch it")}"><small>${L("people on it")}</small></div>
      <p class="bnote btrain">${trainNote(site, heads)}</p>`
    : `<p class="bnote">${L("A last train ends the evening. The player must get enough people to it in time.")}</p>`) + `</div>`;
  const close = `<div class="bsec"><div class="bhead"><span class="label">${L("Automatic departures")}</span></div>
    <p class="bnote" data-v="closing">${closingText(site)}</p>
    <div class="brow"><small>${L("From")}</small><input type="range" min="${lastPlanned(site) * 4}" max="${EVENING_MINUTES * 4}" value="${closingAt(site) * 4}" data-k="closing" aria-label="${L("Send remaining visitors home from")}"><small data-v="closeAt">${siteClock(closingAt(site))}</small>
    <button class="bbtn" data-k="autoclose"${site.closeAt == null ? " disabled" : ""}>${L("Auto")}</button></div>
    <p class="bnote">${site.fixed ? L("Auto: after the last flow or act, whichever ends later.") : L("Auto: after the last flow.")}</p></div>`;
  return `<div class="bprogram">${program}${close}${rainHtml}</div><div class="bgoals">${trainHtml}</div>`;
}

function showSiteSection(section) {
  $("bside").dataset.view = section;
  for (const button of $("bnav").children) button.ariaPressed = button.dataset.v === section;
  $("bside").scrollTop = 0;
}

function renderSide() {
  const site = builder.site, s = builder.site.budget;
  $("bsel").innerHTML = selectedHtml(site);
  $("bcrowd").innerHTML = crowdHtml(site);
  // open the flows when they become hand-made, close them when the crowd makes them again
  const manual = !site.crowd ? "1" : "";
  if ($("badv").dataset.manual !== manual) { $("badv").dataset.manual = manual; $("badv").open = !!manual; }
  $("bflown").textContent = `(${site.flows.length})`;
  $("badvnote").textContent = site.crowd ? L("Made from the crowd. Change a flow to set them all by hand.") : L("Set by hand.");
  // a big crowd makes hundreds of flows: draw them only while Advanced is open
  $("bflows").innerHTML = !$("badv").open ? "" : site.flows.map((f, i) => flowRow(site, f, i)).join("") || `<p class="bnote">${L("Nobody walks anywhere yet. A flow says who walks where, how many per hour and when.", "Nog niemand loopt ergens heen. Een stroom zegt wie waarheen loopt, hoeveel per uur en wanneer.")}</p>`;
  $("bextra").innerHTML = extrasHtml(site);
  $("bbudget").value = s ?? ""; $("bbudget").disabled = s === null; $("bfree").checked = s === null;
}

// The numbers that follow every change: the crowd, the scale it plays at, the goal and what is still wrong.
function renderSiteNumbers() {
  const site = builder.site, crowd = siteCrowd(site), heads = siteHeads(site);
  $("bpeople").textContent = fmt(crowd);
  $("bexamples").textContent = site.places.length ? L("Examples") : L("Start from an example");
  const budget = site.budget == null ? L("No limit") : `€ ${fmt(site.budget)}`;
  $("bsummary").textContent = `${budget} · ${siteTarget(site)}`;
  $("blegacy").hidden = !!site.fixed;
  if (!site.fixed) {
    const reset = site.goal || site.par ? L(" This clears the old score and par goals.") : "";
    $("bswitch").textContent = L("Switching starts new records. Auto departures also wait for the last act.") + reset + L(" You can undo this.");
  }
  const cap = n => fmt(KINDS.wide.cap * perHourAt(n));
  const scale = site.fixed ? siteScale(site)
    : L(`Legacy: a wide path carries ${cap(heads)}/hour. Above ${fmt(SITE_SMOOTH * SITE_HEADS_MIN)} visitors, paths and ticket scanners handle more people as the crowd grows. Fixed capacity keeps them constant (${cap(SITE_HEADS_MIN)}/hour on a wide path).`);
  $("bscale").innerHTML = scale
    + (crowd / heads > SITE_SMOOTH || heads > 16 ? ` <b>${L("A jam this large can slow the simulation.")}</b>` : "");
  const par = site.par ? ` <span class="bpar">${L(`Par € ${fmt(site.par.cost)} · ${rhoText(site.par.calm)}`)} <button class="bx" data-k="nopar" title="${L("Clear par")}">×</button></span>` : "";
  const primary = site.train ? trainGoalHtml(site, heads)
    : site.goal ? L(`<b>${fmt(site.goal)} points</b> to beat`, `<b>${fmt(site.goal)} punten</b> om te verslaan`) : "";
  const goals = [primary, arrivalGoal(site)].filter(Boolean);
  $("bgoal").innerHTML = (goals.join(" + ") || L("Play your site to set a score goal. For a deadline, add an act under Program, then pick Arrive by under Flows.", "Nog geen. Speel je terrein en maak dan je score het doel.")) + par;
  $("bnogoal").hidden = !site.goal || !!site.train;
  const problems = siteProblems(site);
  builder.problems = problems;
  $("bprob").innerHTML = problems.length ? `<div class="label">${L("To do", "Nog te doen")}</div>` + problems.map((p, i) => `<button data-k="problem" data-v="${i}" class="${p.block ? "" : "soft"}">${p.text}</button>`).join("") : "";
  $("bplay").disabled = problems.some(p => p.block);
  $("bundo").disabled = !builder.undo.length; $("bredo").disabled = !builder.redo.length;
  // what a held slider or field changes in the column: the clocks and totals beside it
  const rain = site.rain, train = site.train, side = $("bside"), text = (sel, value) => { const el = side.querySelector(sel); if (el) el.textContent = value; };
  for (const note of side.querySelectorAll('[data-v="arrival"]')) {
    const f = site.flows[+note.closest(".bflow").dataset.i];
    const goal = f && arrivalWindow(site, f, heads);
    note.textContent = goal ? L(`Up to ${fmt(goal.limit)} can set off by ${siteClock(goal.act.t0)}. Allow time to walk.`)
      + (goal.need !== f.target.people ? L(` At this scale the goal rounds up to ${fmt(goal.need)}.`) : "") : "";
  }
  text('[data-v="closing"]', closingText(site));
  text('[data-v="closeAt"]', siteClock(closingAt(site)));
  const close = side.querySelector('[data-k="closing"]');
  if (close) { close.min = lastPlanned(site) * 4; close.value = closingAt(site) * 4; }
  const auto = side.querySelector('[data-k="autoclose"]');
  if (auto) auto.disabled = site.closeAt == null;
  if (rain) {
    text('[data-v="rain"]', spanText(rain.t0, rain.t1));
    const seeking = rain.seek.reduce((n, s) => n + s.people, 0), tent = SHELTER_CAP * heads, tents = Math.ceil(seeking / tent);
    text(".bshelter", L(`${fmt(seeking)} people seek shelter. A tent holds ${fmt(tent)}, so the player needs at least ${tents} ${tents === 1 ? "tent" : "tents"}. They walk back when the rain stops.`));
  }
  if (train) {
    text('[data-v="tat"]', siteClock(train.at));
    text(".btrain", trainNote(site, heads));
  }
  for (const row of side.querySelectorAll(".bact")) { const s = site.program[+row.dataset.i]; if (s) text(`.bact[data-i="${row.dataset.i}"] .bval`, spanText(s.t0, s.t1)); }
  const p = builder.sel?.kind === "place" && placeIn(site, builder.sel.id);
  if (p?.check) { text(".bscan", L(`Together they scan about ${fmt(scanPerHour(p, heads))} people per hour.`)); if (p.depth) text('#bsel .bval', `${p.depth} m`); }
}

// A flow's own fields follow the one that was changed.
function syncFlow(row, f, k) {
  if (k !== "slide") row.querySelector('[data-k="slide"]').value = toSlider(f.people);
  if (k !== "people") row.querySelector('[data-k="people"]').value = f.people;
  row.querySelector('[data-k="t0"]').value = f.t0 * 4; row.querySelector('[data-k="t1"]').value = f.t1 * 4;
  for (const b of row.querySelectorAll('[data-k="when"]')) { const w = WHEN.find(x => x[0] === b.dataset.w); b.ariaPressed = f.t0 === w[2] && f.t1 === w[3]; }
  row.querySelector(".btotal").textContent = flowTotal(f);
}

// A new flow: the first entrance and destination that have none yet, there before the show and back after it, as
// many leaving as came. Nobody comes out of a ticket check; it can be where people go.
function nextFlow(site) {
  const gates = site.places.filter(p => p.kind === "gate" && !isTicket(p)), goals = site.places.filter(p => p.kind !== "gate" || isTicket(p)), has = (a, b) => site.flows.some(f => f.from === a.id && f.to === b.id);
  if (!gates.length || !goals.length) return null;
  for (const g of gates) for (const d of goals) if (!has(g, d)) return { from: g.id, to: d.id, people: 800, t0: 0, t1: 7 };
  for (const d of goals.filter(d => !isTicket(d))) for (const g of gates) if (!has(d, g)) {
    const came = site.flows.filter(f => f.to === d.id).reduce((n, f) => n + f.people * (f.t1 - f.t0), 0);
    return { from: d.id, to: g.id, people: Math.max(100, Math.round(came / 4 / gates.length / 100) * 100), t0: 15, t1: 19 };
  }
  return { from: gates[0].id, to: goals[0].id, people: 800, t0: 0, t1: 7 };
}

// A flow that would bring more than SITE_MOST people in an evening brings as many as still fit. Returns whether it did.
function capFlow(s, f) {
  const over = siteCrowd(s) - SITE_MOST;
  if (over <= 0 || placeIn(s, f.from).kind !== "gate") return false;
  f.people = Math.max(0, Math.floor((f.people - over * 5 / (f.t1 - f.t0)) / 100) * 100);
  toast(L(`That is as many as a site can hold: ${fmt(SITE_MOST)} people in an evening. More would take too long to work out.`, `Meer past er niet op een terrein: ${fmt(SITE_MOST)} mensen op een avond. Meer zou te lang duren om uit te rekenen.`), true);
  return true;
}

// The rain, with as many seeking shelter as a quarter of who stands at each stage when it starts.
function newRain(s) {
  const t0 = 9, t1 = 11.5;
  return { t0, t1, seek: s.places.filter(p => p.kind === "stage").map(p => ({ from: p.id, people: Math.max(0, Math.round(standingAt(s, p.id, t0) / 4 / 50) * 50) })).filter(x => x.people) };
}
// The last train, from the first gate people head for, as late as the evening allows, for most of who walk there.
function newTrain(s) {
  const gates = s.places.filter(p => p.kind === "gate" && !isTicket(p)), heads = siteHeads(s);
  const coming = g => trainComing(s, g.id, 19.5, heads);
  const g = gates.find(g => coming(g).visitors > 0) || gates.find(g => coming(g).people > 0) || gates[0];
  if (!g) return null;
  const c = coming(g), minPeople = trainFloor(heads), maxPeople = Math.floor(c.visitors * heads + TRAIN_EPS);
  const raw = Math.round(c.people * 0.8 / 50) * 50 || Math.round(c.people * 0.8);
  return { gate: g.id, at: 19.5, people: c.visitors > 0 ? Math.min(maxPeople, Math.max(minPeople, raw)) : 0 };
}

$("bside").addEventListener("input", e => {
  const el = e.target, k = el.dataset.k, row = el.closest(".bflow"), act = el.closest(".bact");
  if (row) {
    const i = +row.dataset.i;
    let capped = false;
    siteEdit(s => {
      const f = s.flows[i];
      delete s.crowd;
      if (k === "slide") f.people = fromSlider(+el.value);
      if (k === "arrivalPeople") f.target.people = Math.max(1, Math.min(SITE_MOST, Math.round(+el.value || 0)));
      if (k === "people") f.people = Math.max(0, Math.min(PEOPLE_MAX, Math.round(+el.value || 0)));
      if (k === "t0" || k === "t1") moveSpan(f, k[1], +el.value);
      capped = capFlow(s, f);
    }, { held: true });
    syncFlow(row, builder.site.flows[i], capped ? "" : k);
  } else if (k === "crowd" || k === "crowdn") {
    const people = k === "crowd" ? fromCrowd(+el.value) : Math.max(0, Math.min(SITE_MOST, Math.round(+el.value || 0)));
    siteEdit(s => { s.crowd = { people, pattern: s.crowd?.pattern || CROWD_START.pattern }; }, { held: true });
    const other = $("bcrowd").querySelector(`[data-k="${k === "crowd" ? "crowdn" : "crowd"}"]`);
    other.value = k === "crowd" ? people : toCrowd(people);
  } else if (act) {
    // A linked deadline changes the win condition; ordinary labels do not.
    const i = +act.dataset.i;
    siteEdit(s => {
      const a = s.program[i];
      if (k === "pgname") a.name = cleanName(el.value).trim() || L("Act");
      else moveSpan(a, k.slice(2), +el.value);
    }, { held: true, keepGoal: k === "pgname" || !builder.site.flows.some(f => f.target?.act === i) });
    const a = builder.site.program[i];
    act.querySelector('[data-k="pg0"]').value = a.t0 * 4; act.querySelector('[data-k="pg1"]').value = a.t1 * 4;
  } else if (k === "r0" || k === "r1") {
    siteEdit(s => moveSpan(s.rain, k[1], +el.value), { held: true });
    el.parentElement.querySelector('[data-k="r0"]').value = builder.site.rain.t0 * 4; el.parentElement.querySelector('[data-k="r1"]').value = builder.site.rain.t1 * 4;
  } else if (k === "seek") {
    siteEdit(s => {
      const people = Math.max(0, Math.min(SITE_MOST, Math.round(+el.value || 0))), seek = s.rain.seek.find(x => x.from === el.dataset.from);
      if (seek) seek.people = people; else s.rain.seek.push({ from: el.dataset.from, people });
      s.rain.seek = s.rain.seek.filter(x => x.people > 0);
    }, { held: true });
  } else if (k === "closing") siteEdit(s => { s.closeAt = +el.value / 4; }, { held: true });
  else if (k === "tat") siteEdit(s => { s.train.at = Math.max(1, +el.value) / 4; }, { held: true });
  else if (k === "tpeople") siteEdit(s => { s.train.people = Math.max(0, Math.min(SITE_MOST, Math.round(+el.value || 0))); }, { held: true });
  else if (k === "lanes" || k === "scan") {
    const [lo, hi] = k === "lanes" ? [1, LANES_MAX] : SCAN_RANGE, v = +el.value;
    if (v >= lo && v <= hi) siteEdit(s => { placeIn(s, builder.sel.id)[k] = k === "lanes" ? Math.round(v) : tenth(v); }, { held: true });
  } else if (k === "depth") {
    const v = +el.value;
    $("bsel").querySelector(".bval").textContent = `${v} m`;
  } else if (k === "pname") {
    siteEdit(s => { const p = placeIn(s, builder.sel.id), name = cleanName(el.value).trim(); if (name) p.name = name; else delete p.name; }, { held: true, keepGoal: true });
  }
});
// let go of a slider or leave a field: the next change is a step of its own, and names show everywhere
$("bside").addEventListener("change", e => {
  const el = e.target, k = el.dataset.k, row = el.closest(".bflow");
  builder.held = false;
  flushSiteSave();
  if (row && (k === "from" || k === "to")) {
    siteEdit(s => {
      const f = s.flows[+row.dataset.i];
      delete s.crowd;
      if (f[k] !== el.value) delete f.target;
      f[k] = el.value;
      // a flow goes somewhere else than where it starts, and only from a place people stand at to the toilets
      if (f.to === f.from || (f.to === "@toilet" && placeIn(s, f.from).kind === "gate")) f.to = s.places.find(p => p.id !== f.from).id;
      capFlow(s, f);
    });
  } else if (k === "arrivalAct") {
    siteEdit(s => {
      const f = s.flows[+row.dataset.i], act = +el.value;
      delete s.crowd;
      if (act < 0) delete f.target;
      else {
        const planned = Math.floor(flowPeople(f, 0, s.program[act].t0) * 0.8);
        f.target = { act, people: f.target?.people ?? Math.max(1, Math.min(SITE_MOST, planned)) };
      }
    });
  } else if (k === "density") {
    siteEdit(s => {
      const p = placeIn(s, builder.sel.id);
      if (el.value === "") delete p.maxDensity;
      else p.maxDensity = tenth(Math.max(0.1, Math.min(10, +el.value)));
    });
    renderSide();
  } else if (k === "arrivalPeople" || k === "crowd" || k === "crowdn") renderSide();
  else if (k === "hour") siteEdit(s => { s.startHour = +el.value; }, { keepGoal: true });
  else if (k === "rain") siteEdit(s => { if (el.checked) s.rain = newRain(s); else delete s.rain; });
  else if (k === "train") {
    const train = el.checked && newTrain(builder.site);
    if (el.checked && !train) { el.checked = false; refuse(L("First place an entrance: the train leaves from there.")); return; }
    siteEdit(s => { if (train) s.train = train; else delete s.train; });
  } else if (k === "tgate") siteEdit(s => { s.train.gate = el.value; });
  else if (k === "depth") reshape(builder.sel.id, p => { p.depth = Math.round(+el.value); });
  else if (k === "lanes" || k === "scan") renderSide();
  else if (/^pg[01]$/.test(k)) {
    // Keep focus while adjusting the deadline with the arrow keys.
    const i = +el.closest(".bact").dataset.i, a = builder.site.program[i];
    for (const option of $("bflows").querySelectorAll(`[data-k="arrivalAct"] option[value="${i}"]`))
      option.textContent = `${a.name} · ${siteClock(a.t0)}`;
  } else if (k === "pname" || k === "pgname" || k === "seek" || k === "tpeople" || k === "tat" || /^r[01]$/.test(k)) renderBuilder();
});
$("bside").addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) return;
  const k = b.dataset.k, row = b.closest(".bflow"), sel = builder.sel;
  if (k === "view") showSiteSection(b.dataset.v);
  else if (k === "fixed") siteEdit(s => { s.fixed = true; });
  else if (k === "autoclose") siteEdit(s => { delete s.closeAt; });
  else if (k === "del") siteEdit(s => { delete s.crowd; s.flows.splice(+row.dataset.i, 1); });
  else if (k === "when") { const [, , t0, t1] = WHEN.find(w => w[0] === b.dataset.w); siteEdit(s => { delete s.crowd; capFlow(s, Object.assign(s.flows[+row.dataset.i], { t0, t1 })); }); }
  else if (k === "pattern") siteEdit(s => { s.crowd = { people: s.crowd ? s.crowd.people : Math.min(SITE_MOST, Math.round(siteCrowd(s) / 100) * 100) || CROWD_START.people, pattern: b.dataset.v }; });
  else if (k === "remove") removeThing(sel);
  else if (k === "turn") reshape(sel.id, p => { p.face = { n: "e", e: "s", s: "w", w: "n" }[p.face]; });
  else if (k === "psize") reshape(sel.id, p => { p.size = +b.dataset.v; });
  // a new check starts with the numbers of the old one; the gate's paths come along to where its scanners stand
  else if (k === "check") reshape(sel.id, p => {
    const keep = { lanes: p.lanes || CHECK_START.lanes, scan: p.scan || CHECK_START.scan };
    for (const key of ["check", "lanes", "scan", "depth"]) delete p[key];
    if (b.dataset.v) Object.assign(p, { check: b.dataset.v, ...keep }, b.dataset.v === "approach" ? { depth: CHECK_START.depth } : {});
  });
  else if (k === "pgadd") siteEdit(s => {
    const program = s.program || (s.program = []), last = program.at(-1), t0 = last ? Math.min(last.t1 + 0.5, EVENING_MINUTES - 2) : 7;
    program.push({ name: L(`Act ${program.length + 1}`), t0, t1: Math.min(t0 + 3, EVENING_MINUTES) });
  }, { keepGoal: true });
  else if (k === "pgdel") {
    const i = +b.closest(".bact").dataset.i;
    siteEdit(s => {
      s.program.splice(i, 1);
      if (!s.program.length) delete s.program;
      for (const f of s.flows) if (f.target) {
        if (f.target.act === i) delete f.target;
        else if (f.target.act > i) f.target.act--;
      }
    }, { keepGoal: !builder.site.flows.some(f => f.target?.act === i) });
  }
  else if (k === "nopar") siteEdit(s => { delete s.par; }, { keepGoal: true });
  else if (k === "problem") { const p = builder.problems[+b.dataset.v]; if (p.at) builder.ring = { at: p.at, until: performance.now() + 3500 }; }
});
$("badv").addEventListener("toggle", () => { if ($("badv").open) renderSide(); });
$("badd").onclick = () => {
  const f = nextFlow(builder.site);
  if (!f) { refuse(L("First place an entrance and somewhere to go.", "Zet eerst een ingang neer en een plek om heen te gaan.")); return; }
  siteEdit(s => { delete s.crowd; s.flows.push(f); capFlow(s, f); });
  $("bflows").lastElementChild.scrollIntoView({ block: "nearest" });
};
$("bbudget").oninput = () => siteEdit(s => { s.budget = Math.max(0, Math.round(+$("bbudget").value || 0)); }, { held: true, keepGoal: true });
$("bbudget").onchange = () => { builder.held = false; flushSiteSave(); };
$("bfree").onchange = () => siteEdit(s => { s.budget = $("bfree").checked ? null : siteBudget(s.size); }, { keepGoal: true });
$("bnogoal").onclick = () => siteEdit(s => { s.goal = null; }, { keepGoal: true });
$("bname").oninput = () => siteEdit(s => { s.name = cleanName($("bname").value) || L("My site", "Mijn terrein"); }, { held: true, keepGoal: true });
$("bname").onchange = () => { builder.held = false; flushSiteSave(); };
$("bsizes").onclick = e => {
  const b = e.target.closest("button");
  if (!b) return;
  const size = +b.dataset.size, old = builder.site;
  if (size === old.size) return;
  const site = structuredClone(old);
  site.size = size;
  const [w, h] = SITE_SIZES[size];
  // Move entrances and their path ends together. Keep each gate on its own side.
  for (const p of site.places) if (p.kind === "gate") {
    const why = reshapePlace(site, p, () => {
      if (p.face === "e") p.x = w - 4;
      if (p.face === "s") p.y = h - 4;
    });
    if (why) return refuse(why);
  }
  if (size < old.size) {
    // A smaller map must not strand objects beyond the new camera bounds.
    const outside = site.places.some(p => footprint(placeOf(site, p)).some(r => r.x1 > w || r.y1 > h))
      || site.paths.some(p => [p.a, p.b].some(([x, y]) => x > w || y > h))
      || [...site.water, ...site.walls].some(o => o.kind === "ellipse" ? o.x - o.rx >= w || o.y - o.ry >= h : o.x0 >= w || o.y0 >= h);
    if (outside) return refuse(L("Move or remove objects outside the smaller site first."));
  }
  if (site.budget === siteBudget(old.size) && !site.places.length && !site.paths.length && !site.water.length && !site.walls.length) site.budget = siteBudget(size);
  siteEdit(s => Object.assign(s, site), { ground: "size" });
};
$("bundo").onclick = () => siteUndo(builder.undo, builder.redo);
$("bredo").onclick = () => siteUndo(builder.redo, builder.undo);
$("bplay").onclick = () => playSite(builder.site, true);

// ---------- Changing the map ----------
// Move, turn or resize place p of site s; the paths that ended at its point come along. Returns why it cannot be so.
function reshapePlace(s, p, change) {
  const old = placeOf(s, p);
  change(p);
  const now = placeOf(s, p);
  const moved = s.paths.filter(path => [path.a, path.b].some(end => dist(end[0], end[1], old.x, old.y) < 0.5));
  for (const path of moved) for (const end of [path.a, path.b]) if (dist(end[0], end[1], old.x, old.y) < 0.5) { end[0] = tenth(now.x); end[1] = tenth(now.y); }
  return placeTrouble(s, p) || moved.map(path => pathTrouble(s, path)).find(Boolean) || null;
}
// Try a change of a place on a copy first: when it cannot be, say why.
function reshape(id, change) {
  const copy = JSON.parse(JSON.stringify(builder.site)), why = reshapePlace(copy, placeIn(copy, id), change);
  if (why) { refuse(why); renderSide(); return; }
  siteEdit(s => reshapePlace(s, placeIn(s, id), change), { ground: "again" });
}

// What lies under a point: a place, a path, a building or water.
function pathAt(site, x, y) {
  let best = -1, bd = Infinity;
  site.paths.forEach((p, i) => { const d = projectOnSegment(x, y, ...p.a, ...p.b).d; if (d < KINDS[p.kind].w / 2 + 1 && d < bd) { bd = d; best = i; } });
  return best;
}
function thingAt(x, y) {
  const site = builder.site;
  for (const p of site.places) { const q = placeOf(site, p); if (dist(x, y, q.x, q.y) < 4 || footprint(q).some(r => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1)) return { kind: "place", id: p.id }; }
  const i = pathAt(site, x, y);
  if (i >= 0) return { kind: "path", i };
  for (let k = site.walls.length - 1; k >= 0; k--) if (inBuilding({ walls: [site.walls[k]] }, x, y, 0)) return { kind: "wall", i: k };
  for (let k = site.water.length - 1; k >= 0; k--) if (inWater({ water: [site.water[k]] }, x, y, 0)) return { kind: "water", i: k };
  return null;
}
function select(sel) { builder.sel = sel; renderSide(); }

// A place goes with its flows, the shelter its crowd runs for and the train that leaves from it.
function removeThing(sel) {
  siteEdit(s => {
    if (sel.kind === "place") {
      s.places = s.places.filter(p => p.id !== sel.id); s.flows = s.flows.filter(f => f.from !== sel.id && f.to !== sel.id);
      if (s.rain) s.rain.seek = s.rain.seek.filter(x => x.from !== sel.id);
      if (s.train?.gate === sel.id) delete s.train;
    } else ({ path: s.paths, wall: s.walls, water: s.water })[sel.kind].splice(sel.i, 1);
  }, { ground: "again" });
  builder.sel = null; renderSide();
}

// A new place where the pointer is: an entrance on the fence, anything else facing the middle of the site.
function newPlace(site, kind, x, y) {
  const [w, h] = siteSize(site), id = "p" + (1 + Math.max(0, ...site.places.map(p => +p.id.slice(1))));
  if (kind === "gate") return { id, kind, ...gateSpot(x, y, w, h), size: 0 };
  const dx = (w / 2 - x) / w, dy = (h / 2 - y) / h;
  const face = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "e" : "w") : (dy > 0 ? "s" : "n");
  return { id, kind, x: half(x), y: half(y), face, size: builder.size };
}
function addPlace(kind, x, y) {
  const p = newPlace(builder.site, kind, x, y), why = placeTrouble({ ...builder.site, places: [...builder.site.places, p] }, p);
  if (why) { refuse(why); return; }
  siteEdit(s => { s.places.push(p); }, { ground: "again" });
  select({ kind: "place", id: p.id });
}

// The water or building a drag spans, or null while it is too small.
function dragShape(d) {
  const x0 = tenth(Math.min(d.x0, d.x1)), x1 = tenth(Math.max(d.x0, d.x1)), y0 = tenth(Math.min(d.y0, d.y1)), y1 = tenth(Math.max(d.y0, d.y1));
  if (x1 - x0 < 3 || y1 - y0 < 3) return null;
  if (d.tool === "pond") return { kind: "ellipse", x: tenth((x0 + x1) / 2), y: tenth((y0 + y1) / 2), rx: tenth((x1 - x0) / 2), ry: tenth((y1 - y0) / 2) };
  return d.tool === "water" ? { kind: "rect", x0, y0, x1, y1 } : { x0, y0, x1, y1 };
}

// The site with the dragged thing moved by (dx, dy), and why it cannot be there.
function movedSite(sel, dx, dy) {
  const s = JSON.parse(JSON.stringify(builder.site));
  if (sel.kind === "place") {
    const p = placeIn(s, sel.id), [w, h] = siteSize(s);
    return { s, why: reshapePlace(s, p, () => Object.assign(p, p.kind === "gate" ? gateSpot(p.x + dx, p.y + dy, w, h) : { x: half(p.x + dx), y: half(p.y + dy) })) };
  }
  const list = sel.kind === "wall" ? s.walls : s.water, o = list[sel.i];
  for (const k of ["x", "x0", "x1"]) if (k in o) o[k] = tenth(o[k] + dx);
  for (const k of ["y", "y0", "y1"]) if (k in o) o[k] = tenth(o[k] + dy);
  return { s, why: shapeTrouble(s, o) };
}

// a path of the site is there when the evening starts: it has no price
const pathPlan = d => ({ ...planPath(game.net, game.terrain, d.a, d.b, builder.tool), cost: undefined });

// The builder's own pointer: it is caught before the game's handlers on the map (ui-build.js) see it.
addEventListener("pointerdown", e => {
  if (game.mode !== "builder" || !stage.contains(e.target)) return;
  e.stopPropagation();
  stage.setPointerCapture(e.pointerId);
  $("bsharebox").hidden = true;
  const [x, y] = toW(e.clientX, e.clientY), tool = builder.tool, kind = BUILD_TOOLS[tool].kind;
  if (e.button !== 0) { builder.drag = { pan: true, sx: e.clientX, sy: e.clientY, moved: false, button: e.button }; return; }
  const hit = thingAt(x, y);
  if (kind === "path") { const a = snapPoint(game.net, x, y, snapReach(x, y)); builder.drag = { path: true, a, b: a, start: [x, y] }; }
  else if (kind === "shape") builder.drag = { tool, x0: x, y0: y, x1: x, y1: y };
  else if (tool === "erase") { if (hit) removeThing(hit); }
  // a place tool on a place picks it up, as the select tool picks up anything that moves
  else if (hit && (tool === "select" || hit.kind === "place")) { select(hit); if (hit.kind !== "path") builder.drag = { move: hit, start: [x, y], at: [x, y] }; }
  else if (tool === "select") builder.drag = { pan: true, sx: e.clientX, sy: e.clientY, moved: false, button: 0 };   // open ground moves the map; a click there selects nothing
  else addPlace(tool, x, y);
}, true);
addEventListener("pointermove", e => {
  if (game.mode !== "builder") return;
  const d = builder.drag;
  trackEdge(e, false);
  if (!stage.contains(e.target) && !d) { builder.hover = builder.pointer = null; return; }
  e.stopPropagation();
  builder.pointer = [e.clientX, e.clientY];
  if (d && d.pan) cameraDrag(d, e);
  builderPointTo(e.clientX, e.clientY);
}, true);
// The pointer at a page point. Also when the view moves under a still pointer.
function builderPointTo(sx, sy) {
  const d = builder.drag, [x, y] = toW(sx, sy);
  builder.hover = [x, y];
  if (!d) return;
  if (d.path) d.b = snapPoint(game.net, x, y, snapReach(x, y));
  else if (d.tool) { d.x1 = x; d.y1 = y; }
  else if (d.move) d.at = [x, y];
}
addEventListener("pointerup", e => {
  if (game.mode !== "builder" || !builder.drag) return;
  e.stopPropagation();
  const d = builder.drag, [x, y] = toW(e.clientX, e.clientY);
  builder.drag = null;
  if (d.pan) { if (!d.moved && d.button === 2) { const hit = thingAt(x, y); if (hit) removeThing(hit); } if (!d.moved && d.button === 0) select(null); return; }
  if (d.path) {
    // a click on a path makes it this kind
    if (dist(x, y, ...d.start) < 1.5) { const i = pathAt(builder.site, x, y); if (i >= 0) { const why = pathTrouble(builder.site, { ...builder.site.paths[i], kind: builder.tool }); if (why) refuse(why); else siteEdit(s => { s.paths[i].kind = builder.tool; }, { ground: "again" }); } return; }
    const plan = pathPlan(d);
    if (plan.ok) siteEdit(s => { s.paths.push({ kind: builder.tool, a: [tenth(d.a.x), tenth(d.a.y)], b: [tenth(d.b.x), tenth(d.b.y)] }); }, { ground: "again" });
    else if (plan.reason) refuse(plan.reason);
  } else if (d.tool) {
    const shape = dragShape(d), why = shape ? shapeTrouble(builder.site, shape) : L("Drag further: that is too small.", "Sleep verder: dat is te klein.");
    if (why) refuse(why); else siteEdit(s => { (d.tool === "building" ? s.walls : s.water).push(shape); }, { ground: "again" });
  } else if (d.move && dist(...d.at, ...d.start) >= 0.5) {
    const { s, why } = movedSite(d.move, d.at[0] - d.start[0], d.at[1] - d.start[1]);
    if (why) refuse(why); else siteEdit(site => Object.assign(site, s), { ground: "again" });
  }
}, true);

// Caught before the game's keys (ui-frame.js): typing in the builder's fields is no shortcut for the map, and undo is the
// builder's own.
addEventListener("keydown", e => {
  if (e.key === "Escape" && !$("bsharebox").hidden) { $("bsharebox").hidden = true; $("bshare").focus(); return; }
  if (e.target.matches("#top input, #bside input, #bside select, #bsharebox input")) { e.stopPropagation(); return; }
  if (game.mode !== "builder") return;
  const k = e.key.toLowerCase(), sel = builder.sel, ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && (k === "z" || k === "y")) { e.preventDefault(); e.stopPropagation(); if (k === "z") siteUndo(builder.undo, builder.redo); else siteUndo(builder.redo, builder.undo); }
  else if ((k === "delete" || k === "backspace") && sel) removeThing(sel);
  else if (k === "escape") { builder.drag = null; select(null); $("mysites").hidden = $("bsharebox").hidden = true; }
  else if (k === "r" && sel && sel.kind === "place" && placeIn(builder.site, sel.id).kind !== "gate") $("bsel").querySelector('[data-k="turn"]').click();
  else if (/^[1-9]$/.test(e.key) && buildTab()[1][+e.key - 1]) pickBuildTool(buildTab()[1][+e.key - 1]);
}, true);

// ---------- Drawing ----------
// What the pointer would do and what is selected, over the site (marks.js).
function outlineThing(site, sel, color, dashed) {
  const dash = dashed ? "6 4" : "";
  if (sel.kind === "place") { const p = placeIn(site, sel.id); if (p) for (const r of footprint(placeOf(site, p))) fine(markBox, color, dash, r); return; }
  if (sel.kind === "path") { const p = site.paths[sel.i]; if (p) drawEdgeHighlight({ nodes: new Map([["a", { x: p.a[0], y: p.a[1] }], ["b", { x: p.b[0], y: p.b[1] }]]) }, [{ a: "a", b: "b", kind: p.kind }], TINT[color]); return; }
  const o = (sel.kind === "wall" ? site.walls : site.water)[sel.i];
  if (!o) return;
  if (o.kind === "ellipse") fine(markEllipse, color, dash, o.x, o.y, o.rx, o.ry);
  else fine(markBox, color, dash, o);
}
const crossOut = r => fine(markSegments, RED, "", [[[r.x0, r.y0], [r.x1, r.y1]], [[r.x1, r.y0], [r.x0, r.y1]]]);

// Called from the frame (ui-frame.js) while the builder is open.
function drawBuilder() {
  const site = builder.site, d = builder.drag, tool = builder.tool, kind = BUILD_TOOLS[tool].kind;
  drawAnchors(game.net, game.terrain);
  if (builder.sel && !(d && d.move)) outlineThing(site, builder.sel, AMBER, true);
  if (d && d.move) {
    const { s, why } = movedSite(d.move, d.at[0] - d.start[0], d.at[1] - d.start[1]);
    outlineThing(s, d.move, why ? RED : AMBER, true);
    if (why) drawTag(why, toS(...d.at), false);
  } else if (d && d.path) drawGhost(d.a, d.b, tool, pathPlan(d));
  else if (d && d.tool) {
    const shape = dragShape(d), why = shape && shapeTrouble(site, shape);
    if (shape) outlineThing({ walls: [shape], water: [shape] }, { kind: d.tool === "building" ? "wall" : "water", i: 0 }, why ? RED : AMBER, true);
    if (why) drawTag(why, toS(d.x1, d.y1), false);
  } else if (builder.hover && !d) {
    const [x, y] = builder.hover, hit = thingAt(x, y);
    if (kind === "place" && !(hit && hit.kind === "place")) {
      const p = newPlace(site, tool, x, y), trial = { ...site, places: [...site.places, p] }, rects = footprint(placeOf(trial, p)), bad = placeTrouble(trial, p);
      for (const r of rects) fine(markBox, bad ? RED : AMBER, "6 4", r);
      if (bad) rects.forEach(crossOut);
    } else if (hit && (kind === "edit" || kind === "place")) outlineThing(site, hit, tool === "erase" ? RED : "#fff");
    else if (kind === "path") { const s = snapPoint(game.net, x, y, snapReach(x, y)); if (s.node || s.edge || s.access) drawSnap(s); }
  }
  if (builder.ring && performance.now() < builder.ring.until) drawHintRing(builder.ring.at);
}

// ---------- Playing, keeping and sharing ----------
// Play a site: from the builder as its maker, or from a link.
function playSite(site, own) {
  flushSiteSave();
  site = structuredClone(site);
  const block = siteProblems(site).find(p => p.block);
  if (block) { refuse(block.text, true); if (block.at) builder.ring = { at: block.at, until: performance.now() + 3500 }; return false; }
  // An older link may still carry a local map's ID. Never edit, set goals or play on
  // top of that local copy. Records are keyed by version, not by this storage ID.
  if (!own && rawSites().some(s => s.id === site.id)) site = { ...site, id: newId() };
  if (own) saveSite(site);
  const t = siteTerrain(site);
  t.incoming = !own;
  openTerrain(-1, t);
  showSiteActions();
  if (own) setMode("build");
  return true;
}

function showSiteActions() {
  const incoming = game.terrain.incoming;
  $("ikeep").hidden = !incoming;
  $("tobuild").textContent = incoming ? L("Save & edit copy") : L("Builder", "Bouwer");
  $("redit").textContent = incoming ? L("Save & edit copy") : L("Back to the builder", "Naar de bouwer");
}
function leaveSiteLink() {
  if (location.hash.startsWith("#site=")) history.replaceState(null, "", location.pathname + location.search);
}
function keepSite() {
  const t = game.terrain;
  if (!saveSite(t.site)) return false;
  t.incoming = false;
  leaveSiteLink();
  showSiteActions();
  return true;
}
$("tl").addEventListener("click", leaveSiteLink);
$("ikeep").onclick = () => {
  if (keepSite()) toast(L("Saved in My sites in this browser."), true);
};
$("tobuild").onclick = $("redit").onclick = () => {
  if (!game.terrain.incoming || keepSite()) openBuilder(game.terrain.site);
};
$("tbuild").onclick = () => openBuilder();
// The score of a safe evening becomes the site's goal: whoever plays it next must beat that. That is a new version of
// the site, and this evening is its first record.
$("rgoalset").onclick = () => {
  const ev = game.ev, score = eveningScore(ev), site = game.terrain.site;
  const previous = site.goal;
  site.goal = score;
  if (!keepSite()) { site.goal = previous; return; }
  game.terrain.goal = score;
  const spent = Math.round(networkCost(game.net)), rho = ev.peak.rho;
  const kept = keepEvening(site, { score, cost: spent, rho, passed: true, valid: true, net: saveNetwork(game.net) });
  renderSiteRecords({ ...kept, passed: true, spent, rho });
  $("rwhy").textContent = L(`New goal: ${fmt(score)} points. Match or beat it to pass.`);
  $("rgoalv").innerHTML = L(`<b>${fmt(score)}</b> of ${fmt(score)} points`);
  $("rgap").textContent = L("goal set");
  $("rgoalbar").style.width = "100%";
  $("rgoalset").hidden = true;
  toast(L(`Saved to My sites. Share it to challenge someone to reach ${fmt(score)} points.`), true);
};

// These thumbnails describe the initial map only. Never include a player's solution.
function sitePreview(site) {
  const [w, h] = siteSize(site), r = w / 32;
  const box = (b, color) => `<rect x="${b.x0}" y="${b.y0}" width="${b.x1 - b.x0}" height="${b.y1 - b.y0}" fill="${color}"/>`;
  const water = site.water.map(b => b.kind === "ellipse" ? `<ellipse cx="${b.x}" cy="${b.y}" rx="${b.rx}" ry="${b.ry}" fill="#407899"/>` : box(b, "#407899"));
  const paths = site.paths.map(p => `<line x1="${p.a[0]}" y1="${p.a[1]}" x2="${p.b[0]}" y2="${p.b[1]}" stroke="#e9dcc0" stroke-width="${Math.max(r / 2, KINDS[p.kind].w)}"/>`);
  const places = site.places.map(p => {
    const q = placeOf(site, p);
    return p.kind === "gate" ? `<circle cx="${p.x}" cy="${p.y}" r="${r}" fill="${isTicket(p) ? "#f2b84b" : "#91d5f1"}"/>` : box(q.field || q.area, q.color);
  });
  return `<svg class="mapthumb" viewBox="0 0 ${w} ${h}" aria-hidden="true">${[...water, ...site.walls.map(b => box(b, "#77766d")), ...paths, ...places].join("")}</svg>`;
}
function siteTarget(site) {
  const train = site.train;
  const primary = train ? L(`Train: ${fmt(trainEffective(train.people, siteHeads(site)))} by ${clockOf(site)(train.at)}`)
    : site.goal ? L(`${fmt(site.goal)} points`) : "";
  return [primary, arrivalGoal(site)].filter(Boolean).join(" + ") || L("No goal yet");
}

function renderMySites() {
  const sites = ownSites().sort((a, b) => b.at - a.at);
  $("mylist").innerHTML = sites.map(s => {
    const r = siteRecord(s), recs = r.passed ? [["best", fmt(r.best)], ["cheap", "€ " + fmt(r.cheap)], ["calm", rhoText(r.calm)]].filter(([k]) => r.nets?.[k]) : [];
    return `<div class="myrow" data-id="${s.id}">${sitePreview(s)}<span><b>${s.name}</b><small>${SITE_SIZE_NAMES[s.size]} · ${peopleText(siteCrowd(s))} · ${siteTarget(s)}</small>`
      + (recs.length ? `<small class="myrecs">${recs.map(([k, v]) => `<button data-a="rec" data-k="${k}" title="${L(`Play your ${RECORD_NAMES[k]} design`)}">${RECORD_NAMES[k]} ${v}</button>`).join("")}</small>` : "")
      + `</span><button data-a="duplicate">${L("Duplicate")}</button><button data-a="edit">${L("Edit", "Bewerk")}</button><button data-a="play">${L("Play", "Speel")}</button><button data-a="del">${L("Delete", "Wis")}</button></div>`;
  }).join("") || `<p class="bnote">${L("No sites yet. Start one with New site.", "Nog geen terreinen. Begin er een met Nieuw terrein.")}</p>`;
  // the examples (site.js) under them: each shows one thing a site can hold
  $("mylist").insertAdjacentHTML("beforeend", `<h3>${L("Examples")}</h3>` + SITE_EXAMPLES.map((e, i) =>
    `<div class="myrow" data-ex="${i}">${sitePreview(e)}<span><b>${e.name}</b><small>${e.about}</small><small class="mapmeta">${peopleText(siteCrowd(e))} · € ${fmt(e.budget)} · ${siteTarget(e)}</small></span><button data-a="copy">${L("Edit a copy")}</button><button data-a="play">${L("Play", "Speel")}</button></div>`).join(""));
}
$("bsites").onclick = () => {
  flushSiteSave();
  $("bsharebox").hidden = true;
  renderMySites();
  $("mysites").hidden = !$("mysites").hidden;
  $("mylist").scrollTop = 0;
};
$("bexamples").onclick = () => {
  $("mysites").hidden = true;
  $("bsites").click();
  $("mylist").querySelector("h3").scrollIntoView({ block: "start" });
};
$("myclose").onclick = () => { $("mysites").hidden = true; };
$("mynew").onclick = () => openBuilder(newSite());
$("mylist").onclick = e => {
  const b = e.target.closest("button"), row = b && b.closest(".myrow"), id = row && row.dataset.id, site = id && ownSites().find(s => s.id === id);
  // an example plays as a site from a link does; a copy of it is a site of your own
  if (row && row.dataset.ex) {
    const example = structuredClone(SITE_EXAMPLES[row.dataset.ex]);
    $("mysites").hidden = true;
    if (b.dataset.a === "play") playSite(example, false);
    else { const copy = { ...example, id: newId() }; if (saveSite(copy)) openBuilder(copy); }
    return;
  }
  if (!site) return;
  if (b.dataset.a === "duplicate") {
    const copy = { ...site, id: newId(), name: cleanName(L(`Copy of ${site.name}`)) };
    if (saveSite(copy)) openBuilder(copy);
  } else if (b.dataset.a === "edit") openBuilder(site);
  else if (b.dataset.a === "play") { $("mysites").hidden = true; playSite(site, true); }
  // a record's design opens on the site as it is now, as a step to undo
  else if (b.dataset.a === "rec") {
    const net = siteRecord(site).nets[b.dataset.k];
    $("mysites").hidden = true;
    if (playSite(site, true)) openDesign(net, L(`The design of your "${RECORD_NAMES[b.dataset.k]}" record is back. You can undo this.`, `Het ontwerp van je record "${RECORD_NAMES[b.dataset.k]}" ligt er weer. Ongedaan maken kan.`));
  }
  // deleting asks once more on the button itself
  else if (b.dataset.sure) {
    if (siteSavePending && siteSavePending.id === id) { clearTimeout(siteSaveTimer); siteSaveTimer = 0; siteSavePending = null; }
    store.set("cc2-sites", rawSites().filter(s => s.id !== id).map(storedSite));
    if (builder.site.id === id) openBuilder(lastSite()); else renderMySites();
    $("mysites").hidden = false; renderMySites();
  } else { b.dataset.sure = "1"; b.textContent = L("Sure?", "Zeker?"); }
};

$("bshare").onclick = async () => {
  flushSiteSave();
  const block = siteProblems(builder.site).find(p => p.block);
  if (block) { refuse(L(`Fix this first: ${block.text}`, `Los dit eerst op: ${block.text}`), true); return; }
  $("mysites").hidden = true;
  const site = builder.site;
  let content;
  try { content = siteFile(site); }
  catch { refuse(L("Check the site's settings. This map cannot be shared yet."), true); return; }
  const local = ["127.0.0.1", "localhost", "[::1]", ""].includes(location.hostname);
  $("bsharenote").textContent = local
    ? L("This address only works on this computer. Send the site file instead. Open it under My sites → Import file.")
    : L("Share the site and its goals, not your solution or records. Files open under My sites → Import file.");
  $("bdownload").onclick = () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([content], { type: "application/json" }));
    link.download = (site.name.replace(/[^a-zA-Z0-9_-]+/g, "-") || "site") + ".fcsite.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  };
  $("blinkrow").hidden = true;
  $("bsharebox").hidden = false;
  // A slow compression must not replace the link after the maker edits the map.
  try {
    const link = await siteLink(site);
    if ($("bsharebox").hidden || site !== builder.site || content !== siteFile(site)) return;
    $("blink").value = link;
    $("blinkrow").hidden = false;
    $("blink").select();
    $("bcopy").textContent = local ? L("Copy local link") : L("Copy link");
    if (local) return;
    await navigator.clipboard.writeText(link);
    if ($("blink").value === link) $("bcopy").textContent = L("Copied");
  } catch {
    // The file always works, even in a browser without compression or clipboard support.
    if ($("blinkrow").hidden) $("bsharenote").textContent = L("No link available. Download the file and open it under My sites → Import file.");
  }
};
$("bcopy").onclick = async () => {
  $("blink").select();
  try { await navigator.clipboard.writeText($("blink").value); $("bcopy").textContent = L("Copied"); }
  catch { $("bcopy").textContent = L("Press Ctrl+C"); }
};
$("bshareclose").onclick = () => { $("bsharebox").hidden = true; $("bshare").focus(); };
$("myimport").onclick = () => $("myfile").click();
$("myfile").onchange = async () => {
  const file = $("myfile").files[0];
  if (!file) return;
  $("myfile").value = "";
  try {
    if (file.size > SITE_FILE_LIMIT) throw new Error("file too large");
    const site = readSiteFile(await file.text());
    if ($("mysites").hidden) return;
    // Import into a new slot even if an earlier version of this map is already here.
    site.id = newId();
    if (ownSites().some(s => s.name === site.name)) site.name = cleanName(L(`Copy of ${site.name}`));
    if (saveSite(site)) {
      openBuilder(site);
      toast(L("Imported into My sites. Your other sites are unchanged."), true);
    }
  } catch { refuse(L("Could not import that file. Choose a playable Full Capacity site (.fcsite.json)."), true); }
};

// A link with a site in it plays that site, also when pasted into a page that is already open; ?bouwer=1 opens the builder.
function openSiteLink() {
  const code = location.hash.startsWith("#site=") && location.hash.slice(6);
  if (code) readSiteCode(code).then(site => {
    if (location.hash === "#site=" + code) playSite(site, false);
  })
    .catch(() => toast(L("This link does not hold a site that can be played.", "In deze link zit geen terrein dat gespeeld kan worden."), true));
  return !!code;
}
addEventListener("hashchange", () => openSiteLink() || openChallengeLink());
if (!openSiteLink() && !openChallengeLink() && new URLSearchParams(location.search).get("bouwer")) openBuilder();
