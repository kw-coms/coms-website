import type { useHomeData } from '../../kit/useHomeData'

/** True when the home has data for the sheet's revision, notes and photo cell; with none, that cell is not a region at all. */
export const hasNotes = (b: ReturnType<typeof useHomeData>['blocks']) => Boolean(b.cohorts || b.records || b.hackathon || b.notices || b.albums)
