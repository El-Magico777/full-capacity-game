"use strict";

// "How many can it hold?": the same design with a bigger and bigger crowd, until the player would no longer pass.

const LIMIT_STEP = 5;   // percent of the planned crowd
// Evenings worked out at the same time. The page draws and the player's other programs go on, so most cores stay free.
const LIMIT_WORKERS = Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 4) / 2) - 1));
const LIMIT_LONG = 4000;   // from this many walks on, the test takes long enough to say so
const LIMIT_MOST = 10000;   // and from this many on it takes ten minutes, which nobody waits for: such a site has no test

// The site with that crowd. scaledTerrain leaves a custom site as it is.
const crowdTerrain = (t, scale) => t.custom ? { ...t, flows: t.flows.map(f => ({ ...f, rate: f.rate * scale })) } : scaledTerrain(t, scale);
const crowdPeople = (t, scale) => Math.round(plannedSimVisitors(t, scale) * (t.heads || 2));
const crowdSizes = t => CROWD_STEPS.filter(s => crowdFits(t, s));
function stepsBetween(low, high) {
  const steps = [];
  for (let p = Math.round(low * 100) + LIMIT_STEP; p < Math.round(high * 100); p += LIMIT_STEP) steps.push(p / 100);
  return steps;
}
// What a design may cost to set the record: the Gold budget of the planned crowd, which the bar shows while building.
const limitBudget = t => t.custom ? t.budget : medalBudget(t, "gold", 1);

// How many people a design holds: the biggest crowd the player passes with, the goal of that crowd included (breakOf in
// evening-worker.js).
// One fixed way for everybody, so the same design always gets the same number: first the sizes of the crowd buttons,
// upwards from 100% to the first that breaks, then steps of 5% upwards between the last that held and that one, again to
// the first that breaks. A bigger crowd now and then gets by where a smaller one did not, so halving the distance would
// give other answers. Evenings run side by side from small to big, and what lies above a break is dropped, so the answer
// does not depend on which one is ready first.
//   terrain  a campaign or custom site at 100%      netJson  what saveNetwork gives
//   from, to the first and the last crowd tried, 1 is 100%    signal   an AbortSignal: stops the test, which then rejects with its reason
//   onStep   called with { scale, people, running: [{ scale, t }], broke } on every bit of news: the crowd that holds so
//            far (0 before the first), the evenings being worked out with their clock in seconds, the lowest break so far or null
// Gives { people, scale, cost, within, topped, broke }. scale and people are 0 when even the first crowd breaks. within: the
// design is cheap enough for the record (limitBudget). topped: even the biggest crowd this site gets holds.
// broke: { scale, why, t, x, y } where and when it goes wrong first; breakOf tells what else is in it.
async function runLimit(terrain, netJson, { from = 1, to = Infinity, onStep, signal } = {}) {
  signal?.throwIfAborted();
  const oldW = W, oldH = H, net = loadNetwork(terrain, netJson);
  W = oldW; H = oldH;
  if (!net) throw new Error("This design does not fit the site.");
  const site = placedTerrain(terrain, net.spots), cost = designCost(net), people = s => s && crowdPeople(site, s);
  let held = 0, broke = null;

  const climb = async scales => {
    const jobs = new Map(), safe = new Set();   // jobs: worker -> { i, t }
    let next = 0, last = scales.length, done = 0;   // last: the first that breaks; done: how many hold without a gap
    const tell = () => onStep?.({ scale: held, people: people(held), broke, running: [...jobs.values()].map(({ i, t }) => ({ scale: scales[i], t })) });
    const drop = worker => { worker.terminate(); jobs.delete(worker); };
    try {
      await new Promise((ready, fail) => {
        signal?.addEventListener("abort", () => fail(signal.reason), { once: true });
        const give = worker => {
          if (next >= last) { drop(worker); return; }
          const i = next++, t = crowdTerrain(site, scales[i]);
          jobs.set(worker, { i, t: 0 });
          worker.postMessage({ action: "test", terrain: t, net, heads: t.heads || 2, labels: t.flows.map((f, k) => k) });
        };
        const news = (worker, data) => {
          const job = jobs.get(worker);
          if (!job) return;
          if (data.error) { fail(new Error(data.error)); return; }
          job.t = data.t;
          if (data.broke) {
            last = job.i;
            broke = { scale: scales[last], ...data.broke };
            for (const [other, { i }] of jobs) if (i >= last) drop(other);
          } else if (data.over) {
            safe.add(job.i);
            while (safe.has(done)) held = scales[done++];
            give(worker);
          }
          tell();
          if (!jobs.size) ready();
        };
        for (let k = 0; k < Math.min(LIMIT_WORKERS, scales.length); k++) {
          const worker = new Worker("src/evening-worker.js");
          worker.onmessage = ({ data }) => news(worker, data);
          worker.onerror = e => fail(new Error(e.message));
          give(worker);
        }
        tell();
      });
    } finally { for (const worker of jobs.keys()) worker.terminate(); }
  };
  await climb([from, ...crowdSizes(site).filter(s => s > from && s <= to)]);
  const between = broke && held ? stepsBetween(held, broke.scale) : [];
  if (between.length) await climb(between);
  return { people: people(held), scale: held, cost, within: cost <= limitBudget(terrain), topped: !broke, broke };
}

// Whether the design holds this one crowd.
const holdsAt = async (terrain, netJson, scale, { signal } = {}) => !(await runLimit(terrain, netJson, { from: scale, to: scale, signal })).broke;

// The best answer per site: { people, scale, cost, net, at }. Only a design within the Gold budget sets it, because
// otherwise whoever spends most holds most.
const bestLimit = id => record(id).holds || null;
// The records name one crowd: what a test found, or the crowd of a won evening when that is bigger.
const testedMost = r => !!r.holds && r.holds.scale >= (r.crowd || 1);
function keepLimit(terrain, netJson, { people, scale, cost, within }) {
  const best = bestLimit(terrain.id);
  if (terrain.custom || !within || !scale || (best && (best.scale > scale || (best.scale === scale && best.cost <= cost)))) return false;
  store.set(`cc2-rec-${terrain.id}`, { ...record(terrain.id), holds: { people, scale, cost, net: netJson, at: Date.now() } });
  return true;
}

// ---------- on the ticket of a won evening ----------
// "Same paths. More people.": three crowds side by side with the price per visitor and the medal each of them gives. One
// button runs the test and fills them in, and then plays the crowd that gives a better medal.
// limitRun: the test of the design on the ticket. The evening the ticket is about (event) and its mark, the design (net), how
// to stop the test (stop), its last news (step), the crowds that broke by scale (breaks), its result, and the break that the
// player looks at (broke).
// more: what the ticket is about. best is the rank of the best medal of the site, won holds the crowds these paths won with.
let limitRun = null, more = null;
const AIM_MOST = 2;   // no box shows a crowd that is more than twice the planned one, unless the test found that it holds
const hasTest = t => plannedSimLegs(t) < LIMIT_MOST;
const stopReason = { unsafe: L("People faint"), points: L("Too slow"), train: L("Miss the train"), field: L("Stage is full"), stuck: L("Stuck inside"), act: L("Miss the act") };

const medalWith = scale => medalFor(more.base, more.spent, scale);
const betterWith = scale => medalRank(medalWith(scale).id) > more.best;
// The crowd to play for a better medal, of those that hold: the best medal, with the fewest people that give it.
const bestOffer = held => [...crowdSizes(more.base).filter(s => s <= held), held].filter(s => s && betterWith(s))
  .sort((a, b) => medalRank(medalWith(b).id) - medalRank(medalWith(a).id) || a - b)[0];
// The first bigger crowd that would give a better medal, whether it holds or not.
const firstAim = () => crowdSizes(more.base).find(s => s > more.scale && s <= AIM_MOST && betterWith(s));

function showMore(base, passed) {
  const on = passed && !base.custom && !challenge;
  $("rmore").hidden = !on;
  if (!on) { more = null; ticketButtons([]); return; }
  const net = saveNetwork(game.net), scale = game.crowdScale;
  more = { base, scale, spent: designCost(), best: medalRank(record(base.id).medal),
    won: new Set([scale, ...boardOf(base.id).filter(b => b.medal && b.net === net).map(b => b.scale || 1)]) };
  $("rcrowds").dataset.sizes = "";
  // the same paths keep the answer of their test
  limitRun = limitRun?.result && limitRun.site === base.id && limitRun.net === net ? { ...limitRun, event: game.ev, mark: game.failMark } : null;
  paintMore();
}

// The boxes: this crowd, 125% and 150%. A crowd that gives a better medal takes the place of one that tells less.
function moreSizes() {
  const { scale } = more, result = limitRun?.result, held = result?.scale || 0, aim = (result && bestOffer(held)) ?? firstAim();
  const list = [...new Set([scale < 1.25 ? scale : 1, scale >= 1.25 && scale < 1.5 ? scale : 1.25, Math.max(scale, 1.5), aim ?? scale])].sort((a, b) => a - b);
  if (list.length > 3) {
    const idle = result ? list.findLastIndex(s => s > aim && s > held && !limitRun.breaks.has(s)) : -1;
    list.splice(idle > 0 ? idle : list.findIndex(s => s !== scale && s !== aim), 1);
  }
  return list;
}
// How a crowd stands: [class, words, how far its evening got from 0 to 1].
function crowdState(scale) {
  const run = limitRun, broke = run?.breaks.get(scale), held = run?.result?.scale ?? run?.step.scale ?? 0;
  if (more.won.has(scale)) return ["won", L("✓ Won"), 1];
  if (broke) return ["no", stopReason[broke.why], broke.why === "points" ? broke.score / broke.goal : broke.t / run.event.t];
  if (scale <= held) return ["holds", L("✓ Holds"), 1];
  if (!run) return ["", "", 0];
  if (run.result) return ["", L("Not reached"), 0];
  const now = run.step.running.find(r => r.scale === scale);
  return ["", now ? L("Trying…") : "", now ? Math.min(1, now.t / run.event.t) : 0];
}
const FIGURES = [[35, 9], [7, 22], [52, 9], [20, 9], [44, 22], [12, 9], [29, 22]];   // column and row in assets/visitors.webp
function crowdBox(scale, k) {
  const { base, spent } = more, medal = medalWith(scale), n = 3 + 2 * k;
  const figures = FIGURES.slice(0, n).map(([col, row], i) => `<i style="--col:${col};--row:${row};--x:${i - (n - 1) / 2}"></i>`).join("");
  return `<div data-s="${scale}" title="${scaleText(scale)} ${L("crowd")}"><span class="who" aria-hidden="true">${figures}</span><b>${fmt(plannedVisitors(base, scale))} <small>${L("people")}</small></b>`
    + `<span>${L(`${fmtPerVisitor(costPerVisitor(spent, base, scale))} each`)}</span><em class="m-${medal.id}"><i class="mdot m-${medal.id}"></i>${medal.name}</em><u><u></u></u><small></small></div>`;
}
function paintMore() {
  const run = limitRun, { base, spent, scale, best } = more, sizes = moreSizes(), testing = run && !run.result;
  const held = run?.result?.scale ?? run?.step.scale ?? 0, offer = bestOffer(held), aim = offer ?? firstAim();
  if ($("rcrowds").dataset.sizes !== sizes.join() || !run) { $("rcrowds").dataset.sizes = sizes.join(); $("rcrowds").innerHTML = sizes.map(crowdBox).join(""); }
  [...$("rcrowds").children].forEach((box, k) => {
    const [state, words, part] = crowdState(sizes[k]);
    set(box, "className", state);
    set(box.lastElementChild, "textContent", words);
    box.style.setProperty("--p", part.toFixed(2));
  });
  // the question, how far the test is, or its answer
  $("rholds").hidden = !hasTest(base);
  if (!run) $("rholdsv").textContent = L("How many people can your paths hold?");
  else if (testing) {
    const now = run.step.running.map(r => r.scale);
    if (now.length) $("rholdsv").textContent = L(`Now trying ${fmt(crowdPeople(base, Math.min(...now)))} people.`) + (plannedSimLegs(base) >= LIMIT_LONG ? L(" This can take a few minutes.") : "");
  } else $("rholdsv").innerHTML = L(`Your paths hold ${run.result.topped ? "at least " : ""}<b>${fmt(run.result.people)} people</b>`);
  $("rdetails").hidden = !run?.result;
  // the other way to a better medal: the same crowd for less money
  const dearer = MEDALS[medalRank(medalWith(scale).id) + 1], over = dearer && dearer.minScale <= scale && medalRank(dearer.id) > best ? spent - medalBudget(base, dearer.id, scale) : 0;
  $("rspend").hidden = !(over > 0);
  if (over > 0) $("rspend").innerHTML = `<span>${(run?.result ? offer : aim) ? L(`Or spend <b>€\u00a0${fmt(over)}</b> less`) : L(`Spend <b>€\u00a0${fmt(over)}</b> less`)}</span><b><i class="mdot m-${dearer.id}"></i>${dearer.name}</b>`;

  const top = offer && (run.result || medalWith(offer).id === "full"), why = run?.result && brokenBox();
  $("rmain").textContent = top ? L(`Play for ${medalWith(offer).name}`) : testing ? L("Letting people in…") : hasTest(base) ? L("Let more people in") : L(`Try for ${medalWith(aim ?? scale).name}`);
  $("rmain").disabled = !!testing && !top;
  $("rmain").onclick = top || !hasTest(base) ? () => { setCrowdScale(top ? offer : aim); startEvening(); } : testOnTicket;
  ticketButtons(testing ? ["rmain", "rstop"]
    : run ? offer ? ["rmain", why ? "rsee" : "again", "next"] : why && aim ? ["rsee", "again", "next"] : ["next", why ? "rsee" : "", "again"]
    : aim ? ["rmain", "again", "next"] : ["next", hasTest(base) ? "rmain" : "", "again"]);
}
// The smallest crowd on the ticket that broke: "See why" shows that one.
const brokenBox = () => moreSizes().map(s => !more.won.has(s) && limitRun.breaks.get(s)).find(Boolean);
// The buttons of a won evening in order, the first one filled. Without a list the ticket is of another sort and has its own.
function ticketButtons(ids) {
  const list = ids.filter(Boolean), acts = $("next").parentElement;
  for (const id of ["rmain", "rsee", "rstop"]) $(id).hidden = !list.includes(id);
  $("again").hidden = list.length > 0 && !list.includes("again");
  if (list.length) $("next").hidden = !list.includes("next");
  if ([...acts.children].slice(0, list.length).some((b, i) => b.id !== list[i])) acts.prepend(...list.map($));
}

async function testOnTicket() {
  const run = newLimitRun();
  paintMore();
  $("rstop").focus();
  const done = await findLimit(run, step => {
    if (step.scale > run.step.scale) sound.play("tick");
    run.step = step;
    paintMore();
  });
  if (!done) { if (limitRun === run) stopOnTicket(); return; }
  sound.play(bestOffer(run.result.scale) ? "win" : "tick");
  paintMore();
  renderRecords(more.base, record(more.base.id), run.kept ? ["limit"] : []);
  $("next").parentElement.firstElementChild.focus();
}
function stopOnTicket() { limitRun?.stop.abort(); limitRun = null; if (more) paintMore(); }

// ---------- the test itself, and its card ----------
function newLimitRun() {
  game.tested = true; toolsChanged();
  return limitRun = { site: game.terrain.id, event: game.ev, mark: game.failMark, net: saveNetwork(game.net), stop: new AbortController(), shown: 0,
    step: { scale: 0, running: [] }, breaks: new Map() };
}
// Runs the test and keeps what it found. False when it was stopped, or could not go on.
async function findLimit(run, onStep) {
  const t = game.terrain;
  try {
    run.result = await runLimit(t, run.net, { signal: run.stop.signal, onStep: step => { if (step.broke) run.breaks.set(step.broke.scale, step.broke); onStep(step); } });
  } catch (error) {
    if (run.stop.signal.aborted) return false;
    console.error(error);
    refuse(L("The test stopped. Reload the page and try again."), true);
    return false;
  }
  run.best = bestLimit(t.id);
  run.broke = run.result.broke;
  game.holds = run.result.scale;
  run.kept = keepLimit(t, run.net, run.result);
  return true;
}

// The card #limit has three faces (data-face): "test" while it runs, "number" with the answer, and "break" at the moment and
// the spot where it goes wrong. In a challenge the test runs on this card. In the campaign it runs on the ticket, and the
// card holds the details of the answer.
function limitFace(face, kicker, title, sub, text, note = "") {
  $("limit").dataset.face = face; $("limit").dataset.side = "";
  $("result").hidden = true; $("limit").hidden = false;
  $("lkick").textContent = kicker; $("ltitle").textContent = title; $("lsub").textContent = sub;
  $("ltext").textContent = text; $("lnote").textContent = note;
}
// Another screen takes over (setMode), or the player stops: a test that still runs ends.
function closeLimit() { limitRun?.stop.abort(); $("limit").hidden = true; }

async function testLimit() {
  const t = game.terrain, sizes = crowdSizes(t), most = sizes.at(-1), scales = [1, ...stepsBetween(1, most), most], top = scales.length - 1;
  const run = newLimitRun();
  limitFace("test", L("How many can it hold?"), "", "", "", L("The crowd grows until you would not pass. The goal grows with it.") + (plannedSimLegs(t) >= LIMIT_LONG ? L(" This is a big site, so it can take a few minutes.") : ""));
  $("lsteps").innerHTML = scales.map((s, i) => `<i>${i && i !== top && (s % 1 || top - i < 6) ? "" : `<small>${scaleText(s)}</small>`}</i>`).join("");
  $("lstop").focus();
  if (!await findLimit(run, step => showStep(run, scales, step))) { if (!run.stop.signal.aborted) leaveLimit(); return; }
  sound.play("win");
  showNumber();
  $("limitacts").querySelector("button").focus();
}

function showStep(run, scales, { scale, running, broke }) {
  const now = new Map(running.map(r => [r.scale, r.t]));
  [...$("lsteps").children].forEach((cell, i) => {
    const s = scales[i];
    set(cell, "className", broke?.scale === s ? "broke" : s <= scale ? "held" : "");
    cell.style.setProperty("--p", now.has(s) ? Math.min(1, now.get(s) / run.event.t).toFixed(2) : 0);
  });
  const held = scale || 1, tested = running.map(r => r.scale), from = Math.min(...tested), to = Math.max(...tested);
  if (run.held !== held) { if (run.held) sound.play("tick"); run.held = held; climbTo(run, crowdPeople(game.terrain, held)); }
  set($("lsub"), "textContent", L(`fine so far, at ${scaleText(held)} crowd`));
  if (tested.length) set($("ltext"), "textContent", (broke ? L(`It goes wrong at ${scaleText(broke.scale)}. Now checking `) : L("Now trying "))
    + (from === to ? scaleText(from) : L(`${scaleText(from)} to ${scaleText(to)}`)) + ".");
}
// The number runs up to the next crowd that holds.
function climbTo(run, people) {
  const from = run.shown || people, start = performance.now();
  run.shown = people; run.climb = start;
  (function step(now) {
    if (run.climb !== start || $("limit").dataset.face !== "test") return;
    const k = Math.min(1, Math.max(0, (now - start) / 700));
    $("ltitle").textContent = fmt(Math.round(from + (people - from) * (1 - (1 - k) ** 3)));
    if (k < 1) requestAnimationFrame(step);
  })(start);
}

// What goes wrong first, in one sentence, and what helps against it.
const breakPlace = broke => limitRun.event.places.get(broke.place);
function breakText(broke) {
  const time = clockText(broke.t / 60), name = breakPlace(broke)?.name;
  switch (broke.why) {
    case "field": return L(`At ${time} ${name} is full and people cannot get in.`);
    case "stuck": return name ? L(`When time runs out at ${time}, ${heads(broke.waiting)} people are still in line at ${name}.`) : L(`When time runs out at ${time}, ${heads(broke.n)} people are still on site.`);
    case "act": return broke.rain ? L(`Too many people from ${name} are still in the rain when it stops at ${time}.`) : L(`Too few people reach ${name} by ${time}.`);
    case "train": return L(`Too few people catch the ${time} train.`);
    case "points": return L(`Everyone is safe, but it is too slow: ${fmt(broke.score)} of the ${fmt(broke.goal)} points you need. ${flowName(game.terrain.flows[broke.route])} loses the most${name ? `, in line at ${name}` : ""}.`);
    default: return L(`At ${time} people faint ${whereText(broke.x, broke.y)}.`);
  }
}
function breakAdvice(broke) {
  const { why, cause } = broke, t = game.terrain, place = breakPlace(broke);
  if (broke.files) return quayAdvice(broke);
  // the busiest spot is on the way round the lake, but the points were lost at the gate
  if (t.id === "twee-podia" && why === "points" && t.flows[broke.route].from === "noord") return L("The path from North entrance could not carry everyone who came in.");
  if (cause) return causeText({ ...cause, edge: cause.edge && game.net.edges.get(cause.edge.id), shared: cause.shared?.map(k => flowName(t.flows[k])) }, broke.t);
  if (broke.rain) return L("Place more tents beside that field.");
  if (why === "field") return toolset().available.includes("screen") ? L("A big screen elsewhere takes part of that crowd.") : L("Only so many people fit in front of a stage.");
  if (place && (why === "stuck" || why === "points")) return queueAdvice(place, limitBudget(t) - limitRun.result.cost);
  if (why === "stuck" && t.tools?.includes("ferry") && game.ev.people.some(p => p.edge?.kind === "ferry" && dist(p.x, p.y, broke.x, broke.y) < 2))
    return L("The last group is still crossing the harbour. Give part of this crowd a second ferry.");
  return why === "stuck" ? L("Most of them are here. Give them a wider or a shorter way.") : L("Give them a wider or a shorter way there.");
}

function showNumber() {
  const { result: { people, scale, cost, within, topped, broke }, best, kept } = limitRun, t = game.terrain, gold = fmt(limitBudget(t));
  const mine = best ? L(` Your record is ${fmt(best.people)}.`) : "";
  const note = !within ? L(`Only a design within the Gold budget of €\u00a0${gold} sets a record. This one is €\u00a0${fmt(cost - limitBudget(t))} over.`) + mine
    : !best ? L(`This is your first record here, within the Gold budget of €\u00a0${gold}.`)
    : kept ? best.scale === scale ? L(`Your record had the same number. This design costs €\u00a0${fmt(best.cost - cost)} less.`) : L(`A new record, within the Gold budget of €\u00a0${gold}. It was ${fmt(best.people)}.`)
    : best.scale === scale ? L("This equals your record here.") : L(`Your record here is ${fmt(best.people)}.`);
  limitFace("number", topped ? L("Your site holds at least") : L("Your site holds"), L(`${fmt(people)} people`), L(`${scaleText(scale)} crowd · €\u00a0${fmt(cost)}`),
    topped ? L("You pass with every crowd this site gets.") : L(`With ${fmt(crowdPeople(t, broke.scale))} people you do not pass. `) + breakText(broke), note);
  // the ticket of the campaign has the steps in its boxes, and buttons of its own for the break and for building
  $("lsteps").hidden = $("lbuild").hidden = !!more;
  $("lsee").hidden = topped || !!more && !!brokenBox();
  $("lplay").hidden = !scale || scale === (limitRun.event.terrain.crowdScale || 1);
  $("lplay").textContent = L(`Play at ${scaleText(scale)}`);
  $("limitacts").prepend($(topped ? "lbuild" : "lsee"));
  window.showChallengeActs?.({ ...limitRun.result, net: limitRun.net });   // the challenge adds its button to the card
  if (more) $("limitacts").prepend(["lplay", "csend", "lback"].map($).find(b => !b.hidden));
}

const brokeMark = () => limitRun.broke && { ...limitRun.broke, others: [] };
// Play the evening that failed from shortly before that moment, at its spot. It runs as a lead-up (game.replay): it keeps
// no attempt, and a few seconds after it goes wrong it stops with the card.
const BREAK_BEFORE = 60, BREAK_AFTER = 8;
function watchBreak() {
  const { event, mark } = limitRun, broke = brokeMark();
  const cam = limitRun.cam ||= { cx: view.cx, cy: view.cy, zoom: view.zoom, yaw: view.yaw, tilt: view.tilt };
  game.replay = { event, mark, scale: broke.scale, broke, cam, spot: { ...broke, t: broke.t + BREAK_AFTER } };
  startEvening();
  lookAtBreak(broke, 12);
  seekTo(broke.t - BREAK_BEFORE);
}
function lookAtBreak({ x, y }, close) {
  view.cx = x; view.cy = y;
  view.zoom = Math.max(view.zoom, close / view.S0);
  applyCamera();
}
function showBreak() {
  const { broke } = game.replay;
  game.failMark = broke;
  setMode("result");
  limitFace("break", L(`${scaleText(broke.scale)} crowd · ${clockText(broke.t / 60)}`), broke.why === "points" ? L("Too slow here") : L("It breaks here"), L(`with ${fmt(crowdPeople(game.terrain, broke.scale))} people`), breakText(broke) + " " + breakAdvice(broke));
  view3d.api.aim(broke.x, broke.y, 55);
  placeTicket(broke, $("limit"));
  $("lfix").focus();
}
// From the evening that failed back to the one the player passed, with its mark.
function restorePassed() {
  const { event, mark } = limitRun;
  game.ev = event; game.failMark = mark;
}
function leaveLimit() {
  if ($("limit").dataset.face === "break") {
    restorePassed(); view3d.api.overview();
    if (!more) { showNumber(); return; }
  }
  closeLimit();
  $("result").hidden = false;
  $("next").parentElement.firstElementChild.focus();
}
function buildAtBreak() {
  const broke = brokeMark();
  restorePassed();
  stopEvening();
  if (broke) markBreak(broke);
}
function markBreak(broke) { game.failMark = broke; lookAtBreak(broke, 14); }

$("rstop").onclick = stopOnTicket;
$("rsee").onclick = () => { limitRun.broke = brokenBox(); watchBreak(); };
$("rdetails").onclick = () => { limitRun.broke = limitRun.result.broke; showNumber(); $("limitacts").querySelector("button:not([hidden])").focus(); };
$("lstop").onclick = $("lback").onclick = $("lnumber").onclick = leaveLimit;
$("lsee").onclick = $("lagain").onclick = watchBreak;
// The crowd of the answer, which may lie between those of the crowd buttons.
$("lplay").onclick = () => { setCrowdScale(limitRun.result.scale); startEvening(); };
$("lbuild").onclick = $("lfix").onclick = buildAtBreak;
