const practiceIds = new Set(['sql', 'app', 'git', 'prompt', 'security', 'cs-basics', 'linux-basics'])

export function hasCoursePractice(id: string) {
  return practiceIds.has(id)
}
