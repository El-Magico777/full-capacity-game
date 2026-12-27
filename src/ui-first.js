"use strict";

// The first minutes of a new player. The bottleneck opens with paths that carry everyone and go wrong, and its card starts
// the event just before the rush home. After that, bubbles with an arrow lead to the repair, one at a time, and
// on the next site to drawing a path.

const OPENING = { site: "het-knelpunt", from: 14.9,   // the minute the first event is shown from: the rush home starts at 15
  paths: [[[70, 86], [70, 45]], [[70, 16], [70, 45]]], stretch: [92, 45], stage: "podium" };
// How far the bubbles are: none for whoever played before they existed, "fix" from the first event on, "draw" once the
// repaired site is started, and "done" after the next site or a click on Skip.
const guideAt = () => store.get("cc2-guide", null);

// Called from openTerrain: without a design or a record on the first site, the paths of the opening lie there.
function openFirst(saved) {
  const t = game.terrain;
  game.first = t.id === OPENING.site && !saved && !challenge && !store.get("cc2-rec-" + t.id, null);
  document.body.classList.toggle("first", game.first);
  if (game.first) game.net = easyDraft(t, OPENING.paths);
}
function showFirstCard() {
  $("istory").textContent = L("The show is over. Everyone heads home over one narrow path. Watch what happens.");
  $("begin").lastElementChild.textContent = L("Start event", "Speel de avond");
}
// A whole evening like any other, shown from just before the rush home and close to the crowd.
function startFirst() {
  document.body.classList.remove("first");
  store.set(netKey(), saveNetwork(game.net));
  store.set("cc2-guide", "fix");
  startEvening();
  setCrowdCamera(true);
  game.lull = true;   // no report on a part the player did not see
  seekTo(OPENING.from * 60);
}

// The shared stretch is wide, or the stage has a second way in and out.
function stretchRelieved() {
  const net = game.net, hit = edgeAt(net, ...OPENING.stretch);
  return !!hit && KINDS[hit.edge.kind].w > KINDS.narrow.w || accessNodes(net, OPENING.stage).filter(id => edgesAt(net, id).length).length > 1;
}
// Once people have fainted the first event is lost. Leave a moment to see it, then go to the result like To result does.
const LOST_FOR = 30;   // seconds of the event
function endFirst() {
  const ev = game.ev;
  if (game.mode === "evening" && game.auto && !game.paused && ev.failed && ev.t >= ev.failed.t + LOST_FOR) runToEnd();
  else if (game.mode === "result" || game.mode === "build") { game.first = false; wholeView(); }   // building starts from the overview
}
// Called from startEvening: starting the repaired site was the last of its steps.
function guideStarted() {
  if (guideAt() === "fix" && game.terrain.id === OPENING.site && !challenge && stretchRelieved()) store.set("cc2-guide", "draw");
}

// The bubble that helps now, or null: its words, what it points at (an element or a point of the site) and the side of that
// where it stands.
function guideStep() {
  const at = guideAt(), t = game.terrain;
  if (!at || at === "done" || game.mode !== "build" || challenge) return null;
  const open = game.terrain.flows.filter(f => !isConnected(f));
  if (t.id === OPENING.site && at === "fix") {
    if (open.length) return null;   // the player took paths away: the routes say what is missing
    if (stretchRelieved()) return { text: L("Now start the event again."), el: $("go"), side: PHONE.matches ? "left" : "bottom" };
    if (game.inspect || game.tool !== "wide") {
      const tile = document.querySelector('[data-tool="wide"]');
      if (!tile?.offsetWidth) return { text: L("Pick Wide path in Paths."), el: $("tabs").firstElementChild, side: "top" };
      return { text: L("Too many people for a narrow path. Pick Wide path."), el: tile, side: "top" };
    }
    return { text: L("Click this path to make it wide."), spot: [80, 45], side: "top" };
  }
  if (t.id === "eerste-avond") {
    if (!open.length) { store.set("cc2-guide", "done"); return null; }
    if (!edgesAt(game.net, "west").length) return { text: L("Drag from this white dot to the fries stand."), spot: [4, 52], side: "bottom" };
    const stand = game.net.nodes.get("eten");
    return { text: open.some(f => f.from === "west" && f.to === "weide") ? L("Now drag from this dot to the stage.") : L("Now drag from this dot to your path."), spot: [stand.x, stand.y], side: "bottom" };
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
