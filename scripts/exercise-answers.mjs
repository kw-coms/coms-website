// The reference solutions and explanations of the built-in exercises are not in the repository: they live in
// answers.json of the server-only directory (docs/server-only-answers.md) and reach members only through the
// runner, after an admin publishes them. The problem files below keep each exercise's `solution` language keys
// (empty strings, so the page knows an answer exists) and an empty `explain`.

/** The problem files whose exercises have a server-only answer. */
export const ANSWER_SOURCE_FILES = ['core', 'c', 'java', 'python', 'web', 'dailyCodingArrays', 'dailyCodingGraphs', 'advanced']
export const answerSourcePath = (name) => `src/pages/study/exercises/problems/${name}.ts`

export async function answerSourceExercises() {
  const modules = await Promise.all(ANSWER_SOURCE_FILES.map((name) => import(`../${answerSourcePath(name)}`)))
  return modules.flatMap((module) => module.default)
}
