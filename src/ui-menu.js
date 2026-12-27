"use strict";

// The title screen, the list of sites, how to play, language and watch mode.

// Behind the title an evening plays on one of these sites, another one each visit, under a slowly drifting camera. No
// solution may show: a site the player has passed plays their own design, and one not passed yet plays only when the
// paths that stand there from the start already carry every flow (given), at a moment and a number of visitors (rate)
// at which it is busy but does not yet jam where its puzzle is. `from` is that moment (s), `at` the middle of the screen,
// chosen so the life is right of the menu and calm land lies under it.
const BACKDROPS = [
  { id: "de-onderdoorgang", given: true, rate: 1.6, from: 220, at: [6, 28] },
  { id: "de-oversteek", given: true, rate: .8, from: 120, at: [52, 26] },
  { id: "grachtengordel", given: true, rate: .8, from: 120, at: [4, 100] },
  { id: "kerstmarkt", from: 150, at: [22, 66] },
  { id: "stadsloop", from: 120, at: [-3, 95] },
  { id: "stadion", from: 100, at: [8, 78] },
  { id: "protest", from: 100, at: [8, 94] },
];
// How far the camera drifts from `at` and back (m).
const BACKDROP_DRIFT = [6, 4];
// The evening behind the title: how to start it again, from which second it shows (it catches up to there in big slices while
// the crowd is hidden, so the menu is there at once), and the drift of the camera.
const backdrop = { play: null, from: 0, drift: null };

function openTitle() {
  setChallenge(null);
  const own = id => {
    const r = record(id);
    if (!r.passed || !r.nets) return null;
    return (recordNet(r, "medal") || recordNet(r, "eff") || recordNet(r, "best"))?.net || null;
  };
  const can = BACKDROPS.filter(b => b.given || own(b.id)), last = store.get("cc2-backdrop", "");
  const pick = can.length > 1 ? can.filter(b => b.id !== last) : can, b = last ? pick[Math.floor(Math.random() * pick.length)] : can[0];   // a first visit gets the one that is there soonest
  store.set("cc2-backdrop", b.id);
  const t = TERRAINS.find(x => x.id === b.id), mine = own(b.id), saved = mine && loadNetwork(t, mine), net = saved || newNetwork(t);
  net.pens = [];   // a queue pen's red tape catches the eye more than the crowd
  const crowd = saved || !b.rate ? t : { ...t, flows: t.flows.map(f => ({ ...f, rate: f.rate * b.rate })) };
  game.terrain = t; game.net = net; game.index = TERRAINS.indexOf(t);
  useHeads(2);   // a custom site played before may have set a larger crowd scale
  backdrop.play = () => newEvening(crowd, net); backdrop.from = b.from;
  game.ev = backdrop.play(); game.paused = false; game.acc = 0;
  backdrop.drift = { x: b.at[0], y: b.at[1], t0: performance.now(), at: b.at };
  renderTitle();
  setMode("title");
}

function renderTitle() {
  const recs = TERRAINS.map(t => record(t.id));
  const passed = recs.filter(r => r.passed).length;
  const last = TERRAINS.findIndex(t => t.id === store.get("cc2-terrain", ""));
  const openAt = i => unlocked(i, recs);
  // go on where the player was, or with the first terrain after it that is not passed yet
  let next = last >= 0 && openAt(last) ? last : 0;
  while (recs[next].passed && TERRAINS[next + 1]) next++;
  // Saved results can predate the current campaign order.
  if (recs[next].passed && passed < TERRAINS.length) next = recs.findIndex(r => !r.passed);
  const counts = id => recs.filter(r => medalRank(r.medal) >= medalRank(id)).length;
  const golds = counts("gold"), plats = counts("platinum"), fulls = counts("full");
  const medals = [golds && `${golds} ${L("Gold")}`, plats && `${plats} ${L("Platinum")}`, fulls && `${fulls} ${L("Full Capacity")}`].filter(Boolean).join(" · ");
  $("tprog").textContent = L(`${passed} of ${TERRAINS.length} sites passed`, `${passed} van ${TERRAINS.length} terreinen gehaald`);
  $("tbest").textContent = medals;
  $("tbar").style.width = passed / TERRAINS.length * 100 + "%";
  $("tgo").textContent = last >= 0 ? L("Continue", "Verder spelen") : L("Start", "Begin");
  $("tgo").onclick = () => openTerrain(next);
}

// The Sites screen: every site at once over the whole screen, by group in four columns, with the next one to play
// standing out.
const SITE_COLUMNS = CHAPTERS.map(c => [c.title]);

function renderSites() {
  const recs = TERRAINS.map(t => record(t.id));
  const openList = TERRAINS.map((t, i) => unlocked(i, recs));
  const next = TERRAINS.findIndex((t, i) => openList[i] && !recs[i].passed);
  const passed = recs.filter(r => r.passed).length;
  const atLeast = id => recs.filter(r => medalRank(r.medal) >= medalRank(id)).length;
  const site = (t, i) => {
    const open = openList[i], r = recs[i], won = r.passed, state = won ? "won" : i === next ? "next" : open ? "open" : "locked";
    const m = won && medalOf(r.medal || "passed");
    const st = won
      ? `<span class="smedal m-${m.id}${m.stamp ? " stamp" : ""}"><i class="mdot m-${m.id}"></i>${m.name}</span>`
        + (r.effCost != null ? `<small>${fmtPerVisitor(costPerVisitor(r.effCost, t, r.effScale || 1))}/p${r.crowd > 1 && !testedMost(r) ? ` · ${scaleText(r.crowd)}` : ""}</small>` : "")
      : i === next ? L("Next", "Volgende") : open ? goalText(t) : "";
    const keys = ["eff", testedMost(r) ? "limit" : "crowd", "calm", "best"].filter(k => k === "limit" || r.nets?.[k]);
    const labelOf = k => k === "eff" ? `${fmtPerVisitor(costPerVisitor(r.effCost, t, r.effScale || 1))}/p`
      : k === "crowd" ? `${scaleText(r.crowd)} ${L("crowd")}`
      : k === "calm" ? rhoText(r.calm)
      : k === "limit" ? L(`holds ${fmt(r.holds.people)}`)
      : L(`${fmt(r.best)} pts`);
    const link = k => {
      const label = labelOf(k), title = L(`Open ${RECORD_NAMES[k]} · ${label}`);
      return `<button data-i="${i}" data-k="${k}" title="${title}" aria-label="${title}">${label}</button>`;
    };
    return `<button class="site ${state}" data-i="${i}" ${open ? "" : "disabled"}><span class="n">${i + 1}</span><span class="name">${t.name}</span><span class="les">${t.tool.name}</span><span class="st">${st}</span></button>`
      + (keys.length ? `<div class="recs">${L("Open:")}${keys.map(link).join("")}</div>` : "");
  };
  const group = g => {
    const all = TERRAINS.map((t, i) => [t, i]).filter(([t]) => t.group === g);
    return `<section><h3>${g} <small>${all.filter(([, i]) => recs[i].passed).length}/${all.length}</small></h3>${all.map(([t, i]) => site(t, i)).join("")}</section>`;
  };
  const summaryBits = [
    atLeast("gold") && `<b class="m-gold">${atLeast("gold")} ${L("Gold")}</b>`,
    atLeast("platinum") && `<b class="m-platinum">${atLeast("platinum")} ${L("Platinum")}</b>`,
    atLeast("full") && `<b class="m-full">${atLeast("full")} ${L("Full Capacity")}</b>`,
  ].filter(Boolean).join(" · ");
  $("ssum").innerHTML = `<span>${L(`<b>${passed}</b> of ${TERRAINS.length} passed`, `<b>${passed}</b> van ${TERRAINS.length} gehaald`)}${summaryBits ? " · " + summaryBits : ""}</span><i><span style="width:${passed / TERRAINS.length * 100}%"></span></i>`;
  // the player's own sites from the builder (builder.js), newest first, under the last column
  const own = ownSites().sort((a, b) => b.at - a.at);
  const mine = `<section><h3>${L("Your sites")} <small>${own.length}</small></h3>`
    + own.map(s => `<button class="site open" data-own="${s.id}"><span class="n"></span><span class="name">${s.name}</span><span class="les">${SITE_SIZE_NAMES[s.size]} · ${peopleText(siteCrowd(s))}</span><span class="st">${siteTarget(s)}</span></button>`).join("")
    + `<button class="site open" data-build="1"><span class="n">+</span><span class="name">${L("Build a site")}</span><span class="les">${L("Make your own site and crowd")}</span><span class="st"></span></button></section>`;
  $("slist").innerHTML = SITE_COLUMNS.map((col, c) => `<div class="col">${col.map(group).join("")}${c === SITE_COLUMNS.length - 1 ? mine : ""}</div>`).join("");
  for (const b of $("slist").querySelectorAll(".site:not(.locked)")) b.onclick = () => {
    $("sites").hidden = true;
    if (b.dataset.build) openBuilder();
    else if (b.dataset.own) playSite(ownSites().find(s => s.id === b.dataset.own), true);
    else openTerrain(+b.dataset.i);
  };
  for (const b of $("slist").querySelectorAll(".recs button")) b.onclick = () => {
    $("sites").hidden = true;
    openTerrain(+b.dataset.i);
    openRecord(b.dataset.k);
  };
  $("sites").hidden = false;
  ($("slist").querySelector(".next") || $("sclose")).focus();
}

$("begin").onclick = () => game.first ? startFirst() : setMode("build");
$("tl").onclick = openTitle;
let resumeAfterSites = false;
$("changeSite").onclick = () => {
  if (game.seek) return;
  if (game.mode === "build") flushSteps();
  resumeAfterSites = game.mode === "evening" && !game.paused;
  if (resumeAfterSites) togglePause();
  renderSites();
};
$("sclose").onclick = () => {
  $("sites").hidden = true;
  if (game.mode === "evening" && resumeAfterSites && game.paused) togglePause();
  (game.mode === "title" ? $("tall") : $("changeSite")).focus();
};
$("tall").onclick = () => renderSites();
// How to play opens from the title screen, and with ? while building or during the event: the event stands still
// while the page is open, and goes on as it went when it closes.
let howPaused = false;
function openHow() {
  cameraPanel(false);
  howPaused = game.mode === "evening" && !game.paused;
  if (howPaused) togglePause();
  $("howFull").hidden = !(game.mode === "title" ? TERRAINS.some(fullRevealed) : fullRevealed(game.terrain));
  $("how").hidden = false; $("hclose2").focus();
}
function closeHow() {
  $("how").hidden = true;
  if (howPaused) togglePause();
  howPaused = false;
  if (game.mode === "title") $("thow").focus(); else $("hclose2").blur();
}
$("thow").onclick = openHow;
$("hclose2").onclick = closeHow;
// The play counts (stats.js): what they are, and the switch.
function showStats() {
  $("tstats").hidden = !playStats.able;
  $("tstatst").textContent = playStats.on() ? L("Anonymous play counts help improve the sites.") : L("Play counts are off.");
  $("tstatsb").textContent = playStats.on() ? L("Turn off") : L("Turn on");
}
$("tstatsb").onclick = () => { playStats.turn(!playStats.on()); showStats(); };
showStats();
// The language on the title screen: the page loads again in the other one.
for (const b of $("tlang").children) {
  b.setAttribute("aria-pressed", b.dataset.lang === LANG);
  b.onclick = () => { if (b.dataset.lang !== LANG) { store.set("cc2-lang", b.dataset.lang); location.reload(); } };
}
function toggleWatch() {
  const watching = document.body.classList.toggle("watching");
  (watching ? $("leave-watch") : game.mode === "title" ? $("twatch") : $("pause")).focus();
}
$("twatch").onclick = $("leave-watch").onclick = toggleWatch;
