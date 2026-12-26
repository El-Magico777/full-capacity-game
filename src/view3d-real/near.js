// The people and trees nearest the camera as real models, where their pictures (impostor.js) would show their pixels.
// People: the twelve avatars at two levels of detail, moved by 22 bones whose clips lie in a texture. Trees: the scans
// with part of their leaves. art/real/near_people.py, near_tree.py and near_pack.py make the files, which load after the
// start; until then the pictures do it all.
import * as THREE from "../../vendor/three.module.min.js";
import { fetchOk, unpacked } from "../view3d/glb.js";
import { TURN, later, pixels } from "./files.js";
import { NEAR, SWAY, FADE_CUT, DRESS, FOLIAGE, LEAVES, FIGURE_STENCIL, PEOPLE, TREES, peopleMaps } from "./impostor.js";

export const BONES = 22;
const FRAMES = 144, WARDROBE = [768, 1152], BARK = 512;
// from where on a picture is good enough (m), the last metres of it shared; how many models at most
const REACH = { people: 34, trees: 52 }, SHARED = { people: 0.88, trees: 0.9 }, MOST = { people: 1600, trees: 70 }, SHARP = 13;

// adds a share k of the bones in a row to the matrix of a vertex
export const POSE = `
void pose(int row, float k, inout vec4 a, inout vec4 b, inout vec4 c) {
  for (int i = 0; i < 4; i++) {
    float w = hold[i] * k; if (w <= 0.0) continue;
    int x = int(bone[i] + 0.5) * 3;
    a += w * texelFetch(uBones, ivec2(x, row), 0); b += w * texelFetch(uBones, ivec2(x + 1, row), 0); c += w * texelFetch(uBones, ivec2(x + 2, row), 0);
  }
}`;
const PERSON_VERTEX = `
attribute vec4 iA, iB, bone, hold;
uniform sampler2D uBones; uniform float uClock; uniform vec3 uNear;
varying vec2 vSheet; varying float vSeed, vHigh, vRest, vFade; flat varying int vKind;${SWAY}${POSE}
vec3 held, heldNormal;
void person() {
  float size = 0.94 + fract(iB.w * 13.1) * 0.12, at; int first, count;
  vKind = int(floor(fract(iB.w * 97.1) * ${PEOPLE.kinds}.0)); vSeed = iB.w; vSheet = uv;
  if (iB.y > 0.12) { first = 0; count = 32; at = fract(iB.x) * 32.0; }
  else if (iB.z > 0.45) { first = fract(iB.w * 41.3) < 0.5 ? 112 : 128; count = 16; at = fract((uClock * 6.49 + iB.w * 1.6) / 12.566) * 16.0; }
  else { first = fract(iB.w * 5.7) < 0.5 ? 32 : 72; count = 40; at = fract(uClock * 0.16 + iB.w * 9.7) * 2.0; at = (at > 1.0 ? 2.0 - at : at) * 38.99; }
  int row = vKind * ${FRAMES} + first, k = int(at); vec4 a = vec4(0.0), b = a, c = a;
  pose(row + k, 1.0 - fract(at), a, b, c); pose(row + (k + 1) % count, fract(at), a, b, c);
  vec4 p = vec4(position * 2.5, 1.0); vec3 q = vec3(dot(a, p), dot(b, p), dot(c, p)), n = vec3(dot(a.xyz, normal), dot(b.xyz, normal), dot(c.xyz, normal));
  float co = cos(iA.w), si = sin(iA.w); vec2 sway = swayOf();
  vRest = p.y; vHigh = q.y * size;
  held = iA.xyz + vec3(q.x * co - q.z * si, q.y + sway.y, q.x * si + q.z * co) * size;
  held += vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]) * sway.x * vHigh;
  heldNormal = vec3(n.x * co - n.z * si, n.y, n.x * si + n.z * co);
  vFade = smoothstep(uNear.x, uNear.y, isOrthographic ? uNear.z : distance(cameraPosition, iA.xyz + vec3(0.0, ${PEOPLE.mid}, 0.0)));
}`;
const TREE_VERTEX = `
attribute vec4 iA, iB; attribute float open, layer;
uniform vec3 uNear; uniform vec2 uTreeBox[${TREES.length}]; uniform float uClock;
varying vec3 vBark; varying float vShade, vHigh, vOpen, vFade, vLeaf, vPick; varying vec3 vOut;
vec3 held, heldNormal;
void grown() {
  int kind = int(iB.x + 0.5); vec2 box = uTreeBox[kind];
  float co = cos(iA.w), si = sin(iA.w); vec3 q = position * box.x * iA.z;
  vLeaf = step(63.5, layer); vBark = vec3(uv * 16.0 - 8.0, layer - 64.0 * vLeaf);
  // a breeze: the leaves flutter, the outer branches rock
  float gust = sin(uClock * 1.1 + iA.x * 0.23 + iA.y * 0.12), out_ = smoothstep(0.5, 7.0, length(q.xz)) + 0.3;
  q += out_ * vec3(0.05 * gust, 0.0, 0.03 * gust) + vLeaf * 0.012 * sin(uClock * vec3(5.1, 6.3, 4.7) + q.zxy * 9.0);
  q.y -= 0.14 * iA.z;   // the scans stand on a clod of earth
  held = vec3(iA.x + q.x * co - q.z * si, q.y, iA.y + q.x * si + q.z * co);
  heldNormal = vec3(normal.x * co - normal.z * si, normal.y, normal.x * si + normal.z * co);
  vShade = iB.y * (iB.x < 0.5 ? 1.2 : 1.0); vHigh = q.y; vPick = iB.z; vOpen = open; vOut = heldNormal * 0.4;
  vFade = smoothstep(uNear.x, uNear.y, isOrthographic ? uNear.z : distance(cameraPosition, vec3(iA.x, box.y * iA.z, iA.y)));
}`;
// covers a pixel by how far the texture's outline runs through it; leaves stay as large when seen from afar
export const CUT = `
  float edge = clamp((c.a * WIDER - 0.45) / max(fwidth(c.a), 0.01) + 0.5, 0.0, 1.0);
  if (edge < 0.06) discard;
  diffuseColor.a = edge;`;

export function material(vertex, main, spot, head, body, uniforms, key, more = {}) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, alphaToCoverage: true, side: THREE.DoubleSide, ...more });
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>" + vertex)
      .replace("#include <beginnormal_vertex>", main + "(); vec3 objectNormal = heldNormal + vec3(0.0, 1e-3, 0.0);").replace("#include <begin_vertex>", `vec3 transformed = held, lookSpot = ${spot};`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nfloat lookSpriteAO;" + FADE_CUT + head).replace("#include <map_fragment>", "\n  if (fadeDither() <= vFade) discard;" + body)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n  normal = dot(vNormal, vNormal) > 1e-4 ? normalize(vNormal) : vec3(0.0, 0.0, 1.0);");   // from behind, a leaf or a lock of hair is lit like its front
  };
  m.customProgramCacheKey = () => key;
  return m;
}
async function layers(name, w, h, wide, place) {
  // the colours and the outlines as two pictures: a canvas forgets the colour of what is see-through
  const read = async (file, w) => {
    const image = await pixels(`assets/real/${file}.webp`);
    try {
      const c = new OffscreenCanvas(w, image.height).getContext("2d", { willReadFrequently: true }); c.drawImage(image, 0, 0);
      return { data: c.getImageData(0, 0, w, image.height).data, h: image.height };
    } finally { image.close?.(); }
  };
  const [color, alpha] = await Promise.all([read(name, w), read(name + "_alpha", wide)]), out = new Uint8Array(color.data.buffer);
  place(out, alpha.data);
  const t = new THREE.DataArrayTexture(out, w, h, color.h / h);
  t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true;
  return t;
}
// The parts of a vertex, which lie one after the other in the file, each as an attribute of its own.
export function split(file, at, count, stride, parts) {
  const g = new THREE.InstancedBufferGeometry();
  for (const [name, Type, offset, take, size, normalized] of parts) {
    const src = new Type(file, at), step = stride / Type.BYTES_PER_ELEMENT, from = offset / Type.BYTES_PER_ELEMENT, a = new Type(count * size);
    for (let i = 0; i < count; i++) for (let k = 0; k < take; k++) a[i * size + k] = src[i * step + from + k];
    g.setAttribute(name, new THREE.BufferAttribute(a, size, normalized));
  }
  return g;
}
export const PERSON_PARTS = [["position", Int16Array, 0, 3, 4, true], ["normal", Int8Array, 8, 3, 4, true], ["uv", Uint16Array, 12, 2, 2, true], ["bone", Uint8Array, 16, 4, 4, false], ["hold", Uint8Array, 20, 4, 4, true]];
const load = name => Promise.all([
  fetchOk(`assets/real/near_${name}.json`, { retries: 1, timeout: 10000, kind: "json", retryTimeout: false }),
  unpacked(`assets/real/near_${name}.bin.gz`, { retries: 1, timeout: 10000, retryTimeout: false }),
]);

export function createNear(scene, look, figures) {
  let forests = [], people = null, trees = null, reach = REACH.people, treeReach = REACH.trees;
  // the instances of one geometry, filled anew each frame
  function part(g, material, order) {
    const mesh = new THREE.Mesh(g, material), p = { mesh, n: 0, size: 0 };
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    mesh.frustumCulled = false; mesh.renderOrder = order; mesh.visible = false; mesh.userData.dynamic = true;
    p.grow = size => {
      const old = p.a; p.size = size; p.a = new Float32Array(size * 4); p.b = new Float32Array(size * 4);
      if (old) { p.a.set(old); const b = g.attributes.iB.array; p.b.set(b); g.dispose(); }
      for (const [name, a] of [["iA", p.a], ["iB", p.b]]) g.setAttribute(name, new THREE.InstancedBufferAttribute(a, 4).setUsage(THREE.DynamicDrawUsage));
    };
    p.put = (A, B, o) => {
      if (p.n >= p.size) p.grow(p.size * 2);
      const to = p.n++ * 4;
      for (let k = 0; k < 4; k++) { p.a[to + k] = A[o + k]; p.b[to + k] = B[o + k]; }
    };
    p.send = () => {
      mesh.visible = p.n > 0; g.instanceCount = p.n;
      if (p.n) for (const name of ["iA", "iB"]) { const at = g.attributes[name]; at.clearUpdateRanges(); at.addUpdateRange(0, p.n * 4); at.needsUpdate = true; }
    };
    p.grow(32); scene.add(mesh);
    return p;
  }
  async function loadPeople() {
    const [[info, file], sheets] = await Promise.all([load("people"), layers("near_people", ...WARDROBE, 384, (out, alpha) => {
      for (let i = 0; i < alpha.length / 4; i++) {
        const x = i % 384, y = Math.floor(i / 384), layer = Math.floor(y / 384);
        out[((layer * 1152 + 768 + y % 384) * 768 + 384 + x) * 4 + 3] = alpha[i * 4];
      }
    })]);
    const bones = new Uint16Array(BONES * 3 * 4 * FRAMES * info.models.length);
    info.models.forEach((m, i) => bones.set(new Uint16Array(file, m.bones, BONES * 12 * FRAMES), i * BONES * 12 * FRAMES));
    const t = new THREE.DataTexture(bones, BONES * 3, FRAMES * info.models.length, THREE.RGBAFormat, THREE.HalfFloatType); t.needsUpdate = true;
    const m = material(PERSON_VERTEX, "person", "held", `
precision highp sampler2DArray; uniform sampler2DArray uSheets;
varying vec2 vSheet; varying float vSeed, vHigh, vRest; flat varying int vKind;` + DRESS, `
  vec4 c = texture(uSheets, vec3(vSheet, float(vKind)));${CUT.replace("WIDER", "1.1")}
  diffuseColor.rgb = dress(c.rgb, vSeed, vRest);
  lookSpriteAO = 0.8;`, { uBones: { value: t }, uSheets: { value: sheets }, uClock: peopleMaps.uClock, uNear: NEAR.people }, "near-people", FIGURE_STENCIL);
    look.surface(m, "figure");
    people = info.models.map(k => k.lods.map(l => {
      const g = split(file, l.vertices, l.count, 24, PERSON_PARTS);
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(file, l.index, l.indices), 1));
      return part(g, m, 1);
    }));
    result.models = people.map(lods => lods.map(p => p.mesh.geometry)); result.sheets = sheets;
  }
  async function loadTrees() {
    const [[info, file], bark] = await Promise.all([load("trees"), layers("near_trees", BARK, BARK, BARK, (out, alpha) => { for (let i = 3; i < out.length; i += 4) out[i] = alpha[i - 3]; })]);
    const m = material(TREE_VERTEX, "grown", "held + vOut", `
precision highp sampler2DArray; uniform sampler2DArray uBark;
varying vec3 vBark; varying float vShade, vHigh, vOpen, vLeaf, vPick; varying vec3 vOut;` + FOLIAGE, `
  vec4 c = texture(uBark, vBark);${CUT.replace("WIDER", "(1.0 + 0.35 * min(3.0, log2(1.0 + 512.0 * length(fwidth(vBark.xy)))))")}
  diffuseColor.rgb = foliage(c.rgb, vShade, vHigh * 2.5 + 0.1, vPick);
  lookSpriteAO = vOpen;`, { uBark: { value: bark }, uClock: peopleMaps.uClock, uNear: NEAR.trees, uLeaves: LEAVES, uTreeBox: { value: info.models.map((k, i) => new THREE.Vector2(k.scale, TREES[i].mid)) } }, "near-trees");
    look.surface(m, "leaves");
    trees = info.models.map(k => {
      const g = split(file, k.vertices, k.count, 16, [["position", Int16Array, 0, 3, 4, true], ["open", Int16Array, 6, 1, 1, true], ["normal", Int8Array, 8, 3, 4, true], ["layer", Int8Array, 11, 1, 1, false], ["uv", Uint16Array, 12, 2, 2, true]]);
      g.setIndex(new THREE.BufferAttribute(new (k.count < 65536 ? Uint16Array : Uint32Array)(file, k.index, k.indices), 1));
      return part(g, m, 0);
    });
  }
  let asked = false, askedPeople = false;
  const askPeople = () => { if (!askedPeople) { askedPeople = true; later(TURN.near, loadPeople); } };
  const ask = () => { if (!asked) { asked = true; askPeople(); later(TURN.near, loadTrees); } };
  const f = Math.fround, turn = f(97.1), eye = new THREE.Vector3();
  function setNear(near, on, end, shared) { near.value.set(on ? end * shared : 1e-4, on ? end : 2e-4, 1e5); }
  function placePeople(camera) {
    // from straight above all is as far as the eye is high; the picture is sharp until about 42 pixels a metre
    const flat = camera.isOrthographicCamera, end = flat ? 1e5 : reach, end2 = end * end, sharp2 = flat ? -1 : SHARP * SHARP;
    let n = 0;
    for (const kind of people) for (const p of kind) p.n = 0;
    for (const b of figures.buckets) {
      if (!b.mesh.visible) continue;
      for (let i = 0, o = 0; i < b.n; i++, o += 4) {
        const x = b.a[o], y = b.a[o + 1], z = b.a[o + 2], dx = x - eye.x, dy = y + PEOPLE.mid - eye.y, dz = z - eye.z, d2 = dx * dx + dy * dy + dz * dz;
        if ((d2 > end2 && !flat) || !figures.visible(x, y, z)) continue;
        const t = f(f(b.b[o + 3]) * turn); people[Math.floor(f(f(t - Math.floor(t)) * PEOPLE.kinds))][d2 < sharp2 ? 0 : 1].put(b.a, b.b, o);
        if (++n > 6000) return n;
      }
    }
    return n;
  }
  const result = {
    // the shapes of the people and their clothes, for who is drawn by other bones (aid.js); null until they are in
    models: null, sheets: null, askPeople,
    // the trees of the site that is on the map
    plant(...roots) { forests = []; for (const root of roots) root?.traverse(o => { if (o.userData.forest) forests.push(o.userData.forest); }); },
    get ready() { ask(); return !!people && !!trees; },
    // Whether a tree stands between two points: its crown as a ball.
    behindTree(a, b) {
      const line = b.clone().sub(a), far = line.length();
      line.divideScalar(far);
      return forests.some(w => { for (let i = 0, o = 0; i < w.n; i++, o += 4) {
        const size = w.a[o + 2], x = w.a[o] - a.x, y = TREES[w.b[o]].mid * size - a.y, z = w.a[o + 1] - a.z, along = x * line.x + y * line.y + z * line.z;
        if (along > 0 && along < far && x * x + y * y + z * z - along * along < (TREES[w.b[o]].r * size * 0.85) ** 2) return true;
      } return false; });
    },
    // sharp: how many pixels a metre is for a parallel camera
    // clip: models as far as the eye goes, without the pictures taking over from them bit by bit
    update(camera, on, sharp, clip = false) {
      camera.getWorldPosition(eye);
      const flat = camera.isOrthographicCamera, close = on && (flat ? sharp > 45 : eye.y < 60);
      if (on && (close || clip)) ask();
      if (clip) reach = treeReach = 90; else if (reach > REACH.people) { reach = REACH.people; treeReach = REACH.trees; }
      setNear(NEAR.people, people && close, reach, SHARED.people); setNear(NEAR.trees, trees && close, treeReach, SHARED.trees);
      if (people) {
        const n = close ? placePeople(camera) : 0;
        if (!close) for (const kind of people) for (const p of kind) p.n = 0;
        // in a dense crowd the pictures take over sooner
        reach = flat || clip ? reach : n > MOST.people ? Math.max(12, reach * Math.sqrt(MOST.people / n)) : Math.min(REACH.people, reach * 1.01);
        const all = close && flat && n <= 2 * MOST.people;
        if (flat) { NEAR.people.value.z = all ? 0 : 1e5; if (!all) for (const kind of people) for (const p of kind) p.n = 0; }
        for (const kind of people) for (const p of kind) p.send();
      }
      if (trees) {
        for (const p of trees) p.n = 0;
        const found = [];
        if (close) for (const w of forests) for (let i = 0, o = 0; i < w.n; i++, o += 4) {
          const x = w.a[o], z = w.a[o + 1], d2 = flat ? 0 : (x - eye.x) ** 2 + (z - eye.z) ** 2 + (TREES[w.b[o]].mid * w.a[o + 2] - eye.y) ** 2;
          if (d2 < treeReach ** 2 && figures.visible(x, 4 * w.a[o + 2], z, 12 * w.a[o + 2])) found.push([w, o]);
        }
        if (flat) NEAR.trees.value.z = found.length <= MOST.trees ? 0 : 1e5;
        else if (!clip) treeReach = found.length > MOST.trees ? Math.max(20, treeReach * 0.9) : Math.min(REACH.trees, treeReach * 1.01);
        if (!flat || found.length <= MOST.trees) for (const [w, o] of found) trees[w.b[o]].put(w.a, w.b, o);
        for (const p of trees) p.send();
      }
    },
  };
  return result;
}
