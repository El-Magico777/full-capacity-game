// Full Capacity: sound. CC0 recordings and arrangements (sounds/README.md) in layers whose levels glide with what happens; the frame
// tells what there is to hear (sound.scene), single sounds are played by name (sound.play). Every file is normalised
// (loops to -23 LUFS), so the mix is the gains below. Until a file has loaded, or when it cannot, it is simply silent.
const sound = (() => {
  // the mix: each layer at its fullest, and each single sound
  const LOOPS = { park: 0.24, evening: 0.29, crowd: 0.23, audience: 0.21, packed: 0.29, music: 0.30, canopy: 0.36, headliner: 0.39,
    terrace: 0.23, atrium: 0.14, market: 0.14, rain: 0.41 };
  const SINGLE = { cheer: 0.26, arrival: 0.22, whistle: 0.26, linecheck: 0.11, siren: 0.4, place: 0.22, erase: 0.2, deny: 0.2, tick: 0.12, go: 0.2, win: 0.2, fail: 0.2 };
  const UI_CUES = ["place", "erase", "deny", "tick", "go", "win", "fail"];
  const FADE = 3;   // seconds two passes of a loop overlap
  const BEAT = 60 / 124;
  const buffers = {}, layers = {}, acts = ["canopy", "headliner"], checked = new WeakSet();
  const pending = new Set(), retryAfter = {};
  const announcements = new Set(), encore = new WeakMap();
  let seeking = false, seekCheck = null;
  let epoch = null, act = null, band, stagePan, crowdPan, whistleAt = 0;
  let ac = null, out, world, music, voices, hall, stands, stageReturn, rainBand;
  let pulse, pulseRate, response, responseRate, wetRim;
  let frontRow, phrase = 0, phraseAt = 0;
  let cheerAt = 0, sirenAt = 0, callAt = 0, call = 0, help = false, held = false;
  const muted = () => store.get("cc2-mute", false);
  const volume = () => store.get("cc2-volume", 60);
  // 60 is the mix as made; the slider is heard as even steps
  const master = () => muted() ? 0 : (volume() / 60) ** 2;

  if (typeof window !== "undefined") {
    window.addEventListener("online", () => { for (const k in retryAfter) delete retryAfter[k]; });
  }

  function ensure(name) {
    if (!ac || muted() || buffers[name] || pending.has(name)) return;
    if (!(name in LOOPS) && !(name in SINGLE)) return;
    if (retryAfter[name] && performance.now() < retryAfter[name]) return;
    pending.add(name);
    fetch(`sounds/${name}.mp3`).then(r => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.arrayBuffer();
    }).then(data => ac.decodeAudioData(data)).then(b => {
      buffers[name] = b;
      if (layers[name]) startLoop(name, b);
      if (name === "music") startPulse(b);
    }, () => {
      pending.delete(name);
      retryAfter[name] = performance.now() + 10000;
    });
  }

  // Browsers only allow sound after the player has done something: the first click or key starts it.
  function unlock() {
    if (muted()) return;
    if (ac) { if (ac.state === "suspended") ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    // a limiter at the end, so a busy moment never distorts
    const limit = ac.createDynamicsCompressor();
    limit.threshold.value = -3; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.003; limit.release.value = 0.25;
    out = ac.createGain(); out.gain.value = master(); out.connect(limit).connect(ac.destination);
    // A single fader for the venue. Controls and results stay audible while the timeline is stopped.
    world = ac.createGain(); world.connect(out);
    pulse = ac.createGain(); pulse.gain.value = 0; pulse.connect(world);
    // A busy 3D frame can arrive seconds after a button or a jump on the timeline.
    window.addEventListener("keydown", syncTransport);
    window.addEventListener("click", syncTransport);
    window.addEventListener("pointerdown", syncTransport);
    window.addEventListener("pointermove", e => { if (e.buttons && e.target.id === "line") syncTransport(); });
    // Only the stage and nearby people move across the stereo field.
    function spatial(output, pan = 0) {
      if (!ac.createStereoPanner) return output;
      const node = ac.createStereoPanner();
      node.pan.value = pan;
      node.connect(output);
      return node;
    }
    stagePan = spatial(world);
    crowdPan = spatial(world);
    // the band is heard from far away: muffled, brighter as its stage comes to the middle of the view
    music = ac.createBiquadFilter(); music.type = "lowpass"; music.frequency.value = 300; music.connect(stagePan);
    band = ac.createGain(); band.gain.value = 0; band.connect(music);
    voices = ac.createBiquadFilter(); voices.type = "lowpass"; voices.Q.value = -4; voices.connect(crowdPan);
    // Only the nearby voices lose their low end. Leave that space for the band and the warning.
    frontRow = ac.createGain(); frontRow.gain.value = 0;
    const speech = ac.createBiquadFilter();
    speech.type = "highpass"; speech.frequency.value = 340;
    frontRow.connect(speech).connect(voices);
    // Early reflections on the public-address side of a stand or inside a hall.
    // Keep UI sounds and emergency cues on the direct path.
    function reflections(times, source = voices) {
      const send = ac.createGain();
      send.gain.value = 0;
      source.connect(send);
      for (const [seconds, level, pan] of times) {
        const delay = ac.createDelay(), gain = ac.createGain();
        delay.delayTime.value = seconds;
        gain.gain.value = level;
        send.connect(delay).connect(gain).connect(spatial(world, pan));
      }
      return send.gain;
    }
    hall = reflections([[0.022, 0.32, -0.5], [0.039, 0.24, 0.5], [0.055, 0.15, -0.22]]);
    stands = reflections([[0.086, 0.39, 0.52], [0.166, 0.25, -0.54]]);
    // A PA is not a clean stereo track on top of the player. Send only the stage
    // midrange across the field. The short, uneven returns spread around the crowd;
    // keeping the low end direct avoids a second, smeared kick.
    const speakers = ac.createBiquadFilter();
    speakers.type = "bandpass"; speakers.frequency.value = 880; speakers.Q.value = 0.52;
    music.connect(speakers);
    stageReturn = reflections([[0.033, 0.33, -0.75], [0.061, 0.26, 0.8], [0.109, 0.16, -0.27]], speakers);
    // Carve out the drum attack from the rain only while a warning is present.
    rainBand = ac.createBiquadFilter(); rainBand.type = "peaking";
    rainBand.frequency.value = 380; rainBand.Q.value = 0.95; rainBand.connect(world);
    for (const name in LOOPS) {
      layers[name] = ac.createGain(); layers[name].gain.value = 0;
      const stage = name === "music" || acts.includes(name);
      const crowd = name === "crowd" || name === "audience" || name === "packed" || name === "terrace" || name === "atrium";
      layers[name].connect(stage ? band : crowd ? voices : name === "rain" ? rainBand : world);
    }
    // Standalone tools (sound-regression, tools/geluid) run without game and expect all beds ready on unlock.
    // In the game, load only the tiny UI cues upfront and fetch ambient/venue/music files on demand.
    const eager = typeof game === "undefined" ? [...Object.keys(LOOPS), ...Object.keys(SINGLE)] : UI_CUES;
    for (const name of eager) ensure(name);
  }

  // Bake the three-second overlap into the tail once. The last sample then leads to the
  // sample at loopStart. Web Audio, not the next animation frame, owns every repeat.
  function startLoop(name, b) {
    const n = Math.min(Math.round(b.sampleRate * FADE), Math.floor(b.length / 2));
    const song = acts.includes(name);
    const copied = name === "music" || song || ["terrace", "atrium", "market", "audience", "packed"].includes(name);
    for (let channel = 0; channel < b.numberOfChannels; channel++) {
      const samples = b.getChannelData(channel);
      for (let i = 0; i < n; i++) {
        const a = i / n, j = samples.length - n + i;
        // The music ends on a copy of its first bars; unlike ambience it needs a linear crossfade.
        const enter = copied ? a : Math.sin(a * Math.PI / 2);
        const leave = copied ? 1 - a : Math.cos(a * Math.PI / 2);
        samples[j] = samples[j] * leave + samples[i] * enter;
      }
    }
    const src = ac.createBufferSource(), gain = ac.createGain();
    src.buffer = b; src.loop = true; src.loopStart = n / b.sampleRate;
    gain.gain.value = 0; gain.gain.setTargetAtTime(1, ac.currentTime, 0.45);
    src.connect(gain).connect(layers[name]);
    if (song) {
      // Both arrangements span 48 bars. Start them on one clock, even if they decode out of order.
      const when = ac.currentTime + 0.04, period = 48 * 4 * BEAT;
      if (epoch === null) epoch = when;
      src.loopEnd = Math.min(b.duration, src.loopStart + period);
      src.start(when, (when - epoch) % period);
    } else {
      // With the default end of zero Chromium can restart at sample zero, replaying
      // the faded intro instead of joining the three-second overlap to its next sample.
      src.loopEnd = b.duration;
      src.start();
    }
  }

  // A low double beat, cut from the opening kick of music.mp3. No synthetic alarm.
  // Leave silence in the loop so the beat has space to accelerate as the danger clock rises.
  function startPulse(b) {
    const rate = b.sampleRate, src = ac.createBufferSource(), low = ac.createBiquadFilter();
    // Four related groups rather than the very same hit on every beat. Keep the
    // first attack on time; the quieter answer can lean forward or hang back.
    const spacing = Math.round(rate * 0.92);
    const groups = [
      { second: 0.223, last: 0.39, weight: 1, answer: 0.66, skin: 1 },
      { second: 0.205, last: 0.38, weight: 0.86, answer: 0.76, skin: 0.72 },
      { second: 0.244, last: 0.428, weight: 0.97, answer: 0.6, skin: 1.08 },
      { second: 0.214, last: 0.409, weight: 0.9, answer: 0.73, skin: 0.85 },
    ];
    const pair = ac.createBuffer(1, groups.length * spacing, rate);
    const reply = ac.createBuffer(1, pair.length, rate);
    const input = b.getChannelData(0), samples = pair.getChannelData(0), accent = reply.getChannelData(0);
    const attack = Math.min(input.length, rate * 0.19);
    // Faster cuts from the same drum carry the attacks through rain and small speakers.
    // The upper one rolls off naturally in the low-pass as the beat accelerates.
    const rim = Math.min(input.length, attack * 2);
    const edge = (i, end) => i < end ? input[i] * (1 - i / end) : 0;
    for (let i = 0; i < attack; i++) {
      const skin = 1.48 * edge(i * 4, attack) + 2 * edge(i * 6, rim);
      const envelope = Math.min(1, i / (rate * 0.002), (0.19 - i / rate) / 0.05);
      const tip = edge(i * 5, attack) + 2.2 * edge(i * 8, rim) + 0.55 * edge(i * 2, rim);
      for (let j = 0; j < groups.length; j++) {
        const g = groups[j], at = i + j * spacing;
        samples[at] = (input[i] + skin * g.skin) * g.weight * envelope;
        samples[at + Math.round(g.second * rate)] = (input[i] + skin * (1.85 - g.skin)) * g.answer * envelope;
        // A lighter, higher third tap changes the rhythm, not just the volume.
        accent[at + Math.round(g.last * rate)] = tip * g.weight * envelope;
      }
    }
    low.frequency.value = 530; src.buffer = pair; src.loop = true; pulseRate = src.playbackRate;
    // Only the first pair needs help when rain masks the drum on a small speaker.
    // The dry mix and the later gallop keep their original colour and level.
    wetRim = ac.createBiquadFilter(); wetRim.type = "peaking";
    wetRim.frequency.value = 350; wetRim.Q.value = 0.94;
    src.connect(low).connect(wetRim).connect(pulse);
    const echo = ac.createBufferSource(), tone = ac.createBiquadFilter(), tap = ac.createGain();
    echo.buffer = reply; echo.loop = true; responseRate = echo.playbackRate;
    tone.frequency.value = 840; response = tap.gain; response.value = 0;
    echo.connect(tone).connect(tap).connect(pulse);
    // Sample-lock both halves of the phrase, including every later tempo change.
    const when = ac.currentTime + 0.04;
    src.start(when); echo.start(when);
  }

  // Short, wordless calls from the field recordings. Independent from ambient chatter:
  // a busy spot is not necessarily a dangerous one. Never repeat a missed call on a slow frame.
  // Use different groups of voices, not the whistle-like squeak in the original field take.
  const calls = [
    [2, 0.85, 0.94], [8, 0.9, 1.05], [15, 0.82, 1.02],
    [23, 1.02, 0.96], [30, 0.98, 1.08], [37, 1.07, 0.91],
  ];
  function warn(danger, now, wet) {
    // Suppress a short spike, then begin gently before the crowd starts calling out.
    const alert = Math.max(0, (danger - 0.08) / 0.92);
    // A pair while busy, a third answering tap when pressure persists, then a gallop.
    // Glide through each boundary and trade a little level for the new accent.
    const rising = Math.min(1, Math.max(0, (danger - 0.35) / 0.09));
    const urgent = Math.min(1, Math.max(0, (danger - 0.61) / 0.13));
    set(pulse.gain, 0.52 * Math.sqrt(alert) * (1 - 0.09 * rising), 0.18);
    // Make a narrow pocket for the rim during the first wet warning. Ease it
    // out as the response joins in, rather than making the whole alarm louder.
    const early = wet ? Math.max(0, Math.min(1, 22 * alert, 1.6 - 4.8 * alert)) : 0;
    set(rainBand.gain, -6 * Math.min(1, 9 * alert) - 3.8 * early, 0.24);
    if (wetRim) set(wetRim.gain, 4.6 * early, 0.14);
    if (pulseRate) {
      const rate = 0.8 + 0.4 * alert + 0.21 * rising + 0.35 * urgent;
      pulseRate.setTargetAtTime(rate, now, 0.2);
      responseRate.setTargetAtTime(rate, now, 0.2);
      set(response, 0.98 * rising, 0.14);
    }
    if (alert < 0.18 || now < callAt) return;
    const [offset, duration, rate] = calls[call % calls.length];
    if (!buffers.packed) return;
    callAt = now + 4.9 - 2.6 * alert + [0.2, -0.25, 0.36, -0.1][call % 4];
    call++;
    const src = ac.createBufferSource(), gain = ac.createGain();
    src.buffer = buffers.packed; src.playbackRate.value = rate;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.18 + 0.24 * alert, now + 0.18);
    gain.gain.linearRampToValueAtTime(0, now + duration / rate);
    announce(src, gain); src.start(now, offset, duration);
  }

  // A voice, whistle, warning or ovation from before a seek must not resume in the new scene.
  function announce(src, gain, destination = world) {
    announcements.add(gain);
    src.onended = () => announcements.delete(gain);
    src.connect(gain).connect(destination);
  }

  function once(name, level = 1) {
    if (!ac || ac.state !== "running") return;
    if (!buffers[name]) { ensure(name); return; }
    const src = ac.createBufferSource(), gain = ac.createGain();
    src.buffer = buffers[name]; gain.gain.value = SINGLE[name] * level;
    const venue = ["siren", "cheer", "arrival", "whistle", "linecheck"].includes(name);
    if (venue) announce(src, gain);
    else src.connect(gain).connect(out);
    src.start();
  }

  const set = (param, value, slow) => param.setTargetAtTime(value, ac.currentTime, slow);

  // Keep the last location (including rain and reflections) rather than starting an outdoor scene.
  function hold(stop) {
    if (held === stop) return;
    held = stop;
    set(world.gain, stop ? 0 : 1, stop ? 0.11 : 0.19);
  }

  // Watch only while a seek is in progress. Once it settles, ask the normal mixer for the
  // destination immediately, even if an animation frame is still waiting on the GPU.
  function syncTransport() {
    if (typeof game === "undefined" || game.mode !== "evening") { seeking = false; return; }
    if (game.seek) {
      if (!seeking) {
        seeking = true;
        hold(true);
        set(pulse.gain, 0, 0.045);
        for (const { gain } of announcements) {
          gain.cancelScheduledValues(ac.currentTime);
          set(gain, 0, 0.025);
        }
      }
      if (!seekCheck) seekCheck = setTimeout(() => { seekCheck = null; syncTransport(); }, 65);
      return;
    }
    if (seeking && game.ev && typeof hear === "function") hear(game.ev);
    seeking = false;
    hold(game.paused);
  }

  // Read only the live safety clocks, never the all-time peak. A risk on the far side of the
  // map must still be audible. The standalone sound room has no game or simulation.
  function dangerAt(ev) {
    let fraction = 0;
    for (const [key, seconds] of ev.hot) {
      if (ev.cells.get(key) / 4 >= DANGER) fraction = Math.max(fraction, seconds / DANGER_SECONDS);
    }
    return Math.min(1, fraction);
  }

  // Cross the last few metres at a door gradually. From above, hear a little of the
  // whole venue. At ground level only a stand, never the pitch, returns a long echo.
  function inside(area, x, y, margin = 0) {
    const d = Math.min(x - area.x0, area.x1 - x, y - area.y0, area.y1 - y) + margin;
    const a = Math.max(0, Math.min(1, (d + 9) / 18));
    return a * a * (3 - 2 * a);
  }

  // A match and a concert may share a map. Follow the bill, not the map name.
  const atPitch = (t, s) => t.places.some(p => p.pitch && (!s.color || p.color === s.color));
  function matchChanged() {
    if (typeof game === "undefined" || !game.terrain || !game.ev) return false;
    const min = game.ev.t / 60, before = (game.heard || "").split(",");
    return game.terrain.shows.some(s => atPitch(game.terrain, s)
      && ((min >= s.t0 && min < s.t1) !== before.includes(s.name)));
  }

  function listen(close, indoor, stadium, stage) {
    const t = game.terrain, ev = game.ev, camera = view3d.api.cam, x = camera.target.x, y = camera.target.z;
    const min = ev.t / 60, rightX = Math.sin(camera.yaw), rightY = -Math.cos(camera.yaw);
    const side = (dx, dy) => (dx * rightX + dy * rightY) / Math.sqrt(256 + dx * dx + dy * dy);
    let room = 0, nearest = Infinity, bandSide = 0, song = "canopy";
    for (const p of t.places) {
      if (indoor && p.kind === "hall") room = Math.max(room, inside(p.area, x, y));
      if (stadium && p.pitch) room = Math.max(room, inside(p.field, x, y) * (1 - inside(p.stage, x, y, 3)));
      if (p.kind !== "stage" || !p.stage || p.pitch || (t.id === "driedaags" && p.id === "theater")) continue;
      const dx = (p.stage.x0 + p.stage.x1) / 2 - x, dy = (p.stage.y0 + p.stage.y1) / 2 - y;
      const distance = dx * dx + dy * dy;
      if (distance >= nearest) continue;
      const show = t.shows.find(s => min >= s.t0 && min < s.t1 && (!s.color || s.color === p.color));
      if (show && stage) {
        nearest = distance;
        bandSide = side(dx, dy);
        song = t.shows.some(s => s.t0 < show.t0) ? "headliner" : "canopy";
      }
    }
    // A brief sound check before the first act, never on a sports field or during a quiet event.
    const first = t.shows.find(s => t.places.some(p => p.kind === "stage" && !p.pitch && (!s.color || s.color === p.color)));
    if (first && !stage && !indoor && !t.winter && !["protest", "stadsloop", "dorpsfeest"].includes(t.id)
        && min >= first.t0 - 0.25 && min < first.t0 - 0.12 && !ev.medics?.length && dangerAt(ev) < 0.4
        && !checked.has(ev) && buffers.linecheck) {
      once("linecheck"); checked.add(ev);
    }
    let count = 0, pan = 0;
    for (const list of [ev.people, ev.standing, ev.extras]) {
      const step = Math.max(1, Math.ceil(list.length / 48));
      for (let i = 0; i < list.length; i += step) {
        const dx = list[i].x - x, dy = list[i].y - y;
        const weight = Math.min(step, list.length - i) / (1 + (dx * dx + dy * dy) / 625) ** 2;
        pan += weight * side(dx, dy);
        count += weight;
      }
    }
    if (crowdPan.pan) set(crowdPan.pan, 0.54 * close * pan / (count + 2), 0.28);
    if (stagePan.pan) set(stagePan.pan, 0.39 * close * bandSide, 0.31);
    const match = stadium && t.shows.some(s => atPitch(t, s) && min < s.t1);
    return { room: room * close + (1 - close) * 0.55, song, match, concert: first && min >= first.t0 };
  }

  function perform(song, now) {
    if (song) ensure(song);
    // The existing drum loop remains a fallback on a slow or failed audio download.
    const chosen = !song ? null : buffers[song] ? song : buffers.music ? "music" : null;
    if (act === chosen) return;
    const at = epoch === null ? now : epoch + Math.max(0, Math.ceil((now - epoch) / BEAT)) * BEAT;
    for (const name of ["music", ...acts]) {
      const gain = layers[name].gain;
      gain.cancelScheduledValues(now);
      gain.setTargetAtTime(name === chosen ? LOOPS[name] : 0, at, 0.11);
    }
    act = chosen;
  }

  // Brief exchanges inside the audience, cut from the quiet parts of the existing
  // crowd recording. The continuous bed stays underneath. No short dialogue loop.
  const exchanges = [
    [6.4, 2.1], [16.2, 1.9], [1.5, 2.1], [20.4, 2.3], [9.3, 1.8],
    [24.5, 2.2], [4.1, 2.0], [18.2, 1.7], [12.1, 2.2], [22.7, 1.9],
    [0.1, 1.7], [8.2, 1.6], [14.2, 1.6], [3.1, 1.6], [19.9, 1.8],
    [25.1, 1.8], [5.4, 2.1], [17.6, 1.9], [10.0, 1.3],
  ];
  function overhear(amount, now) {
    set(frontRow.gain, amount, amount ? 0.21 : 0.055);
    if (amount < 0.025 || now < phraseAt || now < cheerAt) return;
    const [offset, duration] = exchanges[phrase % exchanges.length];
    const rate = [0.99, 1.035, 0.96, 1.02, 0.98][phrase % 5];
    const end = now + duration / rate;
    phraseAt = end + [3.2, 4.7, 2.8, 4.1, 5.1, 3.8, 2.7][phrase % 7];
    phrase++;
    const src = ac.createBufferSource(), gain = ac.createGain();
    src.buffer = buffers.crowd; src.playbackRate.value = rate;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + 0.36);
    gain.gain.setValueAtTime(1, end - 0.55);
    gain.gain.linearRampToValueAtTime(0, end);
    announce(src, gain, frontRow);
    src.start(now, offset, duration);
  }

  // The farther the camera is from the crowd, the less individual voices carry.
  function scene({ people = 0, close = 0, rain: wet = false, siren = false, stage = 0, building = false, urban = false, level = 1,
    venue = "outdoors", pressure = 0, danger = 0, silent = false } = {}) {
    if (!ac || ac.state !== "running" || muted()) return;
    const live = typeof game !== "undefined" && game.mode === "evening";
    if (live && (game.paused || game.seek)) return hold(true);
    if (live && game.ev) danger = dangerAt(game.ev);
    const now = ac.currentTime;
    hold(false);
    if (live && game.terrain) {
      const t = game.terrain;
      ensure("music"); ensure("packed"); ensure("siren");
      if (t.rain) ensure("rain");
      if (t.shows?.length) {
        ensure("cheer"); ensure("arrival");
        if (t.places.some(p => p.pitch)) ensure("whistle");
        if (t.places.some(p => p.kind === "stage" && !p.pitch)) {
          ensure("canopy");
          if (t.shows.length > 1) ensure("headliner");
          if (venue !== "hall" && !t.winter && !["protest", "stadsloop", "dorpsfeest"].includes(t.id)) ensure("linecheck");
        }
      }
    }
    warn(danger, now, wet);
    const fade = (name, share, slow) => {
      if (share > 0.001) ensure(name);
      set(layers[name].gain, LOOPS[name] * share, slow);
    };
    fade("park", building && !urban ? 1 : 0, 2);
    const indoor = venue === "hall", stadium = venue === "stadium", winter = venue === "winter";
    const local = live && game.ev && game.terrain && typeof view3d !== "undefined" && view3d.api?.cam;
    const { room, song, match = stadium, concert } = local ? listen(close, indoor, stadium, stage) : { room: 1, song: "canopy" };
    set(hall, indoor ? room : 0, 0.25);
    set(stands, stadium ? room : 0, 0.25);
    set(stageReturn, stage ? 0.94 + 0.72 * (1 - stage) : 0, 0.42);
    if (!local) {
      if (crowdPan.pan) set(crowdPan.pan, 0, 0.28);
      if (stagePan.pan) set(stagePan.pan, 0, 0.31);
    }
    const identity = silent ? 0 : level * (1 - 0.5 * pressure) * (1 - 0.76 * danger);
    fade("terrace", match ? identity * (0.28 + 0.72 * room) : 0, 0.55);
    fade("atrium", indoor ? identity * (0.12 + 0.88 * room) : 0, 0.5);
    fade("market", winter ? identity * (0.48 + 0.52 * close) : 0, 0.57);
    const birds = indoor || winter || stadium || (live && game.terrain?.ground === "city") ? 0 : wet ? 0.12 : building && !urban ? 0.35 : live ? 0.43 : 1;
    // A zoom change shouldn't cut straight from a full venue to birdsong.
    // Between sets, keep the field behind the people still in front of the stage.
    const cover = stage ? 0.91 * stage ** 0.27 : concert ? 0.65 : 0;
    const field = level * birds * (1 - cover) * (1 - 0.78 * pressure);
    const emerging = LOOPS.evening * field > layers.evening.gain.value;
    fade("evening", field, concert && emerging ? 2.4 : 0.55);
    const crowd = level * (0.36 + 0.64 * close) * Math.sqrt(people / (people + 100));
    // Loop the short field take only as a fallback. Otherwise its conversation
    // would repeat several times during a single song.
    // In front of a stage, hear people around you as well as the PA ahead.
    const chatter = crowd * (winter ? 0.8 : 1) * (1 - 0.35 * pressure) * (1 + 0.32 * stage);
    if (chatter > 0.001) ensure("audience");
    set(layers.crowd.gain, LOOPS.crowd * (buffers.audience ? 0 : chatter), silent ? 0.04 : 0.7);
    // Bring a few individuals out of the crowd only within earshot of a live stage.
    // Yield to warnings even if the bottleneck is on the other side of the site.
    const closeDetail = local && !silent && !danger && !wet && !siren && !match && !indoor && !winter
      ? Math.max(0, Math.min(1, (close - 0.44) * 2, (stage - 0.35) * 2, 1 - 2.6 * pressure)) : 0;
    if (closeDetail > 0.025) ensure("crowd");
    const detail = buffers.audience && buffers.crowd ? closeDetail : 0;
    overhear(0.78 * LOOPS.crowd * chatter * detail, now);
    fade("audience", buffers.audience ? chatter * (1 - 0.13 * detail) : 0, silent ? 0.04 : 0.7);
    fade("packed", level * pressure + crowd * (winter ? 0.36 : stadium ? 0.22 : 0), silent ? 0.035 : pressure ? 0.32 : 0.55);
    set(voices.frequency, (winter ? 600 : 950) + (3100 - (indoor ? 1270 * room : 0)) * close + 1100 * pressure, 0.4);
    fade("rain", wet ? level * (1 - 0.55 * danger) : 0, silent ? 0.05 : 3);
    perform(stage ? song : null, now);
    const pa = 0.76 * level * stage ** 0.79 * (1 - pressure * 0.55) * (1 - 0.65 * danger);
    const away = stage && pa < band.gain.value && !danger && !pressure;
    set(band.gain, pa, silent ? 0.05 : away ? 0.8 : 0.42);
    set(music.frequency, 300 + 3050 * stage ** 1.65, 0.67);
    // an ambulance that sets off: a short siren far away, not more than once in half a minute
    if (siren && !help && now > sirenAt) { once("siren", level); sirenAt = now + 30; }
    help = siren;
  }

  // Single sounds. The audience cheers at most once in a few seconds, so a fast evening is no string of cheers.
  function play(name) {
    if (name === "cheer") {
      if (!ac || seeking || ac.currentTime < cheerAt) return;
      const ev = typeof game !== "undefined" && game.ev;
      if (ev?.medics?.length || (ev?.hot && dangerAt(ev) >= 0.4)) return;
      if (matchChanged()) {
        cheerAt = ac.currentTime + 6;
        if (ac.currentTime >= whistleAt) { once("whistle"); whistleAt = ac.currentTime + 12; }
        once("cheer", 0.68);
        return;
      }
      // hear() still holds the previous bill while it announces an act change.
      // A short welcome leaves the longer, whistling ovation for the end of the set.
      const opening = typeof game !== "undefined" && game.heard === "";
      // On Fast the next act may start just as the first applause dies down.
      // Let that ovation welcome both acts instead of attacking again.
      if (opening && ac.currentTime < (encore.get(ev) || 0)) return;
      cheerAt = ac.currentTime + 6;
      if (opening && buffers.arrival) return once("arrival");
      if (ev && !opening && buffers.cheer) encore.set(ev, ac.currentTime + buffers.cheer.duration + 6);
    }
    once(name);
  }

  function setMuted(mute) {
    store.set("cc2-mute", mute);
    if (!mute && !ac) unlock();
    if (ac) set(out.gain, master(), 0.05);
  }

  function setVolume(v) {
    store.set("cc2-volume", v);
    if (ac) set(out.gain, master(), 0.05);
  }

  return { unlock, scene, play, muted, setMuted, volume, setVolume };
})();
