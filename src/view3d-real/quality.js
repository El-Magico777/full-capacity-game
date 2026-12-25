// Which quality of the 3D view fits this computer: a guess before the first picture, and an eye on the pictures after it.
import * as THREE from "../../vendor/three.module.min.js";

// How long this video card takes for a million pixels of plain arithmetic, in milliseconds: the time for a small picture
// that is a lot of work, less the time for the same picture without the work, which is only the way to the card and back.
const SIZE = 512, WORK = 240, PATIENCE = 150;
// enough: a cost under which nothing better can come out, so it stops there.
export function probe(renderer, enough = 0) {
  const target = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: false }), scene = new THREE.Scene(), camera = new THREE.Camera(), pixel = new Uint8Array(4);
  const material = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { uTurn: { value: 0 }, uWork: { value: 0 } },
    vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `uniform float uTurn; uniform int uWork;
void main() {
  vec3 p = vec3(gl_FragCoord.xy * 0.01, uTurn);
  for (int i = 0; i < uWork; i++) p = fract(sin(p.yzx * 1.7 + p) * 43.7) + 0.3 * p.zxy;
  gl_FragColor = vec4(p, 1.0);
}` });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false; scene.add(mesh);
  const time = work => {
    material.uniforms.uTurn.value++; material.uniforms.uWork.value = work;
    const t0 = performance.now();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, 1, 1, pixel);   // waits until the card is done
    return performance.now() - t0;
  };
  renderer.setRenderTarget(target);
  time(0);   // waits for the shader
  let bare = Infinity, full = Infinity;
  const cost = () => Math.max(0, full - bare) / (SIZE * SIZE / 1e6);
  // the best of a number of times: a card that was asleep needs a while to wake up
  for (const t0 = performance.now(); performance.now() - t0 < PATIENCE && !(cost() < enough);) { bare = Math.min(bare, time(0)); full = Math.min(full, time(WORK)); }
  renderer.setRenderTarget(null);
  target.dispose(); material.dispose(); mesh.geometry.dispose();
  return cost();
}
// The most that may cost for the pixels of the view. A laptop with a Radeon 610M comes to 46 or more for 1.8 million, and
// draws the busy moment of Megafestival 8 times a second at high quality, 19 times at medium and 53 times at low.
const FAST = { high: 12, medium: 30 };
const PHONE = matchMedia("(pointer: coarse)").matches;   // its battery and heat do not allow high quality for long, whatever the card can do
export function fitting(renderer) {
  const area = innerWidth * innerHeight / 1e6, sharp = Math.min(devicePixelRatio, 1.5) ** 2, cost = probe(renderer, FAST.high / area / sharp) * area;
  return cost * sharp < FAST.high && !PHONE ? "high" : cost < FAST.medium ? "medium" : "low";
}

// Calls tooSlow when the view goes on under 26 pictures a second. Half of the pictures count, so a hitch does not, and
// neither does a time in which the page itself is what takes long: a lower quality would not help.
const LONG = 3000, SLOW = 38;
export function createWatch(tooSlow) {
  const gaps = [], work = [];
  let last = 0, total = 0;
  const reset = () => { gaps.length = work.length = 0; last = total = 0; };
  const middle = list => list.slice().sort((a, b) => a - b)[list.length >> 1];
  return {
    reset,
    idle() { last = 0; },   // nothing was drawn: the next picture follows no other
    drawn(now, spent) {
      if (last && now - last < 1000) { gaps.push(now - last); work.push(spent); total += now - last; }
      last = now;
      if (total < LONG) return;
      const gap = middle(gaps), page = middle(work);
      reset();
      if (gap > SLOW && page < gap / 2) tooSlow();
    },
  };
}
