// What lies round the site, past its fence, so a site does not float as a plate in a meadow: the water running on out
// of sight; round a city the ring street and the blocks of the town; at a beach the sea with its surf, the promenade
// and the town behind it; at a harbour the quay and its stacks of containers; round a site on grass the country, with
// fields, woods and a road from every entrance, as the scenery of the site has them (terrains.js).
// Built once per terrain with the ground (buildGround in site.js), into its part: flat ground
// merged per material and the blocks of props.js, none of it moving, so it costs nothing per frame. A beach has the
// sea to the north and the promenade to the south.
import * as THREE from "../../vendor/three.module.min.js";
import * as P from "./props.js";


const FAR = 700;                    // how far water and rails run on past the edge: well into the haze
const RING = 16, OUT = 230;         // the ring street round a city, and how far its blocks reach beyond it

// The terrain's water with each rect that reaches an edge carried on past it, out of sight. A beach's creek ends at
// the promenade.
export function waterOn(terrain) {
  const beach = terrain.ground === "beach", basin = terrain.scenery?.basin;
  return [...terrain.water, ...(basin ? [{ kind: "rect", ...basin }] : [])].map(w => w.kind !== "rect" ? w : {
    ...w, x0: w.x0 <= 0 ? -FAR : w.x0, x1: w.x1 >= W ? W + FAR : w.x1, y0: w.y0 <= 0 ? -FAR : w.y0, y1: w.y1 >= H && !beach ? H + FAR : w.y1,
  });
}
// The terrain's buildings, with each railway (an embankment or a yard) that reaches an edge carried on past it.
export function wallsOn(terrain) {
  return (terrain.walls || []).map(w => w.look !== "rail" && w.look !== "embankment" ? w : { ...w, y0: w.y0 <= 6 ? -FAR : w.y0, y1: w.y1 >= H - 6 ? H + FAR : w.y1 });
}
const crosses = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

// s: the ground's part; F: the ground materials; water: waterOn(terrain). Adds to s.trees where trees stand outside,
// and to s.bare the roads and what stands by them, where the trees of the site (site.js) must not stand.
export function surround(terrain, s, F, water) {
  const R = rng(terrain.id.length * 104729 + 7), { woods = 0.22, fields = 0.4, orchard, crops, bulbs, sights = [] } = terrain.scenery || {}, crop = crops ? crops.map(hex => P.colored(hex)) : CROPS;
  for (const o of sights) { s.addReflected(at(P.SIGHTS[o.kind](o.x1 - o.x0, o.y1 - o.y0), o.x0, o.y0)); s.bare.push(o); }
  // what must stay open outside: the water with a quay street along it, and the railways
  const open = water.filter(w => w.kind === "rect").map(w => ({ x0: w.x0 - 9, y0: w.y0 - 9, x1: w.x1 + 9, y1: w.y1 + 9 }));
  // railways run on past the edge too, as a yard or on their embankment
  const on = wallsOn(terrain);
  (terrain.walls || []).forEach((w, i) => {
    if (w.look !== "rail" && w.look !== "embankment") return;
    const o = on[i];
    open.push({ x0: w.x0 - 3, y0: o.y0, x1: w.x1 + 3, y1: o.y1 });
    for (const [y0, y1] of [[o.y0, w.y0], [w.y1, o.y1]]) {
      if (y1 - y0 < 1) continue;
      const made = w.look === "rail" ? P.railYard(w.x1 - w.x0, y1 - y0) : P.landmark("embankment", w.x1 - w.x0, y1 - y0, P.EMBANKMENT, 0, 1);
      made.position.x += w.x0; made.position.z += y0;
      s.add(made);
    }
  });
  if (terrain.ground === "city") city();
  else if (terrain.ground === "beach") beach();
  else country();
  // along water outside the site, a row of trees on each bank
  if (terrain.ground !== "beach" && terrain.ground !== "harbour") for (const w of water) {
    if (w.kind !== "rect") continue;
    const alongX = w.x1 - w.x0 > w.y1 - w.y0, gap = terrain.ground === "city" ? 6 : 4.5;
    for (let t = (alongX ? w.x0 : w.y0) + 4; t < (alongX ? w.x1 : w.y1); t += 9) for (const side of [-1, 1]) {
      const x = alongX ? t : side < 0 ? w.x0 - gap : w.x1 + gap, y = alongX ? (side < 0 ? w.y0 - gap : w.y1 + gap) : t;
      if ((x < -RING - 2 || x > W + RING + 2 || y < -RING - 2 || y > H + RING + 2) && Math.max(Math.abs(x - W / 2) - W / 2, Math.abs(y - H / 2) - H / 2) < OUT) s.trees.push([x, y, 2, 7.5 + R() * 2, 0]);
    }
  }

  // ---------- a town round the site ----------
  function city() {
    // the ring street: pavement, road with a dashed middle line, pavement; over the water as a flat bridge
    band(F.pavement, 0.06, 0, 4); band(F.asphalt, 0.06, 4, 12); band(F.pavement, 0.06, 12, RING);
    band(F.kerb, 0.065, 3.85, 4.15); band(F.kerb, 0.065, 11.85, 12.15);
    lines(8, 0.07);
    parapets(0, RING);
    // a lamp every 20 m along the outer pavement, a tree between every other pair
    loop(13.5, 20, (x, y, k) => k % 2 ? s.trees.push([x, y, 1.8, 7 + R() * 1.5, 0]) : s.add(at(P.lampPost(), x, y)));
    // in winter, strings of lights across the ring street every 12 m, on poles at both kerbs
    if (terrain.winter) for (const [x0, y0, x1, y1, nx, ny] of [[0, 0, W, 0, 0, -1], [W, 0, W, H, 1, 0], [0, H, W, H, 0, 1], [0, 0, 0, H, -1, 0]]) {
      const l = Math.hypot(x1 - x0, y1 - y0);
      for (let t = 6; t < l - 3; t += 12) {
        const x = x0 + (x1 - x0) * t / l + nx * 2.5, y = y0 + (y1 - y0) * t / l + ny * 2.5, ex = x + nx * 11, ey = y + ny * 11;
        if (open.some(o => Math.max(x, ex) > o.x0 && Math.min(x, ex) < o.x1 && Math.max(y, ey) > o.y0 && Math.min(y, ey) < o.y1)) continue;
        const g = P.garland(11, 5.6, 5.6, 0.7);
        g.position.set(x, 0, y); g.rotation.y = -Math.atan2(ny, nx);
        s.add(g, P.box(P.M.dark, x - 0.08, 0, y - 0.08, x + 0.08, 5.8, y + 0.08), P.box(P.M.dark, ex - 0.08, 0, ey - 0.08, ex + 0.08, 5.8, ey + 0.08));
      }
    }
    blocks({ x0: -RING - OUT, y0: -RING - OUT, x1: W + RING + OUT, y1: H + RING + OUT }, { x0: -RING, y0: -RING, x1: W + RING, y1: H + RING });
  }

  // ---------- the country: roads out from the entrances, fields and woods ----------
  function country() {
    // kept free: the site with the trees round it, the water and railways, the decor, and the roads and what stands by them
    const free = [{ x0: -46, y0: -40, x1: W + 46, y1: H + 40 }, ...open, ...sights, ...(terrain.decor || []).filter(d => d.x0 !== undefined)];
    const grow = (q, m) => ({ x0: q.x0 - m, y0: q.y0 - m, x1: q.x1 + m, y1: q.y1 + m });
    for (const p of terrain.places) if (p.kind === "gate") road(p);
    if (terrain.ground === "harbour") return stacks(free.slice(1));
    // On Both Ways, narrow fields reach the crew yards. They sit within
    // the outer plots' 46 × 40 m clearance, outside the playable meadow.
    // Leave the entrance approach, canal and backstage strip uninterrupted.
    if (terrain.id === "twee-kanten-op") {
      const windbreak = rng(301);
      s.plots = [];
      for (const [x0, x1, y0, y1, kind] of [
        [-43, -18, -38, 12, 0], [-14, 14, -38, -16, 2], [17, 47, -38, -16, 1],
        [109, 142, -38, -16, 0], [145, 171, -38, -16, 2], [W + 17, W + 44, -38, 30, 1],
        [-42, -18, 64, H + 37, 2], [W + 17, W + 44, 66, H + 37, 0],
        [5, 39, H + 17, H + 38, 0], [42, 81, H + 17, H + 38, 2],
      ]) {
        const parcel = { x0, x1, y0, y1 };
        s.plots.push(parcel);
        flowers(parcel, kind, x1 - x0 < y1 - y0);
        if (kind === 1) continue;
        for (let z = y0 + 1; z < y1; z += 5 + windbreak() * 2) {
          s.trees.push([x1 + 1, z, 1.5, 7 + windbreak() * 4, 1]);
        }
      }
    }
    // fields and woods in a grid of plots round it all; a plot that would cover anything kept free stays meadow
    const PLOT = 56, REACH = 340;
    for (let x = -REACH; x < W + REACH; x += PLOT) for (let y = -REACH; y < H + REACH; y += PLOT) {
      // each plot its own size within its square, so the fields do not line up
      const q = { x0: x + 2 + R() * 12, y0: y + 2 + R() * 12, x1: x + PLOT - 2 - R() * 12, y1: y + PLOT - 2 - R() * 12 }, k = R();
      if (free.some(f => crosses(q, f))) continue;
      if (orchard && Math.max(-q.x1, q.x0 - W, -q.y1, q.y0 - H) < 130) { rows(q); continue; }
      if (k < woods) wood(q);
      else if (k < woods + fields) (bulbs ? flowers : field)(q, Math.floor(R() * crop.length), R() < 0.5);
      // a row of trees along the edge of some, close and uneven as a hedgerow grows
      if (k >= woods - 0.02 && R() < 0.35) for (let t = q.x0 + 3; t < q.x1; t += 3.5 + R() * 3) s.add(P.crown(t, q.y1 + 1.5 + (R() - 0.5) * 1.5, 1.8 + R() * 1.6, 4 + R() * 4, Math.floor(R() * 3)));
    }
    // a road from the entrance of p straight out into the haze, with a dashed middle line; beside it near the site a
    // car park, coaches or a campsite, as the entrance is
    function road(p) {
      const [ox, oy] = gateOut(p), sx = -oy, sy = ox, gx = ox < 0 ? 0 : ox > 0 ? W : p.x, gy = oy < 0 ? 0 : oy > 0 ? H : p.y;
      // the map rect of u (out from the fence) u0..u1 by v (to the side) v0..v1
      const area = (u0, u1, v0, v1) => {
        const xs = [gx + ox * u0 + sx * v0, gx + ox * u1 + sx * v1], ys = [gy + oy * u0 + sy * v0, gy + oy * u1 + sy * v1];
        return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
      };
      const put = (obj, u, v, turn) => { obj.position.set(gx + ox * u + sx * v, 0, gy + oy * u + sy * v); obj.rotation.y = -Math.atan2(oy, ox) + turn; s.add(obj); };
      const way = area(0, FAR, -3, 3), keep = q => { free.push(q); s.bare.push(q); };
      if (open.some(o => crosses(way, o))) return;
      s.rect(ROAD, 0.03, way); s.rect(VERGE, 0.029, area(0, FAR, -3.9, 3.9)); keep(grow(way, 4));
      for (let u = 3; u < FAR; u += 9) s.rect(F.paint, 0.04, area(u, u + 4, -0.1, 0.1));
      // the side of the road with room: no water or railway there
      const side = (u1, v1) => [1, -1].find(k => !open.some(o => crosses(area(0, u1, k * 3, k * v1), o)));
      const kind = p.outside || (/^camp/.test(p.id) ? "tents" : /^(parkeren|parking|garage)$/.test(p.id) ? "cars" : /^(bus|shuttle)$/.test(p.id) ? "coaches" : "");
      if (kind === "cars") {
        const k = side(62, 41);
        if (!k) return;
        const lot = area(8, 62, k * 5, k * 41);
        s.rect(ROAD, 0.025, lot); keep(grow(lot, 3));
        for (let u = 12; u < 60; u += 6.5) for (let v = 7; v < 40; v += 2.7) if (R() < 0.75) put(P.car(Math.floor(R() * 4)), u, k * v, Math.PI / 2);
      } else if (kind === "coaches") {
        const k = side(46, 19);
        if (!k) return;
        const bay = area(8, 46, k * 4.5, k * 19);
        s.rect(ROAD, 0.028, bay); keep(grow(bay, 3));
        for (const [u, v] of [[16, 7], [30, 7], [16, 11.5], [30, 11.5], [20, 16]]) if (R() < 0.85) put(P.bus(p.color), u, k * v, 0);
      } else if (kind === "tents") {
        for (const k of [-1, 1]) {
          const camp = area(10, 92, k * 6, k * 52);
          if (open.some(o => crosses(camp, o))) continue;
          keep(grow(camp, 2));
          for (let u = 13; u < 90; u += 5) for (let v = 8; v < 50; v += 4.6) if (R() < 0.55) put(P.camper(Math.floor(R() * 3)), u + (R() - 0.5) * 1.5, k * (v + (R() - 0.5) * 1.5), (R() - 0.5) * 0.8);
        }
      }
    }
    // a wood: crowns packed close in a rounded patch of the plot, so it reads as one dark mass, lower along its edge as
    // a wood's edge grows; a broad-leaved wood with a pine here and there, or a pine wood with a few broad-leaved trees
    function wood(q) {
      const cx = (q.x0 + q.x1) / 2, cy = (q.y0 + q.y1) / 2, rx = (q.x1 - q.x0) / 2, ry = (q.y1 - q.y0) / 2, pines = R() < 0.35 ? 0.8 : 0.1;
      for (let x = q.x0 + 4; x < q.x1 - 2; x += 6.5) for (let y = q.y0 + 4; y < q.y1 - 2; y += 6.5) {
        const r = 3.4 + R() * 1.8, out = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2, edge = 0.8 + R() * 0.5;
        if (out > edge) continue;
        s.add(P.crown(x + (R() - 0.5) * 3, y + (R() - 0.5) * 3, r, (out > edge - 0.35 ? 6 : 10) + R() * 5, R() < pines ? 3 : Math.floor(R() * 3)));
      }
    }
    // fruit trees in rows
    function rows(q) {
      for (let y = q.y0 + 3; y < q.y1; y += 8.5) for (let x = q.x0 + 3; x < q.x1; x += 6.5) s.add(P.crown(x + R(), y + R(), 2.3 + R() * 0.5, 5 + R(), 0));
    }
    // bulbs in flower: broad bands of one colour each, along x or along y, with a path of bare soil between them
    function flowers(q, kind, alongX) {
      s.rect(P.colored(0x5f6f3c), 0.004, q);
      for (let t = (alongX ? q.y0 : q.x0) + 1, i = kind; t < (alongX ? q.y1 : q.x1) - 3; t += 4.2, i++) {
        const mat = P.colored(bulbs[(i >> 1) % bulbs.length]);
        s.rect(mat, 0.005, alongX ? { x0: q.x0 + 1.4, y0: t, x1: q.x1 - 1.4, y1: t + 3.5 } : { x0: t, y0: q.y0 + 1.4, x1: t + 3.5, y1: q.y1 - 1.4 });
      }
    }
    // a field of one crop in rows, along x or along y
    function field(q, kind, alongX) {
      s.rect(crop[kind], 0.004, q);
      for (let t = (alongX ? q.y0 : q.x0) + 1.5; t < (alongX ? q.y1 : q.x1) - 0.5; t += 3.2) s.rect(FURROWS, 0.005, alongX ? { x0: q.x0, y0: t, x1: q.x1, y1: t + 1.2 } : { x0: t, y0: q.y0, x1: t + 1.2, y1: q.y1 });
    }
  }

  // ---------- the storage ground of a harbour: blocks of containers with lanes between them, sheds further off ----------
  function stacks(taken) {
    const near = { x0: -17, y0: -17, x1: W + 17, y1: H + 15 };
    for (let x = -200, i = 0; x < W + 200; x += 46, i++) for (let y = -200, j = 0; y < H + 200; y += 25, j++) {
      const q = { x0: x, y0: y, x1: x + 36, y1: y + 13.5 };
      if ([near, ...taken].some(f => crosses(q, f))) continue;
      const far = Math.max(-q.x1, q.x0 - W, -q.y1, q.y0 - H) > 90;
      s.add(at(far ? P.shed(36, 13.5, 9, 3 * i + j) : P.containers(36, 13.5, 2 + (i + j) % 2, i * 3 + j), x, y));
    }
  }

  // ---------- the sea, the beach on either side and the promenade with the town behind it ----------
  function beach() {
    const shore = Math.max(0, ...water.filter(w => w.kind === "rect" && w.y0 <= -FAR + 1 && w.x0 <= -FAR + 1).map(w => w.y1));
    // The shallow strip carries the moving surf, fading into the open sea.
    s.rect(F.shallow, 0.052, { x0: -FAR, y0: shore - 9, x1: W + FAR, y1: shore });
    s.rect(F.wetSand, 0.012, { x0: -FAR, y0: shore, x1: W + FAR, y1: shore + 6 });
    // the promenade: a wide pavement along the beach, a road and a pavement before the houses
    const y0 = H;
    s.rect(F.pavement, 0.06, { x0: -FAR, y0, x1: W + FAR, y1: y0 + 12 });
    s.rect(F.kerb, 0.065, { x0: -FAR, y0: y0 + 11.85, x1: W + FAR, y1: y0 + 12.15 });
    s.rect(F.asphalt, 0.06, { x0: -FAR, y0: y0 + 12, x1: W + FAR, y1: y0 + 20 });
    for (let x = -FAR; x < W + FAR; x += 6) s.rect(F.paint, 0.07, { x0: x, y0: y0 + 15.9, x1: x + 3, y1: y0 + 16.1 });
    s.rect(F.kerb, 0.065, { x0: -FAR, y0: y0 + 19.85, x1: W + FAR, y1: y0 + 20.15 });
    s.rect(F.pavement, 0.06, { x0: -FAR, y0: y0 + 20, x1: W + FAR, y1: y0 + 24 });
    for (let x = -40; x <= W + 40; x += 20) s.add(at(P.lampPost(), x, y0 + 10.5));
    // where a creek meets the promenade it goes under it through a culvert
    for (const w of water) if (w.kind === "rect" && w.y1 >= H - 0.01 && w.y1 < H + 1) s.add(...culvert(w.x0, w.x1, H));
    // beach huts in rows along the promenade, on the beach either side of the site
    for (const x of [-96, -62, W + 34, W + 68]) s.add(at(P.landmark("huts", 26, 9, 3, 0, -1), x, H - 13));
    blocks({ x0: -RING - OUT, y0: y0 + 24, x1: W + RING + OUT, y1: y0 + 24 + OUT }, null);
  }

  // A band all round the site from a to b metres out, at height y.
  function band(mat, y, a, b) {
    s.rect(mat, y, { x0: -b, y0: -b, x1: W + b, y1: -a }); s.rect(mat, y, { x0: -b, y0: H + a, x1: W + b, y1: H + b });
    s.rect(mat, y, { x0: -b, y0: -a, x1: -a, y1: H + a }); s.rect(mat, y, { x0: W + a, y0: -a, x1: W + b, y1: H + a });
  }
  // the dashed line in the middle of the ring road, o metres out
  function lines(o, y) {
    for (const [x0, y0, x1, y1] of [[-o, -o, W + o, -o], [W + o, -o, W + o, H + o], [W + o, H + o, -o, H + o], [-o, H + o, -o, -o]]) {
      const l = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / l, uy = (y1 - y0) / l;
      for (let t = 2; t < l - 2; t += 6) s.strip(F.paint, y, x0 + ux * t, y0 + uy * t, x0 + ux * (t + 3), y0 + uy * (t + 3), 0.2);
    }
  }
  // spots every `every` metres round the site, o metres out: fn(x, y, k)
  function loop(o, every, fn) {
    let k = 0;
    for (const [x0, y0, x1, y1] of [[-o, -o, W + o, -o], [W + o, -o, W + o, H + o], [W + o, H + o, -o, H + o], [-o, H + o, -o, -o]]) {
      const l = Math.hypot(x1 - x0, y1 - y0);
      for (let t = every / 2; t < l; t += every) {
        const x = x0 + (x1 - x0) * t / l, y = y0 + (y1 - y0) * t / l;
        if (!open.some(r => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1)) fn(x, y, k);
        k++;
      }
    }
  }
  // where water passes under the ring street, a low parapet on both sides of it
  function parapets(a, b) {
    for (const w of water) {
      if (w.kind !== "rect") continue;
      for (const [x0, y0, x1, y1] of [[-b, -b, W + b, -a], [-b, H + a, W + b, H + b], [-b, -a, -a, H + a], [W + a, -a, W + b, H + a]]) {
        const c = { x0: Math.max(x0, w.x0), y0: Math.max(y0, w.y0), x1: Math.min(x1, w.x1), y1: Math.min(y1, w.y1) };
        if (c.x0 >= c.x1 || c.y0 >= c.y1) continue;
        const alongX = w.x1 - w.x0 > w.y1 - w.y0;
        // the parapets stand across the water, at the street's two sides
        for (const e of alongX ? [c.x0 + 0.2, c.x1 - 0.2] : [c.y0 + 0.2, c.y1 - 0.2]) {
          s.add(alongX ? P.box(P.M.concrete, e - 0.2, 0, w.y0 - 1.5, e + 0.2, 0.9, w.y1 + 1.5) : P.box(P.M.concrete, w.x0 - 1.5, 0, e - 0.2, w.x1 + 1.5, 0.9, e + 0.2));
        }
      }
    }
  }
  // Blocks of houses over area, round the hole (the site and its ring street) if there is one: streets 12 m wide between
  // them, pavement along every block, none where the water or a railway runs.
  function blocks(area, hole) {
    const cuts = (a, b, from) => {
      // pieces of a..b, laid out from the end nearest the site
      const out = [];
      let u = 0;
      while (b - a - u > 16) {
        let l = 30 + R() * 24;
        if (b - a - u - l - 12 < 18) l = b - a - u;
        out.push(from > 0 ? [a + u, a + u + l] : [b - u - l, b - u]);
        u += l + 12;
      }
      return out;
    };
    const span = (a0, a1, h0, h1) => hole ? [...cuts(a0, h0, -1), ...cuts(h0 + 12, h1 - 12, 1), ...cuts(h1, a1, 1)] : cuts(a0, a1, 1);
    const xs = hole ? span(area.x0, area.x1, hole.x0, hole.x1) : cuts(area.x0, area.x1, 1);
    const ys = hole ? span(area.y0, area.y1, hole.y0, hole.y1) : cuts(area.y0, area.y1, 1);
    for (const [x0, x1] of xs) for (const [y0, y1] of ys) {
      let pieces = [{ x0, y0, x1, y1 }];
      if (hole && crosses(pieces[0], hole)) continue;
      // a block the water or a railway runs through keeps what lies either side of it
      for (const o of open) pieces = pieces.flatMap(p => {
        if (!crosses(p, o)) return [p];
        const ok = q => q.x1 - q.x0 >= 12 && q.y1 - q.y0 >= 12 && !crosses(q, o);
        const across = [{ ...p, x1: o.x0 }, { ...p, x0: o.x1 }].filter(ok), along = [{ ...p, y1: o.y0 }, { ...p, y0: o.y1 }].filter(ok);
        return across.length ? across : along;
      });
      for (const b of pieces) {
        s.rect(F.pavement, 0.02, { x0: b.x0 - 2.5, y0: b.y0 - 2.5, x1: b.x1 + 2.5, y1: b.y1 + 2.5 });
        // the windows of the blocks nearest the site; further off they would only glitter in the haze
        const near = Math.max(b.x0 - W, -b.x1, b.y0 - H, -b.y1) < 60;
        const block = P.cityBlock(b.x1 - b.x0, b.y1 - b.y0, 7 + Math.floor(R() * 3) * 2.4, Math.round(b.x0 * 3 + b.y0 * 7), near);
        block.position.set(b.x0, 0, b.y0);
        s.add(block);
      }
    }
  }
}

// the crops of the fields round a site on grass, and the soil between their rows
const CROPS = [0x8c8455, 0x77704a, 0x66773f].map(hex => new THREE.MeshStandardMaterial({ color: hex })), FURROWS = new THREE.MeshStandardMaterial({ color: 0x6c6644 });
// a country road with its gravel verges; a car park is of the same asphalt
const ROAD = new THREE.MeshStandardMaterial({ color: 0x4b4946 }), VERGE = new THREE.MeshStandardMaterial({ color: 0x8a8270 });
const at = (obj, x, z) => { obj.position.set(x, 0, z); return obj; };
// the mouth of a culvert where water from x0 to x1 runs under a street at y: a headwall with a dark arch
const culvert = (x0, x1, y) => [P.box(P.M.concrete, x0 - 1.5, 0, y - 0.5, x1 + 1.5, 1.4, y + 0.3), P.box(P.M.dark, x0 + 0.6, 0, y - 0.55, x1 - 0.6, 0.9, y - 0.45, false)];
