"use strict";

// Starts the game: applies the stored settings, loads the 3D view and opens the first screen.

function showViewError() {
  if ($("v3error")) return;
  const box = document.createElement("div");
  box.id = "v3error";
  box.className = "panel";
  box.setAttribute("role", "alert");
  box.style.cssText = "position:fixed;top:72px;right:24px;z-index:60;max-width:340px;padding:18px 20px;pointer-events:auto";
  const msg = document.createElement("p");
  msg.style.margin = "0";
  msg.textContent = L("The 3D view could not load. Check your connection and try again.");
  const btn = document.createElement("button");
  btn.id = "v3retry";
  btn.className = "btn primary";
  btn.textContent = L("Retry");
  btn.onclick = () => location.reload();
  box.append(msg, btn);
  document.body.append(box);
}

// ?look=classic draws the game with the earlier, simpler look (src/view3d/); everything else stays the same
import(new URL(new URLSearchParams(location.search).get("look") === "classic" ? "src/view3d/view3d.js" : "src/view3d-real/view3d.js", document.baseURI).href)
  .then(m => { view3d.api = m.default; showView(); }, err => { console.error("The 3D view did not load:", err); showViewError(); });
setupHud();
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
  if (!location.hash.startsWith("#challenge=")) {
    if (i >= 0) openTerrain(i); else openTitle();
  }
}
requestAnimationFrame(now => { game.last = now; frame(now); });
