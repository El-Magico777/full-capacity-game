"use strict";

// Keep the same buttons, keyboard bindings and state in the compact and wide layouts.
let hudRevision = 0;
const hudIcon = name => `<svg class="symbol" aria-hidden="true"><use href="assets/hud.svg#${name}"/></svg>`;
const tabIcon = ["path", "sign", "tent", "edit"];
const toolIcon = {
  oneway: "sign", divider: "fence", sign: "signpost", dose: "gate", zigzag: "pen",
  smallplaza: "plaza", largeplaza: "plaza", shelter: "tent", toilet: "wc", stall: "food",
  ehbo: "aid", service: "aid", move: "pointer", stairs: "bridge", ferry: "routes",
};

function layoutHud() {
  const wide = !PHONE.matches && ["intro", "build", "evening", "computing"].includes(game.mode);
  if (wide === document.body.classList.contains("wide-hud")) return;
  document.body.classList.toggle("wide-hud", wide);
  if (wide) {
    $("top").append($("launch"), $("pace"));
    $("now").before($("dens"));
    $("line").after($("v3busy"));
    $("foldTools").before($("shape"));
  } else {
    $("bplay").before($("launch"));
    $("hud").prepend($("pace"));
    $("line").after($("dens"));
    $("v3orbit").after($("v3busy"));
    $("tabrow").append($("shape"));
  }
  $("tip").hidden = true;
  hudRevision++;
}

function setupHud() {
  for (const [id, icon] of Object.entries({ crowd: "people", goal: "trophy", live: "trophy", now: "time", v3busy: "eye" })) {
    $(id).insertAdjacentHTML("afterbegin", hudIcon(icon));
  }
  for (const b of $("speeds").children) {
    b.setAttribute("aria-label", b.textContent);
    b.innerHTML = hudIcon({ slow: "play", auto: "fast", fast: "skip" }[b.dataset.s]) + `<span>${b.textContent}</span>`;
  }
  $("v3busy").insertAdjacentHTML("beforeend", '<span class="switch"></span>');
  PHONE.addEventListener("change", () => {
    layoutHud();
    cameraPanel(false);
    busyPanel(false);
  });
  // The number of labels that fit changes when the window or the comparison controls change.
  new ResizeObserver(() => {
    if (game.mode === "evening" && $("line").clientWidth) renderTimeline();
  }).observe($("line"));
  new ResizeObserver(() => {
    if (!pcard.hidden) Object.assign(pcardShown, { w: pcard.offsetWidth, h: pcard.offsetHeight });
  }).observe(pcard);
  $("controlsHelp").onclick = openHow;
  $("foldTools").onclick = () => foldTray(true);
  $("cameraToggle").onclick = () => cameraPanel(!document.body.classList.contains("show-camera"));
  $("dens").onclick = () => busyPanel($("dens").ariaExpanded !== "true");
  $("liveRoutes").onclick = () => {
    const show = $("liveRoutes").ariaExpanded !== "true";
    $("routes").open = show;
    busyPanel(show);
  };
  $("heatKey").lastElementChild.textContent = `${DANGER * ROOM}+ p/m²`;
  $("mapHeat").onclick = () => toggleHeat(!heatVisible());
  $("readPath").onclick = () => inspectEvening(!readingPath());
  addEventListener("pointerdown", e => {
    if (!e.target.closest("#cam, #v3bar")) cameraPanel(false);
    if (!e.target.closest("#dens, #liveRoutes, #side")) busyPanel(false);
  }, true);
}

function cameraPanel(open) {
  if ($("cameraToggle").ariaExpanded === String(open)) return;
  document.body.classList.toggle("show-camera", open);
  $("cameraToggle").ariaExpanded = String(open);
  hudRevision++;
}
function busyPanel(open) {
  set($("dens"), "ariaExpanded", String(open));
  set($("liveRoutes"), "ariaExpanded", String(open && $("routes").open));
  $("side").classList.toggle("show-busy", open);
}
function foldTray(fold) {
  const closed = fold || game.inspect;
  if ($("tools").classList.contains("folded") === closed) return;
  hudRevision++;
  $("tools").classList.toggle("folded", closed);
  $("tip").hidden = true;
  if (game.mode === "build" && !PHONE.matches) fitView();
}

// The same actions as the tiles. Always select the tool from its own tab so a shortcut cannot
// offer something this terrain does not have.
function renderDock(tabs, shown) {
  const [name] = tabs.find(([, list]) => list === shown), k = game.tool;
  $("toolGroup").textContent = name;
  $("toolInfo").textContent = TOOLS[k].name + (KINDS[k] && k !== "ferry" ? ` · ${KINDS[k].w} m` : "") + " · " + TOOLS[k].sub;
  const quick = ["oneway", "divider", "toilet", "counter", "stall", "screen", "zigzag", "ehbo"]
    .filter(tool => tabs.some(([, list]) => list.includes(tool))).slice(0, 4);
  $("quickTools").innerHTML = quick.map(tool => `<button title="${TOOLS[tool].name}" aria-label="${TOOLS[tool].name}" aria-pressed="${!game.inspect && k === tool}">${hudIcon(toolIcon[tool] || tool)}</button>`).join("");
  [...$("quickTools").children].forEach((b, i) => {
    b.onclick = () => pickTool(quick[i], true);
  });
}

// Signs are pooled by both 3D renderers. Only change the pictogram when a slot is reused.
function signIcon(el, name) {
  if (el.dataset.icon === name && el.firstElementChild) return;
  el.firstElementChild?.remove();
  if (name) {
    el.insertAdjacentHTML("afterbegin", hudIcon(name));
    el.dataset.icon = name;
  } else if (el.dataset.icon) delete el.dataset.icon;
}
function placeIcon(p) {
  if (p.id === "camping" || p.id === "camp") return "tent";
  if (p.id === "parkeren" || p.id === "parking") return "parking";
  if (p.approach) return "gate";
  if (p.transport) return "routes";
  return { stage: "stage", gate: "gate", food: "food", toilet: "wc", shelter: "tent" }[p.kind] || "marker";
}
const facilityIcon = text => text === "WC" ? "wc" : text === "Tent" ? "tent" : text === L("Food") ? "food" : text === L("Screen") ? "screen" : null;

// Paint the current 2 m cells in the same projection as the visitors. Draw the busiest
// cells last so a dense pocket stays visible even when the whole site fits on screen.
const heatVisible = () => $("mapHeat").ariaPressed === "true";
function toggleHeat(on) {
  $("mapHeat").ariaPressed = String(on);
  if (on) $("mapHeat").title = L(`Density in 2 × 2 m areas. Orange starts at ${rhoText(BUSY)}. Red starts at ${rhoText(DANGER)}.`);
  else $("mapHeat").title = L("Show the current crowd density on the map");
  if (!on) $("densityMap")?.remove();
}
function drawCrowdMap(ev) {
  if (!heatVisible() || ghost.hold || isWatching()) return;
  let canvas = $("densityMap");
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.id = "densityMap";
    $("marks").before(canvas);
  }
  const w = stage.clientWidth, h = stage.clientHeight;
  const camera = [w, h, view.S, view.cx, view.cy, view.yaw, view.pitch].join();
  if (canvas.cells === ev.cells && canvas.camera === camera && !view3d.api.cam.follow) return;
  canvas.cells = ev.cells; canvas.camera = camera;
  // The overlay is soft. A half-size backing store keeps the cost down while panning.
  if (canvas.width !== Math.ceil(w / 2) || canvas.height !== Math.ceil(h / 2)) {
    canvas.width = Math.ceil(w / 2); canvas.height = Math.ceil(h / 2);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(.5, 0, 0, .5, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const bins = [[], [], [], [], []];
  for (const [key, count] of ev.cells) {
    const rho = count / 4;
    bins[rho >= DANGER ? 4 : rho >= BUSY ? 3 : rho >= CROWDED ? 2 : rho >= 1 ? 1 : 0].push(key);
  }
  const colors = ["#4cbbda55", "#55dba9c0", "#ffda53", "#ff903d", "#ff3b23"];
  bins.forEach((cells, i) => {
    ctx.fillStyle = colors[i];
    for (const key of cells) {
      const [x, y] = cellMid(key), p = view3d.api.onView(x, y, cellLevel(key) === 1 ? undefined : 0);
      if (!p.front) continue;
      const radius = clamp(1.55 * scaleAt(x, y), 5, 120);
      if (p.x < -radius || p.y < -radius || p.x > w + radius || p.y > h + radius) continue;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, radius, radius * Math.sin(view.pitch), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

// During an event the pointer can inspect a path or follow a visitor. Editing is only
// available after Stop and build. A seek refreshes the measurement for the same path.
const readingPath = () => $("readPath").ariaPressed === "true";
function inspectEvening(on) {
  if (on && (game.seek || ghost.hold)) return;
  $("readPath").ariaPressed = String(on);
  stage.classList.toggle("read-path", on);
  if (game.mode !== "evening") return;
  if (on) {
    if (!game.paused) togglePause();
    takeCamera();
  }
  game.sel = null;
  pcard.hidden = true;
}
function pickEveningPath(e) {
  if (!readingPath() || game.mode !== "evening" || isWatching()) return false;
  if (!ghost.hold) game.sel = edgeAt(game.net, ...worldAt(e))?.edge.id || null;
  return true;
}
function drawEveningPath(ev) {
  const edge = selected();
  pcard.hidden = !edge || ghost.hold || isWatching();
  if (pcard.hidden) return;
  const run = runOf(game.net, edge), line = runNodes(game.net, run).map(n => [n.x, n.y]);
  const kind = KINDS[edge.kind], width = kind.w + 5 / view.S;
  highlightPath(line, width, run);
  if (edge.divided) drawLaneArrows(game.net, run, canonicalEnds(game.net, run)[2]);
  const key = ["event", game.gen, edge.id, ev.t, PHONE.matches].join();
  if (pcardShown.key !== key) {
    const rho = (pathPeak(run.map(o => o.e), ev.cells, n => n) || 0) / 4;
    const length = run.reduce((sum, o) => sum + edgeLength(game.net, o.e), 0);
    const load = Math.min(100, rho / DANGER * 100);
    const meter = `<i><u class="${rho >= DANGER ? "bad" : rho >= BUSY ? "busy" : ""}" style="width:${load}%"></u></i>`;
    pcard.innerHTML = pathHeading(edge)
      + pathFacts(edge, run, length)
      + (kind.cap ? `<div class="last">${L("Density now")}${meter}<b>${rhoText(rho)}</b></div>` : "");
    Object.assign(pcardShown, { key, w: pcard.offsetWidth, h: pcard.offsetHeight });
  }
  placeCardOver(line, width / 2 * scaleAt(...line[line.length >> 1]) + 14);
}
