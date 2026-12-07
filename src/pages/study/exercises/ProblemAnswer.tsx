import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createEditor, type PgEditor } from '../playground/editor'
import type { BlockLang } from '../playground/classify'
import { publishProblemAnswer, requestAnswerAccess, requestProblemAnswer } from './clubApi'
import { MiniMarkdown } from './markdown'
import { markViewed } from './progress'

function SolutionEditor({ lang, code }: { lang: BlockLang; code: string }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let disposed = false
    let editor: PgEditor | null = null
    if (host.current) void createEditor({
      parent: host.current, lang, doc: code, label: '참고 답안', readOnly: true,
      onChange: () => {}, onRun: () => {},
    }).then((instance) => { if (disposed) instance.destroy(); else editor = instance })
    return () => { disposed = true; editor?.destroy() }
  }, [lang, code])
  return <div ref={host} className="ex-editor ex-solution-editor" />
}

const WEB_PARTS = [['HTML', 'html'], ['CSS', 'css'], ['JavaScript', 'js']] as const

/** The build leaves answers out; the runner hands them to admins and, once an admin publishes one, to members. */
export default function ProblemAnswer({ problemId, lang, web, studentId, confirmFirst }: {
  problemId: string
  lang: BlockLang
  web: boolean
  studentId: string
  confirmFirst: boolean
}) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const accessKey = ['judge-answers', studentId]
  const access = useQuery({ queryKey: accessKey, queryFn: ({ signal }) => requestAnswerAccess(signal), staleTime: 60_000, retry: 1 })
  const allowed = Boolean(access.data && (access.data.canManage || access.data.published.includes(problemId)))
  const answer = useQuery({
    queryKey: ['judge-answer', studentId, problemId],
    queryFn: ({ signal }) => requestProblemAnswer(problemId, signal),
    // Ask the runner on every reveal: an admin may have withdrawn the answer since it was last shown.
    enabled: open && allowed, staleTime: 0, gcTime: 0, retry: false,
  })
  const publish = useMutation({
    mutationFn: (next: boolean) => publishProblemAnswer(problemId, next),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: accessKey }),
  })
  useEffect(() => { if (answer.data) markViewed(problemId) }, [answer.data, problemId])

  if (access.isPending) return null
  if (access.isError) {
    return <section className="ex-solution"><p role="status">답 공개 여부를 확인하지 못했어요. <button type="button" onClick={() => void access.refetch()}>다시 시도</button></p></section>
  }
  if (!allowed) {
    return <section className="ex-solution"><p className="ex-solution-note">참고 답안은 관리자가 공개하면 볼 수 있어요.{' '}
      <button type="button" disabled={access.isFetching} onClick={() => void access.refetch()}>공개됐는지 다시 확인</button></p></section>
  }

  const published = access.data.published.includes(problemId)
  const reveal = () => {
    if (confirmFirst && !window.confirm('스스로 풀어 보는 게 실력이 늘어요. 그래도 볼까요?')) return
    setOpen(true)
  }
  const code = answer.data?.solution[lang]
  return <section className="ex-solution">
    {access.data.canManage && <p className="ex-solution-admin">
      <span>{published ? '회원에게 공개된 답이에요.' : '지금은 관리자만 볼 수 있어요.'}</span>
      <button type="button" disabled={publish.isPending} onClick={() => publish.mutate(!published)}>{published ? '공개 취소' : '회원에게 공개'}</button>
      {publish.isError && <span role="alert">{publish.error.message || '공개 상태를 바꾸지 못했어요.'}</span>}
    </p>}
    {!open ? <button type="button" onClick={reveal}>답 보기</button>
      : answer.isPending ? <p role="status">참고 답안을 불러오는 중...</p>
      : answer.isError ? <p role="alert">{answer.error.message || '참고 답안을 불러오지 못했어요.'} <button type="button" onClick={() => void answer.refetch()}>다시 시도</button></p>
      : <div><h2>참고 답안</h2>
        {web ? WEB_PARTS.map(([title, part]) => <div key={part}><h3>{title}</h3><SolutionEditor lang={part} code={answer.data.solution[part] ?? ''} /></div>)
          : code ? <SolutionEditor lang={lang} code={code} /> : <p>이 언어의 참고 답안은 없어요.</p>}
        {answer.data.explain && <MiniMarkdown text={answer.data.explain} />}
      </div>}
  </section>
}
