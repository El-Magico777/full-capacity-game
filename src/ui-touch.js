"use strict";

// Fingers on the map, and the menu of the phone.
//
// One finger builds where there is something to build with it: a path starts at a white dot, a path or a field. Anywhere
// else it moves the map, and a tap does what a click does. Two fingers always move the map, zoom it and turn it. What is
// left of the pointer code (ui-build.js, view3d.js, builder.js) sees a finger as the left button of a mouse.

// ---------- one finger ----------
let finger = false;   // whether the pointer that was used last is a finger
addEventListener("pointerdown", e => { finger = e.pointerType === "touch"; }, true);
const byFinger = () => finger;

// A path or a place near the finger, for the tools that work on one: [x, y] on it, or the point itself.
const FINGER = 20;   // px
function tapAt(x, y) {
  const near = FINGER / scaleAt(x, y);
  if (objectAt(x, y) || placeAt(x, y) || edgeAt(game.net, x, y)) return [x, y];
  const n = nodeAt(game.net, x, y, near / 1.6), hit = n ? null : edgeAt(game.net, x, y, near);
  return n ? [n.x, n.y] : hit ? [hit.x, hit.y] : [x, y];
}
// What is put on open ground goes exactly where the finger is; the rest acts on the nearest thing.
function tapTool(x, y) {
  const kind = TOOLS[game.tool].kind;
  if (kind === "node") { const n = junctionAt(x, y) || nodeAt(game.net, x, y, 28 / scaleAt(x, y)); clickTool(n ? n.x : x, n ? n.y : y); return; }
  if (kind === "ground" || kind === "post" || kind === "pen") { clickTool(x, y); return; }
  const at = tapAt(x, y);
  if (kind === "erase") eraseAt(...at); else clickTool(...at);
}
// Whether a drag from here builds something with the tool in hand.
function fingerBuilds(x, y) {
  const kind = TOOLS[game.tool].kind;
  // A new landing starts on an empty bank. Drag on the water to pan.
  if (game.tool === "ferry") return !inWater(game.terrain, x, y, 0);
  // a field starts a path near its edge, where the path joins it; from the middle of a large one the map moves
  if (kind === "path") { const s = dragPoint(x, y); return !!(s.node || s.edge || s.access && dist(s.x, s.y, x, y) * scaleAt(x, y) < 1.5 * FINGER); }
  if (kind === "pen") return !!edgeAt(game.net, x, y, 12) && !penOver(game.net, x, y);
  return kind === "move" && !!(movableAt(x, y) || spotAt(x, y));
}

// ---------- two fingers ----------
const fingers = new Map();   // the fingers on the map, by pointer id: [x, y]
const TWIST = 0.2;   // radians two fingers must turn before the view turns with them, so a pinch keeps it straight
let pinch = null;   // { turned, turning } from the second finger until the last one is gone
const between = () => { const [a, b] = [...fingers.values()]; return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.max(20, Math.hypot(b[0] - a[0], b[1] - a[1])), a: Math.atan2(b[1] - a[1], b[0] - a[0]) }; };
addEventListener("pointerdown", e => {
  if (e.pointerType !== "touch" || !stage.contains(e.target) || e.target.closest("button")) return;
  if (e.isPrimary) { fingers.clear(); pinch = null; }   // a finger whose end was never told
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (fingers.size < 2) return;
  e.stopImmediatePropagation();
  if (pinch || fingers.size > 2 || !steers()) return;
  // what the first finger had begun does not count
  e.target.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true }));
  if (game.mode === "builder") builder.drag = null;
  stopMotion();
  pinch = { turned: 0, turning: false, follows: view3d.api.cam.follow };
  if (!pinch.follows) takeCamera();
}, true);
addEventListener("pointermove", e => {
  if (!fingers.has(e.pointerId)) return;
  if (!pinch) { fingers.set(e.pointerId, [e.clientX, e.clientY]); return; }
  e.stopImmediatePropagation();
  if (fingers.size !== 2) return;
  const was = between();
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  const now = between(), turn = Math.atan2(Math.sin(now.a - was.a), Math.cos(now.a - was.a)), camera = rig();
  // on a visitor the camera stays with them
  if (pinch.follows) { view3d.api.hold(); camera.zoom(now.d / was.d, midX(), midY()); return; }
  camera.drag(was.x, nearGround(was.y), now.x, nearGround(now.y));
  camera.zoom(now.d / was.d, now.x, now.y);
  pinch.turned += turn;
  if (!pinch.turning && Math.abs(pinch.turned) < TWIST) return;
  pinch.turning = true;
  const held = onMap() && toW(now.x, nearGround(now.y));
  camera.turn(turn, 0);
  const at = held && toS(...held);
  if (at) camera.drag(...at, now.x, nearGround(now.y));   // the ground between the fingers stays there
}, true);
for (const type of ["pointerup", "pointercancel"]) addEventListener(type, e => {
  if (!e.isTrusted || !fingers.delete(e.pointerId) || !pinch) return;
  if (type === "pointerup") e.stopImmediatePropagation();
  if (fingers.size) return;
  // almost straight again: then straight
  const off = Math.atan2(Math.sin(view.yaw - homeYaw()), Math.cos(view.yaw - homeYaw()));
  if (pinch.turning && onMap() && Math.abs(off) < 0.14) fly(() => { view.yaw = homeYaw(); applyCamera(); });
  pinch = null;
}, true);

// ---------- the menu ----------
// The bars of the phone hold only what is needed all the time. The rest is behind the button at the top left, which goes
// straight to the title screen on a larger screen. Each row presses the button that a larger screen shows.
const menu = $("pmenu"), press = id => () => $(id).click();
let toTitle = false;
function menuRows() {
  const build = game.mode === "build", evening = game.mode === "evening", t = game.terrain;
  const rows = [
    [L("Undo"), press("undo"), build && !$("undo").disabled],
    [L("Redo"), press("redo"), build && !$("redo").disabled],
    [L("Hint"), press("hintb"), build && !t.custom && !t.week],
    [$("lastUse").ariaPressed === "true" ? L("Hide last path use") : L("Last path use"), press("lastUse"), build && !$("lastUse").hidden],
    [$("crival").textContent, press("crival"), build && !$("crival").hidden],
    [L("Remove everything"), press("clear"), build],
    [trails.on ? L("Hide walking lines") : L("Walking lines"), press("trails"), evening],
    [heatVisible() ? L("Hide heatmap") : L("Heatmap"), press("mapHeat"), evening],
    [readingPath() ? L("Stop inspecting") : L("Inspect a path"), press("readPath"), evening],
    [view3d.api?.cam.follow ? L("Stop following") : L("Follow a visitor"), press(view3d.api?.cam.follow ? "v3orbit" : "v3follow"), evening],
    [$("v3names").textContent, press("v3names"), evening && !$("v3names").hidden],
    [sound.muted() ? L("Sound on") : L("Sound off"), toggleSound, true],
    [$("v3quality").textContent, press("v3quality"), true, true],
    [document.fullscreenElement ? L("Leave full screen") : L("Full screen"), fullScreen, !!document.documentElement.requestFullscreen],
    [L("How to play"), openHow, build || evening],
    [L("All sites"), renderSites, build && !challenge],
    [L("Title screen"), () => { toTitle = true; $("tl").click(); toTitle = false; }, true],
  ];
  $("pmenuname").textContent = t.name;
  $("pmenugoal").textContent = goalText(activeTerrain()) + (t.week ? ` · ${euros(t.budget)}` : "");
  $("pmenurows").replaceChildren(...rows.filter(r => r[2]).map(([text, act, , stay]) => {
    const b = document.createElement("button");
    b.textContent = text;
    b.onclick = () => { if (!stay) menu.hidden = true; act(); if (stay) menuRows(); };
    return b;
  }));
}
function fullScreen() {
  // a browser may refuse; the game goes on as it was
  (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: "hide" })).catch(() => {});
}
$("tl").parentElement.addEventListener("click", e => {
  if (!PHONE.matches || toTitle || !e.target.closest("#tl")) return;
  e.stopPropagation();
  menuRows(); menu.hidden = !menu.hidden;
}, true);
menu.onclick = e => { if (e.target === menu) menu.hidden = true; };
$("pmenuclose").onclick = () => { menu.hidden = true; };
$("tfull").hidden = !document.documentElement.requestFullscreen;
$("tfull").onclick = fullScreen;
// lying down the address bar takes a quarter of the height, so there the game starts in full screen
$("tgo").addEventListener("click", () => { if (PHONE.matches && !UPRIGHT.matches && !$("tfull").hidden && !document.fullscreenElement) fullScreen(); });

// The back gesture of a phone starts at the edge of the screen, as a drag on the map can. In the game it closes what is
// open or opens the menu; only from the title screen does it leave the page. The browser lets a page hold one step per
// touch, so two in a row work and a third without a touch in between leaves.
let page = "";
addEventListener("touchend", () => {
  page = location.href;
  const inside = history.state?.inside || 0;
  if (PHONE.matches && game.mode !== "title" && inside < 2) history.pushState({ inside: inside + 1 }, "");
}, true);
addEventListener("popstate", () => {
  if (!PHONE.matches || location.href !== page) return;   // a link to a challenge opened in this page is no step back
  const open = !menu.hidden || $("clip").open || !$("challengebox").hidden || !$("how").hidden || !$("sites").hidden || !$("look").hidden;
  menu.hidden = true; $("clip").close(); $("challengebox").hidden = true;
  if (!$("how").hidden) closeHow();
  $("sites").hidden = true;
  if (!$("look").hidden) lookAtSpot(false);
  if (open) return;
  if (game.mode === "title") { history.back(); return; }
  menuRows(); menu.hidden = false;
});

// ---------- smaller things ----------
if (TOUCH) for (const p of document.querySelectorAll("#hround p")) p.textContent = tapWords(p.textContent);
// The busiest spots show the first one; their heading opens the rest.
$("busiest").firstElementChild.addEventListener("click", () => { if (PHONE.matches) $("side").classList.toggle("all"); });
// The shape of a path is one button that goes to the next shape.
$("shape").addEventListener("click", e => {
  if (!PHONE.matches || game.tool === "dose") return;
  e.stopPropagation();
  const names = Object.keys(SHAPES);
  setShape(names[(names.indexOf(game.shape) + 1) % names.length]);
}, true);
