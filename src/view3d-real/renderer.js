// The renderer, and the quality that fits this computer. A module of its own, which view3d.js imports first: it needs no
// models, so it starts the video card while those are still on their way.
import * as THREE from "../../vendor/three.module.min.js";
import { fitting } from "./quality.js";

export const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true, powerPreference: "high-performance" });
// what the player chose, or "auto": what fits this computer, and a step lower when it turns out too slow
export const chosen = store.get("cc2-3d-quality", "auto"), fits = chosen === "auto" ? fitting(renderer) : chosen;
