// 비로그인 지원서 초안. 탭이 닫히면 사라지는 sessionStorage에만 두고, 개인정보 동의는 저장하지 않는다.
export const RECRUIT_DRAFT_KEY = 'coms-recruit-apply-draft'

export type RecruitDraft = {
  form: Record<string, string>
  interests: string[]
  otherInterest: string
  otherGrade: string
}

const MAX_LEN = 700

const text = (value: unknown) => (typeof value === 'string' ? value.slice(0, MAX_LEN) : '')

/** 저장된 문자열을 초안으로 읽는다. 깨졌거나 모양이 다르면 받은 기본 양식을 그대로 돌려준다. */
export function parseRecruitDraft(raw: string | null, emptyForm: Record<string, string>): RecruitDraft {
  const empty: RecruitDraft = { form: emptyForm, interests: [], otherInterest: '', otherGrade: '' }
  if (!raw) return empty
  try {
    const value = JSON.parse(raw)
    if (!value || typeof value !== 'object' || !value.form || typeof value.form !== 'object') return empty
    const form = Object.fromEntries(Object.keys(emptyForm).map((key) => [key, text(value.form[key])]))
    const interests = Array.isArray(value.interests) ? value.interests.filter((item: unknown) => typeof item === 'string').slice(0, 20) : []
    return { form, interests, otherInterest: text(value.otherInterest), otherGrade: text(value.otherGrade) }
  } catch {
    return empty
  }
}

/** 비어 있으면 null(저장소에서 지운다). */
export function serializeRecruitDraft(draft: RecruitDraft): string | null {
  const empty = Object.values(draft.form).every((v) => !v) && !draft.interests.length && !draft.otherInterest && !draft.otherGrade
  return empty ? null : JSON.stringify(draft)
}

export function loadRecruitDraft(emptyForm: Record<string, string>): RecruitDraft {
  try { return parseRecruitDraft(sessionStorage.getItem(RECRUIT_DRAFT_KEY), emptyForm) }
  catch { return parseRecruitDraft(null, emptyForm) }
}

export function saveRecruitDraft(draft: RecruitDraft | null): void {
  try {
    const raw = draft && serializeRecruitDraft(draft)
    if (raw) sessionStorage.setItem(RECRUIT_DRAFT_KEY, raw)
    else sessionStorage.removeItem(RECRUIT_DRAFT_KEY)
  } catch { /* 저장소를 못 써도 작성은 계속된다. */ }
}
