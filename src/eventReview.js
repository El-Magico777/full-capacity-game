"use strict";

function designLesson(ev) {
  const id = ev.terrain.id, net = ev.net, edges = [...net.edges.values()], nodes = [...net.nodes.values()];
  const ends = e => edgeEnds(net, e);
  const mid = e => { const [a, b] = ends(e); return [(a.x + b.x) / 2, (a.y + b.y) / 2]; };
  const spansX = (e, x) => { const [a, b] = ends(e); return Math.min(a.x, b.x) < x && Math.max(a.x, b.x) > x; };
  const exits = ev.access.get("podium")?.filter(n => ev.adj.get(n)?.length).length;
  if (id === "de-pont") {
    const used = edges.filter(e => ev.edgeUse.has(e.id));
    const boats = used.filter(e => e.kind === "ferry").length;
    if (boats > 1) return L(`The crowd split across ${boats} ferries. More people could board at once.`);
    if (boats && used.some(e => isBridge(e.kind) && edgeLength(net, e) < 60))
      return L("The short bridge saved a walk around the inlet. The boat saved the long walk across the harbour.");
    const peak = ev.routes.map(r => r.quayPeak).filter(Boolean).sort((a, b) => b.waiting - a.waiting)[0];
    if (peak) return L(`At the busiest landing ${heads(peak.waiting)} people lined up. Up to ${heads(peak.files * FERRY.rows)} could board each trip.`);
  }
  if (id === "het-knelpunt" && exits > 1) {
    return L("You gave the stage another way out. Splitting the crowd can take pressure off a shared path just as widening it can.", "Het podium kreeg een extra uitgang. Het publiek opsplitsen kan een gedeeld pad net zo goed ontlasten als verbreden.");
  }
  if (id === "eerste-avond" && net.extra.eten > (net.free.extra.eten || 0) && ev.adj.get("eten")?.length > 1) {
    return L("More counters kept the queue at Fries stand short, so walkers got past it. A side path for the queue works too: then the queue stands out of the way.", "Met extra balies bleef de rij bij de frietkraam kort. Op een eigen zijpad houdt de rij ook de doorgang vrij.");
  }
  if (id === "oude-straat" && edges.filter(e => !e.given && spansX(e, 76)).length > 1) {
    return L("Both crowds got a route around the houses. One route for the largest crowd is enough here, and it costs half.");
  }
  if (id === "de-bui" && net.toilets.filter(t => t.kind === "shelter").length > 2 && exits < 4) {
    return L("Some of your tents shared an opening in the fence. That saves € 1,500 per opening. An opening for each tent gets the crowd under cover a little sooner.", "Enkele tenten deelden een opening in het hek. Dat bespaart € 1.500 per opening. Een eigen opening per tent brengt het publiek iets sneller onder dak.");
  }
  if (id === "de-rij" && !net.pens.some(q => q.place === "eten") && ev.adj.get("eten")?.some(o => edgeLength(net, o.e) > 15)) {
    return L("The queue stood on its own long side path and never reached the walkway. A queue pen does the same on a short side path.", "De rij paste op een lang zijpad en bleef van de looproute af. Met een slingerhek kan dat ook op een kort zijpad.");
  }
  if (id === "twee-kanten-op" && !edges.some(e => e.divided) && edges.filter(e => e.oneway).length > 1) {
    return L("Two one-way paths kept there and back apart for less money. A divider on one wide path costs more and scores a little higher.", "Twee eenrichtingspaden hielden de stromen voor minder geld uit elkaar. Een scheiding op één breed pad kost meer en scoort iets hoger.");
  }
  if (id === "de-sluiproute" && edges.some(e => e.given && e.oneway && Math.abs(mid(e)[1] - 45) < 3 && mid(e)[0] > 60 && mid(e)[0] < 100)) {
    return L("One-way on the shortcut kept it open for one crowd, and the other crowd took the outer paths. Closing the shortcut costs nothing and works about as well.", "De korte route was voor één groep. De andere liep buitenom. De korte route sluiten kost niets en werkt bijna even goed.");
  }
  if (id === "eerste-hulp" && ev.adj.get("tram")?.length > 1) {
    return L("A second path to South tram kept the two crowds apart until the stop. Widening the shared approach does the same for a little less money.", "Een tweede pad naar South tram hield beide groepen uit elkaar tot bij de halte. Het gedeelde stuk verbreden kan iets goedkoper.");
  }
  if (id === "het-plein" && !nodes.some(n => n.plaza) && edges.filter(e => e.oneway).length > 2) {
    return L("A ring of one-way paths worked as a roundabout: everyone walks round the same way. It costs a little more than a small plaza and keeps people moving better.", "Het eenrichtingsverkeer werkte als een rotonde. Iedereen liep dezelfde kant op. Dit kost iets meer dan een klein plein, maar houdt het publiek beter in beweging.");
  }
  if (id === "het-fort" && ev.places.get("eten").x > 144) {
    const camp = edges.filter(e => mid(e)[0] > 152);
    if (camp.some(e => e.oneway) && !camp.some(e => e.divided)) {
      return L("The campers could eat on their own bank, and two one-way paths kept there and back apart. A wide path with a divider does the same for a little more money.");
    }
    return L("The campers could eat on their own bank, so lunch passed neither the gate nor the dam. Only the crowd from the stage had to cross the river at the break.");
  }
  if (id === "dorpsfeest") {
    if (exits > 1) return L("The field has several ways out. Compare the rush to Village Street with the queues at the stalls.", "Het veld heeft meerdere uitgangen. Vergelijk de uitstroom naar Village Street met de rijen bij de kramen.");
    if (ev.adj.get("west")?.some(o => o.e.kind === "wide")) return L("One opening worked. The wide path to Village Street carried the rush home. Could more exits save money on paths?", "Eén opening bleek genoeg. Het brede pad naar Village Street kon de uitstroom aan. Zijn er met extra uitgangen minder dure paden nodig?");
  }
  if (id === "de-brug") {
    const westPlaza = nodes.some(n => n.plaza && n.x < 92);
    const westGrade = edges.some(e => apart(e.kind) && !spansX(e, 98) && mid(e)[0] < 92);
    const riverBridges = edges.filter(e => apart(e.kind) && spansX(e, 98)).length;
    if (westPlaza && !westGrade) {
      return L("A plaza kept the dry-land crossing moving without an overpass. A bridge or tunnel over the main path costs more, but removes the crossing delay.", "Het plein hield de kruising op het droge in beweging. Een brug of tunnel is duurder, maar voorkomt de vertraging op de kruising.");
    }
    if (riverBridges >= 2 && exits > 1) {
      return L("Two river crossings split the crowd and gave the stage a second way out. Compare the faster exit with the lower cost of one wide bridge.", "Twee oversteken verdeelden het publiek en gaven het podium een extra uitgang. Vergelijk de tijdwinst met de lagere kosten van één brede brug.");
    }
  }
  if (id === "strandfestival") {
    const creek = edges.filter(e => isBridge(e.kind) && spansX(e, 120));
    const tents = net.toilets.filter(t => t.kind === "shelter");
    if (tents.length && (tents.every(t => t.x < 120) || tents.every(t => t.x > 120))) {
      return L("All your shelter tents stood on one bank. People at the other stage had to cross the creek through the changeover, or stayed out in the rain. A tent beside each field keeps them off the bridges.", "Alle schuiltenten stonden op dezelfde oever. Bij het andere podium moesten mensen door de wisseldrukte naar de overkant of in de regen blijven. Een tent bij elk veld houdt die groep van de bruggen.");
    }
    if (creek.length === 1 && creek[0].kind === "widebridge") {
      return L("One wide bridge carried the changeover across the creek for less than two separate bridges. Shelters on each bank still kept the rain rush out of that crossing.", "Eén brede brug kostte minder dan twee losse bruggen. De tenten aan weerszijden hielden de schuilers buiten de wisseldrukte.");
    }
  }
  if (id === "twee-podia") {
    const signed = edges.filter(e => e.sign);
    if (signed.length && signed.every(e => mid(e)[0] > 80)) {
      return L("Putting the sign on the east leg split both changeovers without pulling fans leaving West stage for North entrance onto a detour.", "Het bord op de oostelijke tak verdeelde beide wissels zonder de groep van West stage naar North entrance te laten omlopen.");
    }
    if (!signed.length) {
      return L("You balanced both stages without a sign. A sign on the longer route can also draw part of the crowd away from the narrow footpath.", "Beide podia bleven in evenwicht zonder bord. Een bord op de langere route kan het smalle voetpad ook ontlasten.");
    }
  }
  if (id === "de-onderdoorgang") {
    const gates = nodes.filter(n => n.dose);
    if (gates.length === 1) {
      const rate = perHour(gates[0].dose.rate);
      return L(`Gate setting: ${rate}. Peak density: ${rhoText(ev.peak.rho)}. Compare the danger timer and delay if you try another rate.`,
        `Doseerhek: ${rate}. Piekdrukte: ${rhoText(ev.peak.rho)}. Vergelijk bij een andere stand de gevarenteller en de vertraging.`);
    }
  }
  if (id === "de-huldiging") {
    const screens = net.toilets.filter(t => t.kind === "screen" && ev.audiences.get(t.id)?.peak);
    const peak = screens.reduce((n, t) => n + ev.audiences.get(t.id).peak, 0);
    if (screens.some(t => t.x < 40)) {
      return L("A screen in Convent garden works, but the late crowd walks past the full square to get there. In the park they reach a screen before the square.");
    }
    if (screens.length > 1 && !(ev.terrain.crowdScale > 1)) {
      return L(`${heads(peak)} people watched ${screens.length} screens. At this crowd, can one screen do it? Each screen costs ${"€ " + fmt(PRICES.screen)}.`);
    }
    if (screens.length && ev.adj.get("station")?.every(o => o.e.kind === "narrow")) {
      return L(`${heads(peak)} people watched ${screens.length > 1 ? "the screens" : "the screen"}, so Old Square did not overflow. Station street was still narrow on the way home. Widen it and compare the delay.`);
    }
    if (screens.length) {
      return L(`${heads(peak)} people watched ${screens.length > 1 ? "the screens" : "the screen"}, so Old Square did not overflow. The late crowd reached it before the square.`);
    }
  }
  if (id === "kerstmarkt") {
    const dirX = e => {
      if (!e.oneway) return 0;
      const from = net.nodes.get(e.oneway), to = net.nodes.get(e.a === e.oneway ? e.b : e.a);
      return to.x - from.x;
    };
    const alleys = edges.filter(e => e.kind === "alley" && mid(e)[0] > 80 && mid(e)[0] < 144);
    if (alleys.some(e => mid(e)[1] < 60 && dirX(e) > 0) && alleys.some(e => mid(e)[1] > 60 && dirX(e) < 0)) {
      return L("The clockwise loop worked too. Sending people east along the northern alley and west along the southern one keeps moving once the east junction has room to turn.", "Ook een ronde met de klok mee werkte. Aan de noordkant liep het publiek naar het oosten en aan de zuidkant naar het westen. Bij de oostelijke kruising was ruimte om de bocht te nemen.");
    }
  }
  if (id === "stadion") {
    const rescue = ev.incidents.find(i => i.aidArrival && i.t >= 11 * 60 && i.t < 16 * 60);
    if (rescue) {
      return L(`Medics reached the half-time crowd in ${eventDuration(rescue.aidArrival - rescue.t)}. Try giving fans more room to pass the queue so nobody needs help.`, `De EHBO bereikte de drukte in de rust binnen ${eventDuration(rescue.aidArrival - rescue.t)}. Kunnen fans ook zonder hulp langs de rij?`);
    }
    if (!ev.incidents.length) {
      return L("Nobody fainted during either rush. At half-time fans needed room to pass the queues. At the final whistle the busiest route led to Station.", "Bij beide pieken bleef iedereen op de been. In de rust was ruimte naast de rijen nodig. Na het eindsignaal leidde de drukste route naar Station.");
    }
  }
  if (id === "megafestival") {
    const signedSouth = edges.find(e => e.sign && isBridge(e.kind) && spansX(e, 173) && mid(e)[1] > 84);
    if (signedSouth && ev.edgeUse.get(signedSouth.id)) {
      return L("The sign points out a way across the river away from the dam. Try the same paths without the sign and compare how many people use each crossing.", "Het bord wees de weg naar een andere oversteek dan de dam. Vergelijk zonder bord hoeveel mensen elke oversteek gebruiken.");
    }
    const southBridge = edges.some(e => apart(e.kind) && spansX(e, 173) && mid(e)[1] > 84);
    const swapBlvd = edges.some(e => e.kind === "boulevard" && mid(e)[0] > 210 && mid(e)[1] < 70);
    if (southBridge && swapBlvd) {
      return L("A wider one-way swap between The Tent and Main stage kept the 21:00 changeover moving, while a southern river bridge took traffic off the dam.", "De bredere eenrichtingsroute tussen The Tent en Main stage hield de wissel om 21:00 in beweging. Een zuidelijke brug ontlastte de dam.");
    }
    if (southBridge) {
      return L("Alongside the one-way swap between The Tent and Main stage, a southern river bridge took traffic off the dam.", "Naast de eenrichtingsroute tussen The Tent en Main stage ontlastte een zuidelijke brug de dam.");
    }
    if (swapBlvd) {
      return L("A wider one-way swap between The Tent and Main stage cut crowding during the 21:00 changeover.", "De bredere eenrichtingsroute tussen The Tent en Main stage verminderde de drukte bij de wissel om 21:00.");
    }
  }
  if (id === "driedaags") {
    const north = kind => edges.some(e => e.kind === kind && spansX(e, 241) && mid(e)[1] < 120 && ev.edgeUse.get(e.id));
    const metered = [...ev.doses.values()].some(g => g.n.x < 236 && g.n.y < 120 && g.ux > 0 && ev.edgeUse.get(g.e.id));
    if (north("bridge") && metered) {
      return L("You used a regular footbridge in the north. Metering fans on the west bank leaves more room for the Theatre crowd on the east bank. Compare the cost of widening the bridge instead.", "Bij de gewone noordelijke loopbrug hield het doseerhek op de westoever ruimte vrij voor het publiek van Theatre aan de overkant. Vergelijk de kosten van een bredere brug.");
    }
    if (north("widebridge") && !metered) {
      return L("A wide footbridge in the north let fans from Hangar cross at once, so the east bank needed room for both crowds. A regular footbridge with a metering gate on the west bank costs less. Then some fans wait there while the Theatre crowd passes.", "Met de brede noordelijke brug kwamen de fans van Hangar tegelijk aan. Op de oostoever was plek nodig voor twee groepen. Een gewone brug met doseerhek kost minder, maar laat een deel van de fans wachten.");
    }
  }
  if (id === "protest") {
    const northWide = edges.some(e => (e.kind === "wide" || e.kind === "boulevard") && mid(e)[0] > 110 && mid(e)[0] < 210 && mid(e)[1] < 60);
    const southWide = edges.some(e => (e.kind === "wide" || e.kind === "boulevard") && mid(e)[0] > 110 && mid(e)[0] < 210 && mid(e)[1] > 120);
    if ([...ev.doses.values()].some(g => g.n.y < 70 && ev.edgeUse.get(g.e.id)) && !southWide) {
      return L("Metering the crowd from Central Station kept a narrow southern street safe for less money, though visitors waited at the gate. Widening the southern street and placing a sign at Start Square clears both crowds faster.", "Door de groep vanaf Central Station te doseren bleef de smalle zuidelijke straat veilig. Dat kost minder, maar mensen wachten bij het hek. Vergelijk met een bredere zuidelijke straat en een bord bij Start Square.");
    }
    if (northWide && southWide) {
      if (edges.some(e => e.sign && mid(e)[0] < 100 && mid(e)[1] > 110 && ev.edgeUse.get(e.id))) {
        return L("Two wide streets around Town hall plus a sign at the south exit of Start Square kept the march moving while the side crowd joined from Central Station.", "Twee brede straten rond Town hall en een bord aan de zuiduitgang van Start Square hielden de optocht in beweging toen de groep van Central Station erbij kwam.");
      }
      return L("Two wide streets around Town hall carried the march and the side crowd cleanly. Placing a sign on the south exit of Start Square pulls more of the march south and cuts the delay from Central Station.", "De brede straten rond Town hall konden de optocht en de groep van het station aan. Een bord bij de zuiduitgang van Start Square kan de vertraging vanaf Central Station verminderen.");
    }
  }
  if (id === "beurs") {
    const spine = edges.filter(e => mid(e)[0] > 80 && mid(e)[0] < 130 && mid(e)[1] > 76 && mid(e)[1] < 92);
    const northLink = edges.some(e => e.oneway && mid(e)[0] > 70 && mid(e)[0] < 130 && mid(e)[1] < 60);
    if (northLink && spine.some(e => e.oneway)) {
      return L("A one-way ring past Hall 2 kept the lunch rush off the westbound return path. Shifting a divider to three lanes east and one west on the straight path handles the same wave for less money.", "Een eenrichtingsring langs Hall 2 hield de lunchdrukte van het terugkerende publiek gescheiden. Een scheiding op het rechte pad kan goedkoper zijn.");
    }
    if (spine.some(e => e.divided && !e.shift)) {
      return L("You split the path evenly. More people head east during lunch. Try three lanes east and one west and compare the delay from Hall 1 to Hall 3. Moving the divider is free.", "De scheiding gaf beide kanten evenveel ruimte. Vergelijk de vertraging van Hall 1 naar Hall 3 eens met meer stroken naar het oosten. De scheiding verplaatsen is gratis.");
    }
    // a way of its own that kept the waves out of each other's way: say so, rather than explain the divider as if it were needed
    if (!spine.some(e => e.divided || e.oneway)) {
      return L("Your routes kept the lunch waves out of each other's way, without a divider in the passage. That works too. A divider with three lanes east and one west lets both waves share the straight passage instead.", "Je hield de lunchstromen zonder scheiding uit elkaar. Met een scheiding kunnen ze ook samen het rechte pad gebruiken.");
    }
  }
  if (id === "expo") {
    const hasAlley = edges.some(e => !e.given && e.kind === "alley");
    const hasPondRing = edges.filter(e => !e.given && e.oneway && mid(e)[0] > 175 && mid(e)[0] < 285 && mid(e)[1] > 94 && mid(e)[1] < 186).length >= 4;
    if (hasAlley && hasPondRing) {
      return L("One-way paths around the pond keep the two crowds apart. Using alleys on quieter routes leaves more money for the busiest pavilion doors.", "De eenrichtingspaden rond de vijver scheidden de twee groepen. Met stegen op rustige routes bleef er ruimte in het budget voor de drukste ingangen.");
    }
  }
  if (id === "dubbele-wissel") {
    const overpass = edges.find(e => {
      if (!apart(e.kind)) return false;
      const [a, b] = ends(e);
      return Math.min(a.x, b.x) < 74 && Math.max(a.x, b.x) > 94;
    });
    if (!overpass) {
      return L("Short canal bridges handled both crowds without a detour around Station hall. That saves money and keeps peaks lower, while a separate overpass can put more fans on the last train.", "Korte kanaalbruggen brachten de groepen langs Station hall zonder omweg. Dat spaart geld en dempt de pieken. Vergelijk hoeveel mensen de trein halen met een eigen oversteek.");
    }
    if (overpass.kind === "tunnel") {
      return L("Running a tunnel under the quay kept concertgoers off the stadium exit route, just like a long bridge. Short canal bridges can also handle both crowds for less money.", "De tunnel onder de kade hield de concertbezoekers weg van de uitstroom bij het stadion. Korte kanaalbruggen kunnen beide groepen voor minder geld verwerken.");
    }
  }
}

function crossingText(ev) {
  const c = ev.crossing;
  const prefix = `${clockText(c.t / 60)} · ${waveName(ev, c.route.flow)} · ${heads(c.n)}`, place = ev.places.get(c.place).name;
  return L(`${prefix} moving slowly in the ${place} queue area`, `${prefix} liepen langzaam ter hoogte van de rij bij ${place}`);
}

// Report delays in tenths of a minute on the event clock. Keep the saved
// value in simulation seconds, but take differences between the same two
// values the player sees. Rounding the difference separately can turn
// "3 min to 2 min" into "2 min less".
function delayPerArrival(r) {
  const tenth = 6 / CLOCK_SCALE;
  return r.arrived ? Math.round(r.delay / r.arrived / tenth) * tenth : 0;
}

const delayTime = seconds => (Math.round(seconds * CLOCK_SCALE / 6) / 10).toLocaleString(LOCALE) + " min";

// Keep only the preceding attempt at the same crowd scale. Measurements describe
// the old design, never a forecast for the one the player is editing.
function compareRoutes(ev, record) {
  const scale = ev.terrain.crowdScale || 1;
  const previous = record.lastRoutes || {}, detail = record.lastReview || {};
  const sameScale = (detail.scale || 1) === scale;
  const current = {}, routes = {};
  for (const r of ev.routes) {
    const f = r.flow, key = JSON.stringify([f.from, f.via, f.to, f.t0, f.t1, f.rate]);
    if (!r.arrived) continue;
    const delay = delayPerArrival(r);
    current[key] = delay;
    routes[key] = { points: Math.round(r.points), queue: Math.round(r.lost[0] / r.arrived) };
    if (sameScale && previous[key] !== undefined) {
      r.delayChange = delay - previous[key];
      if (detail.routes?.[key]) r.previous = { ...detail.routes[key], delay: previous[key] };
    }
  }
  record.lastRoutes = current;
  record.lastReview = { scale, routes, incidents: ev.incidents.length };
  ev.previousIncidents = sameScale ? detail.incidents : undefined;
}

// Follow the approach against the measured flow. At a junction we no
// longer know which feeder the crowd took, so do not blame a particular gate.
function approachGate(net, cause) {
  let edge = cause.edge, id = cause.from;
  const seen = new Set();
  while (id != null && !seen.has(id)) {
    seen.add(id);
    const n = net.nodes.get(id);
    if (!n || n.place || n.access) break;
    const incoming = armsAt(net, id).filter(e => e !== edge);
    if (incoming.length !== 1) break;
    if (n.dose) return { rate: n.dose.rate, reversed: doseArm(net, n) !== incoming[0] };
    edge = incoming[0];
    id = edge.a === id ? edge.b : edge.a;
  }
  return null;
}

// Suggest one controlled change only when the loss and the gate refer to
// the same flow. Its setting is known; its effect still needs another run.
function gateTrial(ev, route) {
  if (ev.terrain.id !== "de-onderdoorgang" || !route.arrived) return "";
  const cause = ev.blame?.cause;
  if (cause?.why !== "narrow" || cause.routes?.length !== 1 || ev.routes[cause.routes[0]] !== route) return "";
  const gate = approachGate(ev.net, cause);
  if (!gate || (!gate.reversed && gate.rate === DOSES[0])) return "";
  const rate = perHour(gate.rate), delay = delayTime(delayPerArrival(route));
  const test = gate.reversed
    ? L(`Keep the rate at ${rate}. Reverse only the arrow.`, `Houd ${rate} aan. Draai alleen de pijl om.`)
    : L(`Keep the arrow as it is. Lower only the rate (now ${rate}).`, `Laat de pijl staan. Verlaag alleen de doorlaat (nu ${rate}).`);
  return test + L(` Compare losses on this route and delay per arrival (now ${delay}).`,
    ` Vergelijk de uitval op deze route en de vertraging per aankomst (nu ${delay}).`);
}

// Compare the same wave, not simply the route with the longest journey. A new
// bottleneck can be more useful to know about than the old one that just cleared.
function measuredLesson(ev, passed) {
  const routes = ev.routes.filter(r => r.arrived);
  const old = routes.filter(r => r.previous);
  const change = r => Math.round(r.points) - r.previous.points;
  const gain = old.filter(r => change(r) > 0).sort((a, b) => change(b) - change(a))[0];
  const worst = routes.sort((a, b) => lossOf(b) - lossOf(a))[0];
  const name = r => waveName(ev, r.flow);
  const wait = r => Math.round(r.lost[0] / r.arrived);
  const inLine = r => wait(r) && r.lost[0] === Math.max(...r.lost);
  const compare = (a, b, format = eventDuration) => `${format(a)} → ${format(b)}`;
  if (ev.previousIncidents > 0 && !ev.incidents.length) {
    const slower = old.filter(r => r.delayChange > 0).sort((a, b) => b.delayChange - a.delayChange)[0];
    const safety = L(`Incidents: ${ev.previousIncidents} → 0.`, `Incidenten: ${ev.previousIncidents} → 0.`);
    if (slower) {
      const diff = compare(slower.previous.delay, delayPerArrival(slower), delayTime);
      if (slower.delayChange >= 60 / CLOCK_SCALE) return safety + L(` Delay on ${name(slower)} increased: ${diff}. Watch the danger timer if you try to speed things up.`,
        ` Daar staat op ${name(slower)} meer vertraging tegenover: ${diff}. Let op de gevarenteller als je tijd probeert te winnen.`);
    }
    return safety + L(` Peak crowd density: ${rhoText(ev.peak.rho)}. Compare the time spent in danger, not just the peak.`,
      ` Piekdrukte: ${rhoText(ev.peak.rho)}. Vergelijk ook de duur van het gevaar, niet alleen de piek.`);
  }
  if (ev.failed) {
    const out = incidentLosses(ev);
    const most = Math.max(0, ...out);
    if (most) {
      const tied = ev.routes.filter((_, i) => out[i] === most).map(name);
      const list = tied.join(" · ");
      const lost = tied.length === 1
        ? L(`Most trips lost to incidents: ${list} (${heads(most)}).`, `Door incidenten vielen de meeste bezoekers uit op ${list} (${heads(most)}).`)
        : L(`Tied for most trips lost to incidents (${heads(most)} each): ${list}.`,
          `Gedeeld de meeste uitvallers door incidenten (${heads(most)} per route): ${list}.`);
      const trial = tied.length === 1 && gateTrial(ev, ev.routes[out.indexOf(most)]);
      if (trial) return lost + " " + trial;
      return lost + L(" Compare the first incident with the highest density. Where did the pressure last?",
        " Vergelijk het eerste incident met de hoogste drukte. Waar hield de druk aan?");
    }
  }
  if (!worst || ev.stuck || ev.failed || ev.terrain.train) return "";
  // Do not celebrate a tiny gain on a quiet route while another lost far more.
  const drop = old.filter(r => change(r) < 0).sort((a, b) => change(a) - change(b))[0];
  if (drop && (!gain || -change(drop) > change(gain))) {
    const waitRose = wait(drop) - drop.previous.queue >= 60 / CLOCK_SCALE;
    const metric = waitRose ? compare(drop.previous.queue, wait(drop)) : compare(drop.previous.delay, delayPerArrival(drop), delayTime);
    return L(`${name(drop)}: ${fmt(-change(drop))} fewer points.`, `${name(drop)}: ${fmt(-change(drop))} punten minder.`)
      + (waitRose ? L(` Queue time rose: ${metric}. Compare the queue at its busiest.`, ` De wachttijd steeg: ${metric}. Vergelijk de rij op het drukste moment.`)
        : Math.abs(drop.delayChange) >= 60 / CLOCK_SCALE ? L(` Delay: ${metric}. Compare the path taken on this wave.`, ` Vertraging: ${metric}. Vergelijk de gekozen route van deze groep.`)
        : L(" Compare the arrivals and the path this wave took.", " Vergelijk de aankomsten en de route van deze groep."));
  }
  if (gain) {
    const waitFell = gain.previous.queue - wait(gain) >= 60 / CLOCK_SCALE
      && (inLine(gain) || gain.previous.queue > gain.previous.delay / 2);
    const metric = waitFell ? compare(gain.previous.queue, wait(gain)) : compare(gain.previous.delay, delayPerArrival(gain), delayTime);
    const win = L(`${name(gain)}: +${fmt(change(gain))} points`, `${name(gain)}: +${fmt(change(gain))} punten`)
      + (waitFell ? L(` · queue time ${metric}.`, ` · wachttijd ${metric}.`)
        : Math.abs(gain.delayChange) >= 60 / CLOCK_SCALE ? L(` · delay ${metric}.`, ` · vertraging ${metric}.`) : ".");
    if (inLine(worst)) {
      if (worst !== gain) {
        const queue = worst.previous && wait(worst) - worst.previous.queue >= 60 / CLOCK_SCALE
          ? compare(worst.previous.queue, wait(worst)) : eventDuration(wait(worst));
        return win + L(` The biggest loss is now on ${name(worst)}: ${queue} in line per arrival.`,
          ` Nu kost ${name(worst)} de meeste punten: ${queue} in de rij per aankomst.`);
      }
      return win + (ev.crossing
        ? L(" Check who still slows down beside the queue.", " Kijk wie er naast die rij nog vertraagt.")
        : L(` This queue still accounts for ${eventDuration(wait(worst))} per arrival.`, ` Wie aankwam stond nog ${eventDuration(wait(worst))} in de rij.`));
    }
    if (worst !== gain && Math.round(lossOf(worst))) return win + L(` Most points still lost on ${name(worst)}: ${fmt(lossOf(worst))}.`,
      ` Het grootste resterende verlies zit op ${name(worst)}: ${fmt(lossOf(worst))} punten.`);
    return win + L(" Compare the same wave again after your next change.", " Vergelijk na je volgende wijziging dezelfde stroom.");
  }
  if (!passed && ev.crossing) {
    const c = ev.crossing, place = ev.places.get(c.place).name;
    if (c.route === worst && c.t !== ev.peak.t) {
      return L(`The density peak at ${clockText(ev.peak.t / 60)} was not the worst moment for people passing the queue. Compare both snapshots and check the delay on ${name(worst)} next time.`,
        `De hoogste drukte om ${clockText(ev.peak.t / 60)} viel niet samen met de meeste vertraagde voorbijgangers. Vergelijk beide beelden en let straks op de vertraging op ${name(worst)}.`);
    }
    return L(`At ${clockText(c.t / 60)}, ${heads(c.n)} on ${name(c.route)} slowed beside the queue at ${place}. Compare that route’s delay with the time customers spent in line.`,
      `Om ${clockText(c.t / 60)} vertraagden ${heads(c.n)} mensen op ${name(c.route)} naast de rij bij ${place}. Vergelijk hun vertraging met de wachttijd van wie in de rij stond.`);
  }
  if (!passed && inLine(worst)) return L(`${name(worst)}: ${eventDuration(wait(worst))} in line per arrival. Check if the queue also blocks other routes.`,
    `${name(worst)}: ${eventDuration(wait(worst))} in de rij per aankomst. Kijk of de rij ook andere routes hindert.`);
  return "";
}

// Keep measurements and saved comparisons in simulation seconds.
function eventDuration(seconds) {
  const minutes = seconds * CLOCK_SCALE / 60;
  return minutes > 0 && minutes < 1 ? L("<1 min") : L(`${Math.round(minutes)} min`);
}

// Use the schedule to distinguish separate waves between the same places.
function waveName(ev, flow) {
  const name = flowName(flow);
  const repeated = ev.routes.some(r => r.flow !== flow && r.flow.from === flow.from &&
    r.flow.to === flow.to && r.flow.via === flow.via);
  return repeated ? `${name} · ${clockText(flow.t0)}–${clockText(flow.t1)}` : name;
}

function queueAdvice(place, left) {
  if (place.kind === "toilet") {
    if (unconnectedFacilities().some(t => !t.kind)) {
      return L("Connect the unused toilet block so visitors can walk there and back.", "Sluit het ongebruikte toiletblok aan zodat bezoekers erheen en terug kunnen.");
    }
    if (left >= PRICES.toilet && toolset().available.includes("toilet")) {
      return L("Add a toilet block near the queue and connect it.", "Zet een toiletblok bij de rij en sluit het aan.");
    }
  }
  if (toolset().available.includes("counter") && (game.net.extra[place.id] || 0) < MAX_EXTRA && left >= PRICES.counter) {
    return L("Add an extra counter there to serve more people at once.", "Met een extra balie daar help je meer mensen tegelijk.");
  }
  if (foodCourts(game.terrain).some(p => p.id === place.id) && toolset().available.includes("stall") && left >= PRICES.stall) {
    return L("Every counter there is open. Put a food stall along the way, so part of the crowd eats there.");
  }
  return L("Check how many people this queue can serve during the rush.", "Kijk hoeveel mensen hier tijdens de piek geholpen kunnen worden.");
}

// Where the last walkers were found need not be where they lost time.
function quayAdvice(peak) {
  const count = heads(peak.files * FERRY.rows);
  return L(`At ${clockText(peak.t / 60)}, ${heads(peak.waiting)} people lined up ${whereText(peak.x, peak.y)}. Up to ${count} could board each trip. `)
    + (peak.files < FERRY.files ? L("Widen the path into this landing to open more boarding lanes.")
      : L("Try a second crossing or a shorter walk to the landing."));
}

function clearanceReport(ev, left) {
  const { n, place, waiting } = ev.stuck;
  const reason = L(`Time ran out with ${heads(n)} people still on site. `, `Bij het eindsignaal waren er nog ${heads(n)} mensen op het terrein. `);
  const facility = ev.places.get(place);
  if (facility) {
    return reason + L(`${heads(waiting)} were still waiting at ${facility.name}. `, `Bij ${facility.name} wachtten nog ${heads(waiting)} mensen. `) + queueAdvice(facility, left);
  }
  // The last diners can be at the counters already, with nobody left in line.
  const lunch = ev.terrain.id === "de-rij" && ev.routes.find(r => r.flow.to === "eten" && r.spawned > r.arrived && r.queuePeak?.place === "eten");
  if (lunch) {
    game.failMark = { ...lunch.queuePeak, others: [] };
    return reason + L("Food court could not serve everyone in time. ") + queueAdvice(ev.places.get("eten"), left);
  }
  const worst = ev.routes.filter(r => r.spawned).sort((a, b) => lossOf(b) - lossOf(a))[0];
  if (worst?.quayPeak) {
    game.failMark = { ...worst.quayPeak, others: [] };
    return reason + quayAdvice(worst.quayPeak);
  }
  if (worst?.queuePeak && worst.arrived && worst.lost[0] > 0 && worst.lost[0] === Math.max(...worst.lost)) {
    const peak = worst.queuePeak, counter = ev.places.get(peak.place);
    game.failMark = { ...peak, others: [] };
    const time = eventDuration(worst.lost[0] / worst.arrived);
    return reason + L(`Most points lost on ${waveName(ev, worst.flow)}. Arrivals spent ${time} in line on average. `, `Het grootste puntenverlies zat op ${waveName(ev, worst.flow)}. Wie aankwam stond gemiddeld ${time} in de rij. `) + queueAdvice(counter, left);
  }
  return reason + L("Watch the last walkers to see where they slowed down.", "Volg de laatste lopers en kijk waar ze vertraagden.");
}

function routeTimes(r) {
  if (!r.arrived) return "";
  const seconds = t => Math.round(t / r.arrived);
  const queue = seconds(r.lost[0]), service = seconds(r.service);
  const moving = seconds(Math.max(0, r.travel - r.lost[0] - r.service));
  const times = [L(`${eventDuration(moving)} en route`, `${eventDuration(moving)} onderweg`)];
  const junction = seconds(r.lost[1]), field = seconds(r.lost[2]), path = seconds(r.lost[3]);
  const slow = [];
  if (path) slow.push(L(`${eventDuration(path)} on paths`, `${eventDuration(path)} op paden`));
  if (junction) slow.push(L(`${eventDuration(junction)} at junctions and entrances`, `${eventDuration(junction)} bij kruisingen en ingangen`));
  if (field) slow.push(L(`${eventDuration(field)} in the field`, `${eventDuration(field)} op het veld`));
  if (slow.length) times[0] += L(` (including estimated slowdown: ${slow.join(", ")})`,
    ` (waarvan geschat oponthoud: ${slow.join(", ")})`);
  if (queue && r.quayPeak) times.push(L(`${eventDuration(queue)} in line for the boat`));
  else if (queue) times.push(L(`${eventDuration(queue)} in line`, `${eventDuration(queue)} in de rij`));
  if (service) times.push(L(`${eventDuration(service)} at service`, `${eventDuration(service)} bij de balie`));
  if (r.flow.to === "@shelter") times.push(L(`last arrival ${clockText(r.lastArrival / 60)}`, `laatste aankomst ${clockText(r.lastArrival / 60)}`));
  if (r.delayChange) times.push(r.delayChange < 0
    ? L(`${delayTime(-r.delayChange)} less delay than last time`, `${delayTime(-r.delayChange)} minder vertraging dan vorige keer`)
    : L(`${delayTime(r.delayChange)} more delay than last time`, `${delayTime(r.delayChange)} meer vertraging dan vorige keer`));
  return times.join(" · ");
}

function renderReview(ev) {
  const box = $("reviewFacts");
  box.replaceChildren();
  function line(text, spot, parent = box) {
    const el = document.createElement(spot ? "button" : "div");
    el.textContent = text;
    if (spot) el.onclick = () => lookAtSpot(true, spot);
    parent.append(el);
  }
  if (partGoals(ev.terrain)) line(L("Phase scores are guides. A safe, complete event counts towards one overall goal.",
    "De richtscores per fase zijn geen eisen. Bij een veilige, afgeronde avond telt het totaal."));
  const train = ev.terrain.train;
  if (train) {
    const origins = new Map();
    for (const r of ev.routes) {
      if (r.flow.to !== train.gate || !r.spawned) continue;
      const id = r.flow.from;
      const row = origins.get(id) || { boarded: 0, missed: 0 };
      row.boarded += r.arrived;
      row.missed += r.spawned - r.arrived;
      origins.set(id, row);
    }
    line(L(`Train at ${clockText(train.at)} · by departure point`, `Trein van ${clockText(train.at)} · per vertrekpunt`));
    let listed = 0;
    for (const [id, row] of origins) {
      listed += row.boarded;
      line(L(`${ev.places.get(id).name} · ${heads(row.boarded)} aboard · ${heads(row.missed)} late`, `${ev.places.get(id).name} · ${heads(row.boarded)} ingestapt · ${heads(row.missed)} te laat`));
    }
    // visitors who stayed to the end walk to the station outside the listed routes
    if (ev.boarded > listed) line(L(`Heading home after the last act · ${heads(ev.boarded - listed)} aboard`, `Naar huis na de laatste act · ${heads(ev.boarded - listed)} ingestapt`));
  }
  // the player reads the evening clock, where one simulated second is twelve seconds
  const minutes = seconds => Math.floor(seconds * CLOCK_SCALE / 60);
  if (ev.dangerMax) {
    line(L(`Highest danger timer · ${minutes(ev.dangerMax) || "less than 1"} of ${minutes(DANGER_SECONDS)} minutes ${whereText(...ev.dangerSpot)}`, `Hoogste gevarenteller · ${minutes(ev.dangerMax) || "minder dan 1"} van ${minutes(DANGER_SECONDS)} minuten ${whereText(...ev.dangerSpot)}`));
    line(L(`At ${rhoText(DANGER)} or more the timer rises. Below that it drops three times as fast. At ${minutes(DANGER_SECONDS)} minutes people faint.`, `Vanaf ${rhoText(DANGER)} loopt de teller op. Daaronder daalt hij driemaal zo snel. Bij ${minutes(DANGER_SECONDS)} minuten vallen mensen flauw.`));
    if (!ev.incidents.length) line(L("The crowd thinned before anyone fainted.", "De drukte nam af voordat er iemand flauwviel."));
  }
  if (ev.crossing) line(crossingText(ev), ev.crossing);
  // Spots on the graph are spatially grouped. The report also lets players
  // revisit distinct moments at the same place, with their own snapshots.
  if (ev.peak.rho) {
    const peak = ev.peak;
    line(L("Highest density", "Hoogste drukte") + ` · ${clockText(peak.t / 60)} · ${rhoText(peak.rho)} ${whereText(peak.x, peak.y)}`, peak);
  }
  const shown = 3;
  let parent = box;
  ev.incidents.forEach((inc, i) => {
    if (i === shown) {
      const more = ev.incidents.length - shown;
      parent = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = more === 1 ? L("One more incident", "Nog één incident") : L(`${more} more incidents`, `Nog ${more} incidenten`);
      parent.append(summary);
      box.append(parent);
    }
    const response = inc.aidArrival === undefined ? (inc.aid ? L("Help dispatched", "Hulp onderweg") : L("Ambulance needed", "Ambulance nodig"))
      : L(`First aid arrived at ${clockText(inc.aidArrival / 60)} · limit ${clockText((inc.t + EHBO_WITHIN) / 60)}`,
        `EHBO om ${clockText(inc.aidArrival / 60)} · uiterlijk ${clockText((inc.t + EHBO_WITHIN) / 60)}`);
    const label = i ? `Incident ${i + 1}` : L("First incident", "Eerste incident");
    line(`${label} · ${clockText(inc.t / 60)} · ${rhoText(inc.rho)} · ${response}`, inc, parent);
  });
  const phases = ev.showPeaks.filter(p => p.rho);
  if (phases.length) {
    const details = document.createElement("details"), summary = document.createElement("summary");
    summary.textContent = L("Peak crowds by programme item", "Piekdrukte per programmaonderdeel");
    details.append(summary);
    for (const p of phases) {
      const row = document.createElement("div");
      row.textContent = `${p.show.name} · ${clockText(p.t / 60)} · ${rhoText(p.rho)} ${whereText(p.x, p.y)}`;
      details.append(row);
    }
    box.append(details);
  }
  const change = ev.routes.filter(r => r.delayChange).sort((a, b) => Math.abs(b.delayChange) - Math.abs(a.delayChange))[0];
  $("routeChange").hidden = !change;
  if (change) {
    const diff = change.delayChange;
    $("routeChange").textContent = waveName(ev, change.flow) + " · " + (diff < 0
      ? L(`${delayTime(-diff)} less delay per arrival`, `${delayTime(-diff)} minder vertraging per aankomst`)
      : L(`${delayTime(diff)} more delay per arrival`, `${delayTime(diff)} meer vertraging per aankomst`));
  }
}

// Ids can be reused after undo. A moved, split, widened or redirected path
// must not inherit the measurements of the old one.
function pathSignature(net, e) {
  const [a, b] = edgeEnds(net, e);
  return JSON.stringify([a.x, a.y, b.x, b.y, e.kind, e.oneway, !!e.divided, e.shift, !!e.sign,
    a.plaza, b.plaza, a.dose, b.dose]);
}

// Compare the previous and current busiest patches without mixing bridge
// traffic with people beneath it. Each number is the peak of any 2 m cell
// in the same 6 x 6 m patch, never a sum of peaks at different times.
function patchPeak(cells, key) {
  let top = 0;
  for (const x of [-1, 0, 1]) for (const y of [-1000, 0, 1000])
    top = Math.max(top, cells.get(key + x + y)?.[0] || 0);
  return top;
}

function pressureChange(previous, cells, peak, current) {
  if (!previous || !cells || !peak.rho || previous.key == null || peak.key == null) return null;
  const was = previous.rho, now = peak.rho;
  const here = patchPeak(current, previous.key), there = patchPeak(cells, peak.key);
  // Two equal maxima on the new run don't mean the old hotspot moved.
  const apart = Math.max(Math.abs(peak.x - previous.x), Math.abs(peak.y - previous.y)) >= 6
    || Math.floor(previous.key / 500000) !== Math.floor(peak.key / 500000);
  return { was, now, here, there, moved: apart && here < now && there < was };
}

function rememberPaths(ev) {
  // Save two labels and a few numbers, not a second replay. An interrupted
  // evening isn't comparable. Closing the same replay must not replace it.
  if (game.peaks !== ev.cellPeak) {
    const old = game.lastHotspot, p = ev.peak;
    const complete = ev.done && p.rho > 0;
    const scale = ev.terrain.crowdScale || 1;
    const next = complete ? { id: ev.terrain.id, seed: ev.seed, scale, key: p.key, x: p.x, y: p.y, rho: p.rho,
      place: whereAt(p.x, p.y)[0], time: clockText(p.t / 60) } : null;
    if (next && game.peaks && old?.id === next.id && old.seed === next.seed && (old.scale || 1) === next.scale) {
      const change = pressureChange(old, game.peaks, p, ev.cellPeak);
      if (change) ev.hotspots = { ...change, old, next };
    }
    game.lastHotspot = next;
  }
  game.peaks = ev.cellPeak;
  game.previousPaths = new Map();
  for (const e of ev.net.edges.values()) {
    if (e.kind === "service") continue;
    game.previousPaths.set(e.id, { key: pathSignature(ev.net, e), count: ev.edgeUse.get(e.id) || 0 });
  }
  matchPreviousPaths();
}

function matchPreviousPaths() {
  const paths = new Map();
  if (game.previousPaths) for (const e of game.net.edges.values()) {
    const old = game.previousPaths.get(e.id);
    if (old && old.key === pathSignature(game.net, e)) paths.set(e.id, old.count);
  }
  game.pathCounts = paths;
  $("lastUse").hidden = !paths.size;
  if (!paths.size) $("lastUse").setAttribute("aria-pressed", "false");
}

function drawPreviousPaths() {
  if ($("lastUse").getAttribute("aria-pressed") !== "true") return;
  const top = Math.max(1, ...game.pathCounts.values());
  for (const [id, n] of game.pathCounts) {
    const [a, b] = edgeEnds(game.net, game.net.edges.get(id));
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
    markLine([[a.x, a.y], [b.x, b.y]], ink(n ? "#115c78" : "#696b70", 2 + 5 * n / top, n ? "" : "4 5"));
    // Let placeLabels test the actual text against signs and other numbers, not just the midpoints.
    markNote(heads(n), x, y, { prio: 0 });
  }
}

function drawAidRoute(incident) {
  const points = incident.aidPath.map(([x, y]) => onScreen(x, y)).filter(Boolean);
  if (points.length < 2) return;
  const d = "M" + points.map(onPage).join("L");
  marked.out.push(`<path d="${d}" ${ink("#fff", 6)}/><path d="${d}" ${ink("#087a65", 4, "8 4")}/>`);
}
