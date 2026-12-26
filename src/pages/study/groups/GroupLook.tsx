// The colour and picture of a study or club: the face of a list card, the head of its page and the dressing box.
import { useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { confirmDialog } from '../../../components/common/ConfirmDialog'
import { preparePhotos, lighterPhoto } from '../../../features/albums/photoFiles'
import { apiUrl } from '../../../services/apiClient'
import { removeStudyPicture, setStudyColor, uploadStudyPicture, type GroupView } from '../../../services/studyGroupApi'
import { PROFILE_COLORS } from '../../../utils/memberProfile'
import { useAction } from './groupHooks'
import { colorToken, whoStyle, type Look } from './studyGroupHelpers'

/** The picture to show, or nothing once it fails to load: it may be removed while an older list is on screen. */
function usePicture(src: string | undefined) {
  const [failed, setFailed] = useState<string>()
  return { src: src === failed ? undefined : src, onError: () => setFailed(src) }
}

/** The picture, else the first letters of the name on the group's colour. */
export function GroupFace({ group }: { group: Look }) {
  const picture = usePicture(group.picture?.small)
  const word = group.name.trim().split(/\s+/)[0]
  // Four Korean syllables are a word; Latin letters are narrower and "Reac" would read as a mistake.
  const letters = [...word].slice(0, /^[\x21-\x7e]+$/.test(word) ? 6 : 4).join('')
  return <div className="study-face" aria-hidden="true">
    {picture.src ? <img src={apiUrl(picture.src)} onError={picture.onError} alt="" loading="lazy" decoding="async" />
      : <span>{letters}</span>}
  </div>
}

/** Above the title of a group's page: its picture, or just a touch of its colour. */
export function GroupHero({ group }: { group: GroupView }) {
  const picture = usePicture(group.picture?.large)
  return picture.src
    ? <img className="study-hero" src={apiUrl(picture.src)} onError={picture.onError} alt="" decoding="async" />
    : <div className="study-mark" style={whoStyle(group)} aria-hidden="true" />
}

/** The box of 관리: a colour and a picture, each saved as soon as it is picked. */
export function GroupLook({ group, refresh }: { group: GroupView; refresh: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const action = useAction(refresh)
  const choose = (file: File) => void action.run(async () => {
    const { sendable, skipped } = await preparePhotos([file])
    if (!sendable[0]) throw new Error(skipped[0])
    await uploadStudyPicture(group.id, await lighterPhoto(sendable[0], 2048))
  })
  return <section className="study-group-panel" aria-label="꾸미기" style={whoStyle(group)}>
    <h2>꾸미기</h2>
    <div className="study-look">
      <div className="study-group-panel study-face-card study-look-preview">
        <GroupFace group={group} />
        <div className="study-face-body"><strong>{group.name}</strong></div>
      </div>
      <div className="study-look-choices">
        <div className="study-colors" role="group" aria-label="색">
          {Object.entries(PROFILE_COLORS).map(([token, { label, value }]) => <button key={token} type="button" aria-label={label} title={label} aria-pressed={colorToken(group) === token} disabled={action.busy}
            onClick={() => void action.run(() => setStudyColor(group.id, token))}><span style={{ background: value }}>{colorToken(group) === token && <Check size={16} aria-hidden="true" />}</span></button>)}
        </div>
        <div className="study-group-actions">
          <button type="button" className="apple-action-secondary" disabled={action.busy} onClick={() => input.current?.click()}>사진 고르기</button>
          {group.picture && <button type="button" className="apple-action-secondary" disabled={action.busy} onClick={async () => {
            if (await confirmDialog({ title: '사진을 지울까요?', message: '지우면 색 바탕에 모임 이름이 보여요.', confirmText: '지우기', tone: 'danger' })) void action.run(() => removeStudyPicture(group.id))
          }}>사진 지우기</button>}
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif" className="sr-only" tabIndex={-1} aria-label="모임 사진 고르기"
            onChange={event => { const file = event.target.files?.[0]; if (file) choose(file); event.target.value = '' }} />
        </div>
        <p className="study-quiet">정회원에게만 보여요. 얼굴이 나온 사진은 그 사람에게 먼저 물어봐 주세요.</p>
        <p role="status" className="study-quiet">{action.busy ? '저장하는 중…' : ''}</p>
        {action.error && <p role="alert" className="ui-error">{action.error}</p>}
      </div>
    </div>
  </section>
}
