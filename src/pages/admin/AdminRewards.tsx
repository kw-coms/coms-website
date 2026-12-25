import { useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Gift, ImagePlus, Trash2, Users } from 'lucide-react'
import { confirmDialog } from '../../components/common/ConfirmDialog'
import { showToast } from '../../components/common/Toast'
import BadgeEmblem from '../../features/rewards/art/BadgeEmblem'
import ProfileBackground from '../../features/rewards/art/ProfileBackground'
import { BACKGROUND_ART_KEYS, BADGE_ART_KEYS, parseStudentIds, RARITIES, RARITY_LABELS, rewardDate } from '../../features/rewards/rewards'
import { apiUrl } from '../../services/apiClient'
import { adminRewardsApi, type CustomReward, type GrantResult, type Rarity } from '../../services/memberProfileApi'
import { queryKeys } from '../../services/queryKeys'
import { josa } from '../../utils/josa'
import ErrorState from '../../components/common/ErrorState'

const box = 'rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface)] p-4'
const label = 'text-sm font-semibold text-[var(--app-text)]'
const field = 'ui-field mt-1 w-full'
const action = 'apple-action-secondary inline-flex h-9 items-center justify-center gap-1.5 px-3 text-[13px] disabled:cursor-not-allowed disabled:opacity-45'
const primary = 'apple-action-primary inline-flex h-9 items-center justify-center gap-1.5 px-4 text-[13px] disabled:cursor-not-allowed disabled:opacity-45'

type Draft = { type: 'BADGE' | 'BACKGROUND'; name: string; description: string; rarity: Rarity; artKey: string }
const emptyDraft: Draft = { type: 'BADGE', name: '', description: '', rarity: 'EPIC', artKey: BADGE_ART_KEYS[0] }

function Art({ reward, size = 40 }: { reward: Pick<CustomReward, 'type' | 'artKey' | 'rarity' | 'imageUrl'>; size?: number }) {
  const image = reward.imageUrl ? apiUrl(reward.imageUrl) : null
  return reward.type === 'BADGE'
    ? <BadgeEmblem artKey={reward.artKey} rarity={reward.rarity} size={size} imageUrl={image} />
    : <ProfileBackground artKey={reward.artKey} imageUrl={image} className="h-10 w-16 shrink-0 rounded-md border border-[var(--app-hairline)]" />
}

/** 보상 관리: contest and event rewards an operator makes and hands out by student id. Activity rewards unlock on their own. */
export default function AdminRewards() {
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [error, setError] = useState('')
  const [openId, setOpenId] = useState<number | null>(null)
  const rewards = useQuery({ queryKey: queryKeys.admin.rewards(), queryFn: adminRewardsApi.list })
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.admin.rewards() })
  const create = useMutation({
    mutationFn: () => adminRewardsApi.create(draft),
    onSuccess: (created) => { setDraft(emptyDraft); setError(''); setOpenId(created.id); refresh(); showToast({ message: `'${created.name}' 보상을 만들었어요.`, tone: 'success' }) },
    onError: (err: Error) => setError(err.message || '보상을 만들지 못했습니다.'),
  })
  const remove = useMutation({
    mutationFn: (id: number) => adminRewardsApi.remove(id),
    onSuccess: () => { refresh(); showToast({ message: '보상을 지웠어요.', tone: 'success' }) },
    onError: (err: Error) => setError(err.message || '보상을 지우지 못했습니다.'),
  })
  const submit = (event: FormEvent) => { event.preventDefault(); create.mutate() }
  const artKeys = draft.type === 'BADGE' ? BADGE_ART_KEYS : BACKGROUND_ART_KEYS

  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-4" aria-label="보상 관리">
      <div>
        <h2 className="text-lg font-bold text-[var(--app-text)]">보상 관리</h2>
        <p className="mt-1 text-sm text-[var(--app-muted)]">대회·행사 보상(배지, 프로필 배경)을 만들고 학번으로 지급해요. 받은 회원에게 알림이 가요. 활동으로 열리는 보상은 자동이라 여기에 없어요.</p>
      </div>

      <form onSubmit={submit} className={`${box} grid grid-cols-[minmax(0,1fr)] gap-3`} aria-label="보상 만들기">
        <h3 className="font-bold">새 보상</h3>
        <fieldset className="flex flex-wrap gap-4">
          <legend className="sr-only">종류</legend>
          {(['BADGE', 'BACKGROUND'] as const).map((type) => (
            <label key={type} className="inline-flex min-h-9 items-center gap-2 text-sm">
              <input type="radio" name="reward-type" checked={draft.type === type}
                onChange={() => setDraft({ ...draft, type, artKey: type === 'BADGE' ? BADGE_ART_KEYS[0] : BACKGROUND_ART_KEYS[0] })} />
              {type === 'BADGE' ? '배지' : '프로필 배경'}
            </label>
          ))}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={label}>이름<input className={field} value={draft.name} maxLength={40} required onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="예: 2026 교내 해킹대회 금상" /></label>
          <label className={label}>설명<input className={field} value={draft.description} maxLength={200} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder="예: 2026년 5월 교내 CTF 1위" /></label>
          <label className={label}>희귀도
            <select className={field} value={draft.rarity} onChange={(event) => setDraft({ ...draft, rarity: event.target.value as Rarity })}>
              {RARITIES.map((rarity) => <option key={rarity} value={rarity}>{RARITY_LABELS[rarity]}</option>)}
            </select>
          </label>
          <div className="flex items-end gap-3">
            <label className={`${label} min-w-0 flex-1`}>그림
              <select className={field} value={draft.artKey} onChange={(event) => setDraft({ ...draft, artKey: event.target.value })}>
                {artKeys.map((key) => <option key={key} value={key}>{key}</option>)}
              </select>
            </label>
            <span className="pb-1"><Art reward={{ ...draft, imageUrl: null }} /></span>
          </div>
        </div>
        <p className="text-xs text-[var(--app-muted)]">만든 뒤 직접 그린 그림(JPG·PNG)을 올리면 그 그림이 대신 보여요.</p>
        {error && <p role="alert" className="ui-error flex items-center gap-1.5"><AlertCircle size={14} aria-hidden="true" />{error}</p>}
        <div><button type="submit" className={primary} disabled={create.isPending}><Gift size={15} aria-hidden="true" />보상 만들기</button></div>
      </form>

      {rewards.isPending && <p role="status" className="text-sm text-[var(--app-muted)]">보상을 불러오는 중…</p>}
      {rewards.isError && <ErrorState message="보상을 불러오지 못했습니다." onRetry={() => void rewards.refetch()} />}
      {rewards.data?.length === 0 && <p className="text-sm text-[var(--app-muted)]">아직 만든 보상이 없어요.</p>}
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-2" aria-label="만든 보상">
        {rewards.data?.map((reward) => (
          <li key={reward.id} className={box} aria-label={reward.name}>
            <div className="flex flex-wrap items-center gap-3">
              <Art reward={reward} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold text-[var(--app-text)]">{reward.name}</p>
                <p className="text-xs text-[var(--app-muted)]">{reward.type === 'BADGE' ? '배지' : '배경'} · {RARITY_LABELS[reward.rarity]} · 받은 회원 {reward.holders}명{reward.description && ` · ${reward.description}`}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={action} aria-expanded={openId === reward.id} onClick={() => setOpenId(openId === reward.id ? null : reward.id)}>
                  <Users size={15} aria-hidden="true" />지급·회수
                </button>
                <ImageButton reward={reward} onDone={refresh} />
                <button type="button" className={action} disabled={remove.isPending} aria-label={`${reward.name} 지우기`} onClick={async () => {
                  if (await confirmDialog({ title: '보상을 지울까요?', message: `받은 회원 ${reward.holders}명의 프로필에서도 사라져요.`, confirmText: '지우기', tone: 'danger' })) remove.mutate(reward.id)
                }}><Trash2 size={15} aria-hidden="true" /></button>
              </div>
            </div>
            {openId === reward.id && <Grants reward={reward} onChange={refresh} />}
          </li>
        ))}
      </ul>
    </section>
  )
}

function ImageButton({ reward, onDone }: { reward: CustomReward; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const upload = useMutation({
    mutationFn: (file: File) => adminRewardsApi.setImage(reward.id, file),
    onSuccess: () => { onDone(); showToast({ message: '그림을 올렸어요.', tone: 'success' }) },
    onError: (err: Error) => showToast({ message: err.message || '그림을 올리지 못했습니다.', tone: 'error' }),
  })
  return (
    <>
      <button type="button" className={action} disabled={upload.isPending} onClick={() => input.current?.click()}><ImagePlus size={15} aria-hidden="true" />그림</button>
      <input ref={input} type="file" accept="image/jpeg,image/png" className="sr-only" tabIndex={-1} aria-label={`${reward.name} 그림 고르기`}
        onChange={(event) => { const file = event.target.files?.[0]; if (file) upload.mutate(file); event.target.value = '' }} />
    </>
  )
}

function Grants({ reward, onChange }: { reward: CustomReward; onChange: () => void }) {
  const queryClient = useQueryClient()
  const [ids, setIds] = useState('')
  const [reason, setReason] = useState('')
  const [result, setResult] = useState<GrantResult | null>(null)
  const [error, setError] = useState('')
  const holders = useQuery({ queryKey: queryKeys.admin.rewardGrants(reward.id), queryFn: () => adminRewardsApi.grants(reward.id) })
  const changed = () => { onChange(); queryClient.invalidateQueries({ queryKey: queryKeys.admin.rewardGrants(reward.id) }) }
  const grant = useMutation({
    mutationFn: () => adminRewardsApi.grant(reward.id, parseStudentIds(ids), reason.trim()),
    // Ids that matched no member stay in the box to fix; the rest are done.
    onSuccess: (done) => { setResult(done); setError(''); setIds(done.unknown.join('\n')); changed() },
    onError: (err: Error) => setError(err.message || '지급하지 못했습니다.'),
  })
  const revoke = useMutation({
    mutationFn: (studentId: string) => adminRewardsApi.revoke(reward.id, studentId),
    onSuccess: changed,
    onError: (err: Error) => setError(err.message || '회수하지 못했습니다.'),
  })
  const count = parseStudentIds(ids).length
  return (
    <div className="mt-3 grid gap-3 border-t border-[var(--app-hairline)] pt-3">
      <form className="grid gap-2" aria-label={`${reward.name} 지급`} onSubmit={(event) => { event.preventDefault(); grant.mutate() }}>
        <label className={label}>학번 <span className="font-normal text-[var(--app-muted)]">쉼표·띄어쓰기·줄바꿈으로 여러 명 ({count}명)</span>
          <textarea className={`${field} min-h-20`} value={ids} onChange={(event) => setIds(event.target.value)} placeholder={'2023000001\n2024000002'} />
        </label>
        <label className={label}>지급 사유 <span className="font-normal text-[var(--app-muted)]">받은 회원의 보상 화면과 알림에 보여요</span>
          <input className={field} value={reason} maxLength={200} onChange={(event) => setReason(event.target.value)} placeholder="예: 2026 봄 해커톤 1위" />
        </label>
        <div><button type="submit" className={primary} disabled={grant.isPending || count === 0}>{count}명에게 지급</button></div>
      </form>
      {result && (
        <p role="status" className="text-sm text-[var(--app-text)]">
          {result.granted.length}명에게 지급했어요.
          {result.alreadyHeld.length > 0 && ` 이미 받은 회원: ${result.alreadyHeld.join(', ')}.`}
          {result.unknown.length > 0 && <span className="ui-error"> 없는 학번: {result.unknown.join(', ')}.</span>}
        </p>
      )}
      {error && <p role="alert" className="ui-error">{error}</p>}
      <div>
        <h4 className="mb-1 text-sm font-bold">받은 회원 {holders.data?.length ?? ''}</h4>
        {holders.data?.length === 0 && <p className="text-sm text-[var(--app-muted)]">아직 받은 회원이 없어요.</p>}
        <ul className="divide-y divide-[var(--app-hairline)]">
          {holders.data?.map((holder) => (
            <li key={holder.studentId} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
              <span className="min-w-0"><b>{holder.name}</b> <span className="text-[var(--app-muted)]">{holder.studentId} · {rewardDate(holder.grantedAt)}{holder.reason && ` · ${holder.reason}`}</span></span>
              <button type="button" className={action} disabled={revoke.isPending} aria-label={`${holder.name} 회수`} onClick={async () => {
                if (await confirmDialog({ message: `${holder.name}님의 '${reward.name}'${josa(reward.name, '을', '를')} 회수할까요?`, confirmText: '회수', tone: 'danger' })) revoke.mutate(holder.studentId)
              }}>회수</button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
