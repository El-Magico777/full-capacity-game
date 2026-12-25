"use strict";

// Starts the game: applies the stored settings, loads the 3D view and opens the first screen.

// ?look=classic draws the game with the earlier, simpler look (src/view3d/); everything else stays the same
import(new URL(new URLSearchParams(location.search).get("look") === "classic" ? "src/view3d/view3d.js" : "src/view3d-real/view3d.js", document.baseURI).href).then(m => { view3d.api = m.default; showView(); });
setTrails(store.get("cc2-trails", false));
showSound();
setSpeed(store.get("cc2-pace", "auto"));
game.shape = store.get("cc2-shape", "recht");
game.dose = store.get("cc2-dose", 150);

refit();
// ?terrein=<id> opens that terrain straight away; otherwise the game starts on the title screen
{
  const wanted = new URLSearchParams(location.search).get("terrein"), i = TERRAINS.findIndex(t => t.id === wanted);
  // a challenge in the link opens as soon as builder.js is there; the title screen would only flash before it
  if (i >= 0) openTerrain(i); else if (!location.hash.startsWith("#challenge=")) openTitle();
}
requestAnimationFrame(now => { game.last = now; frame(now); });
