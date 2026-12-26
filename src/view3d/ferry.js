// Both 3D views use the same piers, boat and sailing clock. In local coordinates
// the crossing runs along +x, with +z on the right of someone walking aboard.
import * as THREE from "../../vendor/three.module.min.js";

const DECK = 0.58, RAMP = 4;
const NAVY = 0x123850, INK = 0x162834, STEEL = 0x667984, IVORY = 0xfff4da, GOLD = 0xffba24, RED = 0xe94e27, GLASS = 0x28586d;
const sides = [-1, 1];

// Use the site's vertex-colour material. Its batcher can draw the entire
// launch as a single mesh, independent of the two stationary piers.
function fittings(root, material) {
  function put(g, color, x, y, z) {
    const n = g.getAttribute("position").count, rgb = new Float32Array(n * 3), c = new THREE.Color(color);
    for (let i = 0; i < n; i++) c.toArray(rgb, 3 * i);
    g.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
    const obj = new THREE.Mesh(g, material);
    obj.position.set(x, y, z);
    obj.castShadow = true;
    root.add(obj);
    return obj;
  }
  const box = (color, x, y, z, w, h, d) => put(new THREE.BoxGeometry(w, h, d), color, x, y, z);
  const post = (color, x, y, z, r, h) => put(new THREE.CylinderGeometry(r, r, h, 10), color, x, y, z);
  function buoy(x, y, z) {
    for (let i = 0; i < 8; i++) {
      const ring = put(new THREE.TorusGeometry(0.33, 0.092, 6, 8, Math.PI / 4), i % 2 ? IVORY : RED, x, y, z);
      ring.rotation.z = i * Math.PI / 4;
    }
  }
  function rail(start, end, z, count, color) {
    for (let i = 0; i <= count; i++) post(IVORY, start + (end - start) * i / count, 0.52, z, 0.045, 1.04);
    for (const y of [0.52, 1.04]) box(y > 1 ? color : IVORY, (start + end) / 2, y, z, end - start + 0.08, 0.07, 0.075);
  }
  return { put, box, post, buoy, rail };
}

function pier(material, files) {
  const root = new THREE.Group(), { box, post, rail, buoy } = fittings(root, material);
  const len = FERRY.pier, half = KINDS.ferry.w / 2, rise = DECK - 0.05, slope = Math.atan2(rise, RAMP);
  box(0x877967, RAMP / 2, -rise / 2 - 0.08, 0, Math.hypot(rise, RAMP), 0.16, half * 2).rotation.z = slope;
  box(0x453e39, (len + RAMP) / 2, -0.29, 0, len - RAMP, 0.5, half * 2);
  // Timber boards and rough steel nosing, with a bright line at the water's edge.
  const wood = [0xa38a6e, 0xad9578, 0x97816a, 0xa18b73, 0xb0997f];
  for (let i = 0; i < 40; i++) box(wood[i % wood.length], RAMP + 0.2 + i * 0.4, -0.04, 0, 0.382, 0.085, half * 2);
  box(STEEL, len - 0.25, 0, 0, 0.5, 0.045, half * 2);
  box(GOLD, len - 0.57, 0.018, 0, 0.16, 0.025, half * 2);
  for (const side of sides) {
    const z = side * (half - 0.16);
    rail(RAMP, len - 0.7, z, 8, NAVY);
    for (const x of [RAMP, len - 6, len - 0.7]) {
      post(INK, x, 0.4, z, 0.2, 2.15);
      post(IVORY, x, 1.36, z, 0.215, 0.18);
      post(GOLD, x, 1.53, z, 0.215, 0.16);
    }
    buoy(len - 3, 0.62, z + 0.105 * side);
  }
  // Facing the boat, leave the left half clear for the arriving wave.
  box(IVORY, 11.7, 0.014, 0, 15.4, 0.018, 0.13);
  for (let i = 0; i < files; i++) {
    box(0xf4cb73, 11.7, 0.014, i + 1, 15.4, 0.015, 0.062);
    for (const x of [6, 12, 18]) for (const v of sides)
      box(IVORY, x, 0.028, i + 0.5 + 0.14 * v, 0.58, 0.018, 0.11).rotation.y = v * 0.6;
  }
  for (const x of [6, 11, 16]) for (const v of sides)
    box(IVORY, x, 0.02, -2.5 + 0.45 * v, 1.55, 0.026, 0.22).rotation.y = -v * 0.68;
  return root;
}

// A double-ended roll-on boat. The wheelhouse sits to one side to keep
// the full five files clear from the bow gate to the stern gate.
function launch(material) {
  const root = new THREE.Group(), { put, box, post, buoy, rail } = fittings(root, material);
  function hull(color, y, h, length, beam) {
    const x = length / 2, z = beam / 2, r = 0.95;
    const shape = new THREE.Shape();
    shape.moveTo(x, -z + r); shape.lineTo(x, z - r); shape.lineTo(x - r, z); shape.lineTo(-x + r, z);
    shape.lineTo(-x, z - r); shape.lineTo(-x, -z + r); shape.lineTo(-x + r, -z); shape.lineTo(x - r, -z);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
    put(g.rotateX(-Math.PI / 2), color, 0, y, 0);
  }
  hull(RED, -0.72, 0.32, 9.56, 9.14);
  hull(NAVY, -0.42, 0.4, 9.86, 9.55);
  hull(IVORY, -0.22, 0.07, 9.94, 9.62);
  hull(0x728587, -0.045, 0.05, FERRY.length, 9.75);
  for (const v of sides) {
    const side = v * 4.65;
    box(NAVY, 0, 0.19, side, 8.18, 0.38, 0.24);
    rail(-3.98, 3.98, side, 8, GOLD);
    for (const x of [-3.55, -1.5, 1.5, 3.55]) {
      post(INK, x, -0.05, side + v * 0.29, 0.215, 0.77);
      post(STEEL, x, 0.28, side + v * 0.29, 0.18, 0.07);
    }
    for (const x of [-2.7, 2.7]) buoy(x, 0.65, side + v * 0.14);
    for (const x of [-3.65, 3.65]) {
      post(INK, x, 0.21, v * 3.7, 0.145, 0.42);
      post(STEEL, x, 0.44, v * 3.7, 0.21, 0.08);
    }
    box(GOLD, v * 4.83, 0.02, 0, 0.3, 0.025, 7.7);
    box(IVORY, 0, 0.015, 2.85 * v, 9.4, 0.016, 0.1);
  }
  // Port-side cabin, wraparound windows, brow and radar mast.
  const z = -3.73;
  box(IVORY, 0, 0.76, z, 3.28, 1.52, 1.88);
  box(RED, 0, 0.68, z, 3.32, 0.27, 1.91);
  box(NAVY, 0, 1.57, z, 3.44, 0.19, 2.04);
  box(GLASS, 0, 2.22, z, 3.34, 1.22, 1.97);
  for (const v of sides) {
    for (const x of [-1.64, -0.55, 0.55, 1.64]) box(IVORY, x, 2.22, z + v * 0.99, 0.086, 1.29, 0.075);
    box(IVORY, v * 1.69, 2.22, z, 0.07, 1.28, 0.08);
    box(0x5b92a1, 0, 2.55, z + v * 0.99, 3.25, 0.085, 0.04);
  }
  box(IVORY, 0, 2.91, z, 3.98, 0.18, 2.41);
  box(GOLD, 0, 3.06, z, 3.68, 0.16, 2.17);
  box(NAVY, -0.8, 3.21, z, 1.05, 0.14, 1.25);
  for (let i = 0; i < 4; i++) box(STEEL, -0.8, 3.29, z - 0.42 + i * 0.28, 0.97, 0.04, 0.09);
  post(IVORY, 0.63, 4.04, z, 0.077, 1.85);
  box(IVORY, 0.63, 4.25, z, 0.1, 0.08, 1.54);
  for (const v of sides) post(v > 0 ? 0x48cb9d : RED, 0.63, 4.37, z + v * 0.67, 0.105, 0.18);
  post(NAVY, 0.63, 4.96, z, 0.26, 0.14);
  post(IVORY, 0.63, 5.13, z, 0.32, 0.21);
  post(INK, -1.48, 3.76, z - 0.72, 0.035, 1.24);
  // A low bench and an orange rescue locker along the opposite rail.
  box(IVORY, 0, 0.23, 4.15, 2.25, 0.46, 0.76);
  box(RED, 0, 0.51, 4.15, 2.36, 0.13, 0.82);
  box(INK, 0, 0.28, 3.76, 0.31, 0.085, 0.05);
  return root;
}

// Thin ribbons of aerated water part at the bows. The two propeller
// trails widen, mix and fade. A seek brings back the same eddies.
const spray = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide,
  uniforms: { seconds: { value: 0 } },
  vertexShader: `
    varying vec2 at;
    varying float speed;
    void main() {
      at = vec2((1.0 - uv.x) * 30.0, (uv.y - 0.5) * 24.0);
      speed = length(modelMatrix[1].xyz);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    varying vec2 at;
    varying float speed;
    uniform float seconds;
    float hash(vec2 p) {
      vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
      q += dot(q, q.yzx + 33.33);
      return fract((q.x + q.y) * q.z);
    }
    float ripple(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
                 mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
    }
    void main() {
      vec2 p = vec2(at.x - seconds * 5.0, at.y);
      float chop = ripple(p * vec2(0.8, 1.3)) - 0.5;
      float fine = ripple(p * vec2(4, 6)) + 0.5 * ripple(p * 13.0) - 0.75;
      float d = at.x + chop, r = abs(at.y) + 0.7 * chop + 0.27 * fine;
      float lip = r - 4.45 - 0.17 * d;
      float curl = 1.0 - smoothstep(0.01, 0.34 + 0.025 * d, abs(lip));
      float wash = 1.0 - smoothstep(0.2, 1.1 + 0.06 * d, abs(lip + 1.05));
      float churn = smoothstep(8.7, 11.5, d) * (1.0 - smoothstep(0.2, 1.65 + 0.05 * d, abs(r - 2.4)));
      float flecks = smoothstep(-0.49, 0.5, fine + 0.5 * chop);
      float foam = (curl + 0.28 * wash + 0.62 * churn) * (0.18 + flecks);
      float fade = smoothstep(0.3, 3.2, d) * (1.0 - smoothstep(8.0, 29.0, d));
      gl_FragColor = vec4(0.69, 0.89, 0.93, foam * fade * speed);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
});
function wake() {
  const shape = new THREE.PlaneGeometry(30, 24).rotateX(-Math.PI / 2).translate(-10, 0, 0);
  const foam = new THREE.Mesh(shape, spray);
  foam.position.y = 0.078;
  return foam;
}

export function buildFerry(site, net, edge, material, bake) {
  const [west, east] = edgeEnds(net, edge).sort((a, b) => a.x - b.x);
  const line = ferryLine(west, east), angle = -Math.atan2(line.uy, line.ux);
  const lanes = [west, east].map(n => boardingFiles(net, n));
  for (const [i, n] of [west, east].entries()) {
    const quay = pier(material, lanes[i]);
    quay.position.set(n.x, DECK, n.y);
    quay.rotation.y = angle + (n === west ? 0 : Math.PI);
    site.add(quay);
  }
  const root = new THREE.Group(), hull = launch(material), foam = wake();
  bake(hull, [], []);
  root.rotation.y = angle;
  root.add(hull, foam);
  const ramps = sides.map(v => {
    const panel = new THREE.Group(), { box } = fittings(panel, material);
    box(STEEL, v * 0.52, 0, 0, 1.04, 0.055, 9.85);
    for (let i = -10; i <= 10; i++) box(GOLD, v * 0.92, 0.039, i * 0.46, 0.18, 0.028, 0.25).rotation.y = 0.3;
    bake(panel, [], []);
    panel.position.set(v * 4.22, 0.046, 0);
    hull.add(panel);
    return panel;
  });
  const boat = { line, edge, lanes, root, hull, foam, ramps };
  sail(boat, 0);
  return boat;
}

function sail({ line, root, hull, foam, ramps }, time) {
  const { center, fromA } = ferryAt(line, time);
  const { a, ux, uy, l, inset } = line, gap = Math.min(center, l - center) - inset;
  const speed = Math.min(1, Math.sqrt(Math.max(0, gap / 12)));
  line.sway = speed;
  root.position.set(a.x + ux * center, 0, a.y + uy * center);
  hull.position.y = DECK + 0.045 * speed * Math.sin(time * 2.5);
  hull.rotation.z = 0.009 * speed * Math.sin(time * 1.8);
  if (!foam) return;  // the translucent boat in comparison mode
  foam.visible = speed > 0.03;
  foam.scale.set(fromA ? 1 : -1, speed, 1);
  spray.uniforms.seconds.value = time;
  // Only the shore end lowers. Leave it down for everyone getting off or on.
  ramps[0].rotation.z = -Math.min(1, (center - inset) * 2) * Math.PI / 2;
  ramps[1].rotation.z = Math.min(1, (l - center - inset) * 2) * Math.PI / 2;
}

// People turn to watch the water once the gates close. Keep the small
// offsets tied to the visitor, easing back to their file before landing.
export function deckPose(boats, x, z, hd, seed) {
  for (const { line, root } of boats) {
    if (Math.abs(root.position.x - x) > 6 || Math.abs(root.position.z - z) > 6) continue;
    const k = line.sway * Math.sin(seed * 71);
    return [x + 0.13 * k, z + 0.11 * line.sway * Math.sin(seed * 39), hd + k * 0.95];
  }
  return [x, z, hd];
}

export function ferryHeight(boats, x, z) {
  for (const { line, root, hull } of boats) {
    const { a, ux, uy, l } = line, dx = x - a.x, dz = z - a.y;
    if (Math.abs(dx * uy - dz * ux) > KINDS.ferry.w / 2) continue;
    const s = dx * ux + dz * uy, end = Math.min(s, l - s);
    if (end < 0) continue;
    if (end <= FERRY.pier) return 0.05 + (DECK - 0.05) * Math.min(1, end / RAMP);
    const off = (x - root.position.x) * ux + (z - root.position.z) * uy;
    if (Math.abs(off) <= FERRY.length / 2 + 0.3) return hull.position.y + off * Math.sin(hull.rotation.z);
  }
  return 0;
}

// An earlier attempt can sail a different route, or be shown at a different
// instant. Give its blue figures their own translucent deck in comparison mode.
const blue = new THREE.MeshBasicMaterial({ color: 0x8bcfff, transparent: true, opacity: 0.4, depthWrite: false });
function ghostDecks(network, net) {
  const decks = [];
  for (const e of net.edges.values()) if (e.kind === "ferry") {
    const line = ferryLine(...edgeEnds(net, e).sort((a, b) => a.x - b.x));
    const group = new THREE.Group(), root = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(FERRY.length, 0.5, 9.7).translate(0, -0.25, 0), blue);
    root.rotation.y = -Math.atan2(line.uy, line.ux);
    root.add(hull);
    group.add(root);
    for (const [n, dir] of [[line.a, 1], [line.b, -1]]) {
      const d = (RAMP + FERRY.pier) / 2;
      const quay = new THREE.Mesh(new THREE.BoxGeometry(FERRY.pier - RAMP, 0.35, KINDS.ferry.w), blue);
      quay.rotation.y = root.rotation.y;
      quay.position.set(n.x + dir * line.ux * d, DECK - 0.18, n.y + dir * line.uy * d);
      group.add(quay);
    }
    network.root.add(group);
    decks.push({ line, group, root, hull });
  }
  return decks;
}

export function moveFerries(network, t, ghost, reference) {
  for (const boat of network.ferries) sail(boat, Math.max(0, t));
  if (ghost && network.reference !== reference) {
    for (const { group } of network.ghosts || []) {
      network.root.remove(group);
      group.traverse(o => o.geometry?.dispose());
    }
    network.ghosts = ghostDecks(network, reference);
    network.reference = reference;
  }
  for (const boat of network.ghosts || []) {
    boat.group.visible = !!ghost;
    if (!ghost) continue;
    sail(boat, Math.max(0, ghost.t));
    boat.root.visible = !network.ferries.some(b => b.root.position.distanceTo(boat.root.position) < 1);
  }
}

// The waiting count belongs to a landing. Do not mix in people already
// aboard or passengers from a second crossing.
export function ferryLabels(ferries, people, tag) {
  // Keep the boat and quay visible even from straight above.
  const label = (x, y, z, text, kind) => {
    const el = tag(x, y, z, text, kind);
    if (el) el._tag.y -= 20;
  };
  for (const { line, root, edge, lanes } of ferries) {
    let west = 0, east = 0, riding = 0;
    for (const p of people) if (p.edge?.id === edge.id) {
      if (p.state === "queue") {
        if (p.x < (line.a.x + line.b.x) / 2) west++; else east++;
      } else if (p.state === "ride") riding++;
    }
    for (const [n, k, files] of [[line.a, west, lanes[0]], [line.b, east, lanes[1]]]) if (k >= 3)
      label(n.x, 5, n.y, L(`${heads(k)} waiting`), k > FERRY.rows * files ? "warn" : "dark");
    if (riding) label(root.position.x, 6, root.position.z, L(`${heads(riding)} aboard`), "dark");
  }
}
