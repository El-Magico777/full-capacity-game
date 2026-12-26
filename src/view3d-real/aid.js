// Who fainted and who helps them, as real figures: the visitors of near.js going to the ground, and first aid workers in
// high-visibility clothes, two by two (assets/real/near_aid.*, made by art/real/near_aid.py). They are models from any
// distance, because there are only a few of them. The simulation knows where someone fell and where a team is; what
// happens in between (sinking down, making way, kneeling beside someone, getting up again) is only drawn.
import * as THREE from "../../vendor/three.module.min.js";
import { fetchOk, unpacked } from "../view3d/glb.js";
import { TURN, later, picture } from "./files.js";
import { FIGURE_STENCIL, DRESS, PEOPLE, peopleMaps } from "./impostor.js";
import { BONES, POSE, CUT, material, split, PERSON_PARTS } from "./near.js";

const SINK = 2.4, RISE = 2.4, PART = 3, SHARP = 13;      // seconds of the evening to go down, to get up and for the others to make way; metres with the full model
const HALF = 0.72, ROOM = [1.35, 3.1];                  // half of someone on the ground, and how far off the others stand: nobody within the first, all as they were from the second
const RUN = 0, WALK = 25, KNEEL = 50, TREAT = 62, LOOP = 24, KNEEL_STEPS = 11, TREAT_LOOP = 16;   // where the clips of a worker begin, and their length
const FAR = HALF + ROOM[1];
const REACH = [0.62, 0.86], PACE = 2.7;                 // from their knees to the middle of who they help, for each of the two; metres a second on the last bit
const smooth = (a, b, v) => { const k = Math.min(1, Math.max(0, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
const turnTo = (from, to, k) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * k;

// iA: x, height, z, heading; iB: up to three poses, as rows of the bones, and the seed; iC: the share of the second and
// the third pose, and how the ground slopes under someone who lies on it
const VERTEX = `
attribute vec4 iA, iB, iC, bone, hold;
uniform sampler2D uBones;
varying vec2 vSheet; varying float vSeed, vHigh, vRest, vFade; flat varying int vKind;${POSE}
vec3 held, heldNormal;
void between(float row, float k, inout vec4 a, inout vec4 b, inout vec4 c) {
  float f = fract(row); int at = int(floor(row));
  pose(at, k * (1.0 - f), a, b, c); if (f > 0.0) pose(at + 1, k * f, a, b, c);
}
void person() {
  float size = 0.94 + fract(iB.w * 13.1) * 0.12; vec4 a = vec4(0.0), b = a, c = a;
  vKind = int(floor(fract(iB.w * 97.1) * ${PEOPLE.kinds}.0)); vSeed = iB.w; vSheet = uv; vFade = 0.0;
  between(iB.x, 1.0 - iC.x - iC.y, a, b, c); if (iC.x > 0.0) between(iB.y, iC.x, a, b, c); if (iC.y > 0.0) between(iB.z, iC.y, a, b, c);
  vec4 p = vec4(position * 2.5, 1.0); vec3 q = vec3(dot(a, p), dot(b, p), dot(c, p)), n = vec3(dot(a.xyz, normal), dot(b.xyz, normal), dot(c.xyz, normal));
  float co = cos(iA.w), si = sin(iA.w); vec2 flat_ = vec2(q.x * co - q.z * si, q.x * si + q.z * co) * size;
  vRest = p.y; vHigh = max(1.0, q.y);   // the crowd round them does not put them in the dark
  held = iA.xyz + vec3(flat_.x, q.y * size + dot(flat_, iC.zw), flat_.y); heldNormal = vec3(n.x * co - n.z * si, n.y, n.x * si + n.z * co);
}`;
function shadowOf(uBones, key) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    sh.uniforms.uBones = uBones;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>" + VERTEX).replace("#include <begin_vertex>", "person(); vec3 transformed = held;");
  };
  m.customProgramCacheKey = () => key;
  return m;
}
const boneTexture = (file, at, rows) => {
  const t = new THREE.DataTexture(new Uint16Array(file, at, BONES * 12 * rows), BONES * 3, rows, THREE.RGBAFormat, THREE.HalfFloatType);
  t.needsUpdate = true; return t;
};
// the soft dark where someone touches the ground, which the sun's shadow does not draw at night
const UNDER = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  vertexShader: "varying vec2 vP; void main() { vP = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }",
  fragmentShader: "varying vec2 vP; void main() { float d = max(0.0, 1.0 - dot(vP, vP)); gl_FragColor = vec4(0.0, 0.0, 0.0, 0.62 * d * (2.0 - d)); }" });
// A thin pale ring round who is on the ground, over the crowd: from afar it stays wide enough to find. iD: x, height, z, radius.
const RING = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, uniforms: { uClock: peopleMaps.uClock, uHalf: { value: 450 } },
  vertexShader: `attribute vec4 iD; uniform float uHalf, uClock; varying vec2 vP; varying float vPixel, vClose;
void main() {
  float metre = projectionMatrix[1][1] * uHalf / (projectionMatrix * viewMatrix * vec4(iD.xyz, 1.0)).w, r = max(iD.w, 12.0 / metre) * (1.0 + 0.04 * sin(uClock * 2.2));
  vClose = smoothstep(22.0, 60.0, metre); vPixel = 1.0 / (metre * r); vP = position.xz * (1.0 + 4.0 * vPixel);
  gl_Position = projectionMatrix * viewMatrix * vec4(iD.xyz + vec3(vP.x, 0.0, vP.y) * r, 1.0);
}`,
  fragmentShader: `varying vec2 vP; varying float vPixel, vClose;
void main() {
  float d = abs(length(vP) - 1.0), wide = max(vPixel * 1.3, 0.012), soft = max(fwidth(length(vP)), 1e-4), line = 1.0 - smoothstep(wide - soft, wide + soft, d), rim = 1.0 - smoothstep(wide, wide * 2.6 + soft, d);
  gl_FragColor = vec4(mix(vec3(0.02, 0.03, 0.035), vec3(1.0, 0.95, 0.84), line), max(line * 0.95, rim * 0.5) * (1.0 - 0.65 * vClose));
}` });

// open: whether someone could be at a spot; propsNear: the footprints of what stands near it; heightAt: the height of the ground there
export function createAid(scene, overlays, look, near, { open, propsNear, heightAt }) {
  const parts = [], kept = new WeakMap();   // kept: who lies there and since when, per evening or recording, because a clip shows two in turn
  let lying = new Map(), taken = [], teams = [], source = null, aidClock = NaN, workers = null, fallen = null, info = null, shadows = false, loaded = 0;
  const instanced = (geometry, mat, order, depth) => {
    const g = new THREE.InstancedBufferGeometry(), data = {}, mesh = new THREE.Mesh(g, mat);
    for (const name in geometry.attributes) if (!/^i[A-D]$/.test(name)) g.setAttribute(name, geometry.attributes[name]);
    g.setIndex(geometry.index); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    const p = { mesh, n: 0, size: 0 };
    p.grow = size => {
      g.dispose(); p.size = size;
      for (const name of ["iA", "iB", "iC"]) { const a = new Float32Array(size * 4); if (data[name]) a.set(data[name]); data[name] = a; g.setAttribute(name, new THREE.InstancedBufferAttribute(a, 4).setUsage(THREE.DynamicDrawUsage)); }
    };
    p.put = (...v) => { if (p.n >= p.size) p.grow(p.size * 2); for (let i = 0; i < 12; i++) data[i < 4 ? "iA" : i < 8 ? "iB" : "iC"][p.n * 4 + i % 4] = v[i]; p.n++; };
    p.send = () => { mesh.visible = p.n > 0; g.instanceCount = p.n; if (p.n) for (const name in data) g.attributes[name].needsUpdate = true; };
    p.grow(4); mesh.frustumCulled = false; mesh.renderOrder = order; mesh.visible = false; mesh.userData.dynamic = mesh.userData.impostor = true; mesh.customDepthMaterial = depth; mesh.castShadow = shadows;
    scene.add(mesh); parts.push(p);
    return p;
  };
  const sheet = picture(new THREE.Texture(), "assets/real/near_aid.webp", TURN.near);
  sheet.flipY = false; sheet.anisotropy = 8; sheet.colorSpace = THREE.SRGBColorSpace;
  let downBones = null;
  later(TURN.near, async () => {
    const [made, file] = await Promise.all([fetchOk("assets/real/near_aid.json", { retries: 1, timeout: 10000, kind: "json", retryTimeout: false }), unpacked("assets/real/near_aid.bin.gz", { retries: 1, timeout: 10000, retryTimeout: false })]);
    const rows = new Uint16Array(made.models.length * made.frames * BONES * 12);
    made.models.forEach((m, i) => rows.set(new Uint16Array(file, m.bones, made.frames * BONES * 12), i * made.frames * BONES * 12));
    const uBones = { value: boneTexture(rows.buffer, 0, made.models.length * made.frames) };
    downBones = { value: boneTexture(file, made.down, PEOPLE.kinds * made.ways * made.steps) };
    const mat = material(VERTEX, "person", "held", `
uniform sampler2D uSheet; varying vec2 vSheet; varying float vSeed, vHigh, vRest; flat varying int vKind;`, `
  vec4 c = texture2D(uSheet, vSheet);${CUT.replace("WIDER", "1.1")}
  diffuseColor.rgb = c.rgb;
  lookSpriteAO = 0.9;
  // fluorescent cloth and reflective bands keep some light of their own in the dark
  float most = max(c.r, c.g), least = min(c.r, c.g); bright = c.rgb * smoothstep(0.35, 0.6, least) * smoothstep(0.6, 0.8, least / most) * uLookNight * 0.16;`, { uBones, uSheet: { value: sheet } }, "aid-workers", FIGURE_STENCIL);
    const plain = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh, r) => {
      plain(sh, r);
      sh.fragmentShader = sh.fragmentShader.replace("void main() {", "vec3 bright = vec3(0.0);\nvoid main() {").replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n  totalEmissiveRadiance += bright;");
    };
    look.surface(mat, "figure");
    const depth = shadowOf(uBones, "aid-workers-shadow");
    workers = made.models.map(m => m.lods.map(l => {
      const g = split(file, l.vertices, l.count, 24, PERSON_PARTS);
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(file, l.index, l.indices), 1));
      return instanced(g, mat, 1, depth);
    }));
    info = made; loaded++;
  });
  // the visitors of near.js with other bones; each of them gets a mesh when someone like that goes down
  function visitors() {
    if (fallen || !near.models || !downBones) return;
    const mat = material(VERTEX, "person", "held", `
precision highp sampler2DArray; uniform sampler2DArray uSheets;
varying vec2 vSheet; varying float vSeed, vHigh, vRest; flat varying int vKind;` + DRESS, `
  vec4 c = texture(uSheets, vec3(vSheet, float(vKind)));${CUT.replace("WIDER", "1.1")}
  diffuseColor.rgb = dress(c.rgb, vSeed, vRest);
  lookSpriteAO = 0.8;`, { uBones: downBones, uSheets: { value: near.sheets } }, "aid-fallen", FIGURE_STENCIL);
    look.surface(mat, "figure");
    const depth = shadowOf(downBones, "aid-fallen-shadow");
    fallen = near.models.map(lods => lods.map(g => { let p = null; return () => p ||= instanced(g, mat, 1, depth); }));
    loaded++;
  }
  const under = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), UNDER, 64);
  under.frustumCulled = false; under.count = 0; scene.add(under);
  const ringShape = new THREE.InstancedBufferGeometry(), ringAt = new THREE.InstancedBufferAttribute(new Float32Array(32 * 4), 4).setUsage(THREE.DynamicDrawUsage);
  ringShape.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3)); ringShape.setIndex([0, 1, 2, 0, 2, 3]); ringShape.setAttribute("iD", ringAt);
  const rings = new THREE.Mesh(ringShape, RING);
  rings.frustumCulled = false; rings.renderOrder = 8; rings.visible = false; overlays.add(rings);

  // ---------- on the ground ----------
  // Where there is room to lie: near the spot, along the way they faced, not over someone else and not into a wall.
  // along: the direction of a bridge, or null; stops(x, y): where an ambulance will stop and the last metres on its way there: [x, y, heading]
  function placeFor(e, along, stops) {
    let best = Infinity; const { x, y, hd } = e, cars = stops(x, y), things = propsNear(x, y), others = [...lying.values()];
    for (let i = 0; i < (cars.length ? 65 : 25); i++) {
      const r = i ? 0.35 * Math.ceil(i / 8) : 0, a = i * Math.PI / 4 + e.c * 6, u = x + Math.cos(a) * r, v = y + Math.sin(a) * r;
      for (let k = 0; k < 8; k++) {
        const turn = along === null ? hd + k * Math.PI / 4 : along + (k % 2) * Math.PI, c = Math.cos(turn), s = Math.sin(turn);
        let cost = r + 0.12 * Math.abs(Math.atan2(Math.sin(turn - hd), Math.cos(turn - hd)));
        for (const f of [-1, 1]) if (!open(u + c * f, v + s * f)) cost += 5;
        for (const [a, b, ux, uy, hu, hv] of things) for (const f of [-0.8, 0, 0.8]) {
          const p = u + c * f - a, q = v + s * f - b;
          if (Math.abs(p * ux + q * uy) < hu + 0.3 && Math.abs(q * ux - p * uy) < hv + 0.3) cost += 1.5;
        }
        for (const [a, b, way] of cars) for (const f of [-0.9, 0, 0.9]) {
          const p = u + c * f - a, q = v + s * f - b;
          if (Math.abs(p * Math.cos(way) + q * Math.sin(way)) < 3.4) cost += 2 * Math.max(0, 1.7 - Math.abs(q * Math.cos(way) - p * Math.sin(way)));
        }
        for (const o of others) {
          let gap = Infinity;
          for (const f of [-0.8, -0.3, 0.3, 0.8]) gap = Math.min(gap, off(o, u + c * f, v + s * f).d);
          cost += 4 * Math.max(0, 0.85 - gap);
        }
        if (cost < best - 1e-6) { best = cost; e.x = u; e.y = v; e.hd = turn; }
      }
    }
  }
  // how far a point is from who lies there, and from which point of them
  const spot = { d: 0, x: 0, y: 0 };
  function off(e, x, y) {
    const t = Math.max(-HALF, Math.min(HALF, (x - e.x) * e.co + (y - e.y) * e.si)), dx = x - (spot.x = e.x + e.co * t), dy = y - (spot.y = e.y + e.si * t);
    spot.d = Math.sqrt(dx * dx + dy * dy);
    return spot;
  }
  const at = { x: 0, y: 0 };
  let blocks = [], x0 = 0, x1 = 0, y0 = 0, y1 = 0;   // what the crowd makes way for: [who lies there or null, x, y, how much]
  let cars = [];   // the ambulances
  // Who would step into an ambulance goes to the far side of it, gradually as it comes closer.
  function roundCars(x, y) {
    for (const { x: a, y: b, hd } of cars) {
      const c = Math.cos(hd), s = Math.sin(hd), along = Math.abs((at.x - a) * c + (at.y - b) * s), side = (at.y - b) * c - (at.x - a) * s;
      if (along > 6 || Math.abs(side) > 1.9) continue;
      const far = ((at.y - y) * c - (at.x - x) * s < 0 ? -1.9 : 1.9) - side, k = far * (1 - smooth(3.3, 6, along));
      at.x -= s * k; at.y += c * k;
    }
  }
  function push(x, y, u, v, d, k) {
    const [least, most] = ROOM; if (d >= most) return;
    const to = d + (least + d * (most - least) / most - d) * k, dx = d > 1e-3 ? (x - u) / d : 1, dy = d > 1e-3 ? (y - v) / d : 0;
    for (const f of [1, 0.6, 0.3]) {   // as far as a wall lets them
      const a = u + dx * (d + (to - d) * f), b = v + dy * (d + (to - d) * f);
      if (open(a, b)) { at.x = a; at.y = b; return; }
    }
  }

  // ---------- the workers ----------
  // The simulation gives a place and a direction per team, but no name: each is the one that was nearest.
  function follow(list, t) {
    const dt = t - aidClock, left = dt >= 0 && dt < 3 ? teams : [];
    aidClock = t;
    teams = list.map(a => {
      let best = -1, d = 1 + 4 * dt;
      left.forEach((o, i) => { const e = Math.hypot(o.now.x - a.x, o.now.y - a.y); if (e < d) { d = e; best = i; } });
      const now = { t, x: a.x, y: a.y };
      if (best >= 0) { const [o] = left.splice(best, 1); o.was = o.now; o.now = now; o.state = a.state; o.hd = a.hd; return o; }
      return { was: now, now, state: a.state, hd: a.hd, who: null, two: [0, 1].map(i => ({ i, x: NaN, y: 0, hd: 0, h: null, speed: 0, step: i * 0.37, low: 0, still: 1, work: i * 7 })) };
    });
  }
  function work(team, t, dt, incidents) {
    const { was, now } = team, k = now.t > was.t ? Math.min(1, Math.max(0, (t - was.t) / (now.t - was.t))) : 1, x = was.x + (now.x - was.x) * k, y = was.y + (now.y - was.y) * k;
    const hd = team.state === "back" ? team.hd + Math.PI : team.hd, treats = team.state === "treat";
    // the one they help, until that one gets up
    if (!treats || !team.who?.down || lying.get(team.who.key) !== team.who) {
      team.who = null;
      if (treats) {   // in the order of the simulation: from the middle of the incident outwards
        let d = 5, mid = { x, y };
        for (const i of incidents) { const f = Math.hypot(i.x - x, i.y - y); if (i.aid && f <= d) { d = f; mid = i; } }
        d = 7; for (const e of lying.values()) { const f = Math.hypot(e.fell[0] - mid.x, e.fell[1] - mid.y); if (e.down && f < d) { d = f; team.who = e; } }
      }
    }
    const e = team.who, c = Math.cos(e ? e.hd : hd), s = Math.sin(e ? e.hd : hd);
    // one on either side of the chest, each on the side where they are already
    if (e && team.at !== e) { const [a, b] = team.two, side = o => (o.y - e.y) * c - (o.x - e.x) * s; team.swap = isNaN(a.x) || side(a) >= side(b) ? 1 : -1; team.at = e; }
    if (!e) team.at = null;
    for (const o of team.two) {
      let tx, ty, face = hd, side = (o.i ? -1 : 1) * (e ? team.swap : 1);
      if (e) { const r = REACH[o.i], a = -0.28; tx = e.x + c * a - s * side * r; ty = e.y + s * a + c * side * r; face = Math.atan2(-c * side, s * side); }
      else { const a = o.i ? -0.35 : 0.1; tx = x + c * a - s * side * 0.42; ty = y + s * a + c * side * 0.42; }
      if (isNaN(o.x)) { o.x = tx; o.y = ty; o.hd = face; o.low = e ? 1 : 0; o.speed = e ? 0 : 2.2; }
      // round who lies there, not over them
      const end = Math.hypot(tx - o.x, ty - o.y);
      let gx = tx, gy = ty;
      if (e) {
        const across = (o.y - e.y) * c - (o.x - e.x) * s, along = (o.x - e.x) * c + (o.y - e.y) * s;
        if (across * side < 0.3 && Math.abs(along) < 1.35) { const f = along < 0 ? -1.45 : 1.45, w = Math.abs(across) < 0.45 ? across : Math.sign(across) * 0.45; gx = e.x + c * f - s * w; gy = e.y + s * f + c * w; if (Math.abs(along - f) < 0.2) { gx = tx; gy = ty; } }
        else if (across * side < 0.3) { gx = e.x + c * Math.sign(along) * 1.45 - s * side * 0.6; gy = e.y + s * Math.sign(along) * 1.45 + c * side * 0.6; }
      }
      const down = e && end < 0.12, far = Math.hypot(gx - o.x, gy - o.y), way = o.low > 0.3 || down ? 0 : Math.min(far, (e ? PACE : Math.max(PACE, 5.5 * smooth(0.3, 2, far))) * dt);
      if (way > 1e-4) { const dx = (gx - o.x) / far, dy = (gy - o.y) / far; o.x += dx * way; o.y += dy * way; face = Math.atan2(dy, dx); if (!e && far < 0.5) face = hd; }
      if (dt > 0) {
        o.low = Math.min(1, Math.max(0, o.low + (down ? dt / 1.1 : -dt / 0.8)));
        o.hd = turnTo(o.hd, face, 1 - Math.exp(-dt * 9)); o.speed += (way / dt - o.speed) * (1 - Math.exp(-dt * 7));
      }
      o.run = smooth(1.35, 1.95, o.speed); o.still = 1 - smooth(0.12, 0.6, o.speed);
      if (info) { const [r, w] = info.models[o.i].stride; o.step = (o.step + way / (w + (r - w) * o.run)) % 1; }
      o.work = (o.work + dt * 5) % TREAT_LOOP;
      const h = heightAt(o.x, o.y); o.h = o.h === null || Math.abs(h - o.h) < 1.2 ? h : o.h;
    }
  }

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), S = new THREE.Vector3();
  const dark = (x, y, h, hd, long, wide) => { if (under.count < 64) under.setMatrixAt(under.count++, M.compose(P.set(x, h + 0.05, y), Q.setFromAxisAngle(UP, -hd), S.set(long, 1, wide))); };
  return {
    get loaded() { return loaded; },
    get count() { let n = 0; for (const p of parts) n += p.n; return n; },
    set shadows(on) { shadows = on; for (const p of parts) p.mesh.castShadow = on; },
    clear() { kept.delete(source); lying = new Map(); teams = []; taken = []; source = null; blocks = []; },
    // At the start of a frame: who is on the ground at this moment. from: the evening or the recording they are part of;
    // moves: false when it stands still; people: [key, x, y, heading, seed, direction of the bridge or null, on a bridge]; stops: see placeFor
    begin(from, time, moves, people, stops) {
      const since = time - kept.get(from)?.clock, dt = moves && since >= 0 && since < 3 ? since : NaN;
      if (isNaN(dt)) kept.set(from, { lying: new Map(), taken: [] });
      if (isNaN(dt) || from !== source) { teams = []; aidClock = NaN; }
      const own = kept.get(from);
      source = from; own.clock = time; ({ lying } = own);
      for (const e of lying.values()) { e.down = false; e.seen = false; }
      for (const [key, x, y, hd, c, along, deck] of people) {
        let e = lying.get(key);
        if (!e) { e = { key, x, y, hd, c, deck, fell: [x, y], k: isNaN(dt) ? 1 : 0, room: isNaN(dt) ? 1 : 0, down: true }; placeFor(e, along, stops); e.co = Math.cos(e.hd); e.si = Math.sin(e.hd); lying.set(key, e); }
        e.down = true;
      }
      for (const [key, e] of lying) {
        if (dt > 0) { e.k = Math.min(1, e.k + (e.down ? dt / SINK : -dt / RISE)); e.room = Math.min(1, Math.max(0, e.room + (e.down ? dt / PART : -dt / RISE))); }
        if (e.k <= 0) lying.delete(key);
      }
      for (const e of own.taken) e.room -= (dt || 0) / RISE;
      taken = own.taken = own.taken.filter(e => e.room > 0);
      if (people.length) near.askPeople();
      this.dt = isNaN(dt) ? 0 : dt;
    },
    // the teams of the simulation as they are at t, all its incidents and its ambulances
    help(list, incidents, t, drawnAt, ambulances) {
      cars = ambulances;
      if (t !== aidClock || list.length !== teams.length) follow(list, t);
      for (const team of teams) work(team, drawnAt, this.dt, incidents);
      blocks = [...lying.values(), ...taken].map(e => [e, e.x, e.y, smooth(0, 1, e.room)]);
      for (const team of teams) if (!team.who) for (const o of team.two) blocks.push([null, o.x, o.y, 0.35]);
      x0 = y0 = Infinity; x1 = y1 = -Infinity;
      for (const [, x, y] of blocks) { x0 = Math.min(x0, x - FAR); x1 = Math.max(x1, x + FAR); y0 = Math.min(y0, y - FAR); y1 = Math.max(y1, y + FAR); }
    },
    // Where someone at x, y is drawn: the crowd leaves some room round who lies there and who helps.
    aside(x, y) {
      at.x = x; at.y = y;
      if (blocks.length && x > x0 && x < x1 && y > y0 && y < y1) for (const [e, u, v, k] of blocks) {
        if (Math.abs(at.x - u) > FAR || Math.abs(at.y - v) > FAR) continue;
        if (e) { off(e, at.x, at.y); push(at.x, at.y, spot.x, spot.y, spot.d, k); } else push(at.x, at.y, u, v, Math.hypot(at.x - u, at.y - v), k);
      }
      if (cars.length && (at.x !== x || at.y !== y)) roundCars(x, y);
      return at;
    },
    get busy() { return blocks.length > 0; },
    // Whether this visitor is on the ground or on the way there or back; they are drawn here then, and not in the crowd.
    has(key, x, y) {
      const e = lying.get(key); if (!e) return false;
      e.seen = true; e.tx = x; e.ty = y;
      return true;
    },
    // half: half the height of the view in pixels
    draw(camera, half) {
      visitors();
      for (const p of parts) p.n = 0;
      under.count = 0; RING.uniforms.uHalf.value = half;
      const eye = camera.getWorldPosition(P).clone(), lod = (x, h, y) => camera.isOrthographicCamera ? (camera.zoom * half * 2 / (camera.top - camera.bottom) > 45 ? 0 : 1) : eye.distanceTo(S.set(x, h, y)) < SHARP ? 0 : 1, groups = [];
      for (const [key, e] of lying) {
        if (!e.seen) { lying.delete(key); taken.push(e); continue; }   // the ambulance took them along: the crowd closes again
        const k = smooth(0, 1, e.k), go = smooth(0, Math.min(0.9, 0.35 + 0.3 * Math.hypot(e.x - e.fell[0], e.y - e.fell[1])), e.k), x = e.tx + (e.x - e.tx) * go, y = e.ty + (e.y - e.ty) * go, h = heightAt(x, y, e.deck), c = Math.cos(e.hd), s = Math.sin(e.hd);
        const slope = (dx, dy) => { const v = (heightAt(x + dx * 0.7, y + dy * 0.7, e.deck) - heightAt(x - dx * 0.7, y - dy * 0.7, e.deck)) / 1.4; return Math.abs(v) < 0.6 ? v * go : 0; }, a = slope(c, s), b = slope(-s, c);
        const kind = Math.floor(Math.fround(Math.fround(Math.fround(e.c) * Math.fround(97.1)) % 1) * PEOPLE.kinds), way = e.c * 31.7 % 1 < 0.5 ? 0 : 1;
        if (fallen) fallen[kind][lod(x, h, y)]().put(x, h, y, e.hd, (kind * info.ways + way) * info.steps + k * (info.steps - 1), 0, 0, e.c, 0, 0, a * c - b * s, a * s + b * c);
        dark(x, y, h, e.hd, 0.4 + 0.75 * go, 0.4 + 0.12 * go);
        if (!e.down) continue;
        const g = groups.find(g => Math.hypot(g.x - e.x, g.y - e.y) < 3.2);
        if (g) g.all.push(e); else groups.push({ x: e.x, y: e.y, all: [e] });
      }
      if (workers) for (const team of teams) for (const o of team.two) {
        const base = o.i * info.frames, low = smooth(0, 1, o.low), row = base + (o.low >= 1 ? TREAT + o.work : KNEEL + low * KNEEL_STEPS);
        const moves = (1 - o.still) * (1 - smooth(0, 0.3, o.low));
        workers[o.i][lod(o.x, o.h, o.y)].put(o.x, o.h, o.y, o.hd, row, base + WALK + o.step * LOOP, base + RUN + o.step * LOOP, o.i ? 0.62 : 0.31, moves * (1 - o.run), moves * o.run, 0, 0);
        dark(o.x, o.y, o.h, o.hd, 0.42 + 0.1 * low, 0.36);
      }
      groups.slice(0, 32).forEach((g, i) => {
        const n = g.all.length, x = g.all.reduce((v, e) => v + e.x, 0) / n, y = g.all.reduce((v, e) => v + e.y, 0) / n;
        ringAt.setXYZW(i, x, heightAt(x, y, g.all[0].deck) + 0.1, y, Math.max(...g.all.map(e => Math.hypot(e.x - x, e.y - y))) + 1.35);
      });
      rings.visible = groups.length > 0; ringShape.instanceCount = Math.min(32, groups.length); ringAt.needsUpdate = groups.length > 0;
      under.instanceMatrix.needsUpdate = under.count > 0;
      for (const p of parts) p.send();
    },
  };
}
