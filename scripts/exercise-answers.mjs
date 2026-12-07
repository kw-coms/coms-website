// Reference solutions and explanations of the built-in exercises reach members only through the runner
// (admins, or once an admin publishes them). The Vite build strips them from the problem files with
// stripExerciseAnswers; scripts/gen-judge-answers.mjs writes them to runner/answers.json with buildAnswerBank.
import ts from 'typescript'

const nameOf = (property) => property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) ? property.name.text : undefined

/**
 * Empties `solution` (keeping its language keys, so the page still knows an answer exists) and `explain`
 * on every exercise object (an object literal with `id` and `solution`). Examples keep their own `explain`.
 * Anything it cannot rewrite safely throws, so a build never ships an answer by accident.
 */
export function stripExerciseAnswers(code, fileName) {
  const source = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const edits = []
  const visit = (node) => {
    if (ts.isObjectLiteralExpression(node)) {
      const named = (name) => node.properties.filter((property) => nameOf(property) === name)
      const [solution, ...extra] = named('solution')
      const hasId = named('id').length > 0
      // A spread or computed key could bring in a solution this rewrite cannot see: refuse instead of shipping it.
      const indirect = node.properties.some((property) => ts.isSpreadAssignment(property) || (property.name && ts.isComputedPropertyName(property.name)))
      if ((solution || hasId) && indirect) throw new Error(`${fileName}: exercise objects must list their fields directly (no spread or computed keys)`)
      if (solution && !hasId) throw new Error(`${fileName}: a solution must sit directly on an exercise object with an id`)
      if (solution) {
        if (extra.length || !ts.isPropertyAssignment(solution) || !ts.isObjectLiteralExpression(solution.initializer)) {
          throw new Error(`${fileName}: an exercise's solution must be one object literal`)
        }
        const keys = solution.initializer.properties.map((entry) => {
          const key = nameOf(entry)
          if (!ts.isPropertyAssignment(entry) || key === undefined) throw new Error(`${fileName}: solution entries must be plain properties`)
          return key
        })
        edits.push([solution.initializer.getStart(source), solution.initializer.end, `{ ${keys.map((key) => `${JSON.stringify(key)}: ''`).join(', ')} }`])
        const explain = named('explain')
        if (explain.length > 1 || (explain[0] && !ts.isPropertyAssignment(explain[0]))) throw new Error(`${fileName}: explain must be one plain property`)
        if (explain[0]) edits.push([explain[0].initializer.getStart(source), explain[0].initializer.end, "''"])
        return
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  let out = code
  for (const [start, end, text] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, start) + text + out.slice(end)
  return out
}

/** `{ version, answers: { [exercise id]: { solution, explain } } }`, ids sorted, exercises without a solution left out. */
export function buildAnswerBank(exercises) {
  const answers = {}
  for (const exercise of [...exercises].sort((a, b) => a.id.localeCompare(b.id))) {
    const solution = Object.fromEntries(Object.entries(exercise.solution ?? {}).filter(([, code]) => typeof code === 'string' && code))
    if (!Object.keys(solution).length) continue
    if (Object.hasOwn(answers, exercise.id)) throw new Error(`Duplicate exercise id: ${exercise.id}`)
    answers[exercise.id] = { solution, explain: exercise.explain ?? '' }
  }
  return { version: 1, answers }
}

/** The problem files the build strips; every exercise in them goes to runner/answers.json. */
export const ANSWER_SOURCE_FILES = ['core', 'c', 'java', 'python', 'web', 'dailyCodingArrays', 'dailyCodingGraphs', 'advanced']
export const answerSourcePath = (name) => `src/pages/study/exercises/problems/${name}.ts`

export async function answerSourceExercises() {
  const modules = await Promise.all(ANSWER_SOURCE_FILES.map((name) => import(`../${answerSourcePath(name)}`)))
  return modules.flatMap((module) => module.default)
}
