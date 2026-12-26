"use strict";

// Challenge a friend: a link that holds a design and how many people it holds (challenge.js), and playing one that a friend sent.
//
// A challenge is played apart from the player's own game. What the game keeps of its site (the design with its undo steps,
// the records, the medals and the limit) goes under the challenge's own keys, so their own design and progress there stay
// as they are, and a site they have not reached stays locked. The browser keeps the newest few challenges.
const CHALLENGES_KEPT = 5, GIVE_UP_AFTER = 3;   // failed evenings

// challenge (ui-core.js) is what readChallenge gives, with its key in this browser.

const challengeHash = code => { let h = 5381; for (const c of code) h = (h * 33 ^ c.charCodeAt(0)) >>> 0; return h.toString(36); };
const whose = c => c.name ? L(`${c.name}'s design`) : L("Your friend's design");
const whoSent = c => c.name || L("Your friend");
const euros = n => "€\u00a0" + fmt(n);
const weekDate = week => new Date(week + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const weekLabel = week => L(`Week of ${weekDate(week)}`);
// Only a design within the Gold budget beats another: with more people, or with as many for less money.
const beats = (a, b) => a.cost <= limitBudget(siteOf(b)) && (a.people > b.people || a.people === b.people && a.cost < b.cost);
const siteOf = c => TERRAINS.find(t => t.id === c.site);
// The design holds the biggest crowd that a limit test tries on its site, so it can only be beaten by a cheaper one.
const isFull = c => c.scale === crowdSizes(siteOf(c)).at(-1);
const holdsWords = c => L(`holds ${fmt(c.people)} people`) + (isFull(c) ? L(`, the most this site takes, for ${euros(c.cost)}.`) : L(` within the Gold budget of ${euros(limitBudget(siteOf(c)))}.`));
const askWords = c => isFull(c) ? L("Can you do it for less?") : L("Can you hold more?");

// Called whenever a site, the builder or the title screen opens: with the challenge that is played there, or null.
function setChallenge(c) {
  flushSteps();   // the steps not kept yet belong to the site and the challenge that are open now
  if (challenge && !c && location.hash.startsWith("#challenge=")) history.replaceState(null, "", location.pathname + location.search);
  challenge = c;
  store.aside = c && Object.fromEntries([`net-${c.site}`, `rec-${c.site}`, `brd-${c.site}`, "steps"].map(k => ["cc2-" + k, `cc2-challenge-${c.key}-${k.slice(0, 3)}`]));
  document.body.classList.toggle("challenge", !!c);
  document.body.classList.toggle("weekly", !!c?.week);
  $("crival").hidden = $("challengebox").hidden = true;
  $("hintb").hidden = !!c?.week;
  if (!c) return;
  const kept = [c.key, ...store.get("cc2-challenges", []).filter(k => k !== c.key)];
  for (const old of kept.splice(CHALLENGES_KEPT)) for (const k of Object.keys(localStorage)) if (k.startsWith(`cc2-challenge-${old}-`)) localStorage.removeItem(k);
  store.set("cc2-challenges", kept);
}

// A link with a challenge in it opens that challenge, also when pasted into a page that is already open.
function openChallengeLink() {
  const code = location.hash.startsWith("#challenge=") && location.hash.slice(11);
  if (code === false) return false;
  readChallenge(code).then(c => {
    if (location.hash !== "#challenge=" + code) return;
    if (c.problem) { if (!game.terrain) openTitle(); toast(c.problem, true, true); return; }
    $("sites").hidden = $("how").hidden = true;
    const t = siteOf(c);
    openTerrain(TERRAINS.indexOf(t), c.week ? weeklyTerrain(t, c) : t, c.week ? c : { ...c, key: challengeHash(code) });
  });
  return true;
}
// Read the date on click, even when the title has stayed open all weekend. An event in progress keeps its Monday.
$("tweek").onclick = () => {
  history.replaceState(null, "", "#challenge=" + weekOf());
  openChallengeLink();
};

// ---------- The first screen ----------
// The introduction of the site makes way for the challenge (called from setMode).
function showChallenge() {
  const c = challenge, t = game.terrain, own = store.aside && Object.keys(store.aside).some(k => k !== "cc2-steps" && localStorage.getItem(k));
  $("iaside").hidden = !c;
  $("begin").lastElementChild.textContent = c && store.get(netKey(), null) ? L("Keep building") : L("Start building", "Begin met bouwen");
  if (!c) return;
  if (c.week) {
    $("ilvl").textContent = L("Weekly puzzle");
    $("igoal").textContent = weekLabel(c.week);
    $("istory").textContent = L(c.story);
    $("iaside").textContent = L(`${fmt(crowdPeople(t, 1))} people · ${euros(t.budget)} budget`) + ". " + (t.train
      ? L(`Get ${heads(t.train.minimum)} people on the ${clockText(t.train.at)} train.`)
      : L(`Finish safely with at least ${fmt(t.goal)} points.`))
      + (c.net ? " " + (challengeNote("open") ? L(`You can now compare with ${whose(c)}.`) : L(`Play once to see ${whose(c)}.`)) : "");
    $("itoolname").textContent = L("How to play");
    $("itooltext").textContent = L("Drag paths between the white dots. Check Routes to see who needs to go where. Your campaign stays as it is. A new puzzle starts every Monday at 00:00 UTC.");
    return;
  }
  $("ilvl").textContent = c.name ? L(`A challenge from ${c.name}`) : L("A challenge from a friend");
  $("igoal").textContent = t.name;
  $("ititle").textContent = askWords(c);
  $("istory").textContent = whose(c) + " " + holdsWords(c);
  $("iaside").textContent = L("Lay paths so that everyone gets in and out, and nobody faints. Once an evening goes well, find out how many people your design holds.")
    + " " + (isFull(c) ? L("You win when it holds as many people for less money.") : L("It only counts if it stays within the Gold budget."))
    + (own ? " " + L("Your own design and records on this site stay as they are.") : "");
}

// ---------- Sending one ----------
// The message with the link in it, ready to paste in a chat. result: { people, scale, cost, net } of a limit test on the
// open site; tested is the last one.
let message = null, sending = null, tested = null;
const SHARES = TOUCH && !!navigator.share;   // a phone has a window of its own to send something with
const DISCORD_MOST = 2000;
function sendChallenge(result) {
  sending = { ...result, site: game.terrain.id };
  $("ctitle").textContent = result.week ? L("Share result") : $("csend").textContent;
  $("cdesign").parentElement.hidden = !result.week;
  $("cdesign").checked = false;
  $("cname").value = store.get("cc2-name", "");
  $("challengebox").hidden = false;
  writeMessage();
  $("ccopy").focus();
}
function challengeWords(s) {
  if (s.week) return `Full Capacity · ${weekLabel(s.week)} · ${s.passed ? L("Passed") : L("Not passed")} · ${euros(s.cost)} · ${L(`${fmt(s.people)} people`)}`;
  const t = siteOf(s), beat = challenge && beats(s, challenge);
  return (!beat ? "" : s.people > challenge.people ? L(`I beat your ${fmt(challenge.people)}. `) : L(`I hold your ${fmt(challenge.people)} for less money. `))
    + `${L(`My design for ${t.name} in Full Capacity`)} ${holdsWords(s)} ${askWords(s)}`;
}
function writeMessage() {
  const s = sending, words = challengeWords(s), short = s.week && !$("cdesign").checked;
  $("cname").parentElement.hidden = !!short;
  $("cwords").textContent = words;
  $("ccopy").textContent = SHARES ? L("Share") : L("Copy message and link");
  const link = short ? Promise.resolve(s.week) : challengeCode({ ...s, name: $("cname").value });
  const mine = message = link.then(code => {
    // always the public address: the one of a copy on this computer works for nobody else
    const text = words + "\n" + document.querySelector('meta[property="og:url"]').content + "#challenge=" + code;
    if (message === mine) {
      $("clink").textContent = text.slice(words.length + 1);
      $("cnote").textContent = short ? L("This link opens the same puzzle, even next week.")
        : text.length > DISCORD_MOST ? L(`This message is too long for Discord, which takes ${fmt(DISCORD_MOST)} characters. WhatsApp and mail do take it.`)
        : L("Your friend sees your design only after an attempt of their own.");
    }
    return text;
  });
}
$("cdesign").onchange = writeMessage;
$("cname").oninput = () => { store.set("cc2-name", challengeName($("cname").value)); writeMessage(); };
$("ccopy").onclick = async () => {
  const text = await message;
  if (SHARES) { navigator.share({ text }).catch(() => {}); return; }   // closing that window is a refusal too
  try { await navigator.clipboard.writeText(text); $("ccopy").textContent = L("Copied"); }
  catch { getSelection().selectAllChildren($("cmessage")); $("ccopy").textContent = L("Press Ctrl+C"); }
};
function closeChallengeBox() { $("challengebox").hidden = true; $(sending.week ? "next" : "csend").focus(); }
$("csend").onclick = () => sendChallenge(tested);
$("cclose").onclick = closeChallengeBox;
// typing a name must not work the game under it
$("challengebox").onkeydown = e => { e.stopPropagation(); if (e.key === "Escape") closeChallengeBox(); };

// ---------- While building ----------
// The top bar says what to beat, and holds the cost against the Gold budget: only a design within it counts.
function showChallengeBar(spent) {
  const own = challengeNote("own");
  set($("crival"), "textContent", own ? L("My design") : whose(challenge));
  set($("crival"), "hidden", !challengeNote("open") || !own && !challenge.net);
  if (challenge.week) return;
  const budget = limitBudget(game.terrain), over = spent - budget, more = isFull(challenge) ? L(`then hold ${fmt(challenge.people)} people for less than ${euros(challenge.cost)}`) : L(`then hold more than ${fmt(challenge.people)} people`);
  set($("lvl"), "textContent", L("Challenge"));
  set($("goalv"), "innerHTML", `${goalText(activeTerrain())}, <b>${more}</b>`);
  set($("blabel"), "textContent", L("Gold budget"));
  set($("cap"), "textContent", over > 0 ? L(`${euros(over)} too much`) : L(`of ${euros(budget)}`));
  set($("budget"), "className", over > 0 ? "cell over" : "cell");
}

// The ticket of an evening: no next site, medals or records here, but the way to the limit test (called from showResult).
function showChallengeTicket(passed) {
  const c = challenge;
  if (c?.week) {
    const people = crowdPeople(game.terrain, 1), cost = designCost(), own = challengeNote("own");
    store.set(challengeKey("open"), true);
    $("rscore").textContent = `${weekDate(c.week)} · ${euros(cost)} · ${L(`${fmt(people)}\u00a0people`)}`;
    $("rterrain").textContent = c.week + " · " + game.terrain.name;
    if (passed) {
      $("rtitle").textContent = L("Puzzle solved!");
      $("rwhy").textContent = L(`You finished safely with ${euros(c.budget - cost)} left. A new puzzle starts on Monday at 00:00 UTC.`);
    }
    $("next").hidden = false;
    $("next").textContent = L("Share result");
    $("next").onclick = () => sendChallenge({ week: c.week, passed, people, scale: 1, cost, net: saveNetwork(game.net) });
    $("cgiveup").hidden = !own && !c.net;
    $("cgiveup").textContent = own ? L("Back to my design") : L(`See ${whose(c)}`);
    return;
  }
  // whoever cannot pass an evening at all still gets to see how the sender did it
  $("cgiveup").hidden = !c || !!challengeNote("open") || passed || record(c.site).tries.filter(x => !x.passed).length < GIVE_UP_AFTER;
  if (!c) return;
  $("cgiveup").textContent = L(`Give up and see ${whose(c)}`);
  $("next").hidden = !passed;
  if (!passed) return;
  const over = designCost() - limitBudget(game.terrain);
  $("rtitle").textContent = L("Passed!");
  $("rwhy").textContent = over > 0 ? L(`Your design works, but it costs ${euros(over)} more than the Gold budget. Trim it first, or it does not count.`)
    : L("Your design works. Now let the crowd grow:") + " " + (isFull(c) ? L(`does it hold ${fmt(c.people)} people too?`) : L(`does it hold more than ${fmt(c.people)} people?`));
  $("next").textContent = L("How many can it hold?");
  $("next").onclick = testLimit;
}

// ---------- After a limit test ----------
// What the browser keeps of the challenge itself: "open" once the player did a limit test or gave up, so the sender's design
// is no longer a secret; "own", the player's design while the sender's lies on the site; and "passes", whether the sender's
// design still holds its number in this version of the game.
const challengeKey = what => `cc2-challenge-${challenge.key}-${what}`, challengeNote = what => store.get(challengeKey(what), null);

// The card of the limit test shows its number (called from ui-limit.js): who holds more, and the way to send it.
// result: what runLimit gives, with the design (net).
function showChallengeActs(result) {
  const c = challenge, sender = c && whoSent(c), own = game.terrain.custom, over = own ? 0 : result.cost - limitBudget(game.terrain);
  tested = result;
  $("cresult").hidden = $("crival2").hidden = !c;
  $("csend").hidden = own || over > 0 || !result.people;
  $("csend").textContent = !c ? L("Challenge a friend") : c.name ? L(`Challenge ${c.name} back`) : L("Challenge them back");
  if (!c) return;
  store.set(challengeKey("open"), true);
  const more = result.people - c.people, saved = c.cost - result.cost;
  $("cresult").textContent = L(`You hold ${fmt(result.people)}, ${c.name || "your friend"} holds ${fmt(c.people)}`)
    + (over > 0 ? L(`. Yours costs ${euros(over)} too much to count.`)
      : ": " + (more ? more > 0 ? L(`you win by ${fmt(more)} people.`) : L(`${fmt(-more)} people short.`)
      : saved > 0 ? L(`you win, for ${euros(saved)} less.`) : saved ? L(`${sender} spent ${euros(-saved)} less.`) : L("a draw.")));
  $("lnote").textContent = "";
  $("crival2").textContent = challengeNote("own") ? L("Back to my design") : L(`See ${whose(c)}`);
  if (beats(result, c)) $("limitacts").prepend($("csend"));
  else $("csend").hidden = true;   // nothing to send back yet
  checkSender(c);
}
// The number in the link was true in the version of the game it was made in. Play that one evening again, out of sight,
// and say so when the design no longer holds it.
async function checkSender(c) {
  if (challengeNote("passes") === null) {
    const holds = c.people === crowdPeople(siteOf(c), c.scale) && await holdsAt(siteOf(c), c.net, c.scale).catch(() => null);
    if (challenge !== c || holds === null) return;
    store.set(challengeKey("passes"), holds);
  }
  if (!challengeNote("passes")) $("cresult").textContent += " " + L(`In this version of the game ${whose(c)} does not hold ${fmt(c.people)} people.`);
}

// Lay the sender's design on the site, or the player's own back. Either is a step to undo.
function swapDesigns() {
  const own = challengeNote("own");
  if (!store.set(challengeKey("own"), own ? null : saveNetwork(game.net))) {
    refuse(L("No room to save your design. Free some browser storage and try again."));
    return;
  }
  openDesign(own || challenge.net, own ? L("Your own design is back.") : L(`This is ${whose(challenge)}. Play it, change it, or choose My design to go back.`));
}
$("crival").onclick = $("crival2").onclick = swapDesigns;
$("cgiveup").onclick = () => { store.set(challengeKey("open"), true); swapDesigns(); };
