// The look of the 3D view: sky, sun and moon, haze, grass, and the festival's lights at night, at two qualities.
//
// How the 3D view uses it (view3d.js and site.js do all of this):
//   import { createLook } from "./look.js";
//   const look = createLook(renderer, scene, camera, "high");
//   look.surface(grassMaterial, "grass"); look.surface(pathMaterial, "path");
//   look.surface(visitorMaterial, "figure");   // the visitors: they also catch the light of the shows on their audience
//   look.addGlow(material, k, day);  // a MeshBasicMaterial that glows: dim by day, k times brighter at night; with a
//                                    // day colour, that colour by day and its own colour times k at night
//   for each site: look.setSite(width, depth);   // forgets the lights and stages of the site before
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
//   look.adopt(scene);           // when the scene is built: night light falls on every lit material in it
//   each frame, after moving the camera: look.setTime(minute / 28, rain, damp); look.update(dt); look.render();
//                                       // rain 1 while it rains; damp 0 to 1 how wet the ground is, during the shower
//                                       // and drying after it
//   look.staticShadow                   // true while the moon casts the shadow: it is drawn once, so nothing that
//                                       // moves may cast a shadow then
//   look.setQuality("high" | "low");   // the game's setting
//   look.movingShadows = true;          // while figures that cast a shadow move near the camera
//   look.setCamera(camera);             // render through another camera from now on
// Time t: 0 afternoon, 0.18 golden hour, 0.3 sunset, 0.38 dusk, 0.47 night, 1 deep night. Lights come on from 0.2.
// The site uses the event start time while building.
// The look owns the renderer's tone mapping, exposure and shadow map, scene.fog and scene.background, the sun (or
// moon) with its shadow round what the camera looks at, and the sky light. The host keeps the pixel ratio, which
// figures cast shadows, and the levels of detail. renderer.info counts the whole frame: update() resets it.
// High quality: a 4096 shadow map, a finer light map, more beams, bloom, a vignette and colour grading, finer
// ripples, the lamps mirrored in the water and the moon's shadow. Low: 2048, coarser, no post.
import * as THREE from "../../vendor/three.module.min.js";
import { EffectComposer } from "../../vendor/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "../../vendor/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "../../vendor/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "../../vendor/addons/postprocessing/OutputPass.js";

// The sky through the evening: t, zenith, horizon, sun colour, sun strength, glow round the sun,
// sky light from above, from below, its strength, and the exposure (the eye gets used to the dark).
// After sunset the sky goes deep blue, not purple. At night the sky light is a deep, weaker blue and the moon the key
// light, so what the lamps light stands out warm against it, while the ground stays readable.
const KEYS = [
  [0.00, 0x4f86c6, 0xc8dae4, 0xfff7e9, 3.2, 0.3, 0xdce8f0, 0x829065, 1.75, 1.14],
  [0.18, 0x5a7db4, 0xf1c595, 0xffc488, 2.5, 0.8, 0xdfe0dc, 0x66644c, 1.25, 1.08],
  [0.27, 0x3f5d96, 0xdcaa88, 0xffb478, 2.0, 1.0, 0xb4c0da, 0x52503f, 1.45, 1.22],
  [0.31, 0x2f4a86, 0xb49686, 0xff7448, 0.0, 0.8, 0xa8b2cc, 0x3c4040, 1.3, 1.18],
  [0.38, 0x183262, 0x46668e, 0xff7448, 0.0, 0.12, 0x6a86c0, 0x283040, 0.9, 1.3],
  [0.47, 0x0c1c40, 0x223c68, 0xff7448, 0.0, 0.0, 0x4a62a4, 0x1c2230, 0.66, 1.4],
  [1.00, 0x08142f, 0x1a3058, 0xff7448, 0.0, 0.0, 0x435a98, 0x1a1f2c, 0.6, 1.4],
];
// how high the sun stands (radians) through the evening
// The sun stays up a while at dusk (DUSK), so the long shadows of the build do not cover the site, then sets quickly.
const ELEVATION = [[0, 1.05], [0.18, 0.42], [0.27, 0.32], [0.31, 0.01], [0.36, -0.1], [1, -0.35]];
export const DUSK = 0.27;
const MOON = new THREE.Vector3(0.6, 0.55, 0.45).normalize(), MOON_COLOR = new THREE.Color(0x92a6dc);
const QUALITY = {
  high: { shadow: 4096, lightMap: 1024, ground: 2048, crowd: 512, beams: 8, post: true },
  low: { shadow: 2048, lightMap: 512, ground: 1024, crowd: 256, beams: 4, post: false },
};
// the surfaces that read the ground map
const GROUND = ["grass", "path", "paving", "sand", "bank", "snow"];
// a kind of surface that is shaded as several: a bank is grass running down to the water
const KINDS = { bank: ["grass", "bank"], surf: ["water", "surf"], snow: ["paving", "snow"] };
const REACH = 16;   // the light map keeps how high a pool's light reaches, as a fraction of this (m)
// how strongly a show lights its audience: the front rows, the rest of the field, and whoever stands in a beam
const CROWD = { front: 3.4, field: 1.0, beam: 3.2 };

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
const LIT_VERTEX_HEAD = "varying vec3 vLookPos;";
const LIT_VERTEX = `
{
  vec4 lookP = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  lookP = instanceMatrix * lookP;
#endif
  vLookPos = (modelMatrix * lookP).xyz;
}`;
const LIT_FRAGMENT_HEAD = `
varying vec3 vLookPos;
uniform sampler2D uLookMap, uLookGround, uLookCrowd;
uniform vec4 uLookBox;
uniform vec2 uSiteHalf;
uniform float uLookNight, uLookWet;
${NOISE}
// where a point of the ground is in the light map and the ground map; outside the site's box both are dark
vec2 lookUV(vec2 p) { return vec2((p.x - uLookBox.x) * uLookBox.z, 1.0 - (p.y - uLookBox.y) * uLookBox.w); }
vec4 lookSample(sampler2D map, vec2 p) {
  vec2 uv = lookUV(p);
  return uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0 ? texture2D(map, uv) : vec4(0.0);
}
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
#ifdef LOOK_GRASS
{
  // the texture gives the detail, the colour comes from here: olive grass in shades at two scales, drier in large
  // patches, darker in the shade of what stands on it
  vec2 q = vLookPos.xz;
  float detail = mix(1.0, dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)) / 0.122, 0.75);
  float n = smoothstep(0.2, 0.8, lookNoise(q * 0.11) * 0.6 + lookNoise(q * 0.47) * 0.4), fine = lookNoise(q * 1.9);
  float fresh = smoothstep(0.55, 0.85, lookNoise(q * 0.045 + 21.0));
  float dry = smoothstep(0.5, 0.85, lookNoise(q * 0.021 + 7.0)) * 0.5 + smoothstep(0.62, 0.9, lookNoise(q * 0.075 + 3.0)) * 0.3;
  vec3 g = mix(mix(vec3(0.125, 0.165, 0.05), vec3(0.066, 0.1, 0.034), n), vec3(0.15, 0.185, 0.05), fresh * 0.6) * (1.0 - 0.3 * lookG.r);
  // Faint alternating cuts in the meadow disappear where the grass is worn.
  float stripe = dot(q, vec2(0.94, 0.34)) + 0.25 * n;
  g *= 1.0 + 0.055 * smoothstep(-0.3, 0.3, sin(stripe * 0.65)) * (1.0 - lookG.g) * (1.0 - lookG.b);
  // wear: dry, flattened grass along fences and paths, bare earth where it is trodden most
  float w = lookG.g * (0.7 + 0.6 * lookNoise(q * 0.33)), earth = smoothstep(0.42, 0.8, w);
  dry = max(dry, smoothstep(0.06, 0.4, w));
  g = mix(g, vec3(0.2, 0.185, 0.085) * (0.85 + 0.3 * fine), min(dry, 1.0) * 0.7);
  // an audience field: pale trodden grass, worn into earth near the barrier
  g = mix(g, vec3(0.17, 0.155, 0.075) * (0.85 + 0.3 * n), 0.7 * lookG.b);
  diffuseColor.rgb = mix(g * detail, vec3(0.16, 0.125, 0.085) * (0.75 + 0.3 * n + 0.15 * fine), earth);
  // mud by the stalls and the toilets: dark, in puddled patches
  float mud = smoothstep(0.25, 0.7, lookG.a * (0.5 + 0.9 * lookNoise(q * 0.4 + 5.0)));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.066, 0.046) * (0.8 + 0.4 * fine), mud);
#ifdef LOOK_POLDER
  // Sunlit strips of fresh grass break up the wide level polder. Keep
  // the trampled audience field, path edges and muddy work areas intact.
  float meadow = 1.0 - smoothstep(0.06, 0.65, max(max(lookG.g, lookG.b), lookG.a));
  float sunlit = smoothstep(0.24, 0.79, lookNoise(q * 0.023 + 5.2) + 0.12 * n);
  vec3 turf = mix(vec3(0.68, 0.87, 0.97), vec3(1.19, 1.44, 1.11), sunlit);
  diffuseColor.rgb *= mix(vec3(1.0), turf, meadow);
#endif
  // the night takes the colour out of the grass, so the light of the lamps stands out on it
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), 0.4 * uLookNight);
}
#endif
#ifdef LOOK_PATH
{
  vec2 q = vLookPos.xz;
  // light grey gravel, raked in patches; dim it at night so the lamps pick out the path
  float n = lookNoise(q * 0.21), fine = lookNoise(q * 1.3), w = fwidth(q.x) + fwidth(q.y);
  // loose stones, faded out where they would be finer than a pixel, and darker patches where it is packed or damp
  float grain = mix(lookHash(floor(q * 7.0)), 0.5, smoothstep(0.1, 0.3, w * 7.0));
  float packed = smoothstep(0.55, 0.85, lookNoise(q * 0.33 + 9.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), 0.6) * (1.3 + 0.18 * n + 0.08 * fine) * (0.88 + 0.24 * grain) * (1.0 - 0.14 * packed) * (1.0 - 0.3 * uLookNight);
  // the grass and earth of the verge break into its edge, and mud is trodden onto it by the stalls and the toilets
  float edge = smoothstep(0.62, 0.95, lookG.g * (0.55 + 0.9 * lookNoise(q * 0.9)));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.18, 0.145, 0.1) * (0.8 + 0.4 * fine), edge * 0.7);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1, 0.078, 0.055) * (0.8 + 0.4 * fine), smoothstep(0.3, 0.8, lookG.a * (0.5 + 0.9 * lookNoise(q * 0.4 + 5.0))));
}
#endif
#ifdef LOOK_PAVING
{
  // stones in rows, each row shifted half a stone, a joint round each and each stone its own shade; the joints fade
  // out where they would be finer than a pixel
  vec2 q = vLookPos.xz, shade = vec2(1.0);
#ifdef LOOK_STONE
  vec2 u = q / LOOK_STONE;
  u.x += 0.5 * mod(floor(u.y), 2.0);
  vec2 f = fract(u), w = fwidth(u) * 1.2 + 0.045;
  float joint = smoothstep(0.0, w.x, f.x) * smoothstep(0.0, w.x, 1.0 - f.x) * smoothstep(0.0, w.y, f.y) * smoothstep(0.0, w.y, 1.0 - f.y);
  joint = mix(1.0, joint, 1.0 - smoothstep(0.12, 0.4, max(fwidth(u).x, fwidth(u).y)));
  shade = vec2(0.92 + 0.13 * lookHash(floor(u)), 0.78 + 0.22 * joint);
#endif
  diffuseColor.rgb *= shade.x * shade.y * (0.86 + 0.16 * lookNoise(q * 0.07) + 0.06 * lookNoise(q * 0.6));
  // an audience field: worn darker stones
  diffuseColor.rgb *= 1.0 - (0.1 * lookG.b + 0.15 * lookG.g * lookNoise(q * 0.5));
}
#endif
#ifdef LOOK_SNOW
{
  vec2 q = vLookPos.xz;
  float drift = lookNoise(q * 0.13) * 0.75 + lookNoise(q * 0.75) * 0.25;
  float packed = smoothstep(0.35, 0.85, drift + 0.6 * lookG.g);
  diffuseColor.rgb = mix(vec3(0.7, 0.78, 0.86), diffuseColor.rgb * 0.88, packed);
}
#endif
#ifdef LOOK_PITCH
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.052, 0.29, 0.084), 0.65);
  diffuseColor.rgb *= 1.0 + 0.13 * smoothstep(-0.1, 0.1, sin(vLookPos.x * 0.698132));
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
  lookPuddle = smoothstep(0.0, 0.04, hollow - 0.9 + 0.36 * uLookWet) * uLookWet;
  diffuseColor.rgb *= (1.0 - 0.38 * uLookWet) * (1.0 - 0.6 * lookPuddle);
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
  vec3 shallows = mix(vec3(0.12, 0.23, 0.18), vec3(0.035, 0.21, 0.22), shoal);
  diffuseColor.rgb = mix(shallows, vec3(0.016, 0.085, 0.135), deep);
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
  // nothing floats: the ground darkens under and round what stands on it, a wall towards its foot
#ifdef LOOK_GROUND
  float ao = 1.0 - 0.6 * lookG.r;
  reflectedLight.directDiffuse *= 1.0 - 0.35 * lookG.r;
#else
  float ao = mix(1.0, 0.55 + 0.45 * smoothstep(0.0, 1.2, vLookPos.y), 1.0 - abs(up));
#endif
  irradiance *= ao;
  // at night the light is down where the people are: what rises above the lamps catches less of the moon and the sky
  float aloft = 1.0 - 0.6 * uLookNight * smoothstep(5.0, 16.0, vLookPos.y);
  irradiance *= aloft; reflectedLight.directDiffuse *= aloft;
#ifdef LOOK_WATER
  // the ripples break the sun and the moon into glints, not into white blots
  reflectedLight.directSpecular *= 0.4;
#endif
  vec4 pool = lookSample(uLookMap, vLookPos.xz);
  float reach = max(pool.a * ${REACH}.0, 2.5);
#ifdef LOOK_LEAVES
  // a crown catches a lamp's light only low down: the tall lights of a mast or a stage shine over it, not into it
  reach = min(reach, 5.0);
#endif
  irradiance += pool.rgb * PI * (0.55 + 0.45 * up) * (1.0 - smoothstep(reach * 0.55, reach, vLookPos.y)) * mix(1.0, ao, 0.6);
#ifdef LOOK_FIGURE
  // a show's light on its audience (the crowd map): only the visitors catch it, so the ground round them stays dark
  vec3 show = lookSample(uLookCrowd, vLookPos.xz).rgb;
  irradiance += show * PI;
  // Cool grazing light on the shoulders during dark changeovers. No new pools
  // on the ground, no halo through buildings; stage and street lights win.
  float rim = 1.0 - smoothstep(0.1, 0.9, abs(dot(geometryNormal, geometryViewDir)));
  float dark = 1.0 - smoothstep(0.03, 0.45, length(show + pool.rgb));
  irradiance += vec3(0.26, 0.32, 0.40) * PI * uLookNight * dark * (0.32 + rim * 0.68);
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
#endif`;
// What the water mirrors: the sky by a Fresnel blend, and at night the lamps round it.
const LIT_OUT = `
#ifdef LOOK_WATER
{
  vec3 v = normalize(cameraPosition - vLookPos);
  float f = 0.02 + 0.98 * pow(1.0 - max(dot(lookN, v), 0.0), 5.0);
  // Reflect a broader band of sky on wave faces, even from the overhead camera.
  float sky = smoothstep(-0.11, 0.14, dot(lookN.xz, v.xz));
  outgoingLight = outgoingLight * (1.0 - f) + lookMirror(lookN, 2.0)
    + mix(uLookZenith, uLookHorizon, sky) * (0.025 + 0.095 * sky * sky);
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
varying vec2 vP;
varying vec3 vColor;
varying float vReach;
void main() {
  float d2 = dot(vP, vP), f = max(0.0, 1.0 - d2);
  f = f * f * (0.3 + 0.45 * exp(-d2 * 5.0));
  gl_FragColor = vec4(vColor * f, vReach * step(0.02, f));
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
varying float vAlong, vHeight;
varying vec3 vNormal, vView;
varying vec3 vColor;
void main() {
  vAlong = -position.y;
  vColor = instanceColor;
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vHeight = world.y;
  vec4 mv = viewMatrix * world;
  // the cone is stretched along its axis: its normals take the inverse of that stretch
  mat3 m = mat3(instanceMatrix);
  vNormal = normalize(normalMatrix * m * (normal / vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2]))));
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const BEAM_FRAGMENT = `
varying float vAlong, vHeight;
varying vec3 vNormal, vView;
varying vec3 vColor;
void main() {
  float edge = abs(dot(normalize(vNormal), normalize(vView)));
  edge = smoothstep(0.05, 1.0, edge);
  float fade = pow(clamp(1.0 - vAlong, 0.0, 1.0), 1.8) * smoothstep(0.0, 0.08, vAlong) * smoothstep(0.0, 3.0, vHeight);
  gl_FragColor = vec4(vColor * edge * edge * edge * fade, 1.0);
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
// photograph, and the shadows a little warm; uGrade.x: the golden hour, warm gold over all; uGrade.y: the night, cool
// blue in the shadows and warm amber in the light.
const GRADE = `
{
  vec3 c = gl_FragColor.rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722)), light = smoothstep(0.03, 0.35, l);
  c = mix(vec3(l), c, 0.88) * mix(vec3(1.06, 1.0, 0.9), vec3(1.0), light);
  c *= mix(vec3(1.0), vec3(1.06, 1.0, 0.86), uGrade.x * (0.4 + 0.6 * light));
  c *= mix(vec3(1.0), mix(vec3(0.86, 0.95, 1.12), vec3(1.12, 1.0, 0.82), light), uGrade.y);
  gl_FragColor.rgb = c;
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
  output.uniforms.uGrade = { value: new THREE.Vector2() };
  output.material.fragmentShader = output.material.fragmentShader
    .replace("uniform sampler2D tDiffuse;", "uniform sampler2D tDiffuse;\nuniform vec2 uGrade, uSiteHalf, uPixel;\nuniform mat3 uGround;")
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
  renderer.toneMapping = THREE.NeutralToneMapping;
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
  const pools = instanced(poolGeometry, new THREE.ShaderMaterial({ vertexShader: POOL_VERTEX, fragmentShader: POOL_FRAGMENT, transparent: true, depthWrite: false, depthTest: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquationAlpha: THREE.MaxEquation }), 4096);
  lightScene.add(pools);
  let lightMap = null;
  // the crowd map: the light of the shows on their audience, the same kind of pools, which only the visitors read
  const crowdScene = new THREE.Scene(), crowdPools = instanced(poolGeometry, pools.material, 256);
  crowdScene.add(crowdPools);
  let crowdMap = null, crowdLit = true;
  // the ground map, drawn when what stands on the site changed (setGround)
  const groundScene = new THREE.Scene(), markGeometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), markMaterial = new THREE.ShaderMaterial({ vertexShader: MARK_VERTEX, fragmentShader: MARK_FRAGMENT, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendEquationAlpha: THREE.MaxEquation });
  let groundMap = null, marks = [], groundDrawn = false;
  const litUniforms = { uSiteHalf: { value: new THREE.Vector2() }, uLookMap: { value: null }, uLookGround: { value: null }, uLookCrowd: { value: null }, uLookBox: { value: new THREE.Vector4() }, uLookNight: { value: 0 },
    uLookZenith: skyUniforms.uZenith, uLookHorizon: skyUniforms.uHorizon, uLookTime: { value: 0 }, uLookHigh: { value: 1 },
    uLookWater: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) }, uLookWaters: { value: 0 }, uLookWet: { value: 0 } };

  const lights = [], stages = [], glows = [];
  const beams = instanced(new THREE.ConeGeometry(1, 1, 24, 1, true).translate(0, -0.5, 0), additive(BEAM_VERTEX, BEAM_FRAGMENT, { side: THREE.DoubleSide }), 256);
  const halos = instanced(new THREE.PlaneGeometry(1, 1), additive(HALO_VERTEX, HALO_FRAGMENT), 4096);
  beams.renderOrder = halos.renderOrder = 10;
  scene.add(beams, halos);

  // ---------- materials ----------
  const adopted = new WeakSet();
  function patch(material, kind) {
    if (adopted.has(material)) return;
    adopted.add(material);
    const before = material.onBeforeCompile, key = material.customProgramCacheKey() + "|look" + (kind || "");
    material.onBeforeCompile = (sh, r) => {
      before.call(material, sh, r);
      Object.assign(sh.uniforms, litUniforms);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\n" + LIT_VERTEX_HEAD)
        .replace("#include <project_vertex>", "#include <project_vertex>" + LIT_VERTEX);
      if (kind === "leaves") {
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
      sh.fragmentShader = (kind ? (KINDS[kind] || [kind]).map(k => `#define LOOK_${k.toUpperCase()}\n`).join("") : "#define LOOK_PROP\n") + (GROUND.includes(kind) ? "#define LOOK_GROUND\n" : "") + sh.fragmentShader.replace("#include <common>", "#include <common>\n" + LIT_FRAGMENT_HEAD)
        .replace("#include <color_fragment>", "#include <color_fragment>" + LIT_SURFACE)
        .replace("#include <lights_fragment_end>", LIT_LIGHT + "\n#include <lights_fragment_end>")
        .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>" + LIT_NORMAL)
        .replace("#include <opaque_fragment>", LIT_OUT + "\n#include <opaque_fragment>");
    };
    material.customProgramCacheKey = () => key;
    material.needsUpdate = true;
  }
  function adopt(root) {
    root.traverse(o => {
      if (!o.isMesh || o === sky) return;
      for (const m of [o.material].flat()) if (m.isMeshLambertMaterial || m.isMeshStandardMaterial || m.isMeshPhongMaterial) patch(m);
    });
  }
  // grass takes its colour from the shader; a meadow is the same grass a little lighter; paths, the fields of the
  // stages (setGround)
  function surface(material, kind) {
    if (kind === "grass" || kind === "meadow" || kind === "bank") material.color.setScalar(kind === "grass" ? 1 : 1.12);
    patch(material, kind === "meadow" ? "grass" : kind);
  }

  // ---------- the site and its lights of the night ----------
  function setSite(width, depth) {
    // The light and ground maps extend past the fence to cover the entrance roads and crew yards.
    const padX = 45, padZ = 35;
    W = width + 2 * padX; D = depth + 2 * padZ; E = Math.max(W, D);
    cx = width / 2; cz = depth / 2;
    litUniforms.uSiteHalf.value.set(cx, cz);
    Object.assign(lightCam, { left: -W / 2, right: W / 2, top: D / 2, bottom: -D / 2 });
    lightCam.position.set(cx, 50, cz); lightCam.lookAt(cx, 0, cz); lightCam.updateProjectionMatrix();
    litUniforms.uLookBox.value.set(-padX, -padZ, 1 / W, 1 / D);
    lights.length = 0; stages.length = 0; marks = [];
    makeLightMap(); shadowKey = ""; mapLit = true; lightsGen++; lightsKey = "";
  }
  function setLights(list) {
    lights.length = 0; shadowKey = ""; lightsGen++; lightsKey = "";
    for (const { x, y = 0, z, color = 0xffd29e, radius = 6, strength = 1, halo = 0, reach = 5, px = x, pz = z, across = radius, ax = 1, az = 0 } of list) lights.push({ x, y, z, color: new THREE.Color(color), radius, strength, halo, reach, px, pz, across, ax, az });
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
  function setGround(list) { marks = list; groundDrawn = false; }
  function setWater(list) {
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
    else { sun.color.copy(MOON_COLOR); sun.intensity = 1.85 * smooth(0.29, 0.42, t) * (1 - 0.5 * wet); lightDir.copy(MOON); }
    look.staticShadow = daylight <= 0;
    // Keep sun.castShadow enabled so switching quality at night does not recompile every shader program.
    sun.castShadow = true; sun.shadow.intensity = look.staticShadow ? (Q.post ? 0.65 : 0) : 0.85;
    for (const g of glows) {
      if (g.day) g.material.color.copy(g.color).multiplyScalar(g.strength).lerp(g.day, 1 - night);
      else g.material.color.copy(g.color).multiplyScalar(0.4 + night * (g.strength * 1.6 - 0.4));
    }
  }

  // ---------- quality ----------
  let Q, composer = null, bloom = null, renderPass = null, output = null;
  const size = new THREE.Vector2(), shown = { w: 0, h: 0, ratio: 0 };
  // the light map and the ground map over the site's box, each at its resolution on the longer side
  function makeLightMap() {
    lightMap?.dispose(); groundMap?.dispose(); crowdMap?.dispose();
    const target = (res, type) => new THREE.WebGLRenderTarget(W >= D ? res : Math.max(1, Math.round(res * W / D)), D >= W ? res : Math.max(1, Math.round(res * D / W)), { type, depthBuffer: false });
    lightMap = target(Q.lightMap, THREE.HalfFloatType); groundMap = target(Q.ground, THREE.UnsignedByteType);
    crowdMap = target(Q.crowd, THREE.HalfFloatType);
    litUniforms.uLookMap.value = lightMap.texture; litUniforms.uLookGround.value = groundMap.texture; litUniforms.uLookCrowd.value = crowdMap.texture;
    groundDrawn = false; crowdLit = true;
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
    quality = q; Q = QUALITY[q]; litUniforms.uLookHigh.value = Q.post ? 1 : 0;
    sun.shadow.mapSize.set(Q.shadow, Q.shadow); sun.shadow.map?.dispose(); sun.shadow.map = null;
    makeLightMap();
    if (Q.post && !composer) {
      renderer.getSize(size);
      // Depth and stencil are only read while the scene is drawn. Resolving them as well makes Chrome on Windows copy the
      // stencil through the processor: about 20 ms per frame.
      const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 2, stencilBuffer: true, resolveDepthBuffer: false, resolveStencilBuffer: false });
      composer = new EffectComposer(renderer, target);
      bloom = new UnrealBloomPass(new THREE.Vector2(Math.max(1, size.x >> 1), Math.max(1, size.y >> 1)), 0.5, 0.55, 1.0);
      composer.addPass(renderPass = new RenderPass(scene, camera)); composer.addPass(bloom); composer.addPass(output = graded(new OutputPass(), litUniforms.uSiteHalf));
      shown.w = 0;
    }
    shadowKey = ""; mapLit = true; lightsGen++; lightsKey = "";
  }

  // ---------- each frame ----------
  // The sun's shadow covers the ground round what the camera looks at: all of it from far, a smaller and so sharper
  // piece from close by. It is drawn again only when that piece or the light moves, or while figures move near by.
  let shadowKey = "", shadowTick = 0, lightsGen = 0, lightsKey = "";
  const ray = new THREE.Vector3(), focus = new THREE.Vector3(), m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), v3 = new THREE.Vector3(), scale = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0), col = new THREE.Color();
  const look = { movingShadows: false, staticShadow: false, setSite, setTime, setQuality, setCamera, update, render, adopt, surface, setLights, setGround, setWater, addStage, addGlow };
  function setCamera(c) {
    camera = c; shadowKey = "";
    if (renderPass) renderPass.camera = c;
  }
  function fitShadow() {
    camera.getWorldDirection(ray);
    const p = camera.position, reach = ray.y < -0.02 ? Math.min(-p.y / ray.y, E * 2) : 60;
    focus.copy(p).addScaledVector(ray, reach);
    // the haze starts behind what the camera looks at and swallows the ground long before it ends
    const near = Math.max(120, p.distanceTo(focus) * 1.1) * (1 - 0.48 * wet);
    scene.fog.near = near; scene.fog.far = Math.min(1700, near + Math.max(380, near * 1.15)) * (1 - 0.4 * wet);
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
    renderer.shadowMap.needsUpdate = true;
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
    let np = 0, nb = 0, nh = 0, nc = 0;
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
          nc = spot(crowdPools, nc, x, z, s.across * 0.43, tint, 1.9 * night, s.deep * 0.43, s.sx, s.sz);
        }
      }
      const k = s.shown * (0.08 + 0.92 * night);
      if (k <= 0.001) continue;
      // the deck in a warm wash, the back wall in the show's colour, the show's colour softly on the front of the crowd
      np = pool(np, s.x, s.z, s.width * 0.7, s.colors[1], 2.5 * k, s.height + 2, s.depth * 0.75, s.sx, s.sz);
      np = pool(np, s.x - s.fx * s.depth * 0.5, s.z - s.fz * s.depth * 0.5, s.width * 0.6, s.wash, 3 * k, s.height + 2, s.depth * 0.3, s.sx, s.sz);
      np = pool(np, s.front.x + s.fx * s.deep * 0.18, s.front.z + s.fz * s.deep * 0.18, s.across * 0.42, s.wash, 0.3 * k, 3, s.deep * 0.28, s.sx, s.sz);
      // on the audience alone, in a pale tint of the show: the front rows, the field behind them softer
      nc = spot(crowdPools, nc, s.front.x + s.fx * s.deep * 0.14, s.front.z + s.fz * s.deep * 0.14, s.across * 0.5, s.crowd[0], CROWD.front * k, s.deep * 0.2, s.sx, s.sz);
      nc = spot(crowdPools, nc, s.fieldMid.x, s.fieldMid.z, s.across * 0.62, s.crowd[0], CROWD.field * k, s.deep * 0.62, s.sx, s.sz);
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
        const radius = length * (i % 2 === 0 ? 0.1 : 0.05);
        if (nb >= beams.instanceMatrix.count) break;   // a builder site with very many stages
        beams.setMatrixAt(nb, m4.compose(from, q4.setFromUnitVectors(down, dir), scale.set(radius, length, radius)));
        beams.setColorAt(nb++, col.copy(color).multiplyScalar(0.3 * k * (i % 2 === 0 ? 1 : 0.6)));
        if (i % 2 === 0) {
          // where it falls, on the ground and the audience, its light is pale; whoever stands in it lights up
          np = pool(np, from.x + dir.x * length, from.z + dir.z * length, radius * 1.3, s.crowd[i / 2 % 2], 0.9 * k, 2.5);
          nc = spot(crowdPools, nc, from.x + dir.x * length, from.z + dir.z * length, radius * 1.6, s.crowd[i / 2 % 2], CROWD.beam * k);
        }
      }
    }
    // only the part in use goes to the GPU: the buffers hold room for thousands
    for (const [mesh, n] of [[pools, np], [beams, nb], [halos, nh], [crowdPools, nc]]) {
      mesh.count = n;
      for (const [a, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3]]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * size); a.needsUpdate = n > 0; }
    }
    reaches.clearUpdateRanges(); reaches.addUpdateRange(0, np); reaches.needsUpdate = np > 0;
  }
  let mapLit = true;
  function update(dt) {
    renderer.info.reset();
    time += dt; skyUniforms.uTime.value = litUniforms.uLookTime.value = time;
    for (const s of stages) s.shown += (s.on - s.shown) * Math.min(1, dt * 2);
    sky.position.copy(camera.position); sky.scale.setScalar(camera.far * 0.9);
    if (!groundDrawn) drawGround();
    const animated = stages.some(s => s.shown > 0.001);
    const lk = animated ? "" : lightsGen + ":" + night.toFixed(3);
    if (!lk || lk !== lightsKey) {
      lightsKey = lk;
      placeLights();
      // the light map and the crowd map are drawn while anything is lit in them, and once more to clear them
      if (pools.count || mapLit) { drawMap(lightMap, lightScene, pools.count > 0); mapLit = pools.count > 0; }
      if (crowdPools.count || crowdLit) { drawMap(crowdMap, crowdScene, crowdPools.count > 0); crowdLit = crowdPools.count > 0; }
    }
    // after the maps: the first render after it asks for the shadow draws it, whatever scene that render is of
    fitShadow();
  }
  function drawMap(target, map, any) {
    const clear = renderer.getClearColor(col).getHex(), alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(target); renderer.setClearColor(0x000000, 0); renderer.clear();
    if (any) renderer.render(map, lightCam);
    renderer.setRenderTarget(null); renderer.setClearColor(clear, alpha);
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
    bloom.strength = (0.15 + night * 0.4) * smooth(DUSK, DUSK + 0.05, t);
    bloom.enabled = bloom.strength > 0.005;
    output.uniforms.uGrade.value.set(smooth(0.06, 0.18, t) * (1 - smooth(0.3, 0.4, t)) * (1 - wet), smooth(0.3, 0.5, t));
    output.uniforms.uPixel.value.set(camera.isPerspectiveCamera ? 1 / size.x : 0, 1 / size.y);
    // At ground level y = 0. Invert the part mapping (x, z, 1) to clip (x, y, w).
    const a = m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
    output.uniforms.uGround.value.set(a[0], a[8], a[12], a[1], a[9], a[13], a[3], a[11], a[15]).invert();
    composer.render();
  }

  setQuality(quality);
  setSite(1, 1);
  setTime(0);
  return look;
}
