"use strict";

importScripts("terrains.js", "network.js", "crowd.js", "playback.js", "recording.js");

// Why the spot where the evening failed got so full, read from the crowd there at that moment: the queue the
// simulation names, flows from several paths meeting on a junction, people going both ways on one path, the one
// opening of a field, or a path too narrow for its flow. Runs on the step the evening fails (see noteCause).
function diagnose(ev, spot) {
  const net = ev.net;
  if (spot.queue) return spot.queue.startsWith("dose:") ? { why: "dose" } : { why: "queue", place: spot.queue };
  const near = ev.people.filter(p => p.state === "walk" && p.edge && dist(p.x, p.y, spot.x, spot.y) < 5), ways = new Map();
  if (ev.ferries) {
    const held = near.filter(p => p.atQuay);
    if (held.length > near.length * 0.4) return { why: "queue", ferryFiles: boardingFiles(net, net.nodes.get(held[0].next)) };
  }
  for (const p of near) {
    const w = ways.get(p.edge) || { e: p.edge, n: 0 };
    w.n++;
    ways.set(p.edge, w);
  }
  const main = [...ways.values()].sort((a, b) => b.n - a.n)[0];
  if (!main) return { why: "full" };
  // the routes most of the people there were on, the biggest first: who shared that stretch
  const on = new Map();
  for (const p of near) if (p.r >= 0) { const name = flowLabels[p.r]; on.set(name, (on.get(name) || 0) + 1); }
  const shared = [...on].filter(([, n]) => n >= near.length * 0.2).sort((a, b) => b[1] - a[1]).map(([name]) => name);
  const byRoute = new Map();
  for (const p of near) if (p.r >= 0) byRoute.set(p.r, (byRoute.get(p.r) || 0) + 1);
  const routes = [...byRoute].filter(([, n]) => n >= near.length * 0.2).map(([r]) => r);
  const junction = [...net.nodes.values()].some(n => !n.plaza && !n.place && !n.access && edgesAt(net, n.id).length >= 3 && dist(n.x, n.y, spot.x, spot.y) < 6);
  if (junction && [...ways.values()].filter(w => w.n >= near.length * 0.15).length >= 2) return { why: "cross" };
  // two streams that block each other stand in two fronts, so the spot may hold only one of them: count the whole path
  const along = ev.people.filter(p => p.state === "walk" && p.edge === main.e), toB = along.filter(p => p.next === main.e.b).length;
  if (!main.e.oneway && !main.e.divided && Math.min(toB, along.length - toB) >= along.length * 0.15) return { why: "twoway", edge: main.e };
  // the field whose opening is close by: its whole audience may be using this one spot
  const field = [...ev.places.values()].find(p => p.field && accessNodes(net, p.id).some(id => edgesAt(net, id).length && dist(net.nodes.get(id).x, net.nodes.get(id).y, spot.x, spot.y) < 15));
  const plaza = [...net.nodes.values()].some(n => n.plaza && dist(n.x, n.y, spot.x, spot.y) < plazaR(n));
  const broad = KINDS[main.e.kind].w >= 6;
  if (field && (broad || plaza) && openings(net, field.id) === 1) return { why: "entrance", place: field.id };
  const from = toB >= along.length * 0.8 ? main.e.a : toB <= along.length * 0.2 ? main.e.b : null;
  return { why: broad ? "full" : "narrow", edge: main.e, from, field: field && field.id, plaza, shared, routes };
}
const noteCause = ev => {
  for (const i of ev.incidents) if (!i.cause) i.cause = diagnose(ev, i);
  if (ev.peak.rho >= JAM && !ev.peak.cause) {
    // as for an incident: when most people there stand in one queue, that queue is the cause
    const near = ev.people.filter(p => p.state !== "stand" && Math.abs(p.x - ev.peak.x) < 3 && Math.abs(p.y - ev.peak.y) < 3), queued = near.filter(p => p.state === "queue");
    ev.peak.cause = diagnose(ev, { ...ev.peak, queue: queued.length > near.length * 0.4 ? queued[0].q : "" });
  }
};


// Own one deterministic run. The page supplies time, so a hidden tab never
// runs ahead. A seek or the result calculation can be interrupted between chunks.
const flowModule = import("./view3d/flow.js");
let snapshotDirections, ev, flowLabels, parts, part, cache, recorder, run = 0;
function restart(terrain, net, seed) {
  ev = newEvening(terrain, net, seed);
  ev.marks = [];
  run++;
  cache = { next: 0, count: 0, version: 0, tick: -1, trails: false,
    nodes: new Map([...net.nodes.keys()].map((id, i) => [id, i])),
    edges: new Map([...net.edges.values()].map((e, i) => [e, i])) };
}

function stepOn(track, peaks) {
  const before = ev.incidents.length;
  stepEvening(ev); noteCause(ev);
  if (Math.round(ev.t * 10) % 10 === 0) {
    noteMotion(ev, before, snapshotDirections);
    recorder.note(ev);
    // Keep the path inspection data available even if the player stops early.
    if (peaks) for (const key of ev.cells.keys()) {
      const [rho, time] = ev.cellPeak.get(key);
      if (time === ev.t) peaks.push(key, rho, time);
    }
  }
  if (ev.t >= track) noteTrails(ev);
  const k = ev.marks.length;
  if (k < parts.length && ev.t >= parts[k].t0 * 60) {
    if (k === part) freshSpots(ev);
    ev.marks.push(eveningScore(ev));
  }
}

function packTracks(full) {
  const history = trailHistory(ev), { frames, tick, count } = history;
  const tracks = [];
  const sendAll = full || !cache.trails;
  for (let i = sendAll ? 0 : cache.tick + 1; i <= tick && tracks.length < frames.length; i++) {
    const slot = i % frames.length, { data, used } = frames[slot];
    tracks.push({ slot, used, data: used ? data.slice(0, used * 5) : null });
  }
  cache.tick = tick;
  cache.trails = true;
  return { tracks, tick, count };
}

function frameData(poses, peaks, result, sendTrails) {
  const full = !peaks, crowd = packPeople(ev, cache, poses, full);
  const { t, done, sentHome, marks, boarded, penalty, log, logMax, hot, cells, edgeUse, held, audiences } = ev;
  const state = { t, done, sentHome, marks, boarded, penalty, log, logMax, edgeUse, held, audiences };
  if (full || cells !== cache.cells) {
    state.cells = cells; state.hot = hot; cache.cells = cells;
  }
  if (full || result) state.cellPeak = ev.cellPeak;
  if (result) {
    // Send the ticket in one clone. Identity matters for shared incident victims,
    // the first failure, and the connection between a crossing and its route.
    const { routes, queues, doses, incidents, failed, crossing, peak, spots, showPeaks, dangerSpot,
      dangerMax, stuck, admissionLines } = ev;
    Object.assign(state, { routes, queues, doses, incidents, failed, crossing, peak, spots, showPeaks,
      dangerSpot, dangerMax, stuck, admissionLines });
  } else {
    const { rho, key, t, x, y } = ev.peak;
    state.peak = { rho, key, t, x, y };
    state.incidents = ev.incidents.map(({ t, x, y, aid, count }) => ({ t, x, y, aid, count }));
    state.failed = state.incidents[ev.incidents.indexOf(ev.failed)] || null;
    state.routes = ev.routes.map(({ acc, spawned, arrived, delay, points, onTime }) => ({ acc, spawned, arrived, delay, points, onTime }));
    state.queues = new Map();
    for (const [id, q] of ev.queues) state.queues.set(id, { svc: q.svc, throat: q.shape.throat, list: { length: q.list.length },
      lines: !!q.lines, outside: q.outside, hold: q.hold && { length: q.hold.length }, first: q.first });
    state.doses = new Map();
    for (const [id, g] of ev.doses) state.doses.set(id, { l: g.l, lanes: g.lanes, list: { length: g.list.length } });
  }
  const position = ({ x, y, hd, state }) => ({ x, y, hd, state });
  state.aid = ev.aid.map(position);
  state.medics = ev.medics.map(position);

  // The worker retains the 20 s ring buffer even while trails are hidden, but skips
  // slicing and transferring trail segments until the player turns walking lines on.
  const transfer = [crowd.poses.buffer];
  if (sendTrails) {
    const { tracks, tick, count } = packTracks(full);
    for (const f of tracks) if (f.data) transfer.push(f.data.buffer);
    postMessage({ run, state, crowd, peaks, result, tracks, tick, count }, transfer);
  } else {
    cache.trails = false;
    cache.tick = -1;
    postMessage({ run, state, crowd, peaks, result }, transfer);
  }
}

// One evening of the test of how many people a design holds (runLimit in ui-limit.js). Only the crowd that counts walks,
// and it stops at the step where it goes wrong. The page hears how far it is, and ends the worker to stop it.
function testEvening({ terrain, net, heads, labels }) {
  W = terrain.w || 160; H = terrain.h || 90;
  setHeads(heads); flowLabels = labels;
  const ev = newEvening(terrain, net, 7);
  ev.lifeless = true;
  let told = performance.now();
  while (!ev.done && !ev.failed && !missedField(ev)) {
    stepEvening(ev);
    noteCause(ev);
    if (performance.now() - told > 100) { told = performance.now(); postMessage({ t: ev.t }); }
  }
  postMessage({ t: ev.t, over: true, broke: breakOf(ev) });
}
// What makes that a design does not hold a crowd, with the moment and the spot, or null when it holds. It holds a crowd when
// the player passes with it (eveningPassed): the number is an invitation to play that crowd, so nothing else may count.
//   why  "unsafe" (with rho and cause of the incident; cause.shared holds numbers of flows), "field", "stuck" (n people, of
//        whom `waiting` at `place` when it is a queue), "act", "train" or "points" (tooSlow)
function breakOf(ev) {
  const { train } = ev.terrain, field = missedField(ev), act = missedAct(ev);
  const at = (why, id, more) => { const { x, y } = ev.places.get(id); return { why, t: ev.t, x, y, place: id, ...more }; };
  if (ev.failed) { const { t, x, y, rho, cause } = ev.failed; return { why: "unsafe", t, x, y, rho, cause }; }
  if (field) return at("field", field[0]);
  if (ev.stuck) { const { t, x, y, n, place, waiting } = ev.stuck; return { why: "stuck", t, x, y, n, place, waiting }; }
  if (act) return at("act", act.flow.to === "@shelter" ? act.flow.from : act.flow.to, { t: act.flow.target.at * 60, rain: act.flow.to === "@shelter" });
  if (train && ev.boarded < train.minimum) return at("train", train.gate);
  return eveningPassed(ev) ? null : tooSlow(ev);
}
// Safe, but short of the goal, which grows with the crowd (goalGrowth in ui-core.js). route is the number of the flow that lost the most points. The spot
// is the longest line it stood in (place) when it lost most of its time in lines, else the busiest one of the evening (cause).
function tooSlow(ev) {
  const loss = r => r.spawned * POINTS_PER_PERSON - r.points, worst = ev.routes.reduce((a, b) => loss(b) > loss(a) ? b : a);
  const line = worst.quayPeak || worst.queuePeak;
  const spot = line && worst.lost[0] === Math.max(...worst.lost) ? line : ev.peak;
  const { t, x, y, place, cause } = spot;
  const quay = spot.files ? { files: spot.files, waiting: spot.waiting } : null;
  return { why: "points", t, x, y, place, cause, ...quay, route: ev.routes.indexOf(worst), score: eveningScore(ev), goal: ev.terrain.goal };
}

self.onmessage = async ({ data }) => {
  try {
    if (data.action === "test") { testEvening(data); return; }
    const flow = await flowModule;
    if (data.action === "start") {
      snapshotDirections = flow.snapshotDirections;
      const { terrain, net, seed } = data;
      W = terrain.w || 160; H = terrain.h || 90;
      setHeads(data.heads);
      flowLabels = data.labels; parts = partsOf(terrain); part = data.part;
      recorder = newRecorder();
      restart(terrain, net, seed);
      return;
    }
    // The page is done with this evening and keeps the recording as an attempt (closePlayback in ui-playback.js).
    if (data.action === "record") {
      const rec = recorder.take();
      postMessage({ rec }, Object.values(rec).filter(ArrayBuffer.isView).map(a => a.buffer));
      return;
    }
    // Send the buffered 20 s ring immediately when walking lines are turned on mid-evening (including while paused).
    if (data.action === "trails") {
      if (!ev) return;
      const { tracks, tick, count } = packTracks(true);
      const transfer = [];
      for (const f of tracks) if (f.data) transfer.push(f.data.buffer);
      postMessage({ trailsOnly: true, run, tracks, tick, count }, transfer);
      return;
    }
    const { action, target, jump, until, poses } = data;
    const live = action === "play", ending = action === "end";
    // An already scheduled second play request can reach the same boundary.
    if (live && (ev.done || ev.t >= until || ev.t >= target)) { postMessage({}); return; }
    if (data.part !== part) { part = data.part; freshSpots(ev); }
    // A play reply may still be in flight when the player jumps. Rewind
    // only if those unseen steps actually passed a stop, never just because
    // the worker is a frame ahead on a long evening.
    if (action === "seek" && !data.more) {
      const missed = jump > 0 && (ev.incidents.length > data.incidents ||
        ev.log.some((_, i) => i >= data.bars && crowdStart(ev.log, i)));
      if (target < ev.t || missed) restart(ev.terrain, ev.net, ev.seed);
    }
    if (ending) { ev.extras = []; ev.lifeless = true; }
    const track = ending ? Infinity : live || jump > 0 ? 0 : target - TRAIL - TRAIL_STEP;
    const peaks = live ? [] : null;
    const deadline = performance.now() + (live ? data.budget : 40);
    let steps = 0;
    while (!ev.done && ev.t < until && ev.t < target && !(jump < 0 && ev.t + STEP / 2 >= target)) {
      const n = ev.log.length;
      stepOn(track, peaks);
      if (jump > 0 && (ev.incidents.length > data.incidents ||
        (n >= data.bars && ev.log.length > n && crowdStart(ev.log, n)))) break;
      if (live && ++steps >= data.steps) break;
      if (performance.now() >= deadline) {
        if (live) break;
        postMessage({ progress: ev.t });
        return;
      }
    }
    frameData(poses, peaks, ev.done || ev.t >= until, !!data.trails);
  } catch (error) {
    postMessage({ error: error.message });
  }
};
