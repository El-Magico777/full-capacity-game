// Every kind of object on the site in 3D, each made in one function. Most are the models of art/build_props.py
// (assets/props/), the rest are built here from boxes. A prop is built round its own origin in metres, x and z on the
// ground and y up. Unless a function says otherwise, its front faces +x. site.js places and turns it.
// A prop that gives light at night lists its lamps in userData.lights, in its own coordinates (see addLight in look.js).
import * as THREE from "../../vendor/three.module.min.js";
import { loadProps } from "../view3d/glb.js";
import { TREE, forest } from "./impostor.js";
import { skin } from "./ground.js";
import { picture } from "./files.js";
import { LOCK, chalet } from "./kit.js";
export { forest };
export { toiletBlock, kiosk, builtStall, queuePen, stallRow, longBar, bagPickup, stringOfLights, parasolOver, furniture } from "./kit.js";

const SCREENS = { value: picture(new THREE.Texture(), "assets/real/screens.webp") };
SCREENS.value.colorSpace = THREE.SRGBColorSpace; SCREENS.value.anisotropy = 4;
const FAMILIES = ["tent", "first_aid", "stage", "grandstand", "barrier", "entrance_gate", "metering_gate", "sign", "bridge_railing", "lamp_post", "backstage", "works"];
const G = Object.assign({}, ...await Promise.all(FAMILIES.map(f => loadProps(`assets/props/${f}.glb.gz`))));

const lambert = (color, extra) => new THREE.MeshStandardMaterial({ color, ...extra });
const made = (color, of) => { const m = lambert(color); Object.assign(m.defines, skin(of)); return m; };   // on what it is made of
export const M = {
  steel: lambert(0x3c4044), dark: lambert(0x23262a), white: lambert(0xeeeae0), wood: made(0xa47d55, "planks"), darkWood: made(0x5b4630, "planks"),
  red: lambert(0xc8261e), yellow: lambert(0xf5c518), coral: lambert(0xff5a3c), green: lambert(0x3fb37f),
  canvas: lambert(0xf4f1e6), wall: made(0xb8aa94, "stone"), roof: made(0x9c9384, "slates"), concrete: made(0xa8a49a, "plaster"),
  seat: lambert(0x7d8590), door: lambert(0x245a94), ballast: lambert(0x8f887b), sleeper: lambert(0x5c5347),
  train: lambert(0x307775), window: lambert(0xe7d6a5), ambulance: lambert(0xfbfaf4), glass: lambert(0x2e363e),
  fence: lambert(0x9aa29c, { transparent: true, opacity: 0.5, depthWrite: false }),
  // the models: their colours are in their corners
  model: new THREE.MeshStandardMaterial({ vertexColors: true }),
  leaves: TREE,   // the trees (impostor.js)
  pane: lambert(0xffffff, { roughness: 0.35 }),   // windows, doors and shop fronts: LOOK_PANE in look.js draws them
};
M.pane.userData.kind = "pane"; M.pane.defines.USE_UV = "";
// What lights up at night, with how much brighter it gets (see addGlow in look.js): the lamps of the models, bulbs, and
// lit windows, which are dark glass by day (day).
export const GLOWS = [
  { material: new THREE.MeshBasicMaterial({ vertexColors: true }), strength: 1.3 },
  { material: new THREE.MeshBasicMaterial({ color: 0xffe2b0 }), strength: 1.3 },
  { material: new THREE.MeshBasicMaterial({ color: 0xffcf8f }), strength: 0.85, day: new THREE.Color(0x323b44) },
  // the coloured bulbs of party lights: no red or amber, which mean busy ground
  ...[0x7fe3ff, 0x9dff8a, 0xc59bff].map(color => ({ material: new THREE.MeshBasicMaterial({ color }), strength: 1.3 })),
  { material: LOCK, strength: 1 },   // the lamps over the toilet doors
];
const GLOW = GLOWS[0].material, BULB = GLOWS[1].material, WINDOW = GLOWS[2].material, PARTY = [BULB, ...GLOWS.slice(3, 6).map(g => g.material)];
export { BULB };
const colorMaterials = new Map(), tintMaterials = new Map();
// a colour, on what it is made of when given (skin in ground.js)
export function colored(hex, of = "") {
  const key = hex + of;
  if (!colorMaterials.has(key)) {
    const color = new THREE.Color(hex);
    colorMaterials.set(key, of ? made(color, of) : lambert(color));
  }
  return colorMaterials.get(key);
}
// a model's corner colours times this colour
function tinted(hex) {
  if (!tintMaterials.has(hex)) tintMaterials.set(hex, new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), vertexColors: true }));
  return tintMaterials.get(hex);
}
// Warm lamp light, the cooler light of a toilet block or a first-aid post.
const WARM = 0xffd29e, COOL = 0xe2ebff;

// Boxes and cylinders are one shared shape each, scaled to size, so site.js draws them as instances.
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1), UNIT_POSTS = new Map();
const unit = (geometry, mat, shadow) => { const m = new THREE.Mesh(geometry, mat); m.castShadow = shadow; m.receiveShadow = true; m.userData.shared = true; return m; };
// a box from (x0, y0, z0) to (x1, y1, z1)
export function box(mat, x0, y0, z0, x1, y1, z1, shadow = true) {
  const m = unit(UNIT_BOX, mat, shadow);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); m.scale.set(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
  return m;
}
// an upright cylinder standing on (x, y, z)
function post(mat, x, y, z, r, h, sides = 8) {
  if (!UNIT_POSTS.has(sides)) UNIT_POSTS.set(sides, new THREE.CylinderGeometry(1, 1, 1, sides));
  const m = unit(UNIT_POSTS.get(sides), mat, true);
  m.position.set(x, y + h / 2, z); m.scale.set(r, h, r);
  return m;
}
// a bar from point a to point b ([x, y, z] each), thickness t
function bar(mat, a, b, t) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), m = unit(UNIT_BOX, mat, true);
  m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); m.scale.set(t, t, d.length());
  m.lookAt(m.position.clone().add(d));
  return m;
}
const group = (...parts) => { const g = new THREE.Group(); g.add(...parts); return g; };

// A model of art/build_props.py with its lamps, in the model's own axes (front towards +z), scaled by (sx, sy, sz) and
// standing at (x, y, z) turned by turn round y. Its meshes are shared: site.js draws the copies of each as one instanced mesh.
// material: what its plain parts are drawn with, for a model in shades of grey that takes a colour (see tinted).
function model(name, { at = [0, 0, 0], scale = [1, 1, 1], turn = 0, shadow = true, material = M.model } = {}) {
  const g = new THREE.Group();
  for (const part of [name, name + "_glow"]) {
    if (!G[part]) continue;
    const m = new THREE.Mesh(G[part].geometry, G[part].glow ? GLOW : material);
    m.castShadow = shadow && !G[part].glow; m.receiveShadow = !G[part].glow; m.userData.shared = true;
    g.add(m);
  }
  g.position.set(...at); g.scale.set(...scale); g.rotation.y = turn;
  return g;
}
const lit = (g, ...lights) => { g.userData.lights = lights; return g; };

// A stage: the modelled stage in the middle of the rectangle, its front on the audience's edge (+x), under an arched
// roof in the stage's colour, and wings out to the sides: a deck with dark scrim on scaffolding behind it, and speaker
// stacks. A line in the stage's colour runs along the whole front. A wide stage gets a larger model. width is across
// (z), depth along x. Returns the group, the screen (its glow follows the show), the height of the truss and of the
// deck, and the deck: how far its middle is out along x, how wide and how deep it is. A look makes it a smaller stage of
// another kind: a nativity scene (stable) or a choir (see below).
export function stage({ width, depth, color, look, roof = "#4a4d55" }) {
  if (look === "rally" || look === "awards") return podium(width, depth, color, look === "awards");
  if (look) return { stable, choir }[look](width, depth, color);
  const s = Math.min(1.5, Math.max(1, width / 45)), x1 = depth / 2, back = x1 - 10 * s, half = 8 * s + 0.6, deck = 1.6 * s;
  const at = { at: [x1 - 5 * s, 0, 0], scale: [s, s, s], turn: Math.PI / 2 };
  const g = group(model("stage", at), model("stage_roof", { ...at, material: tinted(roof) }));
  const screen = new THREE.Mesh(G.stage_screen.geometry, new THREE.MeshBasicMaterial({ color }));
  screen.position.set(x1 - 5 * s, 0, 0); screen.scale.setScalar(s); screen.rotation.y = Math.PI / 2; screen.userData.dynamic = screen.userData.shared = true;
  g.add(screen, box(colored(color), x1 - 0.45, deck - 0.1, -width / 2, x1 + 0.05, deck + 0.04, width / 2, false));
  // the back of the stage: scaffolding against its back wall, a banner in the stage's colour on it
  const rear = x1 - 10.75 * s;
  scaffold(g, rear, -8.6 * s, 8.6 * s, 9.3 * s);
  g.add(box(colored(color), rear - 0.3, 5 * s, -4.2 * s, rear - 0.24, 7.6 * s, 4.2 * s, false));
  // Beside the stage a tower of truss with a video screen, in front of it a line of speakers hung in a curve; further
  // out a low deck and a cloth fence, behind it the yard.
  const cloth = colored(0x17191d), alu = colored("#a9b0b5"), scrim = x1 - 0.45 - 3.6 * s, extras = [];
  const wide = 5.2 * s, tall = wide * 4 / 3, low = 2.9 * s, face = x1 - 1.9 * s;
  const imag = new THREE.MeshBasicMaterial({ map: SCREENS.value, color: 0x000000 });
  for (const side of [-1, 1]) {
    const z0 = side * half, z1 = side * (width / 2), lo = Math.min(z0, z1), hi = Math.max(z0, z1), room = Math.abs(z1) - Math.abs(z0);
    if (room > 1) {
      g.add(box(colored("#2b2a29"), scrim, 0, lo, x1 - 0.45, deck - 0.1, hi), box(colored("#55504a"), scrim, deck - 0.1, lo, x1 - 0.45, deck - 0.04, hi, false));
      g.add(box(cloth, scrim, 0, lo, scrim + 0.1, 3.4 * s, hi), box(alu, scrim - 0.06, 3.4 * s, lo, scrim + 0.16, 3.4 * s + 0.12, hi));
      scaffold(g, scrim - 0.1, lo, hi, 3.4 * s);
      backstage(g, back, scrim - 0.3, side, Math.abs(z0) + 0.8, Math.abs(z1) - 0.6);
    }
    if (room > wide + 3.4 * s) {
      const mid = side * (half + 2.6 * s + wide / 2), a = mid - wide / 2, b = mid + wide / 2;
      for (const z of [a - 0.45, b + 0.45]) truss(g, alu, face - 0.5, z, 0, low + tall + 0.9, 0.55);
      g.add(box(alu, face - 0.75, low + tall + 0.35, a - 0.7, face - 0.25, low + tall + 0.8, b + 0.7), box(M.dark, face - 0.2, low - 0.12, a - 0.12, face - 0.02, low + tall + 0.12, b + 0.12));
      const p = new THREE.PlaneGeometry(wide, tall), uv = p.attributes.uv;
      for (let i = 0; i < 4; i++) uv.setX(i, uv.getX(i) * 0.5 + (side > 0 ? 0 : 0.5));
      const m = new THREE.Mesh(p, imag); m.position.set(face, low + tall / 2, mid); m.rotation.y = Math.PI / 2; m.userData.dynamic = true;
      g.add(m);
    }
    // the speakers: a curved line hung beside the roof, and the low ones on the ground
    const hang = side * (half + 1.1 * s);
    truss(g, alu, x1 - 1.4 * s, hang, 0, 10.4 * s, 0.5);
    for (let i = 0; i < 12; i++) {
      const k = i / 11, m = box(M.dark, -0.42, -0.19, -0.72, 0.42, 0.19, 0.72);
      m.position.set(x1 - 0.55 * s - k * k * 0.9, (9.7 - i * 0.42) * s, hang); m.scale.multiplyScalar(s); m.rotation.z = 0.02 - k * k * 0.5; g.add(m);
    }
    for (let i = 0; i < 3; i++) g.add(box(M.dark, x1 - 1.3, i * 0.62, side * (half + 1.4) - 1.3, x1 - 0.2, i * 0.62 + 0.58, side * (half + 1.4) + 1.3));
  }
  extras.push({ material: imag, color: new THREE.Color(1, 1, 1), power: 1.15, idle: 0.2 });
  // the lamps in the roof: blinders along the front truss, colours in rows over the back
  const lens = new THREE.MeshBasicMaterial({ color: 0x000000 }), spots = [];
  const warm = new THREE.Color(1, 0.74, 0.45), show = new THREE.Color(color), pale = show.clone().lerp(warm, 0.5);
  for (let i = 0; i < 14; i++) { const z = (i / 13 - 0.5) * 14.6 * s; spots.push([x1 - 0.35 * s, 8.75 * s, z, 0.34, i % 3 === 1 ? pale : warm], [x1 - 9.0 * s, 8.9 * s, z, 0.3, i % 2 ? show : pale]); }
  for (let i = 0; i < 8; i++) for (const y of [3.4, 5.6]) spots.push([x1 - 9.3 * s, y * s, (i < 4 ? -1 : 1) * (5.3 + (i % 4) * 0.62) * s, 0.22, i % 2 ? show : warm]);
  const lights = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), lens, spots.length), m4 = new THREE.Matrix4();
  spots.forEach(([x, y, z, r, c], i) => { lights.setMatrixAt(i, m4.makeScale(r * s * 0.6, r * s, r * s).setPosition(x, y, z)); lights.setColorAt(i, c); });
  lights.userData.dynamic = true; lights.frustumCulled = false; g.add(lights);
  extras.push({ material: lens, color: new THREE.Color(1, 1, 1), power: 4.5, idle: 0.5 });
  return { group: g, screen, extras, height: 10.2 * s, deckTop: 1.6 * s, deck: { along: x1 - 5 * s, width: 16 * s, depth: 10 * s } };
}
// What a big screen shows (screens.webp, both players side by side): while its stage plays, close-ups that cut to a split
// screen and slowly zoom, with a sweep of the show's colour over them; otherwise slow waves of that colour in the dark.
// One material for each colour, so every screen of a stage shares it. show: 0 or 1.
const pictures = new Map(), pictureTime = { value: 0 };
export function screenPicture(color, time = pictureTime.value) {
  pictureTime.value = time;
  if (pictures.has(color)) return pictures.get(color);
  const material = new THREE.MeshBasicMaterial({ map: SCREENS.value }), show = { value: 0 }, tint = { value: new THREE.Color(color) };
  material.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uTime: pictureTime, uShow: show, uTint: tint });
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uTime, uShow; uniform vec3 uTint;").replace("#include <map_fragment>", `{
  vec2 at = vMapUv - 0.5;
  float cut = floor(uTime / 5.5), run = fract(uTime / 5.5), kind = mod(cut, 4.0), beat = pow(1.0 - fract(uTime * 124.0 / 60.0), 3.0);
  // where the camera points in the picture, and how wide it looks
  vec3 shot = kind < 0.5 ? vec3(0.235, 0.68, 0.43) : kind < 1.5 ? vec3(0.5, 0.56, 0.97) : kind < 2.5 ? vec3(0.745, 0.64, 0.46) : vec3(0.5, 0.56, 0.97);
  float zoom = shot.z * (1.0 - 0.1 * (mod(cut, 2.0) < 0.5 ? run : 1.0 - run) - 0.008 * beat);
  vec2 p = shot.xy + at * vec2(zoom, zoom * 0.84375) + shot.z * vec2(0.008 * sin(uTime * 1.9), 0.007 * abs(sin(uTime * 3.246)));
  vec3 live = texture2D(map, p).rgb;
  live = live * live * 0.9 + live * 0.75;
  float sweep = pow(0.5 + 0.5 * sin(at.x * 3.0 - at.y * 1.6 + uTime * 0.9), 6.0);
  live += uTint * (0.1 + 0.34 * sweep + 0.12 * beat);
  if (shot.z > 0.9) live *= smoothstep(0.002, 0.004, abs(p.x - 0.5));
  float wave = 0.5 + 0.5 * sin(at.x * 5.0 + 1.4 * sin(at.y * 3.4 + uTime * 0.17) + uTime * 0.23);
  vec3 calm = mix(vec3(0.012, 0.016, 0.03), uTint * 0.42 + 0.02, wave * wave * smoothstep(0.75, 0.0, length(at)));
  vec3 led = mix(calm, live, uShow);
  // the cabinets it is built of, and from close by its rows of lamps
  vec2 cabinet = abs(fract(vMapUv * vec2(10.0, 6.0)) - 0.5), grid = vMapUv * vec2(320.0, 180.0), dots = abs(fract(grid) - 0.5);
  led *= 1.0 - 0.1 * step(0.492, max(cabinet.x, cabinet.y));
  led *= mix(1.25 - 1.6 * dot(dots, dots) * 2.0, 1.0, smoothstep(0.25, 0.6, max(fwidth(grid.x), fwidth(grid.y))));
  diffuseColor.rgb *= led;
}`);
  };
  const made = { material, show };
  pictures.set(color, made);
  return made;
}
// A big screen: a wall of LED panels, 16 by 9, hung in a gate of truss on a low platform, a line of speakers on either
// side of it. The audience is on its +x side. It takes 14 m across (z) and 2 m along x, and its stays and their blocks
// of ballast stand a little behind that.
const WALL_FACE = new THREE.PlaneGeometry(1, 1).rotateY(Math.PI / 2), WALL = { half: 5.12, low: 2.1, high: 7.86, top: 9.1 };
export function bigScreen(material) {
  const { half, low, high, top } = WALL, g = new THREE.Group(), alu = colored("#a9b0b5"), floor = 0.45;
  g.add(box(M.dark, -1, 0, -7, 1, floor - 0.06, 7), box(M.steel, -1.05, floor - 0.06, -7.05, 1.05, floor, 7.05));
  // the wall in its frame, and behind it the ribs that carry the panels
  g.add(box(M.dark, -0.12, low - 0.14, -half - 0.14, 0.2, high + 0.14, half + 0.14));
  for (let i = 0; i <= 5; i++) { const z = (i / 5 - 0.5) * 2 * half; g.add(box(alu, -0.24, low - 0.1, z - 0.04, -0.12, high + 0.5, z + 0.04, false)); }
  for (const y of [low + 1.4, low + 2.9, low + 4.4]) g.add(box(alu, -0.22, y - 0.04, -half, -0.12, y + 0.04, half, false));
  const face = new THREE.Mesh(WALL_FACE, material);
  face.position.set(0.215, (low + high) / 2, 0); face.scale.set(1, high - low, half * 2); face.userData.dynamic = face.userData.shared = true;
  g.add(face);
  // the gate: two towers and a beam of truss, and the hoists the wall hangs from
  for (const [y, x] of [[top - 0.5, -0.45], [top - 0.5, 0.05], [top, -0.45], [top, 0.05]]) g.add(box(alu, x - 0.045, y - 0.045, -7, x + 0.045, y + 0.045, 7));
  for (let i = 0; i < 14; i++) { const z = i - 7, u = i % 2; for (const x of [-0.45, 0.05]) g.add(bar(alu, [x, top - (u ? 0.5 : 0), z], [x, top - (u ? 0 : 0.5), z + 1], 0.05)); }
  for (const z of [-half + 0.8, 0, half - 0.8]) g.add(box(M.dark, -0.32, high + 0.1, z - 0.12, -0.08, high + 0.6, z + 0.12));
  for (const side of [-1, 1]) {
    const z = side * (half + 0.55);
    truss(g, alu, -0.2, z, floor, top + 0.15, 0.5);
    g.add(box(M.steel, -0.7, floor, z - 0.5, 0.3, floor + 0.08, z + 0.5));
    // the stays run down to blocks of ballast behind it
    for (const k of [-0.3, 0.3]) g.add(bar(alu, [-0.45, top - 2.2, z + k * 0.6], [-1.55, 0.75, z + k], 0.08));
    g.add(box(M.concrete, -2.05, 0, z - 0.75, -1.1, 0.8, z + 0.75), box(M.concrete, -1.95, 0.8, z - 0.65, -1.2, 1.35, z + 0.65));
    // the speakers: a line that hangs in a curve, and the low ones on the platform
    const s = side * (half + 1.42);
    g.add(box(M.steel, -0.25, top - 0.75, s - 0.05, 0.6, top - 0.66, s + 0.05));
    for (let i = 0; i < 8; i++) {
      const k = i / 7, m = box(M.dark, -0.3, -0.16, -0.44, 0.3, 0.16, 0.44);
      m.position.set(0.35 - k * k * 0.42, top - 0.95 - i * 0.345, s); m.rotation.z = 0.02 - k * k * 0.42; g.add(m);
    }
    for (let i = 0; i < 2; i++) g.add(box(M.dark, 0.05, floor + i * 0.62, s - 0.42, 0.95, floor + 0.58 + i * 0.62, s + 0.42));
  }
  // the cables down to the box that feeds it
  g.add(box(M.dark, -0.95, floor, -1.1, -0.35, floor + 1.1, 0.1));
  for (const z of [-0.8, -0.5, -0.2]) g.add(bar(M.dark, [-0.3, low + 0.4, z - 0.6], [-0.6, floor + 1.05, z], 0.06));
  return g;
}
// An upright lattice of truss, w thick, round (x, z) from y0 to y1.
function truss(g, mat, x, z, y0, y1, w) {
  const h = w / 2, n = Math.max(1, Math.round((y1 - y0) / 0.9)), l = (y1 - y0) / n;
  for (const [i, j] of [[-h, -h], [h, -h], [-h, h], [h, h]]) g.add(box(mat, x + i - 0.045, y0, z + j - 0.045, x + i + 0.045, y1, z + j + 0.045));
  for (let k = 0; k < n; k++) { const a = y0 + k * l, b = a + l, u = k % 2 ? h : -h; g.add(bar(mat, [x + h, a, z + u], [x + h, b, z - u], 0.05), bar(mat, [x + u, a, z + h], [x - u, b, z + h], 0.05), bar(mat, [x + u, a, z - h], [x - u, b, z - h], 0.05)); }
}
// Scaffolding against a wall that faces -x at x, from z = a to b and up to top: standards about every 2.4 m, ledgers
// every 2.2 m up, and a brace across every bay.
function scaffold(g, x, a, b, top) {
  const n = Math.max(1, Math.round((b - a) / 2.4)), w = (b - a) / n, levels = Math.max(1, Math.round(top / 2.2)), l = top / levels, tube = colored("#9ea6a8");
  for (let i = 0; i <= n; i++) g.add(box(tube, x - 0.2, 0, a + i * w - 0.06, x - 0.08, top, a + i * w + 0.06));
  for (let j = 1; j <= levels; j++) g.add(box(tube, x - 0.22, j * l - 0.06, a, x - 0.1, j * l + 0.06, b, false));
  for (let i = 0; i < n; i++) for (let j = 0; j < levels; j++) {
    const up = (i + j) % 2, z0 = a + i * w, z1 = z0 + w;
    g.add(bar(tube, [x - 0.16, j * l, up ? z0 : z1], [x - 0.16, (j + 1) * l, up ? z1 : z0], 0.07));
  }
}
// The yard behind one wing of a stage, from its back fence (x0) to the scrim (x1), on one side (-1 or 1) from a to b
// metres out from the middle: a concrete pad with a fence round it; against the back fence trucks, a container and the
// production office, as far as they fit; flight cases along the scrim.
const YARD = { truck: 15.4, container: 6.1, site_cabin: 6.1 }, CONTAINERS = ["#a44a35", "#3a6688"];
function backstage(g, x0, x1, side, a, b) {
  const z0 = side * (a - 0.8), z1 = side * (b + 0.6), lo = Math.min(z0, z1), hi = Math.max(z0, z1);
  g.add(box(colored("#b4ae9f"), x0, 0, lo, x1, 0.05, hi, false));
  g.add(box(M.fence, x0 - 0.03, 0, lo, x0 + 0.03, 2, hi, false), box(M.fence, x0, 0, z1 - 0.03, x1, 2, z1 + 0.03, false));
  g.add(box(M.steel, x0 - 0.05, 2, lo, x0 + 0.05, 2.08, hi, false), box(M.steel, x0, 2, z1 - 0.05, x1, 2.08, z1 + 0.05, false));
  const x = x0 + 2;
  let u = a;
  for (const name of side < 0 ? ["truck", "container", "site_cabin"] : ["site_cabin", "truck", "container"]) {
    if (u + YARD[name] > b) continue;
    const z = side * (u + YARD[name] / 2);
    if (name === "truck") g.add(model("truck", { at: [x, 0, z], turn: side * Math.PI / 2 }));
    else if (name === "container") g.add(model("container", { at: [x, 0, z], turn: Math.PI / 2, material: tinted(CONTAINERS[(side + 1) / 2]) }));
    else g.add(lit(model("site_cabin", { at: [x, 0, z], turn: Math.PI / 2 }), { x: 1.6, y: 2.3, z: 1.8, radius: 3, strength: 0.5, reach: 3 }));
    u += YARD[name] + 1;
  }
  if (x1 - x0 > 5.5) for (let v = a + (side < 0 ? 1 : 3); v + 2.6 < b; v += 6.5) g.add(model("flight_cases", { at: [x1 - 1.2, 0, side * (v + 1.3)], turn: Math.PI / 2 }));
}

// A row of crowd barriers of length l along x from the origin.
export function crowdBarrier(l) {
  const n = Math.max(1, Math.round(l / 2.5)), w = l / n, g = new THREE.Group();
  for (let i = 0; i < n; i++) g.add(model("barrier", { at: [(i + 0.5) * w, 0, 0], scale: [w / 2.5, 1, 1], shadow: false }));
  return g;
}

// A bridge railing piece of length l along x, centred on the origin.
export const railing = (l, shadow = false) => model("bridge_railing", { scale: [l / 2.5, 1, 1], shadow });

// The front-of-house tent out in the audience, the stage towards -x: a riser with the sound and light desks on it,
// their screens towards the engineers behind them, under a peaked canopy in the stage's colour on four posts, and a
// skirt of crowd barrier cloth round the riser.
const PEAK = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).translate(0, 0.5, 0);
export function soundDesk(color) {
  const canopy = new THREE.Mesh(PEAK, colored(color));
  canopy.position.set(0, 2.95, 0); canopy.scale.set(4.2, 1.3, 4.2); canopy.castShadow = canopy.receiveShadow = canopy.userData.shared = true;
  const g = group(box(colored("#4a453f"), -1.9, 0, -1.9, 1.9, 0.4, 1.9), box(M.dark, -1.95, 0, -1.95, 1.95, 0.32, 1.95),
    box(M.dark, -1.3, 0.4, -1.5, -0.5, 1.2, 1.5), box(colored("#3b3f46"), -1.35, 1.2, -1.55, -0.35, 1.28, 1.55),
    box(M.glass, -1.25, 1.28, -1.3, -1.15, 1.75, -0.2), box(M.glass, -1.25, 1.28, 0.2, -1.15, 1.75, 1.3),
    box(colored(color), -2.1, 2.62, -2.1, 2.1, 2.95, 2.1), canopy);
  for (const [x, z] of [[-1.9, -1.9], [1.9, -1.9], [-1.9, 1.9], [1.9, 1.9]]) g.add(post(M.steel, x, 0.4, z, 0.06, 2.25));
  return lit(g, { x: 0, y: 2.4, z: 0, radius: 2.8, strength: 0.6, reach: 3 });
}

// An entrance: scan lanes from the scan points (x = 0) out to the fence (x = length), lanes across z, and the gate
// over the opening at the fence, with signs in the colour of the entrance. Extra lanes the player paid for glow coral.
export function gate({ lanes, extra, length, color, opening: wide, id }) {
  const half = lanes * LANE / 2, g = new THREE.Group(), s = wide / 9.2;
  for (let i = 0; lanes && i <= lanes; i++) g.add(box(M.steel, 0.2, 0.9, i * LANE - half - 0.03, length, 1, i * LANE - half + 0.03, false), post(M.dark, 0, 0, i * LANE - half, 0.14, 1.2));
  for (let i = 0; i < lanes; i++) g.add(post(i >= lanes - extra ? M.coral : M.green, 0, 1.2, (i + 0.5) * LANE - half, 0.12, 0.12));
  const edge = wide / 2, trim = colored(color);
  if (lanes) {
    // Separate scan kiosks and green lane indicators, facing the public approach.
    for (let i = 0; i <= lanes; i++) {
      const z = i * LANE - half;
      g.add(box(M.steel, 0.1, 0, z - 0.13, 1.55, 1.12, z + 0.13),
        box(M.white, 0.1, 1.12, z - 0.16, 1.55, 1.2, z + 0.16),
        box(M.dark, 1.22, 1.2, z - 0.14, 1.5, 1.5, z + 0.14));
      if (i < lanes) {
        const c = z + LANE / 2;
        g.add(box(i >= lanes - extra ? M.coral : M.green, 0.04, 2.8, c - 0.44, 1.8, 3.03, c + 0.44),
          box(BULB, 0, 2.72, c - 0.3, 1.85, 2.81, c + 0.3, false));
      }
    }
    for (const z of [-half, half]) g.add(post(M.steel, 0.9, 0, z, 0.14, 3.15));
    g.add(box(trim, 0.02, 3.03, -half - 0.28, 1.82, 3.25, half + 0.28));
  } else if (id === "station") {
    // A through concourse with a clock above the opening. Leave the full width clear at ground level.
    const brick = colored(0x994e38, "brick"), x = length - 2;
    for (const sign of [-1, 1]) {
      const z = sign * (edge + 1.35);
      g.add(box(brick, x, 0, z - 1.35, length + 2, 6.8, z + 1.35),
        box(M.steel, x - 0.25, 6.8, z - 1.6, length + 2.25, 7.2, z + 1.6));
      for (const y of [1, 4]) g.add(box(WINDOW, x - 0.04, y, z - 0.8, x, y + 1.9, z + 0.8, false));
    }
    g.add(box(M.steel, x, 4.8, -edge, length + 2, 5.2, edge),
      box(trim, x - 0.15, 4, -edge, x + 0.2, 4.8, edge),
      box(brick, x, 5.2, -2, length + 1, 8.5, 2), box(M.steel, x - 0.2, 8.5, -2.2, length + 1.2, 8.8, 2.2));
    const dial = post(BULB, x - 0.1, 6.72, 0, 1.28, 0.16, 24);
    dial.rotation.z = Math.PI / 2;
    g.add(dial, bar(M.dark, [x - 0.2, 6.8, 0], [x - 0.2, 7.6, 0.5], 0.13), bar(M.dark, [x - 0.2, 6.8, 0], [x - 0.2, 7.15, -0.5], 0.15));
  } else if (["tram", "bus", "shuttle", "metro", "parkeren", "parking", "garage"].includes(id)) {
    const parking = ["parkeren", "parking", "garage"].includes(id);
    const x = length - 1;
    for (const sign of [-1, 1]) {
      const z = sign * edge;
      g.add(post(M.steel, x, 0, z, 0.14, 3.5), post(M.steel, x + 2.4, 0, z, 0.14, 3.5));
      if (!parking) g.add(box(M.glass, x, 0.4, z - 0.06, x + 2.4, 2.8, z + 0.06));
    }
    g.add(box(trim, x - 0.7, 3.3, -edge - 0.4, x + 3, 3.6, edge + 0.4),
      box(BULB, x - 0.6, 3.2, -edge, x - 0.4, 3.3, edge, false));
    if (parking) {
      for (const sign of [-1, 1]) g.add(car(sign + 2).translateX(x + 1).translateZ(sign * (edge + 1.5)));
    } else if (id === "metro") {
      for (const sign of [-1, 1]) g.add(bar(M.white, [x, 3.7, sign], [x + 2, 3.7, sign], 0.21), bar(M.white, [x + 2, 3.7, sign], [x + 0.8, 3.7, 0], 0.21));
    } else {
      g.add(box(M.wood, x - 0.3, 0.5, edge + 0.3, x + 0.3, 0.65, edge + 3.8));
      if (id === "tram") for (const offset of [1.4, 2.8]) g.add(box(M.steel, length + offset, 0.07, -edge - 4, length + offset + 0.12, 0.09, edge + 4, false));
    }
  } else if (["street", "camp", "finish", "rink", "market", "ferry", "bike"].includes(id)) {
    // Open streets and origins have no overhead ticket gate.
    for (const side of [-1, 1]) {
      const z = side * edge;
      g.add(post(M.steel, length, 0, z, 0.1, 4), box(trim, length - 0.1, 1.2, z - 0.42, length + 0.1, 4, z + 0.42));
      if (id === "finish") for (let i = 0; i < 6; i++) g.add(box(i % 2 ? M.white : M.dark, length - 0.15, 1 + i * 0.45, z - 0.45, length + 0.15, 1.45 + i * 0.45, z + 0.45));
    }
  } else {
    g.add(model("entrance_gate", { at: [length, 0, 0], scale: [s, 1, 1], turn: Math.PI / 2 }));
    for (const side of [-1, 1]) g.add(box(trim, length + side * 0.37 - 0.02, 4.42, -2.5 * s, length + side * 0.37 + 0.02, 4.92, 2.5 * s, false));
  }
  // a wide, calm pool over the lanes and the ground before the gate
  return lit(g, { x: length, y: 4.3, z: 0, at: [length * 0.6, 0], radius: length * 0.6 + 6, across: Math.max(7, wide * 0.7), strength: 0.7, color: 0xfff0d8, reach: 6 },
    ...[-1, 1].map(side => ({ x: length, y: 5.9, z: side * wide / 2, radius: 2, strength: 0.5, halo: 0.9, color: 0xfff0d8 })));
}

// A shelter tent over w by d (about 14 by 9), open on every side.
export function shelterTent(w, d) {
  return lit(group(box(M.wood, 0, 0, 0, w, 0.08, d, false), model("tent", { at: [w / 2, 0, d / 2], scale: [w / 14, 1, d / 9] })),
    { x: w / 2, y: 3, z: d / 2, radius: Math.max(w, d) * 0.6, strength: 0.5, reach: 4 });
}

// A first-aid post of 5 by 4 m, its door on the +z side.
export const firstAidTent = () => lit(model("first_aid"), { x: -0.9, y: 2.3, z: 2.6, radius: 4, strength: 0.8, color: COOL, reach: 4 });

// A metering gate across a lane l wide along z from the origin: the boom and its traffic light at the start.
export const meteringBoom = l => model("metering_gate", { at: [0, 0, l / 2], scale: [l / 4, 1, 1], turn: -Math.PI / 2 });
// The board on a pole beside a metering gate that says how many people an hour it lets through. Its face looks up and
// south, so it reads from above and from the evening's camera, whichever way the gate faces; site.js does not turn it.
const BOARD = new THREE.PlaneGeometry(2.4, 1.1), boards = new Map();
export function doseSign(perHour) {
  if (!boards.has(perHour)) {
    const c = document.createElement("canvas"), x = c.getContext("2d");
    c.width = 512; c.height = 236;
    x.fillStyle = "#17191e"; x.beginPath(); x.roundRect(0, 0, 512, 236, 34); x.fill();
    x.fillStyle = "#fbfaf4"; x.textAlign = "center"; x.font = "bold 118px system-ui, sans-serif"; x.fillText(fmt(perHour), 256, 128);
    x.fillStyle = "#f5c518"; x.font = "bold 54px system-ui, sans-serif"; x.fillText(L("per hour"), 256, 200);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    boards.set(perHour, new THREE.MeshBasicMaterial({ map, transparent: true }));
  }
  const board = new THREE.Mesh(BOARD, boards.get(perHour));
  board.userData.shared = true; board.position.set(0, 3.1, 0.25); board.rotation.x = -1.05;
  return group(post(M.dark, 0, 0, 0, 0.05, 2.75), board);
}

// A sign beside a path, its arrow pointing +x. Seen from straight above while building, a yellow arrow over it shows
// it as the map does (BUILD_ONLY).
export const BUILD_ONLY = 1;
const ARROW = (() => {
  const shape = (grow) => new THREE.Shape([[-1.2, -0.9], [0.9, -0.9], [1.5, -0.2], [0.9, 0.5], [-1.2, 0.5]].map(([x, z]) => new THREE.Vector2(x * grow, -z * grow - (grow - 1) * 0.2)));
  return [[shape(1.08), 2.9, M.dark], [shape(1), 2.93, M.yellow]].map(([s, y, mat]) => { const m = new THREE.Mesh(new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2).translate(0, y, 0), mat); m.userData.shared = true; m.layers.set(BUILD_ONLY); return m; });
})();
export const sign = () => group(model("sign"), ...ARROW.map(m => m.clone()));

// A lamp post with its lantern on top, over the edge of a path. Seen from straight above while building, a warm disc
// in a dark ring over it shows it as a lamp (TOP_ONLY: from the side it would float over the lantern).
export const TOP_ONLY = 2;
const LAMP_TOP = [[0.62, M.dark, 5.22], [0.45, new THREE.MeshBasicMaterial({ color: 0xffe6a6 }), 5.24]].map(([r, mat, y]) => { const m = new THREE.Mesh(new THREE.CircleGeometry(r, 16).rotateX(-Math.PI / 2).translate(0, y, 0), mat); m.userData.shared = true; m.layers.set(TOP_ONLY); return m; });
// When it stands out metres beside a path (along x, on the -z side), its pool lies across the path.
// Spread the same light along the path: softer centres, less of a dip between posts.
// Decorative lamps elsewhere keep their original, round pools.
export const lampPost = (out = 0) => lit(group(model("lamp_post"), ...LAMP_TOP.map(m => m.clone())), { x: 0, y: 4.78, z: 0, radius: out ? 7.1 : 5, strength: out ? 0.62 : 0.85, color: 0xffdcb4, halo: 0.8, reach: 6, ...out && { at: [0, -out * 0.65], across: out * 0.65 + 2 } });
// a string of party lights between two poles, from (0, 0) to (l, 0), sagging in the middle: big bulbs in warm white
// and colours on a dark wire, with a glow and a pool of light under three of them, so a string reads from the overview
export function lightString(l) {
  const pole = colored("#655645"), g = group(post(pole, 0, 0, 0, 0.1, 4.2, 6), post(pole, l, 0, 0, 0.1, 4.2, 6)), lights = [];
  const at = t => [t * l, 4.05 - 1.6 * t * (1 - t), 0], n = Math.max(4, Math.round(l / 0.7)), wires = Math.max(2, Math.round(l / 2));
  for (let i = 0; i < wires; i++) g.add(bar(M.dark, at(i / wires), at((i + 1) / wires), 0.04));
  for (let i = 1; i < n; i++) { const b = bulb(...at(i / n), 0.17); b.material = PARTY[i % PARTY.length]; g.add(b); }
  for (const t of [0.18, 0.5, 0.82]) { const [x, y] = at(t); lights.push({ x, y, z: 0, radius: 4.5, strength: 0.8, halo: 0.4, reach: 5 }); }
  return lit(g, ...lights);
}

// A shed of w by d on open ground, at most h to its eaves: a dark plinth, walls in one of a few farm colours, a pitched
// roof along its length, and on each long side a wide door between rows of windows. seed makes each its own.
const SHEDS = [["#8e3b2e", "planks", "#6b7177", "sheet"], ["#5d4a3a", "planks", "#8d887c", "sheet"], ["#cdc3a9", "plaster", "#9a4a35", "tiles"], ["#6c7d6a", "planks", "#5c636a", "slates"]];
export function shed(w, d, h, seed) {
  const g = new THREE.Group(), [walls, made, tiles, laid] = SHEDS[Math.abs(seed) % SHEDS.length], wall = colored(walls, made), alongX = w >= d;
  const L = alongX ? w : d, eave = Math.min(h, 3.4 + Math.min(w, d) * 0.12), door = Math.min(eave - 0.6, 3.4);
  g.add(box(wall, 0, 0, 0, w, eave, d), box(colored("#6a625a", "brick"), -0.04, 0, -0.04, w + 0.04, 0.45, d + 0.04, false));
  roof(g, colored(tiles, laid), wall, 0, 0, w, d, eave, 0.42);
  // the long sides, as [x, z, turn] of their start and which way along they run
  for (const [x, z, turn] of alongX ? [[0, -0.03, Math.PI], [0, d + 0.03, 0]] : [[-0.03, 0, -Math.PI / 2], [w + 0.03, 0, Math.PI / 2]]) {
    const at = u => alongX ? [u, z] : [x, u];
    g.add(alongX ? box(colored("#4a3a2c", "planks"), L / 2 - 1.7, 0, z - 0.04, L / 2 + 1.7, door, z + 0.04, false) : box(colored("#4a3a2c", "planks"), x - 0.04, 0, L / 2 - 1.7, x + 0.04, door, L / 2 + 1.7, false));
    for (let u = 1.6; u < L - 1.2; u += 2.6) if (Math.abs(u - L / 2) > 2.6) g.add(shape(PANES[(u * 7 + seed & 7) + (u * 3 & 1) * 16], M.pane, ...[at(u)[0], 1.3, at(u)[1]], 1.1, 1.3, 1, turn));
  }
  return g;
}

// ---------- the city: blocks of houses ----------
// A pitched roof over a unit square, its ridge along z at height 1: the two slopes, and the two gable ends.
const SLOPES = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([
  -0.5, 0, 0.5, 0, 1, 0.5, 0, 1, -0.5, -0.5, 0, 0.5, 0, 1, -0.5, -0.5, 0, -0.5,
  0.5, 0, -0.5, 0, 1, -0.5, 0, 1, 0.5, 0.5, 0, -0.5, 0, 1, 0.5, 0.5, 0, 0.5], 3));
SLOPES.computeVertexNormals();
const GABLES = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([
  -0.5, 0, 0.5, 0.5, 0, 0.5, 0, 1, 0.5, 0.5, 0, -0.5, -0.5, 0, -0.5, 0, 1, -0.5], 3));
GABLES.computeVertexNormals();
// a window: a unit square standing on the origin, facing +z. PANES: the same, each with its number in the coordinates
// for LOOK_PANE in look.js: 0 to 15 windows, 16 to 31 lit ones, 32 to 47 front doors, 48 to 63 shop fronts.
const PANE = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
const PANES = Array.from({ length: 64 }, (_, i) => { const g = PANE.clone(), u = g.attributes.uv; for (let k = 0; k < 4; k++) u.setX(k, u.getX(k) + 2 * i); return g; });
const shape = (geometry, mat, x, y, z, sx, sy, sz, turn = 0) => {
  const m = unit(geometry, mat, geometry.type !== "PlaneGeometry");
  m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.y = turn;
  return m;
};
const FACADES = [["#a0583c", "brick"], ["#7a4434", "brick"], ["#b08a5c", "brick"], ["#e3d7bd", "plaster"], ["#ece8df", "plaster"], ["#a7a39a", "plaster"], ["#cdb48e", "plaster"], ["#8c5a46", "brick"]];
const ROOFS = [["#9c4a32", "tiles"], ["#3e4650", "slates"], ["#6b5a4e", "tiles"], ["#7d3b2b", "tiles"], ["#33383d", "slates"], ["#8a6a52", "tiles"]];
const STOREY = 3.1;
// A city block of w by d whose eaves stand at least h high: houses along its edges round a garden when it is deep
// enough, else one row; each house its own width, height, colour and roof, with windows on the street (some of them
// lit at night) unless panes is false. seed makes each block its own.
export function cityBlock(w, d, h, seed, panes = true) {
  let k = Math.abs(seed) * 9301 + 49297;
  const rnd = () => (k = (k * 9301 + 49297) % 233280) / 233280;
  const pick = list => list[Math.floor(rnd() * list.length)];
  const g = new THREE.Group(), deep = 9 + rnd() * 2;
  // the rows: [x0, z0, x1, z1] and whether its long side runs along x
  const rows = Math.min(w, d) >= 24
    ? [[0, 0, w, deep], [0, d - deep, w, d], [0, deep, deep, d - deep], [w - deep, deep, w, d - deep]]
    : [[0, 0, w, d]];
  if (rows.length > 1) {
    g.add(box(colored("#9fae7c"), deep, 0, deep, w - deep, 0.12, d - deep, false));
    for (let i = 0; i < 3; i++) g.add(post(colored("#4f6b3a"), deep + 3 + rnd() * (w - 2 * deep - 6), 0.1, deep + 3 + rnd() * (d - 2 * deep - 6), 1.2 + rnd(), 1.6 + rnd(), 7));
  }
  for (const [x0, z0, x1, z1] of rows) {
    const alongX = x1 - x0 >= z1 - z0, len = alongX ? x1 - x0 : z1 - z0;
    for (let a = 0; a < len - 0.5;) {
      let b = Math.min(len, a + 5.5 + rnd() * 4.5);
      if (len - b < 4) b = len;
      const r = alongX ? [x0 + a, z0, x0 + b, z1] : [x0, z0 + a, x1, z0 + b];
      house(...r, h + Math.floor(rnd() * 3) * 1.2);
      a = b;
    }
  }
  function house(x0, z0, x1, z1, eave) {
    const hw = x1 - x0, hd = z1 - z0, wall = colored(...pick(FACADES)), roof = colored(...pick(ROOFS)), flat = rnd() < 0.18;
    g.add(box(wall, x0, 0, z0, x1, eave, z1));
    if (flat) {
      g.add(box(colored("#8d877c"), x0 + 0.25, eave, z0 + 0.25, x1 - 0.25, eave + 0.1, z1 - 0.25, false), box(wall, x0, eave, z0, x1, eave + 0.6, z0 + 0.25), box(wall, x0, eave, z1 - 0.25, x1, eave + 0.6, z1),
        box(wall, x0, eave, z0, x0 + 0.25, eave + 0.6, z1), box(wall, x1 - 0.25, eave, z0, x1, eave + 0.6, z1));
      if (hw > 4 && hd > 4) g.add(box(M.concrete, x0 + hw * 0.3, eave, z0 + hd * 0.4, x0 + hw * 0.3 + 1.6, eave + 1.1, z0 + hd * 0.4 + 1.2));
    } else {
      // the ridge runs across the narrower side, as the gable of a canal house faces the street
      const ridgeZ = hw <= hd, span = ridgeZ ? hw : hd, length = ridgeZ ? hd : hw, rise = span * (0.42 + rnd() * 0.2), turn = ridgeZ ? 0 : Math.PI / 2;
      g.add(shape(SLOPES, roof, (x0 + x1) / 2, eave, (z0 + z1) / 2, span + 0.5, rise, length + 0.3, turn), shape(GABLES, wall, (x0 + x1) / 2, eave, (z0 + z1) / 2, span, rise, length, turn));
      if (rnd() < 0.4) g.add(box(colored("#8a5a46", "brick"), x0 + hw * 0.7, eave, z0 + hd * 0.3, x0 + hw * 0.7 + 0.7, eave + rise * 0.8 + 0.8, z0 + hd * 0.3 + 0.7));
    }
    // windows on the sides that face the street
    if (!panes) return;
    const floors = Math.max(1, Math.floor((eave - 1) / STOREY));
    for (const [on, ax, az, l, turn] of [[z0 === 0, x0, z0, hw, Math.PI], [z1 === d, x0, z1, hw, 0], [x0 === 0, x0, z0, hd, -Math.PI / 2], [x1 === w, x1, z0, hd, Math.PI / 2]]) {
      if (!on) continue;
      const n = Math.max(1, Math.floor((l - 0.8) / 2.1)), out = 0.03, alongX = turn === Math.PI || turn === 0, id = () => Math.floor(rnd() * 16);
      const put = (geometry, u, y, w, h) => g.add(shape(geometry, M.pane, alongX ? ax + u : ax + (turn > 0 ? out : -out), y, alongX ? az + (turn ? -out : out) : az + u, w, h, 1, turn));
      const shop = rnd() < 0.3, door = Math.floor(rnd() * n);
      for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) {
        const u = (i + 0.5) * l / n;
        if (f || !shop && i !== door) put(PANES[id() + (rnd() < 0.35 ? 16 : 0)], u, 1.1 + f * STOREY, 1.15, 1.7);
      }
      // on the street a shop front with its door beside it, or the front door
      if (shop) { put(PANES[48 + id()], l / 2 + 0.55, 0.12, l - 2.1, 2.6); put(PANES[32 + id()], 0.95, 0.05, 1.1, 2.55); }
      else put(PANES[32 + id()], (door + 0.5) * l / n, 0.05, 1.15, 2.55);
      // a moulding under the roof
      const [a, b, c, d2] = alongX ? [ax, az - (turn ? 0.16 : 0), ax + l, az + (turn ? 0 : 0.16)] : [ax - (turn > 0 ? 0 : 0.16), az, ax + (turn > 0 ? 0.16 : 0), az + l];
      g.add(box(colored("#d9d3c4", "plaster"), a, eave - 0.34, b, c, eave - 0.06, d2, false));
    }
  }
  return g;
}

// ---------- landmarks: the buildings a site gives a look of their own (look in terrains.js) ----------
// Each is made L long along x and S deep along z, from the origin, with eaves h high. A church has its tower at the
// x = 0 end, the others their front on the z = 0 side; landmark() turns that end or side towards the middle of the site.
const CONES = new Map();
// a pyramid (sides 4, r to its corners) or a cone standing on (x, y, z)
function spire(mat, x, y, z, r, h, sides = 4) {
  if (!CONES.has(sides)) CONES.set(sides, new THREE.ConeGeometry(1, 1, sides).rotateY(sides === 4 ? Math.PI / 4 : 0).translate(0, 0.5, 0));
  return shape(CONES.get(sides), mat, x, y, z, r, h, r);
}
// a pitched roof over x0..x1 by z0..z1 from height y, its ridge along the longer side and its gables in wall; returns its rise
function roof(g, mat, wall, x0, z0, x1, z1, y, pitch) {
  const alongX = x1 - x0 >= z1 - z0, span = alongX ? z1 - z0 : x1 - x0, length = alongX ? x1 - x0 : z1 - z0, turn = alongX ? Math.PI / 2 : 0, rise = span * pitch;
  g.add(shape(SLOPES, mat, (x0 + x1) / 2, y, (z0 + z1) / 2, span + 0.5, rise, length + 0.3, turn), shape(GABLES, wall, (x0 + x1) / 2, y, (z0 + z1) / 2, span, rise, length, turn));
  return rise;
}
// windows w by h from x0 to x1 on both long sides (z = 0 and z = S), at height y, about one per every metres
function windowRows(g, x0, x1, S, y, w, h, every) {
  const n = Math.max(1, Math.floor((x1 - x0) / every));
  for (let i = 0; i < n; i++) for (const [z, turn] of [[-0.03, Math.PI], [S + 0.03, 0]]) g.add(shape(PANES[16 + (i * 7 + S) % 16 | 0], M.pane, x0 + (i + 0.5) * (x1 - x0) / n, y, z, w, h, 1, turn));
}
const STONE = "#c2b59c", SLATE = "#7b858f", COPPER = "#6f9c86";

// A church: a tower with a spire, a nave with tall windows, a transept when it is long, and an apse at the far end.
function church(L, S, h) {
  const g = new THREE.Group(), stone = colored(STONE, "stone"), slate = colored(SLATE, "slates"), t = Math.min(S * 0.6, 9), a = Math.min(S * 0.36, 5), n0 = t - 0.3, n1 = L - a;
  g.add(box(stone, n0, 0, 0, n1, h, S));
  const rise = roof(g, slate, stone, n0, 0, n1, S, h, 0.75);
  if (L > 3 * S) { const c = n0 + (n1 - n0) * 0.62; roof(g, slate, stone, c - S * 0.4, 0, c + S * 0.4, S, h, 0.75); }
  windowRows(g, n0 + 1, n1 - 1, S, 1.8, 1.1, Math.max(2, Math.min(h - 3, 4.5)), 4);
  g.add(post(stone, n1, 0, S / 2, a, h, 8), spire(slate, n1, h, S / 2, a * 1.06, a, 8));
  // the tower: belfry openings and a clock near the top, and a copper spire
  const top = h + rise + 6, z0 = (S - t) / 2, z1 = (S + t) / 2;
  g.add(box(stone, 0, 0, z0, t, top, z1), box(stone, -0.2, top - 0.5, z0 - 0.2, t + 0.2, top, z1 + 0.2));
  for (const [x, z, turn] of [[t / 2, z0 - 0.03, Math.PI], [t / 2, z1 + 0.03, 0], [-0.03, S / 2, -Math.PI / 2], [t + 0.03, S / 2, Math.PI / 2]]) g.add(shape(PANE, M.glass, x, top - 4, z, t * 0.35, 2.6, 1, turn));
  g.add(box(M.white, -0.08, top - 7.2, S / 2 - 1, 0, top - 5.2, S / 2 + 1, false), box(M.darkWood, -0.05, 0, S / 2 - 1, 0.05, 3.4, S / 2 + 1, false));
  g.add(spire(colored(COPPER), t / 2, top, S / 2, t / 2 * Math.SQRT2, t * 2.2));
  return g;
}

// A town hall or cloth hall: steep roofs over stone wings round a courtyard (or one wing when it is shallow), and a
// belfry in the middle of the front with a clock, a lantern and a copper spire.
function civic(L, S, h) {
  const g = new THREE.Group(), stone = colored("#d6c7a6", "stone"), tiles = colored("#99543c", "tiles"), eave = h + 1, k = S >= 24 ? Math.min(11, S / 3) : S;
  const wings = k < S ? [[0, 0, L, k], [0, S - k, L, S], [0, k, k, S - k], [L - k, k, L, S - k]] : [[0, 0, L, S]];
  if (k < S) g.add(box(colored("#b9b09c"), k, 0, k, L - k, 0.1, S - k, false), post(colored("#4f6b3a"), L / 2, 0.1, S / 2, 1.6, 2.2, 7));
  for (const [x0, z0, x1, z1] of wings) { g.add(box(stone, x0, 0, z0, x1, eave, z1)); roof(g, tiles, stone, x0, z0, x1, z1, eave, 0.6); }
  for (let y = 1.4; y < eave - 2; y += 3.4) windowRows(g, 0.6, L - 0.6, S, y, 1.2, 2, 3.2);
  const t = Math.min(k, 9) * 0.75, x0 = L / 2 - t / 2, x1 = L / 2 + t / 2, z0 = (k - t) / 2, z1 = (k + t) / 2, top = eave + k * 0.6 + 7, l = t * 0.35;
  g.add(box(stone, x0, 0, z0, x1, top, z1), box(tiles, x0 - 0.3, top, z0 - 0.3, x1 + 0.3, top + 0.4, z1 + 0.3));
  for (const z of [z0 - 0.05, z1]) g.add(box(M.white, L / 2 - 1.1, top - 3.4, z, L / 2 + 1.1, top - 1.2, z + 0.05, false));
  g.add(box(stone, L / 2 - l, top + 0.4, k / 2 - l, L / 2 + l, top + 4.4, k / 2 + l), spire(colored(COPPER), L / 2, top + 4.4, k / 2, l * 1.5, t * 1.4));
  return g;
}

// A railway station: a brick front building with a clock tower at one end, and behind it a train shed under a vaulted
// roof of glass and steel.
const VAULT = new THREE.CylinderGeometry(1, 1, 1, 18, 1, true, 0, Math.PI).rotateZ(Math.PI / 2);
const SHED = new THREE.MeshStandardMaterial({ color: 0x9fb0b8, side: THREE.DoubleSide });
function station(L, S, h) {
  const g = new THREE.Group(), brick = colored("#9a5440", "brick"), f = Math.min(8, S * 0.3), wall = 4.5, span = S - f, rise = span * 0.32;
  g.add(box(brick, 0, 0, 0, L, h + 1, f));
  roof(g, colored(SLATE, "slates"), brick, 0, 0, L, f, h + 1, 0.5);
  for (let y = 1.6; y < h - 1; y += 3.4) windowRows(g, 1, L - 1, f, y, 1.6, 2.2, 3.4);
  g.add(box(brick, 0, 0, f, 0.5, wall, S), box(brick, L - 0.5, 0, f, L, wall, S), box(brick, 0, 0, S - 0.5, L, wall, S));
  g.add(shape(VAULT, SHED, L / 2, wall, f + span / 2, L, rise, span / 2));
  for (let x = 2; x < L - 1; x += 4.5) g.add(shape(VAULT, M.steel, x, wall + 0.04, f + span / 2, 0.3, rise + 0.04, span / 2 + 0.04));
  const t = 5, top = h * 1.4 + 8, x0 = L * 0.12;
  g.add(box(brick, x0, 0, 0.5, x0 + t, top, 0.5 + t), box(M.white, x0 + t / 2 - 1, top - 3.2, 0.45, x0 + t / 2 + 1, top - 1.2, 0.5, false));
  g.add(spire(colored(SLATE, "slates"), x0 + t / 2, top, 0.5 + t / 2, t / 2 * Math.SQRT2 * 1.05, t * 1.1));
  return g;
}

// Stone walls with battlements, round towers with pointed roofs at the corners when it is deep enough, and a roof
// when it is a building rather than a wall or a gate: a city wall, a gate, the weigh house.
function fort(L, S, h) {
  const g = new THREE.Group(), stone = colored("#a99f8d", "stone"), m = 0.55;
  g.add(box(stone, 0, 0, 0, L, h, S));
  if (S >= 12) roof(g, colored(SLATE, "slates"), stone, 1, 1, L - 1, S - 1, h, 0.55);
  else {
    g.add(box(colored("#8e8576"), m, h, m, L - m, h + 0.05, S - m, false));
    for (const [x0, z0, x1, z1] of [[0, 0, L, m], [0, S - m, L, S], [0, 0, m, S], [L - m, 0, L, S]]) {
      const alongX = x1 - x0 > z1 - z0, l = alongX ? x1 - x0 : z1 - z0, n = Math.max(1, Math.round(l / 1.6));
      for (let i = 0; i < n; i++) { const u = (i + 0.25) * l / n, v = u + l / n / 2; g.add(alongX ? box(stone, x0 + u, h, z0, x0 + v, h + 1, z1) : box(stone, x0, h, z0 + u, x1, h + 1, z0 + v)); }
    }
  }
  if (S >= 6) {
    const r = Math.min(S * 0.32, 3.2), tower = h + 2.5;
    for (const x of [r * 0.6, L - r * 0.6]) for (const z of [r * 0.6, S - r * 0.6]) g.add(post(stone, x, 0, z, r, tower, 12), spire(colored(SLATE, "slates"), x, tower, z, r * 1.12, r * 1.7, 12));
  }
  return g;
}

// A grandstand behind the pitch, its front on the z = 0 side: rows of seats rising to the back, a back wall, and a light
// roof over the back three quarters.
function stand(L, S, h) {
  const g = new THREE.Group(), n = Math.max(1, Math.floor((S - 1) / TIER.depth)), pieces = Math.max(1, Math.round(L / 6)), w = L / pieces, top = n * TIER.rise + 1.5;
  for (let k = 0; k < n; k++) for (let i = 0; i < pieces; i++) g.add(model("grandstand", { at: [(i + 0.5) * w, k * TIER.rise, 0.2 + TIER.depth / 2 + k * TIER.depth], scale: [w / 6, 1, 1], turn: Math.PI }));
  g.add(box(M.concrete, 0, 0, S - 0.6, L, top, S), box(M.concrete, 0, 0, 0, 0.5, top, S), box(M.concrete, L - 0.5, 0, 0, L, top, S));
  g.add(box(colored("#dfe1df"), -0.3, top + 3, S * 0.25, L + 0.3, top + 3.3, S + 0.3), box(M.dark, -0.3, top + 3, S * 0.25 - 0.2, L + 0.3, top + 3.35, S * 0.25, false));
  return g;
}

// A finish gantry over the course: two posts, a red banner with a chequered band, and a chequered line on the ground.
function finish(L, S) {
  const g = new THREE.Group(), z = S / 2, black = colored("#17191e"), white = colored("#f4f1e6");
  for (const x of [0.1, L - 0.7]) g.add(box(white, x, 0, z - 0.3, x + 0.6, 5.4, z + 0.3));
  g.add(box(M.red, 0, 4.2, z - 0.25, L, 5.4, z + 0.25));
  const n = Math.round(L / 0.5);
  for (let i = 0; i < n; i++) for (const r of [0, 1]) {
    const x = i * L / n, mat = (i + r) % 2 ? white : black;
    g.add(box(mat, x, 4.25 + r * 0.25, z - 0.27, x + L / n, 4.5 + r * 0.25, z + 0.27, false), box(mat, x, 0.01, z - 0.5 + r * 0.5, x + L / n, 0.04, z + r * 0.5, false));
  }
  return g;
}

// Two rows of white beach huts back to back, each with a door and a roof in a colour of its own.
const HUTS = ["#e86f5a", "#f2c14e", "#5fb3c8", "#8fc77a", "#f4f1e6", "#d77fa1"];
function huts(L, S) {
  const g = new THREE.Group(), n = Math.max(1, Math.floor(L / 2.6)), w = L / n;
  [[0, 2.8, 0], [S - 2.8, S, 1]].forEach(([z0, z1, row]) => {
    for (let i = 0; i < n; i++) {
      const x0 = i * w + 0.15, x1 = (i + 1) * w - 0.15, paint = colored(HUTS[(i * 2 + row * 3) % HUTS.length]);
      g.add(box(M.white, x0, 0, z0, x1, 2.3, z1), box(paint, x0 + w * 0.3, 0.1, row ? z1 : z0 - 0.04, x1 - w * 0.3, 1.9, row ? z1 + 0.04 : z0, false));
      roof(g, paint, M.white, x0, z0, x1, z1, 2.3, 0.55);
    }
  });
  return g;
}

// A sports hall: clad walls with a band in a club colour, a row of high windows, a low vaulted roof on ribs, and a glass
// entrance under a canopy in the middle of its front.
const HALF_DISC = new THREE.CircleGeometry(1, 18, 0, Math.PI).rotateY(Math.PI / 2);
const METAL = new THREE.MeshStandardMaterial({ color: 0xc9ced2, side: THREE.DoubleSide });
function sports(L, S, h) {
  const g = new THREE.Group(), clad = colored("#aeb9bf", "sheet"), club = colored("#2f6f9f"), eave = Math.min(h, 9), rise = S * 0.13;
  g.add(box(clad, 0, 0, 0, L, eave, S), box(club, -0.05, eave - 1.7, -0.05, L + 0.05, eave - 1.0, S + 0.05, false), box(colored("#5b6268"), -0.05, 0, -0.05, L + 0.05, 0.6, S + 0.05, false));
  windowRows(g, 1.5, L - 1.5, S, eave - 4.2, 2.4, 1.6, 3.1);
  g.add(shape(VAULT, METAL, L / 2, eave, S / 2, L + 0.6, rise, S / 2 + 0.3));
  for (const x of [-0.3, L + 0.3]) g.add(shape(HALF_DISC, METAL, x, eave, S / 2, 1, rise, S / 2 + 0.3));
  for (let x = 3; x < L - 1; x += 5) g.add(shape(VAULT, colored("#98a1a8"), x, eave + 0.03, S / 2, 0.25, rise + 0.04, S / 2 + 0.34));
  // the entrance: glass doors, a canopy on two posts, and the club colour over it
  g.add(box(M.glass, L / 2 - 5, 0, -0.06, L / 2 + 5, 3.2, 0, false), box(club, L / 2 - 6, 3.4, -3.2, L / 2 + 6, 3.75, 0), box(M.white, L / 2 - 4, eave - 3.6, -0.08, L / 2 + 4, eave - 2.2, 0, false));
  for (const x of [L / 2 - 5.6, L / 2 + 5.6]) g.add(post(M.steel, x, 0, -2.9, 0.12, 3.4));
  return lit(g, { x: L / 2, y: 3.2, z: -2, radius: 7, strength: 0.7, reach: 4 });
}

// A lifeguard post: a hut with a lookout on stilts over the beach, stairs up to it and a red and yellow flag.
function lifeguard(L, S) {
  const g = new THREE.Group(), deck = 2.6, hw = Math.min(L, 7) / 2, hd = Math.min(S, 5) / 2, x = L / 2, z = S / 2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(post(M.darkWood, x + sx * (hw - 0.3), 0, z + sz * (hd - 0.3), 0.14, deck));
  g.add(box(M.wood, x - hw, deck, z - hd, x + hw, deck + 0.2, z + hd), box(M.white, x - hw + 0.4, deck + 0.2, z - hd + 0.4, x + hw - 1.6, deck + 2.6, z + hd - 0.4));
  g.add(box(M.red, x - hw + 0.4, deck + 1.6, z - hd + 0.36, x + hw - 1.6, deck + 2.0, z + hd - 0.36, false));
  roof(g, M.red, M.white, x - hw + 0.2, z - hd + 0.2, x + hw - 1.4, z + hd - 0.2, deck + 2.6, 0.35);
  for (let i = 0; i < 6; i++) g.add(box(M.wood, x + hw + 0.2 + i * 0.45, deck - (i + 1) * deck / 7, z + hd - 1.3, x + hw + 0.65 + i * 0.45, deck - (i + 1) * deck / 7 + 0.12, z + hd - 0.3));
  g.add(post(M.white, x + hw - 0.8, deck + 0.2, z - hd + 0.8, 0.05, 4.8), box(M.red, x + hw - 0.75, deck + 4.2, z - hd + 0.78, x + hw + 0.65, deck + 4.6, z - hd + 0.82, false), box(M.yellow, x + hw - 0.75, deck + 3.8, z - hd + 0.78, x + hw + 0.65, deck + 4.2, z - hd + 0.82, false));
  return g;
}

export const EMBANKMENT = 4.2;   // how high a railway embankment is
// A railway embankment along x: grassy slopes up to a bed of ballast with a track, masts for the overhead wire, and a
// concrete abutment at each end.
function embankment(L, S, h) {
  const g = new THREE.Group(), top = Math.max(4, S * 0.54), slope = (S - top) / 2;
  const sides = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([
    0, 0, 0, L, h, slope, L, 0, 0, 0, 0, 0, 0, h, slope, L, h, slope,
    0, 0, S, L, 0, S, L, h, S - slope, 0, 0, S, L, h, S - slope, 0, h, S - slope,
    0, h, slope, L, h, S - slope, L, h, slope, 0, h, slope, 0, h, S - slope, L, h, S - slope], 3));
  sides.computeVertexNormals();
  const bank = new THREE.Mesh(sides, colored("#71874c")); bank.castShadow = bank.receiveShadow = true;
  g.add(bank, box(M.concrete, 0, 0, -0.1, 0.6, h + 0.25, S + 0.1), box(M.concrete, L - 0.6, 0, -0.1, L, h + 0.25, S + 0.1));
  track(g, L, S, h);
  return g;
}
// The track on top of an embankment or a rail bridge along x, h high, its middle at S / 2: ballast, sleepers, rails
// and a mast for the overhead wire every 30 m.
function track(g, L, S, h) {
  const z = S / 2;
  g.add(box(M.ballast, 0, h, z - 2, L, h + 0.3, z + 2, false));
  for (let x = 0.4; x < L; x += 0.9) g.add(box(M.sleeper, x - 0.13, h + 0.3, z - 1.25, x + 0.13, h + 0.4, z + 1.25, false));
  for (const s of [-0.72, 0.72]) g.add(box(M.steel, 0, h + 0.4, z + s - 0.05, L, h + 0.52, z + s + 0.05, false));
  for (let x = 6; x < L - 2; x += 30) g.add(post(M.steel, x, h, z - 2.4, 0.11, 6.2), box(M.steel, x - 0.06, h + 5.6, z - 2.4, x + 0.06, h + 5.75, z + 0.3, false));
  g.add(box(M.dark, 0, h + 5.5, z - 0.02, L, h + 5.54, z + 0.02, false));
}
// The bridge that carries a railway embankment over a passage L long along x, S wide: a deck on the abutments, its
// parapets, and the track; open underneath.
export function railBridge(L, S, h) {
  const g = group(box(M.concrete, 0, h - 0.9, 0, L, h, S), box(M.concrete, 0, h, 0, L, h + 1.1, 0.3), box(M.concrete, 0, h, S - 0.3, L, h + 1.1, S));
  track(g, L, S, h);
  return g;
}

const LANDMARKS = { church: [church, "end"], civic: [civic, "side"], station: [station, "side"], fort: [fort, "side"], stand: [stand, "side"], finish: [finish, "side"], huts: [huts, "side"],
  sports: [sports, "side"], lifeguard: [lifeguard, "side"], embankment: [embankment, "side"], hangar: [hangar, "side"], theatre: [theatre, "side"] };
// The landmark look over w by d with eaves h high, its tower end or front turned towards (vx, vz).
export function landmark(look, w, d, h, vx, vz) {
  const [make, toward] = LANDMARKS[look], alongX = w >= d, L = alongX ? w : d, S = alongX ? d : w, inner = make(L, S, h), g = new THREE.Group();
  inner.position.set(-L / 2, 0, -S / 2);
  const c = toward === "end" ? [-1, 0] : [0, -1], want = (toward === "end") === alongX ? [Math.sign(vx) || -1, 0] : [0, Math.sign(vz) || -1];
  g.rotation.y = [0, Math.PI / 2, Math.PI, -Math.PI / 2].find(a => Math.abs(c[0] * Math.cos(a) + c[1] * Math.sin(a) - want[0]) < 1e-6 && Math.abs(c[1] * Math.cos(a) - c[0] * Math.sin(a) - want[1]) < 1e-6);
  g.add(inner); g.position.set(w / 2, 0, d / 2);
  return g;
}

// A railway yard of w by d: ballast with tracks along z, seven metres apart.
export function railYard(w, d) {
  const g = group(box(M.ballast, 0, 0, 0, w, 0.12, d, false));
  for (let x = 3.5; x < w; x += 7) {
    for (let z = 0.6; z < d; z += 1.3) g.add(box(M.sleeper, x - 1.4, 0.12, z - 0.15, x + 1.4, 0.2, z + 0.15, false));
    for (const s of [-0.75, 0.75]) g.add(box(M.steel, x + s - 0.05, 0.2, 0, x + s + 0.05, 0.32, d, false));
  }
  return g;
}

// A train of three carriages along x, starting at the origin.
export function train() {
  const g = new THREE.Group();
  for (const at of [0, 12, 24]) {
    g.add(box(M.train, at, 0.4, -1.5, at + 11.4, 3.6, 1.5), box(M.white, at + 0.1, 3.6, -1.43, at + 11.3, 3.8, 1.43),
      box(M.steel, at + 2.8, 3.8, -0.84, at + 8.6, 4.12, 0.84), box(M.dark, at - 0.02, 1.9, -1.42, at + 11.42, 3, 1.42));
    for (const i of [0.55, 9.65]) g.add(box(M.yellow, at + i, 0.88, -1.52, at + i + 1.2, 3.3, 1.52));
    for (let i = 0; i < 5; i++) g.add(box(WINDOW, at + 2.1 + i * 1.5, 1.8, -1.53, at + 3.3 + i * 1.5, 3, 1.53, false));
  }
  return g;
}

// An exhibition hall over w by d in its own colour: walls of height h round it except where people come in (gaps:
// [[x0, z0, x1, z1]] of wall left out, each under a canopy), with a band of windows and a band of colour along the top,
// and a roof that only runs round the edge, on trusses, so the visitors inside stay in sight. A look gives it a
// silhouette of its own (PAVILIONS), with lamps round it.
export function hall(w, d, h, gaps, color, look) {
  const g = new THREE.Group(), t = 0.4, c = new THREE.Color(color), facade = colored(new THREE.Color(0xe9e1cf).lerp(c, 0.18).getHex());
  const band = colored(color), eave = colored(c.clone().multiplyScalar(0.62).getHex()), e = 2;
  const wall = (x0, z0, x1, z1) => {
    // cut the wall where a gap crosses it
    const cuts = gaps.filter(([gx0, gz0, gx1, gz1]) => gx0 < Math.max(x0, x1) + t && gx1 > Math.min(x0, x1) - t && gz0 < Math.max(z0, z1) + t && gz1 > Math.min(z0, z1) - t);
    const along = x0 === x1 ? 1 : 0, a0 = along ? z0 : x0, a1 = along ? z1 : x1, pieces = [[a0, a1]];
    for (const c of cuts) for (let i = pieces.length - 1; i >= 0; i--) {
      const [p0, p1] = pieces[i], c0 = along ? c[1] : c[0], c1 = along ? c[3] : c[2];
      if (c1 <= p0 || c0 >= p1) continue;
      pieces.splice(i, 1, ...[[p0, c0], [c1, p1]].filter(([q0, q1]) => q1 - q0 > 0.3));
    }
    // the box from a to b along the wall, from y0 to y1, from o0 to o1 out of its middle (out is away from the hall)
    const out = (x0 === 0 && along) || (z0 === 0 && !along) ? -1 : 1;
    const part = (mat, p0, p1, y0, y1, o0, o1) => along ? box(mat, x0 + out * o0, y0, p0, x0 + out * o1, y1, p1) : box(mat, p0, y0, z0 + out * o0, p1, y1, z0 + out * o1);
    for (const [p0, p1] of pieces) g.add(part(facade, p0, p1, 0, h - 1.1, -t / 2, t / 2), part(band, p0, p1, h - 1.1, h, -t / 2, t / 2 + 0.1), part(WINDOW, p0 + 0.6, p1 - 0.6, 1.5, h - 2, t / 2, t / 2 + 0.05));
  };
  wall(0, 0, w, 0); wall(0, d, w, d); wall(0, 0, 0, d); wall(w, 0, w, d);
  // the roof round the edge, and the trusses across the open middle
  g.add(box(eave, -0.3, h, -0.3, w + 0.3, h + 0.3, e), box(eave, -0.3, h, d - e, w + 0.3, h + 0.3, d + 0.3), box(eave, -0.3, h, e, e, h + 0.3, d - e), box(eave, w - e, h, e, w + 0.3, h + 0.3, d - e));
  for (let x = e + 4; x < w - e - 1; x += 6) g.add(box(M.steel, x - 0.12, h - 0.1, e, x + 0.12, h + 0.2, d - e, false));
  // a canopy over each way in, out from the wall it is in
  const doors = [];
  for (const [gx0, gz0, gx1, gz1] of gaps) {
    const x = (gx0 + gx1) / 2, z = (gz0 + gz1) / 2, side = [[z, 0, -1], [d - z, 0, 1], [x, -1, 0], [w - x, 1, 0]].sort((a, b) => Math.abs(a[0]) - Math.abs(b[0]))[0];
    const [, sx, sz] = side, wx = sx < 0 ? 0 : sx > 0 ? w : x, wz = sz < 0 ? 0 : sz > 0 ? d : z, ax = sz ? 3.8 : 0, az = sx ? 3.8 : 0;
    const ox = wx + sx * 2.8, oz = wz + sz * 2.8;
    doors.push([wx, wz, sx, sz]);
    g.add(box(band, Math.min(wx - ax, ox + ax), 3.1, Math.min(wz - az, oz + az), Math.max(wx + ax, ox - ax), 3.4, Math.max(wz + az, oz - az)));
    for (const k of [-1, 1]) g.add(post(M.steel, ox - sz * k * 3.5, 0, oz - sx * k * 3.5, 0.1, 3.1));
  }
  const lights = [{ x: w / 2, y: h, z: d / 2, radius: Math.max(w, d) * 0.55, strength: 0.45, reach: h + 2 }];
  if (look) {
    PAVILIONS[look](g, w, d, h, color, doors);
    for (const [x, z, r] of [[w / 2, -3, w], [w / 2, d + 3, w], [-3, d / 2, d], [w + 3, d / 2, d]]) lights.push({ x, y: 3, z, radius: r * 0.3, strength: 0.45, reach: h + 4 });
  }
  return lit(g, ...lights);
}

// What stands inside a hall of w by d whose doors are on the z = 0 side when doorLow, else on the z = d side: a tiled
// floor with an aisle from the door (laid by site.js), and seats facing a stage (seats), or stands with an exhibit on
// a platform and benches along the walls. Low, so the visitors standing among them stay in sight. door: where the
// aisle runs across x; layout: which way the stands are laid out (see below).
const CARPETS = ["#8c3b3b", "#3b5f8c", "#4f7a4a", "#8a7a5c", "#5d4a7a", "#a0643a", "#5f6670"];
export function hallInside(w, d, doorLow, seats, color, door, layout) {
  const g = new THREE.Group(), at = z => doorLow ? z : d - z;
  const z = (z0, z1) => [Math.min(at(z0), at(z1)), Math.max(at(z0), at(z1))];
  if (seats) {
    // the stage at the far wall, a screen over it, and rows of seats facing it
    const [s0, s1] = z(d - 9, d - 1), [w0, w1] = z(d - 1.4, d - 1.1);
    g.add(box(colored("#202d39"), w * 0.13, 0, s0, w * 0.87, 0.86, s1), box(colored("#44748b"), w * 0.18, 1.2, w0, w * 0.82, 5.2, w1), box(colored(color), w * 0.18, 5.2, w0, w * 0.82, 5.5, w1));
    const chair = colored("#476b73"), back = colored("#346574");
    for (let row = 0; row < 10; row++) for (const block of [-1, 1]) for (let seat = 0; seat < 13; seat++) {
      const x = w / 2 + block * (2.65 + seat * 1.27), c = d * 0.71 - row * 1.82 + 0.006 * (x - w / 2) ** 2;
      if (x < 1.5 || x > w - 1.5) continue;
      const [a0, a1] = z(c - 0.43, c + 0.43), [b0, b1] = z(c - 0.43 - 0.1, c - 0.43 + 0.1);
      g.add(box(chair, x - 0.45, 0, a0, x + 0.45, 0.44, a1), box(back, x - 0.45, 0.44, b0, x + 0.45, 0.9, b1, false));
    }
    return g;
  }
  // The stands, either side of the aisle from the door, laid out one of three ways: rows of booths back to back, a few
  // island stands, or booths along the walls round a large island. layout picks the way and also varies the sizes and
  // colours, so each hall of a site has its own. Distances along z (c) count from the door.
  let k = layout * 7919 + 17;
  const rnd = () => (k = (k * 9301 + 49297) % 233280) / 233280, pick = list => list[Math.floor(rnd() * list.length)];
  const tones = [color, "#326881", "#b05240", "#3f8a5a", "#c9a227", "#7a5aa8"], c0 = 7, c1 = d - 4, partition = colored("#efebe2");
  const sides = [[4, door - 3], [door + 3, w - 4]].filter(([x0, x1]) => x1 - x0 > 4);
  // a shell booth: carpet, a white back wall (on the edge back names) with a fascia in its colour, and a counter
  const booth = (x0, x1, b0, b1, back) => {
    const tone = colored(pick(tones)), [a0, a1] = z(b0, b1), across = back === "x0" || back === "x1";
    g.add(box(colored(pick(CARPETS)), x0 + 0.05, 0, a0 + 0.05, x1 - 0.05, 0.06, a1 - 0.05, false));
    if (across) { const x = back === "x0" ? x0 : x1; g.add(box(partition, x - 0.06, 0, a0, x + 0.06, 2.5, a1), box(tone, x - 0.08, 2.5, a0, x + 0.08, 2.8, a1, false)); }
    else { const [p0, p1] = z(b0 + (back === "b0" ? 0 : b1 - b0 - 0.12), b0 + (back === "b0" ? 0.12 : b1 - b0)); g.add(box(partition, x0, 0, p0, x1, 2.5, p1), box(tone, x0, 2.5, p0, x1, 2.8, p1, false)); }
    const mx = (x0 + x1) / 2, mc = (b0 + b1) / 2, [q0, q1] = z(mc - 0.3, mc + 0.3);
    g.add(box(tone, mx - 0.6, 0, q0, mx + 0.6, 1, q1));
  };
  // an island stand: a raised platform with a railing, an exhibit in its colour and a sign on a mast that reads from above
  const island = (x0, x1, b0, b1) => {
    const tone = colored(pick(tones)), [a0, a1] = z(b0, b1), mx = (x0 + x1) / 2, ma = (a0 + a1) / 2, ex = (x1 - x0) * 0.28, ez = (a1 - a0) * 0.22;
    g.add(box(colored(pick(CARPETS)), x0, 0, a0, x1, 0.22, a1, false), box(tone, mx - ex, 0.22, ma - ez, mx + ex, 1.1, ma + ez), box(colored("#2b3440"), mx - ex * 0.55, 1.1, ma - ez * 0.7, mx + ex * 0.45, 1.6, ma + ez * 0.7));
    for (const a of [a0, a1]) g.add(box(M.dark, x0 + 0.2, 0.9, a - 0.03, x1 - 0.2, 0.96, a + 0.03, false));
    g.add(post(M.steel, x1 - 1, 0.22, a1 - 1, 0.08, 4.2), box(tone, x1 - 2.2, 4.4, a1 - 2.2, x1 + 0.2, 4.6, a1 + 0.2, false));
  };
  if (layout % 3 === 0) {
    // rows of booths back to back, an aisle between the rows
    const size = 3 + Math.floor(rnd() * 2), pitch = 2 * size + 3;
    for (const [x0, x1] of sides) {
      const n = Math.floor((x1 - x0) / size), bw = (x1 - x0) / n;
      for (let c = c0; c + 2 * size <= c1; c += pitch) for (let i = 0; i < n; i++) booth(x0 + i * bw, x0 + (i + 1) * bw, c, c + size, "b1"), booth(x0 + i * bw, x0 + (i + 1) * bw, c + size, c + 2 * size, "b0");
    }
  } else if (layout % 3 === 1) {
    // a few island stands, each its own size
    for (const [x0, x1] of sides) for (let c = c0 + rnd() * 3; c < c1 - 6;) {
      const deep = Math.min(c1 - c, 6 + rnd() * 6), wide = Math.min(x1 - x0, 7 + rnd() * 7), x = x0 + rnd() * (x1 - x0 - wide);
      island(x, x + wide, c, c + deep);
      c += deep + 4 + rnd() * 3;
    }
  } else {
    // booths along the side walls and the far wall, facing in, round one large island
    const deep = 3;
    for (const [x0, x1] of sides) {
      const wall = x0 < door ? "x0" : "x1", bx0 = wall === "x0" ? x0 : x1 - deep, n = Math.max(1, Math.floor((c1 - deep - c0) / 3.5)), bl = (c1 - deep - c0) / n;
      for (let i = 0; i < n; i++) booth(bx0, bx0 + deep, c0 + i * bl, c0 + (i + 1) * bl, wall);
      const n2 = Math.max(1, Math.floor((x1 - x0) / 3.5)), bw = (x1 - x0) / n2;
      for (let i = 0; i < n2; i++) booth(x0 + i * bw, x0 + (i + 1) * bw, c1 - deep, c1, "b1");
      const ix0 = wall === "x0" ? x0 + deep + 3 : x0 + 1, ix1 = wall === "x0" ? x1 - 1 : x1 - deep - 3;
      if (ix1 - ix0 > 5 && c1 - deep - 3 - (c0 + 2) > 6) island(ix0, ix1, c0 + 2, c1 - deep - 3);
    }
  }
  // benches along the side walls, and banners in the hall's colour along the far wall
  for (const x of [2.6, w - 2.6]) for (const v of [0.3, 0.55, 0.8]) { const [a0, a1] = z(v * d - 1.9, v * d + 1.9); g.add(box(M.wood, x - 0.4, 0.4, a0, x + 0.4, 0.52, a1)); }
  for (let i = 0; i < 4; i++) {
    const x = (0.11 + i * 0.26) * w, [f0] = z(d - 3, d - 3);
    g.add(post(M.steel, x, 0, f0, 0.06, 4.6), box(colored(color), x + 0.1, 2.6, f0 - 0.04, x + 1.1, 4.4, f0 + 0.04, false));
  }
  return g;
}

// The stands round a pitch: grandstand sections of seven rows, tier behind tier, rising away from the pitch from the
// line stand ({ x0, y0, x1, y1 }) out to the field's edge; the corners are filled with plain steps. A wall goes round
// the outside, with floodlight masts at its corners.
const TIER = { depth: 5.6, rise: 3.44, tread: 0.8, step: 0.42, base: 0.5 };
const tiersOf = (stand, field) => ({ x: Math.floor((stand.x0 - field.x0) / TIER.depth), z: Math.floor((stand.y0 - field.y0) / TIER.depth) });
// The floor people stand on at (x, z): the row of the stand there, 0 on the pitch and round it.
export function standFloor(stand, field) {
  const tiers = tiersOf(stand, field);
  return (x, z) => {
    if (x < field.x0 || x > field.x1 || z < field.y0 || z > field.y1) return 0;
    const dx = Math.max(stand.x0 - x, x - stand.x1), dz = Math.max(stand.y0 - z, z - stand.y1), d = Math.max(dx, dz);
    if (d <= 0) return 0;
    const n = dx >= dz ? tiers.x : tiers.z, k = Math.floor(d / TIER.depth);
    if (k >= n) return n * TIER.rise;
    return k * TIER.rise + TIER.base + Math.min(6, Math.floor((d - k * TIER.depth) / TIER.tread)) * TIER.step;
  };
}
export function stands(stand, field) {
  const g = new THREE.Group(), tiers = tiersOf(stand, field), floor = standFloor(stand, field);
  // the four sides: [start, end] along the side, which way is out, the line of the first tier
  const sides = [
    { along: [stand.x0, stand.x1], out: [0, -1], at: stand.y0, n: tiers.z }, { along: [stand.x0, stand.x1], out: [0, 1], at: stand.y1, n: tiers.z },
    { along: [stand.y0, stand.y1], out: [-1, 0], at: stand.x0, n: tiers.x }, { along: [stand.y0, stand.y1], out: [1, 0], at: stand.x1, n: tiers.x },
  ];
  for (const { along: [a0, a1], out: [ox, oz], at, n } of sides) {
    const pieces = Math.max(1, Math.round((a1 - a0) / 6)), w = (a1 - a0) / pieces;
    for (let k = 0; k < n; k++) for (let i = 0; i < pieces; i++) {
      const u = a0 + (i + 0.5) * w, d = k * TIER.depth;
      // the model's rows rise towards -z and its front faces +z: turn its front towards the pitch
      g.add(model("grandstand", { at: [ox ? at + ox * d : u, k * TIER.rise, oz ? at + oz * d : u], scale: [w / 6, 1, 1], turn: Math.atan2(-ox, -oz) }));
    }
  }
  const out = { x0: stand.x0 - tiers.x * TIER.depth, x1: stand.x1 + tiers.x * TIER.depth, y0: stand.y0 - tiers.z * TIER.depth, y1: stand.y1 + tiers.z * TIER.depth };
  // the corners: plain steps at the same heights
  const pos = [], step = 0.8;
  for (const [x0, x1] of [[out.x0, stand.x0], [stand.x1, out.x1]]) for (const [z0, z1] of [[out.y0, stand.y0], [stand.y1, out.y1]]) {
    for (let x = x0; x < x1 - 0.01; x += step) for (let z = z0; z < z1 - 0.01; z += step) {
      const h = floor(x + step / 2, z + step / 2), xe = Math.min(x1, x + step), ze = Math.min(z1, z + step);
      pos.push(x, h, z, x, h, ze, xe, h, ze, x, h, z, xe, h, ze, xe, h, z);
    }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
  const corners = new THREE.Mesh(geo, M.seat); corners.receiveShadow = true;
  g.add(corners);
  const top = Math.max(tiers.x, tiers.z) * TIER.rise + 1, t = 0.6;
  g.add(box(M.concrete, out.x0 - t, 0, out.y0 - t, out.x1 + t, top, out.y0), box(M.concrete, out.x0 - t, 0, out.y1, out.x1 + t, top, out.y1 + t),
    box(M.concrete, out.x0 - t, 0, out.y0, out.x0, top, out.y1), box(M.concrete, out.x1, 0, out.y0, out.x1 + t, top, out.y1));
  const mid = (stand.y0 + stand.y1) / 2;
  for (const side of [-1, 1]) {
    const x = side < 0 ? stand.x0 + 4 : stand.x1 - 4, back = x + side * 1.5;
    for (const z of [mid - 3, mid + 3]) {
      g.add(post(M.white, x, 0, z, 0.09, 2.2), bar(M.white, [x, 2.2, z], [back, 0, z], 0.08));
    }
    g.add(bar(M.white, [x, 2.2, mid - 3], [x, 2.2, mid + 3], 0.18));
    for (let i = -10; i <= 10; i++) g.add(bar(M.fence, [x, 2.2, mid + i * 0.3], [back, 0, mid + i * 0.3], 0.035));
  }
  const lights = [];
  for (const [x, z] of [[out.x0, out.y0], [out.x1, out.y0], [out.x0, out.y1], [out.x1, out.y1]]) {
    g.add(post(M.steel, x, 0, z, 0.35, 24), box(M.white, x - 2, 24, z - 2, x + 2, 26, z + 2));
    lights.push({ x, y: 25, z, radius: 1, strength: 1, halo: 4, color: 0xe8f0ff });
  }
  // what the masts throw on the pitch and the stands: an even light from high up
  for (const u of [0.12, 0.5, 0.88]) for (const v of [0.22, 0.78])
    lights.push({ x: stand.x0 + u * (stand.x1 - stand.x0), y: 22, z: stand.y0 + v * (stand.y1 - stand.y0), radius: 24, strength: 0.75, color: 0xe8f0ff, reach: top + 4 });
  return lit(g, ...lights);
}

// A small drainage mill beside the festival meadow. The four stationary
// sails form a cross, with a timber frame behind the canvas.
export function windpump() {
  const green = colored(0x235449);
  const g = group(post(M.concrete, 0, 0, 0, 1.95, 0.75), post(M.darkWood, 0, 0.7, 0, 1.6, 3.25),
    post(M.white, 0, 3.95, 0, 1.66, 0.22), box(green, -1.32, 4.17, -1.35, 1.32, 6.8, 1.35),
    box(M.white, -1.48, 6.8, -1.45, 1.48, 7.03, 1.45), spire(M.dark, 0, 7.03, 0, 2.22, 1.48));
  for (const x of [-1.25, 1.25]) g.add(box(M.white, x - 0.06, 4.2, 1.35, x + 0.06, 6.82, 1.41));
  for (let i = 0; i < 4; i++) {
    const sail = group(box(M.darkWood, -0.11, 0, 0, 0.11, 5.85, 0.2),
      box(M.canvas, 0.1, 1.9, 0.03, 1, 5.8, 0.12), box(M.wood, 1, 1.86, 0, 1.08, 5.84, 0.18));
    for (let k = 0; k < 6; k++) sail.add(box(M.wood, -0.2, 1.84 + 0.78 * k, 0.12, 1.1, 1.91 + 0.78 * k, 0.18));
    sail.rotation.z = Math.PI * (0.25 + i * 0.5);
    sail.position.set(0, 6.18, 1.65);
    g.add(sail);
  }
  g.add(box(green, -0.36, 5.82, 1.35, 0.36, 6.54, 2.15), box(M.white, -0.19, 5.99, 2.15, 0.19, 6.37, 2.22));
  return g;
}

export function reeds(random) {
  const g = new THREE.Group();
  for (let i = 0; i < 22; i++) {
    const x = (random() - 0.5) * 2.4, z = (random() - 0.5) * 0.65;
    const tip = [x * 1.2, 0.55 + random() * 0.95, z * 1.7];
    g.add(bar(colored(i % 3 ? 0x788143 : 0xb5a460), [x, 0, z], tip, 0.075));
    if (i % 5 === 0) g.add(post(M.sleeper, tip[0], tip[1], tip[2], 0.06, 0.28, 5));
  }
  return g;
}

// An ambulance, 4.8 m long along x, with a blue light on the roof (its material blinks).
export function ambulance() {
  const light = box(new THREE.MeshBasicMaterial({ color: 0x3aa0ff }), 0.4, 2.3, -0.4, 1.0, 2.5, 0.4, false);
  const g = group(box(M.ambulance, -2.4, 0.3, -1.1, 2.4, 2.3, 1.1), box(M.yellow, -2.42, 1.0, -1.12, 1.0, 1.25, 1.12, false), box(M.red, -1.2, 1.4, -1.12, 0, 1.8, 1.12, false), light);
  return { group: g, light };
}

// ---------- the looks a terrain or a place asks for (look, decor and winter in terrains.js) ----------
const BALL = new THREE.IcosahedronGeometry(1, 1), FIR = new THREE.ConeGeometry(1, 1, 9).translate(0, 0.5, 0), NEEDLES = lambert(0x2f4a35);
const bulb = (x, y, z, r = 0.09) => { const m = unit(BALL, BULB, false); m.position.set(x, y, z); m.scale.setScalar(r); return m; };
// a plank from x0 to x1 across, sloping from (y0, z0) to (y1, z1), t thick
function sheet(mat, x0, x1, [y0, z0], [y1, z1], t) {
  const m = unit(UNIT_BOX, mat, true);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); m.scale.set(x1 - x0, t, Math.hypot(y1 - y0, z1 - z0)); m.rotation.x = Math.atan2(-(y1 - y0), z1 - z0);
  return m;
}
// the same along x: from (x0, y0) to (x1, y1), across z0..z1
function slab(mat, [x0, y0], [x1, y1], z0, z1, t) {
  const m = unit(UNIT_BOX, mat, true);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); m.scale.set(Math.hypot(x1 - x0, y1 - y0), t, z1 - z0); m.rotation.z = Math.atan2(y1 - y0, x1 - x0);
  return m;
}

// A string of bulbs on a thin wire from (0, y0, 0) to (l, y1, 0), sagging sag in the middle; a lamp every 6 m or so.
export function garland(l, y0, y1, sag = 0.5) {
  const g = new THREE.Group(), lights = [], at = t => [t * l, y0 + (y1 - y0) * t - 4 * sag * t * (1 - t), 0];
  const n = Math.max(2, Math.round(l / 0.55)), wires = Math.max(2, Math.round(l / 2)), k = Math.max(1, Math.round(l / 6));
  for (let i = 0; i < wires; i++) g.add(bar(M.dark, at(i / wires), at((i + 1) / wires), 0.03));
  for (let i = 1; i < n; i++) g.add(bulb(...at(i / n)));
  for (let i = 0; i < k; i++) { const [x, y] = at((i + 0.5) / k); lights.push({ x, y, z: 0, radius: 2.4, strength: 0.3, halo: 0.3, reach: y + 1 }); }
  return lit(g, ...lights);
}

// A Christmas tree h high: a trunk, three tiers of dark needles, a spiral of bulbs and a star on top.
export function christmasTree(h) {
  const r = h * 0.39, g = group(post(M.darkWood, 0, 0, 0, h * 0.035, h * 0.2));
  for (const [y, s, t] of [[0.12, 1, 0.5], [0.36, 0.76, 0.42], [0.58, 0.52, 0.42]]) g.add(shape(FIR, NEEDLES, 0, y * h, 0, r * s, t * h, r * s));
  // the bulbs on a spiral round the outside of the tiers, five times round
  for (let i = 0; i < 90; i++) {
    const t = i / 90, y = (0.15 + t * 0.8) * h, a = t * Math.PI * 10, tier = y / h < 0.36 ? [0.12, 1, 0.5] : y / h < 0.58 ? [0.36, 0.76, 0.42] : [0.58, 0.52, 0.42];
    const out = r * tier[1] * (1 - (y / h - tier[0]) / tier[2]) + 0.1;
    const x = Math.cos(a) * out, z = Math.sin(a) * out;
    if (i % 5 === 1) {
      const berry = h * 0.034;
      g.add(shape(BALL, colored("#ea4431"), x, y, z, berry, berry, berry));
    } else g.add(bulb(x, y, z, h * 0.021));
  }
  // Tilt the star towards the overhead camera so its silhouette reads at site scale.
  const star = screenOf(STAR, 0xffdc7c);
  star.position.y = h * 1.08; star.scale.setScalar(h * 0.18);
  star.rotation.set(-Math.PI / 3, -Math.PI / 2, 0);
  g.add(star);
  return lit(g, { x: 0, y: h * 0.4, z: 0, radius: r * 1.8, strength: 0.9, halo: 1.2, reach: h }, { x: 0, y: h + 0.2, z: 0, radius: 1, strength: 0.4, halo: 1.6, reach: 2 });
}

// Snow on what faces the sky: the roofs, spires, flat roofs and gardens under root take a white of their own colour.
const SNOWY = ["#8d877c", "#9fae7c", "#b9b09c", "#4f6b3a", "#71874c"], frosted = new Map(), SNOW = new THREE.Color(0xe6ebef);
export function frost(root) {
  const flat = new Set(SNOWY.map(hex => colored(hex))), cones = new Set(CONES.values());
  root.traverse(o => {
    if (!o.isMesh || !(o.geometry === SLOPES || cones.has(o.geometry) || flat.has(o.material))) return;
    if (!frosted.has(o.material)) { const m = o.material.clone(); m.color.lerp(SNOW, 0.6); frosted.set(o.material, m); }
    o.material = frosted.get(o.material);
  });
}

// The stages that are no rock stage (stage() with a look): a nativity scene and a choir. The same frame as stage().
const STAR = (() => {
  const pts = [];
  for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.42 : 1; pts.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r)); }
  return new THREE.ShapeGeometry(new THREE.Shape(pts)).rotateY(Math.PI / 2);
})();
const screenOf = (geometry, color) => {
  const m = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
  m.userData.dynamic = m.userData.shared = true;
  return m;
};
// An open speaking platform with a lectern or medal rostrum, flanked by banners.
function podium(width, depth, color, awards) {
  const paint = colored(color), x = depth / 2, g = group(box(M.steel, -x, 0, -9, x, 0.9, 9),
    box(M.wood, -x, 0.9, -9, x, 1, 9), box(M.white, -x, 1, -8, -x + 0.35, 5, 8));
  const screen = screenOf(UNIT_BOX, color);
  screen.position.set(-x + 0.4, 3.2, 0); screen.scale.set(0.1, 2.4, 14); g.add(screen);
  for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const z = side * (11 + k * (width / 2 - 13) / 2);
      g.add(post(M.white, 0, 0, z, 0.12, 7), box(k % 2 ? M.white : paint, -0.15, 2.4, z - 1, 0.15, 7, z + 1));
    }
    g.add(box(M.dark, x - 1.4, 1, side * 8 - 0.5, x - 0.4, 3.2, side * 8 + 0.5));
  }
  if (awards) {
    for (const [k, h] of [[-1, 0.55], [0, 0.85], [1, 0.35]]) {
      g.add(box(paint, -0.7, 1, k * 1.6 - 0.8, 0.7, 1 + h, k * 1.6 + 0.8),
        box(M.white, -0.7, 1 + h, k * 1.6 - 0.8, 0.7, 1.05 + h, k * 1.6 + 0.8));
    }
  } else g.add(box(paint, x - 0.5, 1, -0.6, x, 2.05, 0.6), box(M.dark, x - 0.58, 2.05, -0.67, x, 2.15, 0.67));
  return { group: g, screen, height: 5, deckTop: 1, deck: { along: 0, width: 16, depth } };
}

// A winter square replacing a solid block within the same footprint.
export function winterSquare(w, d, rink) {
  const g = group(box(M.darkWood, 0, 0, 0, w, 0.35, d));
  if (rink) {
    g.add(box(colored("#b1dfee"), 0.2, 0.35, 0.2, w - 0.2, 0.4, d - 0.2));
    for (const x of [0, w - 0.2]) g.add(box(M.white, x, 0.35, 0, x + 0.2, 1.4, d));
    for (const z of [0, d - 0.2]) g.add(box(M.white, 0, 0.35, z, w, 1.4, z + 0.2));
    g.add(box(M.red, w / 2 - 0.09, 0.4, 0, w / 2 + 0.09, 0.42, d));
    for (const x of [w / 4, w * 0.75]) g.add(box(M.door, x - 0.07, 0.4, 0, x + 0.07, 0.42, d));
    for (let i = 0; i < 24; i++) {
      const at = k => [w / 2 + 2.2 * Math.cos(k * Math.PI / 12), 0.43, d / 2 + 2.2 * Math.sin(k * Math.PI / 12)];
      g.add(bar(M.door, at(i), at(i + 1), 0.12));
    }
  } else {
    for (let i = 0; i < 4; i++) {
      g.add(chalet(i).translateX(0.8 + i * 4.65).translateY(0.35));
      const other = chalet(i + 2); other.position.set(w - 0.8 - i * 4.65, 0.35, d); other.rotation.y = Math.PI; g.add(other);
    }
    g.add(christmasTree(6).translateX(w / 2).translateZ(d / 2));
  }
  return g;
}

// A passenger ferry along z, with its boarding side towards -x.
export function ferry() {
  const g = group(box(M.train, -3.8, 0.1, -10, 3.8, 1.3, 10), box(M.white, -3.9, 1.3, -10.1, 3.9, 1.6, 10.1),
    box(M.white, -2.6, 1.6, -7, 2.6, 4.2, 7), box(WINDOW, -2.7, 2.4, -7.05, 2.7, 3.6, 7.05),
    box(M.train, -3, 4.2, -7.5, 3, 4.5, 7.5), box(M.white, -2.4, 4.5, -6.3, 2.4, 6.5, -3),
    box(M.glass, -2.45, 5.3, -6.4, 2.45, 6.1, -3), post(M.steel, 0, 4.5, 2, 0.12, 5),
    post(M.red, 0, 4.5, 5, 0.82, 2.8), post(M.dark, 0, 7.3, 5, 0.82, 0.55));
  for (const side of [-1, 1]) {
    for (let z = -7; z <= 7; z += 2) g.add(post(M.white, side * 2.65, 2.4, z, 0.08, 1.4));
    for (const z of [-8, 8]) g.add(post(M.coral, side * 2.9, 1.6, z, 0.45, 0.5));
  }
  return g;
}

export function bikeStand() {
  const g = new THREE.Group();
  for (let i = 0; i < 8; i++) {
    const z = i * 0.85;
    for (const x of [0, 1.2]) {
      const wheel = post(M.dark, x, 0, 0, 0.35, 0.08, 12);
      wheel.rotation.x = Math.PI / 2; wheel.position.set(x, 0.4, z); g.add(wheel);
      g.add(bar(i % 2 ? M.coral : M.door, [x, 0.4, z], [0.4, 1, z], 0.1));
    }
    g.add(bar(M.steel, [1.2, 0.4, z], [1.1, 1.23, z], 0.08), box(M.dark, 1.05, 1.2, z - 0.28, 1.15, 1.28, z + 0.28));
  }
  return g;
}
// A nativity scene: a low wooden deck, on it a stable of planks under a thatched roof with a manger in the straw, a
// star over it (its screen), hay bales and fir trees either side.
function stable(width, depth, color) {
  const x0 = -depth / 2, x1 = depth / 2, half = Math.min(width / 2, 12), deck = 0.5, plank = colored("#6b4a2e"), sx = x0 + 0.4, front = Math.min(x1 - 1.4, sx + 5), hw = 5;
  const g = group(box(M.wood, x0, 0, -half, x1, deck, half), box(M.darkWood, x1 - 0.12, 0, -half, x1 + 0.02, deck, half, false));
  g.add(box(plank, sx, deck, -hw, sx + 0.25, deck + 3.4, hw), box(colored("#d6b25e"), sx + 0.25, deck, -hw + 0.2, front + 0.4, deck + 0.05, hw - 0.2, false));
  for (const s of [-1, 1]) g.add(box(plank, sx, deck, s * hw - 0.12, sx + 2.6, deck + 2.9, s * hw + 0.12), post(M.darkWood, front, deck, s * hw, 0.14, 3));
  const rise = roof(g, colored("#8a7148"), plank, sx - 0.5, -hw - 0.6, front + 0.7, hw + 0.6, deck + 3, 0.45);
  g.add(box(M.wood, sx + 1.6, deck, -0.9, sx + 2.6, deck + 0.7, 0.9), box(colored("#e2c36e"), sx + 1.7, deck + 0.7, -0.8, sx + 2.5, deck + 0.8, 0.8, false));
  const star = screenOf(STAR, color), top = deck + 3 + rise + 1.4;
  star.position.set(front - 0.5, top, 0); star.scale.setScalar(1.1);
  g.add(star, post(M.darkWood, front - 0.6, deck + 3 + rise * 0.5, 0, 0.05, top - deck - 3 - rise * 0.5));
  for (const s of [-1, 1]) {
    for (const [a, b] of [[hw + 1, 0.2], [hw + 2.4, 1.1], [hw + 1.6, 2.2]]) g.add(box(colored("#cfa95a"), x0 + 0.6 + b, deck, s * a - 0.5, x0 + 1.8 + b, deck + 0.55, s * a + 0.5));
    for (let z = half + 2.5, i = 0; z < width / 2 - 1; z += 4.5, i++) g.add(shape(FIR, NEEDLES, x0 + 1.5 + (i % 2) * 2, 0, s * z, 1.5, 3.6 + (i % 3) * 0.9, 1.5));
  }
  const lights = [{ x: sx + 2.2, y: 3, z: 0, radius: 6, strength: 0.9, reach: 4 }, { x: front - 0.5, y: top, z: 0, radius: 1.2, strength: 0.4, halo: 1.6, reach: 2 }];
  for (const s of [-1, 1]) lights.push({ x: front, y: deck + 2.6, z: s * hw, radius: 3, strength: 0.6, halo: 0.6, reach: 3 });
  return { group: lit(g, ...lights), screen: star, height: 7, deckTop: deck, deck: { along: 0, width: 2 * hw, depth } };
}
// A choir stage: a wooden apron with risers in red carpet, a white back wall and an open frame in the stage's colour with
// a band of light along its front (its screen), a small speaker on a stand and a Christmas tree at either end.
function choir(width, depth, color) {
  const x0 = -depth / 2, x1 = depth / 2, hw = Math.min(width / 2 - 3, 11), carpet = colored("#7a2e2e"), g = new THREE.Group();
  g.add(box(M.wood, x0, 0, -hw - 1, x1, 0.4, hw + 1), box(M.darkWood, x1 - 0.1, 0, -hw - 1, x1 + 0.02, 0.4, hw + 1, false));
  for (let k = 0; k < 3; k++) g.add(box(carpet, x0 + 0.6, 0.4, -hw + 0.5 + k * 0.6, x1 - 2.1 - k * 1.25, 0.75 + k * 0.35, hw - 0.5 - k * 0.6));
  g.add(box(M.white, x0, 0.4, -hw - 1, x0 + 0.3, 5.4, hw + 1), box(colored(color), x0, 5.4, -hw - 1.6, x0 + 1, 5.75, hw + 1.6));
  for (const s of [-1, 1]) {
    const z = s * (hw + 1.3);
    g.add(post(M.steel, x1 - 1.7, 0.4, z, 0.1, 5), box(colored(color), x0, 5.4, z - 0.25, x1 - 1.4, 5.75, z + 0.25));
  }
  const band = screenOf(UNIT_BOX, color);
  band.position.set(x1 - 1.45, 5.55, 0); band.scale.set(0.12, 0.3, 2 * hw + 3.2);
  g.add(band, garland(2 * hw + 2, 0, 0, 0.35).translateX(x1 - 1.5).translateY(5.3).translateZ(-hw - 1));
  g.children.at(-1).rotation.y = -Math.PI / 2;
  for (const s of [-1, 1]) {
    g.add(post(M.dark, x1 - 0.7, 0.4, s * (hw + 0.2), 0.04, 1.8), box(M.dark, x1 - 0.95, 2.2, s * (hw + 0.2) - 0.3, x1 - 0.45, 2.9, s * (hw + 0.2) + 0.3));
    g.add(christmasTree(4.5).translateX(x1 - 2.2).translateZ(s * (hw + 3)));
  }
  return { group: lit(g, { x: 0, y: 5, z: 0, radius: hw, strength: 0.75, reach: 6 }), screen: band, height: 6, deckTop: 0.4, deck: { along: 0.5, width: 2 * hw, depth: depth - 1 } };
}

// ---------- a run's course (decor "course") ----------
// The closed course of a run along x from the origin, l long and 3.2 wide between crowd barriers: sponsor boards on
// the barriers, feather flags along it, an inflatable arch near its start and boards that count down the metres to
// the finish at l.
const SPONSORS = ["#c8261e", "#2f6fdc", "#d9a21b", "#2b8a8a"], countBoards = new Map();
const COUNT_BOARD = new THREE.PlaneGeometry(1.8, 0.9);
function countBoard(text) {
  if (!countBoards.has(text)) {
    const c = document.createElement("canvas"), x = c.getContext("2d");
    c.width = 256; c.height = 128;
    x.fillStyle = "#f4f1e6"; x.fillRect(0, 0, 256, 128); x.fillStyle = "#c8261e"; x.fillRect(0, 0, 256, 16); x.fillRect(0, 112, 256, 16);
    x.fillStyle = "#17191e"; x.textAlign = "center"; x.font = "bold 64px system-ui, sans-serif"; x.fillText(text, 128, 86);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    countBoards.set(text, new THREE.MeshStandardMaterial({ map }));
  }
  const board = new THREE.Mesh(COUNT_BOARD, countBoards.get(text));
  board.userData.shared = true; board.position.set(0, 2.4, 0); board.rotation.x = -0.9;
  return group(post(M.dark, -0.7, 0, 0, 0.04, 2.3), post(M.dark, 0.7, 0, 0, 0.04, 2.3), board);
}
export function course(l) {
  const g = new THREE.Group(), w = 1.6;
  for (const s of [-1, 1]) {
    g.add(crowdBarrier(l - 6).translateX(3).translateZ(s * w));
    for (let x = 3.2, i = 0; x + 2.2 < l - 3; x += 2.5, i++) if (i % 3 !== 2) g.add(box(colored(SPONSORS[(i + (s > 0 ? 1 : 0)) % SPONSORS.length]), x, 0.3, s * (w + 0.06) - 0.02, x + 2.2, 0.95, s * (w + 0.06) + 0.02, false));
    for (let x = 10 + (s > 0 ? 9 : 0), i = 0; x < l - 8; x += 18, i++) {
      const c = colored(SPONSORS[i % SPONSORS.length]), z = s * (w + 0.35);
      g.add(post(M.steel, x, 0, z, 0.03, 3.8), box(c, x + 0.03, 1.2, z - 0.02, x + 0.65, 3.6, z + 0.02, false));
    }
  }
  // the arch over the course near its start, in sponsor colours
  for (const s of [-1, 1]) g.add(post(colored(SPONSORS[1]), 5, 0, s * (w + 0.6), 0.5, 4.6, 12));
  g.add(box(colored(SPONSORS[1]), 4.5, 4.1, -w - 1.1, 5.5, 5.2, w + 1.1), box(M.white, 4.45, 4.35, -w - 0.4, 5.55, 4.95, w + 0.4, false));
  for (const left of [200, 100, 50]) if (left < l - 10) g.add(countBoard(`${left} m`).translateX(l - left).translateZ(-w - 0.3));
  return g;
}

// ---------- a park pond's fountain (decor "fountain") ----------
// A fountain in the middle of a pond: a round basin with a jet in the middle and eight arcs into it, and a ring of
// small jets round it r metres out. Lit from below at night.
const SPRAY = new THREE.MeshBasicMaterial({ color: 0xeaf4ff, transparent: true, opacity: 0.55, depthWrite: false });
export function fountain(r) {
  const g = group(post(M.concrete, 0, 0, 0, 6, 0.5, 32), post(colored("#4f8f96"), 0, 0.5, 0, 5.6, 0.02, 32), post(M.concrete, 0, 0.5, 0, 0.8, 0.9, 12));
  g.add(post(SPRAY, 0, 1.4, 0, 0.3, 9.5, 8), spire(SPRAY, 0, 7.4, 0, 2.2, 3.6, 10));
  const lights = [{ x: 0, y: 1, z: 0, radius: 9, strength: 1, halo: 1.8, color: 0xfff0d8, reach: 11 }];
  for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; g.add(bar(SPRAY, [Math.cos(a) * 5.4, 0.55, Math.sin(a) * 5.4], [Math.cos(a) * 1.8, 4.6, Math.sin(a) * 1.8], 0.16)); }
  // the ring: jets that arc in towards the middle
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6, x = Math.cos(a) * r, z = Math.sin(a) * r;
    g.add(bar(SPRAY, [x, 0.05, z], [x * 0.85, 3.4, z * 0.85], 0.14), bar(SPRAY, [x * 0.85, 3.4, z * 0.85], [x * 0.72, 1.4, z * 0.72], 0.12));
    lights.push({ x, y: 0.3, z, radius: 1.6, strength: 0.3, halo: 0.6, color: 0xfff0d8, reach: 3 });
  }
  g.traverse(o => { if (o.material === SPRAY) o.castShadow = false; });
  return lit(g, ...lights);
}

// ---------- pavilions: a hall with a silhouette of its own (look of a hall in terrains.js) ----------
// Each adds to g of the hall w by d with walls h high and its colour: only over the roof round the edge or outside
// the walls, so the visitors inside and every door stay in sight. doors: [x, z, sx, sz] per door, sx/sz outwards.
const GOLD = "#c9a45c", TIMBER = "#6a4a30";
const PAVILIONS = {
  // a wavy canopy along both long sides
  wave(g, w, d, h, color) {
    const n = Math.round(w / 1.5), s = w / n;
    for (const z of [-0.4, d - 0.1]) for (let i = 0; i < n; i++) {
      const x = i * s, top = h + 2.2 + 1.8 * Math.sin((x + s / 2) / w * Math.PI * 3);
      g.add(box(colored(color), x - 0.3, h + 0.3, z, x + s - 0.3, top, z + 0.5), box(WINDOW, x - 0.3, top, z - 0.02, x + s - 0.3, top + 0.12, z + 0.52, false));
    }
  },
  // two timber wings rising outwards over the short sides
  wings(g, w, d, h, color) {
    const wood = colored(TIMBER);
    for (const [a, b] of [[[2.5, h + 0.3], [-4, h + 6.5]], [[w - 2.5, h + 0.3], [w + 4, h + 6.5]]]) {
      g.add(slab(wood, a, b, -1, d + 1, 0.3), slab(colored(color), [b[0], b[1] - 0.25], [b[0] + Math.sign(b[0] - a[0]) * 0.5, b[1] - 0.25], -1, d + 1, 0.5));
      for (const z of [0, d / 2, d]) g.add(bar(wood, [b[0], 0, z], [b[0], b[1], z], 0.3));
    }
  },
  // stepped pyramids on the corners, in stone with a band in its colour
  pyramid(g, w, d, h, color) {
    const stone = M.wall;
    for (const x of [0, w]) for (const z of [0, d]) {
      [[3.4, 2.4], [2.6, 2.4], [1.8, 2.4], [1, 2]].reduce((y, [r, t]) => { g.add(box(stone, x - r, y, z - r, x + r, y + t, z + r)); return y + t; }, 0);
      g.add(box(colored(color), x - 3.45, 2.1, z - 3.45, x + 3.45, 2.4, z + 3.45, false));
    }
  },
  // thatched cones on the corners, as huts
  huts(g, w, d, h) {
    for (const x of [0, w]) for (const z of [0, d]) g.add(post(M.wood, x, 0, z, 3, h + 0.6, 12), spire(M.darkWood, x, h + 0.6, z, 4.2, 6.5, 12), box(WINDOW, x - 0.6, 1.2, z - 3.02, x + 0.6, 2.4, z + 3.02, false));
  },
  // a row of steep timber gables along both long sides
  gables(g, w, d, h, color) {
    const wood = colored(TIMBER), n = Math.max(2, Math.round(w / 6)), s = w / n;
    for (const [z0, z1] of [[-0.3, 2.2], [d - 2.2, d + 0.3]]) for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * s, z = (z0 + z1) / 2;
      g.add(shape(SLOPES, i % 2 ? wood : colored(color), x, h + 0.3, z, s, s * 1.1, z1 - z0 + 0.3), shape(GABLES, wood, x, h + 0.3, z, s - 0.1, s * 1.1, z1 - z0));
    }
  },
  // an open dome of golden ribs and rings over the hall, a lantern on top
  dome(g, w, d, h) {
    const gold = colored(GOLD), R = Math.min(w, d) / 2 - 0.5, top = R * 0.75, cx = w / 2, cz = d / 2, steps = 8, n = 16;
    const at = (t, a) => [cx + Math.cos(t) * R * Math.cos(a), h + Math.sin(t) * top, cz + Math.cos(t) * R * Math.sin(a)];
    for (let k = 0; k < n; k++) for (let i = 0; i < steps; i++) g.add(bar(gold, at(i / steps * Math.PI / 2, k / n * 2 * Math.PI), at((i + 1) / steps * Math.PI / 2, k / n * 2 * Math.PI), 0.3));
    for (const t of [0.42, 0.85]) for (let k = 0; k < n; k++) g.add(bar(gold, at(t, k / n * 2 * Math.PI), at(t, (k + 1) / n * 2 * Math.PI), 0.25));
    g.add(post(gold, cx, h + top - 0.2, cz, 1.4, 1.2, 12), spire(gold, cx, h + top + 1, cz, 1.5, 3, 12), box(WINDOW, cx - 1.42, h + top, cz - 1.42, cx + 1.42, h + top + 0.6, cz + 1.42, false));
  },
  // three white sails along the far side
  sails(g, w, d, h, color, doors) {
    const far = doors.some(([, z]) => z < d / 2) ? d : 0, z0 = far ? d - 2.2 : -0.2, z1 = far ? d + 0.2 : 2.2;
    for (const [u, tall] of [[0.25, 13], [0.5, 17], [0.75, 14]]) {
      const x = w * u;
      g.add(slab(METAL, [x - 6, h + 0.3], [x + 1, h + tall], z0, z1, 0.25), slab(METAL, [x + 1, h + tall], [x + 5, h + 0.3], z0, z1, 0.25));
    }
    g.add(box(colored(color), 0, h + 0.3, far - 0.3, w, h + 0.9, far + 0.3));
  },
  // a portal of timber beams before each door, its top beam reaching out past the posts, a lantern under it
  portal(g, w, d, h, color, doors) {
    const red = colored(color), dark = M.dark, top = h + 2;
    for (const [x, z, sx, sz] of doors) {
      const t = group(post(red, 0, 0, -4.6, 0.32, top), post(red, 0, 0, 4.6, 0.32, top), box(red, -0.3, top - 1.6, -5.4, 0.3, top - 1.1, 5.4),
        box(dark, -0.45, top, -6.6, 0.45, top + 0.55, 6.6), box(dark, -0.45, top + 0.3, -7.3, 0.45, top + 0.9, -6.3), box(dark, -0.45, top + 0.3, 6.3, 0.45, top + 0.9, 7.3),
        box(WINDOW, -0.3, top - 2.7, -0.3, 0.3, top - 1.7, 0.3, false));
      t.position.set(x + sx * 6.5, 0, z + sz * 6.5); t.rotation.y = -Math.atan2(sz, sx);
      g.add(t);
    }
  },
};

// A hangar: an arched hall of corrugated metal on low walls, its front on the z = 0 side with wide doors open on a
// dark inside, a row of lights over them and ribs over the vault.
function hangar(L, S) {
  const g = new THREE.Group(), wall = 2.5, rise = L * 0.3, rib = colored("#8e979c");
  g.add(box(rib, 0, 0, 0, L, wall, S), shape(VAULT, METAL, L / 2, wall, S / 2, S, rise, L / 2, Math.PI / 2));
  for (const z of [0, S]) g.add(shape(HALF_DISC, METAL, L / 2, wall, z, 1, rise, L / 2, Math.PI / 2));
  for (let z = 3; z < S - 1; z += 5) g.add(shape(VAULT, rib, L / 2, wall + 0.04, z, 0.35, rise + 0.06, L / 2 + 0.06, Math.PI / 2));
  const top = wall + rise * 0.62;
  g.add(box(M.dark, L * 0.2, 0, -0.08, L * 0.8, top, -0.02, false), box(WINDOW, L * 0.2, top + 0.4, -0.12, L * 0.8, top + 0.8, -0.06, false));
  return lit(g, { x: L / 2, y: 6, z: -5, radius: L * 0.3, strength: 0.6, reach: 7 });
}
// A theatre: a stone house under a low roof, a tall fly tower at the back and a portico of columns under a pediment
// on its front (z = 0), with tall lit windows.
function theatre(L, S, h) {
  const g = new THREE.Group(), stone = colored("#d8cdb4", "stone"), slate = colored(SLATE, "slates"), p0 = L * 0.3, p1 = L * 0.7, top = h * 0.8, n = 6;
  g.add(box(stone, 0, 0, 0, L, h, S), box(stone, L * 0.22, 0, S * 0.45, L * 0.78, h * 1.9, S));
  roof(g, slate, stone, 0, 0, L, S * 0.45, h, 0.22);
  windowRows(g, 1, L - 1, S, h * 0.35, 1.3, h * 0.4, 4.5);
  g.add(box(stone, p0 - 0.6, 0, -4, p1 + 0.6, 0.6, 0), box(stone, p0 - 0.6, top, -4, p1 + 0.6, top + 1, 0));
  for (let i = 0; i <= n; i++) g.add(post(M.white, p0 + i * (p1 - p0) / n, 0.6, -3, 0.45, top - 0.6, 12));
  g.add(shape(GABLES, stone, (p0 + p1) / 2, top + 1, -2, p1 - p0 + 1.2, 3, 4), shape(SLOPES, slate, (p0 + p1) / 2, top + 1, -2, p1 - p0 + 1.6, 3, 4.3));
  return lit(g, { x: L / 2, y: 5, z: -6, radius: L * 0.3, strength: 0.8, reach: 7 });
}

// ---------- what gives a site its own place (scenery and the harbour ground in terrains.js) ----------
// Shipping containers that fill w by d from the origin, up to high on each other. No red: that means danger on the map.
const BOXES = ["#2f6f73", "#3a6688", "#b98a35", "#8a9296", "#5e6a48", "#8a5a42", "#d0c8b4"].map(hex => [hex, "sheet"]);
export function containers(w, d, high, seed) {
  const g = new THREE.Group(), alongX = w >= d, L = alongX ? w : d, S = alongX ? d : w, n = Math.max(1, Math.round(L / 9)), rows = Math.max(1, Math.round(S / 2.7)), l = L / n, s = S / rows;
  for (let i = 0; i < n; i++) for (let j = 0; j < rows; j++) {
    const k = seed + i * 5 + j * 3, up = 1 + (k * 7 + i * j) % high;
    for (let y = 0; y < up; y++) {
      const [a0, b0, a1, b1] = [i * l + 0.12, j * s + 0.08, (i + 1) * l - 0.12, (j + 1) * s - 0.08], mat = colored(...BOXES[(k + y * 4) % BOXES.length]);
      g.add(alongX ? box(mat, a0, y * 2.6, b0, a1, y * 2.6 + 2.5, b1) : box(mat, b0, y * 2.6, a0, b1, y * 2.6 + 2.5, a1));
    }
  }
  return g;
}
// What stands outside the fence of one site only, each w by d from its origin.
export const SIGHTS = {
  barn: (w, d) => shed(w, d, 9, 0),
  silo: w => group(post(colored("#b9c0bf", "sheet"), w / 2, 0, w / 2, w / 2, 11, 16), spire(colored("#8d979a"), w / 2, 11, w / 2, w / 2 + 0.2, 2, 16)),
  // a container ship along x, its bridge at the east end
  ship(w, d) {
    const hull = colored("#27414f"), g = group(box(hull, 6, 0, 0, w, 4.4, d), box(colored("#a8a294"), 6, 4.4, 0.4, w - 0.4, 4.6, d - 0.4), box(hull, 2.5, 0.8, d * 0.18, 6, 4.8, d * 0.82), box(hull, 0, 2, d * 0.36, 2.5, 5.2, d * 0.64));
    const load = containers(w - 34, d - 2, 3, 2), x = w - 18;
    load.position.set(10, 4.6, 1);
    g.add(load, box(M.white, x, 4.6, 1.5, x + 9, 15, d - 1.5), box(M.dark, x - 0.1, 12.4, 1.4, x + 9.1, 13.8, d - 1.4, false), box(M.white, x + 1, 15, 0, x + 6, 15.6, d), box(colored("#b98a35"), x + 11, 4.6, d / 2 - 1.6, x + 14, 13, d / 2 + 1.6));
    return g;
  },
  // a quay crane: a portal w wide with its boom out over the water to the north
  crane(w, d) {
    const steel = colored("#d8a13a"), g = new THREE.Group(), top = 21;
    for (const x of [0, w - 0.9]) { for (const z of [0, d - 0.9]) g.add(box(steel, x, 0, z, x + 0.9, top, z + 0.9)); g.add(box(steel, x, 9, 0, x + 0.9, 10, d), box(steel, x, top - 1, 0, x + 0.9, top, d)); }
    for (const z of [0, d - 0.9]) g.add(box(steel, 0, top - 1, z, w, top, z + 0.9));
    for (const x of [w / 2 - 1.6, w / 2 + 0.9]) g.add(box(steel, x, top, -24, x + 0.7, top + 1.2, d + 6));
    for (let z = -24; z < d + 6; z += 5) g.add(box(steel, w / 2 - 1.6, top + 0.3, z, w / 2 + 1.6, top + 0.8, z + 0.5));
    g.add(box(steel, w / 2 - 0.5, top, d / 2 - 0.5, w / 2 + 0.5, top + 9, d / 2 + 0.5), bar(steel, [w / 2, top + 8.8, d / 2], [w / 2, top + 1.2, -20], 0.3), bar(steel, [w / 2, top + 8.8, d / 2], [w / 2, top + 1.2, d + 5], 0.3),
      box(M.white, w / 2 - 1.5, top - 3, -4, w / 2 + 1.5, top - 0.4, -1));
    return g;
  },
};
// A round bale of straw, lying on its side.
const BALE = new THREE.CylinderGeometry(0.95, 0.95, 1.6, 14).rotateX(Math.PI / 2).translate(0, 0.9, 0);
export const bale = () => { const m = new THREE.Mesh(BALE, colored("#c9a552", "chips")); m.castShadow = m.receiveShadow = true; m.userData.shared = true; return m; };

// ---------- the country round a site on grass (surround.js) ----------
// A tree in a wood or a row far off, its crown r round and h high, standing on (x, z).
export function crown(x, z, r, h) {
  const m = new THREE.Object3D();   // the trees of a part are drawn together (bake in site.js)
  m.userData.tree = [x, z, r, h];
  return m;
}
// A parked car 4.3 m long along x, in one of a few plain colours.
const CARS = ["#b9bcbf", "#3b3f46", "#7a3b32", "#3b5f8c"];
export function car(seed) {
  const paint = colored(CARS[seed % CARS.length]);
  return group(box(paint, -2.15, 0.25, -0.88, 2.15, 1.0, 0.88), box(paint, -1.2, 1.0, -0.78, 1.0, 1.5, 0.78), box(M.dark, -1.15, 1.02, -0.8, 0.95, 1.42, 0.8, false));
}
// A coach 12 m long along x: white with a band in colour and a row of windows.
export function bus(color) {
  const coach = group(box(M.white, -6, 0.35, -1.25, 6, 3.3, 1.25), box(M.dark, -5.6, 1.6, -1.27, 5.95, 2.7, 1.27, false), box(colored(color), -6.02, 0.6, -1.27, 6.02, 1.1, 1.27, false));
  for (const x of [-3.6, 3.6]) coach.add(box(M.dark, x - 0.7, 0.1, 1.26, x + 0.7, 2.75, 1.29));
  return coach;
}
// A camping tent of 2.4 by 2 m with its ridge along x, in one of a few colours.
const TENTS = ["#56705e", "#9a6a4a", "#566a80"];
export function camper(seed) {
  const c = colored(TENTS[seed % TENTS.length]);
  return group(shape(SLOPES, c, 0, 0, 0, 2.1, 1.25, 2.4, Math.PI / 2), shape(GABLES, c, 0, 0, 0, 2, 1.2, 2.3, Math.PI / 2));
}
// A beach parasol: a pole and a striped cone; and a lounger beside it.
export function parasol(seed) {
  const c = colored(["#c8261e", "#2b8a8a"][seed % 2]);
  return group(post(M.white, 0, 0, 0, 0.04, 2.2), spire(c, 0, 1.9, 0, 1.4, 0.55, 8), box(M.white, 0.6, 0.3, -0.35, 2.4, 0.4, 0.35));
}

// ---------- the working side of a festival, round its edges (decor in terrains.js) ----------
// A light mast h high: a steel mast with a bar of floodlights at the top that shine out along +x, in a wide pool there.
export function lightMast(h) {
  const g = group(box(M.steel, -0.22, 0, -0.22, 0.22, h, 0.22), box(M.dark, -0.15, h - 0.1, -1.5, 0.3, h + 0.6, 1.5));
  for (const z of [-1.1, -0.37, 0.37, 1.1]) g.add(bulb(0.34, h + 0.25, z, 0.24));
  return lit(g, { x: 0.5, y: h + 0.25, z: 0, radius: h * 1.2, strength: 0.75, color: WARM, halo: 1.4, reach: h, at: [h * 0.8, 0], across: h });
}
// The working ground behind a stage, w along x by d along z: a row of trucks along the far side, containers, site
// cabins and marquees in front of them, a light mast at each end and work lamps along the way. The trucks, containers
// and cabins are those of the stages' own yards, so they add no draw calls.
export function crewYard(w, d, seed) {
  const g = new THREE.Group(), put = (obj, x, z, turn = 0) => { obj.position.set(x, 0, z); obj.rotation.y = turn; g.add(obj); };
  for (let x = 2; x + YARD.truck < w; x += YARD.truck + 2.5) g.add(model("truck", { at: [x + YARD.truck / 2, 0, d - 3] }));
  for (let x = 3, i = 0; x + 10 < w; x += 16, i++) {
    if ((i + seed) % 2) put(shelterTent(10, 7), x, d - 16);
    else g.add(model("container", { at: [x + 3, 0, d - 10], material: tinted(CONTAINERS[i % 2]) }), model("container", { at: [x + 3, 0, d - 13], material: tinted(CONTAINERS[(i + 1) % 2]) }),
      lit(model("site_cabin", { at: [x + 3, 0, d - 17] }), { x: 1.6, y: 2.3, z: 1.8, radius: 3, strength: 0.5, reach: 3 }));
    put(lampPost(), x + 12, d - 8);
  }
  put(lightMast(12), 1, d / 2); put(lightMast(12), w - 1, d / 2, Math.PI);
  return g;
}

// ---------- the working detail round the places (art/build_works.py; placed by site.js) ----------
// A run of Heras fencing l long along x from the origin: panels of about 3.5 m on their feet, and the mesh between
// their frames, which shows as a faint grey veil from afar.
const MESH = (() => {
  const c = document.createElement("canvas"), x = c.getContext("2d");
  c.width = c.height = 64;
  x.fillStyle = "rgba(168,174,174,0.22)"; x.fillRect(0, 0, 64, 64);
  x.fillStyle = "rgba(190,196,196,0.95)";
  for (let i = 0; i < 64; i += 8) x.fillRect(i, 0, 1.5, 64);
  for (let j = 0; j < 64; j += 16) x.fillRect(0, j, 64, 1.5);
  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide });
})();
export function heras(l) {
  const n = Math.max(1, Math.round(l / 3.5)), w = l / n, g = new THREE.Group();
  for (let i = 0; i < n; i++) g.add(model("heras", { at: [(i + 0.5) * w, 0, 0], scale: [w / 3.46, 1, 1], shadow: false }));
  // the mesh: uv in metres, a tile of the texture every 0.5 m
  const sheet = new THREE.PlaneGeometry(l, 1.9), uv = sheet.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * l * 2, uv.getY(i) * 1.9 * 2);
  const m = new THREE.Mesh(sheet, MESH);
  m.position.set(l / 2, 1.1, 0); m.renderOrder = 1;
  g.add(m);
  return g;
}
// The vehicles and kit of the crew, each with its front along +x. Their colours are in the models, so they all draw
// as one material with the other models.
const VANS = ["van", "van", "van_slate", "van_olive"], SHIPPING = ["container_olive", "container_slate", "container_sand"];
export const van = seed => model(VANS[seed % VANS.length]);
export const pickup = () => model("pickup");
export const generator = () => model("generator");
export const skip = () => model("skip");
export const bins = () => model("bins");
export const ibc = () => model("ibc");
export const barrierStack = () => model("barrier_stack");
export const flightCases = () => model("flight_cases");
// a 20 ft container or a production cabin, along x
export const container = seed => model(SHIPPING[seed % SHIPPING.length]);
export const cabin = () => lit(model("site_cabin"), { x: 1.6, y: 2.3, z: 1.8, radius: 3, strength: 0.5, reach: 3 });
// Festoon lights along the lamp posts of a path, every `gap` metres for `spans` gaps along x from the origin: a wire
// sagging from post to post with a warm bulb about every 0.8 m. It has no lamps of its own: the posts light the path.
export function festoon(spans, gap) {
  const g = new THREE.Group(), n = Math.round(gap / 0.8);
  for (let i = 0; i < spans; i++) {
    const at = t => [(i + t) * gap, 4.3 - 2.2 * t * (1 - t), 0];
    for (let j = 0; j < 3; j++) { const b = bar(M.dark, at(j / 3), at((j + 1) / 3), 0.03); b.castShadow = false; g.add(b); }
    for (let j = 1; j < n; j++) g.add(bulb(...at(j / n), 0.1));
  }
  return g;
}
// A mobile light tower: the trailer along x, its lamps up at 7.7 m shining out along +z, in a wide pool there.
export const lightTower = () => lit(model("light_tower"), { x: 0.6, y: 7.7, z: 0.3, radius: 10, across: 7, at: [0.6, 7], strength: 0.7, color: 0xfff1dc, halo: 1.1, reach: 8 });
