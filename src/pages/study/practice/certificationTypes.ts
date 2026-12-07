import type { ChoiceQuestion } from './bank'

export interface CertificationExample {
  problem: string
  solution: string
}

export interface CertificationSection {
  id: string
  title: string
  concept: string
  /** Paragraphs that take the concept further, one string per paragraph. */
  deepDive?: string[]
  /** Exam-style examples; the solution stays folded until the reader opens it. */
  examples?: CertificationExample[]
  workedExample: string
  commonMistake: string
  keyPoints?: string[]
  table?: { caption: string; head: string[]; rows: string[][] }
}

export interface CertificationPractical {
  id: string
  title: string
  data: string
  prompt: string
  answer: string
  explanation: string
  accepted?: string[]
}

export interface CertificationTrack {
  id: string
  title: string
  provider: string
  officialUrl: string
  examNote: string
  sections: CertificationSection[]
  questions: ChoiceQuestion[]
  practicals: CertificationPractical[]
}
