// Where things are in the room, in world units (1 unit = 1 css px at the base view of 1440 x 900). The drawing, the light, the page
// content and the camera route all read these numbers, so a thing the drawing shows is the thing the content sits on.
// The room is one wall developed into a strip of seven 1200-wide segments after a lead-in of wall, 1000 units tall.

export const SEG_W = 1200
export const SEG_COUNT = 7
/** Wall left of the door, so the opening can set its text on the wall and the door in the right of the first view. */
export const LEAD = 400
export const WORLD_W = LEAD + SEG_COUNT * SEG_W
export const WORLD_H = 1000
/** World x of a segment-local x. */
export const segX = (seg: number, x: number) => LEAD + seg * SEG_W + x

/** Where each light sits (segment-local x, y), and what kind it is. The canvas reads this to place its cones. */
export type LampSpec = { seg: number; x: number; y: number; kind: 'cone' | 'glow'; w: number; len: number }
export const LAMPS: LampSpec[] = [
  { seg: 0, x: 130, y: 330, kind: 'glow', w: 1100, len: 520 },
  { seg: 1, x: 600, y: 134, kind: 'cone', w: 620, len: 700 },
  { seg: 2, x: 690, y: 250, kind: 'cone', w: 520, len: 620 },
  { seg: 3, x: 610, y: 200, kind: 'glow', w: 1000, len: 520 },
  { seg: 4, x: 1140, y: 290, kind: 'cone', w: 900, len: 560 },
  { seg: 5, x: 1045, y: 250, kind: 'cone', w: 460, len: 600 },
  { seg: 6, x: 1000, y: 330, kind: 'glow', w: 560, len: 520 },
]
/** Window rectangles that let daylight in (segment-local), for the light-mode canvas. */
export const WINDOWS = [{ seg: 2, x: 700, y: 150, w: 380, h: 320 }]

/** Where the content of each station sits in the room (world units, top-left and width). */
export const PLACE = {
  door: { x: 120, y: 190, w: 840 },
  now: { x: segX(1, 222), y: 208, w: 766, h: 380 },
  term: { x: segX(2, 100), y: 100, w: 550, h: 330 },
  works: { x: segX(3, 60), y: 108, w: 1070, h: 130 },
  try: { x: segX(4, 40), y: 190, w: 240 },
  monitor: { x: segX(4, 300), y: 100, w: 800 },
  learn: { x: segX(5, 20), y: 96, w: 860 },
  join: { x: segX(6, 790), y: 110, w: 390 },
}
/** The three monitors of the shelf: each project sits on one screen (segment-local, drawn by the same numbers). */
export const SCREENS = [0, 1, 2].map((k) => ({ x: segX(3, 60 + k * 365), y: 262, w: 350, h: 250 }))

export type Cam = { x: number; y: number; z: number }
export type Waypoint = {
  /** Station index (0 door .. 6 join). */
  st: number
  cam: Cam
  /** Scroll length of the ride that arrives here, in viewport heights. */
  ride: number
  /** Scroll length spent resting here, in viewport heights. */
  hold: number
}
/** The route: where the view rests, in order. Stage 4 has two stops, arriving at the desk and pushing in on the monitor. */
export const ROUTE: Waypoint[] = [
  { st: 0, cam: { x: 800, y: 470, z: 1 }, ride: 0, hold: 0.25 },
  { st: 1, cam: { x: segX(1, 605), y: 400, z: 1.32 }, ride: 1, hold: 0.45 },
  { st: 2, cam: { x: segX(2, 530), y: 380, z: 1.14 }, ride: 1, hold: 0.45 },
  { st: 3, cam: { x: segX(3, 600), y: 400, z: 1.2 }, ride: 1, hold: 0.45 },
  { st: 4, cam: { x: segX(4, 640), y: 440, z: 1 }, ride: 1, hold: 0.15 },
  { st: 4, cam: { x: segX(4, 700), y: 352, z: 1.36 }, ride: 0.6, hold: 1.1 },
  { st: 5, cam: { x: segX(5, 450), y: 430, z: 1.1 }, ride: 1.1, hold: 0.45 },
  { st: 6, cam: { x: segX(6, 780), y: 430, z: 1.14 }, ride: 1, hold: 0.6 },
]

/** Start of each waypoint's ride, in viewport heights; `ends[i]` is where its rest ends. */
export const ROUTE_AT = (() => {
  const starts: number[] = []
  let at = 0
  for (const w of ROUTE) { starts.push(at); at += w.ride + w.hold }
  return { starts, total: at }
})()

/** The waypoint to land on for each station (the last stop of a station that has two). */
export const STATION_WAYPOINT = [0, 1, 2, 3, 5, 6, 7]
