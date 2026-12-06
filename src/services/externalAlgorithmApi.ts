import { request } from './apiClient'

export type ExternalAlgorithmProblem = {
  id: string
  name: string
  rating: number
  tags: string[]
  url: string
}

export type ExternalAlgorithmListing = {
  source: string
  updatedAt: string | null
  snapshot: boolean
  problems: ExternalAlgorithmProblem[]
}

export function listExternalAlgorithms(): Promise<ExternalAlgorithmListing> {
  return request('/api/study/algorithms/external')
}
