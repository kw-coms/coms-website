const keyFor = (scope: string, id: string) => `coms-sql-practice:${encodeURIComponent(scope)}:${id}`

export function readSqlDraft(scope: string, id: string, starter: string): string {
  try { return localStorage.getItem(keyFor(scope, id)) ?? starter }
  catch { return starter }
}

export function saveSqlDraft(scope: string, id: string, query: string): void {
  try { localStorage.setItem(keyFor(scope, id), query) }
  catch { /* The current editor still works when browser storage is unavailable. */ }
}
