// Copy MapLibre's self-contained Web Worker into public/ so it is served byte-for-byte.
// (Vite's dev server injects its HMR client into worker modules, which crashes the worker.)
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const src = join(dirname(require.resolve("maplibre-gl/package.json")), "dist", "maplibre-gl-worker.mjs");
mkdirSync("public/vendor", { recursive: true });
copyFileSync(src, "public/vendor/maplibre-gl-worker.mjs");
console.log("maplibre worker -> public/vendor/maplibre-gl-worker.mjs");
