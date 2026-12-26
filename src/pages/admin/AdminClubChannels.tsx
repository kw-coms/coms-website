import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { confirmDialog } from '../../components/common/ConfirmDialog'
import { showToast } from '../../components/common/Toast'
import { getClubChannels, saveClubChannels, type ChannelGroup, type ClubChannel, type ClubChannels } from '../../services/siteSettingsApi'
import { isDiscordInvite } from '../../utils/clubChannels'
import { useUnsavedGuard } from './useUnsavedGuard'

const MAX = 20
const GROUPS: Array<[ChannelGroup, string]> = [['MUST', '꼭 들어오기'], ['ACTIVITY', '활동별 방'], ['OTHER', '그 밖']]
// `key` only tells React the rows apart while they are moved around; it is not sent.
type Row = ClubChannel & { key: string }
const toRows = (channels: ClubChannel[]): Row[] => channels.map((channel) => ({ ...channel, key: channel.id! }))
const strip = (rows: Row[]) => rows.map(({ key: _key, ...channel }) => channel)

export default function AdminClubChannels() {
  const queryClient = useQueryClient()
  const [saved, setSaved] = useState<ClubChannels | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const section = useRef<HTMLElement>(null)
  const nextKey = useRef(0)

  const apply = (data: ClubChannels) => { setSaved(data); setRows(toRows(data.channels)); setError('') }
  const load = () => getClubChannels().then(apply).catch((err) => setError(err.message || '채널을 불러오지 못했어요.'))

  useEffect(() => { void load() }, [])
  // The empty /channels page links here.
  useEffect(() => {
    if (saved && window.location.hash === '#club-channels') section.current?.scrollIntoView()
  }, [Boolean(saved)])

  const dirty = Boolean(saved) && JSON.stringify(strip(rows)) !== JSON.stringify(saved!.channels)
  useUnsavedGuard(dirty)

  const reload = async () => {
    if (dirty && !(await confirmDialog({ message: '저장하지 않은 변경이 사라져요. 다시 불러올까요?', confirmText: '다시 불러오기', tone: 'danger' }))) return
    void load()
  }
  const focus = (selector: string) => section.current?.querySelector<HTMLElement>(selector)?.focus()

  const update = (key: string, patch: Partial<ClubChannel>) => setRows((prev) => prev.map((row) => row.key === key ? { ...row, ...patch } : row))
  const move = (from: number, to: number) => {
    const { key } = rows[from]
    const next = [...rows]
    next.splice(to, 0, ...next.splice(from, 1))
    flushSync(() => setRows(next))
    // At either end the button just pressed is disabled: its neighbour takes the focus.
    const end = to === 0 ? 'down' : to === next.length - 1 ? 'up' : null
    focus(`[data-row="${key}"] [data-move="${end ?? (to < from ? 'up' : 'down')}"]`)
  }
  const remove = (index: number) => {
    const next = rows.filter((_, at) => at !== index)
    flushSync(() => setRows(next))
    const neighbour = next[index] ?? next[index - 1]
    focus(neighbour ? `[data-row="${neighbour.key}"] input` : '[data-add]')
  }

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!saved) return
    setSaving(true)
    setError('')
    try {
      apply(await saveClubChannels(saved.revision, strip(rows)))
      void queryClient.invalidateQueries({ queryKey: ['club-channels'] })
      showToast({ message: '동아리 채널을 저장했어요.', tone: 'success' })
    } catch (err) {
      setError(err.message || '채널을 저장하지 못했어요.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section ref={section} id="club-channels" aria-labelledby="club-channels-title" className="scroll-mt-24 rounded-lg border border-[var(--app-hairline)] bg-white/60 p-4">
      <h2 id="club-channels-title" className="text-base font-bold text-[var(--theme-body-dark)]">동아리 채널</h2>
      <p className="mt-1 text-sm text-[var(--theme-body-muted)]">카카오톡 방, 디스코드 같은 주소를 적어요. 로그인한 동아리원에게만 보여요. {MAX}개까지 넣을 수 있어요.</p>
      {error && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-2">
          <p className="text-sm font-semibold text-[var(--verdict-wrong)]">{error}</p>
          <button type="button" className="ui-btn ui-btn--secondary min-h-11" onClick={() => void reload()}>다시 불러오기</button>
        </div>
      )}
      {saved && (
        <form onSubmit={save}>
          {rows.map((row, index) => (
            <fieldset key={row.key} data-row={row.key} className="mt-3 rounded-lg border border-[var(--app-hairline)] p-3">
              <legend className="px-1 text-sm font-bold text-[var(--theme-body-dark)]">채널 {index + 1}</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-semibold text-[var(--theme-body-dark)]">
                  이름
                  <input className="ui-field mt-1 w-full" value={row.name} maxLength={30} required onChange={(e) => update(row.key, { name: e.target.value })} />
                </label>
                <label className="text-sm font-semibold text-[var(--theme-body-dark)]">
                  묶음
                  <select className="ui-field mt-1 w-full" value={row.group} onChange={(e) => update(row.key, { group: e.target.value as ChannelGroup })}>
                    {GROUPS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label className="text-sm font-semibold text-[var(--theme-body-dark)] sm:col-span-2">
                  주소
                  <input type="url" className="ui-field mt-1 w-full" value={row.url} maxLength={500} required pattern="[hH][tT][tT][pP][sS]://.*" placeholder="https://" onChange={(e) => update(row.key, { url: e.target.value })} />
                </label>
                {isDiscordInvite(row.url) && (
                  <p className="text-sm text-[var(--theme-body-dark)] sm:col-span-2">디스코드 초대 링크는 기본 설정이면 며칠 뒤 끊겨요. 만료 없음으로 만든 링크인지 확인해 주세요.</p>
                )}
                <label className="text-sm font-semibold text-[var(--theme-body-dark)] sm:col-span-2">
                  한 줄 설명 (없어도 돼요)
                  <input className="ui-field mt-1 w-full" value={row.description} maxLength={80} onChange={(e) => update(row.key, { description: e.target.value })} />
                </label>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="ui-btn ui-btn--secondary min-h-11 min-w-11" data-move="up" aria-label={`채널 ${index + 1} 위로`} disabled={index === 0} onClick={() => move(index, index - 1)}><ArrowUp size={16} aria-hidden="true" /></button>
                <button type="button" className="ui-btn ui-btn--secondary min-h-11 min-w-11" data-move="down" aria-label={`채널 ${index + 1} 아래로`} disabled={index === rows.length - 1} onClick={() => move(index, index + 1)}><ArrowDown size={16} aria-hidden="true" /></button>
                <button type="button" className="ui-btn ui-btn--secondary ml-auto min-h-11" aria-label={`채널 ${index + 1} 지우기`} onClick={() => remove(index)}><Trash2 size={16} aria-hidden="true" />지우기</button>
              </div>
            </fieldset>
          ))}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="ui-btn ui-btn--secondary min-h-11" disabled={rows.length >= MAX} data-add
              onClick={() => setRows((prev) => [...prev, { key: `new-${nextKey.current++}`, id: null, name: '', url: '', description: '', group: 'MUST' }])}>
              <Plus size={16} aria-hidden="true" />채널 더하기
            </button>
            <button type="submit" className="ui-btn ui-btn--primary ml-auto min-h-11" disabled={saving}>{saving ? '저장 중...' : '채널 저장'}</button>
          </div>
        </form>
      )}
    </section>
  )
}
