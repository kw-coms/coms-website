import { useState, type FormEvent } from 'react'
import { Plus, X } from 'lucide-react'
import { MEDAL_LABEL, RECORD_CATEGORIES, type ClubRecord, type RecordCategory, type RecordMedal, type RecordPayload } from '../../services/clubRecordApi'

const MAX_PHOTO_BYTES = 15 * 1024 * 1024
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })

interface Row { studentId: string; name: string }

/** One form for the staff's create/edit and for a member's submission; the caller decides where it is sent. */
export default function RecordForm({ initial, submitLabel, busy, photoOnly = false, onSubmit, onCancel }: {
  initial?: ClubRecord
  submitLabel: string
  busy: boolean
  /** The record is already saved and only its photo is still missing: the fields are locked and only the photo is sent. */
  photoOnly?: boolean
  onSubmit: (payload: RecordPayload, photo: File | null) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [category, setCategory] = useState<RecordCategory>(initial?.category ?? 'ALGORITHM')
  const [awardedOn, setAwardedOn] = useState(initial?.awardedOn ?? today())
  const [award, setAward] = useState(initial?.award ?? '')
  const [medal, setMedal] = useState<RecordMedal>(initial?.medal ?? 'NONE')
  const [teamName, setTeamName] = useState(initial?.teamName ?? '')
  const [linkUrl, setLinkUrl] = useState(initial?.linkUrl ?? '')
  const [rows, setRows] = useState<Row[]>(initial?.members.length
    ? initial.members.map((member) => ({ studentId: member.studentId ?? '', name: member.studentId ? '' : member.name }))
    : [{ studentId: '', name: '' }])
  const [photo, setPhoto] = useState<File | null>(null)
  const [photoError, setPhotoError] = useState('')

  const setRow = (index: number, patch: Partial<Row>) => setRows((current) => current.map((row, at) => (at === index ? { ...row, ...patch } : row)))
  const pickPhoto = (file: File | null) => {
    if (file && file.size > MAX_PHOTO_BYTES) {
      setPhoto(null)
      setPhotoError('사진은 15MB 이하만 올릴 수 있어요.')
      return
    }
    setPhotoError('')
    setPhoto(file)
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!title.trim() || !award.trim() || (photoOnly && !photo)) return
    onSubmit({
      title, category, awardedOn, award, medal, teamName, linkUrl,
      members: rows.map((row) => ({ studentId: row.studentId.trim(), name: row.name.trim() })).filter((row) => row.studentId || row.name),
    }, photo)
  }

  return (
    <form onSubmit={submit} className="record-form" aria-label="수상 기록">
      {photoOnly && <p role="status" className="record-field is-wide record-photo-only">기록은 저장됐어요. 사진만 다시 보냅니다.</p>}
      <fieldset disabled={photoOnly} className="record-lock">
      <label className="record-field is-wide">
        <span>대회·행사 이름</span>
        <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} required className="ui-input" placeholder="예: UCPC 2026" />
      </label>
      <label className="record-field">
        <span>분류</span>
        <select value={category} onChange={(event) => setCategory(event.target.value as RecordCategory)} className="ui-input">
          {RECORD_CATEGORIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </label>
      <label className="record-field">
        <span>수상일</span>
        <input type="date" value={awardedOn} max={today()} onChange={(event) => setAwardedOn(event.target.value)} required className="ui-input" />
      </label>
      <label className="record-field">
        <span>성적</span>
        <input value={award} onChange={(event) => setAward(event.target.value)} maxLength={60} required className="ui-input" placeholder="예: 대상, 3위, 장려상" />
      </label>
      <label className="record-field">
        <span>메달</span>
        <select value={medal} onChange={(event) => setMedal(event.target.value as RecordMedal)} className="ui-input">
          {(Object.keys(MEDAL_LABEL) as RecordMedal[]).map((value) => <option key={value} value={value}>{MEDAL_LABEL[value]}</option>)}
        </select>
      </label>
      <label className="record-field">
        <span>팀 이름 (선택)</span>
        <input value={teamName} onChange={(event) => setTeamName(event.target.value)} maxLength={80} className="ui-input" />
      </label>
      <label className="record-field">
        <span>링크 (선택)</span>
        <input type="url" value={linkUrl} onChange={(event) => setLinkUrl(event.target.value)} maxLength={500} className="ui-input" placeholder="https://" />
      </label>
      <fieldset className="record-field is-wide record-team">
        <legend>팀원 <small>동아리 회원이면 학번을 적으면 프로필과 이어져요. 외부 참가자는 이름만 적어요.</small></legend>
        {rows.map((row, index) => (
          <div key={index} className="record-team-row">
            <input aria-label={`팀원 ${index + 1} 학번`} value={row.studentId} onChange={(event) => setRow(index, { studentId: event.target.value })}
              maxLength={20} inputMode="numeric" placeholder="학번" className="ui-input" />
            <input aria-label={`팀원 ${index + 1} 이름`} value={row.name} onChange={(event) => setRow(index, { name: event.target.value })}
              maxLength={60} placeholder={row.studentId ? '이름은 회원 정보에서 가져와요' : '이름'} disabled={Boolean(row.studentId.trim())} className="ui-input" />
            <button type="button" onClick={() => setRows((current) => (current.length > 1 ? current.filter((_, at) => at !== index) : [{ studentId: '', name: '' }]))}
              className="record-icon-button" aria-label={`팀원 ${index + 1} 지우기`}><X size={16} aria-hidden="true" /></button>
          </div>
        ))}
        {rows.length < 12 && (
          <button type="button" onClick={() => setRows((current) => [...current, { studentId: '', name: '' }])} className="record-add-row">
            <Plus size={14} aria-hidden="true" /> 팀원 추가
          </button>
        )}
      </fieldset>
      </fieldset>
      <label className="record-field is-wide">
        <span>{initial?.hasPhoto ? '사진 바꾸기 (선택)' : '사진 (선택)'}</span>
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => pickPhoto(event.target.files?.[0] ?? null)} className="ui-input" />
        {photoError && <small role="alert" className="record-error">{photoError}</small>}
      </label>
      <div className="record-form-actions">
        <button type="submit" disabled={busy || !title.trim() || !award.trim() || (photoOnly && !photo)} className="apple-action-primary min-h-11 px-5 text-sm">{submitLabel}</button>
        <button type="button" onClick={onCancel} className="apple-action-secondary min-h-11 px-5 text-sm">취소</button>
      </div>
    </form>
  )
}
