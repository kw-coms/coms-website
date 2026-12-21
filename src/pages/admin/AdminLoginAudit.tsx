import { useEffect, useState } from 'react'
import { CheckCircle2, Download, RefreshCw, XCircle } from 'lucide-react'
import { seoulDateStamp } from '../../utils/seoulDate'
import { getLoginAttemptSummary, listLoginAttempts } from '../../services/adminApi'
import { Skeleton, SkeletonGroup } from '../../components/common/Skeleton'
import { loginAttemptsToCsv } from './auditLogCsv'
import { deviceLabel } from './deviceLabel'

const PAGE_SIZE = 50

function reasonLabel(reason) {
  if (!reason) return '-'
  if (reason === 'bad_credentials') return '비밀번호 불일치'
  if (reason.startsWith('identifier=')) return `없는 아이디 (${reason.slice('identifier='.length)})`
  return reason
}

function TopList({ title, rows }) {
  return (
    <div className="shape-cut-sm border border-[var(--app-hairline)] bg-white/50 px-4 py-3">
      <p className="text-xs font-semibold text-[var(--theme-body-muted)]">{title}</p>
      {rows.length === 0 ? (
        <p className="mt-2 text-xs text-[var(--theme-body-muted)]">실패 기록이 없습니다.</p>
      ) : (
        <ol className="mt-2 space-y-1">
          {rows.map((row) => (
            <li key={row.key ?? '-'} className="flex items-center justify-between gap-3 text-xs">
              {/* A failure for an id that does not exist is keyed "identifier=<masked id>": show it as the table does. */}
              <span className="min-w-0 truncate font-mono text-[var(--theme-body-dark)]" title={row.key ?? '-'}>
                {row.key?.startsWith('identifier=') ? reasonLabel(row.key) : (row.key ?? '-')}
              </span>
              <span className="shrink-0 font-semibold text-[var(--verdict-wrong)]">{row.count.toLocaleString('ko-KR')}회</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

export default function AdminLoginAudit({ formatDateTime }: { formatDateTime: (value: string) => string }) {
  const [attempts, setAttempts] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)
  const [failuresOnly, setFailuresOnly] = useState(false)
  const [summary, setSummary] = useState(null)
  const [summaryError, setSummaryError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let mounted = true
    listLoginAttempts(page, PAGE_SIZE, failuresOnly)
      .then((list) => {
        if (!mounted) return
        setError('')
        setAttempts(list.attempts)
        setTotal(list.total)
      })
      .catch((err) => {
        if (!mounted) return
        setAttempts([])
        setTotal(0)
        setError(err.message || '로그인 기록을 불러오지 못했습니다.')
      })
      .finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false }
  }, [page, failuresOnly, reloadKey])

  useEffect(() => {
    let mounted = true
    getLoginAttemptSummary()
      .then((next) => { if (mounted) { setSummaryError(''); setSummary(next) } })
      .catch(() => {
        if (!mounted) return
        setSummary(null)
        setSummaryError('실패 요약을 불러오지 못했습니다.')
      })
    return () => { mounted = false }
  }, [reloadKey])

  const exportPage = () => {
    if (attempts.length === 0) return
    const blob = new Blob([loginAttemptsToCsv(attempts)], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `coms-login-attempts-${seoulDateStamp()}.csv`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
  }

  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const buttonClass = 'shape-cut-sm inline-flex items-center gap-1.5 border border-[var(--app-hairline)] bg-white/60 px-3 py-2 text-xs font-semibold text-[var(--theme-body-dark)] transition hover:bg-white/80 disabled:opacity-50'

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-[var(--theme-body-dark)]">로그인 기록</p>
          <p className="mt-1 text-xs leading-5 text-[var(--theme-body-muted)]">최근 로그인 성공과 실패를 최신순으로 봅니다. 비밀번호 대입이나 잠금 우회 시도는 실패가 한 계정·한 IP에 몰리는 모양으로 드러납니다.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs font-semibold text-[var(--theme-body-muted)]">
            <input
              type="checkbox"
              checked={failuresOnly}
              onChange={(event) => { setLoading(true); setError(''); setPage(0); setFailuresOnly(event.target.checked) }}
            />
            실패만 보기
          </label>
          <button type="button" onClick={() => { setLoading(true); setError(''); setReloadKey((key) => key + 1) }} className={buttonClass} disabled={loading}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            새로고침
          </button>
          <button type="button" onClick={exportPage} className={buttonClass} disabled={loading || attempts.length === 0}>
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            CSV
          </button>
        </div>
      </div>

      {summaryError && <p className="shape-cut-sm bg-[color-mix(in_srgb,var(--verdict-wrong)_10%,transparent)] px-4 py-2 text-xs font-semibold text-[var(--verdict-wrong)]">{summaryError}</p>}
      {summary && (
        <div className="grid gap-3 sm:grid-cols-3" aria-label="최근 24시간 실패 요약">
          <div className="shape-cut-sm border border-[var(--app-hairline)] bg-white/50 px-4 py-3">
            <p className="text-xs font-semibold text-[var(--theme-body-muted)]">최근 24시간 실패</p>
            <p className="mt-2 text-2xl font-bold text-[var(--theme-body-dark)]">{Number(summary.failuresLast24h).toLocaleString('ko-KR')}건</p>
          </div>
          <TopList title="실패 많은 계정 (24시간)" rows={summary.topAccounts || []} />
          <TopList title="실패 많은 IP (24시간)" rows={summary.topIps || []} />
        </div>
      )}

      {loading && (
        <SkeletonGroup label="로그인 기록을 불러오는 중">
          <div className="overflow-hidden rounded-lg border border-[var(--app-hairline)]">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center gap-4 border-b border-black/10 px-3 py-3 last:border-b-0">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-3 flex-1" />
              </div>
            ))}
          </div>
        </SkeletonGroup>
      )}
      {error && <p role="alert" className="shape-cut-sm bg-[color-mix(in_srgb,var(--verdict-wrong)_10%,transparent)] px-4 py-3 text-sm font-semibold text-[var(--verdict-wrong)]">{error}</p>}
      {!loading && !error && attempts.length === 0 && (
        <p className="text-sm text-[var(--theme-body-muted)]">{failuresOnly ? '로그인 실패 기록이 없습니다.' : '저장된 로그인 기록이 없습니다.'}</p>
      )}
      {!loading && !error && attempts.length > 0 && (
        <div tabIndex={0} role="region" aria-label="로그인 기록 표" className="coms-scroll-x touch-pan-x rounded-lg border border-[var(--app-hairline)]">
          <table className="w-max min-w-full text-left text-sm">
            <thead className="bg-[var(--app-surface)] text-xs font-semibold text-[var(--theme-body-muted)]">
              <tr>
                <th className="px-3 py-3">시간</th>
                <th className="px-3 py-3">계정</th>
                <th className="px-3 py-3">결과</th>
                <th className="px-3 py-3">사유</th>
                <th className="px-3 py-3">IP</th>
                <th className="px-3 py-3">기기</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/10 bg-white/50">
              {attempts.map((attempt) => (
                <tr key={attempt.id}>
                  <td className="whitespace-nowrap px-3 py-3 text-xs text-[var(--theme-body-muted)]">{formatDateTime(attempt.createdAt)}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs">
                    <span className="font-semibold text-[var(--theme-body-dark)]">{attempt.name || '-'}</span>
                    {attempt.studentId && <span className="ml-1 font-mono text-[var(--theme-body-muted)]">({attempt.studentId})</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs font-semibold">
                    {attempt.success ? (
                      <span className="inline-flex items-center gap-1 text-[var(--verdict-ok)]"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />성공</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[var(--verdict-wrong)]"><XCircle className="h-3.5 w-3.5" aria-hidden="true" />실패</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs text-[var(--theme-body-muted)]">{reasonLabel(attempt.reason)}</td>
                  <td className="whitespace-nowrap px-3 py-3 font-mono text-xs text-[var(--theme-body-muted)]">{attempt.ipAddress || '-'}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs text-[var(--theme-body-muted)]" title={attempt.userAgent || undefined}>{deviceLabel(attempt.userAgent)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center justify-between gap-3" aria-label="로그인 기록 페이지">
        <button type="button" onClick={() => { setLoading(true); setError(''); setPage((current) => current - 1) }} disabled={page === 0 || loading} className="apple-action-secondary px-3 py-2 text-sm disabled:opacity-50">이전</button>
        <span className="text-sm text-[var(--theme-body-muted)]">{page + 1} / {lastPage} 페이지 · 총 {total.toLocaleString('ko-KR')}건</span>
        <button type="button" onClick={() => { setLoading(true); setError(''); setPage((current) => current + 1) }} disabled={(page + 1) * PAGE_SIZE >= total || loading} className="apple-action-secondary px-3 py-2 text-sm disabled:opacity-50">다음</button>
      </div>
    </div>
  )
}
