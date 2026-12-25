// Photographed ground, walls and roofs (Poly Haven, CC0) in two texture arrays: colour with roughness, and the slope of the surface with
// its occlusion and how light a grain is, which stands for how high it lies.
import * as THREE from "../../vendor/three.module.min.js";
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
let made = null;
export function groundTextures() {
  if (made) return made;
  const array = size => {
    const t = new THREE.DataArrayTexture(new Uint8Array(size * size * 4 * LAYERS.length).fill(128), size, size, LAYERS.length);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
    t.onUpdate = () => { t.userData.sent = true; };
    return t;
  };
  // Both arrays together are 140 MB. Until the first scan is in, one grey pixel per material gives the same picture.
  const uGroundColor = { value: array(1) }, uGroundNormal = { value: array(1) };
  const scan = async name => {
    const image = await pixels(`assets/real/${name}.webp`);
    const c = new OffscreenCanvas(SIZE, SIZE).getContext("2d", { willReadFrequently: true }); c.drawImage(image, 0, 0, SIZE, SIZE);
    return c.getImageData(0, 0, SIZE, SIZE).data;
  };
  const fetched = new Set();
  const load = async layer => {
    const name = LAYERS[layer], [diff, nor, arm] = await Promise.all(["diff", "nor", "arm"].map(k => scan(name + "_" + k)));
    if (uGroundColor.value.image.width < SIZE) for (const u of [uGroundColor, uGroundNormal]) { u.value.dispose(); u.value = array(SIZE); }
    const color = uGroundColor.value, normal = uGroundNormal.value, C = color.image.data, N = normal.image.data, o = layer * SIZE * SIZE * 4;
    for (let i = 0; i < SIZE * SIZE * 4; i += 4) {
      C[o + i] = diff[i]; C[o + i + 1] = diff[i + 1]; C[o + i + 2] = diff[i + 2]; C[o + i + 3] = arm[i + 1];
      N[o + i] = nor[i]; N[o + i + 1] = nor[i + 1]; N[o + i + 2] = arm[i]; N[o + i + 3] = (diff[i] * 77 + diff[i + 1] * 150 + diff[i + 2] * 29) >> 8;
    }
    // the first time the whole array has to go to the video card, after that only what is new
    for (const t of [color, normal]) { if (t.userData.sent) t.addLayerUpdate(layer); t.needsUpdate = true; }
  };
  const need = layer => { if (!fetched.has(layer)) { fetched.add(layer); later(TURN.ground, () => load(layer)); } };
  for (let layer = 0; layer < EVERYWHERE; layer++) need(layer);
  return made = { uGroundColor, uGroundNormal, need };
}
