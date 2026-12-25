// Reads a prop file of art/build_props.py (assets/props/<family>.glb) into Three.js geometries, one per mesh name:
//   const props = await loadProps("assets/props/tree.glb.gz");  // { tree_round: { geometry, glow: false }, ... }
// Each geometry has position, normal and a colour per vertex, in metres, +y up, the prop's front towards +z.
// Draw it with a material that has vertexColors: true; a mesh with glow: true is a light.
// Unpacked the files are plain glTF 2.0, so THREE.GLTFLoader reads them as well.
import * as THREE from "../../vendor/three.module.min.js";

const ARRAYS = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const WIDTH = { SCALAR: 1, VEC3: 3, VEC4: 4 };

// Fetches a URL, checks r.ok, aborts if no bytes arrive for timeout ms, and retries transient failures with backoff.
async function fetchOnce(url, timeout, kind) {
  const ac = typeof AbortController === "function" ? new AbortController() : null;
  let timer = null, timedOut = false;
  const bump = () => {
    if (!ac || !timeout) return;
    clearTimeout(timer);
    timer = setTimeout(() => { timedOut = true; ac.abort(); }, timeout);
  };
  bump();
  try {
    const res = await fetch(url, ac ? { signal: ac.signal } : undefined);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    if (res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader(), chunks = [];
      let total = 0;
      for (;;) {
        bump();
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value); total += value.byteLength;
      }
      clearTimeout(timer);
      if (kind === "blob") return new Blob(chunks, { type: res.headers?.get("content-type") || "" });
      const out = new Uint8Array(total);
      let at = 0;
      for (const c of chunks) { out.set(c, at); at += c.byteLength; }
      if (kind === "json") return JSON.parse(new TextDecoder().decode(out));
      return out.buffer;
    }
    const data = kind === "blob" ? await res.blob() : kind === "json" ? await res.json() : await res.arrayBuffer();
    clearTimeout(timer);
    return data;
  } catch (err) {
    clearTimeout(timer);
    if (timedOut) { const e = new Error(`Timed out loading ${url}`); e.timedOut = true; throw e; }
    throw err;
  }
}

export async function fetchOk(url, { retries = 3, timeout = 12000, kind = "bytes", retryTimeout = true } = {}) {
  let last;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try { return await fetchOnce(url, timeout, kind); }
    catch (err) {
      last = err;
      if ((err && err.timedOut && !retryTimeout) || attempt >= retries) throw err;
      await new Promise(done => setTimeout(done, 300 * (attempt + 1) ** 2));
    }
  }
  throw last;
}

// The bytes of a gzipped file. Hosts pack text for the way to the player, but not the files of models, so these are packed
// already. Some hosts send a .gz file so that the browser unpacks it; then there is nothing left to do here.
export async function unpacked(url, opts) {
  const bytes = await fetchOk(url, { kind: "bytes", ...opts });
  if (bytes.byteLength < 2) throw new Error(`Empty file: ${url}`);
  const [a, b] = new Uint8Array(bytes, 0, 2);
  if (a !== 0x1f || b !== 0x8b) return bytes;
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

export async function loadProps(url) {
  const bytes = await unpacked(url);
  const jsonLength = new DataView(bytes).getUint32(12, true);
  const gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, jsonLength)));
  const bin = 20 + jsonLength + 8;
  const attribute = i => {
    const a = gltf.accessors[i], view = gltf.bufferViews[a.bufferView], n = WIDTH[a.type];
    const array = new ARRAYS[a.componentType](bytes, bin + (view.byteOffset || 0) + (a.byteOffset || 0), a.count * n);
    return new THREE.BufferAttribute(array, n, !!a.normalized);
  };
  const props = {};
  for (const node of gltf.nodes) {
    const part = gltf.meshes[node.mesh].primitives[0], geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", attribute(part.attributes.POSITION));
    geometry.setAttribute("normal", attribute(part.attributes.NORMAL));
    geometry.setAttribute("color", attribute(part.attributes.COLOR_0));
    geometry.setIndex(attribute(part.indices));
    geometry.computeBoundingSphere();
    props[node.name] = { geometry, glow: gltf.materials[part.material].name === "glow" };
  }
  return props;
}
