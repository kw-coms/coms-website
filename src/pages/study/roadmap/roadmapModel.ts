// Pure model of the roadmap map: course data, layout and edge paths. No React, so unit tests can run it under node.
import { STUDIES } from '../studies'
import { studyOutline } from '../studyOutline'
import { ROADMAP_EDGES, ROADMAP_FIRST_TRACK_ANGLE, ROADMAP_TRACKS } from './roadmapData'

export interface RoadmapCourse {
  id: string
  title: string
  subtitle: string
  description: string
  trackId: string
  chapters: { id: string; title: string }[]
}
export interface RoadmapPos { x: number; y: number; ang: number; r: number }
export interface RoadmapEdge { key: string; from: string; to: string; kind: 'hub' | 'root' | 'course'; cross: boolean; track: string; d: string }

export const NODE_W = 196
export const NODE_H = 54
export const TRACK_W = 196
export const TRACK_H = 56
export const CENTER_R = 66
const RX = 1.55
const RY = 1
const R_TRACK = 200
const R0 = 360
const RSTEP = 120
const radius = (depth: number) => (depth <= 2 ? R0 + (depth - 1) * RSTEP : R0 + RSTEP + (depth - 2) * 80)

/** Radii of the faint guide rings behind the map: the track ring, then one per depth. */
export const GUIDE_RADII = [R_TRACK, radius(1), radius(2), radius(3), radius(4)]
export const tracks = ROADMAP_TRACKS
export const edgeList = ROADMAP_EDGES
export const courses: Record<string, RoadmapCourse> = {}
export const trackOf: Record<string, string> = {}
for (const track of tracks) for (const id of track.courses) trackOf[id] = track.id
for (const study of STUDIES) {
  courses[study.id] = { id: study.id, title: study.title, subtitle: study.subtitle, description: study.description, trackId: trackOf[study.id], chapters: studyOutline[study.id] ?? [] }
}
export const courseIds = tracks.flatMap((track) => track.courses)
export const parentsOf = (id: string) => edgeList.filter((edge) => edge[1] === id).map((edge) => edge[0])
export const childrenOf = (id: string) => edgeList.filter((edge) => edge[0] === id).map((edge) => edge[1])
const inTrackParents = (id: string) => parentsOf(id).filter((p) => trackOf[p] === trackOf[id])

export const pos: Record<string, RoadmapPos> = {}
export const depthOf: Record<string, number> = {}

function layout() {
  const kids: Record<string, string[]> = {}
  const roots: Record<string, string[]> = {}
  for (const track of tracks) {
    roots[track.id] = track.courses.filter((id) => !inTrackParents(id).length)
    for (const id of track.courses) kids[id] = track.courses.filter((k) => inTrackParents(k)[0] === id)
    const depth = (id: string): number => (depthOf[id] ||= 1 + Math.max(0, ...inTrackParents(id).map(depth)))
    track.courses.forEach(depth)
  }
  // A course with one follower is a staircase step: it takes a little more angle so the chain does not stack.
  const leaves = (id: string): number => (kids[id].length === 1 ? leaves(kids[id][0]) + 0.8 : kids[id].length ? kids[id].reduce((sum, k) => sum + leaves(k), 0) : 1)
  const weight = (trackId: string) => (trackId === 'dev' ? 0.5 : trackId === 'security' ? 0.5 : 0.3) + Math.max(2.2, roots[trackId].reduce((sum, id) => sum + leaves(id), 0))
  const unit = 360 / tracks.reduce((sum, track) => sum + weight(track.id), 0)
  const polar = (r: number, deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180) * r * RX, Math.sin((deg * Math.PI) / 180) * r * RY]
  let angle = ROADMAP_FIRST_TRACK_ANGLE - (weight(tracks[0].id) * unit) / 2
  for (const track of tracks) {
    const a0 = angle
    const a1 = angle + weight(track.id) * unit
    angle = a1
    const mid = (a0 + a1) / 2
    const [tx, ty] = polar(R_TRACK, mid)
    pos[`track:${track.id}`] = { x: tx, y: ty, ang: mid, r: R_TRACK }
    let cur = mid - (roots[track.id].reduce((sum, id) => sum + leaves(id), 0) * unit) / 2
    const place = (id: string) => {
      const r = radius(depthOf[id])
      if (kids[id].length === 1) {
        const m = cur + unit * 0.4
        const [x, y] = polar(r, m)
        pos[id] = { x, y, ang: m, r }
        cur += unit * 0.8
        place(kids[id][0])
        return
      }
      const span = leaves(id) * unit
      const m = cur + span / 2
      const [x, y] = polar(r, m)
      pos[id] = { x, y, ang: m, r }
      if (kids[id].length) {
        const save = cur
        kids[id].forEach(place)
        cur = save + span
        const m2 = (pos[kids[id][0]].ang + pos[kids[id][kids[id].length - 1]].ang) / 2
        const [x2, y2] = polar(r, m2)
        Object.assign(pos[id], { x: x2, y: y2, ang: m2 })
      } else cur += span
    }
    roots[track.id].forEach(place)
  }
  pos.center = { x: 0, y: 0, ang: 0, r: 0 }
  return polar
}
const polar = layout()

export const sizeOf = (key: string) => (key === 'center' ? { w: CENTER_R * 2, h: CENTER_R * 2 } : key.startsWith('track:') ? { w: TRACK_W, h: TRACK_H } : { w: NODE_W, h: NODE_H })
const inside = (p: [number, number], key: string, pad: number) => {
  const s = sizeOf(key)
  const q = pos[key]
  return key === 'center' ? Math.hypot(p[0] - q.x, p[1] - q.y) < CENTER_R + pad : Math.abs(p[0] - q.x) < s.w / 2 + pad && Math.abs(p[1] - q.y) < s.h / 2 + pad
}
/** A quadratic curve from node a to node b, cut where it leaves a's box and enters b's, so arrowheads sit on the borders. */
function curve(a: string, b: string, cross: boolean) {
  const A: [number, number] = [pos[a].x, pos[a].y]
  const B: [number, number] = [pos[b].x, pos[b].y]
  let C: [number, number]
  if (cross) C = [((A[0] + B[0]) / 2) * 0.62, ((A[1] + B[1]) / 2) * 0.62]
  else if (a === 'center') C = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]
  else {
    const r = pos[a].r + (pos[b].r - pos[a].r) * 0.5
    C = polar(r, pos[b].ang)
  }
  const pts: [number, number][] = []
  for (let i = 0; i <= 40; i++) {
    const t = i / 40
    const u = 1 - t
    pts.push([u * u * A[0] + 2 * u * t * C[0] + t * t * B[0], u * u * A[1] + 2 * u * t * C[1] + t * t * B[1]])
  }
  let i = 0
  while (i < pts.length - 1 && inside(pts[i], a, 4)) i++
  let j = pts.length - 1
  while (j > i && inside(pts[j], b, 8)) j--
  return `M${pts.slice(i, j + 1).map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L')}`
}

export const edges: RoadmapEdge[] = [
  ...tracks.map((track): RoadmapEdge => ({ key: `hub:${track.id}`, from: 'center', to: `track:${track.id}`, kind: 'hub', cross: false, track: track.id, d: curve('center', `track:${track.id}`, false) })),
  ...tracks.flatMap((track) => track.courses.filter((id) => !inTrackParents(id).length).map((id): RoadmapEdge => ({ key: `root:${id}`, from: `track:${track.id}`, to: id, kind: 'root', cross: false, track: track.id, d: curve(`track:${track.id}`, id, false) }))),
  ...edgeList.map(([from, to]): RoadmapEdge => ({ key: `${from}>${to}`, from, to, kind: 'course', cross: trackOf[from] !== trackOf[to], track: trackOf[to], d: curve(from, to, trackOf[from] !== trackOf[to]) })),
]

export function bounds(keys: string[]) {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const key of keys) {
    const s = sizeOf(key)
    const p = pos[key]
    x0 = Math.min(x0, p.x - s.w / 2)
    x1 = Math.max(x1, p.x + s.w / 2)
    y0 = Math.min(y0, p.y - s.h / 2)
    y1 = Math.max(y1, p.y + s.h / 2)
  }
  return { x0, y0, x1, y1 }
}
export const allKeys = ['center', ...tracks.map((track) => `track:${track.id}`), ...courseIds]

/** Member progress: chapter ids done per course, or null for a guest (then nothing is marked as done or recommended). */
export type RoadmapProgress = Record<string, string[]> | null
export const doneCount = (progress: RoadmapProgress, id: string) => (progress ? courses[id].chapters.filter((chapter) => progress[id]?.includes(chapter.id)).length : 0)
export const totalOf = (id: string) => courses[id].chapters.length
export const percentOf = (progress: RoadmapProgress, id: string) => (totalOf(id) ? Math.round((doneCount(progress, id) / totalOf(id)) * 100) : 0)
export function overallPercent(progress: RoadmapProgress) {
  const total = courseIds.reduce((sum, id) => sum + totalOf(id), 0)
  return total ? Math.round((courseIds.reduce((sum, id) => sum + doneCount(progress, id), 0) / total) * 100) : 0
}
/** "Next up": not started, has prerequisites, and every prerequisite is finished. Never for a guest. */
export function isNextUp(progress: RoadmapProgress, id: string) {
  const before = parentsOf(id)
  return Boolean(progress) && percentOf(progress, id) === 0 && before.length > 0 && before.every((p) => percentOf(progress, p) === 100)
}
/** Every course on a path through `id`: all it needs and all it opens. */
export function chainOf(id: string) {
  const seen = new Set([id])
  const walk = (next: (course: string) => string[], from: string) => next(from).forEach((c) => { if (!seen.has(c)) { seen.add(c); walk(next, c) } })
  walk(parentsOf, id)
  walk(childrenOf, id)
  return seen
}
