import { studyMap } from './summaries'

/** What a pane of the phone study shelf shows: at most this many tracks, then one link naming the rest. */
export const PANE_MAX = 6

export type PaneTrack = { id: string; title: string; chapters: number; after: string[] }
export type StudyPane = { id: string; title: string; total: number; shown: PaneTrack[] }

/** One pane per field of the roadmap (기초·도구, 개발, 보안, ...). `tracks` is the kit's track list; a field with none of them is skipped. */
export function studyPanes(tracks: { id: string; title: string; chapters: number }[]): StudyPane[] {
  const map = studyMap()
  const byId = new Map(tracks.map((t) => [t.id, t]))
  return map.groups
    .map((g) => {
      const rows = g.courses.flatMap((id, k) => {
        const t = byId.get(id)
        if (!t) return []
        // The row above already says "take this first" for the course listed right before it: name only the others.
        const after = map.edges.filter((e) => e.to === id && e.from !== g.courses[k - 1]).map((e) => byId.get(e.from)?.title).filter((x): x is string => Boolean(x))
        return [{ id, title: t.title, chapters: t.chapters, after }]
      })
      return { id: g.id, title: g.title, total: rows.length, shown: rows.slice(0, PANE_MAX) }
    })
    .filter((p) => p.total > 0)
}
