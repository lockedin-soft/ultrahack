export type Pt = [number, number];
/** [west lon, east lon, south lat, north lat]. */
export type LonLatBox = [number, number, number, number];
/** The map centre and the MapLibre zoom level. */
export interface Camera { lng: number; lat: number; zoom: number }
/** Space in px that a fitted view keeps free at each edge of the map. */
export interface Inset { top: number; right: number; bottom: number; left: number }

/** MapLibre tile size: at zoom z the world is TILE · 2^z px wide. */
const TILE = 512;
const MAX_LAT = 85.051129;
const EARTH_CIRCUMFERENCE_M = 40_075_016.686;
const rad = Math.PI / 180;

/** World coordinates from 0 to 1: x from the antimeridian eastwards, y from the north edge southwards. */
const worldX = (lng: number) => (lng + 180) / 360;
const worldY = (lat: number) => {
  const s = Math.sin(Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * rad);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};
const lngOf = (x: number) => x * 360 - 180;
const latOf = (y: number) => (2 * Math.atan(Math.exp(Math.PI * (1 - 2 * y))) - Math.PI / 2) / rad;
const worldSize = (zoom: number) => TILE * 2 ** zoom;

/** The point in px from the top-left corner of a W × H map, as map.project() gives it. */
export function toScreen(cam: Camera, W: number, H: number, [lng, lat]: Pt): Pt {
  const ws = worldSize(cam.zoom);
  return [(worldX(lng) - worldX(cam.lng)) * ws + W / 2, (worldY(lat) - worldY(cam.lat)) * ws + H / 2];
}

/** The [lon, lat] at a point in px of a W × H map, as map.unproject() gives it. */
export function fromScreen(cam: Camera, W: number, H: number, [x, y]: Pt): Pt {
  const ws = worldSize(cam.zoom);
  return [lngOf(worldX(cam.lng) + (x - W / 2) / ws), latOf(worldY(cam.lat) + (y - H / 2) / ws)];
}

/** The camera that shows the whole box in a W × H map with the inset kept free, as map.cameraForBounds() gives it. */
export function fitCamera([w, e, s, n]: LonLatBox, W: number, H: number, inset: Inset): Camera {
  const x0 = worldX(w), x1 = worldX(e), y0 = worldY(n), y1 = worldY(s);
  const ws = Math.min((W - inset.left - inset.right) / (x1 - x0), (H - inset.top - inset.bottom) / (y1 - y0));
  // The box centre goes to the centre of the free area, not of the map.
  const cx = (x0 + x1) / 2 - (inset.left - inset.right) / 2 / ws, cy = (y0 + y1) / 2 - (inset.top - inset.bottom) / 2 / ws;
  return { lng: lngOf(cx), lat: latOf(cy), zoom: Math.log2(ws / TILE) };
}

/** Screen px per km at the camera centre. */
export function pxPerKm(cam: Camera): number {
  return worldSize(cam.zoom) * 1000 / (EARTH_CIRCUMFERENCE_M * Math.cos(cam.lat * rad));
}
