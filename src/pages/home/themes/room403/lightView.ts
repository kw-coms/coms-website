/** Written by the page's scroll loop and pointer handler, read by the light canvas. */
export type LightView = {
  /** Css px per world unit, and where world (0,0) sits in the stage (css px). */
  u: number
  tx: number
  ty: number
  vw: number
  vh: number
  px: number
  py: number
  /** Counts up each time the camera arrives at a station; `arriveAt` is which one. The lamp there flares. */
  arrive: number
  arriveAt: number
  dark: boolean
}
export const newView = (): LightView => ({ u: 1, tx: 0, ty: 0, vw: 1440, vh: 900, px: 0.5, py: 0.5, arrive: 0, arriveAt: 0, dark: true })
