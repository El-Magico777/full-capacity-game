"use strict";

// Save a clip: a short video of the player's own evening to post or send, made in this browser. It shows the same minute
// at the same spot twice: the first attempt, where the crowd gets stuck, over the last one. The recordings of the ghost
// (ui-ghost.js) hold both. Every picture is drawn at its own moment (shoot in view3d.js), so a slow computer takes longer
// to make the same smooth clip.
const CLIP = { w: 1080, h: 1920, fps: 30, seconds: 15, pace: 3, outcome: 4, bitrate: 5e6, address: "el-magico777.github.io/full-capacity-game" };
const CLIP_RUN = 30;   // pictures of one half drawn in a row: going to the other design is a lot of work
const clip = { config: null, job: 0, url: "", studio: Promise.resolve() };   // job: the clip being made, or 0; studio: until the game has its view back

// H.264 plays on every phone and in every app. Probe only when a result or limit screen opens (or openClip runs),
// because VideoEncoder.isConfigSupported takes hundreds of milliseconds right after startup.
let clipProbe = null;
function probeClip() {
  if (clipProbe) return clipProbe;
  clipProbe = (async () => {
    if (!window.VideoEncoder || new URLSearchParams(location.search).get("look") === "classic") return null;
    for (const codec of ["avc1.640028", "avc1.4d0028", "avc1.42e028"]) {
      const config = { codec, width: CLIP.w, height: CLIP.h, bitrate: CLIP.bitrate, framerate: CLIP.fps, latencyMode: "quality", avc: { format: "avc" } };
      if ((await VideoEncoder.isConfigSupported(config).catch(() => null))?.supported) return config;
    }
    return null;
  })();
  clipProbe.then(config => { clip.config = config; $("rclip").hidden = $("lclip").hidden = !config; });
  return clipProbe;
}
{
  const watch = new MutationObserver(() => {
    if (!$("result").hidden || !$("limit").hidden) { watch.disconnect(); probeClip(); }
  });
  for (const id of ["result", "limit"]) watch.observe($(id), { attributes: true, attributeFilter: ["hidden"] });
}

// ---------- what the clip shows ----------
// The visitors within r metres of a spot who are on their way and hardly get on at that moment, and all on their way there.
function crowdNear(rec, t, x, y, r) {
  let stuck = 0, all = 0;
  recordedCrowd(rec, t, (i, px, py, hd, flags, speed) => {
    if (flags & (REC_STAND | REC_LEVEL) || dist(px, py, x, y) > r) return;
    all++; if (speed < 0.3) stuck++;
  });
  return { stuck, all };
}
// Where a recorded evening was busiest: the top of every half minute.
function busyMoments(rec) {
  const out = [];
  for (let from = 0; from < rec.rho.length; from += 30) {
    let k = from;
    for (let i = from; i < Math.min(from + 30, rec.rho.length); i++) if (rec.rho[i] > rec.rho[k]) k = i;
    if (rec.rho[k] >= 1) out.push({ t: k + 1, x: rec.hx[k], y: rec.hy[k], rho: rec.rho[k] });
  }
  return out.sort((a, b) => b.rho - a.rho);
}
// The incidents that made an evening fail: not the ones where a first-aid post was there in time.
const crushes = rec => rec.incidents.filter(i => !i.aid);
// Where and when the first attempt went wrong and the last one did not: of the places where people fainted, or else of the
// busiest ones, the one with the most people stuck in the first attempt and the fewest in the last. A last attempt that
// leads everyone round the spot shows an empty path, so with people in both halves when that can be. Null when there is
// nothing to compare.
function clipPair(first, last) {
  if (!first || first === last || first.net === last.net || first.passed || !loadNetwork(game.terrain, first.net)) return null;
  const fainted = crushes(first).length > 0;
  return (fainted ? crushes(first) : busyMoments(first).slice(0, 20)).filter(m => m.t < last.end).map(m => {
    const then = crowdNear(first, m.t, m.x, m.y, 12), now = crowdNear(last, m.t, m.x, m.y, 12);
    return { m, gain: Math.min(then.stuck, 250) - now.stuck, both: now.all >= 12 };
  }).filter(s => fainted || s.gain > 15).sort((a, b) => b.gain + b.both * 100 - a.gain - a.both * 100)[0]?.m || null;
}
const clipPeople = () => game.terrain.custom ? siteCrowd(game.terrain.site) : plannedVisitors(game.terrain, parseFloat(ghost.key.split("@")[1]));
const attemptName = (rec, other) => rec.n ? L(`Attempt ${rec.n}`) : other ? L("Before") : L("Now");
// How an attempt ended, in a few words, and whether that is good.
function clipOutcome(rec) {
  const { train } = game.terrain, fainted = crushes(rec).reduce((n, i) => n + i.count, 0);
  if (fainted) return [L(`${heads(fainted)} people fainted`), false];
  if (train && rec.whole) return [L(`${heads(rec.final)} people caught the train`), rec.passed];
  if (rec.passed) return [L("Everyone got through"), true];
  return [rec.left ? L(`${heads(rec.left)} people never got through`) : L("Too slow"), false];
}

// ---------- the pictures ----------
// The words stand clear of what the apps put over a video: their buttons on the right, their text at the bottom.
const CLIP_INK = "#f1f4f0", CLIP_FRAME = "#0c1110", CLIP_BAD = "#c8402e", CLIP_PAPER = "#f4efe2";
const clipFonts = { head: '900 60px "Big Shoulders Display"', text: '700 60px "Bricolage Grotesque"' };
// Words on a plate against the left edge, with y the top; gives where the plate ends.
function clipPlate(g, text, y, size, fill, ink) {
  g.font = clipFonts.head.replace("60", size);
  const w = Math.min(g.measureText(text).width, 820), h = Math.round(size * 1.16);
  g.fillStyle = fill; g.fillRect(0, y, w + 96, h);
  g.fillStyle = ink; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(text, 60, y + h * 0.54, w);
  return y + h;
}
function clipLine(g, text, y, font, size) {
  g.font = clipFonts[font].replace("60", size); g.fillStyle = CLIP_INK; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(text, CLIP.w / 2, y, CLIP.w - 100);
}

// Some of the visitors near a spot who are on their way, as [x, y].
function clipCrowd(rec, t, x, y, r) {
  const out = [];
  recordedCrowd(rec, t, (i, px, py, hd, flags) => { if (!(flags & (REC_STAND | REC_LEVEL)) && dist(px, py, x, y) < r) out.push([px, py]); });
  return out.filter((p, i) => i % Math.ceil(out.length / 14) === 0);
}
// In a clip the camera comes slowly closer and goes a little round: where it is at part u of the way.
const clipMove = (camera, u) => ({ ...camera, dist: camera.dist * (1.08 - 0.16 * u), yaw: camera.yaw - 0.13 + 0.26 * u });
// The camera that sees the crowd of every half best, with nothing in front of it: close by, and rather low. Trees are
// quick to test and rule most cameras out; the best few also have to look past the buildings, from start to end.
function clipCamera(halves, spot, h) {
  const crowds = halves.map((half, i) => ({ rec: half.rec, at: clipCrowd(half.rec, spot.t, spot.x, spot.y, i ? 20 : 14) })).filter(c => c.at.length);
  const mean = k => crowds[0] ? crowds[0].at.reduce((n, p) => n + p[k], 0) / crowds[0].at.length : [spot.x, spot.y][k];
  const aim = { x: mean(0), z: mean(1), w: CLIP.w, h };
  const around = [4, 8, 12, 16].flatMap(r => [0, 1, 2, 3, 4, 5, 6, 7].map(i => [aim.x + r * Math.cos(i * Math.PI / 4), aim.z + r * Math.sin(i * Math.PI / 4)]));
  let cameras = [];
  for (const dist of [22, 29]) for (const pitch of [0.6, 0.85, 1.05]) for (let i = 0; i < 12; i++) {
    const yaw = Math.PI / 2 + i * Math.PI / 6, c = Math.cos(yaw), s = Math.sin(yaw), k = dist / 30;
    // the crowd a little to the right and below the middle, clear of the words
    const from = { ...aim, x: aim.x - (2.5 * s + 3 * c) * k, z: aim.z + (2.5 * c - 3 * s) * k, dist, pitch, yaw };
    cameras.push({ from, seen: -(dist > 25) * 0.2 - (pitch - 0.6) * 0.6 - Math.abs(Math.sin(from.yaw - Math.PI / 2)) * 0.05 });
  }
  for (const solid of [null, new Map()]) {
    // one attempt after the other: going to the other design is a lot of work
    for (const { rec, at } of crowds) {
      const some = solid ? at.filter((p, i) => i % 3 === 0) : at, ways = solid ? [0, 1] : [0.5];
      for (const camera of cameras) camera.seen += Math.min(...ways.map(u => view3d.api.studioSees(rec, some, clipMove(camera.from, u), solid))) * (solid ? 2 : 1) / some.length;
    }
    if (!solid) for (const { rec } of halves) for (const camera of cameras) camera.seen += view3d.api.studioSees(rec, around, camera.from) * 3 / around.length;   // trees make way for paths, so each has its own
    cameras = cameras.sort((a, b) => b.seen - a.seen).slice(0, 10);
  }
  return cameras[0].from;
}

// A peak on land often catches just the tail of a boatload. For a successful
// single attempt follow the fullest crossing into port and watch it empty.
function ferryArrival(rec, net) {
  if (!rec.passed) return null;
  let best = null, most = 0;
  for (const e of net.edges.values()) if (e.kind === "ferry") {
    const line = ferryLine(...edgeEnds(net, e).sort((a, b) => a.x - b.x));
    for (let t = line.half; t < rec.end; t += line.half) {
      const { center, fromA } = ferryAt(line, t - 1);
      const x = line.a.x + line.ux * center, y = line.a.y + line.uy * center;
      let riders = 0;
      recordedCrowd(rec, t - 1, (i, px, py, hd, flags) => {
        if (flags & REC_RIDE && dist(px, py, x, y) <= FERRY.length / 2) riders++;
      });
      if (riders > most) { most = riders; best = { t, ferry: line, dir: fromA ? 1 : -1 }; }
    }
  }
  return best;
}

// Works out what to show and gives the picture of every moment: halves, each with its place on the picture.
function clipFilm(net) {
  const { last, first } = ghost, wrong = clipPair(first, last), base = game.terrain;
  const spot = wrong || crushes(last)[0] || ferryArrival(last, net) || busyMoments(last)[0] || { t: last.end / 2, x: W / 2, y: H / 2 };
  const recs = wrong ? [first, last] : [last], h = CLIP.h / recs.length, length = CLIP.seconds * CLIP.pace;
  const from = clamp(spot.t - length * (spot.ferry ? 0.5 : 0.6), 0, Math.max(0, Math.min(...recs.map(rec => rec.end)) - length)), end = CLIP.seconds - CLIP.outcome;
  const film = { spot, halves: recs.map((rec, i) => ({ rec, y: i * h, h, moves: { t: from, who: [] }, name: attemptName(rec, wrong && !i), outcome: clipOutcome(rec) })),
    shot(s) {
      const t = from + s * CLIP.pace, camera = clipMove(this.camera, s / CLIP.seconds);
      if (spot.ferry) {
        const { a, ux, uy } = spot.ferry;
        // Look a few metres up the pier while the gates are open.
        const docked = clamp((t - spot.t) / (FERRY.unload + FERRY.load), 0, 1);
        const d = ferryAt(spot.ferry, t).center + spot.dir * FERRY.length / 2 * Math.sin(docked * Math.PI);
        camera.x = a.x + ux * d; camera.z = a.y + uy * d;
      }
      return { ...camera, t, clock: s };
    },
    words(g, s) {
      for (const half of this.halves) {
        const y = clipPlate(g, half.name, half.y + (half.y ? 110 : 150), 112, CLIP_FRAME, CLIP_INK);
        if (s > end) clipPlate(g, half.outcome[0], y, 76, half.outcome[1] ? CLIP_PAPER : CLIP_BAD, half.outcome[1] ? CLIP_FRAME : CLIP_INK);
      }
      const y = this.halves.length > 1 ? CLIP.h / 2 : 1450;
      g.fillStyle = CLIP_FRAME; g.fillRect(0, y - 75, CLIP.w, 150);
      if (s > end) { clipLine(g, "Full Capacity", y - 26, "head", 72); clipLine(g, CLIP.address, y + 38, "text", 38); }
      else if (wrong) { clipLine(g, L("Same crowd. Different paths."), y - 26, "head", 72); clipLine(g, L(`${base.name} · ${fmt(clipPeople())} people`), y + 38, "text", 38); }
      else { clipLine(g, base.name, y - 26, "head", 72); clipLine(g, L(`${fmt(clipPeople())} people have to get through`), y + 38, "text", 38); }
    } };
  film.camera = spot.ferry
    ? { w: CLIP.w, h, dist: 34, pitch: 0.56, yaw: Math.atan2(spot.ferry.uy, spot.ferry.ux) + Math.PI / 2 - spot.dir * 0.5 }
    : clipCamera(film.halves, spot, h);
  return film;
}

// ---------- making it ----------
// Lets the page breathe between two pictures, also in a tab that is out of sight.
const nextTurn = (() => { const { port1, port2 } = new MessageChannel(), waiting = []; port1.onmessage = () => waiting.shift()(); return () => new Promise(done => { waiting.push(done); port2.postMessage(0); }); })();

// Draws and encodes the whole film. shown(part) after every picture; gives the file, or null when stopped() says so.
async function makeClip(film, canvas, stopped, shown) {
  const g = canvas.getContext("2d"), total = CLIP.seconds * CLIP.fps, chunks = [], api = view3d.api;
  let avcC = null, wrong = null;
  const encoder = new VideoEncoder({ error: e => { wrong = e; }, output(chunk, meta) {
    if (meta?.decoderConfig?.description) avcC ||= new Uint8Array(meta.decoderConfig.description.slice(0));
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data); chunks.push({ data, key: chunk.type === "key" });
  } });
  encoder.configure(clip.config);
  const ahead = [];   // the pictures of the upper half that wait for their lower one
  try {
    for (let from = 0; from < total; from += CLIP_RUN) for (const [k, half] of film.halves.entries()) for (let i = from; i < Math.min(total, from + CLIP_RUN); i++) {
      if (stopped()) return null;
      const s = i / CLIP.fps, drawn = api.shoot({ rec: half.rec, moves: half.moves, ...film.shot(s) });
      // the canvas of the game keeps its picture only until the page goes on
      if (k < film.halves.length - 1) ahead.push(new VideoFrame(drawn, { timestamp: 0 }));
      else {
        const upper = ahead.shift();
        if (upper) { g.drawImage(upper, 0, 0); upper.close(); }
        g.drawImage(drawn, 0, half.y);
        film.words(g, s);
        const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / CLIP.fps), duration: Math.round(1e6 / CLIP.fps) });
        encoder.encode(frame, { keyFrame: i % CLIP.fps === 0 });
        frame.close();
        shown((i + 1) / total);
      }
      while (encoder.encodeQueueSize > 8 && !wrong) await new Promise(done => encoder.addEventListener("dequeue", done, { once: true }));
      if (wrong) throw wrong;
      await nextTurn();
    }
    await encoder.flush();
    if (wrong) throw wrong;
    return mp4File({ ...CLIP, avcC, chunks });
  } finally {
    for (const frame of ahead) frame.close();
    if (encoder.state !== "closed") encoder.close();
  }
}

// ---------- the window over the game ----------
// The game stands still under it (frame in ui-frame.js) and does not hear the keys.
async function openClip() {
  if (!clip.config) await probeClip();
  if (!clip.config || clip.job) return;
  const job = clip.job = performance.now(), stopped = () => clip.job !== job, video = $("clipvideo"), canvas = $("clipcanvas");
  await ghost.kept; await ghost.ready; await clip.studio;
  if (stopped()) return;
  const net = ghost.last && loadNetwork(game.terrain, ghost.last.net);
  if (!net) { clip.job = 0; refuse(L("There is no evening to make a clip of yet.")); return; }
  $("clip").showModal();
  const done = part => { $("clipbar").style.width = part * 100 + "%"; $("clippart").textContent = Math.floor(part * 100) + "%"; };
  $("clipnote").textContent = "";
  canvas.hidden = $("clipbusy").hidden = false; video.hidden = $("clipready").hidden = $("clipfail").hidden = true;
  done(0);
  let file = null, leave;
  clip.studio = new Promise(done => { leave = done; });
  try {
    await Promise.all([view3d.api.openStudio(), ...Object.values(clipFonts).map(font => document.fonts.load(font))]);
    if (stopped()) return;
    const film = clipFilm(net);
    $("clipnote").textContent = film.halves.length > 1 ? L("The same spot at the same time, in your first and your last attempt.") : L("Play this site again and the clip can compare two attempts.");
    file = await makeClip(film, canvas, stopped, done);
  }
  catch (error) { console.error(error); if (!stopped()) { $("clipbusy").hidden = true; $("clipfail").hidden = false; } }
  finally { view3d.api.closeStudio(); leave(); }
  if (stopped() || !file) return;
  clip.url = URL.createObjectURL(file);
  video.src = $("clipsave").href = clip.url;
  $("clipsave").download = `full-capacity-${game.terrain.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.mp4`;
  $("clipsize").textContent = L(`${CLIP.seconds} seconds · ${(file.size / 1e6).toFixed(1)} MB`);
  canvas.hidden = $("clipbusy").hidden = true; video.hidden = $("clipready").hidden = false;
  video.play().catch(() => {});
  $("clipsave").focus();
}
$("clip").onclose = () => {
  clip.job = 0;
  $("clipvideo").removeAttribute("src"); $("clipvideo").load();
  if (clip.url) URL.revokeObjectURL(clip.url);
  clip.url = "";
};
for (const id of ["clipstop", "clipclose", "clipquit"]) $(id).onclick = () => $("clip").close();
$("rclip").onclick = $("lclip").onclick = openClip;
