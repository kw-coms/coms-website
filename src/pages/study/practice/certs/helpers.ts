import type { ChoiceQuestion } from '../bank'
import type { CertificationPractical, CertificationSection } from '../certificationTypes'

export const q = (id: string, chapter: string, prompt: string, choices: ChoiceQuestion['choices'], answer: number, explanation: string): ChoiceQuestion => ({ id, chapter, prompt, choices, answer, explanation })
export const s = (id: string, title: string, concept: string, workedExample: string, commonMistake: string, keyPoints?: string[], table?: CertificationSection['table']): CertificationSection => ({ id, title, concept, workedExample, commonMistake, keyPoints, table })
export const p = (id: string, title: string, data: string, prompt: string, answer: string, explanation: string, accepted?: string[]): CertificationPractical => ({ id, title, data, prompt, answer, explanation, accepted })

type QuestionDraft = [string, string, string, ChoiceQuestion['choices'], number, string]
export const questions = (rows: QuestionDraft[]): ChoiceQuestion[] => rows.map(([id, chapter, prompt, choices, answer, explanation]) => ({ id, chapter, prompt, choices, answer, explanation }))
