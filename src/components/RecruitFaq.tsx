import { useQuery } from '@tanstack/react-query'
import { RECRUIT_FAQ_QUERY_KEY, listRecruitFaq } from '../services/recruitApi'

/** 관리자가 고치는 모집 자주 묻는 질문. 목록을 못 불러오면 조용히 숨긴다(지원 흐름을 막지 않는다). */
export default function RecruitFaq() {
  const faq = useQuery({ queryKey: RECRUIT_FAQ_QUERY_KEY, queryFn: listRecruitFaq, retry: 1 })
  const items = faq.data ?? []
  if (items.length === 0) return null
  return (
    <section aria-labelledby="recruit-faq-title" data-testid="recruit-faq" className="rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] p-5">
      <h2 id="recruit-faq-title" className="text-lg font-bold text-[var(--app-text)]">자주 묻는 질문</h2>
      <div className="mt-3 divide-y divide-[var(--app-hairline)]">
        {items.map((item) => (
          <details key={item.question} className="group py-1">
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-[var(--app-text)]">{item.question}</summary>
            <p className="pb-3 text-sm leading-6 text-[var(--app-muted)]">{item.answer}</p>
          </details>
        ))}
      </div>
    </section>
  )
}
