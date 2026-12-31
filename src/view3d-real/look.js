// The look of the 3D view: sky, sun and moon, haze, grass, and the festival's lights at night, at two qualities.
//
// How the 3D view uses it (view3d.js and site.js do all of this):
//   import { createLook } from "./look.js";
//   const look = createLook(renderer, scene, camera, "high");
//   look.surface(grassMaterial, "grass"); look.surface(pathMaterial, "path");
//   look.surface(visitorMaterial, "figure");   // the visitors: they also catch the light of the shows on their audience
//   look.addGlow(material, k, day);  // a MeshBasicMaterial that glows: dim by day, k times brighter at night; with a
//                                    // day colour, that colour by day and its own colour times k at night
//   for each site: look.setSite(width, depth, scenery);   // forgets the lights and stages of the site before; the
//                                       // scenery of terrains.js gives the grass, the leaves and the sky their colours
//   look.setLights([{ x, y, z, color, radius, strength, halo, reach, px, pz, across, ax, az }, ...]);   // all lamps
//                                       // and stalls of the site, again when they change: each a pool of light at
//                                       // night, a glowing bulb at (x, y, z) when halo > 0 (its size in m), and light up
//                                       // to reach metres above the ground (default 5); the shadows are drawn again. The
//                                       // pool lies round (px, pz) when given, an ellipse radius by across with its
//                                       // radius along (ax, az)
//   look.setGround([[x, z, ux, uz, hu, hv, margin, contact, wear, field, round, mud], ...]);   // what lies on the ground of
//                                       // the site, drawn once into the ground map: a rectangle (or an ellipse when
//                                       // round) round (x, z), hu along (ux, uz) and hv across, fading out over margin
//                                       // metres round it; its contact shadow, wear (dry grass from 0.1, trodden earth from
//                                       // 0.5), audience field and mud, 0 to 1
//   look.setWater([{ kind: "rect", x0, y0, x1, y1 } | { kind: "ellipse", x, y, rx, ry }, ...]);   // the site's water,
//                                       // for its shallows and banks (up to 16)
//   const s = look.addStage({ x, z, facing: [dx, dz], width, depth, height, color, field: { x0, z0, x1, z1 } });
//   s.on = 1;                    // while it has a show: beams, a lit deck and light on the crowd at night
//   look.setScreens([{ x, z, fx, fz, front, color }, ...]);   // the big screens, again when they change: the wall stands
//                                       // at (x, z), faces (fx, fz), and its audience begins front metres out. Their
//                                       // on (0 to 1) is how much light they give on it at night
//   look.adopt(scene);           // when the scene is built: night light falls on every lit material in it
//   each frame, after moving the camera: look.setTime(minute / 28, rain, damp); look.update(dt); look.render();
//                                       // rain 1 while it rains; damp 0 to 1 how wet the ground is, during the shower
//                                       // and drying after it
//   look.staticShadow                   // true while the moon casts the shadow: it is drawn once, so nothing that
//                                       // moves may cast a shadow then
//   look.setQuality("high" | "medium" | "low");   // the game's setting
//   await look.compile("medium");      // the shaders of another quality, before switching to it
//   look.movingShadows = true;          // while figures that cast a shadow move near the camera
//   look.setCamera(camera);             // render through another camera from now on
// Time t: 0 afternoon, 0.18 golden hour, 0.3 sunset, 0.38 dusk, 0.47 night, 1 deep night. Lights come on from 0.2.
// The site uses the event start time while building.
// The look owns the renderer's tone mapping, exposure and shadow map, scene.fog and scene.background, the sun (or
// moon) with its shadow round what the camera looks at, and the sky light. The host keeps the pixel ratio, which
// figures cast shadows, and the levels of detail. renderer.info counts the whole frame: update() resets it.
// High quality: a 4096 shadow map, a finer light map, more beams, bloom, a vignette and colour grading, finer
// ripples, reflections on the water and the moon's shadow. Medium: 2048, coarser, no post. Low: also a plainer
// ground, and at night only the pools of light on the ground (the light map) instead of every lamp and stage light.
import * as THREE from "../../vendor/three.module.min.js";
import { EffectComposer } from "../../vendor/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "../../vendor/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "../../vendor/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "../../vendor/addons/postprocessing/OutputPass.js";
import { createLamps, LAMP_GLSL, SHOWS } from "./lamps.js";
import { GROUND_GLSL, groundTextures, needsScan } from "./ground.js";
import { AirPass } from "./air.js";
import { createReflection } from "./reflection.js";
import { setLeaves } from "./impostor.js";

// The sky through the evening: t, zenith, horizon, sun colour, sun strength, glow round the sun,
// sky light from above, from below, its strength, and the exposure (the eye gets used to the dark).
// After sunset the sky goes deep blue, not purple. At night the sky light is a deep, weaker blue and the moon the key
// light, so what the lamps light stands out warm against it, while the ground stays readable.
const KEYS = [
  [0.00, 0x4f86c6, 0xc8dae4, 0xfff7e9, 3.2, 0.3, 0xdce8f0, 0x829065, 1.75, 1.5],
  [0.18, 0x5a7db4, 0xf1c595, 0xffc488, 2.5, 0.8, 0xdfe0dc, 0x66644c, 1.7, 1.75],
  [0.27, 0x3f5d96, 0xdcaa88, 0xffb478, 2.0, 1.0, 0xb4c0da, 0x52503f, 1.7, 1.75],
  [0.31, 0x2f4a86, 0xb49686, 0xff7448, 0.0, 0.8, 0xa8b2cc, 0x3c4040, 1.45, 1.5],
  [0.38, 0x1a2536, 0x3a4654, 0xff7448, 0.0, 0.12, 0x8492aa, 0x3a362e, 1.3, 1.35],
  [0.47, 0x0d131c, 0x1d242b, 0xff7448, 0.0, 0.0, 0x7f8ca2, 0x36312a, 1.15, 1.3],
  [1.00, 0x080c14, 0x141a20, 0xff7448, 0.0, 0.0, 0x7a879d, 0x322d27, 1.0, 1.3],
];
// how high the sun stands (radians) through the evening
// The sun stays up a while at dusk (DUSK), so the long shadows of the build do not cover the site, then sets quickly.
const ELEVATION = [[0, 1.05], [0.18, 0.42], [0.27, 0.32], [0.31, 0.01], [0.36, -0.1], [1, -0.35]];
export const DUSK = 0.27;
const MOON = new THREE.Vector3(0.6, 0.55, 0.45).normalize(), MOON_COLOR = new THREE.Color(0xa9b8d2);
const QUALITY = {
  high: { shadow: 4096, lightMap: 1024, ground: 2048, beams: 14, post: true },
  medium: { shadow: 2048, lightMap: 512, ground: 1024, beams: 4, post: false },
  low: { shadow: 2048, lightMap: 512, ground: 1024, beams: 4, post: false, plain: true },
};
// the surfaces that read the ground map
const GROUND = ["grass", "path", "paving", "sand", "bank", "snow"];
// a kind of surface that is shaded as several: a bank is grass running down to the water
const KINDS = { bank: ["grass", "bank"], surf: ["water", "surf"], snow: ["paving", "snow"] };
const REACH = 16;   // the light map keeps how high a pool's light reaches, as a fraction of this (m)

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// The light a show casts on its audience: a pale tint of the show's colour, almost white where that colour lies near
// the red and amber of busy ground, so no lit crowd reads as danger.
function crowdTint(color) {
  const hsl = color.getHSL({}, THREE.SRGBColorSpace), danger = 1 - smooth(0.12, 0.2, Math.min(hsl.h, 1 - hsl.h));
  return new THREE.Color().setHSL(hsl.h, hsl.s * (0.6 - 0.45 * danger), Math.max(hsl.l, 0.75), THREE.SRGBColorSpace);
}
function piecewise(table, t) {
  let i = 0;
  while (i < table.length - 2 && t > table[i + 1][0]) i++;
  const [t0, a] = table[i], [t1, b] = table[i + 1];
  return a + (b - a) * Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
}

const NOISE = `
float lookHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lookNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lookHash(i), lookHash(i + vec2(1, 0)), f.x), mix(lookHash(i + vec2(0, 1)), lookHash(i + vec2(1, 1)), f.x), f.y);
}`;
// Added to every lit material: the light map of the night falls on what stands below the reach of its light,
// most on what faces up; grass and paths get a large-scale variation so their texture does not repeat.
const LIT_VERTEX_HEAD = `
varying vec3 vLookPos;
#ifdef LOOK_WATER
varying vec3 vWaterClip;
#endif`;
const LIT_VERTEX = `
#ifdef LOOK_WATER
  vWaterClip = gl_Position.xyw;
#endif
#if defined(LOOK_FIGURE) || defined(LOOK_LEAVES)
  vLookPos = lookSpot;
#else
{
  vec4 lookP = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  lookP = instanceMatrix * lookP;
#endif
  vLookPos = (modelMatrix * lookP).xyz;
}
#endif`;
const LIT_FRAGMENT_HEAD = `
varying vec3 vLookPos;
uniform sampler2D uLookMap, uLookGround;
uniform vec4 uLookBox;
uniform vec2 uSiteHalf;
uniform float uLookNight, uLookWet;
uniform vec4 uLookGrass, uLookPatch;   // the grass of the site and what grows in patches on it: a colour and how much of it shows
uniform float uLookRows;   // how deep the rows of a mown crop show
${NOISE}
// where a point of the ground is in the light map and the ground map; outside the site's box both are dark
vec2 lookUV(vec2 p) { return vec2((p.x - uLookBox.x) * uLookBox.z, 1.0 - (p.y - uLookBox.y) * uLookBox.w); }
vec4 lookSample(sampler2D map, vec2 p) {
  vec2 uv = lookUV(p);
  return uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0 ? texture2D(map, uv) : vec4(0.0);
}
${LAMP_GLSL}
${GROUND_GLSL}
uniform vec3 uLookZenith, uLookHorizon;
uniform float uLookTime, uLookHigh;
// What a smooth wet surface with normal n mirrors: the sky, more at a low angle, and the lamps round it (the light map
// about as far off along the reflection as a lamp stands high).
vec3 lookMirror(vec3 n, float lamps) {
  vec3 v = normalize(cameraPosition - vLookPos), r = reflect(-v, n);
  float f = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 sky = mix(uLookHorizon, uLookZenith, smoothstep(0.0, 0.5, r.y)) * f;
  if (uLookHigh > 0.5) sky += lookSample(uLookMap, vLookPos.xz + r.xz / max(r.y, 0.15) * 4.0).rgb * (0.3 + 0.7 * f) * lamps;
  return sky;
}
#ifdef LOOK_WATER
uniform sampler2D uReflection;
uniform bool uReflecting;
varying vec3 vWaterClip;
#endif
#if defined(LOOK_WATER) || defined(LOOK_BANK)
uniform vec4 uLookWater[16];
uniform int uLookWaters;
// how far p lies outside the nearest water (m), below 0 inside it; an ellipse is (x, y, -rx, ry), a rect (x0, y0, x1, y1)
float lookShore(vec2 p) {
  float d = 1e5;
  for (int i = 0; i < 16; i++) {
    if (i >= uLookWaters) break;
    vec4 w = uLookWater[i];
    if (w.z < 0.0) { vec2 r = vec2(-w.z, w.w); d = min(d, (length((p - w.xy) / r) - 1.0) * min(r.x, r.y)); }
    else { vec2 q = abs(p - (w.xy + w.zw) * 0.5) - (w.zw - w.xy) * 0.5; d = min(d, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0)); }
  }
  return d;
}
// the slope of a value noise at p, for ripples
vec2 lookSlope(vec2 p) {
  float h = lookNoise(p);
  return vec2(lookNoise(p + vec2(0.08, 0.0)) - h, lookNoise(p + vec2(0.0, 0.08)) - h) / 0.08;
}
#endif`;
const LIT_SURFACE = `
#ifdef LOOK_GROUND
// the ground map: r the contact shadow of what stands here, g wear (dry grass, then trodden earth), b the audience's
// field, a mud
vec4 lookG = lookSample(uLookGround, vLookPos.xz);
#endif
#ifdef LOOK_GROUND
vec3 lookGN = vec3(0.0, 1.0, 0.0); float lookGroundAO = 1.0, lookRough = 0.92;
#endif
#if defined(LOOK_GRASS) || defined(LOOK_PATH)
{
  // photographed ground: two kinds of grass, trodden dirt, mud and gravel, laid over each other by how high their
  // grains and blades stand, so that one breaks through the other instead of fading into it
  vec2 q = vLookPos.xz;
  float n1 = lookNoise(q * 0.11), n2 = lookNoise(q * 0.47), n3 = lookNoise(q * 0.021 + 7.0), n4 = lookNoise(q * 1.7);
  float wear = clamp(lookG.g * (0.55 + 0.9 * n2) + lookG.b * (0.34 + 0.5 * n1 * n2), 0.0, 1.0), mud = clamp(lookG.a * (0.5 + 0.9 * n2), 0.0, 1.0);
  vec4 c, n; vec3 tint;
#if defined(LOOK_GRASS) && defined(LOOK_PLAIN)
  // two grasses, one turned, so that the tiles do not show; the slopes only from close by, where they do not either
  c = mix(groundColor(0.0, q, 3.4), groundColor(1.0, lookTurn(q), 7.3), 0.5); n = mix(groundNormal(0.0, q, 3.4), vec4(0.5, 0.5, 1.0, 0.5), smoothstep(0.02, 0.06, fwidth(q.x) + fwidth(q.y)));
  c.rgb = mix(c.rgb * vec3(0.42, 0.65, 0.34), dot(c.rgb, vec3(0.3, 0.59, 0.11)) * vec3(0.3, 0.56, 0.22), 0.45) * (0.62 + 0.5 * n1) * mix(vec3(1.0), vec3(1.14, 1.0, 0.8), n3) * (0.8 + 0.25 * n2);
#elif defined(LOOK_GRASS)
  vec4 c0 = groundColor(0.0, q, 3.4), c1 = groundColor(1.0, q, 4.1), n0 = groundNormal(0.0, q, 3.4), n1_ = groundNormal(1.0, q, 4.1);
  float k = smoothstep(0.3, 0.7, n1 * 0.7 + n3 * 0.5 - 0.1 + (n0.a - n1_.a) * 0.4);
  c = mix(c0, c1, k); n = mix(n0, n1_, k);
  float l = dot(c.rgb, vec3(0.3, 0.59, 0.11));
  // damp evening grass, greener and darker than the scans
  // tussocks and bare spots, seen from afar where single blades are finer than a pixel
  float far = dot(groundColor(0.0, q.yx + 3.0, 19.0).rgb, vec3(0.3, 0.59, 0.11)) * 6.0, mid = dot(groundColor(1.0, q + 9.0, 9.0).rgb, vec3(0.3, 0.59, 0.11)) * 6.0;
  c.rgb = mix(c.rgb * vec3(0.42, 0.65, 0.34), l * vec3(0.3, 0.56, 0.22), 0.45) * (0.62 + 0.5 * n1) * mix(vec3(1.0), vec3(1.14, 1.0, 0.8), n3) * clamp(0.35 + 0.4 * far + 0.3 * mid, 0.4, 1.7);
#else
  c = groundColor(4.0, q, 2.6); n = groundNormal(4.0, q, 2.6);
  #define LOOK_GRAVEL
  c.rgb *= mix(vec3(0.5, 0.45, 0.385), vec3(0.34, 0.3, 0.255), smoothstep(0.25, 0.75, n1 * 0.6 + n2 * 0.4));
  c.a = mix(c.a, 0.5, smoothstep(0.55, 0.8, lookNoise(q * 0.31 + 4.0)));   // damp, packed patches catch the lamps
  wear = clamp(lookG.g * (0.35 + 0.95 * n2), 0.0, 1.0) * 0.8;
#endif
#ifndef LOOK_GRAVEL
  {
    // what grows on this site instead of green grass: stubble in rows, heather in patches, fallen leaves
    float light = dot(c.rgb, vec3(0.3, 0.59, 0.11)) * 1.9;
    c.rgb = mix(c.rgb, light * uLookGrass.rgb, uLookGrass.a);
    c.rgb = mix(c.rgb, light * uLookPatch.rgb, uLookPatch.a * smoothstep(0.42, 0.6, 0.5 * lookNoise(q * 0.09 + 3.0) + 0.3 * n2 + 0.2 * n4));
    float row = q.y * 0.9 + 0.25 * lookNoise(q * 0.2);
    c.rgb *= 1.0 - uLookRows * smoothstep(0.15, 0.4, abs(fract(row) - 0.5)) * (1.0 - smoothstep(0.25, 0.7, fwidth(row)));
  }
#endif
#ifdef LOOK_PLAIN
  vec4 d = groundColor(2.0, q, 3.1), dn = vec4(0.5, 0.5, 1.0, 0.5);
#else
  vec4 d = groundColor(2.0, q, 3.1), dn = groundNormal(2.0, q, 3.1);
#endif
  float w = smoothstep(0.34, 0.62, wear + (dn.a - n.a) * 0.45 + (n4 - 0.5) * 0.12);
  c = mix(c, vec4(mix(vec3(dot(d.rgb, vec3(0.3, 0.59, 0.11))), d.rgb, 0.6) * vec3(0.46, 0.43, 0.36), d.a), w); n = mix(n, dn, w);
#ifdef LOOK_PLAIN
  vec4 m = d, mn = dn;
#else
  vec4 m = groundColor(3.0, q, 2.9), mn = groundNormal(3.0, q, 2.9);
#endif
  float mk = smoothstep(0.3, 0.6, mud + (mn.a - n.a) * 0.3);
  c = mix(c, vec4(m.rgb * vec3(0.42, 0.36, 0.29), 0.42), mk); n = mix(n, mn, mk);
  diffuseColor.rgb = c.rgb; lookRough = clamp(c.a, 0.3, 1.0); lookGroundAO = mix(1.0, n.b, 0.7);
  lookGN = normalize(vec3((n.x * 2.0 - 1.0) * 0.9, 1.0, -(n.y * 2.0 - 1.0) * 0.9));
}
#endif
#ifdef LOOK_SKIN
// what a wall, a roof or the paving is made of (skin in ground.js), laid flat on the surface: the scan's light and dark
// in the material's own colour, its slope and its roughness
vec3 lookSkinN = normalize(inverseTransformDirection(normalize(vNormal), viewMatrix)); float lookSkinAO, lookSkinRough;
{
  vec3 n = lookSkinN, t = abs(n.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(n.z, 0.0, -n.x)), b = cross(n, t), k = LOOK_SKIN;
  vec2 q = vec2(dot(vLookPos, t), -dot(vLookPos, b)) / k.y;
  vec4 c = texture(uGroundColor, vec3(q, k.x)), s = texture(uGroundNormal, vec3(q, k.x));
#ifdef LOOK_GROUND
  // over a wide floor patches from elsewhere in the scan, so that its tiles do not show as a grid
  vec3 o = vec3(q + floor(vec2(0.37, 0.71) * 8.0) / 8.0, k.x); float patchy = smoothstep(0.35, 0.65, lookNoise(q * k.y * 0.17 + 5.0));
  c = mix(c, texture(uGroundColor, o), patchy); s = mix(s, texture(uGroundNormal, o), patchy);
#endif
  vec3 mean = pow(textureLod(uGroundColor, vec3(0.5, 0.5, k.x), 10.0).rgb, vec3(2.2)), grain = pow(c.rgb, vec3(2.2)) / max(mean, 0.01);
  float light = dot(grain, vec3(0.3, 0.59, 0.11));
  diffuseColor.rgb *= mix(vec3(light), grain, k.z) * (0.82 + 0.36 * lookNoise(q * k.y * 0.31 + n.xz * 7.0));
  lookSkinN = normalize(n + (t * (s.x * 2.0 - 1.0) + b * (s.y * 2.0 - 1.0)) * 1.1);
  lookSkinAO = mix(1.0, s.b, 0.8); lookSkinRough = clamp(c.a, 0.25, 1.0);
}
#endif
#ifdef LOOK_PANE
// a window, a door or a shop front on a wall (PANES in props.js): which one it is stands in the whole part of its
// coordinate
float lookGlass = 0.0; vec3 lookPaneN = normalize(inverseTransformDirection(normalize(vNormal), viewMatrix));
{
  float id = floor(vUv.x * 0.5 + 0.01); vec2 f = clamp(vec2(vUv.x - 2.0 * id, vUv.y), 0.0, 1.0);
  vec3 t = normalize(vec3(lookPaneN.z, 1e-4, -lookPaneN.x));
  vec2 size = clamp(vec2(fwidth(dot(vLookPos, t)) / max(fwidth(vUv.x), 1e-6), fwidth(vLookPos.y) / max(fwidth(vUv.y), 1e-6)), vec2(0.4), vec2(30.0)), at = f * size;
  float h1 = lookHash(vec2(id, 3.7)), h2 = lookHash(vec2(id, 9.1)), soft = max(fwidth(at.x), fwidth(at.y)) + 0.004;
  bool door = id > 31.5 && id < 47.5, shop = id > 47.5; bool lit = id > 15.5 && !door;
  #define LINE(d, w) (1.0 - smoothstep((w) - soft, (w) + soft, abs(d)))
  float edge = min(min(at.x, size.x - at.x), size.y - at.y), inner = min(edge, at.y);
  vec3 paint = h1 < 0.6 ? vec3(0.74, 0.72, 0.66) : h1 < 0.8 ? vec3(0.06, 0.1, 0.075) : vec3(0.12, 0.1, 0.085), stone = vec3(0.5, 0.47, 0.41);
  float n = max(1.0, floor(size.x / (shop ? 1.35 : 0.62) + 0.5)), across = abs(fract(f.x * n + 0.5) - 0.5) * size.x / n, bar = size.y * (shop ? 0.8 : 0.68);
  float frame = max(1.0 - smoothstep(0.1 - soft, 0.1 + soft, inner), max(LINE(across, shop ? 0.05 : 0.028) * step(0.12, inner), LINE(at.y - bar, 0.03)));
  vec3 inside, wall = paint;
  if (door) {
    // panels in a painted door, with a light over it
    vec3 color = h2 < 0.3 ? vec3(0.04, 0.09, 0.06) : h2 < 0.55 ? vec3(0.04, 0.06, 0.12) : h2 < 0.8 ? vec3(0.16, 0.035, 0.03) : vec3(0.05);
    vec2 p = abs(fract(vec2(f.x * 2.0, at.y / 0.95 + 0.1)) - 0.5);
    float leaf = step(at.y, 2.02), panel = smoothstep(0.36, 0.4, max(p.x, p.y));
    diffuseColor.rgb = mix(color * (0.75 + 0.35 * panel), paint, 1.0 - smoothstep(0.1 - soft, 0.1 + soft, edge)); lookGlass = (1.0 - leaf) * step(0.1, edge);
    inside = vec3(1.0, 0.72, 0.4) * 0.8 * step(0.4, h1); wall = mix(diffuseColor.rgb, vec3(0.012), lookGlass);
  } else {
    lookGlass = 1.0 - frame;
    // curtains at the sides, a lamp somewhere in the room
    float drape = h2 < 0.7 ? smoothstep(0.0, 0.05, 0.16 + 0.12 * h1 - min(f.x, 1.0 - f.x)) : 0.0, fold = 0.75 + 0.25 * sin(at.x * 60.0);
    float room = 0.5 + 0.5 * exp(-3.0 * dot(f - vec2(0.3 + 0.4 * h2, 0.35), f - vec2(0.3 + 0.4 * h2, 0.35)) * 2.0);
    inside = mix(vec3(1.0, 0.62, 0.3), vec3(1.0, 0.82, 0.58), h1) * room * mix(1.0, 0.62 * fold, drape) * (0.55 + 0.6 * h2);
    if (shop) inside = mix(vec3(1.0, 0.86, 0.66), vec3(0.8, 0.9, 1.0), step(0.8, h2)) * (0.75 + 0.5 * smoothstep(0.3, 0.9, f.y)) * (0.55 + 0.45 * lookNoise(at * vec2(3.0, 4.0) + id * 5.0));
    wall = mix(vec3(0.014, 0.016, 0.018) + 0.1 * drape * fold, paint, frame);
  }
  // the pane lies back in the wall: the head and one side cast their shade on it
  wall *= 1.0 - 0.55 * lookGlass * (1.0 - smoothstep(0.1, 0.24, min(size.y - at.y, at.x)));
  if (at.y < 0.08 && !door) wall = stone;   // the sill
  diffuseColor.rgb = wall;
  if (lit || door) totalEmissiveRadiance += inside * lookGlass * uLookNight * (shop ? 1.5 : 1.15);
}
#endif
#ifdef LOOK_PAVING
{
  vec2 q = vLookPos.xz;
  diffuseColor.rgb *= (0.86 + 0.16 * lookNoise(q * 0.07) + 0.06 * lookNoise(q * 0.6));
  // an audience field: worn darker stones
  diffuseColor.rgb *= 1.0 - (0.1 * lookG.b + 0.15 * lookG.g * lookNoise(q * 0.5));
}
#endif
#ifdef LOOK_SNOW
{
  vec2 q = vLookPos.xz;
  float drift = lookNoise(q * 0.13) * 0.75 + lookNoise(q * 0.75) * 0.25;
  float packed = smoothstep(0.35, 0.85, drift + 0.6 * lookG.g);
  vec4 s = texture(uGroundNormal, vec3(q / 3.1, 14.0));
  diffuseColor.rgb = mix(vec3(0.7, 0.78, 0.86) * (0.7 + 0.45 * s.a), diffuseColor.rgb * 0.88, packed);
  lookSkinN = normalize(mix(vec3((s.x * 2.0 - 1.0) * 1.2, 1.0, (1.0 - s.y * 2.0) * 1.2), lookSkinN, packed));
}
#endif
#ifdef LOOK_PITCH
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.052, 0.29, 0.084), 0.65);
  diffuseColor.rgb *= 1.0 + 0.13 * smoothstep(-0.1, 0.1, sin(vLookPos.x * 0.698132));
  diffuseColor.rgb *= clamp(0.3 + 5.0 * dot(groundColor(0.0, vLookPos.xz, 2.3).rgb, vec3(0.3, 0.59, 0.11)), 0.5, 1.5);   // blades
#endif
#ifdef LOOK_SAND
{
  // fine grain, low wind ripples and large paler and darker drifts
  vec2 q = vLookPos.xz;
  float drift = lookNoise(q * 0.045) * 0.6 + lookNoise(q * 0.17) * 0.4;
  float ripple = 0.5 + 0.5 * sin(q.x * 1.7 + q.y * 0.6 + lookNoise(q * 0.12) * 7.0);
  ripple = mix(ripple, 0.5, max(lookG.b, smoothstep(0.15, 0.5, fwidth(q.x * 1.7 + q.y * 0.6) / 6.283)));
  diffuseColor.rgb *= (0.88 + 0.16 * drift) * (0.96 + 0.06 * ripple) * (0.97 + 0.06 * lookNoise(q * 2.3));
  // an audience field: trodden, darker sand, darkest near the barrier
  diffuseColor.rgb *= 1.0 - 0.15 * lookG.b - 0.12 * lookG.g * (0.6 + 0.8 * lookNoise(q * 0.6));
}
#endif
#ifdef LOOK_PROP
{
  // what stands on the site: less colour than fresh paint, weathered in blotches, its sides splashed with dirt near the
  // ground
  vec3 p = vLookPos;
  float side = 1.0 - abs(dot(normalize(vNormal), normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)));
  diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), diffuseColor.rgb, 0.8) * (0.9 + 0.14 * lookNoise(p.xz * 0.9 + p.y * 1.3));
  float dirt = (1.0 - smoothstep(0.05, 0.7, p.y)) * smoothstep(0.5, 0.9, side) * smoothstep(0.3, 0.7, lookNoise(p.xz * 2.5 + p.y * 4.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.11, 0.09, 0.065), 0.55 * dirt);
}
#endif
// wet ground: darker, and on paths and paving puddles in the hollows, which grow with the rain and dry up after it
#ifdef LOOK_GROUND
float lookPuddle = 0.0;
if (uLookWet > 0.0) {
#if defined(LOOK_PATH) || defined(LOOK_PAVING)
  vec2 q = vLookPos.xz;
  float hollow = lookNoise(q * 0.23 + 3.1) * 0.75 + lookNoise(q * 1.1) * 0.25;
  lookPuddle = smoothstep(-0.06, 0.1, hollow - 0.9 + 0.36 * uLookWet) * uLookWet;
  diffuseColor.rgb *= (1.0 - 0.32 * uLookWet) * (1.0 - 0.4 * lookPuddle);
  // A thin film catches the light before the hollows fill. Standing water hides the grain underneath.
  float sheen = 0.32 * uLookWet + 0.58 * lookPuddle;
#ifdef LOOK_PATH
  lookRough = mix(lookRough, 0.18, sheen);
  lookGN = normalize(mix(lookGN, vec3(0.0, 1.0, 0.0), lookPuddle));
#elif defined(LOOK_SKIN)
  lookSkinRough = mix(lookSkinRough, 0.18, sheen);
  lookSkinN = normalize(mix(lookSkinN, vec3(0.0, 1.0, 0.0), lookPuddle));
#endif
#elif defined(LOOK_SAND)
  diffuseColor.rgb *= 1.0 - 0.3 * uLookWet;
#else
  diffuseColor.rgb *= 1.0 - 0.18 * uLookWet;
#endif
}
#endif
#ifdef LOOK_BANK
{
  // the bank slopes down to the water: from the grass into damp earth at the waterline
  float d = lookShore(vLookPos.xz), n = lookNoise(vLookPos.xz * 1.7);
  diffuseColor.rgb = mix(vec3(0.1, 0.085, 0.055) * (0.8 + 0.4 * n), diffuseColor.rgb, smoothstep(0.0, 1.2, d + 0.3 * n));
}
#endif
#ifdef LOOK_WATER
// the water: murkier and lighter in the shallows along its bank, deeper further out; its ripples tilt lookN
vec3 lookN = vec3(0.0, 1.0, 0.0);
{
  vec2 q = vLookPos.xz;
  float shoal = lookNoise(q * 0.19) + 0.35 * lookNoise(q * 0.84);
  float depth = -lookShore(q);
  float deep = smoothstep(0.0, 8.0, depth + 2.4 * (shoal - 0.7));
  vec3 shallows = mix(vec3(0.075, 0.085, 0.055), vec3(0.04, 0.068, 0.055), shoal);
  diffuseColor.rgb = mix(shallows, vec3(0.012, 0.03, 0.034), deep);
  diffuseColor.rgb *= 0.64 + 0.36 * smoothstep(0.0, 0.65, depth);
#ifdef LOOK_SURF
  // Broken crests travel towards dry sand. The backwash thins into patches of foam.
  float breaker = depth + 1.6 * lookNoise(q * vec2(0.08, 0.16)) + 0.45 * shoal + uLookTime * 0.85;
  float crest = fract(breaker / 4.8);
  float froth = lookNoise(q * vec2(1.2, 2.8) + vec2(0.0, uLookTime));
  float foam = (1.0 - smoothstep(0.02, 0.32, abs(crest - 0.32))) * (0.35 + froth);
  foam += 1.0 - smoothstep(0.1, 1.2, depth + shoal - 0.6);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.96, 0.95), clamp(foam, 0.0, 1.0) * (1.0 - deep));
#endif
}
#endif
`;
const LIT_LIGHT = `
#if defined( RE_IndirectDiffuse )
{
  float up = dot(geometryNormal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
  float crowd = lookSample(uDensity, vLookPos.xz).r;
  // nothing floats: the ground darkens under and round what stands on it, a wall towards its foot, and in a crowd
  // little light reaches the legs
#ifdef LOOK_GROUND
  float ao = (1.0 - 0.6 * lookG.r) * exp(-0.5 * crowd) * lookGroundAO;
  reflectedLight.directDiffuse *= 1.0 - 0.35 * lookG.r;
  reflectedLight.directSpecular *= 0.3;   // a low sun does not turn dry ground into a mirror
#elif defined(LOOK_FIGURE)
  float ao = mix(1.0, exp(-0.75 * max(0.0, crowd - 0.35)), 1.0 - smoothstep(0.55, 1.62, vHigh)) * (0.35 + 0.65 * lookSpriteAO);
#elif defined(LOOK_LEAVES)
  float ao = 0.25 + 0.75 * lookSpriteAO;
#else
  float ao = mix(1.0, 0.55 + 0.45 * smoothstep(0.0, 1.2, vLookPos.y), 1.0 - abs(up));
#endif
#ifdef LOOK_SKIN
  ao *= lookSkinAO;
#endif
  irradiance *= ao;
#if defined(LOOK_GRASS) || defined(LOOK_LEAVES)
  irradiance *= 1.0 + uLookNight * vec3(0.45, 0.6, 0.85);   // the moon and the sky over open grass
#endif
#ifdef LOOK_WATER
  reflectedLight.directSpecular *= 0.4;
#endif
  // light thrown back up by the lit ground
#if defined(LOOK_LEAVES)
  reflectedLight.directDiffuse *= 0.12 + 0.88 * smoothstep(0.12, 0.8, lookSpriteAO);   // the sun reaches the outside of a crown
#elif defined(LOOK_FIGURE)
  reflectedLight.directDiffuse *= 0.4 + 0.6 * lookSpriteAO;
#endif
  vec4 pool = lookSample(uLookMap, vLookPos.xz);
#ifdef LOOK_PLAIN
  // what all lamps together give on the ground, shadows and all, and the shows, from the maps instead of one by one
  irradiance += (lookSample(uVis, vLookPos.xz).r * vec3(1.66, 0.94, 0.4) * uLookNight + pool.rgb) * (0.7 + 0.3 * up) * exp(-max(vLookPos.y, 0.0) * 0.08) * ao;
#else
  irradiance += pool.rgb * vec3(1.0, 0.86, 0.66) * (0.55 - 0.45 * up) * exp(-max(vLookPos.y, 0.0) * 0.3) * ao * 0.5;
  vec2 seen = lookSample(uVis, vLookPos.xz).rg;
#ifdef LOOK_GROUND
  float vis = seen.g > 0.0005 ? clamp(seen.r / seen.g, 0.0, 1.0) : 1.0;
#else
  float vis = seen.g > 0.0005 ? mix(1.0, clamp(seen.r / seen.g, 0.0, 1.0), 0.55 * (1.0 - smoothstep(0.5, 3.0, vLookPos.y))) : 1.0;
#endif
  IncidentLight lamp; lamp.visible = true;
  if (uLookNight > 0.005) {
    for (int k = 0; k < 8; k++) {
      vec4 at; vec3 power;
      if (!lampAt(vLookPos.xz, k, at, power)) break;
      vec3 to = at.xyz - vLookPos; float d2 = dot(to, to), e = lampFade(d2, at.w);
      if (e <= 0.0) continue;
      lamp.direction = normalize((viewMatrix * vec4(to, 0.0)).xyz);
      lamp.color = power * e * vis * ao * uLookNight;
      RE_Direct(lamp, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
#if defined(LOOK_LEAVES) || defined(LOOK_FIGURE)
      reflectedLight.directDiffuse += lamp.color * material.diffuseColor * 0.07;   // light through leaves and round shoulders
#endif
    }
  }
  for (int i = 0; i < uShowCount; i++) {
    vec3 to = texelFetch(uShows, ivec2(i, 0), 0).xyz - vLookPos; float d2 = dot(to, to); vec3 l = to * inversesqrt(d2);
    vec4 aim = texelFetch(uShows, ivec2(i, 1), 0); float cone = smoothstep(aim.w, aim.w + 0.3, -dot(l, aim.xyz));
    if (cone <= 0.0) continue;
    lamp.direction = normalize((viewMatrix * vec4(l, 0.0)).xyz);
    lamp.color = texelFetch(uShows, ivec2(i, 2), 0).rgb * cone / (d2 * 0.16 + 26.0) * ao;
    RE_Direct(lamp, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
#if defined(LOOK_FIGURE)
    reflectedLight.directDiffuse += lamp.color * material.diffuseColor * 0.06;
#endif
  }
#endif
}
#endif`;

// Water ripples, in two sizes and a fine third at high quality, drifting with time.
const LIT_NORMAL = `
#ifdef LOOK_WATER
{
  vec2 q = vLookPos.xz, s = lookSlope(q * 0.45 + uLookTime * vec2(0.09, 0.05)) * 0.06;
  if (uLookHigh > 0.5) s += lookSlope(q * 1.7 - uLookTime * vec2(0.07, 0.15)) * 0.035 + lookSlope(q * 4.3 + uLookTime * vec2(0.25, -0.12)) * 0.012;
  s += vec2(0.01, 0.027) * sin(q.y * 2.6 + q.x * 0.6 + 6.0 * lookNoise(q * 0.43) + uLookTime * 1.5);
  s *= 1.0 + uLookWet;
  lookN = normalize(vec3(-s.x, 1.0, -s.y));
  normal = normalize((viewMatrix * vec4(lookN, 0.0)).xyz);
}
#elif defined(LOOK_GRASS) || defined(LOOK_PATH)
  normal = normalize((viewMatrix * vec4(lookGN, 0.0)).xyz);
#elif defined(LOOK_SKIN)
  normal = normalize((viewMatrix * vec4(lookSkinN, 0.0)).xyz);
#endif`;
// What the water mirrors: the sky, the nearby structures and at night the lamps round it.
const LIT_OUT = `
#ifdef LOOK_WATER
{
  vec3 v = normalize(cameraPosition - vLookPos);
  float f = 0.02 + 0.98 * pow(1.0 - max(dot(lookN, v), 0.0), 5.0);
  // Reflect a broader band of sky on wave faces, even from the overhead camera.
  float sky = smoothstep(-0.11, 0.14, dot(lookN.xz, v.xz));
  outgoingLight = outgoingLight * (1.0 - f) + lookMirror(lookN, 0.95)
    + mix(uLookZenith, uLookHorizon, sky) * (0.025 + 0.095 * sky * sky);
  if (uReflecting) {
    vec2 uv = vWaterClip.xy / vWaterClip.z * vec2(0.5, -0.5) + 0.5;
    vec3 slope = mat3(viewMatrix) * vec3(lookN.x, 0.0, lookN.z);
    // Close up the waves break up the image into short streaks. Scale that distortion down with distance.
    float ripple = min(1.0, 38.0 / vWaterClip.z);
    uv += vec2(slope.x, slope.z - slope.y) * vec2(0.055, 0.235) * ripple;
    vec4 reflected = texture2D(uReflection, uv);
    vec2 edge = min(uv, 1.0 - uv);
    float amount = (0.6 - 0.5 * v.y + 0.25 * f) * smoothstep(0.0, 0.02, min(edge.x, edge.y));
    // The clear texels are transparent black, so filtering already weights the reflected colour by coverage.
    outgoingLight = outgoingLight * (1.0 - amount * reflected.a) + amount * reflected.rgb * vec3(0.36, 0.48, 0.58) * (0.7 + 0.5 * sky);
  }
}
#endif
#ifdef LOOK_PANE
{
  vec3 v = normalize(cameraPosition - vLookPos), r = reflect(-v, lookPaneN);
  vec3 sky = mix(uLookHorizon, uLookZenith, smoothstep(0.0, 0.5, r.y)) * mix(0.25, 1.0, smoothstep(-0.25, 0.1, r.y));
  outgoingLight += lookGlass * sky * (0.07 + 0.9 * pow(1.0 - max(dot(lookPaneN, v), 0.0), 5.0));
}
#endif
#if defined(LOOK_PATH) || defined(LOOK_PAVING)
// a wet path has a sheen, a puddle mirrors the sky and the lamps
if (uLookWet > 0.0) outgoingLight += lookMirror(vec3(0.0, 1.0, 0.0), 1.2) * (lookPuddle + 0.12 * uLookWet);
#endif
// the land round the site is darker, most at night, so the site stands out from it
{
  vec2 outside = abs(vLookPos.xz - uSiteHalf) - uSiteHalf;
  outgoingLight *= 1.0 - (0.18 + 0.38 * uLookNight) * smoothstep(0.0, 32.0, max(outside.x, outside.y));
}`;
const SKY_VERTEX = `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
// The horizon is the colour of the haze, so the ground fades into the sky without a line.
const SKY_FRAGMENT = `
uniform vec3 uZenith, uHorizon, uSunDir, uSunColor, uMoonDir;
uniform float uSunDisc, uSunGlow, uMoon, uStars, uTime;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(smoothstep(-0.02, 0.75, h), 0.7));
  float s = max(dot(d, uSunDir), 0.0);
  // a warm band along the horizon on the sun's side, the haze round the sun and the sun itself
  col += uSunColor * uSunGlow * (pow(s, 6.0) * 0.45 * (1.0 - smoothstep(0.0, 0.5, h)) + pow(s, 48.0) * 0.6) * smoothstep(-0.04, 0.03, h);
  col += uSunColor * uSunDisc * smoothstep(0.9993, 0.9996, s) * 10.0;
  float m = max(dot(d, uMoonDir), 0.0);
  col += vec3(0.75, 0.8, 0.95) * uMoon * (smoothstep(0.9995, 0.99965, m) * 3.0 + pow(m, 600.0) * 0.12);
  if (uStars > 0.0) {
    vec3 p = d * 260.0, c = floor(p);
    float k = fract(sin(dot(c, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    if (k > 0.993) {
      float twinkle = 0.7 + 0.3 * sin(uTime * (1.0 + k * 3.0) + k * 90.0);
      col += vec3(0.9, 0.93, 1.0) * smoothstep(0.32, 0.0, length(fract(p) - 0.5)) * uStars * twinkle * smoothstep(0.04, 0.3, h) * (k - 0.993) * 300.0;
    }
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// A pool of light seen from above, drawn into the light map: its light adds up, its reach is the highest there.
// Bright in the middle and soft towards the edge, as a lamp's light falls off on the ground.
const POOL_VERTEX = `
attribute float aReach;
varying vec2 vP;
varying vec3 vColor;
varying float vReach;
void main() {
  vP = uv * 2.0 - 1.0;
  vColor = instanceColor;
  vReach = aReach;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;
const POOL_FRAGMENT = `
uniform float uPool;
varying vec2 vP;
varying vec3 vColor;
varying float vReach;
void main() {
  float d2 = dot(vP, vP), f = max(0.0, 1.0 - d2);
  f = f * f * (0.3 + 0.45 * exp(-d2 * 5.0));
  gl_FragColor = vec4(vColor * f * uPool, vReach * step(0.02, f));
}`;
// low quality: the lights of the shows on the ground, once for the light map
const SHOW_VERTEX = `
varying vec2 vP;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vP = world.xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
const SHOW_FRAGMENT = `
uniform highp sampler2D uShows;
uniform int uShowCount;
varying vec2 vP;
void main() {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < uShowCount; i++) {
    vec3 to = texelFetch(uShows, ivec2(i, 0), 0).xyz - vec3(vP.x, 0.9, vP.y); float d2 = dot(to, to); vec3 l = to * inversesqrt(d2);
    vec4 aim = texelFetch(uShows, ivec2(i, 1), 0);
    sum += texelFetch(uShows, ivec2(i, 2), 0).rgb * smoothstep(aim.w, aim.w + 0.3, -dot(l, aim.xyz)) / (d2 * 0.16 + 26.0) * (0.35 + 0.65 * max(l.y, 0.0));
  }
  gl_FragColor = vec4(sum, 0.0);
}`;
// What lies on the ground, drawn into the ground map: a soft rectangle or ellipse, solid inside and fading out over
// its margin (aShape: the margin as a part of its half size along and across, 1 when round, and its mud). The map keeps
// the most of each channel.
const MARK_VERTEX = `
attribute vec4 aShape;
varying vec2 vP;
varying vec3 vColor;
varying vec4 vShape;
void main() {
  vP = uv * 2.0 - 1.0;
  vColor = instanceColor; vShape = aShape;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;
const MARK_FRAGMENT = `
varying vec2 vP;
varying vec3 vColor;
varying vec4 vShape;
void main() {
  vec2 a = abs(vP);
  float f = vShape.z > 0.5 ? 1.0 - smoothstep(1.0 - vShape.x, 1.0, length(vP))
    : (1.0 - smoothstep(1.0 - vShape.x, 1.0, a.x)) * (1.0 - smoothstep(1.0 - vShape.y, 1.0, a.y));
  gl_FragColor = vec4(vColor, vShape.w) * f * f;
}`;
// A beam: an open cone from the light (apex) outwards, brightest along its axis and near the light,
// fading out towards its rim, its end and where it reaches the ground.
const BEAM_VERTEX = `
varying float vAlong;
varying vec3 vNormal, vView, vBeamPos;
varying vec3 vColor;
void main() {
  vAlong = -position.y;
  vColor = instanceColor;
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vBeamPos = world.xyz;
  vec4 mv = viewMatrix * world;
  // the cone is stretched along its axis: its normals take the inverse of that stretch
  mat3 m = mat3(instanceMatrix);
  vNormal = normalize(normalMatrix * m * (normal / vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2]))));
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const BEAM_FRAGMENT = `
${NOISE}
uniform float uLookTime;
varying float vAlong;
varying vec3 vNormal, vView, vBeamPos;
varying vec3 vColor;
void main() {
  float edge = abs(dot(normalize(vNormal), normalize(vView)));
  edge = smoothstep(0.05, 1.0, edge);
  float fade = pow(clamp(1.0 - vAlong, 0.0, 1.0), 1.45) * smoothstep(0.0, 0.06, vAlong) * smoothstep(0.0, 3.0, vBeamPos.y);
  // The lights sweep through the same drifting haze. Keep it above head height.
  vec2 p = vBeamPos.xz + vBeamPos.y * vec2(0.37, 0.52) - uLookTime * vec2(0.53, 0.21);
  float haze = 0.55 + lookNoise(p * 0.44) + 0.34 * lookNoise(p * 1.2 + uLookTime * 0.13);
  gl_FragColor = vec4(vColor * edge * edge * fade * haze, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
// A glowing bulb: a quad that always faces the camera.
const HALO_VERTEX = `
varying vec2 vP;
varying vec3 vColor;
void main() {
  vP = position.xy * 4.8;
  vColor = instanceColor;
  vec4 c = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
  c.xy += position.xy * length(instanceMatrix[0].xyz) * 2.4;
  gl_Position = projectionMatrix * c;
}`;
const HALO_FRAGMENT = `
varying vec2 vP;
varying vec3 vColor;
void main() {
  float r2 = dot(vP, vP);
  gl_FragColor = vec4(vColor * (exp(-r2 * 1.1) * 0.12 + exp(-r2 * 7.0) * 0.5 + exp(-r2 * 60.0) * 2.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
// On the way out to the screen, in the output pass (a pass of its own would cost a full-screen copy): the vignette
// darkens the corners, and the grade tints the picture after tone mapping. Always a little less colour, as in a
// photograph. The three weights control the golden hour, cool shadows with warm light at night, and overcast daylight.
const GRADE = `
{
  vec3 c = gl_FragColor.rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722)), light = smoothstep(0.03, 0.35, l);
  // the night: neutral, faintly cool shadows and warm light; a little grain, as on film
  c = mix(vec3(l), c, 0.98);
  c *= mix(vec3(1.0), vec3(1.06, 1.0, 0.86), uGrade.x * (0.4 + 0.6 * light));
  c *= mix(vec3(1.0), mix(vec3(0.88, 0.98, 1.12), vec3(1.04, 1.0, 0.94), light), uGrade.y);
  c *= mix(vec3(1.0), vec3(0.86, 0.96, 1.08), uGrade.z);
  float grain = fract(sin(dot(gl_FragCoord.xy + uGrain * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  c += c * grain * 0.045 + grain * 0.001;
  gl_FragColor.rgb = max(c, 0.0);
}
// color space`;
// Project pixels back onto the ground. Only soften the foreground and distance beyond the fence.
// The overhead camera keeps the whole map sharp. Offsets are measured in CSS pixels.
const FOCUS = `
gl_FragColor = texture2D( tDiffuse, vUv );
{
  vec2 d = vUv - 0.5;
  float edge = smoothstep(0.27, 0.5, abs(d.y));
  if (edge > 0.0 && uPixel.x > 0.0) {
    vec3 p = uGround * vec3(2.0 * d, 1.0);
    vec2 outside = abs(p.xy / max(p.z, 0.00001) - uSiteHalf) - uSiteHalf;
    float blur = edge * smoothstep(3.0, 26.0, max(outside.x, outside.y));
    if (blur > 0.0) {
      vec2 s = uPixel * (1.5 * blur);
      vec3 soft = texture2D(tDiffuse, vUv + s).rgb + texture2D(tDiffuse, vUv - s).rgb
                + texture2D(tDiffuse, vUv + vec2(s.x, -s.y)).rgb + texture2D(tDiffuse, vUv + vec2(-s.x, s.y)).rgb;
      gl_FragColor.rgb = mix(gl_FragColor.rgb, 0.25 * soft, 0.78 * blur);
    }
  }
  gl_FragColor.rgb *= 1.0 - 0.4 * smoothstep(0.2, 0.75, dot(d, d) * 2.0);
}`;
function graded(output, siteHalf) {
  output.uniforms.uSiteHalf = siteHalf;
  output.uniforms.uGround = { value: new THREE.Matrix3() };
  output.uniforms.uPixel = { value: new THREE.Vector2() };
  output.uniforms.uGrade = { value: new THREE.Vector3() };
  output.uniforms.uGrain = { value: 0 };
  output.material.fragmentShader = output.material.fragmentShader
    .replace("uniform sampler2D tDiffuse;", "uniform sampler2D tDiffuse;\nuniform vec3 uGrade; uniform vec2 uSiteHalf, uPixel;\nuniform float uGrain;\nuniform mat3 uGround;")
    .replace("gl_FragColor = texture2D( tDiffuse, vUv );", FOCUS)
    .replace("// color space", GRADE);
  return output;
}

const additive = (vertexShader, fragmentShader, extra) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, ...extra });
function instanced(geometry, material, n) {
  const mesh = new THREE.InstancedMesh(geometry, material, n);
  mesh.setColorAt(0, new THREE.Color());
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false; mesh.count = 0;
  return mesh;
}

export function createLook(renderer, scene, camera, quality = "high") {
  let W = 1, D = 1, E = 1, cx = 0, cz = 0;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.info.autoReset = false;

  // ---------- sky, sun, moon and haze ----------
  scene.background = null;
  // haze: clear over what the camera looks at, thickening beyond it into the colour of the horizon (see update)
  scene.fog = new THREE.Fog(0xffffff, 300, 1500);
  const skyUniforms = {
    uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSunColor: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3() }, uMoonDir: { value: MOON }, uSunDisc: { value: 0 }, uSunGlow: { value: 0 },
    uMoon: { value: 0 }, uStars: { value: 0 }, uTime: { value: 0 },
  };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({ uniforms: skyUniforms, vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT, side: THREE.BackSide, depthWrite: false, fog: false }));
  sky.frustumCulled = false; sky.renderOrder = -1000;
  const hemi = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  scene.add(sky, hemi, sun, sun.target);

  // ---------- the light map: pools of light seen from above, which lit materials read at night ----------
  const lightScene = new THREE.Scene(), lightCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 100);
  lightCam.up.set(0, 0, -1);
  const poolGeometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), reaches = new THREE.InstancedBufferAttribute(new Float32Array(4096), 1);
  reaches.setUsage(THREE.DynamicDrawUsage); poolGeometry.setAttribute("aReach", reaches);
  const pools = instanced(poolGeometry, new THREE.ShaderMaterial({ uniforms: { uPool: { value: 1 } }, vertexShader: POOL_VERTEX, fragmentShader: POOL_FRAGMENT, transparent: true, depthWrite: false, depthTest: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquationAlpha: THREE.MaxEquation }), 4096);
  lightScene.add(pools);
  let lightMap = null;
  // the ground map, drawn when what stands on the site changed (setGround)
  const groundScene = new THREE.Scene(), markGeometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), markMaterial = new THREE.ShaderMaterial({ vertexShader: MARK_VERTEX, fragmentShader: MARK_FRAGMENT, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendEquationAlpha: THREE.MaxEquation });
  let groundMap = null, marks = [], groundDrawn = false;
  const litUniforms = { uSiteHalf: { value: new THREE.Vector2() }, uLookMap: { value: null }, uLookGround: { value: null }, uLookBox: { value: new THREE.Vector4() }, uLookNight: { value: 0 },
    uLookZenith: skyUniforms.uZenith, uLookHorizon: skyUniforms.uHorizon, uLookTime: { value: 0 }, uLookHigh: { value: 1 },
    uLookWater: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) }, uLookWaters: { value: 0 }, uLookWet: { value: 0 }, uLookGrass: { value: new THREE.Vector4() }, uLookPatch: { value: new THREE.Vector4() }, uLookRows: { value: 0 } };

  const reflection = createReflection(renderer, scene, sun, hemi, litUniforms);
  const lamps = createLamps(renderer, litUniforms);
  const showLight = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: { uShows: litUniforms.uShows, uShowCount: litUniforms.uShowCount }, vertexShader: SHOW_VERTEX, fragmentShader: SHOW_FRAGMENT,
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }));
  lightScene.add(showLight);
  const { uGroundColor, uGroundNormal } = groundTextures();
  Object.assign(litUniforms, { uGroundColor, uGroundNormal });
  let shadowsDue = false, densityMap = null, density = null;
  const lights = [], stages = [], glows = [];
  const beamMaterial = additive(BEAM_VERTEX, BEAM_FRAGMENT, { side: THREE.DoubleSide, uniforms: { uLookTime: litUniforms.uLookTime } });
  const beams = instanced(new THREE.ConeGeometry(1, 1, 24, 1, true).translate(0, -0.5, 0), beamMaterial, 256);
  const halos = instanced(new THREE.PlaneGeometry(1, 1), additive(HALO_VERTEX, HALO_FRAGMENT), 4096);
  beams.renderOrder = halos.renderOrder = 10;
  scene.add(beams, halos);

  // ---------- materials ----------
  const adopted = new WeakSet(), patched = new Set();
  function patch(material, kind) {
    if (adopted.has(material)) return;
    adopted.add(material);
    const before = material.onBeforeCompile, key = material.customProgramCacheKey() + "|look" + (kind || "");
    patched.add(material); material.addEventListener("dispose", () => patched.delete(material));
    material.onBeforeCompile = (sh, r) => {
      before.call(material, sh, r);
      needsScan(material, kind);
      Object.assign(sh.uniforms, litUniforms);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\n" + LIT_VERTEX_HEAD)
        .replace("#include <project_vertex>", "#include <project_vertex>" + LIT_VERTEX);
      if (kind === "wind") {
        sh.vertexShader = "uniform float uLookTime, uLookWet;\n" + sh.vertexShader.replace("#include <project_vertex>", `
          #ifdef USE_INSTANCING
          // A breeze across nearby crowns. Trunks stay rooted.
          float breeze = 1.0 - smoothstep(60.0, 130.0, distance(cameraPosition, instanceMatrix[3].xyz));
          if (breeze > 0.0) {
            float gust = sin(dot(instanceMatrix[3].xz, vec2(0.23, 0.12)) - uLookTime * 1.7);
            float h = transformed.y * instanceMatrix[1].y;
            float bend = h * smoothstep(0.5, 6.0, h) * (0.012 + 0.018 * uLookWet);
            transformed.xz += vec2(instanceMatrix[0].x, instanceMatrix[2].x)
              * (breeze * bend * gust / dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz));
          }
          #endif
          #include <project_vertex>`);
      }
      const plain = Q.plain ? "#define LOOK_PLAIN\n" : "";
      const defines = (kind ? (KINDS[kind] || [kind]).map(k => `#define LOOK_${k.toUpperCase()}\n`).join("") : "#define LOOK_PROP\n");
      sh.vertexShader = defines + sh.vertexShader;
      sh.fragmentShader = plain + (kind ? (KINDS[kind] || [kind]).map(k => `#define LOOK_${k.toUpperCase()}\n`).join("") : "#define LOOK_PROP\n") + (GROUND.includes(kind) ? "#define LOOK_GROUND\n" : "") + sh.fragmentShader.replace("#include <common>", "#include <common>\n" + LIT_FRAGMENT_HEAD)
        .replace("#include <color_fragment>", "#include <color_fragment>" + LIT_SURFACE)
        .replace("#include <lights_fragment_end>", LIT_LIGHT + "\n#include <lights_fragment_end>")
        .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>" + LIT_NORMAL)
        .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\n#if defined(LOOK_GRASS) || defined(LOOK_PATH)\nroughnessFactor = lookRough;\n#elif defined(LOOK_SKIN)\nroughnessFactor = lookSkinRough;\n#elif defined(LOOK_PROP)\nroughnessFactor = 0.62 + 0.25 * lookNoise(vLookPos.xz * 1.3 + vLookPos.y);\n#elif defined(LOOK_WATER)\nroughnessFactor = 0.12;\n#endif")
        .replace("#include <opaque_fragment>", LIT_OUT + "\n#include <opaque_fragment>");
    };
    material.customProgramCacheKey = () => Q.plain ? key + "|plain" : key;
    material.needsUpdate = true;
  }
  function adopt(root) {
    root.traverse(o => {
      if (!o.isMesh || o === sky) return;
      for (const m of [o.material].flat()) if (m.isMeshLambertMaterial || m.isMeshStandardMaterial || m.isMeshPhongMaterial) patch(m, m.userData.kind);
    });
  }
  // grass takes its colour from the shader; a meadow is the same grass a little lighter; paths, the fields of the
  // stages (setGround)
  function surface(material, kind) {
    if (kind === "grass" || kind === "meadow" || kind === "bank") material.color.setScalar(kind === "grass" ? 1 : 1.12);
    patch(material, kind === "meadow" ? "grass" : kind);
  }

  // ---------- the site and its lights of the night ----------
  function setSite(width, depth, { grass, patch, rows = 0, leaves } = {}) {
    for (const [uniform, own] of [[litUniforms.uLookGrass, grass], [litUniforms.uLookPatch, patch]]) {
      const c = new THREE.Color(own ? own[0] : 0);
      uniform.value.set(c.r, c.g, c.b, own ? own[1] : 0);
    }
    litUniforms.uLookRows.value = rows; setLeaves(leaves);
    // The light and ground maps extend past the fence to cover the entrance roads and crew yards.
    const padX = 45, padZ = 35;
    W = width + 2 * padX; D = depth + 2 * padZ; E = Math.max(W, D);
    cx = width / 2; cz = depth / 2;
    litUniforms.uSiteHalf.value.set(cx, cz);
    Object.assign(lightCam, { left: -W / 2, right: W / 2, top: D / 2, bottom: -D / 2 });
    showLight.position.set(cx, 0, cz); showLight.scale.set(W, 1, D);
    lightCam.position.set(cx, 50, cz); lightCam.lookAt(cx, 0, cz); lightCam.updateProjectionMatrix();
    litUniforms.uLookBox.value.set(-padX, -padZ, 1 / W, 1 / D);
    lights.length = 0; stages.length = 0; walls = []; marks = [];
    makeLightMap(); shadowKey = ""; mapLit = true; lightsGen++; lightsKey = "";
  }
  function setLights(list) {
    lights.length = 0; shadowKey = ""; lightsGen++; lightsKey = "";
    for (const { x, y = 0, z, color = 0xffd29e, radius = 6, strength = 1, halo = 0, reach = 5, px = x, pz = z, across = radius, ax = 1, az = 0 } of list) lights.push({ x, y, z, color: new THREE.Color(color), radius, strength, halo, reach, px, pz, across, ax, az });
    lamps.setLamps(lights, cx - W / 2, cz - D / 2, W, D); shadowsDue = true;
  }
  function addStage({ x, z, facing, width, depth, height, color, field, houseLight = false }) {
    const [fx, fz] = facing, sx = -fz, sz = fx, c = new THREE.Color(color);
    const front = { x: x + fx * depth / 2, z: z + fz * depth / 2 };
    const fieldMid = { x: (field.x0 + field.x1) / 2, z: (field.z0 + field.z1) / 2 };
    const across = Math.abs(sx) * (field.x1 - field.x0) + Math.abs(sz) * (field.z1 - field.z0);
    const deep = Math.abs(fx) * (field.x1 - field.x0) + Math.abs(fz) * (field.z1 - field.z0);
    const white = new THREE.Color(0xfff1dc), other = c.clone().offsetHSL(0.45, 0, 0);
    // what falls on the crowd keeps the show's colour but softened towards white
    const wash = c.clone().lerp(white, 0.55);
    const stage = { on: 0, shown: 0, houseLight, x, z, fx, fz, sx, sz, width, depth, height, front, fieldMid, across, deep, colors: [c, white, other, c], wash, crowd: [crowdTint(c), crowdTint(other)] };
    stages.push(stage);
    return stage;
  }
  let walls = [];
  function setScreens(list) { walls = list.map(s => ({ on: 0, shown: 0, ...s, wash: new THREE.Color(s.color).lerp(new THREE.Color(0xe4e9ff), 0.6) })); return walls; }
  function setGround(list) { marks = list; groundDrawn = false; }
  function setWater(list) {
    reflection.setWater(list);
    const u = litUniforms.uLookWater.value;
    list.slice(0, 16).forEach((w, i) => w.kind === "rect" ? u[i].set(w.x0, w.y0, w.x1, w.y1) : u[i].set(w.x, w.y, -w.rx, w.ry));
    litUniforms.uLookWaters.value = Math.min(16, list.length);
  }
  function addGlow(material, strength = 1, day = null) {
    glows.push({ material, color: material.color.clone(), strength, day });
  }

  // ---------- time of day ----------
  let t = 0, night = 0, time = 0, wet = 0;
  const c1 = new THREE.Color(), sunDir = new THREE.Vector3(), lightDir = new THREE.Vector3(), RAIN = new THREE.Color(0x56606c);
  function setTime(value, rain = 0, damp = rain, hour = 12.5) {
    t = Math.min(1, Math.max(0, value)); wet = rain; litUniforms.uLookWet.value = damp;
    let i = 0;
    while (i < KEYS.length - 2 && t > KEYS[i + 1][0]) i++;
    const a = KEYS[i], b = KEYS[i + 1], k = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0])));
    const mix = (n, into) => into.set(a[n]).lerp(c1.set(b[n]), k);
    const num = n => a[n] + (b[n] - a[n]) * k;
    mix(1, skyUniforms.uZenith.value); mix(2, skyUniforms.uHorizon.value); mix(3, skyUniforms.uSunColor.value);
    if (wet) { skyUniforms.uHorizon.value.lerp(RAIN, 0.6 * wet); skyUniforms.uZenith.value.lerp(RAIN, 0.5 * wet); }
    scene.fog.color.copy(skyUniforms.uHorizon.value);
    skyUniforms.uSunGlow.value = num(5) * (1 - wet);
    mix(6, hemi.color); mix(7, hemi.groundColor); hemi.intensity = num(8);
    renderer.toneMappingExposure = num(9);
    const el = piecewise(ELEVATION, t), az = Math.min(3.45, Math.PI / 2 + (hour - 12.5) * 0.24);
    sunDir.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
    skyUniforms.uSunDir.value.copy(sunDir);
    skyUniforms.uSunDisc.value = smooth(-0.02, 0.01, el) * (1 - wet);
    night = smooth(0.2, 0.42, t); litUniforms.uLookNight.value = night;
    skyUniforms.uStars.value = smooth(0.36, 0.5, t) * (1 - wet);
    skyUniforms.uMoon.value = smooth(0.33, 0.45, t) * (1 - wet);
    // the sun lights the scene until it sets, then the moon, a little later, at high quality with a soft shadow of
    // what stands still
    const daylight = num(4);
    if (daylight > 0) { sun.color.copy(skyUniforms.uSunColor.value); sun.intensity = daylight * (1 - 0.55 * wet); lightDir.copy(sunDir); lightDir.y = Math.max(lightDir.y, 0.05); }
    else { sun.color.copy(MOON_COLOR); sun.intensity = 0.34 * smooth(0.29, 0.42, t) * (1 - 0.5 * wet); lightDir.copy(MOON); }
    look.staticShadow = daylight <= 0;
    // Keep sun.castShadow enabled so switching quality at night does not recompile every shader program.
    sun.castShadow = true; sun.shadow.intensity = look.staticShadow ? (Q.post ? 0.65 : 0) : 0.85;
    for (const g of glows) {
      if (g.day) g.material.color.copy(g.color).multiplyScalar(g.strength).lerp(g.day, 1 - night);
      else g.material.color.copy(g.color).multiplyScalar(0.4 + night * (g.strength * 1.6 - 0.4));
    }
  }

  // ---------- quality ----------
  let Q, air = null, composer = null, bloom = null, renderPass = null, output = null;
  const size = new THREE.Vector2(), shown = { w: 0, h: 0, ratio: 0 };
  // the light map and the ground map over the site's box, each at its resolution on the longer side
  function makeLightMap() {
    lightMap?.dispose(); groundMap?.dispose();
    const target = (res, type) => new THREE.WebGLRenderTarget(W >= D ? res : Math.max(1, Math.round(res * W / D)), D >= W ? res : Math.max(1, Math.round(res * D / W)), { type, depthBuffer: false });
    lightMap = target(Q.lightMap, THREE.HalfFloatType); groundMap = target(Q.ground, THREE.UnsignedByteType);
    densityMap?.dispose(); densityMap = target(1024, THREE.HalfFloatType); litUniforms.uDensity.value = densityMap.texture;
    if (density) density.userData.due = true;
    litUniforms.uLookMap.value = lightMap.texture; litUniforms.uLookGround.value = groundMap.texture; 
    groundDrawn = false;
  }
  function drawGround() {
    groundDrawn = true;
    groundScene.clear();
    const mesh = new THREE.InstancedMesh(markGeometry, markMaterial, Math.max(1, marks.length));
    if (!(markGeometry.attributes.aShape?.count >= marks.length)) markGeometry.setAttribute("aShape", new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, marks.length) * 4), 4));
    const sh = markGeometry.attributes.aShape;
    marks.forEach(([x, z, ux, uz, hu, hv, m, contact, wear, field, round, mud = 0], i) => {
      const a = hu + m, b = hv + m;
      mesh.setMatrixAt(i, m4.set(ux * a, 0, -uz * b, x, 0, 1, 0, 0, uz * a, 0, ux * b, z, 0, 0, 0, 1));
      mesh.setColorAt(i, col.setRGB(contact, wear, field));
      sh.setXYZW(i, m / a, m / b, round, mud);
    });
    mesh.count = marks.length; sh.needsUpdate = true; mesh.frustumCulled = false;
    groundScene.add(mesh);
    const clear = renderer.getClearColor(col).getHex(), alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(groundMap); renderer.setClearColor(0x000000, 0); renderer.clear();
    renderer.render(groundScene, lightCam);
    renderer.setRenderTarget(null); renderer.setClearColor(clear, alpha);
    mesh.dispose();
  }
  function setQuality(q) {
    if (!!Q?.plain !== !!QUALITY[q].plain) for (const m of patched) m.needsUpdate = true;   // other shaders
    quality = q; Q = QUALITY[q]; litUniforms.uLookHigh.value = Q.post ? 1 : 0;
    litUniforms.uReflecting.value = false;
    sun.shadow.mapSize.set(Q.shadow, Q.shadow); sun.shadow.map?.dispose(); sun.shadow.map = null;
    makeLightMap();
    if (Q.post) makeComposer();
    shadowKey = ""; mapLit = true; lightsGen++; lightsKey = "";
  }
  function makeComposer() {
    if (!composer) {
      renderer.getSize(size);
      // The stencil is only read while the scene is drawn. Resolving it as well makes Chrome on Windows copy it through
      // the processor: over 20 ms per frame.
      const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, stencilBuffer: true, resolveStencilBuffer: false, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedInt248Type, undefined, undefined, undefined, undefined, undefined, undefined, THREE.DepthStencilFormat) });
      composer = new EffectComposer(renderer, target);
      bloom = new UnrealBloomPass(new THREE.Vector2(Math.max(1, size.x >> 1), Math.max(1, size.y >> 1)), 0.5, 0.55, 1.0);
      composer.addPass(renderPass = new RenderPass(scene, camera)); composer.addPass(air = new AirPass(litUniforms)); composer.addPass(bloom); composer.addPass(output = graded(new OutputPass(), litUniforms.uSiteHalf));
      shown.w = 0;
    }
  }

  // What three.js draws a shadow with, on a mesh and on copies of one: only here to make its shaders in time (compile).
  const casters = new THREE.Group(), casting = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.BackSide });
  casters.add(new THREE.Mesh(markGeometry, casting), new THREE.InstancedMesh(markGeometry, casting, 1));

  // ---------- each frame ----------
  // The sun's shadow covers the ground round what the camera looks at: all of it from far, a smaller and so sharper
  // piece from close by. It is drawn again only when that piece or the light moves, or while figures move near by.
  let shadowKey = "", shadowTick = 0, lightsGen = 0, lightsKey = "";
  const ray = new THREE.Vector3(), focus = new THREE.Vector3(), m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), v3 = new THREE.Vector3(), scale = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0), col = new THREE.Color();
  const look = { flashes: [], setDensity(d) { density = d; }, lit: litUniforms, movingShadows: false, staticShadow: false, setSite, setTime, setQuality, setCamera, compile, redrawShadow() { shadowKey = ""; }, update, render, adopt, surface, setLights, setGround, setWater, addStage, setScreens, addGlow };
  function setCamera(c) {
    camera = c; shadowKey = "";
    if (renderPass) renderPass.camera = c;
  }
  function fitShadow() {
    camera.getWorldDirection(ray);
    const p = camera.position, reach = ray.y < -0.02 ? Math.min(-p.y / ray.y, E * 2) : 60;
    focus.copy(p).addScaledVector(ray, reach);
    // Rain shortens the view beyond the crowd. Keep the focus clear even from a high overview.
    const near = Math.max(120 * (1 - 0.48 * wet), reach * (1.1 - 0.23 * wet));
    scene.fog.near = near;
    scene.fog.far = Math.min(1700, near + Math.max(380, near * 1.15) * (1 - 0.4 * wet));
    // the moon's shadow covers the whole site, so it is drawn once
    let half = Math.max(35, p.distanceTo(focus) * 2.5), fx = cx, fz = cz, hw = W / 2, hd = D / 2;
    if (half < Math.max(hw, hd) && !look.staticShadow) { const step = half / 8; fx = Math.round(focus.x / step) * step; fz = Math.round(focus.z / step) * step; hw = hd = half; }
    if (look.staticShadow && !Q.post) return;
    const key = [fx, fz, hw, hd, lightDir.x.toFixed(3), lightDir.y.toFixed(3), sun.shadow.mapSize.x].join();
    if (key === shadowKey && !(look.movingShadows && !look.staticShadow && ++shadowTick >= 3)) return;
    shadowKey = key; shadowTick = 0;
    sun.target.position.set(fx, 0, fz); sun.position.copy(sun.target.position).addScaledVector(lightDir, E * 1.5); sun.target.updateMatrixWorld();
    Object.assign(sun.shadow.camera, { left: -hw, right: hw, top: hd, bottom: -hd, near: 1, far: E * 3.5 });
    sun.shadow.camera.updateProjectionMatrix();
    return true;
  }
  // the nth spot of light in mesh: radius r round (x, z), or an ellipse r by r2 with its long side along (ax, az)
  function spot(mesh, n, x, z, r, color, k, r2 = r, ax = 1, az = 0) {
    if (n >= mesh.instanceMatrix.count || k <= 0) return n;
    mesh.setMatrixAt(n, m4.set(ax * r, 0, -az * r2, x, 0, 1, 0, 0, az * r, 0, ax * r2, z, 0, 0, 0, 1));
    mesh.setColorAt(n, col.copy(color).multiplyScalar(k));
    return n + 1;
  }
  // a pool in the light map, whose light reaches up to reach metres
  function pool(n, x, z, r, color, k, reach, r2, ax, az) {
    const next = spot(pools, n, x, z, r, color, k, r2, ax, az);
    if (next > n) reaches.array[n] = Math.min(1, reach / REACH);
    return next;
  }
  function placeLights() {
    let np = 0, nb = 0, nh = 0;
    litUniforms.uShowCount.value = 0;
    for (const l of lights) {
      np = pool(np, l.px, l.pz, l.radius, l.color, l.strength * night * 1.4, l.reach, l.across, l.ax, l.az);
      if (l.halo && night > 0 && nh < halos.instanceMatrix.count) {
        halos.setMatrixAt(nh, m4.makeScale(l.halo, l.halo, l.halo).setPosition(l.x, l.y, l.z));
        halos.setColorAt(nh++, col.copy(l.color).multiplyScalar(night * l.strength));
      }
    }
    for (const s of stages) {
      // The street lights stop at the edge of a canal square. Illuminate
      // the audience separately from the paving, including between shows.
      // No new beams or halos: those still mean an act is playing.
      if (s.houseLight && night > 0) {
        for (const side of [-1, 1]) for (const row of [-1, 1]) {
          const x = s.fieldMid.x + 0.19 * (side * s.across * s.sx + row * s.deep * s.fx);
          const z = s.fieldMid.z + 0.19 * (side * s.across * s.sz + row * s.deep * s.fz);
          const tint = side < 0 ? s.colors[1] : s.wash;
          np = pool(np, x, z, s.across * 0.31, tint, 0.23 * night, 3, s.deep * 0.31, s.sx, s.sz);
        }
      }
      const k = s.shown * (0.08 + 0.92 * night);
      if (k <= 0.05 && night > 0 && !s.fixed && litUniforms.uShowCount.value < 16) {   // between two shows: the stage in a low light of its colour
        const i = litUniforms.uShowCount.value++, dx = -s.fx * s.depth * 0.6, dz = -s.fz * s.depth * 0.6, l = Math.hypot(dx, s.height, dz);
        litUniforms.uShowPos.value[i].set(s.front.x, s.height + 1, s.front.z, 1); litUniforms.uShowDir.value[i].set(dx / l, -s.height / l, dz / l, 0.45);
        litUniforms.uShowColor.value[i].copy(s.wash).multiplyScalar(170 * night);
      }
      if (k <= 0.001) continue;
      // the deck in a warm wash, the back wall in the show's colour, the show's colour softly on the front of the crowd
      np = pool(np, s.x, s.z, s.width * 0.7, s.colors[1], 2.5 * k, s.height + 2, s.depth * 0.75, s.sx, s.sz);
      np = pool(np, s.x - s.fx * s.depth * 0.5, s.z - s.fz * s.depth * 0.5, s.width * 0.6, s.wash, 3 * k, s.height + 2, s.depth * 0.3, s.sx, s.sz);
      np = pool(np, s.front.x + s.fx * s.deep * 0.18, s.front.z + s.fz * s.deep * 0.18, s.across * 0.42, s.wash, 0.3 * k, 3, s.deep * 0.28, s.sx, s.sz);
      // the lamps on its truss as real lights: a warm wash over the field, and the show's colour from both sides
      const reach = s.deep * 0.55, beat = 0.8 + 0.2 * Math.sin(time * 2.1 + s.x), sway = Math.sin(time * 0.35 + s.z) * 0.3;
      for (const [u, color, power, aim] of [[0, s.colors[1], 620, 0], [-0.42, s.colors[0], 900 * beat, 0.35 + sway], [0.42, s.colors[2], 480 * (1.7 - beat), -0.35 + sway], [0.02, s.wash, 380, null]]) {
        const i = litUniforms.uShowCount.value; if (i >= 16) break;
        const x = s.front.x + s.sx * u * s.width, z = s.front.z + s.sz * u * s.width;
        const far = aim === null ? -s.depth * 0.55 : reach, off = (aim ?? 0) * s.across;   // the last one lights the stage itself
        const dx = s.front.x + s.fx * far + s.sx * off - x, dz = s.front.z + s.fz * far + s.sz * off - z, dy = -s.height - 1, l = Math.hypot(dx, dy, dz);
        litUniforms.uShowPos.value[i].set(x, s.height + 1, z, 1); litUniforms.uShowDir.value[i].set(dx / l, dy / l, dz / l, 0.45);
        litUniforms.uShowColor.value[i].copy(color).multiplyScalar(power * k); litUniforms.uShowCount.value = i + 1;
      }
      if (s.fixed) continue;
      // beams from the truss over the front: the even ones sweep the crowd, the odd ones fan out into the sky
      for (let i = 0; i < Q.beams; i++) {
        const u = (i + 0.5) / Q.beams - 0.5, phase = i * 1.7 + s.x * 0.1, color = s.colors[i % 4];
        const from = v3.set(s.front.x + s.sx * u * s.width * 0.9, s.height - 0.6, s.front.z + s.sz * u * s.width * 0.9);
        let dir;
        if (i % 2 === 0) {
          const a = Math.sin(time * 0.45 + phase) * 0.45, b = Math.sin(time * 0.31 + phase * 1.3) * 0.4 + 0.5;
          const gx = s.fieldMid.x + s.sx * a * s.across + s.fx * (b - 0.5) * s.deep, gz = s.fieldMid.z + s.sz * a * s.across + s.fz * (b - 0.5) * s.deep;
          dir = ray.set(gx - from.x, -from.y, gz - from.z);
        } else {
          const a = Math.sin(time * 0.6 + phase) * 0.7 + u * 1.2;
          dir = ray.set(s.fx * 0.6 + s.sx * a * 0.8, 1.8 + 0.4 * Math.sin(time * 0.37 + phase), s.fz * 0.6 + s.sz * a * 0.8);
        }
        const length = i % 2 === 0 ? dir.length() : s.height * 5;
        dir.normalize();
        const radius = length * (i % 2 === 0 ? 0.058 : 0.038);
        if (nb >= beams.instanceMatrix.count) break;   // a builder site with very many stages
        beams.setMatrixAt(nb, m4.compose(from, q4.setFromUnitVectors(down, dir), scale.set(radius, length, radius)));
        beams.setColorAt(nb++, col.copy(color).multiplyScalar(0.3 * k * (i % 2 === 0 ? 1 : 0.7)));
        if (i % 2 === 0) {
          // where it falls, on the ground and the audience, its light is pale
          np = pool(np, from.x + dir.x * length, from.z + dir.z * length, radius * 1.3, s.crowd[i / 2 % 2], 0.9 * k, 2.5);
        }
      }
    }
    // a big screen lights the ground and the faces in front of it, brighter and paler as its picture changes
    if (night > 0) for (const s of walls) {
      const k = night * (0.12 + 0.88 * s.shown), flicker = 0.86 + 0.14 * Math.sin(time * 3.1 + s.x) * Math.sin(time * 1.3);
      np = pool(np, s.x + s.fx * (s.front + 3.5), s.z + s.fz * (s.front + 3.5), 8.5, s.wash, 0.5 * k * flicker, 3, 5.5, -s.fz, s.fx);
      const i = litUniforms.uShowCount.value;
      if (i >= 16) continue;
      const l = Math.hypot(s.front + 7, 4.4);
      litUniforms.uShowPos.value[i].set(s.x + s.fx * 0.4, 5.4, s.z + s.fz * 0.4, 1); litUniforms.uShowDir.value[i].set(s.fx * (s.front + 7) / l, -4.4 / l, s.fz * (s.front + 7) / l, 0.3);
      litUniforms.uShowColor.value[i].copy(s.wash).multiplyScalar(330 * k * flicker); litUniforms.uShowCount.value = i + 1;
    }
    // the ambulances of this frame: their lights fall on what is round them (color, power; aim and wide make it a cone), and
    // a lamp that flashes glows by day as well
    for (const f of look.flashes) {
      if (f.halo && nh < halos.instanceMatrix.count) { halos.setMatrixAt(nh, m4.makeScale(f.halo, f.halo, f.halo).setPosition(f.x, f.y, f.z)); halos.setColorAt(nh++, col.copy(f.color).multiplyScalar(f.glow)); }
      const i = litUniforms.uShowCount.value;
      if (!f.power || night <= 0 || i >= SHOWS) continue;
      litUniforms.uShowPos.value[i].set(f.x, f.y, f.z, 1); litUniforms.uShowDir.value[i].set(...(f.aim || [0, -1, 0]), f.wide ?? -2);
      litUniforms.uShowColor.value[i].copy(f.color).multiplyScalar(f.power * night); litUniforms.uShowCount.value = i + 1;
    }
    lamps.sendShows();
    // only the part in use goes to the GPU: the buffers hold room for thousands
    for (const [mesh, n] of [[pools, np], [beams, nb], [halos, nh]]) {
      mesh.count = n;
      for (const [a, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3]]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * size); a.needsUpdate = n > 0; }
    }
    reaches.clearUpdateRanges(); reaches.addUpdateRange(0, np); reaches.needsUpdate = np > 0;
  }
  let mapLit = true, flashed = false;
  // at: the clock of a clip, instead of dt more
  function update(dt, at = time + dt) {
    renderer.info.reset();
    time = at; skyUniforms.uTime.value = litUniforms.uLookTime.value = time;
    for (const s of [...stages, ...walls]) s.shown += (s.on - s.shown) * Math.min(1, dt * 2);
    sky.position.copy(camera.position); sky.scale.setScalar(camera.far * 0.9);
    if (!groundDrawn) drawGround();
    if (shadowsDue && night > 0) { shadowsDue = false; lamps.bakeShadows(scene, lightCam, Q.post ? 4096 : 2048); }
    if (density?.userData.due) { density.userData.due = false; drawMap(densityMap, density, true); }
    const flashes = look.flashes.length > 0, animated = stages.some(s => s.shown > 0.001) || flashes || flashed;   // and once more without them
    flashed = flashes;
    const lk = animated ? "" : lightsGen + ":" + night.toFixed(3);
    if (!lk || lk !== lightsKey) {
      lightsKey = lk;
      placeLights();
      // the light map is drawn while anything is lit in it, and once more to clear it
      showLight.visible = !!Q.plain && litUniforms.uShowCount.value > 0; pools.material.uniforms.uPool.value = Q.plain ? 0.15 : 1;
      const lit = pools.count > 0 || showLight.visible;
      if (lit || mapLit) { drawMap(lightMap, lightScene, lit); mapLit = lit; }
    }
    const redraw = fitShadow();
    if (Q.post) reflection.draw(camera);
    // Only the main view should update the shadow map. The mirror sees just a subset of the casters.
    if (redraw) renderer.shadowMap.needsUpdate = true;
  }
  function drawMap(target, map, any) {
    const clear = renderer.getClearColor(col).getHex(), alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(target); renderer.setClearColor(0x000000, 0); renderer.clear();
    if (any) renderer.render(map, lightCam);
    renderer.setRenderTarget(null); renderer.setClearColor(clear, alpha);
  }
  // The shaders of the site, which take the driver seconds the first time. Asked for one by one, as the first frame does,
  // the page stands still for as long. Here they compile beside each other while the page goes on.
  // For another quality than the one in use, which goes on being drawn: it is ready to switch to when this is done.
  // inView: only what the next picture shows.
  function compile(q = quality, inView = false) {
    const now = Q, made = new Set();
    // the target is part of a shader: whether it is the page or a picture that is worked on further
    const make = (what, target, eye = camera, lights = null) => { renderer.setRenderTarget(target); for (const m of renderer.compile(what, eye, lights)) made.add(m); };
    Q = QUALITY[q];
    if (Q.post) makeComposer();
    const target = Q.post ? composer.readBuffer : null;
    // people and trees cast their shadow in a way of their own, and the crowd comes right after the first picture
    const shown = new Set(), casts = new Map();
    scene.traverseVisible(o => shown.add(o));
    scene.traverse(o => { if (o.customDepthMaterial) { shown.add(o); casts.set(o.customDepthMaterial, o.geometry); } });
    if (inView) make({ traverse: each => shown.forEach(each), traverseVisible() {} }, target, camera, scene); else make(scene, target);
    // what goes before and after it: the maps, the sun's shadow, and the passes over the picture
    make(instanced(markGeometry, markMaterial, 1), groundMap, lightCam);
    make(lightScene, lightMap, lightCam);
    if (density) make(density, densityMap, lightCam);
    const fog = scene.fog;
    scene.fog = null;   // shadows are drawn without the haze, which is part of a shader too
    make(casters, lightMap, camera, scene);
    for (const [material, geometry] of casts) make(new THREE.Mesh(geometry, material), lightMap, camera, scene);
    if (night > 0) for (const o of lamps.painters) make(o, lightMap, lightCam, scene);
    scene.fog = fog;
    if (Q.post) {
      for (const pass of [air.gather, air.lay]) make(new THREE.Mesh(markGeometry, pass.material), target);
      make(new THREE.Mesh(markGeometry, output.material), null);
    }
    renderer.setRenderTarget(null);
    Q = now;
    return new Promise(done => {
      const check = () => {
        // a material without a program went away with its site
        for (const m of made) if (renderer.properties.get(m).currentProgram?.isReady() ?? true) made.delete(m);
        if (made.size) setTimeout(check, 10); else done();
      };
      check();
    });
  }
  function render() {
    if (!Q.post) { renderer.render(scene, camera); return; }
    renderer.getSize(size);
    if (size.x !== shown.w || size.y !== shown.h || renderer.getPixelRatio() !== shown.ratio) {
      shown.w = size.x; shown.h = size.y; shown.ratio = renderer.getPixelRatio();
      composer.setPixelRatio(shown.ratio); composer.setSize(size.x, size.y);
      bloom.setSize(Math.max(1, size.x >> 1), Math.max(1, size.y >> 1));
    }
    // no bloom at dusk, while building: it would cost a lot for a faint glow; it comes up as the evening goes on
    bloom.strength = (0.12 + night * 0.3) * smooth(DUSK, DUSK + 0.05, t);
    bloom.enabled = bloom.strength > 0.005;
    output.uniforms.uGrade.value.set(smooth(0.06, 0.18, t) * (1 - smooth(0.3, 0.4, t)) * (1 - wet), smooth(0.3, 0.5, t), wet * (1 - night));
    output.uniforms.uPixel.value.set(camera.isPerspectiveCamera ? 1 / size.x : 0, 1 / size.y);
    // At ground level y = 0. Invert the part mapping (x, z, 1) to clip (x, y, w).
    const a = m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
    output.uniforms.uGround.value.set(a[0], a[8], a[12], a[1], a[9], a[13], a[3], a[11], a[15]).invert();
    air.camera = camera; output.uniforms.uGrain.value = time % 7;
    composer.render();
  }

  setQuality(quality);
  setSite(1, 1);
  setTime(0);
  return look;
}
