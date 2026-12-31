// People and trees as impostors: one quad each, with a picture of a real model from the side it is seen from. The
// pictures are baked by art/real/ into two atlases: the colour, and the direction of the surface (x and y in the
// picture's own axes) with its occlusion and its outline. The lights of the evening shade them like any other surface.
import * as THREE from "../../vendor/three.module.min.js";
import { fetchOk } from "../view3d/glb.js";
import { TURN, picture } from "./files.js";
import { REFLECTION_REACH } from "./reflection.js";

function atlas(name, when, srgb) {
  const t = picture(new THREE.Texture(), `assets/real/${name}.webp`, when);
  t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return { value: t };
}
export const QUAD = () => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  return g;
};

// f: towards the eye from what is drawn; r, u: the picture's right and up. A parallel camera sees all from one side.
const FACE = `
varying vec2 vAtlas;
varying vec3 vBasisR, vBasisU, vBasisF;
vec3 towardsEye(vec3 c) {
#ifdef PARALLEL
  return normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]));
#else
  return isOrthographic ? normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])) : normalize(cameraPosition - c);
#endif
}
void axes(vec3 f, out vec3 r, out vec3 u) {
  r = abs(f.y) > 0.985 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(f.z, 0.0, -f.x));
  u = cross(f, r);
}
float sideOf(vec3 f, float heading) {
  float c = cos(heading), s = sin(heading);
  return mod(floor(atan(f.x * s - f.z * c, f.x * c + f.z * s) / 0.7853982 + 0.5), 8.0);
}`;

// ---------- the people ----------
export const PEOPLE = { across: 3, rows: 48, poses: 12, kinds: 12, w: 1.15, h: 2.3, mid: 1.06 };
export const peopleMaps = { uColor: atlas("people_color", TURN.people, true), uData: atlas("people_data", TURN.people), uClock: { value: 0 } };
// Close to the camera models (near.js) take over from the pictures, over the distances from x to y; a parallel camera is
// z away from everything. Each pixel in between shows one of the two.
export const NEAR = { people: { value: new THREE.Vector3(1e-4, 2e-4, 1e5) }, trees: { value: new THREE.Vector3(1e-4, 2e-4, 1e5) } };
export const FADE = `
varying float vFade;
float fadeAt(vec3 near, vec3 c) { return smoothstep(near.x, near.y, isOrthographic ? near.z : distance(cameraPosition, c)); }`;
export const FADE_CUT = `
varying float vFade;
float fadeDither() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 0.998 + 0.001; }`;
// who stands shifts from foot to foot; who cheers moves along with the music: sideways per metre of height, and up
export const SWAY = `
vec2 swayOf() {
  float still = 1.0 - step(0.12, iB.y), beat = uClock * 6.49 + iB.w * 1.6, lively = smoothstep(0.2, 0.7, iB.z);
  return still * vec2(0.018 * sin(uClock * (0.7 + fract(iB.w * 7.3)) + iB.w * 40.0) + 0.05 * lively * sin(beat * 0.5), lively * 0.07 * abs(sin(beat * 0.5)));
}`;
export const PEOPLE_HEAD = FACE + `
attribute vec4 iA, iB;
uniform float uClock;
varying float vSeed, vHigh;${SWAY}
vec3 personAt(vec3 q) {
  float size = 0.94 + fract(iB.w * 13.1) * 0.12;
  vec3 c = iA.xyz + vec3(0.0, ${PEOPLE.mid} * size, 0.0), f = towardsEye(c), r, u;
  axes(f, r, u);
  float tilt = f.y > 0.8 ? 2.0 : f.y > 0.53 ? 1.0 : 0.0, side = sideOf(f, iA.w);
  float kind = floor(fract(iB.w * 97.1) * ${PEOPLE.kinds}.0);
  float pose = iB.y > 0.12 ? floor(fract(iB.x) * 8.0) : iB.z > 0.45 ? 10.0 + step(0.5, fract(iB.w * 41.3)) : 8.0 + step(0.5, fract(iB.w * 5.7));
  vec2 cell = vec2(side + 8.0 * tilt + 24.0 * mod(kind, 3.0), pose + 12.0 * floor(kind / 3.0));
  vAtlas = (cell + vec2(q.x + 0.5, 0.5 - q.y) * 0.98 + 0.01) / vec2(72.0, 48.0);
  vBasisR = r; vBasisU = u; vBasisF = f; vSeed = iB.w;
  vHigh = clamp(${PEOPLE.mid} + q.y * ${PEOPLE.h} / max(0.35, sqrt(1.0 - f.y * f.y)), 0.0, 2.0) * size;
  vec2 sway = swayOf();
  c.y += sway.y;
  return c + (r * (q.x * ${PEOPLE.w} + sway.x * (q.y + 0.5) * ${PEOPLE.h}) + u * q.y * ${PEOPLE.h}) * size;
}`;
const CUT = `
  float cover = clamp((shape.a * 1.25 - 0.5) / max(fwidth(shape.a), 0.001) + 0.5, 0.0, 1.0);
  if (cover < 0.06) discard;
  diffuseColor.a = cover;`;
// Everyone's clothes get a shade of their own; skin keeps its colour.
export const DRESS = `
vec3 dress(vec3 c, float seed, float high) {
  float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b)), sat = (hi - lo) / max(hi, 0.01);
  float skin = step(c.g, c.r) * step(c.b, c.g) * smoothstep(0.32, 0.45, sat) * smoothstep(0.1, 0.22, hi) * (1.0 - smoothstep(0.78, 0.9, sat));
  float k = fract(seed * 71.3), m = fract(seed * 29.7), l = dot(c, vec3(0.3, 0.59, 0.11));
  // black, navy, denim, olive, wine, sand, white, rust: what a crowd wears on an evening
  vec3 cloth = k < 0.24 ? vec3(0.05, 0.05, 0.055) : k < 0.36 ? vec3(0.05, 0.075, 0.15) : k < 0.5 ? vec3(0.13, 0.19, 0.29) : k < 0.6 ? vec3(0.13, 0.14, 0.08)
    : k < 0.68 ? vec3(0.24, 0.045, 0.055) : k < 0.78 ? vec3(0.42, 0.35, 0.25) : k < 0.9 ? vec3(0.62, 0.61, 0.58) : vec3(0.38, 0.13, 0.05);
  float torso = smoothstep(0.86, 0.94, high) * (1.0 - smoothstep(1.46, 1.54, high));
  vec3 worn = cloth * (0.35 + 1.7 * l / (l + 0.18));
  return mix(c * (0.7 + 0.5 * m), worn, torso * (1.0 - skin) * step(0.3, m));
}`;
const SPRITE = `
uniform sampler2D uColor, uData;
varying vec2 vAtlas;
varying vec3 vBasisR, vBasisU, vBasisF;
vec3 lookSpriteN; float lookSpriteAO;` + FADE_CUT;
export const FIGURE_STENCIL = { stencilWrite: true, stencilWriteMask: 3, stencilRef: 2, stencilZPass: THREE.ReplaceStencilOp };
export function peopleMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0, alphaToCoverage: true, side: THREE.DoubleSide, ...FIGURE_STENCIL });
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, peopleMaps, { uNear: NEAR.people });
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform vec3 uNear;" + PEOPLE_HEAD + FADE)
      .replace("#include <beginnormal_vertex>", `vec3 spot = personAt(position), objectNormal = vBasisF;
  // Only the reflection camera is below the water. Use the sprites all the way up to it, even at model distance.
  vec3 center = iA.xyz + vec3(0.0, ${PEOPLE.mid}, 0.0);
  vFade = cameraPosition.y < 0.0 ? 1.0 - smoothstep(45.0, ${REFLECTION_REACH}.0, distance(cameraPosition, center)) : fadeAt(uNear, center);
  if (vFade <= 0.0) spot = iA.xyz;`)
      .replace("#include <begin_vertex>", "vec3 transformed = spot, lookSpot = vec3(iA.x, iA.y + vHigh, iA.z);");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vSeed, vHigh;" + SPRITE + DRESS)
      .replace("#include <map_fragment>", `
  if (fadeDither() > vFade) discard;
  vec4 shape = texture2D(uData, vAtlas);${CUT}
  diffuseColor.rgb = dress(texture2D(uColor, vAtlas).rgb, vSeed, vHigh);
  lookSpriteN = vec3(shape.xy * 2.0 - 1.0, 0.0); lookSpriteN.z = sqrt(max(0.05, 1.0 - dot(lookSpriteN.xy, lookSpriteN.xy)));
  lookSpriteAO = shape.b;`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
  normal = normalize((viewMatrix * vec4(vBasisR * lookSpriteN.x + vBasisU * lookSpriteN.y + vBasisF * lookSpriteN.z, 0.0)).xyz);`);
  };
  m.customProgramCacheKey = () => "impostor-people";
  return m;
}
function shadowMaterial(head, at, maps, key) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, maps);
    sh.vertexShader = "#define PARALLEL\n" + sh.vertexShader.replace("#include <common>", "#include <common>" + head).replace("#include <begin_vertex>", `vec3 transformed = ${at}(position);`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D uData;\nvarying vec2 vAtlas;")
      .replace("#include <map_fragment>", "if (texture2D(uData, vAtlas).a < 0.45) discard;");
  };
  m.customProgramCacheKey = () => key;
  return m;
}
export const peopleShadow = () => shadowMaterial(PEOPLE_HEAD, "personAt", peopleMaps, "impostor-people-shadow");

// ---------- the trees ----------
export const TREES = await fetchOk("assets/real/trees.json", { kind: "json" });
const treeMaps = { uColor: atlas("trees_color", TURN.site, true), uData: atlas("trees_data", TURN.site) };
// iA: x, z, how many times larger than the model, its turn; iB: which tree, its shade, and which colour its leaves have
const TREE_HEAD = FACE + `
attribute vec4 iA, iB;
varying float vShade, vHigh, vPick;
uniform vec3 uTree[${TREES.length}];
vec3 treeAt(vec3 q) {
  int k = int(iB.x + 0.5); vec3 t = uTree[k] * iA.z;
  vec3 c = vec3(iA.x, t.y, iA.y), f = towardsEye(c), r, u;
  axes(f, r, u);
  float side = sideOf(f, iA.w), i = f.y > 0.94 ? 16.0 : side + (f.y > 0.6 ? 8.0 : 0.0);
  if (f.y > 0.94) { float a = -iA.w; vec3 x = vec3(cos(a), 0.0, -sin(a)); r = vec3(x.z, 0.0, -x.x); u = -x; }
  vec2 cell = vec2(mod(i, 6.0) + 6.0 * mod(iB.x, 2.0), floor(i / 6.0) + 3.0 * floor(iB.x / 2.0));
  vAtlas = (cell + vec2(q.x + 0.5, 0.5 - q.y) * 0.99 + 0.005) / vec2(12.0, 9.0);
  vBasisR = r; vBasisU = u; vBasisF = f; vShade = iB.y * (iB.x < 0.5 ? 1.2 : 1.0);   // the first tree is scanned dark
  vPick = iB.z;
  vHigh = clamp(t.y + q.y * 2.0 * t.x * max(0.4, u.y), 0.0, 40.0);
  return c + (r * q.x + u * q.y) * 2.0 * t.x;
}`;
// Deeper, cooler greens than the scans; bark and twigs keep their own colour, and the foot of the trunk stands in the grass.
// A site may give its trees three colours of its own, for blossom or for autumn (setLeaves): pick, from 0 to 1, chooses.
const GREEN = new THREE.Vector4(0.78, 1.08, 0.62, 0.35);
export const LEAVES = { value: [GREEN.clone(), GREEN.clone(), GREEN.clone()] };
export function setLeaves(colors) {
  LEAVES.value.forEach((v, i) => { v.copy(GREEN); if (colors) { const c = new THREE.Color(colors[i]); v.set(c.r, c.g, c.b, 1).multiplyScalar(6).setW(1); } });
}
export const FOLIAGE = `
uniform vec4 uLeaves[3];
vec3 foliage(vec3 leaf, float shade, float high, float pick) {
  float green = smoothstep(0.0, 0.05, leaf.g - max(leaf.r, leaf.b) * 0.92);
  vec4 own = uLeaves[pick < 0.333 ? 0 : pick < 0.667 ? 1 : 2];
  vec3 c = mix(leaf * 0.75, mix(leaf, vec3(dot(leaf, vec3(0.3, 0.59, 0.11))), own.a) * own.rgb, green) * shade;
  return mix(vec3(0.028, 0.03, 0.014), c, smoothstep(0.1, 0.7, high));
}`;
const treeUniforms = { ...treeMaps, uTree: { value: TREES.map(t => new THREE.Vector3(t.half, t.mid, t.height)) } };
export function treeMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0, alphaToCoverage: true, side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, treeUniforms, { uNear: NEAR.trees, uLeaves: LEAVES });
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform vec3 uNear;" + TREE_HEAD + FADE)
      .replace("#include <beginnormal_vertex>", `vec3 spot = treeAt(position), objectNormal = vBasisF;
  vFade = fadeAt(uNear, vec3(iA.x, uTree[int(iB.x + 0.5)].y * iA.z, iA.y)); if (vFade <= 0.0) spot = vec3(iA.x, 0.0, iA.y);`)
      .replace("#include <begin_vertex>", "vec3 transformed = spot, lookSpot = vec3(iA.x, vHigh, iA.y) + (vBasisR * position.x * 1.6 + vBasisF * 0.35) * uTree[int(iB.x + 0.5)].x * iA.z;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vShade, vHigh, vPick;" + SPRITE + FOLIAGE)
      .replace("#include <map_fragment>", `
  if (fadeDither() > vFade) discard;
  vec4 shape = texture2D(uData, vAtlas);${CUT}
  diffuseColor.rgb = foliage(texture2D(uColor, vAtlas).rgb, vShade * mix(0.75, 1.0, smoothstep(0.45, 0.9, shape.a)), vHigh, vPick);
  lookSpriteN = vec3(shape.xy * 2.0 - 1.0, 0.0); lookSpriteN.z = sqrt(max(0.05, 1.0 - dot(lookSpriteN.xy, lookSpriteN.xy)));
  lookSpriteAO = shape.b;`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
  normal = normalize((viewMatrix * vec4(vBasisR * lookSpriteN.x + vBasisU * (lookSpriteN.y + 0.25) + vBasisF * lookSpriteN.z, 0.0)).xyz);`);
  };
  m.customProgramCacheKey = () => "impostor-trees";
  return m;
}
export const TREE = treeMaterial(), TREE_SHADOW = shadowMaterial(TREE_HEAD, "treeAt", treeUniforms, "impostor-trees-shadow");
// list: [x, z, radius of the crown, height, shrub]; the proxy is what the lamps cast a shadow of (look.js).
export function forest(list, shadow = true) {
  const g = QUAD(), n = list.length, a = new Float32Array(n * 4), b = new Float32Array(n * 4);
  const hash = (x, y) => { const v = Math.sin(x * 12.99 + y * 78.23) * 43758.55; return v - Math.floor(v); };
  const proxy = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial(), n), m = new THREE.Matrix4();
  list.forEach(([x, z, r, h, shrub], i) => {
    const u = hash(x, z), v = hash(z, x + 3), kind = shrub ? 4 + (u < 0.5 ? 1 : 0) : r > 4.2 || u < 0.34 ? 0 : 1 + Math.floor(v * 2.999), t = TREES[kind];
    const size = shrub ? Math.max(h / t.height, 1.1) : Math.max(h / t.height, r * 0.95 / t.r) * (0.92 + 0.3 * v);
    a.set([x, z, size, u * 6.283], i * 4); b.set([kind, 0.7 + 0.5 * hash(x + 7, z), hash(x, z + 11), 0], i * 4);
    const top = t.height * size, low = shrub ? 0 : top * 0.32, wide = t.r * size * 0.62;
    proxy.setMatrixAt(i, m.makeScale(wide, (top - low) / 2, wide).setPosition(x, (top + low) / 2, z));
  });
  g.setAttribute("iA", new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute("iB", new THREE.InstancedBufferAttribute(b, 4));
  g.instanceCount = n;
  const mesh = new THREE.Mesh(g, TREE);
  mesh.customDepthMaterial = TREE_SHADOW; mesh.castShadow = shadow; mesh.receiveShadow = false; mesh.frustumCulled = false; mesh.userData.dynamic = mesh.userData.impostor = true; mesh.userData.forest = { a, b, n };
  proxy.visible = false; proxy.frustumCulled = false; proxy.userData.dynamic = proxy.userData.proxy = true;
  return [mesh, proxy];
}
