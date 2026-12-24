"use strict";

// A recording of an evening: enough to show the same crowd again beside a later attempt, without simulating it again.
// The worker fills it once per simulated second. Of every visitor it keeps only the positions that a straight walk
// between two others cannot stand in for, so a whole evening takes a few hundred kilobytes.
const REC_GRID = 5;      // positions are kept to a fifth of a metre
const REC_DRIFT = 0.45;  // how far (m, each way) a straight walk between two kept positions may be from the real one
const REC_LEVEL = 3, REC_STAND = 4, REC_DOWN = 8, REC_AWAY = 16, REC_OUT = 32;   // flags of a kept position: the level (0-2), standing in an audience, fainted, out of sight until the next one, and out through a gate and down the road
const REC_COLS = 13;
let recordRuns = 0;

function newRecorder() {
  // The evening being watched, and the visitors met in it. Going back starts the same evening again: everyone turns
  // up in the same order, so the numbers still fit and nothing is recorded twice.
  let seen = null, run = 0, met = 0, known = 0, end = 0, log = [], incidents = [];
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
    const x = p.x, y = p.y, f = p.level | (p.state === "stand" ? REC_STAND : 0) | (p.down ? REC_DOWN : 0);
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
  // Call on every whole second of the evening.
  function note(ev) {
    if (ev !== seen) { seen = ev; run = ++recordRuns; met = 0; }
    const t = Math.round(ev.t), fresh = t > end;
    for (const list of [ev.people, ev.standing, ev.serving]) for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (p._recRun !== run) { p._recRun = run; p._rec = met++; }
      if (!fresh) continue;
      const o = p._rec * REC_COLS;
      if (p._rec === known) {
        known++; seeds.push(p.c);
        if (o + REC_COLS > S.length) S = wider(S);
        S[o + 12] = -1;
        const f = p.level | (p.state === "stand" ? REC_STAND : 0) | (p.down ? REC_DOWN : 0);
        keep(o, t, p.x, p.y, f, p.hd);
        S[o + 3] = t; S[o + 4] = p.x; S[o + 5] = p.y; S[o + 10] = f; S[o + 11] = p.hd;
      } else see(o, t, p);
    }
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
  function wayOut(o, c) {
    if (S[o + 3] >= end || S[o + 10] & REC_DOWN) return null;
    const x = S[o + 4], y = S[o + 5], gate = [...seen.places.values()].find(p => p.kind === "gate" && dist(p.x, p.y, x, y) < 12);
    return gate ? roadEnd(gate, x, y, c * 8) : null;
  }
  // The recording so far: at[i] to at[i + 1] are the kept positions of visitor i.
  function take() {
    const ev = seen, at = new Uint32Array(known + 1), last = i => S[i * REC_COLS + 3] > S[i * REC_COLS] ? 1 : 0;
    const outs = seeds.map((c, i) => wayOut(i * REC_COLS, c));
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
    return { end, whole, safe: whole && !ev.failed && !ev.stuck && !missedAct(ev) && !missedField(ev),
      final: whole ? ev.terrain.train ? ev.boarded : Math.max(0, eveningScore(ev)) : points[points.length - 1] || 0,
      at, t, x, y, f, h, seed: Float32Array.from(seeds), points: Int32Array.from(points), rho: Float32Array.from(rho), hx: Float32Array.from(hx), hy: Float32Array.from(hy),
      log: Float32Array.from(log), incidents: incidents.map(({ t, x, y, aid, count }) => ({ t, x, y, aid, count })) };
  }
  return { note, take };
}

// Everyone in a recording at a moment: show(i, x, y, heading, flags, speed) per visitor in sight, i being the same
// visitor from one moment to the next. Moments mostly follow each other, so each visitor's place in the recording is
// remembered between calls.
const recordPlaces = new WeakMap();
function recordedCrowd(rec, time, show) {
  const { at, t, x, y, f, h } = rec, n = at.length - 1;
  let place = recordPlaces.get(rec);
  if (!place) recordPlaces.set(rec, place = at.slice(0, n));
  for (let i = 0; i < n; i++) {
    const a = at[i], b = at[i + 1] - 1;
    if (time < t[a] || time > t[b]) continue;
    let k = place[i];
    if (t[k] > time) k = a;
    while (k < b && t[k + 1] <= time) k++;
    place[i] = k;
    if (f[k] & REC_AWAY) continue;
    const e = k < b ? k + 1 : k, dt = t[e] - t[k], u = dt ? (time - t[k]) / dt : 0, dx = (x[e] - x[k]) / REC_GRID, dy = (y[e] - y[k]) / REC_GRID;
    const speed = dt ? Math.hypot(dx, dy) / dt : 0;
    show(i, x[k] / REC_GRID + dx * u, y[k] / REC_GRID + dy * u, speed > 0.05 ? Math.atan2(dy, dx) : h[k] / 256 * 2 * Math.PI, f[k], speed);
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
