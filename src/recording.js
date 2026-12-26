"use strict";

// A recording of an evening: enough to show the same crowd again beside a later attempt, without simulating it again.
// The worker fills it once per simulated second. Of every visitor it keeps only the positions that a straight walk
// between two others cannot stand in for, so a whole evening takes a few hundred kilobytes.
const REC_GRID = 5;      // positions are kept to a fifth of a metre
const REC_DRIFT = 0.45;  // how far (m, each way) a straight walk between two kept positions may be from the real one
const REC_LEVEL = 3, REC_STAND = 4, REC_DOWN = 8, REC_AWAY = 16, REC_OUT = 32;   // flags of a kept position: the level (0-2), standing in an audience, fainted, out of sight until the next one, and out through a gate and down the road
const REC_RIDE = 64;    // the boat moves, the passenger stands still
const REC_COLS = 13;
const poseFlags = p => p.level | (p.state === "stand" ? REC_STAND : p.state === "ride" ? REC_RIDE : 0) | (p.down ? REC_DOWN : 0);
let recordRuns = 0;

function newRecorder() {
  // The evening being watched, and the visitors met in it. Going back starts the same evening again: everyone turns
  // up in the same order, so the numbers still fit and nothing is recorded twice.
  let seen = null, run = 0, met = 0, known = 0, end = 0, log = [], incidents = [];
  let latest = 0;   // the second noted last: before end after going back
  let standVer = -1, standLen = 0, standGen = 0, standingActive = [];
  // per visitor: the last position kept (t, x, y), the latest one seen (t, x, y), the speeds between which every
  // position in between still fits (x from, to; y from, to), the flags, the heading and the number of the kept position
  let S = new Float64Array(REC_COLS * 2048);
  let keys = 0, T = new Uint16Array(16384), X = new Int16Array(16384), Y = new Int16Array(16384), F = new Uint8Array(16384), H = new Uint8Array(16384), before = new Int32Array(16384);
  const seeds = [], points = [], rho = [], hx = [], hy = [];
  const wider = a => { const b = new a.constructor(a.length * 2); b.set(a); return b; };
  const turn = hd => Math.round(hd / (2 * Math.PI) * 256) & 255;

  function keep(o, t, x, y, f, h) {
    if (keys === T.length) { T = wider(T); X = wider(X); Y = wider(Y); F = wider(F); H = wider(H); before = wider(before); }
    T[keys] = t; X[keys] = Math.round(x * REC_GRID); Y[keys] = Math.round(y * REC_GRID); F[keys] = f; H[keys] = turn(h); before[keys] = S[o + 12];
    S[o] = t; S[o + 1] = x; S[o + 2] = y; S[o + 6] = S[o + 8] = -Infinity; S[o + 7] = S[o + 9] = Infinity; S[o + 12] = keys++;
  }
  function see(o, t, p) {
    const x = p.x, y = p.y, f = poseFlags(p);
    if (t - S[o + 3] > 1) {   // back after a while out of every list
      if (S[o + 3] > S[o]) keep(o, S[o + 3], S[o + 4], S[o + 5], S[o + 10] | REC_AWAY, S[o + 11]); else F[S[o + 12]] |= REC_AWAY;
      keep(o, t, x, y, f, p.hd);
    } else if (f !== S[o + 10]) {
      if (S[o + 3] > S[o]) keep(o, S[o + 3], S[o + 4], S[o + 5], S[o + 10], S[o + 11]);
      keep(o, t, x, y, f, p.hd);
    } else {
      let dt = t - S[o], vx = (x - S[o + 1]) / dt, vy = (y - S[o + 2]) / dt;
      if (vx < S[o + 6] || vx > S[o + 7] || vy < S[o + 8] || vy > S[o + 9]) {
        keep(o, S[o + 3], S[o + 4], S[o + 5], f, S[o + 11]);
        dt = t - S[o]; vx = (x - S[o + 1]) / dt; vy = (y - S[o + 2]) / dt;
      }
      const d = REC_DRIFT / dt;
      S[o + 6] = Math.max(S[o + 6], vx - d); S[o + 7] = Math.min(S[o + 7], vx + d);
      S[o + 8] = Math.max(S[o + 8], vy - d); S[o + 9] = Math.min(S[o + 9], vy + d);
    }
    S[o + 3] = t; S[o + 4] = x; S[o + 5] = y; S[o + 10] = f; S[o + 11] = p.hd;
  }
  // Whoever stands now was in sight until now. After going back this moment lies before what is recorded already, and
  // they may have left since, so then there is nothing to add.
  function flushStanding() {
    if (latest < end) return;
    for (let i = 0; i < standingActive.length; i++) {
      const p = standingActive[i];
      if (p._recStanding === run) {
        const o = p._rec * REC_COLS;
        if (S[o + 3] < end) S[o + 3] = end;
      }
    }
  }
  function visit(p, t, fresh, isStand) {
    if (p._recRun !== run) { p._recRun = run; p._rec = met++; }
    if (!fresh) {
      if (isStand) p._recStanding = run;
      else if (p._recStanding === run) p._recStanding = 0;
      return;
    }
    const o = p._rec * REC_COLS;
    if (p._rec === known) {
      known++; seeds.push(p.c);
      if (o + REC_COLS > S.length) S = wider(S);
      S[o + 12] = -1;
      const f = poseFlags(p);
      keep(o, t, p.x, p.y, f, p.hd);
      S[o + 3] = t; S[o + 4] = p.x; S[o + 5] = p.y; S[o + 10] = f; S[o + 11] = p.hd;
    } else {
      // Immobile standing visitors are skipped while in ev.standing; extend their standing span through t - 1 on departure.
      if (!isStand && p._recStanding === run) {
        if (S[o + 3] < t - 1) S[o + 3] = t - 1;
        p._recStanding = 0;
      }
      see(o, t, p);
    }
    if (isStand) p._recStanding = run;
  }
  // Call on every whole second of the evening.
  function note(ev) {
    if (ev !== seen) {
      if (seen !== null) flushStanding();
      seen = ev; run = ++recordRuns; met = 0;
      standVer = -1; standLen = 0; standGen = 0; standingActive = [];
    }
    const t = Math.round(ev.t), fresh = t > end;
    latest = t;
    const people = ev.people;
    for (let i = 0; i < people.length; i++) visit(people[i], t, fresh, false);
    // Standing visitors never move while in ev.standing, so record them once on arrival
    // and extend their last-seen timestamp on departure or take().
    const standing = ev.standing, sVer = ev.standingVersion;
    if (sVer !== standVer) {
      const delta = standing.length - standLen;
      if (standVer >= 0 && delta >= 0 && delta === sVer - standVer) {
        for (let i = standLen; i < standing.length; i++) {
          const p = standing[i];
          visit(p, t, fresh, true);
          standingActive.push(p);
        }
      } else {
        const gen = ++standGen;
        for (let i = 0; i < standing.length; i++) {
          const p = standing[i];
          p._recStandGen = gen;
          if (p._recStanding !== run) { visit(p, t, fresh, true); standingActive.push(p); }
        }
        let w = 0;
        for (let i = 0; i < standingActive.length; i++) {
          const p = standingActive[i];
          if (p._recStandGen === gen) { standingActive[w++] = p; continue; }
          if (p._recStanding === run) {
            if (fresh) {
              const o = p._rec * REC_COLS;
              if (S[o + 3] < t - 1) S[o + 3] = t - 1;
            }
            p._recStanding = 0;
          }
        }
        standingActive.length = w;
      }
      standVer = sVer;
      standLen = standing.length;
    }
    const serving = ev.serving;
    for (let i = 0; i < serving.length; i++) visit(serving[i], t, fresh, false);
    if (!fresh) return;
    end = t;
    if (ev.log.length > log.length) log = ev.log.slice();
    if (ev.incidents.length >= incidents.length) incidents = ev.incidents;
    let top = 0, at = 0;
    for (const [key, n] of ev.cells) if (n > top) { top = n; at = key; }
    const [x, y] = top ? cellMid(at) : [0, 0];
    // what the top bar counts: who is on board where a last train leaves, else the score
    points.push(ev.terrain.train ? ev.boarded : Math.max(0, eveningScore(ev)));
    rho.push(top / 4); hx.push(x); hy.push(y);
  }
  // Where visitor o goes out of sight on the road after leaving by a gate, as in walkOut (crowd.js), or null.
  function wayOut(o, c, gates) {
    if (S[o + 3] >= end || S[o + 10] & REC_DOWN) return null;
    const x = S[o + 4], y = S[o + 5];
    let gate = null;
    for (let i = 0; i < gates.length; i++) {
      const p = gates[i];
      if (dist(p.x, p.y, x, y) < 12) { gate = p; break; }
    }
    return gate ? roadEnd(gate, x, y, c * 8) : null;
  }
  // The recording so far: at[i] to at[i + 1] are the kept positions of visitor i.
  function take() {
    flushStanding();
    const ev = seen, at = new Uint32Array(known + 1), last = i => S[i * REC_COLS + 3] > S[i * REC_COLS] ? 1 : 0;
    const gates = ev ? [...ev.places.values()].filter(p => p.kind === "gate") : [];
    const outs = seeds.map((c, i) => wayOut(i * REC_COLS, c, gates));
    for (let i = 0; i < known; i++) {
      let n = last(i) + (outs[i] ? 1 : 0);
      for (let k = S[i * REC_COLS + 12]; k >= 0; k = before[k]) n++;
      at[i + 1] = at[i] + n;
    }
    const n = at[known], t = new Uint16Array(n), x = new Int16Array(n), y = new Int16Array(n), f = new Uint8Array(n), h = new Uint8Array(n);
    for (let i = 0; i < known; i++) {
      const o = i * REC_COLS;
      let j = at[i + 1];
      if (outs[i]) { const [ox, oy] = outs[i]; t[--j] = Math.ceil(S[o + 3] + dist(S[o + 4], S[o + 5], ox, oy) / 1.3); x[j] = Math.round(ox * REC_GRID); y[j] = Math.round(oy * REC_GRID); f[j] = REC_OUT; h[j] = turn(S[o + 11]); }
      if (last(i)) { t[--j] = S[o + 3]; x[j] = Math.round(S[o + 4] * REC_GRID); y[j] = Math.round(S[o + 5] * REC_GRID); f[j] = S[o + 10]; h[j] = turn(S[o + 11]); }
      for (let k = S[o + 12]; k >= 0; k = before[k]) { t[--j] = T[k]; x[j] = X[k]; y[j] = Y[k]; f[j] = F[k]; h[j] = H[k]; }
      if (outs[i]) f[at[i + 1] - 2] = REC_OUT;
    }
    const whole = !!ev?.done;
    return { end, whole, passed: whole && eveningPassed(ev), left: ev?.stuck?.n || 0, safe: whole && !ev.failed && !ev.stuck && !missedAct(ev) && !missedField(ev),
      final: whole ? ev.terrain.train ? ev.boarded : Math.max(0, eveningScore(ev)) : points[points.length - 1] || 0,
      at, t, x, y, f, h, seed: Float32Array.from(seeds), points: Int32Array.from(points), rho: Float32Array.from(rho), hx: Float32Array.from(hx), hy: Float32Array.from(hy),
      log: Float32Array.from(log), incidents: incidents.map(({ t, x, y, aid, count }) => ({ t, x, y, aid, count })) };
  }
  return { note, take };
}

// Everyone in a recording at a moment: show(i, x, y, heading, flags, speed) per visitor in sight, i being the same
// visitor from one moment to the next. Moments mostly follow each other, so each visitor's place in the recording is
// remembered between calls. Coarse 30 s active-visitor buckets prune unborn and already-gone visitors in O(active).
const REC_BUCKET = 30, REC_HEADING = 2 * Math.PI / 256;
const recordPlaces = new WeakMap();
function buildRecordIndex(rec) {
  const { at, t } = rec, n = at.length - 1;
  let maxT = 0;
  for (let i = 0; i < n; i++) { const tb = t[at[i + 1] - 1]; if (tb > maxT) maxT = tb; }
  const nb = Math.floor(maxT / REC_BUCKET) + 1;
  const counts = new Int32Array(nb);
  for (let i = 0; i < n; i++) {
    const b0 = Math.floor(t[at[i]] / REC_BUCKET), b1 = Math.floor(t[at[i + 1] - 1] / REC_BUCKET);
    for (let b = b0; b <= b1; b++) counts[b]++;
  }
  const buckets = new Array(nb), fill = new Int32Array(nb);
  for (let b = 0; b < nb; b++) buckets[b] = new Int32Array(counts[b]);
  for (let i = 0; i < n; i++) {
    const b0 = Math.floor(t[at[i]] / REC_BUCKET), b1 = Math.floor(t[at[i + 1] - 1] / REC_BUCKET);
    for (let b = b0; b <= b1; b++) buckets[b][fill[b]++] = i;
  }
  return { place: at.slice(0, n), buckets };
}
function recordedCrowd(rec, time, show) {
  const { at, t, x, y, f, h } = rec;
  let idx = recordPlaces.get(rec);
  if (!idx) recordPlaces.set(rec, idx = buildRecordIndex(rec));
  const bi = Math.floor(time / REC_BUCKET);
  if (bi < 0 || bi >= idx.buckets.length) return;
  const place = idx.place, list = idx.buckets[bi];
  for (let j = 0; j < list.length; j++) {
    const i = list[j], a = at[i], b = at[i + 1] - 1;
    if (time < t[a]) break;
    if (time > t[b]) continue;
    let k = place[i];
    if (t[k] > time) k = a;
    while (k < b && t[k + 1] <= time) k++;
    place[i] = k;
    if (f[k] & REC_AWAY) continue;
    const e = k < b ? k + 1 : k;
    const xk = x[k], yk = y[k], xe = x[e], ye = y[e];
    if (xe === xk && ye === yk) {
      show(i, xk / REC_GRID, yk / REC_GRID, h[k] * REC_HEADING, f[k], 0);
    } else {
      const dt = t[e] - t[k], u = dt ? (time - t[k]) / dt : 0;
      const dx = (xe - xk) / REC_GRID, dy = (ye - yk) / REC_GRID;
      const speed = dt ? Math.sqrt(dx * dx + dy * dy) / dt : 0;
      const walk = f[k] & REC_RIDE ? 0 : speed;
      show(i, xk / REC_GRID + dx * u, yk / REC_GRID + dy * u, walk > 0.05 ? Math.atan2(dy, dx) : h[k] * REC_HEADING, f[k], walk);
    }
  }
}
// What the top bar and the density meter showed then: points (or visitors on board), and the busiest spot with its
// people per m². Null before the first second.
function recordedMoment(rec, time) {
  const i = Math.min(rec.points.length, Math.floor(time)) - 1;
  return i < 0 ? null : { points: time >= rec.end && rec.whole ? rec.final : rec.points[i], rho: rec.rho[i], x: rec.hx[i], y: rec.hy[i] };
}

// Where an attempt went wrong, for the one after it: the first incident at each spot, and the one of those that a moment
// is about, from shortly before people fainted there until just after, or null.
const WRONG_BEFORE = 60, WRONG_AFTER = 15;
const wrongSpots = rec => rec.incidents.filter((i, k, all) => !all.slice(0, k).some(o => dist(o.x, o.y, i.x, i.y) < 14));
const wentWrong = (rec, time) => rec && wrongSpots(rec).find(i => time >= i.t - WRONG_BEFORE && time < i.t + WRONG_AFTER) || null;
