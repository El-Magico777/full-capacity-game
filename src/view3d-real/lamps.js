// The lamps of the evening as lights of their own: which lamps reach a point (a grid over the site, up to 8 per cell),
// and where something stands between a lamp and the ground (the visibility map, drawn once when the site changes).
import * as THREE from "../../vendor/three.module.min.js";

export const CELL = 4, PER_CELL = 8, SHOWS = 24;   // 16 for the shows, the rest for the ambulances
const POWER = 185;     // what a lamp of strength 1 gives

export const LAMP_GLSL = `
uniform highp sampler2D uLamps, uCells;
uniform vec4 uCellBox;
uniform sampler2D uVis, uDensity;
uniform highp sampler2D uShows;   // a column per light of a show: where it hangs, where it points with how wide, its colour
uniform int uShowCount;
// the lamp k of the cell round p: where it hangs with how far it reaches, and its colour times its power
bool lampAt(vec2 p, int k, out vec4 at, out vec3 color) {
  ivec2 c = ivec2(floor((p - uCellBox.xy) / ${CELL}.0));
  if (c.x < 0 || c.y < 0 || c.x >= int(uCellBox.z) || c.y >= int(uCellBox.w)) return false;
  float i = texelFetch(uCells, ivec2(c.x * ${PER_CELL / 4} + k / 4, c.y), 0)[k % 4];
  if (i < 0.0) return false;
  at = texelFetch(uLamps, ivec2(int(i), 0), 0); color = texelFetch(uLamps, ivec2(int(i), 1), 0).rgb;
  return true;
}
float lampFade(float d2, float reach) { float w = max(0.0, 1.0 - d2 * d2 / (reach * reach * reach * reach)); return w * w / (d2 + 7.0); }
`;

export function createLamps(renderer, uniforms) {
  // in a texture, not in arrays of uniforms: those are sent again for every material in the picture
  const shows = new Float32Array(SHOWS * 3 * 4), showMap = new THREE.DataTexture(shows, SHOWS, 3, THREE.RGBAFormat, THREE.FloatType);
  uniforms.uShows = { value: showMap }; showMap.needsUpdate = true;
  function sendShows() {
    for (let i = 0; i < uniforms.uShowCount.value; i++) {
      uniforms.uShowPos.value[i].toArray(shows, i * 4); uniforms.uShowDir.value[i].toArray(shows, (SHOWS + i) * 4); uniforms.uShowColor.value[i].toArray(shows, (SHOWS * 2 + i) * 4);
    }
    showMap.needsUpdate = true;
  }
  Object.assign(uniforms, { uLamps: { value: null }, uCells: { value: null }, uCellBox: { value: new THREE.Vector4() }, uVis: { value: null }, uDensity: { value: null },
    uShowPos: { value: Array.from({ length: SHOWS }, () => new THREE.Vector4()) }, uShowDir: { value: Array.from({ length: SHOWS }, () => new THREE.Vector4()) },
    uShowColor: { value: Array.from({ length: SHOWS }, () => new THREE.Color()) }, uShowCount: { value: 0 } });
  let list = [], box = null;
  function setLamps(lights, x0, z0, w, d) {
    uniforms.uLamps.value?.dispose(); uniforms.uCells.value?.dispose();
    box = { x0, z0, w, d };
    list = lights.map(l => {
      // a lamp shines from a little towards the middle of its pool
      const k = 0.3, x = l.x + (l.px - l.x) * k, z = l.z + (l.pz - l.z) * k, reach = Math.min(34, l.radius * 2.6 + l.y);
      return { x, y: Math.max(1.6, l.y), z, reach, power: l.strength * POWER * Math.max(0.35, (l.radius / 7) ** 1.2) * (l.y > 6.5 ? 2.6 : 1), color: l.color.r > l.color.b ? new THREE.Color(l.color.r, l.color.g * 0.88, l.color.b * 0.7) : l.color };
    });
    const n = Math.max(1, list.length), data = new Float32Array(n * 8);
    list.forEach((l, i) => { data.set([l.x, l.y, l.z, l.reach], i * 4); data.set([l.color.r * l.power, l.color.g * l.power, l.color.b * l.power, 0], (n + i) * 4); });
    const lamps = new THREE.DataTexture(data, n, 2, THREE.RGBAFormat, THREE.FloatType); lamps.needsUpdate = true;
    const cw = Math.ceil(w / CELL), ch = Math.ceil(d / CELL), cells = Array.from({ length: cw * ch }, () => []);
    list.forEach((l, i) => {
      for (let cz = Math.max(0, Math.floor((l.z - l.reach - z0) / CELL)); cz <= Math.min(ch - 1, Math.floor((l.z + l.reach - z0) / CELL)); cz++)
        for (let cx = Math.max(0, Math.floor((l.x - l.reach - x0) / CELL)); cx <= Math.min(cw - 1, Math.floor((l.x + l.reach - x0) / CELL)); cx++) {
          const dx = x0 + (cx + 0.5) * CELL - l.x, dz = z0 + (cz + 0.5) * CELL - l.z, d2 = dx * dx + dz * dz, near = Math.max(0, Math.sqrt(d2) - CELL * 0.7);
          if (near < l.reach) cells[cz * cw + cx].push([l.power / (d2 + l.y * l.y) * Math.max(0, 1 - near / l.reach), i]);
        }
    });
    const index = new Float32Array(cw * ch * PER_CELL).fill(-1);
    cells.forEach((c, i) => c.sort((a, b) => b[0] - a[0]).slice(0, PER_CELL).forEach(([, l], k) => { index[i * PER_CELL + k] = l; }));
    const grid = new THREE.DataTexture(index, cw * PER_CELL / 4, ch, THREE.RGBAFormat, THREE.FloatType); grid.needsUpdate = true;
    uniforms.uLamps.value = lamps; uniforms.uCells.value = grid; uniforms.uCellBox.value.set(x0, z0, cw, ch);
  }

  // ---------- what the lamps cast shadows of ----------
  const heightMaterial = new THREE.ShaderMaterial({ side: THREE.DoubleSide,
    vertexShader: "varying float h;\nvoid main() {\n#include <begin_vertex>\n vec4 w = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n w = instanceMatrix * w;\n#endif\n w = modelMatrix * w; h = w.y; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: "varying float h; void main() { gl_FragColor = vec4(h, 0.0, 0.0, 1.0); }" });
  const visMaterial = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTop: { value: null }, uLow: { value: null }, uBox: { value: new THREE.Vector4() } },
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: "attribute vec4 lamp; attribute float power; uniform vec4 uBox; varying vec2 g; varying vec4 l; varying float p; void main() { g = lamp.xz + position.xy * 2.0 * lamp.w; l = lamp; p = power; gl_Position = vec4((g - uBox.xy) / uBox.zw * 2.0 - 1.0, 0.0, 1.0); gl_Position.y *= -1.0; }",
    fragmentShader: `
varying vec2 g; varying vec4 l; varying float p;
uniform sampler2D uTop, uLow; uniform vec4 uBox;
void main() {
  vec3 d = vec3(l.x - g.x, l.y, l.z - g.y); float d2 = dot(d, d), w = max(0.0, 1.0 - d2 * d2 / (l.w * l.w * l.w * l.w));
  if (w <= 0.0) discard;
  float e = p * w * w / (d2 + 7.0) * d.y / sqrt(d2), dark = 0.0, jitter = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00584))));
  for (int i = 0; i < 28; i++) {
    float t = (float(i) + jitter) / 28.0 * 0.9 + 0.015;
    vec2 uv = (g + d.xz * t - uBox.xy) / uBox.zw; uv.y = 1.0 - uv.y;
    float y = d.y * t, top = texture2D(uTop, uv).r, low = texture2D(uLow, uv).r;
    dark = max(dark, smoothstep(0.02, 0.35, top - y) * smoothstep(-0.05, 0.1, y - low));
  }
  gl_FragColor = vec4(e * (1.0 - 0.93 * dark), e, 0.0, 1.0);
}` });
  let top = null, low = null, vis = null;
  // one thing drawn with each of the shaders of bakeShadows, so that look.js can make them in time
  const plane = new THREE.PlaneGeometry(1, 1), painters = [new THREE.Mesh(plane, heightMaterial), new THREE.InstancedMesh(plane, heightMaterial, 1), new THREE.Mesh(plane, visMaterial)];
  // scene: what stands on the site; camera: straight down over the box of the light map
  function bakeShadows(scene, camera, res) {
    if (!box || !list.length) return;
    const size = (n, k = 1) => [Math.round(box.w >= box.d ? n * k : n * k * box.w / box.d), Math.round(box.d >= box.w ? n * k : n * k * box.d / box.w)];
    if (!vis || vis.width !== size(res)[0] || vis.height !== size(res)[1]) {
      for (const t of [top, low, vis]) t?.dispose();
      const target = (s, depth) => new THREE.WebGLRenderTarget(...s, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: depth });
      top = target(size(2048), true); low = target(size(2048), true); vis = target(size(res), false);
    }
    const shown = new Map();
    scene.traverse(o => {
      if (o.isLight || o === scene || !(o.isMesh || o.isLine || o.isPoints)) return;
      shown.set(o, o.visible);
      o.visible = !!o.userData.proxy || (o.visible && o.castShadow && !o.userData.impostor);
    });
    const gl = renderer.state.buffers.depth, auto = renderer.shadowMap.needsUpdate, clear = renderer.getClearColor(new THREE.Color()).getHex(), alpha = renderer.getClearAlpha(), before = scene.onBeforeRender, fog = scene.fog;
    renderer.shadowMap.needsUpdate = false; scene.onBeforeRender = () => {}; scene.fog = null;
    scene.overrideMaterial = heightMaterial;
    heightMaterial.depthFunc = THREE.LessEqualDepth;
    renderer.setRenderTarget(top); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, camera);
    // the lowest thing over the ground: the same picture, keeping what is furthest from above
    heightMaterial.depthFunc = THREE.GreaterEqualDepth;
    renderer.setRenderTarget(low); renderer.state.buffers.depth.setClear(0); renderer.clear(); renderer.render(scene, camera); gl.setClear(1);
    scene.overrideMaterial = null; scene.onBeforeRender = before; scene.fog = fog;
    for (const [o, v] of shown) o.visible = v;
    const g = new THREE.InstancedBufferGeometry(), n = list.length, at = new Float32Array(n * 4), power = new Float32Array(n);
    g.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    list.forEach((l, i) => { at.set([l.x, l.y, l.z, l.reach], i * 4); power[i] = l.power * (l.color.r + l.color.g + l.color.b) / 3; });
    g.setAttribute("lamp", new THREE.InstancedBufferAttribute(at, 4)); g.setAttribute("power", new THREE.InstancedBufferAttribute(power, 1)); g.instanceCount = n;
    const mesh = new THREE.Mesh(g, visMaterial), s = new THREE.Scene(); mesh.frustumCulled = false; s.add(mesh);
    Object.assign(visMaterial.uniforms, { uTop: { value: top.texture }, uLow: { value: low.texture } }); visMaterial.uniforms.uBox.value.set(box.x0, box.z0, box.w, box.d);
    renderer.setRenderTarget(vis); renderer.clear(); renderer.render(s, camera);
    renderer.setRenderTarget(null); renderer.setClearColor(clear, alpha); g.dispose();
    renderer.shadowMap.needsUpdate = auto;
    uniforms.uVis.value = vis.texture;
  }
  return { setLamps, bakeShadows, sendShows, painters };
}
