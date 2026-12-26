"use strict";

// Counts how the game is played: which sites are opened, how evenings end and where a visit stops. Nothing in it says who
// plays: no name, no address, and a number for the visit that is made anew each time and never stored.
// stats/ holds what receives it. Without an address in index.html (stats-url) nothing leaves the browser.
const playStats = (() => {
  const url = document.querySelector('meta[name="stats-url"]').content;
  const local = address => /^(localhost|127\.0\.0\.1|)$/.test(new URL(address, location.href).hostname);
  // a developer's own copy only counts to a developer's own receiver
  const able = !!url && (local(url) || !local(location.href)) && !navigator.globalPrivacyControl && navigator.doNotTrack !== "1";
  const visit = { v: 1, visit: Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, "0")).join(""),
    lang: LANG, touch: matchMedia("(pointer: coarse)").matches, width: Math.round(innerWidth / 100) * 100, load: null, site: null };
  let plays = [], seen = 0, since = document.hidden ? null : performance.now();
  const started = new Set(), on = () => able && !challenge && store.get("cc2-stats", true);   // a challenge is not counted

  const passedSites = () => TERRAINS.filter(t => record(t.id).passed).length;
  function send() {
    if (!on()) { plays = []; return; }
    const seconds = Math.round((seen + (since === null ? 0 : performance.now() - since)) / 1000);
    if (navigator.sendBeacon(url, JSON.stringify({ ...visit, seconds, passed: passedSites(), plays }))) plays = [];
  }
  // A site a player made themselves only counts as one: its name and what is on it are theirs.
  function add(kind, terrain, more) {
    if (!on()) return;
    visit.site = terrain.custom ? "custom" : terrain.id;
    plays.push({ kind, site: visit.site, ...more });
    if (plays.length > 20) plays.shift();
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { if (since !== null) seen += performance.now() - since; since = null; send(); }
    else since = performance.now();
  });
  // how long it took until the 3D view was there
  const loading = setInterval(() => {
    const canvas = document.querySelector("#v3 canvas");
    if (!canvas || canvas.classList.contains("waiting") || !view3d.api) return;
    clearInterval(loading);
    visit.load = Math.round(performance.now()); send();
  }, 200);

  return {
    able, on,
    turn(to) { store.set("cc2-stats", to); if (to) send(); else plays = []; },
    open(terrain) { add("open", terrain, { first: !terrain.custom && !record(terrain.id).tries.length }); },
    start(terrain, scale, part) {
      if (!on()) return;   // a challenge must not use up the first campaign start on this site
      const first = !terrain.custom && !started.has(terrain.id) && !record(terrain.id).tries.length;
      started.add(terrain.id);
      add("start", terrain, { first, crowd: Math.round(scale * 100), part: part !== null });
      send();
    },
    // share: how much of the goal, in percent; first: the first time this player passes the site; why: what ended it
    result(terrain, scale, result) { add("result", terrain, { crowd: Math.round(scale * 100), ...result }); send(); },
  };
})();
