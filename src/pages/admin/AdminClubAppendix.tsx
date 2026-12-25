import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileDown } from 'lucide-react'
import { confirmDialog } from '../../components/common/ConfirmDialog'
import { showToast } from '../../components/common/Toast'
import { downloadClubAppendix, getClubBylaws, saveClubBylaws } from '../../services/clubAppendixApi'
import { useUnsavedGuard } from './useUnsavedGuard'

const MAX_BYLAWS = 50_000
const bylawsKey = ['admin', 'club-bylaws'] as const
const draftKey = ['admin', 'club-bylaws-draft'] as const
const panel = 'min-w-0 rounded-xl border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] p-4 sm:p-5'
const muted = 'text-sm text-[var(--app-muted)]'

/** 회지 부록(회칙, 역대 회장단, 주소록)을 워드 문서로 내려받는다. 회장 전용. */
export default function AdminClubAppendix() {
  const client = useQueryClient()
  const bylaws = useQuery({ queryKey: bylawsKey, queryFn: getClubBylaws })
  // null 이면 아직 고치지 않은 상태라 저장된 본문을 그대로 보여 준다. 다른 운영 탭에 다녀와도 쓰던 글이 남는다.
  const [draft, setDraftState] = useState<string | null>(() => client.getQueryData<string>(draftKey) ?? null)
  const setDraft = (value: string | null) => {
    setDraftState(value)
    if (value === null) client.removeQueries({ queryKey: draftKey })
    else client.setQueryData(draftKey, value)
  }
  const saved = bylaws.data?.text ?? ''
  const text = draft ?? saved
  const dirty = draft !== null && draft !== saved
  useUnsavedGuard(dirty, { survivesTabSwitch: true })

  const save = useMutation({
    mutationFn: saveClubBylaws,
    onSuccess: async (data) => {
      // 저장보다 먼저 떠난 조회가 늦게 도착해 방금 저장한 본문을 덮지 않게 한다.
      await client.cancelQueries({ queryKey: bylawsKey })
      client.setQueryData(bylawsKey, data)
      setDraft(null)
      showToast({ message: '회칙을 저장했습니다.', tone: 'success' })
    },
  })
  const create = useMutation({ mutationFn: downloadClubAppendix })
  const download = (blob: Blob) => {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `COMs-부록-${new Date().getFullYear()}.docx`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    showToast({ message: '부록 문서를 내려받았습니다.', tone: 'success' })
  }
  const handleCreate = async () => {
    const ok = await confirmDialog({
      message: '명부 전체의 이름, 기수, 이메일, 전화번호가 들어간 워드 문서를 내려받습니다.\n개인정보이니 필요한 곳에만 쓰고, 쓴 뒤에는 지워 주세요.',
    })
    // mutate 에 넘긴 콜백은 화면이 사라지면 불리지 않는다: 만드는 중에 로그아웃하면 연락처 문서를 내려받지 않는다.
    if (ok) create.mutate(undefined, { onSuccess: download })
  }
  const handleSave = async () => {
    if (!dirty) return
    if (!text.trim() && !await confirmDialog({ message: '저장된 회칙을 모두 지웁니다. 지운 회칙은 되돌릴 수 없습니다.' })) return
    save.mutate(text)
  }

  return <section aria-label="회지 부록" className="space-y-5">
    <div>
      <h2 className="text-xl font-bold">회지 부록</h2>
      <p className={muted + ' mt-2'}>회칙, 역대 회장단, 주소록을 회지 부록 형식의 워드 문서로 만듭니다. 만들 때마다 지금 명부와 회장단을 새로 읽습니다.</p>
    </div>
    <div className={panel}>
      <h3 className="font-bold">부록 문서</h3>
      <ul className={muted + ' mt-2 list-disc space-y-1 pl-5'}>
        <li>주소록은 명부 전체를 기수순, 이름순으로 싣습니다.</li>
        <li>회장단 기록에서 옮겨 와 “기수 추정”으로 표시됐고 연락처가 하나도 없는 사람은 주소록에서 빠집니다.</li>
        {bylaws.isSuccess && !saved && <li>저장된 회칙이 없어 회칙 없이 만들어집니다.</li>}
        {dirty && <li>저장하지 않은 회칙 수정은 문서에 들어가지 않습니다.</li>}
      </ul>
      <button type="button" onClick={() => void handleCreate()} disabled={create.isPending}
        className="apple-action-primary mt-4 inline-flex min-h-11 items-center gap-2 px-5 text-sm disabled:opacity-50">
        <FileDown size={15} aria-hidden="true" />{create.isPending ? '만드는 중…' : '부록 문서 만들기'}
      </button>
      {create.isError && <p role="alert" className="mt-3 text-sm text-[var(--verdict-wrong)]">{create.error.message}</p>}
    </div>
    <form className={panel} onSubmit={(event) => { event.preventDefault(); void handleSave() }}>
      <label className="block space-y-2 text-sm font-semibold">회칙
        <textarea value={text} maxLength={MAX_BYLAWS} rows={16} disabled={!bylaws.isSuccess || save.isPending}
          onChange={(event) => setDraft(event.target.value)}
          className="block w-full min-w-0 rounded-lg border border-[var(--app-hairline)] bg-[var(--app-bg)] px-3 py-2 text-base font-normal text-[var(--app-text)]" />
      </label>
      <p className={muted + ' mt-2'}>한 줄이 한 문단입니다. “제 1 장”으로 시작하는 줄은 장 제목, “제 1 조”로 시작하는 줄은 조 제목이 됩니다.</p>
      {bylaws.isPending && <p role="status" className={muted + ' mt-2'}>회칙을 불러오는 중…</p>}
      {bylaws.isError && <p role="alert" className="mt-2 text-sm">회칙을 불러오지 못했습니다. <button type="button" className="underline" onClick={() => void bylaws.refetch()}>다시 불러오기</button></p>}
      <button type="submit" disabled={!dirty || save.isPending}
        className="apple-action-secondary mt-4 inline-flex min-h-11 items-center px-4 text-sm disabled:opacity-50">{save.isPending ? '저장 중…' : '회칙 저장'}</button>
      {save.isError && <p role="alert" className="mt-3 text-sm text-[var(--verdict-wrong)]">{save.error.message}</p>}
    </form>
  </section>
}
