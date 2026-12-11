const practiceIds = new Set(['sql', 'app', 'git', 'prompt', 'security', 'cs-basics', 'linux-basics', 'web-intermediate', 'c-intermediate', 'python-intermediate', 'sql-intermediate', 'crypto', 'java-intermediate', 'git-intermediate', 'app-intermediate', 'network', 'secure-coding', 'android', 'cpp', 'crypto-math', 'algo-basics', 'algo-intermediate', 'algo-math', 'python-advanced', 'java-advanced', 'web-advanced', 'sql-advanced', 'algo-advanced', 'cpp-modern', 'linux-systems'])

export function hasCoursePractice(id: string) {
  return practiceIds.has(id)
}
