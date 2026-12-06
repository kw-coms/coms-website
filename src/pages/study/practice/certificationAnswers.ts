import type { CertificationPractical } from './certificationTypes'

export function matchesPracticalAnswer(problem: CertificationPractical, value: string) {
  const normalizeFormula = (text: string) => {
    let quoted = false
    let normalized = ''
    for (const character of text.trim()) {
      if (character === '"') quoted = !quoted
      if (!quoted && /\s/.test(character)) continue
      normalized += quoted ? character : character.toUpperCase()
    }
    return normalized
  }
  const submitted = value.trim()
  return [problem.answer, ...(problem.accepted ?? [])].some((answer) =>
    answer.startsWith('=')
      ? normalizeFormula(answer) === normalizeFormula(submitted)
      : problem.id === 'sqld-query'
        ? answer.replace(/\s*;$/, '').replace(/\s*=\s*/g, '=').replace(/\s+/g, ' ').toUpperCase()
          === submitted.replace(/\s*;$/, '').replace(/\s*=\s*/g, '=').replace(/\s+/g, ' ').toUpperCase()
      : answer === submitted,
  )
}
