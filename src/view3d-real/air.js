// The air and the contact between things, worked out at half size from the depth of the picture: how closed in a point
// is (ambient occlusion), and the light that the haze over the site catches from the lamps and the shows. Then both are
// laid over the picture.
import * as THREE from "../../vendor/three.module.min.js";
import { Pass, FullScreenQuad } from "../../vendor/addons/postprocessing/Pass.js";
import { SHOWS } from "./lamps.js";

const VERTEX = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const READ = `
uniform sampler2D tDepth; uniform mat4 uUnproject, uWorld; uniform vec2 uTexel; varying vec2 vUv;
vec3 viewAt(vec2 uv) { vec4 p = uUnproject * vec4(vec3(uv, texture2D(tDepth, uv).r) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
float dither(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;
export class AirPass extends Pass {
  constructor(look) {
    super();
    this.half = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.common = { tDepth: { value: null }, uUnproject: { value: new THREE.Matrix4() }, uWorld: { value: new THREE.Matrix4() }, uTexel: { value: new THREE.Vector2() } };
    this.gather = new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: VERTEX, depthTest: false, depthWrite: false,
      uniforms: { ...this.common, uScale: { value: 1 }, uLookMap: look.uLookMap, uLookBox: look.uLookBox, uLookNight: look.uLookNight, uLookTime: look.uLookTime, uShowPos: look.uShowPos, uShowColor: look.uShowColor, uShowCount: look.uShowCount },
      fragmentShader: READ + `
uniform float uScale, uLookNight, uLookTime; uniform sampler2D uLookMap; uniform vec4 uLookBox;
uniform vec4 uShowPos[${SHOWS}]; uniform vec3 uShowColor[${SHOWS}]; uniform int uShowCount;
void main() {
  // Sample the centre of the first depth pixel in each 2x2 block. On a pixel boundary
  // rounding can make two neighbours read the same depth and tilt the normal across a whole row.
  vec2 center = (gl_FragCoord.xy * 2.0 - 0.5) * uTexel;
  vec3 p = viewAt(center);
  vec3 dx = viewAt(center + vec2(uTexel.x, 0.0)) - p, dx2 = p - viewAt(center - vec2(uTexel.x, 0.0));
  vec3 dy = viewAt(center + vec2(0.0, uTexel.y)) - p, dy2 = p - viewAt(center - vec2(0.0, uTexel.y));
  vec3 n = normalize(cross(abs(dx.z) < abs(dx2.z) ? dx : dx2, abs(dy.z) < abs(dy2.z) ? dy : dy2));
  float noise = dither(gl_FragCoord.xy), shut = 0.0;
  float radius = 1.5, r = clamp(radius * uScale / max(-p.z, 0.1), 2.0 * uTexel.y, 0.09);
  for (int i = 0; i < 14; i++) {
    float a = (float(i) + noise) * 2.39996, k = sqrt((float(i) + 0.5) / 14.0);
    vec3 q = viewAt(center + vec2(cos(a) * uTexel.x / uTexel.y, sin(a)) * k * r) - p;
    float d = length(q) + 1e-4;
    shut += max(0.0, dot(q, n) / d - 0.12) * smoothstep(radius * 2.2, radius * 0.4, d);
  }
  float open = pow(max(0.0, 1.0 - shut / 14.0 * 2.1), 1.35);
  // the haze: light of the lamps in the lowest metres, along the way to what is seen
  vec3 eye = uWorld[3].xyz, to = (uWorld * vec4(p, 1.0)).xyz, dir = to - eye; float far = min(length(dir), 900.0); dir = normalize(dir);
  vec3 glow = vec3(0.0);
  if (uLookNight > 0.01 && dir.y < -0.001) {
    float t0 = max(0.0, (11.0 - eye.y) / dir.y), t1 = min(far, -eye.y / dir.y), step_ = max(0.0, t1 - t0) / 10.0;
    for (int i = 0; i < 10; i++) {
      vec3 q = eye + dir * (t0 + (float(i) + noise) * step_);
      vec2 uv = vec2((q.x - uLookBox.x) * uLookBox.z, 1.0 - (q.z - uLookBox.y) * uLookBox.w);
      if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) glow += texture2D(uLookMap, uv, 1.0).rgb * exp(-abs(q.y - 2.0) * 0.26) * min(step_, 4.0);
    }
    glow *= 0.0105;
    // each show lights the haze round its stage: the light of a point source along the whole way, in closed form
    for (int i = 0; i < uShowCount; i++) {
      vec3 s = uShowPos[i].xyz - eye; float b = dot(s, dir), h = sqrt(max(4.0, dot(s, s) - b * b));
      // Confine the haze to the rig. A light behind the crowd should not wash out the whole field.
      float mist = 1.0 - smoothstep(4.0, 22.0, length(s - dir * clamp(b, 0.0, far)));
      if (mist > 0.0) glow += uShowColor[i] * (atan((far - b) / h) + atan(b / h)) / h * (0.00016 * mist);
    }
  }
  gl_FragColor = vec4(glow, open);
}` }));
    this.lay = new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: VERTEX, depthTest: false, depthWrite: false, uniforms: { ...this.common, tDiffuse: { value: null }, tHalf: { value: this.half.texture } },
      fragmentShader: READ + `
uniform sampler2D tDiffuse, tHalf;
void main() {
  vec4 c = texture2D(tDiffuse, vUv); float z = viewAt(vUv).z, sum = 0.0001; vec4 a = vec4(0.0);
  for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
    vec2 uv = vUv + (vec2(x, y) + 0.5) * uTexel * 2.0; float w = 1.0 / (0.05 + abs(viewAt(uv).z - z) / max(1.0, -z * 0.02));
    a += texture2D(tHalf, uv) * w; sum += w;
  }
  a /= sum; float l = dot(c.rgb, vec3(0.3, 0.59, 0.11));
  gl_FragColor = vec4(c.rgb * mix(a.a, 1.0, smoothstep(0.7, 2.5, l)) + a.rgb, c.a);
}` }));
  }
  setSize(w, h) {
    // At fractional display scales WebGL drops the fractional part of the depth texture size.
    w = Math.floor(w); h = Math.floor(h);
    this.half.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    this.common.uTexel.value.set(1 / w, 1 / h);
  }
  render(renderer, write, read) {
    this.common.tDepth.value = read.depthTexture;
    this.common.uUnproject.value.copy(this.camera.projectionMatrixInverse); this.common.uWorld.value.copy(this.camera.matrixWorld);
    this.gather.material.uniforms.uScale.value = this.camera.isPerspectiveCamera ? this.camera.projectionMatrix.elements[5] / 2 : 0.02;
    renderer.setRenderTarget(this.half); this.gather.render(renderer);
    this.lay.material.uniforms.tDiffuse.value = read.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : write); this.lay.render(renderer);
  }
}
