// What the view fetches, in the order in which a player needs it. The view waits only for its models (kit.js, props.js,
// the list of trees). All else waits its turn here, so that it does not hold up the models on a slow connection.

// the pictures of what stands on the site, then the ground, which looks right from afar without its scans, then the people,
// whom a player meets when the first evening starts, and last what only shows from close by
export const TURN = { site: 0, ground: 1, people: 2, near: 3 };
const waiting = [[], [], [], []];
let turn = -1, redraw = () => {};
// Runs job, which gives a promise, as soon as everything of the earlier turns is in.
export function later(when, job) {
  const run = () => job().then(() => redraw(), e => console.error("A file of the 3D view did not load:", e));
  if (when <= turn) run(); else waiting[when].push(run);
}
// The view stands: fetch the rest. drawAgain runs whenever something came in.
export async function fetchRest(drawAgain) {
  redraw = drawAgain;
  for (turn = 0; turn < waiting.length; turn++) await Promise.all(waiting[turn].map(run => run()));
}
// A picture as it was made, unpacked beside the page: colours as they are in the file, also where it is see-through.
export const pixels = async (url, flip = false) => createImageBitmap(await (await fetch(url)).blob(),
  { colorSpaceConversion: "none", premultiplyAlpha: "none", imageOrientation: flip ? "flipY" : "from-image" });
// Gives texture its picture. Until that is in, the texture is black and see-through.
export function picture(texture, url, when = TURN.site) {
  later(when, async () => {
    texture.image = await pixels(url, texture.flipY);   // WebGL does not turn such a picture over itself
    texture.needsUpdate = true;
  });
  return texture;
}
