// Where things are in the drawing of the room (segment-local units, 1200 x 1000 per segment); shared by the drawing, the light and the page.

export const SEG_W = 1200
export const SEG_COUNT = 7
/** Wall left of the door, so the opening can set the door in the right half of the screen. */
export const LEAD = 400
export const WORLD_W = LEAD + SEG_COUNT * SEG_W

/** Where each light sits (segment-local x, y), and what kind it is. The canvas reads this to place its cones. */
export type LampSpec = { seg: number; x: number; y: number; kind: 'cone' | 'glow'; w: number; len: number }
export const LAMPS: LampSpec[] = [
  { seg: 0, x: 760, y: 360, kind: 'glow', w: 520, len: 520 },
  { seg: 1, x: 620, y: 134, kind: 'cone', w: 520, len: 640 },
  { seg: 2, x: 330, y: 250, kind: 'cone', w: 440, len: 580 },
  { seg: 3, x: 610, y: 340, kind: 'glow', w: 700, len: 520 },
  { seg: 4, x: 855, y: 270, kind: 'cone', w: 620, len: 600 },
  { seg: 5, x: 600, y: 270, kind: 'cone', w: 520, len: 620 },
  { seg: 6, x: 640, y: 420, kind: 'glow', w: 480, len: 520 },
]
/** Window rectangles that let daylight in (segment-local), for the light-mode canvas. */
export const WINDOWS = [{ seg: 2, x: 700, y: 150, w: 380, h: 320 }, { seg: 5, x: 40, y: 150, w: 0, h: 0 }]

