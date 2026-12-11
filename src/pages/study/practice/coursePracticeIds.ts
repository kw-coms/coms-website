const practiceIds = new Set(['sql', 'app', 'git', 'prompt', 'security', 'cs-basics', 'linux-basics', 'web-intermediate', 'c-intermediate', 'python-intermediate', 'sql-intermediate', 'crypto', 'java-intermediate', 'git-intermediate', 'app-intermediate', 'network', 'secure-coding', 'android'])

export function hasCoursePractice(id: string) {
  return practiceIds.has(id)
}
