import { request } from './apiClient'

/** Kinds the server accepts. CTF and ALGORITHM can be added on both sides later. */
export type RatingKind = 'UNIT'
export type RatingSummary = { average: number | null; count: number; mine: number | null }
export type RatingEntry = { id: string; average: number | null; count: number }

const path = (kind: RatingKind, id: string) => `/api/ratings/${kind}/${encodeURIComponent(id)}`

export const ratingsKey = (kind: RatingKind) => ['ratings', kind] as const
export const ratingKey = (kind: RatingKind, id: string, memberId: string) => ['ratings', kind, id, memberId] as const

export const listRatings = (kind: RatingKind): Promise<RatingEntry[]> => request(`/api/ratings/${kind}`)
export const getRating = (kind: RatingKind, id: string): Promise<RatingSummary> => request(path(kind, id))
export const putRating = (kind: RatingKind, id: string, score: number): Promise<RatingSummary> => request(path(kind, id), { method: 'PUT', body: JSON.stringify({ score }) })
export const deleteRating = (kind: RatingKind, id: string): Promise<RatingSummary> => request(path(kind, id), { method: 'DELETE' })
