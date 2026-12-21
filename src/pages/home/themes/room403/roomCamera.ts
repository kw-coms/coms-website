import { ROUTE, ROUTE_AT, STATION_WAYPOINT, WORLD_H, WORLD_W, type Cam } from './roomGeometry'

// The camera that walks the room. Scroll position (in viewport heights) picks a point on the route: between two stops the view rides
// from one to the other, pulling back a little in the middle of a ride (a change of scale, not only a slide), then rests while the
// scroll continues. The page reads this once per frame and writes one transform per layer.

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
export const smooth = (v: number) => v * v * (3 - 2 * v)

/** World units are px at the base view of 1440 x 900; this keeps the drawing's height filling the stage on every viewport. */
export function baseScale(vw: number, vh: number) {
  return clamp(Math.max(vh / 1000, Math.min(vh / 900, vw / 1440)), 0.5, 1.6)
}
/** On small viewports the stops are framed tighter so text stays readable. */
const boost = (s0: number) => clamp(0.92 / s0, 1, 1.3)

export type CamAt = { cam: Cam; station: number; waypoint: number; riding: boolean }

/** The view at scroll position `t` (viewport heights from the start of the track). */
export function camAt(t: number): CamAt {
  const tt = clamp(t, 0, ROUTE_AT.total)
  let i = ROUTE.length - 1
  for (let k = 0; k < ROUTE.length; k++) {
    if (tt < ROUTE_AT.starts[k] + ROUTE[k].ride + ROUTE[k].hold) { i = k; break }
  }
  const w = ROUTE[i]
  const local = tt - ROUTE_AT.starts[i]
  if (i === 0 || local >= w.ride) return { cam: w.cam, station: w.st, waypoint: i, riding: false }
  const prev = ROUTE[i - 1]
  const e = smooth(local / w.ride)
  const dip = prev.st === w.st ? 0 : 0.17
  const cam: Cam = {
    x: prev.cam.x + (w.cam.x - prev.cam.x) * e,
    y: prev.cam.y + (w.cam.y - prev.cam.y) * e,
    z: (prev.cam.z + (w.cam.z - prev.cam.z) * e) * (1 - dip * Math.sin(Math.PI * e)),
  }
  return { cam, station: e < 0.5 ? prev.st : w.st, waypoint: i, riding: true }
}

/** World span of the opening (wall text on the left to the plate on the right) and its middle. */
const DOOR_SPAN = 1400
const DOOR_MID = 817

export type View = { u: number; tx: number; ty: number }

/** Where world (0,0) lands in the stage, and css px per world unit, for a camera on a viewport. Never shows beyond the room. */
export function viewFor(cam: Cam, vw: number, vh: number, extraZoom = 1): View {
  const s0 = baseScale(vw, vh)
  let u = s0 * cam.z * boost(s0) * extraZoom
  // The opening spans the wall text to the room plate (world DOOR_SPAN, centred on DOOR_MID). Below the base width that is wider than the screen,
  // so near the first stop the view backs off just enough to keep both ends inside it; the weight fades out as the camera leaves the door.
  const near = 1 - smooth(clamp((cam.x - ROUTE[0].cam.x) / 700))
  let camX = cam.x
  if (near > 0) {
    u = u * (1 - near) + Math.min(u, (vw - 48) / DOOR_SPAN) * near
    camX = cam.x + (DOOR_MID - ROUTE[0].cam.x) * near
  }
  const hw = vw / (2 * u)
  const hh = vh / (2 * u)
  const cx = hw * 2 >= WORLD_W ? WORLD_W / 2 : clamp(camX, hw, WORLD_W - hw)
  const cy = hh * 2 >= WORLD_H ? WORLD_H / 2 : clamp(cam.y, hh, WORLD_H - hh)
  return { u, tx: vw / 2 - cx * u, ty: vh / 2 - cy * u }
}

/** Scroll position (in viewport heights) that lands on a station: the middle of its rest. The door is the very start. */
export function stationAt(station: number) {
  if (station === 0) return 0
  const i = STATION_WAYPOINT[station]
  return ROUTE_AT.starts[i] + ROUTE[i].ride + ROUTE[i].hold * 0.5
}
