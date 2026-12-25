import type { Face } from '../logoCube'

// The outlines of the logo's three letters on a face one unit wide, measured from src/assets/logos/COMs_logo_vec.svg (x right, y down).
export const LETTER: Record<Face, [number, number][]> = {
  C: [[0, 0], [1, 0], [1, 0.23], [0.21, 0.23], [0.21, 0.76], [1, 0.76], [1, 1], [0, 1]],
  S: [[0, 0], [1, 0], [1, 0.2], [0.2, 0.2], [0.2, 0.4], [1, 0.4], [1, 1], [0, 1], [0, 0.8], [0.8, 0.8], [0.8, 0.6], [0, 0.6]],
  M: [[0, 0], [1, 0], [1, 1], [0.79, 1], [0.79, 0.2], [0.6, 0.2], [0.6, 1], [0.39, 1], [0.39, 0.2], [0.2, 0.2], [0.2, 1], [0, 1]],
}
