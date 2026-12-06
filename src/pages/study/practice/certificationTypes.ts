import type { ChoiceQuestion } from './bank'

export interface CertificationSection {
  id: string
  title: string
  concept: string
  workedExample: string
  commonMistake: string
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
