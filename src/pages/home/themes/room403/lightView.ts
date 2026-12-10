/** Written by the page's scroll loop and pointer handler, read by the draw. */
export type LightView = {
  cam: number
  vw: number
  vh: number
  /** Where the focus sits across the viewport, 0..1. */
  focus: number
  px: number
  py: number
  monitor: { x: number; y: number; w: number; h: number } | null
  dark: boolean
}
export const newView = (): LightView => ({ cam: 0, vw: 1440, vh: 900, focus: 0.7, px: 0.5, py: 0.5, monitor: null, dark: true })

