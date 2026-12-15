// Logout cleanup for per-member drafts. Kept apart from editorDraft.ts so AuthContext (in the
// entry bundle) does not pull the Tiptap block converters in with it.
export const DRAFT_VERSION = 'v1'

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function browserStorage(): DraftStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

type ListableStorage = DraftStorage & { length: number; key(index: number): string | null }

/**
 * Removes every draft of one member (used on logout): editor drafts and study playground code
 * (`coms-study-playground:<id>:`, pages/study/playground/storage.ts) in local storage, and problem
 * question drafts (`coms-question-draft:<id>:`, ProblemHelp) in this tab's session storage.
 * Guest drafts and other members' drafts stay.
 */
export function clearMemberDrafts(owner: string | number | null | undefined, storage: ListableStorage | null = browserStorage() as never,
  session: ListableStorage | null = browserSessionStorage()) {
  if (owner == null || String(owner).trim() === '') return
  removeByPrefix(storage, [`kwcoms-draft:${DRAFT_VERSION}:${owner}:`, `coms-study-playground:${owner}:`])
  removeByPrefix(session, [`coms-question-draft:${owner}:`])
}

function browserSessionStorage(): ListableStorage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

function removeByPrefix(storage: ListableStorage | null, prefixes: string[]) {
  try {
    if (!storage) return
    const keys: string[] = []
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i)
      if (key && prefixes.some((prefix) => key.startsWith(prefix))) keys.push(key)
    }
    keys.forEach((key) => storage.removeItem(key))
  } catch {
    // Storage blocked: nothing to clear.
  }
}
