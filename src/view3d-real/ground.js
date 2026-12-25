// Photographed ground, walls and roofs (Poly Haven, CC0) in two texture arrays: colour with roughness, and the slope of the surface with
// its occlusion and how light a grain is, which stands for how high it lies.
import * as THREE from "../../vendor/three.module.min.js";
import { renderer } from "./renderer.js";
import { TURN, later, pixels } from "./files.js";

const LAYERS = ["leafy_grass", "forrest_ground_01", "park_dirt", "brown_mud_03", "gravel_floor_02", "red_brick", "painted_plaster_wall", "white_sandstone_blocks_02",
  "weathered_plank_siding", "box_profile_metal_sheet", "roof_tiles_14", "roof_slates_03", "square_cobblestone", "aerial_beach_01", "snow_02", "asphalt_02", "wood_chips"], SIZE = 1024;
const EVERYWHERE = 5;   // the first layers, which the grass and the paths of every site are made of (look.js)
// What a material is made of: its scan, how many metres one tile of it measures, and how much of the scan's own colours
// shows through the material's colour.
const SKINS = { brick: [5, 1.4, 0.55], plaster: [6, 2.6, 0.2], stone: [7, 2.2, 0.35], planks: [8, 1.57, 0.4], sheet: [9, 2, 0.1], tiles: [10, 1.5, 0.35], slates: [11, 3, 0.3],
  setts: [12, 2, 0.4], ripples: [13, 14, 0.5], asphalt: [15, 7, 0], chips: [16, 2.4, 0.5] };
export const skin = name => ({ LOOK_SKIN: `vec3(${SKINS[name].map(v => v.toFixed(3)).join(", ")})` });
// A material is about to be drawn: fetch the scan it is made of. Most sites need only a few.
export function needsScan(material, kind) {
  const skin = material.defines?.LOOK_SKIN;
  if (skin) groundTextures().need(parseInt(skin.slice(5), 10));   // the 5 of vec3(5.000, ...)
  if (kind === "snow") groundTextures().need(LAYERS.indexOf("snow_02"));
}
export const GROUND_GLSL = `
uniform sampler2DArray uGroundColor, uGroundNormal;
vec2 lookTurn(vec2 p) { return vec2(0.829 * p.x - 0.559 * p.y, 0.559 * p.x + 0.829 * p.y); }
// each layer twice, the second time larger and turned, so that its tiles do not show
vec4 groundColor(float layer, vec2 p, float metres) {
  vec4 a = texture(uGroundColor, vec3(p / metres, layer));
#ifndef LOOK_PLAIN
  a = mix(a, texture(uGroundColor, vec3(lookTurn(p) / (metres * 2.7), layer)), 0.42);
#endif
  return vec4(pow(a.rgb, vec3(2.2)), a.a);
}
vec4 groundNormal(float layer, vec2 p, float metres) { return texture(uGroundNormal, vec3(p / metres, layer)); }
`;
const PACK_VS = "varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const COLOR_FS = "uniform sampler2D uDiff, uArm; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(uDiff, vUv).rgb, texture2D(uArm, vUv).g); }";
const NORMAL_FS = "uniform sampler2D uDiff, uNor, uArm; varying vec2 vUv; void main() { vec3 d = texture2D(uDiff, vUv).rgb; gl_FragColor = vec4(texture2D(uNor, vUv).rg, texture2D(uArm, vUv).r, dot(d, vec3(77.0, 150.0, 29.0) / 256.0)); }";

let made = null;
export function groundTextures() {
  if (made) return made;
  // Until the first scan is in, one grey pixel per layer gives the same picture with negligible memory.
  const stub = () => {
    const t = new THREE.DataArrayTexture(new Uint8Array(4 * LAYERS.length).fill(128), 1, 1, LAYERS.length);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
    return t;
  };
  const uGroundColor = { value: stub() }, uGroundNormal = { value: stub() };
  let colorRT = null, normalRT = null, packCam = null, colorScene = null, normalScene = null, colorMat = null, normalMat = null;
  let contextGen = 0;
  const savedColor = new THREE.Color(), grey = new THREE.Color().setRGB(128 / 255, 128 / 255, 128 / 255, THREE.LinearSRGBColorSpace);

  // Allocate the 2D array render targets on the GPU only when the first scan arrives:
  // zero permanent JS Uint8Array copies (saves 140 MB) and no CPU getImageData/packing loop.
  function ensureTargets() {
    if (colorRT) return;
    const makeRT = () => {
      const rt = new THREE.WebGLArrayRenderTarget(SIZE, SIZE, LAYERS.length, { depthBuffer: false, stencilBuffer: false });
      const t = rt.texture;
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8;
      return rt;
    };
    colorRT = makeRT(); normalRT = makeRT();
    if (!packCam) {
      const quad = new THREE.PlaneGeometry(2, 2), opts = { depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending };
      colorMat = new THREE.ShaderMaterial({ ...opts, uniforms: { uDiff: { value: null }, uArm: { value: null } }, vertexShader: PACK_VS, fragmentShader: COLOR_FS });
      normalMat = new THREE.ShaderMaterial({ ...opts, uniforms: { uDiff: { value: null }, uNor: { value: null }, uArm: { value: null } }, vertexShader: PACK_VS, fragmentShader: NORMAL_FS });
      packCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      colorScene = new THREE.Scene(); colorScene.add(new THREE.Mesh(quad, colorMat));
      normalScene = new THREE.Scene(); normalScene.add(new THREE.Mesh(quad, normalMat));
    }
    // Fill every layer with neutral grey (128) so scans not yet loaded match the stub.
    const prevTarget = renderer.getRenderTarget(), prevFace = renderer.getActiveCubeFace(), prevMip = renderer.getActiveMipmapLevel();
    const prevAlpha = renderer.getClearAlpha();
    renderer.getClearColor(savedColor);
    renderer.setClearColor(grey, 128 / 255);
    for (const rt of [colorRT, normalRT]) {
      for (let l = 0; l < LAYERS.length; l++) { renderer.setRenderTarget(rt, l); renderer.clearColor(); }
    }
    renderer.setClearColor(savedColor, prevAlpha);
    renderer.setRenderTarget(prevTarget, prevFace, prevMip);
    uGroundColor.value.dispose(); uGroundColor.value = colorRT.texture;
    uGroundNormal.value.dispose(); uGroundNormal.value = normalRT.texture;
  }
  const wrap = img => {
    const t = new THREE.Texture(img);
    t.flipY = false; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true;
    return t;
  };
  const fetched = new Set(), started = new Set();
  const load = async (layer, gen = contextGen) => {
    started.add(layer);
    const name = LAYERS[layer];
    const imgs = await Promise.all(["diff", "nor", "arm"].map(k => pixels(`assets/real/${name}_${k}.webp`)));
    if (gen !== contextGen || renderer.getContext().isContextLost()) {
      for (const img of imgs) img.close?.();
      return;
    }
    const texs = imgs.map(wrap);
    try {
      ensureTargets();
      colorMat.uniforms.uDiff.value = normalMat.uniforms.uDiff.value = texs[0];
      normalMat.uniforms.uNor.value = texs[1];
      colorMat.uniforms.uArm.value = normalMat.uniforms.uArm.value = texs[2];
      const prevTarget = renderer.getRenderTarget(), prevFace = renderer.getActiveCubeFace(), prevMip = renderer.getActiveMipmapLevel();
      const prevAuto = renderer.autoClear, prevShadow = renderer.shadowMap.enabled, prevNeed = renderer.shadowMap.needsUpdate;
      renderer.autoClear = false;
      renderer.shadowMap.enabled = false;
      renderer.setRenderTarget(colorRT, layer); renderer.render(colorScene, packCam);
      renderer.setRenderTarget(normalRT, layer); renderer.render(normalScene, packCam);
      renderer.autoClear = prevAuto;
      renderer.shadowMap.enabled = prevShadow;
      renderer.shadowMap.needsUpdate = prevNeed;
      renderer.setRenderTarget(prevTarget, prevFace, prevMip);
    } finally {
      if (colorMat) colorMat.uniforms.uDiff.value = colorMat.uniforms.uArm.value = null;
      if (normalMat) normalMat.uniforms.uDiff.value = normalMat.uniforms.uNor.value = normalMat.uniforms.uArm.value = null;
      for (const t of texs) t.dispose();
      for (const img of imgs) img.close?.();
    }
  };
  // GPU render targets lose their contents on WebGL context loss. Recreate them and re-pack every loaded layer.
  renderer.domElement.addEventListener("webglcontextrestored", () => {
    const gen = ++contextGen;
    if (colorRT) {
      colorRT.dispose(); normalRT.dispose();
      colorRT = normalRT = null;
      uGroundColor.value = stub();
      uGroundNormal.value = stub();
    }
    for (const layer of started) later(TURN.ground, () => load(layer, gen));
  });
  const need = layer => { if (!fetched.has(layer)) { fetched.add(layer); later(TURN.ground, () => load(layer)); } };
  for (let layer = 0; layer < EVERYWHERE; layer++) need(layer);
  return made = { uGroundColor, uGroundNormal, need };
}
