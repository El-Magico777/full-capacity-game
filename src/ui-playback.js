"use strict";

// Only the worker steps a playable evening. The page owns its camera, sound,
// controls and the last complete view. Keep at most two frames in flight so
// the worker can step while the page is busy drawing the previous crowd.
let playback = null;

// A whole evening leaves its recording behind for the ghost (ui-ghost.js) before its worker goes.
function closePlayback() {
  const job = playback;
  playback = null;
  if (!job) return;
  if (job.practice || game.replay) { job.worker.terminate(); return; }
  ghost.kept = new Promise(done => {
    job.worker.onerror = () => { job.worker.terminate(); done(); };
    job.worker.onmessage = ({ data }) => {
      if (!data.rec && !data.error) return;   // a reply that was still on its way
      job.worker.terminate();
      done(data.rec && keepAttempt(Object.assign(data.rec, { key: job.key, net: job.net })));
    };
  });
  job.worker.postMessage({ action: "record" });
}

function playEvening() {
  closePlayback();
  loadGhosts();
  const terrain = activeTerrain(), net = game.net, seed = 7;
  const places = new Map(allPlaces(terrain, net).map(p => [p.id, p]));
  const ev = { terrain, net, seed, places, pitches: terrain.places.filter(p => p.pitch),
    t: 0, log: [], logMax: 0, marks: [], people: [], standing: [], serving: [], extras: [], incidents: [],
    routes: terrain.flows.map(flow => ({ flow, acc: 0, spawned: 0, arrived: 0, delay: 0, points: 0, onTime: 0 })),
    cells: new Map(), hot: new Map(), cellPeak: new Map(), edgeUse: new Map(), queues: new Map(), doses: new Map(),
    audiences: new Map(), aid: [], medics: [], penalty: 0, boarded: 0 };
  freshSpots(ev);
  const worker = new Worker("src/evening-worker.js");
  const edges = [...net.edges.values()];
  const job = playback = { ev, worker, run: 1, pending: [], frames: [], buffers: [], since: 0, fraction: 1, trailsSynced: false,
    nodes: [...net.nodes.keys()], edges, people: [], key: ghost.key, net: saveNetwork(net), practice: game.part !== null,
    paths: edges.map(e => isBridge(e.kind) ? { span: crossingSpan(net, e) } : null) };
  const failed = message => {
    if (playback !== job) return;
    console.error(message);
    worker.terminate();
    stopEvening();
    refuse(L("The simulation stopped. Reload the page and try again."), true);
  };
  worker.onerror = e => failed(e.message);
  worker.onmessage = ({ data }) => {
    if (playback !== job) return;
    if (data.error) { failed(data.error); return; }
    if (data.trailsOnly) {
      if (data.run === job.run) applyTracks(job.ev, data);
      return;
    }
    const request = job.pending.shift();
    if (job.queued) {
      // A seek or the result supersedes all outstanding work. Only the last
      // target of a scrub matters, and it always gets a complete snapshot.
      if (!job.pending.length) {
        sendPlayback(job, job.queued);
        job.queued = null;
      }
    } else if (data.progress !== undefined) {
      $("busyat").textContent = clockText(data.progress / 60);
      request.more = true;
      sendPlayback(job, request);
    } else if (request.action === "play") {
      // If paused, hold this reply until resume. Never move a paused clock.
      if (data.state && game.mode === "evening") job.frames.push(data);
    } else {
      displayFrame(job, data);
      job.fraction = 1; job.since = job.interval = game.acc = 0;
      if (request.action === "seek") completeSeek(ev);
      else finish();
    }
  };
  worker.postMessage({ action: "start", terrain, net, seed, heads: HEADS, labels: terrain.flows.map(flowName), part: game.part });
  return ev;
}

function sendPlayback(job, request) {
  const showTrails = !!trails.on;
  if (!showTrails) job.trailsSynced = false;
  request = { ...request, trails: showTrails };
  job.pending.push(request);
  const poses = job.buffers.pop();
  if (poses) job.worker.postMessage({ ...request, poses }, [poses.buffer]);
  else job.worker.postMessage(request);
}

function syncTrails(ev) {
  const job = playback;
  if (!job || job.ev !== ev || !trails.on || job.trailsSynced) return;
  job.trailsSynced = true;
  job.worker.postMessage({ action: "trails" });
}

function applyTracks(ev, data) {
  if (!data.tracks) return;
  const h = trailHistory(ev);
  h.tick = data.tick; h.count = data.count;
  for (const frame of data.tracks) h.frames[frame.slot] = frame;
}

function requestPlayback(action) {
  const job = playback, { ev } = job, seek = game.seek;
  const request = { action, target: seek?.target ?? Infinity, jump: seek?.jump || 0,
    bars: ev.log.length, incidents: ev.incidents.length, part: game.part, until: partSpan()[1] };
  job.frames.length = 0;
  if (job.pending.length) job.queued = request;
  else sendPlayback(job, request);
}

function displayFrame(job, data) {
  const { ev } = job, { state, crowd, peaks, result, tracks, tick, count } = data;
  if (job.run !== data.run) {
    job.run = data.run;
    job.people = [];
    job.trailsSynced = false;
    ev.incidents = [];
    trailRuns.delete(ev);
  }
  for (let i = 0; i < state.incidents.length; i++) if (ev.incidents[i]?.told) state.incidents[i].told = true;
  Object.assign(ev, state);
  for (let i = 0; i < ev.routes.length; i++) ev.routes[i].flow = ev.terrain.flows[i];
  if (peaks && !result) for (let i = 0; i < peaks.length; i += 3)
    ev.cellPeak.set(peaks[i], [peaks[i + 1], peaks[i + 2]]);
  if (result) {
    // Advice follows edges by reference in the player's original network.
    ev.adj = adjacency(ev.net);
    ev.access = new Map([...ev.places.keys()].map(id => [id, accessNodes(ev.net, id)]));
    for (const { cause } of [ev.peak, ...ev.incidents]) if (cause?.edge) cause.edge = ev.net.edges.get(cause.edge.id);
  }
  if (tracks) {
    job.trailsSynced = true;
    applyTracks(ev, data);
  } else {
    job.trailsSynced = false;
  }
  unpackPeople(ev, job, crowd);
  job.buffers.push(crowd.poses);
}

function advancePlayback(elapsed, real, fast) {
  const job = playback, ev = job.ev;
  game.acc += elapsed;
  job.since += real;
  if (job.frames.length) {
    // Every reply contains changes since the previous one, including arrivals
    // and trail samples. Apply both when a slow draw spans two replies.
    for (const data of job.frames) displayFrame(job, data);
    job.frames.length = 0;
    job.interval = Math.min(STEP, job.since);
    job.since = 0;
  }
  // Draw the last measured step smoothly, even when a step takes several
  // frames to compute. Never predict a position beyond the worker's clock.
  job.fraction = job.interval ? Math.min(1, job.since / job.interval) : 1;
  if (job.pending.length >= 2 || game.acc < STEP || ev.done || partOver(ev) || ev.t >= game.replay?.spot.t) return;
  const steps = Math.min(60, Math.floor(game.acc / STEP));
  game.acc -= steps * STEP;
  if (game.acc >= STEP) game.acc = 0;
  sendPlayback(job, { action: "play", steps, budget: fast ? 24 : 12, target: game.replay?.spot.t ?? Infinity,
    part: game.part, until: partSpan()[1] });
}
