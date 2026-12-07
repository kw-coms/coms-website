import type { CertificationPractical } from './certificationTypes'

/**
 * Answers that name a keyword, directive, identifier, host or IPv6 address: upper and lower case mean the same thing there.
 * Everything else (program output, file paths, command flags such as tar -xzvf, "대문자로" instructions) stays case-sensitive.
 */
const IGNORE_CASE = new Set([
  'se-sqli-fix', 'se-snort-practice', 'sec-ind-p21', 'se-sshd-practice', 'se-apache-practice',
  'network2-p9', 'network2-p17', 'network2-p22', 'network2-p24', 'network2-p25', 'network2-p26',
])
const squash = (text: string) => text.trim().replace(/\s+/g, ' ')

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
      : IGNORE_CASE.has(problem.id)
        ? squash(answer).toLowerCase() === squash(submitted).toLowerCase()
      : squash(answer) === squash(submitted),
  )
}
