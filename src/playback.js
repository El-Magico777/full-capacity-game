"use strict";

// Rules and measurements shared by the evening worker and the player.
const CROWDED = 2;   // people per m² from which a stretch of the evening counts as busy
const JAM = 2;   // people per m² from where a spot slows everyone down, though nobody faints yet
const crowdStart = (log, i) => log[i] >= CROWDED && log.slice(Math.max(0, i - 4), i).every(v => v < CROWDED);
// A part tried by itself counts its busiest spot from its own start.
const freshSpots = ev => { ev.peak = { rho: 0, t: ev.t, x: 0, y: 0 }; ev.spots = []; };

// Auto, the automatic speed. The first time it goes by how busy it is: quickly while there is room everywhere (fastest when
// hardly anyone walks), slower as the busiest spot fills up from CROWDED on, slowly once it is dangerous, and slowest just
// after an incident. It also eases off for a moment where a stream of visitors sets off, so the player sees where they go.
// From the second attempt on the player has seen what is busy but harmless. Then it runs quickly, except around the
// moments the last attempt went wrong and where a spot reaches DANGER now, and slowly while a danger timer runs there.
const PILOT_FAST = 18, PILOT_QUIET = 32, PILOT_START = 8, PILOT_SLOW = 3, PILOT_OLD = 8, PILOT_AFTER = 2;   // PILOT_OLD: a spot that stays dangerous after its incident; PILOT_AFTER: just after an incident
const PILOT_WRONG = 5, PILOT_NEAR = 8;   // from the second attempt on: where the last one went wrong; a spot that reaches DANGER, before its timer runs
// Moves pilot (speed, and the spot to watch until a moment on the clock of the page) on by real seconds. known is the
// density log as far as this evening was played, which is ahead of the clock after going back; last is the recording of
// the last attempt, or null.
function steerPilot(pilot, ev, known, last, real, now) {
  // a spot that had its incident a while ago is old news: only somewhere new slows the evening right down again
  const old = ev.incidents.filter(i => ev.t - i.t >= 20), latest = ev.incidents[ev.incidents.length - 1];
  const fresh = latest && ev.t - latest.t < 20 && !old.some(i => dist(i.x, i.y, latest.x, latest.y) < 14);
  let hot = 0, x = 0, y = 0;
  for (const [k, s] of ev.hot) {
    if (s <= hot) continue;
    const [cx, cy] = cellMid(k);
    if (!old.some(i => dist(i.x, i.y, cx, cy) < 14)) { hot = s; x = cx; y = cy; }
  }
  if (fresh) { pilot.spot = latest; pilot.until = now + 2500; }
  else if (hot >= 3) {
    // stay with the spot being watched unless the trouble is somewhere else
    if (!pilot.spot || now > pilot.until || dist(x, y, pilot.spot.x, pilot.spot.y) > 14) pilot.spot = { x, y };
    pilot.until = now + 2500;
  }
  // how busy it is now, or will be within the next second or so of watching when that is known
  const ahead = ev.t + pilot.speed * SPEED_BASE * 1.2;
  let rho = Math.max(ev.logMax, ev.log[ev.log.length - 1] || 0);
  for (let i = Math.floor(ev.t / 15); i < known.length && i * 15 < ahead; i++) rho = Math.max(rho, known[i]);
  const calm = ev.people.length < 12 ? PILOT_QUIET : PILOT_FAST;
  // an evening that was stopped says nothing about the rest of it
  const again = last && (last.whole || ev.t < last.end);
  let want = calm;
  if (again) {
    if (rho >= DANGER) want = PILOT_NEAR;
    if (wentWrong(last, ev.t)) want = PILOT_WRONG;
    if (hot >= 3) want = PILOT_SLOW;
  } else {
    want *= (PILOT_SLOW / calm) ** Math.min(1, Math.max(0, (rho - CROWDED) / (DANGER - CROWDED) * 1.25));
    if (ev.routes.some(r => ev.t >= r.flow.t0 * 60 - 10 && ev.t < r.flow.t0 * 60 + 20)) want = Math.min(want, PILOT_START);
    if (rho >= DANGER && now >= pilot.until && old.length) want = Math.max(want, PILOT_OLD);
  }
  if (fresh) want = PILOT_AFTER;
  // trouble may come on quickly at full speed, so it brakes harder there
  pilot.speed += (want - pilot.speed) * Math.min(1, real * (again && want < pilot.speed ? 6 : 3));
}

// Walking lines: retain 20 seconds of measured movement even when the layer is off.
// Each ring slot holds one interval of x1,y1,x2,y2,route segments. Reusing the
// buffers avoids shifting one array per visitor per step. No simulation state is changed.
const TRAIL = 20, TRAIL_STEP = 0.4;
const trailRuns = new WeakMap();
let nextTrailRun = 1;

function trailHistory(ev) {
  if (!trailRuns.has(ev)) {
    trailRuns.set(ev, { id: nextTrailRun++, frames: Array.from({ length: TRAIL / TRAIL_STEP }, () => ({ used: 0 })),
      tick: -1, count: 0 });
  }
  return trailRuns.get(ev);
}

function noteTrails(ev) {
  const step = Math.round(ev.t * 10);
  if (step % 4) return;
  const h = trailHistory(ev), tick = step / 4;
  if (tick === h.tick) return;
  if (tick !== h.tick + 1) {
    // A long seek can skip everything before the last 20 seconds.
    for (const f of h.frames) f.used = 0;
    h.count = 0;
  }
  h.tick = tick;
  const frame = h.frames[tick % h.frames.length];
  h.count -= frame.used;
  frame.used = 0;
  const people = ev.people, runId = h.id, prevTick = tick - 1;
  for (let idx = 0; idx < people.length; idx++) {
    const p = people[idx];
    if (p.state !== "walk" || p.down) continue;
    // Never bridge a gap while someone was in a queue or being served.
    if (p._trRun === runId && p._trTick === prevTick && (p.x !== p._trX || p.y !== p._trY)) {
      if (!frame.data || frame.used * 5 === frame.data.length) {
        const data = new Float32Array(Math.max(320, frame.used * 10));
        if (frame.data) data.set(frame.data);
        frame.data = data;
      }
      const data = frame.data, i = frame.used++ * 5;
      data[i] = p._trX; data[i + 1] = p._trY; data[i + 2] = p.x; data[i + 3] = p.y; data[i + 4] = p.r;
    }
    p._trRun = runId; p._trX = p.x; p._trY = p.y; p._trTick = tick;
  }
  h.count += frame.used;
}

// The result shows an earlier crowd, not the walkers at the end of the run.
// Pair each of its snapshots with the movement measured on that same step.
function noteMotion(ev, firstIncident, snapshotDirections) {
  let arrows;
  const remember = spot => {
    if (spot?.t !== ev.t || !spot?.shot || spot.motion) return;
    arrows ??= snapshotDirections(ev.people, STEP);
    spot.motion = arrows;
  };
  for (let i = firstIncident; i < ev.incidents.length; i++) remember(ev.incidents[i]);
  remember(ev.peak);
  remember(ev.crossing);
  for (const route of ev.routes) remember(route.queuePeak);
}

// The two ends use the same insertion order for nodes and edges. Only bridge
// walkers need a path in the view. Their deck span stays on the page.
const VIEW_STATES = ["walk", "queue", "settle", "stand", "out"];
const VIEW_PROFILES = ["", "regular", "relaxed", "hurried", "unfamiliar", "friends"];
const POSE_SIZE = 15;

// One reusable transferable buffer. No paths, partner references, route tables
// or other simulation objects travel with each visitor. Keep double precision
// for positions and the colour seed (also used to place the extra figures).
function packPeople(ev, cache, poses, full) {
  const { people, standing, serving, extras, standingVersion } = ev;
  // A pure append needs only the new arrivals. A removal also bumps the
  // version, so it can never look like an append of the same size.
  const keep = !full && standing.length - cache.count === standingVersion - cache.version ? cache.count : 0;
  cache.count = standing.length;
  cache.version = standingVersion;
  const size = (people.length + standing.length - keep + serving.length + extras.length) * POSE_SIZE;
  if (!poses || poses.length < size) poses = new Float64Array(Math.ceil(size * 1.25));
  let j = 0;
  function pack(list, from = 0) {
    for (let i = from; i < list.length; i++) {
      const p = list[i];
      // The simulation carries twin over to the extra walking away from
      // an exit. Here it is the handle of that same figure on the page.
      poses[j++] = p.twin ??= cache.next++;
      poses[j++] = p.x; poses[j++] = p.y;
      poses[j++] = p.prevX; poses[j++] = p.prevY;
      poses[j++] = p.hd; poses[j++] = p.stride; poses[j++] = p.c;
      poses[j++] = VIEW_STATES.indexOf(p.state); poses[j++] = p.level;
      poses[j++] = p.down ? 1 : 0; poses[j++] = VIEW_PROFILES.indexOf(p.profile);
      poses[j++] = p.at ? cache.nodes.get(p.at) : -1;
      poses[j++] = p.level === 1 && p.edge ? cache.edges.get(p.edge) : -1;
      poses[j++] = p.r;
    }
  }
  pack(people); pack(standing, keep); pack(serving); pack(extras);
  return { poses, active: people.length, keep, standing: standing.length, standingVersion,
    serving: serving.map(({ q, tx, ty, slot }) => ({ q, tx, ty, slot })),
    extras: extras.map(({ node, outing, hang, home, dest, rho, waitingForFriend }) =>
      ({ node, outing, hang, home, dest, rho, waitingForFriend })) };
}

function unpackPeople(ev, cache, crowd) {
  const { poses, active, keep, standing, standingVersion, serving, extras } = crowd;
  let j = 0;
  function unpack(list, count, from = 0) {
    list.length = count;
    for (let i = from; i < count; i++) {
      // Keep the same object for Follow even when someone changes lists.
      // Allocate the whole pose at once, including the renderer's twin slot.
      const id = poses[j++], p = cache.people[id] ??= {
        x: 0, y: 0, prevX: 0, prevY: 0, hd: 0, stride: 0, c: 0, state: "", level: 0,
        down: false, profile: "", at: "", edge: null, path: null, r: 0, twin: undefined
      };
      list[i] = p;
      p.x = poses[j++]; p.y = poses[j++];
      p.prevX = poses[j++]; p.prevY = poses[j++];
      p.hd = poses[j++]; p.stride = poses[j++]; p.c = poses[j++];
      p.state = VIEW_STATES[poses[j++]]; p.level = poses[j++];
      p.down = !!poses[j++]; p.profile = VIEW_PROFILES[poses[j++]];
      const at = poses[j++];
      p.at = at < 0 ? "" : cache.nodes[at];
      const bridge = poses[j++];
      p.edge = bridge < 0 ? null : cache.edges[bridge];
      p.path = bridge < 0 ? null : cache.paths[bridge];
      p.r = poses[j++];
    }
  }
  unpack(ev.people, active); unpack(ev.standing, standing, keep);
  unpack(ev.serving, serving.length); unpack(ev.extras, extras.length);
  ev.standingVersion = standingVersion;
  for (let i = 0; i < serving.length; i++) Object.assign(ev.serving[i], serving[i]);
  for (let i = 0; i < extras.length; i++) Object.assign(ev.extras[i], extras[i], { extra: true });
}
