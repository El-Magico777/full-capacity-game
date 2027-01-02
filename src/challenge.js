"use strict";

// A challenge in a link: a design on a campaign site and how many people it holds: the biggest crowd that passes.
// There is no server, so the link holds all of it: "<packed data>.<version>". The version stands at the end, so a link
// that was cut off has none and says so. What the player sees of it is in ui-challenge.js; tools/challenge-check.cjs
// tests this file in Node.
const CHALLENGE_VERSION = 1, CHALLENGE_NAME = 20;
// Characters of a code, and of the text in it. The largest reference design takes under 2,000 and 7,000.
const CHALLENGE_LONGEST = 16000, CHALLENGE_TEXT = 100000;

// A week starts on Monday at 00:00 UTC. Keep the date, not the position in the rotation, in links and saves.
const FIRST_MONDAY = Date.UTC(2026, 11, 21), WEEK_MS = 7 * 86400000;
function weekOf(time = Date.now()) {
  const monday = new Date(FIRST_MONDAY + Math.floor((time - FIRST_MONDAY) / WEEK_MS) * WEEK_MS);
  return monday.getUTCFullYear() >= 1 && monday.getUTCFullYear() <= 9999 ? monday.toISOString().slice(0, 10) : "2026-12-21";
}
function weeklyPuzzle(week) {
  const time = Date.parse(week + "T00:00:00Z");
  if (!Number.isFinite(time) || weekOf(time) !== week) return null;
  const index = (time - FIRST_MONDAY) / WEEK_MS, count = WEEKS.length;
  return { ...WEEKS[(index % count + count) % count], week, key: "week-" + week };
}

// Work on a copy. At 100% it has the fixed crowd for this puzzle. Campaign lessons and hints give away another puzzle.
function weeklyTerrain(t, puzzle) {
  const { rates, budget, goal, shares } = puzzle;
  // The puzzles keep the crowds they were made for, without what only the campaign asks for (`campaign` in terrains.js).
  const flows = t.flows.filter(f => !f.campaign);
  const dropped = t.flows.filter(f => f.campaign).map(f => f.to.slice(1));
  return { ...t, week: puzzle.week, budget, hints: [], hardHints: [], lesson: null, easyStart: null,
    toolset: { available: TOOLSETS[TERRAINS.indexOf(t)].available.filter(k => !dropped.includes(k)), added: [] },
    given: baseGiven(t),
    flows: flows.map((f, i) => ({ ...f, rate: rates[i] })),
    goal: t.train ? null : goal, train: t.train && { ...t.train, minimum: goal },
    parts: t.parts.map((p, i) => ({ ...p, share: shares?.[i] })) };
}

// A name to show as text: one line of at most 20 characters, without marks that turn the text around it.
const challengeName = text => [...String(text).replace(/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim()].slice(0, CHALLENGE_NAME).join("").trim();

// A design as rows without field names. Coordinates stay exact: a design moved by a centimetre holds another number.
// The ids stay too, as the order in which things were built counts in the evening.
function packDesign(json) {
  const d = JSON.parse(json), row = (...fields) => { while (fields.length && !fields.at(-1)) fields.pop(); return fields; };
  return [
    d.next,
    d.nodes.map(n => row(n.id, n.x, n.y, n.access, n.plaza, n.dose && [n.dose.rate, ...n.dose.dir])),
    d.edges.map(e => row(e.id, e.a, e.b, e.kind, e.oneway ? e.oneway === e.a ? 1 : 2 : 0, (e.divided ? 1 : 0) + (e.sign ? 2 : 0), e.shift, e.curve, e.given)),
    d.toilets.map(t => row(t.id, t.x, t.y, t.kind, (t.flip ? 1 : 0) + (t.given ? 2 : 0), t.turn)),
    d.pens.map(q => row(q.id, q.place, q.x, q.y, q.ux, q.uy, q.len, q.rows, q.side, q.given ? 1 : 0)),
    d.posts.map(p => [p.x, p.y]), Object.entries(d.extra), Object.entries(d.spots || {}).map(([id, s]) => [id, s.x, s.y, s.turn]),
  ];
}

// The design again, as saveNetwork writes it. It comes from a stranger: every field must be what the game itself would
// have written, or this throws. Whether it still fits the site is up to loadNetwork.
function unpackDesign([next, nodes, edges, toilets, pens, posts, extra, spots], terrain) {
  const must = (ok, value) => { if (!ok) throw new Error("bad design"); return value; };
  const list = (v, most) => must(Array.isArray(v) && v.length <= most, v);
  const num = (v, lo, hi) => must(typeof v === "number" && v >= lo && v <= hi, v), whole = (v, lo, hi) => must(Number.isInteger(v), num(v, lo, hi));
  const id = v => must(typeof v === "string" && /^[a-z][a-z0-9-]{0,29}$/i.test(v), v), pick = (v, table) => must(typeof v === "string" && Object.hasOwn(table, v), v);
  const maybe = (v, read) => v ? read(v) : undefined;
  const x = v => num(v, -50, (terrain.w || 160) + 50), y = v => num(v, -50, (terrain.h || 90) + 50), unit = v => num(v, -1.001, 1.001);
  const pairs = (rows, most, read) => Object.fromEntries(list(rows, most).map(([key, ...rest]) => [id(key), read(rest)]));
  return JSON.stringify({
    nodes: list(nodes, 1500).map(([n, nx, ny, access, plaza, dose]) => ({ id: id(n), x: x(nx), y: y(ny), access: maybe(access, id), plaza: maybe(plaza, v => pick(v, PLAZAS)),
      dose: maybe(dose, ([rate, dx, dy]) => ({ rate: must(DOSES.includes(rate), rate), dir: [unit(dx), unit(dy)] })) })),
    edges: list(edges, 2500).map(([e, a, b, kind, way, marks = 0, shift, curve, given]) => ({ id: id(e), a: id(a), b: id(b), kind: pick(kind, KINDS), oneway: [null, a, b][whole(way || 0, 0, 2)],
      divided: !!(whole(marks, 0, 3) & 1), sign: !!(marks & 2), shift: maybe(shift, v => num(v, -4.5, 4.5)), curve: maybe(curve, id), given: maybe(given, v => pick(v, KINDS)) })),
    next: whole(next, 1, 1e9),
    toilets: list(toilets, 200).map(([t, tx, ty, kind, marks = 0, turn]) => ({ id: id(t), x: x(tx), y: y(ty), flip: !!(whole(marks, 0, 3) & 1), kind: maybe(kind, v => pick(v, { stall: 1, shelter: 1, screen: 1 })),
      turn: maybe(turn, v => whole(v, 0, 3)), given: marks & 2 ? true : undefined })),
    extra: pairs(extra, 200, ([n]) => whole(n, 0, MAX_EXTRA)),
    pens: list(pens, 200).map(([q, place, px, py, ux, uy, len, rows, side, given]) => ({ id: id(q), place: id(place), x: x(px), y: y(py), ux: unit(ux), uy: unit(uy), len: num(len, PEN_LEN[0] - 0.01, PEN_LEN[1] + 0.01), rows: whole(rows, 1, PEN_ROWS),
      side: must(Math.abs(side) === 1, side), given: given ? true : undefined })),
    posts: list(posts, 200).map(([px, py]) => ({ x: x(px), y: y(py) })),
    spots: pairs(spots, 20, ([sx, sy, turn]) => ({ x: x(sx), y: y(sy), turn: whole(turn, 0, 3) })),
  });
}

// A design from a stranger holds nothing that a player could not have built there: only what the event itself left is free
// (given), and only tools of the site are used, those that come with a limit test included (toolset in ui-core.js).
function couldBuild(terrain, net) {
  const near = 0.05, start = newNetwork(placedTerrain(terrain, net.spots)), tools = new Set((terrain.toolset || TOOLSETS[TERRAINS.indexOf(terrain)]).available);
  if (foodCourts(terrain).length) tools.add("stall").add("zigzag");
  if (liveStages(terrain).length) tools.add("screen");
  const onGiven = (x, y, kind) => [...start.edges.values()].some(e => { const [a, b] = edgeEnds(start, e); return e.given === kind && projectOnSegment(x, y, a.x, a.y, b.x, b.y).d < near; });
  const edges = [...net.edges.values()], plazas = { small: "smallplaza", medium: "plaza", large: "largeplaza" };
  return edges.every(e => {
    const [a, b] = edgeEnds(net, e);
    return (e.given ? [0, .25, .5, .75, 1].every(k => onGiven(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, e.given)) : tools.has(e.kind)) && (e.kind === e.given || tools.has(e.kind))
      && (!e.oneway || tools.has("oneway")) && (!e.divided || tools.has("divider")) && (!e.sign || tools.has("sign"));
  }) && [...net.nodes.values()].every(n => (!n.plaza || tools.has(plazas[n.plaza])) && (!n.dose || tools.has("dose")))
    && net.toilets.every(t => t.given ? start.toilets.some(g => g.id === t.id && g.kind === t.kind && dist(g.x, g.y, t.x, t.y) < near) : tools.has(t.kind || "toilet"))
    && net.pens.every(q => q.given ? start.pens.some(g => g.id === q.id && g.rows === q.rows && Math.abs(g.len - q.len) < near) : tools.has("zigzag"))
    && Object.entries(net.extra).every(([id, n]) => n <= (start.extra[id] || 0) || tools.has("counter")) && (!net.posts.length || tools.has("ehbo"));
}

// c: { site (its id), people, scale (that crowd against the planned one), net (as saveNetwork writes it), name? }. The cost is not in it: that follows from the design.
const challengeCode = async c => (c.week ? c.week + "/" : "") + await packText(JSON.stringify([c.site, c.people, c.scale, challengeName(c.name || ""), ...packDesign(c.net)]), "deflate") + "." + CHALLENGE_VERSION;

// The challenge in a code, with the cost of its design, or { problem } with a sentence for the player.
async function readChallenge(code) {
  const broken = { problem: L("This challenge link is incomplete or damaged. Ask for it again.") };
  // A date alone opens the puzzle. An optional challenge code after it carries a friend's design.
  const [, week, designCode] = /^(\d{4}-\d\d-\d\d)(?:\/(.+))?$/.exec(code) || [];
  const puzzle = week && weeklyPuzzle(week);
  if (week) {
    if (!puzzle || !TERRAINS.some(t => t.id === puzzle.site)) return broken;
    if (!designCode) return puzzle;
    code = designCode;
  }
  const [, packed, version] = /^([\w-]+)\.(\d+)$/.exec(code) || [];
  if (!packed || code.length > CHALLENGE_LONGEST) return broken;
  if (+version > CHALLENGE_VERSION) return { problem: L("This challenge needs a newer version of the game. Reload the page and open the link again.") };
  let data;
  try { data = JSON.parse(await unpackText(packed, "deflate", CHALLENGE_TEXT)); } catch { return broken; }
  if (!Array.isArray(data)) return broken;
  const [site, people, scale, name, ...design] = data, campaign = TERRAINS.find(t => t.id === site);
  if (typeof site !== "string") return broken;
  if (!campaign) return { problem: L("This challenge is on a site that is not in the game.") };
  if (puzzle && site !== puzzle.site) return broken;
  const terrain = puzzle ? weeklyTerrain(campaign, puzzle) : campaign;
  if (!Number.isInteger(people) || people < 1 || typeof scale !== "number" || typeof name !== "string") return broken;
  // the crowds a limit test can end on (ui-limit.js); the biggest one differs per site
  const most = crowdSizes(terrain).at(-1), scales = [1, ...stepsBetween(1, most), most], changed = L("The site may have changed since.");
  if (puzzle) {
    if (scale !== 1 || people !== crowdPeople(terrain, 1)) return broken;
  } else if (!scales.includes(scale) || people > crowdPeople(terrain, most)) return { problem: L("The number in this challenge is not possible on this site.") + " " + changed };
  let json;
  try { json = unpackDesign(design, terrain); } catch { return broken; }
  const oldW = W, oldH = H, net = loadNetwork(terrain, json), fits = net && couldBuild(terrain, net);
  W = oldW; H = oldH;   // another site may be open
  if (!fits) return { problem: L("The design in this challenge does not fit this site.") + " " + changed };
  const raw = networkCost(net), cost = Math.round(raw);
  if (puzzle && raw > puzzle.budget) return { problem: L("The design costs more than this week's budget.") + " " + changed };
  if (!puzzle && cost > limitBudget(terrain)) return { problem: L("The design in this challenge costs more than the Gold budget of this site.") + " " + changed };
  return { ...puzzle, site, people, scale, cost, name: challengeName(name), net: json };
}
