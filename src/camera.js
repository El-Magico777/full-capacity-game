"use strict";

// The shared map camera. It looks at the ground point (cx, cy), S pixels per metre there, turned by yaw (0: north
// up) and tipped by pitch: at an angle from the south from far, lower close by (curve), plus the tilt the player gave
// it. World units are metres; zoom 1 shows the whole terrain. Straight down and unturned it is the view from above: an
// orthographic camera on scale S and offset OX, OY. Otherwise it is a perspective camera at eye, looking along F with R
// to the right and U up on the page, its focal length f pixels and its middle at PX, PY on the page. view3d.js renders
// through the same numbers: toS puts a point of the site where the view shows it, and toW finds the point of the ground
// under a page point.
const view = { S: 10, OX: 0, OY: 0, S0: 10, zoom: 1, cx: W / 2, cy: H / 2, yaw: 0, tilt: 0, pitch: Math.PI / 2, top: true,
  f: 1000, PX: 0, PY: 0, eye: [0, 0, 0], R: [1, 0, 0], U: [0, 0, -1], F: [0, -1, 0] };
// The closest view resolves a footstep on a phone as well as a large screen.
const maxZoom = () => Math.max(4, view.f / 5 / view.S0);

// Zoom 1 fits the terrain in the free area inside the frame; (cx, cy) sits in the middle of that area: under the top
// bar, above the tools, and left of the card with the routes while that is open on a desktop screen, or of the column
// of the site builder. The same numbers and the same sizes of a phone are in the stylesheet.
const DESKTOP = matchMedia("(min-width: 1280px)"), PHONE = matchMedia("(max-width: 699px), (max-height: 499px)"), UPRIGHT = matchMedia("(max-width: 699px) and (orientation: portrait)");
const NARROW = matchMedia("(max-width: 899px)");
const ROUTE_SPACE = 340 + 36 + 12;   // route card, edge scrolling strip and gap on the map side
const docked = () => DESKTOP.matches && game.mode !== "evening" && $("routes").open;
const routesFolded = () => store.get("cc2-fold", true);
const room = () => ({
  l: 0, r: game.mode === "builder" ? 300 : docked() ? ROUTE_SPACE : 0,
  // the scoreboard hangs lower than the bar it hangs from; the site builder and the result have none
  t: PHONE.matches ? 48 : ["builder", "result"].includes(game.mode) ? 52 : 86,
  // the tiles of the tools come on top of the panel, and in a narrow window the timeline does
  b: UPRIGHT.matches ? 104 : PHONE.matches ? 60 : game.mode === "build" && !$("tools").classList.contains("folded") ? 191 : game.mode === "evening" && NARROW.matches ? 136 : 88,
});
const freeW = () => innerWidth - room().l - room().r, freeH = () => innerHeight - room().t - room().b;
const midX = () => room().l + freeW() / 2;
const midY = () => room().t + freeH() / 2;
const PAN_X = 340, PAN_Y = 150;   // how far (screen px) the view from above may look past the terrain
const FOV = 40 * Math.PI / 180;   // the perspective camera's view from top to bottom of the free area
// the pitch at the whole terrain and at the closest zoom, and the lowest tilt allowed
const FAR = 55 * Math.PI / 180, CLOSE = 40 * Math.PI / 180, LOW = 22 * Math.PI / 180;
const EYE_NEAR = 0.5;   // what comes closer to the eye than this (metres, along its view) is cut off
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// The pitch the zoom alone gives: FAR at the whole terrain, then lower from the first step in, to CLOSE at two and a
// half times closer.
function curve() {
  const u = clamp(Math.log(view.zoom) / Math.log(2.5), 0, 1);
  return FAR - (FAR - CLOSE) * u * (2 - u);
}

// The way the view faces by itself: north up, and on a phone held upright a wide site stands on its end, with the east
// up, so it fills the screen.
const homeYaw = () => UPRIGHT.matches && W > H ? Math.PI * 3 / 2 : 0;

// Zoom 1: the scale at which the whole terrain fits the free area, seen from the south at FAR. From d metres away
// the near edge is the widest, and the terrain from far to near edge is as high as the page height says.
function fitView() {
  // Keep the overview scale stable when the route card folds away for playback.
  const width = game.mode === "evening" && DESKTOP.matches && !routesFolded() ? innerWidth - ROUTE_SPACE : freeW();
  const f = freeH() / 2 / Math.tan(FOV / 2), cp = Math.cos(FAR), sp = Math.sin(FAR), w = width * 0.94, h = freeH() * 0.94;
  const [across, deep] = homeYaw() ? [H, W] : [W, H];
  const fits = d => across * f / (d - deep / 2 * cp) <= w && f * sp * (deep / 2 / (d - deep / 2 * cp) + deep / 2 / (d + deep / 2 * cp)) <= h;
  let lo = deep, hi = 20 * Math.max(W, H);
  for (let i = 0; i < 40; i++) { const d = (lo + hi) / 2; if (fits(d)) hi = d; else lo = d; }
  view.S0 = f / hi;
  applyCamera();
}

function applyCamera() {
  view.zoom = clamp(view.zoom, 1, maxZoom());
  view.S = view.S0 * view.zoom;
  view.yaw = (view.yaw % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
  // tilt beyond straight down or below LOW is dropped
  const c = curve();
  view.tilt = clamp(view.tilt, LOW - c, Math.PI / 2 - c);
  view.pitch = c + view.tilt;
  view.top = view.yaw === 0 && view.pitch > Math.PI / 2 - 1e-9;
  view.PX = midX(); view.PY = midY(); view.f = freeH() / 2 / Math.tan(FOV / 2);
  if (view.top) {
    // keep the terrain on screen, with some room past its edges so nothing has to stay under a panel
    const hw = freeW() / 2 / view.S, hh = freeH() / 2 / view.S, sx = PAN_X / view.S, sy = PAN_Y / view.S;
    view.cx = hw * 2 >= W ? clamp(view.cx, W / 2 - sx, W / 2 + sx) : clamp(view.cx, hw - sx, W - hw + sx);
    view.cy = hh * 2 >= H ? clamp(view.cy, H / 2 - sy, H / 2 + sy) : clamp(view.cy, hh - sy, H - hh + sy);
    view.OX = view.PX - view.cx * view.S; view.OY = view.PY - view.cy * view.S;
    return;
  }
  // from the side the eye looks at a point of the terrain or just past its edge, and from far off at the middle part of it
  const free = 1 - 0.5 / view.zoom, ax = (W / 2 + 30) * free, ay = (H / 2 + 30) * free;
  view.cx = clamp(view.cx, W / 2 - ax, W / 2 + ax); view.cy = clamp(view.cy, H / 2 - ay, H / 2 + ay);
  const d = view.f / view.S, cp = Math.cos(view.pitch), sp = Math.sin(view.pitch), cy = Math.cos(view.yaw), sy = Math.sin(view.yaw);
  view.eye = [view.cx + d * cp * sy, d * sp, view.cy + d * cp * cy];
  view.F = [-cp * sy, -sp, -cp * cy]; view.R = [cy, 0, -sy]; view.U = [-sy * sp, cp, -cy * sp];
}

// A point of the site (h metres up) in the eye's own axes: right, up and ahead.
function toC(x, y, h = 0) {
  const e = view.eye, R = view.R, U = view.U, F = view.F, dx = x - e[0], dy = h - e[1], dz = y - e[2];
  return [dx * R[0] + dy * R[1] + dz * R[2], dx * U[0] + dy * U[1] + dz * U[2], dx * F[0] + dy * F[1] + dz * F[2]];
}
const cToS = c => [view.PX + view.f * c[0] / c[2], view.PY - view.f * c[1] / c[2]];
// Where a point of the site is on the page, or null when it is behind the eye.
function toS(x, y, h = 0) {
  if (view.top) return [view.OX + x * view.S, view.OY + y * view.S];
  const c = toC(x, y, h);
  return c[2] < EYE_NEAR ? null : cToS(c);
}
// The point of the ground under a page point. Above the horizon it is a point far away in that direction.
function toW(sx, sy) {
  if (view.top) return [(sx - view.OX) / view.S, (sy - view.OY) / view.S];
  const a = (sx - view.PX) / view.f, b = (view.PY - sy) / view.f, e = view.eye, R = view.R, U = view.U, F = view.F;
  const dx = F[0] + a * R[0] + b * U[0], dy = Math.min(-0.03, F[1] + b * U[1]), dz = F[2] + a * R[2] + b * U[2], t = -e[1] / dy;
  return [e[0] + dx * t, e[2] + dz * t];
}
// Pixels per metre at a point of the ground.
const scaleAt = (x, y) => view.top ? view.S : view.f / Math.max(EYE_NEAR, toC(x, y)[2]);
// The page points of a line on the ground (with closed, the outline of a shape), cut where it passes behind the eye:
// a list of the pieces that show.
function clipS(points, closed) {
  if (view.top) return [points.map(p => toS(p[0], p[1]))];
  const cs = points.map(p => toC(p[0], p[1])), n = cs.length, out = [];
  const cut = (a, b) => { const t = (EYE_NEAR - a[2]) / (b[2] - a[2]); return cToS([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, EYE_NEAR]); };
  if (closed) {
    const shape = [];
    for (let i = 0; i < n; i++) {
      const a = cs[i], b = cs[(i + 1) % n];
      if (a[2] >= EYE_NEAR) shape.push(cToS(a));
      if (a[2] >= EYE_NEAR !== b[2] >= EYE_NEAR) shape.push(cut(a, b));
    }
    return shape.length > 2 ? [shape] : [];
  }
  let run = [];
  for (let i = 0; i < n; i++) {
    const a = cs[i], b = cs[i - 1];
    if (b && b[2] >= EYE_NEAR !== a[2] >= EYE_NEAR) {
      run.push(cut(b, a));
      if (b[2] >= EYE_NEAR) { out.push(run); run = []; }
    }
    if (a[2] >= EYE_NEAR) run.push(cToS(a));
  }
  if (run.length > 1) out.push(run);
  return out;
}

// Near the horizon one pixel is many metres. A drag or the wheel up there takes hold of the ground at this page height
// instead, where a metre still shows a third as large as in the middle.
const nearGround = sy => view.top ? sy : Math.max(sy, view.PY - view.f * Math.tan(view.pitch) * 2 / 3);
// How much of its distance from the middle the view keeps while it zooms out: the last steps to the whole terrain bring
// the middle back, so that is what the player ends up seeing.
const offMiddle = zoom => clamp((zoom - 1) / 1.5, 0, 1);
// Zoom by a factor, keeping the point of the ground under the page point (sx, sy) in place. Returns whether it could.
function zoomAt(factor, sx, sy) {
  const top = view.top, before = view.zoom;
  sy = nearGround(sy);
  const [wx, wy] = toW(sx, sy);
  view.zoom *= factor;
  if (top) view.tilt = Math.PI;
  applyCamera();
  const [nx, ny] = toW(sx, sy);
  view.cx += wx - nx; view.cy += wy - ny;
  if (view.zoom < before) {
    const k = offMiddle(view.zoom) / offMiddle(before);
    view.cx = W / 2 + (view.cx - W / 2) * k; view.cy = H / 2 + (view.cy - H / 2) * k;
  }
  applyCamera();
  return view.zoom !== before;
}

// Move the view by page pixels (the arrow keys and WASD), along the way it faces.
function panBy(dx, dy) {
  const c = Math.cos(view.yaw), s = Math.sin(view.yaw);
  view.cx -= (dx * c + dy * s) / view.S; view.cy -= (dy * c - dx * s) / view.S; applyCamera();
}
// A drag with the mouse: the point of the ground under the pointer stays under it.
function dragGround(sx0, sy0, sx1, sy1) {
  const [ax, ay] = toW(sx0, sy0), [bx, by] = toW(sx1, sy1);
  view.cx += ax - bx; view.cy += ay - by; applyCamera();
}
// Turn round the point the camera looks at, and tilt it (radians; more tilt is more from above).
function turnBy(yaw, tilt) { view.yaw += yaw; view.tilt += tilt; applyCamera(); }
// A close-up may come from following a visitor, a busy spot or a scripted flight.
function focusView(x, y, distance, pitch) {
  view.cx = x; view.cy = y;
  view.zoom = clamp(view.f / distance / view.S0, 1, maxZoom());
  view.tilt = pitch - curve();
  applyCamera();
}
// Straight down and the way it faces by itself again, where the camera is now.
function topView() { view.yaw = homeYaw(); view.tilt = Math.PI; applyCamera(); }
// The whole terrain from its near side, in the middle of the free area: the near half shows larger, so the middle moves.
function wholeView() {
  view.zoom = 1; view.cx = W / 2; view.cy = H / 2; view.yaw = homeYaw(); view.tilt = 0; fitView();
  const [far, near] = view.yaw ? [[W, H / 2], [0, H / 2]] : [[W / 2, 0], [W / 2, H]];
  for (let i = 0; i < 3; i++) dragGround(view.PX, (toS(...far)[1] + toS(...near)[1]) / 2, view.PX, view.PY);
}

// ---------- moving, the same in every mode ----------
// A drag holds the ground under the pointer. The keys, the edges and the wheel ease in and out, and a jump glides.
// The rig is what moves: this map camera, or the free camera of the 3D view (view3d.js) behind the title and the ticket.
const mapRig = { zoom: zoomAt, pan: panBy, turn: turnBy, drag: dragGround };
const onMap = () => ABOVE.includes(game.mode) || game.mode === "evening";
const rig = () => onMap() ? mapRig : view3d.api.free;
const SMOOTH = 0.08, FLIGHT = 0.35;   // seconds: how fast a movement gets going or dies out, and how long a jump takes
const FLING = 1500;   // px/s: the most speed the map keeps when a drag lets go of it
// x, y (px/s) and turn (rad/s): the speed now. zoom: what is still to come of a zoom at the page point at, as a
// logarithm. flight: the jump under way.
const motion = { x: 0, y: 0, turn: 0, zoom: 0, at: null, flight: null };
const pose = () => ({ cx: view.cx, cy: view.cy, zoom: view.zoom, yaw: view.yaw, tilt: view.tilt, pitch: view.pitch });
const samePose = (a, b) => ["cx", "cy", "zoom", "yaw", "tilt"].every(k => a[k] === b[k]);

function stopMotion() { Object.assign(motion, { x: 0, y: 0, turn: 0, zoom: 0, flight: null }); }
function zoomBy(amount, sx, sy) {
  motion.flight = null;
  if (motion.zoom * amount < 0) motion.zoom = 0;   // turning back takes effect at once
  motion.zoom += amount; motion.at = [sx, sy];
}
// Glide to where change() puts the map camera.
function fly(change) {
  const from = pose();
  stopMotion();
  change();
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const to = pose();
  motion.flight = { from, to, t: 0, seen: from };
  Object.assign(view, from); applyCamera();
}
function flyOn(dt) {
  const f = motion.flight;
  if (!samePose(pose(), f.seen)) { motion.flight = null; return; }   // something else moved the camera: that counts
  f.t += dt / FLIGHT;
  if (f.t >= 1) { Object.assign(view, f.to); motion.flight = null; applyCamera(); return; }
  const k = 1 - (1 - f.t) ** 3, mix = (a, b) => a + (b - a) * k, round = f.to.yaw - f.from.yaw;
  view.cx = mix(f.from.cx, f.to.cx); view.cy = mix(f.from.cy, f.to.cy);
  view.zoom = f.from.zoom * (f.to.zoom / f.from.zoom) ** k;
  view.yaw = f.from.yaw + Math.atan2(Math.sin(round), Math.cos(round)) * k;
  view.tilt = mix(f.from.pitch, f.to.pitch) - curve();
  applyCamera(); f.seen = pose();
}
// One frame of dt seconds. x and y (px/s) and turn (rad/s): the speed the keys and the edges ask for.
function moveView(dt, x, y, turn) {
  const r = rig(), k = 1 - Math.exp(-dt / SMOOTH);
  if (x || y || turn) motion.flight = null;
  motion.x += (x - motion.x) * k; motion.y += (y - motion.y) * k; motion.turn += (turn - motion.turn) * k;
  if (!x && !y && Math.hypot(motion.x, motion.y) < 8) motion.x = motion.y = 0;
  if (!turn && Math.abs(motion.turn) < 0.02) motion.turn = 0;
  if (motion.x || motion.y) r.pan(motion.x * dt, motion.y * dt);
  if (motion.turn) r.turn(motion.turn * dt, 0);
  if (motion.zoom) {
    const part = Math.abs(motion.zoom) < 0.004 ? motion.zoom : motion.zoom * k;
    motion.zoom = r.zoom(Math.exp(part), ...motion.at) ? motion.zoom - part : 0;
  }
  if (motion.flight) flyOn(dt);
}
