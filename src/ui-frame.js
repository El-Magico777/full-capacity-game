"use strict";

// The frame loop, keys, sound and the camera buttons.

// Whether the player moves the camera now: always, except behind the title, where it drifts by itself.
const steers = () => !!view3d.api && (game.mode !== "title" || isWatching());

addEventListener("keydown", e => {
  if ($("clip").open) return;   // the window with the clip has the keys
  if (!$("sites").hidden) { if (e.key === "Escape") $("sclose").click(); return; }
  // How to play covers the screen: until it closes, no key reaches what lies under it
  if (!$("how").hidden) { if (e.key === "Escape" || e.key === "?") closeHow(); return; }
  if (e.key === "?" && (game.mode === "build" || game.mode === "evening" && !game.seek) && !e.target.matches("input")) { openHow(); return; }
  if (e.key === " " && !e.target.closest("summary") && (game.mode === "build" || game.mode === "evening")) {
    e.preventDefault(); if (game.mode === "build") startEvening(); else togglePause();
  }
  // The evening can end just as the player reaches for pause: that space, or one still held down, presses no button on the ticket.
  if (e.key === " " && game.mode === "result" && (e.repeat || e.timeStamp - game.modeAt < 1000)) e.preventDefault();
  if (e.key === "Escape") {
    cameraPanel(false);
    busyPanel(false);
    inspectEvening(false);
    if (game.mode === "build" && (routeView.place || routeView.flow || routeView.phase)) clearRouteFilter();
    game.drag = null; game.sel = null; game.pick = null; $("sites").hidden = true; $("levels").hidden = true;
    if (!$("look").hidden) lookAtSpot(false);
    if (!$("limit").hidden) leaveLimit();
    else if (!$("rstop").hidden) stopOnTicket();
    holdGhost(false);
    if (document.body.classList.contains("watching")) toggleWatch();
  }
  if ((e.key === "Delete" || e.key === "Backspace") && game.mode === "build" && !e.target.matches("input") && selected()) removeRun(selected());
  else if ((e.key === "Delete" || e.key === "Backspace") && game.mode === "build" && !e.target.matches("input") && picked() && !(isFacility(game.pick) && fixedReason(game.pick))) edit(() => CHANGES.remove(game.net, game.pick));
  if (e.key.toLowerCase() === "h" && game.mode === "build") showHint(!$("hint").hidden);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undoRedo(game.undo, game.redo); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); undoRedo(game.redo, game.undo); }
  const k = e.key.toLowerCase();
  // Shift reserves the horizontal arrows for the timeline.
  if (k === "i" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.target.matches("input")) {
    if (game.mode === "build") $("inspect").click();
    else if (game.mode === "evening" && !isWatching()) $("readPath").click();
  }
  const jump = game.mode === "evening" && e.shiftKey && !e.target.matches("input") && { arrowleft: -1, arrowright: 1 }[k];
  if (jump) { e.preventDefault(); if (!e.repeat) jumpCrowded(jump); }
  if (k === "k" && game.mode === "evening" && !e.ctrlKey && !e.metaKey) toggleWatch();
  // On a slider the arrows move the slider.
  if (!jump && !e.ctrlKey && !e.metaKey && !e.target.matches("input, select") && ["w", "a", "s", "d", "q", "e", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) { game.keys.add(k); e.preventDefault(); }
  if (k === "shift") game.keys.add(k);
  if (steers() && !e.ctrlKey && !e.metaKey && !e.target.matches("input, select")) {
    if (onMap() && (k === "o" || k === "0")) { takeCamera(); fly(k === "o" ? wholeView : topView); }
    if (k === "+" || k === "=") zoomView(Math.log(1.25), midX(), midY());
    if (k === "-") zoomView(-Math.log(1.25), midX(), midY());
  }
  if (k === "m" && !e.ctrlKey && !e.metaKey) toggleSound();
  if (k === "n" && !e.ctrlKey && !e.metaKey && !e.target.matches("input, select, textarea") && !$("v3names").hidden) $("v3names").click();
  if (k === "l" && game.mode === "evening" && !e.ctrlKey && !e.metaKey) setTrails(!trails.on);
  if (k === "g" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.target.matches(TYPING)) holdGhost(true);
  const shapeKey = game.mode === "build" && !e.ctrlKey && !e.metaKey && Object.keys(SHAPES).find(s => SHAPES[s][2].toLowerCase() === k);
  if (k === "r" && !e.repeat && game.mode === "build" && !e.ctrlKey && !e.metaKey && !e.target.matches(TYPING) && (turnSpot() || turnInHand())) return;
  if (shapeKey) setShape(shapeKey);
  if (game.mode === "build" && /^[1-9]$/.test(e.key)) {
    const tool = openTab(toolTabs())[+e.key - 1];
    if (tool) pickTool(tool);
  }
});

addEventListener("keyup", e => { const k = e.key.toLowerCase(); game.keys.delete(k); if (k === "g") holdGhost(false); });

addEventListener("blur", () => { game.keys.clear(); edgePointer = game.pan = game.drag = null; holdGhost(false); });
// Sound starts with the first click or key (browsers allow it no sooner) and is switched with M or the speaker; the
// volume slides out beside the speaker.
addEventListener("pointerdown", sound.unlock, true);
addEventListener("keydown", sound.unlock, true);
const ICON_SOUND = '<svg class="ico" viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 9a4.5 4.5 0 010 6"/></svg>';
const ICON_MUTE = '<svg class="ico" viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 9.5l4.5 5M21 9.5l-4.5 5"/></svg>';
function showSound() {
  const mute = sound.muted();
  $("snd").innerHTML = $("tsnd").innerHTML = mute ? ICON_MUTE : ICON_SOUND;
  set($("snd"), "ariaLabel", mute ? L("Sound on", "Geluid aan") : L("Sound off", "Geluid uit"));
  set($("tsnd"), "ariaLabel", mute ? L("Sound on", "Geluid aan") : L("Sound off", "Geluid uit"));
  $("vol").value = $("tvol").value = sound.volume();
}
function toggleSound() { sound.setMuted(!sound.muted()); showSound(); }
$("snd").onclick = $("tsnd").onclick = toggleSound;
// turning the volume up or down also switches muted sound back on
$("vol").oninput = $("tvol").oninput = e => { sound.setVolume(+e.target.value); if (sound.muted()) sound.setMuted(false); showSound(); };

// Sample nearby visitors rather than mixing the entire map at the same volume.
function hear(ev) {
  const title = game.mode === "title";
  if (!ev || !(title || (game.mode === "evening" && !game.paused && !game.seek))) {
    game.heard = null;
    sound.scene({ building: game.mode === "build", urban: game.terrain?.ground === "city", silent: true });
    return;
  }
  // where the 3D camera looks, and roughly how many metres the view spans there
  const minute = ev.t / 60, t = game.terrain, { target, dist: far } = view3d.api.cam, cx = target.x, cy = target.z;
  const shows = t.shows.filter(s => minute >= s.t0 && minute < s.t1);
  let stage = 0, roar = 0.3;
  const acts = [];
  for (const p of t.places) {
    const show = p.kind === "stage" && shows.find(s => !s.color || s.color === p.color);
    if (!show) continue;
    acts.push(show.name);
    if (p.pitch) { roar = 1.5; continue; }
    if (t.winter || ["protest", "stadsloop", "dorpsfeest"].includes(t.id) || (t.id === "driedaags" && p.id === "theater")) continue;
    const s = p.stage, d = dist(cx, cy, (s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2);
    stage = Math.max(stage, 1 / (1 + (d / 55) ** 2 + (far / 180) ** 2));
  }
  // the audience cheers when an act begins and when it ends
  const playing = acts.join();
  if (game.heard !== null && game.heard !== playing && !title) sound.play("cheer");
  game.heard = playing;
  const nearby = list => {
    let count = 0;
    const step = Math.max(1, Math.ceil(list.length / 160));
    for (let i = 0; i < list.length; i += step) {
      const p = list[i], d2 = (p.x - cx) ** 2 + (p.y - cy) ** 2;
      count += Math.min(step, list.length - i) / (1 + d2 / 1600) ** 2;
    }
    return count;
  };
  // The density cells refresh once per simulated second. Only the current
  // crowd near the camera should be audible, never a previous peak.
  let pressure = 0;
  if (!title) for (const [key, count] of ev.cells) {
    if (count / 4 <= CROWDED) continue;
    const [x, y] = cellMid(key);
    const fullness = Math.min(1, (count / 4 - CROWDED) / (DANGER - CROWDED));
    const urgency = Math.min(1, (ev.hot.get(key) || 0) / DANGER_SECONDS);
    const distance = dist(cx, cy, x, y) / (35 + far * 0.4);
    pressure = Math.max(pressure, (0.65 * fullness + 0.35 * urgency) / (1 + distance * distance));
  }
  const venue = t.winter ? "winter" : t.places.some(p => p.pitch) ? "stadium" : t.places.some(p => p.kind === "hall") ? "hall" : "outdoors";
  sound.scene({ pressure, venue, people: nearby(ev.people) + nearby(ev.extras) + nearby(ev.standing) * roar, close: 1 / (1 + (far / 85) ** 2),
    rain: !!t.rain && minute >= t.rain.t0 && minute < t.rain.t1, siren: ev.medics.length > 0, stage, level: title ? 0.4 : 1 });
}

$("zin").onclick = () => zoomView(Math.log(1.4), midX(), midY());
$("zout").onclick = () => zoomView(-Math.log(1.4), midX(), midY());
$("zfit").onclick = () => { takeCamera(); fly(wholeView); };
$("ztop").onclick = () => { takeCamera(); fly(topView); };
// The compass: drag it round and the view turns with it; a click puts north up again.
$("compass").onpointerdown = e => {
  const c = e.currentTarget, r = c.getBoundingClientRect(), angle = ev => Math.atan2(ev.clientX - r.left - r.width / 2, r.top + r.height / 2 - ev.clientY);
  let last = angle(e), turned = 0;
  view3d.api.hold(); stopMotion();
  c.setPointerCapture(e.pointerId);
  c.onpointermove = ev => { const a = angle(ev), step = Math.atan2(Math.sin(a - last), Math.cos(a - last)); last = a; turned += Math.abs(step); turnBy(step, 0); };
  c.onpointerup = () => { c.onpointermove = c.onpointerup = null; if (turned < 0.05) fly(() => { view.yaw = homeYaw(); applyCamera(); }); };
};
// the slider is the angle the view looks down at; it lets go of the keys again, so Q, E and WASD keep working
$("tilt").oninput = e => { view3d.api.hold(); stopMotion(); view.tilt = e.target.value * Math.PI / 180 - curve(); applyCamera(); };
$("tilt").onpointerup = e => e.target.blur();

function frame(now) {
  requestAnimationFrame(frame);
  const raw = now - game.last, real = Math.min(0.1, raw / 1000); game.last = now;
  const ev = game.ev, api = view3d.api;
  if (ghost.hold && !canHoldGhost()) holdGhost(false);
  if (!api || !game.terrain || $("clip").open) return;   // nothing moves until the 3D view is there, and the site of a link, or while a clip is made with it
  if (game.mode === "title") {
    if (ev.t < backdrop.from) {
      const end = performance.now() + 24;
      while (ev.t < backdrop.from && performance.now() < end) stepEvening(ev);
      backdrop.drift.t0 = now;   // the camera starts drifting once the crowd shows
    } else {
      game.acc += real;
      while (game.acc >= STEP) { stepEvening(ev); game.acc -= STEP; }
    }
    if (ev.done) game.ev = backdrop.play();
    // behind the menu the camera drifts there and back; while watching, the player moves the camera
    const d = backdrop.drift, k = Math.sin((now - d.t0) / 1000 * Math.PI * 2 / 150);
    d.at = [d.x + BACKDROP_DRIFT[0] * k, d.y + BACKDROP_DRIFT[1] * k];
  }
  if (game.mode === "evening" && !game.paused && !game.seek && !ghost.hold) {
    const watching = document.body.classList.contains("watching");
    if ((game.auto || pilot.follow) && !watching) runPilot(ev, real, now);
    const pace = watching ? 1 : (game.auto ? pilot.speed : game.speed) * SPEED_BASE;
    advancePlayback(real * pace, real, !watching && !game.auto && game.speed >= PACE.fast);
    const news = ev.incidents.filter(i => !i.told);
    if (news.length) {
      for (const i of news) i.told = true;
      recall.text = "";
      const worst = news.find(i => !i.aid) || news[0];
      toast(worst.aid ? L(`Someone faints ${whereText(worst.x, worst.y)}. First aid is on its way.`, `Iemand valt flauw ${whereText(worst.x, worst.y)}. De EHBO gaat erheen.`) : L(`People are fainting ${whereText(worst.x, worst.y)}! The ambulance is on its way.`, `Er vallen mensen flauw ${whereText(worst.x, worst.y)}! De ambulance is onderweg.`), true);
    }
    // the first lull of the evening (nobody setting off, more to come): how the design held up so far
    const minute = ev.t / 60, waves = ev.routes.map(r => r.flow);
    if (!game.lull && !ev.failed && ev.peak.rho >= 1 && waves.some(f => minute >= f.t1) && waves.some(f => minute < f.t0) && waves.every(f => minute < f.t0 || minute >= f.t1)) {
      game.lull = true;
      toast(L(`Peak at ${clockText(ev.peak.t / 60)} · ${rhoText(ev.peak.rho)} ${whereText(ev.peak.x, ev.peak.y)}. The danger timer rises from ${rhoText(DANGER)}. At ${eventDuration(DANGER_SECONDS)} people faint.`), true);
    }
    playRecall(ev, now);
    if (game.replay && (ev.done || ev.t >= game.replay.spot.t)) { finishReplay(); return; }
    if (ev.done || partOver(ev)) finish();
  }
  hear(ev);
  // Both jumps and the final calculation run in chunks. Keep the last complete
  // view until the new clock and crowd are ready, not one WebGL draw per chunk.
  if (game.mode === "computing" || game.seek) return;
  clearMarks();
  if (steers()) navigate(real);
  if (onMap()) {
    set($("ztop"), "ariaPressed", String(view.top));
    set($("compass").style, "transform", `rotate(${view.yaw.toFixed(3)}rad)`);
    const down = String(Math.round(view.pitch * 180 / Math.PI));
    set($("tilt"), "value", down); set($("tiltv"), "textContent", down + "°");
  }
  if (ABOVE.includes(game.mode)) {
    // a view that moved under a still pointer: the pointer is somewhere else on the site now
    const seen = [view.cx, view.cy, view.zoom, view.yaw, view.tilt, view.S0].join();
    if (seen !== game.seen) { game.seen = seen; if (game.mode === "build" && game.pointer) pointTo(...game.pointer); if (game.mode === "builder" && builder.pointer) builderPointTo(...builder.pointer); }
    api.buildFrame(game.terrain, game.net, game.gen, view);
    if (game.mode === "build") drawBuild(now);
    if (game.mode === "builder") drawBuilder();
  } else {
    const title = game.mode === "title", result = game.mode === "result", minute = ev.t / 60;
    const spot = result && !usage && (look || game.failMark);
    api.frame(ev, title ? Math.min(1, game.acc / STEP) : result ? 1 : playback.fraction, real, {
      mode: game.mode, map: game.mode === "evening" ? view : null,
      trails: game.mode === "evening" && !ghost.hold ? visibleTrails(ev) : null, ghost: ghostView(), wrong: ghost.hold ? null : ghostWrong(),
      paused: game.paused && !game.seek, motion: spot?.motion,
      fail: game.replay?.broke || (spot === game.failMark || spot?.down ? spot : null), usage: result && usage, spot,
      aim: title && backdrop.drift.at, crowd: !title || ev.t >= backdrop.from, minute,
      // the spot with the ring on the ground: the one of the row under the pointer, else the busiest once it is crowded
      busy: game.mode === "evening" && (game.busyRows[busyRows.findIndex(r => r.matches(":hover"))] || (game.busyRows[0] && game.busyRows[0].rho >= CROWDED && game.busyRows[0])),
    });
    if (document.body.classList.contains("watching")) { set($("scene-name"), "textContent", game.terrain.name); set($("scene-time"), "textContent", clockText(title ? minute : ev.t / 60)); }
    if (game.mode === "evening") {
      showEvening(ev, now, real);
      drawCrowdMap(ev);
      if (readingPath()) drawEveningPath(ev);
    }
  }
  if (look?.aidPath) drawAidRoute(look);
  showMarks();
  showGuide();
}
