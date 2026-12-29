// The site in 3D: the evening to watch, and the site while building, from above or at an angle. ui-start.js loads this module
// at the start and calls frame() or buildFrame() every frame. The evening worker steps the simulation (src/crowd.js).
// This module draws the most recent complete frame.
// Three.js r170 (MIT licence, Copyright 2010-2024 Three.js Authors), vendored as one file in vendor/.
import * as THREE from "../../vendor/three.module.min.js";
import { renderer, chosen, fits } from "./renderer.js";
import { peopleMaps } from "./impostor.js";
import { buildGround, buildNetwork, dispose, surfaces, deckHeight } from "./site.js";
import { moveFerries, ferryHeight, ferryLabels, deckPose } from "../view3d/ferry.js";
import { loadFigures } from "./figures.js";
import { createNear } from "./near.js";
import { M, GLOWS, BUILD_ONLY, TOP_ONLY, screenPicture } from "./props.js";
import { trailDirections, recentTrails } from "../view3d/flow.js";
import { positionTags, markerFootprint } from "../view3d/signs.js";
import { createLook } from "./look.js";
import { fetchRest } from "./files.js";
import { fitting, createWatch } from "./quality.js";
import { kitComplete } from "./kit.js";
import { createAmbulances } from "./ambulance.js";
import { createAid } from "./aid.js";

const host = document.getElementById("v3"), $ = id => document.getElementById(id);
host.prepend(renderer.domElement);
const canvas = renderer.domElement;
canvas.classList.add("waiting");

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.2, 3200);
// sky, sun and moon, haze, shadows and the lights of the night
let choice = chosen, quality = fits;   // as the player sets it, and in use now
const look = createLook(renderer, scene, camera, quality);
for (const { material, strength, day } of GLOWS) look.addGlow(material, strength, day);
const figures = await loadFigures(scene, look.lit);
look.setDensity(figures.density);
for (const b of figures.buckets) look.surface(b.mesh.material, "figure");
const near = createNear(scene, look, figures);

// site: the ground and the network together; siteKey counts its builds
let props = [];   // the footprints of what stands on the ground: middle, direction and half sizes (footprint in site.js)
let site = null, siteKey = 0, terrain = null, net = null, ev = null;
// the earlier attempt on the map instead of this evening ({ rec, t }, see ghost in frame), or null
let held = null;
const dynamic = new THREE.Group();
scene.add(dynamic);

// ---------- where people are ----------
const BODY_TOP = 1.9;   // the camera stays this far above whatever is under it, over the heads of the crowd
function groundAt(x, z, decks = bridges, boats = site.ferries) {
  let h = boats.length ? ferryHeight(boats, x, z) : 0;
  for (const s of site.pitches) h = Math.max(h, s.height(x, z));
  for (const b of decks) {
    const p = projectOnSegment(x, z, b.a.x, b.a.y, b.b.x, b.b.y);
    if (p.d < b.w / 2 + 1) h = Math.max(h, deckHeight(p.t, b.l, b.stairs));
  }
  return h;
}
let bridges = [];
// the height of someone's feet: on a bridge deck, on the stands of a stadium, or on the ground
function elevation(p, x = p.x, y = p.y) {
  if (p.level === 1 && p.edge) {
    const { a, b, l } = p.path.span;
    return deckHeight(projectOnSegment(x, y, a.x, a.y, b.x, b.y).t, l, p.edge.kind === "stairs") + 0.05;
  }
  let h = site.ferries.length ? ferryHeight(site.ferries, x, y) : 0;
  for (const s of site.pitches) h = Math.max(h, s.height(x, y));
  return h;
}

// ---------- the people ----------
// The other figures that go with a visitor (see HEADS), TWINS of them: each has its own place just beside them
// and catches up with them only gradually, so in a stream it walks half a step behind and in a jam or a queue it stands
// next to them. The places turn with the visitor, and stay within the edge of a path or a fence they walk along. In an audience they find spots of their own a little further off, or the crowd would stand in
// groups. Returns their x and y in turn, for the visitor drawn at x, y at this time of the evening.
// Their state is an object of its own on p.twin: a visitor has some fifty fields, and every read of one is slow here.
// Once the twins stand where they belong and the visitor stays put, nothing is worked out again.
const twin = p => p.twin || (p.twin = { at: NaN, key: -1, x: 0, y: 0, hd: 0, still: false, off: new Float64Array(0), xy: null, side: null, colors: null, posed: NaN, face: 0, walk: 0, steps: false });
// Place i beside someone with seed c: metres back, and to their right.
const BACK = [0.16, 0.16, 0.5, 0.66, 0.66], BESIDE = [1, -1, 0, 1, -1];
const backOf = (c, i) => BACK[i % 5] + (c * 41 % 1) * 0.12, besideOf = (c, i) => BESIDE[i % 5] * (c * 97 % 1 < 0.5 ? 0.38 : -0.38);
// How someone holds themselves at this time, eased from how they did: their heading, and how much they walk. Whoever
// hardly moves stands, instead of stopping halfway a step, shifts their weight and looks about now and then.
// Nearly everyone was drawn at the same moment before this one, so the two easings are worked out once for all.
let easedFor = NaN, easeTurn = 0, easeWalk = 0;
function poseOf(p, hd, walk, time) {
  const s = twin(p), dt = time - s.posed;
  s.posed = time;
  if (dt >= 0 && dt < 3) {
    let turn = hd - s.face;
    turn -= 2 * Math.PI * Math.round(turn / (2 * Math.PI));
    if (dt !== easedFor) { easedFor = dt; easeTurn = 1 - Math.exp(-dt * 10); easeWalk = 1 - Math.exp(-dt * 5); }
    s.face += turn * easeTurn;
    s.walk += (walk - s.walk) * easeWalk;
  } else { s.face = hd; s.walk = walk; s.steps = walk > 0.15; }
  if (s.walk > 0.22) s.steps = true; else if (s.walk < 0.1) s.steps = false;
  return s;
}
// How far someone who stands has turned to look at something (radians), between -0.6 and 0.6 and mostly near 0.
function glance(c, time) {
  const a = Math.sin(time * 0.31 + c * 61) + Math.sin(time * 0.19 + c * 137), b = Math.max(0, Math.abs(a) - 0.7) / 1.3;
  return Math.sign(a) * b * b * (3 - 2 * b) * 0.6 + 0.06 * Math.sin(time * 0.5 + c * 90);
}
function twinsOf(p, x, y, time, hd = p.hd) {
  const s = twin(p), stands = p.state === "stand", key = stands ? p.c + 1 : p.c;
  let dt = time - s.at;
  s.at = time;
  if (s.key !== key || s.off.length !== TWINS * 2) {
    if (s.off.length !== TWINS * 2) { s.off = new Float64Array(TWINS * 2); s.xy = new Float64Array(TWINS * 2); s.side = new Float64Array(TWINS * 2); s.colors = new Float64Array(TWINS); dt = NaN; }
    // round the visitor like the seeds of a sunflower: each a golden angle on and a little further out
    const near = 0.5 + p.c * 41 % 1 * 0.9, off = s.off;
    if (stands) for (let i = 0; i < TWINS; i++) { const a = p.c * 97 % 1 * 2 * Math.PI + i * 2.4, r = near * Math.sqrt(i + 1); off[i * 2] = Math.cos(a) * r; off[i * 2 + 1] = Math.sin(a) * r; }
    for (let i = 0; i < TWINS; i++) { s.side[i * 2] = backOf(p.c, i); s.side[i * 2 + 1] = besideOf(p.c, i); s.colors[i] = twinColor(p.c, i); }
    s.key = key; s.still = false;
  } else if (s.still && s.x === x && s.y === y && (stands || Math.abs(s.hd - hd) < 0.02)) return s.xy;
  const k = p.state !== "ride" && dt >= 0 && dt < 3 ? 1 - Math.exp(-dt * (2.5 + p.c * 1.5)) : 1, off = s.off, tw = s.xy;   // k 1: new here, or the evening jumped
  if (!stands) {
    const u = Math.cos(hd), v = Math.sin(hd);
    for (let i = 0; i < TWINS; i++) { const b = s.side[i * 2], r = s.side[i * 2 + 1]; off[i * 2] = -u * b - v * r; off[i * 2 + 1] = -v * b + u * r; }
  }
  let rest = 0;
  for (let i = 0; i < TWINS; i++) {
    const tx = x + off[i * 2], ty = y + off[i * 2 + 1];
    if (k < 1) { tw[i * 2] += (tx - tw[i * 2]) * k; tw[i * 2 + 1] += (ty - tw[i * 2 + 1]) * k; } else { tw[i * 2] = tx; tw[i * 2 + 1] = ty; }
    rest = Math.max(rest, Math.abs(tx - tw[i * 2]), Math.abs(ty - tw[i * 2 + 1]));
  }
  s.still = rest < 0.001; s.x = x; s.y = y; s.hd = hd;
  return tw;
}
// Show the scheduled arrivals on the streets and platforms before they enter the
// simulation. The route accumulator is the clock, so a seek needs no animation state.
function approachPoint(road, route, distance, side, spread = 0) {
  const { p, u, v } = road;
  const leg = route.path.find(l => distance <= l.start + l.len);
  if (!leg) return;
  const { a, b, start, len } = leg, t = (distance - start) / len;
  const dx = a[0] - b[0], dy = a[1] - b[1];
  // Spread walkers across a pavement or platform, converging at the turns.
  const offset = Math.abs(dy) > 3 ? spread * Math.min(1, (distance - start) / 3, (start + len - distance) / 3) : 0;
  const along = a[0] - dx * t + offset, across = a[1] - dy * t + side;
  return { x: p.x + u * along - v * across, z: p.y + v * along + u * across,
    h: a[2] + (b[2] - a[2]) * t, hd: Math.atan2(v * dx + u * dy, u * dx - v * dy) };
}
function approaching(time, queues) {
  if (ev.sentHome || ev.done) return;
  for (const [ri, r] of ev.routes.entries()) {
    const f = r.flow, road = site.arrivals.get(f.from);
    if (!road || f.rate <= 0 || ev.t >= f.t1 * 60) continue;
    if (!figures.visible(road.p.x, 0, road.p.y, road.limit + 3)) continue;
    const q = queues.get(f.from), lanes = q?.svc.servers || 1, queue = q?.list.length || 0;
    const period = 60 / f.rate, first = Math.max(ev.t, f.t0 * 60) + (1 - r.acc) * period;
    const speed = f.rush ? 1.3 * f.rush : 1.3;
    const depth = 0.6 * Math.floor(queue / lanes), throat = { throat: q?.throat };
    for (let i = 0; ; i++) {
      const arrival = first + i * period, left = (arrival - time) * speed;
      if (arrival > f.t1 * 60 + 1e-6 || left > road.limit) break;
      const n = r.spawned + i, seed = approachSeed(r, n);
      // the lane they will take and their place in it (joinQueue, waitingSpot)
      const lane = (Math.floor(seed * lanes) + (seed * 23 % 1 - 0.5) * 0.75 - (lanes - 1) / 2) * LANE;
      const route = road.routes[(n + ri) % road.routes.length];
      // The final few metres blend into the last queue row. Beyond it lanes
      // fan out across the street, then narrow again at the vehicle doors.
      const join = Math.max(0, 1 - left / 4);
      const d = left + 1 + (seed * 57 % 1) * 0.3 + depth * Math.max(0, 1 - left / (depth + 4));
      const spread = route.path.length === 1 ? 1 : Math.max(0, Math.min(1, (road.edge + 1 - d) / 3));
      const side = lane * funnel(throat, d) * join + (seed - 0.5) * 4 * (1 - join) * spread;
      const pos = approachPoint(road, route, d, side, (seed - 0.5) * 1.8);
      if (!pos || !figures.visible(pos.x, pos.h, pos.z, 2)) continue;
      const u = Math.cos(pos.hd), v = Math.sin(pos.hd);
      for (let k = 0; k <= TWINS; k++) {
        const back = k && backOf(seed, k - 1) + 0.35, beside = k && besideOf(seed, k - 1);
        figures.add(pos.x - u * back - v * beside, pos.z - v * back + u * beside, pos.h, pos.hd,
          k ? twinColor(seed, k - 1) : seed, time * speed + k * 0.4, 1, 0, false, true);
      }
    }
  }
}
const twinColor = (c, i) => (c * 3.7 + 0.31) * (i + 1) % 1;
const activeShows = (minute = ev.t / 60) => terrain.shows.filter(s => minute >= s.t0 && minute < s.t1);
const hasShow = (p, shows) => shows.some(s => !s.color || s.color === p.color);
let staticEv = null, staticVer = -1, staticTwins = -1, staticCount = 0, staticLast = null;   // who stands in the buffer: how many, and the last of them
// what is there of this evening while an earlier attempt is on the map
const NOBODY = { people: [], standing: [], serving: [], extras: [], aid: [], medics: [], queues: new Map() };
const covered = (x, y) => site.covers.some(c => x > c.x0 && x < c.x1 && y > c.y0 && y < c.y1);
// Everyone in an earlier attempt at a moment (recordedCrowd in recording.js): show(x, y, height, heading, seed, speed,
// flags, whether they are under the ground or a roof, number). decks: the bridges of that attempt.
const FLAT = [];
const paceOf = speed => speed > 0.12 ? Math.min(1, speed / 1.2) : 0;
function recorded({ rec, t }, decks, show) {
  const boats = held ? site.ferries : laid.network.ghosts || FLAT;
  recordedCrowd(rec, t, (i, x, y, hd, flags, speed) => {
    if (flags & REC_RIDE) [x, y, hd] = deckPose(boats, x, y, hd, rec.seed[i]);
    const level = flags & REC_LEVEL, under = level === 2 || covered(x, y);
    show(x, y, under ? 0 : level ? groundAt(x, y, decks) + 0.05 : groundAt(x, y, FLAT, boats), hd, rec.seed[i], speed, flags, under, i);
  });
}
// It walks along: only who is on the way, because its audience would hide the field. walked: how far each of them came
// while it was watched, for their steps.
let strides = { rec: null };
function ghosts(ghost) {
  const { rec, t } = ghost;
  if (strides.rec !== rec) strides = { rec, t, walked: new Float32Array(rec.seed.length) };
  const { walked } = strides, dt = Math.max(0, t - strides.t);
  strides.t = t;
  recorded(ghost, attemptOf(rec).bridges, (x, y, h, hd, c, speed, flags, under, i) => {
    if (!(flags & REC_STAND)) figures.addGhost(x, y, h, hd, c, walked[i] += speed * dt, paceOf(speed), under);
  });
}
// It is on the map instead of this evening: the same figures as this evening's. It stands still there; in a clip it moves
// (held.moves), and then each visitor keeps their steps and turns round gradually, like the live crowd.
const oneOf = { c: 0, state: "" };
function attemptCrowd() {
  const { moves, t } = held, time = moves ? t : NaN, dt = moves ? t - moves.t : 0;
  recorded(held, bridges, (x, y, h, hd, c, speed, flags, under, i) => {
    const lies = aid.has(i, x, y);
    if (lies) { if (!TWINS) return; stoodBy(moves ? moves.who[i] ||= { c, hd, state: "", walked: 0 } : Object.assign(oneOf, { c, state: "" }), x, y, h, hd, moves ? t : NaN, under); return; }
    let one = oneOf, walked = 0, stands = flags & REC_STAND, walk = stands ? 0.06 : paceOf(speed);
    if (moves) {
      one = moves.who[i] ||= { c, hd, state: "", walked: 0 };
      walked = one.walked += speed * dt * 0.6;   // a clip runs faster than the evening: calmer steps than that
      const pose = poseOf(one, hd, walk, time);
      hd = pose.face;
      if (!stands) walk = pose.steps ? Math.max(0.13, pose.walk) : Math.min(0.06, pose.walk);
    }
    if (!figures.visible(x, h, y, 2.8)) return;
    if (aid.busy) ({ x, y } = aid.aside(x, y));
    figures.add(x, y, h, hd + (moves && !walked ? glance(c, time) : 0), c, walked, walk, 0, under, true);
    one.c = c; one.hd = hd; one.state = stands ? "stand" : flags & REC_RIDE ? "ride" : "walk";
    const tw = twinsOf(one, x, y, time);
    for (let k = 0; k < TWINS; k++) {
      let tx = tw[k * 2], ty = tw[k * 2 + 1];
      if (aid.busy) ({ x: tx, y: ty } = aid.aside(tx, ty));
      figures.add(tx, ty, h && !(flags & REC_LEVEL) ? groundAt(tx, ty, FLAT) : h, hd, twinColor(c, k), walked + 0.4 * (k + 1), walk, 0, under, true);
    }
  });
  if (moves) moves.t = t;
}
// What the crowd in the buffers of figures was placed for. On pause and behind the ticket neither the crowd nor the camera
// moves for many frames in a row. Every message of the worker brings new queues, so those tell a jump to the same moment.
let placedFor = [];
canvas.addEventListener("webglcontextrestored", () => { placedFor = []; });   // the video card lost the map of the crowd
function placePeople(fraction, shows, extra) {
  eye.updateMatrixWorld();
  const shot = extra.spot?.shot, now = [ev, ev.t, ev.queues, fraction, extra.crowd, shot, held?.rec, held?.t, extra.ghost?.rec, extra.ghost?.t, !!extra.trails, site, TWINS, aid.loaded, !!near.models,
    ...eye.projectionMatrix.elements, ...eye.matrixWorld.elements];
  if (!held?.moves && now.length === placedFor.length && now.every((v, i) => v === placedFor[i])) return;
  placedFor = now;
  figures.begin(eye);
  upset.length = 0;
  if (shot || !extra.crowd) { if (shot) still(shot); figures.end(); aid.clear(); aid.draw(eye, view.h / 2); return; }
  const crowd = held ? NOBODY : ev;
  const time = ev.t - (1 - fraction) * STEP, beat = time * 1.7, live = new Set();
  for (const q of ev.places.values()) if (q.kind === "stage" && hasShow(q, shows)) live.add(q.id);
  const recent = ev.incidents.filter(i => ev.t - i.t < 30), trouble = recent.length || ev.hot.size;
  const angry = p => (ev.hot.get(cell2(p.x, p.y) + p.level * 500000) || 0) >= 8 || recent.some(i => dist(p.x, p.y, i.x, i.y) < 8);
  // now and then an angry fist goes up
  const fist = (p, isAngry) => isAngry && Math.sin(time * 5 + p.c * 40) > 0.2 && (p.c * 7) % 1 < 0.5 ? 1 : 0;
  const fell = crowd.incidents?.length > 0, lift = site.pitches.length > 0 || site.ferries.length > 0, hasCovers = site.covers.length > 0;
  const cityLines = extra.trails && terrain.ground === "city" && terrain.walls?.length;
  const moving = (p, isAngry = false) => {
    const dx = p.x - p.prevX, dy = p.y - p.prevY, rest = 1 - fraction, travel = Math.hypot(dx, dy);
    let x = p.x - dx * rest, y = p.y - dy * rest, walked = p.stride - rest * travel, walk = travel > 0.012 ? Math.min(1, travel / 0.12) : 0, hd = p.hd;
    if (p.state === "ride") {
      [x, y, hd] = deckPose(site.ferries, x, y, hd, p.c);
      walk = 0; walked = p.stride;
    }
    // Late walkers already exist outside the field. Route the first leg from
    // the same vehicle or pavement instead of walking through its model.
    let approachHeight = 0;
    if (p.extra && p.state === "walk") {
      const road = site.arrivals.get(p.node);
      if (road && road.routes[0].path.length > 1) {
        const along = (x - road.p.x) * road.u + (y - road.p.y) * road.v;
        if (along > 0) {
          const route = road.routes[Math.floor(p.c * road.routes.length)];
          const pos = approachPoint(road, route, route.length * Math.min(1, along / (road.edge + GATE_ROAD)), 0);
          if (pos) { x = pos.x; y = pos.z; hd = pos.hd; approachHeight = pos.h; }
        }
      }
    }
    const under = p.level === 2 || (hasCovers && covered(x, y));
    if (aid.busy) ({ x, y } = aid.aside(x, y));
    const h = under ? 0 : approachHeight || elevation(p, x, y);
    if (!figures.visible(x, h, y, 2.8)) return;
    const up = fist(p, isAngry), pose = poseOf(p, hd, walk, time), rests = pose.steps ? 0 : 1 - Math.min(1, pose.walk * 5);
    hd = pose.face; walk = pose.steps ? Math.max(0.13, pose.walk) : Math.min(0.06, pose.walk);
    const reveal = cityLines && !p.level && p.state === "walk";
    figures.add(x, y, h, rests ? hd + rests * glance(p.c, time) : hd, p.c, walked, up ? 0 : walk, up, under, true, reveal);
    const tw = twinsOf(p, x, y, time, hd), { colors } = pose;
    for (let k = 0; k < TWINS; k++) {
      let tx = tw[k * 2], ty = tw[k * 2 + 1];
      const c = colors[k];
      if (aid.busy) ({ x: tx, y: ty } = aid.aside(tx, ty));
      figures.add(tx, ty, lift && !p.level ? elevation(p, tx, ty) : h, rests ? hd + rests * glance(c, time) : hd, c, walked + 0.4 * (k + 1), walk, 0, under, true, reveal);
    }
  };
  // Someone who stands, and who stand with them.
  const standing = (p, put) => {
    put(p.x, p.y, lift ? (p._h !== undefined ? p._h : (p._h = elevation(p))) : 0, p.hd, p.c);
    const near = 0.5 + p.c * 41 % 1 * 0.9, base = p.c * 97 % 1 * 2 * Math.PI;
    for (let k = 0; k < TWINS; k++) {
      const a = base + k * 2.4, r = near * Math.sqrt(k + 1), x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r;
      put(x, y, lift ? elevation(p, x, y) : 0, p.hd, twinColor(p.c, k));
    }
  };
  onTheGround(time);
  if (held) attemptCrowd(); else if (extra.ghost) ghosts(extra.ghost);
  approaching(time, crowd.queues);
  if (crowd.standing.length) {
    const list = ev.standing, ver = ev.standingVersion ?? list.length, same = ev === staticEv && TWINS === staticTwins;
    // with only arrivals since the last time (packPeople in playback.js tells them the same way), just those are added
    const from = same && list.length - staticCount === ver - staticVer && list[staticCount - 1] === staticLast ? staticCount : 0;
    const dirty = !same || ver !== staticVer;
    figures.useStaticStanding(dirty, from * (TWINS + 1), put => { for (let i = from; i < list.length; i++) standing(list[i], put); });
    if (dirty) { staticEv = ev; staticVer = ver; staticTwins = TWINS; staticCount = list.length; staticLast = list.at(-1); }
  }
  for (const p of crowd.serving) if (ev.places.get(p.q).kind !== "toilet" || dist(p.x, p.y, p.tx, p.ty) > 0.3) moving(p);
  for (const p of crowd.people) {
    if (fell && aid.has(p, p.x - (p.x - p.prevX) * (1 - fraction), p.y - (p.y - p.prevY) * (1 - fraction))) {
      stoodBy(p, p.x, p.y, elevation(p), p.hd, time, p.level === 2 || (hasCovers && covered(p.x, p.y)));
      continue;
    }
    const isAngry = trouble && p.state !== "queue" && angry(p);
    if (isAngry) upset.push(p);
    moving(p, isAngry);
  }
  for (const p of crowd.extras) p.state === "stand" ? standing(p, (x, y, h, hd, c) => figures.add(x, y, h, hd, c, 0, 0, 0)) : moving(p);
  // A speaker at a rally, performers at a show, and players on a pitch.
  for (const s of site.stages) {
    if (!live.has(s.p.id)) continue;
    const d = s.p.stage, f = s.p.field, cx = (d.x0 + d.x1) / 2, cy = (d.y0 + d.y1) / 2, dx = (f.x0 + f.x1) / 2 - cx, dy = (f.y0 + f.y1) / 2 - cy;
    const x = Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx) : 0, y = x ? 0 : Math.sign(dy), front = 0.36 * (x ? d.x1 - d.x0 : d.y1 - d.y0), width = x ? d.y1 - d.y0 : d.x1 - d.x0;
    const sway = 0.12 * Math.sin(beat * 0.42), facing = Math.atan2(y, x);
    if (s.p.look === "choir") {
      // Singers stand on the three carpeted risers behind the conductor.
      for (let row = 0; row < 3; row++) for (let i = -6; i <= 6; i++) {
        const across = i * 1.15 + (row % 2) * 0.5, offset = (x ? d.x1 - d.x0 : d.y1 - d.y0) / 2 - 2.7 - row * 1.25;
        figures.add(cx + offset * x - across * y, cy + offset * y + across * x, 0.75 + row * 0.35, facing + sway, (i + 6 + row * 13) / 39, 0, 0, 0);
      }
      figures.add(cx + front * x, cy + front * y, s.deckTop, facing + Math.PI, 0.51, 0, 0, 0.5 + 0.5 * Math.sin(beat));
      continue;
    }
    if (s.look.fixed) {
      figures.add(cx + front * x, cy + front * y, s.deckTop, facing + sway, 0.51, 0, 0, 0);
      continue;
    }
    figures.add(cx + front * x - sway * y, cy + front * y + sway * x, s.deckTop, facing + sway, 0.94, 0, 0, Math.max(0, Math.sin(beat * 0.5)));
    figures.add(cx + y * -Math.min(5, width * 0.16) - x * 0.87, cy - x * -Math.min(5, width * 0.16) - y * 0.87, s.deckTop, facing, 0.22, 0, 0.06, 0);
    figures.add(cx + y * Math.min(6, width * 0.18) - x * 0.47, cy - x * Math.min(6, width * 0.18) - y * 0.47, s.deckTop, facing, 0.53, 0, 0.06, 0);
  }
  // the match is the show in the pitch stage's colour; other shows (rain, a concert elsewhere) are not played on it
  const game = ev.pitches.length && shows.find(s => s.color === ev.pitches[0].color);
  if (game) match(ev.pitches[0].stage, time - game.t0 * 60);
  figures.end();
  aid.draw(eye, view.h / 2);
}
const upset = [];
// Who fainted by now, in this evening or in the attempt on the map, and the first aid workers: before the crowd, which
// makes way for them (aid.js).
function onTheGround(time) {
  const list = [], bridge = p => p.level === 1 && p.path?.span ? Math.atan2(p.path.span.b.y - p.path.span.a.y, p.path.span.b.x - p.path.span.a.x) : null;
  if (held) {
    if (held.rec.incidents.some(i => i.t <= held.t)) recordedCrowd(held.rec, held.t, (i, x, y, hd, flags) => { if (flags & REC_DOWN) list.push([i, x, y, hd, held.rec.seed[i], null, (flags & REC_LEVEL) === 1]); });
    aid.begin(held.moves || held.rec, held.t, !!held.moves, list, () => []);
  } else {
    if (ev.incidents.length) for (const p of ev.people) if (p.down) list.push([p, p.x, p.y, p.hd, p.c, bridge(p), p.level === 1]);
    if (ev.hot.size) near.askPeople();   // someone may faint within a minute: their model has to be there by then
    aid.begin(ev, time, true, list, ambulanceStop);
  }
  aid.help(held ? NOBODY.aid : ev.aid, ev.incidents, ev.t, time, held ? NOBODY.medics : ev.medics);
}
// Where an ambulance stands or will stop for who fainted at x, y, and the last metres on its way there: [x, y, heading].
function ambulanceStop(x, y) {
  const here = ev.medics.find(m => m.state === "load" && dist(m.x, m.y, x, y) < 20), i = ev.incidents.findLast(i => !i.aid && dist(i.x, i.y, x, y) < 8);
  if (here) return [[here.x, here.y, here.hd]];
  if (!i) return [];
  const r = ambulanceRoute({ net: ev.net, places: ev.places, adj: adjacency(ev.net) }, i);
  return [0, 3, 6].map(back => alongRoute(r, Math.max(0, r.stop - back)));
}
// The others who go with a visitor on the ground stay with them.
function stoodBy(p, x, y, h, hd, time, under) {
  const tw = twinsOf(p, x, y, time, hd);
  for (let k = 0; k < TWINS; k++) {
    const to = aid.aside(tw[k * 2], tw[k * 2 + 1]), c = twinColor(p.c, k);
    figures.add(to.x, to.y, h, Math.atan2(y - to.y, x - to.x), c, 0, 0.06, 0, under, false);
  }
}
// The crowd as it stood at one moment of the evening (a spot's shot, see lookAtSpot in ui-result.js): x, y and seed in turn,
// each with the people they stand for.
const stillTwin = { c: 0, hd: 0 };
function still(shot) {
  for (let i = 0; i < shot.length; i += 3) {
    const x = shot[i], y = shot[i + 1], c = shot[i + 2], h = groundAt(x, y);
    figures.add(x, y, h, c * 2 * Math.PI, c, 0, 0.06, 0);
    stillTwin.c = c; stillTwin.hd = c * 2 * Math.PI;
    const tw = twinsOf(stillTwin, x, y, NaN);
    for (let k = 0; k < TWINS; k++) figures.add(tw[k * 2], tw[k * 2 + 1], h, c * 2 * Math.PI, twinColor(c, k), 0, 0.06, 0);
  }
}

// The two elevens keep their shape round a passing move.
const lineup = [[.035, .5], [.22, .13], [.19, .39], [.19, .61], [.22, .87], [.43, .22], [.36, .5], [.43, .78], [.66, .19], [.71, .5], [.66, .81]];
const passing = [1, 5, 6, 7, 10, 9, 13, 17, 18, 21, 20, 2, 0, 3, 7, 6, 8, 15, 11, 14, 16, 19, 1];
const ball = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshStandardMaterial({ color: 0xfff8dd }));
ball.castShadow = true; dynamic.add(ball);
function match(pitch, time) {
  const { x0, x1, y0, y1 } = pitch, w = x1 - x0, h = y1 - y0, move = Math.max(0, time) / 3.8, i = Math.floor(move) % (passing.length - 1), players = [];
  for (let team = 0; team < 2; team++) for (let n = 0; n < lineup.length; n++) {
    const [u, v] = lineup[n], phase = time * 0.24 + n * 1.7 + team * 2;
    const x = x0 + w * (team ? 1 - u : u) + Math.sin(phase) * (n ? 3.1 : 0.4), y = y0 + h * (team ? 1 - v : v) + Math.sin(0.73 * phase + n) * (n ? 2.4 : 1.1);
    players.push([x, y]);
    // the shirt is picked by the seed: red against blue, the keepers in yellow and green
    const shirt = n ? (team ? 2 : 3) : (team ? 4 : 5);
    figures.add(x, y, 0, Math.atan2(0.73 * Math.cos(0.73 * phase + n), Math.cos(phase)), (shirt + 0.5) / 12, time * 2.4 + n, 0.8, 0);
  }
  const a = players[passing[i]], b = players[passing[i + 1]], t = Math.min(1, Math.max(0, (move % 1 - 0.38) / 0.62));
  ball.position.set(a[0] + (b[0] - a[0]) * t, 0.22 + Math.sin(t * Math.PI) * 2, a[1] + (b[1] - a[1]) * t);
}

// ---------- what happens on the evening: the busiest spot, danger countdowns, fainting, help ----------
// the danger rings: a pale circle and over it the arc of the danger clock
const rings = [];
function ring(i) {
  if (!rings[i]) {
    const base = new THREE.Mesh(new THREE.RingGeometry(2.7, 3.2, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf6f0e4, transparent: true, opacity: 0.75, depthWrite: false }));
    const arc = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xff5a3c, depthWrite: false }));
    base.renderOrder = arc.renderOrder = 3; dynamic.add(base, arc);
    rings[i] = { base, arc, f: -1 };
  }
  return rings[i];
}
const ambulances = createAmbulances(dynamic, look);
const V = new THREE.Vector3();
// extra: see frame; danger: the countdown rings; busy: the spot to ring and number now (see showBusiest in ui-evening.js),
// or none; wrong: where the last attempt went wrong, or none
function happenings(extra, danger, busy, wrong, fraction = 1) {
  const onTrails = !!extra.trails, crowd = held ? NOBODY : ev;
  // a countdown ring per dangerous spot, none within 8 m of another
  const spots = [];
  if (danger) for (const [key, s] of [...ev.hot].filter(([, s]) => s >= 8).sort((a, b) => b[1] - a[1])) {
    const [x, y] = cellMid(key);
    if (!spots.some(o => dist(x, y, o.x, o.y) < 8)) spots.push({ x, y, s });
  }
  spots.forEach((o, i) => {
    const r = ring(i), f = Math.min(1, o.s / DANGER_SECONDS), h = groundAt(o.x, o.y) + 0.15;
    r.base.position.set(o.x, h, o.y); r.arc.position.set(o.x, h + 0.01, o.y);
    if (Math.abs(f - r.f) > 0.005) { r.arc.geometry.dispose(); r.arc.geometry = new THREE.RingGeometry(2.6, 3.3, 48, 1, Math.PI / 2, -f * Math.PI * 2).rotateX(-Math.PI / 2); r.f = f; }
    r.arc.material.color.set(f >= 0.66 ? 0xc81e1e : 0xff5a3c);
    // The lines (9) are a transparent screen layer. Both the pale clock and
    // its growing arc must sort after them; order alone cannot lift an opaque arc.
    if (r.onTrails !== onTrails) {
      r.onTrails = onTrails;
      r.base.renderOrder = onTrails ? 10 : 3;
      r.arc.renderOrder = onTrails ? 11 : 3;
      r.arc.material.transparent = onTrails;
      r.base.material.depthTest = r.arc.material.depthTest = !onTrails;
      r.arc.material.needsUpdate = true;
    }
    r.base.visible = r.arc.visible = true;
    const at = onView(o.x, o.y, h + 2.5);
    said.push([at.x, at.y, 90]);
    tag(o.x, h + 2.5, o.y, L(`${Math.max(1, Math.ceil((DANGER_SECONDS - o.s) / 5))} min left`, `nog ${Math.max(1, Math.ceil((DANGER_SECONDS - o.s) / 5))} min`), f >= 0.66 ? "bad" : "dark");
  });
  for (let i = spots.length; i < rings.length; i++) rings[i].base.visible = rings[i].arc.visible = false;
  // the ring of the busy spot, unless a countdown stands there; its number hangs under the edge nearest the eye
  busyRing.visible = !!busy && !spots.some(o => dist(busy.x, busy.y, o.x, o.y) < 8);
  wrongRing.visible = !!wrong && !spots.some(o => dist(wrong.x, wrong.y, o.x, o.y) < 8);
  if (wrongRing.visible) {   // its clock time behind it, seen from the eye: the number of the busy spot hangs in front
    const h = groundAt(wrong.x, wrong.y) + 0.2, dx = eye.position.x - wrong.x, dy = eye.position.z - wrong.y, far = Math.hypot(dx, dy) || 1;
    wrongRing.position.set(wrong.x, h, wrong.y);
    tag(wrong.x - dx / far * WRONG * 2, h, wrong.y - dy / far * WRONG * 2, L("Last time") + " · " + clockText(wrong.t / 60), "last");
  }
  if (busy) {
    const h = groundAt(busy.x, busy.y) + 0.15, dx = eye.position.x - busy.x, dy = eye.position.z - busy.y, far = Math.hypot(dx, dy) || 1;
    busyRing.position.set(busy.x, h, busy.y);
    const colour = busy.rho >= DANGER ? 0xf0806c : 0xf0b44c;
    busyDisk.material.color.set(colour);
    busyLine.material.color.set(colour);
    busyBand.material.color.set(colour);
    busyLine.visible = !onTrails;
    busyBand.visible = busyEdge.visible = busyInk.visible = onTrails;
    const badge = tag(busy.x + dx / far * RING, h, busy.y + dy / far * RING, rhoText(busy.rho) + (busy.name ? "\n" + busy.name : ""), busy.rho >= DANGER ? "spot bad" : "spot");
    // On the canal ring, a whole branch can hide under the number when
    // trails are off. Use the same occupied 2 m cells as the pressure list,
    // including the next quay when zoomed out. Never draw extra arrows.
    if (badge && !onTrails && !held && terrain.id === "grachtengordel") {
      const occupied = badge._tag.occupied = [];
      for (const key of ev.cells.keys()) {
        const [x, z] = cellMid(key), p = onView(x, z, 0.9);
        if (p.front && p.y > badge._tag.y) occupied.push(p);
      }
    }
  }
  ambulances.update(crowd.medics, ev.t, ev.t - (1 - fraction) * STEP, clock ?? performance.now() / 1000, look.lit.uLookNight.value, groundAt);
  // a toilet door turns red while its cabin is taken
  for (const { doors, free } of site.doors.values()) doors.forEach((d, i) => { d.material = free[i]; });
  for (const p of crowd.serving) {
    const place = ev.places.get(p.q), set = place.kind === "toilet" && site.doors.get(p.q);
    if (set && dist(p.x, p.y, p.tx, p.ty) <= 0.3 && set.doors[p.slot]) set.doors[p.slot].material = taken;
  }
  if (site.train) site.train.visible = (extra.spot?.t ?? ev.t) / 60 < terrain.train.at;
  ball.visible = ev.pitches.length > 0 && activeShows().some(s => s.color === ev.pitches[0].color);
}
const taken = new THREE.MeshStandardMaterial({ color: 0xc81e1e });

// ---------- labels over the scene: places, queues, metering gates, danger ----------
const tagBox = $("v3tags"), tagPool = [];
let tagCount = 0;
const P3 = new THREE.Vector3();
// Project once, measure the labelled objects and HUD in a single batch, then write positions.
function tag(x, y, z, text, kind, dot, owner) {
  P3.set(x, y, z).project(eye);
  if (P3.z > 1 || Math.abs(P3.x) > 1.1 || Math.abs(P3.y) > 1.1) return;
  let el = tagPool[tagCount];
  if (!el) { el = document.createElement("div"); tagBox.append(el); tagPool.push(el); }
  tagCount++;
  const cls = "t3 " + kind, dv = dot || "transparent";
  if (kind !== "place" && el.dataset.id) { delete el.dataset.id; delete el.dataset.role; }
  el._tag = { el, x: (P3.x + 1) / 2 * view.w, y: (1 - P3.y) / 2 * view.h, kind, owner };
  if (el.className !== cls) el.className = cls;
  if (el.textContent !== text) el.textContent = text;
  if (kind === "tag" || (kind !== "place" && el.dataset.icon)) signIcon(el, kind === "tag" && facilityIcon(text));
  if (el._dot !== dv) { el._dot = dv; el.style.setProperty("--dot", dv); }
  if (el.hidden) el.hidden = false;
  return el;
}
// One physical gate, two directions. Match the route being traced without
// moving the pin or inventing a second gate for people leaving the site.
function signName(p) {
  if (!p.approach) return p.name;
  const focus = routeView.hoverFlow || routeView.flow;
  if (focus?.via === p.id) return viaName(focus);
  const phase = routeView.hoverPhase || routeView.phase;
  const waves = terrain.flows.filter(f => f.via === p.id && overlapsPhase(f, phase));
  const exit = waves.find(f => f.outbound);
  if (!exit) return p.name;
  return waves.some(f => !f.outbound) ? p.name + L(" / Exit", " / Uitgang") : viaName(exit);
}
function sign(p) {
  const at = site.signs.get(p.id);
  const el = tag(...at, signName(p), "place", p.color);
  if (!el) return;
  signIcon(el, placeIcon(p));
  if (el.dataset.id !== p.id) el.dataset.id = p.id;
  const role = p.approach ? L("Gate", "Poort") : p.transport ? L("Transit", "Vervoer") : p.movable && game.mode === "build" ? L("Movable") : "";
  if (role && el.dataset.role !== role) el.dataset.role = role;
  if (!role && el.dataset.role) delete el.dataset.role;
}
// On a site with many places, every name at once hides the park in a view at an angle. There only the places nearest
// the camera, those with a queue and those in focus carry their name, unless the player asks for all names (N).
// Looking (nearly) straight down, names stand side by side like on a map: then every name shows. null: every name.
const CROWDED_SITE = 20, NEAR_NAMES = 10, TOP_PITCH = 1.4, V4 = new THREE.Vector3();
let names = store.get("cc2-names", "auto");
function namedPlaces(places, keep) {
  const crowded = places.length > CROWDED_SITE;
  if ($("v3names").hidden === crowded) $("v3names").hidden = !crowded;
  if (!crowded || names === "all" || eye.getWorldDirection(V4).y < -Math.sin(TOP_PITCH)) return null;
  const focus = routeView.hoverFlow || routeView.flow, picked = typeof builder !== "undefined" && builder.sel?.kind === "place" && builder.sel.id;
  for (const id of [routeView.place, focus?.from, focus?.to, focus?.via, picked]) if (id) keep.add(id);
  const near = [];
  for (const p of places) {
    const at = site.signs.get(p.id);
    if (!at) continue;
    P3.set(...at).project(eye);
    if (P3.z > 1 || Math.abs(P3.x) > 1 || Math.abs(P3.y) > 1) continue;
    near.push([eye.position.distanceTo(V4.set(...at)), p.id]);
  }
  near.sort((a, b) => a[0] - b[0]);
  for (const [, id] of near.slice(0, NEAR_NAMES)) keep.add(id);
  return keep;
}
function setNames(n) {
  names = n; store.set("cc2-names", n);
  $("v3names").textContent = n === "all" ? L("Names: all") : L("Names: nearby");
  $("v3names").ariaPressed = n === "all";
}
$("v3names").onclick = () => setNames(names === "all" ? "auto" : "all");
setNames(names);
function wallName(t, w, height) {
  const tree = t.decor?.some(d => d.kind === "christmasTree" && d.x > w.x0 && d.x < w.x1 && d.y > w.y0 && d.y < w.y1);
  // Name the edge of the courtyard, not the tree in the middle.
  const z = tree ? w.y1 - 4 : (w.y0 + w.y1) / 2;
  // In a street grid, a name floating above the rooftop lands on the street
  // behind the building when tilted. Pin it to the block itself instead.
  const block = !tree && t.ground === "city" && height > 0;
  const x = (w.x0 + w.x1) / 2;
  const el = tag(x, block ? height * 0.28 : height, z, w.name.toUpperCase(),
    block ? "wall city" : t.ground === "beach" ? "wall sand" : "wall");
  if (block && el) {
    const dx = (w.x1 - w.x0) * 0.26;
    // If the paused arrow's reserved box clips the name's padding,
    // try the near and far halves of this block before hiding it.
    const dz = (w.y1 - w.y0) * 0.18, outer = (w.x1 - w.x0) * 0.36;
    el._tag.anchors = [
      onView(x, z, height * 0.83), onView(x - dx, z, height * 0.35), onView(x + dx, z, height * 0.35),
      onView(x, z + dz, height * 0.28), onView(x, z - dz, height * 0.28),
      onView(x - outer, z, height * 0.35), onView(x + outer, z, height * 0.35),
    ];
  }
}

const panels = ["side", "bside", "pcard", "cam", "useKey", "keys", "v3bar", "result", "look", "top", "facts", "tools", "launch", "hud", "stop", "views", "controlsHelp", "lastUse"].map($);
// Cache the last measured size per pool slot. Dynamic text, e.g. queue lengths, cannot grow the cache.
let fontVersion = 0;
document.fonts.ready.then(() => fontVersion++);
function layoutSigns(arrows = [], markers = []) {
  if (!tagCount && !arrows.length) return;
  const origin = tagBox.getBoundingClientRect(), hud = [], tags = [];
  for (const panel of panels) {
    const r = panel.getBoundingClientRect();
    if (r.width && r.height) hud.push({ card: panel.id === "result", l: r.left - origin.left, t: r.top - origin.top, r: r.right - origin.left, b: r.bottom - origin.top });
  }
  for (let i = 0; i < tagCount; i++) {
    const el = tagPool[i];
    const key = fontVersion + "|" + hudRevision + "|" + el.className + "|" + (el.dataset.role || "") + "|" + (el.dataset.icon || "") + "|" + el.textContent;
    if (el._key !== key) { el._key = key; el._w = el.offsetWidth; el._h = el.offsetHeight; }
    tags.push(Object.assign(el._tag, { id: el.dataset.id, w: el._w, h: el._h }));
  }
  tags.push(...arrows);
  positionTags(tags, hud, view, markers);
  for (const t of tags) {
    const { box, leader } = t;
    let el = t.el;
    if (t.kind === "flow") {
      if (!box) continue;
      el = tag(...t.at, "", t.live ? "flow live" : "flow");
      if (!el) continue;
      const turn = t.angle.toFixed(3) + "rad";
      if (el._turn !== turn) { el._turn = turn; el.style.setProperty("--turn", turn); }
    }
    const visible = box ? "" : "hidden";
    if (el.style.visibility !== visible) el.style.visibility = visible;
    if (!box) continue;
    if (leader) {
      const { pin, length, angle, below } = leader;
      if (el._pin !== pin) { el._pin = pin; el.style.setProperty("--pin", pin + "px"); }
      if (el._pole !== length) { el._pole = length; el.style.setProperty("--pole", length + "px"); }
      if (el._angle !== angle) { el._angle = angle; el.style.setProperty("--lean", angle.toFixed(3) + "rad"); }
      if (el._below !== below) { el._below = below; el.style.setProperty("--end", below ? "0" : "100%"); }
    }
    const tf = "translate(" + box.l + "px," + box.t + "px)";
    if (el._tf !== tf) el.style.transform = el._tf = tf;
  }
}
// The labels of the evening; behind the result only the places and, for Path use, how often each busy path was walked.
function labels(extra, watching, fraction) {
  tagCount = 0;
  const evening = extra.mode === "evening", waits = [];
  if (evening && !watching && !held) {
    if (site.ferries.length) ferryLabels(site.ferries, ev.people, tag);
    // a queue that keeps people waiting a minute or more, and what a metering gate lets through and holds
    for (const [id, q] of ev.queues) {
      const open = !q.svc.time, wait = q.list.length / q.svc.servers * q.svc.time * CLOCK_SCALE / 60;
      const p = ev.places.get(id);
      const scanners = p.checkIn || p.approach;
      if (scanners ? q.list.length < 5 : open ? q.list.length < 30 : wait < 1) continue;
      const kind = (open ? q.list.length < 150 : wait < 3) ? "warn" : "bad";
      const text = scanners ? L(`${heads(q.list.length)} waiting · ${q.svc.servers} scanners`)
        : open ? L(`${heads(q.list.length)} waiting outside`, `${heads(q.list.length)} wachten buiten`) : L(`wait now ≈ ${Math.round(wait)} min`);
      waits.push([id, p, text, kind]);
    }
  }
  if (!watching && extra.mode !== "title") {
    for (const l of site.labels) {
      if (l.wall) wallName(terrain, l.wall, l.y + 2.5);
      else tag(l.x, l.y + 2.5, l.z, l.text, l.kind);
    }
    const named = namedPlaces(terrain.places, new Set(waits.map(w => w[0])));
    for (const p of terrain.places) if (!named || named.has(p.id)) sign(p);
  }
  if (extra.usage) for (const [x, y, h, n] of used.tags) tag(x, h, y, heads(n), "dark");
  if (evening && !watching) {
    for (const [id, p, text, kind] of waits) {
      // on top of the sign of its place; toilets the player built have none
      const at = site.signs.get(id);
      if (at) tag(at[0], at[1], at[2], text, kind, "", id); else tag(p.label[0], 0.5, p.label[1], text, kind);
    }
    for (const n of net.nodes.values()) {
      if (!n.dose) continue;
      const g = !held && ev.doses.get(n.id), wait = g ? g.list.length : 0;
      tag(n.x, 3.2 + groundAt(n.x, n.y), n.y, perHour(n.dose.rate) + (wait >= 5 ? " · " + heads(wait) + L(" waiting", " wachten") : ""), g && doseRows(g, wait).gap < DOSE_ROW ? "bad" : "dark");
    }
  }
  said.length = 0;
  happenings(extra, evening && !watching && !held, !watching && extra.busy, !watching && extra.wrong, fraction);
  if (evening && !held) bubbles();
  layoutSigns(watching ? [] : flowArrows(extra), watching ? [] : activeMarkers(extra));
  for (let i = tagCount; i < tagPool.length; i++) tagPool[i].hidden = true;
}

// What people say: a shout from someone caught in a crush, a line from the merry ones hanging about by a path, a cheer
// from a fan at a stage that plays. Others every 2.5 s, none over another or over a countdown. said: x, y and width of
// each on the screen.
const said = [];
const SHOUTS = L(["!", "hey!", "#@!", "ow!", "stop pushing!", "air!", "come on!"], ["!", "hé!", "#@!", "au!", "niet duwen!", "lucht!", "kom op!"]), CHEERS = L(["hic!", "cheers!", "♪ ♫", "lalala", "where is everyone?", "one more!"], ["hik!", "proost!", "♪ ♫", "lalala", "waar is iedereen?", "nog eentje!"]);
const FANS = L(["♪ ♫", "yesss", "what a song", "sing along", "♥", "this is why I came"], ["♪ ♫", "jaaa", "wat een nummer", "zing mee", "♥", "hier kwam ik voor"]);
const OUTING_LINES = {
  merry: CHEERS,
  directions: L(["Which way?", "Let me check the map", "Is this our turn?"]),
  explore: L(["Look over there!", "Great view!", "Just one photo"]),
  friends: L(["Wait up!", "Over here!", "Right behind you"]),
  late: L(["We're late!", "Hurry!", "Nearly there!"]),
  snack: L(["Back in a minute", "Hungry?", "Time for a break"]),
};
function bubbles() {
  const slice = Math.floor(performance.now() / 2500), shows = activeShows(), far = cam.dist > 250, fans = [];
  const playing = new Set(site.stages.filter(s => !s.look.fixed && hasShow(s.p, shows)).map(s => s.p.id));
  for (const p of ev.places.values()) if (p.look === "screen" && playing.has(screenStage(terrain, p)?.id)) playing.add(p.id);
  for (let i = slice % 37; playing.size && i < ev.standing.length && fans.length < (far ? 2 : 4); i += 37) if (playing.has(ev.standing[i].at)) fans.push(ev.standing[i]);
  const say = (p, text, ink) => {
    const h = elevation(p) + 2.4;
    P3.set(p.x, h, p.y).project(eye);
    const x = (P3.x + 1) / 2 * view.w, y = (1 - P3.y) / 2 * view.h, w = text.length * 7 + 12;
    if (P3.z > 1 || said.some(([sx, sy, sw]) => Math.abs(sx - x) < (w + sw) / 2 + 4 && Math.abs(sy - y) < 24)) return 0;
    said.push([x, y, w]);
    tag(p.x, h, p.y, text, "say", ink);
    return 1;
  };
  let shouts = 0, chats = 0;
  for (const p of upset) {
    const pick = (p.c * 97 + slice * .618) % 1;
    if (pick <= .1 && shouts < 7) shouts += say(p, SHOUTS[Math.floor(pick * 10 * SHOUTS.length)], "#b3261e");
  }
  for (const p of ev.extras) {
    if (chats >= (far ? 1 : 3)) break;
    if (!p.outing || p.state !== "walk" || p.rho >= 2) continue;
    const paused = p.hang > ev.t;
    const chatting = p.outing === "late" || (p.outing === "snack" && p.dest !== p.home) || p.waitingForFriend;
    if (!paused && (far || !chatting)) continue;
    if ((p.c * 31 + slice * .382) % 1 >= (paused ? .5 : .035)) continue;
    const lines = OUTING_LINES[p.outing];
    chats += say(p, lines[Math.floor(p.c * 53 + slice / 2) % lines.length], "#6b4fb3");
  }
  fans.forEach((p, k) => say(p, FANS[(slice + k * 2) % FANS.length], "#b0306a"));
}

// ---------- over the evening and its result: walking lines, the darkened view, where it went wrong, path use ----------
const overlays = new THREE.Group();   // shown with the evening, not while building
scene.add(overlays);
const aid = createAid(dynamic, overlays, look, near, {
  open: (x, y) => !inBuilding(terrain, x, y, 0.1) && (!inWater(terrain, x, y, 0) || groundAt(x, y) > 0.05),
  propsNear: (x, y) => props.filter(m => Math.hypot(m[0] - x, m[1] - y) < 4 + Math.hypot(m[4], m[5])),
  heightAt: (x, y, deck = true) => { const h = groundAt(x, y, deck ? bridges : FLAT); return deck && h ? h + 0.05 : h; },
});
// A layer over the whole view in one colour, with a clear patch round a spot when it has one (spot: x, y in device
// pixels from the bottom left, and a radius; none when the radius is below 0).
function screenLayer(color, alpha, order) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uAlpha: { value: alpha }, uSpot: { value: new THREE.Vector3(0, 0, -1) } },
    vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `uniform vec3 uColor; uniform float uAlpha; uniform vec3 uSpot;
void main() {
  float clear = uSpot.z > 0.0 ? smoothstep(uSpot.z * 0.7, uSpot.z * 1.5, distance(gl_FragCoord.xy, uSpot.xy)) : 1.0;
  gl_FragColor = vec4(uColor, uAlpha * clear);
  #include <colorspace_fragment>
}`,
    transparent: true, depthTest: false, depthWrite: false,
  }));
  m.frustumCulled = false; m.renderOrder = order; m.visible = false; overlays.add(m);
  return m;
}
// Where a point of the site is in the view: x, y in CSS pixels from the top left, and whether it is in front.
function onView(x, y, h = groundAt(x, y)) {
  P3.set(x, h, y).project(eye);
  return { x: (P3.x + 1) / 2 * view.w, y: (1 - P3.y) / 2 * view.h, front: P3.z <= 1 };
}

// The darkened view behind the result ticket; looking at a spot leaves a clear patch round it.
const shade = screenLayer("rgb(20,30,20)", 0.35, 5);
function shadeOver(on, spot) {
  shade.visible = on;
  if (!on) return;
  const u = shade.material.uniforms.uSpot.value, ratio = renderer.getPixelRatio();
  if (!spot) { u.z = -1; return; }
  const c = onView(spot.x, spot.y), e = onView(spot.x + 7, spot.y);
  u.set(c.x * ratio, (view.h - c.y) * ratio, Math.max(60, Math.hypot(e.x - c.x, e.y - c.y)) * ratio);
}

// Walking lines (L). A history belongs to one run, so a seek to the same
// time in a different run still invalidates the geometry.
const dimmer = screenLayer("rgb(10,16,14)", 0, 8);
// Hundreds of walkers can cover a single pixel. Blend only the first visible
// trace per sample; a lower alpha alone would still paint the pavement solid.
// Per sample: 0 = free, 1 = trace, 2 = visitor. Reference 1 passes only
// against zero. figures.js uses the traced samples behind city roofs to
// show hidden walkers. Each scene render starts with a clear stencil.
const trailLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({
  vertexColors: true, transparent: true, depthTest: false, depthWrite: false, fog: false,
  stencilWrite: true, stencilWriteMask: 3, stencilFuncMask: 3, stencilRef: 1,
  stencilFunc: THREE.GreaterStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
}));
trailLines.frustumCulled = false; trailLines.renderOrder = 9; overlays.add(trailLines);
const trailColors = new Map();
let trailRoom = 0, trailsAt = -1, lastHistory;
// The lines of one interval. Every interval comes from the worker as an object of its own (displayFrame in
// ui-playback.js) and does not change after that, so its lines are worked out once and copied for the 20 seconds it shows.
const trailParts = new WeakMap();
function trailPart(frame) {
  let part = trailParts.get(frame);
  if (part) return part;
  const { data, used } = frame, P = new Float32Array(used * 6), K = new Float32Array(used * 6), lift = bridges.length || site.pitches.length;
  for (let i = 0, o = 0; i < used * 5; i += 5, o += 6) {
    const x = data[i], y = data[i + 1], x2 = data[i + 2], y2 = data[i + 3], route = data[i + 4];
    if (!trailColors.has(route)) trailColors.set(route, new THREE.Color().setHSL(route * 67 % 360 / 360, 0.95, 0.56));
    const c = trailColors.get(route);
    P[o] = x; P[o + 1] = lift ? groundAt(x, y) + 0.3 : 0.3; P[o + 2] = y;
    P[o + 3] = x2; P[o + 4] = lift ? groundAt(x2, y2) + 0.3 : 0.3; P[o + 5] = y2;
    K[o] = K[o + 3] = c.r; K[o + 1] = K[o + 4] = c.g; K[o + 2] = K[o + 5] = c.b;
  }
  trailParts.set(frame, part = { P, K });
  return part;
}
function walkingLines(history, paused) {
  dimmer.visible = trailLines.visible = !!history;
  if (!history) { lastHistory = null; return; }
  // Pause can change on the same tick without any new positions.
  dimmer.material.uniforms.uAlpha.value = paused ? 0.38 : 0.10;
  // Sunset maps have dark roofs; in full daylight the same thin trace
  // needs more colour against pale concrete. Only high quality blends in linear light.
  const bright = (terrain.startHour ?? 12) < 18 || quality !== "high";
  trailLines.material.opacity = (paused ? 0.30 : 0.12) + (bright ? 0.14 : 0);
  if (history === lastHistory && trailsAt === history.tick) return;
  lastHistory = history; trailsAt = history.tick;
  if (history.count > trailRoom) {
    trailRoom = Math.ceil(Math.max(4096, history.count * 1.5));
    trailLines.geometry.dispose(); trailLines.geometry = new THREE.BufferGeometry();
    for (const name of ["position", "color"]) trailLines.geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(trailRoom * 6), 3).setUsage(THREE.DynamicDrawUsage));
  }
  const pos = trailLines.geometry.attributes.position, col = trailLines.geometry.attributes.color;
  let o = 0;
  for (const frame of recentTrails(history)) {
    if (!frame.used) continue;
    const part = trailPart(frame);
    pos.array.set(part.P, o); col.array.set(part.K, o); o += part.P.length;
  }
  trailLines.geometry.setDrawRange(0, o / 3);
  for (const a of [pos, col]) { a.addUpdateRange(0, o); a.needsUpdate = true; }
}

// Keep the event itself visible, not just its number. This covers pressure
// under a scanner queue too, even with no tracks or arrows on the screen.
function activeMarkers(extra) {
  const marked = [];
  function add(x, y, size, lift) {
    const h = groundAt(x, y) + lift;
    const footprint = markerFootprint(x, y, size, (a, b) => onView(a, b, h));
    if (footprint) marked.push(footprint);
  }
  if (extra.fail) {
    const f = extra.fail;
    add(f.x, f.y, OUTER * (1 + PULSE) * grow(f.x, f.y), 0.2);
    for (const o of f.others || []) add(o.x, o.y, RING * grow(o.x, o.y), 0.2);
  } else if (extra.spot) add(extra.spot.x, extra.spot.y, OUTER, 0.2);
  if (busyRing.visible && extra.busy) add(extra.busy.x, extra.busy.y, RING + 0.6, 0.15);
  if (wrongRing.visible) add(extra.wrong.x, extra.wrong.y, WRONG + 0.6, 0.2);
  for (const { base } of rings) if (base.visible) add(base.position.x, base.position.z, 3.3, 0.15);
  return marked;
}

// Reproject and space the arrows in screen pixels as the camera moves. Stagger
// opposite flows along a shared stretch, leaving the incident ring unobscured.
let arrowSource, arrowTick, arrowPicks;
function flowArrows(extra) {
  const frames = extra.motion || extra.trails?.frames;
  if (!frames) { arrowSource = null; return []; }
  const live = !extra.motion && !extra.paused;
  if (arrowSource !== frames || arrowTick !== extra.trails?.tick) {
    arrowSource = frames; arrowTick = extra.trails?.tick;
    arrowPicks = extra.motion || trailDirections(extra.trails, TRAIL_STEP);
  }
  const candidates = [];
  for (const { x, y, dx, dy } of arrowPicks) {
    const h = groundAt(x, y) + 0.3;
    const a = onView(x, y, h), b = onView(x + dx, y + dy, h);
    if (!a.front || !b.front || a.x < 12 || a.y < 12 || a.x > view.w - 12 || a.y > view.h - 12) continue;
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    // Reserve the paused arrow's footprint even for the smaller live glyph.
    // Pausing on this tick must not swap the winner of a tight space.
    candidates.push({ kind: "flow", live, w: 21, h: 21, x: a.x, y: a.y, angle, at: [x, h, y] });
  }
  return candidates;
}

// Where the evening went wrong, behind the result: a pulsing ring, and a smaller one on each other spot where people
// fainted. The rings grow with the distance, so they still show over the whole site.
const overlay = (geometry, color, opacity = 1) => {
  const m = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false }));
  m.renderOrder = 7; m.frustumCulled = false; return m;
};
const flat = g => g.rotateX(-Math.PI / 2);
const OUTER = 4.3, PULSE = 0.15;
const failure = new THREE.Group(), elsewhere = [], otherRing = flat(new THREE.RingGeometry(2.6, 3, 48));
failure.add(overlay(flat(new THREE.CircleGeometry(4, 48)), 0xc81e1e, 0.14), overlay(flat(new THREE.RingGeometry(3.55, 4, 64)), 0xc81e1e), overlay(flat(new THREE.RingGeometry(4.08, OUTER, 64)), 0xf6f0e4, 0.85));
overlays.add(failure);
// The busy spot of this moment: a thin ring over the ground and the crowd, as wide as a countdown ring.
const RING = 3, busyRing = new THREE.Group();
const busyDisk = overlay(flat(new THREE.CircleGeometry(RING, 48)), 0xf0b44c, 0.08);
const busyLine = new THREE.LineLoop(
  new THREE.BufferGeometry().setFromPoints(Array.from({ length: 64 }, (_, i) => new THREE.Vector3(Math.cos(i / 32 * Math.PI) * RING, 0, Math.sin(i / 32 * Math.PI) * RING))),
  new THREE.LineBasicMaterial({ color: 0xf0b44c, depthTest: false, depthWrite: false }));
busyLine.renderOrder = 7;
// A single antialiased pixel disappears against several overlapping bright tracks.
// Retain the normal thin line without tracks; with L use a keyed band at the same radius.
// A narrow, translucent key shows heads passing under the edge. Never
// change the countdown, the selected radius, or the normal (no L) ring.
const busyEdge = overlay(flat(new THREE.RingGeometry(RING - 0.44, RING + 0.44, 64)), 0x10191c, 0.64);
const busyBand = overlay(flat(new THREE.RingGeometry(RING - 0.23, RING + 0.23, 64)), 0xf0b44c, 0.88);
// Darken the rim over the ground and trails, but retain the translucent
// rim over every visible walker, including the city cutaway (stencil 2).
const busyInk = overlay(busyEdge.geometry, 0x091011, 0.9);
Object.assign(busyInk.material, {
  stencilWrite: true, stencilFuncMask: 3, stencilRef: 2, stencilFunc: THREE.NotEqualStencilFunc,
});
busyEdge.renderOrder = 10; busyInk.renderOrder = 10.1; busyBand.renderOrder = 11;
busyRing.add(busyDisk, busyLine, busyEdge, busyInk, busyBand);
overlays.add(busyRing);
// Where the last attempt went wrong around this moment: dashes in the ghost's blue on a dark band, over the crowd and
// the walking lines. A little wider than the other two rings, so both show where they stand at the same spot.
const WRONG = 3.7, wrongRing = new THREE.Group(), dashes = new THREE.RingGeometry(WRONG - 0.26, WRONG + 0.26, 84);
dashes.setIndex([...dashes.index.array].filter((_, i) => Math.floor(i / 6) % 7 < 4));   // of every seven pieces (two triangles each) four
wrongRing.add(overlay(flat(new THREE.RingGeometry(WRONG - 0.45, WRONG + 0.45, 84)), 0x10191c, 0.8), overlay(flat(dashes), 0xa9d3ec));
wrongRing.children.forEach((m, i) => { m.renderOrder = 11.1 + i / 10; });
overlays.add(wrongRing);
const grow = (x, y) => Math.max(1, eye.position.distanceTo(V.set(x, 0, y)) / 110);
function failMark(f) {
  failure.visible = !!f;
  elsewhere.forEach(m => { m.visible = false; });
  if (!f) return;
  failure.position.set(f.x, groundAt(f.x, f.y) + 0.2, f.y);
  failure.scale.setScalar(grow(f.x, f.y) * (1 + PULSE * Math.sin(performance.now() / 200)));
  f.others?.forEach((o, i) => {
    if (!elsewhere[i]) { elsewhere[i] = overlay(otherRing, 0xc81e1e); overlays.add(elsewhere[i]); }
    elsewhere[i].visible = true; elsewhere[i].position.set(o.x, groundAt(o.x, o.y) + 0.2, o.y); elsewhere[i].scale.setScalar(grow(o.x, o.y));
  });
}

// Path use: every path as a line as wide as it was walked, with a pale edge, the count on the busier ones (none within
// 12 m of another), and the paths hardly anyone chose covered in grass colour (unusedEdges in crowd.js).
const used = { ev: null, tags: [] };
const usage = overlay(new THREE.BufferGeometry(), 0xffffff), unused = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x6c8149, transparent: true, opacity: 0.75, depthWrite: false }));
usage.material.vertexColors = true; usage.material.side = unused.material.side = THREE.DoubleSide; usage.renderOrder = 6; unused.renderOrder = 1; unused.frustumCulled = false;
overlays.add(usage, unused);
const PALE = new THREE.Color(0xf6f0e4), CORAL = new THREE.Color(0xff5a3c), GREY = new THREE.Color(0x9aa08f);
// a band along a path, w wide and h over its surface, following the deck of a bridge
function band(pos, col, e, w, h, color) {
  const [a, b] = edgeEnds(net, e), l = dist(a.x, a.y, b.x, b.y), nx = -(b.y - a.y) / l * w / 2, ny = (b.x - a.x) / l * w / 2;
  const deck = isBridge(e.kind) && crossingSpan(net, e), n = deck ? Math.ceil(l) : 1;
  const height = t => h + (deck ? deckHeight((t * l - deck.a.inset) / deck.l, deck.l, e.kind === "stairs") : 0);
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n, h0 = height(t0), h1 = height(t1);
    const x0 = a.x + (b.x - a.x) * t0, y0 = a.y + (b.y - a.y) * t0, x1 = a.x + (b.x - a.x) * t1, y1 = a.y + (b.y - a.y) * t1;
    pos.push(x0 - nx, h0, y0 - ny, x0 + nx, h0, y0 + ny, x1 + nx, h1, y1 + ny, x0 - nx, h0, y0 - ny, x1 + nx, h1, y1 + ny, x1 - nx, h1, y1 - ny);
    if (col) for (let k = 0; k < 6; k++) col.push(color.r, color.g, color.b);
  }
}
function pathUse(source) {
  usage.visible = unused.visible = !!source;
  if (!source || used.ev === source) return;
  used.ev = source; used.tags = [];
  const use = e => source.edgeUse.get(e.id) || 0, edges = [...net.edges.values()].sort((a, b) => use(a) - use(b)), top = Math.max(1, ...edges.map(use));
  const pos = [], col = [], grass = [];
  for (const e of unusedEdges(net, source)) band(grass, null, e, KINDS[e.kind].w + 1, 0.1);
  for (const e of edges) {
    const w = 0.5 + 3.5 * use(e) / top, [a, b] = edgeEnds(net, e), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    band(pos, col, e, w + 0.8, 0.3, PALE); band(pos, col, e, w, 0.3, use(e) ? CORAL : GREY);
    if (use(e) >= top * 0.05 && !used.tags.some(([x, y]) => dist(x, y, mx, my) < 12)) used.tags.push([mx, my, groundAt(mx, my) + 0.6, use(e)]);
  }
  for (const [mesh, p, c] of [[usage, pos, col], [unused, grass, null]]) {
    mesh.geometry.dispose(); mesh.geometry = new THREE.BufferGeometry();
    mesh.geometry.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    if (c) mesh.geometry.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
  }
}

// A stage's screen during its show: bars that dance to the beat in the show's colour and a sweep of light across it,
// so the show lives from afar too. The stage model's screen is 9 by 4.6 m, from 4 m up.
const screenTime = { value: 0 };
let nightfall = 0;   // how dark it is, 0 to 1
let clock = null;   // seconds, for what moves by itself; null: the time of the page. A clip brings its own (shoot).
function liveScreen(material) {
  const show = { value: 0 };
  material.onBeforeCompile = sh => {
    sh.uniforms.uTime = screenTime; sh.uniforms.uShow = show;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vScreen;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvScreen = vec2((position.x + 4.5) / 9.0, (position.y - 4.0) / 4.6);");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uTime, uShow;\nvarying vec2 vScreen;").replace("#include <color_fragment>", `#include <color_fragment>
{
  // slow clouds of light in the show's colour and its neighbours, with bright streaks through them, on a grid of LEDs
  vec2 p = (vScreen - 0.5) * vec2(1.95, 1.0); float beat = pow(1.0 - fract(uTime * 124.0 / 60.0), 3.0);
  vec2 q = p * 2.2 + vec2(uTime * 0.13, 0.0); q += 0.7 * vec2(sin(q.y * 2.1 + uTime * 0.7), cos(q.x * 1.7 - uTime * 0.5)); q += 0.35 * vec2(sin(q.y * 4.3 - uTime), cos(q.x * 3.9 + uTime * 0.8));
  float cloud = 0.5 + 0.5 * sin(q.x * 1.6 + q.y * 2.3), streak = pow(0.5 + 0.5 * sin(q.x * 3.1 - q.y * 1.4 + uTime * 0.4), 9.0);
  vec3 near_ = mix(diffuseColor.rgb, diffuseColor.gbr, 0.55);
  vec3 led = mix(diffuseColor.rgb * 0.16, near_, cloud * cloud) + (diffuseColor.rgb * 0.7 + 0.55) * streak * (0.8 + 0.6 * beat);
  led *= 0.72 + 0.28 * smoothstep(0.1, 0.3, fract(vScreen.x * 24.0)) * smoothstep(0.1, 0.3, fract(vScreen.y * 12.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, led * 1.25, uShow);
}`);
  };
  return show;
}

// Five simulation minutes advance the event clock by one hour.
function light(minute, shows) {
  const r = terrain.rain, rain = r && minute >= r.t0 && minute < r.t1;
  // the ground gets wet within a minute of the shower and dries in six after it
  const damp = !r || minute < r.t0 ? 0 : Math.min(1, (Math.min(minute, r.t1) - r.t0) / 0.8) * Math.max(0, 1 - Math.max(0, minute - r.t1) / 6);
  const start = terrain.startHour ?? 12, hour = start + minute / 5;
  const phase = start < 18 ? Math.min(0.17, Math.abs(hour - 12.5) * 0.026) : 0.18 + minute * 0.023;
  look.setTime(phase, rain ? 1 : terrain.scenery?.cloud || 0, damp, hour);
  const dark = nightfall = Math.min(1, Math.max(0, (phase - 0.2) / 0.22));
  screenTime.value = peopleMaps.uClock.value = clock ?? performance.now() / 1000;
  for (const s of site.screens) {
    const on = s.shows && hasShow(s.shows, shows) ? 1 : 0, { material, show } = screenPicture(s.color, screenTime.value);
    s.wall.on = show.value = on;
    material.color.setScalar(on ? 1.15 * (0.5 + 0.5 * dark) + 0.25 * (1 - dark) : 0.75);
  }
  for (const s of site.stages) {
    const on = hasShow(s.p, shows);
    s.look.on = on ? 1 : 0;
    if (s.live) s.live.value = on ? 1 : 0;
    s.screen.material.color.copy(s.color).multiplyScalar(on ? 0.6 + dark * 0.9 : 0.12);
    for (const e of s.extras) e.material.color.copy(e.color).multiplyScalar(on ? e.power * (0.45 + 0.55 * dark) : e.idle);
  }
  return rain;
}

// The same particles draw long rain streaks or drifting flecks of snow in the winter town.
const DROPS = 2500, dropPos = new Float32Array(DROPS * 6), drops = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xd7e8f5, transparent: true, opacity: 0.5 }));
drops.geometry.setAttribute("position", new THREE.BufferAttribute(dropPos, 3)); drops.frustumCulled = false; scene.add(drops);
for (let i = 0; i < DROPS; i++) dropPos[i * 6 + 1] = -1;
function precipitation(rain, dt) {
  const snow = terrain.winter && !rain;
  drops.visible = !!(rain || snow);
  if (!drops.visible) return;
  drops.material.opacity = snow ? 0.8 : 0.5;
  const r = Math.max(30, Math.min(120, cam.dist)), cx = cam.target.x, cz = cam.target.z;
  for (let i = 0; i < DROPS; i++) {
    const o = i * 6;
    let y = dropPos[o + 1] - dt * (snow ? 1.4 + (i % 7) * 0.18 : 18);
    if (snow) dropPos[o] += dt * (0.6 + Math.sin(y * 0.8 + i));
    if (y < 0 || Math.abs(dropPos[o] - cx) > r || Math.abs(dropPos[o + 2] - cz) > r) {
      y = dropPos[o + 1] < 0 ? Math.random() * 40 : 10 + Math.random() * 30;
      dropPos[o] = cx + (Math.random() * 2 - 1) * r; dropPos[o + 2] = cz + (Math.random() * 2 - 1) * r;
    }
    dropPos[o + 1] = y; dropPos[o + 3] = dropPos[o] - (snow ? 0.06 : 0.15); dropPos[o + 4] = y + (snow ? 0.16 : 0.9); dropPos[o + 5] = dropPos[o + 2];
  }
  drops.geometry.attributes.position.needsUpdate = true;
}

// ---------- the camera: round a point (orbit), after a visitor (follow), or the whole site (overview) ----------
// touched counts what the player does with the camera, so the pilot (runPilot in ui-evening.js) leaves it alone after that
// close: on its way to the visitor it just began to follow, until the player zooms or tilts
const cam = { target: new THREE.Vector3(), dist: 300, yaw: Math.PI / 2, pitch: 0.9, follow: null, close: false, touched: 0, fly: null };
function overview() {
  cam.follow = cam.fly = null;
  cam.target.set(W / 2, 0, H / 2 + 4); cam.dist = Math.max(W, H * 1.8) * 0.8; cam.yaw = Math.PI / 2; cam.pitch = 0.85;
  showMode();
}
// Behind the title the camera looks north at the backdrop's spot from above the land south of it, so the life stands
// right of the menu and calm land lies under it (BACKDROPS in ui-menu.js).
function aimBackdrop([x, y]) {
  cam.follow = null; cam.target.set(x, 0, y); cam.dist = 105; cam.yaw = Math.PI / 2; cam.pitch = 0.7;
}
function orbitPlace() {
  // never below the heads of the crowd: tilt up where the eye would come lower
  // and when even looking straight down is not enough, as close above a stand, lift the eye
  const lowest = groundAt(cam.target.x, cam.target.z) + BODY_TOP;
  let floor = lowest;
  for (let k = 0; k < 2; k++) {
    const cp = Math.cos(cam.pitch);
    camera.position.set(cam.target.x + Math.cos(cam.yaw) * cp * cam.dist, cam.target.y + Math.sin(cam.pitch) * cam.dist, cam.target.z + Math.sin(cam.yaw) * cp * cam.dist);
    floor = Math.max(lowest, groundAt(camera.position.x, camera.position.z) + BODY_TOP);
    if (camera.position.y >= floor - 0.001) break;
    cam.pitch = Math.min(1.53, Math.asin(Math.min(1, (floor - cam.target.y) / cam.dist)));
  }
  camera.position.y = Math.max(camera.position.y, floor);
  camera.lookAt(cam.target);
  // a near plane as far out as the camera's height allows keeps the flat layers of the ground apart
  camera.near = Math.min(8, Math.max(0.2, (camera.position.y - BODY_TOP) * 0.2)); camera.updateProjectionMatrix();
}
function follow(p) {
  if (readingPath()) inspectEvening(false);
  setCrowdCamera(false); pilotHome = cam.fly = null;
  cam.follow = p; cam.close = true;
  showMode();
}
// someone near where the camera looks (V), or under the pointer
function nearest(x, z, range) {
  if ($("v3follow").disabled || held) return null;
  let best = null, least = range;
  for (const list of [ev.people, ev.standing]) for (const p of list) {
    if (p === cam.follow || p.level === 2) continue;
    const d = dist(p.x, p.y, x, z);
    if (d < least) { least = d; best = p; }
  }
  return best;
}
function followNext() {
  const at = pointAt(view.w / 2, view.h / 2), p = at && nearest(at.x, at.z, Infinity);
  if (p) follow(p);
}
const marker = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.6, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffe066, depthWrite: false }));
marker.visible = false; marker.renderOrder = 4; scene.add(marker);
const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), ray = new THREE.Raycaster(), NDC = new THREE.Vector2();
function pointAt(sx, sy) {
  ray.setFromCamera(NDC.set(sx / view.w * 2 - 1, -(sy / view.h) * 2 + 1), eye);
  return ray.ray.intersectPlane(ground, new THREE.Vector3());
}
// The free camera, behind the title and the ticket, moves by the rules of the map camera (moveView in camera.js).
// Its yaw counts the other way round.
const free = {
  pan(dx, dy) {
    freeHand();
    const m = cam.dist * 2 * Math.tan(camera.fov * Math.PI / 360) / view.h, c = Math.cos(cam.yaw), s = Math.sin(cam.yaw);
    cam.target.x -= (dx * s + dy * c) * m; cam.target.z += (dx * c - dy * s) * m;
  },
  drag(x0, y0, x1, y1) {
    freeHand(); orbitPlace(); camera.updateMatrixWorld();
    const r = host.getBoundingClientRect(), a = pointAt(x0 - r.left, y0 - r.top), b = pointAt(x1 - r.left, y1 - r.top);
    if (a && b && Math.max(a.distanceTo(camera.position), b.distanceTo(camera.position)) < 1500) { cam.target.x += a.x - b.x; cam.target.z += a.z - b.z; }
  },
  turn(yaw, tilt) { cam.touched++; cam.yaw -= yaw; cam.pitch = Math.max(0.05, Math.min(1.53, cam.pitch + tilt)); },
  zoom(factor, sx, sy) {
    cam.touched++;
    const r = host.getBoundingClientRect(), at = pointAt(sx - r.left, sy - r.top), before = cam.dist;
    if (at && !cam.follow && at.distanceTo(camera.position) < 1500) cam.target.lerp(at, 1 - 1 / factor);
    cam.dist = Math.max(3, Math.min(900, cam.dist / factor));
    return cam.dist !== before;
  },
};
function freeHand() {
  cam.touched++;
  if (cam.follow) { cam.follow = null; showMode(); }
}
function moveCamera(dt) {
  // on the way to a spot the player asked for (fly in the api), until the player takes the camera again
  if (cam.fly && cam.fly.touched !== cam.touched) cam.fly = null;
  if (cam.fly) {
    const { x, z, far } = cam.fly, k = Math.min(1, dt * 4);
    cam.target.x += (x - cam.target.x) * k; cam.target.z += (z - cam.target.z) * k; cam.dist += (far - cam.dist) * k;
    if (Math.abs(far - cam.dist) < 0.5 && dist(x, z, cam.target.x, cam.target.z) < 0.2) cam.fly = null;
  }
  if (cam.follow && !ev.people.includes(cam.follow) && !ev.standing.includes(cam.follow)) { cam.follow = null; showMode(); }
  marker.visible = !!cam.follow;
  if (cam.follow) {
    const p = cam.follow, h = p.level === 2 ? 0 : elevation(p);
    cam.target.lerp(V.set(p.x, h + 1.1, p.y), Math.min(1, dt * 6));
    if (cam.close) {
      const k = Math.min(1, dt * 6), near = Math.min(cam.dist, 14), low = Math.min(cam.pitch, 0.45);
      cam.dist += (near - cam.dist) * k; cam.pitch += (low - cam.pitch) * k;
      if (cam.dist - near < 0.2 && cam.pitch - low < 0.01) cam.close = false;
    }
    marker.position.set(p.x, h + 0.08, p.y);
  } else cam.target.y = groundAt(cam.target.x, cam.target.z);   // on the stands or a bridge, not under them
  cam.target.x = Math.max(-150, Math.min(W + 150, cam.target.x)); cam.target.z = Math.max(-150, Math.min(H + 150, cam.target.z));
  orbitPlace();
}

let drag = null;
canvas.addEventListener("contextmenu", e => e.preventDefault());
// While building the pointer is ui-build.js's and builder.js's: they read the site through the camera of camera.js.
// Otherwise there is no tool in hand, so the left button moves the map as the right one does (cameraDrag in ui-build.js).
canvas.addEventListener("pointerdown", e => {
  if (above) return;
  cam.touched++;
  drag = { button: e.button, sx: e.clientX, sy: e.clientY, moved: false };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", e => { if (drag && !above) cameraDrag(drag, e); });
canvas.addEventListener("pointerup", e => {
  // a click without dragging follows whoever is under the pointer
  if (drag && !above && !drag.moved && drag.button === 0 && !pickEveningPath(e)) {
    const at = pointAt(e.offsetX, e.offsetY), p = at && nearest(at.x, at.z, byFinger() ? Math.max(2.5, 24 * at.distanceTo(eye.position) / view.h) : 2.5);
    if (p) follow(p);
  }
  drag = null;
});
canvas.addEventListener("pointercancel", () => { drag = null; });
addEventListener("blur", () => { drag = null; });
addEventListener("keydown", e => {
  if (above || e.ctrlKey || e.metaKey || e.target.matches("input, select")) return;
  const k = e.key.toLowerCase();
  if (k === "v" || k === "o") cam.touched++;
  if (k === "v") followNext();
  else if (k === "o" && game.mode !== "evening") overview();
});

// ---------- the controls over the 3D view ----------
const FOLLOW_LABELS = {
  regular: L("Regular pace"),
  friends: L("With a friend"),
  relaxed: L("Taking it easy"),
  hurried: L("In a hurry"),
  unfamiliar: L("New here"),
};
const showMode = () => {
  $("v3orbit").ariaPressed = !cam.follow; $("v3follow").ariaPressed = !!cam.follow;
};
$("v3orbit").onclick = () => { takeCamera(); cam.touched++; cam.follow = null; showMode(); };
$("v3follow").onclick = () => { cam.touched++; followNext(); };
$("v3home").onclick = () => { cam.touched++; overview(); };
// Quality: high draws at the screen's full resolution with sharp shadows that the nearest figures cast too, bloom and
// more stage beams (look.js); medium is for a weaker computer: one pixel per CSS pixel, a smaller shadow map, no figure
// shadows, no bloom and no real models near the camera (near.js); low is for a laptop without a video card of its own:
// a plainer ground and lamp light (look.js), and never more than PLAIN_PIXELS, which the browser spreads over the view.
// The labels and the panels are not part of this picture and stay sharp.
const PLAIN_PIXELS = 1.05e6;
const QUALITY = {
  high: { ratio: () => Math.min(devicePixelRatio, 1.5), figureShadows: true },
  medium: { ratio: () => 1, figureShadows: false },
  low: { ratio: (w, h) => Math.min(devicePixelRatio, Math.sqrt(PLAIN_PIXELS / (w * h))), figureShadows: false },
};
const QUALITY_NAMES = { high: L("high"), medium: L("medium"), low: L("low") };
function setQuality(q) {
  quality = q; watch.reset();
  resize(true);
  look.setQuality(q);
  figures.setShadows(QUALITY[q].figureShadows);
  $("v3quality").textContent = L("Quality: ") + (choice === "auto" ? L("auto") + " (" + QUALITY_NAMES[q] + ")" : QUALITY_NAMES[q]);
}
// auto, high, medium, low and round again; the choice is kept
$("v3quality").onclick = () => {
  const order = ["auto", ...Object.keys(QUALITY)];
  choice = order[(order.indexOf(choice) + 1) % order.length]; store.set("cc2-3d-quality", choice);
  setQuality(choice === "auto" ? fitting(renderer) : choice);
};
// On auto, to another quality. Its shaders are made first, while this one goes on.
let stepping = false;
async function step(q) {
  const from = quality;
  if (choice !== "auto" || q === from || stepping) return;
  stepping = true;
  await look.compile(q);
  stepping = false;
  if (choice === "auto" && quality === from) { setQuality(q); topKey = ""; }
}
// a step lower when the picture falters
const watch = createWatch(() => step({ high: "medium" }[quality] || "low"));
// The first guess can be too low: a page that has just opened keeps the video card busy. So once more, a little later.
function guessAgain() {
  if (choice !== "auto" || quality === "high") return;
  const q = fitting(renderer), order = Object.keys(QUALITY);
  if (order.indexOf(q) < order.indexOf(quality)) step(q);
}

const view = { w: 1, h: 1 };
function resize(force) {
  const w = host.clientWidth, h = host.clientHeight;
  if (!force && w === view.w && h === view.h) return;
  view.w = w; view.h = h;
  renderer.setPixelRatio(QUALITY[quality].ratio(Math.max(1, w), Math.max(1, h))); renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
}

// ---------- the site while building ----------
// The camera while building is view in camera.js: straight down and unturned an orthographic camera on its scale and
// offset (overhead), else a perspective camera at its eye (aside). Either way a point of the site lands on the page
// pixel toS gives, so the pointer reads the site with toW and what the tools show is drawn over it in page pixels
// (marks.js).
const overhead = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 100);
overhead.up.set(0, 0, -1); overhead.layers.enable(BUILD_ONLY); overhead.layers.enable(TOP_ONLY);
const aside = new THREE.PerspectiveCamera();
aside.layers.enable(BUILD_ONLY);
const M4b = new THREE.Matrix4(), RX = new THREE.Vector3(), UY = new THREE.Vector3(), BZ = new THREE.Vector3();
let topKey = "", labelFlow, labelPhase, labelUsage;
fetchRest(() => { topKey = ""; look.redrawShadow(); });   // a picture came in: draw the map again, and what it casts
// The ground is built once per terrain, the network again after every change to it. own is the player's network as it
// stands on the ground, attempt that of the earlier attempt asked for last, laid the one of the two in view.
let base = null, own = null, attempt = null, laid = null, netKey = "", grounds = 0;   // grounds: how many were built
function raise(n) {
  const network = buildNetwork(terrain, n, base, renderer);
  scene.add(network.root); look.adopt(network.root);
  return { net: n, network, bridges: network.bridges, site: { ...base, ferries: network.ferries, doors: network.doors, screens: network.screens, labels: [...base.labels, ...network.labels] } };
}
function raze(d) { if (d?.network) { scene.remove(d.network.root); dispose(d.network); } }
function lay(d) {
  if (d === laid) return;
  if (laid) laid.network.root.visible = false;
  laid = d; d.network.root.visible = true;
  ({ net, site, bridges } = d);
  look.setLights([...base.lights, ...d.network.lights]); look.setGround([...base.marks, ...d.network.marks]);
  props = [...base.marks, ...d.network.marks].filter(m => m[7] && !m[8] && !m[9] && !m[10]);
  look.setScreens(d.network.screens).forEach((wall, i) => { d.network.screens[i].wall = wall; });
  near.plant(base.root, d.network.root);
}
// The design of an earlier attempt at this site; one that no longer loads gives this evening's. Its paths are built when
// it first takes the map (raise), and kept until another attempt is asked for or another site opens.
function attemptOf(rec) {
  if (rec.net === netKey) return own;
  if (attempt?.key !== rec.net) {
    raze(attempt);
    const n = loadNetwork(terrain, rec.net) || own.net;
    attempt = { key: rec.net, net: n, bridges: [...n.edges.values()].filter(e => isBridge(e.kind)).map(e => ({ ...crossingSpan(n, e), w: KINDS[e.kind].w, stairs: e.kind === "stairs" })) };
  }
  return attempt;
}
function attemptSite(rec) {
  const d = attemptOf(rec);
  return d.network ? d : Object.assign(d, raise(d.net));
}
// Far woods are batched by species across hundreds of metres. The four batches
// have no shadows or per-instance colours. Keep their original transforms so a
// turn or a zoom can bring every crown back, in exactly the same drawing order.
function visibleWoods(root) {
  const woods = [];
  for (const mesh of root.children) {
    if (!mesh.isInstancedMesh || mesh.material !== M.leaves || mesh.castShadow || mesh.instanceColor) continue;
    const g = mesh.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const trees = Array.from({ length: mesh.count }, (_, i) => {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(i, matrix);
      const bounds = g.boundingSphere.clone().applyMatrix4(matrix);
      bounds.radius += 1; // leave room for the breeze, at most 3% of a 15 m crown
      return { matrix, bounds };
    });
    woods.push({ mesh, trees });
  }
  const frustum = new THREE.Frustum(), last = new THREE.Matrix4(), current = new THREE.Matrix4();
  return (_renderer, _scene, eye) => {
    if (!woods.length || last.equals(current.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse))) return;
    frustum.setFromProjectionMatrix(last.copy(current));
    for (const { mesh, trees } of woods) {
      mesh.count = 0;
      for (const tree of trees) if (frustum.intersectsSphere(tree.bounds)) mesh.setMatrixAt(mesh.count++, tree.matrix);
      mesh.instanceMatrix.needsUpdate = mesh.count > 0;
    }
  };
}

function useSite(t, n) {
  const key = saveNetwork(n);
  if (t === terrain && key === netKey) return;
  if (t !== terrain) {
    if (base) { scene.remove(base.root); dispose(base); }
    raze(attempt); attempt = null;
    terrain = t; grounds++; base = buildGround(t, renderer); scene.add(base.root);
    scene.onBeforeRender = visibleWoods(base.root);
    look.setSite(W, H, t.scenery); look.setWater(base.water);
    for (const s of base.stages) {
      const fixed = !!s.p.look || t.id === "protest" || t.id === "stadsloop";
      if (fixed) s.show.color = 0xffc478;
      else s.live = liveScreen(s.screen.material);
      s.look = look.addStage(s.show);
      s.look.fixed = fixed;
    }
    for (const [material, kind] of surfaces(renderer)) look.surface(material, kind);
    look.adopt(scene);
  }
  raze(own); netKey = key; own = raise(n); lay(own); siteKey++;
}
// An earlier attempt may have had a place somewhere else. Then its own ground takes the map while it is held, and home
// keeps this evening's to come back to.
let home = null;
function visit(rec) {
  const n = attemptOf(rec).net, t = placedTerrain(terrain, n.spots), back = home || { t: terrain, n: own.net };
  if (t !== terrain) { useSite(t, n); home = back; }
}
function goHome() {
  if (!home) return;
  const { t, n } = home;
  home = null; useSite(t, n);
}
// Something was built before its model was in (kit.js): build the site again, now that it is.
kitComplete.then(lacking => {
  if (!lacking || !own) return;
  goHome();
  const t = terrain, n = own.net;
  terrain = null; useSite(t, n); topKey = "";
});
let netSeen = null, genSeen = -1, eveningKey = -1, pilotHome = null;

// What the tools show on the ground while building (markBands in marks.js): bands along lines, each set in its own
// colour, a little over the ground and the decks, so what stands in front of them hides them. They are drawn with
// their depth and only where nothing nearer is yet, so where bands overlap their colour shows once.
const groundMarks = new THREE.Group(), markColors = new Map();
groundMarks.visible = false; scene.add(groundMarks);
let marksKey = "[]", marksGen = 0;
function setGroundMarks(bands) {
  const key = JSON.stringify(bands);
  if (key === marksKey) return;
  marksKey = key; marksGen++;
  for (const m of groundMarks.children) m.geometry.dispose();
  groundMarks.clear();
  for (const [lines, w, fill] of bands) {
    if (!markColors.has(fill)) {
      const [r, g, b, a = 1] = fill.match(/[\d.]+/g).map(Number);
      markColors.set(fill, new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace), transparent: true, opacity: a, depthFunc: THREE.LessDepth, side: THREE.DoubleSide, fog: false }));
    }
    const pos = [], h = w / 2, up = (x, z) => groundAt(x, z) + 0.12;
    const tri = (ax, az, bx, bz, cx, cz) => pos.push(ax, up(ax, az), az, bx, up(bx, bz), bz, cx, up(cx, cz), cz);
    for (const points of lines) {
      for (const [x, z] of points) for (let i = 0; i < 16; i++) {
        const a = i / 16 * 2 * Math.PI, b = (i + 1) / 16 * 2 * Math.PI;
        tri(x, z, x + Math.cos(b) * h, z + Math.sin(b) * h, x + Math.cos(a) * h, z + Math.sin(a) * h);
      }
      for (let i = 1; i < points.length; i++) {
        const [ax, az] = points[i - 1], [bx, bz] = points[i], l = Math.hypot(bx - ax, bz - az);
        if (l < 1e-6) continue;
        const nx = -(bz - az) / l * h, nz = (bx - ax) / l * h;
        tri(ax + nx, az + nz, bx - nx, bz - nz, bx + nx, bz + nz); tri(ax + nx, az + nz, ax - nx, az - nz, bx - nx, bz - nz);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    const m = new THREE.Mesh(g, markColors.get(fill));
    m.renderOrder = 2; m.frustumCulled = false;
    groundMarks.add(m);
  }
}
// above: the site while building; eye: the camera the view shows through now
let above = false, eye = camera;

// The labels while building, from the site as it is now (a name typed in the site builder shows at once): the names of
// places and buildings, WC and Tent on their blocks, and what each metering gate lets through.
function buildLabels(t, n) {
  tagCount = 0;
  if (t.id === "grachtengordel") tag(89, 0, 80, L("Damstraat"), "tag");
  if (t.id === "twee-kanten-op") tag(80, 0, 50, L("Dam"), "tag");
  if (t.id === "de-onderdoorgang") tag(161, 0, 45, L("Underpass"), "tag");
  if (t.id === "de-pendel") {
    for (const e of n.edges.values()) if (isBridge(e.kind)) {
      const [a, b] = edgeEnds(n, e), inbound = 2 - Math.sign(b.x - a.x) * (e.shift || 0) / STRIP;
      tag((a.x + b.x) / 2, 0, (a.y + b.y) / 2 - 9, e.divided ? L(`${inbound} to Festival · ${4 - inbound} to Ferry`) : e.kind === "widebridge" ? L("4 shared lanes") : L("2 shared lanes"), "tag");
    }
  }
  for (const w of t.walls || []) if (w.name) wallName(t, w, 0);
  // A WC or tent label is pinned to its building. Let a nearby gate use the other side of its pole.
  const facilities = [];
  const named = namedPlaces(t.places, new Set());
  for (const p of allPlaces(t, n)) {
    if (p.look === "screen") { const st = p.stage; tag((st.x0 + st.x1) / 2, 9.4, (st.y0 + st.y1) / 2, L("Screen"), "tag"); continue; }
    const short = p.kind === "toilet" ? "WC" : p.kind === "shelter" ? "Tent" : p.look === "stall" ? L("Food") : "";
    if (!short) { if (!named || named.has(p.id)) sign(p); continue; }
    const el = tag(p.label[0], 0, p.label[1], short, "tag");
    if (el) {
      facilities.push({ x: el._tag.x, y: el._tag.y, radius: 16 });
      // Leave space for the door at the end of the spur as well as the name above it.
      const door = onView(p.x, p.y);
      if (door.front) facilities.push({ x: door.x, y: door.y, radius: 10 });
    }
  }
  for (const d of n.nodes.values()) if (d.dose) tag(d.x, 0, d.y - KINDS[doseArm(n, d).kind].w / 2 - 2.5, perHour(d.dose.rate), "dark");
  layoutSigns([], facilities);
  for (let i = tagCount; i < tagPool.length; i++) tagPool[i].hidden = true;
}

// Renders the site through the camera while building, straight down or at an angle; r is where the view is on the page.
function fromAbove(map, r) {
  const S = map.S, x0 = (r.left - map.OX) / S, z0 = (r.top - map.OY) / S, hw = view.w / 2 / S, hh = view.h / 2 / S;
  // high enough that the shadow round what is in view covers all of it (fitShadow in look.js)
  const up = Math.hypot(hw, hh) * 1.2 + 40;
  overhead.position.set(x0 + hw, up, z0 + hh); overhead.lookAt(x0 + hw, 0, z0 + hh);
  Object.assign(overhead, { left: -hw, right: hw, top: hh, bottom: -hh, near: 1, far: up + 60 });
  overhead.updateProjectionMatrix(); overhead.updateMatrixWorld();
}
function fromAside(map, r) {
  // the middle of the camera's view (PX, PY on the page) is the middle of a frame round the view on the canvas
  const px = map.PX - r.left, py = map.PY - r.top, fw = 2 * Math.max(px, view.w - px), fh = 2 * Math.max(py, view.h - py);
  aside.fov = 2 * Math.atan(fh / 2 / map.f) * 180 / Math.PI;
  aside.setViewOffset(fw, fh, fw / 2 - px, fh / 2 - py, view.w, view.h);
  aside.position.set(...map.eye);
  aside.quaternion.setFromRotationMatrix(M4b.makeBasis(RX.set(...map.R), UY.set(...map.U), BZ.set(...map.F).negate()));
  // a near plane as far out as the camera's height allows keeps the flat layers of the ground apart
  aside.near = Math.min(8, Math.max(0.5, map.eye[1] * 0.15)); aside.far = 3200;
  if (map.F[1] < -0.97) aside.layers.enable(TOP_ONLY); else aside.layers.disable(TOP_ONLY);
  aside.updateProjectionMatrix(); aside.updateMatrixWorld();
}
function mapCamera(map, r) {
  const want = map.top ? overhead : aside;
  if (above) want.layers.enable(BUILD_ONLY); else want.layers.disable(BUILD_ONLY);
  if (eye !== want) { eye = want; look.setCamera(eye); }
  if (map.top) fromAbove(map, r); else fromAside(map, r);
}
// The first picture of a site waits for the shaders of what is in it, while the page goes on and the picture before it
// stays. After the very first come those of all that may show later.
let drawable = false, madeFor = 0;   // the count of the ground they are made for (grounds)
function canDraw() {
  if (madeFor === grounds) return drawable;
  const count = madeFor = grounds;
  drawable = false;
  look.compile(quality, true).then(() => {
    if (count !== grounds) return;   // another site opened meanwhile, which waits for its own
    drawable = true; topKey = "";
    if (!canvas.classList.contains("waiting")) return;
    canvas.classList.remove("waiting");
    // once it is on the screen
    requestAnimationFrame(() => setTimeout(() => { document.dispatchEvent(new Event("firstpicture")); look.compile(); setTimeout(guessAgain, 3000); }));
  });
  return false;
}
function draw() {
  light(0, []);
  for (const s of site.stages) s.look.shown = 0;
  for (const s of site.screens) s.wall.shown = 0;
  if (!canDraw()) return;
  look.update(0);
  look.render();
  watch.drawn(performance.now(), 0);
}

// ---------- a clip of recorded evenings (ui-clip.js) ----------
// It is drawn on the canvas of the game, which the game itself leaves alone meanwhile: at the size of the clip, always at
// high quality, by the clock of the clip and without anything that is only there for the player.
let before = null;
const blank = { queues: new Map(), hot: new Map(), incidents: [], routes: [], sentHome: true };
async function openStudio() {
  before = { quality, cam: { ...cam, target: cam.target.clone() } };
  await look.compile("high");
  setQuality("high");
  for (const end = performance.now() + 15000; !near.ready && performance.now() < end;) {
    near.update(camera, true, 0);   // asks for the models of people and trees near the camera
    await new Promise(done => setTimeout(done, 50));
  }
}
function closeStudio() {
  goHome(); clock = held = null;
  setQuality(before.quality);
  Object.assign(cam, before.cam); eveningKey = siteKey;
  before = null; topKey = "";
}
function studioCamera({ w, h, x, z, dist: far, yaw, pitch }) {
  if (view.w !== w || view.h !== h) {
    view.w = w; view.h = h;
    renderer.setPixelRatio(1); renderer.setSize(w, h, false); camera.aspect = w / h;
  }
  if (eye !== camera) { eye = camera; look.setCamera(eye); }
  Object.assign(cam, { dist: far, yaw, pitch, follow: null, fly: null }); cam.target.set(x, 0, z); cam.target.y = groundAt(x, z);
  orbitPlace(); camera.updateMatrixWorld();
}
// How many of these points [x, z] a camera like that of shoot sees, over the paths of rec: well inside the picture and not
// behind a tree, and with solid, which takes longer, not behind anything else either. solid: an empty Map that the calls
// about one crowd share, for what stands near it by attempt.
const sight = new THREE.Raycaster();
// What a line of sight inside a box can hit, in cells of 8 m that a line passes by when it does not come near. The site is
// merged into a few large meshes, so without this every line is held against every triangle of it.
function solidsNear(box) {
  const cells = new Map(), at = new THREE.Matrix4(), v = new THREE.Vector3(), ball = new THREE.Sphere(), { min, max } = box;
  const gather = (g, side, matrix) => {
    const { index, attributes: { position: p } } = g, n = index ? index.count : p.count, P = new Float32Array(p.count * 3), off = new Uint8Array(p.count);
    // the sides of the box each point is beyond: a triangle with all three beyond one side is not in it
    for (let i = 0; i < p.count; i++) {
      const { x, y, z } = v.fromBufferAttribute(p, i).applyMatrix4(matrix);
      P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
      off[i] = (x < min.x) | (x > max.x) << 1 | (y < min.y) << 2 | (y > max.y) << 3 | (z < min.z) << 4 | (z > max.z) << 5;
    }
    const mirrored = matrix.determinant() < 0;
    for (let i = 0; i < n; i += 3) {
      const corners = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2], [a, b, c] = corners;
      if (off[a] & off[b] & off[c]) continue;
      if (mirrored) corners.reverse();
      const key = [side, Math.floor((P[a * 3] + P[b * 3] + P[c * 3]) / 24), Math.floor((P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2]) / 24)].join();
      if (!cells.has(key)) cells.set(key, { side, points: [] });
      for (const k of corners) cells.get(key).points.push(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]);
    }
  };
  for (const root of [base.root, laid.network.root]) {
    root.updateMatrixWorld(true);   // an attempt that was only just built has not been drawn yet
    root.traverse(o => {
      if (!o.isMesh || !o.visible || o.userData.impostor || !o.layers.test(sight.layers)) return;
      if (!o.isInstancedMesh) { gather(o.geometry, o.material.side, o.matrixWorld); return; }
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, at); at.premultiply(o.matrixWorld);
        if (box.intersectsSphere(ball.copy(o.geometry.boundingSphere).applyMatrix4(at))) gather(o.geometry, o.material.side, at);
      }
    });
  }
  return [...cells.values()].map(({ side, points }) => new THREE.Mesh(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(points, 3)), new THREE.MeshBasicMaterial({ side })));
}
function studioSees(rec, points, from, solid) {
  visit(rec); lay(attemptSite(rec)); studioCamera(from);
  // every camera and visitor of a clip stands within 60 m of the first camera's aim, and looks at chest height
  if (solid && !solid.has(rec)) solid.set(rec, solidsNear(new THREE.Box3(new THREE.Vector3(from.x - 60, 1, from.z - 60), new THREE.Vector3(from.x + 60, 60, from.z + 60))));
  return points.filter(([x, z]) => {
    const at = new THREE.Vector3(x, groundAt(x, z) + 1.2, z), on = at.clone().project(camera);
    if (on.z > 1 || Math.abs(on.x) > 0.9 || Math.abs(on.y) > 0.85 || near.behindTree(camera.position, at)) return false;
    if (!solid) return true;
    sight.far = camera.position.distanceTo(at) - 1; sight.set(camera.position, at.sub(camera.position).normalize());
    return !sight.intersectObjects(solid.get(rec), false).length;
  }).length;
}
// The picture of one moment: rec, its time t, moves (what attemptCrowd keeps of it from one picture to the next), the
// clock, the size w by h, and the camera: the point x, z it looks at, dist, yaw and pitch. The canvas holds it until the
// caller lets go of the page.
function shoot({ rec, t, moves, clock: at, ...from }) {
  clock = at; held = { rec, t, moves };
  visit(rec); lay(attemptSite(rec));
  if (site.ferries.length) moveFerries(laid.network, t);
  const minute = t / 60, shows = activeShows(minute), places = new Map(allPlaces(terrain, net).map(p => [p.id, p]));
  ev = { ...blank, t, places, pitches: terrain.places.filter(p => p.pitch) };
  dynamic.visible = true; overlays.visible = groundMarks.visible = marker.visible = false;
  studioCamera(from);
  placePeople(1, shows, { crowd: true });
  happenings({}, false, null, null);
  precipitation(light(minute, shows), 1 / 30);
  // a phone out of doors shows less in the dark than the screen the game is played on
  renderer.toneMappingExposure *= 1.1 + 0.6 * nightfall;
  figures.setShadows(!look.staticShadow);
  ball.castShadow = aid.shadows = !look.staticShadow;
  look.movingShadows = !look.staticShadow;
  if (look.movingShadows) look.redrawShadow();
  near.update(eye, true, 0, true);
  look.update(1, at);
  look.render();
  return canvas;
}

// ---------- what the ui-*.js scripts call ----------
// time spent per frame, for measuring: cpu (ms) on placing figures and drawing, averaged per second
const stats = { frames: 0, since: performance.now(), cpu: 0, sum: 0, figures: 0 };
setQuality(quality);
export default {
  stats, cam, openStudio, closeStudio, studioSees, shoot, get quality() { return quality; }, setQuality,
  manual() {
    cam.follow = cam.fly = pilotHome = null;
    showMode();
  },
  // Shows the evening of this terrain and layout; the site is built again only when the layout changed.
  show(t, n) {
    above = false; eye = camera; cam.fly = null;
    home = null; useSite(t, n); lay(own);
    look.setCamera(camera); dynamic.visible = overlays.visible = true; groundMarks.visible = false;
    // from the overview again when the layout changed, or when the pilot left the camera close to a busy spot
    if (siteKey !== eveningKey || pilotHome) { eveningKey = siteKey; cam.follow = null; overview(); }
    pilotHome = null;
  },
  // The site while building; buildFrame draws it.
  showBuild() {
    goHome();
    if (own) lay(own);
    above = true; topKey = ""; drag = cam.follow = cam.fly = pilotHome = null;
    showMode();
    look.movingShadows = false; look.flashes = [];
    dynamic.visible = drops.visible = marker.visible = overlays.visible = false; groundMarks.visible = true;
    placedFor = []; figures.begin(overhead); figures.end();
  },
  // map: the camera while building (view in camera.js); gen changes with every change to the network, so the site is
  // checked for changes then. Draws only when the camera or the site changed; the labels follow every frame.
  buildFrame(t, n, gen, map) {
    if (n !== netSeen || gen !== genSeen) { netSeen = n; genSeen = gen; useSite(t, n); }
    resize(false);
    const r = host.getBoundingClientRect(), key = [siteKey, marksGen, map.top, map.S, map.OX, map.OY, map.cx, map.cy, map.yaw, map.pitch, r.left, r.top, view.w, view.h, quality].join();
    const redraw = key !== topKey;
    if (redraw) {
      topKey = key;
      if (terrain.tools?.includes("ferry")) moveFerries(laid.network, 0);
      mapCamera(map, r);
      draw();
    } else watch.idle();
    // A changed filter or key needs new labels but not another 3D render.
    const flow = routeView.hoverFlow || routeView.flow, phase = routeView.hoverPhase || routeView.phase;
    const usage = $("lastUse").ariaPressed + "|" + hudRevision + "|" + (pcard.hidden ? "" : pcard.style.transform);
    if (redraw || t.custom || labelFlow !== flow || labelPhase !== phase || labelUsage !== usage) {
      labelFlow = flow; labelPhase = phase; labelUsage = usage;
      buildLabels(t, n);
    }
  },
  // The bands marks.js shows on the ground while building: [[lines, width, "rgba(...)"], ...].
  groundMarks: setGroundMarks,
  onView,
  // Where a point of the site is on the page (CSS pixels), or null when it is behind the camera.
  screen(x, y) {
    eye.updateMatrixWorld();
    const p = onView(x, y), r = host.getBoundingClientRect();
    return p.front ? [r.left + p.x, r.top + p.y] : null;
  },
  // Look at a point of the site; from d metres, and then well from above, when d is given.
  aim(x, y, d) {
    if (game.mode === "evening") {
      takeCamera(); focusView(x, y, d || cam.dist, d ? Math.max(cam.pitch, 0.8) : cam.pitch);
      return;
    }
    cam.follow = cam.fly = null; cam.target.set(x, groundAt(x, y), y);
    if (d) { cam.dist = d; cam.pitch = Math.max(cam.pitch, 0.8); }
    showMode(); orbitPlace();
  },
  overview() { overview(); orbitPlace(); },
  free,
  // The player turns, tilts or zooms while the camera follows someone: it keeps following, from where they want it.
  hold() { cam.close = false; },
  // Fly to a point of the site and look at it from close by.
  fly(x, y) {
    takeCamera();
    cam.follow = null; cam.touched++; cam.fly = { x, z: y, far: Math.min(cam.dist, 56), touched: cam.touched };
    showMode();
  },
  // The pilot's camera: close to a spot, metres across, or back to where it was before the pilot took it there.
  glide(spot, metres, real) {
    if (spot && !pilotHome) pilotHome = { x: cam.target.x, z: cam.target.z, dist: cam.dist };
    const to = spot ? { x: spot.x, z: spot.y, dist: metres / 1.6 } : pilotHome, k = Math.min(1, real * 2.2);
    if (!to) return;
    cam.target.x += (to.x - cam.target.x) * k; cam.target.z += (to.z - cam.target.z) * k; cam.dist += (to.dist - cam.dist) * k;
    focusView(cam.target.x, cam.target.z, cam.dist, cam.pitch);
    if (!spot && Math.abs(to.dist - cam.dist) < 0.5 && dist(to.x, to.z, cam.target.x, cam.target.z) < 0.2) pilotHome = null;
  },
  // extra, what the game shows with the evening: mode ("evening", "result" or "title"); trails, the walking lines or null;
  // fail, the spot where it went wrong; usage, Path use on or off; spot, the spot the result looks at with its
  // snapshot of the crowd; and behind the title: aim, the spot the camera drifts round; crowd,
  // whether the crowd shows yet; minute, the clock.
  // ghost: an earlier attempt at a moment (ghostView in ui-ghost.js), walking along or, with hold, on the map with its own
  // design instead of this evening; wrong: where the last attempt goes wrong around now; both null without.
  frame(evening, fraction, real, extra) {
    const t0 = performance.now();
    ev = evening;
    held = extra.ghost?.hold ? extra.ghost : null;
    if (held) visit(held.rec); else goHome();
    lay(held ? attemptSite(held.rec) : own);
    if (terrain.tools?.includes("ferry")) {
      const ghost = !held && extra.ghost;
      moveFerries(laid.network, held?.t ?? extra.spot?.t ?? ev.t - (1 - fraction) * STEP, ghost, ghost && attemptOf(ghost.rec).net);
    }
    if (held) extra = { ...extra, trails: null };
    resize(false);
    const watching = document.body.classList.contains("watching"), title = extra.mode === "title";
    const minute = title ? extra.minute : extra.spot?.shot ? extra.spot.t / 60 : ev.t / 60;
    const shows = title ? terrain.shows : activeShows(minute);
    // A snapshot has positions, but no live walkers to follow.
    set($("v3follow"), "disabled", !!extra.spot?.shot);
    if (extra.spot?.shot && cam.follow) { cam.follow = null; showMode(); }
    set($("v3follow"), "textContent", FOLLOW_LABELS[cam.follow?.profile] || L("Follow", "Volgen"));
    // after the title the next evening starts from the overview
    if (title) { eveningKey = -1; if (!watching) aimBackdrop(extra.aim); }
    const map = extra.map;
    if (map && !cam.follow) {
      if (cam.fly) {
        moveCamera(real);
        focusView(cam.target.x, cam.target.z, cam.dist, cam.pitch);
      }
      cam.target.set(map.cx, 0, map.cy);
      cam.dist = map.f / map.S; cam.pitch = map.pitch; cam.yaw = Math.PI / 2 - map.yaw;
      marker.visible = false;
      mapCamera(map, host.getBoundingClientRect());
    } else if (held) marker.visible = false;   // whoever is followed waits in this evening, and the camera with them
    else {
      if (eye !== camera) { eye = camera; look.setCamera(eye); }
      if (map) { cam.dist = map.f / map.S; cam.pitch = map.pitch; cam.yaw = Math.PI / 2 - map.yaw; }   // as the player turned and zoomed it
      moveCamera(real);
      if (map) focusView(cam.target.x, cam.target.z, cam.dist, cam.pitch);
    }
    placePeople(fraction, shows, extra);
    labels(extra, watching, fraction);
    walkingLines(extra.trails, extra.paused); failMark(extra.fail); pathUse(extra.usage); shadeOver(extra.mode === "result", extra.spot);
    precipitation(light(minute, shows), real);
    // under the moon the shadow is drawn once, so what moves casts none then
    const still = look.staticShadow;
    figures.setShadows(QUALITY[quality].figureShadows && !still);
    for (const m of [ball, ...ambulances.casters]) m.castShadow = !still;
    aid.shadows = !still;
    look.movingShadows = QUALITY[quality].figureShadows && (figures.drawn[0] > 0 || ambulances.count > 0 || aid.count > 0);
    if (!canDraw()) return;
    near.update(eye, quality === "high", map?.S || 0);
    look.update(real);
    look.render();
    const spent = performance.now() - t0;
    watch.drawn(t0, spent);
    stats.sum += spent; stats.frames++;
    if (t0 - stats.since >= 1000) { stats.cpu = stats.sum / stats.frames; stats.fps = stats.frames * 1000 / (t0 - stats.since); stats.figures = figures.count; stats.sum = stats.frames = 0; stats.since = t0; }
  },
};
