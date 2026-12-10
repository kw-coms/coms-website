import { useState } from 'react'
import type { ChoiceQuestion } from './bank'

/** Answer state of a list of choice questions: pick, check, and report a first correct answer once. */
export function useChoiceAnswers(completedIds: readonly string[], onPass?: (exerciseId: string) => void) {
  const [selections, setSelections] = useState<Record<string, number>>({})
  const [checked, setChecked] = useState<Record<string, boolean>>({})
  const [passed, setPassed] = useState<string[]>([])
  const done = new Set([...completedIds, ...passed])
  const select = (question: ChoiceQuestion, choice: number) => {
    setSelections((current) => ({ ...current, [question.id]: choice }))
    setChecked((current) => ({ ...current, [question.id]: false }))
  }
  const check = (question: ChoiceQuestion) => {
    if (selections[question.id] === undefined) return
    setChecked((current) => ({ ...current, [question.id]: true }))
    if (selections[question.id] === question.answer && !done.has(question.id)) {
      setPassed((current) => [...current, question.id])
      onPass?.(question.id)
    }
  }
  return { selections, checked, done, select, check }
}
