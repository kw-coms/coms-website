const practiceIds = new Set(['sql', 'app', 'git', 'prompt', 'security'])

export function hasCoursePractice(id: string) {
  return practiceIds.has(id)
}
