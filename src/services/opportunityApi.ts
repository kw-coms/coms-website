import { request } from './apiClient'

export const OPPORTUNITY_CATEGORIES = {
  HACKATHON: '해커톤',
  CONTEST: '코딩 대회',
  TRAINING: '교육·부트캠프',
  SECURITY: '보안·CTF',
  CONFERENCE: '세미나·컨퍼런스',
} as const

export const OPPORTUNITY_REGIONS = { DOMESTIC: '국내', OVERSEAS: '해외' } as const
export const OPPORTUNITY_MODES = { ONLINE: '온라인', OFFLINE: '대면', HYBRID: '온라인+대면' } as const
export type OpportunityRegion = keyof typeof OPPORTUNITY_REGIONS
export type OpportunityMode = keyof typeof OPPORTUNITY_MODES

export type OpportunityCategory = keyof typeof OPPORTUNITY_CATEGORIES
export type OpportunityStatus = 'PENDING' | 'PUBLISHED' | 'IGNORED'
export type OpportunityReviewQueueAction = 'EXCLUDE_DUPLICATES' | 'AUTO_APPROVE'

export type OpportunityDates = {
  applicationStart: string | null
  applicationEnd: string | null
  eventStart: string | null
  eventEnd: string | null
}

export type OpportunityFields = OpportunityDates & {
  title: string
  category: OpportunityCategory
  region: OpportunityRegion | null
  mode: OpportunityMode | null
}
export type Opportunity = OpportunityFields & {
  id: number
  sourceName: string
  sourceUrl: string
  publishedAt: string | null
  relatedSources?: Array<{ id: number; name: string; url: string }>
}
export type ReviewOpportunity = Opportunity & {
  status: OpportunityStatus
  version: number
  collectedAt: string
  published: boolean
  aiAssisted: boolean
}

export type CollectionStatus = {
  enabled: boolean
  running: boolean
  autoApproval: boolean
  lastRunAt: string | null
  sources: Array<{ key: string; name: string; result: 'SUCCESS' | 'ERROR' | null; found: number; changed: number }>
}

type ReviewPage = { items: ReviewOpportunity[]; total: number; page: number; size: number }
type ReviewWrite = { version: number } & (
  { action: 'PUBLISH' } & OpportunityFields | { action: 'IGNORE' | 'UNPUBLISH' }
)

const admin = '/api/admin/opportunities'
export const opportunityQuery = ['opportunities'] as const
export const opportunityReviewQuery = ['admin', 'opportunities'] as const

export function listOpportunities(): Promise<Opportunity[]> {
  return request('/api/opportunities')
}

export function listReviewOpportunities(status: OpportunityStatus, page: number): Promise<ReviewPage> {
  return request(`${admin}?status=${status}&page=${page}`)
}

export function getOpportunityCollection(): Promise<CollectionStatus> {
  return request(admin + '/collection')
}

export function collectOpportunities(): Promise<CollectionStatus> {
  return request(admin + '/collect', { method: 'POST' })
}

export function setOpportunityAutoApproval(enabled: boolean): Promise<CollectionStatus> {
  return request(admin + '/collection/auto-approval', { method: 'PUT', body: JSON.stringify({ enabled }) })
}

export function reviewOpportunity(id: number, body: ReviewWrite): Promise<ReviewOpportunity> {
  return request(admin + '/' + id, { method: 'PUT', body: JSON.stringify(body) })
}

export function reviewOpportunityQueue(action: OpportunityReviewQueueAction): Promise<{ changed: number }> {
  return request(admin + '/review-queue', { method: 'POST', body: JSON.stringify({ action }) })
}

export function matchesOpportunityId(opportunity: Opportunity, id: number | null | undefined): boolean {
  return opportunity.id === id || (opportunity.relatedSources?.some(source => source.id === id) ?? false)
}

export function isOpportunityCategory(value: string | null): value is OpportunityCategory {
  return value !== null && Object.hasOwn(OPPORTUNITY_CATEGORIES, value)
}

export function isOpportunityRegion(value: string | null): value is OpportunityRegion {
  return value !== null && Object.hasOwn(OPPORTUNITY_REGIONS, value)
}

export function isOpportunityMode(value: string | null): value is OpportunityMode {
  return value !== null && Object.hasOwn(OPPORTUNITY_MODES, value)
}
