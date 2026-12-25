import { getPerfState } from './perfMode'

/** Smooth for most visitors, at once for those who asked for less motion or use lite mode. */
export function scrollBehavior(): ScrollBehavior {
  return getPerfState().mode === 'lite' || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
}
