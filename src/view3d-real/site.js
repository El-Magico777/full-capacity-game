// The site in 3D: the terrain and everything the player built on it. It comes in
// two parts. buildGround makes what the terrain brings (ground, water, buildings, stages, food courts, the candidate
// trees) once per terrain; buildNetwork makes what follows from the player's network (paths, plazas, bridges, what
// stands on them, facilities, gates, the fence and the trees that still fit) again after every change. All objects
// come from props.js; each part's meshes are merged per material, so the whole site is a few draw calls. The lamps of
// the props are gathered in each part's lights, and what stands on the ground in its marks (its contact shadow), for
// look.js.
// Map x is x, map y is z, and y is up.
import * as THREE from "../../vendor/three.module.min.js";
import * as P from "./props.js";
import { buildFerry } from "../view3d/ferry.js";
import { skin } from "./ground.js";
import { reflect, packReflection, REFLECTED, WATER_LEVEL } from "./reflection.js";
import { surround, waterOn, wallsOn } from "./surround.js";

import { DECK, RAMP, deckHeight, stairFlight } from "../view3d/deck.js";
export { deckHeight };

// The materials of the ground and of what is laid on it, made once.
let F = null;
function materials(renderer) {
  if (F) return F;
  const lambert = (color, extra) => new THREE.MeshStandardMaterial({ color, ...extra });
  // what is paved or laid shows what it is made of (skin in ground.js)
  const made = (color, of) => { const m = lambert(color); Object.assign(m.defines, skin(of)); return m; };
  F = {
    grass: lambert(0xa6dc6c),
    meadow: lambert(0xb2e47a),
    // a city: setts on its squares, flagstones on its pavements, kerbs, asphalt, and the stone quays of its canals
    paving: made(0x938b7e, "setts"), pavement: made(0xa39d91, "setts"), quay: made(0x8e887d, "stone"),
    // the same setts under a dusting of snow, in a winter town
    snow: made(0xbcc1c5, "setts"),
    // a harbour: the concrete of its quay
    concrete: made(0x75777a, "plaster"), joint: lambert(0x5c5e60),
    kerb: lambert(0xcfcbc1), asphalt: made(0x56585b, "asphalt"), roofs: lambert(0x5f5a54),
    // a beach: dry sand and the wet sand along the sea
    sand: made(0xe2c793, "ripples"), wetSand: made(0xb8a07a, "ripples"),
    boardwalk: made(0xad7344, "planks"), timberEdge: made(0x573821, "planks"),
    shallow: new THREE.MeshStandardMaterial({ color: 0x4f8f96, roughness: 0.2, metalness: 0.15 }),
    foam: lambert(0xffffff, { transparent: true, opacity: 0.6, depthWrite: false }),
    pitch: lambert(0x6aa356),
    path: lambert(0xe6d9b8),
    pathEdge: lambert(0x8f8463),
    walk: made(0xc6b08c, "setts"), walkEdge: lambert(0x473e35),
    race: lambert(0xa24331),
    gravel: lambert(0xb29b72), chips: made(0x7c6a56, "chips"),   // wood chips lie on a food court
    decking: made(0x9a7f62, "planks"),   // under its tables
    service: lambert(0x6c705c),
    water: new THREE.MeshStandardMaterial({ color: 0x3f6f80, roughness: 0.25, metalness: 0.2 }),
    bank: lambert(0xffffff),
    island: lambert(0x526044),
    paint: lambert(0xffffff, { transparent: true, opacity: 0.6, depthWrite: false }),
    dark: lambert(0x17191e, { transparent: true, opacity: 0.55, depthWrite: false }),
    tunnel: lambert(0x15181a, { transparent: true, opacity: 0.5, depthWrite: false }),
    platform: lambert(0xd8d1bd),
    deck: lambert(0xb8925f, { side: THREE.DoubleSide }),
    plank: lambert(0x46301a, { transparent: true, opacity: 0.4, depthWrite: false }),
    rail: lambert(0x2f2216),
    floor: lambert(0xdcd6c7), seam: lambert(0xb3ad9f), aisle: lambert(0xa79c86), copper: lambert(0xb77455),
  };
  // Only the two short reaches against the dam need the ground map
  // to pick up the soft contact shadows of the timber at the waterline.
  F.damWater = F.water.clone();
  F.damWater.defines.LOOK_GROUND = 1;
  F.polder = F.meadow.clone();
  F.polderBank = F.bank.clone();
  F.polder.defines = F.polderBank.defines = { LOOK_POLDER: 1 };
  return F;
}
// the materials look.js shades as a surface of its own
export const surfaces = renderer => {
  const F = materials(renderer);
  return [[F.grass, "grass"], [F.meadow, "meadow"], [F.polder, "meadow"], [F.path, "path"], [F.pathEdge, "path"], [F.gravel, "path"], [P.M.leaves, "leaves"],
    [F.boardwalk, "paving"], [F.timberEdge, "paving"], [F.paving, "paving"], [F.snow, "snow"], [F.pavement, "paving"], [F.quay, "paving"], [F.asphalt, "paving"], [F.concrete, "paving"], [F.chips, "paving"], [F.decking, "paving"], [F.roofs, "paving"], [F.sand, "sand"], [F.wetSand, "sand"], [F.pitch, "pitch"],
    [F.walk, "paving"], [F.water, "water"], [F.damWater, "water"], [F.shallow, "surf"], [F.bank, "bank"], [F.polderBank, "bank"]];
};

// Puts obj with its origin at (x, y, z) and its +x along (dx, dz) on the map, in a group of its own.
function place(obj, x, z, dx = 1, dz = 0, y = 0) {
  const g = new THREE.Group();
  g.add(obj); g.position.set(x, y, z); g.rotation.y = -Math.atan2(dz, dx);
  return g;
}

// A part of the site under construction: objects, and flat ground as triangles in the plane y per material, uv in
// metres. finish() merges it into part.root, one mesh per material.
function part(water = []) {
  const root = new THREE.Group(), flats = new Map(), lights = [], marks = [];
  const flat = mat => { let out = flats.get(mat); if (!out) flats.set(mat, out = []); return out; };
  // a triangle faces up whatever order its corners come in
  const tri1 = (out, y, ax, az, bx, bz, cx, cz) => (bz - az) * (cx - ax) - (bx - ax) * (cz - az) > 0 ? out.push(ax, y, az, bx, y, bz, cx, y, cz) : out.push(ax, y, az, cx, y, cz, bx, y, bz);
  const tri = (mat, y, pts) => {
    const out = flat(mat);
    for (let i = 0; i < pts.length; i += 3) tri1(out, y, ...pts[i], ...pts[i + 1], ...pts[i + 2]);
  };
  const quad = (mat, y, a, b, c, d) => tri(mat, y, [a, c, b, a, d, c]);
  const s = {
    root, lights, marks, tri, quad, water,
    add: (...objs) => root.add(...objs),
    addReflected(...objs) {
      if (water.length) objs.forEach(reflect);
      root.add(...objs);
    },
    rect: (mat, y, r) => quad(mat, y, [r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]),
    strip(mat, y, ax, ay, bx, by, w, shift = 0) {
      const l = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / l, uy = (by - ay) / l, nx = -uy * w / 2, ny = ux * w / 2, sx = -uy * shift, sy = ux * shift;
      quad(mat, y, [ax - nx + sx, ay - ny + sy], [bx - nx + sx, by - ny + sy], [bx + nx + sx, by + ny + sy], [ax + nx + sx, ay + ny + sy]);
    },
    ellipse(mat, y, x, z, rx, rz, n = 48) {
      const out = flat(mat);
      for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, b = (i + 1) / n * Math.PI * 2; tri1(out, y, x, z, x + Math.cos(b) * rx, z + Math.sin(b) * rz, x + Math.cos(a) * rx, z + Math.sin(a) * rz); }
    },
    // a chevron painted on the ground at (x, z), pointing along (ux, uz)
    chevron: (mat, x, z, ux, uz, s, h = 0.06) => tri(mat, h, [[x + ux * s, z + uz * s], [x - ux * s - uz * s, z - uz * s + ux * s], [x - ux * s * 0.4, z - uz * s * 0.4], [x + ux * s, z + uz * s], [x - ux * s * 0.4, z - uz * s * 0.4], [x - ux * s + uz * s, z - uz * s - ux * s]]),
    finish(live = []) {
      bake(root, lights, marks);
      for (const [mat, list] of flats) {
        const g = new THREE.BufferGeometry(), pos = new Float32Array(list), n = pos.length / 3, uv = new Float32Array(n * 2), normal = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { uv[i * 2] = pos[i * 3]; uv[i * 2 + 1] = -pos[i * 3 + 2]; normal[i * 3 + 1] = 1; }
        g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.BufferAttribute(normal, 3)); g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
        const m = new THREE.Mesh(g, mat); m.receiveShadow = !mat.transparent; m.frustumCulled = false;
        if (mat.transparent) m.renderOrder = 1;
        root.add(m);
      }
      for (const o of live) root.add(o);   // Object3D.add() without arguments logs an error
      return s;
    },
  };
  return s;
}

// The four sides of the fence, each from its origin (ox, oy) along (ax, ay) for its length, the site on its left: the
// point a along it and d out from it is (ox + ax a + ay d, oy + ay a - ax d).
const fenceSides = () => [[0, 0, 1, 0, W], [W, H, -1, 0, W], [0, H, 0, -1, H], [W, 0, 0, 1, H]];

function gateway(terrain, p) {
  if (p.approach || p.checkIn) return "scanners";
  if (p.transport) return p.transport;
  if (/^camp/.test(p.id)) return "camp";
  if (terrain.id === "dorpsfeest") return p.id === "zuid" ? "bike" : "street";
  if (terrain.id === "eerste-hulp") return "street";
  if (terrain.id === "grachtengordel") return ({ veer: "ferry", oost: "parking" })[p.id] || p.id;
  return p.id;
}

// Both Ways: light the two faces of the grassy bank differently with
// the actual sun. Keep every vertex level: no change in where paths sit.
function polderBanks(s, F, water) {
  const x0 = Math.max(0, water.x0), x1 = Math.min(W, water.x1);
  // Continue the ordinary verge beyond the fence. Along the venue the
  // slope varies in depth, easing back into the same grass as the field.
  s.rect(F.bank, 0.02, { x0: water.x0 < 0 ? water.x0 : x1, x1: water.x0 < 0 ? x0 : water.x1,
    y0: water.y0 - 1.5, y1: water.y1 + 1.5 });
  const steps = Math.ceil((x1 - x0) / 5), rough = rng(271 + x0);
  for (const side of [-1, 1]) {
    const shore = side < 0 ? water.y0 : water.y1;
    const g = new THREE.PlaneGeometry(1, 1, steps, 4);
    const { position, normal, uv } = g.attributes;
    for (let col = 0; col <= steps; col++) {
      const x = x0 + (x1 - x0) * col / steps, width = 2.3 + rough() * 3.6;
      const slope = col === 0 || col === steps ? 0 : 0.7 + rough() * 0.6;
      for (let row = 0; row <= 4; row++) {
        const i = row * (steps + 1) + col, t = side > 0 ? row / 4 : 1 - row / 4;
        const z = shore + side * width * t;
        const tilt = -side * slope * Math.sin(Math.PI * t), scale = 1 / Math.hypot(1, tilt);
        position.setXYZ(i, x, 0.02, z);
        normal.setXYZ(i, 0, scale, tilt * scale);
        uv.setXY(i, x, -z);
      }
    }
    s.add(new THREE.Mesh(g, F.polderBank));
  }
}

// Two low rows of houses with walled gardens face Damstraat. Set the
// roofs back, not the walls: walkers behind them remain visible from
// the overview, and the unbuildable footprint still reads as one block.
function canalCourt(s, w, seed) {
  const width = w.x1 - w.x0, depth = w.y1 - w.y0, garden = 8.5;
  s.addReflected(place(P.cityBlock(width, depth - garden, 3.6, seed), w.x0, w.y0 + garden));
  const stone = P.M.wall, hedge = P.colored(0x486136);
  s.add(P.box(stone, w.x0, 0, w.y0, w.x1, 1.1, w.y0 + 0.3));
  for (const x of [w.x0, w.x1 - 0.3]) s.add(P.box(stone, x, 0, w.y0, x + 0.3, 1.1, w.y0 + garden));
  const count = Math.round(width / 7);
  for (let i = 0; i < count; i++) {
    const x = w.x0 + (i + 0.5) * width / count;
    s.add(P.box(hedge, x - 2.4, 0, w.y0 + 1, x + 2.4, 0.85, w.y0 + garden - 2));
    s.lights.push({ x, z: w.y0 + garden, radius: 5, reach: 4, strength: 0.43 });
  }
}

// What the terrain brings, whatever the player builds. Returns the part with: water (waterOn), stages (their shows, for look.js),
// train, labels, signs (where the name of each place stands), covers (where people walk under a roof), pitches, and trees: the spots where a tree may stand if
// nothing is built there ([x, z, radius, height], and its kind when it must be one: 0 round, 1 poplar, 2 pine); and
// works: the crew's kit that stands on the site where nothing is built ([make, x, z, radius, dx, dz]).
// A winter terrain has snow on its squares and roofs.
export function buildGround(terrain, renderer) {
  const F = materials(renderer), s = part(waterOn(terrain)), live = [], city = terrain.ground === "city", beach = terrain.ground === "beach", harbour = terrain.ground === "harbour", winter = terrain.winter, scenery = terrain.scenery || {};
  Object.assign(s, { stages: [], train: null, labels: [], signs: new Map(), covers: [], pitches: [], trees: [], bare: [] });
  const add = s.add;
  {
    // far out under the haze, so the ground meets the sky without an edge
    const g = new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) - 0.5) * 6000, (uv.getY(i) - 0.5) * 6000);
    const ground = new THREE.Mesh(g, city ? F.roofs : beach ? F.sand : harbour ? F.concrete : F.grass); ground.position.set(W / 2, 0, H / 2); ground.receiveShadow = true;
    add(ground);
  }
  const grass = terrain.id === "twee-kanten-op" ? F.polder : F.meadow;
  s.rect(winter ? F.snow : city ? F.paving : beach ? F.sand : harbour ? F.concrete : grass, 0.008, { x0: 0, y0: 0, x1: W, y1: H });
  // the slabs of the quay
  if (harbour) {
    for (let x = 10; x < W; x += 10) s.strip(F.joint, 0.012, x, 0, x, H, 0.14);
    for (let y = 10; y < H; y += 10) s.strip(F.joint, 0.012, 0, y, W, y, 0.14);
  }

  // the water, running on past the edge; in a city between stone quays, the sea of a beach without a bank
  const water = s.water, bank = city || harbour ? F.quay : beach ? F.wetSand : F.bank;
  for (const w of water) {
    if (w.kind === "rect") {
      const vertical = w.x1 - w.x0 < w.y1 - w.y0;
      if (terrain.id === "twee-kanten-op") polderBanks(s, F, w);
      else if (!(beach && w.y0 <= 0 && !vertical)) s.rect(bank, 0.02, vertical ? { x0: w.x0 - 1.5, y0: w.y0, x1: w.x1 + 1.5, y1: w.y1 } : { x0: w.x0, y0: w.y0 - 1.5, x1: w.x1, y1: w.y1 + 1.5 });
      if (terrain.id === "twee-kanten-op") {
        const west = w === water[0], split = west ? w.x1 - 3 : w.x0 + 3;
        s.rect(F.damWater, WATER_LEVEL, west ? { ...w, x0: split } : { ...w, x1: split });
        s.rect(F.water, WATER_LEVEL, west ? { ...w, x1: split } : { ...w, x0: split });
      } else s.rect(F.water, WATER_LEVEL, w);
      if (beach && vertical) {
        // Vary the wet margin inside the creek without narrowing the buildable beach.
        const random = rng(762);
        for (const side of [-1, 1]) {
          const x = side < 0 ? w.x0 : w.x1;
          for (let z = w.y0 + 4; z < w.y1 - 4; z += 3 + random() * 5) {
            const depth = 0.3 + random() * 0.85;
            s.ellipse(F.wetSand, 0.055, x, z, depth, 2 + random() * 4, 18);
            s.ellipse(F.foam, 0.06, x - side * depth, z, 0.1, 0.4 + random(), 10);
          }
        }
      }
      // Recessed lights along the canal wall, below the walking surface of bridges.
      if (city) {
        const start = Math.max(0, vertical ? w.y0 : w.x0), end = Math.min(vertical ? H : W, vertical ? w.y1 : w.x1);
        // The canal ring reflects cool light between its warm quays.
        // Clip each pool to the water so the dry crossings stay distinct.
        if (terrain.id === "grachtengordel" && vertical) {
          for (let z = start + 6; z < end; z += 12) {
            s.lights.push({ x: (w.x0 + w.x1) / 2, z, radius: (w.x1 - w.x0) / 2, across: Math.min(15, z - w.y0, w.y1 - z),
              reach: 1.2, strength: 0.26, color: 0x7ed7f2 });
          }
        }
        for (let u = start + 7; u < end - 3; u += 16) for (const side of [-1, 1]) {
          const x = vertical ? (side < 0 ? w.x0 : w.x1) : u, z = vertical ? u : (side < 0 ? w.y0 : w.y1);
          const dx = vertical ? 0.12 : 0.55, dz = vertical ? 0.55 : 0.12;
          add(P.box(P.BULB, x - dx, 0.05, z - dz, x + dx, 0.18, z + dz, false));
          s.lights.push({ x, z, y: 0.18, radius: 3.8, strength: 0.55, reach: 1.2, halo: 0.6 });
        }
      }
    } else {
      s.ellipse(bank, 0.02, w.x, w.y, w.rx + 1.5, w.ry + 1.5);
      s.ellipse(F.water, WATER_LEVEL, w.x, w.y, w.rx, w.ry);
      // Broken clumps just inside the waterline leave the entire buildable bank free.
      if (!city && !beach && Math.min(w.rx, w.ry) > 3) {
        const random = rng(Math.round(w.x * 17 + w.y * 41));
        for (let i = 0; i < (w.rx + w.ry) / 3; i++) {
          const a = random() * Math.PI * 2;
          // ellipses that overlap are one lake: no reeds where they meet
          if (water.some(o => o !== w && o.kind === "ellipse" && Math.hypot((w.x + w.rx * Math.cos(a) - o.x) / o.rx, (w.y + w.ry * Math.sin(a) - o.y) / o.ry) < 1)) continue;
          add(place(P.reeds(random), w.x + (w.rx - 0.55) * Math.cos(a), w.y + (w.ry - 0.55) * Math.sin(a), -w.rx * Math.sin(a), w.ry * Math.cos(a)));
          if (terrain.id === "twee-podia") {
            const x = w.x + (w.rx - 1.4) * Math.cos(a), z = w.y + (w.ry - 1.4) * Math.sin(a);
            for (let j = 0; j < 8; j++) {
              const r = 0.12 + random() * 0.19;
              s.ellipse(F.island, 0.067, x + random() * 2 - 1, z + random() * 2 - 1, r, r * 0.85, 9);
            }
          }
        }
      }
    }
  }
  if (terrain.id === "twee-kanten-op") {
    const [west, east] = water;
    // The only dry crossing stays bare. Keep the mill and the reed beds
    // inside the wet margins, well clear of the dam and its approaches.
    const center = east.y0 + 2.25, mill = east.x0 + 34, grass = rng(721);
    s.ellipse(F.island, 0.06, mill, center, 4.9, 2.2, 20);
    s.ellipse(F.bank, 0.07, mill, center, 4.4, 2.05, 20);
    s.addReflected(place(P.windpump(), mill, center, 1, 0.1));
    add(place(P.reeds(grass), mill + 3.9, center + 1), place(P.reeds(grass), mill - 3.5, center + 1.3));
    for (const w of water) for (const side of [-1, 1]) {
      const start = Math.max(0, w.x0) + 7, end = Math.min(W, w.x1) - 7;
      for (let x = start + grass() * 8; x < end; x += 8 + grass() * 14) {
        if (Math.abs(x - mill) < 6) continue;
        const z = (side < 0 ? w.y0 : w.y1) - side * (0.65 + grass() * 0.6);
        add(place(P.reeds(grass), x, z));
        if (grass() < 0.6) add(place(P.reeds(grass), x + 1.7, z - side * 0.34));
      }
    }
    // A stone dam, with timber piles on the water side. The rail model
    // is centred, so start each panel half a span beyond the abutment.
    s.rect(F.quay, 0.025, { x0: west.x1, x1: east.x0, y0: west.y0 - 1, y1: west.y1 + 1 });
    const span = (west.y1 - west.y0) / 3;
    for (const x of [west.x1, east.x0]) {
      const pile = x + (x === west.x1 ? -0.45 : 0.45);
      // Sun through the railing moves with the clock. The solid kerb
      // and the posts also block skylight on both sides at their feet.
      add(P.box(P.M.concrete, x - 0.23, 0, west.y0, x + 0.23, 0.45, west.y1));
      s.marks.push([x, (west.y0 + west.y1) / 2, 1, 0, 0.23, (west.y1 - west.y0) / 2, 1.8, 0.85, 0, 0, 0]);
      for (let i = 0; i <= 3; i++) {
        const z = west.y0 + span * i;
        if (i < 3) add(place(P.railing(span, true), x, z + span / 2, 0, 1, 0.45));
        s.marks.push([pile, z, 1, 0, 0.4, 0.4, 1.65, 1, 0, 0, 0]);
        add(P.box(F.timberEdge, pile - 0.35, 0, z - 0.35, pile + 0.35, 1.35, z + 0.35),
          P.box(P.M.canvas, pile - 0.37, 1.35, z - 0.37, pile + 0.37, 1.65, z + 0.37));
      }
    }
  }
  // Only public stops have a road beyond the fence. Scanners sit on the approach itself.
  const outside = terrain.places.filter(p => !p.approach && p.id !== "ferry");
  surround({ ...terrain, places: outside }, s, F, water);
  // buildings, each its own height, and railway yards. Two buildings with a passage under 4 m wide between
  // them are one structure, such as an embankment or a city gate: one height and a lintel over the passage,
  // and the people in it show through (see view3d.js).
  const walls = (terrain.walls || []).filter(w => w.look !== "rail"), height = new Map(walls.map(w => [w, w.look === "embankment" ? P.EMBANKMENT : 6 + Math.round(w.x0 * 7 + w.y0 * 13) % 9]));
  walls.forEach((a, i) => walls.slice(i + 1).forEach(b => {
    const across = a.x0 === b.x0 && a.x1 === b.x1, along = a.y0 === b.y0 && a.y1 === b.y1;
    const c = across ? { x0: a.x0, x1: a.x1, y0: Math.min(a.y1, b.y1), y1: Math.max(a.y0, b.y0) } : { x0: Math.min(a.x1, b.x1), x1: Math.max(a.x0, b.x0), y0: a.y0, y1: a.y1 };
    const gap = across ? c.y1 - c.y0 : c.x1 - c.x0;
    if (!(across || along) || gap <= 0 || gap >= 4) return;
    const h = height.get(a); height.set(b, h);
    // an embankment carries its railway over the passage on a bridge
    if (a.look === "embankment" && b.look === "embankment") add(across ? place(P.railBridge(c.y1 - c.y0, c.x1 - c.x0, h), c.x1, c.y0, 0, 1) : place(P.railBridge(c.x1 - c.x0, c.y1 - c.y0, h), c.x0, c.y0));
    else add(P.box(P.M.wall, c.x0, h - 1.5, c.y0, c.x1, h, c.y1));
    s.covers.push(c);
  }));
  for (const w of terrain.walls || []) {
    if (w.look === "rail") { add(place(P.railYard(w.x1 - w.x0, w.y1 - w.y0), w.x0, w.y0)); continue; }
    if (terrain.id === "grachtengordel" && w.y0 === H / 2 + 6) {
      canalCourt(s, w, Math.round(w.x0 * 3 + w.y0 * 7));
      if (w.name) s.labels.push({ wall: w, y: 3.6 });
      continue;
    }
    const h = height.get(w);
    const bw = w.x1 - w.x0, bd = w.y1 - w.y0;
    // a landmark turns its tower or front towards the middle of the site
    const made = w.look ? P.landmark(w.look, bw, bd, h, W / 2 - (w.x0 + w.x1) / 2, H / 2 - (w.y0 + w.y1) / 2)
      : harbour ? P.containers(bw, bd, 1, Math.round(w.x0 + w.y0))
      : city && Math.min(bw, bd) >= 4 ? P.cityBlock(bw, bd, h, Math.round(w.x0 * 3 + w.y0 * 7)) : P.shed(bw, bd, h, Math.round(w.x0 + w.y0));
    s.addReflected(place(made, w.x0, w.y0));
    // At night, reveal the warm stone fronts and cool towers on the island
    // without adding halos to the pedestrian routes.
    if (terrain.id === "grachtengordel" && w.look) {
      const x = w.x0 + bw / 2, z = w.y0 + bd / 2;
      for (const side of [-1, 1]) {
        s.lights.push({ x, z: z + side * (bd / 2 - 1.6), radius: bw * 0.54, across: 4.6, reach: 16, strength: 0.82, color: 0xffddaa });
      }
      const focus = w.look === "church" ? w.x0 + 4.5 : x;
      s.lights.push({ x: focus, z, radius: 8, across: bd * 0.56, reach: 16, strength: 0.95, color: 0xb9dbff });
    }
    if (w.name) s.labels.push({ wall: w, y: h + 1 });
  }
  s.arrivals = new Map();
  for (const p of terrain.places) if (p.kind === "gate" && !p.approach) transport(p);
  if (terrain.id === "stadsloop") {
    // The marshalled run-out goes round the ring road, outside the buildable area.
    const run = [[223, 64], [248, 64], [248, 143], [222, 143], [222, 135]];
    for (let i = 1; i < run.length; i++) {
      const [x, z] = run[i - 1], [xx, zz] = run[i], l = dist(x, z, xx, zz), u = (xx - x) / l, v = (zz - z) / l;
      s.strip(F.race, 0.12, x, z, xx, zz, 3.8);
      s.ellipse(F.race, 0.12, xx, zz, 1.9, 1.9);
      for (let t = 4; t < l; t += 7) s.chevron(P.M.white, x + u * t, z + v * t, u, v, 1, 0.14);
    }
  }

  // Local x runs out of the site. The track is parallel to the fence, whichever side the stop is on.
  function transport(p) {
    const [u, v] = gateOut(p), x = u ? (u < 0 ? 0 : W) : p.x, z = v ? (v < 0 ? 0 : H) : p.y;
    const id = gateway(terrain, p), at = (item, d, offset = 0, across = false) => place(item, x + u * d - v * offset, z + v * d + u * offset, across ? -v : u, across ? u : v);
    // Approach polylines run from the simulation hand-off back to the source.
    // Keep them in local coordinates so doors line up at all four edges.
    const edge = Math.abs(x - p.x) + Math.abs(z - p.y), routes = [];
    const road = { p, u, v, edge, routes, limit: 0 };
    s.arrivals.set(p.id, road);
    const route = (...points) => {
      let a = [0, 0, 0], length = 0;
      const path = points.map(([d, side = 0, h = 0]) => {
        const b = [edge + d, side, h], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const leg = { a, b, start: length, len };
        length += len;
        a = b;
        return leg;
      });
      routes.push({ path: path.filter(leg => leg.len > 0), length });
      road.limit = Math.max(road.limit, length);
    };
    if (id === "station") {
      const d = city ? 7.5 : 10, gate = terrain.train && placeById(terrain, terrain.train.gate);
      for (const car of [-12, 0, 12]) for (const door of [-4.55, 4.55]) {
        route([0], [d - 4.65, 0, 0.55], [d - 3.2, car + door, 0.55], [d - 1.35, car + door, 0.55]);
      }
      add(at(P.railYard(7, 42), d - 3.5, -21), at(P.box(F.platform, 0, 0, -19, 3, 0.54, 19), d - 4.65),
        at(P.box(P.M.yellow, 0, 0.54, -19, 0.22, 0.56, 19, false), d - 2.1));
      const carriages = at(P.train(), d, -17.7, true);
      if (gate && (gate.approach || gate.id) === p.id) {
        const train = part(); train.add(carriages); s.train = train.finish().root;
        live.push(s.train);
      } else add(carriages);
    } else if (id === "tram") {
      for (const car of [-6.25, 6.25]) for (const door of [-3.6, 3.6]) route([0], [3.7, car + door], [4.4, car + door]);
      for (const d of [4.6, 6.1]) add(at(P.box(P.M.steel, 0, 0.08, -16, 0.13, 0.19, 16), d));
      for (const offset of [-6.25, 6.25]) add(at(P.bus(p.color), 5.4, offset, true));
      add(at(P.box(P.M.steel, 0, 3.3, -0.65, 1.5, 4.7, 0.65), 4.6));
    } else if (id === "bus" || id === "shuttle") {
      for (const door of [-3.6, 3.6]) route([0], [3.8, door], [5, door]);
      add(at(P.bus(p.color), 6, 0, true));
    } else if (id === "bike") {
      for (const side of [-1, 1]) for (const d of [-3, 0]) add(at(P.bikeStand(), d, side < 0 ? -12 : 6));
    } else if (id === "camp") {
      for (const side of [-1, 1]) for (let i = 0; i < 3; i++) add(at(P.camper(i), 2 + i * 2.9, side * 6.2));
    }
    if (routes.length) return;
    if (id === "metro") route([1.5], [2.4, 0, -2]);
    else if (id === "finish") route([8], [8, -26], [-71, -26]);
    else if (city || beach) {
      // Join the entrance from both directions along the pavement, not across the buildings.
      for (const side of [-1, 1]) {
        const room = u ? (side * u > 0 ? H - z : z) : (side * v < 0 ? W - x : x);
        const d = beach ? 6 : 2;
        route([0], [d, side * 3], [d, side * Math.min(38, Math.max(3, room + 1))]);
      }
    } else route([90]);
  }

  // ---------- the places of the event ----------
  for (const p of terrain.places) {
    let top = 0;
    if (p.kind === "stage" && p.pitch) pitch(p);
    else if (p.kind === "stage") top = stage(p);
    else if (p.kind === "food") food(p);
    else if (p.kind === "hall") hallFloor(p);
    // where its sign stands: over the middle of a stage, else on the point where paths join the place
    const st = p.kind === "stage" && p.stage;
    s.signs.set(p.id, st ? [(st.x0 + st.x1) / 2, top, (st.y0 + st.y1) / 2] : [p.x, 0, p.y]);
  }

  // a hall's tiled floor, the aisle from its door, and what stands inside
  function hallFloor(p) {
    const a = p.area, low = p.y < a.y0;
    s.rect(F.floor, 0.02, a);
    for (let x = a.x0 + 3; x < a.x1 - 0.5; x += 3) s.strip(F.seam, 0.025, x, a.y0, x, a.y1, 0.07);
    for (let y = a.y0 + 3; y < a.y1 - 0.5; y += 3) s.strip(F.seam, 0.025, a.x0, y, a.x1, y, 0.07);
    s.strip(F.copper, 0.03, p.x, a.y0, p.x, a.y1, 4.6); s.strip(F.aisle, 0.035, p.x, a.y0, p.x, a.y1, 4.3);
    // each hall of the site its own layout of stands
    const layout = terrain.places.filter(q => q.kind === "hall").indexOf(p);
    add(place(P.hallInside(a.x1 - a.x0, a.y1 - a.y0, low, p.id === "congres", p.color, p.x - a.x0, layout), a.x0, a.y0));
  }

  function stage(p) {
    const spec = venueSpec(p), st = p.stage, f = p.field, dir = { east: [1, 0], west: [-1, 0], south: [0, 1], north: [0, -1] }[spec.side];
    const look = terrain.id === "protest" ? "rally" : terrain.id === "stadsloop" ? "awards" : p.look;
    const made = P.stage({ width: spec.width, depth: spec.depth, color: p.color, look, roof: scenery.roof });
    if (p.movable) fitMovableStage(made, spec, new THREE.Box3().setFromObject(made.group));
    add(place(made.group, (st.x0 + st.x1) / 2, (st.y0 + st.y1) / 2, ...dir));
    // cleared setts on a winter square, sand where a stage stands on a beach of its own
    if (winter || p.ground === "sand") s.rect(winter ? F.paving : F.sand, 0.015, f);
    // the crowd barrier in front of the stage and the sound desk out in the field
    const across = dir[0] !== 0, front = across ? (dir[0] > 0 ? f.x0 : f.x1) : (dir[1] > 0 ? f.y0 : f.y1), w = across ? st.y1 - st.y0 : st.x1 - st.x0;
    // the field is the ground of the site, trodden, and worn most along the barrier (look.js setGround)
    const deep = across ? f.x1 - f.x0 : f.y1 - f.y0, wide = across ? f.y1 - f.y0 : f.x1 - f.x0, worn = front + (across ? dir[0] : dir[1]) * deep * 0.06;
    s.marks.push([(f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2, 1, 0, (f.x1 - f.x0) / 2, (f.y1 - f.y0) / 2, 1.5, 0, 0, 1, 0]);
    s.marks.push(across ? [worn, (f.y0 + f.y1) / 2, 1, 0, deep * 0.06, wide * 0.32, deep * 0.22, 0, 1, 0, 0] : [(f.x0 + f.x1) / 2, worn, 1, 0, wide * 0.32, deep * 0.06, deep * 0.22, 0, 1, 0, 0]);
    const mid = across ? (st.y0 + st.y1) / 2 : (st.x0 + st.x1) / 2, at = front + (across ? dir[0] : dir[1]) * 0.7;
    add(across ? place(P.crowdBarrier(w - 4), at, mid - w / 2 + 2, 0, 1) : place(P.crowdBarrier(w - 4), mid - w / 2 + 2, at, 1, 0));
    const desk = front + (across ? dir[0] : dir[1]) * deep * 0.62;
    if (!look) add(across ? place(P.soundDesk(p.color), desk, mid, ...dir) : place(P.soundDesk(p.color), mid, desk, ...dir));
    // its lights over the audience while it has a show (look.js)
    const d = made.deck, show = { x: (st.x0 + st.x1) / 2 + dir[0] * d.along, z: (st.y0 + st.y1) / 2 + dir[1] * d.along, facing: dir, width: d.width, depth: d.depth, height: made.height, color: p.color, field: { x0: f.x0, z0: f.y0, x1: f.x1, z1: f.y1 } };
    if (terrain.id === "grachtengordel") show.houseLight = true;
    s.stages.push({ p, show, screen: made.screen, extras: made.extras ?? [], color: new THREE.Color(p.color), deckTop: made.deckTop });
    return made.height;
  }

  // A stadium: the pitch, and stands that rise away from it from 3 m beside it. The visitors stand on the stands
  // (see elevation in view3d.js).
  function pitch(p) {
    const st = p.stage, f = p.field;
    s.rect(F.pitch, 0.015, st);
    const lines = [[st.x0 + 1, st.y0 + 1, st.x1 - 1, st.y0 + 1.15], [st.x0 + 1, st.y1 - 1.15, st.x1 - 1, st.y1 - 1], [st.x0 + 1, st.y0 + 1, st.x0 + 1.15, st.y1 - 1], [st.x1 - 1.15, st.y0 + 1, st.x1 - 1, st.y1 - 1], [(st.x0 + st.x1) / 2 - 0.07, st.y0 + 1, (st.x0 + st.x1) / 2 + 0.07, st.y1 - 1]];
    for (const [x0, y0, x1, y1] of lines) s.rect(F.paint, 0.03, { x0, y0, x1, y1 });
    const cx = (st.x0 + st.x1) / 2, cy = (st.y0 + st.y1) / 2;
    for (let i = 0; i < 48; i++) {
      const a = i * Math.PI / 24, b = (i + 1) * Math.PI / 24;
      s.strip(F.paint, 0.03, cx + 5 * Math.cos(a), cy + 5 * Math.sin(a), cx + 5 * Math.cos(b), cy + 5 * Math.sin(b), 0.2);
    }
    s.ellipse(F.paint, 0.03, cx, cy, 0.3, 0.3);
    for (const side of [-1, 1]) {
      const x = side < 0 ? st.x0 + 1 : st.x1 - 1;
      for (const [depth, half] of [[9, 11], [3, 5]]) {
        const end = x - side * depth;
        for (const y of [cy - half, cy + half]) s.strip(F.paint, 0.03, x, y, end, y, 0.2);
        s.strip(F.paint, 0.03, end, cy - half, end, cy + half, 0.2);
      }
      s.ellipse(F.paint, 0.03, x - side * 6, cy, 0.25, 0.25);
    }
    const stand = { x0: st.x0 - 3, y0: st.y0 - 3, x1: st.x1 + 3, y1: st.y1 + 3 }, height = P.standFloor(stand, f);
    add(P.stands(stand, f));
    s.pitches.push({ p, height });
  }

  // A food court: a row of food trucks and stalls along the side away from its point, tables on a deck before them and
  // strings of light over it all. Its look makes the stalls wooden chalets, fries carts, one long bar, or a bag pickup
  // instead of a food court. It is laid out in its own frame (courtFrame): u along the row, v from the back of the court
  // towards its point. People eat standing where v is over deep - 4.5: only what is small stands there.
  function food(p) {
    const a = p.area, { len, deep, put } = courtFrame(p), seed = Math.round(a.x0 * 3 + a.y0);
    const soft = !winter && !city && !beach && !harbour, bar = p.look === "beer", stalls = p.serve || terrain.custom;
    const raised = (made, u, v, y = 0.1) => { made.position.y = y; put(made, u, v); };
    if (soft) loose(F.chips, a, seed); else s.rect(winter ? F.snow : city ? F.paving : harbour ? F.asphalt : F.sand, 0.02, a);
    // trodden mud round the court (look.js setGround)
    if (soft) s.marks.push([(a.x0 + a.x1) / 2, (a.y0 + a.y1) / 2, 1, 0, (a.x1 - a.x0) / 2, (a.y1 - a.y0) / 2, 3, 0, 0.5, 0, 0, 0.45]);
    if (p.look === "bagdrop") put(P.bagPickup(len - 2, p.color), 1, 0.4);
    else if (stalls && bar) put(P.longBar(len - 2, p.color, beach), 1, 0.4);
    else if (stalls) for (const [make, u] of P.stallRow(len - 1.4, p.look || "food", seed)) put(make(), 0.7 + u, 1.95);
    // the deck: picnic tables in the shade of parasols, or in the cold tables to stand at
    const v0 = !stalls ? 1 : p.look === "bagdrop" ? 8.2 : bar ? 6 : 4.9, v1 = deep - 4.6, rows = Math.floor((v1 - v0 + 0.6) / 3), mid = len / 2;
    if (rows > 0) {
      const deck = P.box(F.decking, 0, 0, 0, len - 3, 0.1, v1 - v0); put(deck, 1.5, v0);
      const n = Math.floor((len - 3.6) / 3), step = (len - 3.6) / n;
      for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) {
        const u = 1.8 + (i + 0.5) * step, v = v0 + (r + 0.5) * (v1 - v0) / rows, k = i + r * 2 + seed;
        if (winter) { raised(P.furniture(k % 2 ? "barrel" : "high_table"), u - 0.6, v - 0.4); raised(P.furniture("high_table"), u + 0.7, v + 0.5); continue; }
        raised(P.furniture(k % 5 === 4 ? "chairs" : "picnic"), u, v);
        if ((i + r * 2) % 3 === 1) raised(P.parasolOver((i + r * 2) % 2 ? 1 + seed % 4 : 0), u, v);
      }
    }
    // tables to stand at among those who eat, boxes of green and bins along the front, away from the counters
    for (let u = 2.6, i = 0; u < len - 2; u += 4.6, i++) if (Math.abs(u - mid) > 3.4) put(P.furniture((i + seed) % 3 ? "high_table" : "barrel"), u, deep - (i % 2 ? 1.7 : 3.5));
    for (const side of [-1, 1]) {
      const end = side < 0 ? 1.3 : len - 1.3;
      put(P.furniture("planter"), end + side * -0.2, deep - 0.4); put(P.furniture("planter"), end + side * -2.1, deep - 0.4);
      put(P.furniture("litter"), end - side * 4.2, deep - 0.5);
      if (stalls) put(P.furniture("easel", { menu: p.look === "chalet" ? 6 : bar ? 2 : 7 }), mid + side * 4.6, deep - 1.2);
      if (stalls && !p.movable) put(P.furniture(side < 0 ? "crates" : "gas"), mid + side * len * 0.27, -0.45);
    }
    // warm lights strung to and fro between poles behind the stalls and along the front
    const spans = Math.max(1, Math.round((len - 1.2) / 9)), width = (len - 1.2) / spans, back = p.movable && stalls ? 0.4 : 0.25, front = deep - 0.35, high = 4.55;
    for (let i = 0; i <= spans; i++) {
      const u = 0.6 + i * width; put(P.furniture("mast"), u, front);
      if (i === spans) break;
      put(P.furniture("mast"), u + width / 2, back);
      put(P.stringOfLights([0, high, front], [width / 2, high, back], 0.8, 1), u, 0); put(P.stringOfLights([width / 2, high, back], [width, high, front], 0.8, 1), u, 0);
    }
  }
  // something strewn over an area, its edge ragged
  function loose(mat, a, seed) {
    const R = rng(seed), x = (a.x0 + a.x1) / 2, y = (a.y0 + a.y1) / 2, w = (a.x1 - a.x0) / 2, h = (a.y1 - a.y0) / 2, n = Math.round((w + h) * 3), rim = [];
    for (let i = 0; i < n; i++) {
      const t = i / n * 2 * Math.PI, c = Math.cos(t), d = Math.sin(t), r = 1 / (Math.abs(c) ** 9 + Math.abs(d) ** 9) ** (1 / 9), out = (R() - 0.35) * 0.9;
      rim.push([x + c * r * (w + out), y + d * r * (h + out)]);
    }
    s.tri(mat, 0.02, rim.flatMap((p, i) => [[x, y], p, rim[(i + 1) % n]]));
  }
  // A food court's own frame: its origin at the back corner, u along its row of stalls and v towards its point, which
  // may lie on any of its four sides. put(made, u, v) places something made with its front on the +z side facing the point.
  function courtFrame(p) {
    const a = p.area, side = p.y > a.y1 ? "s" : p.y < a.y0 ? "n" : p.x > a.x1 ? "e" : "w";
    const [ox, oy, ux, uy] = { s: [a.x0, a.y0, 1, 0], n: [a.x1, a.y1, -1, 0], e: [a.x0, a.y1, 0, -1], w: [a.x1, a.y0, 0, 1] }[side];
    const across = side === "s" || side === "n", at = (u, v) => [ox + u * ux - v * uy, oy + u * uy + v * ux];
    return { len: across ? a.x1 - a.x0 : a.y1 - a.y0, deep: across ? a.y1 - a.y0 : a.x1 - a.x0, at, ux, uy, put: (made, u, v) => add(place(made, ...at(u, v), ux, uy)) };
  }

  // ---------- what a terrain has only to look at (decor in terrains.js) ----------
  for (const d of terrain.decor || []) {
    if (d.kind === "christmasTree") add(place(P.christmasTree(d.h), d.x, d.y));
    // strings of lights across a street from y0 to y1, every 4 m from x0 to x1
    else if (d.kind === "garlands") for (let x = d.x0 + 2; x < d.x1 - 1; x += 4) add(place(P.garland(d.y1 - d.y0, d.h, d.h, 0.45), x, d.y0, 0, 1));
    else if (d.kind === "course") add(place(P.course(d.x1 - d.x0), d.x0, d.y));
    // a light mast h high, shining towards (tx, ty), with no tree close by
    else if (d.kind === "mast") { add(place(P.lightMast(d.h), d.x, d.y, d.tx - d.x, d.ty - d.y)); s.bare.push({ x0: d.x - 4, y0: d.y - 4, x1: d.x + 4, y1: d.y + 4 }); }
    // party lights on poles along a line through points, a span about every 8 m
    else if (d.kind === "festoon") for (let i = 1; i < d.points.length; i++) {
      const [ax, ay] = d.points[i - 1], [bx, by] = d.points[i], l = dist(ax, ay, bx, by), n = Math.max(1, Math.round(l / 8));
      for (let k = 0; k < n; k++) add(place(P.lightString(l / n), ax + (bx - ax) * k / n, ay + (by - ay) * k / n, bx - ax, by - ay));
    }
    else if (d.kind === "backstage") {
      // the working ground behind a stage, its trucks along its long side
      crewGround(d);
      const w = d.x1 - d.x0, h = d.y1 - d.y0;
      add(w >= h ? place(P.crewYard(w, h, 0), d.x0, d.y0) : place(P.crewYard(h, w, 1), d.x1, d.y0, 0, 1));
    }
    // a small island in a lake, with trees on it
    else if (d.kind === "island") {
      const R = rng(Math.round(d.x * 11 + d.y * 5));
      s.ellipse(F.bank, 0.07, d.x, d.y, d.rx + 0.8, d.ry + 0.8);
      s.ellipse(F.meadow, 0.09, d.x, d.y, d.rx, d.ry);
      for (let i = 0; i < d.rx; i++) { const a = i * 2.4, r = Math.sqrt((i + 0.4) / d.rx) * 0.75; s.trees.push([d.x + Math.cos(a) * d.rx * r, d.y + Math.sin(a) * d.ry * r, 1.4 + R(), 3.5 + R() * 3]); }
    }
    else if (d.kind === "lawn") s.rect(winter ? F.snow : F.meadow, 0.012, d);   // a park in a paved city
    else if (d.kind === "fountain") {
      const w = terrain.water.find(w => w.x === d.x && w.y === d.y);
      s.addReflected(place(P.fountain(Math.min(w.rx, w.ry) * 0.45), d.x, d.y));
      s.ellipse(F.foam, 0.055, d.x, d.y, 5.2, 5.2, 28);
      // a paved walk round the pond, and shrubs along it where nothing is built
      s.ellipse(F.paving, 0.016, d.x, d.y, w.rx + 5.5, w.ry + 5.5);
      const n = Math.round(Math.PI * (w.rx + w.ry + 16) / 5.5);
      for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI; s.trees.push([d.x + Math.cos(a) * (w.rx + 7.5), d.y + Math.sin(a) * (w.ry + 7.5), 1.1, 2 + (i % 3) * 0.4, 0]); }
    } else if (d.kind === "forest") {
      // a wood of pines and round trees
      const R = rng(Math.round(d.x0 * 13 + d.y0 * 7));
      for (let x = d.x0 + 2; x < d.x1; x += 4.2) for (let y = d.y0 + 2; y < d.y1; y += 4.2) {
        const tx = x + (R() - 0.5) * 3, ty = y + (R() - 0.5) * 3;
        if (tx < 0 || ty < 0 || tx > W || ty > H) s.trees.push([tx, ty, 2.2, 9 + R() * 5, R() < 0.65 ? 2 : 0]);
      }
      s.bare.push(d);
    } else if (d.kind === "beach") {
      // sand round a stage and on out past the fence, parasols and loungers outside
      s.rect(F.sand, 0.012, d);
      const R = rng(Math.round(d.x0 * 3 + d.y1));
      for (let x = d.x0 + 4, i = 0; x < d.x1 - 3; x += 8, i++) for (let y = Math.max(d.y0, H) + 6; y < d.y1 - 3; y += 9) if (R() < 0.6) add(place(P.parasol(i + Math.round(y)), x + (R() - 0.5) * 5, y + (R() - 0.5) * 5, 1, (R() - 0.5) * 0.6));
      s.bare.push(d);
    } else {
      // a building outside the fence: its front turned towards the site
      add(place(P.landmark(d.kind, d.x1 - d.x0, d.y1 - d.y0, d.h, W / 2 - (d.x0 + d.x1) / 2, H / 2 - (d.y0 + d.y1) / 2), d.x0, d.y0));
      s.bare.push(d);
    }
  }

  // ---------- the working side of the festival: the kit behind the food courts, and on open country the crew's yards
  // round the outside of the fence ----------
  s.works = [];
  for (const p of terrain.places) if (p.kind === "food" && p.area && p.serve) foodBack(p);
  // behind the row of stalls, past the edge of the court: power, water and waste, where nothing gets built
  function foodBack(p) {
    const { len, at, ux, uy } = courtFrame(p);
    const kit = [[P.generator, 3.6], [P.ibc, 1.4], [P.skip, 3.9], [P.bins, 1.5], [P.ibc, 1.4]];
    for (let u = 1, i = 0; u < len - 1; i++) {
      const [make, l] = kit[i % kit.length];
      if (u + l > len) break;
      const [x, y] = at(u + l / 2, -2.4), r = l / 2 + 0.4;
      if (!p.movable || venueKitFits(terrain, x, y, r)) s.works.push([make, x, y, r, ux, uy]);
      u += l + 0.8 + (i % 3) * 0.6;
    }
  }
  for (const [, x, y, r] of s.works) s.bare.push({ x0: x - r - 1, y0: y - r - 1, x1: x + r + 1, y1: y + r + 1 });
  // Tyres wear the meadow down to earth, with a soft fringe beyond the parked vehicles.
  function crewGround(r) {
    if (city || winter || beach) s.rect(F.gravel, 0.012, r);
    else if (!harbour) s.marks.push([(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, 1, 0, (r.x1 - r.x0) / 2, (r.y1 - r.y0) / 2, 2, 0, 0.88, 0, 0, 0.32]);
    s.bare.push(r);
  }
  if (!city && !beach) yards();
  // Outside the fence, on each side, the crew's yards on worn ground: a row of cabins, parked vans, containers
  // with a skip, power and light; all along the back of a stage; and a light tower either side of each entrance road.
  // Nothing lands on a road, the water, a building, the decor or another yard.
  function yards() {
    const R = rng(terrain.id.length * 4241 + 3), built = wallsOn(terrain);
    const crosses = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
    const hit = r => s.bare.some(b => crosses(r, b)) || built.some(b => crosses(r, b))
      || water.some(w => crosses(r, w.kind === "rect" ? { x0: w.x0 - 3, y0: w.y0 - 3, x1: w.x1 + 3, y1: w.y1 + 3 } : { x0: w.x - w.rx - 3, y0: w.y - w.ry - 3, x1: w.x + w.rx + 3, y1: w.y + w.ry + 3 }));
    for (const [ox, oy, ax, ay, L] of fenceSides()) {
      const at = (a, d) => [ox + ax * a + ay * d, oy + ay * a - ax * d];
      const box = (a0, a1, d0, d1) => { const [x0, y0] = at(a0, d0), [x1, y1] = at(a1, d1); return { x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) }; };
      // [make, a, d, fa, fd]: make() at (a, d), its +x turned fa along the fence and fd out from it
      const put = items => { for (const [make, a, d, fa, fd] of items) add(place(make(), ...at(a, d), ax * fa + ay * fd, ay * fa - ax * fd)); };
      const yard = (a0, len, deep, items) => {
        const r = box(a0 - 1, a0 + len + 1, 2, deep + 1);
        if (hit(r)) return;
        crewGround(r);
        put(items.map(([make, a, ...rest]) => [make, a0 + a, ...rest]));
      };
      // the entrances on this side: a light tower either side of the road, lighting it
      for (const p of outside) {
        if (p.kind !== "gate") continue;
        const [gx, gy] = gateOut(p);
        if (gx !== ay || gy !== -ax) continue;
        const a = (p.x - ox) * ax + (p.y - oy) * ay;
        for (const k of [-1, 1]) if (!hit(box(a + k * 9.5 - 1.5, a + k * 9.5 + 1.5, 3, 7))) put([[P.lightTower, a + k * 9.5, 5, 0, -k]]);
        s.bare.push(box(a - 13, a + 13, 0, 14));
      }
      // the stages whose back is on this side: how far along it they reach, and how close to the fence
      const along = r => { const as = [[r.x0, r.y0], [r.x1, r.y1]].map(([x, y]) => (x - ox) * ax + (y - oy) * ay), ds = [[r.x0, r.y0], [r.x1, r.y1]].map(([x, y]) => (x - ox) * ay - (y - oy) * ax); return { a0: Math.min(...as), a1: Math.max(...as), d: Math.max(...ds) }; };
      const stages = terrain.places.filter(p => p.kind === "stage" && p.stage && !p.pitch).map(p => along(p.stage)).filter(q => q.d > -18);
      for (let a = 4 + R() * 8; a < L - 6;) {
        const st = stages.find(q => a > q.a0 - 6 && a < q.a1);
        let len;
        if (st) {
          // behind a stage: power, containers, cases, a light tower and the crew's vans, all along its back
          len = 28;
          const seed = Math.floor(R() * 5);
          yard(a, len, 10, [[P.generator, 2, 4, 1, 0], [P.generator, 2, 6, 1, 0], [() => P.container(seed), 8.5, 4.5, 1, 0], [() => P.container(seed + 1), 8.5, 7.6, 1, 0],
            [P.flightCases, 13.5, 4, 1, 0], [P.flightCases, 13.5, 6.5, 1, 0], [P.lightTower, 16.5, 9.5, 1, 0], [() => P.van(seed), 19.5, 6.2, 0, 1], [() => P.van(seed + 2), 22.4, 6.2, 0, 1], [P.skip, 26, 4.5, 1, 0]]);
        } else if (R() < (scenery.quiet ?? 0.2)) { a += 8 + R() * 12; continue; }
        else {
          const k = R(), seed = Math.floor(R() * 5);
          if (k < 0.3) {
            const n = 2 + (R() < 0.5), items = [];
            for (let i = 0; i < n; i++) items.push([P.cabin, 3 + i * 6.4, 4.4, -1, 0]);
            len = n * 6.4 + 4;
            yard(a, len, 8, [...items, [P.generator, n * 6.4 + 2, 4, 0, 1], [P.bins, n * 6.4 + 2, 7, 1, 0]]);
          } else if (k < 0.55) {
            const n = 3 + (R() < 0.5), items = [];
            for (let i = 0; i < n; i++) items.push([() => (i === n - 1 ? P.pickup : P.van)(seed + i), 1.5 + i * 2.9, 6.6, 0, (i + seed) % 3 ? 1 : -1]);
            len = n * 2.9;
            yard(a, len, 10, items);
          } else if (k < 0.8) {
            len = 13;
            yard(a, len, 10, [[() => P.container(seed), 3.1, 4.5, 1, 0], [() => P.container(seed + 1), 9.6, 4.5, 1, 0], [P.skip, 3.5, 8.4, 1, 0], [P.barrierStack, 8.6, 8.4, 1, 0], [P.barrierStack, 11.4, 8.4, 0, 1]]);
          } else {
            len = 7;
            yard(a, len, 11, [[P.generator, 2, 4.2, 1, 0], [P.ibc, 4.8, 4, 1, 0], [P.ibc, 6.1, 4, 1, 0], [P.lightTower, 3, 9.5, 1, 0]]);
          }
        }
        a += len + 4 + R() * 8;
      }
    }
  }

  // ---------- where trees may stand, round the site and between what the terrain has ----------
  {
    const R = rng(terrain.id.length * 7919 + 11);
    const wet = (x, y, m) => water.some(w => w.kind === "rect" ? x > w.x0 - m && x < w.x1 + m && y > w.y0 - m && y < w.y1 + m : Math.hypot((x - w.x) / (w.rx + m), (y - w.y) / (w.ry + m)) < 1);
    const built = wallsOn(terrain), walled = (x, y, m) => built.some(w => x > w.x0 - m && x < w.x1 + m && y > w.y0 - m && y < w.y1 + m);
    const busy = (x, y, m) => {
      if (wet(x, y, m) || walled(x, y, m) || s.bare.some(r => x > r.x0 - m && x < r.x1 + m && y > r.y0 - m && y < r.y1 + m)) return true;
      for (const p of terrain.places) {
        if (dist(x, y, p.x, p.y) < m + 5) return true;
        for (const r of [p.stage, p.field, p.area]) if (r && x > r.x0 - m && x < r.x1 + m && y > r.y0 - m && y < r.y1 + m) return true;
      }
      return false;
    };
    // Inside the fence, where the player has not built (see buildNetwork): beside the back of every stage its power,
    // cases, a cabin and a light tower towards the field; and along the fence every so often a light tower, stacked
    // barriers, power and water, or a cabin, away from the entrances.
    const inside = [];
    const keep = (make, x, y, r, dx, dy) => { if (!busy(x, y, r) && !inside.some(w => dist(x, y, w[1], w[2]) < r + w[3])) inside.push([make, x, y, r, dx, dy]); };
    for (const p of terrain.places) {
      if (p.kind !== "stage" || !p.stage || p.pitch || city) continue;
      const st = p.stage, [ux, uy] = { east: [1, 0], west: [-1, 0], south: [0, 1], north: [0, -1] }[venueSpec(p).side], vx = -uy, vy = ux;
      const half = Math.abs(vx) * (st.x1 - st.x0) / 2 + Math.abs(vy) * (st.y1 - st.y0) / 2, deep = Math.abs(ux) * (st.x1 - st.x0) / 2 + Math.abs(uy) * (st.y1 - st.y0) / 2;
      const cx = (st.x0 + st.x1) / 2, cy = (st.y0 + st.y1) / 2;
      for (const k of [-1, 1]) {
        // (o along the side of the stage, u towards its field)
        const kit = (make, o, u, r, dx = ux, dy = uy) => {
          const x = cx + vx * k * (half + o) + ux * (u - deep), y = cy + vy * k * (half + o) + uy * (u - deep);
          if (!p.movable || venueKitFits(terrain, x, y, r)) keep(make, x, y, r, dx, dy);
        };
        kit(P.generator, 2.6, 2.5, 2);
        kit(P.flightCases, 2.4, 6.5, 1.6);
        kit(P.cabin, 7, 3, 3.3);
        kit(P.lightTower, 4, deep + 3, 2, -vx, -vy);
      }
    }
    const gates = terrain.places.filter(p => p.kind === "gate");
    for (const [ox, oy, ax, ay, L] of city || beach ? [] : fenceSides()) {
      const R2 = rng(Math.round(ox * 3 + oy * 7 + L));
      for (let a = 10 + R2() * 20; a < L - 8; a += 22 + R2() * 26) {
        const at = (u, d) => [ox + ax * u + ay * d, oy + ay * u - ax * d], [x, y] = at(a, -3);
        if (gates.some(p => dist(x, y, p.x, p.y) < 18)) continue;
        const k = R2();
        if (k < 0.35) keep(P.lightTower, ...at(a, -2.4), 2, ax, ay);
        else if (k < 0.6) { keep(P.barrierStack, ...at(a, -2.2), 1.5, ax, ay); keep(P.barrierStack, ...at(a + 2.8, -2.2), 1.5, ax, ay); }
        else if (k < 0.85) { keep(P.generator, ...at(a, -2.5), 2, ax, ay); keep(P.ibc, ...at(a + 2.8, -2.3), 1, ax, ay); }
        else keep(P.cabin, ...at(a, -3), 3.3, ax, ay);
      }
    }
    for (const w of inside) { s.works.push(w); const [, x, y, r] = w; s.bare.push({ x0: x - r, y0: y - r, x1: x + r, y1: y + r }); }
    // straw bales on a mown field, where nothing is built
    for (let i = 0; i < (scenery.bales || 0); i++) {
      const x = -34 + R() * (W + 68), y = -26 + R() * (H + 52), a = R() * 0.5;
      if (!busy(x, y, 1.6)) s.works.push([P.bale, x, y, 1.6, Math.cos(a), Math.sin(a)]);
    }
    // how much of the usual trees stands inside and outside the fence; in an orchard they stand in rows
    const [within, around] = scenery.trees || [1, 1];
    if (scenery.orchard) for (let y = -30; y < H + 30; y += 9) for (let x = -40; x < W + 40; x += 7) {
      const outside = x < -3 || y < -3 || x > W + 3 || y > H + 3;
      if (R() < (outside ? around : within) && !busy(x, y, 2.4) && (outside || x > 4 && y > 4 && x < W - 4 && y < H - 4)) s.trees.push([x + R(), y + R(), 2.3, 5 + R()]);
    }
    const area = city || beach || harbour || scenery.orchard ? 0 : (W + 80) * (H + 60) / (240 * 150);
    // Where the player may move a place, a tree that does not fit still takes its random height, so the others stay put.
    const steady = terrain.places.some(p => p.movable);
    for (let c = 0; c < 46 * area; c++) {
      const cx = -40 + R() * (W + 80), cy = -30 + R() * (H + 60), n = 2 + R() * 7;
      for (let k = 0; k < n; k++) {
        const x = cx + (R() - 0.5) * 16, y = cy + (R() - 0.5) * 11, big = R() > 0.3, r = big ? 2 + R() * 2 : 0.9 + R() * 0.6;
        const outside = x < -1 || y < -1 || x > W + 1 || y > H + 1;
        const fits = !busy(x, y, r) && (outside || x > 2 && y > 2 && x < W - 2 && y < H - 2), h = big && (fits || steady) ? r * 2.6 + R() * 3 : r * 1.4;
        if (fits && (!scenery.trees || R() < (outside ? around : within))) s.trees.push([x, y, r, h]);
      }
    }
    // Check nearby plots only after generating the usual groves. Adding
    // scenery outside the fence must not reroll trees inside the venue.
    if (s.plots) s.trees = s.trees.filter(([x, y, , , kind]) => kind !== undefined ||
      !s.plots.some(p => x > p.x0 && x < p.x1 && y > p.y0 && y < p.y1));
    // a city has round street trees in rows: along its edges, along its quays and round its ponds
    if (city) {
      const row = (x0, y0, x1, y1) => { const l = Math.hypot(x1 - x0, y1 - y0); for (let t = 4; t < l - 3; t += 8) { const x = x0 + (x1 - x0) * t / l, y = y0 + (y1 - y0) * t / l; if (!busy(x, y, 2.5)) s.trees.push([x, y, 1.9, 7 + R() * 1.5, 0]); } };
      row(6, 6, W - 6, 6); row(W - 6, 6, W - 6, H - 6); row(W - 6, H - 6, 6, H - 6); row(6, H - 6, 6, 6);
      for (const w of terrain.water) {
        if (w.kind === "ellipse") { const n = Math.round(Math.PI * (w.rx + w.ry + 9) / 8); for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI, x = w.x + Math.cos(a) * (w.rx + 5), y = w.y + Math.sin(a) * (w.ry + 5); if (!busy(x, y, 2)) s.trees.push([x, y, 1.9, 7 + R() * 1.5, 0]); } continue; }
        const alongX = w.x1 - w.x0 > w.y1 - w.y0, a = Math.max(0, alongX ? w.x0 : w.y0), b = Math.min(alongX ? W : H, alongX ? w.x1 : w.y1);
        for (const o of alongX ? [w.y0 - 5, w.y1 + 5] : [w.x0 - 5, w.x1 + 5]) alongX ? row(a, o, b, o) : row(o, a, o, b);
      }
    }
  }
  if (winter) P.frost(s.root);
  return s.finish(live);
}

// What follows from the player's network on top of ground (from buildGround). Returns the part with: doors (per
// toilet block, the doors and their colours when free), labels, bridges, and screens: every big screen with the stage it
// shows and where its wall stands, for the light it gives (setScreens in look.js).
export function buildNetwork(terrain, net, ground, renderer) {
  const F = materials(renderer), s = part(ground.water), trees = [], gates = [], clear = [];   // clear: [x, y, r] where no tree stands
  const beach = terrain.ground === "beach";
  const city = terrain.ground === "city" || terrain.ground === "harbour";   // both are paved
  const path = beach ? F.boardwalk : city ? F.walk : F.path, pathEdge = beach ? F.timberEdge : city ? F.walkEdge : F.pathEdge;
  Object.assign(s, { doors: new Map(), labels: [], bridges: [], ferries: [], screens: [] });
  const add = s.add;

  // ---------- the places that change with the network ----------
  for (const p of allPlaces(terrain, net)) {
    if (p.kind === "food") kiosk(p);
    else if (p.kind === "gate") gate(p);
    else if (p.kind === "hall") hall(p);
    else if (p.kind === "toilet") toilets(p);
    else if (p.kind === "shelter") { const a = p.area; add(place(P.shelterTent(a.x1 - a.x0, a.y1 - a.y0), a.x0, a.y0)); }
    else if (p.look === "screen") { bigScreen(p); continue; }
    if (p.built) s.labels.push({ x: p.label[0], y: 3.2, z: p.label[1], text: p.kind === "toilet" ? "WC" : p.kind === "food" ? L("Food") : "Tent", kind: "tag" });
  }
  // A big screen: its wall, and the field in front of it as the field of a stage (see stage in buildGround).
  function bigScreen(p) {
    const st = p.stage, f = p.field, x = (st.x0 + st.x1) / 2, z = (st.y0 + st.y1) / 2, mx = (f.x0 + f.x1) / 2, mz = (f.y0 + f.y1) / 2;
    const l = dist(x, z, mx, mz), dx = (mx - x) / l, dz = (mz - z) / l, shows = screenStage(terrain, p), color = shows?.color || p.color, picture = P.screenPicture(color);
    add(place(P.bigScreen(picture.material), x, z, dx, dz));
    const deep = SCREEN_FIELD.deep, wide = SCREEN_FIELD.across, front = l - deep / 2, at = (out, side) => [x + dx * out - dz * side, z + dz * out + dx * side];
    s.marks.push([mx, mz, dx, dz, deep / 2, wide / 2, 1.5, 0, 0, 1, 0]);
    s.marks.push([...at(front + deep * 0.06, 0), dx, dz, deep * 0.06, wide * 0.32, deep * 0.22, 0, 1, 0, 0]);
    add(place(P.crowdBarrier(12), ...at(front + 0.7, -6), -dz, dx));
    s.screens.push({ shows, picture, color, x, z, fx: dx, fz: dz, front });
    s.labels.push({ x, y: 7.2, z, text: L("Screen"), kind: "tag" });
  }
  function kiosk(p) {
    const svc = serviceOf(net, p);
    if (!svc) return;
    const shape = net.nodes.get(p.id), [ux, uy] = toKiosk(p, shape), extra = net.extra[p.id] || 0;
    if (p.look === "stall") {   // one the player built, its hatches towards its point
      const a = p.area, low = p.y < a.y0, stall = P.builtStall(a.x1 - a.x0, a.y1 - a.y0, svc.servers, extra);
      add(low ? place(stall, a.x1, a.y1, -1, 0) : place(stall, a.x0, a.y0));
    } else add(place(P.kiosk(svc.servers, extra, beach && p.look === "beer" ? "beach" : p.look), shape.x, shape.y, ux, uy));
    clear.push([shape.x + ux * 3, shape.y + uy * 3, svc.servers / 2 + 1.5]);
    s.marks.push([shape.x + ux * 3, shape.y + uy * 3, 1, 0, svc.servers / 2 + 1.5, svc.servers / 2 + 1.5, 2.5, 0, 0.5, 0, 1, 0.5]);
  }
  function toilets(p) {
    const a = p.area, n = serviceOf(net, p).servers, doorsLow = p.y < a.y0, extra = net.extra[p.id] || 0;
    // the doors in the order of cabin() in crowd.js, from the west; the cabins the player paid for are coral
    const made = P.toiletBlock(a.x1 - a.x0, a.y1 - a.y0, n, i => (doorsLow ? n - 1 - i : i) >= n - extra);
    add(doorsLow ? place(made.group, a.x1, a.y1, -1, 0) : place(made.group, a.x0, a.y0));
    const doors = doorsLow ? made.doors.reverse() : made.doors, free = doors.map(() => P.M.door);
    doors.forEach(d => { d.material = P.M.door; });
    s.doors.set(p.id, { doors, free });
    s.marks.push([(a.x0 + a.x1) / 2, (a.y0 + a.y1) / 2, 1, 0, (a.x1 - a.x0) / 2, (a.y1 - a.y0) / 2, 3, 0, 0.45, 0, 0, 0.6]);
  }
  // the queue pens the player drags beside a path
  for (const q of net.pens) {
    s.quad(F.gravel, 0.03, ...penCorners(q));
    clear.push([...penAt(q, q.len / 2, q.rows * PEN_ROW / 2), Math.hypot(q.len, q.rows * PEN_ROW) / 2 + 0.5]);
    add(P.queuePen(penTapes(q).map(([a, b]) => [...a, ...b])));
  }
  function gate(p) {
    const svc = serviceOf(net, p), out = gateOut(p), shape = { x: p.x, y: p.y, dir: out, side: [-out[1], out[0]] };
    const len = p.approach ? 2 : Math.max(2, Math.abs(out[0] ? (out[0] < 0 ? shape.x : W - shape.x) : (out[1] < 0 ? shape.y : H - shape.y)) + 0.5);
    const lanes = svc ? svc.servers : 0;
    const width = lanes ? lanes * LANE : Math.max(6, Math.min(MOUTH_MAX, armsAt(net, p.id).reduce((w, e) => w + KINDS[e.kind].w, 0)));
    const half = width / 2 + 0.5, opening = width + 2;
    if (!p.approach) {
      s.quad(city ? F.pavement : path, 0.04, atShape(shape, 0, -half), atShape(shape, len, -half), atShape(shape, len, half), atShape(shape, 0, half));
      for (const side of [-half, half]) s.strip(F.kerb, 0.042, ...atShape(shape, 0, side), ...atShape(shape, len, side), 0.2);
    }
    const queue = (p.approach || p.checkIn) && queueShape(net, p);
    const id = gateway(terrain, p);
    add(place(P.gate({ lanes, extra: net.extra[p.id] || 0, length: len, color: p.color, opening, id }), p.x, p.y, ...(p.approach ? queue.dir : out)));
    if (!p.approach) gates.push({ out, x: p.x, y: p.y, half: opening / 2 + 0.5, end: atShape(shape, len + GATE_ROAD, 0) });
    // the ground in and out of the gate is trodden bare
    const r = opening / 2 + 3;
    s.marks.push([p.x, p.y, 1, 0, r, r, 5, 0, 0.65, 0, 1]);
  }
  function hall(p) {
    const a = p.area, gaps = accessNodes(net, p.id).map(id => net.nodes.get(id)).map(n => [n.x - a.x0 - 3.5, n.y - a.y0 - 3.5, n.x - a.x0 + 3.5, n.y - a.y0 + 3.5]);
    add(place(P.hall(a.x1 - a.x0, a.y1 - a.y0, 6.5, gaps, p.color, p.look), a.x0, a.y0));
  }

  // ---------- the paths ----------
  // whether (x, y) lies within m of a path on the ground other than e, or on a plaza: no lamp or bin stands there
  const walkways = [...net.edges.values()].map(f => [f, ...edgeEnds(net, f), KINDS[f.kind].w / 2]);
  const plazas = [...net.nodes.values()].filter(n => n.plaza);
  const onPath = (x, y, m, e) => walkways.some(([f, a, b, hw]) => f !== e && projectOnSegment(x, y, a.x, a.y, b.x, b.y).d < hw + m)
    || gates.some(g => projectOnSegment(x, y, g.x, g.y, ...g.end).d < g.half + m)
    || clear.some(([cx, cy, r]) => dist(x, y, cx, cy) < r + m)
    || plazas.some(n => dist(x, y, n.x, n.y) < plazaR(n) + m);
  for (const e of net.edges.values()) {
    const [a, b] = edgeEnds(net, e), w = KINDS[e.kind].w, l = dist(a.x, a.y, b.x, b.y), ux = (b.x - a.x) / l, uy = (b.y - a.y) / l;
    if (e.kind === "ferry") {
      const boat = buildFerry({ add: s.addReflected }, net, e, P.M.model, bake);
      reflect(boat.hull);
      s.ferries.push(boat);
      continue;
    }
    if (e.kind === "service") {
      s.strip(F.service, 0.03, a.x, a.y, b.x, b.y, 2.6);
      for (let t = 0.7; t < l - 0.7; t += 2.8) s.strip(P.M.canvas, 0.035, a.x + ux * t, a.y + uy * t, a.x + ux * (t + 1.4), a.y + uy * (t + 1.4), 0.22);
      continue;
    }
    const span = apart(e.kind) && crossingSpan(net, e);
    if (span) {
      for (const [node, lip] of [[a, span.a], [b, span.b]]) {
        if (lip.inset) s.strip(path, 0.043, node.x, node.y, lip.x, lip.y, w);
      }
      if (e.kind === "tunnel") { tunnel(e, span, ux, uy); continue; }
      const stairs = e.kind === "stairs";
      bridge(span.a, span.b, w, span.l, stairs);
      s.bridges.push({ ...span, w, stairs });
    } else { s.strip(pathEdge, 0.035, a.x, a.y, b.x, b.y, w + 0.5); s.strip(path, 0.045, a.x, a.y, b.x, b.y, w); }
    const lift = isBridge(e.kind) ? DECK : 0, hw = w / 2;
    // on grass the verges either side, from plaza to plaza: trodden into earth along the edge, dry grass further out
    // (look.js setGround)
    if (!lift && !terrain.ground) {
      const s0 = a.plaza ? plazaR(a) : 0, s1 = l - (b.plaza ? plazaR(b) : 0), mid = (s0 + s1) / 2;
      for (const side of [1, -1]) s.marks.push([a.x + ux * mid - uy * side * (hw + 0.35), a.y + uy * mid + ux * side * (hw + 0.35), ux, uy, (s1 - s0) / 2, 0.5, Math.min(1.4, hw), 0, 0.62, 0, 0]);
    }
    if (e.divided) {
      const ramp = span && Math.min(RAMP, span.l / 3);
      const o = e.shift || 0, s0 = span ? span.a.inset + ramp : a.plaza ? plazaR(a) : 2;
      const s1 = l - (span ? span.b.inset + ramp : b.plaza ? plazaR(b) : 2);
      if (s1 > s0) {
        add(place(P.crowdBarrier(s1 - s0), a.x + ux * s0 - uy * o, a.y + uy * s0 + ux * o, ux, uy, lift));
        // from above the barrier is a dark line with feet, as on the map
        const along = t => [a.x + ux * t - uy * o, a.y + uy * t + ux * o];
        if (!lift) {
          s.strip(P.M.dark, 0.055, ...along(s0), ...along(s1), 0.3);
          for (let t = s0; t < s1 + 0.1; t += 2.2) { const [x, y] = along(t); s.strip(P.M.dark, 0.055, x + uy * 0.55, y - ux * 0.55, x - uy * 0.55, y + ux * 0.55, 0.16); }
        }
        // which way each side walks
        for (const [mid, u] of [[(o + hw) / 2, 1], [(o - hw) / 2, -1]]) for (let t = s0 + 3; t < s1 - 1; t += 9)
          s.chevron(lift ? P.M.white : F.dark, a.x + ux * t - uy * mid, a.y + uy * t + ux * mid, ux * u, uy * u, 0.5, lift + 0.06);
      }
    }
    if (e.oneway && !lift) {
      const dir = e.oneway === e.a ? 1 : -1;
      for (let t = 3; t < l - 2; t += 5) s.chevron(F.dark, a.x + ux * t, a.y + uy * t, ux * dir, uy * dir, Math.max(0.6, Math.min(1, hw * 0.4)));
    }
    if (e.sign) add(place(P.sign(), (a.x + b.x) / 2 - uy * (hw + 0.9), (a.y + b.y) / 2 + ux * (hw + 0.9)));
    // lamps along the path, every 9 m on one side, where the map has them, their light across the path, but none on
    // another path or a plaza; festoon lights strung between neighbouring lamps and bins by every third lamp
    if (!lift) {
      const t0 = a.plaza ? plazaR(a) + 1 : 4, gap = 9, side = (t, o) => [a.x + ux * t - uy * o, a.y + uy * t + ux * o];
      let k = 0, run = 0, waterside = false;
      const string = t => {
        if (run > 1) (waterside ? s.addReflected : add)(place(P.festoon(run - 1, gap), ...side(t - (run - 1) * gap, hw + 0.7), ux, uy));
        run = 0; waterside = false;
      };
      for (let t = t0; t < l - (b.plaza ? plazaR(b) : 0); t += gap, k++) {
        const [x, z] = side(t, hw + 0.7);
        if (onPath(x, z, 0.6, e)) { string(t - gap); continue; }
        const byWater = inWater(ground, x, z, 10);
        (byWater ? s.addReflected : add)(place(P.lampPost(hw + 0.7), x, z, ux, uy));
        waterside ||= byWater;
        if (k % 3 === 1 && !onPath(...side(t + 1.3, hw + 0.9), 0.8, e)) add(place(P.bins(), ...side(t + 1.3, hw + 0.9), ux, uy));
        run++;
        if (t + gap >= l - (b.plaza ? plazaR(b) : 0)) string(t);
      }
    }
  }
  for (const n of net.nodes.values()) {
    const arms = edgesAt(net, n.id).filter(e => !apart(e.kind) && e.kind !== "service");
    // The original access point can sit several metres outside the audience area.
    // Carry its surface to the edge, including the entrances created by the player.
    const venue = n.access ? net.nodes.get(n.access).place : n.place;
    if (venue?.field && arms.length) {
      const f = venue.field, x = Math.max(f.x0, Math.min(n.x, f.x1)), z = Math.max(f.y0, Math.min(n.y, f.y1));
      const width = Math.max(...arms.map(e => KINDS[e.kind].w));
      if (x !== n.x || z !== n.y) s.strip(path, 0.043, n.x, n.y, x, z, width);
      if (venue.pitch) {
        const side = x === f.x0 || x === f.x1, dx = side ? 0 : width / 2, dz = side ? width / 2 : 0;
        for (const sign of [-1, 1]) {
          const a = x + sign * dx, b = z + sign * dz;
          add(P.box(P.M.concrete, a - 0.25, 0, b - 0.25, a + 0.25, 3.2, b + 0.25));
        }
        add(P.box(P.M.green, x - dx - 0.35, 3.2, z - dz - 0.35, x + dx + 0.35, 4, z + dz + 0.35));
      }
    }
    if (n.plaza) plaza(n);
    else if (arms.length) {
      const r = Math.max(...arms.map(e => KINDS[e.kind].w)) / 2;
      s.ellipse(pathEdge, 0.034, n.x, n.y, r + 0.25, r + 0.25, 28); s.ellipse(path, 0.044, n.x, n.y, r, r, 28);
    }
    if (n.dose) metering(n);
  }

  function plaza(n) {
    const r = plazaR(n), island = islandR(n);
    s.ellipse(pathEdge, 0.035, n.x, n.y, r + 0.3, r + 0.3); s.ellipse(path, 0.046, n.x, n.y, r, r);
    s.ellipse(F.island, 0.06, n.x, n.y, island, island, 28);
    const kerb = new THREE.Mesh(new THREE.CylinderGeometry(island + 0.35, island + 0.35, 0.25, 32, 1, true), P.M.white);
    kerb.position.set(n.x, 0.12, n.y); add(kerb);
    trees.push([n.x, n.y, Math.min(2.4, island * 0.8), 6]);
    // walk round it anticlockwise
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4 + 0.4, rr = (island + r) / 2 + 0.5;
      s.chevron(F.dark, n.x + rr * Math.cos(a), n.y + rr * Math.sin(a), Math.sin(a), -Math.cos(a), 0.45);
    }
  }

  // a dosing gate: the boom people wait at, the box they wait in (as in paintNetwork) and the board with its rate
  function metering(n) {
    const e = doseArm(net, n);
    if (!e) return;
    const from = net.nodes.get(e.a === n.id ? e.b : e.a), l = dist(n.x, n.y, from.x, from.y), ux = (n.x - from.x) / l, uy = (n.y - from.y) / l;
    const hw = KINDS[e.kind].w / 2, lo = doseSide(e, from), at = (along, out) => [n.x - ux * along - uy * out, n.y - uy * along + ux * out];
    const y = isBridge(e.kind) ? DECK : 0;
    add(place(P.meteringBoom(hw - lo), ...at(0.5, lo), ux, uy, y));
    add(place(P.doseSign(n.dose.rate * PER_HOUR), ...at(0.5, hw + 0.5), 1, 0, y));
    if (!y) for (const out of [lo + 0.2, hw - 0.2]) for (let t = 0.9; t < Math.min(l - 1, 9); t += 1.5) s.strip(P.M.canvas, 0.06, ...at(t, out), ...at(Math.min(t + 0.9, Math.min(l - 1, 9)), out), 0.16);
  }

  function bridge(a, b, w, l, stairs) {
    const add = s.addReflected;
    const ux = (b.x - a.x) / l, uy = (b.y - a.y) / l, nx = -uy * w / 2, ny = ux * w / 2, steps = Math.ceil(l), pos = [];
    const at = k => { const t = k / steps; return [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, deckHeight(t, l) + 0.05]; };
    for (let k = 0; k < steps; k++) {
      const [x0, z0, h0] = at(k), [x1, z1, h1] = at(k + 1);
      // the deck on top and its two edges, open underneath
      pos.push(x0 + nx, h0, z0 + ny, x1 + nx, h1, z1 + ny, x1 - nx, h1, z1 - ny, x0 + nx, h0, z0 + ny, x1 - nx, h1, z1 - ny, x0 - nx, h0, z0 - ny);
      for (const side of [1, -1]) {
        const px = nx * side, pz = ny * side;
        pos.push(x0 + px, h0, z0 + pz, x0 + px, h0 - 0.45, z0 + pz, x1 + px, h1 - 0.45, z1 + pz, x0 + px, h0, z0 + pz, x1 + px, h1 - 0.45, z1 + pz, x1 + px, h1, z1 + pz);
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    const deck = new THREE.Mesh(g, F.deck); deck.castShadow = deck.receiveShadow = true;
    add(deck);
    // from above, as on the map: the seams between the planks and a dark rail along each edge
    const up = t => deckHeight(t / l, l) + 0.07;
    const end = stairs ? Math.min(RAMP, l / 3) : 0;
    if (stairs) {
      const flight = stairFlight(P, w, l);
      add(place(flight, a.x, a.y, ux, uy), place(flight.clone(), b.x, b.y, -ux, -uy));
    }
    for (let t = end + 0.4; t < l - end; t += 0.65) { const x = a.x + ux * t, z = a.y + uy * t; s.strip(F.plank, up(t), x + nx, z + ny, x - nx, z - ny, 0.1); }
    for (let k = 0; k < steps; k++) {
      const t0 = k / steps * l, t1 = (k + 1) / steps * l;
      for (const side of [1, -1]) s.strip(F.rail, up((t0 + t1) / 2) + 0.01, a.x + ux * t0, a.y + uy * t0, a.x + ux * t1, a.y + uy * t1, 0.28, side * (w / 2 - 0.1));
    }
    // railings along both edges, piece by piece, following the ramps
    const n = Math.max(1, Math.round(l / 2.5)), piece = l / n, turn = -Math.atan2(uy, ux);
    for (let i = 0; i < n; i++) {
      const h0 = deckHeight(i / n, l), h1 = deckHeight((i + 1) / n, l), mid = (i + 0.5) * piece;
      for (const side of [1, -1]) {
        const r = P.railing(Math.hypot(piece, h1 - h0));
        r.position.set(a.x + ux * mid + nx * side, (h0 + h1) / 2 + 0.05, a.y + uy * mid + ny * side); r.rotation.set(0, turn, Math.atan2(h1 - h0, piece), "YXZ");
        add(r);
      }
    }
    // piers where the deck is up
    for (let t = Math.min(RAMP, l / 3); t < l - Math.min(RAMP, l / 3) + 0.01; t += 8) for (const side of [1, -1]) {
      add(P.box(P.M.steel, a.x + ux * t + nx * side * 0.9 - 0.15, 0, a.y + uy * t + ny * side * 0.9 - 0.15, a.x + ux * t + nx * side * 0.9 + 0.15, DECK, a.y + uy * t + ny * side * 0.9 + 0.15));
    }
  }

  // A tunnel runs under the ground: its course a dark band with dashed edges, a ramp down at each mouth. Who walks in it
  // is drawn through the ground (see the x-ray figures in figures.js).
  function tunnel(e, { a, b, l }, ux, uy) {
    s.strip(F.tunnel, 0.07, a.x, a.y, b.x, b.y, 3);
    for (const o of [1.5, -1.5]) for (let t = 0; t < l; t += 2.4) s.strip(F.dark, 0.075, a.x + ux * t, a.y + uy * t, a.x + ux * Math.min(l, t + 1.3), a.y + uy * Math.min(l, t + 1.3), 0.22, o);
    for (const [n, m, id] of [[a, b, e.a], [b, a, e.b]]) {
      if (!isMouth(net, net.nodes.get(id))) continue;
      const dx = (m.x - n.x) / l, dy = (m.y - n.y) / l, r = Math.min(5, l / 2);
      s.strip(F.tunnel, 0.08, n.x, n.y, n.x + dx * r, n.y + dy * r, 3);
      for (const o of [1.7, -1.7]) add(place(P.box(P.M.concrete, 0, 0, -0.15, r, 0.9, 0.15), n.x - dy * o, n.y + dx * o, dx, dy));
      add(place(P.box(P.M.concrete, -0.25, 0, -1.9, 0.25, 1.2, 1.9), n.x + dx * r, n.y + dy * r, dx, dy));
    }
  }

  // ---------- first aid ----------
  for (const q of net.posts) {
    const link = edgeAt(net, q.x, q.y, POST_LINK, true);
    if (link) s.strip(path, 0.04, q.x, q.y, link.x, link.y, 1.2);
    else add(P.box(P.M.red, q.x + 2.2, 0, q.y - 2.3, q.x + 2.8, 3.2, q.y - 1.7));
    add(place(P.firstAidTent(), q.x, q.y));
  }

  // ---------- the fence round the site, open at the entrances ----------
  {
    const sides = [[[0.3, 0.3], [W - 0.3, 0.3], [0, -1]], [[W - 0.3, 0.3], [W - 0.3, H - 0.3], [1, 0]], [[W - 0.3, H - 0.3], [0.3, H - 0.3], [0, 1]], [[0.3, H - 0.3], [0.3, 0.3], [-1, 0]]];
    for (const [st, e, out] of sides) {
      const l = dist(...st, ...e), ux = (e[0] - st[0]) / l, uy = (e[1] - st[1]) / l, cuts = [];
      for (const g of gates) if (g.out[0] === out[0] && g.out[1] === out[1]) { const at = (g.x - st[0]) * ux + (g.y - st[1]) * uy; cuts.push([at - g.half, at + g.half]); }
      const wet = t => inWater(terrain, st[0] + ux * t, st[1] + uy * t, 0);
      for (let t = 0; t < l; t += 1) if (wet(t)) { let t1 = t; while (t1 < l && wet(t1)) t1++; cuts.push([t - 1, t1 + 1]); t = t1; }
      let t = 0;
      for (const [c0, c1] of cuts.sort((p, q) => p[0] - q[0])) { if (c0 > t) fence(st, ux, uy, t, c0); t = Math.max(t, c1); }
      if (t < l) fence(st, ux, uy, t, l);
    }
  }
  function fence(st, ux, uy, t0, t1) {
    if (t1 - t0 < 0.5) return;
    const x0 = st[0] + ux * t0, z0 = st[1] + uy * t0, len = t1 - t0;
    add(place(P.heras(len), x0, z0, ux, uy));
    // the verge along it is dry, never mown (look.js setGround)
    s.marks.push([x0 + ux * len / 2, z0 + uy * len / 2, ux, uy, len / 2, 0.6, 2.5, 0, 0.3, 0, 0]);
    // from above: the fence as a dark line, as on the map
    s.strip(F.dark, 0.05, x0, z0, x0 + ux * len, z0 + uy * len, 0.15);
  }

  // ---------- the trees of the ground that nothing built stands on, and one on every plaza ----------
  {
    const boxes = [...net.edges.values()].map(e => {
      const [a, b] = edgeEnds(net, e), m = KINDS[e.kind].w / 2 + 1;
      return { a, b, m, x0: Math.min(a.x, b.x) - m, x1: Math.max(a.x, b.x) + m, y0: Math.min(a.y, b.y) - m, y1: Math.max(a.y, b.y) + m };
    });
    const built = allPlaces(terrain, net).filter(p => p.built).map(p => ({ x: p.x, y: p.y, area: placeBounds(p) }));
    const busy = (x, y, m) => {
      if (gates.some(g => projectOnSegment(x, y, g.x, g.y, ...g.end).d < g.half + m)) return true;
      for (const e of boxes) if (x > e.x0 - m && x < e.x1 + m && y > e.y0 - m && y < e.y1 + m && projectOnSegment(x, y, e.a.x, e.a.y, e.b.x, e.b.y).d < e.m + m) return true;
      for (const n of plazas) if (dist(x, y, n.x, n.y) < plazaR(n) + m) return true;
      for (const q of net.posts) if (dist(x, y, q.x, q.y) < 4 + m) return true;
      for (const [cx, cy, r] of clear) if (dist(x, y, cx, cy) < r + m) return true;
      for (const p of built) if (dist(x, y, p.x, p.y) < m + 5 || x > p.area.x0 - m && x < p.area.x1 + m && y > p.area.y0 - m && y < p.area.y1 + m) return true;
      return false;
    };
    for (const t of ground.trees) if (!busy(t[0], t[1], t[2])) trees.push(t);
    for (const [make, x, y, r, dx, dy] of ground.works) if (!busy(x, y, r)) add(place(make(), x, y, dx, dy));
  }
  // the shade under each tree's crown
  for (const [x, z, r] of trees) s.marks.push([x, z, 1, 0, r * 0.7, r * 0.7, r * 0.5, 0.35, 0, 0, 1]);
  // Low ones are shrubs. Of the rest (kind 0 round, 1 poplar, 2 conifer, or none given) mostly oaks and limes, some
  // birches, poplars, pines and spruces; each turned, and tinted one of a few greens, now and then an autumn one.
  const live = trees.length ? P.forest(trees.map(([x, z, r, h]) => [x, z, r, h, h < 3.2])) : [];
  for (const boat of s.ferries) live.push(boat.root);
  return s.finish(live);
}

// Frees what a part holds on the GPU. Shared geometries (the models of glb.js) stay; of the materials only the stages'
// screens are a part's own.
export function dispose(s) {
  s.root.traverse(o => {
    if (o.isInstancedMesh) o.dispose();
    if (o.geometry && !o.userData.shared) o.geometry.dispose();
  });
  for (const st of s.stages || []) st.screen.material.dispose();
}

// Turns the meshes under root that do not move into a few: the copies of each shared model (glb.js) into one
// instanced mesh, the rest into one mesh per material. Keeps the ones that move apart. Gathers the lamps of the props
// into lights, where they stand on the site, and the footprint of each that stands on the ground and casts a shadow
// into marks (see setGround in look.js).
const corner = new THREE.Vector3(), cornerX = new THREE.Vector3(), cornerZ = new THREE.Vector3(), cornerY = new THREE.Vector3();
function footprint(o, marks) {
  const g = o.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  const { min, max } = g.boundingBox, m = o.matrixWorld;
  corner.set(min.x, min.y, min.z).applyMatrix4(m); cornerX.set(max.x, min.y, min.z).applyMatrix4(m);
  cornerZ.set(min.x, min.y, max.z).applyMatrix4(m); cornerY.set(min.x, max.y, min.z).applyMatrix4(m);
  const height = cornerY.y - corner.y;
  if (corner.y > 0.5 || height < 0.3) return;
  const ux = (cornerX.x - corner.x) / 2, uz = (cornerX.z - corner.z) / 2, vx = (cornerZ.x - corner.x) / 2, vz = (cornerZ.z - corner.z) / 2;
  const hu = Math.hypot(ux, uz), hv = Math.hypot(vx, vz);
  if (hu * hv < 0.01) return;
  marks.push([corner.x + ux + vx, corner.z + uz + vz, ux / hu, uz / hu, hu, hv, Math.min(1.6, Math.max(0.25, height * 0.18)), Math.min(0.85, 0.4 + height * 0.06), 0, 0, 0]);
}
function bake(root, lights, marks) {
  root.updateMatrixWorld(true);
  const wood = [], groups = new Map(), copies = new Map(), keep = [], at = new THREE.Vector3(), along = new THREE.Vector3();
  root.traverse(o => {
    for (const l of o.userData.lights || []) {
      at.set(l.x, l.y || 0, l.z).applyMatrix4(o.matrixWorld);
      const out = { ...l, x: at.x, y: at.y, z: at.z };
      // a pool of its own: where it lies and which way its radius runs
      if (l.at) {
        at.set(l.at[0], 0, l.at[1]).applyMatrix4(o.matrixWorld); along.set(1, 0, 0).transformDirection(o.matrixWorld);
        Object.assign(out, { px: at.x, pz: at.z, ax: along.x, az: along.z });
      }
      lights.push(out);
    }
    if (o.userData.tree) { wood.push(o.userData.tree); return; }
    if (!o.isMesh) return;
    if (o.isInstancedMesh || o.userData.dynamic) { keep.push(o); return; }
    if (o.castShadow && !o.material.transparent) footprint(o, marks);
    const layers = o.layers.mask & ~(1 << REFLECTED);
    const key = o.material.uuid + (o.castShadow ? "+" : "") + layers + (o.userData.shared ? o.geometry.uuid : "");
    const into = o.userData.shared ? copies : groups;
    if (!into.has(key)) into.set(key, { material: o.material, shadow: o.castShadow, layers, parts: [] });
    into.get(key).parts.push(o);
  });
  // a few copies, or many of a small shape, cost less merged with the rest of their material than drawn apart
  for (const [key, { material, shadow, layers, parts }] of copies) if (parts.length < 4 || parts.length * parts[0].geometry.attributes.position.count < 20000) {
    copies.delete(key);
    const to = material.uuid + (shadow ? "+" : "") + layers;
    if (!groups.has(to)) groups.set(to, { material, shadow, layers, parts: [] });
    groups.get(to).parts.push(...parts);
  }
  for (const o of keep) root.attach(o);
  for (const child of [...root.children]) if (!keep.includes(child)) root.remove(child);
  if (wood.length) root.add(...P.forest(wood, false));
  for (const { material, shadow, layers, parts } of copies.values()) {
    const m = new THREE.InstancedMesh(parts[0].geometry, material, parts.length);
    m.castShadow = shadow; m.receiveShadow = parts[0].receiveShadow; m.userData.shared = true; m.frustumCulled = false; m.layers.mask = layers;
    packReflection(m, parts);
    parts.forEach((o, i) => m.setMatrixAt(i, o.matrixWorld));
    root.add(m);
  }
  // Each part is written straight into the merged arrays, moved to where it stands, its triangles kept indexed: the
  // network is built again after every change while building, so this has to be quick.
  const normals = new THREE.Matrix3();
  for (const { material, shadow, layers, parts } of groups.values()) {
    const g = new THREE.BufferGeometry(), m = new THREE.Mesh(g, material);
    m.layers.mask = layers;
    packReflection(m, parts);
    let n = 0, ni = 0;
    for (const { geometry: g } of parts) { n += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
    const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uv = new Float32Array(n * 2), index = new Uint32Array(ni);
    const colors = material.vertexColors ? new Float32Array(n * 3) : null;
    let at = 0, ai = 0;
    for (const o of parts) {
      // plain arrays of floats: the props of props.js and glb.js and the flat ground
      const g = o.geometry, p = g.attributes.position.array, nr = g.attributes.normal?.array, u = g.attributes.uv?.array, c = g.attributes.position.count;
      const m = o.matrixWorld.elements, k = normals.getNormalMatrix(o.matrixWorld).elements;
      for (let i = 0; i < c; i++) {
        const i3 = i * 3, x = p[i3], y = p[i3 + 1], z = p[i3 + 2], o3 = (at + i) * 3;
        pos[o3] = m[0] * x + m[4] * y + m[8] * z + m[12]; pos[o3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]; pos[o3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
        if (nr) {
          const a = nr[i3], b = nr[i3 + 1], d = nr[i3 + 2], nx = k[0] * a + k[3] * b + k[6] * d, ny = k[1] * a + k[4] * b + k[7] * d, nz = k[2] * a + k[5] * b + k[8] * d, l = Math.hypot(nx, ny, nz) || 1;
          nrm[o3] = nx / l; nrm[o3 + 1] = ny / l; nrm[o3 + 2] = nz / l;
        }
      }
      if (u) uv.set(u, at * 2);
      // a model's colours are 16-bit in its file
      if (colors) {
        const col = g.attributes.color, a = col.array, s = col.itemSize, scale = !col.normalized ? 1 : a instanceof Uint16Array ? 1 / 65535 : 1 / 255;
        for (let i = 0; i < c; i++) for (let j = 0; j < 3; j++) colors[(at + i) * 3 + j] = a[i * s + j] * scale;
      }
      if (g.index) for (let j = 0, a = g.index.array; j < a.length; j++) index[ai++] = a[j] + at;
      else for (let j = 0; j < c; j++) index[ai++] = at + j;
      at += c;
      if (!o.userData.shared) g.dispose();
    }
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3)); g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    if (colors) g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    // drawn whole: no bounding sphere to work out after every change
    m.castShadow = shadow; m.receiveShadow = !material.transparent; m.frustumCulled = false;
    if (material.transparent) m.renderOrder = 1;
    root.add(m);
  }
}
