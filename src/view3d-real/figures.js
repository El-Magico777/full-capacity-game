// The visitors as impostors (impostor.js): one draw call for who moves and one for who stands. The interface is that of
// src/view3d/figures.js. density: the same people as soft dots from above, which look.js draws into its crowd map to
// darken the ground under a crowd and the legs in it; shadows: what the nearest lamp casts behind each of them.
import * as THREE from "../../vendor/three.module.min.js";
import { LAMP_GLSL } from "./lamps.js";
import { REFLECTED_PEOPLE } from "./reflection.js";
import { QUAD, PEOPLE_HEAD, DRESS, peopleMaterial, peopleMaps, peopleShadow } from "./impostor.js";

const MAX = 120000;
export async function loadFigures(scene, lit) {
  const material = peopleMaterial(), depth = peopleShadow();
  const dots = new THREE.ShaderMaterial({ blending: THREE.AdditiveBlending, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: "attribute vec4 iA; varying vec2 p; void main() { p = position.xy * 2.0; gl_Position = projectionMatrix * viewMatrix * vec4(iA.x + position.x * 1.5, iA.y > 0.4 ? -500.0 : 1.0, iA.z + position.y * 1.5, 1.0); }",
    fragmentShader: "varying vec2 p; void main() { float d = max(0.0, 1.0 - dot(p, p)); gl_FragColor = vec4(d * d, 0.0, 0.0, 1.0); }" });
  // the lamp that lights someone most casts them on the ground: their own outline from that side, drawn out
  const cast = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, blendEquation: THREE.AddEquation,
    uniforms: { ...peopleMaps, uLamps: lit.uLamps, uCells: lit.uCells, uCellBox: lit.uCellBox, uLookNight: lit.uLookNight },
    vertexShader: PEOPLE_HEAD + LAMP_GLSL + `
uniform float uLookNight;
varying float vShade;
void main() {
  vec4 best = vec4(0.0); float most = 0.0, sum = 0.06;
  for (int k = 0; k < 6; k++) {
    vec4 at; vec3 power;
    if (!lampAt(iA.xz, k, at, power)) break;
    vec3 to = at.xyz - iA.xyz; float d2 = dot(to, to), e = lampFade(d2, at.w) * power.g * to.y / sqrt(d2);
    sum += e; if (e > most) { most = e; best = at; }
  }
  if (iA.y > 0.4 || most < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 to = best.xz - iA.xz; float far = length(to), t = position.y + 0.5;
  vec2 dir = far > 0.05 ? -to / far : vec2(1.0, 0.0);
  float len = min(1.75 * far / max(best.y - 1.75, 0.9), 4.2) + 0.22;
  float kind = floor(fract(iB.w * 97.1) * 12.0), pose = iB.y > 0.12 ? floor(fract(iB.x) * 8.0) : 8.0;
  vec2 cell = vec2(sideOf(vec3(-dir.x, 0.0, -dir.y), iA.w) + 24.0 * mod(kind, 3.0), pose + 12.0 * floor(kind / 3.0));
  vAtlas = (cell + vec2(position.x * 0.96 + 0.5, 1.0 - mix(0.06, 0.8, t))) / vec2(72.0, 48.0);
  vShade = 0.8 * most / sum * uLookNight * (1.0 - 0.55 * t) * smoothstep(4.6, 2.0, len);
  vec2 p = iA.xz + dir * (t * len - 0.08) + vec2(-dir.y, dir.x) * position.x * 1.15;
  gl_Position = projectionMatrix * viewMatrix * vec4(p.x, iA.y + 0.075, p.y, 1.0);
}`,
    fragmentShader: "uniform sampler2D uData; varying vec2 vAtlas; varying float vShade; void main() { gl_FragColor = vec4(vec3(1.0 - vShade * smoothstep(0.2, 0.7, texture2D(uData, vAtlas).a)), 1.0); }" });
  const buckets = [], density = new THREE.Scene();
  density.userData.due = true;   // whether the crowd changed since its map was drawn (look.js)
  const flatMaterial = (color, opacity, depthTest) => {
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest, side: THREE.DoubleSide, uniforms: { ...peopleMaps, uTint: { value: new THREE.Vector4(...new THREE.Color(color).toArray(), opacity) } },
      vertexShader: PEOPLE_HEAD + "\nvoid main() { gl_Position = projectionMatrix * viewMatrix * vec4(personAt(position), 1.0); }",
      fragmentShader: "uniform sampler2D uData; uniform vec4 uTint; varying vec2 vAtlas; void main() { float a = texture2D(uData, vAtlas).a; if (a < 0.4) discard; gl_FragColor = uTint; }" });
    return m;
  };
  function bucket(mat, order, extras = false) {
    const g = QUAD(), b = { size: 512, n: 0, a: null, b: null, level: 0 };
    b.mesh = new THREE.Mesh(g, mat); b.mesh.frustumCulled = false; b.mesh.renderOrder = order; b.mesh.visible = false; b.mesh.userData.impostor = true;
    b.meshes = [b.mesh];
    if (extras) {
      b.mesh.customDepthMaterial = depth; b.mesh.receiveShadow = false;
      const dot = new THREE.Mesh(g, dots), shade = new THREE.Mesh(g, cast);
      dot.frustumCulled = shade.frustumCulled = false; shade.renderOrder = 0.5; shade.userData.impostor = true;
      density.add(dot); scene.add(shade); b.meshes.push(dot, shade);
    }
    b.grow = size => {
      const a = new Float32Array(size * 4), c = new Float32Array(size * 4);
      if (b.a) { a.set(b.a); c.set(b.b); g.dispose(); }
      b.a = a; b.b = c; b.size = size;
      g.setAttribute("iA", new THREE.InstancedBufferAttribute(a, 4).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute("iB", new THREE.InstancedBufferAttribute(c, 4).setUsage(THREE.DynamicDrawUsage));
    };
    b.grow(b.size); scene.add(b.mesh);
    b.put = (x, y, z, hd, phase, walk, cheer, seed) => {
      if (b.n >= b.size) { if (b.size >= MAX) return; b.grow(b.size * 2); }
      const o = b.n++ * 4, A = b.a, B = b.b;
      A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = hd; B[o] = phase; B[o + 1] = walk; B[o + 2] = cheer; B[o + 3] = seed;
    };
    // from: the figures before it are on the video card already
    b.send = (from = 0) => {
      for (const m of b.meshes) m.visible = b.n > 0;
      g.instanceCount = b.n;
      for (const name of ["iA", "iB"]) { const at = g.attributes[name]; if (!from) at.clearUpdateRanges(); at.addUpdateRange(from * 4, (b.n - from) * 4); at.needsUpdate = b.n > 0; }
    };
    return b;
  }
  const moving = bucket(material, 1, true), still = bucket(material, 1, true), under = bucket(flatMaterial(0x9fb4c8, 0.35, false), 10);
  moving.mesh.layers.enable(REFLECTED_PEOPLE);
  const ghost = bucket(flatMaterial(0x9fd0ee, 0.5, true), 2), ghostUnder = bucket(flatMaterial(0x9fd0ee, 0.3, false), 2);
  // Only on a walking line that runs behind solid scenery (the stencil of the lines in view3d.js). Visible visitors have
  // already reserved their pixels; the first hidden body takes the sample back from the line.
  const behind = bucket(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthFunc: THREE.GreaterDepth, side: THREE.DoubleSide, uniforms: peopleMaps,
    stencilWrite: true, stencilWriteMask: 3, stencilFuncMask: 3, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc, stencilZPass: THREE.IncrementStencilOp,
    vertexShader: PEOPLE_HEAD + "\nvoid main() { gl_Position = projectionMatrix * viewMatrix * vec4(personAt(position), 1.0); }",
    fragmentShader: "uniform sampler2D uColor, uData; varying vec2 vAtlas; varying float vSeed, vHigh;" + DRESS + "\nvoid main() { if (texture2D(uData, vAtlas).a < 0.4) discard; gl_FragColor = vec4(0.61 * dress(texture2D(uColor, vAtlas).rgb, vSeed, vHigh) + vec3(0.048, 0.055, 0.066), 0.81); }" }), 9.5);
  buckets.push(moving, still);
  const drawn = [0, 0, 0, 0], planes = new Float64Array(24), frustum = new THREE.Frustum(), vp = new THREE.Matrix4();
  let stillOn = false, stillDirty = false, stillFrom = 0;
  const visible = (x, y, z, r = 1.2) => {
    for (let i = 0; i < 24; i += 4) if (planes[i] * x + planes[i + 1] * (y + 0.9) + planes[i + 2] * z + planes[i + 3] < -r) return false;
    return true;
  };
  return {
    drawn, buckets, density, cast, visible,
    get count() { return moving.n + under.n + (stillOn ? still.n : 0); },
    setShadows(on) { moving.mesh.castShadow = still.mesh.castShadow = on; },
    begin(camera) {
      drawn.fill(0); moving.n = under.n = behind.n = ghost.n = ghostUnder.n = 0; stillOn = false;
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      frustum.planes.forEach((p, i) => { planes.set([p.normal.x, p.normal.y, p.normal.z, p.constant], i * 4); });
    },
    // who stands costs the same from any distance: all of them are sent once, and again when someone goes; from: how many of
    // them stay as they are, when others only came
    useStaticStanding(dirty, from, fill) {
      stillOn = true;
      if (!dirty) return;
      still.n = stillFrom = Math.min(from, still.n); stillDirty = true;
      // about one in nine holds up an arm
      fill((x, z, y, hd, seed) => still.put(x, y, z, hd + (seed * 17.3 % 1 - 0.5) * 0.9, 0, 0, seed * 7.3 % 1 < 0.13 ? 1 : 0, seed));
    },
    add(x, z, y, heading, seed, walked, walk, cheer, below, culled, reveal) {
      if (!culled && !visible(x, y, z)) return;
      const cycle = walked / 1.35 + seed, step = cycle - Math.floor(cycle);
      (below ? under : moving).put(x, y, z, heading, step, walk, cheer, seed); drawn[0]++;
      if (reveal && !below) behind.put(x, y, z, heading, step, walk, cheer, seed);
    },
    addGhost(x, z, y, heading, seed, walked, walk, below) {
      if (!visible(x, y, z)) return;
      const cycle = walked / 1.35 + seed;
      (below ? ghostUnder : ghost).put(x, y, z, heading, cycle - Math.floor(cycle), walk, 0, seed);
    },
    end() {
      density.userData.due = true;
      for (const b of [moving, under, behind, ghost, ghostUnder]) b.send();
      if (!stillOn) for (const m of still.meshes) m.visible = false;
      else if (stillDirty) { stillDirty = false; still.send(stillFrom); }
      else for (const m of still.meshes) m.visible = still.n > 0;
    },
  };
}
