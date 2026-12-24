// The master sheet: one large drawing, four columns by two rows of regions, the route snaking across the top row and back along the
// bottom one. Route order is reading order and every step moves to a neighbouring region, so the camera never has to cross a third one. Sizes here are only the nominal layout used before
// anything is measured (the key plan on a phone, the first paint); on a wide screen the camera reads the real boxes from the DOM.

export const REGIONS = [
  { id: 'bp-cover', no: 'A-00', label: '표지', col: 1, row: 1 },
  { id: 'bp-now', no: 'A-01', label: '지금', col: 2, row: 1 },
  { id: 'bp-club', no: 'A-02', label: '활동', col: 3, row: 1 },
  { id: 'bp-apps', no: 'A-03', label: '작품', col: 4, row: 1 },
  { id: 'bp-try', no: 'A-04', label: '채점', col: 4, row: 2 },
  { id: 'bp-learn', no: 'A-05', label: '배울 것', col: 3, row: 2 },
  { id: 'bp-join', no: 'A-06', label: '가입', col: 2, row: 2 },
] as const

/** The eighth cell, under the cover: revision history, notes and reference photos. A region only when the home has that data. */
export const NOTES_REGION = { id: 'bp-notes', no: 'A-07', label: '개정', col: 1, row: 2 } as const
export type Region = (typeof REGIONS)[number] | typeof NOTES_REGION
export const regionsFor = (notes: boolean): readonly Region[] => (notes ? [...REGIONS, NOTES_REGION] : REGIONS)

export type Rect = { x: number; y: number; w: number; h: number }
export type Geo = { W: number; H: number; rects: Rect[] }

const PAD = 130
const GAP = 90
const COL = 1240
const ROWS = [720, 640]

export const NOMINAL: Geo = {
  W: PAD * 2 + COL * 4 + GAP * 3,
  H: PAD * 2 + ROWS[0] + ROWS[1] + GAP,
  rects: [...REGIONS, NOTES_REGION].map((r) => ({
    x: PAD + (r.col - 1) * (COL + GAP),
    y: PAD + ROWS.slice(0, r.row - 1).reduce((n, h) => n + h + GAP, 0),
    w: COL,
    h: ROWS[r.row - 1],
  })),
}

const LETTERS = 'ABCDEFGH'
/** Grid reference of a rectangle on the master sheet: columns A-H across, rows 1-8 down (for example "B2-C4"). */
export function refOf(r: Rect, g: Geo) {
  const col = (x: number) => LETTERS[Math.min(7, Math.max(0, Math.floor((x / g.W) * 8)))]
  const row = (y: number) => Math.min(8, Math.max(0, Math.floor((y / g.H) * 8))) + 1
  const a = `${col(r.x + 1)}${row(r.y + 1)}`
  const b = `${col(r.x + r.w - 1)}${row(r.y + r.h - 1)}`
  return a === b ? a : `${a}–${b}`
}

/** The camera that frames a rectangle in a viewport of vw by vh: centre and scale. */
export function fit(r: Rect, vw: number, vh: number) {
  return { cx: r.x + r.w / 2, cy: r.y + r.h / 2, s: Math.min((vw * 0.92) / r.w, (vh * 0.9) / r.h, 1.4) }
}

/** The date a drawing is made: today in Seoul, as printed in a title block. */
export const todayText = () => new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Seoul' }).format(new Date()).replace(/\.\s*/g, '.').replace(/\.$/, '')
