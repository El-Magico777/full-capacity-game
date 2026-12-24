// The visitors in 3D: the figures of art/render_visitors.py, exported by art/export_visitor_3d.py. Per style and level
// of detail there is an indexed mesh, and a vertex animation texture with the position and normal of every vertex in
// each pose (a column per vertex, a row per pose: 16 moments of the walk, standing, an arm raised). The vertex shader
// plays the poses. Each figure carries iA (x, height, z, heading) and iB (walk phase 0..1, how much it walks, how far
// its arm is up, a seed that picks its colours and size). One draw call per style and level.
// Whoever walks in a tunnel is drawn through the ground: a pale, see-through figure that no wall or roof hides.
import * as THREE from "../../vendor/three.module.min.js";

const LEVELS = 3, MAX_BUCKET = 30000, MAX_FAR = 100000, MAX_XRAY = 4000, INIT_BUCKET = 256, INIT_XRAY = 64;

// Compact 28-triangle figure silhouette (legs, torso, head) for overview distances (>160 m)
// where each visitor is only 1-4 pixels tall. Uses the same palette and night lighting, without VAT fetches.
function buildFarGeometry() {
  const pos = [], nrm = [], look = [], idx = [];
  const face = (a, b, c, d, nx, ny, nz, slot) => {
    const base = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    for (let k = 0; k < 4; k++) { nrm.push(nx, ny, nz); look.push(0, 0, 0, slot); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const box = (hw, hd, y0, y1, sideSlot, topSlot) => {
    face([-hw, y0, hd], [hw, y0, hd], [hw, y1, hd], [-hw, y1, hd], 0, 0, 1, sideSlot);
    face([hw, y0, -hd], [-hw, y0, -hd], [-hw, y1, -hd], [hw, y1, -hd], 0, 0, -1, sideSlot);
    face([-hw, y0, -hd], [-hw, y0, hd], [-hw, y1, hd], [-hw, y1, -hd], -1, 0, 0, sideSlot);
    face([hw, y0, hd], [hw, y0, -hd], [hw, y1, -hd], [hw, y1, hd], 1, 0, 0, sideSlot);
    if (topSlot) face([-hw, y1, hd], [hw, y1, hd], [hw, y1, -hd], [-hw, y1, -hd], 0, 1, 0, topSlot);
  };
  box(0.17, 0.11, 0.0, 0.84, 2, 0);     // trousers
  box(0.23, 0.13, 0.84, 1.44, 1, 1);    // shirt + shoulders
  box(0.12, 0.12, 1.44, 1.72, 3, 4);    // skin + hair
  return {
    index: new Uint16Array(idx),
    position: new Float32Array(pos),
    normal: new Float32Array(nrm),
    look: new Uint8Array(look),
  };
}

export async function loadFigures(scene) {
  const [FIG, bytes] = await Promise.all([fetch("assets/figures/visitors.json").then(r => r.json()), fetch("assets/figures/visitors.bin").then(r => r.arrayBuffer())]);
  const STYLES = FIG.types.length;
  const head = `
uniform highp sampler2D uPos;
uniform highp sampler2D uNrm;
uniform int uColumn;
uniform vec3 uShirt[12], uTrousers[12], uSkin[12], uHair[12];
attribute vec4 iA;
attribute vec4 iB;
attribute vec4 aLook;
varying float vFar;
vec3 vatPose(highp sampler2D t) {
  int v = gl_VertexID + uColumn;
  vec3 walk = vec3(0.0);
  if (iB.y > 0.001) {
    float f = iB.x * ${FIG.walk}.0; int f0 = int(f) % ${FIG.walk};
    walk = mix(texelFetch(t, ivec2(v, f0), 0).xyz, texelFetch(t, ivec2(v, (f0 + 1) % ${FIG.walk}), 0).xyz, fract(f));
  }
  vec3 pose = walk;
  if (iB.y <= 0.999) {
    vec3 stand = texelFetch(t, ivec2(v, ${FIG.stand}), 0).xyz;
    if (iB.z > 0.001) stand = mix(stand, texelFetch(t, ivec2(v, ${FIG.cheer}), 0).xyz, iB.z);
    pose = iB.y > 0.001 ? mix(stand, walk, iB.y) : stand;
  }
  return pose;
}
vec3 vatTurn(vec3 p) { float c = cos(iA.w), s = sin(iA.w); return vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c); }
`;
  const placeIt = "vec3 transformed = vatTurn(vatPose(uPos)) * (0.96 + fract(iB.w * 13.1) * 0.08) + iA.xyz;";
  const colorIt = `
  int slot = int(aLook.a * 255.0 + 0.5);
  vColor = slot == 1 ? uShirt[int(iB.w * 12.0)] : slot == 2 ? uTrousers[int(fract(iB.w * 53.7) * 12.0)]
    : slot == 3 ? uSkin[int(fract(iB.w * 29.3) * 12.0)] : slot == 4 ? uHair[int(fract(iB.w * 71.9) * 12.0)] : pow(aLook.rgb, vec3(2.2));
  // from afar the brightest clothes and the glow at night are tempered, so a crowd reads as a flow, not as speckles
  vFar = smoothstep(45.0, 160.0, distance(iA.xyz, cameraPosition));
  vColor = mix(vColor, vec3(dot(vColor, vec3(0.3, 0.59, 0.11))), 0.35 * vFar);
  vColor *= 1.0 - 0.3 * vFar * smoothstep(0.3, 0.8, max(vColor.r, max(vColor.g, vColor.b)));`;
  const palette = {};
  for (const [slot, name] of [["shirt", "uShirt"], ["trousers", "uTrousers"], ["skin", "uSkin"], ["hair", "uHair"]]) palette[name] = { value: FIG.palette[slot].map(h => new THREE.Color("#" + h)) };
  // how bright the figures are lit at night beyond the scene's lights, so a crowd stays readable after dark
  const glow = { value: 0 };
  const buckets = [], xray = [], behind = [];
  // An earlier attempt that walks along (see ghosts in view3d.js): light blue and see-through, the head lighter than the
  // shoulders so that a jam stays a crowd of people. It never covers a visitor of this evening, and in a tunnel it shows
  // through the ground. Lamps do not light it, so it dims after dark to stay behind the crowd.
  // ghostNear: per style, then the same below the ground; ghostFar: the far figure, and below.
  const ghostNear = [], ghostFar = [];
  const ghostMaterial = (below, opacity) => new THREE.MeshBasicMaterial({
    color: 0xa9d3ec, vertexColors: true, transparent: true, opacity, depthTest: !below, depthWrite: !below,
    stencilWrite: true, stencilWriteMask: 0, stencilFuncMask: 3, stencilRef: 2, stencilFunc: THREE.NotEqualStencilFunc,
  });
  const ghostShade = up => `
  int slot = int(aLook.a * 255.0 + 0.5);
  vColor = vec3((slot > 2 ? 1.0 : slot == 1 ? 0.6 : 0.4) * (0.8 + 0.2 * ${up}) * (1.0 - 0.6 * uGlow));`;
  const bucket = (type, pos, nrm, lv, level, see) => {
    const uniforms = { uPos: { value: pos }, uNrm: { value: nrm }, uColumn: { value: lv.column }, uGlow: glow, ...palette };
    const place = sh => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>" + head).replace("#include <begin_vertex>", placeIt);
    };
    // Only on a walking line that runs behind solid scenery. Visible visitors
    // have already reserved their pixels; the first hidden body takes the
    // sample back from the line. Never accumulate a bright mass under a roof.
    const cutaway = see === "behind", ghost = see === "ghost" || see === "ghost below";
    const material = ghost ? ghostMaterial(see !== "ghost", 0.55) : cutaway
      ? new THREE.MeshBasicMaterial({
        vertexColors: true, transparent: true, opacity: 0.81, fog: false, depthWrite: false, depthFunc: THREE.GreaterDepth,
        stencilWrite: true, stencilWriteMask: 3, stencilFuncMask: 3, stencilRef: 1,
        stencilFunc: THREE.EqualStencilFunc, stencilZPass: THREE.IncrementStencilOp,
      })
      : see
      ? new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false, color: 0xcfe6ff })
      // Keep visible people clear of the walking-lines overlay. Only the
      // samples that pass the depth test reserve a bit, not people behind roofs.
      : new THREE.MeshLambertMaterial({
        vertexColors: true, stencilWrite: true, stencilWriteMask: 3,
        stencilRef: 2, stencilZPass: THREE.ReplaceStencilOp,
      });
    const shade = ghost ? ghostShade("(vatPose(uNrm).y * 2.0 - 1.0)") : cutaway ? colorIt + "\nvColor = 0.61 * vColor + vec3(0.048, 0.055, 0.066);" : colorIt;
    if (cutaway || ghost) material.customProgramCacheKey = () => cutaway ? "walker-behind-roof" : "walker-ghost";
    material.onBeforeCompile = sh => {
      place(sh);
      sh.vertexShader = sh.vertexShader.replace("#include <beginnormal_vertex>", "vec3 objectNormal = vatTurn(vatPose(uNrm) * 2.0 - 1.0);").replace("#include <color_vertex>", shade);
      if (ghost) sh.vertexShader = "uniform float uGlow;\n" + sh.vertexShader;
      if (!see) sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uGlow;\nvarying float vFar;")
        .replace("#include <opaque_fragment>", "outgoingLight += diffuseColor.rgb * uGlow * (1.0 - 0.6 * vFar);\n#include <opaque_fragment>");
    };
    const g = new THREE.InstancedBufferGeometry(), size = see ? INIT_XRAY : INIT_BUCKET, max = see ? MAX_XRAY : MAX_BUCKET;
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes, lv.index, lv.triangles * 3), 1));
    g.setAttribute("aLook", new THREE.BufferAttribute(new Uint8Array(bytes, lv.look, lv.vertices * 4), 4, true));
    const a = new THREE.InstancedBufferAttribute(new Float32Array(size * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const b = new THREE.InstancedBufferAttribute(new Float32Array(size * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("iA", a); g.setAttribute("iB", b);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    const mesh = new THREE.Mesh(g, material);
    mesh.frustumCulled = false;
    if (see) mesh.renderOrder = ghost ? 2 : cutaway ? 9.5 : 10;
    else {
      mesh.renderOrder = 1; // read the opaque site's depth before reserving samples
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      depth.onBeforeCompile = place;
      mesh.customDepthMaterial = depth; mesh.receiveShadow = true; mesh.castShadow = level === 0;
    }
    scene.add(mesh);
    return { mesh, a: a.array, b: b.array, n: 0, size, max, level, height: type.height };
  };
  for (const type of FIG.types) {
    const pos = new THREE.DataTexture(new Uint16Array(bytes, type.position, type.width * FIG.rows * 4), type.width, FIG.rows, THREE.RGBAFormat, THREE.HalfFloatType);
    const nrm = new THREE.DataTexture(new Uint8Array(bytes, type.normal, type.width * FIG.rows * 4), type.width, FIG.rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    pos.needsUpdate = nrm.needsUpdate = true;
    type.levels.forEach((lv, level) => buckets.push(bucket(type, pos, nrm, lv, level, false)));
    xray.push(bucket(type, pos, nrm, type.levels[1], 1, true));
    behind.push(bucket(type, pos, nrm, type.levels[2], 2, "behind"));
    for (const [k, see] of ["ghost", "ghost below"].entries()) ghostNear[k * STYLES + xray.length - 1] = bucket(type, pos, nrm, type.levels[2], 2, see);
  }

  // Far LOD (level 3): one shared draw call for moving overview figures, and one cached draw call for static standing crowds.
  const farGeo = buildFarGeometry();
  const farHead = `
uniform vec3 uShirt[12], uTrousers[12], uSkin[12], uHair[12];
attribute vec4 iA;
attribute vec4 iB;
attribute vec4 aLook;
varying float vFar;
vec3 vatTurn(vec3 p) { float c = cos(iA.w), s = sin(iA.w); return vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c); }
`;
  const farPlace = "vec3 transformed = vatTurn(position) * (0.96 + fract(iB.w * 13.1) * 0.08) + iA.xyz;";
  const farMaterial = () => {
    const material = new THREE.MeshLambertMaterial({
      vertexColors: true, stencilWrite: true, stencilWriteMask: 3,
      stencilRef: 2, stencilZPass: THREE.ReplaceStencilOp,
    });
    material.customProgramCacheKey = () => "walker-far-lod";
    material.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, { uGlow: glow, ...palette });
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>" + farHead)
        .replace("#include <beginnormal_vertex>", "vec3 objectNormal = vatTurn(normal);")
        .replace("#include <begin_vertex>", farPlace)
        .replace("#include <color_vertex>", colorIt);
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uGlow;\nvarying float vFar;")
        .replace("#include <opaque_fragment>", "outgoingLight += diffuseColor.rgb * uGlow * (1.0 - 0.6 * vFar);\n#include <opaque_fragment>");
    };
    return material;
  };
  const farGhost = below => {
    const material = ghostMaterial(below, 0.7);
    material.customProgramCacheKey = () => "walker-ghost-far";
    material.onBeforeCompile = sh => {
      sh.uniforms.uGlow = glow;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uGlow;" + farHead)
        .replace("#include <begin_vertex>", farPlace)
        .replace("#include <color_vertex>", ghostShade("normal.y"));
    };
    return material;
  };
  const makeFarBucket = material => {
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(new THREE.BufferAttribute(farGeo.index, 1));
    g.setAttribute("position", new THREE.BufferAttribute(farGeo.position, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(farGeo.normal, 3));
    g.setAttribute("aLook", new THREE.BufferAttribute(farGeo.look, 4, true));
    const a = new THREE.InstancedBufferAttribute(new Float32Array(INIT_BUCKET * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const b = new THREE.InstancedBufferAttribute(new Float32Array(INIT_BUCKET * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("iA", a); g.setAttribute("iB", b);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    const mesh = new THREE.Mesh(g, material);
    mesh.frustumCulled = false; mesh.renderOrder = 1; mesh.receiveShadow = true; mesh.castShadow = false; mesh.visible = false;
    scene.add(mesh);
    return { mesh, a: a.array, b: b.array, n: 0, size: INIT_BUCKET, max: MAX_FAR, level: 3, height: 1 };
  };
  const far = makeFarBucket(farMaterial()), farStatic = makeFarBucket(farMaterial());
  buckets.push(far, farStatic);
  for (const below of [false, true]) ghostFar.push(makeFarBucket(farGhost(below)));
  for (const { mesh } of ghostFar) { mesh.renderOrder = 2; mesh.receiveShadow = false; }
  const ghosts = [...ghostNear, ...ghostFar];

  // One soft footprint per nearby visitor, also when the moon's shadow map is static.
  let feet = new THREE.InstancedBufferAttribute(new Float32Array(INIT_BUCKET * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const patches = new THREE.InstancedBufferGeometry();
  patches.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, -1, -1, 0, 1, 1, 0, 1, 1, 0, -1], 3));
  patches.setIndex([0, 1, 2, 0, 2, 3]);
  patches.setAttribute("feet", feet);
  function growBucket(b) {
    const next = Math.min(b.max, b.size * 2), g = b.mesh.geometry;
    const na = new Float32Array(next * 4), nb = new Float32Array(next * 4);
    na.set(b.a); nb.set(b.b);
    b.a = na; b.b = nb; b.size = next;
    // Release the old GPU buffers and Three.js's cached instance limit before rebinding.
    g.dispose();
    g.setAttribute("iA", new THREE.InstancedBufferAttribute(na, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("iB", new THREE.InstancedBufferAttribute(nb, 4).setUsage(THREE.DynamicDrawUsage));
  }
  function growFeet() {
    const next = Math.min(MAX_BUCKET, feet.count * 2), nf = new Float32Array(next * 3);
    nf.set(feet.array);
    feet = new THREE.InstancedBufferAttribute(nf, 3).setUsage(THREE.DynamicDrawUsage);
    patches.dispose();
    patches.setAttribute("feet", feet);
  }
  const shadows = new THREE.Mesh(patches, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: `
      attribute vec3 feet;
      varying vec2 offset;
      varying float shade;
      void main() {
        offset = position.xz;
        shade = 0.42 * (1.0 - smoothstep(25.0, 55.0, distance(cameraPosition, feet)));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(feet + 0.52 * position, 1.0);
      }`,
    fragmentShader: `
      varying vec2 offset;
      varying float shade;
      void main() {
        float a = max(0.0, 1.0 - dot(offset, offset));
        gl_FragColor = vec4(0.0, 0.0, 0.0, shade * a * a);
      }`,
  }));
  shadows.visible = shadows.frustumCulled = false;
  scene.add(shadows);
  const drawn = [0, 0, 0, 0], planes = new Float64Array(24), frustum = new THREE.Frustum(), viewProjection = new THREE.Matrix4();
  let eyeX = 0, eyeY = 0, eyeZ = 0, near2 = 0, mid2 = 0, far2 = Infinity, farDist = Infinity;
  let staticActive = false, staticDirty = false, staticCount = 0;
  return {
    drawn, glow, buckets,
    get count() { return drawn[0] + drawn[1] + drawn[2] + drawn[3] + (staticActive ? staticCount : 0); },
    get farDist() { return farDist; },
    // Near the camera the full figure, further away coarser ones, from these distances (m).
    setDetail(near, mid, farD = Infinity) { near2 = near * near; mid2 = mid * mid; farDist = farD; far2 = farD * farD; },
    setShadows(on) { for (const b of buckets) b.mesh.castShadow = on && b.level === 0; },
    begin(camera) {
      drawn.fill(0);
      patches.instanceCount = 0;
      for (const b of buckets) if (b !== farStatic) b.n = 0;
      for (const b of xray) b.n = 0;
      for (const b of behind) b.n = 0;
      for (const b of ghosts) b.n = 0;
      staticActive = false;
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      frustum.planes.forEach((p, i) => { planes.set([p.normal.x, p.normal.y, p.normal.z, p.constant], i * 4); });
      ({ x: eyeX, y: eyeY, z: eyeZ } = camera.position);
    },
    // Reuse or rebuild the cached far-LOD static standing buffer (0 ms CPU when standing crowd hasn't changed).
    useStaticStanding(dirty, fillFn) {
      staticActive = true;
      if (!dirty) return;
      farStatic.n = 0;
      fillFn((x, z, y, heading, seed) => {
        if (farStatic.n >= farStatic.size) { if (farStatic.size >= farStatic.max) return; growBucket(farStatic); }
        const o = farStatic.n++ * 4, A = farStatic.a, B = farStatic.b;
        A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = heading;
        B[o] = 0; B[o + 1] = 0; B[o + 2] = 0; B[o + 3] = seed;
      });
      staticCount = farStatic.n;
      staticDirty = true;
    },
    visible(x, y, z, r = 1.2) {
      for (let i = 0; i < 24; i += 4) if (planes[i] * x + planes[i + 1] * (y + 0.9) + planes[i + 2] * z + planes[i + 3] < -r) return false;
      return true;
    },
    // One figure: where it stands (x, z on the map, y its height), where it faces, its seed, how far it has walked (m),
    // how much it walks (0 standing, 1 a full stride), how far its arm is up, and whether it is under the ground.
    add(x, z, y, heading, seed, walked, walk, cheer, under, culled, reveal) {
      if (!culled) for (let i = 0; i < 24; i += 4) if (planes[i] * x + planes[i + 1] * (y + 0.9) + planes[i + 2] * z + planes[i + 3] < -1.2) return;
      const dx = x - eyeX, dy = y - eyeY, dz = z - eyeZ, d2 = dx * dx + dy * dy + dz * dz;
      if (!under && !reveal && d2 >= far2) {
        if (far.n >= far.size) { if (far.size >= far.max) return; growBucket(far); }
        const o = far.n++ * 4, A = far.a, B = far.b;
        A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = heading;
        B[o] = 0; B[o + 1] = 0; B[o + 2] = 0; B[o + 3] = seed;
        drawn[3]++;
        return;
      }
      const level = d2 < near2 ? 0 : d2 < mid2 ? 1 : 2;
      const style = Math.floor(seed * 97.1 % 1 * STYLES), b = under ? xray[style] : buckets[style * LEVELS + level];
      if (b.n >= b.size) { if (b.size >= b.max) return; growBucket(b); }
      // Just above the gravel. Skip tunnels and elevated decks where the floor slopes.
      if (!under && y === 0 && d2 < 55 * 55) {
        if (patches.instanceCount >= feet.count && feet.count < MAX_BUCKET) growFeet();
        if (patches.instanceCount < feet.count) feet.setXYZ(patches.instanceCount++, x, 0.052, z);
      }
      // At overview distance a tiny standing weight-shift is sub-pixel: skip the walk VAT fetches in the vertex shader.
      const w = level === 2 && walk <= 0.06 ? 0 : walk;
      // one walk cycle is two steps: 1.16 m for a figure of height 1 in render_visitors.py
      const cycle = walked / (1.16 * b.height * (0.96 + seed * 13.1 % 1 * 0.08)) + seed;
      const o = b.n++ * 4, A = b.a, B = b.b;
      A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = heading;
      B[o] = cycle - Math.floor(cycle); B[o + 1] = w; B[o + 2] = cheer; B[o + 3] = seed;
      drawn[level]++;
      if (reveal && !under) {
        const c = behind[style];
        if (c.n >= c.size) { if (c.size >= c.max) return; growBucket(c); }
        const offset = c.n++ * 4;
        for (let i = 0; i < 4; i++) { c.a[offset + i] = A[o + i]; c.b[offset + i] = B[o + i]; }
      }
    },
    // One figure of an earlier attempt that walks along, as in add.
    addGhost(x, z, y, heading, seed, walked, walk, under) {
      if (!this.visible(x, y, z)) return;
      const dx = x - eyeX, dy = y - eyeY, dz = z - eyeZ, close = dx * dx + dy * dy + dz * dz < mid2, below = under ? 1 : 0;
      const b = close ? ghostNear[below * STYLES + Math.floor(seed * 97.1 % 1 * STYLES)] : ghostFar[below];
      if (b.n >= b.size) { if (b.size >= b.max) return; growBucket(b); }
      const o = b.n++ * 4, A = b.a, B = b.b, cycle = walked / (1.16 * b.height) + seed;
      A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = heading;
      B[o] = cycle - Math.floor(cycle); B[o + 1] = walk; B[o + 3] = seed;
    },
    end() {
      shadows.visible = patches.instanceCount > 0;
      if (shadows.visible) {
        feet.clearUpdateRanges(); feet.addUpdateRange(0, patches.instanceCount * 3); feet.needsUpdate = true;
      }
      for (const b of [...buckets, ...xray, ...behind, ...ghosts]) {
        if (b === farStatic) {
          b.mesh.visible = staticActive && staticCount > 0;
          b.mesh.geometry.instanceCount = staticCount;
          if (staticDirty) {
            staticDirty = false;
            for (const name of ["iA", "iB"]) { const at = b.mesh.geometry.attributes[name]; at.clearUpdateRanges(); at.addUpdateRange(0, staticCount * 4); at.needsUpdate = staticCount > 0; }
          }
          continue;
        }
        const { mesh, n } = b;
        if (!n && !mesh.visible) continue;
        mesh.visible = n > 0; mesh.geometry.instanceCount = n;
        for (const name of ["iA", "iB"]) { const at = mesh.geometry.attributes[name]; at.clearUpdateRanges(); at.addUpdateRange(0, n * 4); at.needsUpdate = n > 0; }
      }
    },
  };
}
