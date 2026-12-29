"use strict";

// The first minutes of a new player. First evening opens with one path that carries everyone and goes wrong twice: the
// queue for fries fills it, and later the rush home does. After that, bubbles with an arrow lead to drawing a second path.
// That repairs the first problem. The player finds the other one without help.

const OPENING = { site: "eerste-avond", from: 2 };   // the minute the first event is shown from: the queue is about to grow
// How far the bubbles are: none for whoever played before they existed, "fix" from the first event on, and "done" once the
// repaired site is started, or after a click on Skip.
const guideAt = () => store.get("cc2-guide", null);

// Called from openTerrain, which has laid the paths of the site already (easyStart).
function openFirst(saved) {
  const t = game.terrain;
  game.first = t.id === OPENING.site && !saved && !challenge && !store.get("cc2-rec-" + t.id, null);
  document.body.classList.toggle("first", game.first);
}
function showFirstCard() {
  $("istory").textContent = L("A show in the woods, a fries stand and one path for everyone. Watch what happens.");
  $("begin").lastElementChild.textContent = L("Start event", "Speel de avond");
}
// A whole evening like any other, shown from when the crowd starts to come and close to it.
function startFirst() {
  document.body.classList.remove("first");
  store.set(netKey(), saveNetwork(game.net));
  store.set("cc2-guide", "fix");
  startEvening();
  setCrowdCamera(true);
  game.lull = true;   // no report on a part the player did not see
  seekTo(OPENING.from * 60);
}

// The people for the stage can get past the queue: the entrance has a second path, or a wide one.
function queueRelieved() {
  const paths = edgesAt(game.net, "west");
  return paths.length > 1 || paths.some(e => KINDS[e.kind].w > KINDS.narrow.w);
}
// Once people have fainted the first event is lost. Leave a moment to see it, then go to the result like To result does.
const LOST_FOR = 30;   // seconds of the event
function endFirst() {
  const ev = game.ev;
  if (game.mode === "evening" && game.auto && !game.paused && ev.failed && ev.t >= ev.failed.t + LOST_FOR) runToEnd();
  else if (game.mode === "result" || game.mode === "build") { game.first = false; wholeView(); }   // building starts from the overview
}
// Called from startEvening: starting the site with a second path was the last of the steps.
function guideStarted() {
  if (guideAt() === "fix" && game.terrain.id === OPENING.site && !challenge && queueRelieved()) store.set("cc2-guide", "done");
}

// The bubble that helps now, or null: its words, what it points at (an element or a point of the site) and the side of that
// where it stands.
function guideStep() {
  const at = guideAt(), t = game.terrain;
  if (!at || at === "done" || game.mode !== "build" || challenge) return null;
  const open = game.terrain.flows.filter(f => !isConnected(f));
  if (t.id === OPENING.site && at === "fix") {
    if (open.length) return null;   // the player took paths away: the routes say what is missing
    if (queueRelieved()) return { text: L("Now start the event again."), el: $("go"), side: PHONE.matches ? "left" : "top" };
    if (game.inspect || game.tool !== "narrow") {
      const tile = document.querySelector('[data-tool="narrow"]');
      if (!tile?.offsetWidth) return { text: L("Pick Path in Paths."), el: $("tabs").firstElementChild, side: "top" };
      return { text: L("The fans got stuck in the queue for fries. Pick Path."), el: tile, side: "top" };
    }
    const west = t.places.find(p => p.id === "west");
    return { text: L("Drag from this white dot straight to the audience field."), spot: [west.x, west.y], side: "bottom" };
  }
  return null;
}

// Called every frame. The bubble is never in the way: a click goes through it, except on Skip.
const guideShown = { key: "", step: null, text: "", w: 0, h: 0 };
function showGuide() {
  if (game.first) endFirst();
  const key = [game.mode, game.gen, game.terrain?.id, game.tool, game.inspect, guideAt(), hudRevision].join();
  if (key !== guideShown.key) { guideShown.key = key; guideShown.step = guideStep(); }
  const step = guideShown.step, box = $("guide"), r = step?.el?.getBoundingClientRect(), at = step && (r ? [r.left + r.width / 2, r.top + r.height / 2] : toS(...step.spot));
  set(box, "hidden", !at || !!game.drag);
  if (box.hidden) return;
  if (guideShown.text !== step.text || box.dataset.side !== step.side && !PHONE.matches) {
    $("guidet").textContent = guideShown.text = step.text;
    box.dataset.side = step.side;
    guideShown.w = box.offsetWidth; guideShown.h = box.offsetHeight;
  }
  // no room beside anything on a phone
  if (PHONE.matches && step.side !== "bottom") box.dataset.side = "top";
  const side = box.dataset.side, { w, h } = guideShown, gap = 14, dx = (r ? r.width / 2 : 0) + gap, dy = (r ? r.height / 2 : 0) + gap, [x, y] = at, free = room();
  const left = side === "left" ? x - dx - w : side === "right" ? x + dx : clamp(x - w / 2, 12, innerWidth - 12 - w);
  const top = side === "top" ? y - dy - h : side === "bottom" ? y + dy : y - h / 2;
  // a point of the site can lie outside the picture: the bubble waits at the edge
  const inside = r ? top : clamp(top, free.t + 8, innerHeight - free.b - 8 - h);
  box.style.setProperty("--ax", clamp(x - left, 16, w - 16).toFixed(1) + "px");
  box.style.transform = `translate(${left.toFixed(1)}px, ${inside.toFixed(1)}px)`;
}
$("guideskip").onclick = () => store.set("cc2-guide", "done");
