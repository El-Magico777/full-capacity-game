// The food trucks, stalls, bars, toilets, barriers and furniture, from the models of art/real/kit_models.py
// (assets/real/kit.bin.gz) and their one sheet of pictures. All of it is drawn with one material, so that site.js can merge it.
// The models stand with their front towards +z, their origin on the ground.
import * as THREE from "../../vendor/three.module.min.js";
import { fetchOk, unpacked } from "../view3d/glb.js";
import { TURN, later, picture } from "./files.js";

const url = name => `assets/real/${name}`;
// The backdrop of a first visit and the first site are there without the whole file: they use nothing but its beginning,
// which is a file of its own. Defer the full file until after the first picture and people load, unless a site needs it sooner.
const SMALL = ["de-onderdoorgang", "het-knelpunt"], small = SMALL.includes(game.terrain?.id);
let [{ models, sheet }, file] = await Promise.all([
  fetchOk(url("kit.json"), { kind: "json" }),
  unpacked(url(small ? "kit_first.bin.gz" : "kit.bin.gz")),
]);
let lacking = false, fullDone = !small, fullPromise = null, kitResolve;   // lacking: something was asked for that is not there yet
// Once the whole file is in: whether what stands on the site has to be built again.
export const kitComplete = new Promise(r => { kitResolve = r; });
function loadFull() {
  if (fullDone) return Promise.resolve();
  if (fullPromise) return fullPromise;
  return fullPromise = unpacked(url("kit.bin.gz"), { retries: 1, timeout: 10000, retryTimeout: false }).then(whole => {
    file = whole; fullDone = true; fullPromise = null; kitResolve(lacking);
  }, err => { fullPromise = null; throw err; });
}
if (small) later(TURN.ground, loadFull); else kitResolve(false);
const nothing = { g: new THREE.BufferGeometry(), flags: [] };
for (const [name, n] of [["position", 3], ["normal", 3], ["uv", 2], ["color", 3]]) nothing.g.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(3 * n), n));
function sheetOf(name, color) {
  const t = picture(new THREE.Texture(), url(name));
  t.flipY = false; t.anisotropy = 8; if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const DATA = { value: sheetOf("kit_data.webp") };
// kit_data.webp says how much of a spot lights up and how rough it is. What is smooth mirrors the sky a little.
export const KIT = new THREE.MeshStandardMaterial({ vertexColors: true, map: sheetOf("kit_color.webp", true), normalMap: sheetOf("kit_normal.webp"), normalScale: new THREE.Vector2(0.9, 0.9) });
KIT.userData.kind = "kit";
KIT.onBeforeCompile = sh => {
  sh.uniforms.uKitData = DATA;
  sh.fragmentShader = "uniform sampler2D uKitData;\n" + sh.fragmentShader
    .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nvec4 kit = texture2D(uKitData, vMapUv);\nroughnessFactor = clamp(kit.g, 0.12, 1.0);")
    .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * kit.r * (0.28 + 1.9 * uLookNight);")
    .replace("#include <opaque_fragment>", "{\n  float smoothed = max(0.0, 0.62 - kit.g);\n  if (smoothed > 0.0) {\n    vec3 seen = lookMirror(inverseTransformDirection(normal, viewMatrix) * 0.999, 0.6) * smoothed * 1.5;\n    if (seen.r >= 0.0) outgoingLight += min(seen, vec3(1.0));   // not where it is no number\n  }\n}\n#include <opaque_fragment>");
};
KIT.customProgramCacheKey = () => "kit";

const plain = new Map(), variants = new Map();
function modelOf(name) {
  if (!plain.has(name)) {
    if (models[name].i + models[name].indices * 2 > file.byteLength) {
      lacking = true;
      if (!fullDone && !fullPromise) loadFull().catch(() => {});
      return nothing;
    }
    const m = models[name], n = m.count, p = new Int16Array(file, m.p, n * 3), u = new Uint16Array(file, m.uv, n * 2), d = new Int8Array(file, m.n, n * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(p, v => v / 32767 * m.scale), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(Float32Array.from(d, v => v / 127), 3));
    g.setAttribute("uv", new THREE.BufferAttribute(Float32Array.from(u, v => v / 65535), 2));
    g.setAttribute("color", new THREE.BufferAttribute(new Uint16Array(file, m.c, n * 3), 3, true));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(file, m.i, m.indices), 1));
    plain.set(name, { g, flags: new Uint8Array(file, m.f, n) });
  }
  return plain.get(name);
}
// A model in its colours a and b, with this board, menu and back wall of the sheet.
function geometry(name, { a = "#ffffff", b = "#ffffff", board = 0, menu = 0, room = 0 } = {}) {
  const { g, flags } = modelOf(name), key = [name, a, b, board, menu, room].join();
  if (!flags.some(f => f)) return g;
  if (!variants.has(key)) {
    const v = g.clone(), color = v.attributes.color.array, uv = v.attributes.uv.array, paint = [a, b].map(c => new THREE.Color(c).toArray());
    const shift = [[board % 4 * sheet.board[0], (board >> 2) * sheet.board[1]], [menu * sheet.menu[0], 0], [room % 4 * sheet.room[0], (room >> 2) * sheet.room[1]]];
    flags.forEach((f, i) => {
      if (f > 2) { uv[i * 2] += shift[f - 3][0]; uv[i * 2 + 1] += shift[f - 3][1]; }
      else if (f) for (let k = 0; k < 3; k++) color[i * 3 + k] *= paint[f - 1][k];
    });
    variants.set(key, v);
  }
  return variants.get(key);
}
// one model at (x, z), turned over so many radians
export function kit(name, look, x = 0, z = 0, turn = 0, { y = 0, scale = [1, 1, 1], shadow = true } = {}) {
  const m = new THREE.Mesh(geometry(name, look), KIT);
  m.position.set(x, y, z); m.rotation.y = turn; m.scale.set(...scale); m.castShadow = shadow; m.receiveShadow = true; m.userData.shared = true;
  return m;
}
const group = (lights, ...parts) => { const g = new THREE.Group(); g.add(...parts); g.userData.lights = lights; return g; };
const WARM = 0xffcf96, COOL = 0xe2ebff, BOUGHT = "#ff5a3c";
const lamp = (x, y, z, radius, strength = 0.75, more) => ({ x, y, z, radius, strength, reach: 3, color: WARM, ...more });

// ---------- the food courts ----------
// What a court is made of: the model, the room it takes left and right of its middle, and how it can look.
const BURGER = 0, TAPS = 1, COFFEE = 2, FRYER = 3, MULLED = 4, BAGS = 5, OVEN = 6, JUICE = 7;
const UNITS = {
  truck: { left: 3.2, right: 3.2, looks: [
    { a: "#2b2f33", b: "#d8622a", board: 0, menu: 0, room: BURGER }, { a: "#2f7377", b: "#f0c65a", board: 5, menu: 7, room: BURGER },
    { a: "#8d3029", b: "#23282b", board: 2, menu: 5, room: FRYER }, { a: "#e9e3d3", b: "#5d7d42", board: 9, menu: 7, room: JUICE }, { a: "#cf9a35", b: "#6d3322", board: 10, menu: 5, room: BURGER }] },
  trailer: { left: 3.05, right: 2.35, looks: [
    { a: "#c3ccca", b: "#b0683a", board: 11, menu: 3, room: COFFEE }, { a: "#e7b9b2", b: "#f4eee2", board: 6, menu: 7, room: COFFEE }, { a: "#f3ead6", b: "#e08d2e", board: 7, menu: 7, room: JUICE }] },
  tent: { left: 1.8, right: 1.8, looks: [
    { a: "#b8352b", b: "#f3ecdd", board: 3, menu: 4, room: OVEN }, { a: "#4d7350", b: "#f3ecdd", board: 9, menu: 7, room: JUICE }, { a: "#2f5d73", b: "#f3ecdd", board: 5, menu: 7, room: BURGER }, { a: "#d8a137", b: "#f3ecdd", board: 10, menu: 5, room: FRYER }] },
  hut: { left: 2.1, right: 2.35, looks: [
    { a: "#3c5b49", board: 4, menu: 0, room: BURGER }, { a: "#9c4632", board: 3, menu: 4, room: OVEN }, { a: "#39536b", board: 11, menu: 3, room: COFFEE }] },
  box_bar: { left: 3.15, right: 3.15, looks: [{ a: "#24434f", b: "#e2b545", board: 8, menu: 2, room: TAPS }, { a: "#3b4a35", b: "#dd7a3a", board: 13, menu: 2, room: TAPS }] },
  fry_cart: { left: 2.25, right: 2.25, looks: [{ a: "#c23a28", b: "#f1e8d2", board: 1, menu: 1, room: FRYER }, { a: "#2f6d9c", b: "#f1e8d2", board: 18, menu: 1, room: FRYER }] },
  chalet: { left: 2.25, right: 1.95, looks: [
    { a: "#8d2f2a", board: 14, menu: 6, room: MULLED }, { a: "#2f5a41", board: 19, menu: 6, room: MULLED }, { a: "#a07a34", board: 6, menu: 3, room: COFFEE }, { a: "#3c5470", board: 18, menu: 1, room: FRYER }, { a: "#6d3a30", board: 11, menu: 3, room: COFFEE }] },
};
const MIXES = { food: ["truck", "tent", "box_bar", "trailer", "hut", "fry_cart"], fries: ["fry_cart", "tent", "trailer", "hut", "fry_cart", "tent"], chalet: ["chalet"] };
// The stalls that fill a row l long, each with where its middle comes: [make, x]. No two alike stand side by side.
export function stallRow(l, mix, seed) {
  const list = MIXES[mix], row = [], used = {}; let x = 0;
  for (let i = seed, skipped = 0; skipped < list.length; i++) {
    const name = list[i % list.length], u = UNITS[name], gap = mix === "chalet" ? 0.35 : 0.7;
    if (x + u.left + u.right > l) { skipped++; continue; }
    skipped = 0; const k = used[name] = (used[name] ?? seed) + 1;
    row.push([mix === "chalet" ? name + k % 3 : name, x + u.left, u.looks[k % u.looks.length]]); x += u.left + u.right + gap;
  }
  const spare = row.length ? (l - x + (mix === "chalet" ? 0.35 : 0.7)) / row.length : 0;   // what is left over goes between them
  return row.map(([name, at, look], i) => [() => group([lamp(0, 2.1, 2.2, 3.6), ...(mix === "chalet" ? [] : [lamp(0, 3.4, 1.7, 2.4, 0.3)])], kit(name, look), ...[-1.5, -0.5, 0.5, 1.5].map(x => kit("ramp", {}, x, 1.85, 0, { shadow: false }))), at + spare * (i + 0.5)]);
}
// A market chalet of 4.2 m from the origin, its hatch on the +z side.
export const chalet = seed => group([lamp(2.2, 2.1, 3.8, 3.6, 0.8)], kit("chalet" + seed % 3, UNITS.chalet.looks[seed % 5], 2.25, 1.7));
// A bar of modules of 4 m, its back at z = 0, from x = 0 to l: under striped canvas, or under reed on a beach.
export function longBar(l, color, beach) {
  const n = Math.max(1, Math.floor(l / 4)), k = l / (n * 4), g = [], lights = [], roof = beach ? "thatch" : "marquee", paint = beach ? { a: "#2f7d86" } : { a: `#${new THREE.Color(color).lerp(new THREE.Color(0x7a5a30), 0.25).getHexString()}`, b: "#f3ecdd" };
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * 4 * k, s = { scale: [k, 1, 1] };
    g.push(kit(i % 2 ? "bay2" : "bay", { ...paint, room: i % 3 === 2 ? COFFEE : TAPS }, x, 0, 0, s), kit(roof, paint, x, 0, 0, s));
    lights.push(lamp(x, 2.3, 4.2, 4, 0.8));
  }
  g.push(kit(roof + "_end", {}, l, 0), kit(roof + "_end", {}, 0, 0, 0, { scale: [-1, 1, 1] }));
  g.push(kit("swing_sign", { board: beach ? 17 : 8 }, l / 2, beach ? 4.6 : 4.5, 0, { y: beach ? 2.75 : 2.85 }));
  return group(lights, ...g);
}
// The bag pickup, from x = 0 to l with its back at z = 0 and its tables 6.6 m on.
export function bagPickup(l, color) {
  const n = Math.max(1, Math.round(l / 4)), k = l / (n * 4), g = [], lights = [];
  for (let i = 0; i < n; i++) { const x = (i + 0.5) * 4 * k; g.push(kit("bags", { a: color }, x, 0, 0, { scale: [k, 1, 1] })); lights.push(lamp(x, 2.4, 6.2, 4, 0.7, { color: COOL })); }
  return group(lights, ...g);
}

// The counters of a court, at the place's point: from x = 2.1 to 3.8 out from it, a hatch per counter 1 m apart across z
// on the side facing the path. The last extra ones, which the player paid for, are coral.
const SIGNS = { beer: 13, beach: 13, bagdrop: 15, chalet: 14, fries: 18 }, COUNTERS = { fries: [FRYER, 1], bagdrop: [BAGS, 7], chalet: [MULLED, 6], beer: [TAPS, 2], beach: [TAPS, 2] };
export function kiosk(n, extra, look) {
  const [room, menu] = COUNTERS[look] || [BURGER, 0], g = [], turn = -Math.PI / 2, front = 2.1;
  for (let i = 0; i < n; i++) {
    const bought = i >= n - extra, paint = bought ? { a: BOUGHT, b: BOUGHT } : { a: "#2f5a4b", b: "#f4eddd" };
    g.push(kit("kiosk" + (look === "bagdrop" ? 3 : i % 3), { ...paint, room }, front, i - (n - 1) / 2, turn));
    if (look === "chalet") g.push(kit("kiosk_snow", {}, front, i - (n - 1) / 2, turn));
  }
  const end = { a: "#2f5a4b", b: "#f4eddd", menu };
  g.push(kit("kiosk_left", end, front, -n / 2, turn), kit("kiosk_right", extra ? { ...end, a: BOUGHT } : end, front, n / 2, turn), kit("kiosk_sign", { board: SIGNS[look] ?? 12 }, front + 0.7, 0, turn, { y: 2.65 }));
  return group([lamp(1.2, 2.4, 0, Math.max(3.5, n * 0.55), 0.85, { reach: 3.5 })], ...g);
}
// The food stall a player builds, on w by d (about 10 by 5) from the origin, its n hatches along the +z side: each 1.2 m
// wide, side by side in the middle, or narrower where they would not fit. The last extra ones are coral.
export function builtStall(w, d, n, extra = 0) {
  const each = Math.min(1.2, (w - 0.5) / n), z = { scale: [each / 1.2, 1, d / 5] }, side = (w - 0.4 - n * each) / 2, g = [], own = { a: "#2f6f73", b: "#f4eddd" }, k = d / 5;
  for (let i = 0; i < n; i++) g.push(kit("stall_hatch" + i % 3, i >= n - extra ? { a: BOUGHT, b: "#f9e3d8", room: BURGER } : { ...own, room: [BURGER, FRYER, OVEN][i % 3] }, w / 2 + (i - (n - 1) / 2) * each, 0, 0, z));
  const fills = Math.max(1, Math.round(side / 0.4));
  if (side > 0.02) for (const s of [0, 1]) for (let i = 0; i < fills; i++) {
    const x = (s ? w - 0.2 - side : 0.2) + (i + 0.5) * side / fills, on = { scale: [side / fills / 0.2, 1, k] }, stripe = (s ? i + 1 : fills - 1 - i) % 2 ? own.a : own.b;
    g.push(kit("stall_fill", own, x, 0, 0, on), kit("stall_stripe", { a: s && extra && stripe === own.a ? BOUGHT : stripe }, x, 0, 0, on));
  }
  for (const s of [-1, 1]) g.push(kit("stall_side", {}, w / 2 + s * n * each / 2, 0, 0, { scale: [1, 1, k] }));
  if (side > 0.8) for (const s of [0, 1]) g.push(kit("stall_menu", { menu: s ? 7 : 0 }, s ? w - 0.2 - side / 2 : 0.2 + side / 2, 3.3 * (k - 1)));
  g.push(kit("stall_left", { ...own, menu: 0 }, 0.2, 0, 0, { scale: [1, 1, k] }), kit("stall_right", { ...own, menu: 7 }, w - 0.2, 0, 0, { scale: [1, 1, k] }), kit("stall_roof", {}, w * 0.8, 0), kit("kiosk_sign", { board: 12 }, w * 0.36, 2.9 * k, 0, { y: 2.66 }));
  return group([lamp(w * 0.28, 2.1, d * 0.85, 3.6), lamp(w * 0.72, 2.1, d * 0.85, 3.6)], ...g);
}

// ---------- the furniture of a court ----------
const CLOTHS = ["#e6dcc6", "#a84b35", "#4c6f63", "#c9973f", "#3f6078"];
export const parasolOver = seed => kit("big_parasol", { a: CLOTHS[seed % CLOTHS.length] });
export const furniture = (name, look) => kit(name, look);
// A string of warm bulbs from a to b, each [x, y, z], hanging down sag in its middle, lit in so many places.
export function stringOfLights(a, b, sag = 0.7, lights = 2) {
  const l = Math.hypot(b[0] - a[0], b[2] - a[2]), n = Math.round(l / 0.75), turn = -Math.atan2(b[2] - a[2], b[0] - a[0]), g = [], lamps = [];
  const at = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t], pieces = Math.max(3, Math.round(l / 1.6));
  for (let i = 0; i < pieces; i++) {
    const p = at(i / pieces), q = at((i + 1) / pieces), m = kit("wire", {}, (p[0] + q[0]) / 2, (p[2] + q[2]) / 2, turn, { y: (p[1] + q[1]) / 2, scale: [Math.hypot(l / pieces, q[1] - p[1]), 1, 1], shadow: false });
    m.rotation.set(0, turn, Math.atan2(q[1] - p[1], l / pieces), "YXZ"); g.push(m);
  }
  for (let i = 1; i < n; i++) { const p = at(i / n); g.push(kit("bulb", {}, p[0], p[2], 0, { y: p[1], shadow: false })); }
  for (let i = 0; i < lights; i++) { const p = at((i + 0.5) / lights); lamps.push(lamp(p[0], p[1], p[2], 4.2, 0.6, { halo: 0.5, reach: 5 })); }
  return group(lamps, ...g);
}

// ---------- the toilets ----------
// A block of n cabins side by side along x on w by d, doors on the +z side, and behind them a fenced deck with urinals
// and a wash trough. Body, door and rim of the cabins the player paid for are coral. Returns the doors: what is set as
// the material of one turns its lock and the lamp over it green, or red while someone is in.
const LOCK = new THREE.MeshBasicMaterial(), FREE = new THREE.Color(0x1fae4e), BUSY = new THREE.Color(0xd3160c);
export { LOCK };
const LOCK_SHAPE = (() => {   // the lamp over the door, seen from the front and from above, and the dial of the lock
  const parts = [[0.44, 0.07, 0.07, 0, 2.1, 0.03], [0.09, 0.05, 0.012, 0.275, 1.36, 0.0]].map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z));
  const g = new THREE.BufferGeometry(), index = [];
  parts.forEach((p, k) => index.push(...[...p.index.array].map(i => i + k * 24)));
  for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2]]) g.setAttribute(name, new THREE.Float32BufferAttribute(parts.flatMap(p => [...p.attributes[name].array]), size));
  return g.setIndex(index);
})();
export function toiletBlock(w, d, n, bought = () => false) {
  const cw = w / n, z = d - 0.95, g = [], locks = new THREE.InstancedMesh(LOCK_SHAPE, LOCK, n), m = new THREE.Matrix4(), doors = [];
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * cw, paint = bought(i) ? { a: BOUGHT, b: "#ff9f88" } : { a: "#2a5f96", b: "#dfe7ec" };
    g.push(kit("wc", paint, x, z, 0, { scale: [cw / 1.27, 1, 1] }), kit("ramp", {}, x, d - 0.02, 0, { y: 0.03, scale: [cw, 1, 0.62], shadow: false }));
    locks.setMatrixAt(i, m.makeScale(cw / 1.27, 1, 1).setPosition(x, 0, z + 0.62)); locks.setColorAt(i, FREE);
    doors.push({ i, busy: false, free: null, set material(to) {
      this.free ??= to; const busy = to !== this.free;
      if (busy !== this.busy) { this.busy = busy; locks.setColorAt(i, busy ? BUSY : FREE); locks.instanceColor.needsUpdate = true; }
    } });
  }
  const back = 0.14, sides = [0.1, w - 0.1], k = w / 2 / Math.round(w / 2);
  for (let i = 0; i < Math.round(w / 2); i++) g.push(kit("screen", {}, (i + 0.5) * 2 * k, back, Math.PI, { scale: [k, 1, 1] }));
  for (const x of sides) g.push(kit("screen", {}, x, back + 0.72, x < 1 ? -Math.PI / 2 : Math.PI / 2, { scale: [0.72, 1, 1] }));
  g.push(kit("urinal", {}, w * 0.2, 1.35), kit("urinal", {}, w * 0.4, 1.35, 0.4), kit("trough", {}, w * 0.74, 0.62), kit("wc_sign", {}, 0.35, d - 1.95), kit("wc_light", {}, w / 2, d - 1.75, 0, { scale: [(w - 1.6) / 4, 1, 1] }));
  locks.castShadow = false;
  return { group: group([lamp(w / 2, 2.6, d + 1.3, Math.max(3.5, w * 0.6), 0.5, { color: COOL, reach: 3.5 }), lamp(w * 0.6, 2.3, 1.2, 3, 0.5, { color: COOL })], ...g, locks), doors };
}

// ---------- the pen of a zigzag queue ----------
// tapes: [[x0, z0, x1, z1], ...] relative to the origin. Steel barriers stand along its rim, belts between posts inside.
export function queuePen(tapes) {
  const g = [], ends = tapes.flatMap(([a, b, c, d]) => [[a, b], [c, d]]);
  for (const [x0, z0, x1, z1] of tapes) {
    const l = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / l, uz = (z1 - z0) / l, turn = -Math.atan2(uz, ux), side = ends.map(([x, z]) => (x - x0) * uz - (z - z0) * ux);
    const rim = Math.max(...side) < 0.05 || Math.min(...side) > -0.05, n = Math.max(1, Math.round(l / (rim ? 2 : 1.8))), k = l / n;
    for (let i = 0; i < n; i++) g.push(kit(rim ? "barrier" : "belt", {}, x0 + ux * (i + 0.5) * k, z0 + uz * (i + 0.5) * k, turn, { scale: [k / (rim ? 2 : 1), 1, 1] }));
    if (!rim) for (let i = 0; i <= n; i++) g.push(kit("stanchion", {}, x0 + ux * i * k, z0 + uz * i * k));
  }
  return group([], ...g);
}
