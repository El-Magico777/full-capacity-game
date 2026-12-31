// All ponds, canals and the sea share one horizontal mirror. Only the solid structures by the water
// are on its layer. Set it before baking so they share the same geometry and lights as the main view.
import * as THREE from "../../vendor/three.module.min.js";

export const WATER_LEVEL = 0.05, REFLECTED = 3, REFLECTED_PEOPLE = 4, REFLECTION_REACH = 65;

export function reflect(root) {
  root.traverse(o => {
    if (o.isMesh && o.layers.isEnabled(0) && !o.material.transparent) o.layers.enable(REFLECTED);
  });
}

// Keep one draw per material in the main view. Put the reflected instances or triangles first so
// the mirror can draw just that prefix of the same buffer.
export function packReflection(mesh, parts) {
  let n = 0, indices = 0;
  for (let i = 0; i < parts.length; i++) {
    const o = parts[i];
    if (!o.layers.isEnabled(REFLECTED)) continue;
    parts[i] = parts[n]; parts[n++] = o;
    indices += o.geometry.index?.count ?? o.geometry.attributes.position.count;
  }
  if (!n) return;
  mesh.layers.enable(REFLECTED);
  if (n < parts.length) mesh.userData.reflected = mesh.isInstancedMesh ? n : indices;
}

const flip = new THREE.Matrix4().makeScale(1, -1, 1).setPosition(0, 2 * WATER_LEVEL, 0), down = new THREE.Vector3(1, -1, 1);
const shore = new THREE.Plane(new THREE.Vector3(0, 1, 0), -WATER_LEVEL), plane = new THREE.Plane();
const clip = new THREE.Vector4(), far = new THREE.Vector4();

export function mirrorView(camera, eye) {
  // Reflect the camera, reversing its up axis to keep front faces facing forwards. The map camera
  // can be off centre, so its vertical offset must follow the flip too.
  eye.matrixAutoUpdate = false;
  eye.matrix.multiplyMatrices(flip, camera.matrixWorld).scale(down);
  eye.updateMatrixWorld(true);
  const p = eye.projectionMatrix.copy(camera.projectionMatrix).elements;
  p[9] *= -1;
  // Use the surface as the near plane. This cuts the hull at the waterline even at a grazing angle.
  plane.copy(shore).applyMatrix4(eye.matrixWorldInverse);
  clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
  // Unproject the far corner opposite the plane, undoing the same vertical flip.
  far.set(Math.sign(clip.x), -Math.sign(clip.y), 1, 1).applyMatrix4(camera.projectionMatrixInverse);
  far.y *= -1;
  clip.multiplyScalar(2 / clip.dot(far));
  p[2] = clip.x; p[6] = clip.y; p[10] = clip.z + 1; p[14] = clip.w;
  eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
}

export function createReflection(renderer, scene, sun, hemi, uniforms) {
  const eye = new THREE.PerspectiveCamera(), target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  eye.layers.set(REFLECTED);
  sun.layers.enable(REFLECTED); hemi.layers.enable(REFLECTED);
  uniforms.uReflection = { value: null };
  uniforms.uReflecting = { value: false };

  const water = [], batches = [], frustum = new THREE.Frustum(), vp = new THREE.Matrix4();
  function setWater(list) {
    water.length = batches.length = 0;
    if (!list.length) return;
    let any = false;
    scene.traverseVisible(o => {
      if (!o.isMesh || !o.layers.isEnabled(REFLECTED)) return;
      any = true;
      if (o.userData.reflected) {
        const range = o.isInstancedMesh ? o : o.geometry.drawRange;
        batches.push({ range, full: range.count, reflected: o.userData.reflected });
      }
    });
    if (!any) return;
    for (const w of list) {
      const box = new THREE.Box3();
      if (w.kind === "rect") {
        box.min.set(w.x0, WATER_LEVEL, w.y0); box.max.set(w.x1, WATER_LEVEL, w.y1);
      } else {
        box.min.set(w.x - w.rx, WATER_LEVEL, w.y - w.ry); box.max.set(w.x + w.rx, WATER_LEVEL, w.y + w.ry);
      }
      water.push(box);
    }
  }

  const size = new THREE.Vector2(), clear = new THREE.Color();
  const bounds = new THREE.Box3(), corner = new THREE.Vector3();
  function draw(camera) {
    uniforms.uReflecting.value = false;
    if (!water.length || !camera.isPerspectiveCamera) return;
    frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    // A long canal can pass every frustum plane test and still lie entirely beside the view.
    // Test the other two axes too, using the corners of the view where they meet the water.
    bounds.makeEmpty();
    for (let x = -1; x <= 1; x += 2) for (let y = -1; y <= 1; y += 2) {
      corner.set(x, y, 1).unproject(camera);
      if (corner.y < WATER_LEVEL) corner.lerp(camera.position, (WATER_LEVEL - corner.y) / (camera.position.y - corner.y));
      corner.y = WATER_LEVEL;
      bounds.expandByPoint(corner);
    }
    if (!water.some(box => bounds.intersectsBox(box) && frustum.intersectsBox(box))) return;

    // Up close, the moving sprites include the people on the bridge or ferry. Never draw the audience twice.
    if (camera.position.y < REFLECTION_REACH) eye.layers.enable(REFLECTED_PEOPLE); else eye.layers.disable(REFLECTED_PEOPLE);
    mirrorView(camera, eye);

    renderer.getSize(size);
    const scale = Math.min(0.35, 640 / Math.max(size.x, size.y));
    target.setSize(Math.max(1, Math.round(size.x * scale)), Math.max(1, Math.round(size.y * scale)));
    const alpha = renderer.getClearAlpha(), previous = renderer.getRenderTarget();
    renderer.getClearColor(clear);
    renderer.setRenderTarget(target); renderer.setClearColor(0, 0);
    for (const b of batches) b.range.count = b.reflected;
    try { renderer.render(scene, eye); }
    finally {
      for (const b of batches) b.range.count = b.full;
      renderer.setRenderTarget(previous); renderer.setClearColor(clear, alpha);
    }
    uniforms.uReflection.value = target.texture;
    uniforms.uReflecting.value = true;
  }
  return { setWater, draw };
}
