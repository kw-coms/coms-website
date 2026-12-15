// Starter question sets of the two certification tracks. Kept out of bank.ts so the study unit and
// path pages, which only need courseQuestions, do not load the certification banks.
import { sqldStarterQuestions } from './certs/sqld'
import { engineerStarterQuestions } from './certs/engineer'
import type { ChoiceQuestion } from './bank'

export const certificationQuestions: Record<string, { title: string; questions: ChoiceQuestion[] }> = {
  sqld: { title: 'SQLD 기초 개념 연습', questions: sqldStarterQuestions },
  engineer: { title: '정보처리기사 기초 개념 연습', questions: engineerStarterQuestions },
}
