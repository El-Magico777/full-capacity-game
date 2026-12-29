"use strict";

// The evening: starting and stopping it, the timeline, speed, walking lines and the busiest spots.

// Extend the timeline when the last visitors leave after the scheduled end, in this evening or in the attempt beside it.
const span = () => Math.max(EVENING_MINUTES, Math.ceil(game.reached || 0), Math.ceil((ghostShown()?.end || 0) / 60));
function renderTimeline() {
  const line = $("line"), at = minute => minute / span() * 100;
  line.querySelectorAll(".show,.lbl,.tick,.hour,.part,.fell").forEach(n => n.remove());
  renderHeat();
  const train = game.terrain.train;
  if (train) line.insertAdjacentHTML("beforeend", `<div class="tick" style="left:${at(train.at)}%"></div>`);
  // shows at the same time get their own thin lane
  const lanes = [], shows = game.terrain.shows;
  const lane = shows.map(s => { let k = lanes.findIndex(end => end <= s.t0); if (k < 0) k = lanes.push(0) - 1; lanes[k] = s.t1; return k; });
  const h = Math.min(3, 6 / lanes.length);
  shows.forEach((s, i) => line.insertAdjacentHTML("beforeend", `<div class="show" style="left:${at(s.t0)}%;width:${at(s.t1 - s.t0)}%;top:${31 + lane[i] * h}px;height:${h}px;background:${s.color || "#e0457b"}"></div>`));
  // the parts of the evening: a rule where each starts and its name over the bars; a part tried by itself leaves the
  // others dim
  const parts = partsOf(game.terrain);
  if (parts.length > 1) parts.forEach((p, k) => {
    const l = at(p.t0), r = k + 1 < parts.length ? at(parts[k + 1].t0) : 100;
    line.insertAdjacentHTML("beforeend", `<div class="part${game.part === null ? "" : game.part === k ? " on" : " off"}" style="left:${l}%;width:${r - l}%"><span>${p.name}</span></div>`);
  });
  // the name of a show stands under its bar, or between the names of the parts when a show at the same time has that
  // place; where both are taken it moves along its own bar. A part that starts with the show already gives its name.
  if (!PHONE.matches) {
    const wide = name => (name.length * 6 + 10) / line.clientWidth * 100;
    const under = [], over = [[100 - wide($("lim").textContent), Infinity]];
    if (parts.length > 1) for (const p of parts) over.push([at(p.t0), at(p.t0) + wide(p.name)]);
    const free = (row, l, w) => row.sort((a, b) => a[0] - b[0]).reduce((l, [from, to]) => l < to && l + w > from ? to : l, l);
    for (const s of [...shows].sort((a, b) => a.t0 - b.t0)) {
      if (parts.length > 1 && parts.some(p => p.t0 === s.t0 && p.name === s.name)) continue;
      const w = wide(s.name), start = Math.min(at(s.t0), 100 - w), low = free(under, start, w), high = free(over, start, w);
      const l = Math.min(low, high), row = l === low ? under : over;
      if (l > start && l >= at(s.t1) || l + w > 100) continue;
      row.push([l, l + w]);
      line.insertAdjacentHTML("beforeend", `<span class="lbl${row === over ? " over" : ""}" style="left:${l}%;--c:${s.color || "#e0457b"}">${s.name}</span>`);
    }
  }
  line.insertAdjacentHTML("beforeend", ghostFell(at));
  // the hours of the evening
  const step = line.clientWidth < 460 ? 10 : 5;
  for (let m = 0; m <= span(); m += step) line.insertAdjacentHTML("beforeend", `<span class="hour" style="left:${at(m)}%${m ? at(m) === 100 ? ";transform:translateX(-100%)" : "" : ";transform:none"}">${clockText(m)}</span>`);
}

// How busy it was, on the timeline: the busiest 2×2 m of every 15 seconds as a bar. What was played stays known when
// the player goes back (the evening is the same every time), so the bars ahead of the clock stay too.
function noteLog() { if (game.ev.log.length > game.known.length) game.known = game.ev.log; }
function renderHeat() {
  const log = game.known;
  $("heat").setAttribute("viewBox", `0 0 ${span() * 4} 5`);
  $("heat").innerHTML = log.map((v, i) => { const h = Math.min(5, v); return `<rect x="${i + .07}" y="${5 - h}" width=".86" height="${h}" class="${v >= DANGER ? "bad" : v >= BUSY ? "amber" : v >= CROWDED ? "busy" : ""}"/>`; }).join("") + ghostOutline();
  game.heat = log.length;
}

// An evening falls into parts (partsOf in terrains.js), and the player can try one by itself: the evening is worked
// out up to where that part starts, plays until the next one starts, and its ticket keeps no record. game.part is the
// part being tried, or null for the whole evening.
const partSpan = () => {
  const parts = partsOf(game.terrain), k = game.part;
  return k === null ? [0, Infinity] : [parts[k].t0 * 60, k + 1 < parts.length ? parts[k + 1].t0 * 60 : Infinity];
};
const partOver = ev => ev.t >= partSpan()[1];
// What each part must score: its share of the goal (share on a part), in round numbers that add up to the goal. Null
// where points do not decide: a train level, and a site without a goal or without shares.
const partGoals = t => {
  const parts = partsOf(t);
  if (!t.goal || t.train || parts.length < 2 || parts.some(p => p.share === undefined)) return null;
  const goals = parts.slice(0, -1).map(p => Math.round(t.goal * p.share / 50) * 50);
  return [...goals, t.goal - goals.reduce((a, b) => a + b, 0)];
};
// Per part: the points scored in it, and the incidents in it that nobody helped in time.
const partStats = ev => partsOf(game.terrain).map((p, k, parts) => {
  const now = eveningScore(ev), to = k + 1 < parts.length ? parts[k + 1].t0 * 60 : Infinity;
  return { points: (ev.marks[k + 1] ?? now) - (ev.marks[k] ?? now), hurt: ev.incidents.filter(i => i.t >= p.t0 * 60 && i.t < to && (!i.aid || i === ev.failed)) };
});
// What part k has, and what it is held against (need, or null): its share of the goal; on a train level the last part
// by who caught the train, and the other parts by safety alone.
const partScore = (ev, k) => {
  const t = ev.terrain, goals = partGoals(t);
  return t.train && k === partsOf(t).length - 1 ? { have: ev.boarded * HEADS, need: t.train.minimum * HEADS, train: true } : { have: partStats(ev)[k].points, need: goals && goals[k] };
};
// The evening or the part is over: its ticket.
const finish = () => game.part === null ? showResult() : showPart();

// Try a part: a menu by the play button, one row per part with its hours and its share of the goal. The part where
// the last evening went wrong is marked, on the menu's button too.
function renderParts() {
  const t = activeTerrain(), parts = partsOf(t), goals = partGoals(t), last = Math.max(EVENING_MINUTES, ...t.flows.map(f => f.t1));
  const end = k => k + 1 < parts.length ? parts[k + 1].t0 : last;
  $("tryp").hidden = parts.length < 2;
  const weak = game.partPoints[game.weak]?.scale === game.crowdScale ? game.weak : null;
  $("tryp").classList.toggle("weak", weak !== null);
  $("partmenu").innerHTML = parts.map((p, k) => `<button data-p="${k}"${weak === k ? ' class="weak"' : ""}><b>${p.name}</b><small>${clockText(p.t0)}–${clockText(end(k))}${goals ? L(` · ${fmt(goals[k])} points`, ` · ${fmt(goals[k])} punten`) : ""}${weak === k ? L(" · went wrong here", " · hier ging het mis") : ""}</small></button>`).join("");
}
$("tryp").onclick = () => { renderParts(); $("partmenu").hidden = !$("partmenu").hidden; };
$("partmenu").onclick = e => { const b = e.target.closest("button[data-p]"); if (b) { $("partmenu").hidden = true; startEvening(+b.dataset.p); } };
addEventListener("pointerdown", e => { if (!e.target.closest("#partmenu, #tryp")) $("partmenu").hidden = true; }, true);

function startEvening(part = null) {
  const open = shownFlows().filter(f => !isConnected(f));
  if (open.length) { sound.play("deny"); showFlowGap(open[0], L(`${flowName(open[0])} is not connected yet`, `${flowName(open[0])} is nog niet verbonden`)); return; }
  if (networkCost(game.net) > budgetOf()) { refuse(L("This design costs more than the site budget. Remove something first.", "Dit ontwerp kost meer dan het budget van dit terrein. Haal eerst iets weg."), true); return; }
  sound.play("go");
  setSpeed(store.get("cc2-pace", "auto"));   // a lead-up may have left it slow
  game.part = part;
  guideStarted();
  game.ev = playEvening();
  if (!game.replay) playStats.start(game.terrain, game.crowdScale, part);
  game.paused = false; game.acc = 0; game.lull = false; game.reached = 0; game.known = []; game.shownPeak = null;
  $("pause").innerHTML = ICON_PAUSE;
  game.failMark = null;
  Object.assign(pilot, { speed: PILOT_START, until: 0, spot: null });
  setCrowdCamera(false);
  setMode("evening");
  resetRecall();
  showEvening(game.ev, performance.now(), 0, true);
  if (part) seekTo(partSpan()[0]);
}

function stopEvening() {
  const broke = game.replay?.broke;
  if (game.replay) restoreAfterReplay();
  rememberPaths(game.ev);
  game.ev = null;
  setMode("build");
  if (broke) markBreak(broke);
}

function runToEnd() {
  if (game.replay?.broke) { seekTo(Infinity); return; }   // the crowd at that moment has to be worked out
  if (game.replay) { finishReplay(); return; }
  setMode("computing");
  requestPlayback("end");
}

// Seeking: the evening is deterministic, so forward just keeps stepping and back builds it again and steps to the
// target. A forward jump also stops at the next busy stretch or incident.
// It runs in chunks of 40 ms; the busy card only shows when that takes over 150 ms. A part tried by itself keeps the
// clock inside that part.
function seekTo(seconds, jump = 0) {
  const [from, to] = partSpan(), last = game.replay?.broke ? game.replay.spot.t : to, target = Math.min(last, Math.max(from, seconds)), fresh = !game.seek;
  if (fresh) game.seek = { timer: setTimeout(() => { $("busy").hidden = false; }, 150) };
  noteLog();
  syncGhost();   // a lead-up shows none, and starts with a jump
  Object.assign(game.seek, { target, jump });
  requestPlayback("seek");
}

function completeSeek(ev) {
  const s = game.seek;
  endSeek();
  // A replay must return to the original result, never record another attempt.
  if (game.replay && (ev.done || ev.t >= game.replay.spot.t)) { finishReplay(); return; }
  // Never show the previous clock, pressure, or score next to the newly restored tracks.
  showEvening(ev, performance.now(), 0, true);
  resetRecall();
  if (ev.done || partOver(ev)) { finish(); return; }
  // A paused seek can restore earlier incidents. Do not announce them as new on resume.
  if (game.paused) for (const i of ev.incidents) i.told = true;
  if (s.jump) {
    const incidents = ev.incidents.filter(i => i.t === ev.t);
    if (!incidents.length && s.jump < 0 && ev.t <= partSpan()[0] + STEP / 2) {
      toast(L("Start", "Begin") + " · " + clockText(ev.t / 60));
      return;
    }
    const focus = incidents[0] || game.busy[0];
    if (focus) view3d.api.fly(focus.x, focus.y);
    const label = incidents.length > 1 ? L(`${incidents.length} incidents`, `${incidents.length} incidenten`)
      : incidents.length ? "Incident " + ev.incidents.length : L("Busy spell", "Drukke periode");
    toast(label + " · " + clockText(ev.t / 60) + (focus ? " · " + whereAt(focus.x, focus.y)[0] : ""));
  }
}

function endSeek() {
  if (!game.seek) return;
  clearTimeout(game.seek.timer); game.seek = null; $("busy").hidden = true;
}

const trails = { on: false };
function setTrails(on) { trails.on = on; store.set("cc2-trails", on); $("trails").ariaPressed = on; }
$("trails").onclick = () => setTrails(!trails.on);

function visibleTrails(ev) {
  const history = trails.on ? trailHistory(ev) : null;
  const empty = history && !history.count && !game.seek;
  const note = $("trailNote");
  if (empty) set(note, "textContent", L("No tracks in the last 20 s", "Geen sporen in de laatste 20 s"));
  set(note, "hidden", !empty);
  return history?.count ? history : null;
}

$("go").onclick = () => startEvening();
// the next part goes on where this one stopped, so nothing has to be worked out again
$("pnext").onclick = () => { game.part++; freshSpots(game.ev); game.lull = false; game.paused = false; $("pause").innerHTML = ICON_PAUSE; setMode("evening"); };
$("whole").onclick = () => startEvening();
$("stop").onclick = stopEvening;

const togglePause = () => {
  game.paused = !game.paused;
  if (!game.paused) inspectEvening(false);
  $("pause").innerHTML = game.paused ? ICON_PLAY : ICON_PAUSE;
  renderPanels();
};
$("pause").onclick = togglePause;
$("end").onclick = runToEnd;
$("again").onclick = stopEvening;

// The timeline: click or drag to jump to a minute; hovering shows the clock time under the pointer, how busy it was
// then when that is known, and how busy in the attempt beside it.
const lineMinute = e => { const r = $("line").getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * span(); };
const lineTip = e => {
  const m = lineMinute(e), bar = Math.floor(m * 4), v = game.known[bar], then = ghostShown()?.log[bar];
  $("when").hidden = false; $("when").style.left = m / span() * 100 + "%";
  $("when").textContent = clockText(m) + (v === undefined ? "" : " · " + rhoText(v)) + (then === undefined ? "" : ` · ${ghostName()} ${density(then)}`);
};
$("line").onpointerdown = e => { $("line").setPointerCapture(e.pointerId); game.scrub = true; lineTip(e); seekTo(lineMinute(e) * 60); };
$("line").onpointermove = e => { lineTip(e); if (game.scrub) seekTo(lineMinute(e) * 60); };
$("line").onpointerup = $("line").onpointercancel = () => { game.scrub = false; };
$("line").onpointerleave = () => { $("when").hidden = true; };
// Each bar is recorded at the end of a 15-second window. Stop at that
// same tick in both directions. Incidents are separate stops even when
// the same crowd stays dense, so they cannot disappear inside one bar.
function jumpCrowded(dir) {
  if (game.seek) return;
  if (!game.paused) togglePause();
  if (dir > 0) { seekTo(game.replay?.spot.t ?? Infinity, dir); return; }
  const ev = game.ev, before = ev.t - STEP / 2;
  let target = partSpan()[0];
  for (let i = 0; i < ev.log.length && (i + 1) * 15 < before; i++) {
    if (crowdStart(ev.log, i)) target = Math.max(target, (i + 1) * 15);
  }
  for (const i of ev.incidents) if (i.t < before) target = Math.max(target, i.t);
  seekTo(target, dir);
}

// The evening plays at one of three paces, kept between evenings and visits. "auto" is the default: the pilot below
// picks the speed and the camera; Rustig and Snel are fixed speeds that stay until the player picks Auto again.
const PACE = { slow: 2, fast: 24 };
function setSpeed(s, keep = true) {
  game.auto = s === "auto"; game.speed = PACE[s];
  if (keep) store.set("cc2-pace", s);
  for (const o of document.querySelectorAll("#speeds button")) {
    o.classList.toggle("on", o.dataset.s === s);
    o.ariaPressed = String(o.dataset.s === s);
  }
}
for (const b of document.querySelectorAll("#speeds button")) b.onclick = () => setSpeed(b.dataset.s);

// The pilot picks the speed on Auto and the spot to watch (steerPilot in playback.js). Automatic speed and following busy
// spots are independent. Manual navigation stops following.
const PILOT_VIEW = 90;   // metres across the screen when zoomed in on a spot
const pilot = { speed: PILOT_START, until: 0, spot: null, follow: false };
function setCrowdCamera(on) {
  if (on && readingPath()) inspectEvening(false);
  pilot.follow = on;
  $("v3busy").ariaPressed = String(on);
  $("v3orbit").ariaPressed = String(!on && !view3d.api?.cam.follow);
}
$("v3busy").onclick = () => {
  const on = !pilot.follow;
  takeCamera();
  setCrowdCamera(on);
};
function runPilot(ev, real, now) {
  steerPilot(pilot, ev, game.known, lastAttempt(), real, now);
  if (pilot.follow) view3d.api.glide(now < pilot.until && pilot.spot, PILOT_VIEW, real);
}

// The busiest spots of this moment, beside the map: the fullest 2 m cells of the danger measure (measure in crowd.js),
// at least 12 m apart and each at another place, with the peak of the evening so far under them. The fullest is also
// the number in the dock. A click on a row flies the camera there. While an earlier attempt is held on the map, all of
// it is about that attempt; game.busy stays what this evening has.
const busyRows = [...document.querySelectorAll("#busiest .r")];
function showBusiest(ev) {
  const spots = [], seen = [], whereCache = ev._whereCache || (ev._whereCache = new Map());
  const whereKey = (key, x, y) => {
    let name = whereCache.get(key);
    if (name === undefined) { name = whereAt(x, y)[0]; whereCache.set(key, name); }
    return name;
  };
  // Filter to the busiest cells before sorting when thousands of 2 m cells are occupied.
  let entries;
  if (ev.cells.size > 128) {
    let maxN = 0;
    for (const n of ev.cells.values()) if (n > maxN) maxN = n;
    const minN = Math.max(2, Math.floor(maxN * 0.5));
    entries = [];
    for (const pair of ev.cells) if (pair[1] >= minN) entries.push(pair);
    if (entries.length < 24) entries = [...ev.cells];
  } else entries = [...ev.cells];
  entries.sort((a, b) => b[1] - a[1]);
  for (const [key, n] of entries) {
    const [x, y] = cellMid(key);
    if (seen.some(s => dist(x, y, ...s) < 12)) continue;
    seen.push([x, y]);
    const name = whereKey(key, x, y);
    if (!spots.some(s => s.name === name)) spots.push({ x, y, rho: n / 4, name });
    if (spots.length === busyRows.length || seen.length === 12) break;
  }
  game.busy = spots;
  const held = heldBusiest(ev), rows = game.busyRows = held ? held.spots : spots;
  set($("busyt"), "textContent", held ? L("Busiest then") : L("Busiest now", "Drukst nu"));
  busyRows.forEach((row, i) => {
    const s = rows[i], [, name, value, bar] = row.children;
    set(row.style, "visibility", s ? "" : "hidden");
    if (!s) return;
    set(name, "textContent", s.name); set(value, "textContent", density(s.rho));
    set(bar.firstElementChild.style, "width", Math.min(100, s.rho * ROOM * 10) + "%");
    set(row, "className", "r" + (s.rho >= DANGER ? " bad" : "") + (!i && s.rho >= CROWDED ? " on" : ""));
  });
  const peak = held ? held.peak : ev.peak, top = rows[0] ? rows[0].rho : 0;
  // Match the exact reading on the button even if a new record was set
  // between HUD refreshes. Do not retain the crowd picture here.
  game.shownPeak = peak.rho ? { t: peak.t, x: peak.x, y: peak.y } : null;
  set($("peak"), "disabled", !peak.rho);
  set($("peakat"), "textContent", peak.rho ? `${held ? held.peakName : whereKey(peak.key ?? cell2(peak.x, peak.y), peak.x, peak.y)}, ${clockText(peak.t / 60)}` : L("nothing yet", "nog niets"));
  set($("peakv"), "textContent", density(peak.rho)); set($("peakv"), "className", peak.rho >= DANGER ? "bad" : "");
  set($("densv"), "textContent", density(top));
  set($("densl"), "textContent", held ? L("p/m² then") : "p/m²");
  set($("dens"), "className", "cell" + (top >= DANGER ? " bad" : top >= BUSY ? " warn" : ""));
}
busyRows.forEach((row, i) => { row.onclick = () => view3d.api.fly(game.busyRows[i].x, game.busyRows[i].y); });
$("peak").onclick = () => {
  const peak = game.shownPeak;
  if (!peak || game.seek) return;
  if (!game.paused) togglePause();
  view3d.api.fly(peak.x, peak.y);
  seekTo(peak.t);
};
$("lim").textContent = `${DANGER * ROOM} p/m²`;

// The evening's clock, what plays, the timeline and the score so far.
function showEvening(ev, now, real, refresh = false) {
  const minute = ev.t / 60, late = minute > EVENING_MINUTES;
  syncGhost();
  set($("clock"), "textContent", clockText(minute));
  set($("clock"), "className", late ? "over" : ""); $("hud").classList.toggle("over", late);
  noteLog();
  if (minute > span()) { game.reached = minute; renderTimeline(); }
  else if (game.known.length !== game.heat) renderHeat();
  $("head").style.left = Math.min(100, minute / span() * 100) + "%";
  if (refresh || Math.floor(now / 250) !== Math.floor((now - real * 1000) / 250)) {
    showBusiest(ev);
    showGhostMoment(ev);
    renderPanels();
    // the act that plays now and ends first, or else the one that comes next
    const shows = game.terrain.shows, on = shows.filter(s => minute >= s.t0 && minute < s.t1).sort((a, b) => a.t1 - b.t1)[0];
    const act = on || shows.filter(s => s.t0 > minute).sort((a, b) => a.t0 - b.t0)[0];
    set($("act"), "innerHTML", act ? `<span class="label" style="--c:${act.color || "#e0457b"}">${act.name}</span><span>${on ? L(`ends ${clockText(act.t1)}`, `tot ${clockText(act.t1)}`) : L(`starts ${clockText(act.t0)}`, `begint ${clockText(act.t0)}`)}</span>` : "");
    if (game.part !== null) {
      // a part tried by itself: what it has so far, against what it is held against
      const { have, need, train } = partScore(ev, game.part);
      set($("llabel"), "textContent", train ? L("On board · practice") : L("This part · practice"));
      set($("lscore"), "textContent", fmt(have));
      set($("lgoal"), "textContent", need ? `/ ${fmt(need)}` : "");
      set($("lbar").style, "width", need ? Math.max(0, Math.min(100, have / need * 100)) + "%" : "0%");
      $("live").classList.toggle("made", !!need && have >= need);
      showGhostScore(ev, have, need);
      return;
    }
    // the score so far against the goal
    const train = ev.terrain.train, have = train ? ev.boarded * HEADS : Math.max(0, eveningScore(ev)), need = train ? train.minimum * HEADS : ev.terrain.goal;
    set($("llabel"), "textContent", train ? L("On board", "Aan boord") : PHONE.matches ? L("Score") : L("points"));
    set($("lscore"), "textContent", fmt(have));
    set($("lgoal"), "textContent", need ? `/ ${fmt(need)}` : "");
    set($("lbar").style, "width", need ? Math.min(100, have / need * 100) + "%" : "0%");
    $("live").classList.toggle("made", !!need && have >= need);
    showGhostScore(ev, have, need);
  }
}
