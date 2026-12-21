import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { RECRUIT_FAQ_QUERY_KEY, listRecruitFaq, saveRecruitFaq, type RecruitFaqItem } from '../../services/recruitApi'
import { showToast } from '../../components/common/Toast'
import { queryClient } from '../../services/queryClient'
import { useUnsavedGuard } from './useUnsavedGuard'

const MAX_ITEMS = 20
const field = 'mt-1 w-full rounded-lg border border-[var(--app-hairline)] bg-white px-3 py-2 text-sm outline-none'

/** /recruit 에 보이는 자주 묻는 질문을 질문·답 쌍으로 고친다. */
export default function AdminRecruitFaq() {
  const query = useQuery({ queryKey: RECRUIT_FAQ_QUERY_KEY, queryFn: listRecruitFaq, retry: 1 })
  // The edits live in a draft; until something is edited the saved list is shown.
  const [draft, setDraft] = useState<RecruitFaqItem[] | null>(null)
  const items = draft ?? query.data ?? null
  const setItems = (update: (prev: RecruitFaqItem[] | null) => RecruitFaqItem[] | null | RecruitFaqItem[]) => setDraft((prev) => update(prev ?? query.data ?? null) as RecruitFaqItem[] | null)
  const loadError = query.isError ? (query.error instanceof Error && query.error.message) || '질문 목록을 불러오지 못했습니다.' : ''
  const load = () => { void query.refetch() }
  const [saving, setSaving] = useState(false)
  useUnsavedGuard(draft !== null && JSON.stringify(draft) !== JSON.stringify(query.data ?? null))

  const change = (index: number, patch: Partial<RecruitFaqItem>) => setItems((prev) => prev && prev.map((item, i) => (i === index ? { ...item, ...patch } : item)))
  const move = (index: number, by: number) => setItems((prev) => {
    if (!prev || index + by < 0 || index + by >= prev.length) return prev
    const next = [...prev]
    ;[next[index], next[index + by]] = [next[index + by], next[index]]
    return next
  })

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!items) return
    if (items.length === 0 || items.some((item) => !item.question.trim() || !item.answer.trim())) {
      showToast({ message: '질문과 답을 모두 채워주세요. 최소 한 개가 필요합니다.', tone: 'error' })
      return
    }
    setSaving(true)
    try {
      queryClient.setQueryData(RECRUIT_FAQ_QUERY_KEY, await saveRecruitFaq(items))
      setDraft(null)
      showToast({ message: '자주 묻는 질문을 저장했습니다.', tone: 'success' })
    } catch (err) {
      showToast({ message: err instanceof Error && err.message ? err.message : '저장하지 못했습니다.', tone: 'error' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="rounded-lg border border-[var(--app-hairline)] bg-white/60 p-4" data-testid="admin-recruit-faq">
      <h2 className="text-base font-bold text-[var(--theme-body-dark)]">모집 자주 묻는 질문</h2>
      <p className="mt-1 text-sm text-[var(--theme-body-muted)]">지원하기 페이지에 질문·답 순서대로 보입니다. 최대 {MAX_ITEMS}개.</p>
      {loadError && (
        <p role="alert" className="mt-3 text-sm font-semibold text-[var(--verdict-wrong)]">
          {loadError} <button type="button" onClick={load} className="underline">다시 불러오기</button>
        </p>
      )}
      {!items && !loadError && <p role="status" className="mt-3 text-sm text-[var(--theme-body-muted)]">질문 목록을 불러오는 중...</p>}
      {items && (
        <>
          <ol className="mt-3 space-y-3">
            {items.map((item, index) => (
              <li key={index} className="rounded-lg border border-[var(--app-hairline)] bg-white/70 p-3">
                <label className="block text-xs font-semibold text-[var(--theme-body-muted)]">
                  질문 {index + 1}
                  <input value={item.question} onChange={(e) => change(index, { question: e.target.value })} maxLength={200} className={field} />
                </label>
                <label className="mt-2 block text-xs font-semibold text-[var(--theme-body-muted)]">
                  답
                  <textarea value={item.answer} onChange={(e) => change(index, { answer: e.target.value })} maxLength={1000} rows={2} className={field} />
                </label>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label={`질문 ${index + 1} 위로`} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--app-hairline)] disabled:opacity-40"><ArrowUp size={15} aria-hidden="true" /></button>
                  <button type="button" onClick={() => move(index, 1)} disabled={index === items.length - 1} aria-label={`질문 ${index + 1} 아래로`} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--app-hairline)] disabled:opacity-40"><ArrowDown size={15} aria-hidden="true" /></button>
                  <button type="button" onClick={() => setItems((prev) => prev && prev.filter((_, i) => i !== index))} aria-label={`질문 ${index + 1} 삭제`} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--app-hairline)] text-[var(--verdict-wrong)]"><Trash2 size={15} aria-hidden="true" /></button>
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => setItems((prev) => prev && [...prev, { question: '', answer: '' }])} disabled={items.length >= MAX_ITEMS} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--app-hairline)] px-3 text-sm font-semibold disabled:opacity-50"><Plus size={15} aria-hidden="true" />질문 추가</button>
            <button type="submit" disabled={saving} className="rounded-full bg-[var(--app-accent)] px-4 py-2 text-sm font-bold text-white transition hover:bg-[var(--app-accent-hover)] disabled:opacity-50">{saving ? '저장 중...' : '질문 저장'}</button>
          </div>
        </>
      )}
    </form>
  )
}
