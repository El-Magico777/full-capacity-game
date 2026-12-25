"use strict";

// The ghost: an earlier attempt at the same site with the same crowd, to compare this evening with. The game keeps two
// per site and crowd size, across visits: the last attempt and the best safe one. The first one stays too, for a clip
// (ui-clip.js). n is the number of an attempt, and 0 when the ones before it were not counted.
// An attempt is an evening that ran to its end or had an incident; one that is stopped before that, a part tried by
// itself and the lead-up of a result leave them as they were.
const ghost = {
  who: store.get("cc2-ghost", "last"),        // the one compared with: "last", "best" or "off"
  walk: store.get("cc2-ghost-walk", false),   // it walks along on the map
  hold: false,                                // it is on the map instead of this evening, which stands still
  key: null, last: null, best: null, first: null, ready: Promise.resolve(),
  kept: Promise.resolve(),                    // until the attempt just played is in last
};
// A site of the player's own starts anew with every version (siteVersion in site.js), and only the newest one is stored.
// So does a challenge, with the newest one stored: the attempts of the player's own game stay as they are.
const attemptKey = () => challenge ? `challenge@${game.crowdScale}#${challenge.key}` : game.terrain.custom ? `${game.terrain.site.id}#${siteVersion(game.terrain.site)}` : `${game.terrain.id}@${game.crowdScale}`;
const attemptSlot = (key, who) => `${key.split("#")[0]}|${who}`;
// The attempt on show, or null: none yet, switched off, or nothing to compare in a lead-up. Until there is a safe one,
// "best" shows the last.
const ghostShown = () => game.replay || ghost.who === "off" ? null : ghost.who === "best" && ghost.best || ghost.last;
// The attempt that tells where it went wrong last time, whatever is on show.
const lastAttempt = () => game.replay ? null : ghost.last;

// The spot on the map where the last attempt goes wrong around this moment, or null.
const ghostWrong = () => game.mode === "evening" && ghost.who === "last" ? wentWrong(ghostShown(), game.ev.t) : null;

// What the 3D view draws of it now (see ghost in frame, view3d.js).
function ghostView() {
  const rec = ghostShown();
  if (!rec || game.mode !== "evening" || !(ghost.hold || ghost.walk)) return null;
  const t = game.ev.t - (1 - playback.fraction) * STEP;
  if (!ghost.hold && t > rec.end) return null;
  return { rec, t: Math.min(t, rec.end), hold: ghost.hold };
}

// Recordings are too big for localStorage. Without a database they last until another site opens.
const attempts = new Promise(done => {
  try {
    const open = indexedDB.open("full-capacity", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("attempts");
    open.onsuccess = () => done(open.result);
    open.onerror = open.onblocked = () => done(null);
  } catch { done(null); }
});
async function readAttempt(key, who) {
  const db = await attempts;
  try {
    const got = db?.transaction("attempts").objectStore("attempts").get(attemptSlot(key, who));
    return got ? await new Promise(done => {
      got.onsuccess = () => done(got.result?.key === key ? got.result : null);
      got.onerror = () => done(null);
    }) : null;
  } catch (error) { console.warn(error); return null; }   // the browser closed the database
}
async function writeAttempt(who, rec) {
  const db = await attempts;
  try { db?.transaction("attempts", "readwrite").objectStore("attempts").put(rec, attemptSlot(rec.key, who)); } catch (error) { console.warn(error); }
}

// The two of the site and crowd that open now. Called when an evening starts.
function loadGhosts() {
  const key = attemptKey();
  if (key === ghost.key) return;
  Object.assign(ghost, { key, last: null, best: null, first: null });
  ghost.ready = Promise.all(["last", "best", "first"].map(async who => {
    const rec = await readAttempt(key, who);
    if (ghost.key === key) ghost[who] = rec;
  }));
}
// An evening is over: rec is its recording, with the attemptKey it was played under.
async function keepAttempt(rec) {
  if (!rec.whole && !rec.incidents.length) return;
  const mine = () => ghost.key === rec.key;
  if (mine()) await ghost.ready;
  const before = await readAttempt(rec.key, "last") || mine() && ghost.last, first = await readAttempt(rec.key, "first") || mine() && ghost.first;
  rec.n = !before ? 1 : before.n ? before.n + 1 : 0;
  if (mine()) { ghost.last = rec; ghost.first = first || rec; }
  writeAttempt("last", rec);
  if (!first) writeAttempt("first", rec);
  if (!rec.safe) return;
  // another tab may have stored a better one meanwhile
  const best = await readAttempt(rec.key, "best") || mine() && ghost.best, better = !best || rec.final > best.final;
  if (mine()) ghost.best = better ? rec : best;
  if (better) writeAttempt("best", rec);
}

// ---------- on the screen ----------

// While there is no safe attempt, "best" shows the last one and says so.
const ghostIsBest = () => ghost.who === "best" && !!ghost.best;
const ghostName = () => ghostIsBest() ? L("best") : L("last");
const ghostTitle = () => ghostIsBest() ? L("Best attempt") : L("Last attempt");

// What that attempt showed at this moment, or null without one. over: it had ended by then, or was stopped.
function ghostMoment(ev) {
  const rec = ghostShown();
  if (!rec) return null;
  return { ...recordedMoment(rec, ev.t) || { points: 0, rho: 0, x: 0, y: 0 }, rec, over: ev.t > rec.end + STEP };
}

// The controls, and what is on the screen only with an attempt on show. Written when that changes: another choice, a
// recording that comes in after the evening began, a lead-up.
const versusButtons = [...document.querySelectorAll("#versus button")];
let ghostSynced = [];
function syncGhost() {
  const rec = ghostShown(), state = [rec, ghost.who, ghost.last, ghost.best, game.replay];
  if (state.every((v, i) => v === ghostSynced[i])) return;
  ghostSynced = state;
  const none = !ghost.last, nothing = L("Nothing to compare yet. Play a whole evening here with this crowd first.");
  const titles = { last: L("Compare with your last attempt"), off: L("No comparison"),
    best: ghost.best ? L("Compare with your best safe evening") : L("No safe evening yet. This shows your last attempt until then.") };
  $("versus").hidden = $("gwalk").hidden = !!game.replay;
  $("versus").title = none ? nothing : "";
  $("versus").classList.toggle("unsafe", !ghost.best);
  for (const b of versusButtons) {
    b.disabled = none; b.title = none ? nothing : titles[b.dataset.v];
    b.ariaPressed = String(!none && b.dataset.v === ghost.who);
  }
  $("gwalk").disabled = !rec;
  $("ghold").hidden = $("gdens").hidden = !rec;
  if (!rec) $("gtick").hidden = $("gdiff").hidden = true;
  $("gholdt").textContent = ghostTitle();
  resetRecall();
  renderTimeline();
}
for (const b of versusButtons) b.onclick = () => {
  ghost.who = b.dataset.v; store.set("cc2-ghost", ghost.who);
  syncGhost();
  if (!game.seek) showEvening(game.ev, performance.now(), 0, true);
};
function setGhostWalk(on) { ghost.walk = on; store.set("cc2-ghost-walk", on); $("gwalk").ariaPressed = String(on); }
$("gwalk").onclick = () => setGhostWalk(!ghost.walk);
setGhostWalk(ghost.walk);

// Its score beside the one of this evening: a tick on the goal bar, and the difference. Not in a part tried by itself,
// and not after the moment it was stopped. The recording has its points once per second, so within that second the two
// count as equal.
function showGhostScore(ev, have, need) {
  const then = game.part === null ? ghostMoment(ev) : null, on = !!then && (then.rec.whole || !then.over);
  set($("gtick"), "hidden", !on || !need); set($("gdiff"), "hidden", !on);
  if (!on) return;
  const shown = points => Math.round(points * (ev.terrain.train ? HEADS : 1)), mine = Math.round(have);
  const from = shown(then.points), to = shown(recordedMoment(then.rec, ev.t + 1).points), low = Math.min(from, to), high = Math.max(from, to);
  const more = mine > high ? mine - high : Math.min(0, mine - low);
  if (need) set($("gtick").style, "left", Math.min(100, from / need * 100) + "%");
  set($("gdiff"), "textContent", mine || high ? (more < 0 ? "−" : "+") + fmt(Math.abs(more)) : "");
}

// On the timeline: how busy it was then as an outline over the bars, and where people first fainted in the last attempt.
const ghostOutline = () => ghostShown() ? `<path d="${Array.from(ghostShown().log, (v, i) => (i ? "V" : "M0 ") + (5 - Math.min(5, v)) + "H" + (i + 1)).join("")}"/>` : "";
function ghostFell(at) {
  const first = ghost.who === "last" && ghostShown()?.incidents[0];
  return first ? `<div class="fell" style="left:${at(first.t / 60)}%" title="${fellText(first)}">!</div>` : "";
}
const fellText = i => i.aid ? L(`Last attempt: someone fainted at ${clockText(i.t / 60)}`) : L(`Last attempt: people fainted at ${clockText(i.t / 60)}`);

// Hold G or the button to see that attempt instead of this evening. Letting go always ends it, and so does all that
// takes the evening off the screen (see frame in ui-frame.js).
const canHoldGhost = () => game.mode === "evening" && !!ghostShown() && $("how").hidden && !document.body.classList.contains("watching");
function holdGhost(on) {
  on = on && !game.seek && canHoldGhost();
  if (on === ghost.hold) return;
  ghost.hold = on;
  document.body.classList.toggle("held", on);
  if (on && recallStands()) $("toast").hidden = true;   // it speaks of a ring that is not on the map now
  if (game.mode === "evening" && !game.seek) showEvening(game.ev, performance.now(), 0, true);
}
$("ghold").onpointerdown = e => { if (e.button) return; $("ghold").setPointerCapture(e.pointerId); holdGhost(true); };
$("ghold").onpointerup = $("ghold").onpointercancel = $("ghold").onlostpointercapture = () => holdGhost(false);
$("ghold").oncontextmenu = e => e.preventDefault();
const TYPING = "input:not([type=range]), select, textarea";
addEventListener("focusin", e => { if (e.target.matches(TYPING)) holdGhost(false); });

// The busiest spot and the peak so far (of the part, when one is tried by itself) of the attempt that is held, named
// after its own paths, or null.
const ghostPlaces = new WeakMap();
function heldBusiest(ev) {
  const then = ghost.hold && ghostMoment(ev);
  if (!then) return null;
  const { rec, x, y, rho } = then;
  let own = ghostPlaces.get(rec);
  if (!own) ghostPlaces.set(rec, own = { net: loadNetwork(game.terrain, rec.net) || game.net, names: new Map() });
  const name = (x, y) => { const key = cell2(x, y); if (!own.names.has(key)) own.names.set(key, whereAt(x, y, own.net)[0]); return own.names.get(key); };
  let peak = { rho: 0 };
  for (let i = partSpan()[0]; i < rec.rho.length && i <= ev.t - 1; i++) if (rec.rho[i] > peak.rho) peak = { rho: rec.rho[i], t: i + 1, x: rec.hx[i], y: rec.hy[i] };
  return { spots: rho ? [{ x, y, rho, name: name(x, y) }] : [], peak, peakName: peak.rho && name(peak.x, peak.y) };
}
// The clock over the map while it is held, and its density under the one of this evening.
function showGhostMoment(ev) {
  const then = ghostMoment(ev);
  if (!then) return;
  const ended = then.rec.whole ? L("ended") : L("stopped");
  set($("gdens"), "textContent", ghostName() + " " + (then.over ? ended : density(then.rho)));
  if (ghost.hold) set($("heldt"), "textContent", ghostTitle() + " · " + (then.over ? ended + " " + clockText(then.rec.end / 60) : clockText(ev.t / 60)));
}

// What is said about the last attempt while the evening plays: shortly before the moment people fainted that it
// happened here, at its ring on the map (ghostWrong), and just after it, when all went well, that it holds. One
// message at a time, and only while no other one stands. at is that spot, since when it is being watched, rho this
// evening's highest density there around the moment, and text what still waits to be said.
const RECALL_FROM = 15, RECALL_AFTER = 5;   // the moment, in seconds before and after people fainted
const RECALL_LEAST = 3000;   // how long (ms) a message stands before the next
const recall = { at: null, since: 0, rho: 0, done: false, text: "", said: "", next: 0 };
const recallStands = () => !$("toast").hidden && $("toast").textContent === recall.said;
// After a jump, or with another attempt on show: nothing is said about what was skipped.
function resetRecall() {
  const at = ghostWrong();
  Object.assign(recall, { at, since: game.ev.t, rho: 0, done: !!at && game.ev.t > at.t, text: "" });
  if (recallStands()) $("toast").hidden = true;
}
function playRecall(ev, now) {
  const at = recall.at, near = (x, y) => dist(x, y, at.x, at.y) < 14;
  if (at && !recall.done && ev.t >= at.t - RECALL_FROM) {
    for (const [key, n] of ev.cells) if (n / 4 > recall.rho && near(...cellMid(key))) recall.rho = n / 4;
    if (ev.t >= at.t + RECALL_AFTER) {
      recall.done = true;
      const safe = !ev.incidents.some(i => near(i.x, i.y)) && ![...ev.hot.keys()].some(key => near(...cellMid(key)));
      recall.text = safe && recall.since <= at.t - RECALL_FROM ? holdsText(ghostShown(), at, near) : "";
    }
  }
  const next = ghostWrong();
  if (next !== at) {
    Object.assign(recall, { at: next, since: ev.t, rho: 0, done: false });
    if (next && ev.t < next.t) recall.text = next.aid ? L(`Last time someone fainted here at ${clockText(next.t / 60)}.`) : L(`Last time people fainted here at ${clockText(next.t / 60)}.`);
  }
  if (!recall.text || now < recall.next || !$("toast").hidden && !recallStands()) return;
  toast(recall.text, true);
  Object.assign(recall, { said: recall.text, text: "", next: now + RECALL_LEAST });
}
// The same measure of both evenings: the highest density near the spot around the moment.
function holdsText(rec, at, near) {
  let was = 0;
  for (let i = Math.max(0, Math.round(at.t) - RECALL_FROM - 1); i < Math.min(rec.rho.length, at.t + RECALL_AFTER); i++) if (near(rec.hx[i], rec.hy[i])) was = Math.max(was, rec.rho[i]);
  return recall.rho < Math.min(was, DANGER) ? L(`This time it holds: ${rhoText(recall.rho)} instead of ${density(was)}.`) : L("This time nobody fainted here.");
}
