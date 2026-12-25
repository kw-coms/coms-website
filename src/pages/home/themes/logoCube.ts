// The club's logo is a cube: C in front (the club), S on top (study), M on the right (what members make). The terminal and the
// blueprint one-screen homes both draw it, each in its own way; how it stands and turns is the same.

export type Face = 'C' | 'S' | 'M'

/** Group of the one-screen home -> its face. */
export const FACE: Record<string, Face> = { about: 'C', activities: 'S', projects: 'M' }
/** Faces by the axis they stand on: x, y, z. */
export const FACES: Face[] = ['M', 'S', 'C']
/** Yaw and pitch of the logo: all three faces the same size. */
export const HOME = [-Math.PI / 4, 0.6155]
const POSE: Record<Face, number[]> = { C: [-0.3, 0.26], M: [-1.27, 0.26], S: [-0.3, 1.2] }

/** The cube's turning: it eases from `from` to its resting pose, sways, follows the pointer, and holds a wanted face to the front. */
export function createTurn(from: number[], wanted: () => Face | null, resting: () => Face | null = () => null) {
  let [yaw, pitch] = from
  const tilt = { x: 0, y: 0 }
  const onMove = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    tilt.x = (event.clientX / window.innerWidth) * 2 - 1
    tilt.y = (event.clientY / window.innerHeight) * 2 - 1
  }
  window.addEventListener('pointermove', onMove, { passive: true })
  return {
    pose: () => [yaw, pitch],
    rest: () => { [yaw, pitch] = HOME },
    step(t: number, dt: number) {
      const face = wanted()
      const rest = resting()
      const [restYaw, restPitch] = rest ? POSE[rest] : HOME
      const to = face ? POSE[face] : [restYaw + Math.sin(t / 1900) * 0.16 + tilt.x * 0.35, restPitch + Math.sin(t / 2700) * 0.07 + tilt.y * 0.25]
      const ease = 1 - Math.exp(-dt * 3.4)
      yaw += (to[0] - yaw) * ease
      pitch += (to[1] - pitch) * ease
    },
    dispose: () => window.removeEventListener('pointermove', onMove),
  }
}
