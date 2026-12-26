// Both 3D views use the same height for the bridge, the walkers and recorded attempts.
import * as THREE from "../../vendor/three.module.min.js";

export const DECK = 2.6, RAMP = 6;
const STEPS = 15;
const run = length => Math.min(RAMP, length / 3);

export function deckHeight(t, length, stairs = false) {
  const part = Math.min(1, Math.max(0, Math.min(t * length, (1 - t) * length) / run(length)));
  return DECK * (stairs ? Math.ceil(part * STEPS) / STEPS : part);
}

// One flight, facing along +x. The ramp below supports the treads and the handrails.
// Yellow strips mark the first and last steps even from the planning view.
export function stairFlight(P, width, length) {
  const flight = new THREE.Group(), depth = run(length) / STEPS, rise = DECK / STEPS, half = width / 2 - 0.06;
  for (let i = 0; i < STEPS; i++) {
    const x = i * depth, y = 0.055 + (i + 1) * rise, end = i === 0 || i === STEPS - 1;
    flight.add(P.box(P.M.steel, x, y - rise - 0.01, -half, x + depth, y, half));
    flight.add(P.box(end ? P.M.yellow : P.M.white, x, y, -half, x + depth * (end ? 0.9 : 0.17), y + 0.012, half, false));
  }
  return flight;
}
