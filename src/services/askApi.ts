import { requestNoContent } from './apiClient'

export type AskPayload = {
  question: string
  replyEmail: string
  name?: string
  honeypot: string
  pagePath: string
  topic?: 'QUESTION' | 'COLLABORATION' | 'PROBLEM_REPORT'
}

export function sendAsk(payload: AskPayload): Promise<void> {
  return requestNoContent('/api/ask', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}
