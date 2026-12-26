// The ambulances of the evening (assets/real/ambulance.*, made by art/real/ambulance.py): how they look, how they drive
// from where the simulation has them, and the light they throw round them. All of them together are four draw calls.
import * as THREE from "../../vendor/three.module.min.js";
import { unpacked } from "../view3d/glb.js";
import { TURN, later, picture } from "./files.js";

const MOST = 4, AXLES = [1.8, -1.52], TRACK = [0.81, 0.89], WHEEL = 0.35, HALF_TURN = 4.5, SWING = 0.7;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

// ---------- how it looks ----------
const sheet = picture(new THREE.Texture(), "assets/real/ambulance.webp", TURN.near);
sheet.flipY = false; sheet.anisotropy = 8; sheet.colorSpace = THREE.SRGBColorSpace;
// The alpha of its sheet says how smooth a spot is: paint mirrors a little of the sky, glass more. 1: a window with a lamp behind it.
const PAINT = new THREE.MeshStandardMaterial({ map: sheet });
PAINT.userData.kind = "kit";
PAINT.onBeforeCompile = sh => {
  sh.vertexShader = "attribute float aShade; varying float vShade;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvShade = aShade;");
  sh.fragmentShader = "varying float vShade;\n" + sh.fragmentShader
    .replace("#include <map_fragment>", "vec4 paint = texture2D(map, vMapUv);\nfloat gloss = clamp((paint.a - 0.5) * 2.0, 0.0, 0.9);\ndiffuseColor.rgb *= paint.rgb * vShade;")
    .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = 0.8 - 0.65 * gloss;")
    .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\nfloat lit = smoothstep(0.965, 0.99, paint.a);\ntotalEmissiveRadiance += paint.rgb * uLookNight * mix(vec3(0.035) * vShade, vec3(0.62, 0.55, 0.45), lit);   // bright foil keeps its colour in the dark")
    .replace("#include <opaque_fragment>", "{\n  vec3 seen = lookMirror(inverseTransformDirection(normal, viewMatrix) * 0.999, 0.5) * gloss * mix(0.7, 1.6, smoothstep(0.7, 0.9, gloss)) * vShade;\n  if (seen.r >= 0.0) outgoingLight += min(seen, vec3(1.0));   // not where it is no number\n}\n#include <opaque_fragment>");
};
PAINT.customProgramCacheKey = () => "ambulance";
// The lights: 0 and 1 the left and the right half of the blue ones, 2 those in the grille, 3 the headlights, 4 the tail lights
const NIGHT = { value: 0 }, LAMPS = new THREE.MeshBasicMaterial();
LAMPS.onBeforeCompile = sh => {
  sh.uniforms.uNight = NIGHT;
  sh.vertexShader = "attribute float aLight; attribute vec2 aFlash; uniform float uNight; varying vec3 vLight;\n" + sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
    float flash = aLight < 0.5 ? aFlash.x : aLight < 1.5 ? aFlash.y : position.z > 0.0 ? aFlash.x : aFlash.y, sky = (0.6 + 0.4 * normal.y) * (1.0 - 0.85 * uNight);
    vLight = aLight < 2.5 ? vec3(0.012, 0.07, 0.36) * (0.12 + sky) + vec3(0.05, 0.25, 1.0) * flash * mix(1.9, 2.4, uNight)
      : aLight < 3.5 ? vec3(1.0, 0.96, 0.88) * mix(0.85, 2.0, uNight) : vec3(0.75, 0.025, 0.015) * mix(0.55, 1.3, uNight);`);
  sh.fragmentShader = "varying vec3 vLight;\n" + sh.fragmentShader.replace("#include <color_fragment>", "diffuseColor.rgb = vLight;");
};
LAMPS.customProgramCacheKey = () => "ambulance lamps";
// the dark under it, which the sun's shadow does not draw at night
const UNDER = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  vertexShader: "varying vec2 vP;\nvoid main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }",
  fragmentShader: "varying vec2 vP;\nvoid main() { vec2 d = max(abs(vP) - vec2(2.35, 0.7), 0.0); gl_FragColor = vec4(0.0, 0.0, 0.0, 0.72 * (1.0 - smoothstep(0.0, 0.75, length(d)))); }" });

async function load(meshes) {
  const file = await unpacked("assets/real/ambulance.bin.gz"), l = new DataView(file).getUint32(0, true), at = 4 + l;
  const parts = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, l)));
  for (const [name, m] of Object.entries(parts)) {
    const g = meshes[name].geometry, n = m.count;
    g.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(new Int16Array(file, at + m.p, n * 3), v => v / 32767 * m.scale), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(Float32Array.from(new Int8Array(file, at + m.n, n * 3), v => v / 127), 3));
    const own = new Uint8Array(file, at + m.s, n);
    if (m.uv === undefined) g.setAttribute("aLight", new THREE.BufferAttribute(Float32Array.from(own), 1));
    else {
      g.setAttribute("aShade", new THREE.BufferAttribute(Float32Array.from(own, v => v / 255), 1));
      g.setAttribute("uv", new THREE.BufferAttribute(Float32Array.from(new Uint16Array(file, at + m.uv, n * 2), v => v / 65535), 2));
    }
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(file, at + m.i, m.indices), 1));
  }
}

// ---------- how it drives ----------
const smooth = k => k * k * (3 - 2 * k), turned = a => Math.atan2(Math.sin(a), Math.cos(a));
// Where it is k of the way through turning round on the spot, forwards, backwards and forwards again: a third of the
// half turn each. The three curves end where they began.
function aboutTurn(k, heading) {
  let x = 0, y = 0, hd = heading, way = 0;
  for (let i = 0; i < 3; i++) {
    const part = smooth(Math.min(1, Math.max(0, k * 3 - i))), way1 = i === 1 ? -1 : 1, mid = hd + part * Math.PI / 6;
    x += Math.cos(mid) * SWING * part * way1; y += Math.sin(mid) * SWING * part * way1; way += SWING * part * way1; hd += part * Math.PI / 3;
  }
  return { x, y, hd, way };
}

export function createAmbulances(scene, look) {
  const mesh = (material, n, geometry = new THREE.BufferGeometry()) => {
    const m = new THREE.InstancedMesh(geometry, material, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.count = 0; scene.add(m);
    return m;
  };
  const body = mesh(PAINT, MOST), wheel = mesh(PAINT, MOST * 4), lights = mesh(LAMPS, MOST), under = mesh(UNDER, MOST, new THREE.PlaneGeometry(6.3, 3).rotateX(-Math.PI / 2));
  const flash = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 2), 2).setUsage(THREE.DynamicDrawUsage);
  lights.geometry.setAttribute("aFlash", flash);
  body.receiveShadow = wheel.receiveShadow = true;
  look.surface(PAINT, "kit");
  let ready = false, cars = [], clock = NaN, drawn = NaN;
  later(TURN.near, async () => { await load({ body, wheel, lights }); ready = true; });

  // The simulation gives a spot and a direction per ambulance, but no name: each is the one that was nearest.
  function follow(list, t) {
    const dt = t - clock, left = dt >= 0 && dt < 3 ? cars : [];
    clock = t;
    cars = list.slice(0, MOST).map(m => {
      let near = -1, d = 1 + 6 * dt;
      left.forEach((c, i) => { const e = Math.hypot(c.now.x - m.x, c.now.y - m.y); if (e < d) { d = e; near = i; } });
      const now = { t, x: m.x, y: m.y };
      if (near >= 0) { const [car] = left.splice(near, 1); car.was = car.now; car.now = now; car.state = m.state; return car; }
      // new here, or the evening jumped: it stands as the simulation has it, and has already turned where it loads
      return { was: now, now, state: m.state, x: m.x, y: m.y, hd: m.hd + (m.state === "load" ? Math.PI : 0), about: m.state === "in" ? 0 : 1, from: m.hd, roll: 0, steer: 0, h: null, seed: Math.random() };
    });
  }
  // Its rear wheels roll along behind it, so it swings into a bend instead of jumping from one direction to the next.
  function drive(car, t, dt) {
    const { was, now } = car, k = now.t > was.t ? Math.min(1, Math.max(0, (t - was.t) / (now.t - was.t))) : 1;
    const x = was.x + (now.x - was.x) * k, y = was.y + (now.y - was.y) * k, far = Math.hypot(x - car.x, y - car.y), before = car.hd, n = Math.ceil(far / 0.4);
    for (let i = 1; i <= n; i++) {
      const u = car.x + (x - car.x) * i / n, v = car.y + (y - car.y) * i / n, a = car.x + (x - car.x) * (i - 1) / n, b = car.y + (y - car.y) * (i - 1) / n;
      car.hd = Math.atan2(v - b - AXLES[1] * Math.sin(car.hd), u - a - AXLES[1] * Math.cos(car.hd));
    }
    car.x = x; car.y = y;
    let way = far, off = null;
    if (car.state === "in") car.from = car.hd;
    else if (car.about < 1) {   // while the injured come on board
      const last = aboutTurn(car.about, car.from).way;
      car.about = car.state === "load" ? Math.min(1, car.about + dt / HALF_TURN) : 1;
      off = aboutTurn(car.about, car.from); car.hd = off.hd; way = off.way - last;
    }
    car.roll += way / WHEEL;
    const bend = Math.abs(way) > 0.002 ? Math.atan((AXLES[0] - AXLES[1]) * turned(car.hd - before) / way) : car.steer;
    car.steer += (Math.max(-0.6, Math.min(0.6, bend)) - car.steer) * (1 - Math.exp(-dt * 6));
    return off;
  }
  // The height under it. Where a bridge starts or ends over its head it stays on the level it is on.
  function level(car, x, y, groundAt) {
    const h = groundAt(x, y);
    return car.h === null || Math.abs(h - car.h) < 1.2 ? h : car.h < 0.6 ? 0 : car.h;
  }

  const F = new THREE.Vector3(), Z = new THREE.Vector3(), Y = new THREE.Vector3(), M = new THREE.Matrix4(), W = new THREE.Matrix4(), P = new THREE.Vector3(), BLUE = new THREE.Color(0.03, 0.17, 1), HEAD = new THREE.Color(1, 0.93, 0.8);
  // two short flashes on one side, then two on the other
  const beat = (s, from) => { const p = ((s / 0.96 + from) % 1) * 0.96; return p < 0.16 || (p > 0.24 && p < 0.4) ? 1 : 0; };
  return {
    casters: [body, wheel],
    get count() { return body.count; },
    // list: where the simulation has them at t; drawnAt: the moment that is drawn, up to a step earlier; seconds: the clock
    // of the blue lights, which keep their pace when the evening runs faster
    update(list, t, drawnAt, seconds, night, groundAt) {
      if (t !== clock || list.length !== cars.length) follow(list, t);
      const dt = drawnAt - drawn >= 0 && drawnAt - drawn < 3 ? drawnAt - drawn : 0, shine = [];
      drawn = drawnAt; NIGHT.value = night;
      cars.forEach((car, i) => {
        const off = drive(car, drawnAt, dt), x = car.x + (off?.x || 0), y = car.y + (off?.y || 0), c = Math.cos(car.hd), s = Math.sin(car.hd);
        const [front, rear] = AXLES.map(a => level(car, x + c * a, y + s * a, groundAt)), slope = (front - rear) / (AXLES[0] - AXLES[1]), l = Math.hypot(1, slope);
        car.h = rear - slope * AXLES[1];
        F.set(c / l, slope / l, s / l); Z.set(-s, 0, c); Y.crossVectors(Z, F);
        M.makeBasis(F, Y, Z).setPosition(x, car.h + 0.02, y);
        body.setMatrixAt(i, M); lights.setMatrixAt(i, M); under.setMatrixAt(i, W.copy(M).setPosition(x, car.h + 0.06, y));
        for (let k = 0; k < 4; k++) {
          const side = k % 2 ? 1 : -1, ahead = k < 2, turn = (ahead ? -car.steer : 0) + (side < 0 ? Math.PI : 0);
          W.makeRotationY(turn).multiply(Q.makeRotationZ(-side * car.roll)).setPosition(AXLES[ahead ? 0 : 1], WHEEL, side * TRACK[ahead ? 0 : 1]);
          wheel.setMatrixAt(i * 4 + k, W.premultiply(M));
        }
        const at = seconds + car.seed, left = calm.matches ? 0.6 : beat(at, 0), right = calm.matches ? 0.6 : beat(at, 0.5);
        flash.setXY(i, left, right);
        // what it lights: one swell a side, softer than the lamps themselves, and the headlights on the ground ahead
        const swing = calm.matches ? 0 : Math.sin(at / 0.96 * 2 * Math.PI + 0.3);
        P.set(0.28, 2.95, -swing * 0.9).applyMatrix4(M);
        shine.push({ x: P.x, y: P.y, z: P.z, color: BLUE, power: calm.matches ? 75 : 25 + 100 * Math.abs(swing) });
        P.set(2.8, 0.85, 0).applyMatrix4(M);
        shine.push({ x: P.x, y: P.y, z: P.z, color: HEAD, power: 45, aim: [F.x * 0.97, F.y * 0.97 - 0.24, F.z * 0.97], wide: 0.72 });
        for (const [z, k] of [[-0.56, left], [0.56, right]]) if (k) { P.set(0.28, 2.71, z).applyMatrix4(M); shine.push({ x: P.x, y: P.y, z: P.z, color: BLUE, halo: 1.1 + 0.9 * night, glow: 0.8 + 0.2 * night }); }
      });
      const n = ready ? cars.length : 0;
      for (const [m, count] of [[body, n], [wheel, n * 4], [lights, n], [under, n]]) { m.count = count; m.instanceMatrix.needsUpdate = count > 0; }
      flash.needsUpdate = n > 0;
      look.flashes = n ? shine : [];
    },
  };
}
const Q = new THREE.Matrix4();
