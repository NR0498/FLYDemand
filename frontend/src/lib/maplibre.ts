// MapLibre 6 locates its Web Worker at runtime relative to its own module URL. Vite
// pre-bundles (dev) and re-chunks (build) the library, so that file never exists, and Vite's
// dev server injects its HMR client into worker modules, which crashes them. Either way every
// GeoJSON layer silently never loads. The worker is self-contained, so we serve an untouched
// copy from public/ (scripts/copy-maplibre-worker.mjs) and point MapLibre at it.
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

maplibregl.setWorkerUrl(new URL("/vendor/maplibre-gl-worker.mjs", window.location.origin).href);
// Keep the shared worker pool alive across map teardown. Without this, React StrictMode's
// dev double-mount removes the first map, terminates the pool, and the second map talks to a
// dead worker. In production it also avoids re-spawning workers when navigating between maps.
maplibregl.prewarm();

export default maplibregl;
