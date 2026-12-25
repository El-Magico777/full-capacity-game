// What the view fetches, in the order in which a player needs it. The view waits only for its models (kit.js, props.js,
// the list of trees). All else waits its turn here, so that it does not hold up the models on a slow connection.
import { fetchOk } from "../view3d/glb.js";

// The pictures of what stands on the site, then the people (visible immediately on the title backdrop and every evening),
// then the ground scans (which look right from afar without them), and last what only shows from close by.
export const TURN = { site: 0, people: 1, ground: 2, near: 3 };
const CONCURRENCY = 4, TIMEOUT = 8000, RETRY_DELAY = 5000, MAX_BG_RETRIES = 4;
const waiting = [[], [], [], []], failed = [];
let turn = -1, redraw = () => {}, retrying = false, retryTimer = null;

async function runPool(list) {
  let i = 0;
  const worker = async () => { while (i < list.length) await list[i++](); };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, list.length) }, worker));
}
function scheduleRetry() {
  if (retrying || !failed.length || retryTimer) return;
  if (failed.every(item => item.tries >= MAX_BG_RETRIES)) return;
  retryTimer = setTimeout(() => { retryTimer = null; retryFailed(); }, RETRY_DELAY);
}
async function retryFailed() {
  if (retrying || !failed.length) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  retrying = true;
  const batch = failed.splice(0, failed.length);
  try { await runPool(batch.map(item => () => item.run(true))); } finally { retrying = false; }
  if (failed.length) scheduleRetry();
}
if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    clearTimeout(retryTimer); retryTimer = null;
    for (const item of failed) item.tries = 0;
    retryFailed();
  });
}

// Runs job, which gives a promise, as soon as everything of the earlier turns is in.
export function later(when, job) {
  const item = { tries: 0, run: null };
  item.run = (isRetry = false) => job().then(() => redraw(), e => {
    console.error("A file of the 3D view did not load:", e);
    if (isRetry) item.tries++;
    failed.push(item);
    scheduleRetry();
  });
  if (when <= turn) item.run(); else waiting[when].push(item.run);
}
// The view stands: fetch the rest. drawAgain runs whenever something came in.
export async function fetchRest(drawAgain) {
  redraw = drawAgain;
  for (turn = 0; turn < waiting.length; turn++) {
    while (waiting[turn].length) {
      const batch = waiting[turn].splice(0, waiting[turn].length);
      await runPool(batch);
    }
  }
  turn = waiting.length;
  if (failed.length) scheduleRetry();
}
// A picture as it was made, unpacked beside the page: colours as they are in the file, also where it is see-through.
export const pixels = async (url, flip = false) => {
  const blob = await fetchOk(url, { retries: 1, timeout: TIMEOUT, kind: "blob", retryTimeout: false });
  return createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none", imageOrientation: flip ? "flipY" : "from-image" });
};
// Gives texture its picture. Until that is in, the texture is black and see-through.
export function picture(texture, url, when = TURN.site) {
  later(when, async () => {
    texture.image = await pixels(url, texture.flipY);   // WebGL does not turn such a picture over itself
    texture.needsUpdate = true;
  });
  return texture;
}
